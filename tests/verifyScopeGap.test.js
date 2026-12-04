// 本地 verify 与 CI 的覆盖不匹配（第 96 轮 R24 立）。
//
// 一手动因：本轮定位到 CI 上 20 条 visual 红，全部来自
// tests/e2e-visual/skip-link.spec.ts:101「未聚焦时 skip link 不许占视口」。
// 而 R19 我把 skip-link 改成 position: fixed; top: 0.75rem —— 它就在视口内。
//
// 更要紧的是：**本地 npm run verify 一直是绿的**，因为它压根不跑 visual。
//   package.json: "verify" 链里 visual=false, e2e=false
//   .github/workflows/ci.yml: 有独立的 visual job，跑 npm run test:visual
//
// 所以「本机 verify rc=0」不等于「CI 会绿」。R19–R23 连续五轮的结论里都带着
// 一句「npm run verify rc=0」，而 CI 上 visual 一直红着没人知道。
//
// 这条判据守的不是「verify 必须包含 visual」（那会让本地一轮跑 12 分钟，不现实），
// 而是「**这个覆盖差必须被写下来**」—— 让下一个读 verify 输出的人知道
// 它没覆盖什么。判据读的是 docs/verify-scope.md 的存在与内容。
import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DOC = join(ROOT, 'docs', 'verify-scope.md')

export function verifyChain() {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  return String(pkg.scripts.verify || '')
}

export function ciJobs() {
  const yml = readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8')
  return [...yml.matchAll(/^  ([a-z][a-z0-9-]*):$/gm)].map((m) => m[1])
}

describe('verify 覆盖差必须被写下来', () => {
  it('R24-a 覆盖差文档必须存在且有实质内容', () => {
    expect(existsSync(DOC), 'docs/verify-scope.md 不存在 ⇒ 没人知道本机 verify 不覆盖什么').toBe(true)
    const t = readFileSync(DOC, 'utf8')
    expect(t.length, '文档过短，不像写清了覆盖差').toBeGreaterThan(300)
  })

  it('R24-b 文档必须点名 visual（本轮真实踩到的那个盲区）', () => {
    const t = readFileSync(DOC, 'utf8')
    expect(t, '没点名 visual ⇒ 下一轮还会有人以为 verify 绿 = CI 绿').toMatch(/visual/i)
  })

  it('R24-c 反向：若 verify 链以后真的包含了 visual，文档要同步（不许留过时说法）', () => {
    const chain = verifyChain()
    const t = readFileSync(DOC, 'utf8')
    const covered = /test:visual|playwright.*visual/i.test(chain)
    if (covered) {
      expect(t, 'verify 已经跑 visual 了，文档却还说没覆盖 ⇒ 过时说法').toMatch(/已覆盖|verify 已包含/i)
    } else {
      expect(t, 'verify 仍不跑 visual，文档必须说清').toMatch(/不跑|不覆盖|未覆盖|不包含/i)
    }
  })

  it('R24-d CI 必须确实有 visual job（否则这条覆盖差的另一半也不成立）', () => {
    expect(ciJobs(), 'CI 里找不到 visual job').toContain('visual')
  })
})
