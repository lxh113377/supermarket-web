// 部署卡点交接清单的入口通道判据：不碰凭据，只验清单能机器复算且 fail-closed。
import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertCliRan } from './helpers/cliLeg.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SELF = join(ROOT, 'scripts', 'deploy-handoff.mjs');
const DOC = join(ROOT, 'docs', 'deploy-handoff.md');

const run = (args) => assertCliRan(spawnSync(process.execPath, [SELF, ...args], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 }), { label: 'deploy-handoff' });

describe('deploy-handoff：部署卡点交接清单', () => {
  it('无参 rc=2（不猜线上 sha）', () => {
    const r = run([]);
    const out = (r.stdout || '') + (r.stderr || '');
    expect(r.status).toBe(2);
    expect(out).toContain('环境不满足');
  });

  it('本地不存在的 sha ⇒ rc=2（不算落后量）', () => {
    const r = run(['deadbeef']);
    expect(r.status).toBe(2);
    expect((r.stdout || '') + (r.stderr || '')).toContain('本地没有这个 commit');
  });

  it('有效 sha ⇒ rc=0 且清单含机器复算的落后数与一次性动作', () => {
    const r = run(['1a836c3']);
    expect(r.status, (r.stdout || '') + (r.stderr || '')).toBe(0);
    const doc = readFileSync(DOC, 'utf8');
    expect(doc).toContain('落后');
    expect(doc).toMatch(/落后 \d+ 个提交/);
    expect(doc).toContain('Pages:Edit');
    expect(doc).toContain('不要轮换 ADMIN_KEY');
  });
});
