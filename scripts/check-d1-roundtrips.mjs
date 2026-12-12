// 注：本判据运行时会**改写受版本控制的产物** docs/d1-write-quota.json，但只在 --update-write-quota 分支。
//     第四十一轮时 `classifyRisk` 看不见它（路径在常量右侧，风险词表要求字面路径出现在调用括号内）；
//     第四十二轮 R42-H2 给 preflight 加了常量解引用腿 ⇒ 现在 `writes-artifacts` 由 `WRITE_QUOTA_FILE` 的
//     RHS 现取推得，登记册「风险分类」表据此挂着本脚本一行（G9 双向对账）。
//     这里仍**不挂** @probe-safe：没有可推导的危险特征却写声明会被 G11 判无效声明（第四十一轮实测），
//     而本脚本现在是**有**危险特征的门禁类项，靠 isGateLike 进分母，不靠声明。
// 对标第十四轮（2026-09-26/27）：D1「往返数」判据 —— 一次业务动作打多少次数据库。
//
// 与第三轮 C1 的分工（两把尺，互不顶替；第一把尺口径一字未动）：
//   statements = 送进 D1 的 SQL 条数 → 对应配额（D1 免费档「每调用查询数」50）
//   roundTrips = 与 D1 的网络往返次数 → 对应延迟与崩溃窗口
// 一个 batch(N) 计 N 条语句、1 次往返 ⇒ 两条尺会给出不同答案，只看任一条都会漏。
// 本轮实测：createOrder 十件商品 statements 15 / roundTrips 6（改造前两条尺同为 15）。
//
// 零凭据离线：node:sqlite + functions/lib/backend.js 直跑，不需要 Cloudflare 账号/网络（同 verify-backend 口径）。
// 判据 A1~A7b，失败原因带机器可读前缀。
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join, relative } from 'node:path'
import { createRequire } from 'node:module'
import { openSqlite, createMeteredD1 } from './lib/metered-d1.mjs'
import { requireInputs, requireJson } from './lib/preflight.mjs'
// 第四十二轮：配额常量与回执推导从 `scripts/lib/d1-quota.mjs` 现取，本文件不再定义（避免两处写死同一事实）。
// 本文件仍 `export`（check-d1-remote-usage.mjs 与既有夹具从本模块名取），改成**转口**而不是自己再持一份。
import {
  WRITE_QUOTA_FILE, DAILY_ROWS_WRITTEN_FREE, REMOTE_USAGE_FILE, REMOTE_MAX_AGE_DAYS,
  ROWS_READ_MEASURABLE_LOCALLY, remoteUsageClaim,
} from './lib/d1-quota.mjs'
export {
  WRITE_QUOTA_FILE, DAILY_ROWS_WRITTEN_FREE, REMOTE_USAGE_FILE, REMOTE_MAX_AGE_DAYS,
  ROWS_READ_MEASURABLE_LOCALLY, remoteUsageClaim,
}

// 两处仓库内依赖改成「先收环境、再取模块」（第二十五轮实测：在只拷 scripts/ 的空目录里跑，
// 原来第一行输出是 MODULE_NOT_FOUND/package_json_reader 的裸栈，人话文案根本印不出来）：
//   ① @babel/parser 静态 import ⇒ 缺 node_modules 时崩在解析阶段；
//   ② tests/helpers/fakeDb.js 静态 import ⇒ 缺 tests/ 时同样崩（本判据与测试共用一份 D1 假件是有意的，
//      但"取不到"必须是环境不满足，而不是栈）。
requireInputs('d1-roundtrip', [join(dirname(fileURLToPath(import.meta.url)), '..', 'node_modules/@babel/parser')])
// 动态 import 仓库内模块之前，package.json 必须是合法 JSON：否则 Node 先崩在 package_json_reader，
// 判据的人话文案根本没机会印（第二十六轮零分母普查实测）。此处还不能用 `root`——它在下面才初始化。
requireJson('d1-roundtrip', [join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json')])
const { parse } = createRequire(import.meta.url)('@babel/parser')

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = join(__dirname, '..')

const ADMIN_KEY = 'roundtrip-probe-key'
// D1 官方「Queries per Worker invocation」：Workers Paid 1000 / Free 50。
// 本仓无 CF 凭据、判不出当前档位 ⇒ 一律按最坏情况（免费档 50）设防。
export const STATEMENT_BUDGET_FREE = 50

// ── 第三把尺「每次调用写多少行」的对端常量与登记册 ──
// 每日配额此前在册 0 条（第三十九轮 grep 实测），而它自 2026-09-01 起会让超限查询直接失败。
// 值与出处都收在 `scripts/lib/d1-quota.mjs`（同一事实只许一处判；本轮起因=另一判据也需要这几个常量，
// 直接 import 本文件会让它的 fail-closed 门被我这里的 requireInputs 抢先，详见 lib/d1-quota.mjs 文件头）。
//
// A11 的两条口径是从本轮实跑的红里长出来的，不是设计时想到的：
//  ① **声明里不许带时刻**。第一版把 `VERIFIED@<retrievedAtUtc>` 整串写进登记册，于是 A11 与 U7 同时永红
//     —— 每次重跑都换一个时刻，而登记册只能按"生成那一刻"回填 ⇒ 这是一条"正常提交变不了绿"的判据，
//     按自家口径它没资格当闸。时刻归 `remote_usage_at`/回执，声明只留状态。
//  ② 只认通道状态（VERIFIED/UNREACHABLE），**不认回执的整体 verdict** —— 回执的 RED 里可能就包含
//     "登记册落后"这一条（U7），拿它当依据会形成循环依赖（登记册等回执不红、回执等登记册更新）。

let pass = 0
const failures = []
function ok(cond, msg) {
  if (cond) { pass++; return true }
  failures.push(msg)
  return false
}
function okLine(cond, label, detail) {
  const shown = detail === undefined ? label : `${label} (${detail})`
  const hit = ok(cond, shown)
  console.log(`${hit ? 'PASS' : 'FAIL'}  ${shown}`)
  return hit
}

// ── 在册 action：怎么按规模驱动 + 期望的往返斜率 ────────────────────────────
// at: [小规模, 大规模]；fixedShape: true 表示输入规模不由调用方决定（此时 at 两端必须相同，
//     否则等于用 span=0 假造斜率 0 —— 见 A2c）。
export const REGISTER = [
  {
    name: 'P:createOrder', channel: 'public', at: [1, 10], rtSlope: 0,
    payload: (ctx, n) => ({
      roomNumber: `rt-${n}`, wechat: 'wx',
      // 每件 3 份（2026-10-22 起送门槛 ≥¥6 才收单；种子最低单价 2.66，1 件会被
      // below_min_delivery 拦下 ⇒ 驱动必须落在门槛之上。**行数仍 = n**，斜率口径不变。
      items: ctx.productIds.slice(0, n).map((id) => ({ productId: id, quantity: 3 })),
    }),
  },
  {
    name: 'A:batchUpdateProducts', channel: 'admin', at: [1, 10], rtSlope: 0,
    payload: (ctx, n) => ({ items: ctx.productIds.slice(0, n).map((id) => ({ productId: id, updates: { price: 9.9 } })) }),
  },
  {
    name: 'A:batchDeleteProducts', channel: 'admin', at: [1, 50], rtSlope: 0,
    payload: (ctx, n) => ({ productIds: ctx.ghostIds.slice(0, n) }),
  },
  {
    // 定形：20 条种子写死在源码里，规模不由调用方决定。上界 3 = 1 次鉴权 + 1 次限流 + 1 次 batch
    // （改造前是 2 + 20 次逐条 INSERT = 22 次往返；本轮把它压成常数，故上界按常数级而非按条数级给）。
    name: 'A:seedReviews', channel: 'admin', at: [1, 1], fixedShape: true, rtSlope: 0, rtMax: 3,
    payload: () => ({}),
  },
]

// ── 具名豁免（承第十三轮 BASELINE_ERA 形态：清单不是正则，新犯默认落进判据面）──
// action 与 REGISTER 对账；site 与 A7 扫描命中对账；两者都必须带 why。
export const EXEMPT = [
  {
    action: 'A:batchUpdateProducts',
    site: 'functions/lib/actions/products.js#batchUpdateProducts',
    why: '产品决定要逐条成功/失败明细（部分失败可定位重试），而 batch 的官方语义是任一条失败整批回滚 —— 二者冲突，'
      + '保留逐条通道。真缺口登记为第十四轮 P1：单次上限 200 与免费档每调用 50 查询未对账，'
      + '修法是 JS 侧批量校验 + 1 条 bulk UPDATE + 1 条核对（斜率压到 0），不是本轮悄悄放宽判据。',
  },
  {
    site: 'functions/lib/actions/orders.js#recalculateOrders',
    why: '全表分页修正（while + LIMIT/OFFSET 批次），往返数 = 数据量/批大小，属预期形态而非 N+1 回归；'
      + '批大小 200 由 orders 表规模封顶，已在 A:recalculateOrders 峰值基线里计量。',
  },
]

// 语句预算（A3）专用登记：越界但已具名说明者
export const STATEMENT_BUDGET_EXEMPT = [
  {
    action: 'A:batchUpdateProducts',
    why: '斜率 1（实测 statements = 1 + n）⇒ n=200 时 201 条，远超免费档 50。与 A2 同一处豁免，修法同上一条。',
  },
]

export function collectSources(dir) {
  const out = []
  for (const e of readdirSync(dir)) {
    const p = join(dir, e)
    if (statSync(p).isDirectory()) out.push(...collectSources(p))
    else if (/\.js$/.test(e)) out.push(p)
  }
  return out.sort()
}

// ── A7 的枚举核心：AST 找「循环体（含 2 跳内的本文件局部异步函数）里的 D1 调用」──
const DB_CALLS = new Set(['qRun', 'qAll', 'qFirst', 'insert', 'qBatch'])

function fnName(node) {
  if (!node) return null
  if (node.type === 'FunctionDeclaration') return node.id?.name || null
  // 只有 `const f = () => {}` / `const f = async function(){}` 才算函数名；
  // 否则 `const r = await foo()` 会把普通变量名冒充归属函数（实测踩坑：报成 products.js#r）
  if (node.type === 'VariableDeclarator') {
    return /^(Arrow)?FunctionExpression$/.test(node.init?.type || '') ? (node.id?.name || null) : null
  }
  if (node.type === 'ClassMethod' || node.type === 'ObjectMethod') return node.key?.name || null
  return null
}

export function findLoopsInSource(code, label) {
  const ast = parse(code, { sourceType: 'module', errorRecovery: false })
  const hits = []
  const LOOP_TYPES = new Set([
    'ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement',
  ])
  // 第一遍：本文件里「自己就会打 D1」的局部函数名（供 2 跳追踪）
  const directDbFns = new Set()
  const fnBodyOf = (node) => {
    if (node.type === 'FunctionDeclaration') return node.body
    if (node.type === 'VariableDeclarator' && /^(Arrow)?FunctionExpression$/.test(node.init?.type || '')) return node.init.body
    return null
  }
  ;(function survey(node) {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) { for (const c of node) survey(c); return }
    const name = fnName(node)
    const body = fnBodyOf(node)
    if (name && body) {
      let has = false
      ;(function inner(n) {
        if (!n || typeof n !== 'object') return
        if (Array.isArray(n)) { for (const c of n) inner(c); return }
        if (n.type === 'CallExpression' && DB_CALLS.has(n.callee?.name)) has = true
        for (const [k, v] of Object.entries(n)) {
          if (k === 'loc' || k === 'start' || k === 'end') continue
          inner(v)
        }
      })(body)
      if (has) directDbFns.add(name)
    }
    for (const [k, v] of Object.entries(node)) {
      if (k === 'loc' || k === 'start' || k === 'end') continue
      survey(v)
    }
  })(ast.program)

  function walk(node, inLoop, curFn) {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) { for (const c of node) walk(c, inLoop, curFn); return }
    let loop = inLoop
    if (LOOP_TYPES.has(node.type)) loop = true
    if (node.type === 'CallExpression'
      && /^(map|forEach|flatMap)$/.test(node.callee?.property?.name || '')
      && /^(Arrow)?FunctionExpression$/.test(node.arguments?.[0]?.type || '')) loop = true
    const owner = fnName(node) || curFn
    if (node.type === 'CallExpression' && inLoop && owner) {
      const callee = node.callee?.name
      if (DB_CALLS.has(callee)) hits.push({ site: `${label}#${owner}`, via: callee, line: node.loc.start.line })
      else if (directDbFns.has(callee)) hits.push({ site: `${label}#${owner}`, via: `${callee}()`, line: node.loc.start.line })
    }
    for (const [k, v] of Object.entries(node)) {
      if (k === 'loc' || k === 'start' || k === 'end') continue
      walk(v, loop, owner)
    }
  }
  walk(ast.program, false, null)
  return hits
}

export function scanLoopedDbCalls(files, projectRoot) {
  const hits = []
  for (const f of files) {
    const label = relative(projectRoot, f).replace(/\\/g, '/')
    hits.push(...findLoopsInSource(readFileSync(f, 'utf8'), label))
  }
  // 同一函数体只报一次（一个函数一条豁免，不按行号堆）
  const seen = new Map()
  for (const h of hits) if (!seen.has(h.site)) seen.set(h.site, h)
  return [...seen.values()].sort((a, b) => a.site.localeCompare(b.site))
}

// ── 度量：在册 action 在两个规模下的 statements / roundTrips ────────────────
export async function measure() {
  // 测量期间把 Math.random 钉到 1：审计写入带 5% 概率的随机裁剪（security.js:112-118），
  // 抽中就多一条语句 ⇒ 斜率会量到 +0.02 / −0.02 的**随机数**而不是回归。
  // 取 max/取 min 都试过，都是拿统计去盖机制；直接把随机旁路关掉才是对症。
  const realRandom = Math.random
  // LCG 序列把随机源变成**每次不同但恒 >= 0.05** 的确定值：
  //  下界 0.05 让审计的 5% 概率裁剪（security.js:118 `Math.random() < 0.05`）永不抽中；
  //  值每次不同是因为 genId() 也吃 Math.random —— 上一版钉成常量 1，主键全同，
  //  直接撞 `UNIQUE constraint failed: orders._id`（判据自己把被测路径搞坏了，还像"回归"）。
  let seed = 20260927
  Math.random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return 0.05 + (seed / 2147483648) * 0.9
  }
  try { return await measureInner() } finally { Math.random = realRandom }
}

async function measureInner() {
  requireInputs('d1-roundtrip', [join(root, 'db', 'schema.sql'), join(root, 'db', 'seed.sql'),
    join(root, 'functions', 'lib', 'backend.js'), join(root, 'tests', 'helpers', 'fakeDb.js')])
  const { fakeKv } = await import(pathToFileURL(join(root, 'tests', 'helpers', 'fakeDb.js')).href)
  const db = openSqlite([
    readFileSync(join(root, 'db', 'schema.sql'), 'utf8'),
    readFileSync(join(root, 'db', 'seed.sql'), 'utf8'),
  ])
  const D1 = createMeteredD1(db)
  const be = await import(pathToFileURL(join(root, 'functions', 'lib', 'backend.js')).href)
  // RATE_KV 必须给：生产环境限流走 KV，不给就会退回 D1 写桶，
  // 于是量到的是「生产不走的那条路」，且退桶本身在 60s 窗边界上条数不定（实测斜率忽 +0.02 忽 −0.02）。
  // 探针必须打在被测对象真实走的路径上 —— 否则判据在测自己的夹具。
  const env = { DB: D1, ADMIN_KEY, RATE_KV: fakeKv() }
  const productIds = db.prepare('SELECT _id FROM products WHERE enabled = 1 ORDER BY _id LIMIT 12').all().map((r) => r._id)
  for (const id of productIds) db.prepare('UPDATE products SET stock = 5000 WHERE _id = ?').run(id)
  const ghostIds = Array.from({ length: 50 }, (_, i) => `ghost-${i}`)
  const ctx = { productIds, ghostIds, db, D1, env, be }

  const rows = []
  for (const entry of REGISTER) {
    // 预热一次再取两端样本：首个进 handleAdmin 的调用会多一次限流桶写入
    // （rate_limits 在 60s 真实窗边界上语句数非确定，docs/sql-baseline.json 的 note 早已记着这条），
    // 不预热就会把"首调用开销"当成规模项，量出 −0.02 这种假斜率（第十五轮实测：4→3）。
    const warm = entry.payload(ctx, entry.at[0])
    const warmRes = entry.channel === 'admin'
      ? await be.handleAdmin(env, `warm-${entry.name.slice(2)}`, ADMIN_KEY, warm)
      : await be.handlePublic(env, `warm-${entry.name.slice(2)}`, warm)
    if (warmRes.code !== -1 && warmRes.code !== 0) throw new Error(`${entry.name} 预热失败: ${warmRes.message}`)
    const point = []
    for (const n of entry.at) {
      const payload = entry.payload(ctx, n)
      const s0 = D1.__counters.statements
      const r0 = D1.__counters.roundTrips
      const w0 = D1.__counters.rowsWritten
      const res = entry.channel === 'admin'
        ? await be.handleAdmin(env, entry.name.slice(2), ADMIN_KEY, payload)
        : await be.handlePublic(env, entry.name.slice(2), payload)
      if (res.code !== 0) throw new Error(`${entry.name} 规模 ${n} 驱动失败: ${res.message || JSON.stringify(res)}`)
      point.push({ n, statements: D1.__counters.statements - s0, roundTrips: D1.__counters.roundTrips - r0,
        rowsWritten: D1.__counters.rowsWritten - w0 })
    }
    const span = entry.at[1] - entry.at[0]
    const last = point[point.length - 1]
    rows.push({
      ...entry, point, last,
      rtSlope: span === 0 ? null : (point[1].roundTrips - point[0].roundTrips) / span,
      stSlope: span === 0 ? null : (point[1].statements - point[0].statements) / span,
      maxStatements: Math.max(...point.map((p) => p.statements)),
      maxRoundTrips: last.roundTrips,
      maxRowsWritten: Math.max(...point.map((p) => p.rowsWritten)),
    })
  }
  return { rows }
}

// ── 判据核心（纯函数，可对任意输入反证）────────────────────────────────────
// 第十轮立的规矩：判据要能脱离真实环境被逐条打红，否则「跑一遍没红」不等于「它有牙齿」。
export function evaluate({ rows, hits, sourcesCount, quota }, {
  register = REGISTER, exempt = EXEMPT, budgetExempt = STATEMENT_BUDGET_EXEMPT,
  budget = STATEMENT_BUDGET_FREE, receipt, now = new Date().toISOString(),
} = {}) {
  const out = []
  const push = (id, cond, label, detail) => out.push({ id, ok: Boolean(cond), label, detail })
  const exemptByAction = new Map(exempt.filter((e) => e.action).map((e) => [e.action, e]))
  const exemptSites = new Set(exempt.map((e) => e.site))

  push('A1', rows.length === register.length && register.length > 0,
    'A1 在册 action 全部完成实测', `${rows.length}/${register.length}`)

  for (const r of rows) {
    const named = exemptByAction.get(r.name)
    if (r.fixedShape) {
      // 定形 action（规模不由调用方决定）没有斜率可测，但**必须**声明往返上界，
      // 否则 fixedShape 就是免检通道——登记了却不测任何东西，正是第十二轮「绿色零备份」的形态。
      push('A2', r.at[0] === r.at[1] && typeof r.rtMax === 'number',
        `A2 定形项须声明上界 ${r.name}`, `at=${JSON.stringify(r.at)}｜rtMax=${r.rtMax}`)
      push('A2b', r.maxRoundTrips <= r.rtMax, `A2b 定形往返上界 ${r.name}`, `${r.maxRoundTrips} ≤ ${r.rtMax}`)
      continue
    }
    push('A2', Boolean(named) || r.rtSlope === 0, `A2 往返不随规模增长 ${r.name}`,
      named ? `具名豁免：${named.why.slice(0, 24)}…`
        : `斜率 ${r.rtSlope}｜n=${r.at[0]}→${r.at[1]} 往返 ${r.point[0].roundTrips}→${r.last.roundTrips}`)
  }

  for (const r of rows) {
    const named = budgetExempt.find((e) => e.action === r.name)
    push('A3', r.maxStatements <= budget || Boolean(named),
      `A3 语句预算对账 ${r.name}`, `峰值 ${r.maxStatements} / 预算 ${budget}${named ? '｜具名豁免' : ''}`)
  }
  // 反向也对账：豁免里指向不在册 action 的条目（变异测试 M3 抓到本行原先只在命中时才判，
  // 于是「幽灵豁免」可以长期潜伏不报错——与 lessons-p0「退役必须登记黑名单」同族）
  for (const e of budgetExempt) {
    push('A3b', register.some((x) => x.name === e.action), `A3b 预算豁免须在在册清单内 ${e.action}`)
  }

  // ── 第三把尺三条腿（第四十一轮 R41-H2）：全吃注入数据，反例不碰真仓 ──
  const withRows = rows.filter((r) => Number.isInteger(r.maxRowsWritten) && r.maxRowsWritten >= 0)
  push('A8', rows.length > 0 && withRows.length === rows.length,
    'A8 行写入尺对每个在册 action 都有非负整数读数',
    `${withRows.length}/${rows.length}${withRows.length === rows.length ? '' : '（缺读数 = 尺没接到生产出口，比读到 0 更危险）'}`)
  const anyWrite = rows.some((r) => (r.maxRowsWritten || 0) > 0)
  push('A8b', anyWrite, 'A8b 行写入读数不得全体为 0（零输入不算通过）',
    anyWrite ? `峰值 ${Math.max(...rows.map((r) => r.maxRowsWritten || 0))} 行` : '实测全 0 ⇒ 这条尺没有判定力，别信它的绿')

  const peakRows = Math.max(0, ...rows.map((r) => r.maxRowsWritten || 0))
  const callsPerDay = peakRows > 0 ? Math.floor(DAILY_ROWS_WRITTEN_FREE / peakRows) : 0
  if (quota === undefined) {
    // 未注入 = 本次调用不参与登记对账（旧的纯函数夹具电池走这一支）；
    // 注意它与「查过登记册但没有」是两件事 ⇒ CLI 一律显式传 null，缺件照样红。
    push('A9', true, 'A9 行写入登记册 ⇄ 当场实测双向对账',
      '本次调用未注入登记册（SKIP，不是 PASS）：真跑判据时 CLI 会显式传入内容或 null')
  } else if (quota === null) {
    push('A9', false, 'A9 行写入登记册 ⇄ 当场实测双向对账',
      '缺 docs/d1-write-quota.json ⇒ 跑 `node scripts/check-d1-roundtrips.mjs --update-write-quota` 生成并提交（登记与实测不配套 = 两个真相源）')
  } else {
    const qa = quota.actions || {}
    const measured = Object.fromEntries(rows.map((r) => [r.name, r.maxRowsWritten]))
    const missing = Object.keys(measured).filter((k) => !(k in qa))
    const ghost = Object.keys(qa).filter((k) => !(k in measured))
    const drift = Object.keys(measured).filter((k) => k in qa && qa[k] !== measured[k])
    push('A9', !missing.length && !ghost.length && !drift.length && Object.keys(qa).length > 0,
      'A9 行写入登记册 ⇄ 当场实测双向对账（漏项/幽灵/值漂三类都红）',
      (!missing.length && !ghost.length && !drift.length)
        ? `${Object.keys(qa).length} 项逐值相等（登记即实测）`
        : `漏登 ${missing.length} [${missing.join(', ')}]；幽灵 ${ghost.length} [${ghost.join(', ')}]；漂移 ${drift.length} [${drift.map((k) => `${k} 登记${qa[k]}≠实测${measured[k]}`).join(' , ')}]`)
    push('A10', quota.daily_rows_written_free === DAILY_ROWS_WRITTEN_FREE
      && quota.rows_read_measurable_local === ROWS_READ_MEASURABLE_LOCALLY
      && callsPerDay >= 1,
      'A10 配额口径自洽：常量 ⇄ 登记册同值',
      `${DAILY_ROWS_WRITTEN_FREE} 行写入/日 ÷ 峰值 ${peakRows} 行 = 最重 action 每天约 ${callsPerDay} 次。`
      + `现网真实日用量=${quota.remote_usage}（本机 rows_read 可测=${ROWS_READ_MEASURABLE_LOCALLY}）`)
    // A11（第四十二轮 R42-H1）：声明 ⇄ 回执。UNVERIFIED 只能是"真的没回执"，VERIFIED 必须有落盘回执背书。
    // 三态与 A9 同口径：调用方没注入 receipt（undefined）= 本腿不作数；注入 null = 按"回执面不存在"判。
    if (receipt === undefined) {
      push('A11', true, 'A11 remote_usage 声明 ⇄ 远端回执对账',
        '本次调用未注入回执面（SKIP，不是 PASS）：真跑判据时 CLI 会显式传入回执或 null')
    } else {
      const exp = remoteUsageClaim(receipt)
      const same = quota.remote_usage === exp.claim
      // 新鲜度：VERIFIED 声明必须有"没过期的"回执背书。时刻不参与字符串比较（见上方口径①），
      // 单独按 REMOTE_MAX_AGE_DAYS 判龄，取数时刻缺失也按过期处理。
      const ageOk = exp.claim !== 'VERIFIED' || (exp.at
        ? (Date.parse(now) - Date.parse(exp.at)) <= REMOTE_MAX_AGE_DAYS * 86_400_000
        : false)
      const pathOk = exp.claim === 'UNVERIFIED' ? !quota.remote_usage_receipt
        : quota.remote_usage_receipt === 'docs/d1-remote-usage.json'
      push('A11', same && ageOk && pathOk, 'A11 remote_usage 声明 ⇄ 远端回执对账（虚报、落后、过期三侧都要红）',
        same && ageOk && pathOk ? `两侧同态=${exp.claim}｜回执 @${exp.at}`
          : !same ? `登记册写 ${quota.remote_usage} 而回执推导应为 ${exp.claim} ⇒ 声明落后或无据`
            : !ageOk ? `回执时刻缺失或已超 ${REMOTE_MAX_AGE_DAYS} 天（@${exp.at || '无'}）⇒ 过期的 VERIFIED 等于没取到`
              : `VERIFIED 却指错回执路径（${quota.remote_usage_receipt || 'null'}）`)
    }
  }
  push('A6', sourcesCount > 0, 'A6 源码扫描面非空', `${sourcesCount} 个文件`)
  for (const h of hits) {
    push('A7', exemptSites.has(h.site), `A7 循环内 DB 调用已具名豁免 ${h.site}`, `经由 ${h.via} @L${h.line}`)
  }
  if (!hits.length) push('A7', false, 'A7 扫描零命中（枚举器可能失效，须人工复核）')
  const dead = exempt.filter((e) => !hits.some((h) => h.site === e.site))
  push('A7b', dead.length === 0, 'A7b 豁免清单无死件（每项仍命中真实扫描结果）',
    dead.length ? `潜伏死豁免: ${dead.map((d) => d.site).join(', ')}` : `${exempt.length} 条全部在册命中`)
  push('A6b', exempt.every((e) => typeof e.why === 'string' && e.why.length > 20),
    'A6b 豁免条目必须逐条写明原因', `${exempt.filter((e) => (e.why || '').length > 20).length}/${exempt.length}`)
  return out
}

async function main() {
  const { rows } = await measure()
  const measuredNow = Object.fromEntries(rows.map((r) => [r.name, r.maxRowsWritten]))
  if (process.argv.includes('--update-write-quota')) {
    const peak = Math.max(0, ...rows.map((r) => r.maxRowsWritten || 0))
    let receipt = null
    try { receipt = JSON.parse(readFileSync(REMOTE_USAGE_FILE, 'utf8')) } catch { receipt = null }
    const ru = remoteUsageClaim(receipt)
    const doc = {
      note: '本件由 `node scripts/check-d1-roundtrips.mjs --update-write-quota` 生成；A9 拿它与当场实测双向对账，手改即红。峰值口径 = 各 action 两端规模里较大者。',
      generatedUtc: new Date().toISOString(),
      daily_rows_written_free: DAILY_ROWS_WRITTEN_FREE,
      daily_rows_read_free: 5_000_000,
      source: 'cloudflare/cloudflare-docs src/content/partials/workers/d1-pricing.mdx:7-8（本机 gh api contents 现取 @2026-09-28T01:41:11Z）；强制执行见 src/content/changelog/d1/2026-09-01-d1-free-tier-limit-enforcement.mdx:9',
      peakRowsWritten: peak,
      callsPerDayAtPeak: peak > 0 ? Math.floor(DAILY_ROWS_WRITTEN_FREE / peak) : null,
      rows_read_measurable_local: ROWS_READ_MEASURABLE_LOCALLY,
      remote_usage: ru.claim,
      remote_usage_at: ru.at,
      remote_usage_max_age_days: REMOTE_MAX_AGE_DAYS,
      remote_usage_why: ru.why,
      remote_usage_receipt: ru.claim === 'VERIFIED' ? 'docs/d1-remote-usage.json' : null,
      actions: measuredNow,
    }
    writeFileSync(WRITE_QUOTA_FILE, JSON.stringify(doc, null, 2) + '\n')
    console.log(`[d1-roundtrip] 已写 ${relative(root, WRITE_QUOTA_FILE)}：峰值 ${peak} 行 ⇒ 约 ${doc.callsPerDayAtPeak} 次/日，登记 ${Object.keys(measuredNow).length} 项`)
    process.exit(0)
  }
  let quota = null
  try { quota = JSON.parse(readFileSync(WRITE_QUOTA_FILE, 'utf8')) } catch { quota = null }
  // 回执面显式注入：读不到就是 null（"查过、没有"），与"没查"（undefined）是两件事
  let receipt = null
  try { receipt = JSON.parse(readFileSync(REMOTE_USAGE_FILE, 'utf8')) } catch { receipt = null }
  const sources = collectSources(join(root, 'functions'))
  const hits = scanLoopedDbCalls(sources, root)
  let aborted = false
  for (const v of evaluate({ rows, hits, sourcesCount: sources.length, quota }, { receipt })) {
    console.log(`${v.ok ? 'PASS' : 'FAIL'}  ${v.label}${v.detail ? ` (${v.detail})` : ''}`)
    if (v.ok) pass++
    else failures.push(v.label)
    if (v.id === 'A1') aborted = !v.ok
  }
  if (aborted) return finish()

  // A4 度量工具自证：batch(N) 计「1 次往返 / N 条语句」，且第 2 条撞主键要整批回滚
  const pdb = openSqlite([readFileSync(join(root, 'db', 'schema.sql'), 'utf8')])
  pdb.prepare('INSERT INTO categories (_id, name, type, "order") VALUES (?, ?, ?, ?)').run('c1', 'A', 'x', 1)
  const pD1 = createMeteredD1(pdb)
  const s0 = pD1.__counters.statements
  const r0 = pD1.__counters.roundTrips
  await pD1.batch([
    pD1.prepare('INSERT INTO categories (_id, name, type, "order") VALUES (?, ?, ?, ?)').bind('c2', 'B', 'x', 2),
    pD1.prepare('INSERT INTO categories (_id, name, type, "order") VALUES (?, ?, ?, ?)').bind('c3', 'C', 'x', 3),
  ])
  okLine(pD1.__counters.statements - s0 === 2 && pD1.__counters.roundTrips - r0 === 1,
    'A4 batch(2) 计 2 条语句 / 1 次往返', `语句 ${pD1.__counters.statements - s0}｜往返 ${pD1.__counters.roundTrips - r0}`)
  let rolledBack = false
  try {
    await pD1.batch([
      pD1.prepare('INSERT INTO categories (_id, name, type, "order") VALUES (?, ?, ?, ?)').bind('c4', 'D', 'x', 4),
      pD1.prepare('INSERT INTO categories (_id, name, type, "order") VALUES (?, ?, ?, ?)').bind('c1', 'dup', 'x', 5),
    ])
  } catch {
    rolledBack = pdb.prepare("SELECT COUNT(*) AS c FROM categories WHERE _id = 'c4'").get().c === 0
  }
  okLine(rolledBack, 'A4b batch 第 2 条撞主键 ⇒ 整批回滚（对齐 D1 abort 语义）')

  // A5 库存不足必须零残留：三项各买 2、末项只够 1 ⇒ 前两项也不得被扣
  const sdb = openSqlite([
    readFileSync(join(root, 'db', 'schema.sql'), 'utf8'),
    readFileSync(join(root, 'db', 'seed.sql'), 'utf8'),
  ])
  const ids = sdb.prepare('SELECT _id FROM products WHERE enabled = 1 ORDER BY _id LIMIT 3').all().map((r) => r._id)
  for (const id of ids) sdb.prepare('UPDATE products SET stock = 10 WHERE _id = ?').run(id)
  sdb.prepare('UPDATE products SET stock = 1 WHERE _id = ?').run(ids[2])
  const sD1 = createMeteredD1(sdb)
  const sBe = await import(pathToFileURL(join(root, 'functions', 'lib', 'backend.js')).href)
  const snap = () => JSON.stringify(sdb.prepare(
    `SELECT _id, stock FROM products WHERE _id IN (${ids.map(() => '?').join(',')}) ORDER BY _id`).all(...ids))
  const before = snap()
  const badRes = await sBe.handlePublic({ DB: sD1, ADMIN_KEY: 'x' }, 'createOrder', {
    roomNumber: 'rt-a5', wechat: 'w', items: ids.map((id) => ({ productId: id, quantity: 2 })),
  })
  okLine(badRes.code === -1, 'A5 库存不足被拒', badRes.message || '')
  okLine(before === snap(), 'A5b 部分扣减无残留（补偿把已扣项全部回补）',
    `前 ${before}｜后 ${snap()}`)

  return finish(hits.length)
}

function finish(loopHits = 0) {
  const failed = failures.length
  console.log(`\n==== 结果: ${pass} 通过 / ${failed} 失败 ====`)
  if (failed) { console.log('失败项:'); failures.forEach((f) => console.log('  - ' + f)); process.exit(1) }
  let qk = ''
  try {
    const j = JSON.parse(readFileSync(WRITE_QUOTA_FILE, 'utf8'))
    qk = `｜行写入峰值 ${j.peakRowsWritten} ⇒ 最重 action 约 ${j.callsPerDayAtPeak} 次/日｜现网用量 ${j.remote_usage}`
  } catch { qk = '｜行写入登记册缺失（A9 已判红）' }
  console.log(`[d1-roundtrip] OK 在册 ${REGISTER.length} 项、循环内 DB 调用命中 ${loopHits} 处（全部具名豁免）、语句预算 ${STATEMENT_BUDGET_FREE}${qk}`)
  process.exit(0)
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((e) => { console.error('[d1-roundtrip] 判据自身异常:', e); process.exit(2) })
}
