// 第四十三轮夹具①：**文档里印的命令有没有跟现实对过账**（D1~D6）。
// 立它的读数（本机实测 @2026-09-28）：durable 文档里 code-span 命令 **90 条提及、3 条不成立**
// （`docs/implementation-plan-2026-08-08.md:11/113/223` 的 `npm run predeploy` = CloudBase 时代死命令），
// 另有 1 条 `node scripts/X.mjs` 是**用法骨架占位符**、1 条在册门禁别名先前无人提及。
// 难点不是抓到，而是**不把历史与模板误判成缺陷** ⇒ 本文件对三类面各钉一条方向相反的断言。
// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdtempSync, rmSync, readdirSync, existsSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { copyGateScripts } from './helpers/copyGateScripts.mjs'
import { assertCliRan } from './helpers/cliLeg.js'
import { evaluate, extractCommands, collectDocs, readAliases, renderGateTable, syncGateTable, registryBody, normalizeEol, collectDocsStaged, stagedDocPaths, stagedFace, gitShowStaged } from '../scripts/check-doc-commands.mjs'

const ROOT = resolve(fileURLToPath(import.meta.url), '../..')
const SCRIPT = join('scripts', 'check-doc-commands.mjs')
const DIR = mkdtempSync(join(tmpdir(), 'dcom-'))
const state = (rows, id) => rows.find((r) => r.id === id)

const doc = (path, src) => ({ path, src })
const AL = [{ name: 'verify:ok', cmd: 'node scripts/ok.mjs' }, { name: 'lint', cmd: 'oxlint' }]
const REG = { archive_faces: [], observed_utc: '2026-09-28T00:00:00Z' }
const run = (docs, extra = {}) => evaluate({
  docs, aliases: extra.aliases || AL, registry: extra.registry || REG,
  fileExists: extra.fileExists || (() => true), entryMd: extra.entryMd === undefined ? defaultEntryMd() : extra.entryMd,
})
function defaultEntryMd() {
  try { return readFileSync(join(ROOT, 'docs', 'cli-entrypoints.md'), 'utf8') } catch { return '' }
}

describe('文档命令对账 · 正例与分母', () => {
  it('全部命令成立 ⇒ D1~D6 齐绿，且 D1 把三类面的计数都印出来', () => {
    const readme = renderGateTable(AL) + '\n另见 `npm run verify:ok`'
    const { rows } = run([doc('README.md', readme)])
    expect(rows.filter((r) => r.ok !== true).map((r) => r.id)).toEqual([])
    expect(state(rows, 'D1').detail).toMatch(/claim \d+ \/ template \d+ \/ archive \d+/)
  })

  it('真仓面非空（禁"零输入=通过"），且抽取只认真实文档目录', () => {
    const docs = collectDocs(ROOT)
    const aliases = readAliases(ROOT)
    expect(docs.length).toBeGreaterThan(10)
    expect(aliases.length).toBeGreaterThan(30)
    const reg = JSON.parse(readFileSync(join(ROOT, 'docs', 'doc-commands.json'), 'utf8'))
    const { counts } = evaluate({ docs, aliases, registry: reg, fileExists: (f) => existsReal(f), entryMd: defaultEntryMd() })
    expect(counts.mentions).toBeGreaterThan(50)
    // 真面必须已经全绿：这条断言的意义是"报告里写的绿"当场可复算，不是我相信它绿
    expect(counts.broken).toBe(0)
  })
})

function existsReal(f) {
  try { readFileSync(join(ROOT, f)); return true } catch { return false }
}

describe('文档命令对账 · 三类面各一正一反', () => {
  it('现行主张里印了不存在的别名 ⇒ D2 红并带 文件:行号', () => {
    const { rows } = run([doc('README.md', '先跑一行说明\n然后 `npm run gone:alias`')])
    expect(state(rows, 'D2').ok).toBe(false)
    expect(state(rows, 'D2').detail).toContain('README.md:2')
    expect(state(rows, 'D2').detail).toContain('npm run gone:alias')
  })

  it('历史归档面内：同一条死命令不判缺陷，但**必须带未过期的 exempt_until**', () => {
    const src = doc('docs/plan-2026-08-08.md', '`npm run predeploy` 已随迁移消失')
    const green = run([src], { registry: { archive_faces: [{ path: 'docs/plan-2026-08-08.md', exempt_until: '2099-01-01' }], observed_utc: '2026-09-28T00:00:00Z' } })
    expect(state(green.rows, 'D2').ok).toBe(true)
    expect(state(green.rows, 'D1').detail).toContain('archive 1')
    const expired = run([src], { registry: { archive_faces: [{ path: 'docs/plan-2026-08-08.md', exempt_until: '2026-09-01' }], observed_utc: '2026-09-28T00:00:00Z' } })
    expect(state(expired.rows, 'D2').ok).toBe(false)
    expect(state(expired.rows, 'D4').ok).toBe(false)
  })

  it('模板占位不判红，且反向腿证明**真文件名不会被占位形状吞掉**', () => {
    const tpl = run([doc('docs/x.md', '用法骨架：`node scripts/X.mjs --fixture F`')])
    expect(state(tpl.rows, 'D2').ok).toBe(true)
    expect(state(tpl.rows, 'D3').ok).toBe(false) // 面里一个真名样本都没有 ⇒ 本腿无对象，判未成立不判通过
    const both = run([doc('docs/x.md', '骨架 `node scripts/X.mjs`；真跑 `node scripts/ok.mjs`')],
      { fileExists: (p) => p === 'scripts/ok.mjs' })
    expect(state(both.rows, 'D3').ok).toBe(true)
    const eaten = run([doc('docs/x.md', '`node scripts/okX.mjs` 是真实存在的文件')], { fileExists: () => true })
    expect(state(eaten.rows, 'D3').ok).toBe(false)
    expect(state(eaten.rows, 'D3').detail).toContain('被占位形状误吞')
  })
})

describe('文档命令对账 · 反向对账与生成物', () => {
  it('门禁别名在册却任何文档都不提 ⇒ D5 红；补一条具名理由即绿', () => {
    // verify:quiet 与它指向的 quiet.mjs 都不在文档里 ⇒ "有闸没人知道"
    const { rows } = run([doc('README.md', renderGateTable([{ name: 'verify:loud', cmd: 'node scripts/loud.mjs' }]) + '\n跑 `npm run verify:loud`')],
      { aliases: [{ name: 'verify:loud', cmd: 'node scripts/loud.mjs' }, { name: 'verify:quiet', cmd: 'node scripts/quiet.mjs' }] })
    expect(state(rows, 'D5').ok).toBe(false)
    expect(state(rows, 'D5').detail).toContain('verify:quiet')
    const ok = run([doc('README.md', '跑 `npm run verify:loud`' + '\n')], {
      aliases: [{ name: 'verify:loud', cmd: 'node scripts/loud.mjs' }, { name: 'verify:quiet', cmd: 'node scripts/quiet.mjs' }],
      registry: { archive_faces: [], observed_utc: '2026-09-28T00:00:00Z', undocumented_gates: [{ alias: 'verify:quiet', reason: '只在 e2e 前置用，实测 3 处调用点（`grep -c verify:quiet .github/workflows/*` = 3）' }] },
    })
    expect(state(ok.rows, 'D5').ok).toBe(true)
  })

  it('README 门禁块 ⇄ package.json 双向：缺行/幽灵行/没有块 各红一次', () => {
    const aliases = [{ name: 'verify:a', cmd: 'node scripts/a.mjs' }, { name: 'check:b', cmd: 'node scripts/b.mjs' }]
    const table = renderGateTable(aliases)
    const good = run([doc('README.md', table)], { aliases })
    expect(state(good.rows, 'D6').ok).toBe(true)
    const missing = run([doc('README.md', table.replace('| `npm run check:b` | b.mjs |', ''))], { aliases })
    expect(state(missing.rows, 'D6').ok).toBe(false)
    expect(state(missing.rows, 'D6').detail).toContain('缺行')
    // 幽灵行必须**插在块内**（表外塞一行本就不该被认——那正是块边界的作用，顺带钉住它）
    const ghostSrc = table.replace('<!-- gate-table:end -->', '| `npm run check:gone` | gone.mjs |\n<!-- gate-table:end -->')
    expect(ghostSrc).not.toBe(table)
    const ghost = run([doc('README.md', ghostSrc)], { aliases })
    expect(state(ghost.rows, 'D6').ok).toBe(false)
    expect(state(ghost.rows, 'D6').detail).toContain('幽灵行')
    expect(state(ghost.rows, 'D6').detail).toContain('check:gone')
    const outside = run([doc('README.md', table + '\n| `npm run check:out` | out.mjs |')], { aliases })
    expect(state(outside.rows, 'D6').ok).toBe(true)
    const noblock = run([doc('README.md', '没有生成块')], { aliases })
    expect(state(noblock.rows, 'D6').ok).toBe(false)
  })

  it('syncGateTable 有锚点就插、有块就换、没锚点就拒（不硬塞）', () => {
    const t = '<!-- gate-table:begin -->\nX\n<!-- gate-table:end -->\n'
    expect(syncGateTable('## 功能一览\n内容', t).action).toBe('inserted')
    expect(syncGateTable('前\n' + t + '\n## 功能一览', t.replace('X', 'Y')).action).toBe('replaced')
    expect(syncGateTable('什么锚点都没有', t).action).toBe('no-anchor')
  })

  it('抽取只认 code-span：散文里的 npm run 不入面（否则"叙述"会被当指令判红）', () => {
    const got = extractCommands('我们常说 npm run verify:ok，但真正要跑的是 `npm run lint`')
    expect(got.length).toBe(1)
    expect(got[0].target).toBe('lint')
  })
})

describe('入口通道真跑（只 import 纯函数不算跑过入口）', () => {
  const cli = (args, env = {}) => {
    const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, ...env }, timeout: 120_000 })
    assertCliRan(r, { label: `check:doc-commands ${args.join(' ')}`, budgetMs: 120_000 })
    return { rc: r.status, out: `${r.stdout || ''}${r.stderr || ''}` }
  }
  const f = (name, obj) => { const p = join(DIR, name); writeFileSync(p, JSON.stringify(obj), 'utf8'); return p }

  it('--fixture 喂一份不成立的命令 ⇒ rc=1 且 D2 红', () => {
    const BADE = [{ name: 'lint', cmd: 'oxlint' }]
    const p = f('bad.json', [{ path: 'README.md', src: renderGateTable(BADE) + '\n跑 `npm run nope-not-here`' }])
    const a = f('aliases.json', BADE)
    const { rc, out } = cli(['--fixture', p, '--aliases', a])
    expect(rc, out.slice(-500)).toBe(1)
    expect(out).toContain('GATE-FAIL')
    expect(out).toContain('nope-not-here')
  })

  it('--fixture 喂全绿面 ⇒ rc=0，门面行印 claim/template/archive 三个数', () => {
    const ALIAS = [{ name: 'verify:lint', cmd: 'node scripts/lint-wrap.mjs' }, { name: 'lint', cmd: 'oxlint' }]
    const p = f('good.json', [{ path: 'README.md', src: renderGateTable(ALIAS) + '\n跑 `npm run lint` 与 `npm run verify:lint`' }])
    const a = f('aliases.json', ALIAS)
    const { rc, out } = cli(['--fixture', p, '--aliases', a])
    expect(rc, out.slice(-500)).toBe(0)
    expect(out).toContain('GATE-PASS doc-commands')
  })

  it('--inject-red 演习 ⇒ rc=1，注入行带 INJECTED 可与真产物区分', () => {
    const GAL = [{ name: 'verify:lint', cmd: 'node scripts/lint-wrap.mjs' }]
    const p = f('inj.json', [{ path: 'README.md', src: renderGateTable(GAL) + '\n`npm run verify:lint`' }])
    const a = f('aliases.json', GAL)
    const { rc, out } = cli(['--fixture', p, '--aliases', a, '--inject-red'])
    expect(rc, out.slice(-500)).toBe(1)
    expect(out).toContain('INJECTED.md')
  })
})

/**
 * 第四十九轮 R49-H2：生成件里的 `counts` 到底是"现值"还是"快照"。
 * 一手事实（@2026-09-28 本机）：`docs/doc-commands.json` 记 mentions=196，而当场跑判据印 202 ——
 * 漂了 6 条却没有任何一条判据报错，因为**没有任何判据读 counts**。上一轮我据此否证了"加一条 D7 逼 --update 同步"，
 * 本轮把那个判断变成**会红的证据**：第 1 条钉措辞、第 2 条证"无消费者"、第 3 条防它 vacuous。
 */
describe('registry 的 counts 是快照不是现值（R49-H2）', () => {
  const face = [{ path: 'docs/old.md', exempt_until: '2099-01-01T00:00:00Z' }]
  const docsA = [doc('README.md', renderGateTable(AL) + '\n`npm run verify:ok`'), doc('docs/old.md', '死命令 `npm run predeploy` 只在归档面里')]
  const regWith = (over) => ({ archive_faces: face, observed_utc: '2026-09-28T00:00:00Z', ...over })
  const verdictOf = (res) => res.rows.map((r) => `${r.id}|${r.ok}|${r.detail}`).sort()

  it('registryBody 的 note 必须写明"as-of 快照 + 禁止当现值引用"，observed_utc 透传（防 --update 重写时丢字）', () => {
    const body = registryBody({ mentions: 1, claim: 1, broken: 0 }, face, '2026-09-28T00:00:00Z')
    expect(body.schema).toBe('chaoshi-doc-commands-v1')
    expect(body.note).toContain('as-of 快照')
    expect(body.note).toContain('禁止当现值用')
    expect(body.observed_utc).toBe('2026-09-28T00:00:00Z')
    expect(body.archive_faces).toEqual(face)
  })

  it('无消费者证明：垃圾 counts 不得改变 D1~D6 任何一项；D7 的 ok 同样不变，但 detail 必须点名漂移', () => {
    // R49 立这条时说的是"六条判定的 id/ok/detail 全不变"。第五十轮加了 D7 之后，`counts` **多了一个读者**，
    // 所以断言面要按事实改写：判定（ok）仍与 counts 无关，只有"报不报"变了 —— 这正是"只报不拦"的可证形式。
    const six = (reg) => run(docsA, { registry: reg }).rows.filter((r) => /^D[1-6]$/.test(r.id)).map((r) => `${r.id}|${r.ok}|${r.detail}`).sort()
    const junkCounts = { docs: 0, aliases: 0, mentions: 99999, claim: -1, template: 'x', archive: null, broken: 42 }
    expect(six(regWith({ counts: junkCounts }))).toEqual(six(regWith({})))

    const clean = run(docsA, { registry: regWith({}) }).rows.find((r) => r.id === 'D7')
    const dirty = run(docsA, { registry: regWith({ counts: junkCounts }) }).rows.find((r) => r.id === 'D7')
    expect(dirty.ok, '登记册漂了不许把 D7 判红（零消费者的生成件不拦路；要拦请用 --check）').toBe(clean.ok)
    expect(dirty.detail).toContain('mentions 册上 99999 → 现算')
  })

  it('对偶（防上一条空转）：同一 registry 只改 observed_utc 让归档面到期 ⇒ 判定必须变（registry 确实被读，只是 counts 不被读）', () => {
    const live = run(docsA, { registry: regWith({}) })
    const expired = run(docsA, { registry: regWith({ observed_utc: '2099-02-01T00:00:00Z' }) })
    expect(verdictOf(live)).not.toEqual(verdictOf(expired))
    expect(state(expired.rows, 'D2').ok).not.toBe(true)
    expect(state(expired.rows, 'D2').detail).toContain('不成立 1 条')
    expect(state(expired.rows, 'D4').detail).toContain('已过期仍挂着')
  })
})

/**
 * 第四十九轮 R49-H2 的第二条：`--update` 生成的 README 块**必须幂等**。
 * 一手测量（@2026-09-28 本机）：连跑三次 `--update` ⇒ README 三个不同 sha，
 * `<!-- gate-table:end -->` 与 `## 功能一览` 之间的空行从 4 涨到 7。根因在字符串层：
 * `renderGateTable()` 返回值自带尾换行，而写回又加一个 `'\n'`、正则只吃一个 ⇒ 每次净增一行。
 * D6 判的是**内容**（缺行/幽灵行），空行漂移它看不见 ⇒ 幂等性必须由本夹具钉住。
 */
describe('README 生成块幂等（R49-H2）', () => {
  const table = renderGateTable(AL)
  const src = `# t\n\n<!-- gate-table:begin -->\n旧块\n<!-- gate-table:end -->\n\n\n## 功能一览\n\n正文\n`
  const gaps = (s) => /\n*/.exec(s.slice(s.indexOf('<!-- gate-table:end -->') + '<!-- gate-table:end -->'.length))[0].length

  it('正向：连写两次必须逐字节相同，且块后的空行数一格不多不少', () => {
    const once = syncGateTable(src, table).src
    const twice = syncGateTable(once, table).src
    expect(twice).toBe(once)
    expect(gaps(once)).toBe(gaps(twice))
    expect(gaps(once), '尾换行归一后应恰好留一个换行再接原空行').toBeLessThanOrEqual(3)
  })

  it('反向自证（夹具自己要有牙齿）：按缺陷写法 table + 换行 再跑一次 ⇒ 必须真的多出一行', () => {
    const buggy = (s) => s.replace(/<!-- gate-table:begin -->[\s\S]*?<!-- gate-table:end -->\n?/, table + '\n' + '\n')
    const one = buggy(src)
    expect(gaps(one)).toBeGreaterThan(gaps(src))
    expect(gaps(buggy(one))).toBeGreaterThan(gaps(one))
    expect(gaps(twiceOf(syncGateTable)(src, table))).toBe(gaps(src))
  })
})

/** 用被测函数本身做一次幂等复跑，给上一条反向自证当对照组。 */
function twiceOf(fn) {
  return (s, t) => fn(fn(s, t).src, t).src
}

/**
 * D7 / `--check`（第五十轮 R50-H3）：**写侧要有读侧**。
 * 上游形状三处对照（本轮 gh api 取原文）：`django/django` `makemigrations --check`
 * （help："Exit with a non-zero status if model changes are missing migrations and don't actually write them.
 * Implies --dry-run."，实现 `:117-119` 置 dry_run、`:263-264` `if check_changes: sys.exit(1)`）；
 * `sqlalchemy/alembic` 干脆把 `check` 做成独立命令（`alembic/command.py:320`，diff 非空抛
 * `AutogenerateDiffsDetected` 并把 diffs 印进消息）；`eslint/eslint` 的 `--fix-dry-run`（`lib/options.js:34`）。
 * 分工要说清：README 那块**有读者**（它就是给人看的门禁表）⇒ 逐字节相等进 ok；
 * 登记册零消费者 ⇒ 只报不拦（第四十九轮已实测否证"逼每次改动都补一笔重生提交"那条闸的形状），
 * 要连它一起判 ⇒ 显式 `--check`。
 */
describe('D7 生成块逐字节 + --check 读侧（写侧的读侧）', () => {
  const AL2 = [{ name: 'verify:a', cmd: 'node scripts/a.mjs' }, { name: 'check:b', cmd: 'node scripts/b.mjs' }]
  const tableOf = (aliases) => renderGateTable(aliases)
  const readmeWith = (aliases) => {
    const head = '# x\n\n## 功能一览\n\n正文\n'
    return doc('README.md', syncGateTable(head, tableOf(aliases)).src)
  }
  const d7 = (rows) => rows.find((r) => r.id === 'D7')
  const regFor = (docs, aliases) => {
    const { counts } = evaluate({ docs, aliases, fileExists: () => true, registry: { archive_faces: [], counts: {}, note: '', schema: 'x' } })
    return registryBody(counts, [])
  }

  it('正例：README 就是生成器现在会写出的那块 ⇒ D7 绿且印"逐字节相等"', () => {
    const docs = [readmeWith(AL2)]
    const reg = regFor(docs, AL2)
    const { rows } = evaluate({ docs, aliases: AL2, fileExists: () => true, registry: reg })
    const r = d7(rows)
    expect(r.ok, r.detail).toBe(true)
    expect(r.detail).toContain('逐字节相等')
    expect(r.detail).toContain('counts/note 与生成器输出一致')
  })

  it('反例：手改一个字符（多一个空格）⇒ D7 判红并点名跑哪条命令重生（内容对得上、字节对不上，正是 D6 看不见的那半）', () => {
    const clean = readmeWith(AL2)
    const tampered = doc('README.md', clean.src.replace('| `npm run verify:a` |', '| `npm run verify:a`  |'))
    expect(tampered.src).not.toBe(clean.src)
    const { rows } = evaluate({ docs: [tampered], aliases: AL2, fileExists: () => true, registry: REG })
    const r = d7(rows)
    expect(r.ok).toBe(false)
    expect(r.detail).toContain('漂了')
    expect(r.detail).toContain('check-doc-commands.mjs --update')
  })

  it('反例：README 缺席 / 锚点丢失 ⇒ 两种形状分别点名，不得与"已同步"同形', () => {
    const noReadme = d7(evaluate({ docs: [doc('SECURITY.md', 'x')], aliases: AL2, fileExists: () => true, registry: REG }).rows)
    expect(noReadme.ok).toBe(false)
    expect(noReadme.detail).toContain('没有 README.md')
    const noAnchor = d7(evaluate({ docs: [doc('README.md', '# 只有标题\n')], aliases: AL2, fileExists: () => true, registry: REG }).rows)
    expect(noAnchor.ok).toBe(false)
    expect(noAnchor.detail).toContain('无处可插')
  })

  it('登记册漂移：counts 少一条 ⇒ 只在 detail 里点名到子键，**不**翻转 D7 的 ok（零消费者的生成件不拦路）', () => {
    const docs = [readmeWith(AL2)]
    const reg = regFor(docs, AL2)
    const stale = { ...reg, counts: { ...reg.counts, mentions: reg.counts.mentions - 2 } }
    const r = d7(evaluate({ docs, aliases: AL2, fileExists: () => true, registry: stale }).rows)
    expect(r.ok, 'README 没漂 ⇒ 登记册那一半只报不拦').toBe(true)
    expect(r.detail).toContain('counts{mentions 册上')
    expect(r.detail).toContain('现算')
  })

  it('真入口回执：`--check` 对真面跑 ⇒ rc=0 且两个生成物都报一致；与 `--update` 同时给必须 rc=2', () => {
    const cli = (args) => {
      const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: ROOT, encoding: 'utf8', timeout: 120_000 })
      return { rc: r.status, out: `${r.stdout || ''}${r.stderr || ''}` }
    }
    const ok = cli(['--check'])
    expect(ok.rc, ok.out.slice(-600)).toBe(0)
    expect(ok.out).toContain('--check OK 两个生成物都等于生成器输出')
    const both = cli(['--check', '--update'])
    expect(both.rc, both.out.slice(-400)).toBe(2)
    expect(both.out).toContain('互斥')
  })

  it('变异体：把 D7 的逐字节比较恒置 false ⇒ 同一份手改 README 必须被读成绿（证明红因真是那次比较）', async () => {
    const clean = readmeWith(AL2)
    const tampered = [doc('README.md', clean.src.replace('| `npm run verify:a` |', '| `npm run verify:a`  |'))]
    const before = d7(evaluate({ docs: tampered, aliases: AL2, fileExists: () => true, registry: REG }).rows)
    expect(before.ok, '对照组：未变异时必须判红').toBe(false)
    const dir = mkdtempSync(join(tmpdir(), 'dcom-mut-'))
    const local = copyGateScripts(ROOT, dir, 'check-doc-commands.mjs')
    const p = join(local, 'check-doc-commands.mjs')
    const src = readFileSync(p, 'utf8')
    const mutated = src.replace(
      'const drifted = !!readme && synced.src !== null && synced.src !== readme.src',
      'const drifted = false')
    expect(mutated, '变异锚点已失效（脚本改形，夹具必须同步）').not.toBe(src)
    writeFileSync(p, mutated, 'utf8')
    const mod = await import(pathToFileURL(p).href)
    const after = mod.evaluate({ docs: tampered, aliases: AL2, fileExists: () => true, registry: REG }).rows.find((r) => r.id === 'D7')
    expect(after.ok, '摘掉比较后仍判红 ⇒ 这条腿没打在被告分支上（红因来自别处）').toBe(true)
    expect(after.detail).toContain('逐字节相等')
    rmSync(dir, { recursive: true, force: true })
  })
})

/**
 * 取数面必须与机器无关（第五十轮：本机全绿、CI 判红的一手根因）。
 * 读数：本机 `mentions=205`，CI（Linux/LF）同一份提交算出 **224**，差 19 条。
 * 机制：`CODE_SPAN_RE` 的围栏分支要求代码块标签后紧跟 LF；本机 `core.autocrlf=true` 的检出是 CRLF
 * ⇒ **整块围栏代码里的命令主张在 Windows 侧从来不可见**（不是 CI 多事，是本机长期漏判 19 条）。
 * 正解：读来判的那一侧归一行尾（`collectDocs` 内的 `normalizeEol`），写回的那一侧保持文件原有形态（见 main 的 eol 分支）。
 */
describe('行尾不得改变判定（本机 205 / CI 224 那次红的根因面）', () => {
  const LF = String.fromCharCode(10)
  const CRLF = String.fromCharCode(13, 10)
  it('同一段围栏命令：CRLF 原文抽不到（旧漏判面），归一后抽得到', () => {
    const md = ['标题', '', '```bash', 'npm run verify:docs', '```', ''].join(LF)
    const crlf = md.split(LF).join(CRLF)
    expect(extractCommands(crlf).map((c) => c.target)).not.toContain('verify:docs')
    expect(extractCommands(normalizeEol(crlf)).map((c) => c.target)).toContain('verify:docs')
  })

  it('真面取数已经是 LF（一个 CR 都不许留），且台账 counts 等于当场重算的值', () => {
    const docs = collectDocs()
    expect(docs.length).toBeGreaterThan(20)
    expect(docs.filter((d) => d.src.includes(String.fromCharCode(13))).length, 'collectDocs 没归一行尾 ⇒ 台账又是机器相关的量').toBe(0)
    const mentions = docs.reduce((n, d) => n + extractCommands(d.src).length, 0)
    const reg = JSON.parse(readFileSync(join(ROOT, 'docs', 'doc-commands.json'), 'utf8'))
    expect(mentions, '册上 counts 与当场重算不符 ⇒ --update 没跑或判据又变成机器相关').toBe(reg.counts.mentions)
  })
})

// 第五十三轮 E1（R53-H4）：把"台账漂移"从**只报**升为**阻断**的接线，必须自己长出牙齿。
// 一手（本轮 03:36 实测）：同一份人为过期的台账（`mentions=42`，真值 231）——
//   默认档 `verdict=GREEN rc=0` 且照样印 `漂移：…`；`--check` 档 `rc=1` 并给出处置命令。
//   而 `verify` 链与 `ci.yml` 那一步当时跑的都是**默认档** ⇒ 第五十二轮的 CI 红只能等测试腿来报。
describe('E1 台账漂移接闸（严格档必须既被接上、又真有牙齿）', () => {
  it('接线正向：verify 链与 ci.yml 都跑 `--check`；且链里不得残留不带档的裸调用', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
    const chain = String(pkg.scripts.verify || '')
    const ci = readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8')
    expect(chain, 'verify 链里的 check:doc-commands 必须带 --check 档').toContain('npm run check:doc-commands -- --check')
    // 反向半边：裸调用一旦回到链上，本条必须红（否则"接了又被顺手改回去"没人看得见）
    expect(chain.replace(/npm run check:doc-commands -- --check/g, '')).not.toContain('npm run check:doc-commands')
    expect(ci).toContain('npm run check:doc-commands -- --check')
    // 人工档仍在别名里保留（默认档给人看报告，不是删除它）
    expect(pkg.scripts['check:doc-commands']).toBe('node scripts/check-doc-commands.mjs')
  })

  it('牙齿正向：干净检出上先证两侧都绿（对照），再把册改过期 ⇒ `--check` rc=1 且点名子键，默认档仍 rc=0', () => {
    // 人口必须由盘面枚举得出（②-f）：解出来的检出面与 `git ls-files` 不一致时，这条腿的读数没有资格被采信。
    const dir = mkdtempSync(join(tmpdir(), 'dcom-arch-'))
    const tar = join(dir, 'head.tar')
    const arch = spawnSync('git', ['archive', '-o', tar, 'HEAD'], { cwd: ROOT, encoding: 'utf8', timeout: 120_000 })
    expect(arch.status, arch.stderr).toBe(0)
    // 传绝对路径给 tar 会踩两种坑：Git-Bash 的 GNU tar 把 `C:` 当远程主机（Cannot connect to C:），
    // 而 CI 上未必有 bsdtar。所以解包走 **cwd + 相对文件名**，两边都不碰盘符。
    const ex = spawnSync('tar', ['-xf', 'head.tar'], { cwd: dir, encoding: 'utf8', timeout: 120_000 })
    expect(ex.status, ex.stderr).toBe(0)
    // 参考人口必须与夹具**同源**：夹具是 `git archive HEAD` 解出来的，所以这里取
    // HEAD 树（`git ls-tree -r`），不是索引（`git ls-files`）。
    // 一手教训（2026-10-23）：用 ls-files 时，只要工作树里有**已暂存但尚未提交**的新文件
    // （典型场景：`git add -A` 之后再跑测试），索引就会比 HEAD 多一件，本条立刻以
    // 「检出人口 978 ≠ 真面人口 979」假红 —— 而且它红得像是"夹具坏了"，实际是两把尺
    // 量的不是同一棵树。ls-files 在这里还额外受暂存态影响，等于把测试写成对 git 状态敏感。
    const tracked = spawnSync('git', ['ls-tree', '-r', '--name-only', 'HEAD'], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 }).stdout.split('\n').filter(Boolean)
    // 解出来的树**没有 .git** ⇒ 拿 `git ls-files` 去数它的人口只会得到 0，把对照判成失败（本轮第一次就这么红的）。
    // 人口一律由盘面递归枚举得出，并排掉自己刚写的那个 tar。
    const walk = (d, acc = 0) => {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        if (e.isDirectory()) acc = walk(join(d, e.name), acc)
        else if (e.name !== 'head.tar') acc += 1
      }
      return acc
    }
    const listed = walk(dir)
    expect(listed, `检出人口 ${listed} ≠ 真面人口 ${tracked.length} ⇒ 夹具人口不齐平，读数不作数`).toBe(tracked.length)
    const cli = (args) => {
      const r = spawnSync(process.execPath, [join('scripts', 'check-doc-commands.mjs'), ...args],
        { cwd: dir, encoding: 'utf8', timeout: 120_000 })
      return { rc: r.status, out: `${r.stdout || ''}${r.stderr || ''}` }
    }
    try {
      const control = cli(['--check'])
      expect(control.rc, `对照必须先绿，否则反例测的是夹具：${control.out.slice(-400)}`).toBe(0)
      const regPath = join(dir, 'docs', 'doc-commands.json')
      const reg = JSON.parse(readFileSync(regPath, 'utf8'))
      reg.counts.mentions = 42
      writeFileSync(regPath, JSON.stringify(reg, null, 2) + '\n', 'utf8')
      const strict = cli(['--check'])
      expect(strict.rc, '--check 对过期册必须拦').toBe(1)
      expect(strict.out).toContain('mentions 册上 42')
      expect(strict.out).toContain('现算')
      const lenient = cli([])
      // 这条不是"默认档坏了"，而是**它按设计就不拦**（D7 只把 README 那半写进 ok）。
      // 把它写成断言，是为了让下一轮看清：接闸靠的是链上选了哪一档，不是判据本身变严。
      expect(lenient.rc, '默认档按设计只报不拦；若某天它也开始拦，本条必须红并同步这里的说明').toBe(0)
      expect(lenient.out).toContain('漂移：counts{mentions 册上 42')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 180_000)
})

/**
 * ── E2 台账漂移挪到"提交那一刻"（第六十七轮）──────────────────────────────
 * 立它的读数是**同一个红因连栽 4 次**（git log 实测：3c8df89「先 --update 后写正文」、
 * 00b92d4「CHANGELOG 新增命令致台账过期」、89a67db 之后那一笔、以及 65/66 两轮报告各自
 * 记的「本机绿 / CI 红」）。根因不是尺不准，是**顺序**：`docs/doc-commands.json` 的
 * mentions/claim 计的是 CHANGELOG 与 docs/ 正文里的命令提及，所以"先跑 verify 或 --update、
 * 之后再写文档"必然让册子当场过期，而红要等下一次 CI 才现形 ⇒ 每轮都靠一轮远端红来发现。
 *
 * 本块要立的性质只有一句：**漂着的台账不许进库**。它分两半，各自有牙：
 *   ① 接线半边——钩子里真有那条腿，且在 `set -e` 之后（配一条篡改反例，防"接了又被改回去"）；
 *   ② 牙齿半边——在 HEAD 的干净检出上，钩子里那条腿必须绿（= 台账不许带着漂进库），
 *      把册改旧后**同一行**必须红。
 * ② 的命令是从**钩子文件里读出来的**，不是在这里写死的：钩子改了那条腿，本块跟着走，
 * 也就不会测成"另一个我手抄的命令"。
 */
describe('E2 台账漂移挪到提交那一刻（钩子必须拦）', () => {
  const HOOK = join(ROOT, '.githooks', 'pre-commit')
  // 从钩子原文里取那条腿，而不是写死一条命令——否则钩子改了，本块还在测旧命令。
  const hookLeg = () => {
    const hook = readFileSync(HOOK, 'utf8')
    const legs = hook.split('\n').filter((l) => l.includes('check-doc-commands.mjs') && !l.trimStart().startsWith('#'))
    return { hook, legs }
  }

  it('接线半边：钩子里真有那条腿、在 set -e 之后、且不以注释形态出现', () => {
    const { hook, legs } = hookLeg()
    expect(legs, `钩子里该腿出现 ${legs.length} 次，必须恰好 1 次`).toHaveLength(1)
    expect(legs[0].trim()).toBe('node scripts/check-doc-commands.mjs --staged --check')
    expect(legs[0], '腿必须带 --check 档：默认档按设计只报不拦，接了等于没接').toContain('--check')
    // --staged 也是必需项（2026-10-23）：本判据读工作树时，多会话同仓会让"别人未提交的
    // 文档主张"把"我的这笔提交"顶红（两天内各中一次）。少了这个开关，连坐就回来了。
    expect(legs[0], '腿必须带 --staged：提交门禁要判暂存面，不是工作树').toContain('--staged')
    expect(hook.indexOf('set -e')).toBeLessThan(hook.indexOf('check-doc-commands.mjs'))
    // 反向半边：把那条腿换成 no-op，断言必须翻红（证明上面那几条不是在读空气）。
    const tampered = hook.replace(/check-doc-commands\.mjs/g, 'echo-ok.mjs')
    expect(tampered).not.toContain('check-doc-commands.mjs')
    expect(tampered.split('\n').filter((l) => l.includes('echo-ok.mjs') && !l.trimStart().startsWith('#'))).toHaveLength(1)
  })

  // 显式预算（第 95 轮续）：本腿要跑 **4 次** --staged 判定，而每次都要在 158 个文件的 HEAD
  // 检出树上走一遍暂存面。实测单次 27.7s × 4 ≈ 111s，加 archive/extract/add 约 20s ⇒ 常态 ~130s，
  // 与默认 130s 擦边 —— 这不是判据问题，是"没有余量"的问题。给 360s（≈ 常态 2.8 倍）。
  //
  // 教训（本轮一手）：中途有一次实测跑到 7739s，我先怀疑代码，拆开逐步计时后每一步都正常
  // （archive 0.6s / extract 1.2s / init 0.1s / add 7.1s / 单次判定 16.7s）。机器休眠了 2h8m。
  // **超长耗时先怀疑机器挂起，再怀疑代码** —— 否则会把"机器睡了"写成"判据变慢"并去改预算。
  it('牙齿半边：HEAD 干净检出上那条腿必须绿（漂着的台账不许进库），改旧后同一行必须红', () => {
    const { legs } = hookLeg()
    const dir = mkdtempSync(join(tmpdir(), 'dcom-hook-'))
    try {
      // tar 路径形态照 E1 那段抄：`-o` 收**绝对路径**（否则 tar 落进 cwd=仓库根，检出树里根本没有它），
      // `-xf` 只在 cwd=检出根 里用相对文件名（绝对路径喂 tar 在 Git-Bash 上会被当远程主机名）。
      const tar = join(dir, 'head.tar')
      const arch = spawnSync('git', ['archive', '-o', tar, 'HEAD'], { cwd: ROOT, encoding: 'utf8', timeout: 120_000 })
      expect(arch.status, arch.stderr).toBe(0)
      expect(existsSync(tar), `git archive 没在检出根里落下 ${tar}`).toBe(true)
      const ex = spawnSync('tar', ['-xf', 'head.tar'], { cwd: dir, encoding: 'utf8', timeout: 120_000 })
      expect(ex.status, ex.stderr).toBe(0)
      // 跑的就是钩子里那一行，但**不经 shell**：拆成 argv 后把开头的 `node` 换成本进程可执行文件。
      // 两个理由，缺一个都会把读数变成假象：
      //   ① 本机 PATH 上没有 `sh`（git 自己带一份，钩子照跑不误，但 spawnSync 走 PATH 会 ENOENT，
      //      而 ENOENT 的 `status` 是 **null** —— 不拆开就会把"根本没跑起来"读成"跑了判红"，
      //      然后配一句关于台账的假诊断。这条腿第一版就是这么红的。
      //   ② 钩子那一行本来就没有 shell 语法（`node <脚本> --check`），绕开 shell 少一层不确定性。
      const argv = legs[0].trim().split(/\s+/)
      expect(argv[0], '钩子那条腿的 runner 必须能换成 process.execPath（本仓用 node）').toBe('node')
      // 钩子那条腿现在是 --staged（判 index），而 git archive 的检出树**没有 index** ⇒
      // 必须补一步 init + add，把"提交那一刻的状态"造出来。判据在无 index 时按设计
      // fail-closed 退 rc=2（不是退 0），所以漏了这一步会立刻红，不会被读成通过。
      const init = spawnSync('git', ['init', '-q'], { cwd: dir, encoding: 'utf8', timeout: 60_000 })
      expect(init.status, init.stderr).toBe(0)
      const addAll = () => {
        const a = spawnSync('git', ['add', '-A'], { cwd: dir, encoding: 'utf8', timeout: 120_000, maxBuffer: 64 * 1024 * 1024 })
        expect(a.status, a.stderr).toBe(0)
      }
      addAll()
      const runLeg = () => spawnSync(process.execPath, argv.slice(1), { cwd: dir, encoding: 'utf8', timeout: 120_000 })
      const control = runLeg()
      expect(control.error, `那条腿没跑起来，结论不作数：${control.error && control.error.message}`).toBeUndefined()
      expect(control.status,
        `HEAD 里就带着一张漂着的台账 ⇒ 这正是本块要禁的那件事（跑 --update 后请连台账一起提交）：${`${control.stdout || ''}${control.stderr || ''}`.slice(-500)}`
      ).toBe(0)
      const regPath = join(dir, 'docs', 'doc-commands.json')
      const reg = JSON.parse(readFileSync(regPath, 'utf8'))
      const before = reg.counts.claim
      reg.counts.claim = 42
      writeFileSync(regPath, JSON.stringify(reg, null, 2) + '\n', 'utf8')
      // 隔离半边（--staged 存在的理由）：**只改工作树、不进 index ⇒ 本腿必须仍然绿**。
      // 这一条就是"别人未提交的改动不该把我的提交顶红"的可证形式；如果哪天判据退回读
      // 工作树，这里会立刻红。（对照：不带 --staged 的 --check 在同一状态下会红。）
      const isolated = runLeg()
      expect(isolated.status,
        `只改工作树（未 git add）就把判定顶红 ⇒ 本腿又回到读工作树了，连坐会复发：${`${isolated.stdout || ''}${isolated.stderr || ''}`.slice(-400)}`
      ).toBe(0)
      addAll()
      const red = runLeg()
      expect(red.error, `反例那腿没跑起来，结论不作数：${red.error && red.error.message}`).toBeUndefined()
      expect(red.status, '把册改旧并进入暂存面后，钩子那条腿必须拦').toBe(1)
      expect(`${red.stdout || ''}${red.stderr || ''}`).toContain(`claim 册上 42`)
      // 复原：不留半成品，也顺带证明"绿/红"不是检出树被搞坏导致的假象。
      reg.counts.claim = before
      writeFileSync(regPath, JSON.stringify(reg, null, 2) + '\n', 'utf8')
      addAll()
      expect(runLeg().status, '复原后必须重新变绿').toBe(0)
    } finally {
      // Windows 上 rmSync 会撞 EPERM（临时目录里 git/pwsh 的句柄还没释放，实测 379s 那条腿
      // 就是以这个形态红的 —— **不是判据失败**）。三条处置，缺一条都会把清理问题读成判据结论：
      //   ① maxRetries/retryDelay 给足（node 对 EPERM/EBUSY 会重试）；
      //   ② 仍失败就吞掉 —— 残留一个 temp 目录的代价，远小于把一次真跑读成"判据红"；
      //   ③ 不进 catch 分支断言任何东西（清理不承担判据职责）。
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
      } catch {
        // 见 ②：temp 目录残留无害，读成失败有害
      }
    }
  }, 360_000)
})

/**
 * `--update` 必须**一趟到位**（第六十八轮一手实测的根因）。
 * 一手读数：本轮新增一个别名后跑 `--update`，它自称 GATE-PASS，紧跟一条 `--check` 回
 * `mentions 册上 278 → 现算 279` —— 差的那 1 条正是 `--update` 自己刚写进 README 门禁一览的那一行。
 * 机制：**生成器把自己的输出算进了取数面**，而登记册在重写 README *之前* 就落盘了。
 * 第六十七轮的"先写正文再 --update"只缩小窗口，没关这一半 ⇒ 这里用行为（不是文本形状）钉住修法。
 */
describe('--update 一趟到位：新增别名后单次重生即自洽（生成器不吃自己的旧快照）', () => {
  const mkRepo = () => {
    const dir = mkdtempSync(join(tmpdir(), 'dcom-idem-'))
    mkdirSync(join(dir, 'docs'), { recursive: true })
    copyGateScripts(ROOT, dir, 'check-doc-commands.mjs')
    const pkg = (extra) => ({
      name: 'fixture', version: '1.0.0',
      scripts: { 'verify:ok': 'node scripts/ok.mjs', lint: 'node scripts/lint.mjs', ...extra },
    })
    writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg({}), null, 2) + '\n', 'utf8')
    // 故意把生成块写成**只有两条**的旧形态：--update 必须整块重生，D7 才可比。
    writeFileSync(join(dir, 'README.md'), [
      '# 夹具仓', '',
      '<!-- gate-table:begin -->', '', '| 命令 | 它跑的是 |', '| --- | --- |',
      '| `npm run verify:ok` | ok.mjs |', '', '<!-- gate-table:end -->', '',
      '## 功能一览', '', '- 跑 `npm run verify:ok` 验证；另有 `npm run lint`。', '',
    ].join('\n'), 'utf8')
    return { dir, pkg }
  }
  const runIn = (dir, args, label) => assertCliRan(
    spawnSync(process.execPath, [join(dir, 'scripts', 'check-doc-commands.mjs'), ...args],
      { encoding: 'utf8', timeout: 120_000, cwd: dir }),
    { label: `doc-commands ${label}`, budgetMs: 120_000 })
  const addAlias = (dir, pkg, name) => writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg({ [name]: 'node scripts/new.mjs' }), null, 2) + '\n', 'utf8')

  it('基线：无新别名时 --update 一趟后 --check 必须绿（否则下面的对照组不成立）', () => {
    const { dir } = mkRepo()
    try {
      const u = runIn(dir, ['--update'], '基线 --update')
      expect(u.status, u.stdout + u.stderr).toBe(0)
      const c = runIn(dir, ['--check'], '基线 --check')
      expect(c.status, c.stdout + c.stderr).toBe(0)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })

  it('判据主腿：新增一个别名 ⇒ 单次 --update 后 --check 必须绿（计数不得比现状少它自己加的那行）', () => {
    const { dir, pkg } = mkRepo()
    try {
      expect(runIn(dir, ['--update'], '前置 --update').status).toBe(0)
      addAlias(dir, pkg, 'verify:new-leg')
      const u = runIn(dir, ['--update'], '加别名后 --update')
      expect(u.status, u.stdout + u.stderr).toBe(0)
      const c = runIn(dir, ['--check'], '加别名后 --check')
      expect(c.status, `--update 之后 --check 仍要复现出漂移：\n${c.stdout}${c.stderr}`).toBe(0)
      expect(`${c.stdout}${c.stderr}`).not.toContain('册上')
      const reg = JSON.parse(readFileSync(join(dir, 'docs', 'doc-commands.json'), 'utf8'))
      expect(reg.counts.mentions).toBeGreaterThan(0)
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })

  it('变异腿：把"写完 README 再重取面"这步删掉 ⇒ 同一夹具必须当场复现漂移（证明上面那条腿有牙）', () => {
    const { dir, pkg } = mkRepo()
    try {
      // 先用**未变异**的脚本建一次干净基线：变异体不能给自己当对照组
      // （它连第一次 --update 都跑不绿，那"红"就不是我要测的那一行造成的）。
      const u0 = runIn(dir, ['--update'], '变异前置 --update')
      expect(u0.status, u0.stdout + u0.stderr).toBe(0)
      const p = join(dir, 'scripts', 'check-doc-commands.mjs')
      const src = readFileSync(p, 'utf8')
      const mutated = src.replace(
        "      docs = collectDocs()\n      const { counts } = evaluate({ docs, aliases, fileExists, registry })",
        '      const { counts } = evaluate({ docs, aliases, fileExists, registry })')
      expect(mutated, '变异锚点已失效（update 分支的文本形状变了，夹具必须同步修订）').not.toBe(src)
      writeFileSync(p, mutated, 'utf8')
      addAlias(dir, pkg, 'verify:new-leg')
      runIn(dir, ['--update'], '变异体加别名后 --update')
      const c = runIn(dir, ['--check'], '变异体加别名后 --check')
      expect(c.status, '摘掉重取那步后 --check 仍是绿 ⇒ 这条腿测的不是被删的那一行').toBe(1)
      expect(`${c.stdout}${c.stderr}`).toContain('册上')
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })

})

/**
 * --staged：pre-commit 用的**暂存面**（2026-10-23）。
 * 立它的直接起因：本判据原先只有工作树面，于是两天内被连坐两次 —— 别人未提交的文档主张
 * 会让"我的提交"判红（一手：他人 HANDOFF 的一条 npm run 把我这边 --check 顶成 376→377；
 * 另一手：他人 WIP 的 npm run admin:init 把并行会话的提交顶红）。而 pre-commit 其余四条腿
 * 本来就判暂存面（staged-syntax / scan-secrets --staged / memory-volume 仅暂存面 / pointer-sync），
 * verify:eol 也刻意读 index —— 只有这条读工作树，是**尺量错了对象**，不是谁的代码错。
 * 这几条腿钉三件事：面取对了、中文文档没被 core.quotePath 吞掉、--staged 与 --update 互斥。
 */
describe('--staged 暂存面（pre-commit 用）', () => {
  const cliStaged = (args) => {
    const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    return { rc: r.status, out: `${r.stdout || ''}${r.stderr || ''}` }
  }
  const gitOut = (args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).stdout

  it('取数面非空，且文档集与工作树面一致（中文文件名不许被 quotePath 吞掉）', () => {
    const docs = collectDocsStaged()
    expect(docs.length, '暂存面一份文档都没有 ⇒ 取数面坏了（别把空集读成通过）').toBeGreaterThan(20)
    const paths = docs.map((d) => d.path)
    const wt = collectDocs(ROOT).map((d) => d.path).sort()
    const st = paths.slice().sort()
    expect(wt.filter((f) => !st.includes(f)),
      '暂存面漏掉工作树在册的文档 ⇒ 多半是忘了 -c core.quotePath=false（实测会静默少 5 份中文命名的规范文档）').toEqual([])
    expect(st.filter((f) => !wt.includes(f)), '暂存面多出工作树没有的文档').toEqual([])
    expect(paths.filter((f) => /[\u4E00-\u9FFF]/.test(f)).length, '暂存面里没有中文文档 ⇒ 上面那条差集断言会空转').toBeGreaterThan(0)
  })

  it('stagedDocPaths 与 collectDocsStaged 口径一致（少一份就等于静默漏判）', () => {
    // 两个函数一个给路径、一个给内容；若某条路径 git show 失败被静默跳过，
    // collectDocsStaged 就会比 stagedDocPaths 少件 —— 判据看起来在跑，实际面残缺。
    const paths = stagedDocPaths()
    const docs = collectDocsStaged()
    expect(docs.length, '取到 ' + docs.length + ' 份内容 < ' + paths.length + ' 条路径 ⇒ 有文档被静默跳过').toBe(paths.length)
    expect(docs.map((d) => d.path).sort()).toEqual(paths.slice().sort())
    docs.forEach((d) => expect(typeof d.src, d.path + ' 内容不是字符串').toBe('string'))
  })

  it('stagedFace 三面齐备，且 fileExists 判的是 index 而不是磁盘', () => {
    const face = stagedFace()
    expect(face, '暂存面取不到 ⇒ 环境问题，不该被读成"没有可判对象所以通过"').toBeTruthy()
    expect(face.docs.length).toBeGreaterThan(20)
    expect(face.aliases.length).toBeGreaterThan(30)
    expect(face.fileExists('package.json'), 'index 里明明有 package.json').toBe(true)
    expect(face.fileExists('scripts/zz-definitely-not-real.mjs'), '对不存在的路径返回 true ⇒ 暂存面判据没牙').toBe(false)
  })

  it('gitShowStaged 取的是 index 内容（不是工作树内容）', () => {
    const src = gitShowStaged('CHANGELOG.md')
    expect(src, '取不到 index 里的 CHANGELOG').not.toBeNull()
    expect(src).toBe(gitOut(['-c', 'core.quotePath=false', 'show', ':CHANGELOG.md']).replace(/\r\n/g, '\n'))
  })

  it('--staged 与 --update 互斥（只读语义不许顺手写）', () => {
    const r = cliStaged(['--staged', '--update'])
    expect(r.rc, '两个互斥开关同时给必须 rc=2 并拒绝: ' + r.out.slice(-300)).toBe(2)
    expect(r.out).toContain('互斥')
  })

  it('--staged 对真面可跑通：唯独不许 rc=2（把面读空当成没有可判对象）', () => {
    const r = cliStaged(['--staged'])
    expect(r.rc, r.out.slice(-500)).not.toBe(2)
    expect(r.out, '必须报出 D1 的取数面计数').toContain('D1')
  })
})
