"""Reference example showing how a model script uses art/common.py.

    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
        --python art/example_shed.py
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as c  # noqa: E402


def build_shed():
    c.reset_scene()
    parts = []
    # Stone base, plaster walls, timber corner posts.
    parts.append(c.box((0.86, 0.86, 0.10), (0, 0, 0.05), "stone"))
    parts.append(c.box((0.76, 0.76, 0.46), (0, 0, 0.33), "plaster"))
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(c.box((0.07, 0.07, 0.46), (sx * 0.37, sy * 0.37, 0.33), "wood_dark"))
    # Roof with the ridge along X, so the sloped side faces the camera's -Y view.
    parts.append(c.gable_roof(0.98, 0.98, 0.36, (0, 0, 0.56), "roof_red", ridge_along="x"))
    # Door and a window on the front (-Y) wall, a window on the visible +X wall.
    parts.append(c.box((0.20, 0.03, 0.32), (-0.12, -0.385, 0.26), "door"))
    parts.append(c.box((0.16, 0.03, 0.14), (0.18, -0.385, 0.38), "glass"))
    parts.append(c.box((0.03, 0.18, 0.14), (0.385, 0.0, 0.38), "glass"))
    return c.finish_model("example_shed", parts, footprint=(1, 1), max_tris=1500)


if __name__ == "__main__":
    build_shed()
