"""What each of the last four ages puts on the land outside the town, so that the country grows up with it.

    Blender -b --factory-startup --python art/build_land.py [-- land_engine_a4 land_turbine_a6 ...]

4 Steam Town     a railway: engine, coach, goods wagon, and two tiles of track with their bed
5 Electric City  pylons that carry the wires over the hills
6 Green City     wind turbines (the part `rotor` turns), and a row of sun panels
7 Sky City       an airship, and gardens that float (the part `rings` turns)

All of it is seen from far away and never tapped: big plain shapes, nothing thinner than .05 of a tile, few triangles,
because each is one instanced draw. Trains and airships point to -Y. The wires hang from ARMS of a pylon; the game draws
them. Turbines face -Y. The garden and the airship are built round their middle and stand on 0: the game lifts them.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agekit import *  # noqa: F401,F403
from build_ages_services import frustum
from build_ages_streets import bar, generate_exact, put, side_shape, wheel

RED, CREAM, LAMP = "#C8472F", "#FFF3D6", "#FFF0B8"
BOILER, BOILER_L = COPPER[2], COPPER[1]
WINDOW, WINDOW_S = "#FFDE86", "#FFC35B"
STEEL, STEEL_D, STEEL_L = "#8FA0AC", "#6E7F8C", "#B4C2CB"
PANEL, PANEL_L = "#20426B", "#2C5688"


# ---- Steam Town: the railway -----------------------------------------------------------------

RAIL_TOP, GAUGE = .13, .24  # the rails lie at x -.24 and .24


def lit(x, y, z, w, h):
    """A row of nothing but light on the side towards the player."""
    c.mesh([(x, y-w/2, z-h/2), (x, y+w/2, z-h/2), (x, y+w/2, z+h/2), (x, y-w/2, z+h/2)], [(0, 1, 2, 3) if x > 0 else (3, 2, 1, 0)], WINDOW_S)


def trucks(at, r=.12):
    for y in at:
        for s in (-1, 1):
            wheel(s*GAUGE, y, RAIL_TOP+r, r, .06, IRON, "#A8483A", GOLD, s > 0)


def engine():
    """A stout engine with a tall funnel, a brass dome and its tender behind."""
    z = RAIL_TOP
    box((.5, 2.0, .08), (0, .1, z+.23), IRON)
    # Driving wheels, a rod, small wheels in front.
    for y in (-.02, .4):
        for s in (-1, 1):
            wheel(s*GAUGE, y, z+.2, .2, .07, "#A8483A", CREAM, GOLD, s > 0)
    bar((.05, .62, .06), (.31, .19, z+.2), STEEL_L)
    trucks((-.52, 1.0), .11)
    # The boiler with its brass bands, the smoke box in front.
    cyl(.25, 1.02, (0, -.28, z+.52), BOILER, 10, (90, 0, 0))
    cyl(.262, .3, (0, -.72, z+.52), IRON, 10, (90, 0, 0))
    cyl(.17, .05, (0, -.88, z+.52), STEEL_D, 8, (90, 0, 0))
    for y in (-.54, -.2, .1):
        cyl(.268, .05, (0, y, z+.52), GOLD, 10, (90, 0, 0))
    cyl(.09, .3, (0, -.72, z+.88), IRON, 8)
    cone(.1, .17, .16, (0, -.72, z+1.1), GOLD, 8)
    cyl(.1, .16, (0, -.18, z+.82), GOLD, 8)
    ball(.1, (0, -.18, z+.9), GOLD)
    ball(.1, (0, -.9, z+.82), LAMP)
    # The cow catcher.
    v = [(-.3, -.86, z), (.3, -.86, z), (0, -1.12, z), (-.26, -.86, z+.24), (.26, -.86, z+.24), (0, -.94, z+.24)]
    c.mesh(v, [(0, 2, 5, 3), (2, 1, 4, 5), (3, 5, 4), (0, 1, 2), (1, 0, 3, 4)], RED)
    # The cab.
    box((.54, .46, .3), (0, .36, z+.42), RED)
    box((.5, .42, .28), (0, .36, z+.7), CREAM)
    for s in (-1, 1):
        lit(s*.254, .36, z+.7, .26, .17)
    box((.66, .66, .07), (0, .36, z+.88), IRON)
    # The tender, full of coal.
    box((.52, .6, .34), (0, 1.0, z+.42), RED)
    box((.55, .63, .05), (0, 1.0, z+.58), GOLD)
    for i, (x, y, r) in enumerate(((-.1, .86, .15), (.1, .92, .14), (0, 1.1, .17), (.12, 1.14, .12))):
        ball(r, (x, y, z+.61), ("#2B3036", "#3A4149")[i % 2])


def coach():
    """A coach: red below, cream above, a long row of warm windows."""
    z = RAIL_TOP
    box((.48, 1.8, .08), (0, 0, z+.2), IRON)
    trucks((-.68, -.42, .42, .68), .11)
    box((.56, 1.86, .24), (0, 0, z+.35), "#A8483A")
    box((.58, 1.88, .05), (0, 0, z+.48), GOLD)
    box((.54, 1.8, .28), (0, 0, z+.63), CREAM)
    for s in (-1, 1):
        for i in range(5):
            lit(s*.274, -.68+.34*i, z+.64, .2, .17)
    c.mesh([(.1, -.904, z+.55), (.1, -.904, z+.74), (-.1, -.904, z+.74), (-.1, -.904, z+.55)], [(3, 0, 1, 2)], WINDOW)
    side_shape([(-.96, z+.77), (.96, z+.77), (.9, z+.88), (-.9, z+.88)], -.3, .3, COPPER[2])
    bar((.34, 1.6, .08), (0, 0, z+.91), COPPER[1])


def wagon():
    """An open wagon with timber and boxes."""
    z = RAIL_TOP
    box((.48, 1.3, .08), (0, 0, z+.2), IRON)
    trucks((-.42, .42), .12)
    frustum(0, 0, z+.24, (.5, 1.26), (.58, 1.34), .26, "#8E5B2F")
    box((.62, 1.38, .06), (0, 0, z+.51), IRON)
    for i, (x, h) in enumerate(((-.16, .58), (.02, .58), (.19, .58), (-.07, .73), (.1, .73))):
        cyl(.095, .72, (x, .24, z+h), LOG_E if i % 2 else LOG, 7, (90, 0, 0))
    box((.42, .4, .3), (0, -.38, z+.62), "#DDA05C")
    box((.44, .1, .32), (0, -.38, z+.62), "#8E5B2F")


def rail():
    """Two tiles of track, end to end without a gap: bed, sleepers and rails."""
    side = [(-.62, 0), (.62, 0), (.46, .06), (-.46, .06)]
    v = [(x, y, h) for y in (-1, 1) for x, h in side]
    c.mesh(v, [(3, 2, 6, 7), (1, 5, 6, 2), (4, 0, 3, 7)], "#A89C88")
    for i in range(5):
        bar((.72, .17, .04), (0, -.8+.4*i, .08), "#7A5434")
    for s in (-1, 1):
        bar((.06, 2.0, .05), (s*GAUGE, 0, .105), STEEL_D)


# ---- Electric City: the wires over the hills ----------------------------------------------------

ARMS = [(-.72, 2.38), (.72, 2.38), (-.5, 2.98), (.5, 2.98)]  # (x, z) where the wires hang; the line runs along Y


def pylon():
    """A pylon of steel: four legs, two arms, bells of glass."""
    foot, waist, top = .42, .15, .1
    corners = lambda r, z: [(r*i, r*j, z) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    for lo, hi, t in ((corners(foot, .04), corners(waist, 1.9), .08), (corners(waist, 1.9), corners(top, 3.3), .065)):
        for p, q in zip(lo, hi):
            beam(p, q, t, STEEL)
    # One zigzag up the two sides the player sees is enough for steel.
    steps_ = [(.04, foot), (.75, .315), (1.35, .245), (1.9, waist), (2.38, .13), (2.98, .11)]
    for k, ((z0, r0), (z1, r1)) in enumerate(zip(steps_, steps_[1:])):
        s = 1 if k % 2 else -1
        beam((s*r0, -r0, z0), (-s*r1, -r1, z1), .055, STEEL_D)
        beam((r0, s*r0, z0), (r1, -s*r1, z1), .055, STEEL_D)
    for z, reach in ((2.38, .78), (2.98, .56)):
        box((2*reach, .1, .08), (0, 0, z+.1), STEEL_L)
        for s in (-1, 1):
            beam((s*reach, 0, z+.12), (s*.1, 0, z+.36), .055, STEEL)
    for x, z in ARMS:
        cone(.07, .045, .16, (x, 0, z), "#46AE9E", 6)
    for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        box((.2, .2, .08), (i*foot, j*foot, .04), "#C9C4B4")
    ball(.08, (0, 0, 3.36), RED)


# ---- Green City: wind and sun -------------------------------------------------------------------

HUB = 4.3


def turbine():
    """A white wind turbine; three long blades with a red tip turn slowly."""
    spun(((.2, 0), (.18, .3), (.1, HUB-.08)), 0, 0, WHITE, 10)
    cyl(.38, .1, (0, 0, .05), "#C9C4B4", 10)
    for z, r in ((.5, .19), (.74, .185)):
        cyl(r, .1, (0, 0, z), "#6CBF4B", 10)
    side_shape([(-.2, HUB-.12), (.4, HUB-.09), (.42, HUB+.07), (-.2, HUB+.13)], -.12, .12, SHELL)
    with b.moving("rotor", (0, -.3, HUB), (0, 1, 0)):
        cone(.13, .03, .22, (0, -.36, HUB), SHELL_D, 8, (90, 0, 0))
        for k in range(3):
            a = math.radians(90+120*k)
            u, w = (math.cos(a), math.sin(a)), (-math.sin(a), math.cos(a))
            at = lambda r, t, d: (r*u[0]+t*w[0], -.3+d, HUB+r*u[1]+t*w[1])
            line = [(.08, -.07, .08), (.45, -.09, .22), (1.5, -.07, .12), (1.9, -.05, .07)]
            for q, ((r0, a0, b0), (r1, a1, b1)) in enumerate(zip(line, line[1:])):
                v = [at(r0, a0, -.03), at(r0, b0, .02), at(r1, b1, .01), at(r1, a1, -.015), at(r0, .02, .05), at(r1, .015, .03)]
                c.mesh(v, [(0, 3, 2, 1), (1, 2, 5, 4), (4, 5, 3, 0)] + ([(2, 3, 5)] if q == 2 else []), RED if q == 2 else WHITE)


def sun_row():
    """A long row of sun panels over a strip of flowers."""
    for x in (-1.1, 0, 1.1):
        cyl(.05, .5, (x, .16, .25), STEEL_D, 6)
        cyl(.05, .26, (x, -.22, .13), STEEL_D, 6)
    z0, z1, y0, y1 = .24, .66, -.42, .42
    at = lambda x, t, d=0.: (x, y0+(y1-y0)*t-d*.45, z0+(z1-z0)*t+d*.9)
    c.mesh([at(-1.5, 0), at(1.5, 0), at(1.5, 1), at(-1.5, 1), at(-1.5, 0, -.06), at(1.5, 0, -.06), at(1.5, 1, -.06), at(-1.5, 1, -.06)],
           [(0, 1, 2, 3), (7, 6, 5, 4), (4, 5, 1, 0), (5, 6, 2, 1), (6, 7, 3, 2), (7, 4, 0, 3)], WHITE)
    for i in range(6):
        for j in range(2):
            x0, x1, t0, t1 = -1.44+.485*i, -1.44+.485*i+.44, .05+.475*j, .05+.475*j+.42
            c.mesh([at(x0, t0, .012), at(x1, t0, .012), at(x1, t1, .012), at(x0, t1, .012)], [(0, 1, 2, 3)], (PANEL, PANEL_L)[(i+j) % 2])
    bar((2.9, .24, .06), (0, -.55, .03), "#7FB45A")
    for i in range(6):
        ball(.12, (-1.25+.5*i, -.55, .125), ("leaf", "flower_yellow", "leaf_light", "flower_pink", "leaf", "flower_yellow")[i])


# ---- Sky City: ships and gardens in the air --------------------------------------------------------

def oval(levels, n=14, y=0.):
    """A long body turned about its length: (y, radius across, radius up, middle height, colour of the band behind it)."""
    ring = lambda y_, rx, rz, m: [(rx*math.cos(i*tau/n), y+y_, m+rz*math.sin(i*tau/n)) for i in range(n)]
    for (y0, a0, c0, m0, col), (y1, a1, c1, m1, _) in zip(levels, levels[1:]):
        c.shade_smooth(c.mesh(ring(y0, a0, c0, m0)+ring(y1, a1, c1, m1), [(i, n+i, n+(i+1) % n, (i+1) % n) for i in range(n)], col))


def airship():
    """A slow ship of the air: a pale body with coral bands, a glass deck below, fins like petals."""
    m = 1.0
    wide = lambda y_: .6-.17*max(0, -.5-y_)**1.5-.22*max(0, y_-.4)**1.4  # about the body's half width at y_
    oval([(-1.75, .03, .03, m, CORAL), (-1.6, .24, .22, m, CORAL), (-1.3, .43, .4, m, CREAMY), (-.7, .6, .56, m, APRICOT), (-.45, .625, .585, m, CREAMY),
          (.35, .62, .58, m, APRICOT), (.6, .58, .54, m, CREAMY), (1.2, .36, .35, m+.02, CORAL), (1.6, .14, .14, m+.04, CORAL), (1.7, .03, .03, m+.04, CORAL)])
    # The glass deck, lit after dark, on a keel of light.
    side_shape([(-.72, .4), (.62, .4), (.72, .52), (-.86, .52)], -.2, .2, SHELL)
    side_shape([(-.6, .24), (.5, .24), (.64, .41), (-.76, .41)], -.19, .19, LIT_GLASS)
    side_shape([(-.52, .17), (.42, .17), (.52, .25), (-.62, .25)], -.15, .15, SHELL_D)
    bar((.12, .8, .05), (0, -.05, .15), GLOW)
    # Windows along the flanks: from above the deck hides under the body.
    for s in (-1, 1):
        for i in range(6):
            y0 = -.92+.3*i
            q = [(s*(math.sqrt(max(0, 1-(h/wide(y_))**2))*wide(y_)*1.06+.02), y_, m+h) for y_, h in ((y0, -.02), (y0+.2, -.02), (y0+.2, .14), (y0, .14))]
            c.mesh(q, [(0, 1, 2, 3) if s > 0 else (3, 2, 1, 0)], WINDOW)
    # A ring of light round the middle.
    n = 20
    rim = lambda q, y_: [(q*math.cos(i*tau/n), y_, m+q*math.sin(i*tau/n)) for i in range(n)]
    c.mesh(rim(.86, -.02)+rim(.95, -.06)+rim(.95, .1)+rim(.86, .06),
           [(k*n+i, k*n+(i+1) % n, (k+1) % 4*n+(i+1) % n, (k+1) % 4*n+i) for k in range(4) for i in range(n)], GLOW)
    for a in (20, 160, 270):
        u = (math.cos(math.radians(a)), math.sin(math.radians(a)))
        beam((.55*u[0], .02, m+.55*u[1]), (.88*u[0], .02, m+.88*u[1]), .07, SHELL)
    # Fins.
    for a in (90, 210, 330):
        u = (math.cos(math.radians(a)), math.sin(math.radians(a)))
        at = lambda r, y_, t=0.: (r*u[0]-t*u[1], y_, m+.03+r*u[1]+t*u[0])
        out = [(.16, .98), (.34, .92), (.78, 1.42), (.74, 1.74), (.14, 1.56)]
        v = [at(r, y_, t) for t in (-.03, .03) for r, y_ in out]
        n = len(out)
        c.mesh(v, [tuple(range(n)), tuple(reversed(range(n, 2*n)))]+[(i, n+i, n+(i+1) % n, (i+1) % n) for i in range(n)], CORAL)


def garden():
    """A garden that floats: a shell bowl with a wood, a small dome and a stream that falls over the rim."""
    # Bowl, rim and lawn.
    spun(((.12, .1), (.5, .22), (1.02, .56), (1.28, .92)), 0, 0, SHELL_D, 20)
    spun(((1.28, .9), (1.4, .96), (1.4, 1.06), (1.26, 1.08)), 0, 0, SHELL, 20)
    spun(((1.27, 1.02), (1.2, 1.1), (.0, 1.16)), 0, 0, "#8CC56A", 20)
    # Light under it, and a ring that turns.
    ball(.17, (0, 0, .1), GLOW, 1, (1, 1, .8))
    with b.moving("rings", (0, 0, .42), b.UP):
        halo(0, 0, .42, 1.2, .05, GLOW, .8, 20)
        for x, y in around(3, 1.2):
            ball(.1, (x, y, .42), SUN_GLOW)
    # The dome.
    x, y, z = -.3, .28, 1.12
    spun(((.44, z), (.46, z+.13)), x, y, CREAMY, 14)
    spun(((.42, z+.13), (.4, z+.32), (.26, z+.5), (.05, z+.57)), x, y, LIT_GLASS, 14)
    for i in range(5):
        a = i*tau/5-.2
        pts = [(x+q*math.cos(a), y+q*math.sin(a), h) for q, h in ((.435, z+.13), (.405, z+.34), (.22, z+.53))]
        for p, q in zip(pts, pts[1:]):
            beam(p, q, .055, SHELL)
    ball(.09, (x, y, z+.62), SUN_GLOW)
    # Trees and flowers.
    for i, (tx, ty, s) in enumerate(((.55, .55, 1.6), (.86, .1, 1.2), (.2, .9, 1.3), (-.92, .12, 1.15), (-.75, .72, 1.3), (.72, -.52, 1.25))):
        small_tree(tx, ty, 1.1, s)
    for i, (fx, fy) in enumerate(((-.6, -.62), (-.3, -.86), (.28, -.9), (.98, -.3), (-.98, -.36), (.06, .5))):
        ball(.12, (fx, fy, 1.12), ("flower_pink", "flower_yellow", "leaf_light", "flower_pink", "leaf", "flower_yellow")[i])
    # The stream: over the lawn and down past the rim.
    line = [(.02, -.12, 1.165), (.0, -.6, 1.155), (.0, -1.2, 1.13), (.0, -1.42, 1.09), (.0, -1.5, .95), (.0, -1.52, .5), (.0, -1.5, .2)]
    wide = [.16, .2, .22, .22, .2, .15, .05]
    v = [(p[0]+s*w, p[1], p[2]) for p, w in zip(line, wide) for s in (-1, 1)]
    f = [(2*i, 2*i+2, 2*i+3, 2*i+1) for i in range(len(line)-1)]
    c.mesh(v, [t[::-1] for t in f], "#7FD0EE")
    c.mesh(v, f, "#7FD0EE")
    ball(.24, (.02, -.1, 1.12), "#7FD0EE", 1, (1.2, 1, .25))


if __name__ == "__main__":
    generate_exact({
        "land_engine_a4": (engine, (1, 2.6), 900),
        "land_coach_a4": (coach, (1, 2), 500),
        "land_wagon_a4": (wagon, (1, 1.6), 500),
        "land_rail_a4": (rail, (1.3, 2), 120),
        "land_pylon_a5": (pylon, (1.6, 1.2), 500),
        "land_turbine_a6": (turbine, (3.8, 1), 500),
        "land_sun_row_a6": (sun_row, (3, 1.4), 400),
        "land_airship_a7": (airship, (2, 3.6), 900),
        "land_garden_a7": (lambda: put(garden, z=.05), (3, 3.2), 1800),
    })
