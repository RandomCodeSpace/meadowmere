"""The landmarks: old places in the outer regions, brought back in four steps.

    Blender -b -t 5 --factory-startup --python art/build_landmarks.py [-- hollow_tree_0 ...]

<name>_0 is the ruin, _1 the same place cleared, _2 with its scaffold, _3 finished. The step before must be seen in the
next one: the same trunk, the same quay, the same mound stands in all four. Ruins belong to the land (worn stone, moss,
roots, no straight line left), finished ones to the village (paint, lamps, flags). Each place has one outline of its own
that must read at zoom 18 on a phone, from the ruin on. Models face the camera: their open side looks to -Y and +X.
Those in the water have their waterline at z = 0, like the ships.
"""
import math
import os
import random
import sys
from math import cos, sin, tau

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agekit import *  # noqa: F401,F403
from build_ages_water import hull
from build_ages_work import crystal
import woods
from woods import OAK, OAK_2, BUSH, crown, ramp
import bpy
from mathutils import Euler, Matrix, Vector, noise

LIT, LIT_SIDE, FLAME = "#FFDE86", "#FFC35B", "#FFD98A"
FACE = -math.pi/4  # the way to the camera
STONE = ("#5E564A", "#968C7A", "#C4BAA5")
MOSS = Vector(c.hex_rgb("#6F8440"))
SNOW = Vector(c.hex_rgb("#EDF4FA"))


# ---- Grown and weathered shapes --------------------------------------------------------------

def smooth(a, b_, x):
    t = max(0, min(1, (x-a)/(b_-a)))
    return t*t*(3-2*t)


def off(a, at=FACE):
    """The angle between two directions, 0 to pi."""
    return abs((a-at+math.pi) % tau-math.pi)


def painted(o, paint, crease=None):
    """Colours every point of a mesh: `paint(place, normal)` gives a linear colour. `crease`: edges sharper than this stay sharp."""
    me = o.data
    layer = me.attributes.new(name="Tint", type="FLOAT_VECTOR", domain="POINT")
    for v in me.vertices:
        layer.data[v.index].vector = paint(v.co, v.normal)
    c.shade_smooth(o)
    if crease:
        me.set_sharp_from_angle(angle=math.radians(crease))
    return o


def shell(n, levels, point, paint, crown_at=None, crease=None):
    """A closed wall of `n` points round, one ring for each level: `point(angle, level)`; closed on top at `crown_at`."""
    v = [tuple(point(tau*i/n, t)) for t in levels for i in range(n)]
    f = [(k*n+i, k*n+(i+1) % n, (k+1)*n+(i+1) % n, (k+1)*n+i) for k in range(len(levels)-1) for i in range(n)]
    if crown_at is not None:
        top = (len(levels)-1)*n
        v.append(tuple(crown_at))
        f += [(top+i, top+(i+1) % n, len(v)-1) for i in range(n)]
    return painted(c.mesh(v, f, "white"), paint, crease)


def limb(points, r0, r1, paint, n=5, cap=True):
    """A bent bough through `points`, thinner towards its end."""
    p = [Vector(q) for q in points]
    v, f = [], []
    for k, at in enumerate(p):
        way = (p[min(k+1, len(p)-1)]-p[max(k-1, 0)]).normalized()
        side = way.cross(Vector((0, 0, 1)) if abs(way.z) < .9 else Vector((1, 0, 0))).normalized()
        up = side.cross(way)
        r = r0+(r1-r0)*k/(len(p)-1)
        v += [tuple(at+(side*cos(tau*i/n)+up*sin(tau*i/n))*r) for i in range(n)]
        if k:
            f += [((k-1)*n+(i+1) % n, (k-1)*n+i, k*n+i, k*n+(i+1) % n) for i in range(n)]
    if cap:
        f.append(tuple(reversed(range((len(p)-1)*n, len(p)*n))))
    return painted(c.mesh(v, f, "white"), paint)


def bark(palette, moss=.0):
    def paint(p, n):
        a = math.atan2(p.y, p.x)
        t = .42+.2*sin(9*a+p.z*1.3)+.5*noise.noise(Vector((p.x*3, p.y*3, p.z*1.1)))+.08*p.z
        rgb = ramp(palette, t)
        green = moss*max(0, min(1, (1.1-p.z)*.7+n.z*.8+1.4*noise.noise(p*2.2)))
        return rgb.lerp(MOSS, min(.85, green))
    return paint


def stones(seed=0, moss=.8, palette=STONE):
    def paint(p, n):
        t = .4+.25*p.z+.55*noise.noise(Vector((p.x*2.6, p.y*2.6, p.z*6))+Vector((seed, 3, 0)))
        green = moss*max(0, min(1, (n.z-.6)*3))*max(0, min(1, .4+2*noise.noise(p*3+Vector((9, seed, 0)))))
        return ramp(palette, t).lerp(MOSS, green)
    return paint


def heap(x, y, z, r, color):
    """What fills a basket."""
    cone(r, r*.35, r*.6, (x, y, z+r*.3), color, 7)


def toadstool(x, y, s=1., z=0., cap="#C8553D"):
    cyl(.035*s, .16*s, (x, y, z+.08*s), "#EFE3CB", 5)
    cone(.13*s, .03*s, .1*s, (x, y, z+.19*s), cap, 7)


def bramble(lobes, seed, count=46, palette=BUSH):
    return crown(lobes, 0, palette, seed, leaf=.12, count=count)


def ladder(a, b_, w=.17, rungs=7, color=b.light):
    """Two rails from foot to head with rungs across, seen from the front."""
    a, b_ = Vector(a), Vector(b_)
    side = Vector((cos(FACE+math.pi/2), sin(FACE+math.pi/2), 0))*w/2
    for s in (-1, 1):
        beam(a+side*s, b_+side*s, .035, color)
    for i in range(1, rungs):
        p = a.lerp(b_, i/rungs)
        beam(p-side, p+side, .028, color)


def lantern(x, y, z, s=1., drop=.16):
    """A small lamp on a cord."""
    beam((x, y, z), (x, y, z-drop), .014, b.dark)
    cyl(.05*s, .1*s, (x, y, z-drop-.05*s), LIT, 6)
    cone(.075*s, .015*s, .06*s, (x, y, z-drop+.02*s), IRON, 6)


# ---- The giant hollow tree ----------------------------------------------------------------------

GREY_BARK = ("#3E3A33", "#7D7567", "#B4AB99")
LIVE_BARK = ("#3B2A1D", "#7A5D42", "#AD8C68")
R_TREE, HOLLOW = .6, 1.28


def tree_wall(a, z, height):
    """How far out the trunk's skin stands: roots at the foot, ribs up the side, a shoulder where the boughs leave."""
    lobes = .5+.5*cos(5*a+1.1)
    r = R_TREE*(1-.17*min(z/2.2, 1))+.6*math.exp(-z/.24)*(.25+.75*lobes*lobes)+.05*cos(5*a+1.1)+.022*sin(11*a+z*2)
    r += .1*smooth(height-.7, height, z)
    half = .62*math.sqrt(max(0, 1-(z/HOLLOW)**2.4)) if z < HOLLOW else 0
    return .2 if off(a) < half else r


def tree_trunk(height, palette, moss, broken=0.):
    n = 24
    levels = [0, .1, .26, .62, 1.02, 1.27, 1.7, height-.4, height]
    paint = bark(palette, moss)

    def point(a, z):
        r = tree_wall(a, z, height)
        jag = broken*(.5+.5*sin(3*a+.7)+.55*noise.noise(Vector((cos(a)*2.2, sin(a)*2.2, 5)))) if z == height else 0
        # It leans a little, as old trees do.
        return (r*cos(a)-.05*z, r*sin(a)+.05*z, z+jag)

    def skin(p, normal):
        if math.hypot(p.x+.05*p.z, p.y-.05*p.z) < .3 and p.z < 1.3:
            return Vector(c.hex_rgb("#21180F"))
        return paint(p, normal)
    shell(n, levels, point, skin, (-.05*height, .05*height, height-(.55 if broken else -.12)))
    return paint


def boughs(paint, height, ends, r=.2, cut=False):
    """The great limbs from the top of the trunk to each of `ends`."""
    for i, end in enumerate(ends):
        end = Vector(end)
        a = math.atan2(end.y, end.x)
        foot = Vector((.24*cos(a)-.05*height, .24*sin(a)+.05*height, height-.32))
        middle = foot.lerp(end, .5)+Vector((0, 0, .1))
        limb((foot, middle, end), r, r*.52, paint)
        if cut:
            # Sawn clean: a pale face.
            way = (end-middle).normalized()
            o = cyl(r*.5, .03, end+way*.012, b.light, 7)
            o.rotation_euler = way.to_track_quat('Z', 'Y').to_euler()


STUBS = ((.72, .3, 2.75), (-.62, .62, 2.95), (-.5, -.62, 2.6))


def hollow_tree_0():
    paint = tree_trunk(2.3, GREY_BARK, .9, .62)
    boughs(paint, 2.3, STUBS)
    # A limb it lost lies before it, and brambles have closed the hollow.
    limb(((-1.2, -.82, .16), (-.55, -1.12, .2), (.12, -1.2, .13)), .17, .1, paint)
    limb(((-.55, -1.12, .2), (-.5, -1.32, .55)), .08, .03, paint, 4)
    bramble([((.5, -.62, .3), .3), ((.72, -.36, .24), .25), ((.36, -.46, .72), .28), ((.62, -.5, .55), .24), ((.42, -.85, .16), .2)], 4, 92, ("#2F4A26", "#5C7C38", "#93AC56"))
    bramble([((-.42, -.5, 1.5), .2), ((-.5, -.42, 1.95), .17), ((-.36, -.6, 1.1), .19), ((-.5, -.62, .7), .22)], 9, 44, ("#2F4A26", "#5C7C38", "#93AC56"))
    for x, y, s in ((.98, .52, 1.1), (1.16, .36, .75), (-1.02, -.3, 1.)):
        toadstool(x, y, s, cap="#B9825A")


def sprigs(ends, seed, r=.17, count=17, more=1):
    """New green on old wood: thin, ragged tufts here and there along the boughs."""
    rnd = random.Random(seed)
    for k, (x, y, z) in enumerate(ends):
        for i in range(1+more):
            q = Vector((x, y, z))*(1-.2*i)+Vector((rnd.uniform(-.2, .2), rnd.uniform(-.2, .2), .42*i*.5+rnd.uniform(-.02, .14)))
            a = rnd.random()*tau
            lobes = [(tuple(q), r), (tuple(q+Vector((r*1.1*cos(a), r*1.1*sin(a), r*.35))), r*.62), (tuple(q-Vector((r*.8*cos(a), r*.8*sin(a), -r*.2))), r*.5)]
            crown(lobes, 0, OAK_2, seed+k*3+i, True, .17, far_count=count)


def hollow_tree_1():
    paint = tree_trunk(2.42, LIVE_BARK, .55, .28)
    boughs(paint, 2.42, STUBS, cut=True)
    # Sawn logs in a pile, and the first green after a hundred years.
    for x, z in ((-1.18, .13), (-.93, .13), (-1.055, .345)):
        cyl(.125, .62, (x, -.92, z), "#7A5D42", 8, (90, 0, 0))
        cyl(.1, .635, (x, -.92, z), b.light, 8, (90, 0, 0))
    sprigs([(x*1.05, y*1.05, z+.1) for x, y, z in STUBS], 3)
    for x, y, s in ((.98, .52, 1.1), (1.16, .36, .75)):
        toadstool(x, y, s)
    beam((.98, -.62, 0), (.86, -.5, .82), .04, b.wood)
    box((.18, .03, .2), (1., -.64, .1), IRON, (0, 0, 45))


def hollow_tree_2():
    paint = tree_trunk(2.55, LIVE_BARK, .4, .1)
    ends = ((.8, .36, 3.0), (-.72, .7, 3.2), (-.6, -.66, 2.95), (.3, -.2, 3.2))
    boughs(paint, 2.55, ends)
    # Half a crown already: thin, with sky between.
    rnd = random.Random(4)
    crown([((x-.12, y+.12, z), r) for (x, y, z), r in woods.scatter(rnd, 6, .62, 3.0, .5, .36)], 2.72, OAK_2, 4, True, .21, far_count=120)
    sprigs(ends[:3], 9, .24, 20, 0)
    # The scaffold stands before it: posts, two floors, braces, a ladder, and the frame of the door.
    posts = ((1.22, -.12), (.2, -1.24), (1.12, -1.1))
    for x, y in posts:
        beam((x, y, 0), (x, y, 2.35), .07, b.light)
    for z in (1.28, 2.12):
        for i in range(4):
            q = Vector((.2+.13*i, -1.24+.13*i, z))
            beam(q+Vector((.02, .0, 0)), q+Vector((.92, .92, 0)), .045, (b.light, "#B98A50")[i % 2]).scale.x *= 3.2
    beam((.2, -1.24, .1), (1.22, -.12, 1.25), .045, b.wood)
    beam((1.12, -1.1, .1), (1.22, -.12, 1.2), .045, b.wood)
    beam((.2, -1.24, 1.3), (1.12, -1.1, 2.1), .045, b.wood)
    ladder((1.02, -1.22, 0), (.76, -.86, 1.32))
    for s in (-1, 1):
        x, y = .5*cos(FACE)+s*.3*cos(FACE+1.571), .5*sin(FACE)+s*.3*sin(FACE+1.571)
        beam((x, y, 0), (x, y, .95), .07, b.wood)
    for i in range(3):
        box((.6, .15, .04), (-.95, -1.05, .03+.045*i), (b.light, "#B98A50")[i % 2], (0, 0, 8*i-6))


def hollow_tree_3():
    height = 2.62
    paint = tree_trunk(height, LIVE_BARK, .3)
    boughs(paint, height, ((.86, .4, 3.0), (-.86, -.5, 2.95), (.3, -.5, 3.1)), .22)
    rnd = random.Random(6)
    lobes = woods.scatter(rnd, 13, .94, 3.02, .82, .5)
    crown([((x-.1, y+.12, z), r) for (x, y, z), r in lobes], 2.6, OAK, 3, leaf=.24, count=132)
    # The room in the trunk: a warm floor of light behind an open door.
    d = Vector((cos(FACE), sin(FACE), 0))
    s = Vector((-d.y, d.x, 0))
    turn = math.degrees(FACE)
    arch = [(-.27, 0), (.27, 0), (.27, .62), (.16, .84), (0, .92), (-.16, .84), (-.27, .62)]
    room = d*.44+Vector((-.03, .03, .05))
    c.mesh([tuple(room+s*u+Vector((0, 0, v))) for u, v in arch], [tuple(range(7))], LIT)
    for (u0, v0), (u1, v1) in zip(arch[1:]+arch[:1], arch[2:]+arch[:2]):
        if v0+v1 > .1:
            q = d*.56+Vector((-.03, .03, .05))
            beam(q+s*u0*1.12+Vector((0, 0, v0)), q+s*u1*1.12+Vector((0, 0, v1)), .085, b.wood)
    box((.3, .05, .74), tuple(d*.76+s*.4+Vector((0, 0, .42))), "#4E8F6A", (0, 0, turn+52))
    for i in range(2):
        box((.24, .74-.16*i, .06), tuple(d*(.86-.14*i)+Vector((0, 0, .03+.055*i))), "stone_light", (0, 0, turn))
    # Round windows, a balcony with a rail, and the stair up to it.
    for a, z, r in ((-1.75, 1.78, .13), (-.05, 2.0, .13), (-1.5, .75, .11)):
        q = tree_wall(a, z, height)
        at = Vector((q*cos(a)-.05*z, q*sin(a)+.05*z, z))
        out, side = Vector((cos(a), sin(a), 0)), Vector((-sin(a), cos(a), 0))
        for rr, t, col in ((r+.05, .02, b.wood), (r, .05, LIT)):
            ring = [at+out*t+side*rr*cos(tau*i/8)+Vector((0, 0, rr*sin(tau*i/8))) for i in range(8)]
            c.mesh([tuple(v) for v in ring], [tuple(range(8))], col)
    ring = [(-1.56+.29*i) for i in range(6)]
    for i, a in enumerate(ring):
        z = 1.5
        at = lambda r, zz, aa=a: (r*cos(aa)-.05*z, r*sin(aa)+.05*z, zz)
        o = box((.44, .28, .05), at(.72, z), (b.light, "#B98A50")[i % 2], (0, 0, math.degrees(a)))
        if i % 2 == 0 or i == 5:
            beam(at(.9, z), at(.9, z+.27), .035, b.wood)
        if i:
            beam(at(.9, z+.27), at(.9, z+.27, ring[i-1]), .035, b.wood)
    for i in range(7):
        a, z = 1.22-i*.2, .17+i*.19
        box((.34, .2, .05), (.84*cos(a)-.05*z, .84*sin(a)+.05*z, z), (b.light, "#B98A50")[i % 2], (0, 0, math.degrees(a)))
    for x, y, z in ((.86, -.3, 2.66), (.2, -.84, 2.62), (-.46, -.74, 2.72)):
        lantern(x, y, z, 1.4, .3)
    # What the forest gives: baskets of berries and mushrooms.
    for x, y, col in ((1.12, -.62, "#B23A5B"), (.52, -1.24, "#5B4A9E"), (.82, -1.1, "#D9A05A")):
        cone(.1, .14, .15, (x, y, .075), "#C99A5B", 7)
        heap(x, y, .15, .12, col)
    for x, y, q in ((-1.05, -.62, 1.35), (-.86, -.86, .9)):
        toadstool(x, y, q)


# ---- The sunken harbour ---------------------------------------------------------------------------

WEED = Vector(c.hex_rgb("#4C6A3C"))
QUAY = ("#6B665C", "#9E9788", "#CCC4B1")


def quay_stone(x, y, z, w, d, h, seed, tilt=(0, 0), turn=0., weed=.8, palette=QUAY):
    """A hewn block: straight once, its edges worn round, dark weed where the sea reaches."""
    o = box((w, d, h), (0, 0, 0), "white")
    b.bpy.context.view_layer.objects.active = o
    m = Matrix.Translation((x, y, z+h/2)) @ Euler((math.radians(tilt[0]), math.radians(tilt[1]), math.radians(turn))).to_matrix().to_4x4() @ Matrix.Diagonal((w, d, h, 1))
    o.matrix_world = Matrix.Identity(4)
    rnd = random.Random(seed)
    for v in o.data.vertices:
        v.co = m @ v.co+Vector((rnd.uniform(-.03, .03), rnd.uniform(-.03, .03), rnd.uniform(-.025, .025)))
    o.data.update()

    def paint(p, n):
        rgb = ramp(palette, .42+.8*noise.noise(p*1.9+Vector((seed, 0, 0)))+.3*(n.z > .5))
        return rgb.lerp(WEED, weed*smooth(.26, .03, p.z))
    painted(o, paint, 20)
    return o


# The quay is an angle open to the camera: down the left side, then along the back.
LINE = [(-1.17, -1.12+.42*i) for i in range(5)]+[(-1.12+.44*i, 1.14) for i in range(1, 6)]
CORNER = (-.86, .82)


def quay(keep, tilt=0., drop=0., top=False, weed=.8, height=.42):
    for i, (x, y) in enumerate(LINE):
        if i not in keep:
            continue
        r = random.Random(i*7+1)
        side = i < 5
        w, d = (.56, .43) if side else (.45, .56)
        t = (tilt*r.uniform(-1, 1), tilt*r.uniform(-1, 1))
        quay_stone(x, y, -drop*r.uniform(0, 1), w, d, height, i, t, tilt*r.uniform(-1, 1), weed)
        if top:
            quay_stone(x, y, height, w+.07, d+.01, .09, i+40, (0, 0), 0, 0, ("#8F897C", "#BDB5A4", "#DDD5C3"))


def pile(x, y, h, lean=(0, 0), r=.055):
    beam((x, y, 0), (x+lean[0], y+lean[1], h), r*2, "#6B4E34")
    cyl(r*1.25, .05, (x+lean[0], y+lean[1], h), "#8A6A48", 6)


def sunken_harbour_0():
    quay((0, 1, 3, 5, 7, 9), 15, .22)
    # One arch of the old crane house still stands, leaning, with a tree of weed on it.
    for k, (x, y, h, lean) in enumerate(((-1.0, .62, 1.25, 9), (-.62, 1.12, .8, -14))):
        for i in range(3):
            quay_stone(x+.03*i*(1-2*k), y, h/3*i, .36, .34, h/3+.03, 20+k*5+i, (0, lean), 8*i, .8)
    quay_stone(-.84, .82, 1.2, .74, .32, .24, 33, (10, 16), 38, 0)
    bramble([((-.98, .62, 1.5), .15), ((-.76, .84, 1.56), .15)], 12, 22)
    # The last ship that came here: her bow rears out of the water, planks gone from her ribs, the mast fallen back.
    ashore = set(bpy.data.objects)
    way, side = Vector((.94, -.34, 0)).normalized(), Vector((.34, .94, 0)).normalized()
    wood = lambda p, n: ramp(("#3B2E22", "#75604A", "#A8937A"), .45+.7*noise.noise(p*4)).lerp(WEED, .75*smooth(.3, .02, p.z))
    foot = Vector((-.38, -.42, 0))
    keel = [foot+way*q+Vector((0, 0, h)) for q, h in ((1.62, 1.2), (1.5, .84), (1.18, .46), (.78, .2), (.36, .05))]
    limb(keel, .085, .07, wood)
    wide, tall = (0, .15, .3, .4, .42), (0, .3, .46, .52, .5)
    rib = lambda i, s, t: keel[i]+side*s*wide[i]*math.sin(min(1, t*1.25)*math.pi/2)+Vector((0, 0, tall[i]*t))
    for i in (1, 2, 3, 4):
        for s in (-1, 1):
            limb((keel[i], rib(i, s, .5), rib(i, s, 1.12)), .045, .03, wood, 4)
    for s, gone in ((-1, (2, .72)), (1, (3, .4))):
        for i in range(4):
            for t in (.36, .72, 1.0):
                if (i, t) != gone and not (i == 3 and t == 1.0):
                    beam(rib(i, s, t), rib(i+1, s, t), .045, "#6B5642").scale.y = .13
    limb((foot+way*.62+Vector((0, 0, .1)), foot+way*.3+Vector((0, 0, .95)), foot+way*-.12+Vector((0, .04, 1.72))), .055, .03, wood)
    beam(foot+way*.2-side*.5+Vector((0, 0, 1.3)), foot+way*.06+side*.5+Vector((0, 0, 1.5)), .045, "#6B5642")
    q = [foot+way*.2-side*.46+Vector((0, 0, 1.28)), foot+way*.07+side*.44+Vector((0, 0, 1.46)), foot+way*.24+side*.2+Vector((0, 0, .92)), foot+way*.3-side*.1+Vector((0, 0, 1.02)), foot+way*.36-side*.36+Vector((0, 0, .72))]
    c.mesh(q, [(0, 1, 2, 3, 4), (4, 3, 2, 1, 0)], "#CFC4AA")
    for o in set(bpy.data.objects)-ashore:
        o.location = foot+(o.location-foot)*1.24
        o.scale *= 1.24
    for x, y in ((1.2, .3), (.1, .62)):
        quay_stone(x, y, -.1, .42, .36, .28, int(x*50), (12, -9), 25)


def raft(x, y, w, d, turn=0.):
    n = round(w/.13)
    m = Matrix.Translation((x, y, 0)) @ Matrix.Rotation(turn, 4, 'Z')
    for i in range(n):
        a, e = m @ Vector((-w/2+w*(i+.5)/n, -d/2, .05)), m @ Vector((-w/2+w*(i+.5)/n, d/2, .05))
        beam(a, e, .115, ("#A87C4E", "#94693F")[i % 2])


def sunken_harbour_1():
    quay(range(10), 0, .0, weed=.55)
    # The arch is down, its stones wait in rows; poles mark where the crane house will stand.
    for i, (x, y, z) in enumerate(((-1.0, .5, .42), (-1.0, .12, .42), (-.98, .32, .66), (-.35, 1.14, .42), (.02, 1.14, .42), (-.18, 1.12, .66))):
        quay_stone(x, y, z, .34, .33, .22, 60+i, (0, 0), 6*i, 0, STONE)
    for x, y in ((-.4, .38), (-1.2, .38), (-1.2, 1.3), (-.4, 1.3)):
        pile(x, y, 1.05)
    raft(.36, -.3, .92, .8, .5)
    for i, (x, y, z) in enumerate(((.28, -.28, .1), (.56, -.36, .1), (.4, -.3, .34))):
        quay_stone(x, y, z, .3, .28, .24, 80+i, (0, 0), 28+9*i, 0, STONE)
    for x, y, col in ((1.18, -.1, "#D2512E"), (.98, -1.16, "#D2512E"), (-.32, -1.22, "#D2512E")):
        # A cask for a buoy, a pole on it with a scrap of cloth.
        cyl(.13, .17, (x, y, .085), "#A8743B", 8)
        cyl(.135, .05, (x, y, .085), "#FFF6E2", 8)
        beam((x, y, .1), (x+.03, y, .72), .028, b.dark)
        c.mesh([(x+.03, y, .7), (x+.03, y, .5), (x+.24, y+.05, .6)], [(0, 1, 2), (2, 1, 0)], col)


def sheer(x, y, z, h, reach):
    """A tripod with a stone on its rope."""
    top = Vector((x+reach[0], y+reach[1], z+h))
    for dx, dy in ((-.34, -.1), (.12, .34), (.3, -.3)):
        beam((x+dx, y+dy, z), top, .06, b.light)
    return top


def sunken_harbour_2():
    quay(range(10), 0, 0, True, .45)
    x, y = CORNER
    base(x, y)
    # The frame of the crane house without its boards.
    z = 1.36
    for dx in (-.4, .4):
        for dy in (-.36, .36):
            beam((x+dx, y+dy, z), (x+dx, y+dy, z+.95), .075, b.light)
    for zz in (z+.03, z+.93):
        for s in (-1, 1):
            beam((x-.4, y+s*.36, zz), (x+.4, y+s*.36, zz), .07, b.wood)
            beam((x+s*.4, y-.36, zz), (x+s*.4, y+.36, zz), .07, b.wood)
    beam((x-.4, y-.36, z), (x+.4, y-.36, z+.9), .05, b.wood)
    beam((x+.4, y-.36, z+.9), (x+.4, y+.36, z), .05, b.wood)
    for s in (-1, 1):
        beam((x+s*.4, y-.36, z+.93), (x+s*.4, y, z+1.6), .06, b.light)
        beam((x+s*.4, y+.36, z+.93), (x+s*.4, y, z+1.6), .06, b.light)
    beam((x-.5, y, z+1.6), (x+.5, y, z+1.6), .065, b.wood)
    # Scaffold before it, on piles in the water.
    for px, py in ((-.36, .12), (.12, .52), (.12, .98), (-.86, .12)):
        beam((px, py, 0), (px, py, 2.3), .06, b.light)
    for i in range(3):
        beam((-.92, .1+.1*i, 1.32), (.2, .1+.1*i, 1.32), .04, (b.light, "#B98A50")[i % 2]).scale.x *= 2.3
        beam((.02+.1*i, .1, 1.36), (.02+.1*i, 1.06, 1.36), .04, (b.light, "#B98A50")[i % 2]).scale.x *= 2.3
    ladder((.3, -.02, .05), (.12, .14, 1.36))
    raft(.62, -.55, .98, .84, .45)
    top = sheer(.62, -.55, .1, 1.15, (0, 0))
    beam(top, top-Vector((0, 0, .5)), .02, b.dark)
    quay_stone(.62, -.55, .42, .3, .28, .24, 90, (0, 0), 20, 0, STONE)
    for i in range(3):
        quay_stone(-1.16, -1.0+.36*i, .51, .3, .28, .2, 95+i, (0, 0), 7*i, 0, STONE)


def base(x, y):
    """The stone foot of the crane house, with an arch a boat's load passes through."""
    q = ("#7E796E", "#ADA595", "#D3CBB8")
    for i in range(3):
        z = .5+.24*i
        for dx, dy, w, d in ((-.33, 0, .24, .8), (.33, 0, .24, .8)):
            quay_stone(x+dx, y+dy, z, w, d, .25, 100+i*3+int(dx > 0), (0, 0), 0, 0, q)
    quay_stone(x, y, 1.2, .94, .84, .17, 120, (0, 0), 0, 0, q)
    box((.44, .6, .7), (x, y+.08, .85), "#2C2A2B")


def sunken_harbour_3():
    quay(range(10), 0, 0, True, .3)
    x, y = CORNER
    base(x, y)
    # The crane house: timber and white boards leaning out over the water, under a steep sea-green roof.
    z = 1.36
    cream, frame, sea = "#F4E8CD", "#6E4826", ["#1E6E68", "#46AE9E", "#2F9084", "#6CC8B4"]
    box((.92, .84, .86), (x, y, z+.43), cream)
    for dx in (-.46, 0, .46):
        box((.06, .05, .86), (x+dx, y-.425, z+.43), frame)
        box((.05, .06, .86), (x+.465, y+dx*.9, z+.43), frame)
    for zz in (0, .45, .86):
        box((.98, .05, .06), (x, y-.43, z+zz), frame)
        box((.05, .9, .06), (x+.47, y, z+zz), frame)
    for dx in (-.23, .23):
        box((.2, .03, .22), (x+dx, y-.43, z+.66), LIT)
    box((.03, .24, .22), (x+.475, y+.2, z+.66), LIT_SIDE)
    h = .92
    v = [(-.6, -.56, 0), (.6, -.56, 0), (.6, .56, 0), (-.6, .56, 0), (-.42, 0, h), (.42, 0, h)]
    o = c.mesh([(x+p, y+q, z+.86+r) for p, q, r in v], [(0, 1, 5, 4), (2, 3, 4, 5), (1, 2, 5), (3, 0, 4), (3, 2, 1, 0)], sea[2])
    for k in range(1, 4):
        t = k/4
        for a, e, col in (((-.6, -.56), (.6, -.56), sea[k % 4]), ((.6, -.56), (.6, .56), sea[(k+1) % 4])):
            at = lambda p, q: (x+p*(1-t)+(math.copysign(.42, p))*t, y+q*(1-t), z+.86+h*t)
            beam(at(*a), at(*e), .045, col)
    beam((x-.44, y, z+.86+h), (x+.44, y, z+.86+h), .06, GOLD)
    # The jib reaches out of the gable over the basin with its rope and hook, a little hood over it; the great wheel that
    # men walk in turns on the front.
    root = Vector((x+.3, y-.06, z+.86))
    tip = root+Vector((1.2, -.1, .62))
    for s in (-.07, .07):
        side = Vector((0, s, 0))
        beam(root+side, tip+side, .08, frame)
    beam(Vector((x+.46, y-.06, z+.42)), root+Vector((.74, -.06, .38)), .07, frame)
    beam(tip+Vector((-.42, 0, -.08)), tip+Vector((.12, 0, .17)), .12, sea[1]).scale.x = .3
    cyl(.09, .18, tip, IRON, 8, (90, 0, 0))
    beam(tip, tip-Vector((0, 0, 1.5)), .024, b.dark)
    low = tip-Vector((0, 0, 1.5))
    box((.3, .3, .26), low-Vector((0, 0, .13)), b.light, (0, 0, 20))
    box((.32, .06, .27), low-Vector((0, 0, .13)), b.wood, (0, 0, 20))
    wx, wy, wz = x+.02, y-.56, z+.3
    with b.moving("treadwheel", (wx, wy, wz), (0, 1, 0)):
        n, r = 9, .43
        for i in range(n):
            a, e = tau*i/n, tau*(i+1)/n
            beam((wx+r*cos(a), wy, wz+r*sin(a)), (wx+r*cos(e), wy, wz+r*sin(e)), .05, frame).scale.y = .15
        for i in range(3):
            a = i*tau/6
            beam((wx-r*cos(a), wy, wz-r*sin(a)), (wx+r*cos(a), wy, wz+r*sin(a)), .045, b.light)
        cyl(.07, .2, (wx, wy, wz), IRON, 7, (90, 0, 0))
    # The end of the quay: a bastion with a lantern and a flag; the other end: fish, nets and bollards.
    cone(.4, .36, .34, (-1.14, -1.1, .66), "#ADA595", 9)
    cyl(.41, .07, (-1.14, -1.1, .85), "#D3CBB8", 9)
    beam((-1.14, -1.1, .88), (-1.14, -1.1, 1.36), .05, IRON)
    cyl(.1, .17, (-1.14, -1.1, 1.44), LIT, 7)
    cone(.15, .02, .13, (-1.14, -1.1, 1.59), sea[0], 7)
    flag(1.18, 1.2, .5, 1.0, "#D2512E", 1.1)
    for i, (px, py) in enumerate(((.5, 1.1), (.8, 1.2), (.82, .98))):
        cone(.1, .13, .14, (px, py, .58), "#C99A5B", 7)
        heap(px, py, .65, .115, ("#9CC4D8", "#C7DCE6", "#7FB2CC")[i])
    for px, py in ((-.98, -.62), (-.98, -.1), (.28, .94)):
        cone(.05, .065, .13, (px, py, .57), IRON, 6)
    boat(.5, -.42)


def boat(x, y):
    """A fishing boat at her mooring, with one bright sail."""
    before = set(b.parts())
    hull(0, 0, 0, 1.05, .42, .24, "#2F6F92", "#F2C14E", "#C99A5B")
    beam((0, -.02, .2), (0, -.02, 1.22), .04, b.wood)
    q = [(0, .0, 1.18), (0, .0, .36), (.07, .46, .42), (.05, .3, .72)]
    c.mesh(q, [(0, 1, 2, 3), (3, 2, 1, 0)], "#E9704B")
    c.mesh([(0, -.04, 1.1), (0, -.04, .38), (-.04, -.42, .3)], [(0, 1, 2), (2, 1, 0)], "#FFF6E2")
    new = later(before)
    b.turn(new, math.radians(-52))
    for o in new:
        o.location.x += x
        o.location.y += y


# ---- The ice cave ---------------------------------------------------------------------------------

COLD = ("#3E4651", "#707A86", "#A9B2BB")
ICE = ("#1C5D8E", "#6FBFE0", "#D6F2FB")
CRYSTALS = ("#D9F5FD", "#8FD6EE", "#4FA8D2", "#EFFCFF")


# A hill in ledges: height and reach of each, foot to top. Rock stands bare where it is steep, snow lies on the ledges.
LEDGES = ((0, 1.44), (.1, 1.36), (.5, 1.24), (.6, 1.06), (1.02, .95), (1.12, .72), (1.48, .6), (1.58, .42), (1.84, .3))


def mound(mouth, high, snow=1., seed=0):
    """The hill of the cave. `mouth`: how wide it stands open (radians to each side), `high`: how high."""
    n = 27

    def point(a, k):
        z, r = LEDGES[k]
        d = Vector((cos(a), sin(a), 0))
        # Buttresses and gullies run down it, the same ones on every ledge, and each ledge breaks off where it likes.
        rib = abs(noise.noise(d*2.1+Vector((seed, 5, 0))))*2-.42
        r *= 1+.3*rib+.13*noise.noise(d*3.7+Vector((0, seed, z*1.7)))
        z *= 1+.34*noise.noise(d*1.3+Vector((3, seed, 0)))*smooth(1.9, 1.3, z)
        # Lower towards the camera, so that the mouth shows under its brow.
        z *= 1-.1*smooth(1.2, 0, off(a))
        half = mouth*math.sqrt(max(0, 1-(z/high)**2.2)) if mouth and z < high else 0
        if off(a) < half:
            r = .42
        elif off(a) < mouth+.3 and z < high+.3:
            r = max(r, .96)
        return (r*cos(a)-.14-.06*z, r*sin(a)+.14+.06*z, z)

    def paint(p, normal):
        x, y = p.x+.14+.06*p.z, p.y-.14-.06*p.z
        if mouth and math.hypot(x, y) < .6 and p.z < high and off(math.atan2(y, x)) < mouth:
            return ramp(ICE, .3+.5*p.z/high+.5*noise.noise(p*3))
        rgb = ramp(COLD, .3+.16*p.z+.75*noise.noise(Vector((p.x*2.2, p.y*2.2, p.z*5))))
        lies = snow*smooth(.5, .72, normal.z+.25*noise.noise(p*3))
        return rgb.lerp(SNOW, min(1, lies))
    return shell(n, range(len(LEDGES)), point, paint, (-.25, .25, 1.95), 24)


def mouth_at(out, aside, z=0.):
    """A place before the cave: `out` along the way to the camera, `aside` to the right of it."""
    return Vector((out*cos(FACE)-aside*sin(FACE)-.12, out*sin(FACE)+aside*cos(FACE)+.12, z))


def icicles(spots, color="#D6F2FB"):
    for out, aside, z, h in spots:
        cone(.004, .05, h, mouth_at(out, aside, z-h/2), color, 5)


def boulder(at, r, h, seed, snow=.7):
    o = woods.boulder((0, 0), r, h, seed, small=True)
    layer = o.data.attributes["Tint"]
    for v in o.data.vertices:
        t = ramp(COLD, .4+.5*v.co.z/h+.5*noise.noise(v.co*4+Vector((seed, 0, 0))))
        layer.data[v.index].vector = t.lerp(SNOW, snow*smooth(.55, .85, v.normal.z))
    o.location = (at[0], at[1], at[2] if len(at) > 2 else 0)
    return o


def ice(at, r, h, lean=(0, 0)):
    """A crystal that leans by `lean` degrees along x and y."""
    crystal(at[0], at[1], at[2] if len(at) > 2 else 0, r, h, tuple(math.tan(math.radians(a)) for a in lean), CRYSTALS)


def ice_cave_0():
    mound(.5, .8, 1.)
    # The mouth has fallen in: boulders and slabs of ice before it, a broken door in the drift.
    for i, (out, aside, z, r, h) in enumerate(((.86, .1, 0, .36, .52), (.8, -.4, 0, .3, .42), (1.12, -.12, 0, .24, .26), (.98, .46, 0, .27, .34), (.76, -.05, .4, .24, .3), (1.3, .34, 0, .15, .15), (1.26, -.5, 0, .17, .17))):
        boulder(mouth_at(out, aside, z), r, h, 5+i)
    for out, aside, r, h, lean in ((1.0, .24, .1, .62, (12, 18)), (.92, -.26, .08, .5, (-14, 8)), (.7, .5, .09, .5, (10, -12))):
        ice(mouth_at(out, aside), r, h, lean)
    q = mouth_at(1.34, .02, .1)
    box((.4, .06, .62), q, "#6B5642", (62, 14, -30))
    box((.42, .03, .07), q+Vector((.0, -.03, .04)), IRON, (62, 14, -30))
    beam(mouth_at(1.2, .86, 0), mouth_at(1.24, .92, .74), .06, "#6B5642")
    box((.36, .04, .16), mouth_at(1.23, .9, .62), "#8A7257", (0, 24, -38))


def ice_cave_1():
    mound(.6, 1.12, .9)
    icicles(((.84, -.4, 1.06, .34), (.86, -.2, 1.22, .3), (.88, .03, 1.28, .46), (.86, .24, 1.22, .28), (.84, .42, 1.06, .36)))
    for i, (out, aside, r, h) in enumerate(((.95, .92, .28, .36), (1.22, .82, .2, .22), (.92, -.94, .3, .4), (1.2, -.86, .18, .2))):
        boulder(mouth_at(out, aside), r, h, 25+i)
    for out, aside, r, h, lean in ((.5, -.2, .07, .4, (4, 6)), (.52, .22, .06, .3, (-5, 0))):
        ice(mouth_at(out, aside), r, h, lean)
    q = mouth_at(1.16, .42)
    beam(q, q+Vector((-.06, .08, .8)), .035, b.light)
    box((.2, .03, .24), q+Vector((0, 0, .12)), IRON, (12, 0, 40))
    beam(mouth_at(1.2, -.4), mouth_at(1.0, -.52, .74), .035, b.light)
    cone(.03, .0, .4, mouth_at(1.0, -.52, .74), IRON, 4, (90, 0, 40))


def gate_frame(z=1.18, w=.62, out=1.02, color=b.wood):
    for s in (-1, 1):
        beam(mouth_at(out, s*w), mouth_at(out, s*w, z), .11, color)
        beam(mouth_at(out, s*w, z-.32), mouth_at(out, s*(w-.3), z), .07, color)
    beam(mouth_at(out, -w-.14, z+.03), mouth_at(out, w+.14, z+.03), .12, color)


def ice_cave_2():
    mound(.62, 1.2, .9)
    gate_frame(1.2)
    for s in (-1, 1):
        beam(mouth_at(.62, s*.5), mouth_at(.62, s*.5, 1.0), .08, b.light)
    beam(mouth_at(.62, -.56, 1.02), mouth_at(.62, .56, 1.02), .08, b.light)
    # Scaffold up to the brow, a sledge with the first blocks, and a tripod over the top.
    for out, aside in ((1.3, .86), (1.3, -.86), (.72, 1.1), (.72, -1.1)):
        beam(mouth_at(out, aside), mouth_at(out, aside, 1.85), .06, b.light)
    for i in range(4):
        beam(mouth_at(1.32-.13*i, -.94, 1.42), mouth_at(1.32-.13*i, .94, 1.42), .042, (b.light, "#B98A50")[i % 2]).scale.x *= 2.7
    beam(mouth_at(1.3, -.86, .1), mouth_at(.72, -1.1, 1.4), .045, b.wood)
    beam(mouth_at(1.3, .86, .1), mouth_at(.72, 1.1, 1.4), .045, b.wood)
    beam(mouth_at(1.32, .88, 1.8), mouth_at(1.32, -.88, 1.8), .04, b.light)
    ladder(mouth_at(1.5, .62), mouth_at(1.32, .5, 1.46))
    sledge(1.42, -.32, 1)
    for out, aside, r, h, lean in ((.0, -.3, .1, .5, (6, -8)), (.05, .25, .12, .62, (-4, 10))):
        ice(mouth_at(out, aside, 1.5), r, h, lean)


def sledge(out, aside, load=2):
    at = lambda o, s, z: mouth_at(out+o, aside+s, z)
    for s in (-.15, .15):
        beam(at(-.26, s, .035), at(.3, s, .035), .045, b.wood)
        beam(at(.3, s, .035), at(.4, s, .16), .04, b.wood)
    for i in range(4):
        beam(at(-.2+.14*i, -.2, .09), at(-.2+.14*i, .2, .09), .05, b.light)
    turn = math.degrees(FACE)
    for i in range(load):
        box((.22, .3, .2), at(-.12+.24*i, 0, .22), ("#BFEAF8", "#9ADCF2")[i % 2], (0, 0, turn))


def ice_cave_3():
    mound(.68, 1.3, .85)
    turn = math.degrees(FACE)
    # The hall: ice from floor to roof, brighter towards the back and a floor of ice with a track for the sledge.
    back = [mouth_at(.42, u, v) for u, v in ((-.42, .02), (.42, .02), (.46, .6), (.24, 1.02), (0, 1.14), (-.24, 1.02), (-.46, .6))]
    c.mesh([tuple(p) for p in back], [tuple(range(7))], "#6FF0F2")
    for u, h, r in ((-.4, .74, .1), (.42, .66, .1), (-.22, .42, .075), (.2, .36, .07)):
        ice(mouth_at(.56+.1*abs(u), u), r, h, (0, 0))
    c.mesh([tuple(mouth_at(o, s, .04)) for o, s in ((.4, -.54), (1.14, -.58), (1.14, .58), (.4, .54))], [(0, 1, 2, 3)], "#A9DCEE")
    for s in (-.15, .15):
        c.mesh([tuple(mouth_at(o, s+w, .05)) for o, w in ((.5, -.035), (1.16, -.035), (1.16, .035), (.5, .035))], [(0, 1, 2, 3)], b.wood)
    # The gate: a strong frame with a shingled hood, doors thrown open, lamps on both sides.
    gate_frame(1.24, .66, 1.06, "#7B4A2A")
    for s in (-1, 1):
        a, e = mouth_at(1.06, s*.6), mouth_at(1.38, s*1.0)
        way = e-a
        o = box((way.length, .06, 1.02), (a+e)/2+Vector((0, 0, .56)), "#3E7FA6", (0, 0, math.degrees(math.atan2(way.y, way.x))))
        for z in (.26, .86):
            box((way.length*1.01, .08, .07), (a+e)/2+Vector((0, 0, z)), IRON, (0, 0, math.degrees(math.atan2(way.y, way.x))))
        lantern(*mouth_at(1.2, s*.72, 1.3), 1.3, .12)
    ridge = [mouth_at(o, s, z) for o, s, z in ((.8, -.92, 1.28), (1.36, -.92, 1.28), (1.36, .92, 1.28), (.8, .92, 1.28), (.8, 0, 1.72), (1.42, 0, 1.72))]
    c.mesh([tuple(p) for p in ridge], [(0, 1, 5, 4), (5, 2, 3, 4), (1, 2, 5)], "#4A6E8C")
    for s in (-1, 1):
        beam(mouth_at(1.39, s*.98, 1.26), mouth_at(1.44, 0, 1.75), .08, "#FFF6E2")
    ball(.075, mouth_at(1.44, 0, 1.8), GOLD)
    # Crystals stand on the hill like a crown.
    for out, aside, z, r, h, lean in ((-.1, 0, 1.55, .17, 1.05, (0, 0)), (.1, -.36, 1.45, .13, .74, (4, -16)), (.06, .38, 1.45, .13, .8, (-4, 16)), (-.3, -.3, 1.42, .1, .56, (-14, -10)), (-.28, .34, 1.42, .1, .5, (-12, 12)), (.62, -.86, .5, .09, .5, (6, -18)), (.6, .88, .5, .09, .46, (6, 18))):
        ice(mouth_at(out, aside, z), r, h, lean)
    # What it keeps cold: barrels, a crate of food, a sledge of ice.
    b.barrel(*mouth_at(1.12, 1.12)[:2], .14)
    b.barrel(*mouth_at(.84, 1.24)[:2], .12)
    q = mouth_at(1.1, -1.12)
    box((.34, .34, .24), q+Vector((0, 0, .12)), b.light, (0, 0, turn))
    for i, col in enumerate(("#D9534F", "#6FAE3E", "#E9B24A")):
        heap(q.x-.07+.14*(i % 2), q.y-.07+.14*(i//2), .24, .08, col)
    sledge(1.46, 0, 2)


# ---- From far away -------------------------------------------------------------------------------
# At most 60 triangles. The camera sees a box from above, from the front and from the right: only those faces are made.

def slab(x, y, z, w, d, h, top, front, right=None):
    """A box standing on height z: its three seen faces, each with its own colour."""
    x0, x1, y0, y1, z1 = x-w/2, x+w/2, y-d/2, y+d/2, z+h
    for q, col in ((((x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)), top), (((x0, y0, z), (x1, y0, z), (x1, y0, z1), (x0, y0, z1)), front),
                   (((x1, y0, z), (x1, y1, z), (x1, y1, z1), (x1, y0, z1)), right or front)):
        c.mesh(q, [(0, 1, 2, 3)], col)


def horn(x, y, z, r0, r1, h, color, n=5, lid=None, turn=0.):
    """A cone or a stump without its bottom."""
    ring = lambda r, zz: [(x+r*cos(turn+tau*i/n), y+r*sin(turn+tau*i/n), zz) for i in range(n)]
    if r1 <= 0:
        c.mesh(ring(r0, z)+[(x, y, z+h)], [(i, (i+1) % n, n) for i in range(n)], color)
        return
    c.mesh(ring(r0, z)+ring(r1, z+h), [(i, (i+1) % n, n+(i+1) % n, n+i) for i in range(n)], color)
    if lid:
        c.mesh(ring(r1, z+h), [tuple(range(n))], lid)


def leaf(x, y, z, r, h, palette, n=6):
    """A crown: a skirt and a dome, darker below."""
    horn(x, y, z, r*.8, r, h*.4, palette[0], n)
    horn(x, y, z+h*.4, r, r*.55, h*.45, palette[1], n, palette[2])


def way_out(out, aside):
    q = mouth_at(out, aside)
    return q.x, q.y


def hollow_tree_far(step):
    skin = GREY_BARK if step == 0 else LIVE_BARK
    horn(0, 0, 0, 1.0, .6, .5, skin[1] if step else "#6F7352", 6)
    horn(0, 0, .5, .6, .56, 1.9, skin[1], 6, skin[0])
    x, y = .5*cos(FACE), .5*sin(FACE)
    dark = LIT if step == 3 else "#21180F"
    c.mesh([(x-.24, y-.2, 0), (x+.2, y+.24, 0), (x+.16, y+.2, .8), (x-.02, y+.02, 1.1), (x-.2, y-.16, .8)], [(0, 1, 2, 3, 4)], dark, (.16, -.16, 0))
    if step == 0:
        horn(-.12, .22, 2.4, .3, 0, .6, skin[2], 4)
        horn(.55, -.6, 0, .4, 0, .7, "#5C7C38", 5)
    elif step == 1:
        for px, py, z in ((.75, .3, 2.6), (-.65, .65, 2.8), (-.5, -.65, 2.5)):
            horn(px, py, z, .3, 0, .5, OAK_2[1], 4)
    elif step == 2:
        horn(-.1, .1, 2.7, .75, .3, .8, OAK_2[1], 6, OAK_2[2])
        slab(.72, -.62, 1.25, 1.0, 1.0, .06, b.light, b.wood)
    else:
        leaf(-.05, .05, 2.45, 1.4, 1.65, OAK, 6)


def sunken_harbour_far(step):
    x, y = CORNER
    if step == 0:
        for px, py, w, h in ((-1.15, -.9, .5, .4), (-1.0, .65, .38, 1.4), (-.5, 1.1, .38, .9), (.7, 1.1, .5, .35)):
            slab(px, py, 0, w, w, h, QUAY[2], QUAY[1], QUAY[0])
        horn(.3, -.65, 0, .36, .52, .38, "#6B5642", 5, "#3B2E22")
        c.mesh([(-.1, -.5, .3), (-.02, -.44, .3), (-.44, -.3, 2.05)], [(0, 1, 2)], "#75604A")
        return
    low = .5 if step > 1 else .42
    slab(-1.17, -.3, 0, .58, 2.1, low, QUAY[2], QUAY[1], QUAY[0])
    slab(-.05, 1.14, 0, 2.3, .56, low, QUAY[2], QUAY[1], QUAY[0])
    if step == 1:
        for px, py in ((-.4, .38), (-1.2, .38), (-.4, 1.3)):
            slab(px, py, 0, .13, .13, 1.05, "#8A6A48", "#6B4E34")
        slab(.36, -.3, 0, .9, .8, .1, "#A87C4E", "#94693F")
        slab(.4, -.3, .1, .45, .4, .4, STONE[2], STONE[1])
    elif step == 2:
        slab(x, y, .5, .9, .84, .86, "#D3CBB8", "#ADA595", "#7E796E")
        for dx, dy in ((-.4, -.36), (.4, -.36), (.4, .36)):
            slab(x+dx, y+dy, 1.36, .09, .09, .95, b.light, b.light)
        c.mesh([(x-.45, y-.4, 2.3), (x+.45, y-.4, 2.3), (x+.4, y, 3), (x-.4, y, 3)], [(0, 1, 2, 3)], b.wood)
    else:
        slab(x, y, .5, .94, .84, .86, "#D3CBB8", "#ADA595", "#7E796E")
        slab(x, y, 1.36, .94, .86, .86, "#F4E8CD", "#F4E8CD", "#D9BD8C")
        c.mesh([(x-.6, y-.56, 2.2), (x+.6, y-.56, 2.2), (x+.6, y+.56, 2.2), (x-.42, y, 3.14), (x+.42, y, 3.14)], [(0, 1, 4, 3), (1, 2, 4)], "#2F9084")
        c.mesh([(.1, .74, 2.3), (.1, .92, 2.3), (.72, .8, 2.86)], [(0, 1, 2)], "#46AE9E")
        horn(-1.14, -1.1, .5, .4, .36, .36, "#ADA595", 5, "#D3CBB8")
        c.mesh([(.35, -.2, .3), (.75, -.62, .35), (.52, -.42, 1.25)], [(0, 1, 2)], "#E9704B")


def ice_cave_far(step):
    top = "#EDF4FA"
    horn(-.14, .14, 0, 1.42, 1.1, .62, COLD[1], 7, top, .3)
    horn(-.18, .18, .62, .95, .62, .56, COLD[1], 6, top, .5)
    horn(-.24, .24, 1.18, .55, 0, .8, top, 5)
    q = [mouth_at(1.24, -.5), mouth_at(1.24, .5), mouth_at(1.16, .42, .7), mouth_at(1.1, 0, 1.0), mouth_at(1.16, -.42, .7)]
    c.mesh([tuple(p) for p in q], [tuple(range(5))], ("#5C6672", ICE[0], ICE[0], "#6FF0F2")[step])
    if step == 2:
        x, y = way_out(1.2, 0)
        slab(x, y, 1.4, .9, .9, .06, b.light, b.wood)
    if step == 3:
        for out, aside, h in ((-.1, 0, 1.0), (.06, .4, .75), (.08, -.4, .7)):
            horn(*way_out(out, aside), 1.45, .17, 0, h, "#8FD6EE", 3)
        ridge = [mouth_at(o, s, z) for o, s, z in ((1.4, -.92, 1.0), (1.4, 0, 1.45), (1.4, .92, 1.0), (.9, .92, 1.0), (.9, 0, 1.45), (.9, -.92, 1.0))]
        c.mesh([tuple(p) for p in ridge], [(1, 0, 5, 4), (2, 1, 4, 3)], "#4A6E8C")


FAR = {"hollow_tree": hollow_tree_far, "sunken_harbour": sunken_harbour_far, "ice_cave": ice_cave_far}
STEPS = {
    "hollow_tree": (hollow_tree_0, hollow_tree_1, hollow_tree_2, hollow_tree_3),
    "sunken_harbour": (sunken_harbour_0, sunken_harbour_1, sunken_harbour_2, sunken_harbour_3),
    "ice_cave": (ice_cave_0, ice_cave_1, ice_cave_2, ice_cave_3),
}

if __name__ == "__main__":
    generate({f"{name}_{i}": (build, 3, 1500) for name, steps in STEPS.items() for i, build in enumerate(steps)})
    generate({f"{name}_{i}_far": (lambda build=build, i=i: build(i), 3, 60) for name, build in FAR.items() for i in range(4)})
