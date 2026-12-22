// The travelling merchant and the caravan on their way in and out. The rules
// say when they are here and when they come next, and nothing here changes that:
// the drive in begins early enough to park at the very moment the rules have
// them arrive, and the drive out begins when the rules have them gone. On the
// screen they drive at one pace whatever the game's speed: at 60x the drive in
// begins 60 times as early by the game's clock. When there is no time for it
// (a village just loaded, a visit right after the last one, the speed turned
// up on the way), the vehicle is simply there when the rules say so.
//
// They come over the old western road from past the map's edge and keep to paths
// as far as those go (`driveOver`): the caravan in the middle of the road until
// the tile beside its stop, where it turns in. Only where there is no path do
// they cross open ground, the shortest way. Where there is no way at all, the
// merchant comes from the far end of the village's own paths; with none of
// those either he is simply there, as before.

import * as THREE from 'three';
import { MAP_H, MAP_W, TICK } from '../sim/defs';
import { isRoad, isWalkable } from '../sim/path';
import { ROAD_Y, tileIndex, type GameState } from '../sim/state';
import type { Guest } from './traffic';
import type { ModelLibrary } from './models';

/** Tiles a second on the screen, and how far past the map's edge they come into sight. */
export const VISITOR_SPEED = 1.1;
const LEAD_IN = 7;
/** Seconds on the screen: how often a route is looked at again while something is being built, and how far ahead a visit is looked for. */
const REPLAN = 1.5;
const HORIZON = 120;
/** One that is a little late drives this much faster at most; a start later than this many seconds is no start. */
const HURRY = 1.35;
const LATE = 1.5;
/** Seconds in which one that cannot go on goes out of sight. */
const FADE_SECONDS = 0.6;
/** A tile of open ground counts as this many tiles of path: they leave the road only where they must. */
const OFF_ROAD = 5;
/** Tiles over which one comes into sight at the start of its way and goes out of it at the end. */
const FADE = 1.5;

export interface Point { x: number; y: number }

/** A way to drive: points a tenth of a tile apart, with round corners. */
export class Trip {
  readonly length: number;
  private readonly at: Float32Array;
  private readonly step: number;

  constructor(corners: readonly Point[]) {
    // Between corners straight, round each corner a curve from half-way before it to half-way after it.
    const pts: number[] = [corners[0]!.x, corners[0]!.y];
    const line = (x1: number, y1: number): void => {
      const x0 = pts[pts.length - 2]!, y0 = pts[pts.length - 1]!;
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 0.1));
      for (let i = 1; i <= n; i++) pts.push(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n);
    };
    for (let i = 1; i < corners.length - 1; i++) {
      const a = corners[i - 1]!, b = corners[i]!, c = corners[i + 1]!;
      const before = Math.min(0.5, Math.hypot(b.x - a.x, b.y - a.y) / 2), after = Math.min(0.5, Math.hypot(c.x - b.x, c.y - b.y) / 2);
      const from = toward(b, a, before), to = toward(b, c, after);
      line(from.x, from.y);
      for (let k = 1; k <= 8; k++) {
        const t = k / 8, u = 1 - t;
        pts.push(u * u * from.x + 2 * u * t * b.x + t * t * to.x, u * u * from.y + 2 * u * t * b.y + t * t * to.y);
      }
    }
    line(corners[corners.length - 1]!.x, corners[corners.length - 1]!.y);
    // Even steps, so that a place on the way is found at once.
    let length = 0;
    for (let i = 2; i < pts.length; i += 2) length += Math.hypot(pts[i]! - pts[i - 2]!, pts[i + 1]! - pts[i - 1]!);
    const n = Math.max(1, Math.round(length / 0.1));
    this.length = length;
    this.step = length / n;
    this.at = new Float32Array((n + 1) * 2);
    let i = 2, passed = 0;
    for (let k = 0; k <= n; k++) {
      const want = Math.min(length, k * this.step);
      let part = Math.hypot(pts[i]! - pts[i - 2]!, pts[i + 1]! - pts[i - 1]!);
      while (passed + part < want - 1e-9 && i + 2 < pts.length) {
        passed += part;
        i += 2;
        part = Math.hypot(pts[i]! - pts[i - 2]!, pts[i + 1]! - pts[i - 1]!);
      }
      const t = part > 0 ? Math.min(1, (want - passed) / part) : 1;
      this.at[k * 2] = pts[i - 2]! + (pts[i]! - pts[i - 2]!) * t;
      this.at[k * 2 + 1] = pts[i - 1]! + (pts[i + 1]! - pts[i - 1]!) * t;
    }
  }

  /** True while nothing has been built on the rest of the way from `d` on; the last stretch is the parking place itself. */
  open(state: GameState, d: number): boolean {
    for (let i = Math.floor(d / this.step); i * this.step < this.length - 1.6; i += 4) {
      const x = Math.floor(this.at[i * 2]!), y = Math.floor(this.at[i * 2 + 1]!);
      if (i * this.step > d + 0.5 && x >= 0 && !isWalkable(state, x, y) && i * this.step > 1.6) return false;
    }
    return true;
  }

  /** Where one is `d` tiles along the way and which way it faces, written into `out`. */
  place(d: number, out: { x: number; y: number; dx: number; dy: number }): void {
    const last = this.at.length / 2 - 1;
    const f = Math.max(0, Math.min(last, d / this.step));
    const i = Math.min(last - 1, Math.floor(f));
    const x0 = this.at[i * 2]!, y0 = this.at[i * 2 + 1]!, x1 = this.at[i * 2 + 2]!, y1 = this.at[i * 2 + 3]!;
    out.x = x0 + (x1 - x0) * (f - i);
    out.y = y0 + (y1 - y0) * (f - i);
    const far = Math.hypot(x1 - x0, y1 - y0);
    if (far > 1e-6) { out.dx = (x1 - x0) / far; out.dy = (y1 - y0) / far; }
  }
}

function toward(a: Point, b: Point, d: number): Point {
  const far = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: a.x + ((b.x - a.x) * d) / far, y: a.y + ((b.y - a.y) * d) / far };
}

/** The tile of the village's own paths furthest along them from the one nearest to (x, y), or null when it has none near. */
function farEnd(state: GameState, x: number, y: number): Point | null {
  let near = -1, best = 8;
  for (const b of state.buildings) {
    if (b.kind !== 'road') continue;
    const d = Math.abs(b.x - x) + Math.abs(b.y - y);
    if (d < best) { best = d; near = tileIndex(b.x, b.y); }
  }
  if (near < 0) return null;
  const seen = new Set([near]);
  const queue = [near];
  for (let i = 0; i < queue.length; i++) {
    const tx = queue[i]! % MAP_W, ty = (queue[i]! / MAP_W) | 0;
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
      const t = tileIndex(tx + dx, ty + dy);
      if (seen.has(t) || !isRoad(state, tx + dx, ty + dy)) continue;
      seen.add(t);
      queue.push(t);
    }
  }
  if (queue.length < 4) return null;
  const end = queue[queue.length - 1]!;
  return { x: end % MAP_W, y: (end / MAP_W) | 0 };
}

const N = MAP_W * MAP_H;
const STEPS = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const;

/**
 * The tiles of the best way from one tile to another, both included, or null.
 * From tile to tile sideways or up and down only, so that a turn off the road
 * is a real turn; every tile costs 1 on a path and `OFF_ROAD` off it.
 */
export function driveOver(state: GameState, from: Point, to: Point): number[] | null {
  const start = tileIndex(from.x, from.y), goal = tileIndex(to.x, to.y);
  const cost = new Int32Array(N).fill(-1);
  const came = new Int32Array(N).fill(-1);
  const done = new Uint8Array(N);
  // Tiles waiting, in one list for each cost: costs are small whole numbers.
  const waiting: number[][] = [[start]];
  cost[start] = 0;
  for (let c = 0; c < waiting.length; c++) {
    const list = waiting[c];
    if (!list) continue;
    for (let i = 0; i < list.length; i++) {
      const t = list[i]!;
      if (done[t]) continue;
      done[t] = 1;
      if (t === goal) {
        const way: number[] = [];
        for (let k = goal; k !== -1; k = came[k]!) way.push(k);
        return way.reverse();
      }
      const x = t % MAP_W, y = (t / MAP_W) | 0;
      for (const [dx, dy] of STEPS) {
        const nx = x + dx, ny = y + dy;
        if (!isWalkable(state, nx, ny)) continue;
        const n = tileIndex(nx, ny);
        const total = c + (isRoad(state, nx, ny) ? 1 : OFF_ROAD);
        if (done[n] || (cost[n]! >= 0 && cost[n]! <= total)) continue;
        cost[n] = total;
        came[n] = t;
        (waiting[total] ??= []).push(n);
      }
    }
  }
  return null;
}

/** True when a vehicle can drive straight from the middle of one tile to that of another over open ground. */
function clearLine(state: GameState, a: Point, b: Point): boolean {
  const far = Math.hypot(b.x - a.x, b.y - a.y);
  const sx = (-(b.y - a.y) / far) * 0.4, sy = ((b.x - a.x) / far) * 0.4;
  for (let d = 0; d <= far; d += 0.25) {
    const x = a.x + ((b.x - a.x) * d) / far, y = a.y + ((b.y - a.y) * d) / far;
    for (const side of [-1, 0, 1]) if (!isWalkable(state, Math.floor(x + sx * side), Math.floor(y + sy * side))) return false;
  }
  return true;
}

/** Tile middles of a way, with straight lines across open ground in place of its corners there. */
function shortened(state: GameState, tiles: readonly number[]): Point[] {
  const at = (t: number): Point => ({ x: (t % MAP_W) + 0.5, y: ((t / MAP_W) | 0) + 0.5 });
  const open = tiles.map((t) => !isRoad(state, t % MAP_W, (t / MAP_W) | 0));
  const out = [at(tiles[0]!)];
  for (let i = 0; i < tiles.length - 1;) {
    let next = i + 1;
    // From a tile of open ground on, as far as the ground stays open and the line is clear.
    if (open[i]) for (let k = i + 2; k < tiles.length && open[k]; k++) if (clearLine(state, at(tiles[i]!), at(tiles[k]!))) next = k;
    i = next;
    out.push(at(tiles[i]!));
  }
  return out;
}

/**
 * The way between the world outside and the tile (x, y) beside a parking place,
 * from outside inwards, or null when there is none. `outside` is false when it
 * begins inside the village.
 */
export function wayIn(state: GameState, x: number, y: number): { points: Point[]; outside: boolean } | null {
  if (!isWalkable(state, x, y)) return null;
  const gate = { x: 0, y: ROAD_Y };
  for (const start of [gate, farEnd(state, x, y)]) {
    if (!start || !isWalkable(state, start.x, start.y)) continue;
    const tiles = driveOver(state, start, { x, y });
    if (!tiles) continue;
    const points = shortened(state, tiles);
    const outside = start === gate;
    if (outside) points.unshift({ x: -LEAD_IN, y: ROAD_Y + 0.5 });
    return { points, outside };
  }
  return null;
}

/** Moves a way `aside` tiles to its right, and leaves out corners that lie on a straight line. */
function keepRight(points: readonly Point[], aside: number): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const a = points[i - 1] ?? p, b = points[i + 1] ?? p;
    const ends = i === 0 || i === points.length - 1;
    const inn = Math.hypot(p.x - a.x, p.y - a.y) || 1, off = Math.hypot(b.x - p.x, b.y - p.y) || 1;
    const ox = (b.x - p.x) / off, oy = (b.y - p.y) / off, ix = (p.x - a.x) / inn, iy = (p.y - a.y) / inn;
    if (!ends && Math.abs(ix * oy - iy * ox) < 1e-6 && ix * ox + iy * oy > 0) continue;
    // Right of the way in and of the way out (an end has only one); the two together lie inside or outside the corner.
    out.push({ x: p.x - (iy + oy) * aside, y: p.y + (ix + ox) * aside });
  }
  return out;
}

/**
 * A place to park: its middle, facing +x, the first of the tiles it covers and
 * how many; and how far right of the middle of the road its visitor drives.
 */
export interface Berth { x: number; y: number; tileX: number; tileY: number; long: number; aside: number }

/** The drives to a berth and away from it; null where there is no way. */
export function planDrives(state: GameState, berth: Berth): { arrive: Trip | null; leave: Trip | null } {
  const parked = { x: berth.x, y: berth.y };
  const behind = wayIn(state, berth.tileX - 1, berth.tileY);
  const before = wayIn(state, berth.tileX + berth.long, berth.tileY);
  // It parks from behind and drives on forwards; hemmed in on one side it uses the other for both.
  const inward = behind ?? before, outward = before ?? behind;
  return {
    arrive: inward && new Trip([...keepRight(inward.points, berth.aside), parked]),
    leave: outward && new Trip([parked, ...keepRight([...outward.points].reverse(), berth.aside)]),
  };
}

export type Phase = 'away' | 'coming' | 'here' | 'going';

/** One who visits: where they are now. */
export class Visit {
  /** `here` follows the rules exactly; on the road they are `coming` or `going`. */
  phase: Phase = 'away';
  /** On the road: the place, the way it faces, and how much of it is in sight (0 to 1). */
  readonly place: Guest = { x: 0, y: 0, dx: 1, dy: 0, size: 0, length: 1.7 };
  private arrive: Trip | null = null;
  private leave: Trip | null = null;
  /** Tiles driven, seconds since the last look at the route, and what is left of a vehicle that cannot go on. */
  private d = 0;
  private sincePlan = Infinity;
  private fade = 0;
  private plannedRev = -1;
  private seenRev = -1;
  private last: GameState | null = null;

  /**
   * `here` and `nextAt` are the rules'; `clock` is the game's clock, which runs
   * `speed` seconds for each of the `dt` seconds on the screen. `berth` says
   * where the visitor parks, asked for only when a way is planned.
   */
  update(state: GameState, clock: number, speed: number, dt: number, here: boolean, nextAt: number, berth: () => Berth | null): void {
    this.sincePlan += dt;
    if (this.fade > 0) {
      this.fade = Math.max(0, this.fade - dt / FADE_SECONDS);
      this.place.size = Math.min(this.place.size, this.fade);
    }
    if (state !== this.last) {
      // Another village, or the draft of this one: nobody is on the way out of it.
      this.last = state;
      this.phase = here ? 'here' : 'away';
      this.arrive = this.leave = null;
      this.plannedRev = this.seenRev = -1;
      this.sincePlan = Infinity;
      this.fade = 0;
      return;
    }
    if (here) {
      // Not quite there yet, or still on its way out: it goes out of sight there, and stands at its place.
      if ((this.phase === 'coming' && this.arrive!.length - this.d > 0.3) || this.phase === 'going') this.vanish();
      this.phase = 'here';
      return;
    }
    if (this.phase === 'here') {
      this.plan(state, berth);
      this.phase = this.leave ? 'going' : 'away';
      this.d = 0;
      this.fade = 0;
    }
    // Seconds on the screen until the rules have it arrive.
    const wait = nextAt > 0 ? (nextAt - clock) / speed : Infinity;
    if (this.phase === 'going') {
      this.d += VISITOR_SPEED * dt;
      if (this.d < this.leave!.length) this.drive(state, this.leave!, (this.leave!.length - this.d) / FADE);
      else this.phase = 'away';
      return;
    }
    if (this.phase === 'coming') {
      // On time to the second: a little slower or faster as the clock asks, but it never races.
      const left = this.arrive!.length - this.d;
      this.d += Math.min(left, (wait > 0 ? Math.min(left / wait, VISITOR_SPEED * HURRY) : VISITOR_SPEED) * dt);
      if (wait > HORIZON) this.vanish();
      else this.drive(state, this.arrive!, this.d / FADE);
      return;
    }
    if (this.fade > 0 || wait > HORIZON || wait <= 0) return;
    if (state.rev !== this.plannedRev && this.sincePlan >= REPLAN) this.plan(state, berth);
    const takes = this.arrive ? this.arrive.length / VISITOR_SPEED : 0;
    if (wait > takes || wait < takes - LATE) return;
    this.phase = 'coming';
    this.d = 0;
    this.drive(state, this.arrive!, 0);
  }

  /** Shows it at its place on the way, or lets it go out of sight when something was built there. */
  private drive(state: GameState, trip: Trip, shown: number): void {
    if (state.rev !== this.seenRev) {
      this.seenRev = state.rev;
      if (!trip.open(state, this.d)) {
        this.vanish();
        return;
      }
    }
    trip.place(this.d, this.place);
    this.place.size = Math.max(0, Math.min(1, shown));
  }

  private vanish(): void {
    this.phase = 'away';
    this.fade = this.place.size;
  }

  private plan(state: GameState, berth: () => Berth | null): void {
    this.plannedRev = this.seenRev = state.rev;
    this.sincePlan = 0;
    const at = berth();
    const drives = at && planDrives(state, at);
    this.arrive = drives?.arrive ?? null;
    this.leave = drives?.leave ?? null;
  }

  /** On the road, or just going out of sight there. */
  get driving(): boolean {
    return this.phase === 'coming' || this.phase === 'going' || this.fade > 0;
  }
}

const matrix = new THREE.Matrix4();
const spot = new THREE.Vector3();
const turn = new THREE.Quaternion();
const size = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** Draws a visitor while it drives: one draw, and none while it is parked or away. */
export class VisitorMesh {
  private mesh: THREE.InstancedMesh;
  private yaw = 0;
  private wasDriving = false;

  /** `front`: how far the model is turned from facing +z (the merchant's faces +x). */
  constructor(scene: THREE.Scene, private models: ModelLibrary, material: THREE.Material, private front: number) {
    this.mesh = new THREE.InstancedMesh(new THREE.BufferGeometry(), material, 1);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  update(visit: Visit, model: string, dt: number, time: number, on: boolean): void {
    const driving = on && visit.driving;
    this.mesh.visible = driving;
    if (driving) {
      const v = visit.place;
      const target = Math.atan2(v.dx, v.dy);
      if (!this.wasDriving) this.yaw = visit.phase === 'going' ? Math.PI / 2 : target;
      let delta = target - this.yaw;
      delta -= Math.round(delta / (Math.PI * 2)) * Math.PI * 2;
      this.yaw += delta * Math.min(1, dt * 5);
      this.mesh.geometry = this.models.get(this.models.resolve(model));
      const s = Math.max(0.01, v.size);
      spot.set(v.x, 0.01 + Math.abs(Math.sin(time * 7)) * 0.012, v.y);
      turn.setFromAxisAngle(UP, this.yaw - this.front);
      this.mesh.setMatrixAt(0, matrix.compose(spot, turn, size.set(s, s, s)));
      this.mesh.instanceMatrix.needsUpdate = true;
    }
    this.wasDriving = driving;
  }
}

/** The game's clock between two steps of the rules, so that a drive is smooth at every frame rate. */
export const clockAt = (state: GameState, alpha: number): number => state.time + alpha * TICK;

if (ROAD_Y >= MAP_H) throw new Error('the western road must lie on the map');
