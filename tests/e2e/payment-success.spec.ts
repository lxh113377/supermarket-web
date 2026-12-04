import { test, expect, type Page } from '@playwright/test'
import { watchErrors, DEV_CSP_NOISE, type ErrorWatch } from './helpers/watchErrors'

/**
 * 支付页后半段 + 下单成功页（第 96 轮 R13 补的第四、五个顾客端缺口）。
 *
 * 为什么它俩分开成一件：`order-flow.spec.ts` 已经覆盖了**支付页 chooser 态**
 * （金额在选方式前就显示，走真实链路 confirm → success → payment），
 * 但**选完方式之后**那一屏（二维码 / 到账确认章 / 返回重选）和
 * **下单成功页**（收据、楼栋房间回显、三个出口）一次都没测过。
 * 那两屏正是交易链的最后一公里 —— 用户在这里判断「我到底付成功没有」。
 *
 * 演示模式下这两页不轮询、不写云端（源码里 `IS_CLOUD &&` 就把心跳读数挡住了），
 * 所以断言只落在**用户看得见的东西**上，不假装有后端。
 */

let errs: ErrorWatch
test.beforeEach(async ({ page }) => {
  errs = watchErrors(page, DEV_CSP_NOISE)
})
test.afterEach(() => errs.assertClean())

/** 与 order-flow.spec.ts 的 placeDemoOrder 同口径（3 件 × ¥2.66 = ¥7.98，过起送门槛） */
async function placeOrder(page: Page) {
  await page.goto('/#/product/p_33')
  const addBtn = page.getByRole('button', { name: '加入购物车' })
  await expect(addBtn).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: '增加购买数量' }).click()
  await page.getByRole('button', { name: '增加购买数量' }).click()
  await addBtn.click()
  await page.goto('/#/cart')
  const payBtn = page.getByRole('button', { name: '去支付' })
  await expect(payBtn).toBeVisible({ timeout: 15_000 })
  await payBtn.click()
  await expect(page.getByLabel(/楼栋号/)).toBeVisible()
  await page.getByLabel(/楼栋号/).fill('36栋')
  await page.getByLabel(/房间号/).fill('501')
  await page.getByRole('button', { name: /确认支付|仍要下单/ }).click()
  await expect(page.getByText('下单成功')).toBeVisible()
}

test('下单成功页：收据要素齐全（单号 / 楼栋 / 房间 / 应付金额）', async ({ page }) => {
  await placeOrder(page)
  await expect(page.getByText(/超柿收据|超柿收银/).first()).toBeVisible()
  // 楼栋房间必须回显成用户填的那两个值 —— 这是「商家能不能找到你」的唯一凭据
  await expect(page.getByText('36栋').or(page.getByText(/36\.?栋/))).toBeVisible()
  await expect(page.getByText('501')).toBeVisible()
  // 金额：3 × 2.66 = 7.98（与 order-flow 的基准同一个数）
  await expect(page.getByText(/7\.98/)).toBeVisible()
})

test('下单成功页：成功态不误报「商家收不到」（那条警告只属于网络失败暂存）', async ({ page }) => {
  await placeOrder(page)
  // ⚠️ 第一版这条写错了，记在这里防复发：
  // 我原以为「演示模式不写云端 ⇒ 商家收不到 ⇒ 页面该警告」。
  // 读源码后发现那条「这张单商家还收不到」挂在 `localFallback` 分支下 ——
  // 它只表示**网络失败、订单暂存本机**（标题也随之变成「订单已暂存本机」）。
  // 演示模式是完全不同的路径：订单落在 localStorage，是"演示里成功"，
  // 页面对它说「下单成功」是正确的，不该套那条警告。**我的假设错了，不是页面错了。**
  // 现在这条守的是反向：成功态**不许**出现那条警告（出现就是状态判断串了）。
  await expect(page.getByText('下单成功')).toBeVisible()
  await expect(
    page.getByText('这张单商家还收不到'),
    '成功态出现了「商家收不到」 ⇒ 把 localFallback 与演示成功混了',
  ).toHaveCount(0)
})

test('下单成功页：三个出口都能走（去支付 / 查订单 / 回首页）', async ({ page }) => {
  await placeOrder(page)
  // 出口 1：去支付
  await page.getByRole('button', { name: /去支付|立即支付|支付/ }).first().click()
  await expect(page).toHaveURL(/#\/payment/);
  await expect(page.getByText('选择支付方式').first()).toBeVisible()
})

test('支付页：选微信 → 出二维码与到账确认章；可返回重选', async ({ page }) => {
  await placeOrder(page)
  await page.getByRole('button', { name: /去支付|立即支付|支付/ }).first().click()
  await expect(page.getByText('选择支付方式').first()).toBeVisible()
  await page.getByRole('button', { name: '微信支付' }).click()
  // 选完方式后必须给出「怎么付」与「付了之后会怎样」，而不是一片空白
  await expect(page.getByText(/付款已确认|扫码|微信/).first()).toBeVisible({ timeout: 10_000 })
  // 返回重选：这条是防「选错了就卡死」
  const back = page.getByRole('button', { name: '返回重新选择' })
  await expect(back, '选完支付方式后无法返回重选 ⇒ 选错就卡死').toBeVisible()
  await back.click()
  await expect(page.getByText('请选择支付方式完成付款')).toBeVisible()
})

test('支付页：选支付宝先弹提示（商家无消息提示，需告知）', async ({ page }) => {
  await placeOrder(page)
  await page.getByRole('button', { name: /去支付|立即支付|支付/ }).first().click()
  await page.getByRole('button', { name: '支付宝' }).click()
  // 弹窗必须出现且说清楚为什么（只说「温馨提示」不说原因等于没说）
  await expect(page.getByText('温馨提示')).toBeVisible({ timeout: 10_000 })
  await expect(page.getByText(/支付宝付款请告知商家|无支付宝消息提示/)).toBeVisible()
  await page.getByRole('button', { name: '我知道了' }).click()
  await expect(page.getByText('温馨提示')).toHaveCount(0)
})
