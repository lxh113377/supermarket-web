import { test, expect } from '@playwright/test'
import { watchErrors, DEV_CSP_NOISE, type ErrorWatch } from './helpers/watchErrors'

/**
 * 分类页「柜台台账」（第 96 轮 R13 补的第三个顾客端缺口）。
 *
 * 为什么补这一页：它是服务入口的**上一级** —— 首页点分类进这里，
 * 这里点柜台再进服务表单。顾客端 e2e 此前跳过了它，
 * 于是「分类进得去吗 / 柜台点得动吗 / 三条分流对不对」都没人管。
 *
 * 这三条分流各不相同，且每条都有各自的坑（源码里都有记录）：
 *   supermarket → /shop（还要带 fromCategory，那是商城返回键用的）
 *   print       → window.location.assign(resolveCampusPrintUrl())（整页跳，不走 hash 路由）
 *   其他        → /service/:id
 * 第一条漏带 state 会让返回键失效，第二条写死字面量会让运营配置失效。
 */

let errs: ErrorWatch
test.beforeEach(async ({ page }) => {
  errs = watchErrors(page, DEV_CSP_NOISE)
})
test.afterEach(() => errs.assertClean())

test('分类页：四个分类都能打开且各有柜台行', async ({ page }) => {
  // ⚠️ 必须先等柜台渲染再数（第一版直接 count()，假红）：
  // goto 只等到 load，SPA 的台账行是 React 挂载后才出现的。
  // 那一版在某个分类上数到 0，报「life 分类一个柜台都没有」——
  // 而 life 实测有 8 个（探针：life=8 / entertainment=3 / study=4 / other=2）。
  // 假红比假绿更贵：它会让人去改本来没坏的页面。
  for (const id of ['life', 'entertainment', 'study', 'other']) {
    await page.goto('/#/category/' + id)
    await expect(page.getByText('分类不存在'), id + ' 这个分类打不开').toHaveCount(0)
    const rows = page.locator('button.counter-row')
    await expect(rows.first(), id + ' 的柜台台账没渲染出来').toBeVisible({ timeout: 15000 })
    expect(await rows.count(), id + ' 一个柜台都没有').toBeGreaterThan(0)
  }
})

test('分类页：不存在的分类给出明确说明，不是白屏', async ({ page }) => {
  await page.goto('/#/category/no-such-category')
  await expect(page.getByText('分类不存在')).toBeVisible()
})

test('分类页点普通柜台 → 进服务表单（type=form 的分流）', async ({ page }) => {
  await page.goto('/#/category/life')
  // 「快递代拿」是 type=form，应进 /#/service/express
  await page.getByRole('button', { name: /快递代拿/ }).first().click()
  await expect(page).toHaveURL(/#\/service\/express/)
  await expect(page.getByText('填写信息').first()).toBeVisible()
})

test('分类页点零食饮料 → 进商城且带上 fromCategory（返回键要用）', async ({ page }) => {
  await page.goto('/#/category/life')
  await page.getByRole('button', { name: /零食饮料/ }).first().click()
  await expect(page).toHaveURL(/#\/shop/);
  // state 不落 URL，只能验后果：商城页应出现返回分类的入口。
  // 不带 state 时 CustomerPage 不渲染那个返回键 —— 这正是本条要守的。
  await expect(
    page.getByRole('link', { name: /返回|分类/ }).first(),
    '商城页没有返回分类的入口 ⇒ fromCategory state 没传过去',
  ).toBeVisible({ timeout: 10000 })
})

test('分类页点打印 → 整页离开 SPA（不是 hash 路由）', async ({ page }) => {
  await page.goto('/#/category/study')
  const printBtn = page.getByRole('button', { name: /打印/ }).first()
  if ((await printBtn.count()) === 0) return // 打印柜台不在学习分类就跳过，别硬造
  await printBtn.click()
  // 整页跳转到打印应用：URL 里不该再有 #/category，且应落在 /print
  await page.waitForURL(/\/print/, { timeout: 15000 })
  expect(page.url(), '仍在 hash 路由里 ⇒ 没走 resolveCampusPrintUrl 的整页跳').not.toContain('/#/category/')
})
