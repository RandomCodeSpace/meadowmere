// The model pack and the shipped thumbnails, checked against their sources in art/.

import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import parts from '../art/parts.json';
import buildSource from '../src/ui/build.ts?raw';
import hudSource from '../src/ui/hud.ts?raw';
import {
  ERA_ROOF_COLORS, ROOF_COLORS, allModelKeys, decodePack, eraModelKeys, isGzip, modelKind, roofColorsFor, thumbnailKeys,
} from '../src/render/pack';
import { BUILDINGS, ERA_LOOKS, FAMILY_COLORS, FAR_MODELS, MODEL_VARIANTS, familyOf, type BuildingKind } from '../src/sim/defs';
import {
  THUMB_SIZE, bakeGlb, buildModelPack, buildThumbnail, decodePng, encodePng, packedThumbnails, readModel,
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

const keys = [...allModelKeys(), ...Object.keys(parts).filter((key) => !key.startsWith('mil_')), ...eraModelKeys()];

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
    const { bytes } = buildModelPack({ compress: false, military: true });
    const models = decodePack(bytes.slice().buffer as ArrayBuffer);
    const packed = new Map(models.map((m) => [m.name, m]));
    expect(Object.fromEntries(models.filter((m) => m.part).map((m) => [m.name, m.part]))).toEqual(parts);
    for (const [key, part] of Object.entries(parts)) {
      const [parent, suffix] = key.split('__');
      expect(packed.has(parent!), key).toBe(true);
      expect(Math.hypot(...part.axis), key).toBeCloseTo(1);
      expect(part.pivot, key).toEqual([0, 0, 0]);
      expect(packed.get(key)!.positions.length, key).toBeGreaterThan(0);
      if (packed.has(`${parent}_far`)) expect(packed.get(`${parent}_far__${suffix}`)?.part).toEqual(part);
    }
    // Home variants keep the original hinges, laundry, glowing panes and roof palette.
    for (const kind of ['cottage_2', 'cottage_3'] as const) {
      for (const model of MODEL_VARIANTS[kind]!) {
        for (const style of [null, ...ERA_LOOKS[kind]!]) {
          const suffix = style ? `_${style}` : '';
          const name = model + suffix;
          expect(modelKind(name)).toEqual({ kind, style });
          expect(roofColorsFor(name)).toEqual(roofColorsFor(kind + suffix));
          expect(packed.get(name)?.roof?.includes(1), name).toBe(true);
          expect(packed.get(name)?.lit?.includes(1), name).toBe(true);
          for (const part of kind === 'cottage_2' ? ['door', 'laundry'] : ['door']) {
            expect(packed.get(`${name}__${part}`)?.part, name).toEqual(packed.get(`${kind}__${part}`)!.part);
          }
        }
      }
    }
    expect(packed.get('water_mill__wheel')?.part?.axis).toEqual([1, 0, 0]);
    expect(packed.get('windmill__sails')?.part?.offset).toEqual([0, 1.85, 0.7]);
  });

  it('marks the window panes and lamp glass that glow after dark, and nothing else', () => {
    const { bytes } = buildModelPack({ compress: false });
    const models = decodePack(bytes.slice().buffer as ArrayBuffer);
    const lit = new Map(models.map((m) => [m.name, m.lit ? m.lit.reduce((a, b) => a + b, 0) : 0]));
    for (const key of ['cottage', 'cottage_2', 'cottage_3', 'tavern', 'townhall', 'bakery', 'lamp', 'lantern_post', 'forager_hut', 'mine__lantern',
      'boathouse', 'water_mill', 'basket_weaver', 'duck_house', 'floating_lantern']) {
      expect(lit.get(key), key).toBeGreaterThan(0);
    }
    for (const key of ['tree_oak', 'tree_pine', 'field', 'road', 'well', 'rock', 'citizen_body']) expect(lit.get(key) ?? 0, key).toBe(0);
    // Every marked vertex came from a lit material, whatever its shading.
    for (const model of models) {
      if (!model.lit) continue;
      const baked = bakeGlb(readModel(model.name)!)!;
      for (let v = 0; v < model.lit.length; v++) expect(model.lit[v], model.name).toBe(baked.lit[v]);
    }
  });

  it('marks the roofs to paint in family colours, in every look, and nothing else', () => {
    const { bytes } = buildModelPack({ compress: false });
    const models = decodePack(bytes.slice().buffer as ArrayBuffer);
    const marked = new Map(models.map((m) => [m.name, m.roof ? m.roof.reduce((a, b) => a + b, 0) : 0]));
    const names = new Set(models.map((m) => m.name));
    expect(modelKind('cottage_2_stone')).toEqual({ kind: 'cottage_2', style: 'stone' });
    expect(modelKind('bakery__door')).toBeNull();
    expect(modelKind('tree_oak_2')).toBeNull();
    for (const [kind, colors] of Object.entries(ROOF_COLORS) as [BuildingKind, readonly number[]][]) {
      // Every kind with a roof to paint has a family colour to paint it.
      const family = familyOf(kind);
      expect(family && FAMILY_COLORS[family], kind).toBeTruthy();
      for (const name of [kind, ...(ERA_LOOKS[kind] ?? []).map((style) => `${kind}_${style}`)]) {
        if (!names.has(name)) continue;
        expect(marked.get(name), name).toBeGreaterThan(30);
      }
      // Each colour listed is one the model's art really uses (no slip of a digit).
      const baked = bakeGlb(readModel(kind)!, colors)!;
      for (const color of colors) {
        const one = bakeGlb(readModel(kind)!, [color])!;
        expect(one.roof.some((v) => v === 1), `${kind} #${color.toString(16)}`).toBe(true);
      }
      expect(baked.roof.some((v) => v === 1), kind).toBe(true);
    }
    for (const style of Object.keys(ERA_ROOF_COLORS)) expect(['timber', 'stone', 'brick']).toContain(style);
    // Nothing but buildings is marked, and a marked vertex is always one of its model's roof colours.
    for (const model of models) {
      if (!model.roof) continue;
      expect(modelKind(model.name), model.name).not.toBeNull();
      const baked = bakeGlb(readModel(model.name)!, roofColorsFor(model.name))!;
      for (let v = 0; v < model.roof.length; v++) expect(model.roof[v], model.name).toBe(baked.roof[v]);
    }
    for (const key of ['tree_oak', 'field', 'road', 'bench', 'fence', 'citizen_body', 'bakery__door']) expect(marked.get(key) ?? 0, key).toBe(0);
    expect(Object.keys(BUILDINGS)).toContain('cottage');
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
    // Every picture of a building comes through pictureOf (build.ts), which asks thumbnailOf for it. Plant uses the harvest icons.
    const uses = [...(hudSource + buildSource).matchAll(/thumbs\/([^"'`]+)\.png/g)].map((m) => m[1]);
    expect(uses).toEqual(['${key}']);
    expect(thumbnailKeys()).toContain('cottage');
    expect(thumbnailKeys()).not.toContain('wheat_ripe');
    expect(thumbnailKeys()).toContain('townhall');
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
});
