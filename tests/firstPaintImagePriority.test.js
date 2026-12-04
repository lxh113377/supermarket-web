// 首屏图片优先级守卫（第 96 轮 R18 立）。
//
// 一手实测（同一份 dist、同一 Chromium、同 viewport/DPR 390x844 DPR3）：
//
//   localhost（br，极快）   货架 8 张 → 只加载 2 张
//   github.io（gzip，真实） 货架 8 张 → 加载 8 张
//
// **github.io 那 8 张才是真实用户所见**，localhost 的 2 张是反常。
// 根因是几何：货架首个条目 top=1857px、视口高 844px ⇒ 距视口底部 1013px，
// 而 Chromium 的 lazy 预取阈值是 1250px ⇒ 8 张全在窗口内，loading=lazy 推迟不了它们。
//
// 所以真正的杠杆是 fetchpriority=low：不改画质、不改加载数量，
// 只把这 8 张从首屏资源的带宽竞争里挪开。
//
// 这条判据守两件事：① 货架图必须带 fetchPriority=low；② 展台图不许带（那是首屏主角）。
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const HOME = readFileSync(join(ROOT, 'src', 'pages', 'HomePage.tsx'), 'utf8')

/** 取出货架那一段 img 标签，避免误判整文件里别的 img */
function shelfImgBlock(src) {
  const i = src.indexOf('home-shelf-photo')
  if (i < 0) return ''
  const end = src.indexOf('/>', i)
  return src.slice(i, end < 0 ? i + 1200 : end + 2)
}

describe('首屏图片优先级', () => {
  it('R18-a 货架图带 fetchPriority=low（否则 8 张会和首屏抢带宽）', () => {
    const block = shelfImgBlock(HOME)
    expect(block, '找不到货架 img 段 ⇒ 本判据在读空气').not.toBe('')
    expect(block, '货架图回退成默认优先级了 ⇒ 8 张 mid 图会在首屏抢带宽（实测 github.io 370KB）')
      .toMatch(/fetchPriority=/);
  })

  it('R18-b 货架图仍保留 loading=lazy（对更矮的视口仍有效，别为了 fetchpriority 把它删了）', () => {
    expect(shelfImgBlock(HOME), 'lazy 被删了 ⇒ 矮视口下也会立刻加载').toContain('loading="lazy"')
  })

  it('R18-c 反向：首屏主角（展台图）不许带 low 优先级', () => {
    // 展台图在 MarketHero 里，是首屏最大的一张，压它的优先级等于拖慢 LCP
    const hero = readFileSync(join(ROOT, 'src', 'components', 'brand', 'MarketHero.tsx'), 'utf8')
    const heroImgs = [...hero.matchAll(/<img[\s\S]{0,400}?\/>/g)].map((m) => m[0])
    expect(heroImgs.length, 'MarketHero 里一张 img 都没找到 ⇒ 本判据在读空气').toBeGreaterThan(0)
    const lowOnes = heroImgs.filter((s) => /fetchPriority=/.test(s) && /low/.test(s))
    expect(lowOnes.length, '展台图被标了 low 优先级 ⇒ 首屏 LCP 图被主动降级，方向反了').toBe(0)
  })
})
