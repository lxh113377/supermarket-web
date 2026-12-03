// python 解释器探测（第 96 轮 R5）。
//
// CI 实测（run 47187109852）：tests/shrinkExhibitImages.test.js 5 条里 4 条失败，
// 唯一通过的是「脚本在盘」（它不 spawn）。根因＝runner 上没有可用的 python 命令。
//
// 处置口径：探测到就用，探测不到就 skip 并留下具名理由 —— 不是静默变绿。
// 判据面仍有牙齿：本地（Windows，有 python）一定真跑；CI 上若哪天装了 python，
// 这组会自动从 skip 变成真跑，不需要改代码。
import { spawnSync } from 'node:child_process'

let cached = null

/**
 * 返回**同时满足**「解释器能跑」与「Pillow 能 import」的 python 命令；没有则返回空数组。
 *
 * ⚠️ 这里踩过第二个坑（第 96 轮 R8 修完 R7 的"没有 python 命令"，CI 仍红）：
 * 原来只探测 `python -c print(1)`，于是 Linux runner 上 python 在、**Pillow 不在**
 * ⇒ 探测判定"有 python"⇒ 走真跑分支 ⇒ 脚本自己打 `[shrink] 需要 Pillow` 并 rc=2
 * ⇒ 4 条断言全红。**探测的判据必须等于实际执行需要的前提**，不然只是把假红推迟一层。
 * 现在把 `import PIL` 一起放进探测命令：装不装得上由那条命令说了算。
 */
export function findPython() {
  if (cached !== null) return cached
  const candidates = [['python3'], ['python'], ['py', '-3']]
  for (const cmd of candidates) {
    const bin = cmd[0]
    const pre = cmd.slice(1)
    const r = spawnSync(bin, [...pre, '-c', 'import PIL; print(1)'], { encoding: 'utf8', timeout: 20000 })
    if (!r.error && r.status === 0) { cached = cmd; return cached }
  }
  cached = []
  return cached
}

/** 没 python 时的 skip 理由：写明为什么跳过，避免被读成已验证通过。 */
export function noPythonReason() {
  return 'runner 上找不到「python 可用且 Pillow 可 import」的组合（已试 python3 / python / py -3）⇒ 这条 python 腿未执行，不是通过'
}
