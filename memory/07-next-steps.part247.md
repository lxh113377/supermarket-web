# 07 — 第 96 轮续卷（六）：把「看不见的重排」立成闸（R3 主件）

> 承接 `part246`。这一卷是本轮真正的产出：从一条性能读数追到根因，再把它变成机器闸。

## 起点：一个说不通的比例

顾客首页 Lighthouse（`customer-r94b-s3.json`）读数：**只有 209 个 DOM 节点，主线程却烧了 6402–7904ms**。

| 分组 | 耗时 |
|---|---|
| other | 2882 / 3434ms |
| paintCompositeRender | 1862 / 2040ms |
| styleLayout | 1348 / 1910ms |
| scriptEvaluation | 226 / 400ms |

脚本只占 4% —— 说明**不是 JS 慢，是有东西在持续重排重绘**。

## 根因：两个呼吸灯动画在烧 box-shadow

```css
@keyframes live-pulse { 0%,100% { box-shadow: 0 0 0 3px ... } 50% { box-shadow: 0 0 0 5px ... } }
```

- 它挂在 `.business-state i` 上 —— **就在带 `backdrop-filter: blur(10px)` 的页头里**；
- 每 2.6 秒无限循环 ⇒ 页头毛玻璃层被持续要求重新合成；
- 同族的还有 `shimmer`（骨架屏，无限循环动画 `background-position`）与 `routeProgress`（动画 `width`）。

这三样**构建不报错、单测测不到、视觉断言看不见**（像素最终是对的），
只有真机 Lighthouse 能发现，而 Lighthouse 不是每次提交都跑。

## 改法：只动合成层

| 动画 | 改前 | 改后 |
|---|---|---|
| `live-pulse` | `box-shadow` | 静态光晕 + 伪元素 `transform: scale()` |
| `wait-pulse` | `box-shadow` | 同上 |
| `shimmer` | `background-position` | 底层静态渐变 + 上层扫光条 `translateX` |
| `routeProgress` | `width` | `transform: scaleX()` + `transform-origin: left` |

## 立闸：`scripts/check-anim-props.mjs`

四腿：
- **A1** 取数面非空（扫不到关键帧 ⇒ UNVERIFIED，不折算通过）
- **A2** 关键帧不许动画 width/height/top/left/margin/padding/box-shadow/filter/background-*
- **A3** **无限循环**的动画额外加严：只许 transform/opacity（有限时长的入场动画跑一次，代价可接受）
- **A4** 报告面：印出每个关键帧的属性清单

立闸当场又抓到两个我还没注意到的：`routeProgress`(width) 与 `shimmer`(background-position)。
**判据比人快** —— 这是本仓反复验证过的那条。
