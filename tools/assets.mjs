// Turns the Blender outputs in art/ into what the game ships:
//   models.bin        every model in one compact pack (format: src/render/pack.ts)
//   thumbs/<key>.png  the menu pictures, only the ones the menus show, 176 px
//
// Plain Node with no dependencies. The Vite plugin at the bottom runs it for
// `pnpm dev` and `pnpm build`, so the shipped files are always made from the
// GLBs and PNGs in art/ and cannot fall behind them. To look at the output:
//   node tools/assets.mjs [--military] <folder>
//   MEADOWMERE_MILITARY=1 pnpm dev  (optional art viewer at /tools/military.html)

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, rmSync, statSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, gzipSync, inflateSync, constants } from 'node:zlib';
import {
  BASE_PACK_FILE, FESTIVAL_PACK_FILE, LANDMARK_PACK_FILE, LIT_COLORS, OWN_LIGHTS, PACK_MAGIC, PACK_VERSION, SNOW_FREE_COLORS, agePackFile, allModelKeys, landmarkModelKeys,
  octDecode, splitModelKeys, thumbnailKeys, greatWorkModelKeys, greatWorkPackFile,
} from '../src/render/pack.ts';
import { GREAT_WORK_KINDS } from '../src/sim/defs.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PARTS_FILE = join(ROOT, 'art', 'parts.json');
const LAND_FILE = join(ROOT, 'public', 'land.bin');
export const MODELS_DIR = join(ROOT, 'art', 'models');
export const THUMBS_DIR = join(ROOT, 'art', 'thumbs');
/** Cards show a picture 44 to 60 CSS px wide, so 160 px covers a 3x screen; the one beside a building's name is a little larger. */
export const THUMB_SIZE = 160;

const pad4 = (n) => (n + 3) & ~3;

// ---------------------------------------------------------------------------
// GLB reading and baking

/**
 * @param {Uint8Array} bytes
 * @returns {{ json: any, bin: DataView }}
 */
function readGlb(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB file');
  if (view.getUint32(4, true) !== 2) throw new Error('only glTF 2 GLB files are supported');
  let offset = 12;
  let json = null;
  let bin = null;
  while (offset + 8 <= bytes.byteLength) {
    const length = view.getUint32(offset, true);
    const type = view.getUint32(offset + 4, true);
    const body = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(body));
    else if (type === 0x004e4942) bin = new DataView(body.buffer, body.byteOffset, body.byteLength);
    offset += 8 + pad4(length);
  }
  if (!json || !bin) throw new Error('GLB is missing its JSON or binary chunk');
  if (json.extensionsRequired?.length) throw new Error(`GLB needs extensions: ${json.extensionsRequired.join(', ')}`);
  return { json, bin };
}

const COMPONENT = {
  5120: { size: 1, get: (v, o) => v.getInt8(o), norm: (x) => Math.max(x / 127, -1) },
  5121: { size: 1, get: (v, o) => v.getUint8(o), norm: (x) => x / 255 },
  5122: { size: 2, get: (v, o) => v.getInt16(o, true), norm: (x) => Math.max(x / 32767, -1) },
  5123: { size: 2, get: (v, o) => v.getUint16(o, true), norm: (x) => x / 65535 },
  5125: { size: 4, get: (v, o) => v.getUint32(o, true), norm: (x) => x },
  5126: { size: 4, get: (v, o) => v.getFloat32(o, true), norm: (x) => x },
};
const ITEM_SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

/** An accessor as a function (element, component) -> number, the way three reads it. */
function accessor(gltf, bin, index) {
  const a = gltf.accessors[index];
  if (a.sparse) throw new Error('sparse accessors are not supported');
  const comp = COMPONENT[a.componentType];
  const items = ITEM_SIZE[a.type];
  if (!comp || !items) throw new Error(`unsupported accessor ${a.componentType} ${a.type}`);
  const bv = gltf.bufferViews[a.bufferView];
  const base = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const stride = bv.byteStride ?? comp.size * items;
  const norm = a.normalized ? comp.norm : (x) => x;
  return { count: a.count, items, get: (i, c) => norm(comp.get(bin, base + i * stride + c * comp.size)) };
}

/** Column-major 4x4 product a * b. */
function mul(a, b) {
  const out = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      out[c * 4 + r] = s;
    }
  }
  return out;
}

function localMatrix(node) {
  if (node.matrix) return node.matrix.slice();
  const [tx, ty, tz] = node.translation ?? [0, 0, 0];
  const [x, y, z, w] = node.rotation ?? [0, 0, 0, 1];
  const [sx, sy, sz] = node.scale ?? [1, 1, 1];
  return [
    (1 - 2 * (y * y + z * z)) * sx, (2 * (x * y + z * w)) * sx, (2 * (x * z - y * w)) * sx, 0,
    (2 * (x * y - z * w)) * sy, (1 - 2 * (x * x + z * z)) * sy, (2 * (y * z + x * w)) * sy, 0,
    (2 * (x * z + y * w)) * sz, (2 * (y * z - x * w)) * sz, (1 - 2 * (x * x + y * y)) * sz, 0,
    tx, ty, tz, 1,
  ];
}

/** Inverse transpose of the upper 3x3, row-major, for transforming normals. */
function normalMatrix(m) {
  const a = m[0], b = m[4], c = m[8];
  const d = m[1], e = m[5], f = m[9];
  const g = m[2], h = m[6], i = m[10];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C || 1;
  // inverse = adj / det; transpose of inverse = cofactors / det.
  return [
    A / det, B / det, C / det,
    -(b * i - c * h) / det, (a * i - c * g) / det, -(a * h - b * g) / det,
    (b * f - c * e) / det, -(a * f - c * d) / det, (a * e - b * d) / det,
  ];
}

/**
 * Flattens a GLB into one triangle list with the material colour multiplied
 * into the vertex colour, exactly as the game used to do after loading the GLB
 * with three's GLTFLoader (same meshes, same order, same maths).
 * @param {Uint8Array} bytes
 * `lit` marks the vertices whose material is one of LIT_COLORS (1: they glow after dark) or OWN_LIGHTS (2: in their own colour), or SNOW_FREE_COLORS (3),
 * @returns {{ positions: Float64Array, normals: Float64Array, colors: Float64Array, lit: Uint8Array } | null}
 */
export function bakeGlb(bytes) {
  const { json: gltf, bin } = readGlb(bytes);
  const positions = [];
  const normals = [];
  const colors = [];
  const lit = [];
  const visit = (nodeIndex, parent) => {
    const node = gltf.nodes[nodeIndex];
    const world = mul(parent, localMatrix(node));
    if (node.mesh !== undefined) {
      const nm = normalMatrix(world);
      for (const prim of gltf.meshes[node.mesh].primitives) {
        if ((prim.mode ?? 4) !== 4) throw new Error('only triangle lists are supported');
        const pos = accessor(gltf, bin, prim.attributes.POSITION);
        const nor = prim.attributes.NORMAL !== undefined ? accessor(gltf, bin, prim.attributes.NORMAL) : null;
        const col = prim.attributes.COLOR_0 !== undefined ? accessor(gltf, bin, prim.attributes.COLOR_0) : null;
        const idx = prim.indices !== undefined ? accessor(gltf, bin, prim.indices) : null;
        const material = prim.material !== undefined ? gltf.materials[prim.material] : null;
        const base = material?.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1, 1];
        const glows = litKind(base);
        const count = idx ? idx.count : pos.count;
        const start = positions.length / 3;
        for (let k = 0; k < count; k++) {
          const v = idx ? idx.get(k, 0) : k;
          const x = pos.get(v, 0), y = pos.get(v, 1), z = pos.get(v, 2);
          positions.push(
            world[0] * x + world[4] * y + world[8] * z + world[12],
            world[1] * x + world[5] * y + world[9] * z + world[13],
            world[2] * x + world[6] * y + world[10] * z + world[14],
          );
          if (nor) {
            const nx = nor.get(v, 0), ny = nor.get(v, 1), nz = nor.get(v, 2);
            const ox = nm[0] * nx + nm[1] * ny + nm[2] * nz;
            const oy = nm[3] * nx + nm[4] * ny + nm[5] * nz;
            const oz = nm[6] * nx + nm[7] * ny + nm[8] * nz;
            const len = Math.hypot(ox, oy, oz) || 1;
            normals.push(ox / len, oy / len, oz / len);
          }
          colors.push(
            base[0] * (col ? col.get(v, 0) : 1),
            base[1] * (col ? col.get(v, 1) : 1),
            base[2] * (col ? col.get(v, 2) : 1),
          );
          lit.push(glows);
        }
        if (!nor) faceNormals(positions, normals, start);
      }
    }
    for (const child of node.children ?? []) visit(child, world);
  };
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const scene = gltf.scenes?.[gltf.scene ?? 0];
  for (const n of scene?.nodes ?? []) visit(n, identity);
  if (positions.length === 0) return null;
  return {
    positions: new Float64Array(positions), normals: new Float64Array(normals), colors: new Float64Array(colors),
    lit: Uint8Array.from(lit),
  };
}

/** An sRGB hex colour in linear RGB, as Blender exports a material's base colour. */
function hexLinear(hex) {
  return [16, 8, 0].map((shift) => {
    const c = ((hex >> shift) & 0xff) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
}

/** True when a material's base colour is this linear colour. */
function sameColor(rgb, base) {
  return rgb.every((c, k) => Math.abs(c - base[k]) < 0.002);
}

/** Linear material colours of LIT_COLORS, as Blender exports them. */
const LIT_LINEAR = LIT_COLORS.map(hexLinear);
const OWN_LINEAR = OWN_LIGHTS.map(hexLinear);
const BARE_LINEAR = SNOW_FREE_COLORS.map(hexLinear);

/** 1 when a material's base colour is one of the lit colours, 2 when it is a light of its own colour, 3 when no snow lies on it, else 0. */
function litKind(base) {
  return LIT_LINEAR.some((rgb) => sameColor(rgb, base)) ? 1 : OWN_LINEAR.some((rgb) => sameColor(rgb, base)) ? 2
    : BARE_LINEAR.some((rgb) => sameColor(rgb, base)) ? 3 : 0;
}

/** Flat normals for a primitive that came without any (three's computeVertexNormals on a triangle list). */
function faceNormals(positions, normals, start) {
  for (let v = start; v < positions.length / 3; v += 3) {
    const p = (k) => positions.slice((v + k) * 3, (v + k) * 3 + 3);
    const [a, b, c] = [p(0), p(1), p(2)];
    const e1 = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
    const e2 = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const len = Math.hypot(...n) || 1;
    for (let k = 0; k < 3; k++) normals.push(n[0] / len, n[1] / len, n[2] / len);
  }
}

// ---------------------------------------------------------------------------
// Packing

/** Linear 0..1 to an sRGB-encoded byte. */
function linearToSrgbByte(c) {
  const x = Math.min(1, Math.max(0, c));
  const s = x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055;
  return Math.round(s * 255);
}

/** Octahedral encoding into two 16-bit numbers, choosing the rounding that decodes closest. */
function octEncode(nx, ny, nz) {
  const l1 = Math.abs(nx) + Math.abs(ny) + Math.abs(nz) || 1;
  let x = nx / l1;
  let y = ny / l1;
  if (nz < 0) {
    const fx = x;
    x = (1 - Math.abs(y)) * (fx >= 0 ? 1 : -1);
    y = (1 - Math.abs(fx)) * (y >= 0 ? 1 : -1);
  }
  const bx = Math.floor(x * 32767);
  const by = Math.floor(y * 32767);
  const d = new Float32Array(3);
  let best = [bx, by];
  let bestDot = -2;
  for (const qx of [bx, bx + 1]) {
    for (const qy of [by, by + 1]) {
      const cx = Math.min(32767, Math.max(-32767, qx));
      const cy = Math.min(32767, Math.max(-32767, qy));
      octDecode(cx, cy, d, 0);
      const dot = d[0] * nx + d[1] * ny + d[2] * nz;
      if (dot > bestDot) {
        bestDot = dot;
        best = [cx, cy];
      }
    }
  }
  return best;
}

/** 16-bit numbers as all their low bytes, then all their high bytes. */
function planes(values) {
  const out = new Uint8Array(values.length * 2);
  values.forEach((v, k) => {
    out[k] = v & 0xff;
    out[values.length + k] = (v >> 8) & 0xff;
  });
  return out;
}

/** Distinct rows in order of first use, and for every row which one it is. */
function tabulate(rows) {
  const seen = new Map();
  const table = [];
  const index = [];
  for (const row of rows) {
    const key = row.join(',');
    let at = seen.get(key);
    if (at === undefined) {
      at = table.length;
      seen.set(key, at);
      table.push(row);
    }
    index.push(at);
  }
  if (table.length > 65535) throw new Error('a model has more than 65535 distinct values');
  return { table, index };
}

/** An index list as (next unseen entry - index). See src/render/pack.ts. */
function indexCodes(index) {
  let next = 0;
  return index.map((at) => {
    const code = next - at;
    if (at === next) next++;
    return code;
  });
}

/** One model's table entry and bytes, in the layout src/render/pack.ts reads. */
function encodeModel(name, baked) {
  const n = baked.positions.length / 3;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const fpos = Float32Array.from(baked.positions); // the precision the game used to draw with
  for (let k = 0; k < n; k++) {
    for (let c = 0; c < 3; c++) {
      min[c] = Math.min(min[c], fpos[k * 3 + c]);
      max[c] = Math.max(max[c], fpos[k * 3 + c]);
    }
  }
  const P = [];
  const N = [];
  const C = [];
  for (let k = 0; k < n; k++) {
    P.push([0, 1, 2].map((c) => (max[c] > min[c] ? Math.round(((fpos[k * 3 + c] - min[c]) / (max[c] - min[c])) * 65535) : 0)));
    N.push(octEncode(baked.normals[k * 3], baked.normals[k * 3 + 1], baked.normals[k * 3 + 2]));
    // A lit vertex keeps its own table entry, even when a plain one shares its colour.
    const color = [0, 1, 2].map((c) => linearToSrgbByte(baked.colors[k * 3 + c]));
    if (baked.lit?.[k]) color.push(baked.lit[k]);
    C.push(color);
  }
  const p = tabulate(P);
  const nt = tabulate(N);
  const c = tabulate(C);

  const parts = [];
  for (let axis = 0; axis < 3; axis++) {
    let prev = 0;
    parts.push(planes(p.table.map((row) => {
      const d = (((row[axis] - prev + 32768) & 0xffff) - 32768); // wrap to a signed 16-bit step
      prev = row[axis];
      return ((d << 1) ^ (d >> 15)) & 0xffff; // zigzag: small steps either way stay small
    })));
  }
  for (let k = 0; k < 2; k++) parts.push(planes(nt.table.map((row) => row[k] & 0xffff)));
  for (let k = 0; k < 3; k++) parts.push(Uint8Array.from(c.table.map((row) => row[k])));
  for (const t of [p, nt, c]) parts.push(planes(indexCodes(t.index)));
  const lit = [];
  const own = [];
  const bare = [];
  c.table.forEach((row, i) => {
    if (row[3]) (row[3] === 1 ? lit : row[3] === 2 ? own : bare).push(i);
  });
  const entry = { name, v: n, p: p.table.length, n: nt.table.length, c: c.table.length, min, max };
  if (lit.length > 0) entry.lit = lit;
  if (own.length > 0) entry.own = own;
  if (bare.length > 0) entry.bare = bare;
  return { entry, bytes: concat(parts) };
}

function concat(parts) {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** The GLB bytes for a model key, or null when there is no such file. */
export function readModel(key) {
  const path = join(MODELS_DIR, `${key}.glb`);
  return existsSync(path) ? new Uint8Array(readFileSync(path)) : null;
}

function militaryKeys() {
  return readdirSync(MODELS_DIR).filter((f) => /^mil_.*\.glb$/.test(f)).sort().map((f) => f.slice(0, -4));
}

export function packedThumbnails(military = false) {
  const keys = thumbnailKeys();
  if (military) keys.push(...militaryKeys().filter((key) => !key.includes('__') && !key.endsWith('_far')));
  return keys;
}

function shippedModelKeys(parts, military = false) {
  const own = new Set(allModelKeys());
  // The moving parts of the models it ships (looks of ages still to come stay in art/).
  const keys = [...own, ...Object.keys(parts).filter((key) => own.has(key.split('__')[0]))];
  if (military) keys.push(...militaryKeys());
  return keys;
}

/** Models with their moving parts: those of the landmarks, or of a Great Work. */
function withParts(keys, parts) {
  const own = new Set(keys);
  return [...own, ...Object.keys(parts).filter((key) => own.has(key.split('__')[0]))];
}

function packModelKeys(keys, parts, compress = true) {
  const missing = [];
  const models = [];
  for (const key of keys) {
    const glb = readModel(key);
    const baked = glb && bakeGlb(glb);
    if (!baked) {
      missing.push(key);
      continue;
    }
    const model = encodeModel(key, baked);
    model.entry.part = parts[key];
    models.push(model);
  }
  const table = new TextEncoder().encode(JSON.stringify(models.map((m) => m.entry)));
  const header = new Uint8Array(12);
  const view = new DataView(header.buffer);
  view.setUint32(0, PACK_MAGIC, true);
  view.setUint16(4, PACK_VERSION, true);
  view.setUint16(6, models.length, true);
  view.setUint32(8, table.length, true);
  const raw = concat([header, table, ...models.map((m) => m.bytes)]);
  if (compress === false) return { bytes: raw, missing, count: models.length };
  const gz = new Uint8Array(gzipSync(raw, { level: 9 }));
  gz[9] = 0xff; // "unknown OS", so every machine makes the same bytes
  return { bytes: gz, missing, count: models.length };
}

/**
 * Builds one combined model pack from art/models.
 * @param {{ compress?: boolean, military?: boolean }} [options] compress (default true) wraps it in gzip.
 * @returns {{ bytes: Uint8Array, missing: string[], count: number }}
 */
export function buildModelPack(options = {}) {
  const parts = JSON.parse(readFileSync(PARTS_FILE, 'utf8'));
  return packModelKeys(shippedModelKeys(parts, options.military), parts, options.compress);
}

/**
 * Builds the split model packs: one base file (models without an age), one
 * file per age (`models-a1.bin`..`models-a<LAST_AGE>.bin`) and one for the landmarks and each Great Work.
 * @param {{ compress?: boolean, military?: boolean }} [options]
 * @returns {{ files: Map<string, { bytes: Uint8Array, count: number }>, missing: string[], count: number }}
 */
export function buildModelPacks(options = {}) {
  const parts = JSON.parse(readFileSync(PARTS_FILE, 'utf8'));
  const { base, festivals, ages } = splitModelKeys(shippedModelKeys(parts, options.military));
  const files = new Map();
  const missing = [];
  let count = 0;
  const basePack = packModelKeys(base, parts, options.compress);
  files.set(BASE_PACK_FILE, { bytes: basePack.bytes, count: basePack.count });
  missing.push(...basePack.missing);
  count += basePack.count;
  for (const [age, keys] of ages) {
    const pack = packModelKeys(keys, parts, options.compress);
    files.set(agePackFile(age), { bytes: pack.bytes, count: pack.count });
    missing.push(...pack.missing);
    count += pack.count;
  }
  const festPack = packModelKeys(festivals, parts, options.compress);
  files.set(FESTIVAL_PACK_FILE, { bytes: festPack.bytes, count: festPack.count });
  missing.push(...festPack.missing);
  count += festPack.count;
  for (const [file, keys] of [[LANDMARK_PACK_FILE, landmarkModelKeys()], ...GREAT_WORK_KINDS.map((kind) => [greatWorkPackFile(kind), greatWorkModelKeys(kind)])]) {
    const pack = packModelKeys(withParts(keys, parts), parts, options.compress);
    files.set(file, { bytes: pack.bytes, count: pack.count });
    missing.push(...pack.missing);
    count += pack.count;
  }
  return { files, missing, count };
}

// ---------------------------------------------------------------------------
// Thumbnails: a small PNG reader, resizer and writer

const PNG_SIGNATURE = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/**
 * Reads an 8-bit RGB/RGBA or 1/2/4/8-bit indexed, non-interlaced PNG.
 * @returns {{ width: number, height: number, rgba: Uint8Array }}
 */
export function decodePng(bytes) {
  for (let i = 0; i < 8; i++) if (bytes[i] !== PNG_SIGNATURE[i]) throw new Error('not a PNG file');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  let width = 0, height = 0, depth = 0, colorType = 0;
  let plte = null;
  let trns = null;
  const idat = [];
  while (offset < bytes.length) {
    const length = view.getUint32(offset);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    const body = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = view.getUint32(offset + 8);
      height = view.getUint32(offset + 12);
      depth = body[8];
      colorType = body[9];
      const okTruecolor = (colorType === 6 || colorType === 2) && depth === 8;
      const okIndexed = colorType === 3 && (depth === 1 || depth === 2 || depth === 4 || depth === 8);
      if ((!okTruecolor && !okIndexed) || body[12] !== 0) {
        throw new Error('only non-interlaced 8-bit RGB/RGBA or 1/2/4/8-bit indexed PNGs are supported');
      }
    } else if (type === 'PLTE') plte = body;
    else if (type === 'tRNS') trns = body;
    else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    offset += 12 + length;
  }
  const data = inflateSync(concat(idat));
  const bpp = colorType === 3 ? 1 : colorType === 6 ? 4 : 3;
  const stride = colorType === 3 ? Math.ceil((width * depth) / 8) : width * bpp;
  const pixels = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = data[y * (stride + 1)];
    const row = data.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? pixels[y * stride + x - bpp] : 0;
      const b = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? pixels[(y - 1) * stride + x - bpp] : 0;
      const predict = filter === 0 ? 0 : filter === 1 ? a : filter === 2 ? b : filter === 3 ? (a + b) >> 1 : paeth(a, b, c);
      pixels[y * stride + x] = (row[x] + predict) & 0xff;
    }
  }
  if (colorType === 6) return { width, height, rgba: pixels };
  const rgba = new Uint8Array(width * height * 4);
  if (colorType === 2) {
    for (let i = 0; i < width * height; i++) {
      rgba.set(pixels.subarray(i * 3, i * 3 + 3), i * 4);
      rgba[i * 4 + 3] = 255;
    }
    return { width, height, rgba };
  }
  if (!plte || plte.length % 3 !== 0) throw new Error('indexed PNG is missing a valid PLTE chunk');
  const entries = plte.length / 3;
  const mask = (1 << depth) - 1;
  const perByte = 8 / depth;
  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    for (let x = 0; x < width; x++) {
      const byte = pixels[rowStart + Math.floor(x / perByte)];
      const shift = (perByte - 1 - (x % perByte)) * depth;
      const idx = (byte >> shift) & mask;
      if (idx >= entries) throw new Error('palette index out of range');
      const o = (y * width + x) * 4;
      rgba[o] = plte[idx * 3];
      rgba[o + 1] = plte[idx * 3 + 1];
      rgba[o + 2] = plte[idx * 3 + 2];
      rgba[o + 3] = trns && idx < trns.length ? trns[idx] : 255;
    }
  }
  return { width, height, rgba };
}

function lanczos(x) {
  if (x === 0) return 1;
  if (Math.abs(x) >= 3) return 0;
  const px = Math.PI * x;
  return (3 * Math.sin(px) * Math.sin(px / 3)) / (px * px);
}

/** Weights for one axis of a Lanczos-3 resize. */
function resizeWeights(from, to) {
  const scale = from / to;
  const support = 3 * Math.max(1, scale);
  const out = [];
  for (let i = 0; i < to; i++) {
    const centre = (i + 0.5) * scale;
    const first = Math.max(0, Math.floor(centre - support));
    const last = Math.min(from - 1, Math.ceil(centre + support));
    const w = [];
    let sum = 0;
    for (let j = first; j <= last; j++) {
      const v = lanczos((j + 0.5 - centre) / Math.max(1, scale));
      w.push(v);
      sum += v;
    }
    out.push({ first, w: w.map((v) => v / sum) });
  }
  return out;
}

/** Lanczos-3 resize with premultiplied alpha, so transparent edges keep no fringe. */
export function resizeRgba(src, sw, sh, dw, dh) {
  const pre = new Float64Array(sw * sh * 4);
  for (let i = 0; i < sw * sh; i++) {
    const a = src[i * 4 + 3] / 255;
    pre[i * 4] = src[i * 4] * a;
    pre[i * 4 + 1] = src[i * 4 + 1] * a;
    pre[i * 4 + 2] = src[i * 4 + 2] * a;
    pre[i * 4 + 3] = src[i * 4 + 3];
  }
  const wx = resizeWeights(sw, dw);
  const wy = resizeWeights(sh, dh);
  const mid = new Float64Array(dw * sh * 4);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < dw; x++) {
      const { first, w } = wx[x];
      for (let c = 0; c < 4; c++) {
        let s = 0;
        for (let k = 0; k < w.length; k++) s += w[k] * pre[(y * sw + first + k) * 4 + c];
        mid[(y * dw + x) * 4 + c] = s;
      }
    }
  }
  const out = new Uint8Array(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    const { first, w } = wy[y];
    for (let x = 0; x < dw; x++) {
      const px = [0, 0, 0, 0];
      for (let k = 0; k < w.length; k++) {
        const o = ((first + k) * dw + x) * 4;
        for (let c = 0; c < 4; c++) px[c] += w[k] * mid[o + c];
      }
      const a = Math.min(255, Math.max(0, px[3]));
      const o = (y * dw + x) * 4;
      const alpha = Math.round(a);
      out[o + 3] = alpha;
      // Colours were weighted by alpha (0..1) and alpha summed in 0..255, so undo with 255 / a.
      for (let c = 0; c < 3; c++) out[o + c] = alpha === 0 ? 0 : Math.min(255, Math.max(0, Math.round((px[c] * 255) / a)));
    }
  }
  return out;
}

function chunk(type, body) {
  const out = new Uint8Array(12 + body.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  view.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
  return out;
}

/** Filters every row with one PNG filter, or with the best per row when filter is -1. */
function filterRows(rgba, width, height, filter) {
  const stride = width * 4;
  const out = new Uint8Array(height * (stride + 1));
  const row = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    let best = null;
    let bestType = 0;
    let bestScore = Infinity;
    for (let f = 0; f < 5; f++) {
      if (filter >= 0 && f !== filter) continue;
      let score = 0;
      for (let x = 0; x < stride; x++) {
        const v = rgba[y * stride + x];
        const a = x >= 4 ? rgba[y * stride + x - 4] : 0;
        const b = y > 0 ? rgba[(y - 1) * stride + x] : 0;
        const c = x >= 4 && y > 0 ? rgba[(y - 1) * stride + x - 4] : 0;
        const p = f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : paeth(a, b, c);
        row[x] = (v - p) & 0xff;
        score += row[x] < 128 ? row[x] : 256 - row[x];
      }
      if (score < bestScore) {
        bestScore = score;
        bestType = f;
        best = row.slice();
      }
    }
    out[y * (stride + 1)] = bestType;
    out.set(best, y * (stride + 1) + 1);
  }
  return out;
}

/**
 * Writes an RGBA PNG. With `thorough`, tries every filter and two compression
 * strategies and keeps the smallest (about 4% smaller, several times slower).
 */
export function encodePng(rgba, width, height, thorough = true) {
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  ihdr.set([8, 6, 0, 0, 0], 8);
  let best = null;
  for (const filter of thorough ? [-1, 0, 1, 2, 3, 4] : [-1]) {
    const raw = filterRows(rgba, width, height, filter);
    for (const strategy of thorough ? [constants.Z_DEFAULT_STRATEGY, constants.Z_FILTERED] : [constants.Z_DEFAULT_STRATEGY]) {
      const z = deflateSync(raw, { level: 9, memLevel: 9, strategy });
      if (!best || z.length < best.length) best = z;
    }
  }
  return concat([PNG_SIGNATURE, chunk('IHDR', ihdr), chunk('IDAT', new Uint8Array(best)), chunk('IEND', new Uint8Array(0))]);
}

/** Frame the solid silhouette, retaining a small margin for antialiasing.
 * Give low pieces more elevation on the card so the top stays legible. */
function frameThumbnail({ rgba, width, height }, size) {
  let left = width, right = -1, top = height, bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3] < 16) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < left) throw new Error('empty thumbnail');
  const w = right - left + 1, h = bottom - top + 1;
  const span = Math.max(w, h);
  const pad = Math.ceil(span * 0.018);
  const sw = span + 2 * pad;
  const sh = Math.round(Math.min(span, Math.max(span / 1.32, h / 0.82))) + 2 * pad;
  const crop = new Uint8Array(sw * sh * 4);
  for (let y = 0; y < h; y++) {
    const src = ((top + y) * width + left) * 4;
    const dst = ((y + Math.floor((sh - h) / 2)) * sw + Math.floor((sw - w) / 2)) * 4;
    crop.set(rgba.subarray(src, src + w * 4), dst);
  }
  const pixels = resizeRgba(crop, sw, sh, size, size);
  // Restore sunlit faces and colour separation lost at card scale.
  for (let i = 0; i < pixels.length; i += 4) {
    if (!pixels[i + 3]) continue;
    const grey = (pixels[i] + 2 * pixels[i + 1] + pixels[i + 2]) / 4;
    for (let c = i; c < i + 3; c++) {
      const value = pixels[c] * 1.1 - 9 + (pixels[c] - grey) * 0.12;
      // Five bits per channel suppresses render noise without reducing alpha.
      pixels[c] = Math.max(0, Math.min(255, Math.round(value / 8) * 8));
    }
  }
  return pixels;
}

/** Card cream (#fff3d7) and UI green (#238470) backgrounds the menu pictures sit on. */
const PALETTE_BACKGROUNDS = [[0xff, 0xf3, 0xd7], [0x23, 0x84, 0x70]];
/**
 * Maximum luma-weighted sRGB error (0..255) over non-transparent pixels on cream or green
 * before a palette PNG steps up its palette or falls back to full-colour RGBA.
 */
export const PALETTE_MAX_RMSE = 6.5;
export const PALETTE_MAX_P99 = 20.0;

/** Worst-of-backgrounds Rec.601 luma-weighted squared RGB distance after alpha compositing. */
function compositedDist2(r1, g1, b1, a1, r2, g2, b2, a2) {
  const f1 = a1 / 255, f2 = a2 / 255;
  const o1 = 1 - f1, o2 = 1 - f2;
  const [c0, c1, c2] = PALETTE_BACKGROUNDS[0];
  const dr1 = (r1 * f1 + c0 * o1) - (r2 * f2 + c0 * o2);
  const dg1 = (g1 * f1 + c1 * o1) - (g2 * f2 + c1 * o2);
  const db1 = (b1 * f1 + c2 * o1) - (b2 * f2 + c2 * o2);
  const d1 = 0.299 * dr1 * dr1 + 0.587 * dg1 * dg1 + 0.114 * db1 * db1;
  if (a1 === 255 && a2 === 255) return d1;
  const [g0, g1b, g2b] = PALETTE_BACKGROUNDS[1];
  const dr2 = (r1 * f1 + g0 * o1) - (r2 * f2 + g0 * o2);
  const dg2 = (g1 * f1 + g1b * o1) - (g2 * f2 + g1b * o2);
  const db2 = (b1 * f1 + g2b * o1) - (b2 * f2 + g2b * o2);
  const d2 = 0.299 * dr2 * dr2 + 0.587 * dg2 * dg2 + 0.114 * db2 * db2;
  return d1 > d2 ? d1 : d2;
}

/** Measures non-transparent composited RMSE and 99th-percentile error on cream and green. */
export function measurePaletteError(orig, quant) {
  let worstRmse = 0;
  let worstP99 = 0;
  for (const bg of PALETTE_BACKGROUNDS) {
    let sumSq = 0;
    const errs = [];
    for (let i = 0; i < orig.length; i += 4) {
      const a1 = orig[i + 3] / 255;
      const a2 = quant[i + 3] / 255;
      if (a1 === 0 && a2 === 0) continue;
      const dr = (orig[i] * a1 + bg[0] * (1 - a1)) - (quant[i] * a2 + bg[0] * (1 - a2));
      const dg = (orig[i + 1] * a1 + bg[1] * (1 - a1)) - (quant[i + 1] * a2 + bg[1] * (1 - a2));
      const db = (orig[i + 2] * a1 + bg[2] * (1 - a1)) - (quant[i + 2] * a2 + bg[2] * (1 - a2));
      const w2 = 0.299 * dr * dr + 0.587 * dg * dg + 0.114 * db * db;
      sumSq += w2;
      errs.push(Math.sqrt(w2));
    }
    if (errs.length === 0) continue;
    errs.sort((a, b) => a - b);
    const rmse = Math.sqrt(sumSq / errs.length);
    const p99 = errs[Math.min(errs.length - 1, Math.floor(errs.length * 0.99))];
    if (rmse > worstRmse) worstRmse = rmse;
    if (p99 > worstP99) worstP99 = p99;
  }
  return { rmse: worstRmse, p99: worstP99 };
}

function quantizeHistogram(rgba, width, height, entries, hasTransparent, maxColors, maxTrans, snapD2, iters) {
  const n = width * height;
  const budget = maxColors - (hasTransparent ? 1 : 0);

  const makeBox = (items, isOpaque) => {
    let sw = 0, spr = 0, spg = 0, spb = 0, sa = 0;
    for (const e of items) {
      sw += e.w; spr += e.pr * e.w; spg += e.pg * e.w; spb += e.pb * e.w; sa += e.a * e.w;
    }
    const ma = isOpaque ? 255 : sa / sw;
    const inv = 255 / ma;
    const mr = Math.min(255, Math.max(0, (spr / sw) * inv));
    const mg = Math.min(255, Math.max(0, (spg / sw) * inv));
    const mb = Math.min(255, Math.max(0, (spb / sw) * inv));
    const mpr = spr / sw, mpg = spg / sw, mpb = spb / sw;
    let sse = 0, vr = 0, vg = 0, vb = 0, va = 0;
    for (const e of items) {
      sse += compositedDist2(e.r, e.g, e.b, e.a, mr, mg, mb, ma) * e.w;
      vr += 0.299 * (e.pr - mpr) ** 2 * e.w;
      vg += 0.587 * (e.pg - mpg) ** 2 * e.w;
      vb += 0.114 * (e.pb - mpb) ** 2 * e.w;
      va += 0.4 * (e.a - ma) ** 2 * e.w;
    }
    const axis = vr >= vg && vr >= vb && vr >= va ? 0 : vg >= vb && vg >= va ? 1 : vb >= va ? 2 : 3;
    return { items, isOpaque, mpr, mpg, mpb, mr, mg, mb, ma, sse, axis };
  };

  let pal;
  if (entries.length <= budget) {
    pal = entries.map((e) => ({ r: e.r, g: e.g, b: e.b, a: e.a, isOpaque: e.a === 255 }));
  } else {
    const opaque = entries.filter((e) => e.a === 255);
    const trans = entries.filter((e) => e.a < 255);
    const boxes = [];
    if (opaque.length) boxes.push(makeBox(opaque, true));
    if (trans.length) boxes.push(makeBox(trans, false));
    let transCount = trans.length ? 1 : 0;

    while (boxes.length < budget) {
      let bestIdx = -1, bestSse = 0;
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        if (b.items.length <= 1) continue;
        if (!b.isOpaque && transCount >= maxTrans) continue;
        if (b.sse > bestSse) { bestSse = b.sse; bestIdx = i; }
      }
      if (bestIdx === -1) break;
      const box = boxes[bestIdx];
      const prop = box.axis === 0 ? 'pr' : box.axis === 1 ? 'pg' : box.axis === 2 ? 'pb' : 'a';
      const pivot = box.axis === 0 ? box.mpr : box.axis === 1 ? box.mpg : box.axis === 2 ? box.mpb : box.ma;
      const left = [], right = [];
      for (const e of box.items) (e[prop] <= pivot ? left : right).push(e);
      if (!left.length || !right.length) {
        box.items.sort((a, b) => a[prop] - b[prop]);
        const mid = box.items.length >> 1;
        left.length = 0; right.length = 0;
        for (let i = 0; i < box.items.length; i++) (i < mid ? left : right).push(box.items[i]);
      }
      boxes.splice(bestIdx, 1, makeBox(left, box.isOpaque), makeBox(right, box.isOpaque));
      if (!box.isOpaque) transCount++;
    }
    pal = boxes.map((b) => ({
      r: Math.round(b.mr), g: Math.round(b.mg), b: Math.round(b.mb),
      a: b.isOpaque ? 255 : Math.max(1, Math.min(254, Math.round(b.ma))),
      isOpaque: b.isOpaque,
    }));

    const K = pal.length;
    const sw = new Float64Array(K), spr = new Float64Array(K), spg = new Float64Array(K), spb = new Float64Array(K), sa = new Float64Array(K);
    for (let it = 0; it < iters; it++) {
      sw.fill(0); spr.fill(0); spg.fill(0); spb.fill(0); sa.fill(0);
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        const needOp = e.a === 255;
        let best = 0, bestD = Infinity;
        for (let k = 0; k < K; k++) {
          const p = pal[k];
          if (needOp && !p.isOpaque) continue;
          const d = compositedDist2(e.r, e.g, e.b, e.a, p.r, p.g, p.b, p.a);
          if (d < bestD) { bestD = d; best = k; }
        }
        sw[best] += e.w; spr[best] += e.pr * e.w; spg[best] += e.pg * e.w; spb[best] += e.pb * e.w; sa[best] += e.a * e.w;
      }
      for (let k = 0; k < K; k++) {
        if (!sw[k]) continue;
        const p = pal[k];
        const ma = p.isOpaque ? 255 : sa[k] / sw[k];
        const inv = 255 / ma;
        p.a = p.isOpaque ? 255 : Math.max(1, Math.min(254, Math.round(ma)));
        p.r = Math.max(0, Math.min(255, Math.round((spr[k] / sw[k]) * inv)));
        p.g = Math.max(0, Math.min(255, Math.round((spg[k] / sw[k]) * inv)));
        p.b = Math.max(0, Math.min(255, Math.round((spb[k] / sw[k]) * inv)));
      }
    }
  }

  // Sort palette so transparent and semi-transparent entries come first (short tRNS chunk).
  const dedup = [];
  const seen = new Set();
  const add = (p) => {
    const k = ((p.r << 24) | (p.g << 16) | (p.b << 8) | p.a) >>> 0;
    if (!seen.has(k)) { seen.add(k); dedup.push(p); }
  };
  if (hasTransparent) add({ r: 0, g: 0, b: 0, a: 0 });
  for (const p of pal.filter((p) => p.a > 0 && p.a < 255).sort((a, b) => a.a - b.a)) add(p);
  for (const p of pal.filter((p) => p.a === 255).sort((a, b) => (0.299 * a.r + 0.587 * a.g + 0.114 * a.b) - (0.299 * b.r + 0.587 * b.g + 0.114 * b.b))) add(p);
  if (dedup.length === 0) dedup.push({ r: 0, g: 0, b: 0, a: 0 });

  const lookup = new Map();
  const start = hasTransparent ? 1 : 0;
  for (const e of entries) {
    const needOp = e.a === 255;
    let best = start, bestD = Infinity;
    for (let k = start; k < dedup.length; k++) {
      const p = dedup[k];
      if (needOp && p.a < 255) continue;
      const d = compositedDist2(e.r, e.g, e.b, e.a, p.r, p.g, p.b, p.a);
      if (d < bestD) { bestD = d; best = k; }
    }
    lookup.set(((e.r << 24) | (e.g << 16) | (e.b << 8) | e.a) >>> 0, best);
  }

  const indices = new Uint8Array(n);
  const out = new Uint8Array(rgba.length);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const o = i * 4;
      const a = rgba[o + 3];
      if (a === 0) { indices[i] = 0; continue; }
      const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
      let idx = lookup.get(((r << 24) | (g << 16) | (b << 8) | a) >>> 0);
      if (snapD2 > 0) {
        const left = x > 0 ? indices[i - 1] : -1;
        const top = y > 0 ? indices[i - width] : -1;
        const pl = left >= 0 ? dedup[left] : null;
        const pt = top >= 0 ? dedup[top] : null;
        const dl = pl && (a < 255 || pl.a === 255) ? compositedDist2(r, g, b, a, pl.r, pl.g, pl.b, pl.a) : Infinity;
        const dt = pt && (a < 255 || pt.a === 255) ? compositedDist2(r, g, b, a, pt.r, pt.g, pt.b, pt.a) : Infinity;
        if (dl <= snapD2 && dl <= dt) idx = left;
        else if (dt <= snapD2) idx = top;
      }
      indices[i] = idx;
      const p = dedup[idx];
      out[o] = p.r; out[o + 1] = p.g; out[o + 2] = p.b; out[o + 3] = p.a;
    }
  }
  return { palette: dedup, indices, out };
}

/** Encodes indexed pixels and a <=256 RGBA palette into a colour-type-3 PNG (PLTE + optional tRNS). */
function encodeIndexedPng(indices, palette, width, height, thorough) {
  const depth = palette.length <= 2 ? 1 : palette.length <= 4 ? 2 : palette.length <= 16 ? 4 : 8;
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  ihdr.set([depth, 3, 0, 0, 0], 8);
  const plte = new Uint8Array(palette.length * 3);
  let trnsLen = 0;
  for (let i = 0; i < palette.length; i++) {
    plte[i * 3] = palette[i].r;
    plte[i * 3 + 1] = palette[i].g;
    plte[i * 3 + 2] = palette[i].b;
    if (palette[i].a < 255) trnsLen = i + 1;
  }
  const perByte = 8 / depth;
  const rowBytes = Math.ceil((width * depth) / 8);
  const raw = new Uint8Array(height * (rowBytes + 1));
  for (let y = 0; y < height; y++) {
    const ro = y * (rowBytes + 1);
    raw[ro] = 0;
    if (depth === 8) {
      raw.set(indices.subarray(y * width, (y + 1) * width), ro + 1);
    } else {
      for (let x = 0; x < width; x++) {
        const byteIdx = ro + 1 + Math.floor(x / perByte);
        const shift = (perByte - 1 - (x % perByte)) * depth;
        raw[byteIdx] |= indices[y * width + x] << shift;
      }
    }
  }
  let best = null;
  const strategies = thorough ? [constants.Z_DEFAULT_STRATEGY, constants.Z_RLE, constants.Z_FILTERED] : [constants.Z_DEFAULT_STRATEGY];
  for (const strategy of strategies) {
    const z = deflateSync(raw, { level: 9, memLevel: 9, strategy });
    if (!best || z.length < best.length) best = z;
  }
  const chunks = [PNG_SIGNATURE, chunk('IHDR', ihdr), chunk('PLTE', plte)];
  if (trnsLen > 0) {
    const trns = new Uint8Array(trnsLen);
    for (let i = 0; i < trnsLen; i++) trns[i] = palette[i].a;
    chunks.push(chunk('tRNS', trns));
  }
  chunks.push(chunk('IDAT', new Uint8Array(best)), chunk('IEND', new Uint8Array(0)));
  return concat(chunks);
}

/**
 * Writes an indexed palette PNG (colour type 3, <=256 entries, tRNS alpha table)
 * when the perceptual error on cream and green stays within PALETTE_MAX_RMSE and
 * PALETTE_MAX_P99; otherwise falls back to a full-colour RGBA PNG.
 */
export function encodePalettePng(rgba, width, height, thorough = true) {
  const map = new Map();
  let hasTransparent = false;
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3];
    if (a === 0) { hasTransparent = true; continue; }
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    const key = ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
    const e = map.get(key);
    if (e) e.w++;
    else map.set(key, { r, g, b, a, pr: (r * a) / 255, pg: (g * a) / 255, pb: (b * a) / 255, w: 1 });
  }
  const entries = [...map.values()];
  if (entries.length + (hasTransparent ? 1 : 0) <= 256) {
    const exact = quantizeHistogram(rgba, width, height, entries, hasTransparent, 256, 256, 0, 0);
    return encodeIndexedPng(exact.indices, exact.palette, width, height, thorough);
  }
  const tiers = thorough
    ? [[32, 8, 25], [48, 12, 25], [64, 14, 25], [96, 18, 25], [144, 24, 16], [256, 48, 0]]
    : [[96, 18, 25], [256, 48, 0]];
  const iters = thorough ? 4 : 2;
  for (const [maxColors, maxTrans, snapD2] of tiers) {
    const q = quantizeHistogram(rgba, width, height, entries, hasTransparent, maxColors, maxTrans, snapD2, iters);
    const err = measurePaletteError(rgba, q.out);
    if (err.rmse <= PALETTE_MAX_RMSE && err.p99 <= PALETTE_MAX_P99) {
      return encodeIndexedPng(q.indices, q.palette, width, height, thorough);
    }
  }
  return encodePng(rgba, width, height, thorough);
}

/** The shipped copy of one menu picture. Throws when its source PNG is missing. */
export function buildThumbnail(key, thorough = true) {
  const source = decodePng(new Uint8Array(readFileSync(join(THUMBS_DIR, `${key}.png`))));
  const size = Math.min(THUMB_SIZE, source.width);
  return encodePalettePng(frameThumbnail(source, size), size, size, thorough);
}

// ---------------------------------------------------------------------------
// Vite plugin

/** A fingerprint of the source files, so the dev server rebuilds only after they change. */
function sourceStamp(dir) {
  if (!existsSync(dir)) return '';
  return readdirSync(dir).sort().map((f) => {
    const s = statSync(join(dir, f));
    return `${f}:${s.size}:${s.mtimeMs}`;
  }).join('|');
}

const ASSET_MANIFEST_ID = 'virtual:asset-manifest';
const RESOLVED_MANIFEST_ID = `\0${ASSET_MANIFEST_ID}`;

/** Inserts an 8-char SHA-256 content hash before a filename's extension. */
function hashedAssetName(logical, bytes) {
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 8);
  const dot = logical.lastIndexOf('.');
  return dot >= 0 ? `${logical.slice(0, dot)}.${hash}${logical.slice(dot)}` : `${logical}.${hash}`;
}

/**
 * Serves the split model packs (`models-base.bin`, `models-a<age>.bin`) and
 * `thumbs/*.png` from the dev server and writes content-hashed copies into the
 * production build (exported to the bundle via `virtual:asset-manifest`).
 * Neither exists in public/: they are made from art/ every time.
 * @returns {import('vite').Plugin}
 */
export function gameAssets() {
  const military = process.env.MEADOWMERE_MILITARY === '1';
  let isBuild = false;
  let outDir = 'dist';
  let built = null;
  let packs = null;
  const thumbs = new Map();
  const currentPacks = () => {
    const stamp = sourceStamp(MODELS_DIR) + statSync(PARTS_FILE).mtimeMs;
    if (!packs || packs.stamp !== stamp) packs = { stamp, ...buildModelPacks({ military }) };
    return packs;
  };
  const currentThumb = (key) => {
    const stamp = sourceStamp(THUMBS_DIR);
    let t = thumbs.get(key);
    if (!t || t.stamp !== stamp) {
      t = { stamp, bytes: buildThumbnail(key, false) }; // the dev server favours speed
      thumbs.set(key, t);
    }
    return t.bytes;
  };
  const ensureBuilt = () => {
    if (built) return built;
    const { files, missing } = buildModelPacks({ military });
    const packFiles = {};
    const thumbFiles = {};
    const assets = [];
    for (const [logical, pack] of files) {
      const fileName = hashedAssetName(logical, pack.bytes);
      packFiles[logical] = fileName;
      assets.push({ fileName, source: pack.bytes });
    }
    if (existsSync(LAND_FILE)) {
      const landBytes = new Uint8Array(readFileSync(LAND_FILE));
      const fileName = hashedAssetName('land.bin', landBytes);
      packFiles['land.bin'] = fileName;
      assets.push({ fileName, source: landBytes });
    }
    for (const key of packedThumbnails(military)) {
      const bytes = buildThumbnail(key);
      const fileName = hashedAssetName(`thumbs/${key}.png`, bytes);
      thumbFiles[key] = fileName;
      assets.push({ fileName, source: bytes });
    }
    built = { packFiles, thumbFiles, assets, missing };
    return built;
  };
  return {
    name: 'meadowmere-assets',
    configResolved(config) {
      isBuild = config.command === 'build';
      outDir = config.build.outDir;
    },
    buildStart() {
      built = null;
    },
    resolveId(id) {
      return id === ASSET_MANIFEST_ID ? RESOLVED_MANIFEST_ID : null;
    },
    load(id) {
      if (id !== RESOLVED_MANIFEST_ID) return null;
      if (!isBuild) return 'export const PACK_FILES = {};\nexport const THUMB_FILES = {};\n';
      const b = ensureBuilt();
      return `export const PACK_FILES = ${JSON.stringify(b.packFiles)};\nexport const THUMB_FILES = ${JSON.stringify(b.thumbFiles)};\n`;
    },
    configureServer(server) {
      const shown = new Set(packedThumbnails(military));
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0];
        let body = null;
        let type = '';
        const packMatch = /\/(models-(?:base|a[1-7]|festivals|landmarks|tower_of_light|wind_garden|sky_lift)\.bin)$/.exec(path);
        if (packMatch) {
          const p = currentPacks();
          if (p.missing.length) server.config.logger.warn(`[models] no GLB for: ${p.missing.join(', ')}`);
          const entry = p.files.get(packMatch[1]);
          if (entry) {
            body = entry.bytes;
            type = 'application/octet-stream';
          }
        } else {
          const m = /\/thumbs\/([a-z0-9_]+)\.png$/.exec(path);
          if (m && shown.has(m[1])) {
            body = currentThumb(m[1]);
            type = 'image/png';
          }
        }
        if (!body) return next();
        res.setHeader('Content-Type', type);
        res.setHeader('Cache-Control', 'no-cache');
        res.end(Buffer.from(body));
      });
    },
    transformIndexHtml(html) {
      if (!isBuild) return html;
      const b = ensureBuilt();
      const map = { base: b.packFiles[BASE_PACK_FILE], land: b.packFiles['land.bin'] };
      for (let age = 1; age <= 7; age++) map[age] = b.packFiles[agePackFile(age)];
      // Start fetching land, base models and the village's current age pack in parallel with the JS bundle.
      const script = `<script>(function(){var p=${JSON.stringify(map)},m=window.__mmPreload=Object.create(null),g=function(f){if(f&&!m[f])m[f]=fetch('./'+f).catch(function(){delete m[f];return null;});};g(p.land);g(p.base);try{var r=localStorage.getItem('meadowmere.save.v1');if(!r){g(p[1]);return;}var h=/"townhall(?:_([2-7]))?"/.exec(r);g(p[h&&h[1]?+h[1]:1]);}catch(e){g(p[1]);}})();</script>`;
      return html.replace('</head>', `${script}\n  </head>`);
    },
    generateBundle() {
      const b = ensureBuilt();
      if (b.missing.length) this.warn(`no GLB for: ${b.missing.join(', ')} (the game draws placeholder blocks)`);
      for (const { fileName, source } of b.assets) {
        this.emitFile({ type: 'asset', fileName, source });
      }
    },
    closeBundle() {
      // public/land.bin is copied by Vite into outDir; remove the unhashed copy so only land.<hash>.bin ships.
      if (isBuild && built?.packFiles['land.bin']) {
        rmSync(join(outDir, 'land.bin'), { force: true });
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Command line: node tools/assets.mjs <folder>

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const flag = process.argv[2] === '--military';
  const military = flag || process.env.MEADOWMERE_MILITARY === '1';
  const out = process.argv[flag ? 3 : 2];
  if (!out) {
    console.error('usage: node tools/assets.mjs [--military] <output folder>');
    process.exit(1);
  }
  mkdirSync(join(out, 'thumbs'), { recursive: true });
  const t0 = performance.now();
  const { files, missing, count } = buildModelPacks({ military });
  let packBytes = 0;
  for (const [fileName, pack] of files) {
    writeFileSync(join(out, fileName), pack.bytes);
    packBytes += pack.bytes.length;
    console.log(`${fileName}: ${pack.bytes.length} bytes, ${pack.count} models`);
  }
  console.log(`models total: ${packBytes} bytes, ${count} models, ${Math.round(performance.now() - t0)} ms`);
  if (missing.length) console.log(`missing: ${missing.join(', ')}`);
  const t1 = performance.now();
  let total = 0;
  for (const key of packedThumbnails(military)) {
    const png = buildThumbnail(key);
    total += png.length;
    writeFileSync(join(out, 'thumbs', `${key}.png`), png);
  }
  console.log(`thumbs: ${packedThumbnails(military).length} files, ${total} bytes, ${Math.round(performance.now() - t1)} ms`);
}
