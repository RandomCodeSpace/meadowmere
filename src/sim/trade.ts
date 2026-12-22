// Trading: the order board at the town hall, the caravans and the travelling merchant.

import {
  BUILDINGS, CARAVAN_FIRST, CARAVAN_MAX_GAP, CARAVAN_MAX_SHARE, CARAVAN_MIN_GAP, CARAVAN_PREMIUM_MAX, CARAVAN_PREMIUM_MIN,
  CARAVAN_STAY, CARAVAN_VALUE, CARAVAN_XP_SCALE, MERCHANT_DEALS, MERCHANT_FIRST_MAX, MERCHANT_FIRST_MIN, MERCHANT_MAX_GAP,
  MERCHANT_MIN_GAP, MERCHANT_RATE, MERCHANT_STAY, ORDER_DISCARD_SECONDS, ORDER_EXTRA_SLOT_LEVEL,
  ORDER_MAX_SHARE, ORDER_PREMIUM_MAX, ORDER_PREMIUM_MIN, ORDER_REFILL_SECONDS, ORDER_SLOTS, ORDER_VALUE_BASE,
  ORDER_VALUE_PER_LEVEL, ORDER_VALUE_SPREAD, ORDER_XP_PER_VALUE, STORES, VALUE, type Stored,
} from './defs';
import { payMore, timeShare } from './research';
import {
  addXp, buildingIndex, fits, inBounds, onWildLand, random, tileIndex, townHall,
  type Building, type GameState, type MerchantDeal, type Order,
} from './state';

/** True when the village makes this resource: it always grows food; wood and stone need a building of the player's. */
export function makes(state: GameState, what: Stored): boolean {
  return what === 'food' || buildingIndex(state).materialProducers.some((b) => BUILDINGS[b.kind].produce?.gives === what && !onWildLand(state, b));
}

/** Orders on the board at once for a player of this level. */
export function orderSlotCount(level: number): number {
  return ORDER_SLOTS + (level >= ORDER_EXTRA_SLOT_LEVEL ? 1 : 0);
}

/** What an order asks for is worth about this much. */
export function orderValue(level: number): number {
  return ORDER_VALUE_BASE + ORDER_VALUE_PER_LEVEL * level;
}

// ---- The order board ---------------------------------------------------------

/** An order for one resource the village makes, worth about `budget`, and no more than `share` of the store. */
function orderFor(state: GameState, budget: number, share: number, premium: readonly [number, number], xpScale: number): Order {
  const pool = STORES.filter((what) => makes(state, what));
  const want = pool[Math.floor(random(state) * pool.length)]!;
  const count = Math.max(1, Math.min(Math.round(budget / VALUE[want]), Math.floor(state.storage * share)));
  const value = count * VALUE[want];
  return {
    id: state.nextOrderId++,
    want,
    count,
    coins: Math.round(value * (premium[0] + (premium[1] - premium[0]) * random(state)) * (1 + payMore(state, 'orders'))),
    xp: Math.max(1, Math.round(value * ORDER_XP_PER_VALUE * xpScale)),
  };
}

/** A new order for the board, drawn from the game's random generator. */
export function makeOrder(state: GameState): Order {
  const budget = orderValue(state.level) * (1 - ORDER_VALUE_SPREAD + 2 * ORDER_VALUE_SPREAD * random(state));
  return orderFor(state, budget, ORDER_MAX_SHARE, [ORDER_PREMIUM_MIN, ORDER_PREMIUM_MAX], 1);
}

/** The order with this id, if it is on the board or with the caravan at the stop. */
export function findOrder(state: GameState, id: number): Order | null {
  for (const slot of state.orders) if (slot.order?.id === id) return slot.order;
  if (state.caravan.order?.id === id) return state.caravan.order;
  return null;
}

/** True when the store holds what the order asks for. */
export function canFill(state: GameState, order: Order): boolean {
  return state[order.want] >= order.count;
}

/** True when at least one order on the board can be filled right now. Allocates nothing. */
export function anyOrderFillable(state: GameState): boolean {
  for (const slot of state.orders) if (slot.order && canFill(state, slot.order)) return true;
  return false;
}

// ---- Caravans --------------------------------------------------------------------

/** The village's caravan stop, if it has one. */
export function caravanStop(state: GameState): Building | undefined {
  return buildingIndex(state).caravanStop;
}

export function caravanHere(state: GameState): boolean {
  return state.caravan.leavesAt > 0 && state.caravan.order !== null;
}

/** A caravan's one big order: worth `CARAVAN_VALUE` ordinary ones, and better paid. */
export function makeCaravanOrder(state: GameState): Order {
  return orderFor(
    state, orderValue(state.level) * CARAVAN_VALUE, CARAVAN_MAX_SHARE, [CARAVAN_PREMIUM_MIN, CARAVAN_PREMIUM_MAX], CARAVAN_XP_SCALE,
  );
}

/** The caravan at the stop moves on, filled or not, and the next one is planned. */
function caravanLeaves(state: GameState, announce: boolean): void {
  const c = state.caravan;
  c.order = null;
  c.leavesAt = 0;
  c.nextAt = state.time + (CARAVAN_MIN_GAP + (CARAVAN_MAX_GAP - CARAVAN_MIN_GAP) * random(state)) * timeShare(state, 'caravans');
  if (announce) state.events.push({ type: 'caravan', arrived: false });
}

/** Caravans coming and going. Runs once per game second. */
function stepCaravan(state: GameState): void {
  const c = state.caravan;
  if (!caravanStop(state)) {
    // No stop (never built, or cleared): no caravan comes, and one at the stop leaves quietly.
    c.order = null;
    c.leavesAt = 0;
    c.nextAt = 0;
    return;
  }
  if (c.nextAt <= 0 && c.leavesAt <= 0) {
    c.nextAt = state.time + CARAVAN_FIRST;
    return;
  }
  if (caravanHere(state)) {
    if (state.time >= c.leavesAt) caravanLeaves(state, true);
  } else if (c.nextAt > 0 && state.time >= c.nextAt) {
    c.order = makeCaravanOrder(state);
    c.leavesAt = c.nextAt + CARAVAN_STAY;
    c.nextAt = 0;
    state.events.push({ type: 'caravan', arrived: true });
  }
}

/**
 * Fills the order with this id: takes what it asks for, pays the coins and experience,
 * and the slot gets a new order after a short wait. Returns the order, or null
 * if it is not on the board (already filled, thrown away) or there is not enough.
 */
export function fillOrder(state: GameState, id: number): Order | null {
  const caravan = state.caravan;
  if (caravan.order?.id === id) {
    const order = caravan.order;
    if (!canFill(state, order)) return null;
    state[order.want] -= order.count;
    state.coins += order.coins;
    state.stats.caravans++;
    caravanLeaves(state, false);
    addXp(state, order.xp);
    return order;
  }
  for (const slot of state.orders) {
    const order = slot.order;
    if (order?.id !== id) continue;
    if (!canFill(state, order)) return null;
    state[order.want] -= order.count;
    state.coins += order.coins;
    state.stats.filled++;
    slot.order = null;
    slot.readyAt = state.time + ORDER_REFILL_SECONDS * timeShare(state, 'trade');
    addXp(state, order.xp);
    return order;
  }
  return null;
}

/** Throws an order away; its slot waits longer than usual for the next one. */
export function discardOrder(state: GameState, id: number): boolean {
  for (const slot of state.orders) {
    if (slot.order?.id !== id) continue;
    slot.order = null;
    slot.readyAt = state.time + ORDER_DISCARD_SECONDS;
    return true;
  }
  return false;
}

// ---- The travelling merchant ---------------------------------------------------

export function merchantHere(state: GameState): boolean {
  return state.merchant.leavesAt > 0;
}

function planNextVisit(state: GameState, from: number, first = false): void {
  const [min, max] = first ? [MERCHANT_FIRST_MIN, MERCHANT_FIRST_MAX] : [MERCHANT_MIN_GAP, MERCHANT_MAX_GAP];
  state.merchant.nextAt = from + (min + (max - min) * random(state)) * timeShare(state, 'trade');
}

/**
 * What the merchant swaps this visit: some of what the village has most of
 * (by worth) for what it has least of. Stone is of no use to a hamlet.
 */
export function makeDeal(state: GameState): MerchantDeal {
  const worth = (what: Stored): number => state[what] * VALUE[what];
  const pool = STORES.filter((what) => what !== 'stone' || state.era > 0).sort((a, b) => worth(b) - worth(a));
  const take = pool[0]!;
  const give = pool[pool.length - 1]!;
  const budget = Math.min(orderValue(state.level), state.storage * ORDER_MAX_SHARE * Math.min(VALUE[take], VALUE[give]));
  const takes = Math.max(1, Math.round(budget / VALUE[take]));
  // At least one unit back, and never worth more than MERCHANT_RATE of what he took.
  const gives = Math.floor((takes * VALUE[take] * MERCHANT_RATE) / VALUE[give]);
  if (gives > 0) return { take, takes, give, gives };
  return { take, takes: Math.ceil(VALUE[give] / MERCHANT_RATE / VALUE[take]), give, gives: 1 };
}

function arrive(state: GameState): void {
  const m = state.merchant;
  const at = m.nextAt;
  m.leavesAt = at + MERCHANT_STAY;
  m.deal = makeDeal(state);
  m.dealsLeft = MERCHANT_DEALS;
  planNextVisit(state, at);
  state.events.push({ type: 'merchant', arrived: true });
}

function leave(state: GameState): void {
  const m = state.merchant;
  m.leavesAt = 0;
  m.deal = null;
  m.dealsLeft = 0;
  state.events.push({ type: 'merchant', arrived: false });
}

/** `short`: not enough of what he takes. `room`: no room for what he gives. */
export type SwapError = 'gone' | 'short' | 'room';

/** Why the merchant's deal cannot be made now, or null when it can. */
export function swapError(state: GameState): SwapError | null {
  const { deal, dealsLeft } = state.merchant;
  if (!merchantHere(state) || !deal || dealsLeft <= 0) return 'gone';
  if (state[deal.take] < deal.takes) return 'short';
  return fits(state, deal.give, deal.gives) ? null : 'room';
}

/** Makes one of the merchant's deals. Returns it, or null when it could not be made. */
export function swapWithMerchant(state: GameState): MerchantDeal | null {
  if (swapError(state)) return null;
  const deal = state.merchant.deal!;
  state[deal.take] -= deal.takes;
  state[deal.give] += deal.gives;
  state.merchant.dealsLeft--;
  state.stats.traded++;
  return deal;
}

// ---- Over time ----------------------------------------------------------------------

/**
 * Runs once per game second: new orders for empty slots whose wait is over,
 * and the merchant coming and going.
 */
export function stepTrade(state: GameState): void {
  const slots = orderSlotCount(state.level);
  while (state.orders.length < slots) state.orders.push({ order: null, readyAt: state.time });
  for (const slot of state.orders) {
    if (!slot.order && state.time >= slot.readyAt) slot.order = makeOrder(state);
  }

  stepCaravan(state);

  const m = state.merchant;
  if (m.nextAt <= 0) planNextVisit(state, state.time, true);
  // A visit planned further off than visits now come (by an older version of the game) comes sooner.
  else if (m.nextAt > state.time + MERCHANT_MAX_GAP) m.nextAt = state.time + MERCHANT_MAX_GAP;
  if (merchantHere(state)) {
    if (state.time >= m.leavesAt) leave(state);
  } else if (state.time >= m.nextAt) {
    arrive(state);
  }
}


/** Tiles the merchant's wagon takes up: two across (x), one deep (y). */
export const WAGON_W = 2;
export const WAGON_H = 1;

/**
 * Where the merchant parks his wagon beside the town hall: the western of its
 * two tiles, both free, as near the hall as there is room, preferring the side
 * that faces the camera. Only where he is drawn and tapped; it plays no part
 * in the rules.
 */
export function cartSpot(state: GameState): { x: number; y: number } | null {
  const hall = townHall(state);
  if (!hall) return null;
  const def = BUILDINGS[hall.kind];
  const x1 = hall.x + def.w - 1;
  const y1 = hall.y + def.h - 1;
  /** How many tiles out from the hall a tile is (1 = touching it). */
  const ringOf = (x: number, y: number): number => Math.max(hall.x - x, x - x1, hall.y - y, y - y1);
  const free = (x: number, y: number): boolean => {
    if (!inBounds(x, y)) return false;
    const i = tileIndex(x, y);
    return !state.grid[i] && !state.water[i];
  };
  for (let r = 1; r <= 6; r++) {
    let best: { x: number; y: number } | null = null;
    let bestScore = -Infinity;
    for (let y = hall.y - r; y <= y1 + r; y++) {
      for (let x = hall.x - r - WAGON_W + 1; x <= x1 + r; x++) {
        // The wagon is in ring r when its nearer tile is, and neither tile is inside the hall's ring r - 1.
        const a = ringOf(x, y);
        const b = ringOf(x + WAGON_W - 1, y);
        if (Math.min(a, b) !== r || Math.max(a, b) > r + 1 || !free(x, y) || !free(x + 1, y)) continue;
        // Nearer the viewer (larger x and y) first, wholly within the ring next, then nearer the middle of a side.
        const cx = x + WAGON_W / 2;
        const score = cx + y - (a === b ? 0 : 0.5) - 0.01 * (Math.abs(cx - hall.x - def.w / 2) + Math.abs(y - hall.y - 1));
        if (score > bestScore) {
          bestScore = score;
          best = { x, y };
        }
      }
    }
    if (best) return best;
  }
  return null;
}

/** True when tile (x, y) is under the merchant's wagon parked with its western tile at `spot`. */
export function onWagon(spot: { x: number; y: number }, x: number, y: number): boolean {
  return x >= spot.x && x < spot.x + WAGON_W && y >= spot.y && y < spot.y + WAGON_H;
}
