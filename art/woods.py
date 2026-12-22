"""Natural trees, bushes and boulders: grown shapes, not stacked balls.

A crown is a dark core under tufts of leaves that hang down its clusters like
shingles, bright at the tip and dark where they grow: that breaks both the
surface and the outline. The tufts are lit with the normals of the crown, so it
stays one soft shape. Pines do the same with whorls of boughs.
"""
import math
import random
from math import cos, sin, tau

import bmesh
import bpy
import common as c
from mathutils import Vector, noise

OAK = ("#335829", "#6C9C3F", "#ACC963")
OAK_2 = ("#3A5B28", "#7DA140", "#BFCD69")
BIRCH = ("#4A7033", "#92B44E", "#D0DA7C")
# Evergreens are bluer than leaves: that is how the game knows them, and keeps them green all year.
PINE = ("#28503A", "#46805A", "#80B688")
PINE_2 = ("#264E44", "#427C68", "#7CB396")
APPLE = ("#345829", "#709F41", "#B2CC66")
BUSH = ("#355A2A", "#73A245", "#B4CD69")
BARK, BIRCH_BARK = "#6A4E37", "#E4DDCB"


def canopy(objects):
    c.moving("canopy", (0, 0, .45), (0, -1, 0), objects)


def ramp(palette, t):
    low, mid, high = (Vector(c.hex_rgb(p)) for p in palette)
    t = max(0, min(1, t))
    return low.lerp(mid, t*2) if t < .5 else mid.lerp(high, t*2-1)


def tinted(obj, light, palette):
    layer = obj.data.attributes.new(name="Tint", type="FLOAT_VECTOR", domain="POINT")
    for v in obj.data.vertices:
        layer.data[v.index].vector = ramp(palette, light(v.co))
    return c.shade_smooth(obj)


def skin(far):
    """A ball of few points, most of them on the side the high camera sees."""
    bm = bmesh.new()
    if far:
        bmesh.ops.create_uvsphere(bm, u_segments=7, v_segments=4, radius=1)
        # The underside is never seen from so far up.
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -.9], context='VERTS')
    else:
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1)
    bm.verts.ensure_lookup_table()
    dirs = [(v.co+Vector((0, 0, .25))).normalized() for v in bm.verts]
    faces = [tuple(v.index for v in f.verts) for f in bm.faces]
    bm.free()
    return dirs, faces


def crown(lobes, floor, palette, seed, far=False, leaf=.105, count=168, droop=1.0, far_count=17):
    """Leaf tufts laid like shingles over a dark core: `lobes` are its clusters ((x, y, z), radius)."""
    rnd = random.Random(seed)
    middle = sum((Vector(p)*r for p, r in lobes), Vector())/sum(r for _, r in lobes)
    low, top = min(p[2]-r for p, r in lobes), max(p[2]+r for p, r in lobes)

    def surface(d):
        """Where the crown ends in direction `d`, and the cluster it ends on."""
        best = (.05, lobes[0])
        for lobe in lobes:
            q = Vector(lobe[0])-middle
            b = q.dot(d)
            disc = b*b-q.length_squared+lobe[1]**2
            if disc > 0 and b+math.sqrt(disc) > best[0]:
                best = (b+math.sqrt(disc), lobe)
        at = middle+d*best[0]
        at.z = max(at.z, floor)
        return at, (at-Vector(best[1][0])).normalized()

    dirs, faces = skin(far)
    verts, normals, colors = [], [], []
    shade = lambda at, n: .16+.34*n.z+.36*(at.z-low)/(top-low)
    for d in dirs:
        at, n = surface(d)
        verts.append(middle+(at-middle)*(1.04 if far else .9))
        normals.append((n+d).normalized())
        colors.append(shade(at, n)+(rnd.uniform(-.13, .1) if far else -.3))
    count, leaf = (far_count, leaf*1.4) if far else (count, leaf)
    for i in range(count):
        # Even steps over the sphere, none of them on the underside.
        z = 1-(i+.5)/count*1.42
        a = i*2.39996+rnd.uniform(-.2, .2)
        w = math.sqrt(max(0, 1-z*z))
        d = Vector((w*cos(a), w*sin(a), z))
        at, n = surface(d)
        # Down the slope of its cluster, a little to one side: how leaves hang.
        fall = Vector((d.x*.5, d.y*.5, -droop))+Vector((rnd.uniform(-.55, .55), rnd.uniform(-.55, .55), 0))
        fall = (fall-n*fall.dot(n)).normalized()
        side = n.cross(fall)
        size = leaf*rnd.uniform(.75, 1.3)
        lift = rnd.uniform(.0, .4)*size
        tone = shade(at, n)+rnd.uniform(-.12, .14)
        m = len(verts)
        for v, t in ((at-fall*size*.55+side*size*.72-n*size*.1, -.14), (at-fall*size*.55-side*size*.72-n*size*.1, -.14),
                     (at+fall*size*.95+n*(lift+size*.1), .13)):
            verts.append(v)
            normals.append((n*.8+d*.6+Vector((0, 0, .25))).normalized())
            colors.append(tone+t)
        faces.append((m, m+1, m+2) if (verts[m+1]-verts[m]).cross(verts[m+2]-verts[m]).dot(n) > 0 else (m+1, m, m+2))
    for v in verts:
        v.z = max(v.z, .004)
    obj = c.mesh([tuple(v) for v in verts], faces, "white")
    layer = obj.data.attributes.new(name="Tint", type="FLOAT_VECTOR", domain="POINT")
    for i, t in enumerate(colors):
        layer.data[i].vector = ramp(palette, t)
    c.shade_smooth(obj)
    # Lit as a whole crown, not leaf by leaf, or it would glitter.
    obj.data.normals_split_custom_set_from_vertices([tuple(n) for n in normals])
    return obj


def trunk(height, radius, bend, color=BARK, far=False, at=(0, 0), flare=1.5):
    n = 3 if far else 6
    rings = [(0, 1.3), (1, .55)] if far else [(0, flare), (.13, 1), (.55, .78), (1, .5)]
    verts, faces = [], []
    for k, (t, w) in enumerate(rings):
        for i in range(n):
            a = tau*i/n+.3
            r = radius*w*(1+(.22*sin(2*a) if k == 0 and not far else 0))
            verts.append((at[0]+bend[0]*t*t+r*cos(a), at[1]+bend[1]*t*t+r*sin(a), height*t))
            if k:
                u, v = k*n+i, k*n+(i+1) % n
                faces.append((u-n, v-n, v, u))
    bark = c.mesh(verts, faces, "white" if color != BIRCH_BARK else color)
    if color == BIRCH_BARK:
        return [c.shade_smooth(bark)]
    return [tinted(bark, lambda p: .2+.5*p.z/height+.5*noise.noise(p*9), ("#4A3627", color, "#8A6C4E"))]


def birch_marks(height, radius, bend, seed, at=(0, 0)):
    rnd, verts, faces = random.Random(seed), [], []
    for _ in range(9):
        t, a = rnd.uniform(.06, .8), rnd.random()*tau
        r, m = radius*(1-.42*t)*1.04, len(verts)
        for da, dz in ((-.42, 0), (.42, .008), (.1, .032)):
            verts.append((at[0]+bend[0]*t*t+r*cos(a+da), at[1]+bend[1]*t*t+r*sin(a+da), height*t+dz))
        faces.append((m, m+1, m+2))
    return c.mesh(verts, faces, "#4A403A")


def scatter(rnd, count, spread, base, rise, size):
    """Leaf clusters round a middle: wide and low ones first, smaller ones towards the top."""
    lobes = []
    for i in range(count):
        t = i/(count-1)
        a = i*2.39996+rnd.uniform(-.3, .3)
        r = spread*(1-t*t)**.5*rnd.uniform(.82, 1.08)
        lobes.append(((r*cos(a), r*sin(a), base+rise*t+rnd.uniform(-.04, .04)), size*(1-.18*t)*rnd.uniform(.88, 1.12)))
    # Stand in the middle of the tile, however the clusters fell.
    mx, my = ((max(p[k]+r for p, r in lobes)+min(p[k]-r for p, r in lobes))/2 for k in (0, 1))
    return [((x-mx, y-my, z), r) for (x, y, z), r in lobes]


def tree_oak(low=False, far=False, static=False):
    rnd = random.Random(23 if low else 11)
    bend = (-.07, .04) if low else (.06, .02)
    parts = trunk(.56 if low else .7, .1 if low else .092, bend, far=far)
    lobes = scatter(rnd, 9, .255 if low else .24, .55 if low else .66, .46 if low else .72, .315 if low else .315)
    leaves = [crown(lobes, .26 if low else .34, OAK_2 if low else OAK, 5 if low else 3, far, .146)]
    if not static:
        canopy(leaves)
    return parts+leaves


def tree_birch(forked=False, far=False):
    parts, leaves = [], []
    stems = [((.06, .02), 1.34, .055, (0, 0), 7)] if not forked else [((-.12, .03), 1.18, .046, (-.05, 0), 9), ((.16, -.04), 1.42, .05, (.05, 0), 13)]
    lobes = []
    for bend, h, r, at, seed in stems:
        rnd = random.Random(seed)
        parts += trunk(h, r, bend, BIRCH_BARK, far, at, 1.25)
        if not far:
            parts.append(birch_marks(h, r, bend, seed, at))
        x, y = at[0]+bend[0], at[1]+bend[1]
        lobes += [((x+p[0], y+p[1], p[2]), s) for p, s in scatter(rnd, 8, .27 if not forked else .19, h*.5, h*.68, .225 if not forked else .19)]
    leaves.append(crown(lobes, .42, BIRCH, 17 if forked else 19, far, .102, 165 if forked else 180, 1.7, 13 if forked else 17))
    canopy(leaves)
    return parts+leaves


def tree_pine(slim=False, far=False, static=False):
    """Boughs in whorls: each hangs a little, with gaps between, and the lower ones reach out further."""
    rnd = random.Random(31 if slim else 29)
    height, reach = (2.0, .4) if slim else (1.72, .5)
    parts = trunk(.5, .075, (.01, 0), far=far)
    tiers, n = (4, 6) if far else (8, 8)
    leaves, light = [], {}
    verts, faces = [], []
    for k in range(tiers):
        t = k/tiers
        z = .3+(height-.52)*t**.94
        r = reach*(1-t)**.86+.07
        rise = (height-z)*(.62 if far else .5)*(1-.25*t)+.06
        tip = len(verts)
        verts.append((0, 0, z+rise))
        light[tip] = .42+.4*t
        turn = k*2.39996
        outer = []
        for i in range(n):
            a = tau*i/n+turn+rnd.uniform(-.13, .13)
            for out in (1, 0):
                a2 = a+(0 if out else tau/n/2)
                w = r*(rnd.uniform(.88, 1.13) if out else rnd.uniform(.52, .66))
                zz = z-(.075*(1-t)+.02)*(1 if out else -.7)+rnd.uniform(-.02, .02)
                outer.append(len(verts))
                verts.append((w*cos(a2), w*sin(a2), zz))
                light[len(verts)-1] = (.5+.34*t+rnd.uniform(-.1, .12)) if out else (.1+.2*t)
        for i in range(2*n):
            faces.append((outer[i], outer[(i+1) % (2*n)], tip))
        if not far:
            # The dark inside under the lowest boughs, and a crease of shade where a whorl meets the next.
            if k < 3:
                hub = len(verts)
                verts.append((0, 0, z+.1))
                light[hub] = 0
                faces.extend((outer[(i+1) % (2*n)], outer[i], hub) for i in range(2*n))
    obj = c.mesh(verts, faces, "white")
    layer = obj.data.attributes.new(name="Tint", type="FLOAT_VECTOR", domain="POINT")
    for i in range(len(verts)):
        layer.data[i].vector = ramp(PINE_2 if slim else PINE, light[i])
    leaves.append(c.shade_smooth(obj))
    if not static:
        canopy(leaves)
    return parts+leaves


def blossoms(apple=False, far=False):
    rnd = random.Random(41 if apple else 43)
    parts = trunk(.6, .08, (.05, .02), far=far) if apple else []
    lobes = scatter(rnd, 8, .31, .6, .36, .24) if apple else scatter(rnd, 8, .27, .15, .22, .2)
    leaves = [crown(lobes, .36 if apple else .0, APPLE if apple else BUSH, 21 if apple else 25, far, .102 if apple else .096, 155 if apple else 160, 1, 7 if apple else 14)]
    points = leaves[0].data.vertices
    tips = sorted((v.co.copy() for v in points if v.co.z > (.62 if apple else .17)), key=lambda p: rnd.random())
    spots = []
    for p in tips:
        if len(spots) < (3 if far else 7) and all((p-q).length > .2 for q in spots):
            spots.append(p)
    for i, p in enumerate(spots):
        tint = "#C8432F" if apple else ("#E9A9BE" if i % 2 else "#F6EFE3")
        r = .075 if far else .055
        if apple:
            fruit = c.mesh([(r, 0, 0), (0, r, 0), (-r, 0, 0), (0, -r, 0), (0, 0, r), (0, 0, -r)],
                           [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)]+([] if far else [(1, 0, 5), (2, 1, 5), (3, 2, 5), (0, 3, 5)]), tint, p)
            leaves.append(c.shade_smooth(fruit))
        else:
            ring = [(r*cos(j*tau/6), r*sin(j*tau/6), .012*(j % 2)) for j in range(6)]
            leaves.append(c.mesh(ring+[(0, 0, .034)], [(j, (j+1) % 6, 6) for j in range(6)] if not far else [(0, 2, 6), (2, 4, 6), (4, 0, 6)], tint, p+Vector((0, 0, .012))))
    if apple:
        canopy(leaves)
    return parts+leaves


STONES = {
    1: [((-.1, .03), .34, .4), ((.25, .13), .21, .24), ((.1, -.27), .14, .13), ((-.26, -.31), .08, .08)],
    2: [((-.08, .07), .29, .72), ((.21, .1), .2, .46), ((-.23, -.18), .17, .24), ((.14, -.2), .12, .14)],
    3: [((-.12, -.03), .36, .25), ((.24, .17), .24, .3), ((.24, -.24), .15, .13), ((-.26, .29), .14, .11)],
}
STONE = ("#5E564A", "#968C7A", "#C4BAA5")
MOSS = Vector(c.hex_rgb("#7C8A4A"))


def boulder(at, r, h, seed, far=False, small=False, cut=None):
    """Broken from a ledge and rounded by weather: a few flat breaks on a lumpy stone."""
    rnd = random.Random(seed)
    bm = bmesh.new()
    if far:
        # A block with a slanting top, or a mere pyramid for the small ones.
        n = 5 if far == "block" else 4
        ring = lambda w, z: [bm.verts.new((r*w*cos(tau*i/n+seed)*1.1, r*w*sin(tau*i/n+seed), h*z*(1+.12*cos(tau*i/n+1)))) for i in range(n)]
        foot = ring(1.05, 0)
        if small:
            top = bm.verts.new((r*.12, -r*.1, h))
            for i in range(n):
                bm.faces.new((foot[i], foot[(i+1) % n], top))
        else:
            head = ring(.68, .88)
            for i in range(n):
                bm.faces.new((foot[i], foot[(i+1) % n], head[(i+1) % n], head[i]))
            bm.faces.new(head)
    else:
        bmesh.ops.create_icosphere(bm, subdivisions=1 if small else 2, radius=1)
        cuts = [(Vector((cos(k*2.4+seed), sin(k*2.4+seed), rnd.uniform(-.05, .9))).normalized(), rnd.uniform(.58, .8)) for k in range(9)]
        for v in bm.verts:
            for d, far_out in cuts:
                over = v.co.dot(d)-far_out
                if over > 0:
                    v.co -= d*over
            v.co += v.co.normalized()*noise.noise(v.co*2.3+Vector((seed, 0, 0)))*.07
            v.co = Vector((v.co.x*r*1.3, v.co.y*r*1.18, max(0, (v.co.z*.62+.5)*h)))
        bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=.004)
        bottom = [f for f in bm.faces if max(v.co.z for v in f.verts) < .002]
        bmesh.ops.delete(bm, geom=bottom, context='FACES')
    me = bpy.data.meshes.new("boulder")
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new("boulder", me)
    bpy.context.collection.objects.link(obj)
    me.materials.append(c.mat("white"))
    me.update()
    obj.location = (*at, 0)
    layer = me.attributes.new(name="Tint", type="FLOAT_VECTOR", domain="POINT")
    for v in me.vertices:
        t = .28+.5*v.co.z/h+.55*noise.noise(Vector((v.co.x*3, v.co.y*3, v.co.z*11))+Vector((seed, 3, 0)))
        rgb = ramp(STONE, t)
        moss = max(0, min(1, (v.normal.z-.72)*4))*max(0, min(1, .3+2.2*noise.noise(v.co*4+Vector((9, seed, 0)))))
        layer.data[v.index].vector = rgb.lerp(MOSS, moss*.75)
    if cut:
        split(obj, *cut)
    # Broken faces keep their edges, worn ones are round.
    for p in me.polygons:
        p.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(22))
    return obj


def split(obj, height, slope):
    """Break the top off along a slanting plane: fresh stone is paler than worn stone."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    tint = bm.verts.layers.float_vector["Tint"]
    done = bmesh.ops.bisect_plane(bm, geom=bm.verts[:]+bm.edges[:]+bm.faces[:], plane_co=(0, 0, height), plane_no=(slope, -.29, 1), clear_outer=True)
    rim = [e for e in done["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
    fresh = [f for f in bmesh.ops.triangle_fill(bm, edges=rim)["geom"] if isinstance(f, bmesh.types.BMFace)]
    bmesh.ops.split_edges(bm, edges=[e for e in rim if e.is_valid])
    for face in fresh:
        face.normal_update()
        if face.normal.z < 0:
            face.normal_flip()
        for v in face.verts:
            v[tint] = ramp(("#A89C86", "#D8CDB6", "#E9E0CC"), .4+3*noise.noise(v.co*9))
    bm.to_mesh(obj.data)
    bm.free()


def chipped(style):
    """A rock half worked away: its two big stones broken open, and what fell off them."""
    cuts = ((.24, .161), (.4, .3), (.16, .18))[style-1]
    parts = [boulder(at, r, h, style*10+i, cut=(cuts[i], .22-.35*i)) for i, (at, r, h) in enumerate(STONES[style][:2])]
    for i in range(5):
        r = .1-.011*i
        parts.append(boulder((-.246+.142*i, -.33-.06*(i % 2)), r, r*1.1, 70+i, far=True, small=True))
    return parts


def outcrop(style, far=False):
    """The ledge the stones break from: steep blocks side by side, grass on every step."""
    blocks = [
        [((-.24, .21), .6, 1.31), ((.39, .24), .46, .86), ((-.17, -.44), .5, .55), ((.55, -.39), .3, .32)],
        [((.21, .19), .55, 1.36), ((-.4, .18), .48, 1.03), ((.38, -.38), .4, .69), ((-.32, -.47), .44, .4)],
        [((-.31, -.14), .54, 1.14), ((.13, .34), .5, 1.19), ((.43, -.24), .45, .78), ((-.51, .45), .3, .45)],
    ][style-1]
    parts = [boulder(at, r, h, style*20+i, far and "block", not far and i > 2) for i, (at, r, h) in enumerate(blocks)]
    if far:
        return parts
    for i, (x, y) in enumerate(((-.68, -.56), (.08, -.78), (.74, -.16))):
        parts.append(boulder((x, y), .15-.02*(i % 2), .15, style*30+i, small=True))
    rnd = random.Random(style)
    for i, (at, r, h) in enumerate(blocks[1:]):
        lobes = scatter(rnd, 4, r*.36, .07, .07, .11)
        tuft = crown([((x-.05, y+.04, z), s) for (x, y, z), s in lobes], 0, BUSH, style*7+i, leaf=.1, count=8)
        tuft.location = (*at, h*.93)
        parts.append(tuft)
    return parts


def bramble(black=False, far=False):
    """A low, wide berry bush: long arching leaves with clusters of fruit on the sunny side."""
    rnd = random.Random(51 if black else 53)
    lobes = scatter(rnd, 8, .3, .17, .27, .215)
    parts = [crown(lobes, 0, ("#26412A", "#557F3C", "#93AE58") if black else BUSH, 55 if black else 57, far, .109, 180, 1.2, 9)]
    berries = ("#2E2442", "#57457F") if black else ("#A92F35", "#D4584A")
    spots = []
    for v in sorted((v.co.copy() for v in parts[0].data.vertices if v.co.z > .2), key=lambda p: rnd.random()):
        if len(spots) < (3 if far else 11) and all((v-q).length > .15 for q in spots):
            spots.append(v)
    for i, p in enumerate(spots):
        for j in range(1 if far else 3):
            a, r = j*tau/3+i, .075 if far else .04
            at = p+Vector((0, 0, .02)) if far else p+Vector((.036*cos(a), .036*sin(a), .02+.012*j))
            parts.append(c.shade_smooth(c.mesh([(r*cos(k*tau/4), r*sin(k*tau/4), 0) for k in range(4)]+[(0, 0, r), (0, 0, -r)],
                                               [(k, (k+1) % 4, 4) for k in range(4)]+([] if far else [((k+1) % 4, k, 5) for k in range(4)]), berries[(i+j) % 2], at)))
    return parts


def sapling():
    parts = trunk(.5, .034, (.03, .01))
    return parts+[crown(scatter(random.Random(61), 5, .12, .38, .26, .115), .3, OAK, 63, leaf=.092, count=56)]


def rock(style=1, far=False):
    stones = STONES[style]
    parts = [boulder(at, r, h, style*10+i, far, i > 1) for i, (at, r, h) in enumerate(stones[:3] if far else stones)]
    if far:
        return parts
    # Grass that the mower and the sheep cannot reach.
    rnd = random.Random(style)
    verts, faces = [], []
    for i in range(7):
        a = rnd.random()*tau
        (x, y), r, _ = stones[i % 3]
        x, y, m = x+r*1.02*cos(a), y+r*1.02*sin(a), len(verts)
        if max(abs(x), abs(y)) > .5:
            continue
        h, w = rnd.uniform(.07, .14), .018
        verts += [(x-w*sin(a), y+w*cos(a), 0), (x+w*sin(a), y-w*cos(a), 0), (x+.05*cos(a), y+.05*sin(a), h)]
        faces += [(m, m+1, m+2), (m+1, m, m+2)]
    tuft = c.mesh(verts, faces, "white")
    return parts+[tinted(tuft, lambda p: .35+p.z*4, BUSH)]
