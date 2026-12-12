#!/usr/bin/env python3
"""展台中档图（mid/）瘦身（本轮 R-mid）。

背景：首页展台池在 DPR3 手机上选中的是 mid/ 520w 档（见 src/utils/images.ts）。
实测 mid/ 72 张共 1903.9KB，当前编码质量约 q80（q80 重压无收益）；
降到 q75 全量可省 164.6KB（8.6%），且不改尺寸 ⇒ srcset 的 520w 描述符仍合法。

口径：
  · 只降质量、不动尺寸（520w 描述符 ⇄ 磁盘真实宽度的双向对账在
    tests/productImageSrcSet.test.js，改尺寸会判红）；
  · 幂等：把已处理文件的输出 sha256 记进 manifest，重跑时 sha 命中即跳过，
    避免每轮再压一次导致画质悄悄退化（R96 踩过的坑）；
  · 压完必须仍能被 verify_images.py 认（魔数/尺寸检查）。

用法：
  python scripts/shrink-mid-images.py --dry-run   # 只报能省多少
  python scripts/shrink-mid-images.py --apply     # 真压
"""
import argparse
import hashlib
import io
import json
import sys
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    print("[shrink-mid] 需要 Pillow：pip install Pillow", file=sys.stderr)
    sys.exit(2)

ROOT = Path(__file__).resolve().parent.parent
MID_DIR = ROOT / "public" / "images" / "mid"
MANIFEST = Path(__file__).resolve().parent / ".mid-shrink-manifest.json"
QUALITY = 75


def sha256_of(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load_manifest():
    if MANIFEST.exists():
        try:
            return json.loads(MANIFEST.read_text(encoding="utf-8"))
        except Exception:
            return {}
    return {}


def encode(im, quality):
    buf = io.BytesIO()
    im.save(buf, "WEBP", quality=quality, method=6)
    return buf.getvalue()


def shrink_one(path, manifest, dry_run):
    before = path.stat().st_size
    if path.name in manifest and manifest[path.name] == sha256_of(path):
        return None
    with Image.open(path) as im:
        work = im.convert("RGBA") if im.mode in ("RGBA", "LA", "P") else im.convert("RGB")
        data = encode(work, QUALITY)
    after = len(data)
    if after >= before:
        return {"path": path, "before": before, "after": before, "skipped": True}
    if not dry_run:
        path.write_bytes(data)
        manifest[path.name] = hashlib.sha256(data).hexdigest()
    return {"path": path, "before": before, "after": after}


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--dry-run", action="store_true")
    g.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    if not MID_DIR.exists():
        print("[shrink-mid] 目录不存在：" + str(MID_DIR), file=sys.stderr)
        return 2
    files = sorted(MID_DIR.glob("*.webp"))
    if not files:
        print("[shrink-mid] mid/ 里没有 .webp ⇒ 取数面坏了，不判通过", file=sys.stderr)
        return 2

    manifest = load_manifest()
    total_before = 0
    total_after = 0
    changed = 0
    skipped = 0
    for f in files:
        r = shrink_one(f, manifest, args.dry_run)
        if r is None or r.get("skipped"):
            skipped += 1
            continue
        total_before += r["before"]
        total_after += r["after"]
        if r["after"] < r["before"]:
            changed += 1
            tag = "[dry]" if args.dry_run else "[ok] "
            print("  " + tag + " " + r["path"].name.ljust(12) + " "
                  + format(r["before"] / 1024, "6.1f") + "KB -> "
                  + format(r["after"] / 1024, "6.1f") + "KB "
                  + "(" + format((1 - r["after"] / r["before"]) * 100, "4.0f") + "% off)")

    if not args.dry_run and changed:
        MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + chr(10), encoding="utf-8")

    saved = total_before - total_after
    label = "预演" if args.dry_run else "已压"
    pct = (saved / total_before * 100) if total_before else 0
    print("[shrink-mid] " + label + " " + str(changed) + " 张｜跳过 " + str(skipped) + " 张｜"
          + format(total_before / 1024, ".1f") + "KB -> " + format(total_after / 1024, ".1f")
          + "KB（省 " + format(saved / 1024, ".1f") + "KB, " + format(pct, ".0f") + "%）")
    if changed == 0:
        print("[shrink-mid] 没有可压的（全部已在目标质量或重编码不变小）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
