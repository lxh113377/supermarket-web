// 产物新鲜度守卫（第 96 轮 R27 立）。
//
// 一手动因（R26 真实踩到，浪费约 20 分钟）：改了 src/index.css 之后跑 npm run build，
// 输出末行是 "Finished in 50ms on 496 files with 108 rules" —— 那是 **prebuild 的 lint**，
// 不是 build 成功。vite build 其实已失败（JSX 注释位置导致括号失配），
// dist 停在旧时间戳，探针连读两次旧产物，误判成「CSS 没生效」。
//
// 实测已排除的两个解释（不是猜）：
//   · npm run build 退出码是 1（正确）—— 所以不是退出码被吞；
//   · 失败时 dist/index.html 时间戳不变（before === after）。
//
// 真风险：仓里 _r*-perf/ 探针有 80 处读 dist，全都可能对着旧产物下结论。
import { describe, it, expect } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { judge, newestMtime } from '../scripts/check-dist-fresh.mjs'

/** 造一个最小仓：dist/index.html + src/foo.txt，可控时间戳（秒） */
function fixture(distAgeSec, srcAgeSec) {
  const d = mkdtempSync(join(tmpdir(), 'distfresh-'))
  mkdirSync(join(d, 'dist'), { recursive: true })
  mkdirSync(join(d, 'src'), { recursive: true })
  writeFileSync(join(d, 'dist', 'index.html'), 'x')
  writeFileSync(join(d, 'src', 'foo.txt'), 'y')
  const now = Date.now() / 1000
  utimesSync(join(d, 'dist', 'index.html'), now - distAgeSec, now - distAgeSec)
  utimesSync(join(d, 'src', 'foo.txt'), now - srcAgeSec, now - srcAgeSec)
  return d
}

describe('产物新鲜度守卫', () => {
  it('R27-a 源码比产物新 => 判 stale（这正是 R26 的病）', () => {
    const d = fixture(600, 0)
    expect(judge(join(d, 'dist'), d).stale, '源码新了 10 分钟却没判 stale ⇒ 探针会对着旧产物下结论').toBe(true)
    rmSync(d, { recursive: true, force: true })
  })

  it('R27-b 产物比源码新 => 不判 stale（构建刚做完的正常态）', () => {
    const d = fixture(0, 600)
    expect(judge(join(d, 'dist'), d).stale, '产物更新还判 stale ⇒ 假警报，会训练人忽略它').toBe(false)
    rmSync(d, { recursive: true, force: true })
  })

  it('R27-c 差 1 秒以内不算 stale（构建与写盘的时钟粒度容差）', () => {
    const d = fixture(600, 599.5)
    expect(judge(join(d, 'dist'), d).stale, '0.5 秒的差被当成 stale ⇒ 每次构建完都误报').toBe(false)
    rmSync(d, { recursive: true, force: true })
  })

  it('R27-d 没有 dist 的仓 => missing=true（不是「通过」）', () => {
    const d = mkdtempSync(join(tmpdir(), 'distfresh-'))
    mkdirSync(join(d, 'src'), { recursive: true })
    writeFileSync(join(d, 'src', 'foo.txt'), 'y')
    const r = judge(join(d, 'dist'), d)
    expect(r.missing, '没有 dist 却报成 not-stale ⇒ 把「还没构建」读成「产物是新的」').toBe(true)
    rmSync(d, { recursive: true, force: true })
  })

  it('R27-e newestMtime 必须跳过 _ 开头的探针目录（否则探针自身改动会永久判红）', () => {
    const d = mkdtempSync(join(tmpdir(), 'distfresh-'))
    mkdirSync(join(d, 'src'), { recursive: true })
    mkdirSync(join(d, '_probe'), { recursive: true })
    writeFileSync(join(d, 'src', 'old.txt'), 'a')
    writeFileSync(join(d, '_probe', 'new.cjs'), 'b')
    const now = Date.now() / 1000
    utimesSync(join(d, 'src', 'old.txt'), now - 600, now - 600)
    utimesSync(join(d, '_probe', 'new.cjs'), now, now)
    const r = newestMtime(join(d, 'src'))
    expect(r.path, '把 _probe 算进源码面 ⇒ 探针自己一动就让判据红').not.toContain('_probe')
    rmSync(d, { recursive: true, force: true })
  })
})
