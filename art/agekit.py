"""The kit of the seven ages: the pieces, materials and rules every building is made of.

A player must see a building's age at a glance from the village camera, so each age has its own materials,
its own roof line and its own details, and every kind of building uses them:

1 Hamlet         straw, wattle, poles       round and low, straw cones and long straw roofs    fire, clay pots, baskets
2 Village        logs, shingles             steep gables, porches, field stone chimneys        carts, barrels, rope
3 Town           field stone, slate         cross wings, square towers, arches                 water wheels, sails, bells
4 Steam Town     brick, iron                stepped gables, tall chimneys, pipes and boilers   rails, gas lamps, steam
5 Electric City  whitewash, copper          mansards, round towers and domes, gold             light bulbs, wires, enamel signs
6 Green City     glass, cedar, white decks  stacked flat boxes, terraces                       sun panels, planters, wind wheels
7 Sky City       white shells, glass, light bowls, domes and rings on slim stems               drones, floating things, glow

What a building is FOR must be as clear as its age: keep one big, plain sign of its use in every age (the hen, the
saw, the loaf, the book) and give it its own massing, so that no two kinds of the same age share an outline.
Conventions of common.py hold: one unit is a tile, the front faces -Y, the camera sees the front and the +X side.
Look at art/previews and at the thumbnail at 60 px: when it does not read there, make the shape simpler and bigger.
"""
import math
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
_argv, sys.argv = sys.argv, [*sys.argv[:1], "--", "-"]  # borrow the pieces, build none of the older models
import build_buildings as b
sys.argv = _argv
import common as c
from mathutils import Euler

box, cyl, cone, ball, beam = c.box, c.cylinder, c.cone, c.sphere, b.beam
tau = math.tau
STRAW = ("#C99A45", "#E8C267", "#D9AE54", "#F4D98B")
HAY = ("#C89A46", "#E9C268", "#DAAE55", "#F5D98C")  # straw as goods: hay and nests, never painted (see PAINT)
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


def clock(x, y, z, r, face=WHITE):
    cyl(r+.045, .07, (x, y, z), GOLD, 18, (90, 0, 0))
    cyl(r, .05, (x, y-.022, z), face, 18, (90, 0, 0))
    for i in range(4):
        a = i*tau/4
        box((.03, .02, .05), (x+r*.78*math.sin(a), y-.052, z+r*.78*math.cos(a)), b.dark, (0, math.degrees(a), 0))
    beam((x, y-.058, z), (x, y-.058, z+r*.62), .03, b.dark)
    beam((x, y-.058, z), (x+r*.45, y-.058, z+r*.12), .03, b.dark)



# ---- The modern and the future age -------------------------------------------------------

GLASS, GLASS_L, GLASS_D = "#7CC7E6", "#C2ECF8", "#3E86AE"
SHELL, SHELL_D = "#F7FAFB", "#D5E0E6"
GLOW, SUN_GLOW = "#6FF0F2", "#FFD98A"
# What the last two ages do after dark: their glass lights up like windows, and only what is off the ground shines.
LIT_GLASS = "#7CC8E7"
AQUA, SAND = "#BDE8EA", "#F3E0B4"  # rings and rails of light that lie on the ground, so they do not glow
CORAL, APRICOT, CREAMY = "#F59A7C", "#FFCBA2", "#FFF0DC"  # the homes of the last age, a pale cousin of terracotta
CEDAR = ("#C98A52", "#B87840")
BOARDS = ("#D9805A", "#C86B48", "#E39A72")  # roofs of the homes of the Green City: warm, as homes are in every age
SHELLS = (SHELL, SHELL_D)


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
    # The frame shows LINE wide all round, inside the size asked for.
    box(size(w+.05, .05, h+.05), at(0, .01, 0), frame)
    w, h = w-.055, h-.055
    box(size(w, .05, h), at(0, .025, 0), GLASS)
    # Light lies across it from corner to corner.
    for k, a in enumerate((-.2, .16)):
        u0 = a*w
        q = [(u0-.09*w, -h/2), (u0+.03*w, -h/2), (u0+.26*w, h/2), (u0+.14*w, h/2)]
        c.mesh([at(u, .053, v) for u, v in q], [(0, 1, 2, 3)], GLASS_L)
    for i in range(1, lines):
        box(size(.025, .06, h), at(-w/2+w*i/lines, .03, 0), frame)


def panel(x, y, z, w, d, rot=(0, 0, 0), t=.035):
    """A sun panel round (x, y, z): a few big fields between wide pale lines. A fine net would flicker (see LINE)."""
    box((w, d, t), (x, y, z), "#20426B", rot)
    m = b.Matrix.Translation((x, y, z)) @ Euler([math.radians(a) for a in rot]).to_matrix().to_4x4()
    bars = [(w*(i/n-.5), 0, .055, d) for n in [3 if w >= .4 else 2] for i in range(1, n)]
    bars += [(0, d*(i/n-.5), w, .055) for n in [3 if d >= .7 else 2] for i in range(1, n)] if d >= .28 else []
    for u, v, a, e in bars:
        c.mesh([tuple(m @ b.Vector((u+i*a/2, v+j*e/2, t/2+.006))) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))], [(0, 1, 2, 3)], "#7FA8D6")


def boards(x, y, z, w, d, rot=(0, 0, 0), n=5, t=.05):
    """A roof of broad terracotta boards that run from front to back."""
    m = Euler([math.radians(a) for a in rot]).to_matrix()
    for i in range(n):
        p = b.Vector((x, y, z))+m @ b.Vector((w*((i+.5)/n-.5), 0, .012*(i % 2)))
        box((w/n, d-.04*(i % 2), t), tuple(p), BOARDS[(i*2) % 3], rot)


def solar(x, y, z, w=.5, d=.34, tilt=24):
    panel(x, y, z+.1, w, d, (tilt, 0, 0))
    cyl(.03, .14, (x, y+.08, z+.06), IRON, 6)


# What stands at the water turns towards it, so its back and its left side are seen as often as its front. These pieces
# are for those two: `face` is "n" for the wall at +Y, "w" for the one at -X ("e" for +X), (x, y, z) a point on that wall.

def on_wall(x, y, z, face):
    """Gives (along, up, out) on a back wall as a point; `along` runs to the right for who looks at that wall."""
    return {"n": lambda u, v, d=0.: (x-u, y+d, z+v), "w": lambda u, v, d=0.: (x-d, y-u, z+v), "e": lambda u, v, d=0.: (x+d, y+u, z+v)}[face]


def back_quad(at, u, v, w, h, d, color):
    c.mesh([at(u-w/2, v-h/2, d), at(u+w/2, v-h/2, d), at(u+w/2, v+h/2, d), at(u-w/2, v+h/2, d)], [(0, 1, 2, 3)], color)


def back_window(x, y, z, w, h, face="n", frame=b.pale, lit="#FFC35B", bars=1):
    """A window of a few flat faces, with a sill that stands out."""
    at = on_wall(x, y, z, face)
    back_quad(at, 0, 0, w+.11, h+.11, .012, frame)
    back_quad(at, 0, 0, w, h, .024, lit)
    for i in range(bars):
        back_quad(at, w*((i+1)/(bars+1)-.5), 0, .05, h, .036, frame)
    box((w+.2, .1, .06) if face == "n" else (.1, w+.2, .06), at(0, -h/2-.07, .05), frame)


def back_round(x, y, z, r, face="n", frame=b.pale, lit="#4B3426"):
    """A round window or hatch."""
    at = on_wall(x, y, z, face)
    for q, d, col in ((r+.05, .012, frame), (r, .026, lit)):
        c.mesh([at(q*math.cos(i*tau/8), q*math.sin(i*tau/8), d) for i in range(8)], [tuple(range(8))], col)


def back_stones(x, y, z, w, h, face, colors, size=(.27, .15), every=3):
    """Some stones or bricks that stand out of a plain back wall w wide and h high round (x, y, z)."""
    at = on_wall(x, y, z, face)
    rows, cols = max(1, round(h/size[1])), max(1, round(w/size[0]))
    for i in range(rows):
        for j in range(cols):
            if (i*5+j*3) % every == 0:
                u = w*((j+.5)/cols-.5)+(size[0]*.22 if i % 2 else -size[0]*.12)
                back_quad(at, max(-w/2+size[0]/2, min(w/2-size[0]/2, u)), h*((i+.5)/rows-.5), size[0]*.94, size[1]*.9, .008, colors[(i+j) % len(colors)])


def oars(x, y, z, s, face="n", col="#E8BE82", blade="#E2504A"):
    """Two crossed oars: here are boats."""
    at = on_wall(x, y, z, face)
    for k in (-1, 1):
        beam(at(-.42*s*k, -.3*s, .04+.02*k), at(.42*s*k, .3*s, .04+.02*k), .06, col)
        q = lambda t, n_, d: at(k*(.42*s+t*.34*s)-k*n_*.09*s*.58, .3*s+t*.25*s+n_*.09*s*.81, .055+.02*k+d)
        f = [q(0, -.6, 0), q(1, -1, 0), q(1, 1, 0), q(0, .6, 0)]
        c.mesh(f if k > 0 else f[::-1], [(0, 1, 2, 3)], blade)
        c.mesh([(px, py, pz) for px, py, pz in (f if k > 0 else f[::-1])], [(3, 2, 1, 0)], blade)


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


# ---- What a building is for --------------------------------------------------------------
#
# Every age gives its buildings the same few materials. Homes keep them calm. On everything else they take the colour
# of its use, the same family of colour in every age, so that whoever has learned it once finds a shop or a workshop in
# a crowded town at a glance: gold for the farm, green for the town's services, blue for workshops, rose for animals,
# dark brown for stores, aqua by the water, grey for the wilds and royal plum for the hall.
# FAMILY_COLORS in src/sim/defs.ts has the same hues for the menu and the map; tests/roofs.test.ts holds the two together.

# The use of every kind that is painted, as `familyOf` in src/sim/defs.ts has it. Written as JSON for the test.
USES = {
    "hall": ["townhall"],
    "homes": ["cottage", "well"],
    "farm": ["field", "windmill"],
    "services": ["market", "school", "tavern", "clock_tower", "caravan_stop"],
    "animals": ["coop", "sheep_pen", "cow_pen", "beehive", "duck_house", "fish_pond"],
    "storage": ["barn"],
    "crafts": ["woodcutter_lodge", "stonecutter_yard", "bakery", "sawmill", "workshop", "basket_weaver", "water_mill"],
    "water": ["jetty", "bridge", "fishing_dock", "boathouse"],
    "wilds": ["forager_hut", "quarry", "mine"]
}

# The bricks of build_buildings.wall and of the age scripts. Bricks for sale are a shade off, so they stay red.
BRICK = ["#B34B36", "#DA6545", "#CC5136", "#B64734", "#E47853", "#C24E34", "#C9563C", "#B84733", "#B5553C", "#E98A62", "#C04E38", "#C4543C"]

# Age -> the tones of a material and what their middle becomes for each use; a use that is missing keeps the material.
PAINT = {
    1: [(STRAW, {"hall": "#8E70A8", "crafts": "#8FA3AD", "animals": "#D9958A", "services": "#8FA65C", "storage": "#A07A52", "water": "#86B5AD"})],
    2: [(SHINGLE, {"hall": "#6A4590", "farm": "#DCAE42", "services": "#4D8350", "animals": "#C9786C", "storage": "#5B4636",
                   "crafts": "#4A76A0", "water": "#3F9A9C", "wilds": "#6B6E68"})],
    3: [(SLATE, {"hall": "#5E3A86", "homes": "#827E79", "farm": "#D2A23A", "services": "#35805A", "animals": "#C97A74",
                 "storage": "#54433C", "crafts": "#3A6CB0", "water": "#2F979C", "wilds": "#4F565E"})],
    4: [(CLAY, {"hall": "#5E3A86", "homes": "#77736F", "farm": "#DCA934", "services": "#2F8058", "animals": "#DD938C",
                "storage": "#4E413D", "crafts": "#3B6BB2", "water": "#2B9AA0", "wilds": "#565C64"}),
        (COPPER, {"hall": "#5E3A86", "homes": "#8A8680", "farm": "#DCA934", "services": "#2F8058", "animals": "#DD938C",
                  "storage": "#5E4E48", "crafts": "#3B6BB2", "water": "#2B9AA0", "wilds": "#565C64"}),
        (BRICK, {"hall": "#E2CDA4", "services": "#D3A765", "crafts": "#94604C", "storage": "#9A7458", "farm": "#CF9A5A",
                 "animals": "#CB968A", "water": "#86A5A6", "wilds": "#8B8379"})],
    5: [(COPPER, {"hall": "#5E3A86", "homes": "#C8714C", "farm": "#E0B03C", "services": "#33916F", "animals": "#DD8F9F",
                  "storage": "#5A4A48", "crafts": "#3F74B8", "water": "#49B4D2", "wilds": "#6A7078"}),
        (["#20525B", b.verdigris, "#58ABA1"], {"hall": "#5E3A86"})],
    6: [(CEDAR, {"hall": "#6A4590", "farm": "#DCAE42", "services": "#3F8A5E", "animals": "#D98E90", "storage": "#5E4A42",
                 "crafts": "#4678B8", "water": "#3FA5AC", "wilds": "#6A7078"}),
        ([WHITE], {"hall": "#74499F", "farm": "#F0D68C", "services": "#B4DBBE", "animals": "#F0C2C8", "storage": "#B49C8E",
                   "crafts": "#AECAF0", "water": "#A6DEE2", "wilds": "#C3C8CC"})],
    7: [(SHELLS, {"homes": "#FFE2CB", "hall": "#B79BDC", "farm": "#F0D27C", "services": "#9AD0AC", "animals": "#F2B8C0", "storage": "#B2988A",
                  "crafts": "#92B8EA", "water": "#8AD6DC", "wilds": "#AEB6BE"})],
}


# Homes of these ages stood above the shops and workshops beside them: age -> their height.
LOWER = {4: .92, 5: .92}


def painted(name):
    """What the tones of the shared materials become on a model, by its kind and age: old hex -> new hex."""
    kind, _, age = name.partition("_a")
    use = next((u for u, kinds in USES.items() if kind in kinds), None)
    if not use or not age[:1].isdigit():
        return {}
    luma = lambda rgb: .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]
    code = lambda v: round(255*(12.92*v if v <= .0031308 else 1.055*v**(1/2.4)-.055))
    out = {}
    for tones, to in PAINT[int(age[0])]:
        if use not in to:
            continue
        middle = sum(luma(c.hex_rgb(t)) for t in tones)/len(tones)
        for t in tones:
            # A tile that was lighter than the others stays so, a little less than before.
            shade = min(1.7, (luma(c.hex_rgb(t))/middle)**.75)
            out[t.upper()] = "#%02X%02X%02X" % tuple(code(min(1, v*shade)) for v in c.hex_rgb(to[use]))
    return out


def paint(name):
    """Give the finished parts of a model the colours of its use."""
    to = painted(name)
    for o in b.parts():
        for slot in o.material_slots:
            tone = slot.material and to.get(c.PALETTE.get(slot.material.name, slot.material.name).upper())
            if tone:
                slot.material = c.mat(tone)


def after_dark(name):
    """Glass of the last two ages lights up; rings of light on the ground are only painted."""
    kind, _, age = name.partition("_a")
    if age[:1] not in ("6", "7") or not any(kind in kinds for kinds in USES.values()):
        return
    b.bpy.context.view_layer.update()
    for o in b.parts():
        low = max((o.matrix_world @ v.co).z for v in o.data.vertices) < .3
        for slot in o.material_slots:
            tone = {GLASS: LIT_GLASS, GLOW: AQUA if low else None, SUN_GLOW: SAND if low else None}.get(slot.material and slot.material.name)
            if tone:
                slot.material = c.mat(tone)


# ---- The lamp at the door ----------------------------------------------------------------

# Roofs lose their colour after dark, so every public building hangs out one lamp in the colour of its use. Stores
# have ember for their brown, which cannot shine. OWN_LIGHTS in src/render/pack.ts has the same colours: there a light
# keeps its hue, where windows all glow warm. Homes, pens and the hall have no such lamp.
# Each is glass with a light in it: the rim, the pane and the heart of it.
LAMPS = {"services": ["#2C8A55", "#55CF86", "#C2F5D2"], "crafts": ["#2F55B8", "#5587F0", "#C6DAFF"],
         "storage": ["#B8531F", "#F48A4E", "#FFDDBE"], "farm": ["#AD9A10", "#E8DA4C", "#FFFAC4"]}
LAMP_KINDS = [k for use in LAMPS for k in USES[use] if k != "field"]
LAMP_METAL = (b.dark, b.dark, IRON, IRON, GOLD, WHITE, SHELL)
# It hangs where the line from the camera meets the wall: (x, y) of a point on that line, and how high. The corner
# nearest to the camera, over the door, unless a model has its own place.
LAMP_AT = {"market_a1": (.75, 0, 1.0), "market_a2": (0, 0, 1.4), "market_a3": (-.4, 0, .86), "market_a6": (.4, .1, .66),
           "school_a2": (.9, .3, .9), "school_a3": (.92, .1, .72), "tavern_a2": (.02, -.3, 1.3), "barn_a2": (.45, .1, .7),
           "bakery_a2": (.72, -.3, .6), "bakery_a4": (0, 0, .78), "sawmill_a4": (.38, .3, .92),
           "water_mill_a3": (-.5, .1, 1.1), "water_mill_a4": (-.6, .1, 1.3)}


def lamp_at_door(name):
    kind, _, age = name.partition("_a")
    if kind not in LAMP_KINDS:
        return
    use = next(u for u in LAMPS if kind in USES[u])
    x, y, high = LAMP_AT.get(name, (0, 0, 1.12))
    way = b.Vector((-1, 1, 0)).normalized()
    b.bpy.context.view_layer.update()
    still = [o for o in b.parts() if not o.vertex_groups]  # moving parts cannot carry it
    for z in (high, .9, .7, .5):
        eye, hits = b.Vector((x, y, z))-way*4, []
        for o in still:
            back = o.matrix_world.inverted()
            hit, at, _, _ = o.ray_cast(back @ eye, (back @ (eye+way)-back @ eye).normalized())
            if hit:
                hits.append(o.matrix_world @ at)
        if hits:
            wall = min(hits, key=lambda at: (at-eye).length)
            break
    metal = LAMP_METAL[int(age)-1]
    p = wall-way*.2
    beam(wall+way*.04, p-way*.05, .05, metal)
    cone(.2, .04, .12, (p.x, p.y, z-.05), metal, 6)
    rim, pane, heart = LAMPS[use]
    cyl(.15, .27, (p.x, p.y, z-.235), rim, 6)
    flat = .15*math.cos(math.pi/6)
    for i in range(6):
        a = (i+.5)*math.tau/6
        out, side = b.Vector((math.cos(a), math.sin(a), 0)), b.Vector((-math.sin(a), math.cos(a), 0))
        if out.x-out.y < -.2:
            continue  # turned away from the camera for good
        for color, w, h, lift in ((pane, .0765, .1, .003), (heart, .042, .064, .006)):
            at = b.Vector((p.x, p.y, z-.235))+out*(flat+lift)
            # The pane goes from edge to edge, with the rim above and below: a rim beside it would be a thin line.
            c.mesh([tuple(at+side*w*u+b.Vector((0, 0, h*v))) for u, v in (((-1, -1), (1, -1), (1, 1), (-1, 1)) if color == pane else
                                                                                    ((-1, -.5), (-.5, -1), (.5, -1), (1, -.5), (1, .5), (.5, 1), (-.5, 1), (-1, .5)))], [(0, 1, 2, 3) if color == pane else tuple(range(8))], color)
    cyl(.17, .05, (p.x, p.y, z-.39), metal, 6)


# The thinnest line a phone shows without a flicker while the view creeps, before `generate` makes all a hair smaller.
LINE = .048


def lighten(name):
    """Homes stand in the village by the dozen, and what turns to the water is worked out on all four sides: small balls
    get eight faces, and faces hidden inside a box go."""
    if not re.match(r"cottage_a[5-7]|(fishing_dock|boathouse|water_mill|duck_house)_a", name):
        return
    b.bpy.context.view_layer.update()
    for o in b.parts():
        if o.name.startswith("sphere") and len(o.data.polygons) == 20 and max(o.dimensions) < .24:
            r = max(v.co.length for v in o.data.vertices)*1.12
            tone, place = o.data.materials[0], o.matrix_world.copy()
            new = c.mesh([(r, 0, 0), (0, r, 0), (-r, 0, 0), (0, -r, 0), (0, 0, r), (0, 0, -r)],
                         [(i, (i+1) % 4, 4) for i in range(4)]+[((i+1) % 4, i, 5) for i in range(4)], "white")
            new.data.materials[0] = tone
            new.matrix_world = place
            b.bpy.data.objects.remove(o, do_unlink=True)
    b.bpy.context.view_layer.update()
    whole = []
    for o in b.parts():
        if o.name.startswith("box") and len(o.data.vertices) == 8 and not o.vertex_groups:
            half = [max(abs(v.co[i]) for v in o.data.vertices) for i in range(3)]
            # Strictly inside, and clear of rounded edges.
            room = .03 if o.modifiers else .002
            whole.append((o, o.matrix_world.inverted(), [h-room/max(1e-6, abs(s)) for h, s in zip(half, o.matrix_world.to_scale())]))
    for o in b.parts():
        if o.vertex_groups:
            continue
        gone = []
        for p in o.data.polygons:
            at = [o.matrix_world @ o.data.vertices[i].co for i in p.vertices]
            if any(all(abs(u) < h for q in at for u, h in zip(m @ q, half)) for other, m, half in whole if other is not o):
                gone.append(p.index)
        if gone:
            bm = c.bmesh.new()
            bm.from_mesh(o.data)
            bm.faces.ensure_lookup_table()
            c.bmesh.ops.delete(bm, geom=[bm.faces[i] for i in gone], context="FACES")
            bm.to_mesh(o.data)
            bm.free()


def close_joints(name):
    """No gaps between the bricks, planks and slates of the later ages: a gap is a thin dark line."""
    b.JOINT[0] = 0 if re.search(r"_a[4-7]", name) else .007


def sturdy(name):
    """Posts, rails, wires and seams of the later ages are at least LINE wide: thinner ones blink at the usual zoom.

    What was thicker stays a little thicker, or a rail would lie in one plane with its posts."""
    if not re.search(r"_a[4-7]", name):
        return
    b.bpy.context.view_layer.update()
    for o in b.parts():
        if not o.name.startswith(("box", "cyl")):
            continue
        co = [v.co for v in o.data.vertices]
        lo, hi = ([f(v[i] for v in co) for i in range(3)] for f in (min, max))
        size = [(hi[i]-lo[i])*abs(o.scale[i]) for i in range(3)]
        thin, wide, long = sorted(range(3), key=lambda i: size[i])
        if size[wide] >= .1 or size[long] < 2.4*size[wide] or size[long] < .1:
            continue  # no line
        for i in (thin, wide):
            # What is thinner than this lies on a wall as a seam: only its width shows.
            if .018 <= size[i] < LINE+.02 or (i == wide and 0 < size[i] < LINE+.02):
                mid, f = (lo[i]+hi[i])/2, max(1, (LINE+.3*size[i])/size[i])
                for v in o.data.vertices:
                    v.co[i] = mid+(v.co[i]-mid)*f


# ---- Building the models -----------------------------------------------------------------

def generate(models):
    """Build the models named after `--`, or all. `models`: name -> (function, tiles or (across, deep), most triangles)."""
    for name in c.requested(models):
        build, size, budget = models[name]
        c.reset_scene()
        close_joints(name)
        build()
        paint(name)
        after_dark(name)
        sturdy(name)
        lighten(name)
        lamp_at_door(name)
        # A hair smaller and higher: eaves and doorsteps stay inside the plot. Tips that dip into the earth are cut level.
        m = b.Matrix.Translation((0, 0, .012)) @ b.Matrix.Scale(.955, 4)
        if name.startswith("cottage"):
            m = m @ b.Matrix.Scale(LOWER.get(int(name.split("_a")[1][0]), 1), 4, (0, 0, 1))
        b.bpy.context.view_layer.update()
        for o in b.parts():
            o.matrix_world = m @ o.matrix_world
        # The pivots of moving parts shrink and rise with the model.
        for part, (pivot, axis) in list(c._parts.items()):
            c._parts[part] = (tuple(m @ b.Vector(pivot)), axis)
        b.bpy.context.view_layer.update()
        for o in b.parts():
            inverse = o.matrix_world.inverted()
            for v in o.data.vertices:
                w = o.matrix_world @ v.co
                if w.z < 0:
                    w.z = 0
                    v.co = inverse @ w
        c.finish_model(name, b.parts(), size if isinstance(size, tuple) else (size, size), budget)
