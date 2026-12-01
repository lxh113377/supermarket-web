# 环境变量登记册（唯一真相源，受 `npm run verify:env` 双向对账）

> 本表由 `scripts/check-env-docs.mjs` 校验：代码里引用的每个变量必须有行、有行必须
> 代码还在引用、且**每行都要写「未配置时行为」**。新增 env 不改本表 = 门禁直接判红。
> 种类取值：`secret`（密钥，走 Pages secret，绝不写进仓库）/ `plain`（明文变量）/
> `build`（构建期烘焙进前端产物）/ `绑定`（Cloudflare 资源绑定，不在 Variables 面板手填）。

| 变量 | 种类 | 配置位置 | 未配置时行为 | 用途 |
|---|---|---|---|---|

| `ADMIN_KEY` | secret | Pages → Settings → Variables and Secrets；本地 `.dev.vars` | **fail-closed**：`resolveRole` 返回 null，非公开 action 一律「认证失败」（错误回显不泄露部署态） | 管理端主密钥 |
| `ADMIN_READONLY_KEY` | secret | 同上 | 只读角色不存在：该密钥登录被拒，主密钥与管理写操作不受影响 | 只读查看密钥。**授权面是白名单而非黑名单**：`backend.js` 判 `role === 'readonly' && !ADMIN_READ_ACTIONS.has(action)` ⇒ 默认拒绝，只有登记为可读的 17 个 action（login/verifyKey/各 get*、getSubmissions、getSubmissionImages、getDashboardStats、getEventLog、aiAdvice 等）放行。`ADMIN_WRITE_ACTIONS` 那个集合自第十五轮起**不再承担授权判定**（它只剩契约真相源 + 审计口径两个身份，由 verify:authz 的 B8 对账），所以「禁止一切写操作」这句话只是白名单的**推论**，不是机制本身 —— 拿它当定义会漏掉「新加的读 action 默认对只读不可见」这一半 ｜
| `SESSION_SECRET` | secret | Pages → Settings → Variables and Secrets；本地 `.dev.vars` | **不配也不失败**：缺省回退用 `ADMIN_KEY` 派生签名域，存量部署零配置直接工作 | 管理端**短时令牌**的 HMAC 签名密钥（第 95 轮新增）。配了它就能单独轮换会话签名（旧令牌立刻全体失效），而不动那把「铁律永不轮换」的 `ADMIN_KEY`。不配时签名域 = `ADMIN_KEY`，语义仍是"签名不可逆推原文"，风险与直接用主密钥不同 |
| `ALLOWED_ORIGINS` | plain | Pages Variables（逗号分隔） | 回退内置默认源（`supermarket-web.pages.dev` + `lxh113377.github.io`）并额外放行 localhost/127.0.0.1 本地开发 | CORS 精确放行白名单追加项 |
| `DB` | 绑定 | Pages → Functions → D1 bindings | 响亮失败：`handleAdmin`/`handlePublic` 直接返回「未配置 D1 数据库绑定」，不静默返回空数据 | D1 数据库绑定 |
| `RATE_KV` | 绑定 | Pages → Functions → KV namespace bindings | 限流自动回退 D1 计数（`checkRate` 检测 KV 形态失败即走 `checkRateDB`），限流不失效、只是慢一点 | Workers KV 限流计数（快路径） |
| `PRINT_FILES` | 绑定 | `wrangler.toml` 的 `[[r2_buckets]]`（Pages → Functions → R2 bucket bindings） | `/upload` 返回 `print_storage_unavailable`，前端降级为小文件内联提交（单个 ≤512KB）—— 不静默丢文件 | 打印服务文件本体存储（R2）。**注意**：建桶前需在 Dashboard 先启用 R2，否则 `wrangler r2 bucket create` 报 code:10042；对象公网读依赖下方的 `VITE_R2_PUBLIC_BASE` |
| `CF_PAGES_COMMIT_SHA` | plain | Cloudflare 自动注入（不需手填） | `/_health` 的 `deploy` 字段返回 `null`，其余健康检查项不受影响 | 线上版本可追溯（取前 7 位） |
| `DIFY_BASE_URL` | plain | Pages Variables（须公网可达，CF edge 出网调用） | AI 整链路关闭：`aiAdvice` 走规则版、顾客端导购走本地兜底，功能不缺失 | Dify 服务地址 |
| `DIFY_CHAT_APP_KEY` | secret | Pages → Variables and Secrets | 同 `DIFY_BASE_URL`：缺任一即不发起 Dify 调用，直接降级 | 顾客端导购 Chat App 密钥 |
| `DIFY_ADVICE_APP_KEY` | secret | Pages → Variables and Secrets | 同上：经营建议返回规则版文案 | 管理端经营建议 Completion App 密钥 |
| `ORDER_WEBHOOK_URL` | secret | Pages → Variables and Secrets（第三方端点若含签名/token，整串按 secret 存） | **纯 no-op**：不发请求、不改订单状态、不消耗重试（`webhookTarget` 返回 null 即结束），下单照常成功 | 新订单外部通知投递地址（http/https only） |
| `VITE_CB_API_BASE` | build | `.env` / CI 构建参数（`wrangler pages deploy` 前烘焙） | 前端 `IS_CLOUD=false`，后台静默降级「本地演示模式」——这正是历史上「线上看不到真实订单」的根因，故 CI 的 Build step 必须显式烘焙 | 管理 API 端点 `/web` |
| `VITE_CB_PUBLIC_API_BASE` | build | 同上 | 同上（顾客端拿不到公开接口基址即走本地种子数据） | 公开 API 端点 `/pub` |
| `VITE_R2_PUBLIC_BASE` | build | `.env` / CI 构建参数（R2 bucket 建好并配公网读后才填） | 原样透传 `r2:` 引用（评价图不断言渲染，后端仍只产出 base64/外链）；配后 `r2:<key>` 拼成可渲染地址 | 评价晒图 R2 对象公网基址（迁移就绪，bucket 未建前留空）。**打印服务的后台下载同样读它**：未配置时打印提交的文件条目只显示文件名、不给下载链接 |

| `VITE_CAMPUS_PRINT_URL` | build | `.env` / CI 构建参数（`vite build` 前烘焙） | 回落到内置默认 `/print/#print`（本站同源静态面，直达打印下单视图）。**只接受同源路径**：配成外部域名会被判非法并回落默认（2026-10-22 一手：顾客端在微信里被脚本触发的跨域导航撞上「无法确认本次跳转是否安全」拦截页，打印功能对微信用户直接消失） | 打印页（`/print`）目标地址。本站打印页 = 「校园打印」（CampusPrint-V1）应用本身：其学生端静态面原样落在本站 `/print/`，本项只是它的地址开关（解析与兜底见 `src/pages/print/printApp.ts`）。**分叉不在这里，在运行时（2026-10-23 更正）**：本项只是**可选覆盖**，两个域名都不设它。默认值由 `pickCampusPrintPath(宿主, 配置)` 按 `location.hostname` 现算 —— `*.github.io` 走 `/#/service/print`（纯静态托管跑不了 Pages Functions，同源 `/api` 必 404，应用页对顾客只剩「无法读取服务配置」的死页；本站表单走 `/upload` + `/pub`，两条都有跨域 CORS，实测能提交、后台能取回文件本体），其余宿主走 `/print/#print`（那里同源反代可用）。**为什么一度做成构建期开关又改掉**（一手）：我往 github.io 的 deploy.yml 加过本项，于是同一份源码在两个域名产出**不同的入口 bundle 名**，`scripts/verify-release-parity.mjs` 判「两端不同批」而红 —— 判据没错，红的是我让两端真的不再是同一批产物；挪到运行后一份构建两域通用。仍是**同源路径**二选一 ⇒ 撞不到微信那条跨域导航拦截 |
| `CAMPUS_PRINT_ORIGIN` | plain | Pages → Settings → Variables and Secrets | 打印页的 /api 反代**响亮失败**：`/api/*` 返回 503 `PRINT_APP_UNAVAILABLE`（不静默降级成"看起来像没数据"的空白页） | 「校园打印」应用自己的 Node 后端地址（`functions/api/[[path]].js` 与 `vite.config.js` 的 dev/preview 反代共用；本机默认 `http://127.0.0.1:4328`）。它只认同源，故必须由这一层反代转发 |

## 为什么把「未配置时行为」写成硬判据

对标取证（第十轮）里，litemall 的 `NotifyService.isMailEnable()`（`mailSender == null` 直接
`return`）和 minshop 的 `env.EMAIL` 未配即 `return null` 是**唯一被多家项目共同采用的
安全降级形态**；反面是 medusa 的 notification 模块——provider 未启用时**写一行 FAILURE 并
throw**，等于"没配置也改状态、也消耗重试"。这类差别此前只存在于代码里，读代码的人才看得见；
钉进本表后，任何人（含未来的我）加变量时必须先把降级行为写清楚，门禁再核对它没被删。
