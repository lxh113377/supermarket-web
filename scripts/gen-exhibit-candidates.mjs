#!/usr/bin/env node
/**
 * 生成「首屏展台候选清单」（第 96 轮 R8）。
 *
 * 一手动因：展台「今日三件」是随机抽的（设计如此，有专门的随机性活体腿守着），
 * 但池子里 mid/ 图体积从 12.0KB 到 66.3KB 差 5.5 倍 —— 同样一张首页，
 * 抽到大图的开屏比抽到小图的多下 54KB。6000 次模拟：
 * P10 18.1 / P50 30.6 / P90 51.6KB，P90 比 P50 多 69%。
 *
 * 这不只是性能读数噪声（前几轮我每次量首屏都得到不同的数，根因就是它），
 * 也是真实的体验不一致。
 *
 * 解法：不改随机体验，只收窄随机范围 —— 从「体积 <= 阈值的子池」里随机抽。
 * 阈值 30KB：保留 12/26 候选，最大从 66.3KB 降到 28.2KB，三件组合仍 1320 种。
 *
 * 为什么构建期生成：浏览器拿不到图片字节数（除非多发请求或拉 manifest），
 * 清单随 seed 打包，零额外请求。
 *
 * 用法：node scripts/gen-exhibit-candidates.mjs [--check]
 */
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const OUT = path.join(root, 'src', 'data', 'exhibit-candidates.ts')
const SHELF_OUT = path.join(root, 'src', 'data', 'shelf-orders.ts')

/** 候选阈值：mid/ 图超过这个字节数就不进首屏展台池 */
export const MAX_EXHIBIT_BYTES = 30 * 1024

/**
 * 展台池 = seed 里 subcategories 含 snacks 的在售商品。
 *
 * ⚠️ 这里踩过一个真坑（第一版）：我用
 *   /order:\s*(\d+)[\s\S]{0,400}?subcategories:\s*\[([^\]]*)\]/
 * 做**跨行**匹配，结果把「矿泉水 order:30」（water）和**下一行**零食的
 * subcategories 配成了一对 —— 零食池既混进了矿泉水，又漏掉了真正的零食，
 * 而组件侧按「真 snacks 列表」过滤 ⇒ 两边口径不同，展台一个都渲染不出来。
 *
 * 现在改成**逐行配对**：seed 里每件商品都在一行内写完 name/spec/price/subcategories/order，
 * 只对同一行里同时出现 subcategories 与 order 的行取值，不可能跨商品错配。
 * 解析后立刻用「零食数必须 > 0」守一道，取数面空了就 rc=2 而不是写出空清单。
 */
function snackProducts() {
  const seed = readFileSync(path.join(root, 'src', 'data', 'products-seed.ts'), 'utf8')
  const out = []
  for (const line of seed.split('\n')) {
    if (!/subcategories:\s*\[/.test(line) || !/order:\s*\d/.test(line)) continue
    const subsRaw = /subcategories:\s*\[([^\]]*)\]/.exec(line)
    const ordRaw = /order:\s*(\d+)/.exec(line)
    if (!subsRaw || !ordRaw) continue
    const subs = subsRaw[1].replace(/["'\s]/g, '').split(',').filter(Boolean)
    if (!subs.includes('snacks')) continue
    out.push({ order: Number(ordRaw[1]) })
  }
  return out
}

/** mid/ 的真实字节数（没有 mid 就退回 sm/，再没有就排除） */
function exhibitBytes(order) {
  for (const dir of ['mid', 'sm']) {
    const p = path.join(root, 'public', 'images', dir, order + '.webp')
    if (existsSync(p)) return statSync(p).size
  }
  return null
}

export function buildCandidates() {
  const snacks = snackProducts()
  const orders = snacks.map((p) => p.order).filter((n) => Number.isFinite(n)).sort((a, b) => a - b)
  const kept = []
  const dropped = []
  for (const o of orders) {
    const b = exhibitBytes(o)
    if (b === null) continue
    if (b <= MAX_EXHIBIT_BYTES) kept.push(o)
    else dropped.push({ order: o, bytes: b })
  }
  return { orders, kept, dropped }
}

function render(kept) {
  const lines = []
  lines.push('// 自动生成，勿手改（scripts/gen-exhibit-candidates.mjs）')
  lines.push('//')
  lines.push('// 首屏展台「今日三件」的候选池：只含 mid/ 体积 <= MAX_EXHIBIT_BYTES 的商品。')
  lines.push('// 为什么要这份清单：池子里图体积差 5.5 倍（12.0-66.3KB），随机抽到哪张')
  lines.push('// 直接决定首屏图成本（P90 比 P50 多 69%）。收窄候选池 = 保留随机体验、砍掉尾部成本。')
  lines.push('// 改阈值后重跑生成器，并复跑 tests/exhibitCandidates.test.ts。')
  lines.push('')
  lines.push('export const EXHIBIT_CANDIDATES: readonly number[] = [')
  for (let i = 0; i < kept.length; i += 12) lines.push('  ' + kept.slice(i, i + 12).join(', ') + ',')
  lines.push(']')
  lines.push('')
  return lines.join('\n')
}

async function main() {
  const check = process.argv.includes('--check')
  // 输入面自检（第 96 轮 R9，被「缺输入面探针」抓到）：
  // 本件用**脚本位置推导的绝对路径**读 seed 与图片，所以从任何目录跑都能"成功" ——
  // 但那么一来，在只有 scripts/ 的空目录里它也会 rc=0 并写出清单，
  // 于是一个「拿不到输入面却返回通过」的判据诞生了（正是探针要拦的形态）。
  // 明写：必须在仓库根跑。这不是形式主义 —— 生成器写的是 src/data/ 下的受版本控制文件，
  // 认错根目录就会写到别处去。
  if (!existsSync(path.join(root, 'src', 'data', 'products-seed.ts')) || !existsSync(path.join(root, 'public', 'images'))) {
    console.error('[exhibit-candidates] 缺输入面：找不到 src/data/products-seed.ts 或 public/images（cwd=' + process.cwd() + '，repoRoot=' + root + '）')
    console.error('  ⇒ 请在仓库根目录运行：node scripts/gen-exhibit-candidates.mjs')
    return 2
  }
  const { orders, kept, dropped } = buildCandidates()
  if (orders.length === 0) {
    console.error('[exhibit-candidates] 取数面为空（seed 里没有 snacks 商品）=> 未观测，不写清单')
    return 2
  }
  if (kept.length < 3) {
    console.error('[exhibit-candidates] 候选只有 ' + kept.length + ' 个（< 3）=> 展台凑不出三件')
    return 2
  }
  const next = render(kept)
  const prev = existsSync(OUT) ? readFileSync(OUT, 'utf8') : ''
  if (check) {
    if (prev !== next) {
      console.error('[exhibit-candidates] 清单与现状不一致 => 跑 node scripts/gen-exhibit-candidates.mjs 重生')
      return 1
    }
    console.log('[exhibit-candidates] OK 清单与现状一致｜候选 ' + kept.length + '/' + orders.length +
      '（剔除 ' + dropped.length + ' 张超 ' + Math.round(MAX_EXHIBIT_BYTES / 1024) + 'KB）')
    return 0
  }
  writeFileSync(OUT, next, 'utf8')
  const { picked, total } = await buildShelf()
  if (picked.length < 1) {
    console.error('[exhibit-candidates] 货架一件都选不出来 => 未观测')
    return 2
  }
  writeFileSync(SHELF_OUT, renderShelf(picked), 'utf8')
  console.log('[shelf] 已写 ' + picked.length + ' 件（在售 ' + total + ' 件中取，合计 ' +
    picked.reduce((a, p) => a + p.kb, 0).toFixed(1) + 'KB，子类 ' + new Set(picked.map((p) => p.subs[0])).size + ' 种）')
  console.log('[exhibit-candidates] 已写｜零食池 ' + orders.length + '｜候选 ' + kept.length +
    '（剔除 ' + dropped.length + ' 张：' + dropped.map((d) => d.order + '=' + Math.round(d.bytes / 1024) + 'KB').join(' ') + '）')
  return 0
}

/**
 * 同时生成「今日货架」的取数清单（第 96 轮 R14）。
 *
 * 与展台候选池同一个理由：浏览器读不到图体积，所以构建期算好。
 * 规则见 src/utils/shelf-selection.ts（跨子类轮询 + 每类取最轻）。
 */
function renderShelf(picked) {
  const lines = []
  lines.push('// 自动生成，勿手改（scripts/gen-exhibit-candidates.mjs）')
  lines.push('//')
  lines.push('// 首页「今日货架」八件：跨子类轮询 + 每类取最轻。')
  lines.push('// 旧实现按 order 升序取头八件 —— order 1-8 全是饮料（内容单一），')
  lines.push('// 且 mid 图合计 132.1KB 不受任何约束。新规则实测 90.9KB / 8 个子类。')
  lines.push('// 规则实现与判据见 src/utils/shelf-selection.ts、tests/shelfSelection.test.js。')
  lines.push('')
  lines.push('export const SHELF_ORDERS: readonly number[] = [')
  const nums = picked.map((p) => p.order)
  for (let i = 0; i < nums.length; i += 12) lines.push('  ' + nums.slice(i, i + 12).join(', ') + ',')
  lines.push(']')
  lines.push('')
  return lines.join('\n')
}

/** 货架取数：在售面 + 有 mid 图 + 体积不超阈值，然后跨子类轮询 */
async function buildShelf() {
  // 这里**内联**同一套规则，不 import src/utils/shelf-selection.ts ——
  // node 直接跑 .mjs 时解不了 .ts（R8 踩过一次，那块注释还在上面）。
  // 两侧一致性由 tests/shelfSelection.test.js 的「生成器 ⇄ 纯函数」逐件对账守住：
  // 那个测试把生成器的输出与纯函数的输出比一遍，不等就红。
  // 常量从纯函数模块抄过来会变成第二份真相源，所以这里直接写字面量并由判据对账。
  const MAX_SHELF_BYTES = 32 * 1024
  const SHELF_SIZE = 8
  const seed = readFileSync(path.join(root, 'src', 'data', 'products-seed.ts'), 'utf8')
  const items = []
  for (const line of seed.split('\n')) {
    if (!/subcategories:\s*\[/.test(line) || !/price:/.test(line) || !/order:\s*\d/.test(line)) continue
    if (/enabled:\s*false/.test(line)) continue
    const ord = /order:\s*(\d+)/.exec(line)
    const nm = /name:\s*'([^']+)'/.exec(line)
    const subsRaw = /subcategories:\s*\[([^\]]*)\]/.exec(line)
    if (!ord || !nm || !subsRaw) continue
    const subs = subsRaw[1].replace(/["'\s]/g, '').split(',').filter(Boolean)
    const kb = exhibitBytes(Number(ord[1]))
    if (kb === null) continue
    items.push({ order: Number(ord[1]), name: nm[1], subs, kb: kb / 1024 })
  }
  const usable = items.filter((x) => x.kb <= MAX_SHELF_BYTES / 1024)
  const groups = new Map()
  for (const p of [...usable].sort((a, b) => a.kb - b.kb || a.order - b.order)) {
    const key = p.subs[0] || 'other'
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(p)
  }
  const keys = [...groups.keys()]
  const picked = []
  for (let round = 0; picked.length < SHELF_SIZE; round += 1) {
    let tookAny = false
    for (const k of keys) {
      const arr = groups.get(k)
      if (arr[round]) {
        picked.push(arr[round])
        tookAny = true
        if (picked.length >= SHELF_SIZE) break
      }
    }
    if (!tookAny) break
  }
  return { picked, total: items.length }
}

process.exit(await main());
