"""Generate the Meadowmere buildings, props and app icon in Blender."""
import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as c

box, cyl, cone, ball = c.box, c.cylinder, c.cone, c.sphere
wood, dark, light = "wood", "wood_dark", "wood_light"
stone, pale, slate = "stone", "stone_light", "stone_dark"
gold = "gold"


def parts():
    return [o for o in bpy.context.scene.objects if o.type == "MESH"]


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
    arch(x, y-.014, z, w, h, dark, .06)
    arch(x, y-.047, z, w-.09, h-.05, color)
    for dz in (.12, h*.56):
        box((w*.24,.025,.032), (x-w*.29,y-.074,z+dz), "metal_dark")
    ball(.034,(x+w*.22,y-.08,z+h*.39),gold)


def window(x, y, z, w=.32, h=.32, side=False, shutters=None, flowers=False):
    def pos(u, d, v):
        return (x+d,y+u,z+v) if side else (x+u,y-d,z+v)

    def board(a, b, t, u, d, v, col):
        box((t,a,b) if side else (a,t,b),pos(u,d,v),col)

    board(w,h,.05,0,.012,0,dark)
    board(w-.06,h-.06,.025,0,.041,0,"glass")
    board(.026,h-.04,.025,0,.056,0,dark)
    board(w-.04,.026,.026,0,.058,.012,dark)
    board(w+.07,.045,.112,0,.043,-h/2,light)
    if shutters:
        for s in (-1,1):
            board(w*.32,h,.045,s*w*.69,.015,0,shutters)
            for v in (-.32,.32):
                board(w*.34,.03,.024,s*w*.69,.045,h*v,"pine")
    if flowers:
        board(w+.06,.10,.13,0,.094,-h/2-.03,"brick")
        board(w+.082,.035,.15,0,.094,-h/2+.011,"roof_orange")
        ball(.082,pos(0,.107,-h/2+.045),"leaf",scale=(w*6,1,.77))
        for i,col in enumerate(("flower_pink","flower_yellow","flower_red")):
            ball(.056,pos((i-1)*w*.358,.129,-h/2+.093+.026*(i%2)),col)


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
        box((length,depth,.107),(x+s*span/2,y,z+rise/2),dark,rot)
        box((length*.24,depth-.01,.057),(x+s*span*.12,y,z+rise*.88+.065),colors[0],rot)
        for i in range(rows):
            f = (i+.5)/rows
            a = x+s*(span*f+.047)
            b = z+rise*(1-f)+.067
            for j in range(cols if s>0 else 1):
                size = depth/cols if s>0 else depth
                tint = colors[(i*3+j*7+i*j)%len(colors)]
                # Expose only the top, downhill lip and outer ends of each shingle.
                u, v = length/rows/2+.021, size/2-.002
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
                tile.rotation_euler.y = s*math.radians(angle-5)
    cyl(.097,depth+.05,(x,y,z+rise+.061),colors[0],8,(90,0,0))


def chimney(x,y,base,top):
    box((.22,.23,top-base),(x,y,(base+top)/2),"brick")
    box((.28,.29,.084),(x,y,top-.04),pale)
    box((.17,.18,.025),(x,y,top),"soil_dark")


def cottage():
    box((1.55,1.44,.17),(0,0,.085),stone)
    box((1.5,1.4,.69),(0,0,.5),"plaster")
    c.gable_roof(1.5,1.4,.62,(0,0,.845),"plaster","y")
    for x in (-.72,.72,-.045):
        box((.078,.08,.74),(x,-.69,.51),dark)
    for y in (0,.66):
        box((.08,.08,.71),(.73,y,.51),dark)
    box((1.56,.08,.073),(0,-.7,.83),dark)
    box((.08,1.41,.073),(.74,0,.826),dark)
    for i in (-1,0,1):
        box((.072,.023,.49),(-.38+i*.09,-.765,.347),light if i==0 else "#BC8148")
    entrance(-.38,-.7,.1,.45,.665)
    for i in range(2):
        box((.55-i*.06,.28-i*.11,.06),(-.38,-.846+i*.054,.03+.06*i),pale)
    window(.335,-.7,.515,shutters="pine_light",flowers=True)
    for y in (-.335,.335):
        window(.75,y,.486,side=True,shutters="pine_light",flowers=True)
    cyl(.135,.052,(0,-.723,1.07),dark,12,(90,0,0))
    cyl(.096,.025,(0,-.758,1.07),"glass",12,(90,0,0))
    for w,h in ((.196,.026),(.026,.196)):
        box((w,.032,h),(0,-.774,1.07),dark)
    for s in (-1,1):
        beam((s*.23,-.707,.85),(s*.49,-.707,1.063),.056,dark)
    tiles(0,0,.79,.91,1.71,.731,5,7,["roof_red","#D96643","#CC5635","#C94F30"])
    chimney(.36,.39,1.11,1.675)
    for i in range(5):
        box((.242,.04,.114),(.32*i-.64,-.721,.082),pale if i%2 else slate)
    for i in range(5):
        box((.04,.245,.114),(.773,.286*i-.572,.08),pale if i%2 else slate)
    for k in range(3):
        box((.088,.032,.044),(.306+.082*(k%2),.267,1.35+k*.096),"roof_orange")
        box((.032,.095,.044),(.478,.35+.08*(k%2),1.34+k*.096),"roof_red_dark")
    for j in range(1,6):
        cyl(.104,.039,(0,-.855+j*.285,1.582),"roof_red_dark",8,(90,0,0))
    barrel(.844,-.8)
    shrub(-.78,-.824,.164)
    shrub(.83,.8,.145)
    for u,v in ((.46,.065),(.59,.065),(.525,.17)):
        cyl(.065,.206,(.89,u,v),dark,8,(0,90,0))
        cyl(.048,.022,(.988,u,v),light,8,(0,90,0))
    for i in range(3):
        ball(.043,(-.83+.061*i,-.869,.17+.032*(i%2)),"flower_yellow")


def generate(name, build, size, budget, yard=None):
    if c.requested([name]):
        c.reset_scene()
        build()
        c.finish_model(name,parts(),(size,size),budget,yard=yard)


generate("cottage",cottage,2,2500)

def render_icon():
    c.reset_scene()
    cottage()
    cone(1.22,1.37,.22,(0,0,-.17),"soil",32)
    cone(1.37,1.32,.085,(0,0,-.0425),"leaf_light",32)
    cone(.117,.068,1.33,(-.97,.35,.665),"trunk",9)
    for dx,dy,z,r,col in ((0,0,1.52,.53,"leaf"),(-.22,-.19,1.31,.366,"leaf_light"),
                          (.18,.21,1.48,.421,"hedge"),(-.05,.026,1.84,.383,"leaf_light")):
        ball(r,(-.97+dx,.35+dy,z-.21),col,2)
    for i in range(2):
        cyl(.087,.026,(-.39+.162*i,-1.076-.091*i,.012),pale,7)
    for x,y in ((.37,-1.038),(.55,-.973),(1.04,.22),(1.094,.06),(-.91,-.61)):
        ball(.078,(x,y,.05),"hedge")
        ball(.06,(x,y,.114),"flower_yellow" if x>.5 else "flower_white")
    obj = c._join(parts(),"island")
    c._setup_render(obj)
    scene = bpy.context.scene
    scene.camera.data.ortho_scale = 3.81
    scene.camera.location = Vector((0,0,.77)) + Vector((1,-1,1)).normalized()*40
    scene.render.film_transparent = False
    scene.render.image_settings.color_mode = "RGB"
    bg = scene.world.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = (*c.hex_rgb("#BFE6F7"),1)
    bg.inputs[1].default_value = 1
    folder = os.path.join(c.ROOT,"public","icons")
    os.makedirs(folder,exist_ok=True)
    c._render(os.path.join(folder,"icon-1024.png"),1024)
    print("ICON icon-1024.png")


if c.requested(["icon"]):
    render_icon()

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
        for z in (.327,.659):
            box((.168,.032,.047),(s*.249,-1.132,z),"metal_dark")
    for y in (-.334,.334,.913):
        box((.15,.105,.71),(1.168,y,.479),pale)
    for y in (-.358,.358):
        box((.064,.186,.451),(1.29,y,1.159),"cloth_red")
        box((.03,.115,.115),(1.33,y,1.189),gold,(45,0,0))
        box((.093,.246,.046),(1.29,y,1.394),gold)
    for i in range(-2,3):
        cyl(.108,.051,(i*.455,0,2.076),navy,6,(0,90,0))
    roof_start = set(parts())
    tiles(0,0,1.395,1.155,2.78,.62,5,10,[blue,"#507EAF","#588DBE","#466E9A"])
    for obj in set(parts())-roof_start:
        obj.location.x,obj.location.y = obj.location.y,-obj.location.x
        obj.rotation_euler.z -= math.pi/2

    box((.82,.88,1.125),(0,-.896,1.428),"plaster_warm")
    box((.88,.934,.11),(0,-.896,1.945),dark)
    box((.979,.98,.055),(0,-.896,2.01),navy)
    box((.918,.947,.03),(0,-.896,1.962),gold)
    cone(.715,.12,.32,(0,-.896,2.156),blue,4,(0,0,45))
    cyl(.026,.31,(0,-.896,2.422),dark,8)
    prism([(0,2.399),(.485,2.49),(0,2.558)],-.896,.032,"cloth_red")
    ball(.044,(0,-.896,2.555),gold)
    for x in (-.37,.37):
        box((.086,.08,1.06),(x,-1.332,1.407),dark)
    cyl(.244,.08,(0,-1.356,1.572),navy,12,(90,0,0))
    cyl(.21,.047,(0,-1.403,1.572),"cloth_white",12,(90,0,0))
    for i in range(12):
        a = math.pi*i/6
        box((.024,.024,.044),(.171*math.sin(a),-1.432,1.572+.171*math.cos(a)),gold if i%3 else navy,(0,i*30,0))
    for x,z in ((-.096,1.652),(.11,1.694)):
        beam((0,-1.445,1.572),(x,-1.445,z),.029,navy)
    ball(.036,(0,-1.467,1.572),gold)
    for i in range(3):
        box((1.14-.095*i,.53-.124*i,.066),(0,-1.225+.062*i,.033+.066*i),pale)
    box((.897,.43,.094),(0,-1.161,.926),pale)
    box((.906,.45,.064),(0,-1.161,.998),navy)
    for s in (-1,1):
        box((.117,.122,.694),(s*.387,-1.266,.539),pale)
        box((.164,.163,.098),(s*.387,-1.266,.819),stone)
    arch(0,-1,.189,.81,.783,dark,.15)
    arch(0,-1.09,.189,.681,.718,wood,.062)
    box((.037,.03,.715),(0,-1.127,.544),dark)
    for s in (-1,1):
        ball(.041,(s*.087,-1.16,.487),gold)
        box((.135,.21,.88),(s*.447,-1.014,.44),pale)
        shrub(s*1.103,-1.216,.209)


generate("townhall",townhall,3,2500)

def ring(n, inner, outer, z, h, colors, offset=0):
    for i in range(n):
        a = (i+offset)*math.tau/n+.007
        b = (i+1+offset)*math.tau/n-.007
        verts = [(r*math.cos(t),r*math.sin(t),v) for v in (z,z+h)
                 for r,t in ((inner,a),(outer,a),(outer,b),(inner,b))]
        c.mesh(verts,[(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],colors[i%len(colors)])


def well():
    ring(12,.26,.353,0,.09,[slate,stone,slate])
    ring(12,.26,.35,.09,.116,[stone,slate,stone],.5)
    ring(12,.253,.365,.206,.091,[pale,stone,pale])
    cyl(.264,.035,(0,0,.227),"water",12)
    for s in (-1,1):
        box((.079,.084,.78),(s*.358,.067,.39),wood)
        box((.113,.115,.133),(s*.358,.067,.067),dark)
    cyl(.042,.883,(0,.067,.536),dark,8,(0,90,0))
    cyl(.058,.128,(-.086,.067,.536),"roof_thatch",10,(0,90,0))
    box((.042,.05,.167),(.443,.067,.477),dark)
    cyl(.031,.086,(.455,.067,.403),light,8,(0,90,0))
    for x in (-.41,.41):
        cyl(.063,.026,(x,.067,.536),"metal_dark",8,(0,90,0))
    cyl( .016,.193,(-.086,.017,.424),light,6)
    cone(.058,.081,.111,(-.086,.006,.319),wood,9)
    cyl(.086,.027,(-.086,.006,.374),"metal_dark",9)
    cyl(.066,.021,(-.086,.006,.384),"soil_dark",9)
    for a,b in ((.079,-.132),(.138,-.064)):
        box((.079,.024,.022),(a,b,.236),"water_light")
    for s in (-1,1):
        beam((s*.359,.067,.602),(s*.359,-.123,.735),.052,light)
    c.gable_roof(.89,.534,.212,(0,.067,.707),dark)
    for s in (-1,1):
        for i in range(3):
            box((.96,.16,.05),(0,.067+s*(i+.54)*.104,.926-i*.081),
                ["#E07944","roof_red","#C34D32"][i],(-s*35,0,0))
    cyl(.048,.995,(0,.067,.946),"roof_red_dark",8,(0,90,0))


generate("well",well,1,1200)

def market():
    for x,y,cloth,goods in ((-.497,-.364,"cloth_red",("pumpkin","leaf_light","corn")),
                            (.466,.395,"cloth_blue",("carrot_leaf","flower_red","carrot"))):
        for s in (-1,1):
            box((.062,.062,1.12),(x+s*.402,y+.163,.56),dark)
            box((.062,.062,.938),(x+s*.402,y-.292,.469),wood)
            box((.078,.57,.277),(x+s*.35,y-.259,.14),dark)
        box((.879,.544,.064),(x,y-.265,.293),wood)
        box((.794,.046,.186),(x,y-.486,.176),light)
        box((.921,.069,.066),(x,y+.161,1.074),light)
        for s in (-1,1):
            beam((x+s*.404,y+.162,.816),(x+s*.404,y-.21,.974),.047,light)
        for j in range(7):
            box((.093,.031,.179),(x+.099*(j-3),y-.517,.178),wood if j%2 else "#B9834D")
            a = x+(j-3)*.134
            tint = cloth if j%2==0 else "cloth_white"
            box((.134,.636,.044),(a,y-.114,1.023),tint,(20,0,0))
            box((.134,.252,.044),(a,y+.291,1.087),tint,(-23,0,0))
            prism([(a-.067,.854),(a-.034,.822),(a+.034,.822),(a+.067,.854),
                   (a+.067,.921),(a-.067,.921)],y-.403,.044,tint)
        for j,col in enumerate(goods):
            a = x+.274*(j-1)
            box((.262,.366,.099),(a,y-.338,.373),light)
            box((.229,.333,.036),(a,y-.338,.42),dark)
            for dz in (.352,.406):
                box((.27,.026,.026),(a,y-.521,dz),wood)
            for k in range(4):
                ball(.072,(a+.115*(k%2-.5),y-.444+.164*(k//2),.466),col)
            ball(.074,(a,y-.36,.543),col)
        for s in (-1,1):
            ball(.055,(x+s*.402,y+.168,1.161),gold)
    box((.296,.275,.239),(.097,-.328,.1195),wood)
    for z in (.04,.218):
        box((.31,.293,.041),(.097,-.328,z),light)
    beam((-.023,-.467,.034),(.214,-.467,.217),.038,light)
    for x in (.019,.168):
        ball(.083,(x,-.33,.26),"pumpkin")
    barrel(.283,-.769,.163)
    barrel(.787,-.356,.14)
    for x,y in ((.64,-.717),(.862,-.637)):
        ball(.139,(x,y,.153),"plaster_warm",1,(.807,.81,1.1))
        cyl(.068,.033,(x,y,.279),dark,5)
        cone(.037,.073,.078,(x,y,.282),"roof_thatch",5)


generate("market",market,2,2500)

white = "cloth_white"


def bale(x,y,z):
    outline = [(-.097,0),(.097,0),(.123,.026),(.123,.19),
               (.097,.216),(-.097,.216),(-.123,.19),(-.123,.026)]
    prism([(x+u,z+v) for u,v in outline],y,.39,"wheat")
    for offset in (-.11,.11):
        verts = [(x+u*1.018,y+offset+t,z+.108+(v-.108)*1.025)
                 for t in (-.016,.016) for u,v in outline]
        c.mesh(verts,[(i,i+8,i+9,i+1) for i in range(1,6)],"roof_thatch_dark")


def barn():
    # Louvered hayloft vent and weather vane.
    box((.312,.317,.307),(0,.307,1.718),white)
    for z in (1.708,1.763,1.818):
        box((.203,.036,.024),(0,.146,z),dark)
        box((.036,.203,.024),(.16,.307,z),dark)
    cone(.321,.059,.173,(0,.307,1.949),navy,4,(0,0,45))
    cyl(.019,.263,(0,.307,2.126),dark,6)
    box((.415,.026,.023),(0,.307,2.189),gold)
    prism([(-.26,2.189),(-.117,2.125),(-.117,2.253)],.307,.037,gold)
    box((.103,.037,.111),(.174,.307,2.189),gold)
    red = "#B73E35"
    prism([(-.693,0),(.693,0),(.693,.88),(.449,1.343),(0,1.597),
           (-.449,1.343),(-.693,.88)],0,1.396,red)
    for j in range(13):
        x = (j-6)*.104
        h = min(1.584-abs(x)*.58,2.147-abs(x)*1.908)
        box((.098,.033,h),(x,-.704,h/2),"#D24E3E" if j%3 else "#C84739")
        box((.036,.098,.867),(.698,x,.434),"#D24E3E" if j%3 else "#C84739")
    for s in (-1,1):
        box((.084,.084,.914),(s*.669,-.69,.457),white)
        for a,b,h,k in ((0,.492,1.649,1.379),(.492,.805,1.379,.819)):
            angle = math.degrees(math.atan2(h-k,b-a))
            length = math.hypot(b-a,h-k)
            box((length+.046,1.68,.091),(s*(a+b)/2,0,(h+k)/2),navy,(0,s*angle,0))
            beam((s*a,-.856,h),(s*b,-.856,k),.109,white)
            if s>0:
                for j in range(7):
                    box((length+.02,.035,.054),((a+b)/2+.031,(j-3)*.25,(h+k)/2+.042),
                        "#486283",(0,angle,0))
        box((.416,.056,.741),(s*.221,-.746,.379),"roof_red_dark")
        for j in (-1,1):
            beam((s*.221-.185,-.784,.055 if j>0 else .699),
                 (s*.221+.185,-.784,.699 if j>0 else .055),.048,white)
        box((.055,.078,.806),(s*.454,-.754,.405),white)
    box((.061,.064,.755),(0,-.774,.378),white)
    box((1.037,.11,.079),(0,-.751,.797),white)
    box((.453,.066,.378),(0,-.748,1.122),white)
    box((.364,.041,.296),(0,-.789,1.122),"roof_red_dark")
    for s in (-1,1):
        beam((s*.161,-.823,1.248),(0,-.823,.99),.032,white)
        box((.035,.028,.099),(s*.069,-.811,.404),"metal_dark")
    box((.022,.038,.298),(0,-.808,1.122),dark)
    box((.076,1.388,.115),(.69,0,.058),white)
    for y in (-.352,.352):
        window(.71,y,.506,.373,.292,True)
    for x,h in ((-.492,1.379),(.492,1.379),(0,1.649)):
        cyl(.067,.079,(x,-.875,h),white,8,(90,0,0))
        cyl(.026,.028,(x,-.917,h),slate,8,(90,0,0))
    for x in (-.561,.561):
        box((.032,.031,.667),(x,-.726,.367),"roof_red_dark")
    box((.079,.083,.847),(.682,.67,.425),white)
    barrel(-.71,-.86,.128)
    cyl(.074,1.732,(0,0,1.657),"metal_dark",8,(90,0,0))
    for y in (-.453,-.046):
        bale(.868,y,0)
    bale(.868,-.264,.216)
    for y,z in ((-.453,0),(-.264,.216)):
        for j in range(3):
            box((.132-.027*(j%2),.026,.023),(.872,y-.194,z+.063+.045*j),"roof_thatch")


generate("barn",barn,2,2500)

HUB = (0,-.70,1.85)


def windmill():
    def tier(r1,r2,z,h,color):
        cone(r1,r2,h,(0,.1,z+h/2),color,8,(0,0,22.5))

    tier(.675,.654,0,.13,slate)
    tier(.642,.593,.13,.334,stone)
    tier(.601,.431,.464,1.246,"plaster")
    tier(.622,.612,.407,.093,light)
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
        window(x,.1,z,.24,.308,True)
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
            box((.238,.048,.115),(r*math.sin(a)+t*math.cos(a),.1-r*math.cos(a)+t*math.sin(a),
                                   .201+j*.139),pale if i%2 else slate,(0,0,i*45))
    for x,y in ((.589,-.389),(.741,-.166)):
        ball(.143,(x,y,.161),"plaster_warm",2,(.89,.89,1.12))
        cone(.045,.08,.076,(x,y,.314),"roof_thatch",8)
        cyl(.071,.033,(x,y,.292),dark,8)
    for i in (-1,0,1):
        box((.068,.023,.435),(.085*i,-.589,.284),"#BB8546")
    shrub(.439,.66,.21)
    shrub(-.469,-.414,.187)
    cyl(.112,.35,(0,HUB[1]+.175,HUB[2]),dark,12,(90,0,0))


generate("windmill",windmill,2,2500)

def blades():
    for i in range(4):
        start = set(parts())
        box((.06,.055,.956),(0,0,.534),dark)
        for x in (.09,.259):
            box((.027,.036,.702),(x,0,.655),wood)
        for j in range(6):
            box((.291,.034,.029),(.126,-.013,.318+j*.134),light)
        for a,b,col in ((.324,.839,white),(.839,.914,"cloth_red"),(.914,.984,white)):
            box((.166,.022,b-a),(.174,-.037,(a+b)/2),col)
        for obj in set(parts())-start:
            angle = math.radians(i*90+32)
            x,y,z = obj.location
            obj.location = (x*math.cos(angle)+z*math.sin(angle),y,z*math.cos(angle)-x*math.sin(angle))
            obj.rotation_euler.y = angle
    cyl(.126,.074,(0,.004,0),wood,12,(90,0,0))
    cyl(.071,.026,(0,-.036,0),gold,10,(90,0,0))


if c.requested(["windmill_blades"]):
    c.reset_scene()
    blades()
    bpy.context.view_layer.update()
    for obj in parts():
        for v in obj.data.vertices:
            x,y,z = obj.matrix_world @ v.co
            assert math.hypot(x,z) <= 1.05 and abs(y) <= .05
    c.finish_model("windmill_blades",parts(),footprint=(2,2),max_tris=800,check_bounds=False)

if "--" in sys.argv and "mill_check" in sys.argv:
    c.reset_scene()
    blades()
    for obj in parts():
        obj.location += Vector(HUB)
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
    cone(.064,.084,.151,(x,y,z), "flower_yellow",4,(0,0,45))
    cyl(.077,.04,(x,y,z-.082),"metal_dark",8)
    cone(.113,.037,.07,(x,y,z+.102),"metal_dark",4,(0,0,45))
    ball(.035,(x,y,z+.144),gold)


def tavern():
    box((1.31,1.23,.122),(0,0,.061),slate)
    box((1.265,1.199,.537),(0,0,.387),"plaster_warm")
    box((1.568,1.406,.092),(0,0,.68),dark)
    box((1.49,1.37,.507),(0,0,.976),"plaster")
    c.gable_roof(1.49,1.37,.471,(0,0,1.229),"plaster","y")
    tiles(0,0,1.166,.903,1.668,.574,4,7,["roof_orange","#DF8434","#C57630","#E09947"])
    chimney(.399,.322,1.356,1.854)
    for x in (-.601,.016,.601):
        box((.078,.077,.642),(x,-.596,.321),dark)
        beam((x,-.582,.47),(x,-.706,.644),.054,wood)
    for y in (-.554,0,.558):
        box((.074,.08,.599),(.61,y,.333),dark)
        beam((.623,y,.477),(.761,y,.653),.062,wood)
    entrance(-.294,-.607,.076,.411,.545)
    box((.496,.256,.082),(-.294,-.741,.041),pale)
    window(.323,-.6,.417,.312,.26)
    for s in (-1,1):
        box((.117,.029,.197),(.323+s*.076,-.643,.417),"#FFBD57")
    for x in (-.596,.59):
        box((.106,.109,.152),(x,-.593,.076),stone)
    window(.632,.289,.37,.299,.28,True)
    for x in (-.712,-.236,.236,.712):
        box((.076,.072,.541),(x,-.679,.975),dark)
    for y in (-.225,.225,.656):
        box((.072,.076,.534),(.731,y,.974),dark)
    for i in (-1,0,1):
        window(i*.47,-.685,.973,.287,.297,flowers=i!=0)
        window(.745,i*.432,.966,.273,.308,True)
    box((1.504,.095,.079),(0,-.686,1.212),dark)
    box((.082,.088,.503),(0,-.69,1.455),dark)
    for s in (-1,1):
        beam((s*.195,-.692,1.212),(s*.413,-.692,1.444),.068,dark)
    for x in (-.473,.473):
        box((.069,.076,.194),(x,-.682,1.306),dark)
    for j in range(-2,3):
        cyl(.102,.056,(0,j*.309,1.793),"roof_red_dark",8,(90,0,0))
    box((1.577,1.417,.043),(0,0,.681),light)
    bench(.304,-.821)
    barrel(.829,.41,.148)
    barrel(.832,.112,.129)
    shrub(-.744,-.741,.176)
    box((.382,.056,.054),(.807,-.49,.671),dark)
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


generate("tavern",tavern,2,2500)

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
        for p in obj.data.polygons:
            p.material_index = min(len(profile)-1,1+p.index//8)

    bowl([(.484,0,slate),(.484,.072,slate),(.478,.169,stone),
          (.493,.229,pale),(.36,.229,"#E3DDCF"),(.36,.184,slate),(.124,.184,"water"),
          (.076,.389,stone),(.117,.425,gold),(.117,.47,pale),(.247,.598,stone),
          (.247,.66,pale),(.18,.66,"#E3DDCF"),(.18,.629,"water")])
    cone(.061,.028,.129,(0,0,.693),"water_light",6)
    ball(.052,(0,0,.797),"water")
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
            box((radius*2, width*.64, width*.78), (0, s*radius, z), light)
        beam((s*radius/3,-radius-.027,height*.3),(-s*radius/3,-radius-.027,height*.81),width*.59,wood)
    box((.129,.073,.055),(radius/3,-radius-.043,height*.8),"metal_dark")


def coop():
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
    window(-.105,.5,.444,.27,.26,True)
    box((.273,.409,.033),(-.465,-.054,.103),wood,(26,0,0))
    for i in range(4):
        box((.28,.037,.025),(-.465,.058-.08*i,.18-.039*i),light,(26,0,0))
    for i in range(3):
        ball(.058,(.35+.097*i,.65-.054*(i%2),.091),"flower_white",scale=(1,1,1.22))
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
generate("sheep_pen",lambda: paddock(False),3,1500,(-1.035,-1.035,1.035,.166))
generate("cow_pen",lambda: paddock(True),3,1500,(-.89,-.89,.89,.034))

def upgraded_home(grand):
    # Keep the original off-centre entrance, green shutters and round attic light.
    z = 1.48 if grand else 1.327
    trim = "#633C2D"
    box((1.57,1.412,.161),(0,0,.0805),slate)
    box((1.5,1.354,.61),(0,0,.439),stone if grand else "plaster_warm")
    box((1.67,1.5,.096),(0,0,.743),trim)
    box((1.6,1.44,z-.758),(0,0,(z+.758)/2),"plaster")
    c.gable_roof(1.6,1.44,.657,(0,0,z),"plaster","y")
    for x in (-.75,0,.75):
        box((.081,.08,z-.726),(x,-.719,(z+.726)/2),trim)
        box((.092,.09,.641),(x*.926,-.673,.42),trim)
    for y in (-.662,0,.662):
        box((.08,.083,z-.726),(.789,y,(z+.726)/2),trim)
        box((.086,.086,.644),(.735,y,.41),trim)
    for s in (-1,1):
        window(.381*s,-.723,(z+.8)/2,.332,.345,shutters="pine_light",flowers=True)
        window(.8,.327*s,(z+.8)/2,.326,.346,True,"pine_light",grand)
        window(.75,.327*s,.423,.302,.301,True)
        beam((s*.207,-.729,z),(s*.46,-.729,z+.238),.063,trim)
        if grand:
            for i in range(4):
                box((.204 if i%2 else .139,.161 if i%2 else .22,.137),
                    (s*.683,-.612,.223+i*.141),pale if i%2 else stone)
    window(.362,-.679,.432,.345,.315,shutters="pine_light")
    entrance(-.362,-.676,.092,.441,.577)
    box((.61,.352,.092),(-.362,-.849,.046),pale)
    box((1.63,.095,.079),(0,-.721,z),trim)
    box((.096,1.47,.079),(.785,0,z),trim)
    cyl(.147,.051,(0,-.743,z+.231),trim,8,(90,0,0))
    cyl(.104,.031,(0,-.776,z+.231),"glass",8,(90,0,0))
    for w,h in ((.207,.028),(.028,.207)):
        box((w,.032,h),(0,-.791,z+.231),trim)
    tiles(0,0,z-.038,.93,1.768,.747,5,8,["roof_red","#DB6845","#CA5037","#B94933"])
    chimney(.247 if grand else .387,.44,z+.254,z+.879)
    if grand:
        # Cross-gabled dormer facing the camera's right.
        box((.49,.536,.411),(.51,-.088,z+.326),"plaster")
        c.gable_roof(.49,.536,.208,(.51,-.088,z+.53),"plaster")
        window(.755,-.088,z+.397,.292,.271,True)
        for s in (-1,1):
            box((.589,.455,.067),(.557,-.088+s*.165,z+.645),"roof_red_dark",(-s*32,0,0))
            beam((.853,-.088,z+.76),(.853,-.088+s*.354,z+.534),.052,light)
            box((.062,.067,.624),(-.362+.294*s,-.949,.39),trim)
            box((.092,.093,.121),(-.362+.294*s,-.949,.135),pale)
        box((.802,.384,.08),(-.362,-.899,.733),"pine",(14,0,0))
        box((.822,.065,.073),(-.362,-1.077,.692),light)
        box((.05,.201,.05),(.041,-.768,.631),trim)
        lamp(.041,-.843,.488)
    shrub(.821,-.787,.151)
    shrub(-.795,-.762,.138)


generate("cottage_2",lambda: upgraded_home(False),2,2500)
generate("cottage_3",lambda: upgraded_home(True),2,2500)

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
