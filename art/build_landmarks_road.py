"""The landmarks of the road: the travellers' inn, the stone bridge and the gate of the ancients.

    Blender -b -t 5 --factory-startup --python art/build_landmarks_road.py [-- <name>_<step> ...]

How the landmarks are made, and what their four steps are, stands in art/landkit.py. The old road runs along X, through the
gate and over the bridge; the inn stands beside it, its front (-Y) to the road.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from landkit import *  # noqa: F401,F403
from landkit import landmarks


# ---- The travellers' inn -----------------------------------------------------------------------------

INN_WOOD, PLASTER = "#6E4826", "#F6E7C6"
TILE = ("#8E3B2C", "#C95A3C", "#B34A33", "#DB7248")
IX, IY, IW, ID = -.12, .3, 1.7, 1.24  # the middle of the house, its width and depth


def inn_walls(rows, broken=False, seed=800, hidden=True):
    """The ground floor of field stone, with a doorway to the road and a window beside it."""
    k = 0
    for row in range(rows):
        z = .26*row
        shift = .1 if row % 2 else 0
        front = [(-.7+shift, .34), (-.36+shift, .3), (.5-shift, .32), (.76, .22)] if row < 3 else [(-.62, .5), (-.1, .54), (.45, .56)]
        side = [(-.42+shift, .36), (0, .42), (.42-shift, .36)]
        for u, w in front:
            k += 1
            if broken and (k*5+row*3) % 7 < row*2:
                continue
            quay_stone(IX+u, IY-ID/2, z, w, .2, .26, seed+k, (0, 0), 0, 0, STONE)
        for u, w in side:
            for s in (-1, 1):
                k += 1
                if broken and (k*5+row*3) % 7 < row*2+(s < 0) or not hidden and s < 0:
                    continue
                quay_stone(IX+s*IW/2, IY+u, z, .2, w, .26, seed+k, (0, 0), 0, 0, STONE)
        k += 1
        if hidden and not (broken and row > 1):
            quay_stone(IX, IY+ID/2, z, IW, .2, .26, seed+k, (0, 0), 0, 0, STONE)


def inn_chimney(top, crooked=0.):
    n = round(top/.3)
    for i in range(n):
        w = .44-.16*i/n
        quay_stone(IX-IW/2-.08+crooked*math.sin(i*1.1), IY+.06, .3*i, w, w*1.05, .31, 860+i, (0, 0), 6*(-1)**i, 0, ("#7B6F62", "#A89A88", "#CFC1AB"))
    box((.32, .34, .07), (IX-IW/2-.08+crooked*math.sin(n*1.1), IY+.06, .3*n+.03), "#6B6257")


def travellers_inn_0():
    inn_walls(3, True)
    inn_chimney(2.5, .05)
    # Charred beams have fallen in, thorns took the parlour, the sign hangs by one hook.
    char = "#4A3A2E"
    beam((IX-.5, IY-.3, .1), (IX+.5, IY+.4, 1.15), .1, char)
    beam((IX+.7, IY-.4, .75), (IX-.1, IY+.2, .16), .09, char)
    beam((IX-.7, IY+.5, .8), (IX+.3, IY+.1, .3), .08, "#5B4838")
    bramble([((.3, .3, .3), .3), ((.02, .52, .38), .27), ((.5, .62, .3), .24)], 21, 56, ("#2F4A26", "#5C7C38", "#93AC56"))
    bramble([((-1.02, -.4, .16), .22), ((-1.16, -.2, .14), .17)], 22, 26, ("#2F4A26", "#5C7C38", "#93AC56"))
    beam((1.12, -.9, 0), (1.2, -.86, 1.25), .08, "#6E5B45")
    beam((1.2, -.86, 1.16), (.82, -.98, 1.2), .06, "#6E5B45")
    box((.04, .3, .24), (.9, -.98, .92), "#7D6A50", (0, 32, 72))
    for i, (x, y, w) in enumerate(((-.1, -.78, .24), (.5, -.72, .2), (-.6, -.95, .26), (1.2, .5, .24))):
        quay_stone(x, y, 0, w, w*.8, w*.7, 880+i, (10, -12), 41*i, 0, STONE)
    # A wheel of the last cart leans on the wall.
    rim((.72, -.5, .3), (.35, -1, .35), .2, .27, .05, 0, tau, 9, "#6E5B45")


def travellers_inn_1():
    inn_walls(3)
    inn_chimney(2.5, .03)
    disc(IX, IY, .02, .8, "#9C8258", 8)
    for i in range(6):
        quay_stone(.92+.26*(i % 3)-.2, -1.0+.02*i, .0+.2*(i//3), .23, .22, .19, 890+i, (0, 0), 4*i, 0, STONE)
    for i in range(5):
        box((.8, .12, .045), (-.86, -.98+.03*i, .03+.05*i), PLANK[i % 2], (0, 0, 3*i-5))
    beam((1.12, .3, 0), (1.12, .3, 1.2), .07, b.light)
    beam((.2, -.62, 0), (.34, -.48, .82), .04, b.wood)
    box((.17, .03, .19), (.19, -.64, .1), IRON, (0, 0, 40))


def inn_frame():
    """The posts and rafters of the upper floors: the upper one reaches out over the lower."""
    z, w, d = .8, IW/2+.1, ID/2+.12
    for dx in (-w, 0, w):
        for s in (-1, 1):
            beam((IX+dx, IY+s*d, z), (IX+dx, IY+s*d, z+.86), .08, b.light)
        for s in (-1, 1):
            beam((IX+dx, IY+s*d, z+.86), (IX+dx, IY, z+1.9), .07, b.light)
    for zz in (z+.03, z+.86):
        for s in (-1, 1):
            beam((IX-w-.05, IY+s*d, zz), (IX+w+.05, IY+s*d, zz), .08, INN_WOOD)
            beam((IX+s*w, IY-d, zz), (IX+s*w, IY+d, zz), .08, INN_WOOD)
    beam((IX-w-.08, IY, z+1.9), (IX+w+.08, IY, z+1.9), .08, INN_WOOD)


def travellers_inn_2():
    inn_walls(3)
    inn_chimney(3.0, .03)
    inn_frame()
    posts = ((-.86, -.92), (.3, -.92), (1.2, -.86))
    scaffold(posts, 1.95, ((posts[0], posts[1], 1.0), (posts[1], posts[2], 1.0)), .16, (((*posts[0], .1), (*posts[1], .95)), ((*posts[2], .1), (*posts[1], .95))))
    ladder((1.36, -1.16, 0), (1.02, -.9, 1.04))
    for i in range(4):
        box((.7, .12, .045), (-.9, -1.22+.03*i, .03+.05*i), PLANK[i % 2], (0, 0, 4*i-6))


def slope(p, q, rows, colors, lip=.05):
    """A roof slope from its eaves (two points) to its ridge (two points), in courses of tiles."""
    (a, e), (u, w) = [[Vector(k) for k in pair] for pair in (p, q)]
    for i in range(rows):
        t0, t1 = i/rows, (i+1)/rows
        n = (e-a).cross(u-a).normalized()
        if n.z < 0:
            n = -n
        l0, r0, l1, r1 = a.lerp(u, t0)+n*lip, e.lerp(w, t0)+n*lip, a.lerp(u, t1), e.lerp(w, t1)
        col = colors[i % len(colors)]
        flat([l0, r0, r1, l1], col)
        flat([l0, r0, r0-n*lip, l0-n*lip], colors[0])


def travellers_inn_3():
    # The walls nobody sees are left out.
    inn_walls(3, hidden=False)
    box((.1, ID, .8), (IX-IW/2+.05, IY, .4), STONE[1])
    box((IW, .1, .8), (IX, IY+ID/2-.05, .4), STONE[1])
    inn_chimney(3.3, .03)
    z, w, d = .8, IW/2+.1, ID/2+.12
    # The door under a little roof, lamps beside it.
    box((.34, .06, .6), (IX+.08, IY-ID/2-.05, .34), "#2F6F92")
    box((.06, .04, .06), (IX+.18, IY-ID/2-.1, .34), GOLD)
    box((.26, .05, .26), (IX-.52, IY-ID/2-.1, .5), LIT)
    # Upper floor: plaster between dark timbers, a row of warm windows, flower boxes.
    box((2*w, 2*d, .88), (IX, IY, z+.44), PLASTER)
    for dx in (-w, -w/2+.02, 0, w/2-.02, w):
        box((.08, .05, .86), (IX+dx, IY-d-.01, z+.43), INN_WOOD)
    for dy in (-d, 0, d):
        box((.05, .08, .86), (IX+w+.01, IY+dy, z+.43), INN_WOOD)
    for zz in (z+.03, z+.86):
        box((2*w+.1, .07, .08), (IX, IY-d-.01, zz), INN_WOOD)
        box((.07, 2*d+.1, .08), (IX+w+.01, IY, zz), INN_WOOD)
    for dx in (-.69, -.24, .24, .69):
        box((.25, .03, .34), (IX+dx, IY-d-.02, z+.47), LIT)
        box((.3, .1, .08), (IX+dx, IY-d-.06, z+.25), "#8A5A33")
        heap(IX+dx, IY-d-.07, z+.28, .1, ("#E9704B", "#F2C14E", "#D86C93", "#FFF6E2")[int(dx*2+2) % 4])
    for dy in (-.36, .36):
        box((.03, .26, .34), (IX+w+.02, IY+dy, z+.47), LIT_SIDE)
    # A steep roof of clay tiles, a gable to the east, and a cross gable over the door.
    top, e = z+1.98, .13
    for s in (-1, 1):
        slope(((IX-w-e, IY+s*(d+e), z+.8), (IX+w+e, IY+s*(d+e), z+.8)), ((IX-w-e, IY, top), (IX+w+e, IY, top)), 5 if s < 0 else 1, TILE)
    flat([(IX+w, IY-d, z+.88), (IX+w, IY+d, z+.88), (IX+w, IY, top-.06)], PLASTER)
    beam((IX+w+.02, IY, z+.88), (IX+w+.02, IY, top-.1), .07, INN_WOOD)
    box((.03, .26, .26), (IX+w+.02, IY-.0, z+1.2), LIT_SIDE)
    beam((IX-w-e, IY, top+.02), (IX+w+e, IY, top+.02), .1, TILE[0])
    gx, gw, gy, gz = IX-.05, .4, IY-d-.1, z+1.58
    flat([(gx-gw, gy, z+.92), (gx+gw, gy, z+.92), (gx+gw, gy, z+1.2), (gx, gy, gz), (gx-gw, gy, z+1.2)], PLASTER)
    box((.26, .03, .28), (gx, gy-.01, z+1.12), LIT)
    for s in (-1, 1):
        flat([(gx+s*(gw+.1), gy-.1, z+1.1), (gx, gy-.1, gz+.06), (gx, IY-.1, gz+.06), (gx+s*(gw+.1), IY-.42, z+1.1)], TILE[1 if s < 0 else 3])
        beam((gx+s*(gw+.1), gy-.1, z+1.08), (gx, gy-.1, gz+.05), .055, INN_WOOD)
    # The round stair tower at the corner, with a pointed hat and a flag: so the inn is known from afar.
    tx, ty, tr = IX+w+.12, IY-d+.02, .36
    cyl(tr, 2.2, (tx, ty, 1.1), "#D9CDB4", 10)
    cyl(tr+.03, .1, (tx, ty, .06), STONE[1], 10)
    cone(tr+.04, tr+.1, .1, (tx, ty, 2.2), INN_WOOD, 10)
    cone(tr+.2, .02, 1.1, (tx, ty, 2.78), TILE[1], 10)
    cone(tr+.21, tr+.07, .26, (tx, ty, 2.37), TILE[0], 10)
    for a, zz in ((FACE-.3, .95), (FACE+.35, 1.45), (FACE-.2, 1.92)):
        box((.04, .16, .24), (tx+tr*cos(a), ty+tr*sin(a), zz), LIT, (0, 0, math.degrees(a)))
    flag(tx, ty, 3.2, .5, "#2F6F92", .85)
    # The sign over the road: a golden moon on blue. A bench, casks and a trough for the horses.
    beam((-1.16, -.92, 0), (-1.16, -.92, 1.35), .08, INN_WOOD)
    beam((-1.16, -.92, 1.28), (-.62, -.98, 1.28), .06, INN_WOOD)
    box((.4, .05, .4), (-.82, -.97, 1.02), "#2F4F7C")
    cyl(.13, .07, (-.82, -.97, 1.02), GOLD, 10, (90, 0, 0))
    cyl(.1, .08, (-.77, -.975, 1.05), "#2F4F7C", 10, (90, 0, 0))
    lantern(IX-.18, IY-ID/2-.16, .82, 1.3, .06)
    lantern(-1.16, -.98, 1.28, 1.4, .1)
    b.barrel(.42, -.72, .13)
    b.barrel(.66, -.86, .11)
    box((.66, .2, .07), (-.5, -.92, .24), b.light)
    for dx in (-.24, .24):
        box((.07, .18, .22), (-.5+dx, -.92, .11), INN_WOOD)


def travellers_inn_far(step):
    w, d, z = IW/2+.1, ID/2+.12, .8
    slab(IX, IY, 0, IW, ID, .55 if step == 0 else .8, "#5C5A3C" if step == 0 else "#9C8258", STONE[1], STONE[0])
    slab(IX-IW/2-.08, IY+.06, 0, .38, .4, (2.4, 2.4, 3.0, 3.3)[step], "#6B6257", "#A89A88", "#7B6F62")
    if step == 0:
        horn(.25, .4, .3, .5, 0, .6, "#5C7C38", 5)
    elif step == 1:
        slab(1.0, -.98, 0, .7, .24, .36, STONE[2], STONE[1])
    if step < 2:
        return
    top = z+1.98
    wall, side_, roof, gable = (PLASTER, "#D9C7A0", TILE[1], PLASTER) if step == 3 else (b.light, b.wood, "#D9A768", b.wood)
    slab(IX, IY, z, 2*w, 2*d, .88, wall, wall, side_)
    flat([(IX-w-.1, IY-d-.13, z+.8), (IX+w+.1, IY-d-.13, z+.8), (IX+w+.1, IY, top), (IX-w-.1, IY, top)], roof)
    flat([(IX+w, IY-d, z+.8), (IX+w, IY+d, z+.8), (IX+w, IY, top)], gable)
    if step == 3:
        flat([(IX-.7, IY-d-.04, z+.3), (IX+.7, IY-d-.04, z+.3), (IX+.7, IY-d-.04, z+.62), (IX-.7, IY-d-.04, z+.62)], LIT)
        horn(IX+w+.12, IY-d+.02, 0, .38, .38, 2.2, "#D9CDB4", 5)
        horn(IX+w+.12, IY-d+.02, 2.15, .58, 0, 1.2, TILE[1], 5)
        flat([(IX-.5, IY-d-.2, z+1.05), (IX-.05, IY-d-.2, z+1.62), (IX-.05, IY-.1, z+1.62)], TILE[0])
        flat([(IX+.4, IY-d-.2, z+1.05), (IX-.05, IY-d-.2, z+1.62), (IX-.05, IY-.1, z+1.62)], TILE[3])
    else:
        for x, y in ((-.86, -.92), (1.2, -.86)):
            flat([(x-.05, y-.05, 0), (x+.05, y+.05, 0), (x+.05, y+.05, 1.95), (x-.05, y-.05, 1.95)], b.light)


# ---- The stone bridge -----------------------------------------------------------------------------------

BROOK = ("#3F8FA3", "#6DB9C4", "#BFE6E4")
SPAN, DECK = .74, .52  # half of the arch's width, and of the deck's
PIER = ("#6E675B", "#A79D8B", "#D6CCB8")


def crown_z(x):
    """How high the roadway lies: the bridge climbs to its middle and down again."""
    return .06+1.06*math.cos(max(-1, min(1, x/1.5))*math.pi/2)**1.25


def arch_z(x):
    return .96*math.sqrt(max(0, 1-(x/SPAN)**2)) if abs(x) < SPAN else 0


def brook(murky=False):
    """The water under it widens to a pool on either side."""
    col = ("#4C6F62", "#5E8574", "#7C9C86") if murky else BROOK
    line = ((-1.5, .3), (-1.25, .56), (-.8, .62), (-.3, .5), (.3, .5), (.8, .62), (1.25, .58), (1.5, .34))
    for k, (z, q) in enumerate(((.03, 1), (.036, .55))):
        v = [(s*w*q+.06*sin(3*y), y, z) for s in (-1, 1) for y, w in (line if s < 0 else reversed(line))]
        c.mesh(v, [tuple(reversed(range(len(v))))], col[k])
    rnd = random.Random(4)
    for y, w in line:
        for s in (-1, 1):
            if abs(y) < .55:
                continue
            q = rnd.uniform(.16, .27)
            quay_stone(s*(w+.09), y*.98, 0, q, q*.9, rnd.uniform(.1, .2), int(900+y*20+s), (0, 0), rnd.uniform(0, 90), .6)


def bridge_body(x0, x1, n, paint, top=crown_z, parapet=.2, rough=0., seed=1):
    """A stretch of the bridge between x0 and x1: both faces, the vault, the roadway between its walls."""
    xs = [x0+(x1-x0)*i/n for i in range(n+1)]
    v, f = [], []
    jag = lambda x, k: rough*noise.noise(Vector((x*4, k, seed)))
    for x in xs:
        lo, hi = arch_z(x), max(top(x), .05)
        lo = min(lo, hi-.08)
        p = hi+parapet*(1 if hi > .16 else .6)
        for y, z in ((-DECK, lo), (-DECK, p+jag(x, 1)), (-DECK+.11, p+jag(x, 1)), (-DECK+.11, hi), (DECK-.11, hi), (DECK-.11, p+jag(x, 5)), (DECK, p+jag(x, 5)), (DECK, lo)):
            v.append((x, y, z))
    for i in range(n):
        a, e = 8*i, 8*i+8
        f += [(a+k, e+k, e+k+1, a+k+1) for k in range(7)]
        f.append((a+7, e+7, e, a))
    f += [tuple(range(8)), tuple(8*n+k for k in reversed(range(8)))]
    return painted(c.mesh(v, f, "white"), paint, 30)


def masonry(moss, palette=PIER, road=None):
    tone = stones(3, moss, palette)

    def paint(p, n):
        if road and n.z > .8 and abs(p.y) < DECK-.05:
            return Vector(c.hex_rgb(road)).lerp(tone(p, n), .3)
        # Courses of stone.
        row = .12 if int(p.z/.17+(p.x > 0)*.3) % 2 else -.06
        return tone(p, n)*(1+row)
    return paint


def voussoirs(which, col=("#C9BEA6", "#E4DAC4")):
    """The wedge stones round the arch, on the side to the camera."""
    n = 11
    for i in which:
        a = math.pi*(i+.5)/n
        x, z = (SPAN+.07)*cos(a), (.96+.07)*sin(a)
        box((.17, .12, .235), (x, -DECK-.02, max(.1, z)), col[i % 2] if i != 5 else "#F2C14E" if len(col) > 2 else "#FFF6E2", (0, math.degrees(math.atan2(cos(a)*.96, sin(a)*SPAN)), 0))


def stone_bridge_0():
    brook(True)
    paint = masonry(1.2, STONE)
    broken = lambda x: crown_z(x)*(1-.35*smooth(.95, .6, abs(x)))
    bridge_body(-1.5, -.62, 5, paint, broken, .14, .16, 1)
    bridge_body(.72, 1.5, 4, paint, broken, .12, .2, 2)
    # Its middle lies in the brook; someone has laid a plank across the stones.
    for i, (x, y, z, w, t) in enumerate(((-.2, -.28, 0, .4, 14), (.24, .16, 0, .44, -20), (.1, -.62, 0, .32, 24), (-.34, .3, 0, .3, -12), (.48, -.42, 0, .28, 18), (-.1, .74, 0, .26, 8))):
        quay_stone(x, y, z, w, w*.72, w*.72, 930+i, (t, -t*.6), 33*i, .7, STONE)
    box((1.7, .2, .05), (.02, -.02, .46), "#8A7354", (4, 7, 6))
    bramble([((-1.1, -.5, .5), .22), ((-.92, -.56, .3), .18), ((-1.28, -.46, .3), .17)], 31, 36, ("#2F4A26", "#5C7C38", "#93AC56"))
    bramble([((1.2, .42, .52), .2), ((1.05, .5, .4), .16)], 32, 22, ("#2F4A26", "#5C7C38", "#93AC56"))
    for x, y in ((.92, -1.12), (1.0, -1.0), (.86, -.98), (-.9, 1.1)):
        cone(.022, 0, .5, (x, y, .25), "#7C9A4A", 4, (6, 9, 0))


def stone_bridge_1():
    brook()
    paint = masonry(.4)
    cut = lambda x: min(crown_z(x), .62+.0*x)
    bridge_body(-1.5, -.66, 5, paint, cut, .02, 0, 1)
    bridge_body(.66, 1.5, 5, paint, cut, .02, 0, 2)
    # A footway of planks on trestles; the old stones wait on the bank.
    for i in range(3):
        o = beam((-.86, -.2+.2*i, .68), (.86, -.2+.2*i, .68), .05, PLANK[i % 2])
        o.scale.x *= 3.4
    for x in (-.22, .22):
        for s in (-1, 1):
            beam((x, s*.42, 0), (x, s*.2, .66), .065, b.wood)
        beam((x, -.34, .3), (x, .34, .3), .05, b.wood)
    for i in range(7):
        quay_stone(-1.32+.25*(i % 4)+.12*(i//4), -1.2+.02*i, .2*(i//4), .23, .23, .19, 950+i, (0, 0), 3*i, 0, PIER)


def stone_bridge_2():
    brook()
    paint = masonry(.2)
    bridge_body(-1.5, -.42, 6, paint, crown_z, .02, 0, 1)
    bridge_body(.52, 1.5, 5, paint, crown_z, .02, 0, 2)
    # The arch grows over its wooden centre from both sides; the keystone hangs ready.
    rim((0, 0, 0), (0, -1, 0), SPAN-.2, SPAN-.08, 2*DECK, .25, math.pi-.25, 9, b.light, b.wood).scale.z = 1.3
    for a in (.6, 1.1, math.pi/2, math.pi-1.1, math.pi-.6):
        for s in (-1, 1):
            beam((0, s*(DECK-.08), .06), ((SPAN-.1)*cos(a), s*(DECK-.08), (SPAN-.1)*1.3*sin(a)), .05, b.wood)
    voussoirs((0, 1, 2, 3, 7, 8, 9, 10))
    top = Vector((.05, -.1, 2.35))
    for q in ((-.75, -1.15, 0), (.95, -1.0, 0), (.15, 1.2, 0)):
        beam(q, top, .065, b.light)
    beam(top, top-Vector((0, 0, .8)), .024, b.dark)
    quay_stone(top.x, top.y, top.z-1.06, .3, .44, .26, 970, (0, 0), 10, 0, PIER)
    ladder((-1.02, -1.0, 0), (-.72, -.62, 1.0))
    for i in range(3):
        quay_stone(1.18-.02*i, -1.28+.26*i, 0, .24, .23, .19, 975+i, (0, 0), 5*i, 0, PIER)


def stone_bridge_3():
    brook()
    bridge_body(-1.5, 1.5, 18, masonry(.12, ("#8A8170", "#BFB49E", "#E9E0CC"), "#D9BE8C"), crown_z, .22)
    voussoirs(range(11), ("#D9CDB4", "#F3EAD6", ""))
    # A pillar with a lamp at each corner, and two tall ones on the crown with banners across the way.
    for x in (-1.3, 1.3):
        for s in (-1, 1):
            y = s*(DECK-.04)
            z = crown_z(x)
            box((.24, .24, z+.56), (x, y, (z+.56)/2), "#CFC4AD")
            box((.3, .3, .07), (x, y, z+.58), "#F3EAD6")
            cyl(.085, .17, (x, y, z+.7), LIT, 6)
            cone(.15, .02, .15, (x, y, z+.86), "#2F6F92", 6)
    for s in (-1, 1):
        y = s*(DECK-.03)
        box((.2, .2, .34), (0, y, 1.42), "#F3EAD6")
        cone(.05, .03, .92, (0, y, 1.98), INN_WOOD, 6)
        ball(.06, (0, y, 2.47), GOLD, 1)
    beam((0, -DECK, 2.36), (0, DECK, 2.36), .04, INN_WOOD)
    with b.moving("banner", (0, 0, 2.36), (0, 1, 0)):
        for k, col in ((-1, "#D2512E"), (0, "#F2C14E"), (1, "#2F6F92")):
            y = k*.3
            c.mesh([(0, y-.13, 2.35), (0, y+.13, 2.35), (0, y+.13, 1.98), (0, y, 1.86), (0, y-.13, 1.98)], [(0, 1, 2, 3, 4), (4, 3, 2, 1, 0)], col)
    # Water lilies, reeds, and a duck house of a stone on the bank.
    for x, y, q in ((.3, -1.05, .13), (.08, -1.22, .1), (-.3, -.92, .11), (.34, 1.1, .12)):
        cone(q, q*.9, .02, (x, y, .05), "#5E9A4B", 7)
        cone(.045, .02, .07, (x+.03, y, .09), "#F4B6C8", 5)
    for x, y in ((.92, -1.14), (1.0, -1.02), (.84, -1.0), (-.94, 1.08), (-.86, -1.22)):
        cone(.022, 0, .52, (x, y, .26), "#7C9A4A", 4, (5, 8, 0))
        cyl(.03, .1, (x+.02, y-.02, .46), "#7B4F2E", 5)


def stone_bridge_far(step):
    water = "#4C6F62" if step == 0 else BROOK[1]
    flat([(-.55, -1.4, .03), (.55, -1.4, .03), (.6, 0, .03), (.55, 1.4, .03), (-.55, 1.4, .03), (-.6, 0, .03)], water)
    face, road = ("#968C7A", "#8A9160") if step == 0 else ("#BFB49E", "#D9BE8C")
    line = {0: ((-1.5, -1.05, -.66), (.76, 1.1, 1.5)), 1: ((-1.5, -1.1, -.66), (.66, 1.1, 1.5)), 2: ((-1.5, -1.0, -.45), (.5, 1.0, 1.5)), 3: ((-1.5, -1.0, -.5, 0, .5, 1.0, 1.5),)}[step]
    for part in line:
        for a, e in zip(part, part[1:]):
            h = lambda x: min(crown_z(x), (.55, .62, 9, 9)[step])
            wall = .2 if step == 3 else 0
            flat([(a, -DECK, arch_z(a)), (e, -DECK, arch_z(e)), (e, -DECK, h(e)+wall), (a, -DECK, h(a)+wall)], face)
            flat([(a, -DECK, h(a)+wall), (e, -DECK, h(e)+wall), (e, DECK, h(e)), (a, DECK, h(a))], road)
        if step < 3:
            for x in (part[-1],) if part[0] < 0 else (part[-1],):
                flat([(x, -DECK, arch_z(x)), (x, DECK, arch_z(x)), (x, DECK, h(x)), (x, -DECK, h(x))], STONE[0])
    if step == 0:
        slab(.1, -.1, 0, .6, .5, .26, "#A79D8B", "#7D7466", "#6E675B")
    elif step == 1:
        flat([(-.8, -.3, .68), (.8, -.3, .68), (.8, .3, .68), (-.8, .3, .68)], b.light)
    elif step == 2:
        for q in ((-.75, -1.15), (.95, -1.0)):
            flat([(q[0]-.05, q[1], 0), (q[0]+.05, q[1], 0), (.09, -.1, 2.35), (.0, -.1, 2.35)], b.light)
        flat([(-.5, -DECK, .75), (.5, -DECK, .75), (.4, -DECK, 1.0), (-.4, -DECK, 1.0)], b.wood)
    else:
        for x in (-1.3, 1.3):
            slab(x, -DECK, 0, .26, .26, crown_z(x)+.62, LIT, "#F3EAD6", "#CFC4AD")
        flat([(0, -DECK, 1.9), (0, DECK, 1.9), (0, DECK, 2.4), (0, -DECK, 2.4)], "#D2512E")


# ---- The gate of the ancients ------------------------------------------------------------------------------

GATE = ("#77705F", "#B5AA92", "#E2D8C0")
WAY, POST = .74, .62  # half the opening, and the thickness of a pier
SPRING = 1.72         # where the arch begins


def pier(s, h, moss=.2, lean=0., seed=0, broken=False):
    """One of its two great piers, in courses that step back."""
    y = s*(WAY+POST/2)
    n = max(1, round(h/.43))
    for i in range(n):
        w = .02*(n-i)
        d = POST+w-(.1 if i > 3 else 0)
        o = quay_stone(.02*lean*i, y+(.05*s if i > 3 else 0), h/n*i, .72+w, d, h/n+.015, 1000+seed+i+(20 if s > 0 else 0), (0, lean*.5), (3*(-1)**i if broken else 0), 0, GATE)
        if moss:
            tone = stones(9+i, moss, GATE)
            layer = o.data.attributes["Tint"]
            for q in o.data.vertices:
                layer.data[q.index].vector = tone(q.co+Vector((0, 0, .2 if q.co.z > h*.8 else 0)), q.normal)


def gate_arch(which, n=9, y=0., z=SPRING, r=WAY, depth=.66, colors=None):
    colors = colors or ("#C9BEA6", "#DDD2BA")
    for i in which:
        a, e = math.pi*i/n, math.pi*(i+1)/n
        rim((0, y, z), (1, 0, 0), r, r+.34, depth, a+.012, e-.012, 1, colors[i % 2], GATE[0])


def sun(at, r, axis=(1, 0, 0), rays=12, tilt=None, gold=GOLD, face="#FFD98A"):
    """The disc of the sun that crowns the gate."""
    before = set(b.parts())
    o = cyl(r, .12, (0, 0, 0), gold, 12)
    o.rotation_euler = (0, math.pi/2, 0)
    o = cyl(r*.7, .16, (0, 0, 0), face, 12)
    o.rotation_euler = (0, math.pi/2, 0)
    for i in range(rays):
        a, w = tau*i/rays, math.pi/rays*.72
        q = [(.0, r*.98*cos(a-w), r*.98*sin(a-w)), (.0, r*.98*cos(a+w), r*.98*sin(a+w)), (.0, r*(1.42 if i % 2 == 0 else 1.24)*cos(a), r*(1.42 if i % 2 == 0 else 1.24)*sin(a))]
        c.mesh([(.04, y, z) for _, y, z in q]+[(-.04, y, z) for _, y, z in q], [(0, 1, 2), (5, 4, 3), (0, 3, 4, 1), (1, 4, 5, 2), (2, 5, 3, 0)], gold)
    m = Matrix.Translation(at) @ (Euler([math.radians(t) for t in tilt]).to_matrix().to_4x4() if tilt else Matrix.Identity(4))
    b.bpy.context.view_layer.update()
    for o in later(before):
        o.matrix_world = m @ o.matrix_world


def signs(s, lit):
    """Old signs down the front of a pier."""
    y = s*(WAY+POST/2)
    col = "#6FD8FF" if lit else "#6B6353"
    x = .405
    for k, z in enumerate((.52, .92, 1.32)):
        q = {0: [(0, .13), (.11, 0), (0, -.13), (-.11, 0)], 1: [(-.12, .1), (.12, .1), (0, -.12)], 2: [(-.05, .13), (.05, .13), (.05, -.13), (-.05, -.13)]}[k]
        flat([(x, y+u, z+w) for u, w in q], col)


def ancient_gate_0():
    pier(1, 2.15, 1, 1.5, 0, True)
    pier(-1, 1.0, 1, 0, 40, True)
    signs(1, False)
    gate_arch((0, 1), depth=.6)
    # The other half lies beside the way, and the sun has rolled into the grass.
    for i, (x, y, w, d, h, t) in enumerate(((.86, -1.12, .5, .4, .36, 12), (-.72, -1.2, .46, .4, .34, -14), (1.2, -.78, .32, .3, .24, 20), (-1.12, .92, .5, .42, .34, 10), (-.62, -.76, .3, .26, .22, -10), (1.05, 1.1, .36, .32, .26, 12))):
        quay_stone(x, y, 0, w, d, h, 1100+i, (t, -t*.7), 37*i, 0, GATE)
    sun((1.02, .52, .3), .36, tilt=(0, -58, -28), rays=10, gold="#9C8447", face="#B79C5A")
    bramble([((.1, 1.06, 2.3), .24), ((-.08, 1.2, 2.18), .2), ((.24, 1.24, 2.1), .17)], 41, 40, ("#2F4A26", "#5C7C38", "#93AC56"))
    bramble([((.3, -1.05, 1.08), .2), ((.42, -.96, .82), .18), ((.44, -1.1, .5), .17)], 42, 36, ("#2F4A26", "#5C7C38", "#93AC56"))
    limb(((.4, .95, 2.1), (.44, .84, 1.5), (.42, .92, .8)), .035, .015, lambda p, n: WEED, 3, False)


def ancient_gate_1():
    pier(1, 1.72, .15)
    pier(-1, 1.28, .15, 0, 40)
    signs(1, False)
    sun((.92, .98, .56), .36, tilt=(0, -14, -20), rays=10, gold="#C9A74A", face="#E3C878")
    for i in range(9):
        k = i % 4
        quay_stone(.98-.0*k, -1.3+.27*k, .23*(i//4), .3, .25, .22, 1120+i, (0, 0), 3*i, 0, GATE)
    for i in range(4):
        quay_stone(-1.05+.05*(i//2), .5+.4*(i % 2)+.1*(i//2), .24*(i//2), .4, .34, .25, 1140+i, (0, 0), 8*i-10, 0, ("#8A8270", "#C9BEA6", "#EDE4CE"))
    ladder((.62, -.9, 0), (.42, -1.05, 1.3))


def ancient_gate_2():
    for s in (-1, 1):
        pier(s, SPRING, .08, 0, 40 if s < 0 else 0)
        signs(s, False)
    # The wooden centre carries the first stones of the arch; the sun hangs from the crane.
    rim((0, 0, SPRING), (1, 0, 0), WAY-.12, WAY-.02, .5, 0, math.pi, 9, b.light, b.wood)
    for a in (0, .8, math.pi/2, math.pi-.8):
        beam((0, 0, SPRING), (0, (WAY-.1)*cos(a), SPRING+(WAY-.1)*sin(a)), .06, b.wood)
    for s in (-.5, .5):
        beam((0, s, 0), (0, s, SPRING), .07, b.wood)
    gate_arch((0, 1, 2, 6, 7, 8))
    posts = ((.62, -1.38), (.62, -.62), (.62, 1.36))
    scaffold(posts, 2.9, ((posts[0], posts[1], 1.5), (posts[0], posts[1], 2.35)), .16, (((*posts[0], .1), (*posts[1], 1.45)), ((*posts[1], 1.55), (*posts[0], 2.3))))
    beam((-.1, 1.1, 1.7), (-.1, 1.1, 3.3), .08, b.wood)
    beam((-.1, 1.2, 3.1), (.5, .1, 3.5), .07, b.light)
    beam((.5, .1, 3.5), (.5, .1, 3.02), .024, b.dark)
    sun((.5, .1, 2.68), .3, rays=8)
    ladder((.98, -1.2, 0), (.7, -1.1, 1.55))


def ancient_gate_3():
    for s in (-1, 1):
        pier(s, SPRING, 0, 0, 40 if s < 0 else 0)
        signs(s, True)
        y = s*(WAY+POST/2+.02)
        # Capitals, and on each pier a tall shoulder that steps up to the sun.
        box((.86, POST+.16, .12), (0, y, SPRING+.05), "#F3EAD6")
        for i, (h, w) in enumerate(((.42, .56), (.34, .42), (.26, .28))):
            z = SPRING+.11+sum((.42, .34, .26)[:i])
            quay_stone(0, y-s*.0+s*(.1-.05*i), z, .6-.07*i, w, h+.01, 1200+i+(9 if s > 0 else 0), (0, 0), 0, 0, GATE)
        cone(.13, 0, .34, (0, y+s*.0, SPRING+1.28), GOLD, 5)
    gate_arch(range(9))
    # Over the arch a heavy crown stone, on it the sun.
    quay_stone(0, 0, SPRING+WAY+.28, .66, 1.42, .24, 1230, (0, 0), 0, 0, GATE)
    box((.76, 1.56, .1), (0, 0, SPRING+WAY+.57), "#F3EAD6")
    sun((0, 0, SPRING+WAY+1.06), .4)
    # Banners on the piers, bowls of fire at their feet, a carpet of worn slabs through the way.
    for s, name in ((-1, "banner_left"), (1, "banner_right")):
        y = s*(WAY+POST/2)
        # Between the signs and the capital.
        with b.moving(name, (.44, y, SPRING), (0, 1, 0)):
            c.mesh([(.45, y-.2, SPRING-.02), (.45, y+.2, SPRING-.02), (.47, y+.2, 1.12), (.47, y, .98), (.47, y-.2, 1.12)], [(0, 1, 2, 3, 4), (4, 3, 2, 1, 0)], "#7A3E8E" if s < 0 else "#2F6F92")
            c.mesh([(.475, y-.07, 1.45), (.475, y, 1.54), (.475, y+.07, 1.45), (.475, y, 1.36)], [(3, 2, 1, 0)], GOLD)
        brazier(.72, s*1.08, 0, 1.15)
    for i in range(5):
        for k in range(3):
            box((.44, .4, .04), (-1.1+.52*i, -.43+.43*k, .02), ("#CFC4AD", "#BDB29A", "#DDD3BD")[(i+k*2) % 3], (0, 0, 2*(-1)**(i+k)))
    # Two small guardians, sitting birds of stone.
    for s in (-1, 1):
        x, y = .98, s*1.32
        box((.26, .22, .16), (x, y, .08), "#B5AA92")
        cone(.12, .07, .3, (x, y, .3), "#E2D8C0", 6)
        ball(.085, (x+.02, y, .5), "#E2D8C0", 1)
        cone(.03, 0, .08, (x+.1, y, .49), GOLD, 4, (0, 90, 0))


def ancient_gate_far(step):
    h = {0: (1.0, 2.15), 1: (1.28, 1.72), 2: (SPRING, SPRING), 3: (SPRING, SPRING)}[step]
    top, front, side_ = ("#8A9160", "#A79D8B", "#8C8371") if step == 0 else ("#E2D8C0", "#CFC4AD", "#B5AA92")
    for s, q in zip((-1, 1), h):
        slab(0, s*(WAY+POST/2), 0, .72, POST, q, top, front, side_)
    def span(a0, a1, n, r, w, x, col):
        for i in range(n):
            a, e = a0+(a1-a0)*i/n, a0+(a1-a0)*(i+1)/n
            flat([(x, q*cos(t), SPRING+q*sin(t)) for q, t in ((r, a), (r+w, a), (r+w, e), (r, e))], col)
    if step == 0:
        span(0, .8, 1, WAY, .34, .3, "#8C8371")
        slab(.9, -1.1, 0, .5, .42, .34, "#A79D8B", "#8C8371")
        flat([(1.0, .2, .1), (.8, .5, .62), (1.15, .82, .62), (1.35, .5, .1)], "#B79C5A")
    elif step == 1:
        flat([(1.0, .66, .2), (1.0, 1.3, .2), (.86, 1.3, .92), (.86, .66, .92)], "#E3C878")
        slab(.98, -.9, 0, .3, 1.0, .44, "#E2D8C0", "#CFC4AD", "#B5AA92")
    elif step == 2:
        span(0, 1.05, 2, WAY, .34, .3, "#CFC4AD")
        span(math.pi-1.05, math.pi, 2, WAY, .34, .3, "#CFC4AD")
        span(0, math.pi, 4, WAY-.14, .12, .25, b.wood)
        for y in (-1.38, 1.36):
            flat([(.57, y-.05, 0), (.67, y+.05, 0), (.67, y+.05, 2.9), (.57, y-.05, 2.9)], b.light)
    else:
        span(0, math.pi, 5, WAY, .34, .3, "#DDD2BA")
        for s in (-1, 1):
            slab(0, s*(WAY+POST/2+.08), SPRING, .56, .44, .95, "#F3EAD6", "#CFC4AD", "#B5AA92")
        slab(0, 0, SPRING+WAY+.28, .7, 1.5, .36, "#F3EAD6", "#CFC4AD", "#DDD2BA")
        flat([(.08, .56*cos(tau*i/8), SPRING+WAY+1.1+.56*sin(tau*i/8)) for i in range(8)], GOLD)
        flat([(.1, .3*cos(tau*i/6), SPRING+WAY+1.1+.3*sin(tau*i/6)) for i in range(6)], FLAME)


if __name__ == "__main__":
    landmarks({
        "travellers_inn": (travellers_inn_0, travellers_inn_1, travellers_inn_2, travellers_inn_3),
        "stone_bridge": (stone_bridge_0, stone_bridge_1, stone_bridge_2, stone_bridge_3),
        "ancient_gate": (ancient_gate_0, ancient_gate_1, ancient_gate_2, ancient_gate_3),
    }, {"travellers_inn": travellers_inn_far, "stone_bridge": stone_bridge_far, "ancient_gate": ancient_gate_far})
