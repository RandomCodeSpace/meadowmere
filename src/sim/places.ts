// Where in the village something wants the player, for the village map, and
// where a building that goes only in certain places can stand. Pure rules over
// the game state: nothing here is saved or changes anything.

import { BUILDINGS, MAP_H, MAP_W, NEED_ORDER, NEED_WEIGHTS, PLOT_COUNT, isKind, type BuildingKind, type NeedKind, type Stored } from './defs';
import { automated } from './hands';
import {
  buildingIndex, centreOf, cropStage, givesOf, landError, onWildLand, placementError, plotRect, produceReady, tileIndex, townHall, waitsForRoom, type Building, type GameState,
} from './state';
import { isGreatWork, placeOfWork } from './greatworks';
import { shipsOf } from './ships';
import { openSites, siteOf, siteSpot, type SiteKind } from './sites';
import { caravanHere, caravanStop, cartSpot, merchantHere, WAGON_H, WAGON_W } from './trade';

/** Homes happier than this keep quiet about what they miss. */
export const CONTENT = 60;
/** Things to collect closer together than this (tiles) are one place to go to. */
const CLUSTER = 7;

export type PlaceKind = 'ready' | 'stuck' | 'home' | 'caravan' | 'merchant' | 'chart' | 'landmark' | 'land';

export interface Place {
  /** Middle of the place, in tiles. */
  x: number;
  y: number;
  /** How many things there want the player. */
  count: number;
  /** The building to open there, when there is just one that matters. */
  building?: Building;
  /** The plot for sale. */
  plot?: number;
  /** What the home misses most. */
  need?: NeedKind;
  /** A landmark or a Great Work that goods can be brought to. */
  site?: SiteKind;
}

/** What an unhappy home misses most, or null for a home that is content (or misses nothing). */
export function missingNeed(home: Building): NeedKind | null {
  if (home.happiness >= CONTENT) return null;
  let worst: NeedKind | null = null;
  let worstGap = 0.01;
  for (const need of NEED_ORDER) {
    const gap = NEED_WEIGHTS[need] * (1 - home.needs[need]);
    if (gap > worstGap) {
      worstGap = gap;
      worst = need;
    }
  }
  return worst;
}

/** Where the village keeps its food, wood and stone: the barn that holds the most, or the town hall before there is one. */
export function storeKeeper(state: GameState): Building | undefined {
  let best: Building | undefined;
  for (const b of state.buildings) {
    if (!isKind(b.kind, 'barn') || b.construction || onWildLand(state, b)) continue;
    if (!best || BUILDINGS[b.kind].storage! > BUILDINGS[best.kind].storage!) best = b;
  }
  return best ?? townHall(state);
}

/** True when something the village has made cannot go in, because that part of the store is full. */
export const isStuck = (state: GameState, what: Stored): boolean => buildingIndex(state).producers.some((b) => givesOf(b) === what && waitsForRoom(state, b));

/** Gathers buildings standing close together into places, the biggest first. */
function gather(buildings: readonly Building[]): Place[] {
  const out: Place[] = [];
  for (const b of buildings) {
    const c = centreOf(b);
    const near = out.find((p) => Math.hypot(p.x - c.x, p.y - c.y) < CLUSTER);
    if (!near) {
      out.push({ x: c.x, y: c.y, count: 1 });
      continue;
    }
    near.x += (c.x - near.x) / (near.count + 1);
    near.y += (c.y - near.y) / (near.count + 1);
    near.count++;
  }
  return out.sort((a, b) => b.count - a.count);
}

/** Everything on the map that wants the player now, each kind with its most pressing place first. */
export function places(state: GameState): Record<PlaceKind, Place[]> {
  const ready: Building[] = [];
  const stuck: Building[] = [];
  const homes: { place: Place; happiness: number }[] = [];
  for (const b of state.buildings) {
    if (waitsForRoom(state, b)) stuck.push(b);
    // Buildings that look after themselves do not need the player.
    else if ((isKind(b.kind, 'field') ? cropStage(state, b) === 3 : produceReady(state, b)) && !automated(state, b)) ready.push(b);
    if (!BUILDINGS[b.kind].housing) continue;
    const need = missingNeed(b);
    if (need) homes.push({ place: { ...centreOf(b), count: 1, building: b, need }, happiness: b.happiness });
  }
  homes.sort((a, b) => a.happiness - b.happiness);

  const stop = caravanHere(state) ? caravanStop(state) : undefined;
  const cart = merchantHere(state) ? cartSpot(state) : null;
  const hall = townHall(state);
  const keeper = storeKeeper(state);
  const from = hall ? centreOf(hall) : { x: MAP_W / 2, y: MAP_H / 2 };
  const land: Place[] = [];
  for (let plot = 0; plot < PLOT_COUNT; plot++) {
    if (landError(state, plot) !== null) continue;
    const r = plotRect(plot);
    land.push({ x: r.x + r.w / 2, y: r.y + r.h / 2, count: 1, plot });
  }
  // The landmark and the Great Works that something can be brought to now.
  const sites = openSites(state).flatMap((kind): Place[] => {
    const at = siteOf(state, kind).why === null && siteSpot(state, kind);
    return at ? [{ ...at, count: 1, site: kind }] : [];
  });
  land.sort((a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y));
  return {
    ready: gather(ready),
    // One cause, one place: where the store is.
    stuck: stuck.length && keeper ? [{ ...centreOf(keeper), count: stuck.length, building: keeper }] : [],
    home: homes.map((h) => h.place),
    caravan: stop ? [{ ...centreOf(stop), count: 1 }] : [],
    merchant: cart ? [{ x: cart.x + WAGON_W / 2, y: cart.y + WAGON_H / 2, count: 1 }] : [],
    chart: shipsOf(state).flatMap((s) => (s.place ? [{ ...s.place, count: 1 }] : [])),
    landmark: sites,
    land,
  };
}

/** True for a building that goes only in its own region, or by or on the water or a path. */
export function isParticular(kind: BuildingKind): boolean {
  const def = BUILDINGS[kind];
  return !!(def.region || def.beside || def.onWater) || kind === 'canal';
}

/**
 * The middle of the ground nearest (x, y) where `kind` can stand, whatever it
 * costs, or null when the village has none. `near` narrows it: the nearest for
 * which it is true wins over all the others.
 */
export function groundFor(
  state: GameState, kind: BuildingKind, x: number, y: number, near: (x: number, y: number) => boolean = () => false,
): { x: number; y: number } | null {
  const def = BUILDINGS[kind];
  let best: { x: number; y: number } | null = null;
  let bestD = Infinity;
  for (let ty = 0; ty < MAP_H; ty++) {
    for (let tx = 0; tx < MAP_W; tx++) {
      const cx = tx + def.w / 2;
      const cy = ty + def.h / 2;
      const d = Math.hypot(cx - x, cy - y) - (near(cx, cy) ? 1000 : 0);
      if (d >= bestD || placementError(state, kind, tx, ty, true) !== null) continue;
      bestD = d;
      best = { x: cx, y: cy };
    }
  }
  return best;
}

/** How far round the best place `roomForWork` looks, in tiles. */
const ROOM_REACH = 4;

/** For a Great Work of the valley without a place: the middle of the ground nearest to the hall where it fits, and the tiles round there that it may stand on. Null when it has its place, or nowhere is room. */
export function roomForWork(state: GameState, kind: BuildingKind): { at: { x: number; y: number }; tiles: number[] } | null {
  const hall = townHall(state);
  if (!isGreatWork(kind) || placeOfWork(state, kind) || !hall) return null;
  const from = centreOf(hall);
  const at = groundFor(state, kind, from.x, from.y);
  if (!at) return null;
  const { w, h } = BUILDINGS[kind];
  const [cx, cy] = [Math.round(at.x - w / 2), Math.round(at.y - h / 2)];
  const tiles = new Set<number>();
  for (let y = cy - ROOM_REACH; y <= cy + ROOM_REACH; y++) {
    for (let x = cx - ROOM_REACH; x <= cx + ROOM_REACH; x++) {
      if (placementError(state, kind, x, y, true) !== null) continue;
      for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) tiles.add(tileIndex(x + dx, y + dy));
    }
  }
  return { at, tiles: [...tiles] };
}
