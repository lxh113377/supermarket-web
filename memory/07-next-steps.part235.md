# 07 — 第 95 轮续卷：人读版 API 文档漂移检查

> 承接 `part234`（变异收尾守卫）。本卷补三份 API 面里唯一没有判据的那一份。

## 三份 API 面，只有两份有漂移判据

| 面 | 判据 |
|---|---|
| `api-contract.json` | `verify:contract` |
| `openapi.json` | `verify:openapi` |
| **`docs/API.md`** | **无** ← 本卷补 |

实测 `docs/API.md` 停在 2026-10-22，而 `gen-api-doc.mjs` 每次运行都写当天日期。
跨天不重跑就静默过期，**没有任何东西会报**。

## 口径：忽略天生易变的字段

借 `check-doc-commands.mjs` 的 `observed_utc` 惯例：

```
> 生成时间：2026-10-22 ｜ 契约版本：1 ｜ 源：...
        ↓ 归一化
> 生成时间：<DATE> ｜ 契约版本：1 ｜ 源：...
```

**其余逐字节比**。这样既能抓到「契约变了但没重生成」，又不会因今天日期变了假红。

## 四条自证

| 变异 | 结果 |
|---|---|
| 删掉目标文件 | rc=2 不判绿 |
| 篡改正文 | rc=1 且点名第一处差异在第几行 |
| **只改日期到 2099-01-01** | 必须仍绿（否则归一化空转） |
| 清场后重新跑 | 必须变绿（防恒红 + 防测试改坏文件） |

## 一次自我事故：整文件重写把 1042 行截断成 812 行

给 `tests/ciWorkflow.test.ts` 插一行时，我用 read 的按行数组重建整文件，
结果文件被截断，解析报 `Unterminated multiline comment`。

改用 `edit` 精确插入后：**2 行 diff、43 条测试全绿**。

> 这与「变异还原丢末行换行」是**同一个病根**：`read` 返回按行数组，`join('\n')` 重建整文件。
> 上次丢的是末行换行，这次直接丢了 230 行 —— 只是程度不同。
> **能 edit 就别整文件重写。**

## 接线是核过的

CI gates 加了 `API doc drift check (docs/API.md)`，同时把步骤名写进
`tests/ciWorkflow.test.ts` 的 `REQUIRED_STEPS` —— 接线本身由判据守着，不靠人肉 grep。

- **接线三连红，全部是既有判据抓到的**：① `head-closure` H2「链上引用但 git 不跟踪」⇒ 新脚本要先 `git add`；② `cli-entrypoints` G9「派生风险 33 ⇄ 登记 32」⇒ 新入口要进风险分类表（`writes-artifacts`，并写清测试里的备份/还原护栏）；③ **`check-gate-parity`「CI 有一步、本地三条链连基命令都没有」** ⇒ 光把别名加进 `package.json` 不够，还得把 `npm run verify:api-doc` 接进本地 `verify` 聚合链。三条都是**接新判据时最容易漏的配套动作**，而它们各自有判据守着 —— 又一次印证「判据比人记得准」。另补两处末行换行（CI yaml / 新脚本），EOL E7 抓到。

> 还有一条更值钱的：**CI 里加了 step ≠ 本地能复现**。check-gate-parity 要求 CI ⊆ 本地链，新别名不进 verify 聚合链就是半成品。
