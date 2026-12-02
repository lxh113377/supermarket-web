// 第 95 轮续：e2e-real **spec 文件**登记册的双向判据。
//
// 为什么需要这条（一手动因）：
//   本轮之前 7 个 spec 全靠我记得自己加过什么。新增一个 spec 而忘了登记，
//   没有任何东西会报 —— 下一次有人盘点时才知道「哦这里还有一份」。
//
// 与 tests/actionCoverage.test.js 的分工要说清，否则会被当成重复：
//   actionCoverage  回答「**哪个 action** 被验了」 —— 防「某条业务路径没人验」；
//   本文件           回答「**哪个 spec 文件**在验什么」 —— 防「某份用例集悄悄消失或没人知道它存在」。
//   两个取数面不同，缺一个就有一种漏法。
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DIR = join(ROOT, 'tests', 'e2e-real')
const REGISTRY = join(ROOT, 'docs', 'e2e-action-coverage.md')

const specs = readdirSync(DIR).filter((f) => f.endsWith('.spec.ts')).sort();

/** 解析「spec 登记册」节的数据行：| `xxx.spec.ts` | 验什么 | N 条 | */
function parseSpecRegistry(md) {
  const sec = md.split(/^## /m).find((s) => s.startsWith('spec 登记册')) || '';
  const rows = [];
  for (const line of sec.split(/\r?\n/)) {
    if (!line.startsWith('|')) continue;
    const cells = line.split('|').map((c) => c.trim());
    const name = (cells[1] || '').replace(/`/g, '');
    if (!name || name === 'spec' || /^-+$/.test(name)) continue;
    rows.push({ file: name, what: cells[2] || '' });
  }
  return rows;
}

describe('e2e-real spec 登记册', () => {
  const reg = parseSpecRegistry(readFileSync(REGISTRY, 'utf8'));
  const declared = new Set(reg.map((r) => r.file));

  it('分母非空（禁零分母通过）', () => {
    expect(specs.length, '一个 spec 都没扫到 ⇒ 后面的断言全在空集上').toBeGreaterThanOrEqual(6);
    expect(reg.length, '登记册一行都没解析出来 ⇒ 对账在空集上进行').toBeGreaterThanOrEqual(6);
  });

  it('双向对账：磁盘上的 spec ⇄ 登记册每一行（不多不少）', () => {
    const missing = specs.filter((f) => !declared.has(f));
    const ghost = [...declared].filter((f) => !specs.includes(f));
    expect(missing, '这些 spec 在磁盘上但没登记 ⇒ 没人知道它们在验什么：' + missing.join(', ')).toEqual([]);
    expect(ghost, '登记了不存在的 spec（幽灵登记）：' + ghost.join(', ')).toEqual([]);
  });

  it('每行必须写清「验什么」（不是占位）', () => {
    const bad = [];
    for (const r of reg) {
      if (!r.what || r.what.length < 10) bad.push(r.file + '（验什么写得太短）');
      else if (/TODO|待补|不清楚/i.test(r.what)) bad.push(r.file + '（验什么是占位）');
    }
    expect(bad, bad.join(' ; ')).toEqual([]);
  });
});
