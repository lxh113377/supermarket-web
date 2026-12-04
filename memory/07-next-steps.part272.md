# 07 — 第 96 轮续卷（二十一）：R15 —— 一把尺的结构性缺陷

> 起点是 R14 留下的一个具体问题：`SHELF_SIZE = 8` 明明是一条上限，
> 判据却完全看不见它。追下去发现不是漏了它一个，是**漏了一整类**。

## 缺陷本体

```js
const CONST_RE = /^(MAX|MIN|LIMIT|TOP|TTL|BATCH|_MS$|DAYS|SIZE|WINDOW|RATE_|TIMEOUT)/
```

整条正则锚在 `^`，其中 `_MS$` 那个分支**永远不可能匹配** ——
`^` 与 `$` 同时成立只对空串。

## 实测后果比预想严重

14 个候选常量里只认 4 个：

```
✗ DEFAULT_TIMEOUT_MS   ← 字面写着 TIMEOUT
✗ AI_TIMEOUT_MS
✗ DIFY_TIMEOUT_MS
✗ WEBHOOK_TIMEOUT_MS
✗ PAGE_SIZE            ← 名字以有意义的词结尾
✗ SHELF_SIZE
✗ MOVEMENT_PAGE_MAX
✗ POLL_SECONDS
✓ MIN_DELIVERY_AMOUNT
✓ MAX_SUBMISSION_FILES
✓ MAX_PAGES
✓ MAX_SHELF_BYTES
```

## 修完立刻看见 17 条后端硬约束

**普查 101 项 → 118 项。** 其中这些此前**完全没有登记行**：

```
MAX_STATEMENT_PAYLOAD_CHARS = 90000
MAX_INLINE_PRINT_TOTAL_CHARS = 2000000
MAX_QUANTITY_PER_LINE = 99
EVENT_TIMELINE_LIMIT_MAX = 100
...
```

「写了但没人知道为什么是这个数」—— 这正是这批判据存在的原因。

## 逐条补 17 行依据

每行都先读源码确认语义再写，不编。有两类值得单独记：

**① 两侧异名同值约束**

```
AI_TIMEOUT_MS=30000   必须大于服务端  DIFY_TIMEOUT_MS=20000
                      （否则 AI 回答会被前端 AbortController 掐断）
SPEC_OPTION_LIMIT=20  前后端各一份，改一侧必须改另一侧
```

**② 单位换算常量而非阈值**

```
DAY_MS = 86400000    纳面是因为名字命中 _MS$ 后缀
                    登记时说明性质，防下次有人当阈值去调
```

## 顺手修正一处过期注释

`functions/lib/actions/events.js` 里写着：

> 判据的形状不含 Math.min 钳位 ⇒ 这两值不另立登记行
> （立了也没人读的行才是第二真相源）

**修完 CONST_RE 后这个说法已经不成立** —— 那两条常量现在能被识别。
补上登记，并把这个来历写进依据栏。

## 负例演习

把 `CONST_RE` 改回旧值：

```
× R15-a 上限类常量名全部命中
  这些上限类常量名又被判据隐形的了：SHELF_SIZE, PAGE_SIZE,
  MOVEMENT_PAGE_MAX, MOVEMENT_PAGE_DEFAULT, POLL_SECONDS,
  DEFAULT_TIMEOUT_MS, AI_TIMEOUT_MS, DIFY_TIMEOUT_MS, WEBHOOK_TIMEOUT_MS

× R15-c 常量形态项数不能退回 R15 之前的水位
  常量形态只剩 18 项 ⇒ CONST_RE 或 AST 分支退化了: expected 18 to be >= 30
```

**18 项** —— 与我实测的 R15 前水位完全吻合。

> 判据的价值不在平时绿，在**改坏它时能精确指出改坏了什么**。
