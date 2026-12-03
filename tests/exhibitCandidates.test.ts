// 展台候选池的守卫（第 96 轮 R8）。
//
// 这份清单是构建期生成的静态常量。判据要在**两条腿上都有牙**：
//   ① 清单与磁盘现状一致（有人换了图却没重生 ⇒ 首屏可能又抽到 66KB 的大图）
//   ② 清单里的每张图确实不超过阈值（生成器自己的口径不许漂）
import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertCliRan } from './helpers/cliLeg.js'
import { EXHIBIT_CANDIDATES } from '../src/data/exhibit-candidates'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SELF = join(ROOT, 'scripts', 'gen-exhibit-candidates.mjs')
const MAX_BYTES = 30 * 1024

function imgBytes(order) {
  for (const dir of ['mid', 'sm']) {
    const p = join(ROOT, 'public', 'images', dir, order + '.webp')
    if (existsSync(p)) return statSync(p).size
  }
  return null
}

describe('展台候选池：收窄范围但保留随机', () => {
  it('E1 取数面：候选至少 3 个（凑得出三件），且都是数字 order', () => {
    expect(EXHIBIT_CANDIDATES.length, '候选 < 3 ⇒ 展台凑不出三件').toBeGreaterThanOrEqual(3)
    expect(EXHIBIT_CANDIDATES.every((n) => Number.isInteger(n) && n > 0)).toBe(true)
    expect(new Set(EXHIBIT_CANDIDATES).size, '候选有重复').toBe(EXHIBIT_CANDIDATES.length)
  })

  it('E2 每条候选的图都在盘上且不超过阈值', () => {
    const bad = []
    for (const o of EXHIBIT_CANDIDATES) {
      const b = imgBytes(o)
      if (b === null) bad.push(o + ' 无图')
      else if (b > MAX_BYTES) bad.push(o + '=' + Math.round(b / 1024) + 'KB 超阈值')
    }
    expect(bad, '候选里有超阈值/缺图的项：' + bad.join(', ')).toEqual([])
  })

  it('E3 随机性仍在：候选 > 3 个（否则开屏永远同一组，随机体验丢了）', () => {
    expect(EXHIBIT_CANDIDATES.length, '候选只有 3 个 ⇒ 每次开屏都是同一组，随机体验丧失').toBeGreaterThan(3)
  })

  it('E4 清单与磁盘现状一致（换了图没重生 ⇒ 判红）', () => {
    const r = assertCliRan(
      spawnSync(process.execPath, [SELF, '--check'], { cwd: ROOT, encoding: 'utf8', timeout: 90000 }),
      { label: 'gen-exhibit-candidates --check' },
    )
    expect(r.status, (r.stdout || '') + (r.stderr || '')).toBe(0)
  })
})
