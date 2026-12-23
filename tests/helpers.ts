// Small helpers the rules' tests share.

import { BASE_KIND, BUILDINGS, DAY_SECONDS, DAY_START, MAP_H, MAP_W, REQUESTS, REQUEST_STAY, type BuildingKind, type RequestKind, type Stored } from '../src/sim/defs';
import { leftBehind, upToDate } from '../src/sim/eras';
import { QUESTS } from '../src/sim/quests';
import { requestHave } from '../src/sim/requests';
import { learn } from '../src/sim/research';
import { recompute, stepEconomy } from '../src/sim/sim';
import { finishImprovement, insertBuilding, refreshCapacity, tileIndex, upgradeBuilding, type Building, type GameState, type Request } from '../src/sim/state';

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

/**
 * What a kind saved before there was a level for every age was first built as
 * (`cottage_3` was a cottage). What it became is in tests/levels.test.ts.
 */
export function firstOf(saved: string): BuildingKind {
  const first = saved.replace(/_[2-5]$/, '') as BuildingKind;
  return BASE_KIND[first] ?? (saved as BuildingKind);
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

/**
 * The coins a loaded village got for the orders of a save from before wishes:
 * what each would have gained over the worth of its goods (`worth`, a piece),
 * less the part of it a villager wishes for now.
 */
export function orderGain(orders: readonly (readonly [number, readonly [number, number, number, ...[string, number][]] | 0])[], state: GameState, worth: (kind: string) => number): number {
  let coins = 0;
  for (const [, order] of orders) {
    if (!order) continue;
    const [id, pays, , ...items] = order;
    const wish = state.requests.slots.find((s) => s.request?.id === id)?.request;
    const share = wish ? wish.need / items[0]![1] : 0;
    coins += Math.max(0, Math.round((pays - items.reduce((sum, [kind, count]) => sum + count * worth(kind), 0)) * (1 - share)));
  }
  return coins;
}

/** Has a villager of this home wish for something that is no goods: a place to sit, a path, a fish. Returns the wish's id. */
export function askFor(state: GameState, kind: RequestKind, home: Building, slot = 0, need = 1): number {
  const id = state.nextOrderId++;
  // Nobody has two wishes: a save would leave the second one out.
  const citizen = state.citizens.find((c) => c.home === home.id && !state.requests.slots.some((s) => s.request?.citizen === c.id))?.id ?? 0;
  const r: Request = state.requests.slots[slot]!.request = { id, kind, citizen, home: home.id, need, from: 0, target: 0, what: null, tech: null, until: state.time + REQUEST_STAY, coins: 50, xp: 5 };
  // What grew there before counts for nothing.
  if (REQUESTS[kind].ask.do === 'place') r.from = requestHave(state, r);
  return id;
}

/** Has the first villager (if there is one) wish for exactly this, in place of the wish in this slot. Returns the wish's id. */
export function ask(state: GameState, want: Stored, count: number, slot = 0, coins = 100): number {
  const { id: citizen = 0, home = 0 } = state.citizens.find((c) => !state.requests.slots.some((s) => s.request?.citizen === c.id)) ?? {};
  const kind = ({ food: 'supper', wood: 'repairs', stone: 'doorstep' } as const)[want];
  const id = state.nextOrderId++;
  state.requests.slots[slot]!.request = { id, kind, citizen, home, need: count, from: 0, target: 0, what: want, tech: null, until: state.time + REQUEST_STAY, coins, xp: 5 };
  return id;
}

/**
 * What only the player changes in a village, and not the time that goes by: goods brought, things built, bought, begun,
 * gathered (the building `id`) and granted.
 */
export function deeds(s: GameState, id = 0): string {
  const b = s.byId.get(id);
  return JSON.stringify([
    Object.values(s.works).map((w) => [w.step, w.brought]), s.restoring && [s.restoring.kind, s.restoring.brought], s.landmarks, s.research?.tech,
    s.buildings.length, s.buildings.filter((x) => x.improvement).length, s.owned.join(''), s.stats.filled, s.stats.caravans, s.stats.traded, s.waterside.caught, s.ships.slots.map(({ ship }) => ship?.id),
    b?.crop?.kind, b?.crop?.plantedAt, b?.batchStart, b?.assign,
  ]);
}

/** A village whose hall a test raised by hand: the goals of its ages count as paid. Else they pay in the first second of play, between two looks at the coins. */
export function agesPaid(state: GameState, era: number): void {
  for (const q of QUESTS) if (q.era !== undefined && q.era <= era && !state.goalsPaid.includes(q.id)) state.goalsPaid.push(q.id);
}
