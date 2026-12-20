// Farm animals pottering about inside their pens. Pure decoration: where each
// animal is comes from the clock and its pen's id alone, so nothing here is
// game state and nothing is saved. One instanced draw per animal model (each
// kind comes in a couple of coats) for the whole map, plus one for their soft
// ground shadows.

import * as THREE from 'three';
import { ANIMAL_VARIANTS, BUILDINGS, type AnimalKind, type BuildingKind } from '../sim/defs';
import type { Building } from '../sim/state';
import { animalVariant } from '../sim/variants';
import type { ModelLibrary } from './models';
import { uploadFirst } from './upload';

/** The open yard inside a pen where an animal's centre may be, relative to the pen's centre (x across, z down the map). */
export interface Yard {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

const COOP_YARD: Yard = { x0: -0.16, x1: 0.70, z0: 0.03, z1: 0.70 };
const YARDS: Partial<Record<BuildingKind, Yard>> = {
  coop: COOP_YARD,
  // The hen house keeps the coop's yard: its laying wing and hopper stand clear of it.
  coop_2: COOP_YARD,
  sheep_pen: { x0: -1.035, x1: 1.035, z0: -0.166, z1: 1.035 },
  cow_pen: { x0: -0.89, x1: 0.89, z0: -0.034, z1: 0.89 },
};

/** How each kind of animal moves. */
export interface Gait {
  /** Average seconds for one "turn, walk, pause" cycle. */
  leg: number;
  /** Walking speed in tiles per second. */
  speed: number;
  /** Seconds spent turning on the spot before setting off. */
  turn: number;
  /** Height of the little bounce in each step. */
  step: number;
  /** Steps per second while walking. */
  cadence: number;
  /** Soft shadow size: across, and nose to tail. */
  shadowW: number;
  shadowL: number;
  /** While standing: peck at the ground and hop now and then (chickens), or lower the head a little (the rest). */
  pecks?: boolean;
  /** Height the animal stands at: 0 on the ground. */
  base?: number;
  /** A gentle rise and fall while still (ducks on the water). */
  float?: number;
}

const GAITS: Record<AnimalKind, Gait> = {
  chicken: { leg: 2.6, speed: 0.5, turn: 0.22, step: 0.05, cadence: 3.2, shadowW: 0.17, shadowL: 0.22, pecks: true },
  sheep: { leg: 6.5, speed: 0.3, turn: 0.55, step: 0.018, cadence: 2.2, shadowW: 0.34, shadowL: 0.5 },
  cow: { leg: 8, speed: 0.26, turn: 0.75, step: 0.014, cadence: 1.7, shadowW: 0.42, shadowL: 0.78 },
};

const KINDS: AnimalKind[] = ['chicken', 'sheep', 'cow'];
/** Every animal model, kind by kind, and where each kind's coats start in that list. */
const MODELS: string[] = KINDS.flatMap((kind) => ANIMAL_VARIANTS[kind]);
const FIRST_MODEL: number[] = KINDS.map((kind) => MODELS.indexOf(ANIMAL_VARIANTS[kind][0]!));
const TAU = Math.PI * 2;

/** Deterministic hash of four integers to [0, 1). */
export function hash4(a: number, b: number, c: number, d: number): number {
  let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 2246822519) ^ Math.imul(d, 3266489917);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2654435761);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

// Scratch values written by `target`, so working out a position allocates nothing.
let tx = 0;
let tz = 0;

/**
 * Where animal `i` of `n` in pen `id` heads to at the end of leg `k`. Each
 * animal keeps mostly to its own overlapping strip of the yard, so the herd
 * spreads out rather than piling into one corner.
 */
function target(yard: Yard, id: number, i: number, n: number, k: number): void {
  const width = (yard.x1 - yard.x0) / n;
  const lo = Math.max(yard.x0, yard.x0 + width * (i - 0.12));
  const hi = Math.min(yard.x1, yard.x0 + width * (i + 1.12));
  tx = lo + (hi - lo) * hash4(id, i, k, 11);
  tz = yard.z0 + (yard.z1 - yard.z0) * hash4(id, i, k, 23);
}

/** Shortest turn from angle `a` to angle `b`. */
function turnBetween(a: number, b: number): number {
  let d = (b - a) % TAU;
  if (d > Math.PI) d -= TAU;
  else if (d < -Math.PI) d += TAU;
  return d;
}

/** A single walker drawn separately while its head turns. */
export interface WalkerPose {
  id: number;
  key: string;
  index: number;
  mesh: THREE.Object3D;
}

export interface AnimalSpot {
  penId: number;
  index: number;
  animal: AnimalKind;
  x: number;
  z: number;
}

/** Duration of the bounce when an animal or pet is tapped, in seconds. */
const POKE_SECONDS = 0.42;
/** Duration an animal keeps its head lifted toward the player after being tapped. */
const LOOK_SECONDS = 1.6;

/**
 * Applies a quick squash-and-stretch bounce and optional head-lift pitch
 * straight to a walker's instance matrix. Allocates nothing.
 */
export function applyPoke(
  out: Float32Array, o: number, age: number, lookUp: boolean,
): void {
  if (age < POKE_SECONDS) {
    const t = age / POKE_SECONDS;
    const wave = Math.sin(t * Math.PI * 2.5) * (1 - t);
    const wide = 1 - wave * 0.16;
    const tall = 1 + wave * 0.24;
    const hop = Math.max(0, Math.sin(t * Math.PI)) * 0.12;
    out[o] = out[o]! * wide; out[o + 1] = out[o + 1]! * wide; out[o + 2] = out[o + 2]! * wide;
    out[o + 4] = out[o + 4]! * tall; out[o + 5] = out[o + 5]! * tall; out[o + 6] = out[o + 6]! * tall;
    out[o + 8] = out[o + 8]! * wide; out[o + 9] = out[o + 9]! * wide; out[o + 10] = out[o + 10]! * wide;
    out[o + 13] = out[o + 13]! + hop;
  }
  if (lookUp && age < LOOK_SECONDS) {
    const t = age / LOOK_SECONDS;
    const env = t < 0.15 ? t / 0.15 : t > 0.7 ? (1 - t) / 0.3 : 1;
    // Negative pitch around local X tilts the nose upward toward the sky/camera.
    const a = -0.34 * env;
    const c = Math.cos(a);
    const s = Math.sin(a);
    // Multiply columns 1 (up) and 2 (forward) by Rx(a).
    const m4 = out[o + 4]!, m5 = out[o + 5]!, m6 = out[o + 6]!;
    const m8 = out[o + 8]!, m9 = out[o + 9]!, m10 = out[o + 10]!;
    out[o + 4] = m4 * c + m8 * s;
    out[o + 5] = m5 * c + m9 * s;
    out[o + 6] = m6 * c + m10 * s;
    out[o + 8] = m8 * c - m4 * s;
    out[o + 9] = m9 * c - m5 * s;
    out[o + 10] = m10 * c - m6 * s;
  }
}

export class Herd {
  private meshes: THREE.InstancedMesh[] = [];
  private capacity: number[] = MODELS.map(() => 8);
  private shadow: THREE.InstancedMesh | null = null;
  private shadowCapacity = 0;
  private counts = new Int32Array(MODELS.length);
  private shadowGeometry: THREE.BufferGeometry;
  private shadowMaterial: THREE.Material;
  private posX = new Float32Array(16);
  private posZ = new Float32Array(16);
  private penIds = new Int32Array(16);
  private indices = new Int32Array(16);
  private kinds = new Uint8Array(16);
  private pokes = new Map<number, number>();
  private sizedRev = -1;
  visible = 0;

  constructor(private scene: THREE.Scene, private models: ModelLibrary, private material: THREE.Material) {
    this.shadowGeometry = new THREE.CircleGeometry(0.5, 14).rotateX(-Math.PI / 2);
    this.shadowMaterial = new THREE.MeshBasicMaterial({
      color: 0x1d2a12, transparent: true, opacity: 0.26, depthWrite: false,
    });
    for (let m = 0; m < MODELS.length; m++) this.meshes.push(this.make(this.models.get(MODELS[m]!), this.material, 8));
    this.shadow = this.make(this.shadowGeometry, this.shadowMaterial, 16);
    this.shadow.renderOrder = 1;
    this.shadowCapacity = 16;
  }

  private make(geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    // Animals are spread over the map, and they never cast real shadows: the
    // shadow map is only redrawn when something is built.
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.count = 0;
    mesh.visible = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(mesh);
    return mesh;
  }

  private grow(k: number, needed: number): void {
    let capacity = this.capacity[k]!;
    while (capacity < needed) capacity *= 2;
    const old = this.meshes[k]!;
    this.scene.remove(old);
    old.dispose();
    this.meshes[k] = this.make(this.models.get(MODELS[k]!), this.material, capacity);
    this.capacity[k] = capacity;
  }

  private growShadow(needed: number): void {
    let capacity = this.shadowCapacity;
    while (capacity < needed) capacity *= 2;
    const old = this.shadow!;
    this.scene.remove(old);
    old.dispose();
    this.shadow = this.make(this.shadowGeometry, this.shadowMaterial, capacity);
    this.shadow.renderOrder = 1;
    this.shadowCapacity = capacity;
  }

  /** Places every animal of every pen in `pens` for the moment `time` (seconds). Returns how many were drawn. */
  update(pens: Building[], time: number, pose?: WalkerPose, rev = -1): number {
    const counts = this.counts;
    if (rev < 0 || rev !== this.sizedRev) {
      this.sizedRev = rev;
      counts.fill(0);
      for (const pen of pens) {
        const produce = BUILDINGS[pen.kind].produce;
        if (!produce?.animal || !YARDS[pen.kind]) continue;
        const first = FIRST_MODEL[KINDS.indexOf(produce.animal)]!;
        for (let i = 0; i < produce.count; i++) counts[first + animalVariant(pen.id, i)]!++;
      }
      let total = 0;
      for (let k = 0; k < MODELS.length; k++) {
        if (counts[k]! > this.capacity[k]!) this.grow(k, counts[k]!);
        total += counts[k]!;
      }
      if (total > this.shadowCapacity) this.growShadow(total);
      if (total > this.posX.length) {
        let cap = this.posX.length;
        while (cap < total) cap *= 2;
        this.posX = new Float32Array(cap);
        this.posZ = new Float32Array(cap);
        this.penIds = new Int32Array(cap);
        this.indices = new Int32Array(cap);
        this.kinds = new Uint8Array(cap);
      }
    }

    counts.fill(0);
    const shadows = this.shadow!.instanceMatrix.array as Float32Array;
    let s = 0;
    for (const pen of pens) {
      const def = BUILDINGS[pen.kind];
      const produce = def.produce;
      const yard = YARDS[pen.kind];
      if (!produce?.animal || !yard) continue;
      const animalIdx = KINDS.indexOf(produce.animal);
      const first = FIRST_MODEL[animalIdx]!;
      const gait = GAITS[produce.animal];
      const cx = pen.x + def.w / 2;
      const cz = pen.y + def.h / 2;
      const n = produce.count;
      for (let i = 0; i < n; i++) {
        const k = first + animalVariant(pen.id, i);
        const array = this.meshes[k]!.instanceMatrix.array as Float32Array;
        const offset = counts[k]! * 16;
        placeWalker(array, offset, shadows, s * 16, yard, gait, pen.id, i, n, cx, cz, time);
        this.posX[s] = array[offset + 12]!;
        this.posZ[s] = array[offset + 14]!;
        this.penIds[s] = pen.id;
        this.indices[s] = i;
        this.kinds[s] = animalIdx;
        if (pose && pose.id === pen.id && pose.index === i && pose.key === MODELS[k]) {
          pose.mesh.matrix.fromArray(array, offset);
          pose.mesh.matrixWorldNeedsUpdate = true;
          pose.mesh.visible = true;
        } else {
          const key = pen.id * 16 + i;
          const pokedAt = this.pokes.get(key);
          if (pokedAt !== undefined) {
            const age = time - pokedAt;
            if (age >= LOOK_SECONDS) this.pokes.delete(key);
            else if (age >= 0) applyPoke(array, offset, age, true);
          }
          counts[k]!++;
        }
        s++;
      }
    }

    for (let k = 0; k < MODELS.length; k++) this.upload(this.meshes[k]!, counts[k]!);
    this.upload(this.shadow!, s);
    this.visible = s;
    return s;
  }

  /** Makes one animal bounce and look up toward the camera. */
  poke(penId: number, index: number, time: number): void {
    this.pokes.set(penId * 16 + index, time);
  }

  /** Reads the last drawn position of slot `s` (0 <= s < visible) without allocating. */
  slotX(s: number): number { return this.posX[s]!; }
  slotZ(s: number): number { return this.posZ[s]!; }
  slotPen(s: number): number { return this.penIds[s]!; }
  slotIndex(s: number): number { return this.indices[s]!; }
  slotAnimal(s: number): AnimalKind { return KINDS[this.kinds[s]!]!; }

  /** Finds the current ground position of a specific animal, writing into `out`. */
  find(penId: number, index: number, out: { x: number; y: number }): boolean {
    for (let s = 0; s < this.visible; s++) {
      if (this.penIds[s] === penId && this.indices[s] === index) {
        out.x = this.posX[s]!;
        out.y = this.posZ[s]!;
        return true;
      }
    }
    return false;
  }

  /** Uploads only the part of a buffer in use, and nothing at all when it is empty. */
  private upload(mesh: THREE.InstancedMesh, count: number): void {
    mesh.count = count;
    mesh.visible = count > 0;
    if (count === 0) return;
    uploadFirst(mesh.instanceMatrix, count, 16);
  }
}

/**
 * Writes one walking animal's matrix, and its shadow's unless `shadows` is
 * null, straight into instance buffers: animal `i` of `n` sharing `yard`
 * (relative to (cx, cz)), keyed by `id`, at the moment `time`. Allocates nothing.
 */
export function placeWalker(
  out: Float32Array, o: number, shadows: Float32Array | null, so: number, yard: Yard, gait: Gait,
  id: number, i: number, n: number, cx: number, cz: number, time: number,
): void {
  // Each animal has its own rhythm, so they never move in step.
  const legTime = gait.leg * (0.8 + 0.4 * hash4(id, i, 0, 3));
  const u = (time + hash4(id, i, 0, 5) * 1000) / legTime;
  const leg = Math.floor(u);
  const f = (u - leg) * legTime;

  // Legs run from the previous target to this one; the leg before decides
  // which way the animal was facing when it stopped.
  target(yard, id, i, n, leg - 2);
  const ax = tx;
  const az = tz;
  target(yard, id, i, n, leg - 1);
  const bx = tx;
  const bz = tz;
  target(yard, id, i, n, leg);
  const dx = tx - bx;
  const dz = tz - bz;
  const dist = Math.hypot(dx, dz);
  const before = Math.atan2(bx - ax, bz - az);
  const heading = dist > 1e-4 ? Math.atan2(dx, dz) : before;

  const walkTime = Math.max(0.2, Math.min(dist / gait.speed, legTime - gait.turn - 0.4));
  const w = Math.min(1, Math.max(0, (f - gait.turn) / walkTime));
  const walking = f > gait.turn && w < 1;
  // Ease in and out, so they set off and stop gently.
  const e = w * w * (3 - 2 * w);
  const x = cx + bx + dx * e;
  const z = cz + bz + dz * e;
  const yaw = f < gait.turn ? before + turnBetween(before, heading) * smooth(f / gait.turn) : heading;

  let y = gait.base ?? 0;
  let pitch = 0;
  if (walking) {
    // Little steps; chickens hop.
    y += Math.abs(Math.sin((f - gait.turn) * gait.cadence * Math.PI)) * gait.step;
  } else if (f >= gait.turn) {
    const rest = f - gait.turn - walkTime;
    if (gait.pecks) {
      // Pecking at the ground, now and then a hop on the spot.
      const peck = Math.sin(rest * 9);
      pitch = peck > 0.2 ? (peck - 0.2) * 0.75 : 0;
      if (hash4(id, i, leg, 7) < 0.35 && rest > 0.3 && rest < 0.65) y += Math.sin(((rest - 0.3) / 0.35) * Math.PI) * 0.07;
    } else if (!gait.float) {
      // Grazing: the head goes down a touch while they stand.
      pitch = 0.05 * smooth(Math.min(1, rest / 0.8));
    }
  }
  // Riding the ripples, swimming or not.
  if (gait.float) y += Math.sin(time * 1.7 + id * 1.3 + i) * gait.float;

  // Rotation about y (yaw) then about x (pitch, nose down), no scaling.
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  out[o] = cy; out[o + 1] = 0; out[o + 2] = -sy; out[o + 3] = 0;
  out[o + 4] = sy * sp; out[o + 5] = cp; out[o + 6] = cy * sp; out[o + 7] = 0;
  out[o + 8] = sy * cp; out[o + 9] = -sp; out[o + 10] = cy * cp; out[o + 11] = 0;
  out[o + 12] = x; out[o + 13] = y; out[o + 14] = z; out[o + 15] = 1;

  if (!shadows) return;
  // An oval shadow under the body, shrinking a little in the air.
  const lift = 1 - (y - (gait.base ?? 0)) * 2.5;
  const sw = gait.shadowW * lift;
  const sl = gait.shadowL * lift;
  shadows[so] = cy * sw; shadows[so + 1] = 0; shadows[so + 2] = -sy * sw; shadows[so + 3] = 0;
  shadows[so + 4] = 0; shadows[so + 5] = 1; shadows[so + 6] = 0; shadows[so + 7] = 0;
  shadows[so + 8] = sy * sl; shadows[so + 9] = 0; shadows[so + 10] = cy * sl; shadows[so + 11] = 0;
  shadows[so + 12] = x; shadows[so + 13] = 0.016; shadows[so + 14] = z; shadows[so + 15] = 1;
}
