// 判据里的「锚」用错了——第 96 轮 R16 立的机器闸。
//
// 起因是连着两轮撞上同一族病：
//
//   R15  check-limit-provenance.mjs  /^(MAX|MIN|LIMIT|...|_MS$|DAYS|SIZE|...)/
//        `_MS$` 在 `^(...)` 里等价于 `^_MS$`，只能匹配字面 `_MS`
//        ⇒ FOO_MS 永远匹配不上 ⇒ 一整类上限常量隐形了 17 条。
//
//   R16  check-gate-parity.mjs  /^(Build|Upload|...|Secret scan$|Checkout|...)/
//        `Secret scan$` 同理只能匹配精确的 `Secret scan`，
//        匹配不了 `Secret scan (gitleaks)`。今天没炸纯属 ci.yml 里那个 step 名字恰好没后缀。
//
// 共同形状：**给一个字面量加了 `$`，然后以为它成了模式**。
// 这条判据把形状本身当目标扫一遍 —— 它不猜语义，只报「这一段里既有 $ 又不像是有意为之」。
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * 找出「`$` 紧贴字母且属于 alternation 的一支、且整条正则锚在 `^`」的形态。
 *
 * 不去解析正则语法（那会把判据变成半个正则引擎）；只报候选、要求人复核 ——
 * 所以它是**具名豁免制**：每条候选要么被改掉，要么在 EXEMPT 里写清为什么这样是对的。
 */
export function anchoredDollarCandidates(code) {
  const out = []
  const lines = code.split('\n')
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    // 跳过注释行（说明性文字里出现 $ 不算）
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) continue
    // 正则字面量：/^...$.../ 且内部含 | 分组
    for (const m of line.matchAll(/\/\^[^/\n]*\|[^/\n]*\/[gimsuy]*/g)) {
      const lit = m[0]
      // 有 `X$` 且 X 是字母/空格（说明是想要「以 X 结尾」而不是 `$` 作为真正的串尾锚）
      if (/[A-Za-z0-9_ ]\$/.test(lit.replace(/^\//, ''))) out.push({ line: i + 1, literal: lit.slice(0, 90) })
    }
  }
  return out
}

/**
 * 具名豁免：每条都必须写「为什么这个 $ 是对的」。
 * 空数组是刻意的 —— 现在一个都不该有。
 */
export const EXEMPT = []

describe('判据里的锚：不许给字面量加 $ 然后当模式用（R16）', () => {
  it('R16-a 全仓 scan 脚本与 src 下无未豁免的可疑形态', () => {
    const dirs = ['scripts', 'src']
    const hits = []
    for (const d of dirs) {
      const walk = (p) => {
        for (const e of readdirSync(p, { withFileTypes: true })) {
          const fp = join(p, e.name)
          if (e.isDirectory()) { if (!/\.(git|node_modules|dist)/.test(e.name)) walk(fp); continue }
          if (!/\.(mjs|js|ts|tsx)$/.test(e.name)) continue
          for (const c of anchoredDollarCandidates(readFileSync(fp, 'utf8'))) {
            const key = fp.replace(ROOT + '\\', '').replace(/\\/g, '/') + ':' + c.line
            if (!EXEMPT.some((e) => e.key === key)) hits.push(key + '  ' + c.literal)
          }
        }
      }
      walk(join(ROOT, d))
    }
    expect(hits, '这些正则给字面量加了 $ 又当模式用（详见本文件头注）：\n' + hits.join('\n')).toEqual([])
  })

  it('R16-d 取数面自证：扫到的文件与行数不为零（否则 R16-a 是在空集上恒绿）', () => {
    // 这是本仓反复踩的坑：一条判据在空面上"通过"看起来和真通过一模一样。
    // 所以除了断言 hits 为空，还要断言"确实扫了东西"。
    let scanned = 0
    const walk = (p) => {
      for (const e of readdirSync(p, { withFileTypes: true })) {
        const fp = join(p, e.name)
        if (e.isDirectory()) { if (!/\.(git|node_modules|dist)/.test(e.name)) walk(fp); continue }
        if (!/\.(mjs|js|ts|tsx)$/.test(e.name)) continue
        scanned += 1
      }
    }
    walk(join(ROOT, 'scripts'))
    walk(join(ROOT, 'src'))
    expect(scanned, '一个文件都没扫到 ⇒ 上面的"无违规"没有意义').toBeGreaterThan(100)
  })

  it('R16-b 自证：把 R15/R16 两个真实坏形态喂进来，必须被点名', () => {
    const r15 = 'const CONST_RE = /^(MAX|MIN|LIMIT|TOP|_MS$|DAYS|SIZE)/'
    const r16 = 'const NON_JUDGE = /^(Build|Upload|Secret scan$|Checkout)/'
    expect(anchoredDollarCandidates(r15).length, 'R15 那个 _MS$ 坏形态没被认出来').toBeGreaterThan(0)
    expect(anchoredDollarCandidates(r16).length, 'R16 那个 Secret scan$ 坏形态没被认出来').toBeGreaterThan(0)
  })

  it('R16-c 反向：正常写法不该被误报（否则这条判据只会造噪声）', () => {
    const ok = [
      "const NON_JUDGE = /^(Build|Upload|Secret scan|Checkout)/",
      "const SEMVER = /^v?\\\\d+\\\\.\\\\d+\\\\.\\\\d+$/",
      "if (/^\\s*$/.test(line)) return",
    ]
    for (const s of ok) {
      expect(anchoredDollarCandidates(s), '正常写法被误报了：' + s).toEqual([])
    }
  })
})
