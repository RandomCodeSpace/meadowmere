// Loads the model pack (see pack.ts) and turns each model into one
// vertex-coloured geometry, so every model can be drawn with a single shared material.

import * as THREE from 'three';
import { packFile } from '../assets';
import { BOUNDARY_CORNERS, BUILDINGS, STAND_INS, familyOf, type BuildingKind, type GreatWorkKind } from '../sim/defs';
import { LAST_AGE, ageLookOf, lookOf } from '../sim/looks';
import { movesByItself } from './motion';
import { BASE_PACK_FILE, FESTIVAL_PACK_FILE, LANDMARK_PACK_FILE, agePackFile, allModelKeys, decodePack, greatWorkOf, greatWorkPackFile, isFestivalModel, isGzip, isLandmarkModel, packAgeOf, splitModelKeys, type PackedModel } from './pack';
import type { Stretch } from './shared';
import { clusterTriangles, frontFacingTriangles, visibleTriangleSteps, type ViewSet } from './visible';

/** Serialises gzip decompression so WebKit never runs overlapping DecompressionStream instances. */
let gunzipQueue: Promise<unknown> = Promise.resolve();

/**
 * WebKit is given a pack in pieces of this many bytes. Larger ones can end the whole page: with some files (the pack of the
 * first age was one) an empty page that only unpacks them dies as well. Seen in WebKit 27.2 on Windows from 16 KB on.
 * Non-WebKit browsers unpack the full buffer in one write to avoid hundreds of async microtask hops on slow CPUs.
 */
const PIECE = 4096;
const UNCHUNKED_GUNZIP = typeof window !== 'undefined' && typeof navigator !== 'undefined'
  && /(?:Chrome|Chromium|Firefox)\//i.test(navigator.userAgent)
  && !/CriOS|FxiOS/i.test(navigator.userAgent);

export function gunzip(buffer: ArrayBuffer): Promise<ArrayBuffer> {
  const run = async (): Promise<ArrayBuffer> => {
    const { readable, writable } = new DecompressionStream('gzip');
    const feed = async (): Promise<void> => {
      const writer = writable.getWriter();
      if (UNCHUNKED_GUNZIP) {
        await writer.write(new Uint8Array(buffer));
      } else {
        for (let at = 0; at < buffer.byteLength; at += PIECE) await writer.write(new Uint8Array(buffer, at, Math.min(PIECE, buffer.byteLength - at)));
      }
      await writer.close();
    };
    // Both at once: the pieces go in only as fast as what comes out is taken.
    const [out] = await Promise.all([new Response(readable).arrayBuffer(), feed()]);
    return out;
  };
  const next = gunzipQueue.then(run, run);
  gunzipQueue = next.catch(() => undefined);
  return next;
}

/** Takes an early parallel fetch started by index.html for `url`, if one exists. */
export async function fetchWithPreload(url: string): Promise<Response> {
  if (typeof window !== 'undefined') {
    const map = (window as Window & { __mmPreload?: Record<string, Promise<Response | null>> }).__mmPreload;
    if (map) {
      const file = url.slice(url.lastIndexOf('/') + 1);
      const pending = map[file];
      if (pending) {
        delete map[file];
        const res = await pending;
        if (res && res.ok) return res;
      }
    }
  }
  return fetch(url);
}

/** The pack's bytes, unwrapped from gzip when the server did not already do that. */
async function fetchPack(url: string, onProgress?: (done: number, total: number) => void): Promise<ArrayBuffer> {
  const response = await fetchWithPreload(url);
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
  return gunzip(buffer);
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

/** Vertex count drawn by a geometry (respecting drawRange when it is a shared view). */
function drawnVerts(geometry: THREE.BufferGeometry): number {
  const count = geometry.getAttribute('position').count;
  return geometry.drawRange.count < count ? geometry.drawRange.count : count;
}

/** Merges base geometry and translated part geometries without cloning buffers or importing BufferGeometryUtils. */
function mergeWithOffsets(
  base: THREE.BufferGeometry,
  parts: readonly { geometry: THREE.BufferGeometry; offset: readonly [number, number, number] }[],
): THREE.BufferGeometry {
  const baseVerts = drawnVerts(base);
  let totalVerts = baseVerts;
  for (const p of parts) totalVerts += p.geometry.getAttribute('position').count;
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);

  const baseFloats = baseVerts * 3;
  const basePos = (base.getAttribute('position').array as Float32Array).subarray(0, baseFloats);
  const baseNor = (base.getAttribute('normal').array as Float32Array).subarray(0, baseFloats);
  const baseCol = (base.getAttribute('color').array as Float32Array).subarray(0, baseFloats);
  positions.set(basePos, 0);
  normals.set(baseNor, 0);
  colors.set(baseCol, 0);
  let offset = baseFloats;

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
    const attribute = full.getAttribute(name);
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
/** The same for a light that keeps its own colour (OWN_LIGHTS in pack.ts). */
export const OWN_LIGHT_MARK = 4;

/**
 * Added to the blue of a building's vertices, in the same way: homes, and all
 * others. The shaders give each building its own shade, homes most of all, and
 * keep the seasons off it: copper is no leaf.
 */
export const BUILDING_MARK = 2;
export const HOME_MARK = 4;
/** And for what no snow lies on (SNOW_FREE_COLORS in pack.ts). */
export const BARE_MARK = 6;

/**
 * What the seasons turn on a building: the trees, hedges and creepers of its garden, never a green roof, an awning or a shutter.
 * A leaf has at most this much blue for its green; what the art paints green has more. `LEAF_ON_LANDMARK`: moss and turf count too.
 */
export const LEAF_BLUE = 0.2;
export const LEAF_ON_LANDMARK = 0.55;
/** From this age on roofs and walls are planted: green is the colour of the building itself, and nothing on it turns. */
export const EVERGREEN_AGE = 6;

/** Marks a building's vertices, but for lit ones and the leaves on it (see `LEAF_BLUE`), which the seasons turn. */
export function markBuilding(colors: Float32Array, lit: Uint8Array | null, home: boolean, leaf = LEAF_BLUE): void {
  for (let v = 0; v < colors.length / 3; v++) {
    const r = colors[v * 3]!;
    const g = colors[v * 3 + 1]!;
    const b = colors[v * 3 + 2]!;
    if (lit?.[v] || (g > r * 1.15 && b < g * leaf)) continue;
    colors[v * 3 + 2]! += home ? HOME_MARK : BUILDING_MARK;
  }
}

/**
 * Added to the green of what a villager wears that is not cloth: the cloth
 * (white in the art) takes the villager's own colour, an apron, a belt or a
 * shoe keeps its own (see `poseCloth` in poses.ts).
 */
export const DYED_MARK = 2;

/** Marks every vertex of a villager's body that is not plain white, whatever its shading. */
export function markDyed(colors: Float32Array): void {
  for (let o = 0; o < colors.length; o += 3) {
    const r = colors[o]!, g = colors[o + 1]!, b = colors[o + 2]!;
    if (Math.max(r, g, b) - Math.min(r, g, b) > 0.02 * Math.max(r, g, b)) colors[o + 1]! += DYED_MARK;
  }
}

/** Takes every mark off a colour again, for materials that draw a building without the valley's shaders. */
export const UNMARK_VERTEX = /* glsl */ `
  #ifdef USE_COLOR
    if (color.r > 1.5) vColor.r -= color.r > 3.5 ? 4.0 : 2.0;
    if (color.b > 1.5) vColor.b -= 2.0 * floor(color.b * 0.5);
  #endif
`;

export interface ModelPart {
  key: string;
  axis: THREE.Vector3;
  rest: THREE.Matrix4;
  idle: boolean;
}

/** A pack that may load after the start: that of an age, festivals, the landmarks' or that of a Great Work. */
type PackId = number | 'festivals' | 'landmarks' | GreatWorkKind;
const packFileOf = (id: PackId): string => id === 'landmarks' ? LANDMARK_PACK_FILE : id === 'festivals' ? FESTIVAL_PACK_FILE : typeof id === 'number' ? agePackFile(id) : greatWorkPackFile(id);

/** Maximum automatic retries for a failed age pack before pausing until next start or reconnect. */
const MAX_AGE_RETRIES = 3;

export interface LoadOptions {
  /** Ages (1..LAST_AGE) to load alongside the base pack at startup. Defaults to `[1]`. */
  ages?: readonly number[];
  /** True when the loaded village already has festival prize decorations placed on the map. */
  festivals?: boolean;
  onProgress?: (done: number, total: number) => void;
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
  /** Dynamic stretch of `get(key)` covering all front-facing (+ idle) triangles on screen (zero extra geometry). */
  private nearStretches = new Map<string, Stretch>();
  /** Dynamic stretch of `get(key)` covering only non-idle front-facing triangles in chunk draws (zero extra geometry). */
  private stillStretches = new Map<string, Stretch>();
  private fars = new Map<string, THREE.BufferGeometry>();
  private queue: Job[] = [];
  private lightenedKeys = new Set<string>();
  private workScheduled = false;
  /** Model keys that fell back to a placeholder block. */
  readonly missing: string[] = [];
  private placeholders = new Set<string>();
  private loadedAges = new Set<PackId>();
  private inflightAges = new Map<PackId, Promise<boolean>>();
  private retryTimers = new Map<PackId, ReturnType<typeof setTimeout>>();
  private retryAttempts = new Map<PackId, number>();
  private resolvedCache = new Map<string, string>();
  private baseUrl = '';
  private onlineBound = false;
  /** Incremented each time `assemble` adds real models so the renderer swaps fallbacks. */
  version = 0;

  /** True when the pack held a real model for this key (not a placeholder). */
  has(key: string): boolean {
    return this.geometries.has(key) && !this.placeholders.has(key);
  }

  /** True when the pack for `age` (1..LAST_AGE) has finished loading. */
  hasAge(age: number): boolean {
    return this.loadedAges.has(age);
  }

  /** True when the landmarks' pack has finished loading. */
  get hasLandmarks(): boolean {
    return this.loadedAges.has('landmarks');
  }

  /** True when the festival prizes' pack has finished loading. */
  get hasFestivals(): boolean {
    return this.loadedAges.has('festivals');
  }

  /** True when the pack of a Great Work has finished loading. */
  hasWork(kind: GreatWorkKind): boolean {
    return this.loadedAges.has(kind);
  }

  /** Keys that fell back to a placeholder geometry because they were requested before loading. */
  get placeholderKeys(): readonly string[] {
    return [...this.placeholders];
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
      this.placeholders.add(key);
    }
    return g;
  }

  /**
   * Resolves any model key (building, fence, corner, villager, ship or vehicle)
   * to the best geometry loaded right now. When `key` is an age look (`*_a<1..7>`)
   * whose pack has not arrived yet, starts loading that pack in the background
   * and returns the newest loaded look for the same stem so nothing waits on a
   * download. Zero per-frame allocations (cached per pack version).
   */
  resolve(key: string): string {
    const cached = this.resolvedCache.get(key);
    if (cached !== undefined) return cached;
    if (this.has(key)) {
      this.resolvedCache.set(key, key);
      return key;
    }
    const parsed = ageLookOf(key);
    if (!parsed) {
      if (isFestivalModel(key)) {
        if (this.baseUrl) void this.ensureFestivals();
        return key;
      }
      this.resolvedCache.set(key, key);
      return key;
    }
    if (this.baseUrl) void this.ensureAge(parsed.age);
    const tryAge = (age: number): string | null => {
      if (parsed.suffix) {
        const sameVariant = `${parsed.stem}_a${age}${parsed.suffix}`;
        if (this.has(sameVariant)) return sameVariant;
      }
      const plain = `${parsed.stem}_a${age}`;
      return this.has(plain) ? plain : null;
    };
    // Prefer the newest loaded look at or below the target age, else the newest loaded look overall.
    for (let age = Math.min(parsed.age, LAST_AGE); age >= 1; age--) {
      const candidate = tryAge(age);
      if (candidate) {
        this.resolvedCache.set(key, candidate);
        return candidate;
      }
    }
    for (let age = LAST_AGE; age > parsed.age; age--) {
      const candidate = tryAge(age);
      if (candidate) {
        this.resolvedCache.set(key, candidate);
        return candidate;
      }
    }
    // What has few looks begins with one that names no age (LOOK_SHARED in src/sim/looks.ts).
    const plain = this.has(parsed.stem) ? parsed.stem : key;
    this.resolvedCache.set(key, plain);
    return plain;
  }

  /**
   * Resolves a group of `#`-templated age models (such as villagers' bodies and
   * heads) together to one shared age (1..LAST_AGE) whose models are all loaded,
   * so parts of the same thing never mix ages. Starts loading `age` in the
   * background when missing.
   */
  resolveAge(age: number, templates: readonly string[]): number {
    const target = Math.max(1, Math.min(LAST_AGE, age));
    const allPresent = (a: number): boolean => {
      for (let i = 0; i < templates.length; i++) {
        const template = templates[i]!;
        if (!template.includes('#')) continue;
        if (!this.has(template.replace('#', String(a)))) return false;
      }
      return true;
    };
    if (allPresent(target)) return target;
    if (this.baseUrl) void this.ensureAge(target);
    for (let a = target - 1; a >= 1; a--) {
      if (allPresent(a)) return a;
    }
    for (let a = LAST_AGE; a > target; a--) {
      if (allPresent(a)) return a;
    }
    return target;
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
   * Stretch of `get(key)` drawn on screen for whole-map meshes after
   * `cullBackfaces` reorders front-facing triangles to the front of `full`
   * (zero extra `BufferGeometry`). Shadows still draw all of `get(key)`.
   */
  nearStretch(key: string): Stretch | undefined {
    return this.nearStretches.get(key);
  }

  /**
   * Stretch of `get(key)` covering only its non-idle triangles (for animated
   * buildings): shrinks to culled front-facing still triangles once
   * `cullBackfaces` runs — with no second geometry.
   */
  stillStretch(key: string): Stretch | undefined {
    const baseStill = this.still.get(key);
    if (!baseStill) return undefined;
    let stretch = this.stillStretches.get(key);
    if (!stretch) {
      stretch = { geometry: this.get(key), start: 0, count: baseStill.drawRange.count };
      this.stillStretches.set(key, stretch);
    }
    return stretch;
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
   * Reorders `full`'s non-indexed triangles in place for a fixed-turn model or
   * crop so front-facing triangles sit at the front:
   *   `[baseKept | nonIdleKept | idle | baseDropped | nonIdleDropped]`
   * Screen draws use `drawStretch` (`nearStretch` / `stillStretch`) on `full`
   * while shadows draw all of `full` — zero extra `BufferGeometry` or index buffer.
   */
  cullBackfaces(key: string, views: ViewSet): void {
    if (!this.has(key) || this.lightenedKeys.has(key)) return;
    this.lightenedKeys.add(key);
    const full = this.get(key);
    const posAttr = full.getAttribute('position') as THREE.BufferAttribute;
    const norAttr = full.getAttribute('normal') as THREE.BufferAttribute;
    const colAttr = full.getAttribute('color') as THREE.BufferAttribute;
    const rawPos = posAttr.array as Float32Array;
    const rawNor = norAttr.array as Float32Array;
    const rawCol = colAttr.array as Float32Array;
    const fullVerts = rawPos.length / 3;
    const totalTris = fullVerts / 3;
    const baseView = this.bases.get(key);
    const baseVerts = baseView ? Math.min(fullVerts, baseView.drawRange.count) : fullVerts;
    const baseTris = baseVerts / 3;
    const stillView = this.still.get(key);
    const stillVerts = stillView ? Math.min(fullVerts, stillView.drawRange.count) : fullVerts;
    const stillTris = stillVerts / 3;
    const idleTris = totalTris - stillTris;
    const stillPos = stillVerts < fullVerts ? rawPos.subarray(0, stillVerts * 3) : rawPos;
    const keep = frontFacingTriangles(stillPos, views);

    let baseKept = 0;
    for (let t = 0; t < baseTris; t++) baseKept += keep[t]!;
    let stillKept = baseKept;
    for (let t = baseTris; t < stillTris; t++) stillKept += keep[t]!;

    const nearVerts = (stillKept + idleTris) * 3;
    if (stillKept < stillTris) {
      const nPos = new Float32Array(rawPos.length);
      const nNor = new Float32Array(rawNor.length);
      const nCol = new Float32Array(rawCol.length);
      let o = 0;
      const copyTri = (t: number): void => {
        const s = t * 9;
        for (let k = 0; k < 9; k++) {
          nPos[o + k] = rawPos[s + k]!;
          nNor[o + k] = rawNor[s + k]!;
          nCol[o + k] = rawCol[s + k]!;
        }
        o += 9;
      };
      for (let t = 0; t < baseTris; t++) if (keep[t]) copyTri(t);
      for (let t = baseTris; t < stillTris; t++) if (keep[t]) copyTri(t);
      for (let t = stillTris; t < totalTris; t++) copyTri(t);
      for (let t = 0; t < baseTris; t++) if (!keep[t]) copyTri(t);
      for (let t = baseTris; t < stillTris; t++) if (!keep[t]) copyTri(t);
      rawPos.set(nPos);
      rawNor.set(nNor);
      rawCol.set(nCol);
      posAttr.needsUpdate = true;
      norAttr.needsUpdate = true;
      colAttr.needsUpdate = true;
    }

    if (nearVerts < fullVerts) {
      const existing = this.nearStretches.get(key);
      if (existing) existing.count = nearVerts;
      else this.nearStretches.set(key, { geometry: full, start: 0, count: nearVerts });
    }
    if (stillView) {
      stillView.setDrawRange(0, stillKept * 3);
      const stretch = this.stillStretches.get(key);
      if (stretch) stretch.count = stillKept * 3;
      else this.stillStretches.set(key, { geometry: full, start: 0, count: stillKept * 3 });
    }
    if (baseView) baseView.setDrawRange(0, baseKept * 3);
  }

  /**
   * Works out, a few milliseconds a frame in the background, which triangles
   * of these models the camera can never see (see visible.ts), and leaves them
   * out of what `screen` draws: nothing changes on screen when that lands.
   * Then makes the coarser `far` models, merging vertices `farCell` apart,
   * for the models that have no hand-made one (see `handFar`).
   */
  lighten(keys: readonly string[], views: ViewSet, res: number, farCell: number, farRes: number): void {
    const usable = keys.filter((key) => this.has(key) && !this.missing.includes(key) && !this.lightenedKeys.has(key));
    for (const key of usable) {
      this.lightenedKeys.add(key);
      this.queue.push({ key, target: this.screen(key), views, res, farCell: 0, positions: null, from: null, steps: null });
    }
    if (farCell > 0) {
      for (const key of usable) {
        if (this.handFar(key)) continue;
        this.queue.push({ key, target: this.far(key), views, res: farRes, farCell, positions: null, from: null, steps: null });
      }
    }
    if (this.queue.length > 0 && !this.workScheduled) this.scheduleWork(150);
  }

  private scheduleWork(delay = 0): void {
    this.workScheduled = true;
    const ric = (typeof window !== 'undefined'
      ? (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback
      : undefined);
    if (delay > 0) {
      setTimeout(() => {
        if (this.queue.length === 0) {
          this.workScheduled = false;
          return;
        }
        this.scheduleWork(0);
      }, delay);
    } else if (ric) {
      ric(this.work, { timeout: 100 });
    } else {
      setTimeout(this.work, 8);
    }
  }

  private advanceJob(): void {
    const job = this.queue[0]!;
    if (!this.has(job.key)) {
      this.queue.shift();
      return;
    }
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
    this.workScheduled = false;
    const until = performance.now() + SLICE_MS;
    while (this.queue.length > 0 && performance.now() < until) {
      this.advanceJob();
    }
    if (this.queue.length > 0) this.scheduleWork(0);
  };

  /** Runs any remaining background lightening jobs to completion now. Used by deterministic checks. */
  finishLightening(): void {
    while (this.queue.length > 0) this.advanceJob();
    this.workScheduled = false;
  }

  /** True while models are still being made lighter. */
  get lightening(): boolean {
    return this.queue.length > 0;
  }

  /** Triangles of a model: whole, as the screen draws it, and zoomed far out. */
  triangles(key: string): { full: number; screen: number; far: number } {
    const countOf = (g: THREE.BufferGeometry): number => (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    return {
      full: countOf(this.get(key)),
      screen: countOf(this.screen(key)),
      far: countOf(this.handFar(key) ?? this.far(key)),
    };
  }

  /** Reassemble once per pack batch. Whole-map draws, shadows, ghosts and walking animals all use get(). */
  assemble(models: PackedModel[]): void {
    const touchedParents = new Set<string>();
    for (const model of models) {
      const stem = model.name.split('__')[0]!;
      const look = lookOf(stem);
      // What has one look for every age is a building too when it is the size of one: the chapel, the bandstand, the festival tent.
      const plain = !look && Object.hasOwn(BUILDINGS, stem) ? BUILDINGS[stem as BuildingKind] : null;
      if (plain && plain.w * plain.h >= 4) markBuilding(model.colors, model.lit, false);
      // A fence keeps one shade along its whole row.
      if (look && BOUNDARY_CORNERS[look.kind] === undefined) markBuilding(model.colors, model.lit, familyOf(look.kind) === 'homes', look.age >= EVERGREEN_AGE ? 0 : LEAF_BLUE);
      // A landmark keeps its colours too, but the leaves on it turn with the seasons; so do those of the Tower of Light. The other Great Works are evergreen.
      if (isLandmarkModel(model.name)) markBuilding(model.colors, model.lit, false, LEAF_ON_LANDMARK);
      const work = greatWorkOf(model.name);
      if (work) markBuilding(model.colors, model.lit, false, work === 'tower_of_light' ? LEAF_BLUE : 0);
      if (model.name.startsWith('citizen_body')) markDyed(model.colors);
      if (model.lit) {
        for (let v = 0; v < model.lit.length; v++) {
          if (model.lit[v] === 3) model.colors[v * 3 + 2]! += BARE_MARK;
          else if (model.lit[v]) model.colors[v * 3]! += model.lit[v] === 2 ? OWN_LIGHT_MARK : LIT_MARK;
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(model.positions, 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(model.normals, 3));
      geometry.setAttribute('color', new THREE.BufferAttribute(model.colors, 3));
      if (model.min && model.max) {
        const box = new THREE.Box3(
          new THREE.Vector3(model.min[0], model.min[1], model.min[2]),
          new THREE.Vector3(model.max[0], model.max[1], model.max[2]),
        );
        geometry.boundingBox = box;
        geometry.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      } else {
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
      }
      this.geometries.set(model.name, geometry);
      this.placeholders.delete(model.name);
      const missIdx = this.missing.indexOf(model.name);
      if (missIdx >= 0) this.missing.splice(missIdx, 1);
      if (model.part) {
        const parent = model.name.split('__')[0]!;
        const parts = this.parts.get(parent) ?? [];
        if (!parts.some((p) => p.key === model.name)) {
          parts.push({
            key: model.name,
            idle: movesByItself(model.name),
            axis: new THREE.Vector3(...model.part.axis),
            rest: new THREE.Matrix4().makeTranslation(...model.part.offset),
          });
          this.parts.set(parent, parts);
        }
        touchedParents.add(parent);
      } else if (this.parts.has(model.name)) {
        this.bases.set(model.name, geometry);
        touchedParents.add(model.name);
      }
    }
    for (const key of touchedParents) {
      const parts = this.parts.get(key);
      if (!parts) continue;
      const base = this.bases.get(key) ?? this.get(key);
      // Idle parts go last so the chunk draw can share the assembled buffers.
      parts.sort((a, b) => Number(a.idle) - Number(b.idle));
      const baseVerts = drawnVerts(base);
      let count = baseVerts;
      const entries: { geometry: THREE.BufferGeometry; offset: [number, number, number] }[] = [];
      for (const part of parts) {
        const g = this.get(part.key);
        const e = part.rest.elements;
        entries.push({ geometry: g, offset: [e[12]!, e[13]!, e[14]!] });
        if (!part.idle) count += g.getAttribute('position').count;
      }
      const full = mergeWithOffsets(base, entries);
      if (base.boundingBox) {
        const box = base.boundingBox.clone();
        for (const p of entries) {
          const pb = p.geometry.boundingBox;
          if (!pb) { box.makeEmpty(); break; }
          const ox = p.offset[0], oy = p.offset[1], oz = p.offset[2];
          if (pb.min.x + ox < box.min.x) box.min.x = pb.min.x + ox;
          if (pb.min.y + oy < box.min.y) box.min.y = pb.min.y + oy;
          if (pb.min.z + oz < box.min.z) box.min.z = pb.min.z + oz;
          if (pb.max.x + ox > box.max.x) box.max.x = pb.max.x + ox;
          if (pb.max.y + oy > box.max.y) box.max.y = pb.max.y + oy;
          if (pb.max.z + oz > box.max.z) box.max.z = pb.max.z + oz;
        }
        if (!box.isEmpty()) {
          full.boundingBox = box;
          full.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
        } else {
          full.computeBoundingBox();
          full.computeBoundingSphere();
        }
      } else {
        full.computeBoundingBox();
        full.computeBoundingSphere();
      }
      const prevFull = this.geometries.get(key);
      this.geometries.set(key, full);
      // Share `full`'s buffers for `bases` via drawRange instead of keeping a duplicate copy.
      const baseView = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'color']) baseView.setAttribute(name, full.getAttribute(name));
      baseView.setDrawRange(0, baseVerts);
      if (base.boundingBox) baseView.boundingBox = base.boundingBox.clone();
      if (base.boundingSphere) baseView.boundingSphere = base.boundingSphere.clone();
      this.bases.set(key, baseView);
      if (base !== full) base.dispose();
      if (prevFull && prevFull !== base && prevFull !== full) prevFull.dispose();
      const prevStill = this.still.get(key);
      if (count < full.getAttribute('position').count) {
        const still = new THREE.BufferGeometry();
        for (const name of ['position', 'normal', 'color']) still.setAttribute(name, full.getAttribute(name));
        still.setDrawRange(0, count);
        this.still.set(key, still);
        prevStill?.dispose();
      } else if (prevStill) {
        prevStill.dispose();
        this.still.delete(key);
      }
    }
    this.resolvedCache.clear();
    if (models.length > 0) this.version++;
  }

  private prunedLandmarks = false;

  /** Disposes every geometry and metadata entry stored for `key`. */
  private dropKey(key: string): void {
    const full = this.geometries.get(key);
    const detachShared = (g: THREE.BufferGeometry | undefined): void => {
      if (!g) return;
      if (full) {
        for (const name of ['position', 'normal', 'color']) {
          if (g.getAttribute(name) === full.getAttribute(name)) g.deleteAttribute(name);
        }
      }
      g.dispose();
    };
    detachShared(this.bases.get(key));
    this.bases.delete(key);
    detachShared(this.still.get(key));
    this.still.delete(key);
    detachShared(this.screens.get(key));
    this.screens.delete(key);
    this.nearStretches.delete(key);
    this.stillStretches.delete(key);
    detachShared(this.fars.get(key));
    this.fars.delete(key);
    full?.dispose();
    this.geometries.delete(key);
    this.parts.delete(key);
    this.placeholders.delete(key);
    this.lightenedKeys.delete(key);
  }

  /** All loaded non-placeholder model keys belonging to `age` (1..LAST_AGE). */
  keysForAge(age: number): string[] {
    const out: string[] = [];
    for (const key of this.geometries.keys()) {
      if (packAgeOf(key) === age && !this.placeholders.has(key)) out.push(key);
    }
    return out;
  }

  /**
   * Releases loaded age packs not in `keep`, freeing both JS and GPU geometry
   * buffers. Any key asked for again later falls back to a loaded look and
   * triggers `ensureAge` automatically. Returns the keys released.
   */
  releaseAges(keep: ReadonlySet<number>): string[] {
    const drop = new Set<number>();
    for (const id of this.loadedAges) {
      if (typeof id === 'number' && !keep.has(id) && !this.inflightAges.has(id)) drop.add(id);
    }
    if (drop.size === 0) return [];
    const keys = new Set<string>();
    for (const map of [this.geometries, this.bases, this.still, this.screens, this.fars]) {
      for (const key of map.keys()) {
        if (drop.has(packAgeOf(key))) keys.add(key);
      }
    }
    for (const key of this.parts.keys()) {
      if (drop.has(packAgeOf(key))) keys.add(key);
    }
    if (this.queue.length > 0) {
      this.queue = this.queue.filter((job) => !keys.has(job.key));
    }
    for (const key of keys) this.dropKey(key);
    for (const age of drop) {
      this.loadedAges.delete(age);
      this.retryAttempts.delete(age);
      this.offlinePending.delete(age);
      this.exhaustedAges.delete(age);
      const timer = this.retryTimers.get(age);
      if (timer !== undefined) {
        clearTimeout(timer);
        this.retryTimers.delete(age);
      }
    }
    this.resolvedCache.clear();
    return [...keys];
  }

  /**
   * Releases landmark models from steps earlier than each landmark's current
   * step (`keepSteps`), since restored landmarks never move backwards.
   */
  releaseLandmarkSteps(keepSteps: ReadonlyMap<string, number>): number {
    if (!this.loadedAges.has('landmarks') || keepSteps.size === 0) return 0;
    const drop: string[] = [];
    for (const key of this.geometries.keys()) {
      if (!isLandmarkModel(key)) continue;
      const m = /^(.+)_([0-3])(?:_far|__.+)?$/.exec(key);
      if (!m) continue;
      const minStep = keepSteps.get(m[1]!);
      if (minStep !== undefined && Number(m[2]) < minStep) drop.push(key);
    }
    for (const key of drop) this.dropKey(key);
    if (drop.length > 0) {
      this.prunedLandmarks = true;
      this.resolvedCache.clear();
    }
    return drop.length;
  }

  /** Reloads the landmarks pack after earlier steps were released (e.g. loading an older save). */
  reloadLandmarks(): Promise<boolean> {
    if (this.prunedLandmarks) {
      this.prunedLandmarks = false;
      this.loadedAges.delete('landmarks');
    }
    return this.ensureLandmarks();
  }

  private offlinePending = new Set<PackId>();
  private exhaustedAges = new Set<PackId>();

  private bindOnlineRetry(): void {
    if (this.onlineBound || typeof window === 'undefined') return;
    this.onlineBound = true;
    window.addEventListener('online', () => {
      const due = new Set<PackId>([...this.retryTimers.keys(), ...this.offlinePending, ...this.exhaustedAges]);
      this.offlinePending.clear();
      this.exhaustedAges.clear();
      for (const age of due) {
        this.retryAttempts.delete(age);
        if (!this.loadedAges.has(age)) void this.ensurePack(age);
      }
    });
  }

  private scheduleAgeRetry(age: PackId): void {
    const attempt = this.retryAttempts.get(age) ?? 0;
    if (attempt >= MAX_AGE_RETRIES) {
      this.exhaustedAges.add(age);
      this.bindOnlineRetry();
      return;
    }
    this.retryAttempts.set(age, attempt + 1);
    const delay = Math.min(30_000, 2_000 * (1 << Math.min(attempt, 4)));
    const prev = this.retryTimers.get(age);
    if (prev !== undefined) clearTimeout(prev);
    const timer = setTimeout(() => {
      this.retryTimers.delete(age);
      if (!this.loadedAges.has(age)) void this.ensurePack(age);
    }, delay);
    this.retryTimers.set(age, timer);
    this.bindOnlineRetry();
  }

  /**
   * Ensures the pack for `age` (1..LAST_AGE) is loaded. Safe to call repeatedly:
   * deduplicates in-flight downloads, never throws, and retries up to
   * `MAX_AGE_RETRIES` times with backoff before pausing until the next start or
   * reconnect. When `prefetch` is true and the device is offline, skips
   * uncached network requests until back online.
   */
  ensureAge(
    age: number,
    onProgress?: (done: number, total: number) => void,
    prefetch = false,
  ): Promise<boolean> {
    if (age < 1 || age > LAST_AGE) return Promise.resolve(true);
    return this.ensurePack(age, onProgress, prefetch);
  }

  /** The same for the festival prize decorations: loaded on demand when a village has or wins one. */
  ensureFestivals(onProgress?: (done: number, total: number) => void, prefetch = false): Promise<boolean> {
    return this.ensurePack('festivals', onProgress, prefetch);
  }

  /** The same for the landmarks' pack: asked for by a village that shows any. */
  ensureLandmarks(): Promise<boolean> {
    // With no network and no copy of it yet it waits until there is one: the game goes on without them.
    return this.ensurePack('landmarks', undefined, true);
  }

  /** The same for the pack of a Great Work, once a village has begun it. */
  ensureWork(kind: GreatWorkKind): Promise<boolean> {
    return this.ensurePack(kind, undefined, true);
  }

  private ensurePack(age: PackId, onProgress?: (done: number, total: number) => void, prefetch = false): Promise<boolean> {
    if (this.loadedAges.has(age)) return Promise.resolve(true);
    if (!this.baseUrl || this.exhaustedAges.has(age)) return Promise.resolve(false);
    const existing = this.inflightAges.get(age);
    if (existing) return existing;
    const prevTimer = this.retryTimers.get(age);
    if (prevTimer !== undefined) {
      clearTimeout(prevTimer);
      this.retryTimers.delete(age);
    }
    const url = `${this.baseUrl}${packFile(packFileOf(age))}`;
    const task = (async (): Promise<boolean> => {
      try {
        if (prefetch && typeof navigator !== 'undefined' && navigator.onLine === false) {
          const cached = typeof caches !== 'undefined' ? await caches.match(url, { ignoreSearch: true }).catch(() => undefined) : undefined;
          if (!cached) {
            this.offlinePending.add(age);
            this.bindOnlineRetry();
            return false;
          }
        }
        const buffer = await fetchPack(url, onProgress);
        this.assemble(decodePack(buffer));
        this.loadedAges.add(age);
        this.retryAttempts.delete(age);
        this.offlinePending.delete(age);
        this.exhaustedAges.delete(age);
        return true;
      } catch (error) {
        console.warn(`Could not load ${packFileOf(age)}; will retry later.`, error);
        this.scheduleAgeRetry(age);
        return false;
      } finally {
        this.inflightAges.delete(age);
      }
    })();
    this.inflightAges.set(age, task);
    return task;
  }

  async load(baseUrl: string, options?: LoadOptions | ((done: number, total: number) => void)): Promise<void> {
    const opts: LoadOptions = typeof options === 'function' ? { onProgress: options } : (options ?? {});
    const onProgress = opts.onProgress;
    const ages = [...new Set((opts.ages ?? [1]).filter((a) => a >= 1 && a <= LAST_AGE))].sort((a, b) => a - b);
    this.baseUrl = baseUrl;

    const progress = new Map<string, { done: number; total: number }>();
    const report = (file: string, done: number, total: number): void => {
      progress.set(file, { done, total });
      if (!onProgress) return;
      let sumDone = 0;
      let sumTotal = 0;
      for (const p of progress.values()) {
        sumDone += p.done;
        sumTotal += p.total;
      }
      if (sumTotal > 0) onProgress(sumDone, sumTotal);
    };

    const baseName = packFile(BASE_PACK_FILE);
    const baseTask = (async (): Promise<void> => {
      try {
        const buffer = await fetchPack(`${baseUrl}${baseName}`, (d, t) => report(baseName, d, t));
        this.assemble(decodePack(buffer));
      } catch (error) {
        console.warn('Could not load the base models; drawing placeholder blocks.', error);
      }
    })();

    const ageTasks = ages.map((age) => {
      const file = packFile(agePackFile(age));
      return this.ensureAge(age, (d, t) => report(file, d, t));
    });
    const extraTasks: Promise<unknown>[] = [];
    if (opts.festivals) {
      const file = packFile(FESTIVAL_PACK_FILE);
      extraTasks.push(this.ensureFestivals((d, t) => report(file, d, t)));
    }

    await Promise.all([baseTask, ...ageTasks, ...extraTasks]);

    const { base: baseKeys } = splitModelKeys(allModelKeys());
    for (const key of baseKeys) {
      if (!this.has(key) && !this.missing.includes(key)) this.missing.push(key);
    }
    this.buildStandIns();
    onProgress?.(1, 1);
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
