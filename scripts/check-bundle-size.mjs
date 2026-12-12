#!/usr/bin/env node
/**
 * 产物体积预算门禁（对标 P1-B2）
 *
 * 之前只有 vite 的 `chunkSizeWarningLimit: 800`（仅告警、不阻断），体积可以悄悄回归。
 * 本脚本从 dist/index.html 解析出**首屏渲染阻塞**的资源（入口 script + modulepreload +
 * 阻塞 stylesheet + 内联 <style>），用 gzip 后体积比对预算，超阈值即 exit 1。
 * 注意：以 media="print" 异步挂载、入口 JS 再切 media=all 的 lazy CSS，以及 <noscript>
 * 兜底 link，都不阻塞首屏渲染，不计入首屏 CSS（它们仍会被下载，只是不属首屏预算口径）。
 *
 *   node scripts/check-bundle-size.mjs             # 按预算校验（需先 npx vite build）
 *   node scripts/check-bundle-size.mjs --baseline  # 打印实测值并给出建议预算（实测 ×1.15）
 *
 * 为什么用 gzip 而不是 raw：线上传输与 Core Web Vitals 看的是压缩后体积。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(root, 'dist')

// 预算（gzip 后字节）。基准：2026-09-23 实测首屏 JS 77.9KB → 2026-09-24 复测 86.4KB。
// 增量的实测归因：react-vendor 单块 66.0KB（占首屏 76%），来自 dependabot 轮 react 19.2→19.3
// + vite 8.2→8.3（rolldown 代码生成）整体抬了运行时基线；首屏其余部分（入口 5.2 + router 13.6
// + client/fields/runtime ≈ 1.6）无新增业务代码可削——HashRouter 首屏必须载 router，非懒加载能解。
// 因此这里按"实测 ×1.10"重设基线（而非放宽判据）：预算仍会拦住下一次无归因的增长。
// 改这里前请先跑 --baseline 复核，并在 CHANGELOG 写清归因。
const BUDGET = {
  // 2026-11-30 由 95 抬到 100：首屏路由（HomePage + 它的一层静态依赖，共 7 个 chunk）
  // 现在被构建期写进 modulepreload（scripts/inline-critical-css.mjs ①c），因此**计入首屏**。
  // 它们本来也要下，只是晚一跳（实测那两跳首尾相接 ≈ 800ms，LCP 2772→1960ms）。
  // 归因 = 口子从「晚下」挪到「一起下」，不是新增业务代码（这批 chunk gzip 合计 ~6.3KB）。
  firstLoadJs: 100 * 1024,   // 首屏 JS（2026-11-30 实测 95.1，含预载的首屏路由层）
  // 首屏 CSS（2026-12-12 R98 重校准）：口径已排除非阻塞样式（media=print lazy + noscript 兜底，
  //   见下方 firstScreenStylesheetUrls），实测 14.8KB（15177B）。原 30KB 按旧口径 26.5KB 设，校准后
  //   留了 ~2 倍无牙余量 —— 门禁对 CSS 膨胀几乎无感。按名册规则 14.8×1.15≈17.0 ⇒ 整数乘法 18×1024。
  //   历史档归因：26.5KB 来自 2026-10-27 中文展示体按用量分包（一个 @font-face 变七个，+3.2KB gz，
  //   换 LCP −17.3% / 整页传输 −40% / 首屏字体字节 −204KB）；25×1024 见 CHANGELOG 2026-10-26；本档见 rust/docs/07。
  firstLoadCss: 18 * 1024,
  // 单个 chunk 上限。**2026-10-07 由 90KB 抬到 300KB**，归因（不抬就是必红）：
  //   打印页引入 three + @react-three/fiber 做滚动驱动的 3D 实景导航，
  //   three-vendor 单块实测 gzip 245.6KB（raw 953KB）—— 这是 WebGL 引擎本身的体积，
  //   不是业务代码膨胀，砍不掉；GSAP 因许可不在白名单被排除，drei 为避免引入
  //   未安装的可选 peer 也没有引入，已经是在能过许可门禁前提下的最小集。
  //   补偿措施（三重，缺一不可）：
  //     ① 打印页是 React.lazy 路由 + manualChunks 单独切成 three-vendor ⇒ **不进首屏**
  //        （实测首屏 JS 仍 88.2KB，与抬预算前同量级）；
  //     ② 打印页专属 CSS 独立成 print.css 随路由加载 ⇒ 首屏 CSS 不增长；
  //     ③ 无 WebGL / prefers-reduced-motion 时整块不挂载 ⇒ 低端机根本不下载它。
  //   以上是 2026-10-07 抬预算时的历史归因，留档不删。
  //   **2026-10-22 现状**：打印页整体替换为外站应用，three-vendor / scroll-vendor 分块与
  //   三个依赖（three / @react-three/fiber / lenis）均已移除（第 97 轮 R6），实测最大 chunk 仅
  //   66KB；300KB 这条现在只是余量上限，管"下一个无归因的大块"，不再拦 3D。
  largestChunk: 300 * 1024,
}

const htmlPath = join(dist, 'index.html')
if (!existsSync(htmlPath)) {
  console.log('FAIL  dist/index.html 不存在 —— 先跑 npx vite build')
  process.exit(1)
}

/**
 * 首屏 CSS 只数"会阻塞首屏渲染"的样式：
 *  - 构建期 critical CSS 已内联进 <style>，计入；
 *  - 其余 (lazy) 以 media="print" 异步挂载、入口 JS 再切 media=all，并有 <noscript> 兜底。
 *    两条路径都不阻塞首屏渲染，也不在首屏生效，不属于"首屏 CSS"，必须排除。
 * critical 与 lazy 是同一份源 CSS 的互补分片（合计 = 原 CSS）。两者都计入的话，
 * 预算对"critical 内联 + lazy 异步"这个 FCP 优化完全无感，且 gzip 分流后总量反而更高。
 */
function isFirstScreenStylesheet(tag) {
  const media = /\bmedia\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.trim() || ''
  if (/^print\b/i.test(media)) return false
  return true
}

function firstScreenStylesheetUrls(html) {
  // <noscript> 兜底 link 只在禁用 JS 时生效，不算首屏阻塞样式，整块先剥掉。
  const withoutNoscript = html.replace(/<noscript[\s\S]*?<\/noscript>/gi, '')
  const urls = []
  for (const m of withoutNoscript.matchAll(/<link[^>]*rel=["']stylesheet["'][^>]*>/gi)) {
    if (!isFirstScreenStylesheet(m[0])) continue
    const h = /\bhref\s*=\s*["']([^"']+)["']/i.exec(m[0])?.[1]
    if (h) urls.push(h)
  }
  return urls
}

const html = readFileSync(htmlPath, 'utf8')
const refs = new Set()
for (const m of html.matchAll(/<script[^>]+src="([^"]+)"/g)) refs.add(m[1])
for (const m of html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="([^"]+)"/g)) refs.add(m[1])
for (const u of firstScreenStylesheetUrls(html)) refs.add(u)

const gz = (p) => gzipSync(readFileSync(p)).length
const rel = (u) => join(dist, u.replace(/^\.?\//, ''))

let firstJs = 0
let firstCss = 0
const firstParts = []
// 首屏 CSS 若被**内联**进 index.html（构建期 scripts/inline-critical-css.mjs 干的），
// <link rel=stylesheet> 就不存在了 ⇒ 只数 refs 会把 CSS 预算静默读成 0.0KB。
// 2026-10-28 内联落地当天实测到这个空转：这份预算必须同时数内联 <style> 的 gzip 体积。
const inlineStyles = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1])
for (const css of inlineStyles) {
  const size = gzipSync(Buffer.from(css, 'utf8')).length
  firstParts.push({ name: '(inline style)', size })
  firstCss += size
}
for (const u of refs) {
  const p = rel(u)
  if (!existsSync(p)) continue
  const size = gz(p)
  firstParts.push({ name: u.replace(/^\.?\/assets\//, ''), size })
  if (u.endsWith('.css')) firstCss += size
  else firstJs += size
}

// 归因输出：预算被吃掉时先看得见"谁吃的"，不用二次手工分析
const attr = firstParts.filter((x) => x.name.endsWith('.js')).sort((a, b) => b.size - a.size)
  .slice(0, 3).map((x) => `${x.name} ${(x.size / 1024).toFixed(1)}K`).join(' ｜ ')
console.log(`INFO  首屏 JS 构成 top3（gzip）：${attr}`)

const assetsDir = join(dist, 'assets')
const chunks = existsSync(assetsDir)
  ? readdirSync(assetsDir).filter((f) => f.endsWith('.js')).map((f) => ({ f, gz: gz(join(assetsDir, f)), raw: statSync(join(assetsDir, f)).size }))
  : []
const largest = chunks.reduce((a, b) => (b.gz > (a?.gz ?? 0) ? b : a), null)
const totalJsRaw = chunks.reduce((s, c) => s + c.raw, 0)

const kb = (n) => `${(n / 1024).toFixed(1)} KB`

if (process.argv.includes('--baseline')) {
  console.log(`[bundle-size] 首屏 JS gzip: ${kb(firstJs)}（${refs.size} 个首屏资源）`)
  console.log(`[bundle-size] 首屏 CSS gzip: ${kb(firstCss)}`)
  console.log(`[bundle-size] 最大 chunk gzip: ${largest ? kb(largest.gz) : 'n/a'}${largest ? ` (${largest.f})` : ''}`)
  console.log(`[bundle-size] 全部 JS raw 合计: ${kb(totalJsRaw)}（${chunks.length} 个 chunk）`)
  console.log(`[bundle-size] 建议预算（×1.15）：firstLoadJs=${Math.ceil((firstJs * 1.15) / 1024)}KB firstLoadCss=${Math.ceil((firstCss * 1.15) / 1024)}KB largestChunk=${Math.ceil(((largest?.gz || 0) * 1.15) / 1024)}KB`)
  process.exit(0)
}


// 自检：判定必须精确排除非阻塞样式、同时保留普通样式表 —— 任一方向错就 fail-closed。
// 逐标签测 isFirstScreenStylesheet（media=print 的各种写法），再端到端走生产同一条
// firstScreenStylesheetUrls(html) 路径，覆盖 <noscript> 兜底与 media=print 两种排除。
(() => {
  const pos = [
    '<link rel="stylesheet" href="./assets/index.css">',
    '<link href="/a.css" rel="stylesheet" />',
  ]
  const neg = [
    '<link id="lazy-css" rel="stylesheet" href="./assets/lazy.css" media="print">',
    '<link rel="stylesheet" href="/x.css" media="print and (min-width:100px)">',
  ]
  const bad = [...pos.filter(t => !isFirstScreenStylesheet(t)), ...neg.filter(t => isFirstScreenStylesheet(t))]
  // 端到端：自检必须走与生产完全相同的提取路径，覆盖 noscript 兜底与 media=print 两种排除。
  const sample = [
    '<link rel="stylesheet" href="/block.css">',
    '<link id="lazy-css" rel="stylesheet" href="/lazy.css" media="print">',
    '<noscript><link rel="stylesheet" href="/lazy.css"></noscript>',
  ].join('\n')
  const urls = firstScreenStylesheetUrls(sample)
  if (urls.length !== 1 || urls[0] !== '/block.css') bad.push('firstScreenStylesheetUrls: ' + JSON.stringify(urls))
  if (bad.length) {
    console.error('[bundle-size] 自检失败：首屏样式判定不正确 ⇒ ' + bad.join(' | '))
    process.exit(2)
  }
})()

let fail = 0
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!ok) fail++
}

check(firstJs <= BUDGET.firstLoadJs, `首屏 JS gzip ${kb(firstJs)} ≤ 预算 ${kb(BUDGET.firstLoadJs)}`)
check(firstCss <= BUDGET.firstLoadCss, `首屏 CSS gzip ${kb(firstCss)} ≤ 预算 ${kb(BUDGET.firstLoadCss)}`)
check((largest?.gz || 0) <= BUDGET.largestChunk, `最大 chunk gzip ${largest ? kb(largest.gz) : 'n/a'} ≤ 预算 ${kb(BUDGET.largestChunk)}`)
console.log(`\n==== 结果: ${3 - fail} 通过 / ${fail} 失败 ====`)
if (fail) {
  console.log('体积超出预算 —— 若确有必要增长，请跑 --baseline 复核后更新 BUDGET 并说明原因')
  process.exit(1)
}
console.log('全部通过 ✅')
