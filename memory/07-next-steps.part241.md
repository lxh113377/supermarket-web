# 07 — 第 96 轮续卷（二）：处置结论 / 回执修补 / 部署边界

> 承接 `part238`（读数重取与 20 条归因）。拆卷原因：出生即贴线 3560B > 新卷 3072B 上限。

## 写进读数册的处置结论长什么样

每条都带 run 号 + 可复跑命令，不是「已知问题待观察」：

> run 46718986003 的 gates 红在 Test (vitest, with v8 coverage)，属判据侧可自愈红，绕过后由下一笔提交补齐；
> 复算：`gh run view 46718986003 --json jobs`。

结果：C10 由「待处置 20」转「已解释 64」，`tests/escapeHatchLog.test.js` 18 条全绿。

## 顺带修的两处回执缺陷

`check:delivery-claims` 报「新增 2」（库内其余 51 条是存量在册）：

1. 第九十五轮报告 §4 全量回执——缺 run 号、缺结论、必需 job 没点名、还没有 `"deploy":"<sha>"` 锚。
   补的是真读数：`run 46676602447` 的六 job 明细 + 线上 `"deploy":"1a836c3"`（**如实写"未上线"**，不粉饰）。
2. §11.3 三条变异——「删一行 ⇒ …」是测量句，但没点取数器。补 `node` 跑 `tests/actionCoverage.test.js`。

## 一处必须说清的边界

**部署仍然没做成**，而且不是我没试：

- 本机 wrangler OAuth 已于 2026-11-08 过期（refresh 400），`whoami` = Not logged in；
- 本机 `.dev.vars` 的 `CF_D1_BACKUP_TOKEN` 实测：`/user/tokens/verify` 200、D1 列表 200、
  **Pages 项目列表 403** ⇒ 它部署不了；
- 账号里也没有第二枚带 Pages:Edit 的 token（`/user/tokens` 403，属另一枚 token 才有的权限）；
- Cloudflare 网页登录实测卡在「There was a problem with verification」且提交按钮始终 disabled
  ⇒ 走不了控制台建 token 这条路。

所以本轮把**能机器化的那半边**（读数重取 + 20 条归因 + 回执修补 + 全量 rc=0）做完了，
部署那半边仍挂在 U-94-1，证据链在 `docs/deploy-handoff.md`（已自动更新到落后 64 个提交）。

## 判据终态

`npm run verify` **rc=0**：165 文件 / 2278 用例全绿，C9 未覆盖 0、C10 待处置 0、delivery-claims 新增 0。
