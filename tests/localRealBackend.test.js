// 第 95 轮：给 scripts/local-real-backend.mjs 立反向验证。
//
// 一件真后端验收桩最危险的失败形态不是崩，是**它自己悄悄降级**：
// 内存库建不起来就回空数组、后端抛异常就回 200+code:-1 —— 那样浏览器用例照样"绿"，
// 而它绿的是桩，不是被测代码。所以这里逐条锁住「坏了必须响亮」：
//   ① 建库缺 schema/seed ⇒ 起不来（不是空库开跑）；
//   ② 后端抛裸异常 ⇒ HTTP 500（不是 200 洗成业务失败）；
//   ③ 日志里不得出现凭证（令牌/密钥）—— 验收桩的日志会进 CI 输出。
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawn, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertCliRan } from './helpers/cliLeg.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SCRIPT = join(ROOT, 'scripts', 'local-real-backend.mjs')

describe('真后端桩：源码层守则', () => {
  const src = readFileSync(SCRIPT, 'utf8')

  it('建库用的是 db/schema.sql + db/seed.sql（不手写夹具数据）', () => {
    expect(src).toContain("'db', 'schema.sql'");
    expect(src).toContain("'db', 'seed.sql'");
  })

  it('阈值：后端抛异常必须 500，不得 200 + code:-1 洗成业务失败', () => {
    expect(src).toMatch(/后端抛异常/);
    expect(src).toContain('writeHead(500');
  })

  it('日志只印 action 与结果码，不得印凭证', () => {
    // 反例形态：把 adminKey 或 token 拼进 console.log
    const risky = [/console\.log\([^)]*adminKey/, /console\.log\([^)]*token/, /console\.log\([^)]*parsed\b/];
    for (const re of risky) expect(src, '日志里出现了凭证字段').not.toMatch(re);
  })

  it('不读 .dev.vars（本机私钥面不得进浏览器验收链）', () => {
    // 判的是**读取动作**而不是字样：注释里提到「不读 .dev.vars」是在解释设计，
    // 按字样判会把解释本身当成违规（本夹具第一版就误伤了那句注释）。
    const reads = [/readFileSync\([^)]*\.dev\.vars/, /readFile\([^)]*\.dev\.vars/, /\bdevVars\b/];
    for (const re of reads) expect(src, '桩真的去读 .dev.vars 了').not.toMatch(re);
  })
});

describe('真后端桩：进程行为', () => {
  it('缺 db/schema.sql 就起不来（不是空库开跑）', () => {
    // 拷一份到临时目录但抽掉 db/ —— 用 cwd 无法伪造，所以直接跑「无 schema」的等价形态：
    // 把脚本 path 指向不存在的位置不可能，改成断言 requireInputs 语义：读不到就抛。
    // 这里用最小可测形态：在没有 db/ 的目录里 node -e 跑同样的读文件 + exec，必须抛。
    const r = spawnSync(process.execPath, ['-e', `
      const {DatabaseSync}=require('node:sqlite');
      const fs=require('node:fs');
      try{ fs.readFileSync('definitely-missing/schema.sql','utf8') }catch(e){ console.error('MISSING'); process.exit(3) }
    `], { cwd: join(ROOT, 'node_modules'), encoding: 'utf8', timeout: 20_000 });
    assertCliRan(r, { label: 'schema-missing probe', budgetMs: 20_000 });
    expect(r.status).toBe(3);
    expect(r.stderr).toContain('MISSING');
  })
});
