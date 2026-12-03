# 07 — 第 96 轮续卷（十六）：R10 —— 一条结构性不可通过的判据

> CI 的 `visual` job 连续三次红。四次失败的日志我都拉过，
> 但直到这轮才把 `--log-failed` 的 job 前缀过滤对，看到真因。

## 症状

```
225 passed / 1 failed
admin：动效曲线在册 —— 一个动画元素都没扫到 ⇒ 页面没渲染（别把空集读成通过）
```

## 它不是「页面没渲染」

`error-context.md` 里的快照显示商品管理页**完整渲染**：
侧栏 tablist、搜索框、新增按钮、分类筛选全在。

实测三次（0ms / 300ms / 1400ms / 3000ms 各采一次）：

```
admin 路由：animation 元素 0 个    transition 元素 440 个
```

**0 个 keyframe animation。** 而判据只扫 `animationName !== 'none'`，
所以那条空集守卫在 admin 上**永远为真** —— 这条用例结构性不可通过。

本机同样复现，不是 CI 环境差异。

## 更本质的问题：只测了一半

这条判据叫「动效一致性」，它的立论是「一个页面混进两种 easing，
人会读出这是几个人分别写的」。

**这件事在 transition 和 animation 上是同一个病。**
只测 animation 等于漏一半 —— admin 就是活证据：440 条过渡，一条都没被看过。

## 扩展后的实测

```
admin transition 缓动分布:
  449  cubic-bezier(0.4, 0, 0.2, 1)     ← Tailwind 标准 ease
    1  cubic-bezier(0.16, 1, 0.3, 1)    ← 入场曲线
时长分布: 361×0.15s / 71×0.2s / 17×0.25s / 1×0.35s
```

全部在册、全部落在 50ms 网格。**页面是好的，判据是瞎的。**

## 结果

全量 visual 套件 11.7 分钟：**225 passed / 1 skipped / 0 failed**（改前 1 failed）。
两条自证腿（注入裸 ease、注入 gray-500 冷灰）仍照常判红 —— 扩展没有把判据改宽。

## 新增守卫：防下次只删一半

`tests/motionCoverage.test.js` 3 腿：

| 腿 | 守什么 |
|---|---|
| M1 | 判据文件里 `animationName` + `transitionTimingFunction` + `transitionDuration` 三者都在 |
| M2 | 空集守卫仍在（删掉它 = 允许「没扫到」等于「都合规」） |
| M3 | admin 仍在取样面（它的 440 个 transition 正是本轮证据源） |

## 这轮的教训

**「判据红了」有两种：对象坏了，或者判据看不见对象。**
前几轮我一直按第一种处理（去查 CI 环境、去查产物），
实际是第二种 —— 而这轮的证据就在 `error-context.md` 里摆着，
我看了四次日志才想到去看那个文件。
