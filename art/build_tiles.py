"""Build menu pictures for terrain that has no model in the village.

Blender -b --factory-startup --python art/build_tiles.py
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as c


def tile(water):
    # A cut through the banks shows the depth of the channel.
    parts = []
    for side in (-1, 1):
        x = side*.78
        parts.append(c.bevel(c.box((.48, 2, .37), (x, 0, .185), "soil"), .055))
        parts.append(c.bevel(c.box((.53, 2.03, .17), (x, 0, .39), "leaf"), .049))
        for y in (-.61, .59):
            for i in range(3):
                parts.append(c.cone(.063, .009, .19+i*.07, (x+.075*(i-1), y, .54),
                                    "leaf_light" if i % 2 else "leaf_dark", 5, (0, 24*(i-1), 0)))
    if water:
        parts.append(c.box((1.12, 2, .29), (0, 0, .145), "#248BD3"))
        for x, y, length in ((.25, -.65, .42), (-.31, -.29, .25), (-.16, .38, .68), (.31, .51, .24)):
            parts.append(c.bevel(c.box((.066, length, .022), (x, y, .29), "#A2F3FA"), .01))
    else:
        parts.append(c.box((1.1, 2, .36), (0, 0, .18), "soil_light"))
        for i in range(4):
            for side in (-1, 1):
                x = side*.262 + .077*(-1)**i
                parts.append(c.bevel(c.box((.485, .476, .14), (x, i*.5-.75, .388),
                                           ("#E8B675", "#FAD497", "#DF9C56")[(i+side) % 3]), .055))
    return parts


def surroundings(name, width, yard):
    """Restore the ground, water and animals the game supplies separately."""
    caravan = re.match(r"caravan_stop_a([3-7])$", name)
    if caravan:
        # The caravan itself comes and goes in the game; the picture shows it at its stop, sized as the stop was.
        import build_ages_services as services
        b = services.b
        before = set(b.parts())
        services.CARAVANS[int(caravan[1])]()
        b.bpy.context.view_layer.update()
        new = [o for o in b.parts() if o not in before]
        for o in new:
            o.matrix_world = b.Matrix.Translation((0, 0, .012)) @ b.Matrix.Scale(.955, 4) @ o.matrix_world
        return new
    name = re.sub(r"_a[1-7]$", "", name)  # the looks of the seven ages stand in the same water
    if yard and name in ("coop", "cow_pen", "sheep_pen"):
        import build_nature as n
        animal, scale = {"coop": (n.chicken, 3), "cow_pen": (n.cow, 2.2),
                         "sheep_pen": (n.sheep, 3)}[name]
        x, y, right, back = yard
        parts = animal()
        for obj in parts:
            obj.scale *= scale
            obj.location *= scale
            obj.location.x += (x+right)/2
            obj.location.y += (y+back)/2
        parts.append(c.bevel(c.box((width-.15, width-.15, .16), (0, 0, -.08), "#8AC14C"), .05))
        return parts
    if name == "field":
        return [c.bevel(c.box((1.89, 1.89, .24), (0, 0, -.112), "#864329"), .04)]
    if name == "fish_pond":
        return [c.cylinder(.81, .12, (0, 0, .06), "#369DCF", 20)]
    if name == "jetty":
        return [c.bevel(c.box((1.67, 3, .14), (0, 0, -.065), "#329ECD"), .04),
                *(c.box((.071, .55, .018), (x, y, .008), "water_light")
                  for x, y in ((-.62, -.39), (.61, .62), (.689, -.64)))]
    return []


if __name__ == "__main__":
    for name in c.requested(["road", "canal"]):
        c.reset_scene()
        obj = c._join(tile(name == "canal"), name)
        c._bake_ao(obj.data, True)
        c._preview_ao(obj.data)
        c._setup_render(obj)
        c._render(os.path.join(c.THUMBS_DIR, name+".png"), 256)
