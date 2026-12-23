// Draws the Great Works (see src/sim/greatworks.ts), each at the step it has
// reached. A village that has begun none draws and loads nothing.
//
// Up close each is one draw and one more for what moves on it (all the rotors
// of the Wind Garden together); from high up it is one draw of its far model,
// and one in the shadow map. They share the buildings' material. Their lamps
// are among the village's lamp glows and light the ground with its lamps.

import * as THREE from 'three';
import { GREAT_WORK_KINDS, GREAT_WORK_STEPS, GREAT_WORK_TILES, type GreatWorkKind } from '../sim/defs';
import { GARDEN_HALF, GARDEN_SIZE, windGardenSite, type GreatWork, type GreatWorks } from '../sim/greatworks';
import { inBounds, tileIndex, type GameState } from '../sim/state';
import { SHADOW_LAYER, movePart } from './instances';
import type { ModelLibrary, ModelPart } from './models';
import { motionOf, type Motion } from './motion';
import { ARRIVE } from './landmarkview';

/** The sea laps a little over the garden's islands. */
const IN_WATER = -0.02;
/** Seconds a new step takes to spring up, and how far it dips: most of it stood there before. */
const SPRING = 0.75;
const DIP = 0.14;
/** Half of a work of the valley. */
const HALF = GREAT_WORK_TILES / 2;
/** A finger finds a work up to this height: the Sky Lift's stem goes on over half the village. */
const PICK_TALL = 9.5;

/**
 * The hub of each windmill of the garden and the size of its rotor beside that of the great one, which comes first, with the
 * step it begins to turn at. As in MILLS and `rotors` of art/build_great_works.py: the art has one rotor, that of the first.
 */
export const MILLS: readonly (readonly [x: number, y: number, z: number, size: number, from: number])[] = [
  [-0.18, 4.5, -0.18, 1, 4], [2.36, 2.26, 0.85, 0.56, 7], [1.83, 2.92, -1.81, 0.64, 6], [-0.78, 3.55, -2.69, 0.68, 5],
  [-2.6, 3.21, -0.87, 0.67, 4], [-2.02, 2.64, 1.7, 0.61, 5], [0.4, 2.02, 2.45, 0.55, 7],
];

/** A light of a work: the steps it burns at, where on the model, the size of its glow, and how far and how strongly it lights the ground, if it does. */
type Light = readonly [from: number, to: number, x: number, y: number, z: number, size: number, reach?: number, strength?: number];
const LIGHTS: Readonly<Record<GreatWorkKind, readonly Light[]>> = {
  tower_of_light: [
    [3, 8, 0.9, 1, 0.9, 1.6, 2.6, 0.8],
    // The rounds of lamps up the stem.
    [5, 8, 0, 3.4, 0, 1.6, 3.2, 0.5], [6, 8, 0, 5.5, 0, 2, 4.4, 0.6],
    // The bud, and the lily that lights the whole town.
    [7, 7, 0, 9, 0, 3.2, 7, 0.8], [8, 8, 0, 9.4, 0, 5.4, 13, 0.8], [8, 8, 0, 9.4, 0, 3.4, 8, 0.8],
  ],
  wind_garden: [[4, 8, 0, 1, 0, 2.6], ...MILLS.map(([x, y, z, size, from]): Light => [from, 8, x, y, z, 0.6 + 0.5 * size])],
  sky_lift: [
    [3, 8, 0, 1, 0, 2.4, 3.4, 0.45],
    // At the rings of light round the stem (RINGS in the art), and the star.
    [5, 8, 0, 6.4, 0, 1.6], [6, 8, 0, 10.4, 0, 1.6], [6, 8, 0, 15, 0, 1.4], [8, 8, 0, 20.2, 0, 1.4], [8, 8, 0, 25.4, 0, 4.2],
  ],
};

interface Shown {
  kind: GreatWorkKind;
  /** Its middle on the ground, and the size its model is drawn at. */
  x: number;
  y: number;
  z: number;
  size: number;
  half: number;
  tall: number;
  /** The step it shows, 0 while there is none; and the last one the village was seen at, or -1 for a village just loaded. */
  step: number;
  had: number;
  mesh: THREE.InstancedMesh | null;
  far: THREE.InstancedMesh | null;
  shade: THREE.InstancedMesh | null;
  parts: { part: ModelPart; motion: Motion; mesh: THREE.InstancedMesh; at: readonly THREE.Matrix4[] }[];
  asked: boolean;
  /** When it sprang up, on the renderer's clock; a step reached while the village runs, and when it is to show. */
  since: number;
  next: number;
  due: number;
}

const matrix = new THREE.Matrix4();
const base = new THREE.Matrix4();
const at = new THREE.Vector3();
const NO_TURN = new THREE.Quaternion();
const size = new THREE.Vector3();
const AS_IT_IS: readonly THREE.Matrix4[] = [new THREE.Matrix4()];

export class GreatWorksView {
  private shown: Shown[] = GREAT_WORK_KINDS.map((kind) => ({
    kind, x: 0, y: 0, z: 0, size: 1, half: 0, tall: 0, step: 0, had: -1, mesh: null, far: null, shade: null, parts: [], asked: false, since: -1e3, next: -1, due: 0,
  }));
  private garden: { x: number; z: number } | null = null;
  /** The village may bring goods to the garden. Until its first step stands nothing of it is there, so a ring on the water shows where it will be. */
  gardenOpen = false;
  private ring = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 72).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }));
  /** Counts up whenever what stands there changes: the lamps are laid out again. */
  rev = 0;
  /** Told of a step done while the village runs, before it shows. */
  onStep: ((site: { x: number; z: number; tall: number }, kind: GreatWorkKind, step: number) => void) | null = null;
  /** Told as it shows. */
  onShow: ((site: { x: number; y: number; z: number; half: number }, step: number) => void) | null = null;

  constructor(private scene: THREE.Scene, private models: ModelLibrary, private material: THREE.Material) {
    this.ring.renderOrder = 6;
  }

  /** Another village was loaded: its works simply stand there. */
  place(village: GameState): void {
    for (const s of this.shown) {
      this.hide(s);
      s.had = s.next = -1;
      s.asked = false;
    }
    this.garden = windGardenSite(village);
    if (!this.garden) return;
    this.ring.position.set(this.garden.x, 0.06, this.garden.z);
    this.ring.scale.set(GARDEN_HALF, 1, GARDEN_HALF);
    this.ring.updateMatrixWorld();
  }

  /** Shows every work at its step. One that goes up while the village runs waits until the camera is there and then springs up. */
  sync(works: GreatWorks | undefined, clock: number): void {
    for (let i = 0; i < this.shown.length; i++) {
      const s = this.shown[i]!;
      const work = works?.[s.kind];
      const inSea = s.kind === 'wind_garden';
      const step = work && (!inSea || this.garden) ? Math.min(GREAT_WORK_STEPS, Math.max(0, Math.floor(work.step))) : 0;
      if (step === 0) {
        // Its place is chosen, or the first goods are there: its models come in time for the first step.
        if (work) this.ask(s);
        if (s.step > 0) this.hide(s);
        s.had = 0;
        s.next = -1;
        continue;
      }
      const x = inSea ? this.garden!.x : work!.x + HALF;
      const z = inSea ? this.garden!.z : work!.y + HALF;
      if (step === s.step && x === s.x && z === s.z) {
        s.next = -1;
        continue;
      }
      if (!this.models.hasWork(s.kind)) {
        this.ask(s);
        continue;
      }
      const rises = s.had >= 0 && step > s.had;
      if (rises) {
        if (s.next !== step) {
          s.next = step;
          s.due = clock + ARRIVE;
          this.onStep?.({ x, z, tall: this.height(s.kind, step) }, s.kind, step);
        }
        if (clock < s.due) continue;
      }
      s.next = -1;
      s.since = rises ? clock : -1e3;
      s.x = x;
      s.z = z;
      this.show(s, step);
      if (rises) this.onShow?.(s, step);
    }
  }

  private ask(s: Shown): void {
    if (!s.asked) void this.models.ensureWork(s.kind);
    s.asked = true;
  }

  /** The step a work is drawn at, 0 while nothing of it stands. */
  drawn(kind: GreatWorkKind): number {
    return this.shown.find((s) => s.kind === kind)!.step;
  }

  /** How tall it is as it is drawn, 0 while nothing of it stands. */
  tall(kind: GreatWorkKind): number {
    const step = this.drawn(kind);
    return step ? this.height(kind, step) : 0;
  }

  private height(kind: GreatWorkKind, step: number): number {
    const whole = this.models.get(`${kind}_${step}`);
    if (!whole.boundingBox) whole.computeBoundingBox();
    return whole.boundingBox!.max.y * (kind === 'wind_garden' ? GARDEN_SIZE : 1);
  }

  private stand(s: Shown, clock: number, out: THREE.Matrix4): THREE.Matrix4 {
    // It springs up a little too high and settles.
    const t = Math.min(1, Math.max(0, (clock - s.since) / SPRING));
    const tall = t < 1 ? 1 - DIP * Math.exp(-5 * t) * Math.cos(t * 11) * (1 - t) : 1;
    return out.compose(at.set(s.x, s.y, s.z), NO_TURN, size.set(s.size * (2 - tall), s.size * tall, s.size * (2 - tall)));
  }

  private add(geometry: THREE.BufferGeometry, name: string, count = 1): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, this.material, count);
    mesh.name = name;
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    // Left out by `update` when it is off the screen.
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.setMatrixAt(0, base);
    this.scene.add(mesh);
    return mesh;
  }

  private show(s: Shown, step: number): void {
    this.hide(s);
    const { models } = this;
    const inSea = s.kind === 'wind_garden';
    const key = `${s.kind}_${step}`;
    s.step = s.had = step;
    s.size = inSea ? GARDEN_SIZE : 1;
    s.half = inSea ? GARDEN_HALF : HALF;
    s.y = inSea ? IN_WATER : 0;
    this.stand(s, Infinity, base);
    const whole = models.get(key);
    s.tall = this.height(s.kind, step);
    s.mesh = this.add(models.still.get(key) ?? whole, key);
    s.far = this.add(models.get(`${key}_far`), `${key}_far`);
    s.shade = this.add(whole, key);
    s.shade.layers.set(SHADOW_LAYER);
    s.shade.castShadow = true;
    s.shade.receiveShadow = false;
    s.shade.visible = true;
    for (const part of models.parts.get(key) ?? []) {
      const motion = part.idle ? motionOf(part.key) : null;
      if (!motion) continue;
      // One rotor turns on every mill: from where the art has it to each hub, at the size of that mill.
      const back = new THREE.Vector3().setFromMatrixPosition(part.rest).negate();
      const places = inSea ? MILLS.filter((mill) => step >= mill[4]).map(([x, y, z, scale]) => new THREE.Matrix4()
        .makeTranslation(x, y, z).scale(new THREE.Vector3(scale, scale, scale)).multiply(new THREE.Matrix4().makeTranslation(back))) : AS_IT_IS;
      const mesh = this.add(models.get(part.key), part.key, places.length);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      s.parts.push({ part, motion, mesh, at: places });
    }
    this.rev++;
  }

  private hide(s: Shown): void {
    for (const mesh of [s.mesh, s.far, s.shade, ...s.parts.map((p) => p.mesh)]) {
      if (!mesh) continue;
      this.scene.remove(mesh);
      // The geometry is the library's.
      mesh.dispose();
    }
    if (s.step > 0) this.rev++;
    s.mesh = s.far = s.shade = null;
    s.parts = [];
    s.step = 0;
  }

  /** Adds the lamps that burn to the village's glows (x, height, z, size apiece) and to the light on its ground (x, z, reach, strength). */
  lights(glows: number[] | null, pools: number[] | null): void {
    for (const s of this.shown) {
      if (s.step === 0) continue;
      for (const [from, to, x, y, z, glow, reach, strength] of LIGHTS[s.kind]) {
        if (s.step < from || s.step > to) continue;
        // Nearer to the viewer, which on the screen is the same place: the walls do not cut it.
        const near = Math.min(3, glow * s.size);
        glows?.push(s.x + x * s.size + near, s.y + y * s.size + near, s.z + z * s.size + near, glow * s.size);
        if (reach) pools?.push(s.x + x * s.size, s.z + z * s.size, reach, strength!);
      }
    }
  }

  private get gardenAwaited(): boolean {
    return this.gardenOpen && this.garden !== null && this.drawn('wind_garden') === 0;
  }

  /** The work a point on the screen falls on, or null: as `Landmarks.pick`. */
  pick(sx: number, sy: number, unit: number, project: (x: number, y: number, height: number) => { x: number; y: number }): GreatWorkKind | null {
    let best: GreatWorkKind | null = null;
    let bestD = 1;
    if (this.gardenAwaited) {
      // On the water: the ring, which lies flat.
      const { x, y } = project(this.garden!.x, this.garden!.z, 0);
      const wide = Math.max(26, GARDEN_HALF * 1.15 * unit);
      if (((sx - x) / wide) ** 2 + ((sy - y) / (wide * 0.62)) ** 2 < 1) return 'wind_garden';
    }
    for (const s of this.shown) {
      if (s.step === 0) continue;
      // An oval from its foot, nearest to the viewer, to its top.
      const foot = project(s.x + s.half * 0.6, s.z + s.half * 0.6, s.y);
      const footY = foot.y;
      const top = project(s.x, s.z, s.y + Math.min(PICK_TALL, s.tall));
      const dx = (sx - top.x) / Math.max(26, s.half * 1.15 * unit);
      const dy = (sy - (footY + top.y) / 2) / Math.max(26, (footY - top.y) / 2 + 8);
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = s.kind;
      }
    }
    return best;
  }

  /** Whether any of it is on the screen, up to its top: a point so high up shows where the ground that far behind it does. */
  private seen(s: Shown, shows: (x: number, z: number, room: number) => boolean): boolean {
    for (let h = 0; h < s.tall + 3; h += 3) if (shows(s.x - h, s.z - h, s.half + 2)) return true;
    return false;
  }

  /** `wide`: seen from high up. The rest is as for `Landmarks.update`. */
  update(wide: boolean, clock: number, shows: (x: number, z: number, room: number) => boolean, sail: number, flutter: number, gust: number, wheel: number): void {
    const ringed = !wide && this.gardenAwaited && shows(this.garden!.x, this.garden!.z, GARDEN_HALF + 1);
    if (ringed !== (this.ring.parent !== null)) {
      if (ringed) this.scene.add(this.ring);
      else this.scene.remove(this.ring);
    }
    for (let i = 0; i < this.shown.length; i++) {
      const s = this.shown[i]!;
      if (s.step === 0) continue;
      const seen = this.seen(s, shows);
      const near = seen && !wide;
      s.far!.visible = seen && wide;
      s.mesh!.visible = near;
      for (let k = 0; k < s.parts.length; k++) s.parts[k]!.mesh.visible = near;
      if (!near) continue;
      this.stand(s, clock, base);
      if (clock - s.since < SPRING + 0.5) {
        s.mesh!.setMatrixAt(0, base);
        s.mesh!.instanceMatrix.needsUpdate = true;
      }
      for (let k = 0; k < s.parts.length; k++) {
        const { part, motion, mesh, at: places } = s.parts[k]!;
        for (let n = 0; n < places.length; n++) {
          movePart(matrix.multiplyMatrices(base, places[n]!), part, motion, n * 1.7, sail, flutter, gust, wheel, clock);
          mesh.setMatrixAt(n, matrix);
        }
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }
}

/** Every work at one step (`?works=5`), or those named (`?works=tower_of_light:5,sky_lift:8`): what the test link asks for. Null when it asks for none. */
export function worksFromLink(search: string): Partial<Record<GreatWorkKind, number>> | null {
  const asked = new URLSearchParams(search).get('works');
  if (asked === null) return null;
  const steps: Partial<Record<GreatWorkKind, number>> = {};
  if (/^[0-8]$/.test(asked)) for (const kind of GREAT_WORK_KINDS) steps[kind] = Number(asked);
  else {
    for (const item of asked.split(',')) {
      const [name, step] = item.split(':');
      const kind = GREAT_WORK_KINDS.find((k) => k === name);
      if (kind && /^[0-8]$/.test(step ?? '')) steps[kind] = Number(step);
    }
  }
  return steps;
}

/** Those works in the free places nearest to the middle of a village, only to look at: nothing keeps the ground for them. */
export function worksToLookAt(steps: Partial<Record<GreatWorkKind, number>>, state: GameState): GreatWorks {
  const hall = state.buildings.find((b) => b.kind.startsWith('townhall')) ?? { x: 48, y: 48 };
  const works: Partial<Record<GreatWorkKind, GreatWork>> = {};
  const taken: { x: number; y: number }[] = [];
  const free = (x: number, y: number): boolean => {
    for (let j = 0; j < GREAT_WORK_TILES; j++) {
      for (let i = 0; i < GREAT_WORK_TILES; i++) {
        if (!inBounds(x + i, y + j) || state.grid[tileIndex(x + i, y + j)] || state.water[tileIndex(x + i, y + j)]) return false;
      }
    }
    return taken.every((t) => Math.abs(t.x - x) + Math.abs(t.y - y) > 8);
  };
  for (const kind of GREAT_WORK_KINDS) {
    const step = steps[kind];
    if (!step) continue;
    let best = Infinity;
    const work: GreatWork = { step, x: 0, y: 0 };
    if (kind !== 'wind_garden') {
      for (let y = 0; y < 96; y++) {
        for (let x = 0; x < 96; x++) {
          const d = Math.hypot(x - hall.x, y - hall.y);
          if (d >= best || !free(x, y)) continue;
          best = d;
          work.x = x;
          work.y = y;
        }
      }
      if (best === Infinity) continue;
      taken.push(work);
    }
    works[kind] = work;
  }
  return works;
}
