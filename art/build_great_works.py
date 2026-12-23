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
from landkit import GAIN, beam as wood_beam, build_all  # noqa: F401

CORAL, APRICOT, CREAMY, AQUA = "#F59A7C", "#FFCBA2", "#FFF0DC", "#BDE8EA"
PEARL, PEARL_D = "#FFF6E2", "#E9D6AE"
BULB = "#FFF0B8"
FIRE = "#E8823A"  # polished copper
SAIL = "#FFFFFF"
EARTH, CLAY_D = "#8A6644", "#6B4E34"
LEAST = .058  # no rope, rail or line of light is thinner: it would blink at the usual zoom
# The petals of the Sky Lift lean out over their own shade, so they are painted lighter than the coral they show.
PETALS = ("#FFB79C", "#FFE0C2")


def beam(a, b_, wide, color):
    return wood_beam(a, b_, max(wide, LEAST), color)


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
    if not callable(wide):
        wide = max(wide, LEAST)
    v = []
    for k, at in enumerate(p):
        w = way(k).normalized()*(wide(k/m) if callable(wide) else wide)/2
        v += [tuple(at+w), tuple(at-w)]
    f = [(2*k, 2*k+1, 2*k+3, 2*k+2) for k in range(m)]
    two_sides(v, f, color, back)


def rim_light(x, y, z, r, high, n, color, inside=False):
    """A line of light or gold round something, seen from outside only (or from inside too). One that lies on
    the ground or the water is only painted: by night nothing shines there but lamps and windows."""
    if color == GLOW and z+high < .3:
        color = AQUA
    high = max(high, .066)  # it stands upright, so the camera sees less of it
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


def tower_hall(roof=1):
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
    if not roof:
        return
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


def tower_crown(bud=False):
    """The lily: two rings of petals, a lamp on each tip, round one great light; it turns slowly."""
    turned([(.4, 6.26), (.62, 6.46), (.6, 6.52)], 0, 0, COPPER[2], 12)
    if bud:
        for i in range(10):
            a, out = i*tau/10, .03*(i % 2)
            pts = [polar(.36+out, a, 6.46), polar(.66+out, a, 6.95), polar(.62+out, a, 7.5), polar(.2+out, a, 8.15)]
            petal(a, pts, (.24, .4, .34, .05), *((FIRE, "#C8612F") if i % 2 else ("#F7B733", "#D98A24")))
        turned([(.2, 6.5), (.5, 6.95), (.5, 7.4), (.12, 8.0)], 0, 0, LIT, 10, True)
        for i in range(5):
            q = polar(.16, i*tau/5, 8.24)
            ball(.1, tuple(q), BULB, 1)
        return
    with b.moving("lamps", (0, 0, 6.5), b.UP):
        for i in range(12):
            a = i*tau/12
            if i % 2:
                pts, wide = [polar(.4, a, 6.46), polar(.86, a, 6.62), polar(1.2, a, 7.06), polar(1.3, a, 7.5)], (.24, .5, .42, .06)
            else:
                pts, wide = [polar(.42, a, 6.42), polar(1.0, a, 6.4), polar(1.5, a, 6.56), polar(1.8, a, 6.9)], (.26, .56, .46, .06)
            petal(a, pts, wide, *((FIRE, "#C8612F") if i % 2 else ("#F7B733", "#D98A24")))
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


def risen(by=1.5, foot=1.84):
    """Draws out what stands above the hall: the kit's pieces are drawn for a lower tower. Gives the true height of a drawn one."""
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
    return high


# What every building site has.

def pennant(x, y, z, h, color="#F2584F"):
    """A mast with a long flag: it shows where work goes on, in deep snow too."""
    beam((x, y, z), (x, y, z+h), .075, b.wood)
    flat([(x, y, z+h), (x+.8, y+.06, z+h-.21), (x, y, z+h-.44)], color)


def bank(colors=(EARTH, "#9C7650")):
    """The earth from the pit, thrown up round it. Snow covers what is lower than a fifth of a tile: this stays brown."""
    n = 14
    for i in range(n):
        a, e = FACE+i*tau/n, FACE+(i+1)*tau/n
        z = .25+.05*(i % 3)
        ring = [tuple(polar(q, w, h)) for q, h in ((1.47, 0), (1.34, z), (1.16, z-.02), (1.0, .03)) for w in (a, e)]
        c.mesh(ring, [(2*k, 2*k+1, 2*k+3, 2*k+2) for k in range(3)], colors[i % 2])


def blocks(x, y, z, n, colors, s=.2):
    for i in range(n):
        slab(x+(i % 3)*s*1.08-.02*(i//3), y+.02*(i % 2), z+(i//3)*s*.8, s, s*.9, s*.76, colors[i % len(colors)], colors[(i+1) % len(colors)])


def hoist(x, y, z, high, reach, load=.9, color="#F2B53C", turn=0., cargo=None):
    """A slender crane: a mast, an arm with its weight behind, and something on the rope. `reach`: how far the arm goes, `turn` where to."""
    way = Vector((cos(turn), sin(turn), 0))
    top = Vector((x, y, z+high))
    beam((x, y, z), top+Vector((0, 0, .22)), .085, color)
    beam(top-way*reach*.38, top+way*reach, .065, color)
    for q in (top-way*reach*.36, top+way*reach*.8):
        beam(top+Vector((0, 0, .22)), q, .022, IRON)
    slab(*(top-way*reach*.36-Vector((0, 0, .12))), .2, .2, .18, "#8C8679", "#6E6A66")
    end = top+way*reach*.88
    beam(end, end-Vector((0, 0, load)), .02, b.dark)
    q = end-Vector((0, 0, load))
    if cargo:
        cargo(q)
    else:
        slab(q.x, q.y, q.z-.18, .26, .2, .18, "#E9D6AE", "#C9B690")


def poles(r, z0, z1, n=6, floors=(), start=0.):
    """A round scaffold with floors of planks."""
    for i in range(n):
        p = polar(r, start+i*tau/n, 0)
        beam((p.x, p.y, z0), (p.x, p.y, z1), .045, b.light)
    for z in floors:
        v = [tuple(polar(q, start+i*tau/n, z)) for q in (r*1.12, r*.72) for i in range(n)]
        c.mesh(v, [(i, (i+1) % n, n+(i+1) % n, n+i) for i in range(n)], PLANK[0])
        rim_light(0, 0, z-.05, r*1.12, .06, n, PLANK[1])


def tower_of_light_1():
    # The round is measured out and dug; the first stones lie.
    disc(0, 0, .03, 1.1, CLAY_D, 12)
    bank()
    for i in range(5):
        a = FACE+1.5+i*.45
        v = [tuple(polar(q, w, z)) for z in (.2, .42) for q, w in ((1.42, a), (1.42, a+.41), (1.08, a+.41), (1.08, a))]
        c.mesh(v, [(4, 5, 6, 7), (0, 1, 5, 4), (2, 3, 7, 6), (1, 2, 6, 5), (3, 0, 4, 7)], ("#CFC8B6", "#BDB5A2", "#DAD2BE")[i % 3])
    blocks(.62, -.42, .03, 6, ("#E9E1CF", "#CFC8B6", "#BDB5A2"))
    heap(-.5, -.5, .02, .42, "#A47C54")
    beam((-.62, -.2, .02), (-.42, -.42, .66), .04, b.light)
    pennant(0, 0, 0, 1.75)


def tower_of_light_2():
    # The foot is laid, the wall of the hall goes up under a crane.
    tower_foot_plain()
    n = 16
    for i in range(n):
        h = (.5, .62, .36, .24)[i % 4]
        a, e = i*tau/n, (i+1)*tau/n
        v = [tuple(polar(q, w, z)) for z in (.2, .2+h) for q, w in ((.84, a), (.84, e), (.7, e), (.7, a))]
        c.mesh(v, [(4, 5, 6, 7), (0, 1, 5, 4), (2, 3, 7, 6), (1, 2, 6, 5), (3, 0, 4, 7)], (PEARL, PEARL_D)[i % 2])
    disc(0, 0, .24, .7, EARTH, 12)
    hoist(0, .1, .2, 2.3, 1.5, .8, turn=FACE+.5)
    blocks(.86, -1.02, .17, 5, (PEARL, PEARL_D, "#CFC8B6"), .19)
    poles(1.02, .1, 1.05, 8, (.66,), .4)
    pennant(0, .1, 2.6, .55)


def tower_foot_plain():
    turned([(1.45, 0), (1.45, .09)], 0, 0, "#CFC8B6", 14)
    turned([(1.3, .09), (1.3, .17)], 0, 0, PEARL, 14)
    turned([(1.02, .17), (1.02, .23)], 0, 0, PEARL_D, 14)


def tower_of_light_3():
    # The hall stands, its arches are lit: the first light. The copper for the roof waits.
    tower_foot_plain()
    tower_hall(0)
    disc(0, 0, 1.05, .84, PLANK[1], 16)
    for i in range(8):
        a = i*tau/8+.2
        beam(polar(.92, a, 1.05), polar(.42, a, 1.8), .05, b.light)
    rim_light(0, 0, 1.76, .44, .08, 10, b.light, True)
    hoist(0, .0, 1.05, 2.4, 1.6, 1.0, turn=FACE-.7, cargo=lambda q: horn(q.x, q.y, q.z-.3, .3, .12, .3, COPPER[1], 7))
    for i, (x, y) in enumerate(((1.05, -.98), (.98, -.72))):
        horn(x, y, .17+.0*i, .24, .1, .22, (COPPER[1], COPPER[2])[i], 7)


def tower_of_light_4():
    # Under its copper roof, with trees in tubs; the stem has begun.
    tower_foot()
    tower_hall()
    tower_stem(2.9)
    high = risen()
    top = high(2.8)
    poles(.52, 1.7, top+.35, 6, (top-.35,), .3)
    hoist(0, 0, top, 1.5, 1.4, .8, turn=FACE+.9, cargo=lambda q: horn(q.x, q.y, q.z-.34, .2, .2, .34, PEARL, 8, PEARL_D))


def tower_of_light_5():
    # Two thirds up, and the first round of lamps burns.
    tower_foot()
    tower_hall()
    tower_stem(4.45)
    tower_spirals(.5)
    high = risen()
    top = high(4.4)
    poles(.44, top-1.3, top+.3, 6, (top-.9, top-.1), .3)
    hoist(0, 0, top, 1.35, 1.3, .9, turn=FACE-.9, cargo=lambda q: horn(q.x, q.y, q.z-.34, .18, .18, .34, PEARL, 8, PEARL_D))


def tower_of_light_6():
    # The stem is whole, every lamp of the spirals burns; the heart of the lily goes up.
    tower_foot()
    tower_hall()
    tower_stem()
    tower_spirals()
    high = risen()
    top = high(6.3)
    horn(0, 0, top-.04, .4, .62, .2, COPPER[2], 12, GOLD)
    poles(.78, top-.5, top+.9, 6, (top+.2,), .3)
    hoist(-.3, .3, top+.1, 1.9, 1.3, .75, turn=FACE, cargo=lambda q: ball(.3, (q.x, q.y, q.z-.28), LIT, 1))


def tower_of_light_7():
    # The lily is still a bud, closed round its light.
    tower_foot()
    tower_hall()
    tower_stem()
    tower_spirals()
    tower_crown(True)
    risen()


def tower_of_light_8():
    tower_foot()
    tower_hall()
    tower_stem()
    tower_spirals()
    tower_crown()
    risen()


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
    out = (OUT+Vector((0, 0, .55))).normalized()  # a little up, into the light
    right = Vector((0, 0, 1)).cross(out).normalized()
    up = out.cross(right)
    for i in range(blades):
        a = i*tau/blades+.3
        d, s = right*sin(a)+up*cos(a), right*cos(a)-up*sin(a)
        p = lambda u, w, z=0.: at+d*u*r+s*w*r+out*(z+.07)
        body = [p(.1, -.04), p(.4, -.2, .02), p(.66, -.18, .02), p(.66, .08, -.02), p(.4, .09, -.02), p(.1, .06)]
        end = [p(.66, -.18, .02), p(.86, -.12, .01), p(1.02, -.01), p(.84, .07, -.01), p(.66, .08, -.02)]
        flat(body, SAIL)
        flat(end, tip[i % len(tip)] if isinstance(tip, tuple) else tip)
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
    glasshouse()
    rim_light(0, 0, .12, 1.13, .08, 10, GLOW)


def glasshouse(glass=True):
    """Round the foot of the great mill."""
    if glass:
        turned([(.62, .4), (.66, .62), (.52, .96), (.2, 1.16)], 0, 0, LIT, 10)
    for i in range(6):
        a = i*tau/6+.2
        pts = [polar(r+.02, a, z) for r, z in ((.62, .4), (.66, .62), (.52, .96), (.2, 1.16))]
        band(pts, .07, LEAF_D, lambda k, a=a: Vector((-sin(a), cos(a), 0)))
    rim_light(0, 0, 1.12, .23, .08, 8, GOLD)


TIP = ("#F27EA9", "#F2B53C", "#4FB0E6", "#F07A45", "#A06FDE")


def buoy(x, y, color="#E2504A"):
    horn(x, y, -.06, .15, .12, .16, color, 7, "#FFF6E2")
    beam((x, y, .1), (x, y, .52), .035, b.light)
    flat([(x, y, .52), (x+.26, y+.02, .44), (x, y, .34)], color)


def raft(x, y, w=1.1, d=.8, z=0.):
    slab(x, y, z-.06, w, d, .14, PLANK[0], PLANK[1])


def hub(k):
    """Where a mill stands and where its rotor turns."""
    d, a, h, _ = MILLS[k]
    p = polar(d, a, 0)
    return p, h


def outer(k, bare=False, tall=1., rotor_=True, lit=True, tree=True):
    """One of the six islands of the ring with its mill."""
    p, h = hub(k)
    r = .74+.04*(k % 3)
    if bare:
        turned([(r*.72, -.08), (r*1.02, .25)], p.x, p.y, CEDAR[0], 10)
        turned([(r*1.08, .23), (r*1.08, .3), (r*.9, .32)], p.x, p.y, PEARL, 10)
        turned([(r*.92, .32), (r*.4, .42), (.05, .44)], p.x, p.y, EARTH, 8)
    else:
        island(p.x, p.y, r, k)
    if tree and k % 2:
        x, y = p.x+.32*cos(FACE+2.4), p.y+.32*sin(FACE+2.4)
        horn(x, y, .4, .045, .03, .3, b.wood, 4)
        for dx, dy, dz, q, col in ((0, 0, .86, .24, "leaf"), (-.14, -.06, .72, .17, "leaf_dark"), (.13, -.08, .74, .17, "leaf_light")):
            ball(q, (x+dx, y+dy, dz), col, 1)
    if lit:
        rim_light(p.x, p.y, .1, r*1.01, .07, 10, GLOW)
    if tall:
        mill(p.x, p.y, .4+(h-.4)*tall, k, .06+.012*h)


def bridges(which=range(6)):
    ring_ = sorted(a % tau for _, a, _, _ in MILLS[1:])
    for i in which:
        a, e = ring_[i], ring_[(i+1) % 6]+(tau if i == 5 else 0)
        flat_bridge(a, a+.29, e-.29)


def tug(x, y, turn):
    """A little boat that brings the islands."""
    d, s = Vector((cos(turn), sin(turn), 0)), Vector((-sin(turn), cos(turn), 0))
    at = Vector((x, y, 0))
    deck = [at+d*u+s*w for u, w in ((.62, 0), (.3, .22), (-.42, .2), (-.42, -.2), (.3, -.22))]
    v = [tuple(p*1+Vector((0, 0, z))) for z in (-.05, .16) for p in deck]
    c.mesh(v, [(i, (i+1) % 5, 5+(i+1) % 5, 5+i) for i in range(5)]+[(5, 6, 7, 8, 9)], CORAL)
    q = at-d*.1
    slab(q.x, q.y, .16, .3, .26, .24, PEARL, PEARL_D)
    horn(q.x-.02, q.y+.04, .4, .05, .05, .2, "#2F8F86", 6, "#2F8F86")


def middle_bare():
    turned([(.8, -.08), (1.14, .31)], 0, 0, CEDAR[0], 10)
    turned([(1.21, .29), (1.21, .36), (1.0, .38)], 0, 0, PEARL, 10)
    turned([(1.03, .38), (.5, .5), (.05, .52)], 0, 0, EARTH, 9)


# The parts that turn: one rotor, set on every mill by the game (`ROTORS` in src/render/greatworkview.ts has the same places).
def rotors(which):
    for k in which:
        p, h = hub(k)
        at = p+Vector((-.12, .12, 0))*h/3+Vector((0, 0, h))
        if k == which[0]:
            with b.moving("rotor", tuple(at), (OUT+Vector((0, 0, .55))).normalized()):
                rotor(at, MILLS[k][3], TIP)


def wind_garden_1():
    # Buoys mark the ring; a raft with timber lies in its middle.
    for k in range(1, 7):
        p, _ = hub(k)
        buoy(p.x, p.y, TIP[k % 5])
    raft(0, 0, 1.7, 1.3)
    for i in range(5):
        beam((-.6, -.3+.13*(i % 3), .15+.13*(i//3)), (.45, -.3+.13*(i % 3), .15+.13*(i//3)), .12, (CEDAR[0], CEDAR[1])[i % 2])
    blocks(.2, .25, .08, 5, (PEARL, PEARL_D), .22)
    tug(1.25, -1.35, FACE+2.6)


def wind_garden_2():
    # The great bowl floats; a crane on a raft fills it with earth.
    middle_bare()
    raft(1.5, -.9, 1.2, .9)
    hoist(1.55, -.9, .08, 2.1, 1.7, .9, turn=FACE+math.pi+.25, cargo=lambda q: horn(q.x, q.y, q.z-.22, .16, .24, .22, IRON, 7, EARTH))
    heap(1.9, -.75, .08, .28, EARTH)
    for k in range(1, 7):
        p, _ = hub(k)
        buoy(p.x, p.y, TIP[k % 5])


def wind_garden_3():
    # It is green, the ribs of the glasshouse stand, the great stem grows. The first island arrives.
    island(0, 0, 1.12, 3, .36)
    glasshouse(False)
    mill(0, 0, 2.7, 0, .11)
    poles(.42, 1.2, 3.1, 5, (2.5,), .3)
    hoist(.1, -.1, 2.6, 1.3, 1.2, .8, turn=FACE+.8, cargo=lambda q: horn(q.x, q.y, q.z-.3, .08, .08, .3, PEARL, 6))
    outer(4, True, 0, tree=False)
    tug(-1.3, -.6, FACE+1.2)


def wind_garden_4():
    # The great mill turns, and light burns in the glasshouse. Two islands are planted.
    garden_middle()
    mill(0, 0, MILLS[0][2], 0, .116)
    outer(4, tall=1)
    outer(3, tall=.55, tree=False)
    outer(5, True, 0, lit=False, tree=False)
    p, _ = hub(5)
    tug(p.x+.75, p.y-1.0, FACE+math.pi)
    for k in (1, 2, 6):
        q, _ = hub(k)
        buoy(q.x, q.y, TIP[k % 5])
    rotors((0, 4))


def wind_garden_5():
    # Half the ring: three islands with their mills, the first bridges.
    garden_middle()
    mill(0, 0, MILLS[0][2], 0, .116)
    for k in (3, 4, 5):
        outer(k)
    outer(2, True, 0, lit=False, tree=False)
    bridges(BACK)
    p, _ = hub(2)
    tug(p.x+1.0, p.y-.5, FACE+2.4)
    for k in (1, 6):
        q, _ = hub(k)
        buoy(q.x, q.y, TIP[k % 5])
    rotors((0, 3, 4, 5))


def wind_garden_6():
    garden_middle()
    mill(0, 0, MILLS[0][2], 0, .116)
    for k in (2, 3, 4, 5):
        outer(k)
    outer(1, True, .5, tree=False)
    outer(6, True, .4, lit=False, tree=False)
    bridges(BACK)
    p, _ = hub(6)
    tug(p.x+.9, p.y-.9, FACE+math.pi)
    rotors((0, 2, 3, 4, 5))


def wind_garden_7():
    # Every mill turns; only the last bridges and trees are missing.
    garden_middle()
    mill(0, 0, MILLS[0][2], 0, .116)
    for k in range(1, 7):
        outer(k, tree=k in (3, 5))
    bridges(MOST)
    rotors(tuple(range(7)))


def wind_garden_8():
    garden_middle()
    mill(0, 0, MILLS[0][2], 0, .116)
    for k in range(1, 7):
        outer(k)
    bridges()
    rotors(tuple(range(7)))


# Which bridges stand when: those between the islands 3, 4 and 5, then all but the one in front.
_ring = sorted(range(1, 7), key=lambda k: MILLS[k][1] % tau)
BACK = [i for i in range(6) if _ring[i] in (3, 4, 5) and _ring[(i+1) % 6] in (3, 4, 5)]
MOST = [i for i in range(6) if {_ring[i], _ring[(i+1) % 6]} != {1, 6}]


# ---- The Sky Lift: the Sky City -------------------------------------------------------------------

LIFT_TOP = 26.


def petals(grown=1., which=range(6)):
    """Petals of shell round the ring from which the cabin leaves."""
    for i in which:
        a = FACE+math.pi/6+i*tau/6
        w = Vector((-sin(a), cos(a), 0))
        out = Vector((cos(a), sin(a), 0))
        pts = [polar(.62+(q-.62)*(.5+.5*grown), a, .12+(z-.12)*grown) for q, z in ((.62, .12), (1.0, .36), (1.24, .84), (1.26, 1.34), (1.12, 1.72))]
        v = []
        for p, q in zip(pts, (.5, .84, .86, .56, .08)):
            q *= .45+.55*grown
            v += [tuple(p-w*q/2-out*.07*q), tuple(p+out*.04), tuple(p+w*q/2-out*.07*q)]
        f = [(3*k+j, 3*k+j+1, 3*k+j+4, 3*k+j+3) for k in range(4) for j in range(2)]
        for col, faces, move in ((PETALS[i % 2 == 0], f, .0), (CREAMY, [tuple(reversed(q)) for q in f], -.03)):
            c.shade_smooth(c.mesh([tuple(Vector(q)+out*move) for q in v], faces, col))
        edge = [Vector(v[3*k+j]) for j, ks in ((0, range(5)), (2, reversed(range(4)))) for k in ks]
        band(edge, .05, GLOW, lambda k, a=a: Vector((cos(a), sin(a), .3)))


def lift_base(lit=True):
    turned([(1.47, 0), (1.45, .09), (.9, .16)], 0, 0, CREAMY, 18)
    if lit:
        rim_light(0, 0, .03, 1.485, .05, 18, GLOW)


def lift_ring():
    # The way in, towards the player, and the ring itself.
    band([polar(1.46, FACE, .1), polar(1.0, FACE, .3), polar(.72, FACE, .5)], .44, SHELL, lambda k: Vector((-sin(FACE), cos(FACE), 0)))
    turned([(.6, .15), (.72, .5), (.66, .56)], 0, 0, SHELL, 14)
    rim_light(0, 0, .42, .73, .08, 14, SUN_GLOW)


CORE = lambda z: .24*(1-(z-.5)/(LIFT_TOP-.5))+.11
WOUND = lambda t: .66*(1-t)**.7+.18  # how far from the middle the ribbons wind


def lift_core(top):
    n = max(1, round(6*top/LIFT_TOP))
    turned([(CORE(z), z) for z in [.5+(top-.5)*i/n for i in range(n+1)]], 0, 0, PEARL, 8, True)


def lift_ribbons(top=LIFT_TOP):
    """Three ribbons wind round each other, each with a line of light, up to the height `top`; they stay broad to the end."""
    for k in range(3):
        pts, turn = [], []
        for i in range(29):
            t = (i/28)**1.12
            z = .5+(LIFT_TOP-.5)*t
            if z > top+.01:
                break
            a = FACE+k*tau/3+tau*2.3*t**.8
            pts.append(polar(WOUND(t), a, z))
            turn.append(Vector((-sin(a), cos(a), 0)))
        share = (len(pts)-1)/28
        band(pts, lambda t: .56-.2*t*share, (SHELL, CREAMY, CORAL)[k], lambda i, q=turn: q[i])
        band([p+Vector((p.x, p.y, 0)).normalized()*.02 for p in pts], lambda t: .16-.05*t*share, GLOW, lambda i, q=turn: q[i])


RINGS = (3.0, 6.4, 10.4, 15.0, 20.2)


def lift_rings(top=LIFT_TOP, color=SUN_GLOW):
    for z in RINGS:
        if z < top:
            rim_light(0, 0, z, WOUND((z-.5)/(LIFT_TOP-.5))+.09, .12, 12, color, True)


def lift_star():
    """The end of the stem, for the eye to find: a star of eight rays."""
    at = Vector((0, 0, LIFT_TOP+.35))
    side = ACROSS
    for i in range(8):
        a = i*tau/8
        d, w = side*cos(a)+Vector((0, 0, sin(a))), side*-sin(a)+Vector((0, 0, cos(a)))
        long = 1.05 if i % 2 == 0 else .55
        flat([at+w*.13, at+d*long, at-w*.13], BULB)
    bulb(at+OUT*.05, .3)


def egg(z, x=0., y=0.):
    turned([(.08, z-.62), (.36, z-.44), (.5, z-.12)], x, y, CORAL, 12, True)
    turned([(.5, z-.12), (.51, z+.1), (.44, z+.34)], x, y, LIT, 12, True)
    turned([(.45, z+.34), (.3, z+.54), (.06, z+.66)], x, y, CORAL, 12, True)
    for h, q in ((-.14, .515), (.32, .455)):
        rim_light(x, y, z+h, q, .06, 12, SHELL)
    for i in range(4):
        a = FACE+math.pi/4+i*tau/4
        band([Vector((x, y, 0))+polar(.52, a, z-.12), Vector((x, y, 0))+polar(.53, a, z+.1), Vector((x, y, 0))+polar(.46, a, z+.34)], .07, SHELL, lambda k, a=a: Vector((-sin(a), cos(a), 0)))


def lift_cabin(z=4.4):
    """An egg of glass and coral that glides up and down within the rings."""
    with b.moving("cabin", (0, 0, z), b.UP):
        egg(z)


def helper(x, y, z, carry=None):
    """A drone that builds: four small rotors, a light, something in its arms."""
    ball(.13, (x, y, z), SHELL, 1, scale=(1.3, 1.3, .6))
    for dx, dy in ((-.2, -.2), (.2, -.2), (-.2, .2), (.2, .2)):
        disc(x+dx, y+dy, z+.07, .11, GLASS_L, 6)
    bulb((x, y, z-.11), .05, GLOW)
    if carry:
        beam((x, y, z-.1), (x, y, z-.4), .015, IRON)
        slab(x, y, z-.6, .24, .2, .2, carry, SHELL_D)


def collar(z, r=1.0):
    """A ring that floats round the stem's end while it grows."""
    halo(0, 0, z, r, .11, CORAL, n=14)
    rim_light(0, 0, z-.03, r+.1, .06, 14, SUN_GLOW)
    for i in range(3):
        a = FACE+i*tau/3
        beam(polar(CORE(z), a, z), polar(r, a, z), .05, SHELL_D)


def sky_lift_1():
    # A ring of light on the ground shows where it will stand; helpers bring the first parts.
    disc(0, 0, .03, 1.1, CLAY_D, 12)
    bank()
    rim_light(0, 0, .02, .96, .06, 14, GLOW, True)
    for i in range(6):
        a = FACE+1.0+i*.42
        v = [tuple(polar(q, w, z)) for z in (.2, .4) for q, w in ((1.42, a), (1.42, a+.36), (1.06, a+.36), (1.06, a))]
        c.mesh(v, [(4, 5, 6, 7), (0, 1, 5, 4), (2, 3, 7, 6), (1, 2, 6, 5), (3, 0, 4, 7)], (CREAMY, CORAL)[i % 2])
    for x, y, col in ((.36, -.56, CORAL), (.7, -.2, SHELL)):
        slab(x, y, .03, .4, .36, .38, col, "#FFB79C" if col == CORAL else CREAMY)
    pennant(0, .1, 0, 1.75)
    helper(-.35, -.75, 1.35, APRICOT)
    helper(.75, .55, 1.75)


def sky_lift_2():
    # The shell of the foot is closed, two petals stand.
    lift_base()
    petals(.8, (0, 5, 2, 3))
    turned([(.6, .15), (.7, .36)], 0, 0, SHELL_D, 14)
    helper(.95, -1.0, 1.35, CORAL)
    helper(-.7, -.6, 1.7, APRICOT)
    slab(.3, -1.12, .1, .36, .3, .34, CORAL, "#FFB79C")
    pennant(0, 0, .2, 2.0)


def sky_lift_3():
    # All petals grow, the stem looks out of them.
    lift_base()
    petals(.72)
    lift_ring()
    lift_core(3.2)
    collar(3.1, .8)
    helper(1.15, -.5, 3.3, CORAL)
    helper(-.7, -.9, 2.6)


def sky_lift_4():
    # The flower is open. The stem is as high as the town hall, its first ribbons wind.
    lift_base()
    petals()
    lift_ring()
    lift_core(7.4)
    lift_ribbons(4.2)
    collar(7.2)
    helper(1.3, -.6, 7.6, CORAL)
    helper(-1.1, -.9, 6.4, SHELL)


def sky_lift_5():
    # Half way: the ribbons shine, the first ring burns.
    lift_base()
    petals()
    lift_ring()
    lift_core(13)
    lift_ribbons(9.6)
    lift_rings(9)
    collar(12.8)
    helper(1.3, -.8, 13.2, CORAL)
    helper(-1.2, -.7, 10.6, SHELL)


def sky_lift_6():
    # Out of the picture already. The cabin stands ready before the foot.
    lift_base()
    petals()
    lift_ring()
    lift_core(20)
    lift_ribbons(17.5)
    lift_rings(17)
    collar(19.8)
    egg(.74, .98, -.98)
    helper(1.15, -.6, 5.4)


def sky_lift_7():
    # Whole, and the cabin takes its first ride; only its star is missing.
    lift_base()
    petals()
    lift_ring()
    lift_core(LIFT_TOP)
    lift_ribbons()
    lift_rings(17)
    lift_cabin()


def sky_lift_8():
    lift_base()
    petals()
    lift_ring()
    lift_core(LIFT_TOP)
    lift_ribbons()
    lift_rings()
    lift_star()
    lift_cabin()


# ---- From far away: a few flat faces ----------------------------------------------------------------

def tower_far(step):
    horn(0, 0, 0, 1.45, 1.42, .16, "#CFC8B6" if step > 1 else EARTH, 7, PEARL if step > 1 else CLAY_D)
    if step == 1:
        slab(.5, -.4, .1, .6, .5, .3, "#E9E1CF", "#CFC8B6")
        return
    horn(0, 0, .16, .86, .84, .9 if step > 2 else .5, LIT if step > 2 else PEARL, 5, PEARL_D if step < 4 else None)
    if step > 3:
        horn(0, 0, 1.0, 1.06, .4, .86, COPPER[1], 6)
    top = {1: 0, 2: 2.6, 3: 3.4, 4: 3.4, 5: 5.7, 6: 8.5, 7: 8.5, 8: 8.5}[step]
    if step > 3:
        horn(0, 0, 1.8, .42, .24, top-1.8, PEARL, 5)
    if step > 4:
        flat([(.5, -.3, 2.2), (.62, -.2, 2.2), (-.2, -.42, top*.62), (-.32, -.5, top*.62)], LIT)
    if step in (2, 3, 4, 5, 6):
        flat([(-.5, -.5, top+.9), (1.0, -.9, top+.9), (1.0, -.9, top+1.04), (-.5, -.5, top+1.04)], "#F2B53C")
        horn(0, 0, top-.5 if step > 3 else .6, .07, .05, 1.7 if step > 3 else top, "#F2B53C", 3)
    if step == 7:
        horn(0, 0, 8.4, .4, .8, .7, FIRE, 6)
        horn(0, 0, 9.1, .8, 0, 1.4, "#F7B733", 6)
    if step == 8:
        horn(0, 0, 8.4, .45, 1.8, .55, FIRE, 7)
        horn(0, 0, 8.95, 1.8, 0, .1, "#F7B733", 7)
        horn(0, 0, 8.9, .74, 0, 1.6, LIT, 6)


def garden_far(step):
    there = {1: (), 2: (0,), 3: (0, 4), 4: (0, 3, 4), 5: (0, 3, 4, 5), 6: (0, 2, 3, 4, 5), 7: range(7), 8: range(7)}[step]
    if step == 1:
        slab(0, 0, 0, 1.8, 1.4, .3, PLANK[0], PLANK[1])
    for k in there:
        p, h = hub(k)
        green = not (step == 2 or (step == 3 and k == 4))
        rim, top = AQUA if step > 3 else PEARL, LEAF_M if green else EARTH
        if k:
            disc(p.x, p.y, .1, .96, PEARL, 6)
            disc(p.x, p.y, .34, .84, top, 5)
        else:
            horn(p.x, p.y, -.02, 1.2, 1.24, .36, rim, 5, top, FACE)
        if step > 3 or (step == 3 and k == 0):
            q = Vector((-.12, .12, 0))*h/3
            x, y = p.x+q.x, p.y+q.y
            flat([(p.x-.07, p.y-.07, .3), (p.x+.07, p.y+.07, .3), (x, y, h)], SAIL)
            s = MILLS[k][3]
            b_, o = Vector((x, y, h)), ACROSS*s
            back = (Vector((0, 0, 1.3))-OUT).normalized()*s  # leaning back, into the light
            flat([b_-o-back*.4, b_+o-back*.4, b_+back*1.1], SAIL if k else "#F27EA9")
    if step == 8:
        flat([(-.5, -.5, .4), (.5, .5, .4), (0, 0, 1.2)], LIT)


def lift_far(step):
    horn(0, 0, 0, 1.47, 1.3, .16, CREAMY if step > 1 else EARTH, 7, AQUA if step == 1 else SHELL)
    if step > 1:
        g = {2: .5, 3: .7}.get(step, 1)
        horn(0, 0, .1, .6, 1.2*(.6+.4*g), 1.5*g, CORAL, 6)
    top = {3: 3.2, 4: 7.4, 5: 13, 6: 20}.get(step, LIFT_TOP)
    if step > 2:
        horn(0, 0, .5, .3, .2, top-.5, SHELL, 4)
    if step > 3:
        n = 6
        reach = {4: 4.2, 5: 9.6, 6: 17.5}.get(step, LIFT_TOP)
        for i in range(round(n*reach/LIFT_TOP)):
            z = .8+(LIFT_TOP-.8)*i/n
            e = z+LIFT_TOP/n
            s = ACROSS*(.52-.05*i)*(-1)**i
            flat([s+Vector((0, 0, z)), s+Vector((0, 0, z+.9)), -s+Vector((0, 0, e+.5)), -s+Vector((0, 0, e-.4))], GLOW if i % 2 else CORAL)
    if step == 8:
        # Bigger than up close: from there it must still be found.
        at = Vector((0, 0, LIFT_TOP+.6))
        high = (Vector((0, 0, 1.3))-OUT).normalized()  # leaning back, into the light
        for i in range(4):
            d, w = (ACROSS, high)[i % 2]*(1 if i < 2 else -1), (high, ACROSS)[i % 2]
            flat([at+w*.45, at+d*2.3, at-w*.45], BULB)
        bulb(at+OUT*.1, .6)


STEPS = {"tower_of_light": 4, "wind_garden": 8, "sky_lift": 3}  # and how many tiles across


def from_far(build, step):
    def run():
        GAIN[0] = 1.05
        build(step)
        GAIN[0] = 1.
    return run


def low_pictures(render=c._render):
    """The Sky Lift leaves its menu picture through the upper edge, as it does the screen: whole it would be a thread."""
    def shot(path, size, height=None):
        name = os.path.basename(path)[:-4]
        low = os.path.dirname(path) == c.THUMBS_DIR and name in {f"sky_lift_{i}" for i in range(4, 9)}
        if low:
            cam = c.bpy.context.scene.camera
            up = Vector((-1, 1, 2)).normalized()
            cam.location += up*(up.dot(Vector((0, 0, 3.4)))-up.dot(cam.location))
            cam.data.ortho_scale = 7.6
        render(path, size, height)
        if low:
            image = c.bpy.data.images.load(path)
            px = list(image.pixels)
            for row in range(size*5//6, size):  # rows count from the bottom
                for k in range(row*size*4+3, (row+1)*size*4, 4):
                    px[k] *= 1-(row-size*5//6)/(size/6)
            image.pixels = px
            image.save()
    c._render = shot


if __name__ == "__main__":
    here = globals()
    low_pictures()
    build_all({f"{name}_{i}": (here[f"{name}_{i}"], wide, 2500) for name, wide in STEPS.items() for i in range(1, 9)}
              | {f"{name}_{i}_far": (from_far(far, i), STEPS[name], 80) for name, far in (("tower_of_light", tower_far), ("wind_garden", garden_far), ("sky_lift", lift_far)) for i in range(1, 9)})
