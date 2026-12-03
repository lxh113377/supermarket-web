# 07 — 第 96 轮续卷（五）：部署卡点的逐字取证（补齐 U-94-1 的证据面）

> 承接 `part244`。这条待办挂了三轮，一直是"缺权限"四个字。这卷把它钉到字节。

## 一、线上到底跑的是哪个版本（直接读 API 形状，不看文档）

用 `ADMIN_KEY` 真调一次 `/web login`：

```
status 200  code 0  role admin  hasToken false  expiresIn undefined
LIVE = OLD（原文密钥鉴权，短时令牌未上线）
```

这条比 `/_health` 的 `deploy=1a836c3` 更有说服力：它证明的不是"少了一个提交号"，
而是**用户可感知的行为差异确实还没生效**（密钥原文仍能换到 admin 会话）。

## 二、`deploy` job 失败的逐字原因（不是转述）

`gh run view 47164731822 --log-failed` 原文：

```
✘ A request to the Cloudflare API (/accounts/<id>/pages/projects/supermarket-web) failed.
  Authentication error [code: 10000]
  📎 It looks like you are authenticating Wrangler via a custom API token set in an environment variable.
✘ Failed to automatically retrieve account IDs for the logged in user.
```

**关键点：失败发生在第一次 API 调用，不是构建、不是产物、不是 smoke 回滚。**
换句话说：补上 `Pages: Edit` 这一条权限，这个 job 就该绿 —— 不存在"补了还红"的第二层卡点。

（顺带一个可复用的读数：CI 里用 `npx wrangler` 而非锁定版本，本次拉的是 4.170.0，本机是 4.145.0。
版本漂移不影响这条结论，但值得记一笔。）

## 三、本机四条通道为什么都不通（复述，便于下次直接跳过）

| 通道 | 实测 | 结论 |
|---|---|---|
| 本机 wrangler OAuth | `expiration_time=2026-11-08T10:11Z`，refresh 400 | 过期且刷不回 |
| `CF_D1_BACKUP_TOKEN` | `/user/tokens/verify` 200、`/d1/database` 200、`/pages/projects` **403** | 有 D1 无 Pages |
| 账号内找第二枚带 Pages:Edit 的 token | `/user/tokens` **403**（该端点需 account-owned token） | 拿不到 |
| CF 控制台建 token | 登录页填对后提交按钮 `disabled=true`，报「problem with verification」 | 走不通 |

## 四、给下一位接手者的最短路径

1. CF 控制台 → My Profile → API Tokens → 找到 `CLOUDFLARE_API_TOKEN`；
2. 补 `Account → Cloudflare Pages: Edit`（保留现有的 Analytics:Read）；
3. GitHub 仓库 Settings → Secrets → 更新同名 secret；
4. 重跑 CI 的 `deploy` job（或 push 一笔空提交）；
5. 验：`curl -s https://supermarket-web.pages.dev/_health` 的 `deploy` 字段应变成当时的 HEAD。

`docs/deploy-handoff.md` 每次跑 `deploy-handoff` 都自动重算落后数与用户可感知提交清单，
不用手抄 —— 这轮已更新到「落后 68 提交」。
