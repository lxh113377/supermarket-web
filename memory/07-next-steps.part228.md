# 07 — 第 95 轮续卷：压棘轮（排除 9→6，覆盖 28→31）

> 承接 `part227`（立棘轮）。立闸和**有人去压它**是两件事，本卷做后者。

## 三条 excluded 的理由，重读源码后站不住

| action | 原登记理由 | 实际 |
|---|---|---|
| `deleteOrder` | 与 `deleteProduct`/`updateOrderStatus(cancelled)` 共享回补路径 | **不成立**：有自己的条件分支，删进行中才回补 |
| `addPublicReview` | `verify:backend` 已逐字段验 | **不成立**：免鉴权写入面 + rating 钳制是 HTTP 层独有形状 |
| `stalePendingReport` | 只读无副作用 | **不成立**：「只盘不砍」这个承诺本身就该被钉 |

第一条最要紧。源码是：

```js
if (cur && !['cancelled', 'completed'].includes(cur.status)) { releaseStock(...) }
```

删**进行中**的单才回补，删 cancelled/completed **不回补**（注释理由：「防删除历史单凭空加库存」）。
条件写反 ⇒ 库存凭空变多，而任何 `updateOrderStatus` 路径都**覆盖不到它**——那条路径根本不删单。

## 三条变异

| 变异 | 报什么 |
|---|---|
| 删单条件写反 | 库存 20→22，「凭空变多（正是源码注释要防的那件事）」 |
| 去掉 rating 钳制 | 「前端星条会画出第 99 颗星」 |
| staleReport 顺手取消 | 「改了订单状态」 |

## 压棘轮时踩到自己埋的三个假绿

**① 只核「单数不变」不够。** 变异改的是 status，单数一件没变 ⇒ 用例照样绿。**必须核状态序列。**

**② 零分母。** 夹具单是刚建的，`minutes=1` 永远扫不到 ⇒ 空集上再漂亮的断言都是验空气。
把夹具 `createdAt` 回拨 3 小时，并加一条「必须真扫到单」的前置断言。

**③ 用例之间通过夹具隐式耦合。** 补完才发现 `action-coverage.spec.ts` 会把 `fixture_order_1`
一路推到 `completed`，而 `stalePendingReport` 只扫 `pending` ⇒ 全量跑顺序一变就红。
修法是给 stale 用例配**专属单** `fixture_order_stale`，不是放松断言。

> 第三条是这轮最有价值的发现：**同一个夹具被两个 spec 争用时，红不红取决于执行顺序。**
> 这种耦合不会在单跑时暴露，只在全量时偶发——正是最容易被当成 flake 忽略的那一类。

## 结果

覆盖地板 28 → **31**；排除上限 9 → **6**。连跑 3 次 30 passed（29.0s / 29.3s / 29.7s）。
