# 本机 `npm run verify` 覆盖范围（以及它**不覆盖**什么）

> 第 96 轮 R24 立。起因是一手实测：CI 上 visual job 红了 20 条，
> 而本机 `npm run verify` 一直是绿的 —— 因为它压根不跑 visual。

## 它跑什么

`npm run verify` 是本地那条约 50 腿的链（lint / eol / case / csp / inline-css /
cache / a11y / css-tokens / anim-props / cli-legs / cycles / contract-diff /
gate-parity / contract / openapi / response / registry / docs / print /
structure / schema / migrate-replay / roundtrips / authz / limits / errors /
logs / event-sink / pii / entrypoints / restore-drill / licenses / sbom /
volume / governance / pointers / changelog / delivery-claims / typecheck / vitest /
backend / functions / list-uncovered / gate-parity）。

它是**代码面**的完整判据，但只在 Node 里跑，不启浏览器。

## 它**不**跑什么（关键）

| 套件 | 命令 | 在 CI 里 | 在本机 verify 里 |
|---|---|---|---|
| 视觉与 a11y 断言 | `npm run test:visual` | 有独立 job（40 分钟预算） | **不跑** |
| 顾客端 e2e（含生产构建真渲染） | `npm run test:e2e` | 有独立 job（e2e / e2e-cloud-stub 各跑一次，构建形态不同） | **不跑** |

## 这条覆盖差咬过谁

第 96 轮 R19 把 skip-link 改成 `position: fixed; top: 0.75rem`，
它因此落在视口内。而 `tests/e2e-visual/skip-link.spec.ts:101` 断言
「未聚焦时 skip link 不许占视口（会与相邻控件触控区重叠）」。

于是 CI 上 20 条 visual 全红：

```
✘ home / shop / shop-drinks / detail / cart / assistant / order-query
  各 ×2（含 retry）  「main landmark 唯一、不被嵌套、且是 Tab 的第一站」
```

而 R19–R23 连续五轮的结论里都写着「npm run verify rc=0」。
**那句话是真的，但它不意味着 CI 会绿。**

## 读这句话时该注意什么

看到 `npm run verify rc=0` 时，它保证的是：

- 静态判据、单测、类型、契约、体量、文档一致性 —— 全过；
- **不保证**视觉、布局、真实点击、真实浏览器渲染没问题。

要覆盖后三类，必须显式跑：

```
npm run test:visual        # 约 12–13 分钟
npm run test:e2e           # 约 2 分钟
```

本轮之后，R24 起凡改动涉及「元素位置/尺寸/可见性」的，收尾必须跑一次 visual。

## 为什么不把 visual 并进 verify

实测 visual 一套 12.5 分钟（225 条），e2e 约 2 分钟。
并进 verify 会让每轮本地反馈从 2 分钟涨到 15 分钟，
日常改一行 CSS 都要等一刻钟 —— 那不是更严，那是没人会跑。

所以选择是：**保持 verify 快，但把盲区写清楚**，并在改动触及时手动补跑。
