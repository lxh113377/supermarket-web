import { defineConfig } from '@playwright/test'

/**
 * 「真后端 + 真浏览器」验收配置（第 95 轮）。
 *
 * 与另外三个配置的分工，别混：
 *   playwright.config.ts        → dev server + 演示模式（无密钥、无图表分支）
 *   playwright.visual.config.ts → 生产构建 + 几何布局断言
 *   playwright.stub.config.ts   → 生产构建 + 云端模式 + **手写假响应**
 *   本文件                       → 生产构建 + 云端模式 + **真 backend.js + 内存 D1**
 *
 * 为什么要多这一层（一手动因）：第 95 轮把管理端会话从「存密钥原文」改成「存短时令牌」，
 * 而当时只有单测覆盖 —— 单测能证明 resolveRoleAsync 判得对，证明不了**浏览器里真的把令牌
 * 存进了 sessionStorage、且密钥原文确实没落盘**。假桩也证明不了：它的 login 响应是人手抄的。
 * 这一层验的是那条链本身：真后端签发 → 浏览器存 → 刷新续登 → 篡改即被拒。
 */
const PORT = 5183
const BASE = `http://127.0.0.1:${PORT}`

export default defineConfig({
  testDir: 'tests/e2e-real',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'list' : 'line',
  outputDir: 'playwright-report-real',
  use: {
    baseURL: BASE,
    viewport: { width: 1440, height: 900 },
    actionTimeout: 10_000,
    trace: 'off',
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: {
    // 产物自建：dist-real 是 gitignored 的派生件。IS_CLOUD 由 VITE_CB_API_BASE 决定，
    // 必须在上构建时注入 —— 否则构建出的是演示模式，整个文件扫的都是本地假数据（假绿）。
    // 环境变量由本进程注入（webServer.command 继承 process.env）：vite 构建时把它们烤进产物。
    // 没有 cross-env 依赖，也不用新增 env 文件（那个路径被安全网判敏感，见 vite.config.real.js 注释）。
    // --fixture=reviews,orders,promotions：db/seed.sql 的 promotions / orders / reviews 三表实测全 0 行，
    // 且本仓没有 createPromotion 这个 action ⇒ 不加夹具的话这些域的读/写路径在 HTTP 层没有对象可测。
    // 夹具只写内存库，不碰任何盘上的种子（边界见 local-real-backend.mjs 的 FIXTURES 注释）。
    command: `npx vite build --config vite.config.real.js --outDir dist-real --emptyOutDir && node scripts/local-real-backend.mjs --dir dist-real --port ${PORT} --fixture=reviews,orders,promotions,recalc`,
    env: {
      VITE_CB_API_BASE: '/web',
      VITE_CB_PUBLIC_API_BASE: '/pub',
      // 每次运行给一个不同的客户端 IP ⇒ 限流桶互不干扰。
      // 为什么不放宽 RATE_LOGIN：那是生产防爆破阈值，为测试放宽＝用测试改产品。
      // 为什么不减少登录次数：spec 越多越撞，「少测一次登录」本身就在削弱覆盖。
      // 正确语义是「一台桩 = 一个短命测试环境」，给它自己的桶。
      REAL_STUB_CLIENT_IP: '127.0.0.' + (100 + Math.floor(Math.random() * 100)),
    },
    url: BASE,
    reuseExistingServer: false,
    timeout: 180_000,
  },
})
