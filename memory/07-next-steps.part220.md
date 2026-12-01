# 07 — 第 95 轮整段迁卷（主卷治 V3 贴死）

> 2026-12-02 由 `07-next-steps.md` 整段逐字迁入（不压措辞、不删事实）。续卷指针：215/216/217/218/219。

## 2026-12-02 — 第九十五轮：管理端会话改短时令牌（P1-8 收口）

- 用户口径："以后你推荐哪个你就选哪个走，重大决策还是选择题" ⇒ 按上轮推荐的 A 自决执行。
- 真问题：密钥原文进 sessionStorage ⇒ 任一 XSS 即得**永久主密钥**（ADMIN_KEY 铁律永不轮换）。
- 改法：`login` 由服务端签发 `v1.<payload>.<hmac>`（默认 12h，签名密钥 `SESSION_SECRET`，缺省回退 ADMIN_KEY）；
  前端只存令牌、原文不落盘、遗留 `sm_admin_key` 主动清除；服务端先验令牌再回落密钥 ⇒ 旧客户端零迁移。
- 判据：新增 10 条令牌夹具（篡改 role 必失败 / 过期必 null / 换密钥即全体失效）+ 前端 3 条新断言；
  vitest **154 文件全绿**、verify:backend 212/0、verify:response 47 条一致、双 tsc 0。逐字 → `part215`（判据与回滚 → `part218`）。
- 同轮第三件：`docs/ARCHITECTURE.md` 全量对账 + 判据 F 组（表/索引 ← schema.sql、路由 ← App.tsx、体积预算 ← BUDGET），
  反向验证 6 条；顺手修掉 `deliveryClaims` 真实面腿的 60s 超时假红（给 150s）。逐字 → `part219`。
