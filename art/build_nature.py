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


def trunk(height, bark, radius):
    parts = [c.cone(radius, radius*.48, height, (0, 0, height/2), bark, 7),
             c.cone(radius*1.6, radius*.87, .19, (0, 0, .095), bark, 6)]
    for angle, z in ((34, .28), (199, .22), (-65, .51)):
        parts.append(c.cone(radius*.5, radius*.28, .58, (0, 0, height*z), bark, 5,
                            (0, 36, angle)))
        parts[-1].location += parts[-1].rotation_euler.to_matrix() @ Vector((0, 0, .254))
    for obj in parts:
        facets(obj, "#976339" if bark == "trunk" else "#E8DFCF", 4)
    return parts


def tree_oak():
    parts = trunk(1.02, "trunk", .117)
    start = len(parts)
    for i in range(6):
        a = tau*i/6+.4
        parts.append(crown(.32*cos(a), .32*sin(a), 1.025+.078*sin(a*2), .274,
                           .246, "leaf" if i%2 else "hedge", "leaf_dark"))
    for x, y, z, r, color in [(-.21, -.15, 1.21, .311, "#83B935"), (.18, .12, 1.29, .298, "leaf"),
                              (.23, -.21, 1.19, .23, "leaf_light"),
                              (-.09, .09, 1.45, .294, "#9BCD47"),
                              (-.14, .27, 1.16, .26, "leaf")]:
        parts.append(crown(x, y, z, r, r*.92, color, "hedge"))
    canopy(parts[start:])
    return parts


def tree_pine():
    parts = trunk(.70, "trunk", .094)
    start = len(parts)
    for k, (z, r, h, color) in enumerate([
        (.62, .51, .71, "pine"), (.86, .48, .72, "#357B55"),
        (1.1, .389, .71, "pine_light"), (1.31, .29, .625, "#60A45E")
    ]):
        verts = [(.037, 0, z+h), (0, 0, z-.018)]
        faces = []
        for i in range(16):
            a = tau*i/16 + k*.69
            w = r*(1-.29*(i%2)+.05*sin(3*a))
            verts.extend([(w*cos(a), w*sin(a), z+h*(.17*(i%2)+.072*sin(3*a))),
                          (.47*w*cos(a), .47*w*sin(a), z+h*(.39+.12*(i%2)))])
            j, m = 2+i*2, 2+(i+1)%16*2
            faces.extend([(m, j, 1), (j, m, m+1, j+1), (j+1, m+1, 0)])
        tier = c.mesh(verts, faces, color)
        tier.data.materials.append(c.mat("#285A43" if k < 2 else "pine"))
        for p in tier.data.polygons:
            if p.index%3 == 0:
                p.material_index = 1
        parts.append(facets(tier, "#488B60" if k < 2 else "#67AD6D", 8))
    canopy(parts[start:])
    return parts


def tree_birch():
    parts = trunk(1.37, "stone_light", .074)
    for i in range(6):
        parts.append(c.cone(.077-.005*i, .075-.005*i, .038, ((i%2)*.026, -.012, .18+i*.113),
                            "hair_dark", 5, (0, (-1)**i*9, 0)))
    start = len(parts)
    for i in range(8):
        a = i*2.37
        r = .228-.017*i
        parts.append(crown(r*cos(a), r*sin(a), .85+i*.119, .235-i*.008, .33,
                           ("#91BA37", "#ACC941", "#C9D947")[i//3], "#709E36"))
    canopy(parts[start:])
    return parts


def tree_oak_2():
    # A forked oak with a low spreading canopy.
    parts = trunk(.768, "trunk", .132)
    for s in (-1, 1):
        parts.append(c.cone(.089, .063, .606, (s*.184, 0, .63), "trunk", 6, (0, s*39, 0)))
    start = len(parts)
    for x, y, z, r, h, tint in (
        (-.31, -.121, .764, .292, .256, "hedge"), (.359, .034, .833, .248, .262, "leaf"),
        (-.183, .276, .849, .309, .26, "leaf"), (.189, .236, .815, .306, .294, "hedge"),
        (.079, -.276, .926, .308, .229, "#78AC32"), (-.263, -.218, 1.009, .249, .193, "#86BB44"),
        (.318, -.117, 1.024, .256, .201, "#A3C843"), (.021, .182, 1.108, .346, .266, "leaf_light"),
        (-.086, -.115, 1.184, .298, .221, "#B7D555")
    ):
        parts.append(crown(x, y, z, r, h, tint, "leaf_dark"))
    canopy(parts[start:])
    return parts


def tree_pine_2():
    # A young second leader grows beside the tall blue spruce.
    parts = [c.cone(.103, .036, 1.794, (0, 0, .897), "trunk", 7),
             c.cone(.062, .036, .78, (.146, .124, .564), "trunk", 6, (-24, 27, 0))]
    start = len(parts)
    for x, y, z, r, h, tint in (
        (0, 0, .534, .413, .761, "#23594E"), (0, 0, .859, .381, .677, "#286C60"),
        (0, 0, 1.162, .324, .673, "#317F71"), (0, 0, 1.441, .273, .647, "#46937A"),
        (0, 0, 1.727, .192, .594, "#6DB293"), (.292, .234, .459, .271, .569, "#34765C"),
        (.292, .234, .706, .229, .555, "#559962"), (.292, .234, .941, .159, .427, "#77AF68")
    ):
        tier = c.cone(r, 0, h, (x, y, z+h/2), tint, 12, (0, 0, z*51))
        for v in tier.data.vertices:
            if v.co.z<0 and v.index%2:
                v.co.z += .123
                v.co.x *= .78
                v.co.y *= .78
        parts.append(facets(tier, "#408672" if z < 1.3 else "#69A986", 5))
    canopy(parts[start:])
    return parts


def tree_birch_2():
    parts = [c.cone(.103, .078, .251, (0, 0, .1255), "stone_light", 6)]
    for s in (-1, 1):
        parts.append(c.cone(.062, .037, 1.206, (s*.134, 0, .725), "flower_white", 6, (0, s*13, 0)))
        for i in range(4):
            z = .218+i*.157
            parts.append(c.cylinder(.058, .043, (s*(z-.118)*.23, -.012, z),
                                    "metal_dark", 5, (0, s*(14+i%2*13), 0)))
        start = len(parts)
        for x, y, z, r, h, tint in ((.342, .117, 1.049, .218, .398, "#5D9D38"),
                                   (.174, -.162, 1.138, .221, .419, "#77B73F"),
                                   (.28, .031, 1.373, .268, .364, "#8BC54D"),
                                   (.236, -.031, 1.577, .186, .271, "#A4D85E")):
            parts.append(crown(s*x, y, z+s*.141, r, h, tint, "#4F8E36"))
        canopy(parts[start:])
    return parts


def tree_apple():
    parts = trunk(.92, "trunk", .105)
    start = len(parts)
    for i in range(6):
        a = tau*i/6
        parts.append(crown(.275*cos(a), .275*sin(a), .86+.08*cos(2*a), .288,
                           .264, "leaf", "leaf_dark"))
        parts.append(c.sphere(.09, (.483*cos(a), .483*sin(a), .86+.08*cos(2*a)), "#EC4032"))
    parts.append(crown(-.034, .014, 1.06, .404, .338, "leaf_light", "hedge"))
    parts.append(c.sphere(.094, (.18, -.265, 1.15), "flower_red"))
    canopy(parts[start:])
    return parts


def bush():
    parts = []
    for i in range(6):
        a = tau*i/6
        x, y = .242*cos(a), .242*sin(a)
        parts.append(crown(x, y, .205, .237, .205, "leaf" if i%2 else "hedge", "leaf_dark"))
        parts.append(c.sphere(.077, (x*1.28, y*1.28, .365), "flower_pink" if i%2 else "flower_white"))
        parts.append(c.cone(.038, .025, .041, (x*1.28, y*1.28, .428), "gold", 4))
    parts.append(crown(0, 0, .31, .293, .26, "leaf_light", "leaf"))
    parts.append(c.sphere(.086, (0, 0, .556), "flower_pink"))
    return parts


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


def rock(style=1, far=False):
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
    if style == 3:
        for x, y, r in ((-.164, -.365, .087), (.018, -.38, .114), (.384, -.125, .079)):
            parts.append(c.sphere(r, (x, y, r*.56), "stone_light", scale=(1, .84, .56)))
    base = (.403, -.375, 0) if style == 3 else (.275, -.17, 0)
    for i in range(5):
        parts.append(leaf(base, i*2.4, .135, .105 + i*.024, .078, "leaf" if i%2 else "leaf_light"))
    return parts


# Distant foliage is seen from above in four quarter turns. Leave the flat
# undersides open and put the triangles into the outline and colour breaks.
def far_trunk(height, r, lean=0, birch=False):
    verts = [(lean*t+r*size*cos(i*tau/4+.62), r*size*sin(i*tau/4+.62), height*t)
             for t,size in ((0, 1.22), (1, .48)) for i in range(4)]
    faces = [(i,(i+1)%4,(i+1)%4+4,i+4) for i in range(4)]
    if birch:
        # One tapering fleck per side, on alternating levels.
        for i in range(4):
            a,b = i*tau/4+.62,(i+1)*tau/4+.62
            t = .201+.137*(i%2)
            for angle,dz in ((a,0),(b,.014),(a,.089)):
                w = r*(1.246-.74*(t+dz))
                verts.append((lean*(t+dz)+w*cos(angle),w*sin(angle),height*(t+dz)))
            j = len(verts)-3
            faces.append((j,j+1,j+2))
    trunk = c.mesh(verts,faces,"stone_light" if birch else "trunk")
    if birch:
        trunk.data.materials.append(c.mat("hair_dark"))
        for p in trunk.data.polygons[4:]:
            p.material_index = 1
    return facets(trunk, "#E8DFCF" if birch else "#976339", 4)


def far_crown(x, y, z, r, h, n, lower, upper, skirt=False):
    # Stagger the shoulder and hem, with alternating heights for the leaf clumps.
    verts, faces = [], []
    rings = [(.97,.19),(.769,.648)] if skirt else [(1,.065),(.825,.597)]
    if skirt:
        rings.insert(0,(.703,0))
    for k,(size,t) in enumerate(rings):
        for i in range(n):
            a = tau*(i+.32*k)/n+z
            w = r*size*(1+.062*sin(3*a))
            verts.append((w*cos(a), w*sin(a), h*(t+.099*sin(3*a+.6*k))))
            if k:
                u,v = k*n+i,k*n+(i+1)%n
                faces.append((u-n,v-n,v,u))
    verts.append((-.103*r,.091*r,h))
    end = (len(rings)-1)*n
    faces.extend((end+i,end+(i+1)%n,len(verts)-1) for i in range(n))
    crown = c.mesh(verts,faces,lower,(x,y,z))
    crown.data.materials.append(c.mat(upper))
    for p in crown.data.polygons[-n:]:
        p.material_index = 1
    return facets(crown, upper, 5)


def far_branch(x, y, z):
    # A tapered fork from the trunk to a low bough.
    side = Vector((-y,x,0)).normalized()*.067
    base = Vector((0,0,.459))
    return c.mesh([(0,0,.231),base+side,base-side,(x,y,z)],
                  [(0,1,3),(1,2,3),(2,0,3),(0,2,1)],"trunk")


def tree_top(*args):
    top = far_crown(*args)
    canopy([top])
    return top


def far_oak(low=False):
    if low:
        return [far_trunk(.765, .154), far_branch(.368,.095,.824),
                tree_top(0, 0, .596, .589, .629, 8, "hedge", "#86BB44"),
                tree_top(-.142, -.112, .976, .35, .429, 4, "#86BB44", "#B7D555"),
                tree_top(.198, .098, .847, .366, .533, 4, "leaf", "leaf_light")]
    return [far_trunk(.991, .14), far_branch(-.332,-.212,1.04),
            tree_top(0, 0, .838, .58, .647, 8, "hedge", "leaf"),
            tree_top(-.067, .078, 1.233, .384, .485, 4, "#83B935", "#9BCD47"),
            tree_top(.182, -.204, .939, .315, .493, 4, "leaf", "leaf_light")]


def far_pine(twin=False):
    parts = [far_trunk(.714, .097)]
    if twin:
        parts.append(far_branch(.317,.257,.635))
        tiers = [(.534, .424, 1.37, "#23594E"), (1.016, .358, 1.87, "#317F71"),
                 (1.553, .249, 2.321, "#5AA78A"), (.459, .279, 1.106, "#34765C"),
                 (.816, .191, 1.368, "#77AF68")]
    else:
        for sign in (-1,1):
            parts.append(far_branch(sign*.262,sign*.103,.762))
        tiers = [(.62, .525, 1.31, "pine"), (.928, .459, 1.619, "#357B55"),
                 (1.25, .328, 1.935, "#60A45E")]
    start = len(parts)
    for k,(z,r,tip,tint) in enumerate(tiers):
        leader = k>=3
        n = (12,12,8,8,8)[k] if twin else (16,14,14)[k]
        verts = []
        for i in range(n):
            a = tau*i/n+k*.69+(.335 if twin else 0)
            w = r*(1-.246*(i%2))
            verts.append((w*cos(a), w*sin(a), z+.118*(i%2)+.038*sin(3*a)))
        verts.append((.019, 0, tip))
        parts.append(c.mesh(verts, [(i,(i+1)%n,n) for i in range(n)], tint,
                            (.292,.234,0) if leader else (0,0,0)))
    canopy(parts[start:])
    return parts


def far_birch(forked=False):
    if forked:
        parts = []
        for s in (-1,1):
            parts.extend([far_trunk(1.07,.059,s*.215,True),
                          tree_top(s*.232,0,.738+s*.141,.348,1.11,6,"#77B73F","#A4D85E")])
        return parts
    return [far_trunk(1.231,.089,0,True),
            tree_top(.099,0,.666,.387,.904,6,"#91BA37","#ACC941",True),
            tree_top(-.078,.045,1.162,.337,.851,6,"#ACC941","#C9D947")]


def far_blossoms(apple=False):
    if apple:
        parts = [far_trunk(.753,.119), far_crown(0,0,.664,.564,.734,8,"leaf","leaf_light")]
    else:
        parts = [far_crown(0,0,.051,.494,.519,6,"hedge","leaf_light",True)]
    for i in range(7):
        a = tau*i/6
        if apple:
            pos = (.18,-.265,1.15) if i==6 else (.477*cos(a),.477*sin(a),.893+.08*cos(2*a))
            tint = "#EC4032"
        else:
            pos = (0,0,.55) if i==6 else (.314*cos(a),.314*sin(a),.39)
            tint = "flower_pink" if i%2 or i==6 else "flower_white"
        r = .101 if apple else .094
        verts = [(r*cos(j*tau/4),r*sin(j*tau/4),-.036) for j in range(4)]+[(0,0,r*.93)]
        parts.append(c.mesh(verts, [(j,(j+1)%4,4) for j in range(4)], tint, pos))
    if apple:
        canopy(parts[1:])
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


def citizen_head(style=1):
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


MODELS = {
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
    "tree_oak_2": (tree_oak_2, 400),
    "tree_pine_2": (tree_pine_2, 400),
    "tree_birch_2": (tree_birch_2, 400),
    "tree_pine": (tree_pine, 400),
    "tree_oak": (tree_oak, 400),
    "tree_birch": (tree_birch, 400),
    "tree_apple": (tree_apple, 400),
    "bush": (bush, 400),
    "hedge": (hedge, 400),
    "tree_oak_far": (far_oak, 60),
    "tree_oak_2_far": (lambda: far_oak(True), 60),
    "tree_pine_far": (far_pine, 60),
    "tree_pine_2_far": (lambda: far_pine(True), 60),
    "tree_birch_far": (far_birch, 60),
    "tree_birch_2_far": (lambda: far_birch(True), 60),
    "tree_apple_far": (lambda: far_blossoms(True), 60),
    "bush_far": (far_blossoms, 60),
    "rock_far": (lambda: rock(1, True), 24),
    "rock_2_far": (lambda: rock(2, True), 24),
    "rock_3_far": (lambda: rock(3, True), 24),
}


if __name__ == "__main__":
    for name in c.requested(MODELS):
        build, budget = MODELS[name]
        c.reset_scene()
        crop = name == "sprout" or name.endswith(("_mid", "_ripe"))
        size = 2 if crop or name == "field" else 1
        c.finish_model(name, build(), footprint=(size, size), max_tris=budget)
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
