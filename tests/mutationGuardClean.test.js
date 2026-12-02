// 第 95 轮续：mutation-guard 的 **clean 子命令**判据。
//
// 动因：变异试验有两个收尾动作是手工的，已经漏了 5 次：
//   ① 还原源码丢末行换行 ×4（由 verify:eol 的 E7 守，本文件不重复实现）；
//   ② 仓根留 *.spec.ts 副本 ×1（全量跑时 vitest 报 Failed to resolve import "./lib"）。
// 每次都是靠偶然发现（git status / 全量跑报错），不是靠机制。
//
// 本文件只验 clean 的**两类高置信残留**，且刻意保守：误报比漏报更伤——
// 一个动不动就假红的守卫，下一轮就会被 --no-verify 绕过去。
import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { assertCliRan } from './helpers/cliLeg.js'
import { copyFileSync, existsSync, unlinkSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const GUARD = join(ROOT, 'scripts', 'mutation-guard.mjs');

function clean() {
  const r = assertCliRan(spawnSync(process.execPath, [GUARD, 'clean'], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 }), { label: 'mutation-guard clean' });
  return { rc: r.status, out: (r.stdout || '') + (r.stderr || '') };
}

describe('mutation-guard clean：变异试验收尾清场', () => {
  it('当前仓库是干净的（否则说明有残留要清）', () => {
    const r = clean();
    expect(r.rc, '当前工作树有变异残留：' + r.out.slice(-400)).toBe(0);
    expect(r.out).toContain('clean PASS');
  });

  it('无参时 rc=2 并打印三种用法（骨架不裸栈）', () => {
    const r = assertCliRan(spawnSync(process.execPath, [GUARD], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 }), { label: 'mutation-guard 用法' });
    const out = (r.stdout || '') + (r.stderr || '');
    expect(r.status).toBe(2);
    // 加 clean 之后用法串必须同步，否则 help 会骗人
    expect(out).toContain('snapshot');
    expect(out).toContain('verify');
    expect(out, '用法串没带上 clean ⇒ 新子命令等于没文档').toContain('clean');
  });

  it('仓根出现 spec 副本 ⇒ rc=1 并点名该文件', () => {
    const stray = join(ROOT, 'zzStrayCleanProbe.spec.ts');
    copyFileSync(join(ROOT, 'tests', 'e2e-real', 'batch-delete.spec.ts'), stray);
    try {
      const r = clean();
      expect(r.rc, '仓根有 spec 副本却没报').toBe(1);
      expect(r.out).toContain('zzStrayCleanProbe.spec.ts');
      expect(r.out).toContain('e2e spec 只允许在 tests/e2e-real/');
    } finally {
      if (existsSync(stray)) unlinkSync(stray);
    }
  });

  it('残留 *.bak ⇒ rc=1 并点名', () => {
    const bak = join(ROOT, 'tests', 'e2e-real', 'zzBakProbe.spec.ts.bak');
    copyFileSync(join(ROOT, 'tests', 'e2e-real', 'batch-delete.spec.ts'), bak);
    try {
      const r = clean();
      expect(r.rc).toBe(1);
      expect(r.out).toContain('zzBakProbe');
    } finally {
      if (existsSync(bak)) unlinkSync(bak);
    }
  });

  it('清掉后必须重新变绿（证明红是残留导致的，不是恒红）', () => {
    const r = clean();
    expect(r.rc, '前一条用例清场后仍红 ⇒ 判据恒红').toBe(0);
  });
});
