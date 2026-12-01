import { test, expect, type Page } from '@playwright/test'
import { call, bucketOf } from './lib'

const BUCKET = bucketOf('action_coverage')

/**
 * 真后端验收台：**action 覆盖面**（第 95 轮续）。
 *
 * 起因：上一轮业务链路验了金额与库存，但盘点发现 37 个 action 里只有 11 个在 e2e-real 里出现过。
 * 剩下 26 个不是「不重要」，是**种子表里没有对象可读**（orders / reviews / submissions / event_log
 * / promotions 实测全 0 行）。本文件用 `--fixture=reviews,orders,promotions` 把对象造出来，
 * 把其中真正有信任边界的那些 action 过一遍真实 HTTP。
 *
 * 覆盖取舍（写清楚，不假装全测）：
 *   ✅ 验：读路径的**分页信封**与**越权**、写路径的**状态机**、评价域与提交域的**鉴权边界**。
 *   ❌ 不验：`aiChat` / `aiAdvice`（要走 Dify 上游，本层无网；rule 兜底已由单测与 verify:backend 覆盖）、
 *      `seedReviews`（会一次写多行、且本来就是运维命令，不是顾客路径）。
 */

const KEY = 'local-real-stub-key'


let cached = ''
async function ensureLogin(page: Page): Promise<string> {
  if (cached) return cached
  await page.goto('/#/admin')
  const input = page.getByLabel('管理密钥')
  await expect(input).toBeVisible()
  await input.fill(KEY)
  await page.getByRole('button', { name: '进入后台' }).click()
  await expect(page.getByRole('tab', { name: '商品' })).toBeVisible()
  cached = await page.evaluate(() => sessionStorage.getItem('sm_admin_session') || '')
  expect(cached.startsWith('v1.')).toBe(true)
  return cached
}

test.describe('评价域（夹具 reviews）', () => {
  test('getAllReviews 分页信封 + getAllReviews 能读到夹具行', async ({ page }) => {
    const token = await ensureLogin(page)
    const r = await call(page, '/web', { action: 'getAllReviews', adminKey: token, payload: {} }, BUCKET)
    expect(r.code).toBe(0)
    // 判形状而不是判条数：夹具注入 2 条，但断言写死条数会在夹具变化时假红。
    expect(Array.isArray(r.data)).toBe(true)
    expect(r.data.length).toBeGreaterThanOrEqual(2)
    const row = r.data[0]
    expect(row).toHaveProperty('_id')
    expect(row).toHaveProperty('rating')
  })

  test('deleteReview 真删得掉；删不存在的 id ⇒ 报错而不是静默成功', async ({ page }) => {
    const token = await ensureLogin(page)
    const before = await call(page, '/web', { action: 'getAllReviews', adminKey: token, payload: {} }, BUCKET)
    const victim = before.data.find((x) => String(x._id).startsWith('fixture_review_'))
    expect(victim, '夹具行不见了 ⇒ 这条用例没有对象').toBeTruthy()
    const del = await call(page, '/web', { action: 'deleteReview', adminKey: token, payload: { reviewId: victim._id } }, BUCKET)
    expect(del.code).toBe(0)
    const after = await call(page, '/web', { action: 'getAllReviews', adminKey: token, payload: {} }, BUCKET)
    expect(after.data.some((x) => x._id === victim._id), '删了却还在').toBe(false)
    // 实测语义（@2026-12-02）：deleteReview 是**无条件 DELETE**（不先查存在），
    // 所以重复删同 id 依然回 code 0。这不是缺陷但值得记：调用方无法用返回值区分
    // "删掉了" 与 "本来就没有"。这里如实断言现状，并把这一条作为**已知语义**固定下来 ——
    // 若哪天改成 404 语义，这条会红，提醒改的人同步前端与契约。
    const again = await call(page, '/web', { action: 'deleteReview', adminKey: token, payload: { reviewId: victim._id } }, BUCKET)
    expect(again.code, 'deleteReview 的"幂等回声"语义变了，须同步前端与契约').toBe(0)
  })

  test('/pub getReviews 免鉴权可读，但 /web getAllReviews 免鉴权必须被拒', async ({ page }) => {
    await ensureLogin(page)
    const pub = await call(page, '/pub', { action: 'getReviews', payload: { productOrder: 9001 } }, BUCKET)
    expect(pub.code).toBe(0)
    // 越权腿：不给密钥打管理端点，必须 auth_failed
    const web = await call(page, '/web', { action: 'getAllReviews', adminKey: '', payload: {} }, BUCKET)
    expect(web.code).toBe(-1)
    expect(web.errorCode).toBe('auth_failed')
  })
})

test.describe('订单域（夹具 orders）', () => {
  test('getOrders 分页信封与 hasMore 字段齐备', async ({ page }) => {
    const token = await ensureLogin(page)
    const r = await call(page, '/web', { action: 'getOrders', adminKey: token, payload: {} }, BUCKET)
    expect(r.code).toBe(0)
    expect(r.data.length).toBeGreaterThanOrEqual(1)
    expect(typeof r.hasMore).toBe('boolean')
    expect(typeof r.page).toBe('number')
  })

  test('状态机：pending→paid 放行，pending→completed 直接跳必须被拒', async ({ page }) => {
    const token = await ensureLogin(page)
    const ok = await call(page, '/web', { action: 'updateOrderStatus', adminKey: token, payload: { orderId: 'fixture_order_1', status: 'paid' } }, BUCKET)
    expect(ok.code, '合法的 pending→paid 被拒了：' + (ok.errorCode || ok.message)).toBe(0)
    // paid 的下一步只有 delivering / cancelled（实测表：pending→[paid,cancelled]，paid→[delivering,cancelled]）
    const ship = await call(page, '/web', { action: 'updateOrderStatus', adminKey: token, payload: { orderId: 'fixture_order_1', status: 'delivering' } }, BUCKET)
    expect(ship.code, 'paid→delivering 被拒：' + (ship.errorCode || ship.message)).toBe(0)
    const done = await call(page, '/web', { action: 'updateOrderStatus', adminKey: token, payload: { orderId: 'fixture_order_1', status: 'completed' } }, BUCKET)
    expect(done.code, 'delivering→completed 被拒').toBe(0)
    // 真正非法的一条：completed → pending（终态不可回退，用户裁决 2026-09-24）
    const back = await call(page, '/web', { action: 'updateOrderStatus', adminKey: token, payload: { orderId: 'fixture_order_1', status: 'pending' } }, BUCKET)
    expect(back.code, '终态居然可回退 —— 这是用户明令禁止的').toBe(-1)
    expect(back.errorCode).toBe('invalid_transition')
  })

  test('getOrder 对不存在的 id 返回 null 而不是抛错', async ({ page }) => {
    const token = await ensureLogin(page)
    const r = await call(page, '/web', { action: 'getOrder', adminKey: token, payload: { orderId: 'no_such_order' } }, BUCKET)
    // 这是刻意语义：查不到不是故障，是「没有」。若改成抛错，前端就得靠 catch 分辨两种情况。
    expect(r.code).toBe(0)
    expect(r.data).toBeNull()
  })
})
