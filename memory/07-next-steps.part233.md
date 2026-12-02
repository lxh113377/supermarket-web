# 07 — 第 95 轮续卷：三面交叉对账

> 承接 `part232`（spec 登记册 + 变异守卫）。四份判据都在，但**互不知情**——本卷补那条缝。

## 缝在哪

| 判据 | 守什么 |
|---|---|
| `actionCoverage` | 契约 action ⇄ 登记册三档 |
| `e2eSpecRegistry` | 磁盘 spec ⇄ 登记册 spec 表 |
| `e2eLoginBuckets` | spec 登录路径是否带桶键 |
| `mutation-guard` | 变异还原是否干净 |

**没人保证**：「登记册说 covered 的 action，真的出现在某个**已登记**的 spec 里」。

`actionCoverage` 扫的是全部 `*.spec.ts`，不区分登记与否。
⇒ 一个未登记的野 spec 可以悄悄替某个 action 顶包，**两份台账各自都绿**。

## 五条判据

| 判据 | 治什么 |
|---|---|
| 分母非空 | 零分母通过 |
| 登记册 spec 必须在磁盘上 | 幽灵 spec |
| covered 的 action 必须在**已登记** spec 里 | 野 spec 顶包 |
| 未登记的 spec 不许带 action 调用 | 同一件事的预防面 |
| covered-by-ui 不许在 spec 里出现 | 分类错位（应升 covered） |

## 三条变异

| 变异 | 报什么 |
|---|---|
| 塞一个带 `action:` 的未登记 spec | 未登记的 spec 不许携带 action 调用 |
| 换掉 `batchDeleteProducts` 字面量 | 被登记为 covered 但只在未登记的 spec 里出现 |
| 给 covered-by-ui 档塞 `getProducts` | 应升进 covered |

## 一个我自己踩的坑（关于「工具 vs 判据」）

这轮改文件时**又丢了一次末行换行**（`docs/e2e-action-coverage.md` / `batch-delete.spec.ts`）
—— 正是上一轮 `mutation-guard` 要治的病。

这次是 `git status` 先报出来的，不是工具。补上即净。

> 再次说明：**判据比工具可靠**。工具要人记得用，判据不用。
> 上一轮我写守卫工具时在同一轮里丢了两处，被 `eol` 判据抓到；
> 这一轮我明明有工具了，还是先被 `git status` 抓到 —— 因为**我不会每次都想起先跑 snapshot**。

## 结果

e2e 相关四份判据共 **27 条**全绿；oxlint 0；eol GREEN、cli-legs GREEN。
