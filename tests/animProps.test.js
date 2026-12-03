// 动画属性闸的自证（第 96 轮 R3）。
//
// 立这条测试的理由：一个"永远绿"的判据比没有更糟 —— 它让人以为有人看着。
// 所以每一腿都要能**点名一个具体的坏形状**，且清场后必须重新变绿。
import { describe, it, expect } from 'vitest'
import { collectKeyframes, propsOf, infiniteAnimationNames, evaluate, COMPOSITED_OK } from '../scripts/check-anim-props.mjs'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

function filesFrom(map) {
  return Object.entries(map).map(([path, css]) => ({ path, css }))
}

describe('动画属性闸 check-anim-props', () => {
  it('A1 取数面：零文件 / 零关键帧都判 UNVERIFIED（不折算通过）', () => {
    expect(evaluate({ files: [] }).rc).toBe(2)
    const r = evaluate({ files: filesFrom({ 'x.css': '.a { color: red }' }) })
    expect(r.rc, '没有 @keyframes 却 PASS = 取数面坏了当成干净').toBe(2)
  })

  it('A2 精确点红：关键帧动画 width ⇒ 点名 @keyframes 与属性', () => {
    const css = '.x { animation: grow 1s ease; } @keyframes grow { from { width: 0 } to { width: 100% } }'
    const r = evaluate({ files: filesFrom({ 'x.css': css }) })
    expect(r.rc).toBe(1)
    const a2 = r.rows.find((x) => x.id === 'A2')
    expect(a2.pass).toBe(false)
    expect(a2.detail).toContain('grow')
    expect(a2.detail).toContain('width')
  })

  it('A2 精确点红：box-shadow 动画（第 96 轮实测那个形态）', () => {
    const css = '@keyframes pulse { 0%,100% { box-shadow: 0 0 0 3px red } 50% { box-shadow: 0 0 0 6px blue } } .p { animation: pulse infinite }'
    const r = evaluate({ files: filesFrom({ 'x.css': css }) })
    expect(r.rc).toBe(1)
    expect(r.rows.find((x) => x.id === 'A2').detail).toContain('box-shadow')
  })

  it('A2 放行：只用 transform / opacity 的关键帧', () => {
    const css = '@keyframes ok { from { transform: scale(0); opacity: 0 } to { transform: scale(1); opacity: 1 } }'
    const r = evaluate({ files: filesFrom({ 'x.css': css }) })
    expect(r.rc).toBe(0)
  })

  it('A3 只对无限循环加严：有限的 width 动画判 A2，但不算"一直烧"', () => {
    const css = '.x { animation: grow 800ms forwards } @keyframes grow { from { width: 0 } to { width: 100% } }'
    const r = evaluate({ files: filesFrom({ 'x.css': css }) })
    const a3 = r.rows.find((x) => x.id === 'A3')
    expect(a3.pass, '有限动画不该被 A3 判红（它只跑一次）').toBe(true)
  })

  it('A3 精确点红：无限循环 + background-position（shimmer 那个形态）', () => {
    const css = '.s { animation: sh 1500ms linear infinite } @keyframes sh { from { background-position: 200% 0 } to { background-position: -200% 0 } }'
    const r = evaluate({ files: filesFrom({ 'x.css': css }) })
    expect(r.rc).toBe(1)
    const a3 = r.rows.find((x) => x.id === 'A3')
    expect(a3.pass).toBe(false)
    expect(a3.detail).toContain('sh')
    // 取数面自证：名字解析器必须真的从 animation 声明里认出这个 keyframes 名
    expect(infiniteAnimationNames(css).has('sh'), 'infinite 名字解析没认出来 ⇒ A3 会恒绿').toBe(true)
  })

  it('注释里的示例不许被当成动画（第 90 轮 css-tokens 同族假红的反面）', () => {
    // 全部被注释掉 ⇒ 有效关键帧为 0 ⇒ A1 判 UNVERIFIED(rc=2)，而不是"A2 判红"。
    // 这条的判据是「注释没被当成动画」：rc 必须是 2（未观测）而不是 1（判红）。
    const css = '/* @keyframes fake { from { width: 0 } to { width: 100% } } */ .a { color: red }'
    const r = evaluate({ files: filesFrom({ 'x.css': css }) })
    expect(r.rc, '注释里的关键帧被当真 ⇒ 会以 A2 判红(rc=1)').toBe(2)
    expect(r.rows.find((x) => x.id === 'A1').unverified).toBe(true)
  })

  it('注释与真动画共存时只看真动画', () => {
    const css = '/* @keyframes bad { from { width: 0 } } */ @keyframes good { from { opacity: 0 } to { opacity: 1 } }'
    const r = evaluate({ files: filesFrom({ 'x.css': css }) })
    expect(r.rc).toBe(0)
    expect(r.keyframes.map((k) => k.name)).toEqual(['good'])
  })

  it('真仓现状：两条 CSS 全绿（清场后必须仍绿，防判据恒红）', () => {
    const files = [
      { path: 'src/redesign.css', css: readFileSync(join(ROOT, 'src/redesign.css'), 'utf8') },
      { path: 'src/index.css', css: readFileSync(join(ROOT, 'src/index.css'), 'utf8') },
    ]
    const r = evaluate({ files })
    expect(r.rc, r.rows.map((x) => x.id + ':' + x.detail).join(' | ')).toBe(0)
    expect(r.rows.find((x) => x.id === 'A1').pass).toBe(true)
  })

  it('取数面自证：真仓的关键帧数量与清单非空（防"扫了个空"）', () => {
    const css = readFileSync(join(ROOT, 'src/redesign.css'), 'utf8')
    const kfs = collectKeyframes(css)
    expect(kfs.length).toBeGreaterThan(5)
    expect(kfs.map((k) => k.name)).toContain('live-pulse')
    expect(kfs.every((k) => propsOf(k.body).length > 0), '有关键帧取不到属性 ⇒ 解析器坏了').toBe(true)
  })

  it('合成层白名单不许被悄悄放大（放大 = 把闸拆了）', () => {
    expect([...COMPOSITED_OK].sort()).toEqual(['clip-path', 'opacity', 'transform', 'visibility'])
  })
})
