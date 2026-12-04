# 07 — 第 96 轮续卷（十九）：R13 —— 顾客端 e2e 补齐，44 条

> R12 清点出 5 个零覆盖页面，这轮把剩下三个补完。
> 中途我自己踩了两个判据设计错误，都记下来了。

## 新增面

`category.spec.ts` 5 腿 —— 这页是服务入口的**上一级**，有三个分流：

```
supermarket → /shop（要带 fromCategory，那是返回键用的）
print       → window.location.assign(resolveCampusPrintUrl())（整页跳）
其他        → /service/:id
```

三条都验了。第一条漏带 state 会让返回键失效，第二条写死字面量会让运营配置失效。

`payment-success.spec.ts` 5 腿 —— `order-flow` 已覆盖支付页 **chooser 态**
（金额在选方式前显示，走真实链路），缺的是**选完方式之后**那一屏和**成功页**。
那两屏是交易链的最后一公里：用户在这里判断「我到底付成功没有」。

## 我踩的两个错

### ① 遍历分类时直接 count()

```
await page.goto('/#/category/' + id)
expect(await rows.count()).toBeGreaterThan(0)     ← 数到 0
```

报「life 分类一个柜台都没有」。但探针实测：

```
life           rows=8
entertainment  rows=3
study          rows=4
other          rows=2
```

`goto` 只等到 `load`，SPA 的台账行是 React 挂载后才出现的。

> **假红比假绿更贵** —— 它会让人去改本来没坏的页面。

改成先 `await expect(rows.first()).toBeVisible()` 再数。

### ② 我以为成功页该警告「商家收不到」

推理链是：演示模式不写云端 ⇒ 商家收不到 ⇒ 页面该警告。

读源码后发现那条警告挂在 `localFallback` 分支下：

```
{localFallback && (
  <div className="receipt-hold receipt-hold-warn" role="alert">
    <p>这张单商家还收不到</p>
```

`localFallback` = **网络失败、订单暂存本机**（标题也随之变成「订单已暂存本机」）。
演示成功是完全不同的路径：订单落在 localStorage，是"演示里成功"。
页面对它说「下单成功」是对的。

> **我的假设错了，不是页面错了。**

断言翻转成反向：成功态**不许**出现那条警告（出现就是状态判断串了）。

## 结果

```
全量 e2e：44 passed（1.7 分钟）    此前 36 条
```

顾客端十个页面（首页/商城/详情/购物车/分类/服务表单/支付/成功/查询/导购）
现有 e2e 全覆盖。
