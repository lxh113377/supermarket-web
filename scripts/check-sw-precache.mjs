#!/usr/bin/env node
/**
 * Service Worker 预缓存清单对账（R2）。
 *
 * 背景：public/sw.js 声明「App Shell 预缓存（离线首屏可用）」，但 PRECACHE_URLS
 * 原本只有壳 3 项（./、favicon、manifest），首屏 JS/CSS 不在其中 —— 离线首屏
 * 只有 HTML 壳、没有脚本，等于空白页。声明与实现不符。
 *
 * 修法：vite.config.js 的 sw-version-inject 插件在 closeBundle 从 dist/index.html
 * 抽首屏资源（入口 script + modulepreload + stylesheet）注入 PRECACHE_URLS。
 * 本闸对账：dist/sw.js 的清单必须覆盖 index.html 的首屏资源，且含壳 './'。
 *
 * 退出码：0=PASS / 1=FAIL / 2=取数面不可读。
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dist = join(root, 'dist')
const swPath = join(dist, 'sw.js')
const htmlPath = join(dist, 'index.html')

if (!existsSync(swPath) || !existsSync(htmlPath)) {
  console.log('[sw-precache] UNVERIFIED：dist/sw.js 或 dist/index.html 不存在 ⇒ 先跑 npx vite build')
  process.exit(2)
}

const sw = readFileSync(swPath, 'utf8')
const m = /const PRECACHE_URLS = (\[[^\]]*\])/.exec(sw)
if (!m) {
  console.log('FAIL  dist/sw.js 里没有 PRECACHE_URLS 声明')
  process.exit(1)
}
const precache = [...m[1].matchAll(/'([^']*)'|"([^"]*)"/g)].map((x) => x[1] ?? x[2])

const html = readFileSync(htmlPath, 'utf8')
const refs = new Set()
for (const r of html.matchAll(/<script[^>]+src="([^"]+)"/g)) refs.add(r[1])
for (const r of html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="([^"]+)"/g)) refs.add(r[1])
for (const r of html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)) refs.add(r[1])

const set = new Set(precache)
const missing = [...refs].filter((u) => !set.has(u))

let fail = 0
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!ok) fail++
}

check(set.has('./'), `PRECACHE_URLS 含 './'（离线首屏壳）`)
check(missing.length === 0, `首屏 ${refs.size} 个资源全部在预缓存清单内${missing.length ? '（缺：' + missing.join(', ') + '）' : ''}`)
check(precache.length >= refs.size + 3, `预缓存清单 ${precache.length} 项 ≥ 首屏 ${refs.size} + 壳 3`)

console.log(`\n==== 结果: ${3 - fail} 通过 / ${fail} 失败 ====`)
if (fail) {
  console.log('SW 预缓存清单与首屏资源不一致 —— 检查 vite.config.js 的 sw-version-inject 注入')
  process.exit(1)
}
console.log('全部通过 ✅')
