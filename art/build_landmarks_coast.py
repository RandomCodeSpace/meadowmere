"""The landmarks of the coast: the old lighthouse, the sunken harbour and the whale bones.

    Blender -b -t 5 --factory-startup --python art/build_landmarks_coast.py [-- <name>_<step> ...]

How the landmarks are made, and what their four steps are, stands in art/landkit.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from landkit import *  # noqa: F401,F403
from landkit import build_all, landmarks  # noqa: F401
from build_ages_water import hull
from build_harbour import NAVY, lighthouse, rock


# ---- The sunken harbour ---------------------------------------------------------------------------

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


def sunken_harbour_0():
    quay((0, 1, 3, 5, 7, 9), 15, .22)
    # One arch of the old crane house still stands, leaning, with a tree of weed on it.
    for k, (x, y, h, lean) in enumerate(((-1.0, .62, 1.25, 9), (-.62, 1.12, .8, -14))):
        for i in range(3):
            quay_stone(x+.03*i*(1-2*k), y, h/3*i, .36, .34, h/3+.03, 20+k*5+i, (0, lean), 8*i, .8)
    quay_stone(-.84, .82, 1.2, .74, .32, .24, 33, (10, 16), 38, 0)
    bramble([((-.98, .62, 1.5), .15), ((-.76, .84, 1.56), .15)], 12, 22)
    wreck()
    for x, y in ((1.22, .72), (-.2, .74)):
        quay_stone(x, y, -.1, .42, .36, .28, int(x*50), (12, -9), 25)


def wreck():
    """The last ship that came here lies on her side before the quay, seen from the side: bow and stern stand out of the water,
    amidships the planks are gone from her ribs, and the broken mast stands dark against the sea."""
    way, side = ACROSS, OUT
    foot = Vector((.42, -.5, 0))
    wood = lambda p, n: ramp(("#4F3D2C", "#947555", "#C2A37B"), .5+.9*noise.noise(Vector((p.x*2, p.y*2, p.z*9)))).lerp(WEED, .7*smooth(.24, .02, p.z))
    # Her sheer line from stern to bow, and the keel under it; she lists away from the camera and shows her side.
    line = ((-1.2, 1.0, .2), (-.95, .8, .3), (-.55, .56, .37), (-.1, .48, .4), (.35, .53, .37), (.75, .72, .27), (1.08, 1.04, .1), (1.26, 1.34, .0))
    keel = [foot+way*u+Vector((0, 0, max(0, .16*abs(u)**3-.02))) for u, _, _ in line]
    top = [[foot+way*u+side*(.36*w if s > 0 else -1.25*w)+Vector((0, 0, h+.2 if s > 0 else h*.8-.08)) for u, h, w in line] for s in (1, -1)]
    limb([k+Vector((0, 0, .03)) for k in keel[4:]]+[top[0][-1]+Vector((0, 0, .12))], .07, .05, wood)
    # The hull: two strakes of planks on the near side, with a great hole where the ribs stand bare.
    mid = lambda i, s: keel[i].lerp(top[s][i], .5)+(side*.2*line[i][2]/.4 if s == 0 else -side*.09)
    for s in (0, 1):
        v = [tuple(q) for i in range(8) for q in (keel[i], mid(i, s), top[s][i])]
        f = []
        for i in range(7):
            for k in range(2):
                if s == 0 and (i == 3 or (i, k) in ((2, 1), (4, 1))):
                    continue
                q = (3*i+k, 3*i+3+k, 3*i+4+k, 3*i+1+k)
                f += [q, tuple(reversed(q))]
        painted(c.mesh(v, f, "white"), wood if s == 0 else (lambda p, n: wood(p, n)*.38), 30)
        limb(top[s], .035, .03, wood, 4)
    for i in (2, 3, 4):
        for u in (0, .5):
            a, m, e = (x[0].lerp(x[1], u) for x in ((keel[i], keel[i+1]), (mid(i, 0), mid(i+1, 0)), (top[0][i], top[0][i+1])))
            limb((a-side*.03, m-side*.03, e+Vector((0, 0, .06))-side*.03), .036, .026, wood, 4)
    dark = lambda p, n: ramp(("#2C2119", "#4C3A2A", "#6B523B"), .5+noise.noise(p*5))
    for piece in ((0, 1, 2), (5, 6, 7)):
        limb([mid(i, 0)+side*.02 for i in piece], .028, .028, dark, 4)
        limb([keel[i].lerp(mid(i, 0), .5)+side*.03 for i in piece], .02, .02, dark, 4)
    # A rail round the high stern.
    for i, u in ((0, 0), (0, .6), (1, .3)):
        q = top[0][i].lerp(top[0][i+1], u)
        beam(q, q+Vector((0, 0, .2)), .04, "#5C4632")
    beam(top[0][0]+Vector((0, 0, .2))-way*.04, top[0][1].lerp(top[0][2], .4)+Vector((0, 0, .22)), .045, "#5C4632")
    # The mast broke at man's height: the stump stands, its top hangs over the side with the yard and a rag of sail.
    stump = foot+way*.02+side*.02
    head = stump+Vector((0, 0, 1.18))-way*.1
    limb((stump, head), .065, .05, wood)
    tip = foot-way*1.2+side*.36+Vector((0, 0, .12))
    limb((head+Vector((0, 0, -.03)), head.lerp(tip, .5)+Vector((0, 0, .06)), tip), .05, .028, wood)
    p, q = head.lerp(tip, .42), head.lerp(tip, .95)
    sail = [p, q, q+Vector((0, 0, -.2))+side*.1, p.lerp(q, .66)+Vector((0, 0, -.32))+side*.1, p.lerp(q, .5)+Vector((0, 0, -.16))+side*.05, p.lerp(q, .24)+Vector((0, 0, -.52))+side*.12, p+Vector((0, 0, -.3))+side*.05]
    c.mesh([tuple(x) for x in sail], [tuple(range(7)), tuple(reversed(range(7)))], "#D8CDB2")
    # The bowsprit, and one length of rope that still holds.
    beam(top[0][-1]-way*.1, top[0][-1]+way*.3+Vector((0, 0, .2)), .05, "#5C4632")
    beam(head, top[0][-1], .018, "#4A3A2A")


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


def sunken_harbour_far(step):
    x, y = CORNER
    if step == 0:
        for px, py, w, h in ((-1.15, -.9, .5, .4), (-1.0, .65, .38, 1.4), (-.5, 1.1, .38, .9), (.7, 1.1, .5, .35)):
            slab(px, py, 0, w, w, h, QUAY[2], QUAY[1], QUAY[0])
        at = lambda u, z, o=0.: tuple(Vector((.42, -.5, z))+ACROSS*u+OUT*o)
        flat([at(-1.0, 0), at(-.45, 0), at(-.5, .5, .3), at(-1.2, 1.0, .1)], "#94765A")
        flat([at(.4, 0), at(.9, 0), at(1.26, 1.12), at(.75, .6, .27), at(.35, .44, .3)], "#94765A")
        flat([at(-.45, .02), at(.4, .02), at(.35, .4), at(-.5, .4)], "#46382B")
        flat([at(-.05, .2), at(.07, .2), at(-.06, 1.25), at(-.14, 1.25)], "#6B523B")
        flat([at(-.1, 1.22), at(-1.02, .34, .5), at(-.62, .2, .3)], "#D8CDB2")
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

# ---- The old lighthouse ------------------------------------------------------------------------------
# The one that stands on the cape today: finished it is that tower, on the same spot of the model, so its lamp keeps its place.

TOWER = (-.14, .12)
RED_, WHITE_ = Vector(c.hex_rgb("#C9402F")), Vector(c.hex_rgb("#FFF6E2"))


def tower_r(z):
    return .3+.24*(1-min(z, 3.4)/3.5)**1.6


def faded(worn):
    """The old red and white bands, washed out by the sea."""
    grey = stones(5, .5 if worn else .1, ("#7E786D", "#B5AE9F", "#DDD6C6"))

    def paint(p, n):
        band = RED_ if int((p.z-.3)/.6) % 2 == 0 else WHITE_
        return grey(p, n).lerp(band, max(0, min(1, (.55 if worn else .72)+1.1*noise.noise(p*3.1+Vector((4, 0, 0))))))
    return paint


def cliff():
    for x, y, w, d, h, seed in ((.0, .0, 2.0, 1.94, .32, 1), (-.58, -.56, .74, .7, .42, 3)):
        rock(x, y, 0, w, d, h, seed)


def lamp_cage(at, lean=(0, 0, 0), roof=True):
    """The iron lamp room, off its tower."""
    before = set(b.parts())
    for z in (0, .48):
        cyl(.29, .045, (0, 0, z), IRON, 8)
    for i in range(8):
        a = tau*i/8
        beam((.26*cos(a), .26*sin(a), 0), (.26*cos(a), .26*sin(a), .48), .032, "#8A5A3C" if i % 3 == 0 else IRON)
    if roof:
        cone(.38, .06, .34, (0, 0, .66), "#A8503F", 8)
    m = Matrix.Translation(at) @ Euler([math.radians(q) for q in lean]).to_matrix().to_4x4()
    b.bpy.context.view_layer.update()
    for o in later(before):
        o.matrix_world = m @ o.matrix_world


def keeper(walls, roof):
    """The keeper's little house: its walls, its rafters or its roof."""
    x, y = .46, -.34
    for dx, dy, w, d, h in ((-.24, -.24, .16, .1, walls), (.24, -.24, .16, .1, walls*.8), (.26, .02, .1, .5, walls*.9), (-.26, .02, .1, .5, walls), (0, .24, .5, .1, walls*1.1)):
        quay_stone(x+dx, y+dy, .3, w, d, h, int(60+dx*9+dy*31), (0, 0), 0, 0, ("#8F897C", "#CFC8B8", "#F2EBDA"))
    if roof:
        for dy in (-.3, 0, .28):
            for s in (-1, 1):
                beam((x+s*.36, y+dy, .3+walls), (x, y+dy, .62+walls), .05, b.light)
        beam((x, y-.32, .62+walls), (x, y+.3, .62+walls), .05, b.wood)


def old_lighthouse_0():
    cliff()
    x, y = TOWER
    broken_tube(x, y, tower_r, 1.75, faded(True), 14, jag=.42, seed=2.3, floor=.28)
    keeper(.3, False)
    # Its head lies in the rocks below, the roof beside it.
    lamp_cage((.98, .62, .22), (62, 24, 20), False)
    cone(.37, .1, .3, (1.08, -1.0, .16), "#A8503F", 8, (24, 30, 0))
    for i, (px, py, pz, w) in enumerate(((-.5, -1.15, 0, .34), (-.95, -.98, 0, .26), (.1, -1.12, 0, .24), (1.2, .02, 0, .28), (-1.15, .3, 0, .3), (.3, -.86, .3, .2))):
        o = quay_stone(px, py, pz, w, w*.8, w*.7, 30+i, (14, -10), 30*i, .8)
        painted_over(o, RED_ if i % 2 else WHITE_)
    bramble([((-.6, -.5, .5), .18), ((-.42, -.66, .42), .15)], 3, 26, ("#4A5B34", "#7D9450", "#B6C27A"))


def painted_over(o, color):
    """Rubble that still shows a little of its paint."""
    layer = o.data.attributes["Tint"]
    for q in o.data.vertices:
        t = Vector(layer.data[q.index].vector)
        layer.data[q.index].vector = t.lerp(color, .4)


def old_lighthouse_1():
    cliff()
    x, y = TOWER
    broken_tube(x, y, tower_r, 1.62, faded(False), 14, jag=.12, seed=2.3, floor=.28)
    keeper(.34, False)
    lamp_cage((1.12, .62, .02), (0, 0, 0), True)
    for i, (px, py, pz) in enumerate(((-.62, -1.2, 0), (-.3, -1.2, 0), (-.46, -1.2, .22), (.02, -1.2, 0), (-.14, -1.2, .22))):
        painted_over(quay_stone(px, py, pz, .29, .24, .21, 30+i, (0, 0), 3*i, 0), RED_ if i % 2 else WHITE_)
    ladder((.3, -.78, .32), (.06, -.38, 1.72))


def old_lighthouse_2():
    cliff()
    x, y = TOWER
    zs = [.3, .92, 1.52, 2.1, 2.5]
    for i, (z0, z1) in enumerate(zip(zs, zs[1:])):
        cone(tower_r(z0), tower_r(z1), z1-z0, (x, y, (z0+z1)/2), ("#FFF6E2", "#D2432F")[(i+1) % 2] if i < 2 else ("#B9B0A0", "#CBC3B3")[i % 2], 10)
    cyl(tower_r(2.5)-.1, .02, (x, y, 2.51), "#3A322B", 10)
    keeper(.42, True)
    posts = [(x-.62, y-.62), (x+.62, y-.62), (x+.62, y+.62)]
    scaffold(posts, 2.95, ((posts[0], posts[1], 1.35), (posts[1], posts[2], 1.35), (posts[0], posts[1], 2.25), (posts[1], posts[2], 2.25)), .15,
             (((*posts[0], .35), (*posts[1], 1.3)), ((*posts[1], 1.4), (*posts[2], 2.2)), ((*posts[1], 1.4), (*posts[0], 2.2))))
    # The new lamp room waits below its crane.
    beam((x, y, 2.4), (x, y, 3.4), .07, b.wood)
    beam((x-.2, y+.2, 3.34), (x+.8, y-.72, 3.5), .06, b.light)
    beam((x+.8, y-.72, 3.5), (x+.8, y-.72, 2.9), .02, b.dark)
    cyl(.2, .34, (x+.8, y-.72, 2.72), LIT, 8)
    cone(.26, .05, .2, (x+.8, y-.72, 2.98), "#D2432F", 8)
    ladder((x+.98, y-.74, .3), (x+.72, y-.6, 1.4))


def old_lighthouse_3():
    lighthouse()
    x, y = TOWER
    # Steps from the shore, a rope rail with lamps, flowers at the keeper's door, and her flag.
    for i in range(4):
        box((.4, .17, .1), (.4+.04*i, -.78-.15*i, .29-.08*i), ("#D8D0BE", "#C6BDA9")[i % 2], (0, 0, 6))
    for px, py, z in ((.14, -.82, .3), (.3, -1.3, .02)):
        beam((px, py, z), (px, py, z+.42), .04, NAVY)
        cyl(.06, .1, (px, py, z+.47), LIT, 6)
        cone(.09, .02, .07, (px, py, z+.55), NAVY, 6)
    for px in (.2, .62):
        cone(.07, .1, .1, (px, -.68, .36), "#C96B3C", 6)
        heap(px, -.68, .4, .09, ("#D86C93", "#F2C14E")[px > .5])
    flag(.72, -.1, .3, 1.15, "#2F6F92", 1.0)
    # A red band of railing on the gallery, and the store for oil.
    for i in range(3):
        cyl(.1, .22, (-.86+.2*i, -.72+.04*i, .5), ("#2F6F92", "#F2C14E", "#2F6F92")[i], 7)


def old_lighthouse_far(step):
    x, y = TOWER
    horn(0, 0, 0, 1.1, .88, .32, "#8A8375", 6, "#A79F8E")
    top = (1.7, 1.62, 2.5, 3.25)[step]
    zs = [z for z in (.3, 1.2, 2.1) if z < top-.2]+[top]
    tints = (("#B9988C", "#C9C1B0"), ("#C97F70", "#E6DECD"), ("#D2432F", "#FFF6E2"), ("#D2432F", "#FFF6E2"))[step]
    for i, (z0, z1) in enumerate(zip(zs, zs[1:])):
        horn(x, y, z0, tower_r(z0)*1.08, tower_r(z1)*1.08, z1-z0, tints[i % 2], 4, "#3A322B" if i == len(zs)-2 and step < 3 else None, .3)
    if step == 3:
        horn(x, y, 3.25, .34, .34, .5, LIT, 4, None, .3)
        horn(x, y, 3.75, .46, 0, .5, "#D2432F", 4, None, .3)
        slab(.46, -.34, .3, .62, .58, .4, "#D2432F", "#FFF6E2", LIT_SIDE)
    elif step == 0:
        slab(.46, -.34, .3, .5, .5, .3, "#6E675B", "#CFC8B8")
        flat([(.8, .3, .2), (1.3, .5, .2), (1.1, .8, .6)], IRON)
    else:
        slab(.46, -.34, .3, .5, .5, .34, "#6E675B" if step == 1 else b.light, "#CFC8B8")
        if step == 2:
            for px, py in ((x-.62, y-.62), (x+.62, y-.62), (x+.62, y+.62)):
                flat([(px-.05, py-.05, 0), (px+.05, py+.05, 0), (px+.05, py+.05, 2.95), (px-.05, py-.05, 2.95)], b.light)
            flat([(x-.65, y-.7, 2.25), (x+.7, y-.7, 2.25), (x+.7, y-.5, 2.25), (x-.65, y-.5, 2.25)], b.wood)


# ---- The whale bones -----------------------------------------------------------------------------------

BONE = ("#8E8268", "#DDD2B8", "#FFFAEC")
SAND = ("#A98E5F", "#D9C187", "#F0DFB0")
# Along the back from the tail: place, height of the spine, how wide the ribs stand.
BACK = ((-1.42, .2, 0), (-1.12, .72, .3), (-.78, 1.32, .6), (-.4, 1.74, .84), (.0, 1.88, .92), (.4, 1.72, .84), (.74, 1.36, .62), (.98, 1.02, .3))


def bone(p, n):
    t = .55+.5*noise.noise(p*2.4)+.25*n.z
    return ramp(BONE, t).lerp(WEED, .55*smooth(.34, .06, p.z))


def sandbar(high=1.):
    def point(a, k):
        r, z = ((1.0, 0), (.86, .05), (.55, .1))[k]
        r *= 1+.1*noise.noise(Vector((cos(a)*1.6, sin(a)*1.6, 2)))
        return (1.52*r*cos(a), 1.44*r*sin(a), z*high)
    shell(16, range(3), point, lambda p, n: ramp(SAND, .1+8*p.z/high+.3*noise.noise(p*3)), (0, 0, .11*high))


def rib(i, s, reach=1.):
    """One rib from the spine down to the sand. `reach` below 1: broken off, only its foot stands."""
    x, h, w = BACK[i]
    path = [Vector((x+.05, s*.03, h)), Vector((x+.03, s*w*.62, h*.93)), Vector((x-.02, s*w, h*.56)), Vector((x-.08, s*w*.86, .02))]
    if reach < 1:
        path = path[2:] if reach > .5 else [path[2].lerp(path[3], .5), path[3]]
    limb(path, .07 if reach == 1 else .05, .085, bone, 4)


def spine(first, last):
    limb([(BACK[i][0], 0, BACK[i][1]+.03) for i in range(first, last+1)], .08, .1, bone, 5)
    for i in range(max(1, first), last+1):
        x, h, _ = BACK[i]
        o = cone(.085, .025, .24, (x, 0, h+.17), "#EFE6CF", 4, (0, -14, 45))


def skull(at=(0, 0, 0), drop=0., sunk=0.):
    """A great head: a round brain case, the long beam of the upper jaw, and the two bows of the lower one."""
    before = set(b.parts())
    n, rows = 8, ((.74, .12, .14, .92), (.84, .4, .32, .9), (1.02, .44, .32, .8), (1.2, .24, .22, .62), (1.4, .15, .14, .42), (1.55, .07, .07, .26))
    v = [(x, w*cos(tau*i/n), z+h*sin(tau*i/n)) for x, w, h, z in rows for i in range(n)]
    f = [(k*n+i, k*n+(i+1) % n, (k+1)*n+(i+1) % n, (k+1)*n+i) for k in range(len(rows)-1) for i in range(n)]
    f += [tuple(reversed(range(n))), tuple(range((len(rows)-1)*n, len(rows)*n))]
    painted(c.mesh(v, f, "white"), bone, 60)
    disc_ = lambda x, y, z, r: c.shade_smooth(ball(r, (x, y, z), "#3B3228", 1))
    disc_(1.0, -.43, .8, .1)
    for s in (-1, 1):
        limb(((.92, s*.34, .62), (1.12, s*.42, .3), (1.4, s*.2, .1), (1.54, s*.02, .1)), .055, .035, bone, 4)
    m = Matrix.Translation(Vector((1.1, 0, 0))+Vector(at)) @ Matrix.Rotation(math.radians(drop), 4, 'Y') @ Matrix.Translation((-1.1, 0, -sunk))
    b.bpy.context.view_layer.update()
    for o in later(before):
        o.matrix_world = m @ o.matrix_world


def kelp(x, y, z, h, seed=1):
    limb(((x, y, z), (x+.06, y-.05, z-h*.5), (x+.02, y-.02, max(.02, z-h))), .035, .012, lambda p, n: WEED*1.1, 3, False)


def whale_bones_0():
    sandbar(2.3)
    for i, s, reach in ((2, -1, .6), (3, -1, 1), (4, -1, .6), (5, -1, .4), (3, 1, 1), (4, 1, 1), (5, 1, .6), (2, 1, .4)):
        rib(i, s, reach)
    skull((.02, -.1, 0), 16, .42)
    limb([(-.62, .02, 1.5), (-.4, 0, 1.76), (.02, 0, 1.9), (.24, .02, 1.84)], .05, .07, bone, 5)
    for x, y, z, h in ((-.38, -.8, .9, .6), (.0, .5, 1.72, .7), (-.4, .4, 1.6, .5), (1.2, -.2, .55, .4)):
        kelp(x, y, z, h)
    for i, (x, y) in enumerate(((-1.1, -.5), (.5, -1.05), (-.9, .72))):
        quay_stone(x, y, .03, .26, .22, .2, 500+i, (8, -6), 40*i, 1)


def whale_bones_1():
    sandbar(1.1)
    for i in (2, 3, 4, 5):
        for s in (-1, 1):
            if (i, s) not in ((4, -1), (2, 1)):
                rib(i, s)
    skull((.03, 0, 0), 9, .16)
    # The joints of the back lie sorted on a cloth, the missing ribs beside them.
    c.mesh([(-1.2, -1.2, .1), (-.1, -1.28, .1), (-.06, -.86, .11), (-1.2, -.8, .11)], [(0, 1, 2, 3)], "#D9614A")
    for k in range(5):
        cone(.085, .06, .12, (-1.05+.21*k, -1.02, .17), "#EFE6CF", 5)
    limb(((-1.3, -.42, .12), (-1.12, .12, .2), (-1.3, .6, .12)), .05, .05, bone, 4)
    cone(.1, .14, .15, (.42, -1.08, .14), "#C99A5B", 7)
    beam((.72, -.98, .05), (.62, -.86, .82), .035, b.light)
    box((.16, .03, .18), (.74, -1.0, .15), IRON, (0, 0, 45))


def whale_bones_2():
    sandbar(1.)
    for i in (1, 2, 3, 4, 5, 6):
        for s in (-1, 1):
            rib(i, s)
    spine(0, 4)
    skull((0, 0, .2), -6)
    # Shears hold the head up, struts and splints hold the ribs.
    top = Vector((1.1, 0, 1.95))
    for q in ((1.42, -.72, 0), (1.42, .66, 0), (.62, -1.0, 0)):
        beam(q, top, .06, b.light)
    beam(top, (1.1, 0, 1.2), .024, b.dark)
    scaffold(((-.95, -1.05), (.25, -1.12)), 1.5, (((-.95, -1.05), (.25, -1.12), 1.02),), .16)
    ladder((-.42, -1.36, .02), (-.36, -1.1, 1.05))
    for i in (2, 3, 4):
        x, h, w = BACK[i]
        cyl(.075, .16, (x+.01, -w*.99, h*.6), "#C9803F", 6)


def whale_bones_3():
    sandbar(1.)
    for i in (1, 2, 3, 4, 5, 6):
        for s in (-1, 1):
            rib(i, s)
    spine(0, 7)
    skull()
    # A boardwalk leads in under the ribs, lanterns hang from the back, and in the sand a pool shines where the rare fish come.
    for i in range(7):
        box((.2, .46, .045), (-1.36+.215*i, 0, .2), PLANK[i % 2], (0, 0, (-1)**i*2))
    for x in (-1.3, -.6, .06):
        for s in (-1, 1):
            beam((x, s*.24, 0), (x, s*.24, .5 if x < -1 else .2), .05, b.wood)
    for i, x in enumerate((-.62, -.2, .2, .57)):
        lantern(x, 0, 1.44+.16*(i in (1, 2)), 1.5, .16+.08*(i % 2))
    disc(.42, -.5, .125, .34, "#6FD8FF", 11, 1.15, .82)
    for i in range(8):
        a = tau*i/8
        quay_stone(.42+.43*cos(a), -.5+.32*sin(a), .06, .15, .12, .12, 520+i, (0, 0), 45*i, 0, ("#8A7F6C", "#BDB29C", "#E3DAC6"))
    for x, y, t in ((.34, -.46, .3), (.54, -.56, 2.2)):
        c.mesh([(x+.1*cos(t), y+.1*sin(t), .14), (x+.05*sin(t), y-.05*cos(t), .14), (x-.1*cos(t), y-.1*sin(t), .14), (x-.05*sin(t), y+.05*cos(t), .14)], [(0, 3, 2, 1)], "#F07F3C")
    flag(-1.34, .52, .06, 1.2, "#E9704B", 1.1)
    for x, y, col in ((-.98, -.98, "#E9704B"), (-.72, -1.08, "#F2C14E")):
        cone(.12, .04, .1, (x, y, .11), col, 5)


def whale_bones_far(step):
    disc(0, 0, .05, 1.42, SAND[1], 8)
    keep = {0: ((3, 1), (3, -1), (4, 1), (5, 1)), 1: ((2, -1), (3, -1), (3, 1), (4, 1), (5, -1), (5, 1))}.get(step) or [(i, s) for i in (2, 3, 4, 5, 6) for s in (-1, 1)]
    for i, s in keep:
        if step >= 2 and i == 6:
            continue
        x, h, w = BACK[i]
        for (y0, z0), (y1, z1) in (((0, h), (s*w*.86, h*.74)), ((s*w*.86, h*.74), (s*w*.86, 0))):
            flat([(x-.08, y0, z0), (x+.08, y0, z0), (x+.06, y1, z1), (x-.1, y1, z1)], BONE[2] if s < 0 else BONE[1])
    if step != 1:
        a = {0: (3, 4)}.get(step, (1, 6))
        p, q = BACK[a[0]], BACK[a[1]]
        flat([(p[0], -.09, p[1]+.03), (p[0], .09, p[1]+.03), (0, .09, 1.95), (0, -.09, 1.95)], BONE[2])
        flat([(0, -.09, 1.95), (0, .09, 1.95), (q[0], .09, q[1]+.03), (q[0], -.09, q[1]+.03)], BONE[2])
    d = -.4 if step == 0 else -.1 if step == 1 else 0
    flat([(.86, -.33, .7+d), (.86, .33, .7+d), (1.0, .2, 1.1+d), (1.0, -.2, 1.1+d)], BONE[1])
    flat([(1.0, -.2, 1.1+d), (1.0, .2, 1.1+d), (1.54, .05, .3+d*.5), (1.54, -.05, .3+d*.5)], BONE[2])
    flat([(.86, -.33, .7+d), (1.0, -.2, 1.1+d), (1.54, -.05, .3+d*.5)], BONE[1])
    if step == 3:
        flat([(.04, -.5, .1), (.42, -.8, .1), (.8, -.5, .1), (.42, -.2, .1)], "#6FD8FF")
        horn(-.2, 0, 1.2, .12, .12, .2, LIT, 4)


if __name__ == "__main__":
    landmarks({
        "old_lighthouse": (old_lighthouse_0, old_lighthouse_1, old_lighthouse_2, old_lighthouse_3),
        "sunken_harbour": (sunken_harbour_0, sunken_harbour_1, sunken_harbour_2, sunken_harbour_3),
        "whale_bones": (whale_bones_0, whale_bones_1, whale_bones_2, whale_bones_3),
    }, {"old_lighthouse": old_lighthouse_far, "sunken_harbour": sunken_harbour_far, "whale_bones": whale_bones_far})
