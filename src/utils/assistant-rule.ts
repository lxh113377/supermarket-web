// AI 导购的**本地规则引擎**（第 96 轮 R12）。
//
// 一手动因：`AssistantPage.send()` 无条件下走 `publicCall('aiChat')`，**没有演示模式分支**。
// e2e 跑在演示模式（无 VITE_CB_API_BASE）⇒ 请求必然失败 ⇒ catch 里回
// 「网络开小差了，请检查网络后重试」。实测（真浏览器）：
//
//   +500ms log="...有什么零食\n网络开小差了，请检查网络后重试重试"
//
// 也就是说：**演示模式下 AI 导购完全不可用**。这不是测试环境特例 ——
// 任何没配后端的部署（本地开发、纯静态预览、github.io 那份顾客端）都是这个状态。
//
// 为什么不在前端写一份新的规则库：后端 `functions/lib/dify.js` 的 `ruleAssistantReply`
// 已经有一套完整 FAQ（营业/起送/配送/支付/退换 + 兜底引导）。这里**逐条照抄文案**，
// 由 tests/assistantRuleParity.test.js 双向对账两侧关键词与答案，防止它们各自漂。
// 理想做法是把 FAQ 抽成共享模块，但 functions/ 是 .js、src/ 是 .ts，构建面不同；
// 先用判据锁住一致性，等真需要时再抽。

import { products } from '../data/products-seed'
import { MIN_DELIVERY_AMOUNT } from '../data/deliveryLimits'

export interface RuleReply {
  content: string
  /** 命中的规则 key（便于测试与排障）；兜底为 'fallback' */
  matched: string
}

const RULE_HOURS = '工作日 17:37-23:00'

/** 与 functions/lib/dify.js 的 RULE_FAQ 逐条对应（顺序也要一致：起送必须排在配送前） */
const RULE_FAQ: Array<{ key: string; match: string[]; answer: string }> = [
  { key: 'hours', match: ['营业', '开门', '时间', '关门'], answer: `本店营业时间 ${RULE_HOURS}，周末照常营业。` },
  {
    key: 'min-delivery',
    match: ['起送', '起订', '不满', '最低', '门槛', '六元', '6元'],
    answer: `本店有起送门槛：商品总价 ¥${MIN_DELIVERY_AMOUNT.toFixed(2)} 起送，不满则不配送。再加一两件小零食就凑够了～`,
  },
  {
    key: 'delivery',
    match: ['配送', '送到', '多久', '送货'],
    answer: `下单后我们会尽快安排配送，一般在当轮配送时段内送达宿舍楼下，请保持手机畅通接收取餐通知。另请注意：商品总价需满 ¥${MIN_DELIVERY_AMOUNT.toFixed(2)} 才配送。`,
  },
  {
    key: 'payment',
    match: ['支付', '付款', '微信', '支付宝', '怎么付'],
    answer: '支持微信支付与支付宝，下单页选择支付方式，按提示扫码或确认支付即可；付款后订单自动进入配送队列。',
  },
  {
    key: 'after-sale',
    match: ['退', '换', '错', '少', '漏'],
    answer: '收到商品如有少件/错件/质量问题，可在订单页提交售后或联系客服，我们会尽快处理退换。',
  },
]

/** 热销推荐：与后端 suggest() 同口径（取前 3 件在售商品的名称） */
function suggest(): string {
  const picks = products.filter((p) => p.enabled !== false).slice(0, 3).map((p) => p.name).join('、')
  return picks ? `当前热销：${picks}，也可以直接去商品页选购～` : ''
}

/**
 * 规则版导购回复。命中 FAQ 就答 FAQ，否则给引导 + 热销。
 * 与后端 ruleAssistantReply 的行为保持一致：答案与推荐之间用空行分隔。
 */
export function ruleReply(question: string): RuleReply {
  const q = String(question || '')
  for (const item of RULE_FAQ) {
    if (item.match.some((kw) => q.includes(kw))) {
      return { content: [item.answer, suggest()].filter(Boolean).join('\n\n'), matched: item.key }
    }
  }
  return {
    content: [`可以咨询商品、营业时间（${RULE_HOURS}）、配送与支付等问题。`, suggest()].filter(Boolean).join('\n\n'),
    matched: 'fallback',
  }
}

export { RULE_HOURS, RULE_FAQ }
