"""Distant, static scenery beyond the playable valley."""
import os
import sys
from math import cos, sin, tau

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as c
from build_nature import clump, ledge, tree_oak, tree_pine


def peak(x, y, rx, ry, height, phase, snow):
    # A crooked spine, splayed ribs and a broken snow line. Share the vertices
    # at each change of colour so the snow follows the rock exactly.
    n = 12
    levels = [(0, 1), (.17, .83), (.48, .55), (.79, .3), (.96, .12)]
    verts, faces = [], []
    for k, (t, r) in enumerate(levels):
        for i in range(n):
            a = tau*i/n + phase
            rib = .09*cos(3*a+phase) + .08*(-1)**i
            dip = .11*sin(5*a+phase) if k == 3 else .04*sin(3*a+k)
            w = r*(.93+rib) - dip*.62*t
            verts.append((rx*(w*cos(a)+.19*t*cos(phase)),
                          ry*(w*sin(a)+.17*t*sin(phase)), height*t*(1+dip)))
            if k:
                u, v = k*n+i, k*n+(i+1)%n
                faces.extend([(u-n, v-n, u), (u, v-n, v)])
    faces.append(tuple(range(len(verts)-n, len(verts))))
    obj = c.mesh(verts, faces, "#749554", (x, y, 0))
    for color in ("#99B95F", "#777787", "#928F99", "#ABA9AD", "#F8F8F1", "#D7E7F1"):
        obj.data.materials.append(c.mat(color))
    for p in obj.data.polygons:
        band = p.index//(2*n)
        if band == 0:
            p.material_index = int(p.normal.z > .63)
        elif snow and band >= 3:
            p.material_index = 5 if p.normal.z > .53 else 6
        else:
            p.material_index = 2 + int(p.normal.z > .35) + int(p.normal.z > .55)
    return obj


def mountain(second=False):
    if second:
        parts = [peak(.59, .3, 2.22, 2.57, 4.57, 2.6, True),
                 peak(-1.02, .06, 1.84, 2.13, 3.66, .72, True),
                 peak(.08, -1.38, 1.59, 1.47, 2.18, 4.3, False)]
    else:
        parts = [peak(-.28, .24, 2.53, 2.58, 5.52, 2.1, True),
                 peak(1.42, -.59, 1.4, 1.95, 2.67, 3.4, False),
                 peak(-1.21, -1.28, 1.63, 1.39, 1.85, .6, False)]
    for i, (x, y) in enumerate(((2.12, .8), (.18, -2.18), (-1.09, -2.32), (-2.24, .43))):
        parts.append(ledge(x, y, .71, .52, .55+.34*(i%2), i+.2, True))
    return parts


def ridge(second=False):
    slabs = [(-1.23,.2,.76,.78,1.04), (-.31,.03,.99,.95,1.51),
             (.64,.17,.84,.83,2.29), (1.42,-.13,.58,.69,1.26)]
    parts = []
    for i, (x, y, r, d, h) in enumerate(slabs):
        if second:
            x, h = -x, h*.79
        rock = ledge(x, y, r, d, h, i+.6*second, far=i in (0, 3))
        rock.data.materials.append(c.mat("#92BC57" if i%2 else "#79A84C"))
        rock.data.polygons[-1].material_index = len(rock.data.materials)-1
        parts.append(rock)
    for i, x in enumerate((-1.28, -.59, .19, .97, 1.61)):
        parts.append(ledge(x, -.61, .44, .42, .43+.47*(i%2), i, True))
        parts.append(clump(x-.1, -.78, .15, .32, .2, ("#31673F", "#A6C947"), .54, 5, True))
    return parts


def cliff():
    # Identical end sections meet at four-tile intervals along X.
    verts, faces = [], []
    for i, x in enumerate((-2, -1.57, -.86, -.58, .15, .81, 1.32, 2)):
        t = i*tau/7
        y, h = .17*sin(3*t), 1.36+.16*sin(2*t)
        section = [(-.84+y, 0), (-.72+y, .47*h), (-.55+y, .51*h), (-.69+y, .54*h),
                   (-.56+y, h-.17), (-.41+y, h), (.79, h+.05), (.96, 0)]
        for j, (depth, z) in enumerate(section):
            u = len(verts)
            verts.append((x, depth, z))
            if i and j:
                faces.append((u-9, u-1, u, u-8))
    faces.extend([tuple(range(8)), tuple(range(63, 55, -1))])
    obj = c.mesh(verts, faces, "#898797")
    for color in ("#67677B", "#ABA8AA", "#C7C2B4", "#89B458"):
        obj.data.materials.append(c.mat(color))
    for p in list(obj.data.polygons)[:-2]:
        p.material_index = [0, 1, 1, 2 if p.index//7%3 else 0, 3, 4, 0][p.index%7]
    return [obj]


def tree(x, y, scale, pine, variant=False):
    parts = (tree_pine if pine else tree_oak)(variant, far=True, static=True)
    for obj in parts:
        obj.location *= scale
        obj.location.x += x
        obj.location.y += y
        obj.scale *= scale
    return parts


def forest(second=False):
    parts = []
    for i, (x, y, scale) in enumerate(((-1.27,1.14,1.22), (.08,1.3,1.11), (1.31,1.06,1.31),
                                       (-1.42,-.12,1.03), (-.14,.11,1.52), (1.2,-.25,1.17),
                                       (-1.22,-1.31,1.18), (.19,-1.21,1.26), (1.41,-1.41,.94))):
        pine = i in ((0, 3, 4, 5, 7, 8) if second else (1, 2, 6))
        parts.extend(tree(-x if second else x, y, scale, pine, i%3 == 1))
    return parts


def farmland(second=False):
    parts = []
    fields = [("#DFAA48", "#F4D270"), ("#80A941", "#A2C44D"),
              ("#AE7445", "#CD9557"), ("#AAC04A", "#CDD765")]
    split = -.64 if second else .47
    for i, (x0, x1) in enumerate(((-2.94, split-.06), (split+.06, 2.94))):
        cross = (.93 if i else -.48)*(-1 if second else 1)
        for j, (y0, y1) in enumerate(((-2.94, cross-.06), (cross+.06, 2.94))):
            colors = fields[(2*i+j+second)%4]
            w, d = x1-x0, y1-y0
            parts.append(c.box((w, d, .055), (x0+w/2, y0+d/2, .0275), colors[0]))
            # Broad furrows alternating direction between neighbouring plots.
            for k in range(6):
                a, b = (k+.14)/6, (k+.81)/6
                strip = [(a,0), (b,0), (b,1), (a,1)]
                if i == j:
                    strip = [(1-v,u) for u,v in strip]
                parts.append(c.mesh([(x0+w*u, y0+d*v, .063) for u,v in strip],
                                    [(0,1,2,3)], colors[1]))
    for i in range(12):
        x = -2.68+i*.485
        hedge = clump(0, 0, .18, .36, .18+.04*cos(3*i), ("#285E39", "#8EBB46"), .54, 5, True)
        hedge.location.x, hedge.location.y = x, 2.74+.04*sin(i)
        hedge.scale.y = .64
        parts.append(hedge)
    return parts


def farmhouse():
    parts = tree(-.59, .31, .84, False)
    parts += [c.box((1.1,.92,.66), (.29,-.1,.33), "plaster"),
              c.box((1.15,.96,.13), (.29,-.1,.065), "stone_dark"),
              c.gable_roof(1.1,.92,.42, (.29,-.1,.65), "plaster_warm"),
              c.box((1.31,.095,.095), (.29,-.1,1.09), "roof_red_dark"),
              c.box((.16,.19,.57), (.58,.09,.97), "brick"),
              c.box((.21,.24,.083), (.58,.09,1.26), "stone_light"),
              c.box((.24,.074,.47), (.24,-.59,.235), "door"),
              c.box((.34,.17,.065), (.24,-.67,.033), "stone_light"),
              c.cylinder(.093,.036,(.85,-.1,.77),"#FFCF55",8,(0,90,0))]
    for s in (-1, 1):
        parts += [c.box((1.32,.78,.092), (.29,-.1+s*.286,.867), "roof_red", (s*-39,0,0)),
                  c.box((1.33,.068,.09), (.29,-.1+s*.59,.62), "roof_red_dark"),
                  c.box((.21,.052,.26), (.28+s*.35,-.58,.37), "wood_dark"),
                  c.box((.15,.057,.2), (.28+s*.35,-.59,.37), "#FFDE86"),
                  c.box((.05,.19,.24), (.85,-.1+s*.23,.37), "wood_dark"),
                  c.box((.06,.13,.18), (.86,-.1+s*.23,.37), "#FFC35B")]
    return parts


def sign():
    parts = [c.box((.115,.13,1.12), (0,0,.56), "wood_dark"),
             c.cone(.139,0,.19,(0,0,1.21),"roof_red",4,(0,0,45)),
             c.box((.19,.19,.18), (0,0,.09), "stone")]
    outline = [(-.55,.86), (-.34,.69), (.49,.69), (.49,1.03), (-.34,1.03)]
    verts = [(x,y,z) for y in (-.154,-.053) for x,z in outline]
    parts.append(c.mesh(verts, [(0,1,2,3,4),(9,8,7,6,5)] +
                        [(i,i+5,(i+1)%5+5,(i+1)%5) for i in range(5)], "wood_light"))
    # Painted ELM lettering, readable without a font or texture.
    for x, z, w, h, tilt in [(-.25,.86,.035,.21,0), (-.17,.86,.11,.033,0),
                             (-.17,.95,.14,.034,0), (-.17,.77,.14,.034,0),
                             (-.03,.86,.035,.21,0), (.047,.77,.13,.034,0),
                             (.19,.86,.035,.21,0), (.39,.86,.035,.21,0),
                             (.242,.895,.036,.157,-39), (.338,.895,.036,.157,39)]:
        parts.append(c.mesh([(-w/2,0,-h/2),(w/2,0,-h/2),(w/2,0,h/2),(-w/2,0,h/2)],
                            [(0,1,2,3)], "#512F26", (x,-.158,z)))
        parts[-1].rotation_euler.y = tilt*tau/360
    return parts


MODELS = {
    "border_ridge": (ridge, (4,2), 500),
    "border_ridge_2": (lambda: ridge(True), (4,2), 500),
    "border_mountain": (mountain, (6,6), 400),
    "border_mountain_2": (lambda: mountain(True), (6,6), 400),
    "border_cliff": (cliff, (4,2), 120),
    "far_farmland": (farmland, (6,6), 300),
    "far_farmland_2": (lambda: farmland(True), (6,6), 300),
    "far_farmhouse": (farmhouse, (2,2), 400),
    "road_sign_west": (sign, (1,1), 100),
    "forest_clump": (forest, (4,4), 800),
    "forest_clump_2": (lambda: forest(True), (4,4), 800),
}


if __name__ == "__main__":
    for name in c.requested(MODELS):
        build, size, budget = MODELS[name]
        c.reset_scene()
        c.finish_model(name, build(), footprint=size, max_tris=budget)
