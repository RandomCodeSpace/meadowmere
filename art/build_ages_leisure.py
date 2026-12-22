"""The church, the bandstand and the fair of the later ages.

    Blender -b --factory-startup --python art/build_ages_leisure.py [-- chapel_a3 ...]

In the first two ages they are as build_buildings.py makes them. Then each has three more looks: `_a3` for the Town and
the Steam Town, `_a5` for the Electric City, `_a6` for the Green and the Sky City (LOOK_SHARED in src/sim/looks.ts).
What tells them apart stays the same in every age: the church has a wine-red roof, a bell under an indigo cap and a
round window like a flower, and no sign of any religion; the bandstand a red roof with gold seams over a round stage;
the fair stripes of red and white: a tent, then a merry-go-round, a big wheel and flying chairs.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agekit import *  # noqa: F401,F403
from agekit import generate

INDIGO = "#434975"
WINE = ("#8E3E49", "#A04A54", "#B05860", "#7C3340")
REDS = ("#F57054", "cloth_red")
FAIR = "#C9324B"
BULB, PANE, PANE_S = "#FFF0B8", "#FFDE86", "#FFC35B"
CREAM = "#FFF0D2"


def at(r, a, z):
    return (r*math.cos(a), r*math.sin(a), z)


def flower_window(y, z, r, rim, side=False, petals=8):
    """The church's round window: petals of coloured and of lit glass, on the front."""
    for k, (q, d, col) in enumerate(((1.18, 0, rim), (1, .035, INDIGO))):
        cyl(r*q, .07, (0, y-d, z), col, 18, (90, 0, 0))
    for i in range(petals):
        a = tau*i/petals
        o = cyl(r*.24, .03, (r*.6*math.sin(a), y-.078, z+r*.6*math.cos(a)), BULB if i % 2 else "flower_pink", 8, (90, math.degrees(a), 0))
        o.scale.y = 1.5
    cyl(r*.25, .04, (0, y-.09, z), GOLD, 10, (90, 0, 0))


def tall_light(x, y, z, w, h, rim, side=False):
    """A tall window with a round head and coloured glass, on the front or on the right-hand side."""
    before = set(b.parts())
    b.arch(0, 0, z-.05, w+.12, h+.1, rim, .05)
    b.arch(0, -.03, z, w, h, PANE_S, .03)
    for i, (dx, dz) in enumerate(((-.25, .16), (.25, .3), (-.25, .47), (.25, .62))):
        box((w*.4, .02, h*.12), (dx*w, -.05, z+h*dz), ("water", "flower_pink")[i % 2])
    box((w+.18, .12, .05), (0, -.03, z-.06), rim)
    new = later(before)
    if side:
        b.turn(new, math.pi/2)
    for o in new:
        o.location.x += x
        o.location.y += y


def bed(x, y, w, d):
    """Flowers along a wall."""
    n = max(2, round(max(w, d)/.17))
    for i in range(n):
        u = (i+.5)/n-.5
        px, py = (x+u*w, y) if w >= d else (x, y+u*d)
        ball(.1, (px, py, .15), ("#7FA847", "#648E3C", "#A6C65C")[i % 3])
        ball(.05, (px, py-.03, .25), ("flower_purple", "flower_white")[i % 2])


# ---- The church ---------------------------------------------------------------------------------------

def chapel_3():
    """A stone house with a tower over its door, a steep roof and a clear bell."""
    box((1.9, 2.8, .12), (0, 0, .06), b.slate)
    b.wall("stone", (1.36, 1.86, 1.12), (0, .4, .68), "stone")
    box((1.46, 1.96, .07), (0, .4, 1.25), "#E9E1CD")
    # Slates of burnt red clay in courses, each a little over the one below.
    y0, y1, top, eave = -.62, 1.4, 2.15, 1.2
    b.prism([(-.7, eave), (.7, eave), (0, top)], .4, 1.8, "#E9E1CD")
    slope = math.degrees(math.atan2(top-eave, .86))
    for s in (-1, 1):
        for i in range(6):
            f = (i+.5)/6
            for j in range(8 if s > 0 else 1):
                n = 8 if s > 0 else 1
                box((.225, (y1-y0)/n-1.7*b.JOINT[0], .05), (s*(.9-.9*f), y0+(y1-y0)*(j+.5)/n, eave-.02+(top-eave+.04)*f+.05+.008*i), WINE[(i*3+j*5) % 4], (0, s*slope, 0))
    box((.12, y1-y0+.06, .1), (0, (y0+y1)/2, top+.09), "#7C3340")
    for y in (-.1, .45, 1.0):
        tall_light(.69, y, .48, .26, .6, "#D7CDB5", True)
        box((.16, .13, .86), (.75, y+.28, .5), "#C6C1AE")
        box((.2, .17, .06), (.75, y+.28, .95), "#E9E1CD")
    # The tower.
    b.wall("stone", (.94, .8, 2.0), (0, -.72, 1.12), "stone")
    for z in (1.02, 2.12):
        box((1.06, .92, .08), (0, -.72, z), "#E9E1CD")
    flower_window(-1.13, 1.55, .3, "#D7CDB5")
    for sx in (-1, 1):
        for sy in (-1, 1):
            box((.13, .13, .56), (sx*.36, -.72+sy*.3, 2.42), "#E9E1CD")
            box((.17, .17, .7), (sx*.43, -.72+sy*.36, .46), "#C6C1AE")
    box((.98, .84, .08), (0, -.72, 2.72), "#E9E1CD")
    beam((-.34, -.72, 2.64), (.34, -.72, 2.64), .07, LOG_D)
    b.bell(0, -.72, 2.2)
    c.mesh([(-.56, -1.2, 2.75), (.56, -1.2, 2.75), (.56, -.24, 2.75), (-.56, -.24, 2.75), (0, -.72, 3.45)],
           [(3, 2, 1, 0), (0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)], INDIGO)
    ball(.075, (0, -.72, 3.48), GOLD)
    b.arch(0, -1.13, .12, .56, .78, "#E9E1CD", .1)
    b.entrance(0, -1.16, .12, .44, .68, "#984A37")
    steps(0, -1.2, 2, .7)
    for s in (-1, 1):
        b.lamp(s*.4, -1.2, .82)
    bed(.86, .45, .1, 1.6)
    b.shrub(-.72, -1.1, .2)
    b.shrub(.74, -1.12, .2)


def chapel_5():
    """A bright hall under a round copper roof; the bell hangs in a stepped crown over a great flower of light."""
    box((1.9, 2.84, .1), (0, 0, .05), "#E9D6AE")
    box((1.5, 2.2, 1.0), (0, .24, .6), CREAM)
    for z in (.16, 1.08):
        box((1.58, 2.28, .07), (0, .24, z), "#E9D6AE")
    arc = [(.77*math.cos(i*math.pi/12), 1.1+.74*math.sin(i*math.pi/12)) for i in range(13)]
    b.prism(arc, .26, 2.14, WINE[1])
    # Folded seams and gold ribs over the barrel.
    for k in range(5):
        y = -.72+.49*k
        for (x0, z0), (x1, z1) in zip(arc, arc[1:]):
            beam((x0*1.01, y, z0+.005), (x1*1.01, y, z1+.005), .06, GOLD if k % 2 == 0 else WINE[2])
    for y in (-.48, .02, .5, .99):
        tall_light(.755, y, .36, .24, .62, "#E9D6AE", True)
    # The front climbs in steps to the bell.
    for w, h, z in ((1.7, 1.5, .85), (1.3, .42, 1.8), (.9, .36, 2.18)):
        box((w, .3, h), (0, -.98, z), CREAM)
        box((w+.08, .38, .06), (0, -.98, z+h/2), GOLD)
    for s in (-1, 1):
        box((.13, .1, 1.5), (s*.72, -1.16, .85), "#E9D6AE")
        box((.15, .24, .62), (s*.33, -.98, 2.68), CREAM)
    b.arch(0, -.98, 2.9, .86, .44, INDIGO, .36)
    b.bell(0, -1.0, 2.42)
    ball(.08, (0, -.98, 3.4), GOLD)
    flower_window(-1.15, 1.5, .36, GOLD)
    for i in range(16):
        a = tau*(i+.5)/16
        ball(.032, (.48*math.sin(a), -1.17, 1.5+.48*math.cos(a)), "#FFD65A")
    b.arch(0, -1.14, .1, .62, .8, "#E9D6AE", .1)
    b.entrance(0, -1.17, .1, .5, .7, "#7A2F4B")
    steps(0, -1.2, 2, .86)
    for s in (-1, 1):
        cyl(.026, .66, (s*.78, -1.32, .4), IRON, 6)
        ball(.095, (s*.78, -1.32, .78), BULB)
    bed(.88, .24, .1, 2.0)


def chapel_6():
    """Ribs of pale wood carry a roof that comes down to the grass; the bell hangs free before a wall of glass."""
    soft_box((1.9, 2.84, .08), (0, 0, .04), "#D8D3C6", .03)
    y0, y1 = -.86, 1.3
    out = lambda t: (.84*(1-t)**.62, .1+2.15*t)  # the curve of a leaf
    n = 7
    # Shingles of warm red over the ribs, a strip of sky along the ridge.
    for s in (-1, 1):
        for i in range(n):
            (xa, za), (xb, zb) = out(i/n), out((i+1)/n)
            m = 5
            for j in range(m):
                u, w = y0+(y1-y0)*j/m, y0+(y1-y0)*(j+1)/m
                lift = .012*(i % 2)
                q = [(s*(xa+lift+.02), u, za-.03), (s*(xa+lift+.02), w, za-.03), (s*(xb+lift), w, zb), (s*(xb+lift), u, zb)]
                tone = GLASS if s > 0 and (i, j) in ((2, 0), (2, 2), (3, 2), (2, 4), (3, 4), (3, 0)) else WINE[(i*3+j*5+(s > 0)) % 4] if i < n-1 else "#C9707A"
                c.mesh(q, [(0, 1, 2, 3) if s > 0 else (3, 2, 1, 0)], tone)
    for y in (y0-.02, y1+.02):
        for s in (-1, 1):
            p = [out(i/8) for i in range(9)]
            for (xa, za), (xb, zb) in zip(p, p[1:]):
                beam((s*(xa+.03), y, za-.02), (s*(xb+.03), y, zb), .09, CEDAR[0])
    # The front of glass with the flower in it.
    front = [(-x*.96, z) for x, z in (out(i/8) for i in range(9))]+[(x*.96, z) for x, z in (out(i/8) for i in reversed(range(9)))]
    c.mesh([(x, y0+.07, z) for x, z in front], [tuple(reversed(range(len(front))))], LIT_GLASS)
    for x in (-.4, .4):
        beam((x, y0+.04, .1), (x, y0+.04, 1.62), .04, CEDAR[1])
    flower_window(y0+.05, 1.32, .33, WHITE)
    b.arch(0, y0+.03, .08, .5, .74, WHITE, .08)
    b.entrance(0, y0, .08, .4, .64, CEDAR[1])
    # The bell in a ring of its own, under an indigo leaf.
    for s in (-1, 1):
        beam((s*.3-.56, -1.18, .06), (s*.2-.56, -1.18, 1.0), .06, WHITE)
    c.mesh([(-.96, -1.34, .96), (-.16, -1.34, .96), (-.16, -1.02, .96), (-.96, -1.02, .96), (-.56, -1.18, 1.2)],
           [(3, 2, 1, 0), (0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)], INDIGO)
    b.bell(-.56, -1.18, .52)
    for x, y in ((.04, -1.12), (.16, -1.32)):
        soft_box((.2, .2, .05), (x, y, .1), SUN_GLOW, .02)
    for x, y in ((.62, -1.1), (.78, -1.26)):
        ball(.13, (x, y, .16), "#7FA847")
    bed(.9, .3, .1, 1.7)


# ---- The bandstand ------------------------------------------------------------------------------------

def drum(x, y, z):
    cyl(.17, .25, (x, y, z+.125), "cloth_red", 10)
    for h in (.02, .23):
        cyl(.18, .045, (x, y, z+h), GOLD, 10)
    cyl(.155, .02, (x, y, z+.26), WHITE, 10)


def horn_(x, y, z, turn=0.):
    """A brass horn on its stand."""
    cyl(.02, .36, (x, y, z+.18), b.dark, 6)
    d = b.Vector((math.sin(turn), -math.cos(turn), .55)).normalized()
    p = b.Vector((x, y, z+.4))
    beam(p-d*.18, p+d*.12, .045, GOLD)
    o = cone(.035, .12, .15, tuple(p+d*.18), GOLD, 10)
    o.rotation_euler = d.to_track_quat("Z", "Y").to_euler()


def red_roof(n, rings, turn=0., seam=.04):
    """Panels in two reds with gold seams, through the (radius, height) of `rings` from the eaves up."""
    for i in range(n):
        a, e = turn+tau*i/n, turn+tau*(i+1)/n
        v = [at(r, t, z) for r, z in rings for t in (a, e)]
        c.mesh(v, [(2*k, 2*k+1, 2*k+3, 2*k+2) for k in range(len(rings)-1)], REDS[i % 2])
        for (r0, z0), (r1, z1) in zip(rings, rings[1:]):
            beam(at(r0, a, z0), at(r1, a, z1), seam, GOLD)


def bandstand_3():
    """Cast iron on a base of cut stone, with a roof like a bell and a little lantern on top."""
    turn = math.pi/8
    for r, z, h, col in ((.99, .06, .12, b.slate), (.92, .19, .16, "#C6C1AE"), (.96, .29, .05, "#E9E1CD"), (.9, .325, .03, b.light)):
        cyl(r, h, (0, 0, z), col, 8, (0, 0, 22.5))
    for i in range(3):
        box((.7, .36-.1*i, .1), (0, -.94+.05*i, .05+.1*i), b.pale)
    for i in range(8):
        a, e = turn+tau*i/8, turn+tau*(i+1)/8
        x, y, _ = at(.82, a, 0)
        cyl(.038, 1.06, (x, y, .86), IRON, 8)
        cyl(.07, .08, (x, y, .37), GOLD, 8)
        cyl(.062, .05, (x, y, 1.3), GOLD, 8)
        # Curls of iron under the eaves.
        for f in (.2, .8):
            beam(at(.82, a if f < .5 else e, 1.12), at(.79, a+(e-a)*f, 1.36), .032, IRON)
        if i != 5:
            for z in (.42, .68):
                beam(at(.82, a, z), at(.82, e, z), .035, IRON)
            for j in range(1, 5):
                p = at(.8, a+(e-a)*j/5, .55)
                box((.022, .022, .26), p, IRON)
        if i % 2 == 0:
            b.lamp(*at(.84, (a+e)/2, 1.16))
    cyl(.95, .06, (0, 0, 1.4), "#E9E1CD", 8, (0, 0, 22.5))
    red_roof(8, ((1.05, 1.42), (.8, 1.56), (.5, 1.74), (.3, 2.0)), turn)
    cyl(.3, .06, (0, 0, 2.02), GOLD, 8, (0, 0, 22.5))
    cyl(.2, .2, (0, 0, 2.14), PANE, 8, (0, 0, 22.5))
    for i in range(8):
        x, y, _ = at(.21, turn+tau*i/8, 0)
        box((.03, .03, .2), (x, y, 2.14), IRON)
    cone(.29, .04, .2, (0, 0, 2.34), "cloth_red", 8, (0, 0, 22.5))
    flag(0, 0, 2.42, .34, "cloth_red", .8)
    drum(.26, .2, .34)
    horn_(-.24, .05, .34, -.5)


def bandstand_5():
    """A shell that throws the music to the listeners, its ribs set with bulbs."""
    for r, z, h, col in ((.98, .05, .1, "#E9D6AE"), (.9, .16, .14, CREAM), (.94, .25, .05, GOLD), (.88, .29, .03, "#D9A25F")):
        cyl(r, h, (0, 0, z), col, 24)
    for i in range(2):
        box((.8, .3-.12*i, .1), (0, -.93+.06*i, .05+.1*i), "#E9D6AE")
    # Five arches one behind the other, smaller to the back: open to the front.
    steps_ = 5
    ring = lambda k: (.92-.13*k, -.28+.24*k, 1.62-.2*k)  # half its width, where it stands, how high
    m = 12
    for k in range(steps_):
        w, y, h = ring(k)
        w2, y2, h2 = ring(k+1)
        arc = lambda w, h, y: [(w*math.cos(math.pi*i/m), y, .3+h*math.sin(math.pi*i/m)) for i in range(m+1)]
        p, q, r = arc(w, h, y), arc(w*.985, h*.985, y+.24), arc(w2, h2, y2)
        for i in range(m):
            c.mesh([p[i], p[i+1], q[i+1], q[i]], [(3, 2, 1, 0)], REDS[i % 2])        # the roof outside
            c.mesh([p[i], p[i+1], r[i+1], r[i]], [(0, 1, 2, 3)], ("#FFE2B4", "#FFD08C")[k % 2])  # the shell inside
        for a_, b_ in zip(p, p[1:]):
            beam((a_[0], y-.01, a_[2]), (b_[0], y-.01, b_[2]), .05 if k else .085, GOLD)
        if k % 2 == 0:
            for i in range(1, m):
                x, _, z = p[i]
                ball(.036, (x*1.0, y-.05, z), "#FFD65A")
    w, y, h = ring(steps_)
    c.mesh([(w*math.cos(math.pi*i/m), y, .3+h*math.sin(math.pi*i/m)) for i in range(m+1)], [tuple(range(m+1))], PANE)
    # A microphone, the drum and a piano.
    cyl(.018, .42, (0, -.5, .5), IRON, 6)
    ball(.05, (0, -.5, .74), IRON)
    drum(-.4, -.1, .3)
    box((.42, .24, .3), (.36, -.08, .5), "#4B3426")
    box((.4, .1, .03), (.36, -.22, .56), WHITE)
    for s in (-1, 1):
        cyl(.1, .12, (s*.82, -.66, .3), "#7FA847", 8)
        ball(.12, (s*.82, -.66, .42), "flower_pink")


def bandstand_6():
    """A white stage under a flower of red petals that float over one slim stem."""
    for r, z, h, col in ((.98, .04, .08, "#D8D3C6"), (.9, .14, .14, WHITE), (.8, .225, .03, CEDAR[0])):
        cyl(r, h, (0, 0, z), col, 24)
    halo(0, 0, .2, .93, .03, SUN_GLOW)
    box((.6, .3, .08), (0, -.9, .1), WHITE)
    for i in range(20):
        a = tau*i/20
        if abs(a-tau*.75) < .5:
            continue
        ball(.085, at(.95, a, .16), ("#7FA847", "#A6C65C", "#648E3C")[i % 3])
        if i % 2:
            ball(.045, at(.97, a, .25), ("flower_pink", "flower_yellow")[i//2 % 2])
    spun(((.1, .22), (.06, .5), (.05, 1.1), (.09, 1.45), (.2, 1.6)), 0, .34, WHITE, 12)
    # Petals: each a bent leaf, high at the tip, with a gold vein.
    n = 9
    for i in range(n):
        a = tau*i/n+.2
        w = tau/n*.62
        z0 = 1.52+.05*(i % 2)
        mid = [(.12, z0+.02), (.5, z0+.02), (.86, z0+.12), (1.02, z0+.27)]
        wide = (.25, 1.0, .82, .0)
        v = []
        for (r, z), k in zip(mid, wide):
            v += [at(r, a-w*k, z+.05*k), at(r, a, z), at(r, a+w*k, z+.05*k)]
        v = [(x, y+.34*(1-min(1, math.hypot(x, y)/.6)), z) for x, y, z in v]
        f = [(3*k+j, 3*k+j+1, 3*k+j+4, 3*k+j+3) for k in range(3) for j in range(2)]
        c.mesh(v, [q[::-1] for q in f], REDS[i % 2])
        c.mesh([(x, y, z-.02) for x, y, z in v], f, "#FFD9B8")
        for k in range(3):
            beam(v[3*k+1], v[3*k+4], .03, GOLD)
    ball(.17, (0, .3, 1.66), BULB, 2)
    for i in range(3):
        b_ = -math.pi/2+(i-1)*.9
        cyl(.012, .5, at(.5, b_, 1.32), WHITE, 5)
        ball(.055, at(.5, b_, 1.05), BULB)
    drum(.36, -.02, .24)
    horn_(-.36, -.05, .24, -.4)


# ---- The fair -------------------------------------------------------------------------------------------

def stripes(n, rings, x=0., y=0., drop=.1, colors=(FAIR, WHITE)):
    """A striped canopy through the (radius, height) of `rings` from the eaves up, with a scalloped edge."""
    p = lambda r, a, z: (x+r*math.cos(a), y+r*math.sin(a), z)
    for i in range(n):
        a, e = tau*i/n, tau*(i+1)/n
        v = [p(r, t, z) for r, z in rings for t in (a, e)]
        c.mesh(v, [(2*k, 2*k+1, 2*k+3, 2*k+2) for k in range(len(rings)-1)], colors[i % 2])
        r, z = rings[0]
        c.mesh([p(r, a, z), p(r, e, z), p(r*1.005, e, z-drop*.6), p(r*1.005, (a+e)/2, z-drop*1.3), p(r*1.005, a, z-drop*.6)], [(4, 3, 2, 1, 0)], colors[(i+1) % 2])


def pony(x, y, z, turn, col, saddle):
    """A wooden horse on its pole; it looks along `turn`."""
    before = set(b.parts())
    box((.26, .1, .12), (0, 0, 0), col)
    box((.09, .08, .2), (.13, 0, .1), col, (0, 24, 0))
    box((.15, .07, .075), (.21, 0, .19), col, (0, 18, 0))
    box((.05, .04, .18), (.085, 0, .13), GOLD, (0, 24, 0))
    box((.1, .115, .05), (-.01, 0, .06), saddle)
    for dx, lean in ((.1, -35), (-.1, 30)):
        for s in (-1, 1):
            box((.035, .03, .15), (dx+math.copysign(.03, dx), s*.03, -.1), col, (0, lean, 0))
    box((.03, .04, .14), (-.15, 0, 0), GOLD, (0, 25, 0))
    new = later(before)
    b.turn(new, turn)
    for o in new:
        o.location += b.Vector((x, y, z))
    cyl(.014, .84, (x, y, z+.1), GOLD, 5)


def festival_tent_3():
    """A merry-go-round: wooden horses under a striped roof, a band of mirrors and lamps, a brass organ in the middle."""
    for r, z, h, col in ((.98, .05, .1, "#7A4A2A"), (.94, .12, .05, GOLD)):
        cyl(r, h, (0, 0, z), col, 20)
    box((.5, .24, .08), (0, -.95, .04), b.light)
    cyl(.26, 1.2, (0, 0, .75), "#1D6568", 10)
    with b.moving("rings", (0, 0, .15), b.UP):
        cyl(.88, .04, (0, 0, .16), "#D9A25F", 20)
        for i in range(10):
            a = tau*(i+.5)/10
            box((.13, .02, .5), at(.275, a, .8), (PANE, "#A8DCEB")[i % 2], (0, 0, math.degrees(a)+90))
        for i in range(7):
            a = tau*i/7+.35
            x, y, z = at(.62, a, .5+.09*math.sin(i*2.4))
            pony(x, y, z, a+math.pi/2, ("#FFFBF0", "#B4693C", "#8C97A6", "#E9C48A")[i % 4], ("#328382", FAIR, "#E0A53A")[i % 3])
    for i in range(12):
        a = tau*(i+.5)/12
        box((.44, .03, .16), at(.86, a, 1.28), ("#1D6568", "#FFF0D2")[i % 2], (0, 0, math.degrees(a)+90))
        ball(.032, at(.895, a+tau/24, 1.28), "#FFDC76")
    stripes(16, ((.98, 1.36), (.62, 1.56), (.3, 1.82), (.07, 2.12)))
    cone(.13, .05, .1, (0, 0, 2.14), GOLD, 10)
    ball(.055, (0, 0, 2.2), GOLD)
    flag(0, 0, 2.16, .34, "#1D6568", .8)


def festival_tent_5():
    """A big wheel full of bulbs, with a striped booth at its foot."""
    box((1.86, 1.86, .06), (0, 0, .03), "#E9D6AE")
    zc, R, y = 1.42, 1.02, .28
    for s in (-1, 1):
        for dx in (-.56, .56):
            beam((dx, y+s*.24, .06), (0, y+s*.2, zc), .07, WHITE)
        beam((-.33, y+s*.225, .62), (.33, y+s*.225, .62), .045, GOLD)
    cyl(.1, .56, (0, y, zc), GOLD, 12, (90, 0, 0))
    n = 8
    with b.moving("gear", (0, y, zc), (0, -1, 0)):
        for s in (-1, 1):
            ys = y+s*.13
            ring = [(R*.9*math.cos(tau*i/16), ys, zc+R*.9*math.sin(tau*i/16)) for i in range(16)]
            for i in range(16):
                beam(ring[i], ring[(i+1) % 16], .04, FAIR)
                if s < 0:
                    ball(.034, (ring[i][0], ys-.035, ring[i][2]), "#FFD65A")
            for i in range(n):
                a = tau*i/n
                beam((0, ys, zc), (R*.9*math.cos(a), ys, zc+R*.9*math.sin(a)), .026, WHITE)
        # The cabins are round, so that they may turn with the wheel.
        for i in range(n):
            a = tau*(i+.5)/n
            x, z = R*.9*math.cos(a), zc+R*.9*math.sin(a)
            cyl(.14, .24, (x, y, z), (FAIR, WHITE)[i % 2], 10, (90, 0, 0))
            cyl(.085, .26, (x, y, z), PANE, 10, (90, 0, 0))
    ball(.09, (0, y-.3, zc), "#FFD65A")
    # The booth.
    cyl(.27, .42, (-.52, -.56, .27), CREAM, 10)
    box((.32, .03, .16), (-.52, -.82, .36), "#4B3426")
    stripes(10, ((.4, .56), (.2, .74), (.03, .9)), -.52, -.56, .07)
    ball(.045, (-.52, -.56, .92), GOLD)
    # Steps up to the cabins, and a rail with lamps.
    box((.62, .3, .16), (.32, -.12, .12), "#D9A25F")
    for x in (.0, .42, .84):
        cyl(.018, .4, (x, -.72, .24), IRON, 5)
        ball(.05, (x, -.72, .47), BULB)
    beam((0, -.72, .34), (.84, -.72, .34), .022, IRON)
    for dx, dy, col in ((-.05, 0, FAIR), (.05, .02, "#FFD65A"), (0, -.05, "#5BB8E8")):
        ball(.075, (.74+dx, -.42+dy, .72+abs(dx)), col)
        beam((.74, -.42, .3), (.74+dx, -.42+dy, .66), .012, IRON)


def festival_tent_6():
    """Flying chairs: seats that swing out round a white mast, under a striped cap that floats."""
    for r, z, h, col in ((.96, .03, .06, "#D8D3C6"), (.86, .08, .05, WHITE)):
        cyl(r, h, (0, 0, z), col, 24)
    halo(0, 0, .12, .84, .028, SUN_GLOW)
    for i in range(14):
        a = tau*i/14
        if abs(a-tau*.75) > .4:
            ball(.08, at(.93, a, .1), ("#7FA847", "#A6C65C", "#648E3C")[i % 3])
    spun(((.3, .1), (.17, .3), (.12, .8), (.14, 1.4), (.22, 1.6)), 0, 0, WHITE, 14)
    for z in (.5, .82, 1.14):
        halo(0, 0, z, .17, .022, SUN_GLOW, n=14)
    with b.moving("rings", (0, 0, 1.6), b.UP):
        stripes(16, ((.8, 1.66), (.56, 1.8), (.28, 1.94), (.06, 2.02)))
        cyl(.78, .05, (0, 0, 1.63), CREAM, 16)
        for i in range(8):
            a = tau*i/8
            ball(.04, at(.7, a+tau/16, 1.6), BULB)
            p, q = b.Vector(at(.62, a, 1.6)), b.Vector(at(.9, a, .78))
            t = b.Vector((-math.sin(a), math.cos(a), 0))
            for s in (-1, 1):
                beam(p+t*.05*s, q+t*.08*s, .012, IRON)
            deg = math.degrees(a)
            col = (FAIR, "#5BB8E8", "#F2C14E", "#6FCF97")[i % 4]
            box((.15, .17, .035), tuple(q), col, (0, -18, deg))
            box((.03, .17, .15), tuple(q+b.Vector((-math.cos(a), -math.sin(a), 0))*-.075+b.Vector((0, 0, .08))), col, (0, -18, deg))
    spun(((.09, 2.0), (.12, 2.1), (.02, 2.3)), 0, 0, GOLD, 12)
    ball(.06, (0, 0, 2.33), BULB)


if __name__ == "__main__":
    here = globals()
    generate({f"{kind}_a{age}": (here[f"{kind}_{age}"], size, most) for kind, size, most in (("chapel", (2, 3), 3500), ("bandstand", 2, 3500), ("festival_tent", 2, 3000)) for age in (3, 5, 6)})
