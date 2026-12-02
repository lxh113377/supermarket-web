# 07 — 第 95 轮续卷：spec 登记册 + 变异还原守卫

> 承接 `part231`（假 flake 判据）。本卷两件：给 spec 文件立账，以及修一个踩了 4 次的手上坑。

## 一、spec 登记册：两个取数面，缺一有一种漏法

已有 `actionCoverage` 回答「**哪个 action** 被验了」，防「某条业务路径没人验」。
但它管不到「**哪个 spec 文件**在验什么」—— 本轮之前 7 个 spec 全靠我记得。

新增判据三条：

| 判据 | 治什么 |
|---|---|
| 分母非空 | 零分母通过 |
| 双向对账 | 漏登记 / 幽灵登记 |
| 每行必须写清「验什么」 | 占位式登记（长度下限 + 反 TODO） |

变异：塞一个 `zz-ghost.spec.ts` ⇒「这些 spec 在磁盘上但没登记」；
登记册加一行不存在的文件 ⇒「登记了不存在的 spec」。

## 二、踩了 4 次的坑：变异还原丢末行换行

**根因**：`read` 返回按行切分的数组，`join('\n')` 重建时**丢末行换行**。
于是每次「还原」都在工作树留下 `\ No newline at end of file` 的假 diff。

被污染过 4 次：`orders.js` / `products.js` / `reviews.js` / `docCommands.test.js`。
**每次都是靠偶然 `git diff` 发现**——说明这不是手误，是没有工具。

新增 `scripts/mutation-guard.mjs`：

```
node scripts/mutation-guard.mjs snapshot <文件...>   # 变异前记 sha256
node scripts/mutation-guard.mjs verify              # 还原后逐个比对
```

实测：丢一个末行换行 ⇒ FAIL rc=1 并指出该文件；补回 ⇒ PASS。

为什么不用 `git diff` 判：变异脚本要能对**未提交的工作树改动**做验证，
`git diff` 会把这些改动一起算进去，分不清「变异残留」与「本来就有的改动」。

## 三、接新入口时被三条既有判据各拦一次

| 判据 | 报什么 | 说明 |
|---|---|---|
| `head-closure` H2 | 链上引用但 git 不跟踪 | 漏 `git add` |
| `cli-entrypoints` G2 | 未登记缺口 | 新脚本没进登记册 |
| `eol` E7 | `package.json` / `cli-entrypoints.md` 丢末行换行 | **正是新工具要治的病，被旧判据先抓到** |

第三条有点讽刺但很有价值：我写工具去治「丢末行换行」，
结果在同一轮里**自己又丢了两处**，是旧判据抓到的。
说明判据比工具更可靠——工具要人记得用，判据不用。
