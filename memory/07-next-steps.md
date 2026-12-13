# 07 - 下一步

> 本文件记录下一步行动项，按优先级排序。
> 归档类型：增量（已完成的行动项移入归档）
>
> **⚠️ 这是新对话恢复上下文的入口文件。P0 必须永远有一条可执行指令。**
>
> **⚠️ 记忆双份提示（2026-09-23 实测）已逐字迁至 `07-next-steps.part117.md`**（内层与本仓外层 `超市web/超市/memory/` 两套 07 内容不同，权威在内层）。

> **让位指针**：5 个旧轮次节在 `part191.md`（第 91 轮迁出，治同一类贴死）。
>
> **在册卷号：1–285**
## 2026-12-13 — 第七轮：mid/ 展台图压缩 + 两处外部凭据缺口
> 逐字 `part283`。

## 2026-12-13 第 7 轮：Cloudflare Pages 部署凭据缺口（外部凭据，非代码缺陷）

**卡点**：CI secret `CLOUDFLARE_API_TOKEN` 缺少 `Pages:Edit` 权限。
**实测**：CI run 49020334741（head=3d57411）deploy job "Deploy to Cloudflare Pages" 步骤失败，wrangler 报错 `Authentication error [code: 10000]`，API 路径 `/accounts/04b1466b2606b678a332fe6f26aa87ec/pages/projects/supermarket-web` 认证失败。CI gates（53 步）与 Deep Gates（26 步）全部 success，唯一失败是部署步骤。
**下一步**：在 Cloudflare 控制台创建带 `Pages:Edit` 权限的 API Token，更新 GitHub 仓库 Secret `CLOUDFLARE_API_TOKEN`，重新 push 触发 CI deploy。
## 2026-12-13 第 8 轮：并发取消重复回补库存修复同样受部署缺口挡住
**卡点**：同上（外部令牌权限缺口，非代码缺陷）。
**实测**：第 8 轮修复（`releaseStock` 移到乐观锁成功后）已提交，本地 verify 全绿（vitest 2425/2425、backend 212/0、verify rc=0）；部署通道仍被同一 `Pages:Edit` 缺口挡住，未能上线。
**下一步**：令牌权限到位后，随第 7 轮一起按 `chaoshi-web-deploy` 重部署并线上验证两处修复。
## 更早轮次摘要
> 第 93–96 轮逐字见 `part284`、`part285`；更早轮次见 `part262`。
