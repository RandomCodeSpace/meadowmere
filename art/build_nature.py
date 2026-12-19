"""Build Meadowmere vegetation, farm plots and villagers."""
import math
import os
import random
import sys
from math import cos, sin, tau

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as c
from mathutils import Vector


def tree_oak():
    parts = [c.cone(.14, .085, .85, (0, 0, .445), "trunk", 8),
             c.cone(.205, .12, .18, (0, 0, .09), "trunk", 7)]
    for side in (-1, 1):
        parts.append(c.cone(.077, .048, .47, (side*.135, side*.105, .585),
                            "trunk", 6, (0, side*48, 38)))
    for x, y, z, r, color in [
        (-.22, -.14, .93, .338, "leaf"),
        (.21, .15, 1.035, .34, "leaf_dark"),
        (-.12, .13, 1.16, .4, "leaf"),
        (.13, -.17, 1.17, .32, "leaf"),
        (-.07, -.04, 1.307, .36, "leaf_light"),
    ]:
        parts.append(c.sphere(r, (x, y, z), color, 2))
    return parts


def tree_pine():
    parts = [c.cone(.125, .08, .75, (0, 0, .375), "trunk", 8)]
    for z, r, h, color in [(.445, .51, .84, "pine"), (.79, .43, .8, "pine_light"),
                           (1.13, .325, .67, "#509858")]:
        verts = [(0, 0, z+h), (0, 0, z-.035)]
        faces = []
        for i in range(16):
            a = tau*i/16 + z*.65
            radius = r * (.86 if i % 2 else 1)
            verts.append((radius*cos(a), radius*sin(a), z+.1*h*(i % 2)))
            j = (i+1) % 16 + 2
            faces.extend([(i+2, j, 0), (j, i+2, 1)])
        parts.append(c.mesh(verts, faces, color))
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
    return c.mesh(verts, faces, color, base)


def rock():
    parts = []
    for x, y, r, h, color in [
        (-.12, .03, .34, .47, "stone"),
        (.24, .12, .23, .3, "stone_dark"),
        (.085, -.26, .16, .16, "stone_light"),
        (-.12, -.335, .087, .085, "stone_dark"),
    ]:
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
        parts.append(c.mesh(verts, faces, color, (x, y, 0)))
    for i in range(5):
        parts.append(leaf((.275, -.17, 0), i*2.4, .135, .105 + i*.024, .078, "leaf" if i%2 else "leaf_light"))
    return parts


def flowerbed():
    parts = [c.box((.81, .81, .085), (0, 0, .0425), "soil")]
    for sign in (-1, 1):
        parts.append(c.box((.92, .065, .11), (0, sign*.425, .055), "wood_light"))
        parts.append(c.box((.065, .79, .11), (sign*.425, 0, .055), "wood"))
    rng = random.Random(7)
    colors = ["flower_pink", "flower_white", "flower_red", "flower_purple"]
    for i in range(12):
        x = (i%4-1.5)*.194 + rng.uniform(-.02, .02)
        y = (i//4-1)*.25 + rng.uniform(-.02, .02)
        z = rng.uniform(.226, .292)
        parts.append(c.cylinder(.017, z-.08, (x, y, (z+.08)/2), "leaf_dark", 3))
        for j in range(2):
            parts.append(leaf((x, y, .11), i*1.3+j*3, .136, .09, .105, "leaf" if j else "leaf_light"))
        petals = [(0, 0, .022), (0, 0, -.045)]
        faces = []
        for j in range(15):
            a = tau*j/15 + i
            r = .101 if j%3 else .062
            petals.append((r*cos(a), r*sin(a), .021 if j%3 else 0))
            m = (j+1)%15 + 2
            faces.extend([(j+2, m, 0), (m, j+2, 1)])
        parts.append(c.mesh(petals, faces, colors[(i+i//4)%4], (x, y, z)))
        parts.append(c.cone(.043, .029, .034, (x, y, z+.023), "flower_yellow", 4))
    return parts


RIDGES = (-.79, -.474, -.158, .158, .474, .79)


def field():
    parts = [c.box((1.9, 1.9, .035), (0, 0, .0175), "soil_dark"),
             c.box((1.82, 1.82, .024), (0, 0, .028), "soil")]
    rng = random.Random(55)
    for x in RIDGES:
        verts, faces = [], []
        for i in range(8):
            y = -.9 + 1.8*i/7
            top = min(.85, max(-.85, y))
            w = rng.uniform(.05, .084)
            verts.extend([(-.105, y, .04), (-w, top, .08),
                          (w, top, .08), (.105, y, .04)])
            if i:
                for j in range(i*4, i*4+3):
                    faces.append((j-4, j-3, j+1, j))
        faces.extend([(3, 2, 1, 0), (28, 29, 30, 31)])
        parts.append(c.mesh(verts, faces, "soil_light", (x, 0, 0)))
    for x in RIDGES[:-1]:
        for y in (rng.uniform(-.8, 0), rng.uniform(0, .8)):
            parts.append(c.cone(.039, 0, .032, (x+.158, y, .055), "soil_dark", 5))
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
        h = rng.uniform(.098, .12)
        parts.append(leaf((x, y, .07), a, .099, h, .082, "sprout"))
        parts.append(leaf((x, y, .07), a+3, .095, h*.825, .078, "wheat_green"))
    return parts


def wheat_mid():
    parts = []
    rng = random.Random(47)
    for x, y in rows(10, rng):
        a = rng.uniform(0, tau)
        for i in range(5):
            color = "corn_leaf" if i%2 else rng.choice(("wheat_green", "#BECB50"))
            reach, h = (.144, .218) if i%2 else (.097, .294)
            parts.append(leaf((x, y, .07), a+tau*i/5, reach,
                              h+rng.uniform(-.032, .032), .089, color))
    return parts


def wheat_ripe():
    parts = []
    rng = random.Random(73)
    for x, y in rows(8, rng):
        for side in (-1, 1):
            h = rng.uniform(.44, .54)
            verts, faces = [], []
            for k, (z, r) in enumerate([(0, .05), (h-.215, .028), (h-.16, .084),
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
            ear.data.materials.append(c.mat(rng.choice(("#FFB531", "gold", "#FFDD62"))))
            for p in list(ear.data.polygons)[3:]:
                p.material_index = 1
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
        verts = [(0, 0, .192)]
        faces = []
        for i in range(5):
            u = a+tau*i/5
            verts.extend([(.047*cos(u), .047*sin(u), .07),
                          (.106*cos(u), .106*sin(u), .151)])
            j, m = i*2+1, (i+1)%5*2+1
            faces.extend([(j, m, m+1, j+1), (j+1, m+1, 0)])
        parts.append(c.mesh(verts, faces, "carrot", (x, y, 0)))
        for i in range(3):
            angle = a+i*tau/3
            h = rng.uniform(.154, .195)
            parts.append(leaf((x, y, .17), angle, .12, h, .063, "carrot_leaf"))
            if i < 2:
                base = (x+.055*cos(angle), y+.055*sin(angle), .17+h*.6)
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
        h = rng.uniform(.62, .7)
        parts.append(c.cone(.044, .018, h, (x, y, .07+h/2), "leaf_dark", 4))
        a = rng.uniform(.2, 1.3)
        for i in range(6):
            parts.append(leaf((x, y, .18+i*.077), 1.98 if i==4 else a+i*3.05,
                              .24-.012*i, .111,
                              .115, "corn_leaf" if i<4 else "sprout", arch=.069))
        cob = c.sphere(.076, (x+.08, y-.023, h-.106), "corn", 1, (1, 1, 2.02))
        cob.rotation_euler = (.14, rng.uniform(.42, .59), 0)
        parts.append(cob)
        for i in range(3):
            parts.append(leaf((x, y, h+.051), .73+i*math.pi, .079 if i<2 else .01,
                              .089 if i<2 else .135, .042, "roof_thatch"))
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


def citizen_body():
    parts = [c.cone(.101, .081, .152, (0, 0, .193), "white", 8),
             c.cylinder(.102, .027, (0, 0, .15), "hair_dark", 8),
             c.box((.039, .025, .034), (0, -.098, .15), "white"),
             c.cylinder(.066, .037, (0, 0, .272), "white", 8)]
    for s in (-1, 1):
        parts.append(c.box((.062, .071, .103), (.045*s, 0, .089), "white"))
        parts.append(c.bevel(c.box((.087, .116, .057), (.045*s, -.009, .0285),
                                   "hair_dark"), .121))
        parts.append(c.cylinder(.043, .102, (.102*s, -.006, .212), "white", 7,
                                (-10, -s*23, 0)))
    return parts


def citizen_head():
    parts = [c.bevel(c.box((.216, .19, .173), (0, -.009, .36), "skin"), .204),
             c.bevel(c.box((.238, .222, .085), (0, 0, .425), "hair_brown"), .21),
             c.bevel(c.box((.224, .133, .145), (0, .044, .375), "hair_brown"), .17),
             c.sphere(.056, (-.023, -.087, .402), "hair_brown", 1, (1.35, .74, .78)),
             c.sphere(.055, (.054, -.083, .41), "hair_brown", 1, (1, .78, .84))]
    parts[-1].rotation_euler.y = .45
    parts[-2].rotation_euler.y = -.19
    for s in (-1, 1):
        parts.append(c.sphere(.037, (s*.127, -.02, .146), "skin"))
        parts.append(c.sphere(.029, (s*.105, -.038, .339), "skin"))
        parts.append(c.sphere(.016, (s*.042, -.105, .346), "black", 1, (1, .8, 1.28)))
    return parts


MODELS = {
    "citizen_head": (citizen_head, 300),
    "citizen_body": (citizen_body, 300),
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
    "flowerbed": (flowerbed, 900),
    "rock": (rock, 300),
    "tree_pine": (tree_pine, 400),
    "tree_oak": (tree_oak, 500),
}


if __name__ == "__main__":
    for name in c.requested(MODELS):
        build, budget = MODELS[name]
        c.reset_scene()
        crop = name == "sprout" or name.endswith(("_mid", "_ripe"))
        size = 2 if crop or name == "field" else 1
        c.finish_model(name, build(), footprint=(size, size), max_tris=budget,
                       check_bounds=name != "tree_oak")
        if crop:
            c.reset_scene()
            c.preview_only(name+"_on_field", field()+build())
        if name.startswith("citizen_"):
            c.reset_scene()
            c.preview_only("citizen_both", citizen_body()+citizen_head())
