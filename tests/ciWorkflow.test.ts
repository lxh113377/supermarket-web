// @vitest-environment node
/**
 * CI 门禁链自身的常驻反向用例（第九轮 R9-H1）
 *
 * 对标三件实测到的做法：
 * - `microfeed` `tests/unit/ci-workflow.test.ts`：把工作流文件当被测对象，断言 step 顺序与
 *   secret 白名单**全等**，并 `not.toContain` 危险写法；
 * - `vendure` `.github/workflows/scripts/dependency-impact.test.js`：门禁脚本自带测试（含 mock 失败注入）；
 * - `saleor` `.semgrep/`：每条规则同时带「必须命中」与「必须不命中（`# ok:`）」两类样本。
 *
 * 为什么本仓必须有它（不是理论洁癖）：`deploy.needs` 从 09-24 起在 ci.yml 注释与 CHANGELOG 里
 * 被写成"具备阻断力"，而**实际 needs 只有 build-and-test**，`e2e` 红了照常部署，直到防线轮才接上
 * ——「注释说阻断 ≠ 真阻断」是本仓两次踩过的假安全感。这条测试把它钉成机器判据。
 *
 * 反例（已实跑，见第八轮交付记录 / 本轮 CHANGELOG）：删掉 needs 里任一项、把某处 uses 改回标签、
 * 或改掉一个必需 step 名 ⇒ 本文件对应用例变红。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { execFileSync, spawnSync } from 'node:child_process'
import { join } from 'node:path'
// 带 timeout 位的 CLI 腿必须过守卫（cli-leg-coverage 的欠账上限是硬 0）：
// 裸 spawnSync 把「子进程没跑起来」与「跑了但判红」混成同一种红，本文件⑤那条自证腿属于此类。
import { assertCliRan } from './helpers/cliLeg.js'

const WF_DIR = join(__dirname, '..', '.github', 'workflows')
/**
 * 行尾归一化（不是可选项）：本机工作树是 CRLF（git autocrlf 会把 LF 换成 CRLF 落盘），
 * 而 ubuntu runner 上是 LF。行锚定正则不归一就会**本地红 / CI 绿**，
 * 那是比缺失判据更糟的形态（一台会误报的机器）。
 */
const readWorkflow = (name: string) => readFileSync(join(WF_DIR, name), 'utf8').replace(/\r\n/g, '\n')
const ci = readWorkflow('ci.yml')
const allWorkflows = readdirSync(WF_DIR).map((f) => [f, readWorkflow(f)] as const)


/** 取 job 名列表（jobs: 下两空格缩进的键） */
function jobNames(text: string): string[] {
  const start = text.indexOf('\njobs:\n')
  if (start < 0) return []
  const body = text.slice(start + 7)
  const names: string[] = []
  for (const line of body.split('\n')) {
    const m = /^  ([a-zA-Z0-9_-]+):[ \t]*(#.*)?$/.exec(line)
    if (m) names.push(m[1])
  }
  return names
}

/** deploy job 的 needs 列表 */
function deployNeeds(text: string): string[] {
  const m = /\n  deploy:\n([\s\S]*?)(?=\n  [a-zA-Z0-9_-]+:\n|$)/.exec(text)
  if (!m) throw new Error('找不到 deploy job')
  const n = /needs:\s*\[([^\]]*)\]/.exec(m[1])
  if (!n) throw new Error('deploy job 没有 needs —— 即"红了也照常部署"')
  return n[1].split(',').map((s) => s.trim()).filter(Boolean)
}

const JOBS = jobNames(ci)
const NEEDS = deployNeeds(ci)

describe('deploy 的阻断链（注释说阻断不算，看 needs）', () => {
  it('CI 至少含这六个 job', () => {
    // 2026-10-08 分层 CI：build-and-test 拆为 gates（快门禁，推送阻断+部署闸），
    // 深门禁移入独立链 ci-deep.yml（夜兜底 + 后端相关路径触发），见下方 deep 段断言。
    // 2026-10-09 第七十三轮 I-73-1：新增 browser-install（浏览器冷下载的唯一发生地），
    // 名单变更必须与 .ci/contract.json 的 requiredJobs 同笔 —— 下方桥接判据钉着这条。
    expect(new Set(JOBS)).toEqual(
      new Set(['gates', 'browser-install', 'e2e', 'e2e-cloud-stub', 'visual', 'deploy']),
    )
  })

  it('deploy.needs 必须覆盖全部判据 job（缺一即"判据假安全感"）', () => {
    const gates = JOBS.filter((j) => j !== 'deploy')
    const missing = gates.filter((j) => !NEEDS.includes(j))
    expect(missing, `这些判据 job 红了也照常部署：${missing.join(', ')}`).toEqual([])
    expect(NEEDS.length).toBe(gates.length)
  })

  // 桥接判据（2026-10-08 补）：分层 CI 把 build-and-test 改名为 gates 时，**没人在看**
  // `.ci/contract.json` 的 requiredJobs —— 该文件是跨项目 CI 全绿契约的必需 job 名单，
  // pre-push 的 verdictOf 对不上的 job 判 BLOCKED「缺少必需 job」（改名当天：普通推送必被挡，
  // 只有逃生门能过）。ciWorkflow 只看 ci.yml 内部一致性、ciGreenContract 只看契约自身自洽，
  // 两张网之间正好漏掉这条缝。本判据把两张网缝上：ci.yml 的 job 集合 ⇄ 契约必需 job 逐项相等。
  it('契约必需 job 名单 ⇄ ci.yml 实际 job 集合逐项相等（改名/增删 job 必须同笔改 .ci/contract.json）', () => {
    const contract = JSON.parse(readFileSync(join(WF_DIR, '..', '..', '.ci', 'contract.json'), 'utf8')) as { requiredJobs?: string[] }
    expect(Array.isArray(contract.requiredJobs), '.ci/contract.json 的 requiredJobs 不是数组').toBe(true)
    expect(new Set(contract.requiredJobs)).toEqual(new Set(JOBS))
  })

  it('其余 workflow 是独立链（不经 deploy），必须显式声明，勿误当阻断门禁', () => {
    const standalone = allWorkflows
      .filter(([f]) => f !== 'ci.yml')
      .map(([f, t]) => [f, /needs:/.test(t)] as const)
    expect(standalone.every(([, hasNeeds]) => !hasNeeds),
      'standalone workflow 里出现了 needs —— 说明有人把它当阻断链，需同步本测试').toBe(true)
  })
})

describe('供应链卫生：actions 全部钉到提交 SHA', () => {
  it('全部 workflow（含新增文件）里每个 uses: 都是 40 位十六进制', () => {
    const offenders: string[] = []
    for (const [file, text] of allWorkflows) {
      for (const line of text.split('\n')) {
        const m = /^\s*-?\s*uses:\s*(\S+)/.exec(line)
        if (!m) continue
        const ref = m[1].replace(/['"]/g, '')
        if (!/@[0-9a-f]{40}$/.test(ref)) offenders.push(`${file}: ${ref}`)
      }
    }
    expect(offenders, `未钉 SHA 的 action：${offenders.join(' | ')}`).toEqual([])
  })

  it('钉 SHA 的行必须同时保留可读版本注释（便于人工复核升级）', () => {
    const pinned = ci.split('\n').filter((l) => /uses:\s*\S+@[0-9a-f]{40}/.test(l))
    expect(pinned.length).toBeGreaterThanOrEqual(10)
    const uncommented = pinned.filter((l) => !/#\s*v?\d/.test(l))
    expect(uncommented, `缺版本注释的钉版行：${uncommented.join(' | ')}`).toEqual([])
  })
})

describe('密钥卫生：workflow 里不得出现明文密钥值', () => {
  const SECRET_KEY_RE = /(ADMIN_KEY|API_KEY|_TOKEN|SECRET|PASSWORD)\s*:\s*['"]?([A-Za-z0-9][A-Za-z0-9+/_=-]{7,})/g

  it('命中"密钥名: 长值"的行只能是 ${{ secrets.* }} 或已登记的公开量', () => {
    const ALLOW_PUBLIC_VALUES = /^(04b1466b2606b678a332fe6f26aa87ec)$/
    const bad: string[] = []
    for (const [file, text] of allWorkflows) {
      for (const line of text.split('\n')) {
        if (/secrets\./.test(line) || /^\s*#/.test(line)) continue
        for (const m of line.matchAll(SECRET_KEY_RE)) {
          if (!ALLOW_PUBLIC_VALUES.test(m[2])) bad.push(`${file}: ${m[1]}=<非 secrets 引用>`)
        }
      }
    }
    expect(bad, `疑似明文密钥：${bad.join(' | ')}`).toEqual([])
  })

  it('反向断言：workflow 里出现的 ADMIN_KEY 一律走 secrets 注入', () => {
    const raw = allWorkflows.filter(([, t]) => /ADMIN_KEY/.test(t)).map(([f]) => f)
    expect(raw, '本仓 workflow 不该直接引用 ADMIN_KEY（密钥只在 Cloudflare Pages secret 与 .dev.vars）')
      .toEqual([])
  })
})

describe('关键 step 存在性（改名即红，防"门禁静默消失"）', () => {
  // 2026-10-08 分层：step 名单按"住在哪条链"分两组 —— gates（每笔推送阻断+部署闸）
  // 与 deep（ci-deep.yml：夜兜底 + 后端相关路径触发）。挪链时两组互检，防门禁静默消失。
  const REQUIRED_STEPS = [
    // 第六十六轮拆成两腿：生产树阻断 + 全树只报不拦（名字自带后缀，防"把阻断力偷偷挪到构建期工具链上"，
    // 也防其中任一腿哪天静默消失）。归属与可利用性口径见 docs/dependency-audit.md。
    'Dependency audit (production tree, high+) — 阻断',
    'Dependency audit (full tree incl. dev toolchain) — 只报不拦',
    'Secret scan',
    'File-name case collision check',
    'Env var registry gate (code vs docs/env-vars.md)',
    'Static HTML CSP gate (no dead inline styles)',
    'Import cycle check',
    'API contract drift check',
    // 第 95 轮续：人读版 docs/API.md 此前是三份 API 面里唯一没有漂移判据的。
    'API doc drift check (docs/API.md)',
    // 第 95 轮续：整文件重写截断过两次，地板判据守关键文件结构。
    'Structural floor gate (critical files)',
    // 第七十三轮 I-73-4：第七十二轮立的两条闸当时只进本地 verify 链、没进 CI 阻断链。
    // 把它们写进这份"一个都不能少"的名单，就是拿既有判据把**接线本身**判住 ——
    // 不另立新闸（one-fact-one-judge），也不靠下一轮人肉 grep 发现"其实没接上"。
    'Contract breakage diff check',
    'Local-CI gate parity check',
    'Doc facts consistency gate',
    'Numeric limit provenance gate',
    'Error semantics registry gate',
    'PII inventory gate',
    'Production license gate',
    'CHANGELOG entry gate',
    // 2026-10-24：登记值连续两轮漏更（codeFace.files.src 两次都是隔一轮才被 F2 抓到），
    // 根因是这条判据只住在本地 verify 链、不在 CI 阻断链 ⇒ 本地跑子集就完全看不见。
    // 按 I-73-4 的既有做法把它钉进这份名单：拿判据守接线，不靠下一轮人肉 grep。
    'Governance registry three-way sync gate',
    'Bundle size budget (gzip, first-load)',
    'Pages Functions deployable-artifact check (compile, no deploy)',
    // 第 96 轮 R3：动画属性闸。它治的形态（无限循环动画 box-shadow/background-position）
    // 构建不报错、单测测不到、视觉断言看不见，只有真机 Lighthouse 能发现 ⇒ 必须钉在阻断链上，
    // 否则下一轮又在同一处重写一遍也没人拦。
    'Animation properties gate (composited-only keyframes)',
  ]
  const DEEP_STEPS = [
    'API response-shape contract gate',
    'Schema drift check (migrations vs schema.sql)',
    'Migration replay and baseline reconstruction check',
    'D1 round-trip complexity gate (slope vs input size)',
    'Function-level authorization coverage gate',
    'Backup restore drill (encrypt -> decrypt -> restore, no CF creds needed)',
    'CLI entrypoint real-run gate',
    'CLI leg guard coverage gate (npm run verify:cli-legs)',
    'Empirical artifact-write probe (blind candidates)',
    'Backend contract verify (node:sqlite mock D1)',
  ]
  const steps = (text: string) => [...text.matchAll(/-\s*name:\s*(.+?)\s*$/gm)].map((m) => m[1])

  it('gates（快门禁）里这些 step 一个都不能少', () => {
    const body = /\n  gates:\n([\s\S]*?)(?=\n  [a-zA-Z0-9_-]+:\n|$)/.exec(ci)?.[1] ?? ''
    const have = steps(body)
    const missing = REQUIRED_STEPS.filter((s) => !have.includes(s))
    expect(missing, `CI 快门禁里缺失 step：${missing.join(' | ')}`).toEqual([])
    // 反向钉：快门禁里不许残留被移去 ci-deep 的深门禁（挪链挪一半 = 两边都以为对方在跑）
    const leaked = DEEP_STEPS.filter((s) => have.includes(s))
    expect(leaked, `深门禁混进了快门禁：${leaked.join(' | ')}`).toEqual([])
  })

  it('ci-deep（深门禁独立链）里这些 step 一个都不能少', () => {
    const deep = readWorkflow('ci-deep.yml')
    const body = /\njobs:\n([\s\S]*?)$/.exec(deep)?.[1] ?? ''
    const have = steps(body)
    const missing = DEEP_STEPS.filter((s) => !have.includes(s))
    expect(missing, `ci-deep 里缺失 step：${missing.join(' | ')}`).toEqual([])
    // 独立链反查（同下方"其余 workflow 是独立链"的口径，这里对被测文件本身钉死）
    expect(deep, 'ci-deep 出现阻断依赖声明 ⇒ 它不再是独立链，须同步修订本测试').not.toMatch(/needs:/)
  })

  it('deploy 后置：本端冒烟与回滚两道都得在（缺一即"发完不看"）', () => {
    const body = /\n  deploy:\n([\s\S]*?)$/.exec(ci)?.[1] ?? ''
    const have = steps(body)
    for (const need of ['Deploy to Cloudflare Pages', 'Smoke test deployed API',
      'Rollback to previous deployment (smoke failed)', 'Rollback failed (manual intervention required)']) {
      expect(have, `deploy job 缺 step：${need}`).toContain(need)
    }
    // 第九轮实测教训（反向钉住）：双端一致性判据**不许**搬回 deploy job ——
    // 顾客端链路与本 job 并行，放这里必然把"还没轮到另一端"误判成故障（CI 首跑实证）。
    expect(body, '双端一致性判据又回到 deploy job 了，会被并行时序误报').not.toContain('verify:parity')
  })

  it('双端一致性判据住在独立 workflow，且落在 CI 完成之后、只报警不回滚', () => {
    const rp = readWorkflow('release-parity.yml')
    const body = /\njobs:\n([\s\S]*)$/.exec(rp)?.[1] ?? ''
    const have = steps(body)
    expect(have).toContain('Verify two-end release parity')
    expect(rp).toContain("workflows: ['CI']")
    expect(rp).toContain('types: [completed]')
    // 第 96 轮 R22 修：这里原本断言 conclusion == 'success'，理由是
    // 「只有 CI 绿才核，否则两端本就可能不同批，报警会淹掉真信号」。
    //
    // 那个理由本身没错，但它漏了一个更硬的结构事实：CI 的 deploy job 自 2026-11-30 起
    // 因 CLOUDFLARE_API_TOKEN 权限失效而**恒失败** ⇒ CI 的 conclusion 永远不是 success
    // ⇒ 本 workflow 恒 skipped。实测最近五次运行：**全部 skipped，一次都没真跑过**。
    //
    // 一个永远不执行的判据比没有判据更糟：它让人以为两站一致性有人管。
    // 而手动跑一次 verify:parity 立刻暴露真相：
    //   pages.dev  指纹 sm-v1796051765517  bundle=index-YVqgQwkd.js
    //   github.io  指纹 sm-v1796355875955  bundle=index-BaNmJ0L0.js
    //   相差 5069 分钟（84 小时）=> 半发布，pages.dev 落后近 4 天。
    //
    // 所以判据改成「CI 跑完就核，不论红绿」——本判据要回答的问题是
    // 「两个托管目标是不是同一批产物」，这与 CI 其它 job 红不红**无关**。
    // 若 CI 红了导致产物没更新，本判据会如实报两端不一致，那正是它该报的。
    //
    // 两条一起守：① 不许要求 == 'success'（会锁死）；② 必须排除 cancelled（取消的运行没有产物）。
    expect(rp, 'condition 又要求 conclusion == success ⇒ CI deploy 恒失败时本判据永远不跑').not.toContain("github.event.workflow_run.conclusion == 'success'")
    expect(rp, '没有排除 cancelled ⇒ 被取消的运行也会触发核对，制造噪声').toContain("conclusion != 'cancelled'")
    // 基线取发布提交的时刻，而不是"本步开始时刻"——后者会把上一批构建误判成已刷新
    expect(rp).toContain('--format=%ct')
    expect(rp).toContain('PARITY_AFTER_TS:')
    // 有 checkout 才能用 git（首稿就漏了这一步）。只断言"首步是 Checkout"这一条不变量——
    // 曾写过一条"run: git ... 之前必须有 name: Checkout"的正则，无法判断位置 ⇒ 把合法形态也判红，
    // 属"过严的判据与缺失的判据一样有害"，已删。
    expect(have[0], 'release-parity 第一步必须是 checkout，否则后续 git 命令无从执行').toBe('Checkout')
    // 只报警不回滚
    expect(body).not.toContain('rollback')
  })

  it('CHANGELOG 门禁必须拿到 push 区间（GITHUB_EVENT_BEFORE），否则退回单提交校验', () => {
    const block = /\n\s*-\s*name:\s*CHANGELOG entry gate\n([\s\S]*?)(?=\n\s*-\s*name:|\n\n)/.exec(ci)?.[1] ?? ''
    expect(block).toContain('GITHUB_EVENT_BEFORE')
    expect(block).toContain('github.event.before')
  })

  /**
   * 钉死 vitest 的判定环境（2026-10-24，一手 CI 红的根因修复 + 它自己的守门腿）。
   *
   * 案发现场：61c7f05 的 gates step 20 判红三条（DashboardAiCard 的 rule 徽章 / dify 徽章 /
   * 接口失败降级）。本地跑完整 verify 链 44 步全绿、CI 却红 —— 根因既不在判据也不在代码，
   * 在环境：vite 默认 envDir=项目根会读根目录 .env（内有 VITE_CB_API_BASE），于是 IS_CLOUD
   * 在本地恒 true、在没有 .env 的 CI 上恒 false，同一份代码两边跑的是不同分支。
   *
   * 本腿的职责：把 vite.config.js 里那句 test.env 钉成「必须存在且两个端点键都是非空」的
   * sentinel。删掉它 ⇒ IS_CLOUD 重新变成「取决于本机有没有一个私有文件」，那批红就会复发，
   * 而且是「本地绿 CI 红」这种最费人的复发形态。与下面那条 Build step 烘焙端点是同族防线。
   *
   * 刻意不写正则、不碰行尾归一：本仓已两次栽在往代码里塞转义序列（一次把字符串劈成两行，
   * 一次把 CRLF 判成机器依赖），这里用 indexOf 切片就够，少一层不确定性。
   */
  it('vitest 判定环境必须钉死（IS_CLOUD 不得取决于本机有没有 .env）', () => {
    const viteCfg = readFileSync(join(WF_DIR, '..', '..', 'vite.config.js'), 'utf8')
    const at = viteCfg.indexOf('env: {')
    expect(at, 'vite.config.js 的 test 段没有 env 钉定 ⇒ IS_CLOUD 会随本机有无 .env 漂移（一手：61c7f05 的 gates step 20 红三条）').toBeGreaterThan(-1)
    const seg = viteCfg.slice(at, at + 240)
    for (const key of ['VITE_CB_API_BASE', 'VITE_CB_PUBLIC_API_BASE']) {
      const q = seg.indexOf(key + ": '")
      expect(q, 'test.env 缺键 ' + key).toBeGreaterThan(-1)
      // ": '" 是三个字符（冒号 + 空格 + 开引号），偏移必须是 +3；写成 +4 会跳掉值的
      // 第一位，把空串 '' 读成 ', ' 而误判非空 —— 变异验真（把 sentinel 改成空串）实测
      // 抓到过这个 off-by-one，本行注释就是那次留下的。
      const rest = seg.slice(q + key.length + 3)
      const val = rest.slice(0, rest.indexOf("'"))
      expect(val.length, key + ' 必须是非空 sentinel（钉在「有后端」一侧，理由见 vite.config.js 注释）').toBeGreaterThan(0)
    }
  })

  it('Build step 必须烘焙线上端点（坑 27 防线，两处 Build 都要）', () => {
    const blocks = ci.split('\n').join('\n')
    const builds = [...blocks.matchAll(/-\s*name:\s*Build[\s\S]*?\n(?=\s{6}-\s*name:|\s{4}\S)/g)]
    expect(builds.length).toBeGreaterThanOrEqual(1)
    for (const b of builds) {
      expect(b[0]).toContain('VITE_CB_API_BASE')
      expect(b[0]).toContain('VITE_CB_PUBLIC_API_BASE')
    }
  })
})

describe('.github 静态件结构（新加的模板也得有人守，否则"有模板"只是感觉）', () => {
  const ISSUE_DIR = join(WF_DIR, '..', 'ISSUE_TEMPLATE')

  /** 轻量结构判据：制表符、name 头、每个 `- type:` 后必须紧跟同层 attributes */
  function yamlProblems(name: string, text: string): string[] {
    const bad: string[] = []
    if (/\t/.test(text)) bad.push(`${name}: 含制表符缩进（YAML 禁止）`)
    if (!/^name:\s*\S/m.test(text)) bad.push(`${name}: 缺 name: 头（GitHub 会静默忽略该表单）`)
    const lines = text.replace(/\r\n/g, '\n').split('\n')
    for (let i = 0; i < lines.length; i++) {
      const m = /^(\s*)-\s+type:\s*\S/.exec(lines[i])
      if (!m) continue
      const indent = m[1]
      const proper = new RegExp(`^${indent} {2}attributes:`)
      const wrongIndent = new RegExp(`^${indent}(?: {1,1}| {3,})attributes:`)
      // 块体范围：到下一个同级 `- ` 条目或整体 dedent 为止
      let hasAttributes = false
      let misplacedAt = 0
      for (let j = i + 1; j < lines.length; j++) {
        const l = lines[j]
        if (new RegExp(`^${indent}-\\s`).test(l)) break
        if (!/^\s/.test(l) && l.trim() !== '') break
        if (proper.test(l)) { hasAttributes = true; break }
        if (wrongIndent.test(l) && !misplacedAt) misplacedAt = j + 1
      }
      if (!hasAttributes) {
        bad.push(misplacedAt
          ? `${name}: 第 ${misplacedAt} 行 attributes: 缩进不对（应比 - type: 多两格；GitHub 会静默忽略该条目）`
          : `${name}: 第 ${i + 1} 行的 - type: 块里没有 attributes: 条目`)
      }
    }
    return bad
  }

  const forms = readdirSync(ISSUE_DIR).filter((f) => /^(bug_report|feature_request)\.yml$/.test(f))

  it('至少有两个表单，且逐个通过结构判据', () => {
    expect(forms.length).toBeGreaterThanOrEqual(2)
    const problems = forms.flatMap((f) => yamlProblems(f, readFileSync(join(ISSUE_DIR, f), 'utf8')))
    expect(problems, problems.join(' | ')).toEqual([])
  })

  it('config.yml 关掉空白 issue 并给出安全通道（SECURITY.md 的入口）', () => {
    const cfg = readFileSync(join(ISSUE_DIR, 'config.yml'), 'utf8').replace(/\r\n/g, '\n')
    expect(cfg).toContain('blank_issues_enabled: false')
    expect(cfg).toContain('security/advisories/new')
  })

  it('判据自身可证伪：把写坏过的缩进喂进去必须报错；而合法顺序（type→id→attributes）不得报错', () => {
    // 反例＝本仓 feature 模板首稿真犯过的错（attributes 多缩了两格、value 反而 dedent）
    const broken = 'name: X\nbody:\n  - type: markdown\n      attributes:\n    value: |\n      hi\n'
    expect(yamlProblems('broken', broken).length, '缩进写坏却没报 → 判据失效').toBeGreaterThan(0)
    // 正例 1：GitHub issue-form 的合法顺序是 type → id → attributes（第一版判据要求紧挨着，
    // 把自己人全判红了 —— 过严的判据与缺失的判据一样有害，这里钉住）
    const legalWithId = 'name: X\nbody:\n  - type: textarea\n    id: what\n    attributes:\n      label: 现象\n'
    expect(yamlProblems('legalWithId', legalWithId)).toEqual([])
    // 正例 2：markdown 块（无 id）
    const fixed = 'name: X\nbody:\n  - type: markdown\n    attributes:\n      value: |\n        hi\n'
    expect(yamlProblems('fixed', fixed)).toEqual([])
    // 反例 2：整块缺 attributes
    const missing = 'name: X\nbody:\n  - type: textarea\n    id: what\n    label: 现象\n'
    expect(yamlProblems('missing', missing).length).toBeGreaterThan(0)
  })
})

describe('权限最小化（OpenSSF token-permissions 自查）', () => {
  it('每个 workflow 顶层都声明 permissions 且不含写权限（deploy 需要的除外）', () => {
    for (const [file, text] of allWorkflows) {
      const m = /^permissions:\n((?:[ \t]+\w+:[ \t]+\w+\n?)+)/m.exec(text)
      expect(m, `${file} 缺顶层 permissions`).toBeTruthy()
      const block = m![1]
      expect(block, `${file} 给了写权限`).not.toMatch(/:\s*write/)
      expect(block).toMatch(/contents:\s*read/)
    }
  })

  it('并发组：能跑 PR／多 ref 的 workflow，cancel-in-progress 时必须按 ref 分组', () => {
    // 真不变量的来源是实测坑 #1：ci.yml 曾用固定组名，导致 dependabot 多 PR 与 main run 互砍（5/5 全卡 unstable）。
    // 但"固定组"本身不总是缺陷：dispatch.yml 只 on: push: branches:[main]（PR 根本不触发它），
    // 固定组 + cancel-in-progress 是**故意的去重**（连续 push 只 dispatch 一次）；uptime.yml 是
    // 固定组 + cancel-in-progress: false（排队不砍）。⇒ 判据只对"可能多 ref 并发"的 workflow 生效。
    for (const [file, text] of allWorkflows) {
      if (!/concurrency:/.test(text)) continue
      const cancels = /cancel-in-progress:\s*true/.test(text)
      const multiRef = /pull_request|push:[\s\S]*?branches:[^\n]*\[[^\]]*,/.test(text)
        || /^\s*branches:\s*\[[^\]]*,/m.test(text)
      const groupIsRefScoped = /group:.*github\.ref/.test(text)
      if (cancels && multiRef) {
        expect(groupIsRefScoped, `${file} 用固定组名 + cancel-in-progress，PR 与 main 会互砍`).toBe(true)
      }
    }
    // 反向自证：ci.yml 必须落在"受本规则约束"的集合里，否则这条断言会退化成空转真
    expect(/pull_request/.test(ci), 'ci.yml 不再响应 pull_request，本判据的分母已失效，须同步修订').toBe(true)
    expect(/group:.*github\.ref/.test(ci)).toBe(true)
  })
})

/**
 * 模板注入自查（第十轮 R10-M1）——zizmor 最高价值那条规则的零依赖替代。
 * 规则形状照 zizmor `template-injection`：`run:` 块里插值**不可信上下文**
 * （github.event.* / github.head_ref / github.actor 等，PR 标题/分支名由外人控制）
 * 即等于把字符串塞进 shell 执行；正确写法是先 `env:` 映射，脚本里只引 `$VAR`。
 * 装 zizmor 要多一个 job + 一堆 `# zizmor: ignore` 注释税，本仓已全量 SHA pin，
 * 只剩这一类真实风险 ⇒ 用 15 行自查挡住，不起新依赖。
 */
const UNTRUSTED = /github\.(event|head_ref|actor|triggering_actor)\b/

function interpolationInsideRunBlocks(text: string): string[] {
  const lines = text.split('\n')
  const hits: string[] = []
  let inRun = false
  let runIndent = 0
  lines.forEach((line, i) => {
    const t = line.trim()
    const indent = line.length - line.trimStart().length
    if (inRun) {
      if (t !== '' && indent <= runIndent) inRun = false
    }
    if (!inRun) {
      // YAML 里 step 既可能写成 `run: |` 独占行，也可能写成 `- run: echo ...` 列表项同行
      const opener = /^(-\s+)?run:\s*[|>][-+]?\s*$/.exec(t)
      if (opener) {
        inRun = true
        runIndent = indent
        return
      }
      const inline = /^(-\s+)?run:\s*(.+)$/.exec(t)
      if (inline && /\$\{\{/.test(inline[2]) && UNTRUSTED.test(inline[2])) {
        hits.push(`第 ${i + 1} 行：内联 run 直接插值不可信上下文`)
      }
      return
    }
    if (/\$\{\{/.test(line) && UNTRUSTED.test(line)) {
      hits.push(`第 ${i + 1} 行：run 块内插值不可信上下文 ⇒ 改走 env:`)
    }
  })
  return hits
}

describe('workflow 模板注入自查（run 块不得插值不可信上下文）', () => {
  it('反例夹具必须被抓到（否则本判据恒绿=没测）', () => {
    const bad = [
      'jobs:', '  a:', '    steps:', '      - name: 打印 PR 标题',
      '        run: |', '          echo ${{ github.event.pull_request.title }}',
    ].join('\n')
    expect(interpolationInsideRunBlocks(bad)).toHaveLength(1)
    const badInline = ['jobs:', '  a:', '    steps:', '      - run: echo ${{ github.head_ref }}'].join('\n')
    expect(interpolationInsideRunBlocks(badInline)).toHaveLength(1)
  })

  it('正例夹具不得误伤：env: 映射 + 脚本引 $VAR 是推荐写法', () => {
    const good = [
      'jobs:', '  a:', '    steps:', '      - name: 打印 PR 标题',
      '        env:', '          TITLE: ${{ github.event.pull_request.title }}',
      '        run: |', '          echo "$TITLE"', '          echo "done ${{ env.TITLE }}"',
    ].join('\n')
    expect(interpolationInsideRunBlocks(good)).toEqual([])
  })

  it('块外注释里的 ${{ github.event.* }} 不算（只有 run 块才进 shell）', () => {
    const commentOnly = [
      'jobs:', '  a:', '    # 例：${{ github.event.pull_request.title }} 只写在注释里',
      '    steps:', '      - run: echo hi',
    ].join('\n')
    expect(interpolationInsideRunBlocks(commentOnly)).toEqual([])
  })

  it('真实仓 4 条 workflow 全部干净', () => {
    for (const [file, text] of allWorkflows) {
      expect(interpolationInsideRunBlocks(text), `${file} 有 run 块插值不可信上下文`).toEqual([])
    }
    // 反向钉：ci.yml/release-parity 确实在用 github.event.*，只是用法正确；
    // 若哪天不再使用，上面的断言就退化成空转真 ⇒ 这里显式要求分母非空。
    expect(/github\.event/.test(ci), 'ci.yml 已不再使用 github.event.*，请同步修订本判据的分母').toBe(true)
    const parity = readWorkflow('release-parity.yml')
    expect(/github\.event\.workflow_run/.test(parity)).toBe(true)
    expect(/env:\s*\r?\n\s+GITHUB_HEAD_SHA:/.test(parity), 'release-parity 的 head_sha 必须留在 env: 映射里').toBe(true)
  })
})

/**
 * workflow 排版骨架自查（第十轮：我自己把新 job 插到 `jobs:` 之外造成的）。
 * 症状最难发现也最致命：GitHub 直接一个 job 都不排（0 job、workflow conclusion=failure），
 * 而 `gh pr checks` 上看不到任何 step 日志，只能从 run 的 jobs 数组为空反推。
 * 两条最小不变量就够挡住这一类：① 顶层键必须是 Actions 合法字段；② 任何 `runs-on:`
 * 必须出现在顶层 `jobs:` 之后（否则那个 job 不在 jobs 里）。
 */
const TOP_LEVEL_KEYS = new Set(['name', 'on', 'permissions', 'concurrency', 'env', 'defaults', 'jobs', 'run-name', 'timeout-minutes'])

function workflowLayoutProblems(text: string): string[] {
  const lines = text.split('\n')
  const problems: string[] = []
  let jobsAt = -1
  lines.forEach((l, i) => { if (l === 'jobs:') jobsAt = i })
  lines.forEach((l, i) => {
    const top = /^([A-Za-z][\w-]*):\s*$/.exec(l)
    if (top && !TOP_LEVEL_KEYS.has(top[1])) problems.push(`第 ${i + 1} 行：顶层键 ${top[1]}: 不是 Actions 合法字段`)
    if (/^\s+runs-on:/.test(l) && (jobsAt < 0 || i < jobsAt)) {
      problems.push(`第 ${i + 1} 行：runs-on 出现在 jobs: 之前 ⇒ 该 job 根本不会被排出来`)
    }
  })
  return problems
}

describe('workflow 排版骨架（job 必须在 jobs: 里，顶层键必须合法）', () => {
  it('反例夹具必须被抓到：把 job 块写在 jobs: 之前', () => {
    const bad = [
      'name: X', 'permissions:', '  contents: read', 'jobz:', '  extra:',
      '    runs-on: ubuntu-latest', 'jobs:', '  real:', '    runs-on: ubuntu-latest',
    ].join('\n')
    const hits = workflowLayoutProblems(bad)
    expect(hits.some((h) => h.includes('runs-on 出现在 jobs: 之前'))).toBe(true)
    expect(hits.some((h) => h.includes('顶层键 jobz:'))).toBe(true)
  })
  it('正例夹具不得误伤', () => {
    const good = ['name: X', 'on: push', 'permissions:', '  contents: read', 'jobs:',
      '  a:', '    runs-on: ubuntu-latest'].join('\n')
    expect(workflowLayoutProblems(good)).toEqual([])
  })
  it('本仓 4 条 workflow 全部合格（含 dispatch.yml，它正是这次的案发现场）', () => {
    for (const [file, text] of allWorkflows) {
      expect(workflowLayoutProblems(text), `${file} 排版不合法`).toEqual([])
    }
    // 反向钉：分母必须真的含 dispatch.yml，否则哪天它不被读也"全绿"
    expect(allWorkflows.map(([f]) => f)).toContain('dispatch.yml')
  })
})

/**
 * advisory job 的接线契约（第十轮：advisory 首跑在 CI 里输出 SKIPPED "取不到 PR 列表"）。
 * 这类缺陷最阴的地方是**它不判红** —— 脚本按设计永远 exit 0，所以功能没上线也全绿。
 * 唯一防线就是把"这个 job 到底有没有 token / 有没有 pull-requests 读权"钉成断言。
 */
function advisoryJobProblems(workflowText: string): string[] {
  const lines = workflowText.replace(/\r\n/g, '\n').split('\n')
  const start = lines.findIndex((l) => /^  pr-advisory:$/.test(l))
  if (start < 0) return ['dispatch.yml 里已没有 pr-advisory job（advisory 判据随之失效，须显式撤销本断言）']
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    if (/^  [a-zA-Z0-9_-]+:$/.test(lines[i])) { end = i; break }
  }
  const body = lines.slice(start, end).join('\n')
  const problems: string[] = []
  if (!/GH_TOKEN:/.test(body)) problems.push('pr-advisory 的 step 没拿 GH_TOKEN ⇒ runner 上 gh 未鉴权，只会永久 SKIPPED')
  if (!/pull-requests:\s*read/.test(body)) problems.push('pr-advisory 的 permissions 缺 pull-requests: read ⇒ GET /pulls 取不到')
  if (!/report:pr-tests/.test(body)) problems.push('pr-advisory 不再调用 report:pr-tests（脚本已成孤儿）')
  return problems
}

/**
 * 备份链顺序不变量（第十一轮 R11-H1）：恢复演练必须排在**上传之前**。
 * 顺序错了不会红，只会静默失去意义——上传一份没验过的 dump 与不验等价。
 */
function backupOrderProblems(text: string): string[] {
  const t = text.replace(/\r\n/g, '\n')
  const at = (needle: string) => t.indexOf(needle)
  const exportAt = at('- name: Export remote D1')
  const drillAt = at('npm run verify:restore')
  const uploadAt = at('- name: Upload backup artifact')
  const problems: string[] = []
  if (exportAt < 0) problems.push('备份链里没有「Export remote D1」步骤（导出方式变了须同步修订本判据）')
  if (uploadAt < 0) problems.push('备份链里没有「Upload backup artifact」步骤')
  if (drillAt < 0) return problems.concat(['备份链缺恢复演练步骤（npm run verify:restore）⇒ dump 从未被验证可恢复'])
  if (exportAt >= 0 && drillAt < exportAt) problems.push('恢复演练排在导出之前 ⇒ 验的是上一轮的旧文件，等于没验')
  if (uploadAt >= 0 && drillAt > uploadAt) problems.push('恢复演练排在上传之后 ⇒ 判据不阻断，坏 dump 已被当备份存下')
  // 第三十七轮加密出路加入后的**新三件**：顺序、双向互斥、可用性自证。
  const encAt = at('backup-crypto.mjs --encrypt')
  const verAt = at('backup-crypto.mjs --verify')
  const encUploadAt = at('name: d1-backup-enc-')
  if (encAt >= 0) {
    if (verAt < 0) problems.push('有加密步骤却没有 --verify 往返自证 ⇒ 口令配错也能产出"看起来存在"的备份产物')
    if (drillAt > encAt) problems.push('加密排在恢复演练之前 ⇒ 演练验的是密文而非 dump，等于没演')
    if (encUploadAt < 0) problems.push('有加密步骤却没有加密产物的上传步骤（产物被加密后没人上传 = 备份仍不存在）')
    if (encUploadAt >= 0 && encAt > encUploadAt) problems.push('加密步骤排在上传之后 ⇒ 上传的是明文')
  }
  if (encUploadAt >= 0) {
    // 两条上传必须互斥：非私有仓只走 -enc，私有仓只走明文。任一缺 if 条件 = 明文可能顺路带上公开仓
    const plainUpload = /- name: Upload backup artifact \(plaintext[\s\S]*?(?=\n      - (?:name|uses):|\n     $)/.exec(t)?.[0] || ''
    const encUpload = /- name: Upload backup artifact \(encrypted[\s\S]*?(?=\n      - (?:name|uses):|\n     $)/.exec(t)?.[0] || ''
    if (!/if:.*mode == 'plaintext'/.test(plainUpload)) problems.push('明文上传步骤缺 mode==plaintext 条件 ⇒ 非私有仓也可能落明文产物')
    if (!/if:.*mode == 'encrypted'/.test(encUpload)) problems.push('加密上传步骤缺 mode==encrypted 条件')
    if (!/path:\s*d1-backup\.sql\.smbk/.test(encUpload)) problems.push('加密上传步骤的 path 不是密文容器（上传了明文？）')
  }
  // 第六十八轮：反查巡检链的那一步**不得排在导出之前**。它原来排在前头，而当时判据要求对侧是绿的
  // ⇒ 探活要绿得先有备份产物、备份要产出得先探活绿，两条 cron 互为前提成环。
  // 一手实况 run 37241500391：本步 failure、`Export remote D1` skipped ⇒ 配了 token 也备份不了。
  const crossAt = at('- name: Cross-check the daily probe')
  if (crossAt >= 0 && exportAt >= 0 && crossAt < exportAt) {
    problems.push('反查步排在 Export remote D1 之前 ⇒ 对侧 cron 一红就否决备份产出，两条 cron 互为前提成环')
  }
  if (crossAt >= 0 && !/if:[^\n]*always\(\)/.test(stepBlockOf(t, /- name: Cross-check the daily probe/))) {
    problems.push('反查步没有 if: always() ⇒ 它仍会被前面的红静音成 skipped，停摆读数再一次不落地')
  }
  // 死配置也要有尺：presence 的龄期自第六十八轮起由**周期推导**，再把 LIVENESS_MAX_AGE_DAYS
  // 当配置键传进去就是一条永远不会被读的键——留着它，下一个人会以为它还在管事。
  const crossBlock = crossAt >= 0 ? stepBlockOf(t, /- name: Cross-check the daily probe/) : ''
  if (/^[ \t]*LIVENESS_MAX_AGE_DAYS:[ \t]/m.test(crossBlock)) {
    problems.push('反查步把 LIVENESS_MAX_AGE_DAYS 当配置键传入 ⇒ presence 的龄期已由周期推导，这是一处不会被读的死配置')
  }
  return problems
}

describe('备份链顺序：导出 → 恢复演练 → 上传（顺序错=白装）', () => {
  it('本仓 d1-backup.yml 现状必须合格', () => {
    expect(backupOrderProblems(readWorkflow('d1-backup.yml'))).toEqual([])
  })
  it('反例：演练放上传后面 / 整个删掉，都必须红', () => {
    const raw = readWorkflow('d1-backup.yml')
    const late = raw.replace(/\r\n/g, '\n')
    const drill = /      - name: Restore drill[\s\S]*?run: npm run verify:restore\n\n/.exec(late)?.[0]
    expect(drill, '夹具依赖：演练步骤的文本形状已变，请同步修订').toBeTruthy()
    const moved = late.replace(drill as string, '')
      + drill.replace('npm run verify:restore', 'npm run verify:restore')
    expect(backupOrderProblems(moved).join()).toContain('上传之后')
    expect(backupOrderProblems(late.replace(drill as string, '')).join()).toContain('缺恢复演练步骤')
  })
  it('反例三条（第三十七轮加密出路）：删往返自证 / 加密排到上传后 / 明文上传摘掉 if —— 每条都必须红', () => {
    const raw = readWorkflow('d1-backup.yml').replace(/\r\n/g, '\n')
    expect(backupOrderProblems(raw), '真面必须先合格，否则下面三条红的不是我要测的东西').toEqual([])
    // ① 摘掉 --verify 那一行（连带它的注释）⇒ 必须点名"没有往返自证"
    const noVerify = raw.replace(/^\s*# 自证 2[\s\S]*?backup-crypto\.mjs --verify[^\n]*\n/m, '')
    expect(noVerify, '变异体没造出来（文本形状变了）').not.toBe(raw)
    expect(backupOrderProblems(noVerify).join()).toContain('--verify 往返自证')
    // ② 把加密步骤整块挪到上传之后 ⇒ 必须点名"上传的是明文"
    const encBlock = /      - name: Encrypt dump before it leaves the runner[\s\S]*?(?=\n      - name: Upload backup artifact \(plaintext)/.exec(raw)
    expect(encBlock, '夹具依赖：加密步骤的文本形状已变').toBeTruthy()
    const movedLate = raw.replace(encBlock?.[0] || '', '')
      .replace(/(\n      - name: Post-check)/, `${encBlock?.[0] || ''}$1`)
    expect(movedLate).not.toBe(raw)
    expect(backupOrderProblems(movedLate).join()).toContain('上传的是明文')
    // ③ 明文上传的 if 摘成无条件 ⇒ 必须点名"非私有仓也可能落明文"
    const loose = raw.replace(/if: steps\.tok\.outputs\.found == 'true' && steps\.disp\.outputs\.mode == 'plaintext'/, "if: steps.tok.outputs.found == 'true'")
    expect(loose, '变异体没造出来').not.toBe(raw)
    expect(backupOrderProblems(loose).join()).toContain('mode==plaintext')
  })
  it('第六十八轮反例：把反查步挪回导出之前 / 摘掉它的 if: always() —— 两条都必须点名', () => {
    const raw = readWorkflow('d1-backup.yml').replace(/\r\n/g, '\n')
    expect(backupOrderProblems(raw), '真面必须先合格，否则下面红的不是我要测的东西').toEqual([])
    const cross = /      - name: Cross-check the daily probe[\s\S]*?run: npm run check:backup-liveness\n\n/.exec(raw)
    expect(cross, '夹具依赖：反查步的文本形状已变，请同步修订').toBeTruthy()
    // ① 挪回「导出」之前 = 恢复成环（对侧一红就否决备份产出）
    const backEarly = raw.replace(cross?.[0] || '', '')
      .replace(/\n      - name: Fail loudly/, `\n${cross?.[0] || ''}      - name: Fail loudly`)
    expect(backEarly, '变异体没造出来').not.toBe(raw)
    expect(backupOrderProblems(backEarly).join()).toContain('互为前提成环')
    // ② 位置对但摘掉 always() = 它自己仍会被前面的红静音成 skipped
    const noAlways = raw.replace('        if: always()\n        env:\n          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}\n          GITHUB_REPOSITORY: ${{ github.repository }}\n          LIVENESS_WORKFLOW_ID: uptime.yml', '        env:\n          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}\n          GITHUB_REPOSITORY: ${{ github.repository }}\n          LIVENESS_WORKFLOW_ID: uptime.yml')
    expect(noAlways, '变异体没造出来（反查步的 if 行形状变了）').not.toBe(raw)
    expect(backupOrderProblems(noAlways).join()).toContain('没有 if: always()')
    // ③ 死配置回归：把 LIVENESS_MAX_AGE_DAYS 当配置键插回反查步 ⇒ 必须点名。
    // （现状那半边不用测：本用例开头已断言真面 backupOrderProblems(raw) === []。）
    const deadCfg = raw.replace('          LIVENESS_MODE: presence\n', '          LIVENESS_MODE: presence\n          LIVENESS_MAX_AGE_DAYS: \'3\'\n')
    expect(deadCfg, '变异体没造出来（反查步 env 形状变了）').not.toBe(raw)
    expect(backupOrderProblems(deadCfg).join()).toContain('不会被读的死配置')
  })
})

/**
 * 自动化链"是否真的在干活"的接线契约（第十二轮 R12-H1/H3）。
 * 上一轮学到：不阻断的判据必须另配一条"它跑没跑"的断言；这一轮再加两条：
 * ① 读 run 历史的 step 必须有 GH_TOKEN 且 job 有 actions: read（否则 403 → 永久 BLOCKED）；
 * ② 备份链不允许"沉默跳过还报绿"——必须存在一个显式响亮失败的 step。
 */
/** 取某个 step 的文本块：从它自己的 `- name:`/`- uses:` 行到下一个 step 行之前。 */
function stepBlockOf(text: string, runPattern: RegExp): string {
  const lines = text.split('\n')
  const at = lines.findIndex((l) => runPattern.test(l))
  if (at < 0) return ''
  const isStepHead = (l: string) => /^[ \t]*-[ \t]+(name|uses):/.test(l)
  let s = at
  while (s > 0 && !isStepHead(lines[s])) s -= 1
  let e = at + 1
  while (e < lines.length && !isStepHead(lines[e])) e += 1
  return lines.slice(s, e).join('\n')
}

function automationWiringProblems(texts: Record<string, string>): string[] {
  const problems: string[] = []
  const up = (texts['uptime.yml'] || '').replace(/\r\n/g, '\n')
  // 一律用"行首锚定的键形态"匹配：本文件里的**注释**也写着 actions: read / GH_TOKEN，
  // 用裸子串匹配会让注释冒充配置、把抽掉真键的反例测成"无问题"（本轮实测踩过）。
  const hasKey = (t: string, key: string) => new RegExp(`^[ \\t]*${key}:`, 'm').test(t)
  if (!/check:backup-liveness/.test(up)) problems.push('uptime.yml 不再调用备份链存活判据 ⇒ 恒绿空转无人守')
  else {
    if (!hasKey(up, 'GH_TOKEN')) problems.push('uptime.yml 调 gh 却没给 GH_TOKEN ⇒ runner 上永久 BLOCKED（第十一轮 pr-advisory 同因）')
    if (!/^[ \t]*actions:[ \t]*read[ \t]*$/m.test(up)) problems.push('uptime.yml 缺 actions: read ⇒ 读不到 workflow runs（只有 contents: read 时 403）')
  }
  const bk = (texts['d1-backup.yml'] || '').replace(/\r\n/g, '\n')
  if (!/- name: Fail loudly/.test(bk) || !/[ \t]SKIP_OK: \$\{\{ vars\.BACKUP_SKIP_OK \}\}/.test(bk)) {
    problems.push('d1-backup.yml 缺"响亮失败"step ⇒ 未配 token 时会回到"全 skipped 却 success"的零备份绿')
  }
  if (!/- name: Cross-check the daily probe/.test(bk)) problems.push('d1-backup.yml 不再反查巡检链 ⇒ cron 被自动禁用时无人会红')
  if (!/LIVENESS_MODE: presence/.test(bk)) problems.push('d1-backup.yml 的互指步缺 presence 模式 ⇒ 会拿备份标准判巡检链，必然假红')
  // 按 step 定标，不按整文件：第三十四轮 uptime.yml 多出**另一个** advisory step（分支保护普查），
  // 旧写法「全文件有 continue-on-error 且有 report:catalog ⇒ 红」会把无关步骤算到 catalog 头上；
  // 而它的反向缺陷更糟——`true[ \t]*$` 让行尾一句注释就把这条判据看瞎（挂回 advisory 只要加个 # 就免检）。
  const catalogStep = stepBlockOf(up, /run: npm run report:catalog/)
  if (!catalogStep) problems.push('uptime.yml 里没有 catalog 步骤 ⇒ report:catalog 从日巡检消失了')
  else if (/^[ \t]*continue-on-error:[ \t]*true\b/m.test(catalogStep)) {
    problems.push('uptime.yml 的 catalog 步骤又挂回 continue-on-error ⇒ 硬不变量违反会被吞（本轮已按两次一致样本接成阻断）')
  }
  problems.push(...independenceProblems(up))
  return problems
}

/**
 * 第六十八轮：日巡检里每条**独立判据**都必须 `if: always()`，否则判据之间互为闸门。
 * 一手实况：run 37272967991 中 `Backup chain liveness` 判红，紧随的 `check:cron-health`
 * 步 conclusion=**skipped** —— 全仓唯一能发现「某条 cron 到点没跑」的尺，因此连续多夜一步未执行。
 * skipped 不是"没问题"，是"没判"；把它读成前者就是另一种绿色的沉默。
 * 注意本判据只要求"跑到"（always()），不要求"放行"：加 always() 只会把 skipped 变 ran，
 * 永远不会把 failure 变 passed —— 所以这条规则的方向是**加判**，不是削闸。
 */
const INDEPENDENT_LEGS: Array<{ re: RegExp; label: string }> = [
  { re: /run: node scripts\/uptime-check\.mjs/, label: '生产端点探活' },
  { re: /run: npm run report:catalog/, label: 'catalog 事实核对' },
  { re: /run: npm run check:backup-liveness/, label: '备份链存活' },
  { re: /run: npm run check:cron-health/, label: '全仓 cron 普查（唯一能发现"到点没跑"的尺）' },
]

function independenceProblems(up: string): string[] {
  const out: string[] = []
  for (const leg of INDEPENDENT_LEGS) {
    const block = stepBlockOf(up, leg.re)
    if (!block) { out.push(`uptime.yml 里没有「${leg.label}」步骤 ⇒ 该尺从日巡检消失了`); continue }
    if (!/^[ \t]*if:[ \t]*always\(\)[ \t]*(?:#[^\n]*)?[ \t]*$/m.test(block)) {
      out.push(`uptime.yml 的「${leg.label}」步骤缺 if: always() ⇒ 前一条判据一红它就被静音成 skipped（没判 ≠ 判过）`)
    }
  }
  return out
}

describe('自动化链接线契约（活着 ≠ 绿色）', () => {
  it('本仓三条链的接线必须齐备', () => {
    const texts: Record<string, string> = Object.fromEntries(allWorkflows)
    expect(automationWiringProblems(texts)).toEqual([])
  })
  it('反例：抽掉 GH_TOKEN / 抽掉 actions: read / 恢复静默跳过 / 挂回 continue-on-error，都要点名', () => {
    // 变异前先归一行尾：本仓工作树是 CRLF，`... read\n` 这类正则在 CRLF 上匹配不到，
    // 会让"抽掉"变成空操作 ⇒ 反例假过（第九轮同族坑，这次抽的是我自己的夹具）。
    const norm = (t: string) => t.replace(/\r\n/g, '\n')
    const base: Record<string, string> = Object.fromEntries(allWorkflows.map(([f, t]) => [f, norm(t)]))
    // 删除一律 **/g 全局**，并且先证明"抽干净了"：第三十四轮 uptime.yml 有了第二个 GH_TOKEN 步
    // （分支保护普查），非全局 replace 只删第一处 ⇒ 判据看不见剩下的那个，反例静默失效。
    const countMatches = (t: string, re: RegExp) => (t.match(new RegExp(re.source, 'gm')) || []).length
    const dropAll = (t: string, re: RegExp, label: string) => {
      expect(countMatches(t, re), `${label}：变异前一个都没匹配到 ⇒ 这条"抽掉"是空操作`).toBeGreaterThan(0)
      const out = t.replace(new RegExp(re.source, 'gm'), '')
      expect(countMatches(out, re), `${label}：抽完还剩，判据当然不红——是变异体没造出目标状态`).toBe(0)
      return out
    }
    const noToken = { ...base, 'uptime.yml': dropAll(base['uptime.yml'], /^ +GH_TOKEN:[^\n]*\n/, 'GH_TOKEN') }
    expect(automationWiringProblems(noToken).join()).toContain('GH_TOKEN')
    const noPerm = { ...base, 'uptime.yml': dropAll(base['uptime.yml'], /^ +actions: read\n/, 'actions: read') }
    expect(automationWiringProblems(noPerm).join()).toContain('actions: read')
    const silent = { ...base, 'd1-backup.yml': base['d1-backup.yml'].replace('Fail loudly', 'Do it quietly') }
    expect(automationWiringProblems(silent).join()).toContain('响亮失败')
    const reAdvisory = { ...base, 'uptime.yml': base['uptime.yml'].replace('run: npm run report:catalog', 'continue-on-error: true\n        run: npm run report:catalog') }
    expect(automationWiringProblems(reAdvisory).join()).toContain('continue-on-error')
    // 同一件事换个写法（行尾带注释）不得免检——旧判据 `$` 锚点正是漏在这一层
    const commented = { ...base, 'uptime.yml': base['uptime.yml'].replace('run: npm run report:catalog', 'continue-on-error: true   # 看起来很合理\n        run: npm run report:catalog') }
    expect(automationWiringProblems(commented).join()).toContain('continue-on-error')
    // 反向：advisory 挂在**别的** step 上（本轮的分支保护普查就是）不得算到 catalog 头上
    expect(automationWiringProblems(base).join()).not.toContain('catalog 步骤又挂回')
    // 第六十八轮：把四条独立判据的 `if: always()` 全抽掉 ⇒ 必须逐条点名，且先证抽干净了
    const noAlways = { ...base, 'uptime.yml': dropAll(base['uptime.yml'], /^ +if: always\(\)\n/, 'if: always()') }
    const indep = automationWiringProblems(noAlways).join()
    for (const leg of INDEPENDENT_LEGS) expect(indep, `抽掉 always() 后没点名「${leg.label}」`).toContain(leg.label)
    // 变异定位按 step 块取行，不靠"整段文本里第一次出现"，也不手抄相邻两行：
    // uptime.yml 有 4 个 always()，而 cron-health 那步的 `if:` 与 `run:` 之间夹着 env: 块，
    // 照相邻两行写 replace 会**一个字都替换不到** ⇒ 这条腿退化成空操作假过（本仓同族坑第四次）。
    const mutateLegIfLine = (t: string, runNeedle: string, to: (line: string) => string) => {
      const lines = t.split('\n')
      const runAt = lines.findIndex((l) => l.includes(runNeedle))
      expect(runAt, `夹具依赖：找不到 ${runNeedle}`).toBeGreaterThan(-1)
      let i = runAt
      while (i > 0 && !/^[ \t]*if:[ \t]*always/.test(lines[i])) i -= 1
      expect(i, `夹具依赖：${runNeedle} 所在 step 块里没有 if: always 行`).toBeGreaterThan(0)
      const before = lines[i]
      lines[i] = to(before)
      expect(lines[i], '变异体没造出来（该行未被改动）').not.toBe(before)
      return lines.join('\n')
    }
    // 两个方向都要测。只测拒绝侧的判据会把合法写法永久判红，逼人改用绕法（门禁形状必须容纳真值）：
    // ① 诚实值不得误伤 —— 行尾带注释的 `if: always()` 在 Actions 里同样是 always。
    const annotated = { ...base, 'uptime.yml': mutateLegIfLine(base['uptime.yml'], 'run: npm run check:cron-health', (l) => `${l}   # 判据之间不得互为闸门`) }
    expect(automationWiringProblems(annotated).join()).not.toContain('cron 普查')
    // ② 长得像但不成立 —— 摘掉括号（`if: always` 在 Actions 里不是 always）必须点名。
    const bare = { ...base, 'uptime.yml': mutateLegIfLine(base['uptime.yml'], 'run: npm run check:cron-health', (l) => l.replace('always()', 'always')) }
    expect(automationWiringProblems(bare).join()).toContain('cron 普查')
  })
})

describe('advisory job 接线契约（没接线的判据等于没有判据）', () => {
  const dispatch = readWorkflow('dispatch.yml')

  it('本仓现状必须三项齐备', () => {
    expect(advisoryJobProblems(dispatch)).toEqual([])
  })
  it('反例：抽掉 GH_TOKEN / 抽掉 pull-requests 读权 / 换成别的命令，都要点名', () => {
    const noToken = dispatch.replace(/env:\s*\n\s*GH_TOKEN:[^\n]*\n/, '')
    expect(advisoryJobProblems(noToken).join()).toContain('GH_TOKEN')
    const noPerm = dispatch.replace(/pull-requests:\s*read/, 'contents: read')
    expect(advisoryJobProblems(noPerm).join()).toContain('pull-requests')
    const wrongCmd = dispatch.replace('npm run report:pr-tests', 'npm run lint')
    expect(advisoryJobProblems(wrongCmd).join()).toContain('report:pr-tests')
    expect(advisoryJobProblems('jobs:\n  other:\n    runs-on: x\n').join()).toContain('已没有 pr-advisory')
  })
})

/**
 * 第七十二轮 G-72-1：**每一段 CI 都必须有墙上时钟上界，且浏览器下载不得三路并发。**
 *
 * 为什么值得占一个 describe（本仓判据预算有限，每条都要有"不立会怎样"的一手事实）：
 *   远端 run 37677572509 的 e2e 与 e2e-cloud-stub 都卡死在 `Install Chromium`：
 *   6h00m25s / 6h00m13s，被 GitHub 的 6 小时作业硬上限判 `cancelled`
 *   ⇒ deploy 因 needs 被掐掉 skipped ⇒ CI 终态 cancelled ⇒ release-parity（只在 success 时跑）也 skipped。
 *   同一分钟起跑的 visual 的同一步 13m45s 就成功了 ⇒ 三路并发拉同一 CDN 是必要条件之一。
 *   而当时 `ci.yml` 里 `timeout-minutes` 出现次数为 **0** —— 没有任何一处判过"这一步挂多久算异常"。
 *
 * 三条不变量的来源：
 *   ① 有界：`timeout-minutes` 覆盖全部 job。取值按各 job 实测时长 × 余量，不是拍脑袋
 *      （gates 124/141/144s、e2e 57/97/107s、e2e-cloud-stub 84/124/169s、visual 54/59/73s、deploy 24/29/33s；
 *        冷缓存那次仅 Chromium 单步就 825s）。
 *   ② 排队：三个 Playwright job 共用一个 job 级 concurrency 组且 `cancel-in-progress: false`
 *      （true 会让后两个被前一个的完成事件取消掉，队列塌成只跑一个）。
 *   ③ 单一逻辑：仓内只有一份浏览器安装逻辑，且它带重试/单次超时/产物自证；
 *      裸 `npx playwright install` 回来 = 6 小时挂死请回来。
 */
const BROWSER_SCRIPT = 'scripts/ci-install-browser.sh'

/** 某个 job 块（从 `\n  <name>:\n` 到下一个同级 job 或文件尾）。 */
function jobBlock(text: string, name: string): string {
  const m = new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [a-zA-Z0-9_-]+:\\n|$)`).exec(text)
  return m?.[1] ?? ''
}

/** 把某个 job 块整体换掉（夹具要"抽掉 job 内的某一行"时用，比按行号改稳）。 */
function replaceJobBlock(text: string, name: string, next: string): string {
  const re = new RegExp(`\\n  ${name}:\\n[\\s\\S]*?(?=\\n  [a-zA-Z0-9_-]+:\\n|$)`)
  if (!re.test(text)) throw new Error(`夹具依赖：ci.yml 里找不到 job ${name}`)
  return text.replace(re, `\n  ${name}:\n${next}`)
}

/** 取 job 块里的 timeout-minutes 值（没写返回 null）。 */
function jobTimeout(text: string, name: string): number | null {
  const m = /^[ \t]*timeout-minutes:[ \t]*(\d+)[ \t]*$/m.exec(jobBlock(text, name))
  return m ? Number(m[1]) : null
}

/**
 * 时间上界（第七十三轮拆通用）。
 * 第七十二轮立的这条尺当时**只对 ci.yml 调了一次**（旧 :829），而它自己的 G-72-1 证据点名的是
 * "ci.yml / ci-deep.yml / d1-backup.yml / uptime.yml 四个 workflow 的 timeout-minutes 出现次数均为 0"
 * ⇒ 修的时候只修了被点名的四个里的一个，另外三个没人再量，因为**尺的分母和被修面不同轮扩过**。
 * 本轮把它拆成通用函数并遍历 allWorkflows：新增 workflow 文件自动进分母，不需要再改判据。
 * （这一拆当场又逮到第五个：`dispatch.yml` 的两个 job 只有一个有界 —— 那是旧尺从来没看过的另一半。）
 */
function timeoutProblems(file: string, text: string): string[] {
  const problems: string[] = []
  const jobs = jobNames(text)
  if (!jobs.length) return [`${file} 里取不到 job 名单（分母为 0 ⇒ 本判据会退化成空转真）`]
  for (const j of jobs) {
    const t = jobTimeout(text, j)
    if (t === null) {
      problems.push(`${file} 的 job ${j} 没声明 timeout-minutes ⇒ 一次第三方 CDN 抖动就能让它跑到 6 小时硬上限被判 cancelled（run 37677572509 一手）`)
    } else if (t < 5 || t > 60) {
      problems.push(`${file} 的 job ${j} 的 timeout-minutes=${t} 不在 [5, 60] ⇒ 要么必然误杀，要么等于没设`)
    }
  }
  return problems
}

const PLAYWRIGHT_JOBS = ['e2e', 'e2e-cloud-stub', 'visual']

/** 浏览器下载的单一发生地（只对**含 Playwright job 的那个 workflow** 生效；其余文件没有这类 job ⇒ 不适用 ≠ 合格）。 */
function browserQueueProblems(text: string): string[] {
  const problems: string[] = []
  // ② 第七十三轮 I-73-1：浏览器只能"装一次"，且先后顺序必须用 needs 表达，
  //    **不得**再用 job 级 concurrency 组把同一 run 内的兄弟 job 串起来。
  //    这条取代第 72 轮的"三 job 共组"断言。一手证据（为什么原设计是错的）：
  //    run 37747723889 的 e2e-cloud-stub 起跑 08:07:08Z、08:07:09Z 止、steps=0、cancelled，
  //    check-run 113213111629 的 annotation 原文
  //    「Canceling since a higher priority waiting request for ci-browser-install-refs/heads/main exists」
  //    ⇒ job 级 concurrency 的语义是"新请求挤掉旧等待请求"，不是"排队"；同 run 内三 job 争同组
  //    就是把其中一个当场判 cancelled，代价经 needs 传导到 deploy。原判据只验"三组名一致 +
  //    cancel-in-progress 是 false"这种**内部自洽**，从没问过"这个组到底会不会取消兄弟"，
  //    于是一个错误的决策被测试锁成了不变量（本轮 §6 的方法论收获）。
  //    断言按**结构**取（`concurrency:` 是否出现在 job 体内），不按裸子串扫 `ci-browser-install`：
  //    该字面量还会在本 job 的注释里作为证据出现，裸子串扫描会把证据当成配置。
  const WARMER = 'browser-install'
  if (!jobNames(text).includes(WARMER)) {
    problems.push(`没有 ${WARMER} job ⇒ 冷下载没有唯一发生地，三个 Playwright job 会各自去拉同一个 CDN（run 37677572509 一手：两路各挂 6h）`)
  }
  for (const j of PLAYWRIGHT_JOBS) {
    const block = jobBlock(text, j)
    if (/^[ \t]*concurrency:/m.test(block)) {
      problems.push(`Playwright job ${j} 带 job 级 concurrency ⇒ 同 run 内争同一个组会被"higher priority waiting request"当场判 cancelled（run 37747723889 一手：本 job 0 步 1s 即挂，deploy 因 needs 被 skipped）`)
    }
    const needsRaw = /^[ \t]*needs:[ \t]*\[([^\]]*)\]/m.exec(block)?.[1] ?? ''
    const needs = needsRaw.split(',').map((s) => s.trim()).filter(Boolean)
    if (!needs.includes(WARMER)) {
      problems.push(`Playwright job ${j} 的 needs 里没有 ${WARMER} ⇒ 它会在缓存预热完成前起跑，冷下载落回它自己头上（并发又回来了）`)
    }
  }
  return problems
}

/** 一个 workflow 的完整有界性检查：时间上界对所有文件生效；浏览器单一发生地只对含 Playwright job 的文件生效。 */
function boundednessProblems(text: string, file = 'ci.yml'): string[] {
  const out = timeoutProblems(file, text)
  if (PLAYWRIGHT_JOBS.some((j) => jobNames(text).includes(j))) out.push(...browserQueueProblems(text))
  return out
}

describe('CI 的时间上界与浏览器下载单一逻辑（G-72-1）', () => {
  it('本仓 ci.yml 现状必须合格', () => {
    expect(boundednessProblems(ci)).toEqual([])
  })

  it('第七十三轮：上界判据遍历**全部** workflow 文件（旧版只对 ci.yml 调一次，另外三个文件从没被量过）', () => {
    const offenders: string[] = []
    for (const [file, text] of allWorkflows) offenders.push(...boundednessProblems(text, file))
    expect(offenders, offenders.join('\n')).toEqual([])
    // 分母必须真的等于盘上的文件数：0 个文件时上面那句也会"全绿"，那是空转真不是合格。
    expect(allWorkflows.length).toBeGreaterThanOrEqual(6)
  })

  it('反例：抽掉任一 job 的 timeout-minutes ⇒ 逐条点名', () => {
    // 按 job 块整体改，不按行号/相邻行 replace：ci.yml 里 5 个 timeout-minutes 行形状一致，
    // 靠"整段文本里第一次出现"去删，删掉的必然是 gates 那一条，另外四个会静默留着
    // （本仓同族坑第四次：变异定位必须锚在被测对象上）。
    for (const j of ['gates', 'browser-install', 'e2e', 'e2e-cloud-stub', 'visual', 'deploy']) {
      const block = jobBlock(ci, j)
      expect(block, `夹具依赖：ci.yml 里找不到 job ${j}`).not.toBe('')
      const stripped = block.replace(/^[ \t]*timeout-minutes:[ \t]*\d+[ \t]*\n/m, '')
      expect(stripped, `夹具依赖：${j} 的 timeout-minutes 行形状已变`).not.toBe(block)
      expect(jobTimeout(ci, j), `夹具依赖：${j} 的 timeout-minutes 实得 ${jobTimeout(ci, j)}`).not.toBeNull()
      const mutated = replaceJobBlock(ci, j, stripped)
      expect(boundednessProblems(mutated).join(), `抽掉 ${j} 的超时后没点名`).toContain(`job ${j} 没声明 timeout-minutes`)
    }
  })

  it('反例：超时取到离谱值（1 分钟 / 120 分钟）必须点名 —— "写了"不等于"有用"', () => {
    const tooSmall = ci.replace(/^([ \t]*)timeout-minutes: 20$/m, '$1timeout-minutes: 1')
    expect(tooSmall).not.toBe(ci)
    expect(boundednessProblems(tooSmall).join()).toContain('不在 [5, 60]')
    const tooBig = ci.replace(/^([ \t]*)timeout-minutes: 20$/m, '$1timeout-minutes: 120')
    expect(tooBig).not.toBe(ci)
    expect(boundednessProblems(tooBig).join()).toContain('不在 [5, 60]')
  })

  it('反例：共组互砍 / needs 缺失 / 预热 job 整个摘掉，三条都要点名（第七十三轮 I-73-1）', () => {
    // 变异同样按 job 块做，不按"全文第一次出现"去改：ci.yml 里 workflow 级也有 `concurrency:`，
    // 拿第一次出现去改必然改中 workflow 级那一条 ⇒ 变异落空、断言假过（本仓同族坑）。
    const addBackGroup = replaceJobBlock(ci, 'e2e',
      `    concurrency:\n      group: ci-browser-install-\${{ github.ref }}\n      cancel-in-progress: false\n` + jobBlock(ci, 'e2e'))
    expect(jobBlock(addBackGroup, 'e2e'), '变异体没造出来').toContain('concurrency:')
    expect(boundednessProblems(addBackGroup).join()).toContain('带 job 级 concurrency')

    const dropNeeds = replaceJobBlock(ci, 'visual',
      jobBlock(ci, 'visual').replace(/^[ \t]*needs:[ \t]*\[browser-install\][ \t]*\n/m, ''))
    expect(jobBlock(dropNeeds, 'visual'), '变异体没造出来').not.toContain('needs: [browser-install]')
    expect(boundednessProblems(dropNeeds).join()).toContain('needs 里没有 browser-install')

    // "整个摘掉"要连引用一起摘（GitHub 会在解析期拒"needs 指向不存在的 job"，
    // 所以真实的手误是两者一起没）—— 摘干净之后，缺预热 job 与三个 job 缺 needs 应**同时**点名。
    const dropWarmer = ci
      .replace(/\n  browser-install:\n[\s\S]*?(?=\n  e2e:\n)/, '\n')
      .replace(/^[ \t]*needs: \[browser-install\][ \t]*\n/gm, '')
    expect(dropWarmer).not.toBe(ci)
    expect(jobNames(dropWarmer)).not.toContain('browser-install')
    expect(boundednessProblems(dropWarmer).join()).toContain('没有 browser-install job')
    // 一条事故不该只报一半：三个 Playwright job 各出一行
    expect(boundednessProblems(dropWarmer).join().match(/needs 里没有 browser-install/g)).toHaveLength(3)
  })

  it('③ 浏览器安装逻辑仓内只有一份：workflow 里不得回到裸 npx，且脚本必须在提交面里', () => {
    const bare: string[] = []
    for (const [file, text] of allWorkflows) {
      const hits = text.split('\n').filter((l) => /npx\s+playwright\s+install/.test(l) && !/^\s*#/.test(l))
      if (hits.length) bare.push(`${file}: ${hits.join(' | ')}`)
    }
    expect(bare, `裸 npx playwright install 回来了 ⇒ 6 小时挂死请回来：${bare.join(' | ')}`).toEqual([])

    const refs = ci.split('\n').filter((l) => l.includes(BROWSER_SCRIPT) && /run:/.test(l))
    // 第七十三轮 I-73-1 后是 4 处：browser-install 真下载一次 + 三个 Playwright job 各调一次
    // （命中缓存时 `npx playwright install` 自身幂等，不再拉 CDN）。
    // 第 96 轮 R9 增至 **5** 处：gates job 也要真 Chromium（生产产物冒烟 smoke-dist.mjs
    // 必须打开真浏览器才能发现 R8 那三个"静态测试全绿但上线即坏"的 bug）。
    // 增加的这一处**同样只调那一份脚本**，没有新写安装逻辑 ——
    // 这条计数判的是"逻辑只有一份脚本"，不是"只调用一次"；增调用点要同步改这里，
    // 但绝不允许回到裸 `npx playwright install`（上面那条 bare 断言继续拦）。
    expect(refs.length, 'ci.yml 里引用安装脚本的 run 行数不对').toBe(5)

    // 脚本必须在**提交面**里解得出：未跟踪文件在 CI 检出里根本不存在（pre-push 的 head-closure 同理）。
    const tracked = execFileSync('git', ['ls-files', '--error-unmatch', BROWSER_SCRIPT], { cwd: join(WF_DIR, '..', '..'), encoding: 'utf8' })
    expect(tracked.trim()).toBe(BROWSER_SCRIPT)
  })

  it('④ 安装脚本自证全过 —— 它的"快红"腿必须当场复跑，不接受"我写完了"', () => {
    // 只在有 bash 的机器上跑；没 bash 不静默跳过（跳过 = 这条判据在本机退化成空转真），
    // 而是显式 skip 并说明原因，让读数的人自己判断。
    const bash = process.platform === 'win32' ? 'C:\\Program Files\\Git\\bin\\bash.exe' : 'bash'
    if (!existsSync(bash) && process.platform === 'win32') {
      console.warn('[ciWorkflow] 本机无 Git Bash ⇒ 安装脚本自证腿未复跑（非阻断，须在有 bash 的机器/CI 上复跑）')
      return
    }
    const r = spawnSync(bash, [join(WF_DIR, '..', '..', BROWSER_SCRIPT), '--selftest'], { encoding: 'utf8' })
    expect(r.status, `安装脚本自证未过 rc=${r.status}\n${r.stdout}\n${r.stderr}`).toBe(0)
    /**
     * 断言"分子 == 分母"，而不是写死某个具体腿数。
     *
     * 原先这里硬编码 `toContain('自证 4/4')`，而 a16d3c7 给脚本加到 6 条腿后
     * 本件当场判红 —— 脚本 6/6 全过、被测对象没问题，是**判据自己过期**。
     * 把 4 改成 6 只是把同一颗雷重新埋一遍（下次加第 7 条腿再红一次）。
     * 现在从脚本的打印里取那对数字，并要求两者相等：
     *   - 加腿 ⇒ 分母自己跟着变，本件不动也不误红；
     *   - 有腿没咬住 ⇒ 分子 < 分母 ⇒ 本件照样红（判据的阻断力没削弱）；
     *   - 脚本哪天不打印这行（改名/删汇总）⇒ 正则取不到 ⇒ 大声判红，
     *     绝不把"没读到"折算成"通过"（本仓「零输入不得记 PASS」同规）。
     */
    const m = /自证\s*(\d+)\/(\d+)/.exec(r.stdout || '')
    expect(m, `自证汇总行取不到 ⇒ 脚本没打印"自证 N/M"，本件失去判据（stdout 末行：${(r.stdout || '').trim().split('\n').pop() || '空'}）`).toBeTruthy()
    expect(Number(m![1]), `安装脚本自证 ${m![1]}/${m![2]} ⇒ 有腿没咬住`).toBe(Number(m![2]))
    expect(Number(m![2]), '自证分母为 0 ⇒ 脚本一条腿都没跑，空集不是通过').toBeGreaterThan(0)
  })

  /**
   * ⑤ 探活脚本的自证必须被当场复跑（2026-10-23）。
   *
   * 为什么值得接：uptime-check.mjs 是打印下单链路唯一的告警来源（日巡检 uptime.yml 跑它），
   * 而它今天刚暴露一个真缺陷 —— 无重试：本机代理瞬时抖动就报「顾客端请求异常：TypeError」，
   * 同一个 URL 用 curl 与裸 fetch 都是 200。误报烧掉的是整条告警链的信用：本仓
   * backupLiveness.test.js 就记着 uptime.yml 曾「每夜都在跑、全是 failure」那种被无视的形态。
   * 修法是「只对取不到重试、不对服务器给出的结论重试」，而这层分寸只有假 fetcher 能判 ——
   * 不接线的话 --selftest 写没写过、咬不咬得住，没人知道（本仓口径：没接线的判据=半成品）。
   */
  it('⑤ 探活脚本自证全过 —— 重试的分寸（只重试取不到，不重试结论）必须当场复跑', () => {
    const r = spawnSync(process.execPath, [join(WF_DIR, '..', '..', 'scripts', 'uptime-check.mjs'), '--selftest'], {
      encoding: 'utf8', timeout: 60_000,
    })
    assertCliRan(r, { label: 'uptime-check --selftest' })
    expect(r.status, `探活自证未过 rc=${r.status}`).toBe(0)
    // 与④同规：判「分子 == 分母」，不写死腿数（写死 = 下次加腿就自过期，本轮已踩过一次）。
    const m = /selftest\s*(\d+)\/(\d+)/.exec(r.stdout || '')
    expect(m, `自证汇总行取不到 ⇒ 脚本没打印 selftest N/M（stdout 末行：${(r.stdout || '').trim().split('\n').pop() || '空'}）`).toBeTruthy()
    expect(Number(m![1]), `探活自证 ${m![1]}/${m![2]} ⇒ 有腿没咬住`).toBe(Number(m![2]))
    expect(Number(m![2]), '自证分母为 0 ⇒ 一条腿都没跑，空集不是通过').toBeGreaterThan(0)
    // 反向腿必须在场：只验「重试发生了」会放过「连 503 也重试」这种把告警拖慢的错法。
    expect(r.stdout, '探活自证缺「对结论不重试」这条反向腿 ⇒ 判据没有牙齿').toContain('只试 1 次')
  })
})
