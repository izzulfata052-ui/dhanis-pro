"""Generate responsive WebP variants (-480w.webp and -960w.webp) for portfolio and blog images.
Preserves original .jpg files as universal fallback for <picture> + srcset.
"""

from pathlib import Path
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
TARGET_DIRS = [
    ROOT / "assets" / "images" / "portfolio",
    ROOT / "assets" / "images" / "blog",
]
WIDTHS = (480, 960)
WEBP_QUALITY = 80


def generate_variants() -> None:
    created = 0
    total_jpg_bytes = 0
    total_480_bytes = 0
    total_960_bytes = 0

    for folder in TARGET_DIRS:
        if not folder.is_dir():
            continue
        for src in sorted(folder.glob("*.jpg")):
            total_jpg_bytes += src.stat().st_size
            with Image.open(src) as img:
                img = ImageOps.exif_transpose(img).convert("RGB")
                orig_w, orig_h = img.size
                for target_w in WIDTHS:
                    out_path = src.with_name(f"{src.stem}-{target_w}w.webp")
                    if orig_w > target_w:
                        new_h = max(1, round(orig_h * (target_w / orig_w)))
                        resized = img.resize((target_w, new_h), Image.Resampling.LANCZOS)
                    else:
                        resized = img
                    resized.save(out_path, format="WEBP", quality=WEBP_QUALITY, method=6)
                    sz = out_path.stat().st_size
                    if target_w == 480:
                        total_480_bytes += sz
                    else:
                        total_960_bytes += sz
                    created += 1

    print(
        f"Generated {created} WebP variants "
        f"(JPG total={total_jpg_bytes/1024:.1f} KB, "
        f"480w WebP total={total_480_bytes/1024:.1f} KB, "
        f"960w WebP total={total_960_bytes/1024:.1f} KB)"
    )


if __name__ == "__main__":
    generate_variants()
