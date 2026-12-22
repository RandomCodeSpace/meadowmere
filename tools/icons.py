"""Packs the pictures of art/icons (rendered by art/build_icons.py) into the sheets the game loads. Needs Pillow and numpy.

    python tools/icons.py

public/icons/village.webp: 96 px tiles, ten to a row and twelve rows (ICON_COLUMNS, ICON_ROWS), in the order src/icons.ts lists them. It loads before play, so it has
a limit; new pictures go to the end, for a tile that moves would show the wrong picture until both files are new.
public/icons/emblems.webp: the emblems of the seven ages in one row of 192 px tiles, loaded when the first of them shows.
"""
import io
import os
import re

import numpy as np
from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SOURCE, OUT = os.path.join(ROOT, "art", "icons"), os.path.join(ROOT, "public", "icons")


def picture(name, tile):
    """One picture at `tile` px, made smaller without dark edges."""
    px = np.asarray(Image.open(os.path.join(SOURCE, name+".png")).convert("RGBA")).astype(np.float32)
    k = px.shape[0]//tile
    px[:, :, :3] *= px[:, :, 3:]/255
    px = px.reshape(tile, k, tile, k, 4).mean((1, 3))
    px[:, :, :3] *= 255/np.maximum(px[:, :, 3:], 1e-3)
    return Image.fromarray(px.clip(0, 255).round().astype(np.uint8), "RGBA")


def pack(file, names, tile, cols, rows, limit):
    assert len(names) <= cols*rows, len(names)
    sheet = Image.new("RGBA", (cols*tile, rows*tile))
    for i, name in enumerate(names):
        sheet.paste(picture(name, tile), (i % cols*tile, i//cols*tile))
    # The best quality that keeps to the limit; the outlines may lose a little more than the colours.
    for quality in range(88, 20, -2):
        out = io.BytesIO()
        sheet.save(out, "WEBP", quality=quality, alpha_quality=min(60, quality+10), method=6)
        if out.tell() <= limit:
            break
    with open(os.path.join(OUT, file), "wb") as f:
        f.write(out.getvalue())
    print(file, len(names), "pictures", sheet.size, "quality", quality, out.tell(), "bytes")


with open(os.path.join(ROOT, "src", "icons.ts"), encoding="utf8") as f:
    listed = [n.replace(" ", "-") for n in re.findall(r"^  \['([a-z ]+)', '", f.read(), re.M)]
pack("village.webp", listed, 96, 10, 12, 124_000)
pack("emblems.webp", [f"age-{i}" for i in range(1, 8)], 192, 7, 1, 45_000)
