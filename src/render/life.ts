// Life about the village that is only picture: ducks, lily pads and reeds on
// the ponds, and the dogs and cats that live at some homes. Where each goes is
// worked out from the map whenever it changes; where a duck or a pet is at a
// moment comes from the clock alone, as for the animals in pens. Nothing here
// is game state and nothing is saved.

import * as THREE from 'three';
import { BUILDINGS, DUCKS_MAX, DUCKS_MIN, DUCK_TILES, LILY_SHARE, MAP_H, MAP_W, REED_SHARE, RIVER_LIFE } from '../sim/defs';
import { hash2, inBounds, regionAt, tileIndex, type Building, type GameState } from '../sim/state';
import { petOf } from '../sim/variants';
import { applyPoke, placeWalker, type Gait, type WalkerPose, type Yard } from './animals';
import type { ModelLibrary } from './models';
import { uploadFirst } from './upload';

/** A model standing still somewhere: position on the ground, a turn about y and a size. */
export interface Spot {
  x: number;
  z: number;
  turn: number;
  size: number;
}

/** Something that potters about inside a yard (in map coordinates). */
export interface Wanderer {
  model: CritterModel;
  yard: Yard;
  /** Keys its rhythm and its path, so no two move alike. */
  id: number;
  /** When several share a yard: which of them this is, and how many. Each keeps mostly to its own strip. */
  i?: number;
  n?: number;
}

export type CritterModel = 'duck' | 'dog' | 'cat';
const MODELS: CritterModel[] = ['duck', 'dog', 'cat'];

const GAITS: Record<CritterModel, Gait> = {
  // A slow paddle, turning lazily, bobbing on the ripples. Ducks cast no ground shadow.
  duck: { leg: 8, speed: 0.14, turn: 1.1, step: 0, cadence: 0, shadowW: 0, shadowL: 0, base: 0.012, float: 0.008 },
  dog: { leg: 3.6, speed: 0.55, turn: 0.3, step: 0.02, cadence: 3.4, shadowW: 0.2, shadowL: 0.38 },
  cat: { leg: 6.5, speed: 0.3, turn: 0.55, step: 0.01, cadence: 2.6, shadowW: 0.15, shadowL: 0.3 },
};

/** Height of the pond surface, where pads float and ducks swim (see effects.ts). */
const WATER_Y = 0.012;
/** Biggest pond yard a duck keeps to, in tiles. */
const DUCK_YARD = 3;
/** How far inside its yard's tiles a pet keeps, so it never pokes into a wall. */
const PET_MARGIN = 0.3;

export interface PondDecor {
  lilies: Spot[];
  reeds: Spot[];
  riverReeds: Spot[];
  riverRocks: Spot[];
  /** One yard per duck. */
  ducks: Wanderer[];
}

/**
 * Lily pads on open water, reeds along the shore and the ducks' patches of
 * each pond, chosen from the map and the seed. Tiles under a bridge or jetty
 * get none of these.
 */
export function pondDecor(state: GameState, sea: (x: number, y: number) => boolean = () => false): PondDecor {
  const seed = state.seed;
  const wet = (x: number, y: number): boolean => inBounds(x, y) && state.water[tileIndex(x, y)] === 1;
  const open = (x: number, y: number): boolean => wet(x, y) && state.grid[tileIndex(x, y)] === 0;
  /** Water on every side, corners too, and nothing built over it: well away from the shore. */
  const interior = (x: number, y: number): boolean => {
    if (!open(x, y) || sea(x, y)) return false;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!wet(x + dx, y + dy)) return false;
    return true;
  };

  const lilies: Spot[] = [];
  const reeds: Spot[] = [];
  const riverReeds: Spot[] = [];
  const riverRocks: Spot[] = [];
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      // Nothing of a pond grows in the sea.
      if (!open(x, y) || sea(x, y)) continue;
      // Which way the land is, if it touches this tile at all.
      let lx = 0;
      let ly = 0;
      if (!wet(x - 1, y)) lx--;
      if (!wet(x + 1, y)) lx++;
      if (!wet(x, y - 1)) ly--;
      if (!wet(x, y + 1)) ly++;
      const shore = !wet(x - 1, y) || !wet(x + 1, y) || !wet(x, y - 1) || !wet(x, y + 1);
      const turn = hash2(x, y, seed + 611) * Math.PI * 2;
      // A flowing river has far fewer reeds and lily pads than a still pond.
      const river = regionAt(x, y) !== 'valley';
      const still = river ? RIVER_LIFE : 1;
      if (shore) {
        if (hash2(x, y, seed + 613) >= REED_SHARE * still) continue;
        // Reeds grow in the shallows at the foot of the bank.
        const len = Math.hypot(lx, ly) || 1;
        const bank = !river ? reeds : hash2(x, y, seed + 623) < 0.5 ? riverReeds : riverRocks;
        bank.push({
          x: x + 0.5 + (lx / len) * 0.28 + (hash2(x, y, seed + 617) - 0.5) * 0.12,
          z: y + 0.5 + (ly / len) * 0.28 + (hash2(x, y, seed + 619) - 0.5) * 0.12,
          turn, size: 0.85 + hash2(x, y, seed + 621) * 0.3,
        });
      } else if (hash2(x, y, seed + 601) < LILY_SHARE * still) {
        lilies.push({
          x: x + 0.5 + (hash2(x, y, seed + 603) - 0.5) * 0.3,
          z: y + 0.5 + (hash2(x, y, seed + 607) - 0.5) * 0.3,
          turn, size: 0.8 + hash2(x, y, seed + 609) * 0.3,
        });
      }
    }
  }

  // Each pond (water joined edge to edge) gets a few ducks, each keeping to a
  // patch of tiles well away from the shore. A patch is a rectangle of such
  // tiles, so a duck swimming straight across it never reaches the bank.
  const ducks: Wanderer[] = [];
  const seen = new Uint8Array(MAP_W * MAP_H);
  let pond = 0;
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || !state.water[start]) continue;
    const inner: number[] = [];
    const stack = [start];
    seen[start] = 1;
    while (stack.length > 0) {
      const i = stack.pop()!;
      const x = i % MAP_W;
      const y = (i / MAP_W) | 0;
      if (interior(x, y)) inner.push(i);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        if (!wet(x + dx, y + dy)) continue;
        const j = tileIndex(x + dx, y + dy);
        if (seen[j]) continue;
        seen[j] = 1;
        stack.push(j);
      }
    }
    pond++;
    if (inner.length === 0) continue;
    inner.sort((a, b) => a - b);
    const count = Math.min(inner.length, Math.max(DUCKS_MIN, Math.min(DUCKS_MAX, Math.round(inner.length / DUCK_TILES))));
    const first = ducks.length;
    for (let k = 0; k < count; k++) {
      // One from each share of the pond's open water, so they spread out rather than bunch up.
      const home = inner[Math.floor(((k + hash2(start, k, seed + 631)) / count) * inner.length)]!;
      // On a small pond a home can fall in a patch already given out: share it, each in its own lane.
      const hx = home % MAP_W + 0.5;
      const hy = ((home / MAP_W) | 0) + 0.5;
      const shared = ducks.slice(first).find((d) => hx > d.yard.x0 && hx < d.yard.x1 && hy > d.yard.z0 && hy < d.yard.z1);
      if (shared) {
        const n = (shared.n ?? 1) + 1;
        for (const d of ducks) if (d.yard === shared.yard) d.n = n;
        ducks.push({ model: 'duck', yard: shared.yard, id: pond * 64 + k + 1, i: n - 1, n });
        continue;
      }
      let x0 = home % MAP_W;
      let x1 = x0;
      let y0 = (home / MAP_W) | 0;
      let y1 = y0;
      const column = (x: number): boolean => {
        for (let y = y0; y <= y1; y++) if (!interior(x, y)) return false;
        return true;
      };
      const row = (y: number): boolean => {
        for (let x = x0; x <= x1; x++) if (!interior(x, y)) return false;
        return true;
      };
      for (let grew = true; grew;) {
        grew = false;
        if (x1 - x0 + 1 < DUCK_YARD && column(x1 + 1)) { x1++; grew = true; }
        if (x1 - x0 + 1 < DUCK_YARD && column(x0 - 1)) { x0--; grew = true; }
        if (y1 - y0 + 1 < DUCK_YARD && row(y1 + 1)) { y1++; grew = true; }
        if (y1 - y0 + 1 < DUCK_YARD && row(y0 - 1)) { y0--; grew = true; }
      }
      ducks.push({ model: 'duck', yard: { x0: x0 + 0.2, x1: x1 + 0.8, z0: y0 + 0.2, z1: y1 + 0.8 }, id: pond * 64 + k + 1 });
    }
  }
  return { lilies, reeds, riverReeds, riverRocks, ducks };
}

/**
 * The dogs and cats, one at each home that has one (see `petOf`), keeping to
 * the free tiles along one side of it: the front if it can, else a side, else
 * the back. A home walled in on every side keeps its pet indoors.
 */
export function petYards(state: GameState): Wanderer[] {
  const free = (x: number, y: number): boolean => {
    if (!inBounds(x, y)) return false;
    const i = tileIndex(x, y);
    if (state.water[i]) return false;
    const id = state.grid[i]!;
    return id === 0 || BUILDINGS[state.byId.get(id)?.kind ?? 'road'].flat === true;
  };
  const out: Wanderer[] = [];
  for (const home of state.buildings) {
    const pet = petOf(home);
    if (!pet) continue;
    const yard = sideYard(home, free);
    if (yard) out.push({ model: pet, yard, id: home.id });
  }
  return out;
}

/** The longest run of free tiles along the first side of `b` that has any, as a yard; null if none. */
function sideYard(b: Building, free: (x: number, y: number) => boolean): Yard | null {
  const def = BUILDINGS[b.kind];
  // Front (+y, where doors face), right, left, back.
  const sides: [number, number, number, number, number][] = [
    [b.x, b.y + def.h, 1, 0, def.w],
    [b.x + def.w, b.y, 0, 1, def.h],
    [b.x - 1, b.y, 0, 1, def.h],
    [b.x, b.y - 1, 1, 0, def.w],
  ];
  for (const [sx, sy, dx, dy, n] of sides) {
    let bestStart = -1;
    let bestLen = 0;
    let runStart = -1;
    for (let k = 0; k <= n; k++) {
      const ok = k < n && free(sx + dx * k, sy + dy * k);
      if (ok && runStart < 0) runStart = k;
      if (!ok && runStart >= 0) {
        if (k - runStart > bestLen) {
          bestLen = k - runStart;
          bestStart = runStart;
        }
        runStart = -1;
      }
    }
    if (bestLen === 0) continue;
    const ax = sx + dx * bestStart;
    const ay = sy + dy * bestStart;
    const bx = ax + dx * (bestLen - 1);
    const by = ay + dy * (bestLen - 1);
    return { x0: ax + PET_MARGIN, x1: bx + 1 - PET_MARGIN, z0: ay + PET_MARGIN, z1: by + 1 - PET_MARGIN };
  }
  return null;
}

/**
 * Draws the ducks and pets: one instanced draw per model in use, and one for
 * the pets' soft shadows. Writes straight into the instance buffers each
 * frame; allocates only when the map changes.
 */
export class Critters {
  private meshes: THREE.InstancedMesh[] = [];
  private capacity: number[] = MODELS.map(() => 8);
  private shadow: THREE.InstancedMesh;
  private shadowCapacity = 16;
  private counts = new Int32Array(MODELS.length);
  private shadowGeometry: THREE.BufferGeometry;
  private shadowMaterial: THREE.Material;
  private list: Wanderer[] = [];
  /** Index into MODELS of each entry in `list`. */
  private kinds = new Int32Array(0);
  private posX = new Float32Array(0);
  private posZ = new Float32Array(0);
  private pokes = new Map<number, number>();
  visible = 0;

  constructor(private scene: THREE.Scene, private models: ModelLibrary, private material: THREE.Material) {
    this.shadowGeometry = new THREE.CircleGeometry(0.5, 14).rotateX(-Math.PI / 2);
    this.shadowMaterial = new THREE.MeshBasicMaterial({ color: 0x1d2a12, transparent: true, opacity: 0.26, depthWrite: false });
    for (const key of MODELS) this.meshes.push(this.make(this.models.get(key), this.material, 8));
    this.shadow = this.make(this.shadowGeometry, this.shadowMaterial, this.shadowCapacity);
    this.shadow.renderOrder = 1;
  }

  private make(geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.count = 0;
    mesh.visible = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(mesh);
    return mesh;
  }

  /** Who is about now. Called when the map changes; makes room for them all at once. */
  set(list: Wanderer[]): void {
    this.list = list;
    this.kinds = new Int32Array(list.length);
    this.posX = new Float32Array(list.length);
    this.posZ = new Float32Array(list.length);
    const counts = this.counts;
    counts.fill(0);
    let shadows = 0;
    for (let i = 0; i < list.length; i++) {
      const k = MODELS.indexOf(list[i]!.model);
      this.kinds[i] = k;
      counts[k]!++;
      if (GAITS[list[i]!.model].shadowW > 0) shadows++;
    }
    for (let k = 0; k < MODELS.length; k++) {
      if (counts[k]! <= this.capacity[k]!) continue;
      let capacity = this.capacity[k]!;
      while (capacity < counts[k]!) capacity *= 2;
      this.scene.remove(this.meshes[k]!);
      this.meshes[k]!.dispose();
      this.meshes[k] = this.make(this.models.get(MODELS[k]!), this.material, capacity);
      this.capacity[k] = capacity;
    }
    if (shadows > this.shadowCapacity) {
      while (this.shadowCapacity < shadows) this.shadowCapacity *= 2;
      this.scene.remove(this.shadow);
      this.shadow.dispose();
      this.shadow = this.make(this.shadowGeometry, this.shadowMaterial, this.shadowCapacity);
      this.shadow.renderOrder = 1;
    }
  }

  /** Places everyone for the moment `time` (seconds). Returns how many were drawn. */
  update(time: number, pose?: WalkerPose): number {
    const counts = this.counts;
    counts.fill(0);
    const shadows = this.shadow.instanceMatrix.array as Float32Array;
    let s = 0;
    for (let i = 0; i < this.list.length; i++) {
      const w = this.list[i]!;
      const k = this.kinds[i]!;
      const gait = GAITS[w.model];
      const out = this.meshes[k]!.instanceMatrix.array as Float32Array;
      const offset = counts[k]! * 16;
      const casts = gait.shadowW > 0;
      placeWalker(out, offset, casts ? shadows : null, s * 16, w.yard, gait, w.id, w.i ?? 0, w.n ?? 1, 0, 0, time);
      this.posX[i] = out[offset + 12]!;
      this.posZ[i] = out[offset + 14]!;
      if (pose && pose.id === w.id && pose.key === w.model) {
        pose.mesh.matrix.fromArray(out, offset);
        pose.mesh.matrixWorldNeedsUpdate = true;
        pose.mesh.visible = true;
      } else {
        const pokeKey = w.model === 'duck' ? -w.id : w.id;
        const pokedAt = this.pokes.get(pokeKey);
        if (pokedAt !== undefined) {
          const age = time - pokedAt;
          if (age >= 1.6) this.pokes.delete(pokeKey);
          else if (age >= 0) applyPoke(out, offset, age, w.model !== 'duck');
        }
        counts[k]!++;
      }
      if (casts) s++;
    }
    for (let k = 0; k < MODELS.length; k++) upload(this.meshes[k]!, counts[k]!);
    upload(this.shadow, s);
    this.visible = this.list.length;
    return this.list.length;
  }

  /** Makes a duck or pet bounce (pets also look up toward the camera). */
  poke(id: number, model: CritterModel, time: number): void {
    // Key ducks separately so a duck id never collides with a home id.
    this.pokes.set(model === 'duck' ? -id : id, time);
  }

  slotX(i: number): number { return this.posX[i]!; }
  slotZ(i: number): number { return this.posZ[i]!; }
  slotId(i: number): number { return this.list[i]!.id; }
  slotModel(i: number): CritterModel { return this.list[i]!.model; }

  find(model: CritterModel, id: number, out: { x: number; y: number }): boolean {
    for (let i = 0; i < this.list.length; i++) {
      const w = this.list[i]!;
      if (w.model === model && w.id === id) {
        out.x = this.posX[i]!;
        out.y = this.posZ[i]!;
        return true;
      }
    }
    return false;
  }
}

/** Uploads only the part of a buffer in use, and nothing at all when it is empty. */
function upload(mesh: THREE.InstancedMesh, count: number): void {
  mesh.count = count;
  mesh.visible = count > 0;
  if (count > 0) uploadFirst(mesh.instanceMatrix, count, 16);
}

/** Water height for things that float, for the renderer's static pond pieces. */
export const POND_Y = WATER_Y;
