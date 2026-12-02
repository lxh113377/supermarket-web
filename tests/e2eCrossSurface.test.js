// 第 95 轮续：e2e-real **三面交叉对账**。
//
// 为什么需要这条（本轮动因）：
//   已经有四份判据各自守一个面：
//     - actionCoverage  : 契约 action ⇄ 登记册三档（哪个 action 被验了）
//     - e2eSpecRegistry : 磁盘 spec   ⇄ 登记册 spec 表（哪个 spec 在验什么）
//     - e2eLoginBuckets : spec 登录路径是否带桶键
//     - mutation-guard  : 变异还原是否干净
//   但它们**互不知情**：没人保证「登记册说 covered 的 action，真的出现在某个**已登记**的 spec 里」。
//   现状 actionCoverage 扫的是 tests/e2e-real/*.spec.ts **全部文件**，
//   不区分该 spec 有没有登记 —— 于是一个未登记的野 spec 可以悄悄替某个 action 顶包，
//   两份台账各自都绿。这就是本文件要补的那一格。
import { describe, it, expect } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DIR = join(ROOT, 'tests', 'e2e-real')
const REGISTRY = join(ROOT, 'docs', 'e2e-action-coverage.md')

/** 取某一节的数据行首列（拆 / 分隔的多名）。 */
function tableActions(md, heading) {
  const sec = md.split(/^## /m).find((s) => s.startsWith(heading)) || '';
  const out = [];
  for (const line of sec.split(/\r?\n/)) {
    if (!line.startsWith('|')) continue;
    const first = (line.split('|')[1] || '').trim();
    if (!first || first === 'action' || first === 'spec' || /^-+$/.test(first)) continue;
    for (const n of first.split('/').map((s) => s.replace(/`/g, '').trim()).filter(Boolean)) out.push(n);
  }
  return out;
}

const md = readFileSync(REGISTRY, 'utf8');
const covered = tableActions(md, 'covered（');
const coveredByUi = tableActions(md, 'covered-by-ui');
const registeredSpecs = tableActions(md, 'spec 登记册');

/** 磁盘上每个 spec 的 action 字面量。 */
const specActions = new Map();
for (const f of readdirSync(DIR).filter((x) => x.endsWith('.spec.ts'))) {
  const src = readFileSync(join(DIR, f), 'utf8');
  specActions.set(f, new Set([...src.matchAll(/action:\s*'([^']+)'/g)].map((m) => m[1])));
}

describe('e2e-real 三面交叉对账（四份判据互不知情的那一格）', () => {
  it('分母非空（禁零分母通过）', () => {
    expect(covered.length, 'covered 一行都没解析出来').toBeGreaterThan(20);
    expect(registeredSpecs.length, 'spec 登记册一行都没解析出来').toBeGreaterThanOrEqual(6);
    expect(specActions.size, '一个 spec 文件都没扫到').toBeGreaterThanOrEqual(6);
  });

  it('登记册的每个 spec 都必须在磁盘上（防幽灵）', () => {
    const ghost = registeredSpecs.filter((f) => !specActions.has(f));
    expect(ghost, 'spec 登记册里登记了磁盘上不存在的文件：' + ghost.join(', ')).toEqual([]);
  });

  it('每个 covered 的 action 必须出现在**已登记**的 spec 里', () => {
    // 这是本文件存在的理由：actionCoverage 扫全部 spec 文件，不区分登记与否。
    // 不加这一条，一个未登记的野 spec 就能替某个 action 顶包，两份台账各自都绿。
    const registered = new Set();
    for (const f of registeredSpecs) {
      for (const a of specActions.get(f) || []) registered.add(a);
    }
    const orphans = covered.filter((a) => !registered.has(a));
    expect(orphans, '这些 action 被登记为 covered，但只在**未登记**的 spec 里出现（或根本没出现）：' + orphans.join(', ')).toEqual([]);
  });

  it('未登记的 spec 不许携带 action 调用（否则它能替别人顶包）', () => {
    const reg = new Set(registeredSpecs);
    const rogue = [];
    for (const [f, acts] of specActions) {
      if (!reg.has(f) && acts.size > 0) rogue.push(f + '(' + acts.size + ' 个 action)');
    }
    expect(rogue, '这些 spec 未登记却带 action 调用 ⇒ 它们能悄悄顶替某个 action 的覆盖：' + rogue.join(', ')).toEqual([]);
  });

  it('covered-by-ui 的 action 不许在 spec 里出现（那是另一档，混了就是分类错）', () => {
    // covered-by-ui 的定义是「只在浏览器 UI 路径走到、没有 API 直调断言」。
    // 若它在某个 spec 里以 action: 形式出现，说明它其实被 API 直调验了 ⇒ 应升进 covered。
    // 反过来不会红：covered 的 action 出现在 UI 里是正常的（页面本来就会调）。
    const all = new Set();
    for (const acts of specActions.values()) for (const a of acts) all.add(a);
    const misclassified = coveredByUi.filter((a) => all.has(a));
    expect(misclassified, '这些 action 登记为 covered-by-ui，却在 spec 里有 action 直调 ⇒ 应升进 covered：' + misclassified.join(', ')).toEqual([]);
  });
});
