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
import { MAP_H, MAP_W } from '../sim/defs';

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
  material: THREE.Material;
  /** Drawn for the shadow map only (on SHADOW_LAYER), or on screen only. */
  shadow: boolean;
  /** Box the instances are kept inside, or null to never be left out. */
  box: THREE.Box3 | null;
  renderOrder?: number;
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
      if (spec.shadow) mesh.layers.set(SHADOW_LAYER);
      if (spec.renderOrder !== undefined) mesh.renderOrder = spec.renderOrder;
      this.parent.add(mesh);
      return mesh;
    });
    this.updateVisible();
  }

  get count(): number {
    return this.ids.length;
  }

  read(slot: number, matrix: THREE.Matrix4): number {
    this.meshes[0]!.getMatrixAt(slot, matrix);
    return this.ids[slot]!;
  }

  matrixOf(id: number, matrix: THREE.Matrix4): void {
    this.meshes[0]!.getMatrixAt(this.slots.get(id)!, matrix);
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
      this.parent.remove(mesh);
      mesh.dispose();
    }
  }
}

export interface ModelPoolOptions {
  /** Separate the moving pieces only for chunk draws. */
  chunk?: THREE.BufferGeometry;
  chunksOnly?: boolean;
  /** What the screen draws up close. */
  near: THREE.BufferGeometry;
  /** What the screen draws zoomed far out (may be `near`). */
  far: THREE.BufferGeometry;
  /** What the shadow map draws, or null when the model casts no shadow. */
  shadow: THREE.BufferGeometry | null;
  material: THREE.Material;
  /** Allocate per-instance colours (multiplied with the model's own colours). */
  colors?: boolean;
  /** The model turns about more than the vertical (the windmill's blades): bound it by a sphere. */
  spins?: boolean;
}

/** How a model is drawn: one draw per chunk on screen, one for the whole map, or one for the whole map with the far model. */
export const Detail = { Chunks: 0, Whole: 1, Far: 2 } as const;
export type Detail = (typeof Detail)[keyof typeof Detail];

/** Extra room around every instance's box, for the wind in the trees at its strongest. */
const SWAY_ROOM = 0.3;

/** Every instance of one model on the map: per-chunk draws, whole-map draws and the shadow-map draw. */
export class ModelPool {
  /** Meshes: the whole map up close, then far (when there is a far model), then the shadow. */
  private whole: InstancePool;
  private farMesh: number;
  private chunks: (InstancePool | null)[] = new Array(CHUNKS_X * CHUNKS_Y).fill(null);
  private boxes: THREE.Box3[] = [];
  private chunkOf = new Map<number, number>();
  private detail: Detail = Detail.Chunks;
  /** Reach of the model from its origin: across the ground, and down and up. */
  private reach: number;
  private low: number;
  private high: number;
  readonly castsShadow: boolean;
  private parts: { part: ModelPart; pool: ModelPool }[] = [];

  attach(part: ModelPart, pool: ModelPool): void {
    this.parts.push({ part, pool });
  }

  /**
   * Compose from the current parent each frame, including any placement bounce.
   * The wind drives them: `sail` is how far the sails have turned (radians),
   * `flutter` the phase flags and banners flap at, `gust` how hard (0 to 1).
   * A water wheel (`__wheel`) turns with the river instead: `wheel` radians.
   */
  animate(sail: number, flutter: number, gust: number, wheel = 0): void {
    for (const { part, pool } of this.parts) {
      const wheels = part.key.endsWith('__wheel');
      const sails = wheels || part.key.endsWith('__sails');
      const turned = wheels ? wheel : sail;
      const bees = part.key.endsWith('__bees');
      const boat = part.key.endsWith('__boat');
      const amplitude = (part.key.includes('__banner') ? 0.07 : 0.21) * (0.45 + 0.9 * gust);
      for (let i = 0; i < this.count; i++) {
        const id = this.whole.read(i, partMatrix);
        const angle = sails ? turned + id : bees ? flutter + id :
          boat ? 0.058 * Math.sin(flutter * 0.6 + id) : Math.sin(flutter + id) * amplitude;
        partMatrix.multiply(part.rest).multiply(rotation.makeRotationAxis(part.axis, angle));
        if (boat) partMatrix.elements[13] += 0.021 * Math.cos(flutter * 0.6 + id);
        pool.add(id, partMatrix, undefined, this.chunkOf.get(id));
      }
    }
  }

  constructor(private parent: THREE.Object3D, private options: ModelPoolOptions) {
    const { near, far, shadow, material } = options;
    const specs: MeshSpec[] = [{ geometry: near, material, shadow: false, box: null }];
    this.farMesh = 0;
    if (far !== near) {
      this.farMesh = specs.length;
      specs.push({ geometry: far, material, shadow: false, box: null });
    }
    if (shadow) specs.push({ geometry: shadow, material, shadow: true, box: null });
    this.whole = new InstancePool(parent, specs, !!options.colors);
    this.castsShadow = !!shadow;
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

  setDetail(detail: Detail): void {
    if (detail === this.detail) return;
    this.detail = detail;
    this.showDetail();
  }

  private showDetail(): void {
    const chunks = this.detail === Detail.Chunks;
    const far = this.detail === Detail.Far && this.farMesh !== 0;
    this.whole.setShown(0, !chunks && !far && !this.options.chunksOnly);
    if (this.farMesh) this.whole.setShown(this.farMesh, far);
    for (const chunk of this.chunks) chunk?.setShown(0, chunks);
  }


  private chunk(c: number): InstancePool {
    let pool = this.chunks[c];
    if (!pool) {
      const box = new THREE.Box3();
      this.boxes[c] = box;
      pool = new InstancePool(this.parent, [{ geometry: this.options.chunk ?? this.options.near, material: this.options.material, shadow: false, box }], !!this.options.colors);
      pool.setShown(0, this.detail === Detail.Chunks);
      this.chunks[c] = pool;
    }
    return pool;
  }

  add(id: number, matrix: THREE.Matrix4, color?: THREE.Color, parentChunk?: number): void {
    const e = matrix.elements;
    // An offset hinge can land across a boundary. Batch it with the parent.
    const c = parentChunk ?? chunkAt(e[12]!, e[14]!);
    const before = this.chunkOf.get(id);
    if (before !== c) {
      if (before !== undefined) this.chunks[before]!.remove(id);
      this.chunkOf.set(id, c);
    }
    this.whole.add(id, matrix, color);
    const pool = this.chunk(c);
    pool.add(id, matrix, color);
    // Grow the chunk's box to hold this instance. It never shrinks while the
    // village is loaded: a little too big only costs a draw now and then.
    const scale = Math.max(Math.hypot(e[0]!, e[1]!, e[2]!), Math.hypot(e[4]!, e[5]!, e[6]!), Math.hypot(e[8]!, e[9]!, e[10]!));
    const across = this.reach * scale + SWAY_ROOM;
    const box = this.boxes[c]!;
    tmpLow.set(e[12]! - across, e[13]! + this.low * scale - SWAY_ROOM, e[14]! - across);
    tmpHigh.set(e[12]! + across, e[13]! + this.high * scale + SWAY_ROOM, e[14]! + across);
    box.expandByPoint(tmpLow).expandByPoint(tmpHigh);
    for (const { part, pool } of this.parts) {
      pool.add(id, partMatrix.multiplyMatrices(matrix, part.rest), color, c);
    }
  }

  remove(id: number): void {
    const c = this.chunkOf.get(id);
    if (c === undefined) return;
    this.chunkOf.delete(id);
    this.chunks[c]!.remove(id);
    this.whole.remove(id);
    for (const { pool } of this.parts) pool.remove(id);
  }

  /** Swap only the chunk copy. The assembled shadow and whole-map buffers stay intact. */
  replaceChunk(id: number, replacement: THREE.Object3D | null): void {
    const c = this.chunkOf.get(id);
    if (c === undefined) return;
    const chunk = this.chunks[c]!;
    if (replacement) {
      this.whole.matrixOf(id, replacement.matrix);
      replacement.matrixWorldNeedsUpdate = true;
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
    for (const chunk of this.chunks) chunk?.clear();
    for (const box of this.boxes) box?.makeEmpty();
    this.chunkOf.clear();
  }
}
