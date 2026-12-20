"""Optional Meadowmere defence set. Run like build_nature.py, with mil_* names."""
import math
import os
import random
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as c
import build_nature as nature

# build_buildings generates on import. Select no outputs while borrowing its joinery.
args = sys.argv
sys.argv = [args[0], "--", "mil_only"]
import build_buildings as b
sys.argv = args

box, cyl, cone, ball = c.box, c.cylinder, c.cone, c.sphere
beam, prism = b.beam, b.prism
wood, light, dark = "wood", "wood_light", "wood_dark"
stone, pale, slate = "stone", "stone_light", "stone_dark"
team, iron, gold = "team", "metal_dark", "gold"
blue = ("roof_blue", "#386089", "#608CB2", "#466F99")
red = ("roof_red", "#D46746", "roof_red_dark", "#BE523A")
sides = (-1, 1)


def pennant(x, y, z, far, scale=1):
    h = .63*scale
    cyl(.023*scale, h, (x,y,z+h/2), dark, 5)
    prism([(x,z+.43*h),(x+.72*h,z+.6*h),(x,z+.9*h)], y, .022*scale, team)
    if not far:
        ball(.047*scale,(x,y,z+h),gold)
        beam((x,y-.012,z+.46*h),(x+.67*h,y-.012,z+.6*h),.021*scale,gold)


def crest(x, y, z, r, far=False):
    # A golden seed on a pointed field.
    for size, depth, col in ((1,0,gold),(.85,-.017,team)):
        a = r*size
        prism([(x-a,z-.46*a),(x,z-1.25*a),(x+a,z-.46*a),(x+a,z+a),(x-a,z+a)], y+depth,.026,col)
    if not far:
        box((r*.59,.022,r*.59),(x,y-.039,z),gold,(0,45,0))


def hall(kind, up, far):
    stable = kind == "stables"
    forge = kind == "armoury"
    w, d = (1.45,1.22) if forge else (2.42,1.46)
    y = .17 if forge else .4
    front = y-d/2
    h = (.82 if stable else .92) + (.48 if up else 0)
    colors = red if forge else blue
    box((w+.08,d+.08,.16),(0,y,.08),slate)
    box((w,d,h-.15),(0,y,(h+.15)/2),stone if forge else "plaster_warm")
    if up:
        box((w+.05,d+.05,.49),(0,y,h-.245),"plaster")
        box((w+.15,d+.15,.085),(0,y,h-.5),dark)
    # Rotate the cottage shingle runs to follow the long hall.
    if far:
        c.gable_roof(w+.29,d+.34,.61,(0,y,h),colors[0])
    else:
        before = set(b.parts())
        b.tiles(0,0,h,d/2+.14,w+.27,.54,4,6 if forge else 9,colors)
        tiles = set(b.parts())-before
        b.turn(tiles,-math.pi/2)
        for obj in tiles:
            obj.location.y += y
        c.gable_roof(w,d,.53,(0,y,h),"plaster")
        box((w+.12,.086,.09),(0,front,h),dark)
        for s in sides:
            beam((w/2,y,h+.53),(w/2,y+s*d/2,h),.08,dark)
            for x in (s*w*.48,s*w*.165):
                box((.085,.09,h-.12),(x,front,(h+.12)/2),dark)
            box((.09,.088,h-.13),(w/2,y+s*d*.45,(h+.13)/2),dark)
            if up:
                b.window(s*w*.32,front-.03,h-.245,.28,.29,shutters="pine_light")
        b.window(w/2,y,.52,.32,.31,True,flowers=not forge)
        if up:
            b.window(w/2+.026,y,h-.24,.37,.29,True)
    pennant(0 if up and kind == "barracks" else -w*.31,y,h+.61,far)
    if stable:
        for i in (-1,0,1):
            x = i*.77
            box((.64,.064,.7),(x,front-.03,.435),"hair_dark")
            box((.62,.08,.32),(x,front-.083,.25),wood)
            if not far:
                box((.66,.094,.054),(x,front-.09,.418),light)
                beam((x-.26,front-.132,.12),(x+.26,front-.132,.39),.046,light)
                if i != -1:
                    horse_head(x,front-.16,.663,.91,"#AD5834" if i else "stone_light")
        box((.92,.31,.2),(.47,-1.13,.1),wood)
        box((.82,.25,.03),(.47,-1.13,.201),"water")
        if not far:
            for x in (.12,.82):
                box((.05,.344,.22),(x,-1.13,.11),iron)
            for x in (-1,-.69):
                b.bale(x,-.92,0)
            b.bale(-.852,-.92,.218)
        if up:
            cupola(0,y,h+.48,far)
    else:
        b.entrance(0,front-.032,.069,.59,.79)
        if not far:
            box((.72,.33,.083),(0,front-.13,.042),pale)
        crest(0,front-.244,h+.01,.18,far)
        if forge:
            b.chimney(.46,y+.24,h+.13,h+.88)
            # Anvil on a split log, and a rack of polearms.
            cyl(.16,.235,(.54,-.78,.118),wood,7)
            box((.18,.16,.141),(.54,-.78,.28),iron)
            box((.35,.194,.082),(.54,-.78,.39),"metal")
            cone(.088,0,.186,(.293,-.78,.39),iron,6,(0,-90,0))
            if not far:
                box((.39,.17,.09),(-.55,-.72,.045),dark)
                for i in range(3):
                    spear(-.68+i*.13,-.72,.04,.81+.085*(i%2))
        else:
            for s in sides:
                if not far:
                    b.window(.77*s,front,.5,.36,.34,shutters="pine_light")
                    b.shrub(1.12*s,-.69,.214)
                    b.barrel(.87*s,-.74)
            box((.87,.68,.044),(0,-.91,.026),"#D4AE78")
            if up:
                for s in sides:
                    cupola(s*.91,y,h+.42,far)
            if not far:
                for s in sides:
                    spear(.62*s,-1.17,0,1.02)
                    crest(.62*s,-1.219,.448,.173)


def cupola(x, y, z, far):
    box((.44,.44,.39),(x,y,z+.185),"plaster")
    cone(.46,.052,.41,(x,y,z+.585),blue[1],4,(0,0,45))
    if not far:
        for i in sides:
            box((.065,.45,.22),(x+i*.077,y,z+.235),dark)
            box((.45,.065,.22),(x,y+i*.077,z+.235),dark)
        ball(.062,(x,y,z+.805),gold)


def spear(x,y,z,h):
    cyl(.017*h,.845*h,(x,y,z+.423*h),wood,6)
    cyl(.03*h,.062*h,(x,y,z+.828*h),gold,6)
    cone(.052*h,0,.15*h,(x,y,z+.925*h),"metal",5)


def yard(kind, up, far):
    archery = kind == "archery_range"
    box((2.75,2.65,.045),(0,0,.023),"#D3AE76")
    for s in sides:
        x = s*1.314
        for y in (-1.16,0,1.16):
            box((.109,.109,.49),(x,y,.245),wood)
            if not far:
                cone(.083,.025,.091,(x,y,.532),light,4,(0,0,45))
        for z in ((.33,) if far else (.18,.387)):
            box((.075,2.49,.07),(x,0,z),light)
            box((2.66,.075,.07),(0,1.16,z),light)
        if not far:
            box((.55,.084,.083),(s*1.09,-1.16,.35),light)
            box((.11,.113,.448),(s*.85,-1.16,.224),wood)
            crest(s*1.078,-1.226,.325,.155)
    if up:
        for x in (-1.22,1.22):
            box((.11,.112,1.23),(x,.9,.615),dark)
        c.gable_roof(2.85,1.08,.385,(0,.87,1.21),blue[0] if archery else red[0])
        if not far:
            box((2.86,.09,.108),(0,.34,1.214),dark)
            for i in range(9):
                x = (i-4)*.303
                prism([(x-.146,1.19),(x,1.012),(x+.146,1.19)],.327,.037,team if i%2 else "plaster")
                beam((x,.34,1.228),(x,.87,1.613),.046,blue[1] if archery else red[2])
        pennant(-.96,.87,1.59,far,1.3)
    else:
        pennant(-1.31,1.16,.51,far,1.35)
    for i in ((-1,0,1) if up else (-1,1)):
        x = i*(.79 if up else .63)
        y = .754 if archery else .31-.28*(i==0)
        box((.089,.097,.68),(x,y,.38),dark)
        if archery:
            for r,dy,col in ((.342,0,"roof_thatch"),(.264,.065,"cloth_white"),
                             (.208,.092,"cloth_red"),(.133,.117,"cloth_white"),(.073,.143,"cloth_red")):
                if far and r in (.208,.133):
                    continue
                cyl(r,.084,(x,y-.083-dy,.654),col,10 if not far else 7,(90,0,0))
            if not far:
                for s in sides:
                    beam((x,y,.62),(x+s*.26,y,.045),.065,wood)
                beam((x+.03,y-.24,.66),(x+.178,y-.623,.739),.021,dark)
                box((.48,.064,.017),(x,-.819,.05),"cloth_white")
        else:
            box((.62,.07,.075),(x,y,.641),wood)
            cone(.143,.196,.34,(x,y,.57),"roof_thatch",7)
            ball(.155,(x,y,.861),"plaster_warm")
            if not far:
                cyl(.155,.055,(x,y,.743),team,8)
                cyl(.178,.045,(x,y,.946),wood,8)
                beam((x-.255,y,.52),(x-.255,y,1.062),.045,light)
                crest(x+.217,y-.084,.62,.13)
                cyl(.17,.086,(x,y,.088),wood,7)
    if not far:
        b.barrel(-1,-.73,.155)
        for i in sides:
            beam((-1,-.73,.213),(-1+.11*i,-.73,.738),.034,light)
        b.bale(.913,-.625,0)


def battlements(x,y,z,w,far):
    box((w,w,.12),(x,y,z),slate)
    box((w-.04,w-.04,.088),(x,y,z+.088),pale)
    for s in sides:
        for t in sides:
            box((.19,.19,.19),(x+s*(w-.21)/2,y+t*(w-.21)/2,z+.214),stone)
        if not far:
            box((.153,.167,.18),(x,y+s*(w-.19)/2,z+.211),stone)
            box((.167,.153,.18),(x+s*(w-.19)/2,y,z+.211),stone)


def wall_arm(x,y,side,far):
    # Same boundary section as stone_wall. Corner arms point west and north.
    for i,col in enumerate((stone,"#998E7D","#8D8676")):
        w = .31 if side else .27
        d = .27 if side else .31
        if far:
            box((w,d,.45),(x,y,.225),stone)
            return
        c.bevel(box((w,d,.157),(x,y,.079+i*.15),col),.022)


def masonry(x,h,w,far):
    box((w,w,h),(x,0,h/2),stone)
    box((w+.086,w+.086,.19),(x,0,.095),slate)
    if far:
        return
    for i in range(int(h/.23)):
        a,d = (.184,.118) if i%2 else (.118,.184)
        for s in sides:
            box((a,d,.208),(x+s*(w-a+.033)/2,-(w-d+.033)/2,.114+i*.23),pale)
        box((a,d,.208),(x+(w-a+.033)/2,(w-d+.033)/2,.114+i*.23),pale)
    for z in (.562,h-.242) if h>1.38 else (h-.226,):
        box((.073,w+.014,.228),(x,0,z),"window_dark")
        box((w+.014,.073,.228),(x,0,z),"window_dark")


def tower(kind,up,far):
    if kind == "gatehouse":
        h = 1.57 if up else 1.21
        for s in sides:
            wall_arm(s*1.365,0,False,far)
            x = s*.937
            masonry(x,h,.686,far)
            battlements(x,0,h,.82,far)
            if up:
                cone(.695,.058,.611,(x,0,h+.51),blue[0],4,(0,0,45))
                pennant(x,0,h+.805,far,.86)
            if not far:
                crest(x,-.391,.624,.189)
            # Stepped springers leave a clear passage below the raised grille.
            for i in range(3):
                box((.19,.6,.145),(s*(.563-i*.093),0,.771+i*.097),pale)
        box((1.33,.604,.271),(0,0,1.063),stone)
        box((1.33,.659,.079),(0,0,1.205),dark)
        if up:
            box((1.33,.614,.32),(0,0,1.38),"plaster")
            c.gable_roof(1.34,.82,.257,(0,0,1.533),blue[1])
        else:
            pennant(0,0,1.214,far)
        if not far:
            for i in range(-3,4):
                x = i*.142
                box((.045,.043,.234),(x,-.212,.89),iron)
                cone(0,.042,.089,(x,-.212,.743),iron,4)
                if up:
                    box((.056,.636,.32),(x,0,1.38),dark)
            crest(0,-.349,1.118,.156)
        return

    corner = kind == "wall_tower"
    timber = kind == "watchtower"
    h = (.82 if corner else 1.34) + (.34 if up else 0)
    if corner:
        wall_arm(-.365,0,False,far)
        wall_arm(0,.365,True,far)
    if timber:
        for s in sides:
            for t in sides:
                x,y = s*.266,t*.266
                box((.115,.115,h),(x,y,h/2),wood)
                if not far:
                    box((.156,.156,.147),(x,y,.074),stone)
                    for z in (.23,h-.152):
                        box((.13,.13,.064),(x,y,z),dark)
            beam((s*.27,-.27,.163),(-s*.27,-.27,h-.113),.071,light)
            beam((.27,s*.27,.154),(.27,-s*.27,h-.116),.074,light)
        if not far:
            for z in range(7):
                box((.486,.059,.055),(0,.277,.179+z*.167),light)
        box((.92,.92,.12),(0,0,h),dark)
        for s in sides:
            box((.886,.072,.252),(0,s*.405,h+.172),wood)
            box((.073,.883,.25),(s*.405,0,h+.173),wood)
            if not far:
                box((.924,.092,.053),(0,s*.414,h+.298),light)
                box((.092,.924,.053),(s*.414,0,h+.298),light)
    else:
        masonry(0,h,.662,far)
        battlements(0,0,h,.899,far)
    if up and not corner:
        for s in sides:
            for t in sides:
                box((.072,.072,.567),(s*.337,t*.337,h+.422),dark)
        cone(.796,.049,.53,(0,0,h+.942),red[0] if timber else blue[1],4,(0,0,45))
        if not far:
            cone(.812,.773,.074,(0,0,h+.667),dark,4,(0,0,45))
            for s in sides:
                for t in sides:
                    beam((s*.552,t*.552,h+.709),(0,0,h+1.23),.043,light if timber else blue[2])
        pennant(0,0,h+1.22,far)
    else:
        pennant(-.083,0,h+.132,far)
    if not far:
        crest(0,-.481,h+.081,.17)


def horse_head(x,y,z,k,bay):
    mane = "#492E2A"
    def at(a,d,h):
        return (x+k*a,y+k*d,z+k*h)
    ball(.159*k,at(0,0,0),bay,1,(.91,1.102,1.037))
    ball(.122*k,at(0,-.122,-.084),"plaster_warm",1,(1,1.038,.821))
    ball(.096*k,at(0,0,.109),mane,1,(1,1,.703))
    for s in sides:
        cone(.053*k,.012*k,.164*k,at(s*.078,.071,.155),bay,5,(-12,s*17,0))
        ball(.027*k,at(s*.121,-.059,.017),"black")
        ball(.017*k,at(s*.068,-.209,-.067),dark)
        beam(at(s*.102,.052,.087),at(s*.148,-.007,-.081),.037*k,"roof_red_dark")
        ball(.031*k,at(s*.151,-.006,-.071),gold)


buildings = {
    "barracks": (hall,3,3), "stables": (hall,3,3), "armoury": (hall,2,2),
    "training_yard": (yard,3,3), "archery_range": (yard,3,3),
    "gatehouse": (tower,3,1), "wall_tower": (tower,1,1),
    "watchtower": (tower,1,1), "guard_tower": (tower,1,1),
}


def generate(name, build, footprint=(1,1), budget=2500):
    key = "mil_"+name
    if c.requested([key]):
        c.reset_scene()
        build()
        stats = c.finish_model(key,b.parts(),footprint,budget)
        assert not stats["problems"], stats


def moving(name,pivot,objects):
    c.moving(name,pivot,b.ACROSS,objects)


for kind,(build,w,d) in buildings.items():
    for up in (False,True):
        for far in (False,True):
            name = kind + ("_2" if up else "") + ("_far" if far else "")
            generate(name,lambda: build(kind,up,far),(w,d),600 if far else 2500)


def horse():
    bay, mane = "#AD5834", "#492E2A"
    ball(.162,(0,.021,.259),bay,1,(.784,1.36,.916))
    ball(.132,(0,-.114,.358),bay,1,(.71,.699,1.26)).rotation_euler.x = .404
    ball(.088,(0,-.073,.42),mane,1,(.729,.652,1.666)).rotation_euler.x = .498
    ball(.073,(0,.228,.228),mane,1,(.94,.88,1.91)).rotation_euler.x = .42
    horse_head(0,-.212,.472,.66,bay)
    for s in sides:
        for y in (-.094,.14):
            box((.061,.064,.2),(s*.063,y,.164),bay)
            box((.057,.061,.065),(s*.063,y,.071),"plaster")
            box((.068,.08,.047),(s*.063,y-.006,.0235),mane)
        beam((s*.103,-.201,.418),(s*.129,.036,.423),.014,dark)
        box((.021,.181,.133),(s*.12,.038,.326),team)
        box((.022,.182,.017),(s*.12,.038,.263),gold)
    ball(.112,(0,.03,.377),dark,1,(1.16,1.24,.45))


def unit(kind):
    rider = kind == "rider"
    bow = kind == "archer"
    shield = kind == "shield_bearer"
    flag = kind == "standard_bearer"
    lift = .286 if rider else 0
    if rider:
        horse()
        moving("horse",(0,0,0),b.parts())
    body = nature.citizen_body()
    for obj in body:
        obj.location.z += lift
        if obj.active_material.name == "white":
            obj.active_material = c.mat(team)
    # Replace the two citizen sleeves. The citizen head includes the matching hands.
    for s,leg,shoe,sleeve in ((-1,*body[4:7]),(1,*body[7:])):
        bpy.data.objects.remove(sleeve,do_unlink=True)
        leg.active_material = c.mat(iron)
        if rider:
            leg.location.x = shoe.location.x = s*.137
        else:
            moving("leg_"+("left" if s>0 else "right"),(s*.045,0,.139),[leg,shoe])
    body[2].active_material = c.mat(gold)
    body[3].active_material = c.mat("cloth_white")
    head = nature.citizen_head(2 if bow else 10 if flag else 1)
    hands = [obj for obj in head if obj.location.z < .2]
    for obj in head:
        obj.location.z += lift
    if not (bow or flag):
        cone(.157,.103,.076,(0,.004,lift+.466),"metal",9)
        cyl(.163,.027,(0,.004,lift+.433),iron,9)
        if rider or shield:
            ball(.073,(0,.039,lift+.524),team,1,(.54,1.56,.75))
            ball(.035,(0,-.147,lift+.449),gold)
    if bow:
        cyl(.047,.218,(-.077,.099,.23),dark,7,(0,-18,0))
        for i in range(3):
            x = -.135+i*.027
            beam((-.073,.106,.26),(x,.121,.396),.012,light)
            box((.023,.023,.052),(x,.121,.389),"cloth_white",(0,-18,0))

    for s,hand in zip(sides,hands):
        active = s == 1
        x = s*(.197 if rider or flag or bow else .172)
        y = (-.075 if flag or rider else -.127) if active else -.07
        z = lift+(.221 if active else .175)
        hand.location = (x,y,z)
        shoulder = (s*.081,0,lift+.242)
        sleeve = beam(shoulder,hand.location,.069,iron if shield else "cloth_white")
        cuff = ball(.048,(s*.098,-.009,lift+.24),team)
        moving("arm_"+("left" if active else "right"),shoulder,[sleeve,cuff,hand])

    before = set(b.parts())
    if shield:
        crest(x,y-.061,z,.141)
        ball(.032,(x,y-.11,z),gold)
        weapon = "shield"
    elif bow:
        for s in sides:
            beam((x,y,z),(x,y+.027,z+s*.113),.019,wood)
            beam((x,y+.027,z+s*.113),(x,y+.107,z+s*.205),.016,light)
        beam((x,y+.107,z-.205),(x,y+.107,z+.205),.006,"cloth_white")
        beam((x+.022,y-.16,z),(x+.022,y+.14,z),.011,dark)
        cone(.024,0,.058,(x+.022,y-.18,z),"metal",4,(90,0,0))
        weapon = "bow"
    elif flag:
        cyl(.014,.832,(x,y,.45),wood,6)
        ball(.034,(x,y,.881),gold)
        box((.369,.023,.025),(x+.138,y,.812),gold)
        crest(x+.159,y,.656,.129)
        weapon = "standard"
    elif rider:
        prism([(x-.022,z+.076),(x+.022,z+.076),(x+.024,z+.352),
               (x,z+.416),(x-.024,z+.352)],y,.018,"metal")
        cyl(.016,.164,(x,y,z),dark,6)
        box((.143,.035,.028),(x,y,z+.073),gold)
        ball(.024,(x,y,z-.09),gold)
        weapon = "sword"
    else:
        spear(x,y,.019,.726)
        weapon = "spear"
    moving(weapon,(x,y,z),set(b.parts())-before)


def siege(kind):
    ram = kind == "battering_ram"
    ladder = kind == "ladder_cart"
    box((.531,.772,.078),(0,0,.206),wood)
    for s in sides:
        box((.074,.93,.087),(s*.237,0,.249),dark)
        y = s*.292
        before = set(b.parts())
        for x in sides:
            cyl(.159,.071,(x*.306,y,.159),iron,9,(0,90,0))
            cyl(.128,.022,(x*.344,y,.159),light,9,(0,90,0))
            cyl(.045,.043,(x*.363,y,.159),dark,6,(0,90,0))
        moving("wheels_"+("back" if s>0 else "front"),(0,y,.159),set(b.parts())-before)
    if ram:
        for s in sides:
            for t in sides:
                beam((s*.232,t*.281,.25),(0,t*.281,.807),.062,light)
        c.gable_roof(.646,.867,.223,(0,0,.61),"roof_red","y")
        box((.068,.923,.055),(0,0,.833),dark)
        for y in (-.278,.278):
            box((.037,.044,.227),(0,y,.56),iron)
        before = set(b.parts())
        cyl(.104,1.015,(0,-.054,.426),wood,8,(90,0,0))
        for y in (-.515,-.269,.269,.413):
            cyl(.118,.066,(0,y,.426),iron,8,(90,0,0))
        cone(.126,.083,.089,(0,-.569,.426),"metal",8,(90,0,0))
        moving("log",(0,0,.673),set(b.parts())-before)
    elif ladder:
        for s in sides:
            beam((s*.219,.253,.258),(s*.219,.194,.819),.065,wood)
            beam((s*.219,-.18,.258),(s*.219,.194,.819),.06,light)
        cyl(.047,.544,(0,.195,.818),iron,7,(0,90,0))
        before = set(b.parts())
        for s in sides:
            beam((s*.158,-.26,.259),(s*.158,.585,1.301),.056,wood)
        for i in range(8):
            box((.334,.047,.044),(0,-.194+.101*i,.34+.124*i),light)
        moving("ladder",(0,.195,.818),set(b.parts())-before)
    else:
        for s in sides:
            for t in sides:
                beam((s*.214,t*.257,.252),(s*.214,-.116,.61),.073,light)
        cyl(.064,.613,(0,-.116,.61),iron,8,(0,90,0))
        before = set(b.parts())
        beam((0,-.35,.339),(0,.302,1.104),.084,wood)
        box((.235,.167,.174),(0,-.334,.378),slate,(47,0,0))
        cone(.083,.169,.127,(0,.314,1.094),dark,8)
        ball(.136,(0,.316,1.164),stone)
        moving("arm",(0,-.116,.61),set(b.parts())-before)


def debris(size,ruin):
    rng = random.Random(723+size)
    # Keep damage at the outside edge so a standing building won't hide it.
    for side in sides:
        for i in range(size+1):
            a = (i/size-.5)*(size-.58)+rng.uniform(-.061,.061)
            edge = size/2-rng.uniform(.073,.136)
            x,y = (a,-edge) if side<0 else (edge,a)
            burn = ball(.18,(x,y,.013),"#503B32",1,(1.39,1,.08))
            if side>0:
                burn.rotation_euler.z = math.pi/2
            if i%2 or side<0:
                angle = rng.uniform(-23,23)+(90 if side>0 else 0)
                box((.37,.066,.047),(x,y,.069),"#864925",(0,14,angle))
                box((.22,.052,.053),(x-.035,y+.032,.055),dark,(0,-9,angle+31))
            if not i%2 or side>0:
                for j in range(3):
                    box((.093,.128,.037),(x+(.103-.091*j if side<0 else -.081*j),y+.047*j,.039+.014*j),
                        red[j],(12,0,rng.randrange(180)))
    if ruin:
        for i in range(10*size):
            t = i*2.4
            r = .39*size*math.sqrt(i/(10*size))
            x,y = r*math.cos(t),r*math.sin(t)
            h = .22+.18*size-.46*r
            ball(.231+.032*(size-1),(x,y,h*.493),rng.choice([stone,slate,"#756D60",pale]),1,
                 (1.16,.94,h*.493/(.231+.032*(size-1))))
            if i%4 == 0:
                box((.424,.091,.091),(x,y,max(.121,h*.86)),wood,(0,21,rng.randrange(180)))


for kind in ("militia","archer","shield_bearer","rider","standard_bearer"):
    generate(kind,lambda: unit(kind),budget=1300 if kind=="rider" else 850)
for kind in ("battering_ram","catapult","ladder_cart"):
    generate(kind,lambda: siege(kind),budget=900)
for size in (1,2,3):
    for ruin in (False,True):
        generate(("rubble_" if ruin else "damage_")+str(size),
                 lambda: debris(size,ruin),(size,size),1300)
