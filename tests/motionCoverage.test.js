// 动效判据的覆盖面守卫（第 96 轮 R10）。
//
// 起因：`admin：动效曲线在册` 这条用例在 CI 与本机都结构性不可通过 ——
// admin 路由实测 0 个 keyframe animation、440 个 transition，
// 而判据只扫 animationName !== 'none' ⇒ 空集守卫「一个动画都没扫到 ⇒ 页面没渲染」
// 在 admin 上永远为真。它报的是「页面没渲染」，但页面渲染得好好的。
//
// 扩到 transition 之后该用例转绿（admin 的 449 条过渡缓动全在册、时长全在网格）。
// 但这带出一个真风险：**下次有人把 transition 那半删掉，用例仍然会绿**
// （因为 admin 又有 animation 可扫了？没有 —— 它会重新变红，那还好）。
// 真正危险的是反方向：只保留 transition、删掉 animation 那半，顾客端页面照样绿。
// 所以这条守卫盯的是「两半都在」。
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SPEC = join(ROOT, 'tests', 'e2e-visual', 'motion-consistency.spec.ts')

describe('动效判据覆盖面：animation 与 transition 两半都在', () => {
  it('M1 判据文件里两半都在（只看 animationName 是 R10 修掉的覆盖缺口）', () => {
    const src = readFileSync(SPEC, 'utf8')
    expect(src, '缺 animation 那半 ⇒ 顾客端的入场动画不再被检查').toMatch(/animationName/)
    expect(src, '缺 transition 那半 ⇒ admin 等「只有过渡没有关键帧」的页面无法被判定').toMatch(/transitionTimingFunction/)
    expect(src, '缺 transition 时长检查 ⇒ 过渡可以随便写时长').toMatch(/transitionDuration/)
  })

  it('M2 空集守卫仍在（删掉它 = 允许「没扫到」等于「都合规」）', () => {
    const src = readFileSync(SPEC, 'utf8')
    expect(src).toMatch(/一个动画元素都没扫到/)
    expect(src).toMatch(/toBeGreaterThan\(0\)/)
  })

  it('M3 admin 路由仍在取样面里（它的 440 个 transition 正是 R10 的证据源）', () => {
    const src = readFileSync(SPEC, 'utf8')
    expect(src, 'admin 被移出 ROUTES ⇒ 这轮修的缺口会重新变成盲区').toMatch(/\['admin', '\/#\/admin'\]/)
  })
})
