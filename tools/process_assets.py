"""Convert Codex-generated raw images (assets/raw/*.png) into game-ready assets.

- sprite : magenta background -> transparent PNG, trimmed, height 420px  -> assets/sprites/<id>.png
- sheet  : 4x4 icon sheet -> individual transparent icons (160px)         -> assets/icons/<name>.png
- bg/board/cg : resized to 1600px wide JPEG                                -> assets/bg|cg/<id>.jpg
Writes src/data/manifest.js listing everything that exists, so the game only
loads real files (missing ones fall back to vector drawings).

Usage: python tools/process_assets.py   (needs opencv-python + numpy)
"""
from __future__ import annotations

import json
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "assets" / "raw"
SPEC = json.loads((ROOT / "tools" / "assets.json").read_text(encoding="utf-8"))
SPRITE_H = 420
ICON_SIZE = 160
BG_W = 1600


def magenta_mask(img: np.ndarray) -> np.ndarray:
    """True where the pixel is (near) the magenta key colour."""
    b, g, r = [img[:, :, i].astype(np.int16) for i in range(3)]
    return (r > 170) & (b > 170) & (g < 110) & (np.abs(r - b) < 70) & ((np.minimum(r, b) - g) > 90)


def to_rgba(img: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    bg = magenta_mask(img)
    fg = (~bg).astype(np.uint8)
    fg = cv2.morphologyEx(fg, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    out = img.copy()
    # despill magenta on the 2px rim
    eroded = cv2.erode(fg, np.ones((5, 5), np.uint8))
    rim = (fg == 1) & (eroded == 0)
    e = out[rim].astype(np.int16)
    m = np.minimum(e[:, 0], e[:, 2])
    excess = np.clip(m - e[:, 1], 0, 255) // 2
    e[:, 0] -= excess
    e[:, 2] -= excess
    out[rim] = np.clip(e, 0, 255).astype(np.uint8)
    alpha = (fg * 255).astype(np.uint8)
    alpha = cv2.GaussianBlur(alpha, (3, 3), 0)
    return np.dstack([out, alpha]), fg


def keep_main(fg: np.ndarray, min_ratio: float = 0.004) -> np.ndarray:
    n, labels, stats, _ = cv2.connectedComponentsWithStats(fg, 8)
    if n <= 1:
        return fg.astype(bool)
    total = fg.size
    keep = [i for i in range(1, n) if stats[i, cv2.CC_STAT_AREA] >= total * min_ratio * 0.05]
    return np.isin(labels, keep)


def trim(rgba: np.ndarray, mask: np.ndarray, pad: int = 6) -> np.ndarray:
    ys, xs = np.nonzero(mask)
    y0, y1 = max(0, ys.min() - pad), min(mask.shape[0], ys.max() + 1 + pad)
    x0, x1 = max(0, xs.min() - pad), min(mask.shape[1], xs.max() + 1 + pad)
    crop = rgba[y0:y1, x0:x1].copy()
    crop[~mask[y0:y1, x0:x1], 3] = 0
    return crop


def scale_to(img: np.ndarray, h: int | None = None, box: int | None = None) -> np.ndarray:
    ih, iw = img.shape[:2]
    s = h / ih if h else box / max(ih, iw)
    return cv2.resize(img, (max(1, round(iw * s)), max(1, round(ih * s))), interpolation=cv2.INTER_AREA)


def write(path: Path, img: np.ndarray, jpg: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    ext = ".jpg" if jpg else ".png"
    params = [cv2.IMWRITE_JPEG_QUALITY, 88] if jpg else [cv2.IMWRITE_PNG_COMPRESSION, 9]
    ok, buf = cv2.imencode(ext, img, params)
    if ok:
        path.write_bytes(buf.tobytes())  # imencode avoids non-ASCII path issues on Windows


def read(path: Path) -> np.ndarray | None:
    data = np.fromfile(str(path), dtype=np.uint8)
    return cv2.imdecode(data, cv2.IMREAD_COLOR) if data.size else None


def main() -> None:
    manifest: dict[str, dict] = {"bg": {}, "cg": {}, "sprites": {}, "icons": {}}
    for it in SPEC["items"]:
        src = RAW / f"{it['id']}.png"
        if not src.exists():
            print("missing", src.name)
            continue
        img = read(src)
        if img is None:
            print("unreadable", src.name)
            continue
        kind = it["kind"]
        if kind in ("bg", "board", "cg"):
            out = scale_to(img, h=round(img.shape[0] * BG_W / img.shape[1]))
            group = "cg" if kind == "cg" else "bg"
            rel = f"assets/{it['out']}.jpg"
            write(ROOT / rel, out, jpg=True)
            manifest[group][it["id"]] = rel
        elif kind == "sprite":
            rgba, fg = to_rgba(img)
            mask = keep_main(fg)
            spr = scale_to(trim(rgba, mask), h=SPRITE_H)
            rel = f"assets/{it['out']}.png"
            write(ROOT / rel, spr)
            manifest["sprites"][it["id"]] = rel
        elif kind == "sheet":
            cols, rows = it["grid"]
            rgba, fg = to_rgba(img)
            h, w = fg.shape
            n, labels, stats, cents = cv2.connectedComponentsWithStats(fg, 8)
            cells: dict[int, list[int]] = {i: [] for i in range(cols * rows)}
            for lab in range(1, n):
                if stats[lab, cv2.CC_STAT_AREA] < 80:
                    continue
                cx, cy = cents[lab]
                c = min(cols - 1, int(cx / (w / cols)))
                r = min(rows - 1, int(cy / (h / rows)))
                cells[r * cols + c].append(lab)
            for idx, name in enumerate(it["names"]):
                if not cells[idx]:
                    print("icon missing", name)
                    continue
                mask = np.isin(labels, cells[idx])
                icon = scale_to(trim(rgba, mask), box=ICON_SIZE)
                rel = f"assets/icons/{name}.png"
                write(ROOT / rel, icon)
                manifest["icons"][name] = rel
        print("ok", it["id"])
    js = "// generated by tools/process_assets.py\nexport const MANIFEST = " + json.dumps(manifest, indent=1) + ";\n"
    (ROOT / "src" / "data").mkdir(parents=True, exist_ok=True)
    (ROOT / "src" / "data" / "manifest.js").write_text(js, encoding="utf-8")
    print("manifest written:", {k: len(v) for k, v in manifest.items()})


if __name__ == "__main__":
    main()
