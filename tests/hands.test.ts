import { describe, expect, it } from 'vitest';
import {
  AUTO_DELAY, AUTO_XP, BASE_KIND, BUILDINGS, CROPS, ERAS, HANDS_FAMILY, RAIN_GROWTH, TECHS, TECH_ORDER,
  type BuildingKind, type TechKind,
} from '../src/sim/defs';
import { assignCrop, assignError, automated, handsFamily, handsOn, speedOf, stepHands, switchHands } from '../src/sim/hands';
import { QUESTS, checkQuests, currentQuest } from '../src/sim/quests';
import { backupCodeOf, decodeBackup, deserialize, serialize, type SaveData } from '../src/sim/save';
import { recompute } from '../src/sim/sim';
import {
  TOWNHALL_X, TOWNHALL_Y, collectProduce, cropStage, harvestCrop, insertBuilding, newGame, plantCrop,
  produceReady, refreshCapacity, removeBuilding, townHall, waitsForRoom, type Building, type GameState,
} from '../src/sim/state';
import { pass } from './helpers';

const SEED = 777;
const QUICKER = TECHS.tractor.effect.by;

/** A village in `era` that owns all its land, at the top level, with coins to spare. */
function village(era?: number): GameState {
  const state = newGame(SEED);
  state.owned.fill(1);
  state.level = 10;
  state.coins = 100000;
  townHall(state)!.kind = ERAS[era ?? ERAS.length - 1]!.hall;
  state.rev++;
  refreshCapacity(state);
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

/** Moves the clock on and lets the hands work once, with no rain. */
function at(state: GameState, time: number): void {
  state.time = time;
  stepHands(state, 0);
}

function give(state: GameState, ...techs: TechKind[]): void {
  for (const tech of techs) state.known.add(tech);
}

describe('the families of hands', () => {
  it('put every building that makes something in one, named as first built', () => {
    for (const def of Object.values(BUILDINGS)) {
      if (!def.produce && def.kind !== 'field') continue;
      expect(handsFamily(def.kind), def.kind).not.toBeNull();
    }
    for (const kind of Object.keys(HANDS_FAMILY) as BuildingKind[]) {
      expect(BASE_KIND[kind]).toBe(kind);
      expect(!!BUILDINGS[kind].produce || kind === 'field', kind).toBe(true);
    }
    expect(handsFamily('coop_2')).toBe('pens');
    expect(handsFamily('cottage')).toBeNull();
    // Each family has a technology that brings in what it makes.
    for (const family of ['fields', 'pens', 'works'] as const) {
      expect(TECH_ORDER.filter((t) => TECHS[t].effect.kind === 'hands' && TECHS[t].effect.on.includes(family)), family).toHaveLength(1);
    }
    // They are a little behind a player who taps.
    expect(AUTO_DELAY).toBeGreaterThan(0.1);
    expect(AUTO_DELAY).toBeLessThanOrEqual(0.25);
  });

  it('work in buildings that stand and in new ones, and can be switched off for one of them', () => {
    const state = village();
    const coop = put(state, 'coop', 4);
    const lodge = put(state, 'woodcutter_lodge', -5);
    expect(automated(state, coop)).toBe(false);
    expect(switchHands(state, coop.id, false)).toBe(false);
    give(state, 'herders');
    const pen = put(state, 'cow_pen', -1);
    expect([coop, pen, lodge].map((b) => automated(state, b))).toEqual([true, true, false]);
    expect(switchHands(state, lodge.id, false)).toBe(false);
    expect(switchHands(state, coop.id, false)).toBe(true);
    expect([coop, pen].map((b) => handsOn(state, b))).toEqual([false, true]);
    const batch = coop.batchStart;
    at(state, 1000);
    expect(coop.batchStart).toBe(batch);
    expect(pen.batchStart).toBe(1000);
    // The switch is kept by a save; a building improved keeps it too.
    const again = deserialize(JSON.parse(JSON.stringify(serialize(state, 1))), true)!;
    expect([coop, pen].map((b) => handsOn(again, again.byId.get(b.id)!))).toEqual([false, true]);
    expect(switchHands(state, coop.id, true)).toBe(true);
    at(state, 1001);
    expect(coop.batchStart).toBe(1001);
  });
});

describe('fields', () => {
  it('keep their crop with the seed drill and sow it again whenever they are empty', () => {
    const state = village();
    const field = put(state, 'field', 4);
    expect(assignError(state, field, 'potato')).toBe('tech');
    expect(assignCrop(state, field.id, 'potato')).toBe(false);
    give(state, 'seed_drill');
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
    give(state, 'steam_thresher');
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
    give(state, 'steam_thresher', 'seed_drill');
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

  it('with both skills, keep going round on their own', () => {
    const state = village();
    const field = put(state, 'field', 4);
    give(state, 'seed_drill', 'steam_thresher');
    assignCrop(state, field.id, 'wheat');
    for (let t = 1; t <= 600; t++) at(state, t);
    // One round every growTime·(1 + AUTO_DELAY) seconds, give or take a second's step.
    const rounds = 600 / (CROPS.wheat.growTime * (1 + AUTO_DELAY) + 1);
    expect(state.automated).toBeGreaterThanOrEqual(Math.floor(rounds));
    expect(state.automated).toBeLessThanOrEqual(Math.ceil(600 / (CROPS.wheat.growTime * (1 + AUTO_DELAY))));
  });

  it('grow faster with a tractor, and faster still in the rain: the two multiply', () => {
    const grown = (soil: boolean, rain: number): number => {
      const state = village();
      const field = put(state, 'field', 4);
      if (soil) give(state, 'tractor');
      state.time = 100;
      plantCrop(state, field.id, 'corn');
      state.time = 160;
      stepHands(state, rain);
      // The rain's own share (see waterCrops in sim.ts).
      field.crop!.plantedAt -= RAIN_GROWTH * rain;
      return state.time - field.crop!.plantedAt;
    };
    expect(grown(false, 0)).toBeCloseTo(60);
    expect(grown(true, 0)).toBeCloseTo(60 + QUICKER);
    expect(grown(true, 1) - 59).toBeCloseTo((1 + QUICKER) * (1 + RAIN_GROWTH));
    const state = village();
    const field = put(state, 'field', 4);
    give(state, 'tractor');
    expect(speedOf(state, field)).toBeCloseTo(1 + QUICKER);
  });
});

describe('pens and ponds', () => {
  it('are collected by the herders a little after a batch is ready', () => {
    const state = village();
    const coop = put(state, 'coop', 4);
    give(state, 'herders');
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
    give(state, 'herders', 'railway');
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

  it('come sooner with electricity', () => {
    const state = village();
    const coop = put(state, 'coop', 4);
    give(state, 'electricity');
    const seconds = BUILDINGS.coop.produce!.seconds;
    let t = 0;
    while (!produceReady(state, coop)) at(state, ++t);
    expect(t).toBeLessThan(seconds);
    expect(t).toBeGreaterThanOrEqual(Math.floor(seconds / (1 + QUICKER)));
  });
});

describe('workplaces', () => {
  it('are hauled in by the carters: wood, stone, food and coins alike', () => {
    const state = village();
    put(state, 'woodcutter_lodge', 4);
    put(state, 'stonecutter_yard', 7);
    put(state, 'forager_hut', 10);
    put(state, 'basket_weaver', 13);
    give(state, 'railway');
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
    give(state, 'railway');
    state.owned.fill(0);
    const { food } = state;
    at(state, 1000);
    expect(state.food).toBe(food);
    expect(waitsForRoom(state, bush)).toBe(false);
  });
});

describe('over a long while', () => {
  /** A farm of fields and pens; with the hands, if asked. */
  function farm(perks: boolean): GameState {
    const state = village();
    state.food = 100;
    for (let i = 0; i < 4; i++) {
      const field = put(state, 'field', -12 + 3 * i, 8);
      plantCrop(state, field.id, 'corn');
      if (perks) {
        give(state, 'seed_drill');
        assignCrop(state, field.id, 'corn');
      }
    }
    put(state, 'coop', 4);
    put(state, 'cow_pen', 8);
    if (perks) give(state, 'steam_thresher', 'herders');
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
    // No goal pays in between.
    state.quest = QUESTS.length;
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
  it('keeps what is known, each field\'s crop and each switch', () => {
    const state = village(0);
    const field = put(state, 'field', 4);
    const coop = put(state, 'coop', 8);
    give(state, 'seed_drill', 'herders');
    assignCrop(state, field.id, 'potato');
    switchHands(state, coop.id, false);
    const data = JSON.parse(JSON.stringify(serialize(state, 1))) as SaveData;
    expect(data.rs).toEqual([['seed_drill', 'herders'], 0, 0]);
    expect(data.ab).toEqual([[field.id, 'potato', 0], [coop.id, 0, 1]]);
    const loaded = deserialize(data, true)!;
    expect([...loaded.known]).toEqual(['seed_drill', 'herders']);
    expect(loaded.byId.get(field.id)!.assign).toBe('potato');
    expect(handsOn(loaded, loaded.byId.get(coop.id)!)).toBe(false);
  });

  it('forgets the switches saves had before research, and loads those from before perks', () => {
    const state = village(0);
    const field = put(state, 'field', 4);
    const coop = put(state, 'coop', 8);
    const { rs, ...data } = JSON.parse(JSON.stringify(serialize(state, 1))) as SaveData;
    expect(rs).toEqual([[], 0, 0]);
    expect(data.ab).toBeUndefined();
    const plain = deserialize(structuredClone(data), true)!;
    expect(plain.known.size).toBe(0);
    expect(plain.buildings.every((b) => b.assign === null)).toBe(true);
    const old = deserialize({ ...data, pk: ['replant', 'herd'], ab: [[field.id, 'potato', 0], [coop.id, 0, 4 | 128]] }, true)!;
    expect([...old.known]).toEqual(['seed_drill', 'herders']);
    expect(old.byId.get(field.id)!.assign).toBe('potato');
    expect(handsOn(old, old.byId.get(coop.id)!)).toBe(true);
  });

  it('drops what it does not know, and the strict loader refuses it', async () => {
    const state = village(0);
    const field = put(state, 'field', 4);
    const { rs: _, ...data } = JSON.parse(JSON.stringify(serialize(state, 1))) as SaveData;
    const odd = { ...data, pk: ['replant', 'teleport'], ab: [[field.id, 'mango', 0], [999999, 0, 1]] } as unknown as SaveData;
    const loose = deserialize(odd)!;
    expect([...loose.known]).toEqual(['seed_drill']);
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
    // Everything a goal asks for can be researched in the era the goal comes in.
    let era = 0;
    for (const quest of QUESTS) {
      if (quest.era !== undefined) era = quest.era;
      if (quest.tech) expect(TECHS[quest.tech].age - 1, quest.id).toBeLessThanOrEqual(era);
    }
  });

  it('are met by assigning a crop and by herders working on a pen', () => {
    const state = village();
    const field = put(state, 'field', 4);
    const coop = put(state, 'coop', 8);
    state.quest = QUESTS.findIndex((q) => q.id === 'assign');
    expect(currentQuest(state)).toMatchObject({ current: 0, target: 1 });
    give(state, 'seed_drill');
    checkQuests(state);
    expect(QUESTS[state.quest]!.id).toBe('assign');
    assignCrop(state, field.id, 'wheat');
    checkQuests(state);
    expect(QUESTS[state.quest]!.id).not.toBe('assign');

    state.quest = QUESTS.findIndex((q) => q.id === 'autocollect');
    expect(automated(state, coop)).toBe(false);
    checkQuests(state);
    expect(QUESTS[state.quest]!.id).toBe('autocollect');
    give(state, 'herders');
    checkQuests(state);
    expect(QUESTS[state.quest]!.id).not.toBe('autocollect');
  });
});
