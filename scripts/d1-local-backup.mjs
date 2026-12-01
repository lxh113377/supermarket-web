#!/usr/bin/env node
// @probe-safe: 骨架实测 rc=2 / 0s（口令两处都取不到即在首次导出调用前 bail，fail-closed 不产明文）；
//   导出 -> backup-crypto 四步全在其后，且 `--preflight` 只走到导出之前就 exit 0。
//   真跑回执（2026-10-24 本机 OAuth）：rc=0 / 2,333,946B → 2,333,995B 往返逐字节相等。
/** d1-local-backup —— 本机 + CI 共用的 D1 备份链（round-4 立，#37 判据 2 的产物）
 *
 *  为什么有它：CI 侧 `CF_D1_BACKUP_TOKEN` secret 是**真外部凭据**（需 Cloudflare 控制台创建），
 *  agent 不得代做 ⇒ 落待办（到期 2026-11-07 见 docs/cron-health.json accepts_red_until）。
 *  但本机 wrangler OAuth 实测含 d1(write) scope ⇒ **备份本身不必等**：本件把 R79 打通的手工链
 *  固化成一条命令，供每轮/每日跑一次保底（回滚口径 = _backup/d1-local-r79/ 下容器 + .dev.vars 口令）。
 *
 *  ⚠️ 2026-12-01 修（第四十七轮，一手实测）：`D1 Local Backup Weekly` 自 2026-10-26 上链起
 *  **六次 scheduled run 全红**，每次日志同句：
 *    `[d1-local-backup] BACKUP_PASSPHRASE 不在 <repo>/.dev.vars（读到 空/不存在）⇒ 拒明文落盘`
 *  根因不是口令没配（仓库 secret 2026-10-29 起在册），是**取数面只认磁盘**：workflow 把口令注入成
 *  环境变量（与 d1-backup.yml 同名同守卫），本件却只 readFileSync ⇒ CI 里永远读不到 ⇒ 每周必红，
 *  而且红得"看起来像设计如此的 fail-closed"。同一条链的 backup-print-data.mjs 早写成
 *  「进程环境优先，其次 .dev.vars」，这里是漏抄那一层 ⇒ 取它的口径，不发明第三套。
 *  同一笔还补齐第二处缺口：CI 里没有 wrangler OAuth，`d1 export --remote` 必然失败；
 *  有 token+账号+库 id 时改走 REST 导出器（backup-d1-rest.mjs，只带 D1:Read 就能导），
 *  两条通道**不自动回退**：给了 REST 凭据就只走 REST，免得"半截成功换个出口"把原因藏起来。
 *
 *  用法：BACKUP_PASSPHRASE=`<值>` node scripts/d1-local-backup.mjs [--dir <目录>]
 *  退出码：0=导出+加密+往返自证全过 / 1=任一步失败 / 2=前置不满足（缺口令/无 scope）
 */
import { spawnSync } from 'node:child_process'
import { readFileSync, mkdirSync, existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const DIR = fileURLToPath(new URL('..', import.meta.url))
const argv = process.argv.slice(2)
const dir = argv.includes('--dir') ? argv[argv.indexOf('--dir') + 1] : join(DIR, '_backup', 'd1-local-r79')
// --preflight：只验证"口令取得到、导出通道选得出"，导出之前就 exit 0。夹具与"链没坏但今天不该导"共用它。
const preflight = argv.includes('--preflight') || argv.includes('--check')

function fail(msg, code = 1) { console.error(`[d1-local-backup] ${msg}`); process.exit(code) }

/** 口令取数（与 scripts/backup-print-data.mjs 同口径，两处同源）：进程环境优先，其次 .dev.vars。
 *  禁命令行传参——那会进 shell 历史与进程表。`BACKUP_PASSPHRASE_FILE` 只给测试用
 *  （指到不存在的路径 ⇒ 磁盘兜底失效，才能验"两处都无"那一档）。 */
function readDevVar(path, name) {
  if (!existsSync(path)) return ''
  const txt = readFileSync(path, 'utf8').replace(/\r\n/g, '\n')
  const m = new RegExp('^' + name + '=(.*)$', 'm').exec(txt)
  return m ? m[1].trim().replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1') : ''
}
const devVars = process.env.BACKUP_PASSPHRASE_FILE || join(DIR, '.dev.vars')
const pw = String(process.env.BACKUP_PASSPHRASE || '').trim() || readDevVar(devVars, 'BACKUP_PASSPHRASE')
if (!pw) {
  fail(`BACKUP_PASSPHRASE 两处都没有（env BACKUP_PASSPHRASE 空；${devVars} 里也读不到）⇒ 拒明文落盘。`
    + '配法：本机写 .dev.vars，CI 走仓库 secret（workflow 已注入成同名环境变量）', 2)
}

// 导出通道：给了 REST 三件套就只走 REST（CI 无 wrangler OAuth）；否则走本机 wrangler OAuth。
const tok = process.env.CLOUDFLARE_API_TOKEN || ''
const acc = process.env.CLOUDFLARE_ACCOUNT_ID || ''
const dbId = process.env.D1_DATABASE_ID || ''
const restReady = Boolean(tok && acc && dbId)
if (!restReady && !process.env.CLOUDFLARE_API_TOKEN && process.env.CI === 'true' && !preflight) {
  // 不硬猜：CI 里既没有 REST 三件套也没有 OAuth，导出必失败。提前把原因说出来，而不是让它长成"导出坏了"。
  console.error('[d1-local-backup] 提示：CI 环境下未提供 CLOUDFLARE_API_TOKEN/CLOUDFLARE_ACCOUNT_ID/D1_DATABASE_ID ⇒ 将尝试 wrangler OAuth 导出')
}

const stamp = new Date().toISOString().slice(0, 10)
if (preflight) {
  console.log(`[d1-local-backup] preflight OK ｜口令=有（${process.env.BACKUP_PASSPHRASE ? 'env' : devVars}）｜导出通道=${restReady ? 'rest' : 'wrangler'}｜产物目录=${dir}`)
  process.exit(0)
}
mkdirSync(dir, { recursive: true })
const sql = join(dir, `d1-backup-${stamp}.sql`)

if (restReady) {
  const r = spawnSync('node', [join(DIR, 'scripts', 'backup-d1-rest.mjs')], {
    cwd: DIR, encoding: 'utf8', timeout: 600_000,
    env: { ...process.env, BACKUP_SQL: sql },
  })
  if (r.status !== 0 || !existsSync(sql)) {
    fail(`REST export rc=${r.status} ${(r.stderr || r.stdout || '').split('\n')[0].slice(0, 200)}`)
  }
} else {
  const ex = spawnSync('node', [join(DIR, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), 'd1', 'export', 'supermarket', '--remote', '--output', sql], { cwd: DIR, encoding: 'utf8', timeout: 600_000 })
  if (ex.status !== 0 || !existsSync(sql)) fail(`export rc=${ex.status} ${(ex.stderr || '').split('\n')[0].slice(0, 160)}`)
}

for (const op of ['--encrypt', '--inspect', '--verify']) {
  const enc = sql + '.smbk'
  const args = op === '--encrypt' ? ['scripts/backup-crypto.mjs', op, sql, enc] : op === '--inspect' ? ['scripts/backup-crypto.mjs', op, enc] : ['scripts/backup-crypto.mjs', op, sql, enc]
  const r = spawnSync('node', args, { cwd: DIR, encoding: 'utf8', env: { ...process.env, BACKUP_PASSPHRASE: pw }, timeout: 300_000 })
  if (r.status !== 0) fail(`${op} rc=${r.status} ${(r.stderr || r.stdout || '').split('\n')[0].slice(0, 200)}`)
  console.log((r.stdout || '').trim().split('\n').slice(-1)[0])
}
console.log(`[d1-local-backup] OK ${statSync(sql).size}B → ${statSync(sql + '.smbk').size}B ｜ ${dir}`)
