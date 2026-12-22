// What the age of the village puts on the land outside it, so that the country
// grows up with the town: a railway in Steam Town, wires over the hills in the
// Electric City, wind turbines and sun panels in the Green City, airships and
// floating gardens in the Sky City. Only a picture: nothing of it is saved, and
// the rules know nothing of it.
//
// All of it stands past the map's edge, never on land a village can buy, and
// where it hides no building: behind the map in the north and west, far enough
// out at sea in the east. `planCountry` decides where, from the land alone;
// `Countryside` draws it. What never moves is one draw for each side of the map,
// each kind of thing that moves one more, none of them when off screen.

import * as THREE from 'three';
import { MAP_H, MAP_W } from '../sim/defs';
import { LAST_AGE } from '../sim/looks';
import { RIVER_HALF, hash2 } from '../sim/state';
import { BORDER, type BorderLand } from './border';
import { nearestLane } from './harbour';
import type { ModelLibrary } from './models';
import { uploadFirst } from './upload';
import { shadeDisc, shadeMaterial } from './shade';

/** The ages (from 1) each thing is seen in: what still makes sense stays on in the next. */
export const SEEN = { rail: [4, 5], pylon: [5, 5], turbine: [6, 7], sun: [6, 6], airship: [7, 7], garden: [7, 7] } as const;
const seen = (what: keyof typeof SEEN, age: number): boolean => age >= SEEN[what][0] && age <= SEEN[what][1];

/** Something that stands or floats at a place: `y` the ground under it or its height, `turn` about the vertical. */
export interface Spot { x: number; y: number; z: number; turn: number }
export interface Country {
  pylons: Spot[];
  turbines: Spot[];
  /** Rows of sun panels. */
  rows: Spot[];
  gardens: Spot[];
  /** The way of the airships round the map, closed: points at equal steps, `y` how high they fly there. */
  flight: Spot[];
}

/** The end of the track (x), and where the front of the engine stops. */
const BUFFERS = -0.9;
const PLATFORM = -1.5;
/** Tiles of one piece of track, between two pylons, and from the track to them. */
const RAIL = 2;
const SPAN = 7;
const PYLONS_ASIDE = 2.8;
/** Tiles of water a turbine at sea has round it, to the land and to the nearest lane of the ships. */
const OFF_LAND = 3.6, OFF_LANE = 3;
/** How high a turbine reaches with a blade straight up: what stands that far behind it is hidden by it. */
const REACH = 7.8;
/** How much larger than the art some things stand, so that they show from high up as well. */
const SIZE = { turbine: 1.22, airship: 1.45, garden: 1.25 } as const;

/** Decides where all of it stands in a village's land. `stands` are the trees and rocks (x, z each), `berths` the ships at anchor. */
export function planCountry(land: BorderLand, heightAt: (x: number, z: number) => number, stands: ArrayLike<number>, berths: readonly { x: number; z: number }[]): Country {
  const { seed } = land;
  const taken: { x: number; z: number; room: number }[] = berths.map((b) => ({ x: b.x, z: b.z, room: 5 }));
  for (const s of land.landmarks) taken.push({ x: s.x, z: s.z, room: s.half + 1.5 });
  const clear = (x: number, z: number, room: number, trees: number): boolean => {
    for (const t of taken) if (Math.hypot(t.x - x, t.z - z) < t.room + room) return false;
    if (land.riverDistance(x, z) < RIVER_HALF + 1 + room) return false;
    if (x < 0 && land.passAway(x, z) < 1 + room) return false;
    for (let i = 0; i < stands.length; i += 2) if (Math.abs(stands[i]! - x) < trees && Math.abs(stands[i + 1]! - z) < trees) return false;
    return true;
  };
  /** The best of some places near one, by `worth` (0 or less: not there at all). */
  const best = (x: number, z: number, dx: number, dz: number, worth: (x: number, z: number) => number): { x: number; z: number } | null => {
    let found: { x: number; z: number } | null = null, most = 0;
    for (let k = 0; k < 90; k++) {
      const px = x + (hash2(k, Math.round(x + z), seed + 1201) - 0.5) * 2 * dx, pz = z + (hash2(k, Math.round(x - z), seed + 1207) - 0.5) * 2 * dz;
      const w = worth(px, pz);
      if (w > most) { most = w; found = { x: px, z: pz }; }
    }
    return found;
  };
  const steep = (x: number, z: number, r: number): number => Math.max(...[[r, 0], [-r, 0], [0, r], [0, -r]].map(([dx, dz]) => Math.abs(heightAt(x + dx!, z + dz!) - heightAt(x, z)))) / r;

  // The line of pylons keeps to the railway's side, a little out of step where a tree is in the way.
  const pylons: Spot[] = [];
  for (let k = 0; -3.5 - k * SPAN > -BORDER + 4; k++) {
    const at = best(-3.5 - k * SPAN, 0, 1.4, 0, (x) => {
      const z = land.railZ(x) + PYLONS_ASIDE;
      for (let i = 0; i < stands.length; i += 2) if (Math.abs(stands[i]! - x) < 0.8 && Math.abs(stands[i + 1]! - z) < 0.8) return 0.001;
      return 1 - Math.abs(x + 3.5 + k * SPAN) * 0.1;
    });
    if (!at) continue;
    const z = land.railZ(at.x) + PYLONS_ASIDE;
    pylons.push({ x: at.x, y: heightAt(at.x, z), z, turn: Math.PI / 2 + Math.atan2(land.railZ(at.x - 1) - land.railZ(at.x + 1), 2) });
  }

  // On the hills in the north and west, where they are high but not steep; and in the shallows off the coast.
  const turbines: Spot[] = [];
  const turbine = (x: number, z: number, dx: number, dz: number, worth: (x: number, z: number) => number): void => {
    const at = best(x, z, dx, dz, (px, pz) => clear(px, pz, 3.6, 1.1) ? worth(px, pz) : 0);
    if (!at) return;
    turbines.push({ x: at.x, y: Math.max(0, heightAt(at.x, at.z)), z: at.z, turn: Math.PI / 4 + (hash2(Math.round(at.x), Math.round(at.z), seed + 1213) - 0.5) * 0.5 });
    taken.push({ ...at, room: 3 });
  };
  const hill = (x: number, z: number): number => {
    const h = heightAt(x, z), s = steep(x, z, 1);
    return h > 9 || s > 0.8 ? 0 : 1 + Math.min(h, 5) - s;
  };
  for (const x of [12, 32, 52]) turbine(x, -9.5, 8, 4, hill);
  for (const z of [16, 78]) turbine(-9.5, z, 4, 9, hill);
  const lane = land.sea ? nearestLane(land) : null;
  /** True when nothing but water lies behind something `high` tiles high at a point, as the viewer sees it. */
  const before = (x: number, z: number, high: number): boolean => {
    for (let d = 0; d <= high; d += 0.8) if (x - d < MAP_W && z - d >= 0 && land.inland(x - d, z - d) > -1) return false;
    return true;
  };
  const offshore = (x: number, z: number): number =>
    x > MAP_W + 1 && -land.inland(x, z) > OFF_LAND && x < lane!(z) - OFF_LANE && before(x, z, REACH) ? 1 + (MAP_W + 14 - x) * 0.05 : 0;
  if (land.sea) for (const z of [29, 38, 70, 80]) turbine(MAP_W + 7, z, 6, 4.5, offshore);

  // Sun panels in the clearings of the southern woods, as many rows as there is room for.
  const rows: Spot[] = [];
  for (const g of land.glades) {
    for (let z = g.z - g.d + 0.6; z <= g.z + g.d - 0.5; z += 1.7) rows.push({ x: g.x, y: heightAt(g.x, z), z, turn: 0 });
  }

  // Gardens hang over the hills and out over the sea.
  const gardens: Spot[] = [];
  const garden = (x: number, z: number, dx: number, dz: number, up: number, fits: (x: number, z: number) => boolean): void => {
    const at = best(x, z, dx, dz, (px, pz) => {
      for (const t of taken) if (Math.hypot(t.x - px, t.z - pz) < t.room + 3.2) return 0;
      return fits(px, pz) ? 1 : 0;
    });
    if (!at) return;
    const ground = Math.max(0, ...[[0, 0], [1.4, 0], [-1.4, 0], [0, 1.4], [0, -1.4]].map(([a, b]) => heightAt(at.x + a!, at.z + b!)));
    gardens.push({ x: at.x, y: ground + up + hash2(Math.round(at.x), Math.round(at.z), seed + 1223) * 1.4, z: at.z, turn: hash2(Math.round(at.z), 7, seed + 1229) * Math.PI * 2 });
    taken.push({ ...at, room: 5 });
  };
  // Low over the foot of the hills, where the ground has only begun to rise.
  const foot = (x: number, z: number): boolean => Math.max(-x, -z) > 1.8 && heightAt(x, z) < 2.4;
  garden(22, -5, 10, 3, 2.4, foot);
  garden(-5, 32, 3, 9, 2.4, foot);
  if (land.sea) for (const z of [24, 60]) garden(MAP_W + 7, z, 5, 9, 3.2, (x, z_) => x > MAP_W + 1.6 && land.inland(x, z_) < -2 && before(x, z_, 6.5));

  // Round the map on a rounded square: along its northern and western edges low over the foot of the hills, where all that lies
  // behind an airship is mountain, and in the south and east so far out that it hides nothing on the map.
  const N = 160, west = -1, east = MAP_W + 15, reach = (east - west) / 2, middle = (east + west) / 2, flight: Spot[] = [];
  const ring = (k: number): [number, number] => {
    const a = (k / N) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), r = reach / (c ** 6 + s ** 6) ** (1 / 6);
    return [middle + c * r, middle + s * r];
  };
  const under = Array.from({ length: N }, (_, k) => { const [x, z] = ring(k); return Math.max(0, heightAt(x, z)); });
  for (let k = 0; k < N; k++) {
    const [x, z] = ring(k);
    // The tops ahead and behind count too, and the way up to them is evened out.
    let sum = 0, weight = 0;
    for (let d = -14; d <= 14; d++) {
      let top = 0;
      for (let e = -14; e <= 14; e++) top = Math.max(top, under[(k + d + e + 2 * N) % N]!);
      const w = 15 - Math.abs(d);
      sum += Math.max(5.6, top + 2.6) * w;
      weight += w;
    }
    flight.push({ x, y: sum / weight, z, turn: 0 });
  }
  return { pylons, turbines, rows, gardens, flight };
}

// ---- Drawing -----------------------------------------------------------------------

const WIRE = new THREE.Color(0x4a525a);
/** Where the wires hang on a pylon (ARMS in art/build_land.py): across the line, and how high. */
const ARMS = [[-0.72, 2.38], [0.72, 2.38], [-0.5, 2.98], [0.5, 2.98]] as const;
const WIRE_WIDTH = 0.055;
const SAG = 0.42;
/** The train: the model of each piece and how far behind the engine's middle it runs. */
const TRAIN = [['land_engine_a4', 0], ['land_coach_a4', 2.42], ['land_coach_a4', 4.44], ['land_wagon_a4', 6.22], ['land_wagon_a4', 7.72]] as const;
const TRAIN_FRONT = 1.12;
/** Its funnel, ahead of the engine's middle and above the ground. */
const FUNNEL = [0.72, 1.36] as const;
/** Its timetable in seconds: on its way in, standing, on its way out, and gone; and how far away it starts. */
const RIDE = 34, STAND = 24, AWAY = 40;
const FAR_OFF = BORDER + 6;
/** Airships: tiles a second, how many, and their length. */
const FLIGHT = 0.8;
const AIRSHIPS = 2;
/** The noon sun throws a shadow this far aside for each tile of height (x, z). */
const SHADE_X = 0.45, SHADE_Z = -0.55;

/** Where the train is at a time: how many tiles short of the buffers, and whether its steam is up. */
export function timetable(time: number): { away: number; moving: number } {
  const t = ((time % (2 * RIDE + STAND + AWAY)) + 2 * RIDE + STAND + AWAY) % (2 * RIDE + STAND + AWAY);
  // It slows down as it comes in, and gathers speed on its way out, backwards.
  const ease = (s: number): number => FAR_OFF * s * s * (3 - s) / 2;
  if (t < RIDE) return { away: ease(1 - t / RIDE), moving: 1 };
  if (t < RIDE + STAND) return { away: 0, moving: 0 };
  if (t < 2 * RIDE + STAND) return { away: ease((t - RIDE - STAND) / RIDE), moving: 1 };
  return { away: FAR_OFF, moving: 0 };
}

const Y_AXIS = new THREE.Vector3(0, 1, 0);
const at = new THREE.Vector3();
const turned = new THREE.Quaternion();
const sized = new THREE.Vector3(1, 1, 1);
const matrix = new THREE.Matrix4();
const spin = new THREE.Matrix4();

interface Piece { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 }

/** Several models as one, each where it stands. */
function joined(pieces: readonly Piece[]): THREE.BufferGeometry {
  let count = 0;
  for (const p of pieces) count += p.geometry.getAttribute('position').count;
  const position = new Float32Array(count * 3), normal = new Float32Array(count * 3), color = new Float32Array(count * 3);
  const v = new THREE.Vector3(), turn = new THREE.Matrix3();
  let o = 0;
  for (const p of pieces) {
    const pos = p.geometry.getAttribute('position'), nor = p.geometry.getAttribute('normal'), col = p.geometry.getAttribute('color');
    turn.getNormalMatrix(p.matrix);
    for (let k = 0; k < pos.count; k++, o += 3) {
      v.fromBufferAttribute(pos, k).applyMatrix4(p.matrix).toArray(position, o);
      v.fromBufferAttribute(nor, k).applyMatrix3(turn).normalize().toArray(normal, o);
      if (col) { color[o] = col.getX(k); color[o + 1] = col.getY(k); color[o + 2] = col.getZ(k); }
      else color.fill(1, o, o + 3);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(position, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  out.setAttribute('color', new THREE.BufferAttribute(color, 3));
  return out;
}

const stood = (s: Spot, size = 1): THREE.Matrix4 =>
  new THREE.Matrix4().compose(at.set(s.x, s.y, s.z), turned.setFromAxisAngle(Y_AXIS, s.turn), sized.setScalar(size));

/** A flat box of one colour, for the buffers at the end of the track. */
function block(w: number, h: number, d: number, color: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  const c = new THREE.Color(color), n = g.getAttribute('position').count;
  g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]!), 3));
  return g;
}

/** One mesh, its box on the ground for telling whether it shows, and whether it is for the view from high up, the one from close by, or both (null). */
interface Part { mesh: THREE.InstancedMesh; x: number; z: number; room: number; far: boolean | null }

export class Countryside {
  private plan: Country | null = null;
  private land: BorderLand | null = null;
  private heightAt: (x: number, z: number) => number = () => 0;
  /** What stands still, a mesh for each side of the map. */
  private still: Part[] = [];
  private train: THREE.InstancedMesh | null = null;
  private rotors: THREE.InstancedMesh | null = null;
  private airships: THREE.InstancedMesh | null = null;
  private shades: THREE.InstancedMesh | null = null;
  private gardens: THREE.InstancedMesh | null = null;
  private rings: THREE.InstancedMesh | null = null;
  private age = 0;
  private modelsVersion = -1;
  private turn = 0;
  /** The mouth of the engine's funnel while it moves, for the renderer's steam. */
  readonly funnel = { x: 0, y: 0, z: 0, on: false };
  /** Draws in the last frame. */
  visible = 0;

  constructor(private scene: THREE.Scene, private models: ModelLibrary, private material: THREE.Material) {}

  /** Plans the land of a village that was loaded. */
  place(land: BorderLand, heightAt: (x: number, z: number) => number, stands: ArrayLike<number>, berths: readonly { x: number; z: number }[]): void {
    this.land = land;
    this.heightAt = heightAt;
    this.plan = planCountry(land, heightAt, stands, berths);
    this.age = 0;
  }

  private drop(mesh: THREE.InstancedMesh | null, own = true): null {
    if (mesh) {
      this.scene.remove(mesh);
      if (own) mesh.geometry.dispose();
      mesh.dispose();
    }
    return null;
  }

  private add(geometry: THREE.BufferGeometry, count: number, material = this.material): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, material, count);
    for (let i = 0; i < count; i++) mesh.setMatrixAt(i, matrix.identity());
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    this.scene.add(mesh);
    return mesh;
  }

  /** Puts up what an age has, as far as its models have arrived. */
  private build(age: number): void {
    const { models, plan, land } = this;
    for (const p of this.still) this.drop(p.mesh);
    this.still = [];
    this.train = this.drop(this.train);
    this.rotors = this.drop(this.rotors, false);
    this.airships = this.drop(this.airships, false);
    (this.shades?.material as THREE.Material | undefined)?.dispose();
    this.shades = this.drop(this.shades);
    this.gardens = this.drop(this.gardens, false);
    this.rings = this.drop(this.rings, false);
    if (!plan || !land) return;
    const has = (key: string): boolean => {
      if (models.has(key)) return true;
      // The railway of a city that has moved on is still in the pack of its own age.
      void models.ensureAge(Number(/_a(\d)/.exec(key)![1]));
      return false;
    };
    // Only what has arrived is put up, so no look of another age stands in for it.
    const shape = (key: string): THREE.BufferGeometry => models.get(key);
    const west: Piece[] = [], north: Piece[] = [], east: Piece[] = [], south: Piece[] = [];
    const sideOf = (s: { x: number; z: number }): Piece[] => s.x > MAP_W ? east : s.z > MAP_H ? south : s.x < 0 ? west : north;
    const slope = (x: number): number => Math.atan2(land.railZ(x - 1) - land.railZ(x + 1), 2);

    if (seen('rail', age) && has('land_rail_a4') && has('land_engine_a4')) {
      const rail = shape('land_rail_a4');
      for (let x = BUFFERS - RAIL / 2; x > -BORDER; x -= RAIL) west.push({ geometry: rail, matrix: stood({ x, y: 0, z: land.railZ(x), turn: Math.PI / 2 + slope(x) }, 1.004) });
      const z = land.railZ(BUFFERS);
      for (const [dx, y, dz, g] of [[0.02, 0.36, 0, block(0.12, 0.2, 0.86, 0xc8472f)], [0.1, 0.18, -0.24, block(0.12, 0.36, 0.1, 0x3a4149)], [0.1, 0.18, 0.24, block(0.12, 0.36, 0.1, 0x3a4149)]] as const) {
        west.push({ geometry: g, matrix: new THREE.Matrix4().makeTranslation(BUFFERS + dx, y, z + dz) });
      }
      this.train = this.add(joined(TRAIN.filter(([key]) => models.has(key)).map(([key, back]) => ({ geometry: models.get(key), matrix: new THREE.Matrix4().makeTranslation(0, 0, -back) }))), 1);
    }
    if (seen('pylon', age) && has('land_pylon_a5')) {
      for (const s of plan.pylons) west.push({ geometry: shape('land_pylon_a5'), matrix: stood(s) });
      this.keep([{ geometry: this.wires(plan.pylons), matrix: new THREE.Matrix4() }], false);
    }
    if (seen('turbine', age) && has('land_turbine_a6')) {
      const mast = models.still.get('land_turbine_a6') ?? shape('land_turbine_a6');
      for (const s of plan.turbines) sideOf(s).push({ geometry: cut(mast), matrix: stood(s, SIZE.turbine) });
      const rotor = models.parts.get('land_turbine_a6')?.[0];
      if (rotor && plan.turbines.length > 0) this.rotors = this.add(models.get(rotor.key), plan.turbines.length);
    }
    if (seen('sun', age) && has('land_sun_row_a6')) for (const s of plan.rows) sideOf(s).push({ geometry: shape('land_sun_row_a6'), matrix: stood(s) });
    if (seen('airship', age) && has('land_airship_a7')) {
      this.airships = this.add(shape('land_airship_a7'), AIRSHIPS);
      this.shades = this.add(shadeDisc(), AIRSHIPS, shadeMaterial(0.2));
      this.shades.renderOrder = 1;
    }
    if (seen('garden', age) && has('land_garden_a7') && plan.gardens.length > 0) {
      const body = models.still.get('land_garden_a7') ?? shape('land_garden_a7');
      this.gardens = this.add(body, plan.gardens.length);
      const ring = models.parts.get('land_garden_a7')?.[0];
      if (ring) this.rings = this.add(models.get(ring.key), plan.gardens.length);
    }
    const sides = [west, north, east, south].filter((side) => side.length > 0);
    for (const side of sides) this.keep(side, sides.length > 1 ? false : null);
    if (sides.length > 1) this.keep(sides.flat(), true);
  }

  /** One mesh of what stands still. */
  private keep(pieces: Piece[], far: boolean | null): void {
    const geometry = joined(pieces);
    geometry.computeBoundingBox();
    const b = geometry.boundingBox!;
    const mesh = this.add(geometry, 1);
    mesh.receiveShadow = true;
    // Up the screen a thing reaches further than its foot: its height counts as room.
    this.still.push({ mesh, x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2, room: Math.hypot(b.max.x - b.min.x, b.max.z - b.min.z) / 2 + b.max.y, far });
  }

  /** The wires between the pylons as strips that face the viewer, each hanging a little. */
  private wires(pylons: readonly Spot[]): THREE.BufferGeometry {
    const position: number[] = [];
    const view = new THREE.Vector3(1, 1, 1).normalize(), a = new THREE.Vector3(), b = new THREE.Vector3(), side = new THREE.Vector3(), p0 = new THREE.Vector3(), p1 = new THREE.Vector3();
    const steps = 7;
    for (let k = 0; k + 1 < pylons.length; k++) {
      for (const [across, high] of ARMS) {
        const end = (s: Spot, out: THREE.Vector3): THREE.Vector3 => out.set(s.x + across * Math.cos(s.turn), s.y + high, s.z - across * Math.sin(s.turn));
        end(pylons[k]!, a);
        end(pylons[k + 1]!, b);
        const point = (t: number, out: THREE.Vector3): THREE.Vector3 => { out.lerpVectors(a, b, t); out.y -= SAG * 4 * t * (1 - t); return out; };
        for (let i = 0; i < steps; i++) {
          point(i / steps, p0);
          point((i + 1) / steps, p1);
          side.subVectors(p1, p0).cross(view).setLength(WIRE_WIDTH / 2);
          const q = [[p0, 1], [p1, -1], [p0, -1], [p0, 1], [p1, 1], [p1, -1]] as const;
          for (const [p, s] of q) position.push(p.x + side.x * s, p.y + side.y * s, p.z + side.z * s);
        }
      }
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    out.setAttribute('normal', new THREE.Float32BufferAttribute(position.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    out.setAttribute('color', new THREE.Float32BufferAttribute(position.map((_, i) => [WIRE.r, WIRE.g, WIRE.b][i % 3]!), 3));
    return out;
  }

  /**
   * Moves all of it on. `age` from 1, `wind` from 0 to 1, `far` when seen from high up, `night` when the sun throws no
   * shadow; `shows` says whether a point on the ground with some room about it is on screen.
   */
  update(time: number, dt: number, age: number, wind: number, far: boolean, night: boolean, shows: (x: number, z: number, room: number) => boolean): void {
    this.visible = 0;
    this.funnel.on = false;
    if (!this.plan || !this.land) return;
    if (age !== this.age || (age >= SEEN.rail[0] && this.models.version !== this.modelsVersion)) {
      this.age = age;
      this.modelsVersion = this.models.version;
      this.build(Math.min(LAST_AGE, age));
    }
    if (age < SEEN.rail[0]) return;
    const show = (mesh: THREE.InstancedMesh, on: boolean): void => {
      mesh.visible = on;
      if (on) this.visible++;
    };
    for (const p of this.still) show(p.mesh, (p.far ?? far) === far && shows(p.x, p.z, p.room));
    if (this.train) this.drive(this.train, time, shows, show);
    if (this.rotors) this.blow(this.rotors, dt, wind, shows, show);
    if (this.airships && this.shades) this.fly(this.airships, this.shades, time, night || far, shows, show);
    if (this.gardens) this.hang(this.gardens, far, time, shows, show);
  }

  private drive(mesh: THREE.InstancedMesh, time: number, shows: (x: number, z: number, room: number) => boolean, show: (mesh: THREE.InstancedMesh, on: boolean) => void): void {
    const { away, moving } = timetable(time);
    const x = PLATFORM - TRAIN_FRONT - away;
    const middle = x - 3.6;
    const on = away < FAR_OFF && x > -BORDER && shows(middle, this.land!.railZ(middle), 6);
    show(mesh, on);
    if (!on) return;
    const z = this.land!.railZ(x), back = this.land!.railZ(x - 7);
    const turn = Math.atan2(7, z - back);
    mesh.setMatrixAt(0, matrix.compose(at.set(x, 0, z), turned.setFromAxisAngle(Y_AXIS, turn), sized.setScalar(1)));
    uploadFirst(mesh.instanceMatrix, 1, 16);
    this.funnel.on = moving > 0;
    this.funnel.x = x + Math.sin(turn) * FUNNEL[0];
    this.funnel.y = FUNNEL[1];
    this.funnel.z = z + Math.cos(turn) * FUNNEL[0];
  }

  private blow(mesh: THREE.InstancedMesh, dt: number, wind: number, shows: (x: number, z: number, room: number) => boolean, show: (mesh: THREE.InstancedMesh, on: boolean) => void): void {
    this.turn = (this.turn + dt * (0.35 + 1.5 * wind)) % (Math.PI * 200);
    const part = this.models.parts.get('land_turbine_a6')![0]!;
    let n = 0;
    for (const [k, s] of this.plan!.turbines.entries()) {
      if (!shows(s.x, s.z, s.y + 9)) continue;
      // Each a little quicker or slower than the next, and at its own angle.
      const angle = this.turn * (0.85 + 0.3 * hash2(k, 3, 1231)) + k * 1.9;
      matrix.compose(at.set(s.x, s.y, s.z), turned.setFromAxisAngle(Y_AXIS, s.turn), sized.setScalar(SIZE.turbine)).multiply(part.rest).multiply(spin.makeRotationAxis(part.axis, angle));
      mesh.setMatrixAt(n++, matrix);
    }
    mesh.count = n;
    show(mesh, n > 0);
    if (n > 0) uploadFirst(mesh.instanceMatrix, n, 16);
  }

  private fly(ships: THREE.InstancedMesh, shades: THREE.InstancedMesh, time: number, night: boolean, shows: (x: number, z: number, room: number) => boolean, show: (mesh: THREE.InstancedMesh, on: boolean) => void): void {
    const way = this.plan!.flight, N = way.length;
    let n = 0, m = 0;
    // The points are even in angle, not in length: near enough for something this slow.
    const step = (FLIGHT * N) / (2 * Math.PI * (MAP_W / 2 + 14));
    for (let k = 0; k < AIRSHIPS; k++) {
      const p = (time * step + (k * N) / AIRSHIPS) % N;
      const i = Math.floor(p), f = p - i;
      const a = way[i]!, b = way[(i + 1) % N]!, c = way[(i + 2) % N]!;
      const x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f, y = a.y + (b.y - a.y) * f + Math.sin(time * 0.5 + k * 2) * 0.12;
      const turn = Math.atan2(b.x - a.x + (c.x - 2 * b.x + a.x) * f, b.z - a.z + (c.z - 2 * b.z + a.z) * f);
      turned.setFromAxisAngle(Y_AXIS, turn);
      if (shows(x, z, y + 4)) ships.setMatrixAt(n++, matrix.compose(at.set(x, y, z), turned, sized.setScalar(SIZE.airship)));
      const sx = x + y * SHADE_X, sz = z + y * SHADE_Z;
      if (!night && shows(sx, sz, 4)) shades.setMatrixAt(m++, matrix.compose(at.set(sx, Math.max(0, this.heightAt(sx, sz)) + 0.05, sz), turned, sized.set(1.2 * SIZE.airship, 1, 3.4 * SIZE.airship)));
    }
    ships.count = n;
    shades.count = m;
    show(ships, n > 0);
    show(shades, m > 0);
    if (n > 0) uploadFirst(ships.instanceMatrix, n, 16);
    if (m > 0) uploadFirst(shades.instanceMatrix, m, 16);
  }

  private hang(mesh: THREE.InstancedMesh, far: boolean, time: number, shows: (x: number, z: number, room: number) => boolean, show: (mesh: THREE.InstancedMesh, on: boolean) => void): void {
    const part = this.rings && !far ? this.models.parts.get('land_garden_a7')![0]! : null;
    let n = 0;
    for (const [k, s] of this.plan!.gardens.entries()) {
      if (!shows(s.x, s.z, s.y + 4)) continue;
      matrix.compose(at.set(s.x, s.y + Math.sin(time * 0.35 + k * 1.7) * 0.15, s.z), turned.setFromAxisAngle(Y_AXIS, s.turn), sized.setScalar(SIZE.garden));
      mesh.setMatrixAt(n, matrix);
      if (part) this.rings!.setMatrixAt(n, matrix.multiply(part.rest).multiply(spin.makeRotationAxis(part.axis, time * 0.4 + k)));
      n++;
    }
    for (const m of [mesh, this.rings]) {
      if (!m) continue;
      const on = n > 0 && (m === mesh || part !== null);
      m.count = on ? n : 0;
      show(m, on);
      if (on) uploadFirst(m.instanceMatrix, n, 16);
    }
  }
}

/** A model without the parts that move, as `ModelLibrary.still` keeps it, with only the points it draws. */
function cut(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const count = geometry.drawRange.count;
  if (!Number.isFinite(count)) return geometry;
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const a = geometry.getAttribute(name) as THREE.BufferAttribute;
    out.setAttribute(name, new THREE.BufferAttribute((a.array as Float32Array).slice(0, count * 3), 3));
  }
  return out;
}
