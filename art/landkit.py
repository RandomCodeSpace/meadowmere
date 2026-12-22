"""What the landmarks are made of: grown and weathered shapes, building sites, and models for far away.

The scripts are build_landmarks_coast.py, _mountains.py, _forest.py and _road.py. For every landmark

<name>_0 is the ruin, _1 the same place cleared, _2 with its scaffold, _3 finished. The step before must be seen in the
next one: the same trunk, the same quay, the same mound stands in all four. Ruins belong to the land (worn stone, moss,
roots, no straight line left), finished ones to the village (paint, lamps, flags). Each place has one outline of its own
that must read from high up as well as at zoom 18 on a phone. A landmark is never turned: its open side looks to the
camera, at -Y and +X. Those in the water have their waterline at z = 0, like the ships.
"""
import math
import os
import random
import sys
from math import cos, sin, tau

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agekit import *  # noqa: F401,F403
from agekit import generate as build_all
import bmesh
import bpy
import woods
from woods import OAK, OAK_2, BUSH, crown, ramp
from mathutils import Euler, Matrix, Vector, noise

LIT, LIT_SIDE, FLAME = "#FFDE86", "#FFC35B", "#FFD98A"
FACE = -math.pi/4  # the way to the camera
OUT, ACROSS = Vector((cos(FACE), sin(FACE), 0)), Vector((-sin(FACE), cos(FACE), 0))  # towards it, and to the right on the screen
CAMERA = Vector((1, -1, 1)).normalized()
PLANK = (b.light, "#B98A50")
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


def pile(x, y, h, lean=(0, 0), r=.055):
    beam((x, y, 0), (x+lean[0], y+lean[1], h), r*2, "#6B4E34")
    cyl(r*1.25, .05, (x+lean[0], y+lean[1], h), "#8A6A48", 6)


def sheer(x, y, z, h, reach):
    """A tripod with a stone on its rope."""
    top = Vector((x+reach[0], y+reach[1], z+h))
    for dx, dy in ((-.34, -.1), (.12, .34), (.3, -.3)):
        beam((x+dx, y+dy, z), top, .06, b.light)
    return top


def disc(x, y, z, r, color, n=14, sx=1., sy=1.):
    """A flat round face: a floor, a pool."""
    return c.mesh([(x+r*sx*cos(tau*i/n), y+r*sy*sin(tau*i/n), z) for i in range(n)], [tuple(range(n))], color)


def paved(x, y, z, r0, r1, colors, n=16, start=0.):
    """A ring of flat stones."""
    for i in range(n):
        a, e = start+tau*i/n, start+tau*(i+1)/n
        c.mesh([(x+r*cos(t), y+r*sin(t), z) for r, t in ((r0, a), (r1, a), (r1, e), (r0, e))], [(0, 1, 2, 3)], colors[i % len(colors)])


def rim(at, axis, r0, r1, width, a0, a1, n, color, side=None):
    """Part of a wheel's rim, or an arch: from angle a0 to a1 about `at`, seen from its front and from outside and inside."""
    at, axis = Vector(at), Vector(axis).normalized()
    up = Vector((0, 0, 1))
    right = up.cross(axis).normalized()
    v, f, g = [], [], []
    whole = abs(a1-a0) > tau-.01
    for i in range(n if whole else n+1):
        a = a0+(a1-a0)*i/n
        d = right*cos(a)+up*sin(a)
        for r, w in ((r0, .5), (r1, .5), (r1, -.5), (r0, -.5)):
            v.append(tuple(at+d*r+axis*width*w))
    m = len(v)//4
    for i in range(n):
        p, q = 4*i, 4*((i+1) % m)
        f += [(p, p+1, q+1, q), (p+2, p+3, q+3, q+2)]
        g += [(p+1, p+2, q+2, q+1), (p+3, p, q, q+3)]
    if not whole:
        f += [(3, 2, 1, 0), tuple(4*n+k for k in range(4))]
    o = c.mesh(v, f+g, color)
    if side:
        o.data.materials.append(c.mat(side))
        for p in o.data.polygons:
            p.material_index = int(p.index >= len(f))
    return o


def scaffold(posts, height, floors=(), wide=.12, braces=()):
    """Poles, floors of three planks between two points, and braces."""
    for x, y in posts:
        beam((x, y, 0), (x, y, height), .06, b.light)
    for (x0, y0), (x1, y1), z in floors:
        way = Vector((x1-x0, y1-y0, 0)).normalized()
        side = Vector((-way.y, way.x, 0))
        for i in range(2):
            o = beam(Vector((x0, y0, z))+side*wide*(i-.5)*1.05-way*.08, Vector((x1, y1, z))+side*wide*(i-.5)*1.05+way*.08, .04, PLANK[i % 2])
            # Broad side up.
            o.rotation_euler = way.to_track_quat('Z', 'Y').to_euler()
            o.scale.x *= wide/.04
    for p, q in braces:
        beam(p, q, .042, b.wood)


def monolith(x, y, z, w, d, h, seed, turn=0., lean=(0, 0), palette=STONE, moss=.7, cut=1., lying=False):
    """One great standing stone, worn round, thinner at its head. `cut`: how much of it is left."""
    n, rows = 6, (0, .3, .72, .95)
    rnd = random.Random(seed)
    m = Matrix.Translation((x, y, z)) @ Euler((math.radians(lean[0]), math.radians(lean[1]), math.radians(turn))).to_matrix().to_4x4()
    if lying:
        m = m @ Matrix.Rotation(math.pi/2, 4, 'X')
    v = []
    for t in rows:
        k = 1-.16*t-(.16 if t > .9 else 0)
        for i in range(n):
            a = tau*(i+.5)/n
            q = Vector((w/2*k*max(-.86, min(.86, 1.2*cos(a))), d/2*k*max(-.9, min(.9, 1.1*sin(a))), h*cut*t+(1-cut)*h*.25*noise.noise(Vector((cos(a)*2, sin(a)*2, seed)))*(t > .9)))
            v.append(tuple(m @ (q+Vector((rnd.uniform(-.025, .025), rnd.uniform(-.025, .025), 0)))))
    v.append(tuple(m @ Vector((0, 0, h*cut))))
    f = [(k*n+i, k*n+(i+1) % n, (k+1)*n+(i+1) % n, (k+1)*n+i) for k in range(len(rows)-1) for i in range(n)]
    f += [((len(rows)-1)*n+i, (len(rows)-1)*n+(i+1) % n, len(v)-1) for i in range(n)]
    return painted(c.mesh(v, f, "white"), stones(seed, moss, palette), 34)


def broken_tube(x, y, r, tops, paint, n=16, inside="#3A322B", levels=5, jag=.3, seed=1, floor=0.):
    """The stump of a round tower: `r(z)` its reach, `tops` how high it stands, torn off at an uneven edge."""
    def top(a):
        return tops+jag*(sin(a*1.0+seed)+.7*noise.noise(Vector((cos(a)*2.4, sin(a)*2.4, seed))))
    v, f = [], []
    for k in range(levels):
        for i in range(n):
            a = tau*i/n
            z = floor+(top(a)-floor)*k/(levels-1)
            v.append((x+r(z)*cos(a), y+r(z)*sin(a), z))
    for i in range(n):
        a = tau*i/n
        z = top(a)
        v.append((x+(r(z)-.13)*cos(a), y+(r(z)-.13)*sin(a), z-.02))
    for i in range(n):
        a = tau*i/n
        v.append((x+(r(tops)-.15)*cos(a), y+(r(tops)-.15)*sin(a), tops-jag*1.9-.15))
    for k in range(levels+1):
        f += [(k*n+i, k*n+(i+1) % n, (k+1)*n+(i+1) % n, (k+1)*n+i) for i in range(n)]
    f.append(tuple((levels+1)*n+i for i in range(n)))
    dark = Vector(c.hex_rgb(inside))
    deep = {i for i in range((levels+1)*n, (levels+2)*n)}
    o = c.mesh(v, f, "white")
    layer = o.data.attributes.new(name="Tint", type="FLOAT_VECTOR", domain="POINT")
    for q in o.data.vertices:
        layer.data[q.index].vector = dark if q.index in deep else paint(q.co, q.normal)
    c.shade_smooth(o)
    o.data.set_sharp_from_angle(angle=math.radians(40))
    return o


def brazier(x, y, z=0., s=1.):
    """An iron bowl of fire on three legs."""
    for i in range(3):
        a = tau*i/3+.3
        beam((x+.13*s*cos(a), y+.13*s*sin(a), z), (x+.05*s*cos(a), y+.05*s*sin(a), z+.3*s), .03*s, IRON)
    cone(.07*s, .16*s, .12*s, (x, y, z+.34*s), IRON, 7)
    cone(.12*s, .0, .3*s, (x, y, z+.53*s), FLAME, 5)


def leafy(lobes, floor, palette, seed, edge=200, inner=80, leaf=.12):
    """A great crown of small leaves. The camera never moves: the tufts stand close along the outline it sees, loose on the
    side that faces it, and none where they would never show."""
    rnd = random.Random(seed)
    middle = sum((Vector(p)*r for p, r in lobes), Vector())/sum(r for _, r in lobes)
    low, top = min(p[2]-r for p, r in lobes), max(p[2]+r for p, r in lobes)

    def surface(d):
        best = (.05, lobes[0])
        for lobe in lobes:
            q = Vector(lobe[0])-middle
            t = q.dot(d)
            disc_ = t*t-q.length_squared+lobe[1]**2
            if disc_ > 0 and t+math.sqrt(disc_) > best[0]:
                best = (t+math.sqrt(disc_), lobe)
        at = middle+d*best[0]
        at.z = max(at.z, floor)
        return at, (at-Vector(best[1][0])).normalized()

    dirs, faces = woods.skin(False)
    verts, normals, colors = [], [], []
    shade = lambda at, n: .16+.34*n.z+.36*(at.z-low)/(top-low)
    for d in dirs:
        at, n = surface(d)
        verts.append(middle+(at-middle)*.93)
        normals.append((n+d).normalized())
        colors.append(shade(at, n)-.2+rnd.uniform(-.1, .1))
    up = (Vector((0, 0, 1))-CAMERA*CAMERA.z).normalized()
    side_ = up.cross(CAMERA)
    spots = [(tau*i/edge+rnd.uniform(-.02, .02), rnd.choice((-.12, .02, .16, .3)), 1.) for i in range(edge)]
    spots += [(i*2.39996, math.sqrt(1-.86*(i+.5)/inner), 1.45) for i in range(inner)]
    for a, face, size in spots:
        w = math.sqrt(max(0, 1-face*face))
        d = CAMERA*face+(side_*cos(a)+up*sin(a))*w
        at, n = surface(d)
        fall = Vector((d.x*.5, d.y*.5, -1))+Vector((rnd.uniform(-.55, .55), rnd.uniform(-.55, .55), 0))
        fall = (fall-n*fall.dot(n)).normalized()
        side = n.cross(fall)
        size *= leaf*rnd.uniform(.75, 1.3)
        lift = rnd.uniform(0, .5)*size
        tone = shade(at, n)+rnd.uniform(-.12, .14)
        m = len(verts)
        for v, t in ((at-fall*size*.55+side*size*.72-n*size*.1, -.14), (at-fall*size*.55-side*size*.72-n*size*.1, -.14),
                     (at+fall*size*.95+n*(lift+size*.1), .13)):
            verts.append(v)
            normals.append((n*.8+d*.6+Vector((0, 0, .25))).normalized())
            colors.append(tone+t)
        # Whichever way it hangs, its face is to the camera.
        faces.append((m, m+1, m+2) if (verts[m+1]-verts[m]).cross(verts[m+2]-verts[m]).dot(CAMERA) > 0 else (m+1, m, m+2))
    obj = c.mesh([tuple(v) for v in verts], faces, "white")
    layer = obj.data.attributes.new(name="Tint", type="FLOAT_VECTOR", domain="POINT")
    for i, t in enumerate(colors):
        layer.data[i].vector = ramp(palette, t)
    c.shade_smooth(obj)
    obj.data.normals_split_custom_set_from_vertices([tuple(n) for n in normals])
    return obj


# ---- From far away -------------------------------------------------------------------------------
# At most 60 triangles. The camera sees a box from above, from the front and from the right: only those faces are made.

GAIN = [1.]


def clear_(col):
    """A far model is a few flat faces: a little lighter than up close, or worn stone turns into a dark blot."""
    if not isinstance(col, str) or col[0] != "#" or col in (LIT, LIT_SIDE, FLAME, "#6FD8FF"):
        return col
    return "#%02X%02X%02X" % tuple(min(255, round(int(col[k:k+2], 16)*GAIN[0])) for k in (1, 3, 5))


def slab(x, y, z, w, d, h, top, front, right=None):
    """A box standing on height z: its three seen faces, each with its own colour. The light darkens the right one by itself."""
    if right and right not in (LIT, LIT_SIDE):
        f, g = (Vector(int(q[k:k+2], 16) for k in (1, 3, 5)) if q[0] == "#" else None for q in (front, right))
        if f and g:
            right = "#%02X%02X%02X" % tuple(round(v) for v in f.lerp(g, .3))
    x0, x1, y0, y1, z1 = x-w/2, x+w/2, y-d/2, y+d/2, z+h
    for q, col in ((((x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)), top), (((x0, y0, z), (x1, y0, z), (x1, y0, z1), (x0, y0, z1)), front),
                   (((x1, y0, z), (x1, y1, z), (x1, y1, z1), (x1, y0, z1)), right or front)):
        c.mesh(q, [(0, 1, 2, 3)], clear_(col))


def horn(x, y, z, r0, r1, h, color, n=5, lid=None, turn=0.):
    """A cone or a stump without its bottom."""
    color, lid = clear_(color), clear_(lid)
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


def flat(points, color):
    """One face, wound to the camera."""
    p = [Vector(q) for q in points]
    n = (p[1]-p[0]).cross(p[2]-p[0])
    if n.dot(CAMERA) < 0:
        p.reverse()
    return c.mesh([tuple(q) for q in p], [tuple(range(len(p)))], clear_(color))


# ---- Building the models ---------------------------------------------------------------------------

def spared(build):
    """Leaves out the undersides of small things: from above nobody sees them, nor their shade."""
    def run():
        build()
        bpy.context.view_layer.update()
        for o in b.parts():
            if o.data.has_custom_normals:
                continue
            turn = o.matrix_world.to_3x3()
            size = abs(turn.determinant())**(2/3)
            bm = bmesh.new()
            bm.from_mesh(o.data)
            gone = [f for f in bm.faces if (turn.inverted().transposed() @ f.normal).normalized().z < -.93 and f.calc_area()*size < .16]
            if gone and len(gone) < len(bm.faces):
                bmesh.ops.delete(bm, geom=gone, context='FACES')
                bm.to_mesh(o.data)
            bm.free()
    return run


def from_afar(build, step):
    def run():
        GAIN[0] = (1.32, 1.12, 1.06, 1.06)[step]
        build(step)
        GAIN[0] = 1.
    return run


def landmarks(steps, far):
    """`steps`: name -> its four builders. `far`: name -> a builder that takes the step."""
    build_all({f"{name}_{i}": (spared(build), 3, 1500) for name, four in steps.items() for i, build in enumerate(four)}
              | {f"{name}_{i}_far": (from_afar(build, i), 3, 60) for name, build in far.items() for i in range(4)})
