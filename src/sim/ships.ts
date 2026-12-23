// Trade by sea: now and then one of the ships at anchor off the coast wants
// something, or has something for the village. Every kind is a row of SHIPS in
// defs.ts; this file has one way of asking for each `ShipAsk`, and one of
// giving for each `ShipGift`. It needs no building: a fishing dock or a
// boathouse only makes ships give more. One that nobody helps stops asking,
// and that is all.

import {
  BASE_KIND, BUILDINGS, FESTIVALS, FISH, FISH_ORDER, LANDMARKS, REQUEST_GIFTS, SHIPS, SHIPS_AT_ONCE, SHIP_CRATE_SHARE, SHIP_DOCK_PAY, SHIP_FIND_MAX, SHIP_FIND_MIN, SHIP_FIND_REACH,
  SHIP_FIRST, SHIP_MAX_GAP, SHIP_MAX_SHARE, SHIP_MIN_GAP, SHIP_PARTS, SHIP_PAY, SHIP_PRICE_CYCLE, SHIP_PRICE_MAX, SHIP_PRICE_MIN, SHIP_PRICE_STEP,
  SHIP_RACE_SECONDS, SHIP_REACH_MINUTES, SHIP_RESEARCH_SECONDS, SHIP_REST, SHIP_STAY, SHIP_WORK_SECONDS, SHIP_WORTH, SHIP_XP,
  SHIP_XP_GIFT, SIGHTS, STORES, TECHS, VALUE,
  type BuildingKind, type FishKind, type ShipGift, type ShipKind, type Stored,
} from './defs';
import { resourceInfo } from './eras';
import { cheer, festivalOn } from './festivals';
import { shareBrought } from './goods';
import { nextStep } from './landmarks';
import { gladden } from './requests';
import { improveTime, payMore, researchWaits, timeShare } from './research';
import { flows, type Flow } from './resources';
import {
  addXp, buildingCount, centreOf, fits, inBounds, limitOf, onWildLand, random, tileIndex, townHall,
  type Building, type GameState, type Ship, type ShipSlot,
} from './state';
import { makes } from './trade';
import { canFish, logFish } from './water';
import { weatherAt } from './weather';

const ofEra = (list: readonly number[], era: number): number => list[Math.min(era, list.length - 1)]!;

/** What ships give in this village, for each of what they give anywhere. */
export function shipMore(state: GameState): number {
  const dock = buildingCount(state, 'fishing_dock') + buildingCount(state, 'boathouse') > 0 ? SHIP_DOCK_PAY : 0;
  return 1 + dock + payMore(state, 'ships');
}

// ---- What a ship can ask for ----------------------------------------------------------

type Offer = Pick<Ship, 'need'> & Partial<Ship>;

/** Goods worth about `worth` coins that the village can hand over soon; or null. */
function goods(state: GameState, what: Stored, worth: number, income: Record<Stored, Flow>): { what: Stored; need: number } | null {
  if (!makes(state, what)) return null;
  const need = Math.max(1, Math.min(Math.round(worth / VALUE[what]), Math.floor(limitOf(state, what) * SHIP_MAX_SHARE)));
  return need - state[what] > income[what].income * SHIP_REACH_MINUTES ? null : { what, need };
}

/** The resources the village makes, those it has most of (for its limit) first. */
const byPlenty = (state: GameState): Stored[] =>
  STORES.filter((what) => makes(state, what)).sort((a, b) => state[b] / limitOf(state, b) - state[a] / limitOf(state, a));

const isSight = (b: Building): boolean => SIGHTS.includes(BASE_KIND[b.kind]) || Object.hasOwn(FESTIVALS, b.kind);
/** What people from the sea come to see. */
const sights = (state: GameState): Building[] => state.buildings.filter((b) => isSight(b) && !b.construction && !onWildLand(state, b));

/** An open piece of land some way from the town hall, or null. */
function hiddenPlace(state: GameState): { x: number; y: number } | null {
  const hall = townHall(state);
  if (!hall) return null;
  const c = centreOf(hall);
  for (let i = 0; i < 40; i++) {
    const turn = random(state) * Math.PI * 2;
    const far = SHIP_FIND_MIN + (SHIP_FIND_MAX - SHIP_FIND_MIN) * random(state);
    const x = Math.floor(c.x + Math.cos(turn) * far);
    const y = Math.floor(c.y + Math.sin(turn) * far);
    if (inBounds(x, y) && !state.grid[tileIndex(x, y)] && !state.water[tileIndex(x, y)]) return { x, y };
  }
  return null;
}

/** The improvement with the longest to go, when a ship's builders can shorten it by all they can. */
function longWork(state: GameState): Building | null {
  let best: Building | null = null;
  let most = SHIP_WORK_SECONDS;
  for (const b of state.sites) {
    const left = b.improvement ? improveTime(state, b.improvement.to) - (state.time - b.improvement.startedAt) : 0;
    if (left <= most) continue;
    best = b;
    most = left;
  }
  return best;
}

/** The goods in a crate from the sea: a share of all that the running step of a landmark takes, never more than it still needs. Empty when none is being restored, or it has nearly all. */
function crateGoods(state: GameState): { what: Stored; count: number }[] {
  const job = state.restoring;
  const step = job && nextStep(state, job.kind)!;
  if (!step || shareBrought(step, job) > 1 - SHIP_CRATE_SHARE) return [];
  return STORES.map((what) => ({ what, count: Math.min(Math.round((step.goods[what] ?? 0) * SHIP_CRATE_SHARE), (step.goods[what] ?? 0) - job.brought[what]) }))
    .filter(({ count }) => count > 0);
}

/** What the crate ship wants: of what there is most, but never what the landmark itself takes. Goods for the same goods would be no trade. */
const forCrate = (state: GameState, plenty: Stored[]): Stored | undefined => plenty.find((what) => !nextStep(state, state.restoring!.kind)!.goods[what]);

/** False while there is nothing that this gift could help. */
function useful(state: GameState, gives: ShipGift): boolean {
  if (gives === 'research') return state.research !== null && !researchWaits(state);
  return gives === 'work' ? longWork(state) !== null : gives !== 'landmark' || crateGoods(state).length > 0;
}

/** True when this kind can come now, and what it gives is of use. */
function isTime(state: GameState, kind: ShipKind): boolean {
  const { age, during, gives } = SHIPS[kind];
  if (state.era < age - 1) return false;
  if (during === 'wind' && !['windy', 'storm'].includes(weatherAt(state))) return false;
  if (during === 'festival' && !festivalOn(state)) return false;
  return useful(state, gives);
}

/** What a ship of this kind would ask now, or null when the village can do nothing for it. */
function offer(state: GameState, kind: ShipKind, income: Record<Stored, Flow>): Offer | null {
  if (!isTime(state, kind)) return null;
  const { ask } = SHIPS[kind];
  const pay = ofEra(SHIP_PAY, state.era) * shipMore(state);
  const worth = ofEra(SHIP_WORTH, state.era);
  const plenty = byPlenty(state);
  switch (ask.do) {
    case 'sell': {
      const load = goods(state, plenty[0]!, pay, income);
      return load && { ...load, coins: Math.round(load.need * VALUE[load.what]) };
    }
    case 'swap': {
      const load = goods(state, plenty[0]!, pay, income);
      const gives = plenty.at(-1)!;
      if (!load || load.what === gives) return null;
      const took = load.need * VALUE[load.what];
      // Never so much that the store could not take it.
      const count = Math.min(Math.floor((took + pay) / VALUE[gives]), Math.floor(limitOf(state, gives) * SHIP_MAX_SHARE));
      return count * VALUE[gives] > took ? { ...load, gives, count } : null;
    }
    case 'bring': {
      const what = SHIPS[kind].gives === 'landmark' ? forCrate(state, plenty) : ask.what === 'most' ? plenty[0] : ask.what;
      return what ? goods(state, what, worth, income) : null;
    }
    case 'race': return goods(state, 'food', worth, income);
    case 'parts': return part(state, 1, null, income);
    case 'count': return canFish(state) ? { need: 1 + Math.floor(random(state) * ask.most), from: state.waterside.caught } : null;
    case 'sight': {
      const all = sights(state);
      return all.length > 0 ? { need: 1, target: all[Math.floor(random(state) * all.length)]!.id } : null;
    }
    case 'find': {
      const at = hiddenPlace(state);
      return at && { need: 1, ...at };
    }
  }
}

/** One part of a big order, of another resource than the last. */
function part(state: GameState, n: number, last: Stored | null, income: Record<Stored, Flow>): Offer | null {
  const all = STORES.filter((what) => what !== last).flatMap((what) => goods(state, what, ofEra(SHIP_WORTH, state.era), income) ?? []);
  const load = all[Math.floor(random(state) * all.length)];
  return load ? { part: n, ...load } : null;
}

/** The decoration or the fish a ship of this kind leaves: a rare fish that is not in the fish book yet, as long as there is one. */
function prizeOf(state: GameState, kind: ShipKind): BuildingKind | FishKind | null {
  const { gives } = SHIPS[kind];
  if (gives !== 'decor' && gives !== 'fish') return null;
  const rare = FISH_ORDER.filter((fish) => FISH[fish].rare);
  const fresh = rare.filter((fish) => !state.waterside.book[fish]);
  const from: readonly (BuildingKind | FishKind)[] = gives === 'decor' ? REQUEST_GIFTS : fresh.length > 0 ? fresh : rare;
  return from[Math.floor(random(state) * from.length)]!;
}

/** A ship that wants something, drawn from the game's random generator, or null. Never of a kind that is here, nor of the one that came last. */
export function makeShip(state: GameState): Ship | null {
  const income = flows(state);
  const { slots, last } = state.ships;
  const offers: [ShipKind, Offer][] = [];
  let total = 0;
  for (const kind of Object.keys(SHIPS) as ShipKind[]) {
    if (kind === last || slots.some((s) => s.ship?.kind === kind)) continue;
    const found = offer(state, kind, income);
    if (!found) continue;
    offers.push([kind, found]);
    total += SHIPS[kind].weight ?? 1;
  }
  let at = random(state) * total;
  const picked = offers.find(([kind]) => (at -= SHIPS[kind].weight ?? 1) < 0) ?? offers.at(-1);
  if (!picked) return null;
  const [kind, found] = picked;
  return {
    id: state.nextOrderId++, kind, until: state.time + SHIP_STAY, what: null, from: 0, target: 0, x: 0, y: 0, part: 0, startedAt: 0,
    coins: 0, gives: null, count: 0, prize: prizeOf(state, kind),
    xp: Math.round(ofEra(SHIP_XP, state.era) * shipMore(state) * (SHIPS[kind].gives === 'xp' ? SHIP_XP_GIFT : 1)), ...found,
  };
}

// ---- Helping one ----------------------------------------------------------------------

/** What a trader pays for each coin the goods are worth, at this moment. */
export function shipPrice(state: GameState, ship: Ship): number {
  const step = Math.floor(state.time / SHIP_PRICE_STEP) * SHIP_PRICE_STEP;
  const wave = 0.5 + 0.5 * Math.sin(((step / SHIP_PRICE_CYCLE) + ship.id * 0.37) * Math.PI * 2);
  return SHIP_PRICE_MIN + (SHIP_PRICE_MAX - SHIP_PRICE_MIN) * wave;
}

/** The coins it pays if it is helped now. */
export const shipCoins = (state: GameState, ship: Ship): number =>
  Math.round(ship.coins * (SHIPS[ship.kind].ask.do === 'sell' ? shipPrice(state, ship) : 1));

/** `short`: not enough of what it takes. `room`: no room for what it gives. `idle`: nothing its help is for. `on`: the race is on. */
export type ShipError = 'gone' | 'short' | 'room' | 'idle' | 'on';

/** Why the goods a ship asks for cannot be handed over now, or null when they can. */
export function shipError(state: GameState, ship: Ship): ShipError | null {
  if (!ship.what) return 'gone';
  if (ship.startedAt > 0) return 'on';
  if (!useful(state, SHIPS[ship.kind].gives)) return 'idle';
  if (state[ship.what] < ship.need) return 'short';
  return ship.gives && !fits(state, ship.gives, ship.count) ? 'room' : null;
}

/** Hands over the goods the ship with this id asks for. Returns it, or null when it is gone or it cannot be done. */
export function giveShip(state: GameState, id: number): Ship | null {
  const slot = state.ships.slots.find((s) => s.ship?.id === id);
  const ship = slot?.ship;
  if (!slot || !ship || shipError(state, ship) !== null) return null;
  state[ship.what!] -= ship.need;
  if (SHIPS[ship.kind].ask.do === 'race') {
    ship.startedAt = state.time;
    ship.until = state.time + SHIP_RACE_SECONDS;
  } else {
    thank(state, slot, ship);
  }
  return ship;
}

/** The player shows somebody on board this building. True when somebody came to see it. */
export function showSight(state: GameState, building: number): boolean {
  const slot = state.ships.slots.find((s) => s.ship?.target === building);
  if (building === 0 || !slot?.ship) return false;
  thank(state, slot, slot.ship);
  return true;
}

/** The player looks at the ground at (x, y). True when the place on a map from the sea is there. */
export function findPlace(state: GameState, x: number, y: number): boolean {
  const slot = state.ships.slots.find(({ ship }) => ship && SHIPS[ship.kind].ask.do === 'find' && Math.hypot(ship.x + 0.5 - x, ship.y + 0.5 - y) <= SHIP_FIND_REACH);
  if (!slot?.ship) return false;
  thank(state, slot, slot.ship);
  return true;
}

function thank(state: GameState, slot: ShipSlot, ship: Ship): void {
  const { gives, ask } = SHIPS[ship.kind];
  const coins = shipCoins(state, ship);
  const gains = gainsOf(state, ship);
  state.coins += coins;
  if (ship.gives) state[ship.gives] += ship.count;
  if (gives === 'glad') gladden(state);
  if (gives === 'decor') state.ships.gifts[ship.prize as BuildingKind] = (state.ships.gifts[ship.prize as BuildingKind] ?? 0) + 1;
  if (gives === 'fish') logFish(state, ship.prize as FishKind);
  const work = gives === 'work' ? longWork(state) : null;
  if (work) work.improvement!.startedAt -= SHIP_WORK_SECONDS;
  if (gives === 'landmark') for (const { what, count } of crateGoods(state)) state.restoring!.brought[what] += count;
  if (gives === 'research' && state.research) state.research.done = Math.min(TECHS[state.research.tech].seconds, state.research.done + SHIP_RESEARCH_SECONDS);
  state.events.push({ type: 'ship', ship, coins, gains });
  const next = ask.do === 'parts' && ship.part < SHIP_PARTS ? part(state, ship.part + 1, ship.what, flows(state)) : null;
  if (next) slot.ship = { ...ship, ...next, id: state.nextOrderId++, until: state.time + SHIP_STAY };
  else {
    cheer(state, 'ship');
    sail(state, slot);
  }
  addXp(state, ship.xp);
}

// ---- Over time ------------------------------------------------------------------------

/** The ship has nothing more to say; another will, when its time comes. */
function sail(state: GameState, slot: ShipSlot): void {
  slot.ship = null;
  slot.nextAt = Math.max(slot.nextAt, state.time + SHIP_REST);
}

/** How many ships may want something at once. */
export const shipsAtOnce = (state: GameState): number => ofEra(SHIPS_AT_ONCE, state.era);

const gap = (state: GameState): number => (SHIP_MIN_GAP + (SHIP_MAX_GAP - SHIP_MIN_GAP) * random(state)) * timeShare(state, 'trade');

/** Once a game second: ships that are done, those that stop asking, and new ones. */
export function stepShips(state: GameState): void {
  const { ships } = state;
  for (let i = 0; i < ships.slots.length; i++) {
    const slot = ships.slots[i]!;
    const { ship } = slot;
    if (ship) {
      const { ask } = SHIPS[ship.kind];
      if (ship.startedAt > 0 ? state.time >= ship.until : ask.do === 'count' && state.waterside.caught - ship.from >= ship.need) thank(state, slot, ship);
      else if (state.time >= ship.until || (ship.target && !state.byId.has(ship.target))) sail(state, slot);
    } else if (i < shipsAtOnce(state)) {
      // A new village's first minutes never roll the dice for it: that would change their luck.
      if (slot.nextAt === 0) slot.nextAt = state.time + SHIP_MAX_GAP <= SHIP_FIRST ? SHIP_FIRST : Math.max(SHIP_FIRST, state.time + gap(state));
      if (state.time < slot.nextAt) continue;
      slot.nextAt = state.time + gap(state);
      slot.ship = makeShip(state);
      if (!slot.ship) continue;
      if (ships.last === null) state.events.push({ type: 'ship', ship: slot.ship, coins: -1, gains: [] });
      ships.last = slot.ship.kind;
    }
  }
}

// ---- For the interface ------------------------------------------------------------------

/** A ship in words and numbers. */
export interface ShipView {
  id: number;
  kind: ShipKind;
  /** Which of the ships at anchor it is, from 0. */
  berth: number;
  emoji: string;
  /** The picture of what it wants (see `shipPicture`). */
  picture: string;
  name: string;
  text: string;
  /** The goods it asks for, or null for something to be done. */
  what: Stored | null;
  have: number;
  need: number;
  /** The goods can be handed over now. */
  give: boolean;
  why: ShipError | null;
  /** The building it is about, or 0; and the place, or null. */
  building: number;
  place: { x: number; y: number } | null;
  /** What it gives: a picture, with how many or a word or two. */
  gains: { emoji: string; text: string }[];
  /** For a trader, whether the price now is among the best it gets. */
  good: boolean;
  /** Seconds until it stops asking, or until the race is over. */
  left: number;
}

/** The picture of what a ship wants: goods, fish, a building to see; for a place on a map, the sign of the ship. */
export function shipPicture(state: GameState, ship: Ship): string {
  const target = state.byId.get(ship.target);
  if (ship.what) return resourceInfo(ship.what, state.era).emoji;
  return target ? BUILDINGS[target.kind].emoji : SHIPS[ship.kind].emoji;
}

function shipText(state: GameState, ship: Ship): string {
  const target = state.byId.get(ship.target);
  const goodsName = (what: Stored | null): string => (what ? resourceInfo(what, state.era).name.toLowerCase() : '');
  return SHIPS[ship.kind].text.replace('{n}', ship.need.toLocaleString('en-US')).replace('{what}', goodsName(ship.what)).replace('{part}', String(ship.part))
    .replace('{gives}', `${ship.count.toLocaleString('en-US')} ${goodsName(ship.gives)}`).replace('{place}', target ? BUILDINGS[target.kind].name : LANDMARKS[state.restoring?.kind ?? 'old_lighthouse'].name);
}

const GAINS: Record<'glad' | 'research' | 'work', { emoji: string; text: string }> = {
  glad: { emoji: '😊', text: 'Happy homes' },
  research: { emoji: '🏫', text: `−${SHIP_RESEARCH_SECONDS / 60} min` },
  work: { emoji: '🔨', text: `−${SHIP_WORK_SECONDS / 60} min` },
};

/** What helping a ship brings now, the experience last. */
function gainsOf(state: GameState, ship: Ship): { emoji: string; text: string }[] {
  const { gives } = SHIPS[ship.kind];
  const xp = { emoji: '⭐', text: `+${ship.xp}` };
  switch (gives) {
    case 'coins': return [{ emoji: '🪙', text: `+${shipCoins(state, ship).toLocaleString('en-US')}` }, xp];
    case 'goods': return [{ emoji: resourceInfo(ship.gives!, state.era).emoji, text: `+${ship.count.toLocaleString('en-US')}` }, xp];
    case 'decor': return [{ emoji: BUILDINGS[ship.prize as BuildingKind].emoji, text: BUILDINGS[ship.prize as BuildingKind].name }, xp];
    case 'fish': return [{ emoji: FISH[ship.prize as FishKind].emoji, text: FISH[ship.prize as FishKind].name }, xp];
    case 'xp': return [xp];
    case 'landmark': return [...crateGoods(state).map(({ what, count }) => ({ emoji: resourceInfo(what, state.era).emoji, text: `+${count.toLocaleString('en-US')}` })), xp];
    default: return [GAINS[gives], xp];
  }
}

/** The ships that want something now. */
export function shipsOf(state: GameState): ShipView[] {
  return state.ships.slots.flatMap(({ ship }, berth) => {
    if (!ship) return [];
    const { ask, name, emoji } = SHIPS[ship.kind];
    const why = ship.what ? shipError(state, ship) : null;
    return [{
      id: ship.id, kind: ship.kind, berth, emoji, picture: shipPicture(state, ship), name, text: ship.startedAt > 0 ? 'The race is on!' : shipText(state, ship), what: ship.what, need: ship.need,
      have: ship.what ? Math.min(ship.need, Math.floor(state[ship.what])) : ask.do === 'count' ? Math.min(ship.need, state.waterside.caught - ship.from) : 0,
      give: ship.what !== null && why === null, why, building: ship.target, place: ask.do === 'find' ? { x: ship.x + 0.5, y: ship.y + 0.5 } : null,
      gains: gainsOf(state, ship),
      good: ask.do === 'sell' && shipPrice(state, ship) > (SHIP_PRICE_MIN + 3 * SHIP_PRICE_MAX) / 4, left: Math.max(0, ship.until - state.time),
    }];
  });
}
