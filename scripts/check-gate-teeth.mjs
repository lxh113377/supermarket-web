#!/usr/bin/env node
// 判据牙齿自检清单（第 96 轮 R28 立）。
//
// 一手动因：R17 / R24 / R26 三轮里，我各手动做过一次「注入缺陷 → 看判据会不会红」，
// 每次都是现写一段临时脚本、跑完删掉。做完的事没有留下来，下一轮还得重写。
//
// 这条脚本把那套动作固化：读一份**变异清单**（mutation roster），
// 逐条注入 → 跑对应判据 → 断言它变红 → 还原。任何一条注入后判据仍然绿
// （= 判据没有牙齿）就点名。
//
// 为什么不是自动乱变异（fuzzing）：乱变异会让判据红在无关的地方，
// 得不出「这条判据对这类缺陷有没有牙齿」的结论。清单式 = 一条缺陷一个已知答案。
//
// 清单文件：docs/gate-teeth-roster.json
//   { "mutations": [
//       { "id": "css-token-undefined",
//         "why": "引用一个未定义的 --t-* 令牌",
//         "file": "src/index.css",
//         "append": "\n.r-probe { color: var(--t-not-defined-probe); }\n",
//         "gate": "check-css-tokens.mjs",
//         "expectRed": true } ] }
//
// 用法：
//   node scripts/check-gate-teeth.mjs             # 跑全清单
//   node scripts/check-gate-teeth.mjs --list      # 只列清单
//   node scripts/check-gate-teeth.mjs --only=<id> # 只跑一条
//
// 退出码：0 = 每条注入都让对应判据变红（有牙齿）/ 1 = 有判据没牙齿（点名）/ 2 = 环境不满足
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const ROSTER = join(ROOT, 'docs', 'gate-teeth-roster.json')

// fail-closed 三态：文件不存在 / 不是合法 JSON / 没有 mutations 数组，
// 一律返回 null 交给 main 报 rc=2。**不许把"读不到"渲染成"清单是空的所以没缺陷"**。
// （判据见 tests/cliEntrypoints.test.js 的「零分母探针」：文件在但内容为空时也必须非 0 且不崩栈。）
export function loadRoster(path = ROSTER) {
  if (!existsSync(path)) return null
  let raw
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    // 空文件 / 坏 JSON 都会走到这里。返回 null 而不是抛，让 main 说人话。
    return null
  }
  if (!raw || typeof raw !== 'object') return null
  return Array.isArray(raw.mutations) ? raw.mutations : null
}

/** 注入一条变异。返回 undo 函数（必须能恢复原状，否则不注入） */
export function inject(m) {
  const target = join(ROOT, m.file)
  if (!existsSync(target)) throw new Error('变异目标不存在：' + m.file)
  const original = readFileSync(target, 'utf8')
  let mutated
  if (typeof m.append === 'string') {
    mutated = original + m.append
  } else if (typeof m.from === 'string' && typeof m.to === 'string') {
    if (!original.includes(m.from)) throw new Error('变异未落盘：' + m.file + ' 里找不到 ' + JSON.stringify(String(m.from).slice(0, 40)))
    mutated = original.split(m.from).join(m.to)
  } else {
    throw new Error('变异必须给 append 或 from+to：' + m.id)
  }
  if (mutated === original) throw new Error('变异没有改动任何字节：' + m.id)
  writeFileSync(target, mutated, 'utf8')
  return () => writeFileSync(target, original, 'utf8')
}

/** 跑一条判据，返回 {rc, out} */
export function runGate(gate) {
  const p = join(ROOT, 'scripts', gate)
  if (!existsSync(p)) throw new Error('判据脚本不存在：' + gate)
  const r = spawnSync(process.execPath, [p], { cwd: ROOT, encoding: 'utf8', timeout: 180_000 })
  return { rc: r.status, out: String(r.stdout || '') + String(r.stderr || '') }
}

function main() {
  const argv = process.argv.slice(2)
  const roster = loadRoster()
  if (roster === null) {
    console.error('[gate-teeth] 环境不满足：docs/gate-teeth-roster.json 不存在或没有 mutations 数组')
    process.exit(2)
  }
  if (roster.length === 0) {
    console.error('[gate-teeth] 环境不满足：清单是空的 ⇒ 零分母不得判绿')
    process.exit(2)
  }
  if (argv.includes('--list')) {
    for (const m of roster) console.log(m.id + '  ' + m.gate + '  ' + m.why)
    return
  }
  const only = (argv.find((a) => a.startsWith('--only=')) || '').slice(7)
  const list = only ? roster.filter((m) => m.id === only) : roster
  if (only && list.length === 0) {
    console.error('[gate-teeth] --only=' + only + ' 不在清单里')
    process.exit(2)
  }

  const toothless = []
  for (const m of list) {
    let undo = null
    try {
      undo = inject(m)
      const { rc, out } = runGate(m.gate)
      const wentRed = rc !== 0
      const mark = wentRed ? 'OK  ' : 'NO  '
      console.log(mark + m.id + '  →  ' + m.gate + '  rc=' + rc)
      if (m.expectRed && !wentRed) {
        toothless.push({ id: m.id, gate: m.gate, out: out.slice(0, 400) })
      }
    } catch (e) {
      toothless.push({ id: m.id, gate: m.gate, out: String(e && e.message) })
    } finally {
      if (undo) undo()
    }
  }

  if (toothless.length) {
    console.error('[gate-teeth] FAIL：' + toothless.length + ' 条判据没有牙齿（注入缺陷后仍报绿）')
    for (const t of toothless) {
      console.error('  - ' + t.id + ' ⇒ ' + t.gate)
      console.error('    ' + t.out.replace(/\n/g, ' ').slice(0, 200))
    }
    process.exit(1)
  }
  console.log('[gate-teeth] PASS：' + list.length + ' 条变异全部让对应判据变红（判据有牙齿）')
}

if (process.argv[1] && process.argv[1].endsWith('check-gate-teeth.mjs')) main()
