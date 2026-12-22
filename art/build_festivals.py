"""The decorations of the season festivals: three for each season, each to be had at its own festival only.

They stand in villages of every age, so they are made of what every age has: timber, cloth, straw, flowers, snow and
ice, and never of an age's walls or roofs. Each has one part that moves, and lights that keep their colour after dark
(OWN_LIGHTS in src/render/pack.ts). At most 700 triangles; no writing and no signs of any faith or country.

    blender -b --factory-startup --python art/build_festivals.py -- festival_kites
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agekit import *  # noqa: F401,F403

ROSE, ICE, VIOLET, EMBER, HONEY = "#FF6FA8", "#6FD8FF", "#9A6CFF", "#FF6A1F", "#FFD21F"
ROSE_D = "#F27EA9"
CREAM, RED, SKY, LEAF = "#FFF3DC", "#E2504A", "#4FB4E0", "#6BAA4F"
SNOW, SNOW_D = "#F6FBFF", "#D3E4F0"
FROST = ("#BFE6F5", "#9AD2EA", "#DDF3FB")
V = b.Vector


def sheet(points, color, faces=None):
    """A thin piece of cloth that is seen from both sides."""
    f = faces or [tuple(range(len(points)))]
    c.mesh(points, f, color)
    c.mesh(points, [tuple(reversed(x)) for x in f], color)


def pumpkin(x, y, r, color):
    ball(r, (x, y, r*.8), color, 1, scale=(1, 1, .82))
    cyl(.034, .1, (x, y, r*1.64), LEAF, 3)


def face_camera(degrees):
    """Turn all that is built so far, its moving part included."""
    b.turn(b.parts(), math.radians(degrees))
    r = b.Matrix.Rotation(math.radians(degrees), 3, "Z")
    for part, (pivot, axis) in list(c._parts.items()):
        c._parts[part] = (tuple(r @ V(pivot)), tuple(r @ V(axis)))


# ---- Spring --------------------------------------------------------------------------------

def kites():
    """The Kite Mast: a flock of paper kites on one tall pole, all pulling the same way."""
    cyl(.62, .07, (0, 0, .035), "#B9B3A4", 12)
    cone(.5, .3, .16, (0, 0, .14), LEAF, 10)
    for i, (x, y) in enumerate(around(7, .43, .3)):
        ball(.095, (x, y, .16), (ROSE_D, "flower_yellow", CREAM)[i % 3], 1)
    cyl(.066, 2.1, (0, 0, 1.15), LOG, 7)
    for z, col in ((.62, RED), (1.0, CREAM), (1.38, SKY)):
        cyl(.085, .13, (0, 0, z), col, 7)
    ball(.1, (0, 0, 2.24), GOLD, 1)
    # Where the wind blows: to the left and a little to the front, so that the faces turn to the camera.
    n = V((.55, -.62, .56)).normalized()
    u = V((.75, .66, 0)).normalized()
    v = n.cross(u)
    with b.moving("kites", (0, 0, 2.1), b.UP):
        flock = (((-.6, -.36, 2.6), .66, RED, CREAM, HONEY), ((.6, .36, 2.86), .62, SKY, CREAM, ROSE), ((-.06, -.62, 1.78), .5, "#F2B53C", RED, ICE),
                 ((.68, -.26, 2.06), .5, "#8B5FC0", "flower_pink", HONEY), ((-.42, .5, 3.3), .56, "#5FB07A", CREAM, ROSE))
        for k, (at, s, one, two, light) in enumerate(flock):
            o = V(at)
            top, left, right, foot = o+v*s*.62, o-u*s*.52, o+u*s*.52, o-v*s*.8
            back = o+n*-.05
            sheet([top, left, o, right, foot], one, [(0, 1, 2), (2, 3, 0)])
            sheet([top, left, o, right, foot], two, [(1, 4, 2), (4, 3, 2)])
            beam((0, 0, 2.12), back, .02, CREAM)
            # Its tail: two bows and a paper lantern, as light as the kite.
            p = foot
            for i in range(2):
                q = p-v*s*.3+u*s*(.16 if (i+k) % 2 else -.16)
                beam(p, q, .026, CREAM)
                sheet([q-u*.1+v*.06, q-u*.1-v*.06, q+u*.1+v*.06, q+u*.1-v*.06], one, [(0, 1, 3, 2)])
                p = q
            ball(.1, p-v*.07, light, 1)


# ---- Autumn --------------------------------------------------------------------------------

def straw_giant():
    """The Straw Giant: he sits on the last bales of the harvest and waves, a lantern on his knee."""
    box((1.3, .62, .4), (0, .36, .2), HAY[1])
    for x in (-.42, .42):
        box((.06, .64, .42), (x, .36, .205), "#B5553C")
    # Legs, with feet like brooms.
    for s in (-1, 1):
        beam((s*.24, .3, .55), (s*.34, -.34, .5), .3, HAY[2])
        beam((s*.34, -.32, .52), (s*.38, -.5, .12), .25, HAY[0])
        cone(.21, .11, .17, (s*.38, -.54, .085), HAY[3], 7)
        cyl(.2, .07, (s*.367, -.46, .24), RED, 7, (-18, 0, 0))
    # A body of sheaves, tied at the waist.
    cone(.45, .37, .42, (0, .34, .62), HAY[1], 7)
    cone(.38, .46, .4, (0, .34, 1.02), HAY[2], 7)
    cone(.46, .2, .16, (0, .34, 1.29), HAY[3], 7)
    cyl(.41, .07, (0, .34, .83), RED, 7)
    ball(.32, (0, .22, 1.57), HAY[1], 1)
    # A face: button eyes, a carrot of a nose, a stitched smile.
    for s in (-1, 1):
        box((.075, .05, .085), (s*.115, -.07, 1.62), "#3A2A20", (0, 0, s*18))
    cone(.065, .008, .24, (0, -.17, 1.54), "carrot", 6, (98, 0, 0))
    box((.2, .05, .035), (0, -.06, 1.41), "#7A4A2A")
    # Scarf and hat.
    cyl(.27, .1, (0, .3, 1.35), "#3F8A5E", 7)
    box((.14, .06, .34), (.2, -.1, 1.15), "#3F8A5E", (-6, 5, 0))
    cyl(.44, .05, (0, .31, 1.82), HAY[0], 9, (-20, 0, 0))
    cone(.28, .15, .3, (0, .37, 1.97), HAY[3], 7, (-20, 0, 0))
    cyl(.285, .08, (0, .34, 1.88), RED, 7, (-20, 0, 0))
    cone(.03, .1, .07, (.17, .06, 1.9), "#F59A2C", 6, (70, 0, 20))
    # The still arm rests on the knee and holds the lantern.
    beam((.36, .3, 1.2), (.62, .02, .95), .2, HAY[2])
    beam((.62, .02, .95), (.56, -.34, .86), .17, HAY[0])
    cone(.15, .02, .1, (.56, -.46, .82), "#7A4A2A", 4)
    cyl(.125, .22, (.56, -.46, .67), EMBER, 4)
    cyl(.15, .04, (.56, -.46, .55), "#7A4A2A", 4)
    with b.moving("arm", (-.36, .3, 1.2), b.FRONT):
        beam((-.34, .3, 1.2), (-.68, .2, 1.42), .2, HAY[2])
        beam((-.67, .2, 1.4), (-.74, .1, 1.86), .17, HAY[0])
        for i in range(3):
            a = (i-1)*.5
            beam((-.74, .1, 1.84), (-.74+.2*math.sin(a), .07, 1.84+.2*math.cos(a)), .05, HAY[3])
    # What the fields gave.
    for x, y, r, col in ((-.62, -.36, .2, "pumpkin"), (-.5, -.68, .14, "#F2B53C"), (.78, -.36, .17, "pumpkin_dark")):
        pumpkin(x, y, r, col)
    face_camera(34)


# ---- Winter --------------------------------------------------------------------------------

def crystal(foot, way, r, long, light):
    """A six-sided crystal: every other face lets its light through."""
    way = V(way).normalized()
    u = way.orthogonal().normalized()
    v = way.cross(u)
    foot = V(foot)
    ring = [foot+(u*math.cos(i*tau/6)+v*math.sin(i*tau/6))*r for i in range(6)]
    neck = [p+way*long*.74+(p-foot)*-.12 for p in ring]
    tip = foot+way*long+u*r*.2
    for odd in (0, 1):
        f = []
        for i in range(odd, 6, 2):
            j = (i+1) % 6
            f += [(i, j, 6+j, 6+i), (6+i, 6+j, 12)]
        c.mesh([*ring, *neck, tip], f, light if odd else FROST[2 if light == ICE else 0])


def ice_garden():
    """The Ice Lantern Garden: crystals that shine from within, and small domes of snow with a flame in each."""
    cyl(.98, .1, (0, 0, .05), SNOW_D, 12)
    cone(.92, .84, .08, (0, 0, .13), SNOW, 12)
    # The crystals grow out of one heap of snow.
    cone(.5, .3, .16, (-.12, .22, .22), SNOW, 9)
    for at, way, r, long, light in (((-.12, .24, .2), (-.05, .04, 1), .2, 1.56, ICE), ((-.32, .16, .2), (-.42, -.1, 1), .145, 1.02, VIOLET),
                                    ((.1, .2, .2), (.42, .02, 1), .15, 1.12, VIOLET), ((-.1, .42, .2), (-.12, .4, 1), .14, 1.1, ICE),
                                    ((-.06, .06, .2), (.12, -.46, 1), .125, .74, ICE), ((.2, .38, .2), (.62, .34, 1), .1, .66, ICE)):
        crystal(at, way, r, long, light)
    # Domes of snow, a warm light in every door.
    for x, y, s, a in ((-.52, -.44, 1, -6), (.18, -.64, .86, 14), (.68, -.12, .96, 40)):
        cone(.25*s, .2*s, .2*s, (x, y, .15+.1*s), SNOW, 8)
        cone(.2*s, .07*s, .15*s, (x, y, .15+.275*s), SNOW_D, 8)
        for q in (a-90, a-14):
            t = math.radians(q)
            box((.13*s, .06, .14*s), (x+.225*s*math.cos(t), y+.225*s*math.sin(t), .15+.07*s), HONEY, (0, 0, q+90))
    # Frost stars that go round the tallest crystal.
    with b.moving("stars", (-.17, .28, 1.3), b.UP):
        for i in range(4):
            a = i*tau/4+.5
            o = V((-.17+.46*math.cos(a), .28+.46*math.sin(a), 1.36+.13*(-1)**i))
            for k in range(3):
                d = V((.76*math.cos(k*tau/6), .65*math.cos(k*tau/6), math.sin(k*tau/6)))*.115
                beam(o-d, o+d, .042, CREAM if i % 2 else ICE)


if __name__ == "__main__":
    generate({"festival_kites": (kites, 2, 700), "festival_straw_giant": (straw_giant, 2, 700), "festival_ice_garden": (ice_garden, 2, 700)})
