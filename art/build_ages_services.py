"""Markets, wells, taverns, bakeries, windmills, clock towers and caravan stops of the seven ages.

    Blender -b --factory-startup --python art/build_ages_services.py [-- market_a1 well_a4 ...]

The sign each kind keeps through every age: the market its big basket of fruit, the well its open blue water, the
tavern a foaming mug, the bakery a golden loaf (and honey-yellow stripes, where the market has red ones), the windmill
its wheel of sails, the clock tower its dial, the caravan stop a yellow arrow and a vehicle at the kerb.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agekit import *  # noqa: F401,F403

RED, CREAM, BLUE, YELLOW = "#DE4B3C", "#FFF3D6", "#3F86C6", "#F5BE3D"
APPLE, ORANGE, LEMON, LIME, PLUM = "#E2412F", "#F58A24", "#FBD43C", "#86C93F", "#8B56B5"
FRUIT = (APPLE, LEMON, LIME, ORANGE, PLUM)
WATER, WATER_L, FOAM = "#3FA4DE", "#8AD6F5", "#E4F8FF"


# ---- Pieces the services share -------------------------------------------------------------

def solid(verts, faces, color):
    """A closed shape whose faces need not be wound with care."""
    o = c.mesh(verts, faces, color)
    bm = c.bmesh.new()
    bm.from_mesh(o.data)
    c.bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    return o


def slab(points, z0, z1, color):
    """A flat shape with the outline `points`, seen from above and counter-clockwise."""
    n = len(points)
    return c.mesh([(x, y, z) for z in (z0, z1) for x, y in points],
                  [tuple(reversed(range(n))), tuple(range(n, 2*n))]+[(i, (i+1) % n, n+(i+1) % n, n+i) for i in range(n)], color)


def pipe(points, radius, color, n=7):
    """A smooth bent tube through `points`; `radius` is one number, or one for each point."""
    p = [b.Vector(q) for q in points]
    rr = radius if isinstance(radius, (list, tuple)) else [radius]*len(p)
    v, up = [], None
    for i, q in enumerate(p):
        way = (p[min(i+1, len(p)-1)]-p[max(i-1, 0)]).normalized()
        up = way.orthogonal().normalized() if up is None else (up-way*up.dot(way)).normalized()
        side = way.cross(up)
        v += [q+(up*math.cos(k*tau/n)+side*math.sin(k*tau/n))*rr[i] for k in range(n)]
    f = [(i*n+k, i*n+(k+1) % n, (i+1)*n+(k+1) % n, (i+1)*n+k) for i in range(len(p)-1) for k in range(n)]
    return c.shade_smooth(c.mesh(v, [tuple(reversed(range(n))), *f, tuple(range(len(v)-n, len(v)))], color))


def big_basket(x, y, z, s=1., handle=True):
    """The market's sign: a round basket heaped with fruit."""
    spun(((.2*s, z), (.29*s, z+.1*s), (.33*s, z+.24*s)), x, y, "#B9762F", 12, False)
    cyl(.302*s, .035*s, (x, y, z+.12*s), "#E9B45F", 12)
    cyl(.36*s, .065*s, (x, y, z+.24*s), "#E9B45F", 12)
    for i, (dx, dy) in enumerate(around(6, .215*s, .5)):
        ball(.135*s, (x+dx, y+dy, z+.32*s), (APPLE, LEMON, LIME, APPLE, ORANGE, PLUM)[i])
    ball(.17*s, (x, y, z+.44*s), ORANGE)
    c.mesh([(x, y, z+.6*s), (x+.1*s, y-.07*s, z+.68*s), (x+.2*s, y-.02*s, z+.64*s), (x+.1*s, y+.06*s, z+.62*s)], [(0, 1, 2, 3), (3, 2, 1, 0)], "leaf")
    if handle:
        p = [(x+.245*s*math.cos(a), y+.245*s*math.cos(a), z+.26*s+.56*s*math.sin(a)) for a in [i*math.pi/7 for i in range(8)]]
        pipe(p, .034*s, "#8E5A28", 6)


def heap(x, y, z, color, w=.3, d=.26, r=.075, top=True):
    """Fruit in rows, a few more on top."""
    nx, ny = max(2, round(w/(r*1.7))), max(2, round(d/(r*1.7)))
    for i in range(nx):
        for j in range(ny):
            ball(r, (x+(i-(nx-1)/2)*r*1.65, y+(j-(ny-1)/2)*r*1.65, z), color)
    if top:
        for i in range(nx-1):
            ball(r, (x+(i-(nx-2)/2)*r*1.65, y, z+r*1.05), color)


def crate(x, y, z, color, w=.34, d=.3, h=.15, wood="#C08447", r=.075, tilt=0):
    box((w, d, h), (x, y, z+h/2), wood, (tilt, 0, 0))
    box((w+.02, d+.02, .035), (x, y, z+h-.01), LOG_E, (tilt, 0, 0))
    heap(x, y, z+h+.03, color, w-.04, d-.04, r)


def stall_front(x, y, z, w, h, colors, side=False, wood=LOG):
    """A counter with fruit in bins and a plank front."""
    size = lambda a, d, v: (d, a, v) if side else (a, d, v)
    at = lambda u, d, v: (x+d, y+u, z+v) if side else (x+u, y-d, z+v)
    box(size(w, .34, h), at(0, 0, h/2), wood)
    box(size(w+.05, .39, .045), at(0, 0, h), LOG_E)
    n = len(colors)
    for i, col in enumerate(colors):
        u = w*((i+.5)/n-.5)
        for a in (-1, 1):
            for d in (-.085, .085):
                ball(.078, at(u+a*w/n*.23, d, h+.07), col)
        ball(.08, at(u, 0, h+.15), col)
        if i:
            box(size(.025, .37, .1), at(w*(i/n-.5), 0, h+.05), LOG_D)


def marquee(x, y, z, r, h, colors, n=16, corners=4, drop=.12):
    """A peaked cloth roof in stripes that run up to the point; `corners` gives its plan."""
    def rim(k, rr):
        a = tau*k/n-math.pi/2
        if corners == 4:
            m = max(abs(math.cos(a)), abs(math.sin(a)))
            return x+rr*math.cos(a)/m, y+rr*math.sin(a)/m
        return x+rr*math.cos(a), y+rr*math.sin(a)
    for q in range(2):
        v, f = [], []
        for i in range(q, n, 2):
            a, e = i-.5 if corners == 4 and n % 8 else i, i+1-.5 if corners == 4 and n % 8 else i+1
            k = len(v)
            for t, zz in ((r, z), (r*.45, z+h*.42)):
                v += [(*rim(a, t), zz), (*rim(e, t), zz)]
            v += [(x, y, z+h), (*rim(a, r*1.01), z-drop), (*rim(e, r*1.01), z-drop), (x, y, z+.01)]
            mx, my = (v[k+5][0]+v[k+6][0])/2, (v[k+5][1]+v[k+6][1])/2
            v.append((mx, my, z-drop*1.5))
            f += [(k, k+1, k+3, k+2), (k+2, k+3, k+4), (k+5, k+8, k+6, k+1, k), (k+1, k, k+7), (k, k+1, k+6, k+8, k+5)]
        c.mesh(v, f, colors[q])
    ball(.05, (x, y, z+h+.02), GOLD)


def awning(x, y, z, w, out, drop, n=5, colors=(RED, CREAM), side=False, hem=.085):
    """A striped cloth that slopes away from a wall, with a scalloped hem. (x, y, z) is its middle at the wall."""
    at = lambda u, d, v: (x+d, y+u, z+v) if side else (x+u, y-d, z+v)
    for q in range(2):
        v, f = [], []
        for i in range(q, n, 2):
            u0, u1 = w*(i/n-.5), w*((i+1)/n-.5)
            k = len(v)
            v += [at(u0, 0, 0), at(u1, 0, 0), at(u1, out, -drop), at(u0, out, -drop), at(u1, out, -drop-hem), at((u0+u1)/2, out, -drop-hem*1.5), at(u0, out, -drop-hem)]
            f += [(k, k+3, k+2, k+1), (k+3, k+6, k+5, k+4, k+2), (k, k+1, k+2, k+3), (k+3, k+2, k+4, k+5, k+6)]
        c.mesh(v, f, colors[q])


def rounded(w, d, r, grow=0., n=8):
    """The outline of a house whose corner towards the player is round. Points from the front left on."""
    w, d, r = w+grow, d+grow, r+grow
    p = [(-w, -d)]+[(w-r+r*math.sin(i*tau/4/n), -d+r-r*math.cos(i*tau/4/n)) for i in range(n+1)]
    return p+[(w, d), (-w, d)]


def drop_sign(x, y, z, s, color=WATER, side=False):
    """A plain drop of water, on the front or on the right-hand side."""
    p = [(0, .62*s)]+[(.36*s*math.cos(a)*1., .36*s*math.sin(a)) for a in [math.radians(q) for q in (28, -5, -40, -90, -140, -175, -208)]]
    at = lambda u, d, v: (x+d, y+u, z+v) if side else (x+u, y-d, z+v)
    n = len(p)
    solid([at(u, d, v) for d in (0, .035) for u, v in p], [tuple(range(n)), tuple(range(n, 2*n))]+[(i, (i+1) % n, n+(i+1) % n, n+i) for i in range(n)], color)


def ring_wall(x, y, z, r0, r1, h, color, n=12):
    """A round rim, open in the middle."""
    v = [(x+r*math.cos(i*tau/n), y+r*math.sin(i*tau/n), zz) for r, zz in ((r1, z), (r1, z+h), (r0, z+h), (r0, z)) for i in range(n)]
    return c.mesh(v, [(k*n+i, k*n+(i+1) % n, (k+1)*n+(i+1) % n, (k+1)*n+i) for k in range(3) for i in range(n)], color)


# ---- Markets, two by two ------------------------------------------------------------------

def market_1():
    """Mats and baskets in a ring, a straw sunshade behind."""
    cyl(.95, .05, (0, 0, .025), "#C9AD7C", 18)
    cyl(.6, .02, (0, -.04, .055), "#DCC394", 16)
    big_basket(-.02, -.08, .06, 1.2)
    # Woven mats, each with one kind of goods.
    for i, (a, tint) in enumerate(((-2.75, BLUE), (-2.0, RED), (-1.25, "#2F9A86"), (-.5, YELLOW), (.25, RED))):
        x, y = .73*math.cos(a), .73*math.sin(a)
        rot = math.degrees(a)+90
        box((.44, .34, .03), (x, y, .065), CREAM, (0, 0, rot))
        for k in (-1, 0, 1):
            u = k*.155
            box((.07, .35, .034), (x+u*math.cos(math.radians(rot)), y+u*math.sin(math.radians(rot)), .066), tint, (0, 0, rot))
        if i in (0, 3):
            for dx, dy in ((-.1, .03), (.09, .05), (0, -.08)):
                ball(.1, (x+dx, y+dy, .14), "pumpkin", scale=(1, 1, .8))
                cyl(.018, .06, (x+dx, y+dy, .235), "vine", 5)
        elif i == 1:
            heap(x, y, .14, LIME, .24, .2)
        elif i == 2:
            for dx, dy, s, col in ((-.1, .02, 1, "#C4683B"), (.09, -.04, .85, "#A94F30")):
                cone(.05*s, .1*s, .1*s, (x+dx, y+dy, .08+.05*s), col, 9)
                cone(.1*s, .045*s, .09*s, (x+dx, y+dy, .08+.145*s), col, 9)
                cyl(.06*s, .03*s, (x+dx, y+dy, .08+.2*s), YELLOW, 9)
        else:
            heap(x, y, .14, APPLE, .22, .24)
    # The sunshade: poles and a straw roof that leans back.
    for x, z in ((-.82, 1.06), (.36, 1.06)):
        cyl(.036, z, (x, .28, z/2), b.dark, 6)
        cyl(.036, .8, (x*.97, .84, .4), b.dark, 6)
    beam((-.92, .28, 1.05), (.46, .28, 1.05), .06, LOG)
    for k in range(4):
        box((1.46-.03*k, .24, .085), (-.23, .24+.19*k, 1.14-.085*k), STRAW[(k+1) % 3], (-24, 0, 0))
    for i in range(9):
        cone(.075, .02, .18, (-.88+.163*i, .13, 1.12), STRAW[i % 3], 4)
    cyl(.05, 1.5, (-.23, .26, 1.21), STRAW[3], 7, (0, 90, 0))
    # Under it: a bench of pots and hanging gourds.
    box((.9, .24, .16), (-.23, .6, .13), LOG)
    for i in range(4):
        cone(.06, .1, .15, (-.56+.22*i, .58, .28), ("#C4683B", "#E0A050")[i % 2], 8)
    for i in range(3):
        ball(.062, (-.6+.36*i, .22, .86), (ORANGE, YELLOW, LIME)[i])
        cone(.045, .01, .12, (-.6+.36*i, .22, .94), (ORANGE, YELLOW, LIME)[i], 6)


def market_2():
    """Three wooden stalls under peaked cloths, and a barrow."""
    box((1.86, 1.84, .06), (0, 0, .03), "#B98F5C")
    for i in range(6):
        box((1.88, .02, .012), (0, -.78+.31*i, .062), "#8E6A40")

    def booth(x, y, z, r, h, tint, goods, side=False):
        for sx in (-1, 1):
            for sy in (-1, 1):
                cyl(.04, z, (x+sx*r*.88, y+sy*r*.88, z/2+.05), LOG, 6)
        marquee(x, y, z, r, h, tint)
        stall_front(x+(r*.55 if side else 0), y-(0 if side else r*.55), .06, r*1.72, .32, goods, side)
    booth(-.44, .44, 1.2, .47, .62, (RED, CREAM), (APPLE, LEMON, LIME))
    booth(.5, .46, .86, .42, .48, (CREAM, "#2F9A86"), (ORANGE, PLUM), True)
    booth(-.5, -.46, .72, .39, .42, (YELLOW, CREAM), (LIME, APPLE))
    # The barrow with the big basket.
    box((.5, .62, .07), (.45, -.5, .3), LOG)
    for s in (-1, 1):
        cyl(.17, .05, (.45+s*.29, -.42, .23), b.dark, 10, (0, 90, 0))
        cyl(.12, .06, (.45+s*.29, -.42, .23), LOG_E, 10, (0, 90, 0))
        cyl(.035, .07, (.45+s*.29, -.42, .23), GOLD, 6, (0, 90, 0))
        beam((.45+s*.2, -.2, .32), (.45+s*.2, -.03, .42), .04, LOG_D)
        beam((.45+s*.2, -.76, .3), (.45+s*.2, -.76, .06), .04, LOG_D)
    big_basket(.45, -.5, .33, 1.1)
    b.barrel(-.03, -.84, .11, .06)
    ball(.09, (-.03, -.84, .32), APPLE)


def arch_bay(x, y, z, w, h, rise, top, side=False, color=b.pale, depth=.2):
    """The wall over one arch: from the spring line at z+h up to z+top, open below."""
    at = lambda u, d, v: (x+d, y+u, z+v) if side else (x+u, y-d, z+v)
    n = 8
    p = [(-w/2*math.cos(i*math.pi/n), h+rise*math.sin(i*math.pi/n)) for i in range(n+1)]
    v = [at(u, d, q) for d in (0, -depth) for u, q in p]+[at(u, d, top) for d in (0, -depth) for u, _ in p]
    m = n+1
    f = []
    for i in range(n):
        f += [(i, i+1, 2*m+i+1, 2*m+i), (i, m+i, m+i+1, i+1), (2*m+i, 2*m+i+1, 3*m+i+1, 3*m+i)]
    return c.mesh(v, f, color)


def market_3():
    """A stone market house on open arches, a slate roof and the basket on top."""
    box((1.94, 1.94, .1), (0, 0, .05), b.slate)
    box((1.84, 1.84, .07), (0, 0, .13), "#D7CDB5")
    box((1.16, 1.16, 1.0), (-.14, .14, .66), "#B98A55")  # the shade inside
    stones = ("#D3CBB6", "#C2BBA8", "#E2D9C2", "#CBC3B0")
    w, front = 1.68, .84
    span = w/3
    for side in (False, True):
        for i in range(3):
            u = (i-1)*span
            for out, high, tint, deep in ((0, 1.14, stones[3], .22), (.016, 1.0, "#F3ECDA", .02)):
                at = (front+out, u) if side else (u, -front-out)
                if out:
                    n = 8  # the pale ring of stones round the arch
                    ring = [(rr*math.cos(j*math.pi/n), .72+rr*math.sin(j*math.pi/n)) for rr in (.2, .275) for j in range(n+1)]
                    c.mesh([(at[0], at[1]+q, .1+z) if side else (at[0]+q, at[1], .1+z) for q, z in ring],
                           [(j, n+1+j, n+2+j, j+1) for j in range(n)], tint)
                else:
                    arch_bay(*at, .1, span-.16, .72, .2, high, side, tint, deep)
        for i in range(4):
            if side and i == 0:
                continue
            u = (i-1.5)*span
            u = math.copysign(min(abs(u), front-.09), u)
            x, y = (front-.09, u) if side else (u, -front+.09)
            for q in range(4):
                box((.18, .18, .143), (x, y, .24+.147*q), stones[(q*3+i) % 4])
            box((.23, .23, .07), (x, y, .83), "#F3ECDA")
            box((.23, .23, .1), (x, y, .2), "#F3ECDA")
    box((1.74, 1.74, .08), (0, 0, 1.27), "#F3ECDA")
    # Goods spill out of every arch.
    for i, col in enumerate((APPLE, LEMON, LIME)):
        crate((i-1)*span, -.76, .16, col, .36, .32, .2, r=.08)
    for i, col in enumerate((ORANGE, PLUM, LEMON)):
        crate(.76, (i-1)*span, .16, col, .32, .36, .2, r=.08)
    # The roof in four slate courses, cut off flat for the sign.
    for k in range(4):
        r0, r1 = 1.29-.2*k, 1.29-.2*(k+1)-.03
        cone(r0, r1, .19, (0, 0, 1.38+.155*k), SLATE[(2, 3, 2, 3)[k]], 4, (0, 0, 45))
    for i in range(4):
        a = i*tau/4+tau/8
        beam((1.2*math.cos(a), 1.2*math.sin(a), 1.37), (.46*math.cos(a), .46*math.sin(a), 1.97), .07, SLATE[0])
    # Dormers with striped hoods.
    for side in (False, True):
        x, y = (.6, 0) if side else (0, -.6)
        box((.34, .34, .32), (x*.95, y*.95, 1.58), stones[2])
        b.window(x+(.08 if side else 0), y-(0 if side else .08), 1.57, .2, .22, side=side, style="stone")
        awning(x+(.12 if side else 0), y-(0 if side else .12), 1.81, .46, .17, .08, 5, side=side, hem=.05)
        box((.42, .42, .05), (x*.9, y*.9, 1.78), SLATE[0])
    cyl(.32, .12, (0, 0, 2.0), "#F3ECDA", 8, (0, 0, 22.5))
    big_basket(0, 0, 2.06, .88)


def market_4():
    """A market hall of iron and glass over brick, its round gable to the street."""
    iron = "#2C6E6A"
    box((1.92, 1.9, .12), (0, 0, .06), b.slate)
    y0, y1, R, z = -.66, .84, .78, .84
    b.wall("brick", (1.56, y1-y0, .42), (0, (y0+y1)/2, .33), "brick")
    box((1.62, y1-y0+.06, .05), (0, (y0+y1)/2, .55), b.pale)
    box((1.5, y1-y0-.04, .3), (0, (y0+y1)/2, .7), GLASS)
    for i in range(5):
        box((.05, .05, .32), (.76, y0+.12+(y1-y0-.2)*i/4, .7), iron)
    box((1.64, y1-y0+.08, .07), (0, (y0+y1)/2, z), GOLD)

    # The vault: panes between iron ribs.
    def vault(r, sq, zz, a, e, n, m):
        for q in range(3):
            v, f = [], []
            for i in range(n):
                for j in range(m):
                    if (2 if (3*i+5*j) % 7 == 0 else (i+j) % 2) != q:
                        continue
                    k = len(v)
                    for yy in (a+(e-a)*j/m, a+(e-a)*(j+1)/m):
                        for t in (i, i+1):
                            v.append((-r*math.cos(t*math.pi/n), yy, zz+r*sq*math.sin(t*math.pi/n)))
                    f.append((k, k+1, k+3, k+2)[::-1])
            c.mesh(v, f, ("#9ADAF1", "#C4EDF9", "#FFE7A6")[q])  # a lamp shines behind some panes
        for j in range(0, m+1):
            yy = a+(e-a)*j/m
            p = [(-r*1.01*math.cos(i*math.pi/n), yy, zz+r*sq*1.01*math.sin(i*math.pi/n)) for i in range(n+1)]
            for s, t in zip(p, p[1:]):
                beam(s, t, .05 if 0 < j < m else .085, iron)
        # Gable ends: a fan of glass.
        for yy, s in ((a, -1), (e, 1)):
            v = [(-r*.97*math.cos(i*math.pi/n), yy, zz+r*sq*.97*math.sin(i*math.pi/n)) for i in range(n+1)]
            c.mesh(v, [tuple(range(n+1)) if s > 0 else tuple(reversed(range(n+1)))], "#A3DCF0")
    vault(R, .88, z, y0, y1, 8, 5)
    vault(.32, .8, z+R*.86, y0+.16, y1-.16, 5, 3)
    for i in range(1, 6):
        a = i*math.pi/6
        beam((0, y0-.01, z+.02), (-.74*math.cos(a), y0-.01, z+.65*math.sin(a)), .035, iron)
    p = [(-.36*math.cos(i*math.pi/6), y0-.02, z+.33*math.sin(i*math.pi/6)) for i in range(7)]
    for s, t in zip(p, p[1:]):
        beam(s, t, .05, GOLD)
    # Brick piers at the corners.
    for x in (-.8, .8):
        for y in (y0-.02, y1):
            box((.22, .22, 1.0), (x, y, .56), "#C04E38")
            for q in (.3, .62):
                box((.235, .235, .05), (x, y, q), "#E47853")
            box((.28, .28, .07), (x, y, 1.08), b.pale)
            ball(.075, (x, y, 1.17), GOLD)
    # The way in, and stalls under striped cloths.
    b.arch(0, y0-.05, .12, .46, .66, iron, .12)
    b.arch(0, y0-.07, .12, .37, .59, "#FFDE86", .12)
    box((.03, .13, .58), (0, y0-.075, .4), iron)
    box((.37, .13, .03), (0, y0-.075, .5), iron)
    for s in (-1, 1):
        awning(s*.48, y0-.04, .84, .44, .26, .13, 5)
        crate(s*.48, y0-.17, .12, (APPLE, LEMON)[s > 0], .4, .24, .2)
    awning(.78, .1, .82, 1.2, .2, .12, 11, side=True)
    for i, col in enumerate((LIME, ORANGE, PLUM)):
        crate(.87, -.3+.4*i, .06, col, .2, .34, .2)
    big_basket(0, y0+.1, z+R*.86+.1, .8)


def market_5():
    """A department store: a great round corner, lit windows, striped awnings, a hundred bulbs."""
    W, D, R = .8, .8, .95
    slab(rounded(.93, .93, 1.0), 0, .1, b.pale)
    slab(rounded(W, D, R), .1, 1.72, WHITE)
    slab(rounded(W, D, R, .012), .16, .6, "#7A2F4B")
    slab(rounded(W, D, R, .01), .69, 1.18, "#FAD79B")
    slab(rounded(W, D, R, .01), 1.23, 1.72, "#F7B8AC")
    for z, g, h, col in ((.62, .05, .07, "#E9D6AE"), (1.18, .035, .05, "#E9D6AE"), (1.72, .09, .08, "#E9D6AE"), (1.8, .05, .12, COPPER[1]), (1.92, .075, .04, GOLD)):
        slab(rounded(W, D, R, g), z, z+h, col)
    slab(rounded(W, D, R, -.1), 1.93, 1.965, "#D9C9A4")

    # Places along the street: a point, the way it faces, and how far along.
    def street(u, out=0.):
        flat, arc = 2*W-R, R*tau/4
        if u < flat:
            return -W+u, -D-out, -90.
        if u < flat+arc:
            a = (u-flat)/R
            return W-R+(R+out)*math.sin(a), -D+R-(R+out)*math.cos(a), math.degrees(a)-90
        return W+out, -D+R+(u-flat-arc), 0.
    total = 2*(2*W-R)+R*tau/4
    n = 9
    step = total/n
    for i in range(n):
        u = (i+.5)*step
        for z, h, w, lit in ((.36, .34, .19, "#FFDE86"), (.93, .34, .12, "#FFDE86" if i % 3 else "#FFB64A"), (1.46, .32, .12, "#FFB64A" if i % 3 else "#FFDE86")):
            x, y, a = street(u, .015)
            box((.03, w+.05, h+.05), (x, y, z), "#FFFBEF" if z > .5 else COPPER[2], (0, 0, a))
            x, y, a = street(u, .032)
            box((.02, w, h), (x, y, z), lit, (0, 0, a))
            if z > .5:
                x, y, a = street(u, .02)
                box((.03, w+.03, .09), (x, y, z-h/2-.075), COPPER[1 if z > 1 else 2], (0, 0, a))
                x, y, a = street(u, .045)
                box((.02, .025, h), (x, y, z), "#FFFBEF", (0, 0, a))
            else:
                for t, col in ((-.05, FRUIT[i % 5]), (.05, FRUIT[(i+2) % 5])):
                    x, y, a = street(u+t, .05)
                    box((.03, .085, .1+.04*(i % 2)), (x, y, .27), col, (0, 0, a))
        # A bulb over every window.
        for q in (u-step/4, u+step/4):
            x, y, a = street(q, .11)
            ball(.042, (x, y, 1.76), "#FFE58A")
    # The awning runs round the corner.
    m = 27
    for q in range(2):
        v, f = [], []
        for i in range(q, m, 2):
            k = len(v)
            for u, o, z in ((i, .03, .7), (i+1, .03, .7), (i+1, .2, .585), (i, .2, .585), (i+1, .2, .52), (i+.5, .2, .49), (i, .2, .52)):
                x, y, _ = street(total*u/m, o)
                v.append((x, y, z))
            f += [(k, k+3, k+2, k+1), (k+3, k+6, k+5, k+4, k+2), (k, k+1, k+2, k+3), (k+3, k+2, k+4, k+5, k+6)]
        c.mesh(v, f, (RED, CREAM)[q])
    # The door at the corner.
    x, y, a = street(total/2, .03)
    box((.06, .42, .46), (x, y, .33), GOLD, (0, 0, a))
    x, y, a = street(total/2, .06)
    box((.05, .33, .4), (x, y, .31), "#2F9084", (0, 0, a))
    box((.055, .02, .4), (x, y, .31), GOLD, (0, 0, a))
    # The crown over the corner: a drum of bulbs, and the basket.
    cx, cy = .2, -.2
    cyl(.5, .14, (cx, cy, 2.03), "#E9D6AE", 18)
    spun(((.46, 2.1), (.44, 2.2), (.36, 2.3), (.24, 2.36)), cx, cy, COPPER[1], 18, False)
    for x, y in around(12, .5):
        ball(.045, (cx+x, cy+y, 2.12), "#FFE58A")
    big_basket(cx, cy, 2.36, .87)
    # On the roof behind: a water tank and a flag.
    box((.4, .3, .22), (-.45, .5, 2.05), WHITE)
    box((.46, .36, .04), (-.45, .5, 2.17), COPPER[2])
    flag(-.66, -.64, 1.95, .62, RED, .9)


def market_6():
    """A food hall under one long wave of garden roof, on cedar trees of beams."""
    soft_box((1.94, 1.94, .08), (0, 0, .04), "#D8D3C6", .03)
    wave = lambda x: 1.12+.24*math.cos((x+.95)*math.pi/1.15)+.05*x
    n = 16
    xs = [-.98+1.96*i/n for i in range(n+1)]
    for z0, z1, y0, y1, col in ((-.1, 0, -.9, .9, WHITE), (0, .06, -.84, .84, "leaf_light")):
        v = [(x*(1 if col == WHITE else .97), y, wave(x)+z) for y in (y0, y1) for z in (z0, z1) for x in xs]
        m = n+1
        f = []
        for i in range(n):
            f += [(i, i+1, m+i+1, m+i), (m+i, m+i+1, 3*m+i+1, 3*m+i), (2*m+i, 3*m+i, 3*m+i+1, 2*m+i+1), (i, 2*m+i, 2*m+i+1, i+1)]
        f += [(0, m, 3*m, 2*m), (n, 2*m+n, 3*m+n, m+n)]
        solid(v, f, col)
    # Glass rooms under the two crests.
    v = [(x, -.5, z) for x in xs[1:-1] for z in (.08, wave(x)-.1)]
    c.mesh(v, [(2*i, 2*i+2, 2*i+3, 2*i+1) for i in range(n-2)], GLASS)
    for i in range(0, n-1, 2):
        x = xs[i+1]
        box((.03, .05, wave(x)-.16), (x, -.51, .06+(wave(x)-.16)/2), WHITE)
    x1 = xs[-2]
    box((.04, 1.3, wave(x1)-.18), (x1-.02, .16, .08+(wave(x1)-.18)/2), GLASS)
    for i in range(5):
        box((.06, .035, wave(x1)-.18), (x1-.015, -.48+.32*i, .08+(wave(x1)-.18)/2), WHITE)
        if i < 4:  # shelves of fruit behind the glass, light across it
            y = -.32+.32*i
            for q in range(3):
                box((.05, .24, .11), (x1-.018, y, .2+.2*q), FRUIT[(i+q*2) % 5])
                box((.055, .285, .03), (x1-.018, y, .13+.2*q), CEDAR[0])
            h = wave(x1)-.12
            c.mesh([(x1+.008, y+u, z) for u, z in ((-.12, .75), (-.02, .75), (.12, h), (.02, h))], [(0, 1, 2, 3)], GLASS_L)
    b.arch(-.02, -.53, .08, .34, .52, "#E8724C", .06)
    # Cedar trees hold the edge.
    for x, y in ((-.72, -.78), (.02, -.78), (.8, -.78), (.8, .74)):
        cyl(.045, .5, (x, y, .32), CEDAR[1], 7)
        for s in (-1, 1):
            xx = max(-.94, min(.94, x+s*.2))
            beam((x, y, .52), (xx, y, wave(xx)-.1), .05, CEDAR[0])
    # Stalls out in front.
    for x, col in ((-.42, APPLE), (.36, LEMON)):
        crate(x, -.76, .08, col, .4, .28, .18, CEDAR[0])
    # The garden above: beds, sun panels, a tree, the basket in the dip.
    for x in (-.86, -.62):
        for i in range(5):
            y = -.66+.33*i
            ball(.075, (x, y, wave(x)+.1), ("flower_pink", "leaf", "flower_yellow", "hedge", "flower_white")[(i+(x < -.7)*2) % 5])
    for y in (.02, .52):
        solar(.72, y, wave(.72)+.05, .46, .38, 18)
    small_tree(-.42, .5, wave(-.42)+.03, 1.1)
    for i in range(3):
        ball(.07, (.9, -.7+.18*i, wave(.9)+.1), ("leaf", "flower_red", "hedge")[i])
    cyl(.26, .07, (.16, -.3, wave(.16)+.1), WHITE, 16)
    big_basket(.16, -.3, wave(.16)+.13, .87)


def market_7():
    """The floating bazaar: three shops that hover over a pool, and a great basket above them."""
    spun(((.95, 0), (.96, .05), (.88, .11), (.8, .12)), 0, 0, SHELL_D, 26)
    cyl(.74, .02, (0, 0, .125), WATER_L, 24)
    halo(0, 0, .14, .8, .035, GLOW, n=26)
    spun(((.34, .12), (.16, .3), (.1, .7), (.12, 1.0), (.3, 1.16)), 0, .04, SHELL, 14)
    # Shops: a saucer, a ring of goods, a petal canopy in stripes.
    for k, (a, z, r, tint) in enumerate(((-2.5, .62, .4, "#F2685A"), (-.62, .36, .42, "#FFB53F"), (.95, .78, .38, "#23B5AE"))):
        x, y = .56*math.cos(a), .56*math.sin(a)
        cone(.05, .2, z-.16, (x, y, .13+(z-.16)/2), "#C9FBFA", 10)
        spun(((.1, z-.06), (r*.8, z+.02), (r, z+.1), (r*.94, z+.13)), x, y, SHELL, 16)
        halo(x, y, z+.075, r+.005, .025, GLOW, n=16)
        for i, (dx, dy) in enumerate(around(9, r*.7)):
            ball(.082, (x+dx, y+dy, z+.18), FRUIT[(i//3+k*2) % 5])
        cyl(.03, .5, (x, y, z+.36), SHELL_D, 8)
        marquee(x, y, z+.54, r*.98, .2, (tint, SHELL), 12, 0, .05)
    # The great basket, held in a turning ring of light.
    big_basket(0, .04, 1.3, 1.2)
    with b.moving("rings", (0, .04, 1.45), b.UP):
        halo(0, .04, 1.45, .6, .05, SUN_GLOW, n=24)
        for x, y in around(3, .6, .4):
            soft_box((.13, .13, .08), (x, .04+y, 1.45), SHELL, .025)
            ball(.035, (x, .04+y, 1.51), GLOW)


# ---- Wells, one by one ---------------------------------------------------------------------

def well_1():
    """A spring among stones, a gourd to drink from."""
    cyl(.45, .03, (0, 0, .015), "#BFA57A", 14)
    cyl(.31, .05, (0, 0, .06), WATER, 14)
    cyl(.17, .012, (-.02, .06, .09), WATER_L, 10)
    for i, (x, y) in enumerate(around(9, .35, .2)):
        s = (1., .8, 1.12, .9)[i % 4]
        ball(.115*s, (x, y, .1), ("#B9B3A4", "#A19B8D", "#CBC4B2")[i % 3], scale=(1, 1, .85))
    # The rock the spring runs from.
    ball(.2, (-.16, .27, .29), "#A9A394", scale=(1.1, .85, 1.35))
    ball(.17, (.1, .32, .21), "#BDB7A8", scale=(1, .8, 1.2))
    ball(.12, (-.14, .24, .44), "#CBC4B2", scale=(1.2, 1, .8))
    c.mesh([(-.19, .12, .4), (-.07, .12, .4), (-.03, .02, .3), (-.02, -.02, .08), (-.2, -.02, .08), (-.19, .02, .3)], [(0, 5, 2, 1), (5, 4, 3, 2)], WATER_L)
    ball(.06, (-.11, -.03, .09), FOAM)
    # A post with the gourd.
    cyl(.028, .72, (.33, .13, .36), LOG_D, 6)
    beam((.33, .13, .68), (.24, -.05, .68), .035, LOG)
    cyl(.01, .1, (.25, -.03, .62), STRAW[0], 4)
    ball(.085, (.25, -.03, .5), YELLOW)
    ball(.055, (.25, -.03, .6), YELLOW)
    cone(.07, .1, .13, (-.38, -.2, .08), "#C4683B", 9)
    cone(.1, .05, .09, (-.38, -.2, .19), "#C4683B", 9)
    cyl(.062, .03, (-.38, -.2, .24), "#7E3B22", 9)
    for i in range(5):
        cone(.02, .004, .34+.05*(i % 3), (.28+.035*(i % 2), .3-.03*i, .2+.025*(i % 3)), ("leaf", "leaf_dark")[i % 2], 4, (6*(i-2), 8, 0))


def well_2():
    """A log well under a steep shingle roof, its bucket up."""
    box((.94, .94, .04), (0, 0, .02), "#B3A78F")
    for k in range(3):
        for s in (-1, 1):
            cyl(.062, .76, (0, s*.28, .1+.115*k), (LOG, "#A56E3A")[k % 2], 6, (0, 90, 0))
            cyl(.045, .775, (0, s*.28, .1+.115*k), LOG_E, 6, (0, 90, 0))
            cyl(.062, .7, (s*.28, 0, .13+.115*k), ("#A56E3A", LOG)[k % 2], 6, (90, 0, 0))
    box((.5, .5, .04), (0, 0, .33), WATER)
    box((.2, .06, .01), (.02, -.12, .355), WATER_L)
    for s in (-1, 1):
        beam((s*.36, 0, .05), (s*.33, 0, 1.0), .085, LOG_D)
    cyl(.055, .74, (0, 0, .76), LOG, 8, (0, 90, 0))
    cyl(.075, .2, (0, 0, .76), STRAW[1], 8, (0, 90, 0))
    beam((.4, 0, .76), (.44, 0, .6), .04, IRON)
    cyl(.012, .16, (0, -.06, .66), STRAW[3], 4)
    cone(.09, .12, .17, (0, -.06, .52), "#D9934A", 9)
    cyl(.125, .03, (0, -.06, .585), IRON, 9)
    cyl(.095, .01, (0, -.06, .61), WATER_L, 9)
    before = set(b.parts())
    b.tiles(0, 0, .92, .44, .78, .46, 3, 3, SHINGLE)
    b.turn(later(before), math.pi/2)
    for s in (-1, 1):
        for t in (-1, 1):
            beam((s*.41, 0, 1.4), (s*.41, t*.44, .92), .055, LOG_E)
    b.shrub(-.4, -.4, .08)


def well_3():
    """A stone fountain with two bowls."""
    cyl(.47, .08, (0, 0, .04), b.slate, 8, (0, 0, 22.5))
    ring_wall(0, 0, .08, .35, .44, .2, "#D8CFB9", 8)
    ring_wall(0, 0, .26, .33, .47, .06, "#F3ECDA", 8)
    for o in b.parts()[-2:]:
        o.rotation_euler.z = tau/16
    cyl(.37, .05, (0, 0, .2), WATER, 12)
    for q in (-90, -45, 0):  # slate panels in the rim
        a = math.radians(q)
        box((.03, .2, .1), (.41*math.cos(a), .41*math.sin(a), .17), SLATE[1], (0, 0, q))
    spun(((.13, .2), (.075, .34), (.07, .52), (.1, .58)), 0, 0, b.pale, 8, False)
    spun(((.1, .56), (.27, .66), (.3, .72), (.26, .72)), 0, 0, "#D7CDB5", 12, False)
    cyl(.25, .02, (0, 0, .715), WATER, 12)
    spun(((.06, .7), (.045, .92), (.06, .96), (.15, 1.02), (.17, 1.07), (.14, 1.07)), 0, 0, b.pale, 10, False)
    cyl(.14, .02, (0, 0, 1.065), WATER_L, 10)
    cone(.05, .02, .2, (0, 0, 1.16), WATER_L, 7)
    ball(.06, (0, 0, 1.28), GOLD)
    # Water that falls from bowl to bowl.
    for i, (x, y) in enumerate(around(8, 1)):
        for r0, z0, r1, z1, w in ((.29, .72, .345, .24, .055), (.16, 1.07, .21, .73, .035)):
            t = (-y*w, x*w)
            v = [(x*r+t[0]*s, y*r+t[1]*s, z) for r, z in ((r0, z0), (r0+(r1-r0)*.8, z0-(z0-z1)*.35), (r1, z1)) for s in (-1, 1)]
            c.mesh(v, [(0, 2, 3, 1), (2, 4, 5, 3)], (WATER_L, "#5DB9E8")[i % 2])
    for i in (5, 6, 7):
        a = i*tau/8
        ball(.045, (.36*math.cos(a), .36*math.sin(a), .235), FOAM)


def well_4():
    """A tall iron pump over a brick trough."""
    iron, bright = "#2B8A81", "#46AE9E"
    cyl(.47, .07, (0, 0, .035), b.slate, 8, (0, 0, 22.5))
    b.wall("brick", (.6, .46, .26), (.1, -.15, .19), "brick")
    box((.68, .54, .06), (.1, -.15, .34), "#F3ECDA")
    box((.54, .4, .04), (.1, -.15, .362), WATER)
    box((.2, .05, .01), (.24, -.24, .386), WATER_L)
    cyl(.19, .14, (-.12, .2, .13), "#F3ECDA", 10)
    cyl(.135, .84, (-.12, .2, .56), iron, 10)
    for z, r in ((.24, .175), (.52, .155), (.94, .175)):
        cyl(r, .055, (-.12, .2, z), GOLD, 10)
    spun(((.18, .97), (.2, 1.08), (.14, 1.18), (.06, 1.23)), -.12, .2, bright, 10, False)
    # Spout and water.
    p = [(-.12, .12, .78), (-.03, -.04, .84), (.05, -.14, .8), (.07, -.17, .7)]
    pipe(p, (.075, .07, .062, .055), bright, 8)
    cyl(.085, .045, (.07, -.17, .69), GOLD, 8)
    cone(.1, .055, .3, (.07, -.17, .53), WATER_L, 8)
    ball(.12, (.07, -.17, .385), FOAM, scale=(1, 1, .4))
    # The long handle on its rod.
    cyl(.035, .2, (-.12, .2, 1.28), IRON, 6)
    with b.moving("crank", (-.12, .2, 1.37), b.FRONT):
        p = [(-.26, .2, 1.32), (-.06, .2, 1.4), (.14, .2, 1.36), (.32, .2, 1.2), (.41, .2, .98)]
        pipe(p, .042, "#D9482F", 6)
        ball(.07, (.41, .2, .94), GOLD)
        ball(.06, (-.12, .2, 1.38), GOLD)
    cone(.08, .11, .17, (-.33, -.26, .155), "#A9B4BD", 9)
    cyl(.115, .025, (-.33, -.26, .235), IRON, 9)
    cyl(.09, .01, (-.33, -.26, .25), WATER_L, 9)


def well_5():
    """A white water tower with a copper hat; the tap is at its foot."""
    cyl(.47, .07, (0, 0, .035), b.pale, 12)
    for i, (x, y) in enumerate(around(4, 1)):
        beam((x*.42, y*.42, .06), (x*.29, y*.29, 1.16), .075, COPPER[2])
        nx, ny = around(4, 1)[(i+1) % 4]
        for z, r in ((.45, .385), (.85, .34)):
            beam((x*r, y*r, z), (nx*r, ny*r, z), .035, COPPER[1])
    cyl(.085, 1.1, (0, 0, .6), WHITE, 9)
    # The basin, full, with a tap.
    cyl(.27, .17, (.0, -.0, .15), WHITE, 12)
    ring_wall(0, 0, .2, .24, .3, .06, GOLD, 12)
    cyl(.25, .02, (0, 0, .235), WATER, 12)
    # The tank.
    spun(((.2, 1.1), (.4, 1.2), (.43, 1.26), (.43, 1.78)), 0, 0, WHITE, 16, False)
    for z in (1.27, 1.74):
        cyl(.45, .05, (0, 0, z), GOLD, 16)
    for k, (r0, r1, h) in enumerate(((.47, .36, .12), (.37, .21, .12), (.22, .05, .1))):
        cone(r0, r1, h, (0, 0, 1.84+.115*k), COPPER[k % 2+1], 16)
    ball(.06, (0, 0, 2.17), GOLD)
    # A great drop looks at the player.
    before = set(b.parts())
    drop_sign(0, -.415, 1.46, .66, CREAM)
    drop_sign(0, -.44, 1.46, .5)
    ball(.035, (-.06, -.475, 1.42), WATER_L)
    b.turn(later(before), tau/8)
    for i, (x, y) in enumerate(around(8, .47, .2)):
        ball(.032, (x, y, 1.77), "#FFE58A")


def well_6():
    """A rain garden: a white flower catches the rain, a glass tank keeps it."""
    soft_box((.94, .94, .07), (0, 0, .035), "#D8D3C6", .02)
    box((.8, .8, .12), (0, 0, .12), WHITE)
    box((.72, .72, .02), (0, 0, .185), WATER)
    box((.24, .72, .06), (.27, 0, .19), "#7A5234")
    for i in range(6):
        y = -.29+.115*i
        cone(.05, .008, .2+.06*(i % 3), (.24+.07*(i % 2), y, .32), ("leaf", "leaf_light", "leaf_dark")[i % 3], 5, (0, 6*(-1)**i, 0))
    for y, col in ((-.24, "flower_pink"), (.0, "flower_yellow"), (.22, "flower_purple")):
        ball(.055, (.33, y, .36), col)
    # The tank.
    cyl(.22, .42, (-.1, 0, .42), WATER, 14)
    cyl(.225, .2, (-.1, 0, .73), GLASS_L, 14)
    for z in (.21, .52, .84):
        cyl(.245, .045, (-.1, 0, z), WHITE, 14)
    # The flower.
    cyl(.045, .34, (-.1, 0, 1.0), WHITE, 8)
    spun(((.05, 1.0), (.16, 1.1), (.4, 1.3), (.42, 1.33), (.38, 1.33), (.2, 1.18)), -.03, 0, SHELL, 8, False)
    cyl(.27, .02, (-.03, 0, 1.235), WATER_L, 8)
    for i, (x, y) in enumerate(around(8, 1)):
        beam((-.03+x*.12, y*.12, 1.15), (-.03+x*.41, y*.41, 1.345), .03, "leaf_light")
    ball(.07, (-.03, 0, 1.27), GLOW)
    # Out of the tank into the pond.
    cyl(.035, .16, (-.1, -.26, .34), IRON, 6, (90, 0, 0))
    cone(.05, .025, .14, (-.1, -.33, .26), FOAM, 6)


def well_7():
    """Water that falls out of a floating ring."""
    spun(((.46, 0), (.47, .06), (.44, .16), (.38, .18)), 0, 0, SHELL, 18)
    cyl(.39, .02, (0, 0, .185), WATER, 16)
    halo(0, 0, .2, .41, .025, GLOW, n=12)
    # Ribbons of water draw in at the waist and spread at the foot; a jet rises to meet the ring.
    n = 12
    for q in range(3):
        v, f = [], []
        for i in range(q, n, 3):
            k = len(v)
            for r, z in ((.33, 1.22), (.275, .95), (.245, .62), (.27, .38), (.35, .19)):
                v += [(r*math.cos(t), r*math.sin(t), z) for t in ((i+.1)*tau/n, (i+.9)*tau/n)]
            for j in range(4):
                g = (k+2*j, k+2*j+2, k+2*j+3, k+2*j+1)
                f += [g, g[::-1]]
        c.mesh(v, f, (WATER_L, "#58B7E8", "#C6EEFC")[q])
    for i, (x, y) in enumerate(around(9, .345, .1)):
        ball(.05+.015*(i % 2), (x, y, .2), FOAM)
    spun(((.13, .19), (.09, .5), (.07, .9), (.1, 1.12)), 0, 0, "#7FD3F2", 8)
    ball(.1, (0, 0, 1.17), FOAM)
    halo(0, 0, 1.25, .36, .1, SHELL, .65, 18)
    halo(0, 0, 1.32, .36, .035, GLOW, n=18)
    with b.moving("rings", (0, 0, 1.55), b.UP):
        halo(0, 0, 1.55, .22, .035, SUN_GLOW, n=12)
        for x, y in around(3, .22, .5):
            ball(.05, (x, y, 1.55), SHELL)


# ---- Pieces for the later kinds ------------------------------------------------------------

HONEY, CRUST, CRUST_D = "#F0A93A", "#E39A42", "#B96A2A"
WARM = "#FFDE86"
AMBER = "#F6A72C"


def frustum(x, y, z, lo, hi, h, color):
    """A four-sided block; `lo` and `hi` are its widths and depths at the foot and the head."""
    v = [(x+sx*w/2, y+sy*d/2, zz) for (w, d), zz in ((lo, z), (hi, z+h)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    return c.mesh(v, [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], color)


def hipped(x, y, z, lo, hi, h, colors, rows=4):
    """A roof that slopes on all four sides, in courses that overlap."""
    at = lambda f: (lo[0]+(hi[0]-lo[0])*f, lo[1]+(hi[1]-lo[1])*f)
    for k in range(rows):
        w, d = at((k+1.25)/rows)
        lap = .024 if k else 0  # the foot of a course stands out over the one below, or the two flicker
        frustum(x, y, z+h*k/rows, tuple(v+lap for v in at(k/rows)), (max(w, .04), max(d, .04)), h/rows*1.25, colors[k % len(colors)])


def mug(x, y, z, s=1., body=AMBER, foam="#FFFBEE"):
    """The tavern's sign: a big foaming mug, its handle to the player's right."""
    cyl(.2*s, .42*s, (x, y, z+.21*s), body, 12)
    for q in (.05, .33):
        cyl(.215*s, .05*s, (x, y, z+q*s), "#8E5A28", 12)
    p = [(x+(.19+dx)*s*.7071, y+(.19+dx)*s*.7071, z+dz*s) for dx, dz in ((0, .34), (.13, .33), (.17, .22), (.13, .1), (0, .08))]
    pipe(p, .036*s, "#8E5A28", 6)
    for i, (dx, dy) in enumerate(around(6, .13*s, .3)):
        ball(.105*s, (x+dx, y+dy, z+(.44+.02*(i % 2))*s), foam)
    ball(.14*s, (x, y, z+.5*s), foam)
    ball(.06*s, (x+.09*s, y-.19*s, z+.36*s), foam, scale=(1, 1, 1.5))


def loaf(x, y, z, s=1., turn=45, slash="#FFE9B8", color=CRUST, fine=2):
    """The bakery's sign: a golden loaf with three cuts, lying across the view."""
    before = set(b.parts())
    c.shade_smooth(ball(1, (0, 0, 0), color, fine, (.44*s, .22*s, .2*s)))
    c.shade_smooth(ball(1, (0, 0, -.05*s), CRUST_D, 1, (.42*s, .2*s, .17*s)))
    for k in (-1, 0, 1):
        q = []
        for i in range(5):
            t = math.radians(-58+29*i)
            u = k*.21+.05*(i-2)*.5
            r = math.sqrt(max(0, 1-(u/.44)**2))
            q.append((u*s, .222*s*r*math.sin(t), .205*s*r*math.cos(t)))
        pipe(q, .028*s, slash, 4)
    for o in later(before):
        o.location = b.Vector(o.location)
        o.matrix_world = b.Matrix.Translation((x, y, z+.19*s)) @ b.Matrix.Rotation(math.radians(turn), 4, 'Z') @ o.matrix_basis


def buns(x, y, z, w, n=4, side=False, r=.07):
    for i in range(n):
        u = w*((i+.5)/n-.5)
        ball(r, (x+(0 if side else u), y+(u if side else 0), z+r*.6), (CRUST, "#F2B65E")[i % 2], scale=(1.5, 1, .8) if side else (1, 1.5, .8))


def table(x, y, z=0., top=WHITE, leg=IRON, seat="#C4412F", r=.15):
    cyl(.02, .24, (x, y, z+.12), leg, 5)
    cyl(r, .03, (x, y, z+.25), top, 10)
    for a in (.6, 3.4):
        cyl(.055, .14, (x+(r+.07)*math.cos(a), y+(r+.07)*math.sin(a), z+.07), seat, 7)
    cyl(.028, .06, (x-.03, y-.04, z+.295), AMBER, 6)
    ball(.03, (x-.03, y-.04, z+.335), WHITE)


def parasol(x, y, z, r, colors, h=.62, n=8):
    cyl(.018, h, (x, y, z+h/2), IRON, 5)
    marquee(x, y, z+h, r, r*.5, colors, n, 0, .05)


def sack(x, y, s=1., z=0.):
    ball(.13*s, (x, y, z+.13*s), "#F1DFB5", 2, (.95, .95, 1.1))
    cone(.04*s, .075*s, .08*s, (x, y, z+.29*s), "#D9B570", 7)
    cyl(.045*s, .03*s, (x, y, z+.26*s), "#B4552F", 7)


def wheat(x, y, z, w, d, nx, ny, h=.2):
    """A bed of ripe wheat."""
    box((w, d, .03), (x, y, z+.015), "soil")
    for i in range(nx):
        for j in range(ny):
            u, v = w*((i+.5)/nx-.5), d*((j+.5)/ny-.5)
            cone(.052, .03, h*(1+.18*((i+2*j) % 3-1)), (x+u, y+v, z+h/2), ("#E6C24A", "#F2D468", "#D7A936")[(i*2+j) % 3], 5, (0, 0, 20*i))


def gas_lamp(x, y, z=0., h=.75, post=IRON, light="#FFE58A"):
    cyl(.022, h, (x, y, z+h/2), post, 6)
    cyl(.045, .05, (x, y, z+.025), post, 6)
    cone(.045, .07, .11, (x, y, z+h+.05), light, 6)
    cone(.09, .015, .07, (x, y, z+h+.135), post, 6)


# ---- Taverns, two by two -------------------------------------------------------------------

def tavern_2():
    """An inn in a giant barrel, a fire and a pot in front."""
    cyl(.97, .05, (0, 0, .025), "#C9AD7C", 16)
    x0, z0, n = -.2, .8, 16
    prof = ((-.62, .57), (-.3, .67), (.1, .7), (.5, .67), (.86, .57))
    for q in range(3):
        v, f = [], []
        for i in range(q, n, 3) if q else range(0, n-1, 3):
            k = len(v)
            for y, r in prof:
                v += [(x0+r*math.cos(t), y, z0+r*math.sin(t)) for t in (i*tau/n, (i+1)*tau/n)]
            f += [(k+2*j, k+2*j+1, k+2*j+3, k+2*j+2)[::-1] for j in range(len(prof)-1)]
        c.mesh(v, f, ("#B9783F", "#CF9150", "#A5662F")[q])
    if True:  # the sixteenth stave
        i, k = n-1, 0
        v = []
        for y, r in prof:
            v += [(x0+r*math.cos(t), y, z0+r*math.sin(t)) for t in (i*tau/n, (i+1)*tau/n)]
        c.mesh(v, [(2*j, 2*j+1, 2*j+3, 2*j+2)[::-1] for j in range(len(prof)-1)], "#CF9150")
    for y, r in ((-.56, .605), (-.3, .69), (.52, .685), (.8, .605)):
        cyl(r, .11, (x0, y, z0), SHINGLE[2], 16, (90, 0, 0))
    cyl(.53, .06, (x0, -.6, z0), "#E2AE6A", 16, (90, 0, 0))
    for i in range(-3, 4):
        h = 2*math.sqrt(.52**2-(i*.145)**2)
        box((.018, .02, h*.98), (x0+i*.145, -.635, z0), LOG_D)
    for y in (-.35, .55):  # cradle
        box((1.1, .16, .2), (x0, y, .13), LOG_D)
        for s in (-1, 1):
            box((.2, .18, .34), (x0+s*.52, y, .2), LOG)
    b.entrance(x0-.14, -.63, .3, .36, .6, "#A4552E")
    b.window(x0+.26, -.63, .84, .2, .24, flowers=True)
    for i in range(3):
        box((.44, .13*(3-i), .075), (x0-.14, -.66-.065*(3-i), .085+.075*i), LOG_E)
    # A window pushed out of the staves on the sunny side.
    box((.3, .44, .4), (x0+.62, .12, .86), LOG)
    box((.42, .56, .06), (x0+.66, .12, 1.09), SHINGLE[1], (0, 14, 0))
    b.window(x0+.78, .12, .86, .28, .26, side=True, flowers=True)
    stone_chimney(x0-.1, .62, 1.3, 1.98, .26)
    mug(x0, -.34, 1.46, 1.3)
    # Fire, pot and log seats.
    for x, y in around(7, .17):
        ball(.06, (x+.58, y-.55, .07), b.stone)
    for s, a in ((1, "#F59A2C"), (.6, "#FFD65A")):
        cone(.1*s, .01, .26*s, (.58, -.55-.03*(1-s), .06+.13*s), a, 6)
    for s in (-1, 1):
        beam((.58+s*.24, -.55, .05), (.58, -.55, .62), .035, LOG_D)
    ball(.105, (.58, -.55, .38), IRON, 2, (1, 1, .8))
    cyl(.09, .02, (.58, -.55, .45), "#E58A3A", 9)
    cyl(.07, .42, (.62, -.17, .1), LOG, 7, (0, 90, 0))
    cyl(.07, .4, (.2, -.82, .1), LOG, 7, (0, 90, 20))
    b.barrel(.82, .5, .14, .04)
    b.barrel(.6, .74, .13, .04)


def tavern_3():
    """A stone inn whose timbered upper floor leans out over the street."""
    box((1.9, 1.9, .1), (0, 0, .05), b.slate)
    box((1.8, .7, .03), (0, -.58, .11), "#D7CDB5")
    x, y = -.06, .16
    b.wall("stone", (1.22, 1.16, .74), (x, y, .47), "stone")
    # The upper floor on its brackets.
    box((1.6, 1.5, .09), (x, y, .87), b.dark)
    box((1.54, 1.44, .68), (x, y, 1.23), "#FFF0CF")
    for i in range(5):
        u = -.72+.36*i
        box((.075, .05, .7), (x+u, y-.735, 1.23), LOG_D)
        box((.05, .075, .7), (x+.785, y+u*.95, 1.23), LOG_D)
        beam((x+u*.8, y-.58, .62), (x+u, y-.72, .84), .06, LOG_D)
        beam((x+.61, y+u*.76, .62), (x+.77, y+u*.9, .84), .06, LOG_D)
    for z in (.95, 1.55):
        box((1.6, .05, .07), (x, y-.735, z), LOG_D)
        box((.05, 1.5, .07), (x+.785, y, z), LOG_D)
    for s in (-1, 1):
        beam((x+s*.7, y-.745, .98), (x+s*.4, y-.745, 1.52), .05, LOG_D)
        beam((x+.795, y+s*.66, .98), (x+.795, y+s*.38, 1.52), .05, LOG_D)
    for u in (-.18, .18):
        b.window(x+u, y-.73, 1.25, .24, .32, flowers=True)
        b.window(x+.78, y+u, 1.25, .24, .32, side=True, flowers=True)
    # A steep slate hip with a great chimney through it.
    hipped(x, y, 1.57, (1.72, 1.62), (.66, .16), .72, (SLATE[1], SLATE[3], SLATE[2]), 4)
    box((.72, .14, .08), (x, y, 2.3), SLATE[0])
    stone_chimney(x-.42, y+.24, 1.7, 2.7, .34)
    # The door and the lit windows.
    b.arch(x-.3, y-.59, .1, .46, .62, "#F3ECDA", .08)
    b.entrance(x-.3, y-.61, .1, .36, .54, "#A4552E")
    b.window(x+.26, y-.585, .5, .36, .3, style="stone")
    for q in (-.22, .28):
        b.window(x+.61, y+q, .5, .28, .3, side=True, style="stone")
    # The sign rides the ridge.
    box((.46, .4, .1), (x+.2, y, 2.33), LOG_D)
    mug(x+.2, y, 2.37, 1.2)
    # A long table by the wall.
    box((.62, .2, .035), (.12, -.78, .34), LOG_E)
    for u in (-.22, .22):
        box((.05, .16, .22), (.12+u, -.78, .22), LOG_D)
    for i in range(3):
        cyl(.035, .08, (-.06+.18*i, -.78, .4), AMBER, 7)
        ball(.038, (-.06+.18*i, -.78, .45), WHITE)
    b.barrel(-.8, -.62, .15, .1)
    b.barrel(.86, .8, .11, .1)


def tavern_4():
    """A music hall: a brick front with a great round window like a shell, gas light and velvet."""
    box((1.92, 1.92, .1), (0, 0, .05), b.slate)
    b.wall("brick", (1.42, 1.3, 1.3), (0, .22, .75), "brick")
    for z in (.72, 1.38):
        box((1.5, 1.38, .06), (0, .22, z), "#F3ECDA")
    hipped(0, .28, 1.4, (1.62, 1.36), (.9, .16), .66, (COPPER[2], COPPER[1]), 4)
    box((.96, .14, .07), (0, .28, 2.07), GOLD)
    # The show front rises to a half circle.
    y, R, zc = -.5, .72, 1.3
    arc = lambda r, m=12: [(r*math.cos(i*math.pi/m), zc+r*math.sin(i*math.pi/m)) for i in range(m+1)]
    b.prism([(-.8, .1), (.8, .1), (.8, zc), *arc(.8), (-.8, zc)], y, .16, "#C04E38")
    p = [(u, y-.09, v) for u, v in arc(.74)[1:-1]]
    pipe(p, .055, "#F3ECDA", 6)
    b.prism([(-.6, zc-.1), (.6, zc-.1), *arc(.6)], y-.09, .05, GOLD)
    for i in range(6):
        a, e = i*math.pi/6+.03, (i+1)*math.pi/6-.03
        c.mesh([(.1*math.cos((a+e)/2), y-.13, zc+.1*math.sin((a+e)/2)), (.56*math.cos(a), y-.13, zc+.56*math.sin(a)), (.58*math.cos((a+e)/2), y-.13, zc+.58*math.sin((a+e)/2)), (.56*math.cos(e), y-.13, zc+.56*math.sin(e))],
               [(0, 1, 2, 3)], (WARM, "#FFB64A")[i % 2])
    for s in (-1, 1):  # posts with copper caps
        box((.22, .26, 1.5), (s*.82, y, .85), "#C04E38")
        for z in (.5, 1.0, 1.58):
            box((.27, .31, .06), (s*.82, y, z), "#F3ECDA")
        spun(((.15, 1.61), (.16, 1.7), (.1, 1.84), (.02, 1.96)), s*.82, y, COPPER[1], 10)
        ball(.04, (s*.82, y, 1.97), GOLD)
    # Canopy, doors and red carpet.
    box((1.2, .5, .06), (0, y-.27, .84), GOLD)
    box((1.12, .44, .05), (0, y-.27, .88), "#B23A4A")
    for i in range(7):
        ball(.036, (-.54+.18*i, y-.52, .84), "#FFE58A")
    for i in range(3):
        ball(.036, (.6, y-.42+.15*i, .84), "#FFE58A")
    for s in (-1, 1):
        cyl(.025, .74, (s*.52, y-.46, .47), IRON, 6)
        b.arch(s*.17, y-.09, .1, .3, .62, GOLD, .05)
        b.arch(s*.17, y-.11, .1, .23, .56, "#1F6F69", .05)
        box((.13, .03, .4), (s*.52, y-.09, .42), (RED, BLUE)[s > 0])
        ball(.05, (s*.52, y-.11, .48), CREAM, scale=(1, .4, 1))
    box((.46, .42, .02), (0, y-.26, .11), "#C4412F")
    for q in (-.1, .3, .7):
        for z in (.5, 1.12):
            b.window(.715, q, z, .22, .36, side=True, flowers=z < 1, style="brick")
    mug(0, y+.02, zc+.79, 1.25)
    gas_lamp(.88, -.86, .1, .6)
    gas_lamp(-.88, -.86, .1, .6)


def tavern_5():
    """A garden cafe: a glass pavilion under a copper bell, tables under parasols, strings of bulbs."""
    box((1.94, 1.94, .08), (0, 0, .04), "#F3ECDA")
    for i in range(6):
        for j in range(6):
            if (i+j) % 2 and (i > 2 or j < 3):
                c.mesh([(-.9+.3*(i+u), -.9+.3*(j+v), .083) for u, v in ((0, 0), (1, 0), (1, 1), (0, 1))], [(0, 1, 2, 3)], "#D9BE8E")
    x0, y0 = -.32, .32
    cyl(.63, .1, (x0, y0, .12), "#E9D6AE", 8, (0, 0, 22.5))
    cyl(.52, .72, (x0, y0, .5), WARM, 8, (0, 0, 22.5))
    for i in range(8):
        a = (i+.5)*tau/8
        x, y = x0+.55*math.cos(a), y0+.55*math.sin(a)
        cyl(.04, .72, (x, y, .5), WHITE, 7)
        if i in (0, 5, 6, 7):
            a = i*tau/8
            for w, z, h, col, r in ((.4, .27, .18, COPPER[1], .5), (.02, .55, .5, WHITE, .49), (.4, .72, .04, WHITE, .49)):
                box((.05, w, h), (x0+r*math.cos(a), y0+r*math.sin(a), z), col, (0, 0, math.degrees(a)))
    b.arch(x0, y0-.52, .17, .3, .52, COPPER[2], .05)
    cyl(.68, .07, (x0, y0, .9), GOLD, 8, (0, 0, 22.5))
    v = ((.78, .92), (.6, 1.06), (.46, 1.24), (.36, 1.42), (.2, 1.52), (.16, 1.56))
    for k in range(5):
        spun((v[k], v[k+1]), x0, y0, COPPER[1+k % 2], 8, False)
    for o in b.parts()[-5:]:
        o.rotation_euler.z = 0
    for i, (x, y) in enumerate(around(12, .74)):
        ball(.038, (x0+x, y0+y, .9), "#FFE58A")
    cyl(.24, .05, (x0, y0, 1.57), GOLD, 12)
    mug(x0, y0, 1.59, 1.25)
    # The garden.
    for x, y, col in ((.56, -.52, (RED, CREAM)), (-.5, -.62, (COPPER[1], CREAM)), (.64, .42, (HONEY, CREAM))):
        table(x, y, .08)
        parasol(x, y, .08, .34, col, .68)
    posts = ((-.9, -.9), (.05, -.9), (.9, -.9), (.9, .0), (.9, .9))
    for x, y in posts:
        cyl(.022, .8, (x, y, .48), GOLD, 6)
    for (x, y), (u, w) in zip(posts, posts[1:]):
        p = [(x+(u-x)*t, y+(w-y)*t, .87-.16*math.sin(math.pi*t)) for t in (0, .25, .5, .75, 1)]
        pipe(p, .01, IRON, 4)
        for q in p[1:4]:
            ball(.035, (q[0], q[1], q[2]-.03), "#FFE58A")
    for x, y in ((-.82, .86), (.4, .88)):
        cyl(.09, .13, (x, y, .14), "#C9683F", 8)
        cone(.13, .02, .4, (x, y, .38), "pine", 8)


def tavern_6():
    """A roof bar: glass below, an open deck with a pergola, lamps and tables on top."""
    soft_box((1.94, 1.94, .08), (0, 0, .04), "#D8D3C6", .03)
    soft_box((1.3, 1.3, .72), (.12, .22, .44), WHITE, .03)
    pane(.12, -.435, .43, 1.08, .56, lines=4)
    pane(.775, .22, .43, 1.06, .56, side=True, lines=4)
    b.arch(-.2, -.5, .08, .3, .5, "#E8724C", .04)
    # The stairs climb along the front.
    for i in range(7):
        box((.17, .26, .06), (-.86+.0*i, -.86+.17*i, .1+.115*i), CEDAR[i % 2])
    # The deck.
    soft_box((1.8, 1.72, .1), (.04, .08, .86), CEDAR[0], .02)
    for i in range(8):
        box((1.74, .014, .012), (.04, -.68+.215*i, .915), CEDAR[1])
    for a, e in (((-.78, -.74), (.9, -.74)), ((.9, -.74), (.9, .9))):
        beam((*a, 1.14), (*e, 1.14), .035, WHITE)
        for i in range(5):
            x, y = a[0]+(e[0]-a[0])*i/4, a[1]+(e[1]-a[1])*i/4
            cyl(.016, .24, (x, y, 1.02), IRON, 5)
    # The bar under a pergola with vines.
    for x in (-.68, .74):
        for y in (.12, .82):
            box((.06, .06, .84), (x, y, 1.33), WHITE)
        box((.07, .96, .07), (x, .47, 1.76), WHITE)
    for i in range(8):
        box((1.62, .045, .05), (.03, .04+.122*i, 1.82), CEDAR[i % 2])
    for i, (x, y) in enumerate(((-.7, .1), (-.5, .3), (-.62, .55), (.72, .1), (.6, .36), (.74, .66), (.3, .82), (-.1, .86))):
        ball(.1, (x, y, 1.88), ("leaf", "leaf_light", "hedge")[i % 3])
        if i % 2:
            ball(.05, (x+.04, y-.07, 1.95), ("flower_pink", "flower_purple")[i//2 % 2])
    box((1.1, .24, .3), (.03, .5, 1.06), CEDAR[1])
    box((1.2, .32, .04), (.03, .48, 1.23), WHITE)
    for i in range(4):
        cyl(.03, .1, (-.36+.26*i, .42, 1.3), (AMBER, "#F2685A", LIME, AMBER)[i], 7)
        cyl(.05, .15, (-.36+.26*i, .24, .99), "#F2685A", 7)
        ball(.045, (-.45+.32*i, .06, 1.7), "#FFE58A")
    mug(.5, -.4, .91, 1.35)
    table(-.42, -.42, .91, seat="#2F9A86")
    hedge_box(.1, -.86, .08, 1.0, .14)
    small_tree(.86, -.82, .08, .7)


def tavern_7():
    """A sky lounge: the mug itself, full of amber light, under a cloud of foam."""
    spun(((.93, 0), (.94, .05), (.86, .11), (.6, .15)), 0, 0, SHELL_D, 24)
    halo(0, 0, .135, .76, .035, GLOW)
    x, y = -.12, .12
    spun(((.34, .13), (.18, .3), (.14, .5), (.3, .66), (.52, .74)), x, y, SHELL, 16)
    spun(((.5, .72), (.8, .78), (.82, .84), (.5, .85)), x, y, SHELL, 22)
    halo(x, y, .79, .83, .03, SUN_GLOW, n=22)
    # Glass full of amber.
    spun(((.5, .84), (.55, .92), (.56, 1.62), (.53, 1.68)), x, y, "#FFB63C", 18)
    for z in (.9, 1.6):
        cyl(.585, .09, (x, y, z), SHELL, 18)
    for i in range(6):
        a = i*tau/6-tau/8
        beam((x+.555*math.cos(a), y+.555*math.sin(a), .9), (x+.555*math.cos(a), y+.555*math.sin(a), 1.6), .05, SHELL)
    for a, z, r in ((-1.15, 1.1, .05), (-1.0, 1.36, .035), (-.05, 1.2, .055), (.1, 1.42, .035), (-.55, 1.3, .04), (-1.8, 1.25, .045)):
        ball(r, (x+.56*math.cos(a), y+.56*math.sin(a), z), "#FFE58A")
    p = [(x+(.55+u)*.7071, y+(.55+u)*.7071, z) for u, z in ((0, 1.52), (.26, 1.5), (.36, 1.27), (.26, 1.04), (0, 1.0))]
    pipe(p, .07, SHELL, 8)
    # The cloud, with a garden terrace round the foot.
    for i, (dx, dy) in enumerate(around(7, .4, .3)):
        c.shade_smooth(ball(.26, (x+dx, y+dy, 1.76+.05*(i % 2)), "#FFFDF4", 2))
    c.shade_smooth(ball(.38, (x, y, 1.9), "#FFFDF4", 2))
    for i, a in enumerate((-2.3, -1.5, -.75, 0)):
        cyl(.05, .1, (x+.69*math.cos(a), y+.69*math.sin(a), .89), ("#F2685A", "#23B5AE")[i % 2], 7)
    # Below: the lit lift door and floating steps.
    b.arch(x, y-.33, .14, .3, .42, SHELL, .2)
    b.arch(x, y-.44, .14, .21, .34, GLOW, .02)
    small_tree(.62, -.4, .13, .75)
    hedge_box(-.52, -.52, .12, .3, .14)
    with b.moving("rings", (x, y, 2.4), b.UP):
        halo(x, y, 2.4, .3, .035, SUN_GLOW, n=16)
        for dx, dy in around(3, .3, .4):
            ball(.05, (x+dx, y+dy, 2.4), GLOW)


# ---- Bakeries, two by two ------------------------------------------------------------------

def oven_mouth(x, y, z, w, h, side=False, rim="#F3ECDA"):
    """An arched oven door with the fire behind it."""
    before = set(b.parts())
    b.arch(0, 0, 0, w+.14, h+.07, rim, .1)
    b.arch(0, -.03, 0, w, h, "#5E2A1E", .1)
    b.arch(0, -.055, 0, w*.74, h*.72, "#F58A24", .08)
    b.arch(0, -.07, 0, w*.42, h*.44, "#FFD65A", .08)
    new = later(before)
    if side:
        b.turn(new, math.pi/2)
    for o in new:
        o.location += b.Vector((x, y, z))


def bakery_2():
    """A great clay oven, a shingled lean-to with the bread."""
    cyl(.96, .05, (0, 0, .025), "#C9AD7C", 16)
    x, y = -.24, .18
    for i, (dx, dy) in enumerate(around(12, .66, .1)):
        box((.3, .2, .24), (x+dx, y+dy, .15), ("#B9B3A4", "#A19B8D", "#CBC4B2")[i % 3], (0, 0, i*30+96))
    cyl(.66, .22, (x, y, .15), "#A19B8D", 12)
    spun(((.66, .24), (.69, .42), (.66, .66), (.55, .9), (.38, 1.08), (.18, 1.17)), x, y, "#D88A55", 18)
    for z, r in ((.46, .695), (.74, .635)):
        cyl(r, .045, (x, y, z), "#FBE3B5", 18)
    spun(((.2, 1.1), (.15, 1.3), (.15, 1.55), (.2, 1.62), (.12, 1.63)), x-.12, y+.16, "#B9683B", 10, False)
    box((.62, .3, .2), (x, y-.68, .15), "#CBC4B2")
    box((.68, .36, .05), (x, y-.68, .26), "#E3DAC4")
    oven_mouth(x, y-.63, .28, .4, .42, rim="#FBE3B5")
    # The loaf lies on a ledge over the mouth.
    box((.86, .34, .07), (x, y-.58, .84), "#B9683B")
    loaf(x, y-.58, .87, 1.18, 0)
    # The lean-to and its table.
    for px, py, h in ((.9, -.62, .78), (.9, .62, .78), (.42, -.62, 1.02)):
        cyl(.04, h, (px, py, h/2+.03), LOG, 6)
    for k in range(4):
        box((.23, 1.5, .06), (.4+.17*k, .0, 1.1-.085*k), SHINGLE[(k+1) % 4], (0, 26, 0))
    box((.36, 1.0, .06), (.74, -.04, .36), LOG_E)
    for py in (-.44, .36):
        box((.28, .07, .3), (.74, py, .19), LOG_D)
    buns(.74, -.04, .39, .92, 5, True, .09)
    # Peel, dough trough, sacks.
    beam((-.86, -.56, .06), (-.62, -.42, 1.05), .035, LOG_E)
    box((.17, .03, .26), (-.6, -.41, 1.1), LOG_E, (0, 14, 0))
    sack(.36, -.78, 1.05, .03)
    sack(.12, -.86, .8, .03)
    for i in range(4):
        cyl(.05, .3, (-.72+.1*(i % 3)+.05*(i//3), -.82, .09+.09*(i//3)), LOG_E, 7, (90, 0, 0))


def bakery_3():
    """An eight-sided stone kitchen under one tall slate cone, its oven bulging out to the east."""
    box((1.9, 1.9, .1), (0, 0, .05), b.slate)
    x, y = -.12, .16
    for k in range(5):
        cyl(.74, .165, (x, y, .18+.16*k), ("#CFC8B6", "#C2BBA8", "#DAD2BE")[k % 3], 8, (0, 0, 22.5))
    for i in range(8):
        a = (i+.5)*tau/8
        box((.17, .17, .92), (x+.74*math.cos(a), y+.74*math.sin(a), .52), "#F3ECDA", (0, 0, math.degrees(a)))
    cyl(.8, .07, (x, y, .97), "#F3ECDA", 8, (0, 0, 22.5))
    for k in range(5):
        lo, hi = .87-.13*k, .87-.13*(k+1)-.03
        cone(lo, hi, .25, (x, y, 1.11+.2*k), SLATE[(1, 3, 2, 3, 2)[k]], 8, (0, 0, 22.5))
    # The smoke lantern.
    cyl(.2, .36, (x, y, 2.18), "#F3ECDA", 8, (0, 0, 22.5))
    for i in (5, 6, 7, 0):
        a = i*tau/8
        box((.04, .07, .2), (x+.185*math.cos(a), y+.185*math.sin(a), 2.2), "#53372A", (0, 0, math.degrees(a)))
    cone(.27, .04, .2, (x, y, 2.45), SLATE[1], 8, (0, 0, 22.5))
    # The shop: a counter of bread under honey stripes, the loaf on its roof.
    box((1.0, .4, .72), (x+.02, -.68, .46), "#DAD2BE")
    box((1.1, .52, .06), (x+.02, -.68, .85), SLATE[1])
    box((.62, .04, .34), (x+.16, -.885, .55), WARM)
    box((.7, .14, .06), (x+.16, -.92, .37), LOG_E)
    buns(x+.16, -.93, .4, .64, 4, r=.075)
    awning(x+.02, -.89, .84, 1.06, .2, .12, 7, (HONEY, CREAM), hem=.05)
    box((.2, .04, .5), (x-.33, -.89, .36), "#35607F")
    loaf(x+.02, -.68, .87, 1.45, 12)
    # The oven.
    spun(((.36, .1), (.38, .3), (.34, .52), (.2, .68), (.06, .73)), .62, .2, "#C9774A", 14)
    oven_mouth(.93, .2, .16, .26, .32, True)
    sack(.66, -.68, 1.05, .1)
    sack(.82, -.46, .85, .1)
    for i in range(5):
        cyl(.05, .3, (.8, .72+.1*(i % 3-1)+.05*(i//3), .16+.09*(i//3)), LOG_E, 7, (0, 90, 0))


def bakery_4():
    """A steam bakery: a brick bottle oven behind a bright shop."""
    box((1.92, 1.92, .1), (0, 0, .05), b.slate)
    x, y = -.18, .36
    prof = [(.6, .1), (.63, .4), (.62, .75), (.54, 1.05), (.4, 1.35), (.27, 1.65), (.2, 1.95), (.2, 2.15)]
    for k in range(len(prof)-1):
        spun((prof[k], prof[k+1]), x, y, ("#C9563C", "#DA6545", "#B84733")[k % 3], 16, False)
    for z, r in ((.72, .64), (1.33, .425)):
        cyl(r, .06, (x, y, z), IRON, 16)
    cyl(.27, .08, (x, y, 2.16), "#F3ECDA", 14)
    cyl(.17, .02, (x, y, 2.21), "soil_dark", 12)
    # Bricks that stand out of the bottle.
    for i in range(16):
        a, z = -2.4+.23*i, .9+.17*(i*5 % 7)
        r = .64-.0*z
        for (r0, z0), (r1, z1) in zip(prof, prof[1:]):
            if z0 <= z <= z1:
                r = r0+(r1-r0)*(z-z0)/(z1-z0)
        box((.025, .15, .06), (x+r*math.cos(a), y+r*math.sin(a), z), ("#EE8A66", "#A03A2A")[i % 2], (0, 0, math.degrees(a)))
    # The shop.
    b.wall("brick", (1.7, .62, .74), (0, -.46, .47), "brick")
    box((1.8, .72, .08), (0, -.46, .87), "#F3ECDA")
    box((1.6, .52, .03), (0, -.46, .92), COPPER[2])
    for u, w in ((-.5, .5), (.42, .66)):
        box((w+.06, .04, .4), (u, -.78, .44), "#1F6F69")
        box((w, .05, .34), (u, -.785, .44), WARM)
        box((w+.08, .14, .05), (u, -.82, .24), "#F3ECDA")
        buns(u, -.83, .265, w, 3 if w < .6 else 4, r=.07)
    b.entrance(-.07, -.77, .1, .28, .52, "#1F6F69")
    awning(0, -.77, .84, 1.7, .24, .13, 11, (HONEY, CREAM), hem=.05)
    oven_mouth(.86, -.42, .12, .3, .4, True)
    loaf(.12, -.5, .93, 1.4, 20)
    # The steam pipe and the gauge.
    pipe([(.4, .3, .12), (.62, .3, .16), (.68, .3, .4), (.68, .3, 1.1), (.6, .3, 1.24), (.2, .32, 1.28)], .055, "#D08B3E", 7)
    cyl(.17, .62, (.72, .66, .44), "#D08B3E", 12)
    ball(.17, (.72, .66, .75), "#D08B3E", 2, (1, 1, .6))
    for z in (.26, .62):
        cyl(.18, .04, (.72, .66, z), GOLD, 12)
    cyl(.07, .05, (.72, .48, .5), WHITE, 10, (90, 0, 0))
    gas_lamp(.88, -.88, .1, .5)


def bakery_5():
    """A cake house: three round white tiers with icing, pearls of light, and the loaf on top."""
    cyl(.95, .08, (0, 0, .04), "#F3ECDA", 20)
    rose, deep = "#F4A6B4", "#D9708A"
    tiers = ((.82, .1, .78), (.6, .9, 1.36), (.39, 1.46, 1.84))
    for k, (r, z0, z1) in enumerate(tiers):
        cyl(r, z1-z0+.02, (0, 0, (z0+z1)/2), ("#FFF6E2", rose, "#FFF6E2")[k], 20)
        cyl(r+.075, .07, (0, 0, z1+.03), "#FFFBEF", 20)
        cyl(r+.045, .05, (0, 0, z1+.085), GOLD if k == 1 else COPPER[1], 20)
        # Icing hangs from the edge in drops.
        n = (18, 14, 10)[k]
        for i in range(n):
            a = i*tau/n
            if -2.5 < math.atan2(math.sin(a), math.cos(a)) < 1:
                ball(.085-.012*k, ((r+.03)*math.cos(a), (r+.03)*math.sin(a), z1-.03), (rose, "#FFFBEF", rose)[k] if i % 2 else (deep, "#FFFBEF", deep)[k], scale=(1, 1, 1.35 if i % 2 else .9))
            ball(.034, ((r+.07)*math.cos(a), (r+.07)*math.sin(a), z1+.13), "#FFE58A")
    # Shop windows, the door and honey cloths.
    for a in (-170, -130, -50, -10, 30):
        t = math.radians(a)
        for r, w, z, h, col in ((.815, .4, .42, .4, COPPER[2]), (.83, .33, .43, .32, WARM)):
            box((.04, w, h), (r*math.cos(t), r*math.sin(t), z), col, (0, 0, a))
        for u in (-.09, .09):
            ball(.07, (.86*math.cos(t)-u*math.sin(t), .86*math.sin(t)+u*math.cos(t), .32), CRUST, scale=(1, 1, .8))
    b.arch(0, -.82, .08, .42, .6, GOLD, .08)
    b.entrance(0, -.84, .08, .32, .52, COPPER[2])
    for a in (-135, -90, -45, 0):
        t = math.radians(a)
        for col, w, h, r in (("#FFFBEF", .2, .3, .595), ("#FFC35B", .14, .24, .605)):
            box((.04, w, h), (r*math.cos(t), r*math.sin(t), 1.1), col, (0, 0, a))
    for a in (-90, -45, 0):
        t = math.radians(a)
        box((.04, .12, .22), (.385*math.cos(t), .385*math.sin(t), 1.62), "#FFC35B", (0, 0, a))
    for i, (x, y) in enumerate(around(6, .66, .3)):
        ball(.075, (x, y, .95), "#D8334A")
    cyl(.2, .06, (0, 0, 1.97), GOLD, 12)
    loaf(0, 0, 2.0, 1.3)


def bakery_6():
    """A bakery under steps of ripe wheat, all glass in front."""
    soft_box((1.94, 1.94, .08), (0, 0, .04), "#D8D3C6", .03)
    steps_ = ((-.62, .5, .3), (-.06, .66, .86), (.56, .62, 1.42))
    for k, (y, d, z) in enumerate(steps_):
        soft_box((1.74, d, z-.06), (0, y, .06+z/2), (CEDAR[0], WHITE, CEDAR[0])[k], .02)
        for s in (-1, 1):  # planter edges
            box((1.78, .05, .1), (0, y+s*(d/2-.02), z+.05), WHITE)
            box((.05, d, .1), (s*.865, y, z+.05), WHITE)
    wheat(-.3, -.62, .32, .96, .36, 7, 2, .2)
    wheat(-.0, -.02, .88, 1.6, .46, 11, 3, .22)
    for i in range(9):
        box((.02, .012, .22), (-.8+.13*i, -.876, .21), CEDAR[1])
    for x, z in ((-.62, .1), (-.2, .1)):
        box((.3, .1, .1), (x, -.92, z+.03), WHITE)
        for i in range(3):
            ball(.065, (x-.09+.09*i, -.92, z+.11), ("leaf", "flower_red", "leaf_light")[i])
    # Glass and warm bread between the steps.
    pane(-.12, -.385, .66, 1.4, .36, lines=5)
    for i in range(3):
        buns(-.56+.44*i, -.45, .52, .3, 2, r=.055)
    pane(0, .255, 1.18, 1.6, .34, lines=6)
    pane(.872, -.04, .5, .5, .52, side=True, lines=2)
    pane(.872, .56, .74, .46, 1.0, side=True, lines=2)
    # The way in cuts through the lowest step.
    box((.42, .56, .3), (.6, -.62, .2), CEDAR[1])
    b.arch(.6, -.89, .08, .3, .56, WHITE, .16)
    b.arch(.6, -.96, .08, .22, .48, "#E8724C", .04)
    awning(.6, -.86, .74, .46, .16, .07, 5, (HONEY, CREAM), hem=.04)
    # The roof: panels, a chimney of glass, the loaf over all.
    solar(-.52, .62, 1.44, .56, .42)
    cyl(.09, .5, (.72, .72, 1.68), WHITE, 10)
    cyl(.11, .05, (.72, .72, 1.93), CEDAR[1], 10)
    cyl(.32, .06, (.22, .5, 1.5), WHITE, 14)
    loaf(.22, .5, 1.53, 1.35)


def bakery_7():
    """A golden loaf of a house on slim legs, fresh bread riding a ring beneath it."""
    spun(((.93, 0), (.94, .05), (.86, .11), (.6, .15)), 0, 0, SHELL_D, 24)
    halo(0, 0, .135, .78, .035, GLOW)
    # The house is the loaf: round lit windows along its side, three cuts of light over its back.
    before = set(b.parts())
    n, m = 12, 14
    def crust(t, w):
        """Along the loaf, t from -1 to 1; around it, w from 0 at the top."""
        g = (1-abs(t)**2.6)**.5
        side = math.copysign(abs(math.sin(w))**.8, math.sin(w))
        return 1.02*t, .47*g*side, 1.24+(.52 if math.cos(w) > 0 else .3)*(.25+.75*g)*math.cos(w)
    ts = [math.sin(math.pi*(i/m-.5)*.985) for i in range(m+1)]
    v = [crust(t, k*tau/n) for t in ts for k in range(n)]
    o = solid(v, [(i*n+k, i*n+(k+1) % n, (i+1)*n+(k+1) % n, (i+1)*n+k) for i in range(m) for k in range(n)]+[tuple(range(n)), tuple(range(m*n, m*n+n))], CRUST)
    c.shade_smooth(o)
    for k in (-1, 0, 1):
        q = []
        for i in range(7):
            w = math.radians(-66+22*i)
            x, y, z = crust(k*.47+.05*(i-3), w)
            q.append((x, y*1.02, z+.012))
        pipe(q, .05, "#FFF3C4", 6)
    for i in range(6):
        t = -.7+.28*i
        x, y, z = crust(t, math.radians(-88))
        a = math.degrees(math.atan2(.47*1.3*abs(t)**1.6*math.copysign(1, t), 1.02))
        cyl(.105, .05, (x, y, z), SHELL, 12, (90, 0, a))
        cyl(.075, .07, (x, y, z), WARM, 12, (90, 0, a))
    cyl(.42, .12, (0, 0, .92), SHELL, 16).scale = (1.5, .8, 1)
    for o in later(before):
        o.matrix_world = b.Matrix.Rotation(tau/8, 4, 'Z') @ b.Matrix.Translation((0, .03, 0)) @ o.matrix_basis
    # Legs and the lift.
    for s in (-1, 1):
        for t in (-1, 1):
            u, w = s*.42, t*.16
            x, y = (u-w)*.7071, (u+w)*.7071
            beam((x*1.25, y*1.25, .12), (x, y, .86), .07, SHELL)
    spun(((.24, .14), (.16, .3), (.16, .7), (.26, .8)), 0, 0, GLASS, 12)
    # Bread on a floating ring.
    with b.moving("rings", (0, 0, .42), b.UP):
        halo(0, 0, .4, .66, .07, SHELL, .35, 24)
        halo(0, 0, .435, .66, .025, SUN_GLOW, .5, 24)
        for i, (x, y) in enumerate(around(9, .66)):
            ball(.09, (x, y, .49), (CRUST, "#F2B65E")[i % 2], scale=(1.1, 1.1, .8))


# ---- Windmills, two by two ------------------------------------------------------------------

def spin(hub, angles, build):
    """Build one arm that points up from the origin, and set copies of it round the hub."""
    for a in angles:
        before = set(b.parts())
        build()
        for o in later(before):
            o.matrix_world = b.Matrix.Translation(hub) @ b.Matrix.Rotation(a, 4, 'Y') @ o.matrix_basis


def flat(points, color, depth=.03, twist=0.):
    """A flat blade in the plane that faces the player; `twist` leans one edge back."""
    n = len(points)
    return solid([(x, y+x*twist, z) for y in (-depth/2, depth/2) for x, z in points],
                 [tuple(range(n)), tuple(range(n, 2*n))]+[(i, (i+1) % n, n+(i+1) % n, n+i) for i in range(n)], color)


def windmill_3():
    """A stone tower mill with four big cloth sails and a slate cap."""
    cyl(.92, .08, (0, 0, .04), b.slate, 14)
    x, y = 0, .16
    for k in range(8):
        r = .64-.032*k
        cone(r, r-.02, .19, (x, y, .17+.182*k), ("#CFC8B6", "#C2BBA8", "#DAD2BE", "#BBB4A2")[k*3 % 4], 12)
    for i in range(20):
        a, k = -2.6+.7*(i % 5), 2*(i//5)+1
        r = .635-.032*k
        box((.05, .2, .11), (x+r*math.cos(a+.2*(i//5 % 2)), y+r*math.sin(a+.2*(i//5 % 2)), .17+.182*k), "#ECE5D2", (0, 0, math.degrees(a+.2*(i//5 % 2))))
    cyl(.5, .08, (x, y, 1.62), "#F3ECDA", 12)
    for k in range(4):
        cone(.58-.14*k, max(.58-.14*(k+1)-.02, .03), .19, (x, y, 1.74+.155*k), SLATE[(1, 3, 2, 3)[k]], 12)
    ball(.055, (x, y, 2.32), GOLD)
    # The wooden gallery.
    ring_wall(x, y, .74, .5, .78, .05, LOG, 12)
    for i in range(12):
        a = i*tau/12
        px, py = x+.75*math.cos(a), y+.75*math.sin(a)
        if -2.9 < math.atan2(math.sin(a), math.cos(a)) < 1.2:
            cyl(.018, .18, (px, py, .88), LOG_D, 5)
            beam((x+.6*math.cos(a), y+.6*math.sin(a), .52), (px, py, .74), .045, LOG_D)
    pipe([(x+.75*math.cos(a), y+.75*math.sin(a), .97) for a in [-2.7+i*.33 for i in range(12)]], .018, LOG_E, 5)
    b.arch(-.2, y-.6, .08, .42, .56, "#F3ECDA", .1)
    b.entrance(-.2, y-.63, .08, .32, .48, "#35607F")
    b.window(.49, y, 1.2, .2, .26, side=True, style="stone", flowers=True)
    hub = (0, -.5, 1.62)
    cyl(.09, .36, (0, -.35, 1.62), LOG_D, 9, (90, 0, 0))
    with b.moving("sails", hub, b.FRONT):
        def arm():
            box((.055, .05, 1.0), (0, 0, .5), LOG_D)
            box((.25, .02, .72), (.14, -.02, .6), CREAM)
            box((.255, .024, .17), (.14, -.021, .82), RED)
            for i in range(4):
                box((.28, .03, .02), (.13, -.03, .27+.2*i), LOG)
            box((.02, .03, .74), (.265, -.03, .6), LOG)
        spin(hub, [i*tau/4+.42 for i in range(4)], arm)
        ball(.085, (0, -.54, 1.62), GOLD)
    sack(.56, -.72, 1.25, .08)
    sack(.8, -.46, 1.0, .08)
    wheat(-.66, -.62, .07, .34, .34, 3, 3, .26)


def windmill_4():
    """An iron wind pump: a many-bladed wheel on a lattice mast over a brick mill room."""
    iron = "#2C6E6A"
    box((1.9, 1.9, .1), (0, 0, .05), b.slate)
    x, y = -.1, .2
    b.wall("brick", (1.2, 1.1, .62), (x, y, .41), "brick")
    box((1.3, 1.2, .07), (x, y, .74), "#F3ECDA")
    hipped(x, y, .77, (1.24, 1.14), (.7, .6), .26, (CLAY[1], CLAY[3]), 2)
    # The mast.
    leg = lambda z: .4-.3*(z-.8)/1.25
    for sx in (-1, 1):
        for sy in (-1, 1):
            beam((x+sx*leg(.8), y+sy*leg(.8), .8), (x+sx*leg(2.05), y+sy*leg(2.05), 2.05), .06, iron)
    zs = (1.0, 1.38, 1.72, 2.02)
    for k, z in enumerate(zs):
        q = leg(z)
        for s in (-1, 1):
            box((2*q, .04, .04), (x, y+s*q, z), iron)
            box((.04, 2*q, .04), (x+s*q, y, z), iron)
        if k < 3:
            w = leg(zs[k+1])
            for s in (-1, 1):
                beam((x-s*q, y-q, z), (x+s*w, y-w, zs[k+1]), .025, GOLD)
                beam((x+q, y-s*q, z), (x+w, y+s*w, zs[k+1]), .025, GOLD)
    cyl(.022, 1.2, (x, y, 1.4), GOLD, 6)
    # Head, tail and wheel.
    hub = (x, y-.42, 2.08)
    cyl(.1, .5, (x, y-.12, 2.08), iron, 10, (90, 0, 0))
    beam((x, y+.1, 2.08), (x, y+.5, 2.12), .045, iron)
    solid([(x+d, yy, z) for d in (-.02, .02) for yy, z in ((y+.38, 2.0), (y+.74, 1.9), (y+.74, 2.42), (y+.38, 2.26))],
          [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], RED)
    with b.moving("sails", hub, b.FRONT):
        n = 14
        def blade():
            flat([(-.045, .24), (.045, .24), (.13, .76), (-.09, .76)], CREAM, .025, .5)
        def red():
            flat([(-.045, .24), (.045, .24), (.13, .76), (-.09, .76)], RED, .025, .5)
        spin(hub, [i*tau/n for i in range(n) if i % 7], blade)
        spin(hub, [0, tau/2], red)
        for r in (.3, .66):
            p = [(hub[0]+r*math.cos(i*tau/20), hub[1]+.03, hub[2]+r*math.sin(i*tau/20)) for i in range(21)]
            pipe(p, .022, iron, 4)
        cyl(.1, .1, hub, GOLD, 10, (90, 0, 0))
    b.arch(x-.28, y-.57, .1, .4, .54, "#F3ECDA", .08)
    b.entrance(x-.28, y-.59, .1, .3, .46, "#1F6F69")
    b.window(x+.26, y-.555, .44, .3, .3, style="brick")
    b.window(x+.61, y, .44, .3, .3, side=True, style="brick", flowers=True)
    # Flour runs down a chute into sacks.
    pipe([(x+.6, y-.36, .66), (.72, -.3, .56), (.74, -.42, .42)], (.075, .065, .06), "#D08B3E", 8)
    sack(.74, -.5, 1.0, .1)
    sack(.46, -.74, 1.2, .1)
    sack(.76, -.8, .95, .1)
    wheat(-.62, -.72, .1, .5, .28, 4, 2, .26)


def windmill_5():
    """A white wind engine that makes light: copper blades in a golden ring of bulbs."""
    cyl(.95, .08, (0, 0, .04), "#F3ECDA", 16)
    x, y = -.12, .2
    spun(((.5, .08), (.46, .2), (.32, .8), (.24, 1.5), (.21, 2.0)), x, y, WHITE, 12, False)
    for z, r in ((.2, .5), (.82, .345), (1.48, .27), (1.98, .245)):
        cyl(r, .07, (x, y, z), GOLD, 12)
    spun(((.26, 2.0), (.31, 2.12), (.28, 2.28), (.15, 2.42), (.04, 2.5)), x, y, COPPER[1], 12, False)
    ball(.055, (x, y, 2.54), GOLD)
    for z, t in ((.56, .385), (1.14, .285), (1.72, .235)):
        for side in (False, True):
            at = (x+t, y, z) if side else (x, y-t, z)
            box((.05, .15, .24) if side else (.15, .05, .24), at, COPPER[2])
            box((.07, .1, .18) if side else (.1, .07, .18), at, "#FFDE86")
    # The engine house.
    box((.78, .7, .5), (.5, .34, .33), WHITE)
    box((.86, .78, .06), (.5, .34, .59), "#E9D6AE")
    v = [(.5-.41*math.cos(i*math.pi/8), .62+.24*math.sin(i*math.pi/8)) for i in range(9)]
    b.prism(v, .34, .74, COPPER[2])
    cyl(.17, .05, (.5, -.015, .38), GOLD, 14, (90, 0, 0))
    cyl(.135, .06, (.5, -.02, .38), "#FFE58A", 14, (90, 0, 0))
    for y0 in (.18, .5):
        b.window(.895, y0, .34, .2, .28, side=True, style="brick")
    # The wheel.
    hub = (x, y-.44, 2.02)
    cyl(.09, .3, (x, y-.28, 2.02), GOLD, 10, (90, 0, 0))
    with b.moving("sails", hub, b.FRONT):
        def blade():
            flat([(-.04, .1), (.05, .1), (.2, .5), (.17, .84), (-.03, .84)], COPPER[1], .035, .35)
            flat([(-.045, .1), (-.01, .1), (.0, .84), (-.05, .84)], COPPER[0], .05)
        spin(hub, [i*tau/6 for i in range(6)], blade)
        p = [(hub[0]+.86*math.cos(i*tau/28), hub[1], hub[2]+.86*math.sin(i*tau/28)) for i in range(29)]
        pipe(p, .032, GOLD, 5)
        for i in range(12):
            a = i*tau/12
            ball(.045, (hub[0]+.86*math.cos(a), hub[1]-.045, hub[2]+.86*math.sin(a)), "#FFE58A")
        ball(.11, (hub[0], hub[1]-.02, hub[2]), GOLD, 2)
    # A lit lamp, flour and wheat.
    gas_lamp(.72, -.62, .08, .72, COPPER[2])
    sack(.3, -.7, 1.15, .08)
    sack(.52, -.52, .95, .08)
    wheat(-.52, -.6, .08, .5, .3, 4, 2, .26)


def windmill_6():
    """Two slim white turbines over a wheat garden and a glass mill room."""
    soft_box((1.94, 1.94, .08), (0, 0, .04), "#D8D3C6", .03)
    soft_box((1.78, 1.78, .05), (0, 0, .1), "#8CC752", .02)
    def turbine(name, x, y, z, r, turn):
        spun(((.13, .1), (.095, z*.5), (.065, z)), x, y, WHITE, 12)
        cyl(.19, .06, (x, y, .14), "#D8D3C6", 12)
        soft_box((.17, .4, .18), (x, y-.03, z+.03), WHITE, .05)
        hub = (x, y-.25, z+.03)
        with b.moving(name, hub, b.FRONT):
            def blade():
                flat([(-.045, .04), (.05, .04), (.125, r*.26), (.07, r*.8), (-.02, r*.8), (-.05, r*.3)], WHITE, .04, .3)
                flat([(-.02, r*.8), (.07, r*.8), (.025, r), (-.008, r)], "#F2685A", .041, .3)
            spin(hub, [turn+i*tau/3 for i in range(3)], blade)
            ball(.1, hub, "#F2685A", 2)
    turbine("sails", -.28, .02, 2.15, .86, .35)
    turbine("rotor", .58, .34, 1.5, .57, .9)
    # The mill room.
    soft_box((.74, .62, .46), (-.52, .5, .35), CEDAR[0], .02)
    pane(-.52, .185, .34, .54, .3, lines=3)
    soft_box((.86, .74, .06), (-.52, .5, .61), WHITE, .02)
    solar(-.52, .48, .63, .56, .4)
    # Wheat in curved strips.
    wheat(-.42, -.5, .12, .84, .66, 7, 4, .26)
    box((.12, .74, .02), (.14, -.5, .13), "#EFE6CF")
    hedge_box(.52, -.76, .12, .54, .15)
    small_tree(.74, -.24, .12, .95)
    sack(.12, .5, 1.1, .12)
    sack(.24, .3, .9, .12)


def windmill_7():
    """A ring turbine: blades of light turn inside a white shell above a field of wheat."""
    spun(((.93, 0), (.94, .05), (.86, .11), (.8, .14)), 0, 0, SHELL_D, 26)
    cyl(.78, .02, (0, 0, .135), "soil", 22)
    halo(0, 0, .145, .83, .03, GLOW, n=24)
    for k, (r, n) in enumerate(((.7, 18), (.55, 14), (.4, 9))):
        for i, (x, y) in enumerate(around(n, r, .1*k)):
            cone(.055, .03, .24, (x, y, .26), ("#E6C24A", "#F2D468", "#D7A936")[(i+k) % 3], 5)
    # The cradle.
    for s in (-1, 1):
        pipe([(0, s*.1, .14), (s*.14, 0, .4), (s*.4, 0, .58), (s*.62, 0, .8)], (.13, .11, .09, .07), SHELL, 9)
    # The ring: a wide duct that faces the player.
    zc, n = 1.42, 26
    prof = ((.74, -.2), (.86, -.17), (.9, 0), (.86, .19), (.76, .22), (.7, 0))
    v = [(r*math.cos(i*tau/n), y, zc+r*math.sin(i*tau/n)) for r, y in prof for i in range(n)]
    m = len(prof)
    o = solid(v, [(k*n+i, k*n+(i+1) % n, ((k+1) % m)*n+(i+1) % n, ((k+1) % m)*n+i) for k in range(m) for i in range(n)], SHELL)
    c.shade_smooth(o)
    for r, y, col in ((.795, -.2, GLOW), (.91, .0, SUN_GLOW)):
        pipe([(r*math.cos(i*tau/n), y, zc+r*math.sin(i*tau/n)) for i in range(n+1)], .028, col, 5)
    for i in range(3):
        a = i*tau/3+tau/4
        beam((0, .12, zc), (.74*math.cos(a), .12, zc+.74*math.sin(a)), .05, SHELL_D)
    with b.moving("sails", (0, -.04, zc), b.FRONT):
        def blade():
            flat([(-.04, .08), (.06, .08), (.24, .42), (.2, .68), (-.06, .66), (.02, .4)], "#FFD98A", .035, .4)
            flat([(-.045, .08), (-.01, .08), (.045, .4), (-.03, .66), (-.08, .66), (.0, .4)], GLOW, .05, .4)
        spin((0, -.04, zc), [i*tau/5+.2 for i in range(5)], blade)
        ball(.13, (0, -.07, zc), SHELL, 2)
        ball(.07, (0, -.18, zc), SUN_GLOW)
    # Little silver sacks wait on a floating tray.
    halo(.6, -.62, .3, .2, .035, GLOW, n=14)
    cyl(.19, .04, (.6, -.62, .32), SHELL, 14)
    sack(.54, -.6, .8, .34)
    sack(.68, -.66, .7, .34)


# ---- Clock towers, two by two ----------------------------------------------------------------

def dial(x, y, z, r, d, rim=GOLD, face="#FFFBEE", mark="#3A2C28", lit=None, sides=2, hour=-55, minute=55):
    """The clock tower's sign: a big dial `d` before the middle (x, y), on the front and on the right-hand side."""
    for side in range(sides):
        before = set(b.parts())
        cyl(r*1.14, .07, (0, -d, z), rim, 22, (90, 0, 0))
        cyl(r, .05, (0, -d-.025, z), face, 22, (90, 0, 0))
        for i in range(12):
            a = i*tau/12
            big = i % 3 == 0
            box((r*(.12 if big else .07), .02, r*(.24 if big else .13)), (r*.8*math.sin(a), -d-.055, z+r*.8*math.cos(a)), lit or mark, (0, i*30, 0))
        for deg, long, w in ((hour, .5, .13), (minute, .74, .09)):
            a = math.radians(deg)
            beam((-r*.12*math.sin(a), -d-.075, z-r*.12*math.cos(a)), (r*long*math.sin(a), -d-.075, z+r*long*math.cos(a)), r*w, mark)
        ball(r*.11, (0, -d-.09, z), rim)
        new = later(before)
        if side:
            b.turn(new, math.pi/2)
        for o in new:
            o.location += b.Vector((x, y, 0))


def clock_tower_3():
    """A stone bell tower with a sundial on each sunny wall."""
    box((1.7, 1.7, .1), (0, 0, .05), b.slate)
    box((1.4, 1.4, .1), (0, 0, .15), "#D7CDB5")
    b.wall("stone", (1.02, 1.02, .86), (0, 0, .63), "stone")
    box((1.14, 1.14, .08), (0, 0, 1.08), "#F3ECDA")
    b.wall("stone", (.86, .86, .98), (0, 0, 1.6), "stone")
    box((1.0, 1.0, .09), (0, 0, 2.12), "#F3ECDA")
    for s in (-1, 1):
        for t in (-1, 1):
            if s > 0 or t < 0:
                for k in range(3):
                    box((.2, .2, .13), (s*.48, t*.48, .3+.27*k), "#F3ECDA")
                    box((.17, .17, .13), (s*.4, t*.4, 1.24+.29*k), "#F3ECDA")
    # The open belfry.
    for s in (-1, 1):
        for t in (-1, 1):
            box((.13, .13, .72), (s*.41, t*.41, 2.51), "#E9E1CD")
    box((.98, .98, .08), (0, 0, 2.9), "#F3ECDA")
    beam((-.4, 0, 2.82), (.4, 0, 2.82), .08, LOG_D)
    hipped(0, 0, 2.94, (1.02, 1.02), (.05, .05), .62, (SLATE[1], SLATE[3], SLATE[2], SLATE[3]), 4)
    ball(.07, (0, 0, 3.62), GOLD)
    with b.moving("bell", (0, 0, 2.8), b.ACROSS):
        spun(((.33, 2.27), (.27, 2.36), (.22, 2.58), (.14, 2.71), (.04, 2.77)), 0, 0, GOLD, 14)
        ball(.07, (0, 0, 2.25), "#B4772A")
    # The sundials: a gold sun, hour lines and a blade that throws the shadow.
    for side in range(2):
        before = set(b.parts())
        cyl(.37, .06, (0, -.44, 1.62), GOLD, 20, (90, 0, 0))
        cyl(.32, .06, (0, -.455, 1.62), "#FFFBEE", 20, (90, 0, 0))
        for i in range(9):
            a = math.radians(-100+25*i+180)
            box((.03, .02, .11), (.24*math.sin(a), -.49, 1.62+.24*math.cos(a)), "#35607F", (0, math.degrees(a), 0))
        flat([(-.015, 0), (.015, 0), (.13, -.26), (.1, -.27)], "#6A5A50", .01)
        b.parts()[-1].location = (0, -.49, 1.7)
        solid([(-.018, -.48, 1.8), (.018, -.48, 1.8), (.018, -.48, 1.5), (-.018, -.48, 1.5), (-.018, -.7, 1.52), (.018, -.7, 1.52)],
              [(0, 1, 2, 3), (0, 1, 5, 4), (2, 3, 4, 5), (0, 3, 4), (1, 2, 5)], "#D9942F")
        ball(.05, (0, -.5, 1.74), GOLD)
        if side:
            b.turn(later(before), math.pi/2)
    b.arch(0, -.515, .2, .52, .68, "#F3ECDA", .1)
    b.entrance(0, -.54, .2, .4, .58, "#35607F")
    steps(0, -.62, 2, .6)
    b.window(.52, 0, .66, .26, .36, side=True, style="stone", flowers=True)
    for x, y in ((-.68, -.66), (.68, -.66), (.68, .66)):
        b.shrub(x, y, .15)
        ball(.055, (x-.03, y-.1, .24), "flower_yellow")


def gear(x, y, z, r, color, teeth=10):
    cyl(r, .07, (x, y, z), color, 2*teeth, (90, 0, 0))
    for i in range(teeth):
        a = i*tau/teeth
        box((r*.26, .07, r*.3), (x+r*1.06*math.sin(a), y, z+r*1.06*math.cos(a)), color, (0, math.degrees(a), 0))
    cyl(r*.66, .075, (x, y, z), "#8E5A28", 14, (90, 0, 0))
    for i in range(3):
        box((r*.16, .085, r*1.4), (x, y, z), color, (0, 60*i, 0))
    cyl(r*.24, .11, (x, y, z), IRON, 10, (90, 0, 0))


def clock_tower_4():
    """A brick foot, an open iron works with turning gears, the great clock and a copper spire."""
    iron = "#2C6E6A"
    box((1.7, 1.7, .1), (0, 0, .05), b.slate)
    b.wall("brick", (1.1, 1.1, .74), (0, 0, .47), "brick")
    for z in (.14, .87):
        box((1.22, 1.22, .09), (0, 0, z), "#F3ECDA")
    b.arch(0, -.555, .1, .5, .64, "#F3ECDA", .1)
    b.entrance(0, -.58, .1, .38, .54, "#1F6F69")
    b.window(.56, 0, .5, .3, .38, side=True, style="brick", flowers=True)
    # The works.
    box((.36, .36, 1.0), (0, .12, 1.4), "#6B3A2C")
    for s in (-1, 1):
        for t in (-1, 1):
            box((.1, .1, 1.02), (s*.45, t*.45, 1.42), iron)
            box((.16, .16, .08), (s*.45, t*.45, .95), GOLD)
    for side in range(2):
        before = set(b.parts())
        for s in (-1, 1):
            beam((s*.42, -.45, 1.9), (s*.16, -.45, 1.66) if s < 5 else 0, .04, iron)
        pipe([(.42*math.cos(i*math.pi/8), -.45, 1.5+.36*math.sin(i*math.pi/8)) for i in range(9)], .032, GOLD, 5)
        if side:
            b.turn(later(before), math.pi/2)
    with b.moving("gear", (-.08, -.36, 1.36), b.FRONT):
        gear(-.08, -.36, 1.36, .3, GOLD, 11)
    gear(.27, -.3, 1.64, .15, "#D08B3E", 8)
    before = set(b.parts())
    gear(.06, -.38, 1.36, .27, "#D08B3E", 10)
    gear(-.24, -.32, 1.64, .15, GOLD, 8)
    b.turn(later(before), math.pi/2)
    # The clock room.
    box((1.12, 1.12, .1), (0, 0, 1.97), "#F3ECDA")
    b.wall("brick", (1.0, 1.0, .92), (0, 0, 2.47), "brick")
    for s in (-1, 1):
        for t in (-1, 1):
            box((.17, .17, .98), (s*.47, t*.47, 2.47), "#F3ECDA")
            cone(.12, .02, .3, (s*.5, t*.5, 3.18), COPPER[1], 6)
            ball(.04, (s*.5, t*.5, 3.35), GOLD)
    box((1.16, 1.16, .1), (0, 0, 2.98), "#F3ECDA")
    dial(0, 0, 2.47, .36, .53, face="#FFF0B8")  # lit after dark
    hipped(0, 0, 3.03, (1.06, 1.06), (.44, .44), .4, (COPPER[2], COPPER[1]), 3)
    box((.4, .4, .16), (0, 0, 3.5), WARM)
    for s in (-1, 1):
        for t in (-1, 1):
            box((.07, .07, .2), (s*.19, t*.19, 3.5), iron)
    hipped(0, 0, 3.6, (.56, .56), (.04, .04), .56, (COPPER[2], COPPER[1]), 3)
    ball(.06, (0, 0, 4.2), GOLD)
    gas_lamp(-.7, -.7, .1, .6)
    gas_lamp(.7, -.7, .1, .6)


def clock_tower_5():
    """A white column that carries a great golden clock with a dial to every street."""
    for r, z in ((.92, .05), (.76, .14), (.6, .23)):
        cyl(r, .1, (0, 0, z), "#F3ECDA", 20)
    # A ring of flowers on the second step.
    for i, (x, y) in enumerate(around(16, .68, .1)):
        ball(.075, (x, y, .24), ("leaf", "flower_red", "leaf_light", "flower_yellow")[i % 4])
    spun(((.44, .28), (.42, .42), (.3, .5), (.27, 1.6), (.36, 1.72), (.42, 1.76)), 0, 0, WHITE, 16, False)
    for i in range(12):
        a = i*tau/12
        beam((.305*math.cos(a), .305*math.sin(a), .54), (.28*math.cos(a), .28*math.sin(a), 1.56), .05, "#E9D6AE")
    for z, r in ((.46, .4), (1.1, .33), (1.66, .37)):
        cyl(r, .07, (0, 0, z), GOLD, 16)
    # The head: two drums that cross.
    zc, R = 2.3, .5
    cyl(R*1.12, 1.16, (0, 0, zc), COPPER[2], 22, (90, 0, 0))
    cyl(R*1.12, 1.16, (0, 0, zc), COPPER[1], 22, (0, 90, 0))
    dial(0, 0, zc, R*.96, .6, face="#FFF0B8")  # lit after dark
    for side in range(2):
        before = set(b.parts())
        for i in range(12):
            a = (i+.5)*tau/12
            ball(.045, (R*1.06*math.sin(a), -.65, zc+R*1.06*math.cos(a)), "#FFE58A")
        if side:
            b.turn(later(before), math.pi/2)
    # A copper crown.
    cyl(.38, .1, (0, 0, 2.86), GOLD, 14)
    spun(((.36, 2.9), (.34, 3.04), (.22, 3.2), (.07, 3.3)), 0, 0, COPPER[1], 14, False)
    cyl(.03, .2, (0, 0, 3.38), GOLD, 6)
    ball(.08, (0, 0, 3.5), "#FFE58A", 2)
    # Benches and lamps.
    box((.4, .13, .04), (-.42, -.78, .24), LOG)
    for u in (-.14, .14):
        box((.04, .11, .14), (-.42+u, -.78, .16), IRON)
    for a in (-1.9, -.2):
        gas_lamp(.84*math.cos(a), .84*math.sin(a), .1, .56, COPPER[2])


def clock_tower_6():
    """A garden tower: white frame, walls of leaves, planters that climb round it, a slanted sun roof."""
    soft_box((1.7, 1.7, .1), (0, 0, .05), "#D8D3C6", .03)
    soft_box((1.5, 1.5, .05), (0, 0, .12), "#8CC752", .02)
    w = .78
    soft_box((w, w, 2.5), (0, 0, 1.38), GLASS, .03)
    for s in (-1, 1):
        for t in (-1, 1):
            box((.13, .13, 2.6), (s*w/2, t*w/2, 1.42), WHITE)
    for z in (.72, 1.3, 1.88, 2.7):
        box((w+.1, w+.1, .07), (0, 0, z), WHITE)
    # Cedar fins on one half, leaves on the other, by turns.
    for side in range(2):
        before = set(b.parts())
        for k, z in enumerate((.44, 1.01, 1.59)):
            if (k+side) % 2:
                for i in range(6):
                    box((.05, .05, .5), (-.25+.1*i, -w/2-.01, z), CEDAR[i % 2])
            else:
                for i in range(12):
                    ball(.1, (-.25+.165*(i % 4), -w/2-.01, z-.17+.17*(i//4)), ("leaf", "leaf_light", "hedge", "leaf_dark")[(i*3+k) % 4])
                for i in range(3):
                    ball(.05, (-.2+.2*i, -w/2-.11, z-.1+.1*(i % 2)), ("flower_pink", "flower_yellow", "flower_white")[i])
        if side:
            b.turn(later(before), math.pi/2)
    # Planters stick out like leaves on a stem.
    for x, y, z in ((-.42, -.56, .74), (.56, .3, .74), (.3, -.56, 1.32), (.56, -.26, 1.9), (-.3, -.56, 1.9)):
        front = y < -.5
        soft_box((.42, .26, .06) if front else (.26, .42, .06), (x, y, z), WHITE, .015)
        for i in range(3):
            u = (i-1)*.13
            ball(.085, (x+(u if front else .03), y+(0 if front else u), z+.09), ("leaf_light", "leaf", "hedge")[i])
    # The clock room.
    soft_box((.96, .96, .84), (0, 0, 2.32), WHITE, .04)
    dial(0, 0, 2.32, .37, .485, rim=CEDAR[0], face="#FFFFFF", mark="#2F6B45", hour=-60, minute=60)
    solid([(x, y, z) for x in (-.48, .48) for y, z in ((-.48, 2.76), (.48, 2.76), (.48, 3.2))], [(0, 1, 2), (3, 4, 5), (0, 1, 4, 3), (1, 2, 5, 4), (2, 0, 3, 5)], WHITE)
    a = math.degrees(math.atan2(.44, .96))
    box((.86, .96, .04), (0, -.01, 3.0), "#20426B", (a, 0, 0))
    for i in range(1, 4):
        box((.018, .96, .05), (-.43+.215*i, -.01, 3.0), "#7FA8D6", (a, 0, 0))
    for t in (-.16, .16):
        box((.86, .018, .05), (0, -.01+t*2*.9, 3.0+t*2*.9*.458), "#7FA8D6", (a, 0, 0))
    b.arch(-.0, -w/2-.03, .14, .34, .5, WHITE, .1)
    b.arch(-.0, -w/2-.07, .14, .25, .42, "#E8724C", .06)
    small_tree(-.6, -.62, .14, .95)
    small_tree(.62, .62, .14, .85)
    hedge_box(.48, -.68, .14, .46, .14)


def clock_tower_7():
    """The tower of light: two white wings hold a ring of hours, a beam rises from it."""
    spun(((.86, 0), (.87, .05), (.8, .11), (.5, .16)), 0, 0, SHELL_D, 24)
    halo(0, 0, .135, .72, .035, GLOW)
    for i, (x, y) in enumerate(((-.5, -.42), (.5, .46), (-.2, .62))):
        small_tree(x, y, .12, .75)
    before = set(b.parts())
    # The wings.
    for s in (-1, 1):
        pts = ((.16, .1), (.22, .5), (.3, 1.0), (.52, 1.5), (.74, 2.0), (.76, 2.5), (.6, 3.0), (.42, 3.3))
        wid = (.3, .24, .2, .18, .17, .15, .1, .03)
        v = []
        for (x, z), q in zip(pts, wid):
            v += [(s*(x+dx), dy, z) for dx, dy in ((-q*.5, -q*.55), (q*.4, -q*.35), (q*.4, q*.35), (-q*.5, q*.55))]
        m = len(pts)
        solid(v, [(4*i+k, 4*i+(k+1) % 4, 4*i+4+(k+1) % 4, 4*i+4+k) for i in range(m-1) for k in range(4)]+[(0, 1, 2, 3), (4*m-4, 4*m-3, 4*m-2, 4*m-1)], SHELL)
        pipe([(s*(x-q*.52), -q*.5, z) for (x, z), q in zip(pts, wid)][1:], .018, GLOW, 4)
    # The dial floats between them, leaning back to catch the sun.
    upright = set(b.parts())
    zc, R, n = 2.12, .6, 28
    cyl(R*.93, .05, (0, 0, zc), "#FFF8DE", n, (90, 0, 0))
    pipe([(R*math.cos(i*tau/n), 0, zc+R*math.sin(i*tau/n)) for i in range(n+1)], .062, SHELL, 7)
    pipe([(R*.9*math.cos(i*tau/n), -.04, zc+R*.9*math.sin(i*tau/n)) for i in range(n+1)], .022, SUN_GLOW, 4)
    for i in range(12):
        a = i*tau/12
        big = i % 3 == 0
        box((.07 if big else .04, .03, .13 if big else .07), (R*.74*math.sin(a), -.035, zc+R*.74*math.cos(a)), "#1F8FA8", (0, i*30, 0))
    for deg, long, w in ((-55, .3, .075), (55, .44, .055)):
        a = math.radians(deg)
        beam((0, -.06, zc), (long*math.sin(a), -.06, zc+long*math.cos(a)), w, "#E8724C")
    ball(.06, (0, -.07, zc), GOLD)
    for o in later(upright):
        o.matrix_world = b.Matrix.Translation((0, 0, zc)) @ b.Matrix.Rotation(math.radians(-26), 4, 'X') @ b.Matrix.Translation((0, 0, -zc)) @ o.matrix_basis
    b.arch(0, -.24, .14, .26, .4, GLOW, .03)
    spun(((.24, .13), (.22, .5), (.12, .8), (.04, 1.0)), 0, 0, SHELL, 12)
    b.arch(0, -.255, .14, .2, .33, "#2A7C93", .03)
    b.turn(later(before), tau/8)
    # The beam and its floating rings.
    cone(.05, .015, .8, (0, 0, 3.16), "#C9FBFA", 8)
    with b.moving("rings", (0, 0, 3.1), b.UP):
        halo(0, 0, 3.1, .24, .035, SUN_GLOW, n=14)
        halo(0, 0, 3.36, .15, .028, GLOW, n=12)
        for x, y in around(2, .24):
            ball(.05, (x, y, 3.1), SHELL)


# ---- Caravan stops, two by two; the vehicle stands along the front ----------------------------

def arrow(x, y, z, s=1., post=LOG_D, color="#FFC83A", edge="#8E5A28", foot=0.):
    """The caravan stop's sign: a big yellow arrow to the western road."""
    if post:
        cyl(.035, z-foot+.1*s, (x, y, foot+(z-foot+.1*s)/2), post, 7)
    p = [(-.42, 0), (-.16, -.24), (-.16, -.115), (.36, -.115), (.36, .115), (-.16, .115), (-.16, .24)]
    q = [(-.5, 0), (-.12, -.33), (-.12, -.165), (.41, -.165), (.41, .165), (-.12, .165), (-.12, .33)]
    b.prism([(x+u*s, z+v*s) for u, v in q], y-.05, .06, edge)
    b.prism([(x+u*s, z+v*s) for u, v in p], y-.08, .05, color)


def parcels(x, y, z, s=1.):
    for dx, dy, dz, w, d, h, col, band in ((-.16, .02, 0, .3, .28, .24, "#C98A4B", RED), (.15, 0, 0, .26, .26, .2, "#E0AE6B", "#2F9A86"), (-.03, .03, .22, .26, .22, .18, "#B5713A", GOLD)):
        dz = dz+(.02 if dz else 0)
        box((w*s, d*s, h*s), (x+dx*s, y+dy*s, z+(dz+h/2)*s), col)
        box((w*s*1.03, .05*s, h*s*1.03), (x+dx*s, y+dy*s, z+(dz+h/2)*s), band)
        box((.05*s, d*s*1.03, h*s*1.03), (x+dx*s, y+dy*s, z+(dz+h/2)*s), band)


def wheel(x, y, z, r, tyre=IRON, hub=LOG_E):
    cyl(r, .06, (x, y, z), tyre, 12, (90, 0, 0))
    cyl(r*.76, .07, (x, y, z), hub, 12, (90, 0, 0))
    for a in (0, 60, 120):
        box((.03, .078, r*1.5), (x, y, z), tyre, (0, a, 0))
    cyl(r*.22, .1, (x, y, z), GOLD, 7, (90, 0, 0))


def donkey(x, y, z):
    """A patient donkey that looks to the right."""
    coat, dark = "#A9785A", "#4D362D"
    c.shade_smooth(ball(.17, (x, y, z+.36), coat, 2, (1.45, .85, .95)))
    for dx in (-.16, .15):
        for dy in (-.08, .08):
            cone(.035, .05, .26, (x+dx, y+dy, z+.16), coat, 6)
            cyl(.04, .06, (x+dx, y+dy, z+.03), dark, 6)
    beam((x+.16, y, z+.4), (x+.3, y, z+.64), .15, coat)
    c.shade_smooth(ball(.1, (x+.38, y, z+.66), coat, 2, (1.4, .85, .85)))
    ball(.075, (x+.49, y, z+.62), "#EBD3AE", scale=(1, .95, .85))
    beam((x+.12, y, z+.53), (x+.29, y, z+.74), .05, dark)
    for s in (-1, 1):
        cone(.035, .012, .19, (x+.29, y+s*.055, z+.82), dark, 5, (s*-14, -12, 0))
        ball(.018, (x+.42, y+s*.078, z+.69), "black")
    box((.26, .31, .05), (x-.02, y, z+.5), RED)
    beam((x-.24, y, z+.42), (x-.3, y, z+.2), .035, dark)


def caravan_stop_3():
    """A stone shelter beside a sandy lane."""
    box((1.94, 1.94, .06), (0, 0, .03), "#C9AD7C")
    box((1.94, .76, .02), (0, -.5, .065), "#D9C294")
    # The shelter.
    box((1.7, .84, .08), (-.06, .46, .1), b.slate)
    b.wall("stone", (1.6, .14, .9), (-.06, .8, .56), "stone")
    for i in range(4):
        for k in range(5):
            box((.18, .18, .155), (-.8+.495*i, .16, .2+.16*k), ("#CFC8B6", "#DAD2BE", "#C2BBA8")[(k+i) % 3])
    box((1.72, .16, .08), (-.06, .16, .98), LOG_D)
    for k in range(4):
        box((1.84, .28, .07), (-.06, .06+.235*k, 1.03+.105*k), SLATE[(1, 3, 2, 3)[k]], (24, 0, 0))
    parcels(.42, .5, .14, 1.05)
    b.barrel(-.52, .5, .14, .14)
    arrow(-.36, -.02, 1.52, 1.2, foot=.06)
    # A water trough.
    box((.18, .4, .16), (.88, .02, .14), "#CFC8B6")
    box((.12, .33, .02), (.88, .02, .215), WATER)


def rails(y, z=.06, bed="#A39A8C"):
    box((1.96, .56, .04), (0, y, z), bed)
    for i in range(8):
        box((.1, .5, .03), (-.86+.246*i, y, z+.03), LOG_D)
    for s in (-1, 1):
        box((1.96, .035, .045), (0, y+s*.16, z+.06), "#8E99A3")


def caravan_stop_4():
    """An iron and brick halt beside a lane of setts with the tram's rails."""
    iron = "#2C6E6A"
    box((1.94, 1.94, .06), (0, 0, .03), b.slate)
    y = -.52
    box((1.94, .8, .02), (0, y, .065), "#A9705E")
    for k in range(6):
        for i in range(8):
            if (i+k) % 3:
                box((.2, .11, .008), (-.86+.245*i+(.12 if k % 2 else 0)-.03, y-.33+.132*k, .077), ("#BF8672", "#97614F")[(i*2+k) % 2])
    for s in (-1, 1):
        box((1.94, .035, .01), (0, y+s*.17, .079), "#D3DCE2")
    # The halt.
    b.wall("brick", (1.86, 1.0, .22), (0, .42, .17), "brick")
    box((1.92, 1.06, .05), (0, .42, .29), "#F3ECDA")
    b.wall("brick", (1.7, .12, .8), (0, .86, .7), "brick")
    for u in (-.5, 0, .5):
        b.arch(u, .8, .42, .28, .46, WARM, .04)
    for u in (-.78, 0, .78):
        cyl(.035, .86, (u, .16, .74), iron, 8)
        cyl(.06, .06, (u, .16, .34), GOLD, 8)
        for s in (-1, 1):
            beam((u, .16, .98), (max(-.88, min(.88, u+s*.18)), .16, 1.14), .03, GOLD)
    for k in range(3):
        box((1.88, .34, .06), (0, .12+.3*k, 1.2+.1*k), COPPER[(1, 2, 1)[k]], (18, 0, 0))
    for i in range(13):
        ball(.045, (-.88+.147*i, -.05, 1.12), (GOLD, CREAM)[i % 2], scale=(1, .6, 1.2))
    box((.5, .15, .04), (-.42, .56, .45), LOG)
    box((.5, .04, .14), (-.42, .64, .55), LOG)
    parcels(.44, .52, .315, 1.0)
    gas_lamp(-.88, .02, .3, .62)
    arrow(.02, .1, 1.62, 1.15, iron, foot=1.1)


def caravan_stop_5():
    """A smooth bay for the bus, a copper-domed kiosk lit with bulbs."""
    box((1.94, 1.94, .06), (0, 0, .03), "#D9C9A4")
    box((1.94, .98, .08), (0, .46, .1), "#F3ECDA")
    box((1.94, .9, .02), (0, -.5, .065), "#8F969C")
    for i in range(5):
        box((.2, .035, .012), (-.76+.38*i, -.9, .076), WHITE)
    # A globe lamp at the kerb.
    cyl(.03, .8, (-.86, .06, .5), COPPER[2], 7)
    cyl(.06, .05, (-.86, .06, .15), GOLD, 8)
    ball(.085, (-.86, .06, .96), "#FFE58A", 2)
    # The kiosk.
    kx, ky = .3, .5
    cyl(.44, .1, (kx, ky, .18), "#E9D6AE", 14)
    cyl(.36, .66, (kx, ky, .5), WARM, 14)
    for i in range(10):
        a = i*tau/10
        cyl(.03, .66, (kx+.38*math.cos(a), ky+.38*math.sin(a), .5), WHITE, 6)
    cyl(.385, .2, (kx, ky, .28), COPPER[2], 14)
    cyl(.5, .06, (kx, ky, .86), GOLD, 14)
    spun(((.48, .88), (.44, 1.02), (.3, 1.18), (.1, 1.28)), kx, ky, COPPER[1], 14, False)
    for i, (dx, dy) in enumerate(around(11, .5)):
        ball(.036, (kx+dx, ky+dy, .86), "#FFE58A")
    parcels(-.5, .5, .14, 1.15)
    box((.42, .14, .04), (-.42, .08, .3), LOG)
    for u in (-.15, .15):
        box((.04, .12, .15), (-.42+u, .08, .21), IRON)
    arrow(kx, ky-.02, 1.62, 1.15, COPPER[2], foot=1.2)
    cyl(.1, .16, (.84, .84, .2), "#C9683F", 8)
    cone(.14, .02, .42, (.84, .84, .48), "pine", 8)


def caravan_stop_6():
    """A bus stop roofed with sun panels."""
    soft_box((1.94, 1.94, .06), (0, 0, .03), "#AEB4AE", .02)
    soft_box((1.94, 1.06, .1), (0, .43, .08), "#E4DFD2", .02)
    for i in range(4):
        box((.2, .035, .01), (-.7+.47*i, -.88, .064), WHITE)
    # The stop: cedar posts, a glass back, one great leaning roof of panels.
    pane(-.14, .82, .56, 1.4, .76, lines=5)
    for u in (-.84, .56):
        beam((u, .74, .1), (u, .7, 1.36), .07, CEDAR[0])
        beam((u, .74, .56), (u, .24, 1.1), .06, CEDAR[1])
    a = 17
    box((1.72, .96, .06), (-.14, .44, 1.24), WHITE, (a, 0, 0))
    box((1.62, .86, .05), (-.14, .43, 1.275), "#20426B", (a, 0, 0))
    for i in range(1, 7):
        box((.016, .86, .056), (-.95+1.62*i/7, .43, 1.277), "#7FA8D6", (a, 0, 0))
    for t in (-.14, .14):
        box((1.62, .016, .056), (-.14, .43+t, 1.277+t*math.tan(math.radians(a))), "#7FA8D6", (a, 0, 0))
    box((.7, .2, .05), (-.42, .6, .34), CEDAR[0])
    for u in (-.25, .25):
        box((.05, .17, .2), (-.42+u, .6, .23), WHITE)
    parcels(.3, .5, .13, 1.0)
    # Charging post, garden, sign.
    soft_box((.13, .13, .5), (.82, .06, .37), WHITE, .03)
    box((.09, .02, .12), (.82, -.01, .5), GLOW)
    pipe([(.82, -.01, .36), (.82, -.12, .2), (.78, -.22, .28)], .018, IRON, 5)
    small_tree(.78, .72, .13, 1.2)
    hedge_box(-.55, .02, .13, .6, .14)
    arrow(.3, .02, 1.6, 1.15, WHITE, edge=WHITE, color="#FFB52E", foot=.13)


def caravan_stop_7():
    """A landing pad with a ring of light."""
    spun(((.93, 0), (.94, .04), (.88, .08)), 0, 0, SHELL_D, 24)
    cyl(.84, .02, (0, 0, .085), "#8CC752", 24)
    halo(0, 0, .09, .86, .025, GLOW, n=24)
    for i, (x, y) in enumerate(around(13, .7, .2)):
        ball(.075, (x, y, .13), ("leaf", "flower_pink", "leaf_light", "flower_yellow")[i % 4])
    spun(((.34, .09), (.17, .22), (.18, .34), (.5, .46), (.76, .52), (.79, .57), (.74, .6)), 0, 0, SHELL, 26)
    halo(0, 0, .54, .8, .03, GLOW, n=26)
    cyl(.72, .02, (0, 0, .605), "#E3ECF0", 24)
    ring_wall(0, 0, .61, .5, .58, .015, SUN_GLOW, 24)
    ring_wall(0, 0, .61, .24, .3, .015, GLOW, 18)
    for i, (x, y) in enumerate(around(8, .66, .4)):
        ball(.04, (x, y, .63), ("#FFB52E", GLOW)[i % 2])
    # The air tram.
    cone(.2, .34, .34, (0, 0, .8), "#D6FBFB", 14)
    # Parcels, the light arrow, a tree in its pot.
    parcels(-.34, .46, .61, .8)
    small_tree(.44, .46, .6, .8)
    soft_box((.09, .09, 1.2), (-.6, -.6, .66), SHELL, .02)
    arrow(-.56, -.62, 1.22, .95, None, edge=SHELL)
    # Steps that float up to the pad.
    for i in range(4):
        soft_box((.34, .13, .035), (.3, -.86+.075*i, .16+.115*i), SHELL, .01)


# ---- What the caravan comes with -------------------------------------------------------------
# Each stands on its stop's lane and faces +X; the game drives it (build_vehicles.py makes the models), so the stop is
# built without it. Only the picture for the menu shows both (see build_tiles.py).

def caravan_3():
    """A covered wagon and its donkey."""
    # The wagon.
    x, y = -.38, -.5
    box((1.04, .54, .16), (x, y, .36), "#2F7F86")
    box((1.1, .6, .05), (x, y, .45), LOG_E)
    for dx in (-.34, .34):
        for s in (-1, 1):
            wheel(x+dx, y+s*.31, .245, .185)
    n, m = 9, 7
    for q in range(2):
        v, f = [], []
        for i in range(q, m, 2):
            k = len(v)
            for xx in (x-.55+1.1*i/m, x-.55+1.1*(i+1)/m):
                v += [(xx, y+(.31+.02*math.sin(j*math.pi/(n-1)))*math.cos(j*math.pi/(n-1)), .5+.52*math.sin(j*math.pi/(n-1))**.7) for j in range(n)]
            f += [(k+j, k+j+1, k+n+j+1, k+n+j) for j in range(n-1)]
        c.mesh(v, f, (RED, CREAM)[q])
        c.mesh(v, [g[::-1] for g in f], "#8E3A2E")
    for s in (-1, 1):
        pipe([(x+s*.55, y+.325*math.cos(j*math.pi/8), .5+.53*max(0, math.sin(j*math.pi/8))**.7) for j in range(9)], .024, LOG_D, 5)
    c.mesh([(x+.5, y+.3*math.cos(j*math.pi/8), .5+.5*max(0, math.sin(j*math.pi/8))**.7) for j in range(9)], [tuple(range(9))], "#5E3328")
    ball(.09, (x+.5, y-.1, .54), APPLE)
    ball(.09, (x+.5, y+.06, .54), LEMON)
    beam((x+.52, y-.12, .36), (.66, y-.12, .4), .03, LOG)
    beam((x+.52, y+.12, .36), (.66, y+.12, .4), .03, LOG)
    donkey(.5, y, .06)


def caravan_4():
    """A steam engine on road wheels, with an open carriage: it goes on every ground."""
    green = "#2B8A81"
    y = -.52
    # The engine, chimney first.
    x, z = .5, .08
    box((.8, .34, .1), (x, y, z+.16), "#8E2F3F")
    cyl(.165, .56, (x+.1, y, z+.38), green, 14, (0, 90, 0))
    for dx in (-.1, .1, .3):
        cyl(.172, .035, (x+dx, y, z+.38), GOLD, 14, (0, 90, 0))
    cyl(.13, .03, (x+.385, y, z+.38), IRON, 12, (0, 90, 0))
    cyl(.05, .24, (x+.26, y, z+.62), IRON, 8)
    cone(.055, .09, .08, (x+.26, y, z+.76), GOLD, 8)
    ball(.08, (x+.05, y, z+.55), GOLD, 2)
    box((.28, .36, .5), (x-.26, y, z+.43), green)
    box((.18, .37, .2), (x-.26, y, z+.53), WARM)
    box((.36, .44, .05), (x-.26, y, z+.7), "#8E2F3F")
    ball(.045, (x+.41, y, z+.56), "#FFE58A")
    for dx, r in ((-.24, .2), (.27, .13)):
        for s in (-1, 1):
            wheel(x+dx, y+s*.2, z+r, r, IRON, "#C4412F")
    # The open carriage.
    x = -.46
    box((.92, .38, .1), (x, y, z+.16), "#8E2F3F")
    box((.94, .4, .035), (x, y, z+.22), GOLD)
    for dx in (-.3, 0, .3):
        box((.06, .34, .22), (x+dx, y, z+.34), LOG)
        box((.18, .34, .05), (x+dx+.07, y, z+.3), LOG_E)
    for dx in (-.43, -.14, .14, .43):
        for s in (-1, 1):
            cyl(.017, .46, (x+dx, y+s*.17, z+.45), GOLD, 5)
    soft_box((1.02, .5, .07), (x, y, z+.7), CREAM, .025)
    box((1.04, .52, .025), (x, y, z+.665), RED)
    for dx in (-.3, .3):
        for s in (-1, 1):
            wheel(x+dx, y+s*.2, z+.14, .14, IRON, "#C4412F")


def caravan_5():
    """A motor bus with a bonnet, copper and cream, the goods strapped to its roof."""
    y, z = -.5, .075
    for u in (-.5, .5):
        for s in (-1, 1):
            wheel(u, y+s*.2, z+.13, .13, IRON, CREAM)
            box((.34, .1, .035), (u, y+s*.2, z+.275), COPPER[0])
    box((1.5, .36, .07), (0, y, z+.14), IRON)
    # The body, its long windows, and the bonnet with brass lamps.
    soft_box((1.16, .46, .24), (-.2, y, z+.3), COPPER[2], .04)
    box((1.18, .47, .03), (-.2, y, z+.42), GOLD)
    soft_box((1.14, .45, .26), (-.2, y, z+.55), CREAM, .04)
    for s in (-1, 1):
        for i in range(5):
            box((.17, .02, .17), (-.64+.22*i, y+s*.221, z+.55), WARM)
        ball(.05, (.76, y+s*.15, z+.33), "#FFF0B8")
    box((.02, .34, .17), (.367, y, z+.56), WARM)
    soft_box((.42, .32, .22), (.56, y, z+.31), COPPER[2], .05)
    box((.03, .24, .2), (.775, y, z+.3), GOLD)
    box((.05, .44, .04), (.8, y, z+.17), "#C5D3D8")
    # The roof and what it carries.
    soft_box((1.22, .5, .05), (-.2, y, z+.7), COPPER[1], .02)
    for s in (-1, 1):
        box((1.04, .018, .02), (-.22, y+s*.2, z+.79), GOLD)
        for u in (-.7, -.22, .26):
            box((.018, .018, .07), (u, y+s*.2, z+.755), GOLD)
    for u, v, w, d, h, col in ((-.56, .03, .24, .3, .16, "#C98A4B"), (-.29, -.04, .2, .26, .22, "#D8543B"), (-.05, .05, .22, .22, .13, "#F2C14E"), (.17, -.02, .16, .3, .17, "#B5713A")):
        box((w, d, h), (u, y+v, z+.725+h/2), col)
        box((.04, d*1.03, h*1.03), (u, y+v, z+.725+h/2), CREAM)
    cyl(.05, .34, (-.05, y, z+.91), "#7A2F4B", 8, (90, 0, 0))


def caravan_6():
    """A quiet green bus."""
    # The bus.
    x, y = -.06, -.5
    soft_box((1.62, .5, .56), (x, y, .43), "#7CC242", .09)
    soft_box((1.5, .46, .1), (x-.02, y, .73), WHITE, .04)
    for s in (-1, 1):
        box((1.26, .02, .25), (x-.12, y+s*.247, .53), GLASS_D)
        box((1.22, .025, .21), (x-.12, y+s*.25, .53), GLASS)
    for i in range(4):
        u = x-.62+.3*i
        c.mesh([(u, y-.264, .43), (u+.06, y-.264, .43), (u+.15, y-.264, .63), (u+.09, y-.264, .63)], [(0, 1, 2, 3)], GLASS_L)
    for u in (.24, .5):
        box((.02, .03, .44), (x+u, y-.25, .43), WHITE)
    box((.02, .4, .29), (x+.808, y, .52), GLASS)
    c.mesh([(x+.82, y-.1, .4), (x+.82, y, .4), (x+.82, y+.14, .64), (x+.82, y+.04, .64)], [(0, 1, 2, 3)], GLASS_L)
    box((1.5, .02, .05), (x-.03, y-.25, .32), WHITE)
    for s in (-1, 1):
        ball(.04, (x+.81, y+s*.17, .3), "#FFF3C4")
    for u in (-.5, .46):
        cyl(.125, .52, (x+u, y, .185), IRON, 12, (90, 0, 0))
        cyl(.065, .535, (x+u, y, .185), WHITE, 10, (90, 0, 0))
    solar(x-.36, y, .74, .5, .34, 0)
    solar(x+.24, y, .74, .5, .34, 0)


def caravan_7():
    """A white air tram that floats."""
    before = set(b.parts())
    n, m = 12, 12
    def hull(t, w, k=1.):
        g = (1-abs(t)**3)**.5
        return .86*t, .32*g*math.sin(w)*k, 1.24+.27*g*math.cos(w)*k
    ts = [math.sin(math.pi*(i/m-.5)*.98) for i in range(m+1)]
    v = [hull(t, q*tau/n) for t in ts for q in range(n)]
    c.shade_smooth(solid(v, [(i*n+q, i*n+(q+1) % n, (i+1)*n+(q+1) % n, (i+1)*n+q) for i in range(m) for q in range(n)]+[tuple(range(n)), tuple(range(m*n, m*n+n))], SHELL))
    for side in (-1, 1):  # a long band of glass
        v = [hull(t, side*math.radians(w), 1.03) for t in [-.72+.17*i for i in range(9)] for w in (52, 74, 96)]
        solid(v, [(3*i+q, 3*i+q+1, 3*i+4+q, 3*i+3+q) for i in range(8) for q in range(2)], GLASS)
        c.mesh(v, [((3*i+q), (3*i+q+1), (3*i+4+q), (3*i+3+q))[::side] for i in range(8) for q in range(2)], GLASS)
    v = [hull(t, math.radians(w), 1.07) for t in (.74, .86, .95) for w in (-72, -36, 0, 36, 72)]
    c.mesh(v, [(5*i+q, 5*i+5+q, 5*i+6+q, 5*i+1+q) for i in range(2) for q in range(4)], GLASS_D)
    c.mesh(v, [(5*i+q, 5*i+1+q, 5*i+6+q, 5*i+5+q) for i in range(2) for q in range(4)], GLASS_D)
    pipe([(*hull(t, -math.radians(112), 1.04),) for t in [-.8+.2*i for i in range(9)]], .022, "#F2685A", 5)
    for u in (-.5, .5):
        for s in (-1, 1):
            beam((u, s*.22, 1.12), (u, s*.46, 1.1), .06, SHELL)
            halo(u, s*.52, 1.1, .13, .035, GLOW, n=12)
    solid([(-.72+dx, d, 1.4+dz) for d in (-.02, .02) for dx, dz in ((0, 0), (.3, .08), (.02, .3), (-.12, .28))],
          [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], "#F2685A")
    b.turn(later(before), math.radians(20))


CARAVANS = {3: caravan_3, 4: caravan_4, 5: caravan_5, 6: caravan_6, 7: caravan_7}


if __name__ == "__main__":
    generate({
        **{f"market_a{i}": (f, 2, n) for i, f, n in ((1, market_1, 3000), (2, market_2, 3200), (3, market_3, 3400), (4, market_4, 3600),
                                                     (5, market_5, 3800), (6, market_6, 3500), (7, market_7, 3800))},
        **{f"well_a{i}": (f, 1, 1200) for i, f in enumerate((well_1, well_2, well_3, well_4, well_5, well_6, well_7), 1)},
        **{f"tavern_a{i}": (f, 2, 3600) for i, f in enumerate((tavern_2, tavern_3, tavern_4, tavern_5, tavern_6, tavern_7), 2)},
        **{f"bakery_a{i}": (f, 2, 3600) for i, f in enumerate((bakery_2, bakery_3, bakery_4, bakery_5, bakery_6, bakery_7), 2)},
        **{f"windmill_a{i}": (f, 2, 3500) for i, f in enumerate((windmill_3, windmill_4, windmill_5, windmill_6, windmill_7), 3)},
        **{f"clock_tower_a{i}": (f, 2, 3700) for i, f in enumerate((clock_tower_3, clock_tower_4, clock_tower_5, clock_tower_6, clock_tower_7), 3)},
        **{f"caravan_stop_a{i}": (f, 2, 3700) for i, f in enumerate((caravan_stop_3, caravan_stop_4, caravan_stop_5, caravan_stop_6, caravan_stop_7), 3)},
    })
