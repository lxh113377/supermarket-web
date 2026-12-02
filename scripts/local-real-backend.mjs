#!/usr/bin/env node
// @probe-safe: 骨架实测 rc=2 / 0.22s（requireInputs 在首次建库与 listen 之前 bail）；默认面会真 listen，故不自动 spawn（@2026-12-02 本机）
/**
 * 本地**真后端**验收桩（第 95 轮）：把 functions/lib/backend.js 用 node:sqlite 模拟 D1 跑起来，
 * 在 127.0.0.1 上提供真实的 /web /pub，供浏览器端到端验证。
 *
 * 为什么另起一件，而不是改 scripts/local-api-stub.mjs：
 *   那件的 dispatch() 是**手写假响应** —— login 回什么、verifyKey 回什么，全靠人抄契约。
 *   第 95 轮把 login 改成签发短时令牌后它当场脱钩（e2e-cloud-stub 唯一红就出在这）。
 *   手抄的桩永远追不上契约；真后端不会脱钩 —— 它的响应形状就是契约本身。
 * 因此本件不复制任何 action 的返回体，只做三件事：① 建内存库 ② 把 HTTP 请求译成
 *   handleAdmin/handlePublic 调用 ③ 静态伺服构建产物。
 *
 * 与生产的三处刻意不同（写在这里以免被当成等价于线上）：
 *   ① D1 = node:sqlite 内存库（SQL 语法一致，但无网络与配额）；
 *   ② RATE_KV 不绑定 ⇒ 限流自动回退 D1 rate_limits 表（生产走 KV 快路径）；
 *   ③ 无 Cloudflare 边缘（无真实 CF-Connecting-IP、无缓存头处理）。
 * 这三条都不影响本轮要验的东西：令牌签发 → 存储 → 续登 → 调管理接口这条链。
 *
 *   node scripts/local-real-backend.mjs --dir dist-real --port 5183
 */
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { readFileSync, statSync } from 'node:fs'
import { dirname, extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { createMeteredD1 } from './lib/metered-d1.mjs'
import { requireInputs } from './lib/preflight.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const argv = process.argv.slice(2)
const arg = (name, dflt) => {
  const i = argv.indexOf('--' + name)
  return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt
}
// 缺输入面先停在门口（rc=2 + 人话），而不是让缺文件在 30 行后变成 node:fs 裸栈。
// 判据 `verify:entrypoints` 的 G11 认这个：@probe-safe 声明必须与风险表"停在门口"对得上。
requireInputs('local-real-backend', [join(root, 'db', 'schema.sql'), join(root, 'db', 'seed.sql'), join(root, 'functions', 'lib', 'backend.js')])
// 「文件在但 0 字节」是另一种缺输入，必须同样停在门口。
// 一手实测（@2026-12-02 零分母探针）：只判存在时，0 字节的 package.json 会让下面那句
// `await import('../functions/lib/backend.js')` 崩在 node:internal/modules/package_json_reader，
// 抛的是 `Invalid package config` 裸栈 —— 环境问题伪装成代码崩溃，正是 preflight 要消掉的形态。
const emptyInputs = [join(root, 'db', 'schema.sql'), join(root, 'db', 'seed.sql'), join(root, 'functions', 'lib', 'backend.js')]
  .filter((f) => statSync(f).size === 0)
requireInputs('local-real-backend', emptyInputs.length ? ['（以下输入是 0 字节，等于没有）' + emptyInputs.join(' , ')] : [])

const dir = resolve(root, arg('dir', 'dist-real'))
const port = Number(arg('port', 5183))

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8' }

// 真库：schema + seed 都在盘上，不手写任何夹具数据
const db = new DatabaseSync(':memory:')
db.exec(readFileSync(join(root, 'db', 'schema.sql'), 'utf8'))
db.exec(readFileSync(join(root, 'db', 'seed.sql'), 'utf8'))
const DB = createMeteredD1(db)

// ── 测试专用夹具（第 95 轮续，必须显式开启）────────────────────────────
// 一手动因：db/seed.sql 的 promotions 表实测 0 行，而本仓没有 createPromotion 这个
// action（只有只读的 getPromotions）⇒ 浏览器层造不出促销档位，于是
// 「满减按折前小计判定」这条不变式在 HTTP 层一直没有对象可测。
//
// 边界（三条，缺一条就会污染生产语义）：
//   ① 只有传 --fixture=<名字> 才注入 —— 默认面一行不加，serve:real 手动起也不会变；
//   ② 只写进内存库（node:sqlite ':memory:'），绝不碰 db/seed.sql 与任何线上的库；
//   ③ 名字必须登记在下面的 FIXTURES 表里 —— 传错名字直接 rc=2，不许「悄悄什么都没加」
//      然后让人以为测过了（那正是本仓反复治的假绿）。
const FIXTURES = {
  // 评价夹具：给「评价域」造出可读/可删的对象（种子表 reviews 实测 0 行）。
  // productOrder 用 9001（与 verify-backend 的契约探针同一个值，便于两个面对读）。
  reviews: () => {
    const ts = new Date().toISOString()
    const st = db.prepare(
      'INSERT INTO reviews (_id, productOrder, rating, text, user, images, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    st.run('fixture_review_1', 9001, 5, '测试夹具：五星好评', 'fixture-user', '[]', ts)
    st.run('fixture_review_2', 9002, 3, '测试夹具：三星中评', 'fixture-user', '[]', ts)
    console.log('[real-stub] 夹具 reviews 已注入：2 条（仅内存库）')
  },
  // 订单夹具：给「订单域」造出可读/可改态的对象（种子表 orders 实测 0 行）。
  // 金额刻意给 8.88 —— 过起送 6.00，且不是任何商品的整数倍，便于区分「夹具单」与「真下的单」。
  orders: () => {
    // createdAt 刻意回拨 3 小时：stalePendingReport 按 createdAt < now - minutes 筛，
    // 刚建的单一律不命中 ⇒ 那条用例会在空集上"通过"（零分母假绿）。
    // 这是压棘轮时实测发现的：变异把 stalePendingReport 改成"顺手取消"后用例照样绿，
    // 根因不是断言松，是它压根没扫到任何单。
    const old = new Date(Date.now() - 3 * 3600_000).toISOString()
    db.prepare(
      'INSERT INTO orders (_id, roomNumber, wechat, remark, totalAmount, items, status, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run('fixture_order_1', 'R-FIXTURE', 'fixture-user', '', 7.98,
      JSON.stringify([{ productId: 'p001', name: '康师傅冰糖雪梨', spec: '1L', price: 2.66, quantity: 3 }]),
      'pending', old, old)
    // 第二单：**专供 stalePendingReport**。为什么要单独一单（本轮实测教训）：
    // action-coverage.spec.ts 会把 fixture_order_1 一路推到 completed（验状态机），
    // 而 stalePendingReport 只扫 pending ⇒ 两个 spec 抢同一单时，
    // 全量跑的顺序一变前者先跑，后者就扫到空集 —— 我的"必须真扫到单"前置断言当场红。
    // 这不是断言太严，是**用例之间通过夹具产生了隐式耦合**：修法是各要一单，不是放松断言。
    db.prepare(
      'INSERT INTO orders (_id, roomNumber, wechat, remark, totalAmount, items, status, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run('fixture_order_stale', 'R-FIXTURE-STALE', 'fixture-user', '', 7.98,
      JSON.stringify([{ productId: 'p001', name: '康师傅冰糖雪梨', spec: '1L', price: 2.66, quantity: 3 }]),
      'pending', old, old)
    console.log('[real-stub] 夹具 orders 已注入：2 单（仅内存库；其一专供 stalePendingReport）')
  },
  // 满减档位：满 8 减 5。选 8 是为了让「折前小计 >= 8 但折后 < 起送 6」可构造：
  // 4 × 2.66 = 10.64 >= 8，折后 5.64 < 6 —— 这正是「按折前判定」与「按折后判定」的分歧点。
  // 重算夹具：210 单（跨过 BATCH=200 的坎），金额故意写错，用来验分批边界与幂等。
  // 为什么必须 210 而不是 2：外层 while 的终止条件是 rows.length < BATCH，
  // 只有真跨过 200 才会走第二次循环 —— 而 processed 累加错 / OFFSET 与 BATCH 不同步
  // / 终止条件写成 === 0，全都只在第二批才暴露。小库上验这个等于没验。
  recalc: () => {
    const ts = new Date().toISOString()
    const st = db.prepare(
      'INSERT INTO orders (_id, roomNumber, wechat, remark, totalAmount, items, status, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    // 商品单价 2.66 × 3 = 7.98 是**正确**总额。
    // 前 150 单写错(0.01)、后 60 单写对(7.98) —— 这个配比是**判据的牙齿**：
    // 若全部写错，则 pending.length === rows.length，「processed 用 pending 推进」这种分页错
    // 在数值上等价于正确实现，变异无法点红（本轮实测两次假绿就是这个原因）。
    // 混合配比下两种推进方式立刻分叉：第二批的 OFFSET 会偏 150。
    const items = JSON.stringify([{ productId: 'p001', name: '康师傅冰糖雪梨', spec: '1L', price: 2.66, quantity: 3 }])
    db.exec('BEGIN')
    for (let i = 0; i < 210; i += 1) {
      const wrong = i < 150
      st.run('recalc_' + String(i).padStart(3, '0'), 'R-RC-' + i, 'fixture', '',
        wrong ? 0.01 : 7.98, items, 'pending', ts, ts)
    }
    db.exec('COMMIT')
    console.log('[real-stub] 夹具 recalc 已注入：210 单（金额故意写错，仅内存库）')
  },
  promotions: () => {
    const ts = new Date().toISOString()
    db.prepare(
      'INSERT INTO promotions (_id, name, threshold, discount, enabled, createdAt, updatedAt) VALUES (?, ?, ?, ?, 1, ?, ?)',
    ).run('fixture_promo_8_5', '测试夹具：满 8 减 5', 8, 5, ts, ts)
    console.log('[real-stub] 夹具 promotions 已注入：满 8 减 5（仅内存库）')
  },
}

// 两种写法都要认（--fixture names / --fixture=names）：只认其一 = 静默忽略用户参数，
// 那会让「我传了夹具」与「夹具没生效」长得一模一样 —— 本仓在 --limit 上踩过这个坑。
const fixtureArg = argv.find((a) => a.startsWith('--fixture='))
const fixtureRaw = fixtureArg ? fixtureArg.slice('--fixture='.length) : arg('fixture', '')
// 逗号分隔多个夹具：一次起服务验多条域，比反复启停快，也保证同一份内存库里的对象互相可见。
// 先校验**全部**名字再注入（不是边校验边注入）——
// 否则第一个有效名字已经写进库、第二个错名才退出，留下的是一份"半注入"的库，
// 而报错只说第二个名字错了，没人知道第一个已经生效。这是 fail-closed 在这里的具体含义。
const fixtureNames = fixtureRaw.split(',').map((s) => s.trim()).filter(Boolean)
if (fixtureNames.length) {
  const unknown = fixtureNames.filter((n) => !FIXTURES[n])
  if (unknown.length) {
    console.error('[real-stub] 环境不满足：没有名为 ' + unknown.map((n) => JSON.stringify(n)).join(', ') + ' 的夹具（在册：' + Object.keys(FIXTURES).join(', ') + '）')
    console.error('  ⇒ 传错夹具名不许「悄悄什么都没加」然后让人以为测过了，fail-closed 退出（rc=2）')
    process.exit(2)
  }
  for (const n of fixtureNames) FIXTURES[n]()
}

// 密钥只从进程环境取，不读 .dev.vars（避免把本机私钥面引入浏览器验收链）。
// 缺省用一个只在本机存在的假密钥：本件是验收桩，不该也不需要拿生产密钥跑。
const ADMIN_KEY = process.env.REAL_STUB_ADMIN_KEY || 'local-real-stub-key'
const READONLY_KEY = process.env.REAL_STUB_READONLY_KEY || ''
const env = { DB, ADMIN_KEY, ADMIN_READONLY_KEY: READONLY_KEY || undefined }

// ── 限流桶隔离（第 95 轮续）──────────────────────────────────────────────
// 一手动因：验收台连跑时，三个 spec 合计 7 次以上真 login，而 `rate:login` 是 60s / 5 次。
// 现象是后跑的那条**看起来像登录坏了**（`验证失败：操作过于频繁`），实际是限流在按设计工作。
//
// 三条路径的取舍（选第三条）：
//   ① 夹具少登几次 —— 治标：spec 越多越撞，而且"少测一次登录"本身就在削弱覆盖；
//   ② 放宽 RATE_LOGIN —— **不行**：那是生产线上的防爆破阈值，为测试放宽等于用测试改产品；
//   ③ 让每台桩实例用自己的桶 —— 对：限流按 IP 分桶，本机没有边缘层，
//      而我们本来就是"一台桩 = 一个短命测试环境"，给它一个**显式声明的独立 IP** 才是正确语义。
// 用法：REAL_STUB_CLIENT_IP 覆盖默认值；playwright.real.config 给每次运行一个不同值。
const CLIENT_IP = process.env.REAL_STUB_CLIENT_IP || '127.0.0.1'

const backend = await import('../functions/lib/backend.js')

/** 造一个最小的 Request：backend 只用到 headers.get。 */
function makeRequest(req) {
  const headers = new Headers()
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v)
  // 本机没有边缘层：显式给一个稳定 IP，否则 rate:login 桶全落 'unknown'（同一桶串行化全部用例）
  // 请求自带 CF-Connecting-IP 时**优先用它**：本机没有边缘层，浏览器 fetch 可以设这个头，
  // 于是夹具能按文件/按用例分限流桶，而不必为了测试去放宽生产阈值。
  if (!headers.has('cf-connecting-ip')) headers.set('cf-connecting-ip', CLIENT_IP)
  return new Request('http://127.0.0.1' + req.url, { method: req.method, headers })
}

const server = createServer(async (req, res) => {
  const url = (req.url || '/').split('?')[0]
  if (req.method === 'POST' && (url === '/web' || url === '/pub')) {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const body = Buffer.concat(chunks).toString('utf8')
    let parsed = {}
    try { parsed = JSON.parse(body || '{}') } catch { /* 交给后端判非法请求 */ }
    const { action, adminKey, payload } = parsed
    const request = makeRequest(req)
    let result
    try {
      result = url === '/web'
        ? await backend.handleAdmin(env, action, adminKey, payload || {}, request)
        : await backend.handlePublic(env, action, payload || {}, request)
    } catch (e) {
      // 后端抛裸异常 = 真缺陷，要让它显形（200 + code -1 会把崩栈洗成业务失败）
      console.error('[real-stub] 后端抛异常', action, e)
      res.writeHead(500, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ code: -1, message: String((e && e.message) || e) }))
      return
    }
    const out = JSON.stringify(result)
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' })
    res.end(out)
    // 只印 action 与结果码，不印凭证（令牌与密钥都不得进日志）
    console.log('[real-stub] ' + url + ' ' + action + ' -> code=' + (result && result.code) + ' ' + out.length + 'B')
    return
  }
  const rel = normalize(url === '/' ? '/index.html' : url).replace(/^(\.\.[/\\])+/, '')
  const file = join(dir, rel)
  try {
    const info = await stat(file)
    if (info.isDirectory()) throw new Error('dir')
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' })
    res.end(await readFile(file))
  } catch {
    try {
      res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store' })
      res.end(await readFile(join(dir, 'index.html')))
    } catch {
      res.writeHead(404).end('not found')
    }
  }
})

server.listen(port, '127.0.0.1', () => {
  console.log('[real-stub] http://127.0.0.1:' + port + '  目录=' + dir + '  （/web /pub 走真后端 + 内存 D1）')

})
