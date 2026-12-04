// 助手页的触控目标（第 96 轮 R26 立）。
//
// 一手实测（hasTouch + isMobile，390x844 DPR3，/#/assistant 空态）：
//
//   chips    81x30 / 97x30 / 121x30 / 109x30 / 168x30   <- 差 14px
//   faq 行   324x41 ~ 324x42                            <- 差 2-3px
//   发送键   44x44                                       <- 唯一达标
//
// 这两类是顾客在助手页最常点的入口（开场就摆在眼前），30px 高在拇指下太窄。
//
// 改法两种，原因不同：
//   · chips：视觉 30px 是 chips 的设计定式（小圆角标签），不能撑大 => 用 ::after 纵向外扩；
//   · faq 行：只差 2-3px，且是整宽行、上下相邻无 gap => 直接 padding 长高（::after 会与邻居重叠）。
//
// 中途踩的三个坑（都记下来）：
//   ① 只扩 7px 时相邻伪元素相切，实测只拿到 42px（边界归属有抖动）=> 改 8px。
//   ② 纵向 gap 8px 太小，扩出的区域互相吃 => 容器改 gap-y-3.5（14px）。
//   ③ JSX 注释写在 `{cond && (` 内、元素之前 => 括号失配，vite build 直接失败。
//      而且 npm run build 的 prebuild 是 lint，lint 过了才开始 vite build，
//      所以构建失败时 dist 保持旧时间戳 —— 我的探针因此读到旧产物两次，误以为 CSS 没生效。
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CSS = readFileSync(join(ROOT, 'src', 'index.css'), 'utf8')
const REDESIGN = readFileSync(join(ROOT, 'src', 'redesign.css'), 'utf8')
const TSX = readFileSync(join(ROOT, 'src', 'pages', 'AssistantPage.tsx'), 'utf8')

describe('助手页触控目标', () => {
  it('R26-a chips 必须带 chip-44（视觉 30px、命中区靠伪元素扩到 44）', () => {
    expect(TSX, '快捷问题按钮没有 chip-44 ⇒ 命中区只有 30px').toContain('chip-44')
    expect(CSS, '.chip-44::after 规则不存在 ⇒ 加了类名也不扩').toContain('.chip-44::after')
  })

  it('R26-b chip 外扩量必须 >=8px 且 <=10px（7px 实测只到 42，太大则吃过邻居语义）', () => {
    const m = /\.chip-44::after\s*\{([\s\S]*?)\}/.exec(CSS)
    expect(m, '找不到 .chip-44::after 的规则体').not.toBeNull()
    const body = m[1]
    const top = /top:\s*-(\d+)px/.exec(body)
    expect(top, 'chip 没有负 top 外扩').not.toBeNull()
    const px = Number(top[1])
    expect(px, '外扩 ' + px + 'px 不够 44（30+2*' + px + '=' + (30 + 2 * px) + '）').toBeGreaterThanOrEqual(8)
    expect(px, '外扩 ' + px + 'px 太多 ⇒ 会与相邻 chip 语义混淆').toBeLessThanOrEqual(10)
  })

  it('R26-c chips 容器的纵向 gap 必须 >=14px（8px 时扩出的区域互相吃，实测只拿到 38→42）', () => {
    expect(TSX, 'chips 容器没有 gap-y-3.5 ⇒ 纵向 gap 只有 8px').toMatch(/gap-y-3\.5/)
  })

  it('R26-d 常问台账行必须 >=12px 上下 padding（11px 时两条长行仍只有 43px）', () => {
    const m = /\.assistant-faq-row\s*\{([^}]*)\}/.exec(REDESIGN)
    expect(m, '找不到 .assistant-faq-row 规则').not.toBeNull()
    const pad = /padding:\s*(\d+)px/.exec(m[1])
    expect(pad, '找不到 padding 值').not.toBeNull()
    const px = Number(pad[1])
    expect(px, 'padding ' + px + 'px ⇒ 行高约 ' + (px * 2 + 19) + 'px，不足 44').toBeGreaterThanOrEqual(12)
  })
})
