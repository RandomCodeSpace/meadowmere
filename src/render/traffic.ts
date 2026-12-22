// What drives on the village's paths: carts, then trams, then motor cars, by
// age. Only a picture: the rules know nothing of it, nothing is blocked by it
// and nothing is saved. Vehicles go from one place of trade or work to another
// on paths that hang together, keep to the right, wait for villagers and for
// each other, and unload for a moment when they arrive.
//
// `Traffic` is the driving, without three.js, so the tests can check it;
// `Vehicles` draws it: one instanced draw for the vehicles, one for the soft
// shade under them.

import * as THREE from 'three';
import { BUILDINGS, MAP_H, MAP_W, PATH_STYLES, isKind } from '../sim/defs';
import { vehicleModel } from '../sim/looks';
import { onWildLand, tileIndex, type Building, type Citizen, type GameState } from '../sim/state';
import { LANE, pathAt, pathCode } from './paths';
import { uploadFirst } from './upload';
import type { ModelLibrary } from './models';

/** Vehicles on the road at once, and the fewest path tiles that must hang together for any. */
export const MAX_VEHICLES = 6;
export const MIN_NETWORK = 6;
/** One vehicle for every this many tiles of path. */
const TILES_EACH = 9;
/** Tiles to the right of the middle that vehicles keep, and villagers walking on a path. */
export const KEEP_RIGHT = 0.2;
/** Seconds a vehicle waits before it edges past whatever holds it up: longer than anyone stands to unload. */
const PATIENCE = 8;
/** How far before a crossing (tiles, from its middle) a vehicle waits for it to be free. */
const YIELD_AT = 0.55;
/** How far from the middle of a vehicle a villager stands clear of it. */
const BESIDE = 0.34;

/** How each age drives: tiles a second, its length, and whether it needs rails (and so the middle of the lane). */
export interface Drive { speed: number; length: number; rails: boolean }
export const DRIVES: readonly Drive[] = [
  { speed: 0.5, length: 1.35, rails: false },
  { speed: 0.8, length: 1.35, rails: false },
  { speed: 0.75, length: 1.35, rails: false },
  { speed: 0.95, length: 1.26, rails: true },
  { speed: 1.35, length: 1.0, rails: false },
  { speed: 1.2, length: 1.2, rails: false },
  { speed: 1.4, length: 1.2, rails: false },
];

/** The four sides of a tile in order: north, east, south, west (the bits of `SIDE` in paths.ts). */
const DX = [0, 1, 0, -1] as const;
const DY = [-1, 0, 1, 0] as const;
const back = (side: number): number => (side + 2) & 3;

/** How long the way through a tile is, from side `from` to side `to`, `keep` tiles right of the middle. */
export function wayLength(from: number, to: number, keep: number): number {
  if (from === to) return 1 + Math.PI * keep;
  if (back(from) === to) return 1;
  return (Math.PI / 2) * (to === ((from + 3) & 3) ? 0.5 - keep : 0.5 + keep);
}

export interface Place { x: number; y: number; dx: number; dy: number }

/**
 * Where a vehicle is after `d` tiles of the way through tile (x, y) from side
 * `from` to side `to`, and the way it faces, written into `out`. The same way
 * back out is a turn about the middle; a tram (`keep` 0) just goes back.
 */
export function wayPoint(x: number, y: number, from: number, to: number, d: number, keep: number, out: Place): Place {
  // Inwards from the side it comes from; its right hand is a quarter turn on.
  const ix = -DX[from]!, iy = -DY[from]!;
  const rx = -iy, ry = ix;
  const cx = x + 0.5, cy = y + 0.5;
  if (from === to) {
    const arc = Math.PI * keep;
    if (d <= 0.5) {
      out.x = cx - ix * (0.5 - d) + rx * keep; out.y = cy - iy * (0.5 - d) + ry * keep; out.dx = ix; out.dy = iy;
    } else if (d < 0.5 + arc) {
      // Round to the left, from its right-hand side of the path to the other.
      const a = (d - 0.5) / keep;
      out.x = cx + (rx * Math.cos(a) + ix * Math.sin(a)) * keep; out.y = cy + (ry * Math.cos(a) + iy * Math.sin(a)) * keep;
      out.dx = ix * Math.cos(a) - rx * Math.sin(a); out.dy = iy * Math.cos(a) - ry * Math.sin(a);
    } else {
      const e = d - 0.5 - arc;
      out.x = cx - ix * e - rx * keep; out.y = cy - iy * e - ry * keep;
      // A tram has no front: it keeps facing the way it came.
      const s = keep > 0 ? -1 : 1;
      out.dx = ix * s; out.dy = iy * s;
    }
  } else if (back(from) === to) {
    out.x = cx - ix * (0.5 - d) + rx * keep; out.y = cy - iy * (0.5 - d) + ry * keep; out.dx = ix; out.dy = iy;
  } else {
    // A quarter circle about the corner between the two sides.
    const ox = DX[to]!, oy = DY[to]!;
    const r = ox === rx && oy === ry ? 0.5 - keep : 0.5 + keep;
    const a = d / r;
    out.x = cx + (ox - ix) / 2 - r * (Math.cos(a) * ox - Math.sin(a) * ix); out.y = cy + (oy - iy) / 2 - r * (Math.cos(a) * oy - Math.sin(a) * iy);
    out.dx = Math.sin(a) * ox + Math.cos(a) * ix; out.dy = Math.sin(a) * oy + Math.cos(a) * iy;
  }
  return out;
}

/** Something else on the road that is no part of the traffic: the merchant or a caravan on its way. */
export interface Guest extends Place { size: number; length: number }

export interface Vehicle extends Place {
  id: number;
  /** The tile it is on, the side it came in by, the side it leaves by, and how far through it is. */
  tile: number;
  from: number;
  to: number;
  d: number;
  /** Sides still to leave by, the next one last. */
  route: number[];
  /** Seconds it stands at a place of trade, and has been held up. */
  rest: number;
  held: number;
  speed: number;
  /** 0 to 1: it comes and goes softly. */
  size: number;
  trips: number;
}

/** A place where someone trades or works: vehicles go from one to another. */
function isStop(b: Building | undefined): boolean {
  if (!b) return false;
  return isKind(b.kind, 'market') || isKind(b.kind, 'barn') || (!!BUILDINGS[b.kind].jobs && !isKind(b.kind, 'townhall') && !isKind(b.kind, 'field'));
}

export class Traffic {
  readonly vehicles: Vehicle[] = [];
  /** Who else is on the road now; everyone makes way for them. */
  readonly guests: Guest[] = [];
  drive: Drive = DRIVES[0]!;
  /** For each tile the sides its path goes on to (bits as in paths.ts), 0 where nothing drives. */
  readonly links = new Uint8Array(MAP_W * MAP_H);
  /** For each tile the network it belongs to, from 1; 0 for paths too short to drive on. */
  readonly network = new Uint16Array(MAP_W * MAP_H);
  /** Path tiles beside a place of trade or work, and all tiles, of the networks that are long enough. */
  readonly stops: number[] = [];
  readonly tiles: number[] = [];
  private queue = new Int32Array(MAP_W * MAP_H);
  private came = new Int8Array(MAP_W * MAP_H);
  /** What the streets were last read from: paths, places of work and the village's land. */
  private mark = NaN;
  private due = 1;
  private nextId = 1;

  constructor(private random: () => number = Math.random) {}

  /** Reads the paths again: after something was built, cleared or moved, or a new era laid them anew. */
  read(state: GameState, age: number): void {
    const drive = DRIVES[age - 1]!;
    // Much changes in a village that is no matter to the streets, and at a high game speed all the time.
    let mark = 0;
    for (const b of state.buildings) {
      if (b.kind === 'road' || BUILDINGS[b.kind].onWater === 'bridge' || isStop(b)) mark = (Math.imul(mark, 31) + b.id * (tileIndex(b.x, b.y) + 1)) | 0;
    }
    let land = 0;
    for (const plot of state.owned) land += plot;
    mark = (Math.imul(mark, 31) + land) | 0;
    if (drive === this.drive && mark === this.mark) return;
    this.mark = mark;
    if (drive !== this.drive) this.vehicles.length = 0;
    this.drive = drive;
    this.links.fill(0);
    this.network.fill(0);
    this.stops.length = this.tiles.length = 0;
    const isPath = (x: number, y: number): boolean => pathAt(state, x, y);
    const roads: number[] = [];
    for (const b of state.buildings) {
      // The old road over wild land is nobody's street.
      if (b.kind !== 'road' || onWildLand(state, b)) continue;
      const code = pathCode(isPath, b.x, b.y);
      const t = tileIndex(b.x, b.y);
      this.links[t] = (drive.rails ? code / LANE : code) & 15;
      roads.push(t);
    }
    // A side that leads on to a bridge or into a square without rails leads nowhere.
    const has = new Uint8Array(this.links.length);
    for (const t of roads) has[t] = 1;
    for (const t of roads) for (let s = 0; s < 4; s++) if (this.links[t]! & (1 << s) && !has[t + DX[s]! + DY[s]! * MAP_W]) this.links[t]! &= ~(1 << s);
    let count = 0;
    for (const start of roads) {
      if (this.network[start] || !this.links[start]) continue;
      const size = this.flood(start, ++count);
      if (size >= MIN_NETWORK) {
        for (let i = 0; i < size; i++) this.tiles.push(this.queue[i]!);
      } else {
        for (let i = 0; i < size; i++) { this.network[this.queue[i]!] = 0; this.links[this.queue[i]!] = 0; }
      }
    }
    for (const t of this.tiles) {
      const x = t % MAP_W, y = (t / MAP_W) | 0;
      for (let s = 0; s < 4; s++) {
        const nx = x + DX[s]!, ny = y + DY[s]!;
        if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H || !isStop(state.byId.get(state.grid[tileIndex(nx, ny)]!))) continue;
        this.stops.push(t);
        break;
      }
    }
    // Whoever still stands on a path drives on, by a new way; the others are gone with theirs.
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i]!;
      const open = this.links[v.tile]!;
      if (open & (1 << v.from) && (v.rest > 0 || open & (1 << v.to))) v.route.length = 0;
      else this.vehicles.splice(i, 1);
    }
  }

  /** Marks everything that hangs together with `start`; its tiles are then the first of `queue`. */
  private flood(start: number, name: number): number {
    let n = 1;
    this.queue[0] = start;
    this.network[start] = name;
    for (let i = 0; i < n; i++) {
      const t = this.queue[i]!;
      for (let s = 0; s < 4; s++) {
        if (!(this.links[t]! & (1 << s))) continue;
        const next = t + DX[s]! + DY[s]! * MAP_W;
        if (this.network[next]) continue;
        this.network[next] = name;
        this.queue[n++] = next;
      }
    }
    return n;
  }

  /** How many vehicles these paths carry; fewer at night. Trams share one line, so each network has one. */
  capacity(night: boolean): number {
    let most = Math.min(MAX_VEHICLES, Math.ceil(this.tiles.length / TILES_EACH));
    if (this.drive.rails) {
      let nets = 0, last = 0;
      for (const t of this.tiles) if (this.network[t] !== last) { nets++; last = this.network[t]!; }
      most = Math.min(most, nets);
    }
    return this.tiles.length === 0 ? 0 : night ? Math.ceil(most / 2) : most;
  }

  /** One of `among` on the same network as `tile` and at least `far` tiles from it, each as likely as the next, or -1. */
  private pick(among: readonly number[], tile: number, far: number): number {
    const net = this.network[tile], x = tile % MAP_W, y = (tile / MAP_W) | 0;
    let found = -1, n = 0;
    for (const t of among) {
      if (this.network[t] !== net || Math.abs((t % MAP_W) - x) + Math.abs(((t / MAP_W) | 0) - y) < far) continue;
      if (this.random() * ++n < 1) found = t;
    }
    return found;
  }

  /** The shortest way for a vehicle about to enter `tile` on to another stop, at least a few tiles off. */
  private plan(tile: number, route: number[]): boolean {
    // Mostly to a place of trade or work; now and then, or where there is none, just somewhere along the paths.
    let goal = this.random() < 0.75 ? this.pick(this.stops, tile, 3) : -1;
    if (goal < 0) goal = this.pick(this.tiles, tile, 3);
    route.length = 0;
    if (goal < 0) return false;
    this.came.fill(-1);
    this.queue[0] = tile;
    this.came[tile] = 4;
    for (let i = 0, n = 1; i < n && this.came[goal] === -1; i++) {
      const t = this.queue[i]!;
      for (let s = 0; s < 4; s++) {
        const next = t + DX[s]! + DY[s]! * MAP_W;
        if (!(this.links[t]! & (1 << s)) || this.came[next] !== -1) continue;
        this.came[next] = s;
        this.queue[n++] = next;
      }
    }
    for (let t = goal; t !== tile;) {
      const s = this.came[t]!;
      route.push(s);
      t -= DX[s]! + DY[s]! * MAP_W;
    }
    return true;
  }

  private place(v: Vehicle): void {
    wayPoint(v.tile % MAP_W, (v.tile / MAP_W) | 0, v.from, v.to, v.d, this.drive.rails ? 0 : KEEP_RIGHT, v);
  }

  /** Puts one more vehicle on the road: on any street, the long ones more often, beside a place of trade if it has one. */
  private spawn(): void {
    const street = this.tiles[Math.floor(this.random() * this.tiles.length)]!;
    const stop = this.pick(this.stops, street, 0);
    // With few such places, others start from anywhere, so that they need not wait for each other.
    const tile = stop >= 0 && this.random() < 0.6 ? stop : street;
    const x = tile % MAP_W, y = (tile / MAP_W) | 0;
    for (const o of this.vehicles) {
      if (this.drive.rails ? this.network[o.tile] === this.network[tile] : Math.abs(o.x - x) + Math.abs(o.y - y) < 3) return;
    }
    let from = Math.floor(this.random() * 4);
    while (!(this.links[tile]! & (1 << from))) from = (from + 1) & 3;
    const route: number[] = [];
    if (!this.plan(tile, route)) return;
    const v: Vehicle = {
      id: this.nextId++, tile, from, to: route.pop()!, d: 0, route, rest: 0, held: 0, speed: 0, size: 0,
      trips: 2 + Math.floor(this.random() * 4), x: 0, y: 0, dx: 0, dy: 0,
    };
    this.place(v);
    this.vehicles.push(v);
  }

  /** Tiles still to go on this one. */
  private left(v: Vehicle): number {
    return wayLength(v.from, v.to, this.drive.rails ? 0 : KEEP_RIGHT) - v.d;
  }

  /**
   * True when the crossing just ahead is in use, or another is about to drive
   * on to it first (two that go straight on past each other share it), and when
   * somebody is turning round on the tile ahead, crossing or not.
   */
  private crossingTaken(v: Vehicle): boolean {
    const left = this.left(v);
    if (left > YIELD_AT || v.route.length === 0) return false;
    const next = v.tile + DX[v.to]! + DY[v.to]! * MAP_W;
    const sides = this.links[next]!;
    const plain = (sides & 1) + ((sides >> 1) & 1) + ((sides >> 2) & 1) + (sides >> 3) < 3;
    const straight = v.route[v.route.length - 1] === v.to;
    for (const o of this.vehicles) {
      if (o === v || (plain && (o.tile !== next || o.from !== o.to || o.rest > 0))) continue;
      let after: number;
      if (o.tile === next) {
        after = o.to;
      } else {
        if (o.tile + DX[o.to]! + DY[o.to]! * MAP_W !== next || o.route.length === 0) continue;
        const theirs = this.left(o);
        if (theirs > YIELD_AT || theirs > left || (theirs === left && o.id > v.id)) continue;
        after = o.route[o.route.length - 1]!;
      }
      const from = o.tile === next ? o.from : back(o.to);
      if (straight && from === v.to && after === back(v.to)) continue;
      return true;
    }
    return false;
  }

  /** True when a villager or another vehicle is in the way just ahead. */
  private blocked(v: Vehicle, citizens: readonly Citizen[]): boolean {
    if (this.crossingTaken(v)) return true;
    // The one in front, along the road and so round bends too.
    const left = this.left(v), gap = this.drive.length + 0.15;
    const next = v.tile + DX[v.to]! + DY[v.to]! * MAP_W;
    for (const o of this.vehicles) {
      if (o === v) continue;
      if (o.tile === next && o.from === back(v.to) && left + o.d < gap) return true;
      if (o.tile === v.tile && o.from === v.from && o.d > v.d && o.d - v.d < gap) return true;
    }
    const reach = this.drive.length / 2;
    for (const c of citizens) {
      if (c.hidden) continue;
      const onPath = this.keepsRight(c);
      const ex = c.x - (onPath ? c.dirY * KEEP_RIGHT : 0) - v.x;
      const ey = c.y + (onPath ? c.dirX * KEEP_RIGHT : 0) - v.y;
      const ahead = ex * v.dx + ey * v.dy;
      if (ahead > 0 && ahead < reach + 0.45 && Math.abs(ey * v.dx - ex * v.dy) < 0.32) return true;
    }
    for (const o of this.guests) {
      const ex = o.x - v.x, ey = o.y - v.y;
      const ahead = ex * v.dx + ey * v.dy;
      if (ahead > 0 && ahead < (this.drive.length + o.length) / 2 + 0.25 && Math.abs(ey * v.dx - ex * v.dy) < 0.36) return true;
    }
    for (const o of this.vehicles) {
      if (o === v) continue;
      const ex = o.x - v.x, ey = o.y - v.y;
      const ahead = ex * v.dx + ey * v.dy;
      const facing = o.dx * v.dx + o.dy * v.dy;
      // One that comes the other way passes on its own side; of two that meet at a crossing the older one goes first.
      if (ahead <= 0 || facing < -0.5 || (facing < 0.5 && o.id > v.id)) continue;
      if (ahead < this.drive.length + 0.2 && Math.abs(ey * v.dx - ex * v.dy) < 0.36) return true;
    }
    return false;
  }

  /** True for a villager walking along a path that vehicles use: they keep to the right too. */
  keepsRight(c: Citizen): boolean {
    return c.walking && this.links[Math.floor(c.y) * MAP_W + Math.floor(c.x)]! !== 0;
  }

  /**
   * Where a villager is drawn, from where the rules have them: to the right on a
   * path, and beside a vehicle rather than in it, written into `out` as how far
   * to step in x and y.
   */
  stepAside(c: Citizen, out: { x: number; y: number }): { x: number; y: number } {
    const keep = this.keepsRight(c) ? KEEP_RIGHT : 0;
    out.x = -c.dirY * keep;
    out.y = c.dirX * keep;
    const all = this.vehicles.length + this.guests.length;
    for (let i = 0; i < all; i++) {
      const v = this.vehicles[i] ?? this.guests[i - this.vehicles.length]!;
      const reach = ('length' in v ? v.length : this.drive.length) / 2 + 0.12;
      const ex = c.x + out.x - v.x, ey = c.y + out.y - v.y;
      const along = Math.abs(ex * v.dx + ey * v.dy);
      if (along > reach + 0.3) continue;
      const side = ey * v.dx - ex * v.dy;
      if (Math.abs(side) >= BESIDE) continue;
      // All the way out beside it, less and less before and behind it.
      const push = ((side < 0 ? -BESIDE : BESIDE) - side) * Math.min(1, (reach + 0.3 - along) / 0.3) * v.size;
      out.x -= v.dy * push;
      out.y += v.dx * push;
    }
    return out;
  }

  update(citizens: readonly Citizen[], dt: number, night: boolean): void {
    const step = Math.min(dt, 0.1);
    const most = this.capacity(night);
    this.due -= step;
    if (this.due <= 0) {
      this.due = 2.5 + this.random() * 4;
      if (this.vehicles.length < most) this.spawn();
    }
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i]!;
      if (v.trips <= 0) {
        v.size -= step * 2;
        if (v.size <= 0) this.vehicles.splice(i, 1);
        continue;
      }
      v.size = Math.min(1, v.size + step * 2);
      if (v.rest > 0) {
        v.rest -= step;
        v.speed = 0;
        if (v.rest <= 0 && v.trips > 0 && !this.leave(v)) v.trips = 0;
        continue;
      }
      // Held up for long (two who both wait), it edges past.
      if (this.blocked(v, citizens)) v.held += step;
      else if (v.held <= PATIENCE) v.held = 0;
      const waits = v.held > 0 && v.held <= PATIENCE;
      if (v.held > PATIENCE) v.held = v.held > PATIENCE + 1.5 ? 0 : v.held + step;
      const want = waits ? 0 : this.drive.speed;
      v.speed += Math.max(-step * 4, Math.min(step * 1.2, want - v.speed));
      v.d += v.speed * step;
      const length = wayLength(v.from, v.to, this.drive.rails ? 0 : KEEP_RIGHT);
      if (v.d >= length) this.next(v, v.d - length);
      this.place(v);
    }
  }

  /** On to the next tile; at the end of its way it stands there a moment. */
  private next(v: Vehicle, over: number): void {
    v.tile += DX[v.to]! + DY[v.to]! * MAP_W;
    v.from = back(v.to);
    v.d = over;
    if (v.route.length > 0) {
      v.to = v.route.pop()!;
      return;
    }
    v.d = 0;
    v.trips--;
    v.rest = 2 + this.random() * 3;
    // It has not chosen where to go: straight on, for the moment, holds it at the edge of the tile.
    v.to = back(v.from);
  }

  private leave(v: Vehicle): boolean {
    if (!this.plan(v.tile, v.route)) return false;
    // Back the way it came: it turns round once nobody else is on the tile or about to be.
    if (v.route[v.route.length - 1] === v.from && !this.drive.rails) {
      for (const o of this.vehicles) {
        // Whoever stands right behind waits for it; of two that want to turn round here, the older one goes first.
        if (o === v || (o.rest > 0 && o.id > v.id) || (o.tile !== v.tile && (back(o.to) === v.from || o.tile + DX[o.to]! + DY[o.to]! * MAP_W !== v.tile || this.left(o) > 1))) continue;
        v.route.length = 0;
        v.rest = 0.4;
        return true;
      }
    }
    v.to = v.route.pop()!;
    v.d = 0;
    return true;
  }

  clear(): void {
    this.vehicles.length = 0;
    this.due = 1;
  }
}

/** The models that must have arrived before an age drives (see `ModelLibrary.resolveAge`). */
const VEHICLES = ['vehicle_a#'] as const;

export class Vehicles {
  readonly traffic = new Traffic();
  private mesh: THREE.InstancedMesh;
  private shade: THREE.InstancedMesh;
  private yaw = new Float32Array(MAX_VEHICLES);
  private who = new Int32Array(MAX_VEHICLES);
  /** The age drawn, and the one asked for: an older one drives until the models of a new age have arrived. */
  private age = 0;
  private wanted = 0;
  private modelsVersion = -1;
  private rev = -1;
  private state: GameState | null = null;

  constructor(scene: THREE.Scene, private models: ModelLibrary, material: THREE.Material) {
    const make = (geometry: THREE.BufferGeometry, m: THREE.Material): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(geometry, m, MAX_VEHICLES);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.count = 0;
      mesh.visible = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(mesh);
      return mesh;
    };
    this.mesh = make(new THREE.BufferGeometry(), material);
    this.shade = make(new THREE.CircleGeometry(0.5, 14).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
      color: 0x1d2a12, transparent: true, opacity: 0.26, depthWrite: false,
    }));
    this.shade.renderOrder = 1;
  }

  /** `on`: false while the village is being rearranged, or for low-power play. Returns how many are out. */
  update(state: GameState, age: number, dt: number, time: number, night: boolean, on: boolean): number {
    const traffic = this.traffic;
    if (state !== this.state) {
      traffic.clear();
      this.state = state;
      this.rev = -1;
    }
    let drawn = this.age;
    if (age !== this.wanted || this.models.version !== this.modelsVersion) {
      this.wanted = age;
      this.modelsVersion = this.models.version;
      drawn = this.models.resolveAge(age, VEHICLES);
      this.mesh.geometry = this.models.get(this.models.resolve(vehicleModel(drawn)));
    }
    if (drawn !== this.age || state.rev !== this.rev) {
      this.age = drawn;
      this.rev = state.rev;
      traffic.read(state, drawn);
    }
    if (on) traffic.update(state.citizens, dt, night);
    const count = on ? traffic.vehicles.length : 0;
    this.mesh.count = this.shade.count = count;
    this.mesh.visible = this.shade.visible = count > 0;
    if (count === 0) return 0;
    const m = this.mesh.instanceMatrix.array as Float32Array;
    const s = this.shade.instanceMatrix.array as Float32Array;
    const turn = Math.min(1, dt * 7);
    for (let i = 0; i < count; i++) {
      const v = traffic.vehicles[i]!;
      const target = Math.atan2(v.dx, v.dy);
      // A long vehicle swings round a little after its nose.
      if (this.who[i] !== v.id) { this.who[i] = v.id; this.yaw[i] = target; }
      let delta = target - this.yaw[i]!;
      delta -= Math.round(delta / (Math.PI * 2)) * Math.PI * 2;
      this.yaw[i]! += delta * turn;
      const size = Math.max(0.01, v.size);
      const cos = Math.cos(this.yaw[i]!) * size, sin = Math.sin(this.yaw[i]!) * size;
      const bob = v.speed > 0.05 ? Math.abs(Math.sin(time * 7 + v.id)) * 0.012 : 0;
      const o = i * 16;
      m[o] = cos; m[o + 1] = 0; m[o + 2] = -sin; m[o + 3] = 0;
      m[o + 4] = 0; m[o + 5] = size; m[o + 6] = 0; m[o + 7] = 0;
      m[o + 8] = sin; m[o + 9] = 0; m[o + 10] = cos; m[o + 11] = 0;
      m[o + 12] = v.x; m[o + 13] = 0.01 + bob; m[o + 14] = v.y; m[o + 15] = 1;
      const wide = 0.56, long = traffic.drive.length * 1.08;
      s[o] = cos * wide; s[o + 1] = 0; s[o + 2] = -sin * wide; s[o + 3] = 0;
      s[o + 4] = 0; s[o + 5] = 1; s[o + 6] = 0; s[o + 7] = 0;
      s[o + 8] = sin * long; s[o + 9] = 0; s[o + 10] = cos * long; s[o + 11] = 0;
      s[o + 12] = v.x; s[o + 13] = 0.012; s[o + 14] = v.y; s[o + 15] = 1;
    }
    uploadFirst(this.mesh.instanceMatrix, count, 16);
    uploadFirst(this.shade.instanceMatrix, count, 16);
    return count;
  }
}

// The styles of paths and the ways of driving are both listed by age.
if (DRIVES.length !== PATH_STYLES.length) throw new Error('every age needs a way of driving');
