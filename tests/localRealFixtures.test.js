// 第 95 轮续：给验收台的**测试夹具机制**立反向验证。
//
// 一件夹具最危险的失败形态不是注入错数据，是**它没生效却没人发现**：
// 传错名字 → 什么都不加 → 依赖它的用例要么假绿（断言没被执行到）要么报一个
// 指向别处的错。所以这里逐条锁「坏输入必须响亮」：
//   ① 未登记的名字 ⇒ rc=2 且把在册名单印出来（不许静默跳过）；
//   ② --fixture=x 与 --fixture x 两种写法都要认（只认其一 = 静默忽略用户参数）；
//   ③ 夹具只写内存库（源码里不得出现写 db/seed.sql 的动作）。
import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertCliRan } from './helpers/cliLeg.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SCRIPT = join(ROOT, 'scripts', 'local-real-backend.mjs')
const run = (args) => assertCliRan(
  spawnSync(process.execPath, [SCRIPT, ...args], { cwd: ROOT, encoding: 'utf8', timeout: 30_000 }),
  { label: 'local-real-backend ' + args.join(' '), budgetMs: 30_000 },
)

describe('夹具机制：坏输入必须响亮', () => {
  it('未登记的夹具名 ⇒ rc=2 且列出在册名单（不许静默跳过）', () => {
    const r = run(['--fixture=definitely-not-a-fixture']);
    expect(r.status, '传错夹具名却返回 0 ⇒ 夹具没生效也没人知道').toBe(2);
    const out = String(r.stdout) + String(r.stderr);
    expect(out).toContain('没有名为');
    // 只断言"印出了在册名单"而不是写死某几个名字：夹具是会增的（本轮从 1 个增到 3 个），
    // 写死名字等于给自己埋一条"加夹具就假红"的债。
    expect(out).toMatch(/在册：\s*\S+/);
  });

  it('--fixture x 与 --fixture=x 两种写法都认（只认其一 = 静默忽略参数）', () => {
    for (const args of [['--fixture', 'definitely-not-a-fixture'], ['--fixture=definitely-not-a-fixture']]) {
      const r = run(args);
      expect(r.status, '写法 ' + args.join(' ') + ' 没被认出来').toBe(2);
      expect(String(r.stderr)).toContain('没有名为');
    }
  });
});

describe('夹具机制：不动盘上的种子', () => {
  it('源码里没有写 db/seed.sql 的动作（夹具只进内存库）', () => {
    const src = readFileSync(SCRIPT, 'utf8');
    const writes = [/writeFileSync\([^)]*seed\.sql/, /writeFile\([^)]*seed\.sql/, /appendFileSync\([^)]*seed\.sql/];
    for (const re of writes) expect(src, '夹具居然去写 db/seed.sql 了').not.toMatch(re);
  });
});
