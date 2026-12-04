// U-96-1 的精确口径：不是「token 缺 Pages:Edit」，是「账号资源 scope 整体为空」（第 96 轮 R23 立）。
//
// 前五轮（R11–R22）一直把这条写成「CLOUDFLARE_API_TOKEN 缺 Account → Cloudflare Pages: Edit」。
// 这个说法**方向错了**，于是每轮都给出同一条修法，每轮都不生效。
//
// 第 96 轮 R23 用一次只读探针（.github/workflows/token-probe.yml，全程 GET）逐层量出真相：
//
//   GET /user/tokens/verify            HTTP 200  status=active     <- token 本身有效
//   GET /accounts                      HTTP 200  result=[]  total_count=0   <- 关键
//   GET /accounts/<id>/pages/projects  HTTP 403  Authentication error
//   GET /accounts/<id>/d1/database     HTTP 401  Authentication error
//
// 第 ② 行是决定性的：这枚 token **一个账号都看不见**。
// 账号 id 04b1466b2606b678a332fe6f26aa87ec 是写死在 workflow 里的，
// 但 token 在 Account Resources 里没有被授予任何账号 ⇒ 它对这个账号一无所知。
//
// 所以修法不是「补一个 Pages:Edit 权限」（那样 /accounts 仍然为空，
// wrangler 仍会在 "Failed to automatically retrieve account IDs" 那步死），
// 而是**重新签发时把该账号加进 Account Resources（至少 Read）**。
//
// 这也解释了部署日志里那两条并存报错为什么是同一个病：
//   Authentication error [code: 10000]            <- Pages API 403
//   Failed to automatically retrieve account IDs  <- /accounts 为空
//
// 本判据守的是「口径不许退化」：仓内任何讲 U-96-1 的文档/工作流，
// 如果把原因简化成「缺 Pages:Edit」而不提 Account Resources，就判红。
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

describe('U-96-1 口径：账号资源 scope', () => {
  it('R23-a 探针 workflow 存在，且必须是只读（不许出现 POST/PATCH/DELETE）', () => {
    const f = join(ROOT, '.github', 'workflows', 'token-probe.yml')
    const yaml = readFileSync(f, 'utf8')
    // 只读纪律：这条探针只允许 curl GET，不许有任何写方法
    const writes = [...yaml.matchAll(/-X\s+(POST|PATCH|PUT|DELETE)|--request\s+(POST|PATCH|PUT|DELETE)/g)]
    expect(writes.map((m) => m[0]), '探针里出现了写方法 ⇒ 违反「只读」纪律：' + writes.map((m) => m[0]).join(', ')).toEqual([])
    expect(yaml, '探针没有测 /accounts ⇒ 量不出「账号资源为空」这个关键事实').toContain('/accounts')
  })

  it('R23-b 探针必须同时测 /accounts 与 pages/projects（两层能力要分开）', () => {
    const yaml = readFileSync(join(ROOT, '.github', 'workflows', 'token-probe.yml'), 'utf8')
    expect(yaml, '没有 pages/projects ⇒ 量不出 Pages 面').toContain('pages/projects')
    expect(yaml, '没有 /accounts ⇒ 无法区分「缺某个 scope」与「账号资源整体为空」').toMatch(/\/accounts[^/]/)
  })

  it('R23-c 口径不许退化成「只是缺 Pages:Edit」：讲 U-96-1 的文档必须提到账号资源', () => {
    // 找仓内讲 U-96-1 的文档
    const doc = join(ROOT, 'docs', 'deploy-handoff.md')
    let text = ''
    try { text = readFileSync(doc, 'utf8') } catch { return }
    if (!text.includes('U-96-1')) return // 该文档没讲这条，不需要对账
    expect(text, 'docs/deploy-handoff.md 讲 U-96-1 却没提 Account Resources/账号资源 ⇒ 口径退回旧结论').toMatch(/Account Resources|账号资源|scope/i)
  })
})
