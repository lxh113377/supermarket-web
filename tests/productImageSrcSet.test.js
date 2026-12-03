// srcset 宽度描述符 ⇄ 磁盘真实宽度 的双向对账（第 96 轮 R5）。
//
// 为什么要有这条：第 96 轮 R4 把 32 张 sm/ 从 400px 缩到 320px，但 srcset 仍写死 `400w`。
// srcset 第二列是**真实像素宽**，写错会让浏览器按错密度选图：
// DPR2 的 240px 商品卡需要 480px，浏览器看 `400w` 觉得「差一点」可能升到 800w（多下 3 倍），
// 也可能觉得「够用」拿 320px（放大 25% 变糊）。两种都不对。
//
// 判据三腿：
//   W1 表里的 order 在磁盘上确实是 320px（不能瞎登记）
//   W2 磁盘上是 320px 的 order 全在表里（不能漏登记）
//   W3 productSrcSet 输出的描述符与真实宽度一致
import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { productSrcSet, productThumbWidth } from '../src/utils/images'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SM = join(ROOT, 'public', 'images', 'sm')

/** 读 WebP 的像素宽：header 第 26-29 字节（VP8X/VP8/VP8L 之外的简单口径下用 PIL 更稳，
 *  但单测里不想拉 python ⇒ 用 Node 解析 RIFF/VP8 头。 */
function webpWidth(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null
  const fourcc = buf.toString('ascii', 12, 16)
  if (fourcc === 'VP8X') return 1 + buf.readUIntLE(24, 3)
  if (fourcc === 'VP8 ') {
    // lossy: frame tag(3) + 3字节起始码 + 2字节宽(14bit)
    const off = 26
    return buf.readUInt16LE(off) & 0x3fff
  }
  if (fourcc === 'VP8L') {
    const bits = buf.readUInt32LE(21)
    return (bits & 0x3fff) + 1
  }
  return null
}

function diskWidths() {
  const map = new Map()
  for (const f of readdirSync(SM)) {
    if (!f.endsWith('.webp')) continue
    const n = Number(f.replace('.webp', ''))
    if (!Number.isFinite(n)) continue
    const w = webpWidth(readFileSync(join(SM, f)))
    if (w) map.set(n, w)
  }
  return map
}

describe('srcset 宽度描述符 ⇄ 磁盘真实宽度', () => {
  it('W0 取数面：能读出至少 60 张 sm/ 的宽度', () => {
    const map = diskWidths()
    expect(map.size, '解析不出宽度 ⇒ 判据在测空气').toBeGreaterThan(60)
    const widths = new Set([...map.values()])
    expect([...widths].every((w) => w === 320 || w === 400), '出现了意料外的宽度档：' + [...widths].join(',')).toBe(true)
  })

  it('W1 表里登记的 order 在磁盘上确实是 320px（不能瞎登记）', () => {
    const map = diskWidths()
    const wrong = []
    for (const [n, w] of map) {
      const declared = productThumbWidth(n)
      if (declared === 320 && w !== 320) wrong.push(n + ' 声明320 实际' + w)
    }
    expect(wrong, '声明 320 但磁盘不是 320 ⇒ 浏览器会拿错图').toEqual([])
  })

  it('W2 磁盘上是 320px 的 order 全在表里（不能漏登记）', () => {
    const map = diskWidths()
    const missed = []
    for (const [n, w] of map) {
      if (w === 320 && productThumbWidth(n) !== 320) missed.push(n)
    }
    expect(missed, '这些图已是 320px 却没登记 ⇒ srcset 会谎报 400w：' + missed.join(',')).toEqual([])
  })

  it('W3 productSrcSet 的描述符与真实宽度一致', () => {
    const map = diskWidths()
    const bad = []
    for (const [n, w] of map) {
      const s = productSrcSet(n)
      if (!s) { bad.push(n + ' srcset 为空'); continue }
      if (!s.endsWith(', /images/' + n + '.webp 800w')) bad.push(n + ' 原图档不对: ' + s)
      if (!s.startsWith('/images/sm/' + n + '.webp ' + w + 'w')) bad.push(n + ' 小图档声明错: ' + s)
      if (!s.includes('/images/mid/' + n + '.webp 520w')) bad.push(n + ' 缺中档 520w: ' + s)
    }
    expect(bad, bad.join(' | ')).toEqual([])
  })

  it('W4 边界：order 缺失/空串返回 undefined（不编一个候选出来）', () => {
    expect(productSrcSet(undefined)).toBeUndefined()
    expect(productSrcSet(null)).toBeUndefined()
    expect(productSrcSet('')).toBeUndefined()
  })
  it('W5 中档图覆盖：每个有 800w 的 order 都要有 mid/520w（否则 srcset 指向不存在的文件）', () => {
    const full = new Set(readdirSync(join(ROOT, 'public', 'images')).filter((f) => /^\d+\.webp$/.test(f)).map((f) => Number(f.replace('.webp', ''))))
    const mid = new Set(readdirSync(join(ROOT, 'public', 'images', 'mid')).filter((f) => /^\d+\.webp$/.test(f)).map((f) => Number(f.replace('.webp', ''))))
    const missing = [...full].filter((n) => !mid.has(n))
    expect(missing, '这些 order 没有 mid/520w ⇒ srcset 的 520w 候选是 404：' + missing.join(',')).toEqual([])
  })

  it('W6 中档图真的比原图小（否则加这档没意义）', () => {
    const files = readdirSync(join(ROOT, 'public', 'images', 'mid')).filter((f) => f.endsWith('.webp'))
    expect(files.length).toBeGreaterThan(60)
    let midTotal = 0; let fullTotal = 0; let n = 0
    for (const f of files) {
      const fullPath = join(ROOT, 'public', 'images', f)
      if (!existsSync(fullPath)) continue
      midTotal += statSync(join(ROOT, 'public', 'images', 'mid', f)).size
      fullTotal += statSync(fullPath).size
      n++
    }
    expect(n).toBeGreaterThan(60)
    expect(midTotal / fullTotal, '中档合计没有明显小于原图 ⇒ 这档白加了').toBeLessThan(0.65)
  })
})
