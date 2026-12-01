// 安全设施层（从 backend.js 拆出，逻辑零改动）：
// 限流（KV→D1 降级链）、真实 IP、审计、图片/UGC 校验、鉴权角色、CORS 白名单

import { logError } from './logger.js'
import { qFirst, qRun, nowISO } from './db.js'
import { fail } from './errors.js'

// 公开 action 集合（checkAuth / handleAdmin / handlePublic 共用单源）
export const PUBLIC_ACTIONS = new Set([
  'createOrder', 'getReviews', 'createSubmission', 'addPublicReview',
  'getPublicProducts', 'getPublicCategories', 'aiChat', 'getOrderStatus', 'getCatalogOrders',
])

// 恒定时间字符串比较，防时序侧信道攻击（替代 adminKey !== env.ADMIN_KEY）。
// Workers 运行时无 node:crypto 的 timingSafeEqual，这里用 XOR 累加 + 定长循环实现；
// 长度不等时直接返回 false（与 timingSafeEqual 抛错行为不同，但避免泄露机密内容）。
function constantTimeEqual(a, b) {
  const sa = typeof a === 'string' ? a : ''
  const sb = typeof b === 'string' ? b : ''
  const ea = new TextEncoder().encode(sa)
  const eb = new TextEncoder().encode(sb)
  if (ea.length !== eb.length) return false
  let diff = 0
  for (let i = 0; i < ea.length; i++) diff |= ea[i] ^ eb[i]
  return diff === 0
}

// ---------- 限流（优先 Workers KV：跨实例、可故障转移，消除限流与业务共用 D1 的单点）----------
// RATE_KV 未绑定（本地 mock / 未配置）时回退 D1 rate_limits 表，保证契约与回滚兼容。
async function checkRateKV(kv, key, windowMs, max) {
  const t = Date.now()
  const raw = await kv.get(key)
  let rec = null
  if (raw) {
    try { rec = JSON.parse(raw) } catch { rec = null }
  }
  const valid = rec && typeof rec.count === 'number' && t <= rec.resetAt
  if (!valid) {
    await kv.put(key, JSON.stringify({ count: 1, resetAt: t + windowMs }), { expirationTtl: Math.ceil(windowMs / 1000) })
    return null
  }
  if (rec.count >= max) return fail('rate_limited', '操作过于频繁，请稍后再试', { retryAfterMs: rec.resetAt - t })
  const ttl = Math.max(1, Math.ceil((rec.resetAt - t) / 1000))
  await kv.put(key, JSON.stringify({ count: rec.count + 1, resetAt: rec.resetAt }), { expirationTtl: ttl })
  return null
}

async function checkRateDB(DB, key, windowMs, max) {
  if (!DB) return null
  const t = Date.now()
  const row = await qFirst(DB, `SELECT count, resetAt FROM rate_limits WHERE bucket = ?`, [key])
  if (!row || t > row.resetAt) {
    await qRun(DB,
      `INSERT INTO rate_limits (bucket, count, resetAt) VALUES (?, 1, ?)
       ON CONFLICT(bucket) DO UPDATE SET count = 1, resetAt = excluded.resetAt`,
      [key, t + windowMs])
    return null
  }
  if (row.count >= max) return fail('rate_limited', '操作过于频繁，请稍后再试', { retryAfterMs: row.resetAt - t })
  await qRun(DB, `UPDATE rate_limits SET count = count + 1 WHERE bucket = ?`, [key])
  return null
}

async function checkRate(DB, kv, key, windowMs, max) {
  if (kv && typeof kv.get === 'function' && typeof kv.put === 'function') {
    try {
      return await checkRateKV(kv, key, windowMs, max)
    } catch (e) {
      // KV 限流失败（偶发瞬时异常）时优雅回退 D1，避免 1101 影响业务可用性
      logError('rate', 'KV 限流失败，回退 D1', { err: e })
      return checkRateDB(DB, key, windowMs, max)
    }
  }
  return checkRateDB(DB, key, windowMs, max)
}

export const RATE_LOGIN = { windowMs: 60000, max: 5 }
export const RATE_PUBLIC_WRITE = { windowMs: 60000, max: 20 }
export const RATE_AI = { windowMs: 60000, max: 20 }
// 管理端 aiAdvice 独立档（2026-09-23 P2 补齐）：该 action 触发全量订单/评价/商品查询 + Dify 推理，
// 单次成本远高于普通读；与公开 aiChat（rate:ai:*）分桶，互不挤占。正常使用（点开看板/手动刷新）
// 每分钟远低于 10 次，且 60s KV 缓存命中不产生额外成本，不会误伤。
export const RATE_AI_ADVICE = { windowMs: 60000, max: 10 }

// ---------- 管理端短时令牌（第 95 轮）----------
// 一手动因（用户核错防复发那条的同一族）：`src/api/client.ts` 把【管理密钥原文】写进
// sessionStorage（`sm_admin_key`），而 `AdminGuard` 每次刷新还拿它去打 `verifyKey`。
// 一旦有任何一处 XSS，攻击者拿到的就是**永久主密钥**（ADMIN_KEY 按铁律永不轮换），
// 等于把整个后台钥匙挂在浏览器里。P1-8 挂了两个多月，上一轮把它列成待办时说"需拍板"，
// 本轮用户已授权按推荐方案走 ⇒ 改成短时令牌：
//   ① `login` 成功时由**服务端**签发 token，格式 `v1.<base64url(payload)>.<hmac>`，
//      payload 只含 { role, iat, exp }，签名密钥 = 服务端 secret `SESSION_SECRET`（缺省回退 ADMIN_KEY）；
//   ② 前端只存这个 token（默认 12h），密钥本身用完即弃、不进任何存储；
//   ③ `checkAuth` 先按令牌验，验不过再退回"原文密钥"——**旧客户端与旧 .dev.vars 零迁移成本**；
//   ④ 令牌无效/过期时**必须**回落到密钥比对并最终拒绝，绝不把"校验不了"读成"通过"（fail-closed）。
// 为什么不用 KV 存会话：多一跳读 + 每个请求都要读，而 HMAC 是本地计算、无状态、零额外配额。
export const SESSION_TTL_SECONDS_DEFAULT = 12 * 60 * 60

function b64urlEncode(bytes) {
  let s = ''
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i])
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function b64urlDecode(str) {
  const s = String(str).replace(/-/g, '+').replace(/_/g, '/')
  const pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : ''
  const bin = atob(s + pad)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

/** 签名密钥：优先 SESSION_SECRET（与主密钥解耦，可单独轮换），缺省回退 ADMIN_KEY。
 *  回退不是偷懒：本仓 ADMIN_KEY 按铁律永不轮换，用它派生签名域与直接用它的风险不同
 *  （签名不可逆推原文），且能让存量部署**零配置**直接工作。 */
function sessionKey(env) {
  return String((env && (env.SESSION_SECRET || env.ADMIN_KEY)) || '')
}

async function hmacRaw(env, data) {
  const key = sessionKey(env)
  if (!key) return null
  const ck = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', ck, new TextEncoder().encode(String(data)))
  return new Uint8Array(sig)
}

/** 签发管理端短时令牌。服务端时间基准 = Date.now()（Workers 运行时时钟）。 */
export async function issueSessionToken(env, role, ttlSeconds = SESSION_TTL_SECONDS_DEFAULT) {
  if (!sessionKey(env)) return ''
  const now = Math.floor(Date.now() / 1000)
  const payload = { role, iat: now, exp: now + Math.max(60, Number(ttlSeconds) || SESSION_TTL_SECONDS_DEFAULT) }
  const body = b64urlEncode(new TextEncoder().encode(JSON.stringify(payload)))
  const sig = await hmacRaw(env, 'v1.' + body)
  if (!sig) return ''
  return 'v1.' + body + '.' + b64urlEncode(sig)
}

/**
 * 校验管理端令牌 ⇒ { role, exp } 或 null。
 * 判据顺序刻意是"结构 → 签名 → 时效"：任一环失败都返回 null（调用方据此回落密钥比对），
 * **绝不**把解析失败折成某个默认角色；也不在这里返回错误文案（错误出口统一在 checkAuth）。
 */
export async function verifySessionToken(env, token) {
  const raw = String(token || '')
  const parts = raw.split('.')
  if (parts.length !== 3 || parts[0] !== 'v1') return null
  const [, body, sigPart] = parts
  let expected = null
  try { expected = await hmacRaw(env, 'v1.' + body) } catch { return null }
  if (!expected) return null
  let got = null
  try { got = b64urlDecode(sigPart) } catch { return null }
  if (!got || got.length !== expected.length) return null
  // 恒定时间比较：与 constantTimeEqual 同口径（这里比字节，不比字符串）
  let diff = 0
  for (let i = 0; i < expected.length; i++) diff |= got[i] ^ expected[i]
  if (diff !== 0) return null
  let payload = null
  try { payload = JSON.parse(new TextDecoder().decode(b64urlDecode(body))) } catch { return null }
  if (!payload || typeof payload.exp !== 'number' || typeof payload.iat !== 'number') return null
  const now = Math.floor(Date.now() / 1000)
  if (now >= payload.exp) return null
  const role = payload.role === 'readonly' ? 'readonly' : payload.role === 'admin' ? 'admin' : null
  if (!role) return null
  return { role, exp: payload.exp, iat: payload.iat }
}

// 提取真实客户端 IP：优先 CF-Connecting-IP（Cloudflare 注入，不可伪造），回退 x-forwarded-for
export function getClientIp(request) {
  if (!request || !request.headers) return 'unknown'
  const cf = request.headers.get('CF-Connecting-IP')
  if (cf) return String(cf).slice(0, 64)
  const xff = request.headers.get('x-forwarded-for')
  if (xff) return String(xff).split(',')[0].trim().slice(0, 64)
  return 'unknown'
}

// ---------- 安全工具 ----------

// 密钥指纹（SHA-256 前 8 位 hex，审计用；不落原始密钥）
async function sha256Fingerprint(s) {
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(s || '')))
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 8)
  } catch {
    return ''
  }
}

// 审计日志：管理写操作 / 认证失败落 security_events 表
// 保留策略（2026-08-28）：写入后以 5% 概率裁剪 90 天前记录，控制表体积、防 D1 免费写配额(100k 行/天)被审计表吞掉。
// Pages 无 Cron Trigger，故用「写时采样」组合；另有 scripts/purge-security-events.mjs 可手动全量清理。
async function logSecurityEvent(DB, { ip = '', action = '', result = '', keyFingerprint = '', detail = '' }) {
  if (!DB) return
  try {
    await qRun(DB,
      `INSERT INTO security_events (ts, ip, action, result, keyFingerprint, detail) VALUES (?, ?, ?, ?, ?, ?)`,
      [nowISO(), String(ip).slice(0, 64), String(action).slice(0, 64), String(result).slice(0, 16),
        String(keyFingerprint).slice(0, 16), String(detail).slice(0, 500)])
    // 写时采样裁剪：每次写入 5% 概率触发，清理失败不影响审计主逻辑
    if (Math.random() < 0.05) {
      try {
        await qRun(DB, `DELETE FROM security_events WHERE ts < datetime('now', '-90 days')`)
      } catch (e2) {
        logError('audit', '清理旧 security_events 失败', { err: e2 })
      }
    }
  } catch (e) {
    logError('audit', 'logSecurityEvent 失败', { err: e })
  }
}

// 图片串 scheme 白名单：仅允许 data:image/(jpeg|png|webp|gif);base64 或 https 受信 URL，
// 或 R2 对象键引用 `r2:<key>`（2026-09-30 对标 P2 R2 就绪：key 为不透明串，只允许安全字符，
// 不解析为 URL ⇒ javascript:/data:text/html 等注入向量仍被拒；渲染侧由前端 resolveReviewImages
// 用可信基址拼接，基址未配置时原样透传不渲染）。
// 阻止 javascript:/data:text/html 等注入向量（渲染侧未来改动也不会变成 XSS）。
export function isSafeImageUrl(url) {
  if (typeof url !== 'string' || !url) return false
  if (/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(url)) return true
  if (/^r2:(?!.*\.\.)[A-Za-z0-9/_.-]{1,128}$/.test(url)) return true
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && !!u.hostname
  } catch {
    return false
  }
}

/**
 * 打印服务的文件引用白名单（2026-10-07 新增，与 isSafeImageUrl 分家而不是改它）。
 * 为什么另起一个：isSafeImageUrl 同时被评价图、商品图、订单截图消费，把
 * `data:application/pdf` 塞进去等于**给三条既有链路同时开一个新面**；打印是唯一需要
 * 收文档的入口，收紧在这一处即可。
 * 放行三种形态：
 *  ① `r2:<key>` —— 主路径，文件本体在 R2，D1 只存不透明引用（与 isSafeImageUrl 同正则）；
 *  ② `data:image/...` —— R2 未就绪时的降级（见下）；
 *  ③ `data:application/pdf|msword|vnd.openxmlformats-*` —— 同上，仅文档类。
 * ②③ 统称**内联降级**：R2 绑定缺失（本地 dev / 桶未建）时仍要能下单，代价是文件进 D1，
 * 因此只放行 ≤ MAX_INLINE_PRINT_BYTES 的小文件（由调用方按字符数核，见 submissions.js）。
 */
export function isSafePrintFileRef(ref) {
  if (typeof ref !== 'string' || !ref) return false
  if (/^r2:(?!.*\.\.)[A-Za-z0-9/_.-]{1,128}$/.test(ref)) return true
  if (/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(ref)) return true
  if (/^data:application\/pdf;base64,[A-Za-z0-9+/=]+$/.test(ref)) return true
  if (/^data:application\/msword;base64,[A-Za-z0-9+/=]+$/.test(ref)) return true
  if (/^data:application\/vnd\.openxmlformats-officedocument\.[a-z.]+;base64,[A-Za-z0-9+/=]+$/.test(ref)) return true
  return false
}

/** 打印服务文件数组校验：语义与 validateImages 一致（非法项返回 null，不静默丢弃）。 */
export function validateSubmissionFiles(files) {
  if (!Array.isArray(files)) return []
  const out = []
  for (const f of files) {
    if (typeof f !== 'string' || !isSafePrintFileRef(f)) return null
    out.push(f)
  }
  return out
}

// 图片数组校验：返回过滤后数组；发现非法项返回 null（调用方拒绝，不静默丢弃）
export function validateImages(images) {
  if (!Array.isArray(images)) return []
  const out = []
  for (const img of images) {
    if (typeof img !== 'string' || !isSafeImageUrl(img)) return null
    out.push(img)
  }
  return out
}

// 公开 UGC 内容校验：长度上限 + 基础注入关键词拦截
export function checkPublicText(text, maxLen) {
  const s = String(text || '')
  if (s.length > maxLen) return false
  const low = s.toLowerCase()
  return !low.includes('<script') && !low.includes('javascript:') && !low.includes('onerror=') && !low.includes('onload=')
}

// ---------- 鉴权 ----------
// 双密钥：ADMIN_KEY=全权限；可选 ADMIN_READONLY_KEY=只读（未配置时行为与单密钥完全一致）。
// 同步版只认密钥原文 —— 保留它是因为**签名不是鉴权的唯一入口**：短时令牌走下面的 resolveRoleAsync。
export function resolveRole(adminKey, env) {
  if (env.ADMIN_KEY && constantTimeEqual(adminKey, env.ADMIN_KEY)) return 'admin'
  if (env.ADMIN_READONLY_KEY && constantTimeEqual(adminKey, env.ADMIN_READONLY_KEY)) return 'readonly'
  return null
}

/**
 * 第 95 轮：先验短时令牌，验不过再退回密钥原文（旧客户端 / 旧 .dev.vars 零迁移）。
 * **顺序不可换**：令牌形状带前缀 `v1.`，密钥原文不会长得像令牌；反过来先比密钥再验令牌，
 * 就等于每个请求都要把主密钥送上线（正是这轮要消掉的东西）。
 */
export async function resolveRoleAsync(submitted, env) {
  const raw = String(submitted || '')
  if (raw.startsWith('v1.')) {
    const s = await verifySessionToken(env, raw)
    if (s) return s.role
    // 令牌坏了不许直接放过：继续走密钥比对（而密钥必然不匹配 ⇒ 最终 null ⇒ 认证失败）
  }
  return resolveRole(raw, env)
}

export function checkAuth(action, adminKey, env) {
  if (PUBLIC_ACTIONS.has(action)) return null
  // 统一错误回显，不泄露"未配置 ADMIN_KEY"等部署态信息
  if (!resolveRole(adminKey, env)) return fail('auth_failed', '认证失败')
  return null
}

/** 异步版（第 95 轮）：支持短时令牌。handleAdmin 走这一版，其余调用点不受影响。 */
export async function checkAuthAsync(action, presented, env) {
  if (PUBLIC_ACTIONS.has(action)) return null
  if (!(await resolveRoleAsync(presented, env))) return fail('auth_failed', '认证失败')
  return null
}

// ---------- CORS ----------
// CORS 精准放行：仅允许白名单源（双前端部署 + 本地开发），不反射任意 Origin。
// 可经 env.ALLOWED_ORIGINS（逗号分隔）追加额外源。
const DEFAULT_ALLOWED_ORIGINS = [
  'https://supermarket-web.pages.dev',
  'https://lxh113377.github.io',
]

export function resolveCorsHeaders(request, env = {}) {
  const origin = request?.headers?.get?.('Origin') || ''
  const extra = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean)
  const allowed = new Set([...DEFAULT_ALLOWED_ORIGINS, ...extra])
  const isLocalDev = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
  const headers = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin',
  }
  if (allowed.has(origin) || isLocalDev) {
    headers['Access-Control-Allow-Origin'] = origin
  }
  return headers
}

export { checkRate, checkRateKV, sha256Fingerprint, logSecurityEvent }
