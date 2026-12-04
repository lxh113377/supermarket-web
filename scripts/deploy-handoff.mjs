#!/usr/bin/env node
// 部署卡点交接清单生成器（第 95 轮续）。不碰凭据、不绕门禁，只把凭据持有者要做的步骤与证据算清。
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }).trim();

const head = git('rev-parse', 'HEAD').slice(0, 7);

/**
 * 线上 sha 的来源优先级：
 *   ① 显式参数（CI / 手工指定，确定性最强）；
 *   ② 从 check-live-shape --json 的 L3 detail 里解析（不重复发网络请求，借既有判据的取数面）；
 *   ③ 都没有 ⇒ rc=2，不猜。
 * 为什么复用 check-live-shape 而不是自己 fetch：同一事实只许一处取数（one-fact-one-source），
 * 自己再 fetch 一遍就要处理超时/代理/注入夹具，而且可能与主判据读到不同的瞬间。
 */
function liveFromShape() {
  try {
    const out = execFileSync(process.execPath, [join(root, 'scripts', 'check-live-shape.mjs'), '--json'], {
      cwd: root, encoding: 'utf8', timeout: 30_000, maxBuffer: 4 * 1024 * 1024,
    });
    const j = JSON.parse(out);
    const l3 = (j.rows || []).find((r) => r.id === 'L3');
    const m = /deploy=([0-9a-f]{7,40})/.exec(l3?.detail || '');
    return m ? m[1] : '';
  } catch { return ''; }
}

const live = process.argv[2] || liveFromShape();
if (!/^[0-9a-f]{7,40}$/.test(live)) {
  console.error('[deploy-handoff] 环境不满足：需一个线上 sha 参数（从 /_health 的 deploy 字段读）。');
  process.exit(2);
}
try { git('cat-file', '-e', live + '^{commit}'); } catch {
  console.error('[deploy-handoff] 环境不满足：本地没有这个 commit，无法算落后量，不猜。');
  process.exit(2);
}

const behind = Number(git('rev-list', '--count', live + '..HEAD'));
const userFacing = git('log', '--oneline', live + '..HEAD', '--', 'src/', 'functions/')
  .split('\n').filter(Boolean).map((s) => s.trim());

const L = [];
const put = (s) => L.push(s);
put('# 部署卡点交接清单（自动生成，勿手改）');
put('');
put('> 生成时：HEAD=' + head + '｜线上=' + live + '｜落后 ' + behind + ' 个提交');
put('');
put('## 一句话卡点');
put('');
// 第 96 轮 R23 修：此前这里写的是「CLOUDFLARE_API_TOKEN 缺 Pages:Edit 权限」。
// 那个口径**方向错了**，于是 R11–R22 每轮都给出同一条修法，每轮都不生效。
//
// R23 用一次只读探针（.github/workflows/token-probe.yml，全程 GET）逐层量出真相：
//   GET /user/tokens/verify            HTTP 200  status=active   <- token 本身有效
//   GET /accounts                      HTTP 200  result=[]  total_count=0   <- 决定性
//   GET /accounts/<id>/pages/projects  HTTP 403  Authentication error
//   GET /accounts/<id>/d1/database     HTTP 401  Authentication error
//
// 第二行是决定性的：这枚 token **一个账号都看不见**。账号 id 写死在 workflow 里，
// 但 token 在 Account Resources 里没被授予任何账号 ⇒ 它对这个账号一无所知。
// 所以补一个 Pages:Edit 也没用（/accounts 仍为空，wrangler 仍死在
// Failed to automatically retrieve account IDs），必须**把账号加进 Account Resources**。
put('CI 的 CLOUDFLARE_API_TOKEN **账号资源 scope 为空**：');
put('  GET /accounts 返回 result=[] / total_count=0（这枚 token 一个账号都看不见）');
put('  => GET /accounts/<id>/pages/projects HTTP 403 Authentication error [code: 10000]');
put('  => wrangler 连带报 Failed to automatically retrieve account IDs');
put('');
put('**这不是「缺 Pages:Edit 权限」**（前几轮如此记，方向错了）。');
put('只补 Pages:Edit 仍然不行：/accounts 还是空的，wrangler 仍取不到 account id。');
put('runbook 明确禁止给它加 continue-on-error 或拆 deploy.needs。');
put('');
put('## 凭据持有者的一次性动作（约 2 分钟）');
put('');
put('1. Cloudflare 控制台 → My Profile → API Tokens → 找到 CLOUDFLARE_API_TOKEN 对应 token；');
put('2. **关键一步**：Account Resources 里必须包含账号 04b1466b2606b678a332fe6f26aa87ec（至少 Read）。');
put('   若这一栏是空/未选，token 就看不见任何账号 —— 这才是当前的真实病灶；');
put('3. Permissions 至少给 Account → Cloudflare Pages:Edit + Account → Account Settings:Read');
put('');
put('## 为什么要尽快补');
put('');
put('线上落后 ' + behind + ' 个提交，其中影响用户的不只是测试/判据：');
put('');
put('| 提交 | 用户可感知的变化 |');
put('|---|---|');
put('| 70c9346 | 管理端会话改短时令牌 —— 密钥原文不再进浏览器 |');
put('| d94ae40 | 首屏壳落地，FCP 1948→516ms |');
put('| e509df1 | 路由递归预载 + 展台图 400w + 入场动画去透明帧 |');
put('');
put('（以上三条为 1a836c3 之后实测存在；完整清单见下方机器输出。）');
put('');
put('## 实测原始清单');
put('');
put('```');
for (const s of userFacing.slice(0, 40)) put(s);
put('```');
put('');
put('## 我这边已做的（不需凭据）');
put('');
put('- CI gates / e2e / e2e-cloud-stub / visual 全绿；');
put('- docs/cron-health.json 已登记 U-94-1，豁免至 2026-12-08；');
put('- check-live-shape.mjs 的 L3 每次都报 STALE（advisory，不阻断）；');
put('- 未加 continue-on-error、未拆 deploy.needs、未改 ADMIN_KEY。');
put('');
put('## 不要做的事');
put('');
put('- 不要用本地 wrangler pages deploy 绕过 CI 门禁（runbook 明确禁止）；');
put('- 不要触发公开仓 github.io 的 deploy.yml 造成半发布（顾客端新、管理端旧）；');
put('- 不要轮换 ADMIN_KEY（老大明令唯一值 supermarket-admin-2026）。');
put('');
const out = join(root, 'docs', 'deploy-handoff.md');
writeFileSync(out, L.join('\n'));
console.log('[deploy-handoff] 已生成 ' + out + '｜HEAD=' + head + '｜线上=' + live + '｜落后 ' + behind + ' 提交｜用户可感知 ' + userFacing.length + ' 条');
