// 自动生成，勿手改（scripts/gen-exhibit-candidates.mjs）
//
// 首页「今日货架」八件：跨子类轮询 + 每类取最轻。
// 旧实现按 order 升序取头八件 —— order 1-8 全是饮料（内容单一），
// 且 mid 图合计 132.1KB 不受任何约束。新规则实测 90.9KB / 8 个子类。
// 规则实现与判据见 src/utils/shelf-selection.ts、tests/shelfSelection.test.js。

export const SHELF_ORDERS: readonly number[] = [
  10, 27, 17, 3, 35, 15, 13, 49,
]
