// 第 95 轮续：docs/API.md 漂移检查的**入口通道**判据。
// 动因：三份 API 面里只有人读版没有漂移判据，实测停在 2026-10-22 跨天没人发现。
import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertCliRan } from './helpers/cliLeg.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SELF = join(ROOT, 'scripts', 'check-api-doc.mjs');
const TARGET = join(ROOT, 'docs', 'API.md');

const cli = () => assertCliRan(spawnSync(process.execPath, [SELF], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 }), { label: 'check-api-doc' });

describe('check-api-doc：人读版 API 文档漂移', () => {
  it('真面必须绿（否则 API.md 已过期）', () => {
    const r = cli();
    expect(r.status, (r.stdout || '') + (r.stderr || '')).toBe(0);
    expect(r.stdout).toContain('GATE-PASS');
  });

  it('骨架 rc=2：目标文件读不到 ⇒ 不判绿', () => {
    // 用一个临时副本换掉目标，再还原；证明判据对输入缺失 fail-closed。
    const bak = TARGET + '.bak';
    copyFileSync(TARGET, bak);
    try {
      unlinkSync(TARGET);
      const r = cli();
      expect(r.status).toBe(2);
      expect((r.stdout || '') + (r.stderr || '')).toContain('环境不满足');
    } finally {
      copyFileSync(bak, TARGET);
      unlinkSync(bak);
    }
  });

  it('内容被篡改 ⇒ rc=1 且点名差异', () => {
    const before = readFileSync(TARGET, 'utf8');
    try {
      const tampered = before.replace('机器真相源：', '机器真相源【被篡改】：');
      expect(tampered).not.toBe(before);
      writeFileSync(TARGET, tampered);
      const r = cli();
      expect(r.status).toBe(1);
      const out = (r.stdout || '') + (r.stderr || '');
      expect(out).toContain('不一致');
      expect(out, '判据没点名差异位置 ⇒ 人看不出该改哪').toMatch(/第 \d+ 行/);
    } finally {
      writeFileSync(TARGET, before);
    }
  });

  it('只改生成日期不许假红（归一化必须真生效）', () => {
    const before = readFileSync(TARGET, 'utf8');
    try {
      const dated = before.replace(/生成时间：\d{4}-\d{2}-\d{2}/, '生成时间：2099-01-01');
      expect(dated).not.toBe(before);
      writeFileSync(TARGET, dated);
      const r = cli();
      expect(r.status, '只改日期就红 ⇒ 归一化空转，跨天必假红').toBe(0);
    } finally {
      writeFileSync(TARGET, before);
    }
  });

  it('清场后必须重新变绿（防判据恒红 + 防测试把文件改坏）', () => {
    expect(existsSync(TARGET)).toBe(true);
    const r = cli();
    expect(r.status, '前一条用例还原后仍红 ⇒ 文件被测试改坏了').toBe(0);
  });
});
