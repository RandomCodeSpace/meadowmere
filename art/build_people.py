"""The villagers: a body in the clothes of its age and a head with its hat.

    Blender -b --factory-startup --python art/build_people.py [-- citizen_body_a1 citizen_head_a4_2 ...]

A villager is one body and one head at the same origin (see common.py): sleeves belong to the body, hands to the head.
In a body, pure "white" is the cloth that takes the villager's own colour in the game; every other colour stays as it is.
Each age has two bodies (trousers, and `_2` a skirt) and three heads: the first goes with trousers, `_2` with the skirt, `_3` with
either. Children wear the bodies of
the age made smaller. Heads without an age go with every age: bare heads, the elder, the child and the trades' hats.
They are about 25 pixels high in the game: big plain shapes, one clear sign for each age, a round friendly face.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as c

box, cyl, cone, ball = c.box, c.cylinder, c.cone, c.sphere
tau = math.tau
CLOTH = "white"
CREAM, LEATHER, BOOT, BROWN = "#FFF3DC", "#8A5630", "#4F3528", "#6B4226"
STRAW, STRAW_D = "#F1CE78", "#C99A45"
NAVY, GOLD, RED, TEAL = "#33465F", "#F2C14E", "#D8483A", "#2F9084"
SHELL, SHELL_D, GLOW = "#F4F8FA", "#C9D6DE", "#6FF0F2"
SKINS = {"rose": "#F6C9A4", "warm": "#E2A273", "tan": "#C98555", "brown": "#9C5F3C", "deep": "#7A452B"}
HAIR = {"auburn": "#A9502A", "brown": "#70452B", "dark": "#3A2A28", "honey": "#D99A45", "silver": "#D3D6D8"}
CHILD = .68


# ---- Pieces ------------------------------------------------------------------------------

def spun(profile, color, n=8, y=0., smooth=False):
    """A shape turned about the upright: (radius, height) from the bottom up. Ends that nobody sees stay open."""
    v = [(r*math.cos((i+.5)*tau/n), y+r*math.sin((i+.5)*tau/n), z) for r, z in profile for i in range(n)]
    f = [(k*n+i, k*n+(i+1) % n, (k+1)*n+(i+1) % n, (k+1)*n+i) for k in range(len(profile)-1) for i in range(n)]
    f.append(tuple(range((len(profile)-1)*n, len(profile)*n)))
    return c.shade_smooth(c.mesh(v, f, color), smooth)


R, CZ = .122, .37  # the face: a round ball


def on_face(points, color, lift=.0025):
    """A flat patch on the face; points as (angle to the villager's left, angle up), counter-clockwise from the front."""
    q = R+lift
    v = [(q*1.02*math.sin(a)*math.cos(e), -q*.97*math.cos(a)*math.cos(e), CZ+q*math.sin(e)) for a, e in points]
    return c.mesh(v, [tuple(range(len(v)))], color)


def oval(a, e, ra, re, color, n=7, lift=.0025):
    return on_face([(a+ra*math.cos(i*tau/n), e+re*math.sin(i*tau/n)) for i in range(n)], color, lift)


def face(skin, hands=True, cheeks="#EE8F78", beard=None, smile=True):
    """A round head with bright eyes, rosy cheeks and a smile."""
    skin = SKINS[skin]
    head = c.shade_smooth(ball(R, (0, 0, CZ), skin, 2, (1.02, .97, 1)))
    parts = [head]
    for s in (-1, 1):
        parts.append(oval(s*.37, -.02, .115, .19, "#2B2226", 7))
        parts.append(oval(s*.37-.035, .06, .04, .06, "#FFFFFF", 4, .004))
        parts.append(oval(s*.66, -.28, .13, .09, cheeks, 6))
        parts.append(cone(.026, .012, .03, (s*.126, .005, .362), skin, 5, (0, s*90, 0)))
        if hands:
            parts.append(ball(.038, (s*.127, -.02, .146), skin))
    if smile:
        lo = [(a, -.40-.1*math.cos(a*5.2)) for a in (-.24, -.08, .08, .24)]
        parts.append(on_face(lo+[(a, e+.055) for a, e in reversed(lo)], "#8E3B34"))
    if beard:
        parts.append(ball(.064, (0, -.07, .3), beard, 1, (1.3, .75, .85)))
    return parts


def hair(color, back=.02, low=.33, size=1.):
    """A cap of hair that leaves the face free: over the crown and down the back."""
    o = ball(.133*size, (0, .024+back, .392), color, 2, (1.03, 1.0, .98))
    # Cut a window for the face.
    bm = c.bmesh.new()
    bm.from_mesh(o.data)
    gone = [f for f in bm.faces if (f.calc_center_median().y < -.052 and f.calc_center_median().z < .062) or f.calc_center_median().z < low-.392]
    c.bmesh.ops.delete(bm, geom=gone, context="FACES")
    bm.to_mesh(o.data)
    bm.free()
    return [c.shade_smooth(o)]


def back_hair(color, low=.31):
    """What shows of the hair under a hat."""
    return [cone(.098, .118, .43-low, (0, .045, (low+.43)/2), color, 7)]


def torso(r0=.104, r1=.078, z0=.112, color=CLOTH, n=8):
    return [spun(((r0, z0), (r1, .272), (.055, .292)), color, n)]


def sleeves(color=CLOTH, cuff=None):
    parts = []
    for s in (-1, 1):
        parts.append(cyl(.042, .108, (.1*s, -.006, .213), color, 6, (-10, -s*23, 0)))
        if cuff:
            parts.append(cyl(.045, .022, (.119*s, -.015, .169), cuff, 6, (-10, -s*23, 0)))
    return parts


def legs(color, shoe=BOOT, bare=None):
    parts = []
    for s in (-1, 1):
        parts.append(cone(.034, .043, .1, (.045*s, 0, .085), bare or color, 6))
        parts.append(cone(.05, .036, .052, (.045*s, -.012, .026), shoe, 6))
        parts[-1].scale.y = 1.25
    return parts


def feet(shoe=BOOT):
    parts = []
    for s in (-1, 1):
        parts.append(cone(.046, .034, .045, (.045*s, -.03, .0225), shoe, 6))
        parts[-1].scale.y = 1.3
    return parts


def belt(color, r=.105, z=.145, buckle=GOLD):
    parts = [cyl(r, .026, (0, 0, z), color, 8)]
    if buckle:
        parts.append(box((.034, .02, .03), (0, -r, z), buckle))
    return parts


def panel(x0, x1, x2, x3, z0, z1, y0, y1, color):
    """A flat piece of cloth on the front, from (x0, x1) at the bottom to (x2, x3) at the top."""
    return [c.mesh([(x0, y0, z0), (x1, y0, z0), (x3, y1, z1), (x2, y1, z1)], [(0, 1, 2, 3)], color)]


# ---- Bodies: `man` in trousers, `woman` in a skirt; both are only shapes, any head wears them -----------

def body_1(skirt):
    """Hamlet: a loose tunic tied with rope, bare feet in sandals."""
    if skirt:
        return [spun(((.165, .03), (.1, .16), (.078, .272), (.055, .292)), CLOTH), cyl(.108, .024, (0, 0, .165), STRAW, 8),
                spun(((.17, .026), (.162, .05)), STRAW_D), *sleeves(), *feet(LEATHER)]
    return [spun(((.135, .075), (.098, .16), (.078, .272), (.055, .292)), CLOTH), cyl(.106, .024, (0, 0, .165), STRAW, 8),
            box((.022, .02, .07), (.03, -.112, .13), STRAW), *sleeves(), *legs(LEATHER, LEATHER, "#C99A6B")]


def body_2(skirt):
    """Village: a short cape over the shoulders, wool and leather."""
    cape = [spun(((.142, .205), (.1, .262), (.06, .296)), "#7A5A3C" if not skirt else "#4E6B4A"), ball(.02, (0, -.1, .262), GOLD)]
    if skirt:
        return [spun(((.18, .028), (.1, .15), (.08, .27)), CLOTH), *panel(-.055, .055, -.045, .045, .05, .16, -.166, -.106, CREAM), *cape, *sleeves(), *feet()]
    return [*torso(.112, .08, .1), *belt(LEATHER, .114, .135), *cape, *sleeves(), *legs("#8A6B4A")]


def body_3(skirt):
    """Town: a white apron over the dress, or a leather one over the shirt."""
    if skirt:
        return [spun(((.19, .028), (.17, .07), (.098, .16), (.078, .272), (.055, .292)), CLOTH),
                *panel(-.09, .09, -.05, .05, .045, .165, -.187, -.104, CREAM), *panel(-.045, .045, -.05, .05, .165, .262, -.1, -.082, CREAM),
                cyl(.102, .022, (0, 0, .163), CREAM, 8), *sleeves(CLOTH, CREAM), *feet()]
    return [*torso(), *panel(-.07, .07, -.06, .06, .062, .155, -.106, -.105, LEATHER), *panel(-.05, .05, -.045, .045, .155, .255, -.103, -.084, LEATHER),
            *belt(BOOT, .107, .15, None), *sleeves(CLOTH, CREAM), *legs(NAVY)]


def body_4(skirt):
    """Steam Town: a long coat with a waistcoat, or a full skirt with a white collar."""
    if skirt:
        return [spun(((.185, .026), (.175, .075), (.095, .165), (.08, .272), (.055, .292)), CLOTH), spun(((.19, .024), (.184, .05)), "#5A3644"),
                cyl(.098, .024, (0, 0, .168), "#5A3644", 8), spun(((.1, .252), (.055, .298)), CREAM), ball(.017, (0, -.086, .262), GOLD),
                *sleeves(CLOTH, CREAM), *feet("#3B2C35")]
    return [spun(((.125, .072), (.106, .15), (.08, .272), (.055, .292)), CLOTH), *panel(-.03, .03, -.048, .048, .13, .272, -.121, -.082, CREAM),
            *panel(-.022, .022, -.022, .022, .15, .27, -.123, -.088, "#7E2F35"), *(ball(.011, (0, -.122+.013*i, .165+.035*i), GOLD) for i in range(3)),
            *sleeves(), *legs("#4B4753", "#2E2A33")]


def body_5(skirt):
    """Electric City: a swinging summer dress, or a light jacket with white trousers and a bow tie."""
    if skirt:
        dots = [ball(.014, (r*math.sin(a), -r*math.cos(a), z), CREAM) for a, z, r in ((-.75, .1, .158), (0, .095, .163), (.75, .1, .158))]
        return [spun(((.175, .078), (.092, .175), (.078, .262), (.05, .285)), CLOTH), spun(((.18, .072), (.17, .092)), CREAM),
                cyl(.095, .022, (0, 0, .176), CREAM, 8), *dots, *legs("#F0D3B8", RED, "#E9BD98"), *sleeves()]
    return [*torso(.108, .082, .118), *panel(-.02, .02, -.045, .045, .15, .275, -.107, -.084, WHITE_SHIRT),
            *(ball(.017, (s*.018, -.092, .268), RED, 1, (1.3, .7, 1)) for s in (-1, 1)), *sleeves(CLOTH, WHITE_SHIRT), *legs(CREAM, "#9A6A42")]


WHITE_SHIRT = "#FFFAEE"


def body_6(skirt):
    """Green City: a bright shirt, jeans or shorts, and a backpack."""
    bag = "#F08A3C" if not skirt else "#35A58E"
    pack = [c.bevel(box((.125, .075, .13), (0, .112, .212), bag), .02), box((.085, .02, .05), (0, .152, .19), CREAM),
            *(box((.02, .012, .105), (s*.05, -.093, .222), bag, (-10, 0, 0)) for s in (-1, 1))]
    if skirt:
        return [*torso(.098, .08, .135), spun(((.125, .085), (.1, .15)), "#3E6FA3"), *pack, *sleeves(), *legs("#E9BD98", CREAM, "#D9A67C")]
    return [*torso(.104, .08, .125), *pack, *sleeves(), *legs("#4277AC", CREAM)]


def body_7(skirt):
    """Sky City: white suits with a line of light; the cloth's colour shows on the shoulders."""
    shoulders = [spun(((.108, .222), (.082, .274), (.055, .294)), CLOTH)]
    if skirt:
        return [spun(((.165, .045), (.095, .16), (.086, .25)), SHELL), spun(((.17, .04), (.163, .06)), GLOW), *shoulders,
                cyl(.1, .016, (0, 0, .165), GLOW, 8), *sleeves(SHELL, GLOW), *feet(SHELL_D)]
    return [spun(((.104, .112), (.098, .17), (.09, .25)), SHELL), *shoulders, cyl(.107, .018, (0, 0, .143), GLOW, 8),
            *panel(-.008, .008, -.008, .008, .155, .225, -.1025, -.096, GLOW), *sleeves(SHELL, GLOW), *legs(SHELL, SHELL_D)]


# ---- Heads of the ages -----------------------------------------------------------------------

def brim_hat(color, crown, band, wide=.2, top=.095, tall=.075, z=.445, tilt=0., n=10, dip=.0):
    """A hat with a flat or drooping brim."""
    parts = [cone(wide, wide*.62, .03+dip, (0, .008, z), color, n), cone(.118, top, tall, (0, .008, z+tall/2+.01), crown, 8),
             cyl(.12, .026, (0, .008, z+.022), band, 8)]
    for o in parts:
        o.rotation_euler.x = math.radians(tilt)
    return parts


HEADS = {
    # Hamlet: a soft round straw hat with a worn brim, a flat one with a ribbon, a wreath of leaves and flowers.
    "a1": lambda: [*face("warm"), *back_hair(HAIR["dark"]), *straw_hat()],
    "a1_2": lambda: [*face("rose"), *back_hair(HAIR["auburn"], .27), *brim_hat(STRAW, STRAW, "#B5703A", .195, .085, .07, .448, -7)],
    "a1_3": lambda: [*face("brown"), *hair(HAIR["dark"]), *wreath()],
    # Village: hoods and a headscarf.
    "a2": lambda: [*face("tan", beard=HAIR["brown"]), *hood("#A4552E")],
    "a2_2": lambda: [*face("rose"), *hood("#2F7A6E")],
    "a2_3": lambda: [*face("warm"), *hair(RED, .012, .36, 1.02), ball(.04, (0, .15, .35), RED)],
    # Town: a flat cap with a feather, a white bonnet, a blue felt hat.
    "a3": lambda: [*face("rose", beard=HAIR["auburn"]), *back_hair(HAIR["auburn"]), cone(.135, .165, .045, (0, .01, .452), "#35607F", 9), cone(.165, .06, .045, (0, .01, .495), "#457799", 9),
                   cone(.022, .004, .16, (.12, .03, .53), CREAM, 4, (0, 28, 0))],
    "a3_2": lambda: [*face("warm"), *hair(CREAM, .016, .33, 1.06), spun_ring(.15, .035, CREAM)],
    "a3_3": lambda: [*face("deep"), *back_hair(HAIR["dark"]), *brim_hat("#46586E", "#566B84", GOLD, .175, .08, .095, .447)],
    # Steam Town: a top hat, a small hat with a flower, a flat cap.
    "a4": lambda: [*face("rose", smile=False), moustache(HAIR["dark"]), *back_hair(HAIR["dark"]), *brim_hat("#2E2A33", "#3A3541", RED, .172, .112, .165, .445)],
    "a4_2": lambda: [*face("brown"), *hair(HAIR["dark"]), cone(.05, .03, .06, (0, .1, .49), HAIR["dark"], 6), cone(.115, .095, .04, (0, -.01, .505), "#7E2F45", 8), ball(.04, (.06, -.05, .535), "#F27EA9")],
    "a4_3": lambda: [*face("warm"), *back_hair(HAIR["brown"]), cone(.138, .15, .035, (0, .008, .448), "#6E5A4B", 9), cone(.15, .075, .045, (0, .014, .487), "#7F6857", 9),
                     box((.15, .075, .016), (0, -.135, .438), "#5A493D", (14, 0, 0))],
    # Electric City: a boater, a wide summer hat, a boater over short fair hair.
    "a5": lambda: [*face("tan"), *back_hair(HAIR["dark"]), *boater(NAVY)],
    "a5_2": lambda: [*face("deep"), *back_hair(HAIR["dark"], .29), *brim_hat("#FFF6E2", "#FFF6E2", "#E66F8C", .21, .09, .07, .452, -8, 11)],
    "a5_3": lambda: [*face("rose"), *back_hair(HAIR["honey"], .3), *boater(RED)],
    # Green City: a cap with a peak, headphones, a tail of hair with a band.
    "a6": lambda: [*face("warm"), *back_hair(HAIR["dark"]), spun(((.136, .43), (.128, .48), (.07, .512)), "#35A58E", 9, .008, True), box((.13, .1, .014), (0, -.15, .437), "#2A8573", (8, 0, 0)), ball(.016, (0, .008, .515), CREAM)],
    "a6_2": lambda: [*face("brown"), *curls("#3A2A28", 3), *(cyl(.045, .03, (s*.138, .005, .372), "#F4F7F8", 6, (0, 90, 0)) for s in (-1, 1)), band("#F08A3C", .15)],
    "a6_3": lambda: [*face("rose"), *hair(HAIR["auburn"]), ball(.055, (0, .165, .43), HAIR["auburn"], 1, (.8, 1, 1.5)), cyl(.034, .03, (0, .143, .455), "#F5C542", 6, (70, 0, 0)), *glasses("#2F6FA8")],
    # Sky City: a smooth white hood with a line of light, a white band with lights at the ears, bright hair.
    "a7": lambda: [*face("tan"), *hair(SHELL, .012, .33, 1.04), halo(.144, .011, .45, GLOW, 10)],
    "a7_2": lambda: [*face("deep"), *hair(HAIR["dark"]), spun_ring(.137, .036, SHELL, .432), *(cyl(.034, .016, (s*.136, .005, .39), GLOW, 6, (0, 90, 0)) for s in (-1, 1))],
    "a7_3": lambda: [*face("rose"), *hair("#8FB6D8", .008, .32, 1.03), ball(.045, (.135, .03, .455), "#8FB6D8"), ball(.045, (-.135, .03, .455), "#8FB6D8"), *(cyl(.034, .014, (s*.115, .012, .45), GLOW, 6, (0, 60*s, 0)) for s in (-1, 1))],
}


def straw_hat():
    """A deep round crown and a short brim that droops, its edge frayed."""
    n = 13
    edge = (.186, .172, .19, .168, .182, .192, .17, .187, .176, .19, .166, .184, .174)
    v = [(r*math.cos(i*tau/n), .012+r*math.sin(i*tau/n), z) for i in range(n) for r, z in ((.112, .462), (edge[i], .436-.012*(i % 3)))]
    brim = c.mesh(v, [(2*i, 2*i+1, 2*((i+1) % n)+1, 2*((i+1) % n)) for i in range(n)], STRAW_D)
    crown = spun(((.128, .448), (.129, .492), (.1, .532), (.05, .552)), STRAW, 9, .012, True)
    band = cyl(.133, .018, (0, .012, .47), "#DDB45C", 9)
    return tilted(-5, brim, crown, band)


def wreath():
    """Leaves that lie flat round the head, each over the next, and three small flowers."""
    n, parts = 11, []
    v, f = [], []
    for i in range(n):
        a = i*tau/n
        at = lambda t, r, z: (.95*r*math.cos(a+t), .026+.95*r*math.sin(a+t), z)
        k = len(v)
        # Tail, tip, lower edge, upper edge and the raised middle; the tip rides over the next leaf's tail.
        v += [at(-.36, .134, .446), at(.42, .152, .45), at(.02, .149, .424), at(.02, .134, .474), at(.02, .157, .451)]
        f += [(k, k+2, k+4), (k+2, k+1, k+4), (k+1, k+3, k+4), (k+3, k, k+4)]
    leaves = c.mesh(v, f, "#6FA843")
    leaves.data.materials.append(c.mat("#98C95A"))
    for i, face_ in enumerate(leaves.data.polygons):
        face_.material_index = i//4 % 2
    for a, color in ((-1.95, "#F6E27A"), (-1.2, "#FFF6E8"), (-.35, "#F29BB4")):
        parts.append(ball(.026, (.147*math.cos(a), .026+.147*math.sin(a), .458), color))
    return [leaves, *parts]


def tilted(angle, *parts):
    for o in parts:
        o.rotation_euler.x = math.radians(angle)
    return parts


def boater(ribbon):
    straw = "#FBE7B2"
    return tilted(-4, cyl(.182, .018, (0, .008, .452), straw, 11), cyl(.116, .07, (0, .008, .492), straw, 8), cyl(.119, .028, (0, .008, .476), ribbon, 8))


def hood(color):
    """A hood round the face, with a soft point behind."""
    return [*hair(color, .012, .3, 1.1), cone(.06, .012, .11, (0, .135, .47), color, 6, (-58, 0, 0)), spun(((.12, .275), (.1, .315)), color, 8, .012)]


def moustache(color):
    return on_face([(-.42, -.3), (-.2, -.36), (0, -.31), (.2, -.36), (.42, -.3), (.2, -.17), (0, -.2), (-.2, -.17)], color, .009)


def spun_ring(r, h, color, z=.435):
    """A band round the head, open above and below."""
    n = 9
    v = [(q*math.cos(i*tau/n), .008+q*math.sin(i*tau/n), zz) for q, zz in ((r, z), (r+.008, z+h/2), (r-.004, z+h)) for i in range(n)]
    return c.mesh(v, [(k*n+i, k*n+(i+1) % n, (k+1)*n+(i+1) % n, (k+1)*n+i) for k in range(2) for i in range(n)], color)


def halo(r, t, z, color, n=12):
    v = [(q*math.cos(i*tau/n), .012+q*math.sin(i*tau/n), z+d) for i in range(n) for q, d in ((r-t, 0), (r, t), (r+t, 0), (r, -t))]
    return c.mesh(v, [(4*i+k, 4*i+(k+1) % 4, 4*((i+1) % n)+(k+1) % 4, 4*((i+1) % n)+k) for i in range(n) for k in range(4)][::-1], color)


def band(color, r):
    """An arc over the head from ear to ear."""
    v, f = [], []
    for i in range(7):
        a = math.pi*i/6
        for y in (-.016, .02):
            v.append((r*math.cos(a), y, .385+r*.92*math.sin(a)))
    f = [(2*i, 2*i+1, 2*i+3, 2*i+2) for i in range(6)]
    return c.mesh(v, f, color)


def curls(color, n=4):
    parts = [*back_hair(color), ball(.075, (0, .02, .5), color)]
    for i in range(n):
        a = i*tau/n+.3
        parts.append(ball(.072, (.078*math.cos(a), .02+.08*math.sin(a), .478), color))
    return parts


def glasses(color):
    parts = []
    for s in (-1, 1):
        n = 7
        rim = [(s*.37+q*math.cos(i*tau/n), -.02+q*1.15*math.sin(i*tau/n)) for q in (.2, .26) for i in range(n)]
        o = on_face(rim, color, .008)
        c.bpy.data.objects.remove(o)
        q = R+.008
        v = [(q*1.02*math.sin(a)*math.cos(e), -q*.97*math.cos(a)*math.cos(e), CZ+q*math.sin(e)) for a, e in rim]
        parts.append(c.mesh(v, [(i, i+n, (i+1) % n+n, (i+1) % n)[::-1] for i in range(n)], color))
    return parts


# ---- Heads that go with every age --------------------------------------------------------------

def head_bun(hands=True):
    return [*face("brown", hands), *hair(HAIR["dark"]), ball(.062, (0, .06, .51), HAIR["dark"]), cyl(.045, .022, (0, .055, .478), RED, 6)]


def head_curls():
    return [*face("deep"), *curls("#46302F"), spun_ring(.134, .028, TEAL, .425)]


def head_elder():
    brow = [oval(s*.37, .3, .15, .05, HAIR["silver"], 5) for s in (-1, 1)]
    return [*face("rose", beard="#EDEFF0", smile=False), *hair(HAIR["silver"], .03, .33, .99), *glasses("#5B4638"), *brow]


def head_child():
    """Two tied bunches; larger for its body than a grown-up's."""
    parts = [*face("rose"), *hair("#C4622E")]
    for s in (-1, 1):
        parts += [ball(.03, (s*.128, .035, .45), RED), ball(.056, (s*.163, .05, .455), "#C4622E", 1, (.9, .9, 1.25))]
    for o in parts:
        points = [o.matrix_basis @ v.co for v in o.data.vertices]
        hand = max(p.z for p in points) < .2
        size = CHILD if hand else .84
        for v, p in zip(o.data.vertices, points):
            v.co = p*size
            v.co.z += 0 if hand else .274*(CHILD-.84)
        o.matrix_basis.identity()
    return parts


def head_farmer(hands=True):
    return [*face("tan", hands), *back_hair(HAIR["brown"]), *brim_hat("#E9C065", "#F4D684", RED, .2, .088, .085, .447, -6), box((.045, .1, .018), (.1, .1, .455), RED, (0, 0, 25))]


def head_baker():
    puff = [ball(.075, (.055*math.cos(i*tau/4), .01+.055*math.sin(i*tau/4), .54), "#FFFFFF") for i in range(4)]
    return [*face("warm"), *back_hair(HAIR["brown"]), cone(.122, .13, .07, (0, .008, .468), CREAM, 9), *puff]


def head_crafter():
    parts = [*face("brown"), *back_hair(HAIR["dark"]), spun(((.136, .432), (.125, .485), (.06, .515)), "#246E6C", 9, .008, True)]
    for s in (-1, 1):
        parts += [cyl(.045, .035, (s*.05, -.118, .462), GOLD, 6, (75, 0, 0)), cyl(.033, .012, (s*.05, -.138, .467), "#BFE6F2", 5, (75, 0, 0))]
    return parts


BODIES = {1: body_1, 2: body_2, 3: body_3, 4: body_4, 5: body_5, 6: body_6, 7: body_7}
MODELS = {
    **{f"citizen_body_a{age}{'_2' if skirt else ''}": (lambda f=f, skirt=skirt: f(skirt), 300) for age, f in BODIES.items() for skirt in (False, True)},
    **{f"citizen_head_{name}": (f, 340) for name, f in HEADS.items()},
    "citizen_head": (head_bun, 340), "citizen_head_2": (head_curls, 340), "citizen_head_elder": (head_elder, 340), "citizen_head_child": (head_child, 340),
    "citizen_head_farmer": (head_farmer, 340), "citizen_head_baker": (head_baker, 340), "citizen_head_crafter": (head_crafter, 340),
}

if __name__ == "__main__":
    for name in c.requested(MODELS):
        build, most = MODELS[name]
        c.reset_scene()
        c.finish_model(name, build(), (1, 1), most)
