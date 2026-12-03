# 07 — 第 96 轮续卷（十三）：R7 —— 首屏 CSS 拆分，两头都要

> 起点：R6 用 br 口径量出首屏 167KB，Font 52KB / Script 91KB / Document 23KB。
> 查完字体（用的合理，动不了）后转向 document，发现一个**真实的取舍**。

## 一手 A/B（本机 br 口径 / 390px DPR3 / CPU×4 / 1.6Mbps / 三轮取中位）

| 形态 | 首访 FCP | 回访 FCP | 回访传输 |
|---|---|---|---|
| 全内联（原状） | 668ms | 708ms | 145KB |
| 全外链 | 1300ms | 108ms | 5KB |
| **critical 拆分（本轮）** | **612ms** | **148ms** | **57KB** |

全内联快在首访、全外链快在回访 —— 两头不能同时要。
但**只内联首屏需要的那部分**可以：critical 320 条 50.8KB 内联，
其余 88.7KB 走 `media="print" onload="this.media=all"` 异步（不阻塞渲染）。

拆分后首访甚至比原全内联快 56ms（document 从 147.7KB 降到 57KB）。

## 两个我自己差点交出去的缺陷

**① 级联顺序被打乱**（自查发现，判据也抓到）：

```
原顺序: [A_lazy] [B_crit] [C_lazy]
拆分后: crit=[B], lazy=[A,C]  =>  实际 [B][A,C]
```

`A` 从 `B` 之前变到之后 ⇒ 同特异度时胜者从 B 变成 A，**样式会变**。
修法：`isCritical` 已经是「选择器不碰任何首屏 class 才去 lazy」，
再补一道显式守卫把漏网的挪回内联（宁可 critical 大一点）。

**② 丢 1 字节**（`check-inline-css` 的对账抓到）：

`splitRules` 把最后一个 `}` 之后的 `\n` 丢了。那不是"不重要"，
而是「critical + lazy == 原 CSS」这条对账是拼接没丢内容的**唯一证据**。
修法：尾部纯空白作为一条"永远 critical"的规则保住。

## 判据跟着改，而不是绕开

`check-inline-css` 原本要求「**不许有** `<link rel=stylesheet>`」，拆分后必然有。
改成语义收紧而非放宽：

- 不许有**阻塞式** link（判据从"有就红"变成"阻塞就红"——阻塞式实测 FCP 1300ms，必须继续拦）
- `<noscript>` 里的 link 不算（它只对无 JS 用户生效）
- 字节对账改成 critical + lazy 之和（拆分别丢字节）

新增 `tests/splitCriticalCss.test.js` 5 腿，其中 C5 直接断言
「首屏锚点 `.market-hero` 必须在 critical 里、且不许同时出现在 lazy 里」。
