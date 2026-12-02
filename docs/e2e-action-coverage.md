# e2e-real action 覆盖登记册

> 维护口径：**每个 action 必须在三选一里挂一处**，且理由可审计。
> 三档：`covered`（有 e2e-real 用例真跑）/ `covered-by-ui`（只在浏览器 UI 路径里走到，无直接 API 断言）/ `excluded`（本层不验，写明为什么）。
> 判据：`tests/actionCoverage.test.js` —— 新增 action 而不登记即红；登记的 covered 在 spec 里找不到也算红（防「文档自称已覆盖」）。

## 棘轮（两个地板，方向相反）

> 这一节是**判据的输入**，不是给人看的说明。`tests/actionCoverage.test.js` 直接读这两个数。

- **覆盖地板：31**（`covered` + `covered-by-ui` 合计，只许升不许降）
- **排除上限：6**（`excluded` 合计，只许降不许升）

为什么两个方向都要钉：

| 只会发生的事 | 为什么必须拦 |
|---|---|
| 覆盖数下降 | 删一个用例/挪走一个 action，账面仍然「对账通过」—— 那是最安静的退化 |
| 排除数上升 | 把难验的挪进 `excluded` 就能绿；没有上限，「排除」会变成「暂时不想验」的垃圾桶 |

改这两个数的代价是**显式**的：它们只在这份文件里，动一下就是一次可见的提交，评审时一眼能看见。
这不阻止合理的调整，只是让调整必须被看见 —— 与 `vite.config.js` 的覆盖率阈值同一个路子。


## covered（e2e-real 有真跑）

| action | 验的是什么 | 所在文件 |
|---|---|---|
| `createOrder` | 金额服务端重算 / 起送额 / 满减按折前判定 | `business-chain.spec.ts` |
| `getProducts` | 库存读回、商品列表 | `business-chain.spec.ts` |
| `updateProduct` | 绝对值改库存 + 流水留痕 | `business-chain.spec.ts` |
| `adjustStock` | 不限售商品拒绝调账 | `business-chain.spec.ts` |
| `updateOrderStatus` | 状态机（合法链放行 / 终态不可回退） | `business-chain.spec.ts`、`action-coverage.spec.ts` |
| `getStockMovements` | 分页信封 + 流水之和 == 当前值 | `business-chain.spec.ts` |
| `getOrders` / `getOrder` | 分页信封 / 查不到返回 null | `action-coverage.spec.ts` |
| `getPromotions` | 无档位折扣恒 0 / 有档位按折前判 | `action-coverage.spec.ts` |
| `getAllReviews` / `deleteReview` | 读得到夹具行 / 删除与「幂等回声」语义 | `action-coverage.spec.ts` |
| `getReviews` | /pub 免鉴权可读 | `action-coverage.spec.ts` |
| `createProduct` / `deleteProduct` | 建→公开列表可见→删→消失 | `crud-coverage.spec.ts` |
| `batchUpdateProducts` | 批量改价生效 / 超限明确拒绝（不静默截断） | `crud-coverage.spec.ts` |
| `createSubmission` / `getSubmissions` / `updateSubmissionStatus` / `deleteSubmission` | 提交全生命周期 + 改不存在必须失败 | `crud-coverage.spec.ts` |
| `getSubmissionImages` | 查不到报 `submission_not_found`（不是空数组） | `crud-coverage.spec.ts` |
| `getDashboardStats` | 看板四张图数据源字段齐备（缺一个就静默空白） | `crud-coverage.spec.ts` |
| `getPublicCategories` / `getCatalogOrders` / `getOrderStatus` | 免鉴权可读 | `crud-coverage.spec.ts` |
| `getEventLog` | 缺 orderId 明确报错（不返回空时间线） | `crud-coverage.spec.ts` |
| `getPublicProducts` | 建/删商品的真值面 | `crud-coverage.spec.ts` |
| `deleteOrder` | **进行中才回补**的分支差异（条件写反 ⇒ 库存凭空变多） | `excluded-pressure.spec.ts` |
| `addPublicReview` | 免鉴权写入 + rating 越界被钳到 1..5 | `excluded-pressure.spec.ts` |
| `stalePendingReport` | 只盘不砍：单数**与状态序列**都不许变 | `excluded-pressure.spec.ts` |

## covered-by-ui（只在 UI 路径走到）

| action | 为什么算覆盖 |
|---|---|
| `login` | 走**真实登录表单**（不是 API 直调）：`session-token.spec.ts` 用 `getByLabel('管理密钥')` 填值 + 点「进入后台」按钮，断言令牌落到 `sm_admin_session`、原文不落盘、错钥被拒。这比直接 POST 更强 —— 它连「表单把值传对了」一起验了。 |
| `verifyKey` | 登录成功后 AdminGuard 立刻调它做校验；续登/篡改用例全部依赖它真的被调用并把结果反映到页面上。语义就是「凭这个值判能不能进后台」，而页面进没进是更强的判据。 |

## excluded（本层不验，逐条写理由）

判据：**有没有用户/商家能感知的失败形态**。没有的才允许排除，且理由必须指向别处已有的机器面。

| action | 为什么本层不验 | 谁在守它 |
|---|---|---|
| `aiChat` / `aiAdvice` | 要走 Dify 上游（`DIFY_CHAT_APP_KEY` / `DIFY_ADVICE_APP_KEY`）。本层是**离线桩**，无网；强行验只能验到「网络不可达」这一条，而那不是产品行为。 | `verify:backend` 的 AI 契约组 + `tests/aiContract.test.js`（三态：dify-ok / dify-error / rule 兜底，且断言 `[DIFY_ERROR]` 之外的异常细节不外泄） |
| `addReview` | `/web` 管理端写评价，与已验的 `/pub addPublicReview` **同一条 `addReview` 实现**（backend.js 两处 action 指向同一函数）。`/pub` 那条已验免鉴权写入与 rating 钳制，本层不重复。 | `excluded-pressure.spec.ts` 的 `addPublicReview` 用例 + `verify:backend` 评价组 |
| `batchDeleteProducts` | 批量删是 `deleteProduct` 的**循环封装**（逐 id 调同一个 DELETE，无独立分支），与已验的单删同路径。 | `crud-coverage.spec.ts` 的 `deleteProduct` 用例 + `verify:backend` 批量组 |
| `seedReviews` | 运维命令，不是顾客/商家路径。它的语义是「表空时一次性灌种子」，跑在部署后的人工步骤里；且它跑完会写多行，与验收台的短命库语义冲突。 | `verify:backend` 的种子组（重跑返回 `skipped: true` 的幂等性也验了） |
| `recalculateOrders` | 历史数据修复工具，会**遍历全表分批写**（BATCH=200）。在短命夹具库上验它，验的是空表的循环边界，不是真实修复能力。 | `verify:backend` 的 L 组（优惠明细与总额重算的不变式，直接构造 DB 行） |

## 判据怎么保证这份表不腐烂

`tests/actionCoverage.test.js` 三条：

1. **双向对账**：`docs/api-contract.json` 里的每个 action ⇄ 本登记册的每一行，两边必须相等。新增 action 不登记 ⇒ 红；登记了一个不存在的 action ⇒ 红（幽灵登记）。
2. **covered 必须有真跑**：登记册说是 `covered` 的，在 `tests/e2e-real/*.spec.ts` 里必须能找到 `action: '<名字>'` 字面量。防「文档自称已覆盖」。
3. **excluded 必须写理由且指向别处**：理由列不能是空的或 `TODO`，且必须提到一个具体的守卫面（`verify:backend` 某组 / 某个测试文件）。防「我不知道所以排除了」。

> 这三条同源于本仓治过两次的病：① 文档自称已覆盖、实际没跑（`docs/cli-entrypoints.md` 的 G2 幽灵登记）；② 排除项没有理由，下一轮没人敢动。
