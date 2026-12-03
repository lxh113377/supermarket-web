#!/usr/bin/env python3
"""展台图瘦身（第 96 轮 R4）。

一手动因：首页展台池 22 张 sm/ 图从 4.3KB 到 38.2KB 差 8.9 倍（实测），
而首页 LCP 元素就是这个池子里随机抽中的那张 —— 抽到 38.webp (38.2KB)
比抽到 65.webp (6.2KB) 多 6 倍载荷。本地移动模拟实测两种情形 LCP 差 >1s。

口径：
  · 只压「体积 > 阈值的 sm/ 图」，小的不碰（重编码只会更糟）；
  · sm/ 的**真实展示位**是展台窄档 46vw ≈ 183px（390px 视口）× DPR2 ≈ 366px，
    所以 400px 是过量供给。实测（38.webp 400x400 39.1KB）：q78→40.2KB、
    q70→37.3KB、q62→35.6KB（**降 quality 几乎没用**），
    但 edge=320→28.5KB、edge=280→23.2KB（**缩边才有用**）。
    ⇒ 保留最长边 320px + quality 78，体积降 ~27%，屏上仍够亮（320 > 183×1.5）；
  · 大图不动（详情页仍用 800w 原件）；
  · 800w 原件不动（详情页仍在用）；
  · 压完必须仍能被 verify_images.py 认（魔数/尺寸检查）。

用法：
  python scripts/shrink-exhibit-images.py --dry-run   # 只报能省多少
  python scripts/shrink-exhibit-images.py --apply     # 真压
"""
import argparse
import io
import sys
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    print('[shrink] 需要 Pillow：pip install Pillow', file=sys.stderr)
    sys.exit(2)

ROOT = Path(__file__).resolve().parent.parent
SM_DIR = ROOT / 'public' / 'images' / 'sm'
# 阈值：超过这个体积才值得重编码（小图重压经常反而变大）
THRESHOLD_BYTES = 16 * 1024
# sm/ 是 400w 展示位；超过 400px 的缩到 400（保持宽高比）
MAX_EDGE = 320
QUALITY = 78


def shrink_one(path: Path, dry_run: bool):
    before = path.stat().st_size
    if before <= THRESHOLD_BYTES:
        return None
    with Image.open(path) as im:
        orig_mode, orig_size = im.mode, im.size
        work = im.convert('RGBA') if im.mode in ('RGBA', 'LA', 'P') else im.convert('RGB')
        w, h = work.size
        # **幂等保护（第 96 轮 R4 踩出来的）**：只按体积判断会导致每轮都"再省 1-2%" ——
        # webp 有损重复编码每次都掉一点，看起来永远收敛不了，实际是**画质在悄悄退化**。
        # 所以尺寸已 ≤ MAX_EDGE 的图直接跳过：它已经是我们想要的分辨率，
        # 再做重编码只有坏处（本机实测第二轮 18 张各掉 1%、第三轮又掉 1%）。
        if max(w, h) <= MAX_EDGE:
            return None
        scale = MAX_EDGE / max(w, h)
        work = work.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.LANCZOS)
        buf = io.BytesIO()
        work.save(buf, 'WEBP', quality=QUALITY, method=6)
        data = buf.getvalue()
    after = len(data)
    if after >= before:
        return {'path': path, 'before': before, 'after': before, 'skipped': '重编码未变小', 'orig': orig_size, 'mode': orig_mode}
    if not dry_run:
        path.write_bytes(data)
    return {'path': path, 'before': before, 'after': after, 'orig': orig_size, 'mode': orig_mode}


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument('--dry-run', action='store_true')
    g.add_argument('--apply', action='store_true')
    args = ap.parse_args()

    if not SM_DIR.exists():
        print(f'[shrink] 目录不存在：{SM_DIR}', file=sys.stderr)
        return 2
    files = sorted(SM_DIR.glob('*.webp'))
    if not files:
        print('[shrink] sm/ 里没有 .webp ⇒ 取数面坏了，不判通过', file=sys.stderr)
        return 2

    rows, total_before, total_after, changed = [], 0, 0, 0
    for f in files:
        r = shrink_one(f, args.dry_run)
        if r is None:
            continue
        total_before += r['before']
        total_after += r['after']
        if r['after'] < r['before']:
            changed += 1
            rows.append(r)
            print(f"  {'[dry]' if args.dry_run else '[ok] '} {r['path'].name:<12} "
                  f"{r['before']/1024:6.1f}KB → {r['after']/1024:6.1f}KB "
                  f"({(1 - r['after']/r['before']) * 100:4.0f}% off)  {r['orig'][0]}x{r['orig'][1]}")

    saved = total_before - total_after
    label = '预演' if args.dry_run else '已压'
    print(f"[shrink] {label} {changed} 张｜"
          f"{total_before/1024:.1f}KB → {total_after/1024:.1f}KB（省 {saved/1024:.1f}KB, "
          f"{saved/total_before*100 if total_before else 0:.0f}%）")
    if changed == 0:
        print('[shrink] 没有可压的（全部已在阈值内或重编码不变小）')
    return 0


if __name__ == '__main__':
    sys.exit(main())
