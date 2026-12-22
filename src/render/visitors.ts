// The travelling merchant and the caravan on their way in and out. The rules
// say when they are here and when they come next, and nothing here changes that:
// the drive in begins early enough to park at the very moment the rules have
// them arrive, and the drive out begins when the rules have them gone. Both are
// worked out from the game's clock, so game speed and pauses need no care.
//
// They come over the old western road from past the map's edge and go on along
// paths and open ground the way a villager would walk (`findPath`). Where there
// is no way, the merchant comes from the far end of the village's own paths;
// with none of those either he is simply there, as before.

import * as THREE from 'three';
import { MAP_H, MAP_W, TICK } from '../sim/defs';
import { findPath, isRoad, isWalkable } from '../sim/path';
import { ROAD_Y, tileIndex, type GameState } from '../sim/state';
import { KEEP_RIGHT, type Guest } from './traffic';
import type { ModelLibrary } from './models';

/** Tiles a second of game time, and how far past the map's edge they come into sight. */
export const VISITOR_SPEED = 1.1;
const LEAD_IN = 7;
/** A route is looked at again at most this often (seconds) while something is being built. */
const REPLAN = 1.5;
/** No visit is looked for further ahead than this (seconds of game time). */
const HORIZON = 150;
/** Tiles the route finder may look at: enough to cross the map. */
const SEARCH = 7000;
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
    const tiles = start.x === x && start.y === y ? [] : findPath(state, start.x, start.y, { x, y, w: 1, h: 1 }, SEARCH);
    if (!tiles) continue;
    const all = [tileIndex(start.x, start.y), ...tiles];
    if (all[all.length - 1] !== tileIndex(x, y)) all.push(tileIndex(x, y));
    const points = all.map((t) => ({ x: (t % MAP_W) + 0.5, y: ((t / MAP_W) | 0) + 0.5 }));
    const outside = start === gate;
    if (outside) points.unshift({ x: -LEAD_IN, y: ROAD_Y + 0.5 });
    return { points, outside };
  }
  return null;
}

/** Moves a way to its right-hand side, and leaves out corners that lie on a straight line. */
function keepRight(points: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const a = points[i - 1] ?? p, b = points[i + 1] ?? p;
    const ends = i === 0 || i === points.length - 1;
    const ox = Math.sign(b.x - p.x), oy = Math.sign(b.y - p.y), ix = Math.sign(p.x - a.x), iy = Math.sign(p.y - a.y);
    if (!ends && ix === ox && iy === oy) continue;
    // Right of the way in and of the way out (an end has only one); the two together lie inside or outside the corner.
    out.push({ x: p.x - (iy + oy) * KEEP_RIGHT, y: p.y + (ix + ox) * KEEP_RIGHT });
  }
  return out;
}

/** A place to park: its middle, facing +x, the tiles it covers, and the tiles before and behind them. */
export interface Berth { x: number; y: number; tileX: number; tileY: number; long: number }

/** The drives to a berth and away from it; null where there is no way. */
export function planDrives(state: GameState, berth: Berth): { arrive: Trip | null; leave: Trip | null } {
  const parked = { x: berth.x, y: berth.y };
  const behind = wayIn(state, berth.tileX - 1, berth.tileY);
  const before = wayIn(state, berth.tileX + berth.long, berth.tileY);
  // It parks from behind and drives on forwards; hemmed in on one side it uses the other for both.
  const inward = behind ?? before, outward = before ?? behind;
  return {
    arrive: inward && new Trip([...keepRight(inward.points), parked]),
    leave: outward && new Trip([parked, ...keepRight([...outward.points].reverse())]),
  };
}

export type Phase = 'away' | 'coming' | 'here' | 'going';

/** One who visits: where they are now, from the rules' clock alone. */
export class Visit {
  phase: Phase = 'away';
  /** On the road: the place, the way it faces, and how much of it is in sight (0 to 1). */
  readonly place: Guest = { x: 0, y: 0, dx: 1, dy: 0, size: 0, length: 1.7 };
  private arrive: Trip | null = null;
  private leave: Trip | null = null;
  private left = 0;
  private plannedRev = -1;
  private plannedAt = -Infinity;
  private last: GameState | null = null;

  /**
   * `here` and `nextAt` are the rules'; `time` is the game's clock. `berth`
   * says where the visitor parks, asked for only when a way is planned.
   */
  update(state: GameState, time: number, here: boolean, nextAt: number, berth: () => Berth | null): void {
    if (state !== this.last) {
      // Another village, or the draft of this one: nobody is on the way out of it.
      this.last = state;
      this.phase = here ? 'here' : 'away';
      this.arrive = this.leave = null;
      this.plannedRev = -1;
      this.plannedAt = -Infinity;
    }
    if (here) {
      this.phase = 'here';
      return;
    }
    if (this.phase === 'here') {
      this.leave = this.plan(state, time, berth) ? this.leave : null;
      this.phase = this.leave ? 'going' : 'away';
      this.left = time;
    }
    if (this.phase === 'going') {
      const d = (time - this.left) * VISITOR_SPEED;
      if (d < this.leave!.length) {
        this.leave!.place(d, this.place);
        this.place.size = Math.min(1, (this.leave!.length - d) / FADE);
        return;
      }
      this.phase = 'away';
    }
    const wait = nextAt - time;
    if (nextAt <= 0 || wait > HORIZON) {
      this.phase = 'away';
      return;
    }
    if (state.rev !== this.plannedRev && Math.abs(time - this.plannedAt) >= REPLAN) this.plan(state, time, berth);
    // The rules look at the clock once a second: until they have, it stands where it will park.
    const d = this.arrive ? this.arrive.length - Math.max(0, wait) * VISITOR_SPEED : -1;
    this.phase = d >= 0 ? 'coming' : 'away';
    if (d < 0) return;
    this.arrive!.place(d, this.place);
    this.place.size = Math.min(1, d / FADE);
  }

  private plan(state: GameState, time: number, berth: () => Berth | null): boolean {
    this.plannedRev = state.rev;
    this.plannedAt = time;
    const at = berth();
    const drives = at && planDrives(state, at);
    this.arrive = drives?.arrive ?? null;
    this.leave = drives?.leave ?? null;
    return !!drives;
  }

  get driving(): boolean {
    return this.phase === 'coming' || this.phase === 'going';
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
  constructor(scene: THREE.Scene, private models: ModelLibrary, material: THREE.Material, model: string, private front: number) {
    this.mesh = new THREE.InstancedMesh(models.get(model), material, 1);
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
      this.mesh.geometry = this.models.get(model);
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
