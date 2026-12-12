#!/usr/bin/env node
// 产物新鲜度守卫（第 96 轮 R27 立）。
//
// 一手动因（R26 真实踩到，浪费约 20 分钟）：
//   我改了 src/index.css 的 .chip-44 外扩量，跑 npm run build，
//   输出末行是 "Finished in 50ms on 496 files with 108 rules" —— 那是 **prebuild 的 lint**，
//   不是 build 的成功信息。实际上 vite build 已经失败（JSX 注释位置导致括号失配），
//   dist 停留在旧时间戳，我的探针连读两次旧产物，误判成「CSS 没生效」。
//
// 已核实的两件事（实测，不是猜）：
//   · npm run build 的退出码是 1（正确），所以问题不在退出码；
//   · 失败时 dist/index.html 的时间戳**不变**（before === after 实测）。
//
// 所以真正的风险是：**任何「改完源码 → 看产物」的动作，都可能对着旧产物下结论**。
// 仓里 _r*-perf/ 的探针有 80 处读 dist，全部暴露在这个风险下。
//
// 用法：
//   node scripts/check-dist-fresh.mjs                  # 人读
//   node scripts/check-dist-fresh.mjs --json           # 机器读
//   node scripts/check-dist-fresh.mjs --allow-stale    # 显式接受旧产物（打印警告）
import { existsSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** 递归找最新 mtime。跳过 node_modules / dist / .git，以及 _ 开头的探针目录 */
export function newestMtime(dir, skip = new Set(['node_modules', 'dist', '.git'])) {
  let best = 0
  let bestPath = ''
  const walk = (d) => {
    let entries
    try { entries = readdirSync(d, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      if (skip.has(e.name)) continue
      // _r*-perf / _incoming 之类是探针与暂存，不是产物来源
      if (/^_/.test(e.name)) continue
      const p = join(d, e.name)
      if (e.isDirectory()) { walk(p); continue }
      let st
      try { st = statSync(p) } catch { continue }
      if (st.mtimeMs > best) { best = st.mtimeMs; bestPath = p }
    }
  }
  walk(dir)
  return { mtime: best, path: bestPath }
}

export function distMtime(distDir) {
  const idx = join(distDir, 'index.html')
  if (!existsSync(idx)) return null
  return statSync(idx).mtimeMs
}

/** 判定：dist 是否落后于源码 */
/**
 * 只把**真会影响产物**的目录算进「源码面」。
 *
 * 为什么不能整个仓：scripts/ docs/ tests/ 的改动不会进 bundle，
 * 把它们算进来会让本判据在「改了文档还没重新 build」时误报 —— 而那种误报会
 * 训练人忽略它（同族教训：R24 的假红比假绿更贵）。
 *
 * 实测口径：vite build 的输入面 = src/ + public/ + 仓根配置文件。
 */
export const SOURCE_DIRS = ['src', 'public']
export const SOURCE_FILES = ['index.html', 'vite.config.js', 'vite.config.ts', 'tailwind.config.js', 'package.json']

export function judge(distDir, srcDir) {
  const d = distMtime(distDir)
  if (d === null) return { stale: true, missing: true, distMtime: null, srcMtime: 0, behindMs: 0, srcPath: '' }
  // 取所有真输入面的最新 mtime
  let s = { mtime: 0, path: '' }
  for (const dir of SOURCE_DIRS) {
    const sub = join(srcDir, dir)
    if (!existsSync(sub)) continue
    const r = newestMtime(sub)
    if (r.mtime > s.mtime) s = r
  }
  for (const f of SOURCE_FILES) {
    const fp = join(srcDir, f)
    if (!existsSync(fp)) continue
    const m = statSync(fp).mtimeMs
    if (m > s.mtime) s = { mtime: m, path: fp }
  }
  const behindMs = s.mtime - d
  // 1 秒容差：构建与写盘的时钟粒度
  return { stale: behindMs > 1000, missing: false, distMtime: d, srcMtime: s.mtime, behindMs, srcPath: relative(ROOT, s.path) }
}

function fmt(ms) {
  if (ms < 60000) return Math.round(ms / 1000) + ' 秒'
  if (ms < 3600000) return Math.round(ms / 60000) + ' 分钟'
  return Math.round(ms / 3600000 * 10) / 10 + ' 小时'
}

function main() {
  const argv = process.argv.slice(2)
  const json = argv.includes('--json')
  const allowStale = argv.includes('--allow-stale')
  const distDir = join(ROOT, 'dist')
  if (!existsSync(distDir)) {
    // 没有产物不是缺陷，是「还没构建」：明确说出来，别让它伪装成通过。
    // --json 是机器读模式：始终给 ok/stale 语义（no-dist ⇒ stale=true），rc 走 0/1，
    // 不退 2 —— 否则 CI 检出（无 dist）下 --json 探针的 rc 语义与本地（有 dist）不一致，
    // 测试在本地绿、CI 红（R27-f/R27-g 实测）。--allow-stale 是显式接受，无论有无产物都放行。
    if (json) {
      console.log(JSON.stringify({ ok: false, stale: true, missing: true, reason: 'no-dist' }))
      process.exit(allowStale ? 0 : 1)
    }
    if (allowStale) {
      console.warn('[dist-fresh] dist/ 不存在 —— 本次显式 --allow-stale，继续，但结论只对无产物成立')
      process.exit(0)
    }
    console.error('[dist-fresh] 环境不满足：dist/ 不存在 ⇒ 任何读产物的探针都无从谈起（先 npm run build）')
    process.exit(2)
  }
  const r = judge(distDir, ROOT)
  if (json) {
    console.log(JSON.stringify({ ok: !r.stale, ...r }, null, 2))
    process.exit(r.stale && !allowStale ? 1 : 0)
  }
  if (r.stale) {
    const msg = '[dist-fresh] dist/index.html 比源码旧 ' + fmt(r.behindMs) +
      '（最新的源文件：' + r.srcPath + '）'
    if (allowStale) {
      console.warn(msg + ' —— 本次显式 --allow-stale，继续，但结论只对旧产物成立')
      process.exit(0)
    }
    console.error(msg)
    console.error('[dist-fresh] ⇒ 现在读 dist 得出的任何结论都可能是对着旧产物。先 npm run build。')
    console.error('[dist-fresh]    注意：npm run build 的 prebuild 是 lint，末行 "Finished in ... on N files" 是 lint 的输出，')
    console.error('[dist-fresh]    不代表 vite build 成功。看退出码，不看末行。')
    process.exit(1)
  }
  console.log('[dist-fresh] PASS：dist/index.html 比最新源文件新 ' + fmt(-r.behindMs))
}

if (process.argv[1] && process.argv[1].endsWith('check-dist-fresh.mjs')) main()
