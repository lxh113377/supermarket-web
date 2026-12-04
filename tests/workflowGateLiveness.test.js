// 判据必须真的会执行：workflow 的触发条件不许把它锁死（第 96 轮 R22 立）。
//
// 一手动因：release-parity.yml 的原条件是
//   if: github.event.workflow_run.conclusion == 'success'
// 理由是「CI 没绿时两端本就可能不一致，报警会淹掉真信号」。
//
// 这个理由本身对，但它漏了一个结构事实：
// CI 的 deploy job 自 2026-11-30 起因 CLOUDFLARE_API_TOKEN 权限失效而**恒失败**，
// 于是 CI 的 conclusion 永远不是 success ⇒ release-parity **恒 skipped**。
//
// 实测最近五次运行：全部 skipped，**一次都没真跑过**。
//
// 一个永远不执行的判据比没有判据更糟：它让人以为这件事有人管。
// 本地手动跑 verify:parity（带 PARITY_AFTER_TS）立刻暴露真相：
//   pages.dev    指纹 sm-v1796051765517  bundle=index-YVqgQwkd.js
//   github.io    指纹 sm-v1796355875955  bundle=index-BaNmOJL0.js
//   相差 5069 分钟（84 小时）=> 半发布，pages.dev 落后近 4 天。
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const WF = join(ROOT, '.github', 'workflows', 'release-parity.yml')

/** 取出 workflow 的 job 级 if 条件（允许注释行插在中间） */
export function jobIfCondition(yaml) {
  const lines = yaml.split('\n')
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^\s{4}if:\s*(.+)$/.exec(lines[i])
    if (m) return m[1].trim()
  }
  return null
}

describe('判据执行面：workflow 不许把自己锁死', () => {
  it('R22-a release-parity 的 if 条件不许要求 CI conclusion == success', () => {
    const cond = jobIfCondition(readFileSync(WF, 'utf8'))
    expect(cond, '找不到 job 级 if ⇒ 本判据在读空气').not.toBeNull()
    // 这正是 R22 修掉的那个形态：deploy 恒失败 => 永远不是 success => 永远 skipped
    expect(cond, 'condition 又要求 conclusion == success ⇒ CI deploy 恒失败时本判据永远不跑（R22 的病）')
      .not.toMatch(/conclusion\s*==\s*'success'/)
  })

  it('R22-b release-parity 必须仍然挂在 CI 完成事件上（不能为了能跑而断掉触发）', () => {
    const yaml = readFileSync(WF, 'utf8')
    expect(yaml, 'workflow_run 触发器没了 ⇒ 本判据再也不会自动跑').toContain('workflow_run')
    expect(yaml, 'workflow_dispatch 兜底没了 ⇒ 出问题时没法手动核').toContain('workflow_dispatch')
  })

  it('R22-c 反向：condition 里仍要有排除 cancelled 的分支（取消的运行没有产物可比）', () => {
    const cond = jobIfCondition(readFileSync(WF, 'utf8'))
    expect(cond, '没有排除 cancelled ⇒ 被取消的运行也会触发核对，制造噪声').toContain('cancelled')
  })
})
