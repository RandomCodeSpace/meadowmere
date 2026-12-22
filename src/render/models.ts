// Loads the model pack (see pack.ts) and turns each model into one
// vertex-coloured geometry, so every model can be drawn with a single shared material.

import * as THREE from 'three';
import { BOUNDARY_CORNERS, BUILDINGS, STAND_INS, familyOf, type BuildingKind, type Family } from '../sim/defs';
import { lookOf } from '../sim/looks';
import { movesByItself } from './motion';
import { allModelKeys, decodePack, isGzip, type PackedModel } from './pack';
import { clusterTriangles, visibleTriangleSteps, type ViewSet } from './visible';

/** The pack's bytes, unwrapped from gzip when the server did not already do that. */
async function fetchPack(url: string, onProgress?: (done: number, total: number) => void): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  // Count the bytes as they arrive, for the loading bar. The length is only
  // the file's own when the server did not compress it on the way.
  const total = response.headers.get('Content-Encoding') ? 0 : Number(response.headers.get('Content-Length')) || 0;
  let buffer: ArrayBuffer;
  if (response.body && total > 0 && onProgress) {
    const bytes = new Uint8Array(total);
    const reader = response.body.getReader();
    let done = 0;
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      if (done + chunk.value.length > total) throw new Error(`${url}: longer than its Content-Length`);
      bytes.set(chunk.value, done);
      done += chunk.value.length;
      onProgress(done, total);
    }
    buffer = bytes.buffer.slice(0, done);
  } else {
    buffer = await response.arrayBuffer();
  }
  if (!isGzip(new Uint8Array(buffer))) return buffer;
  if (typeof DecompressionStream !== 'function') {
    throw new Error('This browser cannot decompress the model pack');
  }
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

/** A plain coloured block, used when a model file is missing so the game still runs. */
function placeholder(key: string): THREE.BufferGeometry {
  const def = (BUILDINGS as Record<string, { w: number; h: number } | undefined>)[key];
  const w = (def?.w ?? 1) * 0.8;
  const d = (def?.h ?? 1) * 0.8;
  const tall = key.startsWith('citizen') ? 0.4 : key.includes('_') || key === 'sprout' || key === 'field' ? 0.15 : 0.9;
  const g = new THREE.BoxGeometry(key.startsWith('citizen') ? 0.2 : w, tall, key.startsWith('citizen') ? 0.2 : d).toNonIndexed();
  g.translate(0, tall / 2, 0);
  g.deleteAttribute('uv');
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  const color = new THREE.Color().setHSL((hash % 360) / 360, 0.45, 0.55);
  const count = g.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colors.set([color.r, color.g, color.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

/** How long the background work that lightens models may run in one frame, in ms. */
const SLICE_MS = 2;

/** Background work making one model lighter: which triangles of `positions` show, filled into `target`. */
interface Job {
  key: string;
  target: THREE.BufferGeometry;
  views: ViewSet;
  res: number;
  farCell: number;
  /** Initialised lazily when the job starts so startup never blocks on clustering. */
  positions: Float32Array | null;
  /** The triangle of the full model each one came from (its colour and normal), or null when they are the same. */
  from: Int32Array | null;
  steps: Generator<void, Uint8Array> | null;
}

/** Merges base geometry and translated part geometries without cloning buffers or importing BufferGeometryUtils. */
function mergeWithOffsets(
  base: THREE.BufferGeometry,
  parts: readonly { geometry: THREE.BufferGeometry; offset: readonly [number, number, number] }[],
): THREE.BufferGeometry {
  let totalVerts = base.getAttribute('position').count;
  for (const p of parts) totalVerts += p.geometry.getAttribute('position').count;
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);

  const basePos = base.getAttribute('position').array as Float32Array;
  const baseNor = base.getAttribute('normal').array as Float32Array;
  const baseCol = base.getAttribute('color').array as Float32Array;
  positions.set(basePos, 0);
  normals.set(baseNor, 0);
  colors.set(baseCol, 0);
  let offset = basePos.length;

  for (const p of parts) {
    const pos = p.geometry.getAttribute('position').array as Float32Array;
    const nor = p.geometry.getAttribute('normal').array as Float32Array;
    const col = p.geometry.getAttribute('color').array as Float32Array;
    const ox = p.offset[0];
    const oy = p.offset[1];
    const oz = p.offset[2];
    for (let i = 0; i < pos.length; i += 3) {
      positions[offset + i] = pos[i]! + ox;
      positions[offset + i + 1] = pos[i + 1]! + oy;
      positions[offset + i + 2] = pos[i + 2]! + oz;
    }
    normals.set(nor, offset);
    colors.set(col, offset);
    offset += pos.length;
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return out;
}

/** Fills `job.target` with the triangles found to show. */
function finish(job: Job, full: THREE.BufferGeometry, keep: Uint8Array): void {
  let kept = 0;
  for (let t = 0; t < keep.length; t++) kept += keep[t]!;
  for (const name of ['position', 'normal', 'color']) {
    const attribute = full.getAttribute(name) as THREE.BufferAttribute | undefined;
    if (!attribute) continue;
    const size = attribute.itemSize;
    const stride = 3 * size;
    const src = name === 'position' ? job.positions! : attribute.array as Float32Array;
    const dst = new Float32Array(kept * stride);
    let o = 0;
    for (let t = 0; t < keep.length; t++) {
      if (!keep[t]) continue;
      const s = (name === 'position' || !job.from ? t : job.from[t]!) * stride;
      for (let k = 0; k < stride; k++) dst[o + k] = src[s + k]!;
      o += stride;
    }
    job.target.setAttribute(name, new THREE.BufferAttribute(dst, size));
  }
}

/**
 * Added to the red of every vertex that glows after dark (window panes, lamp
 * glass; see LIT_COLORS in pack.ts). Colours are otherwise at most 1, so the
 * valley's shaders tell a lit vertex by its red alone and take the mark off
 * again (see sky.ts). Every copy of a model (chunks, far models, merged parts)
 * carries the mark along with the colour.
 */
export const LIT_MARK = 2;

/**
 * Added to the blue of a building's vertices, in the same way: homes, and all
 * others. The shaders give each building its own shade, homes most of all, and
 * keep the seasons off it: copper is no leaf.
 */
export const BUILDING_MARK = 2;
export const HOME_MARK = 4;

/** A material the art gives every building of an age, and what it becomes on the buildings of each use. */
interface Paint { art: readonly number[]; use: Partial<Record<Family, number>> }
/**
 * Homes keep the calm material of their age. Everything else has the colour of
 * its use, the same family of colour in every age, so that a player who has
 * learned it once finds a shop or a workshop in a crowded town at a glance:
 * gold for the farm, green for the town's services, blue for workshops, rose for
 * animals, dark brown for stores, aqua by the water, and royal plum for the hall.
 */
const PAINTS: Record<number, readonly Paint[]> = {
  1: [{ art: [0xc99a45, 0xe8c267, 0xd9ae54, 0xf4d98b], use: { crafts: 0x8fa3ad, animals: 0xd9958a, services: 0x8fa65c, storage: 0xa07a52, water: 0x86b5ad } }],
  2: [{ art: [0x7a4a2a, 0xc98a4b, 0xa96b38, 0xdda05c], use: { hall: 0x6a4590, farm: 0xdcae42, services: 0x4d8350, animals: 0xc9786c, storage: 0x5b4636, crafts: 0x4a76a0, water: 0x3f9a9c } }],
  3: [{ art: [0x33465c, 0x6c8398, 0x566e84, 0x8299ac], use: { hall: 0x5e3a86, homes: 0x76808a, farm: 0xd2a23a, services: 0x35805a, animals: 0xc97a74, storage: 0x54433c, crafts: 0x3a6cb0, water: 0x2f979c } }],
  4: [
    { art: [0x7e2a2b, 0xd4552f, 0xa83a29, 0xee7a45], use: { hall: 0x5e3a86, homes: 0x6d727c, farm: 0xdca934, services: 0x2f8058, animals: 0xdd938c, storage: 0x4e413d, crafts: 0x3b6bb2, water: 0x2b9aa0 } },
    { art: [0xb34b36, 0xda6545, 0xc24e34], use: { hall: 0xe2cda4, services: 0xd3a765, crafts: 0x94604c, storage: 0x9a7458, farm: 0xcf9a5a } },
  ],
  5: [
    { art: [0x1e6e68, 0x46ae9e, 0x2f9084, 0x6cc8b4], use: { hall: 0x5e3a86, homes: 0xc8714c, farm: 0xe0b03c, animals: 0xdd8f9f, storage: 0x5a4a48, crafts: 0x3f74b8, water: 0x49b4d2 } },
    { art: [0x20525b], use: { hall: 0x46296b } },
  ],
};
const artColor = new THREE.Color();
const luma = (r: number, g: number, b: number): number => r * 0.2126 + g * 0.7152 + b * 0.0722;

/** Gives a building's roof (and brick) the colour of what it is for, keeping the shade of every tile. */
export function paintByUse(colors: Float32Array, age: number, family: Family | null): void {
  for (const { art, use } of PAINTS[age] ?? []) {
    const hex = family ? use[family] : undefined;
    if (hex === undefined) continue;
    const to = new THREE.Color().setHex(hex);
    let mid = 0;
    const from = art.map((a) => {
      artColor.setHex(a);
      mid += luma(artColor.r, artColor.g, artColor.b) / art.length;
      const l = Math.hypot(artColor.r, artColor.g, artColor.b);
      return [artColor.r / l, artColor.g / l, artColor.b / l] as const;
    });
    for (let o = 0; o < colors.length; o += 3) {
      const r = colors[o]!, g = colors[o + 1]!, b = colors[o + 2]!;
      const l = Math.hypot(r, g, b);
      if (l < 0.004 || !from.some((f) => Math.hypot(r / l - f[0], g / l - f[1], b / l - f[2]) < 0.022)) continue;
      const shade = Math.min(1.7, Math.pow(luma(r, g, b) / mid, 0.75));
      colors[o] = Math.min(1, to.r * shade);
      colors[o + 1] = Math.min(1, to.g * shade);
      colors[o + 2] = Math.min(1, to.b * shade);
    }
  }
}

/** Marks a building's vertices, but for lit ones and the plants on it (yellowish greens), which the seasons turn. */
export function markBuilding(colors: Float32Array, lit: Uint8Array | null, home: boolean): void {
  for (let v = 0; v < colors.length / 3; v++) {
    const r = colors[v * 3]!;
    const g = colors[v * 3 + 1]!;
    const b = colors[v * 3 + 2]!;
    if (lit?.[v] || (g > r * 1.15 && b < g * 0.55)) continue;
    colors[v * 3 + 2]! += home ? HOME_MARK : BUILDING_MARK;
  }
}

/**
 * Added to the green of what a villager wears that is not cloth: the cloth
 * (white in the art) takes the villager's own colour, an apron, a belt or a
 * shoe keeps its own (see `dyeCloth`).
 */
export const DYED_MARK = 2;

/** Marks every vertex of a villager's body that is not plain white, whatever its shading. */
export function markDyed(colors: Float32Array): void {
  for (let o = 0; o < colors.length; o += 3) {
    const r = colors[o]!, g = colors[o + 1]!, b = colors[o + 2]!;
    if (Math.max(r, g, b) - Math.min(r, g, b) > 0.02 * Math.max(r, g, b)) colors[o + 1]! += DYED_MARK;
  }
}

/** Gives a material of the valley for instanced people the colours of `markDyed`: only unmarked cloth takes the instance's colour. */
export function dyeCloth<T extends THREE.Material>(material: T): T {
  const patch = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    patch.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader.replace(
      '#include <color_vertex>', '#include <color_vertex>\nif (color.g > 1.5) vColor.rgb = vec3(color.r, color.g - 2.0, color.b);',
    );
  };
  material.customProgramCacheKey = () => 'wild-cloth';
  return material;
}

/** Takes every mark off a colour again, for materials that draw a building without the valley's shaders. */
export const UNMARK_VERTEX = /* glsl */ `
  #ifdef USE_COLOR
    if (color.r > 1.5) vColor.r -= 2.0;
    if (color.b > 1.5) vColor.b -= 2.0 * floor(color.b * 0.5);
  #endif
`;

export interface ModelPart {
  key: string;
  axis: THREE.Vector3;
  rest: THREE.Matrix4;
  idle: boolean;
}

export class ModelLibrary {
  readonly parts = new Map<string, ModelPart[]>();
  /** Only used while a single instance is reacting. */
  readonly bases = new Map<string, THREE.BufferGeometry>();
  /** Buildings with continuously moving parts omit those triangles in chunk draws. */
  readonly still = new Map<string, THREE.BufferGeometry>();
  private geometries = new Map<string, THREE.BufferGeometry>();
  /** What the screen draws of each model (see `screen`). */
  private screens = new Map<string, THREE.BufferGeometry>();
  private fars = new Map<string, THREE.BufferGeometry>();
  private queue: Job[] = [];
  /** Model keys that fell back to a placeholder block. */
  readonly missing: string[] = [];

  /** True when the pack held a model for this key (not a placeholder). */
  has(key: string): boolean {
    return this.geometries.has(key) && !this.missing.includes(key);
  }

  /** The hand-made distance model of `key` (`<key>_far`) when the pack has one, else null. */
  handFar(key: string): THREE.BufferGeometry | null {
    const far = `${key}_far`;
    return this.has(far) ? this.get(far) : null;
  }

  get(key: string): THREE.BufferGeometry {
    let g = this.geometries.get(key);
    if (!g) {
      g = placeholder(key);
      this.geometries.set(key, g);
    }
    return g;
  }

  /**
   * The model as the screen draws it. To begin with this is the whole model;
   * once `lighten` has worked through it, the same geometry holds only the
   * triangles the camera can see. Shadows are drawn from `get`.
   */
  screen(key: string): THREE.BufferGeometry {
    return this.derived(this.screens, key);
  }

  /**
   * A coarser model for when it is small on screen (zoomed far out). The
   * whole model until `lighten` has made it.
   */
  far(key: string): THREE.BufferGeometry {
    return this.derived(this.fars, key);
  }

  private derived(map: Map<string, THREE.BufferGeometry>, key: string): THREE.BufferGeometry {
    let g = map.get(key);
    if (!g) {
      const full = this.get(key);
      g = new THREE.BufferGeometry();
      // Shares the full model's buffers until the lighter ones are ready.
      for (const name of ['position', 'normal', 'color']) {
        const attribute = full.getAttribute(name);
        if (attribute) g.setAttribute(name, attribute);
      }
      if (!full.boundingBox) full.computeBoundingBox();
      if (!full.boundingSphere) full.computeBoundingSphere();
      g.boundingBox = full.boundingBox!.clone();
      g.boundingSphere = full.boundingSphere!.clone();
      map.set(key, g);
    }
    return g;
  }

  /**
   * Works out, a few milliseconds a frame in the background, which triangles
   * of these models the camera can never see (see visible.ts), and leaves them
   * out of what `screen` draws: nothing changes on screen when that lands.
   * Then makes the coarser `far` models, merging vertices `farCell` apart,
   * for the models that have no hand-made one (see `handFar`).
   */
  lighten(keys: readonly string[], views: ViewSet, res: number, farCell: number, farRes: number): void {
    const usable = keys.filter((key) => this.geometries.has(key) && !this.missing.includes(key));
    for (const key of usable) {
      this.queue.push({ key, target: this.screen(key), views, res, farCell: 0, positions: null, from: null, steps: null });
    }
    for (const key of usable) {
      if (this.handFar(key)) continue;
      this.queue.push({ key, target: this.far(key), views, res: farRes, farCell, positions: null, from: null, steps: null });
    }
    if (this.queue.length > 0) this.scheduleWork(150);
  }

  private scheduleWork(delay = 0): void {
    const ric = (typeof window !== 'undefined'
      ? (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback
      : undefined);
    if (delay > 0) {
      setTimeout(() => this.scheduleWork(0), delay);
    } else if (ric) {
      ric(this.work, { timeout: 100 });
    } else {
      setTimeout(this.work, 8);
    }
  }

  private advanceJob(): void {
    const job = this.queue[0]!;
    if (!job.steps) {
      const fullPos = this.get(job.key).getAttribute('position').array as Float32Array;
      if (job.farCell > 0) {
        const coarse = clusterTriangles(fullPos, job.farCell);
        job.positions = coarse.positions;
        job.from = coarse.from;
      } else {
        job.positions = fullPos;
      }
      job.steps = visibleTriangleSteps(job.positions, job.views, job.res);
    }
    const step = job.steps.next();
    if (!step.done) return;
    this.queue.shift();
    finish(job, this.get(job.key), step.value);
  }

  private work = (): void => {
    const until = performance.now() + SLICE_MS;
    while (this.queue.length > 0 && performance.now() < until) {
      this.advanceJob();
    }
    if (this.queue.length > 0) this.scheduleWork(0);
  };

  /** Runs any remaining background lightening jobs to completion now. Used by deterministic checks. */
  finishLightening(): void {
    while (this.queue.length > 0) this.advanceJob();
  }

  /** True while models are still being made lighter. */
  get lightening(): boolean {
    return this.queue.length > 0;
  }

  /** Triangles of a model: whole, as the screen draws it, and zoomed far out. */
  triangles(key: string): { full: number; screen: number; far: number } {
    return {
      full: this.get(key).getAttribute('position').count / 3,
      screen: this.screen(key).getAttribute('position').count / 3,
      far: (this.handFar(key) ?? this.far(key)).getAttribute('position').count / 3,
    };
  }

  /** Reassemble once. Whole-map draws, shadows, ghosts and walking animals all use get(). */
  assemble(models: PackedModel[]): void {
    for (const model of models) {
      const look = lookOf(model.name.split('__')[0]!);
      // A fence keeps one shade along its whole row.
      if (look) paintByUse(model.colors, look.age, familyOf(look.kind));
      if (look && BOUNDARY_CORNERS[look.kind] === undefined) markBuilding(model.colors, model.lit, familyOf(look.kind) === 'homes');
      if (model.name.startsWith('citizen_body')) markDyed(model.colors);
      if (model.lit) {
        for (let v = 0; v < model.lit.length; v++) if (model.lit[v]) model.colors[v * 3]! += LIT_MARK;
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(model.positions, 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(model.normals, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(model.colors, 3));
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
      this.geometries.set(model.name, geometry);
      if (model.part) {
        const parent = model.name.split('__')[0]!;
        const parts = this.parts.get(parent) ?? [];
        parts.push({
          key: model.name,
          idle: movesByItself(model.name),
          axis: new THREE.Vector3(...model.part.axis),
          rest: new THREE.Matrix4().makeTranslation(...model.part.offset),
        });
        this.parts.set(parent, parts);
      }
    }
    for (const [key, parts] of this.parts) {
      const base = this.get(key);
      this.bases.set(key, base);
      // Idle parts go last so the chunk draw can share the assembled buffers.
      parts.sort((a, b) => Number(a.idle) - Number(b.idle));
      let count = base.getAttribute('position').count;
      const entries: { geometry: THREE.BufferGeometry; offset: [number, number, number] }[] = [];
      for (const part of parts) {
        const g = this.get(part.key);
        const e = part.rest.elements;
        entries.push({ geometry: g, offset: [e[12]!, e[13]!, e[14]!] });
        if (!part.idle) count += g.getAttribute('position').count;
      }
      const full = mergeWithOffsets(base, entries);
      full.computeBoundingBox();
      full.computeBoundingSphere();
      this.geometries.set(key, full);
      if (count < full.getAttribute('position').count) {
        const still = new THREE.BufferGeometry();
        for (const name of ['position', 'normal', 'color']) still.setAttribute(name, full.getAttribute(name));
        still.setDrawRange(0, count);
        this.still.set(key, still);
      }
    }
  }

  async load(baseUrl: string, onProgress?: (done: number, total: number) => void): Promise<void> {
    const keys = allModelKeys();
    try {
      this.assemble(decodePack(await fetchPack(`${baseUrl}models.bin`, onProgress)));
    } catch (error) {
      console.warn('Could not load the models; drawing placeholder blocks.', error);
    }
    for (const key of keys) {
      if (!this.geometries.has(key)) this.missing.push(key);
    }
    this.buildStandIns();
    onProgress?.(keys.length, keys.length);
  }

  /**
   * Models for kinds that have none of their own yet: their pieces of other
   * models (see STAND_INS), moved, turned and scaled into one geometry. A kind
   * whose own model is in the pack is drawn with that instead.
   */
  private buildStandIns(): void {
    const matrix = new THREE.Matrix4();
    const turn = new THREE.Matrix4();
    for (const [kind, parts] of Object.entries(STAND_INS) as [BuildingKind, NonNullable<(typeof STAND_INS)[BuildingKind]>][]) {
      if (this.geometries.has(kind)) continue;
      const pieces: THREE.BufferGeometry[] = [];
      for (const part of parts) {
        if (!this.geometries.has(part.model)) continue;
        const g = this.get(part.model).clone();
        const scale = part.scale ?? 1;
        matrix.makeScale(scale, scale, scale);
        turn.makeRotationY((part.turns ?? 0) * (Math.PI / 2));
        matrix.premultiply(turn);
        matrix.setPosition(part.x ?? 0, 0, part.z ?? 0);
        g.applyMatrix4(matrix);
        pieces.push(g);
      }
      if (pieces.length === 0) continue;
      const merged = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'color']) {
        let total = 0;
        for (const p of pieces) total += (p.getAttribute(name)?.array.length ?? 0);
        const out = new Float32Array(total);
        let o = 0;
        for (const p of pieces) {
          const a = p.getAttribute(name)?.array as Float32Array | undefined;
          if (!a) continue;
          out.set(a, o);
          o += a.length;
        }
        merged.setAttribute(name, new THREE.BufferAttribute(out, 3));
      }
      merged.computeBoundingBox();
      merged.computeBoundingSphere();
      this.geometries.set(kind, merged);
    }
  }
}
