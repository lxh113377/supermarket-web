import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertCliRan } from './helpers/cliLeg.js'
import { findPython, noPythonReason } from './helpers/python.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SELF = join(ROOT, 'scripts', 'shrink-exhibit-images.py')
const PY = findPython()
const hasPy = PY.length > 0

function runPy(args, timeout = 120000) {
  const bin = PY[0]
  const pre = PY.slice(1)
  const r = spawnSync(bin, [...pre, SELF, ...args], { cwd: ROOT, encoding: 'utf8', timeout })
  return assertCliRan(r, { label: 'shrink-exhibit-images.py ' + args.join(' ') })
}

// python 不可用时整组 skip 并写明理由（不是静默通过）
const pyIt = hasPy ? it : it.skip

describe('shrink-exhibit-images：受控的图片维护入口', () => {
  it('脚本在盘（取数面）', () => {
    expect(existsSync(SELF), '脚本不在 ⇒ 下面几条测不到东西').toBe(true)
  })

  it('自述运行模式：有 python 就真跑，没有就具名 skip（两者都要说出来）', () => {
    if (hasPy) expect(PY.length, '探测到 python 却空命令').toBeGreaterThan(0)
    else expect(hasPy, noPythonReason()).toBe(false)
  })

  pyIt('缺 --dry-run/--apply ⇒ rc=2 且印用法（fail-closed，不装绿）', () => {
    const r = runPy([])
    expect(r.status, '两个模式都不给却 rc=0 ⇒ 维护脚本会静默什么都不做').toBe(2)
    expect((r.stdout || '') + (r.stderr || '')).toMatch(/--dry-run|--apply/)
  })

  pyIt('--dry-run 不改盘：所有 sm/ 文件字节数与 mtime 不变', () => {
    const DIR = join(ROOT, 'public', 'images', 'sm')
    const snap = () => readdirSync(DIR).filter((f) => f.endsWith('.webp')).map((f) => { const s = statSync(join(DIR, f)); return f + ':' + s.size + ':' + s.mtimeMs })
    const before = snap()
    const r = runPy(['--dry-run'])
    expect(r.status, (r.stdout || '') + (r.stderr || '')).toBe(0)
    expect(snap(), '预演动了盘 ⇒ 这个安全档不安全').toEqual(before)
  })

  pyIt('--dry-run 的输出带可复算读数（张数 + KB）', () => {
    const r = runPy(['--dry-run'])
    const out = r.stdout || ''
    expect(out).toMatch(/\[shrink\]\s+预演\s+\d+\s+张/)
    expect(out).toMatch(/\d+\.\dKB\s*→\s*\d+\.\dKB/)
  })

  pyIt('幂等：已压过一轮后再预演，不再产生新的体积下降', () => {
    const r = runPy(['--dry-run'])
    const m = /省\s+(\d+\.\d)KB/.exec(r.stdout || '')
    expect(m, '没找到「省 XKB」读数 ⇒ 输出契约变了').not.toBeNull()
    const saved = Number(m[1])
    expect(saved, '预演还能省 ' + saved + 'KB ⇒ 上一轮没压完，或阈值被调小了').toBeLessThanOrEqual(1)
  })

})
