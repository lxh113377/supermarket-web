import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertCliRan } from './helpers/cliLeg.js'
import { findPython, noPythonReason } from './helpers/python.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SELF = join(ROOT, 'scripts', 'gen-mid-images.py')
const PY = findPython()
const hasPy = PY.length > 0

function runPy(args, timeout = 120000) {
  const bin = PY[0]
  const pre = PY.slice(1)
  const r = spawnSync(bin, [...pre, SELF, ...args], { cwd: ROOT, encoding: 'utf8', timeout })
  return assertCliRan(r, { label: 'gen-mid-images.py ' + args.join(' ') })
}

// python 不可用时整组 skip 并写明理由（不是静默通过）
const pyIt = hasPy ? it : it.skip

describe('gen-mid-images：中档图生成入口', () => {
  it('脚本在盘（取数面）', () => {
    expect(existsSync(SELF), '脚本不在 ⇒ 下面几条测不到东西').toBe(true)
  })

  it('自述运行模式：有 python 就真跑，没有就具名 skip（两者都要说出来）', () => {
    if (hasPy) expect(PY.length, '探测到 python 却空命令').toBeGreaterThan(0)
    else expect(hasPy, noPythonReason()).toBe(false)
  })

  pyIt('缺 --dry-run/--apply ⇒ rc=2 且印用法（fail-closed）', () => {
    const r = runPy([])
    expect(r.status, '两个模式都不给却 rc=0 ⇒ 会静默什么都不做').toBe(2)
    expect((r.stdout || '') + (r.stderr || '')).toMatch(/--dry-run|--apply/)
  })

  pyIt('--dry-run 不改盘：mid/ 全部文件的 size+mtime 不变', () => {
    const MID = join(ROOT, 'public', 'images', 'mid')
    const snap = () => readdirSync(MID).filter((f) => f.endsWith('.webp')).map((f) => { const s = statSync(join(MID, f)); return f + ':' + s.size + ':' + s.mtimeMs })
    const before = snap()
    const r = runPy(['--dry-run'])
    expect(r.status, (r.stdout || '') + (r.stderr || '')).toBe(0)
    expect(snap(), '预演动了盘 ⇒ 这个安全档不安全').toEqual(before)
  })

  pyIt('幂等：产物已齐时再预演，生成 0 张、跳过全部', () => {
    const r = runPy(['--dry-run'])
    const out = r.stdout || ''
    const m = /预演\s+(\d+)\s+张（跳过\s+(\d+)）/.exec(out)
    expect(m, '没找到预演汇总行 ⇒ 输出契约变了').not.toBeNull()
    expect(Number(m[1]), '已齐却又报 ' + m[1] + ' 张待生成 ⇒ 幂等保护失效').toBe(0)
    expect(Number(m[2]), '跳过数应等于产物总数').toBeGreaterThan(60)
  })

})
