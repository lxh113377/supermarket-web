/**
 * 并发取消同一 pending 单的库存一致性回归（第 8/256 轮）。
 * 缺陷：updateOrderStatus 把 releaseStock 放在乐观锁 UPDATE 之前，抢占失败的请求
 * 已经回补过库存却不回滚 ⇒ 同一单库存回补两次（超卖）+ 多一条 void 流水。
 *
 * 测试用 stateful D1 假实现：对 orders 的首次读加闸，保证两个并发请求都读到 pending，
 * 之后各自走 releaseStock，最后由乐观锁裁决只一个 UPDATE 命中。
 */
import { describe, it, expect } from 'vitest'
import { updateOrderStatus } from '../functions/lib/actions/orders.js'

function makeConcurrentDb({ order, product }) {
  const products = new Map([[product._id, { ...product }]])
  const orderState = { ...order }
  const movements = []
  let reads = 0
  let resolveReads
  const bothRead = new Promise((r) => { resolveReads = r })
  const stats = { productReads: 0, productUpdates: 0, orderUpdates: 0, movementInserts: 0 }

  function bindOf(sql, params) {
    return {
      all: async () => {
        if (/FROM products/i.test(sql)) {
          stats.productReads++
          const ids = new Set(params)
          return { results: [...products.values()].filter((p) => ids.has(p._id)) }
        }
        return { results: [] }
      },
      first: async () => {
        if (/FROM orders/i.test(sql)) {
          // 两个请求都读到 pending 后才放行，复现"双方都过状态校验"的竞态窗口
          reads++
          if (reads >= 2) resolveReads()
          await bothRead
          return { status: orderState.status, items: JSON.stringify(orderState.items) }
        }
        return null
      },
      run: async () => {
        if (/UPDATE products SET stock = CASE/i.test(sql)) {
          stats.productUpdates++
          const qty = Number(params[0]) || 0
          const id = params[2]
          const p = products.get(id)
          if (p && Number(p.stock) >= 0) p.stock = Number(p.stock) + qty
          return { success: true, meta: { changes: 1 } }
        }
        if (/INSERT INTO stock_movements/i.test(sql)) {
          stats.movementInserts++
          // params: productId, delta, kind, refType, refId, actor, note, createdAt
          movements.push({ productId: params[0], delta: params[1], kind: params[2], refId: params[4], actor: params[5] })
          return { success: true, meta: { changes: 1 } }
        }
        if (/UPDATE orders SET status/i.test(sql)) {
          stats.orderUpdates++
          const target = params[0]
          const expected = params[3]
          if (orderState.status === expected) {
            orderState.status = target
            return { success: true, meta: { changes: 1 } }
          }
          return { success: true, meta: { changes: 0 } }
        }
        return { success: true, meta: { changes: 1 } }
      },
    }
  }

  return {
    prepare(sql) { return { bind: (...params) => bindOf(sql, params) } },
    async batch(list) {
      const results = []
      for (const s of list) results.push(await s.run())
      return results
    },
    products, order: orderState, movements, stats,
  }
}

describe('并发取消同一订单的库存一致性（stateful D1 mock）', () => {
  it('两个管理员同时取消，只回补一次库存、只留一条 void 流水；抢占失败方返回 concurrent_update', async () => {
    const items = [{ productId: 'p1', name: '可乐', price: 3, quantity: 2 }]
    const DB = makeConcurrentDb({
      order: { _id: 'o1', status: 'pending', items },
      product: { _id: 'p1', name: '可乐', stock: 5 },
    })

    const [a, b] = await Promise.all([
      updateOrderStatus(DB, { orderId: 'o1', status: 'cancelled' }),
      updateOrderStatus(DB, { orderId: 'o1', status: 'cancelled' }),
    ])

    // 一次成功、一次并发冲突
    expect([a.code, b.code].sort()).toEqual([-1, 0])
    expect([a.errorCode, b.errorCode]).toContain('concurrent_update')
    // 订单最终只迁移一次
    expect(DB.order.status).toBe('cancelled')
    expect(DB.stats.orderUpdates).toBe(2)
    // 核心：库存只回补一次（5 + 2 = 7，不是 9）
    expect(DB.products.get('p1').stock).toBe(7)
    // 核心：只有一次成功迁移留下 void 流水，抢占失败方不留账
    const voidMovements = DB.movements.filter((m) => m.kind === 'void' && m.refId === 'o1')
    expect(voidMovements.length).toBe(1)
    expect(voidMovements[0].delta).toBe(2)
  })
})
