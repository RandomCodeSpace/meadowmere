// Four resources: where each comes from, the one limit they share, the helpers
// that raise them; and that nothing can be had twice or out of nothing.

import { describe, expect, it } from 'vitest';
import {
  AGES, BASE_KIND, BASE_STORAGE, BUILDINGS, CANAL_DIG_SECONDS, CROPS, CROP_ORDER, EAT_SECONDS, ERAS, LEVEL_OF, MATERIALS, MAX_HELP, MAX_LEVEL, REFUND,
  RESOURCES, RESOURCE_INFO, STORES, VALUE, builtAs, isKind, type BuildingDef, type BuildingKind, type Stored,
} from '../src/sim/defs';
import { finishDig } from '../src/sim/citizens';
import { QUESTS } from '../src/sim/quests';
import { EATEN_PER_MINUTE, flows, helpText, makersOf, refundText } from '../src/sim/resources';
import { recompute, wealth } from '../src/sim/sim';
import {
  amountOf, buildLimit, cancelOrFillCanal, collectProduce, emptyState, harvestCrop, insertBuilding, markCanal, newGame, paidFor, placeBuilding,
  plantCrop, random, refreshCapacity, refundOf, removeBuilding, roomFor, tileIndex, waitsForRoom,
  type GameState,
} from '../src/sim/state';
import { makeDeal, swapWithMerchant } from '../src/sim/trade';
import { improve, pass } from './helpers';

const ALL = Object.values(BUILDINGS);

/** Room in the store of a village in `era` with nothing but its hall. */
const roomOf = (era: number): number => BASE_STORAGE + (BUILDINGS[ERAS[era]!.hall].storage ?? 0);
/** The first age a level of a building stands in. */
const eraOf = (kind: BuildingKind): number => LEVEL_OF[kind] - 1;

/** Flat, dry, empty ground in the last era or another, rich, at the top level. */
function flat(era = AGES - 1): GameState {
  const state = emptyState(9);
  state.water.fill(0);
  state.level = MAX_LEVEL;
  state.era = era;
  state.coins = 1e6;
  for (const what of STORES) state[what] = 1e5;
  recompute(state);
  return state;
}

/** Everything the player has, in coins: the purse, the store, and what clearing the village would give. */
function worth(state: GameState): number {
  let sum = wealth(state);
  for (const b of state.buildings) {
    const back = refundOf(state, b);
    sum += back.coins + back.wood * VALUE.wood + back.stone * VALUE.stone;
  }
  return sum;
}

const canStandAnywhere = (def: BuildingDef): boolean => def.category !== null && !def.region && !def.beside && !def.onWater && def.kind !== 'canal';

describe('the four resources', () => {
  it('are coins, food, wood and stone, each with where it comes from and what it is for', () => {
    expect(RESOURCES).toEqual(['coins', 'food', 'wood', 'stone']);
    for (const what of RESOURCES) {
      const info = RESOURCE_INFO[what];
      expect(info.kind).toBe(what);
      for (const words of [info.from, info.use]) expect(words.length, what).toBeGreaterThan(20);
      expect(makersOf(what).length, what).toBeGreaterThan(1);
    }
    expect(makersOf('food')).toEqual(expect.arrayContaining(['field', 'coop', 'cow_pen', 'duck_house', 'fishing_dock', 'fish_pond', 'berry_bush', 'forager_hut']));
    expect(makersOf('wood').every((k) => BASE_KIND[k] === 'woodcutter_lodge')).toBe(true);
    expect(new Set(makersOf('stone').map((k) => BASE_KIND[k]))).toEqual(new Set(['stonecutter_yard', 'quarry']));
    expect(new Set(makersOf('coins').map((k) => BASE_KIND[k]))).toEqual(new Set(['sheep_pen', 'basket_weaver', 'mine']));
  });

  it('come one at a time: a building makes one thing or helps one thing, never both', () => {
    for (const def of ALL) {
      expect(!!def.produce && !!def.helps, def.kind).toBe(false);
      if (def.produce) expect(RESOURCES, def.kind).toContain(def.produce.gives);
    }
  });

  it('share one limit, and no batch or harvest is ever too big for the smallest store of its age', () => {
    const state = newGame(3);
    expect(state.storage).toBe(BASE_STORAGE);
    for (const what of STORES) {
      state[what] = 0;
      expect(roomFor(state, what)).toBe(BASE_STORAGE);
    }
    for (const def of ALL) if (def.produce && def.produce.gives !== 'coins') expect(def.produce.amount * (1 + MAX_HELP), def.kind).toBeLessThanOrEqual(roomOf(eraOf(def.kind)));
    const best = Math.max(...CROP_ORDER.map((kind) => CROPS[kind].food));
    for (const def of ALL) {
      if (!isKind(def.kind, 'field')) continue;
      const era = eraOf(def.kind);
      // As far as the helpers of the age go: a hamlet has a windmill at most.
      const helped = Math.min(MAX_HELP, ALL.filter((d) => d.helps?.what === 'fields' && d.category && (d.era ?? 0) <= era)
        .reduce((sum, d) => sum + (buildLimit(d.kind, era) ?? Infinity) * BUILDINGS[builtAs(d.kind, era)].helps!.bonus, 0));
      expect(best * (1 + (def.crops ?? 0) + helped), def.kind).toBeLessThanOrEqual(roomOf(era));
    }
  });

  it('come in and go out at a rate the interface can show', () => {
    const state = flat();
    const field = insertBuilding(state, 'field', 4, 4);
    insertBuilding(state, 'woodcutter_lodge', 10, 4);
    insertBuilding(state, 'cottage_3', 20, 4).residents = 6;
    field.crop = { kind: 'corn', plantedAt: 0 };
    state.food = state.wood = 0;
    recompute(state);
    const now = flows(state);
    expect(EATEN_PER_MINUTE).toBe(60 / EAT_SECONDS);
    expect(now.food.use).toBe(6 * EATEN_PER_MINUTE);
    // Corn gives its harvest every growing time, give or take the season and the rain.
    const usual = (CROPS.corn.food * 60) / CROPS.corn.growTime;
    expect(now.food.income).toBeGreaterThan(usual * 0.5);
    expect(now.food.income).toBeLessThan(usual * 2);
    const lodge = BUILDINGS.woodcutter_lodge.produce!;
    expect(now.wood).toEqual({ income: (lodge.amount * 60) / lodge.seconds, use: 0 });
    expect(now.stone).toEqual({ income: 0, use: 0 });
    // A producer that waits for room brings nothing.
    state.wood = state.storage;
    pass(state, lodge.seconds + 1);
    expect(flows(state).wood.income).toBe(0);
  });
});

describe('helpers', () => {
  const HELPERS = ALL.filter((def) => def.helps);

  it('each say what they do in one number', () => {
    expect(new Set(HELPERS.map((d) => BASE_KIND[d.kind]))).toEqual(new Set(['windmill', 'water_mill', 'sawmill', 'bakery', 'beehive', 'haystack']));
    expect(helpText(BUILDINGS.sawmill.helps!, 0)).toBe('50% more wood');
    expect(helpText(BUILDINGS.beehive.helps!, 0)).toBe('25% more food from fields within 4 tiles');
    for (const def of HELPERS) {
      expect(helpText(def.helps!, 0), def.kind).toMatch(/^\d+% more /);
      if (def.upgradeTo) expect(BUILDINGS[def.upgradeTo].helps!.bonus, def.kind).toBeGreaterThan(def.helps!.bonus);
    }
  });

  it('raise what they help by that number, all together by no more than the limit', () => {
    const maker: Partial<Record<string, BuildingKind>> = { fields: 'field', pens: 'coop', wood: 'woodcutter_lodge', stone: 'quarry' };
    for (const def of HELPERS) {
      const helps = def.helps!;
      const state = flat();
      const kind = maker[helps.what];
      if (!kind) {
        insertBuilding(state, def.kind, 20, 20);
        recompute(state);
        expect(state.taxBonus).toBe(helps.bonus);
        continue;
      }
      const near = insertBuilding(state, kind, 22, 20);
      const far = insertBuilding(state, kind, 40, 40);
      for (const b of [near, far]) if (kind === 'field') b.crop = { kind: 'pumpkin', plantedAt: 0 };
      recompute(state);
      const plain = amountOf(near);
      insertBuilding(state, def.kind, 20, 20);
      recompute(state);
      expect(amountOf(near), def.kind).toBe(Math.round(plain * (1 + helps.bonus)));
      expect(amountOf(far), def.kind).toBe(helps.radius ? plain : Math.round(plain * (1 + helps.bonus)));
      for (let i = 0; i < 9; i++) insertBuilding(state, def.kind, 20 + 3 * i, 60);
      recompute(state);
      expect(amountOf(near), def.kind).toBeLessThanOrEqual(plain * (1 + MAX_HELP));
    }
  });
});

describe('nothing comes of nothing', () => {
  it('building and clearing pays experience and counts once, and never gives back more than was paid', () => {
    for (const def of ALL.filter(canStandAnywhere)) {
      const state = flat();
      let xp = 0;
      // No goal pays in between.
      state.quest = QUESTS.length;
      for (let round = 0; round < 3; round++) {
        const before = worth(state);
        const b = placeBuilding(state, def.kind, 20, 20)!;
        expect(b, def.kind).not.toBeNull();
        // Take the site through to the end without anything else happening.
        if (b.construction) {
          state.time = b.construction.startedAt + BUILDINGS[builtAs(def.kind, state.era)].buildSeconds! - 0.5;
          pass(state, 1);
        }
        expect(b.kind).toBe(builtAs(def.kind, state.era));
        if (round === 0) xp = state.xp;
        expect(removeBuilding(state, b.id)).not.toBeNull();
        expect(worth(state), def.kind).toBeLessThanOrEqual(before + 1);
      }
      // One put up at a higher level pays for every level it has.
      expect(xp, def.kind).toBe(ALL.filter((d) => BASE_KIND[d.kind] === def.kind).reduce((sum, d) => sum + d.xp, 0));
      expect(state.xp, def.kind).toBe(xp);
      expect(state.stats.built, def.kind).toBe(1);
    }
  });

  it('a second building of a kind pays again: it is the first time there are two', () => {
    const state = flat();
    const first = placeBuilding(state, 'bandstand', 4, 4)!;
    placeBuilding(state, 'garden', 10, 4);
    expect([state.stats.built, state.xp]).toEqual([2, BUILDINGS.bandstand.xp + BUILDINGS.garden.xp]);
    removeBuilding(state, first.id);
    placeBuilding(state, 'bandstand', 4, 4);
    expect([state.stats.built, state.xp]).toEqual([2, BUILDINGS.bandstand.xp + BUILDINGS.garden.xp]);
  });

  it('an unfinished building gives everything back; a finished one half of all that was paid, improvements too', () => {
    const state = flat(0);
    const had = { coins: state.coins, wood: state.wood, stone: state.stone };
    const site = placeBuilding(state, 'workshop', 4, 4)!;
    expect(site.construction?.kind).toBe('workshop');
    pass(state, BUILDINGS.workshop.buildSeconds! / 2);
    const taxes = state.coins - (had.coins - BUILDINGS.workshop.cost);
    expect(removeBuilding(state, site.id)).toEqual({ coins: BUILDINGS.workshop.cost, wood: BUILDINGS.workshop.wood ?? 0, stone: 0 });
    expect({ coins: state.coins - taxes, wood: state.wood, stone: state.stone }).toEqual(had);
    expect([state.xp, state.stats.built]).toEqual([0, 0]);
    state.era = AGES - 1;

    for (const kind of ['cottage', 'barn', 'coop', 'woodcutter_lodge', 'sawmill', 'market'] as BuildingKind[]) {
      const b = insertBuilding(state, kind, 20, 20);
      const paid = { coins: BUILDINGS[kind].cost, wood: BUILDINGS[kind].wood ?? 0, stone: BUILDINGS[kind].stone ?? 0 };
      while (BUILDINGS[b.kind].upgradeTo) {
        const before = { coins: state.coins, wood: state.wood, stone: state.stone };
        expect(improve(state, b.id), b.kind).not.toBeNull();
        paid.coins += before.coins - state.coins;
        paid.wood += before.wood - state.wood;
        paid.stone += before.stone - state.stone;
        expect(paidFor(state, b.kind), b.kind).toEqual(paid);
        expect(refundOf(state, b), b.kind).toEqual({
          coins: Math.floor(paid.coins * REFUND), wood: Math.floor(paid.wood * REFUND), stone: Math.floor(paid.stone * REFUND),
        });
      }
      removeBuilding(state, b.id);
    }
    expect(refundText({ coins: 1200, wood: 5, stone: 0 }, 0)).toBe('+1,200 🪙 +5 🪵');
    expect(refundText({ coins: 0, wood: 0, stone: 0 }, 0)).toBe('');
  });

  it('improving again after clearing pays no more experience', () => {
    const state = flat();
    const up = (): number => {
      state.era = 0;
      const b = placeBuilding(state, 'cottage', 4, 4)!;
      state.era = 2;
      improve(state, b.id);
      improve(state, b.id);
      const { xp } = state;
      removeBuilding(state, b.id);
      return xp;
    };
    const first = up();
    expect(first).toBe(BUILDINGS.cottage.xp + BUILDINGS.cottage_2.xp + BUILDINGS.cottage_3.xp);
    expect(up()).toBe(first);
  });

  it('clearing a planted field gives the seed back until the crop is ripe', () => {
    for (const crop of CROP_ORDER) {
      const state = flat(0);
      const field = placeBuilding(state, 'field', 4, 4)!;
      const { coins } = state;
      expect(plantCrop(state, field.id, crop)).toBe(true);
      state.time += CROPS[crop].growTime - 1;
      const half = Math.floor(BUILDINGS.field.cost * REFUND);
      expect(refundOf(state, field).coins).toBe(half + CROPS[crop].cost);
      state.time += 1;
      expect(refundOf(state, field).coins).toBe(half);
      state.time -= 1;
      removeBuilding(state, field.id);
      expect(state.coins).toBe(coins + half);
    }
  });

  it('marking, digging and filling a canal pays experience once', () => {
    const state = flat();
    state.water[tileIndex(10, 10)] = 1;
    for (let round = 0; round < 3; round++) {
      const { coins } = state;
      expect(markCanal(state, 11, 10)).toBe(true);
      // Changed her mind: it cost nothing.
      expect(cancelOrFillCanal(state, 11, 10)).toBe(BUILDINGS.canal.cost);
      expect(state.coins).toBe(coins);
      markCanal(state, 11, 10);
      state.canals.get(tileIndex(11, 10))!.progress = CANAL_DIG_SECONDS;
      finishDig(state, tileIndex(11, 10));
      expect(state.xp).toBe(BUILDINGS.canal.xp);
      expect(cancelOrFillCanal(state, 11, 10)).toBe(Math.floor(BUILDINGS.canal.cost * REFUND));
      expect(state.coins).toBeLessThan(coins);
    }
  });

  it('improving a pen just before its batch is ready does not turn it into the bigger one', () => {
    for (const def of ALL) {
      const next = def.upgradeTo && BUILDINGS[def.upgradeTo];
      if (!def.produce || !next?.produce) continue;
      for (const share of [0.25, 0.99, 1, 5]) {
        const state = flat(eraOf(next.kind));
        state.time = 10_000;
        const b = insertBuilding(state, def.kind, 4, 4);
        b.batchStart = state.time - share * def.produce.seconds;
        expect(improve(state, b.id), def.kind).not.toBeNull();
        // What had been made stays made: no less, and no more.
        const made = ((state.time - b.batchStart) / next.produce.seconds) * next.produce.amount;
        expect(made, def.kind).toBeCloseTo(Math.min(1, share) * def.produce.amount, 6);
      }
    }
  });

  it('the merchant never gives as much as he takes, however he is dealt with', () => {
    const state = flat();
    for (let visit = 0; visit < 300; visit++) {
      for (const what of STORES) state[what] = Math.floor(random(state) * state.storage);
      state.era = visit % ERAS.length;
      state.level = 1 + (visit % 10);
      let last = wealth(state);
      state.merchant = { nextAt: 1e9, leavesAt: 1e8, deal: makeDeal(state), dealsLeft: 3 };
      while (swapWithMerchant(state)) {
        expect(wealth(state)).toBeLessThan(last);
        last = wealth(state);
      }
    }
  });

  it('the town hall helps the poor, not those who keep their riches in the store', () => {
    for (const what of STORES) {
      const state = emptyState(2);
      insertBuilding(state, 'townhall', 46, 46);
      state.food = state.wood = state.stone = state.coins = 0;
      pass(state, 60);
      expect(state.coins, what).toBeGreaterThan(0);
      state.coins = 0;
      state[what] = 300;
      pass(state, 60);
      expect(state.coins, what).toBe(0);
    }
  });

  it('no run of quick taps makes the village richer: a thousand at random, with the clock standing still', () => {
    for (const seed of [1, 2, 3]) {
      const state = flat();
      state.rng = seed;
      state.time = 5000;
      state.merchant = { nextAt: 1e9, leavesAt: 1e8, deal: makeDeal(state), dealsLeft: 1000 };
      const kinds = ALL.filter(canStandAnywhere).map((d) => d.kind);
      const pick = <T>(list: readonly T[]): T => list[Math.floor(random(state) * list.length)]!;
      const free = (): [number, number] => [2 + 3 * Math.floor(random(state) * 30), 2 + 3 * Math.floor(random(state) * 30)];
      let last = worth(state);
      let harvested = 0;
      for (let i = 0; i < 1000; i++) {
        const roll = random(state);
        const b = state.buildings.length ? pick(state.buildings) : null;
        if (roll < 0.4 || !b) placeBuilding(state, roll < 0.1 ? 'field' : pick(kinds), ...free());
        else if (roll < 0.55) removeBuilding(state, b.id);
        else if (roll < 0.7) improve(state, b.id);
        else if (roll < 0.85) plantCrop(state, b.id, pick(CROP_ORDER));
        else if (roll < 0.9) swapWithMerchant(state);
        else if (harvestCrop(state, b.id) || collectProduce(state, b.id)) harvested++;
        refreshCapacity(state);
        // (A coin or two where two halves are rounded down apart from each other.)
        expect(worth(state), `seed ${seed}, tap ${i}`).toBeLessThanOrEqual(last + 1e-6);
        last = worth(state);
      }
      expect(harvested).toBe(0);
    }
  });
});

describe('a full store', () => {
  it('stops the producer and loses nothing, for every resource', () => {
    for (const def of ALL) {
      if (!def.produce || def.produce.gives === 'coins') continue;
      const what: Stored = def.produce.gives;
      const state = flat(eraOf(def.kind));
      insertBuilding(state, ERAS[state.era]!.hall, 40, 40);
      const b = insertBuilding(state, def.kind, 4, 4);
      refreshCapacity(state);
      state[what] = state.storage;
      state.time = 1e5;
      const before = worth(state);
      expect(waitsForRoom(state, b), def.kind).toBe(true);
      expect(collectProduce(state, b.id), def.kind).toBeNull();
      expect(worth(state)).toBe(before);
      state[what] = 0;
      expect(collectProduce(state, b.id)!.amount, def.kind).toBe(def.produce.amount);
    }
  });

  it('can always hold what the next hall costs, any improvement of its age, and any building as new', () => {
    for (let era = 0; era < ERAS.length; era++) {
      const next = ERAS[era + 1]?.hall;
      // The next hall waits for a barn of this age, so there is room for more.
      const barn = era > 0 ? BUILDINGS[builtAs('barn', era)].storage! : 0;
      if (next) for (const m of MATERIALS) expect(BUILDINGS[next].improve![m], next).toBeLessThanOrEqual(roomOf(era) + barn);
      for (const def of ALL) {
        if (isKind(def.kind, 'townhall') || (def.era ?? 0) > era) continue;
        for (const m of MATERIALS) expect(def[m] ?? 0, `${def.kind} in ${ERAS[era]!.name}`).toBeLessThanOrEqual(roomOf(era));
      }
    }
  });
});
