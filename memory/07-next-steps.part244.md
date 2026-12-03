# 07 — 第 96 轮续卷（四）：一次「判据对、建法错」+ 三项核过不用改 + 判据终态

> 承接 `part243`（根目录体量治理）。拆卷原因：出生即 3218B > 新卷 3072B 上限。

## 一次自伤：`npx vite build` 绕过了 postbuild

清完日志后我重建 dist，用了 `npx vite build`。结果 `verify:inline-css` 六项全红：
没有内联 `<style>`、首屏路由 chunk 没进预载、字体没进预载、`_headers` 缺 Link 预载。

根因：`npm run build` 才有 `postbuild`（`inline-critical-css.mjs` 把 141,974B 的 CSS 内联进
`index.html`、写 `_headers` 的 Link 预载）。`npx vite build` **只跑 vite**，产物不完整。

**判据是对的，是我建错了包。** 改回 `npm run build` 后：`_headers` 预载写入 1 路由 2 字体、
CSS 141974B 全部内联、`index.html` 146716B，判据转绿。

> 记这条是因为它很典型：**门禁红的时候，先怀疑自己的操作，再怀疑门禁。**
> 这次若去"修"判据（放宽 inline-css），首屏就真的会退化成外部阻塞 CSS。

## 顺手核过的三项（结论都是"不用改"）

| 项 | 实测 | 结论 |
|---|---|---|
| CSS 重复规则 | 1478 条规则里**精确重复 0 条**；同选择器多规则 15 组仅因 `@media` 分档 | 不拆不去重 —— 拆了反而多一次请求 |
| 管理端 CSS 占比 | `redesign.css` 102.5KB 里管理端选择器约占 7KB（6.9%） | 拆包收益低于成本，不做 |
| 商品数据质量 | 线上 46 条在售全查：无空名 / 0 价 / 下架仍列 / 清零库存 | 无异常 |

## 判据终态

`npm run verify` **rc=0**：165 文件 / 2278 用例全绿；结构地板 3/3、head-closure 5/5 PASS；
根目录 62 文件 4.76MB。

## 一个必须写明的性质（不是缺陷）

逃生门账本**每 push 一笔就追加一行**，而读数册由 `ci-deep` 夜间刷新。
所以任何 push 之后立刻跑 verify，C9 会短暂显示「未覆盖 1」—— 这是设计如此：
C9 默认档是 **advisory（rc=0）**，只有 `--require-covered` 才升档成 rc=2。
追着它逐笔手工刷新是徒劳的（推一笔又生一笔），正解是让它随夜间链自动收敛。
