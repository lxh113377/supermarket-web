# 07 — 第 93 轮：手机首屏响应速度专项（2026-11-30）

> 主卷指针见 `07-next-steps.md` 同名节；本卷是逐字细节与判据口径（#46 两跳可达）。

## 目标与诊断口径

目标（goal-faeed0ac 之后的独立 goal）：**手机打开网页很慢（首屏响应速度）**。

诊断链三条，各自独立：
1. **本地配对 A/B**（`_r93-perf/ab.mjs`，gitignore 内）：两臂交替跑同一批轮次取中位，
   载体 Edge + CDP 150ms/1.6Mbps + 4×CPU 节流。**必须 gzip**：harness 第一版不压缩，
   把 145KB 的 HTML 当 145KB 传，FCP 被固定在 ~1.95s、任何改动都量不出来
   —— 这是测量口径错误，不是站点慢（同族坑：把噪声写成缺陷）。
2. **现网 Lighthouse**（`scripts/collect-live-perf.mjs --run`，mobile/simulate），
   批 r93a（改前）/ r93b / r93c（改后两次）。
3. **线上 DOM 复算**：curl 取 HTML，核 modulepreload 条数、keyframes 形态、展台图 srcset。

## 四处真因与处置

| # | 真因（一手读数） | 处置 | 本地 A/B |
|---|---|---|---|
| ① | 入口执行完才由 `routeLoaders` 的 dynamic import 发现 `HomePage-*.js`，它自己的静态依赖（products-seed/format/categories/useBusinessHours/CustomerHeader/BrandMark）再一跳 | 构建期把首屏路由**及其一层静态依赖**写进 `<link rel="modulepreload">`（`scripts/inline-critical-css.mjs` ①c） | LCP 2772→1960ms（−812ms） |
| ② | 展台图取 800w（36–96KB），而 412px 下展示位仅 183px | `MarketHero` 改 400w + `srcSet/sizes`，宽屏仍取 800w | 省 60–80KB/张 |
| ③ | `prefetchHotRoutes` 只等 `requestIdleCallback`，空闲落在 ~3.0s，与 LCP 图排队窗口重叠 | 等 `window load` 后再进空闲预取 | 预取晚 ~1s，首屏不被抢 |
| ④ | 首屏入场动画 from 帧是 `opacity:0`，配 `fill-mode: both` ⇒ 动画跑完前不算 LCP 候选（`lcpattr` 实测：满动效时报页脚营业时间 P） | 去掉透明帧、时长压到 350–400ms 并落回 50ms 网格 | LCP 元素如实报首屏图 |

**反向验证（防 Goodhart）**：把预载「递归到底」的版本试过 —— 收集到 70 个 chunk、
首屏多下 238KB，**LCP 反而 +1.0s**（首屏图被挤到后面）。所以只下探一层，写进代码注释。

