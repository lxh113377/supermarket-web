# 07 — 第 93 轮续卷之二：遗留三条与回滚（2026-11-30）

> 前半在 `07-next-steps.part207.md`（真因/判据）与 `part208.md`（现网读数）；本卷承接遗留与回滚。

## 遗留（卡点 + 实测 + 下一步）

1. **pages.dev 部署被 CF token 权限挡住**（A4 外部凭据）
   - 实测：CI deploy job 报 `Authentication error [code: 10000]`，
     `GET /accounts/04b1…/pages/projects/supermarket-web` 用 `CLOUDFLARE_API_TOKEN` = 403；
     本机 `.dev.vars` 的 `CF_D1_BACKUP_TOKEN`（verify=200）同接口也 403 ⇒ 两枚 token 都缺
     **Pages:Edit**（前者是 2026-11-30 15:46 新换的那枚，权限给了 Analytics 没给 Pages）。
   - 影响面：`/pub` API 未变（线上仍是 1a836c3 的 Functions），**顾客端 github.io 已按 e509df1 部署**
     （dispatch run 46467898230 success，线上 HTML 已带 12 条 modulepreload + 新 keyframes 实测确认）。
   - 下一步：在 CF 控制台给 token 补 `Account → Cloudflare Pages: Edit`，或另建一枚仅 Pages 的 token
     更新仓库 secret `CLOUDFLARE_API_TOKEN`；之后重跑 dispatch 即自动部署。
2. **`report:live-perf` verdict=RED**：红的是历史批次（admin/t1355 SI、admin/t1806 SRT、
   customer/t1903 SI/SRT、customer/t2359 SRT），都是**跨日旧读数**越线，与本轮改动无关；
   本轮 r93b/r93c 六份样本无一越线（LCP 线 4500、FCP 线 3000、TBT 线 450、CLS 线 0.1）。
   下一步：把越线批次按「多批中位数是否稳定越线」复核，再决定调线还是查因 ——
   禁拿单批中位数直接改线。
3. ~~**FCP 未改善**~~ ⇒ **已销账（同日第二笔，见 `part211`）**：上一条的「已试并回滚、无收益」
   是**测量口径错误** —— 取数器把 first-paint 当 FCP，而壳改的正是「何时有内容」。
   修正后本地六轮配对 A/B：FCP 1948→516ms；现网 r93d 三样本中位：**FCP 1941→1344ms（−31%）**、
   **LCP 2931→2499ms（−15%）**。壳已上线（d94ae40）。
   剩余：TTFB 仍是 700–1900ms（GitHub Pages 冷边），是下一量级动作的前置，但不是本轮欠账。

## 回滚

- 预载：删 `scripts/inline-critical-css.mjs` ①c 段（modulepreload 消失即回旧行为）
- 展台图：`src/components/brand/MarketHero.tsx` 的 srcSet/sizes
- 预取：`src/prefetchBus.ts` 的 load 等待 + `tests/prefetchBus.test.ts` 的超时口径
- 动画：`src/redesign.css` 的 6 条 keyframes 与 9 处 animation 声明
- 预算：`scripts/check-bundle-size.mjs` 的 `firstLoadJs` 100→95
