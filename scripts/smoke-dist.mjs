#!/usr/bin/env node
/**
 * 生产产物冒烟（第 96 轮 R9）。
 *
 * 一手动因：R8 一轮里出了**三个上线即坏、但 172 个静态测试全绿**的 bug：
 *   ① `<link onload="this.media='all'">` 被 CSP `script-src self` 拦掉
 *      ⇒ 88.7KB 异步 CSS 永远停在 media=print，首屏之外的页面掉样式；
 *   ② `MarketHero` 漏了一个 import ⇒ 运行时 ReferenceError
 *      ⇒ 整个 HomePage 被 ErrorBoundary 接住，首屏白屏；
 *   ③ 候选池与组件过滤条件口径不一致 ⇒ 交集为空，展台图一个都不渲染。
 *
 * 这三条的共同点：**都只在真浏览器里、只在 dist 产物上才暴露**。
 * 现有 31 个 e2e spec 跑的是 vite dev server —— dev 模式不内联 CSS、
 * 不拆 critical、CSP 也不同，产物层面的病它看不见。
 *
 * 本件补的就是这一层：起一个与 Cloudflare Pages **同口径**（br 压缩）的静态服务器，
 * 用真 Chromium 打开 dist/index.html，断言四件事：
 *   R1 无未捕获异常 / 无 CSP 违规（R8 的 ①② 都属这条）
 *   R2 首屏真有内容渲染（不是白屏、不是只剩 ErrorBoundary 兜底）
 *   R3 异步 CSS 真的生效（media 已切到 all 且样式表已加载 —— R8 的 ① 正是这里漏的）
 *   R4 展台图真的渲染出来且有 srcset（R8 的 ③）
 *
 * 退出码：0=PASS / 1=有断言失败 / 2=环境不可用（没 dist 或没浏览器 ⇒ UNVERIFIED，不算通过）。
 */
import { existsSync } from 'node:fs'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
// 允许指向别的产物目录（负例演习用：把 R8 的 CSP bug 灌回一份 dist-neg，确认判据真能判红）
const DIST = process.env.SMOKE_DIST ? join(ROOT, process.env.SMOKE_DIST) : join(ROOT, 'dist')

/** CSP 违规与未捕获异常里，属于「本仓已知可接受」的：目前没有。留空是刻意的 ——
/** 一旦要豁免，必须在这里写具名理由，且每条都要能被下面的 R1 打印出来。 */
export const KNOWN_NOISE = []

/**
 * 选择 playwright 浏览器通道（第 98 轮 R8）。
 * 显式 SMOKE_CHANNEL 优先（尊重 CI/调用方的确定选择）；未设置时按候选顺序探测本机已装浏览器，
 * 找到第一个返回其 channel；全都没有 ⇒ 回退 'chrome'（保留旧行为，fatal 文案会提示怎么指定）。
 * 只影响「用哪个浏览器打开 dist」，R1–R4 判据与退出码语义一律不改。
 * 抽成纯函数（env / exists 可注入）是为了让特征化测试无需真浏览器即可钉住优先级。
 */
export function resolveBrowserChannel(env = process.env, exists = existsSync) {
  const explicit = (env.SMOKE_CHANNEL || '').trim()
  if (explicit) return explicit
  const pf = env.ProgramFiles || 'C:/Program Files'
  const pf86 = env['ProgramFiles(x86)'] || 'C:/Program Files (x86)'
  const candidates = [
    { channel: 'chrome', paths: [pf + '/Google/Chrome/Application/chrome.exe', pf86 + '/Google/Chrome/Application/chrome.exe'] },
    { channel: 'msedge', paths: [pf86 + '/Microsoft/Edge/Application/msedge.exe', pf + '/Microsoft/Edge/Application/msedge.exe'] },
  ]
  for (const c of candidates) if (c.paths.some((x) => exists(x))) return c.channel
  return 'chrome'
}

/** 与 Cloudflare Pages 同口径的静态服务器（文本资源走 br）。 */
async function serve() {
  const http = await import('node:http')
  const zlib = await import('node:zlib')
  const { createReadStream, readFileSync } = await import('node:fs')
  const MIME = {
    '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
    '.webp': 'image/webp', '.woff2': 'font/woff2', '.svg': 'image/svg+xml',
    '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
  }
  const server = http.createServer((req, res) => {
    const u = decodeURIComponent(String(req.url || '/').split('?')[0])
    let p = join(DIST, u === '/' ? 'index.html' : u)
    if (!existsSync(p)) p = join(DIST, 'index.html')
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
  return { server, port: server.address().port }
}

/** 主检查。返回 { rows, fatal } */
export async function runSmoke() {
  const rows = []
  let chromium
  try {
    ({ chromium } = await import('playwright'))
  } catch {
    return { rows, fatal: 'playwright 未安装（需要在 CI 的 browser-install 之后跑）' }
  }
  if (!existsSync(join(DIST, 'index.html'))) return { rows, fatal: 'dist/index.html 不存在 ⇒ 先 npm run build' }

  let server, port, browser
  try {
    const s = await serve(); server = s.server; port = s.port
    const channel = resolveBrowserChannel()
    browser = await chromium.launch({ channel, args: ['--no-sandbox'] })
  } catch (e) {
    if (server) server.close()
    return { rows, fatal: '起不来浏览器/服务器（当前通道 ' + resolveBrowserChannel() + '）：' +
      String(e.message || e).split('\n')[0] + ' ⇒ 可设 SMOKE_CHANNEL=chrome|msedge 显式指定已装浏览器' }
  }

  const violations = []
  const pageErrors = []
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 300)))
  page.on('console', (m) => {
    if (m.type() !== 'error') return
    const t = m.text()
    // CSP 违规在 Chromium 里是 console error，不是 pageerror —— R8 的 ① 就藏在这里
    if (/Content Security Policy|violates the following/i.test(t)) violations.push(t.slice(0, 300))
  })

  await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'load', timeout: 30000 }).catch(() => {})
  await page.waitForTimeout(2500)

  // R1：无未捕获异常、无 CSP 违规
  const noise = (s) => KNOWN_NOISE.some((n) => s.includes(n))
  const realErrors = pageErrors.filter((s) => !noise(s))
  const realViolations = violations.filter((s) => !noise(s))
  rows.push({
    id: 'R1', pass: realErrors.length === 0 && realViolations.length === 0,
    detail: realErrors.length === 0 && realViolations.length === 0
      ? '无未捕获异常、无 CSP 违规'
      : '未捕获异常 ' + realErrors.length + ' 条 / CSP 违规 ' + realViolations.length + ' 条：' +
        [...realErrors, ...realViolations].slice(0, 3).join(' | ')
  })

  // R2：首屏真有内容（白屏 / ErrorBoundary 兜底都算失败）
  const body = await page.evaluate(() => ({
    text: (document.body.innerText || '').trim().length,
    rootChildren: document.getElementById('root')?.children.length ?? 0,
    hasErrorBoundary: /出错了|页面遇到问题|Something went wrong/i.test(document.body.innerText || ''),
  }))
  rows.push({
    id: 'R2', pass: body.text > 200 && body.rootChildren > 0 && !body.hasErrorBoundary,
    detail: '首屏文本 ' + body.text + ' 字｜#root 子节点 ' + body.rootChildren +
      (body.hasErrorBoundary ? '｜**命中 ErrorBoundary 兜底**（等于白屏）' : '')
  })

  // R3：异步 CSS 真的生效（media 已切 all）—— R8 的 ① 就死在这一步
  const lazy = await page.evaluate(() => {
    // 按 href 找，不按 id —— `id` 是实现细节，换一种注法（或有人回退成别的形态）不该让判据失明。
    // 判的是「异步样式表到底生效了没有」这件事本身。
    const links = [...document.querySelectorAll('link[rel="stylesheet"]')].filter(
      (l) => (l.getAttribute('href') || '').includes('lazy-'),
    );
    if (links.length === 0) return { present: false };
    const l = links[0];
    const sheet = [...document.styleSheets].find((s) => s.href && s.href.includes('lazy-'));
    return {
      present: true,
      media: l.getAttribute('media'),
      hasRules: !!(sheet && sheet.cssRules && sheet.cssRules.length > 0),
      // media=print 时浏览器**不解析**这张表（cssRules 为空）⇒ 两个信号一起看更准
      declared: l.getAttribute('media'),
    };
  })
  rows.push({
    id: 'R3',
    pass: !lazy.present || (lazy.media === 'all' && lazy.hasRules),
    detail: !lazy.present
      ? '没有异步样式表（未拆分 critical，合法形态）'
      : 'media=' + lazy.media + '｜已解析出规则=' + lazy.hasRules +
        (lazy.media !== 'all' ? ' ⇒ **异步 CSS 从未生效**（R8 的 CSP bug 就是这个形态）' : '')
  })

  // R4：展台图渲染且带 srcset —— R8 的 ③ 死在这一步
  const ex = await page.evaluate(() => {
    const figs = [...document.querySelectorAll('.market-exhibit')];
    const imgs = figs.map((f) => f.querySelector('img')).filter(Boolean);
    return {
      figures: figs.length,
      imgs: imgs.length,
      withSrcset: imgs.filter((i) => i.getAttribute('srcset')).length,
      withCurrent: imgs.filter((i) => i.currentSrc).length,
      naturalW: imgs.map((i) => i.naturalWidth),
    };
  })
  const exOk = ex.imgs > 0 && ex.withSrcset === ex.imgs && ex.withCurrent === ex.imgs && ex.naturalW.every((w) => w > 0);
  rows.push({
    id: 'R4', pass: exOk,
    detail: '展台 ' + ex.figures + ' 件｜img ' + ex.imgs + '｜带 srcset ' + ex.withSrcset +
      '｜已选源 ' + ex.withCurrent + '｜实际宽度 [' + ex.naturalW.join(',') + ']' +
      (ex.imgs === 0 ? ' ⇒ **一个都没渲染**（R8 的池子交集为空就是这个形态）' : '')
  })

  await browser.close()
  server.close()
  return { rows, fatal: null }
}

async function main() {
  const { rows, fatal } = await runSmoke()
  if (fatal) {
    console.log('UNVERIFIED :: ' + fatal)
    console.log('[smoke:dist] GATE-UNVERIFIED :: 环境不可用｜rc=2')
    return 2
  }
  for (const r of rows) console.log((r.pass ? 'PASS' : 'FAIL').padEnd(6) + ' ' + r.id + ' :: ' + r.detail)
  const bad = rows.some((r) => !r.pass)
  console.log('[smoke:dist] GATE-' + (bad ? 'FAIL' : 'PASS') + ' :: 检查 ' + rows.length + '/' + rows.length + '｜rc=' + (bad ? 1 : 0))
  return bad ? 1 : 0
}

const invoked = process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('smoke-dist.mjs')
if (invoked) main().then((rc) => process.exit(rc))
