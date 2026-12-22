// Loads the model pack (see pack.ts) and turns each model into one
// vertex-coloured geometry, so every model can be drawn with a single shared material.

import * as THREE from 'three';
import { BUILDINGS, FAMILY_COLORS, STAND_INS, familyOf, type BuildingKind } from '../sim/defs';
import { allModelKeys, decodePack, isGzip, modelKind, type PackedModel } from './pack';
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
 * Added to the blue of painted vertices, in the same way: roofs, the walls (all
 * but the roof) of homes, and the roofs of homes. The shaders give each building
 * its own shade of them, homes most of all, and keep the seasons off them.
 */
export const ROOF_MARK = 2;
export const HOME_WALL_MARK = 4;
export const HOME_ROOF_MARK = 6;

/** Marks a building's painted vertices (see ROOF_MARK), after its roof is painted. */
export function markPaint(colors: Float32Array, roof: Uint8Array | null, lit: Uint8Array | null, home: boolean): void {
  for (let v = 0; v < colors.length / 3; v++) {
    if (lit?.[v]) continue;
    if (roof?.[v]) colors[v * 3 + 2]! += home ? HOME_ROOF_MARK : ROOF_MARK;
    else if (home) colors[v * 3 + 2]! += HOME_WALL_MARK;
  }
}

/** Takes every mark off a colour again, for materials that draw a building without the valley's shaders. */
export const UNMARK_VERTEX = /* glsl */ `
  #ifdef USE_COLOR
    if (color.r > 1.5) vColor.r -= 2.0;
    if (color.b > 1.5) vColor.b -= 2.0 * floor(color.b * 0.5);
  #endif
`;

/** How much of the art's light and shade between a roof's tiles the family colour keeps (1 all, 0 none). */
const ROOF_SHADE = 0.75;

/** Linear RGB of an sRGB hex colour. */
function linearRgb(hex: number): [number, number, number] {
  const out: [number, number, number] = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const c = ((hex >> (16 - 8 * k)) & 0xff) / 255;
    out[k] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }
  return out;
}

/** The colour a model's roof is painted (linear RGB): its building's family colour, or null to keep the art's. */
export function roofPaint(name: string): [number, number, number] | null {
  const model = modelKind(name);
  const family = model && familyOf(model.kind);
  const hex = family ? FAMILY_COLORS[family] : undefined;
  return hex === undefined ? null : linearRgb(hex);
}

/**
 * Paints the roof vertices of a model (see ROOF_COLORS in pack.ts) in `color`,
 * keeping the art's light and shade: each vertex keeps how much brighter or
 * darker it is than the roof as a whole (its tile's tint and the baked
 * ambient occlusion), a little softened, so the shingles still read as
 * shingles and the roof as a whole comes out the family colour.
 */
export function paintRoof(colors: Float32Array, roof: Uint8Array, color: readonly [number, number, number]): void {
  const luma = (v: number): number => 0.2126 * colors[v * 3]! + 0.7152 * colors[v * 3 + 1]! + 0.0722 * colors[v * 3 + 2]!;
  let sum = 0;
  let count = 0;
  for (let v = 0; v < roof.length; v++) {
    if (!roof[v]) continue;
    sum += luma(v);
    count++;
  }
  if (count === 0 || sum <= 0) return;
  const mean = sum / count;
  for (let v = 0; v < roof.length; v++) {
    if (!roof[v]) continue;
    const shade = Math.min(1.8, Math.max(0.3, luma(v) / mean)) ** ROOF_SHADE;
    for (let k = 0; k < 3; k++) colors[v * 3 + k] = Math.min(1, color[k]! * shade);
  }
}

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

  /**
   * @param paintRoofs Paint each building's roof in its family's colour (see
   *   FAMILY_COLORS) instead of the art's own. Fixed for the life of the library.
   */
  constructor(readonly paintRoofs = true) {}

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
      if (model.roof && this.paintRoofs) {
        const color = roofPaint(model.name);
        if (color) paintRoof(model.colors, model.roof, color);
      }
      const kind = modelKind(model.name)?.kind;
      const home = !!kind && familyOf(kind) === 'homes';
      if (model.roof || home) markPaint(model.colors, model.roof ?? null, model.lit, home);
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
          idle: /__(sails|wheel$|flag|banner|bees|boat|rack)/.test(model.name),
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
