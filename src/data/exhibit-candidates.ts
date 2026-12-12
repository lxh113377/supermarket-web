// 自动生成，勿手改（scripts/gen-exhibit-candidates.mjs）
//
// 首屏展台「今日三件」的候选池：只含 mid/ 体积 <= MAX_EXHIBIT_BYTES 的商品。
// 为什么要这份清单：池子里图体积差 5.5 倍（12.0-66.3KB），随机抽到哪张
// 直接决定首屏图成本（P90 比 P50 多 69%）。收窄候选池 = 保留随机体验、砍掉尾部成本。
// 改阈值后重跑生成器，并复跑 tests/exhibitCandidates.test.ts。

export const EXHIBIT_CANDIDATES: readonly number[] = [
  31, 33, 35, 36, 37, 40, 41, 42, 43, 44, 64,
]
