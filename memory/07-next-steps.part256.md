# 07 — 第 96 轮续卷（十四）：R8 —— 去随机化的尾部，与 R7 留下的两个真 bug

> 起点：查「为什么我每次量首屏都得到不同的数」。
> 答案不是测量方法，是**页面本身每次都不一样**。

## 真因：展台「今日三件」是随机的

设计如此（有专门的随机性活体腿守着），但池子里 26 张 mid/ 图
从 **12.0KB 到 66.3KB 差 5.5 倍**。6000 次开屏模拟：

```
P10 18.1KB   P50 30.6KB   P90 51.6KB
```

**P90 比 P50 多 69%。** 同一张首页，有人下 12KB 的图、有人下 66KB。

## 解法：不动随机，只收窄范围

`scripts/gen-exhibit-candidates.mjs` 按 mid/ 真实字节数生成候选清单
（阈值 30KB），保留 10/25 ⇒ 三件组合仍有 720 种。

| 指标 | 收窄前 | 收窄后 |
|---|---|---|
| P90 | 51.6KB | **27.6KB（−47%）** |
| 极差（抖动） | 33.6KB | **15.5KB（−54%）** |

真机 8 次开屏：全部不同、全部落在候选池内、全部 `mid/` 171px。

## 顺带抓到 R7 的两个真 bug（都是上线即坏、本地判定全绿）

### ① CSP 违规 ⇒ 异步 CSS 从未生效

R7 我写了 `<link media="print" onload="this.media='all'">`。
CSP 是 `script-src 'self'` ⇒ **内联事件处理器被直接拦掉**。

```
控制台：Executing inline event handler violates ... 'script-src self'
=> 样式永远停在 media=print，那 88.7KB 异步 CSS 一次都没生效过
```

修：`<link id="lazy-css" media="print">` + 由**已在执行的入口 JS**
在挂载前切 `media=all`。零内联脚本、CSP 安全。

**R7 的判据盲区**：它只查「有没有阻塞式 link」，
没查「这个 link 到底能不能生效」。判据测的是形状，不是效果。

### ② 展台池口径不一致 ⇒ 首屏图一个都不渲染

第一版生成器用跨行正则从 seed 源码薅数据：

```
/order:\s*(\d+)[\s\S]{0,400}?subcategories:\s*\[([^\]]*)\]/
```

把「矿泉水 order:30」（water）和**下一行**零食的 subcategories
配成一对 ⇒ 零食池混进矿泉水、又漏掉真零食。
组件按真 snacks 过滤 ⇒ **两者交集为空**。

修：**逐行配对**（同一行里同时出现 subcategories 与 order 才取值）。

> **教训：取数面和被测面必须是同一个真相源。**
> 用正则在源码里"读"数据，等于自己造了第二个真相源。

### ③ 漏掉的 import

`MarketHero` 里用了 `EXHIBIT_CANDIDATES` 但 import 没进去。
构建不报错（vite 不做跨文件符号检查？实际是 TS 层没接住），
运行时 `ReferenceError` 让整个 HomePage 被 ErrorBoundary 接住 ——
**首屏直接白屏**。

这三个 bug 都不是构建能抓的，只有真跑一次浏览器才暴露。
