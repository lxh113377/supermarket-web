// 缩图表入口通道（第 96 轮 R4）。
//
// 为什么这条要单独测：它会改写受版本控制的图片资产（public/images/sm/*.webp），
// 是少数几个「跑错就动仓库」的维护脚本。本仓口径（cli-entrypoints G13）要求这类入口
// 至少三条腿：① 缺参 fail-closed ② 预演真的不动盘 ③ 阈值内不瞎压。
import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertCliRan } from './helpers/cliLeg.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SELF = join(ROOT, 'scripts', 'shrink-exhibit-images.py')
const SM_DIR = join(ROOT, 'public', 'images', 'sm')

/** 跑一次脚本；python / python3 / py -3 依次尝试。 */
function runPy(args, timeout = 90000) {
  const attempts = [['python'], ['python3'], ['py', '-3']]
  let last = null
  for (const [bin] of attempts) {
    const pre = bin === 'py' ? ['-3'] : []
    const r = spawnSync(bin, [...pre, SELF, ...args], { cwd: ROOT, encoding: 'utf8', timeout })
    // ENOENT = 解释器不存在，属合法分支：换下一个候选，不当成「腿没跑成」。
    if (r.error && r.error.code === 'ENOENT') { last = r; continue }
    // 其余情形必须自证跑成了：timeout/信号杀死时 status=null，空 stdout 不得继续做内容断言。
    return assertCliRan(r, { label: 'shrink-exhibit-images.py ' + args.join(' ') })
  }
  return last
}

describe('shrink-exhibit-images：受控的图片维护入口', () => {
  it('脚本在盘且 sm/ 目录有 webp（取数面非空）', () => {
    expect(existsSync(SELF), '脚本不在 ⇒ 下面几条都测不到东西').toBe(true)
    const files = readdirSync(SM_DIR).filter((f) => f.endsWith('.webp'))
    expect(files.length, 'sm/ 里没有 webp ⇒ 取数面坏了').toBeGreaterThan(0)
  })

  it('缺 --dry-run/--apply ⇒ rc=2 且印用法（fail-closed，不装绿）', () => {
    const r = runPy([])
    expect(r.status, '两个模式都不给却 rc=0 ⇒ 维护脚本会静默什么都不做').toBe(2)
    const out = (r.stdout || '') + (r.stderr || '')
    expect(out).toMatch(/--dry-run|--apply/)
  })

  it('--dry-run 不改盘：所有 sm/ 文件字节数与 mtime 不变', () => {
    const snapshot = () => readdirSync(SM_DIR).filter((f) => f.endsWith('.webp'))
      .map((f) => { const s = statSync(join(SM_DIR, f)); return f + ':' + s.size + ':' + s.mtimeMs })
    const before = snapshot()
    const r = runPy(['--dry-run'])
    expect(r.status, (r.stdout || '') + (r.stderr || '')).toBe(0)
    expect(snapshot(), '预演动了盘 ⇒ 这个安全档根本不安全').toEqual(before)
  })

  it('--dry-run 的输出带可复算读数（张数 + KB）', () => {
    const r = runPy(['--dry-run'])
    const out = r.stdout || ''
    expect(out).toMatch(/\[shrink\]\s+预演\s+\d+\s+张/)
    expect(out).toMatch(/\d+\.\dKB\s*→\s*\d+\.\dKB/)
  })

  it('幂等：已压过一轮后再预演，不再产生新的体积下降（防「越压越多」）', () => {
    // 一开始我写的是「预演张数 ≤ 8」，跑出来 18 张就判红了 —— 但那个假设是错的：
    // 320px 下有的图内容就是密（28.5KB），它们仍超 16KB 阈值但**再压也不会更小**
    // （脚本自己有 `after >= before ⇒ skipped` 的保护）。所以正确的判据不是张数，
    // 而是「有没有真的还能省」：省 0KB 就说明压饱和了。
    const r = runPy(['--dry-run'])
    const m = /省\s+(\d+\.\d)KB/.exec(r.stdout || '')
    expect(m, '没找到「省 XKB」读数 ⇒ 输出契约变了').not.toBeNull()
    const saved = Number(m[1])
    expect(saved, '预演还能省 ' + saved + 'KB ⇒ 上一轮没压完，或阈值被调小了').toBeLessThanOrEqual(1)
  })
})
