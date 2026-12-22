// The model pack: every model in one small binary file, made at build time by
// tools/assets.mjs from the Blender GLBs in art/models. This file only reads it,
// and uses no three.js so the tests can check it directly.
//
// Every model is a plain triangle list (three vertices per triangle), as the
// renderer draws it. Each vertex is a position, a normal and a colour, and
// each of the three is stored once per model in a table of distinct values;
// the vertices only point into those tables. Layout (little-endian), shipped
// gzipped:
//
//   "MMPK", u16 version, u16 model count, u32 byte length of the JSON table,
//   the JSON table (one PackEntry per model), then per model, in table order:
//     positions  p entries, x y z each 16 bits spread across the model's box,
//                stored as the difference from the previous entry
//     normals    n entries, two 16-bit numbers each (octahedral encoding)
//     colours    c entries, r g b each one byte, sRGB-encoded so dark tones
//                keep fine steps (the game works in linear colour)
//     then three index lists of v entries, pointing into the position, normal
//     and colour tables
//   A model's table entry may list `lit`: the colour-table entries of its window
//   panes and lamp glass, which glow after dark (see LIT_COLORS); and `roof`:
//   those of its roof, which the game paints in the building's family colour
//   (see ROOF_COLORS).
//   Every 16-bit list is stored as all its low bytes followed by all its high
//   bytes, and an index is stored as (next unseen entry - index), so a vertex
//   that brings a new value is 0 and one that reuses a recent value is small.
//   Both make the bytes repeat, which is what gzip compresses.

// Node runs this file directly in the build tool, so the import names the file in full.
import {
  ANIMAL_VARIANTS, BOUNDARY_CORNERS, BUILDINGS, FAR_MODELS, CITIZEN_BODIES, CITIZEN_CHILD_BODY, CITIZEN_CHILD_HEAD, CITIZEN_HEADS,
  CITIZEN_JOB_HEADS, CROP_ORDER, ERA_LOOKS, MODEL_VARIANTS, STAND_INS,
  type BuildingKind, type EraStyle,
} from '../sim/defs.ts';

export const PACK_MAGIC = 0x4b504d4d; // "MMPK"
export const PACK_VERSION = 1;

export const EXTRA_MODELS = [
  'sprout', 'citizen_body', 'citizen_head',
  // The merchant's wagon and the crates of goods by it and by the markets.
  'merchant_wagon', 'produce_crate_wheat', 'produce_crate_eggs', 'produce_crate_wool',
  // Pond life and pets (src/render/life.ts).
  'duck', 'lily_pads', 'reeds', 'river_reeds', 'river_rocks', 'dog', 'cat',
  'swallow', 'pond_fish', 'rowing_boat', 'swimmer', 'floating_lantern',
  'construction_frame',
  'woodcutter_lodge', 'woodcutter_lodge_far', 'sawmill', 'sawmill_far',
  'stonecutter_yard', 'stonecutter_yard_far', 'timber_store', 'timber_store_far',
  'tree_stump', 'tree_stump_pine', 'tree_stump_birch', 'felled_log', 'sapling',
  'rock_chipped', 'rock_chipped_2', 'rock_chipped_3', 'rubble',
  'carry_logs', 'carry_stone', 'wheelbarrow', 'tool_axe', 'tool_pickaxe', 'tool_saw',
  'tool_shovel', 'dirt_mound', 'dirt_mound_2', 'ditch_stakes', 'ditch', 'ditch_corner',
  // The signpost on wild land that can be bought.
  'land_sign',
  // Scenery beyond the valley.
  'border_ridge', 'border_ridge_2', 'border_mountain', 'border_mountain_2', 'border_cliff',
  'far_farmland', 'far_farmland_2', 'far_farmhouse', 'road_sign_west', 'forest_clump', 'forest_clump_2',
] as const;

/**
 * Material colours (sRGB, as the art scripts write them) of the window panes
 * and lamp glass the art paints lit: the game makes them glow after dark.
 */
export const LIT_COLORS: readonly number[] = [
  0xffde86, 0xffc35b, // window panes, front and side (art/build_buildings.py `window`)
  0xffbd57, // the tavern's lit sign
  0xffdc98, 0xffcf55, // the cottage's fanlight and round gable window
  0xffce71, // the bakery's shop window
  0xffdc76, 0xffd46b, // lamp post and lantern post glass
];

/**
 * Material colours (sRGB, as the art scripts write them) of each building's
 * roof as the art first made it: the shingles, thatch, slates or awning
 * cloth seen from above. The game paints them in the colour of the building's
 * family (FAMILY_COLORS in defs.ts) so a roof says what a building is for.
 * Only the roof of the model of that kind (and of its era looks) is marked;
 * the same colour elsewhere, or on another kind, is left alone.
 */
export const ROOF_COLORS: Partial<Record<BuildingKind, readonly number[]>> = {
  townhall: [0x4f7cac, 0x5d91bd, 0x5787b6, 0x416da2],
  townhall_2: [0x4f7cac, 0x416998, 0x5c91c0, 0x4879a9],
  townhall_3: [0x4f7cac, 0x416998, 0x5c91c0, 0x4879a9],
  townhall_4: [0x324e72, 0x4f7cac],
  townhall_5: [0x58aba1, 0x318683],
  cottage: [0xa5352a, 0xf27c45, 0xcb4730, 0xe35c35],
  cottage_2: [0xac352d, 0xed7949, 0xdd5234, 0xba392f],
  cottage_3: [0xac352d, 0xed7949, 0xdd5234, 0xba392f],
  barn: [0x324e72, 0x486283],
  barn_2: [0x324e72, 0x4f7cac, 0xc4553a],
  windmill: [0x9c3f2b, 0xc4553a, 0xdb6742],
  coop: [0x324e72, 0x4f7cac],
  coop_2: [0x324e72, 0x4f7cac],
  sheep_pen: [0xd8b25a, 0xe6c24a, 0xb8923f],
  cow_pen: [0xc4553a, 0xdc6841],
  well: [0xe07944, 0xc4553a, 0xc34d32, 0x9c3f2b],
  well_2: [0xd96737, 0xc4553a, 0x9c3f2b],
  market: [0xd9534f, 0x4a90c2],
  market_2: [0x2f6b45, 0x3b815e, 0x499878, 0x377664],
  tavern: [0xd98a3d, 0xdf8434, 0xc57630, 0xe09947],
  tavern_2: [0xd98a3d, 0xc46a34, 0xdb8d3f, 0xdf7f37],
  workshop: [0x2f6b45, 0x417e67, 0x4a926e, 0x40745b],
  workshop_2: [0x2f6b45, 0x417e67, 0x4a926e, 0x40745b, 0x346d58],
  bakery: [0xc4553a, 0xcb5534, 0xd86a41, 0x9c3f2b],
  bakery_2: [0xc4553a, 0xcb5534, 0xd86a41, 0x9c3f2b],
  school: [0x324e72, 0x496687, 0x44577a, 0x425b7d],
  clock_tower: [0x318683],
  forager_hut: [0xaa5130, 0xbb6536, 0x91482c, 0xc77539],
  caravan_stop: [0xa3322f, 0xbc4135],
  duck_house: [0xc4553a, 0xe67942, 0xd66239],
  basket_weaver: [0xc68b36, 0xd8b25a, 0xe8be60],
  boathouse: [0x27777c, 0x33898c, 0x3b9593, 0x236267],
  water_mill: [0x993f30, 0xc35432, 0xd7693b, 0xb9472d],
};

/** The roof colours of the eras' looks (`<model>_<style>`), the same for every kind (art/build_buildings.py `ROOFS`). */
export const ERA_ROOF_COLORS: Partial<Record<EraStyle, readonly number[]>> = {
  timber: [0x824528, 0xe6a754, 0xc27c39, 0xd28b46],
  stone: [0x293f5b, 0x597b99, 0x456180, 0x698da7],
  brick: [0x822e32, 0xdd5934, 0xa93629, 0xf47745],
};

// Each look-alike shares its building's plain and era roof palettes.
const eraModels = new Map<string, BuildingKind>();
for (const kind of Object.keys(ERA_LOOKS) as BuildingKind[]) {
  for (const model of MODEL_VARIANTS[kind] ?? [kind]) eraModels.set(model, kind);
}

/**
 * The building kind a model draws and the era look it is in (`cottage_2_stone`
 * is a `cottage_2` in stone), or null for a model that is no building of its
 * own (a moving part, a crop, a tree).
 */
export function modelKind(name: string): { kind: BuildingKind; style: EraStyle | null } | null {
  if (name.includes('__')) return null;
  if (Object.hasOwn(BUILDINGS, name)) return { kind: name as BuildingKind, style: null };
  const variant = eraModels.get(name);
  if (variant) return { kind: variant, style: null };
  const cut = name.lastIndexOf('_');
  const kind = eraModels.get(name.slice(0, cut));
  const style = name.slice(cut + 1) as EraStyle;
  return kind && ERA_LOOKS[kind]?.includes(style) ? { kind, style } : null;
}

/** The roof colours the packer marks in a model (see ROOF_COLORS): none for a model that is not a building. */
export function roofColorsFor(name: string): readonly number[] {
  const model = modelKind(name);
  if (!model) return [];
  const own = ROOF_COLORS[model.kind] ?? [];
  return model.style ? [...own, ...(ERA_ROOF_COLORS[model.style] ?? [])] : own;
}

/** Parent models. The packer appends their moving parts from art/parts.json. */
export function allModelKeys(): string[] {
  const keys: string[] = [];
  for (const kind of Object.keys(BUILDINGS) as BuildingKind[]) {
    // A kind with no model of its own yet is drawn with pieces of others (see STAND_INS).
    const standIn = STAND_INS[kind];
    if (standIn) keys.push(...standIn.map((part) => part.model));
    else if (!BUILDINGS[kind].flat) keys.push(BUILDINGS[kind].model ?? kind);
  }
  for (const crop of CROP_ORDER) keys.push(`${crop}_mid`, `${crop}_ripe`);
  keys.push(...EXTRA_MODELS);
  // The animals that live in pens, in every coat.
  for (const kind of Object.keys(BUILDINGS) as BuildingKind[]) {
    const animal = BUILDINGS[kind].produce?.animal;
    if (animal) keys.push(...ANIMAL_VARIANTS[animal]);
  }
  // Look-alikes of homes, trees and rocks, and the villagers' other bodies and heads.
  for (const variants of Object.values(MODEL_VARIANTS)) keys.push(...variants!);
  keys.push(...CITIZEN_BODIES, ...CITIZEN_HEADS, ...Object.values(CITIZEN_JOB_HEADS), CITIZEN_CHILD_BODY, CITIZEN_CHILD_HEAD);
  // Corner pieces of fences and walls.
  for (const corner of Object.values(BOUNDARY_CORNERS)) if (corner) keys.push(corner);
  // Hand-made distance models of trees, rocks and bushes.
  for (const model of FAR_MODELS) keys.push(`${model}_far`);
  return [...new Set(keys)];
}

/**
 * Models of the eras' looks (see ERA_LOOKS): `<model>_<style>`. None is
 * required: the packer takes those the art has made, and the renderer falls
 * back to the last earlier look, so an art round drops them in by name.
 */
export function eraModelKeys(): string[] {
  const keys: string[] = [];
  for (const [model, kind] of eraModels) for (const style of ERA_LOOKS[kind]!) keys.push(`${model}_${style}`);
  return keys;
}

/**
 * The scenery past the map's edge (see border.ts): distant mountains, ridges,
 * crags, fields and farms. None is required: the packer takes those the art
 * has made, and the border draws what is there (a height field stands in for
 * the mountains), so an art round drops them in by name.
 */
export function borderModelKeys(): string[] {
  const keys: string[] = [];
  for (const base of ['border_mountain', 'border_ridge', 'border_cliff', 'far_farmland', 'far_farmhouse']) {
    keys.push(base, `${base}_2`, `${base}_3`);
  }
  keys.push('road_sign_west');
  return keys;
}

/** The improved buildings with a picture of their own; the others show the last tier before them that has one. */
const PICTURED_TIERS: readonly BuildingKind[] = [
  'cottage_2', 'cottage_3', 'townhall_2', 'townhall_3', 'townhall_4', 'townhall_5', 'well_2', 'market_2', 'tavern_2',
  'coop_2', 'barn_2', 'workshop_2', 'bakery_2',
];

/**
 * The pictures the menus show: every kind the player can build, the town hall,
 * and the improved buildings that have a picture. Crops use the harvest icons.
 */
export function thumbnailKeys(): string[] {
  const keys: string[] = ['townhall'];
  for (const kind of Object.keys(BUILDINGS) as BuildingKind[]) {
    if (BUILDINGS[kind].category !== null && !STAND_INS[kind]) keys.push(kind);
  }
  keys.push(...PICTURED_TIERS);
  return keys;
}

const PICTURED = new Set(thumbnailKeys());
const BEFORE = new Map(Object.values(BUILDINGS).flatMap((d) => (d.upgradeTo ? [[d.upgradeTo, d.kind] as const] : [])));

/** The picture file of a building (`thumbs/<key>.png`), or null for one that has none. */
export function thumbnailOf(kind: BuildingKind): string | null {
  for (let k: BuildingKind | undefined = kind; k; k = BEFORE.get(k)) if (PICTURED.has(k)) return k;
  return null;
}

/** Part-local pivot and unit axis, and rest translation in the parent's Y-up frame. */
export interface Part {
  pivot: [number, number, number];
  axis: [number, number, number];
  offset: [number, number, number];
}

export interface PackEntry {
  part?: Part;
  /** Model key, as `ModelLibrary.get` takes it. */
  name: string;
  /** Vertex count: three per triangle. */
  v: number;
  /** Sizes of the position, normal and colour tables. */
  p: number;
  n: number;
  c: number;
  /** Bounding box the positions are spread across. */
  min: [number, number, number];
  max: [number, number, number];
  /** Colour-table entries that glow after dark (window panes, lamp glass), if any. */
  lit?: number[];
  /** Colour-table entries of the roof (see ROOF_COLORS), if any. */
  roof?: number[];
}

export interface PackedModel {
  part?: Part;
  name: string;
  positions: Float32Array;
  normals: Float32Array;
  /** Linear RGB, as the shared material expects. */
  colors: Float32Array;
  /** Per vertex, 1 where it glows after dark (see LIT_COLORS); null when nothing does. */
  lit: Uint8Array | null;
  /** Per vertex, 1 where it is roof (see ROOF_COLORS); null when nothing is. */
  roof?: Uint8Array | null;
}

let srgbToLinear: Float32Array | null = null;

/** The 256 sRGB byte values, converted to linear. */
function linearTable(): Float32Array {
  if (!srgbToLinear) {
    srgbToLinear = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const c = i / 255;
      srgbToLinear[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }
  }
  return srgbToLinear;
}

/** True when the bytes start with a gzip header. */
export function isGzip(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

/** Turns an octahedral-encoded pair back into a unit vector. */
export function octDecode(qx: number, qy: number, out: Float32Array, at: number): void {
  let x = Math.max(-1, qx / 32767);
  let y = Math.max(-1, qy / 32767);
  const z = 1 - Math.abs(x) - Math.abs(y);
  if (z < 0) {
    const fx = x;
    x = (1 - Math.abs(y)) * (fx >= 0 ? 1 : -1);
    y = (1 - Math.abs(fx)) * (y >= 0 ? 1 : -1);
  }
  const len = Math.hypot(x, y, z) || 1;
  out[at] = x / len;
  out[at + 1] = y / len;
  out[at + 2] = z / len;
}

const isNonNegInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const isVec3 = (v: unknown): v is [number, number, number] =>
  Array.isArray(v) && v.length === 3
  && typeof v[0] === 'number' && Number.isFinite(v[0])
  && typeof v[1] === 'number' && Number.isFinite(v[1])
  && typeof v[2] === 'number' && Number.isFinite(v[2]);

/** Reads an uncompressed pack. Throws if the data is not a pack this code understands. */
export function decodePack(buffer: ArrayBuffer): PackedModel[] {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  if (bytes.length < 12 || view.getUint32(0, true) !== PACK_MAGIC) throw new Error('Not a model pack');
  const version = view.getUint16(4, true);
  if (version !== PACK_VERSION) throw new Error(`Model pack version ${version} is not supported`);
  const count = view.getUint16(6, true);
  const tableLength = view.getUint32(8, true);
  if (12 + tableLength > bytes.length) throw new Error('Model pack table is cut short');
  const rawTable: unknown = JSON.parse(new TextDecoder().decode(bytes.subarray(12, 12 + tableLength)));
  if (!Array.isArray(rawTable) || rawTable.length !== count) throw new Error('Model pack table does not match its count');

  const table: PackEntry[] = [];
  for (const raw of rawTable) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('Model pack table entry is invalid');
    const e = raw as Partial<PackEntry>;
    if (
      typeof e.name !== 'string' || e.name.length === 0
      || !isNonNegInt(e.v) || !isNonNegInt(e.p) || !isNonNegInt(e.n) || !isNonNegInt(e.c)
      || (e.part !== undefined && (!e.part || !isVec3(e.part.pivot) || !isVec3(e.part.axis) || !isVec3(e.part.offset)))
      || !isVec3(e.min) || !isVec3(e.max)
      || (e.lit !== undefined && (!Array.isArray(e.lit) || !e.lit.every((i) => isNonNegInt(i) && i < e.c!)))
      || (e.roof !== undefined && (!Array.isArray(e.roof) || !e.roof.every((i) => isNonNegInt(i) && i < e.c!)))
    ) {
      throw new Error('Model pack table entry is invalid');
    }
    table.push(e as PackEntry);
  }

  let offset = 12 + tableLength;
  // Reusable scratch buffers across all models in the pack to avoid thousands
  // of short-lived TypedArray allocations at startup.
  let u16Buf = new Uint16Array(0);
  let piBuf = new Uint16Array(0);
  let niBuf = new Uint16Array(0);
  let ciBuf = new Uint16Array(0);
  let oxBuf = new Uint16Array(0);
  let oyBuf = new Uint16Array(0);
  let posBuf = new Float32Array(0);
  let norBuf = new Float32Array(0);
  let colBuf = new Float32Array(0);
  let litColorBuf = new Uint8Array(0);
  let roofColorBuf = new Uint8Array(0);

  /** Reads `n` 16-bit numbers (low bytes, then high bytes) into `dst`. */
  const readU16Into = (n: number, dst: Uint16Array): void => {
    if (offset + n * 2 > bytes.length) throw new Error('Model pack is cut short');
    const hi = offset + n;
    for (let k = 0; k < n; k++) dst[k] = bytes[offset + k]! | (bytes[hi + k]! << 8);
    offset += n * 2;
  };
  /** Reads an index list into `dst` and resolves codes to table positions. */
  const readIndicesInto = (n: number, size: number, dst: Uint16Array): void => {
    readU16Into(n, dst);
    let next = 0;
    for (let k = 0; k < n; k++) {
      const at = next - dst[k]!;
      if (at < 0 || at >= size) throw new Error('Model pack index out of range');
      if (at === next) next++;
      dst[k] = at;
    }
  };

  const lut = linearTable();
  const models: PackedModel[] = [];
  for (const entry of table) {
    const needed = entry.p * 6 + entry.n * 4 + entry.c * 3 + entry.v * 6;
    if (needed > bytes.length - offset) throw new Error('Model pack is cut short');
    if (u16Buf.length < entry.p) u16Buf = new Uint16Array(entry.p);
    if (posBuf.length < entry.p * 3) posBuf = new Float32Array(entry.p * 3);
    // Position table: 16-bit steps across the box, stored as zigzag differences.
    for (let axis = 0; axis < 3; axis++) {
      readU16Into(entry.p, u16Buf);
      const lo = entry.min[axis]!;
      const step = (entry.max[axis]! - lo) / 65535;
      let q = 0;
      for (let k = 0; k < entry.p; k++) {
        const z = u16Buf[k]!;
        q = (q + ((z >>> 1) ^ -(z & 1))) & 0xffff;
        posBuf[k * 3 + axis] = lo + q * step;
      }
    }
    if (norBuf.length < entry.n * 3) norBuf = new Float32Array(entry.n * 3);
    if (oxBuf.length < entry.n) oxBuf = new Uint16Array(entry.n);
    if (oyBuf.length < entry.n) oyBuf = new Uint16Array(entry.n);
    readU16Into(entry.n, oxBuf);
    readU16Into(entry.n, oyBuf);
    for (let k = 0; k < entry.n; k++) {
      let x = Math.max(-1, ((oxBuf[k]! << 16) >> 16) / 32767);
      let y = Math.max(-1, ((oyBuf[k]! << 16) >> 16) / 32767);
      const z = 1 - Math.abs(x) - Math.abs(y);
      if (z < 0) {
        const fx = x;
        x = (1 - Math.abs(y)) * (fx >= 0 ? 1 : -1);
        y = (1 - Math.abs(fx)) * (y >= 0 ? 1 : -1);
      }
      const invLen = 1 / (Math.hypot(x, y, z) || 1);
      const o = k * 3;
      norBuf[o] = x * invLen;
      norBuf[o + 1] = y * invLen;
      norBuf[o + 2] = z * invLen;
    }
    if (offset + entry.c * 3 > bytes.length) throw new Error('Model pack is cut short');
    if (colBuf.length < entry.c * 3) colBuf = new Float32Array(entry.c * 3);
    for (let channel = 0; channel < 3; channel++) {
      for (let k = 0; k < entry.c; k++) colBuf[k * 3 + channel] = lut[bytes[offset + k]!]!;
      offset += entry.c;
    }

    if (piBuf.length < entry.v) {
      piBuf = new Uint16Array(entry.v);
      niBuf = new Uint16Array(entry.v);
      ciBuf = new Uint16Array(entry.v);
    }
    readIndicesInto(entry.v, entry.p, piBuf);
    readIndicesInto(entry.v, entry.n, niBuf);
    readIndicesInto(entry.v, entry.c, ciBuf);
    const positions = new Float32Array(entry.v * 3);
    const normals = new Float32Array(entry.v * 3);
    const colors = new Float32Array(entry.v * 3);
    let hasLit = false;
    if (entry.lit && entry.lit.length > 0) {
      hasLit = true;
      if (litColorBuf.length < entry.c) litColorBuf = new Uint8Array(entry.c);
      litColorBuf.fill(0, 0, entry.c);
      for (const i of entry.lit) litColorBuf[i] = 1;
    }
    const lit = hasLit ? new Uint8Array(entry.v) : null;
    let roof: Uint8Array | null = null;
    if (entry.roof && entry.roof.length > 0) {
      if (roofColorBuf.length < entry.c) roofColorBuf = new Uint8Array(entry.c);
      roofColorBuf.fill(0, 0, entry.c);
      for (const i of entry.roof) roofColorBuf[i] = 1;
      roof = new Uint8Array(entry.v);
    }
    for (let k = 0; k < entry.v; k++) {
      const o = k * 3;
      const a = piBuf[k]! * 3;
      const b = niBuf[k]! * 3;
      const ci = ciBuf[k]!;
      const c = ci * 3;
      positions[o] = posBuf[a]!;
      positions[o + 1] = posBuf[a + 1]!;
      positions[o + 2] = posBuf[a + 2]!;
      normals[o] = norBuf[b]!;
      normals[o + 1] = norBuf[b + 1]!;
      normals[o + 2] = norBuf[b + 2]!;
      colors[o] = colBuf[c]!;
      colors[o + 1] = colBuf[c + 1]!;
      colors[o + 2] = colBuf[c + 2]!;
      if (lit) lit[k] = litColorBuf[ci]!;
      if (roof) roof[k] = roofColorBuf[ci]!;
    }
    models.push({ name: entry.name, part: entry.part, positions, normals, colors, lit, roof });
  }
  if (offset !== bytes.length) throw new Error('Model pack has unexpected bytes at the end');
  return models;
}
