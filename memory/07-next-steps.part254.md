# 07 — 第 96 轮续卷（十二）：R6 —— 测量口径错了三次，结论就反了三次

> 这一轮没做出"优化"，做的是**拆掉三个错误的测量口径**。它比又改一处 CSS 重要。

## 第一错：PowerShell 量压缩，量出「线上没压缩」

```
Invoke-WebRequest -Headers @{ "Accept-Encoding" = "gzip, deflate, br" }
→ content-encoding=[]  raw=218962   ← 我据此判断「CF 没压缩」
```

差点去"修"一个不存在的问题。.
第二条通道（`fetch`）立刻翻案：

```
content-encoding: br     ← 实际是 Brotli
bytes received: 218962    ← fetch 自动解压，看到的是解压后
```

CDP 复核确认：HTML 与所有 JS 都走 `br`，只有字体不压缩（字体本来就该不压）。

**根因**：PowerShell 7 不透传自定义 `Accept-Encoding`。教训 = 量 HTTP 传输
不能用 shell 的 web 客户端，它有自己的 header 策略。

## 第二错：本地服务器不压缩，量出「首屏 502KB / FCP 2436ms」

我的本地 dist 服务器直接 `fs.createReadStream().pipe(res)` —— 裸传。
线上 br 后同一份东西：

| 口径 | Script | Document | 合计 | FCP |
|---|---|---|---|---|
| 本地裸传 | 296KB | 144KB | **502KB** | 2436ms |
| br（与线上同口径） | 85KB | 23KB | **160KB** | **884ms** |

**差 3 倍、FCP 差 2.8 倍。** 前面几轮所有基于「FCP 2436ms」的推断（预取抢带宽、
内联 CSS 太重）全部建立在假读数上。

修法：本地服务器按 `Accept-Encoding` 做 br，与 Cloudflare Pages 同口径。

## 第三错：对照实验没验证「对照组真的变了吗」

我做了两次 A/B，两次都无效：

1. **改写 JS 剥掉 mid 候选**（R5）—— 正则没命中，两组读数完全相同；
2. **`route()` 拦住预取 chunk**（本轮）—— 拦是拦住了（`blocked=3`），
   但那 3 个 chunk br 后各 0KB，拦住当然没差别。

> **共同点：都是没先确认「对照组真的变了」就去看结果。**
> 正确姿势：先打印对照组的证据（blocked 计数、替换命中数），再比读数。

## 这轮真正量出来的事实

br 口径下首屏构成（390px / DPR3 / CPU×4 / 1.6Mbps / 150ms）：

```
Script    32 个   85KB
Font       2 个   52KB
Document   1 个   23KB
合计             160KB    FCP 884ms
```

JS 明细：`react-vendor` 56.9KB（占 63%，就是 React 本身，压不动）、
`router` 12.8KB、`index` 5.5KB、其余各自 < 3.5KB。

**结论：首屏已经相当健康，没有大件可砍。** 预取只增加约 5KB（br 后），
且全部发生在 FCP 之后（+708ms 起），不抢首屏。
