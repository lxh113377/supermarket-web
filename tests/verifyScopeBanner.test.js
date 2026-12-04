// verify 覆盖边界横幅（第 96 轮 R25 立）。
//
// 上一轮（R24）发现：R19–R23 连续五轮的结论里都写着「npm run verify rc=0」，
// 而 CI 上 visual job 一直红着 20 条 —— 因为 verify 压根不跑 visual。
//
// 写进 docs/verify-scope.md 只是被动记录：没人会在读完 rc=0 之后还去翻文档。
// 所以加 scripts/verify-scope-banner.mjs 挂在链尾，让这条链**自己喊出来**没覆盖什么。
//
// 本文件守三件事：① 横幅确实挂在链尾；② 它的判定逻辑能真的分辨「覆盖/未覆盖」；
// ③ 它从 ci.yml 现读 job 名（不写死），CI 增删 job 时不会腐化。
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { uncoveredSuites, ciJobNames } from '../scripts/verify-scope-banner.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

const VB = (() => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  return String(pkg.scripts.verify || '')
})()

const JOBS = ciJobNames(readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8'))

describe('verify 覆盖边界横幅', () => {
  it('R25-a 横幅必须挂在 verify 链尾（放中间会被后续腿的输出淹掉）', () => {
    expect(VB, 'verify 链里没有 verify-scope-banner ⇒ 覆盖差又只能靠人翻文档').toContain('verify-scope-banner')
    const tail = VB.slice(-120)
    expect(tail, '横幅不在链尾 ⇒ 它喊的话会被后面几十条腿的输出埋掉').toContain('verify-scope-banner')
  })

  it('R25-b CI 的 job 名必须能真读出来（读不出就是空转）', () => {
    expect(JOBS.length, 'ci.yml 里一个 job 都没解析出来 ⇒ 横幅在空转').toBeGreaterThan(3)
    for (const need of ['gates', 'visual', 'e2e']) {
      expect(JOBS, 'ci.yml 里没解析到 ' + need + ' job').toContain(need)
    }
  })

  it('R25-c 判定逻辑：链里没有 test:visual 时必须报 visual 未覆盖', () => {
    const miss = uncoveredSuites('npm run lint && npm test', JOBS)
    expect(miss.map((m) => m.job), '链里没有 test:visual 却没报 visual ⇒ 横幅判不出重点').toContain('visual')
  })

  it('R25-d 反向：链里已有 test:visual 时不许再报 visual（否则永远喊狼来了）', () => {
    const miss = uncoveredSuites('npm run lint && npm run test:visual && npm test', JOBS)
    expect(miss.map((m) => m.job), '链里已经有 test:visual 了还报未覆盖 ⇒ 假警报，会让人不再信它').not.toContain('visual')
  })

  it('R25-e 反向：CI 里不存在某个 job 时，不该凭空报它未覆盖', () => {
    const miss = uncoveredSuites('npm run lint', ['gates'])
    expect(miss, 'CI 里没有 visual job，横幅却报 visual ⇒ 判据凭空造盲区').toEqual([])
  })
})
