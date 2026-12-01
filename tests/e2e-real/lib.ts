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

/** 按文件分配桶：同一个 spec 共用一桶（共享登录态），不同 spec 互不干扰。 */
export function bucketOf(label: string): string {
  // 简单确定性散列：同一 label 永远同一桶，跨进程/跨运行稳定。
  let h = 0
  for (let i = 0; i < label.length; i += 1) h = (h * 31 + label.charCodeAt(i)) % 200
  return '127.0.0.' + (100 + h)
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
