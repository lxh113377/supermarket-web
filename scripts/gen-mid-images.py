#!/usr/bin/env python3
"""商品图中档变体生成（第 96 轮 R5）。

一手动因（实测，不是推演）：商品卡在 390px 屏是 170px 宽，DPR3 需要 510px。
但候选只有 400w(sm/) 与 800w 两档 ⇒ 浏览器只能跨到 800w：
800w 平均 51.2KB、最大 137KB，而 170px 的卡根本用不上 800px。
本地实测 72 张 800w 缩到 520px、quality 78：**平均 51.2KB → 26.4KB（省 48%）**。

产出：public/images/mid/{order}.webp（520px, quality 78）。
不覆盖 sm/（320~400px，列表页仍在用）也不覆盖 800w（详情页主图仍在用）。

幂等：目标已存在且宽度 == 520 就跳过（webp 有损重复编码会悄悄掉画质，
第 96 轮 R4 踩过这个坑）；--force 才重压。

用法：
  python scripts/gen-mid-images.py --dry-run
  python scripts/gen-mid-images.py --apply
"""
import argparse
import io
import sys
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    print('[mid] 需要 Pillow：pip install Pillow', file=sys.stderr)
    sys.exit(2)

ROOT = Path(__file__).resolve().parent.parent
SRC_DIR = ROOT / 'public' / 'images'
OUT_DIR = SRC_DIR / 'mid'
EDGE = 520
QUALITY = 78


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument('--dry-run', action='store_true')
    g.add_argument('--apply', action='store_true')
    ap.add_argument('--force', action='store_true', help='已存在也重压（会掉画质，慎用）')
    args = ap.parse_args()

    if not SRC_DIR.exists():
        print(f'[mid] 目录不存在：{SRC_DIR}', file=sys.stderr)
        return 2
    sources = sorted(p for p in SRC_DIR.glob('*.webp') if p.stem.isdigit())
    if not sources:
        print('[mid] 主图目录没有数字命名的 .webp ⇒ 取数面坏了，不判通过', file=sys.stderr)
        return 2

    if args.apply:
        OUT_DIR.mkdir(parents=True, exist_ok=True)

    made = skipped = 0
    total_before = total_after = 0
    for src in sources:
        dst = OUT_DIR / src.name
        if dst.exists() and not args.force:
            try:
                with Image.open(dst) as d:
                    if max(d.size) == EDGE:
                        skipped += 1
                        continue
            except Exception:
                pass  # 坏文件就走重新生成
        try:
            with Image.open(src) as im:
                w, h = im.size
                if max(w, h) <= EDGE:
                    skipped += 1
                    continue
                scale = EDGE / max(w, h)
                work = im.convert('RGB').resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.LANCZOS)
                buf = io.BytesIO()
                work.save(buf, 'WEBP', quality=QUALITY, method=6)
                data = buf.getvalue()
        except Exception as e:
            print(f'  [skip] {src.name}: {e}', file=sys.stderr)
            skipped += 1
            continue
        if not args.dry_run:
            dst.write_bytes(data)
        made += 1
        total_before += src.stat().st_size
        total_after += len(data)

    saved = total_before - total_after
    label = '预演' if args.dry_run else '已生成'
    print(f'[{'' if False else 'mid'}] {label} {made} 张（跳过 {skipped}）｜'
          f'原图 {total_before/1024:.1f}KB → 中档 {total_after/1024:.1f}KB'
          + (f'（省 {saved/1024:.1f}KB, {saved/total_before*100:.0f}%）' if total_before else ''))
    if made == 0 and skipped == 0:
        print('[mid] 没有可生成的（源图都不大于 520px）')
    return 0


if __name__ == '__main__':
    sys.exit(main())
