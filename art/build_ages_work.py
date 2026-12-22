"""Workplaces of the seven ages: the woodcutter and the stone yard.

    Blender -b --factory-startup --python art/build_ages_work.py [-- woodcutter_lodge_a1 stonecutter_yard_a4 ...]

One big sign stays through all ages: the woodcutter's axe in its block beside a stack of the frame material (logs,
squared timber, steel, composite), and the stone yard's pick in its rock beside a stack of the wall material (stone,
brick, glass).
"""
import math
import os
import sys
from contextlib import contextmanager

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agekit import *  # noqa: F401,F403

EARTH, EARTH_D = "#BFA57A", "#A98B60"
STEEL, STEEL_L, STEEL_D = "#8CA2B8", "#C6D6E2", "#65798D"
PRIMER, PRIMER_L = "#D8643A", "#F0906A"
HOT, HOT_L = "#FF8B2E", "#FFCF55"  # HOT_L is one of the colours that glow after dark
COMPOSITE, COMPOSITE_D = "#63CDB4", "#27705F"
ROCK = ("#B9B3A4", "#A19B8D", "#CBC4B2", "#E2DBC8")
CLAY_ROCK = ("#C9713F", "#B25F36", "#DB8850", "#EBA268")
SAND = ("#E2C27E", "#D3B06A", "#EBD093", "#F6E2AE")
CRYSTAL = ("#58C4E8", "#3FA3D2", "#93E0F4", "#D6F8FF")
BRICKS = ("#DA6545", "#C24E34", "#E98A62")
ROBOT = "#F08A3C"
YELLOW, YELLOW_D = "#F4B93A", "#C98A22"


# ---- Shared pieces ---------------------------------------------------------------------

@contextmanager
def moves(name, at, axis):
    """b.moving, with the pivot carried along when `generate` fits the model to its plot."""
    x, y, z = at
    with b.moving(name, (x*.955, y*.955, z*.955+.012), axis):
        yield


def put(build, x=0., y=0., z=0., turn=0., s=1.):
    """Build something round the origin, then size it, turn it (degrees) and set it down."""
    before = set(b.parts())
    build()
    b.bpy.context.view_layer.update()
    m = b.Matrix.Translation((x, y, z)) @ b.Matrix.Rotation(math.radians(turn), 4, "Z") @ b.Matrix.Scale(s, 4)
    for o in later(before):
        o.matrix_world = m @ o.matrix_world


def swing(build, angle):
    """Tip what `build` makes in the front elevation: its +X end rises by `angle` degrees."""
    before = set(b.parts())
    build()
    b.bpy.context.view_layer.update()
    m = b.Matrix.Rotation(math.radians(-angle), 4, "Y")
    for o in later(before):
        o.matrix_world = m @ o.matrix_world


def rock(x, y, z, w, d, h, seed=0, colors=ROCK, n=7):
    """A split boulder with a light, flat top."""
    v, f = [], []
    for k, (r, t) in enumerate(((1, 0), (1.02, .45), (.86, .82), (.62, 1))):
        for i in range(n):
            a = (i+.3*math.sin(seed*2.1+i*3.7))*tau/n+seed
            q = r*(1+.09*math.sin(3*a+seed*1.7+k))
            v.append((w/2*q*math.cos(a), d/2*q*math.sin(a), h*t*(1+(.07*math.sin(a*2+seed) if k else 0))))
            if k:
                j = (i+1) % n
                f.append(((k-1)*n+i, (k-1)*n+j, k*n+j, k*n+i))
    f.append(tuple(range(3*n, 4*n)))
    o = c.mesh(v, f, colors[0], (x, y, z))
    for col in colors[1:]:
        o.data.materials.append(c.mat(col))
    for p in o.data.polygons:
        k = p.index//n
        p.material_index = 3 if k > 2 else 2 if k == 2 else (p.index*3+seed) % 2
    return o


def block(x, y, z, w, d, h, color, turn=0.):
    return c.bevel(box((w, d, h), (x, y, z+h/2), color, (0, 0, turn)), .028)


def log(x, y, z, r, length, side=False):
    b.sawlog(x, y, z, r, length, side)


def ibeam(x, y, z, length, color=STEEL, end=STEEL_L, s=1., side=False):
    """A steel beam whose end shows its section, lying front to back or (side) left to right."""
    w, h, t = .19*s, .21*s, .05*s
    at = lambda u, v, a=0.: (x+a, y+u, z+v) if side else (x+u, y+a, z+v)
    size = lambda u, v, q: (q, u, v) if side else (u, q, v)
    for u, v, zz in ((w, t, t/2), (w, t, h-t/2), (t, h-2*t, h/2)):
        box(size(u, v, length), at(0, zz), color)
        box(size(u*.98, v*.98, .012), at(0, zz, (1 if side else -1)*(length/2+.003)), end)


def tube(x, y, z, r, length, color=COMPOSITE, core=COMPOSITE_D, side=False):
    """A six-sided composite beam with a dark core."""
    rot = (30, 90, 0) if side else (90, 0, 0)
    cyl(r, length, (x, y, z), color, 6, rot)
    cyl(r*.55, length+.012, (x, y, z), core, 6, rot)


def cart_wheel(x, y, z, r, w=.075, rim=b.dark, face=b.light):
    cyl(r, w, (x, y, z), rim, 12, (0, 90, 0))
    cyl(r*.76, w+.02, (x, y, z), face, 12, (0, 90, 0))
    for a in (0, 60, 120):
        box((w+.034, r*1.6, r*.17), (x, y, z), rim, (a, 0, 0))
    cyl(r*.24, w+.07, (x, y, z), IRON, 8, (0, 90, 0))


# The woodcutter's sign. head, edge, handle, band for each age.
AXES = {1: ("#8F9296", "#D9D6CB", "#7A4A26", STRAW[3]), 2: ("#55626E", "#DDE9EC", "#8A5228", "#A4552E"),
        3: ("#C8472F", "#E6EEF0", "#A8683A", GOLD), 4: ("#46535F", "#E6EEF0", "#8A4A2A", GOLD),
        5: ("#D6452F", "#F3F7F7", "#A8683A", GOLD), 6: ("#2F9D86", "#F3F7F7", WHITE, CEDAR[0]),
        7: ("#2A7C93", GLOW, SUN_GLOW, SHELL)}


def axe(age):
    """A great axe, its edge down and its handle to the right."""
    head, edge, handle, band = AXES[age]
    beam((-.1, 0, 0), (.45, 0, -.02), .085, handle)
    beam((.43, 0, -.02), (.98, 0, .03), .078, handle)
    box((.12, .1, .12), (.98, 0, .03), handle)
    b.prism([(-.09, .11), (-.09, -.06), (-.2, -.22), (.2, -.22), (.09, -.06), (.09, .11)], 0, .15, head)
    b.prism([(-.19, -.21), (-.25, -.31), (-.13, -.4), (0, -.425), (.13, -.4), (.25, -.31), (.19, -.21)], 0, .12, edge)
    box((.05, .12, .12), (.17, 0, -.004), band)
    if age == 1:  # lashed to its handle
        for a in (-38, 38):
            box((.05, .175, .25), (0, 0, .02), STRAW[3], (0, a, 0))


def axe_block(age, x, y, s=1.2, lean=30, z=0.):
    """The axe in its chopping block, turned to face the village camera."""
    r, h = .23, .3
    if age < 6:
        cone(r*1.1, r*.94, h, (x, y, z+h/2), "trunk", 10)
        cyl(r*.88, .014, (x, y, z+h+.004), "#F4C279", 10)
        cyl(r*.52, .014, (x, y, z+h+.012), "#D88D45", 10)
        if age > 3:
            cyl(r*1.07, .055, (x, y, z+h*.72), GOLD if age == 5 else IRON, 10)
    elif age == 6:
        cyl(r*1.12, h*.8, (x, y, z+h*.4), WHITE, 14)
        cyl(r*.95, .06, (x, y, z+h*.85), "#F4C279", 14)
    else:
        spun(((r*.8, z), (r*.6, z+.1), (r*1.05, z+h-.05), (r*.95, z+h)), x, y, SHELL, 14)
        halo(x, y, z+h-.06, r*1.12, .035, GLOW, n=16)
    a = math.radians(lean)
    q = s*.37*math.sin(a)/math.sqrt(2)  # the edge, not the poll, meets the middle of the block
    put(lambda: swing(lambda: axe(age), lean), x-q, y-q, z+h+s*.37*math.cos(a)+.08*(age == 7), 45, s)


# The stone yard's sign.
PICKS = {1: ("#8F9296", "#7A4A26", STRAW[3]), 2: ("#55626E", "#8A5228", "#A4552E"), 3: ("#4C6A88", "#A8683A", GOLD),
         4: ("#46535F", "#8A4A2A", GOLD), 5: ("#2F9084", "#A8683A", GOLD), 6: ("#2F9D86", CEDAR[0], WHITE), 7: ("#2A7C93", SUN_GLOW, SHELL)}


def pick(age):
    head, handle, band = PICKS[age]
    tip = "#DDE9EC" if age < 7 else GLOW
    beam((-.1, 0, 0), (1.0, 0, .02), .085, handle)
    box((.12, .1, .12), (1.0, 0, .02), handle)
    for s in (-1, 1):
        q = [(-.09, 0), (-.05, .2*s), (.03, .36*s), (.09, .33*s), (.07, .17*s), (.07, 0)]
        b.prism(q if s < 0 else q[::-1], 0, .13, head)
        q = [(.0, .3*s), (.16, .5*s), (.1, .3*s)]
        b.prism(q if s < 0 else q[::-1], 0, .1, tip)
    box((.19, .16, .17), (0, 0, 0), head)
    box((.05, .12, .12), (.17, 0, .002), band)
    if age == 1:
        for a in (-38, 38):
            box((.05, .18, .26), (0, 0, 0), STRAW[3], (0, a, 0))


def pick_in(age, x, y, top, s=1.15, lean=32):
    """The pick, one point in the rock whose top is at (x, y, top)."""
    a = math.radians(lean)
    u, v = .14, -.44  # the lower point in the tool's own plane
    q = s*(u*math.cos(a)-v*math.sin(a))/math.sqrt(2)
    put(lambda: swing(lambda: pick(age), lean), x-q, y-q, top-s*(u*math.sin(a)+v*math.cos(a))-.07, 45, s)


def paving(color=EARTH, w=1.9, d=1.9, h=.08):
    return soft_box((w, d, h), (0, 0, h/2), color, .03)


def gas_lamp(x, y, h=.95, z=0.):
    cyl(.035, h, (x, y, z+h/2), IRON, 7)
    cyl(.07, .08, (x, y, z+.04), IRON, 8)
    cone(.06, .095, .17, (x, y, z+h+.07), "#FFDC76", 6)
    cone(.125, .03, .09, (x, y, z+h+.2), COPPER[1], 6)
    ball(.03, (x, y, z+h+.26), GOLD)


def bulbs(points, r=.045):
    for p in points:
        ball(r, p, "#FFDC76")


# ---- The woodcutter --------------------------------------------------------------------

def wood_1():
    """A wedge of straw on forked poles, open to the front, with logs dry under it."""
    cyl(.97, .05, (0, 0, .025), EARTH, 16)
    hx, hz, lx, lz, y0, y1 = -.6, 1.5, .5, .4, -.3, .86
    ang = math.degrees(math.atan2(hz-lz, lx-hx))
    n, m = 5, 4
    length = math.hypot(hz-lz, lx-hx)
    for k in range(n):
        f = (k+.5)/n
        for j in range(m):
            w = (y1-y0+.12)/m
            slip = .035*((k*2+j*3) % 3-1)
            box((length/n*1.42, w*1.03, .13), (hx+(lx-hx)*f+slip, y0-.06+w*(j+.5), hz-(hz-lz)*f+.06-slip), STRAW[(k+j*2) % 3+(k == 0)], (0, ang-7, 0))
    for j in range(9):
        cone(.075, .02, .2, (lx+.05, y0+(y1-y0)*(j+.5)/9, lz-.05), STRAW[j % 3], 4, (0, -30, 0))
    # The short side at the back and the ridge.
    box((.5, y1-y0+.1, .12), (hx-.16, (y0+y1)/2, hz-.19), STRAW[0], (0, -58, 0))
    cyl(.1, y1-y0+.2, (hx, (y0+y1)/2, hz+.08), STRAW[0], 8, (90, 0, 0))
    for y in (y0+.12, .28, y1-.12):
        for s in (-1, 1):
            beam((hx-s*.03, y, hz+.05), (hx+s*.16, y, hz+.3), .05, b.dark)
    # Walls of wattle behind, poles in front.
    box((.06, y1-y0-.1, 1.2), (hx-.12, (y0+y1)/2, .62), WATTLE)
    for i in range(5):
        cyl(.035, 1.24, (hx-.07, y0+.12+.22*i, .62), WATTLE_D, 5)
    b.prism([(hx-.1, 0), (lx-.05, 0), (lx-.05, lz-.05), (hx, hz-.1)], y1-.12, .06, WATTLE_D)
    for x, h in ((hx, hz+.06), (lx-.12, lz+.1)):
        cyl(.055, h, (x, y0-.02, h/2), b.wood, 7)
        for s in (-1, 1):
            beam((x, y0-.02, h-.06), (x+s*.1, y0-.02, h+.12), .05, b.wood)
    beam((hx, y0-.03, hz-.06), (lx, y0-.03, lz), .075, b.wood)
    for i, (x, z) in enumerate(((-.42, .19), (-.14, .19), (.14, .19), (-.28, .43), (.0, .43), (-.42, .67))):
        log(x, .22+.04*(i % 2), z, .135, .98)
    # A felled trunk with a last green twig.
    log(.8, .32, .16, .15, 1.0)
    beam((.8, .58, .28), (.84, .52, .5), .05, "trunk")
    for dx, dy, dz, r, col in ((0, 0, .56, .15, "leaf"), (.09, .08, .48, .11, "leaf_light"), (-.04, .12, .5, .1, "leaf_dark")):
        ball(r, (.82+dx, .54+dy, dz), col)
    axe_block(1, .3, -.62)
    for x, y, a in ((-.1, -.8, 20), (-.3, -.62, 70), (.66, -.62, 130), (.02, -.55, 95)):
        box((.13, .055, .03), (x, y, .065), "#F4C279", (0, 0, a))


def wood_2():
    """A log camp: a steep roof that reaches the ground, and a cart of great logs."""
    paving()
    x, y = -.36, .3
    b.tiles(x, y, .1, .62, 1.26, 1.72, 8, 5, SHINGLE)
    c.gable_roof(1.16, 1.02, 1.62, (x, y, .08), LOG_D, "y")
    for i in range(9):
        h = .17+i*.155
        w = 1.16*(1-(h-.08)/1.62)
        cyl(.08, w, (x, y-.51, h), (LOG, "#A56E3A")[i % 2], 7, (0, 90, 0))
    for s in (-1, 1):
        beam((x-s*.05, y-.66, 1.92), (x+s*.7, y-.66, .06), .1, b.light)
        beam((x+s*.03, y-.67, 1.76), (x-s*.13, y-.67, 2.12), .085, b.light)
    b.entrance(x, y-.6, .08, .42, .64, "#A4552E")
    cyl(.12, .06, (x, y-.6, 1.05), b.light, 10, (90, 0, 0))
    cyl(.08, .08, (x, y-.605, 1.05), "#FFCF55", 10, (90, 0, 0))
    stone_chimney(x+.28, y+.42, .4, 1.95, .3)
    # The cart: big wheels, three big logs.
    cx, cy = .58, .16
    box((.44, 1.3, .09), (cx, cy, .42), b.light)
    for s in (-1, 1):
        box((.07, 1.36, .12), (cx+s*.21, cy, .42), b.wood)
    for yy in (cy-.4, cy+.42):
        for s in (-1, 1):
            cart_wheel(cx+s*.3, yy, .3, .29)
        for s in (-1, 1):
            beam((cx+s*.22, yy, .42), (cx+s*.31, yy, .78), .055, b.dark)
    for dx, dz in ((-.14, .6), (.15, .6), (.0, .84)):
        log(cx+dx, cy-.02, dz, .15, 1.42+.1*dx)
    for s in (-1, 1):
        beam((cx+s*.14, cy-.62, .4), (cx+s*.14, cy-1.05, .1), .05, b.wood)
    axe_block(2, .02, -.7)
    b.barrel(-.86, -.42, .11, .07)


def wood_3():
    """Water does the work: a stone tower sends logs down a wooden flume."""
    paving(b.slate, h=.1)
    x, y = -.5, .48
    b.wall("stone", (.84, .84, 1.6), (x, y, .88), "stone")
    for sx in (-1, 1):
        for i in range(6):
            box((.15, .15, .15), (x+sx*.38, y-.38, .2+.27*i), b.pale)
    for i in range(6):
        box((.15, .15, .15), (x+.38, y+.38, .2+.27*i), b.pale)
    box((.96, .96, .09), (x, y, 1.7), b.pale)
    for k in range(4):
        cone(.76*(1-k*.24), .76*(1-k*.24-.27), .3, (x, y, 1.88+.25*k), SLATE[k % 2+1], 4, (0, 0, 45))
    ball(.06, (x, y, 2.8), GOLD)
    b.arch(x-.06, y-.44, .1, .52, .72, b.pale, .08)
    b.entrance(x-.06, y-.46, .1, .4, .62, "#35607F")
    b.window(x-.06, y-.43, 1.3, .26, .32, shutters="#425779", style="stone")
    # The flume, first to the right, then to the front.

    def flume(p, q, along):
        d = b.Vector(q)-b.Vector(p)
        tilt = math.degrees(math.atan2(-d.z, d.x if along else -d.y))
        mid = b.Vector(p)+d/2
        rot = (0, tilt, 0) if along else (tilt, 0, 0)
        size = lambda w, h: (d.length, w, h) if along else (w, d.length, h)
        box(size(.42, .05), mid, b.wood, rot)
        box(size(.32, .05), mid+b.Vector((0, 0, .07)), "water", rot)
        for s in (-1, 1):
            off = b.Vector((0, s*.2, .08)) if along else b.Vector((s*.2, 0, .08))
            box(size(.055, .2), mid+off, b.light, rot)
        for i in range(3):
            f = (i+.5)/3
            m = b.Vector(p)+d*f
            box((.05, .47, .07) if along else (.47, .05, .07), m+b.Vector((0, 0, -.03)), b.dark, rot)
    flume((x+.4, .48, 1.32), (.88, .48, .92), True)
    flume((.66, .62, .8), (.66, -.62, .42), False)
    for px, py, pz in ((.2, .48, 1.1), (.66, .3, .66), (.66, -.3, .52)):
        for s in (-1, 1):
            q = (px, py+s*.17) if px < .5 else (px+s*.17, py)
            r = (px, py+s*.26) if px < .5 else (px+s*.26, py)
            beam((*q, pz), (*r, .08), .07, b.dark)
    log(.66, .02, .72, .13, .5)
    log(.66, -.62, .5, .12, .4)
    # A pool at the foot.
    cyl(.32, .2, (.66, -.68, .18), b.stone, 10)
    cyl(.25, .02, (.66, -.68, .285), "water", 10)
    for i, (px, py) in enumerate(around(3, .17, .5)):
        ball(.06, (.66+px, -.68+py, .3), "water_light")
    # Squared timber.
    for i in range(2):
        for j in range(3-i):
            px = -.1+.21*j+.1*i-.02
            box((.19, .8, .19), (px, -.05, .2+.2*i), ("#DDA05C", "#C98A4B")[(i+j) % 2])
            box((.15, .01, .15), (px, -.455, .2+.2*i), "#F8D79A")
    axe_block(3, -.36, -.66, z=.08)


def wood_4():
    """The steelworks: an iron converter pours glowing steel under a tall chimney."""
    paving(b.slate, h=.1)
    # The hall behind.
    b.wall("brick", (1.7, .62, 1.02), (-.06, .56, .6), "brick")
    box((1.78, .7, .07), (-.06, .56, 1.12), b.pale)
    before = set(b.parts())

    def roof():
        b.tiles(0, 0, 1.12, .4, 1.8, .42, 3, 8, CLAY)
        c.gable_roof(.62, 1.7, .4, (0, 0, 1.12), "#B34B36", "y")
    across(roof, (-.06, .56))
    b.window(.79, .56, .66, .3, .42, side=True, style="brick")
    cyl(.1, .05, (.8, .56, 1.28), "#FFCF55", 10, (0, 90, 0))
    # The chimney.
    for i in range(5):
        cone(.22-.014*i, .206-.014*i, .3, (-.68, .62, 1.15+.3*i), BRICKS[i % 2], 10)
    for z, r in ((1.3, .24), (2.2, .19)):
        cyl(r, .07, (-.68, .62, z), b.pale, 10)
    cone(.15, .21, .14, (-.68, .62, 2.55), b.pale, 10)
    cyl(.13, .03, (-.68, .62, 2.63), "soil_dark", 10)
    # An iron frame holds the ladle, a great bucket of glowing steel, tipped to the front.
    px, py, pz = -.3, -.14, 1.3
    for s in (-1, 1):
        box((.13, .2, 1.34), (px+s*.56, py, .77), IRON)
        box((.24, .34, .1), (px+s*.56, py, .15), b.pale)
        box((.2, .28, .07), (px+s*.56, py, 1.45), GOLD)
    with moves("ladle", (px, py, pz), b.ACROSS):
        old = set(b.parts())
        spun(((.22, -.44), (.27, -.42), (.4, .14), (.45, .16), (.45, .22), (.38, .22)), 0, 0, STEEL_D, 16, False)
        cyl(.32, .05, (0, 0, -.18), GOLD, 16)
        cyl(.385, .02, (0, 0, .22), HOT, 16)
        cyl(.29, .02, (.03, -.03, .232), HOT_L, 16)
        cyl(.075, 1.2, (0, 0, -.02), GOLD, 10, (0, 90, 0))
        box((.2, .2, .07), (0, -.44, .17), STEEL_D)
        box((.12, .22, .03), (0, -.45, .215), HOT_L)
        b.bpy.context.view_layer.update()
        m = b.Matrix.Translation((px, py, pz)) @ b.Matrix.Rotation(math.radians(13), 4, "X")
        for o in later(old):
            o.matrix_world = m @ o.matrix_world
    lip = py-.53
    beam((px, lip, 1.4), (px, lip-.03, .28), .13, HOT)
    beam((px, lip-.035, 1.4), (px, lip-.065, .28), .07, HOT_L)
    box((.56, .36, .2), (px, lip-.03, .2), IRON)
    box((.46, .26, .03), (px, lip-.03, .3), HOT_L)
    # Steel beams.
    for i in range(2):
        for j in range(2-i):
            ibeam(.52+.27*j+.135*i, .02, .1+.27*i, 1.0, s=1.3)
    axe_block(4, .42, -.74, 1.1, z=.06)
    gas_lamp(-.86, -.78, .95, .08)


def wood_5():
    """The electric rolling mill: a white hall with a round copper roof and a yellow tower crane."""
    paving(b.pale, h=.1)
    x, y0, y1, w = -.4, -.3, .92, 1.02
    d, y = y1-y0, (y0+y1)/2
    box((w, d, .9), (x, y, .55), WHITE)
    for z in (.16, .98):
        box((w+.08, d+.08, .07), (x, y, z), "#E9D6AE")
    # The vault in standing seams.
    n, r = 8, .56
    for i in range(n):
        a = math.pi*(i+.5)/n
        for j in range(4):
            box((.075, d/4+.02, 2*r*math.sin(math.pi/2/n)+.03), (x-r*math.cos(a), y0+d*(j+.5)/4, 1.0+r*math.sin(a)),
                COPPER[j % 2+1], (0, math.degrees(a)-180, 0))
    b.prism([(x+(r-.02)*math.cos(math.pi*i/10), 1.0+(r-.02)*math.sin(math.pi*i/10)) for i in range(11)], y, d-.02, WHITE)
    for i in range(10):
        a, q = math.pi*i/10, math.pi*(i+1)/10
        beam((x+.55*math.cos(a), y0-.02, 1.0+.55*math.sin(a)), (x+.55*math.cos(q), y0-.02, 1.0+.55*math.sin(q)), .1, GOLD)
    # A great lit window over the way out of the rolls.
    b.arch(x, y0-.02, .98, .8, .4, IRON, .05)
    b.arch(x, y0-.04, 1.0, .72, .36, "#FFDE86", .05)
    for dx in (-.18, 0, .18):
        box((.03, .03, .36-abs(dx)*.4), (x+dx, y0-.07, 1.16-abs(dx)*.2), IRON)
    box((.66, .06, .6), (x, y0-.01, .42), "#3A2A2E")
    for s in (-1, 1):
        box((.13, .1, .84), (x+s*.45, y0-.03, .52), "#E9D6AE")
    bulbs([(x+.65*math.cos(math.pi*i/6), y0-.08, 1.0+.65*math.sin(math.pi*i/6)) for i in range(1, 6)], .05)
    for yy in (.02, .5):
        b.window(x+w/2+.005, yy, .58, .3, .4, side=True, style="brick")
    # Rolls and the hot beam.
    for i in range(3):
        cyl(.075, .5, (x, y0-.14-.19*i, .24), STEEL, 9, (0, 90, 0))
    for s in (-1, 1):
        box((.06, .66, .16), (x+s*.27, y0-.33, .2), IRON)
    ibeam(x, y0-.25, .31, .74, HOT, HOT_L, 1.05)
    # The crane.
    cx, cy, top = .62, .56, 2.1
    box((.42, .42, .12), (cx, cy, .15), "#E9D6AE")
    for sx in (-1, 1):
        for sy in (-1, 1):
            box((.055, .055, top-.2), (cx+sx*.12, cy+sy*.12, .2+(top-.2)/2), YELLOW)
    for i in range(5):
        z = .25+.36*i
        s = 1 if i % 2 else -1
        beam((cx-s*.12, cy-.13, z), (cx+s*.12, cy-.13, z+.34), .035, YELLOW_D)
        beam((cx+.13, cy-s*.12, z), (cx+.13, cy+s*.12, z+.34), .035, YELLOW_D)
    with moves("crane", (cx, cy, top), b.UP):
        box((.34, .34, .3), (cx, cy, top+.12), WHITE)
        box((.4, .4, .06), (cx, cy, top+.3), COPPER[1])
        box((.02, .24, .16), (cx+.17, cy, top+.13), "#FFC35B")
        box((.24, .02, .16), (cx, cy-.17, top+.13), "#FFDE86")
        for s in (-1, 1):
            box((.05, 1.66, .06), (cx+s*.09, cy-.46, top+.0), YELLOW)
        beam((cx, cy-.05, top+.62), (cx, cy-1.2, top+.05), .04, YELLOW)
        beam((cx, cy-.05, top+.62), (cx, cy+.36, top+.05), .04, YELLOW)
        box((.07, .07, .4), (cx, cy-.05, top+.45), YELLOW)
        for i in range(5):
            box((.2, .04, .05), (cx, cy-.35-.19*i, top), YELLOW_D)
        box((.26, .2, .24), (cx, cy+.36, top-.06), "#C9683F")
        hook = cy-.98
        for s in (-1, 1):
            beam((cx, hook, top), (cx, hook+s*.26, 1.68), .03, IRON)
        ibeam(cx, hook+.08, 1.42, .84, PRIMER, PRIMER_L, 1.3)
    for i in range(2):
        for j in range(2-i):
            ibeam(.5+.27*j+.135*i, -.14, .1+.27*i, .86, PRIMER, PRIMER_L, 1.3)
    axe_block(5, .3, -.76, 1.1, z=.08)


def wood_6():
    """A clean workshop under one great cedar wing; a robot arm lays up composite beams."""
    soft_box((1.92, 1.92, .1), (0, 0, .05), "#D8D3C6", .03)
    box((.62, .5, .02), (-.58, -.64, .105), "#8CC752")
    soft_box((1.12, .8, .86), (-.32, .46, .53), WHITE, .03)
    pane(-.34, .055, .52, .92, .64, lines=3)
    pane(.245, .46, .52, .6, .62, side=True, lines=2)
    # The wing: low on the left, sweeping up to the right over the arm.
    pts = [(-.98, 1.0), (-.6, 1.02), (-.2, 1.12), (.2, 1.32), (.56, 1.6), (.86, 1.96)]
    for k, ((ax, az), (bx, bz)) in enumerate(zip(pts, pts[1:])):
        L = math.hypot(bx-ax, bz-az)
        a = -math.degrees(math.atan2(bz-az, bx-ax))
        mid = ((ax+bx)/2, .5, (az+bz)/2)
        box((L+.03, 1.0, .07), mid, CEDAR[k % 2], (0, a, 0))
        box((L+.03, 1.06, .05), (mid[0]+.06*math.sin(math.radians(a)), .5, mid[2]+.06), WHITE, (0, a, 0))
    for i, (x, z, a) in enumerate(((-.62, 1.1, 0), (-.24, 1.17, -14))):
        for yy in (.27, .73):
            box((.34, .42, .035), (x, yy, z+.06), "#20426B", (0, a-3, 0))
            for q in (-.08, .08):
                box((.014, .42, .042), (x+q, yy, z+.06-q*math.tan(math.radians(a-3))), "#7FA8D6", (0, a-3, 0))
            box((.34, .014, .042), (x, yy, z+.06), "#7FA8D6", (0, a-3, 0))
    beam((.9, .9, .1), (.7, .8, 1.72), .07, IRON)
    beam((.5, .9, .1), (.66, .8, 1.68), .07, IRON)
    # The robot arm.
    ax, ay = .42, -.2
    cyl(.24, .12, (ax, ay, .16), IRON, 14)
    cyl(.18, .16, (ax, ay, .28), WHITE, 14)
    with moves("arm", (ax, ay, .3), b.UP):
        e, w = (ax+.14, ay+.14, 1.2), (ax-.4, ay-.4, 1.36)
        cyl(.16, .32, (ax, ay, .46), WHITE, 12, (90, 0, 45))
        beam((ax, ay, .46), e, .18, ROBOT)
        cyl(.15, .3, e, WHITE, 12, (90, 0, 45))
        beam(e, w, .15, ROBOT)
        cyl(.11, .24, w, WHITE, 10, (90, 0, 45))
        beam(w, (w[0], w[1], .98), .08, IRON)
        box((.26, .26, .05), (w[0], w[1], .97), IRON, (0, 0, 0))
        tube(w[0], w[1], .82, .13, .9)
    # What it builds: a stack of beams, their cores to the front.
    for i in range(2):
        for j in range(3-i):
            tube(.36+.25*j+.125*i-.02, .42, .21+.21*i, .125, .8)
    hedge_box(-.62, -.84, .1, .55, .15)
    small_tree(-.8, -.55, .1, .95)
    axe_block(6, .5, -.78, 1.05, z=.08)


def wood_7():
    """The assembler: a great drone holds a new beam in four rays of light."""
    spun(((.96, 0), (.98, .05), (.9, .11), (.62, .15)), 0, 0, SHELL_D, 24)
    halo(0, 0, .135, .8, .035, GLOW)
    x, y, z = -.1, .1, 2.0
    with moves("drone", (x, y, z), b.UP):
        spun(((.1, z-.2), (.3, z-.12), (.4, z+.02), (.36, z+.14), (.2, z+.22)), x, y, SHELL, 20)
        spun(((.27, z+.17), (.2, z+.29), (.06, z+.35)), x, y, GLASS, 16)
        halo(x, y, z+.03, .41, .03, SUN_GLOW, n=20)
        cyl(.17, .05, (x, y, z-.2), GLOW, 14)
        for sx in (-1, 1):
            for sy in (-1, 1):
                u, v = x+sx*.56, y+sy*.56
                beam((x+sx*.22, y+sy*.22, z+.03), (u-sx*.2, v-sy*.2, z+.1), .11, SHELL)
                halo(u, v, z+.12, .3, .065, COMPOSITE, .9, 18)
                box((.52, .06, .02), (u, v, z+.12), SHELL_D, (0, 0, 35))
                box((.52, .06, .02), (u, v, z+.12), SHELL_D, (0, 0, 125))
                spun(((.05, z+.02), (.09, z+.1), (.05, z+.2)), u, v, SHELL, 8)
    # Four rays carry the beam that grows between them.
    for sx in (-1, 1):
        for sy in (-1, 1):
            beam((x+sx*.1, y+sy*.08, z-.2), (x+sx*.06, y+sy*.5, .98), .05, GLOW)
    tube(x, y, .86, .17, 1.2, COMPOSITE, GLOW)
    for yy in (-.34, 0, .34):
        cyl(.185, .06, (x, y+yy, .86), SHELL, 6, (90, 0, 0))
    # The pad under it, and finished beams that hover in a stack.
    spun(((.36, .14), (.3, .24), (.34, .28)), x, y, SHELL, 18)
    halo(x, y, .29, .3, .04, GLOW, n=18)
    for i in range(2):
        for j in range(2-i):
            tube(.52+.27*j+.135*i, .2, .3+.235*i, .13, .8, COMPOSITE, GLOW)
    small_tree(-.8, .42, .1, .8)
    hedge_box(-.7, -.5, .1, .32, .16)
    axe_block(7, .3, -.66, 1.1, z=.08)


# ---- The stone yard ---------------------------------------------------------------------

def stone_1():
    """Two standing stones and a capstone thatched with straw; a pick in the rock."""
    cyl(.97, .05, (0, 0, .025), EARTH, 16)
    rock(-.68, .3, .03, .42, .74, 1.08, 1)
    rock(.12, .5, .03, .46, .7, 1.02, 4)
    rock(-.28, .72, .03, .9, .3, .9, 2, (ROCK[1], ROCK[1], ROCK[0], ROCK[2]))
    rock(-.28, .36, 1.04, 1.5, 1.08, .34, 3)
    for i in range(9):
        a = i*tau/9
        cone(.2, .06, .13, (-.28+.4*math.cos(a), .36+.27*math.sin(a), 1.42), STRAW[i % 3], 5, (0, 0, i*31))
    cone(.46, .2, .2, (-.28, .36, 1.47), STRAW[1], 10)
    cone(.24, .05, .16, (-.28, .36, 1.62), STRAW[3], 8)
    # Rough blocks, sorted in a heap.
    for i, (x, y, z, s) in enumerate(((.66, .3, 0, .38), (.74, .72, 0, .34), (.7, -.08, 0, .34), (.7, .5, .27, .34), (.68, .14, .27, .32), (.7, .33, .52, .28))):
        rock(x, y, z+.03, s, s*.95, s*.78, 5+i)
    rock(.16, -.6, .03, .74, .56, .46, 9)
    pick_in(1, .16, -.6, .49)
    # A fire under the roof.
    for px, py in around(6, .15):
        ball(.06, (-.3+px, -.08+py, .06), b.stone)
    cone(.1, .01, .3, (-.3, -.08, .2), "#F59A2C", 6)
    cone(.055, .01, .2, (-.28, -.11, .18), "#FFD65A", 6)


def stone_2():
    """A tread wheel hoists blocks out of a pit."""
    paving(EARTH)
    # The pit: a dark floor in a ring of cut benches.
    for i in range(3):
        for (x, y, w, d) in ((-.72, -.5+.36*i, .36, .34), (-.36+.36*i, .56, .34, .36)):
            h = .34 if (i+(x < -.6)) % 2 else .46
            block(x, y, .04, w, d, h, ROCK[i % 3])
    block(-.72, .56, .04, .36, .36, .7, ROCK[2])
    block(-.72, .22, .5, .34, .32, .26, ROCK[3])
    box((.98, 1.0, .02), (-.1, -.12, .09), "#8E744F")
    # The wheel stands to the right.
    wx, wy, wz, r = .5, .34, .72, .6
    for x in (wx-.24, wx+.24):
        for s in (-1, 1):
            beam((x, wy+s*.42, .06), (x, wy, wz+.06), .085, b.dark)
    with moves("wheel", (wx, wy, wz), b.ACROSS):
        cyl(.075, .72, (wx, wy, wz), b.wood, 8, (0, 90, 0))
        for x in (wx-.15, wx+.15):
            for i in range(12):
                a = (i+.5)*tau/12
                box((.06, 2*r*math.tan(math.pi/12)+.03, .11), (x, wy-r*math.sin(a), wz+r*math.cos(a)), (LOG, "#DDA05C")[i % 2], (math.degrees(a), 0, 0))
            for i in range(3):
                box((.05, 2*r, .07), (x, wy, wz), b.light, (i*60, 0, 0))
        for i in range(12):
            a = i*tau/12
            box((.3, .05, .1), (wx, wy-(r-.03)*math.sin(a), wz+(r-.03)*math.cos(a)), b.wood, (math.degrees(a)+90, 0, 0))
    # The jib and its load.
    beam((.06, .5, .06), (.06, .34, 1.5), .12, b.wood)
    beam((.06, .36, 1.42), (-.2, -.5, 2.0), .11, b.light)
    beam((.06, .42, .7), (-.08, -.1, 1.68), .08, b.wood)
    cyl(.12, .1, (-.2, -.5, 2.0), b.dark, 10, (0, 90, 0))
    beam((.12, .34, 1.32), (-.18, -.45, 2.1), .03, "#F4D98B")
    beam((-.2, -.58, 1.98), (-.2, -.58, 1.3), .035, "#F4D98B")
    for s in (-1, 1):
        beam((-.2, -.58, 1.36), (-.2+s*.2, -.58, 1.14), .03, "#F4D98B")
    block(-.2, -.58, .82, .42, .36, .32, ROCK[3])
    for s in (-1, 1):
        box((.035, .39, .34), (-.2+s*.13, -.58, .98), b.dark)
    # Cut blocks and the pick.
    rock(.5, -.62, .06, .6, .5, .34, 9)
    pick_in(2, .5, -.62, .4, 1.1)


def stone_3():
    """The masons' yard: a great arch goes up beside a slate-roofed lodge."""
    paving(b.slate, h=.1)
    # The lodge.
    b.wall("stone", (1.6, .56, .66), (-.02, .58, .43), "stone")

    def roof():
        b.tiles(0, 0, .76, .4, 1.72, .4, 4, 8, SLATE)
        c.gable_roof(.56, 1.6, .38, (0, 0, .76), "#A69F92", "y")
    across(roof, (-.02, .58))
    b.window(.78, .58, .48, .24, .28, side=True, shutters="#425779", style="stone")
    # The arch: piers, wedge stones, a keystone in gold light.
    x, y, r, z = -.2, -.12, .54, 1.1
    for s in (-1, 1):
        for i in range(4):
            block(x+s*r, y, .1+.25*i, .34-.03*(i % 2), .44-.03*(i % 2), .245, ROCK[(i+(s > 0)) % 2+2])
    n = 7
    for i in range(n):
        a0, a1 = math.pi*(i+.04)/n, math.pi*(i+.96)/n
        lo, hi = r-.16, r+(.26 if i == n//2 else .17)
        q = [(x+lo*math.cos(a0), z+lo*math.sin(a0)), (x+hi*math.cos(a0), z+hi*math.sin(a0)), (x+hi*math.cos(a1), z+hi*math.sin(a1)), (x+lo*math.cos(a1), z+lo*math.sin(a1))]
        b.prism(q, y, .52 if i == n//2 else .42, "#F6E6B8" if i == n//2 else ROCK[i % 2+2])
    # Wooden centring still holds it.
    for i in range(6):
        a, q = math.pi*i/6, math.pi*(i+1)/6
        beam((x+.33*math.cos(a), y-.1, z+.33*math.sin(a)), (x+.33*math.cos(q), y-.1, z+.33*math.sin(q)), .06, b.light)
    beam((x-.34, y-.1, z), (x+.34, y-.1, z), .07, b.wood)
    beam((x, y-.1, z), (x, y-.1, z+.3), .06, b.wood)
    for s in (-1, 1):
        beam((x+s*.3, y-.1, .1), (x+s*.3, y-.1, z), .06, b.wood)
    # Dressed blocks.
    for i in range(3):
        for j in range(3-i):
            block(.72, -.4+.33*j+.165*i, .1+.21*i, .42, .31, .2, ("#EFE8D6", "#D7CDB5", "#C6C1AE")[(i+j) % 3])
    rock(.2, -.64, .08, .56, .44, .32, 9)
    pick_in(3, .2, -.64, .4, 1.1)


def bottle(x, y, r, h, mouth=True):
    """A brick kiln the shape of a bottle."""
    prof = ((1.0, 0), (1.02, .1), (1.0, .2), (.95, .3), (.85, .4), (.7, .5), (.54, .6), (.42, .7), (.35, .8), (.32, .9), (.34, 1))
    for k, ((r0, t0), (r1, t1)) in enumerate(zip(prof, prof[1:])):
        cone(r*r0, r*r1, h*(t1-t0), (x, y, .1+h*(t0+t1)/2), BRICKS[k % 2], 14, (0, 0, 13*k))
    for t, q in ((.0, 1.07), (.21, 1.03), (.7, .46), (.97, .4)):
        cyl(r*q, .07, (x, y, .1+h*t+.02), b.pale if t in (.0, .97) else IRON, 14)
    cyl(r*.27, .03, (x, y, .1+h+.03), "soil_dark", 10)
    for side in (False, True):
        def fire():
            b.arch(0, -r*1.0, 0, .5, .58, b.pale, .16)
            b.arch(0, -r*1.0-.07, 0, .38, .48, HOT, .05)
            b.arch(0, -r*1.0-.09, 0, .26, .33, HOT_L, .05)
        put(fire, x, y, .1, 90 if side else 0, max(.8, r/.5))


def brick_pile(x, y, z, w=.46, d=.36, rows=4, colors=BRICKS):
    box((w+.06, d+.06, .05), (x, y, z+.025), b.wood)
    for i in range(rows):
        for j in range(3):
            along = i % 2
            size = (w/3-.012, d, .1) if along else (w, d/3-.012, .1)
            at = (x-w/2+w*(j+.5)/3, y) if along else (x, y-d/2+d*(j+.5)/3)
            box(size, (*at, z+.1+.108*i), colors[(i*2+j) % 3])


def stone_4():
    """The brickworks: two bottle kilns with fire in their mouths."""
    paving(b.slate, h=.1)
    bottle(-.36, .3, .56, 2.25)
    bottle(.56, .56, .36, 1.5)
    brick_pile(.7, -.06, .1, rows=5)
    brick_pile(-.68, -.72, .1, .46, .36, rows=3)
    rock(.56, -.66, .08, .6, .48, .34, 9, CLAY_ROCK)
    pick_in(4, .56, -.66, .42, 1.1)
    gas_lamp(-.88, -.3, .85, .08)


def stone_5():
    """The cement works: white silos with copper caps, fed by a long belt."""
    paving(b.pale, h=.1)
    for x, y, r, h in ((.06, .4, .44, 1.75), (.7, .64, .28, 1.2)):
        cyl(r, h, (x, y, .1+h/2), WHITE, 18)
        for t in (.02, .36, .7, 1):
            cyl(r+.035, .07, (x, y, .1+h*t), "#E9D6AE" if t < 1 else GOLD, 18)
        for k in range(3):
            lo, hi = 1-k/3, 1-(k+1)/3
            cone((r+.1)*lo, (r+.1)*max(hi, .05), .17, (x, y, .22+h+.16*k), COPPER[k % 2+1], 18)
        ball(.06, (x, y, .75+h), GOLD)
    b.entrance(.1, -.04, .1, .36, .54, "#7A2F4B")
    b.window(.5, .4, 1.1, .26, .34, side=True, style="brick")
    b.window(.5, .4, .5, .26, .34, side=True, style="brick", flowers=True)
    # The belt climbs from the clay to the top of the tall silo.
    p, q = b.Vector((-.8, -.62, .42)), b.Vector((-.2, .24, 1.84))
    v = q-p
    side = b.Vector((v.y, -v.x, 0)).normalized()*.15
    beam(p, q, .22, IRON)
    beam(p+b.Vector((0, 0, .1)), q+b.Vector((0, 0, .1)), .14, "#C9713F")
    for s in (-1, 1):
        beam(p+side*s, q+side*s, .07, YELLOW)
        for f in (.16, .5):
            m = p+v*f
            beam(m+side*s, (m.x+side.x*s*1.5, m.y+side.y*s*1.5, .1), .06, IRON)
    for i in range(6):
        m = p+v*(.1+.155*i)
        ball(.11, (m.x, m.y, m.z+.2), CLAY_ROCK[i % 3])
    box((.4, .4, .44), (q.x+.05, q.y+.05, q.z+.1), WHITE)
    cone(.37, .08, .2, (q.x+.05, q.y+.05, q.z+.41), COPPER[3], 4, (0, 0, 45))
    # Clay at the foot, bricks ready at the side.
    cone(.3, .1, .3, (-.72, -.68, .25), CLAY_ROCK[0], 8)
    rock(.3, -.66, .08, .62, .5, .34, 9, CLAY_ROCK)
    pick_in(5, .3, -.66, .42, 1.1)
    brick_pile(.74, -.04, .1, .42, .5, rows=5)


def stone_6():
    """The glassworks: a white oven that glows, and tall new sheets of glass in many tints."""
    soft_box((1.92, 1.92, .1), (0, 0, .05), "#D8D3C6", .03)
    x, y, r = -.32, .26, .66
    spun([(r*1.04, .1), (r*1.04, .22)]+[(r*math.cos(a), .22+r*1.15*math.sin(a)) for a in [math.pi/2*i/6 for i in range(6)]], x, y, WHITE, 22)
    halo(x, y, .24, r*1.03, .05, CEDAR[0], n=22)
    # A white flue with a garden round its foot and a band of glow.
    cyl(.38, .1, (x, y, .92), CEDAR[0], 16)
    for i, (dx, dy) in enumerate(around(9, .31)):
        ball(.095, (x+dx, y+dy, 1.0), ("leaf", "leaf_light", "hedge")[i % 3])
    cone(.22, .17, .62, (x, y, 1.27), WHITE, 16)
    cyl(.187, .09, (x, y, 1.42), HOT_L, 16)
    cyl(.215, .07, (x, y, 1.6), WHITE, 16)
    cyl(.14, .03, (x, y, 1.64), HOT, 14)
    for turn in (0, 90):
        def oven():
            b.arch(0, -r*.92, 0, .68, .68, CEDAR[1], .2)
            b.arch(0, -r*.92-.09, 0, .56, .59, HOT, .05)
            b.arch(0, -r*.92-.11, 0, .38, .42, HOT_L, .05)
        put(oven, x, y, .1, turn)
    # Sheets of glass stand in a cedar rack, the front one lowest.
    for i, (h, tint, shine, rim) in enumerate(((1.3, "#7CC7E6", "#C2ECF8", GLASS_D), (1.02, "#F2B45C", "#FBDDA6", "#C9802E"), (.74, "#63CDB4", "#B8EFE2", COMPOSITE_D))):
        gx, z0, w = .46+.19*i, .16, .92
        box((.05, w+.05, h+.05), (gx, .44, z0+h/2), rim)
        box((.06, w, h), (gx, .44, z0+h/2), tint)
        for a in (-.22, .14):
            c.mesh([(gx+.033, .44+u*w, z0+h/2+v*h) for u, v in ((a-.09, -.5), (a+.04, -.5), (a+.27, .5), (a+.14, .5))], [(0, 1, 2, 3)], shine)
    for yy in (-.03, .44, .91):
        box((.62, .09, .14), (.66, yy, .16), CEDAR[0])
    solar(-.74, -.36, .1, .3, .3)
    hedge_box(-.66, -.82, .1, .44, .15)
    rock(.5, -.66, .09, .6, .46, .3, 9, SAND)
    pick_in(6, .5, -.66, .39, 1.05)


def crystal(x, y, z, r, h, lean=(0, 0), colors=CRYSTAL):
    """A six-sided crystal with a light side and a pointed top."""
    n = 6
    v = [(r*.7*math.cos(i*tau/n), r*.7*math.sin(i*tau/n), 0) for i in range(n)]
    v += [(r*math.cos(i*tau/n)+lean[0]*h*.7, r*math.sin(i*tau/n)+lean[1]*h*.7, h*.7) for i in range(n)]
    v.append((lean[0]*h, lean[1]*h, h))
    f = [(i, (i+1) % n, n+(i+1) % n, n+i) for i in range(n)]+[(n+i, n+(i+1) % n, 2*n) for i in range(n)]+[tuple(reversed(range(n)))]
    o = c.mesh(v, f, colors[0], (x, y, z))
    for col in colors[1:]:
        o.data.materials.append(c.mat(col))
    for p in o.data.polygons:
        i = p.index % n
        p.material_index = (3 if i in (4, 5) else 2) if n <= p.index < 2*n else (2 if i == 4 else 1 if i in (0, 1) else 0)
    return o


def stone_7():
    """The crystal grower: glass grows in a white bowl, held in a ring of light."""
    spun(((.96, 0), (.98, .05), (.9, .11), (.62, .15)), 0, 0, SHELL_D, 24)
    halo(0, 0, .135, .8, .035, GLOW)
    x, y = -.12, .16
    spun(((.3, .13), (.24, .28), (.42, .42), (.62, .52), (.68, .62), (.6, .63), (.45, .56)), x, y, SHELL, 24)
    halo(x, y, .6, .72, .035, GLOW)
    for dx, dy, r, h, lean in ((0, 0, .24, 1.55, (0, 0)), (-.26, .02, .17, 1.05, (-.22, 0)), (.26, .06, .18, 1.15, (.24, .05)),
                               (.04, -.28, .15, .8, (.05, -.3)), (.0, .26, .16, 1.1, (0, .2)), (-.2, -.24, .11, .5, (-.35, -.35)), (.26, -.2, .11, .55, (.35, -.3))):
        crystal(x+dx, y+dy, .5, r, h, lean)
    # Three fins hold the ring that feeds them.
    for i in range(3):
        a = i*tau/3+tau/4
        pts = [(.66, .5), (.86, .86), (.84, 1.3)]
        for (r0, z0), (r1, z1) in zip(pts, pts[1:]):
            beam((x+r0*math.cos(a), y+r0*math.sin(a), z0), (x+r1*math.cos(a), y+r1*math.sin(a), z1), .09, SHELL)
    with moves("rings", (x, y, 1.34), b.UP):
        halo(x, y, 1.34, .84, .075, SHELL, n=26)
        halo(x, y, 1.34, .76, .03, SUN_GLOW, n=26)
        for i in range(3):
            a = i*tau/3+tau/12
            ball(.09, (x+.84*math.cos(a), y+.84*math.sin(a), 1.34), GLOW)
    # Grown crystals hover, ready to go; the pick rests in the mother rock.
    for i in range(3):
        crystal(.74, .1+.28*i, .3+.06*(i % 2), .12, .46)
    small_tree(-.8, -.44, .1, .75)
    rock(.26, -.66, .1, .56, .46, .28, 9, CRYSTAL)
    pick_in(7, .26, -.66, .4, 1.05)


if __name__ == "__main__":
    generate({
        **{f"woodcutter_lodge_a{i}": (f, 2, n) for i, f, n in ((1, wood_1, 2600), (2, wood_2, 3000), (3, wood_3, 3000), (4, wood_4, 3500),
                                                               (5, wood_5, 3500), (6, wood_6, 3500), (7, wood_7, 3500))},
        **{f"stonecutter_yard_a{i}": (f, 2, n) for i, f, n in ((1, stone_1, 2600), (2, stone_2, 2800), (3, stone_3, 3200), (4, stone_4, 3400),
                                                               (5, stone_5, 3500), (6, stone_6, 3500), (7, stone_7, 3500))},
    })
