# 07 — 第 96 轮续卷（二十六）：R20 —— 无障碍比我预想的好，但判据是空的

> 上轮定的方向：无障碍只被静态检查覆盖过，从没做过真实键盘穿行。
> 结论：**用真浏览器量，九个路由全干净**；
> 但发现顾客端 e2e 44 条里**一条都没按过 Tab** —— 判据面是空的。

## 先量，不猜

### Tab 穿行（首页，前 21 站）

```
 1. A  跳到主要内容            [skip-link]
 2. A  江科一站通首页          [brand-lockup]
 3. A  去逛超市                [button header-shop]
 4. A  现在，逛点好吃的        [button-primary]
 5. A  我的订单                [text-link]
 6. A  先逛逛
 7-10. A  四类服务柜台
11-18. A  货架八件（真人可读的 aria-label：看 XX 详情，¥N.NN）
19. A  看完整货架
20. A  今天，想吃点什么
21. BUTTON  打开 AI 导购助手
```

**每一站都是原生 `<a>` 或 `<button>`，没有 div，没有跳站。**

### 九个路由的结构审计

```
#/                 h1=1 headings=4  文本=675   alt缺=0 按钮无名=0 输入无签=0
#/shop             h1=1 headings=1  文本=520   ...
#/cart             h1=1 headings=1  文本= 22   ...
#/assistant        h1=1 headings=2  文本=232   ...
#/admin            h1=1 headings=1  文本=180   ...
#/service/express  h1=1 headings=3  文本=170   ...
#/order-query      h1=1 headings=3  文本=162   ...
#/category/life    h1=1 headings=6  文本=446   ...
#/product/p_33     h1=1 headings=8  文本=1109  ...
问题清单：（无）
```

### skip-link 逐路由验证

```
路由                Tab可到   Enter后焦点     main 容器
/#/                 true      main-content   MAIN (隐式 role)
/#/shop             true      main-content   DIV role=main
/#/cart             true      main-content   DIV role=main
/#/assistant        true      main-content   DIV role=main
/#/service/express  true      main-content   DIV role=main
```

## 我这轮踩的两个假红

### ① 审计脚本读到旧 DOM

第一次审计报「/#/shop 没有 h1、主内容空」。单独跑那个路由五次：

```
/#/shop          五次文本长度: [520,520,520,520,520]
/#/product/p_33  五次文本长度: [1109,1109,1109,1109,1109]
```

**完全稳定。** 真因是我的脚本在同一个 page 里连续 goto 多个 hash 路由，
`waitForFunction` 读到了**上一个页面**的 `main-content`。
改成每条路由开新 page 后，全部正常。

### ② 判据断言写错

第一版 `R20-a` 直接断言 `/#/` 出现在 App.tsx 里 —— 但 App 里写的是 `path="/"`。
改成按「路由 → 页面组件」对账，并检查 `<ComponentName` 是否真在 Route 里。

> 两次都是**我的量法错了，不是被测对象错了**。
> 这与 R17/R18 同一族：假红比假绿更贵，它会让人去改本来没坏的东西。

## 产出

`tests/keyboardReachability.test.js` 3 腿（静态前提）：

| 腿 | 守什么 |
|---|---|
| R20-a | 路由清单与 App.tsx 逐一对应（**防清单腐化成测空气**） |
| R20-b | 每个页面组件都带 `id=main-content`（skip-link 唯一能落的地方） |
| R20-c | SkipLink 必须挂在 App 里 |

`tests/e2e/keyboard.spec.ts` 3 腿（真浏览器）：

| 腿 | 守什么 |
|---|---|
| 1 | Tab 第一下落到 skip-link，Enter 后焦点真的进 `main-content` |
| 2 | 首页 Tab 12 站不出现 BODY、不落到非可交互元素 |
| 3 | 八个路由各有**唯一** h1（读屏用户靠它判断自己在哪一页） |

负例演习：给 CartPage 去掉 `main-content`，R20-b 立刻判红并点名 `/cart -> CartPage`；
还原后 9/9 全绿（3 静态 + 3 e2e + 3 既有）。

