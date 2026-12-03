// critical CSS 拆分的入口通道与守卫（第 96 轮 R7）。
//
// 这条判据存在的理由：拆分后首屏样式靠 critical 那一段，一旦漏掉某个首屏 class，
// 用户看到的是「先闪一下无样式，再跳回来」—— 构建不报错、单测测不到，只有真机或这条判据能发现。
import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { assertCliRan } from './helpers/cliLeg.js'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { collectFirstScreenClasses, splitRules, isCritical } from '../scripts/split-critical-css.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SELF = join(ROOT, 'scripts', 'split-critical-css.mjs')
const DIST = join(ROOT, 'dist')

describe('split-critical-css：首屏样式不许漏', () => {
  it('C1 取数面：首屏组件里能抽出 class', () => {
    const cls = collectFirstScreenClasses([
      'src/pages/HomePage.tsx',
      'src/components/brand/MarketHero.tsx',
      'src/components/brand/CustomerHeader.tsx',
      'src/components/brand/BrandMark.tsx',
    ])
    expect(cls.size, '零 class ⇒ 抽取器坏了').toBeGreaterThan(20)
    expect(cls.has('market-hero'), '首屏锚点 class 没抽到').toBe(true)
  })

  it('C2 @font-face / @keyframes / 元素选择器 一律进 critical', () => {
    const css = '@font-face{font-family:X;src:url(a)}@keyframes k{from{opacity:0}}html{color:red}.zzz-unused{color:blue}'
    const rules = splitRules(css)
    const cls = new Set(['brand-wordmark'])
    const crit = rules.filter((r) => isCritical(r, cls)).map((r) => r.sel)
    expect(crit.some((s) => s.startsWith('@font-face')), 'font-face 没进 critical ⇒ 字体闪烁').toBe(true)
    expect(crit.some((s) => s.startsWith('@keyframes')), 'keyframes 没进 critical ⇒ 动画失效').toBe(true)
    expect(crit).toContain('html')
  })

  it('C3 精确判定：只被首屏用的 class 进 critical', () => {
    const css = '.market-hero{color:red}.workspace-rail{color:blue}'
    const rules = splitRules(css)
    const cls = new Set(['market-hero'])
    expect(rules.filter((r) => isCritical(r, cls)).map((r) => r.sel)).toEqual(['.market-hero'])
  })

  it('C4 缺 dist 时给自家诊断，不是裸栈', () => {
    const r = assertCliRan(
      spawnSync(process.execPath, [SELF], { cwd: join(ROOT, 'scripts'), encoding: 'utf8', timeout: 60000 }),
      { label: 'split-critical-css（缺 dist）' },
    )
    const out = ((r.stdout || '') + (r.stderr || '')).trim()
    expect(out, '缺 dist 却什么都没说').toMatch(/dist|critical-css/)
    expect(out, '裸栈 = 判据在崩溃').not.toMatch(/ERR_MODULE_NOT_FOUND|Cannot read propert/)
  })

  it('C5 真产物：首屏锚点在 critical 里，异步文件在盘且不重复', () => {
    const htmlPath = join(DIST, 'index.html')
    if (!existsSync(htmlPath)) return
    const html = readFileSync(htmlPath, 'utf8')
    const styles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)]
    const big = styles.reduce((a, m) => (m[1].length > (a ? a[1].length : 0) ? m : a), null)
    expect(big, '找不到内联 style').not.toBeNull()
    expect(big[1], '首屏锚点 .market-hero 不在 critical ⇒ 首屏会闪').toContain('.market-hero')
    const lazy = /assets\/(lazy-[a-f0-9]+\.css)/.exec(html)
    if (!lazy) return
    expect(existsSync(join(DIST, 'assets', lazy[1])), '异步 CSS 不在盘').toBe(true)
    const lazyCss = readFileSync(join(DIST, 'assets', lazy[1]), 'utf8')
    expect(lazyCss.includes('.market-hero{'), '锚点在异步文件里 = critical 漏了').toBe(false)
  })
})
