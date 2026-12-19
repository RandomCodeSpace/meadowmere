import { BEAUTY_TARGET, BUILDINGS, MAP_H, MAP_W, type BuildingDef, type BuildingKind } from '../../src/sim/defs';
import {
  centreOf, placeBuilding, placementError, refundOf, removeBuilding, townHall,
  type Building, type GameState,
} from '../../src/sim/state';

/** Counts buildings of each kind in state. */
export function countKind(state: GameState, kind: BuildingKind): number {
  let n = 0;
  for (const b of state.buildings) if (b.kind === kind) n++;
  return n;
}

/** Returns centroid of a list of buildings, or the town hall / map centre. */
export function centroid(state: GameState, list: Building[]): { x: number; y: number } {
  if (list.length > 0) {
    let sx = 0;
    let sy = 0;
    for (const b of list) {
      const c = centreOf(b);
      sx += c.x;
      sy += c.y;
    }
    return { x: sx / list.length, y: sy / list.length };
  }
  const hall = townHall(state);
  if (hall) return centreOf(hall);
  return { x: MAP_W / 2, y: MAP_H / 2 };
}

/** Lists all homes (any building with housing > 0). */
export function getHomes(state: GameState): Building[] {
  return state.buildings.filter((b) => (BUILDINGS[b.kind].housing ?? 0) > 0);
}

/** Lists all fields. */
export function getFields(state: GameState): Building[] {
  return state.buildings.filter((b) => b.kind === 'field');
}

function homesNeeding(
  state: GameState,
  predicate: (h: Building) => boolean,
): Building[] {
  return getHomes(state).filter(predicate);
}

function countCovered(
  homes: Building[],
  cx: number,
  cy: number,
  radius: number,
): number {
  const r2 = radius * radius;
  let n = 0;
  for (const h of homes) {
    const def = BUILDINGS[h.kind];
    const dx = h.x + def.w / 2 - cx;
    const dy = h.y + def.h / 2 - cy;
    if (dx * dx + dy * dy <= r2) n++;
  }
  return n;
}

/**
 * Finds a valid placement spot for `kind`.
 * When `targetHomes` is non-empty and `radius` > 0, picks a tile that covers the
 * most target homes (tie-broken by proximity to `anchor`).
 * Otherwise picks the valid tile closest to `anchor`.
 */
export function findPlacement(
  state: GameState,
  kind: BuildingKind,
  anchor: { x: number; y: number },
  targetHomes: Building[] = [],
  radius = 0,
  maxDist = 20,
): { x: number; y: number } | null {
  const def = BUILDINGS[kind];
  const ax = Math.floor(anchor.x);
  const ay = Math.floor(anchor.y);

  let best: { x: number; y: number } | null = null;
  let bestScore = -Infinity;
  let bestCovered = 0;

  const x0 = Math.max(0, ax - maxDist);
  const x1 = Math.min(MAP_W - def.w, ax + maxDist);
  const y0 = Math.max(0, ay - maxDist);
  const y1 = Math.min(MAP_H - def.h, ay + maxDist);

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (placementError(state, kind, x, y) !== null) continue;
      const cx = x + def.w / 2;
      const cy = y + def.h / 2;
      const dist = Math.hypot(cx - anchor.x, cy - anchor.y);
      const covered = radius > 0 && targetHomes.length > 0 ? countCovered(targetHomes, cx, cy, radius) : 0;
      const score = covered * 100 - dist;
      if (score > bestScore) {
        bestScore = score;
        best = { x, y };
        bestCovered = covered;
      }
    }
  }
  if (radius > 0 && targetHomes.length > 0 && bestCovered === 0) return null;
  return best;
}

/**
 * Finds the placement for a beauty provider that delivers the most effective
 * beauty points across `targetHomes` (each home capped at `BEAUTY_TARGET`).
 */
export function findBestBeautyPlacement(
  state: GameState,
  def: BuildingDef,
  targetHomes: Building[],
  anchor: { x: number; y: number },
  maxDist = 14,
): { x: number; y: number; effectiveBeauty: number; covered: number } | null {
  const beauty = def.beauty ?? 0;
  const radius = def.beautyRadius ?? 0;
  if (beauty <= 0 || radius <= 0 || targetHomes.length === 0) return null;
  const r2 = radius * radius;
  const ax = Math.floor(anchor.x);
  const ay = Math.floor(anchor.y);

  const deficits = targetHomes.map((h) => {
    const hd = BUILDINGS[h.kind];
    return {
      cx: h.x + hd.w / 2,
      cy: h.y + hd.h / 2,
      need: Math.max(0, BEAUTY_TARGET - h.needs.beauty * BEAUTY_TARGET),
    };
  }).filter((h) => h.need > 0.01);
  if (deficits.length === 0) return null;

  let best: { x: number; y: number; effectiveBeauty: number; covered: number } | null = null;
  let bestScore = -Infinity;

  const x0 = Math.max(0, ax - maxDist);
  const x1 = Math.min(MAP_W - def.w, ax + maxDist);
  const y0 = Math.max(0, ay - maxDist);
  const y1 = Math.min(MAP_H - def.h, ay + maxDist);

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (placementError(state, def.kind, x, y) !== null) continue;
      const cx = x + def.w / 2;
      const cy = y + def.h / 2;
      let eff = 0;
      let covered = 0;
      for (const h of deficits) {
        const dx = h.cx - cx;
        const dy = h.cy - cy;
        if (dx * dx + dy * dy <= r2) {
          eff += Math.min(beauty, h.need);
          covered++;
        }
      }
      if (eff <= 0) continue;
      const dist = Math.hypot(cx - anchor.x, cy - anchor.y);
      const score = eff * 100 - dist;
      if (score > bestScore) {
        bestScore = score;
        best = { x, y, effectiveBeauty: eff, covered };
      }
    }
  }
  return best;
}

const noSpaceAtRev = new Map<BuildingKind, number>();
const noSpaceState = { ref: null as GameState | null };

/** True when, since the last thing was built or cleared, the planner wanted to build something and found no room. */
export function outOfRoom(state: GameState): boolean {
  if (noSpaceState.ref !== state) return false;
  for (const rev of noSpaceAtRev.values()) if (rev === state.rev) return true;
  return false;
}

/** Attempts to place `kind` using `findPlacement`. Returns built building or null. */
export function tryBuild(
  state: GameState,
  kind: BuildingKind,
  anchor?: { x: number; y: number },
  targetHomes: Building[] = [],
  radius = 0,
): Building | null {
  const def = BUILDINGS[kind];
  if (state.level < def.level || state.coins < def.cost) return null;
  if (noSpaceState.ref !== state) {
    noSpaceState.ref = state;
    noSpaceAtRev.clear();
  }
  if (noSpaceAtRev.get(kind) === state.rev) return null;
  const center = anchor ?? centroid(state, getHomes(state));
  let pos = findPlacement(state, kind, center, targetHomes, radius, 12);
  if (!pos) pos = findPlacement(state, kind, center, targetHomes, radius, 20);
  if (!pos) {
    noSpaceAtRev.set(kind, state.rev);
    return null;
  }
  return placeBuilding(state, kind, pos.x, pos.y);
}

/** Tries to place a home where existing water/market/beauty already cover it when possible. */
export function tryBuildHome(state: GameState, def: BuildingDef, preferServices: boolean): Building | null {
  if (state.level < def.level || state.coins < def.cost) return null;
  const hall = townHall(state);
  const anchor = centroid(state, hall ? [hall, ...getHomes(state)] : getHomes(state));

  if (!preferServices) {
    return tryBuild(state, def.kind, anchor);
  }

  const wells = state.buildings.filter((b) => (BUILDINGS[b.kind].waterRadius ?? 0) > 0);
  const markets = state.buildings.filter((b) => (BUILDINGS[b.kind].marketRadius ?? 0) > 0);
  const pretty = state.buildings.filter((b) => (BUILDINGS[b.kind].beauty ?? 0) > 0);

  const ax = Math.floor(anchor.x);
  const ay = Math.floor(anchor.y);
  let best: { x: number; y: number } | null = null;
  let bestScore = -Infinity;
  const hasServices = wells.length > 0 || markets.length > 0 || pretty.length > 0;
  if (!hasServices) return tryBuild(state, def.kind, anchor);
  if (noSpaceState.ref !== state) {
    noSpaceState.ref = state;
    noSpaceAtRev.clear();
  }
  if (noSpaceAtRev.get(def.kind) === state.rev) return null;

  for (let y = Math.max(0, ay - 12); y <= Math.min(MAP_H - def.h, ay + 12); y++) {
    for (let x = Math.max(0, ax - 12); x <= Math.min(MAP_W - def.w, ax + 12); x++) {
      if (placementError(state, def.kind, x, y) !== null) continue;
      const cx = x + def.w / 2;
      const cy = y + def.h / 2;
      let score = -Math.hypot(cx - anchor.x, cy - anchor.y) * 0.5;
      if (wells.some((w) => {
        const wd = BUILDINGS[w.kind];
        const dx = w.x + wd.w / 2 - cx;
        const dy = w.y + wd.h / 2 - cy;
        const r = wd.waterRadius!;
        return dx * dx + dy * dy <= r * r;
      })) {
        score += 40;
      }
      if (markets.some((m) => {
        const md = BUILDINGS[m.kind];
        const dx = m.x + md.w / 2 - cx;
        const dy = m.y + md.h / 2 - cy;
        const r = md.marketRadius!;
        return dx * dx + dy * dy <= r * r;
      })) {
        score += 30;
      }
      let beauty = 0;
      for (const p of pretty) {
        const pd = BUILDINGS[p.kind];
        const dx = p.x + pd.w / 2 - cx;
        const dy = p.y + pd.h / 2 - cy;
        const r = pd.beautyRadius!;
        if (dx * dx + dy * dy <= r * r) beauty += pd.beauty!;
      }
      score += Math.min(beauty, BEAUTY_TARGET) * 4;
      if (score > bestScore) {
        bestScore = score;
        best = { x, y };
      }
    }
  }
  if (!best) return tryBuild(state, def.kind, anchor);
  return placeBuilding(state, def.kind, best.x, best.y);
}

/** Finds homes missing water, market, or full beauty. */
export function findUnhappyHomes(state: GameState): {
  noWater: Building[];
  noMarket: Building[];
  lowBeauty: Building[];
} {
  return {
    noWater: homesNeeding(state, (h) => h.needs.water < 1),
    noMarket: homesNeeding(state, (h) => h.needs.market < 1),
    lowBeauty: homesNeeding(state, (h) => h.needs.beauty < 0.99),
  };
}

/** Removes one wild removable building (from initial map generation) furthest from the town centre. */
export function removeWildBuilding(state: GameState, wildIds: Set<number>): number | null {
  const hall = townHall(state);
  const cx = hall ? centreOf(hall).x : MAP_W / 2;
  const cy = hall ? centreOf(hall).y : MAP_H / 2;
  let target: Building | null = null;
  let bestDist = -1;
  for (const b of state.buildings) {
    const def = BUILDINGS[b.kind];
    if (!wildIds.has(b.id) || def.removable === false) continue;
    const c = centreOf(b);
    const d = Math.hypot(c.x - cx, c.y - cy);
    if (d > bestDist) {
      bestDist = d;
      target = b;
    }
  }
  if (!target) return null;
  wildIds.delete(target.id);
  return removeBuilding(state, target.id);
}

/** Total refund available from player-placed removable buildings vs initial wild buildings. */
export function removableRefunds(state: GameState, wildIds: Set<number>): {
  playerRefund: number;
  wildCount: number;
  wildRefund: number;
} {
  let playerRefund = 0;
  let wildCount = 0;
  let wildRefund = 0;
  for (const b of state.buildings) {
    const def = BUILDINGS[b.kind];
    if (def.removable === false) continue;
    const refund = refundOf(state, b);
    if (wildIds.has(b.id)) {
      wildCount++;
      wildRefund += refund;
    } else {
      playerRefund += refund;
    }
  }
  return { playerRefund, wildCount, wildRefund };
}

/** Returns ids of removable buildings spawned by newGame (wild trees and rocks). */
export function initialWildIds(state: GameState): Set<number> {
  const ids = new Set<number>();
  for (const b of state.buildings) {
    if (BUILDINGS[b.kind].removable !== false) ids.add(b.id);
  }
  return ids;
}
