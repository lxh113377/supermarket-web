#!/usr/bin/env node
/**
 * 动画属性闸（第 96 轮 R3，治「看不见的重排」）。
 *
 * 一手动因（2026-12-03 实测 Lighthouse，不是推演）：顾客首页只有 209 个 DOM 节点，
 * 主线程却烧掉 6402–7904ms，其中 styleLayout 1348–1910ms、paintCompositeRender
 * 1862–2040ms。根因不是 JS（scriptEvaluation 只有 226–400ms），是 `@keyframes live-pulse`
 * 与 `wait-pulse` 每 2.6 秒**无限循环动画 box-shadow** —— 那两个圆点长在
 * `.site-header`（带 backdrop-filter: blur(10px)）里，于是每帧都要重算整块毛玻璃。
 *
 * 为什么必须有闸：这类东西**构建不报错、单测测不到、视觉断言看不见**（像素最终是对的），
 * 只有拿真机 Lighthouse 跑，而 Lighthouse 不是每次提交都跑。本仓第 90 轮立 css-tokens 闸
 * 治的是同族病（引用面改了、定义面没跟上，构建也不报错）—— 这里是第二个同族：
 * **动画改了、代价没人量**。
 *
 * 判据（四腿）：
 *   A1 取数面非空（扫不到任何 @keyframes ⇒ 取数面坏了，不是"没有动画"）
 *   A2 关键帧里不许直接动画这几类**触发布局/重绘**的属性：
 *      width / height / top / left / right / bottom / margin* / padding* / box-shadow /
 *      filter / background-position / border-width
 *      （例外：`transform` 里含 translate/scale/rotate 是合成层，放行）
 *   A3 无限循环（`infinite`）的动画**只许**用 transform / opacity —— 有限时长的入场动画
 *      即使动了 box-shadow 也只跑一次，代价可接受；无限循环的会一直烧。
 *   A4 报告面：把每个 @keyframes 的属性清单印出来（人读用；不参与判定）
 *
 * 退出码：0=PASS / 1=A2 或 A3 判红 / 2=取数面不可读。
 */
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
export const CSS_FILES = ['src/redesign.css', 'src/index.css']

/** 允许在关键帧里出现的合成层友好属性。 */
export const COMPOSITED_OK = new Set(['transform', 'opacity', 'clip-path', 'visibility'])

/** 触发布局或重绘的属性（前缀匹配用）。 */
export const LAYOUT_PREFIXES = [
  'width', 'height', 'top', 'left', 'right', 'bottom',
  'margin', 'padding', 'box-shadow', 'filter', 'border', 'background',
  'font-size', 'line-height', 'letter-spacing', 'inset', 'flex', 'grid',
]

/** 剥掉 CSS 注释（判据不许把注释里的示例当动画）。 */
export function stripComments(text) {
  return String(text).replace(/\/\*[\s\S]*?\*\//g, '')
}

/**
 * 从 CSS 文本里抠出所有 @keyframes 块：返回 [{name, body, line}]。
 * 用括号配对而不是正则贪婪 —— 关键帧体内有嵌套花括号（每个百分比是一层）。
 */
export function collectKeyframes(css) {
  const out = []
  const src = stripComments(css)
  const re = /@keyframes\s+([\w-]+)\s*\{/g
  let m
  while ((m = re.exec(src)) !== null) {
    const start = m.index + m[0].length
    let depth = 1
    let i = start
    while (i < src.length && depth > 0) {
      const ch = src[i]
      if (ch === '{') depth += 1
      else if (ch === '}') depth -= 1
      i += 1
    }
    const body = src.slice(start, i - 1)
    const line = src.slice(0, m.index).split('\n').length
    out.push({ name: m[1], body, line })
  }
  return out
}

/** 从一个关键帧体里取所有被赋值的属性名（去重）。 */
export function propsOf(body) {
  const set = new Set()
  for (const m of body.matchAll(/([a-zA-Z-]+)\s*:/g)) set.add(m[1].toLowerCase())
  return [...set]
}

/** 这段 CSS 里哪些 selector 用了 infinite 动画，以及引用了哪个 keyframes 名。 */
export function infiniteAnimationNames(css) {
  const src = stripComments(css)
  const names = new Set()
  // animation: <name> ... infinite  或  animation-name: <name> 配合 animation-iteration-count: infinite
  for (const m of src.matchAll(/animation\s*:\s*([^;{}]+)/g)) {
    const decl = m[1]
    if (!/infinite/.test(decl)) continue
    for (const tok of decl.split(/[\s,]+/)) {
      const t = tok.trim()
      if (/^[a-zA-Z][\w-]*$/.test(t) && !['infinite', 'linear', 'ease', 'ease-in', 'ease-out', 'ease-in-out', 'normal', 'reverse', 'alternate', 'forwards', 'backwards', 'both', 'none', 'paused', 'running'].includes(t)) {
        names.add(t)
      }
    }
  }
  return names
}

function isLayoutProp(prop) {
  return LAYOUT_PREFIXES.some((p) => prop === p || prop.startsWith(p + '-'))
}

export function evaluate({ files }) {
  const rows = []
  if (!files || !files.length) {
    rows.push({ id: 'A1', pass: false, unverified: true, detail: '取数面为空（一个 CSS 文件都没读到）⇒ 未观测不是通过' })
    return { rows, rc: 2, keyframes: [] }
  }
  const all = []
  for (const { path, css } of files) {
    for (const kf of collectKeyframes(css)) all.push({ ...kf, path })
  }
  if (!all.length) {
    rows.push({ id: 'A1', pass: false, unverified: true, detail: `扫了 ${files.length} 份 CSS 但一个 @keyframes 都没有 ⇒ 取数面可能坏了（本仓至少有 11 个）` })
    return { rows, rc: 2, keyframes: [] }
  }
  rows.push({ id: 'A1', pass: true, detail: `取数面 ${files.length} 份 CSS｜关键帧 ${all.length} 个` })

  // A2：关键帧里出现布局/重绘属性
  const bad = []
  for (const kf of all) {
    const props = propsOf(kf.body)
    const offenders = props.filter(isLayoutProp)
    if (offenders.length) bad.push({ ...kf, offenders, props })
  }
  rows.push({
    id: 'A2', pass: bad.length === 0,
    detail: bad.length === 0
      ? `${all.length} 个关键帧全部只用合成层属性（transform / opacity / clip-path 等）`
      : `${bad.length} 个关键帧动画了布局或重绘属性：` + bad.map((b) => `@keyframes ${b.name}（${b.path}:${b.line}）→ ${b.offenders.join(',')}`).join(' ; ')
        + ' ⇒ 每帧触发 layout/paint；改用 transform + opacity',
  })

  // A3：infinite 动画只许合成层属性（用 infinite 名 ⇄ 关键帧属性交叉）
  const infin = new Set()
  for (const { css } of files) for (const n of infiniteAnimationNames(css)) infin.add(n)
  const badInfin = all.filter((kf) => infin.has(kf.name) && propsOf(kf.body).some(isLayoutProp))
  rows.push({
    id: 'A3', pass: badInfin.length === 0,
    detail: badInfin.length === 0
      ? `无限循环动画 ${infin.size} 个（${[...infin].join(', ') || '无'}）全部只用合成层属性`
      : `无限循环动画动了布局/重绘属性：` + badInfin.map((b) => `@keyframes ${b.name} → ${propsOf(b.body).filter(isLayoutProp).join(',')}`).join(' ; ')
        + ' ⇒ 会一直烧主线程，必须改成 transform/opacity',
  })

  // A4：报告面（只印不判）
  rows.push({
    id: 'A4', pass: true, warn: false,
    detail: '关键帧属性清单：' + all.map((kf) => `${kf.name}[${propsOf(kf.body).join(',')}]`).join(' '),
  })

  const hardFail = rows.some((r) => r.pass === false && !r.unverified)
  const unver = rows.some((r) => r.unverified)
  return { rows, rc: hardFail ? 1 : (unver ? 2 : 0), keyframes: all }
}

export function main() {
  const files = []
  for (const rel of CSS_FILES) {
    const p = join(ROOT, rel)
    if (!existsSync(p)) continue
    try { files.push({ path: rel, css: readFileSync(p, 'utf8') }) } catch (e) {
      console.error('[anim-props] 读不动 ' + rel + '：' + String(e.message || e).split('\n')[0])
      return 2
    }
  }
  const { rows, rc } = evaluate({ files })
  for (const r of rows) {
    const tag = r.unverified ? 'UNVERIFIED' : (r.pass ? (r.warn ? 'WARN' : 'PASS') : 'FAIL')
    console.log(`${tag.padEnd(10)} ${r.id} :: ${r.detail}`)
  }
  console.log(`[verify:anim-props] GATE-${rc === 0 ? 'PASS' : (rc === 2 ? 'UNVERIFIED' : 'FAIL')} :: 检查 ${rows.length}/${rows.length}｜rc=${rc}`)
  return rc
}

const invokedDirectly = process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('check-anim-props.mjs')
if (invokedDirectly) process.exit(main())
