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
  it('无参时自动从 check-live-shape 取线上 sha（不手抄）', () => {
    const r = run([]);
    const out = (r.stdout || '') + (r.stderr || '');
    // 线上可达且 check-live-shape 有 L3 ⇒ rc=0；不可达 ⇒ rc=2 不猜。两种都是正确行为。
    expect([0, 2]).toContain(r.status);
    if (r.status === 0) {
      expect(out).toContain('线上=');
      expect(out).toMatch(/线上=[0-9a-f]{7,}/);
    } else {
      expect(out).toContain('环境不满足');
    }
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
  it('生成的清单里落后数必须与 git 实算一致（不能预写过期数字）', () => {
    const r = run([]); // 走自动探测，不手抄 sha
    expect(r.status, (r.stdout || '') + (r.stderr || '')).toBe(0);
    const doc = readFileSync(DOC, 'utf8');
    const m = /落后 (\d+) 个提交/.exec(doc);
    expect(m, '清单里没有机器复算的落后数').toBeTruthy();
    const stated = Number(m[1]);
    const lin = /线上=([0-9a-f]{7,})/.exec(doc);
    expect(lin, '清单里没有线上 sha').toBeTruthy();
    const actual = Number(spawnSync('git', ['rev-list', '--count', lin[1] + '..HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim());
    expect(stated, '清单里的落后数与 git 实算不符 ⇒ 交接时给错数字').toBe(actual);
  });
});
