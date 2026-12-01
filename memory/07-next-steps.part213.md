# 07 — 第 94 轮续卷：依赖审计阻断腿 + live-perf 越线复核

> 承接 `07-next-steps.part212.md`（备份链治愈）。

## ② CI gates 依赖审计 high 阻断腿（在治备份的同时暴露）

- 提交 a4c54e8 的 CI gates 第 7 步 `Dependency audit (production tree, high+)` 判红；
  本机 `npm run audit:deps` 复现：`react-router 7.0.0–7.18.4` 两条 high
  （GHSA-2rq8-3rm6-2w8f SSR 路由清单无界展开 DoS / GHSA-qhgm-jj2j-75wj turbo-stream 原型污染）。
- 处置：升 `react-router-dom` 7.18.4 → 7.18.7（同 minor 线，无 API 变更）；
  `docs/sbom.cdx.json` 由 `npm run gen:sbom` 重生成（239 项）；README/HANDOFF 的「152 文件」改 153。
- 现在 `npm run audit:deps` rc=0，只剩 `echarts` **moderate**（GHSA-fgmj-fm8m-jvvx）——
  修复要跨大版本 5→6（破坏性升级），阻断腿只收 high/critical ⇒ 留痕不阻断，**登记待办**。

> 第 93 轮遗留 2 的复核（report:live-perf 历史越线）→ `07-next-steps.part213.md`。

## ③ report:live-perf 历史越线批次的复核（第 93 轮遗留 2）—— 结论：不调线，属测量噪声

第 93 轮遗留的处置口径是「按多批中位数是否稳定越线复核，禁拿单批中位数直接改线」。本轮真跑了两个新批次：

| 批次 | 页面 | server-response-time 中位 | 区间 | 倍差 | 判 |
| --- | --- | --- | --- | --- | --- |
| r94a | customer | **460.8** | 223.3 .. 480.1 | 2.15× | 超线 2.4% |
| r94b | customer | **344.4** | 326.2 .. 362.6 | 1.11× | 在限内 |
| r94a | admin | 143.2 | 128.9 .. 248.9 | 1.93× | 在限内 |
| r94b | admin | 162.5 | 144.2 .. 697.1 | 4.83× | 在限内 |

- 两个批次相隔约 2 分钟、同一台机器、同一个站点，customer 的 SRT 从 460.8 掉到 344.4（−25%）⇒
  越线幅度（2.4%）**小于同机同批自身的倍差**（2.15×）⇒ 是测量噪声，不是稳定越线。
- 其余六条越线全部来自 **2026-10-08 ~ 10-24 的历史批次**（t1355/t1806/t1903/t2359），
  早于第 93 轮的四处首屏改动，且今日同类读数均在这些线内 ⇒ 不构成"现在的站点慢"。
- **处置**：不改线（改线＝拿单批中位数骗自己）、不查因（没有稳定越线的对象可查）；
  把本表作为"已复核"的凭据。复算：`npm run collect:live-perf -- --run --batch r94x` + `npm run report:live-perf`。

> echarts 5.6→6.1 的实测权衡与分项预算处置 → `07-next-steps.part214.md`。
