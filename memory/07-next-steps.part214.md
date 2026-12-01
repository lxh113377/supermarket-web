# 07 — 第 94 轮续卷之三：echarts 主版本升级的取舍

> 承接 `07-next-steps.part213.md` §③ 之后。

## ④ echarts 5.6 → 6.1：清零最后一条 advisory，并补分项预算（同机同树 A/B）

上一笔只升了 react-router；`npm run audit:deps` 仍剩 `echarts <6.1.0` 的 moderate（GHSA-fgmj-fm8m-jvvx，ECharts XSS）。
阻断腿只收 high/critical 所以不挡 CI，但「留一条已知 XSS 在册」不是长期可接受状态 ⇒ 本轮连带升到 6.1.0。

**兼容性不是猜的**：本仓只走 `echarts/lib/chart|component|renderer` 深路径按需注册（`useDashboardCharts.ts`），
不用 barrel、不用 echarts-for-react、不碰 6.0 的重命名面 ⇒ `tsc` 0 错、`vite build` 通过、
图表 6 个测试文件 55 条用例全绿、全量 vitest 153 文件全绿、`audit:deps` **found 0 vulnerabilities**。

**代价也是实测的（同机同树 A/B）**：v5 构建 72 件 / **392,410B gz**，v6 构建 75 件 / **410,984B gz** ⇒
净增 **18,574B gz（+4.7%）**、多 3 个 chunk（echarts 6 把 v5 里并进 axisHelper 的几段拆成独立家族）。
CI 因此红在 `report:item-budgets` 的 `Per-chunk size budgets` 腿（bar/grid/axisHelper/installDataZoomInside 超线 + 未登记 41 > 地板 38）。

处置（**没有调高地板、没有手改规则**）：
- 新增 6 个家族按名册既有规则补登记：`budget = 实测 ×1.10 向上取整到 100B`，带当次实测时刻；
- 已登记项同样按规则机械重推导（echarts 主块与依赖块整体上台阶），`noBudgetMax` 保持 38；
- 重推导后未登记件 **41 → 35**，`report:item-budgets` verdict=GREEN（41 条全匹配 / 死条目 0）。

**权衡写明**：拿 18.6KB gz 换掉一条已知 XSS。若判定不值，回滚 = `npm i echarts@^5.6.0` + 重跑名册重推导。
归因与 A/B 读数逐字写进了 `docs/item-budgets.json` 的 `provenance.ruleNote2026_12_01`（判据不读它，只做审计留痕）。
