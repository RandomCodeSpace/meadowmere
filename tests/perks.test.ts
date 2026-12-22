import { describe, expect, it } from 'vitest';
import {
  AUTO_DELAY, AUTO_XP, BASE_KIND, BUILDINGS, CROPS, ERAS, PERK_FAMILY, PERK_ORDER, PERK_SPEED, PERKS,
  RAIN_GROWTH, type BuildingKind, type PerkKind,
} from '../src/sim/defs';
import {
  assignCrop, assignError, automated, perkFamily, perkOn, perksFor, perksOfFamily, speedOf, stepPerks,
} from '../src/sim/perks';
import { QUESTS, checkQuests, currentQuest } from '../src/sim/quests';
import { backupCodeOf, decodeBackup, deserialize, serialize, type SaveData } from '../src/sim/save';
import { recompute } from '../src/sim/sim';
import {
  TOWNHALL_X, TOWNHALL_Y, collectProduce, cropStage, harvestCrop, insertBuilding, newGame, plantCrop,
  produceReady, refreshCapacity, removeBuilding, townHall, waitsForRoom, type Building, type GameState,
} from '../src/sim/state';
import { pass } from './helpers';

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
  // The wild berries are the hands' too now: not ripe for a long while, so each test sees only its own.
  for (const b of state.buildings) if (b.kind === 'berry_bush') b.batchStart = 1e6;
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
    }
    expect(perksFor('field')).toEqual(['replant', 'harvest', 'soil']);
  });

  it('opens them era by era', () => {
    expect(PERK_ORDER).toHaveLength(Object.keys(PERKS).length);
    expect(PERKS.replant.era).toBe(1);
    expect(PERKS.harvest.era).toBe(2);
    expect(PERKS.herd.era).toBe(2);
    expect(PERKS.haul.era).toBe(3);
    for (const perk of ['soil', 'fodder', 'tools'] as const) expect(PERKS[perk].era).toBe(ERAS.length - 1);
    // Automation is a little behind a player who taps.
    expect(AUTO_DELAY).toBeGreaterThan(0.1);
    expect(AUTO_DELAY).toBeLessThanOrEqual(0.25);
  });
});

describe('town hall automation', () => {
  it('unlocks work for existing and new buildings without charging for the perks', () => {
    const state = village(0);
    const field = put(state, 'field', 4);
    const coop = put(state, 'coop', 8);
    plantCrop(state, field.id, 'wheat');
    expect(automated(state, coop)).toBe(false);
    expect(state.perks.size).toBe(0);
    state.coins = 0;
    for (let era = 1; era < ERAS.length; era++) {
      townHall(state)!.kind = ERAS[era]!.hall;
      refreshCapacity(state);
      expect([...state.perks]).toEqual(PERK_ORDER.filter(p => PERKS[p].era <= era));
      expect(automated(state, coop)).toBe(era >= 2);
      expect(field.assign).toBe('wheat');
      expect(state.coins).toBe(0);
    }
    expect(automated(state, put(state, 'cow_pen', 12))).toBe(true);
  });
});

describe('fields', () => {
  it('keep their crop with the seed drill and sow it again whenever they are empty', () => {
    const state = village();
    const field = put(state, 'field', 4);
    expect(assignError(state, field, 'potato')).toBe('perk');
    expect(assignCrop(state, field.id, 'potato')).toBe(false);
    give(state, 'replant');
    state.level = 1;
    expect(assignError(state, field, 'potato')).toBe('level');
    state.level = 10;
    const coins = state.coins;
    expect(assignCrop(state, field.id, 'potato')).toBe(true);
    // Sown at once, the seed paid.
    expect(field.crop?.kind).toBe('potato');
    expect(state.coins).toBe(coins - CROPS.potato.cost);
    expect(automated(state, field)).toBe(true);

    at(state, CROPS.potato.growTime);
    expect(harvestCrop(state, field.id)).not.toBeNull();
    expect(field.crop).toBeNull();
    at(state, CROPS.potato.growTime + 1);
    expect(field.crop).toMatchObject({ kind: 'potato', plantedAt: CROPS.potato.growTime + 1 });

    // No seed money: it waits, and sows once there is.
    harvestCrop(state, field.id);
    at(state, 2 * CROPS.potato.growTime + 1);
    harvestCrop(state, field.id);
    state.coins = 0;
    at(state, 2 * CROPS.potato.growTime + 2);
    expect(field.crop).toBeNull();
    state.coins = 100;
    at(state, 2 * CROPS.potato.growTime + 3);
    expect(field.crop?.kind).toBe('potato');

    // A field with no crop selected is left alone.
    harvestCrop(state, field.id);
    at(state, 3 * CROPS.potato.growTime + 10);
    harvestCrop(state, field.id);
    assignCrop(state, field.id, null);
    at(state, 3 * CROPS.potato.growTime + 12);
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
    expect(state.food).toBe(food + CROPS.wheat.food);
    expect(state.xp - xp).toBe(Math.round(CROPS.wheat.xp * AUTO_XP));
    expect(state.stats.harvested).toBe(0);
    expect(state.automated).toBe(1);
  });

  it('leaves a crop standing while the store is full, and brings it in once there is room', () => {
    const state = village();
    const wheat = put(state, 'field', 4);
    give(state, 'harvest', 'replant');
    plantCrop(state, wheat.id, 'wheat');
    state.food = state.storage - CROPS.wheat.food + 1;
    at(state, 1000);
    expect(waitsForRoom(state, wheat)).toBe(true);
    expect(wheat.crop?.kind).toBe('wheat');
    state.food -= 1;
    at(state, 1001);
    expect(state.food).toBe(state.storage);
    // Sown again: growing.
    expect(wheat.crop?.plantedAt).toBe(1001);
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
    const food = state.food;
    at(state, produce.seconds * (1 + AUTO_DELAY));
    expect(state.food).toBe(food + produce.amount);
    expect(coop.batchStart).toBe(state.time);
    expect(state.stats.collected).toBe(0);
    // A tap is still quicker: the player who collects at once gets a batch before the hands.
    const pond = put(state, 'fish_pond', 8);
    at(state, state.time + BUILDINGS.fish_pond.produce!.seconds);
    expect(collectProduce(state, pond.id)).not.toBeNull();
  });

  it('wait when the store is full, and the others go on', () => {
    const state = village();
    const coop = put(state, 'coop', 4);
    const lodge = put(state, 'woodcutter_lodge', 8);
    give(state, 'herd', 'haul');
    const { amount } = BUILDINGS.coop.produce!;
    state.food = state.storage - amount + 1;
    at(state, 1000);
    expect([waitsForRoom(state, coop), waitsForRoom(state, lodge)]).toEqual([true, false]);
    expect(lodge.batchStart).toBe(1000);
    // A tap finds no more room than the hands do.
    expect(collectProduce(state, coop.id)).toBeNull();
    state.food -= 1;
    at(state, 1001);
    expect(state.food).toBe(state.storage);
    expect(coop.batchStart).toBe(1001);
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
  it('are hauled in by the carters: wood, stone, food and coins alike', () => {
    const state = village();
    put(state, 'woodcutter_lodge', 4);
    put(state, 'stonecutter_yard', 7);
    put(state, 'forager_hut', 10);
    put(state, 'basket_weaver', 13);
    give(state, 'haul');
    // Putting them down cleared a tree or two.
    const { coins, food, wood, stone } = state;
    at(state, 1000);
    expect(state.wood).toBe(wood + BUILDINGS.woodcutter_lodge.produce!.amount);
    expect(state.stone).toBe(stone + BUILDINGS.stonecutter_yard.produce!.amount);
    expect(state.food).toBe(food + BUILDINGS.forager_hut.produce!.amount);
    expect(state.coins).toBe(coins + BUILDINGS.basket_weaver.produce!.amount);
  });

  it('leave what grows wild on land not yet bought', () => {
    const state = village();
    const bush = put(state, 'berry_bush', 4);
    give(state, 'haul');
    state.owned.fill(0);
    const { food } = state;
    at(state, 1000);
    expect(state.food).toBe(food);
    expect(waitsForRoom(state, bush)).toBe(false);
  });
});

describe('over a long while', () => {
  /** A farm of fields and pens; with the perks, if asked. */
  function farm(perks: boolean): GameState {
    const state = village();
    state.food = 100;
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

  it('keeps the hands at work', () => {
    const idle = farm(false);
    pass(idle, 3600);
    const tended = farm(true);
    pass(tended, 3600);
    // Corn every ~6 minutes on four fields, eggs and milk: dozens of batches in an hour.
    expect(tended.automated).toBeGreaterThan(25);
    expect(tended.food).toBeGreaterThan(idle.food + 1000);
  });

  it('stops at the walls of the store, with everything else waiting', () => {
    const state = farm(true);
    state.food = state.storage - 300;
    const coins = state.coins;
    pass(state, 3600);
    expect(state.food).toBeLessThanOrEqual(state.storage);
    expect(state.food).toBeGreaterThan(state.storage - 110);
    expect(state.producers.filter((b) => waitsForRoom(state, b)).length).toBeGreaterThan(0);
    // Nothing is sold over the player's head, and little is spent on seed.
    expect(state.coins).toBeLessThanOrEqual(coins);
  });
});

describe('saving', () => {
  it('keeps the perks and each field\'s crop, and forgets the switches older saves had', () => {
    const state = village(0);
    const field = put(state, 'field', 4);
    const coop = put(state, 'coop', 8);
    give(state, 'replant', 'herd');
    assignCrop(state, field.id, 'potato');
    const data = JSON.parse(JSON.stringify(serialize(state, 1))) as SaveData;
    expect(data.pk).toEqual(['replant', 'herd']);
    expect(data.ab).toEqual([[field.id, 'potato', 0]]);
    data.ab!.push([coop.id, 0, 4 | 128]);
    const loaded = deserialize(data, true)!;
    expect([...loaded.perks]).toEqual(['replant', 'herd']);
    expect(loaded.byId.get(field.id)!.assign).toBe('potato');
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
    expect(loaded.buildings.every((b) => b.assign === null)).toBe(true);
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
