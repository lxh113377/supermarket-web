import type { Page } from '@playwright/test'

/**
 * 真后端验收台的公共辅助（第 95 轮续）。
 *
 * 抽出来的唯一理由是**限流桶隔离**：三个 spec 共 19 条用例、合计 8 次以上真 login，
 * 而 `rate:login` 是 60s / 5 次（生产防爆破阈值，**不为测试放宽**）。
 * 本机没有 Cloudflare 边缘层，所以这里显式给每条请求一个 `cf-connecting-ip`，
 * 让不同 spec 落进不同的桶 —— 语义上等于「一台桩 = 一个短命测试环境」。
 *
 * 为什么不用环境变量注入：实测 `webServer.env` 在本机 Playwright 版本下没透传到子进程
 * （stub 里打印的桶键始终是默认值）；而请求头是**请求自身**的属性，不依赖进程边界，更可靠。
 */

export const BASE = 'http://127.0.0.1:5183'

/**
 * 桶键：**显式分配**，不用散列。
 *
 * 为什么不用散列（一手教训）：
 *   ① 第一版 `100 + h`（h ∈ [0,200)）会算出 276 / 290 这种**非法 IP** ⇒ 服务端拒或归一化 ⇒ 多 spec 塌进同桶；
 *   ② 改成合法范围后仍**偶发碰撞** ⇒ 现象是"某个 spec 偶发登录失败"，看着像 flake，实际是桶键撞了。
 *   散列的碰撞概率在小样本里并不低（6 个标签就撞过一次），而这个场景**根本不需要散列**：
 *   标签是有限的、可枚举的，直接查表最稳。
 *
 * 加了新 spec 就在这里加一行，并保证 IP 不同 —— 冲突一眼可见，不用验算哈希。
 */
const BUCKETS: Record<string, string> = {
  action_coverage: '127.0.0.31',
  batch_delete: '127.0.0.32',
  business_chain: '127.0.0.33',
  crud: '127.0.0.34',
  excluded_pressure: '127.0.0.35',
  recalc_boundary: '127.0.0.36',
}

export function bucketOf(label: string): string {
  const ip = BUCKETS[label]
  // 未登记的标签必须响亮地失败：静默回落到默认 IP 会让新 spec 悄悄与别人共桶，
  // 然后以"偶发 flake"的形态出现 —— 那是本仓反复治的那种"没报错但也没生效"。
  if (!ip) {
    throw new Error(
      `bucketOf: 未登记的桶标签 "${label}" ⇒ 请在 tests/e2e-real/lib.ts 的 BUCKETS 里加一行（IP 不得与在册重复）。在册：${Object.keys(BUCKETS).join(', ')}`,
    )
  }
  return ip
}

/** 从浏览器上下文发 POST —— 真 origin / 真 fetch / 真编码。 */
export async function call(page: Page, side: '/web' | '/pub', body: Record<string, unknown>, bucket: string) {
  // 必须先站到站点上：about:blank 的 origin 是 'null'，此时对 127.0.0.1 发 fetch 会直接失败。
  if (!page.url().startsWith(BASE)) await page.goto('/#/admin')
  return page.evaluate(async ([side, body, bucket]) => {
    const r = await fetch('http://127.0.0.1:5183' + (side as string), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': bucket as string },
      body: JSON.stringify(body),
    })
    return r.json()
  }, [side, body, bucket] as const)
}
/**
 * 标准登录：**走 API 直调**，不走 UI 表单。
 *
 * 为什么必须这样（本轮一手教训）：
 *   各 spec 原来自行 `page.goto('/#/admin')` + 填表点按钮 ⇒ 那是**浏览器导航请求**，
 *   而 `CF-Connecting-IP` 只能由 `page.evaluate` 里的 fetch 手动带 ⇒ 表单登录永远落进
 *   桩的默认桶 `127.0.0.1`。于是 7 个 spec 全挤同一个 rate:login 桶（60s/5 次），
 *   第 6 个必被限流 —— 现象是「后台页签没出现」，看着像 flake，实际是桶没分开。
 *   会话令牌用例（session-token.spec.ts）**刻意**保留走表单，因为它要验的正是表单那条链。
 */
export async function loginVia(page: Page, bucket: string, adminKey: string): Promise<string> {
  const r = await call(page, '/web', { action: 'login', adminKey }, bucket) as {
    code: number; data?: { token?: string }; message?: string
  }
  if (r.code !== 0 || !r.data?.token) {
    throw new Error('loginVia 失败：' + (r.message || 'no token'))
  }
  // 写进会话存储，让页面后续的 AdminGuard 续登走同一个令牌
  await page.evaluate((tk) => sessionStorage.setItem('sm_admin_session', tk), r.data.token)
  return r.data.token
}
