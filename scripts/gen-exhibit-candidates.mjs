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

function main() {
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
  console.log('[exhibit-candidates] 已写｜零食池 ' + orders.length + '｜候选 ' + kept.length +
    '（剔除 ' + dropped.length + ' 张：' + dropped.map((d) => d.order + '=' + Math.round(d.bytes / 1024) + 'KB').join(' ') + '）')
  return 0
}

process.exit(main());
