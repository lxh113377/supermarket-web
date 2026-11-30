# 07 — 第 93 轮续卷之三：FCP 结论纠正（同日第二笔）

> 承接 `part207` 的四处真因；本卷专记一处**测量口径错误**导致的错误结论与纠正后的一手读数。

## 补充（同日第二笔）：FCP 的那条结论是**测量口径错误**，已纠正并落地

- 上一笔写在 §遗留 3 里的「首屏静态壳已试并回滚、FCP 无收益」是**错的**。根因在 harness：
  `_r93-perf/ab.mjs` 取 `performance.getEntriesByType('paint')` 的**第一条**当 FCP ——
  那是 **first-paint**，不是 first-contentful-paint。骨架改的正是「何时有内容」，
  被这个口径整个遮蔽（同一对象在错口径下 0 差异，在真 FCP 下 −1.4s）。
- 修正后重测（六轮交替取中位，同机同构建）：**FCP 1948ms → 516ms（−1432ms）**，
  LCP 1948→1948（噪声内），DCL 1219→1212，传输 +2KB。
- 落地：`scripts/inline-critical-css.mjs` ① 段构建期注入纯 HTML+CSS 壳（零 JS、零新请求），
  壳样式块单独算 sha256 补进 CSP；`src/main.tsx` 在 createRoot 前摘除（createRoot 只接管子树）。
  壳动画用**在册曲线** `cubic-bezier(.16,1,.3,1)` + 1.5s（50ms 网格），否则 motion-consistency 判红。
- 判据同步修：`check-inline-css` 原本取「第一个 <style>」当入口样式表，现在产物有两块，
  改成「取最长那块 + 其它块逐个核哈希授权」，负控腿仍判红（判据有牙）。
