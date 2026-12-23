// What villagers wish for: three of them at a time (fewer in a small village, see
// `mostRequests`) have a small wish that takes a few minutes of play. Every kind is a row of REQUESTS in defs.ts; this file
// has one way of asking, and of telling how far it has come, for each
// `RequestAsk`. A wish that asks for goods is granted with `giveRequest`; any
// other as soon as it is done. One nobody grants goes away, and that is all.

import {
  BUILDINGS, CROPS, LEVEL_OF, REFUND, REQUESTS, REQUEST_ALL_FROM, REQUEST_FIRST, REQUEST_GAP, REQUEST_GAP_FIRST, REQUEST_GIFTS, REQUEST_GIFT_EVERY, REQUEST_GLAD_MAX,
  REQUEST_GLAD_SECONDS, REQUEST_HAPPINESS, REQUEST_IMPROVE_SECONDS, REQUEST_LEAN, REQUEST_MAX_SHARE, REQUEST_MINUTE_BASE,
  REQUEST_MINUTE_PER_LEVEL, REQUEST_NEAR, REQUEST_PREMIUM, REQUEST_QUICK, REQUEST_REACH_MINUTES, REQUEST_SLOTS, REQUEST_STAY, REQUEST_VALUE_BASE,
  REQUEST_VALUE_PER_LEVEL, REQUEST_WELCOME, REQUEST_XP_PER_COIN, SEASONS, STORES, TECHS, VALUE, ERAS, builtAs, improveSeconds,
  isKind, type BuildingKind, type RequestKind, type Stored, type TechKind,
} from './defs';
import { doorTile } from './citizens';
import { leftBehind, payLevel, resourceInfo } from './eras';
import { cheer } from './festivals';
import { handsOn } from './hands';
import { hands, payMore, refundMore, timeShare } from './research';
import { flows, payableWithin, type Flow } from './resources';
import { cropsIn } from './seasons';
import { doorstep, within } from './sim';
import {
  addXp, atBuildLimit, buildCost, buildingIndex, centreOf, improvementCost, insertBuilding, limitOf, onWildLand, placementError, random, refreshCapacity, tileIndex, upgradeError,
  type Building, type Citizen, type Cost, type GameState, type Order, type Request, type RequestSlot,
} from './state';
import { caravanHere, makes, merchantHere, swapError } from './trade';
import { canFish } from './water';
import { seasonAt } from './weather';

// ---- What there is to wish for ----------------------------------------------------

/** What the village can do and wants at this moment, worked out once for all kinds of wish. */
interface Outlook {
  income: Record<'coins' | Stored, Flow>;
  /** Improvements the next town hall waits for, the nearest to the hall first. */
  behind: Building[];
  /** What the hall and those improvements need more of than there is. */
  short: Set<Stored>;
  /** Homes are not yet as happy as the next hall asks. */
  gloomy: boolean;
  /** Villagers without a wish. */
  askers: Citizen[];
}

type Offer = Pick<Request, 'citizen' | 'home' | 'need' | 'from'> & Partial<Pick<Request, 'target' | 'what' | 'tech'>> & {
  /** Coins the village spends on it, back in the reward (see REQUEST_PREMIUM). */
  worth: number;
  weight: number;
};

function outlook(state: GameState): Outlook {
  const behind = leftBehind(state).flatMap((g) => g.behind).map((id) => state.byId.get(id)!);
  const next = ERAS[state.era + 1];
  const short = new Set<Stored>();
  for (const kind of [...(next ? [ERAS[state.era]!.hall] : []), ...behind.map((b) => b.kind)]) {
    const cost = improvementCost(state, kind);
    for (const m of ['wood', 'stone'] as const) if (cost[m] > state[m]) short.add(m);
  }
  const asking = new Set(state.requests.slots.map((s) => s.request?.citizen));
  return {
    income: flows(state), behind, short,
    gloomy: next !== undefined && state.happiness < next.needs.happiness + REQUEST_HAPPINESS,
    // By home, not in the order they moved in: a loaded village goes on as it would have.
    askers: state.citizens.filter((c) => c.home > 0 && !asking.has(c.id) && state.byId.has(c.home)).sort((a, b) => a.home - b.home),
  };
}

const oneOf = <T>(state: GameState, list: readonly T[]): T | undefined => list[Math.floor(random(state) * list.length)];
/** Something to collect or to bring in by hand: nothing looks after it. */
const byHand = (state: GameState, b: Building): boolean => !onWildLand(state, b) && !handsOn(state, b);
/** Pens and workplaces ready again within the time a wish may take. */
const collectable = (state: GameState): Building[] =>
  state.producers.filter((b) => !isKind(b.kind, 'field') && byHand(state, b) && BUILDINGS[b.kind].produce!.seconds <= REQUEST_REACH_MINUTES * 60);
const freeFields = (state: GameState): number => state.producers.filter((b) => isKind(b.kind, 'field') && byHand(state, b)).length;
const keptFields = (state: GameState): number => state.producers.filter((b) => isKind(b.kind, 'field') && b.assign).length;

const counted = (state: GameState, stat: 'caught' | 'harvested' | 'seasonal' | 'collected' | 'traded'): number =>
  (stat === 'caught' ? state.waterside.caught : state.stats[stat]);

/** How many of these kinds stand near a home. */
function nearby(state: GameState, home: Building, kinds: readonly BuildingKind[]): number {
  let n = 0;
  for (const b of state.buildings) if (kinds.includes(b.kind) && within(home, b, REQUEST_NEAR)) n++;
  return n;
}

/** A free place for `kind` near a home, its nearest, or null. What it costs plays no part. */
function placeNear(state: GameState, home: Building, kind: BuildingKind): { x: number; y: number } | null {
  const c = centreOf(home);
  const def = BUILDINGS[kind];
  const door = doorTile(state, home);
  let best: { x: number; y: number } | null = null;
  let bestD = REQUEST_NEAR * REQUEST_NEAR;
  for (let y = home.y - REQUEST_NEAR; y <= home.y + REQUEST_NEAR + 1; y++) {
    for (let x = home.x - REQUEST_NEAR; x <= home.x + REQUEST_NEAR + 1; x++) {
      const d = (x + def.w / 2 - c.x) ** 2 + (y + def.h / 2 - c.y) ** 2;
      if (d > bestD || (best && d === bestD) || tileIndex(x, y) === door || placementError(state, kind, x, y, true) !== null) continue;
      best = { x, y };
      bestD = d;
    }
  }
  return best;
}

/** The home a wish is for (none for a Great Work, see `roomForWork`), and the tiles (`tileIndex`) where what is in hand counts. */
export interface WishSpots { home: Building | null; tiles: number[] }

/** For a building in hand that somebody wishes for by their home: where it would count, else null. The wish `first` goes before the others. */
export function wishSpots(state: GameState, kind: BuildingKind, first = 0): WishSpots | null {
  const wishes = state.requests.slots.flatMap(({ request }) => request ?? []).sort((a, b) => Number(b.id === first) - Number(a.id === first));
  for (const r of wishes) {
    const { ask } = REQUESTS[r.kind];
    const home = state.byId.get(r.home);
    if (!home || !(ask.do === 'path' ? kind === 'road' : ask.do === 'place' && ask.kinds.includes(kind))) continue;
    const { w, h } = BUILDINGS[home.kind];
    const def = BUILDINGS[kind];
    const c = centreOf(home);
    const tiles = new Set<number>();
    for (let y = home.y - REQUEST_NEAR; y <= home.y + REQUEST_NEAR + 1; y++) {
      for (let x = home.x - REQUEST_NEAR; x <= home.x + REQUEST_NEAR + 1; x++) {
        // A path must touch a side of the house (see `doorstep`), anything else stand near it.
        const beside = (x >= home.x && x < home.x + w ? 1 : 0) + (y >= home.y && y < home.y + h ? 1 : 0) === 1
          && x >= home.x - 1 && x <= home.x + w && y >= home.y - 1 && y <= home.y + h;
        const counts = ask.do === 'path' ? beside : (x + def.w / 2 - c.x) ** 2 + (y + def.h / 2 - c.y) ** 2 <= REQUEST_NEAR * REQUEST_NEAR;
        if (!counts || placementError(state, kind, x, y, true) !== null) continue;
        for (let dy = 0; dy < def.h; dy++) for (let dx = 0; dx < def.w; dx++) tiles.add(tileIndex(x + dx, y + dy));
      }
    }
    return { home, tiles: [...tiles] };
  }
  return null;
}

/** What building one of these takes now, at the level of the village's age. */
const priceNow = (state: GameState, kind: BuildingKind): Cost => buildCost(builtAs(kind, state.era));

/** The cheapest of these the village may build now and can soon pay for, or null. */
function cheapest(state: GameState, kinds: readonly BuildingKind[], o: Outlook): BuildingKind | null {
  let best: BuildingKind | null = null;
  for (const kind of kinds) {
    const def = BUILDINGS[kind];
    if (state.level < def.level || state.era < (def.era ?? 0) || atBuildLimit(state, kind)) continue;
    const cost = priceNow(state, kind);
    if (!payableWithin(state, cost, REQUEST_REACH_MINUTES, o.income)) continue;
    if (!best || cost.coins < priceNow(state, best).coins) best = kind;
  }
  return best;
}

/** What a technology brings more of, if that can be brought to someone. */
function lessonOf(tech: TechKind): Stored | null {
  const { kind, on } = TECHS[tech].effect;
  if (kind !== 'yield' && kind !== 'speed') return null;
  return on.includes('wood') ? 'wood' : on.includes('works') ? null : 'food';
}

/** One of the last three technologies learned that somebody can be shown, or null. */
function newLesson(state: GameState): TechKind | null {
  return [...state.known].slice(-3).reverse().find((tech) => lessonOf(tech) !== null) ?? null;
}

/** True while the visitor this kind of wish is about is here, and always for any other. A house-warming stays as long as any wish, once it has come. */
function isTime(state: GameState, kind: RequestKind): boolean {
  const { during } = REQUESTS[kind];
  return during === undefined || during === 'newHome' || (during === 'caravan' ? caravanHere(state) : merchantHere(state));
}

/** This kind of wish as somebody could have it now, or null when nobody can: the village cannot do it, or has no need of it. */
function offer(state: GameState, kind: RequestKind, o: Outlook): Offer | null {
  const { ask, during, weight = 1 } = REQUESTS[kind];
  if (!isTime(state, kind) || (during === 'merchant' && swapError(state) !== null)) return null;
  const { newHome } = state.requests;
  if (during === 'newHome' && (!newHome || state.requests.slots.some((s) => s.request && REQUESTS[s.request.kind].during === 'newHome'))) return null;
  const asker = during === 'newHome' ? o.askers.find((c) => c.home === newHome) : oneOf(state, o.askers);
  if (!asker) return null;
  const home = state.byId.get(asker.home)!;
  const by = { citizen: asker.id, home: home.id, from: 0, worth: 0, weight };
  const glad = weight * (o.gloomy ? REQUEST_LEAN : 1);
  switch (ask.do) {
    case 'bring': {
      const tech = ask.what === 'lesson' ? newLesson(state) : null;
      if (ask.what === 'lesson' && !tech) return null;
      const plenty = (): Stored => STORES.reduce((a, b) => (state[b] * VALUE[b] > state[a] * VALUE[a] ? b : a));
      const what = tech ? lessonOf(tech)! : ask.what === 'most' ? plenty() : ask.what as Stored;
      const value = (REQUEST_VALUE_BASE + REQUEST_VALUE_PER_LEVEL * payLevel(state)) * (0.75 + 0.5 * random(state));
      const most = what === 'food' && state.stats.filled < REQUEST_FIRST ? Math.round(CROPS.wheat.food * (1 + random(state))) : limitOf(state, what) * REQUEST_MAX_SHARE;
      const need = Math.max(1, Math.min(Math.round(value / VALUE[what]), Math.floor(most)));
      if (!makes(state, what) || need - state[what] > o.income[what].income * REQUEST_REACH_MINUTES) return null;
      // What the next hall is short of is seldom wished for.
      return { ...by, need, what, ...(tech ? { tech } : {}), worth: need * VALUE[what], weight: weight / (o.short.has(what) ? REQUEST_LEAN : 1) };
    }
    case 'count': {
      const from = counted(state, ask.stat);
      if (ask.stat === 'traded') return { ...by, need: 1, from };
      if (ask.stat === 'caught') return canFish(state) ? { ...by, need: 1 + Math.floor(random(state) * ask.most), from } : null;
      const things = ask.stat === 'collected' ? collectable(state).length : freeFields(state);
      if (things === 0) return null;
      if (ask.stat === 'seasonal') {
        const quick = cropsIn(seasonAt(state), 'best').some((crop) => state.level >= CROPS[crop].level && CROPS[crop].growTime <= REQUEST_REACH_MINUTES * 60);
        if (!quick) return null;
      }
      return { ...by, need: Math.max(2, Math.min(ask.most, things)), from };
    }
    case 'place': {
      const least = cheapest(state, ask.kinds, o);
      const from = nearby(state, home, ask.kinds);
      if (!least || (from > 1 && during !== 'newHome') || !placeNear(state, home, least)) return null;
      return { ...by, need: 1, from, worth: priceNow(state, least).coins, weight: glad };
    }
    case 'path':
      if (doorstep(state, home) > 0 || !cheapest(state, ['road'], o) || doorTile(state, home) < 0) return null;
      return { ...by, need: 1, worth: BUILDINGS.road.cost, weight: glad };
    case 'need': {
      const kinds: BuildingKind[] = [ask.need === 'water' ? 'well' : 'market'];
      const least = home.needs[ask.need] > 0 ? null : cheapest(state, kinds, o);
      return least && placeNear(state, home, least) ? { ...by, need: 1, worth: priceNow(state, least).coins, weight: glad } : null;
    }
    case 'improve': {
      for (const b of o.behind) {
        const own = !!BUILDINGS[b.kind].housing;
        const to = BUILDINGS[b.kind].upgradeTo;
        if (own !== (ask.what === 'home') || !to || improveSeconds(to) > REQUEST_IMPROVE_SECONDS) continue;
        const who = own ? o.askers.find((c) => c.home === b.id) : asker;
        const error = upgradeError(state, b);
        if (!who || (error !== null && error !== 'coins' && error !== 'wood' && error !== 'stone')) continue;
        if (!payableWithin(state, improvementCost(state, b.kind), REQUEST_REACH_MINUTES, o.income)) continue;
        return { ...by, citizen: who.id, home: who.home, need: 1, from: LEVEL_OF[b.kind], target: b.id, weight: weight * REQUEST_LEAN };
      }
      return null;
    }
    case 'assign': {
      const from = keptFields(state);
      return hands(state, 'sow') && state.producers.some((b) => isKind(b.kind, 'field') && !b.assign && !onWildLand(state, b)) ? { ...by, need: 1, from } : null;
    }
  }
}

/**
 * A new wish for one of the villagers, drawn from the game's random generator,
 * or null when there is none to have. Never of a kind somebody has now, nor of
 * the kind that came last, nor of `was`.
 */
export function makeRequest(state: GameState, was: RequestKind | null = null): Request | null {
  const o = outlook(state);
  if (o.askers.length === 0) return null;
  const { slots, last } = state.requests;
  const offers: [RequestKind, Offer][] = [];
  let total = 0;
  // The first wish is one that everybody can grant: a goal waits for it.
  for (const kind of isFirst(state) ? [REQUEST_WELCOME] : Object.keys(REQUESTS) as RequestKind[]) {
    if (kind === last || kind === was || slots.some((s) => s.request?.kind === kind)) continue;
    const found = offer(state, kind, o);
    if (!found) continue;
    offers.push([kind, found]);
    total += found.weight;
  }
  let at = random(state) * total;
  const picked = offers.find(([, f]) => (at -= f.weight) < 0) ?? offers[offers.length - 1];
  if (!picked) return null;
  const [kind, { worth, weight: _, ...found }] = picked;
  const { ask, minutes } = REQUESTS[kind];
  // What makes wishes pay more is for the work and for what is brought. What building something would lose if it were
  // cleared again is only given back: more than that, and one could live on it.
  const more = 1 + payMore(state, 'wishes');
  const coins = Math.round(worth * (ask.do === 'bring' ? REQUEST_PREMIUM * more : 1 - REFUND - refundMore(state))
    + minutes * (REQUEST_MINUTE_BASE + REQUEST_MINUTE_PER_LEVEL * payLevel(state)) * more);
  return {
    id: state.nextOrderId++, kind, target: 0, what: null, tech: null, ...found,
    until: state.time + REQUEST_STAY, coins, xp: Math.max(1, Math.round(coins * REQUEST_XP_PER_COIN)),
  };
}

/** True until the first wish of the village is granted or gone. */
const isFirst = (state: GameState): boolean => state.stats.filled === 0 && state.requests.slots.every((s) => s.was === null);

/** How many villagers may have a wish at once: one until the first wish is granted or gone, then two, and all three from `REQUEST_ALL_FROM` villagers on. Never more than homes. */
export function mostRequests(state: GameState): number {
  const most = isFirst(state) ? 1 : state.population < REQUEST_ALL_FROM ? REQUEST_SLOTS - 1 : REQUEST_SLOTS;
  return Math.min(most, buildingIndex(state).homes.length);
}

/** True while one more villager may have a wish. */
function roomForMore(state: GameState): boolean {
  let open = 0;
  for (const s of state.requests.slots) if (s.request) open++;
  return open < mostRequests(state);
}

/** An order of the board there was before wishes (see save.ts): what it paid, what it asked for was worth, and the order when it is still one for today's goods. */
export interface OldOrder {
  coins: number;
  worth: number;
  order: Order | null;
}

const FROM_ORDER: Record<Stored, RequestKind> = { food: 'supper', wood: 'repairs', stone: 'doorstep' };

/**
 * What becomes of an old order board: a villager wishes for what an order
 * asked, cut to what a wish may ask, for as much a piece. What it would have
 * paid above the worth of the rest is paid out, and so is all of an order that
 * nobody can wish for, so no village loses by it.
 */
export function requestsFromOrders(state: GameState, orders: readonly OldOrder[]): void {
  for (const { coins, worth, order } of orders) {
    const kind = order && FROM_ORDER[order.want];
    const slot = roomForMore(state) ? state.requests.slots.find((s) => !s.request) : undefined;
    const { askers } = outlook(state);
    const asker = slot && kind && askers.length > 0 && !state.requests.slots.some((s) => s.request?.kind === kind) ? oneOf(state, askers) : undefined;
    let share = 0;
    if (asker) {
      const need = Math.min(order!.count, Math.max(1, Math.floor(limitOf(state, order!.want) * REQUEST_MAX_SHARE)));
      share = need / order!.count;
      slot!.request = {
        id: order!.id, kind: kind!, citizen: asker.id, home: asker.home, need, from: 0, target: 0, what: order!.want, tech: null,
        until: state.time + REQUEST_STAY, coins: Math.round(coins * share), xp: Math.max(1, Math.round(order!.xp * share)),
      };
    }
    state.coins += Math.max(0, Math.round((coins - worth) * (1 - share)));
  }
}

// ---- How far a wish has come --------------------------------------------------------

/** How much of what a wish asks is there, up to its `need`. Allocates nothing. */
export function requestHave(state: GameState, r: Request): number {
  const { ask } = REQUESTS[r.kind];
  let have = 0;
  const home = state.byId.get(r.home);
  switch (ask.do) {
    case 'bring': have = Math.floor(state[r.what!]); break;
    case 'count': have = counted(state, ask.stat) - r.from; break;
    case 'place': have = home ? nearby(state, home, ask.kinds) - r.from : 0; break;
    case 'path': have = home && doorstep(state, home) > 0 ? 1 : 0; break;
    case 'need': have = home ? home.needs[ask.need] : 0; break;
    case 'improve': { const b = state.byId.get(r.target); have = b && LEVEL_OF[b.kind] > r.from ? 1 : 0; break; }
    case 'assign': have = keptFields(state) - r.from; break;
  }
  return Math.max(0, Math.min(r.need, have));
}

/** True for a wish that asks for goods the store holds: `giveRequest` grants it. */
export function canGive(state: GameState, r: Request): boolean {
  return r.what !== null && state[r.what] >= r.need;
}

/** How many wishes wait only for the player to hand the goods over. Allocates nothing. */
export function toGive(state: GameState): number {
  let n = 0;
  for (const slot of state.requests.slots) if (slot.request && canGive(state, slot.request)) n++;
  return n;
}

/** Hands over what a wish asks for. Returns it, or null when it is gone or the store holds too little. */
export function giveRequest(state: GameState, id: number): Request | null {
  const slot = state.requests.slots.find((s) => s.request?.id === id);
  const r = slot?.request;
  if (!slot || !r || !canGive(state, r)) return null;
  state[r.what!] -= r.need;
  grant(state, slot, r);
  return r;
}

/** Seconds until somebody has the next wish. */
const gap = (state: GameState): number => (state.stats.filled < REQUEST_QUICK ? REQUEST_GAP_FIRST : REQUEST_GAP) * timeShare(state, 'trade');

/** The slot is free; somebody else has a wish after a while. */
function clear(state: GameState, slot: RequestSlot): void {
  slot.was = slot.request!.kind;
  slot.request = null;
  slot.readyAt = state.time + gap(state);
}

/** Every home is happier for a while. */
export function gladden(state: GameState): void {
  const q = state.requests;
  q.gladUntil = Math.min(state.time + REQUEST_GLAD_MAX, Math.max(state.time, q.gladUntil) + REQUEST_GLAD_SECONDS);
}

function grant(state: GameState, slot: RequestSlot, r: Request): void {
  clear(state, slot);
  state.coins += r.coins;
  state.stats.filled++;
  cheer(state, 'wish');
  gladden(state);
  const warming = REQUESTS[r.kind].during === 'newHome';
  const nth = warming ? r.id : state.stats.filled / REQUEST_GIFT_EVERY - 1;
  const gift = Number.isInteger(nth) ? REQUEST_GIFTS[nth % REQUEST_GIFTS.length]! : null;
  const stands = gift !== null && putGift(state, r.home, gift);
  // The present of a house-warming is never lost: without room it waits in Build, like those the ships bring.
  const waits = warming && !stands;
  if (waits) state.ships.gifts[gift!] = (state.ships.gifts[gift!] ?? 0) + 1;
  state.events.push({ type: 'request', request: r, gift: stands || waits ? gift : null, ...(waits ? { waits } : {}) });
  addXp(state, r.xp);
}

/** Puts a present by the villager's home. False when there is no room. */
function putGift(state: GameState, homeId: number, kind: BuildingKind): boolean {
  const home = state.byId.get(homeId);
  const at = home ? placeNear(state, home, kind) : null;
  if (!at) return false;
  insertBuilding(state, kind, at.x, at.y);
  refreshCapacity(state);
  return true;
}

/** Points of happiness every home has from the wishes granted of late. */
export function gladness(state: GameState): number {
  return state.requests.gladUntil > state.time ? REQUEST_HAPPINESS : 0;
}

/** Once a game second: wishes that are done, those that go away, and new ones. */
export function stepRequests(state: GameState): void {
  let came = false;
  for (const slot of state.requests.slots) {
    const r = slot.request;
    if (r) {
      const target = r.target ? state.byId.get(r.target) : undefined;
      if (!state.citizens.some((c) => c.id === r.citizen) || (r.target && !target)) clear(state, slot);
      else if (r.what === null && requestHave(state, r) >= r.need) grant(state, slot, r);
      else if (!isTime(state, r.kind)) clear(state, slot);
      // Work that has begun is waited for.
      else if (state.time >= r.until && !target?.improvement) clear(state, slot);
    } else if (state.time >= slot.readyAt && state.stats.harvested > 0) {
      // Nobody asks before the first harvest is in. In a small village they come one by one.
      const now = roomForMore(state) && !(came && mostRequests(state) < REQUEST_SLOTS);
      slot.request = now ? makeRequest(state, slot.was) : null;
      if (slot.request) {
        state.requests.last = slot.request.kind;
        if (REQUESTS[slot.request.kind].during === 'newHome') state.requests.newHome = 0;
        came = true;
      } else slot.readyAt = state.time + REQUEST_GAP_FIRST;
    }
  }
}

// ---- For the interface ----------------------------------------------------------------

/** A wish in words and numbers, with who has it and where. */
export interface RequestView {
  id: number;
  kind: RequestKind;
  emoji: string;
  /** What the villager says, on one line. */
  text: string;
  /** The villager (`Citizen.id`), and the building they live in. */
  citizen: number;
  home: number;
  /** Where they are now, in tiles: at home while indoors. */
  x: number;
  y: number;
  /** The building it is about, when there is one: to be improved, or theirs. */
  building: number;
  /** The goods it asks to be brought, or null for something to be done. */
  what: Stored | null;
  have: number;
  need: number;
  /** It asks for goods, and they are there: `giveRequest` grants it. Any other wish is granted by doing it. */
  give: boolean;
  coins: number;
  xp: number;
  /** Seconds until it goes away. */
  left: number;
}

export function requestText(state: GameState, r: Request): string {
  const target = state.byId.get(r.target);
  const what = r.what ? resourceInfo(r.what, state.era).name.toLowerCase() : target ? BUILDINGS[target.kind].name.toLowerCase() : '';
  return REQUESTS[r.kind].text.replace('{n}', r.need.toLocaleString('en-US')).replace('{what}', what).replace('{skill}', r.tech ? TECHS[r.tech].name.toLowerCase() : '');
}

/** The picture of a wish: the goods it asks for, the season for crops of the season, or what is to be done. */
export const requestPicture = (state: GameState, r: Request): string =>
  (r.what ? resourceInfo(r.what, state.era) : r.kind === 'season' ? SEASONS[seasonAt(state)] : REQUESTS[r.kind]).emoji;

function view(state: GameState, r: Request): RequestView {
  const c = state.citizens.find((o) => o.id === r.citizen);
  const home = state.byId.get(r.home);
  const at = c && !c.hidden ? c : home ? centreOf(home) : { x: 0, y: 0 };
  return {
    id: r.id, kind: r.kind, emoji: requestPicture(state, r), text: requestText(state, r),
    citizen: r.citizen, home: r.home, x: at.x, y: at.y, building: r.target || r.home, what: r.what,
    have: requestHave(state, r), need: r.need, give: canGive(state, r), coins: r.coins, xp: r.xp, left: Math.max(0, r.until - state.time),
  };
}

/** The wishes there are now. */
export function requestsOf(state: GameState): RequestView[] {
  return state.requests.slots.flatMap((s) => (s.request ? [view(state, s.request)] : []));
}

/** What this villager wishes for, or null. */
export function requestOf(state: GameState, citizen: number): RequestView | null {
  for (const s of state.requests.slots) if (s.request?.citizen === citizen) return view(state, s.request);
  return null;
}
