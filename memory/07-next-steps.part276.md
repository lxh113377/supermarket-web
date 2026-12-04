# 07 — 第 96 轮续卷（二十三）：R17 —— 抽查判据，缺口在判据之外

> R16 立的「锚用错了」闸让人想问：判据体系里还有没有别的「自以为在守」？
> 这轮做了系统抽查。结论：判据本身比我预期的结实，缺口在它们之外。

## 抽查一：自报数字与实际对不对

```
check-a11y-static  自报 scanned 52 tsx    盘上实测 52   OK
check-logging      自报 functions 27 件    盘上实测 27   OK
```

## 抽查二：三个高频判据做真实变异测试

| 判据 | 注入的缺陷 | 结果 |
|---|---|---|
| check-csp-static | 删掉 CSP meta | 判红 + 「没找到 CSP meta」 |
| check-anim-props | 注入 left 关键帧 | 判红 + 「改用 transform + opacity」 |
| check-action-authz | backend 加一条未登记写路由 | **B2+B8b 双红** + 「漏登=只读密钥可执行」 |

三个都有牙齿。特别是 action-authz —— 那是安全面，
它报的「漏登=只读密钥可执行」正是这个判据存在的理由。

## 缺口：src/hooks 与 src/utils 没有判据

```
src/hooks   7 件
src/utils  14 件
合计       21 件 / 约 50KB
```

**没有任何 check-* 判据专门管它们。**

但「没判据」不等于「没测试」。逐个核：19 件已有覆盖，**2 件没有**：

```
useMediaQuery.ts   1058B
useProducts.ts     1205B
```

都是多调用点共用的公共件。

## useMediaQuery：降级语义是核心

源码注释记着它的来由：用 CSS hidden 会在 DOM 里留两份同名主操作，
读屏念两遍、Playwright 严格模式报 resolved to 2 elements。

所以关键是：**没有 matchMedia 的环境必须返回 false**（按宽屏处理），
否则 jsdom / 老浏览器里会渲染出另一套结构。

5 腿，含「卸载必须解绑监听」与「useIsNarrow 断点串必须是 (max-width: 1023.98px)」
（JS 与 CSS 同源的唯一证据）。

## useProducts：竞态守卫

```js
const seq = ++refreshSeq.current
...
if (seq !== refreshSeq.current) return   // 丢弃过期响应
```

这段代码**在正常使用下永远不会被走到** —— 要有两次重叠的 refresh 才行。

所以它坏了也没人会发现，直到某天快速刷新两次，
**界面上出现的是先发出去那次的数据**。

用 deferred 人为颠倒两次响应的返回顺序来测。

## 负例演习

删掉那两行守卫：

```
x P3 竞态守卫：先发后到的旧响应必须被丢弃
  AssertionError: 旧响应覆盖了新数据 => 竞态守卫失效
                  : expected life to be new
```

`life` 就是旧响应里的数据。**判据有牙齿。** 还原后 8/8 复绿。
