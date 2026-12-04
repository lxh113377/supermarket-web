// 首页「今日货架」取数规则的守卫（第 96 轮 R14）。
//
// 这个面坏起来很隐蔽：旧实现 sort(order).slice(0,8) 语法完全正确、构建不报错、
// 单测也不会有异议 —— 但它取到的是 order 1–8，**全是饮料**，而且那八张图
// 合计 132.1KB 不受任何约束。判据要能看见这两件事。
import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SHELF_ORDERS } from '../src/data/shelf-orders'
import { pickShelf, MAX_SHELF_BYTES, SHELF_SIZE } from '../src/utils/shelf-selection'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

function midKb(order) {
  const p = join(ROOT, 'public', 'images', 'mid', order + '.webp')
  return existsSync(p) ? statSync(p).size / 1024 : null
}

/** 从 seed 里读在售商品（与生成器同口径：一行内同时有 subcategories/price/order） */
function onSaleItems() {
  const seed = readFileSync(join(ROOT, 'src', 'data', 'products-seed.ts'), 'utf8')
  const out = []
  for (const line of seed.split('\n')) {
    if (!/subcategories:\s*\[/.test(line) || !/price:/.test(line) || !/order:\s*\d/.test(line)) continue
    if (/enabled:\s*false/.test(line)) continue
    const ord = /order:\s*(\d+)/.exec(line)
    const nm = /name:\s*'([^']+)'/.exec(line)
    const subs = /subcategories:\s*\[([^\]]*)\]/.exec(line)
    if (!ord || !nm || !subs) continue
    const kb = midKb(Number(ord[1]))
    out.push({
      order: Number(ord[1]),
      name: nm[1],
      subs: subs[1].replace(/["'\s]/g, '').split(',').filter(Boolean),
      kb: kb === null ? 0 : kb,
    });
  }
  return out;
}

describe('今日货架：跨子类 + 控体积', () => {
  it('S1 取数面：清单非空且件数等于 SHELF_SIZE', () => {
    expect(SHELF_ORDERS.length).toBe(SHELF_SIZE)
    expect(new Set(SHELF_ORDERS).size, '清单里有重复件').toBe(SHELF_ORDERS.length)
  })

  it('S2 清单里的每件都在售、有 mid 图、且不超阈值', () => {
    const items = new Map(onSaleItems().map((p) => [p.order, p]))
    const bad = []
    for (const o of SHELF_ORDERS) {
      const p = items.get(o)
      if (!p) bad.push(o + ' 不在在售面');
      else if (!p.kb) bad.push(o + ' 无 mid 图');
      else if (p.kb > MAX_SHELF_BYTES / 1024) bad.push(o + '=' + p.kb.toFixed(1) + 'KB 超阈值');
    }
    expect(bad, '货架清单有问题件：' + bad.join(', ')).toEqual([])
  })

  it('S3 多样性：一屏不许全是同一子类（旧实现 order 1-8 全是饮料，正是这条要拦的）', () => {
    const items = new Map(onSaleItems().map((p) => [p.order, p]))
    const subs = SHELF_ORDERS.map((o) => items.get(o)?.subs[0]).filter(Boolean)
    expect(new Set(subs).size, '八个位置只覆盖 ' + new Set(subs).size + ' 个子类 ⇒ 内容单一').toBeGreaterThanOrEqual(4)
  })

  it('S4 体积：八件合计明显低于「按 order 取头八件」的老做法', () => {
    const items = onSaleItems().filter((p) => p.kb > 0)
    const oldWay = [...items].sort((a, b) => a.order - b.order).slice(0, SHELF_SIZE)
    const oldKb = oldWay.reduce((a, p) => a + p.kb, 0)
    const newKb = SHELF_ORDERS.map((o) => midKb(o) || 0).reduce((a, b) => a + b, 0)
    expect(newKb, '新规则没有比老做法更省 ⇒ 这轮改动没起到作用').toBeLessThan(oldKb)
    // 记下实测值，方便下轮看是否退化（13.2% 是留的余量）
    expect(newKb / oldKb, '节省幅度低于预期（实测 90.9/132.1=68.8%）').toBeLessThan(0.8)
  })

  it('S5 一致性：盘上的清单 ⟺ 纯函数对同一批数据算出来的结果（两份不许各自漂）', () => {
    const items = onSaleItems().filter((p) => p.kb > 0)
    const expected = pickShelf(items).map((p) => p.order)
    expect(SHELF_ORDERS, '生成器产出的清单与 pickShelf 不一致 ⇒ 两侧规则漂了').toEqual(expected)
  })

  it('S6 纯函数本身：空池给空、池子变小按实际给、不放超阈值件', () => {
    expect(pickShelf([])).toEqual([])
    const tiny = [{ order: 1, name: 'A', subs: ['x'], kb: 10 }]
    expect(pickShelf(tiny)).toHaveLength(1)
    const heavy = [{ order: 2, name: 'B', subs: ['y'], kb: MAX_SHELF_BYTES / 1024 + 1 }]
    expect(pickShelf(heavy), '超阈值件被放进货架了').toEqual([])
  })
})
