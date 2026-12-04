# 07 — 第 96 轮续卷（二十七）：R21 —— 触控面：36px 的返回按钮

> 上轮定的方向：触屏面从没量过。这轮量了，找到真缺陷。

## 病灶：每页都有的返回按钮只有 36x36

真实 hit-test（hasTouch + isMobile，390x844 DPR3）实测：

```
页面                 返回按钮   说明
/#/category/life     36x36     每页顶栏都有
/#/service/express   36x36
/#/order-query       36x36
/#/cart              36x36     + 关闭按钮同样 36x36
/#/assistant         32x32     更小
/#/shop              66x42     例外
```

Apple HIG 是 44pt、Material 是 48dp。
**36px 在 DPR3 上只有 108 物理像素，拇指很容易点空。**

## 根因不是"忘了改"，是"散在 9 处"

```
AssistantPage / CartPage / CategoryPage / CustomerPage / OrderConfirmPage
OrderQueryPage / PaymentPage / ProductDetailPage / ServiceFormPage
```

9 个页面各写一遍，写法还在 w-8 h-8（32）与 w-9 h-9（36）之间摇摆。

> 同一件事散在 9 处 = 迟早漏。

而视觉尺寸是**顶栏对齐的设计定式**，不能为了触控把它撑大。

## 改法：抽成一个类，用 ::after 外扩

```css
.icon-btn { position: relative; }
.icon-btn::after { content: ""; position: absolute; inset: calc(-1 * var(--icon-btn-pad, 4px)); }
.icon-btn-sm { --icon-btn-pad: 6px; }   /* 视觉 32px 的要扩 6px */
```

不占布局、不改视觉，只扩命中区。9 处统一改用 .icon-btn。

## 实测效果

```
页面                 改前     改后
/#/category/life     <44: 2   <44: 0   OK
/#/service/express   <44: 2   <44: 0   OK
/#/order-query       <44: 2   <44: 0   OK
/#/cart              <44: 4   <44: 1   （剩「去逛逛」81x40，非图标按钮）
/#/assistant         <44: 15  <44: 13  （返回已出列，剩快捷问题 81x30）
```

**返回/关闭按钮全站达标。**

## 我这轮踩的三个测量错误

### ① 用 getBoundingClientRect 量 ::after

第一次审计报「/#/shop 31 个元素小于 44px」。
但源码 .tap-44 的实现是 ::after 外扩 ——
**rect 量的是视觉盒，量不到伪元素扩出的命中区。**

### ② elementFromPoint + contains 判不出祖先

第二次用 elementFromPoint + el.contains(target)。
::after 扩出的区域里返回的是**祖先**（li / ol），不是元素本身，
于是又被误判成"没命中"。改成 target.closest(selector)===el 才对。

### ③ 探针跨到同名兄弟

第三次报「切换到饮品分类 1x1」，而实测该按钮 **115x44 完全达标**。
真因是我向上探时跨进了同名的兄弟按钮，closest 匹配到别的元素。

> 三次都是**量法错了，不是被测对象错了**。
> 教训：判据的测量方式必须等于它想判的对象，
> 而「命中区」这类概念，用 rect 永远量不对。

## 判据 tests/touchTarget.test.js 3 腿

| 腿 | 守什么 |
|---|---|
| R21-a | 每个 w-8/w-9 圆形返回/关闭按钮都带 icon-btn |
| R21-b | .icon-btn::after 必须真的有 content + inset/top（不是只加了个类名） |
| R21-c | 视觉 32px 的要用 icon-btn-sm（只扩 4px 只有 40，差 4） |

负例演习：去掉 CategoryPage 的 icon-btn，R21-a 立刻判红；还原后 3/3 复绿。

## 遗留待议（本轮不动）

- 助手快捷问题 81x30（高度差 14）
- 面包屑 25x16 —— 已用 .crumb-44 外扩到纵向 44，横向不扩
  （相邻 gap 只有 6px，横扩会互相重叠，点「首页」命中「食品」比小更糟）
- 「去逛逛」81x40（差 4）

这三类都是**文字按钮**，视觉尺寸与排版耦合，要动得改设计稿。
