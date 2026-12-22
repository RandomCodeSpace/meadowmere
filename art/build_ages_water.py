"""Bees, ducks, fish and everything that stands by the water, through the seven ages.

    Blender -b --factory-startup --python art/build_ages_water.py [-- jetty_a1 boathouse_a4 ...]

Jetties run from the shore at +Y out to -Y. Docks and boathouses keep an open slip in the front half:
the game's water shows there, between x -.62 and .62.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agekit import *  # noqa: F401,F403
from build_ages_farm import crate, egg, hedge_box, bench  # noqa: F401

DECK = {1: (LOG, "#A56E3A", LOG_E), 2: (b.light, "#B9844F", "#C18D52"), 3: ("#C6C1AE", "#B3B3A8", "#D7CDB5"), 4: ("#8D969E", "#7D8790", "#A3ACB3"),
        5: (WHITE, "#EFE2C4", "#F7EBD0"), 6: (CEDAR[0], CEDAR[1], "#D6985F"), 7: (SHELL, SHELL_D, SHELL)}


def post(age, x, y, h, r=.06):
    if age <= 2:
        cyl(r, h, (x, y, h/2), b.wood if age == 2 else LOG_D, 7)
        cyl(r*.8, .02, (x, y, h+.005), LOG_E, 7)
        cyl(r*1.15, .05, (x, y, h*.78), "roof_thatch", 7)
    elif age == 3:
        box((r*2.6, r*2.6, h), (x, y, h/2), "#B3B3A8")
        box((r*3.2, r*3.2, .05), (x, y, h), b.pale)
    elif age == 4:
        cyl(r*.8, h, (x, y, h/2), IRON, 8)
        ball(r*1.2, (x, y, h+.03), GOLD)
    elif age == 5:
        cyl(r*.75, h, (x, y, h/2), WHITE, 8)
        ball(r*1.7, (x, y, h+.06), "#FFF0B8")
    elif age == 6:
        cyl(r*.7, h, (x, y, h/2), IRON, 7)
        cyl(r*1.05, .03, (x, y, h), WHITE, 9)
    else:
        cyl(r*.8, h, (x, y, h/2), SHELL, 9)
        ball(r*1.25, (x, y, h+.02), GLOW)


def deck(age, x, y0, y1, w, z=.176, n=None):
    """Planks, slabs, plates or shells across a walk from y0 to y1."""
    n = n or max(1, round(abs(y1-y0)/{1: .2, 2: .25, 3: .36, 4: .5, 5: .3, 6: .2, 7: .75}[age]))
    step = (y1-y0)/n
    for i in range(n):
        col = DECK[age][(i*2+i//3) % 3]
        y = y0+step*(i+.5)
        if age == 1:
            cyl(.095, w, (x, y, z-.02), col, 7, (0, 90, 0))
        else:
            # In the later ages planks touch, one a little higher than the next.
            box((w, abs(step)-(2*b.JOINT[0] if age != 7 else .055), .07), (x, y, z+(.008*(i % 2) if age > 3 else 0)), col)


# ---- Jetty and bridge, one by three --------------------------------------------------------

def jetty(age):
    w = .8 if age != 1 else .74
    if age == 3:
        for y in (-1.1, -.1, .9):
            box((.72, .3, .16), (0, y, .08), "#A19B8D")
    elif age == 7:
        halo(0, -1.0, .1, .4, .05, GLOW)
    else:
        for s in (-1, 1):
            box((.08, 2.9, .1), (s*.28, 0, .09), b.dark if age <= 2 else IRON if age in (4, 6) else "#E9D6AE")
    deck(age, 0, -1.46, 1.46, w)
    for y in (-1.36, -.1, 1.2):
        for s in (-1, 1):
            if age == 7 and y == -.1:
                continue
            post(age, s*.43, y, {1: .36, 2: .42, 3: .4, 4: .6, 5: .74, 6: .5, 7: .44}[age], .055)
    if age == 1:
        for i in range(4):
            cyl(.02, .5, (.36, -1.1+.06*i, .3), WATTLE_D, 5, (0, 24-14*i, 0))
    elif age == 2:
        b.barrel(-.24, .84, .1, .21)
    elif age == 4:
        for s in (-1, 1):
            box((.025, 2.56, .025), (s*.43, -.08, .5), IRON)
        crate(-.2, .9, .21, .2)
    elif age == 5:
        for s in (-1, 1):
            for i in range(7):
                ball(.026, (s*.43, -1.2+.4*i, .5-.05*math.sin(i*math.pi/2)**2), "#FFD65A")
        bench(-.02, .75, .5, 90, .2, WHITE)
    elif age == 6:
        solar(-.1, .82, .2, .46, .4, 12)
        hedge_box(.28, -.7, .21, .13, .6)
    elif age == 7:
        for s in (-1, 1):
            box((.03, 2.9, .03), (s*.4, 0, .215), GLOW)
        spun(((.3, .2), (.36, .24), (.3, .28)), 0, -1.06, SHELL, 14)


def bridge(age):
    rise = {1: .05, 2: .32, 3: .4, 4: .16, 5: .36, 6: .28, 7: .5}[age]
    z = lambda y: .14+rise*(1-(y/1.5)**2)
    n = 12 if age not in (1, 7) else (9 if age == 1 else 14)
    if age == 1:
        # Two felled trunks with sticks laid across.
        for s in (-1, 1):
            cyl(.1, 2.9, (s*.24, 0, .12), LOG, 8, (90, 0, 0))
            cyl(.08, 2.92, (s*.24, 0, .12), LOG_E, 8, (90, 0, 0))
    for i in range(n):
        y = (i-(n-1)/2)*3/n
        tilt = math.degrees(math.atan(-2*rise*y/2.25))
        size = (.8, 3/n+.012, .07)
        if age == 1:
            cyl(.07, .78, (0, y, .24), DECK[1][i % 3], 6, (0, 90, 0))
        else:
            box(size, (0, y, z(y)+(.012*(i % 2) if age > 3 else 0)), DECK[age][i % 3], (tilt, 0, 0))
    ys = [-1.42+2.84*i/6 for i in range(7)]
    for s in (-1, 1):
        x = s*.42
        if age == 1:
            for y in (-1.3, 1.3):
                cyl(.045, .66, (x, y, .33), b.wood, 6)
            beam((x, -1.3, .6), (x, 1.3, .6), .03, WATTLE_D)
        elif age == 2:
            for y in ys[::2]:
                box((.09, .09, .5), (x, y, z(y)+.2), b.dark)
            for y0, y1 in zip(ys, ys[1:]):
                beam((x, y0, z(y0)+.36), (x, y1, z(y1)+.36), .07, "roof_red_dark")
        elif age == 3:
            for i, y in enumerate([-1.4+2.8*i/9 for i in range(10)]):
                box((.13, .3, .26+.03*(i % 2)), (x, y, z(y)+.13), DECK[3][i % 3], (math.degrees(math.atan(-2*rise*y/2.25)), 0, 0))
            for y in (-1.38, 1.38):
                box((.2, .2, .62), (x, y, .31), b.pale)
                ball(.08, (x, y, .68), b.pale)
        elif age == 4:
            top = lambda y: .3+.62*(1-(y/1.5)**2)
            for y0, y1 in zip(ys, ys[1:]):
                beam((x, y0, top(y0)), (x, y1, top(y1)), .06, "#A8483A")
                beam((x, y0, z(y0)), (x, y1, top(y1)), .028, "#A8483A")
                beam((x, y1, z(y1)), (x, y1, top(y1)), .03, "#A8483A")
        elif age == 5:
            for y0, y1 in zip(ys, ys[1:]):
                beam((x, y0, z(y0)+.34), (x, y1, z(y1)+.34), .04, GOLD)
            for y in ys:
                cyl(.024, .34, (x, y, z(y)+.17), WHITE, 6)
            for y in (-1.36, 0, 1.36):
                cyl(.028, .78, (x, y, z(y)+.35), IRON, 6)
                ball(.085, (x, y, z(y)+.78), "#FFF0B8")
        elif age == 6:
            cyl(.04, 1.25, (x, 0, .62), WHITE, 8)
            for y in (-1.35, -.9, -.45, .45, .9, 1.35):
                beam((x, 0, 1.22), (x, y, z(y)+.04), .018, WHITE)
            for y0, y1 in zip(ys, ys[1:]):
                beam((x, y0, z(y0)+.27), (x, y1, z(y1)+.27), .028, CEDAR[0])
        else:
            for y0, y1 in zip(ys, ys[1:]):
                beam((x, y0, z(y0)+.03), (x, y1, z(y1)+.03), .06, GLOW)
    if age == 7:
        for y in (-.9, 0, .9):
            pts = [(.56*math.cos(q), y, z(y)-.04+.72*math.sin(q)) for q in [j*math.pi/8 for j in range(9)]]
            for p, q in zip(pts, pts[1:]):
                beam(p, q, .045, SHELL)


# ---- Bees and ducks, one by one ------------------------------------------------------------------

def bee(x, y, z):
    ball(.04, (x, y, z), "black", scale=(1.44, .89, .86))
    cyl(.037, .028, (x, y, z), "gold", 6, (0, 90, 0))
    ball(.032, (x, y, z+.034), "flower_white", scale=(.64, 1.69, .4))


def beehive(age):
    honey = ("#F8BF42", "#E59A24")
    if age == 1:
        # A hollow trunk with a wild comb.
        cyl(.24, .6, (0, .1, .3), LOG, 9)
        cyl(.17, .02, (0, .1, .605), "#5B3A1E", 9)
        ball(.17, (0, .08, .6), honey[0], scale=(1, 1, .7))
        cyl(.07, .05, (.02, -.14, .36), "#412A23", 8, (90, 0, 0))
        cone(.36, .03, .22, (0, .1, .84), STRAW[1], 10)
        for a in (.6, 2.4):
            cyl(.02, .3, (.17*math.cos(a), .1+.17*math.sin(a), .74), b.wood, 5)
    elif age == 2:
        box((.86, .5, .06), (0, .08, .26), b.light)
        for s in (-1, 1):
            box((.07, .4, .24), (.33*s, .08, .12), b.dark)
        for x, k in ((-.21, 1.1), (.21, .88)):
            for i, r in enumerate((.2, .205, .2, .185, .16, .125, .07)):
                cone(r, r*.91, .072*k, (x, .08, .29+.062*i*k+.036*k), honey[(i+1) % 2], 10)
            cyl(.047, .046, (x, -.11, .29+.118*k), "#412A23", 8, (90, 0, 0))
    elif age == 3:
        # A bee wall: stone arches with skeps inside.
        box((.92, .4, .16), (0, .18, .08), "#B3B3A8")
        for i in range(4):
            box((.24, .38, .5), (-.34+.23*i, .22, .4), DECK[3][i % 3])
        box((.98, .5, .06), (0, .18, .68), SLATE[2], (9, 0, 0))
        for x in (-.24, .24):
            b.arch(x, .02, .17, .36, .4, "#4B3426", .03)
            for i, r in enumerate((.13, .135, .12, .09, .05)):
                cone(r, r*.88, .06, (x, -.02, .2+.055*i), honey[i % 2], 9)
    elif age in (4, 5):
        # Boxes that lift out, brass or copper roofed.
        for x, n in ((-.22, 3), (.22, 2)):
            for i in range(n):
                box((.36, .4, .17), (x, .1, .16+.175*i), ("#E7B14C", "#D9713A", "#5BA0A0")[(i+(x > 0)) % 3] if age == 4 else (WHITE, "#F6D98A")[i % 2])
                box((.13, .03, .03), (x, -.11, .16+.175*i), b.dark)
            top = .16+.175*n
            if age == 4:
                box((.44, .48, .05), (x, .1, top-.06), CLAY[1])
            else:
                cone(.3, .04, .2, (x, .1, top+.02), COPPER[2], 4, (0, 0, 45))
                ball(.035, (x, .1, top+.13), GOLD)
        box((.9, .5, .07), (0, .1, .04), b.slate if age == 4 else b.pale)
    elif age == 6:
        # A wall of six-sided cells between planters.
        for i, (x, z) in enumerate(((-.2, .3), (.2, .3), (0, .62), (-.4, .62), (.4, .62), (-.2, .94), (.2, .94))):
            cyl(.2, .26, (x*.94, .14, z), (CEDAR[0], WHITE, "#F2C14E")[i % 3], 6, (90, 30, 0))
            cyl(.14, .02, (x*.94, .0, z), ("#4B3426", "#F8BF42")[i % 2], 6, (90, 30, 0))
        hedge_box(0, -.2, 0, .8, .2, .1)
    else:
        spun(((.36, .02), (.34, .07), (.1, .14), (.07, .34)), 0, .06, SHELL, 14)
        for z, r in ((.42, .2), (.56, .3), (.72, .33), (.88, .28), (1.0, .16)):
            cyl(r, .13, (0, .06, z), honey[int(z*10) % 2], 6)
        halo(0, .06, .72, .42, .03, GLOW)
        cyl(.06, .03, (0, -.24, .72), "#4B3426", 8, (90, 0, 0))
    for x, y in ((-.36, -.34), (.12, -.38), (.4, -.3)) if age < 6 else ():
        ball(.07, (x, y, .05), "leaf")
        ball(.055, (x, y-.01, .14), ("flower_pink", "flower_white", "flower_purple")[int(x*9) % 3])
    with b.moving("bees", (0, 0, .8), b.UP):
        for x, y, z in ((.3, -.3, .8), (-.38, -.14, .95), (.03, .36, .86)):
            bee(x, y, z)


def rubber_duck(x, y, z, s=1.):
    """The sign of the duck house."""
    ball(.15*s, (x, y, z+.12*s), "#F7C93C", scale=(1.25, .85, .8))
    ball(.1*s, (x-.1*s, y, z+.28*s), "#F7C93C")
    cone(.045*s, .012*s, .09*s, (x-.22*s, y, z+.27*s), "#E8792B", 6, (0, -90, 0))
    ball(.018*s, (x-.15*s, y-.07*s, z+.31*s), "#43301F")
    cone(.07*s, .01, .1*s, (x+.17*s, y, z+.19*s), "#EDB52E", 6, (0, 50, 0))


def duck_house(age):
    legs = {2: b.dark, 3: "#A19B8D", 4: IRON, 5: WHITE, 6: IRON, 7: SHELL}[age]
    if age != 7:
        for x in (-.28, .28):
            for y in (-.13, .42):
                cyl(.045, .28, (x, y, .14), legs, 7)
        box((.8, .8, .06), (0, .1, .25), DECK[age][0])
        beam((0, -.28, .25), (0, -.49, .05), .22, DECK[age][1])
    if age == 2:
        box((.58, .52, .34), (0, .17, .45), LOG)
        for i in range(3):
            box((.6, .54, .018), (0, .17, .34+.1*i), LOG_D)
        b.tiles(0, .17, .6, .42, .66, .34, 3, 4, SHINGLE)
        b.arch(0, -.1, .28, .25, .28, "#402C24", .03)
        rubber_duck(0, .1, .95, .85)
        back_round(0, .44, .5, .1, "n", b.light)
        back_round(-.3, .17, .5, .1, "w", b.light)
    elif age == 3:
        cyl(.31, .42, (0, .17, .49), "#C6C1AE", 12)
        for k in range(2):
            cone(.43*(1-k*.45), .43*(1-k*.45-.5)+.02, .22, (0, .17, .8+.18*k), SLATE[1+k], 12)
        b.arch(0, -.15, .28, .25, .3, "#402C24", .04)
        rubber_duck(0, .17, 1.04, .8)
        back_round(0, .485, .52, .1, "n")
        back_round(-.315, .17, .52, .1, "w")
    elif age == 4:
        b.wall("brick", (.6, .5, .42), (0, .2, .49), "brick")
        stepped_gable(0, -.06, .7, .64, .3, 3, "#B34B36", depth=.08)
        box((.62, .46, .06), (0, .22, .74), CLAY[1])
        b.arch(0, -.1, .28, .25, .3, "#402C24", .06)
        rubber_duck(0, .2, .84, .9)
        back_round(0, .45, .52, .1, "n")
        back_round(-.3, .2, .52, .1, "w")
    elif age == 5:
        cyl(.33, .4, (0, .16, .48), WHITE, 14)
        spun([(.38*math.cos(q), .68+.28*math.sin(q)) for q in [j*math.pi/10 for j in range(5)]]+[(.04, .97)], 0, .16, COPPER[2], 14, False)
        cyl(.35, .04, (0, .16, .69), GOLD, 14)
        b.arch(0, -.17, .28, .24, .3, "#402C24", .04)
        rubber_duck(0, .16, .95, .8)
        back_round(0, .495, .5, .09, "n", GOLD)
        back_round(-.335, .16, .5, .09, "w", GOLD)
    elif age == 6:
        soft_box((.74, .6, .4), (0, .18, .48), CEDAR[0], .02)
        pane(.2, -.125, .48, .24, .26, lines=1)
        b.arch(-.14, -.13, .28, .23, .28, "#402C24", .03)
        soft_box((.84, .72, .05), (0, .16, .7), WHITE, .015)
        for i in range(5):
            ball(.085, (-.32+.16*i, -.04, .76), ("leaf", "leaf_light")[i % 2])
        rubber_duck(.06, .28, .73, .95)
        back_round(0, .48, .49, .1, "n", WHITE)
        back_round(-.37, .18, .49, .1, "w", WHITE)
    else:
        spun(((.44, .06), (.47, .11), (.4, .17)), 0, .04, SHELL, 20)
        halo(0, .04, .12, .47, .035, GLOW)
        rubber_duck(.02, .1, .15, 2.0)
        b.arch(.06, -.17, .2, .2, .2, "#402C24", .06)


# ---- Fish, two by two ------------------------------------------------------------------------------

def leaping_fish(x, y, z, s=1., col="#4AA5DA"):
    ball(.2*s, (x, y, z), col, scale=(1.3, .5, .75))
    c.mesh([(x+.2*s, y, z), (x+.42*s, y-.02, z+.16*s), (x+.38*s, y, z), (x+.42*s, y+.02, z-.16*s)], [(0, 3, 2), (0, 2, 1), (2, 3, 0), (1, 2, 0)], "#2C74AD")
    ball(.15*s, (x-.02*s, y-.02*s, z-.05*s), "#D8F1F7", scale=(1.35, .55, .6))
    ball(.034*s, (x-.17*s, y-.085*s, z+.05*s), WHITE)
    ball(.02*s, (x-.18*s, y-.112*s, z+.05*s), "#43301F")


def sign_fish(x, y, z, s=1., col="#F08A34", fin="#D9622B", belly="#FFF1D6"):
    """The dock's sign: a flat, curved fish with a tall tail. It lies along the wall, so it looks as broad from each of the four sides."""
    side = ((-.5, -.03, .015, .01), (-.38, .04, .13, .07), (-.16, .1, .19, .1), (.1, .08, .155, .08), (.3, 0, .06, .035))
    ring = lambda k: [(x+s*u, y+s*v, z+s*h) for u, m, r, w in side for v, h in (((0, m+r), (-w, m-.01), (0, m-r), (w, m-.01))[i] for i in k)]
    for k, paint in (((3, 0, 1), col), ((1, 2, 3), belly)):
        c.mesh(ring(k), [(3*i+j, 3*i+j+1, 3*i+j+4, 3*i+j+3) for i in range(4) for j in range(2)], paint)
    at = lambda u, v, h: (x+s*u, y+s*v, z+s*h)
    for pts in (((.27, 0), (.56, .22), (.46, -.03), (.5, -.3)), ((-.2, .26), (.02, .4), (.12, .2))):
        n = len(pts)
        c.mesh([at(u, v, h) for v in (-.02, .02) for u, h in pts], [(*range(n),), (*reversed(range(n, 2*n)),)]+[(i, i+n, (i+1) % n+n, (i+1) % n) for i in range(n)], fin)
    for v in (-1, 1):
        ball(.04*s, at(-.36, .07*v, .07), "#43301F")


def fish_pond(age):
    cols = {2: (LOG, LOG_E, LOG_D), 3: ("#C6C1AE", "#B3B3A8", "#D7CDB5"), 4: ("#CC5136", "#B64734", "#E47853"), 5: (WHITE, "#F1E3C2", WHITE), 6: (CEDAR[0], WHITE, CEDAR[1]), 7: (SHELL, SHELL_D, SHELL)}[age]
    n = {2: 28, 3: 14, 4: 24, 5: 16, 6: 12, 7: 20}[age]
    for i, (x, y) in enumerate(around(n, .88, tau/n/2)):
        a = i*tau/n+tau/n/2
        if age == 2:
            cyl(.102, .2+.04*(i % 2), (x, y, .1), cols[i % 3], 7)
        else:
            box((.2, 1.77*math.sin(math.pi/n)*1.04, .2 if age != 7 else .13), (x, y, .1 if age != 7 else .065), cols[i % 3], (0, 0, math.degrees(a)))
    if age == 2:
        for s in (-1, 1):
            cyl(.045, .74, (.55+s*.22, -.62, .37), b.wood, 7)
        beam((.33, -.62, .7), (.77, -.62, .7), .05, b.light)
        leaping_fish(.55, -.62, .5, .62)
    elif age == 3:
        for x, y in ((.62, .5), (-.62, .5)):
            ball(.14, (x, y, .26), "leaf")
        b.wall("stone", (.36, .36, .4), (0, .74, .4), "stone")
        box((.46, .46, .06), (0, .74, .62), b.pale)
        leaping_fish(0, .72, .84, .85)
        cyl(.05, .26, (0, .5, .42), "#8FD0EE", 7, (62, 0, 0))
    elif age == 4:
        box((.5, .4, .44), (.5, .66, .32), "#B34B36")
        cone(.4, .05, .22, (.5, .66, .64), CLAY[1], 4, (0, 0, 45))
        cyl(.05, .5, (.62, .7, .84), IRON, 8)
        cyl(.07, .05, (.62, .7, 1.1), GOLD, 8)
        beam((.24, .6, .3), (-.1, .42, .28), .08, IRON)
        with b.moving("wheel", (-.12, .4, .28), b.UP):
            for a in range(4):
                beam((-.12, .4, .28), (-.12+.24*math.cos(a*tau/4), .4+.24*math.sin(a*tau/4), .28), .05, GOLD)
        leaping_fish(-.56, -.62, .52, .72)
        cyl(.03, .4, (-.56, -.62, .2), IRON, 6)
    elif age == 5:
        cyl(.2, .4, (0, .1, .2), WHITE, 12)
        spun(((.12, .4), (.3, .5), (.34, .56), (.3, .56), (.1, .5)), 0, .1, COPPER[1], 16)
        leaping_fish(0, .1, .74, .95, "#E8A83A")
        for x, y in around(6, .88, .4):
            ball(.06, (x, y, .26), "#FFF0B8")
    elif age == 6:
        for x, y in ((-.5, .5), (.5, .5)):
            cyl(.26, .72, (x, y, .4), GLASS_L, 16)
            cyl(.29, .06, (x, y, .78), WHITE, 16)
            hedge_box(x, y, .8, .34, .16, .04)
        for x, z in ((-.5, .42), (.5, .5)):
            leaping_fish(x, .26, z, .42, "#F08A34")
        solar(0, .74, .2, .4, .3)
    else:
        halo(0, 0, .14, .93, .03, GLOW)
        cyl(.06, .3, (0, .3, .15), SHELL, 8)
        ball(.44, (0, .3, .78), GLASS_L, 3)
        halo(0, .3, .78, .5, .04, SUN_GLOW)
        leaping_fish(0, -.12, .82, .7, "#F08A34")
        leaping_fish(.16, -.1, .58, .4, "#4AA5DA")


def slip_dock(age, back=.0):
    """The deck round an open slip: a wide back and an arm down each side."""
    if age <= 2:
        for x in (-.82, .82):
            box((.2, 1.96, .1), (x, 0, .1), b.dark)
    for x in (-.81, .81):
        deck(age, x, -.97, .1, .34)
    deck(age, 0, .08, .97, 1.94)
    for x in (-.93, .93):
        for y in (-.9, .02):
            post(age, x, y, {2: .44, 3: .42, 4: .62, 5: .78, 6: .5, 7: .44}[age], .06)


def fishing_dock(age):
    slip_dock(age)
    if age == 2:
        for x in (-.72, .3):
            cyl(.045, 1.0, (x, .5, .7), b.wood, 7)
        beam((-.76, .5, 1.17), (.34, .5, 1.17), .05, b.light)
        for i in range(4):
            leaping_fish(-.58+.25*i, .5, .92-.03*(i % 2), .46)
        cyl(.035, .16, (-.21, .5, 1.25), b.wood, 5)
        sign_fish(-.21, .5, 1.4, .85)
        b.barrel(.66, .62, .15, .21)
        cone(.13, .16, .17, (.66, .3, .3), "#C98F4C", 9)
    elif age == 3:
        # The fish is the sign: it leaps over the roof, to be seen from every side.
        b.wall("stone", (.86, .7, .66), (.46, .56, .54), "stone")
        for k in range(2):
            cone(.72*(1-k*.45), .72*(1-k*.45-.5)+.02, .26, (.46, .56, .98+.22*k), SLATE[1+k], 4, (0, 0, 45))
        cyl(.045, .4, (.46, .56, 1.4), b.wood, 5)
        sign_fish(.46, .56, 1.62, .95)
        b.arch(.46, .2, .21, .34, .46, "#35607F", .04)
        back_window(.46, .91, .56, .26, .26, "n")
        back_stones(.46, .91, .54, .84, .62, "n", ("#C6C1AE", "#D7CDB5"), every=4)
        back_window(.03, .56, .56, .24, .26, "w")
        back_stones(.03, .56, .54, .68, .62, "w", ("#C6C1AE", "#D7CDB5"), every=4)
        for x in (-.75, -.2):
            cyl(.04, .7, (x, .6, .56), b.wood, 6)
        # A net hangs between two posts, in folds.
        net = [(-.76+.115*i, .6+.05*(-1)**i, z) for z in (.9, .34) for i in range(6)]
        for turned in (False, True):
            c.mesh(net, [(i, i+1, i+7, i+6)[::-1 if turned else 1] for i in range(5)], "#E8DDB8")
        for i in range(5):
            ball(.05, (-.7+.12*i, .6, .93), "#E2504A")
    elif age == 4:
        # An iron crane lifts the catch; a smokehouse behind.
        b.wall("brick", (.7, .6, .7), (.54, .62, .56), "brick")
        stepped_gable(.54, .31, .9, .74, .4, 3, "#B34B36", depth=.08)
        box((.74, .6, .06), (.54, .62, .95), CLAY[2])
        cyl(.1, .5, (.72, .8, 1.2), "#B34B36", 8)
        b.arch(.54, .29, .21, .32, .44, "#1F6F69", .05)
        cyl(.07, .96, (-.56, .52, .68), IRON, 8)
        with b.moving("crane", (-.56, .52, 1.1), b.UP):
            beam((-.62, .66, 1.08), (-.3, -.42, 1.5), .07, "#D9713A")
            beam((-.56, .52, .8), (-.42, .0, 1.32), .04, IRON)
            cyl(.012, .5, (-.3, -.42, 1.24), IRON, 5)
            sign_fish(-.32, -.42, .92, .72)
        crate(-.2, .68, .21, .26)
        back_window(.54, .92, .6, .26, .28, "n", lit="#FFDE86")
        back_stones(.54, .92, .56, .68, .66, "n", ("#DA6545", "#CC5136"), (.2, .11), 4)
        back_window(.19, .62, .6, .24, .28, "w", lit="#FFDE86")
    elif age == 5:
        box((1.1, .62, .6), (.3, .6, .5), WHITE)
        b.prism([(.3+.6*math.cos(q), .8+.36*math.sin(q)) for q in [i*math.pi/8 for i in range(9)]], .6, .68, COPPER[2])
        for y in (.27, .93):
            b.prism([(.3+.625*math.cos(q), .8+.385*math.sin(q)) for q in [i*math.pi/8 for i in range(9)]], y, .04, GOLD)
        for i in range(6):
            box((.18, .32, .04), (-.16+.185*i, .16, .74), ("#D8543B", "#FFF1CB")[i % 2], (22, 0, 0))
        box((1.0, .16, .22), (.3, .24, .34), "#C5D3D8")
        for i in range(3):
            leaping_fish(-.02+.3*i, .22, .5, .26)
        cyl(.05, .3, (.3, .6, 1.27), GOLD, 6)
        sign_fish(.3, .6, 1.44, .9)
        for x in (.02, .58):
            back_window(x, .91, .52, .26, .3, "n", "#E9D6AE", "#FFDE86")
        for face, x in (("w", -.25), ("e", .85)):
            back_window(x, .6, .52, .26, .3, face, "#E9D6AE", "#FFDE86")
        crate(-.62, .6, .21, .28)
    elif age == 6:
        soft_box((1.0, .62, .56), (.36, .62, .5), WHITE, .03)
        pane(.36, .305, .5, .84, .42, lines=3)
        soft_box((1.2, .84, .06), (.36, .58, .82), CEDAR[0], .015)
        solar(.36, .62, .84, .8, .44)
        cyl(.2, .56, (-.56, .6, .48), GLASS_L, 14)
        cyl(.23, .05, (-.56, .6, .78), WHITE, 14)
        leaping_fish(-.56, .42, .5, .34, "#F08A34")
        # The sign stands on the tank, over the roof.
        cyl(.035, .44, (-.56, .6, 1.0), IRON, 5)
        sign_fish(-.56, .6, 1.26, .85)
        back_window(.36, .93, .5, .7, .34, "n", WHITE, GLASS, 2)
        for face, x in (("w", -.14), ("e", .86)):
            back_window(x, .62, .5, .34, .34, face, WHITE, GLASS, 0)
    else:
        spun(((.3, .2), (.36, .3), (.32, .62), (.14, .76)), .46, .56, SHELL, 18)
        spun(((.37, .38), (.36, .52)), .46, .56, GLASS, 18)
        halo(.46, .56, .46, .42, .03, GLOW)
        sign_fish(.46, .56, 1.0, .85)
        beam((-.6, .6, .2), (-.6, .5, .9), .07, SHELL)
        beam((-.6, .5, .9), (-.3, -.4, 1.12), .06, SHELL)
        for i in range(3):
            halo(-.3, -.4, 1.0-.26*i, .1+.05*i, .018, GLOW)
        ball(.07, (-.3, -.4, 1.12), GLOW)


def hull(x, y, z, length, w, h, col, rim, deckcol=None):
    """A small boat pointing to -Y."""
    r = [(-.5, .55), (-.2, .95), (.15, 1), (.42, .82), (.5, .7)]
    pts = lambda k, zz: [(x+sx*w/2*f*k, y+t*length, zz) for t, f, sx in [(t, f, 1) for t, f in r]+[(t, f, -1) for t, f in reversed(r)]]
    tip = (x, y-.62*length, z+h*1.12)
    lo, hi = pts(.62, z), pts(1, z+h)
    n = len(hi)
    v = lo+hi+[tip]
    faces = [tuple(reversed(range(n)))]+[(i, (i+1) % n, n+(i+1) % n, n+i) for i in range(n-1)]+[(0, n, 2*n), (n-1, 2*n, 2*n-1), (n-1, 0, 2*n), tuple(range(n, 2*n))]
    c.mesh(v, faces, col)
    for i in range(n-1):
        beam(v[n+i], v[n+i+1], .04, rim)
    beam(v[n], tip, .04, rim)
    beam(v[2*n-1], tip, .04, rim)
    if deckcol:
        box((w*.7, length*.5, .02), (x, y+.05*length, z+h+.01), deckcol)


def boathouse(age):
    slip_dock(age)
    boat = {3: ("#35607F", b.light, LOG_E), 4: ("#A8483A", GOLD, "#C98F54"), 5: (WHITE, GOLD, "#C9743F"), 6: ("#E8724C", WHITE, WHITE), 7: (SHELL, GLOW, GLASS)}[age]
    with b.moving("boat", (0, -.42, .1), b.FRONT):
        hull(0, -.4, .06, .92, .5, .2, *boat)
        if age == 4:
            cyl(.06, .34, (0, -.24, .42), IRON, 8)
            cyl(.08, .05, (0, -.24, .6), GOLD, 8)
        elif age == 7:
            ball(.17, (0, -.34, .3), GLASS_L, 2, scale=(1, 1.4, .8))
        else:
            box((.34, .08, .04), (0, -.24, .3), b.light if age < 5 else WHITE)
    if age == 3:
        # A stone hall with an open mouth.
        for x in (-.84, .84):
            b.wall("stone", (.24, 1.0, .82), (x, .42, .62), "stone")
        box((1.5, .2, .82), (0, .84, .62), "#C6C1AE")
        b.tiles(0, .42, 1.02, 1.02, 1.12, .62, 4, 4, SLATE)
        oars(0, .94, .66, .95, "n")
        for x in (-.52, .52):
            back_stones(x, .94, .62, .42, .8, "n", ("#A69F92", "#D7CDB5"), (.24, .17), 2)
        back_stones(-.96, .42, .62, .96, .8, "w", ("#C6C1AE", "#D7CDB5"), (.28, .17), 2)
        c.gable_roof(1.8, .16, .56, (0, .0, 1.03), "#A69F92", "y")
        b.arch(0, -.1, 1.02, .3, .3, b.pale, .06)
        box((.36, .05, .07), (0, -.12, 1.1), GOLD)
    elif age == 4:
        # Iron ribs and glass, like a station roof.
        for y in (-.1, .28, .66, .94):
            pts = [(.88*math.cos(q), y, .56+.92*math.sin(q)) for q in [j*math.pi/8 for j in range(9)]]
            for p, q in zip(pts, pts[1:]):
                beam(p, q, .06, CLAY[1])
        for j in range(8):
            q0, q1 = j*math.pi/8, (j+1)*math.pi/8
            f = lambda q, y: (.86*math.cos(q), y, .56+.9*math.sin(q))
            c.mesh([f(q0, -.08), f(q0, .94), f(q1, .94), f(q1, -.08)], [(0, 1, 2, 3), (3, 2, 1, 0)], (GLASS, GLASS_L)[j % 2])
        for x in (-.88, .88):
            b.wall("brick", (.14, 1.06, .42), (x, .42, .4), "brick")
        cyl(.15, .05, (0, -.14, 1.6), GOLD, 14, (90, 0, 0))
        cyl(.12, .06, (0, -.15, 1.6), WHITE, 14, (90, 0, 0))
    elif age == 5:
        for x in (-.84, .84):
            box((.22, 1.0, .86), (x, .44, .64), WHITE)
        box((1.6, .16, .86), (0, .88, .64), WHITE)
        oars(0, .96, .62, .9, "n", GOLD)
        for x in (-.6, .6):
            back_window(x, .96, .66, .24, .38, "n", "#E9D6AE", "#FFDE86")
        for y in (.2, .68):
            for face, x in (("w", -.95), ("e", .95)):
                back_window(x, y, .66, .24, .38, face, "#E9D6AE", "#FFDE86")
        box((1.96, 1.1, .08), (0, .44, 1.1), "#E9D6AE")
        lo = [(-.98, -.12, 1.14), (.98, -.12, 1.14), (.98, 1.0, 1.14), (-.98, 1.0, 1.14)]
        hi = [(-.6, .14, 1.52), (.6, .14, 1.52), (.6, .74, 1.52), (-.6, .74, 1.52)]
        c.mesh(lo+hi, [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], COPPER[2])
        cyl(.2, .34, (0, .44, 1.68), WHITE, 12)
        cone(.28, .02, .24, (0, .44, 1.96), COPPER[1], 12)
        ball(.05, (0, .44, 2.1), GOLD)
        for i in range(11):
            ball(.034, (-.9+.18*i, -.14, 1.1), "#FFD65A")
    elif age == 6:
        for x in (-.88, .88):
            for y in (-.06, .9):
                cyl(.035, .8, (x, y, .6), WHITE, 7)
        soft_box((1.7, .5, .6), (0, .68, .5), CEDAR[0], .02)
        for x in (-.56, .56):
            back_window(x, .93, .52, .4, .32, "n", WHITE, GLASS, 0)
        oars(0, .93, .5, .72, "n", WHITE, CORAL)
        for face, x in (("w", -.85), ("e", .85)):
            back_window(x, .68, .52, .26, .32, face, WHITE, GLASS, 0)
        pane(0, .425, .5, 1.3, .44, lines=4)
        # A sail for a roof.
        v = [(-1.0, -.2, .98), (1.0, -.2, 1.3), (1.0, 1.0, .96), (-1.0, 1.0, 1.24), (0, .4, 1.02)]
        c.mesh(v+[(x, y, z-.03) for x, y, z in v], [(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4), (6, 5, 9), (7, 6, 9), (8, 7, 9), (5, 8, 9)], WHITE)
        hedge_box(0, .9, .8, 1.4, .14)
    else:
        for y in (.0, .46, .9):
            pts = [(.94*math.cos(q), y, .2+1.05*math.sin(q)) for q in [j*math.pi/9 for j in range(10)]]
            for p, q in zip(pts, pts[1:]):
                beam(p, q, .08, SHELL)
        for j in range(1, 8):
            q0, q1 = j*math.pi/9, (j+1)*math.pi/9
            f = lambda q, y: (.92*math.cos(q), y, .2+1.02*math.sin(q))
            if j in (1, 2, 3, 6, 7):
                c.mesh([f(q0, .02), f(q0, .9), f(q1, .9), f(q1, .02)], [(0, 1, 2, 3), (3, 2, 1, 0)], (GLASS_L, GLASS)[j % 2])
        halo(0, .0, 1.32, .16, .035, GLOW)
        for x in (-.62, .62):
            box((.03, 1.0, .03), (x, -.45, .22), GLOW)


if __name__ == "__main__":
    models = {}
    for kind, build, size, most, first in (("jetty", jetty, (1, 3), 1200, 1), ("bridge", bridge, (1, 3), 1300, 1), ("beehive", beehive, (1, 1), 1500, 1), ("duck_house", duck_house, (1, 1), 1300, 2),
                                           ("fish_pond", fish_pond, (2, 2), 2600, 2), ("fishing_dock", fishing_dock, (2, 2), 3000, 2), ("boathouse", boathouse, (2, 2), 3000, 3)):
        for i in range(first, 8):
            models[f"{kind}_a{i}"] = (lambda f=build, a=i: f(a), size, most)
    generate(models)
