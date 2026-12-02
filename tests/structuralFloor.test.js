// 第 95 轮续：关键文件结构完整性地板的入口通道判据。
// 动因：两轮各栽一次整文件重写截断（1042→812 行、235→5 个标题），共丢 6010 行。
import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertCliRan } from './helpers/cliLeg.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SELF = join(ROOT, 'scripts', 'check-structural-floor.mjs');
const CHANGELOG = join(ROOT, 'CHANGELOG.md');

const cli = () => assertCliRan(spawnSync(process.execPath, [SELF], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 }), { label: 'check-structural-floor' });

describe('check-structural-floor：关键文件结构锚点', () => {
  it('真面必须绿（3 个关键文件结构齐备）', () => {
    const r = cli();
    expect(r.status, (r.stdout || '') + (r.stderr || '')).toBe(0);
    expect(r.stdout).toContain('GATE-PASS');
  });

  it('CHANGELOG 标题被砍到 5 个 ⇒ rc=1 并点名地板', () => {
    const before = readFileSync(CHANGELOG, 'utf8');
    try {
      const lines = before.split('\n');
      let n = 0;
      const truncated = lines.filter((l) => { if (l.startsWith('### ') && n++ >= 5) return false; return true; }).join('\n');
      expect(truncated).not.toBe(before);
      writeFileSync(CHANGELOG, truncated);
      const r = cli();
      expect(r.status, '标题被砍却没报').toBe(1);
      const out = (r.stdout || '') + (r.stderr || '');
      expect(out).toContain('CHANGELOG.md');
      expect(out).toMatch(/只有 \d+ 个，地板 \d+/);
    } finally {
      writeFileSync(CHANGELOG, before);
    }
  });

  it('describe 数没掉但行数被砍 ⇒ 仍要报（第三次事故的形态）', () => {
    const CW = join(ROOT, 'tests', 'ciWorkflow.test.ts');
    const before = readFileSync(CW, 'utf8');
    try {
      // 前 813 行里 describe 仍有 11 个（≥地板 10），单靠结构锚点会漏。
      const truncated = before.split('\n').slice(0, 813).join('\n');
      expect((truncated.match(/\bdescribe\(/g) || []).length).toBeGreaterThanOrEqual(10);
      writeFileSync(CW, truncated);
      const r = cli();
      expect(r.status, '行数被砍但 describe 数没掉 ⇒ 判据漏了第三次事故').toBe(1);
      expect((r.stdout || '') + (r.stderr || '')).toMatch(/只有 \d+ 行，地板 \d+/);
    } finally {
      writeFileSync(CW, before);
    }
  });

  it('清场后必须重新变绿（防恒红 + 防测试改坏文件）', () => {
    const r = cli();
    expect(r.status, '上一条用例还原后仍红 ⇒ 文件被测试改坏了').toBe(0);
  });
});
