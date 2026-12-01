// 第 95 轮夹具：管理端短时令牌（把 P1-8「密钥明文进 sessionStorage」真正消掉的那一半服务端）。
//
// 立它的实测依据：改前 `src/api/client.ts` 把【管理密钥原文】写进 sessionStorage(`sm_admin_key`)，
// AdminGuard 每次刷新还拿它打 verifyKey ⇒ 任一处 XSS 即得永久主密钥（ADMIN_KEY 铁律永不轮换）。
// 改后：服务端 `login` 签发 `v1.<base64url(payload)>.<hmac>`，浏览器只存它，默认 12h 过期。
//
// 本夹具锁的是**判据的四条性质**，不是"能签发"这件事本身：
//   ① 正例：签发 → 验签 → 取回 role；
//   ② 篡改 payload（把 role 改成 admin）⇒ 验签必须失败（HMAC 覆盖 payload，不是只覆盖时间）；
//   ③ 过期 ⇒ 必须判 null（不许"过期了还能用"）；
//   ④ 形状不对（旧密钥原文 / 空串 / 少了段）⇒ 一律 null，绝不折成某个默认角色。
// 另有两条接线断言：`handleAdmin` 的 login 响应真的带 token，且令牌能直接通过鉴权（不靠密钥原文）。
// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { issueSessionToken, verifySessionToken, resolveRoleAsync, SESSION_TTL_SECONDS_DEFAULT } from '../functions/lib/security.js'
import { handleAdmin } from '../functions/lib/backend.js'
import { createMeteredD1 } from '../scripts/lib/metered-d1.mjs'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
/** 内存 D1（与 verify-backend 同一件 mock）：本夹具要真跑 login/getProducts，须有真 schema。 */
function createMockD1() {
  const db = new DatabaseSync(':memory:')
  db.exec(readFileSync(join(ROOT, 'db', 'schema.sql'), 'utf8'))
  db.exec(readFileSync(join(ROOT, 'db', 'seed.sql'), 'utf8'))
  return createMeteredD1(db)
}

const ENV = { ADMIN_KEY: 'test-key-123', ADMIN_READONLY_KEY: 'ro-key-456' }

/** 把 payload 段换掉但保留原签名 —— 用来证明签名**覆盖** payload 而不是只覆盖时间戳。 */
function tamperRole(token, role) {
  const [v, body, sig] = String(token).split('.')
  const json = JSON.parse(Buffer.from(body.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'))
  json.role = role
  const nb = Buffer.from(JSON.stringify(json)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return [v, nb, sig].join('.')
}

describe('令牌签发与验签', () => {
  it('正例：签发后可验签取回 role，且带过期时刻', async () => {
    const t = await issueSessionToken(ENV, 'admin')
    expect(t.startsWith('v1.')).toBe(true)
    const s = await verifySessionToken(ENV, t)
    expect(s).not.toBeNull()
    expect(s.role).toBe('admin')
    expect(s.exp - s.iat).toBe(SESSION_TTL_SECONDS_DEFAULT)
  })

  it('不传 ttl 默认 12h；显式 ttl 生效（下限 60s，不许签出"立刻过期"当通过）', async () => {
    const s1 = await verifySessionToken(ENV, await issueSessionToken(ENV, 'admin', 600))
    expect(s1.exp - s1.iat).toBe(600)
    const s2 = await verifySessionToken(ENV, await issueSessionToken(ENV, 'admin', 1))
    expect(s2.exp - s2.iat).toBe(60)
  })

  it('② 篡改 role（reader→admin）⇒ 验签失败（签名覆盖 payload）', async () => {
    const t = await issueSessionToken(ENV, 'readonly')
    const bad = tamperRole(t, 'admin')
    expect(await verifySessionToken(ENV, bad)).toBeNull()
  })

  it('③ 过期 ⇒ null（把 exp 挪到过去，签名仍有效也不行）', async () => {
    const realNow = Date.now
    const t = await issueSessionToken(ENV, 'admin', 60)
    const real = Date.now()
    Date.now = () => real + 61_000
    try { expect(await verifySessionToken(ENV, t)).toBeNull() } finally { Date.now = realNow }
  })

  it('④ 形状不对一律 null：空串 / 旧密钥原文 / 段数不对 / 签名乱写', async () => {
    for (const bad of ['', 'test-key-123', 'v1.only-two-parts', 'v2.a.b', 'v1.abc.def']) {
      expect(await verifySessionToken(ENV, bad), bad).toBeNull()
    }
  })

  it('换密钥（SESSION_SECRET 改了）⇒ 旧令牌立刻失效（可单独轮换）', async () => {
    const t = await issueSessionToken(ENV, 'admin')
    expect(await verifySessionToken({ ...ENV, SESSION_SECRET: 'rotated' }, t)).toBeNull()
    expect(await verifySessionToken({ ...ENV, SESSION_SECRET: 'test-key-123' }, t)).not.toBeNull()
  })

  it('resolveRoleAsync：令牌与原文密钥**同权**，令牌坏了回落密钥比对而不是放过', async () => {
    const t = await issueSessionToken(ENV, 'admin')
    expect(await resolveRoleAsync(t, ENV)).toBe('admin')
    expect(await resolveRoleAsync('test-key-123', ENV)).toBe('admin')
    expect(await resolveRoleAsync('ro-key-456', ENV)).toBe('readonly')
    expect(await resolveRoleAsync('v1.bogus.sig', ENV)).toBeNull()
    expect(await resolveRoleAsync('', ENV)).toBeNull()
  })
})

describe('接线：login 真签发、令牌真能过鉴权', () => {
  it('handleAdmin(login) 的响应带 data.token 且 role 正确', async () => {
    const env = { ...ENV, DB: createMockD1() }
    const r = await handleAdmin(env, 'login', 'test-key-123', {})
    expect(r.code).toBe(0)
    expect(r.role).toBe('admin')
    expect(typeof r.data?.token).toBe('string')
    expect(r.data.token.startsWith('v1.')).toBe(true)
    expect(r.data.expiresIn).toBe(SESSION_TTL_SECONDS_DEFAULT)
  })

  it('拿 login 签出的令牌调管理读接口 ⇒ 通过（不依赖密钥原文上线）', async () => {
    const env = { ...ENV, DB: createMockD1() }
    const l = await handleAdmin(env, 'login', 'test-key-123', {})
    const token = l.data.token
    const r = await handleAdmin(env, 'getProducts', token, {})
    expect(r.code).toBe(0)
  })

  it('篡改过的令牌调接口 ⇒ 认证失败（不是放行、也不是 500）', async () => {
    const env = { ...ENV, DB: createMockD1() }
    const l = await handleAdmin(env, 'login', 'test-key-123', {})
    const bad = tamperRole(l.data.token, 'admin').replace(/\.[^.]+$/, '.AAAA')
    const r = await handleAdmin(env, 'getProducts', bad, {})
    expect(r.code).toBe(-1)
    expect(r.errorCode || '').toContain('auth')
  })
})
