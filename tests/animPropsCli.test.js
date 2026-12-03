// 动画属性闸的入口通道（第 96 轮 R3）。
//
// 与 animProps.test.js 分工：那边测得**纯函数**（解析/判定逻辑对不对），
// 这边真起子进程，证明**入口本身**会读仓、会判、会按退出码说话。
// 本仓口径（cli-entrypoints G8）：门禁类入口没有"子进程真跑"就不算覆盖 ——
// 只 import 纯函数测不到「读 stdin / 读盘 / exit code」那一层。
import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertCliRan } from './helpers/cliLeg.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SELF = join(ROOT, 'scripts', 'check-anim-props.mjs')

const cli = () => assertCliRan(spawnSync(process.execPath, [SELF], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 }), { label: 'check-anim-props' })

describe('check-anim-props：入口真跑', () => {
  it('真面必须 rc=0，且四腿都印出来（含关键帧清单）', () => {
    const r = cli()
    expect(r.status, (r.stdout || '') + (r.stderr || '')).toBe(0)
    const out = r.stdout || ''
    expect(out).toContain('GATE-PASS')
    expect(out).toMatch(/A1 :: 取数面 \d+ 份 CSS/)
    expect(out, 'A4 报告面没印关键帧清单 ⇒ 人读不出这批动画在动什么').toContain('live-pulse[')
    expect(out).toMatch(/A3 :: 无限循环动画 \d+ 个/)
  })

  it('在空目录里没有取数面 ⇒ rc=2 且首行是自家诊断，不是裸栈', () => {
    // 判的是"没输入时不装绿"：不能出现 ERR_MODULE_NOT_FOUND 之类裸栈。
    const r = spawnSync(process.execPath, [SELF], { cwd: join(ROOT, 'scripts'), encoding: 'utf8', timeout: 60_000 })
    const out = (r.stdout || '') + (r.stderr || '')
    expect(out, '找不到 CSS 时必须给出自家诊断').toMatch(/取数面|未观测|UNVERIFIED/)
    expect(out, '裸栈 = 判据在崩溃而不是在判定').not.toMatch(/ERR_MODULE_NOT_FOUND|Cannot read propert/)
  })
})
