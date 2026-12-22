import {
  BASE_KIND, BEAUTY_TARGET, BUILDINGS, MAP_H, MAP_W, PLOT_COUNT,
  isKind, type BuildingDef, type BuildingKind, type Region,
} from '../../src/sim/defs';
import {
  atBuildLimit, centreOf, hasAdjacentWater, landError, onWildLand, placeBuilding, placementError, plotRect, plotsOwned, refundOf,
  regionAt, removeBuilding, tileIndex, tileOwned, townHall,
  type Building, type GameState,
  defNow,
} from '../../src/sim/state';
import { hasMaterials } from './catalog';

interface BuildingIndex {
  rev: number;
  homes: Building[];
  fields: Building[];
  pens: Building[];
  upgradables: Building[];
  wells: Building[];
  markets: Building[];
  pretty: Building[];
  kindCounts: Map<BuildingKind, number>;
  baseCounts: Map<BuildingKind, number>;
  playerKindCounts: Map<BuildingKind, number>;
  playerBaseCounts: Map<BuildingKind, number>;
}

const buildingIndices = new WeakMap<GameState, BuildingIndex>();

function getBuildingIndex(state: GameState): BuildingIndex {
  let idx = buildingIndices.get(state);
  if (idx && idx.rev === state.rev) return idx;
  const homes: Building[] = [];
  const fields: Building[] = [];
  const pens: Building[] = [];
  const upgradables: Building[] = [];
  const wells: Building[] = [];
  const markets: Building[] = [];
  const pretty: Building[] = [];
  const kindCounts = new Map<BuildingKind, number>();
  const baseCounts = new Map<BuildingKind, number>();
  const playerKindCounts = new Map<BuildingKind, number>();
  const playerBaseCounts = new Map<BuildingKind, number>();

  for (const b of state.buildings) {
    const def = BUILDINGS[b.kind];
    kindCounts.set(b.kind, (kindCounts.get(b.kind) ?? 0) + 1);
    const base = BASE_KIND[b.kind];
    baseCounts.set(base, (baseCounts.get(base) ?? 0) + 1);
    if (b.id >= state.wildBelow) {
      playerKindCounts.set(b.kind, (playerKindCounts.get(b.kind) ?? 0) + 1);
      playerBaseCounts.set(base, (playerBaseCounts.get(base) ?? 0) + 1);
    }
    if ((def.housing ?? 0) > 0) homes.push(b);
    if (isKind(b.kind, 'field')) fields.push(b);
    if (def.produce !== undefined) pens.push(b);
    if (def.upgradeTo !== undefined) upgradables.push(b);
    if ((def.waterRadius ?? 0) > 0) wells.push(b);
    if ((def.marketRadius ?? 0) > 0) markets.push(b);
    if ((def.beauty ?? 0) > 0) pretty.push(b);
  }
  idx = {
    rev: state.rev, homes, fields, pens, upgradables, wells, markets, pretty,
    kindCounts, baseCounts, playerKindCounts, playerBaseCounts,
  };
  buildingIndices.set(state, idx);
  return idx;
}

/** Counts buildings of exact `kind` in state (O(1) cached per state.rev). */
export function countKind(state: GameState, kind: BuildingKind): number {
  return getBuildingIndex(state).kindCounts.get(kind) ?? 0;
}

/** Counts player-placed buildings of exact `kind` (excludes initial wild trees/rocks). */
export function countPlayerKind(state: GameState, kind: BuildingKind): number {
  return getBuildingIndex(state).playerKindCounts.get(kind) ?? 0;
}

/** Counts buildings whose base kind (`BASE_KIND`) matches `base` (O(1) cached per state.rev). */
export function countBaseKind(state: GameState, base: BuildingKind): number {
  const b = BASE_KIND[base];
  return getBuildingIndex(state).baseCounts.get(b) ?? 0;
}

/** Counts player-placed buildings whose base kind matches `base` (excludes initial wild trees/rocks). */
export function countPlayerBaseKind(state: GameState, base: BuildingKind): number {
  const b = BASE_KIND[base];
  return getBuildingIndex(state).playerBaseCounts.get(b) ?? 0;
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

/** Lists all homes (any building with housing > 0). Cached per state.rev. */
export function getHomes(state: GameState): Building[] {
  return getBuildingIndex(state).homes;
}

/** Lists all fields. Cached per state.rev. */
export function getFields(state: GameState): Building[] {
  return getBuildingIndex(state).fields;
}

/** Lists all producer buildings (animal pens, etc.). Cached per state.rev. */
export function getPens(state: GameState): Building[] {
  return getBuildingIndex(state).pens;
}

/** Lists all buildings that currently have an `upgradeTo` target. Cached per state.rev. */
export function getUpgradables(state: GameState): Building[] {
  return getBuildingIndex(state).upgradables;
}

function homesNeeding(
  state: GameState,
  predicate: (h: Building) => boolean,
): Building[] {
  return getHomes(state).filter(predicate);
}

/** Key that changes whenever buildings OR owned plots change (buyPlot does not bump state.rev). */
export function layoutKey(state: GameState): string {
  return `${state.rev}:${plotsOwned(state)}`;
}

export interface TileBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

interface PlannerCache {
  key: string;
  bounds: TileBounds;
  ownedRegions: Set<Region>;
  noSpace: Set<BuildingKind>;
  freeDryShare: number | null;
  hasOwnedWater: boolean | null;
}

const caches = new WeakMap<GameState, PlannerCache>();

function getCache(state: GameState): PlannerCache {
  const key = layoutKey(state);
  let c = caches.get(state);
  if (!c || c.key !== key) {
    const ownedRegions = new Set<Region>();
    let minX = MAP_W;
    let maxX = -1;
    let minY = MAP_H;
    let maxY = -1;
    for (let plot = 0; plot < PLOT_COUNT; plot++) {
      if (!state.owned[plot]) continue;
      const r = plotRect(plot);
      ownedRegions.add(regionAt(r.x, r.y));
      ownedRegions.add(regionAt(r.x + r.w - 1, r.y));
      ownedRegions.add(regionAt(r.x, r.y + r.h - 1));
      ownedRegions.add(regionAt(r.x + r.w - 1, r.y + r.h - 1));
      if (r.x < minX) minX = r.x;
      if (r.y < minY) minY = r.y;
      if (r.x + r.w - 1 > maxX) maxX = r.x + r.w - 1;
      if (r.y + r.h - 1 > maxY) maxY = r.y + r.h - 1;
    }
    const bounds = maxX < minX
      ? { minX: 0, maxX: MAP_W - 1, minY: 0, maxY: MAP_H - 1 }
      : { minX, maxX, minY, maxY };
    c = {
      key,
      bounds,
      ownedRegions,
      noSpace: new Set(),
      freeDryShare: null,
      hasOwnedWater: null,
    };
    caches.set(state, c);
  }
  return c;
}

/** Exact tile bounding box of all currently owned plots. Scales to any map size. */
export function ownedTileBounds(state: GameState): TileBounds {
  return getCache(state).bounds;
}

/** Fraction of dry owned tiles that are currently empty (0..1). Cached per layoutKey. */
export function freeOwnedTileShare(state: GameState): number {
  const cache = getCache(state);
  if (cache.freeDryShare !== null) return cache.freeDryShare;
  const { minX, maxX, minY, maxY } = cache.bounds;
  let dry = 0;
  let free = 0;
  let water = false;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (!tileOwned(state, x, y)) continue;
      const idx = tileIndex(x, y);
      if (state.water[idx]) {
        water = true;
        continue;
      }
      dry++;
      if (!state.grid[idx]) free++;
    }
  }
  cache.hasOwnedWater = water;
  cache.freeDryShare = dry > 0 ? free / dry : 0;
  return cache.freeDryShare;
}

/** True when at least one owned tile is water (needed to place bridges or jetties). */
export function ownsWater(state: GameState): boolean {
  const cache = getCache(state);
  if (cache.hasOwnedWater === null) freeOwnedTileShare(state);
  return cache.hasOwnedWater ?? false;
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

/** Fast check for whether a land building footprint is owned, dry, and unoccupied. */
function isFreeLandFootprint(state: GameState, w: number, h: number, x: number, y: number): boolean {
  const water = state.water;
  const grid = state.grid;
  for (let dy = 0; dy < h; dy++) {
    const ty = y + dy;
    const row = ty * MAP_W;
    for (let dx = 0; dx < w; dx++) {
      const tx = x + dx;
      const i = row + tx;
      if (water[i] || grid[i] || !tileOwned(state, tx, ty)) return false;
    }
  }
  return true;
}

/**
 * Finds a valid placement spot for `kind`.
 * When `targetHomes` is non-empty and `radius` > 0, picks a tile that covers the
 * most target homes (tie-broken by proximity to `anchor`).
 * Otherwise spirals outward from `anchor` inside owned bounds for fast O(1) average placement.
 */
export function findPlacement(
  state: GameState,
  kind: BuildingKind,
  anchor: { x: number; y: number },
  targetHomes: Building[] = [],
  radius = 0,
  maxDist?: number,
  minRing = 0,
): { x: number; y: number } | null {
  const def = BUILDINGS[kind];
  if (def.onWater) return findWaterPlacement(state, kind, anchor);

  const cache = getCache(state);
  // A non-harbour region building can only sit inside its own region.
  if (def.region && !def.harbour && !cache.ownedRegions.has(def.region)) return null;

  const bounds = cache.bounds;
  const bx0 = bounds.minX;
  const bx1 = Math.min(MAP_W - def.w, bounds.maxX - def.w + 1);
  const by0 = bounds.minY;
  const by1 = Math.min(MAP_H - def.h, bounds.maxY - def.h + 1);
  if (bx0 > bx1 || by0 > by1) return null;

  // For plain land buildings with no canals on the map, `isFreeLandFootprint` already
  // guarantees `placementError(state, kind, x, y, true) === null`.
  const needFullCheck =
    kind === 'canal'
    || def.region !== undefined
    || def.beside !== undefined
    || state.canals.size > 0;

  const ax = Math.floor(anchor.x);
  const ay = Math.floor(anchor.y);

  // Fast outward ring search when we only need the nearest free tile to `anchor`.
  if (radius <= 0 || targetHomes.length === 0) {
    const limit = maxDist ?? Math.max(bx1 - bx0, by1 - by0, Math.abs(ax - bx0), Math.abs(ax - bx1), Math.abs(ay - by0), Math.abs(ay - by1));
    let best: { x: number; y: number } | null = null;
    let bestDist2 = Infinity;
    for (let r = minRing; r <= limit; r++) {
      // Once we found a valid tile in an inner ring, check at most one more ring for Euclidean tie-breaks.
      if (best && r * r > bestDist2) break;
      const yTop = ay - r;
      const yBot = ay + r;
      const xLeft = ax - r;
      const xRight = ax + r;
      const check = (x: number, y: number): void => {
        if (x < bx0 || x > bx1 || y < by0 || y > by1) return;
        if (!isFreeLandFootprint(state, def.w, def.h, x, y)) return;
        if (needFullCheck && placementError(state, kind, x, y, true) !== null) return;
        const dx = x + def.w / 2 - anchor.x;
        const dy = y + def.h / 2 - anchor.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestDist2) {
          bestDist2 = d2;
          best = { x, y };
        }
      };
      if (r === 0) {
        check(ax, ay);
      } else {
        for (let x = xLeft; x <= xRight; x++) {
          check(x, yTop);
          check(x, yBot);
        }
        for (let y = yTop + 1; y <= yBot - 1; y++) {
          check(xLeft, y);
          check(xRight, y);
        }
      }
    }
    return best;
  }

  // Coverage-maximizing search bounded by targetHomes + radius, clamped to owned bounds.
  let tx0 = MAP_W;
  let tx1 = -1;
  let ty0 = MAP_H;
  let ty1 = -1;
  const padR = Math.ceil(radius) + 2;
  for (const h of targetHomes) {
    const hd = BUILDINGS[h.kind];
    tx0 = Math.min(tx0, Math.floor(h.x + hd.w / 2 - padR));
    tx1 = Math.max(tx1, Math.ceil(h.x + hd.w / 2 + padR));
    ty0 = Math.min(ty0, Math.floor(h.y + hd.h / 2 - padR));
    ty1 = Math.max(ty1, Math.ceil(h.y + hd.h / 2 + padR));
  }
  const x0 = Math.max(bx0, maxDist !== undefined ? ax - maxDist : bx0, tx0);
  const x1 = Math.min(bx1, maxDist !== undefined ? ax + maxDist : bx1, tx1);
  const y0 = Math.max(by0, maxDist !== undefined ? ay - maxDist : by0, ty0);
  const y1 = Math.min(by1, maxDist !== undefined ? ay + maxDist : by1, ty1);

  let best: { x: number; y: number } | null = null;
  let bestScore = -Infinity;
  let bestCovered = 0;

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!isFreeLandFootprint(state, def.w, def.h, x, y)) continue;
      if (needFullCheck && placementError(state, kind, x, y, true) !== null) continue;
      const cx = x + def.w / 2;
      const cy = y + def.h / 2;
      const covered = countCovered(targetHomes, cx, cy, radius);
      if (covered === 0) continue;
      const dist = Math.hypot(cx - anchor.x, cy - anchor.y);
      const score = covered * 100 - dist;
      if (score > bestScore) {
        bestScore = score;
        best = { x, y };
        bestCovered = covered;
      }
    }
  }
  return bestCovered > 0 ? best : null;
}

/** Finds a valid placement for any `onWater` building (bridges, jetties, future docks) inside owned bounds. */
export function findWaterPlacement(
  state: GameState,
  kind: BuildingKind,
  anchor: { x: number; y: number },
): { x: number; y: number } | null {
  const def = BUILDINGS[kind];
  if (!def.onWater || !ownsWater(state)) return null;
  const bounds = ownedTileBounds(state);
  const x0 = bounds.minX;
  const x1 = Math.min(MAP_W - def.w, bounds.maxX - def.w + 1);
  const y0 = bounds.minY;
  const y1 = Math.min(MAP_H - def.h, bounds.maxY - def.h + 1);

  let best: { x: number; y: number } | null = null;
  let bestDist2 = Infinity;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      // Quick pre-check: at least one tile in the footprint must be water.
      let touchesWater = false;
      for (let dy = 0; dy < def.h && !touchesWater; dy++) {
        for (let dx = 0; dx < def.w; dx++) {
          if (state.water[tileIndex(x + dx, y + dy)]) {
            touchesWater = true;
            break;
          }
        }
      }
      if (!touchesWater) continue;
      if (placementError(state, kind, x, y, true) !== null) continue;
      const dx = x + def.w / 2 - anchor.x;
      const dy = y + def.h / 2 - anchor.y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDist2) {
        bestDist2 = d2;
        best = { x, y };
      }
    }
  }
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
): { x: number; y: number; effectiveBeauty: number; covered: number } | null {
  const beauty = def.beauty ?? 0;
  const radius = def.beautyRadius ?? 0;
  if (beauty <= 0 || radius <= 0 || targetHomes.length === 0) return null;
  if (def.onWater) {
    const spot = findWaterPlacement(state, def.kind, anchor);
    if (!spot) return null;
    const cx = spot.x + def.w / 2;
    const cy = spot.y + def.h / 2;
    const r2 = radius * radius;
    let eff = 0;
    let covered = 0;
    for (const h of targetHomes) {
      const hd = BUILDINGS[h.kind];
      const need = Math.max(0, BEAUTY_TARGET - h.needs.beauty * BEAUTY_TARGET);
      if (need <= 0.01) continue;
      const dx = h.x + hd.w / 2 - cx;
      const dy = h.y + hd.h / 2 - cy;
      if (dx * dx + dy * dy <= r2) {
        eff += Math.min(beauty, need);
        covered++;
      }
    }
    return eff > 0 ? { x: spot.x, y: spot.y, effectiveBeauty: eff, covered } : null;
  }

  const deficits = targetHomes
    .map((h) => {
      const hd = BUILDINGS[h.kind];
      return {
        cx: h.x + hd.w / 2,
        cy: h.y + hd.h / 2,
        need: Math.max(0, BEAUTY_TARGET - h.needs.beauty * BEAUTY_TARGET),
      };
    })
    .filter((h) => h.need > 0.01);
  if (deficits.length === 0) return null;

  const bounds = ownedTileBounds(state);
  let minX = MAP_W;
  let maxX = -1;
  let minY = MAP_H;
  let maxY = -1;
  const padR = Math.ceil(radius) + 1;
  for (const d of deficits) {
    minX = Math.min(minX, Math.floor(d.cx - padR));
    maxX = Math.max(maxX, Math.ceil(d.cx + padR));
    minY = Math.min(minY, Math.floor(d.cy - padR));
    maxY = Math.max(maxY, Math.ceil(d.cy + padR));
  }
  const x0 = Math.max(bounds.minX, minX);
  const x1 = Math.min(MAP_W - def.w, bounds.maxX - def.w + 1, maxX);
  const y0 = Math.max(bounds.minY, minY);
  const y1 = Math.min(MAP_H - def.h, bounds.maxY - def.h + 1, maxY);

  const r2 = radius * radius;
  let best: { x: number; y: number; effectiveBeauty: number; covered: number } | null = null;
  let bestScore = -Infinity;

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!isFreeLandFootprint(state, def.w, def.h, x, y)) continue;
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

/** Finds a valid tile to mark as a canal (touching water or another canal), nearest `target`. */
export function findCanalSpot(
  state: GameState,
  target: { x: number; y: number },
  preferWaterEdge = true,
): { x: number; y: number } | null {
  const bounds = ownedTileBounds(state);
  let best: { x: number; y: number } | null = null;
  let bestScore = Infinity;
  for (let y = bounds.minY; y <= bounds.maxY; y++) {
    for (let x = bounds.minX; x <= bounds.maxX; x++) {
      if (!tileOwned(state, x, y)) continue;
      const idx = tileIndex(x, y);
      if (state.water[idx] || state.grid[idx] || state.canals.has(idx)) continue;
      if (placementError(state, 'canal', x, y, true) !== null) continue;
      const dist = Math.hypot(x + 0.5 - target.x, y + 0.5 - target.y);
      const waterPenalty = preferWaterEdge && !hasAdjacentWater(state, x, y) ? 100 : 0;
      const score = waterPenalty + dist;
      if (score < bestScore) {
        bestScore = score;
        best = { x, y };
      }
    }
  }
  return best;
}

/** True when, since the last building or land purchase, the planner wanted to build something and found no room. */
export function outOfRoom(state: GameState): boolean {
  return getCache(state).noSpace.size > 0;
}

/** Attempts to place `kind` using `findPlacement`. Returns built building or null. */
export function tryBuild(
  state: GameState,
  kind: BuildingKind,
  anchor?: { x: number; y: number },
  targetHomes: Building[] = [],
  radius = 0,
): Building | null {
  if (kind === 'canal') return null;
  const def = defNow(state, kind);
  if (state.level < def.level || state.era < (def.era ?? 0) || state.coins < def.cost) return null;
  if (atBuildLimit(state, kind)) return null;
  if (!hasMaterials(state, def)) return null;
  // Wait for the current project before deciding to order another of its kind.
  if (def.buildSeconds && state.sites.some((b) => b.construction && isKind(b.construction.kind, BASE_KIND[kind]))) return null;
  const cache = getCache(state);
  if (cache.noSpace.has(kind)) return null;
  const center = anchor ?? centroid(state, getHomes(state));
  let pos = findPlacement(state, kind, center, targetHomes, radius, 14);
  if (!pos) pos = findPlacement(state, kind, center, targetHomes, radius, undefined, radius <= 0 || targetHomes.length === 0 ? 15 : 0);
  if (!pos) {
    // A region building with no spot yet means the player has not reached or cleared that region, not that the valley is full.
    if (!def.region) cache.noSpace.add(kind);
    return null;
  }
  return placeBuilding(state, kind, pos.x, pos.y);
}

/** Tries to place a home where existing water/market/beauty already cover it when possible. */
export function tryBuildHome(state: GameState, home: BuildingDef, preferServices: boolean): Building | null {
  const def = defNow(state, home.kind);
  if (state.level < def.level || state.era < (def.era ?? 0) || state.coins < def.cost) return null;
  if (atBuildLimit(state, def.kind)) return null;
  const hall = townHall(state);
  const anchor = centroid(state, hall ? [hall, ...getHomes(state)] : getHomes(state));

  if (!preferServices) {
    return tryBuild(state, def.kind, anchor);
  }

  const idx = getBuildingIndex(state);
  const wells = idx.wells;
  const markets = idx.markets;
  const pretty = idx.pretty;

  if (wells.length === 0 && markets.length === 0 && pretty.length === 0) {
    return tryBuild(state, def.kind, anchor);
  }
  const cache = getCache(state);
  if (cache.noSpace.has(def.kind)) return null;

  const bounds = cache.bounds;
  const ax = Math.floor(anchor.x);
  const ay = Math.floor(anchor.y);
  const x0 = Math.max(bounds.minX, ax - 14);
  const x1 = Math.min(MAP_W - def.w, bounds.maxX - def.w + 1, ax + 14);
  const y0 = Math.max(bounds.minY, ay - 14);
  const y1 = Math.min(MAP_H - def.h, bounds.maxY - def.h + 1, ay + 14);

  // Filter pretty buildings (many of which are distant wild trees) to those that can reach [x0..x1, y0..y1].
  const nearbyPretty: Array<{ cx: number; cy: number; r2: number; beauty: number }> = [];
  for (const p of pretty) {
    const pd = BUILDINGS[p.kind];
    const r = pd.beautyRadius!;
    const pcx = p.x + pd.w / 2;
    const pcy = p.y + pd.h / 2;
    if (pcx + r < x0 || pcx - r > x1 + def.w || pcy + r < y0 || pcy - r > y1 + def.h) continue;
    nearbyPretty.push({ cx: pcx, cy: pcy, r2: r * r, beauty: pd.beauty! });
  }

  let best: { x: number; y: number } | null = null;
  let bestScore = -Infinity;

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!isFreeLandFootprint(state, def.w, def.h, x, y)) continue;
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
      for (const p of nearbyPretty) {
        const dx = p.cx - cx;
        const dy = p.cy - cy;
        if (dx * dx + dy * dy <= p.r2) beauty += p.beauty;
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

/**
 * Picks the best adjacent unowned plot to buy: nearest `anchor`, optionally
 * preferring a plot that contains water (for bridges/jetties) and breaking ties
 * toward plots with more dry buildable tiles.
 */
export function choosePlotToBuy(
  state: GameState,
  anchor: { x: number; y: number },
  preferWater = false,
): number {
  let best = -1;
  let bestScore = -Infinity;
  for (let plot = 0; plot < PLOT_COUNT; plot++) {
    if (landError(state, plot) !== null) continue;
    const r = plotRect(plot);
    const dist = Math.hypot(r.x + r.w / 2 - anchor.x, r.y + r.h / 2 - anchor.y);
    let waterTiles = 0;
    let dryTiles = 0;
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (state.water[tileIndex(x, y)]) waterTiles++;
        else dryTiles++;
      }
    }
    const dryShare = dryTiles / Math.max(1, dryTiles + waterTiles);
    let score = -dist + dryShare * 4;
    if (preferWater && waterTiles > 0 && dryTiles > 0) score += 25;
    if (score > bestScore) {
      bestScore = score;
      best = plot;
    }
  }
  return best;
}

/** Clears one wild tree or rock on OWNED land closest to `anchor` to make space. */
export function clearOwnedWildNear(
  state: GameState,
  wildIds: Set<number>,
  anchor: { x: number; y: number },
): number | null {
  let target: Building | null = null;
  let bestDist2 = Infinity;
  for (const b of state.buildings) {
    if (!wildIds.has(b.id) || BUILDINGS[b.kind].removable === false || onWildLand(state, b)) continue;
    const c = centreOf(b);
    const dx = c.x - anchor.x;
    const dy = c.y - anchor.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestDist2) {
      bestDist2 = d2;
      target = b;
    }
  }
  if (!target) return null;
  wildIds.delete(target.id);
  return removeBuilding(state, target.id)?.coins ?? null;
}

/** Removes one wild removable building on owned land furthest from the town centre. */
export function removeWildBuilding(state: GameState, wildIds: Set<number>): number | null {
  const hall = townHall(state);
  const cx = hall ? centreOf(hall).x : MAP_W / 2;
  const cy = hall ? centreOf(hall).y : MAP_H / 2;
  let target: Building | null = null;
  let bestDist = -1;
  for (const b of state.buildings) {
    const def = BUILDINGS[b.kind];
    if (!wildIds.has(b.id) || def.removable === false || onWildLand(state, b)) continue;
    const c = centreOf(b);
    const d = Math.hypot(c.x - cx, c.y - cy);
    if (d > bestDist) {
      bestDist = d;
      target = b;
    }
  }
  if (!target) return null;
  wildIds.delete(target.id);
  return removeBuilding(state, target.id)?.coins ?? null;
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
    const refund = refundOf(state, b).coins;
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
