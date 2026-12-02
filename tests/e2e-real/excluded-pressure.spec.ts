import { test, expect, type Page } from '@playwright/test'
import { call, bucketOf, loginVia } from './lib'

const BUCKET = bucketOf('excluded_pressure')
const KEY = 'local-real-stub-key'

/**
 * 真后端验收台：**压棘轮**（第 95 轮续）。
 *
 * 上一轮登记了 9 条 excluded，其中三条的理由在重读源码后**站不住**：
 *   - `deleteOrder`：说是「共享路径」，实际有自己的回补分支（进行中才回补）；
 *   - `addPublicReview`：说是「verify:backend 已逐字段验」，但免鉴权写入面 + rating 钳制是 HTTP 层独有的形状；
 *   - `stalePendingReport`：说是「只读无副作用」，但「只盘不砍」这个承诺本身就该被钉住。
 *
 * 这三条补上后，排除上限可以从 9 降到 6。
 */

let cached = ''
async function ensureLogin(page: Page): Promise<string> {
  if (cached) return cached
  // 走 API 直调（能带 CF-Connecting-IP）而不是 UI 表单（导航请求带不上）——
  // 理由见 lib.ts 的 loginVia 注释：表单登录会让所有 spec 挤进同一个限流桶。
  cached = await loginVia(page, BUCKET, KEY)
  return cached
}

test.describe('删除路径的分支差异（不是共享路径）', () => {
  /**
   * 压棘轮时查出来的**新发现**，改了上一轮的判断：
   * 上一轮把 deleteOrder 登记成 excluded，理由是「与 deleteProduct/updateOrderStatus(cancelled) 共享同一条删除与回补路径」。
   * 读源码后发现不成立 —— deleteOrder 有自己的条件分支：
   *   if (cur && !['cancelled', 'completed'].includes(cur.status)) { releaseStock(...) }
   * 即：删进行中的单要回补库存，删 cancelled/completed 的单**不回补**（注释理由：防删除历史单凭空加库存）。
   * 这段条件写反，库存就会凭空变多或变少，而任何 updateOrderStatus 路径都覆盖不到它（那条路径根本不删单）。
   */
  test('删进行中的单 ⇒ 回补库存；删 cancelled 的单 ⇒ 不回补', async ({ page }) => {
    const token = await ensureLogin(page)
    await call(page, '/web', { action: 'updateProduct', adminKey: token, payload: { productId: 'p005', stock: 20 } }, BUCKET)
    const readStock = async () => {
      const r = await call(page, '/web', { action: 'getProducts', adminKey: token, payload: {} }, BUCKET)
      return Number((r.data || []).find((p) => p._id === 'p005')?.stock)
    };
    expect(await readStock()).toBe(20)
    const mk = async (room) => {
      const r = await call(page, '/pub', {
        action: 'createOrder',
        payload: { roomNumber: room, items: [{ productId: 'p005', quantity: 2 }], wechat: 'tester' },
      }, BUCKET)
      expect(r.code, '下单失败：' + (r.errorCode || r.message)).toBe(0)
      return r.data.id
    };
    const orderA = await mk('R-DEL-A')
    const orderB = await mk('R-DEL-B')
    expect(await readStock(), '两单各占 2 件 ⇒ 20 - 4 = 16').toBe(16)
    const delA = await call(page, '/web', { action: 'deleteOrder', adminKey: token, payload: { orderId: orderA } }, BUCKET)
    expect(delA.code, '删单失败：' + (delA.errorCode || delA.message)).toBe(0)
    expect(await readStock(), '删进行中的单没回补库存').toBe(18)
    const cancelB = await call(page, '/web', { action: 'updateOrderStatus', adminKey: token, payload: { orderId: orderB, status: 'cancelled' } }, BUCKET)
    expect(cancelB.code, '取消失败：' + (cancelB.errorCode || cancelB.message)).toBe(0)
    expect(await readStock(), '取消没回补').toBe(20)
    const delB = await call(page, '/web', { action: 'deleteOrder', adminKey: token, payload: { orderId: orderB } }, BUCKET)
    expect(delB.code).toBe(0)
    expect(await readStock(), '删已取消的单又回补了一次 ⇒ 库存凭空变多（正是源码注释要防的那件事）').toBe(20)
  })
})
test.describe('评价写入面（上一轮误判为可排除）', () => {
  /**
   * 上一轮把 addReview/addPublicReview 登记成 excluded，理由是「verify:backend 有逐字段白名单断言，
   * 比 HTTP 层多验 6 个拒绝分支」。压棘轮时重读源码，发现 HTTP 层有两个形状 verify:backend 覆盖不到：
   *   ① /pub addPublicReview 是**免鉴权**写入面 —— 它能不能被匿名刷，只有过一遍真 HTTP 才看得见；
   *   ② rating 越界时服务端**钳制**（Math.max(1, Math.min(5, ...))) 而不是报错 —— 这是业务语义，
   *      不是校验分支，白名单断言不会钉它。
   */
  test('/pub addPublicReview 免鉴权可写，且 rating 越界被钳到 1..5', async ({ page }) => {
    await ensureLogin(page)
    const r = await call(page, '/pub', {
      action: 'addPublicReview',
      payload: { productOrder: 9100, rating: 99, text: '夹具评价：越界评分', user: 'fixture' },
    }, BUCKET)
    expect(r.code, '免鉴权写入失败：' + (r.errorCode || r.message)).toBe(0)
    expect(Number(r.data.rating), 'rating=99 没被钳制 ⇒ 前端星条会画出第 99 颗星').toBe(5)
    const low = await call(page, '/pub', {
      action: 'addPublicReview',
      payload: { productOrder: 9101, rating: -3, text: '夹具评价：负评分', user: 'fixture' },
    }, BUCKET)
    expect(low.code).toBe(0)
    expect(Number(low.data.rating), 'rating=-3 没被钳到 1').toBe(1)
  })
})

test.describe('超时未付盘点（只读但要做分档判断）', () => {
  /**
   * 这条用例自己踩过一次**零分母假绿**，记下来免得复发：
   * 第一版用 minutes=1 扫"刚建的"夹具单 ⇒ 永远命中 0 单 ⇒ 变异把 stalePendingReport
   * 改成"顺手取消"后用例**照样绿**。根因不是断言松，是它压根没扫到任何对象。
   * 修法是把夹具单的 createdAt 回拨 3 小时（见 local-real-backend.mjs 的 orders 夹具注释），
   * 并加一条"必须真扫到单"的前置断言 —— 零分母下的通过不算通过。
   */
  test('stalePendingReport 只盘不砍：调用后订单与库存都不许变', async ({ page }) => {
    const token = await ensureLogin(page)
    const before = await call(page, '/web', { action: 'getOrders', adminKey: token, payload: {} }, BUCKET)
    const n0 = (before.data || []).length
    const sb = await call(page, '/web', { action: 'getProducts', adminKey: token, payload: {} }, BUCKET)
    const s0 = Number((sb.data || []).find((p) => p._id === 'p005')?.stock)
    const r = await call(page, '/web', { action: 'stalePendingReport', adminKey: token, payload: { minutes: 1 } }, BUCKET)
    expect(r.code).toBe(0)
    // 前置：必须真扫到对象。空集上再漂亮的断言也是在验空气。
    // 依赖的是 fixture_order_stale（专属单）—— 不是 fixture_order_1，
    // 因为 action-coverage.spec.ts 会把后者推到 completed，两个 spec 抢一单会随执行顺序红。
    expect(r.data.orders.some((o) => o.id === 'fixture_order_stale'), '专属 pending 老单没被扫到').toBe(true)
    expect(r.data.count, 'minutes=1 没扫到任何单 ⇒ 后面所有断言都在空集上，不算通过').toBeGreaterThan(0)
    expect(r.data).toHaveProperty('thresholdMinutes')
    expect(r.data).toHaveProperty('count')
    expect(Array.isArray(r.data.orders)).toBe(true)
    expect(Array.isArray(r.data.stockReserved), '缺 stockReserved ⇒ 管理端算不出这些单压了多少库存').toBe(true)
    const after = await call(page, '/web', { action: 'getOrders', adminKey: token, payload: {} }, BUCKET)
    expect((after.data || []).length, 'stalePendingReport 竟然改了单数').toBe(n0)
    // ⚠️ 只核对"单数"是不够的 —— 第一版就是这么写的，变异实测**照样绿**：
    // 因为"顺手取消"改的是 status，单数一件没变。
    // 必须核**状态序列**：任何一张单的状态被它改了，都说明"只盘不砍"破了。
    const beforeStatus = (before.data || []).map((o) => o._id + ':' + o.status).sort().join(',')
    const afterStatus = (after.data || []).map((o) => o._id + ':' + o.status).sort().join(',')
    expect(afterStatus, 'stalePendingReport 改了订单状态 ⇒ 只盘不砍的承诺破了（单数不变是假象）').toBe(beforeStatus)
    const sa = await call(page, '/web', { action: 'getProducts', adminKey: token, payload: {} }, BUCKET)
    expect(Number((sa.data || []).find((p) => p._id === 'p005')?.stock), 'stalePendingReport 动了库存').toBe(s0)
  })
})

test.describe('运维命令的幂等性（上一轮误判为不是顾客路径）', () => {
  /**
   * seedReviews 上一轮被登记成 excluded，理由是「运维命令，不是顾客/商家路径」。
   * 但它的**幂等性**恰恰值得钉：
   *   if (count && count.c > 0) return { added: 0, skipped: true }
   * 一旦这个守卫失效，重复跑就会把同一批种子灌多遍 —— 而它是部署后人工步骤，
   * 最容易被「再跑一次保险」地重跑。夹具里已有 2 条 review，正好能验这个分支。
   */
  test('评价表非空时 seedReviews 必须 skipped 且不新增', async ({ page }) => {
    const token = await ensureLogin(page)
    const before = await call(page, '/web', { action: 'getAllReviews', adminKey: token, payload: {} }, BUCKET)
    expect(before.code).toBe(0)
    const n0 = (before.data || []).length
    // 前置：必须非空，否则测的是「空表灌种子」那条路（另一个分支，且会破坏后续用例的数据面）
    expect(n0, '评价表为空 ⇒ 本用例测不到「非空守卫」这条分支').toBeGreaterThan(0)

    const r = await call(page, '/web', { action: 'seedReviews', adminKey: token, payload: {} }, BUCKET)
    expect(r.code, 'seedReviews 失败：' + (r.errorCode || r.message)).toBe(0)
    expect(r.data.skipped, '表已非空却没 skipped ⇒ 重跑会把种子灌多遍').toBe(true)
    expect(r.data.added, 'skipped 时 added 必须为 0').toBe(0)

    const after = await call(page, '/web', { action: 'getAllReviews', adminKey: token, payload: {} }, BUCKET)
    expect((after.data || []).length, '评价条数变了 ⇒ 幂等守卫失效').toBe(n0)
  })
})
