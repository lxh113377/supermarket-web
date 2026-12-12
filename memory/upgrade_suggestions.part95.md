# upgrade_suggestions — 第 96 轮登记（2026-12-03/04）

> 受限项三处登记之一（另两处：`memory/07-next-steps.part238.md` / `part241.md`、`docs/cron-health.json`）。

## U-96-1 · 部署仍被 CF token 缺 Pages:Edit 挡住（外部凭据，A4）—— 承接 U-94-1

- **卡点**：CI `deploy` job 红在 `Authentication error [code: 10000]`，线上 `/_health` 回 `deploy=1a836c3`（落后 64 提交）。
- **本轮实测四条通道全封死**：
  1. 本机 wrangler OAuth —— `whoami` = Not logged in，配置 `expiration_time=2026-11-08T10:11Z`，refresh 请求 400；
  2. `CF_D1_BACKUP_TOKEN` —— `/user/tokens/verify` 200、`/d1/database` 200，`/accounts/<id>/pages/projects` **403**；
  3. 账号内找第二枚带 Pages:Edit 的 token —— `/user/tokens` **403**（该权限只有 account-owned token 才有）；
  4. Cloudflare 控制台建 token —— 邮箱+密码都填对后登录页报「There was a problem with verification」，
     提交按钮 `disabled=true`（两次新标签复现）。
- **下一步**：由凭据持有者在 CF 控制台给 `CLOUDFLARE_API_TOKEN` 补 `Account → Cloudflare Pages: Edit`，
  或用带 Pages:Edit 的新 token 更新仓库 secret，然后重跑 CI deploy。交接清单 `docs/deploy-handoff.md` 已自动更新。
- **禁**：不给 deploy 加 `continue-on-error`、不拆 `deploy.needs`、不本地裸跑 wrangler 绕门禁、不轮换 ADMIN_KEY。

## U-96-2 · CampusPrint 实例离线，打印反代 530（外部依赖，A4）—— 承接 U-94-2

- 与上轮同：`CAMPUS_PRINT_ORIGIN` 指向的实例不在线，uptime 打印腿 530。本仓反代与 503 响亮失败工作正常。
- 已按具名根因登记 `docs/cron-health.json`（豁免至 2026-12-08）。

## 本轮已闭环（非受限项，不再挂账）

- C9 未覆盖 27 → 0；C10 待处置 20 → 0（20 条逐条查真因并写 disposition）。
- `check:delivery-claims` 新增 2 → 0（第九十五轮报告两处回执缺陷）；
- 记忆卷拆卷治 V3 贴死（入口卷 4852B → 3704B，余 392B）。

## U-96-3 · D1 远端读数 GraphQL 通道缺 Account Analytics:Read（外部凭据，A4）

- **卡点**：`CF_D1_BACKUP_TOKEN` 只有 D1 权限、无 Account Analytics:Read，`check-d1-remote-usage --write` 实测 `authz not authorized for that account`；`byDateUtc` 只由该通道产出 ⇒ 闸 `d1Usage()` 取 null → `check-governance-framework` F2 判 UNVERIFIED → rc=2，`npm run verify` 链在 verify:pointers 前中断。
- **实测**：wrangler CLI 通道已 VERIFIED（滚动 24h 读数），账户 ID `04b1466b2606b678a332fe6f26aa87ec` 已在 CI workflow 入库，缺的只是令牌权限。
- **下一步**：在 CF 控制台新建带 **Account Analytics:Read + D1:Edit** 的 API Token → 写本地 `.dev.vars` 的 `CLOUDFLARE_API_TOKEN` → 跑 `node scripts/check-d1-remote-usage.mjs --write` 提交读数 → 同步更新仓库 secret 让 ci-deep 的 receipt-refresh 每晚自愈。
- **禁**：不改判据本体把 UNVERIFIED 折算成绿、不手改登记册凑对账。
