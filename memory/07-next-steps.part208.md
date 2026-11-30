# 07 — 第 93 轮续卷：现网读数 / 遗留 / 回滚（2026-11-30）

> 前半（目标、诊断口径、四处真因、判据）在 `07-next-steps.part207.md`；本卷承接其后半，整段不拆句。

## 现网读数（Lighthouse mobile/simulate，三批各 3 样本）

| 批次 | FCP | LCP | TBT | SI |
|---|---|---|---|---|
| r93a（改前） | 1734 / 1825 / 1941 | 2721 / 2591 / 2931 | 1692 / 206 / 305 | 6316 / 4280 / 4409 |
| r93b | 1856 / 1778 / 1302 | 2682 / 2604 / 2130 | 24 / 0 / 0 | 4874 / 5350 / 4391 |
| r93c | 1562 / 1911 / 1801 | 2351 / 2862 / 2444 | 16 / 0 / 16 | 4903 / 5622 / 5968 |

中位：LCP 2721→2604→2444；TBT 305→0→16。**FCP 基本不动**（首屏是 React 画出来的，
纯 HTML 在入口跑完前没有内容），所以本轮不动 FCP —— 不动就不动，不编一个「也快了」。

LCP 相位拆解（三批同时看）：TTFB 855–1760ms、Load Delay 361–1105ms、Load Time 279–531ms、
Render Delay 22–50ms。⇒ 剩余大头在 **Load Delay**（等元素被发现）与 TTFB（GitHub Pages 冷边），
两者都不是打包能解的；本轮把「元素发现」这条链（两跳 → 一跳）清掉后，
再往下要动的是「首屏内容不要等 JS 画」那一层（SSR/骨架），属下一轮候选，见 §遗留。

## 判据（本轮全绿）

- `npx oxlint --max-warnings 0` 0；`tsc --noEmit` + `tsc -p tsconfig.backend.json` 0
- `npx vitest run` **2197/2197**（新增 `热路由预取必须等 window load` 一条；改 `idle 超时 3000→2000`）
- `check-inline-css` / `check-csp-static` / `check-bundle-size` / `check-cache-headers` / `check-doc-consistency` 全绿
- `playwright test --config playwright.visual.config.ts` **225 passed / 1 skipped**（11.4m）
- `check-judge-side-effects --update` 7/7 GREEN（上一轮册子过期 14 天，属既有红，非本轮引入）
- CI run 46467897901 @ e509df1：gates / visual / e2e / e2e-cloud-stub 全绿；
  **deploy 红**，根因是 token 权限，见下。

预算变更（有归因）：`firstLoadJs` 95→100KB —— 首屏路由层从「晚一跳」挪进「一起下」，
不是新增业务代码（该批 gzip 合计 ~6.3KB）；`docs/governance/registry.json` 的
`bundleBudget.firstLoadJsBytes` 97280→102400 已同步（12ce874）。

