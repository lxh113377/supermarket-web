// AI 导购规则引擎的两侧一致性守卫（第 96 轮 R12）。
//
// 背景：后端 `functions/lib/dify.js` 有 ruleAssistantReply（FAQ + 热销推荐），
// 前端 `src/utils/assistant-rule.ts` 是为了「演示模式没有后端」而补的同一套规则。
// 两份规则**必然**会漂 —— 除非有判据盯着。
//
// 为什么不抽共享模块：functions/ 是纯 .js（Cloudflare Pages Functions 运行时）、
// src/ 是 .ts，构建面与模块系统都不同。先锁一致性，等真需要时再抽。
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { RULE_FAQ, ruleReply } from '../src/utils/assistant-rule'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const BACKEND = join(ROOT, 'functions', 'lib', 'dify.js')

/** 从后端源码里把 RULE_FAQ 的 match 关键词列表抽出来（不执行后端模块）。 */
function backendKeywords() {
  const src = readFileSync(BACKEND, 'utf8')
  const block = /const RULE_FAQ = \[([\s\S]*?)\n\]/.exec(src)
  if (!block) return null
  return [...block[1].matchAll(/match:\s*\[([^\]]*)\]/g)].map((m) =>
    m[1].split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean),
  )
}

describe('AI 导购规则：前后端两份不许各自漂', () => {
  it('P1 取数面：两侧都能读出规则（读不出说明解析器或源码结构变了）', () => {
    const be = backendKeywords()
    expect(be, '后端 RULE_FAQ 解析失败 ⇒ 本判据在测空气').not.toBeNull()
    expect(be.length, '后端规则条数异常').toBeGreaterThanOrEqual(5)
    expect(RULE_FAQ.length, '前端规则条数异常').toBeGreaterThanOrEqual(5)
  })

  it('P2 条数与顺序一致（顺序决定命中优先级：起送必须排在配送前）', () => {
    const be = backendKeywords()
    expect(RULE_FAQ.length, '条数不一致 ⇒ 有一侧漏了规则').toBe(be.length)
    for (let i = 0; i < be.length; i++) {
      expect(RULE_FAQ[i].match, '第 ' + (i + 1) + ' 条关键词与后端不一致').toEqual(be[i])
    }
  })

  it('P3 命中顺序：起送类问句必须落在 min-delivery 而不是 delivery', () => {
    // 2026-10-22 老大立过这条规：否则「不满六元配送吗」会答偏
    expect(ruleReply('不满六元配送吗').matched).toBe('min-delivery')
    expect(ruleReply('多久能送到').matched).toBe('delivery')
  })

  it('P4 每条规则都能独立命中（关键词自洽）', () => {
    for (const item of RULE_FAQ) {
      const q = item.match[0]
      expect(ruleReply(q + '？').matched, '规则 ' + item.key + ' 的关键词命中不到自己').toBe(item.key)
    }
  })

  it('P5 兜底：无关问题给引导而不是空串', () => {
    const r = ruleReply('今天天气怎么样');
    expect(r.matched).toBe('fallback')
    expect(r.content.length, '兜底回复是空的 ⇒ 用户得不到任何回应').toBeGreaterThan(10)
  })
})
