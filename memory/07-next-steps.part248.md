# 07 — 第 96 轮续卷（七）：接线三张网 + 测量边界 + 判据终态

> 承接 `part247`（根因与改法）。拆卷原因：出生即 3730B > 新卷 3072B 上限。

## 接线（三张网，缺一张就是半成品）

1. `package.json` 加 `verify:anim-props` 并接进 `verify` 聚合链；
2. `ci.yml` 加 step；
3. `tests/ciWorkflow.test.ts` 的 `REQUIRED_STEPS` 加这条 —— **拿既有判据守住接线本身**。

踩到的三处红（全是既有判据抓的，不是我发现）：
- `cli-entrypoints` G2/G8：新门禁入口必须**真起子进程跑过** ⇒ 补 `tests/animPropsCli.test.js`（不是登记缺口）；
- `doc-consistency`：README/HANDOFF 的单测文件数 165 ⇄ 实测 167；
- `governance` F2：verifyLegs 48→49、gateScripts 84→85。

## 测量边界（必须如实写明）

我试过本地 A/B 量主线程耗时：headless Chrome 的 `LayoutCount` 恒为 0（不做真机毛玻璃合成），
只测出 taskDuration 在噪声量级里波动 ±30%，**这个读数不足以支撑结论**。

所以最终证据用的是**可复算的属性事实**，不是耗时对比：

```
真 Chrome 加载新 CSS 后读 CSSRule.KEYFRAMES_RULE：
  live-pulse: [transform, opacity]
  shimmer:    [transform]
  → 仍在动画绘制/布局属性的关键帧：无
```

> 这是本仓的口径：**给不出可复算读数，就不要写"快了 X%"**。
> 属性表是硬事实，耗时是环境噪声。

## 判据终态

`npm run verify` **rc=0**：167 文件 / 2293 用例；`verify:anim-props` 4/4 PASS；
`cli-entrypoints` 14/14；`doc-consistency` 14 项；`governance` 12/12；体积预算 3/3。
