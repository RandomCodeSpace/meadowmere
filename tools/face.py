"""Cuts the icons and the loading picture out of what art/build_face.py has rendered (art/face, not committed).

    blender -b --factory-startup --python art/build_face.py -- icon_bay icon_mask splash_wide
    python tools/face.py
"""
import os

from PIL import Image

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
FACE, ICONS = os.path.join(ROOT, "art", "face"), os.path.join(ROOT, "public", "icons")


def picture(name, width):
    im = Image.open(os.path.join(FACE, name+".png")).convert("RGB")
    return im.resize((width, round(im.height*width/im.width)), Image.LANCZOS)


# iOS cuts the corners itself, and shows black where a touch icon is see-through: so none has corners or holes.
for file, name, width in (("icon-1024", "icon_bay", 1024), ("icon-512", "icon_bay", 512), ("icon-192", "icon_bay", 192),
                          ("apple-touch-icon", "icon_bay", 180), ("icon-maskable-512", "icon_mask", 512)):
    im = picture(name, width)
    if width == 512:  # every phone keeps these for offline play: 256 well chosen colours are a third of the size
        im = im.quantize(palette=im.quantize(256, Image.Quantize.MAXCOVERAGE, kmeans=8), dither=Image.Dither.FLOYDSTEINBERG)
    im.save(os.path.join(ICONS, file+".png"), optimize=True)
picture("splash_wide", 2000).save(os.path.join(ICONS, "splash.webp"), quality=80, method=6)
