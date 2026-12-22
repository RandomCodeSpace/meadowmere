"""One picture for every technology of the school (see docs/research.md), with the kit of build_icons.py.

    Blender -b --factory-startup --python art/build_research_icons.py [-- plough wheel ... | atlas]

One large object each, clear at 44 px and also when pale; no letters, numbers or arrows. Output:
art/icons/tech/<id>.png (192 px, transparent) and public/icons/research.webp: 96 px tiles, six to a
row, one row for each age in the order of ROWS, and the strip's own pictures in the last row.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np

import build_icons as k
import common as c
from build_icons import (BLUE, BLUE_D, BLUE_L, BROWN, BROWN_D, BROWN_L, CREAM, CREAM_D, GOLD, GOLD_D, GOLD_L, GREEN, GREEN_D, GREEN_L, INK,
                         RED, RED_D, SLATE, SLATE_D, SLATE_L, WHITE, apply, ball, box, disc, house, leaf, log, ring, rod, round_shape, slab, soft,
                         star_shape, tau, tilt, tube, villager, wheel)

ROWS = [
    ["digging_stick", "baskets", "stone_axe", "rope", "fire_keeping", "stories"],
    ["plough", "seed_drill", "wheel", "two_man_saw", "writing", "herbs"],
    ["crop_rotation", "herders", "water_power", "arches", "aqueduct", "printing"],
    ["steam_thresher", "canning", "steam_engine", "railway", "gas_light", "post"],
    ["tractor", "cold_store", "electricity", "crane", "tram", "radio"],
    ["greenhouse", "drip_watering", "clean_power", "recycling", "computers", "parks"],
    ["garden_towers", "pollinator_drones", "robots", "star_glass", "sky_trams", "weather_dome"],
    ["research", "scholar"],
]
ICONS = {}
SOIL, SOIL_D, SOIL_L = "#8A5A35", "#6A4226", "#A9744A"
STONE, STONE_D, STONE_L = "#B9B1A2", "#8E877A", "#D8D1C2"
COPPER, TEAL = "#C9774A", "#2F9084"


def icon(yaw=24, pitch=16, pad=1.1):
    def add(fn):
        ICONS[fn.__name__] = (fn, yaw, pitch, pad)
        return fn
    return add


def at(parts, x=0, y=0, z=0, s=1):
    from mathutils import Matrix
    for o in parts:
        o.matrix_world = Matrix.Translation((x, y, z)) @ Matrix.Scale(s, 4) @ o.matrix_world
        apply(o)
    return parts


def sprout(x, z, s=1, y=0):
    return [rod((x, y, z-.06*s), (x, y, z+.16*s), .024*s, GREEN_D), leaf((x, z+.08*s), .26*s, .16*s, 34, GREEN, .045, y), leaf((x, z+.08*s), .26*s, .16*s, 146, GREEN_L, .045, y-.02)]


def puff(x, z, s=1, y=0):
    return [ball(r*s, (x+dx*s, y, z+dz*s), WHITE, sub=2, smooth=True) for r, dx, dz in ((.13, 0, 0), (.1, .13, .03), (.09, .05, .12))]


def sheaf(x, z, s=1, y=0):
    return [rod((x+d*.3*s, y, z-.22*s), (x-d*.5*s, y, z+.14*s), .03*s, GOLD_D) for d in (-.3, 0, .3)] + \
           [ball(.075*s, (x-d*.62*s, y-.01, z+h*s), GOLD if i % 2 else GOLD_L, (.75, .75, 1.35), 1) for i, (d, h) in enumerate(((-.36, .2), (0, .27), (.36, .2), (-.18, .33), (.18, .33)))] + \
           [box(.17*s, .12*s, .07*s, (x, y, z-.03*s), RED, b=.015)]


def lit_window(x, y, z, w=.12, h=.13):
    return box(w, .03, h, (x, y, z), GOLD_L, b=.01)


# ---- 1 Hamlet --------------------------------------------------------------------------

@icon(8, 10)
def digging_stick():
    return [ball(.42, (0, 0, -.42), SOIL, (1.15, .8, .52), 2), ball(.13, (-.36, -.2, -.4), SOIL_L, (1, 1, .7), 1), rod((-.2, -.05, -.4), (.24, -.02, .52), .052, BROWN_L, .07, 9),
            rod((-.235, -.052, -.47), (-.16, -.05, -.32), .012, BROWN_D, .054, 9), rod((.085, -.03, .2), (.125, -.03, .29), .082, CREAM_D, .084, 9)]+sprout(.27, -.2, 1.15, -.12)


@icon(12, 20)
def baskets():
    parts = [soft(c.cone(.3, .42, .38, (0, 0, -.2), "#C98F4C", 14), .02)]
    for z, r in ((-.28, .35), (-.15, .385), (0, .425)):
        parts.append(tube([(r*math.cos(i*tau/12), r*math.sin(i*tau/12), z) for i in range(12)], .034, "#E8B674" if z == 0 else "#A86F34", True))
    parts.append(tube([(.41*math.cos(a), .04, .02+.5*math.sin(a)) for a in [i*math.pi/7 for i in range(8)]], .038, "#B57C42"))
    parts += [ball(.15, (x, y, z), col, (1, 1, 1.25), 3, True) for x, y, z, col in ((-.17, -.1, .08, "#FFF1DC"), (.03, .06, .13, "#F3D3A8"))]
    return parts+[ball(.09, (x, y, z), col, sub=2, smooth=True) for x, y, z, col in ((.16, -.2, .06, RED), (.28, -.08, .07, "#C43D52"), (.22, .06, .1, RED), (.05, -.24, .05, "#C43D52"))]


@icon(0, 6)
def stone_axe():
    block = [soft(c.cylinder(.34, .3, (0, .06, -.42), BROWN, 12), .02), apply(c.cylinder(.3, .02, (0, .06, -.262), "#EBC183", 12)), apply(c.cylinder(.17, .022, (0, .06, -.26), "#C98F54", 12))]
    head = [(-.32, -.08), (-.3, .1), (-.06, .16), (.18, .12), (.2, -.06), (-.04, -.1)]
    axe = [rod((.0, 0, -.12), (.0, 0, .62), .048, BROWN_L, .06, 9)]+at([slab(head, .15, SLATE, 0, .03)], .02, 0, .02, 1.12)+[slab([(-.37, -.05), (-.33, .11), (-.24, .12), (-.27, -.07)], .1, SLATE_L, -.01, .015)]
    axe += [tube([(-.07, -.1, z-.05), (.07, -.1, z+.05)], .022, CREAM_D) for z in (-.03, .05)]+[tube([(.07, -.1, z-.05), (-.07, -.1, z+.05)], .022, CREAM_D) for z in (-.03, .05)]
    return block+at(tilt(axe, 38), .1, -.06, -.1)


@icon(0, 4)
def rope():
    parts = [rod((-.46, .1, -.46), (.46, .1, .46), .085, BROWN, verts=9), rod((.46, .02, -.46), (-.46, .02, .46), .085, BROWN_L, verts=9)]
    parts += [rod((s*.455, y, s2*.455), (s*.475, y, s2*.475), .068, "#EBC183", verts=9) for s, y, s2 in ((-1, .1, -1), (1, .1, 1), (1, .02, -1), (-1, .02, 1))]
    for i, d in enumerate((-.11, -.037, .037, .11)):
        parts.append(tube([(d-.15, -.09, d+.15), (d, -.16, d), (d+.15, -.09, d-.15)], .04, "#F0D59A" if i % 2 else "#E0BC74"))
        parts.append(tube([(d-.15, -.1, -d-.15), (d, -.19, -d), (d+.15, -.1, -d+.15)], .04, "#E0BC74" if i % 2 else "#F0D59A"))
    return parts+[tube([(.1, -.15, -.1), (.2, -.17, -.26), (.12, -.17, -.4), (.24, -.17, -.5)], .036, "#F0D59A")]


def flame(x, z, s=1, y=0):
    drop = lambda r, h: [(x+s*px*r, z+s*pz*h) for px, pz in ((0, 1), (.42, .62), (.3, .5), (.62, .28), (.6, -.05), (.32, -.3), (-.32, -.3), (-.6, -.05), (-.66, .3), (-.34, .46), (-.3, .72))]
    return [slab(drop(.44, .6), .12, "#E8622C", y, .03), slab(drop(.3, .4), .08, "#F79B2E", y-.07, .02), slab(drop(.17, .24), .06, "#FFE07A", y-.12, .015)]


@icon(0, 14)
def fire_keeping():
    parts = [ball(.115, (.42*math.cos(a), .28*math.sin(a), -.36), (STONE, STONE_D, STONE_L)[i % 3], (1.1, 1, .85), 1) for i, a in enumerate(i*tau/9 for i in range(9))]
    return parts+[rod((-.27, -.06, -.33), (.24, .06, -.2), .062, BROWN, verts=8), rod((.27, -.08, -.33), (-.24, .06, -.2), .062, BROWN_L, verts=8)]+flame(0, -.02, 1.02, -.03)


@icon(10, 8)
def stories():
    seat = [rod((-.42, .04, -.36), (.22, .04, -.36), .14, BROWN, verts=12), rod((-.44, .04, -.36), (-.42, .04, -.36), .112, "#EBC183", verts=12), rod((-.45, .04, -.36), (-.42, .04, -.36), .06, "#C98F54", verts=12)]
    bubble = [slab(round_shape(.36, 26, (.08, .2), 1.18, .84), .14, CREAM, 0, .04), slab([(-.2, .02), (-.02, -.05), (-.26, -.2)], .13, CREAM, .001, .02)]
    return seat+bubble+[slab(star_shape(5, .24, .115, (.08, .2)), .07, GOLD, -.09, .02)]


# ---- 2 Village -------------------------------------------------------------------------

@icon(16, 14)
def plough():
    earth = [box(1.06, .5, .13, (0, .03, -.45), SOIL, b=.04), box(.62, .13, .07, (-.24, -.06, -.375), SOIL_D, b=.02)]+[ball(.09, (-.45+i*.13, -.17, -.36), SOIL_L, (1.1, .8, .75), 1) for i in range(5)]
    beam = [tube([(.5, -.02, -.1), (.2, -.02, .04), (-.05, -.02, -.02), (-.2, -.02, -.12)], .056, BROWN_L), tube([(-.08, -.02, -.24), (-.22, -.02, 0), (-.42, -.02, .32), (-.56, -.02, .36)], .05, BROWN)]
    return earth+beam+[rod((.02, -.02, -.24), (.02, -.02, .02), .045, BROWN_D), slab([(.3, -.4), (.02, -.17), (-.2, -.2), (-.12, -.41)], .1, SLATE_L, -.05, .02), rod((-.47, -.12, .33), (-.47, .1, .33), .035, BROWN_D)]


@icon(20, 14)
def seed_drill():
    parts = [slab([(-.36, .34), (.36, .34), (.2, -.04), (-.2, -.04)], .42, "#C9803F", 0, .03), box(.8, .48, .07, (0, 0, .35), BROWN_L, b=.02)]
    parts += [ball(.06, (x, y, .4), GOLD_L if i % 2 else GOLD, sub=1) for i, (x, y) in enumerate(((-.22, -.1), (-.08, -.14), (.07, -.09), (.21, -.13), (-.15, .06), (.02, .04), (.17, .07)))]
    parts += wheel(-.36, -.27, -.17, .22)+wheel(.36, -.27, -.17, .22)
    for x in (-.14, 0, .14):
        parts += [rod((x, -.2, -.02), (x, -.23, -.2), .03, SLATE_D)]+[ball(.032, (x, -.24, z), GOLD, sub=1) for z in (-.27, -.35)]
    return parts+[box(1.0, .4, .08, (0, -.05, -.45), SOIL, b=.03)]


@icon(18, 6)
def wheel_():
    parts = []
    for x, z, col in ((-.24, .2, "#E3C083"), (.26, .24, "#D3A864")):
        parts += [ball(.27, (x, .3, z), col, (.95, .7, 1.1), 2, True), rod((x, .3, z+.24), (x, .3, z+.33), .075, RED, verts=9), rod((x, .3, z+.32), (x, .3, z+.42), .07, col, .13, 9)]
    parts += [ring(.4, .062, (0, 0, 0), BROWN_D), ring(.4, .035, (0, -.05, 0), BROWN_L)]
    for i in range(8):
        a = i*tau/8
        parts.append(rod((.07*math.cos(a), 0, .07*math.sin(a)), (.39*math.cos(a), 0, .39*math.sin(a)), .037, "#D9A25F"))
    return parts+[disc(.12, .16, (0, -.01, 0), BROWN, 14, .02), disc(.055, .2, (0, -.02, 0), GOLD, 10, .01)]


@icon(12, 12)
def two_man_saw():
    parts = log((-.12, -.34, -.26), (.12, .34, -.26), .23)
    teeth = [(-.46+i*.0708, (-.13 if i % 2 else -.05)) for i in range(14)]
    blade = [slab(teeth+[(.46, .1), (0, .17), (-.46, .1)], .035, SLATE_L, -.04, .004)]
    return parts+blade+[rod((s*.47, -.04, -.03), (s*.5, -.04, .33), .05, RED if s < 0 else BLUE, .058, 9) for s in (-1, 1)]


@icon(8, 14)
def writing():
    sheet = [box(.78, .56, .035, (.0, .0, -.38), CREAM, (0, 0, -8), .01)]+[box(w, .035, .012, (x, y, -.357), "#A5875E", (0, 0, -8), .003) for w, x, y in ((.4, -.1, .1), (.44, -.09, -.02), (.3, -.17, -.14))]
    ink = [soft(c.cylinder(.16, .2, (.24, .06, -.26), "#35506B", 12), .04), apply(c.cylinder(.1, .07, (.24, .06, -.13), "#35506B", 12)), apply(c.cylinder(.075, .012, (.24, .06, -.093), INK, 12))]
    quill = [slab([(.21, -.2), (.1, .12), (-.1, .32), (-.2, .56), (.06, .46), (.2, .26), (.25, .02)], .05, WHITE, -.05, .012), slab([(.21, -.2), (.1, .12), (-.1, .32), (-.2, .56), (.0, .3), (.13, .1)], .055, BLUE_L, -.055, .012), tube([(.24, -.05, -.16), (.17, -.09, .1), (.02, -.09, .33), (-.18, -.09, .54)], .014, CREAM_D)]
    return sheet+ink+quill


@icon(0, 4)
def herbs():
    parts = []
    for lean, h, col in ((-34, .74, GREEN_D), (34, .74, GREEN), (-17, .86, GREEN), (17, .86, GREEN_L), (0, .92, GREEN_D)):
        a = math.radians(90+lean)
        X = lambda t: (t*h*math.cos(a), -.3+t*h*math.sin(a))
        parts.append(rod((-.1*math.cos(a), 0, -.48), (X(.9)[0], 0, X(.9)[1]), .022, GREEN_D))
        for t in (.42, .6, .78):
            parts += [leaf(X(t), .24, .12, 90+lean+s*48, col, .04, -.03*(t+.2)) for s in (-1, 1)]
        parts.append(leaf(X(.86), .22, .12, 90+lean, col, .04, -.05))
    # Lavender between the leaves: herbs for tea and healing, not a bunch of flowers.
    for lean in (-26, 9, 27):
        a = math.radians(90+lean)
        for i in range(5):
            t = .72+.075*i
            parts.append(ball(.052-.005*i, (t*math.cos(a)+(.022 if i % 2 else -.022), -.13, -.3+t*math.sin(a)), "#9B7BDB" if i % 2 else "#B89AEE", (1, .7, 1.15), 1))
    return parts+[box(.22, .16, .12, (0, 0, -.24), RED, b=.04), slab([(0, -.24), (.2, -.14), (.18, -.34)], .06, RED_D, -.08, .01), slab([(0, -.24), (-.2, -.14), (-.18, -.34)], .06, RED_D, -.08, .01)]


# ---- 3 Town ----------------------------------------------------------------------------

@icon(45, 34)
def crop_rotation():
    parts = [box(1.02, 1.02, .16, (0, 0, -.16), SOIL, b=.03), box(.05, 1.0, .05, (0, 0, -.06), CREAM_D, b=.01)]
    for i in range(3):
        for j in range(5):
            x, y = -.42+i*.15, -.4+j*.2
            parts += [rod((x, y, -.1), (x, y, .1), .022, GOLD_D), ball(.062, (x, y, .16), GOLD if (i+j) % 2 else GOLD_L, (.85, .85, 1.5), 1)]
    for i in range(2):
        for j in range(4):
            x, y = .15+i*.23, -.36+j*.24
            parts += [ball(.1, (x, y, -.02), GREEN if (i+j) % 2 else GREEN_L, (1, 1, .75), 1), ball(.055, (x, y, .05), GREEN_L, sub=1)]
    return parts


@icon(0, 0)
def herders():
    head = k.sheep()
    crook = tube([(.38, .1, -.6), (.38, .1, .0), (.38, .1, .3), (.37, .1, .52), (.24, .1, .62), (.1, .1, .54), (.12, .1, .42)], .045, BROWN_L)
    return at(head, -.12, 0, -.12, .95)+[crook, rod((.38, .06, -.02), (.38, .06, .09), .066, RED, verts=10)]


@icon(18, 6)
def water_power():
    parts = [ring(.36, .045, (0, y, .08), BROWN_D) for y in (-.1, .1)]
    for i in range(10):
        a = i*tau/10
        parts.append(box(.2, .28, .04, (.38*math.cos(a), 0, .08+.38*math.sin(a)), BROWN_L if i % 2 else "#D9A25F", (0, -math.degrees(a), 0), .008))
    for i in range(5):
        a = i*tau/5+.3
        parts.append(rod((0, -.11, .08), (.35*math.cos(a), -.11, .08+.35*math.sin(a)), .03, BROWN))
    parts += [disc(.09, .32, (0, 0, .08), SLATE_D, 12, .01), box(1.1, .5, .16, (0, 0, -.42), BLUE, b=.05), box(1.0, .1, .05, (0, -.2, -.33), BLUE_L, b=.02)]
    parts += [ball(r, (x, y, z), col, sub=2, smooth=True) for r, x, y, z, col in ((.09, -.34, -.2, -.26, WHITE), (.07, -.2, -.24, -.27, BLUE_L), (.06, -.46, -.16, -.12, BLUE_L), (.045, -.5, -.2, .04, WHITE), (.07, .3, -.22, -.28, WHITE))]
    return parts


def arch_of(x, z, r, wide, d, y=0, n=7, tone=(STONE, STONE_L), key=None):
    parts = []
    for i in range(n):
        a0, a1 = i*math.pi/n, (i+1)*math.pi/n
        pts = [(x+q*math.cos(a), z+q*math.sin(a)) for q, a in ((r, a0+.02), (r+wide, a0+.02), (r+wide, a1-.02), (r, a1-.02))]
        parts.append(slab(pts, d, tone[i % 2], y, .015))
    if key:
        w = .5*wide
        parts.append(slab([(x-w*.62, z+r-.03), (x+w*.62, z+r-.03), (x+w, z+r+wide+.09), (x-w, z+r+wide+.09)], d+.1, key, y, .02))
    return parts


@icon(20, 8)
def arches():
    parts = arch_of(0, -.02, .25, .19, .34, key=GOLD)
    for s in (-1, 1):
        parts += [box(.2, .34, .18, (s*.345, 0, z), (STONE_L, STONE)[i % 2], b=.018) for i, z in enumerate((-.12, -.3))]+[box(.27, .4, .09, (s*.345, 0, -.44), STONE_D, b=.02)]
    return parts


@icon(20, 12)
def aqueduct():
    parts = []
    for x in (-.27, .27):
        parts += arch_of(x, -.08, .155, .11, .26, n=5)
    parts += [box(.13, .28, .4, (x, 0, -.27), (STONE_L, STONE, STONE_L)[i], b=.015) for i, x in enumerate((-.49, 0, .49))]
    parts += [box(1.16, .28, .1, (0, 0, .23), STONE_L, b=.015), box(1.16, .06, .13, (0, -.12, .32), STONE, b=.012), box(1.16, .06, .13, (0, .12, .32), STONE, b=.012), box(1.14, .19, .06, (0, 0, .34), BLUE, b=.01)]
    return parts+[tube([(.57, 0, .35), (.65, 0, .3), (.68, 0, .1), (.68, 0, -.2)], .06, BLUE_L), ball(.1, (.67, -.02, -.32), WHITE, (1.1, 1, .7), 2, True)]


@icon(22, 14)
def printing():
    parts = [box(.12, .2, .9, (s*.34, .04, 0), BROWN, b=.02) for s in (-1, 1)]+[box(.86, .24, .15, (0, .04, .4), BROWN_L, b=.025), box(.9, .56, .12, (0, 0, -.26), BROWN_L, b=.02), box(.94, .3, .09, (0, .04, -.46), BROWN_D, b=.02)]
    parts += [rod((0, .02, -.02), (0, .02, .5), .055, SLATE, verts=10)]+[ring(.062, .017, (0, .02, z), SLATE_L, .3) for z in (.1, .2, .3)]+[rod((-.04, -.02, .2), (.42, -.24, .24), .032, SLATE_D), ball(.06, (.44, -.25, .245), RED, sub=2), box(.52, .4, .09, (0, .0, -.05), SLATE_D, b=.02)]
    return parts+[box(.44, .46, .025, (0, -.24, -.185), WHITE, (6, 0, 0), .006)]+[box(w, .035, .012, (x, y, -.168-.1*(-.2-y)), "#8D7350", (6, 0, 0), .002) for w, x, y in ((.3, 0, -.3), (.3, 0, -.38), (.18, -.06, -.46))]


# ---- 4 Steam Town ----------------------------------------------------------------------

@icon(20, 12)
def steam_thresher():
    parts = [box(.8, .42, .4, (.06, 0, .0), RED, b=.03), box(.84, .46, .07, (.06, 0, .22), CREAM, b=.02), slab([(-.34, .18), (-.34, -.18), (-.6, -.26), (-.56, .0)], .34, RED_D, 0, .02), rod((.28, .02, .22), (.28, .02, .52), .06, SLATE_D, .075, 10)]
    parts += [disc(.14, .05, (.12, -.23, .02), GOLD, 14, .01), disc(.075, .05, (-.16, -.23, .06), GOLD, 12, .01), tube([(-.16, -.25, .135), (.12, -.25, .16)], .014, INK), tube([(-.16, -.25, -.015), (.12, -.25, -.12)], .014, INK)]
    return parts+wheel(-.18, -.22, -.3, .16, INK)+wheel(.32, -.22, -.28, .19, INK)+puff(.3, .62, .75)+sheaf(-.5, -.16, 1.0, -.3)


@icon(0, 14)
def canning():
    def tin(x, y, z, s):
        return at([soft(c.cylinder(.24, .5, (0, 0, 0), SLATE_L, 20), .012), apply(c.cylinder(.246, .3, (0, 0, -.01), CREAM, 20))]+[tube([(.24*math.cos(i*tau/12), .24*math.sin(i*tau/12), h) for i in range(12)], .022, SLATE, True) for h in (-.25, .25)]+[apply(c.cylinder(.2, .012, (0, 0, .256), "#E6ECF0", 20))], x, y, z, s)
    parts = tin(-.21, .14, .04, 1.05)+tin(.17, -.12, -.12, 1.12)
    return parts+[slab([(.1, -.02), (.25, -.02), (.175, -.27)], .05, "#F08A2E", -.4, .02), leaf((.175, -.03), .13, .07, 70, GREEN, .03, -.4), leaf((.175, -.03), .13, .07, 112, GREEN_L, .03, -.41), ball(.09, (-.25, -.12, .06), RED, (1, .4, 1), 2, True)]


@icon(18, 10)
def steam_engine():
    parts = [rod((-.4, 0, .0), (.26, 0, .0), .24, TEAL, verts=16), rod((-.44, 0, .0), (-.4, 0, .0), .25, GOLD_D, verts=16)]+[rod((x, 0, 0), (x+.045, 0, 0), .252, GOLD, verts=16) for x in (-.2, .06)]
    parts += [rod((-.24, 0, .2), (-.24, 0, .52), .065, SLATE_D, .09, 12), soft(c.cylinder(.09, .13, (.02, 0, .27), GOLD, 12), .03), box(.86, .5, .1, (0, 0, -.38), SLATE_D, b=.02), box(.13, .36, .2, (-.26, 0, -.26), BROWN_D, b=.02), box(.13, .36, .2, (.1, 0, -.26), BROWN_D, b=.02)]
    parts += [ring(.25, .038, (.3, -.26, -.08), RED), disc(.06, .12, (.3, -.26, -.08), GOLD, 10, .01)]+[rod((.3, -.26, -.08), (.3+.24*math.cos(a), -.26, -.08+.24*math.sin(a)), .02, RED_D) for a in [i*tau/6 for i in range(6)]]
    return parts+[rod((-.12, -.27, -.02), (.42, -.31, .02), .022, SLATE_L)]+puff(-.24, .64, 1.0)


@icon(24, 12)
def railway():
    parts = [rod((-.44, 0, .04), (.14, 0, .04), .17, RED, verts=14), rod((-.47, 0, .04), (-.44, 0, .04), .175, INK, verts=14), disc(.05, .03, (0, 0, 0), GOLD, 8, .005), box(.34, .4, .44, (.3, 0, .1), RED, b=.02), box(.42, .5, .06, (.3, 0, .34), INK, b=.02), box(.18, .03, .16, (.3, -.205, .18), BLUE_L, b=.01), box(.96, .38, .09, (0, 0, -.16), INK, b=.02)]
    parts += [rod((-.32, 0, .18), (-.32, 0, .4), .05, INK, .085, 12), ball(.075, (-.08, 0, .21), GOLD, sub=2, smooth=True), slab([(-.5, -.12), (-.5, -.27), (-.64, -.27)], .32, GOLD, 0, .01)]
    for x in (-.34, -.1, .3):
        parts += [disc(.12 if x < .2 else .14, .05, (x, -.22, -.24), GOLD_D, 14, .01), disc(.05, .06, (x, -.23, -.24), RED, 10, .005)]
    parts += [rod((-.34, -.27, -.24), (.3, -.27, -.24), .02, SLATE_L)]+[box(1.24, .05, .045, (0, y, -.4), SLATE_L, b=.005) for y in (-.2, .2)]+[box(.09, .6, .05, (x, 0, -.44), BROWN, b=.01) for x in (-.5, -.25, 0, .25, .5)]
    return parts+puff(-.3, .54, .95)


@icon(14, 6)
def gas_light():
    iron = "#2F4A5C"
    parts = [soft(c.cone(.17, .1, .12, (0, 0, -.56), iron, 10), .015), rod((0, 0, -.52), (0, 0, .0), .045, iron, .035, 10), ball(.06, (0, 0, -.2), iron, sub=2), rod((-.17, 0, -.03), (.17, 0, -.03), .022, iron)]
    parts += [soft(c.cone(.15, .23, .36, (0, 0, .2), "#FFDD7A", 6), .01), ball(.1, (0, -.17, .18), "#FFF6D0", (1, .8, 1.5), 2, True), apply(c.cone(.29, .05, .15, (0, 0, .45), iron, 6)), ball(.045, (0, 0, .55), GOLD, sub=1), apply(c.cylinder(.17, .04, (0, 0, .02), iron, 6))]
    return parts+[rod((.15*math.cos(a), .15*math.sin(a), .03), (.235*math.cos(a), .235*math.sin(a), .38), .018, iron) for a in [i*tau/6 for i in range(6)]]+[rod((.38*math.cos(a), .02, .22+.38*math.sin(a)), (.5*math.cos(a), .02, .22+.5*math.sin(a)), .027, GOLD) for a in (-.35, .35, math.pi-.35, math.pi+.35)]


@icon(18, 10)
def post():
    parts = [soft(c.cylinder(.27, .84, (0, .02, -.08), RED, 18), .02), ball(.28, (0, .02, .34), RED, (1, 1, .52), 3, True), soft(c.cylinder(.31, .07, (0, .02, .33), RED_D, 18), .02), soft(c.cylinder(.31, .1, (0, .02, -.5), INK, 18), .02), box(.34, .06, .055, (0, -.245, .17), INK, b=.012), box(.26, .04, .2, (0, -.25, -.12), CREAM, b=.012)]
    return parts+at([box(.42, .05, .28, (0, 0, 0), WHITE, b=.012), slab([(-.2, .13), (.2, .13), (0, -.03)], .03, CREAM_D, -.03, .006), disc(.045, .03, (0, -.045, -.02), RED, 12, .005)], .02, -.31, .27, 1)


# ---- 5 Electric City -------------------------------------------------------------------

@icon(14, 8)
def tractor():
    green = "#3E9A4A"
    parts = [box(.52, .3, .24, (-.22, 0, .0), green, b=.04), box(.1, .32, .2, (-.46, 0, -.01), GOLD, b=.02), box(.36, .38, .1, (.2, 0, -.04), green, b=.02), box(.44, .46, .06, (.2, 0, .46), green, b=.02), rod((-.26, -.06, .12), (-.26, -.06, .4), .032, SLATE_D, .038, 8)]
    parts += [rod((x, y, 0), (x, y, .45), .025, SLATE_D) for x in (.03, .38) for y in (-.18, .18)]+[box(.16, .22, .2, (.27, 0, .1), BROWN, b=.03), tube([(.02, 0, .1), (.08, 0, .2)], .02, INK), ring(.075, .018, (.09, -.02, .22), INK)]
    parts += [disc(.32, .16, (.22, -.25, -.2), INK, 18, .03), disc(.18, .18, (.22, -.26, -.2), GOLD, 14, .015), disc(.06, .2, (.22, -.27, -.2), RED, 10, .01), disc(.17, .12, (-.38, -.21, -.34), INK, 14, .025), disc(.09, .14, (-.38, -.22, -.34), GOLD, 12, .01)]
    return parts+[box(.07, .03, .09, (.22+.32*math.cos(a), -.25, -.2+.32*math.sin(a)), "#5B4634", (0, -math.degrees(a), 0), .008) for a in [i*tau/12 for i in range(12)]]


@icon(16, 10)
def cold_store():
    parts = [box(.8, .1, .98, (.02, .2, 0), "#7FB6D3", b=.02), box(.6, .1, .8, (.02, .14, 0), "#D9F1FA", b=.02), box(.62, .22, .05, (.02, .06, .04), SLATE_L, b=.01), box(.62, .22, .05, (.02, .06, -.3), SLATE_L, b=.01)]
    door = box(.09, .62, .98, (-.42, -.12, 0), "#A6D8EE", (0, 0, -14), .03)
    cheese = [slab([(-.12, .07), (.28, .07), (.28, .24), (-.12, .14)], .2, GOLD, -.02, .01), ball(.035, (.04, -.13, .12), GOLD_D, (1, .4, 1), 1), ball(.045, (.18, -.13, .15), GOLD_D, (1, .4, 1), 1)]
    food = [ball(.1, (-.12, -.02, -.18), RED, sub=2, smooth=True), ball(.1, (.08, -.03, -.18), GREEN_L, sub=2, smooth=True), soft(c.cylinder(.07, .17, (.24, -.02, -.19), WHITE, 12), .02)]
    ice = [apply(c.cone(.035, .004, h, (x, .02, .39-h/2), WHITE, 6, (180, 0, 0))) for x, h in ((-.2, .16), (-.1, .1), (.0, .19), (.12, .12), (.22, .17))]
    flake = [rod((.36-.16*math.cos(a), -.2, -.4-.16*math.sin(a)), (.36+.16*math.cos(a), -.2, -.4+.16*math.sin(a)), .024, WHITE) for a in (0, tau/6, tau/3)]
    return parts+[door, rod((-.36, -.38, -.06), (-.36, -.38, .14), .025, SLATE_D)]+cheese+food+ice+flake


@icon(8, 4)
def electricity():
    parts = [ball(.33, (0, 0, .16), "#FFE27A", (1, 1, 1.03), 3, True), soft(c.cone(.13, .24, .17, (0, 0, -.13), "#FFD75E", 16), .01), ball(.09, (-.15, -.25, .28), WHITE, (1, .5, 1.2), 2, True)]
    parts += [soft(c.cylinder(r, .06, (0, 0, z), col, 14), .015) for r, z, col in ((.14, -.24, SLATE_L), (.145, -.305, SLATE), (.135, -.37, SLATE_L))]+[ball(.07, (0, 0, -.42), INK, (1, 1, .7), 2)]
    bolt = slab([(.05, .36), (-.13, .12), (-.02, .12), (-.06, -.06), (.13, .19), (.02, .19)], .06, "#E8762C", -.33, .012)
    return parts+[bolt]+[rod((.42*math.cos(a), .02, .17+.42*math.sin(a)), (.55*math.cos(a), .02, .17+.55*math.sin(a)), .03, GOLD) for a in (-.2, .5, 1.05, math.pi-1.05, math.pi-.5, math.pi+.2)]


@icon(14, 8)
def crane():
    y = "#F2B134"
    parts = [box(.34, .34, .1, (-.16, 0, -.54), SLATE_D, b=.02)]+[rod((-.16+sx*.08, sy*.08, -.5), (-.16+sx*.08, sy*.08, .4), .024, y) for sx in (-1, 1) for sy in (-1, 1)]
    parts += [rod((-.24, -.085, z), (-.08, -.085, z+.18), .016, GOLD_D) for z in (-.46, -.28, -.1, .08, .22)]+[rod((-.08, -.085, z), (-.24, -.085, z+.18), .016, GOLD_D) for z in (-.46, -.28, -.1, .08, .22)]
    parts += [rod((-.52, 0, .44), (.56, 0, .44), .04, y), apply(c.cone(.12, .02, .2, (-.16, 0, .55), y, 4, (0, 0, 45))), rod((-.16, 0, .64), (.44, 0, .46), .012, INK), rod((-.16, 0, .64), (-.48, 0, .46), .012, INK), box(.17, .2, .2, (-.46, 0, .35), SLATE, b=.02), box(.17, .19, .17, (-.05, -.08, .32), RED, b=.02), box(.1, .02, .08, (-.04, -.18, .33), BLUE_L, b=.005)]
    return parts+[rod((.36, 0, .42), (.36, 0, .1), .014, INK), rod((.36, 0, .1), (.18, 0, -.04), .012, INK), rod((.36, 0, .1), (.54, 0, -.04), .012, INK), box(.52, .13, .11, (.36, 0, -.1), COPPER, b=.015)]


@icon(30, 10)
def tram():
    parts = [box(.44, .84, .3, (0, 0, -.2), RED, b=.04), box(.43, .82, .3, (0, 0, .09), CREAM, b=.03), box(.48, .9, .08, (0, 0, .28), RED_D, b=.03), box(.32, .02, .2, (0, -.42, .1), BLUE_L, b=.015), box(.03, .025, .21, (0, -.43, .1), CREAM, b=.004), ball(.065, (0, -.44, -.18), GOLD_L, (1, .5, 1), 2, True), box(.4, .05, .06, (0, -.43, -.33), INK, b=.015)]
    parts += [box(.02, .15, .18, (.22, y, .1), BLUE_L, b=.01) for y in (-.27, -.05, .17, .33)]+[box(.4, .14, .14, (0, y, -.38), INK, b=.03) for y in (-.24, .24)]
    parts += [box(.26, .05, .08, (0, -.42, .33), GOLD, b=.015), rod((0, .1, .3), (0, -.12, .52), .02, INK), rod((0, .1, .3), (0, .3, .52), .02, INK), rod((-.14, -.12, .53), (.14, -.12, .53), .02, SLATE_D)]
    return parts+[box(.05, 1.05, .04, (x, 0, -.47), SLATE_L, b=.005) for x in (-.15, .15)]+[rod((0, -.6, .56), (0, .6, .56), .012, INK)]


@icon(16, 8)
def radio():
    parts = [slab([(-.44, -.32), (.36, -.32), (.36, .1), (.26, .26), (-.04, .34), (-.34, .26), (-.44, .1)], .3, "#A8632F", 0, .04), slab(round_shape(.17, 18, (-.17, .04)), .04, CREAM, -.16, .01)]
    parts += [box(.022, .02, .3, (x, -.185, .04), "#C98F54", b=.004) for x in (-.27, -.17, -.07)]+[box(.24, .03, .13, (.17, -.155, .08), GOLD_L, b=.01), rod((.19, -.18, .04), (.22, -.18, .13), .009, RED)]+[disc(.055, .06, (x, -.17, -.2), INK if x else GOLD, 12, .01) for x in (-.2, .0, .2)]
    note = lambda x, z, s: [ball(.07*s, (x, -.1, z), BLUE, (1.2, .6, .9), 2, True), rod((x+.065*s, -.1, z), (x+.065*s, -.1, z+.26*s), .018*s, BLUE), slab([(x+.055*s, z+.27*s), (x+.2*s, z+.17*s), (x+.055*s, z+.17*s)], .035, BLUE, -.1, .005)]
    return parts+note(.42, .34, 1.0)+note(.2, .46, .8)


# ---- 6 Green City ----------------------------------------------------------------------

@icon(24, 14)
def greenhouse():
    glass, frame = "#BFE9EE", WHITE
    parts = [box(.86, .56, .1, (0, 0, -.42), BROWN_L, b=.02)]+at(sprout(-.22, -.24, 1.0, -.1)+sprout(.05, -.24, 1.35, -.12)+sprout(.28, -.24, .95, -.08), 0, -.22, 0)
    parts += [box(.8, .02, .44, (0, .25, -.14), glass, b=.004), slab([(-.41, .08), (.41, .08), (0, .44)], .02, glass, .25, .004), box(.02, .5, .44, (.4, 0, -.14), glass, b=.004)]
    for y in (-.27, .27):
        parts += [tube([(-.41, y, -.38), (-.41, y, .08), (0, y, .45)], .024, frame), tube([(.41, y, -.38), (.41, y, .08), (0, y, .45)], .024, frame), rod((-.41, y, .08), (.41, y, .08), .02, frame)]
    parts += [rod((x, -.27, z), (x, .27, z), .024, frame) for x, z in ((-.41, .08), (.41, .08), (0, .45), (-.2, .265), (.2, .265))]
    n = math.degrees(math.atan2(.37, .41))
    return parts+[box(.5, .5, .016, (.205, 0, .27), glass, (0, n, 0), .003), box(.2, .5, .016, (-.31, 0, .172), glass, (0, -n, 0), .003)]


@icon(10, 8)
def drip_watering():
    parts = [ball(.42, (0, 0, -.46), SOIL, (1.15, .8, .46), 2), rod((-.56, .02, .42), (.56, .02, .42), .045, INK, verts=10), rod((.0, .02, .42), (.0, .02, .32), .05, SLATE_D, .03, 10)]+sprout(0, -.24, 1.7, -.02)
    drop = lambda x, z, s: [ball(.075*s, (x, -.02, z), BLUE, (1, .8, 1), 2, True), apply(c.cone(.066*s, .004, .13*s, (x, -.02, z+.08*s), BLUE, 12))]
    return parts+drop(0, .2, 1.0)+[rod((x, .02, .42), (x, .02, .34), .035, SLATE_D, .022, 8) for x in (-.36, .36)]+drop(-.36, .1, .85)+drop(.36, -.02, .85)+[box(.09, .1, .12, (x, .02, .42), GREEN, b=.02) for x in (-.5, .5)]


@icon(16, 10)
def clean_power():
    parts = [rod((.26, .1, -.5), (.26, .1, .24), .045, WHITE, .03, 10), disc(.06, .12, (.26, .04, .27), SLATE, 12, .015)]
    for a in (90, 210, 330):
        parts.append(leaf((.26, .27), .42, .12, a+12, WHITE, .035, -.02))
    panel = [box(.62, .05, .46, (0, 0, 0), "#2D5F9E", b=.012)]+[box(.014, .06, .44, (x, 0, 0), SLATE_L, b=.002) for x in (-.155, 0, .155)]+[box(.6, .06, .014, (0, 0, z), SLATE_L, b=.002) for z in (-.08, .08)]+[box(.66, .04, .5, (0, .012, 0), SLATE_L, b=.012)]
    from mathutils import Matrix
    for o in panel:
        o.matrix_world = Matrix.Translation((-.2, -.16, -.16)) @ Matrix.Rotation(math.radians(-34), 4, "X") @ o.matrix_world
        apply(o)
    return parts+panel+[rod((-.2, -.06, -.5), (-.2, -.08, -.2), .035, SLATE_D), box(1.1, .5, .07, (0, 0, -.52), GREEN, b=.03)]


@icon(16, 12)
def recycling():
    parts = [soft(c.cone(.25, .34, .72, (0, 0, -.12), GREEN_D, 4, (0, 0, 45)), .02), box(.56, .56, .09, (0, 0, .28), GREEN, b=.03), box(.4, .1, .06, (0, .1, .35), GREEN_D, b=.02)]
    return parts+[disc(.17, .03, (0, -.24, -.08), CREAM, 18, .005), leaf((-.09, -.17), .27, .17, 48, GREEN, .04, -.275), tube([(-.1, -.3, -.18), (.0, -.31, -.08), (.07, -.31, -.01)], .012, GREEN_D)]+[disc(.08, .06, (s*.19, -.19, -.47), INK, 12, .01) for s in (-1, 1)]


@icon(14, 12)
def computers():
    parts = [box(.86, .08, .58, (0, .08, .14), SLATE_D, b=.035), box(.76, .02, .47, (0, .035, .14), "#8FE0F0", b=.01), rod((0, .1, -.18), (0, .1, -.08), .05, SLATE), box(.36, .24, .04, (0, .1, -.24), SLATE, b=.015)]
    parts += [slab([(-.33, -.04), (-.18, .12), (-.05, .02), (.1, .22), (.33, .28), (.33, -.06), (-.33, -.06)], .012, "#4BC0A0", .02, .002), ball(.055, (-.23, .015, .27), GOLD_L, (1, .3, 1), 2, True)]
    keys = [box(.74, .26, .05, (0, -.24, -.33), CREAM, b=.015)]+[box(.07, .05, .025, (-.3+i*.1, -.31+j*.07, -.3), (SLATE_L if (i+j) % 5 else "#F28A4E"), b=.008) for i in range(7) for j in range(3)]
    return parts+keys


@icon(16, 10)
def parks():
    return [box(1.06, .66, .08, (0, .04, -.5), GREEN, b=.03)]+[rod((.26, .1, -.48), (.26, .1, .0), .07, BROWN, .05)]+[ball(r, (x, y, z), col, sub=1) for r, x, y, z, col in ((.3, .24, .12, .22, GREEN), (.2, .02, .06, .1, GREEN_D), (.2, .44, .04, .12, "#5BA238"), (.2, .26, 0, .4, GREEN_L))]\
        + [box(.6, .08, .05, (-.18, y, -.27), col, b=.012) for y, col in ((-.24, "#D9A25F"), (-.14, "#C98F54"))]+[box(.6, .04, .09, (-.18, -.08, z), "#E0AA66", b=.012) for z in (-.15, -.03)]+[box(.05, .2, .2, (x, -.17, -.38), SLATE_D, b=.01) for x in (-.4, .04)]


# ---- 7 Sky City ------------------------------------------------------------------------

@icon(14, 12)
def garden_towers():
    parts = []
    for i, (r, z) in enumerate(((.32, -.46), (.3, -.22), (.28, .02), (.25, .26))):
        parts += [soft(c.cylinder(r, .07, (0, 0, z), WHITE, 18), .02), apply(c.cylinder(r*.72, .18, (0, 0, z+.12), "#A5E4EC", 18))]
        parts += [ball(.07, (r*.93*math.cos(a), r*.93*math.sin(a), z+.06), (GREEN, GREEN_L, "#5BA238")[j % 3], (1, 1, .8), 1) for j, a in enumerate(i*.3+j*tau/10 for j in range(10))]
    return parts+[ball(.2, (0, 0, .46), "#A5E4EC", (1.05, 1.05, .8), 3, True), soft(c.cylinder(.22, .05, (0, 0, .45), WHITE, 18), .015), ball(.045, (0, 0, .64), GOLD, sub=1)]


@icon(12, 8)
def pollinator_drones():
    flower = [rod((.02, .04, -.62), (.02, .04, -.34), .032, GREEN_D), leaf((.02, -.52), .26, .14, 20, GREEN, .04, .04)]+[ball(.11, (.02+.17*math.cos(a), .02, -.26+.13*math.sin(a)), "#F28FA5", (1, .6, .9), 2, True) for a in [i*tau/6 for i in range(6)]]+[ball(.09, (.02, -.06, -.26), GOLD, (1, .7, 1), 2, True)]
    body = [ball(.2, (0, 0, .22), GOLD, (1.35, 1, .9), 3, True)]+[apply(c.cylinder(r, .055, (x, 0, .22), INK, 16, (0, 90, 0))) for x, r in ((-.09, .186), (.06, .19))]+[ball(.055, (.2, -.13, .25), "#9FE8F2", sub=2, smooth=True)]
    for s in (-1, 1):
        body += [rod((s*.14, -.02, .3), (s*.36, -.04, .42), .022, SLATE_D), soft(c.cylinder(.19, .02, (s*.36, -.04, .45), "#D9F1FA", 16), .004), ball(.035, (s*.36, -.04, .47), INK, sub=1)]
    return flower+body+[tube([(-.1, -.1, .08), (-.1, -.12, -.02), (.02, -.12, -.06)], .015, SLATE_D)]


@icon(14, 6)
def robots():
    parts = [box(.46, .34, .4, (0, 0, -.12), WHITE, b=.09), box(.2, .03, .13, (0, -.175, -.1), "#7FE0EC", b=.02), box(.52, .36, .34, (0, -.01, .28), WHITE, b=.1), box(.42, .04, .2, (0, -.18, .28), "#24465C", b=.05)]+[ball(.045, (s*.1, -.205, .29), "#7FE8F2", (1, .5, 1.25), 2, True) for s in (-1, 1)]
    parts += [rod((0, 0, .44), (0, 0, .55), .018, SLATE), ball(.045, (0, 0, .57), GOLD, sub=2, smooth=True)]+[box(.15, .22, .12, (s*.12, -.02, -.42), SLATE_D, b=.035) for s in (-1, 1)]
    parts += [tube([(s*.25, -.02, .0), (s*.4, -.08, -.02), (s*.42, -.2, .1)], .05, SLATE) for s in (-1, 1)]+[ball(.07, (s*.42, -.22, .12), WHITE, sub=2, smooth=True) for s in (-1, 1)]
    return parts+[box(1.14, .13, .12, (0, -.26, .02), COPPER, b=.015)]


@icon(20, 6)
def star_glass():
    parts = [box(.8, .07, .9, (0, 0, 0), "#C6EEF6", b=.03), box(.06, .1, .98, (-.42, 0, 0), WHITE, b=.02), box(.06, .1, .98, (.42, 0, 0), WHITE, b=.02), box(.9, .1, .06, (0, 0, .46), WHITE, b=.02), box(.9, .1, .06, (0, 0, -.46), WHITE, b=.02)]
    parts += [slab([(-.34, .1), (-.02, .42), (.1, .42), (-.34, -.02)], .012, WHITE, -.04, .003), slab([(.34, -.2), (.1, -.42), (.18, -.42), (.34, -.28)], .012, WHITE, -.04, .003)]
    return parts+[slab(star_shape(5, .29, .135, (0, -.02)), .08, GOLD, -.07, .025), slab(star_shape(5, .16, .076, (0, -.02)), .03, GOLD_L, -.12, .01), slab(star_shape(4, .12, .04, (.38, .4)), .04, WHITE, -.12, .008)]


@icon(18, 8)
def sky_trams():
    parts = [rod((-.3, 0, .14), (.3, 0, .14), .23, WHITE, verts=18), ball(.23, (-.3, 0, .14), WHITE, (1.15, 1, 1), 3, True), ball(.23, (.3, 0, .14), WHITE, (1.15, 1, 1), 3, True), box(.94, .47, .05, (0, 0, .04), "#49C0D6", b=.02)]
    parts += [box(.13, .03, .13, (x, -.222, .19), "#8FE0F0", b=.03) for x in (-.28, -.09, .1, .29)]+[soft(c.cylinder(.05, .1, (0, 0, .4), GOLD, 10), .01), tube([(-.34, 0, .4), (0, 0, .46), (.34, 0, .4)], .018, SLATE_L)]
    return parts+[ball(r, (x, y, z), col, (1.1, .9, .85), 2, True) for r, x, y, z, col in ((.24, -.3, -.04, -.32, WHITE), (.27, .02, -.08, -.3, WHITE), (.22, .33, -.04, -.33, "#EAF4FA"), (.17, -.5, 0, -.38, "#EAF4FA"), (.16, .52, 0, -.4, WHITE))]


@icon(20, 12)
def weather_dome():
    parts = [box(1.02, .84, .08, (0, 0, -.44), GREEN, b=.04)]+at(house(0, 0, 0, .72), 0, 0, -.13)
    for i in range(4):
        a = i*math.pi/4
        parts.append(tube([(.45*math.cos(t)*math.cos(a), .45*math.cos(t)*math.sin(a), -.4+.62*math.sin(t)) for t in [j*math.pi/8 for j in range(9)]], .017, "#A9E4F0"))
    parts += [tube([(.45*q*math.cos(i*tau/16), .45*q*math.sin(i*tau/16), z) for i in range(16)], .017, "#A9E4F0", True) for q, z in ((1, -.4), (.86, -.08))]+[ball(.045, (0, 0, .23), GOLD, sub=1)]
    return parts+[ball(r, (x, -.02, z), col, (1.1, .8, .85), 2, True) for r, x, z, col in ((.14, -.3, .5, "#8FA3B5"), (.17, -.12, .54, "#A5B7C6"), (.14, .07, .5, "#8FA3B5"))]+[rod((x, -.3, z), (x-.03, -.3, z-.11), .02, BLUE) for x, z in ((-.5, .3), (-.52, .02), (.4, .4), (.52, .16), (.54, -.12))]


# ---- The strip's own -------------------------------------------------------------------

@icon(0, 24)
def research():
    parts = [slab([(0, -.02), (.52, .04), (.52, .0), (0, -.07)], .74, RED_D, 0, .008), slab([(0, -.02), (-.52, .04), (-.52, .0), (0, -.07)], .74, RED, 0, .008)]
    for s in (-1, 1):
        parts.append(slab([(0, -.0), (s*.12, .08), (s*.3, .1), (s*.49, .07), (s*.49, .03), (0, -.03)], .66, CREAM, 0, .008))
        parts += [box(.26, .03, .012, (s*.28, y, .105), "#B99868", b=.003) for y in (-.2, -.06, .08)]
    spark = [slab(star_shape(4, .24, .07, (0, .44)), .07, GOLD, 0, .012), slab(star_shape(4, .12, .04, (0, .44)), .03, WHITE, -.045, .006), slab(star_shape(4, .1, .034, (.26, .3)), .05, GOLD_L, 0, .008), slab(star_shape(4, .09, .03, (-.25, .33)), .05, GOLD_L, 0, .008)]
    return parts+at(spark, 0, -.06, -.02)


@icon(0, 4)
def scholar():
    parts = villager(None, "#6B4123", z=.06, s=1.05, shirt=BLUE_D)
    cap = [soft(c.cylinder(.3, .12, (0, .05, .28), "#3B2A5E", 14), .02), box(.72, .72, .05, (0, .02, .37), "#4A3676", (0, 0, 45), .012), ball(.04, (0, .02, .41), GOLD, sub=1), tube([(0, .02, .41), (.3, -.18, .4), (.34, -.22, .24)], .016, GOLD), ball(.045, (.34, -.22, .2), GOLD, (.8, .8, 1.4), 1)]
    book = [slab([(0, -.46), (.26, -.4), (.26, -.16), (0, -.22)], .06, RED, -.34, .012), slab([(0, -.46), (-.26, -.4), (-.26, -.16), (0, -.22)], .06, RED_D, -.34, .012), slab([(0, -.2), (.24, -.145), (.24, -.17), (0, -.23)], .05, CREAM, -.33, .004), slab([(0, -.2), (-.24, -.145), (-.24, -.17), (0, -.23)], .05, CREAM, -.33, .004)]
    return parts+cap+book


def atlas(tile=96, cols=6):
    rows = len(ROWS)
    sheet = np.zeros((rows*tile, cols*tile, 4), np.float32)
    s = k.SIZE//tile
    for r, names in enumerate(ROWS):
        for i, name in enumerate(names):
            img = bpy.data.images.load(os.path.join(k.OUT, name+".png"))
            px = np.empty(k.SIZE*k.SIZE*4, np.float32)
            img.pixels.foreach_get(px)
            px = px.reshape(k.SIZE, k.SIZE, 4)
            px[:, :, :3] *= px[:, :, 3:]
            px = px.reshape(tile, s, tile, s, 4).mean((1, 3))
            px[:, :, :3] /= np.maximum(px[:, :, 3:], 1e-5)
            y = (rows-1-r)*tile
            sheet[y:y+tile, i*tile:(i+1)*tile] = px
            bpy.data.images.remove(img)
    out = bpy.data.images.new("atlas", cols*tile, rows*tile, alpha=True)
    out.pixels.foreach_set(sheet.ravel())
    path = os.path.join(c.ROOT, "public", "icons", "research.webp")
    out.filepath_raw = path
    out.file_format = "WEBP"
    out.save(quality=88)
    print("ATLAS", sum(map(len, ROWS)), os.path.getsize(path))


if __name__ == "__main__":
    ICONS["wheel"] = ICONS.pop("wheel_")
    k.ICONS, k.OUT = ICONS, os.path.join(c.ROOT, "art", "icons", "tech")
    os.makedirs(k.OUT, exist_ok=True)
    asked = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else [n for row in ROWS for n in row]
    for one in asked:
        if one != "atlas":
            try:
                k.render(one)
            except Exception as e:
                print("FAIL", one, repr(e))
    if "atlas" in asked or "--" not in sys.argv:
        atlas()
