// 第 95 轮：给 check-doc-consistency 的 F 组（结构型数字）立反向验证。
//
// 一手起因：docs/ARCHITECTURE.md 的表数/路由数/体积预算**没有一个门禁判过**，漂了两个月
// （写 10 张表/11 路由/95-11-90KB，实测 13/14/100-30-300KB）。补上判据还不够 ——
// 户内规：新判据必须有「改错就红」的反向腿，否则它可能是永真的空尺。
// 做法：把判据脚本连同它在四份真相源上的最小读取面拷进临时仓，只变异被测那一项，
// 断言只有对应那条 F 判据翻红（且对照组不红）。
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, cpSync, rmSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertCliRan } from './helpers/cliLeg.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

/** 真相源最小面：判据只读这些文件；拷真实内容（不是手写夹具），变异才等价于真的写错文档。 */
const SOURCES = ['package.json', 'vite.config.js', 'README.md', 'HANDOFF.md', 'CONTRIBUTING.md', 'SECURITY.md',
  'CHANGELOG.md', 'docs/api-contract.json', 'docs/ARCHITECTURE.md', 'docs/cron-health.json', 'docs/API.md',
  'db/schema.sql', 'src/App.tsx', 'scripts/check-bundle-size.mjs',
  'scripts/lib/preflight.mjs', 'scripts/check-doc-consistency.mjs'];
/** D 组会顺着文档里的相对链接查盘面 ⇒ 目录也要在，否则对照组会死于与 F 组无关的死链。 */
const DIRS = ['docs/adr', 'tests'];

function makeFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'docconsist-'));
  for (const rel of SOURCES) {
    const dest = join(dir, rel);
    mkdirSync(dirname(dest), { recursive: true });
    cpSync(join(ROOT, rel), dest);
  }
  // 单测文件数口径：判据遍历 tests/ 计数，空目录算 0；把三份文档里「154 文件」同步改成 0，
  // 让 A/B/E 组保持绿，F 组成为本轮唯一变量。
  for (const d of DIRS) mkdirSync(join(dir, d), { recursive: true });
  // 不写死"154"：单测文件数每次新增夹具都会变，写死就等于给本夹具埋一颗定时炸弹
  // （本轮就撞过一次：加了这个文件后真值 154→155，对照组当场红）。
  for (const rel of ['docs/ARCHITECTURE.md', 'README.md', 'HANDOFF.md']) {
    const p = join(dir, rel);
    writeFileSync(p, readFileSync(p, 'utf8').replace(/\d+ 文件/g, '0 文件'));
  }
  return dir;
}

function run(dir) {
  const r = spawnSync(process.execPath, [join(dir, 'scripts', 'check-doc-consistency.mjs')], {
    cwd: dir, encoding: 'utf8', timeout: 60_000,
  });
  assertCliRan(r, { label: 'check-doc-consistency', budgetMs: 60_000 });
  // 判据把问题印在 stderr、把通过项印在 stdout（分工是刻意的：红要走日志告警通道）。
  // 两条合并成一个 out，断言只面对一个字符串。
  return { status: r.status, out: String(r.stdout || '') + String(r.stderr || '') };
}

const patch = (dir, rel, from, to) => {
  const p = join(dir, rel);
  const src = readFileSync(p, 'utf8');
  const out = src.split(from).join(to);
  if (out === src) throw new Error(`变异未落盘：${rel} 里找不到 ${JSON.stringify(String(from).slice(0, 40))}`);
  writeFileSync(p, out);
};

// 第 96 轮 R25 修：beforeAll 抛错时 afterAll 仍会执行，而 dir 还是 undefined
// ⇒ rmSync(undefined) 抛 TypeError，把「夹具没建起来」这个真因盖成一条
// 「path argument must be of type string」。实测 CI 上就是这样：
//   FAIL tests/docConsistency.test.js
//   TypeError: The "path" argument must be of type string... Received undefined
//    ❯ tests/docConsistency.test.js:65:18  afterAll
// 单跑该文件 6/6 通过，说明是并行/高负载下 makeFixture 里某个 cpSync 抛了。
// 修法两条：① 夹具建不起来时把**真因**打出来，别让 afterAll 掩盖它；
//           ② afterAll 只在 dir 真有值时才清理。
let dir
beforeAll(() => {
  try {
    dir = makeFixture()
  } catch (e) {
    dir = undefined
    // 让报错带上真因（哪个源文件没拷成），而不是留给 afterAll 的 TypeError
    throw new Error('docConsistency 夹具建立失败（真因如下，不是 afterAll 的 TypeError）：' + String(e && e.stack ? e.stack : e))
  }
});
afterAll(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

describe('F 组：结构型数字的对照组', () => {
  it('真仓现状 ⇒ F 组全绿（表/索引/路由/体积预算都对得上）', () => {
    const r = run(dir);
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain('SQLite 表数 = 13');
    expect(r.out).toContain('路由数 = 14');
    expect(r.out).toContain('体积预算（单 chunk）= 300KB');
  });
});

describe('F 组：改错就红', () => {
  it('M1 文档把路由数写成 11 ⇒ 只有路由那条红', () => {
    patch(dir, 'docs/ARCHITECTURE.md', '14 路由全 `lazy()`', '11 路由全 `lazy()`');
    try {
      const r = run(dir);
      expect(r.status).toBe(1);
      expect(r.out).toMatch(/路由数：.*写 11，App\.tsx 实测 14/);
      expect(r.out).not.toMatch(/表数：/);
    } finally { patch(dir, 'docs/ARCHITECTURE.md', '11 路由全 `lazy()`', '14 路由全 `lazy()`'); }
  });

  it('M2 文档把「13 表 + 17 索引」写回旧值 ⇒ 两条索引判据同时红', () => {
    patch(dir, 'docs/ARCHITECTURE.md', '13 表 + 17 索引', '7 表 + 13 索引');
    try {
      const r = run(dir);
      expect(r.status).toBe(1);
      expect(r.out).toMatch(/索引行表数：.*写 7，schema\.sql 实测 13/);
      expect(r.out).toMatch(/索引数：.*写 13，schema\.sql 实测 17/);
    } finally { patch(dir, 'docs/ARCHITECTURE.md', '7 表 + 13 索引', '13 表 + 17 索引'); }
  });

  it('M3 文档把体积预算写回旧值 ⇒ 三条预算判据同时红', () => {
    patch(dir, 'docs/ARCHITECTURE.md', '首屏 JS ≤100KB / CSS ≤30KB / 单 chunk ≤300KB', '首屏 JS ≤95KB / CSS ≤11KB / 单 chunk ≤90KB');
    try {
      const r = run(dir);
      expect(r.status).toBe(1);
      expect(r.out).toMatch(/体积预算（首屏 JS）：.*≤95KB，脚本实测 100KB/);
      expect(r.out).toMatch(/体积预算（单 chunk）：.*≤90KB，脚本实测 300KB/);
    } finally { patch(dir, 'docs/ARCHITECTURE.md', '首屏 JS ≤95KB / CSS ≤11KB / 单 chunk ≤90KB', '首屏 JS ≤100KB / CSS ≤30KB / 单 chunk ≤300KB'); }
  });

  it('M4 删掉「N 路由全 lazy」表述 ⇒ 判红并说明该事实不再对账（不是静默放过）', () => {
    patch(dir, 'docs/ARCHITECTURE.md', '14 路由全 `lazy()`', '若干路由');
    try {
      const r = run(dir);
      expect(r.status).toBe(1);
      expect(r.out).toMatch(/路由数：.*找不到/);
    } finally { patch(dir, 'docs/ARCHITECTURE.md', '若干路由', '14 路由全 `lazy()`'); }
  });
});

describe('F 组：真相源读不到时不折算成通过', () => {
  it('M5 check-bundle-size 的预算常量改名 ⇒ 判红并点名无法对账', () => {
    patch(dir, 'scripts/check-bundle-size.mjs', 'largestChunk: 300 * 1024,', 'someRenamedKey: 300 * 1024,');
    try {
      const r = run(dir);
      expect(r.status).toBe(1);
      expect(r.out).toMatch(/单 chunk 的预算常量 ⇒ 无法对账/);
    } finally { patch(dir, 'scripts/check-bundle-size.mjs', 'someRenamedKey: 300 * 1024,', 'largestChunk: 300 * 1024,'); }
  });
});
