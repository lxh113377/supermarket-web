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

  it('R19-d 组件注释与实现不许再各说各的', () => {
    const tsx = readFileSync(join(ROOT, 'src', 'components', 'SkipLink.tsx'), 'utf8')
    if (!/clip-path/.test(tsx)) return // 注释里没承诺，不需要对账
    expect(skipLinkRules(CSS).base, '注释承诺 clip-path 而 CSS 没用 ⇒ 两者又漂了').toContain('clip-path')
  })
})
