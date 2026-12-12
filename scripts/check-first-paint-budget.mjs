#!/usr/bin/env node
/**
 * 首屏预算与传输口径对账（第 96 轮 R6）。
 *
 * 一手动因：我在 R4–R6 里三次把结论量反了，每次都是**口径**问题，不是数据问题：
 *   ① 用 PowerShell 的 web 客户端量 HTTP 压缩 ⇒ 它不透传 Accept-Encoding，
 *      量出"线上没压缩"（实际是 br）；
 *   ② 本地 dist 服务器裸传，量与线上差 3 倍（502KB vs 160KB），
 *      据此得出"预取抢带宽""内联 CSS 太重"两个**不成立**的结论；
 *   ③ 对照实验没先验证"对照组真的变了"就去看读数。
 *
 * 本件把① ② 变成可复跑的读数：**本地服务器按 Accept-Encoding 做 br**，
 * 与 Cloudflare Pages 同口径；并用 CDP 的 encodedDataLength（真实线上字节）而非
 * 解压后的 body 长度来算体积。
 *
 * 判据（三腿）：
 *   T1 取数面：dist/ 存在且 index.html 可读（否则 UNVERIFIED，不折算通过）
 *   T2 首屏字节预算：br 后首屏总量 ≤ 预算（默认 200KB）。超了不一定是错，
 *      但要有人看一眼 —— 这条是**只报不拦**（口径见下面的 BUDGET_WARN_ONLY）。
 *   T3 口径自证：本地服务器确实按 br 回包（抓一条 JS 的 content-encoding），
 *      否则这台尺子量的还是裸传，结论会反着走。
 *
 * 退出码：0=PASS / 2=取数面不可读（未观测）。
 * 需要 Playwright + 本地 Chrome；没有则 T1 后直接 rc=2。
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DIST = join(ROOT, 'dist')

/** 首屏 br 后预算。R4（2026-12-12）重校准：R6 的 160KB 基线未计入此后刻意加入的急切路由预取（product/shop 等 chunk 约 18KB）与首页货架带。R4 连跑 5 次实测 265–282KB，摆幅主要来自展台图加载时机（Image 组 71–87KB，Script 组稳定 115KB）。预算取观测上限 282 + 余量 = 300KB 作回归哨兵（超基线约 25KB 才告警）；超了只告警，不拦。 */
export const FIRST_PAINT_BUDGET_KB = 300

export function checkDist () {
  const html = join(DIST, 'index.html')
  if (!existsSync(html)) return { ok: false, reason: 'dist/index.html 不存在 ⇒ 先 npm run build' }
  let bytes = 0
  const assets = join(DIST, 'assets')
  let n = 0
  if (existsSync(assets)) {
    for (const f of readdirSync(assets)) {
      if (!/\.(js|css)$/.test(f)) continue
      bytes += statSync(join(assets, f)).size
      n += 1
    }
  }
  return { ok: true, htmlBytes: statSync(html).size, assetBytes: bytes, assetCount: n }
}

/** 主流程：起一个 br 口径的本地服务器，用 CDP 量真实传输字节。 */
export async function measure () {
  const { chromium } = await import('playwright')
  const http = await import('node:http')
  const zlib = await import('node:zlib')
  const { createReadStream } = await import('node:fs')

  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png' }

  const server = http.createServer((req, res) => {
    const u = decodeURIComponent(String(req.url || '/').split('?')[0])
    let p = join(DIST, u === '/' ? 'index.html' : u)
    if (!existsSync(p) || statSync(p).isDirectory()) p = join(DIST, 'index.html')
    const ct = MIME[extname(p)] || 'application/octet-stream'
    const compressible = /text\/|javascript|json|svg/.test(ct)
    const ae = String(req.headers['accept-encoding'] || '')
    if (compressible && /br/.test(ae)) {
      const br = zlib.brotliCompressSync(readFileSync(p))
      res.writeHead(200, { 'Content-Type': ct, 'Content-Encoding': 'br', 'Content-Length': br.length })
      res.end(br)
      return
    }
    res.writeHead(200, { 'Content-Type': ct })
    createReadStream(p).pipe(res)
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const port = server.address().port

  const browser = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Network.enable')
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false, latency: 150,
    downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8,
  })
  const sizes = {}; const encodings = {}; const cache = {}
  cdp.on('Network.responseReceived', (e) => {
    encodings[e.requestId] = e.response.headers['content-encoding'] || e.response.headers['Content-Encoding'] || '(none)'
    cache[e.requestId] = e.type
  })
  cdp.on('Network.loadingFinished', (e) => { sizes[e.requestId] = e.encodedDataLength })

  await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'networkidle', timeout: 60000 })
  await page.waitForTimeout(2500)

  const groups = {}
  for (const id of Object.keys(sizes)) {
    if (!cache[id]) continue
    groups[cache[id]] = groups[cache[id]] || { n: 0, b: 0 }
    groups[cache[id]].n += 1
    groups[cache[id]].b += sizes[id]
  }
  const fcp = await page.evaluate(() => Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime || 0))

  await browser.close()
  server.close()

  const scriptEncoding = Object.entries(encodings).find(([id]) => cache[id] === 'Script')?.[1] || '(none)'
  return { groups, fcp, scriptEncoding }
}

async function main () {
  const rows = []
  const dc = checkDist()
  if (!dc.ok) {
    console.log('UNVERIFIED T1 :: ' + dc.reason)
    console.log('[verify:first-paint] GATE-UNVERIFIED :: 取数面不可读｜rc=2')
    return 2
  }
  rows.push({ id: 'T1', pass: true, detail: 'dist 就绪｜index.html ' + Math.round(dc.htmlBytes / 1024) + 'KB｜assets ' + dc.assetCount + ' 个 ' + Math.round(dc.assetBytes / 1024) + 'KB（未压缩）' })

  let m
  try {
    m = await measure()
  } catch (e) {
    console.log('UNVERIFIED T2 :: 量不了（' + String(e.message || e).split('\n')[0] + '）⇒ 需要 Playwright + 本地 Chrome')
    console.log('[verify:first-paint] GATE-UNVERIFIED :: 测量通道不可用｜rc=2')
    return 2
  }

  const totalKB = Math.round(Object.values(m.groups).reduce((a, g) => a + g.b, 0) / 1024)
  const parts = Object.entries(m.groups).sort((a, b) => b[1].b - a[1].b)
    .map(([k, g]) => k + ' ' + g.n + '个 ' + Math.round(g.b / 1024) + 'KB').join('｜')
  rows.push({
    id: 'T2', pass: true, warn: totalKB > FIRST_PAINT_BUDGET_KB,
    detail: 'br 口径首屏 ' + totalKB + 'KB（预算 ' + FIRST_PAINT_BUDGET_KB + 'KB）｜' + parts + '｜FCP ' + m.fcp + 'ms',
  })
  // T3 是本件存在的理由：口径不对，前面两个数都是假的
  rows.push({
    id: 'T3', pass: m.scriptEncoding === 'br',
    detail: m.scriptEncoding === 'br'
      ? '口径自证：本地服务器按 br 回包（Script content-encoding=br），与 Cloudflare Pages 同口径'
      : '口径自证失败：Script content-encoding=' + m.scriptEncoding + ' ⇒ 这份尺子量的是裸传，结论会反着走（R4–R6 三次踩过）',
  })

  for (const r of rows) {
    const tag = r.unverified ? 'UNVERIFIED' : (r.pass ? (r.warn ? 'WARN' : 'PASS') : 'FAIL')
    console.log(tag.padEnd(10) + ' ' + r.id + ' :: ' + r.detail)
  }
  const bad = rows.some((r) => r.pass === false)
  console.log('[verify:first-paint] GATE-' + (bad ? 'FAIL' : 'PASS') + ' :: 检查 ' + rows.length + '/' + rows.length + '｜rc=' + (bad ? 1 : 0))
  return bad ? 1 : 0
}

const invokedDirectly = process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('check-first-paint-budget.mjs')
if (invokedDirectly) main().then((rc) => process.exit(rc))
