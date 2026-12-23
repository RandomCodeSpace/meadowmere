"""The school, the store and the farm of the seven ages.

    Blender -b --factory-startup --python art/build_ages_farm.py [-- school_a1 barn_a3 ...]
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_nature as nature
from agekit import *  # noqa: F401,F403


# ---- Signs that stay the same through all ages ------------------------------------------

def book(x, y, z, s=1., cover="#C9483A", tilt=62):
    """An open book standing up, facing the viewer: the school."""
    for k in (-1, 1):
        box((.4*s, .05*s, .5*s), (x+k*.19*s, y+.02*s, z), cover, (tilt-90, 0, k*16))
        box((.36*s, .06*s, .45*s), (x+k*.185*s, y-.02*s, z+.01*s), WHITE, (tilt-90, 0, k*16))
        for i in range(3):
            box((.24*s, .066*s, .032*s), (x+k*.19*s, y-.026*s-.0*i, z+.12*s-.1*i*s), "#A9876A", (tilt-90, 0, k*16))


def crate(x, y, z, s=.3, col="#D9A25F", trim="#A5713C", turn=0):
    box((s, s, s), (x, y, z+s/2), col, (0, 0, turn))
    a = math.radians(turn)
    for h in (.08, .92):
        box((s*1.06, s*1.06, s*.14), (x, y, z+s*h), trim, (0, 0, turn))
    for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        dx, dy = u*s*.48, v*s*.48
        box((s*.15, s*.15, s), (x+dx*math.cos(a)-dy*math.sin(a), y+dx*math.sin(a)+dy*math.cos(a), z+s/2), trim, (0, 0, turn))


def sack(x, y, z=0, s=1., col="#E3C68E"):
    ball(.14*s, (x, y, z+.12*s), col, scale=(1, .9, 1.05))
    cone(.05*s, .085*s, .08*s, (x, y, z+.29*s), col, 7)


def bench(x, y, w=.6, turn=0, z=0, col=LOG_E):
    box((w, .13, .05), (x, y, z+.15), col, (0, 0, turn))
    a = math.radians(turn)
    for s in (-1, 1):
        box((.06, .12, .14), (x+s*w*.36*math.cos(a), y+s*w*.36*math.sin(a), z+.07), LOG_D, (0, 0, turn))


# ---- School, three by three ---------------------------------------------------------------

def school_1():
    """Stories by the fire: a ring of logs, a painted hide, a straw shade."""
    cyl(1.38, .05, (0, 0, .025), "#C7AE82", 20)
    # The shade stands on four crooked poles at the back.
    for x, y in ((-.95, .15), (.75, .15), (-.95, 1.1), (.75, 1.1)):
        cyl(.05, 1.15, (x, y, .6), b.wood, 7, (0, 3 if x < 0 else -3, 0))
    before = set(b.parts())
    straw_roof(2.35, 1.5, 1.12, .74)
    for o in later(before):
        o.location.x -= .1
        o.location.y += .62
    # A great hide with drawings, stretched on a frame.
    for x in (-.72, .5):
        cyl(.045, 1.28, (x, -.02, .66), b.light, 7)
    box((1.3, .05, .06), (-.11, -.02, 1.24), b.light)
    box((1.08, .05, .82), (-.11, -.04, .76), "#F0D9AE")
    ball(.13, (.2, -.075, .98), "#E8953A", scale=(1, .2, 1))
    for i, (x, z, w, h) in enumerate(((-.42, .72, .26, .1), (-.42, .58, .05, .16), (-.3, .58, .05, .16), (-.52, .84, .09, .1), (-.06, .6, .05, .3), (-.06, .82, .2, .05), (.22, .56, .3, .05), (.22, .68, .2, .05))):
        box((w, .02, h), (x, -.07, z), "#9A4A2C" if i < 4 else "#4E6B46")
    book(-.11, -.02, 1.5, .62)
    # The fire and the ring of listeners' logs.
    for x, y in around(9, .2):
        ball(.07, (x, y-.82, .06), b.stone)
    for i in range(3):
        beam((-.11+.11*i, -.92, .06), (0, -.8, .28), .055, b.dark)
    cone(.12, .01, .34, (0, -.82, .26), "#F59A2C", 7)
    cone(.065, .01, .22, (0, -.86, .22), "#FFD65A", 6)
    for a in (-165, -120, -60, -15):
        r = math.radians(a)
        x, y = .72*math.cos(r)*1.12, -.72+.6*math.sin(r)
        cyl(.09, .46, (x, y, .1), LOG, 8, (90, 0, a))
        cyl(.066, .472, (x, y, .1), LOG_E, 8, (90, 0, a))
    for x, y in ((1.08, -.3), (1.16, -.05)):
        cone(.1, .13, .22, (x, y, .13), "#C98F4C", 9)


def school_2():
    """The log schoolroom: a wide low roof, a bell on the ridge, a board and benches outside."""
    box((2.72, 1.72, .14), (0, .42, .07), b.slate)
    box((2.6, 1.1, .05), (0, -.86, .025), "#C7AE82")

    def body():
        logs(1.36, 2.2, .14, 4, .085)
        b.tiles(0, 0, .84, .9, 2.56, .98, 6, 10, SHINGLE)
        c.gable_roof(1.36, 2.2, .82, (0, 0, .82), LOG, "y")
    across(body, (0, .46))
    b.window(1.12, .46, 1.12, .24, .24, side=True)
    b.entrance(-.72, -.24, .14, .42, .58, "#A4552E")
    for x in (-.1, .42, .92):
        b.window(x, -.25, .47, .26, .28, shutters="roof_red")
    # The bell in its little house, and the book over the door.
    for sx in (-1, 1):
        for sy in (-1, 1):
            cyl(.035, .42, (-.72+sx*.16, .46+sy*.16, 1.78), b.light, 6)
    cone(.12, .055, .19, (-.72, .46, 1.76), GOLD, 9)
    for k in range(2):
        cone(.36*(1-k*.45), .36*(1-k*.45-.5)+.02, .2, (-.72, .46, 2.06+.17*k), SHINGLE[1+k], 4, (0, 0, 45))
    cyl(.04, .9, (-1.16, -.98, .45), b.wood, 7)
    book(-1.16, -1.02, 1.06, .74)
    # A blackboard on legs, benches in front of it.
    for s in (-1, 1):
        beam((.62+s*.32, -.62, 0), (.62+s*.26, -.56, .98), .05, b.light)
    box((.74, .05, .5), (.62, -.63, .68), "#2F5545", (-7, 0, 0))
    box((.8, .04, .06), (.62, -.63, .41), b.light)
    for i, (x, w) in enumerate(((.42, .2), (.74, .3), (.5, .34))):
        box((w, .02, .03), (x, -.668+.01*(i-1), .8-.1*i), WHITE)
    for x in (.3, .98):
        bench(x, -1.1, .5)
    bench(-.45, -1.1, .5)
    stone_chimney(1.18, .86, .1, 1.95, .34)
    b.barrel(-1.24, -.42, .12)


def school_3():
    """The stone school: an arched walk, a round tower with a bell, a walled yard."""
    box((2.86, 2.86, .1), (0, 0, .05), "#B9B3A2")
    b.wall("stone", (2.1, 1.1, 1.02), (.26, .76, .62), "stone")

    def main():
        c.gable_roof(1.1, 2.1, .72, (0, 0, 1.13), "#A69F92", "y")
        b.tiles(0, 0, 1.07, .7, 2.3, .82, 5, 9, SLATE)
    across(main, (.26, .76))
    # The walk of arches in front, with its own lean-to roof.
    for i in range(5):
        cyl(.055, .62, (-.42+.42*i, -.22, .42), b.pale, 9)
        box((.15, .15, .06), (-.42+.42*i, -.22, .75), b.pale)
    box((2.1, .13, .12), (.3, -.22, .84), b.pale)
    box((2.2, .62, .07), (.28, -.0, 1.0), SLATE[2], (22, 0, 0))
    b.entrance(.42, .19, .1, .42, .6, "#35607F")
    for x in (-.2, 1.0):
        b.window(x, .2, .56, .26, .34, style="stone")
    for y in (.56, .98):
        b.window(1.32, y, .66, .24, .4, side=True, shutters="#425779", style="stone")
    # A round tower with an open bell floor.
    cyl(.5, 1.95, (-.92, .5, 1.05), "#C6C1AE", 14)
    for i in range(11):
        a = -1.9+.36*(i % 6)
        box((.2, .06, .12), (-.92+.5*math.cos(a), .5+.5*math.sin(a), .4+.24*(i % 7)), ("#B3B3A8", "#D7CDB5")[i % 2], (0, 0, math.degrees(a)+90))
    for z in (.14, 1.28, 2.02):
        cyl(.55, .08, (-.92, .5, z), b.pale, 14)
    for x, y in around(6, .4, .3):
        cyl(.055, .46, (-.92+x, .5+y, 2.28), b.pale, 7)
    cone(.17, .07, .27, (-.92, .5, 2.24), GOLD, 10)
    for k in range(3):
        cone(.64*(1-k*.31), .64*max(1-k*.31-.36, .03), .3, (-.92, .5, 2.64+.27*k), SLATE[k % 2+1], 14)
    ball(.06, (-.92, .5, 3.38), GOLD)
    b.window(-.92, -.02, 1.62, .2, .3, style="stone")
    book(-.92, -.12, .84, .66)
    # The yard: a wall, a tree, a round bed.
    for i in range(9):
        box((.27, .14, .2+.03*(i % 2)), (-1.2+.3*i, -1.28, .2), ("#C6C1AE", "#B3B3A8", "#D7CDB5")[i % 3]) if i != 4 else None
    for i in range(3):
        box((.14, .27, .2+.03*(i % 2)), (1.32, -1.1+.3*i, .2), ("#B3B3A8", "#D7CDB5", "#C6C1AE")[i % 3])
    small_tree(-.86, -.8, .1, 1.35)
    bench(.1, -.86, .5, 0, .1, b.pale)
    bench(.8, -.86, .5, 0, .1, b.pale)


def school_4():
    """The academy: brick, tall windows and a copper dome with a telescope."""
    box((2.86, 2.7, .16), (0, .06, .08), b.slate)
    b.wall("brick", (1.66, 1.5, 1.7), (.52, .5, 1.0), "brick")
    for z in (.24, 1.1, 1.88):
        box((1.76, 1.6, .075), (.52, .5, z), b.pale)

    def main():
        c.gable_roof(1.5, 1.62, .66, (0, 0, 1.9), "#B34B36", "y")
        b.tiles(0, 0, 1.86, .84, 1.6, .74, 6, 6, CLAY)
    across(main, (.52, .5))
    stepped_gable(.52, -.28, 1.9, 1.0, .78, 5, "#B34B36", depth=.2)
    book(.52, -.44, 2.3, .56)
    for x in (.02, 1.02):
        for z in (.68, 1.5):
            b.window(x, -.26, z, .28, .46, flowers=z < 1, style="brick")
    b.window(.52, -.26, 1.5, .28, .46, style="brick")
    b.arch(.52, -.28, .16, .56, .72, b.pale, .09)
    b.entrance(.52, -.31, .16, .44, .62, "#1F6F69")
    steps(.52, -.3, 3, .8)
    for y in (.2, .8):
        for z in (.68, 1.5):
            b.window(1.355, y, z, .26, .46, side=True, style="brick")
    # The observatory: a brick drum, a copper dome with a slit, a brass telescope.
    cyl(.74, 1.36, (-.78, .3, .8), "#C4543C", 18)
    for z in (.24, .86, 1.46):
        cyl(.79, .08, (-.78, .3, z), b.pale, 18)
    for a in (-2.3, -1.57, -.8, -.1):
        x, y = -.78+.75*math.cos(a), .3+.75*math.sin(a)
        box((.2, .06, .3), (x, y, 1.14), "#FFDE86", (0, 0, math.degrees(a)+90))
        box((.27, .05, .37), (x-.015*math.cos(a), y-.015*math.sin(a), 1.14), b.pale, (0, 0, math.degrees(a)+90))
    spun([(.76*math.cos(q), 1.5+.72*math.sin(q)) for q in [i*math.pi/2/7 for i in range(7)]]+[(.06, 2.22)], -.78, .3, COPPER[2], 18, False)
    for i in range(6):
        a = i*tau/6+.25
        pts = [(-.78+.775*math.cos(q)*math.cos(a), .3+.775*math.cos(q)*math.sin(a), 1.5+.735*math.sin(q)) for q in [j*math.pi/2/5 for j in range(6)]]
        for p, q in zip(pts, pts[1:]):
            beam(p, q, .035, COPPER[3])
    with b.moving("telescope", (-.78, .3, 1.75), b.UP):
        beam((-.72, .1, 1.72), (-.5, -.62, 2.42), .2, "#7A4A2A")
        beam((-.6, -.3, 2.11), (-.5, -.64, 2.44), .25, GOLD)
        beam((-.508, -.61, 2.41), (-.49, -.67, 2.47), .19, GLASS_L)
    # Steam for the workshop: a boiler with a pipe and a gas lamp.
    cyl(.16, .5, (-.2, -.78, .26), "#A8483A", 12, (0, 90, 0))
    for x in (-.38, -.02):
        cyl(.17, .04, (x, -.78, .26), GOLD, 12, (0, 90, 0))
    cyl(.045, .5, (-.36, -.78, .6), IRON, 8)
    cyl(.06, .07, (-.36, -.78, .86), GOLD, 8)
    cyl(.025, .92, (1.22, -.9, .46), IRON, 6)
    box((.15, .15, .18), (1.22, -.9, .98), "#FFDE86")
    cone(.14, .02, .12, (1.22, -.9, 1.12), IRON, 4, (0, 0, 45))
    b.shrub(-1.2, -.86, .16)


def school_5():
    """The technical institute: white wings, copper roofs, a radio mast and a glowing coil."""
    box((2.86, 2.6, .16), (0, .1, .08), b.pale)
    for x in (-.92, .92):
        box((.96, 1.7, 1.16), (x, .36, .72), WHITE)
        for z in (.18, .78, 1.32):
            box((1.04, 1.78, .06), (x, .36, z), "#E9D6AE")
        lo = [(x-.55, -.56, 1.35), (x+.55, -.56, 1.35), (x+.55, 1.28, 1.35), (x-.55, 1.28, 1.35)]
        hi = [(x-.3, -.3, 1.8), (x+.3, -.3, 1.8), (x+.3, 1.02, 1.8), (x-.3, 1.02, 1.8)]
        c.mesh(lo+hi, [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], COPPER[2])
        for k in range(3):
            f = (k+.5)/3
            box((1.1-.5*f, .05, .03), (x, -.57+.26*f, 1.35+.45*f), COPPER[k % 2+1])
        # Seams up both slopes that are seen, and a skylight along the ridge.
        for k in range(1, 4):
            u = k/4
            beam((x-.55+1.1*u, -.57, 1.36), (x-.3+.6*u, -.31, 1.81), .03, COPPER[1])
        for k in range(1, 7):
            u = k/7
            beam((x+.56, -.56+1.84*u, 1.36), (x+.31, -.3+1.32*u, 1.81), .03, COPPER[1])
        box((.34, .9, .1), (x, .36, 1.83), "#E9D6AE")
        box((.24, .8, .04), (x, .36, 1.9), "#FFDE86")
        for dx in (-.24, .24):
            for z in (.5, 1.06):
                b.window(x+dx, -.495, z, .24, .34, style="brick")
    for y in (0, .46, .9):
        for z in (.5, 1.06):
            b.window(1.405, y, z, .22, .34, side=True, flowers=z < 1, style="brick")
    # The middle hall with columns and a gold-rimmed pediment.
    box((.96, 1.3, 1.7), (0, .4, 1.0), WHITE)
    for i in range(4):
        cyl(.065, 1.0, (-.42+.28*i, -.56, .72), WHITE, 10)
        box((.17, .17, .06), (-.42+.28*i, -.56, .22), "#E9D6AE")
    box((1.16, .52, .12), (0, -.46, 1.28), "#E9D6AE")
    b.prism([(-.6, 1.34), (.6, 1.34), (0, 1.76)], -.46, .5, WHITE)
    b.prism([(-.66, 1.33), (.66, 1.33), (.66, 1.4), (0, 1.86), (-.66, 1.4)], -.44, .4, GOLD)
    b.entrance(0, -.27, .16, .44, .72, "#7A2F4B")
    steps(0, -.62, 3, 1.1)
    book(0, -.78, 1.92, .6)
    # The mast on the roof: rings of copper and a bright ball.
    cyl(.34, .3, (0, .5, 1.98), "#E9D6AE", 14)
    for k in range(4):
        cyl(.19-.02*k, .055, (0, .5, 2.2+.13*k), COPPER[1], 14)
    cyl(.06, .7, (0, .5, 2.45), IRON, 8)
    ball(.2, (0, .5, 2.92), SUN_GLOW, 2)
    for a in (.3, 2.4, 4.4):
        beam((.2*math.cos(a), .5+.2*math.sin(a), 2.95), (.42*math.cos(a), .5+.42*math.sin(a), 3.12), .03, GLOW)
        beam((.42*math.cos(a), .5+.42*math.sin(a), 3.12), (.4*math.cos(a+.3), .5+.4*math.sin(a+.3), 2.98), .03, GLOW)
    # A lattice mast to one side, with wires to the coil.
    for sx in (-1, 1):
        for sy in (-1, 1):
            beam((1.12+sx*.17, .95+sy*.17, 1.75), (1.12, .95, 3.1), .03, IRON)
    for z in (2.05, 2.4, 2.75):
        k = 1-(z-1.75)/1.35
        box((.36*k, .36*k, .025), (1.12, .95, z), IRON)
    ball(.055, (1.12, .95, 3.14), "#E8553F")
    for x, y in ((-1.2, -.95), (1.2, -.95)):
        cyl(.028, .8, (x, y, .4), IRON, 6)
        ball(.1, (x, y, .86), "#FFF0B8")


def school_6():
    """The laboratory: a glass hall, a round lecture room, a dish that listens to the sky."""
    soft_box((2.9, 2.9, .1), (0, 0, .05), "#D9D5CA", .03)
    soft_box((.9, .62, .05), (-.86, -1.02, .12), "#8CC752", .02)
    small_tree(-1.06, -1.0, .13, 1.1)
    # The hall: two decks of glass, the upper one sliding out.
    soft_box((1.5, 1.5, .86), (.6, .52, .53), WHITE, .03)
    pane(.6, -.245, .52, 1.32, .66, lines=4)
    pane(1.36, .52, .52, 1.3, .66, side=True, lines=4)
    soft_box((1.7, 1.42, .74), (.42, .42, 1.36), CEDAR[0], .025)
    pane(.42, -.3, 1.36, 1.4, .52, lines=5)
    pane(1.28, .42, 1.36, 1.1, .52, side=True, lines=3)
    soft_box((1.8, 1.52, .08), (.42, .42, 1.77), WHITE, .02)
    for x in (.0, .72):
        solar(x, .74, 1.8, .62, .46)
    hedge_box(.42, -.2, 1.81, 1.5, .16)
    # The round room.
    spun([(.66, .1), (.7, .5), (.68, .95), (.6, 1.06)], -.8, .3, WHITE, 24)
    for i in range(14):
        a = -2.9+i*.22
        box((.05, .03, .56), (-.8+.705*math.cos(a), .3+.705*math.sin(a), .54), CEDAR[i % 2], (0, 0, math.degrees(a)+90))
    cyl(.6, .05, (-.8, .3, 1.08), "leaf", 22)
    # The dish.
    cyl(.05, .4, (-.8, .3, 1.26), IRON, 8)
    with b.moving("dish", (-.8, .3, 1.45), b.UP):
        before = set(b.parts())
        spun([(.05, 0), (.2, .04), (.38, .13), (.54, .28), (.56, .3), (.52, .3), (.36, .16), (.18, .07), (.04, .035)], 0, 0, WHITE, 22)
        for a in (.3, 2.4, 4.5):
            beam((.46*math.cos(a), .46*math.sin(a), .27), (0, 0, .5), .025, IRON)
        ball(.06, (0, 0, .5), "#E8724C")
        r = b.Matrix.Translation((-.8, .28, 1.48)) @ b.Matrix.Rotation(math.radians(52), 4, "X") @ b.Matrix.Rotation(math.radians(20), 4, "Y")
        b.bpy.context.view_layer.update()
        for o in later(before):
            o.matrix_world = r @ o.matrix_world
    b.arch(.18, -.275, .1, .44, .58, WHITE, .08)
    b.arch(.18, -.32, .1, .34, .48, "#E8724C", .03)
    book(.98, -.98, .5, .74)
    cyl(.05, .32, (.98, -.95, .2), IRON, 8)
    cyl(.24, .05, (.98, -.95, .12), WHITE, 14)
    for i in range(3):
        box((.42, .2, .03), (.18, -.5-.26*i, .115), WHITE)


def school_7():
    """The research spire: two white pages open to the sky, an atom of light between them."""
    spun(((1.44, 0), (1.46, .05), (1.36, .12)), 0, 0, SHELL_D, 30)
    halo(0, 0, .14, 1.26, .045, GLOW, n=30)
    for a in (.6, 2.5, 3.9, 5.6):
        soft_box((.42, .3, .05), (1.02*math.cos(a), 1.02*math.sin(a), .15), "#8CC752", .02, (0, 0, math.degrees(a)+90))
    small_tree(1.02*math.cos(2.5), 1.02*math.sin(2.5), .16, 1.0)
    small_tree(1.02*math.cos(.6), 1.02*math.sin(.6), .16, .85)
    # The hall underneath.
    spun(((.92, .12), (.98, .4), (.9, .66), (.62, .84), (.3, .92)), 0, .1, SHELL, 26)
    spun(((.985, .34), (.965, .52)), 0, .1, GLASS, 26)
    halo(0, .1, .62, .96, .035, SUN_GLOW)
    b.arch(0, -.8, .12, .46, .5, SHELL_D, .3)
    b.arch(0, -.96, .12, .34, .4, GLOW, .03)
    # The two pages: tall curved wings, opened towards the camera.
    before = set(b.parts())
    for s in (-1, 1):
        # One sheet with thickness.
        pts = [((s*(.1+.6*(j/8)**1.5)), .36, .74+2.1*j/8) for j in range(9)]
        out = [((s*(.1+.6*(j/8)**1.5+.52+.22*math.sin(j/8*2.7))), -.18-.12*j/8, .74+2.1*j/8+.14*j/8) for j in range(9)]
        d = .07
        verts = pts+out+[(x, y+d, z) for x, y, z in pts]+[(x, y+d, z) for x, y, z in out]
        faces = []
        for j in range(8):
            faces += [(j, 9+j, 10+j, j+1), (18+j, 19+j, 28+j, 27+j), (j, j+1, 19+j, 18+j), (9+j, 27+j, 28+j, 10+j)]
        faces += [(0, 18, 27, 9), (8, 17, 35, 26)]
        if s < 0:
            faces = [tuple(reversed(f)) for f in faces]
        c.mesh(verts, faces, SHELL)
        # Lines of light, like writing.
        for j in range(2, 8):
            p, q = pts[j], out[j]
            a = [p[i]+(q[i]-p[i])*.18 for i in range(3)]
            e = [p[i]+(q[i]-p[i])*(.82 if j % 2 else .62) for i in range(3)]
            beam((a[0], a[1]-.012, a[2]), (e[0], e[1]-.012, e[2]), .045, GLOW if j % 3 else SUN_GLOW)
    beam((0, .36, .8), (0, .36, 1.5), .1, SHELL_D)
    b.turn(later(before), math.radians(42))
    # The atom.
    ball(.2, (0, -.02, 2.42), SUN_GLOW, 2)
    with b.moving("atom", (0, -.02, 2.42), b.UP):
        for k in range(3):
            t = k*math.pi/3
            pts = []
            for i in range(15):
                a = i*tau/14
                u, w = .46*math.cos(a), .17*math.sin(a)
                pts.append((u*math.cos(t)-w*math.sin(t), -.02+.24*math.sin(a), 2.42+u*math.sin(t)+w*math.cos(t)))
            for p, q in zip(pts, pts[1:]):
                beam(p, q, .03, GLOW)
            ball(.055, pts[3*k+1], WHITE)


# ---- The store, two by two -------------------------------------------------------------------

def barn_1():
    """A straw granary on legs, out of reach of mice."""
    cyl(.86, .04, (0, 0, .02), "#C7AE82", 16)
    for x, y in around(6, .52, .5):
        cyl(.055, .56, (x, y+.05, .3), b.wood, 7)
        cyl(.12, .045, (x, y+.05, .5), b.stone, 8)
    cyl(.7, .07, (0, .05, .6), b.light, 14)
    cone(.58, .7, .62, (0, .05, .94), "#D9A860", 14)
    for z, r in ((.72, .615), (.92, .655), (1.12, .695)):
        cyl(r+.012, .045, (0, .05, z), "#A8783F", 14)
    box((.34, .1, .36), (-.12, -.6, .94), "#7A4A2A", (-8, 0, 0))
    box((.27, .1, .29), (-.12, -.625, .94), "#C98F54", (-8, 0, 0))
    before = set(b.parts())
    straw_cone(0, .05, 1.24, .92, .74, 3)
    # A ladder and the stores below.
    for s in (-1, 1):
        beam((-.12+s*.12, -1.02, .02), (-.12+s*.12, -.68, .72), .04, b.light)
    for i in range(4):
        t = (i+.5)/4
        box((.26, .04, .035), (-.12, -1.02+.34*t, .02+.7*t), b.light)
    crate(.6, -.6, 0, .32, turn=14)
    for x, y in ((.88, -.24), (-.62, -.62)):
        cone(.11, .15, .22, (x, y, .11), "#C98F4C", 9)
        ball(.12, (x, y, .22), "#E6C24A", scale=(1, 1, .5))


def barn_2():
    """The log barn: a broad roof that bends, a hay door, a cart at the gate."""
    box((1.72, 1.6, .1), (0, .12, .05), b.slate)
    logs(1.34, 1.24, .1, 5, .082)
    for o in b.parts():
        if o.location.z > .1:
            o.location.y += .16
    # A bent (gambrel) roof with the hay loft in front.
    for y0 in (0,):
        prof = [(-.9, .86), (-.68, 1.42), (0, 1.8), (.68, 1.42), (.9, .86)]
        b.prism([(-.7, .84), (.7, .84), (.62, 1.36), (0, 1.68), (-.62, 1.36)], .16, 1.24, LOG)
        for (x0, z0), (x1, z1) in zip(prof, prof[1:]):
            n = 3
            for i in range(n):
                a, e = i/n, (i+1)/n
                xm, zm = x0+(x1-x0)*(a+e)/2, z0+(z1-z0)*(a+e)/2
                ln = math.hypot(x1-x0, z1-z0)/n
                for j in range(5):
                    box((ln+.03, .34, .07), (xm, -.56+.36*j, zm+.05), SHINGLE[(i*2+j*3+(x0 > -.5)) % 4], (0, -math.degrees(math.atan2(z1-z0, x1-x0)), 0))
        cyl(.075, 1.84, (0, .16, 1.88), SHINGLE[0], 8, (90, 0, 0))
    b.arch(0, -.5, .1, .84, .8, "#6E4826", .06)
    for s in (-1, 1):
        box((.36, .05, .66), (s*.2, -.55, .45), "#C77B3E")
        beam((s*.36, -.58, .16), (s*.05, -.58, .74), .05, LOG_E)
    b.arch(0, -.47, 1.06, .42, .4, "#6E4826", .05)
    ball(.17, (0, -.52, 1.16), "#E6C24A", scale=(1.15, .7, .6))
    beam((0, -.4, 1.62), (0, -.98, 1.62), .07, b.light)
    cyl(.015, .34, (0, -.9, 1.44), WATTLE_D, 5)
    crate(0, -.9, 1.02, .22)
    # The cart.
    box((.5, .34, .1), (.72, -.72, .26), "#C98F54")
    for y in (-.92, -.52):
        cyl(.17, .045, (.72, y, .18), b.dark, 12, (90, 0, 0))
        cyl(.1, .055, (.72, y, .18), LOG_E, 10, (90, 0, 0))
    sack(.62, -.72, .3, .9)
    sack(.84, -.7, .3, .8, "#D7B274")
    crate(-.78, -.74, 0, .28, turn=-12)


def barn_3():
    """The stone store: a long hall on arches with a hoist tower."""
    box((1.9, 1.86, .12), (0, .02, .06), b.slate)
    b.wall("stone", (1.1, 1.6, 1.1), (.36, .1, .66), "stone")
    b.tiles(.36, .1, 1.18, .62, 1.74, .62, 4, 7, SLATE)
    c.gable_roof(1.1, 1.6, .54, (.36, .1, 1.2), "#A69F92", "y")
    for y in (-.34, .16, .62):
        b.arch(0, 0, 0, .01, .01, b.pale, .01)
        box((.06, .34, .54), (.92, y, .42), "#6E4826")
        box((.08, .42, .08), (.925, y, .72), b.pale)
        crate(.98, y, .12, .2) if y > -.2 else sack(1.0, y, .12, .8)
    b.arch(.36, -.71, .12, .6, .66, b.pale, .06)
    b.arch(.36, -.74, .12, .48, .57, "#35607F", .04)
    cyl(.13, .05, (.36, -.72, 1.34), b.pale, 12, (90, 0, 0))
    # The hoist tower.
    b.wall("stone", (.62, .7, 1.9), (-.56, .3, 1.07), "stone")
    for z in (.2, 1.24, 2.02):
        box((.72, .8, .08), (-.56, .3, z), b.pale)
    for k in range(3):
        cone(.55*(1-k*.32), .55*max(1-k*.32-.36, .03), .28, (-.56, .3, 2.2+.24*k), SLATE[k % 2+1], 4, (0, 0, 45))
    ball(.05, (-.56, .3, 2.86), GOLD)
    b.arch(-.56, -.07, 1.36, .34, .44, "#6E4826", .05)
    beam((-.56, .1, 1.94), (-.56, -.56, 1.94), .08, b.light)
    cyl(.05, .1, (-.56, -.5, 1.9), IRON, 8, (0, 90, 0))
    cyl(.016, .72, (-.56, -.5, 1.5), WATTLE_D, 5)
    with b.moving("load", (-.56, -.5, 1.9), b.ACROSS):
        crate(-.56, -.5, .92, .28)
    b.barrel(-.86, -.62, .13, .1)
    b.barrel(-.6, -.82, .13, .1)
    crate(-.28, -.72, .1, .24, turn=10)


def silo(x, y, r, h, body, cap, bands, top=.3, n=16, z=.1):
    cyl(r, h, (x, y, z+h/2), body, n)
    for k in range(bands):
        cyl(r*1.035, .045, (x, y, z+h*(k+.5)/bands), cap, n)
    cone(r*1.08, r*.16, top, (x, y, z+h+top/2), cap, n)
    cyl(r*.16, .1, (x, y, z+h+top+.02), cap, 8)


def barn_4():
    """The depot: a brick warehouse, two iron silos and a wagon on rails."""
    box((1.92, 1.92, .1), (0, 0, .05), b.slate)
    b.wall("brick", (1.06, 1.24, 1.5), (-.36, .28, .85), "brick")
    for z in (.16, .9, 1.62):
        box((1.14, 1.32, .06), (-.36, .28, z), b.pale)
    b.tiles(-.36, .28, 1.6, .56, 1.12, .5, 4, 5, CLAY)
    stepped_gable(-.36, -.33, 1.62, 1.14, .72, 4, "#B34B36")
    stepped_gable(-.36, .9, 1.62, 1.14, .72, 4, "#A84431")
    b.arch(-.36, -.35, .1, .62, .64, b.pale, .06)
    b.arch(-.36, -.385, .1, .5, .55, "#1F6F69", .04)
    b.arch(-.36, -.35, 1.02, .4, .46, b.pale, .06)
    b.arch(-.36, -.385, 1.02, .3, .38, "#FFDE86", .04)
    for y in (.05, .52):
        b.window(.175, y, 1.24, .22, .34, side=True, style="brick")
    silo(.6, .52, .3, 1.76, "#AEB9C1", "#7F8C96", 5)
    silo(.6, -.08, .25, 1.32, "#BCC6CD", "#7F8C96", 4, .26)
    beam((.6, .5, 2.02), (.1, .3, 2.2), .08, IRON)
    # Rails, sleepers and a wagon with crates.
    for i in range(8):
        box((.09, .36, .03), (-.86+.25*i, -.74, .115), b.dark)
    for y in (-.85, -.63):
        box((1.9, .035, .05), (0, y, .14), "#8E99A3")
    box((.72, .34, .2), (-.36+.7, -.74, .34), "#2F7F76")
    for x in (.12, .56):
        for y in (-.92, -.56):
            cyl(.085, .04, (x, y, .22), IRON, 10, (90, 0, 0))
    crate(.18, -.74, .44, .24, turn=6)
    crate(.46, -.74, .44, .2)
    sack(-.72, -.6, .1, .8)


def barn_5():
    """The cold store: three white silos in a row, copper caps, a covered belt."""
    box((1.92, 1.92, .12), (0, 0, .06), b.pale)
    box((1.24, .84, .92), (-.26, -.18, .58), WHITE)
    for z in (.16, 1.04):
        box((1.32, .92, .07), (-.26, -.18, z), "#E9D6AE")
    lo = [(-.93, -.65, 1.07), (.41, -.65, 1.07), (.41, .29, 1.07), (-.93, .29, 1.07)]
    hi = [(-.7, -.44, 1.36), (.18, -.44, 1.36), (.18, .08, 1.36), (-.7, .08, 1.36)]
    c.mesh(lo+hi, [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], COPPER[2])
    box((.92, .56, .04), (-.26, -.18, 1.38), GOLD)
    b.arch(-.5, -.61, .12, .52, .62, "#E9D6AE", .06)
    for i in range(6):
        box((.42, .03, .075), (-.5, -.65, .17+.09*i), ("#C5D3D8", "#A9BBC2")[i % 2])
    for x in (.0, .24):
        b.window(x, -.605, .62, .16, .34, style="brick")
    crate(-.14, -.86, .12, .22, turn=8)
    crate(-.88, -.84, .12, .2, turn=-10)
    for i, (x, y, r, h) in enumerate(((-.58, .6, .32, 1.7), (.04, .6, .32, 1.94), (.66, .56, .32, 1.7))):
        cyl(r, h, (x, y, .12+h/2), WHITE, 18)
        for k in range(3):
            cyl(r*1.03, .05, (x, y, .4+k*.5), "#E9D6AE", 18)
        spun([(r*1.08*math.cos(q), .12+h+.3*math.sin(q)) for q in [j*math.pi/2/5 for j in range(5)]]+[(.04, .12+h+.31)], x, y, COPPER[1+i % 2], 18, False)
        ball(.05, (x, y, .12+h+.35), GOLD)
    # The belt climbs from the loading dock to the middle silo.
    beam((.78, -.72, .34), (.2, .42, 1.96), .2, "#C9D3D6")
    for t in (.12, .36, .6, .84):
        p = (.78-.58*t, -.72+1.14*t, .34+1.62*t)
        beam((p[0], p[1], .1), p, .035, IRON)
    box((.4, .4, .3), (.78, -.72, .26), "#D8543B")
    crate(.78, -.72, .41, .2)


def barn_6():
    """The green store: bright boxes on a rack, a glass silo with a garden, sun panels."""
    soft_box((1.92, 1.92, .1), (0, 0, .05), "#D9D5CA", .03)
    # The rack.
    for x in (-.86, -.2, .46):
        for y in (-.42, .42):
            cyl(.035, 1.72, (x, y, .94), IRON, 6)
    cols = ("#E8724C", "#F2C14E", "#5BA9CF", "#7DBB4E", "#F7F2E4", "#E8724C")
    for k in range(3):
        z = .12+.55*k
        box((1.42, .92, .04), (-.2, 0, z), "#8E99A3")
        for i, x in enumerate((-.53, .13)):
            if (k, i) == (2, 1):
                continue
            col = cols[(k*2+i) % 6]
            soft_box((.58, .8, .44), (x, 0, z+.25), col, .02)
            for j in range(4):
                box((.03, .02, .38), (x-.2+.135*j, -.405, z+.25), WHITE)
            box((.02, .5, .3), (x+.295, 0, z+.25), WHITE) if i else None
    soft_box((1.56, 1.04, .07), (-.2, 0, 1.82), WHITE, .02)
    solar(-.55, .06, 1.84, .6, .5)
    solar(.14, .06, 1.84, .6, .5)
    crate(.13, -.12, 1.26, .3)
    # The arm that brings the boxes.
    cyl(.13, .1, (-.3, -.76, .15), "#F2C14E", 10)
    with b.moving("arm", (-.3, -.76, .2), b.UP):
        beam((-.3, -.76, .2), (-.12, -.74, .74), .09, "#F2C14E")
        beam((-.12, -.74, .74), (.24, -.7, .62), .07, "#F2C14E")
        ball(.065, (-.12, -.74, .74), IRON)
        crate(.26, -.7, .34, .22)
    # A silo of glass, full of grain, trees on top.
    cyl(.3, 1.34, (.74, .42, .77), GLASS_L, 18)
    cyl(.255, .86, (.74, .42, .56), "#EBC457", 14)
    for a in range(9):
        q = a*tau/9
        cyl(.018, 1.34, (.74+.305*math.cos(q), .42+.305*math.sin(q), .77), WHITE, 5)
    cyl(.34, .08, (.74, .42, 1.47), WHITE, 18)
    small_tree(.74, .42, 1.5, .95)
    hedge_box(.72, -.62, .1, .34, .18)


def barn_7():
    """The sky store: bowls of goods floating round a stem of light."""
    spun(((.94, 0), (.96, .05), (.86, .11)), 0, 0, SHELL_D, 26)
    halo(0, 0, .13, .74, .035, GLOW)
    spun(((.34, .1), (.2, .3), (.13, .6), (.1, 1.4), (.12, 2.0), (.2, 2.14)), 0, .06, SHELL, 14)
    for z in (.5, 1.1, 1.72):
        cyl(.15, .1, (0, .06, z), GLOW, 14)
    for k, (z, r, turn) in enumerate(((.42, .78, .1), (1.02, .66, .6), (1.6, .52, 1.1))):
        spun(((r*.3, z), (r*.82, z+.06), (r, z+.17), (r*.94, z+.17), (r*.76, z+.1), (.12, z+.08)), 0, .06, SHELL, 24)
        halo(0, .06, z+.17, r*1.02, .03, SUN_GLOW if k % 2 else GLOW)
        n = (6, 5, 4)[k]
        for i in range(n):
            a = i*tau/n+turn
            x, y = r*.6*math.cos(a), .06+r*.6*math.sin(a)
            col, trim = (("#F2C14E", "#D99A2B"), ("#7DBB4E", "#4F8F36"), ("#E8724C", "#B94E30"), ("#5BA9CF", "#2F7BA5"))[(i+k) % 4]
            crate(x, y, z+.1, .23-.02*k, col, trim, math.degrees(a))
    spun(((.2, 2.12), (.36, 2.2), (.3, 2.32), (.1, 2.4)), 0, .06, SHELL, 18)
    ball(.07, (0, .06, 2.46), GLOW)
    # Two carriers bring more.
    with b.moving("drone", (0, .06, 1.4), b.UP):
        for x, y, z in ((.74, -.62, 1.3), (-.78, -.4, 1.86)):
            crate(x, y, z-.26, .19, "#D9A25F", "#A5713C", 20)
            ball(.1, (x, y, z), SHELL, scale=(1.2, 1.2, .5))
            for dx, dy in ((-.13, -.13), (.13, -.13), (-.13, .13), (.13, .13)):
                cyl(.075, .015, (x+dx, y+dy, z+.05), GLASS_L, 9)
    b.arch(-.3, -.72, .1, .3, .34, GLOW, .06)
    hedge_box(.62, -.6, .1, .3, .16)


# ---- Fences, one for each age ----------------------------------------------------------------

def fence(age, r, gap=(-.32, .1), h=.32):
    """A fence round a plot of half-width r, with a gate in the front between the two x of `gap`."""
    runs = [((-r, r), (r, r)), ((r, r), (r, -r)), ((-r, -r), (gap[0], -r)), ((gap[1], -r), (r, -r)), ((-r, r), (-r, -r))]
    for (x0, y0), (x1, y1) in runs:
        length = math.hypot(x1-x0, y1-y0)
        flat = abs(y1-y0) < 1e-6
        n = max(1, round(length/{1: .3, 2: .46, 3: .3, 4: .2, 5: .2, 6: .5, 7: .62}[age]))
        at = lambda t: (x0+(x1-x0)*t, y0+(y1-y0)*t)
        size = lambda a, d, v: (a, d, v) if flat else (d, a, v)
        mid = at(.5)
        if age == 1:
            for i in range(n+1):
                cyl(.03, h+.04*(i % 2), (*at(i/n), (h+.04*(i % 2))/2), b.wood, 5)
            for k, z in enumerate((.09, .17, .25)):
                box(size(length, .05, .055), (*mid, z), (WATTLE, WATTLE_D)[k % 2])
        elif age == 2:
            for i in range(n+1):
                box((.07, .07, h+.04), (*at(i/n), (h+.04)/2), b.wood)
            for z in (.13, .26):
                box(size(length, .035, .06), (*mid, z), b.light)
        elif age == 3:
            for i in range(n):
                box(size(length/n*.95, .13, .2+.035*(i % 2)), (*at((i+.5)/n), .11), ("#C6C1AE", "#B3B3A8", "#D7CDB5")[i % 3])
        elif age == 4:
            box(size(length+.08, .11, .1), (*mid, .05), "#B34B36")
            for i in range(n+1):
                cyl(.014, h-.06, (*at(i/n), .1+(h-.06)/2), IRON, 5)
            box(size(length, .03, .03), (*mid, h-.02), IRON)
        elif age == 5:
            for i in range(n):
                box(size(.09, .03, h-.04), (*at((i+.5)/n), (h-.04)/2+.02), WHITE)
            for z in (.1, .22):
                box(size(length, .02, .04), (*mid, z), "#E9D6AE")
            for t in (0, 1):
                box((.08, .08, h+.03), (*at(t), (h+.03)/2), WHITE)
                ball(.045, (*at(t), h+.06), GOLD)
        elif age == 6:
            for i in range(n+1):
                box((.05, .05, h), (*at(i/n), h/2), WHITE)
            for k, z in enumerate((.08, .16, .24)):
                box(size(length, .025, .055), (*mid, z), CEDAR[k % 2])
        else:
            for i in range(n+1):
                cyl(.035, h-.02, (*at(i/n), h/2), SHELL, 8)
                ball(.045, (*at(i/n), h), GLOW)
            for z in (.13, .24):
                box(size(length, .018, .022), (*mid, z), GLOW)


def hen(x, y, z, s=1., col="#FFF6E2"):
    """The sign of the hen house."""
    ball(.2*s, (x, y, z+.2*s), col, scale=(1.15, .72, .95))
    ball(.115*s, (x-.17*s, y-.01, z+.37*s), col)
    cone(.05*s, .004, .1*s, (x-.3*s, y-.01, z+.36*s), "#F0A02C", 5, (0, -90, 0))
    for i in range(3):
        ball(.04*s, (x+(-.21+.05*i)*s, y-.01, z+(.47+.012*(i == 1))*s), "#D8402F")
    for k in range(3):
        ball(.09*s, (x+(.2+.035*k)*s, y, z+(.27+.07*k)*s), (col, "#E9C79A")[k % 2], scale=(.7, .5, 1.15))


def egg(x, y, z, r, col=WHITE):
    return spun([(r*math.sin(q), z+r*1.28*(1-math.cos(q))*(1 if q < math.pi/2 else 1.0)) for q in [max(.12, i*math.pi/9) for i in range(9)]]+[(r*.1, z+r*2.55)], x, y, col, 14)


def wool(x, y, z, r, col="#F6EEDF"):
    ball(r, (x, y, z), col, 2)
    for k, t in enumerate((-.6, 0, .6)):
        halo(x, y, z+r*math.sin(t), r*math.cos(t)*1.0, r*.07, ("#D9CBB4", "#E8553F", "#D9CBB4")[k], 1, 14)


def churn(x, y, z=0, s=1., col="#C3CCD2"):
    cyl(.1*s, .24*s, (x, y, z+.12*s), col, 10)
    cone(.1*s, .055*s, .08*s, (x, y, z+.28*s), col, 10)
    cyl(.075*s, .05*s, (x, y, z+.34*s), "#8E9BA5", 10)


def bottle(x, y, z, s=1.):
    """The sign of the dairy."""
    cyl(.16*s, .34*s, (x, y, z+.17*s), WHITE, 12)
    cone(.16*s, .08*s, .14*s, (x, y, z+.41*s), WHITE, 12)
    cyl(.075*s, .09*s, (x, y, z+.52*s), WHITE, 12)
    cyl(.095*s, .06*s, (x, y, z+.58*s), "#4AA5DA", 12)
    cyl(.165*s, .12*s, (x, y, z+.17*s), "#8CCBEA", 12)


def trough(x, y, w=.6, col=LOG, fill="water", side=False):
    s = (lambda a, d: (d, a)) if side else (lambda a, d: (a, d))
    box((*s(w, .22), .13), (x, y, .09), col)
    box((*s(w-.07, .15), .03), (x, y, .15), fill)


def yard(age, r):
    col = {1: "#C9AE7C", 2: "#C2A473", 3: "#BFB393", 4: "#B9A98C", 5: "#CFC6A8", 6: "#A9D06F", 7: "#B6E08A"}[age]
    box((2*r, 2*r, .03), (0, 0, .012), col)


# ---- Hens, two by two: the yard is in front on the right -------------------------------------------

def coop(age):
    yard(age, .92)
    fence(age, .92, (-.72, -.3))
    if age == 1:
        cyl(.36, .34, (-.45, .42, .18), WATTLE, 12)
        for z in (.12, .26):
            cyl(.375, .035, (-.45, .42, z), "#A8783F", 12)
        b.arch(-.45, .06, .03, .26, .27, "#5B3A1E", .05)
        straw_cone(-.45, .42, .32, .56, .62, 3, 12)
        for i, x in enumerate((.2, .56)):
            cone(.13, .19, .13, (x, .62, .08), ("#C98F4C", "#B57C42")[i], 10)
            cone(.15, .17, .05, (x, .62, .15), HAY[1], 10)
            for k in range(3):
                ball(.055, (x-.06+.06*k, .6+.03*(k % 2), .2), WHITE, scale=(1, 1, 1.25))
        hen(-.45, .42, .98, .62)
    elif age == 2:
        for x in (-.75, -.15):
            for y in (.2, .72):
                cyl(.045, .36, (x, y, .18), b.wood, 6)
        box((.74, .66, .4), (-.45, .46, .54), LOG)
        for k in range(4):
            box((.76, .68, .02), (-.45, .46, .4+.1*k), LOG_D)
        b.arch(-.45, .125, .36, .28, .3, "#5B3A1E", .03)
        b.tiles(-.45, .46, .72, .52, .84, .62, 4, 5, SHINGLE)
        c.gable_roof(.74, .66, .5, (-.45, .46, .74), LOG, "y")
        beam((-.45, .1, .36), (-.45, -.5, .04), .2, b.light)
        for i in range(4):
            box((.24, .03, .03), (-.45, .02-.13*i, .35-.075*i), b.wood)
        hen(-.45, .32, 1.36, .66)
        for i in range(3):
            crate(.12+.3*i, .7, 0, .24)
            ball(.07, (.12+.3*i, .68, .27), WHITE, scale=(1.2, 1, .9))
    elif age == 3:
        cyl(.46, 1.0, (-.42, .4, .5), "#C6C1AE", 12)
        for i in range(14):
            a = -2.6+.42*(i % 7)
            box((.18, .05, .11), (-.42+.46*math.cos(a), .4+.46*math.sin(a), .14+.13*(i//2)), ("#B3B3A8", "#D7CDB5")[i % 2], (0, 0, math.degrees(a)+90))
        cyl(.5, .07, (-.42, .4, .72), b.pale, 12)
        for a in (-2.2, -1.57, -.95, -.35):
            x, y = -.42+.47*math.cos(a), .4+.47*math.sin(a)
            box((.13, .05, .13), (x, y, .87), "#4B3426", (0, 0, math.degrees(a)+90))
        b.arch(-.42, -.06, .02, .27, .33, "#4B3426", .05)
        for k in range(3):
            cone(.62*(1-k*.31), .62*max(1-k*.31-.36, .04), .25, (-.42, .4, 1.1+.22*k), SLATE[k % 2+1], 12)
        hen(-.42, .4, 1.66, .62)
        box((.84, .36, .28), (.42, .68, .14), "#D7CDB5")
        box((.92, .46, .05), (.42, .66, .32), SLATE[2], (12, 0, 0))
        for i in range(3):
            box((.18, .03, .15), (.16+.26*i, .49, .15), "#4B3426")
    elif age == 4:
        b.wall("brick", (.8, .66, .72), (-.45, .5, .36), "brick")
        stepped_gable(-.45, .17, .72, .84, .46, 3, "#B34B36", depth=.1)
        b.tiles(-.45, .5, .72, .46, .62, .42, 4, 4, CLAY)
        b.arch(-.45, .13, .02, .28, .32, "#4B3426", .06)
        cyl(.1, .04, (-.45, .12, .62), "#FFDE86", 10, (90, 0, 0))
        egg(.42, .58, .08, .27, "#C5563C")
        halo(.42, .58, .38, .275, .03, GOLD, 1)
        cyl(.055, .5, (.42, .66, .92), IRON, 8)
        cyl(.075, .06, (.42, .66, 1.18), GOLD, 8)
        beam((.18, .58, .4), (-.08, .55, .4), .07, IRON)
        ball(.075, (.42, .315, .42), "#FFD98A")
        hen(-.45, .3, 1.2, .62)
    elif age == 5:
        box((.94, .72, .62), (-.38, .5, .33), WHITE)
        for z in (.06, .62):
            box((1.0, .78, .05), (-.38, .5, z), "#E9D6AE")
        pts = [(-.38+.52*math.cos(q), .64+.4*math.sin(q)) for q in [i*math.pi/8 for i in range(9)]]
        b.prism(pts, .5, .83, COPPER[2])  # ends before the ribs: not in their plane, nor in their shade
        for y in (.12, .5, .88):
            b.prism([(-.38+.545*math.cos(q), .64+.425*math.sin(q)) for q in [i*math.pi/8 for i in range(9)]], y, .04, COPPER[3])
        b.arch(-.6, .125, .03, .25, .34, "#7A4A2A", .04)
        b.window(-.2, .135, .36, .2, .22, style="brick")
        cyl(.03, .82, (.55, .62, .41), IRON, 6)
        egg(.55, .6, .78, .25, "#FFF1CB")
        for i in range(8):
            a = i*tau/8
            ball(.035, (.55+.29*math.cos(a), .43, 1.1+.36*math.sin(a)), "#FFD65A")
        hen(-.38, .3, 1.04, .62)
    elif age == 6:
        for x in (-.8, .08):
            cyl(.03, .34, (x, .2, .17), IRON, 6)
        soft_box((1.1, .74, .52), (-.36, .5, .5), CEDAR[0], .02)
        for i in range(7):
            box((.022, .012, .5), (-.84+.16*i, .127, .5), CEDAR[1])
        pane(-.12, .13, .52, .44, .32, lines=2)
        b.arch(-.62, .12, .27, .24, .3, "#4B3426", .03)
        beam((-.62, .1, .27), (-.62, -.4, .04), .18, WHITE)
        soft_box((1.24, .88, .07), (-.36, .48, .8), WHITE, .02)
        for i in range(9):
            ball(.09, (-.86+.125*i, .28, .87), ("leaf", "leaf_light", "hedge")[i % 3])
        solar(-.36, .66, .8, .8, .4)
        for i in range(4):
            cyl(.1, .12, (.42, .75, .08+.13*i), GLASS_L if i % 2 else WHITE, 12)
        for i in range(3):
            ball(.055, (.36+.06*i, .7, .62), WHITE, scale=(1, 1, 1.2))
        hen(-.72, .28, .9, .56)
    else:
        spun(((.42, .03), (.4, .09), (.16, .14), (.12, .3)), -.4, .42, SHELL, 14)
        egg(-.4, .42, .26, .46, SHELL)
        halo(-.4, .42, .74, .5, .035, GLOW)
        ball(.24, (-.32, .13, .82), GLASS, 2, scale=(1, .5, 1))
        ball(.17, (-.32, .07, .84), GLASS_L, 2, scale=(1, .4, 1))
        b.arch(-.5, -.0, .3, .24, .26, GLOW, .06)
        beam((-.5, -.02, .3), (-.5, -.5, .04), .17, SHELL_D)
        hen(-.4, .42, 1.42, .52)
        for i in range(3):
            x = .22+.3*i
            cyl(.1, .05, (x, .72, .05), SHELL_D, 10)
            ball(.075, (x, .72, .2+.05*(i % 2)), "#FFF1CB", scale=(1, 1, 1.25))
            halo(x, .72, .2+.05*(i % 2), .11, .012, GLOW)


# ---- Sheep and cows, three by three: the yard is the whole front -------------------------------------

def shed_posts(xs, y, h, col, r=.05):
    for x in xs:
        cyl(r, h, (x, y, h/2), col, 7)


def sheep_pen(age):
    yard(age, 1.42)
    fence(age, 1.4, (-.5, .1), .36)
    if age == 1:
        shed_posts((-1.15, -.4, .35, 1.1), .42, .72, b.wood)
        shed_posts((-1.15, -.4, .35, 1.1), 1.2, .42, b.wood)
        for k in range(4):
            box((2.6, .36, .1), (0, .36+.28*k, .84-.12*k), STRAW[(k+1) % 4], (23, 0, 0))
        for i in range(13):
            cone(.06, .015, .16, (-1.22+.2*i, .19, .78), STRAW[i % 3], 4)
        for i in range(4):
            ball(.17, (-.9+.28*i, .95, .15), ("#FFF8EA", "#EFE4D0")[i % 2])
        cyl(.05, 1.3, (1.12, .2, .65), b.wood, 7)
        wool(1.12, .12, 1.36, .24)
    elif age == 2:
        box((2.5, .92, .1), (0, .86, .05), b.slate)

        def body():
            logs(.72, 2.1, .1, 4, .078)
            b.tiles(0, 0, .62, .66, 2.5, .56, 4, 9, SHINGLE)
            c.gable_roof(.72, 2.1, .46, (0, 0, .66), LOG, "y")
        across(body, (0, .86))
        for x in (-.7, .7):
            b.arch(x, .46, .1, .46, .44, "#5B3A1E", .05)
        for i in range(3):
            soft_box((.34, .26, .22), (-.24+.26*i, .28, .14+.2*(i == 1)), ("#F6EEDF", "#EADFC9", "#FFF8EA")[i], .05)
        cyl(.045, 1.7, (1.2, .3, .85), b.wood, 7)
        wool(1.2, .26, 1.78, .27)
    elif age == 3:
        b.wall("stone", (1.7, .86, .62), (.42, .88, .33), "stone")

        def roof():
            c.gable_roof(.86, 1.7, .48, (0, 0, .64), "#A69F92", "y")
            b.tiles(0, 0, .6, .56, 1.9, .54, 4, 7, SLATE)
        across(roof, (.42, .88))
        for x in (0, .5, 1.0):
            b.arch(x, .43, .02, .34, .44, "#4B3426", .05)
            b.arch(x, .42, .02, .42, .5, b.pale, .02)
            b.arch(x, .405, .02, .32, .42, "#4B3426", .03)
        cyl(.5, .86, (-.86, .82, .43), "#C6C1AE", 14)
        cyl(.55, .07, (-.86, .82, .86), b.pale, 14)
        for k in range(3):
            cone(.66*(1-k*.31), .66*max(1-k*.31-.36, .04), .26, (-.86, .82, 1.0+.23*k), SLATE[k % 2+1], 14)
        b.arch(-.86, .3, .02, .3, .42, "#35607F", .05)
        wool(-.86, .82, 1.82, .25)
    elif age == 4:
        b.wall("brick", (2.5, .96, .82), (0, .88, .42), "brick")
        box((2.6, 1.04, .06), (0, .88, .85), b.pale)
        for i in range(4):
            x = -.94+.625*i
            c.mesh([(x-.31, .42, .88), (x+.31, .42, .88), (x+.31, 1.34, .88), (x-.31, 1.34, .88), (x+.31, .42, 1.26), (x+.31, 1.34, 1.26)],
                   [(0, 1, 4), (3, 5, 2), (0, 4, 5, 3), (1, 2, 5, 4), (3, 2, 1, 0)], CLAY[1+i % 3])
            box((.03, .8, .28), (x+.3, .88, 1.06), GLASS)
        for x in (-.86, 0, .86):
            b.window(x, .39, .46, .34, .34, style="brick")
        stone = "#B34B36"
        cyl(.13, 1.5, (1.05, 1.18, 1.5), stone, 10)
        cyl(.17, .08, (1.05, 1.18, 2.24), b.pale, 10)
        wool(-.94, .4, 1.36, .25)
        for i in range(3):
            soft_box((.3, .24, .2), (.5+.3*i, .24, .12), ("#F6EEDF", "#EADFC9")[i % 2], .05)
    elif age == 5:
        for x in (-.72, .72):
            box((1.2, .9, .6), (x, .9, .32), WHITE)
            box((1.26, .96, .05), (x, .9, .62), "#E9D6AE")
            b.prism([(x+.62*math.cos(q), .64+.46*math.sin(q)) for q in [i*math.pi/8 for i in range(9)]], .9, .99, COPPER[2])
            for y in (.44, .9, 1.36):
                b.prism([(x+.645*math.cos(q), .64+.485*math.sin(q)) for q in [i*math.pi/8 for i in range(9)]], y, .045, COPPER[3])
            b.arch(x, .435, .03, .5, .5, "#E9D6AE", .04)
            b.arch(x, .415, .03, .4, .42, "#4B3426", .03)
        cyl(.035, 1.5, (0, .3, .75), IRON, 6)
        wool(0, .24, 1.56, .28)
        for i in range(10):
            a = i*tau/10
            ball(.036, (.38*math.cos(a), .1, 1.56+.38*math.sin(a)), "#FFD65A")
    elif age == 6:
        for x in (-1.2, -.4, .4, 1.2):
            cyl(.035, .78, (x, .42, .39), WHITE, 7)
            cyl(.035, .78, (x, 1.3, .39), WHITE, 7)
        soft_box((2.4, .5, .56), (0, 1.12, .3), CEDAR[0], .02)
        pane(-.5, .86, .32, 1.0, .4, lines=3)
        soft_box((2.76, 1.24, .08), (0, .84, .82), WHITE, .03)
        for i in range(12):
            for j in range(2):
                ball(.12, (-1.16+.21*i, .46+.22*j, .9), ("leaf", "leaf_light", "hedge")[(i+j) % 3], scale=(1, 1, .6))
        for x in (-.8, 0, .8):
            solar(x, 1.14, .84, .66, .4)
        wool(1.12, .3, .3, .26)
    else:
        spun(((.5, .02), (.46, .1), (.16, .2), (.1, .6), (.14, 1.0)), 0, .86, SHELL, 14)
        soft_box((2.6, .98, .09), (0, .86, 1.0), SHELL, .04)
        soft_box((2.3, .7, .05), (0, .86, 1.08), "#8CC752", .02)
        for x in (-1.28, 1.28):
            box((.04, .96, .05), (x, .86, 1.0), GLOW)
        box((2.6, .03, .05), (0, .365, 1.0), GLOW)
        for i in range(8):
            ball(.09, (-.95+.27*i, .74+.18*(i % 2), 1.14), ("flower_pink", "leaf_light", "flower_yellow", "leaf")[i % 4])
        for x in (-.9, .9):
            cyl(.2, .5, (x, .95, .26), GLASS_L, 14)
            ball(.14, (x, .95, .26), "#FFF8EA", scale=(1, 1, 1.3))
            cyl(.22, .05, (x, .95, .52), SHELL, 14)
        wool(0, .86, 1.62, .27)
        halo(0, .86, 1.62, .42, .03, GLOW)


def cow_pen(age):
    yard(age, 1.42)
    fence(age, 1.4, (-.9, -.3), .38)
    fill = {1: "#7FC4E6", 7: GLOW}.get(age, "water")
    if age == 1:
        # A long low roof of ragged straw on poles, open to the yard; a heap of hay, a clay bowl, and a great jar of milk.
        for x in (-1.12, -.4, .32, 1.04):
            cyl(.05, .62, (x, .5, .31), b.wood, 5)
        box((2.2, .05, .46), (-.04, 1.24, .3), WATTLE_D)
        for s, n in ((-1, 9), (1, 1)):  # nobody sees the slope at the back
            for k in range(3):
                # Each layer hangs over the one below and ends in teeth.
                y0, z0, y1, z1 = .56*(1-k*.3), .56+.17*k, .56*(1-k*.3-.42), .56+.17*k+.26
                xs = [-.04+2.62*(i/n-.5) for i in range(n+1)]
                p = lambda x, y, z: (x, .87+s*y, z)
                v = [p(x, y0+.02*(k == 0), z0) for x in xs]+[p(x, max(y1, 0), z1) for x in xs]+[p((a+e)/2, y0+.07, z0-.11) for a, e in zip(xs, xs[1:])]
                f = [(i, i+1, n+2+i, n+1+i) for i in range(n)]+[(i+1, i, 2*n+2+i) for i in range(n) if s < 0]
                c.mesh(v, f if s < 0 else [q[::-1] for q in f], STRAW[(k+1) % 4])
        for x in (-1.33, 1.25):  # the gables
            q = [(x, .87-.5, .56), (x, .87+.5, .56), (x, .87, 1.14)]
            c.mesh(q, [(0, 1, 2) if x > 0 else (2, 1, 0)], STRAW[0])
        beam((-1.4, .87, 1.17), (1.32, .87, 1.17), .11, STRAW[0])
        for k, (r, z) in enumerate(((.36, .13), (.26, .33), (.13, .5))):
            cone(r, r*.7, .24, (-.94, .3, z), HAY[k+1], 9)
        cone(.2, .28, .18, (.02, .2, .1), "#B8693F", 10)
        cyl(.24, .03, (.02, .2, .18), fill, 10)
        # The jar is the sign.
        spun(((.17, .02), (.3, .2), (.32, .4), (.2, .6), (.17, .68), (.23, .76)), .92, .16, "#D98A4A", 10)
        cyl(.19, .04, (.92, .16, .76), WHITE, 10)
        spun(((.322, .31), (.336, .4)), .92, .16, "#F4DDB4", 10, False)
    elif age == 2:
        box((2.3, 1.06, .1), (-.12, .84, .05), b.slate)
        before = set(b.parts())
        logs(1.7, .84, .1, 4, .082)
        for o in later(before):
            o.location.x -= .26
            o.location.y += .84

        def roof():
            b.tiles(0, 0, .74, .72, 2.1, .72, 5, 8, SHINGLE)
            c.gable_roof(.84, 1.7, .5, (0, 0, .72), LOG, "y")
        across(roof, (-.26, .84))
        for x in (-.7, .16):
            b.arch(x, .385, .1, .5, .5, "#5B3A1E", .05)
        # A hay rack beside the byre.
        for k in range(3):
            cone(.36-.08*k, .3-.09*k, .24, (1.06, .74, .14+.22*k), HAY[k+1], 9)
        cyl(.03, .3, (1.06, .74, .86), b.wood, 6)
        trough(.98, .22, .56, LOG, fill)
        churn(-1.18, .3, 0, 1.1, LOG)
        churn(-.98, .22, 0, .9, LOG)
    elif age == 3:
        b.wall("stone", (2.3, .9, .72), (-.06, .9, .38), "stone")

        def roof():
            c.gable_roof(.9, 2.3, .46, (0, 0, .74), "#A69F92", "y")
            b.tiles(0, 0, .69, .6, 2.5, .56, 4, 9, SLATE)
        across(roof, (-.06, .9))
        for i in range(4):
            x = -.84+.52*i
            b.arch(x, .44, .02, .42, .54, b.pale, .03)
            b.arch(x, .425, .02, .32, .46, "#4B3426", .03)
        # A square vent tower with louvres.
        b.wall("stone", (.44, .44, .4), (.62, .9, 1.42), "stone")
        for k in range(2):
            cone(.42*(1-k*.45), .42*(1-k*.45-.5)+.02, .22, (.62, .9, 1.72+.18*k), SLATE[1+k], 4, (0, 0, 45))
        trough(-.1, .2, .7, "#B9B3A2", fill)
        for x in (1.0, 1.2):
            churn(x, .22, 0, 1.0, "#D9A25F")
    elif age == 4:
        b.wall("brick", (1.5, .94, 1.0), (-.5, .88, .52), "brick")
        box((1.58, 1.02, .06), (-.5, .88, 1.03), b.pale)

        def roof():
            c.gable_roof(.94, 1.5, .5, (0, 0, 1.05), "#B34B36", "y")
            b.tiles(0, 0, 1.02, .6, 1.66, .56, 5, 6, CLAY)
        across(roof, (-.5, .88))
        for x in (-.96, -.04):
            b.arch(x, .4, .02, .42, .56, b.pale, .04)
            b.arch(x, .38, .02, .33, .48, "#1F6F69", .03)
        b.window(-.5, .4, .58, .26, .36, style="brick")
        # The steam separator: a shining vat, pipes and a chimney.
        cyl(.36, .8, (.78, .84, .46), "#D3A04A", 16)
        for z in (.12, .46, .8):
            cyl(.375, .05, (.78, .84, z), GOLD, 16)
        ball(.36, (.78, .84, .86), "#D3A04A", 2, scale=(1, 1, .5))
        cyl(.05, .7, (.78, .84, 1.3), IRON, 8)
        cyl(.075, .06, (.78, .84, 1.66), GOLD, 8)
        beam((.44, .84, .74), (.2, .84, .74), .08, IRON)
        for i in range(3):
            churn(.86+.2*i, .26+.05*(i % 2), 0, 1.0)
        trough(-.1, .2, .5, "#8E99A3", fill)
    elif age == 5:
        box((1.66, .92, .78), (-.42, .9, .41), WHITE)
        for z in (.06, .78):
            box((1.74, 1.0, .06), (-.42, .9, z), "#E9D6AE")
        lo = [(-1.3, .4, .82), (.46, .4, .82), (.46, 1.4, .82), (-1.3, 1.4, .82)]
        hi = [(-1.06, .64, 1.16), (.22, .64, 1.16), (.22, 1.16, 1.16), (-1.06, 1.16, 1.16)]
        c.mesh(lo+hi, [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], COPPER[2])
        for x in (-.98, -.42, .14):
            b.window(x, .435, .44, .28, .36, style="brick")
        b.window(.415, .9, .44, .3, .36, side=True, style="brick")
        # A giant bottle on the roof, ringed with bulbs, and a copper tank.
        bottle(-.42, .86, 1.14, 1.5)
        for i in range(9):
            ball(.034, (-1.0+.145*i, .42, .87), "#FFD65A")
        cyl(.32, .62, (.94, .94, .4), COPPER[1], 16)
        ball(.32, (.94, .94, .72), COPPER[3], 2, scale=(1, 1, .5))
        for z in (.16, .62):
            cyl(.335, .04, (.94, .94, z), GOLD, 16)
        for x in (.62, .82, 1.02):
            churn(x, .3, 0, .95, "#DCE4E8")
        trough(-.3, .2, .6, WHITE, fill)
    elif age == 6:
        soft_box((2.0, .92, .7), (-.28, .9, .38), WHITE, .03)
        pane(-.28, .435, .38, 1.8, .52, lines=5)
        pane(.72, .9, .38, .7, .5, side=True, lines=2)
        soft_box((2.2, 1.1, .08), (-.28, .86, .77), CEDAR[0], .02)
        solar(-.86, .98, .8, .78, .5)
        solar(.02, .98, .8, .78, .5)
        hedge_box(-.28, .44, .81, 1.9, .16)
        cyl(.27, .86, (1.0, .98, .46), GLASS_L, 16)
        cyl(.3, .07, (1.0, .98, .91), WHITE, 16)
        bottle(1.0, .98, .96, .8)
        trough(-.2, .2, .7, WHITE, fill)
    else:
        spun(((.62, .02), (.62, .34)), -.52, .82, SHELL, 22)
        spun(((.62, .34), (.58, .5), (.46, .66), (.26, .78), (.05, .82)), -.52, .82, GLASS_L, 22)
        for i in range(5):
            a = i*math.pi/5+.2
            pts = [(-.52+.63*math.cos(q)*math.cos(a), .82+.63*math.cos(q)*math.sin(a), .34+.5*math.sin(q)) for q in [j*math.pi/8 for j in range(9)]]
            for p, q in zip(pts, pts[1:]):
                beam(p, q, .026, SHELL)
        halo(-.52, .82, .34, .67, .04, GLOW)
        b.arch(-.52, .2, .03, .4, .4, SHELL_D, .16)
        b.arch(-.52, .11, .03, .3, .32, GLOW, .03)
        for i, (x, y, z, r) in enumerate(((.62, .96, .62, .34), (1.1, .74, .46, .22))):
            spun(((.2, .02), (.09, .14), (.07, z-r*.9)), x, y, SHELL, 10)
            ball(r, (x, y, z), WHITE, 2)
            halo(x, y, z, r*1.16, .03, (GLOW, SUN_GLOW)[i])
        bottle(.62, .96, .98, .66)
        trough(.3, .22, .6, SHELL, fill)


# ---- Fields, two by two: only the bed changes, the crops stand on it -----------------------------------

def field(age):
    """The ridges stay where the crops grow; what is around them tells the age."""
    earth, ridge, light = {1: ("#8A6540", "#A27A4C", "#B98F5C"), 7: ("#5D4632", "#6F5540", "#85684E")}.get(age, ("#6B4427", "#93683F", "#AE7949"))
    r = .9
    if age == 1:
        cyl(.97, .035, (0, 0, .0175), "#B7986A", 16)
    box((2*r, 2*r, .03), (0, 0, .024), earth)
    for i, x in enumerate(nature.RIDGES):
        if age == 1:
            # Mounds heaped by hand.
            for j in range(6):
                y = -.75+.3*j
                ball(.13, (x+.012*(-1)**j, y, .035), (ridge, light)[(i+j) % 2], scale=(.95, 1.12, .42))
        else:
            c.mesh([(x-.105, -r, .038), (x+.105, -r, .038), (x+.105, r, .038), (x-.105, r, .038), (x-.066, -.86, .08), (x+.066, -.86, .08), (x+.066, .86, .08), (x-.066, .86, .08)],
                   [(4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], (ridge, light)[i % 2])
    edge = lambda d, w, h, col, z=None: [box((2*d+w, w, h), (0, s*d, h/2 if z is None else z), col) or box((w, 2*d+w, h), (s*d, 0, h/2 if z is None else z), col) for s in (-1, 1)]
    corners = [(sx*.93, sy*.93) for sx in (-1, 1) for sy in (-1, 1)]
    if age == 1:
        for i, (x, y) in enumerate(around(9, .97, .3)):
            cyl(.02, .16+.04*(i % 3), (max(-.96, min(.96, x)), max(-.96, min(.96, y)), .09), b.wood, 5)
        beam((.86, -.94, .02), (.74, -.8, .62), .035, b.light)
        cone(.075, .11, .15, (-.86, -.88, .08), "#C9743F", 9)
    elif age == 2:
        edge(.93, .055, .07, b.light)
        for x, y in corners:
            box((.09, .09, .17), (x, y, .085), b.wood)
        # The plough waits at the corner.
        beam((.52, -.94, .06), (.92, -.94, .2), .05, b.wood)
        beam((.88, -.94, .16), (.98, -.94, .42), .035, b.light)
        c.mesh([(.46, -.99, .02), (.64, -.99, .02), (.6, -.9, .2), (.46, -.9, .06)], [(0, 1, 2, 3), (3, 2, 1, 0)], "#97A1AB")
    elif age == 3:
        for s in (-1, 1):
            for i in range(7):
                box((.25, .1, .09+.02*(i % 2)), (-.81+.27*i, s*.94, .05), ("#C6C1AE", "#B3B3A8", "#D7CDB5")[i % 3])
                box((.1, .25, .09+.02*(i % 2)), (s*.94, -.81+.27*i, .05), ("#B3B3A8", "#D7CDB5", "#C6C1AE")[i % 3])
        # Water runs in a stone channel along the front.
        box((1.76, .07, .03), (0, -.86, .1), "#5CB6E0")
        box((.16, .16, .24), (-.9, -.9, .12), b.pale)
        box((.05, .14, .14), (-.8, -.88, .16), b.light)
    elif age == 4:
        edge(.94, .07, .1, "#B34B36")
        for x, y in corners:
            box((.12, .12, .18), (x, y, .09), "#A84431")
            box((.15, .15, .03), (x, y, .19), b.pale)
        beam((-.92, .94, .26), (.92, .94, .26), .05, IRON)
        for x in (-.6, 0, .6):
            cyl(.02, .26, (x, .94, .2), IRON, 5)
        cyl(.1, .2, (.93, .93, .3), "#A8483A", 10)
        cyl(.11, .03, (.93, .93, .41), GOLD, 10)
        with b.moving("wheel", (.93, .8, .3), b.FRONT):
            cyl(.09, .02, (.93, .8, .3), GOLD, 10, (90, 0, 0))
    elif age == 5:
        edge(.94, .07, .11, WHITE)
        for x, y in corners:
            cyl(.03, .46, (x, y, .23), IRON, 6)
            ball(.06, (x, y, .5), "#FFF0B8")
        for x in (-.45, .45):
            cyl(.022, .3, (x, .93, .2), COPPER[1], 6)
            cone(.03, .07, .05, (x, .93, .37), COPPER[3], 8)
    elif age == 6:
        edge(.94, .08, .15, "#C68B56")
        for x in [q+.15 for q in nature.RIDGES[:-1]]:
            box((.02, 1.76, .02), (x, 0, .06), "#3E4A55")
        # The ribs of a glasshouse, open to the sun.
        for y in (-.9, 0, .9):
            pts = [(.94*math.cos(q), y, .12+.62*math.sin(q)) for q in [j*math.pi/8 for j in range(9)]]
            for p, q in zip(pts, pts[1:]):
                beam(p, q, .032, "#C3D6CF")
        for q in (math.pi*.5,):
            beam((.94*math.cos(q), -.9, .12+.62*math.sin(q)), (.94*math.cos(q), .9, .12+.62*math.sin(q)), .024, "#C3D6CF")
    else:
        edge(.93, .09, .13, SHELL)
        edge(.93, .03, .02, AQUA, .14)
        for x in [q+.15 for q in nature.RIDGES[:-1]]:
            box((.022, 1.74, .02), (x, 0, .058), AQUA)
        for x, y in corners:
            cyl(.045, .2, (x, y, .16), SHELL, 8)
            ball(.055, (x, y, .3), GLOW)
        # A small helper hovers over the rows.
        with b.moving("drone", (.35, .2, .8), b.UP):
            ball(.09, (.35, .2, .8), SHELL, scale=(1.3, 1.3, .5))
            for dx, dy in ((-.13, -.13), (.13, -.13), (-.13, .13), (.13, .13)):
                cyl(.07, .015, (.35+dx, .2+dy, .84), GLASS_L, 9)
            ball(.03, (.35, .2, .74), GLOW)


if __name__ == "__main__":
    models = {f"school_a{i}": (f, 3, n) for i, f, n in ((1, school_1, 3000), (2, school_2, 4000), (3, school_3, 4600), (4, school_4, 5400),
                                                        (5, school_5, 5400), (6, school_6, 5400), (7, school_7, 5400))}
    models.update({f"barn_a{i}": (f, 2, n) for i, f, n in ((1, barn_1, 2600), (2, barn_2, 3600), (3, barn_3, 3800), (4, barn_4, 3800),
                                                           (5, barn_5, 3800), (6, barn_6, 4200), (7, barn_7, 5000))})
    for kind, build, size, most in (("coop", coop, 2, 3600), ("sheep_pen", sheep_pen, 3, 4600),
                                               ("cow_pen", cow_pen, 3, 4600), ("field", field, 2, 1500)):
        for i in range(1, 8):
            models[f"{kind}_a{i}"] = (lambda f=build, a=i: f(a), size, most)
    generate(models)
