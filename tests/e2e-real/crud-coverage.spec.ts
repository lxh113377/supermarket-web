import { test, expect, type Page } from '@playwright/test'
import { call, bucketOf } from './lib'

const BUCKET = bucketOf('crud');
const KEY = 'local-real-stub-key'

/**
 * 真后端验收台：**CRUD 与批量操作**（第 95 轮续）。
 *
 * 这一组补的是上一轮盘点里剩下的写路径。取舍标准只有一条：
 * **有没有用户/商家能感知的失败形态**。有 ⇒ 必须验；没有（纯运维、要外网、纯 UI 前奏）⇒ 登记为不验并写理由。
 * 登记册在 `docs/e2e-action-coverage.md`，本文件与它必须互相对得上（有判据守着，见 tests/actionCoverage.test.js）。
 */

/**
 * 本文件只真登录一次，其余复用。
 * 一手起因：本文件 5 条用例各登一次 + 其它 spec ⇒ 撞 rate:login（60s/5 次），
 * 现象是「后台页签没出现」。限流按设计工作，夹具该做的是别去撞它。
 */
let cached = ''
async function ensureLogin(page: Page): Promise<string> {
  if (cached) return cached
  await page.goto('/#/admin')
  const input = page.getByLabel('管理密钥')
  await expect(input).toBeVisible()
  await input.fill(KEY)
  await page.getByRole('button', { name: '进入后台' }).click()
  await expect(page.getByRole('tab', { name: '商品' })).toBeVisible()
  const t = await page.evaluate(() => sessionStorage.getItem('sm_admin_session') || '')
  expect(t.startsWith('v1.')).toBe(true)
  cached = t
  return t
}

test.describe('商品 CRUD（写路径的状态一致性）', () => {
  test('createProduct → 出现在公开列表 → deleteProduct 后消失', async ({ page }) => {
    const token = await ensureLogin(page)
    const name = '夹具商品-' + Date.now()
    const created = await call(page, '/web', {
      action: 'createProduct', adminKey: token,
      payload: { name, price: 1.23, spec: '测试规格', stock: -1, enabled: true },
    }, BUCKET)
    expect(created.code, '建品失败：' + (created.errorCode || created.message)).toBe(0)
    const id = created.data?._id || created.data?.id
    expect(id, '建品回执没给 id，调用方无从后续操作').toBeTruthy()

    // 真值面：读回来（不是信回执）
    const pub = await call(page, '/pub', { action: 'getPublicProducts', payload: {} }, BUCKET)
    expect(pub.code).toBe(0)
    expect(pub.data.some((p) => p._id === id), '新建商品没出现在公开商品列表').toBe(true)

    const del = await call(page, '/web', { action: 'deleteProduct', adminKey: token, payload: { productId: id } }, BUCKET)
    expect(del.code).toBe(0)
    const after = await call(page, '/pub', { action: 'getPublicProducts', payload: {} }, BUCKET)
    expect(after.data.some((p) => p._id === id), '删了却还在公开列表里').toBe(false)
  })

  test('batchUpdateProducts：批量改价生效，且额度超限被拒（不是静默截断）', async ({ page }) => {
    const token = await ensureLogin(page)
    const ok = await call(page, '/web', {
      action: 'batchUpdateProducts', adminKey: token,
      payload: { items: [{ productId: 'p003', updates: { price: 9.99 } }] },
    }, BUCKET)
    expect(ok.code, '批量改价失败：' + (ok.errorCode || ok.message)).toBe(0)
    const prods = await call(page, '/web', { action: 'getProducts', adminKey: token, payload: {} }, BUCKET)
    expect(Number(prods.data.find((p) => p._id === 'p003').price)).toBeCloseTo(9.99, 2)

    // 反向腿：超出单次上限必须**明确拒绝**。静默截断会让商家以为全改了。
    const tooMany = Array.from({ length: 21 }, (_, i) => ({ productId: 'p' + String(i + 1).padStart(3, '0'), updates: { price: 1 } }))
    const bad = await call(page, '/web', { action: 'batchUpdateProducts', adminKey: token, payload: { items: tooMany } }, BUCKET)
    expect(bad.code, '批量超限居然成功 ⇒ 商家会以为全改了').toBe(-1)
  })
})

test.describe('提交域（submissions 夹具）', () => {
  test('createSubmission → getSubmissions 读得到 → updateSubmissionStatus 生效 → deleteSubmission 清掉', async ({ page }) => {
    const token = await ensureLogin(page)
    const created = await call(page, '/pub', {
      action: 'createSubmission',
      payload: { serviceId: 'fixture', serviceName: '夹具服务', formData: { note: 'x' }, images: [] },
    }, BUCKET)
    expect(created.code, '建提交失败：' + (created.errorCode || created.message)).toBe(0)
    const id = created.data?._id || created.data?.id
    expect(id, '建提交回执没给 id').toBeTruthy()

    const list = await call(page, '/web', { action: 'getSubmissions', adminKey: token, payload: {} }, BUCKET)
    expect(list.code).toBe(0)
    const rows = Array.isArray(list.data) ? list.data : (list.data.items || [])
    expect(rows.some((s) => s._id === id), '新建的提交在后台列表里读不到').toBe(true)

    const upd = await call(page, '/web', { action: 'updateSubmissionStatus', adminKey: token, payload: { submissionId: id, status: 'done' } }, BUCKET)
    expect(upd.code).toBe(0)
    const after = await call(page, '/web', { action: 'getSubmissions', adminKey: token, payload: {} }, BUCKET)
    const rows2 = Array.isArray(after.data) ? after.data : (after.data.items || [])
    expect(rows2.find((s) => s._id === id)?.status, '状态改了却没生效').toBe('done')

    // 反向腿：改不存在的提交必须失败 —— 静默成功会把「没改掉」洗成「改掉了」
    const ghost = await call(page, '/web', { action: 'updateSubmissionStatus', adminKey: token, payload: { submissionId: 'no_such_submission', status: 'done' } }, BUCKET)
    expect(ghost.code, '改不存在的提交居然成功').toBe(-1)
    expect(ghost.errorCode).toBe('submission_not_found')

    const del = await call(page, '/web', { action: 'deleteSubmission', adminKey: token, payload: { submissionId: id } }, BUCKET)
    expect(del.code).toBe(0)
    const fin = await call(page, '/web', { action: 'getSubmissions', adminKey: token, payload: {} }, BUCKET)
    const rows3 = Array.isArray(fin.data) ? fin.data : (fin.data.items || [])
    expect(rows3.some((s) => s._id === id), '删了却还在').toBe(false)
  })

  test('getSubmissionImages：不存在的 id 明确报 submission_not_found（不是返回空数组）', async ({ page }) => {
    const token = await ensureLogin(page)
    // 实测语义（@2026-12-02）：先判存在再取图，查不到就 fail('submission_not_found')。
    // 这比"返回空数组"更好：空数组会让调用方以为"这个提交没有图"，
    // 而真实情况可能是"提交号传错了"。两者处置完全不同，所以这条要钉住。
    const r = await call(page, '/web', { action: 'getSubmissionImages', adminKey: token, payload: { submissionId: 'no_such' } }, BUCKET)
    expect(r.code).toBe(-1)
    expect(r.errorCode).toBe('submission_not_found')
  })
})
test.describe('只读聚合与越权边界', () => {
  test('getDashboardStats 四张图的数据源字段齐备（缺一个就是静默空白）', async ({ page }) => {
    const token = await ensureLogin(page)
    const stats = await call(page, '/web', { action: 'getDashboardStats', adminKey: token, payload: {} }, BUCKET)
    expect(stats.code).toBe(0)
    // 2026-09-24 的 P0 就是看板四张图在生产包里静默空白 19 天：
    // 字段缺了不会报错，只是画不出来。所以这里逐个钉住数据源。
    for (const k of ['rangeData', 'delta', 'margin', 'topRevenue', 'pieSegments']) {
      expect(stats.data, '看板缺字段 ' + k + ' ⇒ 对应图表会静默空白').toHaveProperty(k)
    }
  })

  test('getPublicCategories / getCatalogOrders / getOrderStatus 免鉴权可读', async ({ page }) => {
    await ensureLogin(page)
    const cats = await call(page, '/pub', { action: 'getPublicCategories', payload: {} }, BUCKET)
    expect(cats.code).toBe(0)
    expect(cats.data.length).toBeGreaterThanOrEqual(3)

    const cat = await call(page, '/pub', { action: 'getCatalogOrders', payload: {} }, BUCKET)
    expect(cat.code).toBe(0)

    const st = await call(page, '/pub', { action: 'getOrderStatus', payload: { orderId: 'fixture_order_1' } }, BUCKET)
    expect(st.code).toBe(0)
  })

  test('getEventLog 缺 orderId 必须明确报错（不能返回空时间线）', async ({ page }) => {
    const token = await ensureLogin(page)
    // 返回 [] 会把「参数错」洗成「这个单没有事件」，两种情况的处置完全不同
    const bad = await call(page, '/web', { action: 'getEventLog', adminKey: token, payload: {} }, BUCKET)
    expect(bad.code).toBe(-1)
    expect(bad.errorCode).toBe('missing_order_id')
    const ok = await call(page, '/web', { action: 'getEventLog', adminKey: token, payload: { orderId: 'fixture_order_1' } }, BUCKET)
    expect(ok.code).toBe(0)
  })

  test('越权：管理端点从 /pub 打必须 action_not_public', async ({ page }) => {
    await ensureLogin(page)
    const leak = await call(page, '/pub', { action: 'getDashboardStats', payload: {} }, BUCKET)
    expect(leak.code, '管理端点从 /pub 打得通 ⇒ 越权').toBe(-1)
    expect(leak.errorCode).toBe('action_not_public')
  })
})
