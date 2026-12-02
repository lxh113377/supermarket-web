// 第 95 轮续：e2e-real 登录路径的**桶键**判据。
//
// 为什么需要这条（一手动因，代价很大）：
//   全量跑到第 6~7 个 spec 时偶发「后台页签没出现」，我当成 flake 重跑了两轮。
//   真根因是：各 spec 自行 page.goto + 填表登录 ⇒ 那是**浏览器导航请求**，
//   而 CF-Connecting-IP 只能由 page.evaluate 里的 fetch 手动带 ⇒ 表单登录永远带不上
//   ⇒ 所有 spec 落进桩的默认桶 ⇒ rate:login(60s/5) 必然撞墙。
//
// 这条判据把「登录路径必须能带桶键」变成机器面：新增 spec 若又写成表单登录，提交前就红。
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DIR = join(ROOT, 'tests', 'e2e-real')

/** 显式豁免：这些 spec 允许走 UI 表单，理由必须写在这里（可审计）。 */
const FORM_LOGIN_ALLOWED = {
  'session-token.spec.ts': '它要验的正是表单登录那条链（令牌写进 sessionStorage、原文不落盘、篡改即拒）。改成 API 直调等于把被测对象换掉。',
};

const specs = readdirSync(DIR).filter((f) => f.endsWith('.spec.ts')).sort();

describe('e2e-real：登录路径必须能带桶键（防限流桶塌陷复发）', () => {
  it('分母非空（禁零分母通过）', () => {
    expect(specs.length, '一个 spec 都没扫到 ⇒ 后面的断言全在空集上').toBeGreaterThanOrEqual(6);
  });

  for (const f of specs) {
    const src = readFileSync(join(DIR, f), 'utf8');
    const usesForm = /getByLabel\('管理密钥'\)/.test(src);
    const allowed = Object.prototype.hasOwnProperty.call(FORM_LOGIN_ALLOWED, f);

    if (allowed) {
      it(f + '：豁免走表单，且豁免理由写在这里', () => {
        // 豁免必须确实在走表单 —— 否则这条豁免就是幽灵（spec 早改 API 了还挂着理由，
        // 下一轮没人敢删，那正是本仓在 cli-entrypoints G2「幽灵登记」里治过的病）。
        expect(usesForm, f + ' 已不再走表单登录，请把 FORM_LOGIN_ALLOWED 里的这条豁免删掉').toBe(true);
      });
    } else {
      it(f + '：不得用表单登录（导航请求带不上 CF-Connecting-IP）', () => {
        const msg = f + " 用了 getByLabel('管理密钥') 走表单登录。" +
          '表单登录是浏览器导航请求，带不上 CF-Connecting-IP ⇒ 会与其它 spec 挤进同一个 rate:login 桶' +
          '（60s/5 次），表现为「偶发登录失败」的假 flake。请改用 lib.ts 的 loginVia(page, BUCKET, KEY)。' +
          '若确实必须验表单那条链，在 FORM_LOGIN_ALLOWED 里加一行并写清理由。';
        expect(usesForm, msg).toBe(false);
      });

      it(f + '：必须声明桶键并把它传进 call/loginVia', () => {
        expect(src, f + ' 没有 bucketOf(...) ⇒ 它的请求全落默认桶').toMatch(/bucketOf\(/);
        expect(src, f + ' 没有常数 BUCKET').toMatch(/const BUCKET\s*=/);
      });
    }
  }
});
