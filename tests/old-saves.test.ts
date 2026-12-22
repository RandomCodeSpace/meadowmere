// Villages saved by the game as it was on 22 December 2026, when there were 22
// goods, eight crops, orders for several goods at once and a merchant who bought
// and sold. They were saved by that version, not made up here: four from a player
// at 15 minutes, 1, 3 and 8 hours, and one ('everything') with some of every good,
// every crop growing and ripe, fields that keep crops, four open orders, a caravan
// and the merchant in the village. Nothing in them may be lost. The numbers below
// are what that version said, written out so that a slip in OLD_GOODS and the like
// in defs.ts shows.

import { describe, expect, it } from 'vitest';
import { BASE_KIND, BUILDINGS, CROPS, OLD_PERKS, OLD_SCHOOL, STORES, type CropKind } from '../src/sim/defs';
import { QUESTS } from '../src/sim/quests';
import { deserialize, serialize, type SaveData } from '../src/sim/save';
import { known } from '../src/sim/research';
import { inSea } from '../src/sim/shore';
import { recompute } from '../src/sim/sim';
import { cropProgress, harvestCrop, isReady, type GameState } from '../src/sim/state';
import { giveRequest } from '../src/sim/requests';
import { caravanHere, merchantHere, swapError } from '../src/sim/trade';
import { firstOf, orderGain, pass } from './helpers';

const PRICES: Record<string, number> = {
  wheat: 2, carrot: 6, potato: 6, strawberry: 12, corn: 14, cabbage: 16, sunflower: 21, pumpkin: 26,
  eggs: 4, wool: 28, milk: 15, berries: 5, mushrooms: 7, honey: 22, fish: 11, gems: 70, duck_eggs: 5, baskets: 17, flour: 16,
};
/** Seconds to grow, and the coins a harvest's goods were worth. */
const CROPS_THEN: Record<string, { grow: number; coins: number; now: CropKind }> = {
  wheat: { grow: 30, coins: 4 * 2, now: 'wheat' }, carrot: { grow: 90, coins: 3 * 6, now: 'potato' },
  potato: { grow: 120, coins: 4 * 6, now: 'potato' }, strawberry: { grow: 240, coins: 3 * 12, now: 'corn' },
  corn: { grow: 300, coins: 3 * 14, now: 'corn' }, cabbage: { grow: 600, coins: 4 * 16, now: 'pumpkin' },
  sunflower: { grow: 1200, coins: 5 * 21, now: 'pumpkin' }, pumpkin: { grow: 1800, coins: 5 * 26, now: 'pumpkin' },
};

type OldSave = Omit<SaveData, 'b' | 'o' | 'ab' | 'pk'> & {
  b: [number, string, number, number, number, number, string | 0, number, number?, string?][];
  o: [number, [number, number, number, ...[string, number][]] | 0][];
  ab?: [number, string | 0, number][];
  pk?: string[];
};

const FILES = import.meta.glob<string>('./fixtures/before-four-resources-*.json', { query: '?raw', import: 'default', eager: true });
const read = (name: string): OldSave => JSON.parse(FILES[`./fixtures/before-four-resources-${name}.json`]!) as OldSave;
const NAMES = ['attentive-0.25h', 'attentive-1h', 'attentive-3h', 'attentive-8h', 'everything'];

/** Loads a save as the game does (or, `strict`, as a cloud save or a backup code). */
const load = (save: unknown, strict = false): GameState => {
  const state = deserialize(structuredClone(save), strict);
  expect(state).not.toBeNull();
  return state!;
};

describe.each(NAMES)('a village saved before there were four resources: %s', (name) => {
  const old = read(name);
  const fields = old.b.filter((b) => b[1] === 'field' && b[6] !== 0);

  it('loads, plainly and from the cloud alike', () => {
    expect('xb' in old).toBe(false);
    const plain = serialize(load(old), 1);
    expect(serialize(load(old, true), 1)).toEqual(plain);
  });

  it('has everything it had: goods paid out in coins at full price, planks back as wood', () => {
    const state = load(old);
    const goods = Object.entries(old.g ?? {}).filter(([kind]) => !['wood', 'stone', 'planks'].includes(kind));
    let coins = old.coins;
    for (const [kind, count] of goods) coins += count * PRICES[kind]!;
    // What was growing gave goods as well as food: they are paid out too.
    for (const f of fields) coins += CROPS_THEN[f[6] as string]!.coins;
    coins += old.b.filter((b) => b[1] === 'beehive').length * 2 * PRICES.honey!;
    if (old.pk?.includes('cart')) coins += 3000;
    coins += old.b.filter((b) => b[1] === 'school').length * Math.max(0, OLD_SCHOOL.coins - BUILDINGS.school_2.cost);
    // An order nobody wishes for now pays what it would have gained, in part when a villager wishes for some of it.
    coins += orderGain(old.o, state, (kind) => PRICES[kind] ?? { food: 0.5, wood: 3, stone: 8, planks: 6 }[kind]!);
    expect(state.coins).toBe(coins);
    expect(state.food).toBe(old.food);
    expect(state.wood).toBe((old.g?.wood ?? 0) + 2 * (old.g?.planks ?? 0) + schoolWood(old));
    expect(state.stone).toBe(old.g?.stone ?? 0);
    expect([state.level, state.xp, state.time, state.seed]).toEqual([old.level, old.xp, old.time, old.seed]);
  });

  it('keeps every building where it stood, with its villagers; only what grew wild makes way for the sea', () => {
    const state = load(old);
    const shift = state.buildings[0]!.id - old.b[0]![0];
    const drowned = (b: OldSave['b'][number]): boolean => {
      const { w, h } = BUILDINGS[firstOf(b[1])];
      return b[0] < old.wb! && inSea(state, b[2], b[3], w, h);
    };
    // (Of what level each is today: tests/levels.test.ts.)
    expect(state.buildings.map((b) => [b.id - shift, BASE_KIND[b.kind], b.residents]))
      .toEqual(old.b.filter((b) => !drowned(b)).map((b) => [b[0], firstOf(b[1]), b[4]]));
  });

  it('keeps every crop, ripe at the same moment', () => {
    const state = load(old);
    for (const [id, , , , , , crop, plantedAt] of fields) {
      const was = CROPS_THEN[crop as string]!;
      const now = state.byId.get(id)!.crop!;
      expect(now.kind).toBe(was.now);
      expect(now.plantedAt + CROPS[now.kind].growTime, crop as string).toBeCloseTo(plantedAt + was.grow, 6);
      if (old.time >= plantedAt + was.grow) expect(cropProgress(state, state.byId.get(id)!)).toBe(1);
    }
  });

  it('keeps a crop to sow in every field that had one', () => {
    const state = load(old);
    for (const [id, crop] of old.ab ?? []) {
      const field = state.byId.get(id)!;
      if (field.kind === 'field' && crop !== 0) expect(field.assign).toBe(CROPS_THEN[crop]!.now);
    }
    // Every perk it had is something it knows.
    for (const perk of old.pk ?? []) if (perk !== 'cart') expect(known(state, OLD_PERKS[perk]!.tech), perk).toBe(true);
  });

  it('has villagers who wish for what orders for today\u2019s goods asked, with numbers never used before', () => {
    const state = load(old);
    const orders = old.o.flatMap(([, order]) => (order ? [order] : []));
    const same = new Set(orders.filter((o) => o.length === 4 && (STORES as readonly string[]).includes(o[3]![0])).map((o) => o[3]![0]));
    const wishes = state.requests.slots.flatMap((s) => (s.request ? [s.request] : []));
    // (Nobody can wish for anything where nobody lives.)
    expect(wishes.map((r) => r.what as string).sort()).toEqual(state.population > 0 ? [...same].sort() : []);
    for (const r of wishes) expect(state.citizens.find((c) => c.id === r.citizen)?.home).toBe(r.home);
    const ids = [...wishes.map((r) => r.id), state.caravan.order?.id].filter((id) => id !== undefined);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toBeLessThan(state.nextOrderId);
    expect(state.nextOrderId).toBeGreaterThanOrEqual(old.oi!);
    // A caravan or a merchant who was there is still there, with something to ask or to offer.
    expect(caravanHere(state)).toBe(!!old.cv?.[2]);
    if (caravanHere(state)) expect(state.caravan.leavesAt).toBe(old.cv![1]);
    expect(merchantHere(state)).toBe(old.m![1] > 0);
    expect(state.merchant.deal !== null).toBe(merchantHere(state));
    expect(state.merchant.leavesAt).toBe(old.m![1]);
  });

  it('is on the same goal, and is paid for none it was paid for', () => {
    const state = load(old);
    const goal = QUESTS[state.quest]?.id;
    expect(goal).toBe(old.q);
    const paid = [...state.goalsPaid];
    state.events.length = 0;
    pass(state, 30);
    for (const event of state.events) {
      if (event.type !== 'quest') continue;
      const quest = QUESTS.find((q) => q.text === event.text)!;
      expect(paid).not.toContain(quest.id);
    }
  });

  it('loads the same again once saved, and pays nothing twice', () => {
    const once = serialize(load(old), 1);
    // (Villagers are put back in their homes on loading and take new ids for it.)
    const same = { ...once, nextId: expect.any(Number) };
    const twice = serialize(load(once), 1);
    expect(twice).toEqual(same);
    expect(serialize(load(twice, true), 1)).toEqual(same);
  });

  it('plays on: harvests, grants a wish and stays sound for ten minutes', () => {
    const state = load(old);
    recompute(state);
    state.food = Math.min(state.food, state.storage / 2);
    const ripe = state.buildings.find((b) => b.crop && isReady(state, b));
    if (ripe) {
      const food = state.food;
      expect(harvestCrop(state, ripe.id)).not.toBeNull();
      expect(state.food).toBeGreaterThan(food);
    }
    const wish = state.requests.slots.find((s) => s.request?.what)?.request;
    if (wish) {
      state[wish.what!] = Math.max(state[wish.what!], wish.need);
      expect(giveRequest(state, wish.id)).not.toBeNull();
    }
    if (merchantHere(state)) expect(['short', null]).toContain(swapError(state));
    pass(state, 600);
    for (const what of STORES) expect(Number.isFinite(state[what]) && state[what] >= 0, what).toBe(true);
    expect(deserialize(serialize(state, 1), true)).not.toBeNull();
  });
});

/** What an old school cost in wood over what a village's costs today, given back. */
const schoolWood = (save: { b: readonly (readonly unknown[])[] }): number =>
  save.b.filter(([, kind]) => kind === 'school').length * Math.max(0, OLD_SCHOOL.wood - BUILDINGS.school_2.wood!);

describe('what an old save can hold besides', () => {
  const old = read('everything');

  it('has every good, crop, producer, perk and kind of trade there was', () => {
    expect(Object.keys(old.g!).sort()).toEqual([...Object.keys(PRICES), 'planks', 'stone', 'wood'].sort());
    expect(new Set(old.b.filter((b) => b[1] === 'field').map((b) => b[6]))).toEqual(new Set([...Object.keys(CROPS_THEN), 0]));
    expect(old.o.filter(([, order]) => order)).toHaveLength(4);
    expect(old.cv![2]).not.toBe(0);
    expect(old.m![1]).toBeGreaterThan(0);
    expect(old.pk).toContain('cart');
    for (const kind of ['beehive', 'water_mill', 'sawmill']) expect(old.b.some((b) => b[1] === kind), kind).toBe(true);
  });

  it('pays a crop out whole when it has no place in the new calendar: sown longer ago than the village stands', () => {
    const save = structuredClone(old);
    save.time = 700;
    save.trees = [];
    const field = save.b.find((b) => b[1] === 'field' && b[6] === 'cabbage')!;
    for (const b of save.b) if (b[1] === 'field') b[6] = 0;
    field[6] = 'cabbage';
    field[7] = 100;
    for (const b of save.b) if (b[8] !== undefined) b[8] = 0;
    save.b = save.b.filter((b) => b[1] !== 'construction_site');
    const with_ = load(save);
    field[6] = 0;
    const without = load(save);
    expect(with_.byId.get(field[0])!.crop).toBeNull();
    // Its goods at full price, and its 110 food at what food is worth.
    expect(with_.coins - without.coins).toBe(4 * 16 + 110 / 2);
  });

  it('keeps what is over the limit until it is used, and no batch comes in on top of it', () => {
    const save = structuredClone(old);
    save.g = { wood: 9000, stone: 8000, planks: 500 };
    save.food = 7777;
    const state = load(save);
    expect([state.food, state.wood, state.stone]).toEqual([7777, 10_000 + schoolWood(save), 8000]);
    expect(state.storage).toBeLessThan(7000);
    pass(state, 300);
    expect([state.wood, state.stone]).toEqual([10_000 + schoolWood(save), 8000]);
    expect(state.food).toBeLessThan(7777);
  });

  it('gives a batch that was made for goods to whoever still makes something, and none to a helper', () => {
    const state = load(old);
    for (const b of state.buildings) {
      const was = old.b.find(([id]) => id === b.id)!;
      if (BUILDINGS[b.kind].produce && was[8] !== undefined) expect(b.batchStart, b.kind).toBe(Math.max(0, was[8]));
      if (BUILDINGS[b.kind].helps) expect(isReady(state, b), b.kind).toBe(false);
    }
  });
});
