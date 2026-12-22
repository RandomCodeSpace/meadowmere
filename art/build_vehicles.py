"""What drives on the paths in each of the seven ages, the travelling merchant's vehicle, and the caravan's.

    Blender -b --factory-startup --python art/build_vehicles.py [-- vehicle_a1 merchant_wagon_a4 ...]

A vehicle points to -Y, is at most 1.4 tiles long and .46 wide (two pass on one path), and stands on the ground at full
size. All of it is one model, so all the traffic of a kind is one draw (Steam Town has three kinds: `vehicle_a4`, `_2`, `_3`). The steam tram looks the same from both ends, because it
turns back without turning round. The merchant's is the same vehicle, larger, facing +X on two tiles, with a striped
awning over its goods on the side that faces the player. A tram cannot leave its rails, so in
Market Town he has a steam cart, and in the Town he keeps the covered wagon he always had.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agekit import *  # noqa: F401,F403
from build_ages_services import CARAVANS, awning, frustum
from build_ages_streets import bar, cart_4, generate_exact, put, side_shape, wheel

RED, CREAM, TEAL = "#C8472F", "#FFF3D6", "#24786F"
LAMP = "#FFF0B8"


# ---- Animals and people ------------------------------------------------------------------

def beast(y, coat, dark, ox=False):
    """An ox or a horse whose chest is at y; it is about half a tile long."""
    body = ball(.115, (0, y+.2, .285), coat, 1, (1.0 if ox else .85, 1.75, 1.0))
    c.shade_smooth(body)
    for s in (-1, 1):
        for v in (.07, .33):
            cone(.028, .038, .25, (s*.055, y+v, .125), coat if v < .2 else dark, 5)
    if ox:
        ball(.082, (0, y-.02, .33), coat, 1, (.95, 1.25, .95))
        ball(.05, (0, y-.1, .3), "#EBD3AE", 1, (1.1, .8, .8))
        for s in (-1, 1):
            beam((s*.05, y, .39), (s*.13, y-.03, .46), .026, "#FFF3DC")
        box((.3, .05, .04), (0, y+.09, .4), b.wood)
    else:
        beam((0, y+.08, .33), (0, y-.03, .5), .1, coat)
        ball(.07, (0, y-.09, .5), coat, 1, (.8, 1.45, .85))
        beam((0, y+.13, .4), (0, y+.0, .57), .045, dark)
        for s in (-1, 1):
            cone(.02, .004, .06, (s*.035, y-.03, .575), coat, 4)
        box((.2, .035, .035), (0, y+.06, .37), RED)
    beam((0, y+.4, .31), (0, y+.43, .14), .03, dark)


def driver(y, z, coat, hat, skin="#E2A273", x=0.):
    cone(.075, .045, .13, (x, y, z+.065), coat, 6)
    ball(.055, (x, y, z+.175), skin)
    cone(.085, .04, .045, (x, y, z+.215), hat, 7)


# ---- The seven vehicles --------------------------------------------------------------------

def vehicle_1():
    """An ox cart: two solid wheels, sheaves of straw."""
    beast(-.58, "#9A6A44", "#5E4030", True)
    for s in (-1, 1):
        beam((s*.12, -.46, .37), (s*.13, .1, .27), .03, b.wood)
        cyl(.17, .05, (s*.215, .3, .17), LOG_D, 10, (0, 90, 0))
        cyl(.05, .07, (s*.215, .3, .17), LOG_E, 6, (0, 90, 0))
    frustum(0, .32, .24, (.32, .58), (.38, .64), .1, LOG)
    for x, y, z in ((-.09, .36, .4), (.09, .36, .4), (0, .36, .52)):
        cyl(.095, .46, (x, y, z), STRAW[1 if z < .5 else 3], 7, (90, 0, 0))
        cyl(.1, .03, (x, y, z), "#A8783F", 7, (90, 0, 0))
    driver(.03, .33, "#8E9A5B", STRAW[1])


def vehicle_2():
    """A horse cart with four wheels and the harvest."""
    beast(-.56, "#A9643A", "#4A2E28")
    for s in (-1, 1):
        beam((s*.1, -.44, .3), (s*.11, .02, .25), .026, b.wood)
        for y in (.1, .5):
            wheel(s*.2, y, .13, .13, .045, near=s > 0)
    frustum(0, .3, .22, (.32, .66), (.4, .72), .15, "#A4552E")
    bar((.43, .75, .03), (0, .3, .38), LOG_E)
    for x, y, q, col in ((-.09, .22, .1, "pumpkin"), (.1, .24, .095, "leaf_light"), (-.08, .42, .095, "leaf"), (.09, .45, .1, "pumpkin"), (0, .34, .09, "#F2CC5A"), (0, .57, .085, "leaf_light")):
        ball(q, (x, y, .43), col)
    driver(.03, .38, "#5E7F4C", "#A4552E")


def vehicle_3():
    """A covered wagon behind a grey horse."""
    beast(-.58, "#B9B4AC", "#6E6A68")
    for s in (-1, 1):
        beam((s*.1, -.46, .3), (s*.11, .0, .25), .026, b.wood)
        for y in (.12, .5):
            wheel(s*.2, y, .135, .135, .045, near=s > 0)
    frustum(0, .31, .22, (.32, .68), (.4, .74), .13, "#35607F")
    bar((.44, .77, .03), (0, .31, .36), LOG_E)
    n = 6
    for k in range(3):
        q = .2+(.01 if k % 2 else 0)
        b.prism([(q*math.cos(math.pi*i/n), .37+q*1.35*math.sin(math.pi*i/n)) for i in range(n+1)], .22+.19*k, .192, (WHITE, "#EAD9B4")[k % 2])
    b.prism([(-.13, .38), (.13, .38), (.1, .53), (0, .58), (-.1, .53)], .122, .012, "#6E4826")
    driver(.02, .37, "#B5483E", "#46586E")


def vehicle_4():
    """A steam tram: a little saloon with a chimney, the same from both ends."""
    box((.38, 1.16, .07), (0, 0, .1), IRON)
    for y in (-.36, .36):
        for s in (-1, 1):
            cyl(.075, .04, (s*.17, y, .075), "#A8483A", 8, (0, 90, 0))
    box((.42, 1.24, .2), (0, 0, .235), "#A8483A")
    box((.435, 1.25, .025), (0, 0, .335), GOLD)
    box((.38, 1.12, .2), (0, 0, .445), CREAM)
    for s in (-1, 1):
        q = [(s*.193, y+u*.075, .45+v*.065) for y in (-.42, -.21, 0, .21, .42) for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        c.mesh(q, [tuple(4*i+k for k in ((0, 1, 2, 3) if s > 0 else (3, 2, 1, 0))) for i in range(5)], "#FFC35B")
        q = [(u*.12, s*.563, .45+v*.065) for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        c.mesh(q, [(0, 1, 2, 3) if s < 0 else (3, 2, 1, 0)], "#FFDE86")
        ball(.045, (0, s*.625, .27), LAMP)
        box((.3, .05, .05), (0, s*.62, .13), IRON)
    box((.46, 1.26, .045), (0, 0, .565), COPPER[1])
    box((.3, 1.0, .05), (0, 0, .605), COPPER[2])
    cyl(.05, .24, (0, 0, .72), IRON, 7)
    cone(.055, .085, .07, (0, 0, .86), GOLD, 7)


def dray():
    """A brewer's dray behind a bay horse, with three barrels: it shares the streets of Steam Town with the tram."""
    beast(-.56, "#8A5230", "#4A2B1C")
    for s in (-1, 1):
        beam((s*.1, -.44, .3), (s*.12, .0, .24), .026, b.wood)
        for y in (.16, .5):
            wheel(s*.19, y, .11, .11, .045, "#2F6B62", GOLD, IRON, s > 0)
    box((.38, .74, .05), (0, .31, .25), TEAL)
    box((.4, .03, .1), (0, .67, .31), "#2F8A7C")
    for y in (.24, .42, .59):
        cyl(.085, .3, (0, y, .36), "#A5663A", 8, (0, 90, 0))
        for x in (-.09, .09):
            cyl(.09, .03, (x, y, .36), "#4A4038", 8, (0, 90, 0))
    box((.32, .1, .05), (0, .04, .37), b.wood)
    driver(.04, .37, "#4B6E8E", "#3A3330")


def steam_car():
    """A steam carriage: a high seat in front, a boiler with its funnel behind."""
    for s in (-1, 1):
        wheel(s*.19, -.27, .11, .11, .045, IRON, CREAM, GOLD, s > 0)
        wheel(s*.2, .24, .15, .15, .05, IRON, CREAM, GOLD, s > 0)
        ball(.045, (s*.13, -.41, .3), LAMP)
    side_shape([(-.4, .15), (.44, .15), (.44, .32), (-.1, .32), (-.26, .28), (-.4, .32)], -.15, .15, "#2F5E8C")
    box((.31, .85, .025), (0, .02, .165), GOLD)
    bar((.28, .08, .2), (0, .06, .42), "#8E2F28")
    cyl(.12, .34, (0, .3, .47), COPPER[1], 9)
    cyl(.13, .03, (0, .3, .42), GOLD, 9)
    cone(.12, .05, .07, (0, .3, .67), COPPER[2], 9)
    cyl(.04, .16, (0, .3, .76), IRON, 7)
    cone(.045, .07, .05, (0, .3, .86), GOLD, 7)
    beam((0, -.26, .28), (0, -.16, .44), .022, IRON)
    driver(-.03, .33, "#7A4A6E", "#33302E")


def vehicle_5():
    """An early motor car: open, red and brass, with a driver and a passenger."""
    for s in (-1, 1):
        for y in (-.32, .3):
            wheel(s*.19, y, .11, .11, .045, "#38424C", CREAM, GOLD, s > 0)
            bar((.09, .27, .03), (s*.185, y, .235), "#8E2F28")
        ball(.045, (s*.1, -.5, .27), LAMP)
        bar((.05, .36, .025), (s*.2, -.01, .13), "#6E2A26")
    side_shape([(-.47, .15), (.48, .15), (.5, .36), (.3, .4), (.1, .33), (-.12, .33), (-.14, .36), (-.46, .33)], -.14, .14, RED)
    box((.24, .03, .17), (0, -.475, .25), GOLD)
    bar((.25, .07, .13), (0, .08, .38), "#7A4A2A")
    bar((.27, .09, .18), (0, .38, .42), "#7A4A2A")
    box((.27, .015, .14), (0, -.13, .42), GLASS_L, (-14, 0, 0))
    beam((.05, -.08, .34), (.05, -.0, .41), .02, IRON)
    driver(.0, .32, "#F6D778", "#FBE7B2", x=.05)
    driver(.27, .34, "#8CC6E0", WHITE, "#9C5F3C", -.04)


def vehicle_6():
    """A small electric bus: round ends, much glass, sun panels on the roof."""
    for s in (-1, 1):
        for y in (-.34, .34):
            wheel(s*.18, y, .09, .09, .05, "#38424C", WHITE, GLASS_D, s > 0)
    ends = lambda q, z0, z1: [(-q+.07, z0), (q-.07, z0), (q, z0+.06), (q-.03, z1-.03), (q-.09, z1), (-q+.09, z1), (-q+.03, z1-.03), (-q, z0+.06)]
    side_shape(ends(.6, .08, .3), -.215, .215, "#6CBF4B")
    side_shape(ends(.58, .28, .52), -.2, .2, GLASS)
    for y in (-.3, 0, .3):
        box((.41, .035, .24), (0, y, .4), WHITE)
    side_shape(ends(.6, .5, .6), -.215, .215, WHITE)
    for y in (-.24, .24):
        box((.32, .4, .025), (0, y, .612), "#20426B")
        for u in (-.08, .08):
            box((.012, .4, .03), (u, y, .612), "#7FA8D6")
    for s in (-1, 1):
        ball(.035, (s*.13, -.585, .19), LAMP)


def vehicle_7():
    """A pod that floats on a band of light."""
    n = 14
    rim = lambda rx, ry, z: [(rx*math.cos(i*tau/n), ry*math.sin(i*tau/n), z) for i in range(n)]
    levels = ((.1, .36, .1, GLOW), (.17, .5, .14, CREAMY), (.22, .6, .24, CORAL), (.215, .59, .31, LIT_GLASS), (.17, .47, .47, CORAL), (.09, .28, .54, CREAMY))
    for (r0, y0, z0, col), (r1, y1, z1, _) in zip(levels, levels[1:]):
        c.mesh(rim(r0, y0, z0)+rim(r1, y1, z1), [(i, (i+1) % n, n+(i+1) % n, n+i) for i in range(n)], col)
    c.mesh(rim(*levels[-1][:3]), [tuple(range(n))], CREAMY)
    c.mesh(rim(.13, .42, .01), [tuple(range(n))], GLOW)
    ball(.05, (0, .1, .56), SUN_GLOW)


# ---- The merchant ----------------------------------------------------------------------------

def merchant(age, vehicle, size=1.32):
    """The vehicle of the age on two tiles, its side open for trade."""
    def build():
        # Larger, turned so that it faces +X.
        put(vehicle, .02, .1, 0, 90, size)
        x, w = -.42, .86
        front = -.2
        # The counter with its goods, and the awning that says "shop" in every age.
        wood = {1: LOG, 2: LOG, 4: "#7E2F35", 5: CREAM, 6: CEDAR[0], 7: SHELL}[age]
        bar((w, .16, .06), (x, front-.1, .36), wood)
        for s in (-1, 1):
            cyl(.022, .36, (x+s*(w/2-.05), front-.15, .18), wood, 5)
            cyl(.018, .56, (x+s*(w/2-.02), front-.19, .62), GOLD if age in (4, 5) else wood, 5)
        for i, col in enumerate(("#E2412F", "#FBD43C", "#86C93F", "#F58A24")):
            for k in (-1, 1):
                ball(.05, (x-.3+.2*i+.045*k, front-.1-.02*k, .43), col)
        top = .98
        awning(x, front+.02, top, w+.08, .24, .1, 7, (RED if age < 6 else "#2F9D86" if age == 6 else GLOW, CREAM), False, .06)
        box((w+.08, .03, .03), (x, front+.02, top), wood)
        # A sack and a crate for the next customer.
        ball(.085, (.66, -.3, .1), "#F7EBD3", scale=(1, 1, 1.15))
        cone(.03, .055, .05, (.66, -.3, .2), "#F7EBD3", 6)
        box((.16, .16, .14), (.46, -.34, .07), wood)
    return build


# How high the lane of each caravan stop lies: the vehicle's wheels touch the ground at 0, the game lifts it when parked.
LANES = {3: .06, 4: .08, 5: .075, 6: .06, 7: 0}


def caravan(age):
    """The caravan's vehicle, taken from its stop: the same size, pointing to -Y on the open road."""
    s = .955  # as `generate` sizes the stop
    return lambda: put(CARAVANS[age], .5*s if age < 7 else 0, 0, -LANES[age]*s, -90, s)


if __name__ == "__main__":
    vehicles = {1: vehicle_1, 2: vehicle_2, 3: vehicle_3, 4: vehicle_4, 5: vehicle_5, 6: vehicle_6, 7: vehicle_7}
    generate_exact({
        **{f"vehicle_a{i}": (f, (1, 1.4), 600) for i, f in vehicles.items()},
        "vehicle_a4_2": (dray, (1, 1.4), 600), "vehicle_a4_3": (steam_car, (1, 1.4), 600),
        **{f"caravan_vehicle_a{i}": (caravan(i), (1 if i < 7 else 2, 2), 2400) for i in CARAVANS},
        **{f"merchant_wagon_a{i}": (merchant(i, f) if i != 4 else merchant(4, cart_4, 1.45), (2, 1), 1000) for i, f in vehicles.items() if i != 3},
    })
