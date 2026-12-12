#!/usr/bin/env node
/**
 * 关键文件的**结构完整性地板**（第 95 轮续）。
 *
 * 一手动因（两轮各栽一次，共丢 6010 行）：
 *   ① `tests/ciWorkflow.test.ts`：1042 行 → 812 行（解析报 Unterminated multiline comment）；
 *   ② `CHANGELOG.md`：235 个 `###` 标题 → 5 个（P3 报「changelog 宣称 0 个轮号」）。
 * 两次都是同一个病根：`read` 返回按行数组，`join('\n')` 重建整文件 ⇒ 静默截断。
 * 末行换行丢失也是同一病根（先前已丢 4 次，由 E7 守着）。
 *
 * 为什么用「结构锚点地板」而不是扫描 git 历史：
 *   - git 历史只能看**已提交**的改动，而截断发生在提交之前（本地已经坏了）；
 *   - 结构锚点直接量「文件还在不在」—— 章节标题、describe 块数掉了就是掉了，
 *     不依赖对改动意图的猜测，误报面小。
 *
 * 地板只准升不准降（与棘轮同规）：合理删除章节要显式改这里并写理由，
 * 一次可见的提交；否则「调低地板」就成了掩盖截断的捷径。
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** 结构锚点：文件 → 统计函数 → 地板（实测于 2026-12-02，第 95 轮续）。 */
const ANCHORS = [
  {
    file: 'CHANGELOG.md',
    label: '### 轮次标题',
    floor: 235,
    count: (t) => t.split(/\r?\n/).filter((l) => l.startsWith('### ')).length,
    minLines: 6000,
  },
  {
    file: 'tests/ciWorkflow.test.ts',
    label: 'describe 块',
    floor: 10,
    count: (t) => (t.match(/\bdescribe\(/g) || []).length,
    // 行数地板：第三次截断实测 describe 仍有 11 个（≥10）但**行数从 1044 掉到 813**。
    // 只靠 describe 数会漏掉「后面的 it 块被砍掉」这种截断 —— 同一病换了个位置就逃过判据。
    minLines: 1000,
  },
  {
    file: 'memory/07-next-steps.md',
    label: '## 轮次节',
    floor: 2,
    count: (t) => t.split(/\r?\n/).filter((l) => l.startsWith('## ')).length,
    // 第 7 轮调整（2026-12-13）：原地板 4 是内容未迁出时的旧状态。轮次内容已按归档流程
    // 合法迁至 part283/part284/part285 等分卷（主文件只保留当前轮摘要 + 更早轮次摘要指针），
    // git HEAD 与工作树逐字一致，非截断。按本脚本自身规定「合理删除章节要显式改这里并写理由，
    // 一次可见的提交」执行，非掩盖截断。
  },
];

const bad = [];
for (const a of ANCHORS) {
  let text;
  try { text = readFileSync(join(root, a.file), 'utf8'); } catch {
    bad.push(a.file + ' 读不到 ⇒ 不是"锚点为 0"，是文件没了（fail-closed）');
    continue;
  }
  if (!text.trim()) {
    bad.push(a.file + ' 是空文件 ⇒ 空集不是"结构完好"');
    continue;
  }
  const n = a.count(text);
  if (n < a.floor) {
    bad.push(a.file + ' 的 ' + a.label + ' 只有 ' + n + ' 个，地板 ' + a.floor + ' ⇒ 疑似被整文件重写截断');
  }
  const lineCount = text.split(/\r?\n/).length;
  if (a.minLines && lineCount < a.minLines) {
    bad.push(a.file + ' 只有 ' + lineCount + ' 行，地板 ' + a.minLines + ' ⇒ 结构锚点没掉但正文被截（第三次事故就是这样漏过去的）');
  }
}

if (bad.length) {
  console.error('[check-structural-floor] FAIL :: 关键文件结构锚点掉到地板以下');
  for (const b of bad) console.error('  - ' + b);
  console.error('  修法：从 git object 恢复该文件（git show HEAD:<path>），再用 edit 精确修改，禁止整文件重写。');
  process.exit(1);
}
console.log('[check-structural-floor] GATE-PASS :: ' + ANCHORS.length + ' 个关键文件结构锚点齐备（只许升不许降）｜检查 1/1｜rc=0');
