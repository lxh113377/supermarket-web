# 07 — 第 96 轮续卷（二十五）：R19 —— 字体到头了，但撞出一个白送的 CLS

> 上轮定的方向：字体 52KB 是首屏唯一没碰过的大块。
> 结论分两半：字体确实到头了，查的过程中撞出一个真实缺陷。

## 字体面：量完确认到头了

首屏两个字体 51.7KB：

```
bricolage-latin-wght.woff2   40.4KB  可变 wght 200-800，226 字形
                                   首屏只用到 15 个字符（10 拉丁 + 5 汉字 fallback）
display-serif-cjk-a.woff2    11.3KB  60 字形，服务 hero 标题 10 个字
```

### 三个看似能省、实际不能省的地方

**① serif-a 的 60 字形里只有 14 个在首屏**

manifest（`rust/fonts/display-font-manifest.json`）自己有 `firstScreenUnion` 字段，
正好 14 个字。a 片 60 个 = 首屏 14 + 整页额外 27 + safety 标点 19。

生成器源码写得很清楚：

```python
pkg_a = (first | whole | safety) & cmap
```

`whole` 与 `safety` 是**故意**塞进 a 片的：前者防用户下滚时闪，后者防数字/标点 fallback。

拆出去能省 8.7KB（首屏字体 -17%），但代价是下滚到第 2/3 个标题时要现下另一片，
慢网络下会看到 fallback 字体闪一下。**这是拿闪烁换字节，不是免费优化。**
而 8.7KB 只占首屏 220KB 的 4%。ROI 不够，不做。

**② Bricolage 40.4KB 只服务 15 个字符**

它实际用到 4 个字重（400/600/700/800），用于 `.eyebrow` / `.price-num` / `.index-num`。
可变字体一档 40.4KB；若改 4 个静态实例通常合计 **48–60KB（更大）**。
**可变字体在这里已经是最优解。**

**③ woff2 已经压足**

```
woff2 原始   11604B
再 br 一次   11608B   （更大，说明已压到底）
```

## 撞出来的缺陷：skip-link 白送 0.0284 CLS

查字体 swap 会不会造成 CLS 时，五次稳定测到：

```
#1  CLS=0.0284   #2  CLS=0.0284   ...   #5  CLS=0.0284
```

`PerformanceObserver(layout-shift)` 点名来源：

```
t=770ms  v=0.0284  node=A.skip-link
prev={width:390,height:24,top:0}  ->  cur={width:0,height:0,top:0}
```

## 真因：注释与实现不一致

组件注释早就写着：

> 隐藏方式用 **clip-path + 1px**（而不是 display:none / opacity:0）

而 CSS 实际写的是：

```css
.skip-link { position: fixed; top: -9999px; ... }
```

**两处各说各的。** 而且那个写法有代价：fixed 元素从"有尺寸"变"无尺寸"，
Chrome 把它算进 CLS。0.0284 在 good 阈值（<0.1）内，但它是**白送的偏移** ——
fixed 元素本来就不该参与布局。

## 修法：按注释承诺的写

```css
.skip-link {
  position: fixed; top: 0.75rem; left: 0.75rem;
  width: 1px; height: 1px; overflow: hidden;
  clip-path: inset(50%); white-space: nowrap;
}
.skip-link:focus-visible {
  width: auto; height: auto; overflow: visible;
  clip-path: none; white-space: normal;
}
```

## 实测结果

**CLS 五次全 0**（此前五次全 0.0284）。

无障碍功能完好（实测）：

```
隐藏态  w=32 h=19  clip=inset(50%)  可聚焦
聚焦态  w=115 h=40 clip=none  top=12
按 Enter 焦点 -> main-content
```

## 判据 `tests/skipLinkNoCls.test.js` 4 腿

R19-a 不许用负偏移（并必须用 clip-path）、R19-b 不许用 display:none/opacity:0、
R19-c 聚焦时必须撤掉 clip-path、R19-d **组件注释与实现不许再各说各的**。

负例演习：改回 `top:-9999px`，R19-a 与 R19-d 立刻判红；还原后 4/4 复绿。

## 一个自我纠正

我一度以为是字体改动引入了 CLS（改后从 0 变 0.0284），准备回退。
**回退后仍然 0.0284** —— 那个 CLS 一直存在，只是之前的探针没捕获到。

> 差点把一个"发现了既有缺陷"误判成"我引入了缺陷"。
> 对照实验（回退再测）是这类判断唯一可靠的办法。
