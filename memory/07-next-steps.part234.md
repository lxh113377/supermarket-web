# 07 — 第 95 轮续卷：变异试验收尾清场守卫

> 承接 `part233`（三面交叉对账）。上一卷末尾记了个尾巴：「变异试验要记得收尾清场，这也该机器化」——本卷做掉。

## 手工收尾漏了 5 次

| # | 漏的是什么 | 次数 | 谁抓到 |
|---|---|---|---|
| ① | 还原源码丢末行换行 | 4 | `verify:eol` 的 E7（全抓到） |
| ② | 仓根留 `*.spec.ts` 副本 | 1 | **没人**，跑到全量才现形 |

②那次的现象是 vitest 报 `Failed to resolve import "./lib"` —— 已经跑到一半了。

## clean 只查两类，且刻意保守

```
node scripts/mutation-guard.mjs clean
```

- 仓根（非 `tests/`）出现 e2e spec 副本；
- 工作树里的 `*.bak` / `*.orig`。

**不查末行换行**，两个理由：

1. E7 已覆盖，在工具里重造判据是重复实现；
2. `git diff` 的解读因场景而异（未提交改动本来就合法），再判一次只会制造误报。

> **一个动不动假红的守卫，下一轮就会被 `--no-verify` 绕过去，比没有更糟。**

## 接进 pre-commit 作第 ⑥ 腿

前五腿：暂存区语法 / 密钥扫描 / 记忆卷 4KB / 文档台账 / 轮次指针。

**端到端验证过**（不是假设）：复制一个 spec 到仓根后 `git commit`，
钩子当场拦下 —— rc=1、点名文件、提交没有产生；清掉后重新变绿。

## 判据自己抓到了我的登记过期

加 `clean` 的同时我加了 `tests/mutationGuardClean.test.js`，它会 spawn 这个脚本。
于是 `check-cli-entrypoints` 立刻报：

```
G2 :: 幽灵登记（已覆盖或不存在却还挂着）: mutation-guard.mjs
```

—— 它从「缺口」变成了「已被子进程真跑」，登记册必须移走。
这正好印证了那句话：**判据比人记得准**。我改工具时根本没想到登记册要动。

## 18. cli-leg 欠账归零（变异收尾守卫的连带修复）

上一轮给 `mutation-guard` 加 `clean` 子命令时，写了 spawn 它的 `tests/mutationGuardClean.test.js`；
但两处 `spawnSync` **没接 `assertCliRan` 守卫**。CLI 腿欠账判据当场把 `unguardedMax 0/0` 顶成 `1/0`，RED。

**这个判据是自证的**：加测试时我根本没想到欠账要动，它自己发现了。

修法按仓内既有惯例走：两处 spawn 各包一层 `assertCliRan(..., { label })`。
欠账立刻回到 `0/0`（已接守卫 42→43），三条相关测试 17 条全绿。
