import { test, expect, type Page } from '@playwright/test'
import { call, bucketOf } from './lib'

const BUCKET = bucketOf('recalc_boundary')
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

test.describe('历史修复工具的分批边界（上一轮误判为可排除）', () => {
  /**
   * 上一轮把 recalculateOrders 登记成 excluded，理由是「全表分批写，在短命夹具库上验的是空表循环边界」。
   *
   * 压棘轮时重读源码，发现这个理由**恰好反了**：分批边界才是它唯一值得验的东西 ——
   *   - 外层 BATCH=200 + `LIMIT ? OFFSET ?` 靠 `processed` 推进；
   *   - 内层 RECALC_CHUNK=50 分段写（CASE WHEN 多行 UPDATE + 多行 UPSERT）；
   *   - 终止条件是 `rows.length < BATCH`，不是 `rows.length === 0`。
   * 所以只要订单数跨过 200 这个坎，就会走第二次循环 —— 而 `processed` 累加错、
   * OFFSET 与 BATCH 不同步、或终止条件写成 `=== 0`，都会表现为「一部分单永远修不到」。
   * 这类缺陷在小库上**永远出不来**，恰恰是「造够数据才看得见」的那一类。
   */

  test('跨过 BATCH=200 的两批都要修到：total 计数正确且每单都真被改', async ({ page }) => {
    const token = await ensureLogin(page)

    // 造 210 单（>200 ⇒ 必然两批）。直接走 createOrder 太慢且要过起送额，
    // 所以用 admin 的 createProduct/下单批量造不现实 —— 这里改用**直接构造**的方式：
    // 通过 /pub createOrder 造 210 单需要 210 次往返，本层跑不动。
    // 正解：夹具（--fixture=recalc）一次灌 210 单，金额故意写错，看它能修回多少。
    const before = await call(page, '/web', { action: 'getOrders', adminKey: token, payload: { pageSize: 100 } }, BUCKET)
    expect(before.code).toBe(0)

    const r = await call(page, '/web', { action: 'recalculateOrders', adminKey: token, payload: {} }, BUCKET)
    expect(r.code, '重算失败：' + (r.errorCode || r.message)).toBe(0)

    // 分母：真扫到的单数必须 >= 210（不是「修了 0 单也算成功」）
    expect(r.data.total, '扫描数 ' + r.data.total + ' < 210 ⇒ 分批没跑全（终止条件或 OFFSET 有问题）').toBeGreaterThanOrEqual(210)
    // 修复数必须**精确**等于「金额确实错的那批」= 150。
    // 为什么是精确而不是 >=：夹具里 210 单中前 150 单金额写错、后 60 单本来就对。
    // 用精确值才能区分「真按金额判要不要修」与「无脑全改」——后者会把 60 张对单也刷一遍 updatedAt。
    // 同时这个混合配比也是**变异能点红的前提**：全错时 pending==rows，「processed 用 pending 推进」
    // 这种分页错在数值上等价于正确实现，变异无从暴露（本轮实测两次假绿都是这个原因）。
    expect(r.data.fixed, '修复数 ' + r.data.fixed + ' ≠ 150 ⇒ 要么漏修、要么把本来就对的单也改了').toBe(150)
  })

  test('重算是幂等的：第二遍必须 fixed=0（否则每次跑都在改单）', async ({ page }) => {
    const token = await ensureLogin(page)
    const first = await call(page, '/web', { action: 'recalculateOrders', adminKey: token, payload: {} }, BUCKET)
    expect(first.code).toBe(0)
    const second = await call(page, '/web', { action: 'recalculateOrders', adminKey: token, payload: {} }, BUCKET)
    expect(second.code).toBe(0)
    // 这一条是「修复工具」最重要的性质：修好了就不该再动。
    // 若 second.fixed > 0，说明判据（|total - rounded| > 0.01）有浮点问题，会每次跑都改一遍 updatedAt，
    // 而 updatedAt 是管理端增量轮询的游标（getOrders 的 since 参数）⇒ 全表反复刷新，管理端每次轮询都拉全量。
    expect(second.data.fixed, '第二遍还修了 ' + second.data.fixed + ' 单 ⇒ 幂等性破了，会把 updatedAt 游标刷爆').toBe(0)
  })
})
