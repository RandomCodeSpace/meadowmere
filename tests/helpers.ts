// Small helpers the rules' tests share.

import { BUILDINGS, DAY_SECONDS, DAY_START, MAP_H, MAP_W, type BuildingKind } from '../src/sim/defs';
import { leftBehind, upToDate } from '../src/sim/eras';
import { learn } from '../src/sim/research';
import { recompute, stepEconomy } from '../src/sim/sim';
import { finishImprovement, insertBuilding, refreshCapacity, tileIndex, upgradeBuilding, type Building, type GameState } from '../src/sim/state';

/** Lets play time pass, a second at a time, without villagers walking about. */
export function pass(state: GameState, seconds: number): void {
  for (let left = seconds; left > 0; left -= 1) stepEconomy(state, Math.min(1, left));
}

/** The game time of an hour (0 to 1) on day number `day` (a village starts on day 0, at DAY_START). */
export const timeAt = (day: number, hour: number): number => (day + hour - DAY_START) * DAY_SECONDS;

/** Improves a building and finishes the work at once. Returns the coins paid, or null when it could not be done. */
export function improve(state: GameState, id: number): number | null {
  const paid = upgradeBuilding(state, id);
  if (paid !== null) finishImprovement(state, state.byId.get(id)!);
  return paid;
}

/** Puts `kind` on the first free dry ground, whatever the rules for placing it say, and for nothing. */
export function put(state: GameState, kind: BuildingKind): Building {
  const { w, h } = BUILDINGS[kind];
  for (let y = 0; y <= MAP_H - h; y++) {
    for (let x = 0; x <= MAP_W - w; x++) {
      let free = true;
      for (let dy = 0; dy < h && free; dy++) {
        for (let dx = 0; dx < w && free; dx++) free = !state.grid[tileIndex(x + dx, y + dy)] && !state.water[tileIndex(x + dx, y + dy)];
      }
      if (free) return insertBuilding(state, kind, x, y);
    }
  }
  throw new Error(`no room for ${kind}`);
}

/** Builds, improves and learns, for nothing, all that raising the hall next asks for, so that nothing is left behind. */
export function catchUp(state: GameState): void {
  for (const tech of leftBehind(state).flatMap((g) => g.techs)) learn(state, tech);
  for (const { kind, count } of leftBehind(state).flatMap((g) => g.missing)) for (let i = 0; i < count; i++) put(state, kind);
  for (const id of leftBehind(state).flatMap((g) => g.behind)) {
    const b = state.byId.get(id)!;
    while (!upToDate(b.kind, state.era)) b.kind = BUILDINGS[b.kind].upgradeTo!;
  }
  refreshCapacity(state);
  recompute(state);
}
