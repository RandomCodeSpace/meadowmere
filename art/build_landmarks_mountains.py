"""The landmarks of the mountains: the hot spring, the star watch and the ice cave.

    Blender -b -t 5 --factory-startup --python art/build_landmarks_mountains.py [-- <name>_<step> ...]

How the landmarks are made, and what their four steps are, stands in art/landkit.py.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from landkit import *  # noqa: F401,F403
from landkit import build_all, landmarks  # noqa: F401
from build_ages_work import crystal
from build_harbour import rock


# ---- The ice cave ---------------------------------------------------------------------------------

COLD = ("#3E4651", "#707A86", "#A9B2BB")
ICE = ("#1C5D8E", "#6FBFE0", "#D6F2FB")
CRYSTALS = ("#D9F5FD", "#8FD6EE", "#4FA8D2", "#EFFCFF")


# A hill in ledges: height and reach of each, foot to top. Rock stands bare where it is steep, snow lies on the ledges.
LEDGES = ((0, 1.44), (.1, 1.36), (.5, 1.24), (.6, 1.06), (1.02, .95), (1.12, .72), (1.48, .6), (1.58, .42), (1.84, .3))


def mound(mouth, high, snow=1., seed=0):
    """The hill of the cave. `mouth`: how wide it stands open (radians to each side), `high`: how high."""
    n = 27

    def point(a, k):
        z, r = LEDGES[k]
        d = Vector((cos(a), sin(a), 0))
        # Buttresses and gullies run down it, the same ones on every ledge, and each ledge breaks off where it likes.
        rib = abs(noise.noise(d*2.1+Vector((seed, 5, 0))))*2-.42
        r *= 1+.3*rib+.13*noise.noise(d*3.7+Vector((0, seed, z*1.7)))
        z *= 1+.34*noise.noise(d*1.3+Vector((3, seed, 0)))*smooth(1.9, 1.3, z)
        # Lower towards the camera, so that the mouth shows under its brow.
        z *= 1-.1*smooth(1.2, 0, off(a))
        half = mouth*math.sqrt(max(0, 1-(z/high)**2.2)) if mouth and z < high else 0
        if off(a) < half:
            r = .42
        elif off(a) < mouth+.3 and z < high+.3:
            r = max(r, .96)
        return (r*cos(a)-.14-.06*z, r*sin(a)+.14+.06*z, z)

    def paint(p, normal):
        x, y = p.x+.14+.06*p.z, p.y-.14-.06*p.z
        if mouth and math.hypot(x, y) < .6 and p.z < high and off(math.atan2(y, x)) < mouth:
            return ramp(ICE, .3+.5*p.z/high+.5*noise.noise(p*3))
        rgb = ramp(COLD, .3+.16*p.z+.75*noise.noise(Vector((p.x*2.2, p.y*2.2, p.z*5))))
        lies = snow*smooth(.5, .72, normal.z+.25*noise.noise(p*3))
        return rgb.lerp(SNOW, min(1, lies))
    return shell(n, range(len(LEDGES)), point, paint, (-.25, .25, 1.95), 24)


def mouth_at(out, aside, z=0.):
    """A place before the cave: `out` along the way to the camera, `aside` to the right of it."""
    return Vector((out*cos(FACE)-aside*sin(FACE)-.12, out*sin(FACE)+aside*cos(FACE)+.12, z))


def icicles(spots, color="#D6F2FB"):
    for out, aside, z, h in spots:
        cone(.004, .05, h, mouth_at(out, aside, z-h/2), color, 5)


def boulder(at, r, h, seed, snow=.7):
    o = woods.boulder((0, 0), r, h, seed, small=True)
    layer = o.data.attributes["Tint"]
    for v in o.data.vertices:
        t = ramp(COLD, .4+.5*v.co.z/h+.5*noise.noise(v.co*4+Vector((seed, 0, 0))))
        layer.data[v.index].vector = t.lerp(SNOW, snow*smooth(.55, .85, v.normal.z))
    o.location = (at[0], at[1], at[2] if len(at) > 2 else 0)
    return o


def ice(at, r, h, lean=(0, 0)):
    """A crystal that leans by `lean` degrees along x and y."""
    crystal(at[0], at[1], at[2] if len(at) > 2 else 0, r, h, tuple(math.tan(math.radians(a)) for a in lean), CRYSTALS)


def ice_cave_0():
    mound(.5, .8, 1.)
    # The mouth has fallen in: boulders and slabs of ice before it, a broken door in the drift.
    for i, (out, aside, z, r, h) in enumerate(((.86, .1, 0, .36, .52), (.8, -.4, 0, .3, .42), (1.12, -.12, 0, .24, .26), (.98, .46, 0, .27, .34), (.76, -.05, .4, .24, .3), (1.3, .34, 0, .15, .15), (1.26, -.5, 0, .17, .17))):
        boulder(mouth_at(out, aside, z), r, h, 5+i)
    for out, aside, r, h, lean in ((1.0, .24, .1, .62, (12, 18)), (.92, -.26, .08, .5, (-14, 8)), (.7, .5, .09, .5, (10, -12))):
        ice(mouth_at(out, aside), r, h, lean)
    q = mouth_at(1.34, .02, .1)
    box((.4, .06, .62), q, "#6B5642", (62, 14, -30))
    box((.42, .03, .07), q+Vector((.0, -.03, .04)), IRON, (62, 14, -30))
    beam(mouth_at(1.2, .86, 0), mouth_at(1.24, .92, .74), .06, "#6B5642")
    box((.36, .04, .16), mouth_at(1.23, .9, .62), "#8A7257", (0, 24, -38))


def ice_cave_1():
    mound(.6, 1.12, .9)
    icicles(((.84, -.4, 1.06, .34), (.86, -.2, 1.22, .3), (.88, .03, 1.28, .46), (.86, .24, 1.22, .28), (.84, .42, 1.06, .36)))
    for i, (out, aside, r, h) in enumerate(((.95, .92, .28, .36), (1.22, .82, .2, .22), (.92, -.94, .3, .4), (1.2, -.86, .18, .2))):
        boulder(mouth_at(out, aside), r, h, 25+i)
    for out, aside, r, h, lean in ((.5, -.2, .07, .4, (4, 6)), (.52, .22, .06, .3, (-5, 0))):
        ice(mouth_at(out, aside), r, h, lean)
    q = mouth_at(1.16, .42)
    beam(q, q+Vector((-.06, .08, .8)), .035, b.light)
    box((.2, .03, .24), q+Vector((0, 0, .12)), IRON, (12, 0, 40))
    beam(mouth_at(1.2, -.4), mouth_at(1.0, -.52, .74), .035, b.light)
    cone(.03, .0, .4, mouth_at(1.0, -.52, .74), IRON, 4, (90, 0, 40))


def gate_frame(z=1.18, w=.62, out=1.02, color=b.wood):
    for s in (-1, 1):
        beam(mouth_at(out, s*w), mouth_at(out, s*w, z), .11, color)
        beam(mouth_at(out, s*w, z-.32), mouth_at(out, s*(w-.3), z), .07, color)
    beam(mouth_at(out, -w-.14, z+.03), mouth_at(out, w+.14, z+.03), .12, color)


def ice_cave_2():
    mound(.62, 1.2, .9)
    gate_frame(1.2)
    for s in (-1, 1):
        beam(mouth_at(.62, s*.5), mouth_at(.62, s*.5, 1.0), .08, b.light)
    beam(mouth_at(.62, -.56, 1.02), mouth_at(.62, .56, 1.02), .08, b.light)
    # Scaffold up to the brow, a sledge with the first blocks, and a tripod over the top.
    for out, aside in ((1.3, .86), (1.3, -.86), (.72, 1.1), (.72, -1.1)):
        beam(mouth_at(out, aside), mouth_at(out, aside, 1.85), .06, b.light)
    for i in range(4):
        beam(mouth_at(1.32-.13*i, -.94, 1.42), mouth_at(1.32-.13*i, .94, 1.42), .042, (b.light, "#B98A50")[i % 2]).scale.x *= 2.7
    beam(mouth_at(1.3, -.86, .1), mouth_at(.72, -1.1, 1.4), .045, b.wood)
    beam(mouth_at(1.3, .86, .1), mouth_at(.72, 1.1, 1.4), .045, b.wood)
    beam(mouth_at(1.32, .88, 1.8), mouth_at(1.32, -.88, 1.8), .04, b.light)
    ladder(mouth_at(1.5, .62), mouth_at(1.32, .5, 1.46))
    sledge(1.42, -.32, 1)
    for out, aside, r, h, lean in ((.0, -.3, .1, .5, (6, -8)), (.05, .25, .12, .62, (-4, 10))):
        ice(mouth_at(out, aside, 1.5), r, h, lean)


def sledge(out, aside, load=2):
    at = lambda o, s, z: mouth_at(out+o, aside+s, z)
    for s in (-.15, .15):
        beam(at(-.26, s, .035), at(.3, s, .035), .045, b.wood)
        beam(at(.3, s, .035), at(.4, s, .16), .04, b.wood)
    for i in range(4):
        beam(at(-.2+.14*i, -.2, .09), at(-.2+.14*i, .2, .09), .05, b.light)
    turn = math.degrees(FACE)
    for i in range(load):
        box((.22, .3, .2), at(-.12+.24*i, 0, .22), ("#BFEAF8", "#9ADCF2")[i % 2], (0, 0, turn))


def ice_cave_3():
    mound(.68, 1.3, .85)
    turn = math.degrees(FACE)
    # The hall: ice from floor to roof, brighter towards the back and a floor of ice with a track for the sledge.
    back = [mouth_at(.42, u, v) for u, v in ((-.42, .02), (.42, .02), (.46, .6), (.24, 1.02), (0, 1.14), (-.24, 1.02), (-.46, .6))]
    c.mesh([tuple(p) for p in back], [tuple(range(7))], "#6FD8FF")
    for u, h, r in ((-.4, .74, .1), (.42, .66, .1), (-.22, .42, .075), (.2, .36, .07)):
        ice(mouth_at(.56+.1*abs(u), u), r, h, (0, 0))
    c.mesh([tuple(mouth_at(o, s, .04)) for o, s in ((.4, -.54), (1.14, -.58), (1.14, .58), (.4, .54))], [(0, 1, 2, 3)], "#A9DCEE")
    for s in (-.15, .15):
        c.mesh([tuple(mouth_at(o, s+w, .05)) for o, w in ((.5, -.035), (1.16, -.035), (1.16, .035), (.5, .035))], [(0, 1, 2, 3)], b.wood)
    # The gate: a strong frame with a shingled hood, doors thrown open, lamps on both sides.
    gate_frame(1.24, .66, 1.06, "#7B4A2A")
    for s in (-1, 1):
        a, e = mouth_at(1.06, s*.6), mouth_at(1.38, s*1.0)
        way = e-a
        o = box((way.length, .06, 1.02), (a+e)/2+Vector((0, 0, .56)), "#3E7FA6", (0, 0, math.degrees(math.atan2(way.y, way.x))))
        for z in (.26, .86):
            box((way.length*1.01, .08, .07), (a+e)/2+Vector((0, 0, z)), IRON, (0, 0, math.degrees(math.atan2(way.y, way.x))))
        lantern(*mouth_at(1.2, s*.72, 1.3), 1.3, .12)
    ridge = [mouth_at(o, s, z) for o, s, z in ((.8, -.92, 1.28), (1.36, -.92, 1.28), (1.36, .92, 1.28), (.8, .92, 1.28), (.8, 0, 1.72), (1.42, 0, 1.72))]
    c.mesh([tuple(p) for p in ridge], [(0, 1, 5, 4), (5, 2, 3, 4), (1, 2, 5)], "#4A6E8C")
    # Snow never leaves this roof: a thick white quilt on either side, its lower edge drawn down in tongues.
    for s in (-1, 1):
        low = [(o, s*u, z) for o, u, z in ((.78, .93, 1.27), (.95, .97, 1.25), (1.08, .86, 1.31), (1.2, .98, 1.25), (1.33, .88, 1.3), (1.43, .95, 1.26))]
        rows = [[mouth_at(o, u, z+.05) for o, u, z in low], [mouth_at(o, u, z+.13) for o, u, z in low], [mouth_at(o, 0, 1.86) for o, _, _ in low]]
        v = [tuple(q) for row in rows for q in row]
        f = [(6*k+i, 6*k+i+1, 6*k+i+7, 6*k+i+6) for k in range(2) for i in range(5)]+[(5, 11, 17), (0, 12, 6)]
        if s > 0:
            f = [tuple(reversed(q)) for q in f]
        painted(c.mesh(v, f, "white"), lambda p, n: SNOW if p.z > 1.45 else SNOW.lerp(ramp(COLD, .85), .3), 50)
    for s in (-1, 1):
        beam(mouth_at(1.41, s*.96, 1.23), mouth_at(1.46, 0, 1.72), .07, "#FFF6E2")
    ball(.075, mouth_at(1.44, 0, 1.8), GOLD)
    # Crystals stand on the hill like a crown.
    for out, aside, z, r, h, lean in ((-.1, 0, 1.55, .17, 1.05, (0, 0)), (.1, -.36, 1.45, .13, .74, (4, -16)), (.06, .38, 1.45, .13, .8, (-4, 16)), (-.3, -.3, 1.42, .1, .56, (-14, -10)), (-.28, .34, 1.42, .1, .5, (-12, 12)), (.62, -.86, .5, .09, .5, (6, -18)), (.6, .88, .5, .09, .46, (6, 18))):
        ice(mouth_at(out, aside, z), r, h, lean)
    # What it keeps cold: barrels, a crate of food, a sledge of ice.
    b.barrel(*mouth_at(1.12, 1.12)[:2], .14)
    b.barrel(*mouth_at(.84, 1.24)[:2], .12)
    q = mouth_at(1.1, -1.12)
    box((.34, .34, .24), q+Vector((0, 0, .12)), b.light, (0, 0, turn))
    for i, col in enumerate(("#D9534F", "#6FAE3E", "#E9B24A")):
        heap(q.x-.07+.14*(i % 2), q.y-.07+.14*(i//2), .24, .08, col)
    sledge(1.46, 0, 2)


def way_out(out, aside):
    q = mouth_at(out, aside)
    return q.x, q.y


def ice_cave_far(step):
    top = "#EDF4FA"
    horn(-.14, .14, 0, 1.42, 1.1, .62, COLD[1], 7, top, .3)
    horn(-.18, .18, .62, .95, .62, .56, COLD[1], 6, top, .5)
    horn(-.24, .24, 1.18, .55, 0, .8, top, 5)
    q = [mouth_at(1.24, -.5), mouth_at(1.24, .5), mouth_at(1.16, .42, .7), mouth_at(1.1, 0, 1.0), mouth_at(1.16, -.42, .7)]
    c.mesh([tuple(p) for p in q], [tuple(range(5))], ("#5C6672", ICE[0], ICE[0], "#6FD8FF")[step])
    if step == 2:
        x, y = way_out(1.2, 0)
        slab(x, y, 1.4, .9, .9, .06, b.light, b.wood)
    if step == 3:
        for out, aside, h in ((-.1, 0, 1.0), (.06, .4, .75), (.08, -.4, .7)):
            horn(*way_out(out, aside), 1.45, .17, 0, h, "#8FD6EE", 3)
        ridge = [mouth_at(o, s, z) for o, s, z in ((1.4, -.92, 1.0), (1.4, 0, 1.45), (1.4, .92, 1.0), (.9, .92, 1.0), (.9, 0, 1.45), (.9, -.92, 1.0))]
        c.mesh([tuple(p) for p in ridge], [(1, 0, 5, 4), (2, 1, 4, 3)], top)
        flat([mouth_at(1.42, -.92, .98), mouth_at(1.42, .92, .98), mouth_at(1.42, .92, .82), mouth_at(1.42, -.92, .82)], "#3E7FA6")

# ---- The hot spring --------------------------------------------------------------------------------

# Three basins down the slope to the camera: place, reach, height of the rim.
BASINS = ((-.6, .6, .6, 1.02), (.0, .02, .72, .62), (.52, -.56, .92, .27))
SINTER = ("#A78E6E", "#E4D3B4", "#FFF8E8")


def basin(k, fill=None, dead=False, jag=0.):
    """A round bowl of pale stone that the water built itself; `fill`: its water, or None when it is dry."""
    x, y, r, h = BASINS[k]
    n = 16
    out = lambda a: 1+.07*sin(3*a+k)+.05*noise.noise(Vector((cos(a)*2, sin(a)*2, k*3)))
    edge = lambda a: h*(1-jag*max(0, noise.noise(Vector((cos(a)*1.5, sin(a)*1.5, k*5+1)))*2.2))
    rows = ((1.13, 0), (1.05, .55), (1.0, .93), (.93, 1.0), (.84, .9), (.8, .55))

    def point(a, i):
        q, t = rows[i]
        w = r*q*out(a)
        return (x+w*cos(a), y+w*sin(a), edge(a)*t)

    def paint(p, normal):
        t = .4+.5*p.z/h+.5*noise.noise(Vector((p.x*3, p.y*3, p.z*9)))
        if dead:
            return ramp(("#5F574B", "#8E8373", "#B7AC98"), t).lerp(MOSS, max(0, min(.7, .4*normal.z+noise.noise(p*2.3))))
        # Ochre where the water runs over the rim.
        return ramp(SINTER, t).lerp(Vector(c.hex_rgb("#D9A25C")), max(0, min(.6, 1.2*noise.noise(p*2.6+Vector((k, 0, 0))))))
    shell(n, range(len(rows)), point, paint)
    z = h*.62
    if fill:
        disc(x, y, h*.86, r*.9, fill[0], n)
        disc(x-.03, y+.03, h*.86+.006, r*.62, fill[1], 12)
        disc(x-.05, y+.05, h*.86+.012, r*.3, fill[2], 9)
    else:
        disc(x, y, z, r*.86, "#6E5F4C" if dead else "#8D7A5F", n)


HOT = ("#38A9B8", "#66CFCF", "#B4F0E4")


def spill(k):
    """Where one basin runs over into the next."""
    x, y, r, h = BASINS[k]
    u, w, q, z = BASINS[k+1]
    for s, w in ((-.24, .1), (.12, .15)):
        p = Vector((x, y, h*.97))+OUT*r*.92+ACROSS*s
        fall = ((p, w), (p+OUT*.11-Vector((0, 0, .05)), w), (p+OUT*.17+Vector((0, 0, (z*.86-h*.97)*.55)), w*.86), (p+OUT*.2+Vector((0, 0, z*.86-h*.97+.02)), w*1.25))
        for (a, wa), (e, we), col in zip(fall, fall[1:], (HOT[1], "#8FDEDC", HOT[2])):
            flat([a-ACROSS*wa, a+ACROSS*wa, e+ACROSS*we, e-ACROSS*we], col)


BATH = (.86, .84)


def bath_frame(col=b.light, h=1.16):
    x, y = BATH
    for dx in (-.4, .4):
        for dy in (-.4, .4):
            beam((x+dx, y+dy, 0), (x+dx, y+dy, h), .08, col)
    for s in (-1, 1):
        beam((x-.48, y+s*.4, h), (x+.48, y+s*.4, h), .07, b.wood)
        beam((x+s*.4, y-.48, h), (x+s*.4, y+.48, h), .07, b.wood)


def hot_spring_0():
    for k in range(3):
        basin(k, None, True, (.35, .5, .6)[k])
    for i, (x, y, z, w) in enumerate(((-.15, -.95, .0, .26), (1.2, .1, 0, .3), (.98, .34, 0, .22), (-1.0, -.1, 0, .32), (-.72, -.4, 0, .22), (.3, .84, 0, .3), (.4, -.5, .16, .2))):
        quay_stone(x, y, z, w, w*.85, w*.7, 600+i, (12, -14), 37*i, 0, STONE)
    # A dead bush, brambles over the highest bowl, and one warm puddle that never dried.
    limb(((.95, .95, 0), (.9, .9, .5), (1.05, .78, .95)), .07, .025, bark_grey, 4)
    limb(((.9, .9, .42), (.68, .98, .82)), .04, .015, bark_grey, 3)
    limb(((.97, .85, .66), (.9, .62, .98)), .03, .012, bark_grey, 3)
    disc(.6, -.62, .175, .3, "#4E8E8A", 9, 1.2, .8)
    bramble([((-.86, .84, .92), .2), ((-.62, 1.0, .8), .17)], 6, 34, ("#3E4B2C", "#6F7F45", "#A3AC62"))


def bark_grey(p, n):
    return ramp(("#4B443B", "#857B6C", "#B2A896"), .5+noise.noise(p*5))


def hot_spring_1():
    for k in range(3):
        basin(k, None if k == 0 else ("#4C9AA0", "#63B1AF", "#86C9C0"), False, (.12, .1, .0)[k])
    # Mended rims, stones sorted, buckets and a trowel board.
    for i in range(6):
        quay_stone(1.0+.26*(i % 3)-.1, .55+.3*(i//3), .0, .23, .24, .17, 620+i, (0, 0), 4*i, 0, ("#A78E6E", "#D9C7A8", "#F2E6CF"))
    for x, y in ((-.5, -.92), (-.72, -.78)):
        cone(.09, .12, .17, (x, y, .09), "#A8743B", 7)
    beam((-.98, -.28, 0), (-.82, -.12, .85), .04, b.wood)
    box((.18, .03, .2), (-1.0, -.3, .1), IRON, (0, 0, 45))
    for x, y in ((1.26, .4), (.46, 1.24), (1.26, 1.24)):
        beam((x, y, 0), (x, y, .5), .045, b.light)


def hot_spring_2():
    for k in range(3):
        basin(k, HOT if k else ("#4C9AA0", "#63B1AF", "#86C9C0"))
    spill(1)
    bath_frame()
    x, y = BATH
    for dx, dy in ((-.48, -.48), (.48, -.48), (.48, .48)):
        beam((x+dx, y+dy, 1.16), (x, y, 1.86), .055, b.light)
    beam((x, y, 1.1), (x, y, 1.96), .07, b.wood)
    scaffold(((-1.3, .1), (-1.3, 1.1)), 1.5, (((-1.3, .1), (-1.3, 1.1), 1.02),), .15)
    ladder((-1.06, -.24, 0), (-1.18, .1, 1.06))
    for i in range(4):
        box((.62, .12, .04), (-.62, -1.05+.03*i, .03+.045*i), PLANK[i % 2], (0, 0, 24+5*i))
    for i in range(3):
        quay_stone(1.32-.02*i, .1-.27*i, 0, .23, .24, .17, 630+i, (0, 0), 5*i, 0, ("#A78E6E", "#D9C7A8", "#F2E6CF"))


def hot_spring_3():
    for k in range(3):
        basin(k, HOT)
    spill(0)
    spill(1)
    # The bath house: open on two sides, a roof that sweeps up at its corners, a lantern on top.
    x, y = BATH
    box((1.0, 1.0, .1), (x, y, .05), b.pale)
    bath_frame("#A8442F")
    box((.8, .05, .92), (x, y+.38, .6), "#F4E2BE")
    box((.05, .8, .92), (x-.38, y, .6), "#F4E2BE")
    for z in (.42, .8):
        box((.82, .06, .05), (x, y+.355, z), "#A8442F")
    box((.62, .3, .2), (x+.02, y+.18, .2), b.light)

    def sweep(z, w, h, tip, col, lip):
        """One tier of roof: hollow slopes, corners drawn up."""
        rows = ((1, 0, tip), (.72, .3, 0), (.4, .66, 0), (.12, 1, 0))
        v = []
        for q, t, up in rows:
            for i in range(8):
                a = tau*i/8+math.pi/4
                corner = i % 2 == 0
                d = q*w*(1.0 if corner else .7071)
                v.append((x+d*cos(a), y+d*sin(a), z+h*t+(up if corner else 0)))
        f = [(8*k+i, 8*k+(i+1) % 8, 8*k+8+(i+1) % 8, 8*k+8+i) for k in range(3) for i in range(8)]
        o = c.mesh(v, f+[tuple(range(24, 32)), tuple(reversed(range(8)))], col)
        for i in range(8):
            if i in (4, 5, 6, 7, 0, 1):
                beam(v[i], v[(i+1) % 8], .055, lip)
        return o
    sweep(1.16, .98, .5, .1, "#C5472F", "#F2C14E")
    box((.3, .3, .16), (x, y, 1.7), LIT)
    sweep(1.76, .44, .34, .07, "#C5472F", "#F2C14E")
    ball(.07, (x, y, 2.16), GOLD, 1)
    for dx, dy in ((.52, -.52), (-.5, -.52), (.52, .5)):
        lantern(x+dx, y+dy, 1.2, 1.4, .14)
    # Stepping stones, stone lamps, towels on a rail, a pine at the top of the water.
    for i, (px, py) in enumerate(((1.3, .02), (1.42, -.28), (1.36, -.98))):
        cone(.13, .11, .07, (px, py, .035), ("#C9BEA6", "#B5AA92")[i % 2], 7)
    for px, py in ((-.42, -.86), (-1.16, .0)):
        cone(.12, .07, .3, (px, py, .15), "#A79F8E", 5)
        cyl(.1, .13, (px, py, .36), LIT, 5)
        cone(.17, .03, .13, (px, py, .49), "#8E8676", 5)
    for px in (-1.12, -.72):
        beam((px, -.74+.1*(px+1), 0), (px, -.74+.1*(px+1), .5), .035, b.wood)
    beam((-1.16, -.76, .5), (-.68, -.71, .5), .035, b.wood)
    for i, col in enumerate(("#FFF6E2", "#7FB2CC", "#E9704B")):
        box((.12, .05, .26), (-1.06+.15*i, -.75, .38), col)
    for k in range(4):
        cone(.36-.07*k, .02, .36, (-1.14, 1.12, .5+.24*k), ("#40794F", "#4E8A5B")[k % 2], 7)
    cyl(.06, .4, (-1.14, 1.12, .2), b.dark, 5)


def hot_spring_far(step):
    tint = {0: ("#8E8373", "#6E5F4C"), 1: ("#E4D3B4", "#5AA6A8"), 2: ("#F2E6CF", HOT[1]), 3: ("#F2E6CF", HOT[1])}[step]
    for k, (x, y, r, h) in enumerate(BASINS):
        horn(x, y, 0, r*1.1, r, h, tint[0], 5 if step == 3 else 6, tint[1] if step or k == 2 else "#6E5F4C")
    x, y = BATH
    if step == 3:
        slab(x, y, 0, .8, .8, 1.15, "#F4E2BE", "#A8442F", LIT_SIDE)
        horn(x, y, 1.12, .98, .2, .55, "#C5472F", 4, None, math.pi/4)
        horn(x, y, 1.74, .44, 0, .4, "#C5472F", 4, None, math.pi/4)
    elif step == 2:
        for dx, dy in ((-.4, -.4), (.4, -.4), (.4, .4)):
            flat([(x+dx-.05, y+dy-.05, 0), (x+dx+.05, y+dy+.05, 0), (x+dx+.05, y+dy+.05, 1.16), (x+dx-.05, y+dy-.05, 1.16)], b.light)
        horn(x, y, 1.12, .68, 0, .75, b.light, 4, None, math.pi/4)


# ---- The star watch ----------------------------------------------------------------------------------

NIGHT, NIGHT_L, BRASS = "#34437E", "#4C5EA3", "#D9A441"
LOOK = Vector((cos(FACE+1.05), sin(FACE+1.05), 0))  # where the telescope points: to the right on the screen


def watch_r(z):
    return .58-.055*z+.12*math.exp(-z*3)


def watch_wall(worn):
    pale = ("#8C8678", "#C7C0B0", "#EFE9DA") if worn else ("#B5AD9B", "#E9E1CF", "#FFFAEE")

    def paint(p, n):
        t = .5+.7*noise.noise(Vector((p.x*2.4, p.y*2.4, p.z*5)))
        return ramp(pale, t).lerp(MOSS, (.7 if worn else 0)*max(0, min(1, .9-p.z+noise.noise(p*3))))
    return paint


def watch_rock():
    for x, y, w, d, h, seed in ((0, 0, 1.9, 1.8, .3, 4), (-.62, .55, 1.0, 1.1, .52, 6), (.62, .66, .95, .85, .42, 8), (-.72, -.5, .8, .7, .22, 9)):
        rock(x, y, 0, w, d, h, seed)


def iron_ribs(at, r, tilt=(0, 0, 0), arcs=4, col=IRON):
    """The bare ribs of a dome."""
    before = set(b.parts())
    for i in range(arcs):
        a = math.pi*i/arcs
        d = Vector((cos(a), sin(a), 0))
        pts = [d*r*cos(t)+Vector((0, 0, r*sin(t))) for t in [math.pi*k/6 for k in range(7)]]
        for p, q in zip(pts, pts[1:]):
            beam(p, q, .045, col)
    rim((0, 0, 0), (0, 0, 1), r-.05, r+.04, .07, 0, tau, 12, col)
    m = Matrix.Translation(at) @ Euler([math.radians(q) for q in tilt]).to_matrix().to_4x4()
    b.bpy.context.view_layer.update()
    for o in later(before):
        o.matrix_world = m @ o.matrix_world


def telescope(at, way, s=1., old=False):
    at, way = Vector(at), Vector(way).normalized()
    for r, a, e, col in ((.15, -.3, .42, "#6B5B40" if old else BRASS), (.115, .42, .92, "#7D6C4E" if old else "#F2C96B"), (.14, .9, 1.02, IRON), (.07, -.5, -.3, IRON)):
        o = cyl(r*s, (e-a)*s, at+way*(a+e)/2*s, col, 9)
        o.rotation_euler = way.to_track_quat('Z', 'Y').to_euler()


def star_watch_0():
    watch_rock()
    broken_tube(0, 0, watch_r, 1.35, watch_wall(True), 14, jag=.42, seed=.6, floor=.2)
    iron_ribs((.92, -.62, .1), .5, (28, -24, 10), 3, "#7A5A44")
    telescope((-.72, -.98, .2), (.8, -.35, .12), .85, True)
    for i, (x, y, z, w) in enumerate(((-.2, -1.1, 0, .28), (.3, -.98, .1, .22), (-1.15, -.45, 0, .3), (1.1, .4, .1, .28), (.5, -1.3, 0, .2))):
        quay_stone(x, y, z, w, w*.8, w*.7, 720+i, (12, -14), 41*i, 0, ("#8C8678", "#C7C0B0", "#EFE9DA"))
    bramble([((-.52, -.36, .5), .2), ((-.4, -.5, .85), .15), ((-.62, -.5, .26), .2)], 7, 40, ("#3E4B2C", "#6F7F45", "#A3AC62"))


def star_watch_1():
    watch_rock()
    broken_tube(0, 0, watch_r, 1.35, watch_wall(False), 14, jag=.08, seed=.6, floor=.2)
    # The ribs of the dome lie ready, the great glass rests on trestles.
    iron_ribs((.98, -.72, .06), .46, (0, 0, 10), 3)
    for x, y in ((-1.02, -.62), (-.5, -1.02)):
        for s in (-1, 1):
            beam((x+.12*s, y+.12*s, 0), (x, y, .46), .045, b.wood)
    telescope((-.86, -.74, .54), (.72, -.55, .03), .9)
    for i in range(5):
        quay_stone(-1.15+.24*(i % 3), .98-.0*i, .0+.2*(i//3), .22, .24, .19, 740+i, (0, 0), 3*i, 0, ("#B5AD9B", "#E9E1CF", "#FFFAEE"))
    ladder((.5, -.62, .25), (.2, -.42, 1.42))


def balcony(z=2.3):
    cone(.5, .8, .16, (0, 0, z-.06), "#D8CFBB", 12)
    cyl(.82, .06, (0, 0, z+.05), "#FFF6E2", 12)


def star_watch_2():
    watch_rock()
    shell(12, (.15, .9, 1.6, 2.3), lambda a, z: (watch_r(z)*cos(a), watch_r(z)*sin(a), z), watch_wall(False), (0, 0, 2.3))
    balcony()
    iron_ribs((0, 0, 2.4), .56, (0, 0, 20), 4)
    posts = ((-.72, -.9), (.72, -.9), (.92, .62))
    scaffold(posts, 2.9, ((posts[0], posts[1], 1.12), (posts[1], posts[2], 1.12), (posts[0], posts[1], 2.02)), .15,
             (((*posts[0], .1), (*posts[1], 1.1)), ((*posts[1], .1), (*posts[2], 1.1))))
    beam((.72, -.9, 2.8), (.72, -.9, 3.3), .06, b.light)
    beam((.5, -.6, 3.2), (1.12, -1.2, 3.34), .055, b.light)
    beam((1.12, -1.2, 3.34), (1.12, -1.2, 1.4), .02, b.dark)
    telescope((1.02, -1.2, 1.3), (.6, .0, .5), .62)
    ladder((.98, -1.02, 0), (.8, -.8, 1.14))


def star_watch_3():
    watch_rock()
    shell(12, (.15, .9, 1.6, 2.3), lambda a, z: (watch_r(z)*cos(a), watch_r(z)*sin(a), z), watch_wall(False), (0, 0, 2.3))
    # Two bands of the night sky round the tower, warm windows between them, a door with a round head.
    for z in (.95, 1.95):
        spun([(watch_r(z)+.02, z-.07), (watch_r(z)+.025, z+.07)], 0, 0, NIGHT, 12, False)
    for a, z in ((FACE-.5, 1.45), (FACE+.5, 1.72), (FACE+.1, 2.12)):
        q = watch_r(z)
        o = box((.05, .17, .28), (q*cos(a), q*sin(a), z), LIT, (0, 0, math.degrees(a)))
    o = box((.08, .32, .5), ((watch_r(.5)+.02)*cos(FACE), (watch_r(.5)+.02)*sin(FACE), .52), "#7B4A2A", (0, 0, -45))
    for i in range(2):
        box((.24, .46-.0*i, .1), ((.84-.16*i)*cos(FACE), (.84-.16*i)*sin(FACE), .1+.1*i), b.pale, (0, 0, -45))
    # The stair winds up the outside to the balcony.
    for i in range(11):
        a, z = FACE+.75+i*.33, .42+i*.175
        q = watch_r(z)+.13
        box((.3, .24, .06), (q*cos(a), q*sin(a), z), ("#D8CFBB", "#C2B9A5")[i % 2], (0, 0, math.degrees(a)))
    balcony()
    ring_ = [(.77*cos(FACE+t), .77*sin(FACE+t)) for t in [-1.9+.54*i for i in range(8)]]
    for i, (x, y) in enumerate(ring_):
        beam((x, y, 2.36), (x, y, 2.62), .035, NIGHT)
        if i:
            beam((*ring_[i-1], 2.62), (x, y, 2.62), .04, GOLD)
    with b.moving("telescope", (0, 0, 2.4), b.UP):
        # The dome is open along the way the glass looks, dark within; ribs and stars of gold.
        n, r = 14, .6
        lo = math.atan2(LOOK.y, LOOK.x)
        gap = .3
        cyl(r+.03, .1, (0, 0, 2.42), BRASS, n)
        v, f = [], []
        steps = [0, .42, .84, 1.2, math.pi/2-.06]
        for t in steps:
            for i in range(n+1):
                a = lo+gap+(tau-2*gap)*i/n
                v.append((r*cos(t)*cos(a), r*cos(t)*sin(a), 2.46+r*1.08*sin(t)))
        for k in range(len(steps)-1):
            f += [(k*(n+1)+i, k*(n+1)+i+1, (k+1)*(n+1)+i+1, (k+1)*(n+1)+i) for i in range(n)]
        c.shade_smooth(c.mesh(v, f, NIGHT))
        c.mesh([tuple(LOOK*.2+LOOK.cross(Vector((0, 0, 1)))*s*.2+Vector((0, 0, z))) for s, z in ((-1, 2.46), (1, 2.46), (1, 3.0), (-1, 3.0))], [(0, 1, 2, 3), (3, 2, 1, 0)], "#1D2440")
        for s in (-1, 1):
            a = lo+s*gap
            pts = [(r*1.01*cos(t)*cos(a), r*1.01*cos(t)*sin(a), 2.46+r*1.09*sin(t)) for t in steps]
            for p, q in zip(pts, pts[1:]):
                beam(p, q, .045, GOLD)
        for i, (a, t) in enumerate(((FACE-.35, .5), (FACE-.95, .8), (FACE+.12, .95), (FACE-.7, .25))):
            d = Vector((cos(t)*cos(a), cos(t)*sin(a), sin(t)*1.08))
            q = Vector((0, 0, 2.46))+d*r*1.015
            u = Vector((-sin(a), cos(a), 0))
            w = d.cross(u)
            size = (.085, .07, .075, .06)[i]
            flat([q+u*size, q+w*size, q-u*size, q-w*size], LIT)
        telescope(Vector((0, 0, 2.62))+LOOK*.2, LOOK+Vector((0, 0, .72)), .98)
    cone(.05, .0, .3, (0, 0, 3.24), GOLD, 5)
    # A globe of rings before the door shows how the planets go.
    x, y = -.55, -1.12
    cone(.16, .06, .34, (x, y, .17), "#C2BDB4", 7)
    rim((x, y, .62), OUT, .2, .245, .035, 0, tau, 10, GOLD)
    rim((x, y, .62), (.3, .2, 1), .2, .245, .035, 0, tau, 10, BRASS)
    ball(.085, (x, y, .62), NIGHT_L, 1)
    for x, y in ((1.05, -.95), (.98, -.02)):
        beam((x, y, 0), (x, y, .5), .045, IRON)
        cyl(.07, .12, (x, y, .55), LIT, 6)
        cone(.1, .02, .08, (x, y, .65), IRON, 6)


def star_watch_far(step):
    slab(0, 0, 0, 1.6, 1.6, .26, "#C2BDB4", "#98938C", "#6E6A66")
    wall = "#B9B2A2" if step == 0 else "#F1EADA"
    top = 1.35 if step < 2 else 2.35
    horn(0, 0, .2, .62, .5, top-.2, wall, 6, "#3A322B" if step < 2 else None, .3)
    if step == 0:
        horn(.92, -.7, .05, .5, .16, .42, "#7A5A44", 5)
        flat([(-.95, -.9, .1), (-.1, -1.2, .16), (-.06, -1.02, .3), (-.92, -.72, .24)], "#6B5B40")
    elif step == 1:
        horn(.98, -.72, .05, .46, .16, .42, IRON, 5)
        flat([(-1.2, -.5, .45), (-.3, -1.2, .45), (-.2, -1.08, .62), (-1.1, -.38, .62)], BRASS)
    else:
        horn(0, 0, 2.2, .52, .84, .14, "#D8CFBB", 6, "#FFF6E2", .3)
        col, n = (NIGHT, 7) if step == 3 else (IRON, 6)
        horn(0, 0, 2.38, .64, .46, .4, col, n, None, .2)
        horn(0, 0, 2.78, .46, 0, .3, NIGHT_L if step == 3 else "#56636F", n, None, .2)
        if step == 3:
            a, e = Vector((0, 0, 2.7))+LOOK*.3, Vector((0, 0, 3.3))+LOOK*1.2
            w = Vector((0, 0, .13))-LOOK*.09
            flat([a-w, e-w, e+w, a+w], BRASS)
        else:
            for px, py in ((-.72, -.9), (.72, -.9), (.92, .62)):
                flat([(px-.05, py-.05, 0), (px+.05, py+.05, 0), (px+.05, py+.05, 2.9), (px-.05, py-.05, 2.9)], b.light)


if __name__ == "__main__":
    landmarks({
        "hot_spring": (hot_spring_0, hot_spring_1, hot_spring_2, hot_spring_3),
        "star_watch": (star_watch_0, star_watch_1, star_watch_2, star_watch_3),
        "ice_cave": (ice_cave_0, ice_cave_1, ice_cave_2, ice_cave_3),
    }, {"hot_spring": hot_spring_far, "star_watch": star_watch_far, "ice_cave": ice_cave_far})
