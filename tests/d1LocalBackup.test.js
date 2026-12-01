// 第四十七轮夹具：周备份入口 scripts/d1-local-backup.mjs 的 CLI 真跑面。
//
// 立它的实测（2026-12-01 本轮）：D1 Local Backup Weekly 自 2026-10-26 上链起六次 scheduled run 全红，
// 而每次日志原文都是同一句：
//   [d1-local-backup] BACKUP_PASSPHRASE 不在 <repo>/.dev.vars（读到 空/不存在）⇒ 拒明文落盘
// 根因不是口令漏配（仓库 secret BACKUP_PASSPHRASE 在册，2026-10-29 起），而是取数面只认磁盘：
// workflow 把口令注入成环境变量 BACKUP_PASSPHRASE（与 d1-backup.yml 同名同守卫），
// 脚本却只 readFileSync(.dev.vars) ⇒ CI 里它永远读不到 ⇒ 每周必红，且红得"看起来像设计如此"。
// 同一条链的 scripts/backup-print-data.mjs 早就写成「进程环境优先，其次 .dev.vars」，
// 本件漏抄了那一层 ⇒ 取它的口径（两处同源，不发明第三套）。
//
// 本夹具只测能离线复现的那一半（导出那一半要真 CF 凭据，不在这里跑）：
//   ① 两处都没有 ⇒ 仍然 rc=2 停在门口（fail-closed 没被"改成只读环境变量"改丢）；
//   ② 环境变量给了口令 ⇒ 不再因"缺口令"停在门口（本轮修的正是这一档）；
//   ③ 口令经环境变量传入时不得落进输出（CI 日志是公开产物）。
// 三条都走 --preflight：只验证口令门与导出通道选择，导出之前就停 ⇒ 不吃网络、不吃凭据。
// @vitest-environment node
import { describe, it, expect, afterAll } from 'vitest'
import { spawnSync } from 'node:child_process'
import { assertCliRan } from './helpers/cliLeg.js'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..')
const SELF = join(REPO, 'scripts', 'd1-local-backup.mjs')
const tmpDirs = []
afterAll(() => { for (const d of tmpDirs) rmSync(d, { recursive: true, force: true }) })
const tmp = () => { const d = mkdtempSync(join(tmpdir(), 'd1bak-')); tmpDirs.push(d); return d }

/**
 * 跑一次入口。三条清空是必须的：本机 .dev.vars 里确实有口令，
 * 不显式指一个不存在的 BACKUP_PASSPHRASE_FILE 就永远测不到"磁盘上也没有"那一档。
 */
function run({ env = {}, dir }) {
  const r = assertCliRan(spawnSync(process.execPath, [SELF, '--dir', join(dir, 'out'), '--preflight'], {
    cwd: REPO,
    encoding: 'utf8',
    timeout: 60_000,
    env: { ...process.env, BACKUP_PASSPHRASE: '', BACKUP_PASSPHRASE_FILE: join(dir, 'no-such.dev.vars'), CLOUDFLARE_API_TOKEN: '', CLOUDFLARE_ACCOUNT_ID: '', D1_DATABASE_ID: '', ...env },
  }), { label: 'd1-local-backup --preflight' })
  return { rc: r.status, out: (r.stdout || '') + (r.stderr || '') }
}

describe('d1-local-backup 口令取数面：环境变量与 .dev.vars 同权', () => {
  it('两处都没有 ⇒ rc=2 停在门口（fail-closed 不许被"只改读环境变量"改丢）', () => {
    const r = run({ dir: tmp() })
    expect(r.out).toContain('两处都没有')
    expect(r.rc).toBe(2)
  })

  it('环境变量给了口令 ⇒ 不再停在门口（本轮修的正是这一档：CI 只注环境变量）', () => {
    const r = run({ dir: tmp(), env: { BACKUP_PASSPHRASE: 'fixture-passphrase-not-a-real-secret' } })
    // 过了口令门之后走 preflight 收尾：断言误诊消失、且不再是"缺口令"那一档 rc=2
    expect(r.out).not.toContain('两处都没有')
    expect(r.out).toContain('preflight OK')
    expect(r.rc).toBe(0)
  })

  it('口令经环境变量传入时不得出现在输出里（CI 日志是公开产物）', () => {
    const secret = 'fixture-passphrase-not-a-real-secret'
    const r = run({ dir: tmp(), env: { BACKUP_PASSPHRASE: secret } })
    expect(r.out).not.toContain(secret)
  })
})
