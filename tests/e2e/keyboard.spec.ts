import { test, expect } from '@playwright/test'
import { watchErrors, DEV_CSP_NOISE, type ErrorWatch } from './helpers/watchErrors'

/**
 * 真实键盘穿行（第 96 轮 R20 补的无障碍缺口）。
 *
 * 此前顾客端 e2e 44 条里**没有一条按过 Tab**。静态判据（check-a11y-static）
 * 能看「有没有 aria-label」，但看不见这几件事：
 *   · 焦点能不能真的到达（元素可能在 display:none 的容器里）
 *   · Tab 顺序连贯性（有没有元素被跳过）
 *   · skip-link 按 Enter 后焦点真的进主内容了吗
 *
 * 这轮用真浏览器逐条量过，九个路由全干净；下面把量法固化。
 * 断言都指向**用户能感知的后果**，不是"有没有这个属性"。
 */

let errs: ErrorWatch
test.beforeEach(async ({ page }) => {
  errs = watchErrors(page, DEV_CSP_NOISE)
})
test.afterEach(() => errs.assertClean())

test('键盘：Tab 能到达 skip-link，按 Enter 焦点进主内容', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('heading', { level: 1 }).first().waitFor({ timeout: 15000 })
  await page.keyboard.press("Tab")
  const skip = page.getByRole('link', { name: '跳到主要内容' })
  await expect(skip, 'Tab 第一下没落到 skip-link ⇒ 键盘用户要从头穿整页').toBeFocused()
  await page.keyboard.press("Enter")
  // 焦点必须真的走到了 main-content（不是只滚动了一下）
  await expect(page.locator('#main-content'), 'Enter 后焦点没进主内容').toBeFocused()
})

test('键盘：首页 Tab 顺序连贯，每一站都是可交互元素', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('heading', { level: 1 }).first().waitFor({ timeout: 15000 })
  const stops: string[] = []
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press("Tab")
    const info = await page.evaluate(() => {
      const a = document.activeElement
      if (!a || a === document.body) return "BODY"
      return a.tagName
    })
    stops.push(info)
  }
  expect(stops.filter((s) => s === 'BODY').length, 'Tab 途中掉到 BODY ⇒ 焦点链断了').toBe(0)
  // 每一站必须是原生可交互元素（a / button / input），不能是 div
  const bad = stops.filter((s) => !['A', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA'].includes(s))
  expect(bad, 'Tab 落到了非可交互元素上：' + bad.join(',')).toEqual([])
})

test('键盘：每个路由都有唯一 h1（读屏用户靠它判断自己在哪一页）', async ({ page }) => {
  for (const route of ['/', '/#/shop', '/#/cart', '/#/assistant', '/#/service/express', '/#/order-query', '/#/category/life', '/#/product/p_33']) {
    await page.goto(route)
    // 等主内容真的有文字（异步数据落位），否则会误判成"没有 h1"
    await page.waitForFunction(
      () => (document.getElementById("main-content")?.innerText || "").trim().length > 10,
      undefined,
      { timeout: 15000 },
    )
    const n = await page.locator("h1").count()
    expect(n, route + ' 的 h1 数量是 ' + n + '（应为 1）').toBe(1)
  }
})
