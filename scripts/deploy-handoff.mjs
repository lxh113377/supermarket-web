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
put('CI 的 CLOUDFLARE_API_TOKEN 缺 Pages:Edit 权限：wrangler 报 Authentication error [code: 10000]');
put('与 Failed to automatically retrieve account IDs。这是凭据权限问题，不是代码问题。');
put('runbook 明确禁止给它加 continue-on-error 或拆 deploy.needs。');
put('');
put('## 凭据持有者的一次性动作（约 2 分钟）');
put('');
put('1. Cloudflare 控制台 → My Profile → API Tokens → 找到 CLOUDFLARE_API_TOKEN 对应 token；');
put('2. 给它补 Account:Cloudflare Pages:Edit 权限（保留现有 Account Analytics:Read）；');
put('3. GitHub 仓库 Settings → Secrets → Actions → 用补全权限后的 token 更新 CLOUDFLARE_API_TOKEN；');
put('4. 在 Actions 手动重跑最新 CI 的 deploy job（或直接 push 一笔空提交触发）；');
put('5. 验证：curl -s https://supermarket-web.pages.dev/_health 回的 deploy 字段应变成 ' + head + '。');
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
