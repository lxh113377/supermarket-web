# 07 — 第 95 轮续卷：真后端验收台扩到业务链路

> 承接 `part221`（令牌层）/ `part222`（接入面）。本卷记同轮第五件。

## 覆盖了什么、没覆盖什么（先说清楚）

✅ 请求从**真浏览器上下文**发出（真 origin / 真 fetch / 真 CORS），打到 `backend.js` 本体 + 内存 D1
   ⇒ 验的是服务端业务不变式，补上「过一遍真实 HTTP 传输」这一跳。
❌ 不点 UI 按钮。「前端把请求拼对了」这件事已有 e2e / e2e-stub / 单测三层，本层不重复。

## 6 条用例

① 客户端传低价无效（服务端按 DB 现价重算，**落库也是重算值**）；② 低于起送额拒单且不落单；
③ 无促销档时折扣恒 0；④ `stock=-1` 不能直接调库存；⑤ 有限库存：下单占用 → 取消回补 → 流水之和 == 当前值；
⑥ 库存不足拒单且库存不动。

**③ 只判了一半，如实写明**：`db/seed.sql` 的 `promotions` 表实测 **0 行**，而本仓没有 createPromotion 这个 action
（只有 getPromotions 只读）⇒ 浏览器层造不出档位。「按折前小计判定」那条不变式的机器面在 verify:backend 的 L 组
（直接构造 DB 行）。不把「对象不可达」写成通过。

## 变异验证

| 变异 | 结果 |
|---|---|
| `total += client.price` | ① 红 |
| 去掉守卫 `AND stock >= ?` | ⑥ 由 `stock_insufficient` 变 `internal_error` 而红 |

## 写这组用例时踩的四个坑（都不是产品缺陷）

1. **about:blank 发不了 fetch**：用例可能没先导航，`location.origin === 'null'` ⇒ 相对路径抛
   `Failed to parse URL`、绝对 URL 抛 `Invalid base URL`、对 127.0.0.1 直接 `Failed to fetch`。
   修法 = 发请求前先 `goto`。
2. **`updateProduct` 的字段是平铺的**（`pick(payload, PRODUCT_FIELDS)`），不是 `data: {...}`。
3. **`createOrder` 回执是 `data.id` 不是 `data._id`**；`getStockMovements` 是 `{items,total}` 不是裸数组。
4. **流水起点不是 0**：`updateProduct` 把 stock 从 -1 设成 10 时**本身也记一条 +10 流水**，
   所以「流水之和 == 当前值 − 起点」要写成 `== 当前值`。这条我算错过一次，报错文字是
   「流水之和 10 与实际 10 对不上」—— 一眼能看出是断言写错而不是数据错。

## 一处真实 flake（已修）

两个 spec 合计 **6 次真 login**，而 `rate:login` 是 60s / 5 次 ⇒ 偶发被 `rate_limited` 挡在门外，
现象是「后台页签没出现」，看起来像登录坏了。**限流是按设计工作的**，夹具该做的是别去撞它：
改成文件内共享令牌。连跑 3 次稳定 12 passed。
