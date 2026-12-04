// 商品图片 URL 拼装 —— 全站唯一真相源。
//
// 硬约定（与后端 / 构建脚本一致，改这里等于改全站）：
//   商品原图 800w = /images/{order}.webp
//   商品缩略图 400w = /images/sm/{order}.webp
// 站点根即域名根（github.io 为用户页仓库），故使用根绝对路径是安全的。
//
// 此前这段拼装在 ProductCard / ProductsTab / ProductGallery / ProductDetailPage
// 四处各写了一遍，导致「加了 sm 缩略图后只有 2 个文件接上 srcSet」的漏改。

/** order 可能由后端回传 number 或 string（D1），统一归一化为可比较的字符串 */
function normalizeOrder(order?: number | string | null): string | null {
  if (order === undefined || order === null) return null
  const s = String(order).trim()
  return s === '' ? null : s
}

/** 商品原图（800w）；order 缺失返回 null（调用方据此渲染占位图） */
export function productImageUrl(order?: number | string | null): string | null {
  const o = normalizeOrder(order)
  return o ? `/images/${o}.webp` : null
}

/** 商品缩略图（400w，列表场景优先用它省流量） */
export function productThumbUrl(order?: number | string | null): string | null {
  const o = normalizeOrder(order)
  return o ? `/images/sm/${o}.webp` : null
}

/**
 * 响应式 srcSet：小图 + 原图 800w。缺任一张时返回 undefined，避免浏览器选中不存在的候选图。
 *
 * ⚠️ 小图的宽度描述符**随图片而异**（第 96 轮 R4/R5 实测）：`sm/` 里既有 400px 的
 * （早期生成、体积已够小）也有 320px 的（R4 缩边压过的 32 张）。srcset 第二列是
 * **真实像素宽**，不是名义档位 —— 写死 `400w` 会让浏览器对 320px 的图按 400 算密度，
 * 在 DPR2 的 240px 卡上误判「够用」，实际拿到被放大 25% 的模糊图。
 * 档位由 scripts/shrink-exhibit-images.py 压制时决定；宽度声明 ⇄ 磁盘真实宽度
 * 的双向对账在 tests/productImageSrcSet.test.js（漏登记会判红 —— 刻意如此，
 * srcset 描述符写错比不写更糟）。
 *
 * ⚠️ 测量陷阱（第 96 轮 R31/R32 实测，别再踩）：
 * 对 srcset 的宽度描述符候选，Chrome 的 `img.naturalWidth` **返回的是密度校正后的值**，
 * 不是文件真实像素宽。实测同一条 URL：
 *   /images/mid/9.webp  独立 new Image() 加载 => 520px（真值）
 *   页面内 img.naturalWidth        => 163px（520 / 3.19，按 DPR3 与 sizes 折算）
 * 于是「DPR3 下 naturalWidth 只有 163 ⇒ 图被放大了 3 倍 ⇒ 糊」是一个**假结论**。
 * 真相要用「选中了哪个档」来判：实测（serviceWorkers:'block'，390x844）
 *   DPR1 -> sm/400w（槽位 172，400 ≥ 172）
 *   DPR2 -> sm/400w（槽位 172，需 344，400 ≥ 344）
 *   DPR3 -> mid/520w（槽位 172，需 516，520 ≥ 516）
 * 三档都对。判断图片清晰度请看 currentSrc 的档位与 sizes，**不要看 naturalWidth**。
 */
const SHRUNK_320 = new Set<number>([
  5, 19, 20, 26, 29, 30, 31, 32, 34, 38,
  39, 40, 45, 46, 47, 48, 50, 51, 52, 56,
  57, 58, 59, 61, 63, 64, 66, 67, 68, 69,
  71, 72,
])

/** 小图在磁盘上的真实宽度（px）：320 = R4 缩边档，400 = 早期档 */
export function productThumbWidth(order?: number | string | null): 320 | 400 {
  const o = normalizeOrder(order)
  return o && SHRUNK_320.has(Number(o)) ? 320 : 400
}

/** 中档图（520w）：商品卡在 DPR2/DPR3 手机上的正确档位 */
export function productMidUrl(order?: number | string | null): string | null {
  const o = normalizeOrder(order)
  return o ? `/images/mid/${o}.webp` : null
}

/**
 * 响应式 srcSet：小图（320/400w 按真实宽度）+ **中档 520w** + 原图 800w。
 *
 * 为什么要中间那档（第 96 轮 R5 一手实测）：商品卡在 390px 屏是 170px 宽，
 * DPR3 需要 510px。只有 400w 与 800w 两档时，浏览器只能跨到 800w ——
 * 平均 51.2KB、最大 137KB，而 170px 的卡根本用不上 800px。
 * 72 张 800w 缩到 520px 实测平均 51.2KB → 26.4KB（省 48%）。
 *
 * 缺任一张时返回 undefined，避免浏览器选中不存在的候选图。
 */
export function productSrcSet(order?: number | string | null): string | undefined {
  const thumb = productThumbUrl(order)
  const mid = productMidUrl(order)
  const full = productImageUrl(order)
  if (!thumb || !mid || !full) return undefined
  return `${thumb} ${productThumbWidth(order)}w, ${mid} 520w, ${full} 800w`
}
