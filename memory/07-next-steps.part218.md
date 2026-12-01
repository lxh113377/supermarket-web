# 07 — 第 95 轮续卷：判据清单与回滚

> 承接 `07-next-steps.part215.md`（动机/改法/取舍）。

## 判据（本轮真跑）

新增 `tests/adminSessionToken.test.js` 10 条，锁的是**判据的四条性质**而不是"能签发"：
① 正例签发/验签；② 篡改 role ⇒ 验签失败（证明签名覆盖 payload，不是只覆盖时间）；③ 过期 ⇒ null；
④ 空串/旧原文/段数不对/签名乱写 ⇒ 一律 null；⑤ 换 SESSION_SECRET ⇒ 旧令牌立刻失效（可单独轮换）；
⑥ 接线断言：`handleAdmin(login)` 真带 token、该 token 真能过鉴权、篡改后真被拒。

前端侧改了两处断言口径并按新语义补三条：令牌入 `sm_admin_session`、**原文不落任何存储**、
旧部署（服务端没签发）只留内存且刷新即失、遗留 `sm_admin_key` 被清除。

全量：`vitest` **154 文件全绿**（新增本条）｜`verify:backend` 212/0｜`verify:response` 47 条形状一致（login 多了 data.token，已 `--write` 入册）｜
`check:action-authz` 10/10｜双 tsc 0｜oxlint 0｜`verify:env` 17 变量双向对账（`SESSION_SECRET` 已登记）。

## 回滚

还原 `functions/lib/security.js` 的令牌三函数与 `resolveRoleAsync`、`backend.js` 回到同步 `checkAuth/resolveRole`、
`src/api/client.ts` 回到 `sm_admin_key` 原文存储、删 `tests/adminSessionToken.test.js`。单笔可回滚，无数据迁移。
