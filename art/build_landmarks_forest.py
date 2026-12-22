"""The landmarks of the forest: the giant hollow tree, the stone circle and the old water wheel.

    Blender -b -t 5 --factory-startup --python art/build_landmarks_forest.py [-- <name>_<step> ...]

How the landmarks are made, and what their four steps are, stands in art/landkit.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from landkit import *  # noqa: F401,F403
from landkit import build_all, landmarks  # noqa: F401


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


def tree_trunk(height, palette, moss, broken=0., n=24):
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
    paint = tree_trunk(height, LIVE_BARK, .3, n=21)
    boughs(paint, height, ((.86, .4, 3.0), (-.86, -.5, 2.95), (.3, -.5, 3.1)), .22)
    rnd = random.Random(6)
    lobes = woods.scatter(rnd, 13, .94, 3.02, .82, .5)
    leafy([((x-.1, y+.12, z), r) for (x, y, z), r in lobes], 2.6, OAK, 3, 215, 150, .125)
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
    for x, y, col in ((1.12, -.62, "#B23A5B"), (.52, -1.24, "#5B4A9E")):
        cone(.1, .14, .15, (x, y, .075), "#C99A5B", 7)
        heap(x, y, .15, .12, col)
    for x, y, q in ((-1.05, -.62, 1.35), (-.86, -.86, .9)):
        toadstool(x, y, q)


def hollow_tree_far(step):
    skin = GREY_BARK if step == 0 else LIVE_BARK
    horn(0, 0, 0, 1.0, .6, .5, skin[1] if step else "#6F7352", 6)
    horn(0, 0, .5, .6, .56, 1.9, skin[1] if step else "#9C9382", 6, skin[0])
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

# ---- The stone circle ------------------------------------------------------------------------------

# Eight stones stand round a hearth, open towards the camera. Angle of each, its height, its place on the ring.
RING = [FACE+math.radians(52+(360-104)*i/7) for i in range(8)]
R_RING = 1.17


def ring_at(i, r=R_RING):
    return r*cos(RING[i]), r*sin(RING[i])


def ring_stone(i, h=1.34, **how):
    x, y = ring_at(i)
    # A little lower towards the camera, so that none hides the hearth.
    h *= 1-.16*smooth(1.7, .8, off(RING[i]))
    monolith(x, y, how.pop("z", -.02), .42, .27, h, 20+i, math.degrees(RING[i])+90, **how)


def lintel(i, z=1.3, lift=0., tilt=0.):
    (x0, y0), (x1, y1) = ring_at(i), ring_at(i+1)
    drop = lambda k: .16*1.34*smooth(1.7, .8, off(RING[k]))
    a, e = Vector((x0, y0, z-drop(i)+lift)), Vector((x1, y1, z-drop(i+1)+lift))
    way = e-a
    q = quay_stone(0, 0, 0, way.length+.13, .3, .21, 200+i, (0, 0), 0, 0, STONE)
    q.rotation_euler = (math.radians(tilt), -math.asin(way.z/way.length), math.atan2(way.y, way.x))
    q.location = (a+e)/2
    return q


def hearth(fire, moss=.4):
    """The flat stone in the middle."""
    quay_stone(0, 0, 0, .56, .56, .2, 7, (0, 0), 45, 0, STONE)
    quay_stone(0, 0, .19, .7, .7, .1, 8, (0, 0), 45, 0, ("#6B6252", "#A59B88", "#D2C8B2"))
    if fire:
        cone(.12, .23, .14, (0, 0, .36), GOLD, 9)
        cone(.17, 0, .42, (0, 0, .62), FLAME, 6)
        cone(.09, 0, .5, (.05, .04, .66), LIT, 5)


def stone_circle_0():
    ring_stone(1, .95, lean=(4, 13), moss=1)
    ring_stone(3, 1.34, lean=(-9, 0), moss=1)
    ring_stone(4, 1.3, lean=(5, 4), moss=1)
    ring_stone(6, .8, lean=(-6, -12), moss=1, cut=.8)
    lintel(3, 1.32, .02, 8)
    # The others lie where they fell.
    for x, y, turn, h, seed in ((-.42, -.78, 58, 1.1, 40), (.95, .62, 20, 1.0, 41), (-.98, -.22, -14, 1.0, 42), (.38, -.22, 118, .8, 43)):
        monolith(x, y, .1, .4, .27, h, seed, turn, moss=1, lying=True)
    bramble([((-.82, .62, .1), .24), ((-1.1, .5, .16), .2)], 4, 30, ("#2F4A26", "#5C7C38", "#93AC56"))
    bramble([((.62, 1.0, .12), .24), ((.84, .86, .1), .18), ((.5, 1.12, .2), .16)], 5, 40, ("#2F4A26", "#5C7C38", "#93AC56"))
    bramble([((.1, -.02, .14), .28), ((-.16, .14, .1), .2)], 6, 44, ("#2F4A26", "#5C7C38", "#93AC56"))
    for x, y, q in ((1.16, -.5, 1.), (1.02, -.64, .7), (-.6, -.9, .8)):
        toadstool(x, y, q, cap="#B9825A")


def stone_circle_1():
    disc(0, 0, .012, 1.42, "#A98F63", 16)
    disc(0, 0, .016, .9, "#B79D70", 14)
    for i, h in ((1, 1.34), (3, 1.34), (4, 1.34), (6, 1.34)):
        ring_stone(i, h, moss=.35)
    hearth(False)
    # The fallen ones wait in their places, beside the holes dug for them.
    for i, turn in ((0, 12), (2, -8), (5, 6), (7, -14)):
        x, y = ring_at(i)
        disc(x, y, .02, .24, "#6A5238", 9)
        a = RING[i]
        monolith(x-.5*sin(a)-.06*cos(a), y+.5*cos(a)-.06*sin(a), .14, .4, .26, 1.0, 40+i, math.degrees(a)+turn*.3, moss=.35, lying=True)
    beam((.72, -.86, 0), (.6, -.74, .8), .04, b.wood)
    box((.17, .03, .19), (.74, -.88, .1), IRON, (0, 0, 45))


def stone_circle_2():
    disc(0, 0, .012, 1.42, "#A98F63", 16)
    paved(0, 0, .02, .5, .86, ("#C9BEA6", "#B5AA92"), 12)
    for i in (1, 2, 3, 4, 5, 6):
        ring_stone(i, moss=.3)
    for i in (2, 3, 4):
        lintel(i)
    hearth(False)
    # The seventh is on its way up: a pair of shears, ropes, and rollers under the last one.
    x, y = ring_at(7)
    monolith(x-.1, y+.16, .02, .42, .27, 1.15, 47, math.degrees(RING[7])+90, lean=(-34, 0), moss=.3)
    top = Vector((x+.12, y-.04, 1.75))
    for q in (Vector((x+.52, y+.16, 0)), Vector((x-.3, y-.06, 0))):
        beam(q, top, .06, b.light)
    beam(top, (x+.02, y+.42, 1.0), .022, b.dark)
    beam(top, (x+.4, y+.1, .05), .022, b.dark)
    x, y = ring_at(0)
    for k in range(4):
        cyl(.055, .46, (x-.52+.24*k, y-.1+.24*k*.2, .055), "#8A6A48", 6, (90, 0, 20))
    monolith(x-.62, y-.16, .22, .4, .26, 1.0, 48, 100, moss=.3, lying=True)
    # A crib of timber lifts the next lintel.
    x, y = ring_at(6)
    for k in range(5):
        for s in (-.2, .2):
            p, q = ((x+.3-.24, y+.0+s, .05+.1*k), (x+.3+.24, y+s, .05+.1*k)) if k % 2 else ((x+.3+s, y-.24, .05+.1*k), (x+.3+s, y+.24, .05+.1*k))
            beam(p, q, .08, PLANK[k % 2])
    quay_stone(x+.3, y, .55, .3, .78, .2, 206, (0, 0), 24, 0, STONE)


def stone_circle_3():
    disc(0, 0, .012, 1.46, "#8FB551", 18)
    paved(0, 0, .02, .42, .7, ("#E9DFC6", "#D8B25A"), 16)
    paved(0, 0, .02, .7, .93, ("#C9BEA6", "#B5AA92", "#D4CAB3"), 15)
    for i in range(8):
        ring_stone(i, moss=.22)
        # A sign of light cut into each stone, on the side towards the hearth or the camera.
        x, y = ring_at(i)
        h = 1.34*(1-.16*smooth(1.7, .8, off(RING[i])))
        inward = off(RING[i]) > 1.6
        a = RING[i]+(math.pi if inward else 0)
        if not inward and abs(sin(RING[i]-FACE)) > .97:
            continue
        n = Vector((cos(a), sin(a), 0))
        s = Vector((-n.y, n.x, 0))
        at = Vector((x, y, h*.56))+n*.15
        flat([at+Vector((0, 0, .15)), at+s*.075, at-Vector((0, 0, .15)), at-s*.075], "#6FD8FF")
    for i in range(7):
        lintel(i)
    hearth(True)
    # Garlands from head to head, flowers at every foot.
    tint = ("#E9704B", "#F2C14E", "#FFF6E2", "#7FB2CC", "#D86C93")
    for i in (1, 2, 3, 4, 5):
        p, q = Vector((*ring_at(i, .96), 1.24)), Vector((*ring_at(i+1, .96), 1.24))
        for k in range(4):
            t0, t1 = (k+.15)/4, (k+.85)/4
            sag = lambda t: Vector((0, 0, -.62*t*(1-t)))
            u, w = p.lerp(q, t0)+sag(t0), p.lerp(q, t1)+sag(t1)
            m = (u+w)/2-Vector((0, 0, .15))
            c.mesh([tuple(u), tuple(w), tuple(m)], [(0, 1, 2), (2, 1, 0)], tint[(i+k) % 5])
    rnd = random.Random(8)
    for i in range(8):
        for k in range(3):
            a = RING[i]+rnd.uniform(-.24, .24)
            r = rnd.uniform(1.34, 1.44) if off(RING[i]) < 1.7 else rnd.uniform(.86, .96)
            cone(.055, .02, .08, (r*cos(a), r*sin(a), .05), tint[(i+k) % 5], 5)


def stone_circle_far(step):
    stand = {0: (1, 3, 4, 6), 1: (1, 3, 4, 6), 2: (1, 2, 3, 4, 5, 6), 3: range(8)}[step]
    if step:
        disc(0, 0, .012, 1.42, ("", "#A98F63", "#A98F63", "#8FB551")[step], 8)
    for i in stand:
        x, y = ring_at(i)
        h = 1.3*(1-.16*smooth(1.7, .8, off(RING[i])))*(.7 if step == 0 and i in (1, 6) else 1)
        w = .36
        flat([(x-w/2, y-w/2, 0), (x+w/2, y-w/2, 0), (x+w/2, y-w/2, h), (x-w/2, y-w/2, h)], "#968C7A")
        if step < 3:
            flat([(x+w/2, y-w/2, 0), (x+w/2, y+w/2, 0), (x+w/2, y+w/2, h), (x+w/2, y-w/2, h)], "#7D7466")
        if step < 3 or i in (0, 7):
            flat([(x-w/2, y-w/2, h), (x+w/2, y-w/2, h), (x+w/2, y+w/2, h), (x-w/2, y+w/2, h)], "#C4BAA5" if step else "#7F8F55")
    if step >= 2:
        for i in ((2, 3, 4) if step == 2 else range(7)):
            (x0, y0), (x1, y1) = ring_at(i, .95), ring_at(i+1, .95)
            (x2, y2), (x3, y3) = ring_at(i+1, 1.38), ring_at(i, 1.38)
            z = 1.42-.2*smooth(1.7, .8, off((RING[i]+RING[i+1])/2))
            flat([(x0, y0, z), (x1, y1, z), (x2, y2, z), (x3, y3, z)], "#C4BAA5")
    if step == 3:
        horn(0, 0, .3, .3, 0, .6, FLAME, 4)
    elif step:
        flat([(-.35, 0, .28), (0, -.35, .28), (.35, 0, .28), (0, .35, .28)], "#D2C8B2")
    else:
        flat([(-.3, -1.3, .24), (.1, -1.3, .24), (.4, -.5, .24), (0, -.5, .24)], "#7F8F55")
        horn(.6, 1.0, 0, .36, 0, .42, "#5C7C38", 5)


# ---- The old water wheel -----------------------------------------------------------------------------

HUB, R_WHEEL = Vector((.42, -.42, 1.27)), 1.18
MILL_WOOD, WET = "#7B5334", "#57402C"
STREAM = ("#4FA3B5", "#86CBD3", "#CFEDEE")


def mill_pond(clean):
    """The pool under the wheel, with a rim of stones."""
    disc(.42, -.42, .016, 1.06, STREAM[0] if clean else "#5F7A5A", 16)
    if clean:
        disc(.3, -.3, .022, .62, STREAM[1], 12)
    rnd = random.Random(2)
    for i in range(13):
        a = tau*i/13+.2
        x, y = .42+1.06*cos(a), -.42+1.06*sin(a)
        if x > 1.5 or y < -1.5:
            x, y = min(x, 1.47), max(y, -1.47)
        w = rnd.uniform(.2, .32)
        quay_stone(x, y, 0, w, w*.8, rnd.uniform(.1, .2), 300+i, (0, 0), math.degrees(a), .5 if clean else 1)


def wheel(a0=0., a1=tau, paddles=16, spokes=8, wood=MILL_WOOD, hub=HUB, axis=OUT, r=R_WHEEL):
    """A great wheel with buckets, its face to the camera."""
    whole = a1-a0 > tau-.01
    n = max(3, round(18*(a1-a0)/tau))
    up = Vector((0, 0, 1))
    right = up.cross(axis).normalized()
    for s in (-1, 1):
        rim(hub+axis*.17*s, axis, r-.15, r, .06, a0, a1, n, wood, WET if s < 0 else "#94693F")
    for i in range(paddles):
        a = a0+(a1-a0)*(i+.5)/paddles
        d = right*cos(a)+up*sin(a)
        t = right*-sin(a)+up*cos(a)
        p = hub+d*(r-.13)
        q = hub+d*(r+.03)+t*.13
        w = axis*.17
        c.mesh([tuple(x) for x in (p-w, p+w, q+w, q-w)], [(0, 1, 2, 3), (3, 2, 1, 0)], "#A8794B")
    for i in range(spokes):
        a = a0+(a1-a0)*(i+(0 if whole else .5))/spokes
        d = right*cos(a)+up*sin(a)
        beam(hub+axis*.17, hub+axis*.17+d*(r-.1), .07, "#94693F")
    o = cyl(.15, .5, hub, IRON, 8)
    o.rotation_euler = axis.to_track_quat('Z', 'Y').to_euler()


def flume(whole=True):
    """A trough on trestles brings the brook over the wheel."""
    a, e = Vector((-1.36, -.1, 2.72)), Vector((.12, -.16, 2.58))
    way = (e-a).normalized()
    side = Vector((-way.y, way.x, 0)).normalized()
    for x in (-1.2, -.62):
        for s in (-1, 1):
            beam((x, -.12+s*.3, 0), (x, -.12+s*.1, 2.6), .07, MILL_WOOD)
        beam((x, -.36, .9), (x, .12, .9), .05, MILL_WOOD)
    if not whole:
        e = a.lerp(e, .55)
    for s in (-1, 0, 1):
        o = beam(a+side*.15*s, e+side*.15*s, .05, PLANK[abs(s)])
        if s:
            o.scale.x *= 3.4
        else:
            o.scale.y *= 5
    if whole:
        c.mesh([tuple(a+side*.12+Vector((0, 0, .06))), tuple(a-side*.12+Vector((0, 0, .06))), tuple(e-side*.12+Vector((0, 0, .06))), tuple(e+side*.12+Vector((0, 0, .06)))], [(0, 1, 2, 3)], STREAM[1])


MILL = (-.62, .62)


def mill_wall(h, seed=400, broken=False):
    x, y = MILL
    k = 0
    for z in range(max(1, round(h/.3))):
        for dx, dy, w, d in ((-.28, -.55, .56, .22), (.28, -.55, .56, .22), (.55, -.2, .22, .5), (.55, .3, .22, .5)):
            k += 1
            if broken and (k*7) % 5 < z*2:
                continue
            quay_stone(x+dx+(.03 if z % 2 else -.03), y+dy, .3*z, w, d, .3, seed+k, (0, 0), 0, 0, STONE)


def water_wheel_0():
    mill_pond(False)
    mill_wall(.9, broken=True)
    # What is left of the wheel leans in the pond, green to the hub.
    lean = (OUT+Vector((0, 0, .55))).normalized()
    old = "#5B4C38"
    wheel(math.radians(28), math.radians(205), 6, 4, old, Vector((.42, -.42, .42)), lean, 1.05)
    for x, h, t in ((-1.2, 1.5, .1), (-.62, .9, -.16)):
        beam((x, -.3, 0), (x+t, -.24, h), .08, "#6E5B45")
    beam((-1.2, -.42, 1.3), (-.3, -.62, .1), .07, "#6E5B45")
    bramble([((-1.02, .86, .5), .3), ((-.7, 1.02, .4), .28), ((-1.15, .5, .2), .22)], 14, 62, ("#2F4A26", "#5C7C38", "#93AC56"))
    bramble([((.12, -.5, .72), .17), ((-.1, -.3, 1.0), .14)], 15, 24, ("#2F4A26", "#5C7C38", "#93AC56"))
    for x, y in ((1.25, .3), (1.15, .42), (-.52, -1.08), (-.64, -.96)):
        cone(.02, .0, .55, (x, y, .27), "#7C9A4A", 4, (6, 8, 0))


def water_wheel_1():
    mill_pond(True)
    mill_wall(.9, 400)
    # The hub and its spokes hang in new bearings; the rim lies in pieces beside the wall.
    up, right = Vector((0, 0, 1)), Vector((0, 0, 1)).cross(OUT).normalized()
    for i in range(8):
        d = right*cos(tau*i/8+.2)+up*sin(tau*i/8+.2)
        beam(HUB, HUB+d*(R_WHEEL-.15), .075, "#94693F")
    o = cyl(.15, .5, HUB, IRON, 8)
    o.rotation_euler = OUT.to_track_quat('Z', 'Y').to_euler()
    for s in (-1, 1):
        p = HUB-OUT*.3+ACROSS*.55*s
        beam((p.x, p.y, 0), HUB-OUT*.28, .1, MILL_WOOD)
    for k in range(3):
        rim((-1.02+.03*k, -.72-.05*k, .06+.07*k), (0, 0, 1), .55, .72, .06, .3+.2*k, 2.5+.2*k, 7, PLANK[k % 2])
    for i in range(4):
        box((.62, .13, .045), (-.92, -1.22+.03*i, .03+.05*i), PLANK[i % 2], (0, 0, 5*i-6))


def water_wheel_2():
    mill_pond(True)
    mill_wall(.9, 400)
    wheel(math.radians(-70), math.radians(155), 9, 6)
    up, right = Vector((0, 0, 1)), Vector((0, 0, 1)).cross(OUT).normalized()
    for a in (185, 230):
        d = right*cos(math.radians(a))+up*sin(math.radians(a))
        beam(HUB, HUB+d*(R_WHEEL-.12), .07, "#94693F")
    x, y = MILL
    # The frame of the mill.
    for dx in (-.5, .56):
        for dy in (-.56, .5):
            beam((x+dx, y+dy, .9), (x+dx, y+dy, 1.75), .08, b.light)
        beam((x+dx, y-.56, 1.75), (x+dx, y+.5, 1.75), .07, b.wood)
        beam((x+dx, y-.56, 1.75), (x+dx, y-.03, 2.55), .06, b.light)
        beam((x+dx, y+.5, 1.75), (x+dx, y-.03, 2.55), .06, b.light)
    for dy, z in ((-.56, 1.75), (.5, 1.75), (-.03, 2.55)):
        beam((x-.58, y+dy, z), (x+.64, y+dy, z), .07, b.wood)
    flume(False)
    scaffold(((1.36, .3), (.62, .62)), 2.5, (((1.36, .3), (.62, .62), 1.5),), .13)
    ladder((1.42, .02, 0), (1.16, .32, 1.55))


def water_wheel_3():
    mill_pond(True)
    mill_wall(.9, 400)
    x, y = MILL
    # The mill: boards over stone, a deep roof with moss on its north side, warm windows.
    box((1.12, 1.12, .9), (x+.03, y-.03, 1.33), "#C08B55")
    for dx in (-.5, .03, .56):
        box((.07, .05, .9), (x+dx, y-.6, 1.33), MILL_WOOD)
    for dy in (-.56, .5):
        box((.05, .07, .9), (x+.6, y+dy, 1.33), MILL_WOOD)
    box((.24, .04, .28), (x-.22, y-.6, 1.42), LIT)
    box((.04, .26, .3), (x+.6, y+.1, 1.42), LIT_SIDE)
    v = lambda k, z: [(x+.03+s*(.76-.0*k), y-.03+t*.78*(1-k), z) for s, t in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    lo, hi = v(0, 1.72), v(.985, 2.62)
    c.mesh(lo+hi, [(0, 1, 5, 4), (2, 3, 7, 6), (1, 2, 6, 5), (3, 0, 4, 7), (3, 2, 1, 0)], "#4F7F56")
    for k in range(1, 5):
        t = k/5
        q = v(t, 1.72+.9*t)
        beam(q[0], q[1], .05, ("#6E9E63", "#3F6B4A")[k % 2])
    beam((x-.74, y-.03, 2.64), (x+.8, y-.03, 2.64), .08, GOLD)
    c.mesh([(x+.8, y-.7, 1.78), (x+.8, y+.64, 1.78), (x+.8, y-.03, 2.56)], [(0, 1, 2)], "#D9A768")
    with b.moving("wheel", tuple(HUB), tuple(-OUT)):
        wheel()
    p = HUB-OUT*.34
    for s in (-1, 1):
        beam((p.x+.5*s*ACROSS.x, p.y+.5*s*ACROSS.y, 0), (p.x, p.y, 1.27), .1, MILL_WOOD)
    flume()
    # Water leaps from the trough on to the wheel and down into the pool.
    e = Vector((.12, -.16, 2.64))
    fall = [e, e+Vector((.16, -.04, -.03)), e+Vector((.26, -.06, -.2)), e+Vector((.3, -.07, -.5))]
    for p, q in zip(fall, fall[1:]):
        flat([p+Vector((0, .13, 0)), p-Vector((0, .13, 0)), q-Vector((0, .13, 0)), q+Vector((0, .13, 0))], STREAM[2])
    for dx, dy, r in ((0, 0, .2), (.18, .12, .13), (-.16, -.14, .15)):
        cone(r, .02, .1, (.42+.3+dx, -.42+.32+dy, .05), STREAM[2], 7)
    # Sawn wood ready to go home, and a lantern at the corner.
    for i, (dy, z) in enumerate(((0, .11), (.23, .11), (.115, .3))):
        cyl(.11, .72, (-1.02, -.95+dy, z), "#7A5D42", 7, (0, 90, 0))
        cyl(.088, .735, (-1.02, -.95+dy, z), b.light, 7, (0, 90, 0))
    lantern(x+.72, y-.72, 1.7, 1.5, .12)


def water_wheel_far(step):
    x, y = MILL
    pond = "#5F7A5A" if step == 0 else STREAM[0]
    disc(.42, -.42, .016, 1.1, pond, 8)
    slab(x, y-.05, 0, 1.2, 1.2, .55 if step == 0 else .9, STONE[2], STONE[1], STONE[0])
    up, right = Vector((0, 0, 1)), Vector((0, 0, 1)).cross(OUT).normalized()

    def ring_piece(a0, a1, n, hub, r, color, u=up):
        for i in range(n):
            a, e = a0+(a1-a0)*i/n, a0+(a1-a0)*(i+1)/n
            flat([hub+(right*cos(t)+u*sin(t))*q for q, t in ((r-.24, a), (r, a), (r, e), (r-.24, e))], color)
    if step == 0:
        lean = (up*.85-OUT*.5).normalized()
        ring_piece(.5, 3.5, 5, Vector((.42, -.42, .42)), 1.05, "#5B4C38", lean)
        flat([(-1.24, -.3, 0), (-1.14, -.3, 0), (-1.04, -.24, 1.5), (-1.14, -.24, 1.5)], "#6E5B45")
        horn(-.95, .9, 0, .5, 0, .9, "#5C7C38", 5)
        return
    for i in range(4 if step == 1 else 2):
        d = right*cos(math.pi*i/(4 if step == 1 else 2)+.2)+up*sin(math.pi*i/(4 if step == 1 else 2)+.2)
        n = d.cross(OUT)*.07
        flat([HUB-d*1.05-n, HUB+d*1.05-n, HUB+d*1.05+n, HUB-d*1.05+n], "#94693F")
    if step == 1:
        return
    ring_piece(-1.2 if step == 2 else 0, 2.7 if step == 2 else tau, 6 if step == 2 else 9, HUB+OUT*.15, R_WHEEL, MILL_WOOD)
    if step == 3:
        slab(x, y, .9, 1.15, 1.15, .85, "#C08B55", "#C08B55", "#A8733F")
    lo = [(x-.76, y-.8, 1.72), (x+.8, y-.8, 1.72), (x+.8, y+.76, 1.72), (x+.8, y-.03, 2.62), (x-.76, y-.03, 2.62)]
    flat([lo[0], lo[1], lo[3], lo[4]], "#4F7F56" if step == 3 else b.light)
    flat([lo[1], lo[2], lo[3]], "#D9A768" if step == 3 else b.wood)
    flat([(-1.4, -.3, 2.72), (.1, -.36, 2.6), (.1, .0, 2.6), (-1.4, .06, 2.72)], STREAM[1] if step == 3 else b.light)
    flat([(-1.26, -.15, 0), (-1.14, -.15, 0), (-1.14, -.15, 2.6), (-1.26, -.15, 2.6)], MILL_WOOD)


if __name__ == "__main__":
    landmarks({
        "hollow_tree": (hollow_tree_0, hollow_tree_1, hollow_tree_2, hollow_tree_3),
        "stone_circle": (stone_circle_0, stone_circle_1, stone_circle_2, stone_circle_3),
        "water_wheel": (water_wheel_0, water_wheel_1, water_wheel_2, water_wheel_3),
    }, {"hollow_tree": hollow_tree_far, "stone_circle": stone_circle_far, "water_wheel": water_wheel_far})
