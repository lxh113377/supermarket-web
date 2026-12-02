import { test, expect, type Page } from '@playwright/test'

/**
 * 管理端会话令牌的**浏览器级**验收（第 95 轮）。
 *
 * 单测能证明 resolveRoleAsync 判得对，但证明不了浏览器里发生了什么：
 *   - 令牌是不是真的落进了 sessionStorage；
 *   - 密钥原文是不是真的**没有**落盘（这是本轮改动的全部意义）；
 *   - 刷新之后是不是靠令牌续登、而不是靠原文。
 * 假桩也证明不了：它的 login 响应是人手抄的，抄错了它照样绿。
 * 所以这一层跑的是真 backend.js + 真内存 D1 + 真生产构建。
 */

const KEY = 'local-real-stub-key'

// 本文件的登录走真实表单（不是 API 直调），所以桶要靠给页面的所有 /web 请求注入请求头实现。
// 不这么做的话它与另两个 spec 共用默认桶，一起跑就撞 rate:login（60s/5 次）。
// 桶键与 lib.ts 的 BUCKETS 保持同一套编号（见那里的说明：显式分配，不用散列）
const BUCKET = '127.0.0.37'

test.beforeEach(async ({ page }) => {
  await page.setExtraHTTPHeaders({ 'CF-Connecting-IP': BUCKET })
})

/** 把 sessionStorage 全量读出来（含键与值），用于断言里面有什么、没有什么。 */
async function dumpStorage(page: Page): Promise<Record<string, string>> {
  return page.evaluate(() => {
    const out: Record<string, string> = {}
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const k = sessionStorage.key(i)
      if (k) out[k] = String(sessionStorage.getItem(k))
    }
    return out
  })
}

/**
 * 本文件只真登录一次，其余复用 —— 与 business-chain.spec.ts 同一口径。
 * 一手起因（本文件实测 flake）：5 条用例各登一次 + business-chain 1 次 = 6 次真 login，
 * 而 `rate:login` 是 60s / 5 次 ⇒ 偶发被 `rate_limited` 挡在门外，
 * 现象是"后台页签没出现"。限流是按设计工作的，夹具该做的是别去撞它。
 */
let cachedToken = ''
async function ensureLogin(page: Page): Promise<string> {
  if (cachedToken) return cachedToken
  cachedToken = await login(page)
  return cachedToken
}

async function login(page: Page) {
  await page.goto('/#/admin')
  const input = page.getByLabel('管理密钥')
  await expect(input, '云端模式下必须出现密钥闸（降级成本地演示模式就扫不到真数据）').toBeVisible()
  await input.fill(KEY)
  await page.getByRole('button', { name: '进入后台' }).click()
  // ⚠️ 不能只等"密钥框消失"：点下按钮后 AdminGuard 立刻切到"验证中..."，
  // 密钥框**那一刻就没了**，而 loginAdmin 还没 resolve、令牌也还没写进存储。
  // 等"验证中"这个中间态消失 + 真后台出现，才是"登录这条链真的走完了"。
  // （本夹具第一版就是这么假绿的：断言跑在写入之前，于是拿到 undefined。）
  await expect(page.getByRole('status').filter({ hasText: '验证中' }), '仍停在验证中').toHaveCount(0)
  await expect(page.getByRole('tab', { name: '商品' }), '登录后没有进入后台页签').toBeVisible()
}

test.describe('管理端会话令牌（真后端）', () => {
  test('登录后会话里是令牌、密钥原文不落任何存储', async ({ page }) => {
    await ensureLogin(page)
    const store = await dumpStorage(page)
    // 1) 令牌在，且形状是 v1.payload.sig
    const token = store['sm_admin_session']
    expect(token, '登录后没有把令牌写进 sm_admin_session').toBeTruthy()
    expect(token.split('.')).toHaveLength(3)
    expect(token.split('.')[0]).toBe('v1')
    // 2) 原文一个字节都不许在 —— 这是本轮改动的唯一目的
    expect(store['sm_admin_key'], '密钥原文仍落在 sm_admin_key 里 ⇒ 本轮改动白做').toBeUndefined()
    const all = Object.values(store).join('|')
    expect(all.includes(KEY), '会话存储里出现了密钥原文').toBe(false)
  })

  test('升级前遗留的 sm_admin_key 会被主动清掉（否则旧会话继续用原文跑）', async ({ page }) => {
    // 一手必要性：这条是**迁移**的判据，不是登录的判据。
    // 上一条只断言"登录后没有 sm_admin_key"——但那时没人设过它，所以它是 trivially true，
    // 把"清遗留键"那半句删掉也照样绿（本轮变异实测：5 passed）。
    // 正解是**先把它设进去**，再看它有没有被清 —— 这才是升级窗口里真实发生的事。
    await page.goto('/#/admin')
    await page.evaluate((k) => sessionStorage.setItem('sm_admin_key', k), KEY)
    await page.reload()
    // 刷新时读凭证 ⇒ 走 getCachedCredential 的迁移分支：清掉原文、当未登录
    await expect(page.getByLabel('管理密钥'), '遗留原文居然直接放行 ⇒ 升级窗口里旧会话还在用原文').toBeVisible()
    const store = await dumpStorage(page)
    expect(store['sm_admin_key'], '遗留的 sm_admin_key 没被清掉').toBeUndefined()
  })

  test('刷新后靠令牌续登（不是靠原文），后台直接可用', async ({ page }) => {
    await ensureLogin(page)
    const before = (await dumpStorage(page))['sm_admin_session']
    await page.reload()
    await expect(page.getByLabel('管理密钥'), '刷新后被弹回登录框 ⇒ 续登链断了').toHaveCount(0)
    const after = (await dumpStorage(page))['sm_admin_session']
    expect(after, '刷新把令牌弄丢了').toBe(before)
  })

  test('令牌被篡改 ⇒ 刷新后回登录框，且坏凭证被清掉', async ({ page }) => {
    await ensureLogin(page)
    await page.evaluate(() => {
      const t = sessionStorage.getItem('sm_admin_session') || ''
      // 只改签名的最后一个字符：payload 仍合法 ⇒ 逼迫走上验签失败那条路
      sessionStorage.setItem('sm_admin_session', t.slice(0, -1) + (t.endsWith('A') ? 'B' : 'A'))
    })
    await page.reload()
    await expect(page.getByLabel('管理密钥'), '篡改的令牌居然通过了校验').toBeVisible()
    const store = await dumpStorage(page)
    expect(store['sm_admin_session'], '坏令牌没被清掉 ⇒ 每次刷新都白打一次 verifyKey').toBeUndefined()
  })

  test('密钥原文路径仍然可用（旧客户端零迁移）', async ({ page }) => {
    await page.goto('/#/admin')
    await page.evaluate((k) => sessionStorage.setItem('sm_admin_session', k), KEY)
    await page.reload()
    await expect(page.getByLabel('管理密钥'), '原文密钥被拒 ⇒ 迁移口径把旧部署挡在门外').toHaveCount(0)
  })

  test('密码错误时不给令牌，且错误文案照实回显', async ({ page }) => {
    await page.goto('/#/admin')
    const input = page.getByLabel('管理密钥')
    await input.fill('definitely-wrong-key')
    await page.getByRole('button', { name: '进入后台' }).click()
    await expect(page.getByRole('alert')).toContainText('认证失败')
    const store = await dumpStorage(page)
    expect(store['sm_admin_session']).toBeUndefined()
  })
})
