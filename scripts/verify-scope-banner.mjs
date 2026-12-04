#!/usr/bin/env node
// 本机 verify 的覆盖边界声明（第 96 轮 R25 立）。
//
// 为什么需要它：R19–R23 连续五轮的结论里都写着「npm run verify rc=0」，
// 而 CI 上 visual job 一直红着（20 条 skip-link 断言），没人知道。
// 真因不是判据不强，是**那句「rc=0」的含义被我自己读宽了**：
//
//   实测 package.json: verify 链里 visual=false, e2e=false
//   实测 .github/workflows/ci.yml: 有独立 visual / e2e / e2e-cloud-stub 三个 job
//
// 写进 docs/verify-scope.md 只是被动记录 —— 没人会在读完 rc=0 之后还去翻文档。
// 所以让这条链**自己喊出来**：跑完就打印本次没覆盖什么。
//
// 设计取舍：
//   · 不阻断（exit 0）—— 覆盖差不是缺陷，是事实；阻断会逼人加豁免。
//   · 放链尾 —— 前面的腿若红了，这条不印，免得噪声盖住真红。
//   · 每次从 package.json / ci.yml 现读，不写死 —— 写死的清单会腐化。
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

/** 从 ci.yml 读出所有 job 名 */
export function ciJobNames(yaml) {
  return [...yaml.matchAll(/^  ([a-z][a-z0-9-]*):$/gm)].map((m) => m[1])
}

/** 找出 CI 有、但本机 verify 链里没出现的套件 */
export function uncoveredSuites(verifyChain, jobs) {
  // 这几对是「同一件事的两种叫法」：CI 的 job 名 vs 本地 npm script
  const MAP = [
    { job: 'visual', script: 'test:visual', label: '视觉与 a11y 断言（12–13 分钟）' },
    { job: 'e2e', script: 'test:e2e', label: '顾客端 e2e（约 2 分钟）' },
    { job: 'e2e-cloud-stub', script: 'test:e2e', label: '生产构建真渲染（与 e2e 同命令、不同构建）' },
  ]
  const out = []
  for (const m of MAP) {
    if (!jobs.includes(m.job)) continue
    // 注意：判的是「链里有没有这个 npm script」，不是子串匹配 job 名
    if (verifyChain.includes(m.script)) continue
    out.push(m)
  }
  return out
}

function main() {
  // fail-closed：本脚本的取数面是「package.json 的 verify 链 + ci.yml 的 job 列表」。
  // 两者任一缺失/为空时，判"没覆盖什么"就成了凭空猜 —— 那种情况下必须非 0 退出并说人话，
  // 不能打印一个「未覆盖（无）」让读的人以为覆盖是完整的。
  // （判据见 tests/cliEntrypoints.test.js 的「缺输入面探针」与「零分母探针」两条：
  //   前者要求缺文件时非 0 + 首行是人话；后者要求文件在但内容为空时同样非 0 + 不崩栈。）
  const pkgPath = join(root, 'package.json')
  if (!existsSync(pkgPath)) {
    console.error('[verify-scope] 环境不满足：找不到 package.json，无从得知 verify 链做了什么 ⇒ 拒绝输出「没覆盖什么」（fail-closed）')
    process.exit(2)
  }
  let pkg
  try {
    pkg = JSON.parse(readFileSync(pkgPath, 'utf8'))
  } catch (e) {
    console.error('[verify-scope] 环境不满足：package.json 不是合法 JSON（' + String(e && e.message).slice(0, 80) + '）⇒ fail-closed')
    process.exit(2)
  }
  const chain = String((pkg.scripts && pkg.scripts.verify) || '')
  if (chain.trim() === '') {
    console.error('[verify-scope] 环境不满足：package.json 里没有 scripts.verify（或为空）⇒ 没有这条链就谈不上"它没覆盖什么"（fail-closed）')
    process.exit(2)
  }
  const ciPath = join(root, '.github', 'workflows', 'ci.yml')
  if (!existsSync(ciPath)) {
    console.error('[verify-scope] 环境不满足：找不到 .github/workflows/ci.yml ⇒ 无法判 CI 有哪些套件（fail-closed，不猜）')
    process.exit(2)
  }
  const ciText = readFileSync(ciPath, 'utf8')
  if (ciText.trim() === '') {
    console.error('[verify-scope] 环境不满足：ci.yml 是空文件 ⇒ 解析出的 job 数为 0，输出「未覆盖（无）」会是假绿（fail-closed）')
    process.exit(2)
  }
  const jobs = ciJobNames(ciText)
  if (jobs.length === 0) {
    console.error('[verify-scope] 环境不满足：ci.yml 里一个 job 都没解析出来 ⇒ 分母为 0，不能报「未覆盖（无）」（fail-closed）')
    process.exit(2)
  }
  const miss = uncoveredSuites(chain, jobs)

  console.log('')
  console.log('──────────── 本次 verify 没覆盖什么 ────────────')
  if (!miss.length) {
    console.log('（无：CI 的每条套件都在本机链里）')
  } else {
    for (const m of miss) {
      console.log('  · ' + m.label + '  →  ' + m.script)
    }
    console.log('')
    console.log('  所以「rc=0」不等于「CI 会绿」。改动触及元素位置/尺寸/可见性时，')
    console.log('  收尾必须显式补跑上述套件。细节见 docs/verify-scope.md。')
  }
  console.log('────────────────────────────────────────────────')
}

if (process.argv[1] && process.argv[1].endsWith('verify-scope-banner.mjs')) main()
