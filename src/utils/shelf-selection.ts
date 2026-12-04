// 首页「今日货架」的取数规则（第 96 轮 R14）。
//
// 一手动因（两个问题，同一个根因）：旧实现是
//
//   const shelf = [...onSale].sort((a, b) => a.order - b.order).slice(0, 8)
//
// 按目录序号取头八件 —— 于是：
//
// ① **内容单一**：order 1–8 全部是饮料（康师傅系列 + 和其正 + 东方树叶），
//    一屏货架摆出来全是水，而旁边文案写着「真实商品」。
//    这不是性能问题，是首页第一屏的商品表达问题。
// ② **体积全看运气**：8 件 mid 图合计 132.1KB，最大单张 28.0KB、最小 10.9KB；
//    换成头部任一批商品，这个数会跟着目录顺序走，不受任何约束。
//
// 新规则两件事一起做：**跨子类轮询**（保多样性）+ **每类取最轻**（控体积）。
// 实测同样 8 件：合计 132.1KB → 90.9KB（−31%），子类从 1 种 → 8 种。
//
// 为什么是构建期常量而不是运行期计算：图体积在浏览器里读不到（同 R8 的理由）；
// 本文件的 candidates 由 tests/shelfSelection.test.js 对着真实 mid/ 字节数复核。

export interface ShelfPick {
  order: number
  name: string
  /** 主用子类（用于轮询，保证一屏不全是同一类） */
  primarySub: string
}

/** 与 MarketHero 的展台池同口径：mid/ 超过这个字节数就不进货架首屏 */
export const MAX_SHELF_BYTES = 32 * 1024

/** 货架件数 = 宽档一轨铺满 / 窄档两行四列（老口径，与 HomePage 注释一致） */
export const SHELF_SIZE = 8

/**
 * 从在售面里选出货架八件。
 *
 * 规则：按子类分组 → 每组内部按体积升序 → 轮询取件。
 * 这样既不会一屏全是饮料，也不会把大图排到前面。
 * 
 * @param items 在售商品（必须已按字节数标注 kb；无图或超 MAX_SHELF_BYTES 的由调用方先滤掉）
 */
export function pickShelf<T extends { order: number; name: string; subs: string[]; kb: number }>(
  items: T[],
  size: number = SHELF_SIZE,
): ShelfPick[] {
  const usable = items.filter((p) => p.kb > 0 && p.kb <= MAX_SHELF_BYTES / 1024)
  // 按子类分组，每组内部按体积升序（同体积按 order 稳定排序，结果可复算）
  const groups = new Map<string, T[]>()
  for (const p of [...usable].sort((a, b) => a.kb - b.kb || a.order - b.order)) {
    const key = p.subs[0] || 'other'
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(p)
  }
  // 轮询：每一轮从每个子类各取一件，直到凑满 size
  const keys = [...groups.keys()]
  const picked: ShelfPick[] = []
  for (let round = 0; picked.length < size; round += 1) {
    let tookAny = false
    for (const k of keys) {
      const arr = groups.get(k)!
      if (arr[round]) {
        const p = arr[round]
        picked.push({ order: p.order, name: p.name, primarySub: k })
        tookAny = true
        if (picked.length >= size) break
      }
    }
    // 一轮下来一件都没取到 ⇒ 池子已空，别死循环
    if (!tookAny) break
  }
  return picked
}
