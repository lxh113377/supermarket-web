# 07 — 第 96 轮续卷：逃生门读数重取 + 64 个未上线提交的归因

> 上一轮把这轮的红归到「凭据外部项」。本轮去把能机器化的那半边做完了。

## 起点：一张过期的读数册

`npm run verify` 唯一红 = C9「绕过终态读数对账」：账本绕过 160 条、读数册只盖住 133 条 ⇒ **未覆盖 27**。
读数册 `docs/escape-hatch-remote.json` 停在 2026-12-01T18:12Z，之后又落了 27 笔绕过没人重取。

修法不是改判据，是**跑它自己给的修复命令**：

```
node scripts/check-escape-hatch-log.mjs --update-remote
```

现取 166 条：GREEN 41 / CANCELLED 52 / UNVERIFIED 8 / RED 64 / NOTFOUND 1 ⇒ 未覆盖 **27 → 0**、死读数 0。

## 刷新后 C10 反而亮了：待处置 20

C9 盖住 ≠ C10 有结论。重取之后 20 条判决面 RED 的绕过头**没有处置结论**（上一版读数册没这几行，
自然也没人写过 why）。这不是新故障，是**读数取回来才看得见的老账**。

## 20 条逐条查真因（不是编解释）

| 真因 | 条数 | 证据 |
|---|---|---|
| 唯一红的是 `deploy` job | 18 | `gh run view <id> --json jobs` 六个 job 里 gates/browser-install/e2e/e2e-cloud-stub/visual 全 success |
| `gates` 红在 `Test (vitest, with v8 coverage)` | 2 | `363e246`(`run 46718986003`) / `b675833`(`run 46823380836`) |

- 18 条同源 = 仓库 secret `CLOUDFLARE_API_TOKEN` 缺 **Cloudflare Pages:Edit**（U-94-1，外部凭据，agent 不能代做）。
  代码面没红，绕过的正是这个不可自愈的红。
- 2 条是判据侧可自愈红，下一笔提交补齐。
