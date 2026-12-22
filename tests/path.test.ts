// Pathfinding cache, connected-component reject, waterRev invalidation, and doorTile equivalence tests.

import { describe, expect, it } from 'vitest';
import { BUILDINGS, MAP_H, MAP_W } from '../src/sim/defs';
import { doorTile } from '../src/sim/citizens';
import { landmarkSites, wayOut } from '../src/sim/landmarks';
import { findPath, isWalkable, throughWoods, type Rect } from '../src/sim/path';
import { inBounds, newGame, tileIndex, type Building, type GameState } from '../src/sim/state';

const NDX = [1, -1, 0, 0, 1, 1, -1, -1] as const;
const NDY = [0, 0, 1, -1, 1, -1, 1, -1] as const;
const DIAGONAL = Math.SQRT2;
const MAX_EXPANSIONS = Math.ceil(MAP_W * MAP_H * 1.1);

/** Uncached reference A* mirroring the exact tie-breaking and corner-cutting rules of `findPath`. */
function referenceFindPath(state: GameState, sx: number, sy: number, goal: Rect, maxExpansions = MAX_EXPANSIONS): number[] | null {
  if (!inBounds(sx, sy)) return null;
  const gx0 = goal.x - 1;
  const gy0 = goal.y - 1;
  const gx1 = goal.x + goal.w;
  const gy1 = goal.y + goal.h;
  if (sx >= gx0 && sx <= gx1 && sy >= gy0 && sy <= gy1) return [];

  const cellAt = (i: number): number => {
    const id = state.grid[i]!;
    if (!id) return 0;
    const b = state.byId.get(id);
    return b && BUILDINGS[b.kind].walkable === true ? 2 : 1;
  };
  const N = MAP_W * MAP_H;
  const gScore = new Float32Array(N);
  const cameFrom = new Int32Array(N);
  const seen = new Uint8Array(N);
  const closed = new Uint8Array(N);
  const heapF: number[] = [];
  const heapI: number[] = [];
  const push = (f: number, i: number): void => {
    let n = heapF.length;
    heapF.push(f);
    heapI.push(i);
    while (n > 0) {
      const p = (n - 1) >> 1;
      if (heapF[p]! <= f) break;
      heapF[n] = heapF[p]!;
      heapI[n] = heapI[p]!;
      n = p;
    }
    heapF[n] = f;
    heapI[n] = i;
  };
  const pop = (): number => {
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
  };

  const start = tileIndex(sx, sy);
  gScore[start] = 0;
  seen[start] = 1;
  cameFrom[start] = -1;
  const sdx = sx < gx0 ? gx0 - sx : sx > gx1 ? sx - gx1 : 0;
  const sdy = sy < gy0 ? gy0 - sy : sy > gy1 ? sy - gy1 : 0;
  push((sdx > sdy ? sdx : sdy) + (DIAGONAL - 1) * (sdx < sdy ? sdx : sdy), start);

  let expansions = 0;
  while (heapF.length > 0) {
    const current = pop();
    if (closed[current]) continue;
    closed[current] = 1;
    const cx = current % MAP_W;
    const cy = (current / MAP_W) | 0;
    if (current !== start && cx >= gx0 && cx <= gx1 && cy >= gy0 && cy <= gy1) {
      const path: number[] = [];
      for (let i = current; i !== start; i = cameFrom[i]!) path.push(i);
      path.reverse();
      return path;
    }
    if (++expansions > maxExpansions) return null;
    const g = gScore[current]!;
    for (let dir = 0; dir < 8; dir++) {
      const nx = cx + NDX[dir]!;
      const ny = cy + NDY[dir]!;
      if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) continue;
      const ni = ny * MAP_W + nx;
      const cell = cellAt(ni);
      if (cell === 1 || (cell === 0 && state.water[ni])) continue;
      if (dir >= 4) {
        const ac = cellAt(cy * MAP_W + nx);
        if (ac === 1 || (ac === 0 && state.water[cy * MAP_W + nx])) continue;
        const bc = cellAt(ny * MAP_W + cx);
        if (bc === 1 || (bc === 0 && state.water[ny * MAP_W + cx])) continue;
      }
      if (closed[ni]) continue;
      const step = dir >= 4 ? (cell === 2 ? DIAGONAL : 1.5 * DIAGONAL) : (cell === 2 ? 1 : 1.5);
      const ng = g + step;
      if (!seen[ni] || ng < gScore[ni]!) {
        seen[ni] = 1;
        gScore[ni] = ng;
        cameFrom[ni] = current;
        const hx = nx < gx0 ? gx0 - nx : nx > gx1 ? nx - gx1 : 0;
        const hy = ny < gy0 ? gy0 - ny : ny > gy1 ? ny - gy1 : 0;
        push(ng + (hx > hy ? hx : hy) + (DIAGONAL - 1) * (hx < hy ? hx : hy), ni);
      }
    }
  }
  return null;
}

function referenceDoorTile(state: GameState, b: Building): number {
  const def = BUILDINGS[b.kind];
  const mid = Math.floor(def.w / 2);
  const tiles: [number, number][] = [];
  for (let i = 0; i < def.w; i++) tiles.push([b.x + ((mid + i) % def.w), b.y + def.h]);
  for (let j = def.h - 1; j >= 0; j--) tiles.push([b.x + def.w, b.y + j]);
  for (let i = 0; i < def.w; i++) tiles.push([b.x + i, b.y - 1]);
  for (let j = 0; j < def.h; j++) tiles.push([b.x - 1, b.y + j]);
  for (const [x, y] of tiles) if (isWalkable(state, x, y)) return tileIndex(x, y);
  return -1;
}

describe('pathfinding cache and connected components', () => {
  it('matches reference A* across reachable, walled-in, blocked-start and custom-limit queries', () => {
    const state = newGame(42);
    // Wall off an island around (30, 30) with water to create disconnected components.
    for (let x = 27; x <= 33; x++) {
      state.water[tileIndex(x, 27)] = 1;
      state.water[tileIndex(x, 33)] = 1;
    }
    for (let y = 27; y <= 33; y++) {
      state.water[tileIndex(27, y)] = 1;
      state.water[tileIndex(33, y)] = 1;
    }
    state.waterRev++;

    // Clear the island interior so it is walkable inside the ring.
    for (let y = 28; y <= 32; y++) {
      for (let x = 28; x <= 32; x++) {
        const i = tileIndex(x, y);
        state.water[i] = 0;
        state.grid[i] = 0;
      }
    }
    state.rev++;

    const goals: Rect[] = [
      { x: 29, y: 29, w: 2, h: 2 }, // inside island
      { x: 47, y: 47, w: 3, h: 3 }, // town hall
      { x: 0, y: 0, w: 1, h: 1 }, // map corner (gx0 = -1, gy0 = -1)
      { x: MAP_W - 1, y: MAP_H - 1, w: 1, h: 1 }, // far corner (gx1 = MAP_W)
    ];
    const starts: [number, number][] = [
      [28, 28], // inside island
      [27, 28], // blocked water tile bordering island AND outside
      [46, 48], // beside town hall
      [48, 48], // blocked tile inside town hall
      [20, 20],
      [60, 60],
    ];

    for (const [sx, sy] of starts) {
      for (const goal of goals) {
        const expected = referenceFindPath(state, sx, sy, goal);
        expect(findPath(state, sx, sy, goal)).toEqual(expected);
        // Repeat call hits the route cache and returns an independent copy.
        const second = findPath(state, sx, sy, goal);
        expect(second).toEqual(expected);
        if (second) {
          second.push(-999);
          expect(findPath(state, sx, sy, goal)).toEqual(expected);
        }
        // Custom maxExpansions bypasses the route cache and still matches reference.
        expect(findPath(state, sx, sy, goal, 12)).toEqual(referenceFindPath(state, sx, sy, goal, 12));
      }
    }
  });

  it('invalidates cached components and routes when state.waterRev changes', () => {
    const state = newGame(77);
    // Clear a clean dry corridor from (40, 40) to (46, 40).
    for (let y = 37; y <= 43; y++) {
      for (let x = 37; x <= 49; x++) {
        const i = tileIndex(x, y);
        state.grid[i] = 0;
        state.water[i] = 0;
      }
    }
    state.rev++;
    state.waterRev++;

    const goal: Rect = { x: 46, y: 40, w: 1, h: 1 };
    expect(findPath(state, 40, 40, goal)).not.toBeNull();

    // Flood a closed ring around the goal without changing state.rev — only waterRev changes.
    for (let x = 44; x <= 48; x++) {
      state.water[tileIndex(x, 38)] = 1;
      state.water[tileIndex(x, 42)] = 1;
    }
    for (let y = 38; y <= 42; y++) {
      state.water[tileIndex(44, y)] = 1;
      state.water[tileIndex(48, y)] = 1;
    }
    state.waterRev++;
    expect(findPath(state, 40, 40, goal)).toBeNull();

    // Drain one tile on the ring and bump waterRev again: path opens back up.
    state.water[tileIndex(44, 40)] = 0;
    state.waterRev++;
    const reopened = findPath(state, 40, 40, goal);
    expect(reopened).toEqual(referenceFindPath(state, 40, 40, goal));
    expect(reopened).not.toBeNull();
  });

  it('allocation-free doorTile matches the reference side order for every building in a village', () => {
    const state = newGame(101);
    for (const b of state.buildings) {
      expect(doorTile(state, b)).toBe(referenceDoorTile(state, b));
    }
  });
});

describe('a walk to a landmark, between wild trees', () => {
  it('and a walk of everyone else never take each other for the same', () => {
    let shut = 0;
    for (const seed of [101, 7, 42]) {
      // Whoever asks first, on one village or on another just like it.
      const [first, second] = [newGame(seed), newGame(seed)];
      const hall = first.buildings.find((b) => b.kind === 'townhall')!;
      for (const site of landmarkSites(first)) {
        const way = wayOut(site, (x, y) => throughWoods(first, x, y));
        const goal: Rect = { x: way % MAP_W, y: Math.floor(way / MAP_W), w: 1, h: 1 };
        const walk = (s: GameState, woods: boolean): number[] | null => findPath(s, hall.x, hall.y + 3, goal, undefined, woods);
        const plain = walk(first, false);
        const wild = walk(first, true);
        expect(walk(first, false)).toEqual(plain);
        expect(walk(second, true)).toEqual(wild);
        expect(walk(second, false)).toEqual(plain);
        // Nobody else walks through a tree, and whoever goes to a landmark finds a way at least as often.
        expect((plain ?? []).every((i) => isWalkable(first, i % MAP_W, Math.floor(i / MAP_W)))).toBe(true);
        if (plain) expect(wild).not.toBeNull();
        else if (wild) shut++;
      }
    }
    expect(shut).toBeGreaterThan(0);
  });
});
