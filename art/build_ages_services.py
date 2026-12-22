"""Markets, wells, taverns, bakeries, windmills, clock towers and caravan stops of the seven ages.

    Blender -b --factory-startup --python art/build_ages_services.py [-- market_a1 well_a4 ...]

The sign each kind keeps through every age: the market its big basket of fruit, the well its open blue water.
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
    cyl(.36, .12, (0, 0, 2.0), "#F3ECDA", 8, (0, 0, 22.5))
    big_basket(0, 0, 2.06, 1.1)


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
    big_basket(0, y0+.1, z+R*.86+.1, 1.0)


def market_5():
    """A department store: a great round corner, lit windows, striped awnings, a hundred bulbs."""
    W, D, R = .8, .8, .95
    slab(rounded(.93, .93, 1.0), 0, .1, b.pale)
    slab(rounded(W, D, R), .1, 1.72, WHITE)
    slab(rounded(W, D, R, .012), .16, .6, "#7A2F4B")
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
        for z, h, w, lit in ((.36, .34, .19, "#FFDE86"), (.93, .36, .17, "#FFDE86" if i % 3 else "#FFB64A"), (1.46, .34, .17, "#FFB64A" if i % 3 else "#FFDE86")):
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
    big_basket(cx, cy, 2.36, 1.08)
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
    cyl(.31, .07, (.16, -.3, wave(.16)+.1), WHITE, 16)
    big_basket(.16, -.3, wave(.16)+.13, 1.08)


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


if __name__ == "__main__":
    generate({
        **{f"market_a{i}": (f, 2, n) for i, f, n in ((1, market_1, 3000), (2, market_2, 3200), (3, market_3, 3400), (4, market_4, 3600),
                                                     (5, market_5, 3800), (6, market_6, 3500), (7, market_7, 3800))},
        **{f"well_a{i}": (f, 1, 1200) for i, f in enumerate((well_1, well_2, well_3, well_4, well_5, well_6, well_7), 1)},
    })
