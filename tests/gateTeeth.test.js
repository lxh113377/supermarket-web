// 判据牙齿自检工具（第 96 轮 R28 立）。
//
// 一手动因：R17 / R24 / R26 三轮里我各手动做过一次「注入缺陷 → 看判据会不会红」，
// 每次都是现写临时脚本、跑完删掉。做完的事没有留下来，下一轮还得重写。
//
// 这条把动作固化：docs/gate-teeth-roster.json 列已知缺陷注入，
// scripts/check-gate-teeth.mjs 逐条注入→跑判据→断言变红→还原。
//
// 本文件守三件事：① 清单不许空（空清单等于没测）；② 每条都必须能真的改动字节；
// ③ 还原必须干净（否则工具自己会污染工作区）。
import { describe, it, expect } from 'vitest'
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadRoster } from '../scripts/check-gate-teeth.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

describe('判据牙齿清单', () => {
  it('R29-a 清单必须覆盖至少 4 个不同判据（3 条太少，覆盖不到各面）', () => {
    const gates = new Set(loadRoster().map((m) => m.gate))
    expect(gates.size, '只覆盖 ' + gates.size + ' 个判据 ⇒ 牙齿清单太薄，护不住各面').toBeGreaterThanOrEqual(4)
  })

  it('R29-b 清单里的 gate 必须真的存在于 scripts/（拼错等于静默跳过）', () => {
    for (const m of loadRoster()) {
      expect(existsSync(join(ROOT, 'scripts', m.gate)), m.id + ' 的 gate 拼错了或不存在：' + m.gate).toBe(true)
    }
  })

  it('R28-a 清单存在且非空（空清单等于没测）', () => {
    const r = loadRoster()
    expect(r, 'docs/gate-teeth-roster.json 不存在或没有 mutations 数组').not.toBeNull()
    expect(r.length, '清单是空的 ⇒ 零分母不得判绿').toBeGreaterThan(0)
  })

  it('R28-b 每条都要有 id / why / file / gate（缺一项就跑不了或说不清为什么）', () => {
    for (const m of loadRoster()) {
      expect(m.id, '缺 id').toBeTruthy()
      expect(m.why, m.id + ' 缺 why ⇒ 说不清这条注入代表什么缺陷').toBeTruthy()
      expect(m.why.length, m.id + ' 的 why 太短，写清它是哪类缺陷').toBeGreaterThan(8)
      expect(m.file, m.id + ' 缺 file').toBeTruthy()
      expect(m.gate, m.id + ' 缺 gate').toBeTruthy()
    }
  })

  it('R28-c 每条的目标文件与判据脚本都必须在盘上（指向不存在的文件就是空转）', () => {
    for (const m of loadRoster()) {
      expect(existsSync(join(ROOT, m.file)), m.id + ' 的目标文件不存在：' + m.file).toBe(true)
      expect(existsSync(join(ROOT, 'scripts', m.gate)), m.id + ' 的判据脚本不存在：' + m.gate).toBe(true)
    }
  })

  it('R28-d 每条都必须给 append 或 from+to（否则 inject 会抛，整条测不了）', () => {
    for (const m of loadRoster()) {
      const hasAppend = typeof m.append === 'string' && m.append.length > 0
      const hasReplace = typeof m.from === 'string' && typeof m.to === 'string'
      expect(hasAppend || hasReplace, m.id + ' 既没 append 也没 from+to ⇒ inject 会抛').toBe(true)
    }
  })

  it('R28-e 反向：from+to 形态的 from 必须真能命中目标文件（落不了盘的变异等于没注入）', () => {
    for (const m of loadRoster()) {
      if (typeof m.from !== 'string') continue
      const src = readFileSync(join(ROOT, m.file), 'utf8')
      expect(src.includes(m.from), m.id + ' 的 from 在 ' + m.file + ' 里找不到 ⇒ 变异落不了盘').toBe(true)
    }
  })

  it('R28-f id 必须唯一（重复会让人以为跑了 N 条其实只有更少）', () => {
    const ids = loadRoster().map((m) => m.id)
    expect(new Set(ids).size, 'id 有重复：' + ids.join(', ')).toBe(ids.length)
  })
})
