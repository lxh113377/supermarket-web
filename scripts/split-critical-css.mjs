#!/usr/bin/env node
/**
 * 首屏 critical CSS 拆分（第 96 轮 R7）。
 *
 * 一手动因（本机 br 口径实测，A/B 三轮取中位）：
 *   全内联  → 首访 FCP 668ms，回访 145KB（document 不可缓存，每次都要重下整份 CSS）
 *   全外链  → 首访 FCP 1300ms（<link rel=stylesheet> 渲染阻塞，连首屏壳一起挡）
 *             回访 5KB
 * 两头不能同时要 —— 但**只内联首屏需要的那些规则**可以：
 *   拆开后首访 document ≈ 9KB（壳 + critical 4.2KB + HTML），回访也 ≈ 9KB。
 *
 * 为什么 critical 判定用"首屏实际用到的 class"而不是"above-the-fold 坐标"：
 * 本仓是 SPA，dom 结构随路由变；用一像素扫描既慢又不可复算。
 * 落地页的 class 集合是 `_r96-perf/used-classes.json` 那种实测产物的同族口径 ——
 * 但构建期不能跑浏览器，所以改为**从 HomePage / MarketHero / CustomerHeader 等
 * 首屏组件的源码里取 class 词表**（源码是构建期可读的真相源）。
 * 取不到的（动态拼接）按"宁可多内联"处理：漏一条 critical 会让首屏闪一下无样式。
 *
 * 产物形态：
 *   <style>壳 CSS</style>
 *   <style>critical CSS（含 CSP sha256）</style>
 *   <link rel="stylesheet" href="...css" media="print" onload="this.media='all'">
 *       ↑ 异步加载，不阻塞渲染；onload 后切回 all 生效
 *   <noscript><link rel="stylesheet" href="...css"></noscript>
 *
 * 退出码：0=写过 / 2=取数面不可读（未观测）
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const dist = path.join(root, 'dist')

/** 首屏组件的源码（构建期可读的 class 真相源）。少了会让首屏闪无样式。 */
const FIRST_SCREEN_SOURCES = [
  'src/pages/HomePage.tsx',
  'src/components/brand/MarketHero.tsx',
  'src/components/brand/CustomerHeader.tsx',
  'src/components/brand/BrandMark.tsx',
  'src/components/InstallPrompt.tsx',
]

/** 从源码里抽 className 词表（含模板串里能静态识别的、以及条件里的字符串字面量）。 */
export function collectFirstScreenClasses(sources) {
  const out = new Set()
  for (const rel of sources) {
    const p = path.join(root, rel)
    if (!existsSync(p)) continue
    const src = readFileSync(p, 'utf8')
    // className="a b" / className={`a b`} / className={cond ? 'a' : 'b'}
    for (const m of src.matchAll(/className\s*=\s*(?:["'`]([^"'`]*)|\{\s*["'`]([^"'`]*))/g)) {
      const text = (m[1] || m[2] || '').replace(/\$\{[^}]*\}/g, ' ')
      for (const t of text.split(/\s+/)) if (/^[a-zA-Z][\w-]*$/.test(t)) out.add(t)
    }
    // 源码里所有形如 'a b c' 的 class 串（覆盖变量存储与条件分支）
    for (const m of src.matchAll(/['`]([a-z][a-z0-9-]*(?:\s+[a-z][a-z0-9-]*)+)['`]/g)) {
      for (const t of m[1].split(/\s+/)) if (/^[a-z][\w-]*$/.test(t)) out.add(t)
    }
    // 单个 class 字符串（如 'pill-active'）
    for (const m of src.matchAll(/['`]([a-z][a-z0-9]*(?:-[a-z0-9]+)+)['`]/g)) out.add(m[1])
  }
  return out
}

/** 把 CSS 切成顶层规则（保留 @media 整体）。 */
export function splitRules(css) {
  const out = []
  let i = 0
  while (i < css.length) {
    if (css.startsWith('/*', i)) { const e = css.indexOf('*/', i); i = e < 0 ? css.length : e + 2; continue }
    const brace = css.indexOf('{', i)
    if (brace < 0) break
    const sel = css.slice(i, brace).trim()
    let depth = 1
    let j = brace + 1
    while (j < css.length && depth > 0) {
      if (css[j] === '{') depth += 1
      else if (css[j] === '}') depth -= 1
      j += 1
    }
    const body = css.slice(brace, j)
    if (sel.startsWith('@media') || sel.startsWith('@supports') || sel.startsWith('@layer')) {
      // 整块保留（内部规则一起判定：只要有一条命中就整块进 critical，避免断样）
      out.push({ sel, body, text: sel + body, at: true })
    } else if (!sel.startsWith('@')) {
      out.push({ sel, body, text: sel + body, at: false })
    } else {
      // @font-face / @keyframes 等：一律进 critical（字体与动画缺失会直接可见）
      out.push({ sel, body, text: sel + body, at: true, always: true })
    }
    i = j
  }
  // 尾部空白（通常是最后一个 '}' 之后的 '\n'）不属于任何规则，但它是原始字节的一部分。
  // 丢弃它会让「critical + lazy == 原 CSS」的对账差 1 字节（R7 实测），
  // 而那个对账正是拼接没丢内容的唯一证据 ⇒ 把它作为一条"永远 critical"的规则保住顺序。
  if (i < css.length) {
    const tail = css.slice(i)
    if (tail.trim() === '') out.push({ sel: '', body: '', text: tail, at: true, always: true })
  }
  return out
}

/** 判定一条规则是否属于首屏 critical。 */
export function isCritical(rule, classes) {
  if (rule.always) return true
  if (rule.at) {
    // @media 块：看内部有没有命中
    const inner = [...rule.body.matchAll(/\.([a-zA-Z0-9_-]+)/g)].map((m) => m[1])
    if (inner.length === 0) return true
    return inner.some((c) => classes.has(c))
  }
  const cls = [...rule.sel.matchAll(/\.([a-zA-Z0-9_-]+)/g)].map((m) => m[1])
  if (cls.length === 0) return true // 元素选择器（html/body/*）必须留
  return cls.some((c) => classes.has(c))
}

async function main() {
  const htmlPath = path.join(dist, 'index.html')
  if (!existsSync(htmlPath)) {
    console.error('[critical-css] dist/index.html 不存在 ⇒ 先跑 vite build')
    return 2
  }
  let html = readFileSync(htmlPath, 'utf8')
  // 找到当前内联的那份大 <style>（CSS 本体）
  const styles = [...html.matchAll(/<style([^>]*)>([\s\S]*?)<\/style>/g)]
  if (styles.length < 2) {
    console.error('[critical-css] 找不到两份内联 <style>（壳 + CSS）⇒ 上游 inline-critical-css 可能改了形态')
    return 2
  }
  // 最大的那份就是 CSS 本体
  const cssBlock = styles.reduce((a, m) => (m[2].length > (a ? a[2].length : 0) ? m : a), null)
  const cssText = cssBlock[2]

  const classes = collectFirstScreenClasses(FIRST_SCREEN_SOURCES)
  if (classes.size === 0) {
    console.error('[critical-css] 抽不到任何首屏 class ⇒ 取数面坏了，未观测')
    return 2
  }

  const rules = splitRules(cssText)
  if (rules.length === 0) {
    console.error('[critical-css] 切不出任何规则 ⇒ 解析器坏了，未观测')
    return 2
  }
  const crit = rules.filter((r) => isCritical(r, classes))
  const rest = rules.filter((r) => !isCritical(r, classes))

  // 级联保护（第 96 轮 R7 自查发现）：拆分会让 lazy 规则**全部排到 critical 之后**，
  // 于是一条原本在 critical 规则**之前**的 lazy 规则，同特异度时会从"输"变成"赢"。
  // 判据：lazy 里的每条规则，其选择器不许触碰任何首屏 class（否则顺序变化可能改样式）。
  // 触碰到的按"宁可多内联"处理 —— critical 大一点，总比首屏样式错好。
  const leaked = rest.filter((r) => {
    const cls = [...r.sel.matchAll(/\.([a-zA-Z0-9_-]+)/g)].map((m) => m[1])
    return cls.some((x) => classes.has(x))
  })
  if (leaked.length) {
    for (const r of leaked) { const i = rest.indexOf(r); if (i >= 0) rest.splice(i, 1); crit.push(r) }
    console.log('[critical-css] 级联保护：' + leaked.length + ' 条触碰首屏 class 的规则从异步挪回内联')
  }
  const critCss = crit.map((r) => r.text).join('')
  const restCss = rest.map((r) => r.text).join('')

  if (!restCss) {
    console.log('[critical-css] 没有可异步的规则（全都在首屏）⇒ 保持全内联，什么都没改')
    return 0
  }

  // 异步 CSS 写成一个新文件（文件名带 hash，可长缓存）
  const assetsDir = path.join(dist, 'assets')
  const restName = 'lazy-' + createHash('sha256').update(restCss, 'utf8').digest('hex').slice(0, 8) + '.css'
  writeFileSync(path.join(assetsDir, restName), restCss, 'utf8')

  // CSP：critical 换了内容 ⇒ 重算 style-src 哈希
  const hash = 'sha256-' + createHash('sha256').update(critCss, 'utf8').digest('base64')
  const oldHashMatch = /sha256-[A-Za-z0-9+/=]+/.exec(html)
  const oldHash = oldHashMatch ? oldHashMatch[0] : null

  // ⚠️ 这里**不能用** onload="this.media='all'"：CSP 是 script-src 'self'，
  // 内联事件处理器会被直接拦掉（R7 上线后实测控制台报「Executing inline event handler
  // violates ... 'script-src self'」，样式永远停在 media=print ⇒ 异步 CSS 永不生效）。
  // 改成：只打 media="print" + id，由**入口 JS**（已经在跑）在 load 后切到 all。
  // 这样零内联脚本、CSP 安全，且仍然不阻塞首屏渲染。
  const asyncTags =
    '<link id="lazy-css" rel="stylesheet" href="./assets/' + restName + '" media="print">\n' +
    '    <noscript><link rel="stylesheet" href="./assets/' + restName + '"></noscript>'

  // 替换：把大 style 换成 critical style + 异步 link
  html = html.replace(cssBlock[0], '<style>' + critCss + '</style>\n    ' + asyncTags)
  if (oldHash) html = html.split(oldHash).join(hash)

  writeFileSync(htmlPath, html, 'utf8')
  console.log('[critical-css] critical ' + crit.length + '/' + rules.length + ' 条 ' +
    (Buffer.byteLength(critCss) / 1024).toFixed(1) + 'KB 内联｜其余 ' + (Buffer.byteLength(restCss) / 1024).toFixed(1) +
    'KB 异步（assets/' + restName + '）｜index.html ' + html.length + 'B')
  return 0
}

const invokedDirectly = process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('split-critical-css.mjs')
if (invokedDirectly) main().then((rc) => process.exit(rc))
