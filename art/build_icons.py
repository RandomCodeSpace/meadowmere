"""Menu and map-marker icons: small models in the village's own low-poly style.

    Blender -b --factory-startup --python art/build_icons.py [-- wheat coins ...]

Every icon is modelled facing the viewer (X right, Z up, -Y towards the eye),
turned a little so that its side shows, and lit by the village's sun. Output:
art/icons/<name>.png (192 px, transparent). `atlas` packs the sheet of icons, `emblems` (alone: `-- ages`) that of the ages.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Matrix

import common as c

OUT = os.path.join(c.ROOT, "art", "icons")
SIZE = 192
tau = math.tau

# A few clear, sunny colours beside the village palette.
GOLD, GOLD_D, GOLD_L = "#F6BE3B", "#D98F22", "#FFDD7A"
CREAM, CREAM_D = "#FFF3D6", "#E6CFA0"
BROWN, BROWN_D, BROWN_L = "#9A6236", "#6B4123", "#C98F54"
GREEN, GREEN_D, GREEN_L = "#6DB33F", "#3F8434", "#A5D65A"
RED, RED_D = "#DB5140", "#A93A30"
BLUE, BLUE_D, BLUE_L = "#4AA5DA", "#2C74AD", "#A6DDF5"
SLATE, SLATE_D, SLATE_L = "#97A1AB", "#66707B", "#C6CED4"
INK, WHITE = "#43301F", "#FFFDF6"
SKIN, BLUSH = "#F4C9A2", "#EE9A84"


# ---- Shapes ------------------------------------------------------------------

def apply(o):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.convert(target="MESH")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return o


def soft(o, width, segments=2):
    return apply(c.bevel(apply(o), width, segments)) if width else apply(o)


def box(w, d, h, at, col, rot=(0, 0, 0), b=.03):
    return soft(c.box((w, d, h), at, col, rot), b)


def ball(r, at, col, scale=(1, 1, 1), sub=2, smooth=False):
    o = apply(c.sphere(r, at, col, sub, scale))
    return c.shade_smooth(o) if smooth else o


def rod(a, b, r, col, r2=None, verts=8):
    """A round bar from a to b."""
    ax, ay, az = a
    dx, dy, dz = (b[i]-a[i] for i in range(3))
    length = math.sqrt(dx*dx+dy*dy+dz*dz)
    o = c.cone(r, r if r2 is None else r2, length, (0, 0, 0), col, verts)
    o.rotation_mode = "QUATERNION"
    from mathutils import Vector
    o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(Vector((dx, dy, dz)))
    o.location = (ax+dx/2, ay+dy/2, az+dz/2)
    return apply(o)


def disc(r, d, at, col, verts=24, b=.03):
    """A coin standing up, its face towards the viewer."""
    return soft(c.cylinder(r, d, at, col, verts, (90, 0, 0)), b)


def slab(points, d, col, y=0, b=.025):
    """A flat shape (x, z) cut from board `d` thick, its front at y - d/2."""
    n = len(points)
    if sum(points[i][0]*points[(i+1) % n][1]-points[(i+1) % n][0]*points[i][1] for i in range(n)) < 0:
        points = points[::-1]
    verts = [(x, y-d/2, z) for x, z in points]+[(x, y+d/2, z) for x, z in points]
    faces = [tuple(range(n)), tuple(range(2*n-1, n-1, -1))]
    faces += [(i, i+n, (i+1) % n+n, (i+1) % n) for i in range(n)]
    return soft(c.mesh(verts, faces, col), b)


def tube(points, r, col, cyclic=False, res=3):
    """A smooth round line through the points."""
    cu = bpy.data.curves.new("tube", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = r
    cu.bevel_resolution = res
    cu.resolution_u = 6
    cu.use_fill_caps = True
    sp = cu.splines.new("NURBS" if len(points) > 3 else "POLY")
    sp.points.add(len(points)-1)
    for p, q in zip(sp.points, points):
        p.co = (*q, 1)
    sp.use_cyclic_u = cyclic
    if sp.type == "NURBS":
        sp.order_u = 3
        sp.use_endpoint_u = not cyclic
    o = bpy.data.objects.new("tube", cu)
    bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(c.mat(col))
    return c.shade_smooth(apply(o))


def ring(r, t, at, col, squash=1):
    x, y, z = at
    return tube([(x+r*math.cos(i*tau/10), y, z+r*squash*math.sin(i*tau/10)) for i in range(10)], t, col, True)


def round_shape(r, n=24, at=(0, 0), sx=1, sz=1, a0=0, a1=tau):
    full = abs(a1-a0-tau) < 1e-6
    k = n if full else n+1
    return [(at[0]+sx*r*math.cos(a0+(a1-a0)*i/n), at[1]+sz*r*math.sin(a0+(a1-a0)*i/n)) for i in range(k)]


def star_shape(n, r1, r2, at=(0, 0), turn=90):
    return [(at[0]+(r1 if i % 2 == 0 else r2)*math.cos(math.radians(turn)+i*math.pi/n),
             at[1]+(r1 if i % 2 == 0 else r2)*math.sin(math.radians(turn)+i*math.pi/n)) for i in range(2*n)]


def leaf(at, length, width, angle, col, d=.05, y=0):
    """A pointed leaf from `at`, growing along `angle` (degrees, 90 is up)."""
    a = math.radians(angle)
    pts = []
    for t, w in ((0, .08), (.2, .7), (.45, 1), (.72, .72), (1, .02), (.72, -.72), (.45, -1), (.2, -.7)):
        u, v = t*length, w*width/2
        pts.append((at[0]+u*math.cos(a)-v*math.sin(a), at[1]+u*math.sin(a)+v*math.cos(a)))
    return slab(pts, d, col, y, .015)


def view(parts, yaw=24, pitch=16):
    """Turn a model that faces the viewer into the village camera's view."""
    m = (Matrix.Rotation(math.radians(45), 4, "Z") @ Matrix.Rotation(math.radians(-35.264), 4, "X")
         @ Matrix.Rotation(math.radians(pitch), 4, "X") @ Matrix.Rotation(math.radians(-yaw), 4, "Z"))
    for o in parts:
        o.matrix_world = m @ o.matrix_world
        apply(o)
    return parts


ICONS = {}


def icon(*names, yaw=24, pitch=16, pad=1.1):
    def add(fn):
        for n in names:
            ICONS[n] = (fn, yaw, pitch, pad)
        return fn
    return add


# ---- Crops and goods -----------------------------------------------------------

@icon("wheat", yaw=0, pitch=0)
def wheat():
    parts = []
    for lean, h, y in ((-20, .86, .06), (20, .86, .06), (0, 1.02, -.06)):
        a = math.radians(90+lean)
        at = lambda t: (t*h*math.cos(a), y, t*h*math.sin(a))
        parts.append(rod((0, y, 0), at(.7), .026, "#C9962E"))
        for i in range(4):
            x, _, z = at(.5+.125*i)
            for s in (-1, 1):
                o = c.sphere(.082, (x+s*.066*math.sin(a), y-.02, z+s*.066*-math.cos(a)+.02),
                             (GOLD, "#FFD25A")[i % 2], 1, (.62, .7, 1.12))
                o.rotation_euler = (0, math.radians(-lean+s*32), 0)
                parts.append(apply(o))
        x, _, z = at(1.02)
        parts.append(ball(.07, (x, y, z), "#FFE08A", (.6, .7, 1.3), 1))
    parts.append(box(.2, .2, .08, (0, 0, .24), RED, b=.03))
    return parts


@icon("corn", yaw=10, pitch=4)
def corn():
    parts = [ball(.24, (0, 0, .1), "#F0B92E", (.86, .86, 2.05), 2)]
    for row in range(7):
        z = -.27+row*.125
        r = .235*math.sqrt(max(.05, 1-((z-.1)/.5)**2))*.93
        for i in range(9):
            a = i*tau/9+row*.35
            parts.append(ball(.052, (r*math.cos(a), r*math.sin(a), z), ("#FFD84F", "#F7C536")[(i+row) % 2], (1, 1, .95), 1))
    for s, col, y in ((-1, GREEN, -.12), (1, GREEN_D, -.1), (-.35, GREEN_L, -.2)):
        parts.append(leaf((s*.05, -.52), .78, .3, 90-s*24, col, .06, y))
    parts.append(rod((0, 0, -.62), (0, 0, -.42), .055, GREEN_D))
    return parts


@icon("pumpkin", yaw=15, pitch=24)
def pumpkin():
    parts = []
    for i in range(9):
        a = i*tau/9
        parts.append(ball(.27, (.24*math.cos(a), .24*math.sin(a), 0), ("#F0852E", "#E26F22")[i % 2], (.8, .8, 1.12), 2, True))
    parts.append(rod((0, 0, .2), (.05, 0, .43), .06, GREEN_D, .045, 6))
    parts.append(leaf((.05, .3), .33, .22, 12, GREEN, .04, -.12))
    parts.append(tube([(-.02, -.08, .3), (-.16, -.2, .4), (-.26, -.24, .3), (-.2, -.26, .22)], .018, GREEN))
    return parts


@icon("potato", yaw=0, pitch=0)
def potato():
    parts = [ball(.36, (.1, .12, .02), "#D9A75F", (1, .8, .8), 2, True), ball(.33, (-.2, -.16, -.14), "#EBC07A", (1.12, .85, .82), 2, True)]
    for x, y, z in ((-.36, -.42, -.05), (-.12, -.45, -.2), (-.18, -.43, .02), (.24, -.16, .1)):
        parts.append(ball(.028, (x, y, z), "#A87436", (1.4, .5, .7), 1))
    parts.append(leaf((.28, .2), .28, .16, 58, GREEN, .04, 0))
    parts.append(leaf((.28, .2), .24, .15, 118, GREEN_L, .04, -.03))
    return parts


@icon("egg", yaw=0, pitch=0)
def egg():
    def one(x, y, z, r, col):
        o = ball(r, (0, 0, 0), col, (1, 1, 1), 3, True)
        for v in o.data.vertices:
            v.co.z *= 1.32 if v.co.z > 0 else 1.04
        o.location = (x, y, z)
        return apply(o)
    return [one(.17, .14, .04, .25, "#E9BC8C"), one(-.13, -.12, -.04, .29, "#FFF0DA")]


@icon("wool", yaw=0, pitch=0)
def wool():
    parts = [ball(.36, (0, 0, 0), "#F3EBDD", (1, 1, .95), 3, True)]
    for k, tilt in enumerate((-34, -12, 10, 32)):
        t = math.radians(tilt)
        pts = [(.372*math.cos(a)*math.cos(t)-.09*(k-1.5)*math.sin(t), -.08-.3*abs(math.sin(a))*.95, .372*math.cos(a)*math.sin(t)+.12*(k-1.5)*math.cos(t))
               for a in [i*math.pi/7 for i in range(8)]]
        parts.append(tube(pts, .024, ("#D9CBB4", "#E6DAC6")[k % 2]))
    parts.append(tube([(.2, -.22, -.28), (.38, -.2, -.36), (.52, -.1, -.33), (.6, -.05, -.4)], .03, "#E6DAC6"))
    parts.append(rod((-.5, .1, .5), (.24, -.05, -.1), .026, BROWN_L))
    parts.append(ball(.055, (-.5, .1, .5), RED, sub=1))
    return parts


@icon("milk", yaw=16, pitch=12)
def milk():
    return [soft(c.cylinder(.27, .5, (0, 0, -.16), WHITE, 16), .05), soft(c.cone(.27, .15, .16, (0, 0, .16), WHITE, 16), .01),
            soft(c.cylinder(.15, .16, (0, 0, .3), WHITE, 16), .02), soft(c.cylinder(.185, .11, (0, 0, .42), BLUE, 14), .03),
            soft(c.cylinder(.276, .2, (0, 0, -.17), BLUE_L, 16), .01), ball(.07, (-.06, -.255, -.17), BLUE_D, (1, .4, 1), 1)]


def fish_of(body, belly, fin, stripe=None):
    parts = [ball(.36, (-.08, 0, 0), body, (1.08, .5, .74), 2), ball(.33, (-.08, -.012, -.055), belly, (1.02, .52, .62), 2),
             slab([(.2, 0), (.55, .27), (.5, 0), (.55, -.27)], .07, fin), slab([(-.24, .2), (.0, .44), (.14, .2)], .06, fin),
             leaf((-.02, -.06), .24, .15, -28, fin, .04, -.2), ball(.062, (-.29, -.14, .07), WHITE, (1, .6, 1), 2, True), ball(.036, (-.3, -.175, .07), INK, sub=2)]
    if stripe:
        parts += [ball(.33, (.02, 0, .01), stripe, (.16, .56, .83), 2), ball(.3, (.14, 0, .0), stripe, (.12, .5, .7), 2)]
    return parts


@icon("fish", yaw=12, pitch=8)
def fish():
    return fish_of(BLUE, "#D8F1F7", BLUE_D)


@icon("reef-fish", yaw=12, pitch=8)
def reef_fish():
    return fish_of("#F08A34", "#FFC46B", "#D9622A", WHITE)


@icon("stone", yaw=20, pitch=20)
def stone():
    def rock(r, at, col, s, turn):
        o = c.sphere(r, (0, 0, 0), col, 1, s)
        o.rotation_euler.z = turn
        o = apply(o)
        o.location = at
        return soft(o, .025, 1)
    return [rock(.4, (-.04, .06, .04), SLATE_L, (1.05, .9, .82), .4), rock(.23, (.34, -.14, -.13), SLATE, (1, .9, .8), 1.2), rock(.17, (-.33, -.26, -.17), "#B2BBC2", (1.1, 1, .75), .8)]


@icon("flour", yaw=18, pitch=14)
def flour():
    parts = [ball(.36, (0, 0, -.1), "#F2DDB2", (.95, .76, 1.02), 2, True), box(.62, .5, .16, (0, 0, -.4), "#E5CB98", b=.07),
             soft(c.cone(.14, .24, .16, (0, 0, .34), "#F2DDB2", 10), .02), tube([(.15*math.cos(i*tau/8), .13*math.sin(i*tau/8), .25) for i in range(8)], .03, RED, True),
             ball(.18, (0, 0, .4), WHITE, (1, .9, .5), 2, True)]
    parts.append(rod((0, -.31, -.3), (0, -.31, .06), .02, GOLD_D))
    for i in range(3):
        for s in (-1, 1):
            o = c.sphere(.055, (s*.052, -.315, -.13+i*.095), GOLD, 1, (.6, .5, 1.1))
            o.rotation_euler.y = math.radians(s*30)
            parts.append(apply(o))
    return parts


def log(a, b, r):
    parts = [rod(a, b, r, BROWN, verts=10)]
    d = [(b[i]-a[i]) for i in range(3)]
    n = math.sqrt(sum(x*x for x in d))
    u = [x/n for x in d]
    for k, (rr, col) in enumerate(((.8, "#EBC183"), (.5, "#C98F54"), (.26, "#EBC183"))):
        p = [a[i]-u[i]*(.012+k*.008) for i in range(3)]
        q = [a[i]+u[i]*.03 for i in range(3)]
        parts.append(rod(p, q, r*rr, col, verts=10))
    return parts


@icon("wood", yaw=0, pitch=8)
def wood():
    a, b = (-.26, -.4, 0), (.3, .36, 0)
    off = lambda p, x, z: (p[0]+x, p[1], p[2]+z)
    return log(off(a, -.2, -.14), off(b, -.2, -.14), .18)+log(off(a, .17, -.14), off(b, .17, -.14), .18)+log(off(a, -.015, .17), off(b, -.015, .17), .18)


@icon("planks", yaw=36, pitch=22)
def planks():
    parts = []
    for i, (x, z, turn, col) in enumerate(((-.17, -.16, 0, "#D9A25F"), (.17, -.16, 0, "#E8B674"), (0, -.02, 4, "#EFC386"), (.02, .12, -9, "#E0AA66"))):
        parts.append(box(.3, 1.0, .11, (x, 0, z), col, (0, 0, turn), .02))
        for y in (-.4, .4):
            parts.append(ball(.022, (x-math.sin(math.radians(turn))*y, y, z+.058), BROWN_D, (1, 1, .4), 1))
    return parts


def girder(x, z, col, light, y0=-.5, y1=.5):
    """An I-beam lying towards the viewer."""
    d, y = y1-y0, (y0+y1)/2
    return [box(.4, d, .08, (x, y, z+.13), light, b=.015), box(.4, d, .08, (x, y, z-.13), col, b=.015), box(.1, d, .2, (x, y, z), col, b=.01)]


@icon("steel", yaw=34, pitch=20)
def steel():
    return girder(-.23, -.2, "#7C8B9B", "#A9B7C4")+girder(.23, -.2, "#7C8B9B", "#A9B7C4")+girder(0, .15, "#8A99A8", "#C3CFD9")


@icon("brick", yaw=32, pitch=24)
def brick():
    parts = []
    for i, (x, y, z, turn, col) in enumerate(((-.27, 0, -.26, 0, "#C4543C"), (.27, 0, -.26, 0, "#B84733"), (0, .02, -.02, 0, "#D8654A"), (.05, -.02, .22, 14, "#C9563C"))):
        parts.append(box(.5, .34, .22, (x, y, z), col, (0, 0, turn), .035))
        parts += [disc(.04, .02, (x+d*math.cos(math.radians(turn)), y-.172+d*math.sin(math.radians(turn)), z), "#8E3526", 10, .004) for d in (-.13, 0, .13)]
    return parts


@icon("composite", yaw=30, pitch=22)
def composite():
    """Light beams of woven fibre with a honeycomb inside."""
    parts = []
    for x, z, col, edge in ((-.24, -.17, "#3E8C86", "#7FD3C6"), (.24, -.17, "#377F7A", "#7FD3C6"), (0, .17, "#4BA39A", "#A6E6DA")):
        parts += [box(.42, .96, .28, (x, .02, z), col, b=.04), box(.34, .03, .2, (x, -.475, z), "#EAF7F1", b=.01)]
        parts += [disc(.045, .02, (x+dx, -.495, z+dz), edge if (i % 2) else col, 6, .003) for i, (dx, dz) in enumerate(((-.11, .045), (0, .045), (.11, .045), (-.055, -.045), (.055, -.045)))]
        parts += [box(.43, .05, .29, (x, y, z), edge, b=.012) for y in (-.2, .1)]
    return parts


@icon("glass", yaw=24, pitch=10)
def glass():
    parts = []
    for x, y, z, col in ((.13, .2, .06, "#8FD3EA"), (0, .02, 0, "#A9E1F2"), (-.13, -.16, -.06, "#C6EFFA")):
        parts += [box(.66, .05, .74, (x, y, z), col, b=.02), slab([(x-.27, z-.02), (x-.02, z+.29), (x+.09, z+.29), (x-.27, z-.16)], .012, WHITE, y-.03, .002)]
    return parts+[box(.98, .56, .08, (0, .02, -.46), BROWN_L, b=.025)]


@icon("carrot", yaw=0, pitch=0)
def carrot():
    parts = [apply(c.cone(.03, .2, .82, (0, 0, -.12), "#F08A2E", 10)), ball(.2, (0, 0, .29), "#F08A2E", (1, 1, .5), 2)]
    for z, w in ((.12, .15), (-.06, .11), (-.24, .08)):
        parts.append(box(w, .03, .025, (.03, -.02-w*.9, z), "#C9641C", b=.008))
    parts += [leaf((0, .34), .42, .2, 90+a, col, .05, y) for a, col, y in ((-32, GREEN_D, .05), (32, GREEN, .05), (0, GREEN_L, -.03))]
    for o in parts:
        o.matrix_world = Matrix.Rotation(math.radians(24), 4, "Y") @ o.matrix_world
        apply(o)
    return parts


@icon("strawberry", yaw=0, pitch=0)
def strawberry():
    o = ball(.34, (0, 0, 0), "#E2453F", (1, .9, 1.15), 3, True)
    for v in o.data.vertices:
        if v.co.z < 0:
            k = 1+v.co.z*.75
            v.co.x *= k
            v.co.y *= k
    seeds = [ball(.026, (x, -.3*math.sqrt(max(.1, 1-(x/.36)**2-(z/.5)**2)), z), "#FFDD7A", (.7, .5, 1.2), 1)
             for x, z in ((-.16, .1), (.02, .12), (.2, .1), (-.09, -.05), (.1, -.05), (0, -.2))]
    return [o]+seeds+[leaf((0, .33), .3, .15, a, (GREEN, GREEN_L)[i % 2], .05, -.14+.02*i) for i, a in enumerate((205, 335, 240, 300, 270))]+[rod((0, 0, .34), (.03, 0, .5), .03, GREEN_D)]


@icon("cabbage", yaw=0, pitch=10)
def cabbage():
    parts = [ball(.31, (0, 0, .02), "#CDE88D", sub=2)]
    for i in range(6):
        a = i*tau/6+.3
        o = c.sphere(.27, (.21*math.cos(a), .21*math.sin(a), -.08), (GREEN_L, "#8CCB52")[i % 2], 1, (1, .45, 1.05))
        o.rotation_euler.z = a+math.pi/2
        parts.append(apply(o))
    return parts+[tube([(-.02, -.3, -.2), (0, -.32, .05), (.02, -.27, .2)], .02, "#EFF7CF")]


@icon("sunflower", "summer", yaw=0, pitch=0)
def sunflower():
    parts = [leaf((.13*math.cos(a), .13*math.sin(a)+.06), .36, .19, math.degrees(a), (GOLD, "#FFD25A")[i % 2], .05, .02*(i % 2)) for i, a in enumerate(i*tau/12 for i in range(12))]
    parts += [ball(.2, (0, -.04, .06), "#7A4A24", (1, .5, 1), 2), rod((0, .03, -.1), (0, .03, -.62), .035, GREEN_D), leaf((0, -.42), .3, .18, 28, GREEN, .04, 0), leaf((0, -.5), .28, .17, 152, GREEN_L, .04, 0)]
    return parts


@icon("berries", yaw=0, pitch=0)
def berries():
    return [ball(.2, (x, y, z), col, sub=2, smooth=True) for x, y, z, col in ((-.2, 0, -.08, "#5B63C4"), (.2, .02, -.06, "#4A50A8"), (0, -.14, -.24, "#7079DB"), (0, .1, .1, "#434896"))]\
        + [slab(star_shape(5, .07, .035, (x, z)), .03, "#343875", y) for x, y, z in ((-.2, -.2, -.04), (0, -.34, -.2), (.2, -.18, -.02))]\
        + [leaf((0, .2), .32, .19, 35, GREEN, .05, 0), leaf((0, .2), .32, .19, 145, GREEN_L, .05, 0)]


@icon("mushrooms", yaw=0, pitch=8)
def mushrooms():
    def one(x, y, z, s, col):
        o = ball(.34*s, (0, 0, 0), col, (1, 1, .82), 3, True)
        for v in o.data.vertices:
            v.co.z = max(v.co.z, -.03)
        o.location = (x, y, z+.1*s)
        spots = [ball(.06*s, (x+a*s, y-b*s, z+d*s), WHITE, (1, .6, .9), 1) for a, b, d in ((-.12, .27, .22), (.13, .25, .24), (.01, .2, .34), (.23, .16, .15))]
        return [apply(o), rod((x, y, z-.34*s), (x, y, z+.1*s), .13*s, "#F6E6C8", .105*s, 10)]+spots
    return one(-.09, 0, 0, 1, "#DB4F3D")+one(.29, -.12, -.15, .56, "#E8743F")


@icon("honey", yaw=10, pitch=14)
def honey():
    return [soft(c.cylinder(.3, .46, (0, 0, -.1), "#F2A62B", 16), .07), soft(c.cylinder(.27, .1, (0, 0, .18), "#FFDB8A", 16), .02), soft(c.cylinder(.31, .1, (0, 0, .27), CREAM, 14), .03),
            box(.34, .04, .22, (0, -.295, -.12), CREAM, b=.02), slab(star_shape(3, .075, .065, (0, -.12), 90), .03, GOLD_D, -.33)]


@icon("gems", yaw=14, pitch=10)
def gems():
    n = 8
    v = [(.38*math.cos(i*tau/n), .38*math.sin(i*tau/n), .1) for i in range(n)]+[(.22*math.cos((i+.5)*tau/n), .22*math.sin((i+.5)*tau/n), .28) for i in range(n)]+[(0, 0, -.4), (0, 0, .28)]
    parts = [c.mesh(v, [((i+1) % n, i, 2*n)], ("#4AB9E0", "#83DBF2", "#2C8FC2")[i % 3]) for i in range(n)]
    parts += [c.mesh(v, [(i, (i+1) % n, n+i)], "#B9F0FB") for i in range(n)]+[c.mesh(v, [((i+1) % n, n+(i+1) % n, n+i)], "#6FD0EC") for i in range(n)]
    return parts+[c.mesh(v, [tuple(range(n, 2*n))], "#E0FBFF")]


@icon("duck-eggs", yaw=0, pitch=16)
def duck_eggs():
    parts = [ball(.17, (x, y, .08), col, (1, 1, 1.3), 3, True) for x, y, col in ((-.17, .02, "#CFE6DA"), (.17, .02, "#DDEFE6"), (0, -.14, "#EAF7F0"))]
    for k in range(4):
        parts.append(tube([((.38-.03*k)*math.cos(i*tau/9+k), .3*math.sin(i*tau/9+k), -.2+.05*k) for i in range(9)], .055, (BROWN_L, "#B57C42")[k % 2], True))
    return parts


@icon("basket", yaw=14, pitch=20)
def basket():
    parts = [soft(c.cone(.28, .38, .36, (0, 0, -.16), "#C98F4C", 14), .02)]
    for z, r in ((-.24, .325), (-.12, .357), (.02, .39)):
        parts.append(tube([(r*math.cos(i*tau/12), r*math.sin(i*tau/12), z) for i in range(12)], .032, ("#E8B674" if z > 0 else "#A86F34"), True))
    parts.append(tube([(.37*math.cos(a), 0, .02+.46*math.sin(a)) for a in [i*math.pi/7 for i in range(8)]], .04, "#B57C42"))
    return parts


# ---- Money, stores and people ----------------------------------------------------

@icon("star", yaw=16, pitch=4)
def star():
    return [slab(star_shape(5, .5, .24), .2, GOLD, 0, .05), slab(star_shape(5, .3, .145), .06, GOLD_L, -.1, .02)]


@icon("coins", yaw=22, pitch=6)
def coins():
    return [disc(.44, .15, (0, 0, 0), GOLD_D, 24, .035), disc(.38, .06, (0, -.075, 0), GOLD, 24, .015), slab(round_shape(.3, 24), .03, "#FFCF55", -.115, .01),
            slab([(-.028, -.21), (.028, -.21), (.028, .04), (-.028, .04)], .04, GOLD_D, -.135, .005),
            leaf((0, -.04), .27, .19, 42, GOLD_D, .04, -.135), leaf((0, -.04), .27, .19, 138, GOLD_D, .04, -.135)]


@icon("food", yaw=18, pitch=22)
def food():
    o = ball(.34, (0, 0, 0), "#DE9A4C", (1.5, .92, .78), 3, True)
    for v in o.data.vertices:
        v.co.z = max(v.co.z, -.13)
    parts = [apply(o)]
    for x in (-.27, 0, .27):
        parts.append(tube([(x-.09, -.2, .1), (x-.02, -.08, .235), (x+.05, .08, .25), (x+.1, .18, .17)], .042, "#FBDFA6"))
    return parts


@icon("crate", yaw=36, pitch=26)
def crate():
    parts = [box(.62, .62, .56, (0, 0, 0), "#B9793F", b=.015)]
    for z in (-.25, .25):
        for k in range(4):
            a = k*math.pi/2
            parts.append(box(.7, .08, .11, (.32*math.sin(a), -.32*math.cos(a), z), "#E0AA66", (0, 0, 90*k), .015))
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(box(.11, .11, .6, (sx*.32, sy*.32, 0), "#CF9550", b=.015))
    for k, turn in ((0, 40), (1, 40)):
        a = k*math.pi/2
        parts.append(box(.68, .05, .09, (.33*math.sin(a), -.33*math.cos(a), 0), "#D9A25F", (0, turn, 90*k), .01))
    return parts


def villager(hat, hair, skin=SKIN, x=0, y=0, z=0, s=1, mood=None, shirt=None):
    """A head and shoulders, chunky enough to read at 20 px."""
    P = lambda a, b, d: (x+a*s, y+b*s, z+d*s)
    parts = [ball(.29*s, P(0, 0, 0), skin, (1, .92, 1), 3, True), ball(.31*s, P(0, .07, .05), hair, (1.03, .9, 1), 2)]
    if hat:
        parts += [apply(c.cylinder(.46*s, .055*s, P(0, 0, .16), hat, 14, (-12, 0, 0))), soft(c.cone(.27*s, .2*s, .22*s, P(0, .02, .28), hat, 12, (-12, 0, 0)), .03*s),
                  apply(c.cylinder(.275*s, .06*s, P(0, .008, .205), RED, 14, (-12, 0, 0)))]
    if shirt:
        parts.append(soft(c.cone(.34*s, .15*s, .26*s, P(0, .04, -.36), shirt, 12), .04*s))
    for a in (-1, 1):
        parts.append(ball(.038*s, P(a*.105, -.265, .0), INK, (.9, .5, 1.25), 2, True))
        parts.append(ball(.055*s, P(a*.185, -.21, -.085), BLUSH, (1, .4, .7), 2, True))
    parts.append(tube([P(-.07, -.268, -.105), P(-.03, -.278, -.135), P(.03, -.278, -.135), P(.07, -.268, -.105)], .017*s, "#8A3B2A"))
    return parts


@icon("villagers", yaw=0, pitch=0)
def villagers():
    return villager(None, "#7A4524", x=-.27, y=.1, z=.06, s=.92, shirt=RED)+villager("#F3CC63", "#5A3620", "#EDB98C", x=.24, y=-.12, z=-.04, s=.95, shirt=BLUE)


def mood(back, mouth, eyes="round", brows=0, cheeks=True):
    """A villager's face in front of a coloured shield: green is good, red is bad."""
    parts = [disc(.52, .1, (0, .3, 0), back, 28, .04), ball(.36, (0, 0, -.03), SKIN, (1, .8, 1), 3, True), ball(.385, (0, .07, .05), "#7A4524", (1.02, .8, 1), 2)]
    parts += [ball(.15, (x, -.13, z), "#8A5230", s, 2) for x, z, s in ((-.17, .27, (1.3, .8, .75)), (.12, .29, (1.5, .8, .7)))]
    for s in (-1, 1):
        if eyes == "smile":
            parts.append(tube([(s*.14-.06, -.3, .0), (s*.14-.02, -.315, .055), (s*.14+.02, -.315, .055), (s*.14+.06, -.3, .0)], .024, INK))
        else:
            parts.append(ball(.05, (s*.135, -.285, .015), INK, (.9, .5, 1.2), 2, True))
        if brows:
            parts.append(rod((s*.08, -.3, .1-brows*.05), (s*.21, -.27, .1+brows*.05), .022, "#5A3620"))
        if cheeks:
            parts.append(ball(.065, (s*.235, -.215, -.1), BLUSH, (1, .4, .75), 2, True))
    if mouth == "open":
        parts.append(slab([(-.13, -.11), (.13, -.11), (.1, -.2), (.04, -.245), (-.04, -.245), (-.1, -.2)], .05, "#8A3B2A", -.28, .012))
        parts.append(slab([(-.1, -.112), (.1, -.112), (.09, -.142), (-.09, -.142)], .05, WHITE, -.295, .005))
    else:
        k = {"smile": -.05, "flat": 0, "frown": .055}[mouth]
        parts.append(tube([(-.11, -.275, -.16-k*.6), (-.04, -.292, -.16+k*.6), (.04, -.292, -.16+k*.6), (.11, -.275, -.16-k*.6)], .025, "#8A3B2A"))
    return parts


for _name, _args in {"happy": (GREEN, "open", "smile"), "content": ("#A5C94A", "smile"), "neutral": (GOLD, "flat", "round", 0, False),
                     "sad": ("#F0883A", "frown", "round", -1, False), "angry": (RED, "frown", "round", 1, True)}.items():
    icon(_name, yaw=0, pitch=0)(lambda a=_args: mood(*a))


# ---- Seasons, sky and water --------------------------------------------------------

def blossom(petal, heart, n=5, r=.24, at=(0, 0), y=0, s=1):
    x, z = at
    return [ball(.2*s, (x+r*s*math.cos(a), y, z+r*s*math.sin(a)), petal, (1, .42, 1), 2) for a in [math.radians(90)+i*tau/n for i in range(n)]]\
        + [ball(.13*s, (x, y-.07*s, z), heart, (1, .6, 1), 2)]


@icon("spring", yaw=0, pitch=0)
def spring():
    return blossom("#F6A2C0", GOLD)+[leaf((.2, -.25), .36, .2, -30, GREEN, .05, .1), leaf((-.2, -.25), .36, .2, 210, GREEN_L, .05, .1)]


def sun(at=(0, 0), s=1, y=0):
    x, z = at
    return [slab(star_shape(9, .52*s, .3*s, at), .08*s, "#F79B2C", y+.05, .015), ball(.31*s, (x, y, z), "#FFC93C", (1, .5, 1), 3, True), ball(.2*s, (x-.05*s, y-.08*s, z+.06*s), "#FFE28A", (1, .5, 1), 3, True)]


@icon("sunshine", yaw=0, pitch=0)
def sunshine():
    return sun()


@icon("autumn", yaw=12, pitch=6)
def autumn():
    pts = [(0, .5), (.1, .3), (.24, .36), (.22, .18), (.48, .16), (.34, .0), (.42, -.12), (.18, -.14), (.05, -.26), (0, -.24)]
    return [slab(pts+[(-x, z) for x, z in pts[::-1] if x], .08, "#E57A2C", 0, .02), rod((0, -.05, .34), (0, -.05, -.24), .02, "#B4511C"), rod((0, 0, -.22), (.06, 0, -.52), .03, BROWN),
            rod((0, -.05, -.05), (.28, -.05, .1), .015, "#B4511C"), rod((0, -.05, -.05), (-.28, -.05, .1), .015, "#B4511C")]


@icon("winter", yaw=10, pitch=4)
def winter():
    parts = [ball(.1, (0, -.03, 0), WHITE, (1, .7, 1), 1)]
    for i in range(6):
        a = i*tau/6+tau/12
        p = lambda r, d=0: (r*math.cos(a+d), 0, r*math.sin(a+d))
        parts.append(rod(p(.05), p(.5), .045, "#8FD0EE"))
        for d in (-.42, .42):
            parts.append(rod(p(.27), p(.43, d), .034, "#BDE8F8"))
    return parts


@icon("night", yaw=0, pitch=0)
def night():
    o = round_shape(.45, 22, (0, 0), a0=math.radians(50), a1=math.radians(310))
    i = round_shape(.36, 18, (.17, 0), a0=math.radians(300), a1=math.radians(60))
    return [slab(o+i, .16, "#F8D98A", 0, .03), slab(star_shape(4, .15, .06, (.3, .16)), .07, "#FFF1C4", -.05, .015), slab(star_shape(4, .1, .04, (.42, -.14)), .06, "#FFF1C4", -.05, .01)]


def puff(at=(0, 0), s=1, col=WHITE, low="#D5E4EE", y=0):
    x, z = at
    return [ball(r*s, (x+a*s, y+b*s, z+h*s), col, (1, .75, 1), 2) for a, b, h, r in ((-.27, 0, -.02, .2), (.0, .02, .12, .28), (.28, 0, .0, .21), (.12, -.1, -.03, .2), (-.12, -.1, -.03, .19))]\
        + [box(.78*s, .3*s, .15*s, (x, y, z-.14*s), low, b=.07*s)]


@icon("cloud", yaw=0, pitch=0)
def cloud():
    return puff()


@icon("cloudy", yaw=0, pitch=0)
def cloudy():
    return sun((.2, .2), .78, .3)+puff((-.06, -.1), .92, y=-.1)


def drops(xs, z=-.42, col=BLUE):
    return [ball(.075, (x, -.1, z+(.07 if i % 2 else 0)), col, (.8, .8, 1.5), 2, True) for i, x in enumerate(xs)]


@icon("drizzle", yaw=0, pitch=0)
def drizzle():
    return sun((.2, .28), .7, .3)+puff((-.04, .04), .86, y=-.1)+drops((-.2, .12), -.32)


@icon("rain", yaw=0, pitch=0)
def rain():
    return puff((0, .1), 1, "#C3D3DF", "#9DB3C4")+drops((-.28, 0, .28), -.28)


@icon("storm", yaw=0, pitch=0)
def storm():
    return puff((0, .12), 1, "#93A3B4", "#6E7F92")+[slab([(.06, .0), (-.14, -.26), (-.02, -.26), (-.1, -.52), (.18, -.18), (.05, -.18), (.16, .0)], .08, GOLD, -.26, .012)]


@icon("snow", yaw=0, pitch=0)
def snow():
    return puff((0, .12), 1, WHITE, "#C9DDEA")+[ball(.08, (x, -.1, z), "#A6DDF5", sub=1) for x, z in ((-.28, -.26), (0, -.34), (.28, -.26))]


@icon("mist", yaw=0, pitch=0)
def mist():
    return puff((0, .16), .9, "#EEF3F5", "#D3DEE4")+[box(w, .1, .085, (x, -.1, z), col, b=.04) for w, x, z, col in ((.7, .08, -.14, "#BFCDD6"), (.8, -.05, -.29, "#D3DEE4"), (.5, .1, -.44, "#BFCDD6"))]


@icon("windy", yaw=0, pitch=0)
def windy():
    """Three curls of wind and a leaf."""
    def curl(z, x0, x1, r, col, y=0):
        line = [(x0, y, z), ((x0+x1)/2, y, z+.03), (x1, y, z)]
        hook = [(x1+r*math.sin(a), y, z+r-r*math.cos(a)) for a in [i*tau*.72/7 for i in range(1, 8)]]
        return tube(line+hook, .052, col)
    return [curl(.08, -.56, .2, .17, "#A6DDF5"), curl(-.14, -.42, .34, .13, "#7CC4E4"), curl(-.38, -.56, .02, .11, "#A6DDF5", .05), leaf((.02, -.42), .34, .2, 24, "#E8953A", .05, -.06)]


@icon("lightning", yaw=16, pitch=4)
def lightning():
    return [slab([(.1, .54), (-.3, -.06), (-.04, -.06), (-.14, -.54), (.3, .1), (.04, .1), (.26, .54)], .15, GOLD, 0, .025)]


@icon("water", yaw=0, pitch=0)
def water():
    o = ball(.33, (0, 0, -.1), BLUE, (1, .8, 1), 3, True)
    for v in o.data.vertices:
        t = v.co.z+.1
        if t > 0:
            k = max(.02, 1-(t/.33)**1.25)
            v.co.x *= .35*k+.65*math.sqrt(k)
            v.co.y *= .35*k+.65*math.sqrt(k)
            v.co.z += t*.95
    return [o, ball(.08, (-.13, -.24, -.12), "#DDF5FF", (.7, .4, 1.5), 2, True)]


@icon("waves", yaw=0, pitch=0)
def waves():
    parts = []
    for k, (z, col, y) in enumerate(((.14, BLUE_L, .1), (-.06, BLUE, 0), (-.26, BLUE_D, -.1))):
        top = [(-.5+i*.1, z+.075*math.cos(i*tau/5+k*1.6)) for i in range(11)]
        parts.append(slab(top+[(.5, z-.24), (-.5, z-.24)], .1, col, y, .012))
    return parts


# ---- Signs and tools ----------------------------------------------------------------

@icon("automation", yaw=18, pitch=8)
def automation():
    parts = [disc(.35, .17, (0, 0, 0), "#C08A4E", 20, .02), disc(.23, .06, (0, -.09, 0), "#E0AA66", 20, .015), disc(.1, .08, (0, -.12, 0), INK, 14, .01)]
    for i in range(8):
        a = i*tau/8
        parts.append(box(.17, .17, .17, (.4*math.cos(a), 0, .4*math.sin(a)), "#A8743B", (0, -math.degrees(a), 0), .025))
    return parts


@icon("check", yaw=14, pitch=4)
def check():
    return [slab([(-.5, 0), (-.34, .16), (-.12, -.06), (.36, .42), (.52, .26), (-.12, -.38)], .18, GREEN, 0, .04)]


@icon("locked", yaw=16, pitch=8)
def locked():
    return [tube([(-.2, 0, -.05), (-.2, 0, .22), (-.16, 0, .4), (0, 0, .48), (.16, 0, .4), (.2, 0, .22), (.2, 0, -.05)], .065, SLATE), box(.64, .3, .5, (0, 0, -.2), GOLD, b=.07),
            disc(.085, .06, (0, -.15, -.15), INK, 14, .01), box(.07, .06, .16, (0, -.15, -.26), INK, b=.01)]


def arrow(col, light, up=True):
    k = 1 if up else -1
    pts = [(0, .5*k), (.42, .04*k), (.18, .04*k), (.18, -.46*k), (-.18, -.46*k), (-.18, .04*k), (-.42, .04*k)]
    return [slab(pts, .2, col, 0, .04), slab([(x*.55, z*.55+.06*k) for x, z in pts], .05, light, -.1, .01)]


@icon("upgrade", yaw=16, pitch=4)
def upgrade():
    return arrow(GREEN, GREEN_L)


@icon("decline", yaw=16, pitch=4)
def decline():
    return arrow("#E27A35", "#F9B77C", False)


@icon("time", yaw=8, pitch=6)
def time():
    parts = [box(.62, .3, .1, (0, 0, s*.46), BROWN, b=.03) for s in (-1, 1)]
    for s in (-1, 1):
        parts.append(rod((0, 0, 0), (0, 0, s*.41), .05, "#DDF1F5", .25, 14))
        parts += [rod((x*.27, -.08, 0), (x*.27, -.08, s*.42), .03, BROWN_L) for x in (-1, 1)]
    return parts+[rod((0, -.03, -.4), (0, -.03, -.14), .235, GOLD, .13, 14), rod((0, -.03, .1), (0, -.03, .24), .085, GOLD, .155, 14)]


@icon("speed", yaw=14, pitch=4)
def speed():
    return [slab([(x-.22, .34), (x+.24, 0), (x-.22, -.34)], .16, col, y, .04) for x, col, y in ((-.18, "#F9B77C", .04), (.24, "#E27A35", -.04))]


@icon("orders", yaw=14, pitch=8)
def orders():
    return [box(.7, .1, .9, (0, 0, -.03), BROWN, b=.05), box(.56, .05, .7, (0, -.06, -.06), CREAM, b=.02), box(.3, .12, .13, (0, -.07, .4), GOLD, b=.03)]\
        + [box(w, .03, .055, (x, -.095, z), col, b=.01) for w, x, z, col in ((.24, .08, .14, BROWN_L), (.24, .08, -.06, BROWN_L), (.24, .08, -.26, BROWN_L))]\
        + [ball(.05, (-.17, -.1, z), col, (1, .5, 1), 1) for z, col in ((.14, RED), (-.06, GREEN), (-.26, BLUE))]


@icon("goal", yaw=18, pitch=6)
def goal():
    """A pennant on a hill: somewhere to go."""
    return [ball(.44, (0, 0, -.52), GREEN, (1.05, .7, .5), 2), rod((-.12, 0, -.35), (-.12, 0, .5), .038, BROWN_L), ball(.06, (-.12, 0, .52), GOLD, sub=1),
            slab([(-.1, .45), (.44, .26), (-.1, .06)], .06, RED, -.01, .015)]


@icon("merchant", yaw=16, pitch=16)
def merchant():
    """The travelling merchant's pack."""
    return [box(.66, .38, .5, (0, 0, -.12), "#C2703A", b=.09), box(.7, .42, .2, (0, 0, .14), "#9A4F27", b=.08), rod((-.36, 0, .34), (.36, 0, .34), .12, BLUE, verts=10), ball(.115, (-.36, 0, .34), BLUE_L, (.35, 1, 1), 2), ball(.115, (.36, 0, .34), BLUE_L, (.35, 1, 1), 2)]\
        + [box(.09, .06, .42, (x, -.21, -.02), GOLD, b=.015) for x in (-.18, .18)]


def wheel(x, y, z, r, col=BROWN_D):
    return [disc(r, .07, (x, y, z), col, 14, .015), disc(r*.68, .08, (x, y, z), "#E0AA66", 12, .01), disc(r*.24, .11, (x, y, z), col, 8, .01)]


@icon("market-cart", yaw=22, pitch=14)
def market_cart():
    return [box(.78, .42, .24, (0, 0, -.1), "#C08A4E", b=.03), rod((.36, 0, -.1), (.62, 0, .02), .03, BROWN_D)]+wheel(-.2, -.24, -.28, .17)+wheel(.24, -.24, -.28, .17)\
        + [ball(.13, (x, y, z), col, sub=2) for x, y, z, col in ((-.24, -.08, .08, RED), (.0, -.1, .1, GOLD), (.24, -.08, .08, GREEN), (-.12, .08, .16, GREEN_L), (.13, .08, .16, "#F08A2E"))]


@icon("caravan", yaw=26, pitch=14)
def caravan():
    parts = [box(.84, .46, .2, (0, 0, -.14), "#B9743A", b=.03)]+wheel(-.25, -.27, -.27, .18)+wheel(.26, -.27, -.27, .18)
    for i in range(5):
        x = -.32+i*.16
        pts = round_shape(.27, 10, (0, 0), 1, 1.25, 0, math.pi)
        o = slab(pts, .165, (CREAM, "#E8724C")[i % 2], 0, .008)
        o.matrix_world = Matrix.Translation((x, 0, -.05)) @ Matrix.Rotation(math.pi/2, 4, "Z")
        parts.append(apply(o))
    return parts


@icon("hammer", yaw=0, pitch=0)
def hammer():
    parts = [rod((0, 0, -.48), (0, 0, .2), .092, BROWN_L, .075, 10), box(.7, .34, .37, (0, 0, .26), RED, b=.06),
             box(.13, .39, .42, (-.31, 0, .26), GOLD, b=.03), box(.13, .39, .42, (.31, 0, .26), GOLD, b=.03)]
    return tilt(parts, 32)


def tilt(parts, deg):
    for o in parts:
        o.matrix_world = Matrix.Rotation(math.radians(deg), 4, "Y") @ o.matrix_world
        apply(o)
    return parts


@icon("pickaxe", yaw=0, pitch=0)
def pickaxe():
    head = [(-.48, .1), (-.26, .3), (0, .37), (.26, .3), (.48, .1), (.24, .19), (0, .22), (-.24, .19)]
    return tilt([rod((0, 0, -.56), (0, 0, .36), .055, BROWN_L, .06, 10), slab(head, .14, SLATE, -.01, .02), box(.15, .2, .2, (0, 0, .29), SLATE_D, b=.025)], 30)


@icon("axe", yaw=0, pitch=0)
def axe():
    return tilt([rod((0, 0, -.56), (0, 0, .42), .055, BROWN_L, .06, 10), slab([(.0, .4), (.18, .4), (.42, .48), (.46, .24), (.4, .0), (.18, .12), (.0, .12)], .12, SLATE, -.01, .02),
                 slab([(.33, .455), (.44, .49), (.49, .24), (.42, -.02), (.32, .045), (.37, .24)], .09, "#E4EAEE", -.02, .01)], 24)


@icon("seedling", yaw=0, pitch=0)
def seedling():
    return [ball(.36, (0, 0, -.44), "#8A5A35", (1.1, .8, .5), 2), tube([(0, 0, -.35), (0, 0, -.1), (.01, 0, .1), (0, 0, .16)], .04, GREEN), leaf((0, .08), .48, .28, 32, GREEN, .07, 0), leaf((0, .08), .48, .28, 148, GREEN_L, .07, -.02)]


@icon("tree", yaw=0, pitch=8)
def tree():
    return [rod((0, 0, -.58), (0, 0, -.1), .1, BROWN, .07)]+[ball(r, (x, y, z), col, sub=1) for r, x, y, z, col in ((.33, 0, .05, .12, GREEN), (.24, -.23, -.03, -.05, GREEN_D), (.24, .23, -.05, -.02, "#5BA238"), (.24, .02, -.12, .32, GREEN_L))]


@icon("pine", yaw=12, pitch=8)
def pine():
    return [rod((0, 0, -.58), (0, 0, -.3), .085, BROWN)]+[apply(c.cone(r, .03, h, (0, 0, z), col, 9)) for r, h, z, col in ((.38, .42, -.18, "#2F7348"), (.31, .4, .08, "#3C8A56"), (.22, .36, .34, "#57A66B"))]


@icon("path", yaw=45, pitch=35)
def path():
    parts = [box(1, 1, .12, (0, 0, -.1), GREEN, b=.03)]
    for i, (x, y, w, d) in enumerate(((-.16, -.33, .3, .26), (.17, -.32, .28, .25), (0, -.02, .34, .26), (-.17, .28, .28, .26), (.15, .3, .3, .24))):
        parts.append(box(w, d, .09, (x, y, -.01), ("#E9CFA2", "#D9BB88")[i % 2], b=.035))
    return parts


@icon("bench", yaw=30, pitch=16)
def bench():
    return [box(.95, .16, .07, (0, y, z), col, b=.02) for y, z, col in ((-.16, -.08, "#D9A25F"), (.02, -.08, "#C98F54"))]\
        + [box(.95, .06, .14, (0, .14, z), col, b=.02) for z, col in ((.12, "#D9A25F"), (.3, "#E0AA66"))]+[box(.09, .4, .3, (x, -.04, -.26), SLATE_D, b=.02) for x in (-.36, .36)]


def house(x=0, y=0, z=0, s=1, roof=RED, wall=CREAM, door=BROWN, w=.6, h=.38, tall=.34):
    P = lambda a, b, d: (x+a*s, y+b*s, z+d*s)
    parts = [box(w*s, .52*s, h*s, P(0, 0, -.2), wall, b=.012*s)]
    r = c.gable_roof((w+.02)*s, .52*s, tall*s, P(0, 0, -.2+h/2-.005), wall, "y")
    parts.append(apply(r))
    for k in (-1, 1):
        n = math.hypot(w/2, tall)
        ang = math.degrees(math.atan2(tall, w/2))
        parts.append(box((n+.13)*s, .68*s, .075*s, P(k*(w/4+.03), 0, -.2+h/2+tall/2+.0), roof if k < 0 else shade(roof), (0, k*ang, 0), .015*s))
    parts += [box(.17*s, .05*s, .27*s, P(-.1*w/.6, -.265, -.255), door, b=.012*s), box(.15*s, .05*s, .14*s, P(.15*w/.6, -.265, -.19), BLUE_L, b=.01*s)]
    return parts


def shade(col, k=.82):
    v = [int(col[i:i+2], 16) for i in (1, 3, 5)]
    return "#" + "".join(f"{int(a*k):02X}" for a in v)


@icon("home", yaw=30, pitch=20)
def home():
    return house()+[box(.12, .12, .26, (.17, .1, .3), "#B4664A", b=.015), box(.16, .16, .05, (.17, .1, .44), CREAM, b=.01)]


@icon("village", yaw=30, pitch=22)
def village():
    return house(-.28, .26, .06, .9, BLUE)+house(.24, -.2, -.06, .95, RED)


@icon("town-hall", yaw=30, pitch=18)
def town_hall():
    return house(0, .05, 0, 1.05, "#7A55B8", w=.86, h=.42)+[box(.3, .3, .86, (0, -.12, .06), CREAM_D, b=.015), apply(c.cone(.28, .01, .34, (0, -.12, .66), "#7A55B8", 4, (0, 0, 45))),
                                                              disc(.1, .04, (0, -.285, .3), WHITE, 14, .01), rod((0, -.31, .3), (0, -.31, .37), .013, INK), rod((0, -.31, .3), (.05, -.31, .3), .013, INK), box(.16, .05, .26, (0, -.28, -.23), BROWN, b=.012), ball(.045, (0, -.12, .85), GOLD, sub=1)]


@icon("market", yaw=26, pitch=16)
def market():
    parts = [box(.86, .44, .24, (0, 0, -.32), "#C08A4E", b=.02)]+[rod((x, y, -.4), (x, y, .24), .03, BROWN_D) for x in (-.4, .4) for y in (-.2, .2)]
    for i in range(6):
        parts.append(box(.16, .68, .05, (-.4+i*.16, -.03, .27), (RED, CREAM)[i % 2], (24, 0, 0), .01))
        parts.append(apply(c.cylinder(.08, .03, (-.4+i*.16, -.345, .115), (RED, CREAM)[i % 2], 10, (90, 0, 0))))
    return parts+[ball(.1, (x, -.12, -.17), col, sub=1) for x, col in ((-.3, RED), (-.1, "#F08A2E"), (.1, GREEN_L), (.3, GOLD))]


# ---- Animals -------------------------------------------------------------------------

def eyes(x, y, z, r=.04, gap=.12):
    return [ball(r, (x+s*gap, y, z), INK, (1, .6, 1.15), 2, True) for s in (-1, 1)]


@icon("chicken", yaw=0, pitch=0)
def chicken():
    return [ball(.37, (0, 0, -.08), WHITE, (1, .85, 1.02), 2, True), ball(.27, (0, -.05, .22), WHITE, (1, .9, 1), 2, True), apply(c.cone(.09, .005, .17, (0, -.36, .15), "#F0A02C", 6, (78, 0, 0))),
            ball(.06, (0, -.3, .03), RED, (.9, .6, 1.4), 2)]+[ball(.08, (x, -.02, z), RED, (.8, .7, 1.1), 2) for x, z in ((-.08, .47), (.02, .51), (.12, .46))]+eyes(0, -.27, .25)\
        + [ball(.2, (s*.33, -.02, -.1), "#EFE2C9", (.45, .8, 1), 2) for s in (-1, 1)]


@icon("duck", yaw=-28, pitch=8)
def duck():
    return [ball(.38, (.04, .06, -.2), "#A97C50", (.85, 1.25, .72), 2), ball(.25, (0, -.32, .2), "#2F8A5B", sub=2), apply(c.cylinder(.17, .06, (0, -.27, .0), WHITE, 12)), box(.17, .24, .07, (0, -.6, .16), GOLD, b=.03)]\
        + [ball(.035, (s*.17, -.47, .26), INK, sub=2) for s in (-1, 1)]+[ball(.24, (s*.28, .1, -.14), "#C9A077", (.35, 1.1, .7), 2) for s in (-1, 1)]


@icon("bluebird", yaw=-24, pitch=6)
def bluebird():
    return [ball(.36, (0, 0, -.05), BLUE, (.95, 1.05, .95), 2, True), ball(.29, (0, -.13, -.12), "#FFE9CF", (.9, .95, .9), 2, True), apply(c.cone(.07, .005, .17, (0, -.45, .08), "#F0A02C", 6, (85, 0, 0)))]\
        + [ball(.045, (s*.14, -.33, .12), INK, sub=2, smooth=True) for s in (-1, 1)]+[ball(.2, (s*.33, .08, -.05), BLUE_D, (.35, 1.1, .8), 2) for s in (-1, 1)]+[box(.16, .36, .06, (0, .46, .05), BLUE_D, (-20, 0, 0), .02), leaf((0, .27), .16, .1, 110, BLUE_D, .05, 0)]


@icon("cow", yaw=0, pitch=0)
def cow():
    return [ball(.34, (0, .02, .06), WHITE, (.95, .8, 1.05), 2, True), ball(.24, (0, -.16, -.2), "#F2A9A0", (1.15, .7, .75), 2, True), ball(.17, (.2, -.13, .17), "#5A3A28", (.9, .7, 1.2), 2, True)]\
        + [ball(.03, (s*.09, -.34, -.18), "#A85850", sub=1) for s in (-1, 1)]+eyes(0, -.27, .1, .042, .14)+[leaf((s*.28, .16), .28, .18, 90-s*78, ("#5A3A28", WHITE)[s < 0], .06, .05) for s in (-1, 1)]\
        + [rod((s*.15, .05, .34), (s*.23, .05, .52), .05, CREAM_D, .02) for s in (-1, 1)]


@icon("sheep", yaw=0, pitch=0)
def sheep():
    return [ball(.17, (.3*math.cos(a), .06, .06+.29*math.sin(a)), ("#FFF8EA", "#EFE4D0")[i % 2], sub=2) for i, a in enumerate(i*tau/9 for i in range(9))]\
        + [ball(.3, (0, .04, .06), "#FFF8EA", (1, .7, 1), 2), ball(.22, (0, -.17, -.06), "#574238", (.95, .8, 1.2), 2, True), ball(.13, (0, -.2, .17), "#FFF8EA", (1.3, .8, .8), 2)]\
        + [ball(.045, (s*.09, -.34, -.02), WHITE, (1, .5, 1.1), 2, True) for s in (-1, 1)]+[ball(.022, (s*.09, -.366, -.02), INK, sub=1) for s in (-1, 1)]+[leaf((s*.17, .04), .24, .14, 90-s*100, "#574238", .06, -.12) for s in (-1, 1)]


@icon("pets", yaw=0, pitch=0)
def pets():
    fur, dark = "#E59A4C", "#B8692B"
    return [ball(.36, (0, 0, -.04), fur, (1.05, .8, .95), 2, True), ball(.17, (0, -.23, -.16), "#FFF0DA", (1.15, .6, .75), 2, True), ball(.045, (0, -.34, -.1), "#8A3B2A", (1.2, .6, .8), 1)]+eyes(0, -.28, .03, .045, .14)\
        + [slab([(s*.08, .22), (s*.33, .1), (s*.3, .48)], .1, fur, .02, .02) for s in (-1, 1)]+[slab([(s*.15, .23), (s*.28, .16), (s*.27, .37)], .05, "#F6BFA6", -.04, .01) for s in (-1, 1)]\
        + [box(.045, .05, .13, (x, -.2, .26), dark, (-25, 0, 0), .015) for x in (-.08, 0, .08)]


# ---- Places and things ------------------------------------------------------------------

@icon("boat", yaw=24, pitch=14)
def boat():
    return [slab([(-.5, -.12), (.5, -.12), (.34, -.4), (-.34, -.4)], .36, "#B9743A", 0, .05), box(.94, .4, .07, (0, 0, -.13), "#E0AA66", b=.025), rod((-.04, 0, -.1), (-.04, 0, .56), .032, BROWN_D),
            slab([(0, .52), (.4, -.02), (0, -.02)], .05, CREAM, 0, .012), slab([(-.09, .4), (-.09, -.02), (-.36, -.02)], .05, RED, 0, .012)]


@icon("fishing", yaw=8, pitch=4)
def fishing():
    """A float on the water."""
    return [ball(.3, (0, 0, -.02), RED, (1, 1, 1), 3, True), apply(c.cylinder(.304, .1, (0, 0, -.04), WHITE, 20)), rod((0, 0, .25), (0, 0, .5), .035, BROWN_D), slab(round_shape(.46, 20, (0, -.36), 1.1, .3), .4, BLUE_L, .1, .03), ring(.3, .025, (0, -.14, -.3), WHITE, .25),
            tube([(0, 0, .5), (.1, 0, .6), (.3, 0, .55), (.42, 0, .4)], .014, INK)]


@icon("mountains", yaw=16, pitch=8)
def mountains():
    def peak(x, y, r, h, col):
        return [apply(c.cone(r, .01, h, (x, y, h/2-.42), col, 6)), apply(c.cone(r*.415, .01, h*.415, (x, y, h-.42-h*.2075+.006), WHITE, 6))]
    return peak(-.12, .1, .5, .95, SLATE)+peak(.32, -.14, .36, .62, "#7F8B97")+[ball(.18, (-.38, -.28, -.4), GREEN, (1.3, 1, .6), 1)]


@icon("map", yaw=14, pitch=10)
def map_():
    parts = [box(1.06, .04, .8, (0, .09, 0), GREEN, b=.03)]
    for i, x in enumerate((-.32, 0, .32)):
        parts.append(box(.34, .05, .74, (x, 0, 0), (CREAM, "#F2E0B4", CREAM)[i], (0, 0, (18, -18, 18)[i]), .012))
    parts += [slab([(-.44, -.3), (-.2, -.34), (-.2, -.05), (-.44, .02)], .03, GREEN_L, -.07, .005), slab([(-.13, .3), (.12, .34), (.12, .1), (-.1, .06)], .03, BLUE_L, -.06, .005), slab([(.22, -.05), (.44, .02), (.44, -.3), (.22, -.33)], .03, GREEN_L, -.07, .005)]
    parts += [ball(.15, (.06, -.2, .2), RED, (1, .8, 1), 3, True), apply(c.cone(.01, .125, .26, (.06, -.2, .02), RED, 14)), ball(.06, (.06, -.33, .21), WHITE, (1, .5, 1), 2, True)]
    return parts


@icon("lantern", yaw=16, pitch=12)
def lantern():
    return [soft(c.cylinder(.27, .44, (0, 0, -.06), "#FFDD7A", 8), .03), apply(c.cone(.35, .1, .16, (0, 0, .24), "#35506B", 8)), soft(c.cylinder(.33, .09, (0, 0, -.32), "#35506B", 8), .02), ring(.11, .03, (0, 0, .4), "#35506B")]\
        + [rod((.27*math.cos(a), .27*math.sin(a), -.3), (.27*math.cos(a), .27*math.sin(a), .18), .027, "#35506B") for a in [i*tau/4+tau/8 for i in range(4)]]+[ball(.11, (0, -.18, -.08), "#FFF3C4", (1, 1, 1.6), 2, True)]


@icon("apple", yaw=0, pitch=0)
def apple():
    return [ball(.27, (s*.12, 0, -.05), RED, (1, 1, 1.1), 3, True) for s in (-1, 1)]+[rod((0, 0, .16), (.05, 0, .42), .03, BROWN_D), leaf((.03, .28), .34, .2, 24, GREEN, .05, 0), ball(.06, (-.21, -.24, .06), "#FBB3A2", (.8, .4, 1.3), 2, True)]


@icon("barrel", yaw=14, pitch=20)
def barrel():
    return [soft(c.cylinder(.33, .4, (0, 0, 0), "#B9793F", 14), 0), apply(c.cone(.27, .33, .18, (0, 0, -.28), "#B9793F", 14)), apply(c.cone(.33, .27, .18, (0, 0, .28), "#C98A4C", 14)), apply(c.cylinder(.235, .03, (0, 0, .37), "#8A5730", 14))]\
        + [apply(c.cylinder(r, .06, (0, 0, z), SLATE_D, 14)) for z, r in ((-.19, .335), (.19, .335))]


@icon("building", yaw=24, pitch=14)
def building():
    """Work in progress: a trestle with a hammer mark."""
    return [box(.94, .08, .2, (0, -.05, z), CREAM, b=.02) for z in (.18,)]+[box(.13, .1, .2, (x, -.052, .18), "#E8724C", (0, 28, 0), .01) for x in (-.33, 0, .33)]+[box(.94, .08, .13, (0, -.05, -.12), "#E0AA66", b=.02)]\
        + [rod((x, s*.17-.03, -.46), (x, -.02, .34), .04, BROWN) for x in (-.36, .36) for s in (-1, 1)]


@icon("soil", yaw=20, pitch=20)
def soil():
    return [ball(.34, (0, 0, -.2), "#7E5230", (1.35, .95, .62), 1), ball(.17, (-.3, -.24, -.24), "#96683F", (1, 1, .7), 1), ball(.13, (.36, -.22, -.27), "#6A4226", (1, 1, .7), 1), rod((.05, -.02, -.1), (.28, -.02, .56), .035, BROWN_L), rod((.2, -.02, .56), (.38, -.02, .5), .04, RED)]


@icon("sweep", yaw=0, pitch=0)
def sweep():
    return tilt([rod((0, 0, -.12), (0, 0, .6), .045, BROWN_L), soft(c.cone(.27, .11, .36, (0, 0, -.3), GOLD, 9), .01), apply(c.cylinder(.125, .09, (0, 0, -.11), RED, 10))]+[rod((x, -.13, -.47), (x*.4, -.1, -.16), .014, GOLD_D) for x in (-.14, 0, .14)], 28)


@icon("fountain", yaw=0, pitch=22)
def fountain():
    return [soft(c.cylinder(.46, .18, (0, 0, -.34), SLATE_L, 14), .03), apply(c.cylinder(.39, .02, (0, 0, -.245), BLUE, 14)), rod((0, 0, -.3), (0, 0, .06), .07, SLATE), soft(c.cone(.1, .23, .1, (0, 0, .08), SLATE_L, 12), .01), apply(c.cylinder(.19, .02, (0, 0, .135), BLUE, 12))]\
        + [tube([(0, 0, .14), (s*.08, y*.08, .46), (s*.22, y*.22, .4), (s*.3, y*.3, -.05), (s*.31, y*.31, -.22)], .032, BLUE_L) for s, y in ((-1, 0), (1, 0), (0, -1))]+[ball(.06, (0, 0, .4), WHITE, sub=1)]


@icon("glove", yaw=0, pitch=0)
def glove():
    """The guide's gardening glove, pointing down."""
    return [box(.42, .2, .4, (0, 0, .08), CREAM, b=.09), rod((-.12, 0, .0), (-.12, 0, -.46), .088, CREAM, .08, 12), ball(.083, (-.12, 0, -.46), CREAM, sub=2, smooth=True)]\
        + [ball(.095, (x, -.04, -.12), CREAM_D if i % 2 else CREAM, (1, 1, 1.15), 2, True) for i, x in enumerate((.03, .16))]+[ball(.1, (-.25, -.02, .06), CREAM, (.8, 1, 1.5), 2, True), box(.48, .24, .16, (0, 0, .36), GREEN, b=.05)]


@icon("phone", yaw=18, pitch=6)
def phone():
    return [box(.5, .12, .92, (0, 0, 0), "#35506B", b=.07), box(.42, .04, .74, (0, -.055, .02), BLUE_L, b=.02), slab([(-.2, -.34), (.2, -.34), (.2, -.12), (.05, .0), (-.08, -.1), (-.2, -.02)], .03, GREEN, -.08, .005), ball(.06, (.09, -.08, .22), GOLD, (1, .4, 1), 2, True)]


@icon("paint", yaw=0, pitch=0)
def paint():
    return tilt([rod((0, 0, -.58), (0, 0, .06), .045, BROWN_L, .06), apply(c.cylinder(.08, .14, (0, 0, .1), SLATE, 10)), ball(.12, (0, 0, .28), RED, (.95, .95, 1.75), 2, True)], 34)+[ball(.13, (x, -.05, z), col, (1.1, .5, .9), 2, True) for x, z, col in ((-.3, .22, GOLD), (-.34, -.1, BLUE), (.3, -.32, GREEN))]


@icon("pie", yaw=0, pitch=26)
def pie():
    return [soft(c.cone(.32, .42, .2, (0, 0, -.12), SLATE_L, 18), .02), ball(.4, (0, 0, -.02), "#E3A354", (1, 1, .5), 3, True)]+[tube([(.42*math.cos(i*tau/14), .42*math.sin(i*tau/14), -.01) for i in range(14)], .06, "#F2C27A", True)]+[box(.045, .2, .03, (x, -.1, .18), "#8A3B2A", (12, 0, r), .01) for x, r in ((-.12, 20), (0, 0), (.12, -20))]


@icon("festival", yaw=0, pitch=0)
def festival():
    """Bunting."""
    line = [(-.55+.11*i, 0, .3-.24*math.sin(math.pi*i/10)) for i in range(11)]
    parts = [tube(line, .02, BROWN)]
    for i, col in enumerate((RED, GOLD, BLUE, GREEN)):
        x = -.36+i*.24
        z = .3-.24*math.sin(math.pi*(x+.55)/1.1)
        parts.append(slab([(x-.105, z), (x+.105, z), (x, z-.32)], .04, col, -.02, .01))
    return parts


@icon("unknown", yaw=14, pitch=6)
def unknown():
    """A closed parcel: not found yet."""
    return [box(.68, .5, .52, (0, 0, -.08), "#C9A47A", b=.05), box(.14, .52, .54, (0, 0, -.08), CREAM, b=.02), box(.7, .52, .1, (0, 0, .02), CREAM, b=.02), ball(.13, (-.12, -.05, .27), CREAM, (1.2, .7, .7), 2), ball(.13, (.12, -.05, .27), CREAM, (1.2, .7, .7), 2)]


@icon("seeds", yaw=16, pitch=12)
def seeds():
    """The seed bag: opens Plant."""
    return [ball(.36, (0, 0, -.12), "#E3B65C", (1, .78, 1.02), 2, True), box(.6, .48, .14, (0, 0, -.42), "#CC9A41", b=.06), soft(c.cone(.13, .25, .2, (0, 0, .32), "#E3B65C", 10), .02),
            tube([(.15*math.cos(i*tau/8), .13*math.sin(i*tau/8), .22) for i in range(8)], .035, RED, True), rod((0, -.3, -.3), (0, -.31, -.08), .025, GREEN_D),
            leaf((0, -.12), .25, .17, 35, GREEN, .045, -.32), leaf((0, -.12), .25, .17, 145, GREEN_L, .045, -.325)]


@icon("sickle", yaw=0, pitch=0)
def sickle():
    o = round_shape(.44, 16, (.0, .1), a0=math.radians(-60), a1=math.radians(170))
    i = round_shape(.36, 16, (-.05, .05), a0=math.radians(170), a1=math.radians(-52))
    return [slab(o+i, .09, SLATE_L, 0, .015), rod((.17, 0, -.24), (.05, 0, -.62), .07, BROWN_L, .085, 10), rod((.2, 0, -.2), (.165, 0, -.3), .085, GOLD, verts=10)]


@icon("settings", yaw=18, pitch=8)
def settings():
    parts = [disc(.35, .17, (0, 0, 0), SLATE, 20, .02), disc(.24, .05, (0, -.09, 0), SLATE_L, 20, .015), disc(.12, .06, (0, -.115, 0), "#4C5661", 16, .01)]
    return parts+[box(.18, .17, .18, (.4*math.cos(i*tau/8), 0, .4*math.sin(i*tau/8)), "#8691A0", (0, -math.degrees(i*tau/8), 0), .03) for i in range(8)]


@icon("letter", yaw=10, pitch=6)
def letter():
    return [box(.96, .09, .64, (0, 0, 0), CREAM, b=.03), slab([(-.45, .29), (.45, .29), (0, -.06)], .05, "#F0DCB0", -.05, .012), tube([(-.45, -.075, .29), (0, -.09, -.06), (.45, -.075, .29)], .014, CREAM_D), disc(.12, .06, (0, -.09, -.05), RED, 16, .02), leaf((0, -.12), .14, .09, 90, "#F4A79A", .02, -.125)]


@icon("move", yaw=0, pitch=0)
def move():
    """A house with an arrow to each side: put it somewhere else."""
    parts = house(0, 0, .02, .82)
    for s in (-1, 1):
        parts.append(slab([(s*.34, .07), (s*.34, -.07), (s*.44, -.07), (s*.44, -.19), (s*.64, 0), (s*.44, .19), (s*.44, .07)], .12, GREEN, -.3, .02))
    return parts+[box(.9, .1, .1, (0, -.3, -.44), GREEN_D, b=.04)]


@icon("sound", yaw=14, pitch=6)
def sound():
    """A brass bell that rings."""
    parts = [soft(c.cone(.36, .2, .42, (0, 0, -.06), GOLD, 18), .02), ball(.2, (0, 0, .14), GOLD, (1, 1, .85), 2, True), soft(c.cylinder(.4, .08, (0, 0, -.27), GOLD_D, 18), .03), ball(.09, (0, 0, -.36), BROWN_D), ring(.07, .03, (0, 0, .36), GOLD_D)]
    for s in (-1, 1):
        for r in (.5, .63):
            parts.append(tube([(s*r*math.cos(a), -.05, .02+r*math.sin(a)) for a in (-.45, -.15, .15, .45)], .032, BLUE))
    return parts


def rim(path, width=4, strength=.62):
    """A thin warm-dark edge outside the shape, so it reads on cream, wood and grass alike."""
    import numpy as np
    img = bpy.data.images.load(path)
    n = img.size[0]
    px = np.empty(n*n*4, np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(n, n, 4)
    a = px[:, :, 3]
    grown = np.zeros_like(a)
    for dy in range(-width, width+1):
        for dx in range(-width, width+1):
            d = math.hypot(dx, dy)
            if d <= width+.5:
                grown = np.maximum(grown, np.roll(a, (dy, dx), (0, 1))*min(1, width+.9-d))
    edge = grown*strength
    alpha = a+edge*(1-a)
    dark = np.array(c.hex_rgb("#4A2F1C"), np.float32)**(1/2.2)
    safe = np.maximum(alpha, 1e-5)[:, :, None]
    px[:, :, :3] = (px[:, :, :3]*a[:, :, None]+dark*(edge*(1-a))[:, :, None])/safe
    px[:, :, 3] = alpha
    img.pixels.foreach_set(px.ravel())
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)


# ---- The seven ages ----------------------------------------------------------------
# One emblem for each: its sign before a round field in the colour of the age, breaking out over the rim.

def field(col, r=.6):
    """The round field and its golden rim, behind everything."""
    return [disc(r+.07, .1, (0, .34, 0), GOLD, 32, .03), disc(r, .1, (0, .3, 0), col, 32, .02)]


def gable(w, h, d, at, col, y=0):
    """A roof seen from its gable end: two slopes over (x, z)."""
    x, z = at
    a = math.degrees(math.atan2(h, w/2))
    length = math.hypot(w/2, h)+.08
    return [box(length, d, .1, (x+s*w/4, y, z+h/2), col, (0, s*a, 0), .03) for s in (-1, 1)]


@icon("age-1", yaw=16, pitch=8, pad=1.04)
def age_hamlet():
    parts = field("#5FA544")
    parts += [apply(c.cylinder(.36, .42, (0, -.05, -.34), "#D9A968", 14))]
    parts += [slab(round_shape(.13, 10, (0, -.36), 1, 1.5), .06, "#4B2E1D", -.4)]
    for k, (r, z, col) in enumerate(((.66, -.16, "#D79A35"), (.52, .12, "#F0BE4C"), (.34, .4, "#FFD977"))):
        parts.append(apply(c.cone(r, r*.36, .42, (0, -.05, z+.12), col, 14, (0, 0, 12*k))))
    parts += [apply(c.cone(.09, .2, .22, (0, -.05, .82), "#FFE49A", 9)), apply(c.cylinder(.13, .07, (0, -.05, .72), "#B4632E", 10))]
    return parts


@icon("age-2", yaw=16, pitch=8, pad=1.04)
def age_village():
    parts = field("#E2694A")
    for i in range(4):
        z = -.46+.15*i
        parts.append(rod((-.42, -.05, z), (.42, -.05, z), .085, ("#C98A4B", "#B0703A")[i % 2], verts=10))
    for i in range(4):
        z = -.46+.15*i
        for x in (-.36, .36):
            parts.append(disc(.085, .1, (x, -.16, z), "#F0CE98", 10, .01))
    parts += [slab([(-.4, .05), (.4, .05), (0, .56)], .3, "#D9A05C", -.02)]
    parts += gable(1.02, .62, .56, (0, .06), "#7A4526", -.04)
    parts += [slab([(-.12, -.54), (.12, -.54), (.12, -.2), (0, -.1), (-.12, -.2)], .06, "#5A331E", -.2)]
    # The axe leans across the house.
    # An axe leans before it, its blade to the middle.
    axe = [rod((0, -.5, -.66), (0, -.5, .5), .06, "#E8B56C", .055), slab([(.1, .2), (.1, .42), (-.12, .42), (-.34, .56), (-.34, .02), (-.12, .2)], .14, "#7F93A3", -.5, .02),
           slab([(-.32, .555), (-.42, .6), (-.47, .29), (-.42, -.02), (-.32, .025)], .1, "#EAF2F6", -.5, .015)]
    for o in axe:
        o.matrix_world = Matrix.Translation((.45, 0, -.02)) @ Matrix.Rotation(math.radians(-16), 4, "Y") @ o.matrix_world
        apply(o)
    return parts+axe


@icon("age-3", yaw=16, pitch=8, pad=1.04)
def age_town():
    parts = field("#4B8FD0")
    parts += [box(.76, .5, .5, (0, -.05, -.42), "#D8D0BC", b=.03), box(.88, .58, .1, (0, -.05, -.14), "#F4EBD6", b=.03)]
    for x in (-.32, .32):
        parts.append(box(.15, .46, .56, (x, -.05, .18), "#D8D0BC", b=.03))
    parts += [box(.6, .1, .56, (0, .14, .18), "#51606E", b=.01), box(.9, .6, .1, (0, -.05, .5), "#F4EBD6", b=.03)]
    parts.append(apply(c.cone(.68, 0, .46, (0, -.05, .78), "#37547E", 4, (0, 0, 45))))
    parts.append(ball(.08, (0, -.05, 1.03), GOLD, sub=1))
    for k, (r0, r1, h, z) in enumerate(((.27, .22, .09, .0), (.22, .15, .2, .13), (.15, .06, .1, .28))):
        parts.append(apply(c.cone(r0, r1, h, (0, -.24, z), (GOLD, GOLD_L, GOLD)[k], 14)))
    parts += [ball(.06, (0, -.26, -.07), GOLD_D, sub=1), slab([(-.12, -.68), (.12, -.68), (.12, -.44), (0, -.34), (-.12, -.44)], .06, "#6B4123", -.32)]
    for x, z in ((-.22, -.5), (.22, -.36), (-.2, -.28), (.23, -.58)):
        parts.append(box(.14, .04, .08, (x, -.31, z), "#B9B09A", b=.01))
    return parts


@icon("age-4", yaw=14, pitch=8, pad=1.04)
def age_steam():
    parts = field("#F0A93A")
    n, r = 9, .5
    teeth = []
    for i in range(n):
        a = i*tau/n
        for da, q in ((-.21, r), (-.13, r+.15), (.13, r+.15), (.21, r)):
            teeth.append((-.1+q*math.cos(a+da), -.12+q*math.sin(a+da)))
    parts += [slab(teeth, .2, "#5F6E7C", -.02, .03), disc(.33, .24, (-.1, -.03, -.12), "#8C9BA8", 20), disc(.15, .28, (-.1, -.04, -.12), "#3B4650", 16)]
    # The chimney stands before the cog, with a cloud of steam.
    for i in range(5):
        q = .2-.014*i
        parts.append(box(q*2, q*2, .19, (.34, -.36, -.6+.185*i), ("#C2482F", "#DB6245")[i % 2], b=.015))
    parts += [box(.44, .44, .1, (.34, -.36, .33), "#F1E2C4", b=.03)]
    for x, z, q in ((.36, .58, .2), (.14, .74, .25), (-.16, .86, .2), (.4, .84, .18)):
        parts.append(ball(q, (x, -.34, z), WHITE, sub=2, smooth=True))
    return parts


@icon("age-5", yaw=14, pitch=6, pad=1.04)
def age_electric():
    parts = field("#2D4C86")
    parts += [ball(.46, (0, -.12, .3), "#FFD84A", sub=3, smooth=True), apply(c.cone(.23, .36, .3, (0, -.12, -.08), "#FFCB3A", 20))]
    parts += [ball(.15, (-.17, -.44, .47), "#FFF6CF", (1, .5, 1.3), 2, True)]
    parts += [tube([(-.1, -.5, -.02), (-.12, -.56, .2), (-.04, -.6, .3), (0, -.6, .16), (.04, -.6, .3), (.12, -.56, .2), (.1, -.5, -.02)], .028, "#E0701E")]
    for i in range(3):
        parts.append(apply(c.cylinder(.235-.012*i, .1, (0, -.12, -.27-.115*i), ("#C6CED4", "#97A1AB")[i % 2], 18)))
    parts.append(ball(.13, (0, -.12, -.6), "#4D5963", (1, 1, .7)))
    for a in (20, 55, 90, 125, 160):
        q = math.radians(a)
        parts.append(rod((.6*math.cos(q), -.05, .3+.6*math.sin(q)), (.78*math.cos(q), -.05, .3+.78*math.sin(q)), .045, GOLD_L))
    return parts


@icon("age-6", yaw=14, pitch=6, pad=1.04)
def age_green():
    parts = field("#BDE7F3")
    parts += [leaf((-.02, -.72), 1.62, 1.08, 84, "#57AE3E", .12, -.02)]
    parts += [leaf((.02, -.6), 1.38, .5, 84, "#7CCB52", .06, -.1)]
    parts += [rod((-.03, -.2, -.8), (.03, -.2, .24), .05, WHITE, .036)]
    hub = (.03, -.3, .24)
    for i in range(3):
        a = math.radians(90+120*i+14)
        u, v = (math.cos(a), math.sin(a)), (-math.sin(a), math.cos(a))
        at = lambda t, w: (hub[0]+u[0]*t+v[0]*w, hub[2]+u[1]*t+v[1]*w)
        parts.append(slab([at(.05, -.05), at(.2, -.13), at(.62, -.02), at(.64, .03), at(.2, .05), at(.05, .05)], .06, WHITE, -.3, .015))
    parts += [disc(.1, .12, (hub[0], -.33, hub[2]), GOLD, 14, .02)]
    return parts


@icon("age-7", yaw=14, pitch=10, pad=1.04)
def age_sky():
    parts = field("#8A74D6")
    # An island that floats: grass, white rock that tapers, a ring of light; a home with a coral roof and a tree.
    parts += [apply(c.cylinder(.62, .13, (0, -.12, -.06), "#6DB33F", 18)), apply(c.cone(.14, .58, .2, (0, -.12, -.22), "#EFE6DA", 14)), apply(c.cone(.03, .3, .3, (0, -.12, -.42), "#CDBFB4", 10))]
    parts += [ring(.7, .035, (0, -.12, -.12), "#6FF0F2", 1)]
    halo = parts.pop()
    halo.rotation_euler.x = math.radians(90)
    halo.location = (0, -.12+(-.12)*0, 0)
    parts.append(halo)
    parts += [apply(c.cylinder(.27, .22, (-.16, -.2, .1), WHITE, 18)), ball(.31, (-.16, -.2, .22), "#F08A6A", (1, 1, .78), 3, True), disc(.09, .1, (-.16, -.44, .1), "#2A7C93", 14, .01), ball(.06, (-.16, -.2, .5), GOLD, sub=1)]
    parts += [rod((.3, -.2, 0), (.3, -.2, .3), .05, BROWN)]
    for x, z, q, col in ((.3, .52, .24, GREEN), (.17, .4, .15, GREEN_D), (.43, .4, .16, GREEN_L)):
        parts.append(ball(q, (x, -.2, z), col, sub=1))
    for x, z, q in ((-.5, -.56, .17), (-.3, -.6, .2), (-.1, -.62, .14), (.42, -.52, .15), (.6, -.5, .12)):
        parts.append(ball(q, (x, -.36, z), WHITE, sub=2, smooth=True))
    return parts


# ---- Signs of the ships --------------------------------------------------------------

@icon("bottle", yaw=18, pitch=10)
def bottle_post():
    parts = [apply(c.cylinder(.3, .72, (0, 0, -.18), "#8FD8C4", 18)), apply(c.cone(.3, .12, .24, (0, 0, .3), "#8FD8C4", 18)), apply(c.cylinder(.12, .26, (0, 0, .52), "#A9E4D3", 14)), apply(c.cylinder(.1, .2, (0, 0, .7), "#B4763E", 12))]
    parts += [box(.34, .06, .5, (0, -.29, -.18), CREAM, b=.02), box(.2, .04, .06, (-.02, -.33, -.06), RED, (0, 28, 0), .01), box(.2, .04, .06, (-.02, -.33, -.06), RED, (0, -28, 0), .01)]
    parts += [ball(.035, (x, -.33, z), BROWN_D, sub=1) for x, z in ((.08, -.18), (.0, -.26), (-.08, -.34))]
    for o in parts:
        o.matrix_world = Matrix.Rotation(math.radians(-24), 4, "Y") @ o.matrix_world
        apply(o)
    return parts+[slab([(-.7, -.5), (-.45, -.4), (-.2, -.5), (.05, -.4), (.3, -.5), (.55, -.4), (.7, -.48), (.7, -.7), (-.7, -.7)], .5, BLUE, -.12, .03)]


@icon("trumpet", yaw=10, pitch=8)
def trumpet():
    parts = [rod((-.72, 0, .1), (.3, 0, .1), .055, GOLD), ball(.09, (-.76, 0, .1), GOLD_L, sub=1)]
    for r0, r1, x, h in ((.06, .13, .38, .2), (.13, .28, .54, .16), (.28, .42, .66, .1)):
        o = c.cone(r0, r1, h, (x, 0, .1), GOLD, 20)
        o.rotation_euler.y = math.pi/2
        parts.append(apply(o))
    o = c.cylinder(.37, .02, (.715, 0, .1), GOLD_D, 20)
    o.rotation_euler.y = math.pi/2
    parts.append(apply(o))
    parts += [tube([(-.3, -.02, .1), (-.5, -.02, .02), (-.5, -.02, -.2), (-.3, -.02, -.26), (.1, -.02, -.26), (.26, -.02, -.18), (.26, -.02, .02), (.12, -.02, .1)], .05, GOLD_D)]
    for x in (-.22, -.07, .08):
        parts += [rod((x, -.03, -.22), (x, -.03, .24), .055, GOLD_L), disc(.0, .0, (x, 0, 0), GOLD, 4, 0)] if False else [rod((x, -.03, -.22), (x, -.03, .24), .055, GOLD_L), ball(.06, (x, -.03, .3), WHITE, sub=1)]
    for o in parts:
        o.matrix_world = Matrix.Rotation(math.radians(-18), 4, "Y") @ o.matrix_world
        apply(o)
    return parts


@icon("book", yaw=0, pitch=26)
def open_book():
    parts = [box(1.3, .1, .86, (0, .06, 0), "#C2493B", b=.03)]
    for s in (-1, 1):
        parts.append(slab([(0, -.38), (s*.2, -.33), (s*.6, -.37), (s*.6, .37), (s*.2, .41), (0, .34)], .1, CREAM, -.03, .02))
        for i in range(4):
            parts.append(box(.34 if i < 3 else .2, .03, .045, (s*.33-(0 if i < 3 else .07), -.09, .22-.14*i), "#B99C6B", b=.005))
    return parts+[slab([(.36, .3), (.48, .3), (.48, -.52), (.42, -.44), (.36, -.52)], .04, BLUE, -.1, .01)]


@icon("compass", yaw=12, pitch=10)
def compass():
    parts = [disc(.66, .2, (0, 0, 0), GOLD, 32, .04), disc(.54, .22, (0, -.01, 0), CREAM, 32, .01), tube([(-.12, 0, .72), (-.12, 0, .86), (.12, 0, .86), (.12, 0, .72)], .045, GOLD_D)]
    for i in range(4):
        a = i*tau/4
        parts.append(box(.07, .04, .12, (.44*math.sin(a), -.13, .44*math.cos(a)), BROWN, (0, math.degrees(a), 0), .01))
    q = math.radians(38)
    u, v = (math.sin(q), math.cos(q)), (math.cos(q), -math.sin(q))
    at = lambda t, w: (u[0]*t+v[0]*w, u[1]*t+v[1]*w)
    parts += [slab([at(0, -.12), at(.42, 0), at(0, .12)], .07, RED, -.17, .01), slab([at(0, .12), at(-.42, 0), at(0, -.12)], .07, BLUE_D, -.17, .01)]
    return parts+[disc(.07, .1, (0, -.2, 0), GOLD, 12, .01)]


@icon("airship", yaw=20, pitch=8)
def airship():
    parts = [ball(.5, (0, 0, .2), "#FFE6CF", (1.5, .86, .86), 3, True)]
    wide = lambda x: .5*.86*math.sqrt(max(.02, 1-(x/.75)**2))+.014
    for x, w in ((-.36, .16), (0, .18), (.36, .16)):
        for k in range(4):  # a band follows the curve of the hull
            a, e = x-w/2+w*k/4, x-w/2+w*(k+1)/4
            o = c.cone(wide(a), wide(e), e-a+.002, ((a+e)/2, 0, .2), "#F08A6A", 28)
            o.rotation_euler.y = math.pi/2
            parts.append(c.shade_smooth(apply(o)))
    for z, tip in ((.2, .62), (.2, -.22)):
        parts.append(slab([(-.5, .2), (-.92, tip), (-.98, .2)], .07, "#2A9CB0", 0, .02))
    parts += [box(.5, .26, .2, (.02, 0, -.42), WHITE, b=.05), box(.4, .28, .08, (.02, 0, -.4), "#5BB8E8", b=.01)]
    parts += [rod((x, 0, -.32), (x*1.3, 0, -.14), .025, BROWN) for x in (-.18, .22)]
    return parts+[ball(q, (x, -.2, z), WHITE, sub=2, smooth=True) for x, z, q in ((-.6, -.58, .14), (-.42, -.62, .17), (.5, -.62, .15), (.66, -.58, .12))]


def render(name):
    fn, yaw, pitch, pad = ICONS[name]
    c.reset_scene()
    obj = c._join(view(fn(), yaw, pitch), name)
    c._bake_ao(obj.data, False)
    c._preview_ao(obj.data)
    c._setup_render(obj, pad)
    bpy.context.scene.objects["sun"].data.use_shadow = True
    bpy.context.scene.world.node_tree.nodes["Background"].inputs[1].default_value = .86
    path = os.path.join(OUT, name+".png")
    c._render(path, SIZE)
    rim(path)


def atlas(tile=96, cols=10):
    """public/icons/village.webp: the icons in the order src/icons.ts lists them, ten to a row."""
    import re

    import numpy as np
    with open(os.path.join(c.ROOT, "src", "icons.ts")) as f:
        names = [n.replace(" ", "-") for n in re.findall(r"^  \['([a-z ]+)', '", f.read(), re.M)]
    assert len(names) <= cols*cols, len(names)
    sheet = np.zeros((cols*tile, cols*tile, 4), np.float32)
    k = SIZE//tile
    for i, name in enumerate(names):
        img = bpy.data.images.load(os.path.join(OUT, name+".png"))
        px = np.empty(SIZE*SIZE*4, np.float32)
        img.pixels.foreach_get(px)
        px = px.reshape(SIZE, SIZE, 4)
        px[:, :, :3] *= px[:, :, 3:]
        px = px.reshape(tile, k, tile, k, 4).mean((1, 3))
        px[:, :, :3] /= np.maximum(px[:, :, 3:], 1e-5)
        y = (cols-1-i//cols)*tile
        sheet[y:y+tile, i % cols*tile:(i % cols+1)*tile] = px
        bpy.data.images.remove(img)
    out = bpy.data.images.new("atlas", cols*tile, cols*tile, alpha=True)
    out.pixels.foreach_set(sheet.ravel())
    bpy.context.scene.render.image_settings.file_format = "WEBP"
    bpy.context.scene.render.image_settings.color_mode = "RGBA"
    path = os.path.join(c.ROOT, "public", "icons", "village.webp")
    out.filepath_raw = path
    out.file_format = "WEBP"
    out.save(quality=88)
    print("ATLAS", len(names), os.path.getsize(path))


def emblems():
    """public/icons/ages.webp: the emblems of the seven ages in a row at full size, for the moment an age begins (src/ui/hud.ts)."""
    import numpy as np
    sheet = np.zeros((SIZE, 7*SIZE, 4), np.float32)
    for i in range(7):
        img = bpy.data.images.load(os.path.join(OUT, f"age-{i+1}.png"))
        px = np.empty(SIZE*SIZE*4, np.float32)
        img.pixels.foreach_get(px)
        sheet[:, i*SIZE:(i+1)*SIZE] = px.reshape(SIZE, SIZE, 4)
        bpy.data.images.remove(img)
    out = bpy.data.images.new("ages", 7*SIZE, SIZE, alpha=True)
    out.pixels.foreach_set(sheet.ravel())
    bpy.context.scene.render.image_settings.file_format = "WEBP"
    bpy.context.scene.render.image_settings.color_mode = "RGBA"
    path = os.path.join(c.ROOT, "public", "icons", "ages.webp")
    out.filepath_raw = path
    out.file_format = "WEBP"
    out.save(quality=88)
    print("AGES", os.path.getsize(path))


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    asked = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else list(ICONS)
    if asked == ["ages"]:
        emblems()
        sys.exit()
    if asked == ["atlas"]:
        asked = []
    for one in asked:
        try:
            render(one)
        except Exception as e:
            print("FAIL", one, repr(e))
    atlas()
    if any(one.startswith("age-") for one in asked):
        emblems()
