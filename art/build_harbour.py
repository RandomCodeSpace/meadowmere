"""The harbour: a ship for each of the seven ages, and the lighthouse on the cliff.

    Blender -b --factory-startup --python art/build_harbour.py [-- ship_a1 lighthouse ...]

Ships lie on the water at z = 0, point to -Y and keep their full size. They turn as they sail, so both sides are
finished. Each has one outline of its own: an awning, a slanted sail, a square sail, wheels, funnels, stiff wings, rings.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agekit import *  # noqa: F401,F403
from build_ages_services import frustum, slab, solid
from build_ages_streets import TRIM, bar, generate_exact, side_shape
from build_ages_work import rock

RED, NAVY = "#C8472F", "#2F4F7C"
LIT, LIT_SIDE = "#FFDE86", "#FFC35B"
SUN = "#20426B"


# ---- Shared pieces -------------------------------------------------------------------------

def hull(half, rings, colors, bow=0., stern=0.):
    """A hull lofted through rings, from the waterline up, over the edge and down to the deck.

    half: (y, half width) from the bow, where the width is 0, to the stern;
    rings: (z, how wide, how long, how much of the rise at bow and stern); colors: one for each strip, then the deck.
    """
    pts = half+[(y, -x) for y, x in reversed(half[1:])]
    n, reach = len(pts), max(abs(y) for y, _ in half)
    rise = lambda y: (bow if y < 0 else stern)*(y/reach)**2
    v = [(x*kx, y*ky, z+rise(y)*up) for z, kx, ky, up in rings for y, x in pts]
    f = [(k*n+i, k*n+(i+1) % n, (k+1)*n+(i+1) % n, (k+1)*n+i) for k in range(len(rings)-1) for i in range(n)]
    f += [tuple(range((len(rings)-1)*n, len(rings)*n))]
    o = c.mesh(v, f+[tuple(reversed(range(n)))], colors[0])
    for col in colors[1:]:
        o.data.materials.append(c.mat(col))
    for i, face in enumerate(o.data.polygons):
        face.material_index = min(i//n, len(colors)-1) if i <= (len(rings)-1)*n else 0
    return o


def sail(a, b_, c_, d, belly, colors, across=4, up=5, upright=False):
    """Cloth between four corners (foot left, foot right, head right, head left), blown out by `belly`; seen from both sides."""
    a, b_, c_, d, out = (b.Vector(q) for q in (a, b_, c_, d, belly))
    v = []
    for j in range(up+1):
        for i in range(across+1):
            s, t = i/across, j/up
            v.append(a*(1-s)*(1-t)+b_*s*(1-t)+c_*s*t+d*(1-s)*t+out*math.sin(math.pi*s)*math.sin(math.pi*(.12+.8*t)))
    w = across+1
    f = [(j*w+i, j*w+i+1, (j+1)*w+i+1, (j+1)*w+i) for j in range(up) for i in range(across)]
    for flip in (False, True):
        o = c.mesh(v, [q[::-1] for q in f] if flip else f, colors[0])
        for col in colors[1:]:
            o.data.materials.append(c.mat(col))
        for k, face in enumerate(o.data.polygons):
            face.material_index = (k % across if upright else k//across) % len(colors)


def pennant(x, y, z, color, s=1., flies=True):
    """A flag that streams aft from the top of its pole; it stays still on a ship with another moving part."""
    def cloth():
        q = [(x, y, z), (x, y+.42*s, z-.09*s), (x, y, z-.2*s)]
        for t in (q, q[::-1]):
            c.mesh(t, [(0, 1, 2)], color)
    if not flies:
        return cloth()
    with b.moving("flag", (x, y, z), b.UP):
        cloth()


def panes(x, y0, y1, z, n, w, h, color=LIT_SIDE):
    """A row of lit windows on both sides of the ship."""
    v, f = [], []
    for s in (-1, 1):
        for i in range(n):
            y, k = y0+(y1-y0)*(i+.5)/n, len(v)
            v += [(s*x, y+s*u*w/2, z+t*h/2) for u, t in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            f.append((k, k+1, k+2, k+3))
    c.mesh(v, f, color)


def tapered(w, y0, y1, nose):
    """The outline of a deck house whose front end is narrower, counter-clockwise."""
    return [(-w*.45, y0), (w*.45, y0), (w, y0+nose), (w, y1), (-w, y1), (-w, y0+nose)]


# ---- Ships ---------------------------------------------------------------------------------

def ship_1():
    """A rowing boat with a straw awning, oars and the day's fish."""
    hull([(-1.0, 0), (-.78, .22), (-.35, .39), (.15, .42), (.62, .35), (.95, .2)],
         ((0, .7, .88, 0), (.17, .96, .98, .6), (.25, 1.04, 1, 1), (.25, .9, .96, 1), (.1, .8, .9, .3)),
         (LOG_D, LOG, LOG_E, LOG_D, "#C58F55"), .2, .14)
    for y in (-.42, -.08):
        box((.72, .13, .04), (0, y, .23), LOG_E)
    # The awning: straw over bent poles.
    for s in (-1, 1):
        for y in (.1, .72):
            cyl(.026, .62, (s*.33, y, .5), b.wood, 5)
    for k in range(3):
        q = .43+.02*(k % 2)
        b.prism([(q*math.cos(math.pi*i/6), .76+q*.62*math.sin(math.pi*i/6)) for i in range(7)], .1+.31*k, .33, STRAW[k+1 if k else 3])
    for s in (-1, 1):
        for i in range(4):
            cone(.06, .02, .15, (s*.42, 0+.27*i, .74), STRAW[i % 3], 4)
    for s in (-1, 1):
        beam((s*.2, -.2, .4), (s*.6, -.46, .1), .035, b.light)
        box((.1, .17, .03), (s*.62, -.47, .08), LOG_E, (0, s*32, 0))
    ball(.12, (.05, -.66, .27), "#C06A3E")
    cyl(.13, .12, (.1, .36, .2), WATTLE_D, 7)
    for u in (-.05, .05):
        ball(.06, (.1+u, .36, .29), "#8FC3DA", scale=(.7, 1.3, .7))
    cyl(.02, .5, (0, .9, .58), b.wood, 5)
    pennant(0, .9, .83, "roof_red", .8)


def ship_2():
    """A small sailing boat: a slanted sail with red bands, and a jib."""
    hull([(-1.2, 0), (-.95, .2), (-.5, .4), (.1, .46), (.7, .4), (1.12, .26)],
         ((0, .7, .88, 0), (.16, .92, .97, .4), (.3, 1.02, 1, 1), (.36, 1.05, 1, 1), (.36, .92, .97, 1), (.2, .84, .92, .4)),
         (LOG_D, LOG, "#A4552E", LOG_E, LOG_D, "#D09A5E"), .24, .12)
    for y in (.15, .62):
        box((.78, .14, .04), (0, y, .32), LOG_E)
    cyl(.042, 1.95, (0, -.25, 1.16), LOG, 7)
    beam((0, -.28, .62), (.24, .98, .7), .05, LOG_E)
    beam((0, -.28, 1.75), (.14, .6, 2.28), .045, LOG_E)
    sail((.01, -.24, .64), (.24, .94, .72), (.14, .58, 2.22), (.01, -.24, 1.74), (.2, 0, 0), (WHITE, WHITE, "#D8553F"), 4, 6)
    sail((0, -1.12, .62), (.04, -.32, .62), (0, -.27, 1.72), (0, -.29, 1.7), (.1, 0, 0), ("#F4DDAA",), 3, 4)
    beam((0, -1.16, .56), (0, -.26, 2.0), .016, STRAW[0])
    b.barrel(-.14, .4, .1, .2)
    ball(.1, (.12, -.62, .32), STRAW[1])
    beam((0, 1.08, .56), (0, 1.17, .06), .05, LOG_D)
    beam((0, 1.1, .54), (-.03, .8, .58), .035, LOG_D)
    pennant(0, -.25, 2.13, "roof_red", .9)


def ship_3():
    """A cog: a high round hull, a castle at each end, one great square sail."""
    hull([(-1.45, 0), (-1.2, .27), (-.65, .52), (.1, .58), (.85, .5), (1.32, .32)],
         ((0, .66, .86, 0), (.16, .86, .93, .2), (.32, .97, .97, .5), (.48, 1.02, 1, .9), (.56, 1.04, 1, 1), (.56, .93, .97, 1), (.4, .88, .95, .6)),
         ("#6E4826", "#8E5B2F", "#A56E3A", "#8E5B2F", LOG_E, LOG_D, "#C99A5B"), .3, .26)
    # Castles with blue and pale shields.
    for y, w, d, z in ((-1.06, .5, .46, .74), (.98, .74, .6, .74)):
        frustum(0, y, z-.1, (w*.8, d*.86), (w, d), .16, LOG_D)
        bar((w+.05, d+.05, .06), (0, y, z+.08), LOG_E)
        for s in (-1, 1):
            for i in range(3):
                bar((.04, d*.24, .13), (s*(w/2), y+(i-1)*d*.36, z+.17), (NAVY, b.pale)[i % 2])
        e = -1 if y < 0 else 1
        for i in range(3):
            bar((w*.24, .04, .13), ((i-1)*w*.36, y+e*d/2, z+.17), (NAVY, b.pale)[i % 2])
    cyl(.055, 2.1, (0, -.02, 1.45), LOG, 7)
    beam((-.62, -.1, 2.12), (.62, -.1, 2.12), .055, LOG_E)
    sail((-.5, -.2, .98), (.5, -.2, .98), (.58, -.1, 2.1), (-.58, -.1, 2.1), (0, -.3, 0), ("#3C6796", WHITE, WHITE, "#3C6796", WHITE, WHITE, "#3C6796"), 7, 4, True)
    cone(.1, .15, .15, (0, -.02, 2.42), LOG_E, 7)
    for s in (-1, 1):
        beam((s*.5, .35, .62), (0, -.0, 2.3), .016, STRAW[0])
    b.barrel(.22, .42, .11, .42)
    box((.24, .22, .2), (-.2, .38, .52), "#C08447")
    beam((0, 1.33, .74), (0, 1.38, .06), .06, LOG_D)
    pennant(0, -.02, 2.62, RED, 1.05)
    cyl(.02, .2, (0, -.02, 2.55), b.wood, 5)


def ship_4():
    """A paddle steamer: red wheels at its sides, a tall funnel, two white decks."""
    hull([(-1.62, 0), (-1.3, .2), (-.75, .36), (.2, .4), (1.05, .36), (1.5, .2)],
         ((0, .78, .93, 0), (.14, .94, .98, .3), (.34, 1.02, 1, 1), (.39, 1.05, 1, 1), (.36, .96, .98, 1)),
         ("#A8483A", IRON, GOLD, GOLD, "#C98F54"), .16, .1)
    slab(tapered(.31, -.86, 1.02, .16), .34, .66, WHITE)
    panes(.313, -.66, -.2, .51, 3, .1, .16)
    panes(.313, .54, .98, .51, 3, .1, .16)
    slab(tapered(.38, -1.0, 1.16, .2), .66, .7, COPPER[1])
    slab(tapered(.24, -.6, .72, .12), .7, .97, WHITE)
    panes(.243, -.46, .7, .84, 7, .1, .13)
    slab(tapered(.31, -.72, .84, .16), .97, 1.01, COPPER[1])
    # The wheelhouse and the funnel.
    box((.32, .28, .24), (0, -.42, 1.13), WHITE)
    c.mesh([(-.13, -.563, 1.1), (.13, -.563, 1.1), (.13, -.563, 1.21), (-.13, -.563, 1.21)], [(0, 1, 2, 3)], LIT)
    panes(.163, -.52, -.32, 1.155, 1, .17, .11)
    frustum(0, -.42, 1.25, (.42, .38), (.08, .06), .12, COPPER[2])
    cyl(.115, .8, (0, .08, 1.4), IRON, 9)
    cyl(.12, .14, (0, .08, 1.58), RED, 9)
    cone(.12, .165, .09, (0, .08, 1.83), GOLD, 9)
    cyl(.12, .012, (0, .08, 1.88), IRON, 9)
    # Wheels in white arches.
    WY, WZ, R = .2, .37, .35
    for s in (-1, 1):
        arc = lambda q: [(WY+q*math.cos(math.pi*i/6), WZ+.03+q*math.sin(math.pi*i/6)) for i in range(7)]
        side_shape(arc(.44)+arc(.37)[::-1], s*.38, s*.62, WHITE)
    with b.moving("paddle", (0, WY, WZ), b.ACROSS):
        for s in (-1, 1):
            cyl(.23, .05, (s*.5, WY, WZ), GOLD, 8, (0, 90, 0))
            for i in range(8):
                a = i*tau/8
                box((.17, .05, .16), (s*.5, WY+R*.76*math.sin(a), WZ+R*.76*math.cos(a)), RED, (-math.degrees(a), 0, 0))
    cyl(.02, .5, (0, 1.36, .66), b.wood, 5)
    pennant(0, 1.36, .92, RED, .85, False)


def ship_5():
    """A white liner: three decks of lit windows, two copper funnels, a chain of lights."""
    hull([(-1.74, 0), (-1.4, .22), (-.8, .44), (.2, .5), (1.15, .43), (1.62, .22)],
         ((0, .8, .92, 0), (.12, .9, .96, .2), (.5, 1.02, 1, 1), (.55, 1.05, 1, 1), (.52, .97, .98, 1)),
         (COPPER[0], WHITE, GOLD, GOLD, "#D9A067"), .2, .1)
    panes(.487, -.62, .92, .35, 9, .09, .09)
    for w, y0, y1, z, n in ((.38, -.98, 1.18, .52, 10), (.32, -.72, .98, .82, 8), (.25, -.46, .5, 1.12, 5)):
        slab(tapered(w, y0, y1, .2), z, z+.26, WHITE)
        slab(tapered(w+.05, y0-.06, y1+.08, .22), z+.26, z+.3, TRIM)
        panes(w+.003, y0+.22, y1-.04, z+.14, n, .1, .13)
        q = w*.36
        c.mesh([(-q, y0-.003, z+.08), (q, y0-.003, z+.08), (q, y0-.003, z+.2), (-q, y0-.003, z+.2)], [(0, 1, 2, 3)], LIT)
    for y in (-.05, .39):
        cone(.14, .125, .46, (0, y, 1.62), COPPER[2], 9)
        cyl(.143, .08, (0, y, 1.7), GOLD, 9)
        cyl(.13, .05, (0, y, 1.86), IRON, 9)
    # Lifeboats, masts, lights from mast to mast.
    for s in (-1, 1):
        side_shape([(.57, .98), (.62, .9), (.86, .9), (.91, .98)], s*.35-.05, s*.35+.05, "#E8724C")
    for y, z, h in ((-1.2, .6, 1.2), (1.34, .56, .9)):
        cyl(.022, h, (0, y, z+h/2), WHITE, 5)
    top = [(0, -1.2, 1.8), (0, -.6, 1.86), (0, -.05, 1.97), (0, .39, 1.97), (0, .9, 1.7), (0, 1.34, 1.46)]
    for p, q in zip(top, top[1:]):
        m = tuple((u+v)/2-(.05 if k == 2 else 0) for k, (u, v) in enumerate(zip(p, q)))
        cone(.05, .035, .09, m, "#FFF0B8", 4)
        beam(p, q, .012, GOLD)
    pennant(0, 1.34, 1.42, RED, .85)


def ship_6():
    """A white electric ferry: a hall of glass, sun panels, a garden deck and two stiff sails."""
    hull([(-1.62, 0), (-1.4, .26), (-1.0, .46), (-.2, .56), (1.0, .56), (1.55, .48)],
         ((0, .84, .95, 0), (.14, .94, .98, .3), (.26, .98, 1, .7), (.4, 1.02, 1, 1), (.38, .97, .98, 1)),
         (WHITE, "#2F9D86", WHITE, WHITE, CEDAR[0]), .12, 0)
    slab(tapered(.46, -1.08, .86, .3), .38, .5, WHITE)
    slab(tapered(.45, -1.05, .84, .3), .5, .74, GLASS)
    for s in (-1, 1):
        for i in range(6):
            box((.03, .035, .26), (s*.45, -.7+.3*i, .62), WHITE)
    slab(tapered(.53, -1.2, .96, .34), .74, .81, WHITE)
    # The bridge.
    slab(tapered(.24, -.86, -.42, .1), .81, 1.0, GLASS)
    slab(tapered(.3, -.94, -.36, .12), 1.0, 1.05, CEDAR[0])
    for y in (.12, .62):
        for s in (-1, 1):
            box((.36, .4, .03), (s*.27, y, .84), SUN, (0, s*6, 0))
            for u in (-.09, .09):
                c.mesh([(s*.27+u-.007, y-.2, .862-u*s*.105), (s*.27+u+.007, y-.2, .862-u*s*.105), (s*.27+u+.007, y+.2, .862-u*s*.105), (s*.27+u-.007, y+.2, .862-u*s*.105)], [(0, 1, 2, 3)], "#7FA8D6")
    # Sails like upright wings.
    for y, h in ((-.18, 1.62), (.38, 1.36)):
        cyl(.035, .2, (0, y+.1, .88), IRON, 6)
        z = .94
        side_shape([(y-.12, z), (y+.4, z), (y+.42, z+h*.55), (y+.32, z+h), (y+.1, z+h), (y-.08, z+h*.6)], -.028, .028, WHITE)
        for s in (-1, 1):
            q = [(s*.032, y+.0, z+.1), (s*.032, y+.33, z+.1), (s*.032, y+.34, z+h*.55), (s*.032, y+.27, z+h*.86), (s*.032, y+.13, z+h*.86), (s*.032, y+.02, z+h*.58)]
            c.mesh(q if s > 0 else q[::-1], [tuple(range(6))], "#53BFA8")
    # The garden at the stern.
    bar((.84, .13, .12), (0, 1.42, .44), WHITE)
    for i in range(5):
        ball(.09, (-.32+.16*i, 1.42, .54), ("leaf", "leaf_light", "hedge")[i % 3])
    for s in (-1, 1):
        ball(.05, (s*.16, 1.38, .64), ("flower_pink", "flower_yellow")[s > 0])
        bar((.3, .1, .1), (s*.26, 1.12, .43), WHITE)
    small_tree(0, 1.16, .38, .95)


def light_track(rx, ry, z, t, color, n=16):
    """A long ring of light that lies level, flat on top."""
    v = [(q*math.cos(i*tau/n)*(rx+d)/rx, q*math.sin(i*tau/n)*(ry+d)/rx, z+h) for i in range(n) for q, d, h in ((rx, -t, 0), (rx, 0, t*.7), (rx, t, 0))]
    c.mesh(v, [(3*i+k, 3*i+k+1, 3*((i+1) % n)+k+1, 3*((i+1) % n)+k) for i in range(n) for k in range(2)], color)


def ship_7():
    """A garden that sails: a white hull held above the water by rings of light, a dome and a sail like a petal."""
    z = .34
    hull([(-1.6, 0), (-1.3, .24), (-.75, .46), (.1, .55), (.95, .46), (1.45, .24)],
         ((z, .3, .6, 0), (z+.14, .76, .86, .3), (z+.27, .96, .97, .8), (z+.32, 1.0, 1, .9), (z+.4, 1.02, 1, 1), (z+.4, .9, .96, 1), (z+.32, .87, .94, .8)),
         (SHELL_D, SHELL, GLOW, SHELL, SHELL, SHELL_D, "#A6D48C"), .34, .26)
    # The round hall: a white foot, a glass dome with ribs, a warm light on top.
    y, z0 = -.28, z+.34
    spun(((.38, z0), (.4, z0+.12)), 0, y, SHELL, 12)
    spun(((.36, z0+.12), (.34, z0+.3), (.22, z0+.46), (.05, z0+.52)), 0, y, GLASS_L, 12)
    for i in range(5):
        a = i*tau/5-.2
        pts = [(q*math.cos(a), y+q*math.sin(a), h) for q, h in ((.375, z0+.12), (.345, z0+.32), (.2, z0+.49))]
        for p, q in zip(pts, pts[1:]):
            beam(p, q, .03, SHELL)
    ball(.06, (0, y, z0+.56), SUN_GLOW)
    # The sail: a tall petal, bowed, with a vein of light.
    n = 6
    line = [(0, .42+.34*math.sin(math.pi*t*.62), z0+1.55*t) for t in [i/n for i in range(n+1)]]
    wide = [.12, .56, .8, .84, .72, .46, .06]
    v = [(s*w*.5, py+.07*abs(s), pz) for (_, py, pz), w in zip(line, wide) for s in (-1, 0, 1)]
    f = [(3*i+k, 3*i+k+1, 3*i+k+4, 3*i+k+3) for i in range(n) for k in range(2)]
    for q in (f, [t[::-1] for t in f]):
        c.mesh(v, q, SHELL if q is f else SHELL_D)
    for p, q in zip(line, line[1:]):
        beam(p, q, .04, GLOW)
    # Trees and flowers fore and aft.
    small_tree(0, 1.0, z0+.05, 1.0)
    for i, (x, y) in enumerate(((-.2, .72), (.22, .78), (.0, -1.0), (-.12, -.84), (.13, -.86))):
        ball(.095, (x, y, z0+.07), ("leaf", "leaf_light", "flower_pink", "flower_yellow", "leaf")[i])
    # A long ring of light on the water, and a wide one that turns above it.
    light_track(.62, 1.72, .02, .05, GLOW)
    with b.moving("rings", (0, 0, .2), b.UP):
        light_track(.6, .6, .19, .045, SUN_GLOW, 14)
        for x, y in around(2, .6):
            ball(.07, (x, y, .2), SUN_GLOW)


# ---- The lighthouse --------------------------------------------------------------------------

def lighthouse():
    """A red and white tower on rocks, with a lamp room that glows and the keeper's little house."""
    n = 10
    for x, y, w, d, h, seed in ((.0, .0, 2.0, 1.94, .32, 1), (-.58, -.56, .74, .7, .42, 3)):
        rock(x, y, 0, w, d, h, seed)
    x, y = -.14, .12
    r = lambda z: .3+.24*(1-z/3.5)**1.6
    zs = [.3, .92, 1.52, 2.1, 2.66, 3.2]
    for i, (z0, z1) in enumerate(zip(zs, zs[1:])):
        cone(r(z0), r(z1), z1-z0, (x, y, (z0+z1)/2), (RED, WHITE)[(i+1) % 2], n)
    # The gallery and the lamp room.
    cone(.32, .48, .12, (x, y, 3.25), WHITE, n)
    cyl(.5, .05, (x, y, 3.33), IRON, n)
    v = [(x+.48*math.cos(i*tau/8), y+.48*math.sin(i*tau/8), 3.56) for i in range(8)]
    for i in range(8):
        beam(v[i], v[(i+1) % 8], .03, IRON)
        if i in (0, 5, 6):
            box((.03, .03, .22), (*v[i][:2], 3.45), IRON)
    cyl(.25, .48, (x, y, 3.59), LIT, 8)
    for i in (0, 5, 6, 7):
        a = i*tau/8
        beam((x+.25*math.cos(a), y+.25*math.sin(a), 3.35), (x+.25*math.cos(a), y+.25*math.sin(a), 3.83), .035, WHITE)
    cone(.38, .06, .36, (x, y, 4.0), RED, 8)
    ball(.08, (x, y, 4.21), GOLD)
    cone(.02, .005, .36, (x, y, 4.42), IRON, 3)
    # The keeper's house with a door to the front, lit windows up the stair.
    box((.6, .56, .44), (.46, -.34, .42), WHITE)
    c.gable_roof(.74, .7, .3, (.46, -.34, .63), RED, "y")
    box((.17, .03, .28), (.38, -.625, .4), NAVY)
    box((.03, .18, .18), (.76, -.34, .46), LIT_SIDE)
    for z, side in ((1.24, 0), (1.84, 1), (2.42, 0)):
        q = r(z)
        if side:
            box((.05, .15, .22), (x+q, y, z), LIT_SIDE)
        else:
            box((.15, .05, .22), (x, y-q, z), LIT)


if __name__ == "__main__":
    generate_exact({f"ship_a{i}": (f, (1.2, 3.5), 900) for i, f in enumerate((ship_1, ship_2, ship_3, ship_4, ship_5, ship_6, ship_7), 1)})
    generate({"lighthouse": (lighthouse, 2, 700)})
