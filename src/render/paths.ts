// What the village's paths look like, painted by the ground's own fragment
// shader so that they cost no draw of their own. Each path tile knows which of
// its neighbours are paths (`pathCode`); from that the shader works out how far
// a point is from the edge (kerbs, rounded corners, grass creeping in) and from
// the middle line of the lane (ruts, rails, the white line, the line of light).
// A tile with no path beside it is a few stepping stones in the grass (`pathStones`).

import * as THREE from 'three';
import { BUILDINGS, MAP_H, MAP_W, PATH_COLORS, PATH_STYLES } from '../sim/defs';
import { tileIndex, type GameState } from '../sim/state';

/** Bits of a path code: the sides that go on as a path, the corners between them, and the sides the lane runs to. */
export const SIDE = { north: 1, east: 2, south: 4, west: 8 } as const;
export const DIAGONAL = { northEast: 16, southEast: 32, southWest: 64, northWest: 128 } as const;
/** The lane's bit for a side is the side's bit times this. */
export const LANE = 256;
/** Set on every path tile, so a path with no neighbours is not 0 (no path). */
export const PATH = 4096;
/** Set instead of it on the paved ground between buildings (see yards.ts), whose neighbours are read the same way. */
export const YARD = 8192;

/**
 * How the path tile (x, y) meets its neighbours. A lane (rails, a white line)
 * runs to a side only where the path is one tile wide there: a square paved two
 * tiles wide or more is one open floor.
 */
export function pathCode(isPath: (x: number, y: number) => boolean, x: number, y: number): number {
  const n = isPath(x, y - 1), e = isPath(x + 1, y), s = isPath(x, y + 1), w = isPath(x - 1, y);
  const ne = isPath(x + 1, y - 1), se = isPath(x + 1, y + 1), sw = isPath(x - 1, y + 1), nw = isPath(x - 1, y - 1);
  let code = PATH;
  if (n) code += SIDE.north;
  if (e) code += SIDE.east;
  if (s) code += SIDE.south;
  if (w) code += SIDE.west;
  if (ne) code += DIAGONAL.northEast;
  if (se) code += DIAGONAL.southEast;
  if (sw) code += DIAGONAL.southWest;
  if (nw) code += DIAGONAL.northWest;
  if (n && !((e && ne) || (w && nw))) code += SIDE.north * LANE;
  if (e && !((n && ne) || (s && se))) code += SIDE.east * LANE;
  if (s && !((e && se) || (w && sw))) code += SIDE.south * LANE;
  if (w && !((n && nw) || (s && sw))) code += SIDE.west * LANE;
  return code;
}

/** True where a path runs on the map, over a bridge or a canal too. */
export function pathAt(state: Pick<GameState, 'grid' | 'byId'>, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) return false;
  const id = state.grid[tileIndex(x, y)]!;
  const kind = id ? state.byId.get(id)?.kind : undefined;
  return kind === 'road' || (kind !== undefined && BUILDINGS[kind].onWater === 'bridge');
}

/** True for a path tile with no path beside it: a few stepping stones. */
export const pathAlone = (state: Pick<GameState, 'grid' | 'byId'>, x: number, y: number): boolean =>
  (pathCode((i, j) => pathAt(state, i, j), x, y) & 15) === 0;

/** Share of the bare earth about paths and buildings that is left from the Town on; the first two ages keep it all. */
const WORN_EARTH = { town: 0.74, later: 0.5 };

const color = new THREE.Color();
const vec = (hex: number): string => {
  color.setHex(hex);
  return `vec3(${color.r.toFixed(4)}, ${color.g.toFixed(4)}, ${color.b.toFixed(4)})`;
};
const LIGHT = PATH_STYLES.map((style) => vec(PATH_COLORS[style][0]));
const DARK = PATH_STYLES.map((style) => vec(PATH_COLORS[style][1]));

/**
 * `pathLook` paints one point of a path in style 0 to 6 (`PATH_STYLES`): its
 * colour, and in `a` how much of the point is path and how much is still grass.
 * `at` is the place on the map in tiles, `px` the size of a pixel there: small
 * things fade out before they get too small to draw. `glow` is light of its own.
 */
const PATH_GLSL = /* glsl */ `
float pathHash(vec2 p) {
  return fract(sin(dot(p, vec2(41.317, 27.163))) * 24634.6345);
}
/** Two distances joined with a soft corner. */
float pathJoin(float a, float b) {
  float h = max(0.22 - abs(a - b), 0.0) / 0.22;
  return min(a, b) - h * h * 0.055;
}
/** Stepping stones for a path tile that stands alone: six stones in the material of the age, laid a little differently on every tile, with the grass between them. */
vec4 pathStones(int style, vec2 at, float px, float fine, out float glow) {
  glow = 0.0;
  vec3 light = style == 0 ? ${LIGHT[0]} : style == 1 ? ${LIGHT[1]} : style == 2 ? ${LIGHT[2]} : style == 3 ? ${LIGHT[3]} : style == 4 ? ${LIGHT[4]} : style == 5 ? ${LIGHT[5]} : ${LIGHT[6]};
  vec3 dark = style == 0 ? ${DARK[0]} : style == 1 ? ${DARK[1]} : style == 2 ? ${DARK[2]} : style == 3 ? ${DARK[3]} : style == 4 ? ${DARK[4]} : style == 5 ? ${DARK[5]} : ${DARK[6]};
  vec2 tile = floor(at);
  vec2 c = fract(at) - 0.5;
  // Two ways across, so that neighbours at a corner do not repeat each other.
  if (pathHash(tile) > 0.5) c = vec2(-c.y, c.x);
  // Round field stones first; bricks and slabs are cut square.
  float square = style < 3 ? 0.0 : style == 5 ? 0.45 : 0.8;
  float best = -1.0;
  float pick = 0.0;
  for (int i = 0; i < 6; i++) {
    float k = float(i);
    vec2 spot = vec2(mod(k, 2.0) * 0.36 - 0.18, floor(k * 0.5) * 0.31 - 0.31) + vec2(0.0, mod(k, 2.0) * 0.1 - 0.05);
    float one = pathHash(tile + k * 3.7);
    float two = pathHash(tile.yx + k * 5.3);
    vec2 d = c - spot - (vec2(one, two) - 0.5) * 0.07;
    float turn = (one - 0.5) * 0.7;
    d = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * d * vec2(0.9 + 0.25 * two, 1.0 + 0.2 * one);
    float far = mix(length(d), max(abs(d.x), abs(d.y)) * 1.08, square) + fine * (style < 3 ? 0.05 : 0.0);
    float within = 0.125 + 0.02 * two - far;
    if (within > best) { best = within; pick = one; }
  }
  vec3 col = mix(dark, light, 0.3 + 0.7 * pick) * (1.0 + 0.1 * smoothstep(0.0, 0.06, best) + fine * 0.5);
  float stone = smoothstep(-px, px, best);
  if (style == 6) {
    glow = (1.0 - smoothstep(0.012, 0.02 + px, abs(best - 0.03))) * stone;
    col = mix(col, ${vec(0x6ff0f2)}, glow);
  }
  // Each presses a dark edge into the grass.
  float edge = 0.34 * (1.0 - smoothstep(0.0, 0.05, -best));
  return vec4(mix(dark * 0.35, col, stone), max(stone, edge));
}
/** How far inside the paving a point of its tile is (\`c\` from the middle), with round corners where it turns away; \`side\` the distance to its edges alone. */
float pathInside(int code, vec2 c, out vec2 side) {
  bool n = (code & 1) != 0, e = (code & 2) != 0, s = (code & 4) != 0, w = (code & 8) != 0;
  side = vec2(min(e ? 1.0 : 0.5 - c.x, w ? 1.0 : 0.5 + c.x), min(n ? 1.0 : 0.5 + c.y, s ? 1.0 : 0.5 - c.y));
  float inside = min(side.x, side.y);
  vec2 q = vec2(c.x < 0.0 ? (w ? -1.0 : -c.x) : (e ? -1.0 : c.x), c.y < 0.0 ? (n ? -1.0 : -c.y) : (s ? -1.0 : c.y)) - 0.12;
  if (q.x > 0.0 && q.y > 0.0) inside = min(inside, 0.38 - length(q));
  // The corner of a lawn that a turn or a crossing goes round.
  if (n && e && (code & 16) == 0) inside = min(inside, length(c - vec2(0.5, -0.5)));
  if (s && e && (code & 32) == 0) inside = min(inside, length(c - vec2(0.5, 0.5)));
  if (s && w && (code & 64) == 0) inside = min(inside, length(c - vec2(-0.5, 0.5)));
  if (n && w && (code & 128) == 0) inside = min(inside, length(c - vec2(-0.5, -0.5)));
  return inside;
}
/**
 * The ground between houses that stand close (yards.ts): flagstones with soot in the joints, then large slabs, then gravel with
 * planted strips, then pale stone. Calmer than the streets beside it, so that these still show. Ages before Steam Town have none.
 */
vec4 yardLook(int style, int code, vec2 at, float px, float fine) {
  if (style < 3) return vec4(0.0);
  vec2 side;
  float inside = pathInside(code, fract(at) - 0.5, side);
  float small = 1.0 - smoothstep(0.035, 0.1, px);
  float cover = smoothstep(-0.03, 0.05, inside - 0.07 + fine * 0.16);
  vec3 col;
  if (style == 5) {
    col = mix(${vec(0xb9ad8c)}, ${vec(0xd6cbab)}, clamp(0.5 + fine * 1.6, 0.0, 1.0));
    vec2 g = at * 9.0;
    float grit = pathHash(floor(g));
    col *= 1.0 + small * (grit - 0.5) * 0.2;
    // Every other tile has a strip of grass, which is the meadow showing through.
    float strip = abs(fract(at.x * 0.5) - 0.5) * 2.0;
    cover *= 1.0 - 0.9 * (1.0 - smoothstep(0.2, 0.26, strip + fine * 0.12));
  } else {
    vec3 light = style == 3 ? ${vec(0xa79f94)} : style == 4 ? ${vec(0xd0c8b6)} : ${vec(0xe4e2d8)};
    vec3 dark = style == 3 ? ${vec(0x857d75)} : style == 4 ? ${vec(0xb9b09d)} : ${vec(0xcfd2cc)};
    vec2 size = style == 3 ? vec2(2.0, 3.0) : style == 4 ? vec2(2.0) : vec2(1.0);
    vec2 slab = at * size;
    if (style == 3) slab.x += 0.5 * mod(floor(slab.y), 2.0);
    float pick = pathHash(floor(slab));
    vec2 f = (0.5 - abs(fract(slab) - 0.5)) / size;
    col = mix(dark, light, clamp(pick * 0.7 + 0.15 + fine * 0.8, 0.0, 1.0));
    col = mix(col, dark * (style == 3 ? 0.68 : 0.84), 0.8 * small * (1.0 - smoothstep(0.012, 0.022 + px, min(f.x, f.y))));
  }
  return vec4(col, cover);
}
vec4 pathLook(int style, int code, vec2 at, float px, float fine, out float glow) {
  if ((code & 15) == 0) return pathStones(style, at, px, fine, glow);
  glow = 0.0;
  vec2 c = fract(at) - 0.5;
  vec2 side;
  float inside = pathInside(code, c, side);

  // How far it is from the middle line of the lane, and how far along (0 to 1 through a tile).
  int lane = (code >> 8) & 15;
  int arms = (lane & 1) + ((lane >> 1) & 1) + ((lane >> 2) & 1) + ((lane >> 3) & 1);
  float mid = 1.0;
  float along = 0.0;
  if (arms == 2 && lane != 5 && lane != 10) {
    // A turn is a quarter of a circle about the inner corner.
    vec2 r = c - vec2((lane & 2) != 0 ? 0.5 : -0.5, (lane & 4) != 0 ? 0.5 : -0.5);
    mid = abs(length(r) - 0.5);
    along = atan(abs(r.y), abs(r.x)) / 1.5707963;
  } else if (arms > 0) {
    if ((lane & 1) != 0) mid = pathJoin(mid, c.y < 0.0 ? abs(c.x) : length(c));
    if ((lane & 2) != 0) mid = pathJoin(mid, c.x > 0.0 ? abs(c.y) : length(c));
    if ((lane & 4) != 0) mid = pathJoin(mid, c.y > 0.0 ? abs(c.x) : length(c));
    if ((lane & 8) != 0) mid = pathJoin(mid, c.x < 0.0 ? abs(c.y) : length(c));
    if (arms == 2) mid = lane == 5 ? abs(c.x) : abs(c.y);
    along = (lane & 5) != 0 ? c.y + 0.5 : c.x + 0.5;
  }

  vec3 col;
  vec3 light;
  vec3 dark;
  float small = 1.0 - smoothstep(0.035, 0.1, px);
  float cover = smoothstep(-px, px, inside - 0.03);
  if (style <= 1) {
    // Earth and gravel: a soft edge, two worn ruts, and grit.
    light = style == 0 ? ${LIGHT[0]} : ${LIGHT[1]};
    dark = style == 0 ? ${DARK[0]} : ${DARK[1]};
    col = mix(dark, light, clamp(0.55 + fine * 2.2, 0.0, 1.0));
    col *= 1.0 - (style == 0 ? 0.17 : 0.09) * exp(-pow((mid - 0.17) / 0.065, 2.0));
    vec2 g = at * (style == 0 ? 6.0 : 11.0);
    vec2 cell = floor(g);
    float pick = pathHash(cell);
    vec2 off = vec2(pick, pathHash(cell + 7.3)) * 0.4 - 0.2;
    float stone = 1.0 - smoothstep(0.2, 0.32, length(fract(g) - 0.5 - off));
    if (style == 0) col = mix(col, light * 1.12, small * stone * step(0.86, pick) * 0.8);
    else col *= 1.0 + small * stone * (pick - 0.45) * 0.42;
    cover = smoothstep(-0.05, 0.05, inside - 0.07 + fine * 0.22);
  } else if (style == 2) {
    // Cobbles: rows of round stones, every other row shifted by half a stone.
    light = ${LIGHT[2]};
    dark = ${DARK[2]};
    vec2 g = at * 5.0;
    g.x += 0.5 * mod(floor(g.y), 2.0);
    vec2 f = fract(g) - 0.5;
    float pick = pathHash(floor(g));
    float stone = 1.0 - smoothstep(0.36, 0.5, length(f * vec2(0.96, 1.04)));
    vec3 one = mix(dark, light, pick) * (1.0 - (f.x + f.y) * 0.22);
    col = mix(mix(dark, light, 0.4), mix(dark * 0.62, one, stone), small);
  } else if (style == 3) {
    // Brick setts in running bond, and two rails sunk between them.
    light = ${LIGHT[3]};
    dark = ${DARK[3]};
    vec2 g = at * vec2(4.0, 8.0);
    g.x += 0.5 * mod(floor(g.y), 2.0);
    vec2 f = abs(fract(g) - 0.5);
    float joint = max(smoothstep(0.42, 0.48, f.x), smoothstep(0.36, 0.46, f.y));
    vec3 one = mix(dark, light, pathHash(floor(g)));
    col = mix(mix(dark, light, 0.45), mix(one, dark * 0.66, joint), small);
    float rail = abs(mid - 0.17);
    if (arms == 1 && dot(c, vec2((lane & 2) != 0 ? 1.0 : (lane & 8) != 0 ? -1.0 : 0.0, (lane & 4) != 0 ? 1.0 : (lane & 1) != 0 ? -1.0 : 0.0)) < 0.0) rail = 1.0;
    col = mix(col, dark * 0.42, 0.85 * (1.0 - smoothstep(0.03, 0.045 + px, rail)));
    col = mix(col, ${vec(0xd3dce2)}, 1.0 - smoothstep(0.016, 0.022 + px * 0.6, rail));
  } else if (style == 4) {
    // A smooth street with a broken white line.
    light = ${LIGHT[4]};
    dark = ${DARK[4]};
    col = mix(dark, light, clamp(0.5 + fine * 1.2, 0.0, 1.0));
    float dash = 1.0 - smoothstep(0.26 - px * 2.0, 0.26 + px * 2.0, abs(fract(along * 2.0) - 0.5));
    if (arms > 0 && arms < 3) col = mix(col, ${vec(0xfffaf0)}, dash * (1.0 - smoothstep(0.026, 0.03 + px, mid)));
  } else if (style == 5) {
    // Slabs of pale stone, laid in bond, with grass in the joints.
    light = ${LIGHT[5]};
    dark = ${DARK[5]};
    vec2 slab = at * vec2(1.5, 3.0);
    slab.x += 0.5 * mod(floor(slab.y), 2.0);
    float pick = fract(sin(dot(floor(slab), vec2(12.9898, 78.233))) * 43758.5453);
    vec2 f = (0.5 - abs(fract(slab) - 0.5)) / vec2(1.5, 3.0);
    col = mix(dark, light, clamp(pick + fine * 0.8, 0.0, 1.0));
    cover *= 1.0 - 0.85 * small * (1.0 - smoothstep(0.016, 0.026 + px, min(f.x, f.y)));
  } else {
    // A white strip with a line of light.
    light = ${LIGHT[6]};
    dark = ${DARK[6]};
    vec2 f = abs(fract(at) - 0.5);
    col = mix(light, dark, 0.7 * small * smoothstep(0.475, 0.495, max(f.x, f.y)));
    float line = 1.0 - smoothstep(0.03, 0.036 + px, mid);
    col = mix(col, ${vec(0x6ff0f2)}, max(line, 0.35 * exp(-mid * mid / 0.012)));
    glow = line;
  }
  // From cobbles on, a kerb runs along the edge.
  if (style >= 2) {
    vec3 kerb = style == 2 ? ${vec(0xd9d1c1)} : style == 3 ? ${vec(0xe3d8c4)} : style == 4 ? ${vec(0xe9e4d6)} : style == 5 ? ${vec(0xe0dbcb)} : ${vec(0xbfd3dc)};
    float wide = style == 5 ? 0.075 : 0.1;
    float edge = 1.0 - smoothstep(wide - px, wide + px, inside);
    // Stones of the kerb, a quarter of a tile long.
    vec2 joints = abs(fract(at * 4.0) - 0.5);
    float joint = style <= 4 ? small * smoothstep(0.44, 0.49, side.x < side.y ? joints.y : joints.x) : 0.0;
    col = mix(col, kerb * (1.0 - 0.28 * joint), edge);
    col *= 1.0 - 0.2 * (1.0 - edge) * (1.0 - smoothstep(wide, wide + 0.06, inside));
  }
  return vec4(col, cover);
}
`;

/**
 * How a ground shader paints the paths. It needs nothing of the ground but its
 * colour, so any ground can call these. `ages` holds the path style now and the
 * one before (0 to 6); `wave` is the era that spreads from the town hall: its
 * middle, how far it has come (below 0: none) and how soft its front is.
 */
export const PATH_PAINT_GLSL = /* glsl */ `
${PATH_GLSL}
/** How much of the era before still shows at \`at\`: 0 where the new one has come. */
float eraBefore(vec2 at, vec4 wave) {
  return wave.z < 0.0 ? 0.0 : smoothstep(wave.z - wave.w, wave.z + wave.w, length(at - wave.xy));
}
/** How much the ground is trodden bare in an age: well-kept streets leave only a thin edge of earth. */
float ageWear(float age) {
  return age < 1.5 ? 1.0 : age < 2.5 ? ${WORN_EARTH.town.toFixed(2)} : ${WORN_EARTH.later.toFixed(2)};
}
float groundWear(float worn, vec2 at, vec2 ages, vec4 wave) {
  return worn * mix(ageWear(ages.x), ageWear(ages.y), eraBefore(at, wave));
}
/**
 * The colour of a point of the ground with its path on it. \`ground\`: the colour
 * under the path; \`code\`: how the tile meets its neighbours (0: no path here);
 * \`px\`: the size of a pixel in tiles; \`fine\`: small noise about 0.
 */
vec3 paintPath(vec3 ground, int code, vec2 at, float px, float fine, vec2 ages, vec4 wave, out float glow) {
  glow = 0.0;
  if (code == 0) return ground;
  bool yard = code >= ${YARD};
  vec4 look = yard ? yardLook(int(ages.x + 0.5), code, at, px, fine) : pathLook(int(ages.x + 0.5), code, at, px, fine, glow);
  if (wave.z >= 0.0) {
    float oldGlow = 0.0;
    vec4 old = yard ? yardLook(int(ages.y + 0.5), code, at, px, fine) : pathLook(int(ages.y + 0.5), code, at, px, fine, oldGlow);
    float before = eraBefore(at, wave);
    look = mix(look, old, before);
    glow = mix(glow, oldGlow, before);
    look.rgb += vec3(0.26, 0.21, 0.1) * exp(-pow((length(at - wave.xy) - wave.z) / max(0.35, wave.w), 2.0));
  }
  return mix(ground, look.rgb, look.a);
}
`;

/** The line of light in the last age's paths, after dark. */
export const PATH_LIGHT = /* glsl */ `
  totalEmissiveRadiance += pathGlow * vec3(0.16, 0.87, 0.9) * uWindowGlow.r;
`;
