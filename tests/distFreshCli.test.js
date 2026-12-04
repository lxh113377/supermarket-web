// check-dist-fresh.mjs 的子进程夹具（第 96 轮 R27）。
//
// 为什么单开一条：verify:entrypoints 的 G8 要求「门禁类入口必须被子进程真跑过」——
// 在 postbuild 里被 node 调用不算有夹具（判据看的是 tests/ 里有没有 spawnSync）。
//
// 这里不制造真实的 stale 状态（那要先改源码再恢复，成本高且可能污染工作区），
// 而是用 --json 读真仓当前状态，断言输出形状与退出码语义一致。
import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertCliRan } from './helpers/cliLeg.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SELF = join(ROOT, 'scripts', 'check-dist-fresh.mjs')

describe('check-dist-fresh（子进程真跑）', () => {
  it('R27-f --json 输出可解析，且 ok 与 stale 互斥', () => {
    const r = spawnSync(process.execPath, [SELF, '--json'], { cwd: ROOT, encoding: 'utf8', timeout: 30_000 })
    assertCliRan(r, { label: 'check-dist-fresh --json', budgetMs: 30_000 })
    // rc=0（产物新）或 rc=1（产物旧）都合法；rc=2 是环境不满足
    expect([0, 1], '退出码 ' + r.status + ' 不在 0/1/2 之内 ⇒ 语义变了').toContain(r.status)
    const out = JSON.parse(r.stdout)
    expect(typeof out.ok, '输出里没有 ok 字段').toBe('boolean')
    if (out.ok) {
      expect(out.stale, 'ok=true 但 stale=true ⇒ 两个字段自相矛盾').toBe(false)
    } else {
      expect(out.stale, 'ok=false 但 stale=false ⇒ 两个字段自相矛盾').toBe(true)
    }
  })

  it('R27-g --allow-stale 时即使 stale 也 rc=0（探针可显式接受旧产物）', () => {
    const r = spawnSync(process.execPath, [SELF, '--allow-stale'], { cwd: ROOT, encoding: 'utf8', timeout: 30_000 })
    assertCliRan(r, { label: 'check-dist-fresh --allow-stale', budgetMs: 30_000 })
    expect(r.status, '--allow-stale 仍非 0 退出 ⇒ 探针没法显式接受旧产物').toBe(0)
  })
})
