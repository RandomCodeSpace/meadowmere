"""The decorations of the season festivals: three for each season, each to be had at its own festival only.

They stand in villages of every age, so they are made of what every age has: timber, cloth, straw, flowers, snow and
ice, and never of an age's walls or roofs. Each has one part that moves, and lights that keep their colour after dark
(OWN_LIGHTS in src/render/pack.ts). At most 700 triangles; no writing and no signs of any faith or country.

    blender -b --factory-startup --python art/build_festivals.py -- festival_kites
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from agekit import *  # noqa: F401,F403

ROSE, ICE, VIOLET, EMBER, HONEY, GREEN = "#FF6FA8", "#6FD8FF", "#9A6CFF", "#FF6A1F", "#FFD21F", "#1FD868"
ROSE_D = "#F27EA9"
CREAM, RED, SKY, LEAF = "#FFF3DC", "#E2504A", "#4FB4E0", "#6BAA4F"
SNOW, SNOW_D = "#F6FBFF", "#D3E4F0"
FROST = ("#BFE6F5", "#9AD2EA", "#DDF3FB")
V = b.Vector


def sheet(points, color, faces=None):
    """A thin piece of cloth that is seen from both sides."""
    f = faces or [tuple(range(len(points)))]
    c.mesh(points, f, color)
    c.mesh(points, [tuple(reversed(x)) for x in f], color)


def pumpkin(x, y, r, color):
    ball(r, (x, y, r*.8), color, 1, scale=(1, 1, .82))
    cyl(.034, .1, (x, y, r*1.64), LEAF, 3)


def face_camera(degrees):
    """Turn all that is built so far, its moving part included."""
    b.turn(b.parts(), math.radians(degrees))
    r = b.Matrix.Rotation(math.radians(degrees), 3, "Z")
    for part, (pivot, axis) in list(c._parts.items()):
        c._parts[part] = (tuple(r @ V(pivot)), tuple(r @ V(axis)))


# ---- Spring --------------------------------------------------------------------------------

def kites():
    """The Kite Mast: a flock of paper kites on one tall pole, all pulling the same way."""
    cyl(.62, .07, (0, 0, .035), "#B9B3A4", 12)
    cone(.5, .3, .16, (0, 0, .14), LEAF, 10)
    for i, (x, y) in enumerate(around(7, .43, .3)):
        ball(.095, (x, y, .16), (ROSE_D, "flower_yellow", CREAM)[i % 3], 1)
    cyl(.075, 2.7, (0, 0, 1.4), LOG, 7)
    for z, col in ((.7, RED), (1.2, CREAM), (1.7, SKY)):
        cyl(.095, .15, (0, 0, z), col, 7)
    ball(.12, (0, 0, 2.82), GOLD, 1)
    # Where the wind blows: to the left and a little to the front, so that the faces turn to the camera.
    n = V((.55, -.62, .56)).normalized()
    u = V((.75, .66, 0)).normalized()
    v = n.cross(u)
    with b.moving("kites", (0, 0, 2.7), b.UP):
        flock = (((-.5, -.34, 3.14), .88, RED, CREAM, HONEY), ((.52, .32, 3.44), .84, SKY, CREAM, ROSE), ((-.12, -.52, 2.06), .68, "#F2B53C", RED, ICE),
                 ((.6, -.16, 2.36), .68, "#8B5FC0", "flower_pink", HONEY), ((-.24, .4, 4.2), .76, "#5FB07A", CREAM, ROSE))
        for k, (at, s, one, two, light) in enumerate(flock):
            o = V(at)
            top, left, right, foot = o+v*s*.62, o-u*s*.52, o+u*s*.52, o-v*s*.8
            back = o+n*-.05
            sheet([top, left, o, right, foot], one, [(0, 1, 2), (2, 3, 0)])
            sheet([top, left, o, right, foot], two, [(1, 4, 2), (4, 3, 2)])
            beam((0, 0, 2.7), back, .024, CREAM)
            # Its tail: two bows and a paper lantern, as light as the kite.
            p = foot
            for i in range(2):
                q = p-v*s*.22+u*s*(.13 if (i+k) % 2 else -.16)
                beam(p, q, .026, CREAM)
                sheet([q-u*.1+v*.06, q-u*.1-v*.06, q+u*.1+v*.06, q+u*.1-v*.06], one, [(0, 1, 3, 2)])
                p = q
            ball(.12, p-v*.08, light, 1)


def chimes():
    """The Rain Chimes: copper cups and drops of blue glass on a bow of wood, over a basin that catches the rain."""
    cyl(.82, .07, (0, 0, .035), "#B9B3A4", 11)
    cyl(.6, .1, (0, 0, .1), "#CFC8B6", 9)
    cyl(.5, .03, (0, 0, .155), "water", 9)
    arc = [(1.02*math.cos(q), 0, .1+2.55*math.sin(q)) for q in [i*math.pi/8 for i in range(9)]]
    for i, (p, q) in enumerate(zip(arc, arc[1:])):
        beam(p, q, .13, (LOG, LOG_D)[i % 2])
    for i, x in enumerate((-1.02, 1.02)):
        ball(.17, (x, 0, .1), "#A19B8D", 1)
    with b.moving("chimes", (0, 0, 2.5), b.ACROSS):
        for i, x in enumerate((-.72, -.48, -.24, 0, .24, .48, .72)):
            top = .1+2.55*math.sqrt(1-(x/1.02)**2)
            low = top-(.62, 1.02, .78, 1.36, .86, 1.1, .6)[i]
            beam((x, 0, top), (x, 0, low), .02, CREAM)
            cone(.13, .05, .17, (x, 0, low+.34), ("#C9743F", "#E0935A")[i % 2], 6)
            cone(.105, .012, .2, (x, 0, low+.08), ICE, 5)
            cone(.012, .105, .08, (x, 0, low-.06), ICE, 5)
    face_camera(45)


def blossom_wheel():
    """The Blossom Wheel: as high as a house and thick with flowers, it turns all day."""
    box((1.3, .62, .16), (0, 0, .08), LOG)
    box((1.18, .5, .06), (0, 0, .17), "soil")
    for i in range(3):
        ball(.15, (-.44+.44*i, (-.12, .1)[i % 2], .25), LEAF, 1)
    zc = 1.5
    for s in (-1, 1):
        for x in (-.42, .42):
            beam((x, s*.24, .16), (0, s*.17, zc+.06), .085, LOG_D)
    n, R = 10, 1.02
    at = lambda i, r: (r*math.sin(i*tau/n), 0, zc+r*math.cos(i*tau/n))
    with b.moving("blossoms", (0, 0, zc), b.FRONT):
        cyl(.13, .42, (0, 0, zc), GOLD, 7, (90, 0, 0))
        for i in range(n):
            sheet([at(i, R-.06), at(i+1, R-.06), at(i+1, R+.06), at(i, R+.06)], LEAF)
            if i % 2 == 0:
                beam(at(i, .05), at(i, R), .055, LOG_E)
            x, _, z = at(i, R)
            ball(.21, (x, -.06, z), (ROSE_D, CREAM, "flower_yellow", "flower_purple", RED)[i % 5], 1, scale=(1, .62, 1))
            cone(.085, .03, .07, (x, -.2, z), GOLD if i % 5 != 2 else RED, 4, (90, 0, 0))
            x, _, z = at(i+.5, R*.98)
            cone(.125, .1, .16, (x, -.08, z), ROSE, 4, (90, 0, 0))
    face_camera(45)


# ---- Summer --------------------------------------------------------------------------------

def sun_catcher():
    """The Sun Catcher: a great sun of coloured glass that turns on its stand and keeps the light for the night."""
    cyl(.6, .09, (0, 0, .045), "#CFC8B6", 11)
    cone(.4, .16, .2, (0, 0, .19), "#B9B3A4", 8)
    cyl(.075, 1.0, (0, .1, .72), LOG_D, 7)
    for i, (x, y) in enumerate(((-.62, -.3), (.6, -.36), (.72, .2))):
        cyl(.022, .5, (x, y, .25), LEAF, 4)
        cyl(.14, .05, (x, y-.03, .54), "flower_yellow", 8, (66, 0, 0))
        cyl(.065, .07, (x, y-.035, .55), "#7A4A2A", 5, (66, 0, 0))
    zc, n = 1.98, 12
    at = lambda i, r, y=0.: (r*math.sin(i*tau/n), y, zc+r*math.cos(i*tau/n))
    with b.moving("rays", (0, 0, zc), b.FRONT):
        cyl(.24, .2, (0, 0, zc), GOLD, 10, (90, 0, 0))
        cyl(.15, .24, (0, 0, zc), HONEY, 8, (90, 0, 0))
        for i in range(n):
            sheet([at(i, .2), at(i+1, .2), at(i+1, .62), at(i, .62)], (HONEY, EMBER, ROSE)[i % 3])
            beam(at(i, .64), at(i+1, .64), .055, GOLD)
            if i % 2:
                beam(at(i, .2), at(i, .64), .03, GOLD)
            long = 1.12 if i % 2 == 0 else .92
            sheet([at(i+.1, .68), at(i+.9, .68), at(i+.5, long)], (HONEY, EMBER)[i % 2])
    face_camera(45)


def whale():
    """The Driftwood Whale: long and low, washed-up planks with narrow gaps between them, and lamps inside."""
    cyl(1.0, .06, (0, 0, .03), "#E8D6A4", 13)
    ground = set(b.parts())
    for x in (-.5, .35):
        beam((x, -.3, .1), (x, .3, .1), .14, "#8C7B68")
    wood = ("#B9A68E", "#9C8A74", "#CDBDA6", "#A89680")
    # Rings from the blunt nose to the root of the tail: (along, height of the middle, half width, half height).
    body = [(-1.36, .6, .2, .2), (-1.22, .62, .36, .4), (-.8, .66, .43, .47)]
    for x in (-.42, -.12, .18):
        k = (x+.42)/.6
        body += [(x, .66-.02*k, .43-.07*k, .46-.1*k), (x+.055, .66-.02*k, .425-.07*k, .455-.1*k)]
    body += [(.62, .66, .2, .2), (1.0, .8, .09, .1)]
    n = 10
    ring = lambda k, i: (body[k][0], body[k][2]*math.sin(i*tau/n), body[k][1]+body[k][3]*math.cos(i*tau/n))
    for k in range(len(body)-1):
        for i in range(n):
            gap, belly = k in (3, 5, 7) and i in (1, 2, 7, 8), i in (4, 5)
            c.mesh([ring(k, i), ring(k+1, i), ring(k+1, i+1), ring(k, i+1)], [(0, 1, 2, 3)], HONEY if gap else "#EFE6D2" if belly else wood[(i+k//2) % 4])
    c.mesh([ring(0, i) for i in range(n)], [tuple(range(n))], wood[0])
    for s in (-1, 1):
        ball(.075, (-.98, s*.41, .66), "#2F3A44", 1)
        # A long smile, and a flipper that rests on the sand.
        beam((-1.33, s*.21, .5), (-.86, s*.44, .47), .035, "#6E5F50")
        sheet([(-.62, s*.4, .5), (-.38, s*.4, .46), (-.1, s*.82, .12), (-.34, s*.78, .14)], wood[1])
    cone(.07, .1, .12, (-.66, 0, 1.16), "#8FD0EE", 5)
    for a in (-.5, .5):
        beam((-.66, 0, 1.2), (-.66+a*.44, 0, 1.6), .07, ICE)
    with b.moving("fluke", (.95, 0, .8), b.FRONT):
        beam((.94, 0, .78), (1.16, 0, 1.14), .15, wood[2])
        # A broad fin, cut in the middle, that leans to the player.
        for s in (-1, 1):
            lobe = [(1.14, 0, 1.06), (1.0, .3, 1.36), (1.08, .66, 1.68), (1.2, .36, 1.5), (1.24, 0, 1.3)]
            sheet([(x+s*y*.62-(y*.2), s*y*.78, z) for x, y, z in lobe], wood[0 if s < 0 else 2])
    for x, y, col in ((-.7, -.62, ROSE_D), (.0, -.86, CREAM), (.55, -.6, "#F2B53C")):
        cone(.1, .02, .09, (x, y, .1), col, 6)
    # Its middle over the middle of the plot.
    for o in b.parts():
        if o not in ground:
            o.location.x -= .03
            o.location *= .92
            o.scale *= .92
    c._parts["fluke"] = ((.84, 0, .736), b.FRONT)
    face_camera(42)


def firefly_jar():
    """The Firefly Jar: a summer meadow in a jar as big as a hut."""
    n, R, H = 12, .86, 1.62
    cyl(R+.06, .1, (0, 0, .05), "#A9D8E8", n)
    cone(R*.97, R*.8, .12, (0, 0, .15), LEAF, 10)
    wall = lambda i, z, r=R: (r*math.cos(i*tau/n), r*math.sin(i*tau/n), z)
    # The far side of the glass is seen through the near side, of which only the light on it shows.
    for i in range(0, 7):
        c.mesh([wall(i, .1), wall(i+1, .1), wall(i+1, H), wall(i, H)], [(0, 3, 2, 1), (0, 1, 2, 3)], ("#BFE3EC", "#CBEAF1")[i % 2])
    for i, w in ((7.3, .22), (7.7, .07), (10.6, .1)):
        sheet([wall(i, .34, R+.01), wall(i+w, .34, R+.01), wall(i+w, H-.1, R+.01), wall(i, H-.1, R+.01)], "#F4FCFF")
    halo(0, 0, H, R, .045, "#E3F6FA", n=n)
    cone(R, .56, .24, (0, 0, H+.12), "#CBEAF1", n)
    cyl(.6, .16, (0, 0, H+.3), "#C9743F", 10)
    cyl(.5, .1, (0, 0, H+.42), "#E0935A", 10)
    cyl(.6, .05, (0, 0, H+.2), RED, 10)
    # The meadow: grass, a toadstool and flowers.
    for x, y, h in ((-.3, .3, .62), (-.12, .42, .8), (.2, .38, .66), (.42, .2, .5), (-.5, .05, .46), (.05, .12, .4)):
        cone(.07, .01, h, (x, y, .2+h/2), "leaf_light" if h > .6 else "leaf_dark", 4)
    cyl(.05, .24, (-.2, -.24, .3), CREAM, 5)
    cone(.2, .03, .16, (-.2, -.24, .48), RED, 7)
    for x, y, col in ((.28, -.3, ROSE_D), (.46, -.1, "flower_yellow"), (-.5, -.28, "flower_purple")):
        cone(.03, .09, .12, (x, y, .3), col, 5)
    with b.moving("fireflies", (0, 0, .9), b.UP):
        for i in range(9):
            a, q = i*2.4, (.3, .5, .62)[i % 3]
            cone(.1, .1, .15, (q*math.cos(a), q*math.sin(a), .62+.1*i), (HONEY, GREEN)[i % 2], 4, (20*i, 0, 30*i))


# ---- Autumn --------------------------------------------------------------------------------

def straw_giant():
    """The Straw Giant: he sits on the last bales of the harvest and waves, a lantern on his knee."""
    for z, w, col in ((.2, 1.36, HAY[1]), (.56, 1.02, HAY[2])):
        box((w, .62, .37), (0, .38, z), col)
    sit = set(b.parts())
    # Legs, with feet like brooms.
    for s in (-1, 1):
        beam((s*.24, .3, .55), (s*.34, -.34, .5), .3, HAY[2])
        beam((s*.34, -.32, .52), (s*.38, -.5, .12), .25, HAY[0])
        cone(.21, .11, .17, (s*.38, -.54, .085), HAY[3], 7)
    # A body of sheaves, tied at the waist.
    cone(.45, .37, .42, (0, .34, .62), HAY[1], 7)
    cone(.38, .46, .4, (0, .34, 1.02), "#FBE9B4", 7)
    cone(.46, .2, .16, (0, .34, 1.29), "#FBE9B4", 7)
    cyl(.41, .07, (0, .34, .83), RED, 7)
    ball(.38, (0, .22, 1.6), HAY[3], 1)
    # A face: button eyes, a carrot of a nose, a stitched smile.
    for s in (-1, 1):
        cyl(.085, .06, (s*.145, -.135, 1.7), "#3A2A20", 6, (90, 0, 0))
    cone(.065, .008, .2, (0, -.22, 1.59), "carrot", 5, (98, 0, 0))
    box((.17, .06, .05), (0, -.19, 1.4), "#7A2F2A")
    for s in (-1, 1):
        beam((s*.07, -.19, 1.4), (s*.2, -.13, 1.5), .05, "#7A2F2A")
    # Scarf and hat.
    cyl(.27, .1, (0, .3, 1.35), "#3F8A5E", 7)
    box((.14, .06, .34), (.2, -.1, 1.15), "#3F8A5E", (-6, 5, 0))
    cyl(.5, .05, (0, .34, 1.9), HAY[0], 9, (-20, 0, 0))
    cone(.28, .15, .3, (0, .4, 2.05), HAY[2], 7, (-20, 0, 0))
    cyl(.285, .08, (0, .37, 1.96), RED, 7, (-20, 0, 0))
    cone(.03, .1, .07, (.17, .09, 1.98), "#F59A2C", 6, (70, 0, 20))
    # The still arm rests on the knee and holds the lantern.
    beam((.36, .3, 1.2), (.62, .02, .95), .2, HAY[2])
    beam((.62, .02, .95), (.56, -.34, .86), .17, HAY[0])
    cone(.2, .02, .12, (.56, -.46, .83), "#7A4A2A", 4)
    cyl(.17, .24, (.56, -.46, .66), EMBER, 4)
    cyl(.19, .04, (.56, -.46, .53), "#7A4A2A", 4)
    with b.moving("arm", (-.36, .3, 1.2), b.FRONT):
        beam((-.34, .3, 1.2), (-.68, .2, 1.42), .2, HAY[2])
        beam((-.67, .2, 1.4), (-.74, .1, 1.86), .17, HAY[0])
        for i in range(3):
            a = (i-1)*.5
            beam((-.74, .1, 1.84), (-.74+.2*math.sin(a), .07, 1.84+.2*math.cos(a)), .05, HAY[3])
    for o in later(sit):
        o.location.z += .32
    pivot, axis = c._parts["arm"]
    c._parts["arm"] = ((pivot[0], pivot[1], pivot[2]+.32), axis)
    # The feet stand on the ground again.
    # What the fields gave.
    for x, y, r, col in ((-.62, -.36, .2, "pumpkin"), (-.5, -.68, .14, "#F2B53C"), (.78, -.36, .17, "pumpkin_dark")):
        pumpkin(x, y, r, col)
    face_camera(34)


def harvest_crown():
    """The Harvest Crown: a wreath of ripe ears and berries, as wide as a room, hung from three tall poles."""
    top = V((0, 0, 3.0))
    for i, (x, y) in enumerate(around(3, .95, math.pi/6)):
        beam((x, y, 0), top+V((-x, -y, 0))*.1, .1, (LOG, LOG_D, LOG)[i])
        cone(.17, .26, .42, (x*.86, y*.86, .21), HAY[2], 5)
    cyl(.16, .14, (0, 0, 2.78), RED, 6)
    n, m, R, z, t = 18, 6, .84, 1.7, .25
    with b.moving("crown", (0, 0, 2.6), b.UP):
        # One thick wreath of ripe straw; its strands wind round it like a rope.
        ring = [[((R+t*math.cos(j*tau/m+i*.35))*math.cos(i*tau/n), (R+t*math.cos(j*tau/m+i*.35))*math.sin(i*tau/n), z+t*.92*math.sin(j*tau/m+i*.35)) for j in range(m)] for i in range(n+1)]
        for j in range(m):
            v = [p for i in range(n+1) for p in (ring[i][j], ring[i][(j+1) % m])]
            if n*.35 % tau:  # close the last turn on the first ring
                v[-2:] = [ring[n][j], ring[n][(j+1) % m]]
            c.mesh(v, [(2*i, 2*i+2, 2*i+3, 2*i+1) for i in range(n)], HAY[(1, 3, 2)[j % 3]])
        for i in range(6):
            a = (i+.5)*tau/6
            d = V((math.cos(a), math.sin(a), 0))
            if i % 2:
                cyl(t+.03, .13, d*R+V((0, 0, z)), RED, 7, (90, 0, math.degrees(a)))
            else:
                for u, col in ((-.13, RED), (.0, "#8B3A78"), (.13, RED)):
                    ball(.085, d*(R+t*.8)+V((-u*math.sin(a), u*math.cos(a), z+.13-abs(u)*.4)), col, 1)
            cone(.07, .12, .2, (R*math.cos(i*tau/6), R*math.sin(i*tau/6), z-t-.12), HONEY, 4)
        for x, y in around(3, 1, math.pi/6+tau/6):
            beam((x*R, y*R, z+t*.8), (0, 0, 2.72), .03, "#B5553C")


def leaf_owl():
    """The Leaf Owl: feathers of red and gold leaves, and eyes that see in the dark."""
    cyl(.62, .42, (0, .05, .21), "#7A5433", 9)
    cyl(.55, .03, (0, .05, .43), LOG_E, 9)
    for a in (20, 150, 265):
        q = math.radians(a)
        beam((.5*math.cos(q), .05+.5*math.sin(q), .16), (.86*math.cos(q), .05+.86*math.sin(q), .04), .16, "#7A5433")
    leaves = ("#D9542C", "#F2A23A", "#C23B2E", "#F6C453", "#B5652C")
    ball(.62, (0, .1, 1.08), "#A8552A", 2, scale=(.92, .82, 1.12))
    # Rows of leaves lie over each other like tiles.
    for k, (z, R) in enumerate(((.66, .56), (.92, .6), (1.18, .57), (1.42, .46))):
        for i in range(9):
            a = math.radians(-200+27.5*(i+.5*(k % 2)))
            w = R*.3
            d, t = V((math.cos(a), math.sin(a)*.9, 0)), V((-math.sin(a), math.cos(a), 0))
            m = V((0, .1, z))+d*(R+.015)
            c.mesh([m+V((0, 0, .17))-d*.05, m-t*w+d*.03, m-V((0, 0, .2))+d*.1, m+t*w+d*.03], [(0, 1, 2, 3)], leaves[(i*2+k) % 5] if abs(i-4) > 1 or k > 2 else ("#F9E2A4", "#F6D27C")[(i+k) % 2])
    for s in (-1, 1):
        cone(.1, .05, .12, (s*.2, -.4, .5), "#F2A23A", 5)
    with b.moving("gaze", (0, .06, 1.6), b.UP):
        ball(.5, (0, .06, 1.88), "#C9682E", 2, scale=(1.06, .9, .84))
        for s in (-1, 1):
            cyl(.25, .1, (s*.23, -.37, 1.92), "#FBE3AC", 10, (90, 0, s*12))
            cyl(.18, .12, (s*.235, -.39, 1.92), HONEY, 9, (90, 0, s*12))
            cyl(.08, .14, (s*.24, -.4, 1.92), "#2B2622", 6, (90, 0, s*12))
            cone(.15, .01, .42, (s*.36, .04, 2.32), leaves[0 if s < 0 else 2], 4, (0, s*24, 0))
        cone(.09, .01, .2, (0, -.47, 1.76), "#F2A23A", 4, (155, 0, 0))
    for x, y, col in ((-.8, -.5, 0), (.72, -.62, 1), (.86, .2, 3), (-.55, -.82, 3)):
        c.mesh([(x-.12, y, .02), (x, y-.09, .03), (x+.13, y, .02), (x, y+.09, .04)], [(0, 1, 2, 3)], leaves[col])
    face_camera(45)


# ---- Winter --------------------------------------------------------------------------------

def crystal(foot, way, r, long, light):
    """A six-sided crystal: every other face lets its light through."""
    way = V(way).normalized()
    u = way.orthogonal().normalized()
    v = way.cross(u)
    foot = V(foot)
    ring = [foot+(u*math.cos(i*tau/6)+v*math.sin(i*tau/6))*r for i in range(6)]
    neck = [p+way*long*.74+(p-foot)*-.12 for p in ring]
    tip = foot+way*long+u*r*.2
    for odd in (0, 1):
        f = []
        for i in range(odd, 6, 2):
            j = (i+1) % 6
            f += [(i, j, 6+j, 6+i), (6+i, 6+j, 12)]
        c.mesh([*ring, *neck, tip], f, light if odd else FROST[2 if light == ICE else 0])


def ice_garden():
    """The Ice Lantern Garden: crystals that shine from within, and small domes of snow with a flame in each."""
    cyl(.98, .1, (0, 0, .05), SNOW_D, 12)
    cone(.92, .84, .08, (0, 0, .13), SNOW, 12)
    # The crystals grow out of one heap of snow.
    cone(.5, .3, .16, (-.12, .22, .22), SNOW, 9)
    for at, way, r, long, light in (((-.12, .24, .2), (-.05, .04, 1), .2, 1.56, ICE), ((-.32, .16, .2), (-.42, -.1, 1), .145, 1.02, VIOLET),
                                    ((.1, .2, .2), (.42, .02, 1), .15, 1.12, VIOLET), ((-.1, .42, .2), (-.12, .4, 1), .14, 1.1, ICE),
                                    ((-.06, .06, .2), (.12, -.46, 1), .125, .74, ICE), ((.2, .38, .2), (.62, .34, 1), .1, .66, ICE)):
        crystal(at, way, r*1.12, long*1.34, light)
    # Domes of snow, a warm light in every door.
    for x, y, s, a in ((-.52, -.44, 1, -6), (.18, -.64, .86, 14), (.68, -.12, .96, 40)):
        cone(.25*s, .2*s, .2*s, (x, y, .15+.1*s), SNOW, 8)
        cone(.2*s, .07*s, .15*s, (x, y, .15+.275*s), SNOW_D, 8)
        for q in (a-90, a-14):
            t = math.radians(q)
            box((.13*s, .06, .14*s), (x+.225*s*math.cos(t), y+.225*s*math.sin(t), .15+.07*s), HONEY, (0, 0, q+90))
    # Frost stars that go round the tallest crystal.
    with b.moving("stars", (-.17, .28, 1.7), b.UP):
        for i in range(4):
            a = i*tau/4+.5
            o = V((-.17+.46*math.cos(a), .28+.46*math.sin(a), 1.72+.15*(-1)**i))
            for k in range(3):
                d = V((.76*math.cos(k*tau/6), .65*math.cos(k*tau/6), math.sin(k*tau/6)))*.115
                beam(o-d, o+d, .042, CREAM if i % 2 else ICE)


def lantern_tower():
    """The Lantern Tower: great drums of paper wind up a mast, one of every colour, for the longest night."""
    cyl(.84, .08, (0, 0, .04), SNOW_D, 11)
    cone(.74, .4, .18, (0, 0, .17), SNOW, 9)

    def drum(x, y, z, s, col):
        cone(.17*s, .27*s, .2*s, (x, y, z-.1*s), col, 6)
        cone(.27*s, .17*s, .2*s, (x, y, z+.1*s), col, 6)
        cyl(.15*s, .06*s, (x, y, z+.22*s), "#7A4A2A", 4)
    with b.moving("lanterns", (0, 0, 0), b.UP):
        cyl(.075, 3.1, (0, 0, 1.7), "#7A4A2A", 6)
        n = 8
        for i in range(n):
            a, z = .5+i*tau/3.35, .72+.335*i
            x, y = .52*math.cos(a), .52*math.sin(a)
            beam((0, 0, z+.3), (x, y, z+.27), .05, LOG)
            drum(x, y, z, 1.08, (EMBER, ICE, HONEY, VIOLET, ROSE, GREEN)[i % 6])
        drum(0, 0, 3.42, 1.5, HONEY)


def snow_bear():
    """The Snow Bear: too sleepy to go home, it keeps a lamp of ice for the others."""
    cyl(.98, .08, (0, 0, .04), SNOW_D, 12)
    cone(.9, .72, .1, (0, 0, .12), SNOW, 11)
    ball(.66, (0, .16, .84), SNOW, 2, scale=(1, .9, 1.06))
    for s in (-1, 1):
        ball(.27, (s*.42, -.42, .32), SNOW, 1, scale=(.95, 1.2, .9))
        cyl(.14, .04, (s*.43, -.73, .33), "#E9B9BE", 6, (90, 0, 0))
        beam((s*.5, .02, 1.12), (s*.22, -.52, .84), .25, SNOW)
        ball(.17, (s*.42, .1, 2.12), SNOW, 1, scale=(1, .6, 1))
        ball(.1, (s*.41, .02, 2.12), "#E9B9BE", 1, scale=(1, .5, 1))
    ball(.5, (0, .02, 1.72), SNOW, 2, scale=(1.06, .94, .9))
    ball(.23, (0, -.42, 1.62), CREAM, 1, scale=(1.1, .8, .8))
    box((.15, .08, .1), (0, -.62, 1.68), "#3A3F4A")
    # Eyes that have nearly fallen shut.
    for s in (-1, 1):
        for d in (-1, 1):
            beam((s*.22, -.445, 1.79), (s*.22+d*.085, -.43, 1.835), .035, "#3A3F4A")
    cyl(.45, .18, (0, .03, 1.36), RED, 9)
    cyl(.46, .06, (0, .03, 1.36), CREAM, 9)
    with b.moving("scarf", (.34, -.28, 1.36), b.UP):
        for k in range(4):
            x = .42+.2*k
            box((.22, .07, .22), (x, -.3-.03*(k % 2), 1.3-.05*k), (RED, CREAM)[k % 2], (0, 14, 0))
    # The lamp: a crystal that shines.
    for way, r, long, light in (((0, -.12, 1), .19, .92, ICE), ((-.5, -.2, 1), .13, .58, VIOLET), ((.5, -.2, 1), .13, .62, ICE)):
        crystal((0, -.66, .5), way, r, long, light)
    cone(.24, .16, .14, (0, -.66, .48), SNOW_D, 7)
    face_camera(45)


if __name__ == "__main__":
    generate({"festival_"+name: (build, 2, 700) for name, build in {
        "kites": kites, "chimes": chimes, "blossom_wheel": blossom_wheel,
        "sun_catcher": sun_catcher, "whale": whale, "firefly_jar": firefly_jar,
        "straw_giant": straw_giant, "harvest_crown": harvest_crown, "leaf_owl": leaf_owl,
        "ice_garden": ice_garden, "lantern_tower": lantern_tower, "snow_bear": snow_bear}.items()})
