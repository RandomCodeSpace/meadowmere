"""Five levels of a building, each with an outline of its own.

    Blender -b --factory-startup --python art/build_levels.py [-- home_1 hall_2 ...]

The level must be readable from the village camera at a glance, so each one
changes shape, height and material, not only colour:
1 straw and wattle, round and low. 2 logs and wooden shingles, steep, with a
porch. 3 field stone and slate, with a cross wing. 4 brick, tall and narrow,
with stepped gables. 5 whitewash and copper, with a round tower and gold.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
_argv, sys.argv = sys.argv, [*sys.argv[:1], "--", "-"]  # borrow the pieces, build none of the older models
import build_buildings as b
sys.argv = _argv
import common as c

box, cyl, cone, ball, beam = c.box, c.cylinder, c.cone, c.sphere, b.beam
tau = math.tau
STRAW = ("#C99A45", "#E8C267", "#D9AE54", "#F4D98B")
SHINGLE = ["#7A4A2A", "#C98A4B", "#A96B38", "#DDA05C"]
SLATE = ["#33465C", "#6C8398", "#566E84", "#8299AC"]
CLAY = ["#7E2A2B", "#D4552F", "#A83A29", "#EE7A45"]
COPPER = ["#1E6E68", "#46AE9E", "#2F9084", "#6CC8B4"]
WATTLE, WATTLE_D = "#E5C48E", "#B98D55"
LOG, LOG_D, LOG_E = "#B27A43", "#8E5B2F", "#E8BE82"
WHITE, GOLD = "#FFF6E2", "#F2C14E"
IRON = "#3E4A55"


def around(n, r, start=0.):
    return [(r*math.cos(start+i*tau/n), r*math.sin(start+i*tau/n)) for i in range(n)]


def later(before):
    return [o for o in b.parts() if o not in before]


def across(build, at=(0, 0)):
    """Build something whose ridge runs front to back, then turn it to run left to right."""
    before = set(b.parts())
    build()
    new = later(before)
    b.turn(new, math.pi/2)
    for o in new:
        o.location.x += at[0]
        o.location.y += at[1]


def straw_cone(x, y, z, r, h, layers=4, n=14):
    """Thatch in ragged rings, each a little wider than the one above."""
    for k in range(layers):
        lo, hi = 1-k/layers, 1-(k+1)/layers
        cone(r*lo, r*max(hi-.05, .05), h/layers*1.32, (x, y, z+h*(k+.6)/layers), STRAW[k % 2+(k > 1)], n, (0, 0, 13*k))
    for i, (dx, dy) in enumerate(around(n, r*.97)):
        cone(.068, .02, .17, (x+dx, y+dy, z-.015), STRAW[i % 3], 4, (0, 0, i*31))
    cyl(.085*r+.03, .13, (x, y, z+h+.02), STRAW[0], 8)
    cone(.05, .13, .13, (x, y, z+h+.13), STRAW[3], 7)


def straw_roof(length, span, z, h):
    """A long thatched roof with rounded ends; the ridge runs left to right."""
    layers = 4
    for k in range(layers):
        lo = 1-.86*k/layers
        hi = 1-.86*(k+1)/layers
        z0, z1 = z+h*k/layers-.03, z+h*(k+1)/layers+.05
        ring = lambda s, zz: [(s*span/2*math.sin(a)*1.0+math.copysign(length/2-span/2, math.sin(a) or 1), -s*span/2*math.cos(a), zz) for a in [tau*(i+.5)/16 for i in range(16)]]
        v = ring(lo, z0)+ring(hi, z1)
        f = [tuple(reversed(range(16))), tuple(range(16, 32))]+[(i, (i+1) % 16, 16+(i+1) % 16, 16+i) for i in range(16)]
        c.mesh(v, f, STRAW[(k+1) % 3])
    box((length-span*.55, .2, .13), (0, 0, z+h+.03), STRAW[0])
    for i in range(5):
        x = (i-2)*(length-span*.6)/4.4
        for s in (-1, 1):
            beam((x, 0, z+h+.12), (x+.02, s*.2, z+h-.13), .045, b.dark)
    for i in range(16):
        a = tau*(i+.5)/16
        cone(.07, .02, .18, (span/2*.98*math.sin(a)+math.copysign(length/2-span/2, math.sin(a)), -span/2*.98*math.cos(a), z-.03), STRAW[i % 3], 4)


def logs(w, d, z, rows, r=.078):
    """Walls of round logs that cross at the corners."""
    box((w-.1, d-.1, rows*r*1.86), (0, 0, z+rows*r*.93), LOG_D)
    for k in range(rows):
        h = z+r+k*r*1.86
        for s in (-1, 1):
            cyl(r, w+.2, (0, s*d/2, h), (LOG, "#A56E3A")[k % 2], 7, (0, 90, 0))
            cyl(r*.72, w+.215, (0, s*d/2, h), LOG_E, 7, (0, 90, 0))
            cyl(r, d+.2, (s*w/2, 0, h+r*.9), ("#A56E3A", LOG)[k % 2], 7, (90, 0, 0))
            cyl(r*.72, d+.215, (s*w/2, 0, h+r*.9), LOG_E, 7, (90, 0, 0))


def stone_chimney(x, y, base, top, w=.3):
    n = max(3, round((top-base)/.2))
    for i in range(n):
        k = 1-.32*i/n
        box((w*k, w*k*1.05, (top-base)/n*.97), (x, y, base+(top-base)*(i+.5)/n), ("#B9B3A4", "#A19B8D", "#CBC4B2")[i % 3], (0, 0, (-1)**i*4))
    box((w*.86, w*.9, .07), (x, y, top+.02), b.slate)
    box((w*.45, w*.5, .03), (x, y, top+.05), "soil_dark")


def steps(x, y, n=2, w=.5):
    for i in range(n):
        box((w, .15*(n-i), .07), (x, y-.075*(n-i), .035+.07*i), b.pale)


def flag(x, y, z, h, color, s=1):
    cyl(.024, h, (x, y, z+h/2), b.dark, 6)
    ball(.045, (x, y, z+h+.02), GOLD)
    with b.moving("flag", (x, y, z+h-.13*s), b.UP):
        c.mesh([(x, y, z+h-.03), (x+.4*s, y, z+h-.13*s), (x, y, z+h-.27*s), (x, y+.02, z+h-.03), (x+.4*s, y+.02, z+h-.13*s), (x, y+.02, z+h-.27*s)],
               [(0, 2, 1), (3, 4, 5), (0, 1, 4, 3), (1, 2, 5, 4), (2, 0, 3, 5)], color)


def stepped_gable(x, y, z, w, h, n, color, cap=b.pale, depth=.14):
    """A brick gable that climbs in steps, its front at y."""
    for i in range(n):
        ww = w*(1-i/n)
        hh = h/n
        box((ww, depth, hh+.01), (x, y, z+hh*(i+.5)), color)
        for s in (-1, 1):
            box((w/n/2+.05, depth+.07, .055), (x+s*(ww/2-w/n/4), y, z+hh*(i+1)+.02), cap)
    box((w/n*.7, depth+.07, .06), (x, y, z+h+.02), cap)


def clock(x, y, z, r):
    cyl(r+.045, .07, (x, y, z), GOLD, 18, (90, 0, 0))
    cyl(r, .05, (x, y-.022, z), WHITE, 18, (90, 0, 0))
    for i in range(4):
        a = i*tau/4
        box((.03, .02, .05), (x+r*.78*math.sin(a), y-.052, z+r*.78*math.cos(a)), b.dark, (0, math.degrees(a), 0))
    beam((x, y-.058, z), (x, y-.058, z+r*.62), .03, b.dark)
    beam((x, y-.058, z), (x+r*.45, y-.058, z+r*.12), .03, b.dark)


# ---- Homes, two by two --------------------------------------------------------------

def home_1():
    """A round straw hut."""
    cyl(.8, .07, (0, .05, .035), "#BFA57A", 14)
    cyl(.63, .56, (0, .05, .32), WATTLE, 14)
    for i, (x, y) in enumerate(around(14, .645)):
        cyl(.035, .6, (x, y+.05, .32), WATTLE_D, 5)
    for z in (.2, .43):
        cyl(.652, .035, (0, .05, z), "#A8783F", 14)
    b.entrance(-.12, -.6, .06, .4, .54, "#8A5A30")
    box((.62, .2, .06), (-.12, -.69, .66), STRAW[1], (24, 0, 0))
    for s in (-1, 1):
        cyl(.026, .62, (-.12+s*.27, -.77, .31), b.dark, 6)
    box((.05, .2, .2), (.625, .02, .4), "#53372A", (0, 0, 0))
    box((.06, .14, .14), (.632, .02, .4), "#FFC35B")
    straw_cone(0, .05, .56, .97, .92)
    # Firewood, a pot on three stones, a scrap of fence.
    for i in range(5):
        cyl(.055, .36, (.74, -.52+.1*(i % 3), .06+.1*(i//3)), LOG, 7, (0, 90, 0))
        cyl(.037, .372, (.74, -.52+.1*(i % 3), .06+.1*(i//3)), LOG_E, 7, (0, 90, 0))
    for x, y in around(3, .1, .4):
        ball(.05, (x+.42, y-.86, .04), b.stone)
    ball(.105, (.42, -.86, .15), IRON, scale=(1, 1, .8))
    for i in range(4):
        cyl(.027, .34, (-.93+.02*i, -.72+.2*i, .17), b.wood, 5)
    beam((-.93, -.75, .22), (-.87, -.1, .24), .04, b.light)
    b.shrub(-.76, .72, .13)


def home_2():
    """A log cabin with a steep roof, a porch and a stone chimney outside."""
    box((1.62, 1.4, .13), (-.02, .1, .065), b.slate)
    before = set(b.parts())
    logs(1.22, 1.12, .13, 5)
    c.gable_roof(1.2, 1.12, .92, (0, 0, .83), LOG, "y")
    for k in range(4):
        w = 1.2*(1-k/4.4)
        box((w, 1.15, .035), (0, 0, .93+.19*k), LOG_D)
    b.tiles(0, 0, .72, .86, 1.5, 1.08, 6, 6, SHINGLE)
    for s in (-1, 1):
        beam((s*.05, -.79, 1.84), (-s*.9, -.79, .7), .08, b.light)
        beam((-s*.05, -.8, 1.74), (s*.17, -.8, 2.04), .07, b.light)
    b.window(0, -.565, 1.18, .27, .27)
    for o in later(before):
        o.location.x -= .18
        o.location.y += .12
    b.entrance(-.44, -.5, .13, .4, .6, "#A4552E")
    b.window(.12, -.51, .53, .27, .29, shutters="roof_red", flowers=True)
    # The porch: a deck, posts and a lower roof across the front.
    box((1.5, .44, .09), (-.12, -.74, .13), b.light)
    for i in range(6):
        box((.02, .44, .012), (-.74+.25*i, -.74, .18), b.dark)
    for x in (-.8, -.12, .55):
        cyl(.038, .62, (x, -.92, .47), LOG, 7)
    box((1.55, .52, .06), (-.12, -.79, .81), SHINGLE[1], (17, 0, 0))
    box((1.57, .07, .08), (-.12, -1.03, .735), SHINGLE[0], (17, 0, 0))
    for x0, x1 in ((-.8, -.62), (-.1, .55)):
        beam((x0, -.92, .4), (x1, -.92, .4), .035, b.light)
    steps(-.44, -.96, 1, .4)
    stone_chimney(.68, .3, 0, 1.95, .42)
    b.barrel(.82, -.3, .12)
    for i in range(6):
        cyl(.055, .4, (.88, .72+.0*(i % 3), .06+.1*i*.55), LOG, 7, (0, 90, 0)) if i < 3 else None
    b.shrub(-.9, .82, .12)


def home_3():
    """A stone house with a cross wing and slate roofs."""
    box((1.86, 1.62, .16), (0, .08, .08), b.slate)
    b.wall("stone", (1.72, 1.02, 1.0), (0, .34, .62), "stone")

    def main():
        c.gable_roof(1.02, 1.72, .7, (0, 0, 1.12), "#A69F92", "y")
        b.tiles(0, 0, 1.06, .64, 1.84, .78, 5, 8, SLATE)
    across(main, (0, .34))
    before = set(b.parts())
    b.wall("stone", (.84, .72, 1.12), (0, 0, .7), "stone")
    c.gable_roof(.84, .72, .62, (0, 0, 1.25), "#A69F92", "y")
    b.tiles(0, .1, 1.17, .54, 1.06, .72, 5, 5, SLATE)
    for s in (-1, 1):
        beam((0, -.47, 1.93), (s*.6, -.47, 1.12), .075, b.pale)
    b.window(0, -.365, .98, .3, .34, shutters="#425779", style="stone")
    cyl(.1, .05, (0, -.37, 1.5), b.pale, 10, (90, 0, 0))
    cyl(.065, .06, (0, -.38, 1.5), "#FFCF55", 10, (90, 0, 0))
    b.arch(0, -.375, .1, .46, .62, b.pale, .1)
    b.entrance(0, -.4, .1, .36, .54, "#35607F")
    for o in later(before):
        o.location.x -= .4
        o.location.y -= .42
    steps(-.4, -.82, 2, .5)
    b.window(.42, -.17, .62, .32, .34, shutters="#425779", flowers=True, style="stone")
    for y in (.12, .62):
        b.window(.86, y, .62, side=True, shutters="#425779", flowers=y > .3, style="stone")
    b.window(.86, .36, 1.3, .22, .24, side=True)
    stone_chimney(.5, .62, 1.3, 2.2, .3)
    # A dry stone garden wall and a bed of flowers.
    for i in range(6):
        box((.2, .13, .16+.03*(i % 2)), (.0+.2*i-.02, -.93, .09), ("#C6C1AE", "#B3B3A8", "#D7CDB5")[i % 3])
    for i in range(5):
        ball(.065, (.14+.17*i, -.66+.06*(i % 2), .08), "leaf")
        ball(.045, (.14+.17*i, -.68+.06*(i % 2), .16), ("flower_purple", "flower_white", "flower_pink")[i % 3])
    b.shrub(-.88, .86, .13)


def home_4():
    """A tall brick town house with stepped gables."""
    box((1.62, 1.62, .15), (0, .06, .075), b.slate)
    b.wall("brick", (1.32, 1.4, 1.74), (0, .1, 1.0), "brick")
    for z in (.78, 1.36):
        box((1.4, 1.48, .06), (0, .1, z), b.pale)
    b.tiles(0, .1, 1.83, .7, 1.24, .88, 6, 6, CLAY)
    stepped_gable(0, -.6, 1.84, 1.4, 1.02, 5, "#B34B36")
    stepped_gable(0, .82, 1.84, 1.4, 1.02, 5, "#A84431")
    for x in (-.34, .34):
        b.window(x, -.605, 1.62, .27, .33, style="brick")
    b.window(.0, -.68, 2.18, .25, .3, style="brick")
    # A white bay, a shop-like door hood and a balcony.
    before = set(b.parts())
    box((.52, .3, .84), (.33, -.7, 1.04), WHITE)
    box((.6, .37, .06), (.33, -.71, 1.48), COPPER[1])
    box((.6, .37, .06), (.33, -.71, .62), b.pale)
    b.window(.33, -.85, 1.05, .32, .46, style="brick", flowers=True)
    b.entrance(-.34, -.61, .13, .42, .62, "#1F6F69")
    for i in range(5):
        box((.115, .32, .05), (-.57+.115*i, -.76, .92), ("#D8543B", "#FFF1CB")[i % 2], (21, 0, 0))
    b.window(-.34, -.605, 1.09, .26, .3, style="brick")
    steps(-.34, -.7, 2, .5)
    for y in (-.22, .4):
        for z in (.5, 1.08, 1.62):
            b.window(.665, y, z, .26, .31, side=True, flowers=z == 1.08, style="brick")
    b.chimney(.28, .5, 2.0, 2.92)
    b.chimney(-.32, .3, 2.0, 2.86)
    for y in (-.86, -.52):
        pass
    for i in range(7):
        cyl(.018, .3, (.72+.04*(i % 2)*0, -.86+.13*i, .24), IRON, 5)
    beam((.72, -.88, .37), (.72, -.05, .37), .026, IRON)
    b.shrub(.86, .8, .15)
    b.shrub(-.84, -.7, .14)


def home_5():
    """A white manor with a round tower, copper roofs and gold."""
    box((1.9, 1.7, .16), (0, .06, .08), b.pale)
    box((1.24, 1.16, 1.5), (-.22, .24, .9), WHITE)
    for z in (.16, .86, 1.62):
        box((1.32, 1.24, .065), (-.22, .24, z), "#E9D6AE")
    for x in (-.8, .36):
        for i in range(6):
            box((.13, .1, .12), (x, -.32, .28+.24*i), "#E9D6AE")

    # A mansard: steep copper sides, a flat top with a gold rail.
    def ring(w, d, z):
        return [(-.22-w/2, .24-d/2, z), (-.22+w/2, .24-d/2, z), (-.22+w/2, .24+d/2, z), (-.22-w/2, .24+d/2, z)]
    lo, hi = ring(1.42, 1.34, 1.66), ring(.86, .78, 2.28)
    c.mesh(lo+hi, [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], COPPER[2])
    for k in range(4):
        f = (k+.5)/4
        w, d = 1.42-.56*f, 1.34-.56*f
        box((w+.02, .055, .035), (-.22, .24-d/2-.012, 1.66+.62*f), COPPER[k % 2+1])
        box((.055, d+.02, .035), (-.22+w/2+.012, .24, 1.66+.62*f), COPPER[(k+1) % 2+1])
    box((.92, .84, .06), (-.22, .24, 2.3), GOLD)
    box((.8, .72, .05), (-.22, .24, 2.34), COPPER[0])
    # Dormers with little gold caps.
    for x in (-.5, .06):
        box((.3, .3, .34), (x, -.24, 1.88), WHITE)
        b.window(x, -.39, 1.87, .18, .22)
        cone(.25, .03, .18, (x, -.25, 2.13), COPPER[1], 4, (0, 0, 45))
    # The round tower at the corner.
    cyl(.4, 2.2, (.56, -.42, 1.2), WHITE, 16)
    for z in (.2, .9, 1.62, 2.26):
        cyl(.435, .07, (.56, -.42, z), "#E9D6AE", 16)
    for k in range(4):
        lo, hi = 1-k/4, 1-(k+1)/4
        cone(.55*lo+.01, .55*max(hi, .04), .27, (.56, -.42, 2.42+.25*k), COPPER[(k % 2)+1], 16)
    cyl(.03, .3, (.56, -.42, 3.5), GOLD, 6)
    ball(.075, (.56, -.42, 3.5), GOLD)
    for z in (.62, 1.28, 1.96):
        b.window(.5, -.815, z, .2, .32, style="brick")
        b.window(.955, -.42, z, .2, .32, side=True, style="brick")
    # The front: a double door, a balcony of flowers.
    b.arch(-.3, -.355, .16, .56, .68, "#E9D6AE", .08)
    b.entrance(-.3, -.38, .16, .44, .6, "#7A2F4B")
    steps(-.3, -.36, 3, .7)
    box((.86, .3, .06), (-.3, -.5, .9), "#E9D6AE")
    for i in range(7):
        cyl(.022, .2, (-.68+.127*i, -.62, 1.02), GOLD, 5)
    box((.86, .04, .035), (-.3, -.62, 1.13), GOLD)
    for i in range(5):
        ball(.07, (-.62+.16*i, -.66, .97), "leaf")
        ball(.052, (-.62+.16*i, -.69, 1.03), ("flower_pink", "flower_red", "flower_yellow")[i % 3])
    for x in (-.56, -.04):
        b.window(x, -.345, 1.27, .24, .36, style="brick")
    for y in (.24, .62):
        for z in (.56, 1.24):
            b.window(.405, y, z, .24, .34, side=True, flowers=z < 1, style="brick")
    for x, y in ((-.92, -.62), (.9, .72)):
        cyl(.1, .14, (x, y, .07), "#C9683F", 8)
        cone(.13, .02, .42, (x, y, .34), "pine", 8)
    b.chimney(-.55, .52, 2.2, 2.62)


# ---- Town halls, three by three --------------------------------------------------------

def hall_1():
    """The meeting house: a long low straw roof, a bell on a post, a fire to gather round."""
    cyl(1.42, .05, (0, 0, .025), "#C7AE82", 20)
    box((2.3, 1.2, .5), (0, .42, .28), WATTLE)
    for i in range(10):
        cyl(.05, .56, (-1.13+.251*i, -.19, .3), WATTLE_D, 6)
    for i in range(5):
        cyl(.05, .56, (1.16, -.1+.25*i, .3), WATTLE_D, 6)
    for z in (.16, .42):
        box((2.36, 1.26, .04), (0, .42, z), "#A8783F")
    before = set(b.parts())
    straw_roof(2.95, 1.72, .52, 1.08)
    for o in later(before):
        o.location.y += .42
    # The doorway stands out under a straw hood between carved posts.
    box((.8, .5, .62), (-.1, -.33, .33), WATTLE)
    b.entrance(-.1, -.6, .05, .52, .58, "#8A5A30")
    for s in (-1, 1):
        box((.95, .75, .13), (-.1+s*.27, -.42, .87), STRAW[1+(s > 0)], (0, s*38, 0))
        cyl(.06, 1.05, (-.1+s*.46, -.74, .52), b.wood, 7)
        ball(.1, (-.1+s*.46, -.74, 1.08), "roof_red")
        for z in (.45, .75):
            cyl(.07, .05, (-.1+s*.46, -.74, z), (GOLD, "#1E8880")[z > .5], 7)
    # Crossed poles at both ends of the ridge.
    for s in (-1, 1):
        beam((s*.98, .2, 1.4), (s*1.0, .56, 1.98), .06, b.light)
        beam((s*.98, .64, 1.4), (s*1.0, .28, 1.98), .06, b.light)
    # Bell post.
    cyl(.055, 1.15, (1.13, -.86, .58), b.wood, 7)
    beam((1.13, -.86, 1.1), (.78, -.86, 1.1), .06, b.wood)
    beam((1.13, -.86, .85), (.93, -.86, 1.07), .045, b.wood)
    cone(.12, .05, .17, (.82, -.86, .95), GOLD, 9)
    # Fire ring with log seats.
    for x, y in around(7, .2):
        ball(.075, (x-1.0, y-1.0, .06), b.stone)
    for i in range(3):
        beam((-1.1+.1*i, -1.08, .06), (-1.0, -1.0, .26), .05, b.dark)
    cone(.1, .01, .26, (-1.0, -1.0, .2), "#F59A2C", 6)
    cone(.055, .01, .18, (-1.0, -1.02, .18), "#FFD65A", 6)
    for a in (.2, 2.0):
        cyl(.075, .42, (-1.0+.44*math.cos(a+3.4), -1.0+.44*math.sin(a+3.4)*.9, .08), LOG, 7, (90, 0, 60*a))
    flag(-1.28, .1, 0, 2.1, "roof_red")


def hall_2():
    """The timber hall: a great steep gable on a deck, with a belfry."""
    box((2.72, 2.5, .22), (0, .1, .11), b.slate)
    box((2.62, 2.42, .08), (0, .06, .25), b.light)
    for i in range(11):
        box((.02, 2.42, .012), (-1.18+.236*i, .06, .295), b.dark)
    before = set(b.parts())
    logs(1.9, 1.7, .28, 6, .085)
    c.gable_roof(1.86, 1.66, 1.5, (0, 0, 1.2), "#E0A763", "y")
    b.tiles(0, 0, 1.0, 1.28, 2.16, 1.82, 9, 9, SHINGLE)
    for s in (-1, 1):
        beam((-s*.06, -1.12, 2.92), (s*1.36, -1.12, .93), .12, b.light)
        beam((s*.08, -1.13, 2.74), (-s*.24, -1.13, 3.12), .09, b.light)
    for z, w in ((1.36, 1.5), (1.84, .95)):
        box((w, .06, .08), (0, -.87, z), b.dark)
    for x in (-.45, 0, .45):
        box((.075, .06, 1.1-abs(x)*1.4), (x, -.87, 1.75-abs(x)*.7), b.dark)
    b.window(-.23, -.86, 1.6, .24, .3)
    b.window(.23, -.86, 1.6, .24, .3)
    for o in later(before):
        o.location.x -= .12
        o.location.y += .3
    b.entrance(-.12, -.62, .28, .66, .84, "#A4552E")
    for x in (-.78, .54):
        b.window(x, -.63, .8, .3, .36, shutters="roof_red", flowers=True)
    for y in (0, .7):
        b.window(.93, y, .8, .3, .34, side=True, shutters="roof_red", flowers=True)
    # Porch posts and rail.
    for x in (-1.2, -.62, .38, 1.02):
        cyl(.055, .92, (x, -1.02, .74), LOG, 7)
        ball(.075, (x, -1.02, 1.22), b.light)
    for x0, x1 in ((-1.2, -.62), (.38, 1.02)):
        for z in (.48, .66):
            beam((x0, -1.02, z), (x1, -1.02, z), .045, b.light)
    steps(-.12, -1.14, 2, .9)
    # The belfry rides the ridge.
    box((.56, .56, .5), (-.12, .42, 2.86), LOG_D)
    for sx in (-1, 1):
        for sy in (-1, 1):
            cyl(.045, .5, (-.12+sx*.22, .42+sy*.22, 3.34), b.light, 6)
    cone(.16, .07, .24, (-.12, .42, 3.32), GOLD, 9)
    for k in range(3):
        cone(.5*(1-k*.3), .5*(1-k*.3-.36), .24, (-.12, .42, 3.68+.19*k), SHINGLE[k % 2+1], 4, (0, 0, 45))
    flag(-.12, .42, 4.1, .42, "roof_red", .8)
    stone_chimney(1.08, .62, .2, 2.3, .4)
    b.barrel(1.16, -.55, .13, .28)


def hall_3():
    """The stone hall: slate roofs and a square clock tower at the corner."""
    box((2.86, 2.7, .2), (0, .04, .1), b.slate)
    b.wall("stone", (2.4, 1.5, 1.24), (.1, .46, .82), "stone")

    def main():
        c.gable_roof(1.5, 2.4, .95, (0, 0, 1.44), "#A69F92", "y")
        b.tiles(0, 0, 1.36, .9, 2.66, 1.06, 6, 10, SLATE)
    across(main, (.1, .46))
    # A porch of three arches.
    box((1.5, .62, .1), (.52, -.55, 1.12), b.pale)
    box((1.62, .74, .07), (.52, -.55, 1.2), SLATE[2])
    for i in range(4):
        cyl(.075, .9, (-.16+.45*i, -.8, .65), b.pale, 10)
        box((.2, .2, .08), (-.16+.45*i, -.8, .24), b.pale)
        box((.2, .2, .07), (-.16+.45*i, -.8, 1.06), b.pale)
    for i in range(3):
        ball(.075, (.07+.45*i, -.86, 1.29), "leaf")
        ball(.05, (.07+.45*i, -.9, 1.35), ("flower_red", "flower_yellow", "flower_pink")[i])
    b.entrance(.52, -.31, .2, .56, .82, "#35607F")
    for x in (.07, .97):
        b.window(x, -.3, .72, .26, .42, style="stone")
    for x in (.3, .75, 1.1):
        pass
    for y in (.1, .8):
        b.window(1.3, y, .86, .3, .5, side=True, shutters="#425779", flowers=True, style="stone")
    for y in (.46,):
        cyl(.17, .06, (1.31, y, 1.72), b.pale, 12, (0, 90, 0))
        cyl(.12, .07, (1.315, y, 1.72), "#FFCF55", 12, (0, 90, 0))
    # The tower.
    b.wall("stone", (.96, .96, 2.7), (-.86, -.62, 1.5), "stone")
    for z in (.3, 1.5, 2.86):
        box((1.06, 1.06, .09), (-.86, -.62, z), b.pale)
    for sx in (-1, 1):
        for i in range(8):
            box((.13, .13, .15), (-.86+sx*.45, -1.07, .42+.32*i), b.pale)
    clock(-.86, -1.11, 2.32, .27)
    cyl(.3, .06, (-.365, -.62, 2.32), GOLD, 16, (0, 90, 0))
    cyl(.255, .08, (-.36, -.62, 2.32), WHITE, 16, (0, 90, 0))
    b.window(-.86, -1.105, 1.18, .24, .42, style="stone")
    b.window(-.86, -1.105, .62, .24, .3, style="stone")
    for sx in (-1, 0, 1):
        for sy in (-1, 0, 1):
            if sx or sy:
                box((.2, .2, .2), (-.86+sx*.43, -.62+sy*.43, 3.0), b.stone)
    for k in range(4):
        cone(.62*(1-k*.24), .62*(1-k*.24-.27), .3, (-.86, -.62, 3.14+.25*k), SLATE[k % 2+1], 4, (0, 0, 45))
    flag(-.86, -.62, 4.02, .46, "roof_blue", .9)
    steps(.52, -.92, 2, 1.1)
    stone_chimney(.9, .9, 1.9, 2.75, .32)
    b.shrub(1.28, -.95, .17)


def hall_4():
    """The guildhall: brick, three stepped gables, two turrets and a spire."""
    box((2.9, 2.6, .18), (0, .06, .09), b.slate)
    b.wall("brick", (2.5, 1.7, 1.9), (0, .3, 1.13), "brick")
    for z in (.24, 1.14, 2.08):
        box((2.6, 1.8, .075), (0, .3, z), b.pale)

    def main():
        b.tiles(0, 0, 2.08, .92, 2.5, 1.05, 7, 9, CLAY)
        c.gable_roof(1.7, 2.46, .92, (0, 0, 2.1), "#B34B36", "y")
    across(main, (0, .3))
    # The middle bay stands forward and climbs higher.
    b.wall("brick", (1.06, .46, 2.3), (0, -.66, 1.33), "brick")
    for z in (.24, 1.14, 2.08):
        box((1.16, .54, .075), (0, -.66, z), b.pale)
    stepped_gable(0, -.68, 2.48, 1.16, .96, 5, "#B34B36", depth=.34)
    clock(0, -.9, 2.62, .24)
    b.arch(0, -.915, .16, .66, .84, b.pale, .09)
    b.entrance(0, -.94, .16, .52, .74, "#1F6F69")
    steps(0, -.92, 3, .96)
    box((.9, .28, .07), (0, -1.0, 1.24), b.pale)
    for i in range(6):
        cyl(.024, .22, (-.4+.16*i, -1.12, 1.38), GOLD, 5)
    box((.9, .045, .04), (0, -1.12, 1.5), GOLD)
    for x in (-.24, .24):
        b.window(x, -.9, 1.68, .24, .42, style="brick")
    for x in (-.82, .82):
        for z in (.7, 1.62):
            b.window(x, -.56, z, .3, .42, flowers=z < 1, style="brick")
        # Small side gables.
        stepped_gable(x, -.5, 2.1, .74, .6, 4, "#B34B36", depth=.18)
        cyl(.1, .06, (x, -.6, 2.36), "#FFCF55", 12, (90, 0, 0))
    for y in (-.12, .34, .8):
        for z in (.7, 1.62):
            b.window(1.255, y, z, .26, .42, side=True, flowers=z < 1, style="brick")
    # Turrets at the front corners.
    for s in (-1, 1):
        x, y = s*1.22, -.56
        cyl(.24, 2.5, (x, y, 1.42), "#C4543C", 12)
        for z in (.3, 1.14, 2.08, 2.66):
            cyl(.27, .07, (x, y, z), b.pale, 12)
        for k in range(3):
            cone(.34*(1-k*.33), .34*max(1-k*.33-.36, .03), .3, (x, y, 2.84+.27*k), COPPER[k % 2+1], 12)
        ball(.055, (x, y, 3.6), GOLD)
    # The spire on the ridge.
    box((.6, .6, .8), (0, .3, 3.2), WHITE)
    box((.7, .7, .08), (0, .3, 3.62), GOLD)
    b.window(0, -.005, 3.25, .22, .36, style="brick")
    b.window(.305, .3, 3.25, .22, .36, side=True, style="brick")
    for k in range(4):
        cone(.5*(1-k*.25), .5*max(1-k*.25-.27, .03), .34, (0, .3, 3.8+.31*k), COPPER[k % 2+1], 4, (0, 0, 45))
    flag(0, .3, 4.95, .4, "roof_red", .8)
    for x, y in ((-1.3, -1.05), (1.3, -1.05)):
        cyl(.11, .15, (x, y, .08), "#C9683F", 8)
        cone(.15, .02, .46, (x, y, .36), "pine", 8)


# ---- The modern and the future age -------------------------------------------------------

GLASS, GLASS_L, GLASS_D = "#7CC7E6", "#C2ECF8", "#3E86AE"
SHELL, SHELL_D = "#F7FAFB", "#D5E0E6"
GLOW, SUN_GLOW = "#6FF0F2", "#FFD98A"
CEDAR = ("#C98A52", "#B87840")


def soft_box(size, loc, color, width=.05, rot=(0, 0, 0)):
    o = box(size, loc, color, rot)
    bpy = b.bpy
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return c.bevel(o, width, 2)


def pane(x, y, z, w, h, side=False, lines=2, frame=IRON):
    """A big sheet of glass with slim frames, on the front or on the right-hand side."""
    size = lambda a, d, v: (d, a, v) if side else (a, d, v)
    at = lambda u, d, v: (x+d, y+u, z+v) if side else (x+u, y-d, z+v)
    box(size(w+.05, .05, h+.05), at(0, .01, 0), frame)
    box(size(w, .05, h), at(0, .025, 0), GLASS)
    # Light lies across it from corner to corner.
    for k, a in enumerate((-.2, .16)):
        u0 = a*w
        q = [(u0-.09*w, -h/2), (u0+.03*w, -h/2), (u0+.26*w, h/2), (u0+.14*w, h/2)]
        c.mesh([at(u, .053, v) for u, v in q], [(0, 1, 2, 3)], GLASS_L)
    for i in range(1, lines):
        box(size(.025, .06, h), at(-w/2+w*i/lines, .03, 0), frame)


def solar(x, y, z, w=.5, d=.34, tilt=24):
    box((w, d, .035), (x, y, z+.1), "#20426B", (tilt, 0, 0))
    for i in range(1, 4):
        box((.014, d, .042), (x-w/2+w*i/4, y, z+.1), "#7FA8D6", (tilt, 0, 0))
    box((w, .014, .042), (x, y, z+.1), "#7FA8D6", (tilt, 0, 0))
    cyl(.02, .14, (x, y+.08, z+.06), IRON, 6)


def small_tree(x, y, z, s=1):
    cyl(.035*s, .3*s, (x, y, z+.15*s), b.wood, 6)
    for dx, dy, dz, r, col in ((0, 0, .42, .2, "leaf"), (-.11, -.05, .33, .14, "leaf_dark"), (.11, -.06, .35, .14, "leaf_light")):
        ball(r*s, (x+dx*s, y+dy*s, z+dz*s), col)


def hedge_box(x, y, z, w, d, h=.1, flowers=True):
    box((w, d, h), (x, y, z+h/2), WHITE)
    n = max(2, round(max(w, d)/.17))
    for i in range(n):
        u = (i+.5)/n-.5
        px, py = (x+u*w, y) if w >= d else (x, y+u*d)
        ball(.085, (px, py, z+h+.03), ("leaf", "leaf_light", "hedge")[i % 3])
        if flowers and i % 2:
            ball(.045, (px, py-.04, z+h+.1), ("flower_pink", "flower_yellow")[i//2 % 2])


def halo(x, y, z, r, t, color, squash=.55, n=24):
    """A flat ring that floats level."""
    v, f = [], []
    for i in range(n):
        a = i*tau/n
        for rr, zz in ((r-t, 0), (r, t*squash), (r+t, 0), (r, -t*squash)):
            v.append((x+rr*math.cos(a), y+rr*math.sin(a), z+zz))
    for i in range(n):
        j = (i+1) % n
        for k in range(4):
            m = (k+1) % 4
            f.append((4*i+k, 4*i+m, 4*j+m, 4*j+k))
    return c.mesh(v, f, color)


def spun(profile, x, y, color, n=20, smooth=True):
    """A shape turned on a wheel: (radius, height) from the bottom up."""
    v = [(x+r*math.cos(i*tau/n), y+r*math.sin(i*tau/n), z) for r, z in profile for i in range(n)]
    f = [(k*n+i, k*n+(i+1) % n, (k+1)*n+(i+1) % n, (k+1)*n+i) for k in range(len(profile)-1) for i in range(n)]
    f += [tuple(reversed(range(n))), tuple(range((len(profile)-1)*n, len(profile)*n))]
    o = c.mesh(v, f, color)
    return c.shade_smooth(o) if smooth else o


def home_6():
    """A modern house: white and cedar boxes, walls of glass, a garden and sun panels on the roof."""
    soft_box((1.92, 1.92, .1), (0, 0, .05), "#D8D3C6", .03)
    box((.5, .5, .02), (-.62, -.66, .105), "#8CC752")
    soft_box((1.3, 1.24, .84), (.22, .26, .52), WHITE, .03)
    pane(.12, -.365, .5, .86, .62, lines=3)
    pane(.875, .3, .5, .8, .6, side=True, lines=3)
    # The upper floor slides out over the terrace.
    soft_box((1.42, 1.1, .74), (-.12, .1, 1.32), CEDAR[0], .025)
    for i in range(9):
        box((.022, .012, .7), (-.76+.16*i, -.455, 1.32), CEDAR[1])
    for i in range(6):
        box((.012, .022, .7), (.595, -.36+.18*i, 1.32), CEDAR[1])
    pane(-.4, -.452, 1.33, .62, .5, lines=2)
    pane(.592, .12, 1.33, .62, .5, side=True, lines=2)
    soft_box((1.52, 1.2, .08), (-.12, .1, 1.72), WHITE, .02)
    for x in (-.72,):
        cyl(.03, .88, (x, -.36, .54), IRON, 7)
    box((.3, .05, .56), (-.3, -.375, .42), "#E8724C")
    box((.03, .05, .18), (-.2, -.41, .42), b.pale)
    # Roof garden, panels, a little wind wheel.
    hedge_box(-.5, -.36, 1.76, .6, .16)
    solar(.24, .32, 1.76, .6, .42)
    solar(-.46, .34, 1.76, .6, .42)
    # The lower roof is a terrace.
    hedge_box(.78, .3, .94, .14, 1.0)
    small_tree(-.74, -.72, .1, 1.05)
    hedge_box(.5, -.8, .1, .7, .15)
    for i in range(3):
        box((.26, .16, .025), (-.28, -.56-.17*i, .11), WHITE)


def home_7():
    """A home of the future: a white shell with a band of glass, rings of light, a garden under a dome."""
    spun(((.96, 0), (.98, .05), (.9, .11), (.62, .15)), 0, 0, SHELL_D, 24)
    halo(0, 0, .135, .78, .035, GLOW)
    spun(((.3, .14), (.22, .3), (.24, .46), (.42, .6)), -.08, .06, SHELL, 16)
    # The shell: lower bowl, glass band, upper cap.
    spun(((.36, .56), (.66, .68), (.82, .9), (.84, 1.0)), -.08, .06, SHELL, 24)
    spun(((.81, 1.0), (.82, 1.14), (.79, 1.28)), -.08, .06, GLASS, 24)
    for i in range(12):
        a = i*tau/12+.13
        beam((-.08+.825*math.cos(a), .06+.825*math.sin(a), 1.0), (-.08+.80*math.cos(a), .06+.80*math.sin(a), 1.28), .035, SHELL)
    spun(((.84, 1.28), (.8, 1.38), (.62, 1.52), (.46, 1.58)), -.08, .06, SHELL, 24)
    halo(-.08, .06, 1.0, .9, .045, SUN_GLOW)
    # The garden under glass.
    cyl(.44, .05, (-.08, .06, 1.6), "leaf", 18)
    small_tree(-.1, .1, 1.6, .95)
    for x, y in around(6, .3, .3):
        ball(.075, (-.08+x, .06+y, 1.66), ("flower_pink", "leaf_light", "flower_yellow")[int(x*10) % 3])
    for i in range(4):
        a = i*math.pi/4+.2
        pts = [(-.08+.47*math.cos(a)*math.cos(q), .06+.47*math.sin(a)*math.cos(q), 1.6+.56*math.sin(q)) for q in [j*math.pi/8 for j in range(9)]]
        for p, q in zip(pts, pts[1:]):
            beam(p, q, .022, GLASS_L)
    ball(.05, (-.08, .06, 2.18), GLOW)
    # A small pod on its own stem, joined by a bridge.
    spun(((.12, .12), (.07, .4), (.16, .56)), .68, -.6, SHELL, 12)
    spun(((.12, .54), (.27, .64), (.31, .76), (.24, .9), (.08, .96)), .68, -.6, SHELL, 16)
    halo(.68, -.6, .77, .32, .03, GLOW)
    beam((.3, -.32, .84), (.56, -.52, .78), .12, SHELL_D)
    # The way in: a lit arch and floating steps.
    b.arch(-.36, -.62, .16, .42, .5, SHELL_D, .3)
    b.arch(-.36, -.79, .16, .3, .4, GLOW, .03)
    with b.moving("door", (-.51, -.81, .16), b.UP):
        b.arch(-.36, -.81, .16, .24, .34, "#2A7C93", .03)
    for i in range(3):
        soft_box((.34, .1, .03), (-.36, -.84-.0*i, .12-.035*i), SHELL, .01)
    hedge_box(-.78, .62, .1, .3, .16)
    small_tree(.72, .66, .08, .8)


def hall_6():
    """The civic centre: a curved glass tower with green terraces over an open plaza."""
    soft_box((2.92, 2.92, .1), (0, 0, .05), "#D9D5CA", .03)
    for x, y, w, d in ((-1.0, -1.02, .66, .5), (1.02, -1.06, .56, .4)):
        soft_box((w, d, .06), (x, y, .12), "#8CC752", .02)
    small_tree(-1.12, -1.0, .13, 1.15)
    small_tree(1.06, -1.04, .13, 1.0)
    cyl(.27, .05, (-.3, -1.08, .12), WHITE, 16)
    cyl(.22, .02, (-.3, -1.08, .15), "water", 16)
    cone(.05, .015, .24, (-.3, -1.08, .27), "water_light", 8)
    # The podium: a wide roof on slim columns, glass behind.
    soft_box((2.4, 1.72, .78), (0, .34, .49), SHELL, .04)
    pane(-.05, -.525, .48, 1.9, .6, lines=6)
    pane(1.205, .34, .48, 1.4, .58, side=True, lines=4)
    soft_box((2.76, 2.1, .1), (0, .22, .94), WHITE, .03)
    for x in (-1.2, -.6, .5, 1.2):
        cyl(.04, .8, (x, -.72, .5), IRON, 8)
    for x in (-.86, 0, .86):
        hedge_box(x, -.68, .99, .66, .18)
    hedge_box(1.24, .4, .99, .18, 1.1)
    # The tower: glass drums, each a little smaller and turned, a garden on every step.
    z = .99
    for k, (r, h, dx) in enumerate(((.82, .7, -.1), (.68, .7, -.02), (.54, .74, .06))):
        spun(((r, z), (r*1.01, z+h*.5), (r*.98, z+h)), dx, .4, (GLASS, GLASS_D, GLASS)[k], 20, False)
        for i in range(20):
            if i % 2 == 0:
                a = (i)*tau/20
                beam((dx+r*1.015*math.cos(a), .4+r*1.015*math.sin(a), z), (dx+r*.995*math.cos(a), .4+r*.995*math.sin(a), z+h), .035, WHITE)
        for q in (.36, .7):
            cyl(r*1.025, .035, (dx, .4, z+h*q), WHITE, 20)
        cyl(r*1.12, .08, (dx, .4, z+h+.02), WHITE, 20)
        for i in range(9):
            a = i*tau/9+.4*k
            ball(.09, (dx+r*.96*math.cos(a), .4+r*.96*math.sin(a), z+h+.09), ("leaf", "leaf_light", "hedge")[i % 3])
        z += h+.06
    clock(-.1, -.44, 1.36, .22)
    # Sun sail and wind wheel on top.
    cyl(.03, .72, (.06, .4, z+.36), SHELL_D, 8)
    with b.moving("rotor", (.06, .34, z+.72), b.FRONT):
        for i in range(3):
            a = i*tau/3+.3
            beam((.06, .33, z+.72), (.06+.4*math.sin(a), .33, z+.72+.4*math.cos(a)), .055, WHITE)
        ball(.06, (.06, .32, z+.72), GOLD)
    b.arch(-.05, -.56, .1, .5, .56, WHITE, .07)
    b.arch(-.05, -.6, .1, .38, .47, "#E8724C", .03)


def hall_7():
    """The sky hall: a white spire held in rings of light, with gardens and a turning globe."""
    spun(((1.46, 0), (1.47, .06), (1.36, .13)), 0, 0, SHELL_D, 30)
    cyl(1.2, .02, (0, 0, .135), "water", 28)
    halo(0, 0, .15, 1.24, .05, GLOW, n=30)
    for i in range(4):
        a = i*tau/4+tau/8
        soft_box((.5, .34, .05), (.98*math.cos(a), .98*math.sin(a), .16), "#8CC752", .02, (0, 0, math.degrees(a)+90))
        small_tree(.98*math.cos(a), .98*math.sin(a), .17, .85 if i % 2 else 1.05)
    # The way in from the front.
    soft_box((.52, 1.0, .06), (0, -.96, .17), SHELL, .02)
    # Three fins carry the spire.
    for i in range(3):
        a = i*tau/3-math.pi/2+tau/6
        pts = [(1.0, .16), (.62, .5), (.42, 1.0), (.3, 1.7)]
        for (r0, z0), (r1, z1) in zip(pts, pts[1:]):
            beam((r0*math.cos(a), r0*math.sin(a), z0), (r1*math.cos(a), r1*math.sin(a), z1), .15, SHELL)
    spun(((.62, .14), (.6, .5), (.46, .95), (.4, 1.5), (.44, 1.9)), 0, 0, SHELL, 20)
    b.arch(0, -.62, .18, .46, .6, SHELL_D, .16)
    b.arch(0, -.71, .18, .34, .5, GLOW, .03)
    for i, a in enumerate((-2.2, -.95, -.2, .5)):
        for z in (.72, 1.12, 1.5):
            r = .56-.13*(z-.6)
            beam((r*math.cos(a), r*math.sin(a), z-.12), (r*.97*math.cos(a), r*.97*math.sin(a), z+.12), .07, GLASS)
    # The council floor: a wide saucer of glass with a garden round it.
    spun(((.42, 1.84), (.86, 2.02), (1.04, 2.14)), 0, 0, SHELL, 26)
    spun(((.96, 2.14), (.97, 2.28), (.93, 2.42)), 0, 0, GLASS, 26)
    for i in range(13):
        a = i*tau/13
        beam((.98*math.cos(a), .98*math.sin(a), 2.14), (.945*math.cos(a), .945*math.sin(a), 2.42), .035, SHELL)
    spun(((1.05, 2.42), (.98, 2.5), (.6, 2.62), (.34, 2.68)), 0, 0, SHELL, 26)
    halo(0, 0, 2.13, 1.12, .05, SUN_GLOW, n=30)
    for i in range(10):
        a = i*tau/10+.2
        ball(.085, (.74*math.cos(a), .74*math.sin(a), 2.62), ("leaf", "leaf_light", "flower_pink")[i % 3])
    # The needle, floating rings and the globe.
    spun(((.32, 2.66), (.2, 3.0), (.1, 3.5), (.05, 3.8)), 0, 0, SHELL, 14)
    halo(0, 0, 3.0, .52, .045, GLOW)
    halo(0, 0, 3.3, .38, .04, SUN_GLOW)
    ball(.2, (0, 0, 3.98), GLASS_L, 2)
    with b.moving("rings", (0, 0, 3.98), b.UP):
        r = .3
        for i in range(16):
            a, q = i*tau/16, (i+1)*tau/16
            beam((r*math.cos(a), r*math.sin(a)*.5, 3.98+r*math.sin(a)*.8), (r*math.cos(q), r*math.sin(q)*.5, 3.98+r*math.sin(q)*.8), .032, GLOW)


LEVELS = {"home_1": (home_1, 2, 2600), "home_2": (home_2, 2, 3200), "home_3": (home_3, 2, 3400), "home_4": (home_4, 2, 3600), "home_5": (home_5, 2, 3800),
          "home_6": (home_6, 2, 4200), "home_7": (home_7, 2, 4600),
          "hall_1": (hall_1, 3, 3200), "hall_2": (hall_2, 3, 4200), "hall_3": (hall_3, 3, 4600), "hall_4": (hall_4, 3, 5200),
          "hall_6": (hall_6, 3, 6500), "hall_7": (hall_7, 3, 6500)}

if __name__ == "__main__":
    for name in c.requested(LEVELS):
        build, size, budget = LEVELS[name]

        def fitted():
            build()
            # A hair smaller and higher: eaves and doorsteps stay inside the plot.
            m = b.Matrix.Translation((0, 0, .012)) @ b.Matrix.Scale(.955, 4)
            b.bpy.context.view_layer.update()
            for o in b.parts():
                o.matrix_world = m @ o.matrix_world
        b.generate(name, fitted, size, budget)
