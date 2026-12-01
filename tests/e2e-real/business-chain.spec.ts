import { test, expect, type Page } from '@playwright/test'

/**
 * 业务链路的**真后端**验收（第 95 轮续）。
 *
 * 覆盖面说清楚，别当它是万能的：
 *   ✅ 覆盖：请求从**真浏览器上下文**发出（真 origin / 真 fetch / 真 CORS），打到
 *      `functions/lib/backend.js` 本体 + 内存 D1 ⇒ 验的是**服务端业务不变式**。
 *   ❌ 不覆盖：不点 UI 按钮。金额与库存的信任边界在服务端，点按钮验不到它 ——
 *      点按钮验的是"前端把请求拼对了"，而这件事已有 e2e / e2e-stub / 单测三层。
 *
 * 为什么值得单独一层：这三条不变式此前只有 `verify:backend` 的 212 条断言保着，
 * 而那是**直接 import 调函数** —— 没有一条经过 HTTP、经过 JSON 编解码、经过真实
 * body 大小限制。本层补的正是"过一遍真实传输"这一跳。
 */

const KEY = 'local-real-stub-key'

/** 在页面上下文里 POST /web 或 /pub —— 请求真的从浏览器发出（origin/CORS/编码全真）。 */
async function call(page: Page, side: '/web' | '/pub', body: Record<string, unknown>) {
  // 必须先站到站点上再发请求。about:blank 的 origin 是 "null"，此时对 127.0.0.1 发 fetch
  // 会直接抛 "Failed to fetch"（opaque origin 的跨源请求被拦），相对路径则抛
  // "Failed to parse URL"。这不是产品问题，是夹具的时序问题 —— 所以先确保导航。
  if (!page.url().startsWith('http://127.0.0.1:5183')) {
    await page.goto('/#/admin')
  }
  return page.evaluate(async ([side, body]) => {
    const r = await fetch(side as string, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    return r.json()
  }, [side, body] as const)
}

async function login(page: Page): Promise<string> {
  await page.goto('/#/admin')
  const input = page.getByLabel('管理密钥')
  await expect(input).toBeVisible()
  await input.fill(KEY)
  await page.getByRole('button', { name: '进入后台' }).click()
  await expect(page.getByRole('tab', { name: '商品' })).toBeVisible()
  const token = await page.evaluate(() => sessionStorage.getItem('sm_admin_session') || '')
  expect(token.startsWith('v1.')).toBe(true)
  return token
}

/**
 * 取管理令牌：本文件内只真登一次，其余复用。
 *
 * 一手起因（第二版实测）：`login` 有 rate:login 限流（60s / 5 次），而本文件 6 条用例
 * 各登一次 ⇒ 第 4 条起被 `rate_limited` 挡在门外，现象是"后台页签没出现"——
 * 看起来像登录坏了，实际是限流在按设计工作。夹具该做的是别去撞它，不是放宽限流。
 */
let cachedToken = ''
async function ensureLogin(page: Page): Promise<string> {
  if (cachedToken) return cachedToken
  cachedToken = await login(page)
  return cachedToken
}

test.describe('金额不变式（服务端重算，不信客户端）', () => {
  test('客户端传低价无效：服务端按 DB 现价重算', async ({ page }) => {
    const token = await ensureLogin(page)
    // p001 单价 2.66。故意把 price 传成 0.01 且塞个大额 totalAmount：
    // 服务端若信任何一个，订单金额就会变成假的。
    const r = await call(page, '/pub', {
      action: 'createOrder',
      payload: {
        roomNumber: 'R-TEST-1',
        items: [{ productId: 'p001', quantity: 3, price: 0.01, spec: null }],
        totalAmount: 0.03,
        wechat: 'tester',
      },
    })
    expect(r.code).toBe(0)
    // 3 × 2.66 = 7.98 —— 不是 0.03
    expect(r.data.totalAmount).toBeCloseTo(7.98, 2)
    // 服务端存的也是这个数（不是只回显对、落库错）
    // getOrderById 查不到会返回 null（不是抛），所以这里必须断言 data 非空，否则报错信息会指向
    // 一个看起来莫名其妙的 null property 访问，把"订单号传错"洗成"金额不对"。
    const back = await call(page, '/web', { action: 'getOrder', adminKey: token, payload: { orderId: r.data.id } })
    expect(back.data, `服务端自己回的订单号 ${r.data.id} 却 getOrder 查不到`).toBeTruthy()
    expect(back.code).toBe(0)
    expect(back.data.totalAmount).toBeCloseTo(7.98, 2)
  })

  test('低于起送额 ⇒ 拒单，且不落单', async ({ page }) => {
    const token = await ensureLogin(page)
    const before = await call(page, '/web', { action: 'getOrders', adminKey: token, payload: {} })
    const n0 = (before.data || []).length
    // 2.66 < 起送 6.00
    const r = await call(page, '/pub', {
      action: 'createOrder',
      payload: { roomNumber: 'R-TEST-2', items: [{ productId: 'p001', quantity: 1 }], wechat: 'tester' },
    })
    expect(r.code).toBe(-1)
    expect(r.errorCode).toBe('below_min_delivery')
    const after = await call(page, '/web', { action: 'getOrders', adminKey: token, payload: {} })
    expect((after.data || []).length, '被拒的单居然落库了').toBe(n0)
  })

  test('无促销档时折扣必须为 0（不是"安静地打折"）—— 默认面无夹具，此用例守默认态', async ({ page }) => {
    const token = await ensureLogin(page)
    const promos = await call(page, '/web', { action: 'getPromotions', adminKey: token, payload: {} })
    expect(promos.code).toBe(0)
    // 实测（@2026-12-02）：db/seed.sql 的 promotions 表是**空的**（0 行）。
    // 所以这里能判的只有"无档位 ⇒ 折扣恒 0"；"按折前小计判定"那条要有档位才有对象，
    // 而本仓没有 createPromotion 这个 action（只有 getPromotions 只读），
    // 在浏览器层造不出档位 ⇒ 如实写成"对象不可达"，不写成通过。
    // 那条不变式的机器面在 verify:backend 的 L 组（直接构造 DB 行），本层不重复造。
    const r = await call(page, '/pub', {
      action: 'createOrder',
      payload: { roomNumber: 'R-TEST-3', items: [{ productId: 'p004', quantity: 2 }], wechat: 'tester' },
    })
    expect(r.code, `下单失败：${r.errorCode || r.message}`).toBe(0)
    expect(Number(r.data.discountAmount ?? 0), '没有促销档却打了折').toBe(0)
    expect(Number(r.data.totalAmount)).toBeCloseTo(3.66 * 2, 2)
  })
})
test.describe('满减档位（夹具面：--fixture=promotions）', () => {
  /**
   * 这条是该夹具存在的**唯一理由**：验证满减阈值按【折前小计】判定，而不是折后。
   *
   * 构造刻意踩在分歧点上：档位「满 8 减 5」+ 起送 6.00。
   *   4 × 2.66 = 10.64（折前 >= 8 ⇒ 满足满减）
   *   10.64 − 5 = 5.64（折后 < 6.00 ⇒ 若按折后判起送，这单会被拒）
   * 所以：收单 ⇒ 按折前判定；拒单 ⇒ 按折后判定。两种实现只有一种能过。
   */
  test('折前小计达阈值、折后低于起送额 ⇒ 必须收单（按折前判定）', async ({ page }) => {
    const token = await ensureLogin(page)
    const promos = await call(page, '/web', { action: 'getPromotions', adminKey: token, payload: {} })
    expect(promos.code).toBe(0)
    const tier = (promos.data || []).find((p) => p.enabled && p.threshold === 8)
    expect(tier, '本用例依赖 --fixture=promotions 注入的「满 8 减 5」档；没有它这份 spec 就跑错了面').toBeTruthy()

    const r = await call(page, '/pub', {
      action: 'createOrder',
      payload: { roomNumber: 'R-PROMO-1', items: [{ productId: 'p001', quantity: 4 }], wechat: 'tester' },
    })
    // 折前 10.64 >= 8、折后 5.64 < 6 —— 收单即证明按折前判
    expect(r.code, '折前已过起送额却被拒 ⇒ 起送判定用了折后金额（' + (r.errorCode || r.message) + '）').toBe(0)
    expect(Number(r.data.discountAmount), '满减没生效').toBe(5)
    expect(Number(r.data.totalAmount)).toBeCloseTo(10.64 - 5, 2)
  })
})

test.describe('库存不变式（守卫式扣减 + 流水可追溯）', () => {
  test('不限售商品不能直接调库存（stock=-1 没有账面）', async ({ page }) => {
    const token = await ensureLogin(page)
    const r = await call(page, '/web', { action: 'adjustStock', adminKey: token, payload: { productId: 'p001', delta: 5 } })
    expect(r.code).toBe(-1)
    expect(r.errorCode).toBe('stock_untracked')
  })

  test('把商品改成有限库存后：下单占用 → 取消回补 → 流水与当前值对得上', async ({ page }) => {
    const token = await ensureLogin(page)
    // 1) 给它上账：先把 stock 从 -1 改成 10（走商品编辑的 updateProduct）
    const upd = await call(page, '/web', { action: 'updateProduct', adminKey: token, payload: { productId: 'p001', stock: 10 } })
    expect(upd.code, `updateProduct 失败：${upd.errorCode || upd.message}`).toBe(0)

    const readStock = async () => {
      const r = await call(page, '/web', { action: 'getProducts', adminKey: token, payload: {} })
      return (r.data || []).find((p) => p._id === 'p001')?.stock
    };
    expect(await readStock()).toBe(10)

    // 2) 下单 2 件 ⇒ 占用 2
    const order = await call(page, '/pub', {
      action: 'createOrder',
      // 数量必须让小计过起送额（2.66 × 3 = 7.98 ≥ 6.00）；写成 2 件会被 below_min_delivery 挡住，
      // 那不是库存逻辑的问题，是本用例自己没算门槛。
      payload: { roomNumber: 'R-STOCK-1', items: [{ productId: 'p001', quantity: 3 }], wechat: 'tester' },
    })
    expect(order.code, `下单失败：${order.errorCode || order.message}`).toBe(0)
    expect(await readStock(), '下单没扣库存').toBe(7)

    // 3) 取消 ⇒ 回补
    const cancel = await call(page, '/web', { action: 'updateOrderStatus', adminKey: token, payload: { orderId: order.data.id, status: 'cancelled' } })
    expect(cancel.code, `取消失败：${cancel.errorCode || cancel.message}`).toBe(0)
    expect(await readStock(), '取消没回补库存').toBe(10)

    // 4) 流水：占用 -3 与释放 +3 各一条，且 SUM(delta) == 当前值 − 初始值
    const mv = await call(page, '/web', { action: 'getStockMovements', adminKey: token, payload: { productId: 'p001' } })
    expect(mv.code).toBe(0)
    // 分页信封是 { items, total, limit, offset } —— 不是裸数组（第一版按数组写，rows.length 是 undefined，
    // 报出来的是"Matcher error: received value must be a number"，把"读错了字段"演成"流水缺失"）。
    const rows = mv.data?.items || []
    expect(rows.length, '库存流水一条都没有 ⇒ 出入库不可追溯').toBeGreaterThanOrEqual(2)
    const sum = rows.reduce((s, r) => s + Number(r.delta), 0)
    const cur2 = await readStock()
    // 不变式：**流水之和 == 当前值 − 起点**。起点不是 0 而是"把 stock 从 -1 设成 10"那一刻的账面起点，
    // 而 updateProduct 的绝对值入口本身也记一条流水（+10，kind=adjust）——
    // 第三版把这句写成 cur2-10，等于漏算了那条 +10：实测 sum=10、cur2=10，差 10 不是缺陷而是我算错。
    expect(sum, `流水之和 ${sum} 与实际 ${cur2} 对不上`).toBe(cur2);
  })

  test('库存不足时下单被拒，且库存不动（守卫式扣减不留半成品）', async ({ page }) => {
    const token = await ensureLogin(page)
    await call(page, '/web', { action: 'updateProduct', adminKey: token, payload: { productId: 'p002', stock: 1 } })
    const r = await call(page, '/pub', {
      action: 'createOrder',
      payload: { roomNumber: 'R-STOCK-2', items: [{ productId: 'p002', quantity: 3 }], wechat: 'tester' },
    })
    expect(r.code).toBe(-1)
    expect(r.errorCode).toBe('stock_insufficient')
    const prods = await call(page, '/web', { action: 'getProducts', adminKey: token, payload: {} })
    const p2 = (prods.data || []).find((p) => p._id === 'p002');
    expect(p2.stock, '被拒的单扣了库存').toBe(1)
  })
})
