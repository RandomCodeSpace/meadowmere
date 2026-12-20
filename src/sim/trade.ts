// Trading: the order board at the town hall and the travelling merchant.
// Goods themselves (the storehouse, selling at base price) live in state.ts.

import {
  BUILDINGS, CARAVAN_FIRST, CARAVAN_MAX_GAP, CARAVAN_MAX_SHARE, CARAVAN_MIN_GAP, CARAVAN_PREMIUM_MAX, CARAVAN_PREMIUM_MIN,
  CARAVAN_REGION_SHARE, CARAVAN_STAY, CARAVAN_VALUE, CARAVAN_XP_SCALE, GOODS, GOOD_INFO, MERCHANT_BUY_PREMIUM, isKind, MERCHANT_BUY_VALUE, MERCHANT_FIRST_MAX, MERCHANT_FIRST_MIN, MERCHANT_MAX_GAP, MERCHANT_MIN_GAP,
  MERCHANT_SELL_MIN_HELD, MERCHANT_SELL_PREMIUM, MERCHANT_STAY, ORDER_DISCARD_SECONDS, ORDER_EXTRA_SLOT_LEVEL,
  ORDER_MAX_SHARE, ORDER_PREMIUM_MAX, ORDER_PREMIUM_MIN, ORDER_REFILL_SECONDS, ORDER_SLOTS, ORDER_VALUE_BASE,
  ORDER_RECENT_SHARE, ORDER_VALUE_PER_LEVEL, ORDER_VALUE_SPREAD, ORDER_XP_PER_VALUE, RECENT_GOODS_SECONDS,
  type GoodDef, type GoodKind,
} from './defs';
import {
  addXp, goodsStored, inBounds, onWildLand, random, tileIndex, townHall, type Building, type GameState, type GoodCount, type Order,
} from './state';

// ---- Which goods can be asked for --------------------------------------------

/**
 * True when the village has something on its own land that makes this good:
 * a pen, a workplace, or a berry bush. Wild bushes on land not yet bought do
 * not count.
 */
export function makes(state: GameState, good: GoodKind): boolean {
  return state.buildings.some((b) => BUILDINGS[b.kind].produce?.good === good && !onWildLand(state, b));
}

/**
 * Goods the player can make right now: crops unlocked by level, and the
 * products of pens and workplaces the village has. Orders and the merchant
 * only deal in these.
 */
export function availableGoods(state: GameState): GoodDef[] {
  const out: GoodDef[] = [];
  for (const g of GOODS) {
    if (g.pen ? makes(state, g.kind) : state.level >= g.level) out.push(g);
  }
  return out;
}

/** True for a good made only in the outer regions (fish, stone, berries…). */
export function isRegionGood(good: GoodDef): boolean {
  return !!good.pen && !!BUILDINGS[good.pen].region;
}

/** True when the village made this good (harvested or collected it) within `RECENT_GOODS_SECONDS`. */
export function madeRecently(state: GameState, good: GoodKind): boolean {
  const at = state.produced[good];
  return at !== undefined && state.time - at <= RECENT_GOODS_SECONDS;
}

/** Orders on the board at once for a player of this level. */
export function orderSlotCount(level: number): number {
  return ORDER_SLOTS + (level >= ORDER_EXTRA_SLOT_LEVEL ? 1 : 0);
}

/** What an order asks for is worth about this much at base prices. */
export function orderValue(level: number): number {
  return ORDER_VALUE_BASE + ORDER_VALUE_PER_LEVEL * level;
}

/** Base value of a list of goods. */
export function valueOf(items: readonly GoodCount[]): number {
  let total = 0;
  for (const item of items) total += item.count * GOOD_INFO[item.good].price;
  return total;
}

// ---- The order board ---------------------------------------------------------

/**
 * A new order, drawn from the game's random generator. Each kind it asks for
 * is, with chance `ORDER_RECENT_SHARE`, one the village made recently (see
 * `madeRecently`), and otherwise any good the player can make. A village that
 * has made nothing lately gets orders from every good, as before.
 */
export function makeOrder(state: GameState): Order {
  const pool = availableGoods(state);
  const kinds = Math.min(pool.length, 1 + Math.floor(random(state) * 3));
  const budget = orderValue(state.level) * (1 - ORDER_VALUE_SPREAD + 2 * ORDER_VALUE_SPREAD * random(state));
  const items: GoodCount[] = [];
  for (let k = 0; k < kinds; k++) {
    // Always one roll per kind, so the draws that follow do not depend on what the farm made.
    const fromRecent = random(state) < ORDER_RECENT_SHARE;
    let recent = 0;
    if (fromRecent) for (const g of pool) if (madeRecently(state, g.kind)) recent++;
    let index: number;
    if (recent > 0) {
      // The n-th recently made good still in the pool.
      let n = Math.floor(random(state) * recent);
      index = pool.findIndex((g) => madeRecently(state, g.kind) && n-- === 0);
    } else {
      index = Math.floor(random(state) * pool.length);
    }
    const pick = pool.splice(index, 1)[0]!;
    items.push({ good: pick.kind, count: Math.max(1, Math.round(budget / kinds / pick.price)) });
  }
  // Never more than a share of the storehouse, or the order could not be filled.
  const most = Math.max(items.length, Math.floor(state.goodsCapacity * ORDER_MAX_SHARE));
  let units = 0;
  for (const item of items) units += item.count;
  if (units > most) {
    for (const item of items) item.count = Math.max(1, Math.floor((item.count * most) / units));
  }
  // The same kinds always come in the same order, so a list reads the same way every time.
  items.sort((a, b) => GOODS.indexOf(GOOD_INFO[a.good]) - GOODS.indexOf(GOOD_INFO[b.good]));
  const value = valueOf(items);
  const premium = ORDER_PREMIUM_MIN + (ORDER_PREMIUM_MAX - ORDER_PREMIUM_MIN) * random(state);
  return {
    id: state.nextOrderId++,
    items,
    coins: Math.round(value * premium),
    xp: Math.max(1, Math.round(value * ORDER_XP_PER_VALUE)),
  };
}

/** The order with this id, if it is on the board or with the caravan at the stop. */
export function findOrder(state: GameState, id: number): Order | null {
  for (const slot of state.orders) if (slot.order?.id === id) return slot.order;
  if (state.caravan.order?.id === id) return state.caravan.order;
  return null;
}

/** True when the storehouse holds everything the order asks for. */
export function canFill(state: GameState, order: Order): boolean {
  for (const item of order.items) if (state.goods[item.good] < item.count) return false;
  return true;
}

/** True when at least one order on the board can be filled right now. Allocates nothing. */
export function anyOrderFillable(state: GameState): boolean {
  for (const slot of state.orders) if (slot.order && canFill(state, slot.order)) return true;
  return false;
}

// ---- Caravans --------------------------------------------------------------------

/** The village's caravan stop, if it has one. */
export function caravanStop(state: GameState): Building | undefined {
  return state.buildings.find((b) => isKind(b.kind, 'caravan_stop'));
}

export function caravanHere(state: GameState): boolean {
  return state.caravan.leavesAt > 0 && state.caravan.order !== null;
}

/**
 * A caravan's order: worth `CARAVAN_VALUE` ordinary orders, two or three kinds,
 * each a good of the outer regions (with `CARAVAN_REGION_SHARE`, when the
 * village makes any), otherwise one the village made recently (see
 * `madeRecently`), or any good the player can make when it made none. Drawn
 * from the game's random generator.
 */
export function makeCaravanOrder(state: GameState): Order {
  const pool = availableGoods(state);
  const kinds = Math.min(pool.length, 2 + Math.floor(random(state) * 2));
  const budget = orderValue(state.level) * CARAVAN_VALUE;
  const items: GoodCount[] = [];
  for (let k = 0; k < kinds; k++) {
    const fromRegion = random(state) < CARAVAN_REGION_SHARE;
    const fits = fromRegion ? (g: GoodDef): boolean => isRegionGood(g) : (g: GoodDef): boolean => madeRecently(state, g.kind);
    let matching = 0;
    for (const g of pool) if (fits(g)) matching++;
    let index: number;
    if (matching > 0) {
      let n = Math.floor(random(state) * matching);
      index = pool.findIndex((g) => fits(g) && n-- === 0);
    } else {
      index = Math.floor(random(state) * pool.length);
    }
    const pick = pool.splice(index, 1)[0]!;
    items.push({ good: pick.kind, count: Math.max(1, Math.round(budget / kinds / pick.price)) });
  }
  const most = Math.max(items.length, Math.floor(state.goodsCapacity * CARAVAN_MAX_SHARE));
  let units = 0;
  for (const item of items) units += item.count;
  if (units > most) {
    for (const item of items) item.count = Math.max(1, Math.floor((item.count * most) / units));
  }
  items.sort((a, b) => GOODS.indexOf(GOOD_INFO[a.good]) - GOODS.indexOf(GOOD_INFO[b.good]));
  const value = valueOf(items);
  const premium = CARAVAN_PREMIUM_MIN + (CARAVAN_PREMIUM_MAX - CARAVAN_PREMIUM_MIN) * random(state);
  return {
    id: state.nextOrderId++,
    items,
    coins: Math.round(value * premium),
    xp: Math.max(1, Math.round(value * ORDER_XP_PER_VALUE * CARAVAN_XP_SCALE)),
  };
}

/** The caravan at the stop moves on, filled or not, and the next one is planned. */
function caravanLeaves(state: GameState, announce: boolean): void {
  const c = state.caravan;
  c.order = null;
  c.leavesAt = 0;
  c.nextAt = state.time + CARAVAN_MIN_GAP + (CARAVAN_MAX_GAP - CARAVAN_MIN_GAP) * random(state);
  if (announce) state.events.push({ type: 'caravan', arrived: false });
}

/** Caravans coming and going. Runs once per game second, also during time away. */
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
    // Caught up after a long time away: it may already have gone again.
    if (state.time >= c.leavesAt) caravanLeaves(state, true);
  }
}

/**
 * Fills the order with this id: takes the goods, pays the coins and experience,
 * and the slot gets a new order after a short wait. Returns the order, or null
 * if it is not on the board (already filled, thrown away) or goods are missing.
 */
export function fillOrder(state: GameState, id: number): Order | null {
  const caravan = state.caravan;
  if (caravan.order?.id === id) {
    const order = caravan.order;
    if (!canFill(state, order)) return null;
    for (const item of order.items) state.goods[item.good] -= item.count;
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
    for (const item of order.items) state.goods[item.good] -= item.count;
    state.coins += order.coins;
    state.stats.filled++;
    slot.order = null;
    slot.readyAt = state.time + ORDER_REFILL_SECONDS;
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
  state.merchant.nextAt = from + min + (max - min) * random(state);
}

function arrive(state: GameState): void {
  const m = state.merchant;
  const at = m.nextAt;
  m.leavesAt = at + MERCHANT_STAY;
  m.sold = false;
  const pool = availableGoods(state);
  const want = pool[Math.floor(random(state) * pool.length)]!;
  m.want = want.kind;
  m.wantPrice = Math.round(want.price * MERCHANT_BUY_PREMIUM);
  m.wantLeft = Math.max(want.batch, Math.round((orderValue(state.level) * MERCHANT_BUY_VALUE) / want.price));
  planNextVisit(state, at);
  state.events.push({ type: 'merchant', arrived: true });
}

function leave(state: GameState): void {
  const m = state.merchant;
  m.leavesAt = 0;
  m.want = null;
  m.wantLeft = 0;
  m.wantPrice = 0;
  state.events.push({ type: 'merchant', arrived: false });
}

/** What the merchant offers: the goods missing from one order, and their price. */
export interface MerchantOffer {
  orderId: number;
  items: GoodCount[];
  price: number;
}

/**
 * The bundle the merchant sells this visit, or null. He picks the order that
 * is closest to complete (and at least `MERCHANT_SELL_MIN_HELD` of the way)
 * and offers exactly what is missing from it. The offer follows the board: it
 * changes as the player fills orders or harvests.
 */
export function merchantOffer(state: GameState): MerchantOffer | null {
  if (!merchantHere(state) || state.merchant.sold) return null;
  let best: MerchantOffer | null = null;
  let bestMissing = Infinity;
  for (const slot of state.orders) {
    const order = slot.order;
    if (!order || canFill(state, order)) continue;
    const missing: GoodCount[] = [];
    for (const item of order.items) {
      const short = item.count - state.goods[item.good];
      if (short > 0) missing.push({ good: item.good, count: short });
    }
    const missingValue = valueOf(missing);
    if (valueOf(order.items) - missingValue < valueOf(order.items) * MERCHANT_SELL_MIN_HELD) continue;
    if (missingValue < bestMissing) {
      bestMissing = missingValue;
      best = { orderId: order.id, items: missing, price: Math.ceil(missingValue * MERCHANT_SELL_PREMIUM) };
    }
  }
  return best;
}

export type BuyError = 'gone' | 'coins' | 'space';

/** Why the merchant's bundle for this order cannot be bought now, or null when it can. */
export function buyError(state: GameState, orderId: number): BuyError | null {
  const offer = merchantOffer(state);
  if (!offer || offer.orderId !== orderId) return 'gone';
  if (state.coins < offer.price) return 'coins';
  let units = 0;
  for (const item of offer.items) units += item.count;
  if (goodsStored(state) + units > state.goodsCapacity) return 'space';
  return null;
}

/**
 * Buys the merchant's bundle for the order with this id: the goods go into the
 * storehouse, so the order can be filled. Returns the coins paid, or null.
 * Naming the order means a second tap never buys a different bundle.
 */
export function buyFromMerchant(state: GameState, orderId: number): number | null {
  if (buyError(state, orderId)) return null;
  const offer = merchantOffer(state)!;
  state.coins -= offer.price;
  for (const item of offer.items) state.goods[item.good] += item.count;
  state.merchant.sold = true;
  state.stats.traded++;
  return offer.price;
}

/** Sells up to `count` units of the good the merchant wants, at his price. Returns the coins. */
export function sellToMerchant(state: GameState, count: number): number {
  const m = state.merchant;
  if (!merchantHere(state) || !m.want) return 0;
  const sold = Math.max(0, Math.min(Math.floor(count), m.wantLeft, state.goods[m.want]));
  if (sold === 0) return 0;
  state.goods[m.want] -= sold;
  m.wantLeft -= sold;
  const coins = sold * m.wantPrice;
  state.coins += coins;
  state.stats.traded++;
  return coins;
}

// ---- Over time ----------------------------------------------------------------------

/**
 * Runs once per game second: new orders for empty slots whose wait is over,
 * and the merchant coming and going. Also during time away.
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
