# 07 — 第 96 轮 R12 主卷摘要（迁入）

> 迁出原因：主卷超限。整段原样搬入。

## 2026-12-04 — 第九十六轮（R12）：补顾客端 e2e，抓出导购在演示模式是坏的
- 按页面清点出 5 个零覆盖：Assistant / Category / OrderSuccess / Payment / ServiceForm。
- 新增 `service-form.spec.ts` 4 腿（16/17 服务都落到这页；**负例演习**过空工单事故复发会判红）+ `assistant.spec.ts` 4 腿。
- **抓出真 bug**：`AssistantPage.send()` 无条件下走云端、没有演示模式分支 ⇒ 任何没配后端的部署（含 github.io 那份）导购只会回「网络开小差了」。修法：前端补 `assistant-rule.ts` 同口径规则引擎 + 云端失败也降级。实测 log.len 77→207，答出「17:37」。
- 新增 `assistantRuleParity.test.js` 5 腿锁两侧规则不漂（含「起送必须排在配送前」这条老大立过的规）。逐字 `part264`。
