"""Build Meadowmere vegetation, farm plots and villagers."""
import math
import os
import random
import sys
from math import cos, sin, tau

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as c
from mathutils import Vector


def canopy(objects):
    c.moving("canopy", (0, 0, .45), (0, -1, 0), objects)


def facets(obj, tint, stride):
    """Scatter a second flat tone without adding faces."""
    obj.data.materials.append(c.mat(tint))
    for face in obj.data.polygons:
        if face.material_index == 0 and face.index % stride == 1:
            face.material_index = len(obj.data.materials)-1
    return obj


def crown(x, y, z, r, h, color, shade):
    # Two staggered rings keep the crown broad, with a contrasting lower skirt.
    verts = [(0, 0, -h), (-.14*r, .1*r, h)]
    faces = []
    for k in range(2):
        for i in range(6):
            a = tau*i/6 + z*4 + k*.47
            w = r*(1-.16*k+.07*sin(3*a))
            verts.append((w*cos(a), w*sin(a), h*(k-.43+.1*cos(2*a))))
    for i in range(6):
        j, m = 2+i, 2+(i+1)%6
        faces.extend([(m, j, 0), (j, m, j+6), (j+6, m, m+6), (j+6, m+6, 1)])
    obj = c.mesh(verts, faces, color, (x, y, z))
    obj.data.materials.append(c.mat(shade))
    for p in obj.data.polygons:
        if p.normal.z < -.28:
            p.material_index = 1
    return facets(obj, "#98C648" if color != "hedge" else "#65A447", 7)


# Linear vertex colours on white. The shared bake multiplies these by visibility
# before the canopy is split off, so the creases keep their contact shadows.
def foliage(obj, palette, light):
    low, high = (Vector(c.hex_rgb(color)) for color in palette)
    layer = obj.data.attributes.new(name="Tint", type="FLOAT_VECTOR", domain="POINT")
    for v in obj.data.vertices:
        t = max(0, min(1, light(v.co)))
        layer.data[v.index].vector = low.lerp(high, t*t*(3-2*t))
    return c.shade_smooth(obj)


def clump(x, y, z, r, h, palette, sun, n=8, far=False):
    # Stagger the latitudes to round the outline. From the fixed high camera
    # we can spend the far model's entire budget above the lower shoulder.
    rings = [(-.55, .88), (.48, .89)] if far else [(-.68, .73), (-.06, 1), (.61, .8)]
    verts, faces = [], []
    for k, (level, width) in enumerate(rings):
        for i in range(n):
            a = tau*(i+.45*k)/n + 3*z
            w = r*width*(1+.045*sin(3*a+z))
            verts.append((w*cos(a), w*sin(a), h*(level+.065*cos(2*a+z))))
            u, v = k*n+i, k*n+(i+1)%n
            if k:
                faces.append((u-n, v-n, v, u))
    top = len(verts)
    verts.append((-.09*r, .07*r, h))
    for i in range(n):
        faces.append((top-n+i, top-n+(i+1)%n, top))
        if not far:
            faces.append(((i+1)%n, i, top+1))
    if not far:
        verts.append((0, 0, -h))
    return foliage(c.mesh(verts, faces, "white", (x, y, z)), palette,
                   lambda p: sun + .41*p.z/h + .22*(x*p.x+y*p.y)/r)


def sprig(crown, angle):
    # A pair of young leaves breaks the outline at the crown's high point.
    tip = max(crown.data.vertices, key=lambda v: v.co.z).co
    verts = [(0, 0, -.017)]
    for s in (-1, 1):
        verts.extend([(.061*s, -.042*s, .031), (.137*s, .036, .069+.017*s), (.052*s, .049*s, .039)])
    obj = c.mesh(verts, [(0, 1, 2, 3), (0, 4, 5, 6)], "#D2E966", crown.location+tip)
    obj.rotation_euler.z = angle
    return obj


def trunk(height, radius, lean, birch=False, far=False):
    # Bent sapwood above a fluted root flare. Both ends are buried.
    n = 4 if far else 8
    rings = [(0, 0, 1.24), (1, lean, .56)] if far else [
        (0, 0, 1.34), (.16, lean*.12, 1), (.48, lean*.34-.028, .8), (1, lean, .5)]
    verts, faces = [], []
    for k, (t, x, width) in enumerate(rings):
        for i in range(n):
            a = tau*i/n+.19
            r = radius*(width + (.24*sin(3*a) if k == 0 and not far else 0))
            verts.append((x+r*cos(a), r*sin(a), height*t))
            if k:
                u, v = k*n+i, k*n+(i+1)%n
                faces.append((u-n, v-n, v, u))
    bark = c.mesh(verts, faces, "#F5EDD6" if birch else "#925937")
    if birch:
        # Broken, tapered lenticels follow the actual sides of the leaning stem.
        marks, flecks = [], []
        for i in range(n):
            for k in ([0] if far else [1, 2]):
                j = k*n+i
                a, b = Vector(verts[j]), Vector(verts[k*n+(i+1)%n])
                t = .24+.34*(i%2)
                offset = bark.data.polygons[j].normal*.002
                p = a.lerp(Vector(verts[j+n]), t)+offset
                q = b.lerp(Vector(verts[(k+1)*n+(i+1)%n]), t+.045)+offset
                m = len(marks)
                marks.extend([p, q, p+(Vector(verts[j+n])-a).normalized()*.036])
                flecks.append((m, m+1, m+2))
        return [c.shade_smooth(bark), c.mesh(marks, flecks, "#503F39")]
    return [c.shade_smooth(bark)]


def boughs(height, radius, lean, far):
    parts = trunk(height, radius, lean, far=far)
    if not far:
        for s in (-1, 1):
            base = Vector((lean*.33-.025, 0, height*(.247+.045*s)))
            tip = Vector((s*.362, s*.15, height*.81))
            branch = c.cone(radius*.6, radius*.27, (tip-base).length, (base+tip)/2, "#925937", 5)
            branch.rotation_euler = (tip-base).to_track_quat('Z', 'Y').to_euler()
            parts.append(c.shade_smooth(branch))
    return parts


def tree_oak(low=False, far=False, static=False):
    palette = ("#236543", "#B8DC4C") if low else ("#195B42", "#97D64F")
    h = .81 if low else 1.03
    parts = boughs(h, .144 if low else .132, -.086 if low else .076, far)
    leaves = []
    if far:
        for s in (-1, 1):
            leaves.append(clump(s*.204, s*.084, h+.06*s, .403, .337, palette, .4, 6, True))
        leaves.append(clump(-.041, .03, h+.32, .405, .325, palette, .68, 5, True))
    else:
        for i in range(5):
            a = tau*i/5 + (.4 if low else .07)
            r = .3+.025*sin(3*a)
            leaves.append(clump(r*cos(a), r*sin(a), h+.08*sin(2*a), .298, .275,
                                palette, .32+.06*cos(a), 7))
        for s in (-1, 1):
            leaves.append(clump(s*.175, s*.088, h+.288+s*(.052 if low else -.081),
                                .358, .294 if low else .339, palette, .62+.09*s))
            leaves.append(sprig(leaves[-1], s*1.03))
    if not static:
        canopy(leaves)
    return parts+leaves


def tree_birch(forked=False, far=False):
    palette = ("#377C43", "#BBE85C") if forked else ("#4F8737", "#E4EA58")
    parts, leaves = [], []
    if forked:
        for s in (-1, 1):
            z = 1.21+s*.128
            parts.extend(trunk(z, .066, s*.248, True, far))
            if far:
                leaves.append(clump(s*.237, 0, z, .336, .656, palette, .49, 6, True))
            else:
                for i in range(3):
                    leaves.append(clump(s*(.256-.047*i), (.12, -.111, .018)[i],
                                        z-.19+i*.226, .264, .399, palette, .28+.19*i, 7))
                leaves.append(sprig(leaves[-1], s*.93))
    else:
        parts = trunk(1.29, .087, .087, True, far)
        if far:
            for s in (-1, 1):
                leaves.append(clump(-s*.068, 0, 1.292+s*.24, .39, .517, palette, .49+.17*s, 8, True))
        else:
            for i in range(6):
                a = i*2.4
                r = .21-.029*i
                leaves.append(clump(r*cos(a), r*sin(a), .984+.136*i, .267, .371,
                                    palette, .25+.094*i))
            leaves.append(sprig(leaves[-1], .48))
    canopy(leaves)
    return parts+leaves


def tree_pine(twin=False, far=False, static=False):
    palette = ("#133E43", "#69B894") if twin else ("#15483E", "#82C26B")
    parts = trunk(.82, .112, .031, far=far)
    tiers = [(.55, .54, .83), (.84, .473, .79), (1.12, .38, .71), (1.38, .277, .601)]
    if twin:
        tiers = [(.49, .443, .821), (.82, .407, .776), (1.14, .35, .72),
                 (1.45, .281, .68), (1.73, .21, .592), (.42, .285, .674), (.75, .202, .614)]
    leaves = []
    for k, (z, r, h) in enumerate(tiers):
        n = (8 if k < 5 else 6) if twin else 12
        if not far:
            n = (10 if k < 3 else 8) if twin else 16
        verts, faces = [(.024, 0, h)], []
        for i in range(n):
            a = tau*i/n+.57*k
            w = r*(1-.172*(i%2)+.039*sin(3*a))
            verts.append((w*cos(a), w*sin(a), h*(.15*(i%2)+.05*sin(3*a))))
        if not far:
            for x, y, t in verts[1:]:
                verts.append((.55*x, .55*y, .47*h+.38*t))
            verts.append((0, 0, .125*h))
        for i in range(n):
            u, v = i+1, (i+1)%n+1
            if not far:
                faces.extend([(v, u, 2*n+1), (u, v, v+n, u+n)])
                u, v = u+n, v+n
            faces.append((u, v, 0))
        loc = (.274, .215, z) if k >= 5 else (0, 0, z)
        tier = c.mesh(verts, faces, "white", loc)
        leaves.append(foliage(tier, palette, lambda p: .115+.233*z+.614*p.z/h))
    if not static:
        canopy(leaves)
    return parts+leaves


def blossoms(apple=False, far=False):
    palette = ("#206342", "#A7D949") if apple else ("#216343", "#8BCD58")
    parts = boughs(.883, .122, .067, far) if apple else []
    leaves = []
    z = .857 if apple else .213
    if far:
        leaves.append(clump(0, 0, z+.112, .58 if apple else .494,
                            .459 if apple else .297, palette, .5, 8 if apple else 10, True))
    else:
        for i in range(5):
            a = tau*i/5
            r = .271 if apple else .219
            leaves.append(clump(r*cos(a), r*sin(a), z, r, .263 if apple else .211, palette, .34, 5 if apple else 6))
        leaves.append(clump(0, 0, z+.206 if apple else .327, .388 if apple else .3,
                            .352 if apple else .263, palette, .661, 8 if apple else 6))
    for i in range(6):
        a = tau*i/5
        if apple:
            pos = (.157, -.26, 1.236) if i == 5 else (.478*cos(a), .478*sin(a), .957+.083*cos(2*a))
            tint = "#F43C27"
        else:
            pos = (0, 0, .572) if i == 5 else (.302*cos(a), .302*sin(a), .373)
            tint = "flower_pink" if i%2 else "flower_white"
        if far:
            r = .112 if apple else .094
            verts = [(r*cos(j*tau/4), r*sin(j*tau/4), -.036) for j in range(4)]+[(0, 0, r)]
            leaves.append(c.mesh(verts, [(j, (j+1)%4, 4) for j in range(4)], tint, pos))
        elif apple:
            leaves.append(c.shade_smooth(c.sphere(.096, pos, tint)))
        else:
            x, y, h = pos
            petals = [(.086*cos(j*tau/10), .086*sin(j*tau/10), .034) if j%2 else
                      (.049*cos(j*tau/10), .049*sin(j*tau/10), .009) for j in range(10)]
            leaves.append(c.mesh(petals+[(0, 0, 0)], [(j, (j+1)%10, 10) for j in range(10)], tint, pos))
            leaves.append(c.cone(.038, .024, .037, (x, y, h+.019), "gold", 4))
    if apple:
        canopy(leaves)
    return parts+leaves


def hedge():
    parts = [c.bevel(c.box((1, 1, .48), (0, 0, .24), "hedge"), .09)]
    for i in range(3):
        for j in range(3):
            parts.append(crown((i-1)*.29, (j-1)*.29, .469, .19, .129+.024*sin(i*3+j),
                               "leaf" if (i+j)%3 else "#7ABD42", "hedge"))
    return parts


def leaf(base, a, reach, rise, width, color, arch=0):
    # A folded diamond, pinched to a point at the stem and tip.
    d = Vector((cos(a), sin(a), 0))
    side = Vector((-sin(a), cos(a), 0)) * width/2
    mid = d*reach*.48 + Vector((0, 0, rise*.65+arch))
    fold = Vector((0, 0, .014)) - d*.012
    verts = [(0, 0, 0), mid-side, d*reach+Vector((0, 0, rise)), mid+side,
             mid+fold, mid-fold]
    faces = []
    for i in range(4):
        j = (i+1) % 4
        faces.extend([(i, j, 4), (j, i, 5)])
    blade = c.mesh(verts, faces, color, base)
    if color in ("sprout", "wheat_green", "corn_leaf", "carrot_leaf", "vine", "leaf", "leaf_light", "wheat", "#4E9352", "#68AC67"):
        tip = "#8ABE41"
        if color == "wheat":
            tip = "#FFE57B"
        elif color in ("wheat_green", "sprout", "leaf_light"):
            tip = "#BBD951"
        blade.data.materials.append(c.mat(tip))
        for i in (2, 3):
            blade.data.polygons[i].material_index = 1
    return blade


def rock(style=1, far=False, chipped=False):
    parts = []
    if style == 2:
        stones = [(-.101, .086, .279, .782, "#827F73"), (.201, .147, .229, .532, "stone"),
                  (-.226, -.173, .197, .307, "stone_dark"), (.137, -.179, .135, .171, "stone_light")]
    elif style == 3:
        stones = [(-.146, -.065, .339, .239, "#778697"), (.218, .153, .283, .337, "#96A3AD"),
                  (.243, -.241, .187, .158, "#B1BCC1"), (-.241, .289, .166, .133, "#76818E")]
    else:
        stones = [(-.12, .03, .34, .47, "stone"), (.24, .12, .23, .3, "stone_dark"),
                  (.085, -.26, .16, .16, "stone_light"), (-.12, -.335, .087, .085, "stone_dark")]
    if far:
        return far_rocks(stones, style)
    for x, y, r, h, color in stones:
        verts, faces = [], []
        for k, (size, z) in enumerate([(.93, 0), (1, .52-y*.7), (.54 + x*.56, .93)]):
            for i in range(7):
                a = tau*i/7 + x*4 + .13*k
                verts.append((r*size*cos(a) - .08*r*k, r*size*sin(a)*.9,
                              h*z*(1+.065*cos(a))))
                if k:
                    j, m = len(verts)-1, k*7+(i+1)%7
                    faces.extend([(j-7, m-7, m), (j-7, m, j)])
        faces.append(tuple(range(14, 21)))
        stone = c.mesh(verts, faces, color, (x, y, 0))
        if style == 2:
            stone.data.materials.append(c.mat("hedge"))
            for p in stone.data.polygons:
                if p.index in (15, 17, 18, 19, 21, 28):
                    p.material_index = 1
        parts.append(stone)
        if chipped and len(parts) == 2:
            return parts
    if style == 3:
        for x, y, r in ((-.164, -.365, .087), (.018, -.38, .114), (.384, -.125, .079)):
            parts.append(c.sphere(r, (x, y, r*.56), "stone_light", scale=(1, .84, .56)))
    base = (.403, -.375, 0) if style == 3 else (.275, -.17, 0)
    for i in range(5):
        parts.append(leaf(base, i*2.4, .135, .105 + i*.024, .078, "leaf" if i%2 else "leaf_light"))
    return parts


def far_rocks(stones, style):
    parts = []
    for i,(x,y,r,h,tint) in enumerate(stones[:3]):
        # The low blue-grey outcrop absorbs the small pebbles around its base.
        if style==3:
            r *= 1.10
        phase = x*4
        n = 4 if i==2 else 5
        verts = [(1.127*r*cos(tau*j/n+phase),1.067*r*sin(tau*j/n+phase),0) for j in range(n)]
        if i==2:
            verts.append((-.156*r,0,h))
            faces = [(j,(j+1)%n,n) for j in range(n)]
        else:
            # A sloping triangular cap, with the moss resting on top.
            verts.extend([(r*(.631*cos(tau*j/3+phase+.12)-.134),.663*r*sin(tau*j/3+phase+.12),
                           h*(.979-.053*j)) for j in range(3)])
            faces = [(0,1,5),(1,2,6,5),(2,3,7,6),(3,4,7),(4,0,5,7),(5,6,7)]
        stone = c.mesh(verts,faces,tint,(x,y,0))
        if style==2 and i!=2:
            stone.data.materials.append(c.mat("hedge"))
            stone.data.polygons[-1].material_index = 1
        parts.append(stone)
    x,y = (.32,-.286) if style==3 else (.203,-.108)
    parts.append(c.mesh([(-.082,-.028,0),(.046,.041,0),(-.143,-.063,.184),(.124,-.133,.153)],
                        [(0,1,2),(1,0,3)],"leaf_light",(x,y,0)))
    return parts


def flowerbed():
    parts = [c.box((.81, .81, .085), (0, 0, .0425), "soil")]
    for sign in (-1, 1):
        parts.append(c.box((.92, .065, .11), (0, sign*.425, .055), "wood_light"))
        parts.append(c.box((.065, .79, .11), (sign*.425, 0, .055), "wood"))
    rng = random.Random(7)
    colors = ["flower_pink", "flower_white", "flower_red", "flower_purple"]
    for i in range(9):
        x = (i%3-1)*.256 + rng.uniform(-.02, .02)
        y = (i//3-1)*.25 + rng.uniform(-.02, .02)
        z = rng.uniform(.226, .292)
        parts.append(c.cylinder(.017, z-.08, (x, y, (z+.08)/2), "leaf_dark", 3))
        parts.append(leaf((x, y, .11), i*1.3, .159, .09, .139, "leaf" if i%2 else "leaf_light"))
        petals = [(0, 0, .022)]
        faces = []
        for j in range(10):
            a = tau*j/10 + i
            r = .129 if j%2 else .071
            petals.append((r*cos(a), r*sin(a), .021 if j%2 else 0))
            m = (j+1)%10 + 1
            faces.append((j+1, m, 0))
        parts.append(c.mesh(petals, faces, colors[(i+i//3)%4], (x, y, z)))
        parts.append(c.cone(.05, 0, .042, (x, y, z+.023), "flower_yellow", 4))
    return parts


RIDGES = (-.79, -.474, -.158, .158, .474, .79)


def field():
    parts = [c.box((1.9, 1.9, .035), (0, 0, .0175), "soil_dark"),
             c.box((1.82, 1.82, .024), (0, 0, .028), "soil")]
    rng = random.Random(55)
    for x in RIDGES:
        verts, faces = [], []
        for i in range(6):
            y = -.9 + 1.8*i/5
            top = min(.85, max(-.85, y))
            w = rng.uniform(.05, .084)
            verts.extend([(-.105, y, .04), (-w, top, .08),
                          (w, top, .08), (.105, y, .04)])
            if i:
                for j in range(i*4, i*4+3):
                    faces.append((j-4, j-3, j+1, j))
        faces.extend([(3, 2, 1, 0), (20, 21, 22, 23)])
        ridge = c.mesh(verts, faces, "soil_light", (x, 0, 0))
        ridge.data.materials.append(c.mat("#AE7949"))
        ridge.data.materials.append(c.mat("#85502D"))
        for face in ridge.data.polygons:
            face.material_index = (0, 1, 2)[face.index%3]
        parts.append(ridge)
    for x in RIDGES[:-1]:
        for y in (rng.uniform(-.8, 0), rng.uniform(0, .8)):
            parts.append(c.cone(.043, 0, .055, (x+.158, y, .0675), "soil_dark", 4))
    for x in (-.908, .908):
        for y in (-.908, .908):
            parts.append(c.box((.09, .09, .134), (x, y, .067), "wood_light"))
            parts.append(c.box((.104, .104, .038), (x, y, .092), "wood_dark"))
    return parts


def rows(count, rng):
    for x in RIDGES:
        for i in range(count):
            y = 1.8*((i+.5)/count-.5)
            yield x+rng.uniform(-.024, .024), y+rng.uniform(-.026, .026)


def sprout():
    parts = []
    rng = random.Random(11)
    for x, y in rows(7, rng):
        a = rng.uniform(-.1, 1.58) + rng.choice((0, math.pi))
        h = rng.uniform(.132, .177)
        parts.append(leaf((x, y, .07), a, .131, h, .116, "sprout"))
        parts.append(leaf((x, y, .07), a+3, .115, h*.825, .093, "wheat_green"))
    return parts


def wheat_mid():
    parts = []
    rng = random.Random(47)
    for x, y in rows(10, rng):
        a = rng.uniform(0, tau)
        for i in range(5):
            color = "corn_leaf" if i%2 else rng.choice(("wheat_green", "#BECB50"))
            reach, h = (.157, .286) if i%2 else (.107, .364)
            parts.append(leaf((x, y, .07), a+tau*i/5, reach,
                              h+rng.uniform(-.032, .032), .089, color))
    return parts


def wheat_ripe():
    parts = []
    rng = random.Random(73)
    for x, y in rows(8, rng):
        for side in (-1, 1):
            h = rng.uniform(.49, .711)
            verts, faces = [], []
            for k, (z, r) in enumerate([(0, .05), (h-.215, .028), (h-.16, .096),
                                        (h-.064, .074)]):
                for i in range(3):
                    a = tau*i/3 + y
                    verts.append((side*(.036+z*.081)+r*cos(a)+.025*(k==3), r*sin(a)+side*z*.105, z))
                    j, m = 3*k+i, 3*k+(i+1)%3
                    if k:
                        faces.append((j-3, m-3, m, j))
            verts.append((side*.085+.04, side*h*.105, h))
            faces.extend([(9, 10, 12), (10, 11, 12), (11, 9, 12)])
            ear = c.mesh(verts, faces, "roof_thatch_dark", (x, y, .07))
            ear.data.materials.append(c.mat(rng.choice(("#FF9B21", "#FFCE36", "#FFEC75"))))
            for p in list(ear.data.polygons)[3:]:
                p.material_index = 1
            ear.data.materials.append(c.mat("#FFE793"))
            for p in ear.data.polygons[-3:]:
                p.material_index = 2
            parts.append(ear)
        parts.append(leaf((x, y, .07), rng.uniform(-2, .6), .168, .385, .115, "wheat"))
    return parts


def carrot_mid():
    parts = []
    rng = random.Random(63)
    for x, y in rows(6, rng):
        a = rng.uniform(0, tau)
        for i in range(3):
            angle = a+i*tau/3
            h = rng.uniform(.12, .17)
            parts.append(leaf((x, y, .07), angle, .11, h, .054, "carrot_leaf"))
            base = (x+.05*cos(angle), y+.05*sin(angle), .07+h*.6)
            parts.append(leaf(base, angle+1, .085, h*.26, .046, "sprout"))
        parts.append(c.cone(.027, 0, .159, (x, y, .1495), "leaf_light", 4))
    return parts


def carrot_ripe():
    parts = []
    rng = random.Random(63)
    for x, y in rows(6, rng):
        a = rng.uniform(0, tau)
        verts = [(0, 0, .245)]
        faces = []
        for i in range(5):
            u = a+tau*i/5
            verts.extend([(.047*cos(u), .047*sin(u), .07),
                          (.126*cos(u), .126*sin(u), .203)])
            j, m = i*2+1, (i+1)%5*2+1
            faces.extend([(j, m, m+1, j+1), (j+1, m+1, 0)])
        parts.append(facets(c.mesh(verts, faces, "#F46819", (x, y, 0)), "#FFB338", 2))
        for i in range(3):
            angle = a+i*tau/3
            h = rng.uniform(.154, .195)
            parts.append(leaf((x, y, .212), angle, .133, h, .092, "carrot_leaf"))
            if i < 2:
                base = (x+.055*cos(angle), y+.055*sin(angle), .212+h*.6)
                parts.append(leaf(base, angle+1, .092, .06, .059, "leaf_light"))
    return parts


def corn_mid():
    parts = []
    rng = random.Random(116)
    for x, y in rows(5, rng):
        h = rng.uniform(.33, .39)
        parts.append(c.cone(.037, .019, h, (x, y, .07+h/2), "leaf_dark", 5))
        a = rng.uniform(.1, 1.45)
        for i in range(7):
            parts.append(leaf((x, y, .125+(h-.117)*i/6), a+i*3.04, .235-.017*i,
                              .065+.013*i, .112, "corn_leaf" if i<4 else "sprout",
                              arch=.082-.01*i))
        parts.append(leaf((x, y, h-.015), a+1.5, .048, .149, .081, "leaf_light"))
    return parts


def corn_ripe():
    parts = []
    rng = random.Random(95)
    for x, y in rows(4, rng):
        h = rng.uniform(.67, .854)
        parts.append(c.cone(.044, .018, h, (x, y, .07+h/2), "leaf_dark", 4))
        a = rng.uniform(.2, 1.3)
        for i in range(6):
            parts.append(leaf((x, y, .18+i*.077), 1.98 if i==4 else a+i*3.05,
                              .24-.012*i, .111,
                              .115, "corn_leaf" if i<4 else "sprout", arch=.069))
        cob = c.sphere(.098, (x+.102, y-.051, h-.116), "#FFB422", 1, (1, 1, 1.91))
        cob.rotation_euler = (.14, rng.uniform(.42, .59), 0)
        parts.append(facets(cob, "#FFE453", 3))
        for i in range(3):
            parts.append(leaf((x, y, h+.051), .73+i*math.pi, .079 if i<2 else .01,
                              .089 if i<2 else .135, .042, "roof_thatch"))
    return parts


def potato(ripe):
    parts = []
    for i,(x,y) in enumerate(rows(3, random.Random(21))):
        a = i*2.37
        z = .156 if ripe else .074
        for j in range(3 if ripe else 5):
            angle = a+j*tau/(3 if ripe else 5)
            parts.append(leaf((x,y,z), angle, .198, .084+.05*(j%2), .181,
                              ("leaf", "wheat_green", "leaf_light")[j%3], .091))
        if ripe:
            for dx,dy,r,tint in ((-.038,.057,.128,"#F3BC63"),(.054,-.093,.102,"#DDA04D")):
                parts.append(c.sphere(r, (x+dx,y+dy,.128), tint, scale=(1.13,1,.889)))
        else:
            parts.append(c.cone(.019,.014,.239,(x,y,.189),"leaf_dark",4))
            if i%3:
                parts.append(c.sphere(.062,(x,y,.313),"flower_purple" if i%2 else "flower_white",
                                      scale=(1,1,.76)))
    return parts


def sunflower(ripe):
    parts = []
    rng = random.Random(87)
    for i,x in enumerate((-.752,-.229,.229,.752)):
        for j in range(4):
            y = -.704+j*.457+.083*(i%2)
            z = (.912 if ripe else .493)+rng.uniform(-.134,.118)
            parts.append(c.cone(.039,.019,z-.07,(x,y,(z+.07)/2),"leaf_dark",3))
            for k in range(3 if ripe else 5):
                a = i+j*.672+k*2.61
                parts.append(leaf((x,y,.108+(z-.222)*k/(3 if ripe else 5)),a,
                                  .237,.105,.159,"leaf" if k%2 else "corn_leaf",.071))
            if not ripe:
                parts.append(c.sphere(.097,(x,y,z),"leaf_light",scale=(1,1,1.292)))
                continue
            # Tilt the flower towards the sun. The seed disk rises above the petals.
            verts = [(0,0,.056)]
            faces = []
            for k in range(8):
                a = k*tau/8
                for r,t,h in ((.113,a-.393,.038),(.219,a-.145,0),(.219,a+.145,0)):
                    verts.append((r*cos(t),r*sin(t),h))
                u,v = 1+k*3,1+(k+1)%8*3
                faces.extend([(u,u+1,u+2,v),(0,u,v)])
            for k in range(3):
                a = k*tau/3
                start = len(verts)
                verts.extend([(.056*cos(a)+.015*cos(t),.056*sin(a)+.015*sin(t),.053)
                              for t in (0,2.1,4.2)])
                faces.append((start,start+1,start+2))
            flower = c.mesh(verts,faces,"flower_yellow",(x,y,z))
            flower.data.materials.append(c.mat("hair_brown"))
            flower.data.materials.append(c.mat("#FFAC19"))
            for p in flower.data.polygons:
                if p.index<16:
                    p.material_index = 1 if p.index%2 else 2 if p.index%4 else 0
            flower.rotation_euler = (rng.uniform(.76,1.21),0,rng.uniform(.24,1.08))
            parts.append(flower)
            support = c.cone(.024,.083,.07,(x,y,z),"leaf_dark",4)
            support.rotation_euler = flower.rotation_euler
            parts.append(support)
    return parts


def strawberry(ripe):
    parts = []
    for i,(x,y) in enumerate(rows(4,random.Random(8))):
        a = i*2.4
        for j in range(3 if ripe else 4):
            parts.append(leaf((x,y,.074),a+tau*j/(3 if ripe else 4),.159,.102+.039*(j%2),.188,
                              "leaf" if j%2 else "hedge",.072))
        if ripe:
            # Pointed berry with a five-point calyx.
            verts = [(0,0,0),(0,0,.221)]
            faces = []
            for k in range(5):
                t = a+tau*k/5
                verts.extend([(.122*cos(t),.122*sin(t),.129),(.099*cos(t+.39),.099*sin(t+.39),.186)])
                u,v = 2+k*2,2+(k+1)%5*2
                faces.extend([(0,v,u),(u,v,v+1,u+1),(1,u+1,v+1)])
            for k in range(5):
                t = a+tau*k/5
                verts.append((.044*cos(t),.044*sin(t),.214))
                faces.append((12+k,3+k*2,12+(k+1)%5))
            berry = c.mesh(verts,faces,"#F33736" if i%3 else "#C9263E",(x+.032,y-.048,.088))
            berry.data.materials.append(c.mat("leaf_light"))
            for p in berry.data.polygons:
                if p.index>=15:
                    p.material_index = 1
            parts.append(berry)
        else:
            verts = [(0,0,.244)]
            for k in range(10):
                t = a+k*tau/10
                r = .046 if k%2 else .089
                verts.append((r*cos(t),r*sin(t),.254+.027*(k%2==0)))
            parts.append(c.mesh(verts,[(0,k+1,(k+1)%10+1) for k in range(10)],"flower_white",(x,y,0)))
            parts.append(c.cone(.036,0,.041,(x,y,.269),"flower_yellow",4))
    return parts


def cabbage(ripe):
    parts = []
    for i,(x,y) in enumerate(rows(4,random.Random(17))):
        a = i*2.41
        for k in range(3 if ripe else 5):
            parts.append(leaf((x,y,.073),a+tau*k/(3 if ripe else 5),.193 if ripe else .138,
                              .123 if ripe else .089,.231 if ripe else .151,
                              "#4E9352" if k%2 else "#68AC67",.019))
        if ripe:
            head = c.sphere(.156,(x,y,.213),"#A6D963",scale=(1,1,.941))
            head.rotation_euler.z = a
            head.data.materials.append(c.mat("#D5E880"))
            for p in head.data.polygons:
                if p.normal.z>.53:
                    p.material_index = 1
            parts.append(head)
    return parts


def pumpkin_leaf(loc, angle, color):
    verts = [(0, 0, 0), (.062, -.11, .058), (.156, -.096, .064), (.238, 0, .051),
             (.156, .096, .064), (.062, .11, .058), (.123, 0, .104), (.123, 0, .064)]
    faces = []
    for i in range(6):
        j = (i+1)%6
        faces.extend([(i, j, 6), (j, i, 7)])
    blade = c.mesh(verts, faces, color, loc)
    blade.rotation_euler.z = angle
    blade.data.materials.append(c.mat("#83BA41"))
    for i in (4, 6):
        blade.data.polygons[i].material_index = 1
    return blade


def pumpkin_patch():
    parts = []
    locations = []
    rng = random.Random(38)
    for i, x in enumerate(RIDGES):
        verts, faces = [], []
        for j in range(7):
            dx = rng.uniform(-.058, .058) if j%2 == 0 else 0
            y = .28*j-.84
            for k in range(4):
                a = tau*k/4
                verts.append((dx+.021*cos(a), y, .091+.021*sin(a)))
                if j:
                    m, n = j*4+k, j*4+(k+1)%4
                    faces.append((m-4, m, n, n-4))
            for side in (-1, 1) if j%2 == 0 else (1,):
                a = rng.uniform(-.72, .72) + (math.pi if side == -1 else 0)
                parts.append(pumpkin_leaf((x+dx, y, .092), a,
                                          rng.choice(("leaf", "vine", "leaf_dark"))))
        parts.append(c.mesh(verts, faces, "vine", (x, 0, 0)))
        for j in range(3):
            if (i//2+j)%2 == i%2:
                y = (j-1)*.56 + rng.uniform(-.06, .06)
                locations.append((x, y))
    return parts, locations


def pumpkin_mid():
    parts, locations = pumpkin_patch()
    for x, y in locations:
        parts.append(c.sphere(.099, (x, y, .15), "#CDDB56", 2, (1, 1, .808)))
        parts.append(c.cone(.025, .016, .063, (x, y, .247), "leaf_dark", 5))
    return parts


def pumpkin_ripe():
    parts, locations = pumpkin_patch()
    rng = random.Random(6)
    for x, y in locations:
        verts, faces = [], []
        for k, (radius, z) in enumerate([(.086, .07), (.145, .15), (.134, .238), (.076, .286)]):
            for i in range(18):
                a = tau*i/18
                r = radius*(.8 if i%3 == 0 else 1)
                verts.append((r*cos(a), r*sin(a), z-(.018 if i%3 == 0 and k>=2 else 0)))
                j, m = 18*k+i, 18*k+(i+1)%18
                if k:
                    faces.append((j-18, m-18, m, j))
                if k == 3:
                    faces.append((j, m, 72))
        verts.append((0, 0, .271))
        fruit = c.mesh(verts, faces, "pumpkin", (x, y, 0))
        fruit.data.materials.append(c.mat("pumpkin_dark"))
        for p in fruit.data.polygons:
            if p.vertices[0]%3 == 2:
                p.material_index = 1
        fruit.rotation_euler.z = rng.uniform(0, tau)
        fruit.scale.x = fruit.scale.y = rng.uniform(.93, 1.08)
        parts.append(fruit)
        parts.append(c.cone(.038, .021, .095, (x, y, .307), "leaf_dark", 5,
                            (0, rng.choice((-22, 22)), 30)))
    return parts


def duck():
    # A flat-bottomed hull with a raised tail. The waterline is z=0.
    verts, faces = [], []
    for j,(w,d,y,z) in enumerate(((.107,.159,.012,0),(.135,.207,.027,.079),(.081,.126,.014,.147))):
        for i in range(8):
            a = tau*i/8
            verts.append((w*cos(a),y+d*sin(a),z+(.053 if i==2 and j else 0)))
            if j:
                u,v = j*8+i,j*8+(i+1)%8
                faces.append((u-8,v-8,v,u))
    faces.append(tuple(range(16,24)))
    parts = [c.mesh(verts,faces,"#C9BCA6"),
             c.sphere(.104,(0,-.108,.118),"#8D4B2D",scale=(1,.863,.894)),
             c.cylinder(.081,.039,(0,-.118,.188),"flower_white",6),
             c.sphere(.109,(0,-.119,.254),"#176950",scale=(.977,1.04,1)),
             c.cone(.044,.068,.101,(0,-.243,.231),"gold",6,(90,0,0))]
    parts[-1].scale.y = .392
    head_parts = parts[3:]
    for s in (-1,1):
        parts.append(c.sphere(.084,(s*.079,.046,.107),"#84694F",scale=(.621,1.72,.693)))
        parts.append(c.cone(.018,0,.016,(s*.064,-.197,.273),"black",5,(90,0,0)))
        parts.append(c.box((.033,.086,.029),(s*.117,.101,.137),"roof_blue",(8,0,s*12)))
        head_parts.append(parts[-2])
    c.moving("head", (0,-.118,.188), (1,0,0), head_parts)
    return parts


def lily_pads():
    parts = []
    for i,(x,y,r) in enumerate(((-.191,.138,.239),(.198,.241,.157),(.188,-.126,.206),
                                (-.122,-.255,.114),(.384,-.318,.083))):
        # Open sector and a shallow crease from the notch to the centre.
        verts = [(0,0,.006)]
        for j in range(12):
            a = tau*j/12+i*2.177
            verts.append((r*cos(a),r*sin(a),.013+.006*sin(3*a)))
        pad = c.mesh(verts,[(0,j,j+1) for j in range(1,12)],"leaf" if i%2 else "#428852",(x,y,0))
        pad.data.materials.append(c.mat("#76B94E"))
        for p in pad.data.polygons:
            if p.index in (0,1,10):
                p.material_index = 1
        parts.append(pad)
    for x,y,r in ((-.184,.139,.139),(.219,-.171,.096)):
        for i in range(10):
            parts.append(leaf((x,y,.012),i*tau/10,r*(.604 if i%2 else 1),r*(.832 if i%2 else .471),
                              r*.711,"#FFE6E8" if i%2 else "flower_pink",-.023))
        parts.append(c.sphere(r*.338,(x,y,.012+r*.411),"flower_yellow"))
    return parts


def reeds():
    parts = []
    for i in range(6):
        a = i*2.39
        x,y = (.238*cos(a),.193*sin(a)) if i else (0,0)
        h = .451+.189*sin(a*2)
        parts.append(c.cone(.022,.012,h+.139,(x,y,(h+.139)/2),"leaf_dark",4))
        parts.append(c.cylinder(.043,.181,(x,y,h),"#944F29",6))
        for k in range(4):
            t = a+k*1.59
            parts.append(leaf((x,y,0),t,.194+.082*sin(t),.337+.166*cos(t+i),.082,
                              ("leaf","leaf_light","corn_leaf","wheat_green")[k],.094))
    return parts


def dog():
    coat, ears, cream = "#DD9046", "#934620", "flower_white"
    parts = [c.sphere(.142,(0,.015,.198),coat,scale=(.875,1.383,.894)),
             c.bevel(c.box((.246,.213,.216),(0,-.164,.294),coat),.219),
             c.cylinder(.131,.053,(0,-.051,.219),"#257E80",6,(90,0,0)),
             c.sphere(.076,(0,-.262,.267),cream,scale=(1.132,.929,.771)),
             c.cone(.037,.031,.039,(0,-.325,.281),"black",5,(90,0,0)),
             c.cone(.051,.043,.189,(0,.213,.284),coat,5,(-41,0,0)),
             c.cone(.044,.018,.093,(0,.296,.398),cream,4,(-23,0,0))]
    head_parts = [parts[1], parts[3], parts[4]]
    for s in (-1,1):
        for y in (-.097,.123):
            parts.append(c.box((.061,.076,.16),(s*.069,y,.119),coat))
            parts.append(c.box((.074,.096,.056),(s*.069,y-.008,.028),cream))
        ear = c.sphere(.091,(s*.131,-.144,.289),ears,scale=(.499,.818,1.228))
        ear.rotation_euler.y = -s*.26
        parts.append(ear)
        parts.append(c.cone(.021,0,.018,(s*.056,-.269,.322),"black",5,(90,0,0)))
        head_parts.extend(parts[-2:])
    c.moving("head", (0,-.075,.24), (1,0,0), head_parts)
    return parts


def cat():
    coat, bib = "#484455", "flower_white"
    parts = [c.sphere(.114,(0,.014,.174),coat,scale=(.844,1.437,.886)),
             c.bevel(c.box((.203,.174,.157),(0,-.126,.259),coat),.188),
             c.sphere(.074,(0,-.119,.166),bib,scale=(.842,.944,1.042)),
             c.cone(.016,0,.017,(0,-.243,.238),"flower_pink",4,(90,0,0)),
             c.cone(.026,.031,.117,(0,.191,.217),coat,5,(-51,0,0)),
             c.cone(.031,.029,.169,(0,.238,.328),coat,5,(0,12,0)),
             c.cone(.031,.021,.081,(.045,.223,.427),bib,5,(31,44,0))]
    head_parts = [parts[1], parts[3]]
    for s in (-1,1):
        for y in (-.081,.104):
            parts.append(c.cone(.025,.034,.145,(s*.054,y,.073),coat,4,(0,0,45)))
            parts.append(c.box((.052,.064,.038),(s*.054,y-.006,.019),bib))
        parts.extend([c.cone(.069,0,.124,(s*.069,-.131,.351),coat,4,(0,s*11,45)),
                      c.mesh([(-.028,0,0),(.028,0,0),(s*.009,.02,.053)],[(0,1,2)],"#F29498",
                             (s*.073,-.169,.33)),
                      c.mesh([(.024*cos(i*tau/6),0,.026*sin(i*tau/6)) for i in range(6)],
                             [tuple(range(6))],"#BADF67",(s*.049,-.215,.274)),
                      c.mesh([(-.008,0,-.017),(.008,0,-.017),(.008,0,.017),(-.008,0,.017)],
                             [(0,1,2,3)],"black",(s*.049,-.217,.274)),
                      c.sphere(.026,(s*.018,-.215,.231),bib,scale=(1.218,1,.855))])
        head_parts.extend(parts[-5:])
    c.moving("head", (0,-.065,.21), (1,0,0), head_parts)
    return parts


def chicken(brown=False):
    body, head, wing, tail = (("#A44624", "#E29747", "#C9662C", "#42302B") if brown
                              else ("flower_white", "white", "plaster", "plaster_warm"))
    parts = [c.sphere(.082, (0, .006, .114), body, scale=(.94, 1.18, .93)),
             c.sphere(.063, (0, -.066, .176), head),
             c.cone(.031, 0, .052, (0, -.139, .162), "carrot", 4, (90, 0, 45)),
             c.sphere(.022, (0, -.114, .136), "cloth_red", scale=(1, .62, 1.4))]
    for i in range(3):
        parts.append(c.sphere(.024, (0, -.096+.027*i, .229+.011*(i==1)), "flower_red",
                              scale=(.7, 1, 1.28)))
    head_parts = parts[1:]
    for s in (-1, 1):
        parts.extend([c.cylinder(.012, .06, (s*.028, 0, .038), "roof_orange", 4),
                      c.box((.029, .056, .017), (s*.028, -.012, .0085), "carrot"),
                      c.sphere(.012, (s*.042, -.105, .187), "black"),
                      c.sphere(.05, (s*.06, .022, .124), wing, scale=(.54, 1.29, .84)),
                      c.cone(.019, .036, .107, (s*.02, .089, .159), tail, 5,
                             (-39, s*15, 0))])
        head_parts.append(parts[-3])
    for part in parts:
        part.location *= .85
        part.scale *= .85
    c.moving("head", (0,-.036,.125), (1,0,0), head_parts)
    return parts


def sheep(black=False):
    wool = "#423D49" if black else "flower_white"
    face = "#B08368" if black else "hair_dark"
    parts = [c.sphere(.161, (0, 0, .212), wool, scale=(1, 1.21, .98)),
             c.bevel(c.box((.173, .159, .166), (0, -.18, .242), face), .26),
             c.sphere(.093, (0, -.166, .333), wool, scale=(1.19, 1, .72)),
             c.sphere(.063, (0, .181, .217), wool if black else "plaster")]
    head_parts = parts[1:3]
    for s in (-1, 1):
        for y in (-.091, .091):
            parts.append(c.cone(.028, .039, .144, (s*.071, y, .072), "hair_dark", 4))
            parts.append(c.sphere(.086, (s*.095, y*.8, .232), "#504855" if black else "cloth_white"))
        parts.append(c.cone(.036, .014, .105, (s*.116, -.163, .277), "hair_brown", 4, (0, s*104, 0)))
        parts.append(c.cylinder(.019, .009, (s*.042, -.26, .254), "white", 4, (90, 0, 0)))
        parts.append(c.cone(.014, 0, .012, (s*.044, -.27, .255), "black", 4, (90, 0, 0)))
        head_parts.extend(parts[-3:])
    c.moving("head", (0,-.123,.24), (1,0,0), head_parts)
    return parts


def cow(chestnut=False):
    cream = "flower_white"
    spot = "#B5542C" if chestnut else "#58372B"
    # Colour the hide directly on the barrel, so patches wrap around the flanks.
    verts, faces = [], []
    for j, (y, r) in enumerate([(-.234, .65), (-.14, 1), (.015, 1.05), (.165, 1), (.244, .71)]):
        for i in range(8):
            a = tau*(i+.5)/8
            verts.append((.17*r*cos(a), y, .276+.163*r*sin(a)))
            if j:
                u, v = j*8+i, j*8+(i+1)%8
                faces.append((u-8, u, v, v-8))
    faces.extend([tuple(range(8)), tuple(reversed(range(32, 40)))])
    hide = c.mesh(verts, faces, cream)
    hide.data.materials.append(c.mat(spot))
    patches = (0, 1, 2, 3, 4, 7, 16, 17, 18, 19, 20, 23, 24, 25, 26, 27, 28, 31, 33) if chestnut else (
        0, 1, 3, 4, 7, 8, 9, 10, 19, 22, 23, 24, 30, 31, 33)
    for p in hide.data.polygons:
        if p.index in patches:
            p.material_index = 1
    parts = [hide, c.bevel(c.box((.236, .208, .224), (0, -.249, .348), spot), .23),
             c.bevel(c.box((.211, .128, .121), (0, -.342, .292), "#F19A89"), .24),
             c.mesh([(-.06, -.355, .41), (0, -.355, .344), (.06, -.355, .41)], [(0, 1, 2)], cream),
             c.cylinder(.018, .195, (0, .261, .233), spot, 4, (-13, 0, 0)),
             c.cone(.034, .012, .078, (0, .282, .136), "hair_dark", 4)]
    head_parts = parts[1:4]
    for s in (-1, 1):
        for y in (-.146, .146):
            parts.append(c.cone(.045, .059, .216, (s*.098, y, .108), cream, 4, (0, 0, 45)))
        parts.extend([c.cone(.027, 0, .099, (s*.089, -.238, .483), "plaster_warm", 4, (0, 21*s, 0)),
                      c.cone(.021, .047, .1, (s*.141, -.233, .403), spot, 4, (0, s*79, 0)),
                      c.cone(.023, 0, .019, (s*.065, -.36, .385), "black", 4, (90, 0, 0)),
                      c.cone(.015, 0, .009, (s*.051, -.409, .304), "hair_brown", 4, (90, 0, 0))])
        head_parts.extend(parts[-4:])
    c.moving("head", (0,-.18,.336), (1,0,0), head_parts)
    return parts


def citizen_body(skirt=False):
    parts = [c.cone(.101, .081, .152, (0, 0, .193), "white", 8),
             c.cylinder(.102, .027, (0, 0, .15), "hair_dark", 8),
             c.box((.039, .025, .034), (0, -.098, .15), "white"),
             c.cylinder(.066, .037, (0, 0, .272), "white", 8)]
    if skirt:
        parts.extend([c.cone(.203, .096, .131, (0, 0, .0865), "white", 9),
                      c.cone(.207, .194, .016, (0, 0, .026), "hair_dark", 9)])
    for s in (-1, 1):
        if not skirt:
            parts.append(c.box((.062, .071, .103), (.045*s, 0, .089), "white"))
        shoe = c.box((.087, .116, .057), (.045*s, -.009, .0285), "hair_dark")
        parts.append(shoe if skirt else c.bevel(shoe, .121))
        parts.append(c.cylinder(.043, .102, (.102*s, -.006, .212), "white", 7,
                                (-10, -s*23, 0)))
    return parts


CHILD_SCALE = .68


def child_body():
    parts = citizen_body()
    for obj in parts:
        obj.location *= CHILD_SCALE
        obj.scale *= CHILD_SCALE
    return parts


def citizen_head(style=1, hands=True):
    skin = ("skin", "#975738", "#D99665", "#AD633F", "skin", "#DB9162",
            "#C28158", "#F0B889", "#E9AF88", "#814429")[style-1]
    parts = [c.bevel(c.box((.216, .19, .173), (0, -.009, .36), skin), .204)]
    if style == 2:
        parts.extend([c.bevel(c.box((.237, .193, .185), (0, .038, .372), "hair_dark"), .23),
                      c.sphere(.102, (0, .065, .495), "hair_dark"),
                      c.cylinder(.083, .029, (0, .055, .455), "cloth_red", 6),
                      c.sphere(.062, (-.042, -.082, .415), "hair_dark", 1, (1.35, .79, .86)),
                      c.sphere(.059, (.064, -.075, .402), "hair_dark")])
    elif style == 3:
        parts.extend([c.cone(.169, .122, .038, (0, 0, .449), "roof_thatch", 10),
                      c.cone(.113, .097, .082, (0, 0, .498), "#F4CB72", 8),
                      c.cylinder(.116, .031, (0, 0, .479), "pine", 8),
                      c.cone(.112, .124, .134, (0, .039, .375), "#9D4827", 8)])
    elif style == 4:  # Wide harvest hat with a scarlet ribbon.
        parts.extend([c.cone(.118, .127, .139, (0, .039, .375), "hair_dark", 7),
                      c.cone(.206, .128, .036, (0, .012, .452), "roof_thatch", 10, (-9, 0, 0)),
                      c.cone(.131, .095, .108, (0, 0, .511), "#FFD575", 8),
                      c.cylinder(.135, .039, (0, 0, .479), "roof_red_dark", 8),
                      c.box((.048, .124, .029), (.125, .058, .464), "cloth_red", (0, 0, 25))])
    elif style == 5:  # Gathered baker's cap.
        parts.extend([c.cone(.113, .126, .134, (0, .04, .375), "hair_brown", 6),
                      c.cone(.128, .143, .084, (0, 0, .457), "cloth_white", 7)])
        for x, y in ((-.063, 0), (.063, 0), (0, -.062), (0, .062)):
            parts.append(c.sphere(.113, (x, y, .527), "white", 1, (1, 1, .73)))
    elif style == 6:  # Brass-rimmed goggles pushed up onto a cap.
        parts.extend([c.cone(.11, .115, .135, (0, .039, .372), "hair_dark", 5),
                      c.cone(.147, .108, .088, (0, .006, .451), "#246E6C", 8),
                      c.box((.206, .074, .021), (0, -.113, .425), "pine")])
        for s in (-1, 1):
            parts.extend([c.cylinder(.059, .046, (s*.059, -.11, .468), "gold", 6, (71, 0, 0)),
                          c.cylinder(.042, .025, (s*.059, -.135, .478), "window_dark", 5, (71, 0, 0))])
    elif style == 7:  # Silver temples, moustache and round wire frames.
        parts.extend([c.sphere(.144, (0, .05, .37), "#C9CDD0", 1, (1.125, .887, .906)),
                      c.sphere(.05, (0, -.104, .306), "cloth_white", 1, (1.29, .49, .44)),
                      c.box((.032, .013, .01), (0, -.117, .357), "hair_brown")])
        for s in (-1, 1):
            parts.append(c.sphere(.059, (s*.084, -.023, .415), "#E0E1DF", 1, (.87, 1.35, .91)))
            verts = [(s*.045+r*cos(i*tau/7), -.117, .356+r*sin(i*tau/7))
                     for r in (.029, .041) for i in range(7)]
            parts.append(c.mesh(verts, [(i, i+7, (i+1)%7+7, (i+1)%7) for i in range(7)], "hair_dark"))
    elif style == 8:  # Two tied bunches.
        parts.extend([c.cone(.154, .127, .093, (0, .002, .437), "#A54A24", 8),
                      c.sphere(.067, (-.025, -.098, .422), "#C05B28", 1, (1.42, .8, .73))])
        for s in (-1, 1):
            parts.append(c.sphere(.046, (s*.109, .039, .452), "cloth_red"))
            parts.append(c.sphere(.073, (s*.159, .066, .467), "#BB5426", 1, (.91, .91, 1.24)))
    elif style == 9:  # Honey-blond side braid.
        parts.extend([c.sphere(.148, (0, .037, .383), "#CA883A", 1, (1.09, .91, .915)),
                      c.sphere(.094, (0, -.045, .441), "#F1BC60", 1, (1.47, 1, .735))])
        for i in range(3):
            parts.append(c.sphere(.055-i*.005, (.121+.014*(i%2), -.034, .386-i*.06), "#EAA952"))
        parts.append(c.box((.089, .063, .035), (.134, -.034, .231), "cloth_blue", (0, 12, 0)))
    elif style == 10:  # High curls over a teal headband.
        parts.append(c.cylinder(.142, .061, (0, .004, .41), "#31A198", 8))
        for i in range(5):
            a = i*tau/5
            parts.append(c.sphere(.09, (.079*cos(a), .014+.077*sin(a), .482+.019*sin(a)),
                                  "#462B31" if i%2 else "#39262F"))
    else:
        parts.extend([c.bevel(c.box((.238, .222, .085), (0, 0, .425), "hair_brown"), .21),
                      c.bevel(c.box((.224, .133, .145), (0, .044, .375), "hair_brown"), .17),
                      c.sphere(.056, (-.023, -.087, .402), "hair_brown", 1, (1.35, .74, .78)),
                      c.sphere(.055, (.054, -.083, .41), "hair_brown", 1, (1, .78, .84))])
        parts[-1].rotation_euler.y = .45
        parts[-2].rotation_euler.y = -.19
    for s in (-1, 1):
        if hands:
            parts.append(c.sphere(.037, (s*.127, -.02, .146), skin))
        parts.append(c.sphere(.029, (s*.105, -.038, .339), skin))
        parts.append(c.sphere(.016, (s*.042, -.105, .346), "black", 1, (1, .8, 1.28)))
    if style == 8:
        # Hands follow the smaller sleeves. Keep the head large relative to the body.
        for obj in parts:
            hand = obj.location.z < .2
            size = CHILD_SCALE if hand else .84
            obj.scale *= size
            obj.location *= size
            obj.location.z += .274*(CHILD_SCALE-size)
    return parts


def bramble(black=False, far=False):
    greens = ("#153F3D", "#75AD48") if black else ("#154237", "#90B941")
    berries = ("#29203E", "#494079", "#B13952") if black else ("#243065", "#5359AC", "#E13946")
    if far:
        return [clump(0, 0, .28, .48, .36, greens, .46, 7, True),
                clump(.26, -.19, .22, .24, .21, greens, .46, 5, True),
                c.cone(.095, .04, .105, (.19, -.24, .5), berries[0], 4),
                c.cone(.087, .04, .1, (-.21, -.14, .52), berries[2], 4)]
    result = [clump(-.056, .024, .36, .32, .33, greens, .58, 7)]
    for i in range(6):
        a = i*tau/6 + (.68 if black else .22)
        x, y = cos(a), sin(a)
        z = .23 + .074*(i % 2)
        result.append(clump(.26*x, .26*y, z, .218, .227, greens, .36+.08*(i%2), 5))
        result.append(leaf((.29*x,.29*y,z+.145), a+.55, .166,.121,.113,"leaf"))
        result.append(leaf((.29*x,.29*y,z+.145), a-.55, .173,.081,.123,"leaf_light"))
        for j in range(3):
            u = .05*(j-1)
            r = .425 if j == 1 else .393
            color = berries[2 if i%3 == 1 and j != 1 else (i+j)%2]
            result.append(c.sphere(.066,(r*x-u*y,r*y+u*x,z+(.039 if j == 1 else .131)),color))
    result.append(sprig(result[0], .6))
    for i in range(3):
        a = i*tau/3
        result.append(c.sphere(.066,(.13+.058*cos(a),-.11+.058*sin(a),.604),berries[i]))
    return result


def ledge(x, y, radius, depth, height, angle, far=False):
    # Each dark seam cuts back into the same split, slanting slab.
    n = 5 if far else 7
    levels = [(0,1),(.94,.72)] if far else [
        (0,1),(.45,.93),(.51,.8),(.55,.93),(.89,.83),(1,.65)]
    verts, faces = [], []
    for k,(t,r) in enumerate(levels):
        for i in range(n):
            a = i*tau/n+angle
            w = r*(1+.105*sin(3*a+angle))
            verts.append((radius*(w*cos(a)-.09*t),depth*(w*sin(a)+.07*t),
                          height*t*(1+.095*cos(a+.5)+.04*sin(2*a))))
            if k:
                u, v = k*n+i, k*n+(i+1)%n
                faces.append((u-n,v-n,v,u))
    faces.append(tuple(range(len(verts)-n,len(verts))))
    rock = c.mesh(verts,faces,"#898797",(x,y,0))
    for color in ("#686879","#ABA8AA","#C7C2B4","#787885"):
        rock.data.materials.append(c.mat(color))
    for p in rock.data.polygons:
        k = p.index//n
        p.material_index = (3 if p.index == len(faces)-1 else 1 if k in (1,2)
                            else 2 if k == 4 else 4 if p.index%3 == 1 else 0)
    return rock


def outcrop(style, far=False):
    slabs = [
        [(-.24,.21,.66,.65,1.31),(.39,.24,.49,.52,.86),(-.17,-.44,.56,.4,.55),(.55,-.39,.31,.33,.32)],
        [(.21,.19,.54,.61,1.36),(-.4,.18,.44,.63,1.03),(.38,-.38,.42,.41,.69),(-.32,-.47,.51,.36,.4)],
        [(-.31,-.14,.52,.66,1.14),(.13,.34,.56,.48,1.19),(.43,-.24,.47,.52,.78),(-.51,.45,.31,.33,.45)],
    ][style-1]
    result = [ledge(*s, style*.7+i, far) for i,s in enumerate(slabs)]
    if far:
        return result
    for i,(x,y,r,d,h) in enumerate(slabs[1:]):
        if style == 3 and i == 2:
            continue
        result.append(clump(x-.05,y+.04,h*.99,r*.56,.109,("#507143","#ACBA51"),.59,5))
        for j in range(3):
            result.append(leaf((x+.07,y,h+.052), j*2.2+i,.14,.23-.038*j,.075,"wheat_green"))
    for i,(x,y) in enumerate(((-.68,-.56),(.08,-.76),(.74,-.16),(.69,.57))):
        result.append(c.sphere(.146,(x,y,.103),"stone" if i%2 else "stone_dark",scale=(1.21,1,.7)))
    return result


def river_reeds():
    result = []
    for i in range(7):
        a = i*2.4
        x,y = .103*cos(a),.103*sin(a)
        result.append(leaf((x,y,0),a,.17,.36+.105*sin(i),.086,"wheat_green" if i%2 else "leaf"))
        if i < 3:
            h = .52+.09*cos(2*i)
            result.append(c.cylinder(.014,h,(x,y,h/2),"leaf_dark",4))
            result.append(c.cylinder(.036,.156,(x,y,h),"#8E4C31",5))
    return result


def river_rocks():
    return [ledge(-.12,.04,.24,.195,.147,.62,True), ledge(.18,-.13,.16,.132,.108,.26,True),
            ledge(.22,.17,.121,.105,.086,.78,True)]


def swallow():
    # Blue mantle, warm throat and a split tail. Wing roots hinge just outside the breast.
    ink, blue, sky = "#172947", "#2C5294", "#5599C7"
    parts = [
        c.sphere(.103, (0, .008, .117), blue, 2, (.88, 1.87, .83)),
        c.sphere(.089, (0, -.053, .081), "#FFF0C4", scale=(.98, 1.44, .82)),
        c.sphere(.082, (0, -.144, .166), ink, 2, (1, 1.03, .97)),
        c.sphere(.065, (0, -.19, .13), "#FF8343", scale=(1.08, .75, .92)),
        c.cone(.047, .003, .102, (0, -.252, .163), "#F2AC36", 5, (90, 0, 0)),
    ]
    for side in (-1, 1):
        parts.extend([
            c.sphere(.027, (side*.067, -.187, .189), "#FFF4D6"),
            c.sphere(.019, (side*.077, -.198, .193), "#101328"),
        ])
        # The pale coverts follow the leading edge above the long outer flight feathers.
        def feathers(points, faces, color):
            return c.mesh([(side*x, y, z) for x, y, z in points],
                          [f if side == 1 else f[::-1] for f in faces], color)
        parts.append(feathers([(.05,-.10,.15),(.23,-.12,.193),(.38,-.065,.174),(.54,.092,.137),
                               (.39,.064,.15),(.426,.115,.145),(.30,.08,.158),(.324,.12,.15),
                               (.178,.076,.139),(.07,.098,.126),(.22,-.012,.20)],
                              [(10,i,(i+1)%10) for i in range(10)], ink))
        parts.append(feathers([(.05,-.10,.154),(.23,-.12,.197),(.38,-.065,.178),(.295,.023,.19),
                               (.17,.04,.19),(.065,.035,.171),(.22,-.012,.208)],
                              [(6,i,(i+1)%6) for i in range(6)], blue))
        parts.append(feathers([(.10,-.09,.187),(.23,-.114,.209),(.32,-.079,.207),(.205,-.045,.218)],
                              [(0,1,2,3)], sky))
        parts.append(feathers([(0,.12,.11),(.056,.105,.108),(.138,.362,.128),(.018,.246,.122),(0,.216,.121)],
                              [(0,1,2,3),(0,3,4)], ink))
    return parts


def pond_fish():
    # Model faces -Y (+Z in the game). Light scales accept a different tint for each species.
    parts = []
    rings = []
    for y, width, height in [(-.35,.024,.029),(-.274,.093,.085),(-.156,.126,.118),(-.095,.125,.115),
                             (-.004,.111,.105),(.062,.087,.084),
                             (.19,.031,.04),(.228,.026,.03)]:
        rings.append([(width*cos(i*tau/8), y, .126 + height*sin(i*tau/8)) for i in range(8)])
    for i, (a,b) in enumerate(zip(rings,rings[1:])):
        # Deeper blue bands on the back are picked up by the perch and koi shader.
        for indices, color in [((0,3), "#B9E6E6"), ((1,2), "#386C85" if i in (2,4) else "#4F8999"),
                               ((4,5,6,7), "#F8EBD1")]:
            parts.append(c.mesh(a+b, [(j,j+8,(j+1)%8+8,(j+1)%8) for j in indices], color))
    parts.extend([c.mesh(rings[0],[tuple(range(8))],"#E9A257"),
                  c.mesh(rings[-1],[tuple(reversed(range(8)))],"#408797")])
    for side in (-1, 1):
        parts.extend([
            c.sphere(.028, (side*.084,-.245,.18), "#FFECBB"),
            c.sphere(.020, (side*.093,-.25,.193), "#112235"),
            c.mesh([(side*x,y,z) for x,y,z in [(.084,-.15,.126),(.186,-.065,.114),(.216,.025,.104),
                                                (.153,.009,.097),(.068,-.043,.09)]],
                   [(0,1,2,3),(0,3,4)], "#FF9246"),
            c.mesh([(side*x,y,z) for x,y,z in [(0,.18,.147),(.034,.189,.134),(.147,.367,.132),
                                                (.074,.337,.151),(0,.286,.148)]],
                   [(0,1,2,3),(0,3,4)], "#EF6D42"),
            c.mesh([(side*.032,.21,.149),(side*.124,.35,.14),(side*.065,.313,.158)],
                   [(0,1,2)], "#FFCA65"),
        ])
    parts.append(c.mesh([(0,-.108,.228),(0,.032,.305),(0,.098,.195),(0,.069,.175)],
                        [(0,1,2,3)], "#257384"))
    return parts


def rowing_boat():
    # Bow to -Y, the rower faces the squared stern. Raised ends and a cream gunwale.
    outline = [(0,-.326),(.115,-.222),(.154,-.048),(.138,.185),(.092,.283),
               (-.092,.283),(-.138,.185),(-.154,-.048),(-.115,-.222)]
    rings = [[(x*r,y*r,z+.039*(y/.326)**4) for x,y in outline]
             for r,z in ((.76,0),(.98,.077),(1,.108),(.89,.11),(.74,.042))]
    parts = [c.mesh(rings[-1],[tuple(range(9))],"wood_dark")]
    for a,b,col in zip(rings,rings[1:],("#A64B30","#178181","plaster","wood")):
        parts.append(c.mesh(a+b,[(i,(i+1)%9,(i+1)%9+9,i+9) for i in range(9)],col))
    for y in (-.164,.018):
        parts.append(c.box((.238,.052,.016),(0,y,.092),"wood_light"))
    parts.append(c.cone(.065,.057,.103,(0,0,.152),"cloth_red",7))
    head = citizen_head(3, hands=False)
    for obj in head:
        obj.rotation_euler.z += math.pi
        obj.scale *= .65
        obj.location = Vector((0,0,.017)) + Vector(
            (-obj.location.x,-obj.location.y,obj.location.z))*.65
    for s in (-1,1):
        parts.extend([c.cylinder(.027,.089,(.059*s,.037,.166),"cloth_white",6,(-66,0,0)),
                      c.sphere(.026,(.06*s,.085,.15),"#D99665"),
                      c.cylinder(.011,.255,(.169*s,.053,.103),"wood_light",5,(0,110*s,-16*s)),
                      c.box((.116,.048,.015),(.315*s,.012,.048),"roof_orange",(0,20*s,-16*s))])
    return parts+head


def swimmer():
    head = citizen_head(2, hands=False)
    for obj in head:
        obj.location.z -= .226
        obj.location *= .81
        obj.scale *= .81
    shoulders = c.cone(.135,.067,.062,(0,0,.031),"#975738",8)
    shoulders.scale.y = .62
    return head+[shoulders]


def floating_lantern():
    parts = [leaf((0,0,.015),i*tau/5,.155,.028,.127,"leaf" if i%2 else "pine_light")
             for i in range(5)]
    parts.extend([c.cone(.073,.084,.118,(0,0,.096),"#FFD46B",6),
                  c.cylinder(.08,.019,(0,0,.04),"roof_red",6),
                  c.cylinder(.088,.014,(0,0,.159),"roof_red",6),
                  c.cylinder(.066,.006,(0,0,.167),"#FFDE86",6)])
    return parts


def cut_end(r, loc, rot=(0, 0, 0)):
    parts = []
    for i, (scale, color) in enumerate(((.89, "#FFD48C"), (.64, "#C28044"), (.51, "#F2AC61"), (.19, "#CF8345"))):
        ring = [(r*scale*cos(j*tau/9), r*scale*sin(j*tau/9), .002*(i+1)) for j in range(9)]
        disc = c.mesh(ring, [tuple(range(9))], color, loc)
        disc.rotation_euler = rot
        parts.append(disc)
    return parts


def stump(r=.153, h=.233, bark="#925937"):
    parts = [c.cone(r*1.47, r, h*.55, (0, 0, h*.275), bark, 9),
             c.cylinder(r, h*.48, (0, 0, h*.76), bark, 9)]
    parts.extend(cut_end(r, (0, 0, h)))
    for i in range(5):
        a = i*tau/5+.28
        root = c.cone(r*.46, r*.11, r*1.36, (r*1.34*cos(a), r*1.34*sin(a), r*.51),
                      bark, 5, (0, -48, math.degrees(a)))
        root.location.z = -min((root.rotation_euler.to_matrix() @ v.co).z for v in root.data.vertices)
        parts.append(root)
    if bark == "#F5EDD6":
        for i in range(4):
            a = (i-2)*.69
            parts.append(c.box((.075, .014, .018), (r*sin(a), -r*cos(a), h*(.63+.21*(i%2))),
                               "#503F39", (0, 0, math.degrees(a))))
    for i in range(4):
        parts.append(leaf((-r, -r, 0), 2.1+i*.92, .121, .091+.033*i, .067, "leaf" if i%2 else "leaf_light"))
    return parts


def felled_log():
    log = facets(c.cylinder(.142, .91, (0, 0, .142), "#925937", 10, (0, 90, 0)), "#754427", 3)
    parts = [log, *cut_end(.142, (.455, 0, .142), (0, math.pi/2, 0)),
             *cut_end(.142, (-.455, 0, .142), (0, -math.pi/2, 0))]
    for x, a in ((-.232, 39), (.145, -63)):
        parts.append(c.cone(.069, .041, .15, (x, -.158*sin(math.radians(a)), .142+.158*cos(math.radians(a))),
                            "#895032", 7, (a, 0, 0)))
    return parts


def sapling():
    parts = trunk(.543, .046, .042)
    colors = ("#286841", "#B0E949")
    for s in (-1, 1):
        parts.append(c.cone(.022, .013, .23, (s*.074, 0, .353), "trunk", 5, (0, 46*s, 0)))
        parts.append(clump(s*.145, 0, .455+s*.032, .139, .132, colors, .49, 6))
    parts.append(clump(.014, 0, .609, .18, .202, colors, .58, 7))
    parts.append(sprig(parts[-1], .52))
    return parts


def rubble():
    parts = []
    for i in range(9):
        a = i*2.4
        r = .188-.013*i
        parts.append(c.sphere(r, (.043*i*cos(a), .043*i*sin(a), r*.64),
                              ("#8896A4", "stone_light", "stone_dark")[i%3], scale=(1, .81, .64)))
    return parts


def dirt_mound(second=False):
    # Slumped heaps with a broken crest and loose clods at the toe.
    parts = []
    heaps = [(-.11, .04, .33, .256), (.167, -.048, .244, .159)] if second else [
        (.036, .018, .39, .323), (-.236, -.119, .176, .127)]
    for x, y, r, h in heaps:
        verts = []
        for k, scale in enumerate((1, .66, .31)):
            for i in range(8):
                a = tau*i/8+.23*k
                radius = scale*r*(1+.103*sin(7*a+x))
                verts.append((x+radius*cos(a)-.027*k, y+radius*.8*sin(a),
                              h*k*(.454+.053*cos(3*a))))
        faces = []
        for i in range(16):
            j = i+1 if i%8 != 7 else i-7
            faces.append((i, j, j+8, i+8))
        faces.append(tuple(range(16, 24)))
        parts.append(facets(c.mesh(verts, faces, "soil"), "#AB7041", 4))
    for i in range(3):
        a = 2.42*i+(.32 if second else -.83)
        r = .082-.014*i
        parts.append(c.sphere(r, (.39*cos(a), .327*sin(a), .62*r),
                              ("soil_light", "soil_dark", "#C58C57")[i], scale=(1, .83, .62)))
    return parts


def chipped(style):
    import bmesh
    # Slice through the actual outcrop, leaving an angular, fresh fracture.
    parts = rock(style, chipped=True)
    for i, stone in enumerate(parts[:2]):
        bm = bmesh.new()
        bm.from_mesh(stone.data)
        height = ((.24, .161), (.36, .287), (.154, .185))[style-1][i]
        slope = .22-.35*i
        result = bmesh.ops.bisect_plane(bm, geom=bm.verts[:]+bm.edges[:]+bm.faces[:],
                                        plane_co=(0, 0, height), plane_no=(slope, -.29, 1), clear_outer=True)
        edges = [e for e in result["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
        stone.data.materials.append(c.mat("#D9E2E5" if style == 3 else "#E8DCC4"))
        for face in bmesh.ops.triangle_fill(bm, edges=edges)["geom"]:
            if isinstance(face, bmesh.types.BMFace):
                face.normal_update()
                if face.normal.z < 0:
                    face.normal_flip()
                face.material_index = len(stone.data.materials)-1
        bm.to_mesh(stone.data)
        bm.free()
        if i == 0:
            # A fork in the freshly split face follows its cutting plane.
            crack = [(-.139, -.056), (.021, -.013), (-.04, .023), (.097, .086),
                     (-.004, .025), (.055, -.017), (.112, -.107), (.024, -.031)]
            verts = [(x, y, height+.003-slope*x+.29*y) for x, y in crack]
            parts.append(c.mesh(verts, [(0, 7, 1), (1, 7, 5, 4, 2), (2, 4, 3), (7, 6, 5)],
                                "stone_dark", stone.location))
    for i in range(5):
        r = .105-.011*i
        parts.append(c.cone(r, r*.58, r*1.1, (-.246+.142*i, -.29-.078*(i%2), r*.55),
                            ("stone_light", "#95A1AC", "stone_dark")[i%3], 5))
    return parts


def tool(kind):
    # Cross sections in the YZ plane. The hand is at the local origin.
    def blade(points, width, color):
        n = len(points)
        verts = [(x, y, z) for x in (-width/2, width/2) for y, z in points]
        faces = [tuple(reversed(range(n))), tuple(range(n, 2*n))]
        for i in range(n):
            j = (i+1)%n
            faces.append((i, j, j+n, i+n))
        return c.mesh(verts, faces, color)

    if kind == "saw":
        teeth = [(-.37, .011)]
        for i in range(4):
            teeth.extend([(-.345+i*.073, -.027), (-.307+i*.073, -.006)])
        return [blade(teeth+[(-.053, .073), (-.37, .047)], .017, "#CAD9DE"),
                c.box((.046, .115, .086), (0, -.012, .015), "roof_red", (14, 0, 0))]
    length = .336 if kind == "shovel" else .413
    parts = [c.box((.032, length, .033), (0, .0555-length/2, 0), "#C8863F")]
    if kind == "shovel":
        # A creased steel scoop, with a bright cutting edge and a red T grip.
        parts.append(c.box((.104, .035, .035), (0, .047, 0), "roof_red"))
        parts.append(c.box((.046, .092, .044), (0, -.288, 0), "metal_dark"))
        rim = [(-.083, -.304, .019), (-.076, -.424, .008), (0, -.481, -.018),
               (.076, -.424, .008), (.083, -.304, .019), (0, -.304, -.019)]
        scoop = c.mesh(rim+[(x, y, z-.016) for x, y, z in rim],
                       [(0, 1, 2, 5), (5, 2, 3, 4), (11, 8, 7, 6), (10, 9, 8, 11)]
                       + [(i, i+6, (i+1)%6+6, (i+1)%6) for i in range(6)], "metal")
        scoop.data.materials.append(c.mat("#D9EBED"))
        for i in (5, 6):
            scoop.data.polygons[i].material_index = 1
        parts.append(scoop)
    elif kind == "axe":
        parts.append(blade([(-.397, -.094), (-.242, -.094), (-.291, .052), (-.355, .052)],
                           .054, "metal_dark"))
        parts.append(blade([(-.403, -.114), (-.235, -.114), (-.242, -.094), (-.397, -.094)],
                           .055, "#D9EBED"))
    else:
        parts.append(blade([(-.292, -.169), (-.243, -.199), (-.281, -.101), (-.29, .042),
                            (-.247, .183), (-.309, .119), (-.353, .031), (-.351, -.061)],
                           .045, "metal_dark"))
        parts.append(c.box((.054, .079, .069), (0, -.319, 0), "metal"))
    return parts


def carry_logs():
    parts = []
    for x, z in ((.157, .28), (.242, .28), (.199, .354)):
        log = c.cylinder(.046, .475+x*.2, (x, .032, z), "trunk", 7, (90, 0, 0))
        log.data.materials.append(c.mat("#FFD382"))
        for face in log.data.polygons:
            if abs(face.normal.z) > .9:
                face.material_index = 1
        parts.append(log)
    for y in (-.108, .165):
        parts.append(c.cylinder(.101, .026, (.2, y, .304), "roof_thatch", 6, (90, 0, 0)))
    return parts


def carry_stone():
    parts = [c.bevel(c.box((.272, .149, .137), (0, -.172, .175), "#BBC3C7"), .092)]
    for s in (-1, 1):
        parts.append(c.box((.043, .205, .041), (s*.108, -.139, .119), "wood"))
        parts.append(c.box((.023, .158, .148), (s*.082, -.172, .175), "wood_dark"))
    return parts


def wheelbarrow():
    parts = [c.cone(.154, .211, .115, (0, -.336, .178), "roof_orange", 4, (0, 0, 45)),
             c.cylinder(.092, .057, (0, -.503, .092), "hair_dark", 8, (0, 90, 0)),
             c.cylinder(.042, .067, (0, -.503, .092), "wood_light", 5, (0, 90, 0))]
    for s in (-1, 1):
        parts.append(c.box((.029, .551, .035), (s*.09, -.245, .127), "wood_dark", (8, 0, -s*9)))
    for i in range(3):
        parts.append(c.cone(.103, .053, .105, ((i-1)*.078, -.296-.095*(i%2), .248),
                            ("stone", "#96A4B4", "stone_light")[i], 4))
    return parts


MODELS = {
    "tree_stump": (stump, 300),
    "tree_stump_pine": (lambda: stump(.124, .192, "#78432C"), 300),
    "tree_stump_birch": (lambda: stump(.103, .281, "#F5EDD6"), 300),
    "felled_log": (felled_log, 160),
    "sapling": (sapling, 220),
    "rock_chipped": (lambda: chipped(1), 220),
    "rock_chipped_2": (lambda: chipped(2), 220),
    "rock_chipped_3": (lambda: chipped(3), 220),
    "rubble": (rubble, 180),
    "dirt_mound": (dirt_mound, 149),
    "dirt_mound_2": (lambda: dirt_mound(True), 149),
    "tool_shovel": (lambda: tool("shovel"), 59),
    "tool_axe": (lambda: tool("axe"), 59),
    "tool_pickaxe": (lambda: tool("pickaxe"), 59),
    "tool_saw": (lambda: tool("saw"), 59),
    "carry_logs": (carry_logs, 119),
    "carry_stone": (carry_stone, 119),
    "wheelbarrow": (wheelbarrow, 119),
    "swallow": (swallow, 350),
    "pond_fish": (pond_fish, 220),
    "rowing_boat": (rowing_boat, 540),
    "swimmer": (swimmer, 300),
    "floating_lantern": (floating_lantern, 120),
    "berry_bush": (bramble, 800),
    "berry_bush_2": (lambda: bramble(True), 800),
    "berry_bush_far": (lambda: bramble(False, True), 60),
    "berry_bush_2_far": (lambda: bramble(True, True), 60),
    "outcrop": (lambda: outcrop(1), 600),
    "outcrop_2": (lambda: outcrop(2), 600),
    "outcrop_3": (lambda: outcrop(3), 600),
    "outcrop_far": (lambda: outcrop(1, True), 60),
    "outcrop_2_far": (lambda: outcrop(2, True), 60),
    "outcrop_3_far": (lambda: outcrop(3, True), 60),
    "river_reeds": (river_reeds, 150),
    "river_rocks": (river_rocks, 40),
    "dog": (dog, 300),
    "cat": (cat, 300),
    "duck": (duck, 200),
    "lily_pads": (lily_pads, 400),
    "reeds": (reeds, 400),
    "chicken": (chicken, 300),
    "sheep": (sheep, 300),
    "cow": (cow, 300),
    "chicken_2": (lambda: chicken(True), 300),
    "sheep_2": (lambda: sheep(True), 300),
    "cow_2": (lambda: cow(True), 300),
    "citizen_head": (citizen_head, 300),
    "citizen_body": (citizen_body, 300),
    "citizen_body_2": (lambda: citizen_body(True), 256),
    "citizen_head_2": (lambda: citizen_head(2), 292),
    "citizen_head_3": (lambda: citizen_head(3), 292),
    "citizen_head_farmer": (lambda: citizen_head(4), 292),
    "citizen_head_baker": (lambda: citizen_head(5), 292),
    "citizen_head_crafter": (lambda: citizen_head(6), 292),
    "citizen_head_elder": (lambda: citizen_head(7), 292),
    "citizen_head_child": (lambda: citizen_head(8), 292),
    "citizen_body_child": (child_body, 300),
    "citizen_head_4": (lambda: citizen_head(9), 292),
    "citizen_head_5": (lambda: citizen_head(10), 292),
    "potato_mid": (lambda: potato(False), 1200),
    "potato_ripe": (lambda: potato(True), 1200),
    "sunflower_mid": (lambda: sunflower(False), 1200),
    "sunflower_ripe": (lambda: sunflower(True), 1200),
    "strawberry_mid": (lambda: strawberry(False), 1200),
    "strawberry_ripe": (lambda: strawberry(True), 1200),
    "cabbage_mid": (lambda: cabbage(False), 1200),
    "cabbage_ripe": (lambda: cabbage(True), 1200),
    "pumpkin_ripe": (pumpkin_ripe, 2500),
    "pumpkin_mid": (pumpkin_mid, 2500),
    "corn_ripe": (corn_ripe, 2500),
    "corn_mid": (corn_mid, 2500),
    "carrot_ripe": (carrot_ripe, 2000),
    "carrot_mid": (carrot_mid, 2000),
    "wheat_ripe": (wheat_ripe, 2500),
    "wheat_mid": (wheat_mid, 2500),
    "sprout": (sprout, 700),
    "field": (field, 400),
    "flowerbed": (flowerbed, 400),
    "rock": (rock, 300),
    "rock_2": (lambda: rock(2), 300),
    "rock_3": (lambda: rock(3), 300),
    "tree_oak_2": (lambda: tree_oak(True), 400),
    "tree_pine_2": (lambda: tree_pine(True), 400),
    "tree_birch_2": (lambda: tree_birch(True), 400),
    "tree_pine": (tree_pine, 400),
    "tree_oak": (tree_oak, 400),
    "tree_birch": (tree_birch, 400),
    "tree_apple": (lambda: blossoms(True), 400),
    "bush": (blossoms, 400),
    "hedge": (hedge, 400),
    "tree_oak_far": (lambda: tree_oak(far=True), 60),
    "tree_oak_2_far": (lambda: tree_oak(True, True), 60),
    "tree_pine_far": (lambda: tree_pine(far=True), 60),
    "tree_pine_2_far": (lambda: tree_pine(True, True), 60),
    "tree_birch_far": (lambda: tree_birch(far=True), 60),
    "tree_birch_2_far": (lambda: tree_birch(True, True), 60),
    "tree_apple_far": (lambda: blossoms(True, True), 60),
    "bush_far": (lambda: blossoms(far=True), 60),
    "rock_far": (lambda: rock(1, True), 24),
    "rock_2_far": (lambda: rock(2, True), 24),
    "rock_3_far": (lambda: rock(3, True), 24),
}


if __name__ == "__main__":
    for name in c.requested(MODELS):
        build, budget = MODELS[name]
        c.reset_scene()
        crop = name == "sprout" or name.endswith(("_mid", "_ripe"))
        size = 2 if crop or name == "field" or name.startswith("outcrop") else 1
        c.finish_model(name, build(), footprint=(size, size), max_tris=budget,
                       check_bounds=not name.startswith("tool_"))
        if crop:
            c.reset_scene()
            c.preview_only(name+"_on_field", field()+build())
        if name.startswith("citizen_"):
            c.reset_scene()
            body = build if "body" in name else citizen_body
            head = build if "head" in name else citizen_head
            if name.endswith("_child"):
                body, head = child_body, MODELS["citizen_head_child"][0]
            preview = "citizen_both" if name in ("citizen_body", "citizen_head") else name+"_paired"
            c.preview_only(preview, body()+head())
