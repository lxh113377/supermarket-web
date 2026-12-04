import { test, expect } from '@playwright/test'
import { watchErrors, DEV_CSP_NOISE, type ErrorWatch } from './helpers/watchErrors'

/**
 * AI 导购助手（第 96 轮 R12 补的第二个顾客端缺口）。
 *
 * 为什么补这一页：它是顾客端唯一有**自由输入**的界面（其余都是选择与表单），
 * 而顾客端 e2e 此前只有 order-flow / product-detail / smoke 三个 spec ——
 * 那三个覆盖下单与商品，一次都没碰过这个入口。
 *
 * 演示模式下它走 rule 引擎（无后端、无 AI key），因此可以在 CI 里稳定复现；
 * 断言只落在**交互契约**上（能问、有回、常问可点、输入不清空语义），
 * 不断言具体回答内容 —— 那是规则库的事，写死会把测试变成第二份真相源。
 */

let errs: ErrorWatch
test.beforeEach(async ({ page }) => {
  errs = watchErrors(page, DEV_CSP_NOISE)
})
test.afterEach(() => errs.assertClean())

test('AI 导购：输入框可聚焦并有发送按钮', async ({ page }) => {
  await page.goto('/#/assistant')
  const box = page.getByLabel('向 AI 导购提问')
  await expect(box).toBeVisible()
  await box.fill('有什么零食');
  await expect(box).toHaveValue('有什么零食')
  await expect(page.getByRole('button', { name: '发送' })).toBeVisible()
})

test('AI 导购：提问后给出真实回答（演示模式走本地规则，不依赖网络）', async ({ page }) => {
  await page.goto('/#/assistant')
  const log = page.getByRole('log', { name: '对话记录' })
  await expect(page.getByText('智能助手').first()).toBeVisible({ timeout: 15000 })
  const before = (await log.innerText()).replace(/\s+/g, ' ').trim()
  expect(before.length, '开场白都没有 ⇒ 页面没渲染完，后面的断言没有意义').toBeGreaterThan(0)
  const box = page.getByLabel('向 AI 导购提问')
  await box.fill('你们几点营业')
  await page.getByRole('button', { name: '发送' }).click()
  await expect(page.getByLabel('AI 正在输入')).toBeHidden({ timeout: 20000 })
  const after = (await log.innerText()).replace(/\s+/g, ' ').trim()
  // ⚠️ 不要用「对话区变长」当判据（第一版就这么写，结构性地会错）：
  // 发问后空态消失 ⇒ 侧轨的快捷问题 + 常问台账被替换掉，总长度反而可能**变短**。
  // 实测 dev server：before.len=206 → after.len=190，但回答明明出现了。
  // 判据改成「回答内容本身」，这也更贴近用户能感知到的东西。
  expect(after, '用户那句问题没进对话区').toContain('你们几点营业')
  // 演示模式必须走本地规则引擎（R12 修的正是「无条件下走云端 ⇒ 必报网络错误」）。
  // 直接断言命中规则的答案，而不是笼统的「有内容」——
  // 因为修之前那句「网络开小差了」也是「有内容」，笼统断言会把 bug 判成通过。
  expect(after, '演示模式下没走本地规则引擎（回答里没有营业时间）').toContain('17:37')
  expect(after, '仍在展示网络错误 ⇒ 演示模式分支没生效').not.toContain('网络开小差')
})

test('AI 导购：常问台账至少有一条可点的建议', async ({ page }) => {
  await page.goto('/#/assistant')
  const ledger = page.getByLabel('常问台账')
  await expect(ledger).toBeVisible()
  const items = ledger.getByRole('button')
  expect(await items.count(), '常问台账一条建议都没有 ⇒ 新用户无从下手').toBeGreaterThan(0)
})

test('AI 导购：点常问建议会真的把那条问题发出去', async ({ page }) => {
  await page.goto('/#/assistant')
  const first = page.getByLabel('常问台账').getByRole('button').first()
  const label = (await first.textContent())?.trim() || ''
  expect(label.length).toBeGreaterThan(0)
  // 台账行里带一个序号叶（counter-no），点之前把它剥掉再比对
  const question = label.replace(/^\d+/, '').trim()
  await first.click()
  // 点了之后两种实现都算对（填进输入框等确认 / 直接发出），
  // 但**必须有反应**：那条问题要出现在对话记录里，或回到输入框里。
  const log = page.getByRole('log', { name: '对话记录' })
  await expect(async () => {
    const logText = await log.innerText()
    const boxVal = await page.getByLabel('向 AI 导购提问').inputValue()
    const hit = logText.includes(question) || boxVal.includes(question)
    expect(hit, '点了常问建议却无论如何都找不到那条问题 ⇒ 点了没反应').toBe(true)
  }).toPass({ timeout: 15000 })
})
