# 07 — 第 95 轮续卷：部署卡点交接清单

> 上一轮我说「判据自循环，真正红的是 deploy」。本卷去查了它。

## 查清的事实

- CI 里 Cloudflare 凭据**只有一条路径**：`CLOUDFLARE_API_TOKEN`；
- 失败真因：token 缺 **Pages:Edit** ⇒ `Authentication error [code: 10000]` / `Failed to retrieve account IDs`；
- runbook 明令禁止：加 `continue-on-error`、拆 `deploy.needs`、本地裸跑 wrangler、触发公开仓造成半发布；
- 线上 `/_health` 回 `deploy=1a836c3`，本地 HEAD=`60ed43c` ⇒ **落后 58 个提交**。

## 落后不只是判据

58 个提交里有三条用户可感知：

| 提交 | 变化 |
|---|---|
| `70c9346` | 管理端短时令牌 —— 密钥原文不再进浏览器 |
| `d94ae40` | 首屏壳，FCP 1948→516ms |
| `e509df1` | 路由递归预载 + 展台图 400w + 入场动画去透明帧 |

**这不是「只有测试判据没上线」。** 以前把它当纯外务拖着，是低估了。

## 做了什么（不碰凭据）

`scripts/deploy-handoff.mjs` 生成 `docs/deploy-handoff.md`：

- 一句话卡点 + 凭据持有者的一次性动作（补权限 → 更新 Secret → 重跑 → 验字段）；
- **机器复算**落后量与用户可感知提交清单（不手抄 git log）；
- 明写「不要做的事」：不绕门禁、不半发布、不轮换 ADMIN_KEY。

三腿自证：无参 rc=2（不猜线上 sha）、本地不存在的 sha rc=2（不算落后量）、有效 sha rc=0 且清单含机器复算数字。

## 结论

替代通道**确实没有不副作用的**：本地部署绕过门禁、公开仓半发布都不行。
所以本卷不尝试修，而是把交接成本压到 2 分钟并附完整证据，落待办 U-94-1（豁免至 2026-12-08）。

## 补记：交接清单自动取 sha + 第五次截断

- `deploy-handoff` 改为复用 `check-live-shape --json` 的 L3 detail 自动解析线上 sha，不再手抄。同一事实只许一处取数。
- 新增一致性判据：清单里的落后数必须等于 git 实算。
- ⚠️ **第五次整文件重写截断 CHANGELOG**，又被结构地板当场拦下。同一个错犯了五次。
