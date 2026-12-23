"""Workplaces of the seven ages: woodcutter, stone yard, sawmill, workshop, quarry, mine, mill, forager and weaver.

    Blender -b --factory-startup --python art/build_ages_work.py [-- woodcutter_lodge_a1 stonecutter_yard_a4 ...]

One big sign stays through all ages: the woodcutter's axe in its block beside a stack of the frame material (logs,
squared timber, steel, composite), and the stone yard's pick in its rock beside a stack of the wall material (stone,
brick, glass).
"""
import math
import os
import sys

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


def axe_block(age, x, y, s=1., lean=34, z=0., left=False):
    """The axe in its chopping block, turned to face the village camera, its handle to the right or to the left."""
    r, h = .21, .27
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
    q = -q if left else q
    put(lambda: swing(lambda: axe(age), lean), x-q, y-q, z+h+s*.37*math.cos(a)+.08*(age == 7), 225 if left else 45, s)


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


def pick_in(age, x, y, top, s=.95, lean=36, left=False):
    """The pick, one point in the rock whose top is at (x, y, top)."""
    a = math.radians(lean)
    u, v = .14, -.44  # the lower point in the tool's own plane
    q = s*(u*math.cos(a)-v*math.sin(a))/math.sqrt(2)
    q = -q if left else q
    put(lambda: swing(lambda: pick(age), lean), x-q, y-q, top-s*(u*math.sin(a)+v*math.cos(a))-.07, 225 if left else 45, s)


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
    axe_block(1, -.26, -.58, left=True)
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
    axe_block(2, -.6, -.58, z=.06, left=True)
    b.barrel(.08, -.62, .11, .07)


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
    axe_block(3, -.52, -.54, z=.08, left=True)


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
    with b.moving("ladle", (px, py, pz), b.ACROSS):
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
    axe_block(4, .46, -.8, z=.08)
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
    with b.moving("crane", (cx, cy, top), b.UP):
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
    axe_block(5, .42, -.8, z=.08)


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
            panel(x, yy, z+.06, .34, .42, (0, a-3, 0))
    beam((.9, .9, .1), (.7, .8, 1.72), .07, IRON)
    beam((.5, .9, .1), (.66, .8, 1.68), .07, IRON)
    # The robot arm.
    ax, ay = .2, -.24
    cyl(.24, .12, (ax, ay, .16), IRON, 14)
    cyl(.18, .16, (ax, ay, .28), WHITE, 14)
    with b.moving("arm", (ax, ay, .3), b.UP):
        e, w = (ax+.14, ay+.14, 1.2), (ax-.38, ay-.38, 1.3)
        cyl(.16, .32, (ax, ay, .46), WHITE, 12, (90, 0, 45))
        beam((ax, ay, .46), e, .18, ROBOT)
        cyl(.15, .3, e, WHITE, 12, (90, 0, 45))
        beam(e, w, .15, ROBOT)
        cyl(.11, .24, w, WHITE, 10, (90, 0, 45))
        beam(w, (w[0], w[1], .92), .08, IRON)
        box((.26, .26, .05), (w[0], w[1], .91), IRON)
        tube(w[0], w[1], .75, .14, .8)
    # What it builds: a stack of beams, their cores to the front.
    for i in range(2):
        for j in range(3-i):
            tube(.38+.25*j+.125*i, .42, .21+.21*i, .125, .8)
    hedge_box(-.62, -.84, .1, .55, .15)
    small_tree(-.8, -.55, .1, .95)
    axe_block(6, .56, -.78, z=.08)


def wood_7():
    """The assembler: a great drone over its landing bowl holds a new beam in four rays of light."""
    spun(((.62, 0), (.86, .06), (.99, .24), (1.0, .32), (.94, .34), (.84, .2), (.6, .14)), 0, 0, SHELL, 28)
    halo(0, 0, .33, .965, .04, GLOW, n=28)
    x, y, z = -.06, .06, 1.95
    with b.moving("drone", (x, y, z), b.UP):
        spun(((.16, z-.24), (.42, z-.14), (.54, z+.02), (.5, z+.15), (.3, z+.25)), x, y, SHELL, 22)
        spun(((.36, z+.21), (.28, z+.35), (.1, z+.43)), x, y, GLASS, 16)
        halo(x, y, z+.03, .55, .035, SUN_GLOW, n=22)
        cyl(.26, .05, (x, y, z-.24), GLOW, 16)
        for sx in (-1, 1):
            for sy in (-1, 1):
                u, v = x+sx*.62, y+sy*.62
                beam((x+sx*.3, y+sy*.3, z+.03), (u-sx*.18, v-sy*.18, z+.1), .14, SHELL)
                halo(u, v, z+.12, .29, .075, COMPOSITE, .9, 18)
                for q in (35, 125):
                    box((.5, .07, .02), (u, v, z+.12), SHELL_D, (0, 0, q))
                spun(((.05, z+.02), (.1, z+.1), (.05, z+.22)), u, v, SHELL, 8)
    # Four rays carry the beam that grows between them.
    for sx in (-1, 1):
        for sy in (-1, 1):
            beam((x+sx*.16, y+sy*.12, z-.24), (x+sx*.1, y+sy*.5, 1.28), .06, GLOW)
    tube(x, y, 1.12, .2, 1.3, COMPOSITE, GLOW)
    for yy in (-.36, 0, .36):
        cyl(.22, .07, (x, y+yy, 1.12), SHELL, 6, (90, 0, 0))
    # Finished beams lie in the bowl.
    for i in range(3):
        for j in range(3-i):
            tube(.0+.29*j+.145*i, .16, .3+.25*i, .145, 1.1-.06*i, COMPOSITE, GLOW)
    small_tree(-.62, .36, .16, .85)
    hedge_box(-.62, -.3, .16, .16, .36)
    axe_block(7, .26, -.66, z=.12)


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
    rock(-.36, -.56, .03, .6, .5, .42, 9)
    pick_in(1, -.36, -.56, .46, left=True)
    # A fire under the roof.
    for px, py in around(6, .15):
        ball(.06, (.2+px, -.5+py, .06), b.stone)
    cone(.1, .01, .3, (.2, -.5, .2), "#F59A2C", 6)
    cone(.055, .01, .2, (.22, -.53, .18), "#FFD65A", 6)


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
    with b.moving("treadwheel", (wx, wy, wz), b.ACROSS):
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
    rock(.6, -.72, .06, .54, .44, .32, 9)
    pick_in(2, .6, -.72, .38)


def stone_3():
    """The masons' yard: a great pick stands in a tower of white blocks, beside a finished column and a low lodge."""
    paving(b.slate, h=.1)
    b.wall("stone", (1.6, .56, .56), (-.02, .62, .38), "stone")

    def roof():
        b.tiles(0, 0, .66, .4, 1.72, .36, 4, 6, SLATE)
        c.gable_roof(.56, 1.6, .34, (0, 0, .66), "#A69F92", "y")
    across(roof, (-.02, .62))
    b.window(.78, .62, .42, .24, .26, side=True, shutters="#425779", style="stone")
    # Blocks as white as the quarry gives them, large ones, in two steps.
    fair = ("#F6EFDC", "#E9DFC8", "#FBF6E8")
    for x, y, z, w, d, h, col in ((.3, -.3, .1, .78, .74, .5, 1), (.36, -.24, .6, .6, .58, .42, 0), (.76, -.72, .1, .34, .34, .28, 2)):
        block(x, y, z, w, d, h, fair[col])
    # Chisel marks: this one is half dressed.
    for i in range(3):
        box((.05, .02, .3), (.1+.17*i, -.68, .35), "#CDBF9F", (0, 14, 0))
    pick_in(3, .36, -.24, 1.02, 1.35)
    # The finished column, with its capital.
    cx, cy = -.56, -.3
    block(cx, cy, .1, .5, .5, .14, fair[1])
    spun(((.19, .24), (.17, .34), (.155, 1.12), (.2, 1.2)), cx, cy, fair[2], 12)
    block(cx, cy, 1.2, .5, .5, .15, fair[0])
    for x, y, q in ((-.2, -.76, .13), (-.86, -.78, .1)):
        rock(x, y, .08, 2*q, 1.7*q, q, 5)


def bottle(x, y, r, h, mouth=True):
    """A brick kiln the shape of a bottle."""
    prof = ((1.0, 0), (1.02, .1), (1.0, .2), (.95, .3), (.85, .4), (.7, .5), (.54, .6), (.42, .7), (.35, .8), (.32, .9), (.34, 1))
    for k, ((r0, t0), (r1, t1)) in enumerate(zip(prof, prof[1:])):
        cone(r*r0, r*r1, h*(t1-t0), (x, y, .1+h*(t0+t1)/2), BRICKS[k % 2], 14, (0, 0, 13*k))
    for t, q in ((.0, 1.07), (.21, 1.03), (.7, .46), (.97, .4)):
        cyl(r*q, .07, (x, y, .1+h*t+.02), b.pale if t in (.0, .97) else CLAY[1], 14)
    cyl(r*.27, .03, (x, y, .1+h+.03), "soil_dark", 10)
    for side in (False, True):
        def fire():
            b.arch(0, -r*1.0, 0, .5, .58, b.pale, .16)
            b.arch(0, -r*1.0-.07, 0, .38, .48, HOT, .05)
            b.arch(0, -r*1.0-.09, 0, .26, .33, HOT_L, .05)
        put(fire, x, y, .1, 90 if side else 0, max(.8, r/.5))


def brick_pile(x, y, z, w=.46, d=.36, rows=4, colors=("#DC6746", "#C45036", "#EA8C64")):
    box((w+.06, d+.06, .05), (x, y, z+.025), b.wood)
    for i in range(rows):
        for j in range(3):
            along = i % 2
            size = (w/3-1.7*b.JOINT[0], d, .1) if along else (w, d/3-1.7*b.JOINT[0], .1)
            at = (x-w/2+w*(j+.5)/3, y) if along else (x, y-d/2+d*(j+.5)/3)
            box(size, (*at, z+.1+.108*i), colors[(i*2+j) % 3])


def stone_4():
    """The brickworks: two bottle kilns with fire in their mouths."""
    paving(b.slate, h=.1)
    bottle(-.36, .3, .56, 2.25)
    bottle(.56, .56, .36, 1.5)
    brick_pile(.7, -.06, .1, rows=5)
    brick_pile(-.68, -.72, .1, .46, .36, rows=3)
    rock(.56, -.74, .08, .56, .42, .32, 9, CLAY_ROCK)
    pick_in(4, .56, -.74, .4)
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
    rock(.44, -.74, .08, .56, .42, .32, 9, CLAY_ROCK)
    pick_in(5, .44, -.74, .4)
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
    rock(.56, -.74, .09, .56, .42, .3, 9, SAND)
    pick_in(6, .56, -.74, .39)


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
    with b.moving("rings", (x, y, 1.34), b.UP):
        halo(x, y, 1.34, .84, .075, SHELL, n=26)
        halo(x, y, 1.34, .76, .03, SUN_GLOW, n=26)
        for i in range(3):
            a = i*tau/3+tau/12
            ball(.09, (x+.84*math.cos(a), y+.84*math.sin(a), 1.34), GLOW)
    # Grown crystals hover, ready to go; the pick rests in the mother rock.
    for i in range(3):
        crystal(.74, .1+.28*i, .3+.06*(i % 2), .12, .46)
    small_tree(-.8, -.44, .1, .75)
    rock(.4, -.62, .1, .52, .42, .28, 9, CRYSTAL)
    pick_in(7, .4, -.62, .38)


# ---- The sawmill -------------------------------------------------------------------------

def lean_roof(x0, x1, y_hi, z_hi, y_lo, z_lo, rows, cols, colors, t=.07):
    """One slope of shingles or slates that falls to the front."""
    a = math.degrees(math.atan2(z_hi-z_lo, y_hi-y_lo))
    length = math.hypot(z_hi-z_lo, y_hi-y_lo)
    box((x1-x0, length, t), ((x0+x1)/2, (y_hi+y_lo)/2, (z_hi+z_lo)/2), b.dark, (a, 0, 0))
    w = (x1-x0+.06)/cols
    for i in range(rows):
        f = (i+.5)/rows
        for j in range(cols):
            box((w-1.7*b.JOINT[0], length/rows*1.22, .05), (x0-.03+w*(j+.5), y_hi+(y_lo-y_hi)*f, z_hi+(z_lo-z_hi)*f+t*.5+.03),
                colors[(i*3+j*7+i*j) % len(colors)], (a-5, 0, 0))


def hip(x, y, z, w, d, h, colors, layers=4, top=(.2, .2), tile=0.):
    """A four-sided roof in stepped courses, from (w, d) at the eaves to `top`; `tile` is the width of a shingle."""
    for k in range(layers):
        f0, f1 = k/layers, (k+1)/layers
        size = lambda f, g=0.: ((w+(top[0]-w)*f)/2+g, (d+(top[1]-d)*f)/2+g)
        (a0, b0), (a1, b1) = size(f0, .03), size(f1, .0)
        z0, z1 = z+h*f0-.02, z+h*f1+.02
        v = [(x+sx*a0, y+sy*b0, z0) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]+[(x+sx*a1, y+sy*b1, z1) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        c.mesh(v, [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], colors[k % len(colors)])
        # Some shingles of other tints on the two sides that the village camera sees.
        for side in (0, 1) if tile else ():
            lo, hi, near, far = (a0, a1, b0, b1) if side == 0 else (b0, b1, a0, a1)
            n = max(1, round(2*lo/tile))
            for i in range(n):
                if (i*2+k*3+side) % 3 == 0:
                    continue
                q = []
                for u, r, zz in ((i/n, 0, z0), ((i+1)/n, 0, z0), ((i+1)/n, 1, z1), (i/n, 1, z1)):
                    along, out = (u*2-1)*(hi if r else lo)*.985, (far if r else near)+.007
                    q.append((x+along, y-out, zz+.006) if side == 0 else (x+out, y+along, zz+.006))
                c.mesh(q, [(0, 1, 2, 3)], colors[(i*5+k*2+side) % len(colors)])


def disc_blade(x, y, z, r, steel="#D7E7EB", plate="#9FB1BC", hub=GOLD, teeth=14, t=.05):
    """A round saw that faces the front."""
    pts = []
    for i in range(teeth):
        a = tau*i/teeth
        pts += [(x+r*math.cos(a), z+r*math.sin(a)), (x+r*.82*math.cos(a+tau/teeth*.3), z+r*.82*math.sin(a+tau/teeth*.3))]
    b.prism(pts, y, t, steel)
    cyl(r*.62, t+.02, (x, y, z), plate, 16, (90, 0, 0))
    cyl(r*.22, t+.08, (x, y, z), hub, 10, (90, 0, 0))


def planks(x, y, z, l=.8, w=.3, n=4, colors=("#F4C27C", "#DD9A55"), along=True):
    for i in range(n):
        size = (l-.05*(i % 2), w, .07) if along else (w, l-.05*(i % 2), .07)
        box(size, (x, y, z+.035+.08*i), colors[i % 2])


def saw_bench(z, y=-.5, leg=b.wood, top=b.light, w=1.76):
    for x in (-.62, .1, .62):
        for s in (-1, 1):
            beam((x, y+s*.2, .06), (x, y+s*.1, z-.05), .08, leg)
    for s in (-1, 1):
        box((w, .13, .09), (0, y+s*.13, z), top)


def saw_2():
    """A low shed of poles and shingles; the log goes in on the left and comes out as planks."""
    paving()
    for x in (-.82, 0, .82):
        cyl(.07, 1.5, (x, .84, .8), LOG, 7)
        cyl(.07, .98, (x, .0, .54), LOG, 7)
        beam((x, .84, 1.5), (x, -.08, .98), .09, LOG_D)
    cyl(.07, 1.84, (0, 0, 1.02), LOG, 7, (0, 90, 0))
    lean_roof(-.94, .94, .96, 1.66, -.14, 1.04, 5, 8, SHINGLE)
    cyl(.075, 1.96, (0, .96, 1.72), SHINGLE[0], 8, (0, 90, 0))
    for i in range(4):
        cyl(.1, 1.6, (0, .84, .16+.19*i), (LOG, "#A56E3A")[i % 2], 7, (0, 90, 0))
    planks(.35, .4, .08, .9, .4, 6)
    planks(-.5, .4, .08, .7, .4, 3)
    saw_bench(.46)
    log(-.5, -.5, .66, .17, .86, side=True)
    planks(.46, -.5, .51, .84, .26, 2)
    with b.moving("saw", (0, -.5, .62), b.FRONT):
        disc_blade(0, -.5, .62, .46)
    for i in range(3):
        log(-.62+.27*i, -.88, .16, .1, .3)


def saw_3():
    """A stone pavilion on a canal: logs float in, the current turns the saw."""
    paving(b.slate, h=.1)
    # The canal runs along the front.
    box((1.96, .44, .16), (0, -.76, .1), b.slate)
    box((1.98, .3, .03), (0, -.76, .19), "water")
    for yy in (-.97, -.55):
        for i in range(7):
            box((.27, .1, .14+.02*(i % 2)), (-.84+.28*i, yy, .22), ("#C6C1AE", "#B3B3A8", "#D7CDB5")[i % 3])
    log(-.5, -.76, .26, .11, .66, side=True)
    log(.42, -.76, .26, .11, .5, side=True)
    for sx in (-1, 1):
        for y in (-.2, .78):
            b.wall("stone", (.24, .24, .96), (sx*.76, y, .56), "stone")
            box((.32, .32, .08), (sx*.76, y, 1.06), b.pale)
    b.wall("stone", (1.4, .14, .6), (0, .8, .4), "stone")
    box((1.86, .2, .13), (0, -.2, 1.15), b.light)
    box((.2, 1.3, .13), (.76, .29, 1.15), b.light)
    hip(0, .28, 1.2, 2.06, 1.46, .56, SLATE[1:], 4, (.94, .1), .26)
    cyl(.07, .98, (0, .28, 1.77), SLATE[0], 8, (0, 90, 0))
    saw_bench(.5, -.1, b.wood, "#DDA05C", 1.2)
    planks(.36, -.1, .55, .56, .28, 3, ("#F8D79A", "#DDA05C"))
    box((.46, .24, .24), (-.4, -.1, .67), "#C98A4B")
    with b.moving("saw", (0, -.32, .66), b.FRONT):
        disc_blade(0, -.32, .66, .44, plate="#4C6A88")
    planks(.2, .5, .1, 1.0, .3, 5, ("#F8D79A", "#DDA05C"))


def saw_4():
    """The steam saw: a brick shed with a toothed roof, a boiler and a great flywheel."""
    paving(b.slate, h=.1)
    y, d = .42, 1.02
    b.wall("brick", (1.72, d, .84), (0, y, .52), "brick")
    box((1.82, d+.1, .07), (0, y, .95), b.pale)
    # Three teeth of roof, each with a tall pane to the light.
    for i in range(3):
        x0, w, h = -.86+.573*i, .573, .5
        b.prism([(x0, .98), (x0+w, .98), (x0+w, .98+h), (x0+w-.06, .98+h)], y, d, "#B34B36")
        L = math.hypot(w, h)
        a = -math.degrees(math.atan2(h, w))
        for k in range(3):
            f = (k+.5)/3
            box((L/3*1.15, d+.1, .05), (x0+w*f-.03, y, .99+h*f+.04), CLAY[1+k % 3], (0, a+4, 0))
        box((.05, d-.04, h-.1), (x0+w+.01, y, .98+h/2), "#FFC35B")
        for u in (-.25, 0, .25):
            box((.07, .035, h-.06), (x0+w+.01, y+u*d, .98+h/2), IRON)
        box((.09, d+.12, .06), (x0+w, y, .98+h+.02), b.pale)
    b.window(.865, .1, .55, .26, .34, side=True, style="brick")
    b.arch(-.5, y-d/2-.02, .1, .6, .7, b.pale, .06)
    b.arch(-.5, y-d/2-.04, .1, .48, .62, "#3A2A2E", .06)
    # The steam engine with its wheel.
    ex, ey = .62, -.52
    cyl(.24, .7, (ex, ey, .42), "#3F6E8C", 14, (90, 0, 0))
    for yy in (-.3, 0, .3):
        cyl(.255, .06, (ex, ey+yy, .42), GOLD, 14, (90, 0, 0))
    box((.4, .56, .14), (ex, ey, .16), IRON)
    cyl(.075, .8, (ex, ey-.2, .98), IRON, 10)
    cone(.08, .15, .14, (ex, ey-.2, 1.43), GOLD, 10)
    ball(.09, (ex, ey+.12, .7), GOLD, 1)
    with b.moving("flywheel", (ex+.31, ey, .5), b.ACROSS):
        put(lambda: hoop(0, 0, 0, .36, .045, "#C8472F"), ex+.33, ey, .5, 90)
        for q in (0, 60, 120):
            box((.04, .7, .05), (ex+.33, ey, .5), "#C8472F", (q, 0, 0))
        cyl(.07, .12, (ex+.33, ey, .5), GOLD, 8, (0, 90, 0))
    for x in (-.86, -.1):
        box((.1, .34, .36), (x, -.52, .26), IRON)
    box((1.1, .3, .07), (-.4, -.52, .46), STEEL)
    ibeam(-.46, -.52, .5, .9, HOT, HOT_L, 1.0, side=True)
    with b.moving("saw", (-.2, -.72, .6), b.FRONT):
        disc_blade(-.2, -.72, .6, .42, plate=IRON)
    for i in range(3):
        box((.6, .1, .04), (-.6+.05*i, -.94+.02*i, .12+.05*i), STEEL_L if i % 2 else STEEL)


def hoop(x, y, z, r, t, color, n=20, squash=.7):
    """A ring that stands upright and faces the front."""
    before = set(b.parts())
    halo(0, 0, 0, r, t, color, squash, n)
    b.bpy.context.view_layer.update()
    m = b.Matrix.Translation((x, y, z)) @ b.Matrix.Rotation(math.pi/2, 4, "X")
    for o in later(before):
        o.matrix_world = m @ o.matrix_world


def saw_5():
    """The electric saw hall: a white front that climbs in steps, the great blade like a rose window."""
    paving(b.pale, h=.1)
    # Low wings under copper.
    box((1.8, .9, .7), (0, .46, .45), WHITE)
    box((1.88, .98, .07), (0, .46, .14), "#E9D6AE")
    hip(0, .46, .8, 1.96, 1.06, .34, [COPPER[2], COPPER[1]], 3, (1.3, .4))
    for y in (.24, .7):
        b.window(.905, y, .5, .26, .36, side=True, style="brick")
    # The front, a broad stair of white and gold.
    y = -.06
    for w, z0, z1 in ((1.3, .1, 1.24), (1.02, 1.24, 1.62), (.66, 1.62, 1.92)):
        box((w, .36, z1-z0), (0, y, (z0+z1)/2), WHITE)
        box((w+.08, .44, .07), (0, y, z1), GOLD)
    for s in (-1, 1):
        box((.1, .06, 1.1), (s*.54, y-.2, .66), "#E9D6AE")
        ball(.06, (s*.56, y, 1.34), "#FFDC76")
        ball(.06, (s*.42, y, 1.72), "#FFDC76")
    ball(.09, (0, y, 2.03), "#FFDC76")
    cyl(.5, .08, (0, y-.2, 1.2), GOLD, 20, (90, 0, 0))
    cyl(.45, .09, (0, y-.21, 1.2), COPPER[0], 20, (90, 0, 0))
    with b.moving("saw", (0, y-.29, 1.2), b.FRONT):
        disc_blade(0, y-.29, 1.2, .42, "#F3F7F7", "#B9C7CF", "#D6452F")
    # Girders ride out of the lit gate on rollers.
    box((.8, .05, .46), (0, y-.19, .36), "#FFDE86")
    for s in (-1, 1):
        box((.06, .62, .16), (s*.42, -.6, .18), IRON)
    for i in range(3):
        cyl(.06, .8, (0, -.4-.21*i, .22), STEEL, 9, (0, 90, 0))
    for x in (-.2, .2):
        ibeam(x, -.55, .29, .8, PRIMER, PRIMER_L, 1.2)
    # The motor and its wires.
    cyl(.17, .36, (.76, -.56, .32), COPPER[2], 12, (0, 90, 0))
    for x in (.62, .76, .9):
        cyl(.185, .04, (x, -.56, .32), COPPER[0], 12, (0, 90, 0))
    box((.4, .3, .1), (.76, -.56, .13), IRON)
    cyl(.035, 1.0, (.86, -.28, .6), b.dark, 7)
    box((.3, .05, .05), (.86, -.28, 1.0), b.dark)
    for x in (.76, .96):
        ball(.045, (x, -.28, 1.07), WHITE)
        beam((x, -.28, 1.08), (.7, .1, 1.0), .016, IRON)
    for i in range(2):
        ibeam(-.76+.02*i, -.5, .1+.24*i, .74, PRIMER, PRIMER_L, 1.1)


def saw_6():
    """A hall under a green hill, with a quiet saw in a white ring."""
    soft_box((1.92, 1.92, .1), (0, 0, .05), "#D8D3C6", .03)
    y0, y1, n = -.04, .92, 12
    pt = lambda r, i: (r*math.cos(math.pi*i/n)*.92, .1+r*math.sin(math.pi*i/n)*1.0)
    b.prism([pt(.94, i) for i in range(n+1)], (y0+y1)/2, y1-y0-.06, CEDAR[1])
    for i in range(n):
        (ax, az), (bx, bz), (cx, cz), (dx, dz) = pt(.9, i), pt(1.02, i), pt(1.02, i+1), pt(.9, i+1)
        b.prism([(ax, az), (bx, bz), (cx, cz), (dx, dz)], (y0+y1)/2+.03, y1-y0, ("#8CC752", "#79B847")[i % 2])
        b.prism([(ax, az), (bx*1.02, bz*1.02), (cx*1.02, cz*1.02), (dx, dz)], y0-.02, .08, WHITE)
    # Glass in the mouth of the hill.
    b.prism([pt(.78, i) for i in range(n+1)], y0+.0, .06, IRON)
    b.prism([pt(.74, i) for i in range(n+1)], y0-.02, .06, GLASS)
    for x in (-.36, .36):
        box((.03, .03, .66), (x, y0-.06, .43), WHITE)
    for u, z, a in ((-.22, .5, 0), (.12, .52, 0)):
        c.mesh([(u-.06, y0-.053, z-.36), (u+.02, y0-.053, z-.36), (u+.2, y0-.053, z+.22), (u+.12, y0-.053, z+.22)], [(0, 1, 2, 3)], GLASS_L)
    for i, (x, yy) in enumerate(((-.5, .2), (.05, .7), (.42, .5), (.62, .2), (-.2, .4))):
        z = .1+1.0*math.sqrt(max(0, 1-(x/.94)**2))
        ball(.08, (x, yy, z+.03), ("flower_yellow", "flower_pink", "leaf_dark", "flower_white", "hedge")[i])
    small_tree(-.12, .7, 1.08, .8)
    solar(.42, .72, .92, .36, .3)
    # The bench, the saw and the beam that is cut in slices.
    soft_box((1.5, .4, .3), (0, -.56, .25), WHITE, .03)
    box((1.52, .1, .04), (0, -.56, .41), COMPOSITE)
    tube(-.46, -.56, .56, .15, .8, side=True)
    for i in range(3):
        tube(.3+.2*i, -.56, .56, .15, .09, side=True)
    hoop(0, -.78, .62, .43, .045, WHITE)
    with b.moving("saw", (0, -.78, .62), b.FRONT):
        disc_blade(0, -.78, .62, .38, "#F3F7F7", COMPOSITE, WHITE)
    hedge_box(.82, -.1, .1, .14, .5)


def saw_7():
    """A saw made of light: a floating ring with bright teeth, the beam glides through."""
    spun(((.96, 0), (.98, .05), (.9, .11), (.62, .15)), 0, 0, SHELL_D, 24)
    halo(0, 0, .135, .8, .035, GLOW)
    y, z, r = .06, 1.16, .74
    with b.moving("saw", (0, y, z), b.FRONT):
        hoop(0, y, z, r, .11, SHELL, 26, .8)
        hoop(0, y-.08, z, r, .04, SUN_GLOW, 26)
        for i in range(16):
            a = i*tau/16
            q = [(r+.07, -.09), (r+.26, .04), (r+.07, .09)]
            b.prism([(u*math.cos(a)-v*math.sin(a), z+u*math.sin(a)+v*math.cos(a)) for u, v in q], y, .07, GLOW)
    # Two arms on the ground hold the field in which it turns.
    for s in (-1, 1):
        pts = [(.5, .12), (.78, .3), (.88, .56)]
        for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
            beam((s*x0, y+.0, z0), (s*x1, y, z1), .16, SHELL)
        ball(.1, (s*.88, y, .62), GLOW)
    tube(0, y-.1, z-.06, .2, 1.56, COMPOSITE, GLOW)
    for yy in (-.6, .5):
        cyl(.225, .07, (0, y+yy, z-.06), SHELL, 6, (90, 0, 0))
    # Slices, cut and stacked.
    for i, (x, yy, zz) in enumerate(((.5, -.52, .3), (.66, -.36, .3), (.58, -.44, .52))):
        tube(x, yy, zz, .15, .3, COMPOSITE, GLOW)
    small_tree(-.66, .5, .1, .85)
    hedge_box(-.5, -.62, .1, .34, .16)


# ---- The workshop ---------------------------------------------------------------------------

HAMMERS = {2: ("#55626E", "#8A5228", "#A4552E"), 3: ("#4C6A88", "#A8683A", GOLD), 4: ("#46535F", "#8A4A2A", GOLD),
           5: (GOLD, "#A8683A", "#D6452F"), 6: ("#F08A3C", WHITE, CEDAR[0]), 7: ("#2A7C93", SUN_GLOW, GLOW)}


def hammer(age):
    """A great hammer, head up."""
    head, handle, band = HAMMERS[age]
    beam((0, 0, -.06), (0, 0, .86), .1, handle)
    box((.42, .2, .22), (0, 0, .82), head)
    for s in (-1, 1):
        box((.1, .26, .28), (s*.24, 0, .82), "#DDE9EC" if age < 7 else GLOW)
    box((.13, .13, .06), (0, 0, .95), handle)
    box((.13, .13, .07), (0, 0, .64), band)


def show_hammer(age, x, y, z, s=1., tip=24):
    """The workshop's sign, tipped a little and turned to the village camera."""
    put(lambda: swing(lambda: hammer(age), tip), x, y, z, 45, s)


def anvil(x, y, z=0., s=1., color=IRON, stump=True):
    if stump:
        cone(.2*s, .17*s, .26*s, (x, y, z+.13*s), "trunk", 9)
        z += .26*s
    box((.24*s, .18*s, .07*s), (x, y, z+.035*s), color)
    box((.13*s, .12*s, .1*s), (x, y, z+.12*s), color)
    box((.36*s, .19*s, .1*s), (x, y, z+.21*s), color)
    put(lambda: cone(.09*s, .02*s, .2*s, (0, 0, 0), color, 8, (0, -90, 0)), x-.27*s, y, z+.22*s)


def gear(x, y, z, r, t, color, hub=GOLD, teeth=10):
    """A gear wheel that faces the front."""
    pts = []
    for i in range(teeth):
        for f, q in ((-.3, .8), (-.2, 1), (.2, 1), (.3, .8)):
            a = tau*(i+f)/teeth
            pts.append((x+r*q*math.cos(a), z+r*q*math.sin(a)))
    b.prism(pts, y, t, color)
    cyl(r*.5, t+.03, (x, y, z), hub, 12, (90, 0, 0))
    cyl(r*.2, t+.06, (x, y, z), IRON, 8, (90, 0, 0))


def work_2():
    """An open smithy: a tall hat of shingles on four stout logs, the fire in the middle."""
    paving()
    x, y = .1, .22
    for sx in (-1, 1):
        for sy in (-1, 1):
            cyl(.1, 1.16, (x+sx*.6, y+sy*.56, .64), LOG, 8)
            cyl(.14, .14, (x+sx*.6, y+sy*.56, .13), b.stone, 8)
    for i in range(4):
        cyl(.09, 1.24, (x, y+.56, .2+.17*i), (LOG, "#A56E3A")[i % 2], 7, (0, 90, 0))
    for s in (-1, 1):
        cyl(.085, 1.56, (x, y+s*.56, 1.24), LOG, 7, (0, 90, 0))
        cyl(.085, 1.46, (x+s*.6, y, 1.28), LOG, 7, (90, 0, 0))
        beam((x+s*.6, y-.56, .92), (x+s*.3, y-.56, 1.22), .07, b.light)
    hip(x, y, 1.28, 1.66, 1.56, .8, [SHINGLE[2], SHINGLE[1], SHINGLE[3], SHINGLE[0]], 4, (.4, .4), .24)
    for sx in (-1, 1):
        for sy in (-1, 1):
            beam((x+sx*.84, y+sy*.79, 1.31), (x+sx*.2, y+sy*.2, 2.12), .07, SHINGLE[0])
            cyl(.03, .2, (x+sx*.14, y+sy*.14, 2.16), b.dark, 6)
    hip(x, y, 2.24, .5, .5, .2, [SHINGLE[1], SHINGLE[2]], 2, (.06, .06))
    # The forge, the anvil and the hammer.
    box((.62, .5, .42), (x, y-.1, .3), "#B9B3A4")
    box((.68, .56, .07), (x, y-.1, .53), b.slate)
    cone(.21, .03, .4, (x, y-.14, .74), HOT, 7)
    cone(.12, .01, .3, (x+.02, y-.22, .7), HOT_L, 6)
    anvil(.12, -.72, .06, 1.15)
    show_hammer(2, -.66, -.52, .08, 1.0, 14)
    put(lambda: cart_wheel(0, 0, 0, .3, .07), .92, .1, .36)
    b.barrel(.76, -.64, .13, .06)


def work_3():
    """The stone smithy: one great tapered chimney over the fire, slate wings to left and right."""
    paving(b.slate, h=.1)
    y = .4
    for s in (-1, 1):
        b.wall("stone", (.6, .86, .62), (s*.6, y, .41), "stone")
        # Each wing leans on the chimney.
        for k in range(4):
            f = (k+.5)/4
            box((.23, 1.02, .06), (s*(.3+.68*f), y, 1.12-.4*f), SLATE[1+k % 3], (0, s*28, 0))
    b.window(.905, y, .42, .26, .28, side=True, shutters="#425779", style="stone")
    b.window(-.64, y-.44, .42, .24, .26, shutters="#425779", style="stone")
    n = 8
    for k in range(n):
        f = k/n
        w, d = 1.0-.62*f**.8, .94-.54*f**.8
        box((w, d, .27), (0, y-.02, .22+.262*k), ("#C6C1AE", "#AFA99B", "#D7CDB5")[k % 3])
    box((.52, .52, .08), (0, y-.02, 2.2), b.pale)
    box((.26, .26, .03), (0, y-.02, 2.25), "soil_dark")
    b.arch(0, y-.52, .1, .74, .76, b.pale, .16)
    b.arch(0, y-.58, .1, .56, .64, "#3A2A2E", .08)
    cone(.2, .03, .36, (0, y-.62, .32), HOT, 7)
    cone(.11, .01, .26, (.02, y-.67, .28), HOT_L, 6)
    show_hammer(3, -.66, -.56, .1, 1.0, 14)
    anvil(.3, -.74, .08, 1.15)
    # A mill stone and a half-made wheel.
    put(lambda: cart_wheel(0, 0, 0, .27, .07), .78, -.34, .37, -60)
    b.barrel(-.3, -.78, .11, .1)


def work_4():
    """The steam hammer: iron legs, a tall cylinder, a glowing block on the anvil."""
    paving(b.slate, h=.1)
    # A brick hall with a round gable and an iron roof.
    y0, y1, x = .3, .92, -.1
    b.wall("brick", (1.5, y1-y0, .86), (x, (y0+y1)/2, .53), "brick")
    b.prism([(x+.75*math.cos(math.pi*i/10), .96+.5*math.sin(math.pi*i/10)) for i in range(11)], (y0+y1)/2, y1-y0, "#B34B36")
    for i in range(10):
        a, q = math.pi*i/10, math.pi*(i+1)/10
        beam((x+.78*math.cos(a), y0-.01, .96+.53*math.sin(a)), (x+.78*math.cos(q), y0-.01, .96+.53*math.sin(q)), .1, b.pale)
        mid = (a+q)/2
        b.prism([(x+.74*math.cos(a), .96+.49*math.sin(a)), (x+.82*math.cos(a), .96+.57*math.sin(a)), (x+.82*math.cos(q), .96+.57*math.sin(q)), (x+.74*math.cos(q), .96+.49*math.sin(q))], (y0+y1)/2+.03, y1-y0, CLAY[1+i % 3])
    box((1.58, .7, .07), (x, (y0+y1)/2, .96), b.pale)
    b.window(x+.755, .62, .56, .26, .36, side=True, style="brick")
    b.chimney(-.62, .74, 1.2, 1.9)
    # Iron legs carry the cylinder.
    hx, hy = -.1, -.28
    for s in (-1, 1):
        for t in (-1, 1):
            beam((hx+s*.52, hy+t*.2, .1), (hx+s*.2, hy+t*.1, 1.36), .12, IRON)
        box((.3, .56, .1), (hx+s*.52, hy, .15), GOLD)
    box((.66, .42, .14), (hx, hy, 1.4), IRON)
    cyl(.22, .56, (hx, hy, 1.74), "#3F6E8C", 14)
    for z in (1.5, 1.74, 1.98):
        cyl(.24, .06, (hx, hy, z), GOLD, 14)
    cone(.23, .1, .12, (hx, hy, 2.06), GOLD, 14)
    beam((hx+.2, hy, 1.86), (hx+.62, hy, 1.86), .07, GOLD)
    beam((hx+.62, hy, 1.89), (hx+.62, hy+.6, 1.3), .07, GOLD)
    with b.moving("hammer", (hx, hy, .98), b.UP):
        cyl(.07, .5, (hx, hy, 1.16), STEEL_L, 10)
        box((.42, .32, .3), (hx, hy, .86), STEEL)
        box((.46, .36, .08), (hx, hy, .74), STEEL_L)
    box((.56, .46, .3), (hx, hy, .25), IRON)
    box((.36, .28, .16), (hx, hy, .48), HOT_L)
    box((.4, .32, .1), (hx, hy, .46), HOT)
    gear(.62, -.62, .42, .33, .1, "#C8472F")
    gear(.9, -.44, .3, .2, .1, STEEL, GOLD, 8)
    show_hammer(4, -.72, -.56, .1, .95, 16)


def work_5():
    """A round electric workshop: white walls, wide lit doors, a copper dome under a golden hammer."""
    paving(b.pale, h=.1)
    x, y, r = -.02, .16, .78
    cyl(r+.05, .14, (x, y, .16), "#E9D6AE", 20)
    cyl(r, .84, (x, y, .56), WHITE, 20)
    cyl(r+.07, .09, (x, y, 1.0), "#E9D6AE", 20)
    n = 6
    for k in range(n):
        a, q = math.pi/2*k/n, math.pi/2*(k+1)/n
        cone((r+.04)*math.cos(a)+.012, max((r+.04)*math.cos(q), .2), .66*(math.sin(q)-math.sin(a))+.02, (x, y, 1.04+.66*(math.sin(a)+math.sin(q))/2), COPPER[1+k % 2], 20)
    for i in range(10):
        a = i*tau/10+.16
        pts = [((r+.06)*math.cos(math.pi/2*k/5), 1.05+.69*math.sin(math.pi/2*k/5)) for k in range(5)]
        for (r0, z0), (r1, z1) in zip(pts, pts[1:]):
            if -2.6 < (a+math.pi) % tau-math.pi < 1.2:
                beam((x+r0*math.cos(a), y+r0*math.sin(a), z0), (x+r1*math.cos(a), y+r1*math.sin(a), z1), .04, GOLD)
    cyl(.25, .16, (x, y, 1.76), WHITE, 14)
    cyl(.29, .06, (x, y, 1.85), GOLD, 14)
    show_hammer(5, x-.12, y-.12, 1.84, .92, -38)
    # Wide doors, front and side, with light behind them.
    for turn, w in ((0, .78), (90, .62)):
        def door():
            b.arch(0, -r-.0, .0, w, .72, "#E9D6AE", .2)
            b.arch(0, -r-.09, .0, w-.12, .64, "#FFDE86", .05)
            for i in range(1, 4):
                box((.025, .03, .6), (-w/2+w*i/4, -r-.12, .32), IRON)
            box((w-.12, .03, .03), (0, -r-.12, .36), IRON)
        put(door, x, y, .1, turn)
    bulbs([(x+(r+.1)*math.cos(a), y+(r+.1)*math.sin(a), 1.0) for a in [-2.7+.36*i for i in range(9)]], .05)
    gear(-.74, -.66, .4, .3, .1, COPPER[2])
    gear(-.42, -.8, .28, .19, .1, "#D6452F", GOLD, 8)
    anvil(.6, -.68, .1, 1.1, STEEL_D)


def work_6():
    """The maker's yard: a printer in a white frame builds a little house beside a cedar studio."""
    soft_box((1.92, 1.92, .1), (0, 0, .05), "#D8D3C6", .03)
    # The studio behind, with a garden and the hammer on its roof.
    soft_box((1.72, .64, .74), (-.0, .56, .47), CEDAR[0], .025)
    for i in range(11):
        box((.022, .012, .7), (-.8+.16*i, .235, .47), CEDAR[1])
    pane(.862, .56, .48, .46, .5, side=True, lines=2)
    soft_box((1.84, .76, .08), (0, .56, .88), WHITE, .02)
    hedge_box(.3, .3, .92, 1.0, .15)
    solar(.1, .68, .92, .5, .36)
    solar(.62, .68, .92, .5, .36)
    show_hammer(6, -.44, .5, .92, 1.05, 28)
    # The printer.
    x, y, w, h = -.12, -.36, .62, 1.3
    for sx in (-1, 1):
        for sy in (-1, 1):
            box((.09, .09, h), (x+sx*w, y+sy*.44, .1+h/2), WHITE)
        box((.09, .97, .09), (x+sx*w, y, .1+h), WHITE)
    for sy in (-1, 1):
        box((2*w, .09, .09), (x, y+sy*.44, .1+h), WHITE)
    with b.moving("printer", (x, y, 1.2), b.ACROSS):
        box((2*w, .1, .1), (x, y, 1.24), IRON)
        box((.26, .26, .24), (x+.1, y, 1.2), ROBOT)
        cone(.03, .09, .16, (x+.1, y, 1.02), IRON, 8)
        ball(.05, (x+.1, y, .93), GLOW)
    box((1.0, .74, .06), (x, y, .13), COMPOSITE_D)
    for k in range(4):
        box((.62-.0*k, .5, .1), (x, y, .21+.1*k), (COMPOSITE, "#8FE0CC")[k % 2])
    for k in range(2):
        box((.46-.18*k, .52, .1), (x, y, .61+.1*k), (COMPOSITE, "#8FE0CC")[k % 2])
    b.arch(x, y-.26, .16, .2, .28, WHITE, .03)
    # A robot trolley waits with new parts.
    soft_box((.36, .44, .16), (.72, -.5, .22), ROBOT, .03)
    for yy in (-.64, -.36):
        cyl(.09, .42, (.72, yy, .19), IRON, 10, (0, 90, 0))
    gear(.72, -.6, .5, .2, .1, WHITE, COMPOSITE, 8)
    small_tree(-.76, -.86, .1, .65)


def work_7():
    """A white egg with two quiet arms; the hammer floats above it in a ring of light."""
    spun(((.96, 0), (.98, .05), (.9, .11), (.62, .15)), 0, 0, SHELL_D, 24)
    halo(0, 0, .135, .8, .035, GLOW)
    x, y = -.1, .22
    spun(((.3, .13), (.46, .22), (.6, .5), (.62, .78), (.54, 1.08), (.36, 1.34), (.14, 1.46)), x, y, SHELL, 22)
    halo(x, y, .5, .64, .045, SUN_GLOW)
    # The mouth of the workshop glows.
    for turn, w in ((0, .62), (90, .5)):
        def door():
            b.arch(0, -.56, 0, w, .72, SHELL_D, .2)
            b.arch(0, -.66, 0, w-.12, .62, GLASS, .03)
            b.arch(0, -.68, 0, w-.3, .4, GLOW, .03)
        put(door, x, y, .16, turn)
    halo(x, y, 1.42, .36, .04, GLOW, n=20)
    with b.moving("hammer", (x, y, 1.9), b.UP):
        show_hammer(7, x-.14, y-.14, 1.56, 1.0, -38)
    # Arms put a gear of light together.
    for s, q in ((-1, 1), (1, 1)):
        a, e, w = (.42+s*.34, -.5+s*.24, .16), (.42+s*.4, -.5+s*.3, .66), (.42+s*.16, -.5+s*.12, .84)
        cyl(.12, .1, (a[0], a[1], .17), SHELL_D, 12)
        beam(a, e, .09, SHELL)
        ball(.08, e, ROBOT)
        beam(e, w, .075, SHELL)
        ball(.055, w, GLOW)
    put(lambda: gear(0, 0, 0, .3, .1, COMPOSITE, GLOW), .42, -.5, .52, 45)
    small_tree(-.78, -.3, .1, .75)
    hedge_box(-.42, -.76, .1, .34, .15)


# ---- The quarry ---------------------------------------------------------------------------

LIME = ("#E8DFC6", "#D2C7AC", "#F4EDDA", "#C2B698")
CLAYS = ("#D98452", "#C26E40", "#EBA070", "#AD5E36")
CLAYS_5 = ("#EDB877", "#DDA05C", "#F7D09A", "#C4854A")
QUARTZ = ("#F4E8C8", "#E6D3A2", "#FFF7E2", "#D9C288")
MOON = ("#C9D6E2", "#AEBFD0", "#E6EEF5", "#93A8BC")


def quarry_face(colors, green=False, high=1.):
    """The cut hill: tall at the back corner, three steps down to the working floor."""
    layers = ((1.94, .34, 1.32, 0., .8), (1.94, .3, .88, 0., .5), (1.4, .28, .46, -.27, .22))
    for k, (w, d, h, x, y) in enumerate(layers):
        h *= high
        m = 4 if k < 2 else 3
        for i in range(m):
            dh = .07*((i*2+k) % 3-1)-(.1 if i == m-1 else 0)
            block(x-w/2+w/m*(i+.5), y, .04, w/m-1.7*b.JOINT[0], d, h+dh, colors[(i+k) % 3])
        for q in (.35, .7):
            box((w-.04, .014, .035), (x, y-d/2-.004, .04+h*q), colors[3])
    # The left arm of the hill.
    for i, (y, h) in enumerate(((.0, .98), (-.34, .7), (-.66, .4))):
        block(-.8, y, .04, .34, .32, h*high, colors[i % 3])
    for i, (y, h) in enumerate(((-.05, .5), (-.37, .3))):
        block(-.5, y, .04, .26, .3, h*high, colors[(i+1) % 3])
    if green:
        for i, (x, y, z) in enumerate(((-.74, .8, 1.36), (.24, .8, 1.36), (.72, .8, 1.26), (-.8, .0, 1.04), (-.24, .5, .94), (.72, .5, .82), (-.8, -.34, .74))):
            for dx, r in ((-.1, .1), (.06, .12), (.17, .08)):
                ball(r, (x+dx, y+.03*(i % 2), z+r*.4), ("leaf", "leaf_light", "hedge")[(i+int(r*50)) % 3])
            if i % 2:
                ball(.045, (x, y-.09, z+.12), ("flower_pink", "flower_yellow")[i//2 % 2])


def rope_load(x, y, z0, z1, w=.4, d=.34, h=.26, color="#F4EDDA"):
    beam((x, y, z0), (x, y, z1+h+.2), .03, "#F4D98B")
    for s in (-1, 1):
        beam((x, y, z1+h+.22), (x+s*w*.42, y, z1+h), .028, "#F4D98B")
        box((.03, d+.03, h+.02), (x+s*w*.3, y, z1+h/2), b.dark)
    block(x, y, z1, w, d, h, color)


def quarry_3():
    """White benches of limestone and a great timber derrick."""
    paving("#B8AD93", h=.06)
    quarry_face(LIME)
    x, y = .5, .12
    box((.5, .5, .12), (x, y, .1), b.dark, (0, 0, 45))
    for a in (45, 135, 225, 315):
        q = math.radians(a)
        beam((x+.3*math.cos(q), y+.3*math.sin(q), .1), (x, y, .8), .07, b.wood)
    cyl(.085, 2.1, (x, y, 1.1), b.wood, 8)
    for z in (.8, 1.4, 2.1):
        cyl(.11, .07, (x, y, z), IRON, 8)
    with b.moving("crane", (x, y, 1.0), b.UP):
        tip = (x-.62, y-.62, 2.0)
        beam((x-.06, y-.06, 1.0), tip, .11, b.light)
        beam((x, y, 2.12), tip, .035, "#F4D98B")
        cyl(.1, .14, tip, IRON, 10, (0, 90, 45))
        rope_load(tip[0], tip[1], 1.95, .98)
    # Blocks on a sledge, a hut of slate at the foot.
    for i, (u, v, w) in enumerate(((.62, -.7, 0), (.26, -.74, 0), (.46, -.72, .27))):
        block(u, v, .1+w, .34, .36, .26, LIME[(i+2) % 3])
    for s in (-1, 1):
        beam((.0, -.72+s*.15, .08), (.86, -.72+s*.15, .08), .07, b.dark)
    beam((.84, -.42, .06), (.84, .56, 1.0), .05, b.light)
    beam((.98, -.42, .06), (.98, .56, 1.0), .05, b.light)
    for i in range(6):
        box((.16, .035, .035), (.91, -.3+.15*i, .18+.144*i), b.light)


def quarry_4():
    """Red clay benches and a steam shovel."""
    paving("#A8704C", h=.06)
    quarry_face(CLAYS)
    for s in (-1, 1):
        box((.06, 1.0, .06), (.36+s*.22+.05, -.42, .12), STEEL)
    for i in range(6):
        box((.66, .09, .05), (.41, -.86+.18*i, .08), b.dark)
    # The engine: a truck, a house, a boiler with its chimney.
    x, y = .42, -.3
    box((.56, .66, .12), (x, y, .3), IRON)
    for s in (-1, 1):
        for t in (-.2, .2):
            cyl(.11, .07, (x+s*.24, y+t, .22), IRON, 10, (0, 90, 0))
            cyl(.05, .09, (x+s*.24, y+t, .22), GOLD, 8, (0, 90, 0))
    with b.moving("shovel", (x, y, .36), b.UP):
        box((.54, .5, .5), (x, y+.06, .62), "#C8472F")
        box((.62, .58, .07), (x, y+.06, .9), COPPER[1])
        box((.02, .24, .24), (x+.275, y+.02, .66), "#FFC35B")
        box((.26, .02, .24), (x+.06, y-.195, .66), "#FFDE86")
        cyl(.19, .36, (x, y+.42, .62), "#3F6E8C", 12, (90, 0, 0))
        cyl(.2, .05, (x, y+.5, .62), GOLD, 12, (90, 0, 0))
        cyl(.07, .5, (x, y+.42, 1.02), IRON, 9)
        cone(.07, .14, .13, (x, y+.42, 1.3), GOLD, 9)
        # Boom, arm and bucket swing over the left bench.
        p, q = (x-.18, y-.18, .55), (x-.72, y-.5, 1.62)
        beam(p, q, .12, IRON)
        beam((x-.1, y-.04, .93), q, .03, b.dark)
        cyl(.1, .16, q, GOLD, 10, (0, 90, 30))
        m = (x-.5, y-.36, 1.18)
        beam((m[0]+.2, m[1]+.1, 1.36), (m[0]-.42, m[1]-.2, .84), .09, STEEL)
        beam(q, (m[0]-.42, m[1]-.2, 1.02), .025, b.dark)
        put(lambda: (box((.34, .32, .3), (0, 0, 0), STEEL_D), box((.28, .26, .08), (0, 0, .15), CLAYS[0]),
                     [cone(.04, .0, .14, (-.12+.08*i, -.17, -.12), STEEL_L, 5, (50, 0, 0)) for i in range(4)]), m[0]-.44, m[1]-.2, .8, -60)
    rock(.8, .16, .06, .34, .3, .24, 3, CLAYS)
    rock(.86, -.76, .06, .3, .3, .22, 6, CLAYS)


def quarry_5():
    """Red clay benches and an electric wheel of buckets."""
    paving("#C9945E", h=.06)
    quarry_face(CLAYS_5, high=.6)
    x, y = .46, -.1
    # Tracks and a white cab.
    for s in (-1, 1):
        c.bevel(box((.18, .86, .24), (x+s*.27, y, .18), IRON), .05)
        for i in range(3):
            cyl(.075, .2, (x+s*.27, y-.26+.26*i, .18), COPPER[2], 9, (0, 90, 0))
    box((.5, .6, .1), (x, y, .36), YELLOW_D)
    box((.44, .42, .44), (x+.02, y+.12, .62), WHITE)
    box((.52, .5, .07), (x+.02, y+.12, .87), COPPER[1])
    box((.02, .26, .2), (x+.245, y+.12, .66), "#FFC35B")
    box((.26, .02, .2), (x+.02, y-.095, .66), "#FFDE86")
    # The boom with its wheel; a mast carries it.
    bx, by, bz = x-.5, y-.38, 1.24
    beam((x, y+.1, .92), (x, y+.1, 2.2), .11, YELLOW)
    for s in (-1, 1):
        beam((x+s*.1, y+.06, .8), (bx+s*.1+.05, by+.05, bz), .07, YELLOW)
    beam((x, y+.1, 2.16), (bx, by, bz+.05), .035, IRON)
    beam((x, y+.1, 2.16), (x+.3, y+.5, 1.1), .035, IRON)
    beam((x, y+.1, .86), (x+.32, y+.52, 1.1), .1, YELLOW)
    box((.3, .24, .24), (x+.33, y+.54, 1.02), "#C9683F")
    ball(.08, (x, y+.1, 2.28), "#FFDC76")

    def wheel():
        gear(0, 0, 0, .4, .1, YELLOW, WHITE, 8)
        for i in range(8):
            a = i*tau/8
            put(lambda: box((.17, .24, .13), (0, 0, 0), STEEL_D), .43*math.cos(a), 0, .43*math.sin(a))
            box((.11, .2, .08), (.45*math.cos(a), 0, .45*math.sin(a)+.05), CLAYS_5[2])
    with b.moving("bucketwheel", (bx, by, bz), (.7071, -.7071, 0)):
        put(wheel, bx, by, bz, 45, 1.25)
    # The belt carries the clay to a heap.
    beam((.86, .1, .5), (.86, -.62, .3), .16, IRON)
    beam((.86, .1, .56), (.86, -.62, .36), .11, CLAYS_5[0])
    cone(.26, .06, .26, (.8, -.78, .18), CLAYS_5[2], 9)


def quarry_6():
    """A quarry that turns green again: white quartz sand, planted steps and a great electric truck."""
    paving("#E6D8B4", h=.06)
    quarry_face(QUARTZ, True)
    small_tree(-.62, .8, 1.34, .9)
    small_tree(.5, .8, 1.34, .7)
    solar(.0, .8, 1.36, .44, .3)
    x, y = .36, -.42

    def truck():
        soft_box((1.16, .5, .16), (0, 0, .34), IRON, .03)
        for u in (-.36, .36):
            for s in (-1, 1):
                cyl(.24, .17, (u, s*.29, .25), "#38424C", 14, (90, 0, 0))
                cyl(.14, .19, (u, s*.29, .25), WHITE, 12, (90, 0, 0))
                cyl(.05, .21, (u, s*.29, .25), COMPOSITE, 8, (90, 0, 0))
        # The cab in front, the tub full of white sand behind.
        soft_box((.34, .56, .44), (.44, 0, .6), ROBOT, .04)
        box((.02, .44, .22), (.612, 0, .68), GLASS)
        for s in (-1, 1):
            box((.22, .02, .2), (.46, s*.282, .68), GLASS)
        b.prism([(-.66, .52), (.14, .46), (.26, .94), (-.74, .94)], 0, .66, WHITE)
        b.prism([(-.73, .9), (.25, .9), (.25, .96), (-.73, .96)], 0, .7, COMPOSITE)
        for u, v, r in ((-.42, 0, .27), (-.12, .08, .24), (.04, -.08, .18)):
            ball(r, (u, v, .94), QUARTZ[2 if u < -.2 else 0], scale=(1, 1, .62))
    put(truck, x, y, .05, -38, .92)


def quarry_7():
    """A floating rock: a ray of light cuts blocks from it and lets them down."""
    spun(((.96, 0), (.98, .05), (.9, .11), (.62, .15)), 0, 0, SHELL_D, 24)
    halo(0, 0, .135, .8, .035, GLOW)
    x, y = -.08, .1
    # The rock, wide and cut in steps above, a ragged point below.
    prof = ((.1, .84), (.3, 1.02), (.56, 1.22), (.82, 1.44), (.86, 1.56), (.78, 1.6))
    n = 10
    v, f = [], []
    for k, (r, z) in enumerate(prof):
        for i in range(n):
            a = i*tau/n+.2*k
            q = r*(1+.1*math.sin(3*a+k)+.05*math.sin(5*a))
            v.append((x+q*math.cos(a), y+q*math.sin(a), z+.05*math.sin(i*2.3+k)*(k < 5)))
    for k in range(len(prof)-1):
        for i in range(n):
            j = (i+1) % n
            f.append((k*n+i, k*n+j, (k+1)*n+j, (k+1)*n+i))
    f += [tuple(reversed(range(n))), tuple(range(5*n, 6*n))]
    o = c.mesh(v, f, MOON[0])
    for col in MOON[1:]:
        o.data.materials.append(c.mat(col))
    for p in o.data.polygons:
        p.material_index = 2 if p.index == len(f)-1 else (p.index*3+p.index//n) % 2+(2 if p.index//n == 3 and p.index % 3 == 0 else 0)
    for i, (dx, dy, w, h) in enumerate(((-.32, .3, .42, .46), (.1, .36, .42, .34), (-.36, -.12, .38, .3), (.46, .22, .3, .2), (.04, -.02, .3, .14))):
        block(x+dx, y+dy, 1.56, w, w*.94, h, MOON[i % 3])
    for dx, dy, z, r in ((-.32, .3, 2.02, .13), (-.18, .36, 2.0, .1), (.1, .36, 1.9, .12), (.62, -.04, 1.6, .1), (-.6, -.34, 1.6, .1)):
        ball(r, (x+dx, y+dy, z+r*.3), ("leaf", "leaf_light")[int(r*100) % 2])
    small_tree(x+.14, y+.36, 1.88, .7)
    halo(x, y, 1.3, .98, .045, SUN_GLOW, n=28)
    # A cutter of light and the block it frees.
    with b.moving("drone", (.42, -.4, 2.08), b.UP):
        spun(((.05, 1.98), (.16, 2.04), (.18, 2.12), (.08, 2.2)), .42, -.4, SHELL, 14)
        halo(.42, -.4, 2.1, .24, .035, COMPOSITE, n=16)
        ball(.05, (.42, -.4, 1.98), GLOW)
    beam((.42, -.4, 1.96), (.42, -.4, .84), .05, GLOW)
    block(.42, -.4, .52, .38, .36, .3, MOON[2])
    halo(.42, -.4, .5, .34, .035, GLOW, n=18)
    for i, (u, w, z) in enumerate(((-.36, -.62, .14), (-.02, -.68, .14), (-.2, -.64, .44))):
        block(u, w, z, .32, .3, .28, MOON[(i+1) % 3])


# ---- The mine -----------------------------------------------------------------------------

GEMS = (("#37D4CA", "#22A9A6", "#8FF1E8", "#D8FFFB"), ("#B286F5", "#8C5FD6", "#D5B8FF", "#F1E6FF"), ("#FF8FB4", "#E0638F", "#FFC0D4", "#FFE8F0"), ("#FFCB52", "#E5A42E", "#FFE08C", "#FFF3C8"))


def gem(x, y, z, r, h, kind, lean=(0, 0)):
    crystal(x, y, z, r, h, lean, GEMS[kind])


def mine_hill(slabs, moss=True):
    from build_nature import ledge, clump
    for i, slab in enumerate(slabs):
        ledge(*slab, i*.683)
    if moss:
        for x, y, w, d, h in slabs[:3]:
            clump(x-.04, y, h+.0, .2, .1, ("#39613B", "#A8BA47"), .61, 6)


def portal(x, y, w=.62, h=.68, frame=b.wood, dark_in="#261F2B"):
    """The way into the hill."""
    b.arch(x, y, .04, w, h, dark_in, .2)
    for s in (-1, 1):
        box((.13, .2, h*.92), (x+s*w*.54, y-.1, .04+h*.46), frame)
    box((w*1.42, .22, .14), (x, y-.1, .04+h*.96), frame)


def tub(x, y, z=.0, body=IRON, rim=STEEL, s=1., kinds=(0, 1, 2)):
    """A mine tub on wheels, heaped with gems, on its rails."""
    def build():
        for u in (-.16, .16):
            box((.04, .74, .05), (u, .0, .06), STEEL)
        for i in range(4):
            box((.48, .07, .04), (0, -.27+.18*i, .03), b.dark)
        for u in (-.17, .17):
            for v in (-.14, .14):
                cyl(.085, .06, (u, v, .16), rim, 9, (0, 90, 0))
        cone(.24, .34, .26, (0, 0, .34), body, 4, (0, 0, 45))
        box((.5, .5, .06), (0, 0, .48), rim)
        for i, (u, v, h) in enumerate(((-.1, -.08, .3), (.12, -.1, .26), (.02, .1, .4), (-.14, .13, .24), (.15, .1, .24))):
            gem(u, v, .46, .095, h, kinds[i % len(kinds)], (.3*u, .3*v))
    put(build, x, y, z, 0, s)


def spoked(x, y, z, r, color, hub=GOLD, t=.05):
    """A winding wheel that faces the +X side."""
    put(lambda: hoop(0, 0, 0, r, t, color, 18), x, y, z, 90)
    for q in (0, 45, 90, 135):
        box((.035, 2*r, .04), (x, y, z), color, (q, 0, 0))
    cyl(r*.22, .14, (x, y, z), hub, 8, (0, 90, 0))


def mine_4():
    """The steam mine: an iron winding tower over the shaft, an engine house with a chimney."""
    paving(b.slate, h=.06)
    mine_hill(((-.5, .56, .5, .42, 1.0), (.02, .7, .5, .3, .78), (-.78, .1, .24, .4, .62)))
    portal(-.42, .1, .56, .6)
    tub(-.42, -.52, .04, s=1.15)
    # The tower: four iron legs, two long stays, the wheel at the top.
    x, y, h = .28, .16, 2.05
    for s in (-1, 1):
        beam((x+s*.2, y+.26, .06), (x+s*.12, y+.1, h), .09, "#C8472F")
        beam((x+s*.2, y-.24, .06), (x+s*.12, y-.08, h), .09, "#C8472F")
        beam((x+s*.24, y-.92, .06), (x+s*.12, y-.1, h-.06), .09, "#C8472F")
        for z in (.7, 1.3):
            beam((x+s*.17, y-.22+.08*z, z), (x+s*.17, y+.24-.08*z, z), .06, IRON)
    for z, w in ((.7, .42), (1.3, .36), (h, .4)):
        box((w, .07, .07), (x, y-.2+.08*z, z), IRON)
    box((.44, .5, .07), (x, y, h+.02), IRON)
    with b.moving("winder", (x, y, h+.3), b.ACROSS):
        spoked(x, y, h+.3, .33, "#3F6E8C", GOLD, .055)
    for s in (-1, 1):
        beam((x+s*.12, y-.12, h), (x+s*.1, y, h+.32), .06, "#C8472F")
        beam((x+s*.12, y+.12, h), (x+s*.1, y, h+.32), .06, "#C8472F")
    beam((x, y+.0, h), (x, y, .3), .025, b.dark)
    beam((x, y+.3, h+.34), (.68, .5, .74), .025, b.dark)
    box((.5, .5, .16), (x, y, .12), "brick")
    box((.34, .34, .02), (x, y, .21), "#261F2B")
    # The engine house.
    b.wall("brick", (.46, .56, .7), (.72, .62, .41), "brick")
    hip(.72, .62, .78, .58, .68, .22, [CLAY[2], CLAY[1], CLAY[3]], 2, (.2, .3))
    b.window(.955, .62, .46, .22, .28, side=True, style="brick")
    for i in range(4):
        cone(.115-.008*i, .107-.008*i, .3, (.78, .84, .85+.3*i), BRICKS[i % 2], 9)
    cone(.09, .13, .1, (.78, .84, 2.06), b.pale, 9)
    gas_lamp(.88, -.7, .8, .05)


def mine_5():
    """The electric mine: a tall white tower with the wheels in its glass head, lamps and a little train."""
    paving(b.pale, h=.08)
    mine_hill(((-.62, .62, .38, .36, .86), (-.8, .2, .22, .34, .56), (.74, .74, .3, .28, .6)))
    x, y = .04, .4
    # The tower grows wider at the foot.
    for k, (w, z0, z1) in enumerate(((.92, .08, .5), (.7, .5, 1.6))):
        box((w, w*.96, z1-z0), (x, y, (z0+z1)/2), WHITE)
        box((w+.08, w*.96+.08, .07), (x, y, z1), "#E9D6AE" if k == 0 else GOLD)
    for s in (-1, 1):
        box((.09, .06, 1.1), (x+s*.27, y-.35, 1.05), "#E9D6AE")
        box((.06, .09, 1.1), (x+.36, y+s*.26, 1.05), "#E9D6AE")
    b.window(x, y-.34, 1.1, .24, .6, style="brick")
    b.window(x+.36, y, 1.1, .24, .6, side=True, style="brick")
    # The head: a copper collar, and two great wheels free against the sky.
    box((.96, .9, .1), (x, y, 1.66), "#E9D6AE")
    hip(x, y, 1.71, 1.02, .96, .26, [COPPER[2], COPPER[1]], 2, (.6, .5))
    for s in (-1, 1):
        for t in (-1, 1):
            beam((x+s*.3, y+t*.26, 1.86), (x+s*.3, y, 2.36), .075, WHITE)
    with b.moving("winder", (x, y, 2.36), b.ACROSS):
        for s in (-1, 1):
            spoked(x+s*.15, y, 2.36, .4, "#D6452F", GOLD, .055)
        cyl(.055, .74, (x, y, 2.36), GOLD, 8, (0, 90, 0))
    for s in (-1, 1):
        beam((x+s*.15, y+.38, 2.36), (x+s*.15, y+.3, 1.9), .025, IRON)
    bulbs([(x-.42+.21*i, y-.5, 1.7) for i in range(5)]+[(x+.5, y-.36+.24*i, 1.7) for i in range(4)], .05)
    # A lit way in, a small electric train with a tub.
    b.arch(x-.02, y-.45, .08, .56, .56, "#E9D6AE", .1)
    b.arch(x-.02, y-.5, .08, .42, .47, "#FFDE86", .05)
    tub(.02, -.62, .08, "#2F9084", GOLD, 1.12)
    box((.38, .44, .26), (.66, -.44, .3), YELLOW)
    box((.3, .2, .24), (.66, -.32, .54), YELLOW)
    box((.4, .3, .05), (.66, -.32, .68), COPPER[1])
    box((.02, .13, .13), (.815, -.32, .56), "#FFC35B")
    box((.2, .02, .13), (.66, -.425, .56), "#FFDE86")
    ball(.055, (.66, -.67, .34), "#FFDC76")
    for u in (.5, .82):
        for v in (-.58, -.3):
            cyl(.09, .06, (u, v, .17), IRON, 9, (0, 90, 0))
    for u in (.52, .8):
        box((.04, .84, .05), (u, -.5, .1), STEEL)
    b.shrub(-.84, -.74, .14)
    gem(-.62, -.32, .1, .13, .44, 1, (-.15, 0))
    gem(-.44, -.42, .1, .09, .28, 0, (.2, -.1))


def mine_6():
    """The clean mine: a glass lift under a great dish of sun panels, the hill planted again."""
    soft_box((1.92, 1.92, .08), (0, 0, .04), "#D8D3C6", .03)
    mine_hill(((-.52, .52, .5, .46, 1.1), (.04, .74, .44, .26, .8), (-.8, -.0, .22, .36, .6)))
    for i, (x, y, z) in enumerate(((-.4, .3, .96), (-.7, .4, 1.0), (.1, .62, .78), (-.8, -.1, .6))):
        ball(.13, (x, y, z), ("leaf", "leaf_light", "hedge")[i % 3])
    small_tree(-.56, .56, 1.08, .8)
    # The lift: a glass shaft, a cab full of gems.
    x, y = .34, .1
    cyl(.4, .14, (x, y, .14), WHITE, 18)
    for i in range(6):
        a = i*tau/6+.26
        beam((x+.29*math.cos(a), y+.29*math.sin(a), .2), (x+.29*math.cos(a), y+.29*math.sin(a), 1.74), .05, WHITE)
    cyl(.22, 1.5, (x, y, .95), GLASS_L, 12)
    for z in (.62, 1.18, 1.74):
        cyl(.33, .06, (x, y, z), COMPOSITE, 18)
    with b.moving("lift", (x, y, .9), b.UP):
        cyl(.265, .07, (x, y, .72), IRON, 14)
        cyl(.265, .07, (x, y, 1.08), ROBOT, 14)
        for i, a in enumerate((-2.4, -1.5, -.7, .1, .9)):
            gem(x+.19*math.cos(a), y+.19*math.sin(a), .75, .085, .29, i % 3)
    # The sun dish turns with the day.
    with b.moving("dish", (x, y, 1.9), b.UP):
        cyl(.08, .2, (x, y, 1.86), IRON, 10)

        def dish():
            for r0, r1, col in ((.0, .24, "#2C5688"), (.25, .46, "#20426B"), (.47, .7, "#2C5688")):
                for i in range(10):
                    a0, a1 = tau*(i+.04)/10, tau*(i+.96)/10
                    h = lambda r: .17+.22*r*r
                    q = [(r0*math.cos(a0), r0*math.sin(a0), h(r0)), (r1*math.cos(a0), r1*math.sin(a0), h(r1)), (r1*math.cos(a1), r1*math.sin(a1), h(r1)), (r0*math.cos(a1), r0*math.sin(a1), h(r0))]
                    if r0 == 0:
                        q = q[:3]
                    c.mesh(q, [tuple(range(len(q)))], col if i % 2 else "#3A6BA3")
            spun(((.05, -.1), (.4, -.03), (.74, .11), (.74, .16), (.7, .14)), 0, 0, WHITE, 20)
            ball(.1, (0, 0, .4), "#FFDC76")
            for a in (0, 2.1, 4.2):
                beam((.68*math.cos(a), .68*math.sin(a), .2), (0, 0, .4), .035, WHITE)
        before = set(b.parts())
        dish()
        b.bpy.context.view_layer.update()
        m = b.Matrix.Translation((x, y, 2.04)) @ b.Matrix.Rotation(math.radians(24), 4, "X")
        for o in later(before):
            o.matrix_world = m @ o.matrix_world
    # The way out: a smooth white mouth, a tub without rails.
    b.arch(-.42, .06, .08, .62, .64, WHITE, .24)
    b.arch(-.42, -.06, .08, .46, .52, "#2A3A48", .04)
    soft_box((.46, .5, .24), (-.36, -.54, .32), ROBOT, .04)
    for u in (-.56, -.16):
        for v in (-.7, -.38):
            cyl(.1, .08, (u, v, .18), IRON, 10, (0, 90, 0))
    for i, (u, v, h) in enumerate(((-.1, -.1, .32), (.1, -.1, .28), (.0, .1, .42), (-.14, .12, .26), (.14, .12, .28))):
        gem(-.36+u, -.54+v, .42, .1, h, i % 3, (.3*u, .3*v))
    hedge_box(.5, -.8, .08, .6, .16)


def mine_7():
    """The light well: gems rise out of the deep in a shaft of light."""
    spun(((.96, 0), (.98, .05), (.9, .11), (.62, .15)), 0, 0, SHELL_D, 24)
    x, y = 0, .06
    # A ring of old hill stands round the well.
    for i, (a, w, h) in enumerate(((2.9, .5, .7), (2.1, .56, 1.06), (1.35, .54, .84), (.55, .44, .56), (3.7, .4, .42))):
        rock(x+.64*math.cos(a), y+.64*math.sin(a), .08, w, w*.9, h, i+2, ("#8C8AA6", "#74728F", "#A5A3BC", "#C3C1D6"))
        ball(.11, (x+.64*math.cos(a), y+.64*math.sin(a), .1+h), ("leaf", "leaf_light")[i % 2], scale=(1.4, 1.2, .7))
    # The white collar and the light.
    spun(((.5, .12), (.52, .34), (.46, .42), (.38, .42), (.36, .3)), x, y, SHELL, 24)
    halo(x, y, .42, .44, .04, GLOW, n=22)
    spun(((.32, .3), (.24, .9), (.2, 1.9), (.24, 2.16)), x, y, "#B9F7F4", 16)
    for r, z in ((.42, .9), (.37, 1.36)):
        halo(x, y, z, r, .035, GLOW, n=20)
    # The crown that draws the light up.
    with b.moving("rings", (x, y, 2.2), b.UP):
        halo(x, y, 2.2, .56, .1, SHELL, .8, 26)
        halo(x, y, 2.2, .46, .035, SUN_GLOW, n=24)
        for i in range(3):
            a = i*tau/3+.4
            beam((x+.24*math.cos(a), y+.24*math.sin(a), 2.2), (x+.5*math.cos(a), y+.5*math.sin(a), 2.2), .08, SHELL)
            ball(.09, (x+.68*math.cos(a), y+.68*math.sin(a), 2.2), GLOW)
    with b.moving("gems", (x, y, 1.2), b.UP):
        for i in range(7):
            a = -.8+i*2.3
            gem(x+.4*math.cos(a), y+.4*math.sin(a), .56+.21*i, .16, .42, (1, 3, 2, 0)[i % 4])
    # The day's find in a bowl.
    spun(((.14, .14), (.1, .22), (.3, .34), (.32, .4), (.26, .38)), .28, -.68, SHELL, 16)
    for i, (u, v, h) in enumerate(((-.12, -.06, .3), (.12, -.08, .28), (.0, .08, .42))):
        gem(.28+u, -.68+v, .34, .1, h, (1, 3, 2)[i], (.4*u, .4*v))
    small_tree(-.62, -.52, .1, .75)


# ---- The water mill --------------------------------------------------------------------------

WX, WZ, WR = .712, .752, .66  # the wheel stands where the river is in every age


def sack(x, y, z, r=.17, color="#F7EBD3"):
    ball(r, (x, y, z+r*1.1), color, 2, (1, .92, 1.15))
    cone(r*.34, r*.62, r*.55, (x, y, z+r*2.42), color, 8)
    cyl(r*.4, r*.2, (x, y, z+r*2.18), "#C8472F", 8)


def sheaf(x, y, z=0., s=1.):
    """A sheaf of wheat."""
    cone(.14*s, .07*s, .3*s, (x, y, z+.15*s), "#D9A93C", 8)
    cone(.07*s, .19*s, .3*s, (x, y, z+.42*s), "#F2CC5A", 9)
    cyl(.09*s, .06*s, (x, y, z+.29*s), "#C8472F", 8)
    for i, (u, v) in enumerate(around(7, .15*s)):
        beam((x+u*.7, y+v*.7, z+.5*s), (x+u*1.2, y+v*1.2, z+.72*s), .06*s, ("#FFE08A", "#E9BC48")[i % 2])


def paddle_wheel(rim, spoke, board, hub=GOLD, n=12, thin=1.):
    with b.moving("wheel", (WX, 0, WZ), b.ACROSS):
        cyl(.09, .8, (.63, 0, WZ), hub, 10, (0, 90, 0))
        cyl(.17, .46, (WX, 0, WZ), spoke, 10, (0, 90, 0))
        for u in (WX-.2, WX+.2):
            for i in range(4):
                box((.06*thin, 2*WR-.08, .08*thin), (u, 0, WZ), spoke, (i*45, 0, 0))
            for i in range(n):
                a = (i+.5)*tau/n
                box((.08, 2*WR*math.tan(math.pi/n)+.02, .11*thin), (u, -(WR-.06)*math.sin(a), WZ+(WR-.06)*math.cos(a)), rim[i % len(rim)], (math.degrees(a), 0, 0))
        for i in range(n):
            a = i*tau/n
            box((.5, .055, .19), (WX, -(WR-.01)*math.sin(a), WZ+(WR-.01)*math.cos(a)), board[i % len(board)], (math.degrees(a), 0, 0))


def mill_3():
    """A stone mill with a bent slate roof; a sack swings from the loft."""
    x = -.36
    box((1.24, 1.8, .12), (x, 0, .06), b.slate)
    b.wall("stone", (1.08, 1.4, 1.0), (x, .08, .62), "stone")
    y0, d = .08, 1.52
    # A roof with a steep skirt and a flat crown.
    pts = [(-.6, 1.08), (-.44, 1.62), (0, 1.92), (.44, 1.62), (.6, 1.08)]
    b.prism([(x+u*.94, z-.02) for u, z in pts[::-1]], y0, d-.14, "#A69F92")
    # The slope away from the wheel is seen where the mill is turned: flat slates.
    for (u0, z0), (u1, z1) in ((pts[0], pts[1]), (pts[1], pts[2])):
        L = math.hypot(u1-u0, z1-z0)
        out = (-(z1-z0)/L, (u1-u0)/L)
        for i in range(2):
            for j in range(5):
                at = lambda f, g, lift: (x+u0+(u1-u0)*f+out[0]*lift, y0-d/2+d*g, z0+(z1-z0)*f+out[1]*lift)
                c.mesh([at(i/2, (j+1)/5, .085), at(i/2, j/5, .085), at((i+1)/2, j/5, .065), at((i+1)/2, (j+1)/5, .065)], [(0, 1, 2, 3)], SLATE[(i*3+j*5+1) % 4])
    for (u0, z0), (u1, z1), rows in ((pts[4], pts[3], 3), (pts[3], pts[2], 3), (pts[0], pts[1], 1), (pts[1], pts[2], 1)):
        L = math.hypot(u1-u0, z1-z0)
        a = math.degrees(math.atan2(z1-z0, u1-u0))
        cols = 5 if rows > 1 else 1
        for i in range(rows):
            f = (i+.5)/rows
            for j in range(cols):
                box((L/rows*1.16, d/cols-.012, .06), (x+u0+(u1-u0)*f+(.03 if u0 > 0 else -.03), y0-d/2+d*(j+.5)/cols, z0+(z1-z0)*f+.03+.01*i),
                    SLATE[(i*3+j*5+rows) % 4], (0, -a, 0))
    cyl(.075, d+.04, (x, y0, 1.98), SLATE[0], 8, (90, 0, 0))
    for (u0, z0), (u1, z1) in zip(pts, pts[1:]):
        beam((x+u0, y0-d/2, z0), (x+u1, y0-d/2, z1), .08, b.pale)
    # The loft door with its hood, a beam and a sack on the rope.
    box((.42, .34, .5), (x, -.72, 1.42), LOG)
    c.gable_roof(.56, .46, .26, (x, -.74, 1.66), SLATE[2], "y")
    box((.26, .03, .32), (x, -.9, 1.4), "#4A2F22")
    beam((x, -.6, 1.7), (x, -1.02, 1.7), .06, b.dark)
    with b.moving("hoist", (x, -1.0, 1.68), b.ACROSS):
        beam((x, -1.0, 1.68), (x, -1.0, 1.24), .028, "#F4D98B")
        sack(x, -1.0, .82, .15)
    b.arch(x-.18, -.635, .12, .5, .66, b.pale, .08)
    b.entrance(x-.18, -.66, .12, .38, .56, "#35607F")
    b.window(x+.3, -.63, .62, .22, .28, shutters="#425779", style="stone")
    b.window(x+.545, .46, .82, .2, .28, side=True, style="stone")
    # The two walls at the back.
    back_stones(x, .78, .62, 1.06, .98, "n", ("#C6C1AE", "#D7CDB5", "#B3B3A8"), (.3, .17), 6)
    back_window(x-.26, .78, .58, .24, .28, "n", "#425779")
    back_window(x+.2, .755, 1.3, .3, .34, "n", b.light, "#4A2F22", 0)
    back_stones(x-.54, .08, .62, 1.38, .98, "w", ("#C6C1AE", "#D7CDB5", "#B3B3A8"), (.3, .17), 6)
    for y in (-.28, .44):
        back_window(x-.54, y, .62, .24, .28, "w", "#425779")
    sack(-.02, -.84, .1, .15)
    sheaf(-.86, -.74, .1, .8)
    paddle_wheel((LOG, "#A56E3A"), b.dark, ("#DDA05C", "#C98A4B"), GOLD)


def mill_4():
    """A tall brick mill with an iron wheel and a round chimney."""
    x, y = -.36, .1
    box((1.24, 1.84, .12), (x, 0, .06), b.slate)
    b.wall("brick", (1.06, 1.36, 1.86), (x, y, 1.05), "brick")
    for z in (.74, 1.36, 1.98):
        box((1.13, 1.43, .06), (x, y, z), b.pale)
    for sx in (-1, 1):
        box((.12, .08, 1.84), (x+sx*.48, y-.69, 1.05), "#C24E34")
    hip(x, y, 2.0, 1.22, 1.52, .34, [CLAY[2], CLAY[1], CLAY[3]], 3, (.5, .8), .24)
    # A lantern of copper and glass lets light into the loft.
    box((.44, .72, .22), (x, y, 2.42), "#FFC35B")
    for sy in (-1, 0, 1):
        box((.47, .05, .24), (x, y+sy*.33, 2.42), IRON)
    hip(x, y, 2.52, .58, .86, .18, [COPPER[2], COPPER[1]], 2, (.06, .5))
    for i in range(4):
        cone(.18-.01*i, .17-.01*i, .3, (-.76, .7, 1.7+.3*i), BRICKS[i % 2], 10)
    cone(.15, .21, .13, (-.76, .7, 2.82), b.pale, 10)
    for z in (1.05, 1.67):
        for u in (-.26, .26):
            b.window(x+u, y-.685, z, .24, .32, style="brick")
    for z in (1.05, 1.67):  # none lower: the wheel turns there
        for v in (-.32, .3):
            b.window(x+.535, y+v, z, .22, .3, side=True, style="brick")
    b.entrance(x-.2, y-.7, .12, .44, .56, "#1F6F69")
    for z in (.44, 1.05, 1.67):
        back_window(x+.22, y+.68, z, .26, .32, "n", lit="#FFDE86")
        for v in (-.34, .16):
            back_window(x-.53, y+v, z, .24, .3, "w")
    back_stones(x, y+.68, 1.05, 1.0, 1.7, "n", ("#DA6545", "#CC5136"), (.21, .12), 60)
    back_stones(x-.53, y, 1.05, 1.3, 1.7, "w", ("#DA6545", "#CC5136"), (.21, .12), 60)
    # Hoist and sacks.
    beam((x+.0, y-.6, 1.98), (x+.0, -1.0, 2.0), .07, IRON)
    with b.moving("hoist", (x, -.96, 1.96), b.ACROSS):
        beam((x, -.96, 1.96), (x, -.96, 1.5), .028, IRON)
        sack(x, -.96, 1.06, .15)
    sack(.02, -.82, .1, .16)
    sack(-.2, -.9, .1, .13)
    sheaf(-.88, -.78, .1, .8)
    paddle_wheel(("#C8472F", "#D85A3C"), IRON, (STEEL, STEEL_L), GOLD, 12, .75)


def mill_5():
    """The river power house: bright arched windows, a flour silo with a copper cap, a mast with wires."""
    x, y = -.36, .12
    box((1.24, 1.84, .12), (x, 0, .06), b.pale)
    box((1.04, 1.3, .92), (x, y, .56), WHITE)
    for z in (.16, 1.04):
        box((1.12, 1.38, .07), (x, y, z), "#E9D6AE")
    hip(x, y, 1.08, 1.2, 1.46, .4, [COPPER[2], COPPER[1], COPPER[3]], 3, (.3, .6), .22)
    for v in (-.2, .24):
        cyl(.13, .2, (x+.06, y+v, 1.5), WHITE, 12)
        cone(.2, .03, .14, (x+.06, y+v, 1.66), COPPER[1], 12)
        ball(.05, (x+.06, y+v, 1.76), "#FFDC76")

    def lights(w):
        b.arch(0, 0, 0, w, .7, "#E9D6AE", .07)
        b.arch(0, -.03, .02, w-.1, .62, "#FFDE86", .05)
        box((.03, .03, .6), (0, -.06, .32), IRON)
        box((w-.1, .03, .03), (0, -.06, .3), IRON)
    put(lambda: lights(.44), x+.26, y-.66, .24)
    b.entrance(x-.22, y-.66, .12, .38, .56, "#7A2F4B")
    for v in (-.36, .06, .46):
        put(lambda: lights(.34), x+.525, y+v, .24, 90)
    for u in (.02, .34):
        back_window(x+u, y+.65, .6, .2, .5, "n", "#E9D6AE", "#FFDE86")
    for v in (-.36, .02):
        back_window(x-.52, y+v, .6, .22, .5, "w", "#E9D6AE", "#FFDE86")
    # The silo, with a gold sheaf painted as its sign.
    sx, sy = -.66, .56
    cyl(.31, 2.0, (sx, sy, 1.12), WHITE, 16)
    for z in (1.4, 2.12):
        cyl(.34, .07, (sx, sy, z), GOLD, 16)
    for k in range(3):
        cone(.4*(1-k/3), .4*max(1-(k+1)/3, .06), .16, (sx, sy, 2.22+.15*k), COPPER[1+k % 2], 16)
    ball(.06, (sx, sy, 2.66), GOLD)
    put(lambda: sheaf(0, 0, 0, .6), sx+.25, sy-.25, 1.56)
    # Mast, wires, sacks.
    cyl(.04, 1.5, (-.9, -.84, .85), b.dark, 7)
    for z in (1.36, 1.54):
        box((.44, .06, .06), (-.9, -.84, z), b.dark, (0, 0, 45))
        for s in (-1, 1):
            ball(.05, (-.9+s*.13, -.84+s*.13, z+.08), WHITE)
            beam((-.9+s*.13, -.84+s*.13, z+.08), (x-.3+s*.1, y-.62, 1.14), .016, IRON)
    sack(.02, -.82, .1, .17)
    sack(-.24, -.9, .1, .14)
    paddle_wheel((COPPER[2], COPPER[3]), WHITE, (GOLD, "#FFE08A"), "#D6452F", 12, .85)


def mill_6():
    """Terraces with a brook that falls from step to step on to a wheel of glass."""
    x = -.36
    soft_box((1.24, 1.88, .1), (x, 0, .05), "#D8D3C6", .03)
    # Three storeys, each set back; water runs down their right-hand edge.
    for k, (y, d, w, z0, h, col) in enumerate(((.06, 1.5, 1.1, .1, .66, WHITE), (.24, 1.12, 1.0, .82, .56, CEDAR[0]), (.44, .7, .9, 1.44, .5, WHITE))):
        soft_box((w, d, h), (x-(1.1-w)/2, y, z0+h/2), col, .025)
        soft_box((w+.08, d+.08, .07), (x-(1.1-w)/2, y, z0+h+.03), WHITE, .02)
        pane(x-.12, y-d/2, z0+h*.5, w*.62, h*.68, lines=3-k//2)
        pane(x-(1.1-w)/2+w/2, y+.08, z0+h*.5, d*.62, h*.62, side=True, lines=2)
        back_window(x-(1.1-w)/2, y+d/2, z0+h*.52, w*.6, h*.5, "n", IRON, GLASS)
        back_window(x-(1.1-w)/2-w/2, y, z0+h*.52, d*.5, h*.5, "w", IRON, GLASS)
    hedge_box(x-.2, -.6, .82, .62, .16)
    hedge_box(x-.2, -.24, 1.45, .56, .16)
    solar(x-.24, .3, 2.0, .42, .3)
    solar(x-.24, .62, 2.0, .42, .3)
    # The brook.
    for a, q in (((.0, .5, 2.02), (.0, .16, 2.02)), ((.0, .13, 2.02), (.0, .06, 1.48)), ((.0, .06, 1.48), (.0, -.26, 1.48)), ((.0, -.26, 1.48), (.24, -.3, 1.44))):
        beam(a, q, .16, "water")
        beam((a[0], a[1]-.01, a[2]+.012), (q[0], q[1]-.01, q[2]+.012), .11, "water_light")
    beam((.2, -.29, 1.44), (.6, -.3, 1.42), .16, WHITE)
    beam((.2, -.29, 1.49), (.62, -.3, 1.47), .11, "water_light")
    small_tree(-.82, -.78, .1, .8)
    sack(-.1, -.86, .1, .16)
    sheaf(-.42, -.88, .1, .7)
    paddle_wheel((WHITE, "#E8EEF0"), WHITE, (GLASS, GLASS_L), COMPOSITE, 12, .7)


def mill_7():
    """A white hourglass full of golden wheat; the wheel is a ring with no axle, turned by a ribbon of water."""
    x, y = -.36, .12
    spun(((.6, 0), (.62, .05), (.56, .11), (.4, .15)), x, y-.02, SHELL_D, 22)
    halo(x, y-.02, .135, .5, .035, GLOW, n=22)
    spun(((.4, .13), (.46, .3), (.36, .62), (.2, .84), (.2, .94)), x, y, SHELL, 20)
    spun(((.2, .94), (.4, 1.16), (.5, 1.4)), x, y, SHELL, 20)
    spun(((.49, 1.4), (.52, 1.56), (.51, 1.8), (.47, 1.88)), x, y, "#F2C14E", 20)
    for i in range(10):
        a = i*tau/10+.1
        beam((x+.505*math.cos(a), y+.505*math.sin(a), 1.38), (x+.5*math.cos(a), y+.5*math.sin(a), 1.9), .04, SHELL)
    spun(((.52, 1.88), (.46, 2.02), (.26, 2.16), (.1, 2.2)), x, y, SHELL, 20)
    halo(x, y, 1.4, .57, .045, SUN_GLOW, n=22)
    halo(x, y, .89, .27, .04, GLOW, n=16)
    ball(.07, (x, y, 2.27), GLOW)
    # The way in, sacks that hover on a tray.
    b.arch(x, y-.44, .15, .34, .44, SHELL_D, .14)
    b.arch(x, y-.52, .15, .24, .35, GLOW, .03)
    soft_box((.62, .3, .05), (-.2, -.78, .26), SHELL, .015)
    halo(-.2, -.78, .2, .2, .03, GLOW, n=14)
    sack(-.36, -.78, .28, .14)
    sack(-.06, -.78, .28, .16)
    sheaf(-.86, -.56, .02, .8)
    # The ring and the ribbon that turns it.
    with b.moving("wheel", (WX, 0, WZ), b.ACROSS):
        put(lambda: (hoop(0, 0, 0, WR-.06, .09, SHELL, 24, 1.6), hoop(0, -.15, 0, WR-.06, .035, GLOW, 24), hoop(0, .15, 0, WR-.06, .035, GLOW, 24)), WX, 0, WZ, 90)
        for i in range(10):
            a = i*tau/10
            box((.38, .05, .16), (WX, -(WR-.02)*math.sin(a), WZ+(WR-.02)*math.cos(a)), (GLASS_L, COMPOSITE)[i % 2], (math.degrees(a), 0, 0))
    for s in (-1, 1):
        beam((WX, s*.42, .03), (WX, s*.46, .2), .2, SHELL_D)
    pts = [(x+.4, y-.1, 1.2), (.24, -.0, 1.5), (.5, -.02, 1.62), (.7, -.06, 1.46)]
    for p, q in zip(pts, pts[1:]):
        beam(p, q, .13, "water_light")
        beam((p[0], p[1]+.02, p[2]-.04), (q[0], q[1]+.02, q[2]-.04), .12, "water")


# ---- The forager ------------------------------------------------------------------------------

RED_CAP, AMBER_CAP = "#E0452F", "#F2A035"


def toadstool(x, y, z, s=1., cap=RED_CAP, stem="#FBEED3", dots="#FFF8EA"):
    """The forager's sign: a great red cap with white dots. `s` is its width."""
    n = 14 if s > .5 else 10 if s > .37 else 8
    cone(.15*s, .1*s, .52*s, (x, y, z+.26*s), stem, 10)
    cone(.12*s, .19*s, .06*s, (x, y, z+.42*s), "#F4DDB4", 10)
    spun(((.12*s, z+.5*s), (.46*s, z+.47*s)), x, y, "#F1D6AC", n, False)
    spun(((.46*s, z+.47*s), (.5*s, z+.54*s), (.44*s, z+.7*s), (.27*s, z+.84*s), (.08*s, z+.89*s)), x, y, cap, n)
    for a, q, r in ((-.8, .3, .1), (-1.75, .42, .085), (.1, .42, .085), (-.75, .47, .07), (.9, .3, .08), (-2.5, .32, .08), (1.9, .1, .08))[:7 if s > .5 else 4]:
        h = {.3: .815, .42: .72, .47: .6, .32: .8, .1: .88}[q]
        ball(r*s, (x+q*s*math.cos(a), y+q*s*math.sin(a), z+h*s), dots, scale=(1, 1, .55))


def trug(x, y, z=0., r=.2, caps=(RED_CAP, AMBER_CAP, "#FBEED3")):
    """A small basket of mushrooms."""
    basket(x, y, z, r, r*1.0, n=10, rows=2, handle=False)
    for i, (u, v) in enumerate(((-.5, -.3), (.45, -.4), (.0, .4))):
        cyl(r*.13, r*.5, (x+u*r, y+v*r, z+r*1.05), "#FBEED3", 6)
        ball(r*.42, (x+u*r, y+v*r, z+r*1.36), caps[i], scale=(1, 1, .72))


def basket(x, y, z, r, h, light="#E9B765", brown="#B9793A", n=16, rows=4, handle=True, flare=.74, rim="#F4D08A", turn=45, dark_in="#6B4426", yarn=False):
    """A woven basket: strands over and under, a rim and a hooped handle."""
    v, f = [], []
    for k in range(rows+1):
        t = k/rows
        q = r*(flare+(1-flare)*math.sin(t*math.pi/2))
        for i in range(n):
            v.append((x+q*math.cos(i*tau/n), y+q*math.sin(i*tau/n), z+h*t))
    for k in range(rows):
        for i in range(n):
            j = (i+1) % n
            f.append((k*n+i, k*n+j, (k+1)*n+j, (k+1)*n+i))
    f.append(tuple(reversed(range(n))))
    o = c.mesh(v, f, light)
    o.data.materials.append(c.mat(brown))
    for p in o.data.polygons:
        p.material_index = (p.index//n+p.index % n) % 2 if p.index < rows*n else 1
    halo(x, y, z+h, r, r*.09, rim, 1, n)
    # A shallow mound: on one flat disc the shade at the handle would spread in stripes.
    cone(r*.95, r*.55, .03, (x, y, z+h-.015), dark_in, n)
    for i, (u, w, q) in enumerate(((-.42, -.3, .4), (.4, -.42, .38), (.38, .4, .4), (-.38, .42, .36), (.0, .02, .42)) if yarn else ()):
        ball(q*r, (x+u*r, y+w*r, z+h+.08*r+(i == 4)*.2*r), ("#D6452F", "#F2C14E", "#2F9084", "#4A78B5", "#FFF1CB")[i], 2)
    if handle:
        a = math.radians(turn)
        pts = [(x+r*math.cos(t)*math.cos(a), y+r*math.cos(t)*math.sin(a), z+h+r*1.05*math.sin(t)) for t in [math.pi*i/8 for i in range(9)]]
        for i, (p, q) in enumerate(zip(pts, pts[1:])):
            beam(p, q, r*.15, (rim, brown)[i % 2])


def forage_2():
    """A house under a green mound: log front, round door, toadstools on the roof."""
    paving()
    x, y, r = -.12, .24, .82
    n, prof = 14, ((1, .04), (1.02, .3), (.94, .62), (.72, .94), (.38, 1.14), (.1, 1.2))
    v = [(x+r*q*(1+.03*math.sin(4*i+k))*math.cos(i*tau/n), y+r*.92*q*math.sin(i*tau/n), z) for k, (q, z) in enumerate(prof) for i in range(n)]
    f = [(k*n+i, k*n+(i+1) % n, (k+1)*n+(i+1) % n, (k+1)*n+i) for k in range(5) for i in range(n)]+[tuple(range(5*n, 6*n))]
    o = c.mesh(v, f, "#7DB948")
    o.data.materials.append(c.mat("#8FCB55"))
    o.data.materials.append(c.mat("#69A33D"))
    for p in o.data.polygons:
        p.material_index = (p.index*5+p.index//n*2) % 3
    # A stone foot, a log front with a hood of shingles.
    for i in range(11):
        a = -.55+i*.3
        ball(.12, (x+.86*math.cos(a), y+.8*math.sin(a), .1), ("#C6C1AE", "#A19B8D")[i % 2], scale=(1, 1, .8))
    fx, fy = x-.1, y-.74
    b.arch(fx, fy+.12, .06, 1.02, .98, b.dark, .4)
    for i in range(6):
        z = .15+.145*i
        w = 1.0 if z < .5 else 2*math.sqrt(max(.02, .5**2-(z-.52)**2))
        cyl(.078, w, (fx, fy-.06, z), (LOG, "#A56E3A")[i % 2], 7, (0, 90, 0))
    for i in range(8):
        a, q = math.pi*i/8, math.pi*(i+1)/8
        beam((fx+.56*math.cos(a), fy-.1, .52+.56*math.sin(a)), (fx+.56*math.cos(q), fy-.1, .52+.56*math.sin(q)), .12, SHINGLE[1+i % 3])
    for s in (-1, 1):
        box((.12, .12, .5), (fx+s*.56, fy-.1, .3), b.wood)
    b.arch(fx-.08, fy-.13, .06, .52, .66, b.dark, .08)
    with b.moving("door", (fx-.29, fy-.2, .06), b.UP):
        b.arch(fx-.08, fy-.19, .06, .42, .58, "#2A7C6C", .05)
        ball(.035, (fx+.05, fy-.23, .34), GOLD)
    cyl(.09, .06, (fx+.32, fy-.14, .56), "#FFCF55", 10, (90, 0, 0))
    stone_chimney(x+.34, y+.4, .7, 1.5, .24)
    toadstool(x+.1, y-.06, 1.08, .78)
    toadstool(x-.42, y+.12, .9, .42, AMBER_CAP)
    toadstool(.72, -.46, .04, .62)
    toadstool(.5, -.74, .04, .36, AMBER_CAP)
    trug(-.76, -.72, .06, .17)


def forage_3():
    """A round stone cottage under a cap of warm grey slates as wide as a mushroom's, with moss on it."""
    paving(b.slate, h=.1)
    x, y, r = -.14, .1, .54
    cyl(r-.01, .9, (x, y, .55), "#A69F92", 16)
    for k in range(4):  # the cap hides what is above
        for i in range(12):
            a = (i+.5*(k % 2))*tau/12
            if -2.9 < (a+math.pi) % tau-math.pi < 1.3:
                box((.06, .262, .165), (x+r*math.cos(a), y+r*math.sin(a), .19+.176*k), ("#C6C1AE", "#B3B3A8", "#D7CDB5", "#BAB6A4")[(i*3+k*2) % 4], (0, 0, math.degrees(a)))
    prof = ((.9, .86), (.92, .96), (.78, 1.2), (.52, 1.48), (.26, 1.72), (.08, 1.9))
    n = 16
    warm = ("#8E8272", "#A89A86", "#B8AB97", "#9A8D7A")
    spun(((.5, .9), (.92, .86)), x, y, "#D9C6A2", n, False)
    for k, ((r0, z0), (r1, z1)) in enumerate(zip(prof, prof[1:])):
        for i in range(n):
            a0, a1 = i*tau/n, (i+1)*tau/n
            q = [(x+rr*math.cos(a), y+rr*math.sin(a), z) for rr, z, a in ((r0+.03*(k > 0), z0-.01, a0), (r0+.03*(k > 0), z0-.01, a1), (r1, z1, a1), (r1, z1, a0))]
            c.mesh(q, [(0, 1, 2, 3)], "#86A552" if (i*5+k*3) % 11 == 0 else warm[1+(i*2+k) % 3] if k else warm[0])
    ball(.09, (x, y, 1.92), GOLD)
    stone_chimney(x+.42, y+.36, 1.1, 1.75, .24)
    b.arch(x-.02, y-r-.03, .1, .54, .72, b.pale, .16)
    b.entrance(x-.02, y-r-.1, .1, .4, .58, "#35607F")
    put(lambda: b.window(0, 0, 0, .22, .28, side=True, shutters="#425779", style="stone"), x+r*.98, y-.05, .56, -4)
    # Two grow on the roof itself.
    for u, v, z, s, cap in ((.5, -.42, 1.1, .4, RED_CAP), (-.24, -.62, 1.08, .32, AMBER_CAP)):
        cone(.13*s, .13*s, .5*s, (x+u, y+v, z+.25*s), "#FBEED3", 6)
        spun(((.5*s, z+.48*s), (.42*s, z+.72*s), (.08*s, z+.89*s)), x+u, y+v, cap, 8)
        for a, q, h in ((-.8, .27, .82), (-1.8, .42, .7), (.2, .42, .7)):
            ball(.1*s, (x+u+q*s*math.cos(a), y+v+q*s*math.sin(a), z+h*s), "#FFF8EA", scale=(1, 1, .55))
    toadstool(.64, -.5, .08, .8)
    toadstool(.3, -.82, .08, .4, AMBER_CAP)
    trug(-.72, -.62, .1, .2)


def forage_4():
    """The iron glasshouse, warm with steam, where the mushrooms grow."""
    paving(b.slate, h=.1)
    x, y0, y1 = -.18, -.26, .9
    d, y = y1-y0, (y0+y1)/2
    b.wall("brick", (1.2, d, .4), (x, y, .3), "brick")
    box((1.28, d+.08, .06), (x, y, .52), b.pale)
    # A pointed vault of glass between copper ribs.
    prof = [(-.56, .54), (-.56, .84), (-.5, 1.1), (-.34, 1.34), (-.14, 1.5), (0, 1.62), (.14, 1.5), (.34, 1.34), (.5, 1.1), (.56, .84), (.56, .54)]
    b.prism([(x+u, z) for u, z in prof[::-1]], y, d-.06, GLASS)
    for i in range(5):
        yy = y0+.02+(d-.04)*i/4
        for (u0, z0), (u1, z1) in zip(prof, prof[1:]):
            if i == 0 or u0+u1 > 0:
                beam((x+u0*1.02, yy, z0), (x+u1*1.02, yy, z1), .055, COPPER[1])
    for u, z in ((.56, .84), (.34, 1.34), (-.56, .84)):
        beam((x+u*1.02, y0, z), (x+u*1.02, y1, z), .045, COPPER[1])
    beam((x, y0-.03, 1.64), (x, y1, 1.64), .08, COPPER[2])
    for i in range(6):
        cone(.035, .0, .13, (x, y0+.04+(d-.08)*i/5, 1.74), GOLD, 6)
    # Light lies on the panes; caps glow through them.
    for i in range(4):
        yy = y0+.17+.29*i
        c.mesh([(x+.576, yy-.05, .58), (x+.576, yy+.02, .58), (x+.576, yy+.1, .82), (x+.576, yy+.03, .82)], [(0, 1, 2, 3)], GLASS_L)
        ball(.1, (x+.545, yy+.02, .64), (RED_CAP, AMBER_CAP)[i % 2], scale=(.5, 1, .8))
    b.arch(x-.02, y0-.03, .1, .52, .92, COPPER[2], .1)
    b.entrance(x-.02, y0-.06, .1, .4, .8, "#1F6F69")
    for s in (-1, 1):
        beam((x+s*.28, y0-.02, .56), (x+s*.28, y0-.02, 1.36), .045, COPPER[1])
        ball(.12, (x+s*.42, y0-.02, .66), (RED_CAP, AMBER_CAP)[s > 0], scale=(1, .4, .8))
    # The boiler that keeps it warm.
    cyl(.2, .5, (.72, .56, .42), "#3F6E8C", 12)
    for z in (.26, .6):
        cyl(.215, .05, (.72, .56, z), GOLD, 12)
    cyl(.07, .9, (.72, .56, 1.1), IRON, 9)
    cone(.07, .14, .13, (.72, .56, 1.6), GOLD, 9)
    beam((.6, .56, .4), (.36, .56, .4), .08, GOLD)
    toadstool(.66, -.36, .08, .84)
    toadstool(.36, -.78, .08, .42, AMBER_CAP)
    trug(-.74, -.66, .1, .2)


def forage_5():
    """Three warm tunnels under copper, a lamp over each door; the sign shines above them."""
    paving(b.pale, h=.1)
    for k, (x, y0, r) in enumerate(((-.62, -.02, .3), (0, -.2, .34), (.64, -.02, .3))):
        y1 = .92
        y, d = (y0+y1)/2, y1-y0
        box((2*r, d, .4), (x, y, .28), WHITE)
        b.prism([(x+r*math.cos(math.pi*i/10), .48+r*math.sin(math.pi*i/10)) for i in range(11)], y, d-.02, WHITE)
        for i in range(7):
            a, q = math.pi*i/7, math.pi*(i+1)/7
            for j in range(3):
                b.prism([(x+(r+u)*math.cos(t), .48+(r+u)*math.sin(t)) for u, t in ((-.02, a), (.05, a), (.05, q), (-.02, q))], y0+d*(j+.5)/3, d/3-.01, COPPER[1+j % 2])
            beam((x+(r+.02)*math.cos(a), y0-.02, .48+(r+.02)*math.sin(a)), (x+(r+.02)*math.cos(q), y0-.02, .48+(r+.02)*math.sin(q)), .08, GOLD)
        b.arch(x, y0-.02, .1, 2*r-.12, .3+r, "#FFDE86", .05)
        # Shelves of mushrooms in the light.
        for z, m in ((.12, 2), (.38, 2)):
            box((2*r-.14, .1, .035), (x, y0-.06, z), b.wood)
            for i in range(m):
                u = x+(i-.5)*r*.75
                cyl(.028, .1, (u, y0-.08, z+.07), "#FBEED3", 5)
                ball(.085, (u, y0-.08, z+.15), (RED_CAP, AMBER_CAP)[(i+k+(z > .3)) % 2], scale=(1, 1, .75))
        ball(.055, (x, y0-.08, .54+r), "#FFDC76")
    # The sign on its white drum.
    cyl(.2, .3, (.0, .44, .96), WHITE, 14)
    cyl(.24, .06, (.0, .44, 1.12), GOLD, 14)
    toadstool(0, .44, 1.12, .92)
    bulbs([(.25*math.cos(a), .44+.25*math.sin(a), 1.17) for a in [-2.4+.8*i for i in range(4)]], .045)
    toadstool(.66, -.62, .08, .56)
    toadstool(.36, -.82, .08, .34, AMBER_CAP)
    trug(-.6, -.62, .1, .22)


def forage_6():
    """A garden tower: shelf over shelf of mushrooms behind white frames, a tree at the top."""
    soft_box((1.92, 1.92, .1), (0, 0, .05), "#D8D3C6", .03)

    def rack(x, y, w, d, floors, h=.44):
        for sx in (-1, 1):
            for sy in (-1, 1):
                box((.07, .07, h*floors+.08), (x+sx*w/2, y+sy*d/2, .1+(h*floors+.08)/2), WHITE)
        box((w*.7, d*.62, h*floors), (x-.06, y+.08, .1+h*floors/2), GLASS)
        for k in range(floors+1):
            box((w+.12, d+.12, .07), (x, y, .13+h*k), CEDAR[k % 2] if k < floors else WHITE)
            if k == floors:
                continue
            for i in range(3):
                for side in (0, 1):
                    u, v = (x-w/2+.14+(w-.28)*i/2, y-d/2+.03) if side == 0 else (x+w/2-.03, y-d/2+.2+(d-.36)*i/2)
                    big = 1+.18*((i+k+side) % 2)
                    cyl(.035, .15, (u, v, .23+h*k), "#FBEED3", 5)
                    ball(.105*big, (u, v, .33+h*k), (RED_CAP, AMBER_CAP, "#FFF1DA")[(i+k*2+side) % 3], scale=(1, 1, .72))
    rack(-.28, .36, .86, .8, 4)
    rack(.56, .5, .56, .64, 2)
    top = .13+.44*4+.03
    small_tree(-.42, .44, top, 1.0)
    hedge_box(-.28, .06, top, .7, .15)
    solar(.56, .5, 1.04, .46, .4)
    # The sign stands in the garden, a small cart takes the harvest.
    box((.9, .62, .03), (.42, -.56, .11), "#8CC752")
    toadstool(.5, -.5, .1, .82)
    toadstool(.14, -.74, .1, .36, AMBER_CAP)
    soft_box((.36, .3, .14), (-.52, -.62, .24), ROBOT, .03)
    for u in (-.64, -.4):
        cyl(.08, .34, (u, -.62, .17), IRON, 10, (90, 0, 0))
    trug(-.52, -.62, .3, .16)


def forage_7():
    """The house has become a mushroom: three great caps that glow over a white floor."""
    spun(((.96, 0), (.98, .05), (.9, .11), (.62, .15)), 0, 0, SHELL_D, 24)
    halo(0, 0, .135, .8, .035, GLOW)

    def giant(x, y, r, h, cap, n=20):
        spun(((.42*r, .13), (.3*r, .3*h), (.24*r, .62*h), (.36*r, .9*h)), x, y, SHELL, 14)
        spun(((.3*r, .9*h), (.94*r, .86*h)), x, y, "#FFE3D4", n, False)
        for i in range(12):
            a = i*tau/12
            beam((x+.34*r*math.cos(a), y+.34*r*math.sin(a), .885*h), (x+.86*r*math.cos(a), y+.86*r*math.sin(a), .85*h), .03, SUN_GLOW)
        spun(((.94*r, .86*h), (r, .86*h+.12*r), (.9*r, .86*h+.4*r), (.56*r, .86*h+.68*r), (.16*r, .86*h+.78*r)), x, y, cap, n)
        halo(x, y, .86*h+.03*r, .98*r, .035, GLOW, n=n)
        for a, q, z, s in ((-.8, .62, .62, .15), (-1.8, .8, .5, .13), (.15, .8, .5, .13), (-.75, .95, .27, .1), (.95, .6, .64, .12), (-2.6, .6, .64, .12), (-1.35, .97, .24, .08), (-.2, .97, .24, .08), (2.4, .2, .77, .12)):
            ball(s*r, (x+q*r*math.cos(a), y+q*r*math.sin(a), .86*h+z*r), "#FFF8EA", scale=(1, 1, .55))
    giant(-.2, .24, .72, 1.5, "#F0503C")
    giant(.58, .36, .38, .98, AMBER_CAP, 16)
    giant(.5, -.5, .34, .66, "#F0503C", 16)
    b.arch(-.2, -.02, .14, .36, .5, SHELL_D, .16)
    b.arch(-.2, -.11, .14, .26, .4, GLOW, .03)
    # Spores of light, a basket that hovers.
    for u, v, z in ((.2, -.1, .9), (-.72, -.36, .74), (.86, -.1, .84), (-.5, -.56, 1.0)):
        ball(.05, (u, v, z), GLOW)
    halo(-.42, -.6, .2, .16, .03, GLOW, n=14)
    trug(-.42, -.6, .26, .2, ("#F0503C", AMBER_CAP, "#FBEED3"))
    small_tree(-.84, .1, .1, .6)


# ---- The weaver -------------------------------------------------------------------------------

CLOTH = ("#D6452F", "#FFF1CB", "#2F9084", "#F2C14E", "#FFF1CB", "#4A78B5")


def cloth(p, q, w, n=8, colors=CLOTH, t=.035, side=False):
    """A striped web between two points, `w` wide."""
    v = b.Vector(q)-b.Vector(p)
    for i in range(n):
        a = b.Vector(p)+v*(i/n)
        m = a+v*(.5/n)
        o = box((w, t, v.length/n+.004), m, colors[i % len(colors)])
        o.rotation_euler = v.to_track_quat("Z", "Y").to_euler() if abs(v.x)+abs(v.y) > 1e-3 else (0, 0, math.pi/2 if side else 0)


def loom(x, y, z, w, h, wood=b.wood, done=.58, colors=CLOTH, roller=b.light):
    """An upright loom that faces the front, its web half woven."""
    for s in (-1, 1):
        box((.09, .11, h), (x+s*w/2, y, z+h/2), wood)
        box((.1, .42, .07), (x+s*w/2, y, z+.035), wood)
    for zz in (.16, h-.08):
        cyl(.06, w+.2, (x, y, z+zz), roller, 9, (0, 90, 0))
    box((w-.1, .02, h-.2), (x, y+.01, z+h/2), "#F1E0BD")
    n = 9
    for i in range(6):
        k = -w/2+.09+(w-.18)*i/5
        box((.02, .015, h*(1-done)-.1), (x+k, y-.01, z+h*done+(h*(1-done)-.1)/2), "#B98D55")
    lo, hi = z+.2, z+h*done
    for i in range(n):
        box((w-.1, .05, (hi-lo)/n+.003), (x, y-.01, lo+(hi-lo)*(i+.5)/n), colors[i % len(colors)])
    with b.moving("shuttle", (x, y, hi+.06), b.ACROSS):
        box((w+.12, .1, .07), (x, y-.03, hi+.06), wood)


def reeds(x, y, z=0., s=1., n=7):
    """Bulrushes in a bound sheaf."""
    for i, (u, v) in enumerate(around(n, .05*s, .4)):
        h = (.86+.12*math.sin(i*2.3))*s
        beam((x+u, y+v, z), (x+u*3.2, y+v*3.2, z+h), .035*s, ("#8DB650", "#A8C256", "#6FA443")[i % 3])
        if i % 2 == 0:
            cyl(.042*s, .2*s, (x+u*3.2, y+v*3.2, z+h), "#8A5228", 7)
    cyl(.12*s, .07*s, (x, y, z+.3*s), "#C8472F", 8)


def spool(x, y, z, r, h, color, ends=b.light):
    cyl(r, .05, (x, y, z+.025), ends, 12)
    cyl(r*.78, h-.08, (x, y, z+h/2), color, 12)
    cyl(r, .05, (x, y, z+h-.025), ends, 12)


def weave_2():
    """A great loom in front of a log hut whose roof is striped cloth, a basket as tall as a man."""
    paving()
    x, y = .16, .56
    for k in range(4):
        z = .16+.17*k
        cyl(.085, 1.46, (x, y+.34, z), (LOG, "#A56E3A")[k % 2], 7, (0, 90, 0))
        cyl(.085, 1.46, (x, y-.34, z), ("#A56E3A", LOG)[k % 2], 7, (0, 90, 0))
        for u in (-.62, .62):
            cyl(.085, .86, (x+u, y, z+.08), (LOG, "#A56E3A")[k % 2], 7, (90, 0, 0))
    box((1.2, .62, .6), (x, y, .4), LOG_D)
    c.mesh([(x+.6, y-.36, .76), (x+.6, y+.36, .76), (x+.6, y, 1.4)], [(0, 1, 2)], "#E8BE82")
    beam((x+.62, y, .74), (x+.62, y, 1.44), .07, b.wood)
    # The roof: strips of cloth over a ridge pole, their ends hang free.
    n = 9
    for i in range(n):
        u = x-.84+1.68*(i+.5)/n
        col = CLOTH[i % 2] if i % 4 else CLOTH[2]
        for s in (-1, 1):
            c.mesh([(u-.093, y+s*q, z+dz) for dz in (0, .035) for q, z in ((0, 1.5), (.3, 1.04), (.52, .84))]+[(u+.093, y+s*q, z+dz) for dz in (0, .035) for q, z in ((0, 1.5), (.3, 1.04), (.52, .84))],
                   [f if s < 0 else f[::-1] for f in ((3, 4, 10, 9), (4, 5, 11, 10), (6, 7, 1, 0), (7, 8, 2, 1), (5, 2, 8, 11), (9, 10, 7, 6), (10, 11, 8, 7), (0, 1, 4, 3), (1, 2, 5, 4))], col)
    cyl(.055, 1.9, (x-.02, y, 1.55), b.dark, 8, (0, 90, 0))
    for u in (-.78, .8):
        for s in (-1, 1):
            beam((x+u, y+s*.06, 1.48), (x+u, y-s*.1, 1.76), .05, b.wood)
    loom(-.4, -.12, .06, .98, 1.5, LOG_D)
    basket(.5, -.46, .06, .42, .52, rows=5, n=18, yarn=True)
    basket(-.12, -.76, .06, .2, .24, rows=3, n=12)
    reeds(.86, -.16, .06, .95)
    reeds(-.82, -.6, .06, .85)


def weave_3():
    """A stone house with a slate porch, bright webs hang from its gallery."""
    paving(b.slate, h=.1)
    x = -.1
    b.wall("stone", (1.5, .62, 1.42), (x, .58, .81), "stone")
    # A half-hipped roof that runs down over the gallery.
    lean_roof(x-.86, x+.86, .62, 2.06, -.06, 1.5, 4, 8, SLATE)
    b.prism([(x-.75, 1.5), (x+.75, 1.5), (x+.75, 1.52), (x-.75, 1.52)], .58, .62, "#A69F92")
    c.mesh([(x+.75, .27, 1.5), (x+.75, .89, 1.5), (x+.75, .89, 1.82), (x+.75, .62, 2.02), (x-.75, .27, 1.5), (x-.75, .89, 1.5), (x-.75, .89, 1.82), (x-.75, .62, 2.02)],
           [(0, 1, 2, 3), (7, 6, 5, 4), (1, 5, 6, 2)], "#C6C1AE")
    box((1.76, .5, .07), (x, .8, 1.9), SLATE[2], (-38, 0, 0))
    cyl(.075, 1.78, (x, .62, 2.12), SLATE[0], 8, (0, 90, 0))
    # The gallery and its webs.
    box((1.62, .36, .07), (x, .12, .9), b.light)
    for u in (-.78, -.26, .26, .78):
        box((.075, .075, 1.42), (x+u, -.02, .8), b.wood)
    beam((x-.78, -.04, 1.2), (x+.78, -.04, 1.2), .06, b.light)
    for i, u in enumerate((-.52, .0, .52)):
        cloth((x+u, -.09, .5+.06*(i % 2)), (x+u, -.09, 1.2), .38, 7, CLOTH[i:]+CLOTH[:i])
    b.window(x+.755, .58, .6, .24, .32, side=True, shutters="#425779", style="stone")
    b.window(x+.755, .58, 1.22, .22, .28, side=True, shutters="#425779", style="stone")
    stone_chimney(-.66, .72, 1.5, 2.36, .26)
    basket(.46, -.58, .1, .4, .5, rows=5, n=18, yarn=True)
    basket(-.14, -.72, .1, .22, .26, rows=3, n=12)
    reeds(-.76, -.56, .1, .95)


def weave_4():
    """The steam weaving shed: a brick hall that wears its basket on the roof; a web rolls out of the door."""
    paving(b.slate, h=.1)
    x, y = -.04, .34
    b.wall("brick", (1.62, 1.1, 1.12), (x, y, .66), "brick")
    for z in (.16, 1.24):
        box((1.7, 1.18, .08), (x, y, z), b.pale)
    box((1.56, 1.04, .06), (x, y, 1.27), CLAY[1])
    # A crown of brick teeth round the flat roof.
    for i in range(8):
        box((.13, .1, .13), (x-.76+.217*i, y-.55, 1.34), BRICKS[i % 2])
    for i in range(5):
        box((.1, .13, .13), (x+.8, y-.32+.21*i, 1.34), BRICKS[i % 2])

    def lights():
        b.arch(0, 0, 0, .34, .74, b.pale, .07)
        b.arch(0, -.03, .03, .25, .66, "#FFDE86", .05)
        box((.03, .03, .62), (0, -.06, .35), IRON)
        box((.25, .03, .03), (0, -.06, .36), IRON)
    put(lights, x-.6, y-.555, .3)
    put(lights, x+.6, y-.555, .3)
    for v in (-.22, .26):
        put(lights, x+.815, y+v, .3, 90)
    b.arch(x, y-.56, .1, .72, .92, b.pale, .1)
    b.arch(x, y-.6, .1, .58, .82, "#3A2A2E", .06)
    # The web comes over a roller and winds up in front.
    cloth((x, y-1.0, .34), (x, y-.62, .74), .48, 8)
    for u in (-.32, .32):
        box((.07, .16, .4), (x+u, y-1.06, .28), IRON)
    with b.moving("roller", (x, y-1.06, .4), b.ACROSS):
        cyl(.15, .5, (x, y-1.06, .4), CLOTH[0], 12, (0, 90, 0))
        for u in (-.16, .0, .16):
            cyl(.156, .07, (x+u, y-1.06, .4), CLOTH[1 if u else 3], 12, (0, 90, 0))
        cyl(.05, .74, (x, y-1.06, .4), GOLD, 8, (0, 90, 0))
    basket(x+.12, y, 1.3, .52, .6, rows=5, n=18, yarn=True)
    for i in range(3):
        cone(.15-.01*i, .14-.01*i, .3, (-.72, .74, 1.42+.3*i), BRICKS[i % 2], 10)
    cone(.12, .18, .12, (-.72, .74, 2.22), b.pale, 10)
    reeds(.78, -.6, .1, .85)
    spool(-.72, -.58, .1, .14, .36, CLOTH[2])
    spool(-.46, -.72, .1, .12, .28, CLOTH[0])


def weave_5():
    """The weavers' house: a white shop with a swept copper roof, webs in its windows and a lit basket."""
    paving(b.pale, h=.1)
    x, y = -.14, .28
    box((1.3, 1.16, 1.36), (x, y, .78), WHITE)
    for z in (.16, .84, 1.46):
        box((1.38, 1.24, .07), (x, y, z), "#E9D6AE")
    # The roof sweeps up like a tent to a gold ball.
    prof = ((1.62, 1.46), (1.1, .96), (.72, .6), (.4, .34), (.1, .1))
    for k, ((w0, d0), (w1, d1)) in enumerate(zip(prof, prof[1:])):
        hip(x, y, 1.5+(0, .16, .36, .66)[k], w0, d0, (.16, .2, .3, .4)[k], [COPPER[1+k % 2]], 1, (w1, d1))
    ball(.09, (x, y, 2.6), GOLD)
    for sx, sy in ((-1, -1), (1, -1), (1, 1)):
        ball(.06, (x+sx*.82, y+sy*.74, 1.46), "#FFDC76")
    # Show windows, a web in each.
    for u, first in ((-.36, 0), (.36, 2)):
        box((.52, .06, .56), (x+u, y-.58, .48), GOLD)
        box((.45, .07, .49), (x+u, y-.585, .48), "#FFDE86")
        cloth((x+u, y-.64, .28), (x+u, y-.64, .68), .28, 6, CLOTH[first:]+CLOTH[:first])
    b.entrance(x, y-.6, .1, .22, .54, "#7A2F4B")
    for i in range(9):
        box((.146, .3, .05), (x-.584+.146*i, y-.72, .84), CLOTH[1] if i % 2 else COPPER[1], (22, 0, 0))
    for v in (-.24, .26):
        b.window(x+.655, y+v, .5, .3, .4, side=True, style="brick")
        b.window(x+.655, y+v, 1.14, .24, .34, side=True, flowers=True, style="brick")
    for u in (-.36, 0, .36):
        b.window(x+u, y-.585, 1.14, .24, .34, style="brick")
    # The basket on its lit plinth, spools of thread.
    cyl(.36, .12, (.6, -.56, .16), WHITE, 18)
    cyl(.38, .04, (.6, -.56, .23), GOLD, 18)
    bulbs([(.6+.39*math.cos(a), -.56+.39*math.sin(a), .23) for a in [-2.4+.5*i for i in range(7)]], .04)
    basket(.6, -.56, .25, .36, .46, rows=5, n=18, yarn=True)
    for i, (u, v, h) in enumerate(((-.72, -.6, .44), (-.42, -.72, .34), (-.84, -.84, .3))):
        spool(u, v, .1, .15, h, CLOTH[(i*2) % 6], GOLD)


def weave_6():
    """The house is a basket: walls of woven cedar round a glass studio, a garden under the handle."""
    soft_box((1.92, 1.92, .1), (0, 0, .05), "#D8D3C6", .03)
    x, y, r = -.08, .12, .82
    basket(x, y, .1, r, .98, CEDAR[0], "#A06A38", 22, 6, False, .72, WHITE, dark_in="leaf")
    # A ring of glass lets the light in.
    cyl(r*.905, .15, (x, y, .5), GLASS, 22)
    for i in range(22):
        a = i*tau/22
        if -2.7 < (a+math.pi) % tau-math.pi < 1.4:
            box((.03, .03, .16), (x+r*.915*math.cos(a), y+r*.915*math.sin(a), .5), WHITE)
    # The way in.
    b.arch(x, y-r*.84, .1, .62, .78, WHITE, .3)
    b.arch(x, y-r*.84-.14, .1, .5, .68, GLASS, .05)
    box((.03, .03, .62), (x, y-r*.84-.17, .42), WHITE)
    # The garden and the handle over it.
    small_tree(x-.3, y+.22, 1.06, 1.1)
    small_tree(x+.42, y+.16, 1.06, .7)
    for i, (u, v) in enumerate(around(9, r*.76, .3)):
        ball(.095, (x+u, y+v, 1.12), ("leaf_light", "leaf", "flower_pink", "hedge", "flower_yellow")[i % 5])
    pts = [(x+r*1.0*math.cos(t)*.7071, y+r*1.0*math.cos(t)*.7071, 1.08+.98*math.sin(t)) for t in [math.pi*i/12 for i in range(13)]]
    for i, (p, q) in enumerate(zip(pts, pts[1:])):
        beam(p, q, .13, (CEDAR[0], "#A06A38")[i % 2])
    # Webs dry on a white rail.
    for u in (-.86, -.3):
        box((.05, .05, .66), (u, -.84, .42), WHITE)
    box((.62, .06, .06), (-.58, -.84, .74), WHITE)
    cloth((-.58, -.85, .28), (-.58, -.85, .73), .44, 7)
    for i, (u, v, h) in enumerate(((.5, -.8, .34), (.76, -.66, .44))):
        spool(u, v, .1, .14, h, (COMPOSITE, ROBOT)[i], WHITE)


def weave_7():
    """A basket of light: bright threads rise from three spools and weave it in the air."""
    spun(((.96, 0), (.98, .05), (.9, .11), (.62, .15)), 0, 0, SHELL_D, 24)
    halo(0, 0, .135, .8, .035, GLOW)
    x, y, z = -.04, .1, .86
    spun(((.34, .14), (.2, .3), (.14, .5), (.3, .74), (.46, .84)), x, y, SHELL, 18)
    basket(x, y, z, .68, .66, SHELL, "#F2C98A", 20, 5, False, .7, SUN_GLOW, dark_in="leaf")
    halo(x, y, z+.33, .69, .04, GLOW, n=22)
    # The handle is a hoop of light with a white spine.
    pts = lambda r: [(x+r*math.cos(t)*.7071, y+r*math.cos(t)*.7071, z+.66+r*1.05*math.sin(t)) for t in [math.pi*i/12 for i in range(13)]]
    for p, q in zip(pts(.68), pts(.68)[1:]):
        beam(p, q, .1, SHELL)
    for p, q in zip(pts(.6), pts(.6)[1:]):
        beam(p, q, .035, GLOW)
    small_tree(x-.1, y+.16, z+.62, .85)
    for i, (u, v) in enumerate(around(7, .5, .5)):
        ball(.09, (x+u, y+v, z+.7), ("leaf_light", "flower_pink", "leaf", "flower_yellow")[i % 4])
    # Spools and their threads.
    for i, (u, v, col) in enumerate(((-.62, -.44, "#F0503C"), (.0, -.72, SUN_GLOW), (.66, -.34, COMPOSITE))):
        spool(u, v, .16, .17, .42, col, SHELL)
        p = (u, v, .56)
        q = (x+(u-x)*.78, y+(v-y)*.78, z+.1)
        beam(p, q, .035, col)
        beam((u+.05, v, .56), (q[0]+.12, q[1]+.02, q[2]+.04), .025, GLOW)


if __name__ == "__main__":
    generate({
        **{f"woodcutter_lodge_a{i}": (f, 2, n) for i, f, n in ((1, wood_1, 2600), (2, wood_2, 3000), (3, wood_3, 3000), (4, wood_4, 3500),
                                                               (5, wood_5, 3500), (6, wood_6, 3500), (7, wood_7, 3500))},
        **{f"stonecutter_yard_a{i}": (f, 2, n) for i, f, n in ((1, stone_1, 2600), (2, stone_2, 2800), (3, stone_3, 3200), (4, stone_4, 3400),
                                                               (5, stone_5, 3500), (6, stone_6, 3500), (7, stone_7, 3500))},
        **{f"sawmill_a{i}": (f, 2, 3500) for i, f in enumerate((saw_2, saw_3, saw_4, saw_5, saw_6, saw_7), 2)},
        **{f"workshop_a{i}": (f, 2, 3500) for i, f in enumerate((work_2, work_3, work_4, work_5, work_6, work_7), 2)},
        **{f"quarry_a{i}": (f, 2, 3500) for i, f in enumerate((quarry_3, quarry_4, quarry_5, quarry_6, quarry_7), 3)},
        **{f"mine_a{i}": (f, 2, 3500) for i, f in enumerate((mine_4, mine_5, mine_6, mine_7), 4)},
        **{f"water_mill_a{i}": (f, 2, 3500) for i, f in enumerate((mill_3, mill_4, mill_5, mill_6, mill_7), 3)},
        **{f"forager_hut_a{i}": (f, 2, 3500) for i, f in enumerate((forage_2, forage_3, forage_4, forage_5, forage_6, forage_7), 2)},
        **{f"basket_weaver_a{i}": (f, 2, 3500) for i, f in enumerate((weave_2, weave_3, weave_4, weave_5, weave_6, weave_7), 2)},
    })
