// What villagers wish for: the kinds as data, who asks and for what, granting
// each kind, what a wish gives, wishes that go away, saves, and what becomes of
// an old order board. The saves were made by the balance bot's attentive
// player on 22 December 2026, at 1, 3 and 8 hours, when there still was one.
import { describe, expect, it } from 'vitest';
import {
  BUILDINGS, CROPS, ERAS, LANDMARKS, REQUESTS, REQUEST_GAP_FIRST, REQUEST_MINUTE_BASE, REQUEST_MINUTE_PER_LEVEL, REQUEST_GIFTS, REQUEST_GIFT_EVERY, REQUEST_GLAD_MAX, REQUEST_GLAD_SECONDS, REQUEST_HAPPINESS,
  REQUEST_IMPROVE_SECONDS, REQUEST_MAX_SHARE, REQUEST_NEAR, REQUEST_NEW_HOME_ERA, REQUEST_SLOTS, REQUEST_STAY, REQUEST_WELCOME, STAND_INS, STORES, VALUE, improveSeconds,
  type BuildingKind, type RequestKind,
} from '../src/sim/defs';
import { removeCitizenOf, spawnCitizen } from '../src/sim/citizens';
import { leftBehind, payLevel } from '../src/sim/eras';
import { assignCrop } from '../src/sim/hands';
import { iconName } from '../src/icons';
import { FINISHED } from '../src/sim/landmarks';
import { canGive, giveRequest, gladness, makeRequest, mostRequests, requestHave, requestOf, requestText, requestsOf, stepRequests, toGive } from '../src/sim/requests';
import { learn } from '../src/sim/research';
import { deserialize, serialize, type SaveData } from '../src/sim/save';
import { recompute, stepEconomy } from '../src/sim/sim';
import {
  finishImprovement, insertBuilding, limitOf, newGame, placeBuilding, placementError, refundOf, refreshCapacity, tileIndex, upgradeBuilding, emptyState,
  type Building, type GameState, type Request,
} from '../src/sim/state';
import { makeCaravanOrder, makeDeal, swapWithMerchant } from '../src/sim/trade';
import { villagerName } from '../src/sim/inspect';
import { pass, put } from './helpers';

const KINDS = Object.keys(REQUESTS) as RequestKind[];
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const reload = (state: GameState, strict = true): GameState | null => deserialize(copy(serialize(state, 0)), strict);

/** A village in `era` on open ground with room around six full homes, a farm, a jetty and plenty of everything. */
function village(era = 1, seed = 777): GameState {
  const state = emptyState(seed);
  state.water.fill(0);
  for (let y = 60; y < 66; y++) for (let x = 40; x < 50; x++) state.water[tileIndex(x, y)] = 1;
  state.owned.fill(1);
  insertBuilding(state, ERAS[era]!.hall, 45, 45);
  for (const kind of ['school', 'coop', 'woodcutter_lodge', 'stonecutter_yard', 'barn'] as const) put(state, kind);
  for (let i = 0; i < 4; i++) put(state, 'field');
  insertBuilding(state, 'jetty', 44, 59);
  for (let i = 0; i < 6; i++) {
    const home = insertBuilding(state, 'cottage', 30 + 11 * (i % 3), 20 + 14 * Math.floor(i / 3));
    home.residents = BUILDINGS.cottage.housing!;
    home.happiness = 70;
    for (let n = 0; n < home.residents; n++) spawnCitizen(state, home);
  }
  state.wildBelow = 0;
  state.level = 10;
  state.time = 1000;
  state.stats.harvested = 1;
  // Wishes are nothing new here: the first one of a village is a story of its own.
  state.stats.filled = 1;
  refreshCapacity(state);
  recompute(state);
  fill(state);
  state.coins = 5000;
  // Two calls so that everything derived (era, needs, producers) is there.
  state.rev++;
  recompute(state);
  return state;
}

/** The caravan and the merchant are both here. */
function visitors(state: GameState): void {
  put(state, 'caravan_stop');
  state.caravan = { nextAt: 0, leavesAt: state.time + 9999, order: makeCaravanOrder(state) };
  state.merchant = { nextAt: state.time + 9999, leavesAt: state.time + 5000, deal: makeDeal(state), dealsLeft: 3 };
  state[state.merchant.deal!.give] = 0;
  recompute(state);
}

const fill = (state: GameState): void => { for (const what of STORES) state[what] = limitOf(state, what); };

/** A wish of this kind, drawn as the game draws them. */
function wish(state: GameState, kind: RequestKind): Request {
  for (let i = 0; i < 3000; i++) {
    const r = makeRequest(state);
    if (r?.kind === kind) return r;
  }
  throw new Error(`nobody wishes for ${kind}`);
}

/** Puts one of `kinds` near a building, as the player would. */
function placeBy(state: GameState, home: Building, kind: BuildingKind): void {
  const def = BUILDINGS[kind];
  for (let r = 0; r <= 9; r++) {
    for (let y = home.y - r; y <= home.y + r; y++) {
      for (let x = home.x - r; x <= home.x + r; x++) {
        const far = Math.hypot(x + def.w / 2 - home.x - 1, y + def.h / 2 - home.y - 1);
        if (far <= REQUEST_NEAR && placementError(state, kind, x, y) === null) {
          placeBuilding(state, kind, x, y);
          return;
        }
      }
    }
  }
  throw new Error(`no room for ${kind}`);
}

/** How the player grants each kind of wish. A new kind needs its line here. */
const DOES: Record<RequestKind, (state: GameState, r: Request) => void> = {
  supper: (s, r) => { giveRequest(s, r.id); },
  repairs: (s, r) => { giveRequest(s, r.id); },
  doorstep: (s, r) => { giveRequest(s, r.id); },
  parcel: (s, r) => { giveRequest(s, r.id); },
  lesson: (s, r) => { giveRequest(s, r.id); },
  swap: (s) => { swapWithMerchant(s); },
  fish: (s, r) => { s.waterside.caught += r.need; },
  harvest: (s, r) => { s.stats.harvested += r.need; },
  season: (s, r) => { s.stats.seasonal += r.need; },
  collect: (s, r) => { s.stats.collected += r.need; },
  my_home: (s, r) => { upgradeBuilding(s, r.target); finishImprovement(s, s.byId.get(r.target)!); },
  old_walls: (s, r) => { upgradeBuilding(s, r.target); finishImprovement(s, s.byId.get(r.target)!); },
  seat: (s, r) => { placeBy(s, s.byId.get(r.home)!, 'bench'); },
  light: (s, r) => { placeBy(s, s.byId.get(r.home)!, 'lamp'); },
  flowers: (s, r) => { placeBy(s, s.byId.get(r.home)!, 'flowerbed'); },
  tree: (s, r) => { placeBy(s, s.byId.get(r.home)!, 'tree_oak'); },
  new_seat: (s, r) => { placeBy(s, s.byId.get(r.home)!, 'picnic_blanket'); },
  new_light: (s, r) => { placeBy(s, s.byId.get(r.home)!, 'lantern_post'); },
  new_flowers: (s, r) => { placeBy(s, s.byId.get(r.home)!, 'rose_bush'); },
  new_tree: (s, r) => { placeBy(s, s.byId.get(r.home)!, 'tree_apple'); },
  path: (s, r) => { const h = s.byId.get(r.home)!; placeBuilding(s, 'road', h.x, h.y + BUILDINGS[h.kind].h); },
  water: (s, r) => { placeBy(s, s.byId.get(r.home)!, 'well'); recompute(s); },
  shops: (s, r) => { placeBy(s, s.byId.get(r.home)!, 'market'); recompute(s); },
  sowing: (s) => { assignCrop(s, s.buildings.find((b) => b.kind === 'field' && !b.assign)!.id, 'wheat'); },
};

const ART = Object.keys(import.meta.glob('../art/models/*.glb'));

describe('the kinds of wish', () => {
  it('are at least twelve, in few plain words, of one to five minutes, each with a picture', () => {
    expect(KINDS.length).toBeGreaterThanOrEqual(12);
    for (const kind of KINDS) {
      const { text, emoji, minutes } = REQUESTS[kind];
      expect(text.length, kind).toBeLessThanOrEqual(48);
      expect(text, kind).toMatch(/^[A-Z].*\.$/);
      expect(iconName(emoji), kind).not.toBe('unknown');
      expect(minutes, kind).toBeGreaterThanOrEqual(1);
      expect(minutes, kind).toBeLessThanOrEqual(5);
    }
  });

  it('can each be asked for, and granted by doing it, once', () => {
    for (const kind of KINDS) {
      const state = village();
      const warming = REQUESTS[kind].during === 'newHome';
      if (warming) state.requests.newHome = state.buildings.find((b) => b.kind === 'cottage')!.id;
      else if (REQUESTS[kind].during) visitors(state);
      learn(state, 'plough');
      learn(state, 'seed_drill');
      const r = wish(state, kind);
      const slot = state.requests.slots[0]!;
      slot.request = r;
      const text = requestText(state, r);
      expect(text, kind).not.toMatch(/[{}]|undefined/);
      expect(state.citizens.find((c) => c.id === r.citizen)?.home, kind).toBe(r.home);
      const { filled } = state.stats;
      const { xp } = state;
      if (r.what === null) {
        stepRequests(state);
        expect(slot.request, `${kind} is granted before anything is done`).toBe(r);
        expect(requestHave(state, r), kind).toBe(0);
      }
      DOES[kind](state, r);
      if (r.what === null) expect(requestHave(state, r), kind).toBe(r.need);
      stepRequests(state);
      expect(slot.request, kind).toBeNull();
      expect(state.stats.filled, kind).toBe(filled + 1);
      expect(state.xp, kind).toBeGreaterThanOrEqual(xp + r.xp);
      expect(state.events.filter((e) => e.type === 'request'), kind).toEqual([{ type: 'request', request: r, gift: warming ? REQUEST_GIFTS[r.id % REQUEST_GIFTS.length] : null }]);
      expect(giveRequest(state, r.id), kind).toBeNull();
    }
  });
});

describe('who wishes for what', () => {
  it('is three different villagers with three different wishes, each about their own home', () => {
    const state = village();
    pass(state, 2);
    const wishes = requestsOf(state);
    expect(wishes).toHaveLength(REQUEST_SLOTS);
    expect(new Set(wishes.map((w) => w.citizen)).size).toBe(REQUEST_SLOTS);
    expect(new Set(wishes.map((w) => w.kind)).size).toBe(REQUEST_SLOTS);
    for (const w of wishes) {
      const c = state.citizens.find((o) => o.id === w.citizen)!;
      expect(c.home).toBe(w.home);
      expect(requestOf(state, c.id)).toEqual(w);
      expect(state.byId.has(w.building)).toBe(true);
      c.hidden = false;
      c.x = 12.5;
      expect(requestOf(state, c.id)!.x).toBe(12.5);
    }
    const quiet = state.citizens.find((c) => !wishes.some((w) => w.citizen === c.id))!;
    expect(requestOf(state, quiet.id)).toBeNull();
  });

  it('is one villager at first, then two, and three from twelve villagers on, never more than there are homes', () => {
    const state = village();
    /** Cottages with this many villagers in all, and no wish yet. */
    const settle = (homes: number, people: number): void => {
      for (const c of [...state.citizens]) removeCitizenOf(state, c.home);
      const cottages = state.buildings.filter((b) => b.kind === 'cottage');
      for (const b of cottages.slice(homes)) state.buildings.splice(state.buildings.indexOf(b), 1), state.byId.delete(b.id);
      cottages.forEach((b, i) => { b.residents = 0; if (i < homes) for (let n = 0; n < Math.ceil((people - i) / homes); n++) { b.residents++; spawnCitizen(state, b); } });
      state.rev++;
      recompute(state);
      for (const s of state.requests.slots) Object.assign(s, { request: null, readyAt: 0, was: null });
      state.stats.filled = 0;
    };
    const most = (seconds: number): number => {
      let n = 0;
      for (let i = 0; i < seconds; i++) { state.time++; stepRequests(state); n = Math.max(n, requestsOf(state).length); }
      return n;
    };
    settle(3, 11);
    expect(most(300)).toBe(1);
    // It is one that a beginner can grant.
    const first = state.requests.slots.find((s) => s.request)!.request!;
    expect(first.kind).toBe(REQUEST_WELCOME);
    expect(first.need).toBeLessThanOrEqual(2 * CROPS.wheat.food);
    fill(state);
    expect(giveRequest(state, first.id)).not.toBeNull();
    // The next ones come with a while between them.
    const came: number[] = [];
    for (let i = 0, n = 0; i < 300; i++) {
      state.time++;
      stepRequests(state);
      const now = requestsOf(state).length;
      expect(now).toBeLessThanOrEqual(2);
      if (now > n) came.push(...Array.from({ length: now - n }, () => state.time));
      n = now;
    }
    expect(new Set(came).size).toBe(came.length);
    expect(mostRequests(state)).toBe(2);
    // One that goes away opens the way for others as well as one that is granted.
    settle(3, 12);
    expect(most(REQUEST_STAY - 10)).toBe(1);
    expect(most(300)).toBe(3);
    settle(2, 8);
    state.stats.filled = 1;
    expect(most(300)).toBe(2);
    settle(1, 4);
    state.stats.filled = 1;
    expect(most(300)).toBe(1);
  });

  it('is never the same kind twice in a row, and never one somebody has', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const state = village(1, seed);
      const { slots } = state.requests;
      let came: RequestKind | null = null;
      const were: (RequestKind | null)[] = slots.map(() => null);
      let ids = slots.map(() => 0);
      for (let t = 0; t < 900; t++) {
        // Some are granted at once, some together, some go away.
        state.time += 7;
        if (t % 5 === 0) for (const s of slots) if (s.request && (s.request.id + t) % 3) s.request.until = 0;
        stepRequests(state);
        const fresh = slots.filter((s, i) => s.request && s.request.id !== ids[i]).sort((a, b) => a.request!.id - b.request!.id);
        for (const s of fresh) {
          const i = slots.indexOf(s);
          expect(s.request!.kind).not.toBe(came);
          expect(s.request!.kind).not.toBe(were[i]);
          came = were[i] = s.request!.kind;
        }
        ids = slots.map((s) => s.request?.id ?? 0);
        const open = slots.flatMap((s) => (s.request ? [s.request.kind] : []));
        expect(new Set(open).size).toBe(open.length);
      }
      expect(came).not.toBeNull();
    }
  });

  it('is nothing in a village without villagers', () => {
    const state = newGame(5);
    pass(state, 30);
    if (state.population === 0) expect(requestsOf(state)).toEqual([]);
    expect(state.requests.slots).toHaveLength(REQUEST_SLOTS);
  });

  it('never asks for more than a third of the store, nor for goods the village cannot make', () => {
    for (let era = 0; era < ERAS.length; era++) {
      const state = village(era);
      for (const b of state.buildings.filter((o) => o.kind === 'stonecutter_yard')) state.buildings.splice(state.buildings.indexOf(b), 1);
      state.rev++;
      recompute(state);
      for (const level of [1, 5, 10]) {
        state.level = level;
        for (let i = 0; i < 60; i++) {
          const r = makeRequest(state);
          if (!r?.what) continue;
          expect(r.what).not.toBe('stone');
          expect(r.need).toBeLessThanOrEqual(limitOf(state, r.what) * REQUEST_MAX_SHARE);
          expect(r.coins).toBeGreaterThan(r.need * VALUE[r.what]);
        }
      }
    }
  });

  it('never asks for what the village cannot do yet', () => {
    const state = village(0);
    state.level = 1;
    state.coins = 0;
    state.wood = state.stone = 0;
    for (const b of [...state.buildings]) if (b.kind === 'jetty') state.buildings.splice(state.buildings.indexOf(b), 1);
    state.rev++;
    recompute(state);
    const seen = new Set<RequestKind>();
    for (let i = 0; i < 600; i++) {
      const r = makeRequest(state);
      if (r) seen.add(r.kind);
    }
    // No level for lamps, seats or flowers, nothing to fish from, nobody visiting, nothing learned, no coins to improve with.
    for (const kind of ['light', 'seat', 'flowers', 'fish', 'swap', 'parcel', 'lesson', 'sowing', 'my_home', 'old_walls', 'shops'] as const) expect(seen, kind).not.toContain(kind);
    expect(seen).toContain('supper');
    // Only work that is done within minutes.
    const town = village(2);
    for (let i = 0; i < 300; i++) {
      const r = makeRequest(town);
      if (r?.target) expect(improveSeconds(BUILDINGS[town.byId.get(r.target)!.kind].upgradeTo!)).toBeLessThanOrEqual(REQUEST_IMPROVE_SECONDS);
    }
  });

  it('leans towards what the next town hall needs', () => {
    const state = village(1);
    const count = (): Record<string, number> => {
      const out: Record<string, number> = {};
      for (let i = 0; i < 800; i++) {
        const { kind } = makeRequest(state)!;
        out[kind] = (out[kind] ?? 0) + 1;
      }
      return out;
    };
    const behind = leftBehind(state).flatMap((g) => g.behind);
    expect(behind.length).toBeGreaterThan(0);
    const before = count();
    expect(before.my_home! + before.old_walls!).toBeGreaterThan(3 * before.supper!);
    // What the hall is short of is seldom asked for: the stock is the player's to save.
    state.wood = 5;
    expect(count().repairs ?? 0).toBeLessThan(before.repairs!);
  });
});

describe('what a wish gives', () => {
  it('pays more with the Travellers\u2019 Inn: for the work and what is brought, never for what clearing it again loses', () => {
    const seen = { bring: 0, other: 0 };
    for (let k = 0; k < 400; k++) {
      const [bare, inn] = [village(2), village(2)];
      bare.rng = inn.rng = (k * 7919 + 13) >>> 0;
      inn.landmarks.travellers_inn = FINISHED;
      const [a, b] = [makeRequest(bare)!, makeRequest(inn)!];
      expect(b.kind).toBe(a.kind);
      const { ask, minutes } = REQUESTS[a.kind];
      const work = minutes * (REQUEST_MINUTE_BASE + REQUEST_MINUTE_PER_LEVEL * payLevel(bare));
      const paid = ask.do === 'bring' ? a.coins : work;
      expect(Math.abs(b.coins - a.coins - paid * LANDMARKS.travellers_inn.gift.effect.by), a.kind).toBeLessThanOrEqual(1);
      seen[ask.do === 'bring' ? 'bring' : 'other']++;
    }
    expect(Math.min(seen.bring, seen.other)).toBeGreaterThan(10);
  });

  it('is coins, experience and happier homes for a while, and more wishes make it last', () => {
    const state = village();
    const give = (): void => {
      const slot = state.requests.slots[0]!;
      fill(state);
      slot.request = wish(state, 'supper');
      state[slot.request.what!] = slot.request.need;
      const { coins, xp } = state;
      const r = slot.request;
      expect(toGive(state)).toBe(1);
      expect(giveRequest(state, r.id)).toBe(r);
      expect(state[r.what!]).toBe(0);
      expect(state.coins).toBe(coins + r.coins);
      expect(state.xp).toBeGreaterThanOrEqual(xp + r.xp);
      expect(toGive(state)).toBe(0);
    };
    expect(gladness(state)).toBe(0);
    give();
    expect(gladness(state)).toBe(REQUEST_HAPPINESS);
    expect(state.requests.gladUntil).toBe(state.time + REQUEST_GLAD_SECONDS);
    for (let i = 0; i < 6; i++) give();
    expect(state.requests.gladUntil).toBe(state.time + REQUEST_GLAD_MAX);
    state.time += REQUEST_GLAD_MAX;
    expect(gladness(state)).toBe(0);
  });

  it('takes nothing when the store holds too little', () => {
    const state = village();
    const r = wish(state, 'supper');
    state.requests.slots[0]!.request = r;
    state.food = r.need - 1;
    expect(canGive(state, r)).toBe(false);
    expect(giveRequest(state, r.id)).toBeNull();
    expect(state.food).toBe(r.need - 1);
  });

  it(`is a present by the villager's home every ${REQUEST_GIFT_EVERY} wishes, which nobody sells and nothing comes back for`, () => {
    const state = village();
    const got: BuildingKind[] = [];
    state.stats.filled = 0;
    for (let i = 1; i <= REQUEST_GIFT_EVERY * REQUEST_GIFTS.length; i++) {
      fill(state);
      const r = wish(state, i % 2 ? 'supper' : 'repairs');
      state.requests.slots[0]!.request = r;
      state[r.what!] = r.need;
      const before = state.buildings.length;
      giveRequest(state, r.id);
      expect(state.buildings.length - before).toBe(i % REQUEST_GIFT_EVERY ? 0 : 1);
      if (i % REQUEST_GIFT_EVERY) continue;
      const gift = state.buildings[state.buildings.length - 1]!;
      const home = state.byId.get(r.home)!;
      expect(Math.hypot(gift.x - home.x, gift.y - home.y)).toBeLessThanOrEqual(REQUEST_NEAR + 2);
      expect(refundOf(state, gift)).toEqual({ coins: 0, wood: 0, stone: 0 });
      got.push(gift.kind);
    }
    expect(got).toEqual([...REQUEST_GIFTS]);
    for (const kind of REQUEST_GIFTS) {
      expect(BUILDINGS[kind].category).toBeNull();
      expect(BUILDINGS[kind].gift).toBe(true);
      // Drawn from pieces of others, or with a model of its own.
      expect(STAND_INS[kind] !== undefined || ART.includes(`../art/models/${kind}.glb`), kind).toBe(true);
      expect(placeBuilding(state, kind, 5, 5)).toBeNull();
    }
    // They stay through a save, even a hand-carried one.
    expect(reload(state)!.buildings.filter((b) => BUILDINGS[b.kind].gift).map((b) => b.kind)).toEqual(got);
  });
});

describe('a house-warming', () => {
  const warm = (kind: RequestKind | undefined): boolean => !!kind && REQUESTS[kind].during === 'newHome';
  const warming = (state: GameState): Request[] => state.requests.slots.flatMap((s) => (warm(s.request?.kind) ? [s.request!] : []));
  /** Improves a home there and then. */
  const improve = (state: GameState, home: Building): void => {
    fill(state);
    state.coins = 1e6;
    expect(upgradeBuilding(state, home.id)).not.toBeNull();
    finishImprovement(state, home);
  };
  /** Lets half an hour go by, granting nothing, and says how many there were at once at most. */
  function most(state: GameState): number {
    let n = 0;
    for (let i = 0; i < 1800; i++) {
      state.time++;
      stepRequests(state);
      n = Math.max(n, warming(state).length);
    }
    return n;
  }

  it('comes only from a home improved in the last two ages, once, and one at a time', () => {
    for (const era of [4, 5, 6]) {
      const state = village(era);
      const homes = state.buildings.filter((b) => b.kind === 'cottage');
      expect(most(state)).toBe(0);
      let came = 0;
      let id = 0;
      for (const home of homes) {
        improve(state, home);
        expect(state.requests.newHome).toBe(era < REQUEST_NEW_HOME_ERA ? 0 : home.id);
        for (let i = 0; i < 1800; i++) {
          state.time++;
          stepRequests(state);
          const now = warming(state);
          expect(now.length).toBeLessThanOrEqual(1);
          if (!now[0] || now[0].id === id) continue;
          id = now[0].id;
          came++;
          expect(now[0].home).toBe(home.id);
          expect(state.citizens.find((c) => c.id === now[0]!.citizen)!.home).toBe(home.id);
          expect(state.requests.newHome).toBe(0);
        }
      }
      if (era < REQUEST_NEW_HOME_ERA) expect(came).toBe(0);
      else expect(came).toBeGreaterThan(homes.length / 2);
      expect(came).toBeLessThanOrEqual(homes.length);
    }
  });

  it('asks for one thing more, whatever stands there, and gives a present that stays by that home', () => {
    const state = village(6);
    const home = state.buildings.find((b) => b.kind === 'cottage')!;
    for (let i = 0; i < 3; i++) placeBy(state, home, 'bench');
    state.requests.newHome = home.id;
    const r = wish(state, 'new_seat');
    state.requests.slots[0]!.request = r;
    expect(requestHave(state, r)).toBe(0);
    placeBy(state, home, 'bench');
    const { filled } = state.stats;
    stepRequests(state);
    expect(state.stats.filled).toBe(filled + 1);
    const gift = state.buildings.at(-1)!;
    expect(REQUEST_GIFTS).toContain(gift.kind);
    expect(Math.hypot(gift.x - home.x, gift.y - home.y)).toBeLessThanOrEqual(REQUEST_NEAR + 2);
  });

  it('keeps the present for the player when there is no room by the home', () => {
    const state = village(6);
    const home = state.buildings.find((b) => b.kind === 'cottage')!;
    state.requests.newHome = home.id;
    const r = wish(state, 'new_tree');
    state.requests.slots[0]!.request = r;
    placeBy(state, home, 'tree_oak');
    for (let y = home.y - 6; y <= home.y + 7; y++) for (let x = home.x - 6; x <= home.x + 7; x++) if (placementError(state, 'road', x, y, true) === null) insertBuilding(state, 'road', x, y);
    stepRequests(state);
    const kind = REQUEST_GIFTS[r.id % REQUEST_GIFTS.length]!;
    expect(state.events.at(-1)).toMatchObject({ type: 'request', gift: kind, waits: true });
    expect(state.ships.gifts[kind]).toBe(1);
    expect(placeBuilding(state, kind, 5, 5)).not.toBeNull();
  });

  it('is still to come after a save, and is forgotten with its home', () => {
    const state = village(6);
    const home = state.buildings.find((b) => b.kind === 'cottage')!;
    expect(serialize(state, 0).rq).not.toHaveProperty('n');
    state.requests.newHome = home.id;
    expect(reload(state)!.requests.newHome).toBeGreaterThan(0);
    const save = copy(serialize(state, 0)) as SaveData;
    save.rq!.n = 999_999;
    expect(deserialize(save, true)!.requests.newHome).toBe(0);
    save.rq!.n = -1;
    expect(deserialize(save, true)).toBeNull();
  });
});

describe('a wish nobody grants', () => {
  it('goes away and takes nothing with it, and somebody else has another', () => {
    const state = village();
    const r = wish(state, 'supper');
    const slot = state.requests.slots[0]!;
    slot.request = r;
    for (const s of state.requests.slots.slice(1)) s.readyAt = 1e9;
    const { coins, food, xp } = state;
    state.time = r.until - 1;
    stepRequests(state);
    expect(slot.request).toBe(r);
    state.time = r.until;
    stepRequests(state);
    expect(slot.request).toBeNull();
    expect([state.coins, state.food, state.xp, state.stats.filled, gladness(state)]).toEqual([coins, food, xp, 1, 0]);
    // One of the first wishes: the next comes sooner than later on.
    state.time += REQUEST_GAP_FIRST - 1;
    stepRequests(state);
    expect(slot.request).toBeNull();
    state.time += 1;
    stepRequests(state);
    expect(slot.request).not.toBeNull();
    expect(slot.request!.kind).not.toBe('supper');
  });

  it('waits for work that has begun', () => {
    const state = village();
    const r = wish(state, 'my_home');
    const slot = state.requests.slots[0]!;
    slot.request = r;
    expect(upgradeBuilding(state, r.target)).not.toBeNull();
    state.time = r.until + 5;
    stepRequests(state);
    expect(slot.request).toBe(r);
    finishImprovement(state, state.byId.get(r.target)!);
    stepRequests(state);
    expect(slot.request).toBeNull();
    expect(state.stats.filled).toBe(2);
  });

  it('goes with the villager, and with the building it is about', () => {
    const state = village();
    for (const s of state.requests.slots) s.readyAt = Infinity;
    const slot = state.requests.slots[0]!;
    const r = wish(state, 'tree');
    slot.request = r;
    while (state.citizens.some((c) => c.id === r.citizen)) removeCitizenOf(state, r.home);
    stepRequests(state);
    expect(slot.request).toBeNull();
    const other = wish(state, 'old_walls');
    slot.request = other;
    state.byId.delete(other.target);
    stepRequests(state);
    expect(slot.request).toBeNull();
    expect(state.stats.filled).toBe(1);
  });
});

describe('saves', () => {
  it('keep every wish with the same villager, and nothing happens while the game is closed', () => {
    const state = village();
    visitors(state);
    learn(state, 'seed_drill');
    for (let n = 0; n < 12; n++) {
      pass(state, REQUEST_STAY / 3 + 7);
      const again = reload(state)!;
      expect(again.requests).toEqual(state.requests);
      expect(requestsOf(again).map((w) => [w.text, w.citizen, w.home, w.left])).toEqual(requestsOf(state).map((w) => [w.text, w.citizen, w.home, w.left]));
      for (const { request: r } of again.requests.slots) {
        if (!r) continue;
        const c = again.citizens.find((o) => o.id === r.citizen)!;
        expect(c.home).toBe(r.home);
        expect(villagerName(c.id, again.seed)).toBe(villagerName(r.citizen, state.seed));
      }
      expect(new Set(again.citizens.map((c) => c.id)).size).toBe(again.citizens.length);
      // Every wish can still be told and stepped.
      stepEconomy(again, 1);
    }
  });

  it('are refused by the strict loader when broken, and mended by the plain one', () => {
    const state = village();
    pass(state, 2);
    const good = copy(serialize(state, 0));
    expect(deserialize(copy(good), true)).not.toBeNull();
    const wishAt = (d: SaveData): unknown[] => d.rq!.s[0]![1] as unknown as unknown[];
    const breaks: ((d: SaveData) => void)[] = [
      (d) => { wishAt(d)[1] = 'moon'; },
      (d) => { wishAt(d)[2] = 1e9; },
      (d) => { wishAt(d)[3] = 424242; },
      (d) => { wishAt(d)[4] = 0; },
      (d) => { wishAt(d)[8] = 'gold'; },
      (d) => { d.rq!.s[1]![1] = copy(d.rq!.s[0]![1]); },
      (d) => { d.rq!.s.pop(); },
      (d) => { (d.rq as { l: unknown }).l = 'moon'; },
    ];
    for (const [i, breakIt] of breaks.entries()) {
      const bad = copy(good);
      breakIt(bad);
      expect(deserialize(copy(bad), true), `break ${i}`).toBeNull();
      const mended = deserialize(copy(bad), false);
      expect(mended, `break ${i}`).not.toBeNull();
      expect(mended!.requests.slots).toHaveLength(REQUEST_SLOTS);
      pass(mended!, 60);
    }
    for (const raw of [5, [], { s: 3, l: 0, g: 0 }, { s: [[0, 7, 0]], l: 0, g: 0 }, { s: [], l: 0, g: -1 }]) {
      expect(deserialize({ ...copy(good), rq: raw } as unknown as SaveData, false)).toBeNull();
    }
  });
});

describe('a save with an order board', () => {
  /** The save as the game before wishes would have written it. */
  const before = (state: GameState, orders: [string, number, number][]): SaveData => {
    const { rq: _, ...d } = copy(serialize(state, 0));
    return { ...d, o: orders.map(([what, count, coins], i) => [0, [900 + i, coins, 7, [what, count]]]) };
  };

  it('turns its orders into wishes for as much a piece, and pays out the gain of the rest', () => {
    const state = village();
    const third = Math.floor(limitOf(state, 'food') * REQUEST_MAX_SHARE);
    const loaded = deserialize(before(state, [['food', third * 2, 1000], ['wood', 10, 60], ['wood', 20, 110]]), true)!;
    const wishes = loaded.requests.slots.map((s) => s.request);
    expect(wishes.map((r) => r && [r.kind, r.need, r.coins])).toEqual([['supper', third, 500], ['repairs', 10, 60], null]);
    for (const r of wishes) if (r) expect(loaded.citizens.find((c) => c.id === r.citizen)?.home).toBe(r.home);
    // The half cut off the first gained 1000 − its worth; the second order for wood gained 110 − 60.
    const gain = Math.round((1000 - third * 2 * VALUE.food) / 2) + (110 - 20 * VALUE.wood);
    expect(loaded.coins).toBe(state.coins + gain);
    for (const what of STORES) expect(loaded[what]).toBe(state[what]);
    expect(loaded.nextOrderId).toBeGreaterThan(902);
    // What it says now loads as any other.
    expect(reload(loaded)!.requests).toEqual(loaded.requests);
  });

  it('pays everything out when nobody lives there', () => {
    const state = village();
    for (const b of state.buildings) b.residents = 0;
    const loaded = deserialize(before(state, [['stone', 5, 90]]), true)!;
    expect(requestsOf(loaded)).toEqual([]);
    expect(loaded.coins).toBe(state.coins + 90 - 5 * VALUE.stone);
  });

  const FILES = import.meta.glob<string>('./fixtures/before-research-*.json', { query: '?raw', import: 'default', eager: true });
  for (const [file, raw] of Object.entries(FILES)) {
    it(`loads ${file.split('/').pop()} both ways, loses nothing and plays on`, () => {
      const save = JSON.parse(raw) as SaveData;
      for (const strict of [true, false]) {
        const state = deserialize(copy(save), strict)!;
        expect(state).not.toBeNull();
        expect(state.coins).toBeGreaterThanOrEqual(save.coins);
        expect(state.stats.filled).toBe(save.stats.filled);
        const wanted = new Set(save.o!.flatMap(([, order]) => (order ? [order[3]![0]] : [])));
        expect(requestsOf(state).map((w) => w.what)).toEqual([...wanted]);
        pass(state, 120);
        expect(requestsOf(state).length).toBeGreaterThan(0);
        expect(reload(state)!.requests).toEqual(state.requests);
      }
    });
  }
});

