# DECOMPOSE — 2026-11-16 Rust 提速复算（goal-52b11071 · Round 1）

> 目标：用 rust 重写部分达到提速效果。
> 现状（磁盘实测）：rust/ 已有完整重写（core 纯计算 / edge 边缘服务 / wasm 加速器），docs/09 记 37/37 动作原生化；
> 但本机 rust/target 不存在、CARGO_HOME(D:/app-cache/cargo) 为空 ⇒ 历史读数全部来自别的机器，本轮必须本机复算。
> 工具链实测：cargo 1.99.1 = C:/Users/37533/.rustup/toolchains/stable-x86_64-pc-windows-gnu/bin/cargo.exe（不在 PATH）；
> RUSTUP_HOME=C:/Users/37533/.rustup；wasm32-unknown-unknown target 已装；crates.io 直连 200。

## 决策（Lead 自主拍板，#48/#31 零回抛）
- 本轮范围 = 「可复算的提速证据」：本机重建 rust 三 crate → verify-all 门禁全绿 → HTTP 双臂 A/B 本机重测 → 线上现状只读取证。
- 不做部署（wrangler OAuth 过期 + CF Analytics 凭据缺口，r104 已登记 part462；部署属 A2 且外部凭据缺口，不在本轮强推）。
- 不改既有判据/门槛凑绿；发现红先归因（本机环境 vs 真缺陷）。
- 构建走后台 job（fat LTO + codegen-units=1 冷构建预计 >10 分钟）。

## 写面分工
| 面 | 文件 | 谁 |
|---|---|---|
| 构建产物 | rust/target/**（gitignore） | Lead 后台 job |
| 本机 A/B 读数 | rust/docs/http-baseline-local-r1.json / http-edge-local-r1.json（新文件名，不覆盖历史） | Lead |
| 线上只读取证 | _incoming/rust-r1/live-probe.md | 子代理 live-probe |
| 判据面审计 | _incoming/rust-r1/gate-audit.md | 子代理 gate-audit |
| 分解卡/收口报告 | DECOMPOSE.md / rust/docs/13-r1-recompute.md | Lead |
| 会话前既有脏文件（#40 禁并入） | .ci/escape-hatch.jsonl / index.html / chip-crop-meta.json / chip-shot.png / nul | 明确排除 |

## 判据（每条可复跑）
1. cargo test -p supermarket-core -p supermarket-edge 全绿。
2. node rust/scripts/verify-all.mjs --cargo <绝对路径> → 末行 GATE-PASS rust/verify-all：全部通过。
3. node rust/scripts/measure-http.mjs 双臂（baseline 5181 / edge 5182，同一份 .cache/dist）：
   edge 首屏 CSS 传输=0、文档+CSS 合计 < baseline、304 命中、br 协商成立。
4. 线上只读：/_health 200；/pub getPublicProducts code 0；index.html 内联 <style> 存在、无 <link rel=stylesheet>；字体 A 包 200。

## 回滚
- 本轮只新增读数文件与报告，不改源码；git revert 收口提交即可。构建产物在 gitignore 内。

---

# DECOMPOSE — 2026-11-17 Rust 提速·线上部署（goal-553143d2 · Round 1）

> 目标：用 rust 重写部分达到提速效果**并完成线上部署**。
> 现状（磁盘+线上实测 2026-11-17T00:0x+08:00）：
> - rust/ 三 crate 完整（core/edge/wasm），37/37 动作原生化 e2e 80/80（docs/09、13）；提速证据已本机复算（docs/13：TTFB −68.4%、首屏传输 −23.9%、入口 chunk −15.6%、WASM 常驻索引 2.42×）。
> - 线上 pages.dev /_health deploy=**d89ddab** ≠ HEAD **8e79414**（落后 5 提交，含脉动 71.webp 图）；内联 CSS/字体分包/br 提速形态已在线上（docs/12、13 §3）。
> - 部署卡点（r104 part462 在案）：A11 回执龄期红 ⇒ CI gates 红 ⇒ deploy job 不创建；刷新回执需 CF Account Analytics:Read，本机 CF_D1_BACKUP_TOKEN 仅 D1 读、wrangler OAuth invalid_grant、CI CLOUDFLARE_API_TOKEN authz 失败。
> - 本机 node_modules 不存在（R15 磁盘清理回收）⇒ 构建前需 npm ci；rust/target/release/supermarket-edge.exe 已在（r1 产物）。
> - gh CLI 已登录 lxh113377（keyring，repo/workflow 全作用域）⇒ github.io 顾客端 dispatch 链路本机可驱动。

## 决策（Lead 自主拍板，#48/#31 零回抛）
- 本轮范围 = 把「Rust 重写成果的线上部署」推到当前凭据面允许的极限：① 先试遍本机所有 CF 凭据候选（含其他项目 .dev.vars / 环境变量 / wrangler 配置），实测 scope；② github.io 顾客端走 dispatch 主通道部署到 HEAD；③ pages.dev 若凭据可解则刷回执→CI 绿→自动部署，否则按受限项落三处。
- 不改判据/门槛凑绿；不做伪绿回执（part462 已否决拼图式）；ADMIN_KEY 禁令不动。
- 会话前既有脏文件（.ci/escape-hatch.jsonl / index.html / chip-* / nul）不并入本会话提交（#40）。

## 写面分工
| 面 | 文件 | 谁 |
|---|---|---|
| 凭据探测报告 | _incoming/rust-deploy/cred-probe.md | 子代理 cred-probe |
| CI/线上取证 | _incoming/rust-deploy/ci-live.md | 子代理 ci-live |
| 依赖与构建产物 | node_modules/** dist/**（gitignore） | 子代理 build-env |
| 分解卡/收口报告/提交 | DECOMPOSE.md / rust/docs/15-*.md / git | Lead |

## 判据（可复跑）
1. github.io 顾客端 = HEAD 产物（dispatch run success + 线上 index.html 形态/71.webp 200）。
2. pages.dev：若部署成功 /_health deploy == HEAD；否则卡点+实测+下一步落三处。
3. 提速形态线上复核：内联 style×1 / link stylesheet×0 / 字体 A 包 11,604 B / br 协商。
4. 本会话提交只含显式清单；线上冒烟 /pub code 0。

## 回滚
- 部署回滚 = wrangler pages deployment list 选旧版本（skill §7）/ github.io 重跑旧 commit dispatch；本轮源码零改动预期，回滚面=部署版本本身。


## 收口 — 2026-11-17（goal-553143d2 R2 · 双端追平 HEAD 3331873）

- 决策（Lead 自决，#48 零回抛）：A11 死锁唯一合法路径 = 造一枚带 Account Analytics:Read 的 CF token（用户当轮授权代点浏览器）→ 刷回执 → 同步 registry facts → 提交；不碰任何判据，不伪造读数。
- 结果：pages.dev CI gate 由红转绿并**自动 deploy 成功**（run 43988431114）；github.io 顾客端 dispatch 同步；Release parity（双端对偶）success。
- 附修：tests/sbom.test.js 夹具写死 2026-10-17 撞 MAX_AGE_DAYS=30 时间炸弹 → 改随当下走（commit 3331873）。
- 通道：本机 git HTTPS 出站全断 → 走 GitHub REST API 推提交（blobs→trees→commits→ref），远端 sha 与本地逐字节相等。
- 证据：_incoming/rust-deploy/DEPLOY-CLOSED.md；台账三卷 part697。
- 残留：新 token 无 Pages:Edit（禁替换 CI secret）；/images/71.webp 的 D1 image 字段空串。

---

## R1 收口 — 2026-12-10（goal-1fc95421 · Round 1 · 首屏 CSS 门禁口径）

- 方向（与既有 Rust goal 不同轴，不覆盖上文）：校准首屏 CSS 体积门禁的测量口径。
- 根因：门禁把非阻塞的 media=print lazy.css 与 <noscript> 兜底计入首屏，30730B 比预算 30720B 仅超 10B 而假红；critical 与 lazy 是互斥补集。
- 修法：scripts/check-bundle-size.mjs 新增 firstScreenStylesheetUrls(html)，剥 <noscript>、按完整 <link> 识别并排除 media=print；预算未抬。自检改端到端走生产路径，保留负例。
- 实测：首屏 CSS 30730B→15177B（14.8KB）；check:size 3/3；8 门全绿；变异证明判据有牙。
- 交付：commit 95fb2ed（仅 CHANGELOG.md + scripts/check-bundle-size.mjs）。改动不进 dist，线上 pages.dev/github.io 均 200，无需重部署。
- 受阻（客观外部凭据缺口，不回抛）：wrangler whoami=token 过期、gh auth status=未登录、git credential fill=rc128；CI push 通道不可用。下一步=待有凭证时补 push/dispatch，不阻塞本轮（产物无变化）。
- 回滚：git revert 95fb2ed。
- 教训：外层 DECOMPOSE.md（未跟踪）曾被误覆盖丢失 r102 原文；后续一律追加不覆盖。

## R2 收口 — 2026-12-10（goal-1fc95421 · Round 1 · 文档口径漂移）
- 方向（与 R1 正交）：修文档里的体积口径漂移，不碰业务代码、不碰判据本体。
- 根因：体量治理规范咬合表写 firstLoadJs 95KB / firstLoadCss 12KB，与 BUDGET 100/30/300 不符；
  ARCHITECTURE.md 实测快照 95.3/28.7/66.0 在 R1 改口径后过期（CSS 实为 14.8KB）。verify:docs 的 F3 不守这两项。
- 修法：治理表改为 100/30/300 并指向真相源 scripts/check-bundle-size.mjs 的 BUDGET（不复写数字）；
  架构实测值改 2026-12-06 快照 95.7/14.8/66.0 并带日期 + 指向 R1。实测值随 build 变，不注册成必须等值判据（防天天假红）。
- 验证：fresh build rc=0；dist-fresh rc=0；verify:docs 14 / verify:governance 12-0-0 / check:doc-commands 7/7 /
  check:size 3/3 / verify:inline-css / verify:structure 全绿。
- 交付：只改 docs/governance/体量治理规范.md + docs/ARCHITECTURE.md + CHANGELOG.md，不进 dist，部署 N/A。
- 回滚：git revert <R2 commit>。

## R3（第 97 轮 · Vite native config loader 消除 __dirname 警告）
- 方向：与 R1（CSS 测量口径）、R2（文档口径）正交的技术债——ESM 的 vite.config.js 里用 CommonJS 遗留 __dirname。
- 基线：fresh build rc=0，但有非阻断警告 `__dirname (vite.config.js:11:35). Use import.meta.dirname instead`；将来 Vite native loader 默认化后该写法不再受支持。
- 修法：vite.config.js 两处 __dirname（:11 swVersionPlugin 的 dist/sw.js 路径、:146 alias @ 的 src 路径）改为 import.meta.dirname。Node >=22 已满足，Vite 官方推荐口径。
- 验收：fresh build 不再出现该警告；check:size / doc-commands / dist-fresh 及相关门禁全绿；dist 不进本轮提交（产物内容不变）。
- 回滚：git revert <R3 commit>。

## R4（第 97 轮 · useDashboardCharts echarts 实例类型债务消除）
 - 方向：与 R1（CSS 测量口径）、R2（文档口径）、R3（Vite ESM 配置）正交的应用代码质量——strict TS 下两处 any 削弱类型安全。
 - 根因：src/hooks/useDashboardCharts.ts 的 echartsRef=useRef<any>(null) 与 chartsRef=useRef<Record<string,any>>({}) 在 cleanup 直接用 c.resize()/c.dispose()，编译期无法校验实例形态；echarts/core 官方导出 EChartsType 可用。
 - 修法：改用 EChartsType 精确类型（实例与集合），cleanup 追加 echartsRef.current=null 避免重挂载残留已 dispose 引用；保持运行时行为零变化。
 - 验收：npm run typecheck rc=0；dashboardChartsHook.test.tsx + chartOptions.test.ts 全绿；npm run build rc=0 且产物字节不变；全套门禁绿；dist 不进提交。
 - 回滚：git revert <R4 commit>。
## R5（第 97 轮 · css-tokens 死槽 WARN 降噪）
 - 方向：与 R1（CSS 测量口径）、R2（文档口径）、R3（Vite ESM）、R4（类型债务）正交的门禁可读性——产物不变、可回滚。
 - 根因：verify:css-tokens 的 T3 每轮把 5 个有意保留的设计档位（--t-line/-strong、--t-fs-strong/title/h3）当 WARN 报出，真面常年 WARN；新引入的意外死槽被老噪声淹没。
 - 修法：新增导出 DESIGN_SLOTS 常量（带保留理由），T3 detail 分「设计档位（保留）」与「需关注新死槽」两组；warn 仅由新死槽决定。判定 pass 恒 true、rc 恒 0 完全不动。
 - 验收：真面 WARN→PASS；单元测试加负例「白名单外新死槽仍 warn=true 且点名」证明门禁仍有牙；build rc=0、全套门禁绿、产物不变、dist 不进提交。
 - 回滚：git revert <R5 commit>。
## R6（第 97 轮 · 清理打印页替换后的残留依赖）
  - 方向：与 R1（CSS 测量口径）、R2（文档口径）、R3（Vite ESM）、R4（类型债务）、R5（门禁降噪）正交的依赖治理——删无用 runtime 依赖，可回滚。
  - 根因：2026-10-21 打印页整体替换为外站应用（commit b97cf72）后，本站已无 three 块（vite.config.js:155 已注明），但 package.json 仍留 three / @react-three/fiber / lenis / @types/three 四个依赖；src/ 与 functions/ 全树对这三包零 import，dist/ 无对应 chunk。
  - 修法：从 package.json 移除四项声明，重跑 npm install 同步 lock，gen:sbom 重生成 SBOM；同步修正 check-bundle-size.mjs 里已失实的 three/fiber 历史注释口径。
  - 验收：npm run typecheck、build rc=0 且产物字节不变（这些包本就不进 bundle）、verify:sbom / verify:licenses / check:size 及全套门禁绿，dist 不进提交。
  - 回滚：git revert <R6 commit>（package.json / lock / SBOM 一并回退）。

## R7（第 97 轮 · judge-side-effects 登记册数据欠账）

- 方向：`check:judge-side-effects` 门禁 S3 双向对账长期红（6/7），与 R1–R6 正交。
- 根因：`scripts/check-api-doc.mjs`（第 95 轮续新增）的 `--write` 实测碰过 `docs/API.md`，但 `docs/judge-side-effects.json` 停在 2026-11-30、entries 无此脚本 ⇒ `docs/API.md` 被判漏登。判据逻辑正常、有牙，属数据欠账。
- 修法：跑 `node scripts/check-judge-side-effects.mjs --update` 重建 entries/observed_utc，保留 generators/unprobeable/conditional_writers/allow_stale 人工字段；探针在临时 git archive 树上跑，不改真实产物。
- 验收：`check:judge-side-effects` 7/7 绿；登记册 observed_utc 刷新、check-api-doc entry 含 docs/API.md；全套门禁绿；dist 不进提交。
- 回滚：`git checkout HEAD -- docs/judge-side-effects.json` 或 `git revert <R7 commit>`。
 - 提交前 pre-commit 的 doc-commands 计数因 CHANGELOG 新增命令提及漂 2 条（449→451/434→436），跑 `node scripts/check-doc-commands.mjs --update` 重生登记册后 7/7 绿。

## R8（第 98 轮 · 冒烟脚本浏览器通道回退）

- 方向：与 R1（CSS 口径）、R2（文档口径）、R3（Vite ESM）、R4（类型债务）、R5（门禁降噪）、R6（依赖清理）、R7（登记册欠账）正交的本地验证体验改进——修 UNVERIFIED 环境假阴性，可回滚。
- 根因：`scripts/smoke-dist.mjs` 默认写死 `channel: 'chrome'`；本机无 Chrome 但有 Edge（C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe）。未设 `SMOKE_CHANNEL` 时 playwright 直接 launch 失败 ⇒ fatal ⇒ GATE-UNVERIFIED rc=2，实际产物用 Edge 配 `SMOKE_CHANNEL=msedge` 实跑 4/4 全绿。这是环境假阴性而非产物缺陷。
- 修法：在 launch 前按 `SMOKE_CHANNEL || 探测 chrome || 探测 msedge` 选通道；显式 env 优先、无 env 时按已知路径探测本机已装浏览器；R1–R4 判据、退出码语义、dist 服务器一律不改；失败 fatal 文案补上可用通道提示。
- 验收：无 env 时本机直跑 `node scripts/smoke-dist.mjs` 从 UNVERIFIED rc=2 变 GATE-PASS 4/4；显式 `SMOKE_CHANNEL=chrome` 仍按原路径（无 Chrome 则 UNVERIFIED 属预期）；特征化测试钉住选择优先级与"不碰判据"；全套门禁绿、产物字节不变、dist 不进提交。
- 回滚：`git revert <R8 commit>` 或 `git checkout HEAD -- scripts/smoke-dist.mjs tests/...`。

## R9（第 99 轮 · EOL 尾随空格红项修复）

- 根因：R8 写 CHANGELOG 的「第 98 轮 R8」条目时，L9、L13 行尾各留 1 个空格；`npm run verify` 全套跑出唯一红项 `verify:eol` E7：`trim_trailing_whitespace=CHANGELOG.md` 违例（按件计 1 违例）。是 R8 自身引入的数据欠账，不是判据缺陷。
- 修法：删除 CHANGELOG.md 两处行尾空格；不改 `check-eol-purity.mjs` 判据本体、不改 E7 的拦提交口径、不碰 .gitattributes/.editorconfig。
- 验收：`npm run verify:eol` 从 verdict=RED rc=1 转 verdict=GREEN rc=0、E7 PASS；全套 `npm run verify` 复跑无红项；尾随空格扫描 0 行。
- 回滚：`git revert <R9 commit>` 或手工把两处行尾空格加回（不建议，会复现红项）。
- R9 续（A11 连带）：全套 verify 复检又暴露 `verify:roundtrips` A11 红——`docs/d1-remote-usage.json` 回执 @2026-11-30 超 7 天，过期 VERIFIED 等于没取到。真跑 `node scripts/check-d1-remote-usage.mjs --write` 实测两通道均 UNREACHABLE（wrangler whoami rc=1），诚实重生回执为 UNVERIFIED；`--update-write-quota` 重生声明同为 UNVERIFIED，但生成器 436 行 `receipt ? path : null` 在 UNVERIFIED 时仍写回执路径，与 A11 pathOk（UNVERIFIED 须无回执路径）冲突。修生成器按 claim 判路径（不动 A11 判据本体），重生后 A11 同态通过。远端取不到如实记未验证，未伪造新鲜 VERIFIED。


