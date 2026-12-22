"""Shared helpers for Meadowmere art scripts.

Run a model script headlessly from the project root:

    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
        --python art/<script>.py [-- name1 name2 ...]

Conventions (the game depends on these, do not change them):
  * Blender units: 1 unit = 1 map tile. Z is up.
  * A model sits centred on the origin, resting on the ground plane z = 0.
  * A model with footprint (w, h) tiles must fit inside x in [-w/2, w/2],
    y in [-h/2, h/2] (eaves may overhang by at most OVERHANG).
  * The camera looks from (+X, -Y, +Z). The front of a building (door) faces -Y,
    so the -Y face and the +X face are the two walls the player sees.
  * Workers use an adult citizen_body and citizen_head at the same origin.
    Sleeves belong to the body, hands to the head. Put tool_axe, tool_pickaxe,
    tool_shovel or tool_saw at the +X hand (.127, -.02, .146), i.e. (.127, .146, .02)
    in glTF. Rotate around local X at the grip (negative lifts the blade),
    or slide the saw along the facing direction. The tool origin is the
    grip, so its blade can extend below local zero. Attach carry_logs,
    carry_stone or wheelbarrow at the body origin. Apply the same world
    translation, facing and scale to the entire assembly.
  * Materials: plain Principled BSDF base colours only. No textures, no nodes
    beyond the default. Any number of materials per model is fine.
  * Output: art/models/<name>.glb, art/thumbs/<name>.png (256 px),
    art/previews/<name>.png (640 px), art/stats/<name>.json.
    The game does not load these files directly: the build packs every GLB into
    one models.bin and ships smaller copies of the thumbnails the menus show
    (see tools/assets.mjs).
"""
import json
import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODELS_DIR = os.path.join(ROOT, "art", "models")
THUMBS_DIR = os.path.join(ROOT, "art", "thumbs")
PREVIEW_DIR = os.path.join(ROOT, "art", "previews")
STATS_DIR = os.path.join(ROOT, "art", "stats")

OVERHANG = 0.12

# Shared palette (sRGB hex). Use these keys first so every model matches;
# pass a raw "#RRGGBB" to mat() when a model needs a colour that is not here.
PALETTE = {
    "plaster": "#F2E3C6", "plaster_warm": "#E8CFA0", "plaster_shadow": "#D9BD8C",
    "wood_light": "#C99A5B", "wood": "#A8743B", "wood_dark": "#6E4826",
    "stone": "#B8B2A6", "stone_dark": "#8C8679", "stone_light": "#D3CEC2",
    "brick": "#B5553C",
    "roof_red": "#C4553A", "roof_red_dark": "#9C3F2B", "roof_orange": "#D98A3D",
    "roof_blue": "#4F7CAC", "roof_thatch": "#D8B25A", "roof_thatch_dark": "#B8923F",
    "leaf": "#5FA53F", "leaf_dark": "#3F7D34", "leaf_light": "#8CC752",
    "pine": "#2F6B45", "pine_light": "#3F8456", "hedge": "#4E8F3A",
    "trunk": "#7A5433",
    "soil": "#7A5234", "soil_dark": "#5E3D26", "soil_light": "#93683F",
    "water": "#4FA9D9", "water_light": "#8FD0EE",
    "wheat": "#E6C24A", "wheat_green": "#A8C256", "sprout": "#7FC24E",
    "carrot": "#F08A2E", "carrot_leaf": "#57A843",
    "corn": "#F2D13C", "corn_leaf": "#6FAE3E",
    "pumpkin": "#E9762B", "pumpkin_dark": "#C95F1F", "vine": "#4F9440",
    "flower_pink": "#F27EA9", "flower_yellow": "#F7D154", "flower_white": "#FFF6E8",
    "flower_purple": "#A77BD6", "flower_red": "#E2504A",
    "cloth_red": "#D9534F", "cloth_white": "#F7F1E3", "cloth_blue": "#4A90C2",
    "cloth_green": "#6BAA4F", "cloth_yellow": "#F0C348",
    "skin": "#F2C6A0", "hair_brown": "#6B4226", "hair_dark": "#3B2A20",
    "metal": "#8E99A3", "metal_dark": "#5F6870", "gold": "#F2C14E",
    "glass": "#9FD3E6", "window_dark": "#3F5566", "door": "#7B4A2A",
    # mil_* only. After packing, red == 0 identifies team cloth (all other
    # colours have red > 0). Multiply the player's linear RGB by green /
    # hex_rgb("00B9A5")[1] to retain the original COLOR_0 occlusion.
    "team": "#00B9A5",
    "white": "#FFFFFF", "black": "#2B2622",
}

_mats = {}
_parts = {}


def _srgb_to_linear(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_rgb(h):
    """sRGB hex -> linear RGB tuple, which is what Blender materials expect."""
    h = h.lstrip("#")
    return tuple(_srgb_to_linear(int(h[i:i + 2], 16) / 255.0) for i in (0, 2, 4))


def mat(key, roughness=0.9):
    """Material by palette key or raw '#RRGGBB'. Cached, so reuse is free."""
    hexval = PALETTE.get(key, key)
    if not hexval.startswith("#"):
        raise KeyError(f"unknown palette key {key!r}")
    ident = f"{hexval.upper()}_{roughness}"
    m = _mats.get(ident)
    if m is not None and m.name in bpy.data.materials:
        return m
    rgb = hex_rgb(hexval)
    m = bpy.data.materials.new(key if key in PALETTE else hexval)
    m.diffuse_color = (*rgb, 1.0)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (*rgb, 1.0)
        bsdf.inputs["Roughness"].default_value = roughness
    _mats[ident] = m
    return m


def reset_scene():
    """Empty scene. Call once at the start of every model."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _mats.clear()
    _parts.clear()


def moving(name, pivot, axis, objects):
    """Mark complete objects before joining, so AO and thumbnails see the assembly."""
    _parts[name] = (pivot, axis)
    for obj in objects:
        group = obj.vertex_groups.new(name=name)
        group.add(range(len(obj.data.vertices)), 1.0, 'REPLACE')


def _export(obj, name):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.export_scene.gltf(filepath=os.path.join(MODELS_DIR, f"{name}.glb"),
                              export_format="GLB", use_selection=True, export_vertex_color="ACTIVE",
                              export_apply=True, export_yup=True)


def _export_parts(obj, name, tris):
    path = os.path.join(ROOT, "art", "parts.json")
    manifest = {}
    if os.path.exists(path):
        with open(path) as f:
            manifest = {k: v for k, v in json.load(f).items() if not k.startswith(name+"__")}

    # Blender Z-up to glTF Y-up. The pivot in part space is the origin.
    def yup(v):
        x, y, z = v
        return [round(a, 6) if a else 0 for a in (x, z, -y)]

    total = 0
    for part in [None, *sorted(_parts)]:
        key = name if part is None else name+"__"+part
        piece = obj.copy()
        piece.data = obj.data.copy()
        bpy.context.collection.objects.link(piece)
        bm = bmesh.new()
        bm.from_mesh(piece.data)
        groups = bm.verts.layers.deform.active
        index = obj.vertex_groups[part].index if part else None
        remove = [v for v in bm.verts if (index not in v[groups] if part else len(v[groups]) > 0)]
        bmesh.ops.delete(bm, geom=remove, context='VERTS')
        if part:
            pivot, axis = _parts[part]
            bmesh.ops.translate(bm, verts=bm.verts[:], vec=-Vector(pivot))
            manifest[key] = {"pivot": [0, 0, 0], "axis": yup(axis), "offset": yup(pivot)}
        bm.to_mesh(piece.data)
        bm.free()
        piece.data.calc_loop_triangles()
        assert len(piece.data.loop_triangles), key
        total += len(piece.data.loop_triangles)
        _export(piece, key)
        bpy.data.objects.remove(piece, do_unlink=True)
    assert total == tris, (name, total, tris)
    with open(path, "w") as f:
        f.write("{\n" + ",\n".join(f'  "{k}": {json.dumps(manifest[k])}' for k in sorted(manifest)) + "\n}\n")


def _assign(obj, material):
    if material is not None:
        obj.data.materials.append(mat(material) if isinstance(material, str) else material)
    return obj


def box(size, loc, material=None, rot=(0, 0, 0), name="box"):
    """Box with full dimensions `size` (x, y, z) centred at `loc`. rot in degrees."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc,
                                    rotation=tuple(math.radians(a) for a in rot))
    o = bpy.context.object
    o.name = name
    o.scale = size
    return _assign(o, material)


def cylinder(radius, depth, loc, material=None, verts=12, rot=(0, 0, 0), name="cyl"):
    """Cylinder along Z, centred at `loc`."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth,
                                        location=loc,
                                        rotation=tuple(math.radians(a) for a in rot))
    o = bpy.context.object
    o.name = name
    return _assign(o, material)


def cone(radius1, radius2, depth, loc, material=None, verts=12, rot=(0, 0, 0), name="cone"):
    """Cone / frustum along Z (radius1 at the bottom), centred at `loc`.
    verts=4 with rot z=45 gives a square pyramid aligned to the axes."""
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=radius1, radius2=radius2,
                                    depth=depth, location=loc,
                                    rotation=tuple(math.radians(a) for a in rot))
    o = bpy.context.object
    o.name = name
    return _assign(o, material)


def sphere(radius, loc, material=None, subdivisions=1, scale=(1, 1, 1), name="sphere"):
    """Low-poly icosphere."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdivisions, radius=radius,
                                          location=loc)
    o = bpy.context.object
    o.name = name
    o.scale = scale
    return _assign(o, material)


def mesh(verts, faces, material=None, loc=(0, 0, 0), name="mesh"):
    """Arbitrary mesh from vertex / face lists (faces wound counter-clockwise
    when seen from outside)."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
    me.update()
    o = bpy.data.objects.new(name, me)
    o.location = loc
    bpy.context.scene.collection.objects.link(o)
    return _assign(o, material)


def gable_roof(width, depth, height, loc, material=None, ridge_along="x", name="roof"):
    """Solid triangular-prism roof. `loc` is the centre of its base rectangle.
    ridge_along='x' puts the ridge parallel to X (gable ends face +/-X)."""
    w, d = width / 2.0, depth / 2.0
    if ridge_along == "x":
        verts = [(-w, -d, 0), (w, -d, 0), (w, d, 0), (-w, d, 0), (-w, 0, height), (w, 0, height)]
        faces = [(0, 1, 5, 4), (2, 3, 4, 5), (1, 2, 5), (3, 0, 4), (3, 2, 1, 0)]
    else:
        verts = [(-w, -d, 0), (w, -d, 0), (w, d, 0), (-w, d, 0), (0, -d, height), (0, d, height)]
        faces = [(1, 2, 5, 4), (3, 0, 4, 5), (0, 1, 4), (2, 3, 5), (3, 2, 1, 0)]
    return mesh(verts, faces, material, loc=loc, name=name)


def bevel(obj, width=0.02, segments=1):
    """Soften hard edges. Costs triangles, so use it on big silhouette pieces only."""
    mod = obj.modifiers.new("bevel", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    return obj


def shade_smooth(obj, smooth=True):
    for p in obj.data.polygons:
        p.use_smooth = smooth
    return obj


def _join(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    objs = [o for o in objs if o is not None and o.type == "MESH"]
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.convert(target="MESH")  # applies modifiers
    if len(objs) > 1:
        bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return o


def _camera_axes():
    forward = Vector((-1, 1, -1)).normalized()
    right = Vector((1, 1, 0)).normalized()
    up = right.cross(forward).normalized()
    return forward, right, up


def _setup_render(obj, pad=1.12):
    scene = bpy.context.scene
    for o in list(scene.objects):
        if o.type in {"CAMERA", "LIGHT"}:
            bpy.data.objects.remove(o, do_unlink=True)

    forward, right, up = _camera_axes()
    # Fit the visible silhouette. Projecting the bounding box leaves large
    # empty corners around a gable or a tree crown.
    points = [obj.matrix_world @ v.co for v in obj.data.vertices]
    xs = [p.dot(right) for p in points]
    ys = [p.dot(up) for p in points]
    centre = right * ((max(xs) + min(xs)) / 2) + up * ((max(ys) + min(ys)) / 2)
    span = max(max(xs) - min(xs), max(ys) - min(ys)) * pad

    cam_data = bpy.data.cameras.new("cam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = span
    cam_data.clip_end = 200
    cam = bpy.data.objects.new("cam", cam_data)
    cam.location = centre - forward * 40
    cam.rotation_euler = (math.radians(54.7356), 0, math.radians(45))
    scene.collection.objects.link(cam)
    scene.camera = cam

    # Same sun direction as the game: lights the -Y wall and the top,
    # leaves the +X wall in shade.
    sun_data = bpy.data.lights.new("sun", "SUN")
    sun_data.energy = 2.7
    sun_data.angle = math.radians(8)
    sun_data.color = (1.0, 0.95, 0.86)
    sun = bpy.data.objects.new("sun", sun_data)
    sun.rotation_euler = Vector((0.45, 0.55, -1.0)).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(sun)

    world = scene.world or bpy.data.worlds.new("world")
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.78, 0.86, 1.0, 1.0)
        bg.inputs[1].default_value = 0.72
    scene.world = world

    for engine in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
        try:
            scene.render.engine = engine
            break
        except TypeError:
            continue
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    try:
        scene.view_settings.view_transform = "Standard"
    except TypeError:
        pass


def _render(path, size, height=None):
    scene = bpy.context.scene
    scene.render.resolution_x = size
    scene.render.resolution_y = height or size
    scene.render.resolution_percentage = 100
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def _bake_ao(me, ground):
    """Cosine-weighted, short-range visibility. Share one value across sharp edges."""
    tree = BVHTree.FromPolygons([v.co for v in me.vertices], [p.vertices for p in me.polygons])
    rays = []
    for i in range(64):
        t = (i + .5) / 64
        a = i * 2.39996323
        rays.append(Vector((math.sqrt(t)*math.cos(a), math.sqrt(t)*math.sin(a), math.sqrt(1-t))))
    layer = me.color_attributes.new(name="AO", type="FLOAT_COLOR", domain="POINT")
    tint = me.attributes.get("Tint")
    for v in me.vertices:
        basis = v.normal.to_track_quat('Z', 'Y')
        origin = v.co + v.normal * .006
        blocked = 0
        for ray in rays:
            d = basis @ ray
            distance = tree.ray_cast(origin, d, .32)[3]
            if ground and d.z < 0:
                distance = min(distance or .32, max(0, -origin.z / d.z))
            if distance is not None:
                blocked += max(0, 1 - distance / .32)
        value = max(.55, 1 - .83 * blocked / len(rays))
        rgb = tint.data[v.index].vector if tint else None
        if rgb is not None and rgb.length_squared:
            layer.data[v.index].color = (*(value*rgb), 1)
        else:
            layer.data[v.index].color = (value, value, value, 1)


def _preview_ao(me):
    # The game does this multiplication itself. Only wire it up after export.
    for material in me.materials:
        nodes = material.node_tree.nodes
        links = material.node_tree.links
        base = nodes.get("Principled BSDF").inputs["Base Color"]
        ao = nodes.new("ShaderNodeVertexColor")
        ao.layer_name = "AO"
        mix = nodes.new("ShaderNodeMixRGB")
        mix.blend_type = "MULTIPLY"
        mix.inputs[0].default_value = 1
        mix.inputs[1].default_value = base.default_value
        links.new(ao.outputs[0], mix.inputs[2])
        links.new(mix.outputs[0], base)


def finish_model(name, objs, footprint=(1, 1), max_tris=5000, check_bounds=True, bake_ao=True, yard=None):
    """Join `objs` into one mesh, validate it, export the GLB and render previews.

    Returns a stats dict (also written to art/stats/<name>.json). `problems`
    lists every convention the model breaks; fix them and re-run.
    """
    for d in (MODELS_DIR, THUMBS_DIR, PREVIEW_DIR, STATS_DIR):
        os.makedirs(d, exist_ok=True)

    obj = _join(objs, name)
    me = obj.data
    me.calc_loop_triangles()
    tris = len(me.loop_triangles)

    xs = [v.co.x for v in me.vertices]
    ys = [v.co.y for v in me.vertices]
    zs = [v.co.z for v in me.vertices]
    bbox = {"min": [min(xs), min(ys), min(zs)], "max": [max(xs), max(ys), max(zs)]}

    problems = []
    w, h = footprint
    if check_bounds:
        if min(xs) < -w / 2 - OVERHANG or max(xs) > w / 2 + OVERHANG:
            problems.append(f"x extent {min(xs):.2f}..{max(xs):.2f} exceeds footprint width {w}")
        if min(ys) < -h / 2 - OVERHANG or max(ys) > h / 2 + OVERHANG:
            problems.append(f"y extent {min(ys):.2f}..{max(ys):.2f} exceeds footprint depth {h}")
        if min(zs) < -0.005:
            problems.append(f"geometry below ground: min z {min(zs):.3f}")
    if tris > max_tris:
        problems.append(f"{tris} triangles exceeds budget {max_tris}")
    if any(len(p.vertices) < 3 for p in me.polygons):
        problems.append("degenerate faces")
    if not me.materials:
        problems.append("no materials")

    if bake_ao:
        _bake_ao(me, True)
    if _parts:
        _export_parts(obj, name, tris)
    else:
        _export(obj, name)

    if bake_ao:
        _preview_ao(me)
    _setup_render(obj)
    _render(os.path.join(PREVIEW_DIR, f"{name}.png"), 640)
    # Add the rest of the scene only for the card, after model export.
    from build_tiles import surroundings
    extras = surroundings(name, w, yard)
    if extras:
        base = _join(extras, "surroundings")
        _bake_ao(base.data, True)
        _setup_render(_join([base, obj], "card"))
    _render(os.path.join(THUMBS_DIR, f"{name}.png"), 256)

    stats = {"name": name, "footprint": [w, h], "triangles": tris, "bbox": bbox,
             "materials": len(me.materials), "problems": problems}
    if yard is not None:
        stats["yard"] = yard
    with open(os.path.join(STATS_DIR, f"{name}.json"), "w") as f:
        json.dump(stats, f, indent=1)
    print(f"MODEL {name}: {tris} tris, height {max(zs):.2f}, "
          f"{'OK' if not problems else 'PROBLEMS: ' + '; '.join(problems)}")
    return stats


def preview_only(name, objs, size=640):
    """Render a combination (e.g. a crop on its field, body + head) for visual
    checking only: writes art/previews/<name>.png, exports nothing."""
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    obj = _join(objs, name)
    _setup_render(obj)
    path = os.path.join(PREVIEW_DIR, f"{name}.png")
    _render(path, size)
    print(f"PREVIEW {name}: {path}")
    return path


def requested(names):
    """Filter a list of model names by CLI args after `--` (all when none given)."""
    if "--" in sys.argv:
        wanted = sys.argv[sys.argv.index("--") + 1:]
        if wanted:
            return [n for n in names if n in wanted]
    return list(names)
