// 触控目标：图标按钮的命中区必须到 44px（第 96 轮 R21 立）。
//
// 一手动因：真实 hit-test 实测（hasTouch + isMobile，390x844 DPR3）：
//   每页顶栏的「返回」只有 36x36，助手页更小（32x32）。
//   Apple HIG 是 44pt、Material 是 48dp —— 36px 在 DPR3 上仅 108 物理像素，
//   拇指很容易点空。
//
// 为什么抽成 .icon-btn 而不是逐处放大视觉尺寸：
//   这个按钮在 9 个页面各写一遍（AssistantPage / CartPage / CategoryPage /
//   CustomerPage / OrderConfirmPage / OrderQueryPage / PaymentPage /
//   ProductDetailPage / ServiceFormPage），写法还在 w-8 h-8 与 w-9 h-9 之间摇摆。
//   同一件事散在 9 处 = 迟早漏。而视觉尺寸是顶栏对齐的设计定式，不能为了触控改版面。
//   所以用 ::after 外扩命中区，不占布局、不改视觉。
//
// 这条判据守的是「新增页面时不会忘记」：凡是写着 w-8/w-9 h-8/h-9 + rounded-full
// 且带 aria-label="返回"/"关闭" 的按钮，必须同时带 icon-btn。
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** 收集所有页面源文件里「图标按钮」的写法 */
export function findIconButtons(src) {
  const hits = []
  const lines = src.split('\n')
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    if (!/className="[^"]*w-[89] h-[89][^"]*rounded-full/.test(line)) continue
    let isIcon = false
    for (let k = Math.max(0, i - 6); k <= Math.min(lines.length - 1, i + 6); k += 1) {
      if (/aria-label="(返回|关闭)"/.test(lines[k])) { isIcon = true; break }
    }
    if (!isIcon) continue
    hits.push({ line: i + 1, text: line.trim().slice(0, 90), hasIconBtn: /icon-btn/.test(line) })
  }
  return hits
}

function allIconButtons() {
  const pagesDir = join(ROOT, 'src', 'pages')
  const out = []
  for (const f of readdirSync(pagesDir).filter((n) => n.endsWith('.tsx'))) {
    const src = readFileSync(join(pagesDir, f), 'utf8')
    for (const h of findIconButtons(src)) out.push({ file: f, ...h })
  }
  return out
}

describe('触控目标：图标按钮命中区', () => {
  it('R21-a 每个 w-8/w-9 圆形返回/关闭按钮都带 icon-btn', () => {
    const all = allIconButtons()
    expect(all.length, '一个图标按钮都没扫到 ⇒ 本判据在读空气').toBeGreaterThan(0)
    const missing = all.filter((h) => !h.hasIconBtn).map((h) => h.file + ':' + h.line + '  ' + h.text)
    expect(missing, '这些图标按钮的命中区不到 44px（实测 36x36，拇指易点空）：\n' + missing.join('\n')).toEqual([])
  })

  it('R21-b .icon-btn 的 ::after 必须真的外扩（不是只加了个类名）', () => {
    const css = readFileSync(join(ROOT, 'src', 'index.css'), 'utf8')
    const i = css.indexOf('.icon-btn::after')
    expect(i, '找不到 .icon-btn::after 规则').toBeGreaterThan(0)
    const block = css.slice(i, css.indexOf('}', i))
    expect(block, '::after 没有 inset/top ⇒ 加了类也不扩命中区').toMatch(/inset|top:/)
    expect(block, '::after 没有 content ⇒ 伪元素不渲染').toContain('content')
  })

  it('R21-c 视觉 32px 的按钮要用 icon-btn-sm（扩 6px 才够 44）', () => {
    const wrong = allIconButtons()
      .filter((h) => /w-8 h-8/.test(h.text) && h.hasIconBtn && !/icon-btn-sm/.test(h.text))
      .map((h) => h.file + ':' + h.line)
    expect(wrong, '视觉 32px 但只扩 4px ⇒ 只有 40px，差 4px：' + wrong.join(', ')).toEqual([])
  })
})
