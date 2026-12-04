# 数值上限登记册（唯一真相源，受 `npm run verify:limits` 双向对账）

> 本表由 `scripts/check-limit-provenance.mjs` 校验：**代码里每个「会砍东西」的数值上限**（八类形态 =
> 七种正则形状：拒绝型 `x.length > N` / 截断型 `.slice(0, N)` / 体积型 `N * 1024` / 保留期 `-N days` /
> 分页 `LIMIT N` / 常量上限 `x.length >= SOME_NAME` / 截断上限 `.slice(0, SOME_NAME)`；再加 AST 形状：
> 命名常量 `MAX_*`·`BATCH`·`_MS` 的字面量定义）必须有行、有行必须对得上现状、类别必须合法、依据不得是 TODO。
> ⚠️ 本行原写"六类形态"：第三十六轮补进"常量右值"两半后**没并回来**（又一处只有措辞在守的账，
> 第三十七轮按 `Object.keys(SHAPES).length` 实测 7 更正为八类，含 AST 那一种）。
> **取数面 = `functions/**.js` + `src/**.ts|.tsx`**（第十八轮 M6 起含前端；单点定义在判据的
> `SURFACE_PREFIXES`，C7 会把「面内文件是否都落在声明前缀里 + src/ 是否真在里面」当正向对照跑）。
> 扩面当轮即暴露两处度量器自身的缺陷，都已修机制而非调阈值：
> ① `x.length > 0` / `< 1` 是**非空判断**不是上限（在 functions/ 里恰好一次都没出现，一进 src/ 就造出
> 12 行假上限）⇒ 由 `EMPTY_TEST` 排除；② 同一表达式 `length <= 2 * 1024 * 1024` 会被拒绝型按第一个
> 数字切中，与体积型重复 ⇒ 如实登记并在依据里写明"与体积型同源"，不悄悄改正则把它藏掉。
> 新增一个上限而不登记 = 门禁判红。取值类别：`platform`（外部平台硬约束，必须点名 `PLATFORM_FACTS`
> 里的事实且值不超过它）/ `schema`（列定义逼出来的 —— 本仓 55 个 TEXT 列**无一处列宽约束**，
> 故这类实际是「应用层替列定宽」）/ `product`（产品决定）/ `perf`（性能与配额余量）/ `self`
> （说不出外部约束、纯自定 —— 允许存在，但必须承认自己是拍的）。
>
> 为什么要有这张表（一手动因）：`batchUpdateProducts` 与 `batchDeleteProducts` 挂着同一个 200，
> 但前者语句数 = 1 + n（n=200 => 201 条，撞 D1 免费档每调用 50 查询），后者已在 2026-09-18 压成常数
> （受 SQLite 999 绑定参数约束，200 => 400 参数，安全）。
> **同一个数字、两种命运，且没有一处写着它是从哪来的。**

| 文件 | 类型 | 值 | 来源类别 | 依据 |
|---|---|---|---|---|
| functions/lib/actions/events.js | 常量 | EVENT_TIMELINE_LIMIT_DEFAULT=50 | product | 事件时间线单页默认条数。**这段源码原注释说「判据的八类形状不含 Math.min 钳位 ⇒ 不另立登记行」，第 96 轮 R15 修 CONST_RE 后该说法过期**（这两条常量现在能被 AST 分支识别），故补登记。取值 50 是后台流水页一次读着不累的量级，与 MOVEMENT_PAGE_DEFAULT=30 同族但不同表 |
| functions/lib/actions/events.js | 常量 | EVENT_TIMELINE_LIMIT_MAX=100 | product | 事件时间线单页上限（请求参数经 Math.min 钳到本值，防止一次拉全表）。与 DEFAULT=50 成对：默认 50、调用方可要到 100，再高就拒 |
| functions/lib/actions/products.js | 常量 | SPEC_OPTION_LIMIT=20 | product | 单个商品的可选规格项上限（口味等）。与前端 `src/components/admin/ProductInlineEditForm.tsx` 的同名常量**同值 20**，两侧各写一份（前端 .tsx / 后端 .js，构建面不同），由 tests 的规格测试守住行为一致 |
| functions/lib/actions/stats.js | 常量 | DAY_MS=86400000 | product | 一天的毫秒数，用于把时间戳折算成「近 N 天」窗口。**不是可调上限，是单位换算常量**；判据把它纳面是因为名字命中 `_MS$` 后缀 —— 登记在此说明其性质，避免下次有人当阈值去调 |
| functions/lib/dify.js | 常量 | DIFY_TIMEOUT_MS=20000 | perf | Dify 上游调用的超时。20s 取自「blocking 模式长回复」的实测余量；**前端 AI_TIMEOUT_MS=30000 必须大于它**，否则回答会被前端 AbortController 先掐断（见 src/api/client.ts 同族注释） |
| functions/lib/notify.js | 常量 | WEBHOOK_TIMEOUT_MS=4000 | perf | Webhook 投递超时。取 4s 的理由是投递是旁路（失败 no-op 不阻断主流程），宁可快速放弃也不让下单链路等它 |
| functions/lib/stock.js | 常量 | MOVEMENT_PAGE_DEFAULT=30 | product | 库存流水页默认页长。与 `getOrders` 同口径（后台流水一次拉一页，不做全表） |
| functions/lib/stock.js | 常量 | MOVEMENT_PAGE_MAX=100 | product | 库存流水页单页上限。与 DEFAULT=30 成对：默认 30、请求可要到 100 |
| src/api/client.ts | 常量 | AI_TIMEOUT_MS=30000 | perf | 前端 AI 请求超时，**必须大于服务端 DIFY_TIMEOUT_MS=20000**（源码注释写明：否则 AI 回答会被前端 AbortController 掐断）。这对值是「两侧异名同值约束」，改任一侧都要看另一侧 |
| src/api/client.ts | 常量 | DEFAULT_TIMEOUT_MS=15000 | perf | 普通接口前端超时。与 AI_TIMEOUT_MS 分开是为了让 AI 的长回复不被普通接口的短超时连坐 |
| src/catalogCache.ts | 常量 | CATALOG_CACHE_MAX=200 | perf | 商品目录缓存条数上限。Map 保序 + 超限淘汰最早插入项（近似 FIFO，命中重插等价简易 LRU）；不设上限则长会话下无界增长 |
| src/components/admin/ProductInlineEditForm.tsx | 常量 | SPEC_OPTION_LIMIT=20 | product | 后端 `functions/lib/actions/products.js` 同名常量的前端对侧，**同值 20**。改一侧必须改另一侧，否则前端放行后端拒绝（或反之） |
| src/components/OrdersTab.tsx | 常量 | PAGE_SIZE=20 | perf | 后台订单列表分页页长。订单全量渲染在数据量大时卡顿，按页渲染；20 是「一屏能看完且不频繁翻页」的实测折中 |
| src/db/orders.ts | 常量 | PAGE_SIZE=100 | perf | 增量拉取订单的分页页长（与服务端 getOrders 同口径）。配合 MAX_PAGES=20 ⇒ 单次同步最多 2000 单，是**防止一次拉爆内存**的硬顶 |
| src/hooks/useInlineConfirm.ts | 常量 | DEFAULT_ARM_TIMEOUT_MS=6000 | product | 内联两步确认的武装超时。6s 是「够人看清提示、又不至于误触后长时间挂着待确认态」的实测值；超时后自动解除武装（刷新不复活，待确认态是瞬时意图） |
| src/pages/PaymentPage.tsx | 常量 | POLL_SECONDS=5 | perf | 支付页向店里问到账的轮询间隔。5s 是「到账后用户不至于干等」与「别把 /pub 打爆」的折中；源码注释强调与本文件 setInterval 同一个数，写在一处防两处漂移 |
| src/utils/shelf-selection.ts | 常量 | SHELF_SIZE=8 | product | 首页「今日货架」一次摆 8 件 = 宽档一轨铺满、窄档两行四列（1240px 容器 ÷ 140px 下限实测 8 列不横向溢出；刻意不做横向滚动 —— reduced-motion 闸只纵向滚动）。第 96 轮 R14 把这条上限从 HomePage.tsx 的 slice(0,8) 移到本常量，语义没变；R15 修 CONST_RE 后它才第一次被判据看见 |
| src/utils/shelf-selection.ts | 体积型 | 32 | product | 第 96 轮 R14：首页「今日货架」的 mid 图体积上限 32KB。取值依据＝展台池阈值 30KB 的同族口径（两者都是「首屏/近首屏图片不许太大」），放宽 2KB 是因为货架在第二屏之后（实测 top≈1832px，`loading=lazy` 使视口外的图根本不加载），可以容纳稍大一点的真实商品图。实测八件合计 90.9KB（旧做法按 order 取头八件为 132.1KB，−31%）；判据 `tests/shelfSelection.test.js` 的 S2/S4 双向核（逐件不超阈值 + 合计必须比老做法省） |
| src/utils/assistant-rule.ts | 截断型 | 3 | product | 第 96 轮 R12：AI 导购的本地规则引擎 `suggest()` 取前 3 件在售商品做热销推荐，与后端 `functions/lib/dify.js` 的 `suggest()` **同值同口径**（后端也是 `products.slice(0, 3)`）；两侧一旦不等，演示模式与线上模式推荐的件数会不同，由 `tests/assistantRuleParity.test.js` 的 P2 逐条对账兜住 |
| src/components/brand/MarketHero.tsx | 截断型 | 3 | product | 首页展台「今日三件」桌面档固定展示 3 件拍立得（v3 设计定式，exhibits 三档位 back/front/side）；随机池再大也只取前 3，档位类名只有三个 |
| src/components/brand/MarketHero.tsx | 截断型 | 2 | product | 窄档（≤900px，与 CSS 藏第三件的断点同一个数）拍立得两件并排（三件在 320px 互相叠压被 reachability 闸判遮死，实测后收敛为 2）；随机池取前 2 与桌面同源。2026-10-26 第 91 轮把 JS 侧断点从 767 提到 900：旧写法在 768–900px 之间渲染三件而 CSS 只藏到 767 ⇒ 该区间第三件「存在但不可见」 |
| functions/_health.js | 截断型 | 7 | perf | 探活响应只回短版本串：slice(0,7) 取 git 短 SHA 长度，避免把完整 SHA 或异常长值塞进高频探活响应体 |
| functions/lib/actions/ai.js | 分页 | 2000 | perf | aiAdvice 全量取近 N 单做规则兜底分析：2000 = 店内订单量级（实测存量 49 单）约 40 倍余量，取「一次拿完且不打爆行数配额」的上界 |
| functions/lib/actions/ai.js | 截断型 | 40 | product | 匿名访客标识 pub-<ip 前 40> ：Dify 侧只需稳定不冲突，40 容得下 IPv6 全文且远小于 Dify 字段上限 |
| functions/lib/logger.js | 截断型 | 300 | self | 日志单字段收成 300 字：日志行的全部价值在于"一行一条、可被检索"，未截的 Error 整串会把一条记录撑成多行；`scrubValue` 里字符串/Error/序列化对象三支共用这一个上限（改一处即改全部）。撤销条件：出现"信息正好被截掉导致排障失败"的实例并附当场样本，届时调大而不是另开第二支上限 |
| functions/lib/actions/orders.js | 常量 | BATCH=200 | perf | recalculateOrders 每页行数（while + LIMIT/OFFSET）：200 行 JSON items 远低于 d1_statement_bytes（100000 bytes/语句），再大就要担心单语句体积撞墙 |
| functions/lib/actions/orders.js | 分页 | 10 | product | 90 s 去重窗内同房间最多取 10 张单做指纹比对：正常连点只产生 1~2 张，10 是同一房间短时间连点的经验上界 |
| functions/lib/actions/orders.js | 分页 | 200 | perf | stalePendingReport 超时单盘点页大小 200：与 BATCH 同值同因，看板一次读完不触发二次分页 |
| functions/lib/actions/orders.js | 截断型 | 200 | schema | remark 入库前截 200 字：schema.sql 里 remark 是 TEXT，全仓 55 个 TEXT 列无一处列宽约束（grep VARCHAR( 命中 0）=> 长度实由应用层定；200 对齐后台备注框可视高度 |
| functions/lib/actions/orders.js | 截断型 | 40 | schema | roomNumber 截 40：幂等键格式「房间号@reqId#指纹」，40 保证键长可控且容得下「楼-单元-房号」最长写法 |
| functions/lib/actions/orders.js | 截断型 | 50 | schema | wechat 截 50：微信号官方上限 5~20 字符，50 给备注型长串留余量，防粘贴整段文本入库 |
| functions/lib/actions/orders.js | 截断型 | 64 | schema | requestId 清洗后截 64：客户端给的是 uuid 形态，64 足够；同处已剔除非 [\w:.-] 字符，防用户输入直接进索引列 |
| functions/lib/logger.js | 截断型 | 64 | self | trace 清洗后截 64 字：`x-request-id` 是**请求方自己就能写**的头，不设上限＝让请求决定日志行长度和响应体大小（第六十轮实测旧行为：5000 字头 → 5000 字 trace，绕开本文件 300 字那条对每个字段都执行的规矩）。取值上界对照：本轮实测 `curl -I https://supermarket-web.pages.dev/_health` 回 `CF-RAY: a43d3ddddcb3d908-LAX`（响应头形态 = 20 字），而同一次部署的**线上响应体**实测 `trace` 只有 `a43d6daa8a3c58da`（16 字）⇒ Worker 侧读到的 cf-ray 不含机房后缀，本地 `sanitizeTrace('…-LAX')` 原样保留可证截短不是白名单所为），uuid 型 x-request-id = 36 字 ⇒ 64 留一倍以上余量，且与 orders.js 的 requestId 64 同族同值（两处共用同一字符白名单 [\w:.-]）。撤销条件：出现真实 trace 被截到 64 字导致对不上日志的样本 |
| functions/lib/actions/products.js | 分页 | 1000 | perf | 全量取商品 1000 行：店内 SKU 量级（实测 54）20 倍余量，1000 行窄字段远低于 100 KB/语句 |
| functions/lib/actions/products.js | 分页 | 200 | perf | 分类下商品预览 200：后台单分类可见上界，超出即应搜索而非继续翻 |
| functions/lib/actions/products.js | 截断型 | 20 | product | 口味 label 截 20 字：SPEC_OPTION_LIMIT=20 管个数、20 字管单条宽度，两者合起来让后台口味 chips 不换行 |
| functions/lib/actions/products.js | 常量 | BATCH_UPDATE_MAX=20 | platform | 按 d1_queries_per_invocation_free 推导：本 action 语句数 = 1 + 2n（第五十六轮 E7 起每件最多两条 —— UPDATE + 改到 stock 时的那条流水 INSERT），20 => 41 条 < 50，留 9 条给鉴权/限流/审计；前端 BATCH_UPDATE_CHUNK 必须等值，由 tests/batchChunkContract.test.js 钉住。**本轮由 40 降为 20**：40 在 1+2n 下会到 81 条，直接撞 D1 免费档每调用 50 查询 |
| functions/lib/actions/reviews.js | 分页 | 1000 | perf | 评价全量导出 1000 条：与商品导出同族上界 |
| functions/lib/actions/reviews.js | 分页 | 500 | product | 单商品评价展示 500：顾客端评价区上限，超出走「没有更多」 |
| functions/lib/actions/reviews.js | 截断型 | 20 | schema | 评价用户名截 20：微信昵称常见长度上限 |
| functions/lib/actions/reviews.js | 截断型 | 500 | schema | 评价正文截 500 字：UGC 入库长度上界，防长文撑爆列表（TEXT 无列宽约束，同 orders.remark） |
| functions/lib/actions/reviews.js | 拒绝型 | 3 | product | 每条评价最多 3 张图：产品决定（顾客实拍场景），不是技术约束 |
| functions/lib/actions/stats.js | 分页 | 1000 | perf | 看板聚合取数上界 1000 行/查询：与商品导出同族 |
| functions/lib/actions/stats.js | 分页 | 5000 | perf | 订单趋势聚合 5000：看板一次算完 30 日曲线不做分片，5000 是当前量级乘百倍余量，超出即须改为 SQL 侧聚合 |
| functions/lib/actions/stats.js | 截断型 | 10 | product | Top10 榜单截 10：看板卡片高度决定的展示上界 |
| functions/lib/actions/submissions.js | 分页 | 1 | perf | 取单条详情用 LIMIT 1：语义就是只要一行 |
| functions/lib/actions/submissions.js | 分页 | 500 | product | 服务申请列表展示 500：后台一屏可滚上限，超出需筛选 |
| functions/lib/actions/submissions.js | 截断型 | 200 | schema | 表单备注类字段截 200：与 orders.remark 同族（TEXT 无列宽约束） |
| functions/lib/actions/submissions.js | 截断型 | 50 | schema | 联系方式/姓名等短字段截 50：与 orders.wechat 同族 |
| functions/lib/actions/products.js | 常量 | BATCH_DELETE_MAX=200 | platform | 删除件语句数是常数（1 存在性 + 1 批量删），受的是 sqlite_bound_params（999 绑定参数/语句）：N=200 => 单语句 200 参数，余量充分。与上面 20 不同值是有原因的，不是笔误 |
| functions/lib/dify.js | 截断型 | 3 | product | 给 Dify 的规则问答取前 3 条命中：提示词实测够用的最小值 |
| functions/lib/dify.js | 截断型 | 5 | product | 给 Dify 的商品候选取前 5 条：导购一轮推荐的产品上界 |
| functions/lib/security.js | 保留期 | 90 | product | security_events 保留 90 天后裁剪：审计留痕窗口为安全侧拍定，配合 5% 概率裁剪控表体积（2026-08-28 注释） |
| functions/lib/security.js | 截断型 | 16 | schema | IP/指纹派生短字段截 16：够放 IPv4 全文 |
| functions/lib/security.js | 截断型 | 500 | schema | detail 列截 500：审计明细上界，防一条异常长串把表撑大（TEXT 无列宽约束） |
| functions/lib/security.js | 截断型 | 64 | schema | keyFingerprint 相关串截 64：哈希/uuid 形态长度，与 orders.requestId 同族 |
| functions/lib/security.js | 截断型 | 8 | schema | 结果码/前缀类短字段截 8 字：与同文件 detail 截 500、fingerprint 截 64 同族，审计表列宽由应用层自定 |
| functions/lib/stock.js | 截断型 | 200 | schema | 流水 note 截 200：与 orders.remark / submissions 备注同族（stock_movements.note 是 TEXT，无列宽约束，长度由应用层定） |
| functions/lib/stock.js | 截断型 | 32 | schema | 流水 actor 截 32：调用方只会是 admin/pub/system 与后台账号短标识，32 够放且防止把任意串塞进对账依据列 |
| functions/lib/stock.js | 截断型 | 64 | schema | 流水 refId 截 64：存 o_/p_ 前缀单号（genId 产物），与 orders.requestId、security.keyFingerprint 的 64 同族 |
| functions/lib/actions/stock.js | 截断型 | 200 | schema | adjustStock 入口对 payload.note 先截 200 再交给 normalizeMovement：与 lib/stock.js 那把同名尺同值，两处都要有是因为**入口收敛防的是超长串进 errors/审计日志**，写入侧那把防的是进库；删任一侧另一侧就独自承担 |

| functions/lib/shared.js | 常量 | MIN_DELIVERY_AMOUNT=6 | product | 起送金额定义处（2026-10-22 老大立规「购买物品总价低于六元不配送」）。**判定口径 = 折前商品小计**：这条规矩管"这一单值不值得跑一趟"，而满减是商家自己让利的营销动作，按折后实付判会让一条「满 8 减 5」把起送线打到门槛下（等于营销配置擅改商家规矩）。消费侧见 functions/lib/actions/orders.js 的 below_min_delivery 与前端 src/data/deliveryLimits.ts；两侧同值由 tests/minDeliveryParity.test.ts 钉 |
| src/data/deliveryLimits.ts | 常量 | MIN_DELIVERY_AMOUNT=6 | product | 服务端同值的前端镜像（两条构建链共享不了模块，同 submissionLimits.ts 先例）。屏上文案（首页/购物车/确认页/详情页/AI 助手）一律由这一处渲染，禁止在页面里再写一个 6 —— 那是第二真相源 |
| src/auth.ts | 常量 | BATCH_UPDATE_CHUNK=20 | platform | 前端批量改价分片大小，必须等于服务端 BATCH_UPDATE_MAX=20（那边按 d1_queries_per_invocation_free=50 推导：第五十六轮 E7 起语句数 1+2n ⇒ 41<50）；两侧等值由 tests/batchChunkContract.test.ts 钉住。**本轮随服务端由 40 降为 20**，不同笔就会造成前端一次请求打爆服务端预算 |
| src/components/admin/ProductInlineEditForm.tsx | 截断型 | 9 | product | 商品图册保存前只提交前 9 张：一屏约 3×3，再多没人翻到。**第三十五轮起服务端 createProduct/updateProduct 对 >9 直接拒（too_many_images）**，前端截断不再独自承担上限 |
| functions/lib/actions/submissions.js | 常量上限 | MAX_SUBMISSION_FILES | product | 第三十五轮补的服务端条数 cap，与前端同值（此前只有前端有 cap，直接 POST 可塞任意多张）。**2026-10-07 由 5 抬到 9**：打印服务一次要交多页文档，5 个装不下；9 与后台商品图册同值同族。定义移入 `functions/lib/shared.js`，本行只记消费侧。不用 d1_statement_bytes 反推：线上实测单条提交 images 最大 442KB（本文件注释）仍写成功 ⇒ 100KB 只管语句文本、不含绑定参数，拿它当图片上限会得出错误结论 |
| functions/lib/actions/submissions.js | 常量上限 | MAX_INLINE_PRINT_CHARS | perf | 定义 = 700000 字符（≈512KB 二进制）：打印服务在 R2 未就绪时改走**内联降级**（文件本体入 D1）的单文件上限。依据是同文件那手 442KB 实测（绑定参数不计入 100KB 语句预算），90,000 那把尺对文档过紧；再往上会让单条 INSERT 逼近 Worker 请求体与内存，故止于此 |
| functions/lib/actions/submissions.js | 常量 | MAX_INLINE_PRINT_CHARS=700000 | perf | 打印服务在 R2 未就绪时改走**内联降级**（文件本体入 D1）的单文件字符上限，约 512KB 二进制。取值依据是同文件那手 442KB 实测（绑定参数不计入 100KB 语句预算），90,000 那把尺对文档过紧；再往上会让单条 INSERT 逼近 Worker 请求体与内存，故止于此 |
| functions/lib/actions/submissions.js | 常量 | MAX_INLINE_PRINT_TOTAL_CHARS=2000000 | perf | 内联降级下 9 个文件的合计字符上限，约 1.4MB 二进制（≈ 单文件上限 ×3，打印场景实测多为 1~3 个文件、单个几百 KB）。超出即要求改走 R2 或减少张数 |
| functions/lib/shared.js | 常量 | MAX_SUBMISSION_FILES=9 | product | 服务提交条数上限的定义处（消费侧见 submissions.js 与前端 ServiceFormPage/打印页）。2026-10-07 由 5 抬到 9，动因是打印服务的多页文档；9 与后台商品图册同值同族（一屏 3×3 的可视上界）。前端 `src/data/submissionLimits.ts` 同值，由 tests/printCapParity.test.ts 钉住 |
| functions/lib/shared.js | 体积型 | 20 | product | `PRINT_FILE_MAX_BYTES` = 20MB：打印单文件上限，压在 Workers 免费档 100MB 请求体之下留 5 倍余量；校园打印实际文件实测 1~8MB。前端 `src/pages/print/print.config.ts` 同值，由 tests/printCapParity.test.ts 钉住 |
| functions/upload.js | 截断型 | 120 | schema | 上传文件**名**入库前截 120 字：文件名由客户端自报且可任意构造，不设上限即让请求方决定 D1 这一列的行宽（与 orders.js 的 requestId 截 64 同族，取 120 是因为要容得下中文长课件名） |
| functions/lib/actions/products.js | 拒绝型 | 9 | product | 第三十五轮补：与 ProductInlineEditForm 的 slice(0,9) 同值。服务端从"只查 scheme"升到"也查条数"，两处出口（createProduct/updateProduct）同笔加，缺一侧就会被另一侧绕过 |
| functions/lib/actions/orders.js | 常量上限 | BATCH | perf | 全表扫描的分页批大小（定义 = 200）；`rows.length < BATCH` 只是"取到底了"的提前退出，不是用户可感上限 ⇒ 记 perf 不记 platform |
| functions/lib/actions/products.js | 常量上限 | BATCH_UPDATE_MAX | platform | 定义 = 20。第五十六轮 E7 起更新链是 **1+2n** 条语句（预读 1 + 每件 UPDATE + 改到库存时那条流水 INSERT），n=20 ⇒ 41 条，压在 d1_queries_per_invocation_free（免费档 50 查询/调用）之内；与下面 200 不同值是有原因的，不是笔误。**本行上一轮漏改**：同名常量有「常量」与「常量上限」两种形状，当时只改了前者，于是这句还写着 `1+n、n=40 安全`——第五十七轮由新腿 C11 当场抓到（行号与值都是断言） |
| functions/lib/actions/products.js | 常量上限 | BATCH_DELETE_MAX | platform | 定义 = 200。删除件语句数是常数（1 存在性 + 1 批量删），受的是 sqlite_bound_params（999 绑定参数/语句）⇒ 单语句 200 参数，余量充分 |
| functions/lib/actions/products.js | 常量上限 | SPEC_OPTION_LIMIT | product | 定义 = 20，一条商品的可选口味上限（后台一屏药丸按钮的可视容量 + 订单快照 spec 串长度一起定的）。第三十六轮才进普查面：右侧是常量名，旧「拒绝型」形状只认数字 ⇒ 这条以前结构性隐形 |
| src/components/admin/ProductInlineEditForm.tsx | 常量上限 | SPEC_OPTION_LIMIT | product | 同一上限的前端侧（定义 = 20）。两条构建链不能共享模块 ⇒ 常量必然双写，同值由 tests/limitCapParity.test.ts 钉住（改了任一侧另一侧不跟 ⇒ 契约红） |
| src/components/product/ReviewForm.tsx | 常量上限 | MAX_REVIEW_IMAGES | product | 前端评价张数上限（定义 = 3），必须等于服务端 reviews.js 的 `clean.images.length > 3`。第十八轮的教训：当时前端与文案都是 5、服务端退 3 ⇒ 顾客照屏上指示操作必然失败 |
| src/db/orders.ts | 常量上限 | PAGE_SIZE | perf | 定义 = 100，订单增量拉取的页大小；`rows.length < PAGE_SIZE` 是停止条件而非业务上限（与 OrdersTab 的 UI 分页 20 是两个不同的数，别混） |
| src/components/admin/ProductInlineEditForm.tsx | 截断上限 | FLAVOR_MAX_LEN | product | 口味名输入截到 20 字（定义 = 20，输入框 `maxLength` 同用这个常量）。对侧是服务端 `sanitizeSpecOptions` 的 `slice(0, 20)`（products.js:96）——**前端常量、后端字面量**，以前两侧都扫不到；同值由 tests/limitCapParity.test.ts 钉住 |
| src/components/product/ReviewForm.tsx | 截断上限 | MAX_REVIEW_IMAGES | product | 批量压缩选图并入时按上限截断（:41 与 :42 两处，同一常量）。值必须等于服务端 reviews.js 的 `> 3`，否则"选了 4 张只留 3 张"与"整条被退"两种命运取决于哪侧先跑 ⇒ 契约见 tests/reviewImageCapContract.test.ts |
| src/components/DashboardTab.tsx | 截断型 | 10 | product | 看板"日期"标签取 ISO 串前 10 位（YYYY-MM-DD）：日历日粒度，不是容量上限；与 src/localStore.ts 的 date 同源同形 |
| src/components/OrdersTab.tsx | 截断型 | 10 | product | 导出 CSV 文件名里的日期戳截 10 位（YYYY-MM-DD）：命名粒度，不参与数据裁剪 |
| src/components/product/ProductGallery.tsx | 拒绝型 | 1 | product | 不是容量上限，是"有没有第二张"的可用性阈值：>1 才渲染上一张/下一张箭头。登记它的唯一目的是让普查面不留洞 |
| src/components/product/ProductGallery.tsx | 拒绝型 | 2 | product | 同上阈值的反向写法（<2 时禁用滑动切换）。两张图以下退化成单图展示 |
| src/components/product/ReviewForm.tsx | 常量 | MAX_REVIEW_IMAGES=3 | product | 评价配图张数上界，必须等于服务端 reviews.js 的 >3；第十八轮把 src/ 纳入普查面时才发现前端写 5、文案也印"最多 5 张" ⇒ 顾客按提示选到第 4 张整条被退回。等值由 tests/reviewImageCapContract.test.ts 钉住 |
| src/components/product/ReviewForm.tsx | 体积型 | 10 | product | 原图文件大小门槛 10MB：超过就不进压缩队列（再压也压不进 base64 上传），前端侧决定，服务端不重复查原图体积 |
| src/components/product/ReviewList.tsx | 截断型 | 10 | product | 评价日期展示 YYYY-MM-DD：与 DashboardTab 同形同因 |
| src/components/product/ReviewList.tsx | 截断型 | 5 | product | 评价列表每张卡最多渲染 5 张缩略图。**注意**：提交侧上限是 3，展示侧留 5 是给历史数据（早期前端允许 5）留可视面，不是新的写入许可 |
| src/components/ProductsTab.tsx | 截断型 | 2 | product | 行内分类标签最多显示 2 个（"饮品 · 低糖"这种），多了把行撑爆；数据侧不裁剪，仅展示 |
| src/components/ReviewsTab.tsx | 截断型 | 10 | product | 后台评价表日期列 YYYY-MM-DD：与 DashboardTab 同形同因 |
| src/db/orders.ts | 常量 | MAX_PAGES=20 | perf | 管理端增量拉单最多 20 页（每页 100 ⇒ 2000 单）：防服务端 hasMore 异常时前端死循环；店内订单量级实测 49 单，20 页是 40 倍余量的硬止损 |
| src/db/orders.ts | 截断型 | 64 | schema | requestId 送服务端前截 64：与服务端 orders.js 的 requestId 截 64 同值同因（uuid 形态），防粘贴长串进幂等键 |
| src/localStore.ts | 截断型 | 10 | product | 本地演示模式评价日期 YYYY-MM-DD |
| src/localStore.ts | 截断型 | 5 | product | 本地演示模式每张评价最多存 5 图：与 ReviewList 展示侧同值（写入侧真实上限已收敛成 3，见 MAX_REVIEW_IMAGES） |
| src/localStore.ts | 截断型 | 500 | schema | 本地演示模式评价正文截 500 字：对齐服务端 checkPublicText(clean.text, 500)，两侧不一致会出现"云端收、本地丢一半" |
| src/pages/CustomerPage.tsx | 截断型 | 5 | product | 搜索建议下拉最多 5 条：再长就超出下拉可视区，且顾客本可以直接回车进结果页 |
| src/pages/OrderConfirmPage.tsx | 体积型 | 5 | product | 付款截图原图 ≤5MB 才进压缩：下单必附凭证的场景实拍常见 2~4MB，5MB 是"明显误传大文件"的分界 |
| src/pages/ServiceFormPage.tsx | 常量上限 | MAX_SUBMISSION_FILES | product | 服务提交图片总数上限：产品决定。**第三十五轮起服务端 createSubmission 同值拒绝（too_many_images）**，这一行不再是全链唯一 cap ⇒ 两侧同值的契约已成立。**2026-10-07 随服务端由 5 抬到 9**（打印服务驱动，前端常量收口在 `src/data/submissionLimits.ts`） |
| src/pages/ServiceFormPage.tsx | 常量上限 | MAX_PRINT_FILES | product | 打印表单的文件个数上限（2026-10-23 新增 'file' 字段型时接的）：取 `src/pages/print/print.config.ts` 的 MAX_PRINT_FILES=9，与同文件上一行的 MAX_SUBMISSION_FILES 同值同族（9 = 后台商品图册一屏 3×3 的可视上界），**不另立第三个数**；张数与扩展名两端同值由 tests/printCapParity.test.ts 钉住 |
| src/data/submissionLimits.ts | 常量 | MAX_SUBMISSION_FILES=9 | product | 条数上限的**前端定义处**（服务端定义见 `functions/lib/shared.js` 同名常量）。两条构建链不能共享模块 ⇒ 必然双写，同值由 tests/printCapParity.test.ts 钉住；取值 9 的动因与同族对照见 shared.js 那行 |
| functions/upload.js | 截断型 | 7 | schema | 上传文件 key 的月份段取 ISO 串前 7 位（YYYY-MM）：与看板日期标签那两条同形同因，是**命名粒度**不是容量上限 —— 登记它只是为了让普查面不留洞 |
| src/pages/print/print.config.ts | 常量 | MAX_PRINT_FILES=9 | product | 打印页自己的张数上限：与 `src/data/submissionLimits.ts` 的 MAX_SUBMISSION_FILES 同源（本文件 re-export 它），不另立一个数；两处同值由 tests/printCapParity.test.ts 钉住 |
| src/pages/print/print.config.ts | 体积型 | 20 | product | 打印单文件上限 20MB（前端侧镜像）：与 `functions/lib/shared.js` 的 PRINT_FILE_MAX_BYTES 同值，由 tests/printCapParity.test.ts 钉住。选值理由见服务端那行 |
| src/pages/print/print.config.ts | 体积型 | 512 | perf | `MAX_INLINE_UPLOAD_BYTES` = 512KB：云存储未就绪时**内联降级**的前端侧单文件门槛。必须与服务端 MAX_INLINE_PRINT_CHARS（700,000 字符 ≈ 512KB 二进制）同量纲，否则会出现"前端放行、服务端拒" |

| src/pages/ServiceFormPage.tsx | 体积型 | 10 | product | 单张原图 ≤10MB 门槛：与 ReviewForm 的 10MB 同因（压不动就别上传） |
| functions/lib/shared.js | 常量 | MAX_STATEMENT_PAYLOAD_CHARS=90000 | platform | 第三十七轮 R37-H2 的唯一一把尺：90,000 = 平台事实 `d1_statement_bytes = 100000 bytes/语句` × (1 − 10% 余量)，余量给 SQL 关键字、items JSON 与转义膨胀。一手实测把改前的三条旧尺全判成虚设 —— 本仓 `public/` 现有 115 张图 base64 后 p50≈29,677 / p90≈103,298 / max≈204,538 字符，**p90 就已越过平台预算**，故 `800 * 1024` 与 `2 * 1024 * 1024` 放行后必然在平台层失败（用户看到"下单失败"而不是"图太大"）。量纲结案：base64 是 ASCII ⇒ 1 字符 = 1 byte，"字符数"与"语句字节数"同尺可比，第十七轮 M5 那句"须先统一量纲再谈等值"到此关闭 |
| functions/lib/actions/orders.js | 常量上限 | MAX_STATEMENT_PAYLOAD_CHARS | platform | 付款截图单张长度守卫，引用 shared.js 那把尺（不另拍数字）：一条订单 = 一行 INSERT = 一份语句预算；出处 = 平台事实 `d1_statement_bytes = 100000 bytes/语句`（经 `MAX_STATEMENT_PAYLOAD_CHARS` 派生，见 shared.js 那行） |
| functions/lib/actions/orders.js | 常量 | MAX_QUANTITY_PER_LINE=99 | product | 第三十七轮 R37-H3 补的服务端数量上界。取值＝**继承本项目在册的产品决定**：详情页步进器硬顶 99（`src/pages/ProductDetailPage.tsx`，本轮起改为 import 本常量族的前端镜像，不再写字面量）。改前 `orders.js` 只判 `Number.isInteger(qty) && qty > 0` ⇒ 数量无界，且 `stock = -1` 不限售项跳过库存扣减 ⇒ 10⁹ 件的订单在服务端合法。对标：`saleor/saleor` `saleor/site/models.py:23 DEFAULT_LIMIT_QUANTITY_PER_CHECKOUT: Final[int] = 50`（站点可配默认值，非行业常数；超限抛 `QUANTITY_GREATER_THAN_LIMIT`）、`medusajs/medusa` 不设数量上界只校库存（`INSUFFICIENT_INVENTORY` + zod `quantity.gt(0)`）⇒ 两家的共同点是"这个数必须是产品决定"，故本轮不擅自改成 50 |
| functions/lib/actions/reviews.js | 常量上限 | MAX_STATEMENT_PAYLOAD_CHARS | platform | 评价单张图守卫（改前 `800 * 1024` 落在平台预算之外，形同虚设）；出处 = 平台事实 `d1_statement_bytes = 100000 bytes/语句`（经 `MAX_STATEMENT_PAYLOAD_CHARS` 派生，见 shared.js 那行） |
| functions/lib/actions/submissions.js | 常量上限 | MAX_STATEMENT_PAYLOAD_CHARS | platform | 服务提交单张图守卫（改前 `2 * 1024 * 1024` ≈ 平台预算的 21 倍）；出处 = 平台事实 `d1_statement_bytes = 100000 bytes/语句`（经 `MAX_STATEMENT_PAYLOAD_CHARS` 派生，见 shared.js 那行） |
| src/cart.ts | 常量 | MAX_QTY_PER_LINE=99 | product | 前端加购封顶，与 `orders.js` 的 `MAX_QUANTITY_PER_LINE` 同值（等号由 `tests/limitCapParity.test.ts` 钉）；选封顶而非"拒绝加购"：本地状态出现一个下单必被拒的形状更难解释 |
| src/utils/imageCompress.ts | 常量 | MAX_IMAGE_DATAURL_CHARS=90000 | platform | 前端图片 dataUrl 预算，与 shared.js 那把尺同值（两条构建链物理上共享不了模块 ⇒ 由契约测试钉等号，先例见 `src/auth.ts` 的 BATCH_UPDATE_CHUNK）；出处 = 平台事实 `d1_statement_bytes = 100000 bytes/语句`（与 shared.js 那行同值） |
| src/components/product/ReviewForm.tsx | 常量上限 | MAX_IMAGE_DATAURL_CHARS | platform | 压缩后按同一预算过滤，并把"跳过"提示改成带数字的可核对文案（改前文案只说"部分图片过大"，没说多大）；出处 = 平台事实 `d1_statement_bytes = 100000 bytes/语句`（经 `MAX_STATEMENT_PAYLOAD_CHARS` 派生，见 shared.js 那行） |
| src/components/service/AnswerShelf.tsx | 常量 | MAX_HITS=3 | product | 「答案里长出货架」的件数上限：聊天气泡里排一排卡片，超过三件就把对话本身挤没了（注释原文口径）。普查器把三种形状各报一行（常量定义 / 常量上限引用 / 拒绝型比较），登记同值的三行使 C2 的三类形状各自闭合 |
| src/components/service/AnswerShelf.tsx | 常量上限 | MAX_HITS | product | 同上上限的**引用侧**（`hits.length >= MAX_HITS` 为停止条件）：不是业务容量而是展示上限，超过就把对话挤没了；与常量定义行同值由同一处代码天然保证（同一文件同一常量） |
| src/components/service/AnswerShelf.tsx | 拒绝型 | 3 | product | 同上上限的反向写法来源：普查器把 `hits.length >= MAX_HITS` 也按「拒绝型 + 字面值 3」归档（Babel 对常量折叠的读法），登记它只为让普查面不留洞 —— 三个形状是同一件事的三次观测，不是三个独立上限 |
## 平台档位假设（C6 读取本节）

- 当前档位登记：**Free** ⇒ D1「每调用查询数」预算取 `d1_queries_per_invocation_free = 50`。
- 为什么必须登记：Free 50 与 Paid 1000 差 20 倍，同一个上限在一个档位下安全、在另一个档位下必然半途抛错。
- 本仓无 Cloudflare 凭据 ⇒ 判不出实际档位，按**最坏情况（Free）**设防；改档位时须同步复核
  `BATCH_UPDATE_MAX`（当前 20 由 50 推导，语句数口径 1+2n）与所有 `platform` 类登记行。
- 未登记本节 ⇒ `npm run verify:limits` 的 C6 判红（引用了档位相关事实却不写取哪个数）。
