"""Generate the Meadowmere buildings, props and app icon in Blender."""
import math
import os
import sys
from contextlib import contextmanager

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as c

box, cyl, cone, ball = c.box, c.cylinder, c.cone, c.sphere
wood, dark, light = "wood", "wood_dark", "wood_light"
stone, pale, slate = "stone", "stone_light", "stone_dark"
gold = "gold"


def parts():
    return [o for o in bpy.context.scene.objects if o.type == "MESH"]


UP = (0,0,1)
ACROSS = (1,0,0)
FRONT = (0,-1,0)


@contextmanager
def moving(name, pivot, axis):
    before = set(parts())
    yield
    c.moving(name, pivot, axis, set(parts())-before)


def turn(objects, angle):
    rotation = Matrix.Rotation(angle,3,'Z')
    for obj in objects:
        obj.location.rotate(rotation)
        obj.rotation_euler.z += angle


def prism(points, y, depth, color):
    # Counterclockwise outline in the front elevation.
    n = len(points)
    verts = [(x, v, z) for v in (y-depth/2, y+depth/2) for x, z in points]
    faces = [tuple(range(n)), tuple(reversed(range(n, 2*n)))]
    for i in range(n):
        j = (i+1) % n
        faces.append((i, n+i, n+j, j))
    return c.mesh(verts, faces, color)


def beam(a, b, width, color):
    v = Vector(b)-Vector(a)
    obj = box((width, width, v.length), Vector(a)+v/2, color)
    obj.rotation_euler = v.to_track_quat('Z', 'Y').to_euler()
    return obj


def arch(x, y, z, w, h, color, depth=.04):
    r = w/2
    arc = [(x+r*math.cos(i*math.pi/6), z+h-r+r*math.sin(i*math.pi/6)) for i in range(7)]
    prism([(x-r,z),(x+r,z)] + arc, y, depth, color)


def entrance(x, y, z, w, h, color=wood):
    arch(x, y-.014, z, w+.026, h+.014, dark, .06)
    with moving("door", (x-w/2+.045,y-.067,z), UP):
        arch(x, y-.052, z, w-.09, h-.05, color)
        for dz in (.12, h*.56):
            box((w*.24,.025,.032), (x-w*.29,y-.074,z+dz), "metal_dark")
        ball(.034,(x+w*.22,y-.08,z+h*.39),gold)


ROOFS = {
    "timber": ["#824528","#E6A754","#C27C39","#D28B46"],
    "stone": ["#293F5B","#597B99","#456180","#698DA7"],
    "brick": ["#822E32","#DD5934","#A93629","#F47745"],
}
WALLS = {"timber": "#FFD38A", "stone": "#A69F92", "brick": "#B34B36"}


# Half a joint between bricks, boards, slates and planks. 0 in the later ages (see `sturdy` in agekit.py).
JOINT = [.007]


def wall(style, size, loc, original):
    box(size,loc,WALLS.get(style,original))
    if not style:
        return
    w,d,h = size
    x,y,z = loc
    # Broad horizontal siding, broken courses of hill stone, or running bond.
    # Only the south and east elevations need the individual faces.
    width,height,colors = {
        "timber": (3,.14,("#F4BA69","#E9A15B")),
        "stone": (.32,.174,("#C6C1AE","#B3B3A8","#D7CDB5","#BAB6A4")),
        "brick": (.225,.106,("#DA6545","#CC5136","#B64734","#E47853")),
    }[style]
    for side,length in ((False,w),(True,d)):
        verts,faces,indices = [],[],[]
        rows = round(h/height)
        for i in range(rows):
            a = -length/2
            j = 0
            while a < length/2-.015:
                step = width
                if style == "stone":
                    step += .057*((3*i+2*j)%5-2)
                if style != "timber" and i%2 and j == 0:
                    step *= .5
                b = min(length/2,a+step)
                if style != "timber" and (i+2*j)%3 == 0:
                    a = b
                    j += 1
                    continue
                g = JOINT[0]
                lo = -h/2+h*i/rows+g
                hi = -h/2+h*(i+1)/rows-g
                k = len(verts)
                for u,v in ((a+g,lo),(b-g,lo),(b-g,hi),(a+g,hi)):
                    verts.append((w/2+.004,u,v) if side else (u,-d/2-.004,v))
                faces.append((k,k+1,k+2,k+3))
                indices.append((i*3+j*7+i*j)%len(colors))
                a = b
                j += 1
        panel = c.mesh(verts,faces,loc=(x,y,z))
        for col in colors:
            panel.data.materials.append(c.mat(col))
        for p,index in zip(panel.data.polygons,indices):
            p.material_index = index


def window(x, y, z, w=.32, h=.32, side=False, shutters=None, flowers=False, reverse=False, style=None):
    def pos(u, d, v):
        if reverse:
            d = -d
        return (x+d,y+u,z+v) if side else (x+u,y-d,z+v)

    def board(a, b, t, u, d, v, col):
        if style and t < .04:
            # The thin glazing bars and shutter straps sit flush against the face.
            c.mesh([pos(u+i*a/2,d+t/2,v+j*b/2) for i,j in ((-1,-1),(1,-1),(1,1),(-1,1))],
                   [(0,1,2,3)],col)
        else:
            box((t,a,b) if side else (a,t,b),pos(u,d,v),col)

    # Sunlit panes, deep casings and a pale projecting stone sill.
    board(w+.048,h+.044,.064,0,.018,0,"#53372A")
    board(w-.025,h-.025,.033,0,.054,0,"#FFC35B" if side else "#FFDE86")
    sash = style == "brick"
    frame = "#FFF1CB" if sash else "#935131"
    board(.037,h-.024,.034,0,.075,0,frame)
    board(w-.021,.052 if sash else .041,.036,0,.079,.019,frame)
    if sash:
        board(w+.075,.058,.105,0,.045,h/2,frame)
        shutters = None
    elif style == "stone" and shutters:
        shutters = "#425779"
    board(w+.127,.083,.182,0,.079,-h/2,"#FFEBBA")
    if shutters:
        for s in (-1,1):
            board(w*.37,h+.044,.073,s*w*.76,.031,0,"#1E8880" if shutters=="pine_light" else shutters)
            for v in (-.32,.32):
                board(w*.37,.044,.032,s*w*.76,.075,h*v,"#174E49")
    if flowers:
        board(w+.104,.127,.173,0,.138,-h/2-.034,"#B34B34")
        board(w+.129,.048,.187,0,.138,-h/2+.013,"#EF9342")
        ball(.097,pos(0,.149,-h/2+.046),"leaf_dark",scale=(w*6,1,.77))
        for i,col in enumerate(("flower_pink","flower_yellow","flower_red")):
            ball(.078,pos((i-1)*w*.408,.184,-h/2+.103+.044*(i%2)),col)


def barrel(x,y,r=.13,z=0):
    cone(r*.84,r,r,(x,y,z+r*.5),wood,7)
    cone(r,r*.84,r,(x,y,z+r*1.5),wood,7)
    for k in (.35,1.65):
        cyl(.95*r,r*.23,(x,y,z+r*k),"metal_dark",7)
    cyl(.75*r,.026,(x,y,z+2*r),light,7)


def shrub(x,y,r):
    for dx,dy,h,col in ((-.4,0,.78,"leaf"),(.35,.12,1,"leaf_light"),(.1,-.4,.62,"hedge")):
        ball(r*.72,(x+dx*r,y+dy*r,r*(.72+.24*(h-.62))),col)


def tiles(x,y,z,span,depth,rise,rows,cols,colors):
    angle = math.degrees(math.atan2(rise,span))
    length = math.hypot(span,rise)
    for s in (-1,1):
        rot = (0,s*angle,0)
        box((length+.064,depth+.053,.158),(x+s*span/2,y,z+rise/2),"#D9954D",rot)
        box((length*.24,depth-.01,.057),(x+s*span*.12,y,z+rise*.88+.065),colors[0],rot)
        for i in range(rows):
            f = (i+.5)/rows
            a = x+s*(span*f+.047)
            b = z+rise*(1-f)+.067
            for j in range(cols if s>0 else 1):
                size = depth/cols if s>0 else depth
                tint = colors[(i*3+j*7+i*j)%len(colors)]
                # Expose only the top, downhill lip and outer ends of each shingle.
                u, v = length/rows/2+.026, size/2-.007
                verts = [(dx,dy,dz) for dz in (-.038,.038)
                         for dx,dy in ((-u,-v),(u,-v),(u,v),(-u,v))]
                faces = [(4,5,6,7), (1,2,6,5) if s>0 else (3,0,4,7)]
                if i == 0:
                    faces.append((3,0,4,7) if s>0 else (1,2,6,5))
                if j == 0:
                    faces.append((0,1,5,4))
                if j == cols-1 or s<0:
                    faces.append((2,3,7,6))
                tile = c.mesh(verts,faces,tint,(a,y-depth/2+size*(j+.5),b))
                tile.data.materials.append(c.mat(dark))
                tile.data.polygons[1].material_index = 1
                tile.rotation_euler.y = s*math.radians(angle-5)
    cyl(.097,depth+.05,(x,y,z+rise+.061),colors[0],8,(90,0,0))


def chimney(x,y,base,top):
    box((.22,.23,top-base),(x,y,(base+top)/2),"brick")
    box((.28,.29,.084),(x,y,top-.04),pale)
    box((.17,.18,.025),(x,y,top),"soil_dark")


def cottage(style=None):
    box((1.56,1.445,.211),(0,0,.106),slate)
    wall(style,(1.5,1.4,.69),(0,0,.5),"plaster")
    c.gable_roof(1.5,1.4,.62,(0,0,.845),WALLS.get(style,"plaster"),"y")
    for x in (-.72,.72,-.045):
        box((.078,.08,.74),(x,-.69,.51),dark)
    for y in (0,.66):
        box((.08,.08,.71),(.73,y,.51),dark)
    box((1.56,.08,.073),(0,-.7,.83),dark)
    box((.08,1.41,.073),(.74,0,.826),dark)
    entrance(-.38,-.7,.1,.45,.665)
    with moving("door", (-.56,-.767,.1), UP):
        for i in (-1,0,1):
            box((.072,.023,.49),(-.38+i*.09,-.765,.347),light if i==0 else "#BC8148")
    for i in range(2):
        box((.55-i*.06,.28-i*.11,.06),(-.38,-.846+i*.054,.03+.06*i),pale)
    # A little teal shingle hood over the front step.
    for i in (-1,0,1):
        box((.21,.315,.074),(-.38+i*.207,-.843,.801),"#248980" if i else "#37A597",(19,0,0))
    box((.655,.071,.078),(-.38,-.989,.745),"#FFDC98")
    for x in (-.641,-.119):
        beam((x,-.733,.53),(x,-.943,.737),.052,dark)
    window(.335,-.7,.515,shutters="pine_light",flowers=True,style=style)
    for y in (-.335,.335):
        window(.75,y,.486,side=True,shutters="pine_light",flowers=True,style=style)
    cyl(.135,.052,(0,-.723,1.07),dark,12,(90,0,0))
    cyl(.096,.025,(0,-.758,1.07),"#FFCF55",12,(90,0,0))
    for w,h in ((.196,.026),(.026,.196)):
        box((w,.032,h),(0,-.774,1.07),dark)
    for s in (-1,1):
        beam((s*.23,-.707,.85),(s*.49,-.707,1.063),.056,dark)
    tiles(0,0,.79,.91,1.71,.731,5,7,ROOFS.get(style,["#A5352A","#F27C45","#CB4730","#E35C35"]))
    if style:
        for s in (-1,1):
            beam((0,-.9,1.56),(s*.931,-.9,.811),.082,pale if style != "timber" else dark)
    chimney(.36,.39,1.11,1.675)
    for i in range(5):
        box((.297,.102,.169),(.32*i-.64,-.735,.104),"#EBD8B4" if i%2 else "#AB9980")
    for i in range(5):
        box((.108,.263,.169),(.778,.286*i-.572,.104),"#EBD8B4" if i%2 else "#AB9980")
    for k in range(3):
        box((.088,.032,.044),(.306+.082*(k%2),.267,1.35+k*.096),"roof_orange")
        box((.032,.095,.044),(.478,.35+.08*(k%2),1.34+k*.096),"roof_red_dark")
    for j in range(1,6,2 if style else 1):
        cyl(.104,.039,(0,-.855+j*.285,1.582),gold if style else "roof_red_dark",8,(90,0,0))
    barrel(.844,-.8)
    shrub(-.78,-.824,.164)
    shrub(.83,.8,.145)
    for u,v in ((.46,.065),(.59,.065),(.525,.17)):
        cyl(.065,.206,(.89,u,v),dark,8,(0,90,0))
        cyl(.048,.022,(.988,u,v),light,8,(0,90,0))
    for i in range(3):
        ball(.043,(-.83+.061*i,-.869,.17+.032*(i%2)),"flower_yellow")


LAMP_GLASS = "#FFDC76"  # glows after dark (LIT_COLORS in src/render/pack.ts)

# What is planted for show takes the greens of the trees and bushes beside it (art/woods.py): the greens of common.py are
# bluer and brighter, and stood out like plastic.
PLANTED = {"leaf": "#7FA847", "leaf_light": "#A6C65C", "leaf_dark": "#4E7A34", "hedge": "#648E3C"}
PLANTS = ("garden", "rose_bush", "topiary", "flower_arch", "chapel")


COMMON = {key: c.PALETTE[key] for key in PLANTED}


def generate(name, build, size, budget, yard=None):
    if c.requested([name]):
        c.reset_scene()
        if name in PLANTS:
            c.PALETTE.update(PLANTED)  # reset below: every model names its colours itself
        try:
            build()
        finally:
            c.PALETTE.update(COMMON)
        c.finish_model(name,parts(),size if isinstance(size,tuple) else (size,size),budget,yard=yard)


def era_models(name, build, size=2, styles=ROOFS, budget=2500):
    generate(name,build,size,budget)
    for style in styles:
        generate(name+"_"+style,lambda: build(style),size,budget)


era_models("cottage",cottage)

blue = "roof_blue"
navy = "#324E72"


def townhall():
    box((2.46,1.99,.15),(0,0,.075),slate)
    box((2.38,1.92,.72),(0,0,.5),stone)
    box((2.45,1.98,.58),(0,0,1.138),"plaster")
    box((2.54,2.06,.095),(0,0,.856),dark)
    c.gable_roof(2.45,1.98,.52,(0,0,1.428),"plaster")
    for x in (-1.194,-.496,.496,1.194):
        box((.09,.094,.63),(x,-.982,1.17),dark)
    for y in (-.36,.36,.96):
        box((.094,.09,.63),(1.218,y,1.17),dark)
    for x in (-.84,.84):
        window(x,-.96,.47,.36,.414)
        window(x,-.99,1.166,.395,.36,flowers=True)
    for y in (-.65,0,.65):
        window(1.19,y,.466,.32,.412,True)
        window(1.225,y,1.164,.34,.359,True)
    box((.093,2.045,.083),(1.216,0,1.427),dark)
    box((.083,.083,.51),(1.22,0,1.666),dark)
    for s in (-1,1):
        beam((1.216,s*.109,1.45),(1.216,s*.497,1.694),.07,dark)
        for i in range(4):
            box((.181 if i%2 else .237,.227 if i%2 else .167,.159),
                (s*1.128,-.912,.245+i*.17),pale)
    for y in (-.334,.334,.913):
        box((.15,.105,.71),(1.168,y,.479),pale)
    for y in (-.358,.358):
        with moving("banner_left" if y<0 else "banner_right", (1.29,y,1.394), FRONT):
            box((.064,.186,.451),(1.29,y,1.159),"cloth_red")
            box((.03,.115,.115),(1.33,y,1.189),gold,(45,0,0))
        box((.093,.246,.046),(1.29,y,1.394),gold)
    for x in (-1.23,-.611,.611,1.23):
        cyl(.108,.064,(x,0,2.076),gold,6,(0,90,0))
    roof_start = set(parts())
    tiles(0,0,1.395,1.155,2.78,.62,5,8,[blue,"#5D91BD","#5787B6","#416DA2"])
    for obj in set(parts())-roof_start:
        obj.location.x,obj.location.y = obj.location.y,-obj.location.x
        obj.rotation_euler.z -= math.pi/2

    box((.82,.88,1.125),(0,-.896,1.428),"plaster_warm")
    box((.88,.934,.11),(0,-.896,1.945),dark)
    box((.979,.98,.055),(0,-.896,2.01),navy)
    box((.918,.947,.03),(0,-.896,1.962),gold)
    cone(.758,.39,.129,(0,-.896,2.091),navy,4,(0,0,45))
    cone(.526,.098,.199,(0,-.896,2.221),blue,4,(0,0,45))
    for s in (-1,1):
        beam((s*.356,-1.252,2.127),(0,-.896,2.357),.036,gold)
        box((.044,.098,.327),(.424,-1.119+s*.112,1.636),navy)
        box((.029,.058,.226),(.451,-1.119+s*.112,1.636),"glass")
    box((.104,.461,.076),(.422,-1.119,1.439),light)
    cyl(.026,.31,(0,-.896,2.422),dark,8)
    with moving("flag", (0,-.896,2.47), UP):
        prism([(0,2.381),(.51,2.407),(.381,2.489),(.51,2.575),(0,2.558)],-.896,.032,"cloth_red")
    ball(.044,(0,-.896,2.555),gold)
    for x in (-.37,.37):
        box((.086,.08,1.06),(x,-1.332,1.407),dark)
    cyl(.244,.08,(0,-1.356,1.572),navy,12,(90,0,0))
    cyl(.21,.047,(0,-1.403,1.572),"cloth_white",12,(90,0,0))
    for i in range(12):
        a = math.pi*i/6
        c.mesh([(-.012,0,-.022),(.012,0,-.022),(.012,0,.022),(-.012,0,.022)],
               [(0,1,2,3)],gold if i%3 else navy,
               (.171*math.sin(a),-1.432,1.572+.171*math.cos(a))).rotation_euler.y = a
    for x,z in ((-.096,1.652),(.11,1.694)):
        beam((0,-1.445,1.572),(x,-1.445,z),.029,navy)
    ball(.036,(0,-1.467,1.572),gold)
    for i in range(3):
        box((1.14-.095*i,.53-.124*i,.066),(0,-1.225+.062*i,.033+.066*i),pale)
        box((.503,.136,.077),(0,-1.434+.124*i,.036+.066*i),"cloth_red")
        for s in (-1,1):
            c.mesh([(-.019,-.069,-.074),(.019,-.069,-.074),(.019,-.069,0),(-.019,-.069,0),
                    (.019,.069,0),(-.019,.069,0)],[(0,1,2,3),(3,2,4,5)],gold,
                   (s*.209,-1.434+.124*i,.077+.066*i))
    box((.897,.43,.094),(0,-1.161,.926),pale)
    box((.906,.45,.064),(0,-1.161,.998),navy)
    for s in (-1,1):
        box((.117,.122,.694),(s*.387,-1.266,.539),pale)
        box((.164,.163,.098),(s*.387,-1.266,.819),stone)
    arch(0,-1,.189,.81,.783,dark,.15)
    with moving("door", (-.34,-1.09,.189), UP):
        arch(0,-1.09,.189,.681,.718,wood,.062)
        box((.037,.03,.715),(0,-1.127,.544),dark)
        for s in (-1,1):
            ball(.041,(s*.087,-1.16,.487),gold)
            for z in (.327,.659):
                box((.168,.032,.047),(s*.249,-1.132,z),"metal_dark")
    for s in (-1,1):
        box((.135,.21,.88),(s*.447,-1.014,.44),pale)
        shrub(s*1.103,-1.216,.209)
        c.mesh([(0,0,-.087),(.087,0,0),(0,0,.087),(-.087,0,0)],
               [(0,1,2,3)],gold,(s*.385,-1.351,.812))


generate("townhall",townhall,3,2500)

def ring(n, inner, outer, z, h, colors, offset=0):
    for i in range(n):
        a = (i+offset)*math.tau/n+.007
        b = (i+1+offset)*math.tau/n-.007
        verts = [(r*math.cos(t),r*math.sin(t),v) for v in (z,z+h)
                 for r,t in ((inner,a),(outer,a),(outer,b),(inner,b))]
        c.mesh(verts,[(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],colors[i%len(colors)])


def well(upgraded=False,style=None):
    n = 9 if upgraded else 12
    ring(n,.26,.353,0,.09,[slate,stone,slate])
    ring(n,.26,.35,.09,.116,["brick","roof_red"] if style == "brick" else [stone,slate,stone],.5)
    ring(n,.253,.365,.206,.091,[pale,stone,pale])
    cyl(.264,.035,(0,0,.227),"water",12)
    for s in (-1,1):
        if upgraded:
            wall(style,(.142,.247,.881),(s*.358,.067,.441),pale)
            if style:
                for z in (.387,.684):
                    box((.178,.272,.048),(s*.358,.067,z),pale)
            for z,h,col in ((.161,.322,slate),(.353,.063,stone),(.727,.047,stone),(.864,.105,slate)):
                box((.193,.292,h),(s*.358,.067,z),col)
            beam((s*.358,-.015,.624),(s*.358,-.264,.939),.069,wood)
        else:
            box((.079,.084,.78),(s*.358,.067,.39),wood)
            box((.113,.115,.133),(s*.358,.067,.067),dark)
    with moving("crank", (0,.067,.536), ACROSS):
        cyl(.042,.883,(0,.067,.536),dark,8,(0,90,0))
        cyl(.058,.128,(-.086,.067,.536),"roof_thatch",10,(0,90,0))
        box((.042,.05,.167),(.443,.067,.477),dark)
        cyl(.031,.086,(.455,.067,.403),light,8,(0,90,0))
    for x in (-.41,.41):
        cyl(.063,.026,(x,.067,.536),"metal_dark",8,(0,90,0))
    with moving("bucket", (-.086,.017,.52), ACROSS):
        cyl( .016,.193,(-.086,.017,.424),light,6)
        cone(.058,.081,.111,(-.086,.006,.319),wood,9)
        cyl(.086,.027,(-.086,.006,.374),"metal_dark",9)
        cyl(.066,.021,(-.086,.006,.384),"soil_dark",9)
    for a,b in ((.079,-.132),(.138,-.064)):
        box((.079,.024,.022),(a,b,.236),"water_light")
    if upgraded:
        # Octagonal lantern roof, with overlapping courses of fired clay.
        cyl(.505,.085,(0,.025,.934),dark,8,(0,0,22.5))
        for i,col in enumerate(ROOFS.get(style,("#D96737","roof_red","#D96737","roof_red_dark"))):
            r = .554-.105*i
            cone(r,r-.136,.117,(0,.025,1.028+i*.09),col,8,(0,0,22.5))
        cone(.119,.048,.153,(0,.025,1.418),"metal_dark",8)
        ball(.079,(0,.025,1.516),gold)
        for s in (-1,1):
            ball(.113,(s*.314,-.245,.113),"leaf")
            ball(.08,(s*.352,-.308,.191),"flower_yellow")
        return
    for s in (-1,1):
        beam((s*.359,.067,.602),(s*.359,-.123,.735),.052,light)
    c.gable_roof(.89,.534,.212,(0,.067,.707),dark)
    for s in (-1,1):
        for i in range(3):
            count = 5 if s<0 else 1
            for j in range(count):
                box((.96/count-.004,.16,.05),(.96*((j+.5)/count-.5),.067+s*(i+.54)*.104,.926-i*.081),
                    ["#E07944","roof_red","#C34D32"][(i+j*j)%3],(-s*35,0,0))
        beam((.474,.067,.951),(.474,.067+s*.354,.701),.05,light)
        box((.095,.099,.055),(s*.358,.067,.61),"metal_dark")
        for i in (-1,1):
            ball(.074,(s*.291,-.289+.046*i,.073),"leaf" if i<0 else "leaf_light")
        ball(.053,(s*.294,-.283,.138),"flower_yellow")
    cyl(.048,.995,(0,.067,.946),"roof_red_dark",8,(0,90,0))


generate("well",well,1,1200)
era_models("well_2",lambda style=None: well(True,style),1,("stone","brick"),1200)

def arcade(x,y,z,r,depth,style):
    # A shallow arch between the piers, with a projecting limestone key.
    curve = [(x+r*math.cos(i*math.pi/8),z+.274*math.sin(i*math.pi/8)) for i in range(8,-1,-1)]
    prism(curve+[(x+r,z+.365),(x-r,z+.365)],y,depth,WALLS[style])
    prism([(x-.059,z+.227),(x+.059,z+.227),(x+.094,z+.377),(x-.094,z+.377)],y,depth+.04,pale)


def market(style=None):
    if style:
        # A common roof spans both counters, just below the two pennants.
        for x in (-.887,0,.887):
            for y in (-.797,.672):
                box((.122,.126,.977),(x,y,.489),WALLS[style] if style != "timber" else dark)
                box((.162,.163,.141),(x,y,.071),pale)
        if style == "timber":
            for x in (-.887,.887):
                beam((x,-.797,.647),(x*.657,-.797,.943),.083,wood)
            box((1.97,.108,.111),(0,-.797,.931),dark)
        else:
            for x in (-.443,.443):
                arcade(x,-.811,.611,.443,.128,style)
            start = set(parts())
            arcade(-.062,-.887,.611,.734,.128,style)
            turn(set(parts())-start,math.pi/2)
        c.gable_roof(1.926,1.684,.268,(0,-.061,.94),WALLS[style],"y")
        for s in (-1,1):
            for j in range(4):
                box((.307,1.877,.053),(s*(.127+j*.257),-.061,1.219-j*.072),
                    ROOFS[style][j],(0,s*12,0))
            beam((0,-1.013,1.247),(s*1.043,-1.013,.954),.067,light)
        box((.078,1.966,.058),(0,-.061,1.259),ROOFS[style][0])
        box((.176,.047,.176),(0,-.94,1.062),gold,(0,45,0))
        box((.089,.052,.275),(.868,.563,1.039),dark)
        for i in range(6):
            box((1.069,.028,.039),(.525,-.825+i*.306,1.142),ROOFS[style][0],(0,15.6,0))
        for j in range(6):
            x = -.869+j*.151
            tint = "cloth_red" if j%2 else "cloth_white"
            box((.151,.217,.04),(x,-.943,.909),tint,(18,0,0))
            box((.151,.032,.097),(x,-1.041,.836),tint)
            box((.029,.156,.113),(.951,-.634+j*.17,.876),"cloth_blue" if j%2 else "cloth_white")

    for x,y,cloth,goods in ((-.497,-.364,"cloth_red",("pumpkin","leaf_light","corn")),
                            (.466,.395,"cloth_blue",("carrot_leaf","flower_red","carrot"))):
        for s in (-1,1):
            if not style:
                box((.062,.062,1.12),(x+s*.402,y+.163,.56),dark)
                box((.062,.062,.938),(x+s*.402,y-.292,.469),wood)
            box((.078,.57,.277),(x+s*.35,y-.259,.14),dark)
        box((.879,.544,.064),(x,y-.265,.293),wood)
        box((.794,.046,.186),(x,y-.486,.176),light)
        if not style:
            box((.921,.069,.066),(x,y+.161,1.074),light)
            for s in (-1,1):
                beam((x+s*.404,y+.162,.816),(x+s*.404,y-.21,.974),.047,light)
        for j in range(7):
            c.mesh([(-.047,0,.089),(.047,0,.089),(.047,0,.267),(-.047,0,.267)],
                   [(0,1,2,3)],wood if j%2 else "#B9834D",(x+.099*(j-3),y-.517,0))
            if style:
                continue
            a = x+(j-3)*.134
            tint = cloth if j%2==0 else "cloth_white"
            box((.134,.636,.044),(a,y-.114,1.023),tint,(20,0,0))
            box((.134,.252,.044),(a,y+.291,1.087),tint,(-23,0,0))
            c.mesh([(-.067,0,.854),(-.034,0,.822),(.034,0,.822),(.067,0,.854),
                    (.067,0,.921),(-.067,0,.921)],[(0,1,2,3,4,5)],tint,(a,y-.411,0))
        for j,col in enumerate(goods):
            a = x+.274*(j-1)
            box((.262,.366,.099),(a,y-.338,.373),light)
            box((.229,.333,.036),(a,y-.338,.42),dark)
            for dz in (.352,.406):
                box((.27,.026,.026),(a,y-.521,dz),wood)
            for k in range(4):
                ball(.072,(a+.115*(k%2-.5),y-.444+.164*(k//2),.466),col)
            ball(.074,(a,y-.36,.543),col)
            box((.139,.025,.102),(a,y-.553,.369),"plaster")
            c.mesh([(.036*math.cos(i*math.pi/3),0,.036*math.sin(i*math.pi/3)) for i in range(6)],
                   [tuple(range(6))],"roof_orange",(a,y-.569,.369))
        if not style:
            for s in (-1,1):
                ball(.055,(x+s*.402,y+.168,1.161),gold)
            # A contrasting braid and tassels across the front valance.
            box((.948,.031,.029),(x,y-.427,.909),gold)
            for i in (-3,-1,1,3):
                cone(.041,.017,.081,(x+i*.134,y-.414,.804),gold,5)
        cyl(.017,.296,(x+.402,y+.168,1.296),dark,5)
        with moving("flag_left" if x<0 else "flag_right", (x+.402,y+.168,1.37), UP):
            prism([(x+.41,1.303),(x+.618,1.37),(x+.41,1.447)],y+.168,.021,cloth)
    box((.296,.275,.239),(.097,-.328,.1195),wood)
    for z in (.04,.218):
        box((.31,.293,.041),(.097,-.328,z),light)
    beam((-.023,-.467,.034),(.214,-.467,.217),.038,light)
    for x in (.019,.168):
        ball(.083,(x,-.33,.26),"pumpkin")
    barrel(.283,-.769,.163)
    barrel(.787,-.356,.14)
    for i in range(3):
        ball(.068,(.283+.081*math.cos(i*2.094),-.769+.081*math.sin(i*2.094),.383),"flower_red")
    ball(.069,(.283,-.769,.467),"leaf_light")
    for x,y in ((.64,-.717),(.862,-.637)):
        ball(.139,(x,y,.153),"plaster_warm",1,(.807,.81,1.1))
        cyl(.068,.033,(x,y,.279),dark,5)
        cone(.037,.073,.078,(x,y,.282),"roof_thatch",5)


era_models("market",market)

white = "cloth_white"


def bale(x,y,z):
    outline = [(-.097,0),(.097,0),(.123,.026),(.123,.19),
               (.097,.216),(-.097,.216),(-.123,.19),(-.123,.026)]
    prism([(x+u,z+v) for u,v in outline],y,.39,"wheat")
    for offset in (-.11,.11):
        verts = [(x+u*1.018,y+offset+t,z+.108+(v-.108)*1.025)
                 for t in (-.016,.016) for u,v in outline]
        c.mesh(verts,[(i,i+8,i+9,i+1) for i in range(1,6)],"roof_thatch_dark")


def barn(upgraded=False,style=None):
    roof,cap = ROOFS[style][:2] if style else (navy,blue)
    # Louvered hayloft vent and weather vane.
    box((.312,.317,.307),(0,.307,1.718),white)
    for z in (1.708,1.763,1.818):
        box((.203,.036,.024),(0,.146,z),dark)
        box((.036,.203,.024),(.16,.307,z),dark)
    cone(.321,.059,.173,(0,.307,1.949),navy,4,(0,0,45))
    cyl(.019,.263,(0,.307,2.126),dark,6)
    with moving("vane", (0,.307,2.632 if upgraded else 2.189), UP):
        box((.415,.026,.023),(0,.307,2.189),gold)
        prism([(-.26,2.189),(-.117,2.125),(-.117,2.253)],.307,.037,gold)
        box((.103,.037,.111),(.174,.307,2.189),gold)
    if upgraded:
        for obj in parts():
            obj.location.z += .443
        # A raised hayloft with a continuous band of daylight under the eaves.
        box((.656,1.519,.395),(0,0,1.712),"roof_red")
        box((.688,1.575,.312),(0,0,1.747),white)
        for i in range(5):
            box((.043,.248,.193),(.346,(i-2)*.297,1.738),"glass")
        for s in (-1,1):
            box((.194,.038,.174),(s*.131,-.793,1.766),"window_dark")
            box((.458,1.69,.073),(s*.194,0,2.024),cap,(0,s*27,0))
            beam((0,-.85,2.122),(s*.403,-.85,1.916),.073,white)
            box((.046,1.684,.056),(s*.391,0,1.891),navy)
        c.gable_roof(.73,1.59,.19,(0,0,1.892),"roof_red","y")
        cyl(.062,1.807,(0,0,2.133),roof,8,(90,0,0))
        box((.136,.035,.136),(0,-.806,1.982),gold,(0,45,0))
    red = WALLS.get(style,"#B73E35")
    prism([(-.693,0),(.693,0),(.693,.88),(.449,1.343),(0,1.597),
           (-.449,1.343),(-.693,.88)],0,1.396,red)
    if style:
        wall(style,(1.391,1.399,.883),(0,0,.442),red)
        for s in (-1,1):
            beam((s*.234,-.721,.837),(s*.492,-.721,1.321),.062,white)
        box((.082,1.409,.081),(.692,0,.813),white)
    for j in range(0 if style else 13):
        x = (j-6)*.104
        h = min(1.584-abs(x)*.58,2.147-abs(x)*1.908)
        box((.098,.033,h),(x,-.704,h/2),"#D24E3E" if j%3 else "#C84739")
        box((.036,.098,.867),(.698,x,.434),"#D24E3E" if j%3 else "#C84739")
    for s in (-1,1):
        box((.084,.084,.914),(s*.669,-.69,.457),white)
        for a,b,h,k in ((0,.492,1.649,1.379),(.492,.805,1.379,.819)):
            angle = math.degrees(math.atan2(h-k,b-a))
            length = math.hypot(b-a,h-k)
            box((length+.046,1.68,.091),(s*(a+b)/2,0,(h+k)/2),cap if style else navy,(0,s*angle,0))
            beam((s*a,-.856,h),(s*b,-.856,k),.109,white)
            if style and s>0:
                for j in range(3):
                    f = (j+.5)/3
                    box((length/3+.039,1.701,.055),(a+(b-a)*f+.042,0,h+(k-h)*f+.053),
                        ROOFS[style][j+1],(0,angle-6,0))
            elif s>0:
                for j in range(7):
                    box((length+.02,.035,.054),((a+b)/2+.031,(j-3)*.25,(h+k)/2+.042),
                        "#486283",(0,angle,0))
        with moving("door_left" if s<0 else "door_right", (s*.429,-.774,0), UP):
            box((.416,.056,.741),(s*.221,-.746,.379),"roof_red_dark")
            for j in (-1,1):
                beam((s*.221-.185,-.784,.055 if j>0 else .699),
                     (s*.221+.185,-.784,.699 if j>0 else .055),.048,white)
            box((.035,.028,.099),(s*.069,-.811,.404),"metal_dark")
            for z in (.176,.59):
                box((.158,.035,.044),(s*.365,-.811,z),"metal_dark")
                ball(.025,(s*.396,-.833,z),gold)
            if s<0:
                box((.061,.064,.755),(0,-.774,.378),white)
        box((.055,.078,.806),(s*.454,-.754,.405),white)
    box((1.037,.11,.079),(0,-.751,.797),white)
    box((.453,.066,.378),(0,-.748,1.122),white)
    box((.364,.041,.296),(0,-.789,1.122),"roof_red_dark")
    for s in (-1,1):
        beam((s*.161,-.823,1.248),(0,-.823,.99),.032,white)
    box((.022,.038,.298),(0,-.808,1.122),dark)
    box((.076,1.388,.115),(.69,0,.058),white)
    for y in (-.352,.352):
        window(.71,y,.506,.373,.292,True,style=style)
    for x,h in ((-.492,1.379),(.492,1.379),(0,1.649)):
        cyl(.067,.079,(x,-.875,h),white,8,(90,0,0))
        cyl(.026,.028,(x,-.917,h),slate,8,(90,0,0))
    for x in (-.561,.561):
        box((.032,.031,.667),(x,-.726,.367),"roof_red_dark")
    box((.079,.083,.847),(.682,.67,.425),white)
    barrel(-.71,-.86,.128)
    for s in (-1,1):
        box((.049,.439,.052),(.749,s*.352,.678),white)
        for j in (-1,1):
            box((.055,.083,.31),(.748,s*.352+j*.226,.507),"roof_red_dark")
    # A loft hoist above the doors and a ladder beside them.
    beam((0,-.734,1.338),(0,-.952,1.504),.05,dark)
    box((.081,.351,.076),(0,-.869,1.506),light)
    with moving("hoist", (0,-1.01,1.448), ACROSS):
        cyl(.059,.078,(0,-1.009,1.448),"metal_dark",8,(0,90,0))
        cyl(.013,.398,(0,-1.01,1.237),"roof_thatch",5)
        ball(.041,(0,-1.01,1.031),dark)
    for x in (.55,.761):
        beam((x,-1.013,.013),(x,-.737,.803),.044,light)
    for i in range(5):
        box((.243,.038,.043),(.656,-.997+.052*i,.097+.15*i),wood)
    for y in (() if upgraded or style else (-.561,-.075,.405)):
        for x,z,a in ((.246,1.561,29),(.688,1.124,61)):
            box((.074,.449,.026),(x,y,z),"#5C7999",(0,a,0))
    if not upgraded:
        cyl(.074,1.732,(0,0,1.657),roof if style else "metal_dark",8,(90,0,0))
    else:
        box((.084,1.746,.094),(.806,0,.823),white)
        for y in (-.66,0,.66):
            box((.072,.081,.81),(.722,y,.443),white)
        for y in (-.58,-.29,0,.29,.58):
            box((.46,.032,.039),(.213,y,2.065),roof,(0,27,0))
        for z in (0,.216):
            bale(.868,.361,z)
    for y in (-.453,-.046):
        bale(.868,y,0)
    bale(.868,-.264,.216)
    for y,z in ((-.453,0),(-.264,.216)):
        for j in range(3):
            box((.132-.027*(j%2),.026,.023),(.872,y-.194,z+.063+.045*j),"roof_thatch")


era_models("barn",lambda style=None: barn(False,style))
era_models("barn_2",lambda style=None: barn(True,style))

HUB = (0,-.70,1.85)


def windmill():
    def tier(r1,r2,z,h,color):
        cone(r1,r2,h,(0,.1,z+h/2),color,8,(0,0,22.5))

    tier(.675,.654,0,.13,slate)
    tier(.642,.593,.13,.334,"#796354")
    tier(.601,.431,.464,1.246,"plaster")
    tier(.635,.625,.407,.106,"#AD4127")
    tier(.475,.47,1.604,.106,dark)
    tier(.564,.564,1.651,.068,light)
    tier(.493,.486,1.71,.291,wood)
    tier(.624,.591,1.979,.091,dark)
    for i in range(3):
        tier(.614-i*.164,.406-i*.164,2.056+i*.13,.139,
             ["roof_red_dark","roof_red","#DB6742"][i])
    ball(.064,(0,.1,2.504),gold)
    arch(0,-.427,.062,.46,.688,dark,.215)
    entrance(0,-.524,.062,.435,.674,wood)
    box((.54,.277,.072),(0,-.598,.036),pale)
    window(0,-.378,1.163,.25,.324)
    for x,z in ((.535,.735),(.463,1.309)):
        window(x,.1,z,.24,.308,True,shutters="cloth_red",flowers=z<1)
    # Octagonal gallery with braces and a brass edge below the sails.
    tier(.667,.667,1.543,.071,dark)
    tier(.674,.674,1.611,.043,light)
    for i in range(8):
        a = math.pi*(i+.5)/4
        x,y = .63*math.cos(a),.1+.63*math.sin(a)
        box((.049,.049,.241),(x,y,1.734),dark)
        b = a+math.pi/4
        beam((x,y,1.841),(.63*math.cos(b),.1+.63*math.sin(b),1.841),.047,light)
        beam((x,y,1.719),(.63*math.cos(b),.1+.63*math.sin(b),1.719),.031,wood)
        if i in (0,5,6,7):
            ball(.044,(x,y,1.881),gold)
    for i in range(3):
        tier(.625-i*.164,.621-i*.164,2.052+i*.13,.027,"#F1984E")
    cyl(.164,.134,(0,-.366,HUB[2]),light,12,(90,0,0))
    cyl(.131,.049,(0,-.45,HUB[2]),"metal_dark",12,(90,0,0))
    for i in range(8):
        a = (i+.5)*math.pi/4
        beam((.487*math.sin(a),.1-.487*math.cos(a),1.403),
             (.572*math.sin(a),.1-.572*math.cos(a),1.675),.066,wood)
        a = i*math.pi/4
        box((.058,.06,.264),(.45*math.sin(a),.1-.45*math.cos(a),1.844),dark,(0,0,i*45))
    for j in range(2):
        for i in range(5):
            a = i*math.pi/4
            r = .583-.022*j
            t = (-1)**(i+j)*.093
            box((.309,.112,.126),(r*math.sin(a)+t*math.cos(a),.1-r*math.cos(a)+t*math.sin(a),
                                   .201+j*.139),"#EFDCBB" if (i+j)%2 else "#C1AC89",(0,0,i*45))
    # A striped cap over the doorway, below the sails' sweep.
    for i in range(-2,3):
        box((.143,.223,.057),(.143*i,-.541,.774),"#CA4330" if i%2 else "cloth_white",(18,0,0))
    for x,y in ((.664,-.418),(.867,-.116)):
        ball(.194,(x,y,.217),"#FFE6AE",2,(.91,.91,1.12))
        cone(.063,.108,.108,(x,y,.438),"roof_thatch",8)
        cyl(.087,.05,(x,y,.397),dark,8)
        cyl(.18,.067,(x,y,.205),"#347B86",8)
    with moving("door", (-.1725,-.591,.062), UP):
        for i in (-1,0,1):
            box((.068,.023,.435),(.085*i,-.589,.284),"#BB8546")
    shrub(.439,.66,.21)
    shrub(-.469,-.414,.187)
    cyl(.112,.35,(0,HUB[1]+.175,HUB[2]),dark,12,(90,0,0))
    with moving("sails", HUB, FRONT):
        blades()


def blades():
    before = set(parts())
    for i in range(4):
        start = set(parts())
        box((.06,.055,.956),(0,0,.534),dark)
        for x in (.09,.259):
            box((.027,.036,.702),(x,0,.655),wood)
        for j in range(6):
            box((.291,.034,.029),(.126,-.013,.318+j*.134),light)
        for a,b,col in ((.324,.74,white),(.74,.889,"#CC3929"),(.889,.984,white)):
            box((.212,.022,b-a),(.153,-.037,(a+b)/2),col)
        for obj in set(parts())-start:
            angle = math.radians(i*90+32)
            x,y,z = obj.location
            obj.location = (x*math.cos(angle)+z*math.sin(angle),y,z*math.cos(angle)-x*math.sin(angle))
            obj.rotation_euler.y = angle
    cyl(.126,.074,(0,.004,0),wood,12,(90,0,0))
    cyl(.071,.026,(0,-.036,0),gold,10,(90,0,0))
    bpy.context.view_layer.update()
    for obj in set(parts())-before:
        for v in obj.data.vertices:
            x,y,z = obj.matrix_world @ v.co
            assert math.hypot(x,z) <= 1.05 and abs(y) <= .05
        obj.location += Vector(HUB)


generate("windmill",windmill,2,3156)  # 2500 for the mill, 656 for the sails.
if "--" in sys.argv and "mill_check" in sys.argv:
    c.reset_scene()
    windmill()
    c.preview_only("mill_check",parts())


def bench(x,y):
    for s in (-1,1):
        box((.058,.188,.152),(x+s*.215,y,.076),dark)
        box((.045,.05,.341),(x+s*.215,y+.083,.175),dark)
        box((.59,.086,.045),(x,y+s*.048,.161),light)
    for z in (.255,.335):
        box((.59,.044,.064),(x,y+.064,z),wood)


def lamp(x,y,z):
    cone(.064,.084,.151,(x,y,z), LAMP_GLASS,4,(0,0,45))
    cyl(.077,.04,(x,y,z-.082),"metal_dark",8)
    cone(.113,.037,.07,(x,y,z+.102),"metal_dark",4,(0,0,45))
    ball(.035,(x,y,z+.144),gold)


def tavern(style=None):
    box((1.31,1.23,.122),(0,0,.061),slate)
    wall(style,(1.265,1.199,.537),(0,0,.387),"plaster_warm")
    box((1.568,1.406,.092),(0,0,.68),dark)
    wall(style,(1.49,1.37,.507),(0,0,.976),"plaster")
    c.gable_roof(1.49,1.37,.471,(0,0,1.229),WALLS.get(style,"plaster"),"y")
    tiles(0,0,1.166,.903,1.668,.574,4,7,ROOFS.get(style,["roof_orange","#DF8434","#C57630","#E09947"]))
    if style == "timber":
        for s in (-1,1):
            beam((s*.939,-.872,1.188),(-s*.159,-.872,1.887),.087,dark)
            ball(.073,(s*.159,-.872,1.887),gold)
            box((.226,.161,.072),(s*.719,-.787,1.172),light)
        box((.526,.354,.071),(-.294,-.738,.69),"#248980",(13,0,0))
    chimney(.399,.322,1.356,1.854)
    for x in (-.601,.016,.601):
        box((.078,.077,.642),(x,-.596,.321),dark)
        beam((x,-.582,.47),(x,-.706,.644),.054,wood)
    for y in (-.554,0,.558):
        box((.074,.08,.599),(.61,y,.333),dark)
        beam((.623,y,.477),(.761,y,.653),.062,wood)
    entrance(-.294,-.607,.076,.411,.545)
    box((.496,.256,.082),(-.294,-.741,.041),pale)
    window(.323,-.6,.417,.312,.26,style=style)
    for s in (-1,1):
        box((.117,.029,.197),(.323+s*.076,-.643,.417),"#FFBD57")
    for x in (-.596,.59):
        box((.106,.109,.152),(x,-.593,.076),stone)
    window(.632,.289,.37,.299,.28,True,style=style)
    for x in (-.712,-.236,.236,.712):
        box((.076,.072,.541),(x,-.679,.975),dark)
    for y in (-.225,.225,.656):
        box((.072,.076,.534),(.731,y,.974),dark)
    for i in (-1,0,1):
        window(i*.47,-.685,.973,.287,.297,flowers=i!=0,style=style)
        window(.745,i*.432,.966,.273,.308,True,style=style)
    box((1.504,.095,.079),(0,-.686,1.212),dark)
    box((.082,.088,.503),(0,-.69,1.455),dark)
    for s in (-1,1):
        beam((s*.195,-.692,1.212),(s*.413,-.692,1.444),.068,dark)
    for x in (-.473,.473):
        box((.069,.076,.194),(x,-.682,1.306),dark)
    for j in range(-2,3,2 if style else 1):
        cyl(.102,.056,(0,j*.309,1.793),gold if style else "roof_red_dark",8,(90,0,0))
    box((1.577,1.417,.043),(0,0,.681),light)
    bench(.304,-.821)
    barrel(.829,.41,.148)
    barrel(.832,.112,.129)
    shrub(-.744,-.741,.176)
    box((.382,.056,.054),(.807,-.49,.671),dark)
    with moving("sign", (.856,-.49,.65), ACROSS):
        for x in (.776,.941):
            cyl(.015,.131,(x,-.49,.603),"metal_dark",6)
        box((.278,.061,.242),(.856,-.49,.44),dark)
        box((.234,.033,.202),(.856,-.527,.44),"pine")
        box((.095,.034,.12),(.839,-.551,.429),gold)
        box((.115,.035,.044),(.839,-.553,.49),white)
        for z in (.397,.462):
            box((.057,.024,.024),(.899,-.552,z),gold)
        box((.024,.024,.087),(.922,-.552,.429),gold)
    box((.066,.255,.055),(.011,-.7,.618),dark)
    lamp(.011,-.754,.468)
    # Matching ale mugs on the bench and a hop emblem in the gable.
    for x in (.201,.397):
        cyl(.053,.117,(x,-.826,.242),"roof_orange",6)
        cyl(.058,.031,(x,-.826,.309),white,7)
        box((.052,.038,.071),(x+.057,-.826,.246),dark)
    prism([(-.156,1.393),(0,1.263),(.156,1.393),(.156,1.536),(-.156,1.536)],-.746,.056,"pine")
    for i in (-1,0,1):
        ball(.056,(i*.052,-.789,1.383+.071*abs(i)),gold,1,(.783,.54,1.164))
    for s in (-1,1):
        ball(.054,(s*.709,-.743,1.21),light)


era_models("tavern",tavern)

def fountain():
    # Use a single revolved profile for each bowl, including its water surface.
    def bowl(profile):
        verts, faces = [], []
        for k,(r,z,col) in enumerate(profile):
            for i in range(8):
                a = math.tau*i/8
                verts.append((r*math.cos(a),r*math.sin(a),z))
                if k:
                    u,v = k*8+i,k*8+(i+1)%8
                    faces.append((u-8,v-8,v,u))
        faces.append(tuple(range(len(verts)-8,len(verts))))
        obj = c.mesh(verts,faces)
        for _,_,col in profile:
            obj.data.materials.append(c.mat(col))
        for col in (gold,"#58BEE9","#6C93B2"):
            obj.data.materials.append(c.mat(col))
        for p in obj.data.polygons:
            row,i = divmod(p.index,8)
            p.material_index = min(len(profile)-1,1+row)
            if row in (3,11) and i%2:
                p.material_index = len(profile)
            elif row==5 and i%2:
                p.material_index = len(profile)+1
            elif row in (1,9) and i%2:
                p.material_index = len(profile)+2

    bowl([(.484,0,slate),(.484,.072,slate),(.478,.169,stone),
          (.493,.229,pale),(.36,.229,"#E3DDCF"),(.36,.184,slate),(.124,.184,"water"),
          (.076,.389,stone),(.117,.425,gold),(.117,.47,pale),(.247,.598,stone),
          (.247,.66,pale),(.18,.66,"#E3DDCF"),(.18,.629,"water")])
    cone(.061,.028,.129,(0,0,.693),"water_light",6)
    cone(.073,0,.112,(0,0,.788),"#D1F6FF",5)
    for i in range(4):
        a = (i+.5)*math.pi/2
        c.mesh([(-.072,0,0),(0,-.041,0),(.072,0,0),(0,.041,0)],[(0,1,2,3)],"#E6FCFF",
               (.253*math.cos(a),.253*math.sin(a),.188)).rotation_euler.z = a+math.pi/2
    for i in range(4):
        a = i*math.pi/2
        verts, faces = [], []
        stream = [(.139,.63),(.21,.713),(.273,.677),(.303,.524),(.316,.18)]
        for k,(r,z) in enumerate(stream):
            for j in range(3):
                b = math.tau*j/3
                x,y = r+.029*math.cos(b),.029*math.sin(b)
                verts.append((x*math.cos(a)-y*math.sin(a),x*math.sin(a)+y*math.cos(a),
                              z+(-.024 if k == 0 else .026)*math.cos(b)))
                if k:
                    u,v = k*3+j,k*3+(j+1)%3
                    faces.append((u-3,u,v,v-3))
        c.mesh(verts,faces,"water_light")
        cone(.063,.022,.049,(.316*math.cos(a),.316*math.sin(a),.207),"#D1F6FF",4)


generate("fountain",fountain,1,400)

def garden():
    for i in range(8):
        u = -.845+i*.239
        for x,y in ([(-.845,-u),(u,.838)] if i else [(-.845,-u)]):
            h = .279+.018*(i%2)
            c.bevel(box((.238,.238,h),(x,y,h/2),"hedge" if i%3 else "leaf"),.165)
    # Low timber edging leaves a gap for the stepping stones.
    for x,w in ((-.513,.451),(.565,.848)):
        box((w,.073,.114),(x,-.923,.057),light)
        for s in (-1,1):
            box((.099,.095,.187),(x+s*(w/2-.05),-.943,.094),wood)
    for i in range(3):
        box((.065,.29,.091),(.948,-.752+.307*i,.046),light)
    bench(.108,.467)
    for x in (-.147,.363):
        box((.046,.202,.046),(x,.464,.25),light)
        box((.036,.036,.081),(x,.394,.213),dark)
    cone(.081,.052,.434,(-.478,.349,.217),"trunk",8)
    ball(.304,(-.478,.349,.543),"leaf",2,scale=(1,1,.84))
    ball(.2,(-.478,.349,.784),"leaf_light",2)
    for dx,dy,dz in ((.23,-.144,.589),(.247,.064,.47),(-.055,-.271,.514),(.124,-.112,.852)):
        ball(.052,(-.478+dx,.349+dy,dz),"flower_red")
    cyl(.108,.107,(.662,.336,.0535),slate,8)
    cone(.063,.033,.594,(.662,.336,.388),"metal_dark",8)
    lamp(.662,.336,.749)
    cyl(.062,.041,(.662,.336,.575),gold,8)
    cyl(.075,.036,(.662,.336,.126),gold,8)
    for i,(x,y) in enumerate(((-.096,-.852),(-.158,-.601),(-.123,-.36),(.041,-.151),(.112,.097))):
        obj = cyl(.141,.027,(x,y,.0135),stone if i%2 else pale,7,(0,0,(-1)**i*12))
        obj.scale = (1.08,.7,1)
    for x,y,tint in ((-.517,-.579,"flower_pink"),(-.468,-.109,"flower_yellow"),
                     (.334,-.591,"flower_purple"),(.727,-.42,"flower_red"),(.399,-.167,"flower_white")):
        for j in range(3):
            a = j*math.tau/3
            u,v = x+.127*math.cos(a),y+.127*math.sin(a)
            ball(.123,(u,v,.096),"leaf_light" if j%2 else "leaf",scale=(1,1,.734))
            ball(.092,(u,v,.174+.021*(j%2)),tint,scale=(1,1,.779))
            ball(.036,(u+.015,v-.016,.24+.021*(j%2)),gold if tint!="flower_yellow" else "pumpkin")
        if tint in ("flower_red","flower_pink"):
            ball(.094,(x,y,.085),"hedge",scale=(1,1,.886))


generate("garden",garden,2,2500)

def fence(radius, height, width, color):
    # Three bays per side, with a braced gate facing the road.
    for s in (-1, 1):
        for u in (-radius, -radius/3, radius/3, radius):
            box((width, width, height), (u, s*radius, height/2), color)
            cone(width*.78, width*.41, .048, (u, s*radius, height+.024), light, 4, (0,0,45))
        for u in (-radius/3, radius/3):
            box((width, width, height), (s*radius, u, height/2), color)
            cone(width*.78, width*.41, .048, (s*radius, u, height+.024), light, 4, (0,0,45))
        for z in (height*.31, height*.79):
            box((width*.64, radius*2, width*.78), (s*radius, 0, z), light)
            if s>0:
                box((radius*2, width*.64, width*.78), (0, radius, z), light)
            else:
                for end in (-1,1):
                    box((radius*2/3,width*.64,width*.78),(end*radius*2/3,-radius,z),light)
    with moving("gate", (-radius/3,-radius,0), UP):
        for z in (height*.31, height*.79):
            box((radius*2/3-width, width*.64, width*.78), (0,-radius,z), light)
        for s in (-1,1):
            beam((s*radius/3,-radius-.027,height*.3),(-s*radius/3,-radius-.027,height*.81),width*.59,wood)
        box((.129,.073,.055),(radius/3,-radius-.043,height*.8),"metal_dark")


def coop(upgraded=False):
    fence(.92,.29,.066,"brick")
    for x in (-.76,-.17):
        for y in (.25,.76):
            box((.07,.07,.25),(x,y,.125),dark)
    box((.72,.648,.482),(-.465,.5,.4),"roof_red")
    box((.76,.68,.054),(-.465,.5,.181),light)
    c.gable_roof(.72,.648,.25,(-.465,.5,.641),"brick","y")
    for s in (-1,1):
        box((.535,.808,.069),(-.465+s*.217,.5,.769),navy,(0,33*s,0))
        box((.075,.07,.466),(-.465+s*.32,.17,.42),white)
        beam((-.465,.088,.913),(-.465+s*.454,.088,.62),.053,white)
    cyl(.044,.84,(-.465,.5,.923),blue,6,(90,0,0))
    arch(-.465,.146,.198,.344,.395,light)
    arch(-.465,.118,.196,.268,.351,"hair_dark")
    if upgraded:
        # Covered laying boxes run across the back, clear of the hens' walking area.
        box((.918,.522,.424),(.353,.554,.367),"roof_red")
        box((.952,.596,.074),(.353,.545,.155),light)
        box((1.019,.778,.078),(.353,.517,.617),blue,(16,0,0))
        box((1.039,.067,.066),(.353,.133,.519),white)
        for x in (.06,.355,.65):
            box((.248,.043,.252),(x,.282,.351),dark)
            cone(.103,.119,.05,(x,.26,.222),"roof_thatch",7)
        for x in (-.08,.79):
            box((.061,.072,.535),(x,.275,.272),white)
        for x in (.071,.362,.653):
            box((.035,.776,.035),(x,.517,.666),navy,(16,0,0))
        window(.806,.545,.375,.29,.235,True)
        # Grain hopper by the gate.
        cyl(.192,.078,(-.615,-.6,.046),dark,9)
        cyl(.17,.029,(-.615,-.6,.086),"wheat",9)
        cone(.089,.134,.282,(-.615,-.6,.222),"plaster_warm",9)
        cone(.168,.038,.128,(-.615,-.6,.427),"roof_red",9)
        ball(.047,(-.615,-.6,.498),gold)
        box((.306,.332,.318),(-.465,.512,.947),white)
        for z in (.956,1.025):
            box((.192,.041,.034),(-.465,.342,z),dark)
            box((.04,.217,.034),(-.308,.512,z),dark)
        cone(.338,.046,.19,(-.465,.512,1.195),blue,4,(0,0,45))
        ball(.071,(-.465,.512,1.323),gold)
        for x in (-.661,-.266):
            box((.038,.821,.033),(x,.5,.823),blue,(0,33 if x>-.465 else -33,0))
    else:
        window(-.105,.5,.444,.27,.26,True)
    box((.273,.409,.033),(-.465,-.054,.103),wood,(26,0,0))
    for i in range(4):
        box((.28,.037,.025),(-.465,.058-.08*i,.18-.039*i),light,(26,0,0))
    for i in range(3):
        x,y,z = (.06+.295*i,.216,.302) if upgraded else (.35+.097*i,.65-.054*(i%2),.091)
        ball(.058,(x,y,z),"flower_white",scale=(1,1,1.22))
    if not upgraded:
        cone(.213,.235,.068,(.455,.637,.034),"roof_thatch",8)


def paddock(cattle):
    fence(1.4,.46 if cattle else .364,.104 if cattle else .076,dark if cattle else wood)
    for x in (-1.215,.055):
        for y in (.665,1.26):
            h = .89 if cattle and y < 1 else .722
            box((.094,.094,h),(x,y,h/2),dark)
            box((.125,.125,.146),(x,y,.073),slate)
        beam((x,.67,.493),(x,.963,.732),.061,light)
    box((1.295,.062,.516),(-.58,1.259,.435),wood)
    if cattle:
        box((1.546,.952,.079),(-.58,.96,.821),dark,(-15,0,0))
        for i in range(9):
            box((.168,.97,.048),(-1.268+.172*i,.96,.881),
                "roof_red" if i%3 else "#DC6841",(-15,0,0))
        box((1.561,.077,.082),(-.58,.486,.927),white)
        for s in (-1,1):
            box((.609,.044,.07),(.622,1.011+s*.174,.411),wood)
            for i in range(4):
                beam((.365+i*.172,1.011,.11),(.365+i*.172,1.011+s*.184,.44),.048,dark)
        box((.63,.092,.106),(.623,1.011,.102),dark)
        for i in range(4):
            ball(.141,(.394+.154*i,1.011,.399+.056*(i%2)),"wheat",scale=(1,1,1.24))
    else:
        c.gable_roof(1.526,.94,.264,(-.58,.956,.715),dark)
        for s in (-1,1):
            for j in range(3):
                box((1.569,.227,.085),(-.58,.956+s*(.083+j*.162),.982-.09*j),
                    ("roof_thatch","wheat","roof_thatch_dark")[j],(-s*28,0,0))
        cyl(.061,1.607,(-.58,.956,1.009),wood,6,(0,90,0))
        bale(.657,1.068,0)
        bale(.944,1.068,0)
    # Water trough with iron straps, clear of the turning area.
    box((.936,.316,.166),(.771,.681,.083),wood)
    box((.86,.246,.019),(.771,.681,.167),"water")
    for x in (.429,1.113):
        box((.045,.346,.178),(x,.681,.089),"metal_dark")
    for y in (.527,.835):
        box((.974,.048,.047),(.771,y,.179),light)
    for x in (.593,.892):
        box((.117,.031,.009),(x,.683,.178),"water_light")


# Centre limits include clearance for the animal in any orientation.
generate("coop",coop,2,1500,(-.16,-.7,.7,-.03))
generate("coop_2",lambda: coop(True),2,1500,(-.16,-.7,.7,-.03))
generate("sheep_pen",lambda: paddock(False),3,1500,(-1.035,-1.035,1.035,.166))
generate("cow_pen",lambda: paddock(True),3,1500,(-.89,-.89,.89,.034))

def veranda_home(grand,style,z,trim,colors):
    # Turn only the ridge. The entrance, clothesline and chimney keep their places.
    c.gable_roof(1.6,1.44,.64,(0,0,z),WALLS.get(style,"plaster"))
    before = set(parts())
    tiles(0,0,z-.038,.866,1.86,.717,5,8,colors)
    turn(set(parts())-before,-math.pi/2)
    window(.8,0,z+.216,.31,.301,True,style=style)
    for s in (-1,1):
        beam((.967,0,z+.737),(.967,s*.889,z-.018),.078,trim)
        beam((.81,s*.237,z),(.81,s*.438,z+.197),.057,trim)
    # The porch over the step grows into a full-width balcony.
    for x in (-.661,.661 if grand else -.06):
        box((.067,.071,.685),(x,-.978,.361),trim)
        box((.106,.106,.161),(x,-.978,.081),pale)
    if not grand:
        box((.763,.394,.074),(-.362,-.89,.732),"pine",(14,0,0))
        box((.779,.061,.062),(-.362,-1.071,.686),light)
        return
    box((1.592,.386,.09),(0,-.891,.753),dark)
    box((1.606,.06,.07),(0,-1.068,1.033),light)
    for i in range(-5,6):
        box((.044,.045,.254),(i*.151,-1.068,.914),trim)
    for s in (-1,1):
        box((.061,.362,.07),(s*.755,-.887,1.033),light)
    # A projecting gable with a broad attic window over the balcony.
    box((.644,.564,.39),(0,-.531,z+.196),"plaster")
    c.gable_roof(.644,.564,.273,(0,-.531,z+.39),"plaster","y")
    window(0,-.815,z+.262,.379,.306,shutters="pine_light",style=style)
    for s in (-1,1):
        box((.557,.666,.082),(s*.212,-.587,z+.534),colors[0],(0,s*38,0))
        beam((0,-.928,z+.71),(s*.435,-.928,z+.362),.062,light)


def twin_home(style,z,trim,colors):
    # Two tall narrow gables, with the valley hidden behind the centre post.
    for s in (-1,1):
        x = s*.426
        c.gable_roof(.8,1.56,.576,(s*.4,-.06,z),WALLS.get(style,"plaster"),"y")
        tiles(x,0,z-.016,.444,1.768,.64,4,6,colors)
        # Diamond lights just under the eaves.
        box((.232,.04,.232),(x,-.852,z+.206),dark,(0,45,0))
        box((.16,.025,.16),(x,-.88,z+.206),"#FFCF55",(0,45,0))
        for side in (-1,1):
            beam((x,-.921,z+.697),(x+side*.457,-.921,z+.018),.067,trim)
        box((.069,.073,.706),(s*.68,-.964,.355),trim)
        box((.123,.122,.163),(s*.68,-.964,.082),pale)
        beam((s*.68,-.964,.456),(s*.466,-.964,.682),.053,trim)
    # A long green canopy shades both the door and the ground-floor window.
    box((1.628,.409,.079),(0,-.889,.741),"pine",(14,0,0))
    box((1.648,.061,.069),(0,-1.078,.689),light)


def upgraded_home(grand,style=None,look=None):
    z = 1.48 if grand else 1.327
    trim = "#FFE5B2" if style == "brick" else "#633C2D"
    box((1.57,1.412,.161),(0,0,.0805),slate)
    wall(style,(1.5,1.354,.61),(0,0,.439),stone if grand else "plaster_warm")
    box((1.67,1.5,.096),(0,0,.743),trim)
    wall(style,(1.6,1.44,z-.758),(0,0,(z+.758)/2),"plaster")
    if not look:
        c.gable_roof(1.6,1.44,.657,(0,0,z),WALLS.get(style,"plaster"),"y")
    for x in (-.75,0,.75):
        box((.081,.08,z-.726),(x,-.719,(z+.726)/2),trim)
        box((.092,.09,.641),(x*.926,-.673,.42),trim)
    for y in (-.662,0,.662):
        box((.08,.083,z-.726),(.789,y,(z+.726)/2),trim)
        box((.086,.086,.644),(.735,y,.41),trim)
    for s in (-1,1):
        window(.381*s,-.723,(z+.8)/2,.332,.345,shutters="pine_light",flowers=look!="veranda" or not grand,style=style)
        window(.8,.327*s,(z+.8)/2,.326,.346,True,"pine_light",grand,style=style)
        window(.75,.327*s,.423,.302,.301,True,style=style)
        if not look:
            beam((s*.207,-.729,z),(s*.46,-.729,z+.238),.063,trim)
        if grand:
            for i in range(4):
                box((.204 if i%2 else .139,.161 if i%2 else .22,.137),
                    (s*.683,-.612,.223+i*.141),pale if i%2 else stone)
    window(.362,-.679,.432,.345,.315,shutters="pine_light",style=style)
    entrance(-.362,-.676,.092,.441,.577)
    box((.61,.352,.092),(-.362,-.849,.046),pale)
    box((1.63,.095,.079),(0,-.721,z),trim)
    box((.096,1.47,.079),(.785,0,z),trim)
    colors = ROOFS.get(style,["#AC352D","#ED7949","#DD5234","#BA392F"])
    if look == "veranda":
        veranda_home(grand,style,z,trim,colors)
    elif look == "twin":
        twin_home(style,z,trim,colors)
    else:
        cyl(.147,.051,(0,-.743,z+.231),trim,8,(90,0,0))
        cyl(.104,.031,(0,-.776,z+.231),"glass",8,(90,0,0))
        for w,h in ((.207,.028),(.028,.207)):
            box((w,.032,h),(0,-.791,z+.231),trim)
        tiles(0,0,z-.038,.93,1.768,.747,5,8,colors)
        if style:
            for s in (-1,1):
                beam((0,-.92,z+.759),(s*.947,-.92,z-.013),.08,trim)
    chimney(.247 if grand else .387,.44,z+.254,z+.879)
    if grand and not look:
        # Cross-gabled dormer facing the camera's right.
        box((.49,.536,.411),(.51,-.088,z+.326),"plaster")
        c.gable_roof(.49,.536,.208,(.51,-.088,z+.53),"plaster")
        window(.755,-.088,z+.397,.292,.271,True,style=style)
        for s in (-1,1):
            box((.589,.455,.067),(.557,-.088+s*.165,z+.645),ROOFS[style][0] if style else "roof_red_dark",(-s*32,0,0))
            beam((.853,-.088,z+.76),(.853,-.088+s*.354,z+.534),.052,light)
            box((.062,.067,.624),(-.362+.294*s,-.949,.39),trim)
            box((.092,.093,.121),(-.362+.294*s,-.949,.135),pale)
        box((.802,.384,.08),(-.362,-.899,.733),"pine",(14,0,0))
        box((.822,.065,.073),(-.362,-1.077,.692),light)
        box((.05,.201,.05),(.041,-.768,.631),trim)
        lamp(.041,-.843,.488)
    shrub(.821,-.787,.151)
    shrub(-.795,-.762,.138)
    if not grand:
        for x in (.06,.723):
            box((.042,.042,.47),(x,-.968,.235),wood)
        with moving("laundry", (.39,-.968,.455), ACROSS):
            box((.676,.021,.021),(.39,-.968,.455),dark)
            for i,tint in enumerate(("cloth_blue","cloth_white","cloth_yellow")):
                x = .174+.211*i
                box((.161,.027,.24), (x,-.968,.346),tint)
                box((.164,.033,.039), (x,-.968,.274),"cloth_red" if i==1 else white)
        for i in range(5):
            box((.226,.049,.116),(.301*i-.602,-.707,.078),pale if i%2 else stone)


era_models("cottage_2",lambda style=None: upgraded_home(False,style))
era_models("cottage_3",lambda style=None: upgraded_home(True,style))
era_models("cottage_2_veranda",lambda style=None: upgraded_home(False,style,"veranda"))
era_models("cottage_3_veranda",lambda style=None: upgraded_home(True,style,"veranda"))
era_models("cottage_3_twin",lambda style=None: upgraded_home(True,style,"twin"))

def park_bench():
    bench(0,0)
    for s in (-1,1):
        box((.048,.225,.044),(s*.215,-.008,.252),wood)
        box((.039,.04,.091),(s*.215,-.081,.21),dark)
        for z in (.255,.335):
            cyl(.014,.014,(s*.215,.037,z),"metal_dark",5,(90,0,0))
        for y in (-.073,.073):
            box((.083,.059,.044),(s*.215,y,.022),"metal_dark")
    for obj in parts():
        obj.scale *= 1.32
        obj.location *= 1.32


def lamp_post():
    cyl(.139,.072,(0,0,.036),slate,8)
    cone(.108,.062,.148,(0,0,.145),"metal_dark",8)
    cone(.055,.035,.737,(0,0,.556),"#32454B",8)
    for z,r in ((.221,.068),(.813,.059),(.898,.082)):
        cyl(r,.037,(0,0,z),gold,8)
    cone(.096,.181,.093,(0,0,.953),"metal_dark",4,(0,0,45))
    cone(.146,.201,.266,(0,0,1.111),"#FFDC76",4,(0,0,45))
    for x in (-1,1):
        for y in (-1,1):
            beam((x*.104,y*.104,.98),(x*.141,y*.141,1.244),.024,"#32454B")
    cone(.254,.051,.149,(0,0,1.298),"#32454B",4,(0,0,45))
    cyl(.061,.047,(0,0,1.373),wood,6)
    ball(.05,(0,0,1.426),gold)
    shrub(.084,-.132,.114)
    for s in (-1,1):
        ball(.046,(.086+s*.059,-.158,.154),"flower_pink")


def statue():
    # A carved stone hare with a gilded carrot.
    for r,h,z,col in ((.394,.087,.0435,slate),(.331,.099,.129,stone),
                      (.273,.19,.255,slate),(.336,.074,.365,pale)):
        cyl(r,h,(0,0,z),col,8,(0,0,22.5))
    box((.225,.027,.12),(0,-.252,.254),gold)
    ball(.198,(0,.031,.598),stone,scale=(1,1,1.31))
    ball(.202,(0,-.061,.854),pale,2)
    cone(.07,.058,.108,(0,.205,.537),pale,5)
    for s in (-1,1):
        ball(.097,(s*.129,-.084,.462),pale,scale=(.85,1.51,.71))
        ear = ball(.086,(s*.099,.004,1.142),pale,scale=(.83,.66,2.54))
        ear.rotation_euler = (-.17,s*.24,0)
        cone(.033,0,.037,(s*.115,-.212,.88),"window_dark",4,(90,0,0))
        ball(.069,(s*.11,-.156,.659),stone,scale=(1.1,1,.82))
    cone(.018,.078,.224,(0,-.199,.606),gold,6,(0,19,0))
    cone(.036,0,.042,(0,-.25,.829),slate,4,(90,0,0))


def scarecrow():
    cyl(.038,1.019,(0,0,.5095),dark,6)
    box((.895,.046,.051),(0,0,.748),wood)
    cone(.207,.135,.32,(0,0,.611),"cloth_blue",7)
    cyl(.156,.06,(0,0,.637),dark,7)
    for s in (-1,1):
        cone(.09,.071,.237,(s*.224,0,.728),"cloth_blue",6,(0,s*97,0))
        cone(.043,.084,.127,(s*.399,0,.706),"wheat",5,(0,s*97,0))
        cone(.027,0,.033,(s*.064,-.157,.954),"hair_dark",4,(90,0,0))
    ball(.178,(0,0,.954),"plaster_warm",2)
    cone(.034,0,.1,(0,-.197,.924),"carrot",5,(90,0,0))
    cyl(.151,.076,(0,0,.814),"cloth_red",7)
    box((.081,.034,.21),(.095,-.153,.751),"cloth_red",(0,-28,0))
    cyl(.291,.047,(0,0,1.084),"roof_thatch",8,(0,-7,0))
    cone(.188,.121,.166,(-.01,0,1.169),"wheat",7,(0,-7,0))
    cyl(.185,.047,(-.006,0,1.128),"roof_red_dark",7,(0,-7,0))
    for i in (-1,1):
        cone(.069,0,.185,(.064*i,0,.119),"leaf",5,(0,i*32,0))


def haystack():
    for x in (-.139,.139):
        for y in (-.202,.202):
            bale(x,y,0)
    for y in (-.2,.2):
        bale(0,y,.216)
    for i in range(4):
        box((.104,.016,.017),(-.139+i%2*.278,-.399,.081+.054*(i//2)),"roof_thatch")
    beam((.457,-.322,.014),(.257,.094,.761),.038,wood)
    box((.249,.035,.038),(.269,.072,.721),"metal_dark")
    for i in (-1,0,1):
        beam((.269+i*.099,.072,.718),(.223+i*.099,.173,.911),.024,"metal_dark")


generate("bench",park_bench,1,400)
generate("lamp",lamp_post,1,400)
generate("statue",statue,1,400)
generate("scarecrow",scarecrow,1,400)
generate("haystack",haystack,1,400)


verdigris = "#318683"
deep_teal = "#20525B"


def clock_tower():
    # Stepped stone base, narrow shaft and projecting clock chamber.
    for w,z,h,col in ((1.58,0,.14,slate),(1.46,.14,.82,stone),(1.55,.96,.11,pale),
                      (1.19,1.07,1.22,"plaster_warm"),(1.28,2.17,.14,pale),
                      (1.51,2.31,.12,deep_teal),(1.56,2.43,.052,gold),
                      (1.42,2.482,1.0,navy),(1.57,3.482,.078,gold),(1.69,3.56,.093,deep_teal)):
        box((w,w,h),(0,0,z+h/2),col)
    for i in range(3):
        box((1-.096*i,.354-.09*i,.063),(0,-.878+.045*i,.032+i*.063),pale)
    arch(0,-.741,.18,.834,.845,pale,.104)
    entrance(0,-.807,.18,.659,.778,deep_teal)
    for s in (-1,1):
        for t in (-1,1):
            for i in range(4):
                box((.21,.208,.19),(s*.659,t*.659,.246+i*.202),pale)
            box((.134,.134,1.15),(s*.563,t*.563,1.634),pale)
            box((.127,.127,1.04),(s*.675,t*.675,2.986),"plaster")
            for z in (2.56,3.412):
                box((.167,.167,.096),(s*.675,t*.675,z),gold)
        window(.73,s*.284,.557,.31,.493,True)
        for side in (False,True):
            x = s*.32
            box((.18,.05,.868) if not side else (.05,.18,.868),
                (x,-.601,1.624) if not side else (.601,x,1.624),deep_teal)
            box((.1,.03,.709) if not side else (.03,.1,.709),
                (x,-.63,1.641) if not side else (.63,x,1.641),"glass")
    for side in (False,True):
        start = set(parts())
        with moving("banner_side" if side else "banner", (.677,0,2.102) if side else (0,-.677,2.102), FRONT if side else ACROSS):
            prism([(-.174,1.483),(0,1.307),(.174,1.483),(.174,2.11),(-.174,2.11)],-.677,.042,"cloth_red")
            box((.175,.03,.175),(0,-.706,1.744),gold,(0,45,0))
        box((.45,.068,.064),(0,-.676,2.102),gold)
        for r,d,col in ((.521,.735,deep_teal),(.482,.781,gold),(.413,.822,"flower_white")):
            cyl(r,.05,(0,-d,2.984),col,20,(90,0,0))
        for i in range(12):
            a = math.pi*i/6
            box((.039,.02,.096 if i%3==0 else .052),
                (.348*math.sin(a),-.852,2.984+.348*math.cos(a)),navy,(0,i*30,0))
        for x,z in ((-.183,3.108),(.178,3.226)):
            beam((0,-.878,2.984),(x,-.878,z),.06,"black")
        ball(.064,(0,-.912,2.984),gold)
        if side:
            turn(set(parts())-start,math.pi/2)
    cone(1.235,.546,.261,(0,0,3.765),verdigris,4,(0,0,45))
    cone(.49,.092,.462,(0,0,4.089),deep_teal,8)
    cyl(.391,.047,(0,0,3.986),gold,8)
    for i in range(8):
        a = i*math.pi/4
        beam((.476*math.cos(a),.476*math.sin(a),3.874),(0,0,4.365),.031,verdigris)
    ball(.115,(0,0,4.354),gold)
    for s in (-1,1):
        for t in (-1,1):
            cone(.129,.024,.246,(s*.713,t*.713,3.747),deep_teal,6)
            ball(.056,(s*.713,t*.713,3.889),gold)
        shrub(s*.728,-.851,.195)
        lamp(s*.563,-.836,.745)
        for i in range(3):
            box((.112,.152,.143),(s*(.17+i*.19),-.643,2.194),pale)
            box((.152,.112,.143),(.643,s*(.17+i*.19),2.194),pale)


generate("clock_tower",clock_tower,2,3500)


def bandstand():
    wine = "#9D3450"
    for r,z,h,col in ((1,.058,.116,slate),(.952,.17,.13,stone),(.984,.25,.066,white),
                      (.935,.304,.051,light),(.978,1.387,.112,wine),(1.032,1.458,.048,gold)):
        cyl(r,h,(0,0,z),col,8,(0,0,22.5))
    for i in range(3):
        box((.766-i*.042,.42-i*.106,.101),(0,-.901+i*.053,.051+i*.101),pale)
    for i in range(8):
        a = math.radians(i*45-112.5)
        b = a+math.pi/4
        def point(angle,r,z):
            return (r*math.cos(angle),r*math.sin(angle),z)
        x,y,_ = point(a,.854,0)
        for w,h,z,col in ((.102,1.04,.83,white),(.153,.207,.426,deep_teal),
                          (.166,.047,.541,gold),(.155,.091,1.291,white)):
            box((w,w,h),(x,y,z),col,(0,0,i*45))
        for f in (.24,.76):
            beam(point(a if f<.5 else b,.854,1.119),point(a+f*math.pi/4,.819,1.344),.058,white)
        if i:
            for z,col in ((.404,deep_teal),(.706,verdigris)):
                beam(point(a,.854,z),point(b,.854,z),.067,col)
            for j in (-1,0,1):
                box((.04,.04,.28),point(a+math.pi/8+j*.182,.798,.554),white,(0,0,i*45))
        # Eight scalloped fabric panels with contrasting seams and hanging tassels.
        tint = "cloth_red" if i%2 else "#F57054"
        verts = [point(t,r,z) for r,z in ((1.073,1.466),(.559,1.695),(.149,2.081)) for t in (a,b)]
        c.mesh(verts,[(0,1,3,2),(2,3,5,4)],tint)
        for j in (0,2):
            beam(verts[j],verts[j+2],.04,gold)
        for j in range(3):
            left = Vector(verts[0]).lerp(Vector(verts[1]),j/3)
            right = Vector(verts[0]).lerp(Vector(verts[1]),(j+1)/3)
            mid = (left+right)*.5
            c.mesh([left,right,right-Vector((0,0,.089)),mid-Vector((0,0,.161)),left-Vector((0,0,.089))],
                   [(4,3,2,1,0)],tint)
        ball(.054,point(a,1.071,1.436),gold)
        if i in (0,1,2,3,7):
            x,y,_ = point(a+math.pi/8,.864,0)
            cyl(.015,.169,(x,y,1.258),dark,5)
            lamp(x,y,1.101)
    cone(.221,.116,.134,(0,0,2.061),wine,8,(0,0,22.5))
    ball(.092,(0,0,2.144),gold)
    cyl(.022,.512,(0,0,2.382),dark,6)
    with moving("flag", (0,0,2.524), UP):
        prism([(0,2.269),(.485,2.309),(.359,2.4),(.504,2.485),(0,2.469)],0,.028,"cloth_red").location.z = .154
    ball(.045,(0,0,2.65),gold)
    # A drum and a music stand on the stage.
    cyl(.188,.277,(.26,.153,.478),"cloth_red",10)
    for z in (.365,.604):
        cyl(.198,.048,(.26,.153,z),gold,10)
    cyl(.172,.023,(.26,.153,.631),white,10)
    cyl(.021,.422,(-.176,-.118,.534),dark,6)
    box((.361,.047,.232),(-.176,-.118,.787),dark,(-24,0,0))
    for s in (-1,1):
        box((.142,.023,.184),(-.176+s*.079,-.149,.805),"plaster",(-24,0,0))


generate("bandstand",bandstand,2,3500)


def bell(x,y,z):
    with moving("bell", (x,y,z+.392), ACROSS):
        ball(.061,(x,y,z),dark)
        cone(.17,.113,.097,(x,y,z+.071),gold,10)
        cone(.113,.087,.155,(x,y,z+.197),"#DE9432",10)
        cyl(.166,.036,(x,y,z+.04),"#FFD977",10)
        cyl(.037,.153,(x,y,z+.319),dark,6)


def chapel():
    indigo = "#434975"
    box((1.68,2.491,.181),(0,.124,.091),slate)
    box((1.51,2.354,1.344),(0,.124,.821),pale)
    c.gable_roof(1.51,2.354,.857,(0,.124,1.493),pale,"y")
    tiles(0,.124,1.284,.948,2.624,1.085,7,10,["#7C3340","#A04A54","#B05860","#8E3E49"])
    for s in (-1,1):
        beam((s*.965,-1.215,1.346),(0,-1.215,2.463),.092,"#7C3340")
        beam((s*.921,-1.22,1.318),(0,-1.22,2.386),.038,gold)
        for y in (-.988,-.259,.491,1.226):
            box((.233,.188,1.196),(s*.801,y,.656),stone)
            box((.314,.246,.299),(s*.809,y,.181),slate)
            box((.269,.231,.077),(s*.814,y,.376),pale)
            box((.293,.238,.127),(s*.794,y,1.226),pale,(0,s*22,0))
        for i in range(5):
            box((.176,.119,.114),(s*(.62-.053*(i%2)),-1.047,.287+i*.242),stone)
    for y in (-.629,.119,.86):
        start = set(parts())
        arch(y,-.766,.341,.431,.918,slate,.062)
        arch(y,-.804,.383,.32,.811,indigo)
        arch(y,-.831,.423,.228,.715,"#FFC35B")
        # Coloured glass in a warm pane: blue below, rose above; the light inside shows between them after dark.
        for dx,z,col in ((-.062,.55,"water"),(.062,.66,"flower_pink"),(-.062,.9,"flower_pink"),(.062,1.0,"water")):
            box((.094,.02,.11),(y+dx,-.846,z),col)
        box((.033,.034,.643),(y,-.859,.739),pale)
        for z in (.61,.79,.97):
            box((.263,.031,.03),(y,-.861,z),pale)
        box((.462,.125,.081),(y,-.807,.342),pale)
        turn(set(parts())-start,math.pi/2)
    for i in range(3):
        box((1.129-.109*i,.521-.125*i,.076),(0,-1.248+.062*i,.038+i*.076),pale)
    arch(0,-1.107,.221,.986,1.005,stone,.17)
    arch(0,-1.192,.221,.814,.913,"plaster",.079)
    arch(0,-1.243,.221,.696,.837,dark,.061)
    with moving("door", (-.293,-1.282,.221), UP):
        arch(0,-1.282,.221,.586,.763,"#984A37")
        box((.034,.034,.769),(0,-1.313,.604),dark)
        for s in (-1,1):
            for z in (.399,.744):
                box((.175,.037,.047),(s*.214,-1.314,z),"black")
            ball(.038,(s*.078,-1.337,.564),gold)
    for s in (-1,1):
        lamp(s*.61,-1.174,.854)
        shrub(s*.779,-1.274,.229)
    # Stained glass sunburst with eight inset petals.
    for r,y,col in ((.421,-1.089,stone),(.362,-1.146,"plaster"),(.319,-1.193,indigo)):
        cyl(r,.072,(0,y,1.592),col,16,(90,0,0))
    for i in range(8):
        a = math.pi*i/4
        petal = cyl(.071,.032,(.188*math.sin(a),-1.241,1.592+.188*math.cos(a)),
                    "#FFF0B8" if i%2 else "flower_pink",8,(90,i*45,0))
        petal.scale.y = 1.52
    cyl(.087,.044,(0,-1.263,1.592),gold,10,(90,0,0))
    for s in (-1,1):
        box((.122,.374,.713),(s*.259,-1.052,2.491),pale)
        box((.171,.424,.081),(s*.259,-1.052,2.768),stone)
        beam((s*.418,-1.342,2.784),(0,-1.342,3.119),.084,gold)
        box((.584,.557,.098),(s*.214,-1.052,2.953),indigo,(0,s*38,0))
    bell(0,-1.18,2.419)
    cyl(.033,.308,(0,-1.052,3.181),gold,6)
    ball(.09,(0,-1.052,3.356),gold)
    for y in (-.587,.143,.88):
        shrub(.888,y,.191)
        for i in (-1,0,1):
            ball(.063,(.961,y+i*.111,.263+.046*(i==0)),"flower_purple" if i else "flower_white")


generate("chapel",chapel,(2,3),3500)


def bakery(upgraded=False,style=None):
    lift = .648 if upgraded else 0
    box((1.57,1.319,.152),(0,.214,.076),slate)
    wall(style,(1.48,1.25,.929),(0,.214,.598),"plaster_warm")
    c.gable_roof(1.48,1.25,.559,(0,.214,1.062+lift),WALLS.get(style,"plaster"),"y")
    tiles(0,.214,.942+lift,.909,1.541,.705,5,5 if style == "brick" else 7,ROOFS.get(style,["roof_red","#CB5534","#D86A41","roof_red_dark"]))
    if upgraded:
        wall(style,(1.48,1.25,lift),(0,.214,1.062+lift/2),"plaster")
        for z in (1.085,1.667):
            box((1.562,1.339,.081),(0,.214,z),dark)
        for x in (-.702,0,.702):
            box((.072,.083,.553),(x,-.421,1.371),wood)
        for x in (-.351,.351):
            window(x,-.422,1.392,.339,.369,flowers=True,style=style)
        window(.745,-.069,1.359,.398,.332,True,deep_teal,style=style)
        for s in (-1,1):
            beam((s*.905,-.572,1.59),(0,-.572,2.291),.072,"plaster_warm")
        box((.085,.081,.568),(.73,-.403,1.37),dark)
        box((.387,.484,.118),(.609,.52,2.003),"roof_red_dark")
    for x in (-.711,-.181,.711):
        box((.087,.083,.984),(x,-.416,.575),dark)
    box((1.514,.091,.087),(0,-.423,1.02),dark)
    entrance(-.454,-.429,.084,.456,.761,"pine")
    box((.607,.36,.092),(-.454,-.587,.046),pale)
    box((.81,.082,.546),(.261,-.427,.562),dark)
    for i in range(3):
        box((.206,.036,.431),(.01+i*.249,-.482,.566),"#FFCE71")
    if style == "brick":
        box((.799,.038,.048),(.261,-.512,.575),"plaster")
    for i in range(7):
        x = .262+(i-3)*.163
        tint = (deep_teal if style else "roof_orange") if i%2==0 else white
        box((.163,.482,.055),(x,-.649,1.001),tint,(18,0,0))
        prism([(x-.081,.823),(x-.048,.77),(x+.048,.77),(x+.081,.823),
               (x+.081,.904),(x-.081,.904)],-.877,.045,tint)
    for x in (-.247,.771):
        box((.05,.05,.86),(x,-.855,.43),dark)
    box((.958,.411,.356),(.262,-.732,.178),wood)
    for z in (.087,.352):
        box((1.012,.447,.054),(.262,-.732,z),light)
    for x in (-.157,.255,.677):
        box((.048,.043,.307),(x,-.947,.207),dark)
    for i in range(4):
        x = -.061+i*.212
        ball(.102,(x,-.827,.423),"#EA9135",1,(1,1.939,1))
        for j in (-1,0,1):
            box((.125,.026,.021),(x,-.827+.075*j,.52-.017*abs(j)),"plaster_warm",(0,0,21))
        ball(.088,(x,-.619,.543),"#FFC764")
    if not upgraded:
        for i in range(3):
            box((.256,.05,.188),(-.049+i*.312,-.956,.212),"#338078")
            box((.116,.054,.116),(-.049+i*.312,-.989,.212),gold,(0,45,0))
    # A loaf on a painted oval above the awning.
    box((.362,.132,.13),(0,-.47,1.287+lift),dark)
    with moving("sign", (0,-.521,1.6+lift), ACROSS):
        for r,y,tint in ((.273,-.521,dark),(.234,-.563,deep_teal)):
            cyl(r,.061,(0,y,1.327+lift),tint,12,(90,0,0)).scale.x = 1.463
        ball(.122,(0,-.605,1.324+lift),"roof_orange",1,(2.08,.466,1))
        for i in (-1,0,1):
            box((.032,.034,.085),(i*.094,-.662,1.362+lift),"plaster",(0,22,0))
    # Brick oven flue and arched mouth on the east wall.
    box((.374,.463,1.979+lift),(.609,.52,1.001+lift/2),"brick")
    for w,z,h,col in ((.441,1.791,.081,"roof_red_dark"),(.478,1.987,.125,"plaster"),
                      (.419,2.07,.07,"brick"),(.287,2.103,.014,"black")):
        box((w,w+.07,h),(.609,.52,z+lift),col)
    for i in range(4):
        box((.031,.143,.061),(.799,.454+i%2*.145,1.431+.096*i+lift),"roof_orange")
    box((.292,.626,.246),(.877,.52,.143),stone)
    for r,x,col in ((.295,.832,"brick"),(.22,.906,"black"),(.132,.946,"roof_orange")):
        cyl(r,.146,(x,.52,.3),col,8 if style == "brick" else 12,(0,90,0))
    box((.316,.664,.064),(.882,.52,.271),slate)
    window(.741,-.102,.568,.363,.406,True,flowers=True,style=style)
    barrel(-.767,-.803,.171)
    if not upgraded:
        # Flour sack with a gathered neck and a blue mill stripe.
        ball(.178,(.926,-.61,.209),"plaster",1,(.86,.89,1.17))
        cone(.043,.081,.092,(.926,-.61,.39),"roof_thatch",7)
        cyl(.057,.036,(.926,-.61,.352),dark,7)
        cyl(.161,.071,(.926,-.61,.212),"cloth_blue",8)


era_models("bakery",lambda style=None: bakery(False,style))
era_models("bakery_2",lambda style=None: bakery(True,style),styles=("stone","brick"))


def workshop(upgraded=False,style=None):
    post = WALLS.get(style,dark)
    box((1.754,1.21,.129),(0,.289,.065),wood)
    box((1.627,.088,1.021),(0,.821,.614),WALLS.get(style,wood))
    for x in (-.764,.764):
        for y in (-.267,.798):
            box((.129,.131,1.044),(x,y,.55),post)
            box((.169,.171,.201),(x,y,.101),stone)
            beam((x,y,.768),(x*.574,y,1.046),.084,light)
        box((.127,1.239,.101),(x,.282,1.017),wood)
    if style:
        wall(style,(.112,.544,.836),(.747,.512,.554),wood)
        for x in (-.764,.764):
            box((.166,.17,.093),(x,-.267,.948),pale)
    else:
        for i in range(7):
            box((.069,.544,.11),(.768,.512,.195+i*.12),light if i%2 else wood)
    box((1.72,.141,.106),(0,-.277,1.049),dark)
    c.gable_roof(1.651,1.204,.477,(0,.287,1.089),WALLS.get(style,wood),"y")
    tiles(0,.287,1.019,.961,1.497,.559,4,6,ROOFS.get(style,["pine","#417E67","#4A926E","#40745B"]))
    for s in (-1,1):
        beam((0,-.476,1.576),(s*.965,-.476,1.014),.068,light)
    # Crossed mallet and chisel.
    beam((-.212,-.36,1.104),(.165,-.36,1.432),.055,dark)
    box((.231,.077,.116),(.141,-.377,1.402),"metal_dark",(0,42,0))
    beam((.188,-.41,1.108),(-.152,-.41,1.411),.056,"metal")
    box((.077,.076,.195),(-.129,-.429,1.386),"roof_red",(0,-47,0))
    box((.58,.392,.099),(-.37,.442,.469),light)
    for x in (-.561,-.157):
        box((.121,.328,.306),(x,.441,.278),dark)
    barrel(-.439,-.117,.174,.128)
    for i in range(3):
        box((.295,.217,.064),(-.389,.401,.547+i*.068),wood if i%2 else light,(0,0,6*i))
    lamp(.765,-.339,.82)
    for i in range(3):
        box((.044,.058,.437),(.827,.367+i*.155,.658),"metal_dark")
        box((.079,.09,.171),(.839,.367+i*.155,.865),"roof_red" if i==1 else dark)
    box((.041,.553,.073),(.86,.515,.691),light)
    for x,y,z in ((.223,-.207,.27),(.509,-.207,.27),(.365,-.207,.518)):
        cyl(.143,.996,(x,y+.318,z),"trunk",9,(90,0,0))
        cyl(.121,.032,(x,y-.188,z),"plaster_warm",9,(90,0,0))
        cyl(.058,.02,(x,y-.208,z),light,8,(90,0,0))
    for i in range(4):
        box((.117,.988,.111),(.94,.352,.056+i*.115),wood if i%2 else light,(0,0,2-i*2))
    for i in range(3):
        box((.139,.088,.924-i*.092),(-.926+i*.139,-.476,.465-i*.044),light if i%2 else wood,(-14,-7,0))
    for x in (-.199,.489):
        for s in (-1,1):
            beam((x,-.718+s*.191,.033),(x,-.718-s*.023,.426),.072,dark)
        box((.077,.321,.067),(x,-.718,.149),wood)
    box((1.026,.137,.101),(.132,-.718,.411),wood)
    for i in range(2):
        box((1.194,.147,.052),(.135+i*.104,-.718,.489+i*.054),light if i else "plaster_warm",(0,0,6-i*11))
    # A painted caddy of long-handled chisels beside the trestle.
    box((.255,.231,.287),(-.526,-.867,.144),"#277771")
    box((.277,.248,.06),(-.526,-.867,.279),light)
    for i in (-1,0,1):
        x = -.526+i*.086
        box((.048,.05,.278),(x,-.867,.42),"metal_dark",(0,i*12,0))
        box((.076,.072,.144),(x+i*.039,-.867,.57+.057*(i==0)),"roof_red" if i else gold,(0,i*12,0))
    box((.117,.386,.086),(.457,-.731,.602),"metal",(-8,0,-19))
    box((.166,.122,.105),(.504,-.875,.633),"roof_red_dark",(0,0,-19))
    # Carpenter's mallet on the sawhorse.
    with moving("mallet", (-.22,-.739,.594), ACROSS):
        box((.351,.048,.046),(-.076,-.739,.594),dark)
        box((.108,.224,.1),(.105,-.739,.612),light)
    if upgraded:
        # A broad cross-gable brings light into the timber loft.
        wall(style,(.777,.877,.53),(.383,.281,1.451),wood)
        c.gable_roof(.776,.877,.329,(.383,.281,1.716),WALLS.get(style,light))
        for s in (-1,1):
            box((.978,.668,.079),(.386,.281+s*.256,1.865),ROOFS[style][0] if style else "#346D58",(-s*36,0,0))
            beam((.887,.281,2.053),(.887,.281+s*.531,1.668),.069,light)
            for i in range(4):
                box((.217,.656,.038),(.056+i*.227,.281+s*.278,1.923),
                    ROOFS.get(style,("pine","#4A926E"))[i%2],(-s*36,0,0))
            window(.778,.281+s*.202,1.524,.333,.334,True,style=style)
            box((.078,.068,.469),(.776,.281+s*.428,1.492),dark)
        cyl(.058,1.069,(.374,.281,2.092),gold if style else "pine",7,(0,90,0))
        box((.169,1.049,.085),(.759,.281,1.321),light)
        cyl(.106,.062,(.785,.281,1.829),dark,9,(0,90,0))
        cyl(.073,.039,(.824,.281,1.829),gold,9,(0,90,0))
        # Saw-blade trade sign and projecting porch.
        box((1.713,.497,.071),(0,-.599,1.085),ROOFS[style][0] if style else "pine",(12,0,0))
        box((1.789,.089,.087),(0,-.848,1.038),light)
        for s in (-1,1):
            beam((s*.77,-.283,.683),(s*.77,-.791,1.011),.075,dark)
            box((.109,.091,.938),(s*.794,-.81,.474),WALLS.get(style,wood))
            box((.165,.155,.167),(s*.794,-.81,.087),stone)
        beam((0,-.365,1.397),(0,-.819,1.397),.114,dark)
        with moving("saw", (0,-.864,1.434), FRONT):
            teeth = []
            for i in range(24):
                a = i*math.pi/12
                r = .366 if i%2 else .298
                teeth.append((r*math.cos(a),1.434+r*math.sin(a)))
            prism(teeth,-.864,.058,"metal")
            cyl(.253,.053,(0,-.909,1.434),dark,12,(90,0,0))
            cyl(.207,.039,(0,-.948,1.434),light,12,(90,0,0))
            cyl(.089,.043,(0,-.979,1.434),gold,8,(90,0,0))


era_models("workshop",lambda style=None: workshop(False,style))
era_models("workshop_2",lambda style=None: workshop(True,style))


def school(style=None):
    box((2.356,1.726,.198),(0,.441,.099),slate)
    wall(style,(2.242,1.615,1.083),(0,.441,.729),"brick")
    c.gable_roof(2.242,1.615,.612,(0,.441,1.27),WALLS.get(style,"roof_red"))
    start = set(parts())
    tiles(0,0,1.18,.984,2.646,.732,5,9,ROOFS.get(style,[navy,"#496687","#44577A","#425B7D"]))
    for obj in set(parts())-start:
        obj.location.x,obj.location.y = obj.location.y,.441-obj.location.x
        obj.rotation_euler.z -= math.pi/2
    for s in (-1,1):
        for t in (-1,1):
            box((.116,.117,1.123),(s*1.085,.441+t*.779,.724),"plaster")
        for x in (.528,.906):
            window(s*x,-.368,.727,.299,.581,style=style)
            box((.336,.087,.079),(s*x,-.401,1.028),"plaster")
        window(1.122,.441+s*.386,.731,.442,.576,True,style=style)
        box((.091,.491,.086),(1.143,.441+s*.386,1.021),"plaster")
        beam((1.168,.441+s*.904,1.214),(1.168,.441,1.868),.084,"plaster")
    box((.089,1.723,.096),(1.134,.441,1.229),"plaster")
    cyl(.188,.093,(1.145,.441,1.485),"plaster",12,(0,90,0))
    cyl(.132,.05,(1.186,.441,1.485),navy,12,(0,90,0))
    for i in (-1,0,1):
        box((.047,.196,.025),(1.218,.441,1.485+i*.068),light)
    # Projecting entrance and open school bell.
    wall(style,(.796,.641,1.455),(0,-.512,.812),"roof_red")
    for s in (-1,1):
        box((.094,.113,1.359),(s*.363,-.806,.853),"plaster")
        box((.091,.096,.538),(s*.242,-.701,1.811),"plaster")
        box((.091,.096,.538),(s*.242,-.309,1.811),"plaster")
    for w,h,z,col in ((.909,.105,1.556,white),(.747,.079,1.637,navy),(.78,.088,2.087,white)):
        box((w,w,h),(0,-.512,z),col)
    if style == "stone":
        for s in (-1,1):
            for i in range(5):
                box((.162,.155,.141),(s*.342,-.804,.311+i*.258),pale)
        box((.923,.923,.091),(0,-.512,2.13),pale)
    if style == "brick":
        cyl(.433,.073,(0,-.512,2.158),gold,8)
        cone(.439,.333,.174,(0,-.512,2.277),deep_teal,8)
        cone(.333,.085,.144,(0,-.512,2.436),verdigris,8)
    else:
        cone(.631,.071,.379,(0,-.512,2.309),navy,4,(0,0,45))
    ball(.069,(0,-.512,2.521),gold)
    box((.117,.364,.062),(0,-.763,2.053),dark)
    bell(0,-.853,1.683)
    entrance(0,-.849,.205,.576,.849,deep_teal)
    for i in range(3):
        box((.909-.081*i,.45-.113*i,.074),(0,-1.038+.056*i,.037+i*.074),pale)
    box((.527,.084,.285),(0,-.852,1.275),dark)
    box((.463,.031,.231),(0,-.911,1.275),deep_teal)
    for s in (-1,1):
        box((.187,.042,.148),(s*.096,-.94,1.278),white,(0,-s*11,0))
        box((.745,.063,.057),(s*.965,-1.322,.178),light)
        for i in range(6):
            box((.082,.054,.322),(s*(.63+i*.131),-1.351,.161),"plaster")
            cone(.058,0,.083,(s*(.63+i*.131),-1.351,.363),"plaster",4,(0,0,45))
        shrub(s*1.273,-.373,.232)
    bench(.891,-.817)
    ball(.129,(-.821,-.949,.129),"cloth_yellow")
    ball(.101,(-1.036,-.811,.101),"cloth_blue")


era_models("school",school,3,("stone","brick"))


def land_sign():
    box((.161,.168,.856),(0,0,.428),dark)
    box((.113,.034,.433),(0,-.086,.217),light)
    for s in (-1,1):
        beam((0,0,.164),(s*.317,0,.426),.078,wood)
    # A broad face turned toward the isometric camera.
    for w,h,y,d,col in ((.6,.357,0,.214,dark),(.57,.331,-.115,.026,light),
                        (.516,.273,-.145,.043,"cloth_yellow")):
        prism([(-w+.086,.694-h),(w-.086,.694-h),(w,.78-h),(w,.608+h),
               (w-.086,.694+h),(-w+.086,.694+h),(-w,.608+h),(-w,.78-h)],y,d,col)
    box((.409,.037,.126),(0,-.177,.696),"pine")
    box((.127,.041,.411),(0,-.178,.696),"pine")
    for x in (-.431,.431):
        cyl(.036,.032,(x,-.168,.696),dark,6,(90,0,0))
    turn(parts(),math.pi/4)


generate("land_sign",land_sign,1,400)


def cart():
    for s in (-1,1):
        with moving("wheels", (0,.123,.224), ACROSS):
            cyl(.224,.069,(s*.328,.123,.224),dark,10,(0,90,0))
            verts = [(s*.364,.123+.177*math.cos(i*math.pi/5),.224+s*.177*math.sin(i*math.pi/5))
                     for i in range(10)]
            c.mesh(verts,[tuple(range(10))],light)
            cyl(.073,.049,(s*.384,.123,.224),"metal_dark",6,(0,90,0))
        box((.051,.939,.06),(s*.212,-.026,.225),dark)
        box((.048,.048,.214),(s*.211,-.142,.107),wood)
        box((.048,.668,.214),(s*.272,.134,.385),wood)
        box((.063,.709,.046),(s*.272,.134,.501),light)
        box((.519,.041,.198),(0,.131+s*.311,.389),light)
    box((.58,.695,.063),(0,.139,.269),dark)
    for i in range(3):
        for s in (-1,1):
            ball(.129,(s*.118,-.071+i*.201,.511),("pumpkin","leaf_light","flower_red")[i])


generate("cart",cart,1,400)


def ditch_stakes():
    for x in (-.406,.406):
        box((.058,.058,.324),(x,0,.162),wood)
        box((.064,.064,.071),(x,0,.297),"roof_red")
        box((.076,.076,.036),(x,0,.228),"plaster_warm")
        beam((x,0,.228),(0,0,.19),.018,"cloth_white")


def ditch(corner=False):
    # Same turns and overlays as fence_tile. Keep the bed below water (.012)
    # and the gaps between banks below the bed so crossing arms stay open.
    bed = [(-.5,-.21),(.5,-.21),(.5,.21),(-.5,.21)]
    if corner:
        bed = [(-.5,-.21),(.21,-.21),(.21,.5),(-.21,.5),(-.21,.21),(-.5,.21)]
    c.mesh([(x,y,.008) for x,y in bed],[tuple(range(len(bed)))],"soil_dark")

    # Each section runs from the cut face across the broken rim to the grass.
    def bank(rows):
        verts = [v for row in rows for v in row]
        faces = [(i,i+4,i+5,i+1) for i in range(len(verts)-4) if i%4!=3]
        obj = c.mesh(verts,faces)
        for color in ("soil","#BB824B","soil_light"):
            obj.data.materials.append(c.mat(color))
        for face in obj.data.polygons:
            face.material_index = face.index%3
        return obj

    edge = [(-.5,.21,.008),(-.5,.252,.061),(-.5,.304,.068),(-.5,.384,0)]
    ridge = [(-.336,.21,.008),(-.361,.271,.074),(-.327,.321,.093),(-.35,.404,0)]
    gap = [(-.21,.21,.008),(-.21,.255,.006),(-.21,.292,.004),(-.21,.377,0)]
    if not corner:
        rows = [edge,ridge,gap]
        rows += [[(-x,y,z) for x,y,z in row] for row in reversed(rows)]
        bank(rows)
        turn([bank(rows)],math.pi)
        return

    # West to north. Mitre the inside bank and round the outside of the bend.
    inside = [(-d,d,z) for d,z in ((.21,.008),(.248,.06),(.286,.068),(.353,0))]
    bank([edge,inside,[(-y,-x,z) for x,y,z in edge]])
    outside = [[(x,-y,z) for x,y,z in row] for row in (edge,ridge,gap)]
    outside.append([(.185,-.21,.008),(.188,-.261,.006),(.194,-.312,.004),(.202,-.366,0)])
    bend = [(.21,-.21,.008),(.238,-.238,.043),(.267,-.267,.052),(.312,-.312,0)]
    bank([[(-y,-x,z) for x,y,z in row] for row in outside]+[bend]+outside[::-1])


generate("ditch_stakes",ditch_stakes,1,100)
generate("ditch",ditch,1,100)
generate("ditch_corner",lambda: ditch(True),1,100)


def fence_tile(corner=False):
    # Corner arms point west and north (-X, +Y in Blender).
    for z in (.147,.353):
        if corner:
            box((.5,.062,.079),(-.25,0,z),light)
            box((.062,.5,.079),(0,.25,z),light)
        else:
            box((1,.062,.079),(0,0,z),light)
    for x in ((0,) if corner else (-.25,.25)):
        box((.117,.116,.473),(x,0,.237),wood)
        cone(.088,.046,.076,(x,0,.511),light,4,(0,0,45))
        box((.126,.124,.062),(x,0,.077),dark)
        for z in (.147,.353):
            cyl(.019,.132,(x,0,z),"metal_dark",6,(90,0,0))


def stone_wall(corner=False):
    def block(x,y,w,d,row,i):
        h = (.156,.119,.184,.147)[i] if row==2 else .16
        col = ("#8D8676","#776E63","#958B7A","#847E73")[i] if row==2 else (
            stone,"#998E7D","#C4BBA8")[i+row]
        c.bevel(box((w,d,h),(x,y,row*.15+h/2),col),.127)

    if corner:
        box((.522,.231,.322),(-.214,0,.161),"#756D60")
        box((.231,.483,.322),(0,.234,.161),"#756D60")
        block(-.172,0,.656,.313,0,0)
        block(0,.33,.303,.34,0,1)
        block(-.33,0,.34,.304,1,0)
        block(0,.172,.313,.656,1,1)
        block(-.33,0,.34,.311,2,3)
        block(0,0,.308,.308,2,2)
        block(0,.33,.299,.34,2,0)
    else:
        # Stagger the joints over a recessed core.
        box((.953,.232,.322),(0,0,.161),"#756D60")
        for row,edges in enumerate(((-.5,-.148,.5),(-.5,.139,.5),(-.5,-.218,.033,.293,.5))):
            for i,(a,b) in enumerate(zip(edges,edges[1:])):
                depth = (.311,.299,.316,.304)[(row+i)%4]
                left = a+.003 if i else a
                right = b-.003 if i<len(edges)-2 else b
                block((left+right)/2,0,right-left,depth,row,i)
    # Folded ivy leaves drape down the front course.
    for i,(x,z) in enumerate(((-.375,.407),(-.287,.368),(-.347,.309),(-.28,.253),(-.311,.198))):
        c.mesh([(0,0,.048),(-.062,-.012,.014),(0,-.026,-.071),(.062,-.012,.014),(0,-.051,0)],
               [(0,1,4),(1,2,4),(2,3,4),(3,0,4)],"leaf" if i%2 else "hedge",(x,-.149,z))


generate("fence",fence_tile,1,400)
generate("fence_corner",lambda: fence_tile(True),1,400)
generate("stone_wall",stone_wall,1,400)
generate("stone_wall_corner",lambda: stone_wall(True),1,400)


def pumpkin_patch_decor():
    box((.678,.501,.287),(-.107,.154,.144),wood)
    for z in (.052,.267):
        box((.718,.539,.063),(-.107,.154,z),light)
    for x in (-.409,.194):
        box((.066,.553,.294),(x,.154,.147),dark)
    beam((-.388,-.133,.036),(.181,-.133,.257),.055,light)
    box((.586,.416,.043),(-.107,.154,.293),dark)
    for x,y,z,r,tint in ((-.266,.16,.295,.205,"pumpkin"),(.081,.133,.302,.173,"roof_orange"),
                         (.257,-.234,0,.234,"pumpkin"),(-.116,-.295,0,.164,"#FFA52B"),
                         (-.174,.141,.558,.154,"pumpkin")):
        verts,faces = [],[]
        for k,(radius,h) in enumerate(((.69,0),(1.08,.62),(.774,1.294))):
            for i in range(10):
                a = i*math.tau/10
                w = radius*r*(.84 if i%2 else 1)
                verts.append((w*math.cos(a),w*math.sin(a),h*r))
                j,m = k*10+i,k*10+(i+1)%10
                if k:
                    faces.append((j-10,m-10,m,j))
        faces.append(tuple(range(20,30)))
        fruit = c.mesh(verts,faces,tint,(x,y,z))
        fruit.data.materials.append(c.mat("pumpkin_dark" if tint=="pumpkin" else "pumpkin"))
        for face in fruit.data.polygons:
            if face.index%2:
                face.material_index = 1
        cone(.044,.027,.104,(x,y,z+r*1.29+.041),"pine",4,(0,17,0))


def well_bucket():
    cone(.223,.284,.394,(0,0,.197),wood,10)
    for i in range(10):
        a,b = (i+.022)*math.tau/10,(i+.978)*math.tau/10
        verts = [(r*math.cos(t),r*math.sin(t),z) for r,z in ((.23,0),(.297,.425),(.258,.425),(.25,.357))
                 for t in (a,b)]
        c.mesh(verts,[(0,1,3,2),(2,3,5,4),(4,5,7,6)],light if i%3 else "#AF7746")
    for r,z in ((.252,.073),(.293,.323)):
        cyl(r,.052,(0,0,z),"metal_dark",10)
    cyl(.252,.017,(0,0,.394),"water",10)
    for i in range(6):
        a,b = i*math.pi/6,(i+1)*math.pi/6
        beam((.296*math.cos(a),0,.343+.36*math.sin(a)),
             (.296*math.cos(b),0,.343+.36*math.sin(b)),.031,"metal_dark")
    for s in (-1,1):
        cyl(.049,.064,(s*.293,0,.345),gold,6,(0,90,0))
        box((.09,.025,.013),(.067*s,-.056+.048*s,.406),"water_light",(0,0,12))
    cyl(.046,.236,(0,0,.698),dark,7,(0,90,0))


generate("pumpkin_patch_decor",pumpkin_patch_decor,1,400)
generate("well_bucket",well_bucket,1,400)


def civic_clock(r,z,y,face="flower_white"):
    for scale,d,col in ((1,0,navy),(.918,.041,gold),(.813,.072,face)):
        cyl(scale*r,.049,(0,y-d,z),col,16,(90,0,0))
    for i in range(12):
        a = math.pi*i/6
        tick = c.mesh([(-.019,0,-.036),(.019,0,-.036),(.019,0,.036),(-.019,0,.036)],
                      [(0,1,2,3)],navy,(.66*r*math.sin(a),y-.101,z+.66*r*math.cos(a)))
        tick.rotation_euler.y = a
    for dx,dz in ((-.395,.242),(.321,.487)):
        beam((0,y-.119,z),(r*dx,y-.119,z+r*dz),.042,navy)
    ball(.049,(0,y-.145,z),gold)


def grand_hall(grand):
    # Keep the original hall's blue roof, sandstone wings and red ceremonial stair.
    top = 1.92 if grand else 1.592
    box((2.726,2.41,.124),(0,.004,.062),slate)
    box((2.797,.515,.068),(0,-1.212,.034),slate)
    box((2.588,1.758,.822),(0,.297,.532),stone)
    box((2.516,1.757,top-.895),(0,.297,(top+.895)/2),"plaster")
    box((2.653,1.832,.097),(0,.297,.932),dark)
    c.gable_roof(2.52,1.752,.553,(0,.297,top),"plaster")
    start = set(parts())
    tiles(0,0,top-.096,1.048,2.906,.672,4,7,[blue,"#416998","#5C91C0","#4879A9"])
    turn(set(parts())-start,-math.pi/2)
    for obj in set(parts())-start:
        obj.location.y += .297
    for y in (.244,.897):
        window(1.295,y,.532,.361,.417,True)
        window(1.263,y,(top+.934)/2,.385,top-1.161,True)
    box((.119,1.846,.092),(1.292,.294,top),dark)
    box((.092,.096,.531),(1.294,.297,top+.244),dark)
    for s in (-1,1):
        beam((1.292,.297+s*.613,top),(1.292,.297+s*.071,top+.405),.071,dark)
    # Two projecting entrance wings. The upper tier adds lantern turrets.
    for s in (-1,1):
        x = s*.956
        box((.777,.764,top-.11),(x,-.542,(top+.11)/2),"plaster_warm")
        for w,h,z,col in ((.818,.184,.202,pale),(.832,.105,.929,dark),
                          (.874,.099,top-.064,navy),(.886,.042,top+.011,gold)):
            box((w,w,h),(x,-.542,z),col)
        for dx in (-.326,.326):
            box((.078,.077,top-.316),(x+dx,-.911,(top+.216)/2),pale)
        window(x,-.925,.562,.42,.428)
        if s>0:
            window(1.347,-.542,.561,.388,.417,True)
            window(1.347,-.542,(top+.922)/2,.394,top-1.184,True)
        with moving("banner_left" if s<0 else "banner_right", (x,-.957,top-.133), ACROSS):
            prism([(x-.184,1.121),(x,1.015),(x+.184,1.121),(x+.184,top-.116),(x-.184,top-.116)],
                  -.959,.053,"cloth_red")
            box((.19,.027,.19),(x,-1.001,(top+1)/2),gold,(0,45,0))
        box((.466,.086,.055),(x,-.957,top-.133),gold)
        cone(.703,.122,.48,(x,-.542,top+.262),blue,4,(0,0,45))
        if grand:
            box((.306,.31,.358),(x,-.542,top+.47),navy)
            for dx in (-.114,.114):
                box((.042,.327,.24),(x+dx,-.542,top+.513),gold)
            box((.391,.391,.05),(x,-.542,top+.645),gold)
            cone(.337,.048,.299,(x,-.542,top+.806),deep_teal,4,(0,0,45))
        ball(.069,(x,-.542,top+(.967 if grand else .528)),gold)
    # The clock tower grows out of the portico.
    dial = 2.403 if grand else 1.968
    r = .464 if grand else .381
    eave = dial+r+.132
    box((1.074,1.019,eave-.118),(0,-.49,(eave+.118)/2),"plaster_warm")
    for s in (-1,1):
        box((.107,.097,eave-1.218),(s*.494,-.986,(eave+1.218)/2),navy)
    for w,z,h,col in ((1.143,1.239,.115,pale),(1.187,1.324,.064,navy),
                      (1.178,eave-.066,.081,navy),(1.223,eave,.056,gold)):
        box((w,w,h),(0,-.49,z),col)
    civic_clock(r,dial,-1.021)
    cone(.939,.572,.195,(0,-.49,eave+.114),navy,4,(0,0,45))
    peak = eave+(.686 if grand else .572)
    for y in (-.775,-.554,-.333):
        box((.048,.157,.441),(.547,y,dial),navy)
        box((.029,.091,.346),(.578,y,dial),"glass")
    if grand:
        # Balcony and a tiered copper roof with a gilded lantern.
        box((1.226,.334,.079),(0,-1.114,1.387),pale)
        box((1.188,.066,.059),(0,-1.245,1.696),gold)
        for i in range(-3,4):
            box((.05,.047,.268),(i*.18,-1.245,1.547),navy)
        with moving("banner", (0,-1.272,1.69), ACROSS):
            box((.424,.066,.357),(0,-1.272,1.51),"cloth_red")
            box((.169,.037,.169),(0,-1.319,1.516),gold,(0,45,0))
        cone(.666,.302,.246,(0,-.49,eave+.28),verdigris,4,(0,0,45))
        cyl(.269,.062,(0,-.49,eave+.409),gold,8)
        cone(.291,.054,.244,(0,-.49,eave+.562),deep_teal,8)
    else:
        cone(.666,.104,.415,(0,-.49,eave+.3645),blue,4,(0,0,45))
    for s in (-1,1):
        if grand:
            beam((s*.448,-.938,eave+.189),(s*.184,-.674,eave+.421),.037,gold)
        else:
            beam((s*.448,-.938,eave+.189),(0,-.49,peak+.072),.037,gold)
    cyl(.029,.405,(0,-.49,peak+.18),dark,6)
    with moving("flag", (0,-.49,peak+.26), UP):
        prism([(0,peak+.145),(.637,peak+.16),(.476,peak+.266),(.666,peak+.364),(0,peak+.37)],
              -.49,.028,"cloth_red")
    ball(.058,(0,-.49,peak+.389),gold)
    arch(0,-1.037,.282,.806,.953,pale,.089)
    entrance(0,-1.101,.287,.686,.849)
    for s in (-1,1):
        box((.12,.124,.921),(s*.445,-1.082,.749),pale)
        box((.174,.177,.115),(s*.445,-1.079,1.142),stone)
    for i in range(3):
        box((1.24-.073*i,.491-.115*i,.084),(0,-1.222+.0575*i,.079+.084*i),pale)
        box((.518,.119,.092),(0,-1.414+.115*i,.081+i*.084),"cloth_red")
    for s in (-1,1):
        for i in range(2):
            box((.39,.397,.041),(s*(.812+i*.397),-1.286,.067),pale if i else stone)
        shrub(s*1.181,-1.178,.214)


generate("townhall_2",lambda: grand_hall(False),3,2500)
generate("townhall_3",lambda: grand_hall(True),3,2500)


def civic_hall(city):
    # The Grand Hall's openings stay in place behind the new facade.
    trim = "#FFE7B6"
    body = "#EBCC99" if city else "brick"
    cloth = "cloth_red" if city else "#127276"
    box((2.85,2.756,.128),(0,-.071,.064),slate)
    box((2.588,1.758,.822),(0,.297,.532),stone)
    if city:
        box((2.516,1.757,1.025),(0,.297,1.4075),body)
    else:
        wall("brick",(2.516,1.757,1.025),(0,.297,1.4075),body)
    box((2.653,1.832,.097),(0,.297,.932),pale)
    for y in (.244,.897):
        window(1.295,y,.532,.361,.417,True,style="brick")
        window(1.263,y,1.427,.385,.759,True,style="brick")
    for s in (-1,1):
        x = s*.956
        box((.777,.764,1.81),(x,-.542,1.015),body)
        for w,h,z,col in ((.822,.184,.202,pale),(.842,.105,.929,trim),(.88,.111,1.901,pale)):
            box((w,w,h),(x,-.542,z),col)
        window(x,-.925,.562,.42,.428,style="brick")
        if s>0:
            window(1.347,-.542,.561,.388,.417,True,style="brick")
            window(1.347,-.542,1.421,.394,.736,True,style="brick")
        box((.477,.077,.058),(x,-.957,1.787),gold)
        with moving("banner_left" if s<0 else "banner_right", (x,-.957,1.787), ACROSS):
            prism([(x-.184,1.121),(x,1.015),(x+.184,1.121),(x+.184,1.804),(x-.184,1.804)],
                  -.959,.053,cloth)
            box((.205,.031,.205),(x,-1.001,1.432),gold,(0,45,0))
            box((.371,.029,.052),(x,-.995,1.708),gold)
    box((1.074,1.019,2.89),(0,-.49,1.563),body)
    for y in (-.775,-.554,-.333):
        box((.048,.157,.441),(.547,y,2.403),navy)
        box((.029,.091,.346),(.578,y,2.403),"glass")
    for w,z,h,col in ((1.17,1.24,.118,pale),(1.2,1.914,.084,trim),(1.212,2.963,.094,gold)):
        box((w,w,h),(0,-.49,z),col)
    civic_clock(.367 if city else .464,2.552 if city else 2.403,-1.021,"#FFF0B8" if city else "flower_white")
    arch(0,-1.037,.282,.806,.953,pale,.089)
    entrance(0,-1.101,.287,.686,.849)
    for i in range(3):
        box(((2.964 if city else 1.33)-.084*i,.54-.105*i,.094),(0,-1.262+.0525*i,.047+.094*i),trim)
        box((.531,.116,.099),(0,-1.477+.105*i,.052+.094*i),cloth)
    if city:
        # A limestone colonnade, an open bell stage and a ribbed copper dome.
        for x in (-1.306,-.61,.61,1.306):
            cyl(.107,1.486,(x,-1.135,1.134),"plaster",8)
            for z in (.349,1.84):
                box((.273,.281,.147),(x,-1.135,z),pale)
        box((2.958,2.721,.148),(0,0,1.967),trim)
        box((2.891,2.672,.068),(0,0,2.074),gold)
        # Seams of folded copper and two skylights: a plain roof was one dark field from above.
        cone(2.021,1.352,.092,(0,0,2.152),verdigris,4,(0,0,45))
        for i in range(-3,4):
            for turned_ in (False,True):
                p,q = (i*.4,-1.42,2.112),(i*.27,-.97,2.204)
                beam((-p[1],p[0],p[2]) if turned_ else p,(-q[1],q[0],q[2]) if turned_ else q,.034,"#58ABA1")
        for x,y in ((.62,.72),(-.62,.72),(.98,-.1)):
            box((.5,.42,.12),(x,y,2.25),trim)
            c.mesh([(x-.21,y-.17,2.315),(x+.21,y-.17,2.315),(x+.21,y+.17,2.36),(x-.21,y+.17,2.36)],[(0,1,2,3)],"#FFDE86")
        for x in (-1.217,1.217):
            for y in (-1.123,1.123):
                box((.22,.22,.117),(x,y,2.204),trim)
                ball(.115,(x,y,2.343),gold)
        for x in (-.475,.475):
            for y in (-.924,-.056):
                box((.131,.131,.491),(x,y,3.242),trim)
        box((.681,.56,.065),(0,-1.021,3.032),navy)
        box((.093,.557,.087),(0,-1.048,3.466),dark)
        bell(0,-1.247,3.108)
        cyl(.897,.094,(0,-.49,3.508),gold,12)
        for r1,r2,z,h,col in ((.891,.829,3.691,.287,verdigris),(.829,.637,3.972,.275,verdigris),
                              (.637,.312,4.211,.205,"#58ABA1"),(.312,.103,4.361,.095,gold)):
            cone(r1,r2,h,(0,-.49,z),col,12)
        for i in range(12):
            a = i*math.pi/6
            rib = [(r*math.cos(a),-.49+r*math.sin(a),z)
                   for r,z in ((.891,3.55),(.829,3.835),(.637,4.109),(.312,4.314))]
            for p,q in zip(rib,rib[1:]):
                beam(p,q,.028,gold)
        peak = 4.397
    else:
        # Stepped gables and the weighing room's balance over the public counter.
        c.gable_roof(2.65,1.901,.851,(0,.297,1.931),"brick")
        for s in (-1,1):
            box((2.884,1.473,.135),(0,.297+s*.537,2.346),navy,(-s*39,0,0))
            for i in range(4):
                box((2.946,.145,.063),(0,.297+s*(.133+i*.274),2.721-i*.219),blue,(-s*39,0,0))
            x = s*.956
            cone(.675,.061,.684,(x,-.542,2.298),"roof_red_dark",4,(0,0,45))
            for i in range(3):
                box((.823-.248*i,.133,.235),(x,-.947,2.058+i*.212),trim)
            ball(.091,(x,-.947,2.631),gold)
            for dx in (-.322,.322):
                box((.097,.097,1.772),(x+dx,-.911,1.03),pale)
            box((.754,.414,.29),(x,-1.141,.265),stone)
            box((.784,.448,.074),(x,-1.141,.442),light)
        for s in (-1,1):
            beam((1.331,.297,2.789),(1.331,.297+s*.977,1.932),.088,trim)
        cyl(.147,.053,(1.343,.297,2.189),gold,8,(0,90,0))
        box((.201,.176,.412),(.956,-1.182,.681),dark)
        box((.637,.057,.046),(.956,-1.244,.846),gold)
        for x in (.729,1.183):
            beam((x,-1.244,.854),(x,-1.244,.619),.019,gold)
            cone(.046,.131,.082,(x,-1.244,.615),gold,8)
        for x in (-1.115,-.857):
            box((.211,.231,.204),(x,-1.154,.581),wood)
            box((.052,.24,.216),(x,-1.154,.581),gold)
        cone(.941,.449,.451,(0,-.49,3.222),"roof_red",4,(0,0,45))
        box((.7,.7,.089),(0,-.49,3.472),gold)
        cone(.551,.053,.538,(0,-.49,3.777),navy,4,(0,0,45))
        peak = 4.045
    with moving("banner", (0,-1.272,1.69), ACROSS):
        box((.424,.066,.357),(0,-1.272,1.51),cloth)
        box((.169,.037,.169),(0,-1.319,1.516),gold,(0,45,0))
    box((.675,.346,.067),(0,-1.149,1.716),trim)
    cyl(.029,.405,(0,-.49,peak+.18),dark,6)
    with moving("flag", (0,-.49,peak+.26), UP):
        prism([(0,peak+.145),(.637,peak+.16),(.476,peak+.266),(.666,peak+.364),(0,peak+.37)],
              -.49,.028,cloth)
    ball(.058,(0,-.49,peak+.389),gold)


generate("townhall_4",lambda: civic_hall(False),3,2500)
generate("townhall_5",lambda: civic_hall(True),3,2500)


def market_hall(style=None):
    # Open timber hall, with trading counters on the south and east sides.
    box((1.823,1.812,.105),(0,.01,.053),stone)
    for x in (-.773,.773):
        for y in (-.637,.768):
            box((.141 if style else .111,.144 if style else .114,1.101),(x,y,.633),WALLS.get(style,wood))
            box((.167,.169,.246),(x,y,.191),slate)
            box((.146,.155,.086),(x,y,1.097),light)
            beam((x,y,.887),(x*.61,y,1.161),.061,dark)
            beam((x,y,.887),(x,y*.601,1.161),.061,dark)
    if style:
        c.gable_roof(1.655,1.431,.548,(0,.069,1.142),WALLS[style],"y")
        if style != "timber":
            arcade(0,-.78,.801,.773,.199,style)
            start = set(parts())
            arcade(.066,-.878,.801,.704,.182,style)
            turn(set(parts())-start,math.pi/2)
    for s in (-1,1):
        box((.126,1.62,.096),(s*.773,.063,1.151),dark)
        beam((s*.976,-.81,1.148),(0,-.81,1.829),.094,light)
        beam((s*.763,-.671,1.166),(0,-.671,1.676),.078,dark)
        box((1.841,.107,.078),(0,.065+s*.729,1.166),wood)
    box((.101,1.726,.122),(0,.063,1.71),dark)
    tiles(0,.066,1.089,.966,1.672,.624,4,7,ROOFS.get(style,["pine","#3B815E","#499878","#377664"]))
    for y in (-.735,.858):
        ball(.087,(0,y,1.843),gold)
    # A painted apple in the gable.
    for r,y,col in ((.249,-.829,gold),(.209,-.865,deep_teal)):
        cyl(r,.048,(0,y,1.435),col,10,(90,0,0))
    for s in (-1,1):
        ball(.101,(s*.052,-.899,1.414),"cloth_red",scale=(1,.571,1.132))
    ball(.064,(.069,-.902,1.551),"leaf_light",scale=(1.29,.611,.719))
    for side in (False,True):
        start = set(parts())
        tint = "cloth_blue" if side else "cloth_red"
        offset = .165 if side else 0
        for i in range(0 if style in ("stone","brick") else 8 if side else 9):
            x = .194*(i-4)+(.328 if side else 0)
            col = tint if i%2==0 else white
            box((.194,.384,.043),(x,-.786,1.152),col,(22,0,0))
            c.mesh([(-.097,0,.997),(0,0,.938),(.097,0,.997),(.097,0,1.101),(-.097,0,1.101)],
                   [(0,1,2,3,4)],col,(x,-.958,0))
        box((1.497-2*offset,.425,.266),(offset,-.69,.228),wood)
        box((1.544-2*offset,.469,.068),(offset,-.69,.372),light)
        for i in range(3):
            w = .39 if side else .459
            x = (i-1)*w+offset
            box((w-.019,.389,.117),(x,-.735,.449),dark)
            box((w-.006,.054,.121),(x,-.929,.468),light)
            tint = (("leaf_light","pumpkin","flower_red") if side else ("carrot","leaf","corn"))[i]
            for j in (-1,0,1):
                ball(.105,(x+.124*j,-.814,.562+.087*(j==0)),tint)
            box((.126,.032,.101),(x,-.974,.443),"plaster")
        if side:
            turn(set(parts())-start,math.pi/2)
    barrel(.898,-.725,.136,.105)
    barrel(-.586,.252,.166,.104)
    barrel(-.241,.239,.153,.104)
    for x in (-.461,.461):
        cyl(.016,.201,(x,-.652,1.052),dark,5)
        lamp(x,-.652,.835)


era_models("market_2",market_hall)


def inn(style=None):
    # Taller half-timbered lodging over a stone taproom.
    box((1.591,1.245,.134),(0,.249,.067),slate)
    wall(style,(1.532,1.177,.664),(0,.249,.45),stone)
    box((1.752,1.371,.095),(0,.241,.791),dark)
    wall(style,(1.637,1.313,.834),(0,.241,1.233),"plaster_warm")
    c.gable_roof(1.637,1.313,.583,(0,.241,1.65),WALLS.get(style,"plaster"),"y")
    tiles(0,.241,1.532,.978,1.567,.748,5,7,ROOFS.get(style,["roof_orange","#C46A34","#DB8D3F","#DF7F37"]))
    chimney(.554,.512,1.731,2.494)
    for i in range(3):
        box((.071,.091,.057),(.647,.469+i%2*.083,2.098+.089*i),"roof_red_dark")
    for s in (-1,1):
        box((.108,.103,.681),(s*.713,-.325,.426),pale)
        for y in (-.361,.287,.827):
            box((.081,.094,.873),(s*.803,y,1.207),dark)
        for x in (.301,.776):
            box((.087,.083,.892),(s*x,-.406,1.239),dark)
        window(s*.539,-.419,1.247,.333,.397,flowers=True,style=style)
        beam((s*.746,-.426,1.623),(s*.135,-.426,2.118),.066,dark)
        beam((s*.284,-.431,1.632),(s*.556,-.431,1.82),.051,wood)
        window(.822,.231+s*.32,1.242,.369,.444,True,style=style)
        window(.769,.255+s*.293,.482,.348,.32,True,style=style)
    box((1.669,.101,.1),(0,-.421,1.624),dark)
    box((.098,1.387,.099),(.808,.245,1.624),dark)
    window(0,-.421,1.248,.349,.47,shutters="pine",style=style)
    cyl(.166,.063,(0,-.468,1.86),dark,10,(90,0,0))
    cyl(.116,.047,(0,-.508,1.86),gold,10,(90,0,0))
    for a in (0,90):
        box((.245,.026,.032),(0,-.537,1.86),wood,(0,a,0))
    entrance(-.349,-.345,.099,.467,.638,"roof_red_dark")
    box((.612,.346,.102),(-.347,-.509,.051),pale)
    window(.277,-.343,.477,.438,.366,style=style)
    lamp(-.014,-.482,.534)
    box((.521,.059,.069),(.769,-.409,.827),dark)
    with moving("sign", (.893,-.419,.79), ACROSS):
        box((.312,.078,.344),(.893,-.419,.598),dark)
        box((.248,.048,.281),(.893,-.466,.598),"pine")
        box((.112,.04,.154),(.869,-.499,.591),gold)
        box((.141,.049,.052),(.869,-.507,.672),white)
        box((.071,.039,.089),(.95,-.496,.59),gold)
    # A garden table with two stools and foaming mugs.
    cyl(.096,.329,(.256,-.74,.178),dark,7)
    cyl(.271,.073,(.256,-.74,.351),light,10)
    for s in (-1,1):
        x = .256+s*.374
        cyl(.075,.174,(x,-.79,.087),wood,6)
        cyl(.119,.055,(x,-.79,.199),light,8)
        cyl(.049,.101,(.256+s*.114,-.73,.438),"roof_orange",6)
        cyl(.053,.024,(.256+s*.114,-.73,.497),white,6)
    shrub(-.731,-.691,.21)
    shrub(.852,-.84,.163)
    barrel(.929,.468,.136)


era_models("tavern_2",inn,styles=("stone","brick"))


def barrel_stack():
    for x in (-.215,.215):
        barrel(x,0,.214)
    barrel(0,0,.195,.439)
    for x,z in ((-.215,.444),(.215,.444),(0,.843)):
        cyl(.032,.014,(x+.071,-.071,z),dark,4)


def crate_stack():
    for x,y,z,angle in ((-.216,0,0,-5),(.214,.021,0,4),(-.019,.025,.408,-12)):
        start = set(parts())
        box((.39,.415,.364),(0,0,.185),wood)
        for h in (.038,.336):
            box((.422,.449,.071),(0,0,h),light)
        for s in (-1,1):
            box((.063,.436,.304),(s*.163,0,.189),light)
            box((.384,.017,.041),(0,s*.214,.189),dark)
        beam((-.165,-.223,.064),(.165,-.223,.311),.043,light)
        beam((.203,-.184,.064),(.203,.184,.311),.041,light)
        box((.354,.383,.023),(0,0,.373),wood)
        beam((-.151,-.179,.389),(.151,.179,.389),.047,light)
        group = set(parts())-start
        turn(group,math.radians(angle))
        for obj in group:
            obj.location += Vector((x,y,z))


def lantern_post():
    cyl(.204,.073,(0,0,.037),slate,8)
    cone(.171,.114,.108,(0,0,.127),stone,8)
    cone(.077,.055,.256,(0,0,.292),deep_teal,8)
    for r,z in ((.092,.184),(.082,.387),(.169,.456)):
        cyl(r,.036,(0,0,z),gold,8)
    cone(.117,.183,.068,(0,0,.422),deep_teal,8)
    cone(.181,.211,.263,(0,0,.601),"#FFD46B",4,(0,0,45))
    for x in (-1,1):
        for y in (-1,1):
            beam((x*.126,y*.126,.46),(x*.151,y*.151,.741),.027,deep_teal)
    cone(.289,.072,.156,(0,0,.797),deep_teal,4,(0,0,45))
    cone(.258,.238,.032,(0,0,.748),verdigris,4,(0,0,45))
    ball(.063,(0,0,.903),gold)


def flower_arch():
    for s in (-1,1):
        box((.092,.126,.839),(s*.385,0,.421),wood)
        box((.163,.187,.151),(s*.385,0,.076),stone)
        box((.139,.169,.071),(s*.385,0,.754),light)
        beam((s*.385,0,.821),(s*.248,0,1.039),.106,wood)
        beam((s*.248,0,1.039),(0,0,1.114),.106,wood)
    for i in range(-4,5):
        a = i*math.pi/8
        x,z = .391*math.sin(a),.782+.351*math.cos(a)
        ball(.127,(x,-.012,z),"leaf" if i%2 else "hedge",scale=(1,1.125,.878))
        if i%2==0:
            ball(.093,(x,-.112,z+.061),"flower_pink" if i%4 else "flower_white")


generate("barrel_stack",barrel_stack,1,400)
generate("crate_stack",crate_stack,1,400)
generate("lantern_post",lantern_post,1,400)
generate("flower_arch",flower_arch,1,400)


festival_colors = ("#E14651","flower_yellow","#259C9A","#FA8554","#8151A1")


def festival_string(lanterns):
    # Half posts meet exactly at the X tile boundary, including the cap and foot.
    for s in (-1,1):
        for w,z,h,col in ((.038,.568,1.136,wood),(.066,.083,.166,dark),
                          (.054,1.098,.082,"roof_red_dark"),(.061,1.16,.047,gold)):
            box((w,2*w,h),(s*(.5-w/2-(.004 if col==wood else 0)),0,z),col)
    def height(x):
        return .924+.608*x*x

    with moving("lanterns" if lanterns else "bunting", (0,0,1.063), ACROSS):
        for i in range(-3,3):
            a,b = max(-.478,i/6),min(.478,(i+1)/6)
            beam((a,0,height(a)),(b,0,height(b)),.023,dark)
        if lanterns:
            for i,x in enumerate((-.308,0,.308)):
                z = height(x)
                box((.035,.035,.373),(x,0,z-.186),dark)
                # Closed, fluted paper body with contrasting end bands.
                verts = [(x+r*math.cos(j*math.pi/3),r*math.sin(j*math.pi/3),z+dz)
                         for r,dz in ((.068,-.306),(.076,-.271),(.126,-.184),(.076,-.091),(.068,-.059))
                         for j in range(6)]
                faces = [(k+j,k+(j+1)%6,k+6+(j+1)%6,k+6+j) for k in range(0,24,6) for j in range(6)]
                obj = c.mesh(verts,faces+[tuple(range(5,-1,-1)),tuple(range(24,30))],festival_colors[i])
                obj.data.materials.append(c.mat("roof_red_dark"))
                for p in obj.data.polygons:
                    if p.index<6 or p.index>=18:
                        p.material_index = 1
        else:
            for i,col in enumerate(festival_colors):
                x = (i-2)*.18
                prism([(x+.025,height(x)-.246),(x+.083,height(x+.083)),(x-.083,height(x-.083))],0,.018,col)
                box((.061,.016,.061),(x,-.011,height(x)-.067),white,(0,45,0))


def maypole():
    cyl(.197,.089,(0,0,.045),stone,8)
    cone(.122,.075,.147,(0,0,.162),light,7)
    cyl(.047,1.515,(0,0,.803),wood,8)
    cyl(.071,.109,(0,0,.262),"cloth_red",7)
    cyl(.212,.071,(0,0,1.38),"leaf_dark",9)
    ball(.112,(0,0,1.576),gold)
    for i,col in enumerate((*festival_colors,white)):
        a = i*math.pi/3
        ball(.089,(.171*math.cos(a),.171*math.sin(a),1.43),white if i%2 else "flower_pink")
        verts = []
        for k in range(6):
            t = k/5
            r = .182+.334*t
            for side in (-1,1):
                b = a+1.643*t+side*.049/r
                verts.append((r*math.cos(b),r*math.sin(b),1.38-1.35*t-.132*math.sin(math.pi*t)))
        faces = [(j,j+2,j+3,j+1) for j in range(0,10,2)]
        c.mesh(verts,faces,col)
        c.mesh(verts,[f[::-1] for f in faces],col)


def pie_stall():
    box((.886,.544,.399),(0,0,.202),wood)
    box((.957,.696,.069),(0,-.038,.421),light)
    box((.894,.051,.255),(0,-.277,.218),"#328382")
    for s in (-1,1):
        box((.062,.069,1.003),(s*.409,.163,.505),dark)
        box((.061,.047,.329),(s*.391,-.309,.217),light)
        beam((s*.412,.152,.693),(s*.412,-.194,.942),.049,wood)
    # Two berry pies with golden crusts, one lattice and one vented.
    for x in (-.214,.214):
        cone(.143,.198,.092,(x,-.11,.496),"roof_orange",8)
        cyl(.159,.016,(x,-.11,.545),"#A8284A" if x<0 else "plaster_warm",8)
        for i in (-1,0,1):
            h = .132 if x<0 else .047
            strip = [(-.019,-h,0),(.019,-h,0),(.019,h,0),(-.019,h,0)]
            mark = c.mesh(strip,[(0,1,2,3)],"roof_thatch" if x<0 else "brick",(x+.077*i,-.11,.557))
            if x<0:
                c.mesh(strip,[(0,1,2,3)],"plaster_warm",(x,-.11+.077*i,.56)).rotation_euler.z = math.pi/2
            else:
                mark.rotation_euler.z = -.332
    for i in range(5):
        x = .201*(i-2)
        tint = "cloth_red" if i%2==0 else white
        box((.202,.657,.049),(x,.039,1.042),tint,(16,0,0))
        prism([(x-.1,.936),(x,.834),(x+.1,.936),(x+.1,.971),(x-.1,.971)],-.267,.028,tint)
    box((.156,.038,.156),(0,-.322,.215),gold,(0,45,0))
    cone(0,.08,.13,(0,-.16,.75),LAMP_GLASS,4,(0,0,45))


generate("bunting",lambda: festival_string(False),1,400)
generate("lantern_string",lambda: festival_string(True),1,400)
generate("maypole",maypole,1,400)
generate("pie_stall",pie_stall,1,400)


def festival_tent():
    # Alternating curved canvas panels, each with a pendant valance.
    red = "#C9324B"
    def point(a,r,z):
        return (r*math.sin(a),.05-r*math.cos(a),z)
    cyl(.869,.048,(0,.05,.024),dark,16)
    cyl(.816,.023,(0,.05,.054),"#B96944",16)
    for i in range(-8,8):
        a,b = i*math.pi/8,(i+1)*math.pi/8
        tint = red if i%2 else white
        verts = [point(a+(b-a)*j/4,r+.033*math.sin(j*math.pi/4),z)
                 for r,z in ((.099,1.999),(.282,1.654),(.531,1.416),(.796,1.233),(1.011,1.142))
                 for j in range(5)]
        faces = [(k+j,k+j+5,k+j+6,k+j+1) for k in range(0,20,5) for j in range(4)]
        c.mesh(verts,faces,tint)
        edge = [point(a+(b-a)*j/4,1.011+.033*math.sin(j*math.pi/4),1.045-.114*math.sin(j*math.pi/4))
                for j in range(5)]
        c.mesh(verts[-5:]+edge,[(j,j+5,j+6,j+1) for j in range(4)],tint)
        hem = [(x,y,z-.032) for x,y,z in edge]
        c.mesh(edge+hem,[(j,j+5,j+6,j+1) for j in range(4)],gold)
        x,y,z = point((a+b)/2,1.055,1.039)
        if i%2:
            ball(.05,(x*.97,y*.97,z-.02),LAMP_GLASS)
        else:
            box((.084,.023,.084),(x,y,z),red,(0,45,math.degrees((a+b)/2)))
        if i not in (-1,0):
            wall = [point(t,r,z) for r,z in ((.86,.043),(.791,.53),(.852,1.173)) for t in (a,b)]
            c.mesh(wall,[(0,1,3,2),(2,3,5,4)],"#A93243" if i%2 else "plaster")
            lining = [(x*.98,.05+(y-.05)*.98,z) for x,y,z in wall]
            c.mesh(lining,[(2,3,1,0),(4,5,3,2)],"plaster_warm")
            beam(wall[0],wall[1],.088,deep_teal)
        if i%2==0 and i!=0:
            x,y,_ = point(a,.909,0)
            cyl(.042,1.159,(x,y,.58),wood,6)
            cyl(.062,.127,(x,y,.064),gold,6)
    # Tied back curtains framing a runner and the shaded front opening.
    for s in (-1,1):
        for j,col in enumerate(("#AB253D",red,"cloth_red")):
            x = s*(.338+j*.067)
            cone(.123,.047,.476,(x,-.733,.292),col,6,(0,s*6,0))
            cone(.046,.121,.607,(x-s*.061,-.73,.802),col,6,(0,-s*19,0))
        box((.279,.168,.077),(s*.42,-.749,.514),gold)
        ball(.059,(s*.409,-.855,.456),"flower_yellow")
        box((.041,.801,.012),(s*.226,-.644,.085),gold)
    for s in (-1,1):
        lamp(s*.47,-.86,.9)
        beam((s*.47,-.75,1.05),(s*.47,-.87,1.05),.03,gold)
    box((.55,.843,.025),(0,-.644,.067),deep_teal)
    for y in (-.972,-.801,-.63):
        box((.093,.093,.015),(0,y,.087),gold,(0,0,45))
    cone(.157,.062,.152,(0,.05,1.995),gold,10)
    cyl(.026,.422,(0,.05,2.229),dark,7)
    ball(.067,(0,.05,2.452),gold)
    with moving("flag", (0,.05,2.294), UP):
        prism([(0,2.171),(.22,2.202),(.589,2.172),(.465,2.296),(.589,2.383),
               (.237,2.418),(0,2.384)],.05,.033,deep_teal)
        box((.12,.023,.12),(.162,.028,2.299),gold,(0,45,0))


generate("festival_tent",festival_tent,2,2500)


def rose_bush():
    for i in range(6):
        a = math.tau*i/6
        ball(.253,(.239*math.cos(a),.216*math.sin(a),.253+.013*math.sin(2*a)),
             ("leaf_dark","hedge","leaf")[i%3],scale=(1,1,.939))
    ball(.319,(0,0,.376),"leaf")
    # Two staggered curls of petals around a dark heart.
    for i in range(7):
        a = i*math.tau/6+.183
        centre = (0,0,.684) if i==6 else (.359*math.cos(a),.347*math.sin(a),.467+.058*math.sin(2*a))
        verts = [(r*math.cos(j*math.pi/3+offset),r*math.sin(j*math.pi/3+offset),z+.028*(j%2))
                 for r,z,offset in ((.068,-.078,0),(.137,.024,.46),(.068,.052,.88)) for j in range(6)]
        faces = [(j,(j+1)%6,(j+1)%6+6,j+6) for j in range(6)]
        faces += [(6+j,6+(j+1)%6,12+(j+1)%6,12+j) for j in range(6)]
        obj = c.mesh(verts,faces+[tuple(range(12,18))],"#C42349",centre)
        obj.data.materials.append(c.mat("#FF6C89" if i%3 else "#FF4659"))
        for p in obj.data.polygons[6:12]:
            p.material_index = 1
        if i!=6:
            obj.rotation_euler = (0,.696,a)
            for v in (-1,1):
                leaf = c.mesh([(0,0,0),(.083,-.067,.045),(.176,0,.081),(.083,.067,.045),(.079,0,.092)],
                              [(j,(j+1)%4,4) for j in range(4)],"leaf_light" if v==1 else "leaf",
                              (.318*math.cos(a),.318*math.sin(a),centre[2]-.054))
                leaf.rotation_euler.z = a+v*1.36


def topiary():
    cone(.192,.281,.346,(0,0,.173),"brick",10)
    cyl(.297,.085,(0,0,.334),"roof_orange",10)
    cyl(.248,.024,(0,0,.376),"soil_dark",10)
    cyl(.222,.048,(0,0,.104),"plaster_warm",10)
    cone(.066,.044,.539,(0,0,.628),"trunk",7)
    crown = ball(.414,(0,0,1.064),"hedge",2)
    for tint in ("leaf_dark","#9DC257","leaf"):
        crown.data.materials.append(c.mat(tint))
    for p in crown.data.polygons:
        if p.normal.z<-.36:
            p.material_index = 1
        elif p.normal.z>.486:
            p.material_index = 2 if p.index%5 else 3
    for i in range(6):
        a = i*math.pi/3
        ball(.076,(.166*math.cos(a),.166*math.sin(a),.412),"leaf" if i%2 else "leaf_light")


def bird_bath():
    cone(.264,.197,.109,(0,0,.055),stone,9)
    cone(.151,.081,.392,(0,0,.286),pale,9)
    cyl(.145,.075,(0,0,.457),slate,9)
    cone(.133,.422,.184,(0,0,.578),stone,12)
    cyl(.442,.082,(0,0,.691),pale,12)
    cyl(.369,.024,(0,0,.732),"water",12)
    lip = [(r*math.cos(i*math.pi/6),r*math.sin(i*math.pi/6),z)
           for r,z in ((.442,.731),(.368,.773),(.368,.742)) for i in range(12)]
    c.mesh(lip,[(j+i,j+(i+1)%12,j+(i+1)%12+12,j+i+12) for j in (0,12) for i in range(12)],pale)
    for x,y in ((-.076,-.149),(.088,-.084)):
        box((.129,.023,.008),(x,y,.746),"water_light")
    # A bluebird on the rim.
    ball(.117,(-.134,.321,.826),"cloth_blue",1,(1,1.363,.931))
    ball(.09,(-.132,.234,.931),navy)
    ball(.072,(-.055,.329,.85),blue,1,(.763,1.591,.908))
    ball(.016,(-.064,.191,.958),"black")
    cone(.043,0,.118,(-.132,.121,.927),"roof_orange",5,(90,0,0))
    box((.093,.176,.041),(-.137,.478,.883),navy,(23,0,0))


def sundial():
    cyl(.327,.103,(0,0,.052),slate,8)
    cone(.27,.173,.149,(0,0,.176),stone,8)
    cone(.172,.117,.329,(0,0,.407),pale,8)
    cone(.159,.387,.119,(0,0,.591),stone,10)
    cyl(.432,.073,(0,0,.668),gold,12)
    cyl(.389,.022,(0,0,.707),deep_teal,12)
    for i in range(12):
        a = math.pi*i/6
        r = .279 if i%3==0 else .309
        box((.047 if i%3==0 else .029,.154 if i%3==0 else .097,.014),
            (r*math.sin(a),r*math.cos(a),.723),gold if i%3==0 else white,(0,0,-30*i))
    cyl(.099,.029,(0,0,.733),gold,8)
    prism([(-.124,.747),(.142,.747),(-.124,1.038)],0,.047,"roof_orange")
    beam((-.126,-.004,1.039),(.147,-.004,.747),.035,gold)


def picnic_blanket():
    box((.968,.918,.032),(0,0,.017),"roof_red_dark")
    for i in range(7):
        for j in range(7):
            x,y = (i-3)*.136,(j-3)*.129
            tint = ("#D53742","#F58A7A","cloth_white")[i%2+j%2]
            c.mesh([(-.068,-.0645,.034),(.068,-.0645,.034),(.068,.0645,.034),(-.068,.0645,.034)],
                   [(0,1,2,3)],tint,(x,y,0))
    for s in (-1,1):
        for i in range(12):
            x = (i-5.5)*.078
            c.mesh([(x-.025,s*.449,.034),(x+.025,s*.449,.034),(x+.019,s*.506,.005),
                    (x-.019,s*.506,.005)],[(0,1,2,3) if s>0 else (3,2,1,0)],white)
    # Honey-coloured wicker hamper, apples and a loaf.
    cone(.139,.196,.202,(-.213,.174,.136),wood,8).scale.x = 1.287
    cyl(.207,.041,(-.213,.174,.227),light,8).scale.x = 1.287
    cyl(.168,.014,(-.213,.174,.246),"soil_dark",8).scale.x = 1.287
    for i in range(5):
        a,b = i*math.pi/5,(i+1)*math.pi/5
        beam((-.213+.235*math.cos(a),.174,.23+.244*math.sin(a)),
             (-.213+.235*math.cos(b),.174,.23+.244*math.sin(b)),.037,dark)
    for x,y,col in ((-.341,.126,"flower_red"),(-.153,.118,"leaf_light"),(.319,.126,"flower_red")):
        ball(.088,(x,y,.284 if x<0 else .122),col)
    ball(.126,(.079,-.197,.136),"roof_orange",1,(1.768,1,.774))
    for i in (-1,0,1):
        c.mesh([(-.017,-.066,0),(.017,-.066,0),(.017,.066,0),(-.017,.066,0)],[(0,1,2,3)],
               "plaster_warm",(.077+.092*i,-.197,.238-.018*abs(i))).rotation_euler.z = .471


generate("rose_bush",rose_bush,1,400)
generate("topiary",topiary,1,400)
generate("bird_bath",bird_bath,1,400)
generate("sundial",sundial,1,400)
generate("picnic_blanket",picnic_blanket,1,400)


def jetty():
    # The +Y end meets the shore. Timber piles stop at the waterline.
    for s in (-1,1):
        box((.093,2.981,.111),(s*.279,0,.093),dark)
        for y in (-1.327,-.117,1.212):
            cyl(.079,.396,(s*.411,y,.198),wood,6)
            c.mesh([(.062*math.cos(i*math.pi/3),.062*math.sin(i*math.pi/3),0) for i in range(6)],
                   [tuple(range(6))],light,(s*.411,y,.397))
            if y<0:
                cyl(.084,.057,(s*.411,y,.308),"roof_thatch",5)
    for i in range(12):
        box((.762+.038*math.sin(i*5),.237,.073),(0,-1.375+i*.25,.176),
            (light,"#B9844F","#C18D52",wood)[(i*7+i//3)%4],(0,0,.639*math.sin(i)))
        if i%2:
            for s in (-1,1):
                c.mesh([(-.019,0,0),(0,-.019,0),(.019,0,0),(0,.019,0)],[(0,1,2,3)],
                       "metal_dark",(s*.28,-1.375+i*.25,.214))


if c.requested(["jetty"]):
    c.reset_scene()
    jetty()
    c.finish_model("jetty",parts(),(1,3),400)


def produce_crate(goods):
    box((.362,.317,.149),(0,0,.075),wood)
    for z in (.029,.142):
        box((.385,.339,.042),(0,0,z),light)
    for s in (-1,1):
        box((.035,.354,.176),(s*.167,0,.088),dark)
    box((.314,.284,.02),(0,0,.157),"soil_dark")
    if goods=="wheat":
        for s in (-1,1):
            x = s*.083
            cone(.089,.071,.145,(x,0,.227),"roof_thatch",5)
            cyl(.088,.038,(x,0,.238),dark,5)
            for j in range(4):
                dx,dy = .052*(-1)**j,.062*(-1)**(j//2)
                h = .37+.039*((j+s)%3==0)
                verts = [(dx*.59,dy*.59,.237),(dx*1.357,dy*1.357,h+.059)]
                faces = []
                for i in range(4):
                    a = i*math.pi/2
                    verts.append((dx+.063*math.cos(a),dy+.066*math.sin(a),h-.043))
                    u,v = 2+i,2+(i+1)%4
                    faces.extend([(0,v,u),(1,u,v)])
                c.mesh(verts,faces,"wheat" if j%3 else "#FFDB69",(x,0,0))
    elif goods=="eggs":
        for x in (-.084,.084):
            for y in (-.076,.076):
                verts,faces = [],[]
                for k,(r,z) in enumerate(((.046,.166),(.078,.226),(.061,.291))):
                    for i in range(6):
                        a = i*math.tau/6
                        verts.append((x+r*math.cos(a),y+r*math.sin(a),z))
                        j,m = k*6+i,k*6+(i+1)%6
                        if k:
                            faces.append((j-6,m-6,m,j))
                        if k==2:
                            faces.append((j,m,18))
                verts.append((x,y,.324))
                c.mesh(verts,faces,"flower_white" if x*y<0 else "#F0CA9E")
    else:
        for s in (-1,1):
            for t in (-1,1):
                ball(.103,(s*.072,t*.065,.218),"cloth_white" if s*t<0 else "plaster")
        ball(.11,(.017,-.01,.302),"flower_white",scale=(1.19,1,.895))
        cyl(.143,.042,(0,0,.26),"cloth_red",8,(0,90,0))


for goods in ("wheat","eggs","wool"):
    generate("produce_crate_"+goods,lambda: produce_crate(goods),.4,200)


def merchant_wagon():
    # The pony faces +X. Cream socks, a dark mane and a red leather bridle.
    bay = "#AD5834"
    mane = "#492E2A"
    leather = "#A4332C"
    ball(.246,(.475,0,.392),bay,1,(1.36,.784,.916))
    ball(.199,(.679,0,.545),bay,1,(.71,.699,1.261)).rotation_euler.y = .404
    with moving("head", (.716,0,.64), FRONT):
        ball(.159,(.819,0,.719),bay,1,(1.102,.909,1.037))
        ball(.122,(.941,0,.635),"plaster_warm",1,(1.038,1,.821))
        ball(.133,(.609,0,.636),mane,1,(.652,.729,1.666)).rotation_euler.y = .498
        ball(.096,(.822,0,.828),mane,1,(1,.994,.703))
    ball(.103,(.181,0,.349),mane,1,(.881,.94,1.882)).rotation_euler.y = .388
    for s in (-1,1):
        for x in (.297,.637):
            box((.097,.091,.304),(x,s*.095,.251),bay)
            box((.091,.084,.093),(x,s*.095,.105),"plaster")
            box((.121,.101,.071),(x+.011,s*.095,.036),mane)
        with moving("head", (.716,0,.64), FRONT):
            cone(.053,.012,.164,(.748,s*.078,.874),bay,5,(s*-17,-12,0))
            ball(.027,(.878,s*.121,.736),"black")
            ball(.017,(1.028,s*.068,.652),dark)
            beam((.767,s*.102,.806),(.826,s*.148,.638),.037,leather)
            beam((.822,s*.137,.649),(.946,s*.11,.608),.028,leather)
            ball(.034,(.825,s*.151,.648),gold)
        beam((.561,s*.184,.548),(.638,s*.176,.307),.066,dark)
        beam((-.15,s*.261,.281),(.631,s*.196,.377),.049,wood)
        ball(.039,(.61,s*.204,.382),gold)
    box((.083,.364,.055),(.561,0,.574),dark,(0,18,0))
    # Painted running gear and iron-bound wheels.
    box((1.048,.739,.084),(-.459,0,.316),dark)
    box((1.002,.691,.227),(-.459,0,.462),deep_teal)
    for s in (-1,1):
        box((1.064,.061,.052),(-.459,s*.338,.585),light)
        for x in (-.794,-.131):
            with moving("wheels_back" if x<-.5 else "wheels_front", (x,0,.227), FRONT):
                cyl(.227,.077,(x,s*.401,.227),mane,10,(90,0,0))
                cyl(.191,.082,(x,s*.401,.227),wood,10,(90,0,0))
                for a in ((0,60,120) if s<0 else ()):
                    box((.357,.025,.036),(x,s*.452,.227),light,(0,a,0))
                cyl(.068,.061,(x,s*.468,.227),gold,6,(90,0,0))
    # Striped canvas hood with an open end over the produce.
    outline = [(-.349,.547),(-.349,.843),(-.278,1.019),(-.145,1.109),
               (0,1.136),(.145,1.109),(.278,1.019),(.349,.843),(.349,.547)]
    for i,col in enumerate((deep_teal,"cloth_white","roof_orange","cloth_white","roof_orange","cloth_white",deep_teal)):
        verts = [(x,y,z) for x in (-.983+.104*i,-.879+.104*i) for y,z in outline]
        c.mesh(verts,[(j,9+j,10+j,j+1) for j in range(8)],col)
    c.mesh([(-.981,y,z) for y,z in outline],[tuple(range(9))],"plaster")
    c.mesh([(-.384,y,z) for y,z in outline],[tuple(reversed(range(9)))],dark)
    lining = [(x,y*.99,z*.99) for x in (-.384,-.256) for y,z in outline]
    c.mesh(lining,[(j,j+1,j+10,j+9) for j in range(8)],"plaster_warm")
    for a,b in zip(outline,outline[1:]):
        beam((-.256,*a),(-.256,*b),.043,deep_teal)
    box((.277,.719,.079),(-.097,0,.562),light)
    for i,col in enumerate(("flower_red","leaf_light","pumpkin")):
        for j in range(2):
            ball(.102,(-.206+j*.161,(i-1)*.218,.657+j*.024),col)
    for x in (-.781,-.516):
        box((.231,.273,.211),(x,-.345,.598),"plaster_warm")
        box((.059,.284,.224),(x,-.345,.598),leather)


if c.requested(["merchant_wagon"]):
    c.reset_scene()
    merchant_wagon()
    c.finish_model("merchant_wagon",parts(),(2,1),1500)


def bridge():
    # Plank ends follow the same shallow arch as the stringers and handrails.
    def arch_z(y):
        return .138+.317*(1-(y/1.5)**2)

    for i in range(12):
        y = (i-5.5)*.25
        box((.897,.249,.076),(0,y,arch_z(y)),(light,"#B47F47","#D7A565")[i%3],
            (math.degrees(math.atan(-.282*y)),0,0))
    for s in (-1,1):
        x = s*.439
        for y in (-1.32,0,1.32):
            z = arch_z(y)
            box((.112,.112,z+.396),(x,y,(z+.396)/2),dark)
            box((.136,.136,.066),(x,y,z+.396),gold)
        for offset,h,col in ((-.071,.129,dark),(.339,.076,"roof_red_dark")):
            verts = [(x+dx,y,arch_z(y)+offset+dz)
                     for y in (-1.494,-.747,0,.747,1.494)
                     for dx,dz in ((-.044,-h/2),(-.044,h/2),(.044,h/2),(.044,-h/2))]
            faces = [(0,3,2,1),(16,17,18,19)]
            for i in range(0,16,4):
                for j in (0,1,2):
                    faces.append((i+j,i+j+1,i+j+5,i+j+4))
            c.mesh(verts,faces,col)


if c.requested(["bridge"]):
    c.reset_scene()
    bridge()
    c.finish_model("bridge",parts(),(1,3),400)


# Compose the app artwork in camera-relative ground coordinates.
def ground(across, near, z=0):
    return Vector(((across+near)/math.sqrt(2),(across-near)/math.sqrt(2),z))


def place(build, across, near, scale=1, angle=0, z=0):
    before = set(parts())
    build()
    added = [o for o in parts() if o not in before]
    turn(added,math.radians(angle))
    offset = ground(across,near,z)
    for obj in added:
        obj.location = offset + obj.location*scale
        obj.scale *= scale


def artwork_scene(name):
    obj = c._join(parts(),name)
    c._bake_ao(obj.data,False)
    c._preview_ao(obj.data)
    c._setup_render(obj)
    scene = bpy.context.scene
    scene.render.image_settings.compression = 95
    scene.render.dither_intensity = 0
    return scene


def render_icon(folder):
    import build_nature as n
    c.reset_scene()
    place(cottage,.065,0,.988,18)
    place(n.tree_apple,-1.184,-.469,1.323)
    place(n.tree_oak,1.452,-.968,.91)
    place(lambda: n.sunflower(True),1.81,2.199,.973)
    place(lambda: n.sunflower(True),-1.758,2.28,.841)
    for x,y in ((-.659,1.127),(-.583,1.393),(-.477,1.681),(-.427,2.014),(-.416,2.39)):
        cyl(.211,.034,ground(x,y,.012),"plaster_warm",8).scale.x = 1.196
    for x,d,r in ((.426,1.533,.22),(-1.091,1.345,.272),(.078,2.131,.286)):
        place(lambda: shrub(0,0,r),x,d)
    for x,y,z,r in ((.566,-.148,1.775,.088),(.51,-.185,1.907,.117),(.387,-.209,2.056,.141),(.255,-.21,2.151,.153)):
        ball(r,ground(x,y,z),"flower_white",2)
    for x,d in ((.267,1.739),(.238,2.371),(-.079,1.47),(-.891,.985),(-.957,1.664),(.688,1.797)):
        for i in range(5):
            n.leaf(ground(x,d),i*2.4,.123,.104+.069*(i%2),.097,"leaf_light" if i%2 else "leaf",.025)
        ball(.053,ground(x,d,.173),"flower_white",2)
    cyl(3.82,.18,(0,0,-.092),"#82B845",48)
    for x,d,r in ((-1.43,-2.361,1.47),(.122,-2.415,1.196),(1.699,-2.636,1.667)):
        ball(r,ground(x,d,-.526),"#63AD4B",2,(1,1,.749))
    for x,z,r in ((-1.558,1.013,.268),(-1.302,.934,.199),(.955,.858,.199),
                  (1.217,.974,.301),(1.477,.845,.186)):
        ball(r,ground(x,-3,z),"cloth_white",2)
    scene = artwork_scene("icon")
    cam = scene.camera
    cam.data.ortho_scale = 3.54
    cam.rotation_euler.x = math.radians(65)
    cam.location = Vector((0,0,.799)) + cam.rotation_euler.to_matrix() @ Vector((0,0,40))
    scene.render.film_transparent = False
    scene.render.image_settings.color_mode = "RGB"
    # Keep the sky blue in camera without washing the cottage in blue light.
    world = scene.world.node_tree
    sky = world.nodes.new("ShaderNodeMixRGB")
    sky.inputs[1].default_value = (.752,.742,.723,1)
    sky.inputs[2].default_value = (*c.hex_rgb("#66CBFA"),1)
    world.links.new(world.nodes.new("ShaderNodeLightPath").outputs["Is Camera Ray"],sky.inputs[0])
    bg = world.nodes.get("Background")
    world.links.new(sky.outputs[0],bg.inputs[0])
    bg.inputs[1].default_value = 1
    bpy.data.objects["sun"].data.energy = 2.38
    bpy.data.objects["sun"].rotation_euler = Vector((-.064,.828,-1)).to_track_quat("-Z","Y").to_euler()
    for size in (180,192,512,1024):
        name = "apple-touch-icon.png" if size==180 else f"icon-{size}.png"
        c._render(os.path.join(folder,name),size)


def render_splash(folder):
    import build_nature as n
    c.reset_scene()
    # A cutaway of meadow with the hall on the far side of the village green.
    for r1,r2,z,h,tint in ((4.312,4.709,-.367,.337,"soil"),(4.647,4.795,-.192,.162,"soil_light"),
                            (4.793,4.748,-.067,.134,"#95C854")):
        base = cone(r1,r2,h,(0,0,z),tint,48,(0,0,45))
        base.scale.y = .764
    place(townhall,0,-1.288,.948)
    place(cottage,-2.494,.377,.899)
    place(lambda: upgraded_home(False),2.477,.293,.853)
    for x,d,s,tree in ((-3.99,-.181,1.04,n.tree_apple),(-3.338,-1.047,1.29,n.tree_pine),
                       (-2.741,-1.994,1.253,n.tree_pine_2),(-1.881,-2.159,1.262,n.tree_oak),
                       (-1.47,-2.897,1.198,n.tree_pine),(1.398,-2.786,1.09,n.tree_pine_2),
                       (2.186,-2.273,1.365,n.tree_birch),(2.919,-1.686,1.146,n.tree_oak),
                       (3.597,-.918,1.264,n.tree_pine),(4.058,.057,.937,n.tree_apple)):
        place(tree,x,d,s)
    for x,d,crop in ((-1.938,2.012,n.wheat_ripe),(1.982,1.987,lambda: n.sunflower(True))):
        place(n.field,x,d,.777)
        place(crop,x,d,.777)
    path = [(-1.26,-.652),(-.565,-.043),(-.747,.478),(-.335,.766),(.243,.811),
            (.818,.766),(1.398,.748),(1.644,1.138),(.926,1.413),(.445,1.615),
            (-.212,1.607),(-.858,1.315),(-1.486,1.184),(-2.021,1.319),
            (-2.062,.992),(-1.481,.677),(-1.285,.305)]
    c.mesh([ground(x,d,.016) for x,d in path],[tuple(reversed(range(len(path))))],"#D8B274")
    for x,d,r in ((-1.623,.938,.14),(-1.3,.853,.122),(-.965,.973,.151),
                  (.843,1.113,.116),(1.114,.992,.132)):
        cyl(r,.018,ground(x,d,.018),"plaster_warm",7)

    def farmer():
        for obj in n.citizen_body():
            if obj.active_material == c.mat("white"):
                obj.active_material = c.mat("#348C94")
        n.citizen_head(4)

    place(farmer,-.487,1.085,1.324,102,.016)
    place(n.dog,.211,1.309,1.034,-22,.016)
    for s in (-1,1):
        for i in (-1,1):
            place(fence_tile,s*(2.537+i*.244),2.579-i*.244,.689,90 if s>0 else 0)
    # A reed-fringed duck pond between the two fields.
    for r,h,col in ((1.089,.039,"#EAC783"),(1.017,.047,"#91D9DB"),(.949,.053,"#59B5CE")):
        cyl(r,h,ground(-.094,2.456,h/2),col,24,(0,0,45)).scale.y = .773
    place(n.duck,-.201,2.337,1.2,-13,.053)
    place(n.duck,.214,2.689,.806,113,.053)
    place(n.lily_pads,-.559,2.689,.633,0,.053)
    place(n.reeds,.753,2.187,.619)
    place(n.reeds,-.866,2.124,.551)
    for x,d,r in ((-4.252,.664,.298),(-3.708,1.269,.275),(-3.209,1.746,.213),
                  (3.921,1.022,.346),(3.354,1.442,.32),(2.966,1.947,.193),
                  (-1.112,2.996,.143),(.79,3.058,.213),(.213,.267,.239)):
        place(lambda: shrub(0,0,r),x,d)
        for i in range(3):
            ball(r*.239,ground(x+.52*r*(i-1),d+r*.191,r*(1.37+.248*(i%2))),
                 "flower_yellow" if i==1 else "flower_white")
    scene = artwork_scene("splash")
    scene.camera.data.ortho_scale = 10.24
    scene.camera.location = Vector((0,0,.821)) - c._camera_axes()[0]*40
    c._render(os.path.join(folder,"splash.png"),900,600)


icons = os.path.join(c.ROOT,"public","icons")
if c.requested(["icon"]):
    render_icon(icons)
if c.requested(["splash"]):
    render_splash(icons)


# Outer regions
def forager_hut():
    from build_nature import clump, leaf

    x = -.18
    moss = ("#32633B", "#B2C843")
    # Log ends and a deep barrel vault of overlapping strips of bark.
    for i in range(6):
        z = .096+.139*i
        for s in (-1,1):
            cyl(.095,1.24,(x+.516*s,.21,z),wood if i%2 else light,6,(90,0,0))
            cyl(.071,.019,(x+.516*s,-.413,z),"#E3B273",5,(90,0,0))
    arch(x,.21,0,1.034,1.322,"#98572F",1.08)
    for i in range(9):
        a = math.pi*i/9
        b = a+math.pi/9
        def point(t,r):
            return x+r*math.cos(t), .777+r*math.sin(t)
        prism([point(a,.548),point(a,.71),point(b,.71),point(b,.548)],.21,1.43,"#5F3929")
        for j in range(3):
            r = .754+.024*math.sin(i*5+j)
            prism([point(a,.69),point(a,r),point(b,r),point(b,.69)],
                  -.278+j*.491,.487,("#AA5130","#BB6536","#91482C","#C77539")[(i*7+j*j+i*j)%4])
        ax,az = point(a,.64)
        bx,bz = point(b,.64)
        beam((ax,-.523,az),(bx,-.523,bz),.081,light)
    for j in range(6):
        clump(x+.155*math.sin(2*j),-.35+j*.212,1.48,.193,.091,moss,.47,5,True)
    for i in range(3):
        clump(.504,.61-.184*i,.835+.114*i,.165,.13,moss,.48,5,True)
    arch(x-.125,-.375,.036,.491,.801,dark,.104)
    arch(x-.125,-.437,.042,.387,.732,"#257267")
    for z in (.18,.505):
        box((.158,.038,.043),(x-.237,-.461,z),"#233B3A")
    ball(.041,(x-.02,-.483,.354),gold)
    window(x+.292,-.345,.513,.245,.284)
    cyl(.152,.066,(x,-.376,1.031),dark,10,(90,0,0))
    cyl(.112,.052,(x,-.419,1.031),"#FFCF55",10,(90,0,0))
    box((.035,.025,.232),(x,-.46,1.031),dark)
    box((.235,.025,.035),(x,-.46,1.031),dark)
    c.bevel(box((.556,.29,.086),(x-.123,-.559,.043),stone),.028)
    # Wicker baskets of ceps and chanterelles.
    for bx,by,r in ((.264,-.691,.187),(-.759,-.621,.151)):
        cone(r*.76,r,.2,(bx,by,.1),"#BE742E",9)
        for z in (.061,.177):
            cyl(r*(.89 if z<.1 else 1.05),.036,(bx,by,z),"#F3BF64",9)
        for i in range(3):
            a = i*math.tau/3
            u,v = bx+.56*r*math.cos(a),by+.56*r*math.sin(a)
            z = .27+.052*i
            cone(.053,.035,z-.19,(u,v,(z+.19)/2),"plaster",6)
            ball(.082,(u,v,z),"#E85325" if i!=1 else "#FFAC33",scale=(1.16,1.16,.81))
    for y in (-.326,.667):
        cyl(.043,.764,(.756,y,.382),dark,6)
    cyl(.046,1.14,(.756,.17,.723),light,7,(90,0,0))
    with moving("rack",(.756,.17,.723),FRONT):
        for i in range(4):
            y = -.213+i*.253
            box((.032,.039,.228),(.756,y,.627),"roof_thatch")
            for j in range(3):
                leaf((.756,y,.548),j*2.09,.134,-.243,.116,"leaf_light" if j%2 else "pine_light")
            ball(.092,(.768,y,.314),"flower_purple" if i%2 else "wheat_green",scale=(1,1,1.5))
    cone(.188,.138,.322,(.725,-.659,.161),"trunk",8)
    cyl(.118,.026,(.725,-.659,.322),light,8)
    for i in range(3):
        clump(.607+i*.107,-.574,.289,.092,.072,moss,.54,5,True)
    for u,v in ((-.803,.523),(.637,.801),(.885,-.52)):
        clump(u,v,.134,.196,.134,moss,.38,6)


def beehive():
    from build_nature import leaf
    for s in (-1,1):
        for y in (-.133,.257):
            box((.078,.078,.25),(.351*s,y,.125),dark)
        box((.957,.278,.064),(0,.065+s*.145,.25),light if s<0 else wood)
    for x,k in ((-.225,1.13),(.222,.89)):
        for i,r in enumerate((.207,.211,.207,.195,.172,.135,.079)):
            z = .28+.062*i*k
            cone(r,r*.912,.072*k,(x,.066,z+.036*k),"#F8BF42" if i%2 else "#E59A24",10)
        cyl(.049,.046,(x,-.129,.28+.118*k),"#412A23",8,(90,0,0))
        box((.159,.093,.026),(x,-.163,.28+.065*k),dark)
    for i,(x,y) in enumerate(((-.341,-.309),(.136,-.322),(.391,-.313),(.32,.343))):
        for j in range(4):
            leaf((x,y,0),j*1.57,.136,.17+.048*math.cos(j),.092,"leaf")
        ball(.059,(x,y,.209),"flower_white" if i%2 else "flower_pink",scale=(1,1,.6))
        ball(.035,(x,y,.235),gold)
    with moving("bees",(0,0,.713),UP):
        for x,y,z in ((.282,-.304,.789),(-.396,-.164,.88),(.017,.382,.729)):
            ball(.037,(x,y,z),"black",scale=(1.44,.89,.86))
            cyl(.034,.027,(x,y,z),"gold",6,(0,90,0))
            ball(.03,(x,y,z+.031),"flower_white",scale=(.64,1.69,.4))


generate("forager_hut",forager_hut,2,2500)
generate("beehive",beehive,1,1200)


def fishing_dock():
    # The skiff lies in a slip on the -Y edge, turned to the river in waterTurns.
    for x in (-.823,.823):
        box((.21,1.977,.102),(x,.023,.117),dark)
        for y in (-.896,-.278,.813):
            cyl(.081,.421,(x,y,.211),wood,8)
            cyl(.066,.024,(x,y,.42),light,8)
            cyl(.091,.069,(x,y,.32),"roof_thatch",8)
    for i in range(10):
        box((.172,1.202+.052*math.sin(i*4),.089),(-.799+i*.178,.314,.179),
            (light,"#BB7B48","#D6A262",wood)[i%4])
    for s in (-1,1):
        for j in range(4):
            box((.324,.18,.079),(s*.863,-.384-.19*j,.19),light if j%2 else wood)
        cyl(.042,1.076,(-.315+s*.49,.497,.754),dark,7)
        cyl(.053,.085,(-.315+s*.49,.497,1.21),"roof_thatch",7)
    # Slung diamond mesh, finished with cork floats.
    def knot(i,j):
        return -.805+.1225*i,.497-.042*math.sin(i*.3927),1.155-.118*j-.133*math.sin(i*.3927)
    for i in range(8):
        beam(knot(i,0),knot(i+1,0),.026,light)
        if not i%2:
            ball(.054,knot(i,0),"roof_orange" if i%4 else "cloth_white")
        for j in range(5):
            k = (i+j)%2
            beam(knot(i,j+k),knot(i+1,j+1-k),.015,"#E0D3A8")
    barrel(.572,.321,.205,.222)
    for i in range(3):
        x,y = .49+i*.077,.343-.048*(i%2)
        ball(.078,(x,y,.657),"#669DAC",scale=(.72,.93,1.62))
        cone(.022,.074,.112,(x,y,.813-.031*(i%2)),"#345879",4,(0,13*i-12,0))
    beam((.86,-.294,.326),(.61,-.593,.269),.024,"roof_thatch")
    with moving("boat",(0,-.644,.146),ACROSS):
        # Flared clinker hull, painted strake, gunwale, floor and two thwarts.
        outline = [(-.677,0),(-.426,-.222),(.15,-.268),(.526,-.212),(.645,-.134),
                   (.645,.134),(.526,.212),(.15,.268),(-.426,.222)]
        def rim(scale,z):
            return [(x*scale,-.644+y*scale,z+.083*(abs(x)/.68)**4) for x,y in outline]
        rings = [rim(.73,.034),rim(.98,.191),rim(1,.254),rim(.909,.265),rim(.714,.092)]
        for a,b,color in zip(rings,rings[1:],("#883E28","#287F87","plaster",wood)):
            c.mesh(a+b,[(i,(i+1)%9,(i+1)%9+9,i+9) for i in range(9)],color)
        c.mesh(rings[-1],[tuple(range(9))],dark)
        for x in (-.251,.289):
            box((.114,.432,.034),(x,-.644,.216),light)
        beam((-.485,-.818,.333),(.369,-.438,.337),.03,"roof_thatch")
        box((.211,.077,.032),(-.463,-.807,.337),"roof_orange",(0,0,24))


generate("fishing_dock",fishing_dock,2,2200)


def quarry():
    # Sunken working floor between staggered benches of freshly split stone.
    c.bevel(box((1.925,1.89,.086),(0,0,.043),"#8A8080"),.036)
    for i in range(3):
        z = .202+i*.225
        for j in range(3):
            x = -.62+j*.613
            c.bevel(box((.601,.923-.263*i,.261),(x,.468+.129*i,z),
                        ("#A9AAB2","#BBBAC0","#9395A0")[(i+j)%3]),.024)
        for j in range(2):
            c.bevel(box((.681-.183*i,.458,.241),(-.604-.091*i,-.235-j*.464,z),
                        "#A2A2AD" if (i+j)%2 else "#C1BEB9"),.023)
    # Derrick on a capped mast. The whole jib slews with the suspended load.
    x,y = -.575,.535
    cyl(.176,.863,(x,y,.985),dark,8)
    cyl(.13,.843,(x,y,1.417),wood,8)
    for z in (1.07,1.417,1.81):
        cyl(.148,.075,(x,y,z),"metal_dark",8)
    with moving("crane",(x,y,1.62),UP):
        tip = (.688,y,1.687)
        box((1.598,.152,.144),(-.021,y,1.687),light)
        beam((x,y,1.072),(.241,y,1.606),.105,wood)
        for u in (-.747,.662):
            cyl(.122,.196,(u,y,1.684),dark,9,(90,0,0))
            cyl(.057,.22,(u,y,1.684),gold,7,(90,0,0))
        for offset in (-.07,.07):
            beam((x-.179,y+offset,1.776),(.694,y+offset,1.776),.032,"roof_thatch")
        beam(tip,(.688,y,1.228),.032,"roof_thatch")
        ball(.059,(.688,y,1.235),"metal_dark")
        c.bevel(box((.398,.282,.219),(.688,y,1.022),pale),.019)
        for s in (-1,1):
            beam((.688,y,1.238),(.688+.146*s,y,1.13),.026,dark)
            box((.035,.306,.235),(.688+.146*s,y,1.022),dark)
    for i in range(3):
        for j in range(2 if i<2 else 1):
            c.bevel(box((.443,.254,.16),(.614,-.488-j*.263,.169+.164*i),pale if (i+j)%2 else stone),.016)
    # Iron-rimmed wheelbarrow with long handles and a load of offcuts.
    cyl(.154,.092,(-.049,-.735,.231),"metal_dark",10,(0,90,0))
    cyl(.096,.104,(-.049,-.735,.231),light,8,(0,90,0))
    for s in (-1,1):
        beam((-.049+.099*s,-.748,.225),(-.049+.19*s,.085,.479),.051,dark)
        box((.044,.059,.247),(-.049+.128*s,-.265,.205),wood)
    box((.383,.462,.141),(-.049,-.433,.403),wood)
    box((.439,.512,.088),(-.049,-.433,.513),light)
    for i in range(4):
        ball(.103,(-.143+.185*(i%2),-.509+.168*(i//2),.572+.048*(i%2)),stone if i%2 else slate)


def mine():
    from build_nature import ledge, clump
    for i,slab in enumerate(((-.29,.43,.601,.489,1.411),(.243,.441,.585,.512,1.197),
                             (-.661,.116,.326,.47,.933),(.671,.185,.371,.52,.962),
                             (.662,-.29,.313,.279,.522),(-.707,-.387,.282,.334,.47))):
        ledge(*slab,i*.683)
    for x,y,z in ((-.606,-.381,.451),(.576,.204,.958),(-.487,.517,1.388)):
        clump(x,y,z,.226,.105,("#39613B","#A8BA47"),.61,6)
    prism([(-.44,0),(.44,0),(.44,.762),(.271,1),(-.271,1),(-.44,.762)],-.151,.273,"#261F2B")
    for s in (-1,1):
        box((.144,.202,1.073),(s*.434,-.33,.537),wood,(0,-4*s,0))
        for z in (.154,.817):
            box((.173,.224,.084),(s*(.465-.061*z),-.33,z),"metal_dark")
        beam((.419*s,-.389,.575),(.138*s,-.389,.923),.089,dark)
    box((1.255,.282,.159),(0,-.339,.977),light)
    for s in (-1,1):
        ball(.047,(s*.421,-.484,.965),"metal_dark")
        box((.061,.29,.175),(s*.551,-.339,.977),dark)
    for i in range(6):
        box((.601,.092,.057),(0,-.929+i*.136,.029),dark)
    for s in (-1,1):
        box((.034,.834,.06),(s*.186,-.598,.085),"metal")
    # Tapered iron skip on the track, heaped with quartz and bright crystals.
    for x in (-.182,.182):
        for y in (-.77,-.468):
            cyl(.09,.065,(x,y,.205),"metal_dark",8,(0,90,0))
            cyl(.038,.078,(x,y,.205),gold,6,(0,90,0))
    cone(.281,.386,.268,(0,-.621,.377),"#505769",4,(0,0,45))
    box((.587,.586,.068),(0,-.621,.517),"metal")
    for i in range(5):
        a = i*math.tau/5
        ball(.136,(.147*math.cos(a),-.61+.154*math.sin(a),.537),"#343747")
    for x,y,h,color in ((-.121,-.769,.193,"#37D4CA"),(.11,-.668,.266,"#5FDAFF"),(-.071,-.537,.31,"#AF80FA")):
        cyl(.082,h,(x,y,.544+h/2),color,5)
        cone(.082,0,.092,(x,y,.544+h+.046),"#CDFFFF",5)
    beam((.553,-.396,1.03),(.727,-.59,1.012),.067,dark)
    with moving("lantern",(.727,-.59,1.012),FRONT):
        cyl(.022,.145,(.727,-.59,.944),"metal_dark",5)
        cyl(.098,.194,(.727,-.59,.768),"#FFD46B",6)
        cone(.14,.047,.084,(.727,-.59,.901),"#3E424D",6)
        cyl(.124,.048,(.727,-.59,.662),"metal_dark",6)
        for dx in (-.083,.083):
            box((.016,.021,.22),(.727+dx,-.641,.768),dark)


generate("quarry",quarry,2,2300)
generate("mine",mine,2,2300)


def caravan_stop():
    x = -.352
    teal, red = "#20656B", "#BC4135"
    box((.819,1.248,.19),(x,.274,.409),teal)
    for s in (-1,1):
        box((.059,1.291,.064),(x+.402*s,.274,.531),light)
        for y in (-.116,.669):
            u = x+.463*s
            cyl(.241,.073,(u,y,.241),"#443236",12,(0,90,0))
            cyl(.202,.08,(u,y,.241),dark,12,(0,90,0))
            for a in (0,45,90,135):
                box((.026,.391,.041),(u+.045*s,y,.241),light,(a,0,0))
            cyl(.062,.126,(u,y,.241),gold,7,(0,90,0))
    # Canvas stretched over bowed hoops. The front is open above the tailboard.
    arc = [(x+.453*math.cos(i*math.pi/10),.847+.474*math.sin(i*math.pi/10)) for i in range(11)]
    outline = [(x+.425,.536), *arc, (x-.425,.536)]
    for i in range(7):
        y = -.284+i*.166
        verts = [(u,v,z) for v in (y,y+.166) for u,z in outline]
        color = ("#A3322F","cloth_white",red,"plaster",red,"cloth_white","#A3322F")[i]
        c.mesh(verts,[(j,j+13,j+14,j+1) for j in range(12)],color)
    prism(outline,.875,.035,"plaster")
    prism(outline,-.143,.019,"#583130")
    for (u,z),(v,h) in zip(outline,outline[1:]):
        beam((u,-.284,z),(v,-.284,h),.045,teal)
    box((.931,.156,.071),(x,-.356,.541),light)
    for s in (-1,1):
        ball(.065,(x+s*.431,-.294,.785),gold)
        cone(.063,.023,.146,(x+s*.431,-.294,.676),"roof_orange",6)
    for u,v,z in ((-.431,-.714,.159),(-.031,-.627,.159),(-.327,-.648,.473)):
        box((.359,.342,.312),(u,v,z),wood)
        for h in (-.117,.117):
            box((.381,.363,.045),(u,v,z+h),light)
        box((.347,.024,.043),(u,v-.179,z),light,(0,-33,0))
        box((.046,.341,.025),(u,v,z+.161),light)
    # Westward fingerboard and hitching rail.
    cyl(.05,1.14,(-.837,-.59,.57),dark,7)
    prism([(-1.069,.918),(-.922,.783),(-.407,.783),(-.407,1.053),(-.922,1.053)],-.609,.078,wood)
    prism([(-1.004,.918),(-.895,.844),(-.895,.888),(-.488,.888),(-.488,.947),
           (-.895,.947),(-.895,.989)],-.655,.015,"plaster")
    for u in (.352,.894):
        cyl(.042,.51,(u,-.779,.255),dark,6)
    cyl(.046,.719,(.62,-.779,.438),light,7,(0,90,0))
    # A dun mule with a pale muzzle, long dark-tipped ears and twin panniers.
    x = .581
    coat,mane = "#A97350","#483038"
    for s in (-1,1):
        for y in (-.082,.517):
            u = x+s*.121
            v = y+s*.041
            cone(.044,.069,.359,(u,v,.233),coat,6)
            cyl(.053,.093,(u,v,.047),mane,6)
    ball(.26,(x,.236,.472),coat,2,(.817,1.875,.911))
    beam((x,.626,.57),(x,.793,.223),.064,mane)
    ball(.077,(x,.811,.203),mane,scale=(.67,.78,1.51))
    neck = ball(.196,(x,-.121,.641),coat,2,(.763,.938,1.626))
    neck.rotation_euler.x = .436
    beam((x,.062,.668),(x,-.142,.993),.082,mane)
    ball(.177,(x,-.316,.862),coat,2,(.917,1.232,1))
    ball(.149,(x,-.487,.789),"#E4C397",2,(.93,.951,.782))
    box((.451,.355,.126),(x,.264,.667),teal)
    cyl(.095,.468,(x,.391,.779),red,8,(0,90,0))
    for s in (-1,1):
        u = x+.122*s
        cone(.066,.023,.241,(x+.106*s,-.249,1.088),mane,6,(-16,s*16,0))
        cone(.034,.01,.168,(x+.106*s,-.296,1.089),"#DF916F",5,(-16,s*16,0))
        ball(.034,(u,-.428,.901),"black")
        ball(.023,(x+.061*s,-.607,.817),mane)
        beam((u,-.298,.961),(u,-.495,.76),.027,red)
        ball(.029,(u,-.502,.769),gold)
        box((.151,.349,.267),(x+s*.211,.236,.517),"#DB9A4C")
        box((.169,.366,.056),(x+s*.211,.236,.644),light)
        box((.181,.062,.29),(x+s*.212,.236,.517),dark)
        cyl(.101,.038,(u,.391,.779),gold,8,(0,90,0))
    beam((x,-.55,.766),(x+.042,-.779,.439),.021,"roof_thatch")


generate("caravan_stop",caravan_stop,2,2500)


def fish_pond():
    from build_nature import river_reeds
    # Two courses of stone around the shader's water, with a low landing.
    ring(16,.799,.979,0,.089,[slate,stone,"#938F88"],.5)
    ring(16,.766,1,.089,.097,[stone,pale,"#AAA69A",stone,"#CFC0A8"])
    for x,y,size in ((-.74,-.48,.82),(.46,.735,1)):
        for obj in river_reeds():
            obj.scale *= size
            obj.location *= size
            obj.location += Vector((x,y,.14))
    for i in range(4):
        box((.142,.637,.063),(.43+.15*i,-.546,.216),(wood,light,"#C6894B",light)[i])
    for y in (-.81,-.29):
        cyl(.052,.337,(.9,y,.169),dark,7)
        cyl(.044,.016,(.9,y,.342),light,7)
    cone(.112,.156,.248,(.617,-.573,.372),wood,9)
    for z,r in ((.29,.129),(.463,.164)):
        cyl(r,.04,(.617,-.573,z),"metal_dark",9)
    cyl(.122,.014,(.617,-.573,.497),"#365E72",9)
    for s in (-1,1):
        beam((.617+s*.146,-.573,.443),(.617+s*.093,-.573,.642),.022,dark)
    box((.212,.036,.035),(.617,-.573,.644),light)
    # A little red carp windsock marks the net pegs.
    for x,y,h in ((-.8,.241,.691),(-.434,.761,1.123)):
        cyl(.043,h,(x,y,h/2),wood,7)
        cyl(.055,.079,(x,y,h-.105),"roof_thatch",7)
        ball(.062,(x,y,h),gold)
    for i in range(6):
        t = i/5
        knot = (-.8+.366*t,.241+.52*t,.59+.43*t-.19*math.sin(math.pi*t))
        if i:
            beam(last,knot,.021,light)
        last = knot
        ball(.062,knot,
             "cloth_white" if i%2 else "roof_orange")
    x,y,z = -.434,.761,.996
    cone(.122,.053,.456,(x+.272,y,z),"cloth_red",8,(0,90,0))
    cyl(.13,.048,(x+.061,y,z),"cloth_white",8,(0,90,0))
    cone(.05,.134,.148,(x+.557,y,z),"roof_red",4,(0,90,0))
    for s in (-1,1):
        ball(.042,(x+.156,y+s*.102,z+.019),"white")
        ball(.024,(x+.146,y+s*.132,z+.019),"black")
        ball(.077,(x+.297,y+s*.084,z-.022),"roof_orange",scale=(1,.45,.62))


generate("fish_pond",fish_pond,2,1500)


def duck_house():
    for x in (-.278,.278):
        for y in (-.128,.407):
            cyl(.046,.278,(x,y,.139),dark,7)
        beam((x,-.128,.072),(x,.073,.233),.047,wood)
    box((.787,.782,.068),(0,.097,.242),light)
    box((.577,.529,.367),(0,.161,.455),"#2F827C")
    c.gable_roof(.576,.53,.244,(0,.161,.635),light,"y")
    for s in (-1,1):
        for y in (-.091,.408):
            box((.064,.066,.394),(s*.287,y,.46),wood)
        box((.656,.042,.051),(0,.158+s*.277,.632),"plaster")
        for z in (.361,.463,.565):
            box((.033,.458,.016),(s*.289,.158,z),"#256059")
    arch(0,-.123,.273,.308,.326,"plaster")
    arch(0,-.148,.273,.247,.285,"#402C24")
    cyl(.065,.586,(0,.157,.716),dark,8,(90,0,0))
    cyl(.042,.597,(0,.157,.716),"#FFCF55",8,(90,0,0))
    for s in (-1,1):
        for i in range(3):
            for j in range(4):
                box((.191,.176,.053),(s*(.068+i*.122),-.108+.18*j,.878-.095*i),
                    ("roof_red","#D66239","#E67942")[(i+j*2)%3],(0,42*s,0))
        beam((s*.401,-.203,.586),(0,-.203,.897),.052,light)
    cyl(.048,.751,(0,.158,.922),"roof_red_dark",7,(90,0,0))
    # Cleated gangplank and a clutch of duck eggs.
    for x in (-.096,.013):
        box((.104,.417,.032),(x,-.427,.143),light,(38,0,0))
    for i in range(4):
        box((.226,.036,.02),(-.042,-.576+i*.082,.055+i*.064),wood,(38,0,0))
    for i in range(9):
        a = i*math.tau/9
        box((.123,.043,.051),(.245+.104*math.cos(a),-.191+.08*math.sin(a),.314+.015*(i%2)),
            "wheat" if i%2 else "roof_thatch",(0,14,math.degrees(a)+90))
    for x,y in ((.221,-.207),(.267,-.148),(.295,-.22)):
        ball(.052,(x,y,.358),"#C9F4E9",scale=(1,1,1.32))


generate("duck_house",duck_house,1,1100)


def basket_weaver():
    x,y = -.241,.212
    cyl(.622,.121,(x,y,.061),slate,10)
    cone(.596,.542,.841,(x,y,.517),"plaster_warm",10)
    for i in range(10):
        a = math.tau*(i+.5)/10
        cyl(.043,.86,(x+.562*math.cos(a),y+.562*math.sin(a),.511),wood,6)
    arch(x,-.357,.067,.393,.695,dark,.085)
    arch(x,-.401,.067,.304,.628,"#45312C")
    box((.439,.207,.068),(x,-.443,.036),stone)
    window(.319,.212,.524,.247,.301,side=True,shutters="pine_light")
    # Layered thatch with bundles peeking out under each skirt.
    for i,(r,h,col) in enumerate(((.807,.83,"#C68B36"),(.672,1.024,"roof_thatch"),(.48,1.216,"#E8BE60"))):
        cone(r,r-.287,.298,(x,y,h+.149),col,12,(0,0,15))
        cone(r-.032,r,.089,(x,y,h-.044),"#AD7032",12,(0,0,15))
        for j in range(8):
            a = j*math.tau/8
            beam((x+r*.97*math.cos(a),y+r*.97*math.sin(a),h-.038-.041*math.sin(7*j)),
                 (x+r*.69*math.cos(a),y+r*.69*math.sin(a),h+r*.28),.062,"#F2CA72" if j%3 else light)
    cone(.18,.235,.239,(x,y,1.534),"roof_thatch",9)
    cyl(.193,.067,(x,y,1.494),"cloth_red",9)
    # Bound sheaves, their green tips fanning out above the lashings.
    for u,v,h in ((.64,.611,.9),(.814,.318,.741),(.659,.041,.59)):
        cone(.144,.079,h*.55,(u,v,h*.275),"#BC973C",7)
        for j in range(7):
            a = j*math.tau/7
            beam((u,v,h*.357),(u+.138*math.cos(a),v+.138*math.sin(a),h+.063*math.cos(4*j)),
                 .05,("wheat_green","roof_thatch","#E7BE61")[j%3])
        cyl(.106,.075,(u,v,h*.49),"cloth_red",7)
    for i in range(4):
        box((.567,.344,.059),(.596,-.646,.038+.062*i),("roof_thatch",light)[i%2],(0,0,4*i-6))
    for u in (.395,.446,.748,.799):
        box((.032,.346,.01),(u,-.646+.103*(u-.596),.259),"#A44332",(0,0,6))
    for u,v,z,r in ((-.728,-.499,0,.211),(-.601,-.791,0,.144),(.108,-.627,0,.175),(.607,-.629,.263,.15)):
        cone(.674*r,r,r,(u,v,z+r/2),"#D08A3F",9)
        for f in (.32,.66,1):
            # The raised bands only need the outer weave.
            verts = [(u+r*a*math.cos(i*math.tau/9),v+r*a*math.sin(i*math.tau/9),z+r*b)
                     for a,b in ((.76+.314*f,f-.075),(.76+.314*f,f+.075))
                     for i in range(9)]
            c.mesh(verts,[(i,(i+1)%9,(i+1)%9+9,i+9) for i in range(9)],"#FFD57D")
        cyl(r*.847,.011,(u,v,z+r*1.075),dark,9)
        points = [(u+r*math.cos(i*math.pi/6),v,z+r*(1+math.sin(i*math.pi/6))) for i in range(7)]
        for a,b in zip(points,points[1:]):
            beam(a,b,.031,wood)


generate("basket_weaver",basket_weaver,2,2400)


def boathouse():
    # The front half is an open slip. Boardwalks run down both sides.
    for i in range(9):
        box((.202,.992,.096),(-.84+.21*i,.491,.16),light if i%3 else wood)
    for s in (-1,1):
        x = s*.739
        box((.32,1.941,.091),(x,0,.086),dark)
        for i in range(6):
            box((.49,.163,.087),(x,-.927+.169*i,.174),(light,"#BC8046","#D39B5A")[i%3])
        for y in (-.934,-.539,.762):
            cyl(.082,.398,(x,y,.199),dark,7)
            cyl(.065,.031,(x,y,.397),light,7)
            cyl(.094,.058,(x,y,.33),"roof_thatch",7)
        for y in (-.546,.143,.762):
            box((.111,.115,.919),(x,y,.745),wood)
        for i in range(6):
            box((.077,.923,.126),(x,.409,.309+i*.135),"#A55935" if i%3 else "#BE6C3C")
        beam((x,-.542,.667),(x,-.183,1.042),.089,light)
        window(s*.778,.407,.721,.27,.289,side=True,reverse=s<0)
        beam((s*.74,-.563,.693),(s*.378,-.563,1.036),.092,light)
    box((1.474,.099,.872),(0,.753,.644),wood)
    for y in (-.558,.766):
        c.gable_roof(1.54,.103,.466,(0,y,1.041),"#287977","y")
        box((1.654,.142,.127),(0,y,1.049),dark)
        for s in (-1,1):
            beam((0,y-.044,1.519),(s*.84,y-.044,.997),.071,"plaster")
        cyl(.144,.15,(0,y,1.258),dark,10,(90,0,0))
        cyl(.104,.159,(0,y,1.258),"#FFCF55",10,(90,0,0))
    tiles(0,.112,.991,.927,1.596,.599,4,7,["#27777C","#33898C","#3B9593","#236267"])
    # Crossed paddle blades hung from the lintel.
    for s in (-1,1):
        y = -.667+.025*s
        beam((-.488*s,y,1.207),(.446*s,y,.893),.034,light)
        box((.299,.045,.104),(.46*s,y,.888),"roof_orange",(0,s*18.6,0))
        box((.041,.049,.109),(.519*s,y,.868),"plaster",(0,s*18.6,0))
    barrel(-.727,-.759,.134,.218)
    beam((.739,-.581,.971),(.739,-.902,.971),.052,dark)
    cyl(.018,.131,(.739,-.852,.923),dark,5)
    cone(.097,.113,.204,(.739,-.852,.742),"#FFD46B",6)
    cyl(.109,.041,(.739,-.852,.634),"metal_dark",6)
    cone(.144,.047,.083,(.739,-.852,.874),"metal_dark",6)


generate("boathouse",boathouse,2,1900)


def water_mill():
    # A narrow stone mill with a projecting timber loft.
    x = -.328
    box((1.191,1.528,.147),(x,0,.074),slate)
    box((1.137,1.457,.836),(x,0,.55),stone)
    for s in (-1,1):
        for t in (-1,1):
            for i in range(5):
                box((.218 if i%2 else .159,.16 if i%2 else .226,.151),
                    (x+s*.501,t*.66,.229+i*.162),pale if i%3 else slate)
        arch(x,s*.742,.087,.478,.787,dark,.074)
        arch(x,s*.781,.089,.384,.697,"#267578",.047)
        for z in (.254,.546):
            box((.331,.038,.04),(x,s*.81,z),"#205058")
        ball(.034,(x+.102,s*.84,.408),gold)
        box((.55,.219,.106),(x,s*.862,.055),pale)
    box((1.274,1.599,.123),(x,0,1.009),dark)
    box((1.203,1.527,.537),(x,0,1.317),"plaster")
    c.gable_roof(1.204,1.527,.503,(x,0,1.565),"plaster_warm","y")
    for s in (-1,1):
        window(x,s*.763,1.317,.308,.313,shutters="pine_light",reverse=s>0)
        for t in (-1,1):
            u = x+t*.555
            box((.093,.097,.513),(u,s*.751,1.317),wood)
            beam((u,s*.767,1.097),(x+t*.318,s*.767,1.531),.064,wood)
            window(x+t*.599,s*.38,1.311,.238,.29,side=True,reverse=t<0)
        box((1.238,.101,.093),(x,s*.751,1.569),dark)
    cyl(.138,1.59,(x,0,1.764),dark,10,(90,0,0))
    cyl(.096,1.606,(x,0,1.764),"#FFCF55",10,(90,0,0))
    tiles(x,0,1.513,.684,1.897,.617,5,8,["#993F30","#C35432","#D7693B","#B9472D"])
    chimney(-.675,.428,1.629,2.308)
    for u,v,r in ((.068,-.891,.143),(.314,-.833,.115)):
        ball(r,(u,v,r*1.25),"plaster_warm",scale=(1,1,1.25))
        cone(.047,.091,.112,(u,v,r*2.4),"roof_thatch",7)
        cyl(.064,.045,(u,v,r*2.203),dark,7)
    # The axle is local X. Two segmented felloes sandwich twelve scoop boards.
    with moving("wheel",(.712,0,.752),ACROSS):
        cyl(.104,.883,(.605,0,.752),dark,10,(0,90,0))
        cyl(.175,.55,(.712,0,.752),wood,10,(0,90,0))
        cyl(.117,.058,(.992,0,.752),"metal_dark",8,(0,90,0))
        cyl(.064,.054,(1.038,0,.752),gold,6,(0,90,0))
        for u in (.516,.908):
            for i in range(4):
                box((.071,1.27,.078),(u,0,.752),light,(i*45,0,0))
            for i in range(12):
                a = i*math.pi/6
                box((.095,.331,.113),(u,-.604*math.sin(a),.752+.604*math.cos(a)),
                    "#A3592F" if i%2 else wood,(30*i,0,0))
                if u > .7:
                    cyl(.033,.109,(u,-.606*math.sin(a),.752+.606*math.cos(a)),"metal_dark",5,(0,90,0))
        for i in range(12):
            a = (i+.5)*math.pi/6
            box((.548,.064,.182),(.712,-.648*math.sin(a),.752+.648*math.cos(a)),
                light if i%2 else "#D78640",(30*i+15,0,0))


generate("water_mill",water_mill,2,2600)


# Forestry and stoneworking. The exposed end grain faces the camera.
def sawlog(x,y,z,r,length,side=False,far=False):
    rot = (0,90,0) if side else (90,0,0)
    n = 5 if far else 8
    log = cyl(r,length,(x,y,z),"trunk",n,rot)
    log.data.materials.append(c.mat("#F4C279"))
    for face in log.data.polygons:
        if abs(face.normal.z) > .9:
            face.material_index = 1
    if not far:
        end = (x+length/2,y,z) if side else (x,y-length/2,z)
        ring = [(.57*r*math.cos(i*math.tau/7),.57*r*math.sin(i*math.tau/7),.004) for i in range(7)]
        disc = c.mesh(ring,[tuple(range(7))],"#D88D45",end)
        disc.rotation_euler = log.rotation_euler


def timber_store(far):
    for x in (-.32,.32):
        box((.093,.86,.086),(x,0,.043),dark)
    for i in range(3):
        for j in range(4-i):
            sawlog(.018*((i+j)%3-1),.207*(j-(3-i)/2),.185+i*.18,.105,.843,True,far)
    if not far:
        for x in (-.279,.279):
            for s in (-1,1):
                beam((x,s*.486,.086),(x,s*.16,.648),.036,"#F5CC7A")
            box((.036,.336,.036),(x,0,.648),"#F5CC7A")


def woodcutter_lodge(far):
    x,y = -.226,.271
    box((1.234,1.108,.14),(x,y,.07),slate)
    box((1.133,1.024,.788),(x,y,.519),"trunk")
    c.gable_roof(1.173,1.047,.523,(x,y,.9),"plaster_warm","y")
    if far:
        c.gable_roof(1.51,1.37,.661,(x,y,.868),"#288577","y")
    else:
        for i in range(6):
            z = .2+i*.128
            sawlog(x,-.24,z,.077,1.304,True)
            for u in (x-.552,x+.552):
                sawlog(u,y,z+.024,.075,1.238)
        tiles(x,y,.844,.706,1.31,.579,5,6,["#125957","#329582","#237C70","#5CAE86"])
        for s in (-1,1):
            beam((x,-.412,1.49),(x+s*.755,-.412,.855),.079,"#F3A84E")
        box((1.24,.118,.096),(x,-.339,.921),dark)
        # A slice of oak above the lintel, with an evergreen brand.
        cyl(.164,.058,(x,-.29,1.109),wood,10,(90,0,0))
        cyl(.137,.06,(x,-.296,1.109),"#FFDD91",10,(90,0,0))
        prism([(x-.095,1.054),(x+.095,1.054),(x,1.225)],-.33,.024,"pine")
        box((.034,.034,.07),(x,-.331,1.044),dark)
    chimney(-.627,.495,1.033,1.581)
    box((.476,.24,.117),(x-.22,-.421,.0585),stone)
    arch(x-.22,-.32,.11,.408,.714,dark,.074)
    arch(x-.22,-.356,.117,.326,.658,"#C37839")
    if far:
        box((.303,.081,.316),(x+.237,-.301,.558),"#FFDE86")
    else:
        for z in (.21,.618):
            box((.159,.032,.043),(x-.31,-.381,z),"metal_dark")
        ball(.039,(x-.122,-.391,.395),gold)
        window(x+.237,-.315,.56,.293,.317)
        window(.394,.54,.629,.265,.28,True,"pine_light")
        shrub(-.827,-.506,.141)
    for i in range(3):
        for j in range(4-i):
            sawlog(.675,.157+.183*j+.09*i,.094+i*.156,.093,.481,True,far)
    # Chopping block and embedded axe.
    cone(.209,.164,.301,(.58,-.634,.151),"trunk",8)
    cyl(.144,.012,(.58,-.634,.303),"#FFD083",8)
    beam((.54,-.632,.391),(.959,-.578,.69),.05,light)
    prism([(.524,.298),(.695,.298),(.577,.476),(.503,.424)],-.632,.078,"metal_dark")
    if not far:
        prism([(.522,.296),(.697,.296),(.671,.336),(.518,.336)],-.632,.082,"#C5D9D9")
        for u in (-.177,.137):
            for s in (-1,1):
                beam((u,-.721+s*.158,.021),(u,-.721-s*.104,.366),.047,dark)
        sawlog(-.036,-.721,.381,.091,.617,True)


def work_lamp(x,y,z,far):
    cone(.083,.1,.176,(x,y,z),"#FFDC76",4,(0,0,45))
    cone(.134,.039,.089,(x,y,z+.123),"metal_dark",4,(0,0,45))
    if not far:
        cyl(.094,.039,(x,y,z-.094),"metal_dark",8)
        ball(.033,(x,y,z+.181),gold)


def sawmill(far):
    # Open trusses leave the cutting bed visible under the eaves.
    for x in (-.778,.778):
        for y in (.018,.785):
            box((.124,.129,1.089),(x,y,.545),dark)
            if not far:
                box((.197,.197,.215),(x,y,.108),stone)
                beam((x,y,.689),(.61*x,y,1.06),.076,light)
        box((.119,1.109,.122),(x,.402,1.051),wood)
        if not far:
            beam((x,.402,1.427),(x,.402,1.06),.084,dark)
            for s in (-1,1):
                beam((x,.402+s*.56,1.061),(x,.402,1.476),.088,light)
    if far:
        c.gable_roof(1.991,1.272,.488,(0,.402,1.089),"roof_red")
    else:
        before = set(parts())
        tiles(-.402,0,1.058,.574,1.88,.407,4,9,ROOFS["brick"])
        turn(set(parts())-before,-math.pi/2)
    box((1.879,.11,.108),(0,-.019,1.028),dark)
    work_lamp(.778,-.128,.811,far)
    box((1.49,.427,.113),(-.166,-.358,.382),wood)
    for x in (-.771,.394):
        box((.125,.372,.335),(x,-.358,.168),dark)
    sawlog(-.542,-.397,.54,.103,.737,True,far)
    box((.532,.223,.072),(.32,-.321,.476),light)
    with moving("saw",(0,-.463,.448),FRONT):
        n = 8 if far else 14
        rim = []
        for i in range(n):
            a = math.tau*i/n
            for da,r in ((0,.262),(.197,.219)):
                rim.append((r*math.cos(a+da),.448+r*math.sin(a+da)))
        prism(rim,-.463,.043,"#D7E7EB")
        if not far:
            cyl(.16,.057,(0,-.463,.448),"metal",12,(90,0,0))
            cyl(.061,.083,(0,-.463,.448),gold,8,(90,0,0))
    for y,n in ((-.802,3),(.409,6)):
        if far:
            box((1.183,.267,.073*n),(-.064,y,.037*n),light)
        else:
            for i in range(n):
                box((1.158+.048*(i%3),.261,.068),(-.064,y,.034+.076*i),
                    "#F7BA69" if i%2 else "#DF8C40")
            for x in (-.475,.319):
                box((.048,.276,.077*n),(x,y,.039*n),"metal_dark")
    if not far:
        barrel(.784,-.489,.144)


def stonecutter_yard(far):
    # Blue slate lean-to and masonry back wall.
    box((1.788,.183,.922),(0,.794,.461),"#908C84")
    for x in (-.797,.797):
        box((.173,.182,.868),(x,.114,.434),stone)
        if not far:
            for z in (.1,.758):
                box((.219,.223,.149),(x,.114,z),pale)
            beam((x,.121,.811),(x,.801,1.063),.1,dark)
    box((1.936,.113,.113),(0,.114,.839),dark)
    box((1.963,1.026,.118),(0,.441,.975),"#354E70",(19,0,0))
    if not far:
        for i in range(9):
            box((.207,1.042,.039),((i-4)*.216,.42,1.053),
                ROOFS["stone"][1+i%3],(19,0,0))
        box((2.01,.091,.099),(0,.916,1.207),light)
        window(-.28,.697,.562,.423,.362)
    work_lamp(-.795,-.109,.596,far)
    # Squared stock, staggered along the east wall.
    for i in range(3):
        for j in range(3-i):
            block = box((.449,.343,.19),(.654,-.758+j*.366+i*.182,.096+.195*i),
                        ("#ABB5C5","#DFDFCF","#C2C8CC")[(i+j)%3])
            if not far:
                c.bevel(block,.049)
    for x in (-.46,.17):
        box((.115,.376,.323),(x,-.069,.162),dark)
    box((.885,.473,.102),(-.143,-.069,.369),wood)
    box((.393,.297,.178),(-.217,-.073,.51),pale)
    if not far:
        for i in range(3):
            x = -.555+i*.134
            beam((x,-.216,.425),(x+.105,-.235,.699),.033,"metal_dark")
            beam((x+.081,-.231,.627),(x+.133,-.24,.761),.059,"roof_red")
        beam((.131,-.269,.445),(.161,-.012,.445),.042,light)
        box((.172,.09,.102),(.161,-.012,.473),"metal_dark")
    # Rubble cart.
    box((.621,.351,.17),(-.49,-.693,.284),"#BB7035")
    for y in (-.883,-.503):
        cyl(.174,.069,(-.49,y,.174),dark,10,(90,0,0))
        if not far:
            box((.641,.04,.072),(-.49,y,.357),light)
            cyl(.128,.077,(-.49,y,.174),light,10,(90,0,0))
            cyl(.056,.111,(-.49,y,.174),"metal_dark",8,(90,0,0))
            beam((-.284,y,.237),(.273,y,.11),.05,dark)
    for i in range(3 if far else 7):
        ball(.117,(-.701+.19*(i%3),-.778+.143*((i//3)%2),.371+.112*(i//6)),
             (slate,stone,pale)[i%3])


for key,build in (("woodcutter_lodge",woodcutter_lodge),("sawmill",sawmill),
                  ("stonecutter_yard",stonecutter_yard),("timber_store",timber_store)):
    size = 1 if key == "timber_store" else 2
    generate(key,lambda: build(False),size,2000)
    generate(key+"_far",lambda: build(True),size,600)


def construction_site(frame):
    # Pegged foundation, an open doorway and a mason's stack beside it.
    box((1.88,1.84,.052),(0,0,.026),"#B79060")
    for y in (-.57,.65):
        for i in range(6):
            if y < 0 and i in (2,3):
                continue
            box((.244,.16,.14),((i-2.5)*.25,y,.121),(pale,stone,stone)[i%3])
    for x in (-.67,.67):
        for i in range(4):
            box((.16,.26,.14),(x,-.36+i*.265,.121),(stone,pale)[i%2])
        for y in (-.57,.65):
            h = 1.03 if frame else .24
            box((.1,.1,h),(x,y,.19+h/2),wood)
            box((.108,.108,.042),(x,y,.19+h-.065),dark)
    for i in range(3):
        box((.63,.13,.064),(-.44,-.774,.085+.066*i),(light,wood,light)[i])
    for i in range(5):
        box((.16,.17,.12),(.33+.17*(i%3)+.08*(i//3),-.804,.112+.122*(i//3)),(pale,slate,stone)[i%3])
    if frame:
        for y in (-.57,.65):
            box((1.56,.13,.1),(0,y,1.23),dark)
            for side in (-1,1):
                beam((side*.78,y,1.18),(0,y,1.71),.095,light)
                beam((side*.67,y,.75),(side*.26,y,1.21),.066,wood)
        for x in (-.67,.67):
            box((.105,1.46,.1),(x,.04,1.16),wood)
        box((.091,1.56,.1),(0,.04,1.665),wood)
        beam((.67,-.57,.23),(.67,.65,1.13),.077,light)
        # A ladder leans against the side beam.
        for y in (-.4,-.12):
            beam((.947,y,.055),(.672,y,1.34),.042,dark)
        for i in range(7):
            box((.054,.278,.037),(.918-.036*i,-.26,.19+.166*i),light)
    else:
        for y in (-.57,.65):
            box((1.34,.014,.014),(0,y,.34),"#FFF0B3")
        for i in range(3):
            sawlog(.018,.26+.174*(i%2),.14+.148*(i//2),.086,.87,True)
        box((.08,.08,.7),(.86,-.62,.396),wood)
        box((.36,.07,.24),(.807,-.645,.62),"#EF9536")
        for x in (.71,.89):
            box((.053,.012,.228),(x,-.684,.62),"#FFF5CE",(0,22,0))


generate("construction_site",lambda: construction_site(False),2,900)
generate("construction_frame",lambda: construction_site(True),2,1100)
