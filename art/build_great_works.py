"""The Great Works of the last three ages: the Tower of Light, the Wind Garden and the Sky Lift.

    Blender -b --factory-startup --python art/build_great_works.py [-- <name>_<step> ...]

<name>_1 to _8 are the steps in which a village builds one, _8 is finished (at most 2,500 triangles, 80 far away).
Like the landmarks they are never turned: their open side looks to the camera, at -Y and +X. The Wind Garden has its
waterline at z = 0. The outlines are our own; none stands for a building of real life.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from landkit import *  # noqa: F401,F403
from landkit import build_all  # noqa: F401

CORAL, APRICOT, CREAMY, AQUA = "#F59A7C", "#FFCBA2", "#FFF0DC", "#BDE8EA"
PEARL, PEARL_D = "#FFF6E2", "#E9D6AE"
BULB = "#FFF0B8"


def polar(r, a, z):
    return Vector((r*cos(a), r*sin(a), z))


def ribbon(points, wide, thick, color, way=None):
    """A flat band along points; `way(i)` is the direction its breadth lies in."""
    p = [Vector(q) for q in points]
    v, f = [], []
    for k, at in enumerate(p):
        along = (p[min(k+1, len(p)-1)]-p[max(k-1, 0)]).normalized()
        w = (way(k) if way else along.cross(Vector((0, 0, 1)))).normalized()
        n = along.cross(w).normalized()
        w1 = wide(k/(len(p)-1)) if callable(wide) else wide
        v += [tuple(at+w*w1/2+n*thick/2), tuple(at-w*w1/2+n*thick/2), tuple(at-w*w1/2-n*thick/2), tuple(at+w*w1/2-n*thick/2)]
        if k:
            f += [(4*(k-1)+i, 4*(k-1)+(i+1) % 4, 4*k+(i+1) % 4, 4*k+i) for i in range(4)]
    f += [(3, 2, 1, 0), tuple(4*(len(p)-1)+i for i in range(4))]
    return c.mesh(v, f, color)


def two_sides(v, f, color, back=None):
    """A sheet seen from both sides. The other side lies a hair behind, or the two would mix in the baked shade."""
    o = c.mesh(v, f, color)
    away = [q.normal*-.012 for q in o.data.vertices]
    c.mesh([tuple(Vector(p)+n) for p, n in zip(v, away)], [tuple(reversed(q)) for q in f], back or color)


def band(points, wide, color, way, back=None):
    """A ribbon without thickness, seen from both sides; `back`: the colour of its other side."""
    p = [Vector(q) for q in points]
    m = len(p)-1
    v = []
    for k, at in enumerate(p):
        w = way(k).normalized()*(wide(k/m) if callable(wide) else wide)/2
        v += [tuple(at+w), tuple(at-w)]
    f = [(2*k, 2*k+1, 2*k+3, 2*k+2) for k in range(m)]
    two_sides(v, f, color, back)


def rim_light(x, y, z, r, high, n, color, inside=False):
    """A line of light or gold round something, seen from outside only (or from inside too)."""
    v = [(x+r*cos(tau*i/n), y+r*sin(tau*i/n), z+h) for h in (0, high) for i in range(n)]
    f = [(i, (i+1) % n, n+(i+1) % n, n+i) for i in range(n)]
    c.mesh(v, f, color)
    if inside:
        c.mesh(v, [tuple(reversed(q)) for q in f], color)


def bulb(p, r, color=BULB):
    """A small lamp of eight faces."""
    x, y, z = p
    v = [(x+r, y, z), (x, y+r, z), (x-r, y, z), (x, y-r, z), (x, y, z+r*1.15), (x, y, z-r*1.15)]
    return c.mesh(v, [(i, (i+1) % 4, 4) for i in range(4)]+[((i+1) % 4, i, 5) for i in range(4)], color)


def turned(profile, x, y, color, n, smooth_=False):
    """Like `spun`, but open below and closed on top only where it does not end in a point."""
    v = [(x+q*cos(i*tau/n), y+q*sin(i*tau/n), z) for q, z in profile for i in range(n)]
    f = [(k*n+i, k*n+(i+1) % n, (k+1)*n+(i+1) % n, (k+1)*n+i) for k in range(len(profile)-1) for i in range(n)]
    f.append(tuple(range((len(profile)-1)*n, len(profile)*n)))
    o = c.mesh(v, f, color)
    return c.shade_smooth(o) if smooth_ else o


# ---- The Tower of Light: the Electric City --------------------------------------------------------

def stem_r(z):
    """The stem swells towards its foot and opens again under the crown, like a lily's."""
    return .2+.3*max(0, (3.4-z)/2.2)**2+.2*smooth(5.3, 6.3, z)


def tower_foot():
    turned([(1.45, 0), (1.45, .09)], 0, 0, "#CFC8B6", 14)
    turned([(1.3, .09), (1.3, .17)], 0, 0, PEARL, 14)
    turned([(1.02, .17), (1.02, .23)], 0, 0, PEARL_D, 14)
    for a in (FACE-.95, FACE+.95, FACE+2.2, FACE-2.2):
        p = polar(1.17, a, 0)
        turned([(.13, .17), (.1, .33)], p.x, p.y, COPPER[2], 5)
        ball(.16, (p.x, p.y, .42), "leaf", 1)
        bulb((p.x+.07, p.y-.09, .53), .06, "flower_pink")


def tower_hall():
    """The round hall at the foot: lit arches all round under a skirt of copper."""
    turned([(.84, .2), (.84, 1.04)], 0, 0, PEARL, 16)
    for i in range(8):
        a = FACE+i*tau/8
        if off(a) > 2.2:
            continue
        p = polar(.845, a, 0)
        way = math.degrees(a)+90
        for w, h, d, col in ((.4, .62, .03, GOLD), (.3, .54, .055, "#B8402F" if i == 0 else LIT)):
            n = 4
            pts = [(-w/2, 0), (w/2, 0)]+[(w/2*cos(math.pi*k/n), h-w/2+w/2*sin(math.pi*k/n)) for k in range(n+1)]
            side, out = Vector((-sin(a), cos(a), 0)), Vector((cos(a), sin(a), 0))
            c.mesh([tuple(p+out*d+side*x+Vector((0, 0, .23+z))) for x, z in pts], [tuple(range(len(pts)))], col)
    for i in range(2):
        q = polar(.98-.1*i, FACE, .2+.07*i)
        box((.2, .5, .07), tuple(q), PEARL_D, (0, 0, -45))
    # Three rows of copper, each with a hem of gold.
    for r0, r1, z0, z1, col in ((1.02, .78, 1.02, 1.24, COPPER[1]), (.84, .6, 1.24, 1.5, COPPER[2]), (.66, .42, 1.5, 1.84, COPPER[1])):
        turned([(r0, z0), (r1, z1)], 0, 0, col, 14)
        rim_light(0, 0, z0-.05, r0+.005, .055, 14, GOLD)


def tower_stem(top=6.3):
    zs = [z for z in (1.7, 2.2, 2.8, 3.5, 4.4, 5.3, 5.8, 6.3) if z <= top]
    turned([(stem_r(z), z) for z in zs], 0, 0, PEARL, 10, True)
    for z in (2.5, 3.9, 5.1):
        if z < top:
            rim_light(0, 0, z, stem_r(z)+.03, .08, 10, GOLD)


def tower_spirals(top=1., lit=True):
    """Two bands wind up round the stem, wide apart at the foot, and carry the lamps: at night one sees only them."""
    n = 24
    for k in range(2):
        pts = []
        for i in range(round(n*top)+1):
            t = i/n
            z = 1.75+4.35*t
            pts.append(polar(stem_r(z)+.34*(1-t)+.12, FACE+.5+k*math.pi+t*tau*1.55, z))
        band(pts, .15, COPPER[1], lambda i, p=pts: Vector((p[i].x, p[i].y, 0)), COPPER[2])
        for i in range(1, len(pts), 2):
            p = pts[i]
            bulb((p.x*1.06, p.y*1.06, p.z+.07), .078, BULB if lit else "#D9CDB0")


def petal(a, points, wide, color, back):
    """A petal of the lily: broad in the middle, its two halves bent like a leaf."""
    w = Vector((-sin(a), cos(a), 0))
    out = Vector((cos(a), sin(a), 0))
    v = []
    for p, q in zip(points, wide):
        v += [tuple(p-w*q/2+out*.05*q+Vector((0, 0, .1*q))), tuple(p), tuple(p+w*q/2+out*.05*q+Vector((0, 0, .1*q)))]
    f = [(3*k+j, 3*k+j+1, 3*k+j+4, 3*k+j+3) for k in range(len(points)-1) for j in range(2)]
    two_sides(v, f, color, back)


def tower_crown():
    """The lily: two rings of petals, a lamp on each tip, round one great light; it turns slowly."""
    turned([(.4, 6.26), (.62, 6.46), (.6, 6.52)], 0, 0, COPPER[2], 12)
    with b.moving("lamps", (0, 0, 6.5), b.UP):
        for i in range(12):
            a = i*tau/12
            if i % 2:
                pts, wide = [polar(.4, a, 6.46), polar(.86, a, 6.62), polar(1.2, a, 7.06), polar(1.3, a, 7.5)], (.24, .5, .42, .06)
            else:
                pts, wide = [polar(.42, a, 6.42), polar(1.0, a, 6.4), polar(1.5, a, 6.56), polar(1.8, a, 6.9)], (.26, .56, .46, .06)
            petal(a, pts, wide, "#FFE9A8" if i % 2 else PEARL, GOLD if i % 2 else "#F7DFA0")
            p = pts[-1]
            ball(.15, (p.x, p.y, p.z+.1), BULB, 1)
    turned([(.2, 6.5), (.46, 6.9), (.54, 7.3), (.42, 7.68), (.16, 7.9)], 0, 0, LIT, 10, True)
    for i in range(5):
        a = i*tau/5+.2
        pts = [polar(q+.035, a, z) for q, z in ((.46, 6.9), (.54, 7.3), (.42, 7.68), (.14, 7.92))]
        band(pts, .06, GOLD, lambda k, a=a: Vector((-sin(a), cos(a), 0)))
    horn(0, 0, 7.86, .22, .05, .2, COPPER[2], 8)
    horn(0, 0, 8.02, .05, 0, .66, GOLD, 5)
    bulb((0, 0, 8.2), .1, GOLD)


def risen(by, foot=1.84):
    """Draws out what stands above the hall: the kit's pieces are drawn for a lower tower."""
    bpy.context.view_layer.update()
    high = lambda z: z if z <= foot else foot+(z-foot)*by
    for o in b.parts():
        m, back = o.matrix_world.copy(), o.matrix_world.inverted()
        world = [m @ v.co for v in o.data.vertices]
        low = min(p.z for p in world)
        # The crown keeps its shape and only goes up; the stem and its spirals are drawn out.
        lift = high(6.26)-6.26 if low >= 6.2 else None
        for v, p in zip(o.data.vertices, world):
            v.co = back @ Vector((p.x, p.y, p.z+lift if lift is not None else high(p.z)))
    for part, (pivot, axis) in list(c._parts.items()):
        c._parts[part] = ((pivot[0], pivot[1], pivot[2]+high(6.26)-6.26), axis)


def tower_of_light_8():
    tower_foot()
    tower_hall()
    tower_stem()
    tower_spirals()
    tower_crown()
    risen(1.5)


# ---- The Wind Garden: the Green City --------------------------------------------------------------

LEAF_L, LEAF_M, LEAF_D = "#A6D48C", "#7DB24A", "#4E8F3A"
TIPS = ("#F27EA9", "#F2C14E", "#5BB8E8", "#F58A5B", "#B58AE0", "#6FCF97", "#F2768C")
# Where the mills stand: distance and direction from the middle, height of the hub, size of the rotor. The middle one comes first.
MILLS = ((0, 0, 4.7, 1.32), (2.75, FACE+.42, 2.35, .74), (2.7, FACE+1.5, 3.05, .84), (2.75, FACE+2.6, 3.7, .9), (2.7, FACE-2.65, 3.35, .88),
         (2.75, FACE-1.6, 2.75, .8), (2.7, FACE-.6, 2.1, .72))


def island(x, y, r, seed, high=.3):
    """A floating bowl of cedar and white, full of earth and green."""
    turned([(r*.72, -.08), (r*1.02, high-.05)], x, y, CEDAR[0], 10)
    turned([(r*1.08, high-.07), (r*1.08, high), (r*.9, high+.02)], x, y, PEARL, 10)
    turned([(r*.92, high+.02), (r*.5, high+.17), (.05, high+.22)], x, y, LEAF_M, 9, True)
    rnd = random.Random(seed)
    for i in range(3):
        a, q = FACE+rnd.uniform(-1.7, 1.7), r*rnd.uniform(.5, .76)
        ball(rnd.uniform(.12, .17), (x+q*cos(a), y+q*sin(a), high+.14), (TIPS[(seed+i) % 7], LEAF_L, LEAF_D)[i % 3], 1)


def mill(x, y, h, seed, r=.075):
    """A stem that leans a little away from the wind; the rotor is a model of its own."""
    lean = Vector((-.12, .12, 0))*h/3
    pts = [Vector((x, y, .4))+lean*t*t+Vector((0, 0, (h-.4)*t)) for t in (0, .35, .7, 1)]
    limbs = [(p, r*(1-.45*i/3)) for i, p in enumerate(pts)]
    n = 6
    v = [tuple(p+Vector((q*cos(tau*i/n), q*sin(tau*i/n), 0))) for p, q in limbs for i in range(n)]
    c.shade_smooth(c.mesh(v, [(k*n+i, k*n+(i+1) % n, (k+1)*n+(i+1) % n, (k+1)*n+i) for k in range(3) for i in range(n)], PEARL))
    # Two leaves on the stem, so that it looks grown.
    for k, t in ((0, .42), (1, .62)):
        p = Vector((x, y, .4))+lean*t*t+Vector((0, 0, (h-.4)*t))
        d = Vector((cos(FACE+.9*(-1)**k*1.6), sin(FACE+.9*(-1)**k*1.6), .55))
        s = .2+.05*h
        side = d.cross(Vector((0, 0, 1))).normalized()
        flat([p, p+d*s*.6+side*s*.26, p+d*s*1.25, p+d*s*.6-side*s*.26], LEAF_L if k else LEAF_M)
    return pts[-1]


def rotor(at, r, tip, blades=5):
    """Leaves for sails, their ends in the colour of a flower, and a light in the heart of it."""
    at = Vector(at)
    out = (OUT+Vector((0, 0, .12))).normalized()
    right = Vector((0, 0, 1)).cross(out).normalized()
    up = out.cross(right)
    for i in range(blades):
        a = i*tau/blades+.3
        d, s = right*sin(a)+up*cos(a), right*cos(a)-up*sin(a)
        p = lambda u, w, z=0.: at+d*u*r+s*w*r+out*(z+.07)
        body = [p(.1, -.03), p(.42, -.17, .03), p(.76, -.13, .02), p(.76, .06, -.02), p(.42, .07, -.03), p(.1, .05)]
        end = [p(.76, -.13, .02), p(1.0, -.02), p(.76, .06, -.02)]
        flat(body, PEARL)
        flat(end, tip)
    bulb(at+out*.09, .13*r+.035)


def flat_bridge(a, r0, r1, n=4):
    """An arched footbridge between two islands of the ring."""
    pts = [polar(2.72, r0+(r1-r0)*t, .3+.26*sin(math.pi*t)) for t in [i/n for i in range(n+1)]]
    band(pts, .3, CEDAR[1], lambda k: Vector((pts[k].x, pts[k].y, 0)))
    for s in (1,):
        rail = [p+Vector((p.x, p.y, 0)).normalized()*.13*s+Vector((0, 0, .17)) for p in pts]
        band(rail, .05, PEARL, lambda k: Vector((0, 0, 1)))


def garden_middle():
    island(0, 0, 1.12, 3, .36)
    # A glasshouse round the foot of the great mill.
    turned([(.62, .4), (.66, .62), (.52, .96), (.2, 1.16)], 0, 0, LIT, 10)
    for i in range(6):
        a = i*tau/6+.2
        pts = [polar(r+.02, a, z) for r, z in ((.62, .4), (.66, .62), (.52, .96), (.2, 1.16))]
        band(pts, .07, LEAF_D, lambda k, a=a: Vector((-sin(a), cos(a), 0)))
    rim_light(0, 0, 1.12, .23, .08, 8, GOLD)


def wind_garden_8():
    garden_middle()
    for k, (d, a, h, r) in enumerate(MILLS):
        p = polar(d, a, 0)
        if k:
            island(p.x, p.y, .74+.04*(k % 3), k)
            if k % 2:
                x, y = p.x+.32*cos(FACE+2.4), p.y+.32*sin(FACE+2.4)
                horn(x, y, .4, .045, .03, .3, b.wood, 4)
                for dx, dy, dz, q, col in ((0, 0, .86, .24, "leaf"), (-.14, -.06, .72, .17, "leaf_dark"), (.13, -.08, .74, .17, "leaf_light")):
                    ball(q, (x+dx, y+dy, dz), col, 1)
            rim_light(p.x, p.y, .1, (.74+.04*(k % 3))*1.01, .07, 10, "#6FF0F2")
        rotor(mill(p.x, p.y, h, k, .06+.012*h), r, TIPS[k])
    rim_light(0, 0, .12, 1.13, .08, 10, "#6FF0F2")
    ring_ = sorted(a % tau for _, a, _, _ in MILLS[1:])
    for i, a in enumerate(ring_):
        e = ring_[(i+1) % len(ring_)]+(tau if i+1 == len(ring_) else 0)
        flat_bridge(a, a+.29, e-.29)


# ---- The Sky Lift: the Sky City -------------------------------------------------------------------

LIFT_TOP = 26.


def lift_foot():
    """Petals of shell open round the ring from which the cabin leaves."""
    turned([(1.47, 0), (1.45, .09), (.9, .16)], 0, 0, CREAMY, 18)
    rim_light(0, 0, .03, 1.485, .05, 18, "#6FF0F2")
    for i in range(6):
        a = FACE+math.pi/6+i*tau/6
        w = Vector((-sin(a), cos(a), 0))
        pts = [polar(.62, a, .12), polar(1.0, a, .36), polar(1.24, a, .84), polar(1.26, a, 1.34), polar(1.12, a, 1.72)]
        wide = (.5, .84, .86, .56, .08)
        v = []
        for p, q in zip(pts, wide):
            out = Vector((cos(a), sin(a), 0))
            v += [tuple(p-w*q/2-out*.07*q), tuple(p+out*.04), tuple(p+w*q/2-out*.07*q)]
        f = [(3*k+j, 3*k+j+1, 3*k+j+4, 3*k+j+3) for k in range(4) for j in range(2)]
        for col, faces, move in ((CORAL if i % 2 else APRICOT, f, .0), (CREAMY, [tuple(reversed(q)) for q in f], -.03)):
            c.shade_smooth(c.mesh([tuple(Vector(q)+Vector((cos(a), sin(a), 0))*move) for q in v], faces, col))
        edge = [Vector(v[3*k+j]) for j, ks in ((0, range(5)), (2, reversed(range(4)))) for k in ks]
        band(edge, .05, "#6FF0F2", lambda k, a=a: Vector((cos(a), sin(a), .3)))
    # The way in, towards the player.
    band([polar(1.46, FACE, .1), polar(1.0, FACE, .3), polar(.72, FACE, .5)], .44, SHELL, lambda k: Vector((-sin(FACE), cos(FACE), 0)))
    turned([(.6, .15), (.72, .5), (.66, .56)], 0, 0, SHELL, 14)
    rim_light(0, 0, .42, .73, .08, 14, SUN_GLOW)


def lift_stem(top=LIFT_TOP):
    """Three ribbons wind round each other, so slender high up that one loses them in the sky; a thread of light between them."""
    n = round(28*top/LIFT_TOP)
    for k in range(3):
        pts, turn = [], []
        for i in range(n+1):
            t = (i/28)**1.12
            a = FACE+k*tau/3+tau*2.3*t**.8
            pts.append(polar(.62*(1-t)**.7+.14, a, .5+(LIFT_TOP-.5)*t))
            turn.append(Vector((-sin(a), cos(a), 0)))
        band(pts, lambda t: .5*(1-t)+.13, (SHELL, CREAMY, CORAL)[k], lambda i, q=turn: q[i])
        band([p+Vector((p.x, p.y, 0)).normalized()*.02 for p in pts], lambda t: .14*(1-t)+.04, "#6FF0F2", lambda i, q=turn: q[i])
    high = .5+(LIFT_TOP-.5)*(n/28)**1.12
    core = lambda z: .2*(1-(z-.5)/(LIFT_TOP-.5))+.09
    turned([(core(z), z) for z in [.5+(high-.5)*i/5 for i in range(6)]], 0, 0, PEARL, 8, True)
    for z, q in ((3.0, .64), (6.4, .57), (10.4, .47), (15.0, .36), (20.2, .23)):
        if z < high:
            rim_light(0, 0, z, q+.09, .1, 12, SUN_GLOW, True)


def lift_cabin(z=4.4):
    """An egg of glass and coral that glides up and down within the rings."""
    with b.moving("cabin", (0, 0, z), b.UP):
        turned([(.08, z-.62), (.36, z-.44), (.5, z-.12)], 0, 0, CORAL, 12, True)
        turned([(.5, z-.12), (.51, z+.1), (.44, z+.34)], 0, 0, LIT, 12, True)
        turned([(.45, z+.34), (.3, z+.54), (.06, z+.66)], 0, 0, CORAL, 12, True)
        for h, q in ((-.14, .515), (.32, .455)):
            rim_light(0, 0, z+h, q, .06, 12, SHELL)
        for i in range(4):
            a = FACE+math.pi/4+i*tau/4
            band([polar(.52, a, z-.12), polar(.53, a, z+.1), polar(.46, a, z+.34)], .07, SHELL, lambda k, a=a: Vector((-sin(a), cos(a), 0)))


def sky_lift_8():
    lift_foot()
    lift_stem()
    lift_cabin()


if __name__ == "__main__":
    build_all({"tower_of_light_8": (tower_of_light_8, 4, 2500), "wind_garden_8": (wind_garden_8, 8, 2500), "sky_lift_8": (sky_lift_8, 3, 2500)})
