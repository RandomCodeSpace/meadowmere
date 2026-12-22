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


# ---- Building the models -----------------------------------------------------------------

def generate(models):
    """Build the models named after `--`, or all. `models`: name -> (function, tiles or (across, deep), most triangles)."""
    for name in c.requested(models):
        build, size, budget = models[name]
        c.reset_scene()
        build()
        # A hair smaller and higher: eaves and doorsteps stay inside the plot. Tips that dip into the earth are cut level.
        m = b.Matrix.Translation((0, 0, .012)) @ b.Matrix.Scale(.955, 4)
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
