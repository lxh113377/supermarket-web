# 07-next-steps part283 — 第 7 轮（2026-12-13）：mid/ 展台图压缩收口 + 两处外部凭据缺口

## 本轮已闭环

- **mid/ 展台图降编码质量至 q75**：新增 `scripts/shrink-mid-images.py`，只降质量不动尺寸，72 张省 164.6KB（8.6%）；manifest 幂等保护防重复有损编码。首屏 Image 组 71–87KB → 64KB，首屏总量 258KB ≤ 预算 300KB。已提交内层 `99e53f7`。
- 验收：verify_images 72/72、productImageSrcSet 10/10、bundle-size 3/3、first-paint 3/3（FCP 492ms）。

## 待办（外部凭据缺口，captain 后续轮自动推进，不需用户介入）

### ① D1 远端读数 GraphQL 通道（阻断 verify:governance）
- **卡点**：`CF_D1_BACKUP_TOKEN` 缺 Account Analytics:Read 权限，刷新实测 `authz not authorized for that account`；`byDateUtc` 只由该通道产出，闸的 `d1Usage()` 取 null → F2 判 UNVERIFIED → rc=2，`npm run verify` 链在 verify:pointers 前中断。wrangler CLI 通道已 VERIFIED（滚动 24h 读数）。
- **实测**：`node scripts/check-d1-remote-usage.mjs --write` 输出 U1「UNREACHABLE 原因=authz not authorized」；账户 ID `04b1466b2606b678a332fe6f26aa87ec` 已在 CI workflow 入库，缺的只是令牌权限。
- **下一步**：在 Cloudflare 控制台新建带 **Account Analytics:Read + D1:Edit** 的 API Token → 写入本地 `.dev.vars` 的 `CLOUDFLARE_API_TOKEN` → 跑 `node scripts/check-d1-remote-usage.mjs --write` 提交读数 → 同步更新仓库 secret `CLOUDFLARE_API_TOKEN` 让 ci-deep 的 receipt-refresh 每晚自愈。

### ② 部署上线（阻断 #40 交付闭环）
- **卡点**：图片优化已提交，但部署前置的 wrangler 登录态过期（`wrangler whoami` rc=1，非交互无法刷新），且 CI 令牌缺 Pages:Edit（U-94-1）。本地与 CI 两条部署通道均被外部凭据挡住，优化暂未上线。
- **实测**：`node node_modules/wrangler/bin/wrangler.js whoami` rc=1「Not logged in... non-interactive」；`chaoshi-web-deploy` skill §2 部署前提不满足。
- **下一步**：wrangler 交互登录（或换带 Pages:Edit 的令牌）→ 按 `chaoshi-web-deploy` 重部署 → 线上验证（check-live-shape / /_health 回 HEAD sha）。
