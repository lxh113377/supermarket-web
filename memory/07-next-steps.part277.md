# 07 — 第 96 轮 R17 补充：判据抽查的完整读数

> 主卷只放了结论，这里留可复算的原始读数。

## 自报数字核对

```
$ Get-ChildItem -Recurse src -Filter *.tsx | Measure-Object -Line
  实际 52
$ node scripts/check-a11y-static.mjs
  [a11y-static] GATE-PASS :: scanned 52 tsx files | rules 3 | violations 0

$ Get-ChildItem -Recurse functions -Filter *.js | Measure-Object -Line
  实际 27
$ node scripts/check-logging.mjs
  GATE-PASS logging :: functions 27 件｜裸 console 3 处｜log 出口 25 处
```

两组自报数与盘上实测**精确相等**。

## 变异测试原始输出

**check-csp-static**（删掉 index.html 的 CSP meta）：

```
[csp-static] 扫描 1 个静态 HTML：index.html
  - index.html：没找到 CSP meta（http-equiv=Content-Security-Policy）
[csp-static] FAIL 1 项
RC=1
```

**check-anim-props**（往 redesign.css 注入一个 animation: left 的关键帧）：

```
FAIL A2 :: 1 个关键帧动画了布局或重绘属性：@keyframes r16-mutation-test
          （src/redesign.css:1182）→ left ⇒ 每帧触发 layout/paint；改用 transform + opacity
GATE-FAIL :: 检查 4/4｜rc=1
```

**check-action-authz**（往 backend.js 加一条未登记的写路由）：

```
==== 结果: 8 通过 / 2 失败 ====
失败项:
  - B2 业务写 action 全部已登记（漏登=只读密钥可执行）
  - B8b 读档穷举 ⇄ 路由∪写清单 两侧相等且互斥
```

## hooks/utils 单测覆盖清点（21 件）

```
有   useBusinessHours  useCart  useDashboardCharts  useInlineConfirm
     useShopFilters    assistant-rule  businessHours  chartOptions
     csv  format  imageCompress  images  orderStatus  printUpload
     reviewImages  rovingTabs  shelf-selection  spec-options  variants
无   useMediaQuery（1058B）   useProducts（1205B）      <- R17 补上
```

补完后这两件各有 5 腿 / 3 腿，含负例演习。
