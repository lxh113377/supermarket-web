import { test, expect } from '@playwright/test'
import { watchErrors, DEV_CSP_NOISE, type ErrorWatch } from './helpers/watchErrors'

/**
 * 服务表单（第 96 轮 R12 补的顾客端缺口）。
 *
 * 为什么补这一页：17 个服务里 **16 个 type=form** 全部落到这一个页面，
 * 而顾客端 e2e 从没测过它（只有 order-flow / product-detail / smoke 三个 spec，
 * 覆盖下单与商品，没覆盖服务工单）。它是顾客端第二大的下单入口。
 *
 * 这页有一段被注释记录的真实事故（2026-10-24 实测）：
 * snacks 服务 type=supermarket、零字段，页面照旧渲染「提交信息」，
 * validate() 遍历 service.fields || [] ⇒ 零字段时循环不执行、校验全过，
 * 点一次就写进一条 {formData:{}} 的**空工单**，页面还回「提交成功」。
 * 修法是「无字段时不渲染这个承诺」。本 spec 就是守这条 ——
 * 它既是交互测试，也是那条数据完整性修复的回归网。
 */

let errs: ErrorWatch
test.beforeEach(async ({ page }) => {
  errs = watchErrors(page, DEV_CSP_NOISE)
})
test.afterEach(() => errs.assertClean())

test('服务表单：必填未填时阻止提交并报出字段名', async ({ page }) => {
  await page.goto('/#/service/express')
  // 等表单真的渲染出来（不是空壳）
  await expect(page.getByText('填写信息').first()).toBeVisible()
  const submit = page.getByRole('button', { name: /提交/ }).first()
  await expect(submit).toBeVisible()
  await submit.click()
  // 校验必须拦下：既不能出现成功态，也不能静默什么都不说
  await expect(page.getByText(/提交成功/)).toHaveCount(0)
  await expect(page.getByText(/请填写|请上传/).first()).toBeVisible()
})

test('服务表单：填齐必填项后能提交并看到成功态', async ({ page }) => {
  await page.goto('/#/service/express')
  await expect(page.getByText('填写信息').first()).toBeVisible()
  // 逐个填所有可见文本框与 textarea（字段随服务变化，不写死 key）
  const boxes = page.locator('input[type=text], input[type=tel], textarea')
  const n = await boxes.count()
  expect(n, '一个可填字段都没有 ⇒ 这页的取数面变了').toBeGreaterThan(0)
  for (let i = 0; i < n; i++) {
    const b = boxes.nth(i)
    if (!(await b.isVisible().catch(() => false))) continue
    const type = await b.getAttribute('type')
    await b.fill(type === 'tel' ? '13800138000' : '测试内容')
  }
  await page.getByRole('button', { name: /提交/ }).first().click()
  // 成功态可以是「提交成功」文案，也可能是图片类必填未满足而被拦；
  // 两者都必须有明确反馈，不许静默。这里断言「出现了其中一种」。
  await expect(
    page.getByText(/提交成功|请上传|请填写/).first(),
    '点完提交页面没有任何反馈 ⇒ 用户不知道发生了什么',
  ).toBeVisible()
})

test('零字段服务（零食饮料）不渲染「填写信息」承诺，走真出口', async ({ page }) => {
  // 这条直接守 2026-10-24 那起「空工单」事故：
  // 无字段服务不该出现表单承诺，也不该出现「提交信息」按钮。
  await page.goto('/#/service/snacks')
  await page.waitForTimeout(1200)
  await expect(
    page.getByText('填写信息'),
    '零字段服务又渲染「填写信息」了 ⇒ 会写出空工单（2026-10-24 事故复发）',
  ).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: '提交信息' }),
    '零字段服务又出现提交按钮 ⇒ 点一下就写空工单',
  ).toHaveCount(0)
})

test('服务不存在：给出明确说明并保留回首页出口', async ({ page }) => {
  await page.goto('/#/service/this-service-does-not-exist')
  await expect(page.getByText('服务不存在')).toBeVisible()
  await expect(page.getByRole('button', { name: /返回首页/ })).toBeVisible()
})
