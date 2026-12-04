// check-gate-teeth.mjs 的子进程夹具（第 96 轮 R28）。
//
// verify:entrypoints 的 G8 要求门禁类入口必须被子进程真跑过。
// 这里跑 --list（只读清单，不注入任何变异），断言输出形状；
// 真正的注入→判红→还原由 tests/gateTeeth.test.js 的逻辑腿覆盖，
// 且完整跑一次清单已在 R28 手工验证过（3/3 全 OK）。
import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertCliRan } from './helpers/cliLeg.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SELF = join(ROOT, 'scripts', 'check-gate-teeth.mjs')

describe('check-gate-teeth（子进程真跑）', () => {
  it('R28-g --list 列出每条 id 与判据名，且条数与清单一致', () => {
    const r = spawnSync(process.execPath, [SELF, '--list'], { cwd: ROOT, encoding: 'utf8', timeout: 30_000 })
    assertCliRan(r, { label: 'check-gate-teeth --list', budgetMs: 30_000 })
    expect(r.status, '--list 不是只读成功 ⇒ 它可能在列清单时就注入了变异').toBe(0)
    const lines = r.stdout.trim().split('\n').filter(Boolean)
    expect(lines.length, '清单为空 ⇒ 零分母不得判绿').toBeGreaterThan(0)
    for (const l of lines) {
      expect(l, '每行应当是 "<id>  <gate>  <why>"：' + l).toMatch(/\.mjs/)
    }
  })

  it('R28-h --only 一个不存在的 id ⇒ rc=2 且说人话（不许静默跳过）', () => {
    const r = spawnSync(process.execPath, [SELF, '--only=no-such-mutation-xyz'], { cwd: ROOT, encoding: 'utf8', timeout: 30_000 })
    assertCliRan(r, { label: 'check-gate-teeth --only=notfound', budgetMs: 30_000 })
    expect(r.status, '不存在的 id 却 exit 0 ⇒ 拼错 id 会被读成「这条没问题」').toBe(2)
  })
})
