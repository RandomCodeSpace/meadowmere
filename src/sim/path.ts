// A* pathfinding over the tile grid for villagers.

import { BUILDINGS, MAP_H, MAP_W } from './defs';
import { inBounds, tileIndex, type GameState } from './state';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function isRoad(state: GameState, x: number, y: number): boolean {
  if (!inBounds(x, y)) return false;
  const id = state.grid[tileIndex(x, y)];
  if (!id) return false;
  const b = state.byId.get(id);
  return !!b && BUILDINGS[b.kind].walkable === true;
}

export function isWalkable(state: GameState, x: number, y: number): boolean {
  if (!inBounds(x, y)) return false;
  const i = tileIndex(x, y);
  // A bridge or jetty over the water is walked on like a path.
  if (state.grid[i]) return isRoad(state, x, y);
  return !state.water[i];
}

const COST_ROAD = 1;
const COST_GRASS = 1.5;
const DIAGONAL = Math.SQRT2;

// Scratch buffers reused by every search. `stamp` marks which entries belong
// to the current search, so nothing needs clearing between searches.
const N = MAP_W * MAP_H;
const gScore = new Float32Array(N);
const cameFrom = new Int32Array(N);
const stamp = new Uint32Array(N);
const closed = new Uint32Array(N);
let generation = 0;

const heapF: number[] = [];
const heapI: number[] = [];

function heapPush(f: number, i: number): void {
  let n = heapF.length;
  heapF.push(f);
  heapI.push(i);
  while (n > 0) {
    const parent = (n - 1) >> 1;
    if (heapF[parent]! <= f) break;
    heapF[n] = heapF[parent]!;
    heapI[n] = heapI[parent]!;
    n = parent;
  }
  heapF[n] = f;
  heapI[n] = i;
}

function heapPop(): number {
  const top = heapI[0]!;
  const f = heapF.pop()!;
  const i = heapI.pop()!;
  const size = heapF.length;
  if (size > 0) {
    let n = 0;
    for (;;) {
      let child = n * 2 + 1;
      if (child >= size) break;
      if (child + 1 < size && heapF[child + 1]! < heapF[child]!) child++;
      if (heapF[child]! >= f) break;
      heapF[n] = heapF[child]!;
      heapI[n] = heapI[child]!;
      n = child;
    }
    heapF[n] = f;
    heapI[n] = i;
  }
  return top;
}

const NEIGHBOURS: readonly [number, number][] = [
  [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1],
];

/**
 * Shortest walk from (sx, sy) to any walkable tile touching `goal` (a tile
 * within one step of the rectangle). Returns the tiles to step through, not
 * including the start; an empty list means "already there"; null means no route.
 */
/** How many tiles a search may look at before giving up: about the whole map (2500 on the original 48×48). */
const MAX_EXPANSIONS = Math.ceil(MAP_W * MAP_H * 1.1);

export function findPath(state: GameState, sx: number, sy: number, goal: Rect, maxExpansions = MAX_EXPANSIONS): number[] | null {
  if (!inBounds(sx, sy)) return null;
  const gx0 = goal.x - 1;
  const gy0 = goal.y - 1;
  const gx1 = goal.x + goal.w;
  const gy1 = goal.y + goal.h;
  const atGoal = (x: number, y: number): boolean => x >= gx0 && x <= gx1 && y >= gy0 && y <= gy1;
  const estimate = (x: number, y: number): number => {
    const dx = Math.max(gx0 - x, 0, x - gx1);
    const dy = Math.max(gy0 - y, 0, y - gy1);
    return Math.max(dx, dy) + (DIAGONAL - 1) * Math.min(dx, dy);
  };

  if (atGoal(sx, sy)) return [];

  generation++;
  heapF.length = 0;
  heapI.length = 0;
  const start = tileIndex(sx, sy);
  gScore[start] = 0;
  stamp[start] = generation;
  cameFrom[start] = -1;
  heapPush(estimate(sx, sy), start);

  let expansions = 0;
  while (heapF.length > 0) {
    const current = heapPop();
    if (closed[current] === generation) continue;
    closed[current] = generation;
    const cx = current % MAP_W;
    const cy = (current / MAP_W) | 0;

    if (current !== start && atGoal(cx, cy)) {
      const path: number[] = [];
      for (let i = current; i !== start; i = cameFrom[i]!) path.push(i);
      path.reverse();
      return path;
    }
    if (++expansions > maxExpansions) return null;

    const g = gScore[current]!;
    for (const [dx, dy] of NEIGHBOURS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) continue;
      if (!isWalkable(state, nx, ny)) continue;
      // No cutting across the corner of a building or pond.
      if (dx !== 0 && dy !== 0 && (!isWalkable(state, cx + dx, cy) || !isWalkable(state, cx, cy + dy))) continue;
      const ni = tileIndex(nx, ny);
      if (closed[ni] === generation) continue;
      const step = (isRoad(state, nx, ny) ? COST_ROAD : COST_GRASS) * (dx !== 0 && dy !== 0 ? DIAGONAL : 1);
      const ng = g + step;
      if (stamp[ni] !== generation || ng < gScore[ni]!) {
        stamp[ni] = generation;
        gScore[ni] = ng;
        cameFrom[ni] = current;
        heapPush(ng + estimate(nx, ny), ni);
      }
    }
  }
  return null;
}
