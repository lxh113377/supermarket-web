# 07 - 下一步

> 本文件记录下一步行动项，按优先级排序。
> 归档类型：增量（已完成的行动项移入归档）
>
> **⚠️ 这是新对话恢复上下文的入口文件。P0 必须永远有一条可执行指令。**
>
> **⚠️ 记忆双份提示（2026-09-23 实测）已逐字迁至 `07-next-steps.part117.md`**（内层与本仓外层 `超市web/超市/memory/` 两套 07 内容不同，权威在内层）。

> **让位指针**：5 个旧轮次节在 `part191.md`（第 91 轮迁出，治同一类贴死）。
>
> **在册卷号：1–263**

## 2026-12-03 — 第九十六轮（续）：体量治理 + 部署证据钉死
> 整段逐字迁至 `07-next-steps.part246.md`。摘要：根目录 267→64 文件（208 件走回收站）；`npx vite build` 绕过 postbuild 致 inline-css 六红（判据对、建法错）；部署卡点钉到字节（`hasToken=false`、`code 10000` 发生在第一次 API 调用）。

## 2026-12-04 — 第九十六轮（R11）：CI 第一次只剩 deploy 红
- run 47227093790 / head 89c7f8d：**browser-install / gates / e2e / visual / e2e-cloud-stub 全 success，只剩 deploy failure**。
- `gates` 长期红的真因：runner 有 python 但没 Pillow（R8 误判成「没 python」）⇒ R9 修探测 + CI 装 Pillow，**不是靠 skip 变绿**。
- `visual` 长期红的真因：admin 有 0 个 animation、440 个 transition，判据只扫 animation ⇒ R10 扩到 transition 后 225 passed / 0 failed。
- `deploy` = U-96-1 外部凭据（token 缺 Pages:Edit），实测 `Failed to automatically retrieve account IDs`。**代码面全绿，剩余红只指向一个已知外部卡点。** 逐字 `part263`。

## 2026-12-04 — 第九十六轮（R10）：一条结构性不可通过的判据
> 逐字 `part260`；摘要 `part261`。

## 2026-12-04 — 第九十六轮（R9）：判据缺的那一层
> 逐字 `part258`；摘要 `part259`。

## 2026-12-04 — 第九十六轮（R8）：展台去随机化尾部
> 逐字 `part256`；摘要 `part257`。

## 2026-12-04 — 第九十六轮（R7）：首屏 CSS 拆分
> 逐字 `part255`。

## 2026-12-04 — 第九十六轮（R6）：三个测量口径全错
> 逐字 `part254`。

## 2026-12-04 — 第九十六轮（R5）：srcset 说谎 + 中间那一档
> 逐字 `part251` `part252`；摘要 `part253`。

## 2026-12-04 — 第九十六轮（R4）：一次自我证伪的优化
> 逐字 `part249` `part250`。

## 2026-12-04 — 第九十六轮（R3）：动画属性闸
> 三个关键帧全改 transform+opacity；立 `check-anim-props.mjs` + 接线三张网。逐字 `part247` `part248`。

## 2026-12-03 — 第九十六轮：逃生门读数重取 + 未上线提交归因
> 整段逐字迁至 `07-next-steps.part242.md`；待办两条（A4 外部）在同卷末：U-96-1 CF token 补 Pages:Edit、U-96-2 CampusPrint 离线。
- 摘要：C9 未覆盖 27→0、C10 待处置 20→0（20 条逐条查真因）、回执修补（delivery-claims 2→0）、`npm run verify` rc=0（165 文件 2278 用例）。

## 2026-12-02 — 第九十五轮：令牌 / 判据 / 验收台
> `part239`。

## 2026-12-01 — 第九十四轮：备份链六周红治愈 + 依赖审计阻断腿
> 整段逐字迁至 `07-next-steps.part240.md`（治 V3 贴死：主卷余 25B）。
> 摘要：`D1 Local Backup Weekly` 六周红治愈（run 46673949373）、依赖面两条 advisory 清零；三卷 `part212`–`part214`。

## 2026-11-30 — 第九十三轮：手机首屏响应速度专项

- 四处真因 + 本地配对 A/B 与现网三批读数 + 遗留三条**整段逐字**迁至 `07-next-steps.part216.md`（主卷治 V3 贴死）。
- 该轮的四卷：真因与判据 `part207`｜现网读数 `part208`｜遗留与回滚 `part209`｜FCP 口径纠错 `part211`。

## 更早轮次的指针
> 整段逐字迁至 `part262`。
