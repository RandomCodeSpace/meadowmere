"""The face of the game: proposals for the app icon, and the picture of the loading screen.

A stage for the game's own models (art/models), lit like the game at one hour of its day. Nothing is modelled here but
land, water and light.

    blender -b --factory-startup --python art/build_face.py -- icon_bay [splash_wide ...]    -> art/face/<name>.png
"""
import json
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Euler, Matrix, Vector

import common as c

OUT = os.path.join(c.ROOT, "art", "face")
PARTS = json.load(open(os.path.join(c.ROOT, "art", "parts.json")))
# What shines after dark: the lit colours of src/render/pack.ts.
WARM = ["#FFDE86", "#FFC35B", "#FFBD57", "#FFDC98", "#FFCF55", "#FFCE71", "#FFDC76", "#FFD46B", "#FFD65A", "#FFF0B8", "#FFD98A"]


def linear(h):
    return (*c.hex_rgb(h), 1)


def finish(material, glow=0., plum=None, shine=False):
    """The game multiplies the baked shade of a vertex into its colour; so does this. Lit panes shine."""
    nodes, links = material.node_tree.nodes, material.node_tree.links
    bsdf = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    base = tuple(bsdf.inputs["Base Color"].default_value)
    for n in nodes:  # the importer keeps the colour beside the shade it multiplies
        if n.type == "MIX":
            base = next((tuple(i.default_value) for i in n.inputs if i.type == "RGBA" and i.enabled and not i.is_linked), base)
    if plum and base[2] > base[1]*1.35 and base[0] > base[1]*1.1:  # the straw of the hall, in another plum of the same shades
        light = sum(base[:3])/3
        base = (*(v*(light/.19)**.8 for v in c.hex_rgb(plum)), 1)
    for link in list(bsdf.inputs["Base Color"].links):
        links.remove(link)
    shade = nodes.new("ShaderNodeVertexColor")
    mix = nodes.new("ShaderNodeMix")
    mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
    mix.inputs[0].default_value = 1
    mix.inputs[6].default_value = base
    links.new(shade.outputs["Color"], mix.inputs[7])
    links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = .85
    if shine or glow and any(max(abs(base[i]-linear(h)[i]) for i in range(3)) < .004 for h in WARM):
        bsdf.inputs["Emission Color"].default_value = linear("#FFB347")
        bsdf.inputs["Emission Strength"].default_value = glow


def put(name, at=(0, 0, 0), yaw=0., size=1., glow=0., plum=None, shine=()):
    """One of the game's models with its moving parts; `yaw` in degrees, front to -Y. `shine`: parts that are lit up."""
    m = Matrix.Translation(at) @ Matrix.Rotation(math.radians(yaw), 4, "Z") @ Matrix.Scale(size, 4)
    for key in [name, *(k for k in PARTS if k.startswith(name+"__"))]:
        known = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(c.MODELS_DIR, key+".glb"))
        x, y, z = PARTS[key]["offset"] if key in PARTS else (0, 0, 0)
        for o in set(bpy.data.objects)-known:
            if o.parent is None:
                o.matrix_world = m @ Matrix.Translation((x, -z, y)) @ o.matrix_world
            for s in o.material_slots:
                if not s.material.get("done"):
                    finish(s.material, glow, plum, key.rpartition("__")[2] in shine)
                    s.material["done"] = 1


def plain(name, color, rough=.9, glow=0.):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = linear(color)
    b.inputs["Roughness"].default_value = rough
    if glow:
        b.inputs["Emission Color"].default_value = linear(color)
        b.inputs["Emission Strength"].default_value = glow
    return m


def land(outline, height, colors, slope=.35, seed=3):
    """A piece of land with low-poly banks: outline (x, y) at the water, flat on top. colors: top, bank, beach."""
    rnd = random.Random(seed)
    n = len(outline)
    cx, cy = sum(p[0] for p in outline)/n, sum(p[1] for p in outline)/n
    rings = [(1.1, -.12), (1.0, .05), (1-slope*.45, height*.55), (1-slope, height)]
    verts, faces, mats = [], [], []
    for k, (r, z) in enumerate(rings):
        for x, y in outline:
            j = rnd.uniform(-.03, .03)
            verts.append((cx+(x-cx)*(r+j), cy+(y-cy)*(r+j), z+(rnd.uniform(-.03, .03) if 0 < k < 3 else 0)))
    for k in range(3):
        for i in range(n):
            faces.append((k*n+i, k*n+(i+1) % n, (k+1)*n+(i+1) % n, (k+1)*n+i))
            mats.append((2, 1, 0)[k])
    faces.append(tuple(3*n+i for i in range(n)))
    mats.append(0)
    me = bpy.data.meshes.new("land")
    me.from_pydata(verts, [], faces)
    o = bpy.data.objects.new("land", me)
    bpy.context.collection.objects.link(o)
    for i, col in enumerate(colors):
        me.materials.append(plain(f"land{i}", col))
    for p, i in zip(me.polygons, mats):
        p.material_index = i
    return o


def blob(cx, cy, rx, ry, n=18, seed=1, rough=.09):
    rnd = random.Random(seed)
    return [(cx+rx*(1+rnd.uniform(-rough, rough))*math.cos(i*math.tau/n), cy+ry*(1+rnd.uniform(-rough, rough))*math.sin(i*math.tau/n)) for i in range(n)]


def sea(color, rough=.12, size=900, waves=.035, near=110):
    """Calm water with low-poly facets where the eye can see them."""
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=190, y_subdivisions=190, size=near)
    o = bpy.context.object
    rnd = random.Random(5)
    for v in o.data.vertices:
        edge = max(0, 1-max(abs(v.co.x), abs(v.co.y))/(near/2))
        v.co.z += rnd.uniform(-1, 1)*waves*min(1, edge*2)
        v.co.x += rnd.uniform(-.1, .1)
    m = plain("sea", color, rough)
    m.node_tree.nodes["Principled BSDF"].inputs["Specular IOR Level"].default_value = .8
    o.data.materials.append(m)
    bpy.ops.mesh.primitive_plane_add(size=size, location=(0, 0, -.045))
    far = plain("far sea", color, .19)  # too far to see its waves, so it only spreads the light
    far.node_tree.nodes["Principled BSDF"].inputs["Specular IOR Level"].default_value = .8
    bpy.context.object.data.materials.append(far)


def disc(at, r, color, glow, face):
    """A sun or a moon: flat light that looks at the camera."""
    bpy.ops.mesh.primitive_circle_add(vertices=64, radius=r, fill_type="NGON", location=at)
    o = bpy.context.object
    o.rotation_euler = (Vector(face)-Vector(at)).to_track_quat("Z", "Y").to_euler()
    m = bpy.data.materials.new("disc")
    m.use_nodes = True
    n = m.node_tree.nodes
    n.clear()
    e, out = n.new("ShaderNodeEmission"), n.new("ShaderNodeOutputMaterial")
    e.inputs[0].default_value, e.inputs[1].default_value = linear(color), glow
    m.node_tree.links.new(e.outputs[0], out.inputs[0])
    o.data.materials.append(m)
    o.visible_shadow = False
    o.visible_glossy = False  # its path on the water comes from the sun's light
    return o


def sky(stops, light=1.):
    """A sky from the horizon up: (height of the look, 0 to 1, colour)."""
    w = bpy.data.worlds.new("sky")
    bpy.context.scene.world = w
    w.use_nodes = True
    n, l = w.node_tree.nodes, w.node_tree.links
    n.clear()
    at, split, ramp = n.new("ShaderNodeTexCoord"), n.new("ShaderNodeSeparateXYZ"), n.new("ShaderNodeValToRGB")
    bg, out = n.new("ShaderNodeBackground"), n.new("ShaderNodeOutputWorld")
    l.new(at.outputs["Generated"], split.inputs[0])
    l.new(split.outputs["Z"], ramp.inputs[0])
    l.new(ramp.outputs[0], bg.inputs[0])
    l.new(bg.outputs[0], out.inputs[0])
    bg.inputs[1].default_value = light
    e = ramp.color_ramp.elements
    e[0].position, e[0].color = stops[0][0], linear(stops[0][1])
    e[1].position, e[1].color = stops[-1][0], linear(stops[-1][1])
    for p, h in stops[1:-1]:
        e.new(p).color = linear(h)


def sun(way, color, power, soft=4):
    d = bpy.data.lights.new("sun", "SUN")
    d.energy, d.angle, d.color = power, math.radians(soft), c.hex_rgb(color)
    o = bpy.data.objects.new("sun", d)
    o.rotation_euler = Vector(way).to_track_quat("-Z", "Y").to_euler()
    bpy.context.collection.objects.link(o)


def beam(at, to, r0, r1, color, power):
    """A shaft of light in the air: brightest at the lamp, gone at its end."""
    at, to = Vector(at), Vector(to)
    long = (to-at).length
    shells = 16
    for k in [(i+1)/shells for i in range(shells)]:  # shells within each other make its heart brighter
        bpy.ops.mesh.primitive_cone_add(vertices=40, radius1=r0*k, radius2=r1*k, depth=long, end_fill_type="NOTHING", location=(at+to)/2)
        o = bpy.context.object
        o.rotation_euler = (to-at).to_track_quat("Z", "Y").to_euler()
        for p in o.data.polygons:
            p.use_smooth = True
        o.visible_shadow = False
        m = bpy.data.materials.new("beam")
        m.use_nodes = True
        n, l = m.node_tree.nodes, m.node_tree.links
        n.clear()
        pos, split, ramp = n.new("ShaderNodeTexCoord"), n.new("ShaderNodeSeparateXYZ"), n.new("ShaderNodeMapRange")
        glow, clear, mix, out = n.new("ShaderNodeEmission"), n.new("ShaderNodeBsdfTransparent"), n.new("ShaderNodeAddShader"), n.new("ShaderNodeOutputMaterial")
        l.new(pos.outputs["Generated"], split.inputs[0])
        l.new(split.outputs["Z"], ramp.inputs[0])
        ramp.inputs[3].default_value, ramp.inputs[4].default_value = power*3/shells, 0
        glow.inputs[0].default_value = linear(color)
        l.new(ramp.outputs[0], glow.inputs[1])
        l.new(glow.outputs[0], mix.inputs[0])
        l.new(clear.outputs[0], mix.inputs[1])
        l.new(mix.outputs[0], out.inputs[0])
        o.data.materials.append(m)


def lamp(at, color, power, r=.3):
    d = bpy.data.lights.new("lamp", "POINT")
    d.energy, d.color, d.shadow_soft_size = power, c.hex_rgb(color), r
    o = bpy.data.objects.new("lamp", d)
    o.location = at
    bpy.context.collection.objects.link(o)


def camera(at, to, lens=50, shift=(0, 0)):
    d = bpy.data.cameras.new("eye")
    d.lens, d.clip_end, d.shift_x, d.shift_y = lens, 1000, *shift
    o = bpy.data.objects.new("eye", d)
    o.location = at
    o.rotation_euler = (Vector(to)-Vector(at)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.collection.objects.link(o)
    bpy.context.scene.camera = o
    return o


GRASS, BANK, SAND = "#7DB24A", "#5F9440", "#F0DCA6"


# ---- The icons ------------------------------------------------------------------------------

HALL = "#8450A2"  # its straw, lighter and warmer than in the game, where it is seen from afar and never at 60 pixels


def icon_bay(lens=92, mid=(.05, 0, 1.5)):
    """The thatched hall on its own green point in the bay, the evening sun low beside it. The owner's choice."""
    eye = (.0, -13.5, 2.0)
    camera(eye, mid, lens)
    sky([(0, "#FFC27A"), (.06, "#FF9E6B"), (.16, "#E8708A"), (.34, "#8A5FA8"), (.7, "#4A4690")], 1.0)
    disc((7.6, 60, 5.7), 5.1, "#FFEBA0", 1.15, eye)
    sun((-.15, 1, -.5), "#FFD9B0", 4.4)
    sun((.8, .5, -.5), "#FFC0A0", 1.6)
    sun((-.11, -1, -.08), "#FFC98A", .16, 3)
    sea("#3F7FA6", .1)
    land(blob(0, .5, 3.0, 2.0, seed=4), .42, (GRASS, BANK, SAND))
    put("townhall_a1", (-.1, .5, .42), 24, 1.29, 6, HALL, ("door",))
    # Two windows in its front wall, lit like the door.
    front = Matrix.Translation((-.1, .5, .42)) @ Matrix.Rotation(math.radians(24), 4, "Z") @ Matrix.Scale(1.29, 4)
    for x in (-.82, .68):
        for size, y, color, glow in ((.36, -.215, "#6E4826", 0), (.26, -.245, "#FFC75A", 1.6)):
            o = c.box((size, .04, size*.86), (0, 0, 0))
            bpy.context.view_layer.update()
            o.matrix_world = front @ Matrix.Translation((x, y, .33)) @ o.matrix_world
            o.data.materials.append(plain("window", color, .9, glow))
    put("tree_pine", (-2.05, 1.4, .4), 0, 1.0)
    lamp((-.35, -2.0, 1.0), "#FFB35A", 60, .2)


def icon_mask():
    """The same from further away: Android cuts any shape out of it, but never the middle circle (0.8 of its width)."""
    icon_bay(64, (-.05, 0, 1.55))


def icon_light():
    """The lighthouse at dusk; its warm beam goes out over the sea."""
    eye = (0, -15, 1.7)
    camera(eye, (.25, 0, 2.9), 88)
    sky([(0, "#FFB98A"), (.05, "#E07E96"), (.13, "#6D5FAE"), (.3, "#2F4A90"), (.7, "#182A5C")], .95)
    sun((.75, 1, -.6), "#FFE0BE", 2.9)
    sun((-1, -.4, -.3), "#8E9CF0", 1.2)
    sea("#1F6A98", .1)
    land(blob(1.0, .5, 2.1, 1.6, seed=8), .5, ("#7DB24A", "#8C8679", "#A19B8D"), .4)
    put("lighthouse", (1.0, .5, .46), 20, 1.3, 5)
    x, y, z = lantern = (1.0, .5, .46+1.3*3.5)
    beam(lantern, (-8.5, -1.5, z+.8), .22, 2.1, "#FFCB66", .62)
    beam(lantern, (8, 5, z-.5), .22, 1.3, "#FFCB66", .5)
    lamp((x-.4, y-1.4, z-.3), "#FFC66A", 45, .2)


def icon_hall():
    """The plum towers of the hall over coral roofs, in the morning."""
    camera((8.6, -12.2, 5.6), (-.05, .2, 3.95), 110)
    sky([(0, "#6CC4EE"), (.5, "#6CC4EE"), (1, "#4FB4E4")], 1.0)
    sun((-.35, .75, -.8), "#FFE7C0", 3.4)
    put("townhall_a4", (-.4, 1.0, .0), 0, 1.3, 1)
    for name, x, y, z in (("cottage_a5_2", 1.35, -1.9, .35), ("cottage_a5", -1.05, -1.95, -.35), ("cottage_a5_3", 2.9, .1, .3), ("cottage_a5_3", 3.2, -2.6, .2), ("cottage_a5_2", -3.0, -1.4, .2)):
        put(name, (x, y, z), 0, 1.15, 1)


def bay(eye):
    """The village's bay at sunrise: the hall on its point, homes behind, mountains, and far out a lighthouse and a ship."""
    sky([(0, "#FFE3AE"), (.05, "#FFCFA0"), (.13, "#F9BBAE"), (.28, "#C3BCDD"), (.6, "#7FACE0")], 1.0)
    disc((22, 150, 13), 9, "#FFF6D0", 1.3, eye)
    sun((-.14, -1, -.13), "#FFD9A8", .16, 3)
    sun((.7, .75, -.6), "#FFE2B8", 3.2)
    sea("#4FA3C4", .16, 900, .03)
    # The village's side of the bay, and the cape with the lighthouse.
    land([(-34, -8), (-14, -9.5), (-9, -8), (-6.2, -5), (-4.6, -1.5), (-4.4, 2.5), (-6.5, 6.5), (-9, 11), (-14, 17), (-22, 22), (-40, 24)], .55, (GRASS, BANK, SAND), .09, 11)
    land(blob(19, 26, 5, 3.4, seed=9), .8, (GRASS, "#8C8679", "#A19B8D"), .35)
    put("lighthouse", (19, 26, .75), 20, 1.5, 4)
    put("townhall_a1", (-8.2, .4, .5), 34, 1.3, 4, HALL, ("door",))
    for name, x, y, a in (("cottage_a1", -12.5, 3.2, 30), ("cottage_a1_2", -10.8, 7.2, 20), ("cottage_a1_3", -16.5, 6.6, 40), ("cottage_a1", -15.2, 11, 20), ("cottage_a1_2", -14.6, -2.2, 45)):
        put(name, (x, y, .5), a, 1.1, 2)
    put("market_a1", (-12.2, -.8, .5), 40, 1.1, 2)
    for i, (x, y) in enumerate(((-18, 1), (-19.5, 4), (-20.5, 9), (-18.5, 13), (-21, -2), (-17.8, -4.6), (-24, 3), (-23, 12), (-12.2, 11.6), (-26, 7), (-7.6, 4.6))):
        put(("tree_oak", "tree_pine", "tree_birch")[i % 3], (x, y, .5), 47*i, 1.25)
    put("jetty_a1", (-4.4, -3.2, .1), 62, 1.2)
    put("ship_a2", (7.5, 21, .0), 200, 1.5, 2)
    put("rowing_boat", (-2.2, -5.4, .02), 35, 1.3)
    for x, y, r, h in ((-62, 120, 34, 21), (-34, 135, 26, 14), (-95, 118, 36, 25), (-8, 150, 24, 8)):
        rnd = random.Random(int(-x))
        bpy.ops.mesh.primitive_cone_add(vertices=11, radius1=r, radius2=0, depth=h, location=(x, y, h/2-.5))
        o = bpy.context.object
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.subdivide(number_cuts=3)
        bpy.ops.object.mode_set(mode="OBJECT")
        for v in o.data.vertices:
            if v.co.z > -h/2+.1:
                v.co += Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-.6, .6)))*h*.07
        for i, col in enumerate(("#8E93BE", "#F6EEF0")):
            o.data.materials.append(plain(f"peak{i}", col))
        for p in o.data.polygons:
            p.material_index = int(p.center.z > h*.12+rnd.uniform(-.05, .05)*h and h > 10)


def splash_wide():
    eye = (1.5, -30, 6.2)
    # The lower fifth lies behind the bar of the loading screen: nothing but water and grass there.
    camera(eye, (-1.6, 0, 2.7), 36)
    bay(eye)


def splash_upright():
    eye = (-3.0, -36, 7.4)
    camera(eye, (-6.9, 0, 6.2), 56)
    bay(eye)


SCENES = {"icon_bay": (icon_bay, 1024, 1024), "icon_mask": (icon_mask, 1024, 1024), "icon_light": (icon_light, 1024, 1024), "icon_hall": (icon_hall, 1024, 1024),
          "splash_wide": (splash_wide, 2556, 1179), "splash_upright": (splash_upright, 1179, 2556)}


def render(name, scale=1.):
    build, w, h = SCENES[name]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    build()
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.samples = 64
    s.cycles.use_denoising = True
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA", "HIP", "ONEAPI"):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
            if any(d.type == kind for d in prefs.devices):
                for d in prefs.devices:
                    d.use = d.type == kind
                s.cycles.device = "GPU"
                break
        except TypeError:
            continue
    s.view_settings.view_transform = "Standard"
    s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = w, h, round(100*scale)
    s.render.filepath = os.path.join(OUT, name+".png")
    s.render.image_settings.file_format = "PNG"
    s.render.image_settings.color_mode = "RGB"
    os.makedirs(OUT, exist_ok=True)
    bpy.ops.render.render(write_still=True)
    print("MODEL", name, s.cycles.device)


if __name__ == "__main__":
    asked = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else list(SCENES)
    small = [a for a in asked if a.startswith("scale=")]
    for name in [a for a in asked if a in SCENES] or SCENES:
        render(name, float(small[0][6:]) if small else 1.)
