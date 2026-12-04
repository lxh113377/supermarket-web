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


## 第 96 轮 R25：让它自己喊出来

写进本文档只是**被动记录** —— 没人会在读完 `rc=0` 之后还去翻文档。
所以加了 `scripts/verify-scope-banner.mjs` 挂在 verify 链尾，跑完就打印：

```
──────────── 本次 verify 没覆盖什么 ────────────
  · 视觉与 a11y 断言（12–13 分钟）  →  test:visual
  · 顾客端 e2e（约 2 分钟）  →  test:e2e
  · 生产构建真渲染（与 e2e 同命令、不同构建）  →  test:e2e

  所以「rc=0」不等于「CI 会绿」。改动触及元素位置/尺寸/可见性时，
  收尾必须显式补跑上述套件。细节见 docs/verify-scope.md。
────────────────────────────────────────────────
```

三条设计取舍：

- **不阻断**（exit 0）：覆盖差不是缺陷，是事实；阻断会逼人加豁免。
- **放链尾**：前面的腿若红了，这条不印，免得噪声盖住真红。
- **每次从 package.json / ci.yml 现读**，不写死清单 —— 写死的清单会腐化。

判据见 `tests/verifyScopeBanner.test.js` 5 腿，含三条反向：
链里已有 `test:visual` 时不许再报（防「狼来了」）、CI 里没有某 job 时不许凭空报、
横幅不在链尾时判红（放中间会被后面几十条腿的输出埋掉）。

## 第 96 轮 R27：产物新鲜度守卫

上面说的「verify 不覆盖 visual」是一类盲区；还有一类更隐蔽的：
**你以为在看新产物，其实看的是旧的**。

R26 真实踩到：改了 `src/index.css` 后跑 `npm run build`，
输出末行是 `Finished in 50ms on 496 files with 108 rules` —— 那是 **prebuild 的 lint**，
不是 build 成功。`vite build` 其实已失败（JSX 注释位置导致括号失配），
`dist` 停在旧时间戳，探针连读两次旧产物，误判成「CSS 没生效」，浪费约 20 分钟。

实测排除的两个解释（不是猜）：

- `npm run build` 退出码是 **1**（正确）—— 所以不是退出码被吞；
- 失败时 `dist/index.html` 时间戳**不变**（before === after）。

真风险面：仓里 `_r*-perf/` 探针有 **80 处**读 dist。

### 守卫怎么判

`scripts/check-dist-fresh.mjs`，挂在 `postbuild` 尾部：

```
[dist-fresh] PASS：dist/index.html 比最新源文件新 8 秒
```

源码面只算**真会影响产物**的：`src/`、`public/`、`index.html`、
`vite.config.*`、`tailwind.config.js`、`package.json`。
把 `scripts/` `docs/` `tests/` 算进来会误报 —— 那种误报会训练人忽略它。

1 秒容差，因为构建与写盘有时钟粒度。

### 用法

```
node scripts/check-dist-fresh.mjs                 # 人读，stale 时 rc=1
node scripts/check-dist-fresh.mjs --json          # 机器读
node scripts/check-dist-fresh.mjs --allow-stale   # 显式接受旧产物（打印警告）
```

判据见 `tests/distFreshness.test.js` 5 腿，含三条反向：
产物更新时不判 stale（防假警报）、0.5 秒差不判 stale（防每次构建完误报）、
`_` 开头的探针目录必须跳过（否则探针自己一动就让判据红）。

## 第 96 轮 R28：判据牙齿自检

R17 / R24 / R26 三轮里，我各手动做过一次「注入缺陷 → 看判据会不会红」，
每次都是现写一段临时脚本、跑完删掉。**做完的事没有留下来，下一轮还得重写。**

这轮把它固化：

- `docs/gate-teeth-roster.json` —— 已知缺陷清单，每条 = 一个注入 + 应该判红的判据；
- `scripts/check-gate-teeth.mjs` —— 逐条注入 → 跑判据 → 断言变红 → 还原。

三条设计取舍：

- **清单式，不是 fuzzing**。乱变异会让判据红在无关的地方，得不出「这条判据对这个缺陷有没有牙齿」；
  清单式 = 一条缺陷一个已知答案。
- **每条都来自真实轮次的实测**，不是假想。清单里 `why` 必须写清它代表哪类缺陷。
- **还原由 finally 保证**，任何一条抛错都不会把工作区留在变异态。

### 当前清单（3 条）

| id | 注入 | 判据 |
|---|---|---|
| `css-token-undefined` | 引用一个未定义的 `--t-*` 令牌 | `check-css-tokens.mjs` |
| `img-missing-alt` | `img` 缺 `alt` | `check-a11y-static.mjs` |
| `limit-const-unregistered` | 新增上限类常量但不登记名册 | `check-limit-provenance.mjs` |

```
$ node scripts/check-gate-teeth.mjs
OK  css-token-undefined  →  check-css-tokens.mjs  rc=1
OK  img-missing-alt  →  check-a11y-static.mjs  rc=1
OK  limit-const-unregistered  →  check-limit-provenance.mjs  rc=1
[gate-teeth] PASS：3 条变异全部让对应判据变红（判据有牙齿）
```

### 本轮被证伪的两个假设（写下来省得下轮重查）

**假设 A：还有判据跑在零分母上仍报 PASS**

实测：50 个门禁脚本里只有 1 个不含 `零分母|取数面|fail-closed|process.exit(2)` 关键词，
而它（`check-head-closure.mjs`）首行就写着「缺输入面：骨架里实测 rc=2 / 0s 停在门口」——
它有处理，只是用了别的词（`requireInputs`）。

⇒ **证伪**。这个仓在「零分母不判绿」上是齐的。

**假设 B：`check-css-tokens` 有非 `--t-*` 的盲区**

实测：注入 `--t-not-defined-r28` 后立刻判红并点名；
9 个非 `--t-*` 变量里 3 个「无定义」是我的脚本误报
（`--tap-y`/`--tap-x` 有 fallback 默认值，`--brand-bar` 早已在往轮改名成 `--t-brand-bar`）。

⇒ **证伪**。这个仓连「旧名盲区」都治过并留了记录（见 `index.css:125-131` 那段注释）。
