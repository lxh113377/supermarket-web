# upgrade_suggestions — 第 94 轮登记（2026-12-01）

> 受限项三处登记的其中一处（另两处：`memory/07-next-steps.part212.md` / `part213.md` / `part214.md`，以及本卷）。
> 本仓没有独立 defect_tracking 文件，按既有习惯落在 memory/07 系与本卷。

## U-94-1 · 给 CLOUDFLARE_API_TOKEN 补 Pages: Edit（外部凭据，A4）—— U-93-1 仍未闭环

- **卡点**：本夜 46676602447 的 deploy job 仍 `Authentication error [code: 10000]`，
  日志原文 `Failed to automatically retrieve account IDs for the logged in user`（token 权限缺 Pages:Edit）。
- **实测（2026-12-01 本轮）**：CI gates/visual/e2e/e2e-cloud-stub 四个 job 全绿、**只有 deploy 红**
  ⇒ 非代码问题；本机 `npx wrangler whoami` = `Not logged in ... auth token has expired`（本地 OAuth 也不能代跑）。
- **下一步**：CF 控制台给 token 补 `Account → Cloudflare Pages: Edit`，或另建仅 Pages 权限的 token 更新仓库 secret；
  之后 push 一次即自动部署（禁 `continue-on-error`、禁"跳过部署算成功"）。

## U-94-2 · CampusPrint 服务离线，打印反代 530（外部依赖，A4）

- **卡点**：本机 `node scripts/uptime-check.mjs` 唯一红 =
  `打印后端反代 HTTP 530（静态面可看但下单链路断：查 CAMPUS_PRINT_ORIGIN 与那台 CampusPrint 服务是否在线）`。
- **实测**：`/_health` ok、管理端/顾客端 200、管理密钥禁令复验通过（唯一值 code 0 role admin / 错值 401）、
  静态打印页 200；即**本仓反代与 503 响亮失败都工作正常**，断的是上游那台实例。
- **下一步**：把 CampusPrint 实例拉起来（本机未检出该仓，`vendor/CampusPrint-V1` 里无 `.env` 与 `backend/server.js`）；
  实例恢复后该腿自动转绿。已按具名根因登记 `docs/cron-health.json`（uptime.yml 豁免至 2026-12-08）。

## U-94-3 · cdtoken 面板无 Pages 权限这件事本身

- 与 U-94-1 同源，单列以示"换 token 不是一劳永逸"：本仓 `CLOUDFLARE_API_TOKEN` 在 2026-11-30 换过一枚
  （为修 A11 的 Analytics:Read），**换过之后 Pages 仍然 403** ⇒ 下一次建 token 时权限清单要一次给全。
