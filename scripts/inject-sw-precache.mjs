#!/usr/bin/env node
/**
 * SW 首屏资源预缓存清单注入（R2，postbuild 阶段）。
 *
 * 为什么放 postbuild 而不是 vite 的 closeBundle：closeBundle 触发时 dist/index.html
 * 还不是最终态（inline-critical-css / split-critical-css 之后才补齐 modulepreload），
 * 在那时抽取会漏掉路由/页面 chunk。postbuild 跑在两者之后，读到的 index.html 是终态。
 *
 * 从 dist/index.html 抽首屏资源（入口 script + modulepreload + stylesheet），
 * 注入 dist/sw.js 的 PRECACHE_URLS，让 SW 安装时就把这些 JS/CSS 缓存下来。
 * 声明（public/sw.js「App Shell 预缓存（离线首屏可用）」）与实现必须一致，
 * 由 scripts/check-sw-precache.mjs 对账。
 *
 * 退出码：0=已注入 / 2=取数面不可读（未观测，不阻断构建）。
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(root, 'dist')
const swPath = join(dist, 'sw.js')
const htmlPath = join(dist, 'index.html')

if (!existsSync(swPath) || !existsSync(htmlPath)) {
  console.log('[sw-precache] 跳过：dist/sw.js 或 dist/index.html 不存在（未观测，不阻断）')
  process.exit(2)
}

const html = readFileSync(htmlPath, 'utf8')
const refs = new Set()
// 整标签匹配后再取属性，不依赖 rel/href 的书写顺序
for (const m of html.matchAll(/<script\b[^>]*>/g)) {
  const src = /src\s*=\s*["']([^"']+)["']/.exec(m[0])
  if (src) refs.add(src[1])
}
for (const m of html.matchAll(/<link\b[^>]*>/g)) {
  const tag = m[0]
  const rel = /rel\s*=\s*["']([^"']+)["']/.exec(tag)?.[1] || ''
  if (rel === 'modulepreload' || rel === 'stylesheet') {
    const href = /href\s*=\s*["']([^"']+)["']/.exec(tag)?.[1]
    if (href) refs.add(href)
  }
}

const precache = ['./', './favicon.svg', './manifest.json', ...[...refs].sort()]
let sw = readFileSync(swPath, 'utf8')
sw = sw.replace(/const PRECACHE_URLS = \[[^\]]*\]/, `const PRECACHE_URLS = ${JSON.stringify(precache)}`)
writeFileSync(swPath, sw, 'utf8')
console.log(`[sw-precache] PRECACHE_URLS → ${precache.length} 项（首屏资源 ${refs.size}）`)
