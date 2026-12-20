import { describe, expect, it } from 'vitest';
import {
  AUTO_DELAY, AUTO_ROOM, AUTO_XP, BASE_KIND, BUILDINGS, CART_PRICE, CROPS, ERAS, GOOD_INFO, PERK_FAMILY, PERK_ORDER, PERK_SPEED, PERKS,
  RAIN_GROWTH, type BuildingKind, type PerkKind,
} from '../src/sim/defs';
import {
  assignCrop, assignError, autoRoom, automated, buyPerk, perkError, perkFamily, perkOn, perksFor, perksOfFamily, speedOf, stepPerks,
  stuckCount, switchPerk,
} from '../src/sim/perks';
import { QUESTS, checkQuests, currentQuest } from '../src/sim/quests';
import { backupCodeOf, decodeBackup, deserialize, serialize, type SaveData } from '../src/sim/save';
import { fastForward, recompute } from '../src/sim/sim';
import {
  TOWNHALL_X, TOWNHALL_Y, collectProduce, cropStage, goodsStored, harvestCrop, insertBuilding, newGame, plantCrop,
  produceReady, refreshCapacity, removeBuilding, townHall, villagersBringIn, type Building, type GameState,
} from '../src/sim/state';

const SEED = 777;

/** A village in `era` that owns all its land, at the top level, with coins to spare. */
function village(era?: number): GameState {
  const state = newGame(SEED);
  state.owned.fill(1);
  state.level = 10;
  state.coins = 100000;
  townHall(state)!.kind = ERAS[era ?? ERAS.length - 1]!.hall;
  state.rev++;
  refreshCapacity(state);
  // Isolate individual perks at full capacity unless testing a specific era.
  if (era === undefined) state.perks.clear();
  return state;
}

/** Puts a building down a few tiles from the town hall, clearing whatever grew there. */
function put(state: GameState, kind: BuildingKind, dx: number, dy = 6): Building {
  const def = BUILDINGS[kind];
  for (let y = 0; y < def.h; y++) {
    for (let x = 0; x < def.w; x++) {
      const id = state.grid[(TOWNHALL_Y + dy + y) * 96 + TOWNHALL_X + dx + x];
      if (id) removeBuilding(state, id);
    }
  }
  const b = insertBuilding(state, kind, TOWNHALL_X + dx, TOWNHALL_Y + dy);
  b.batchStart = state.time;
  recompute(state);
  return b;
}

/** Moves the clock on and lets the perks work once, with no rain. */
function at(state: GameState, time: number): void {
  state.time = time;
  stepPerks(state, 0);
}

function give(state: GameState, ...perks: PerkKind[]): void {
  for (const perk of perks) state.perks.add(perk);
}

describe('perk data', () => {
  it('puts every building that makes something in a family, and every family has its hands and its speed', () => {
    for (const def of Object.values(BUILDINGS)) {
      if (!def.produce && def.kind !== 'field') continue;
      expect(perkFamily(def.kind), def.kind).not.toBeNull();
    }
    // Only kinds that make something, named as first built.
    for (const kind of Object.keys(PERK_FAMILY) as BuildingKind[]) {
      expect(BASE_KIND[kind]).toBe(kind);
      expect(!!BUILDINGS[kind].produce || kind === 'field', kind).toBe(true);
    }
    expect(perkFamily('coop_2')).toBe('pens');
    expect(perkFamily('cottage')).toBeNull();
    for (const family of ['fields', 'pens', 'works'] as const) {
      const effects = perksOfFamily(family).map((p) => PERKS[p].effect);
      expect(effects.filter((e) => e === 'auto'), family).toHaveLength(1);
      expect(effects.filter((e) => e === 'speed'), family).toHaveLength(1);
      expect(effects).toContain('sell');
    }
    expect(perksFor('field')).toEqual(['replant', 'harvest', 'soil', 'cart']);
  });

  it('gives every perk its own bit and opens them era by era', () => {
    const bits = PERK_ORDER.map((p) => PERKS[p].bit);
    expect(new Set(bits).size).toBe(bits.length);
    for (const bit of bits) expect(Math.log2(bit) % 1).toBe(0);
    expect(PERK_ORDER).toHaveLength(Object.keys(PERKS).length);
    expect(PERKS.replant.era).toBe(1);
    expect(PERKS.harvest.era).toBe(2);
    expect(PERKS.herd.era).toBe(2);
    expect(PERKS.haul.era).toBe(3);
    for (const perk of ['soil', 'fodder', 'tools', 'cart'] as const) expect(PERKS[perk].era).toBe(ERAS.length - 1);
    // Automation is a little behind a player who taps.
    expect(AUTO_DELAY).toBeGreaterThan(0.1);
    expect(AUTO_DELAY).toBeLessThanOrEqual(0.25);
    expect(CART_PRICE).toBeLessThan(1);
  });
});

describe('town hall automation', () => {
  it('unlocks work for existing and new buildings without charging for the perks', () => {
    const state = village(0);
    const field = put(state, 'field', 4);
    const coop = put(state, 'coop', 8);
    plantCrop(state, field.id, 'wheat');
    expect(automated(state, coop)).toBe(false);
    expect(perkError(state, 'replant')).toBe('era');
    state.coins = 0;
    state.goods.stone = 0;
    for (let era = 1; era < ERAS.length; era++) {
      townHall(state)!.kind = ERAS[era]!.hall;
      refreshCapacity(state);
      expect([...state.perks]).toEqual(PERK_ORDER.filter(p => p !== 'cart' && PERKS[p].era <= era));
      expect(automated(state, coop)).toBe(era >= 2);
      expect(field.assign).toBe('wheat');
      expect(state.coins).toBe(0);
      expect(state.goods.stone).toBe(0);
    }
    expect(automated(state, put(state, 'cow_pen', 12))).toBe(true);
    expect(switchPerk(state, coop.id, 'herd', false)).toBe(false);
    expect(automated(state, coop)).toBe(true);
  });

  it('keeps only the Market cart optional and charges for it once', () => {
    expect(perkError(village(3), 'cart')).toBe('era');
    const state = village(4);
    state.coins = PERKS.cart.cost;
    expect(buyPerk(state, 'cart')).toBe(true);
    expect(state.coins).toBe(0);
    expect(buyPerk(state, 'cart')).toBe(false);
  });
});

describe('fields', () => {
  it('keep their crop with the seed drill and sow it again whenever they are empty', () => {
    const state = village();
    const field = put(state, 'field', 4);
    expect(assignError(state, field, 'carrot')).toBe('perk');
    expect(assignCrop(state, field.id, 'carrot')).toBe(false);
    give(state, 'replant');
    state.level = 1;
    expect(assignError(state, field, 'carrot')).toBe('level');
    state.level = 10;
    const coins = state.coins;
    expect(assignCrop(state, field.id, 'carrot')).toBe(true);
    // Sown at once, the seed paid.
    expect(field.crop?.kind).toBe('carrot');
    expect(state.coins).toBe(coins - CROPS.carrot.cost);
    expect(automated(state, field)).toBe(true);

    at(state, CROPS.carrot.growTime);
    expect(harvestCrop(state, field.id)).not.toBeNull();
    expect(field.crop).toBeNull();
    at(state, CROPS.carrot.growTime + 1);
    expect(field.crop).toMatchObject({ kind: 'carrot', plantedAt: CROPS.carrot.growTime + 1 });

    // No seed money: it waits, and sows once there is.
    harvestCrop(state, field.id);
    at(state, 2 * CROPS.carrot.growTime + 1);
    harvestCrop(state, field.id);
    state.coins = 0;
    at(state, 2 * CROPS.carrot.growTime + 2);
    expect(field.crop).toBeNull();
    state.coins = 100;
    at(state, 2 * CROPS.carrot.growTime + 3);
    expect(field.crop?.kind).toBe('carrot');

    // A field with no crop selected is left alone.
    harvestCrop(state, field.id);
    at(state, 3 * CROPS.carrot.growTime + 10);
    harvestCrop(state, field.id);
    assignCrop(state, field.id, null);
    at(state, 3 * CROPS.carrot.growTime + 12);
    expect(field.crop).toBeNull();
    expect(automated(state, field)).toBe(false);
  });

  it('are harvested by the harvest hands a little after they ripen, at half the experience and no goal count', () => {
    const state = village();
    const field = put(state, 'field', 4);
    give(state, 'harvest');
    plantCrop(state, field.id, 'wheat');
    const grow = CROPS.wheat.growTime;
    at(state, grow);
    expect(cropStage(state, field)).toBe(3);
    at(state, grow * (1 + AUTO_DELAY) - 0.5);
    expect(field.crop).not.toBeNull();
    const xp = state.xp;
    const food = state.food;
    at(state, grow * (1 + AUTO_DELAY));
    expect(field.crop).toBeNull();
    expect(state.goods.wheat).toBe(CROPS.wheat.goods);
    expect(state.food).toBeGreaterThan(food);
    expect(state.xp - xp).toBe(Math.round(CROPS.wheat.xp * AUTO_XP));
    expect(state.stats.harvested).toBe(0);
    expect(state.automated).toBe(1);
  });

  it('pauses only the full crop, then resumes when its own storage has room', () => {
    const state = village();
    const wheat = put(state, 'field', 4);
    const corn = put(state, 'field', 8);
    give(state, 'harvest');
    plantCrop(state, wheat.id, 'wheat');
    plantCrop(state, corn.id, 'corn');
    state.goods.wheat = state.goodsCapacity;
    at(state, 1000);
    expect(wheat.stuck).toBe(true);
    expect(wheat.crop?.kind).toBe('wheat');
    expect(state.goods.corn).toBe(CROPS.corn.goods);
    expect(corn.stuck).toBe(false);
    villagersBringIn(state);
    expect(wheat.crop?.kind).toBe('wheat');
    state.goods.wheat -= autoRoom(state) + CROPS.wheat.goods;
    at(state, 1001);
    expect(wheat.stuck).toBe(false);
    expect(wheat.crop).toBeNull();
    expect(state.goods.wheat).toBe(state.goodsCapacity - autoRoom(state));
  });

  it('with both perks, keep going round on their own', () => {
    const state = village();
    const field = put(state, 'field', 4);
    give(state, 'replant', 'harvest');
    assignCrop(state, field.id, 'wheat');
    for (let t = 1; t <= 600; t++) at(state, t);
    // One round every growTime·(1 + AUTO_DELAY) seconds, give or take a second's step.
    const rounds = 600 / (CROPS.wheat.growTime * (1 + AUTO_DELAY) + 1);
    expect(state.automated).toBeGreaterThanOrEqual(Math.floor(rounds));
    expect(state.automated).toBeLessThanOrEqual(Math.ceil(600 / (CROPS.wheat.growTime * (1 + AUTO_DELAY))));
  });

  it('grow faster with rich soil, and faster still in the rain: the two multiply', () => {
    const grown = (soil: boolean, rain: number): number => {
      const state = village();
      const field = put(state, 'field', 4);
      if (soil) give(state, 'soil');
      state.time = 100;
      plantCrop(state, field.id, 'corn');
      state.time = 160;
      stepPerks(state, rain);
      // The rain's own share (see waterCrops in sim.ts).
      field.crop!.plantedAt -= RAIN_GROWTH * rain;
      return state.time - field.crop!.plantedAt;
    };
    expect(grown(false, 0)).toBeCloseTo(60);
    expect(grown(true, 0)).toBeCloseTo(60 + PERK_SPEED);
    expect(grown(true, 1) - 59).toBeCloseTo((1 + PERK_SPEED) * (1 + RAIN_GROWTH));
    const state = village();
    const field = put(state, 'field', 4);
    give(state, 'soil');
    expect(speedOf(state, field)).toBeCloseTo(1 + PERK_SPEED);
  });
});

describe('pens and ponds', () => {
  it('are collected by the herders a little after a batch is ready', () => {
    const state = village();
    const coop = put(state, 'coop', 4);
    give(state, 'herd');
    const produce = BUILDINGS.coop.produce!;
    at(state, produce.seconds);
    expect(produceReady(state, coop)).toBe(true);
    at(state, produce.seconds * (1 + AUTO_DELAY) - 0.5);
    expect(state.goods.eggs).toBe(0);
    at(state, produce.seconds * (1 + AUTO_DELAY));
    expect(state.goods.eggs).toBe(produce.goods);
    expect(coop.batchStart).toBe(state.time);
    expect(state.stats.collected).toBe(0);
    // A tap is still quicker: the player who collects at once gets a batch before the hands.
    const pond = put(state, 'fish_pond', 8);
    at(state, state.time + BUILDINGS.fish_pond.produce!.seconds);
    expect(collectProduce(state, pond.id)).not.toBeNull();
  });

  it('wait when the storehouse is full and say so, or sell with the market cart for less', () => {
    const state = village();
    const coop = put(state, 'coop', 4);
    give(state, 'herd');
    const goods = BUILDINGS.coop.produce!.goods;
    // The hands leave a share of the storehouse free for the player's own taps.
    const free = autoRoom(state);
    expect(free).toBe(Math.floor(state.goodsCapacity * AUTO_ROOM));
    expect(free).toBeGreaterThan(0);
    state.goods.wheat = state.goodsCapacity;
    state.goods.eggs = state.goodsCapacity - free - goods + 1;
    at(state, 1000);
    expect(state.goods.eggs).toBe(state.goodsCapacity - free - goods + 1);
    expect(coop.stuck).toBe(true);
    expect(stuckCount(state)).toBe(1);
    // Room again: collected.
    state.goods.eggs -= 1;
    at(state, 1001);
    expect(state.goods.wheat).toBe(state.goodsCapacity);
    expect(coop.stuck).toBe(false);
    expect(state.goods.eggs).toBe(state.goodsCapacity - free);
    // A tap still fills the room the hands left.
    const pond = put(state, 'fish_pond', 12);
    state.time += BUILDINGS.fish_pond.produce!.seconds;
    expect(collectProduce(state, pond.id)!.goods).toBe(BUILDINGS.fish_pond.produce!.goods);
    state.goods.fish = 0;
    removeBuilding(state, pond.id);
    recompute(state);

    // Full to the brim with the market cart: sold, for less than the storehouse pays.
    give(state, 'cart');
    const coins = state.coins;
    at(state, 3000);
    expect(coop.stuck).toBe(false);
    expect(state.coins - coins).toBe(Math.round(goods * GOOD_INFO.eggs.price * CART_PRICE));
    expect(state.goods.eggs).toBe(state.goodsCapacity - free);
    // Switched off on this coop, the cart no longer sells for it.
    switchPerk(state, coop.id, 'cart', false);
    at(state, 5000);
    expect(coop.stuck).toBe(true);
  });

  it('come sooner with good fodder', () => {
    const state = village();
    const coop = put(state, 'coop', 4);
    give(state, 'fodder');
    const seconds = BUILDINGS.coop.produce!.seconds;
    let t = 0;
    while (!produceReady(state, coop)) at(state, ++t);
    expect(t).toBeLessThan(seconds);
    expect(t).toBeGreaterThanOrEqual(Math.floor(seconds / (1 + PERK_SPEED)));
  });
});

describe('workplaces', () => {
  it('keeps building timber when automatic sawmills and the cart are active', () => {
    const state = village(4);
    const sawmill = put(state, 'sawmill', 4);
    give(state, 'cart');
    const batch = BUILDINGS.sawmill.produce!;
    const reserve = BUILDINGS.workshop.wood!;
    state.goods.wood = reserve + batch.input!.count;
    at(state, 1000);
    at(state, 2000);
    expect(state.goods.wood).toBe(reserve);
    expect(state.goods.planks).toBe(batch.goods);
    expect(collectProduce(state, sawmill.id)).not.toBeNull();
    expect(state.goods.wood).toBe(0);
  });

  it('stores wood even with full wheat and sells only the wood above its own limit', () => {
    const state = village();
    put(state, 'woodcutter_lodge', 4);
    give(state, 'haul', 'cart');
    state.goods.wheat = state.goodsCapacity;
    const coins = state.coins;
    at(state, 1000);
    expect(state.goods.wood).toBe(BUILDINGS.woodcutter_lodge.produce!.goods);
    expect(state.coins).toBe(coins);
    const limit = state.goodsCapacity - autoRoom(state);
    state.goods.wood = limit - 1;
    at(state, 2000);
    expect(state.goods.wood).toBe(limit);
    expect(state.goods.wheat).toBe(state.goodsCapacity);
    expect(state.coins - coins).toBe(Math.round((BUILDINGS.woodcutter_lodge.produce!.goods - 1) * GOOD_INFO.wood.price * CART_PRICE));
  });

  it('are hauled in by the carters, and the water mill starts again whenever there is wheat', () => {
    const state = village();
    const mill = put(state, 'water_mill', 4);
    const forager = put(state, 'forager_hut', 8);
    give(state, 'haul');
    const produce = BUILDINGS.water_mill.produce!;
    at(state, 1000);
    // No wheat: the mill waits without being stuck.
    expect(state.goods.flour).toBe(0);
    expect(mill.stuck).toBe(false);
    expect(state.goods.mushrooms).toBe(BUILDINGS.forager_hut.produce!.goods);
    state.goods.wheat = produce.input!.count * 2;
    at(state, 1001);
    expect(state.goods.flour).toBe(produce.goods);
    expect(state.goods.wheat).toBe(produce.input!.count);
    at(state, 1001 + produce.seconds * (1 + AUTO_DELAY));
    expect(state.goods.flour).toBe(produce.goods * 2);
    expect(state.goods.wheat).toBe(0);
    expect(forager.stuck).toBe(false);
  });

  it('leave what grows wild on land not yet bought', () => {
    const state = village();
    const bush = put(state, 'berry_bush', 4);
    give(state, 'haul');
    state.owned.fill(0);
    at(state, 1000);
    expect(state.goods.berries).toBe(0);
    expect(bush.stuck).toBe(false);
  });
});

describe('while the game is closed', () => {
  /** A farm of fields and pens; with the perks, if asked. */
  function farm(perks: boolean): GameState {
    const state = village();
    state.food = 1000;
    for (let i = 0; i < 4; i++) {
      const field = put(state, 'field', -12 + 3 * i, 8);
      plantCrop(state, field.id, 'corn');
      if (perks) {
        give(state, 'replant');
        assignCrop(state, field.id, 'corn');
      }
    }
    put(state, 'coop', 4);
    put(state, 'cow_pen', 8);
    if (perks) give(state, 'harvest', 'herd');
    return state;
  }

  it('keeps the hands at work, and the summary says what they brought in', () => {
    const idle = farm(false);
    fastForward(idle, 2 * 3600);
    const tended = farm(true);
    const summary = fastForward(tended, 2 * 3600);
    // Corn every ~6 minutes on four fields, eggs and milk: dozens of batches in two hours.
    expect(summary.automated).toBeGreaterThan(40);
    expect(tended.goods.corn).toBeGreaterThan(idle.goods.corn + 20);
    expect(tended.goods.eggs + tended.goods.milk).toBeGreaterThan(idle.goods.eggs + idle.goods.milk);
    expect(summary.stuck).toBe(stuckCount(tended));
  });

  it('stops at the storehouse\'s walls', () => {
    const state = farm(true);
    const summary = fastForward(state, 2 * 3600);
    // The storehouse fills long before two hours are up, short of the room left for the player; nothing is sold over its head.
    expect(goodsStored(state)).toBeGreaterThan(state.goodsCapacity);
    for (const count of Object.values(state.goods)) expect(count).toBeLessThanOrEqual(state.goodsCapacity - autoRoom(state));
    expect(summary.stuck).toBeGreaterThan(0);
  });
});

describe('saving', () => {
  it('keeps the perks bought and each building\'s own settings', () => {
    const state = village(0);
    const field = put(state, 'field', 4);
    const coop = put(state, 'coop', 8);
    give(state, 'replant', 'herd', 'cart');
    assignCrop(state, field.id, 'potato');
    coop.perksOff = PERKS.herd.bit | PERKS.cart.bit; // An older save.
    const data = JSON.parse(JSON.stringify(serialize(state, 1))) as SaveData;
    expect(data.pk).toEqual(['replant', 'herd', 'cart']);
    const loaded = deserialize(data, true)!;
    expect([...loaded.perks]).toEqual(['replant', 'herd', 'cart']);
    expect(loaded.byId.get(field.id)!.assign).toBe('potato');
    expect(loaded.byId.get(coop.id)!.perksOff).toBe(PERKS.cart.bit);
    expect(perkOn(loaded, loaded.byId.get(coop.id)!, 'herd')).toBe(true);
  });

  it('leaves the new fields out until there is something in them, and loads saves from before perks', () => {
    const state = village(0);
    put(state, 'field', 4);
    const data = serialize(state, 1);
    expect(data.pk).toBeUndefined();
    expect(data.ab).toBeUndefined();
    const loaded = deserialize(JSON.parse(JSON.stringify(data)), true)!;
    expect(loaded.perks.size).toBe(0);
    expect(loaded.buildings.every((b) => b.assign === null && b.perksOff === 0)).toBe(true);
  });

  it('drops what it does not know, and the strict loader refuses it', async () => {
    const state = village(0);
    const field = put(state, 'field', 4);
    const data = JSON.parse(JSON.stringify(serialize(state, 1))) as SaveData;
    const odd = { ...data, pk: ['replant', 'teleport'], ab: [[field.id, 'mango', 0], [999999, 0, 1]] } as unknown as SaveData;
    const loose = deserialize(odd)!;
    expect([...loose.perks]).toEqual(['replant']);
    expect(loose.byId.get(field.id)!.assign).toBeNull();
    expect(deserialize(odd, true)).toBeNull();
    expect((await decodeBackup(backupCodeOf(odd))).ok).toBe(false);
    // Broken, not merely unknown: refused by both.
    expect(deserialize({ ...data, ab: [[field.id, 0, 1 << 20]] })).toBeNull();
    expect(deserialize({ ...data, pk: 'replant' })).toBeNull();
    const good = { ...data, pk: ['replant'], ab: [[field.id, 'wheat', 0]] } as unknown as SaveData;
    expect((await decodeBackup(backupCodeOf(good))).ok).toBe(true);
  });
});

describe('goals', () => {
  it('introduce the seed drill in the Village and the herders in the Town', () => {
    const ids = QUESTS.map((q) => q.id);
    expect(ids.indexOf('village')).toBeLessThan(ids.indexOf('assign'));
    expect(ids.indexOf('assign')).toBeLessThan(ids.indexOf('town'));
    expect(ids.indexOf('town')).toBeLessThan(ids.indexOf('autocollect'));
    // Every perk a goal asks for is open by the era the goal comes in.
    let era = 0;
    for (const quest of QUESTS) {
      if (quest.era !== undefined) era = quest.era;
      if (quest.perk) expect(PERKS[quest.perk].era, quest.id).toBeLessThanOrEqual(era);
    }
  });

  it('are met by assigning a crop and by herders working on a pen', () => {
    const state = village();
    const field = put(state, 'field', 4);
    const coop = put(state, 'coop', 8);
    state.quest = QUESTS.findIndex((q) => q.id === 'assign');
    expect(currentQuest(state)).toMatchObject({ current: 0, target: 1 });
    give(state, 'replant');
    checkQuests(state);
    expect(QUESTS[state.quest]!.id).toBe('assign');
    assignCrop(state, field.id, 'wheat');
    checkQuests(state);
    expect(QUESTS[state.quest]!.id).not.toBe('assign');

    state.quest = QUESTS.findIndex((q) => q.id === 'autocollect');
    expect(automated(state, coop)).toBe(false);
    checkQuests(state);
    expect(QUESTS[state.quest]!.id).toBe('autocollect');
    give(state, 'herd');
    checkQuests(state);
    expect(QUESTS[state.quest]!.id).not.toBe('autocollect');
  });
});
