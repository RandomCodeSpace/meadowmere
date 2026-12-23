// The model pack and the shipped thumbnails, checked against their sources in art/.

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import parts from '../art/parts.json';
import buildSource from '../src/ui/build.ts?raw';
import hudSource from '../src/ui/hud.ts?raw';
import {
  ALL_PACK_FILES, BASE_PACK_FILE, FESTIVAL_PACK_FILE, LANDMARK_PACK_FILE, agePackFile, allModelKeys, greatWorkModelKeys, greatWorkOf, greatWorkPackFile, isFestivalModel, isLandmarkModel,
  landmarkModelKeys, decodePack, isGzip, packAgeOf, thumbnailKeys,
} from '../src/render/pack';
import { BUILDINGS, CITIZEN_BODIES, CITIZEN_HEADS, ERAS, FAR_MODELS, GREAT_WORK_KINDS, type BuildingKind } from '../src/sim/defs';
import { LAST_AGE, citizenModel, cornerModel, lookKeys, lookModel, lookOf } from '../src/sim/looks';
import {
  PALETTE_MAX_P99, PALETTE_MAX_RMSE, THUMB_SIZE, bakeGlb, buildModelPack, buildModelPacks, buildThumbnail, decodePng,
  encodePalettePng, encodePng, measurePaletteError, packedThumbnails, readModel,
} from '../tools/assets.mjs';

/** What the game did before the pack: GLTFLoader, then this bake (src/render/models.ts at f9f06e9). */
async function referenceBake(bytes: Uint8Array): Promise<THREE.BufferGeometry | null> {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const root = (await new GLTFLoader().parseAsync(buffer, '')).scene;
  const parts: THREE.BufferGeometry[] = [];
  root.updateMatrixWorld(true);
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    let g = mesh.geometry.clone();
    g.applyMatrix4(mesh.matrixWorld);
    if (g.index) g = g.toNonIndexed();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const base = (material as THREE.MeshStandardMaterial | undefined)?.color ?? new THREE.Color(1, 1, 1);
    const position = g.getAttribute('position');
    const normal = g.getAttribute('normal');
    const existing = g.getAttribute('color');
    const out = new THREE.BufferGeometry();
    const n = position.count;
    const p = new Float32Array(n * 3);
    const nn = new Float32Array(n * 3);
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      p.set([position.getX(i), position.getY(i), position.getZ(i)], i * 3);
      nn.set([normal.getX(i), normal.getY(i), normal.getZ(i)], i * 3);
      c.set([
        base.r * (existing ? existing.getX(i) : 1),
        base.g * (existing ? existing.getY(i) : 1),
        base.b * (existing ? existing.getZ(i) : 1),
      ], i * 3);
    }
    out.setAttribute('position', new THREE.BufferAttribute(p, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nn, 3));
    out.setAttribute('color', new THREE.BufferAttribute(c, 3));
    parts.push(out);
  });
  if (parts.length === 0) return null;
  return parts.length === 1 ? parts[0]! : mergeGeometries(parts, false);
}

function srgb(linear: number): number {
  const x = Math.min(1, Math.max(0, linear));
  return x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055;
}

const own = new Set(allModelKeys());
const shipped = Object.fromEntries(Object.entries(parts).filter(([key]) => own.has(key.split('__')[0]!)));
const keys = [...own, ...Object.keys(shipped)];

describe('model pack', () => {
  it('has a GLB for every model the game draws', () => {
    for (const key of keys) expect(readModel(key), key).not.toBeNull();
  });

  it('only packs military models, moving parts and thumbnails on request', () => {
    const militaryKeys = (keys: string[]) => keys.filter((key) => key.startsWith('mil_'));
    for (const military of [false, true]) {
      const { bytes, missing } = buildModelPack({ compress: false, military });
      expect(missing).toEqual([]);
      const models = decodePack(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
      const keys = militaryKeys(models.map((m) => m.name));
      const thumbs = militaryKeys(packedThumbnails(military));
      if (!military) {
        expect(keys).toEqual([]);
        expect(thumbs).toEqual([]);
        continue;
      }
      expect(keys).toEqual(expect.arrayContaining(['mil_gatehouse', 'mil_gatehouse_far', 'mil_archer__bow', 'mil_rider__horse']));
      expect(thumbs).toEqual(keys.filter((key) => !key.includes('__') && !key.endsWith('_far')));
      const count = (name: string) => models.filter((m) => m.name === name || m.name.startsWith(name + '__'))
        .reduce((n, m) => n + m.positions.length, 0);
      for (const key of keys.filter((key) => key.endsWith('_far'))) {
        expect(count(key), key).toBeLessThan(count(key.slice(0, -4)) / 2);
      }
    }
  });

  it('holds the hand-made distance model of every tree, rock and bush that has one, and far fewer triangles in it', () => {
    const size = (name: string) => keys.filter((k) => k === name || k.startsWith(name + '__'))
      .reduce((n, k) => n + bakeGlb(readModel(k)!)!.positions.length / 9, 0);
    for (const model of FAR_MODELS) {
      expect(keys, model).toContain(model);
      expect(keys, model).toContain(`${model}_far`);
      const near = size(model);
      const far = size(`${model}_far`);
      expect(far, model).toBeLessThanOrEqual(60);
      expect(far, model).toBeLessThan(near / 2);
    }
  });

  it('ships every moving part at its hinge with its parent and matching distance model', () => {
    const { bytes } = buildModelPack({ compress: false });
    const models = decodePack(bytes.slice().buffer as ArrayBuffer);
    const packed = new Map(models.map((m) => [m.name, m]));
    expect(Object.fromEntries(models.filter((m) => m.part).map((m) => [m.name, m.part]))).toEqual(shipped);
    for (const [key, part] of Object.entries(shipped)) {
      const [parent, suffix] = key.split('__');
      expect(packed.has(parent!), key).toBe(true);
      expect(Math.hypot(...part.axis), key).toBeCloseTo(1);
      expect(part.pivot, key).toEqual([0, 0, 0]);
      expect(packed.get(key)!.positions.length, key).toBeGreaterThan(0);
      if (packed.has(`${parent}_far`)) expect(packed.get(`${parent}_far__${suffix}`)?.part).toEqual(part);
    }
    expect(packed.get('water_mill_a3__wheel')?.part?.axis).toEqual([1, 0, 0]);
    for (const key of lookKeys().filter((k) => k.startsWith('windmill'))) expect(packed.has(`${key}__sails`), key).toBe(true);
  });

  it('marks the window panes and lamp glass that glow after dark, and nothing else', () => {
    const { bytes } = buildModelPack({ compress: false });
    const models = decodePack(bytes.slice().buffer as ArrayBuffer);
    const lit = new Map(models.map((m) => [m.name, m.lit ? m.lit.reduce((a, b) => a + b, 0) : 0]));
    for (const key of ['cottage_a1', 'cottage_a3', 'cottage_a5', 'tavern_a4', 'townhall_a2', 'townhall_a5', 'school_a5', 'jetty_a5', 'bridge_a5', 'field_a5',
      'lamp_a1', 'lamp_a2', 'lamp_a3', 'lamp_a4', 'lamp_a5', 'lantern_post', 'floating_lantern']) {
      expect(lit.get(key), key).toBeGreaterThan(0);
    }
    for (const key of ['tree_oak', 'tree_pine', 'field_a2', 'road', 'rock', 'citizen_body_a1', 'citizen_head']) expect(lit.get(key) ?? 0, key).toBe(0);
    // The lamp at the door of a public building keeps its own colour; homes and pens have none.
    const own = new Set(models.filter((m) => m.lit?.includes(2)).map((m) => m.name));
    for (const kind of ['market', 'school', 'tavern', 'clock_tower', 'caravan_stop', 'barn', 'windmill', 'woodcutter_lodge', 'stonecutter_yard', 'bakery', 'sawmill', 'workshop', 'basket_weaver', 'water_mill'] as const) {
      for (const key of lookKeys().filter((k) => lookOf(k)?.kind === kind)) expect(own.has(key), key).toBe(true);
    }
    for (const key of ['cottage_a3', 'cottage_a4_2', 'townhall_a4', 'coop_a3', 'lamp_a4']) expect(own.has(key), key).toBe(false);
    // Every marked vertex came from a lit material, whatever its shading.
    for (const model of models) {
      if (!model.lit) continue;
      const baked = bakeGlb(readModel(model.name)!)!;
      for (let v = 0; v < model.lit.length; v++) expect(model.lit[v], model.name).toBe(baked.lit[v]);
    }
  });

  it('bakes each GLB exactly as GLTFLoader and the old bake did', async () => {
    for (const key of keys) {
      const bytes = readModel(key)!;
      const ours = bakeGlb(bytes)!;
      const ref = (await referenceBake(bytes))!;
      const names = [['position', ours.positions], ['normal', ours.normals], ['color', ours.colors]] as const;
      for (const [name, values] of names) {
        const expected = ref.getAttribute(name).array;
        expect(values.length, `${key} ${name}`).toBe(expected.length);
        let worst = 0;
        for (let i = 0; i < values.length; i++) worst = Math.max(worst, Math.abs(values[i]! - expected[i]!));
        expect(worst, `${key} ${name}`).toBeLessThan(1e-5);
      }
    }
  });

  it('decodes to the baked models within the quantisation steps', () => {
    const { bytes, missing } = buildModelPack({ compress: false });
    expect(missing).toEqual([]);
    const models = decodePack(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    expect(models.map((m) => m.name)).toEqual(keys);
    for (const model of models) {
      const baked = bakeGlb(readModel(model.name)!)!;
      const n = baked.positions.length / 3;
      expect(model.positions.length, model.name).toBe(n * 3);
      const box = new THREE.Box3().setFromArray(Array.from(baked.positions));
      const size = box.getSize(new THREE.Vector3());
      let pos = 0;
      let dot = 1;
      let colour = 0;
      for (let i = 0; i < n * 3; i += 3) {
        for (let c = 0; c < 3; c++) {
          const step = size.getComponent(c) / 65535;
          pos = Math.max(pos, Math.abs(model.positions[i + c]! - baked.positions[i + c]!) / (step || 1));
          colour = Math.max(colour, Math.abs(srgb(model.colors[i + c]!) - srgb(baked.colors[i + c]!)) * 255);
        }
        dot = Math.min(dot, model.normals[i]! * baked.normals[i]! + model.normals[i + 1]! * baked.normals[i + 1]! + model.normals[i + 2]! * baked.normals[i + 2]!);
      }
      expect(pos, `${model.name} position, in 16-bit steps`).toBeLessThanOrEqual(0.51);
      expect(dot, `${model.name} normal`).toBeGreaterThan(0.99999);
      expect(colour, `${model.name} colour, in sRGB levels`).toBeLessThanOrEqual(0.51);
    }
  });

  it('is shipped gzipped and refuses anything else', () => {
    expect(isGzip(buildModelPack().bytes)).toBe(true);
    expect(() => decodePack(new Uint8Array(16).buffer)).toThrow();
  });

  it('splits every model and moving part into exactly one base or age pack, with nothing missing for any era', () => {
    const { files, missing, count } = buildModelPacks({ compress: false });
    expect(missing).toEqual([]);
    expect([...files.keys()]).toEqual([...ALL_PACK_FILES]);

    const seen = new Map<string, string>();
    let total = 0;
    for (const [fileName, pack] of files) {
      const models = decodePack(pack.bytes.buffer.slice(pack.bytes.byteOffset, pack.bytes.byteOffset + pack.bytes.byteLength) as ArrayBuffer);
      expect(models.length, fileName).toBe(pack.count);
      total += models.length;
      for (const m of models) {
        expect(seen.has(m.name), `${m.name} appears in both ${seen.get(m.name)} and ${fileName}`).toBe(false);
        seen.set(m.name, fileName);
        const age = packAgeOf(m.name);
        const work = greatWorkOf(m.name);
        expect(fileName, m.name).toBe(work ? greatWorkPackFile(work) : isLandmarkModel(m.name) ? LANDMARK_PACK_FILE : isFestivalModel(m.name) ? FESTIVAL_PACK_FILE : age === 0 ? BASE_PACK_FILE : agePackFile(age));
        // Guard the base pack: no model with an `_a<1..7>` age suffix may ever land in models-base.bin.
        const suffixAge = /_a([1-7])(?:_[2-9])?(?:__|$)/.exec(m.name);
        if (suffixAge) {
          expect(
            fileName,
            `${m.name} has an age suffix but landed in ${fileName}; every *_a<1..7> model must go into models-a${suffixAge[1]}.bin`,
          ).toBe(agePackFile(Number(suffixAge[1])));
        }
      }
    }
    expect(total).toBe(count);
    // Every landmark at every step, light enough up close (its moving parts counted in) and from far away.
    for (const key of landmarkModelKeys()) expect(seen.get(key), key).toBe(LANDMARK_PACK_FILE);
    // And every Great Work, in a pack of its own.
    for (const kind of GREAT_WORK_KINDS) for (const key of greatWorkModelKeys(kind)) expect(seen.get(key), key).toBe(greatWorkPackFile(kind));
    for (const [file, near, far] of [[LANDMARK_PACK_FILE, 1500, 60], ...GREAT_WORK_KINDS.map((kind) => [greatWorkPackFile(kind), 2500, 80] as const)] as const) {
      const { bytes } = files.get(file)!;
      const heavy = new Map<string, number>();
      for (const m of decodePack(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)) {
        const whole = m.name.split('__')[0]!;
        heavy.set(whole, (heavy.get(whole) ?? 0) + m.positions.length / 9);
      }
      for (const [key, triangles] of heavy) expect(triangles, key).toBeLessThanOrEqual(key.endsWith('_far') ? far : near);
    }
    for (const key of keys) expect(seen.has(key), `missing ${key}`).toBe(true);
    // Every building, fence corner, street piece and villager age look lives in its exact age pack, never models-base.bin.
    for (let era = 0; era < ERAS.length; era++) {
      for (const kind of Object.keys(BUILDINGS) as BuildingKind[]) {
        const look = lookModel(kind, era);
        if (look) {
          const age = packAgeOf(look);
          expect(age).toBeGreaterThanOrEqual(1);
          expect(age).toBeLessThanOrEqual(LAST_AGE);
          expect(seen.get(look), `${kind} era ${era}`).toBe(agePackFile(age));
        }
        const corner = cornerModel(kind, era);
        if (corner && /_a[1-7]$/.test(corner)) {
          expect(seen.get(corner), `${kind} corner era ${era}`).toBe(agePackFile(packAgeOf(corner)));
        }
      }
    }
    for (let age = 1; age <= LAST_AGE; age++) {
      expect(seen.get(`ship_a${age}`), `ship_a${age}`).toBe(agePackFile(age));
      for (const template of [...CITIZEN_BODIES, ...CITIZEN_HEADS]) {
        if (!template.includes('#')) continue;
        const key = citizenModel(template, age);
        expect(seen.get(key), key).toBe(agePackFile(age));
      }
    }
    // Compressed split packs are all gzipped.
    const compressed = buildModelPacks({ compress: true });
    for (const [fileName, pack] of compressed.files) {
      expect(isGzip(pack.bytes), fileName).toBe(true);
    }
  });

  it('rejects truncated and corrupt packs', () => {
    const { bytes } = buildModelPack({ compress: false });
    const sliceBuf = (len: number): ArrayBuffer =>
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + len) as ArrayBuffer;

    // Helper to build a minimal pack header + JSON table + optional body.
    const makePack = (tableJson: string, count: number, body = new Uint8Array(0)): ArrayBuffer => {
      const table = new TextEncoder().encode(tableJson);
      const out = new Uint8Array(12 + table.length + body.length);
      const view = new DataView(out.buffer);
      view.setUint32(0, 0x4b504d4d, true); // "MMPK"
      view.setUint16(4, 1, true);
      view.setUint16(6, count, true);
      view.setUint32(8, table.length, true);
      out.set(table, 12);
      out.set(body, 12 + table.length);
      return out.buffer;
    };

    // Truncated header, truncated table, and truncated model payload.
    expect(() => decodePack(sliceBuf(8))).toThrow();
    expect(() => decodePack(sliceBuf(20))).toThrow();
    expect(() => decodePack(sliceBuf(bytes.length - 5))).toThrow();

    // Header claiming a table longer than the buffer.
    const shortTable = new Uint8Array(16);
    const stView = new DataView(shortTable.buffer);
    stView.setUint32(0, 0x4b504d4d, true);
    stView.setUint16(4, 1, true);
    stView.setUint16(6, 1, true);
    stView.setUint32(8, 1000, true);
    expect(() => decodePack(shortTable.buffer)).toThrow();

    // Non-array JSON table.
    expect(() => decodePack(makePack('{}', 0))).toThrow();
    expect(() => decodePack(makePack('null', 0))).toThrow();

    // Invalid counts (negative, fractional, string, or absurdly huge).
    const baseEntry = { name: 'cottage', v: 0, p: 0, n: 0, c: 0, min: [0, 0, 0], max: [1, 1, 1] };
    expect(() => decodePack(makePack(JSON.stringify([{ ...baseEntry, p: -1 }]), 1))).toThrow();
    expect(() => decodePack(makePack(JSON.stringify([{ ...baseEntry, v: 1.5 }]), 1))).toThrow();
    expect(() => decodePack(makePack(JSON.stringify([{ ...baseEntry, n: '3' }]), 1))).toThrow();
    expect(() => decodePack(makePack(JSON.stringify([{ ...baseEntry, c: -2 }]), 1))).toThrow();
    expect(() => decodePack(makePack(JSON.stringify([{ ...baseEntry, p: 1_000_000_000 }]), 1))).toThrow();
    expect(() => decodePack(makePack(JSON.stringify([{ ...baseEntry, min: [0, 0] }]), 1))).toThrow();

    // Trailing unexpected bytes.
    const withExtra = new Uint8Array(bytes.length + 1);
    withExtra.set(bytes);
    expect(() => decodePack(withExtra.buffer)).toThrow();
  });
});

describe('thumbnails', () => {
  it('ships exactly the pictures the menus can show', () => {
    // Every picture of a building comes through pictureOf (build.ts), which asks thumbnailOf + thumbFile for it. Plant uses the harvest icons.
    expect([...(hudSource + buildSource).matchAll(/thumbs\/([^"'`]+)\.png/g)]).toEqual([]);
    expect([...(hudSource + buildSource).matchAll(/thumbFile\(([^)]+)\)/g)].map((m) => m[1])).toEqual(['key']);
    expect(thumbnailKeys()).toContain('cottage_a1');
    expect(thumbnailKeys()).not.toContain('wheat_ripe');
    expect(thumbnailKeys()).toContain('townhall_a5');
    expect(thumbnailKeys()).toContain('road');
    expect(thumbnailKeys()).toContain('canal');
    expect(thumbnailKeys()).not.toContain('wheat_mid');
  });

  it(`are ${THUMB_SIZE} px PNGs made from art/thumbs`, () => {
    for (const key of thumbnailKeys()) {
      const png = decodePng(buildThumbnail(key, false));
      expect([png.width, png.height], key).toEqual([THUMB_SIZE, THUMB_SIZE]);
    }
  });

  it('writes PNGs that read back unchanged', () => {
    const w = 7;
    const h = 5;
    const rgba = new Uint8Array(w * h * 4).map((_, i) => (i * 37 + (i >> 3) * 11) & 0xff);
    for (const thorough of [false, true]) {
      const back = decodePng(encodePng(rgba, w, h, thorough));
      expect([back.width, back.height]).toEqual([w, h]);
      expect(Array.from(back.rgba)).toEqual(Array.from(rgba));
    }
  });

  it('round-trips indexed palette PNGs with transparency and falls back to RGBA when error is visible', () => {
    // Test 1-, 2-, 4- and 8-bit indexed depths (2, 4, 16, and 60 distinct colours including transparent and semi-transparent).
    for (const count of [2, 4, 16, 60]) {
      const w = 13;
      const h = 7;
      const palette: [number, number, number, number][] = [[0, 0, 0, 0]];
      for (let i = 1; i < count; i++) {
        const alpha = i % 3 === 1 ? Math.min(254, 40 + i * 3) : 255;
        palette.push([(i * 53) & 0xff, (i * 97) & 0xff, (i * 149) & 0xff, alpha]);
      }
      const rgba = new Uint8Array(w * h * 4);
      for (let p = 0; p < w * h; p++) {
        const c = palette[p % palette.length]!;
        rgba.set(c, p * 4);
      }
      for (const thorough of [false, true]) {
        const png = encodePalettePng(rgba, w, h, thorough);
        // Colour type at IHDR byte 9 (offset 8 sig + 8 chunk header + 9 = 25) must be 3 (indexed).
        expect(png[25], `count=${count}`).toBe(3);
        const back = decodePng(png);
        expect([back.width, back.height]).toEqual([w, h]);
        expect(Array.from(back.rgba)).toEqual(Array.from(rgba));
      }
    }

    // A smooth rainbow with >256 distinct saturated hues cannot fit 256 colours within the error limit
    // and must fall back cleanly to a full-colour RGBA PNG (colour type 6) that reads back unchanged.
    const rw = 48;
    const rh = 48;
    const rainbow = new Uint8Array(rw * rh * 4);
    for (let y = 0; y < rh; y++) {
      for (let x = 0; x < rw; x++) {
        const o = (y * rw + x) * 4;
        rainbow[o] = Math.round((x / (rw - 1)) * 255);
        rainbow[o + 1] = Math.round((y / (rh - 1)) * 255);
        rainbow[o + 2] = ((x * 17 + y * 31) % 256);
        rainbow[o + 3] = 255;
      }
    }
    const fallbackPng = encodePalettePng(rainbow, rw, rh, true);
    expect(fallbackPng[25]).toBe(6);
    const back = decodePng(fallbackPng);
    expect(Array.from(back.rgba)).toEqual(Array.from(rainbow));
    expect(measurePaletteError(rainbow, back.rgba)).toEqual({ rmse: 0, p99: 0 });
  });

  it('ships all thumbnails compactly within the perceptual error limit', () => {
    const keys = thumbnailKeys();
    let total = 0;
    for (const key of keys) {
      const png = buildThumbnail(key, true);
      total += png.length;
      const decoded = decodePng(png);
      expect([decoded.width, decoded.height], key).toEqual([THUMB_SIZE, THUMB_SIZE]);
      expect([3, 6]).toContain(png[25]);
    }
    // Average below 4.2 KB per picture (under 700 KB for the original 169 pictures, scales cleanly as more art lands).
    expect(total / keys.length).toBeLessThan(4300);
    expect(PALETTE_MAX_RMSE).toBeLessThanOrEqual(6.5);
    expect(PALETTE_MAX_P99).toBeLessThanOrEqual(20);
  });
});
