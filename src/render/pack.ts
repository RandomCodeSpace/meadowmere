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
//   panes and lamp glass, which glow after dark (see LIT_COLORS).
//   Every 16-bit list is stored as all its low bytes followed by all its high
//   bytes, and an index is stored as (next unseen entry - index), so a vertex
//   that brings a new value is 0 and one that reuses a recent value is small.
//   Both make the bytes repeat, which is what gzip compresses.

// Node runs this file directly in the build tool, so the import names the file in full.
import {
  ANIMAL_VARIANTS, BOUNDARY_CORNERS, BUILDINGS, FAR_MODELS, CITIZEN_BODIES, CITIZEN_CHILD_HEAD, CITIZEN_HEADS, CITIZEN_JOB_HEADS, CROP_ORDER,
  FESTIVALS, GREAT_WORK_KINDS, GREAT_WORK_STEPS, LANDMARK_KINDS, MODEL_VARIANTS, STAND_INS, STARS,
  type BuildingKind, type GreatWorkKind,
} from '../sim/defs.ts';
import { LAST_AGE, LOOK_FROM, ageLookOf, caravanModel, citizenModel, cornerModel, familyBase, hallStarsModel, lookKeys, lookModel, lookOf, merchantModel, vehicleModel } from '../sim/looks.ts';

export const PACK_MAGIC = 0x4b504d4d; // "MMPK"
export const PACK_VERSION = 1;

/** File names of the split model packs: one base pack and one pack per age. */
export const BASE_PACK_FILE = 'models-base.bin';
export const agePackFile = (age: number): string => `models-a${age}.bin`;
export const AGE_PACK_FILES: readonly string[] = Array.from({ length: LAST_AGE }, (_, i) => agePackFile(i + 1));

/** The models of a landmark (see src/sim/landmarks.ts), `<name>_<step>`: ruin, cleared, being built, finished, each with a `_far` (art/landkit.py). */
export const LANDMARK_STEPS = 4;
/** Their models have a pack of their own: only a village that shows landmarks loads it, after the first frame. */
export const LANDMARK_PACK_FILE = 'models-landmarks.bin';
/** The festival prize decorations (see FESTIVALS in src/sim/defs.ts) live in a pack of their own so a fresh village does not download them before play. */
export const FESTIVAL_PACK_FILE = 'models-festivals.bin';
/** The models of a Great Work (see src/sim/greatworks.ts), `<name>_<step>` from 1 to 8, each with a `_far` (art/build_great_works.py), have a pack for each work: a village loads it when it begins one. */
export const greatWorkPackFile = (kind: GreatWorkKind): string => `models-${kind}.bin`;
export const ALL_PACK_FILES: readonly string[] = [BASE_PACK_FILE, ...AGE_PACK_FILES, FESTIVAL_PACK_FILE, LANDMARK_PACK_FILE, ...GREAT_WORK_KINDS.map(greatWorkPackFile)];

/** True for a festival prize decoration or one of its moving parts. */
export const isFestivalModel = (name: string): boolean => Object.hasOwn(FESTIVALS, name.split('__')[0]!);

/** True for a landmark's model, its far model or one of its moving parts. */
export const isLandmarkModel = (name: string): boolean => LANDMARK_KINDS.some((kind) => name.startsWith(`${kind}_`));

export function landmarkModelKeys(): string[] {
  return LANDMARK_KINDS.flatMap((kind) => Array.from({ length: LANDMARK_STEPS }, (_, step) => [`${kind}_${step}`, `${kind}_${step}_far`]).flat());
}

/** The Great Work a model, far model or moving part belongs to, or undefined. */
export const greatWorkOf = (name: string): GreatWorkKind | undefined => GREAT_WORK_KINDS.find((kind) => name.startsWith(`${kind}_`));

export function greatWorkModelKeys(kind: GreatWorkKind): string[] {
  return Array.from({ length: GREAT_WORK_STEPS }, (_, i) => [`${kind}_${i + 1}`, `${kind}_${i + 1}_far`]).flat();
}

/** The age pack (1..LAST_AGE) a model or moving part belongs to, or 0 for the base pack. */
export function packAgeOf(name: string): number {
  return ageLookOf(name)?.age ?? 0;
}

/** Partitions model keys (including moving parts) into base (age 0), festivals, and one list per age 1..LAST_AGE. */
export function splitModelKeys(keys: readonly string[]): { base: string[]; festivals: string[]; ages: Map<number, string[]> } {
  const base: string[] = [];
  const festivals: string[] = [];
  const ages = new Map<number, string[]>();
  for (let age = 1; age <= LAST_AGE; age++) ages.set(age, []);
  for (const key of keys) {
    if (isFestivalModel(key)) {
      festivals.push(key);
      continue;
    }
    const age = packAgeOf(key);
    if (age >= 1 && age <= LAST_AGE) ages.get(age)!.push(key);
    else base.push(key);
  }
  return { base, festivals, ages };
}

export const EXTRA_MODELS = [
  'sprout',
  // The crates by the merchant's wagon and by the markets.
  'produce_crate_wheat', 'produce_crate_eggs', 'produce_crate_wool',
  // Pond life and pets (src/render/life.ts).
  'duck', 'lily_pads', 'reeds', 'river_reeds', 'river_rocks', 'dog', 'cat',
  'swallow', 'pond_fish', 'rowing_boat', 'swimmer', 'floating_lantern',
  'construction_frame',
  'tree_stump', 'sapling',
  'tool_shovel', 'dirt_mound',
  // The signpost on wild land that can be bought.
  'land_sign',
  // The lighthouse on its cape (src/render/harbour.ts).
  'lighthouse',
  // Scenery beyond the valley: the rest of it is made in the game (src/render/border.ts).
  'road_sign_west',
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
  0xffd65a, 0xfff0b8, 0xffd98a, // flames, light bulbs and rings of light (art/agekit.py)
  0x7cc8e7, // the glass of the last two ages
];

/**
 * Lit colours that keep their own hue after dark, where LIT_COLORS all glow in
 * the warm light of a window: the lamp at the door of a public building, in the
 * colour of its use (`LAMPS` in art/agekit.py), and the lights of the festivals.
 */
export const OWN_LIGHTS: readonly number[] = [
  // Services, workshops, stores, farm: the rim of the lamp's glass, its pane and its heart (LAMPS in art/agekit.py).
  0x2c8a55, 0x55cf86, 0xc2f5d2, 0x2f55b8, 0x5587f0, 0xc6daff, 0xb8531f, 0xf48a4e, 0xffddbe, 0xad9a10, 0xe8da4c, 0xfffac4,
  0x1fd868, 0x1e62ff, 0xff6a1f, 0xf2e600, // the same, flat: the festivals
  0x6fd8ff, 0xff6fa8, 0x9a6cff, 0xffd21f, // ice blue, rose, violet, honey (the festivals)
  0x6ff0f2, // the rings of light of the last age
];

/** Sun panels: they are warm, so no snow lies on them and a snowed-in Green City still shows its roofs. */
export const SNOW_FREE_COLORS: readonly number[] = [0x20426b, 0x7fa8d6, 0x2c5688];

/** The building a model draws, or null for a model that is no building of its own (a moving part, a crop, a tree). */
export function modelKind(name: string): BuildingKind | null {
  if (name.includes('__')) return null;
  return Object.hasOwn(BUILDINGS, name) ? name as BuildingKind : lookOf(name)?.kind ?? null;
}

/** The railway, pylons, turbines, sun panels, airship and floating garden (art/build_land.py). */
export const LAND_MODELS: readonly string[] = [
  'land_engine_a4', 'land_coach_a4', 'land_wagon_a4', 'land_rail_a4', 'land_pylon_a5', 'land_turbine_a6', 'land_sun_row_a6', 'land_airship_a7', 'land_garden_a7',
];

/** Parent models. The packer appends their moving parts from art/parts.json. */
export function allModelKeys(): string[] {
  const keys: string[] = [];
  for (const kind of Object.keys(BUILDINGS) as BuildingKind[]) {
    // The place of a Great Work is drawn as the step it has come to, from a pack of its own.
    if ((GREAT_WORK_KINDS as readonly string[]).includes(kind)) continue;
    // A kind with no model of its own yet is drawn with pieces of others (see STAND_INS).
    const standIn = STAND_INS[kind];
    if (standIn) keys.push(...standIn.map((part) => part.model));
    else if (!BUILDINGS[kind].flat && !LOOK_FROM[familyBase(kind)]) keys.push(kind);
  }
  keys.push(...lookKeys());
  for (const crop of CROP_ORDER) keys.push(`${crop}_mid`, `${crop}_ripe`);
  keys.push(...EXTRA_MODELS);
  // The animals that live in pens, in every coat.
  for (const kind of Object.keys(BUILDINGS) as BuildingKind[]) {
    const animal = BUILDINGS[kind].produce?.animal;
    if (animal) keys.push(...ANIMAL_VARIANTS[animal]);
  }
  // What drives on the paths, the merchant's and the caravan's vehicles, and the ships off the coast.
  for (let age = 1; age <= LAST_AGE; age++) keys.push(vehicleModel(age), merchantModel(age), caravanModel(age - 1), `ship_a${age}`);
  // What the last ages put on the land outside the town (src/render/countryside.ts), each in the pack of its age.
  keys.push(...LAND_MODELS.filter((key) => ageLookOf(key)!.age <= LAST_AGE));
  // The dray and the steam car beside the tram of Steam Town (FLEETS in src/render/traffic.ts).
  if (LAST_AGE >= 4) keys.push(`${vehicleModel(4)}_2`, `${vehicleModel(4)}_3`);
  for (let stars = 1; stars <= STARS.length; stars++) keys.push(hallStarsModel(stars)!);
  // Look-alikes of homes, trees and rocks, and the villagers' other bodies and heads.
  for (const variants of Object.values(MODEL_VARIANTS)) keys.push(...variants!);
  for (let age = 1; age <= LAST_AGE; age++) for (const name of [...CITIZEN_BODIES, ...CITIZEN_HEADS]) keys.push(citizenModel(name, age));
  keys.push(...Object.values(CITIZEN_JOB_HEADS), CITIZEN_CHILD_HEAD);
  // Corner pieces of fences and walls.
  for (const kind of Object.keys(BOUNDARY_CORNERS) as BuildingKind[]) {
    const corner = cornerModel(kind, 0);
    if (corner) keys.push(corner);
  }
  // Hand-made distance models of trees, rocks and bushes.
  for (const model of FAR_MODELS) keys.push(`${model}_far`);
  return [...new Set(keys)];
}

/**
 * The pictures the menus show: every kind the player can build, in the look of
 * each age where it has them, and every landmark and Great Work at each step. Crops use the
 * harvest icons.
 */
export function thumbnailKeys(): string[] {
  const keys: string[] = lookKeys(true);
  keys.push(...[...landmarkModelKeys(), ...GREAT_WORK_KINDS.flatMap(greatWorkModelKeys)].filter((key) => !key.endsWith('_far')));
  for (const kind of Object.keys(BUILDINGS) as BuildingKind[]) {
    if (pictured(kind) && !LOOK_FROM[familyBase(kind)]) keys.push(kind);
  }
  return keys;
}

/** A kind with a picture of its own: what the menus sell, and what the festivals give. */
const pictured = (kind: BuildingKind): boolean => (BUILDINGS[kind].category !== null || Object.hasOwn(FESTIVALS, kind)) && !STAND_INS[kind];

/** The picture file of a building in a village of this era (`thumbs/<key>.png`), or null for one that has none. */
export function thumbnailOf(kind: BuildingKind, era: number): string | null {
  if ((GREAT_WORK_KINDS as readonly string[]).includes(kind)) return `${kind}_${GREAT_WORK_STEPS}`;
  return lookModel(kind, era) ?? (pictured(kind) ? kind : null);
}

/** Menu thumbnail keys shown in Build for a village of `age` (1..LAST_AGE). */
export function menuThumbKeys(age: number): string[] {
  const era = Math.max(0, Math.min(LAST_AGE - 1, age - 1));
  const keys = new Set<string>();
  for (const kind of Object.keys(BUILDINGS) as BuildingKind[]) {
    if (BUILDINGS[kind].category === null) continue;
    const key = thumbnailOf(kind, era);
    if (key) keys.add(key);
  }
  return [...keys];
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
  /** Those that glow in a colour of their own (see OWN_LIGHTS), if any. */
  own?: number[];
  /** Those that keep free of snow (see SNOW_FREE_COLORS), if any. */
  bare?: number[];
}

export interface PackedModel {
  part?: Part;
  name: string;
  positions: Float32Array;
  normals: Float32Array;
  /** Linear RGB, as the shared material expects. */
  colors: Float32Array;
  /** Per vertex, 1 where it glows after dark (see LIT_COLORS), 2 where it does so in its own colour (OWN_LIGHTS), 3 where no snow lies (SNOW_FREE_COLORS); null when there is none of these. */
  lit: Uint8Array | null;
  /** Bounding box from the pack header, so `assemble` avoids rescanning all vertices. */
  min?: [number, number, number];
  max?: [number, number, number];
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
      || [e.lit, e.own, e.bare].some((list) => list !== undefined && (!Array.isArray(list) || !list.every((i) => isNonNegInt(i) && i < e.c!)))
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

  /** Reads `n` 16-bit numbers (low bytes, then high bytes) into `dst`. */
  const readU16Into = (n: number, dst: Uint16Array): void => {
    if (offset + n * 2 > bytes.length) throw new Error('Model pack is cut short');
    const hi = offset + n;
    for (let k = 0; k < n; k++) dst[k] = bytes[offset + k]! | (bytes[hi + k]! << 8);
    offset += n * 2;
  };
  /** Reads an index list into `dst` and resolves codes to table positions in one pass. */
  const readIndicesInto = (n: number, size: number, dst: Uint16Array): void => {
    if (offset + n * 2 > bytes.length) throw new Error('Model pack is cut short');
    const hi = offset + n;
    let next = 0;
    for (let k = 0; k < n; k++) {
      const at = next - (bytes[offset + k]! | (bytes[hi + k]! << 8));
      if (at < 0 || at >= size) throw new Error('Model pack index out of range');
      if (at === next) next++;
      dst[k] = at;
    }
    offset += n * 2;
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
      const invLen = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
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
    if (entry.lit?.length || entry.own?.length || entry.bare?.length) {
      hasLit = true;
      if (litColorBuf.length < entry.c) litColorBuf = new Uint8Array(entry.c);
      litColorBuf.fill(0, 0, entry.c);
      for (const i of entry.lit ?? []) litColorBuf[i] = 1;
      for (const i of entry.own ?? []) litColorBuf[i] = 2;
      for (const i of entry.bare ?? []) litColorBuf[i] = 3;
    }
    const lit = hasLit ? new Uint8Array(entry.v) : null;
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
    }
    models.push({ name: entry.name, part: entry.part, positions, normals, colors, lit, min: entry.min, max: entry.max });
  }
  if (offset !== bytes.length) throw new Error('Model pack has unexpected bytes at the end');
  return models;
}
