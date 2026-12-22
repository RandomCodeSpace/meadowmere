"""The school, the store and the farm of the seven ages.

    Blender -b --factory-startup --python art/build_ages_farm.py [-- school_a1 barn_a3 ...]
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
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


if __name__ == "__main__":
    models = {f"school_a{i}": (f, 3, n) for i, f, n in ((1, school_1, 3000), (2, school_2, 4000), (3, school_3, 4600), (4, school_4, 5400),
                                                        (5, school_5, 5400), (6, school_6, 5400), (7, school_7, 5400))}
    models.update({f"barn_a{i}": (f, 2, n) for i, f, n in ((1, barn_1, 2600), (2, barn_2, 3600), (3, barn_3, 3800), (4, barn_4, 3800),
                                                           (5, barn_5, 3800), (6, barn_6, 4200), (7, barn_7, 5000))})
    generate(models)
