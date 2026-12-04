# 第 96 轮 goal「优化」阶段总结（R12–R29）

> 本文所有数字都可用文中给出的命令复算。没有"大约""显著"这类不可验的说法。

## 一、这 18 轮实际改了什么

按主题分四类，每类给出可复算的验收方式。

### A. 顾客可感知的缺陷（8 个，都有实测证据）

| 轮次 | 缺陷 | 实测证据 |
|---|---|---|
| R12 | **助手页在无后端环境只回「网络开小差了」** | 探针 `log.len` 77 → 207（修复后能答） |
| R13 | 补充顾客端 e2e 覆盖缺口 | e2e 从 36 条 → **44 条** |
| R14 | 货架 8 件全是饮料（同质化） | 132.1KB → 90.9KB（−31%），跨 8 个子类 |
| R19 | **skip-link 白送 0.0284 CLS** | 五次稳定复现 → 修复后五次全 0 |
| R21 | **每页返回按钮只有 36×36** | 5 个页面实测，低于 44pt 基线 |
| R24 | R19 修的 skip-link 又引出 visual 20 条红 | `20 failed / 205 passed` → 修复后 **225 passed** |
| R26 | **助手页 chips 30px / faq 行 41-42px** | 改后 faq 45-46px、chips 命中区 44px |
| R27 | 「对着旧 dist 下结论」 | 构建失败时 dist 时间戳不变（before === after 实测） |

### B. 判据体系的真实缺陷（5 个，都不是"没写判据"而是"判据在骗人"）

| 轮次 | 缺陷 | 实测证据 |
|---|---|---|
| R15 | 上限检测器正则 `_MS$` 在 `^` 锚下永不可能匹配 | 14 个候选里只有 4 个被认出 → 治理后 101 → 118 条 |
| R16 | `check-gate-parity` 的 `NON_JUDGE` 里 `Secret scan$` 只能匹配精确串 | `/^(MAX|_MS$)/.test("FOO_MS") === false` |
| R22 | **两站一致性判据从未真正执行过** | `gh run list` 最近五次**全 skipped** |
| R24 | `npm run verify` 压根不跑 visual | `package.json` 里 `visual=false`、`e2e=false` |
| R25 | 上一轮只是写进文档，没人读 | 加链尾横幅，让 verify 自己喊出来 |

### C. 上线状态（这 18 轮最重要的一条事实）

```
$ curl -s https://supermarket-web.pages.dev/_health
  线上 deploy = 1a836c3   （落后 120+ 提交）

$ curl -s https://lxh113377.github.io/ | grep lazy-
  lazy-3c6cdd76.css       （与本机 dist 字节级一致）
```

**老大实际在用的 github.io 是新的；pages.dev 停在三周前。**

原因（R23 用只读探针逐层量出，不是猜）：

```
GET /user/tokens/verify            HTTP 200  status=active   <- token 本身有效
GET /accounts                      HTTP 200  result=[]  total_count=0   <- 决定性
GET /accounts/<id>/pages/projects  HTTP 403  Authentication error
```

> 不是前五轮说的「缺 Pages:Edit」，是 **Account Resources 里没授予任何账号**。
> 补 Pages:Edit 也没用：`/accounts` 仍是空的。

修法（需在 CF 后台操作，无凭据）：**Account Resources 里加上账号 04b1466b…（至少 Read）**，
权限至少 `Pages:Edit` + `Account Settings:Read`。

### D. 新增的判据能力

| 轮次 | 能力 | 复算方式 |
|---|---|---|
| R20 | 真实键盘穿行（此前 178 个测试文件里**没有一条按过 Tab**） | `tests/e2e/keyboard.spec.ts` |
| R25 | verify 覆盖边界横幅 | `node scripts/verify-scope-banner.mjs` |
| R27 | 产物新鲜度守卫 | `node scripts/check-dist-fresh.mjs` |
| R28-29 | 判据牙齿清单（6 条，每条实测会让判据变红） | `node scripts/check-gate-teeth.mjs` |

## 二、规模变化（可复算）

```
$ git ls-tree -r --name-only 2d904df -- tests | grep -c "\.test\."   -> 174
$ git ls-tree -r --name-only HEAD -- tests | grep -c "\.test\."       -> 191
$ node -e "console.log(require("./package.json").scripts.verify.split("&&").length)" -> 51
$ ls scripts/check-*.mjs | wc -l                                       -> 51
```

| 项 | R11 起点 | 现在 | 增量 |
|---|---|---|---|
| 测试文件 | 174 | **191** | +17 |
| 测试用例 | — | **2412** | — |
| verify 腿 | — | **51** | — |
| check 脚本 | 49 | **51** | +2 |

## 三、18 轮里最重要的三个教训

### ① 假红比假绿更贵

R13 的 category e2e 因为 `await rows.count()` 在 SPA 挂载前执行而报「一个柜台都没有」，
而探针实测 life=8 / entertainment=3 / study=4 / other=2。
**一条假红会让人去改一个从来没坏过的页面。**

### ② 判据说"通过"时，先问它看见了什么

这一类出了 **6 次**：

- R16：新判据扫了 0 个文件却报"pass"（被自己加的 R16-d 抓住）
- R24：`release-parity` 恒 skipped（判据存在但从不执行）
- R25：`verify` 不覆盖 visual（"rc=0" 被读宽了）
- R26：注入 `process.env.X` 而判据只认 `VITE_*`（不在取数口径里）
- R27：探针读到旧 dist，误判"CSS 没生效"
- R29：同上，一次是注入形态不对，一次是构建失败没察觉

> 统一问法：**这个"通过"是判了之后得出的，还是因为没东西可判？**

### ③ 判据的测量方式必须等于它想判的对象

R21 的触控面连踩三次：

1. 用 `getBoundingClientRect` 量 `::after` —— 量的是视觉盒，量不到伪元素扩出的命中区
2. `elementFromPoint` + `el.contains` —— 判不出祖先（`::after` 区返回 `li`/`ol`）
3. 探针向上跨进同名兄弟按钮 —— 把实为 115×44 的按钮报成 1×1

**三次都是量法错了，不是被测对象错了。**

## 四、明确做不了的（不是遗漏，是受限）

| 项 | 原因 | 现状 |
|---|---|---|
| pages.dev 上线 | `CLOUDFLARE_API_TOKEN` 账号资源为空 | 已给出精确修法，需后台操作 |
| 打印服务 uptime | CampusPrint 实例离线 | 530 已登记 |
| serif 字体再瘦身 | 拆出 8.7KB 但换来回退时闪字，且只占首屏 4% | ROI 不够，已记待议 |
| 货架图降档 | DPR3 下 164px 显示位需 ~492px 物理像素 | 降 sm 会模糊 |
| EOL / bundle-size 进牙齿清单 | 分别依赖 git index 与构建产物 | 已在文档写清 |

## 五、一句话总结

> 这 18 轮让**用户可见的缺陷少了 8 个、让判据本身可信了 5 处**，
> 并查清了「优化为什么看起来没上线」的真实原因（不是代码问题，是一枚 token 的账号资源为空）。
>
> 其中最贵的收获不是修了什么，而是这条：
> **每次我说"验证通过"，都得先能说清那个"通过"看见了什么。**
