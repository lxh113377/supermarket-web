#!/usr/bin/env node
/**
 * docs/API.md **生成物漂移检查**（第 95 轮续）。
 *
 * 一手动因：实测 docs/API.md 停在 2026-10-22，而 gen-api-doc.mjs 每天都会写当天日期。
 * 只要跨天没重跑 `npm run docs:api`，文件就与生成器输出不一致 ——
 * 而**此前没有任何判据发现这件事**：verify:contract 只查 JSON 契约，verify:openapi 只查 openapi.json，
 * 人读版 API.md 是三份里唯一没有漂移检查的。
 *
 * 口径（借 check-doc-commands.mjs 的 observed_utc 惯例）：
 *   - 「生成时间：YYYY-MM-DD」这一行**不参与比较** —— 它天生每次不同，逐字节比必然跨天假红；
 *   - 其余内容逐字节相等。这样既能抓到「契约变了但没重生成」，也不会因为今天日期变了而假红。
 *
 * 用法：node scripts/check-api-doc.mjs [--write]
 *   --write 重生 docs/API.md（显式动作，不在检查里偷偷写）
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const target = join(root, 'docs', 'API.md')
const generator = join(root, 'scripts', 'gen-api-doc.mjs')

/** 把天生易变的生成时间抹掉，其余一字不动。 */
function normalize(md) {
  const out = md.replace(/^> 生成时间：\d{4}-\d{2}-\d{2}(?= ｜)/m, '> 生成时间：<DATE>');
  // 自证归一化真的命中了：否则 "忽略时间" 只是一句空话，判据会拿整份文件硬比。
  if (out === md) bail('check-api-doc', '没匹配到「生成时间：YYYY-MM-DD」行 ⇒ 归一化空转，拒判（禁把没生效当通过）');
  return out;
}

function bail(msg) {
  console.error('[check-api-doc] 环境不满足：' + msg);
  process.exit(2);
}

const args = process.argv.slice(2);
if (args.includes('--write')) {
  // 借生成器落盘，不在这里重造渲染逻辑（重造 = 第二真相源）。
  const r = spawnSync(process.execPath, [generator], { cwd: root, encoding: 'utf8', timeout: 60_000 });
  if (r.status !== 0) bail('生成器失败：' + ((r.stdout || '') + (r.stderr || '')).slice(-300));
  console.log('[check-api-doc] 已重生 docs/API.md');
  process.exit(0);
}

let current;
try { current = readFileSync(target, 'utf8'); } catch { bail('docs/API.md 不存在或读不到'); }
if (!current.trim()) bail('docs/API.md 是空文件 ⇒ 空集不是"没有漂移"');

// 生成器的输出重定向到临时变量：直接落盘会污染工作树（检查必须只读）。
// 做法：把生成器 stdout 里的「已生成 docs/API.md：N 个 action」当信号，再读它刚写的文件；
// 为了只读，先把原文件备份到内存，读完立刻还原字节。
const before = current;
const gen = spawnSync(process.execPath, [generator], { cwd: root, encoding: 'utf8', timeout: 60_000 });
if (gen.status !== 0) bail('生成器失败：' + ((gen.stdout || '') + (gen.stderr || '')).slice(-300));
let generated;
try { generated = readFileSync(target, 'utf8'); } finally { writeFileSync(target, before); }

const a0 = normalize(before);
const b0 = normalize(generated);
if (a0 !== b0) {
  console.error('[check-api-doc] FAIL：docs/API.md 与生成器输出不一致（已忽略生成时间行）');
  // 点名第一处差异，不倒整份文件
  let i = 0;
  while (i < a0.length && i < b0.length && a0[i] === b0[i]) i += 1;
  const line = a0.slice(0, i).split('\n').length;
  console.error('  第一处差异约在第 ' + line + ' 行');
  console.error('  在册：' + JSON.stringify(a0.slice(i, i + 90)));
  console.error('  应生成：' + JSON.stringify(b0.slice(i, i + 90)));
  console.error('  修法：npm run docs:api（重生后连生成时间一起更新）');
  process.exit(1);
}
console.log('[check-api-doc] GATE-PASS :: docs/API.md 与生成物逐字节一致（生成时间行除外）｜检查 1/1｜rc=0');
