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
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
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
} else if (cmd === 'clean') {
  /**
   * 变异试验的**收尾清场检查**（第 95 轮续，动因见下）。
   *
   * 一手动因：变异试验有两个收尾动作是**手工**的，已经漏了 5 次：
   *   ① 还原源码时丢末行换行 —— 4 次（orders.js / products.js / reviews.js / docCommands.test.js）；
   *   ② 仓根留下 \`*.spec.ts\` 副本 —— 1 次（全量跑时 vitest 报 Failed to resolve import "./lib"）。
   * 每次都靠偶然发现（git status / 全量跑报错），不是靠机制。
   *
   * 本命令只查两类**高置信**残留，刻意保守（误报比漏报更伤，见下）：
   *   - 仓根（非 tests/ 下）出现 e2e spec 副本：正常结构里 e2e spec 只允许在 tests/e2e-real/；
   *   - 工作树里出现 \`*.bak\` / \`*.orig\` 这类变异试验常用的备份后缀。
   * 不改任何东西，只报告 + rc=1。
   *
   * **为什么不查「末行换行」**：那个由 \`verify:eol\` 的 E7 判据守着，已经红了 4 次全都抓到。
   * 再在这里查一遍是重复实现，而且 \`git diff\` 的解读因场景而异（未提交改动本来就合法）。
   * 判据比工具可靠——这条也适用于「不要在工具里重造判据」。
   */
  const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
  const offenders = [];

  // ① 仓根（非 tests/）出现 e2e spec 副本
  const walkRoot = (dir, depth) => {
    if (depth > 1) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.') || e.name === 'tests') continue;
      const full = join(dir, e.name);
      if (e.isDirectory()) walkRoot(full, depth + 1);
      else if (/\.spec\.ts$/.test(e.name)) offenders.push(relative(ROOT, full) + '（e2e spec 只允许在 tests/e2e-real/）');
    }
  };
  walkRoot(ROOT, 0);

  // ② 工作树里的备份后缀残留
  const walkBak = (dir, depth) => {
    if (depth > 3) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === '.git' || e.name === 'dist' || e.name === 'dist-real' || e.name.startsWith('.tmp')) continue;
      const full = join(dir, e.name);
      if (e.isDirectory()) walkBak(full, depth + 1);
      else if (/\.(bak|orig)$/.test(e.name)) offenders.push(relative(ROOT, full) + '（变异试验的备份残留）');
    }
  };
  walkBak(ROOT, 0);

  if (offenders.length) {
    console.error('[mutation-guard] clean FAIL：变异试验有残留没清场');
    for (const o of offenders) console.error('  - ' + o);
    console.error('  修法：确认这些文件不是变异试验的临时产物后删除；末行换行由 verify:eol 的 E7 判据守，不在此重复。');
    process.exit(1);
  }
  console.log('[mutation-guard] clean PASS：无变异残留（仓根无 spec 副本、无 *.bak/*.orig）');
} else {
  console.error('[mutation-guard] 用法：snapshot <文件...> | verify | clean');
  process.exit(2);
}
