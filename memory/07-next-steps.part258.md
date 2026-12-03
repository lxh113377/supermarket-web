# 07 — 第 96 轮续卷（十五）：R9 —— 判据体系缺的那一层：真跑一次浏览器

> R8 一轮出了三个上线即坏的 bug，172 个静态测试全绿。
> 这轮补的不是某个 bug，是**判据看不见运行时**这个结构性缺口。

## 为什么现有 31 个 e2e spec 抓不到

它们跑的是 **vite dev server**：dev 不内联 CSS、不拆 critical、CSP 也不同。
而 R8 那三个 bug 全部在**产物层**：

| bug | 只在什么时候暴露 |
|---|---|
| CSP 拦掉 `<link onload>` | 产物内联了 CSS 之后 |
| 漏 import → ReferenceError | 压缩后的 chunk 求值时 |
| 池子交集为空 | 组装好的产物渲染时 |

## 新判据：`scripts/smoke-dist.mjs`

起一个与 Cloudflare Pages **同口径（br）**的静态服务器，真 Chromium 打开 `dist/index.html`，四腿：

```
R1 无未捕获异常 / 无 CSP 违规
R2 首屏真有内容（白屏与 ErrorBoundary 兜底都算失败）
R3 异步 CSS 真生效（media 已切 all 且已解析出规则）
R4 展台图真渲染且有 srcset
```

实测单跑 **3.8s**。

## 三条腿都用负例演习过（这条最重要）

判据的价值不在"平时绿"，在"该红时红"。我把 R8 的 bug 逐条灌回产物副本：

| 负例 | 判红 |
|---|---|
| CSP 拦内联 onload | **R1 + R3 双红** |
| 池子交集为空 | **R4 红** |
| 注入未定义引用 → ReferenceError | **R2 + R4 红** |

第三条特别说明：R1 没红，因为 ErrorBoundary 接住了异常。
这正是 R2 存在的理由 —— 它测的是「文本 84 字 vs 正常 780 字」这个差别，
而不是「有没有抛出异常」。**兜底机制会把错误藏起来，判据必须看过兜底之后的结果。**

## 一个判据自身的缺陷（自己抓出来的）

R3 第一版按 `document.getElementById('lazy-css')` 找异步样式表。
负例演习时我把 `id` 换掉，R3 立刻**失明**（报"没有异步样式表，合法形态"）。

改成按 `href` 找 —— **判的是「异步样式表生效了没」这件事本身，不是实现细节。**

## 接线时踩到的两个真问题

**① gates job 根本没有 Chromium。**
直接跑会 rc=2（"没跑成"≠"通过"）。补 `ci-install-browser.sh` + 新 step 放 Build 之后。

**② gate-parity 判我"CI 有、本地没有"。**
它是对的，但这个判据**需要 dist 产物**，而 `npm run verify` 不 build。
放进本地链会随"产物在不在"抖动 ⇒ 按 `check-bundle-size` 同族归入 `NON_JUDGE`。

## 顺带修掉一条长期假红

R7/R8 那两个 python 测试在 CI 上 7 条断言全红。根因不是"没有 python"（R8 以为修好了），
而是 **runner 上 python 在、Pillow 不在**。

我的探测只查了 `python -c print(1)`，判定"有 python" ⇒ 走真跑 ⇒
脚本自己打「需要 Pillow」并 rc=2 ⇒ 断言全红。

> **探测的判据必须等于实际执行需要的前提，否则只是把假红推迟一层。**

两件一起做：探测改 `import PIL; print(1)`（装不上就具名 skip），
CI 加 `pip install Pillow` 让这两条腿**真跑起来**而不是靠 skip 过关。
