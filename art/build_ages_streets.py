"""The streets of the seven ages: two more homes for each age, to stand beside the first one.

    Blender -b --factory-startup --python art/build_ages_streets.py [-- cottage_a1_2 cottage_a4_3 ...]

A street must look like one town of many houses: the materials of the age stay, and the outline changes. Each age
has a wide house, a tall one, one with its long side or its door to the right (+X), and one with some garden.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agekit import *  # noqa: F401,F403
from build_ages_services import awning, frustum, pipe, slab, solid
from build_ages_work import gas_lamp, hip, lean_roof

EARTH = "#BFA57A"
PLASTER, BUTTER, ROSE = "#F6E7C8", "#F7DDA0", "#EDB9A0"
TRIM = "#E9D6AE"
LAWN = "#8CC752"
TIMBER_BLUE = "#425779"


# ---- Shared pieces ---------------------------------------------------------------------

def put(build, x=0., y=0., z=0., turn=0., s=1.):
    """Build something round the origin, then size it, turn it (degrees) and set it down; moving parts come along."""
    before, known = set(b.parts()), set(c._parts)
    build()
    b.bpy.context.view_layer.update()
    r = b.Matrix.Rotation(math.radians(turn), 4, "Z")
    m = b.Matrix.Translation((x, y, z)) @ r @ b.Matrix.Scale(s, 4)
    for o in later(before):
        o.matrix_world = m @ o.matrix_world
    for part in set(c._parts)-known:
        pivot, axis = c._parts[part]
        c._parts[part] = (tuple(m @ b.Vector(pivot)), tuple(r @ b.Vector(axis)))
    b.bpy.context.view_layer.update()


def door(x, y, z, w, h, color, side=False):
    """A door that opens, in the front wall at y or in the right-hand wall at x."""
    put(lambda: b.entrance(0, 0, 0, w, h, color), x, y, z, 90 if side else 0)


def shut_door(x, y, z, w, h, color, side=False, frame=b.dark):
    """A door that stays shut: a house has one that moves."""
    def build():
        b.arch(0, -.014, 0, w+.05, h+.03, frame, .06)
        b.arch(0, -.045, 0, w-.06, h-.04, color)
        ball(.03, (w*.22, -.075, h*.42), GOLD)
    put(build, x, y, z, 90 if side else 0)


def roof_x(x, y, z, span, depth, rise, rows, cols, colors, gable=None, lift=.07):
    """Tiles on a ridge that runs left to right, with the finer slope to the front; `gable` fills the ends."""
    def build():
        b.tiles(0, 0, lift, span, depth, rise, rows, cols, colors)
        if gable:
            c.gable_roof(span*1.72, depth-.18, rise*.98, (0, 0, 0), gable, "y")
    put(build, x, y, z, -90)


def picket(p, q, color, n, h=.2, rail=None, s=.036, top=0.):
    """A low garden fence from p to q."""
    for i in range(n):
        t = i/(n-1)
        box((s, s, h), (p[0]+(q[0]-p[0])*t, p[1]+(q[1]-p[1])*t, h/2+top), color)
    beam((*p, h*.68+top), (*q, h*.68+top), s*.8, rail or color)


def flowers(x, y, w, d, n, z=0.):
    """A bed of flowers, its plants in one or two rows."""
    for i in range(n):
        u, v = ((i+.5)/n-.5)*w, (.25 if i % 2 else -.25)*d
        if d > w:
            u, v = (.25 if i % 2 else -.25)*w, ((i+.5)/n-.5)*d
        ball(.065, (x+u, y+v, z+.05), ("leaf", "leaf_light")[i % 2])
        ball(.045, (x+u+.01, y+v-.02, z+.12), ("flower_pink", "flower_yellow", "flower_white", "flower_red")[i % 4])


def masonry(p, q, z0, z1, style, out=.006):
    """Broken courses of stone or brick on any upright wall that runs from p to q, the outside to the right of the way."""
    width, height, colors = {"stone": (.3, .165, ("#C6C1AE", "#B3B3A8", "#D7CDB5", "#BAB6A4")),
                             "brick": (.225, .106, ("#DA6545", "#CC5136", "#B64734", "#E47853"))}[style]
    length = math.dist(p, q)
    ux, uy = (q[0]-p[0])/length, (q[1]-p[1])/length
    rows, v, f, tint = round((z1-z0)/height), [], [], []
    for i in range(rows):
        a, j = 0., 0
        while a < length-.02:
            step = width*(.5 if i % 2 and j == 0 else 1)
            e = min(length, a+step)
            if (i+2*j) % 3:
                lo, hi = z0+(z1-z0)*i/rows+.007, z0+(z1-z0)*(i+1)/rows-.007
                k = len(v)
                v += [(p[0]+ux*u+uy*out, p[1]+uy*u-ux*out, zz) for u, zz in ((a+.007, lo), (e-.007, lo), (e-.007, hi), (a+.007, hi))]
                f.append((k, k+1, k+2, k+3))
                tint.append((i*3+j*7+i*j) % len(colors))
            a, j = e, j+1
    o = c.mesh(v, f)
    for col in colors:
        o.data.materials.append(c.mat(col))
    for face, t in zip(o.data.polygons, tint):
        face.material_index = t


def cone_roof(x, y, z, r, h, rows, n, colors, flare=0.):
    """A round pointed roof of slates in overlapping courses."""
    for k in range(rows):
        size = lambda f: r*(1-f)*(1-flare*math.sin(math.pi*f))
        r0, r1 = size(k/rows)+.015, max(size((k+1)/rows), .02)
        z0, z1 = z+h*k/rows-.02, z+h*(k+1)/rows+.015
        v = [(x+rr*math.cos((i+k*.5)*tau/n), y+rr*math.sin((i+k*.5)*tau/n), zz) for rr, zz in ((r0, z0), (r1, z1)) for i in range(n)]
        o = c.mesh(v, [tuple(reversed(range(n)))]+[(i, (i+1) % n, n+(i+1) % n, n+i) for i in range(n)]+[tuple(range(n, 2*n))], colors[0])
        for col in colors[1:]:
            o.data.materials.append(c.mat(col))
        for face in o.data.polygons:
            face.material_index = (face.index*5+k*3+face.index*k) % len(colors)


# ---- Hamlet: straw and wattle ------------------------------------------------------------

def home_1_2():
    """The long house: a low straw roof from front to back, its door on the long side under a hood."""
    soft_box((1.72, 1.96, .06), (.02, 0, .03), EARTH, .02)
    x = -.26
    box((.82, 1.4, .5), (x, .02, .3), WATTLE)
    for s in (-1, 1):
        cyl(.41, .5, (x, .02+s*.5, .3), WATTLE, 12)
    for i in range(9):
        cyl(.034, .52, (x+.415, -.62+.16*i, .31), WATTLE_D, 5)
    for i in range(5):
        a = -math.pi/2+(i-2)*.52
        cyl(.034, .52, (x+.425*math.cos(a), -.48+.425*math.sin(a), .31), WATTLE_D, 5)
    for z in (.18, .42):
        box((.86, 1.0, .035), (x, .02, z), "#A8783F")
        cyl(.427, .035, (x, -.48, z), "#A8783F", 12)
    put(lambda: straw_roof(1.98, 1.24, .5, .92), x, .02, 0, 90)
    # The doorway stands out to the right, under straw.
    box((.36, .56, .62), (x+.5, .1, .33), WATTLE)
    door(x+.69, .1, .05, .42, .54, "#8A5A30", True)
    for s in (-1, 1):
        box((.62, .5, .1), (x+.56, .1+s*.17, .8), STRAW[1+(s > 0)], (-s*36, 0, 0))
        cyl(.04, .72, (x+.8, .1+s*.32, .36), b.wood, 6)
    cyl(.05, .62, (x+.57, .1, .96), STRAW[0], 6, (0, 90, 0))
    # Crossed poles over the front end.
    for s in (-1, 1):
        beam((x-s*.05, -.6, 1.16), (x+s*.2, -.68, 1.66), .05, b.light)
    # Woven cloths on a line, pots by the door, a hearth.
    for y in (-.92, -.36):
        cyl(.03, .66, (.72, y, .33), b.wood, 6)
    beam((.72, -.92, .62), (.72, -.36, .62), .025, STRAW[3])
    for y, col, band in ((-.77, "#D8553F", "#F4D98B"), (-.51, "#2F8F86", "#F4D98B")):
        box((.03, .23, .4), (.72, y, .42), col)
        for z in (.36, .5):
            box((.036, .23, .05), (.72, y, z), band)
    for u, v, r in ((.72, .56, .12), (.84, .78, .09), (.6, .82, .1)):
        ball(r, (u, v, r*.95+.04), "#C06A3E")
        cyl(r*.6, r*.5, (u, v, r*1.95+.04), "#8E4527", 7)
    for i in range(3):
        cyl(.055, .3, (.02+.11*i-.0, -.9, .1), LOG, 6, (90, 0, 0))


def saddle_roof(x, y, length, span, eave, low, tip):
    """A straw roof whose ridge hangs between two high ends that lean out over the gables (front to back)."""
    n, rows = 6, 4
    ridge = lambda v: low+(tip-low)*abs(v)**1.8

    def at(s, t, v, up=0.):
        run = length/2*(1+.24*(1-t))*v
        return (x+s*span/2*t, y+run, ridge(v)*(1-t)+eave*t-.09*math.sin(math.pi*t)*(1-t*.4)+up)
    for s in (-1, 1):
        for k in range(rows):
            t0, t1 = max(0, k/rows-.02), (k+1)/rows+.03
            v = [at(s, t, -1+2*i/n, up) for t, up in ((t0, .03), (t1, .06), (t1, -.05), (t0, -.05)) for i in range(n+1)]
            m = n+1
            f = [(q*m+i, q*m+i+1, (q+1) % 4*m+i+1, (q+1) % 4*m+i) for q in range(4) for i in range(n)]
            f += [tuple(q*m for q in range(4)), tuple(q*m+n for q in range(4))]
            solid(v, f, STRAW[(k+1) % 3])
        for i in range(8):
            p = at(s, 1.02, -.92+1.84*i/7)
            cone(.065, .02, .16, (p[0], p[1], p[2]-.05), STRAW[i % 3], 4)
    pts = [(x, y+length/2*1.24*v, ridge(v)+.06) for v in [-1.06+2.12*i/8 for i in range(9)]]
    pipe(pts, .06, STRAW[0], 6)
    for v in (-.5, 0, .5):
        for s in (-1, 1):
            beam((x, y+length/2*v*1.24, ridge(v)+.12), (x+s*.17, y+length/2*v*1.2, ridge(v)-.1), .04, b.dark)
    for s in (-1, 1):  # painted ends of the ridge
        ball(.075, (x, y+s*length/2*1.32, tip+.09), "roof_red")


def home_1_3():
    """The stilt house: high on poles, a ladder to its deck, a roof with two horns."""
    cyl(.92, .05, (0, 0, .025), EARTH, 16)
    for u in (-.5, .1, .7):
        for v in (-.72, 0, .62):
            cyl(.05, .62, (u-.1, v, .33), b.wood, 6)
    box((1.42, 1.62, .08), (0, -.06, .64), b.light)
    for i in range(7):
        box((.02, 1.63, .012), (-.6+.2*i, -.06, .684), b.dark)
    box((1.04, .98, .52), (0, .16, .92), WATTLE)
    for i in range(7):
        cyl(.03, .52, (-.5+.166*i, -.335, .92), WATTLE_D, 5)
        cyl(.03, .52, (.525, -.32+.16*i, .92), WATTLE_D, 5)
    for z in (.8, 1.06):
        box((1.07, 1.01, .03), (0, .16, z), "#A8783F")
    # The gable: a warm window over the door.
    b.prism([(-.5, 1.16), (.5, 1.16), (0, 1.74)], -.3, .07, WATTLE)
    for s in (-1, 1):
        beam((s*.5, -.35, 1.14), (0, -.38, 1.72), .045, b.wood)
    cyl(.1, .05, (0, -.35, 1.36), "#53372A", 8, (90, 0, 0))
    cyl(.07, .06, (0, -.36, 1.36), "#FFDE86", 8, (90, 0, 0))
    door(-.1, -.36, .69, .38, .48, "#8A5A30")
    box((.05, .24, .2), (.535, .2, .95), "#53372A")
    box((.06, .17, .14), (.54, .2, .95), "#FFC35B")
    saddle_roof(0, .14, 1.32, 1.56, 1.02, 1.62, 1.92)
    # A rail of poles, and the ladder.
    for u in (-.68, .28, .68):
        cyl(.03, .32, (u, -.83, .82), b.wood, 5)
    beam((.28, -.83, .92), (.68, -.83, .92), .035, STRAW[3])
    beam((.68, -.83, .92), (.68, -.3, .92), .035, STRAW[3])
    cyl(.03, .32, (.68, -.32, .82), b.wood, 5)
    for u in (-.42, -.12):
        beam((u, -.99, .03), (u, -.8, .86), .045, b.light)
    for i in range(5):
        beam((-.45, -.985+.036*i, .1+.13*i), (-.09, -.985+.036*i, .1+.13*i), .035, b.wood)
    # Below: a net of gourds, firewood, a jar.
    for i in range(5):
        cyl(.055, .42, (.76, -.3+.11*(i % 3)+.05*(i//3), .1+.095*(i//3)), LOG, 6, (0, 90, 0))
        cyl(.037, .43, (.76, -.3+.11*(i % 3)+.05*(i//3), .1+.095*(i//3)), LOG_E, 6, (0, 90, 0))
    ball(.13, (.36, -.72, .16), "#C06A3E")
    cyl(.075, .06, (.36, -.72, .3), "#8E4527", 7)
    ball(.085, (.12, -.6, .1), "pumpkin")
    b.shrub(-.8, .5, .13)


# ---- Village: logs and shingles ----------------------------------------------------------

def home_2_2():
    """The loft house: a small foot of field stone, a wide log storey above it, a stair to the gallery."""
    box((1.72, 1.6, .1), (0, .06, .05), b.slate)
    b.wall("stone", (1.02, .9, .62), (.06, .26, .4), "stone")
    # Beams carry the upper floor out over the foot.
    for u in (-.55, -.18, .24, .62):
        box((.09, 1.5, .09), (u, .1, .74), b.dark)
    box((1.6, 1.52, .07), (.03, .1, .81), b.light)
    put(lambda: logs(1.24, .96, 0, 4, .076), .04, .3, .84)
    roof_x(.04, .22, 1.4, .82, 1.74, .74, 5, 7, SHINGLE, LOG)
    for s in (-1, 1):  # barge boards on the gable to the right
        beam((.93, .22-s*.04, 2.23), (.93, .22+s*.84, 1.39), .08, b.light)
        beam((.94, .22+s*.04, 2.14), (.94, .22-s*.14, 2.36), .07, b.light)
    for z, w in ((1.52, .95), (1.72, .6)):
        box((.05, w, .035), (.79, .3, z), LOG_D)
    b.window(.79, .28, 1.62, .24, .26, side=True)
    # The gallery with its posts and rail; hearts of red and flowers.
    for u in (-.7, -.2, .36, .78):
        cyl(.036, .62, (u, -.6, 1.14), LOG, 6)
    for z in (1.0, 1.14):
        beam((-.2, -.6, z), (.78, -.6, z), .035, b.light)
        beam((.78, -.6, z), (.78, -.2, z), .035, b.light)
    for i in range(5):
        ball(.07, (-.1+.19*i, -.65, 1.16), "leaf")
        ball(.05, (-.1+.19*i, -.7, 1.22), ("flower_red", "flower_yellow", "flower_pink")[i % 3])
    door(-.34, -.22, .85, .36, .52, "#A4552E")
    b.window(.32, -.24, 1.16, .26, .26, shutters="roof_red")
    b.window(.74, .3, 1.14, .24, .26, side=True, shutters="roof_red", flowers=True)
    # The stair climbs along the front from the right.
    for i in range(6):
        box((.15, .28, .05), (.32-.15*i+.13, -.84, .14+.125*i), LOG_E)
    for v in (-.97, -.71):
        beam((.5, v, .08), (-.36, v, .78), .055, b.wood)
    box((.5, .3, .06), (-.5, -.8, .81), b.light)
    for u in (-.72, -.3):
        cyl(.036, .8, (u, -.92, .4), LOG, 6)
    beam((-.72, -.92, 1.04), (-.72, -.62, 1.04), .035, b.light)
    beam((-.72, -.92, 1.04), (-.3, -.92, 1.04), .035, b.light)
    cyl(.034, .3, (-.72, -.92, .95), LOG, 6)
    cyl(.034, .3, (-.3, -.92, .95), LOG, 6)
    # The store below, barrels, a stone chimney at the back.
    shut_door(.575, .26, .1, .34, .44, "#6E4826", True, b.pale)
    b.barrel(.72, -.28, .13, .1)
    b.barrel(.78, .72, .12, .1)
    stone_chimney(-.42, .52, 1.6, 2.3, .28)
    b.shrub(-.84, -.3, .13)


def home_2_3():
    """The low cabin: long from front to back, a veranda down its right side, a kitchen garden."""
    soft_box((1.94, 1.9, .05), (0, 0, .025), "#C49A62", .015)
    x = -.4
    box((1.04, 1.62, .1), (x, .12, .08), b.slate)
    put(lambda: logs(.88, 1.4, 0, 5, .074), x, .14, .12)
    c.gable_roof(.9, 1.36, .54, (x, .14, .83), LOG, "y")
    for k in range(3):
        box((.88*(1-k/3.4), 1.39, .035), (x, .14, .91+.15*k), LOG_D)
    b.tiles(x, .14, .76, .62, 1.72, .62, 4, 7, SHINGLE)
    for s in (-1, 1):
        beam((x, -.75, 1.47), (x+s*.66, -.75, .78), .075, b.light)
    # A porch with its own little gable stands before the door.
    box((.58, .86, .07), (.33, .12, .1), b.light)
    roof_x(.32, .12, .86, .36, .66, .3, 2, 3, SHINGLE, LOG, .04)
    for y in (-.2, .44):
        cyl(.04, .76, (.54, y, .48), LOG, 6)
        beam((.54, y, .3), (.1, y, .3), .035, b.light)
    beam((.54, -.24, .86), (.54, .48, .86), .06, b.light)
    door(.055, .12, .13, .38, .54, "#A4552E", True)
    b.window(.06, .68, .5, .22, .26, side=True, shutters="roof_red", flowers=True)
    # A great hearth of field stone fills the front end.
    stone_chimney(x-.02, -.72, 0, 1.92, .5)
    for s in (-1, 1):
        b.window(x+s*.36, -.6, .5, .16, .22)
    # Beds of cabbages and pumpkins, a fence of split rails.
    for i, y in enumerate((-.78, -.5)):
        box((.92, .2, .08), (.4, y, .07), "soil")
        for j in range(5):
            u = .03+.185*j
            if i:
                ball(.075, (u, y, .14), "leaf_light")
                ball(.042, (u, y-.02, .2), "#D9EFA0")
            else:
                ball(.07, (u, y, .14), ("pumpkin", "leaf")[j % 2])
    for u, v in ((-.05, -.96), (.42, -.96), (.95, -.96), (.95, -.5), (.95, -.02)):
        cyl(.032, .3, (u, v, .15), b.wood, 5)
    for z in (.13, .24):
        beam((-.05, -.96, z), (.95, -.96, z), .034, b.light)
        beam((.95, -.96, z), (.95, -.02, z), .034, b.light)
    b.barrel(.78, .84, .13, .05)
    # A bench under the window.
    box((.13, .34, .045), (.2, .76, .2), LOG_E)
    for v in (.64, .88):
        box((.1, .05, .15), (.2, v, .11), b.wood)


# ---- Town: field stone and slate ---------------------------------------------------------

def home_3_2():
    """The round tower house: a pointed slate roof, and a low wing with the kitchen."""
    box((1.88, 1.8, .13), (0, 0, .065), b.slate)
    x, y, r, n = -.3, -.02, .6, 14
    cyl(r, 1.32, (x, y, .79), "#A69F92", n)
    rim = [(x+r*math.cos((i+.5)*tau/n-math.pi/2), y+r*math.sin((i+.5)*tau/n-math.pi/2)) for i in range(n)]
    for i in range(-3, 6):
        masonry(rim[i-1], rim[i], .15, 1.44, "stone")
    cyl(r+.04, .07, (x, y, .16), b.pale, n)
    cyl(r+.05, .08, (x, y, .86), b.pale, n)
    cyl(r+.06, .08, (x, y, 1.45), b.pale, n)
    cone_roof(x, y, 1.47, .82, 1.02, 6, 14, SLATE, .1)
    cyl(.03, .22, (x, y, 2.54), GOLD, 6)
    ball(.06, (x, y, 2.62), GOLD)
    # The low wing behind, its gable to the right.
    b.wall("stone", (.9, .92, .72), (.36, .4, .48), "stone")
    roof_x(.37, .4, .82, .56, 1.12, .56, 4, 5, SLATE, "#A69F92")
    for s in (-1, 1):
        beam((.94, .4, 1.44), (.94, .4+s*.58, .84), .07, b.pale)
    b.window(.815, .4, .52, .32, .32, side=True, shutters=TIMBER_BLUE, flowers=True, style="stone")
    b.window(.6, -.06, .52, .26, .3, style="stone", flowers=True)
    stone_chimney(.66, .62, .95, 1.86, .26)
    # The door, three windows up the stair, and a dormer.
    b.arch(x, y-r-.0, .13, .48, .64, b.pale, .1)
    door(x, y-r-.03, .13, .38, .56, "#A8443A")
    steps(x, y-r-.12, 2, .5)
    b.window(x, y-r+.02, 1.13, .24, .32, shutters=TIMBER_BLUE, style="stone")
    b.window(x+r-.02, y+.0, 1.13, .24, .32, side=True, style="stone", flowers=True)
    dx, dy = .33, -.33

    def dormer():
        box((.3, .4, .3), (0, .1, .13), "#C6C1AE")
        b.window(0, -.1, .14, .17, .2)
        c.gable_roof(.44, .56, .2, (0, .08, .27), SLATE[0], "y")
    put(dormer, x+dx, y+dy, 1.62, 45)
    # A round flower bed and a low wall.
    for i in range(5):
        box((.2, .13, .15+.03*(i % 2)), (.14+.2*i, -.84, .14), ("#C6C1AE", "#B3B3A8", "#D7CDB5")[i % 3])
    for i in range(4):
        box((.13, .2, .15+.03*(i % 2)), (.94-.02, -.66+.2*i, .14), ("#B3B3A8", "#D7CDB5", "#C6C1AE")[i % 3])
    box((.6, .5, .02), (.5, -.48, .135), "soil")
    flowers(.5, -.48, .58, .5, 6, .13)
    small_tree(.72, -.5, .13, .9)


def framed(x0, x1, y0, y1, z0, z1, color, posts=(3, 3)):
    """An upper storey of plaster in a timber frame, seen from the front and from the right."""
    w, d, h = x1-x0, y1-y0, z1-z0
    box((w, d, h), ((x0+x1)/2, (y0+y1)/2, (z0+z1)/2), color)
    for z in (z0+.035, z1-.035):
        box((w+.05, .05, .07), ((x0+x1)/2, y0, z), b.dark)
        box((.05, d+.05, .07), (x1, (y0+y1)/2, z), b.dark)
    for i in range(posts[0]):
        box((.06, .05, h), (x0+w*i/(posts[0]-1), y0-.004, (z0+z1)/2), b.dark)
    for i in range(posts[1]):
        box((.05, .06, h), (x1+.004, y0+d*i/(posts[1]-1), (z0+z1)/2), b.dark)


def home_3_3():
    """Two narrow houses wall to wall, their timbered gables to the right, one higher than the other."""
    box((1.9, 1.86, .12), (0, 0, .06), b.slate)
    b.wall("stone", (1.28, 1.56, .74), (-.2, .02, .48), "stone")
    for y, top, wall, col, colors in ((-.38, 1.42, PLASTER, "#A8443A", SLATE), (.42, 1.74, "#C9DAE0", "#35607F", ["#3A4F52", "#7C9590", "#647F7C", "#93A9A0"])):
        framed(-.86, .56, y-.4, y+.4, .86, top, wall, (4, 3))
        # The gable: plaster, a king post and two braces.
        h = .74
        b.prism([(-.4, 0), (.4, 0), (0, h*.98)], 0, .02, wall)
        o = b.parts()[-1]
        o.rotation_euler.z, o.location = math.pi/2, (.565, y, top)
        box((.05, .055, h-.1), (.585, y, top+h/2-.05), b.dark)
        for s in (-1, 1):
            beam((.585, y, top+.12), (.585, y+s*.22, top+.3), .045, b.dark)
            beam((.67, y, top+h+.06), (.67, y+s*.44, top+.02), .07, b.pale)
        roof_x(-.13, y, top-.01, .46, 1.56, h, 5, 6, colors, wall)
        b.window(.59, y-.17, (top+.86)/2, .22, .28, side=True, style="stone", flowers=y < 0)
        b.window(.59, y+.17, (top+.86)/2, .22, .28, side=True, style="stone", flowers=y > 0)
        b.window(.45, y+.21, .5, .24, .28, side=True, shutters=TIMBER_BLUE, style="stone")
        if y < 0:
            door(.455, y-.16, .12, .32, .54, col, True)
        else:
            shut_door(.455, y-.16, .12, .32, .54, col, True)
        for i in range(2):
            box((.14*(2-i), .4, .06), (.45+.07*(2-i), y-.16, .15+.06*i), b.pale)
    for u in (-.52, .1):
        b.window(u, -.79, 1.15, .24, .28, style="stone", flowers=u > 0)
        b.window(u, -.77, .5, .26, .3, style="stone", shutters=TIMBER_BLUE)
    stone_chimney(-.5, .02, 1.8, 2.62, .3)
    # A strip of front garden with a low wall.
    for y0, y1 in ((-.88, -.78), (-.28, .04), (.52, .9)):
        n = max(1, round((y1-y0)/.12))
        for i in range(n):
            box((.1, (y1-y0)/n-.012, .12+.025*(i % 2)), (.88, y0+(y1-y0)*(i+.5)/n, .17), ("#C6C1AE", "#D7CDB5", "#B3B3A8")[i % 3])
    flowers(.72, -.12, .16, .3, 3, .12)
    flowers(.72, .7, .16, .3, 3, .12)


# ---- Steam Town: brick and iron ------------------------------------------------------------

def home_4_2():
    """A terrace of three narrow houses, their doors to the right, chimneys on the party walls."""
    box((1.86, 1.92, .14), (.02, 0, .07), b.slate)
    x0, x1, top = -.82, .4, 1.66
    w, xm = x1-x0, (x0+x1)/2
    faces = (("brick", None, "#1F6F69"), (None, "#F1DDB4", "#B8402F"), ("brick", None, "#2F4F7C"))
    for i, (style, plain, col) in enumerate(faces):
        y = -.61+.61*i
        if style:
            b.wall(style, (w, .61, top-.12), (xm, y, .12+(top-.12)/2), "brick")
        else:
            box((w+.012, .61, top-.12), (xm, y, .12+(top-.12)/2), plain)
        # Ground floor: a door with a fanlight and steps, and a window; two windows above.
        go = door if i == 1 else shut_door
        go(x1+.01, y-.14, .26, .25, .5, col, True)
        box((.17, .34, .05), (x1+.08, y-.14, .86), COPPER[1])
        for k in range(2):
            box((.13*(2-k), .28, .07), (x1+.065*(2-k), y-.14, .17+.07*k), b.pale)
        b.window(x1+.005, y+.15, .56, .19, .34, side=True, style="brick")
        for u in (-.14, .15):
            b.window(x1+.005, y+u, 1.26, .18, .34, side=True, flowers=i == 1, style="brick")
        # A dormer in the roof.
        box((.3, .27, .27), (x1-.1, y, top+.2), WHITE)
        b.window(x1+.055, y, top+.2, .16, .2, side=True)
        box((.4, .35, .05), (x1-.08, y, top+.37), COPPER[1], (0, 9, 0))
    for z in (.92, top-.02):
        box((w+.08, 1.9, .06), (xm, 0, z), b.pale)
    b.tiles(xm, 0, top+.0, .7, 1.74, .66, 4, 9, CLAY)
    # Party walls climb over the roof, each with its chimney.
    for i in range(4):
        y = -.915+.61*i
        b.prism([(xm-.74, top-.02), (xm+.74, top-.02), (xm+.74, top+.12), (xm, top+.86), (xm-.74, top+.12)], y, .09, "#B34B36" if i else "#C24E34")
        for s in (-1, 1):
            beam((xm, y, top+.88), (xm+s*.76, y, top+.12), .1, b.pale)
        if i < 3:
            box((.26, .2, .62), (xm-.12, y+.02, top+1.0), "brick")
            box((.32, .26, .07), (xm-.12, y+.02, top+1.28), b.pale)
            for s in (-1, 1):
                cyl(.045, .14, (xm-.12+s*.07, y+.02, top+1.38), "roof_orange", 7)
    # The end wall to the front.
    for z in (.56, 1.26):
        for u in (-.5, .08):
            b.window(u, -.92, z, .24, .34, style="brick", flowers=z < 1)
    # Iron railings before the houses, a gas lamp at the corner.
    for i in range(3):
        y = -.61+.61*i
        picket((.86, y+.06), (.86, y+.29), IRON, 4, .27, None, .024, .13)
    gas_lamp(.84, -.84, .62, .14)


def home_4_3():
    """The corner shop: a door across the corner, green awnings, a flat above, a turret with a copper cap."""
    e, f, z1, z2 = .74, .42, .84, 1.76  # half width, cut of the corner, tops of the floors
    plan = lambda g=0.: [(-e-g, -e-g), (e-f, -e-g), (e+g, -e+f), (e+g, e+g), (-e-g, e+g)]
    box((1.88, 1.88, .12), (0, 0, .06), b.slate)
    slab(plan(), .1, z1, "#24685F")
    slab(plan(), z1, z2, "#B34B36")
    masonry((-e, -e), (e-f, -e), z1+.05, z2, "brick")
    masonry((e, -e+f), (e, e), z1+.05, z2, "brick")
    slab(plan(.03), .1, .2, b.pale)
    slab(plan(.05), z1-.02, z1+.06, b.pale)
    slab(plan(.07), z2-.02, z2+.08, b.pale)
    # Shop windows full of light and goods, under striped awnings.
    cx, cy = -.24, .24
    for side in (False, True):
        at = (lambda u, d, z: (e+d, cy+u, z)) if side else (lambda u, d, z: (cx+u, -e-d, z))
        size = (lambda a, d, h: (d, a, h)) if side else (lambda a, d, h: (a, d, h))
        box(size(.92, .05, .5), at(0, .005, .48), "#174E49")
        box(size(.84, .05, .42), at(0, .02, .48), "#FFC35B" if side else "#FFDE86")
        for i in range(4):
            box(size(.03, .07, .44), at(-.42+.28*i, .02, .48), WHITE)
        box(size(.9, .07, .03), at(0, .02, .6), WHITE)
        for i in range(5):
            ball(.058, at(-.33+.165*i, .05, .33), ("roof_red", "#F5BE3D", "#8B56B5", "#86C93F", "#F58A24")[i])
        x, y, z = at(0, .01, .8)
        awning(x, y, z, .98, .3, .16, 7, ("#2F9084", "#FFF3D6"), side, .07)
        for u in (-.22, .22):
            q = at(u, 0, 1.28)
            b.window(*q, .26, .42, side=side, flowers=True, style="brick")
    # The door across the corner.
    mx, my = e-f/2, -e+f/2

    def corner():
        b.arch(0, -.0, 0, .46, .68, b.pale, .06)
        b.entrance(0, -.03, 0, .36, .58, "#B8402F")
        for i in range(2):
            box((.5, .16*(2-i), .05), (0, -.08*(2-i), .02+.05*i-.0), b.pale)
    put(corner, mx, my, .1, 45)
    # The turret grows out of the corner over it.
    tx, ty = mx-.06, my+.06
    spun(((.1, z1-.04), (.3, z1+.14), (.3, z2+.42)), tx, ty, "#C24E34", 10, False)
    for z in (z1+.16, z2+.06, z2+.42):
        cyl(.34, .06, (tx, ty, z), b.pale, 10)

    def eye(h, w):
        return lambda: b.window(0, -.29, 0, w, h, style="brick")
    put(eye(.4, .2), tx, ty, 1.34, 45)
    put(eye(.2, .16), tx, ty, z2+.25, 45)
    cone_roof(tx, ty, z2+.44, .4, .66, 5, 10, COPPER[1:], .24)
    cyl(.022, .22, (tx, ty, z2+1.16), GOLD, 6)
    ball(.05, (tx, ty, z2+1.22), GOLD)
    # A steep tiled roof with a flat top, and chimneys.
    hip(-.1, .1, z2+.07, 1.36, 1.36, .56, CLAY, 4, (.7, .7), .22)
    box((.76, .76, .06), (-.1, .1, z2+.63), COPPER[0])
    b.chimney(-.42, .42, z2+.3, z2+1.06)
    b.chimney(.3, .52, z2+.3, z2+.98)
    # Tubs and boxes of greens on the pavement.
    for u, v in ((-.78, -.9), (.9, .82)):
        cyl(.09, .16, (u, v, .2), "#C9683F", 8)
        ball(.13, (u, v, .36), "leaf")
    for i, (u, v) in enumerate(((-.36, -.92), (-.1, -.92), (.92, .22), (.92, .46))):
        box((.2, .13, .1) if i < 2 else (.13, .2, .1), (u, v, .17), LOG)
        for k in (-1, 1):
            ball(.05, (u+(k*.05 if i < 2 else 0), v+(0 if i < 2 else k*.05), .24), ("roof_red", "#F5BE3D", "#86C93F", "#F58A24")[i])


# ---- Electric City: whitewash, copper and gold ---------------------------------------------

def bell_gable(x, y, z, w, h, color, cap, depth=.12):
    """A white gable whose edge swings in and out up to a round head."""
    half = [(.5, 0), (.5, .16), (.42, .2), (.36, .34), (.33, .5), (.24, .6), (.22, .7), (.2, .8), (.13, .92), (0, .98)]
    side = lambda s, g=0.: [(x+s*(u*w+g), z+v*h) for u, v in half]
    b.prism(side(1)+side(-1)[::-1][1:], y, depth, color)
    for s in (-1, 1):
        p = side(s)
        for (u0, v0), (u1, v1) in zip(p[1:], p[2:]):
            beam((u0, y, v0), (u1, y, v1), .07, cap)
    ball(.06, (x, y, z+h*1.03), GOLD)


def home_5_2():
    """Two city houses side by side with swinging gables, gold balconies and round attic windows."""
    box((1.94, 1.8, .14), (.03, 0, .07), b.pale)
    for x, top, wall, col, move in ((-.47, 2.0, WHITE, "#7A2F4B", True), (.47, 1.62, BUTTER, "#2A6F8E", False)):
        box((.92, 1.3, top-.12), (x, .16, .12+(top-.12)/2), wall)
        # A round copper roof behind the gable.
        n, r, d = 7, .5, 1.24
        arc = [(x+r*math.cos(math.pi*i/n), top-.02+.72*math.sin(math.pi*i/n)) for i in range(n+1)]
        for k in range(5):
            y = -.36+d*(k+.5)/5
            g = .012 if k % 2 else 0
            b.prism([(x+(u-x)*(1+g), v+g) for u, v in arc], y, d/5+.004, COPPER[1+k % 2])
        bell_gable(x, -.5, top, .96, .94, wall, TRIM)
        cyl(.15, .05, (x, -.565, top+.36), GOLD, 14, (90, 0, 0))
        cyl(.11, .06, (x, -.575, top+.36), "#FFDE86", 14, (90, 0, 0))
        box((.025, .07, .22), (x, -.58, top+.36), WHITE)
        box((.22, .07, .025), (x, -.58, top+.36), WHITE)
        box((1.0, 1.36, .07), (x, .15, top-.02), TRIM)
        box((.98, .1, .06), (x, -.5, .84), TRIM)
        # The front: a door with a glass hood, tall windows, a balcony of gold.
        u = -.2 if move else .2
        b.arch(x+u, -.505, .14, .42, .66, TRIM, .06)
        (door if move else shut_door)(x+u, -.53, .14, .34, .58, col)
        steps(x+u, -.56, 2, .46)
        b.window(x-u, -.495, .5, .24, .36, style="brick", flowers=True)
        for z in ((1.16, 1.68) if move else (1.2,)):
            for s in (-.2, .2):
                b.window(x+s, -.495, z, .2, .32 if move else .4, style="brick")
        zb = .92 if move else .9
        spun(((.12, zb-.12), (.36, zb), (.36, zb+.04)), x, -.54, TRIM, 14, False)
        for i in range(8):
            a = -math.pi+i*math.pi/7
            cyl(.015, .18, (x+.34*math.cos(a), -.54+.34*math.sin(a), zb+.12), GOLD, 4)
        pts = [(x+.34*math.cos(-math.pi+i*math.pi/7), -.54+.34*math.sin(-math.pi+i*math.pi/7), zb+.21) for i in range(8)]
        for p, q in zip(pts, pts[1:]):
            beam(p, q, .03, GOLD)
        for i in range(3):
            ball(.06, (x-.16+.16*i, -.8, zb+.08), "leaf")
            ball(.045, (x-.16+.16*i, -.84, zb+.14), ("flower_pink", "flower_red", "flower_yellow")[i])
    # The long wall to the right, and the higher house looking over its neighbour.
    for y in (-.14, .24, .62):
        for z in (.52, 1.22):
            b.window(.932, y, z, .2, .36, side=True, style="brick", flowers=z > 1)
    b.chimney(-.72, .5, 2.4, 3.0)
    b.chimney(.72, .5, 2.0, 2.56)
    # Clipped trees in tubs, and electric globes at the doors.
    for u, v in ((-.0, -.82), (.9, -.8)):
        cyl(.08, .13, (u, v, .2), "#C9683F", 8)
        cyl(.018, .22, (u, v, .36), b.wood, 5)
        ball(.11, (u, v, .52), "hedge")
    cyl(.022, .62, (-.9, -.8, .45), COPPER[0], 6)
    ball(.075, (-.9, -.8, .8), "#FFF0B8", 2)
    for o in b.parts():
        o.location.x -= .07
    pivot, axis = c._parts["door"]
    c._parts["door"] = ((pivot[0]-.07, *pivot[1:]), axis)


def home_5_3():
    """The garden villa: a terrace on white columns round two sides, a copper mansard set back behind it, a lantern."""
    soft_box((1.94, 1.94, .08), (0, 0, .04), LAWN, .02)
    box((1.5, 1.4, .12), (-.16, .2, .12), b.pale)
    box((1.04, 1.02, .8), (-.24, .3, .56), WHITE)
    box((1.1, 1.08, .06), (-.24, .3, .22), TRIM)
    # The veranda goes round two sides, with columns and a rail of gold.
    box((1.6, 1.5, .08), (-.14, .2, .93), TRIM)
    box((1.68, 1.58, .05), (-.14, .2, .98), WHITE)
    for p, q in (((-.94, -.55), (.66, -.55)), ((.66, -.55), (.66, .95))):
        n = 9
        for i in range(n):
            t = i/(n-1)
            cone(.035, .022, .16, (p[0]+(q[0]-p[0])*t, p[1]+(q[1]-p[1])*t, 1.08), WHITE, 5)
        beam((*p, 1.18), (*q, 1.18), .06, TRIM)
    for u, v in ((-.94, -.55), (.66, -.55), (.66, .95)):
        box((.11, .11, .24), (u, v, 1.11), WHITE)
        ball(.07, (u, v, 1.28), GOLD)
    for i in range(4):
        ball(.085, (.52, .1+.22*i, 1.08), ("leaf", "leaf_light")[i % 2])
        ball(.055, (.55, .08+.22*i, 1.17), ("flower_pink", "flower_red", "flower_yellow")[i % 3])
    posts = [(-.84, -.48), (-.36, -.48), (.12, -.48), (.6, -.48), (.6, 0), (.6, .46), (.6, .88)]
    for u, v in posts:
        cyl(.042, .7, (u, v, .53), WHITE, 8)
        for z in (.2, .87):
            box((.12, .12, .05), (u, v, z), TRIM)
    for p, q in ((0, 1), (2, 3), (3, 4), (5, 6)):
        beam((*posts[p], .4), (*posts[q], .4), .032, GOLD)
        for t in (.25, .5, .75):
            cyl(.016, .2, (posts[p][0]+(posts[q][0]-posts[p][0])*t, posts[p][1]+(posts[q][1]-posts[p][1])*t, .29), GOLD, 4)
    door(.29, .24, .18, .4, .62, "#7A2F4B", True)
    b.window(.285, .64, .56, .22, .36, side=True, style="brick", flowers=True)
    for u in (-.54, -.06):
        b.window(u, -.215, .56, .26, .4, style="brick", flowers=True)
    # The upper floor under steep copper, with a gold rim.
    box((.98, .94, .5), (-.2, .26, 1.4), WHITE)
    for u in (-.42, .02):
        b.window(u, -.215, 1.4, .22, .28, style="brick")
    for v in (.06, .48):
        b.window(.295, v, 1.4, .22, .28, side=True, style="brick")
    box((1.1, 1.06, .07), (-.2, .26, 1.66), TRIM)
    hip(-.2, .26, 1.69, 1.08, 1.04, .46, COPPER[1:], 3, (.72, .68), .19)
    box((.78, .74, .06), (-.2, .26, 2.16), GOLD)
    for k in (0, 90):  # a round dormer on each side that shows
        def eye():
            cyl(.17, .26, (0, .1, .02), WHITE, 12, (90, 0, 0))
            cyl(.11, .03, (0, -.035, .02), "#FFDE86" if not k else "#FFC35B", 12, (90, 0, 0))
            box((.03, .05, .22), (0, -.04, .02), WHITE)
            box((.22, .05, .03), (0, -.04, .02), WHITE)
        put(eye, -.2+(.47 if k else 0), .26-(0 if k else .45), 1.9, k)
    # The lantern: lit glass under a little dome.
    cyl(.25, .06, (-.2, .26, 2.21), GOLD, 10)
    cyl(.18, .28, (-.2, .26, 2.36), "#FFDE86", 10)
    for u, v in around(5, .19, .2):
        cyl(.02, .28, (-.2+u, .26+v, 2.36), WHITE, 5)
    spun(((.27, 2.49), (.25, 2.55), (.17, 2.67), (.04, 2.75)), -.2, .26, COPPER[2], 12)
    cyl(.02, .14, (-.2, .26, 2.8), GOLD, 5)
    ball(.05, (-.2, .26, 2.87), GOLD)
    # Steps and a path to the right, a round flower bed, hedges and pointed trees.
    for i in range(2):
        box((.14*(2-i), .44, .06), (.6+.07*(2-i), .24, .1+.05*i), b.pale)
    box((.26, .34, .02), (.84, .24, .085), TRIM)
    cyl(.27, .05, (.56, -.76, .1), b.pale, 14)
    cyl(.22, .03, (.56, -.76, .13), "water", 14)
    spun(((.05, .1), (.04, .26), (.13, .32), (.12, .35)), .56, -.76, WHITE, 10)
    cone(.045, .01, .14, (.56, -.76, .42), "water_light", 6)
    flowers(-.5, -.76, .9, .2, 7, .08)
    for u, v in ((.88, -.36), (.88, .74), (-.88, -.84)):
        cone(.12, .015, .5, (u, v, .33), "pine", 8)
    ball(.1, (.12, -.84, .16), "hedge")
    ball(.1, (.9, -.02, .16), "hedge")


# ---- Green City: glass, cedar, white decks ---------------------------------------------------

def home_6_2():
    """The tree tower: four rooms piled up, each pushed another way, trees on the ledges."""
    soft_box((1.92, 1.92, .1), (0, 0, .05), "#D8D3C6", .03)
    box((.62, 1.1, .02), (.6, .22, .105), LAWN)
    rooms = ((-.12, .1, 1.16, 1.16, WHITE), (.1, -.06, 1.12, 1.1, CEDAR[0]), (-.14, .16, 1.08, 1.06, WHITE), (.06, .1, .84, .84, CEDAR[0]))
    h, z = .54, .1
    for k, (x, y, w, d, col) in enumerate(rooms):
        soft_box((w, d, h-.04), (x, y, z+h/2-.02), col, .02)
        soft_box((w+.1, d+.1, .06), (x, y, z+h-.02), WHITE, .015)
        if col != WHITE:
            for i in range(6):
                box((.02, .012, h-.08), (x-w/2+.1+(w-.2)*i/5, y-d/2-.004, z+h/2-.02), CEDAR[1])
                box((.012, .02, h-.08), (x+w/2+.004, y-d/2+.1+(d-.2)*i/5, z+h/2-.02), CEDAR[1])
        s = 1 if k % 2 else -1
        if k:
            pane(x-s*.16, y-d/2, z+h/2-.02, w*.56, h*.68, lines=3)
        else:
            pane(x-.24, y-d/2, z+h/2-.02, w*.46, h*.72, lines=2)
        pane(x+w/2, y+s*.13, z+h/2-.02, d*.56, h*.68, side=True, lines=3)
        z += h
    # The door is coral, as at the neighbours.
    box((.3, .05, .42), (.26, -.49, .32), "#E8724C")
    box((.03, .05, .15), (.36, -.52, .32), b.pale)
    box((.44, .24, .04), (.26, -.6, .56), WHITE)
    box((.36, .3, .025), (.26, -.7, .11), WHITE)
    # Gardens on the ledges.
    hedge_box(-.5, -.42, .62, .3, .14)
    small_tree(-.6, -.22, .62, .72)
    hedge_box(.55, .42, 1.18, .14, .4)
    small_tree(.54, -.42, 1.17, .85)
    hedge_box(.1, -.42, 1.72, .5, .12)
    small_tree(-.5, -.2, 1.71, .68)
    hedge_box(-.52, .3, 1.7, .12, .4)
    solar(.06, .26, 2.24, .62, .4)
    hedge_box(.02, -.24, 2.25, .6, .13)
    small_tree(.72, -.66, .1, 1.15)
    hedge_box(-.55, -.8, .1, .62, .14)
    hedge_box(.82, .5, .1, .15, .62)


def home_6_3():
    """The garden bungalow: two roofs like open wings, a pool, a big garden, the door to the right."""
    soft_box((1.94, 1.94, .08), (0, 0, .04), LAWN, .03)
    soft_box((1.5, 1.2, .07), (-.16, .3, .1), "#D8D3C6", .02)
    soft_box((1.22, .96, .66), (-.24, .4, .46), WHITE, .025)
    soft_box((.62, .98, .5), (-.58, .39, .4), CEDAR[0], .015)
    for i in range(4):
        box((.02, .012, .48), (-.82+.15*i, -.105, .4), CEDAR[1])
    pane(.04, -.08, .44, .58, .5, lines=2)
    pane(-.58, -.1, .44, .3, .34, lines=1)
    pane(.37, .62, .44, .42, .5, side=True, lines=2)
    box((.05, .3, .5), (.375, .2, .38), "#E8724C")
    box((.05, .03, .17), (.41, .1, .38), b.pale)
    # Glass gussets close the gap under the wings.
    b.prism([(-.1, .78), (.36, .78), (.36, 1.02)], -.05, .04, GLASS)
    b.prism([(-.1, .78), (-.84, 1.02), (-.84, .78)], -.05, .04, GLASS)
    solid([(.36, -.06, .78), (.36, .86, .78), (.36, .86, 1.0), (.36, -.06, 1.0), (.32, -.06, .78), (.32, .86, .78), (.32, .86, 1.0), (.32, -.06, 1.0)],
          [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], GLASS)

    # The wings meet in a gutter that feeds the pool.
    def wing(s, w, tilt):
        x = -.1+s*w/2*math.cos(math.radians(tilt))
        z = .84+w/2*math.sin(math.radians(tilt))
        soft_box((w, 1.42, .08), (x, .34, z), WHITE, .02, (0, -s*tilt, 0))
        return x, z
    x, z = wing(-1, .86, 20)
    box((.68, 1.2, .03), (x, .34, z+.05), LAWN, (0, 20, 0))
    for i in range(9):
        u = (-.26, 0, .26)[i % 3]
        ball(.075, (x+u, -.1+.42*(i//3), z+.09-u*.36), ("leaf", "leaf_light", "hedge")[(i+i//3) % 3])
        if i % 2:
            ball(.045, (x+u+.02, -.15+.42*(i//3), z+.17-u*.36), ("flower_pink", "flower_yellow")[i//2 % 2])
    x, z = wing(1, .92, 22)
    for v in (.02, .66):
        box((.66, .5, .035), (x+.02, v, z+.075), "#20426B", (0, -22, 0))
        for i in range(1, 4):
            box((.66, .014, .042), (x+.02, v-.25+.125*i, z+.075), "#7FA8D6", (0, -22, 0))
        for u in (-.16, .16):
            box((.014, .5, .042), (x+.02+u, v, z+.075+u*.4), "#7FA8D6", (0, -22, 0))
    for v in (-.28, .94):
        beam((.66, v, .08), (.56, v, 1.06), .04, IRON)
    # Deck, pool, stepping stones and trees.
    soft_box((1.06, .44, .06), (-.3, -.4, .12), CEDAR[0], .01)
    for i in range(5):
        box((.012, .44, .012), (-.72+.2*i, -.4, .152), CEDAR[1])
    soft_box((.98, .44, .07), (-.34, -.8, .1), WHITE, .02)
    box((.86, .32, .02), (-.34, -.8, .135), "water")
    box((.3, .035, .012), (-.5, -.76, .147), "water_light")
    box((.2, .03, .012), (-.16, -.86, .147), "water_light")
    b.beam((-.18, -.42, .2), (.1, -.42, .3), .07, "#E8724C")
    box((.3, .13, .05), (-.06, -.42, .19), WHITE)
    for i in range(3):
        box((.16, .24, .03), (.56+.18*i, .2, .09), WHITE)
    small_tree(.62, -.6, .08, 1.35)
    small_tree(.84, .72, .08, 1.0)
    hedge_box(.86, -.16, .08, .15, .5)
    b.shrub(.34, -.84, .11)


# ---- Sky City: white shells, glass and light ---------------------------------------------------

def pod(x, y, z, r, garden=False, turn=0.):
    """A round room: a white bowl, a band of glass, a cap or a garden."""
    h = r*1.25
    spun(((r*.2, z), (r*.72, z+h*.12), (r*.97, z+h*.34), (r, z+h*.42)), x, y, SHELL, 16)
    spun(((r*.95, z+h*.4), (r*.97, z+h*.55), (r*.92, z+h*.7)), x, y, GLASS, 16)
    for i in range(7):
        a = i*tau/7+turn
        beam((x+r*.98*math.cos(a), y+r*.98*math.sin(a), z+h*.4), (x+r*.94*math.cos(a), y+r*.94*math.sin(a), z+h*.7), .035, SHELL)
    if garden:
        spun(((r, z+h*.69), (r*.98, z+h*.78), (r*.82, z+h*.8)), x, y, SHELL, 16)
        cyl(r*.84, .03, (x, y, z+h*.8), "leaf", 14)
        small_tree(x-.03, y+.05, z+h*.8, r*1.75)
        for i, (u, v) in enumerate(around(5, r*.62, -1.9)):
            ball(.06, (x+u, y+v, z+h*.85), ("flower_pink", "leaf_light", "flower_yellow")[i % 3])
    else:
        spun(((r, z+h*.69), (r*.93, z+h*.8), (r*.66, z+h*.94), (r*.2, z+h)), x, y, SHELL, 16)
        ball(.045, (x, y, z+h+.03), GLOW)
    halo(x, y, z+h*.42, r*1.05, .035, SUN_GLOW if garden else GLOW, n=16)


def home_7_2():
    """Pods on a stem: round rooms at four heights, like fruit on a branch, a lift of light in the middle."""
    spun(((.9, 0), (.92, .05), (.84, .1), (.5, .14)), 0, 0, SHELL_D, 24)
    halo(0, 0, .125, .72, .035, GLOW)
    spun(((.3, .1), (.17, .4), (.15, 1.2), (.13, 1.8)), 0, .06, SHELL, 14)
    for a in (-1.9, -.5):
        beam((.17*math.cos(a), .06+.17*math.sin(a), .5), (.15*math.cos(a), .06+.15*math.sin(a), 1.8), .04, GLOW)
    rooms = ((-.4, -.3, .46, .44, False), (.44, -.12, .92, .42, True), (-.48, .2, 1.3, .4, True), (.12, .04, 1.72, .33, False))
    for i, (x, y, z, r, garden) in enumerate(rooms):
        if i < 3:
            pipe([(0, .06, z-.12), (x*.5, y*.5+.03, z-.1), (x, y, z+.04)], (.1, .08, .11), SHELL, 8)
        pod(x, y, z, r, garden, i*.4)
    b.arch(.18, -.27, .1, .4, .5, SHELL_D, .26)
    b.arch(.18, -.41, .1, .29, .4, GLOW, .03)
    with b.moving("door", (.065, -.43, .1), b.UP):
        b.arch(.18, -.43, .1, .23, .34, "#2A7C93", .03)
    soft_box((.34, .3, .03), (.18, -.66, .115), SHELL, .01)
    hedge_box(-.52, -.66, .08, .34, .14)
    small_tree(.68, .5, .08, .85)
    small_tree(-.74, .26, .07, .7)


def leaf(x, y, z, turn, length, width, rise, drop, top="#7CC653", under=SHELL):
    """A great leaf that springs from (x, y, z), arches up and hangs over at its tip, with a vein of light."""
    n, m = 7, 4
    mid = lambda t: (length*t, rise*math.sin(math.pi*min(1, t*1.02)*.78)-drop*t*t)
    wide = lambda t: width*math.sin(math.pi*min(1, .06+.94*t))**.75*(1-.25*t)
    a = math.radians(turn)

    def at(t, s, up):
        u, h = mid(t)
        q = s*wide(t)/2
        h += up-.42*abs(q)**1.6
        return (x+u*math.cos(a)-q*math.sin(a), y+u*math.sin(a)+q*math.cos(a), z+h)
    for up, color, grow in ((0, under, 1.), (.035, top, .86)):
        pts = [(i/n, grow*(-1+2*j/m)) for i in range(n+1) for j in range(m+1)]
        t0 = (lambda t: t) if grow == 1 else (lambda t: .05+.89*t)
        v = [at(t0(t), s, up) for t, s in pts]+[at(t0(t), s, up-.035) for t, s in pts]
        w, k = m+1, (n+1)*(m+1)
        f = []
        for i in range(n):
            for j in range(m):
                q = (i*w+j, (i+1)*w+j, (i+1)*w+j+1, i*w+j+1)
                f += [q, tuple(p+k for p in reversed(q))]
            f += [(i*w, i*w+k, (i+1)*w+k, (i+1)*w), (i*w+m, (i+1)*w+m, (i+1)*w+m+k, i*w+m+k)]
        f += [tuple(range(m+1))+tuple(k+j for j in reversed(range(m+1))), tuple(n*w+j for j in reversed(range(m+1)))+tuple(k+n*w+j for j in range(m+1))]
        solid(v, f, color)
    line = [at(.05+.87*i/7, 0, .05) for i in range(8)]
    for p, q in zip(line, line[1:]):
        beam(p, q, .035, GLOW)
    for t in (.3, .5, .68):
        for s in (-.62, .62):
            beam(at(t, 0, .05), at(t+.12, s, .052), .022, "#C9F2A0")


def home_7_3():
    """The leaf house: a round glass room under four great leaves, by a pool."""
    spun(((.95, 0), (.97, .05), (.89, .11), (.7, .14)), 0, 0, SHELL_D, 24)
    halo(0, 0, .13, .84, .035, GLOW)
    slab([(.1+.4*math.cos(i*tau/12)*1.0, -.62+.18*math.sin(i*tau/12)) for i in range(12)], .1, .15, "water")
    # The room: a low bowl, glass all round, white ribs.
    spun(((.62, .12), (.68, .22), (.66, .32)), -.06, .12, SHELL, 20)
    spun(((.63, .32), (.63, .62), (.56, .84)), -.06, .12, GLASS, 20)
    for i in range(10):
        a = i*tau/10+.1
        beam((-.06+.645*math.cos(a), .12+.645*math.sin(a), .3), (-.06+.575*math.cos(a), .12+.575*math.sin(a), .84), .045, SHELL)
    spun(((.6, .82), (.58, .9), (.3, 1.02), (.14, 1.2)), -.06, .12, SHELL, 18)
    # Leaves: two to the player, two behind; together they shade the whole room.
    leaf(-.04, .16, 1.13, 140, .95, 1.1, .5, .5, "#5FAE4A")
    leaf(-.04, .16, 1.16, 50, .95, 1.1, .62, .42, "#5FAE4A")
    leaf(-.06, .12, 1.12, 226, 1.08, 1.3, .42, .62)
    leaf(-.06, .12, 1.14, -44, 1.12, 1.3, .44, .6, "#93D35C")
    # The bud between them, a lamp at night.
    spun(((.13, 1.14), (.17, 1.3), (.1, 1.46), (.05, 1.5)), -.05, .13, SHELL, 10)
    ball(.12, (-.05, .13, 1.58), SUN_GLOW, 2)
    # The way in on the right, between two leaves.
    def way():
        b.arch(0, -.0, 0, .44, .52, SHELL_D, .24)
        b.arch(0, -.13, 0, .32, .42, GLOW, .03)
        with b.moving("door", (-.13, -.15, 0), b.UP):
            b.arch(0, -.15, 0, .26, .36, "#2A7C93", .03)
        soft_box((.36, .2, .03), (0, -.3, -.01), SHELL, .01)
    put(way, .6, .22, .13, 90)
    hedge_box(-.66, -.52, .1, .3, .14)
    small_tree(.66, -.42, .1, .8)
    ball(.07, (.0, -.62, .17), "leaf_light", scale=(1, 1, .3))
    ball(.045, (.02, -.62, .21), "flower_pink")


if __name__ == "__main__":
    homes = {1: (home_1_2, home_1_3), 2: (home_2_2, home_2_3), 3: (home_3_2, home_3_3), 4: (home_4_2, home_4_3),
             5: (home_5_2, home_5_3), 6: (home_6_2, home_6_3), 7: (home_7_2, home_7_3)}
    generate({f"cottage_a{age}_{i}": (f, 2, 3800) for age, pair in homes.items() for i, f in enumerate(pair, 2)})
