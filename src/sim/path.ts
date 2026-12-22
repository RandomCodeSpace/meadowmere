// A* pathfinding over the tile grid for villagers.

import { BUILDINGS, MAP_H, MAP_W, type BuildingKind } from './defs';
import { inBounds, tileIndex, type GameState } from './state';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What grows wild that somebody bound for a landmark finds a way between (see `throughWoods`). */
const WOODS: ReadonlySet<BuildingKind> = new Set<BuildingKind>(['tree_oak', 'tree_pine', 'tree_birch', 'tree_apple', 'bush', 'berry_bush']);

const COST_ROAD = 1;
const COST_GRASS = 1.5;
const COST_WOODS = 4;
const DIAGONAL = Math.SQRT2;
const DIAG_ROAD = COST_ROAD * DIAGONAL;
const DIAG_GRASS = COST_GRASS * DIAGONAL;

// Scratch buffers reused by every search. `stamp` marks which entries belong
// to the current search, so nothing needs clearing between searches.
const N = MAP_W * MAP_H;
const gScore = new Float32Array(N);
const cameFrom = new Int32Array(N);
const stamp = new Uint32Array(N);
const closed = new Uint32Array(N);
let generation = 0;

// Cached per-tile building walkability: 0 = empty, 1 = blocked building, 2 = walkable building (road/bridge/jetty), 3 = wild trees and bushes.
// Rebuilt only when the map or water revision changes, eliminating Map.get() lookups in A*.
const gridCache = new Uint8Array(N);
// 4-connected walkable component id per tile (0 = blocked, and wild woods, which only a walk to a landmark may cross). Because diagonal moves disallow corner cutting,
// 8-directional reachability equals 4-directional connectivity. Built lazily on the first search per revision.
const compCache = new Uint16Array(N);
const bfsQueue = new Int32Array(N);
const MAX_ROUTE_CACHE = 4096;
const routeCache = new Map<number, number[] | null>();
let cachedState: GameState | null = null;
let cachedRev = -1;
let cachedWaterRev = -1;
let compDirty = true;

function ensureGridCache(state: GameState): Uint8Array {
  if (state === cachedState && state.rev === cachedRev && state.waterRev === cachedWaterRev) return gridCache;
  cachedState = state;
  cachedRev = state.rev;
  cachedWaterRev = state.waterRev;
  compDirty = true;
  routeCache.clear();
  const grid = state.grid;
  const byId = state.byId;
  for (let i = 0; i < N; i++) {
    const id = grid[i]!;
    if (id) {
      const b = byId.get(id);
      gridCache[i] = b && BUILDINGS[b.kind].walkable === true ? 2 : b && b.id < state.wildBelow && WOODS.has(b.kind) ? 3 : 1;
    } else {
      gridCache[i] = 0;
    }
  }
  return gridCache;
}

function ensureComponents(state: GameState): Uint16Array {
  ensureGridCache(state);
  if (!compDirty) return compCache;
  compDirty = false;
  compCache.fill(0);
  const grid = gridCache;
  const water = state.water;
  let nextComp = 0;
  for (let i = 0; i < N; i++) {
    if (compCache[i] !== 0) continue;
    const c = grid[i]!;
    if (c === 1 || c === 3 || (c === 0 && water[i])) continue;
    const id = ++nextComp;
    compCache[i] = id;
    let head = 0;
    let tail = 0;
    bfsQueue[tail++] = i;
    while (head < tail) {
      const cur = bfsQueue[head++]!;
      const cx = cur % MAP_W;
      const cy = (cur / MAP_W) | 0;
      if (cx + 1 < MAP_W) {
        const ni = cur + 1;
        if (compCache[ni] === 0 && (grid[ni] === 2 || (grid[ni] === 0 && !water[ni]))) {
          compCache[ni] = id;
          bfsQueue[tail++] = ni;
        }
      }
      if (cx > 0) {
        const ni = cur - 1;
        if (compCache[ni] === 0 && (grid[ni] === 2 || (grid[ni] === 0 && !water[ni]))) {
          compCache[ni] = id;
          bfsQueue[tail++] = ni;
        }
      }
      if (cy + 1 < MAP_H) {
        const ni = cur + MAP_W;
        if (compCache[ni] === 0 && (grid[ni] === 2 || (grid[ni] === 0 && !water[ni]))) {
          compCache[ni] = id;
          bfsQueue[tail++] = ni;
        }
      }
      if (cy > 0) {
        const ni = cur - MAP_W;
        if (compCache[ni] === 0 && (grid[ni] === 2 || (grid[ni] === 0 && !water[ni]))) {
          compCache[ni] = id;
          bfsQueue[tail++] = ni;
        }
      }
    }
  }
  return compCache;
}

export function isRoad(state: GameState, x: number, y: number): boolean {
  if (!inBounds(x, y)) return false;
  return ensureGridCache(state)[tileIndex(x, y)] === 2;
}

export function isWalkable(state: GameState, x: number, y: number): boolean {
  if (!inBounds(x, y)) return false;
  const i = tileIndex(x, y);
  const c = ensureGridCache(state)[i]!;
  return c === 2 || (c === 0 && !state.water[i]);
}

/** Walkable, or between wild trees: for those who go out to a landmark. */
export function throughWoods(state: GameState, x: number, y: number): boolean {
  return isWalkable(state, x, y) || (inBounds(x, y) && ensureGridCache(state)[tileIndex(x, y)] === 3);
}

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

const NDX = [1, -1, 0, 0, 1, 1, -1, -1] as const;
const NDY = [0, 0, 1, -1, 1, -1, 1, -1] as const;

/**
 * Shortest walk from (sx, sy) to any walkable tile touching `goal` (a tile
 * within one step of the rectangle). Returns the tiles to step through, not
 * including the start; an empty list means "already there"; null means no route.
 * `woods`: it may lead between wild trees too, where that is much shorter.
 */
/** How many tiles a search may look at before giving up: about the whole map (2500 on the original 48×48). */
const MAX_EXPANSIONS = Math.ceil(MAP_W * MAP_H * 1.1);

export function findPath(state: GameState, sx: number, sy: number, goal: Rect, maxExpansions = MAX_EXPANSIONS, woods = false): number[] | null {
  if (!inBounds(sx, sy)) return null;
  const gx0 = goal.x - 1;
  const gy0 = goal.y - 1;
  const gx1 = goal.x + goal.w;
  const gy1 = goal.y + goal.h;

  if (sx >= gx0 && sx <= gx1 && sy >= gy0 && sy <= gy1) return [];

  const grid = ensureGridCache(state);
  const start = tileIndex(sx, sy);
  // Neither the remembered routes nor the components know of a way between wild trees: those rare walks are searched each time.
  const canCache = !woods && maxExpansions === MAX_EXPANSIONS && gx0 >= -1 && gy0 >= -1 && gx1 <= MAP_W && gy1 <= MAP_H;
  const cacheKey = canCache
    ? ((((gx0 + 1) * 100 + (gy0 + 1)) * 100 + (gx1 + 1)) * 100 + (gy1 + 1)) * N + start
    : -1;
  if (canCache) {
    const hit = routeCache.get(cacheKey);
    if (hit !== undefined) return hit ? hit.slice() : null;
  }

  // O(1) connected-component reject: if start cannot reach any walkable tile touching goal, skip A*.
  const clx0 = gx0 < 0 ? 0 : gx0;
  const cly0 = gy0 < 0 ? 0 : gy0;
  const clx1 = gx1 >= MAP_W ? MAP_W - 1 : gx1;
  const cly1 = gy1 >= MAP_H ? MAP_H - 1 : gy1;
  if (clx0 > clx1 || cly0 > cly1) {
    if (canCache && routeCache.size < MAX_ROUTE_CACHE) routeCache.set(cacheKey, null);
    return null;
  }
  const comp = woods ? compCache : ensureComponents(state);
  const sc = comp[start]!;
  let reachable = woods;
  if (woods) {
    // Searched below.
  } else if (sc !== 0) {
    outer: for (let y = cly0; y <= cly1; y++) {
      const row = y * MAP_W;
      for (let x = clx0; x <= clx1; x++) {
        if (comp[row + x] === sc) {
          reachable = true;
          break outer;
        }
      }
    }
  } else {
    const c0 = sx + 1 < MAP_W ? comp[start + 1]! : 0;
    const c1 = sx > 0 ? comp[start - 1]! : 0;
    const c2 = sy + 1 < MAP_H ? comp[start + MAP_W]! : 0;
    const c3 = sy > 0 ? comp[start - MAP_W]! : 0;
    if (c0 | c1 | c2 | c3) {
      outer2: for (let y = cly0; y <= cly1; y++) {
        const row = y * MAP_W;
        for (let x = clx0; x <= clx1; x++) {
          const g = comp[row + x]!;
          if (g !== 0 && (g === c0 || g === c1 || g === c2 || g === c3)) {
            reachable = true;
            break outer2;
          }
        }
      }
    }
  }
  if (!reachable) {
    if (canCache && routeCache.size < MAX_ROUTE_CACHE) routeCache.set(cacheKey, null);
    return null;
  }

  const water = state.water;
  generation++;
  heapF.length = 0;
  heapI.length = 0;
  gScore[start] = 0;
  stamp[start] = generation;
  cameFrom[start] = -1;
  {
    const dx = sx < gx0 ? gx0 - sx : sx > gx1 ? sx - gx1 : 0;
    const dy = sy < gy0 ? gy0 - sy : sy > gy1 ? sy - gy1 : 0;
    heapPush((dx > dy ? dx : dy) + (DIAGONAL - 1) * (dx < dy ? dx : dy), start);
  }

  let expansions = 0;
  while (heapF.length > 0) {
    const current = heapPop();
    if (closed[current] === generation) continue;
    closed[current] = generation;
    const cx = current % MAP_W;
    const cy = (current / MAP_W) | 0;

    if (current !== start && cx >= gx0 && cx <= gx1 && cy >= gy0 && cy <= gy1) {
      const path: number[] = [];
      for (let i = current; i !== start; i = cameFrom[i]!) path.push(i);
      path.reverse();
      if (canCache && routeCache.size < MAX_ROUTE_CACHE) routeCache.set(cacheKey, path.slice());
      return path;
    }
    if (++expansions > maxExpansions) {
      if (canCache && routeCache.size < MAX_ROUTE_CACHE) routeCache.set(cacheKey, null);
      return null;
    }

    const g = gScore[current]!;
    for (let dir = 0; dir < 8; dir++) {
      const dx = NDX[dir]!;
      const dy = NDY[dir]!;
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) continue;
      const ni = ny * MAP_W + nx;
      const cell = grid[ni]!;
      if (cell === 1 || (cell === 3 && !woods) || (cell === 0 && water[ni])) continue;
      // No cutting across the corner of a building or pond.
      if (dir >= 4) {
        const ai = cy * MAP_W + nx;
        const ac = grid[ai]!;
        if (ac === 1 || (ac === 3 && !woods) || (ac === 0 && water[ai])) continue;
        const bi = ny * MAP_W + cx;
        const bc = grid[bi]!;
        if (bc === 1 || (bc === 3 && !woods) || (bc === 0 && water[bi])) continue;
      }
      if (closed[ni] === generation) continue;
      const step = cell === 3 ? COST_WOODS : dir >= 4 ? (cell === 2 ? DIAG_ROAD : DIAG_GRASS) : (cell === 2 ? COST_ROAD : COST_GRASS);
      const ng = g + step;
      if (stamp[ni] !== generation || ng < gScore[ni]!) {
        stamp[ni] = generation;
        gScore[ni] = ng;
        cameFrom[ni] = current;
        const hx = nx < gx0 ? gx0 - nx : nx > gx1 ? nx - gx1 : 0;
        const hy = ny < gy0 ? gy0 - ny : ny > gy1 ? ny - gy1 : 0;
        heapPush(ng + (hx > hy ? hx : hy) + (DIAGONAL - 1) * (hx < hy ? hx : hy), ni);
      }
    }
  }
  if (canCache && routeCache.size < MAX_ROUTE_CACHE) routeCache.set(cacheKey, null);
  return null;
}
