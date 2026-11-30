# upgrade_suggestions — 第 93 轮登记（2026-11-30）

> 只是「受限项三处登记」的其中一处（另两处：`07-next-steps.part209.md` 与 `meta/backlog` 口径的本仓对应卷）。
> 本仓没有独立的 defect_tracking 文件，受限项按项目既有习惯落在 memory/07 系与 docs/ 面。

## U-93-1 · 给 CLOUDFLARE_API_TOKEN 补 Pages: Edit（外部凭据，A4）

- **卡点**：CI `deploy` job 报 `Authentication error [code: 10000]`；
  `GET /accounts/04b1466b2606b678a332fe6f26aa87ec/pages/projects/supermarket-web` 用该 token = 403。
- **实测**（2026-11-30）：
  - 仓库 secret `CLOUDFLARE_API_TOKEN` 更新于 2026-11-30T15:46Z（为修 A11 换的，带 Analytics:Read）；
  - 本机 `.dev.vars` 的 `CF_D1_BACKUP_TOKEN`：`/user/tokens/verify` = 200，同 Pages 接口 = 403；
  - 即**两枚 token 都缺 Pages: Edit**，与代码无关。
- **影响面**：pages.dev 的管理端 + Functions 未更新（线上仍 `deploy=1a836c3`，`check-live-shape` L3 STALE）；
  **顾客端 github.io 不受影响，已按每一笔部署**（dispatch run 46473513548 / 46474547727 均 success）。
- **下一步**（任选其一，都需 CF 控制台，agent 无法代做）：
  1. 给现有 token 补 `Account → Cloudflare Pages: Edit`；
  2. 另建一枚仅 Pages 权限的 token，更新仓库 secret `CLOUDFLARE_API_TOKEN`。
  之后 re-run `CI` 的 deploy job 或 push 一次即可自动部署。
- **禁**：不要为了让它变绿而给 deploy 加 `continue-on-error`，也不要改成"跳过部署仍算成功"——
  那会把"没部署"洗成"部署过"。

## U-93-2 · report:live-perf 的历史批次越线需要复核（判据侧）

- **卡点**：`npm run report:live-perf` verdict=RED，越线 5 条全部是跨日旧批次
  （admin/t1355 SI 8104.8>7000、admin/t1806 SRT 567>450、customer/t1903 SI 12100.6>7000、
  customer/t1903 SRT 1048.4>450、customer/t2359 SRT 468>450）。
- **实测**：本轮 r93b / r93c / r93d 共九份新样本**无一越线**（FCP≤3000 / LCP≤4500 / TBT≤450 / CLS≤0.1）。
- **下一步**：按名册既有口径「多批中位数是否稳定越线」复核这几条，再决定调线还是查因。
  **禁**拿单批中位数直接改线（那是把噪声写成缺陷）。

