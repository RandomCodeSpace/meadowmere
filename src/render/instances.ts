// Growable sets of instances of one model, addressed by id.
//
// The map is split into chunks (CHUNK × CHUNK tiles). Each model keeps one
// instanced draw per chunk it has instances in, each with a box around what it
// holds, so three.js leaves out the chunks off screen. When the camera is
// zoomed out far enough that most chunks show anyway, one draw for the whole
// map is cheaper than many small ones, so each model also keeps a whole-map
// draw, and for trees a second one with a coarser model, and the renderer
// picks which to show by the zoom (`setDetail`).
//
// Shadows are drawn from the whole-map instances, on their own layer that only
// the sun's camera sees. The shadow map covers the whole valley and is only
// redrawn when something changes, so it never depends on what is on screen.

import * as THREE from 'three';
import type { ModelPart } from './models';
import { motionOf, rideAt, type Motion } from './motion';
import { MAP_H, MAP_W } from '../sim/defs';
import { drawStretch, wear, type Stretch } from './shared';
import { uploadFirst } from './upload';

/** Tiles along each side of a chunk: the size of a plot of land. */
export const CHUNK = 12;
export const CHUNKS_X = Math.ceil(MAP_W / CHUNK);
export const CHUNKS_Y = Math.ceil(MAP_H / CHUNK);
/** Layer of the meshes only the sun's shadow camera draws. */
export const SHADOW_LAYER = 1;

/** The chunk a point on the map (tile units) falls in. Points beyond the edge go to the nearest chunk. */
export function chunkAt(x: number, z: number): number {
  const cx = Math.min(CHUNKS_X - 1, Math.max(0, Math.floor(x / CHUNK)));
  const cz = Math.min(CHUNKS_Y - 1, Math.max(0, Math.floor(z / CHUNK)));
  return cz * CHUNKS_X + cx;
}

const WHITE = new THREE.Color(1, 1, 1);
const tmpMatrix = new THREE.Matrix4();
const partMatrix = new THREE.Matrix4();
const rotation = new THREE.Matrix4();
const tmpColor = new THREE.Color();
const tmpLow = new THREE.Vector3();
const tmpHigh = new THREE.Vector3();

/** One of the meshes that draw a pool's instances, all sharing its instance data. */
interface MeshSpec {
  geometry: THREE.BufferGeometry;
  /** Draws only this many of its first vertices. */
  first?: number;
  /** Draws a dynamic stretch of `geometry` (e.g. still prefix of a lightened building). */
  stretch?: Stretch;
  material: THREE.Material;
  /** Drawn for the shadow map only (on SHADOW_LAYER), or on screen only. */
  shadow: boolean;
  /** Box the instances are kept inside, or null to never be left out. */
  box: THREE.Box3 | null;
  renderOrder?: number;
  parent?: THREE.Object3D;
}

/** Static parent groups so three.js skips hidden detail levels and shadow meshes in one visibility check. */
export interface PoolParents {
  chunks: THREE.Object3D;
  whole: THREE.Object3D;
  alwaysWhole: THREE.Object3D;
  far: THREE.Object3D;
  shadow: THREE.Object3D;
}

function isPoolParents(parent: THREE.Object3D | PoolParents): parent is PoolParents {
  return 'chunks' in parent && 'whole' in parent && 'alwaysWhole' in parent && 'far' in parent && 'shadow' in parent;
}

/** A growable set of instances drawn by one or more meshes that share the instance data. */
class InstancePool {
  meshes: THREE.InstancedMesh[] = [];
  private capacity: number;
  private ids: number[] = [];
  private slots = new Map<number, number>();
  /** Whether each on-screen mesh is drawn at all (shadow meshes always are while there is something to draw). */
  private shown: boolean[];

  constructor(private parent: THREE.Object3D, private specs: MeshSpec[], private colors: boolean, capacity = 8) {
    this.capacity = capacity;
    this.shown = specs.map(() => true);
    this.create(capacity);
  }

  private create(capacity: number): void {
    let first: THREE.InstancedMesh | null = null;
    this.meshes = this.specs.map((spec) => {
      const mesh = new THREE.InstancedMesh(spec.geometry, spec.material, first ? 0 : capacity);
      if (spec.stretch) drawStretch(mesh, spec.stretch);
      else if (spec.first !== undefined) drawStretch(mesh, { geometry: spec.geometry, start: 0, count: spec.first });
      else wear(mesh, spec.geometry);
      if (first) {
        // The same buffers, so the instances are uploaded once however many meshes draw them.
        mesh.instanceMatrix = first.instanceMatrix;
        mesh.instanceColor = first.instanceColor;
      } else {
        first = mesh;
        if (this.colors) mesh.setColorAt(0, WHITE);
      }
      mesh.count = this.ids.length;
      const box = spec.box;
      if (box) {
        // Made once per mesh, so testing it every frame costs no allocation.
        mesh.intersectsFrustum = (frustum: THREE.Frustum) => frustum.intersectsBox(box);
      } else {
        mesh.frustumCulled = false;
      }
      mesh.castShadow = spec.shadow;
      mesh.receiveShadow = !spec.shadow;
      mesh.matrixAutoUpdate = false;
      if (spec.shadow) mesh.layers.set(SHADOW_LAYER);
      if (spec.renderOrder !== undefined) mesh.renderOrder = spec.renderOrder;
      (spec.parent ?? this.parent).add(mesh);
      return mesh;
    });
    this.updateVisible();
  }

  reparent(meshIndex: number, parent: THREE.Object3D): void {
    const spec = this.specs[meshIndex];
    const mesh = this.meshes[meshIndex];
    if (!spec || !mesh || spec.parent === parent) return;
    spec.parent = parent;
    parent.add(mesh);
  }

  get count(): number {
    return this.ids.length;
  }

  read(slot: number, matrix: THREE.Matrix4): number {
    this.meshes[0]!.getMatrixAt(slot, matrix);
    return this.ids[slot]!;
  }

  readColor(slot: number, color: THREE.Color): boolean {
    const mesh = this.meshes[0]!;
    if (!mesh.instanceColor) return false;
    mesh.getColorAt(slot, color);
    return true;
  }

  matrixOf(id: number, matrix: THREE.Matrix4): void {
    this.meshes[0]!.getMatrixAt(this.slots.get(id)!, matrix);
  }

  /** Updates an existing instance matrix in place; skips GPU upload when `upload` is false. */
  setExistingMatrix(id: number, matrix: THREE.Matrix4, upload: boolean): boolean {
    const slot = this.slots.get(id);
    if (slot === undefined) return false;
    const mesh = this.meshes[0]!;
    mesh.setMatrixAt(slot, matrix);
    if (upload) uploadFirst(mesh.instanceMatrix, this.ids.length, 16);
    return true;
  }

  /** Shows or hides one of the on-screen meshes, by its place in the list it was made with. */
  setShown(mesh: number, shown: boolean): void {
    if (shown === this.shown[mesh]) return;
    this.shown[mesh] = shown;
    this.updateVisible();
  }

  private updateVisible(): void {
    const any = this.ids.length > 0;
    for (let i = 0; i < this.meshes.length; i++) {
      this.meshes[i]!.visible = any && (this.specs[i]!.shadow || this.shown[i]!);
    }
  }

  private setCount(count: number): void {
    for (const mesh of this.meshes) mesh.count = count;
    if (count <= 1) this.updateVisible();
  }

  add(id: number, matrix: THREE.Matrix4, color?: THREE.Color): void {
    let slot = this.slots.get(id);
    if (slot === undefined) {
      if (this.ids.length === this.capacity) this.grow();
      slot = this.ids.length;
      this.ids.push(id);
      this.slots.set(id, slot);
      this.setCount(this.ids.length);
    }
    const mesh = this.meshes[0]!;
    mesh.setMatrixAt(slot, matrix);
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) {
      mesh.setColorAt(slot, color ?? WHITE);
      mesh.instanceColor.needsUpdate = true;
    }
  }

  remove(id: number): void {
    const slot = this.slots.get(id);
    if (slot === undefined) return;
    const mesh = this.meshes[0]!;
    const last = this.ids.length - 1;
    if (slot !== last) {
      const moved = this.ids[last]!;
      mesh.getMatrixAt(last, tmpMatrix);
      mesh.setMatrixAt(slot, tmpMatrix);
      if (mesh.instanceColor) {
        mesh.getColorAt(last, tmpColor);
        mesh.setColorAt(slot, tmpColor);
        mesh.instanceColor.needsUpdate = true;
      }
      this.ids[slot] = moved;
      this.slots.set(moved, slot);
    }
    this.ids.pop();
    this.slots.delete(id);
    this.setCount(this.ids.length);
    mesh.instanceMatrix.needsUpdate = true;
  }

  clear(): void {
    this.ids.length = 0;
    this.slots.clear();
    this.setCount(0);
  }

  dispose(): void {
    for (const mesh of this.meshes) {
      (mesh.parent ?? this.parent).remove(mesh);
      mesh.dispose();
    }
    this.meshes.length = 0;
    this.ids.length = 0;
    this.slots.clear();
  }

  private grow(): void {
    const old = this.meshes;
    const matrices = old[0]!.instanceMatrix.array as Float32Array;
    const colors = old[0]!.instanceColor?.array as Float32Array | undefined;
    this.capacity *= 2;
    this.create(this.capacity);
    const first = this.meshes[0]!;
    (first.instanceMatrix.array as Float32Array).set(matrices);
    if (colors && first.instanceColor) (first.instanceColor.array as Float32Array).set(colors);
    for (const mesh of old) {
      (mesh.parent ?? this.parent).remove(mesh);
      mesh.dispose();
    }
  }
}

export interface ModelPoolOptions {
  /** Separate the moving pieces only for chunk draws. */
  chunk?: THREE.BufferGeometry;
  /** Dynamic stretch of `near` for chunk draws of animated buildings (avoids a second geometry). */
  chunkStretch?: Stretch;
  chunksOnly?: boolean;
  /** What the screen draws up close. */
  near: THREE.BufferGeometry;
  /** Optional stretch of `near` for screen draws so screen and shadow share one BufferGeometry. */
  nearStretch?: Stretch;
  /** What the screen draws zoomed far out (may be `near`). */
  far: THREE.BufferGeometry;
  /** What the shadow map draws, or null when the model casts no shadow. */
  shadow: THREE.BufferGeometry | null;
  material: THREE.Material;
  /** Allocate per-instance colours (multiplied with the model's own colours). */
  colors?: boolean;
  /** The model turns about more than the vertical (the windmill's blades): bound it by a sphere. */
  spins?: boolean;
  /**
   * Minimum total whole-map triangles before splitting into per-chunk draws.
   * Zero (default) always draws per chunk in `Detail.Chunks`.
   */
  minChunkTris?: number;
  /** Minimum instance count before splitting into per-chunk draws (default 1). */
  minChunkInstances?: number;
}

/** How a model is drawn: one draw per chunk on screen, one for the whole map, or one for the whole map with the far model. */
export const Detail = { Chunks: 0, Whole: 1, Far: 2 } as const;
export type Detail = (typeof Detail)[keyof typeof Detail];

/** Extra room around every instance's box, for the wind in the trees at its strongest. */
const SWAY_ROOM = 0.3;

/** Turns `matrix`, where a model stands, into where its moving part `part` is now. For the rest see `ModelPool.animate`. */
export function movePart(
  matrix: THREE.Matrix4, part: ModelPart, { way, speed, reach, from }: Motion, id: number,
  sail: number, flutter: number, gust: number, wheel: number, clock: number,
): void {
  const swing = Math.sin(clock * speed + id);
  const angle = way === 'wind' ? sail * speed + id : way === 'river' ? wheel + id : way === 'turn' ? clock * speed + id
    : way === 'circle' ? flutter + id : way === 'rock' ? 0.058 * Math.sin(flutter * 0.6 + id)
      : way === 'flap' ? Math.sin(flutter + id) * reach * (0.45 + 0.9 * gust) : way === 'sway' ? swing * reach : 0;
  matrix.multiply(part.rest).multiply(rotation.makeRotationAxis(part.axis, angle));
  if (way === 'rock') matrix.elements[13] += 0.021 * Math.cos(flutter * 0.6 + id);
  else if (way === 'slide' || way === 'hover') matrix.multiply(rotation.makeTranslation(part.axis.x * swing * reach, part.axis.y * swing * reach, part.axis.z * swing * reach));
  else if (way === 'ride') {
    const d = from + rideAt(clock * speed + id) * reach;
    matrix.multiply(rotation.makeTranslation(part.axis.x * d, part.axis.y * d, part.axis.z * d));
  }
}

/** Every instance of one model on the map: per-chunk draws, whole-map draws and the shadow-map draw. */
export class ModelPool {
  /** Meshes: the whole map up close, optional still whole-map mesh, optional far mesh, then the shadow. */
  private whole: InstancePool;
  private wholeBox = new THREE.Box3();
  private stillMesh: number;
  private farMesh: number;
  private chunks: (InstancePool | null)[] = new Array(CHUNKS_X * CHUNKS_Y).fill(null);
  private boxes: THREE.Box3[] = [];
  private chunkOf = new Map<number, number>();
  private detail: Detail = Detail.Chunks;
  /** Reach of the model from its origin: across the ground, and down and up. */
  private reach: number;
  private low: number;
  private high: number;
  private readonly triCount: number;
  private readonly minChunkTris: number;
  private readonly minChunkInstances: number;
  /** True when per-chunk meshes are populated and used in `Detail.Chunks`. */
  private chunked: boolean;
  readonly castsShadow: boolean;
  private parts: { part: ModelPart; pool: ModelPool; motion: Motion }[] = [];

  attach(part: ModelPart, pool: ModelPool): void {
    this.parts.push({ part, pool, motion: motionOf(part.key)! });
  }

  /**
   * Compose from the current parent each frame, including any placement bounce.
   * `sail` is how far the wind has turned the sails and `wheel` the river its
   * wheels (radians), `flutter` the phase flags flap at, `gust` how hard (0 to
   * 1), `clock` the seconds everything else goes by. See motion.ts.
   */
  animate(sail: number, flutter: number, gust: number, wheel = 0, clock = 0): void {
    for (const { part, pool, motion } of this.parts) {
      for (let i = 0; i < this.count; i++) {
        const id = this.whole.read(i, partMatrix);
        movePart(partMatrix, part, motion, id, sail, flutter, gust, wheel, clock);
        pool.updatePart(id, partMatrix, this.chunkOf.get(id)!);
      }
    }
  }

  /** Fast per-frame update for continuously animated `chunksOnly` parts: skips whole-map GPU upload and box recompute when chunked. */
  private updatePart(id: number, matrix: THREE.Matrix4, c: number): void {
    if (this.options.chunksOnly && !this.chunked && this.chunkOf.get(id) === c) {
      this.whole.setExistingMatrix(id, matrix, true);
      return;
    }
    const chunk = this.chunks[c];
    if (this.options.chunksOnly && chunk && this.chunkOf.get(id) === c) {
      // Keep whole's JS matrix current without flagging an invisible buffer for GPU upload.
      this.whole.setExistingMatrix(id, matrix, false);
      chunk.setExistingMatrix(id, matrix, true);
      return;
    }
    this.add(id, matrix, undefined, c);
  }

  private readonly parents: PoolParents;

  constructor(parent: THREE.Object3D | PoolParents, private options: ModelPoolOptions) {
    this.parents = isPoolParents(parent)
      ? parent
      : { chunks: parent, whole: parent, alwaysWhole: parent, far: parent, shadow: parent };
    const { near, far, shadow, material } = options;
    const hasStill = !!(options.chunkStretch || options.chunk);
    this.castsShadow = !!shadow;
    const countGeo = shadow ?? near;
    this.triCount = (countGeo.index ? countGeo.index.count : countGeo.getAttribute('position').count) / 3;
    this.minChunkTris = options.minChunkTris ?? 0;
    this.minChunkInstances = options.minChunkInstances ?? 1;
    this.chunked = this.minChunkTris <= 0;
    const specs: MeshSpec[] = [{
      geometry: near,
      stretch: options.nearStretch,
      material,
      shadow: false,
      box: this.wholeBox,
      parent: this.chunked
        ? this.parents.whole
        : options.chunksOnly
          ? this.parents.chunks
          : hasStill
            ? this.parents.whole
            : this.parents.alwaysWhole,
    }];
    this.stillMesh = 0;
    if (hasStill && !this.chunked) {
      this.stillMesh = specs.length;
      specs.push(this.stillSpec(this.wholeBox, this.parents.chunks));
    }
    this.farMesh = 0;
    if (far !== near) {
      this.farMesh = specs.length;
      specs.push({ geometry: far, material, shadow: false, box: this.wholeBox, parent: this.parents.far });
    }
    if (shadow) specs.push({ geometry: shadow, material, shadow: true, box: null, parent: this.parents.shadow });
    this.whole = new InstancePool(this.parents.whole, specs, !!options.colors);
    this.showDetail();

    const geometry = shadow ?? near;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const b = geometry.boundingBox!;
    const across = Math.hypot(Math.max(-b.min.x, b.max.x), Math.max(-b.min.z, b.max.z));
    if (options.spins) {
      this.reach = Math.hypot(across, Math.max(-b.min.y, b.max.y));
      this.low = -this.reach;
      this.high = this.reach;
    } else {
      this.reach = across;
      this.low = b.min.y;
      this.high = b.max.y;
    }
  }

  get count(): number {
    return this.whole.count;
  }

  get isChunked(): boolean {
    return this.chunked;
  }

  /** Updates only the per-chunk screen matrix for an existing instance; returns false when the pool is unchunked. */
  setChunkMatrix(id: number, matrix: THREE.Matrix4): boolean {
    if (!this.chunked) return false;
    const c = this.chunkOf.get(id);
    if (c === undefined) return false;
    const chunk = this.chunks[c];
    return chunk ? chunk.setExistingMatrix(id, matrix, true) : false;
  }

  setDetail(detail: Detail): void {
    if (detail === this.detail) return;
    this.detail = detail;
    this.showDetail();
  }

  private showDetail(): void {
    const chunks = this.detail === Detail.Chunks && this.chunked;
    const stillWhole = this.detail === Detail.Chunks && !this.chunked && this.stillMesh !== 0;
    const far = this.detail === Detail.Far && this.farMesh !== 0;
    const showWhole = this.options.chunksOnly
      ? this.detail === Detail.Chunks && !this.chunked
      : !chunks && !stillWhole && !far;
    this.whole.setShown(0, showWhole);
    if (this.stillMesh) this.whole.setShown(this.stillMesh, stillWhole);
    if (this.farMesh) this.whole.setShown(this.farMesh, far);
    for (const chunk of this.chunks) chunk?.setShown(0, chunks);
  }

  private stillSpec(box: THREE.Box3, parent?: THREE.Object3D): MeshSpec {
    const { near, nearStretch, chunk: still, chunkStretch, material } = this.options;
    if (chunkStretch) {
      return { geometry: chunkStretch.geometry, stretch: chunkStretch, material, shadow: false, box, parent };
    }
    if (nearStretch && !still) {
      return { geometry: nearStretch.geometry, stretch: nearStretch, material, shadow: false, box, parent };
    }
    // Without its moving part a model is the first stretch of the whole one: no second geometry for it.
    const stretch = still && !still.index && !near.index && still.getAttribute('position') === near.getAttribute('position');
    return stretch
      ? { geometry: near, first: still.drawRange.count, material, shadow: false, box, parent }
      : { geometry: still ?? near, material, shadow: false, box, parent };
  }

  private chunk(c: number): InstancePool {
    let pool = this.chunks[c];
    if (!pool) {
      const box = new THREE.Box3();
      this.boxes[c] = box;
      pool = new InstancePool(this.parents.chunks, [this.stillSpec(box)], !!this.options.colors);
      pool.setShown(0, this.detail === Detail.Chunks && this.chunked);
      this.chunks[c] = pool;
    }
    return pool;
  }

  private expandBox(box: THREE.Box3, matrix: THREE.Matrix4): void {
    const e = matrix.elements;
    const scale = Math.max(Math.hypot(e[0]!, e[1]!, e[2]!), Math.hypot(e[4]!, e[5]!, e[6]!), Math.hypot(e[8]!, e[9]!, e[10]!));
    const across = this.reach * scale + SWAY_ROOM;
    tmpLow.set(e[12]! - across, e[13]! + this.low * scale - SWAY_ROOM, e[14]! - across);
    tmpHigh.set(e[12]! + across, e[13]! + this.high * scale + SWAY_ROOM, e[14]! + across);
    box.expandByPoint(tmpLow).expandByPoint(tmpHigh);
  }

  /** Builds per-chunk meshes from `whole` when a sparse pool crosses the triangle threshold or starts a tap reaction. */
  private materializeChunks(): void {
    if (this.chunked) return;
    this.chunked = true;
    this.whole.reparent(0, this.parents.whole);
    for (let i = 0; i < this.whole.count; i++) {
      const id = this.whole.read(i, tmpMatrix);
      const c = this.chunkOf.get(id)!;
      const hasColor = this.whole.readColor(i, tmpColor);
      this.chunk(c).add(id, tmpMatrix, hasColor ? tmpColor : undefined);
      this.expandBox(this.boxes[c]!, tmpMatrix);
    }
    this.showDetail();
  }

  add(id: number, matrix: THREE.Matrix4, color?: THREE.Color, parentChunk?: number): void {
    const e = matrix.elements;
    // An offset hinge can land across a boundary. Batch it with the parent.
    const c = parentChunk ?? chunkAt(e[12]!, e[14]!);
    const before = this.chunkOf.get(id);
    if (before !== c) {
      if (this.chunked && before !== undefined) this.chunks[before]!.remove(id);
      this.chunkOf.set(id, c);
    }
    this.whole.add(id, matrix, color);
    this.expandBox(this.wholeBox, matrix);
    if (!this.chunked && this.whole.count >= this.minChunkInstances && this.whole.count * this.triCount >= this.minChunkTris) {
      this.materializeChunks();
    } else if (this.chunked) {
      const pool = this.chunk(c);
      pool.add(id, matrix, color);
      // Grow the chunk's box to hold this instance. It never shrinks while the
      // village is loaded: a little too big only costs a draw now and then.
      this.expandBox(this.boxes[c]!, matrix);
    }
    for (const { part, pool } of this.parts) {
      pool.add(id, partMatrix.multiplyMatrices(matrix, part.rest), color, c);
    }
  }

  remove(id: number): void {
    const c = this.chunkOf.get(id);
    if (c === undefined) return;
    this.chunkOf.delete(id);
    if (this.chunked) this.chunks[c]?.remove(id);
    this.whole.remove(id);
    for (const { pool } of this.parts) pool.remove(id);
  }

  /** Swap only the chunk copy. The assembled shadow and whole-map buffers stay intact. */
  replaceChunk(id: number, replacement: THREE.Object3D | null): void {
    const c = this.chunkOf.get(id);
    if (c === undefined) return;
    if (replacement && !this.chunked) this.materializeChunks();
    if (!this.chunked) return;
    const chunk = this.chunks[c]!;
    if (replacement) {
      replacement.matrixAutoUpdate = false;
      this.whole.matrixOf(id, replacement.matrix);
      replacement.updateMatrixWorld(true);
      chunk.remove(id);
    } else {
      this.whole.matrixOf(id, partMatrix);
      chunk.add(id, partMatrix);
    }
  }

  has(id: number): boolean {
    return this.chunkOf.has(id);
  }

  clear(): void {
    this.whole.clear();
    this.wholeBox.makeEmpty();
    for (const chunk of this.chunks) chunk?.clear();
    for (const box of this.boxes) box?.makeEmpty();
    this.chunkOf.clear();
  }

  dispose(): void {
    this.whole.dispose();
    for (let i = 0; i < this.chunks.length; i++) {
      this.chunks[i]?.dispose();
      this.chunks[i] = null;
    }
    this.boxes.length = 0;
    this.chunkOf.clear();
    this.parts.length = 0;
  }
}
