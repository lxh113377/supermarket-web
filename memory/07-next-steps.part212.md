# 07 — 第 94 轮：备份链六周红治愈 + 依赖审计阻断腿（2026-12-01）

> 主卷指针见 `07-next-steps.md` 同名节；本卷是逐字细节与回执。

## ① D1 Local Backup Weekly 六次 scheduled run 全红 —— 取数面两处缺口

- **一手证据**：`gh run list --workflow d1-local-backup.yml` 实测 6 次全 failure
  （2026-10-26 / 11-03 / 11-10 / 11-17 / 11-24 / 12-01），每次日志同句：
  `[d1-local-backup] BACKUP_PASSPHRASE 不在 <repo>/.dev.vars（读到 空/不存在）⇒ 拒明文落盘`。
- **根因不是凭据没配**（仓库 secret `BACKUP_PASSPHRASE` 自 2026-10-29 在册，`gh secret list` 实测）：
  ① workflow 把口令注入成**环境变量**，脚本却只 `readFileSync(.dev.vars)` ⇒ CI 永远读不到；
  ② 导出口只走 `wrangler d1 export --remote`（OAuth），而 CI 无 OAuth ⇒ 必然失败。
  两处叠在一起，红得"看起来像设计如此的 fail-closed"，于是六周没人动。
- **修法**：口令取「进程环境优先，其次 .dev.vars」（抄同链 `backup-print-data.mjs` 的既有口径，不发明第三套）；
  `CLOUDFLARE_API_TOKEN`+`ACCOUNT_ID`+`D1_DATABASE_ID` 齐时改走 `backup-d1-rest.mjs`（只带 D1:Read 就能导）；
  两通道**不自动回退**；新增 `--preflight`（只验口令与通道，导出前 exit 0）。
- **验证（真跑，不是推演）**：`gh workflow run d1-local-backup.yml` → run 46673949373 success，
  日志原文 `preflight OK ｜口令=有（env）｜导出通道=rest`，产物 `d1-local-backup-7` = 2,612,575B
  （`2611554B → 2611603B` AES-256-GCM 往返逐字节相等）。
- **判据**：新增 `tests/d1LocalBackup.test.js` 三条子进程夹具（两处皆无仍 rc=2 / 只给 env 即过门 / 口令不落日志），
  该入口移出 `docs/cli-entrypoints.md` 已知缺口表 ⇒ `verify:entrypoints` 14/14（G2 15/15）。
- **顺带修好一处文档腐坏**：`docs/cli-entrypoints.md` 的 `print-tunnel.mjs` 行被从中间截断、
  后半段错拼进 `d1-local-backup.mjs` 行尾（自 `bbfd917` 起就在），已从 `bbfd917^` 取回原文逐字复原。
- **回滚**：还原脚本到只读 `.dev.vars`、删夹具、workflow 去掉三个 env。

> 本轮第二件事（CI 依赖审计 high 阻断腿）与 live-perf 越线复核 → `07-next-steps.part213.md`。
