// 键盘可达性：路由清单与每页的 main-content 锚点（第 96 轮 R20 立）。
//
// 动因：本仓只有 check-a11y-static 一条静态度量（52 tsx / 3 条规则：img alt、
// input name、可点击语义）。它很强，但看不见这几件事：
//   · skip-link 按 Enter 后焦点真的进主内容了吗（要有 id=main-content 可落）
//   · 每个路由有没有 h1
//   · Tab 顺序是否连贯、有没有元素被跳过
// 这轮用真浏览器逐条量了九个路由（全干净），并把前提条件固化成判据：
// 每个页面组件都必须有 id=main-content，否则 skip-link 落不到地方。
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** 路由 → 页面组件文件（与 src/App.tsx 的 Route 表逐条对应） */
export const ROUTE_PAGES = [
  ['/', 'HomePage'],
  ['/category/:categoryId', 'CategoryPage'],
  ['/service/:serviceId', 'ServiceFormPage'],
  ['/shop/:categoryId?/:subId?', 'CustomerPage'],
  ['/product/:id', 'ProductDetailPage'],
  ['/cart', 'CartPage'],
  ['/assistant', 'AssistantPage'],
  ['/order-confirm', 'OrderConfirmPage'],
  ['/order-success', 'OrderSuccessPage'],
  ['/order-query', 'OrderQueryPage'],
  ['/payment', 'PaymentPage'],
  ['/admin', 'AdminPage'],
]

describe('键盘可达性：skip-link 的落点必须存在', () => {
  it('R20-a 路由表与 App.tsx 逐一对应（清单腐化就是在测空气）', () => {
    const app = readFileSync(join(ROOT, 'src', 'App.tsx'), 'utf8')
    const missing = ROUTE_PAGES.filter(([path, comp]) => {
      return !app.includes('path="' + path + '"') || !app.includes('<' + comp)
    }).map(([p]) => p)
    expect(missing, '这些路由在 App.tsx 里对不上 ⇒ 清单腐化：' + missing.join(', ')).toEqual([])
  })

  it('R20-b 每个页面组件都带 id=main-content（skip-link 唯一能落的地方）', () => {
    const missing = []
    for (const [path, comp] of ROUTE_PAGES) {
      const f = join(ROOT, 'src', 'pages', comp + '.tsx')
      let src = ''
      try { src = readFileSync(f, 'utf8') } catch { missing.push(path + ' -> ' + comp + '.tsx 不存在'); continue }
      if (src.includes('main-content')) continue
      // AdminPage 本身不渲染 main（由 AdminGuard 提供容器），接受两处任一
      if (comp === 'AdminPage') {
        let g = ''
        try { g = readFileSync(join(ROOT, 'src', 'components', 'AdminGuard.tsx'), 'utf8') } catch {}
        if (g.includes('main-content')) continue
      }
      missing.push(path + ' -> ' + comp)
    }
    expect(missing, '这些页面没有 main-content 锚点 ⇒ skip-link 落到空处：' + missing.join(', ')).toEqual([])
  })

  it('R20-c SkipLink 必须挂在 App 里（否则上面两条都没有意义）', () => {
    const app = readFileSync(join(ROOT, 'src', 'App.tsx'), 'utf8')
    expect(app, 'App 里没有 SkipLink').toContain('SkipLink')
  })
})
