// 第 95 轮续：给「e2e-real action 覆盖登记册」立双向判据。
//
// 为什么要这份判据：本仓治过两次同一个病 ——
//   ① 文档自称已覆盖、实际没跑（cli-entrypoints 的 G2「幽灵登记」）；
//   ② 排除项不写理由，下一轮没人敢动，也没人知道该不该动。
// 所以这里三条都指向同一件事：**登记册与真跑面必须互相对得上，且排除要给得出理由**。
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const REGISTRY = join(ROOT, 'docs', 'e2e-action-coverage.md')
const CONTRACT = join(ROOT, 'docs', 'api-contract.json')
const E2E_DIR = join(ROOT, 'tests', 'e2e-real')

/** 解析登记册三张表的数据行：| `action` | … | （跳过表头与分隔行）。 */
/** 读棘轮地板/上限（写在 \`## 棘轮\` 节里，是判据输入不是说明文字）。 */
function parseRatchet(md) {
  const sec = md.split(/^## /m).find((s) => s.startsWith('棘轮')) || ''
  const floor = /覆盖地板\*{0,2}[：:]\s*(\d+)/.exec(sec)
  const cap = /排除上限\*{0,2}[：:]\s*(\d+)/.exec(sec)
  return { floor: floor ? Number(floor[1]) : null, cap: cap ? Number(cap[1]) : null }
}

function parseRegistry(md) {
  const out = { covered: [], coveredByUi: [], excluded: [] }
  let section = ''
  for (const line of md.split(/\r?\n/)) {
    // 顺序要紧：`## covered` 的正则会同时命中 `## covered-by-ui`，
    // 所以先判更具体的那个（第一版就是栽在这——login/verifyKey 被算进了 covered）。
    if (/^## covered-by-ui/.test(line)) section = 'coveredByUi'
    else if (/^## covered\b/.test(line)) section = 'covered'
    else if (/^## excluded/.test(line)) section = 'excluded'
    else if (/^## /.test(line)) section = ''
    if (!section || !line.startsWith('|')) continue
    const cells = line.split('|').map((c) => c.trim())
    // cells[0] 与最后一个是空串（首尾竖线）
    if (cells.length < 4) continue
    const first = cells[1]
    if (!first || first === 'action' || /^-+$/.test(first)) continue
    // 一行里可能写多个 action（用 / 分隔），逐个拆开
    for (const name of first.split('/').map((s) => s.replace(/`/g, '').trim()).filter(Boolean)) {
      out[section].push({ action: name, rest: cells.slice(2).join(' | ') })
    }
  }
  return out
}

function allActions() {
  const c = JSON.parse(readFileSync(CONTRACT, 'utf8'))
  return [...new Set([...Object.keys(c.endpoints['/web'].actions), ...Object.keys(c.endpoints['/pub'].actions)])].sort()
}

function specSource() {
  return readdirSync(E2E_DIR).filter((f) => f.endsWith('.spec.ts')).map((f) => readFileSync(join(E2E_DIR, f), 'utf8')).join('\n')
}

describe('e2e-real action 覆盖登记册', () => {
  const reg = parseRegistry(readFileSync(REGISTRY, 'utf8'))
  const actions = allActions()
  const declared = new Set([...reg.covered, ...reg.coveredByUi, ...reg.excluded].map((r) => r.action))

  it('双向对账：契约里的每个 action ⇄ 登记册每一行（不多不少）', () => {
    const missing = actions.filter((a) => !declared.has(a))
    const ghost = [...declared].filter((a) => !actions.includes(a))
    expect(missing, '这些 action 既没登记 covered 也没登记 excluded —— 无声的空白：' + missing.join(', ')).toEqual([])
    expect(ghost, '登记了不存在的 action（幽灵登记）：' + ghost.join(', ')).toEqual([])
  });

  it('covered 必须在 e2e-real 里真跑（防「文档自称已覆盖」）', () => {
    const src = specSource()
    const notRun = reg.covered.filter((r) => !src.includes("action: '" + r.action + "'")).map((r) => r.action)
    expect(notRun, '登记为 covered 但 spec 里找不到 action 字面量：' + notRun.join(', ')).toEqual([])
  });

  it('excluded 必须写理由且指向别处的守卫面（防「不知道所以排除」）', () => {
    const bad = []
    for (const r of reg.excluded) {
      const why = r.rest || ''
      if (why.length < 20) bad.push(r.action + '（理由太短）')
      else if (/TODO|待补|不清楚/i.test(why)) bad.push(r.action + '（理由是占位）')
      // 必须提到一个具体的守卫面，否则「排除」等于「没人守」
      else if (!/verify:backend|verify-backend|tests\/[\w.-]+\.(test|spec)\.(js|ts)|spec\.ts/.test(why)) bad.push(r.action + '（没指向守卫面）')
    }
    expect(bad, bad.join(' ; ')).toEqual([])
  });

  it('棘轮：覆盖地板只许升、排除上限只许降（两个方向都钉住）', () => {
    const r = parseRatchet(readFileSync(REGISTRY, 'utf8'))
    expect(r.floor, '登记册里没有「覆盖地板：N」这行 ⇒ 棘轮空转（比没有棘轮更糟：账面像有闸）').not.toBeNull()
    expect(r.cap, '登记册里没有「排除上限：N」这行 ⇒ 棘轮空转').not.toBeNull()

    const coveredCount = reg.covered.length + reg.coveredByUi.length
    const excludedCount = reg.excluded.length

    // 覆盖地板：实际覆盖数必须 >= 地板。掉下去要么是删了用例，要么是 action 被挪走了 ——
    // 两种都该显式改这个数并说明，而不是让账面安静地通过。
    expect(coveredCount,
      `覆盖数 ${coveredCount} < 地板 ${r.floor} ⇒ 有人把用例删了或把 action 挪走了。` +
      '如果是有意的，把「覆盖地板」改成新值并在这里说明理由。'
    ).toBeGreaterThanOrEqual(r.floor)

    // 排除上限：实际排除数必须 <= 上限。超了就是"把难验的挪进 excluded 换绿"。
    expect(excludedCount,
      `排除数 ${excludedCount} > 上限 ${r.cap} ⇒ 有东西被挪进 excluded 换绿了。` +
      '要真排除就先证明它确实没有用户可感的失败形态，再把上限调高并写理由 —— 一次可见的提交。'
    ).toBeLessThanOrEqual(r.cap)
  })

  it('三档互斥：同一个 action 不许同时出现在两档', () => {
    const seen = new Map()
    const dupes = []
    for (const [group, rows] of Object.entries({ covered: reg.covered, coveredByUi: reg.coveredByUi, excluded: reg.excluded })) {
      for (const r of rows) {
        if (seen.has(r.action)) dupes.push(r.action + '（' + seen.get(r.action) + ' + ' + group + '）')
        else seen.set(r.action, group)
      }
    }
    expect(dupes, dupes.join(' ; ')).toEqual([])
  });
});
