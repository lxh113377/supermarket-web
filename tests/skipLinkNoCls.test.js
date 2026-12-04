// skip-link 的实现与注释必须一致 + 不许白送 CLS（第 96 轮 R19 立）。
//
// 一手实测的缺陷：组件注释写着「隐藏方式用 clip-path + 1px（而不是 display:none / opacity:0）」，
// 但 CSS 实际写的是 `top: -9999px`。这个不一致不是纯文字问题，它有代价：
//
//   PerformanceObserver(layout-shift)，390x844 DPR3，五次稳定复现：
//     t=770ms  v=0.0284  node=A.skip-link
//     prev={width:390,height:24,top:0}  ->  cur={width:0,height:0,top:0}
//
// 也就是 React 挂载完成后这个 fixed 元素从"有尺寸"变"无尺寸"，Chrome 把它计进 CLS。
// 0.0284 在 good 阈值内，但那是白送的偏移 —— fixed 元素本来就不该参与布局。
// 改成注释承诺的写法后 CLS 五次全 0，且无障碍功能完好（实测 Tab 可聚焦、Enter 落 main-content）。
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CSS = readFileSync(join(ROOT, 'src', 'index.css'), 'utf8')

function skipLinkRules(src) {
  const i = src.indexOf('.skip-link {')
  if (i < 0) return null
  const j = src.indexOf('.skip-link:focus-visible', i)
  const k = src.indexOf('}', j < 0 ? i : j) + 1
  return { base: src.slice(i, src.indexOf('}', i) + 1), focus: j < 0 ? '' : src.slice(j, k) }
}

describe('skip-link', () => {
  it('R19-a 隐藏方式用 clip-path，不用 top 负偏移（后者会让 fixed 元素从有尺寸变无尺寸 => 白送 CLS）', () => {
    const r = skipLinkRules(CSS)
    expect(r, '找不到 .skip-link 规则 ⇒ 本判据在读空气').not.toBeNull()
    expect(r.base, '又用 top:-9999px 藏了 ⇒ 实测会造出 0.0284 的 CLS').not.toMatch(/top:\s*-\d{3,}px/)
    expect(r.base, '没用 clip-path ⇒ 与组件注释承诺的写法不一致').toContain('clip-path')
  })

  it('R19-b 不许用 display:none / opacity:0 藏（那会让键盘用户拿不到焦点，skip link 等于不存在）', () => {
    const r = skipLinkRules(CSS)
    expect(r.base, 'display:none 的元素拿不到焦点').not.toMatch(/display:\s*none/)
    expect(r.base, 'opacity:0 读屏可能跳过').not.toMatch(/opacity:\s*0\b/)
  })

  it('R19-c 聚焦时必须解除隐藏（否则 Tab 到了也看不见）', () => {
    const r = skipLinkRules(CSS)
    expect(r.focus, '找不到 :focus-visible 规则').not.toBe('')
    expect(r.focus, ':focus-visible 没把 clip-path 撤掉 ⇒ 聚焦了还是看不见').toMatch(/clip-path:\s*none/)
  })

  it('R24-a 未聚焦时不许占视口（否则与相邻控件触控区重叠，CI 上 20 条 visual 会红）', () => {
    // 一手实测：R19 我把 skip-link 写成 position: fixed; top: 0.75rem，
    // 它**就在视口内**（top=12、bottom<=innerHeight）。
    // tests/e2e-visual/skip-link.spec.ts:101 断言 skipInViewport 必须为 false，
    // 于是 CI 上 20 条 visual 全红（home/shop/shop-drinks/detail/cart/assistant/order-query 各 ×2 retry）。
    // 本地跑 visual 那套才发现 —— 单测从没碰过这个文件。
    const r = skipLinkRules(CSS)
    expect(r.base, '找不到 .skip-link 规则').not.toBeNull()
    // 提取 base 里的 top 值
    const m = /top:\s*(-?[\d.]+)(rem|px)/.exec(r.base)
    expect(m, '.skip-link 必须显式写 top（决定它是否落在视口内）').not.toBeNull()
    const value = Number(m[1])
    const unit = m[2]
    const px = unit === 'rem' ? value * 16 : value
    expect(px, '未聚焦时 top=' + m[0] + ' 落在视口内 ⇒ 会与相邻控件触控区重叠（R24 的病）').toBeLessThan(0)
    // 同时不许再退回 -9999px 那个写法（R19 的病：fixed 元素从有尺寸变无尺寸 => 白送 CLS）
    expect(Math.abs(px), 'top 又回到 -9999px 级别 ⇒ R19 的 CLS 会重现').toBeLessThan(200)
  })

  it('R24-b 聚焦时必须把 top 拉回视口内（否则 Tab 到了也看不见）', () => {
    const r = skipLinkRules(CSS)
    expect(r.focus, '找不到 :focus-visible 规则').not.toBe('')
    expect(r.focus, ':focus-visible 没把 top 拉回正值 ⇒ 聚焦了仍在视口外').toMatch(/top:\s*(0[.\d]*|[\d.]+)(rem|px)/)
  })

  it('R19-d 组件注释与实现不许再各说各的', () => {
    const tsx = readFileSync(join(ROOT, 'src', 'components', 'SkipLink.tsx'), 'utf8')
    if (!/clip-path/.test(tsx)) return // 注释里没承诺，不需要对账
    expect(skipLinkRules(CSS).base, '注释承诺 clip-path 而 CSS 没用 ⇒ 两者又漂了').toContain('clip-path')
  })
})
