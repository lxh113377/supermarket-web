# 部署卡点交接清单（自动生成，勿手改）

> 生成时：HEAD=9e4abf1｜线上=1a836c3｜落后 154 个提交

## 一句话卡点

CI 的 CLOUDFLARE_API_TOKEN **账号资源 scope 为空**：
  GET /accounts 返回 result=[] / total_count=0（这枚 token 一个账号都看不见）
  => GET /accounts/<id>/pages/projects HTTP 403 Authentication error [code: 10000]
  => wrangler 连带报 Failed to automatically retrieve account IDs

**这不是「缺 Pages:Edit 权限」**（前几轮如此记，方向错了）。
只补 Pages:Edit 仍然不行：/accounts 还是空的，wrangler 仍取不到 account id。
runbook 明确禁止给它加 continue-on-error 或拆 deploy.needs。

## 凭据持有者的一次性动作（约 2 分钟）

1. Cloudflare 控制台 → My Profile → API Tokens → 找到 CLOUDFLARE_API_TOKEN 对应 token；
2. **关键一步**：Account Resources 里必须包含账号 04b1466b2606b678a332fe6f26aa87ec（至少 Read）。
   若这一栏是空/未选，token 就看不见任何账号 —— 这才是当前的真实病灶；
3. Permissions 至少给 Account → Cloudflare Pages:Edit + Account → Account Settings:Read

## 为什么要尽快补

线上落后 154 个提交，其中影响用户的不只是测试/判据：

| 提交 | 用户可感知的变化 |
|---|---|
| 70c9346 | 管理端会话改短时令牌 —— 密钥原文不再进浏览器 |
| d94ae40 | 首屏壳落地，FCP 1948→516ms |
| e509df1 | 路由递归预载 + 展台图 400w + 入场动画去透明帧 |

（以上三条为 1a836c3 之后实测存在；完整清单见下方机器输出。）

## 实测原始清单

```
f8c3f12 refactor(types): useDashboardCharts 用 ECharts 官方类型替换 any
0d581a4 fix(images): 两条「待议」查到底 —— serif 改判、货架图证伪、补 mid/800w 对账
d911569 fix(touch): 助手页触控目标补齐到 44px（chips 30px / faq 行 41-42px）
39a550d fix(a11y): 修掉 R19 引入的 skip-link 回归，并写清 verify 不覆盖 visual
03f262f fix(touch): 每页都有的返回按钮只有 36x36，抽成一个类统一外扩到 44
2af211f fix(a11y): skip-link 注释与实现不一致，白送 0.0284 CLS
dc5e7bf perf(home): 首屏复验 —— 量出 loading=lazy 在货架上本来就是无效的
40bbc22 fix(gate): 上限判据看不见 17 条后端硬约束（CONST_RE 结构性缺陷）
ff4324c fix(home): 今日货架内容单一 + 体积失控（同一个根因）
235de51 feat(assistant): 补顾客端 2 个 e2e 面 + 修导购在演示模式完全不可用
964953c perf(images): 展台图去随机化尾部（P90 51.6->27.6KB）+ 修 R7 两个真 bug
f97c5b3 perf(images): 首屏图补 520w 中档（Image 191->79KB，FCP 1188->900ms）
fff1f7f perf(images): srcset 修说谎的宽度 + 新增 520w 中档（DPR3 手机省 46%）
074b401 perf(css): 动画只走合成层 + 立「动画属性闸」（第 96 轮 R3）
70c9346 feat(auth): 管理端会话改短时令牌 —— 密钥原文不再进浏览器（P1-8 收口）
d94ae40 perf(first-paint): 首屏壳落地 —— FCP 1948→516ms（本地六轮配对 A/B）
e509df1 perf(first-paint): 首屏路由递归预载一层依赖 + 展台图 400w + 预取让位 load + 入场动画去透明帧
```

## 我这边已做的（不需凭据）

- CI gates / e2e / e2e-cloud-stub / visual 全绿；
- docs/cron-health.json 已登记 U-94-1，豁免至 2026-12-08；
- check-live-shape.mjs 的 L3 每次都报 STALE（advisory，不阻断）；
- 未加 continue-on-error、未拆 deploy.needs、未改 ADMIN_KEY。

## 不要做的事

- 不要用本地 wrangler pages deploy 绕过 CI 门禁（runbook 明确禁止）；
- 不要触发公开仓 github.io 的 deploy.yml 造成半发布（顾客端新、管理端旧）；
- 不要轮换 ADMIN_KEY（老大明令唯一值 supermarket-admin-2026）。
