// A growable set of instances of one model, addressed by id.
// Everything of one kind is drawn in a single draw call.

import * as THREE from 'three';

export interface PoolOptions {
  castShadow?: boolean;
  receiveShadow?: boolean;
  /** Allocate per-instance colours (multiplied with the model's own colours). */
  colors?: boolean;
  renderOrder?: number;
}

const WHITE = new THREE.Color(1, 1, 1);
const tmpMatrix = new THREE.Matrix4();
const tmpColor = new THREE.Color();

export class InstancePool {
  mesh: THREE.InstancedMesh;
  private capacity: number;
  private ids: number[] = [];
  private slots = new Map<number, number>();

  constructor(
    private parent: THREE.Object3D,
    private geometry: THREE.BufferGeometry,
    private material: THREE.Material,
    private options: PoolOptions = {},
    capacity = 8,
  ) {
    this.capacity = capacity;
    this.mesh = this.create(capacity);
  }

  private create(capacity: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
    mesh.count = 0;
    // Instances are spread over the whole map; one bounding volume would be useless.
    mesh.frustumCulled = false;
    mesh.castShadow = !!this.options.castShadow;
    mesh.receiveShadow = !!this.options.receiveShadow;
    if (this.options.renderOrder !== undefined) mesh.renderOrder = this.options.renderOrder;
    if (this.options.colors) mesh.setColorAt(0, WHITE);
    this.parent.add(mesh);
    return mesh;
  }

  get count(): number {
    return this.ids.length;
  }

  has(id: number): boolean {
    return this.slots.has(id);
  }

  add(id: number, matrix: THREE.Matrix4, color?: THREE.Color): void {
    let slot = this.slots.get(id);
    if (slot === undefined) {
      if (this.ids.length === this.capacity) this.grow();
      slot = this.ids.length;
      this.ids.push(id);
      this.slots.set(id, slot);
      this.mesh.count = this.ids.length;
    }
    this.mesh.setMatrixAt(slot, matrix);
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) {
      this.mesh.setColorAt(slot, color ?? WHITE);
      this.mesh.instanceColor.needsUpdate = true;
    }
  }

  remove(id: number): void {
    const slot = this.slots.get(id);
    if (slot === undefined) return;
    const last = this.ids.length - 1;
    if (slot !== last) {
      const moved = this.ids[last]!;
      this.mesh.getMatrixAt(last, tmpMatrix);
      this.mesh.setMatrixAt(slot, tmpMatrix);
      if (this.mesh.instanceColor) {
        this.mesh.getColorAt(last, tmpColor);
        this.mesh.setColorAt(slot, tmpColor);
        this.mesh.instanceColor.needsUpdate = true;
      }
      this.ids[slot] = moved;
      this.slots.set(moved, slot);
    }
    this.ids.pop();
    this.slots.delete(id);
    this.mesh.count = this.ids.length;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear(): void {
    this.ids.length = 0;
    this.slots.clear();
    this.mesh.count = 0;
  }

  private grow(): void {
    const old = this.mesh;
    const next = this.create(this.capacity * 2);
    (next.instanceMatrix.array as Float32Array).set(old.instanceMatrix.array as Float32Array);
    if (old.instanceColor && next.instanceColor) {
      (next.instanceColor.array as Float32Array).set(old.instanceColor.array as Float32Array);
    }
    next.count = old.count;
    this.parent.remove(old);
    old.dispose();
    this.mesh = next;
    this.capacity *= 2;
  }
}
