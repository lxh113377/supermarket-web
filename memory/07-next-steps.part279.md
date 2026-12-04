# 07 — 第 96 轮续卷（二十四）：R18 —— 首屏复验，量出 lazy 在这里是无效的

> 这十几轮都在加判据和测试，代码量涨了。这轮回来验证首屏。
> 结论分两半：本机数字很好，但**本机数字不代表用户所见**。

## 本机（br 口径，六次采样）

```
#1 FCP 472ms  total 221KB  img 51KB  font 52KB  script 90KB
#2 FCP 504ms  total 215KB  img 46KB
#3 FCP 472ms  total 220KB  img 50KB
#4 FCP 452ms  total 226KB  img 56KB
#5 FCP 532ms  total 217KB  img 47KB
#6 FCP 496ms  total 218KB  img 48KB

FCP 中位 496ms   total 中位 220KB
```

对比 R6 的 676ms / R14 的 580ms —— 改善了，抖动也收窄（452-532ms）。

## 但生产不是同一份东西

```
supermarket-web.pages.dev   HTML 144611B，内联 CSS 142076B，无 lazy 拆分
lxh113377.github.io         boot-shell + lazy 拆分（2 个内联 style 块）
```

pages.dev 跑的是 **R7 之前的旧版本** —— deploy 卡在 U-96-1（CF token 缺 Pages:Edit）。

**老大实际在用的是 github.io 那份**，它是新的。所以量它。

## github.io 真实读数

```
FCP 3984ms   传输 370KB
  Image      146KB
  Script     138KB
  Font        52KB
  Document    17KB
  Stylesheet  16KB
```

对比本机 220KB / 496ms —— **1.7 倍流量、8 倍 FCP**。

## 两个差异逐个查实

**① Script 1.5 倍：gzip vs br**

```
github.io    content-encoding: gzip
Cloudflare   content-encoding: br
```

这是平台能力差异，不是代码问题。记下来，不再当优化目标。

**② Image 3 倍：找到了真问题**

同一份 dist、同一 Chromium、同 viewport/DPR，A/B 实测：

```
localhost  货架 8 张 → 只加载 2 张
github.io  货架 8 张 → 加载 8 张
```

两者的 `loading` 属性都是 `lazy`，几何位置也完全一样。

**根因是几何，不是网络**：

```
货架首个 top      = 1857px
视口高            = 844px
距视口底部        = 1013px
Chromium lazy 阈值 = 1250px

=> 1013 < 1250，8 张全在预取窗口内 ⇒ loading=lazy 推迟不了它们
```

> localhost 只加载 2 张是**反常**（不是 lazy 生效），
> github.io 加载 8 张才是**真实用户所见**。

## 改法：fetchpriority=low

不改画质、不改加载数量，只把这 8 张从首屏资源的带宽竞争里挪开。

```
loading="lazy"          保留（对更矮的视口仍有效）
fetchPriority="low"     新增
```

实测确认：构建产物 `HomePage-BWYy6kOC.js` 里含 `fetchPriority`，
DOM 上 `getAttribute(fetchpriority)` 返回 `low`。

（`PerformanceResourceTiming.fetchPriority` 在当前 Chrome 里读不到，
 这是测量边界，已在测试注释里写明，不假装量到了。）

## 新判据

`tests/firstPaintImagePriority.test.js` 3 腿：

| 腿 | 守什么 |
|---|---|
| R18-a | 货架图必须带 fetchPriority=low |
| R18-b | 不许为了加 priority 把 lazy 删掉 |
| R18-c | 反向：展台图（首屏 LCP 主角）**不许**带 low |

负例演习：删掉那行，R18-a 立刻判红。还原后 3/3 复绿。

## 一条待办（本轮不动）

货架 8 张 mid 合计 90.9KB。若要再压，只有两条路，都有代价：

- 改走 sm 档（400w）≈ 45KB，但 DPR3 下 164px 显示位需 ~492px 物理像素 ⇒ 会模糊
- 件数 8 → 6，但窄档本就是两行四列，改 6 破坏栅格

两条都要动设计或画质，**不是纯粹的免费优化**，留待有明确诉求时再议。
