import { test, expect, type Page } from '@playwright/test'
import { call, bucketOf, loginVia } from './lib'

const BUCKET = bucketOf('batch_delete')
const KEY = 'local-real-stub-key'

let cached = ''
async function ensureLogin(page: Page): Promise<string> {
  if (cached) return cached
  // 走 API 直调（能带 CF-Connecting-IP）而不是 UI 表单（导航请求带不上）——
  // 理由见 lib.ts 的 loginVia 注释：表单登录会让所有 spec 挤进同一个限流桶。
  cached = await loginVia(page, BUCKET, KEY)
  return cached
}

test.describe('批量删除的不变式（上一轮误判为循环封装）', () => {
  /**
   * 上一轮把 batchDeleteProducts 登记成 excluded，理由是「批量删是 deleteProduct 的循环封装，逐 id 调同一个 DELETE，无独立分支」。
   * 重读源码后不成立 —— 它有 deleteProduct 完全没有的三件事：
   *   ① BATCH_DELETE_MAX=200 上限（单删没有）；
   *   ② **去重**：`[...new Set(productIds)]`，重复 id 只算一次；
   *   ③ 不变式 `deleted + failed === 去重后的请求数`，而 deleted 取的是「批量前查到的存在集合」
   *      而不是驱动返回的 meta.changes（源码注释：各环境口径不一，甚至可能为 null）。
   * 第三条尤其值得钉：它是「回执自洽」的判据，写反了管理端就会显示「删了 5 个、失败 0 个」而实际删了 3 个。
   */
  test('去重 + 存在性判定：deleted / failed / total 三者自洽且能对账', async ({ page }) => {
    const token = await ensureLogin(page)

    // 造两个真实商品（否则没有可删对象，测的是空集）
    const mk = async (name) => {
      const r = await call(page, '/web', {
        action: 'createProduct', adminKey: token,
        payload: { name, price: 1.11, spec: '批量删测试', stock: -1, enabled: true },
      }, BUCKET)
      expect(r.code, '建品失败：' + (r.errorCode || r.message)).toBe(0)
      return r.data?._id || r.data?.id
    };
    const idA = await mk('批量删-A-' + Date.now());
    const idB = await mk('批量删-B-' + Date.now());

    // 请求里混入：两个真实 id + 一个重复的 idA + 一个不存在的 id
    const req = [idA, idB, idA, 'no_such_product_xyz'];
    const r = await call(page, '/web', { action: 'batchDeleteProducts', adminKey: token, payload: { productIds: req } }, BUCKET)
    expect(r.code, '批量删失败：' + (r.errorCode || r.message)).toBe(0)

    // ① total 是**原始请求长度**（含重复），不是去重后长度
    expect(r.data.total, 'total 应按原始请求计（含重复）').toBe(4)
    // ② deleted 是真实删掉的（去重后存在于库里的）= 2
    expect(r.data.deleted, 'deleted 应为 2（idA 重复只算一次、no_such 不存在）').toBe(2)
    // ③ failed 只含真正不存在的（去重后）= 1
    expect(r.data.failed.length, 'failed 應为 1（只有 no_such）').toBe(1)
    expect(r.data.failed[0].id).toBe('no_such_product_xyz')
    // ④ 不变式：deleted + failed === 去重后的请求数（2 + 1 = 3，而 total=4 正是因为 idA 重复了两次）
    const dedupCount = new Set(req).size
    expect(r.data.deleted + r.data.failed.length, 'deleted+failed 应等于去重后请求数 ' + dedupCount).toBe(dedupCount)

    // ⑤ 真值面：两个商品真的没了
    const after = await call(page, '/web', { action: 'getProducts', adminKey: token, payload: {} }, BUCKET)
    const ids = new Set((after.data || []).map((p) => p._id))
    expect(ids.has(idA), 'idA 没删掉').toBe(false)
    expect(ids.has(idB), 'idB 没删掉').toBe(false)
  })

  test('超过 200 上限必须明确拒绝（不是静默截断）', async ({ page }) => {
    const token = await ensureLogin(page)
    const tooMany = Array.from({ length: 201 }, (_, i) => 'p' + String(i + 1).padStart(3, '0'));
    const r = await call(page, '/web', { action: 'batchDeleteProducts', adminKey: token, payload: { productIds: tooMany } }, BUCKET)
    expect(r.code, '批量超限居然成功 ⇒ 商家会以为全删了').toBe(-1)
    expect(r.errorCode).toBe('batch_too_large')
    // 反向腿：刚好 200 个不许被上限挡住（边界必须精确，不是 >= ）
    const just200 = Array.from({ length: 200 }, (_, i) => 'no_such_' + i);
    const ok = await call(page, '/web', { action: 'batchDeleteProducts', adminKey: token, payload: { productIds: just200 } }, BUCKET)
    expect(ok.code, '刚好 200 个被拒了 ⇒ 上限判成了 >= 而不是 >').toBe(0)
    expect(ok.data.deleted).toBe(0)
    expect(ok.data.failed.length).toBe(200)
  })
})
