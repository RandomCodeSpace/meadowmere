// Turns the Blender outputs in art/ into what the game ships:
//   models.bin        every model in one compact pack (format: src/render/pack.ts)
//   thumbs/<key>.png  the menu pictures, only the ones the menus show, 176 px
//
// Plain Node with no dependencies. The Vite plugin at the bottom runs it for
// `pnpm dev` and `pnpm build`, so the shipped files are always made from the
// GLBs and PNGs in art/ and cannot fall behind them. To look at the output:
//   node tools/assets.mjs [--military] <folder>
//   MEADOWMERE_MILITARY=1 pnpm dev  (optional art viewer at /tools/military.html)

import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, gzipSync, inflateSync, constants } from 'node:zlib';
import {
  LIT_COLORS, PACK_MAGIC, PACK_VERSION, allModelKeys, borderModelKeys, eraModelKeys, octDecode, roofColorsFor, thumbnailKeys,
} from '../src/render/pack.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PARTS_FILE = join(ROOT, 'art', 'parts.json');
export const MODELS_DIR = join(ROOT, 'art', 'models');
export const THUMBS_DIR = join(ROOT, 'art', 'thumbs');
/** Cards show a picture 44 to 60 CSS px wide, so 176 px covers a 3x screen; the one beside a building's name is a little larger. */
export const THUMB_SIZE = 176;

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
 * `lit` marks the vertices whose material is one of LIT_COLORS (they glow after dark),
 * and `roof` those whose material is one of `roofColors` (sRGB, see ROOF_COLORS).
 * @param {readonly number[]} [roofColors]
 * @returns {{ positions: Float64Array, normals: Float64Array, colors: Float64Array, lit: Uint8Array, roof: Uint8Array } | null}
 */
export function bakeGlb(bytes, roofColors = []) {
  const roofLinear = roofColors.map(hexLinear);
  const { json: gltf, bin } = readGlb(bytes);
  const positions = [];
  const normals = [];
  const colors = [];
  const lit = [];
  const roof = [];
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
        const glows = isLit(base) ? 1 : 0;
        const roofed = roofLinear.some((rgb) => sameColor(rgb, base)) ? 1 : 0;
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
          roof.push(roofed);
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
    lit: Uint8Array.from(lit), roof: Uint8Array.from(roof),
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

/** True when a material's base colour is one of the lit colours. */
function isLit(base) {
  return LIT_LINEAR.some((rgb) => sameColor(rgb, base));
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
    // A lit or roof vertex keeps its own table entry, even when a plain one shares its colour.
    const color = [0, 1, 2].map((c) => linearToSrgbByte(baked.colors[k * 3 + c]));
    if (baked.lit?.[k]) color.push(1);
    else if (baked.roof?.[k]) color.push(2);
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
  const roof = [];
  c.table.forEach((row, i) => {
    if (row[3] === 1) lit.push(i);
    if (row[3] === 2) roof.push(i);
  });
  const entry = { name, v: n, p: p.table.length, n: nt.table.length, c: c.table.length, min, max };
  if (lit.length > 0) entry.lit = lit;
  if (roof.length > 0) entry.roof = roof;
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

/**
 * Builds the model pack from art/models.
 * @param {{ compress?: boolean, military?: boolean }} [options] compress (default true) wraps it in gzip.
 * @returns {{ bytes: Uint8Array, missing: string[], count: number }}
 */
export function buildModelPack(options = {}) {
  const missing = [];
  const models = [];
  const parts = JSON.parse(readFileSync(PARTS_FILE, 'utf8'));
  const keys = [...allModelKeys(), ...Object.keys(parts).filter((key) => !key.startsWith('mil_'))];
  // The eras' looks the art has made so far; the rest are drawn as the last earlier look.
  keys.push(...eraModelKeys().filter((key) => readModel(key) !== null && !keys.includes(key)));
  // The scenery past the map's edge the art has made so far.
  keys.push(...borderModelKeys().filter((key) => readModel(key) !== null && !keys.includes(key)));
  if (options.military) keys.push(...militaryKeys());
  for (const key of keys) {
    const glb = readModel(key);
    const baked = glb && bakeGlb(glb, roofColorsFor(key));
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
  if (options.compress === false) return { bytes: raw, missing, count: models.length };
  const gz = new Uint8Array(gzipSync(raw, { level: 9 }));
  gz[9] = 0xff; // "unknown OS", so every machine makes the same bytes
  return { bytes: gz, missing, count: models.length };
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
 * Reads an 8-bit RGB or RGBA, non-interlaced PNG (what Blender writes).
 * @returns {{ width: number, height: number, rgba: Uint8Array }}
 */
export function decodePng(bytes) {
  for (let i = 0; i < 8; i++) if (bytes[i] !== PNG_SIGNATURE[i]) throw new Error('not a PNG file');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  let width = 0, height = 0, colorType = 0;
  const idat = [];
  while (offset < bytes.length) {
    const length = view.getUint32(offset);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    const body = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = view.getUint32(offset + 8);
      height = view.getUint32(offset + 12);
      const depth = body[8];
      colorType = body[9];
      if (depth !== 8 || (colorType !== 6 && colorType !== 2) || body[12] !== 0) {
        throw new Error('only 8-bit, non-interlaced RGB or RGBA PNGs are supported');
      }
    } else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    offset += 12 + length;
  }
  const channels = colorType === 6 ? 4 : 3;
  const data = inflateSync(concat(idat));
  const stride = width * channels;
  const pixels = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = data[y * (stride + 1)];
    const row = data.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? pixels[y * stride + x - channels] : 0;
      const b = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const c = x >= channels && y > 0 ? pixels[(y - 1) * stride + x - channels] : 0;
      const predict = filter === 0 ? 0 : filter === 1 ? a : filter === 2 ? b : filter === 3 ? (a + b) >> 1 : paeth(a, b, c);
      pixels[y * stride + x] = (row[x] + predict) & 0xff;
    }
  }
  if (channels === 4) return { width, height, rgba: pixels };
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    rgba.set(pixels.subarray(i * 3, i * 3 + 3), i * 4);
    rgba[i * 4 + 3] = 255;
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
      // Six bits per channel suppresses render noise without reducing alpha.
      pixels[c] = Math.max(0, Math.min(255, Math.round(value / 4) * 4));
    }
  }
  return pixels;
}

/** The shipped copy of one menu picture. Throws when its source PNG is missing. */
export function buildThumbnail(key, thorough = true) {
  const source = decodePng(new Uint8Array(readFileSync(join(THUMBS_DIR, `${key}.png`))));
  const size = Math.min(THUMB_SIZE, source.width);
  return encodePng(frameThumbnail(source, size), size, size, thorough);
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

/**
 * Serves models.bin and thumbs/*.png from the dev server and writes them into
 * the build. Neither exists in public/: they are made from art/ every time.
 * @returns {import('vite').Plugin}
 */
export function gameAssets() {
  const military = process.env.MEADOWMERE_MILITARY === '1';
  let pack = null;
  const thumbs = new Map();
  const currentPack = () => {
    const stamp = sourceStamp(MODELS_DIR) + statSync(PARTS_FILE).mtimeMs;
    if (!pack || pack.stamp !== stamp) pack = { stamp, ...buildModelPack({ military }) };
    return pack;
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
  return {
    name: 'meadowmere-assets',
    configureServer(server) {
      const shown = new Set(packedThumbnails(military));
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0];
        let body = null;
        let type = '';
        if (path.endsWith('/models.bin')) {
          const p = currentPack();
          if (p.missing.length) server.config.logger.warn(`[models] no GLB for: ${p.missing.join(', ')}`);
          body = p.bytes;
          type = 'application/octet-stream';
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
    generateBundle() {
      const { bytes, missing } = buildModelPack({ military });
      if (missing.length) this.warn(`no GLB for: ${missing.join(', ')} (the game draws placeholder blocks)`);
      this.emitFile({ type: 'asset', fileName: 'models.bin', source: bytes });
      for (const key of packedThumbnails(military)) {
        this.emitFile({ type: 'asset', fileName: `thumbs/${key}.png`, source: buildThumbnail(key) });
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
  const { bytes, missing, count } = buildModelPack({ military });
  writeFileSync(join(out, 'models.bin'), bytes);
  console.log(`models.bin: ${bytes.length} bytes, ${count} models, ${Math.round(performance.now() - t0)} ms`);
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
