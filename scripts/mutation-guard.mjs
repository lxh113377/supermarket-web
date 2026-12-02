#!/usr/bin/env node
/**
 * 变异测试的**还原守卫**（第 95 轮续）。
 *
 * 一手动因（两轮都踩到）：做变异验证时用 read→write 改源码，还原时也用 read→write。
 * 但 `read` 返回的是**按行切分后的数组**，`join('\n')` 重建时**丢掉末行换行** ——
 * 于是每次「还原」都在工作树上留下一个 `\\ No newline at end of file` 的假 diff。
 * 两轮下来污染了 4 个文件（orders.js / products.js / reviews.js / docCommands.test.js），
 * 每次都靠 `git diff` 偶然发现。
 *
 * 用法：
 *   node scripts/mutation-guard.mjs snapshot   # 变异前：记录目标文件的 sha256
 *   node scripts/mutation-guard.mjs verify     # 还原后：比对 sha256，不一致就列出并 rc=1
 *
 * 为什么不用 git 直接判：变异脚本要能对**未提交的工作树改动**做变异验证，
 * 用 `git diff` 比会把这些改动一起算进去，分不清「变异残留」与「本来就有的改动」。
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SNAP = join(ROOT, '.mutation-snapshot.json')

const cmd = process.argv[2] || ''
const sha = (f) => createHash('sha256').update(readFileSync(join(ROOT, f))).digest('hex');

if (cmd === 'snapshot') {
  const files = process.argv.slice(3);
  if (!files.length) {
    console.error('[mutation-guard] 环境不满足：snapshot 需要至少一个文件路径（判据不猜默认值）');
    process.exit(2);
  }
  const snap = {};
  for (const f of files) {
    if (!existsSync(join(ROOT, f))) {
      console.error('[mutation-guard] 环境不满足：' + f + ' 不存在');
      process.exit(2);
    }
    snap[f] = sha(f);
  }
  writeFileSync(SNAP, JSON.stringify(snap, null, 2) + '\n');
  console.log('[mutation-guard] 已记录 ' + files.length + ' 个文件的 sha256');
} else if (cmd === 'verify') {
  if (!existsSync(SNAP)) {
    console.error('[mutation-guard] 环境不满足：没有 snapshot，先跑 snapshot（否则 verify 是在和空集比）');
    process.exit(2);
  }
  const snap = JSON.parse(readFileSync(SNAP, 'utf8'));
  const bad = [];
  for (const [f, expected] of Object.entries(snap)) {
    const actual = existsSync(join(ROOT, f)) ? sha(f) : '<missing>';
    if (actual !== expected) bad.push(f + '（快照 ' + expected.slice(0, 12) + ' ⇄ 现值 ' + String(actual).slice(0, 12) + '）');
  }
  if (bad.length) {
    console.error('[mutation-guard] FAIL：这些文件没还原干净 —— 变异残留会污染下一次提交');
    for (const b of bad) console.error('  - ' + b);
    console.error('  修法：用 git diff 看差异；若只差末行换行，补一个 \\n 即可（本仓已踩过 4 次）。');
    process.exit(1);
  }
  console.log('[mutation-guard] PASS：' + Object.keys(snap).length + ' 个文件都已还原（sha256 逐个相符）');
} else {
  console.error('[mutation-guard] 用法：snapshot <文件...> | verify');
  process.exit(2);
}
