// A village set up for life on the water, worked out with the game's own rules
// (so no positions are hard-coded): a town (every water building is open), all
// the land bought, a jetty, a boathouse
// and a duck house by the pond nearest the town hall, a fishing dock, a water
// mill and a weaver's hut on the river bank, and moments of the day with the
// weather each scene needs.

import { BUILDINGS, DAY_SECONDS, DAY_START, ERAS, MAP_H, MAP_W, type BuildingKind } from '../../src/sim/defs';
import {
  TOWNHALL_X, TOWNHALL_Y, buildingAt, insertBuilding, newGame, placementError, refreshCapacity, removeBuilding, tileIndex,
  townHall, xpForLevel,
  type GameState,
} from '../../src/sim/state';
import { lanternNight } from '../../src/sim/water';
import { weatherAt } from '../../src/sim/weather';

/** Clears what grew wild on a block, so a building can go there. */
function clearWild(state: GameState, x: number, y: number, w: number, h: number): void {
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const b = buildingAt(state, x + dx, y + dy);
      if (b && b.id < state.wildBelow) removeBuilding(state, b.id);
    }
  }
}

/**
 * The first place for `kind` nearest (cx, cy), clearing wild trees first,
 * within `reach` tiles; null when there is none.
 */
export function placeNear(state: GameState, kind: BuildingKind, cx: number, cy: number, reach = 10): { x: number; y: number } | null {
  const def = BUILDINGS[kind];
  const spots: { x: number; y: number; d: number }[] = [];
  for (let y = Math.floor(cy - reach); y <= cy + reach; y++) {
    for (let x = Math.floor(cx - reach); x <= cx + reach; x++) {
      if (x < 0 || y < 0 || x + def.w > MAP_W || y + def.h > MAP_H) continue;
      spots.push({ x, y, d: (x + def.w / 2 - cx) ** 2 + (y + def.h / 2 - cy) ** 2 });
    }
  }
  spots.sort((a, b) => a.d - b.d);
  for (const s of spots) {
    if (placementError(state, kind, s.x, s.y, true) === null) {
      insertBuilding(state, kind, s.x, s.y);
      return s;
    }
  }
  // Try again where wild trees stand, clearing them.
  for (const s of spots) {
    let wildOnly = true;
    for (let dy = 0; dy < def.h && wildOnly; dy++) {
      for (let dx = 0; dx < def.w; dx++) {
        const b = buildingAt(state, s.x + dx, s.y + dy);
        if (b && b.id >= state.wildBelow) wildOnly = false;
      }
    }
    if (!wildOnly) continue;
    const copy = { ...s };
    clearWild(state, copy.x, copy.y, def.w, def.h);
    if (placementError(state, kind, copy.x, copy.y, true) === null) {
      insertBuilding(state, kind, copy.x, copy.y);
      return copy;
    }
  }
  return null;
}

/** A jetty out over the pond nearest (cx, cy). */
function jettyNear(state: GameState, cx: number, cy: number): { x: number; y: number } | null {
  for (let reach = 2; reach < 14; reach++) {
    for (let y = Math.floor(cy - reach); y <= cy + reach; y++) {
      for (let x = Math.floor(cx - reach); x <= cx + reach; x++) {
        if (x < 0 || y < 0 || y + 2 >= MAP_H || x >= MAP_W) continue;
        if (placementError(state, 'jetty', x, y, true) === null) {
          insertBuilding(state, 'jetty', x, y);
          return { x, y };
        }
        // A wild tree on the shore end: clear it and try again.
        const shore = [y, y + 2].find((t) => !state.water[tileIndex(x, t)]);
        if (shore === undefined) continue;
        const b = buildingAt(state, x, shore);
        if (b && b.id < state.wildBelow) {
          removeBuilding(state, b.id);
          if (placementError(state, 'jetty', x, y, true) === null) {
            insertBuilding(state, 'jetty', x, y);
            return { x, y };
          }
        }
      }
    }
  }
  return null;
}

/** The middle of the pond nearest the town hall. */
export function pondNearHall(state: GameState): { x: number; y: number } {
  let best = { x: 0, y: 0 };
  let bestD = Infinity;
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W - 14; x++) {
      if (!state.water[tileIndex(x, y)]) continue;
      const d = (x - TOWNHALL_X) ** 2 + (y - TOWNHALL_Y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = { x, y };
      }
    }
  }
  return best;
}

export interface Waterside {
  state: GameState;
  pond: { x: number; y: number };
  river: { x: number; y: number };
  jetty: { x: number; y: number };
  mill: { x: number; y: number };
  boathouse: { x: number; y: number };
}

export function waterside(seed = 20261220): Waterside {
  const state = newGame(seed);
  // A town: the boathouse and the water mill open with it.
  townHall(state)!.kind = ERAS[2]!.hall;
  state.rev++;
  refreshCapacity(state);
  state.owned.fill(1);
  state.level = 10;
  state.xp = xpForLevel(10);
  state.coins = 20000;
  state.food = 200;
  // A town builds at the level of its age, which takes wood.
  state.wood = 100;
  const pond = pondNearHall(state);
  const jetty = jettyNear(state, pond.x, pond.y)!;
  const boathouse = placeNear(state, 'boathouse', pond.x + 1, pond.y + 2)!;
  placeNear(state, 'duck_house', pond.x - 2, pond.y);
  for (const k of [0, 1, 2]) placeNear(state, 'cottage', pond.x - 4 + k * 3, pond.y - 5);
  placeNear(state, 'lamp', pond.x, pond.y - 3);
  placeNear(state, 'lantern_post', pond.x + 3, pond.y - 2);
  placeNear(state, 'fish_pond', pond.x - 6, pond.y + 5);
  // The river bank, level with the town hall.
  const rx = MAP_W - 6;
  const ry = TOWNHALL_Y;
  const mill = placeNear(state, 'water_mill', rx, ry, 12)!;
  placeNear(state, 'fishing_dock', rx, ry + 5, 12);
  placeNear(state, 'basket_weaver', rx, ry - 5, 12);
  placeNear(state, 'boathouse', rx, ry + 10, 12);
  placeNear(state, 'lamp', mill.x - 1, mill.y + 2, 4);
  return { state, pond, river: { x: rx, y: ry }, jetty, mill, boathouse };
}

/**
 * A game time whose hour is `hour` (0 midnight to 1) and whose weather is
 * `weather`, after `from`; with `lanterns`, also a lantern night.
 */
export function momentWith(state: GameState, hour: number, weather: string, lanterns = false, from = 0): number {
  for (let day = Math.floor(from / DAY_SECONDS) + 1; day < 400; day++) {
    const time = (day + hour - DAY_START) * DAY_SECONDS;
    if (time < from) continue;
    const probe = { ...state, time, localClock: null } as GameState;
    if (weatherAt(probe) !== weather) continue;
    if (lanterns && !lanternNight(probe)) continue;
    return time;
  }
  throw new Error(`no ${weather} moment at ${hour}`);
}
