import { describe, expect, it } from 'vitest';
import {
  ALLOWANCE_BELOW, BASE_STORAGE, BUILDINGS, CROPS, LEAVE_HAPPINESS, MAP_H, MAP_W,
  MERCHANT_DEALS, MERCHANT_MAX_GAP, MERCHANT_FIRST_MAX, MERCHANT_FIRST_MIN, MERCHANT_MIN_GAP, MERCHANT_RATE, MERCHANT_STAY,
  LEAVE_SECONDS, MOVE_IN_HAPPINESS, ORDER_DISCARD_SECONDS, ORDER_MAX_SHARE, ORDER_PREMIUM_MAX, ORDER_PREMIUM_MIN, ORDER_REFILL_SECONDS,
  START_COINS, STORES, TICK, VALUE, ANIMAL_VARIANTS, ANIMAL_VARIANT_SHARE, BASE_KIND, CITIZEN_BODIES, CITIZEN_HEADS,
  CITIZEN_JOB_HEADS, JOB_HEAD_SHARE, PET_SHARE,
  MODEL_VARIANTS, isKind, LAND_LEVEL_CAP, LAND_LEVEL_FIRST, LAND_PLOTS_PER_LEVEL, LAND_PRICE_BASE, LAND_PRICE_GROWTH,
  LAND_PRICE_ROUND, LAND_PRICE_STEP, LAND_XP_SHARE, MAX_LEVEL, ORIGINAL_MAP_SIZE, PLOT_COUNT, PLOT_MIN_LAND, PLOT_SIZE, PLOTS_X, PLOTS_Y, START_PLOT_X,
  START_PLOT_Y, CHILD_SHARE, ERAS,
  CROP_ORDER,
  type BuildingKind, type Category, type CropKind, type Stored,
} from '../src/sim/defs';
import {
  animalModel, animalVariant, citizenBody, citizenHead, homeTrades, isChild, modelFor, petOf, tradeOf, wearsJobHead,
} from '../src/sim/variants';
import { doorTile, setStressWalkers, stressWalkerCount } from '../src/sim/citizens';
import { findPath, isWalkable } from '../src/sim/path';
import { QUESTS, checkQuests, currentQuest, questFromSave, questId } from '../src/sim/quests';
import { isDecoration } from '../src/sim/categories';
import {
  BACKUP_PREFIX, BACKUP_VERSION, MAX_BACKUP_LENGTH, MAX_DECOMPRESSED_BYTES, MAX_SAFE_ID, MAX_SAVE_TIME, MAX_SAVE_VALUE,
  backupCodeOf, decodeBackup, deserialize, encodeBackup, encodeBackupSync, serialize, type SaveData,
} from '../src/sim/save';
import { happinessTarget, recompute, step } from '../src/sim/sim';
import {
  TOWNHALL_X, TOWNHALL_Y, addXp, buildingAt, buyPlot, landError, landLevel, landLevelFor, landPrice, landPriceFor,
  onWildLand, plotIndex, plotLand, plotOfTile, plotRect, plotsBought, plotsForSale, plotsOwned, tileOwned, townHallAt, collectProduce, cropProgress, cropStage, emptyState,
  harvestCrop, insertBuilding, newGame, placeBuilding, placementError, plantCrop, produceProgress, produceReady,
  refreshCapacity, refundOf, removeBuilding, tileIndex, waitsForRoom, townHall, upgradeError, upgradePrice,
  type GameState,
} from '../src/sim/state';
import { VISITABLE } from '../src/sim/citizens';
import { gainsOf } from '../src/ui/facts';
import { goalWaiting } from '../src/ui/guide';
import {
  anyOrderFillable, cartSpot, canFill, discardOrder, fillOrder, makeOrder, makes, merchantHere, onWagon, orderSlotCount,
  swapError, swapWithMerchant,
} from '../src/sim/trade';
import { catchUp, improve, pass } from './helpers';

const SEED = 1234;

function run(state: GameState, seconds: number): void {
  const steps = Math.round(seconds / TICK);
  for (let i = 0; i < steps; i++) step(state, TICK);
}

/**
 * Raises the village to `era` (the last, by default): its town hall to that
 * tier, or, on a map with no hall, the era itself. For tests about something
 * other than eras that need what later eras open.
 */
function inEra(state: GameState, era = ERAS.length - 1): void {
  const hall = townHall(state);
  if (hall) hall.kind = ERAS[era]!.hall;
  else state.era = era;
  state.rev++;
  refreshCapacity(state);
}

/** No goal pays anything over the next seconds. */
function paysNothing(state: GameState, seconds: number): void {
  state.events.length = 0;
  pass(state, seconds);
  expect(state.events.filter((e) => e.type === 'quest')).toEqual([]);
}

/** A clear spot in the starting clearing, offset from the town hall. */
const spot = (dx: number, dy: number): [number, number] => [TOWNHALL_X + dx, TOWNHALL_Y + dy];

describe('new game', () => {
  it('is deterministic for a seed', () => {
    const a = newGame(SEED);
    const b = newGame(SEED);
    expect(a.buildings.map((x) => [x.kind, x.x, x.y])).toEqual(b.buildings.map((x) => [x.kind, x.x, x.y]));
  });

  it('starts with a town hall, wild trees, water, and a clearing to build in', () => {
    const state = newGame(SEED);
    expect(state.buildings.filter((b) => b.kind === 'townhall')).toHaveLength(1);
    const trees = state.buildings.filter((b) => b.kind.startsWith('tree_')).length;
    expect(state.buildings.some((b) => b.kind === 'tree_birch')).toBe(true);
    // Sized for the map: on the original 48×48 there were between 80 and 500.
    const area = (MAP_W * MAP_H) / (48 * 48);
    expect(trees).toBeGreaterThan(80 * area);
    expect(trees).toBeLessThan(500 * area);
    expect(state.water.reduce((n, w) => n + w, 0)).toBeGreaterThan(40);
    for (let dy = -4; dy < 7; dy++) {
      for (let dx = -4; dx < 7; dx++) {
        const b = buildingAt(state, TOWNHALL_X + dx, TOWNHALL_Y + dy);
        expect(b === null || b.kind === 'townhall').toBe(true);
      }
    }
  });

  it('never puts a building on water or outside the map', () => {
    const state = newGame(SEED);
    for (const b of state.buildings) {
      const def = BUILDINGS[b.kind];
      expect(b.x >= 0 && b.y >= 0 && b.x + def.w <= MAP_W && b.y + def.h <= MAP_H).toBe(true);
      expect(state.water[tileIndex(b.x, b.y)]).toBe(0);
    }
  });
});

describe('placing and removing', () => {
  it('charges coins, blocks overlaps, and refunds half on removal', () => {
    const state = newGame(SEED);
    const [x, y] = spot(4, 0);
    const cottage = placeBuilding(state, 'cottage', x, y)!;
    expect(cottage).not.toBeNull();
    expect(state.coins).toBe(START_COINS - BUILDINGS.cottage.cost);
    expect(placementError(state, 'well', x + 1, y + 1)).toBe('occupied');
    expect(removeBuilding(state, cottage.id)).toEqual({ coins: BUILDINGS.cottage.cost / 2, wood: 0, stone: 0 });
    expect(placementError(state, 'well', x + 1, y + 1)).toBeNull();
  });

  it('refuses water, the map edge, locked buildings, and unaffordable ones', () => {
    const state = newGame(SEED);
    // Water on the village's own land: on wild land the land comes first.
    const waterTile = state.water.findIndex((w, i) => w === 1 && tileOwned(state, i % MAP_W, Math.floor(i / MAP_W)));
    expect(waterTile).toBeGreaterThanOrEqual(0);
    expect(placementError(state, 'well', waterTile % MAP_W, Math.floor(waterTile / MAP_W))).toBe('water');
    expect(placementError(state, 'cottage', MAP_W - 1, 5)).toBe('bounds');
    const [x, y] = spot(4, 0);
    expect(placementError(state, 'tavern', x, y)).toBe('level');
    state.coins = 10;
    expect(placementError(state, 'cottage', x, y)).toBe('coins');
    expect(placeBuilding(state, 'cottage', x, y)).toBeNull();
    expect(state.coins).toBe(10);
  });

  it('does not let the town hall be removed', () => {
    const state = newGame(SEED);
    const hall = state.buildings.find((b) => b.kind === 'townhall')!;
    expect(removeBuilding(state, hall.id)).toBeNull();
    expect(state.byId.has(hall.id)).toBe(true);
  });
});

describe('food, taxes and the allowance', () => {
  it('hungry villagers pay no taxes, and the village earns again once fed', () => {
    const state = newGame(SEED);
    state.coins = 5000;
    state.food = 150;
    placeBuilding(state, 'cottage', ...spot(4, 0));
    placeBuilding(state, 'well', ...spot(6, 1));
    run(state, 120);
    expect(state.population).toBeGreaterThan(0);

    state.food = 0;
    run(state, 2);
    const hungry = state.coins;
    run(state, 60);
    expect(state.coins).toBe(hungry);

    state.food = 150;
    run(state, 60);
    expect(state.coins).toBeGreaterThan(hungry);
  });

  it('hunger drags happiness down far enough that nobody moves in', () => {
    const fed = happinessTarget({ food: 1, water: 1, jobs: 1, market: 1, beauty: 1 });
    const starving = happinessTarget({ food: 0, water: 1, jobs: 1, market: 1, beauty: 1 });
    expect(fed).toBe(100);
    expect(starving).toBeLessThan(MOVE_IN_HAPPINESS);
    // ...but a home with everything else is not emptied by it.
    expect(starving).toBeGreaterThanOrEqual(LEAVE_HAPPINESS);
  });

  it('earns taxes only until the food runs out', () => {
    const make = (): GameState => {
      const state = newGame(SEED);
      state.coins = 5000;
      state.level = 5;
      state.food = 150;
      // A home with everything, so that hunger alone does not empty it.
      placeBuilding(state, 'cottage', ...spot(4, 0));
      placeBuilding(state, 'well', ...spot(6, 1));
      placeBuilding(state, 'market', ...spot(4, 3));
      placeBuilding(state, 'garden', ...spot(6, -2));
      run(state, 120);
      state.food = 60;
      return state;
    };
    const state = make();
    const before = state.coins;
    pass(state, 30 * 60);
    expect(state.food).toBe(0);
    const { coins } = state;
    expect(coins).toBeGreaterThan(before);
    pass(state, 60 * 60);
    expect(state.coins).toBe(coins);
  });

  it('a player with nothing left is paid a small allowance, enough for a field and seeds', () => {
    const state = newGame(SEED);
    state.coins = 0;
    // What is in store counts too, at its worth.
    const rest = ALLOWANCE_BELOW - state.food * VALUE.food;
    run(state, 10 * 60);
    expect(state.coins).toBe(rest);
    expect(rest).toBeGreaterThanOrEqual(BUILDINGS.field.cost + CROPS.wheat.cost);
    // It stops there: it is a safety net, not an income.
    run(state, 10 * 60);
    expect(state.coins).toBe(rest);
    // Nor is it for a village that keeps its riches in the store.
    state.coins = 0;
    state.wood = 100;
    run(state, 60);
    expect(state.coins).toBe(0);
  });

  it('clearing what grew wild pays nothing; clearing what was built pays half', () => {
    const state = newGame(SEED);
    const ownedOak = (s: GameState) => s.buildings.find((b) => b.kind === 'tree_oak' && !onWildLand(s, b))!;
    const wild = ownedOak(state);
    const coins = state.coins;
    expect(removeBuilding(state, wild.id)).toEqual({ coins: 0, wood: 0, stone: 0 });
    expect(state.coins).toBe(coins);

    const planted = placeBuilding(state, 'tree_oak', ...spot(4, 0))!;
    expect(removeBuilding(state, planted.id)!.coins).toBe(Math.floor(BUILDINGS.tree_oak.cost / 2));

    // The difference survives a save.
    const other = ownedOak(state);
    const loaded = deserialize(JSON.parse(JSON.stringify(serialize(state, 1))))!;
    expect(removeBuilding(loaded, other.id)!.coins).toBe(0);
  });
});

describe('improving homes', () => {
  it('turns a cottage into a bigger home in place, keeping its villagers', () => {
    const state = newGame(SEED);
    state.coins = 5000;
    state.food = 150;
    const cottage = placeBuilding(state, 'cottage', ...spot(4, 0))!;
    placeBuilding(state, 'well', ...spot(6, 1));
    run(state, 120);
    const residents = cottage.residents;
    expect(residents).toBeGreaterThan(0);

    // Locked until the level is reached.
    expect(state.level).toBeLessThan(BUILDINGS.cottage_2.level);
    expect(upgradeError(state, cottage)).toBe('level');
    expect(improve(state, cottage.id)).toBeNull();

    state.level = BUILDINGS.cottage_2.level;
    expect(upgradeError(state, cottage)).toBe('wood');
    state.wood = BUILDINGS.cottage_2.wood!;
    const price = upgradePrice(state, 'cottage')!;
    expect(price).toBe(BUILDINGS.cottage_2.cost - BUILDINGS.cottage.cost);
    const coins = state.coins;
    const rev = state.rev;
    expect(improve(state, cottage.id)).toBe(price);
    expect([state.coins, state.wood]).toEqual([coins - price, 0]);
    expect(cottage.kind).toBe('cottage_2');
    expect(cottage.residents).toBe(residents);
    expect(state.housing).toBe(BUILDINGS.cottage_2.housing);
    expect(state.rev).toBeGreaterThan(rev);
    expect(state.stats.upgraded).toBe(1);
    expect(buildingAt(state, cottage.x + 1, cottage.y + 1)).toBe(cottage);

    // More villagers move into the extra room.
    run(state, 120);
    expect(cottage.residents).toBeGreaterThan(residents);
    expect(state.citizens.filter((c) => c.home === cottage.id)).toHaveLength(cottage.residents);
  });

  it('stops at the top, refuses without coins, refunds half the full value, and survives a save', () => {
    const state = newGame(SEED);
    state.level = 10;
    inEra(state, BUILDINGS.cottage_3.era);
    state.coins = BUILDINGS.cottage.cost + upgradePrice(state, 'cottage')!;
    state.wood = 100;
    const cottage = placeBuilding(state, 'cottage', ...spot(4, 0))!;
    expect(improve(state, cottage.id)).not.toBeNull();
    expect(upgradeError(state, cottage)).toBe('coins');
    state.coins = 5000;
    // A home never needs stone: villagers' beds do not wait on the hills.
    expect(BUILDINGS.cottage_3.stone).toBeUndefined();
    expect(improve(state, cottage.id)).not.toBeNull();
    expect(cottage.kind).toBe('cottage_3');
    expect(upgradeError(state, cottage)).toBe('top');
    expect(upgradePrice(state, 'cottage_3')).toBeNull();

    const loaded = deserialize(JSON.parse(JSON.stringify(serialize(state, 1))))!;
    expect(loaded.byId.get(cottage.id)!.kind).toBe('cottage_3');
    expect(loaded.housing).toBe(BUILDINGS.cottage_3.housing);
    expect(loaded.stats.upgraded).toBe(2);

    expect(removeBuilding(state, cottage.id)!.coins).toBe(Math.floor(BUILDINGS.cottage_3.cost / 2));
  });

  it('only the first size can be built directly', () => {
    expect(BUILDINGS.cottage.category).toBe('homes');
    expect(BUILDINGS.cottage_2.category).toBeNull();
    expect(BUILDINGS.cottage_3.category).toBeNull();
  });
});

describe('needs and happiness', () => {
  it('counts a well only within its radius', () => {
    const state = newGame(SEED);
    const near = placeBuilding(state, 'cottage', ...spot(4, 0))!;
    state.coins = 1000;
    const far = insertBuilding(state, 'cottage', 2, 2);
    placeBuilding(state, 'well', ...spot(6, 1));
    recompute(state);
    expect(near.needs.water).toBe(1);
    expect(far.needs.water).toBe(0);
  });

  it('weights needs so that everything met is 100 and nothing met is 0', () => {
    expect(happinessTarget({ food: 1, water: 1, jobs: 1, market: 1, beauty: 1 })).toBe(100);
    expect(happinessTarget({ food: 0, water: 0, jobs: 0, market: 0, beauty: 0 })).toBe(0);
  });

  it('fills a comfortable cottage with villagers and keeps the head count consistent', () => {
    const state = newGame(SEED);
    const cottage = placeBuilding(state, 'cottage', ...spot(4, 0))!;
    placeBuilding(state, 'well', ...spot(6, 1));
    run(state, 120);
    expect(cottage.residents).toBe(BUILDINGS.cottage.housing);
    expect(state.population).toBe(4);
    expect(state.citizens.filter((c) => c.home === cottage.id)).toHaveLength(4);
    expect(state.happiness).toBeGreaterThan(55);
  });

  it('leaves a cottage empty when it has no water, market or greenery and no food', () => {
    const state = emptyState(SEED);
    state.food = 0;
    const cottage = insertBuilding(state, 'cottage', 20, 20);
    run(state, 120);
    expect(cottage.residents).toBe(0);
  });

  it('sends villagers away from a miserable home', () => {
    const state = emptyState(SEED);
    const cottage = insertBuilding(state, 'cottage', 20, 20);
    cottage.residents = 4;
    state.food = 0;
    recompute(state);
    run(state, 200);
    expect(cottage.residents).toBeLessThan(4);
    expect(state.population).toBe(cottage.residents);
  });

  it('removing a home removes its villagers', () => {
    const state = newGame(SEED);
    const cottage = placeBuilding(state, 'cottage', ...spot(4, 0))!;
    placeBuilding(state, 'well', ...spot(6, 1));
    run(state, 120);
    removeBuilding(state, cottage.id);
    run(state, 1);
    expect(state.population).toBe(0);
    expect(state.citizens).toHaveLength(0);
  });
});

describe('crops', () => {
  it('grows through its stages and pays out on harvest', () => {
    const state = newGame(SEED);
    const field = placeBuilding(state, 'field', ...spot(4, 0))!;
    expect(harvestCrop(state, field.id)).toBeNull();
    const coins = state.coins;
    expect(plantCrop(state, field.id, 'wheat')).toBe(true);
    expect(state.coins).toBe(coins - CROPS.wheat.cost);
    expect(plantCrop(state, field.id, 'wheat')).toBe(false);
    expect(cropStage(state, field)).toBe(1);
    run(state, CROPS.wheat.growTime / 2);
    expect(cropStage(state, field)).toBe(2);
    expect(harvestCrop(state, field.id)).toBeNull();
    run(state, CROPS.wheat.growTime / 2 + 1);
    expect(cropStage(state, field)).toBe(3);

    const food = state.food;
    const result = harvestCrop(state, field.id)!;
    expect(result.food).toBe(CROPS.wheat.food);
    expect(state.food).toBe(food + CROPS.wheat.food);
    expect(field.crop).toBeNull();
    expect(state.stats.harvested).toBe(1);
  });

  it('leaves a ripe crop standing while the store is full, and loses nothing', () => {
    const state = newGame(SEED);
    const field = placeBuilding(state, 'field', ...spot(4, 0))!;
    plantCrop(state, field.id, 'wheat');
    run(state, CROPS.wheat.growTime + 1);
    state.food = BASE_STORAGE - CROPS.wheat.food + 1;
    const coins = state.coins;
    expect(waitsForRoom(state, field)).toBe(true);
    expect(harvestCrop(state, field.id)).toBeNull();
    expect([state.food, state.coins, state.stats.harvested]).toEqual([BASE_STORAGE - CROPS.wheat.food + 1, coins, 0]);
    state.food -= 1;
    expect(harvestCrop(state, field.id)).toEqual({ crop: 'wheat', food: CROPS.wheat.food, xp: CROPS.wheat.xp });
    expect(state.food).toBe(BASE_STORAGE);
    // Food, and nothing but food.
    expect(state.coins).toBe(coins);
  });

  it('counts a windmill or barn built a moment before the harvest', () => {
    const state = newGame(SEED);
    state.coins = 5000;
    state.wood = 200;
    state.level = 5;
    const field = placeBuilding(state, 'field', ...spot(4, 0))!;
    plantCrop(state, field.id, 'wheat');
    run(state, 31);
    insertBuilding(state, 'windmill', ...spot(4, 3));
    recompute(state);
    // No simulation step in between: the bonus must already apply.
    const result = harvestCrop(state, field.id)!;
    expect(result.food).toBe(Math.round(CROPS.wheat.food * 1.25));

    const barn = placeBuilding(state, 'barn', ...spot(7, 0))!;
    expect(state.storage).toBe(BASE_STORAGE + BUILDINGS.barn.storage!);
    state.food = state.storage;
    const coins = state.coins;
    const refund = removeBuilding(state, barn.id)!;
    expect(state.storage).toBe(BASE_STORAGE);
    // What no longer fits is kept until it is used.
    expect(state.food).toBe(BASE_STORAGE + BUILDINGS.barn.storage!);
    expect(state.coins).toBe(coins + refund.coins);
  });

  it('locks crops behind levels', () => {
    const state = newGame(SEED);
    const field = placeBuilding(state, 'field', ...spot(4, 0))!;
    expect(plantCrop(state, field.id, 'pumpkin')).toBe(false);
  });

  it('clamps cropProgress at 0 when plantedAt is ahead of time', () => {
    const state = newGame(SEED);
    const field = placeBuilding(state, 'field', ...spot(4, 0))!;
    field.crop = { kind: 'wheat', plantedAt: state.time + 500 };
    expect(cropProgress(state, field)).toBe(0);
    expect(cropStage(state, field)).toBe(1);
  });
});

describe('animals', () => {
  const PENS = ['coop', 'sheep_pen', 'cow_pen'] as const;

  /** A village rich and experienced enough to build any pen. */
  function farm(): GameState {
    const state = newGame(SEED);
    state.coins = 100000;
    state.wood = state.stone = 400;
    state.level = 10;
    state.xp = 5000;
    return state;
  }

  it('defines a pen of each kind in the Animals tab with sensible numbers', () => {
    for (const kind of PENS) {
      const def = BUILDINGS[kind];
      expect(def.category).toBe('animals');
      expect(def.produce).toBeDefined();
      expect(def.produce!.count).toBeGreaterThan(0);
      expect(def.produce!.seconds).toBeGreaterThan(0);
      expect(def.produce!.amount).toBeGreaterThan(0);
      expect(VISITABLE.has(kind)).toBe(true);
    }
    expect([BUILDINGS.coop.w, BUILDINGS.sheep_pen.w, BUILDINGS.cow_pen.w]).toEqual([2, 3, 3]);
  });

  it('finishes a batch on time, then waits without piling up', () => {
    const state = farm();
    const coop = placeBuilding(state, 'coop', ...spot(4, 0))!;
    const produce = BUILDINGS.coop.produce!;
    expect(produceProgress(state, coop)).toBe(0);
    expect(collectProduce(state, coop.id)).toBeNull();
    run(state, produce.seconds - 1);
    expect(produceReady(state, coop)).toBe(false);
    expect(produceProgress(state, coop)).toBeGreaterThan(0.9);
    expect(collectProduce(state, coop.id)).toBeNull();
    run(state, 1.5);
    expect(produceReady(state, coop)).toBe(true);
    expect(produceProgress(state, coop)).toBe(1);

    // Waiting three more batches' worth still gives just one batch.
    run(state, produce.seconds * 3);
    const coins = state.coins;
    const food = state.food;
    const xp = state.xp;
    const result = collectProduce(state, coop.id)!;
    expect(result).toEqual({ kind: 'coop', gives: 'food', amount: produce.amount, xp: produce.xp });
    expect(state.food).toBe(food + produce.amount);
    expect(state.coins).toBe(coins);
    expect(state.xp).toBe(xp + produce.xp);
    expect(state.stats.collected).toBe(1);
    // The next batch starts at once.
    expect(produceReady(state, coop)).toBe(false);
    expect(collectProduce(state, coop.id)).toBeNull();
    run(state, produce.seconds + 0.5);
    expect(collectProduce(state, coop.id)).not.toBeNull();
    expect(state.stats.collected).toBe(2);
  });

  it('gives coins for wool, food for milk, and the windmill helps neither', () => {
    const state = farm();
    const pen = placeBuilding(state, 'sheep_pen', ...spot(4, 0))!;
    const cows = placeBuilding(state, 'cow_pen', ...spot(4, 4))!;
    placeBuilding(state, 'windmill', ...spot(8, 0));
    run(state, BUILDINGS.sheep_pen.produce!.seconds + 1);
    const { food, coins } = state;
    expect(collectProduce(state, pen.id)).toMatchObject({ gives: 'coins', amount: BUILDINGS.sheep_pen.produce!.amount });
    expect([state.food, state.coins]).toEqual([food, coins + BUILDINGS.sheep_pen.produce!.amount]);
    expect(collectProduce(state, cows.id)).toMatchObject({ gives: 'food', amount: BUILDINGS.cow_pen.produce!.amount });
  });

  it('keeps a finished batch waiting while the store is full; coins always fit', () => {
    const state = farm();
    const cows = placeBuilding(state, 'cow_pen', ...spot(4, 0))!;
    const sheep = placeBuilding(state, 'sheep_pen', ...spot(4, 4))!;
    run(state, BUILDINGS.sheep_pen.produce!.seconds + 1);
    const { amount } = BUILDINGS.cow_pen.produce!;
    state.food = state.storage - amount + 1;
    expect(waitsForRoom(state, cows)).toBe(true);
    expect(collectProduce(state, cows.id)).toBeNull();
    expect(collectProduce(state, sheep.id)).not.toBeNull();
    state.food -= 1;
    expect(collectProduce(state, cows.id)!.amount).toBe(amount);
    expect(state.food).toBe(state.storage);
  });

  it('is not a crop: harvesting a pen or collecting from a field does nothing', () => {
    const state = farm();
    const coop = placeBuilding(state, 'coop', ...spot(4, 0))!;
    const field = placeBuilding(state, 'field', ...spot(4, 3))!;
    plantCrop(state, field.id, 'wheat');
    run(state, 200);
    expect(harvestCrop(state, coop.id)).toBeNull();
    expect(collectProduce(state, field.id)).toBeNull();
    expect(produceReady(state, field)).toBe(false);
  });

  it('saves and loads a pen with its timer', () => {
    const state = farm();
    const coop = placeBuilding(state, 'coop', ...spot(4, 0))!;
    const pen = placeBuilding(state, 'sheep_pen', ...spot(4, 3))!;
    run(state, BUILDINGS.coop.produce!.seconds + 1);
    expect(collectProduce(state, coop.id)).not.toBeNull();
    run(state, BUILDINGS.coop.produce!.seconds + 5);
    expect(collectProduce(state, coop.id)).not.toBeNull();
    run(state, 20);

    const loaded = deserialize(JSON.parse(JSON.stringify(serialize(state, 5000))))!;
    const a = loaded.byId.get(coop.id)!;
    const b = loaded.byId.get(pen.id)!;
    expect(a.batchStart).toBe(coop.batchStart);
    expect(b.batchStart).toBe(pen.batchStart);
    expect(produceProgress(loaded, a)).toBeCloseTo(produceProgress(state, coop), 6);
    expect(loaded.stats.collected).toBe(2);
    expect(loaded.jobs).toBe(state.jobs);
  });

  it('loads a save made before animals existed', () => {
    const old = {
      v: 1, seed: SEED, rng: 77, time: 500, coins: 900, food: 40, xp: 30, level: 2, nextId: 400, quest: 3,
      stats: { planted: 2, harvested: 1, built: 3 }, savedAt: 1000, mw: MAP_W, mh: MAP_H,
      b: [
        [1, 'townhall', TOWNHALL_X, TOWNHALL_Y, 0, 50, 0, 0],
        [2, 'cottage', TOWNHALL_X + 4, TOWNHALL_Y, 0, 60, 0, 0],
        [3, 'field', TOWNHALL_X + 4, TOWNHALL_Y + 3, 0, 50, 'wheat', 480],
      ],
    };
    const loaded = deserialize(JSON.parse(JSON.stringify(old)))!;
    expect(loaded).not.toBeNull();
    expect(loaded.buildings).toHaveLength(3);
    expect(loaded.stats).toEqual({ planted: 2, harvested: 1, built: 3, upgraded: 0, collected: 0, filled: 0, traded: 0, caravans: 0, seasonal: 0 });
    expect(loaded.byId.get(3)!.crop).toEqual({ kind: 'wheat', plantedAt: 480 });
    // The old save can then gain a pen, which starts a batch at the current time.
    loaded.coins = 5000;
    const coop = placeBuilding(loaded, 'coop', TOWNHALL_X - 4, TOWNHALL_Y)!;
    expect(coop.batchStart).toBe(500);
    // A pen entry without a batch start (hand-edited or truncated) begins a fresh batch.
    const short = deserialize({ ...old, b: [...old.b, [9, 'coop', TOWNHALL_X - 4, TOWNHALL_Y, 0, 50, 0, 0]] })!;
    expect(short.byId.get(9)!.batchStart).toBe(500);
    expect(produceReady(short, short.byId.get(9)!)).toBe(false);
  });

  it('has goals for building a coop and collecting from animals', () => {
    const state = farm();
    state.quest = QUESTS.findIndex((q) => q.text === 'Build a chicken coop');
    expect(state.quest).toBeGreaterThan(0);
    expect(QUESTS[state.quest]!.progress(state)).toEqual([0, 1]);
    const coop = placeBuilding(state, 'coop', ...spot(4, 0))!;
    expect(QUESTS[state.quest]!.progress(state)).toEqual([1, 1]);

    const collect = QUESTS.findIndex((q) => q.text === 'Collect from your animals 5 times');
    expect(collect).toBeGreaterThan(state.quest);
    state.quest = collect;
    for (let i = 0; i < 5; i++) {
      run(state, BUILDINGS.coop.produce!.seconds + 0.5);
      expect(collectProduce(state, coop.id)).not.toBeNull();
    }
    expect(QUESTS[collect]!.progress(state)).toEqual([5, 5]);
  });
});

describe('while the game is closed', () => {
  it('the village stands still: when a save was made changes nothing', () => {
    const state = newGame(SEED);
    placeBuilding(state, 'cottage', ...spot(4, 0));
    placeBuilding(state, 'well', ...spot(6, 1));
    plantCrop(state, placeBuilding(state, 'field', ...spot(4, 3))!.id, 'wheat');
    run(state, 20);
    const load = (savedAt: number): unknown => {
      const loaded = deserialize(JSON.parse(JSON.stringify(serialize(state, savedAt))), true)!;
      return serialize(loaded, 0);
    };
    expect(load(0)).toEqual(load(Date.now() - 7 * 86400_000));
    expect(load(0)).toMatchObject({ time: state.time, coins: state.coins, food: state.food });
  });

  it('loses nothing that was running: the fraction of a coin, and how long a home has been unhappy', () => {
    const state = newGame(SEED);
    const home = placeBuilding(state, 'cottage', ...spot(4, 0))!;
    home.residents = 3;
    home.happiness = 0;
    state.food = 0;
    pass(state, LEAVE_SECONDS - 5);
    expect(home.leaveTimer).toBeGreaterThan(0);
    state.coinFrac = 0.75;
    // Loaded again and again, the villager still leaves in time.
    let now = state;
    for (let i = 0; i < 8; i++) {
      now = deserialize(JSON.parse(JSON.stringify(serialize(now, i))), true)!;
      if (i === 0) expect([now.coinFrac, now.byId.get(home.id)!.leaveTimer]).toEqual([0.75, home.leaveTimer]);
      now.byId.get(home.id)!.happiness = 0;
      pass(now, 1);
    }
    expect(now.byId.get(home.id)!.residents).toBe(2);
  });
});

describe('save and load', () => {
  it('round-trips the village', () => {
    const state = newGame(SEED);
    placeBuilding(state, 'cottage', ...spot(4, 0));
    placeBuilding(state, 'well', ...spot(6, 1));
    const field = placeBuilding(state, 'field', ...spot(4, 3))!;
    plantCrop(state, field.id, 'wheat');
    run(state, 90);

    const loaded = deserialize(JSON.parse(JSON.stringify(serialize(state, 5000))))!;
    expect(loaded).not.toBeNull();
    expect(loaded.coins).toBe(state.coins);
    expect(loaded.time).toBe(state.time);
    expect(loaded.population).toBe(state.population);
    expect(loaded.citizens).toHaveLength(state.population);
    expect(loaded.buildings.map((b) => [b.id, b.kind, b.x, b.y, b.residents]))
      .toEqual(state.buildings.map((b) => [b.id, b.kind, b.x, b.y, b.residents]));
    expect(loaded.byId.get(field.id)!.crop).toEqual(field.crop);
    expect(Array.from(loaded.grid)).toEqual(Array.from(state.grid));
    expect(loaded.quest).toBe(state.quest);
    // New ids must not collide with loaded ones.
    const added = insertBuilding(loaded, 'well', 2, 2);
    expect(state.byId.has(added.id)).toBe(false);
  });

  it('restores happiness and needs at once, without disturbing the random sequence', () => {
    const state = newGame(SEED);
    state.coins = 5000;
    state.level = 5;
    state.food = 150;
    const cottage = placeBuilding(state, 'cottage', ...spot(4, 0))!;
    placeBuilding(state, 'well', ...spot(6, 1));
    placeBuilding(state, 'market', ...spot(4, 3));
    placeBuilding(state, 'garden', ...spot(6, -2));
    run(state, 120);
    expect(state.population).toBeGreaterThan(0);

    const loaded = deserialize(JSON.parse(JSON.stringify(serialize(state, 1000))))!;
    const home = loaded.byId.get(cottage.id)!;
    expect(loaded.happiness).toBeCloseTo(state.happiness, 0);
    expect(home.needs.food).toBe(cottage.needs.food);
    expect(home.needs.jobs).toBe(cottage.needs.jobs);
    expect(home.needs.water).toBe(1);
    expect(loaded.rng).toBe(state.rng);
    expect(loaded.storage).toBe(state.storage);
  });

  it('rejects data it does not understand', () => {
    expect(deserialize(null)).toBeNull();
    expect(deserialize({ v: 999, b: [] })).toBeNull();
    expect(deserialize('nope')).toBeNull();
    expect(deserialize({ v: 1, seed: SEED, b: ['bad-entry'] })).toBeNull();
  });

  it('rejects absurd or non-integer numbers and clamps wb in non-strict mode', () => {
    const valid = serialize(newGame(SEED), 1000);
    const badNumbers: unknown[] = [
      { ...valid, nextId: 1e20 },
      { ...valid, nextId: Number.MAX_SAFE_INTEGER },
      { ...valid, nextId: MAX_SAFE_ID + 1 },
      { ...valid, nextId: 1.5 },
      { ...valid, nextId: 0 },
      { ...valid, time: 1e20 },
      { ...valid, time: MAX_SAVE_TIME + 1 },
      { ...valid, coins: 1e20 },
      { ...valid, coins: MAX_SAVE_VALUE + 1 },
      { ...valid, food: 1e30 },
      { ...valid, xp: MAX_SAVE_VALUE + 1 },
      { ...valid, quest: 1.5 },
      { ...valid, quest: MAX_SAVE_VALUE + 1 },
      { ...valid, stats: { ...valid.stats, planted: 1.5 } },
      { ...valid, stats: { ...valid.stats, harvested: MAX_SAVE_VALUE + 1 } },
      { ...valid, stats: { ...valid.stats, built: 1e20 } },
      { ...valid, b: [[MAX_SAFE_ID + 1, 'townhall', TOWNHALL_X, TOWNHALL_Y, 0, 50, 0, 0]] },
    ];
    for (const payload of badNumbers) {
      expect(deserialize(payload, false)).toBeNull();
      expect(deserialize(payload, true)).toBeNull();
    }

    // Non-strict mode clamps wildBelow to [0, nextId].
    const clampedHigh = deserialize({ ...valid, wb: 1e20 }, false)!;
    expect(clampedHigh).not.toBeNull();
    expect(clampedHigh.wildBelow).toBe(clampedHigh.nextId);
    const clampedLow = deserialize({ ...valid, wb: -50 }, false)!;
    expect(clampedLow).not.toBeNull();
    expect(clampedLow.wildBelow).toBe(0);

    // Strict mode rejects invalid wb values, and allows undefined, 0, or nextId.
    for (const badWb of [-1, 1.5, 1e20, valid.nextId + 1, '5', null]) {
      expect(deserialize({ ...valid, wb: badWb as unknown as number }, true)).toBeNull();
    }
    const { wb: _omitted, ...withoutWb } = valid;
    expect(deserialize(withoutWb, true)?.wildBelow).toBe(0);
    expect(deserialize({ ...valid, wb: 0 }, true)?.wildBelow).toBe(0);
    expect(deserialize({ ...valid, wb: valid.nextId }, true)?.wildBelow).toBe(valid.nextId);
  });

  it('enforces structural invariants in strict mode', () => {
    const baseState = newGame(SEED);
    baseState.time = 200;
    const valid = serialize(baseState, 1000);
    const hall: unknown[] = [1, 'townhall', TOWNHALL_X, TOWNHALL_Y, 0, 50, 0, 0];

    // Water tile from the same seed.
    const waterIdx = baseState.water.indexOf(1);
    const wx = waterIdx % MAP_W;
    const wy = Math.floor(waterIdx / MAP_W);

    const strictBad: unknown[] = [
      // Building on water
      { ...valid, b: [hall, [2, 'well', wx, wy, 0, 50, 0, 0]] },
      // Zero town halls
      { ...valid, b: [[2, 'cottage', TOWNHALL_X, TOWNHALL_Y, 0, 50, 0, 0]] },
      // More than one town hall
      { ...valid, b: [hall, [2, 'townhall', TOWNHALL_X + 4, TOWNHALL_Y, 0, 50, 0, 0]] },
      // Unknown quest id
      { ...valid, q: 'not_a_real_goal' },
      { ...valid, q: '' },
      // plantedAt later than saved time
      { ...valid, time: 200, b: [hall, [2, 'field', TOWNHALL_X + 4, TOWNHALL_Y, 0, 50, 'wheat', 250]] },
      // Entry longer than 9 elements
      { ...valid, b: [hall, [2, 'coop', TOWNHALL_X + 4, TOWNHALL_Y, 0, 50, 0, 0, 100, 'extra']] },
      // Batch start on a building that is not a pen
      { ...valid, b: [hall, [2, 'cottage', TOWNHALL_X + 4, TOWNHALL_Y, 0, 50, 0, 0, 100]] },
      { ...valid, b: [hall, [2, 'field', TOWNHALL_X + 4, TOWNHALL_Y, 0, 50, 0, 0, 100]] },
    ];
    for (const payload of strictBad) {
      expect(deserialize(payload, true)).toBeNull();
    }

    // Valid strict cases: known goal id, 'done', and batch start on a pen.
    expect(deserialize({ ...valid, q: 'done' }, true)).not.toBeNull();
    expect(deserialize({ ...valid, q: 'barn' }, true)).not.toBeNull();
    expect(deserialize({
      ...valid,
      b: [hall, [2, 'coop', TOWNHALL_X + 4, TOWNHALL_Y, 0, 50, 0, 0, 100]],
    }, true)).not.toBeNull();
  });
});

describe('backup codes', () => {
  /** Builds a rich village with homes of every size, crops, pens mid-batch, and villagers. */
  function richVillage(): {
    state: GameState;
    ids: {
      c1: number; c2: number; c3: number;
      wheat: number; potato: number; pumpkin: number;
      coop: number; sheep: number; cow: number;
    };
  } {
    const state = newGame(SEED);
    state.level = 8;
    state.xp = 1350;
    state.coins = 25000;
    state.food = 180;
    state.wood = 300;
    inEra(state, BUILDINGS.cottage_3.era);

    const c1 = placeBuilding(state, 'cottage', ...spot(4, 0))!;
    const c2 = placeBuilding(state, 'cottage', ...spot(4, -3))!;
    const c3 = placeBuilding(state, 'cottage', ...spot(4, 3))!;
    expect(improve(state, c2.id)).not.toBeNull();
    expect(improve(state, c3.id)).not.toBeNull();
    expect(improve(state, c3.id)).not.toBeNull();
    expect([c1.kind, c2.kind, c3.kind]).toEqual(['cottage', 'cottage_2', 'cottage_3']);

    placeBuilding(state, 'well', ...spot(6, 1));
    placeBuilding(state, 'market', ...spot(-3, 0));
    placeBuilding(state, 'garden', ...spot(6, -2));

    const wheat = placeBuilding(state, 'field', ...spot(-3, 3))!;
    const potato = placeBuilding(state, 'field', ...spot(-3, -2))!;
    const pumpkin = placeBuilding(state, 'field', ...spot(0, 4))!;
    plantCrop(state, wheat.id, 'wheat');
    run(state, 15);
    plantCrop(state, potato.id, 'potato');
    run(state, 10);
    plantCrop(state, pumpkin.id, 'pumpkin');

    const coop = placeBuilding(state, 'coop', ...spot(0, -3))!;
    const sheep = placeBuilding(state, 'sheep_pen', ...spot(-4, -5))!;
    const cow = placeBuilding(state, 'cow_pen', ...spot(-4, 5))!;
    expect([coop, sheep, cow].every(Boolean)).toBe(true);

    // Let villagers move in and pens progress mid-batch.
    run(state, 40);
    expect(collectProduce(state, coop.id)).toBeNull();
    run(state, 60);
    // Collect coop once so its batchStart differs from sheep/cow and is mid-batch.
    expect(collectProduce(state, coop.id)).not.toBeNull();
    run(state, 20);

    expect(state.population).toBeGreaterThan(6);
    expect(produceProgress(state, coop)).toBeGreaterThan(0);
    expect(produceProgress(state, coop)).toBeLessThan(1);
    expect(produceProgress(state, sheep)).toBeGreaterThan(0);
    expect(produceProgress(state, sheep)).toBeLessThan(1);

    // Trading: wood and stone in store, one order thrown away (its slot waiting), and the merchant in the valley.
    state.stone = 12;
    discardOrder(state, state.orders[0]!.order!.id);
    state.merchant.nextAt = state.time;
    run(state, 1.1);
    expect(merchantHere(state)).toBe(true);
    expect(state.orders[0]!.order).toBeNull();

    return {
      state,
      ids: {
        c1: c1.id, c2: c2.id, c3: c3.id,
        wheat: wheat.id, potato: potato.id, pumpkin: pumpkin.id,
        coop: coop.id, sheep: sheep.id, cow: cow.id,
      },
    };
  }

  /** Helper to build a valid-checksum v1 code around arbitrary payload bytes for edge-case tests. */
  async function wrapBytes(mode: 'J' | 'Z', bytes: Uint8Array): Promise<string> {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[i] = c >>> 0;
    }
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
    const b64 = btoa(bin).replace(/=+$/, '');
    const body = `${BACKUP_VERSION}-${mode}-${b64}`;
    let crc = 0xffffffff;
    for (let i = 0; i < body.length; i++) crc = table[(crc ^ body.charCodeAt(i)) & 0xff]! ^ (crc >>> 8);
    const hex = ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
    return `${BACKUP_PREFIX}-${BACKUP_VERSION}-${mode}-${hex}-${b64}`;
  }

  it('round-trips a full village with homes of all sizes, crops, pens mid-batch, and villagers', async () => {
    const { state, ids } = richVillage();
    const savedAt = 1760000000000;

    for (const compress of [true, false]) {
      const code = compress ? await encodeBackup(state, savedAt) : encodeBackupSync(state, savedAt);
      expect(code.startsWith(`${BACKUP_PREFIX}-${BACKUP_VERSION}-${compress ? 'Z' : 'J'}-`)).toBe(true);
      expect(code).not.toMatch(/["'\s]/);

      const res = await decodeBackup(code);
      expect(res.ok).toBe(true);
      if (!res.ok) continue;

      const loaded = res.state;
      expect(res.savedAt).toBe(savedAt);
      expect(res.summary).toEqual({
        level: state.level,
        population: state.population,
        coins: Math.floor(state.coins),
        savedAt,
      });
      expect(loaded.seed).toBe(state.seed);
      expect(loaded.rng).toBe(state.rng);
      expect(loaded.time).toBe(state.time);
      expect(loaded.coins).toBe(state.coins);
      expect(loaded.food).toBe(state.food);
      expect(loaded.xp).toBe(state.xp);
      expect(loaded.level).toBe(state.level);
      expect(loaded.population).toBe(state.population);
      expect(loaded.citizens).toHaveLength(state.population);
      expect(loaded.happiness).toBeCloseTo(state.happiness, 0);
      expect(loaded.stats).toEqual(state.stats);

      expect(loaded.byId.get(ids.c1)!.kind).toBe('cottage');
      expect(loaded.byId.get(ids.c2)!.kind).toBe('cottage_2');
      expect(loaded.byId.get(ids.c3)!.kind).toBe('cottage_3');
      expect(loaded.byId.get(ids.c1)!.residents).toBe(state.byId.get(ids.c1)!.residents);
      expect(loaded.byId.get(ids.c2)!.residents).toBe(state.byId.get(ids.c2)!.residents);
      expect(loaded.byId.get(ids.c3)!.residents).toBe(state.byId.get(ids.c3)!.residents);

      expect(loaded.byId.get(ids.wheat)!.crop).toEqual(state.byId.get(ids.wheat)!.crop);
      expect(loaded.byId.get(ids.potato)!.crop).toEqual(state.byId.get(ids.potato)!.crop);
      expect(loaded.byId.get(ids.pumpkin)!.crop).toEqual(state.byId.get(ids.pumpkin)!.crop);

      expect(loaded.byId.get(ids.coop)!.batchStart).toBe(state.byId.get(ids.coop)!.batchStart);
      expect(loaded.byId.get(ids.sheep)!.batchStart).toBe(state.byId.get(ids.sheep)!.batchStart);
      expect(loaded.byId.get(ids.cow)!.batchStart).toBe(state.byId.get(ids.cow)!.batchStart);
      expect(produceProgress(loaded, loaded.byId.get(ids.coop)!))
        .toBeCloseTo(produceProgress(state, state.byId.get(ids.coop)!), 6);

      expect([loaded.wood, loaded.stone, loaded.storage]).toEqual([state.wood, state.stone, state.storage]);
      expect(loaded.orders).toEqual(state.orders);
      expect(loaded.nextOrderId).toBe(state.nextOrderId);
      expect(loaded.merchant).toEqual(state.merchant);
    }
  });

  it('tolerates line breaks, spaces, tabs, and invisible characters from chat apps', async () => {
    const state = newGame(SEED);
    const code = await encodeBackup(state, 1760000000000);
    // Wrap every 40 characters and sprinkle spaces, CRLF, tabs, and zero-width spaces.
    const wrapped = `  \n\t${code.match(/.{1,40}/g)!.join(' \r\n\u200B  ')}\n  `;
    const res = await decodeBackup(wrapped);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.state.seed).toBe(state.seed);
  });

  it('falls back to uncompressed codes when CompressionStream is unavailable', async () => {
    const state = newGame(SEED);
    const origCompress = globalThis.CompressionStream;
    const origDecompress = globalThis.DecompressionStream;
    try {
      // @ts-expect-error testing runtime fallback when streams are missing
      globalThis.CompressionStream = undefined;
      const code = await encodeBackup(state, 1760000000000);
      expect(code.startsWith(`${BACKUP_PREFIX}-${BACKUP_VERSION}-J-`)).toBe(true);

      // Uncompressed code decodes even without DecompressionStream.
      // @ts-expect-error testing runtime fallback when streams are missing
      globalThis.DecompressionStream = undefined;
      const res = await decodeBackup(code);
      expect(res.ok).toBe(true);
    } finally {
      globalThis.CompressionStream = origCompress;
      globalThis.DecompressionStream = origDecompress;
    }

    // Compressed code gives a clean error when DecompressionStream is unavailable.
    const compressed = await encodeBackup(state, 1760000000000);
    try {
      // @ts-expect-error testing runtime fallback when streams are missing
      globalThis.DecompressionStream = undefined;
      const res = await decodeBackup(compressed);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.code).toBe('unsupported');
    } finally {
      globalThis.DecompressionStream = origDecompress;
    }
  });

  it('rejects empty input, non-codes, and non-strings without throwing', async () => {
    for (const empty of ['', '   \n\t  ']) {
      const res = await decodeBackup(empty);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe('empty');
        expect(res.message.length).toBeGreaterThan(0);
      }
    }
    for (const bogus of ['hello world', '{"v":1}', 'https://example.com', 'MEADOWMERE', null, undefined, 42, {}]) {
      const res = await decodeBackup(bogus);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe('not_code');
        expect(res.message.length).toBeGreaterThan(0);
      }
    }
  });

  it('rejects damaged codes via checksum and structure checks', async () => {
    const state = newGame(SEED);
    const code = await encodeBackup(state, 1760000000000);

    // Flip one character in the payload.
    const last = code[code.length - 1]!;
    const flipped = code.slice(0, -1) + (last === 'A' ? 'B' : 'A');
    // Flip one character in the checksum.
    const badCrc = code.replace(/-([0-9a-f]{8})-/, (_, h: string) => `-${h[0] === '0' ? '1' : '0'}${h.slice(1)}-`);
    // Truncate.
    const truncated = code.slice(0, Math.floor(code.length / 2));
    // Wrong mode letter.
    const badMode = code.replace('-Z-', '-J-');
    // Leading zeros in version.
    const leadingZero = code.replace(`${BACKUP_PREFIX}-${BACKUP_VERSION}-`, `${BACKUP_PREFIX}-0${BACKUP_VERSION}-`);

    for (const damaged of [
      flipped, badCrc, truncated, badMode, leadingZero,
      `${BACKUP_PREFIX}-1-`, `${BACKUP_PREFIX}-0-J-00000000-AA`, `${BACKUP_PREFIX}-000000000001-J-00000000-AA`,
    ]) {
      const res = await decodeBackup(damaged);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe('corrupt');
        expect(res.message.length).toBeGreaterThan(0);
      }
    }
  });

  it('rejects codes from unknown newer formats', async () => {
    for (const future of [`${BACKUP_PREFIX}-2-Z-deadbeef-AAAA`, `${BACKUP_PREFIX}-99-future-payload`, `${BACKUP_PREFIX}-999999999999-x`]) {
      const res = await decodeBackup(future);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe('newer_version');
        expect(res.message.length).toBeGreaterThan(0);
      }
    }

    // Valid outer v1 wrapper containing a newer inner SaveData version.
    const innerNewer = await wrapBytes('J', new TextEncoder().encode(JSON.stringify({ v: 2, seed: 1, b: [] })));
    const res = await decodeBackup(innerNewer);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe('newer_version');
  });

  it('rejects absurdly large inputs and compressed zip bombs', async () => {
    const huge = `${BACKUP_PREFIX}-1-J-00000000-${'A'.repeat(MAX_BACKUP_LENGTH + 10)}`;
    const resHuge = await decodeBackup(huge);
    expect(resHuge.ok).toBe(false);
    if (!resHuge.ok) {
      expect(resHuge.code).toBe('too_large');
      expect(resHuge.message.length).toBeGreaterThan(0);
    }

    // Zip bomb: highly compressible zeros larger than MAX_DECOMPRESSED_BYTES.
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    const zeros = new Uint8Array(MAX_DECOMPRESSED_BYTES + 4096);
    const wrote = writer.write(zeros).then(() => writer.close());
    const reader = cs.readable.getReader();
    const chunks: Uint8Array[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }
    await wrote;
    const total = chunks.reduce((n, c) => n + c.byteLength, 0);
    const compressed = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) {
      compressed.set(c, off);
      off += c.byteLength;
    }
    const bombCode = await wrapBytes('Z', compressed);
    expect(bombCode.length).toBeLessThan(MAX_BACKUP_LENGTH);

    const resBomb = await decodeBackup(bombCode);
    expect(resBomb.ok).toBe(false);
    if (!resBomb.ok) expect(resBomb.code).toBe('too_large');
  });

  it('rejects crafted valid-checksum payloads with malformed or partial state', async () => {
    const valid = serialize(newGame(SEED), 1760000000000);
    const cases: unknown[] = [
      // Not valid save object
      'just a string',
      // Malformed building entry (not an array)
      { ...valid, b: [...valid.b, 'not-an-array'] },
      // Building out of bounds
      { ...valid, b: [[1, 'cottage', 999, 999, 0, 50, 0, 0]] },
      // Overlapping buildings
      { ...valid, b: [[1, 'cottage', 10, 10, 0, 50, 0, 0], [2, 'well', 10, 10, 0, 50, 0, 0]] },
      // Impossible resident count
      { ...valid, b: [[1, 'cottage', 10, 10, 999999, 50, 0, 0]] },
      // Unknown building kind (would otherwise yield a half-built state)
      { ...valid, b: [[1, 'townhall', TOWNHALL_X, TOWNHALL_Y, 0, 50, 0, 0], [2, 'spaceship', 5, 5, 0, 50, 0, 0]] },
      // Duplicate building id
      { ...valid, b: [[1, 'well', 5, 5, 0, 50, 0, 0], [1, 'well', 7, 7, 0, 50, 0, 0]] },
      // Negative coins
      { ...valid, coins: -50 },
      // Trading: unknown good, negative or fractional goods, broken orders, broken merchant
      { ...valid, g: { gold: 5 } },
      { ...valid, g: { wheat: -1 } },
      { ...valid, g: { wheat: 1.5 } },
      { ...valid, o: [[0, [1, 50, 5]]] },
      { ...valid, o: [[0, [1, 50, 5, ['wheat', 0]]]] },
      { ...valid, o: [[0, [1, 50, 5, ['plutonium', 3]]]] },
      { ...valid, o: [[0, [1, 50, 5, ['wheat', 3], ['wheat', 2]]]] },
      { ...valid, o: [[-5, 0]] },
      { ...valid, o: 'board' },
      { ...valid, m: [0, 0, 0, 0, 0] },
      { ...valid, m: [100, 50, 'gold', 5, 5, 0] },
      { ...valid, m: [100, 50, 'wheat', 5, 5, 2] },
    ];
    for (const payload of cases) {
      const code = await wrapBytes('J', new TextEncoder().encode(JSON.stringify(payload)));
      const res = await decodeBackup(code);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.code).toBe('corrupt');
    }

    // Valid checksum around non-JSON bytes and invalid deflate bytes.
    const badJson = await wrapBytes('J', new TextEncoder().encode('{broken'));
    expect((await decodeBackup(badJson)).ok).toBe(false);
    const badDeflate = await wrapBytes('Z', new Uint8Array([1, 2, 3, 4, 5]));
    expect((await decodeBackup(badDeflate)).ok).toBe(false);
  });
});

describe('paths', () => {
  it('walks around a wall and reports when there is no way through', () => {
    const state = emptyState(SEED);
    state.water.fill(0);
    // A wall of rocks across the map with one gap.
    for (let y = 0; y < MAP_H; y++) if (y !== 30) insertBuilding(state, 'rock', 10, y);
    const goal = { x: 15, y: 5, w: 1, h: 1 };
    const path = findPath(state, 5, 5, goal, 100000)!;
    expect(path).not.toBeNull();
    expect(path.some((t) => t === tileIndex(10, 30))).toBe(true);
    for (const t of path) expect(isWalkable(state, t % MAP_W, Math.floor(t / MAP_W))).toBe(true);

    insertBuilding(state, 'rock', 10, 30);
    expect(findPath(state, 5, 5, goal, 100000)).toBeNull();
  });

  it('prefers paths over grass', () => {
    const state = emptyState(SEED);
    state.water.fill(0);
    for (let x = 5; x <= 25; x++) insertBuilding(state, 'road', x, 11);
    const path = findPath(state, 5, 10, { x: 26, y: 10, w: 1, h: 1 })!;
    const onRoad = path.filter((t) => Math.floor(t / MAP_W) === 11).length;
    expect(onRoad).toBeGreaterThan(path.length / 2);
  });

  it('finds the door side of a building', () => {
    const state = emptyState(SEED);
    state.water.fill(0);
    const cottage = insertBuilding(state, 'cottage', 20, 20);
    expect(doorTile(state, cottage)).toBe(tileIndex(21, 22));
  });
});

describe('villagers', () => {
  it('walk about without ever standing on a building or water', () => {
    const state = newGame(SEED);
    state.coins = 5000;
    state.food = 5000;
    placeBuilding(state, 'cottage', ...spot(4, 0));
    placeBuilding(state, 'cottage', ...spot(4, -3));
    placeBuilding(state, 'well', ...spot(6, 1));
    placeBuilding(state, 'field', ...spot(4, 3));
    let seenWalking = false;
    for (let i = 0; i < 3000; i++) {
      step(state, TICK);
      // Build in their way now and then.
      if (i === 1500) placeBuilding(state, 'field', ...spot(0, 4));
      for (const c of state.citizens) {
        if (c.hidden) continue;
        seenWalking ||= c.walking;
        expect(isWalkable(state, Math.floor(c.x), Math.floor(c.y))).toBe(true);
      }
    }
    expect(state.population).toBe(8);
    expect(seenWalking).toBe(true);
  });

  it('adds and removes stress-test walkers', () => {
    const state = newGame(SEED);
    setStressWalkers(state, 200);
    expect(stressWalkerCount(state)).toBe(200);
    run(state, 20);
    expect(state.citizens.some((c) => c.home === 0 && c.walking)).toBe(true);
    setStressWalkers(state, 50);
    expect(stressWalkerCount(state)).toBe(50);
    setStressWalkers(state, 0);
    expect(state.citizens).toHaveLength(0);
  });
});

describe('goals', () => {
  it('pays the reward and moves to the next goal', () => {
    const state = newGame(SEED);
    placeBuilding(state, 'cottage', ...spot(4, 0));
    const coins = state.coins;
    run(state, 1.1);
    expect(state.quest).toBe(1);
    expect(state.coins).toBe(coins + QUESTS[0]!.reward);
    expect(state.events.some((e) => e.type === 'quest')).toBe(true);
  });

  it('counts only planted fields as growing', () => {
    const state = newGame(SEED);
    state.coins = 5000;
    state.quest = QUESTS.findIndex((q) => q.text === 'Have 4 fields growing');
    const fields = [[4, 4], [6, 4], [4, 6], [6, 6]].map(([dx, dy]) => placeBuilding(state, 'field', ...spot(dx!, dy!))!);
    expect(QUESTS[state.quest]!.progress(state)).toEqual([0, 4]);
    for (const field of fields) plantCrop(state, field.id, 'wheat');
    expect(QUESTS[state.quest]!.progress(state)).toEqual([4, 4]);
  });

  it('remembers the current goal by name, so goals added later do not shift it', () => {
    const state = newGame(SEED);
    state.quest = QUESTS.findIndex((q) => q.id === 'barn');
    const saved = JSON.parse(JSON.stringify(serialize(state, 1)));
    expect(saved.q).toBe('barn');
    // Even if the stored position is wrong for today's list, the name wins.
    saved.quest = 2;
    expect(QUESTS[deserialize(saved)!.quest]!.id).toBe('barn');

    state.quest = QUESTS.length;
    expect(questId(state)).toBe('done');
    // A village that finished every goal before eras came goes on to the last era's goal…
    expect(QUESTS[deserialize(JSON.parse(JSON.stringify(serialize(state, 1))))!.quest]!.id).toBe('city');
    // …and one that is a city already stays finished.
    inEra(state);
    expect(deserialize(JSON.parse(JSON.stringify(serialize(state, 1))))!.quest).toBe(QUESTS.length);
  });

  it('places saves from before goals had names where they really were', () => {
    const at = (id: string): number => QUESTS.findIndex((q) => q.id === id);
    // The first version had 17 goals; "Grow to 24 villagers" was the 13th.
    expect(questFromSave(undefined, 12, {})).toBe(at('pop24'));
    // After home upgrades were added it was the 14th.
    expect(questFromSave(undefined, 13, { upgraded: 0 })).toBe(at('pop24'));
    // After animals it was the 16th (trading goals have come before it since).
    expect(questFromSave(undefined, 15, { upgraded: 0, collected: 0 })).toBe(at('pop24'));
    // Nonsense starts from the beginning.
    expect(questFromSave(undefined, Number.NaN, {})).toBe(0);
    expect(questFromSave(42, 'x', undefined)).toBe(0);
  });

  it('does not pay a finished goal again when an old save is loaded', () => {
    // Every one of the first version's 17 goals was done.
    const state = deserialize({
      v: 1, seed: 1, quest: 17, level: 10, xp: 2500,
      stats: { planted: 60, harvested: 60, built: 50 },
      b: [[1, 'townhall', 22, 22, 0, 50, 0, 0]],
    })!;
    // It moves on to the first goal it has never seen that comes after all it knew,
    // so no goal it finished can come round again and pay twice: the outer regions.
    expect(QUESTS[state.quest]!.id).toBe('wilds');
    paysNothing(state, 1);
  });

  it('levels up from experience', () => {
    const state = newGame(SEED);
    state.coins = 100000;
    for (let i = 0; i < 6; i++) expect(placeBuilding(state, 'cottage', ...spot(-5 + (i % 3) * 3, 4 + Math.floor(i / 3) * 3))).not.toBeNull();
    expect(state.level).toBeGreaterThan(1);
    expect(state.events.some((e) => e.type === 'levelup')).toBe(true);
  });
});

describe('landmarks, workplaces and new decorations', () => {
  const NEW: [BuildingKind, Category, number, number][] = [
    ['workshop', 'crafts', 360, 3], ['bakery', 'crafts', 480, 4], ['school', 'services', 150, 2],
    ['bandstand', 'decor', 550, 5], ['chapel', 'decor', 800, 6], ['clock_tower', 'services', 1000, 7],
    ['fence', 'paths', 10, 2], ['stone_wall', 'paths', 20, 4], ['cart', 'decor', 30, 3],
    ['pumpkin_patch_decor', 'decor', 25, 5], ['well_bucket', 'decor', 10, 2],
  ];

  it('can all be built from their tab at their level and price', () => {
    for (const [kind, category, cost, level] of NEW) {
      const def = BUILDINGS[kind];
      expect(def.category, kind).toBe(category);
      expect(def.cost, kind).toBe(cost);
      expect(def.level, kind).toBe(level);
      expect(def.desc.length, kind).toBeGreaterThan(10);
      const state = newGame(SEED);
      state.coins = cost;
      state.level = level - 1;
      expect(placementError(state, kind, ...spot(5, 0))).toBe('level');
      state.level = level;
      // Some open only in a later era (see ERAS).
      if (def.era) {
        expect(placementError(state, kind, ...spot(5, 0)), kind).toBe('era');
        inEra(state, def.era);
      }
      state.wood = def.wood ?? 0;
      state.stone = def.stone ?? 0;
      expect(placeBuilding(state, kind, ...spot(5, 0)), kind).not.toBeNull();
      expect(state.coins).toBe(0);
    }
  });

  it('gives work at the workshop, bakery and school', () => {
    const state = newGame(SEED);
    state.level = 6;
    state.coins = 10_000;
    inEra(state, BUILDINGS.bakery.era);
    recompute(state);
    const before = state.jobs;
    state.wood = 100;
    placeBuilding(state, 'workshop', ...spot(5, 0));
    pass(state, BUILDINGS.workshop.buildSeconds!);
    expect(state.jobs).toBe(before + 4);
    placeBuilding(state, 'bakery', ...spot(5, 3));
    pass(state, BUILDINGS.bakery.buildSeconds!);
    expect(state.jobs).toBe(before + 10);
    placeBuilding(state, 'school', ...spot(-4, 0));
    expect(state.jobs).toBe(before + 10 + BUILDINGS.school.jobs!);
  });

  it('makes homes comfortable within each landmark\'s reach, and not beyond it', () => {
    for (const kind of ['bandstand', 'chapel', 'clock_tower', 'school'] as BuildingKind[]) {
      const def = BUILDINGS[kind];
      const state = emptyState(SEED);
      const landmark = insertBuilding(state, kind, 10, 10);
      const cx = landmark.x + def.w / 2;
      // A cottage whose centre is just inside the radius, and one just outside.
      const near = insertBuilding(state, 'cottage', Math.floor(cx + def.beautyRadius! - 1) - 1, 10);
      const far = insertBuilding(state, 'cottage', Math.ceil(cx + def.beautyRadius! + 1), 10);
      recompute(state);
      expect(near.needs.beauty, kind).toBeCloseTo(Math.min(1, def.beauty! / 8));
      expect(far.needs.beauty, kind).toBe(0);
    }
  });

  it('are visited by villagers, landmarks and workplaces alike', () => {
    for (const kind of ['workshop', 'bakery', 'school', 'bandstand', 'chapel', 'clock_tower'] as BuildingKind[]) {
      expect(VISITABLE.has(kind), kind).toBe(true);
    }
  });

  it('lays fence and stone wall in a row, one tile each, that villagers cannot cross', () => {
    for (const kind of ['fence', 'stone_wall'] as BuildingKind[]) {
      expect(BUILDINGS[kind].paint, kind).toBe(true);
      const state = newGame(SEED);
      state.level = 4;
      state.coins = 1000;
      for (let i = 0; i < 5; i++) expect(placeBuilding(state, kind, ...spot(5 + i, 0)), kind).not.toBeNull();
      expect(state.coins).toBe(1000 - 5 * BUILDINGS[kind].cost);
      const [x, y] = spot(7, 0);
      expect(isWalkable(state, x, y)).toBe(false);
    }
  });

  it('survive a save', () => {
    const state = emptyState(SEED);
    insertBuilding(state, 'townhall', TOWNHALL_X, TOWNHALL_Y);
    let x = 2;
    for (const [kind] of NEW) {
      insertBuilding(state, kind, x, 2);
      x += BUILDINGS[kind].w + 1;
    }
    const loaded = deserialize(JSON.parse(JSON.stringify(serialize(state, 5000))))!;
    expect(loaded.buildings.map((b) => [b.kind, b.x, b.y])).toEqual(state.buildings.map((b) => [b.kind, b.x, b.y]));
  });
});

describe('model variants', () => {
  it('picks a tree or rock model per tile, the same every time', () => {
    for (const kind of Object.keys(MODEL_VARIANTS) as BuildingKind[]) {
      const seen = new Set<string>();
      for (let y = 0; y < 20; y++) {
        for (let x = 0; x < 20; x++) {
          const model = modelFor(kind, x, y, SEED);
          expect(model).toBe(modelFor(kind, x, y, SEED));
          expect(MODEL_VARIANTS[kind]).toContain(model);
          seen.add(model);
        }
      }
      // Every look-alike shows up on the map.
      expect([...seen].sort(), kind).toEqual([...MODEL_VARIANTS[kind]!].sort());
    }
  });

  it('draws everything else with its own model', () => {
    expect(modelFor('cottage', 3, 4, SEED)).toBe('cottage');
    expect(modelFor('tree_apple', 3, 4, SEED)).toBe('tree_apple');
    expect(modelFor('fence', 3, 4, SEED)).toBe('fence');
  });

  it('gives about a third of the animals in pens the second coat, the same for each pen and animal', () => {
    let second = 0;
    const total = 3000;
    for (let pen = 1; pen <= total / 3; pen++) {
      for (let i = 0; i < 3; i++) {
        const v = animalVariant(pen, i);
        expect(v).toBe(animalVariant(pen, i));
        second += v;
        expect(ANIMAL_VARIANTS.chicken).toContain(animalModel('chicken', pen, i));
      }
    }
    expect(second / total).toBeGreaterThan(ANIMAL_VARIANT_SHARE - 0.05);
    expect(second / total).toBeLessThan(ANIMAL_VARIANT_SHARE + 0.05);
  });

  it('dresses each villager in a body and a head of their own, every one in use', () => {
    const bodies = new Set<number>();
    const heads = new Set<number>();
    for (let id = 1; id <= 300; id++) {
      expect(citizenBody(id)).toBe(citizenBody(id));
      expect(citizenHead(id)).toBe(citizenHead(id));
      bodies.add(citizenBody(id));
      heads.add(citizenHead(id));
    }
    expect([...bodies].sort()).toEqual(CITIZEN_BODIES.map((_, i) => i));
    expect([...heads].sort()).toEqual(CITIZEN_HEADS.map((_, i) => i));
    // The age's first hat and the elder's beard go with trousers, its second hat with a skirt.
    for (let id = 1; id <= 300; id++) {
      const head = CITIZEN_HEADS[citizenHead(id)]!;
      if (head === 'citizen_head_a#' || head === 'citizen_head_elder') expect(citizenBody(id)).toBe(0);
      if (head === 'citizen_head_a#_2') expect(citizenBody(id)).toBe(1);
    }
  });

  it('does not change the valley or the random sequence', () => {
    // Variants are only looked up, never rolled: a new game is the same as before.
    const state = newGame(SEED);
    const rng = state.rng;
    for (const b of state.buildings) modelFor(b.kind, b.x, b.y, state.seed);
    expect(state.rng).toBe(rng);
  });
});

describe('trading', () => {
  /** A village with plenty of coins, past the first second so the board is full. */
  function market(level = 3): GameState {
    const state = newGame(SEED);
    state.coins = 100000;
    state.level = level;
    run(state, 1.1);
    return state;
  }

  /** Puts an order on the board in slot 0 that asks for exactly this. */
  function setOrder(state: GameState, want: Stored, count: number, coins = 100): number {
    const id = state.nextOrderId++;
    state.orders[0] = { order: { id, want, count, coins, xp: 10 }, readyAt: 0 };
    return id;
  }

  it('fills the board with orders for one resource the village makes, worth a premium', () => {
    for (const level of [1, 3, 5, 8]) {
      const state = market(level);
      if (level >= 3) insertBuilding(state, 'woodcutter_lodge', ...spot(4, 0));
      expect(state.orders).toHaveLength(orderSlotCount(level));
      expect(orderSlotCount(level)).toBe(level >= 5 ? 4 : 3);
      const asked = new Set<Stored>();
      for (let i = 0; i < 60; i++) {
        const order = makeOrder(state);
        expect(makes(state, order.want)).toBe(true);
        asked.add(order.want);
        expect(order.count).toBeGreaterThan(0);
        expect(order.count).toBeLessThanOrEqual(state.storage * ORDER_MAX_SHARE);
        const value = order.count * VALUE[order.want];
        expect(order.coins).toBeGreaterThanOrEqual(Math.floor(value * ORDER_PREMIUM_MIN));
        expect(order.coins).toBeLessThanOrEqual(Math.ceil(value * ORDER_PREMIUM_MAX));
        expect(order.xp).toBeGreaterThan(0);
      }
      // Wood only once there is a woodcutter; stone never here.
      expect([...asked].sort()).toEqual(level >= 3 ? ['food', 'wood'] : ['food']);
    }
  });

  it('draws the same orders for the same save', () => {
    const a = market(6);
    const b = deserialize(JSON.parse(JSON.stringify(serialize(a, 1))))!;
    expect(b.orders).toEqual(a.orders);
    for (const s of [a, b]) {
      discardOrder(s, s.orders[1]!.order!.id);
      run(s, ORDER_DISCARD_SECONDS + 1);
    }
    expect(b.orders).toEqual(a.orders);
    expect(b.orders[1]!.order).not.toBeNull();
    // A different village gets different orders.
    const c = newGame(SEED + 1);
    c.level = 6;
    run(c, 1.1);
    expect(c.orders.map((o) => o.order!.coins)).not.toEqual(a.orders.map((o) => o.order!.coins));
  });

  it('fills only the order it names, once, taking what it asks for and paying coins and experience', () => {
    const state = market();
    const id = setOrder(state, 'wood', 8, 77);
    state.wood = 7;
    expect(canFill(state, state.orders[0]!.order!)).toBe(false);
    expect(fillOrder(state, id)).toBeNull();
    state.wood = 10;
    expect(anyOrderFillable(state)).toBe(true);
    const coins = state.coins;
    const xp = state.xp;
    const other = state.orders.slice(1).map((s) => s.order);
    expect(fillOrder(state, id)!.id).toBe(id);
    expect(state.coins).toBe(coins + 77);
    expect(state.xp).toBe(xp + 10);
    expect(state.wood).toBe(2);
    expect(state.stats.filled).toBe(1);
    expect(state.orders.slice(1).map((s) => s.order)).toEqual(other);
    // A second tap on the same button finds nothing to fill.
    expect(fillOrder(state, id)).toBeNull();
    expect(state.coins).toBe(coins + 77);
    expect(state.stats.filled).toBe(1);
  });

  it(`refills a filled slot after ${ORDER_REFILL_SECONDS} seconds and a thrown-away one after ${ORDER_DISCARD_SECONDS} seconds`, () => {
    const state = market();
    const id = setOrder(state, 'wood', 4);
    state.wood = 4;
    fillOrder(state, id);
    expect(state.orders[0]!.readyAt).toBeCloseTo(state.time + ORDER_REFILL_SECONDS, 6);
    run(state, ORDER_REFILL_SECONDS - 2);
    expect(state.orders[0]!.order).toBeNull();
    run(state, 3);
    expect(state.orders[0]!.order).not.toBeNull();

    const next = state.orders[0]!.order!.id;
    expect(next).toBeGreaterThan(id);
    expect(discardOrder(state, next)).toBe(true);
    expect(discardOrder(state, next)).toBe(false);
    expect(state.orders[0]!.readyAt).toBeCloseTo(state.time + ORDER_DISCARD_SECONDS, 6);
    run(state, ORDER_DISCARD_SECONDS - 2);
    expect(state.orders[0]!.order).toBeNull();
    run(state, 3);
    expect(state.orders[0]!.order).not.toBeNull();
  });

  it('opens a fourth slot at level 5', () => {
    const state = market(4);
    expect(state.orders).toHaveLength(3);
    state.xp = 5000;
    addXp(state, 0);
    expect(state.level).toBeGreaterThanOrEqual(5);
    run(state, 1.1);
    expect(state.orders).toHaveLength(4);
    expect(state.orders[3]!.order).not.toBeNull();
  });

  it('brings the merchant first within the hour, then every hour or two for half an hour, and says so', () => {
    const state = market();
    const first = state.merchant.nextAt;
    expect(first).toBeGreaterThanOrEqual(MERCHANT_FIRST_MIN);
    expect(first).toBeLessThanOrEqual(MERCHANT_FIRST_MAX + 2);
    expect(merchantHere(state)).toBe(false);
    run(state, first - state.time - 1);
    expect(merchantHere(state)).toBe(false);
    state.events.length = 0;
    run(state, 2);
    expect(merchantHere(state)).toBe(true);
    expect(state.events).toContainEqual({ type: 'merchant', arrived: true });
    expect(state.merchant.leavesAt).toBeCloseTo(first + MERCHANT_STAY, 6);
    const gap = state.merchant.nextAt - first;
    expect(gap).toBeGreaterThanOrEqual(MERCHANT_MIN_GAP);
    expect(gap).toBeLessThanOrEqual(MERCHANT_MAX_GAP);
    expect(state.merchant.deal).not.toBeNull();
    expect(state.merchant.dealsLeft).toBe(MERCHANT_DEALS);

    state.events.length = 0;
    run(state, MERCHANT_STAY);
    expect(merchantHere(state)).toBe(false);
    expect(state.events).toContainEqual({ type: 'merchant', arrived: false });
    expect(state.merchant.deal).toBeNull();
  });

  it('swaps one resource for another with the merchant, a few times a visit, always a little under its worth', () => {
    for (const [era, most] of [[0, 'wood'], [2, 'stone'], [4, 'food']] as const) {
      const state = market(8);
      inEra(state, era);
      for (const what of STORES) state[what] = 10;
      state[most] = state.storage;
      state.merchant.nextAt = state.time;
      run(state, 1.1);
      const m = state.merchant;
      const deal = { ...m.deal! };
      expect(deal.take).toBe(most);
      expect(deal.give).not.toBe(deal.take);
      expect(deal.gives).toBeGreaterThan(0);
      expect(deal.gives * VALUE[deal.give]).toBeLessThanOrEqual(deal.takes * VALUE[deal.take] * MERCHANT_RATE);
      // He has nothing to sell for coins and never pays any.
      const coins = state.coins;
      const had = { ...state };
      for (let i = 1; i <= MERCHANT_DEALS; i++) {
        expect(swapError(state)).toBeNull();
        expect(swapWithMerchant(state)).toEqual(deal);
        expect(state[deal.take]).toBeCloseTo(had[deal.take] - i * deal.takes);
        expect(state[deal.give]).toBeCloseTo(had[deal.give] + deal.gives);
        state[deal.give] = had[deal.give];
      }
      expect(state.coins).toBe(coins);
      expect(state.stats.traded).toBe(MERCHANT_DEALS);
      expect(swapError(state)).toBe('gone');
      expect(swapWithMerchant(state)).toBeNull();
      run(state, MERCHANT_STAY + 1);
      expect(swapError(state)).toBe('gone');
    }
  });

  it('refuses a swap the player has too little for, or no room for', () => {
    const state = market();
    state.merchant = { nextAt: state.time + 9999, leavesAt: state.time + 999, deal: { take: 'food', takes: 50, give: 'wood', gives: 6 }, dealsLeft: 3 };
    state.food = 49;
    expect(swapError(state)).toBe('short');
    state.food = 50;
    state.wood = state.storage - 5;
    expect(swapError(state)).toBe('room');
    expect(swapWithMerchant(state)).toBeNull();
    state.wood -= 1;
    expect(swapWithMerchant(state)).not.toBeNull();
    expect([state.food, state.wood]).toEqual([0, state.storage]);
  });

  it('says when the merchant comes and when he goes', () => {
    const state = newGame(42);
    state.time = 1000;
    state.merchant = { nextAt: 1030, leavesAt: 0, deal: null, dealsLeft: 0 };
    pass(state, 60);
    expect(state.events.filter((e) => e.type === 'merchant')).toEqual([{ type: 'merchant', arrived: true }]);
    state.events.length = 0;
    pass(state, MERCHANT_STAY);
    expect(state.merchant.leavesAt).toBe(0);
    expect(state.events.filter((e) => e.type === 'merchant')).toEqual([{ type: 'merchant', arrived: false }]);
  });

  it('saves and loads the store, the board with its timers, and the merchant', () => {
    const state = market(6);
    state.wood = 90;
    state.stone = 20;
    discardOrder(state, state.orders[2]!.order!.id);
    state.merchant.nextAt = state.time;
    run(state, 1.1);
    expect(swapWithMerchant(state)).not.toBeNull();
    const loaded = deserialize(JSON.parse(JSON.stringify(serialize(state, 1))))!;
    expect([loaded.wood, loaded.stone]).toEqual([state.wood, state.stone]);
    expect(loaded.orders).toEqual(state.orders);
    expect(loaded.nextOrderId).toBe(state.nextOrderId);
    expect(loaded.merchant).toEqual(state.merchant);
    expect(loaded.stats).toEqual(state.stats);
    // And the two go on the same way.
    run(state, ORDER_DISCARD_SECONDS);
    run(loaded, ORDER_DISCARD_SECONDS);
    expect(loaded.orders).toEqual(state.orders);
    expect(loaded.merchant).toEqual(state.merchant);
  });

  it('starts a save from before trading with no wood or stone and fresh orders', () => {
    const old = {
      v: 1, seed: SEED, rng: 77, time: 500, coins: 900, food: 40, xp: 30, level: 2, nextId: 400, quest: 3, q: 'plant',
      stats: { planted: 2, harvested: 1, built: 3, upgraded: 0, collected: 0 }, savedAt: 1000,
      b: [[1, 'townhall', TOWNHALL_X, TOWNHALL_Y, 0, 50, 0, 0]],
    };
    for (const strict of [false, true]) {
      const loaded = deserialize(JSON.parse(JSON.stringify(old)), strict)!;
      expect(loaded).not.toBeNull();
      expect([loaded.wood, loaded.stone]).toEqual([0, 0]);
      expect(loaded.orders).toHaveLength(3);
      expect(loaded.orders.every((s) => s.order === null && s.readyAt === 500)).toBe(true);
      expect(loaded.merchant.leavesAt).toBe(0);
      run(loaded, 1.1);
      expect(loaded.orders.every((s) => s.order)).toBe(true);
      expect(loaded.merchant.nextAt).toBeGreaterThanOrEqual(500 + MERCHANT_FIRST_MIN);
    }
  });

  it('brings the merchant sooner to a village whose visit was planned hours off by an older version', () => {
    const state = market();
    state.merchant.nextAt = state.time + 5 * 3600;
    run(state, 1.1);
    expect(state.merchant.nextAt).toBeLessThanOrEqual(state.time + MERCHANT_MAX_GAP);
  });

  it('drops goods and orders no longer in the game from an ordinary save', () => {
    const state = market();
    const saved = JSON.parse(JSON.stringify(serialize(state, 1)));
    saved.g = { wood: 4, gold: 9 };
    saved.o[0] = [0, [99, 50, 5, ['gold', 3]]];
    const loaded = deserialize(saved)!;
    expect(loaded.wood).toBe(4);
    // Whoever asked for it asks for something else instead.
    expect(loaded.orders[0]!.order!.id).toBeGreaterThan(99);
    expect(STORES).toContain(loaded.orders[0]!.order!.want);
    expect(loaded.nextOrderId).toBeGreaterThan(100);
    expect(deserialize(saved, true)).toBeNull();
  });

  it('parks the wagon on two free tiles beside the town hall, and moves it when either is built on', () => {
    const state = market();
    const hall = state.buildings.find((b) => b.kind === 'townhall')!;
    const ring = (x: number, y: number): number => Math.max(hall.x - x, x - (hall.x + 2), hall.y - y, y - (hall.y + 2));
    const free = (p: { x: number; y: number }): boolean =>
      state.grid[tileIndex(p.x, p.y)] === 0 && state.grid[tileIndex(p.x + 1, p.y)] === 0;
    const spot1 = cartSpot(state)!;
    expect(free(spot1)).toBe(true);
    expect(Math.min(ring(spot1.x, spot1.y), ring(spot1.x + 1, spot1.y))).toBe(1);
    // Its eastern tile built on: it moves to two free tiles, still beside the hall.
    insertBuilding(state, 'well', spot1.x + 1, spot1.y);
    const spot2 = cartSpot(state)!;
    expect(spot2).not.toEqual(spot1);
    expect(free(spot2)).toBe(true);
    expect(Math.min(ring(spot2.x, spot2.y), ring(spot2.x + 1, spot2.y))).toBe(1);
    // A tap on either tile of the wagon finds it, and nowhere else.
    expect(onWagon(spot2, spot2.x, spot2.y)).toBe(true);
    expect(onWagon(spot2, spot2.x + 1, spot2.y)).toBe(true);
    expect(onWagon(spot2, spot2.x + 2, spot2.y)).toBe(false);
    expect(onWagon(spot2, spot2.x, spot2.y + 1)).toBe(false);
  });

  it('has goals for filling orders and trading with the merchant', () => {
    const at = (id: string): number => QUESTS.findIndex((q) => q.id === id);
    expect(at('order1')).toBeGreaterThan(at('harvest10'));
    expect(at('orders10')).toBeGreaterThan(at('barn'));
    // The merchant comes last but for the city, the last era's goal.
    expect(at('merchant')).toBe(QUESTS.length - 2);
    expect(at('city')).toBe(QUESTS.length - 1);
    expect(new Set(QUESTS.map((q) => q.id)).size).toBe(QUESTS.length);

    const state = market();
    state.quest = at('order1');
    expect(QUESTS[state.quest]!.progress(state)).toEqual([0, 1]);
    const id = setOrder(state, 'wood', 1);
    state.wood = 1;
    fillOrder(state, id);
    const coins = state.coins;
    run(state, 1.1);
    expect(state.quest).toBe(at('order1') + 1);
    expect(state.coins).toBeGreaterThanOrEqual(coins + QUESTS[at('order1')]!.reward);

    state.quest = at('merchant');
    expect(QUESTS[state.quest]!.progress(state)).toEqual([0, 1]);
    state.stats.traded = 1;
    run(state, 1.1);
    expect(state.quest).toBe(at('city'));
  });

  it('keeps an existing save on its goal, and never pays a goal twice', () => {
    // A save made before trading, working on "Grow to 8 villagers" (then 8th, now after "Fill your first order").
    const make = (q: string, stats: Record<string, number>): GameState => deserialize({
      v: 1, seed: SEED, quest: 7, q, level: 3, xp: 150, stats,
      b: [[1, 'townhall', TOWNHALL_X, TOWNHALL_Y, 0, 50, 0, 0]],
    })!;
    const older = { planted: 12, harvested: 12, built: 9, upgraded: 0, collected: 0 };
    expect(QUESTS[make('pop8', older).quest]!.id).toBe('pop8');
    // The trading goal that now comes before it is skipped, not paid on load.
    const state = make('pop8', older);
    state.stats.filled = 1;
    paysNothing(state, 2);
    expect(QUESTS[state.quest]!.id).toBe('pop8');

    // A village that had finished every goal before trading moves on to the goals added since:
    // the outer regions, then the merchant.
    const finished = make('done', older);
    expect(QUESTS[finished.quest]!.id).toBe('wilds');
    paysNothing(finished, 2);
    // One that finished every goal with trading goes on to the last era's goal, which came after.
    expect(QUESTS[make('done', { ...older, filled: 30, traded: 1 }).quest]!.id).toBe('city');
  });
});

describe('improving the town hall, the market and the tavern', () => {
  it('says what every improvement adds, the well, the barn and the coop included', () => {
    const gains = (from: BuildingKind): string[] => gainsOf(BUILDINGS[from], BUILDINGS[BUILDINGS[from].upgradeTo!], 0).map((g) => g.label);
    for (const def of Object.values(BUILDINGS)) if (def.upgradeTo) expect(gains(def.kind), def.kind).not.toEqual([]);
    expect(gains('cottage')).toContain(`Home for ${BUILDINGS.cottage_2.housing} villagers`);
    expect(gains('well')).toContain(`Water for homes within ${BUILDINGS.well_2.waterRadius} tiles`);
    expect(gains('barn')).toContain(`Room for ${BUILDINGS.barn_2.storage} more food and of each building material`);
    expect(gains('sawmill')).toContain(`${BUILDINGS.sawmill_2.helps!.bonus * 100}% more wood`);
    const hens = BUILDINGS.coop_2.produce!;
    expect(gains('coop')).toContain(`${Math.round((hens.amount * 60) / hens.seconds)} food a minute`);
    // On the button, the difference: a Timber House has room for two more, a Big Barn for three hundred.
    expect(gainsOf(BUILDINGS.cottage, BUILDINGS.cottage_2, 0)[0]).toMatchObject({ icon: 'villagers', text: `+${BUILDINGS.cottage_2.housing! - BUILDINGS.cottage.housing!}` });
    expect(gainsOf(BUILDINGS.barn, BUILDINGS.barn_2, 0)[0]).toMatchObject({ icon: 'crate', text: `+${BUILDINGS.barn_2.storage! - BUILDINGS.barn.storage!}` });
  });

  /** Every kind with something to become, and what it becomes. */
  const chains = (Object.keys(BUILDINGS) as BuildingKind[]).filter((k) => BUILDINGS[k].upgradeTo);

  /** A village at `level` with coins to spare and nothing living in it yet. */
  function rich(level: number): GameState {
    const state = newGame(SEED);
    state.level = level;
    state.coins = 100_000;
    state.wood = state.stone = 1000;
    recompute(state);
    return state;
  }

  /** Flat, dry, empty ground with only the town hall on it, so nothing else adds comfort. */
  function valley(level: number): GameState {
    const state = emptyState(SEED);
    state.water.fill(0);
    insertBuilding(state, 'townhall', TOWNHALL_X, TOWNHALL_Y);
    state.level = level;
    state.coins = 100_000;
    state.wood = state.stone = 100;
    recompute(state);
    return state;
  }

  it('has tiers at the agreed levels and prices, each giving more', () => {
    const tiers: [BuildingKind, BuildingKind, number, number][] = [
      ['townhall', 'townhall_2', 4, 700], ['townhall_2', 'townhall_3', 6, 2000],
      ['townhall_3', 'townhall_4', 8, 5000], ['townhall_4', 'townhall_5', 10, 10000],
      ['market', 'market_2', 5, 600], ['tavern', 'tavern_2', 7, 900],
    ];
    for (const [from, to, level, price] of tiers) {
      expect(BUILDINGS[from].upgradeTo, from).toBe(to);
      expect(BUILDINGS[to].level, to).toBe(level);
      expect(upgradePrice(emptyState(SEED), from), from).toBe(price);
    }
    const halls: BuildingKind[] = ['townhall', 'townhall_2', 'townhall_3', 'townhall_4', 'townhall_5'];
    expect(halls.map((k) => BUILDINGS[k].jobs)).toEqual([4, 6, 8, 10, 12]);
    expect(halls.map((k) => [BUILDINGS[k].beauty, BUILDINGS[k].beautyRadius])).toEqual([[3, 7], [5, 9], [7, 11], [9, 13], [11, 15]]);
    // One hall for each era, in order.
    expect(ERAS.map((e) => e.hall)).toEqual(halls);
    expect([BUILDINGS.market.marketRadius, BUILDINGS.market_2.marketRadius]).toEqual([8, 11]);
    expect([BUILDINGS.market.jobs, BUILDINGS.market_2.jobs]).toEqual([3, 5]);
    expect([BUILDINGS.tavern.beauty, BUILDINGS.tavern.beautyRadius, BUILDINGS.tavern_2.beauty, BUILDINGS.tavern_2.beautyRadius])
      .toEqual([6, 8, 8, 10]);
    expect([BUILDINGS.tavern.jobs, BUILDINGS.tavern_2.jobs]).toEqual([3, 4]);
  });

  it('keeps every improvement on the same footprint, out of the build menu, and as removable as what it was', () => {
    for (const from of chains) {
      const to = BUILDINGS[from].upgradeTo!;
      expect([BUILDINGS[to].w, BUILDINGS[to].h], to).toEqual([BUILDINGS[from].w, BUILDINGS[from].h]);
      expect(BUILDINGS[to].category, to).toBeNull();
      expect(BUILDINGS[to].removable, to).toBe(BUILDINGS[from].removable);
      expect(BUILDINGS[to].desc.length, to).toBeGreaterThan(10);
      // A villager who visits the one visits the other.
      expect(VISITABLE.has(to), to).toBe(VISITABLE.has(from));
    }
  });

  it('knows what each kind was first built as', () => {
    expect(BASE_KIND.townhall_3).toBe('townhall');
    expect(BASE_KIND.townhall_2).toBe('townhall');
    expect(BASE_KIND.market_2).toBe('market');
    expect(BASE_KIND.tavern_2).toBe('tavern');
    expect(BASE_KIND.cottage_3).toBe('cottage');
    expect(BASE_KIND.well).toBe('well');
    expect(isKind('market_2', 'market')).toBe(true);
    expect(isKind('market_2', 'tavern')).toBe(false);
    for (const kind of Object.keys(BUILDINGS) as BuildingKind[]) expect(BASE_KIND[BASE_KIND[kind]], kind).toBe(BASE_KIND[kind]);
  });

  it('improves the town hall in place, era by era, for more work and more comfort, and never clears it', () => {
    const state = valley(3);
    const hall = townHall(state)!;
    const home = insertBuilding(state, 'cottage', hall.x + 9, hall.y);
    recompute(state);
    expect(home.needs.beauty).toBe(0);
    // What each era asks for is met here, so only level, coins and stone stand in the way.
    const ready = (): void => {
      catchUp(state);
      state.population = 1000;
      state.happiness = 100;
    };
    // The jobs of everything but the hall.
    const others = (): number => state.jobs - BUILDINGS[hall.kind].jobs!;

    expect(upgradeError(state, hall)).toBe('level');
    state.level = 4;
    expect(upgradeError(state, hall)).toBe('needs');
    ready();
    const coins = state.coins;
    const jobs = others();
    expect(improve(state, hall.id)).toBe(700);
    expect(state.coins).toBe(coins - 700);
    expect(state.events).toContainEqual({ type: 'era', era: 1 });
    expect(hall.kind).toBe('townhall_2');
    expect(townHall(state)).toBe(hall);
    expect([others(), state.jobs]).toEqual([jobs, jobs + BUILDINGS.townhall_2.jobs!]);
    expect(buildingAt(state, hall.x + 2, hall.y + 2)).toBe(hall);
    // Comfort now reaches 9 tiles: the cottage centred 8.5 tiles from the hall's centre feels it.
    recompute(state);
    expect(home.needs.beauty).toBeCloseTo(5 / 8);
    // Not a home: the goal to upgrade a cottage still waits.
    expect(state.stats.upgraded).toBe(0);
    expect(removeBuilding(state, hall.id)).toBeNull();

    expect(upgradeError(state, hall)).toBe('level');
    state.level = 6;
    ready();
    expect(improve(state, hall.id)).toBe(2000);
    expect(hall.kind).toBe('townhall_3');
    state.level = 8;
    ready();
    // The Guildhall and the City Hall take stone from the hills too.
    expect(upgradeError(state, hall)).toBe('stone');
    state.stone = BUILDINGS.townhall_4.stone!;
    expect(improve(state, hall.id)).toBe(5000);
    expect(state.stone).toBe(0);
    state.level = 10;
    ready();
    state.stone = BUILDINGS.townhall_5.stone!;
    expect(improve(state, hall.id)).toBe(10000);
    expect(hall.kind).toBe('townhall_5');
    expect(state.era).toBe(ERAS.length - 1);
    expect(upgradeError(state, hall)).toBe('top');
    expect(removeBuilding(state, hall.id)).toBeNull();
    expect(state.buildings.filter((b) => isKind(b.kind, 'townhall'))).toHaveLength(1);
  });

  it('widens the covered market\'s reach and gives the inn more comfort', () => {
    const state = valley(7);
    inEra(state, BUILDINGS.tavern_2.era);
    const market = placeBuilding(state, 'market', 4, 4)!;
    // A cottage whose centre is 10 tiles from the market's: beyond 8, within 11.
    const home = insertBuilding(state, 'cottage', 4 + 10, 4);
    const tavern = placeBuilding(state, 'tavern', 4, 14)!;
    // A cottage 9 tiles from the tavern: beyond 8, within 10.
    const cosy = insertBuilding(state, 'cottage', 4 + 9, 14);
    recompute(state);
    expect(home.needs.market).toBe(0);
    expect(cosy.needs.beauty).toBe(0);
    const jobs = state.jobs;

    expect(improve(state, market.id)).toBe(600);
    // The inn is built with stone from the hills.
    state.stone = 0;
    expect(upgradeError(state, tavern)).toBe('stone');
    state.stone = BUILDINGS.tavern_2.stone!;
    expect(improve(state, tavern.id)).toBe(900);
    recompute(state);
    expect(market.kind).toBe('market_2');
    expect(tavern.kind).toBe('tavern_2');
    expect(home.needs.market).toBe(1);
    expect(cosy.needs.beauty).toBeCloseTo(8 / 8);
    expect(state.jobs).toBe(jobs + 2 + 1);
    // Cleared, it gives back half of all it cost.
    const coins = state.coins;
    expect(removeBuilding(state, market.id)!.coins).toBe(Math.floor((250 + 600) / 2));
    expect(state.coins).toBe(coins + 425);
  });

  it('counts an improved market or tavern for the goals that ask for one', () => {
    for (const [goal, from] of [['market', 'market'], ['tavern', 'tavern']] as [string, BuildingKind][]) {
      const state = rich(10);
      state.quest = QUESTS.findIndex((q) => q.id === goal);
      const b = insertBuilding(state, from, 4, 4);
      b.kind = BUILDINGS[from].upgradeTo!;
      expect(currentQuest(state)!.current, goal).toBe(1);
      checkQuests(state);
      expect(questId(state), goal).not.toBe(goal);
    }
  });

  it('parks the merchant beside the town hall at every tier', () => {
    const state = rich(10);
    const hall = townHall(state)!;
    const before = cartSpot(state)!;
    expect(before).not.toBeNull();
    for (let era = 1; era < ERAS.length; era++) {
      inEra(state, era);
      // The same two free tiles, touching the hall, whatever it has become.
      expect(cartSpot(state)).toEqual(before);
      for (const x of [before.x, before.x + 1]) expect(buildingAt(state, x, before.y)).toBeNull();
    }
    expect(hall.kind).toBe('townhall_5');
    const ring = (x: number): number => Math.max(hall.x - x, x - (hall.x + 2), hall.y - before.y, before.y - (hall.y + 2));
    expect(Math.min(ring(before.x), ring(before.x + 1))).toBe(1);
  });

  it('sends villagers to the improved buildings', () => {
    const state = rich(10);
    const hall = townHall(state)!;
    const market = placeBuilding(state, 'market', ...spot(4, 3))!;
    inEra(state, 1);
    improve(state, market.id);
    recompute(state);
    expect(state.places).toContain(hall.id);
    expect(state.places).toContain(market.id);
  });

  it('saves and loads an improved town hall, market and inn, also from a backup code', async () => {
    const state = rich(10);
    const market = placeBuilding(state, 'market', ...spot(4, 3))!;
    const tavern = placeBuilding(state, 'tavern', ...spot(-3, 0))!;
    inEra(state, 2);
    for (const b of [market, tavern]) expect(improve(state, b.id)).not.toBeNull();
    const kinds = (s: GameState): string[] => s.buildings.map((b) => `${b.id}:${b.kind}@${b.x},${b.y}`);

    for (const strict of [false, true]) {
      const loaded = deserialize(JSON.parse(JSON.stringify(serialize(state, 5000))), strict)!;
      expect(loaded, `strict ${strict}`).not.toBeNull();
      expect(kinds(loaded)).toEqual(kinds(state));
      expect(townHall(loaded)!.kind).toBe('townhall_3');
      expect(loaded.jobs).toBe(state.jobs);
    }
    const restored = await decodeBackup(await encodeBackup(state, 5000));
    expect(restored.ok).toBe(true);
    if (restored.ok) expect(townHall(restored.state)!.kind).toBe('townhall_3');

    // Still one town hall only: a second one at any tier is refused.
    const twice = serialize(state, 5000);
    twice.b.push([9999, 'townhall', 2, 30, 0, 50, 0, 0]);
    expect(deserialize(JSON.parse(JSON.stringify(twice)), true)).toBeNull();
  });
});

describe('round five decorations', () => {
  const PROPS: [BuildingKind, Category, number, number, number, number][] = [
    ['barrel_stack', 'storage', 20, 2, 1, 2], ['crate_stack', 'storage', 20, 2, 1, 2],
    ['lantern_post', 'paths', 35, 3, 2, 3], ['flower_arch', 'paths', 60, 4, 3, 3],
  ];

  it('are in their tabs at their price and level, and make nearby homes comfortable', () => {
    for (const [kind, category, cost, level, beauty, radius] of PROPS) {
      const def = BUILDINGS[kind];
      expect([def.category, def.cost, def.level, def.beauty, def.beautyRadius, def.w, def.h], kind)
        .toEqual([category, cost, level, beauty, radius, 1, 1]);
      expect(def.desc.length, kind).toBeGreaterThan(10);
      const state = newGame(SEED);
      state.coins = cost;
      state.level = level - 1;
      expect(placementError(state, kind, ...spot(5, 0))).toBe('level');
      state.level = level;
      // Some open only in a later era (see ERAS).
      if (def.era) {
        expect(placementError(state, kind, ...spot(5, 0)), kind).toBe('era');
        inEra(state, def.era);
      }
      state.wood = def.wood ?? 0;
      state.stone = def.stone ?? 0;
      expect(placeBuilding(state, kind, ...spot(5, 0)), kind).not.toBeNull();
      expect(state.coins).toBe(0);
    }
  });
});

describe('land', () => {
  /** A plot by column and row. */
  const plot = (px: number, py: number): number => plotIndex(px, py);
  /** The plot left of the middle block's top-left plot, which borders it. */
  const beside = (): number => plot(START_PLOT_X - 1, START_PLOT_Y);
  /** The plot diagonally off the middle block's top-left corner, which only touches it at a corner. */
  const diagonal = (): number => plot(START_PLOT_X - 1, START_PLOT_Y - 1);
  /** A state that can afford and is allowed any plot. */
  const rich = (): GameState => {
    const state = newGame(SEED);
    state.coins = 1e7;
    state.level = MAX_LEVEL;
    // Every outer region open (see ERAS).
    inEra(state);
    return state;
  };
  /** A free tile (no water, nothing on it) somewhere in a plot, cleared first if need be. */
  const freeTileIn = (state: GameState, p: number): [number, number] => {
    const r = plotRect(p);
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        if (!state.water[tileIndex(x, y)] && !buildingAt(state, x, y)) return [x, y];
      }
    }
    throw new Error('no free tile');
  };

  it('has room to buy: the map holds more than the middle block', () => {
    expect(PLOTS_X).toBeGreaterThanOrEqual(3);
    expect(PLOTS_Y).toBeGreaterThanOrEqual(3);
    expect(START_PLOT_X).toBeGreaterThan(0);
  });

  it('gives a new village the middle 2×2 block of plots, with the town hall and its clearing inside', () => {
    const state = newGame(SEED);
    expect(plotsOwned(state)).toBe(4);
    expect(plotsBought(state)).toBe(0);
    for (let py = 0; py < PLOTS_Y; py++) {
      for (let px = 0; px < PLOTS_X; px++) {
        const middle = px >= START_PLOT_X && px < START_PLOT_X + 2 && py >= START_PLOT_Y && py < START_PLOT_Y + 2;
        expect(state.owned[plot(px, py)]).toBe(middle ? 1 : 0);
      }
    }
    // The owned block is centred on the map.
    expect(START_PLOT_X * PLOT_SIZE + PLOT_SIZE).toBe(Math.floor(PLOTS_X / 2) * PLOT_SIZE);
    for (let dy = -4; dy < 7; dy++) {
      for (let dx = -4; dx < 7; dx++) expect(tileOwned(state, TOWNHALL_X + dx, TOWNHALL_Y + dy)).toBe(true);
    }
    // Starting over gives the same land again.
    const again = newGame(SEED + 1);
    expect([...again.owned]).toEqual([...state.owned]);
  });

  it('refuses to build, plant or clear on wild land, and keeps its trees', () => {
    const state = rich();
    const [x, y] = freeTileIn(state, beside());
    expect(placementError(state, 'well', x, y)).toBe('wild');
    expect(placeBuilding(state, 'well', x, y)).toBeNull();
    // A cottage half on owned land, half on wild land, is refused too.
    const edge = plotRect(beside()).x + plotRect(beside()).w - 1;
    const row = TOWNHALL_Y + 1;
    expect(placementError(state, 'cottage', edge, row)).toBe('wild');

    const tree = state.buildings.find((b) => b.kind !== 'townhall' && onWildLand(state, b))!;
    expect(tree).toBeDefined();
    expect(removeBuilding(state, tree.id)).toBeNull();
    expect(state.byId.has(tree.id)).toBe(true);

    // Once the plot is bought, all of that works.
    const wildTree = state.buildings.find((b) => b.kind !== 'townhall' && plotOfTile(b.x, b.y) === beside());
    expect(buyPlot(state, beside())).not.toBeNull();
    expect(placementError(state, 'well', x, y)).toBeNull();
    if (wildTree) expect(removeBuilding(state, wildTree.id)!.coins).toBe(0);
  });

  it('sells only plots beside owned land, at the right level, to a player with the coins', () => {
    const state = newGame(SEED);
    expect(landError(state, plot(START_PLOT_X, START_PLOT_Y))).toBe('owned');
    expect(landError(state, diagonal())).toBe('adjacent');
    expect(landError(state, -1)).toBe('nowhere');
    expect(landError(state, PLOT_COUNT)).toBe('nowhere');
    expect(landError(state, beside())).toBe('level');

    state.level = landLevel(state);
    state.coins = landPrice(state) - 1;
    expect(landError(state, beside())).toBe('coins');
    expect(buyPlot(state, beside())).toBeNull();
    expect(state.owned[beside()]).toBe(0);

    state.coins = landPrice(state);
    const price = landPrice(state);
    expect(landError(state, beside())).toBeNull();
    expect(buyPlot(state, beside())).toBe(price);
    expect(state.coins).toBe(0);
    expect(state.owned[beside()]).toBe(1);
    expect(landError(state, beside())).toBe('owned');
    // Buying the same plot twice does nothing.
    state.coins = 1e6;
    expect(buyPlot(state, beside())).toBeNull();
    // The diagonal plot now borders bought land.
    state.level = MAX_LEVEL;
    expect(landError(state, diagonal())).toBeNull();
  });

  it('prices plots by how many were bought before, not by which plot it is', () => {
    for (let n = 0; n < PLOT_COUNT; n++) {
      const raw = LAND_PRICE_BASE + LAND_PRICE_STEP * n + LAND_PRICE_GROWTH * n * n;
      expect(landPriceFor(n)).toBe(Math.round(raw / LAND_PRICE_ROUND) * LAND_PRICE_ROUND);
      expect(landPriceFor(n) % LAND_PRICE_ROUND).toBe(0);
      if (n > 0) expect(landPriceFor(n)).toBeGreaterThan(landPriceFor(n - 1));
      const level = landLevelFor(n);
      expect(level).toBe(Math.min(LAND_LEVEL_CAP, MAX_LEVEL, LAND_LEVEL_FIRST + Math.floor(n / LAND_PLOTS_PER_LEVEL)));
      if (n > 0) expect(level).toBeGreaterThanOrEqual(landLevelFor(n - 1));
      expect(level).toBeLessThanOrEqual(MAX_LEVEL);
    }

    // Two villages buying different plots pay the same sequence of prices.
    const a = rich();
    const b = rich();
    const top = plot(START_PLOT_X, START_PLOT_Y - 1);
    const paidA = [buyPlot(a, beside()), buyPlot(a, top)];
    const paidB = [buyPlot(b, top), buyPlot(b, beside())];
    expect(paidA).toEqual([landPriceFor(0), landPriceFor(1)]);
    expect(paidB).toEqual(paidA);
    expect(plotsBought(a)).toBe(2);
    expect(landPrice(a)).toBe(landPriceFor(2));
  });

  it('pays about a tenth of the price in experience', () => {
    const state = newGame(SEED);
    state.level = landLevel(state);
    state.xp = 0;
    state.coins = 1e6;
    const price = buyPlot(state, beside())!;
    expect(state.xp).toBe(Math.round(price * LAND_XP_SHARE));
  });

  it('can buy every plot on the map but one out in the sea, one beside another', () => {
    const state = rich();
    let bought = 0;
    for (let round = 0; round < PLOT_COUNT; round++) {
      for (let p = 0; p < PLOT_COUNT; p++) if (buyPlot(state, p) !== null) bought++;
    }
    expect(bought).toBe(PLOT_COUNT - 1 - 4);
    expect(plotsOwned(state)).toBe(plotsForSale(state));
    const left = state.owned.indexOf(0);
    expect(landError(state, left)).toBe('sea');
    expect(plotLand(state, left)).toBeLessThan(PLOT_MIN_LAND);
  });

  it('saves the land it owns, counted from the middle block, and loads it back', () => {
    const state = rich();
    buyPlot(state, beside());
    buyPlot(state, diagonal());
    const saved = JSON.parse(JSON.stringify(serialize(state, 1)));
    expect(saved.land).toHaveLength(6);
    expect(saved.land).toContainEqual([0, 0]);
    expect(saved.land).toContainEqual([1, 1]);
    expect(saved.land).toContainEqual([-1, 0]);
    expect(saved.land).toContainEqual([-1, -1]);
    const loaded = deserialize(saved)!;
    expect([...loaded.owned]).toEqual([...state.owned]);
    expect(landPrice(loaded)).toBe(landPriceFor(2));

    // The middle block is always owned, plots off this map are left out, and nonsense is refused.
    const odd = { ...saved, land: [[-1, 0], [PLOTS_X + 5, 0]] };
    const oddLoaded = deserialize(odd)!;
    expect(plotsOwned(oddLoaded)).toBe(5);
    expect(deserialize({ ...saved, land: 'all' })).toBeNull();
    expect(deserialize({ ...saved, land: [[0.5, 0]] })).toBeNull();
    expect(deserialize({ ...saved, land: [[0]] })).toBeNull();
  });

  it('lets a village saved before land could be bought keep the whole map it was made on', () => {
    const state = deserialize({
      v: 1, seed: 1, quest: 0, level: 3, xp: 120, coins: 500, mw: MAP_W, mh: MAP_H,
      b: [[1, 'townhall', TOWNHALL_X, TOWNHALL_Y, 0, 50, 0, 0], [2, 'cottage', 0, 0, 0, 50, 0, 0]],
    })!;
    expect(plotsOwned(state)).toBe(PLOT_COUNT);
    expect(landError(state, 0)).toBe('owned');
    // Its cottage in the corner of the map can be cleared, and the far corner built on.
    expect(removeBuilding(state, 2)).not.toBeNull();
    expect(placementError(state, 'well', MAP_W - 1, MAP_H - 1)).toBeNull();
  });

  it('has goals for buying the first plot and owning 8', () => {
    const at = (id: string): number => QUESTS.findIndex((q) => q.id === id);
    expect(at('land1')).toBeGreaterThan(0);
    expect(at('land8')).toBeGreaterThan(at('land1'));
    const state = rich();
    state.quest = at('land1');
    expect(QUESTS[state.quest]!.progress(state)).toEqual([0, 1]);
    buyPlot(state, beside());
    run(state, 1.1);
    expect(state.quest).toBe(at('land1') + 1);

    state.quest = at('land8');
    expect(QUESTS[state.quest]!.progress(state)).toEqual([5, 8]);
    for (let p = 0; p < PLOT_COUNT && plotsOwned(state) < 8; p++) buyPlot(state, p);
    expect(plotsOwned(state)).toBe(8);
    run(state, 1.1);
    expect(state.quest).toBe(at('land8') + 1);
  });

  it('tells a player working on a land goal where to tap and what it costs', () => {
    const state = newGame(SEED);
    state.quest = QUESTS.findIndex((q) => q.id === 'land1');
    expect(goalWaiting(state)).toContain(String(landPrice(state)));
    expect(goalWaiting(state)).toContain(`level ${landLevel(state)}`);
  });

  it('does not shift a saved goal or pay a goal twice now that land goals exist', () => {
    const at = (id: string): number => QUESTS.findIndex((q) => q.id === id);
    // A save working on the goal right after "buy a plot" stays on it and is paid nothing for skipped goals.
    for (const id of ['happy80', 'tavern']) {
      const state = newGame(SEED);
      state.quest = at(id);
      const saved = JSON.parse(JSON.stringify(serialize(state, 1)));
      delete saved.land;
      saved.quest = at(id) - 1;
      const loaded = deserialize(saved)!;
      expect(QUESTS[loaded.quest]!.id).toBe(id);
      paysNothing(loaded, 1);
    }
    // A save from before goals had names that had finished every goal of its day
    // does not start over at the new land goals and work through the old ones again.
    // It goes on only to goals added after the last one it knew, never back to the land goals.
    expect(questFromSave(undefined, 20, { upgraded: 0, collected: 0 })).toBeGreaterThan(at('happy90'));
    const done = deserialize({
      v: 1, seed: 1, quest: 20, level: 10, xp: 9000,
      stats: { planted: 600, harvested: 600, built: 90, upgraded: 5, collected: 40 },
      b: [[1, 'townhall', TOWNHALL_X, TOWNHALL_Y, 0, 50, 0, 0]],
    })!;
    expect(done.quest).toBeGreaterThan(at('happy90'));
    paysNothing(done, 5);
  });
});

describe('a village saved on the original, smaller map', () => {
  const O: number = ORIGINAL_MAP_SIZE;
  /** Only meaningful once the map has grown. */
  const grown = it.runIf(MAP_W !== O || MAP_H !== O);
  const hall = townHallAt(O);
  const shiftX = TOWNHALL_X - hall;
  const shiftY = TOWNHALL_Y - hall;
  /** A save from the original map: town hall, a wild tree in its corner, a cottage, a planted field. */
  const original = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    v: 1, seed: SEED, rng: 5, time: 900, coins: 700, food: 60, xp: 200, level: 3, nextId: 50, quest: 4, wb: 3,
    stats: { planted: 3, harvested: 2, built: 4, upgraded: 0, collected: 0 }, savedAt: 1,
    b: [
      [1, 'townhall', hall, hall, 0, 50, 0, 0],
      [2, 'tree_oak', 0, 0, 0, 50, 0, 0],
      [10, 'cottage', hall + 4, hall, 2, 70, 0, 0],
      [11, 'field', hall + 4, hall + 3, 0, 50, 'wheat', 880],
    ],
    ...extra,
  });

  grown('is moved so the town hall sits in the middle of today\'s map', () => {
    const state = deserialize(original())!;
    expect(state).not.toBeNull();
    const find = (kind: string) => state.buildings.filter((b) => b.kind === kind && (kind !== 'tree_oak' || (b.x === shiftX && b.y === shiftY)));
    const townhall = state.buildings.find((b) => b.kind === 'townhall')!;
    expect([townhall.x, townhall.y]).toEqual([TOWNHALL_X, TOWNHALL_Y]);
    const cottage = find('cottage')[0]!;
    expect([cottage.x, cottage.y, cottage.residents]).toEqual([TOWNHALL_X + 4, TOWNHALL_Y, 2]);
    const field = find('field')[0]!;
    expect([field.x, field.y, field.crop?.kind]).toEqual([TOWNHALL_X + 4, TOWNHALL_Y + 3, 'wheat']);
    // What grew wild on the old map still pays nothing to clear; what was built still pays half.
    const oldTree = find('tree_oak')[0]!;
    expect(refundOf(state, oldTree).coins).toBe(0);
    expect(refundOf(state, cottage).coins).toBe(Math.floor(BUILDINGS.cottage.cost / 2));
    expect(state.population).toBe(2);
    expect(state.citizens.filter((c) => c.home === cottage.id)).toHaveLength(2);
  });

  grown('grows wild woods on the land the map gained, which clear for nothing', () => {
    const state = deserialize(original())!;
    const outside = (b: { x: number; y: number }): boolean =>
      b.x < shiftX || b.y < shiftY || b.x >= shiftX + O || b.y >= shiftY + O;
    const added = state.buildings.filter(outside);
    expect(added.length).toBeGreaterThan(50);
    for (const b of added) {
      expect(['tree_oak', 'tree_pine', 'tree_birch', 'rock', 'outcrop', 'berry_bush', 'road']).toContain(b.kind);
      expect(refundOf(state, b)).toEqual({ coins: 0, wood: 0, stone: 0 });
      expect(state.water[tileIndex(b.x, b.y)]).toBe(0);
    }
    // Ids stay unique and below the next one handed out.
    const ids = state.buildings.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(Math.max(...ids)).toBeLessThan(state.nextId);
    for (const c of state.citizens) expect(state.byId.has(c.id)).toBe(false);
    // Loading the same save twice gives the same valley.
    const again = deserialize(original())!;
    expect(again.buildings.map((b) => [b.id, b.kind, b.x, b.y])).toEqual(state.buildings.map((b) => [b.id, b.kind, b.x, b.y]));
  });

  grown('owns the original map if it was saved before land could be bought, and the land it bought otherwise', () => {
    const before = deserialize(original())!;
    for (let p = 0; p < PLOT_COUNT; p++) {
      const r = plotRect(p);
      const insideOld = r.x >= shiftX && r.y >= shiftY && r.x + r.w <= shiftX + O && r.y + r.h <= shiftY + O;
      expect(before.owned[p]).toBe(insideOld ? 1 : 0);
    }
    expect(tileOwned(before, shiftX, shiftY)).toBe(true);
    expect(tileOwned(before, shiftX - 1, shiftY)).toBe(false);
    // Its buildings are all on its own land.
    for (const b of before.buildings) if (b.id >= before.wildBelow) expect(onWildLand(before, b)).toBe(false);

    // A save that bought one plot left of the middle keeps exactly that, counted from the middle block.
    const bought = deserialize(original({ land: [[0, 0], [1, 0], [0, 1], [1, 1], [-1, 0]] }))!;
    expect(plotsOwned(bought)).toBe(5);
    expect(bought.owned[plotIndex(START_PLOT_X - 1, START_PLOT_Y)]).toBe(1);
  });

  grown('is saved with today\'s size and is not moved again', () => {
    const state = deserialize(original())!;
    const saved = JSON.parse(JSON.stringify(serialize(state, 2)));
    expect([saved.mw, saved.mh]).toEqual([MAP_W, MAP_H]);
    const loaded = deserialize(saved)!;
    expect(loaded.buildings.map((b) => [b.id, b.kind, b.x, b.y])).toEqual(state.buildings.map((b) => [b.id, b.kind, b.x, b.y]));
    expect([...loaded.owned]).toEqual([...state.owned]);
    expect(loaded.wildBelow).toBe(state.wildBelow);
    // A save from a map bigger than today's cannot be placed.
    expect(deserialize({ ...saved, mw: MAP_W + 12 })).toBeNull();
  });

  grown('loads through a backup code too', async () => {
    const state = deserialize(original())!;
    const result = await decodeBackup(await encodeBackup(state, 3));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.state.buildings.length).toBe(state.buildings.length);
  });

  /** A save from the original map with wild trees and a cottage in its bottom-right corner. */
  const cornered = (seed: number): SaveData => ({
    v: 1, seed, rng: 1, time: 1000, coins: 1000, food: 80, xp: 500, level: 4, nextId: 10,
    quest: 5, q: 'pop4',
    stats: { planted: 10, harvested: 10, built: 5, upgraded: 1, collected: 2, filled: 1, traded: 0 },
    wb: 4, savedAt: 1700000000000,
    b: [
      [1, 'townhall', hall, hall, 0, 50, 0, 0],
      [2, 'tree_oak', O - 1, O - 1, 0, 50, 0, 0],
      [3, 'tree_pine', O - 1, O - 2, 0, 50, 0, 0],
      [5, 'cottage_2', O - 3, O - 2, 4, 80, 0, 0],
    ],
  });

  grown('keeps every tile of the original map dry but for its own two ponds', () => {
    // The third pond lies wholly in the land the map gained: no tile of the old
    // map's bottom-right quarter is water on any seed.
    for (let seed = 1; seed <= 300; seed++) {
      const water = emptyState(seed).water;
      for (let y = TOWNHALL_Y; y < shiftY + O; y++) {
        for (let x = TOWNHALL_X; x < shiftX + O; x++) expect(water[tileIndex(x, y)], `seed ${seed} (${x}, ${y})`).toBe(0);
      }
      // And the third pond is there, inside the map.
      let added = 0;
      for (let y = shiftY + O; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) added += water[tileIndex(x, y)]!;
      expect(added).toBeGreaterThan(20);
    }
  });

  grown('loads backup codes with wild trees or buildings in the old bottom-right corner', async () => {
    const O = ORIGINAL_MAP_SIZE;
    const save: SaveData = {
      v: 1, seed: 1, rng: 1, time: 1000, coins: 1000, food: 80, xp: 500, level: 4, nextId: 10,
      quest: 5, q: 'pop4',
      stats: { planted: 10, harvested: 10, built: 5, upgraded: 1, collected: 2, filled: 1, traded: 0 },
      wb: 3, savedAt: 1700000000000,
      b: [[1, 'townhall', hall, hall, 0, 50, 0, 0], [2, 'tree_oak', O - 1, O - 1, 0, 50, 0, 0], [5, 'cottage_2', O - 3, O - 2, 4, 80, 0, 0]],
    };
    expect(deserialize(save, true)).not.toBeNull();
    // A real backup code made on the original map, on many seeds.
    for (let seed = 1; seed <= 50; seed++) {
      const result = await decodeBackup(backupCodeOf(cornered(seed)));
      expect(result.ok, `seed ${seed}`).toBe(true);
      if (!result.ok) continue;
      const kinds = result.state.buildings
        .filter((b) => b.x >= shiftX + O - 3 && b.y >= shiftY + O - 2 && b.x < shiftX + O && b.y < shiftY + O)
        .map((b) => b.kind).sort();
      expect(kinds).toEqual(['cottage_2', 'tree_oak', 'tree_pine']);
    }
  });

  grown('leaves out a wild tree that a pond would cover, rather than keeping it in the water', () => {
    // No pond reaches the old map today; this guards against one that ever does.
    // Find a seed and an old-map tile under one of its ponds.
    const state0 = emptyState(SEED);
    let wet = -1;
    for (let i = 0; i < state0.water.length && wet < 0; i++) {
      const x = i % MAP_W;
      const y = Math.floor(i / MAP_W);
      if (state0.water[i] && x >= shiftX && y >= shiftY && x < shiftX + O && y < shiftY + O) wet = i;
    }
    expect(wet).toBeGreaterThan(-1);
    const wx = (wet % MAP_W) - shiftX;
    const wy = Math.floor(wet / MAP_W) - shiftY;
    const save = original({ b: [...(original().b as unknown[]), [3, 'rock', wx, wy, 0, 50, 0, 0], [20, 'bench', wx, wy, 0, 50, 0, 0]] });
    // The rock grew wild (id below wb 4) and is dropped; the bench was built and is kept.
    const loaded = deserialize({ ...save, wb: 4 })!;
    expect(loaded.buildings.some((b) => b.kind === 'rock' && b.x === wx + shiftX && b.y === wy + shiftY)).toBe(false);
    expect(loaded.buildings.some((b) => b.kind === 'bench' && b.x === wx + shiftX && b.y === wy + shiftY)).toBe(true);
    // A backup code still refuses either on water.
    expect(deserialize({ ...save, wb: 4 }, true)).toBeNull();
  });
});

describe('crops', () => {
  const NEW: [CropKind, number, number][] = [['wheat', 1, 30], ['potato', 2, 120], ['corn', 3, 300], ['pumpkin', 5, 1800]];

  it('unlock at their levels and grow in their time', () => {
    expect(CROP_ORDER).toEqual(NEW.map(([kind]) => kind));
    for (const [kind, level, grow] of NEW) expect([CROPS[kind].level, CROPS[kind].growTime], kind).toEqual([level, grow]);
  });

  it('are planted, grown and harvested like any crop', () => {
    for (const [kind, level, grow] of NEW) {
      const state = newGame(SEED);
      state.level = level;
      state.coins = 1000;
      const field = placeBuilding(state, 'field', ...spot(5, 0))!;
      expect(plantCrop(state, field.id, kind), kind).toBe(true);
      expect(state.coins).toBe(1000 - BUILDINGS.field.cost - CROPS[kind].cost);
      state.time += grow - 1;
      expect(cropStage(state, field)).toBe(2);
      state.time += 1;
      state.food = 0;
      expect(harvestCrop(state, field.id)).toMatchObject({ crop: kind, food: CROPS[kind].food });
      expect(state.food).toBe(CROPS[kind].food);
    }
  });

  it('differ only in time, seed and amount: the shorter gives more a minute, the longer more a harvest', () => {
    for (let i = 1; i < CROP_ORDER.length; i++) {
      const [short, long] = [CROPS[CROP_ORDER[i - 1]!], CROPS[CROP_ORDER[i]!]];
      expect(long.growTime).toBeGreaterThan(short.growTime);
      expect(long.food).toBeGreaterThan(short.food);
      expect(long.cost).toBeGreaterThan(short.cost);
      expect(short.food / short.growTime, short.kind).toBeGreaterThan(long.food / long.growTime);
      // Longer crops are cheaper to sow for what they give: a reason to grow them besides being away.
      expect(long.food / long.cost, long.kind).toBeGreaterThanOrEqual(short.food / short.cost);
    }
    // Every crop is worth more than its seed.
    for (const c of Object.values(CROPS)) expect(c.food * VALUE.food).toBeGreaterThan(c.cost);
  });
});

describe('round seven improvements', () => {
  /** Flat, dry, empty ground with only the town hall on it. */
  function valley(level: number): GameState {
    const state = emptyState(SEED);
    state.water.fill(0);
    insertBuilding(state, 'townhall', TOWNHALL_X, TOWNHALL_Y);
    state.level = level;
    state.coins = 100_000;
    state.wood = state.stone = 1000;
    recompute(state);
    return state;
  }

  it('has tiers at their levels and prices', () => {
    const tiers: [BuildingKind, BuildingKind, number, number][] = [
      ['barn', 'barn_2', 5, 450], ['coop', 'coop_2', 4, 260], ['well', 'well_2', 4, 180],
      ['bakery', 'bakery_2', 7, 670], ['workshop', 'workshop_2', 6, 540],
    ];
    for (const [from, to, level, price] of tiers) {
      expect(BUILDINGS[from].upgradeTo, from).toBe(to);
      expect(BUILDINGS[to].level, to).toBe(level);
      expect(upgradePrice(emptyState(SEED), from), from).toBe(price);
      expect(BASE_KIND[to]).toBe(from);
      expect(VISITABLE.has(to), to).toBe(true);
    }
  });

  it('gives a big barn more room for food, wood and stone alike', () => {
    const state = valley(5);
    inEra(state, BUILDINGS.barn_2.era);
    const barn = placeBuilding(state, 'barn', 4, 4)!;
    const room = state.storage;
    state.wood = BUILDINGS.barn_2.wood! - 1;
    expect(upgradeError(state, barn)).toBe('wood');
    state.wood = BUILDINGS.barn_2.wood!;
    expect(improve(state, barn.id)).toBe(450);
    expect(state.wood).toBe(0);
    expect(barn.kind).toBe('barn_2');
    expect(state.storage).toBe(room + 300);
    expect(state.stats.upgraded).toBe(0);
  });

  it('gives a hen house more hens and a bigger batch', () => {
    const state = valley(4);
    const coop = placeBuilding(state, 'coop', 4, 4)!;
    expect(improve(state, coop.id)).toBe(260);
    expect(coop.kind).toBe('coop_2');
    const produce = BUILDINGS.coop_2.produce!;
    expect(produce.count).toBeGreaterThan(BUILDINGS.coop.produce!.count);
    expect(produce.amount).toBeGreaterThan(BUILDINGS.coop.produce!.amount);
    state.time += produce.seconds;
    expect(collectProduce(state, coop.id)).toMatchObject({ gives: 'food', amount: produce.amount });
  });

  it('gives a well house a wider reach', () => {
    const state = valley(4);
    const well = placeBuilding(state, 'well', 4, 4)!;
    // A cottage whose centre is 8 tiles from the well's: beyond 6, within 9.
    const home = insertBuilding(state, 'cottage', 4 + 7.5 - 1 + 0.5, 4);
    recompute(state);
    expect(home.needs.water).toBe(0);
    improve(state, well.id);
    recompute(state);
    expect(well.kind).toBe('well_2');
    expect(home.needs.water).toBe(1);
  });

  it('gives more work at an improved bakery and workshop', () => {
    const state = valley(7);
    inEra(state, BUILDINGS.bakery_2.era);
    const bakery = placeBuilding(state, 'bakery', 4, 4)!;
    const workshop = placeBuilding(state, 'workshop', 8, 4)!;
    pass(state, BUILDINGS.bakery.buildSeconds!);
    const jobs = state.jobs;
    improve(state, bakery.id);
    improve(state, workshop.id);
    expect([bakery.kind, workshop.kind]).toEqual(['bakery_2', 'workshop_2']);
    expect(state.jobs).toBe(jobs + (9 - 6) + (7 - 4));
  });

  it('keeps an improved coop and barn counting for their goals', () => {
    for (const [goal, from] of [['coop', 'coop'], ['barn', 'barn']] as [string, BuildingKind][]) {
      const state = valley(10);
      state.quest = QUESTS.findIndex((q) => q.id === goal);
      const b = insertBuilding(state, from, 4, 4);
      b.kind = BUILDINGS[from].upgradeTo!;
      expect(currentQuest(state)!.current, goal).toBe(1);
    }
  });
});

describe('bridges and jetties', () => {
  /** Dry ground with a strip of water across column `x` from row `y0` to `y1`, and coins to spare. */
  function pond(x: number, y0: number, y1: number, level = 10): GameState {
    const state = emptyState(SEED);
    state.water.fill(0);
    for (let y = y0; y <= y1; y++) for (let dx = -3; dx <= 3; dx++) state.water[tileIndex(x + dx, y)] = 1;
    insertBuilding(state, 'townhall', TOWNHALL_X, TOWNHALL_Y);
    state.level = level;
    state.coins = 100_000;
    return state;
  }

  it('are in the Water tab, three tiles long and walkable', () => {
    for (const kind of ['bridge', 'jetty'] as BuildingKind[]) {
      const def = BUILDINGS[kind];
      expect([def.category, def.w, def.h, def.walkable, def.onWater], kind).toEqual(['water', 1, 3, true, kind]);
    }
  });

  it('lays a jetty with one end on the shore and the rest on the water, either way round', () => {
    const state = pond(10, 10, 16);
    // Shore at the north end, water south of it.
    expect(placementError(state, 'jetty', 10, 9)).toBeNull();
    // Shore at the south end.
    expect(placementError(state, 'jetty', 10, 15)).toBeNull();
    // All on water, all on land, or with only one tile on the water: no.
    expect(placementError(state, 'jetty', 10, 11)).toBe('shore');
    expect(placementError(state, 'jetty', 10, 2)).toBe('shore');
    expect(placementError(state, 'jetty', 10, 8)).toBe('shore');
    expect(placeBuilding(state, 'jetty', 10, 9)).not.toBeNull();
  });

  it('lays a bridge whose ends reach the shore, or a jetty, across water', () => {
    // Water three tiles wide: a bridge over all three reaches land past both ends.
    let state = pond(10, 10, 12);
    expect(placementError(state, 'bridge', 10, 10)).toBeNull();
    // One tile of water: the bridge stands on both banks.
    state = pond(10, 10, 10);
    expect(placementError(state, 'bridge', 10, 9)).toBeNull();
    // Seven wide: a jetty from each shore, then a bridge between them.
    state = pond(10, 10, 16);
    expect(placementError(state, 'bridge', 10, 12)).toBe('shore');
    expect(placeBuilding(state, 'jetty', 10, 9)).not.toBeNull();
    expect(placementError(state, 'bridge', 10, 12)).toBe('shore');
    expect(placeBuilding(state, 'jetty', 10, 15)).not.toBeNull();
    expect(placementError(state, 'bridge', 10, 12)).toBeNull();
    // On dry land, or with its middle on land: no.
    expect(placementError(state, 'bridge', 10, 2)).toBe('shore');
    state = pond(10, 10, 10);
    expect(placementError(state, 'bridge', 10, 10)).toBe('shore');
  });

  it('cannot be laid on land not yet bought, like anything else', () => {
    const state = pond(10, 10, 16);
    expect(placementError(state, 'jetty', 10, 9)).toBeNull();
    state.owned.fill(0);
    expect(placementError(state, 'jetty', 10, 9)).toBe('wild');
    expect(placementError(state, 'bridge', 10, 12)).toBe('wild');
  });

  it('are the only things that stand on water', () => {
    const state = pond(10, 10, 16);
    for (const kind of Object.keys(BUILDINGS) as BuildingKind[]) {
      if (BUILDINGS[kind].onWater || BUILDINGS[kind].w > 1 || BUILDINGS[kind].h > 1) continue;
      expect(placementError(state, kind, 10, 12), kind).toBe('water');
    }
    expect(placementError(state, 'field', 10, 12)).toBe('water');
  });

  it('lets villagers walk across the water on them, until they are cleared', () => {
    const state = pond(10, 10, 12);
    // From the north bank to the south bank, with the pond 7 tiles wide in x and a bridge in the middle.
    const goal = { x: 10, y: 14, w: 1, h: 1 };
    const around = findPath(state, 10, 8, goal)!;
    expect(isWalkable(state, 10, 11)).toBe(false);
    const bridge = placeBuilding(state, 'bridge', 10, 10)!;
    for (let y = 10; y <= 12; y++) expect(isWalkable(state, 10, y)).toBe(true);
    const across = findPath(state, 10, 8, goal)!;
    expect(across.length).toBeLessThan(around.length);
    expect(across).toContain(tileIndex(10, 11));
    removeBuilding(state, bridge.id);
    expect(isWalkable(state, 10, 11)).toBe(false);
  });

  it('keeps bridges and jetties on the water through a save and a backup code', async () => {
    // The real valley: saves keep the map's seed, not its water.
    const state = newGame(SEED);
    state.level = 10;
    state.coins = 100_000;
    let jetty = null;
    for (let i = 0; i < MAP_W * MAP_H && !jetty; i++) {
      const x = i % MAP_W;
      const y = Math.floor(i / MAP_W);
      if (placementError(state, 'jetty', x, y) === null) jetty = placeBuilding(state, 'jetty', x, y);
    }
    expect(jetty).not.toBeNull();
    const wet = [0, 1, 2].filter((d) => state.water[tileIndex(jetty!.x, jetty!.y + d)] === 1);
    expect(wet).toHaveLength(2);
    const loaded = deserialize(JSON.parse(JSON.stringify(serialize(state, 1))), true)!;
    expect(loaded).not.toBeNull();
    expect(loaded.buildings.some((b) => b.kind === 'jetty' && b.x === jetty!.x && b.y === jetty!.y)).toBe(true);
    const res = await decodeBackup(encodeBackupSync(state, 1));
    expect(res.ok).toBe(true);
    // Anything else on water is still refused by a backup code.
    const water = state.water.findIndex((w, i) => w === 1 && state.grid[i] === 0);
    const bad = serialize(state, 1);
    bad.b.push([state.nextId + 5, 'well', water % MAP_W, Math.floor(water / MAP_W), 0, 50, 0, 0]);
    expect(deserialize(JSON.parse(JSON.stringify(bad)), true)).toBeNull();
  });
});

describe('job hats and pets', () => {
  function valley(): GameState {
    const state = emptyState(SEED);
    state.water.fill(0);
    insertBuilding(state, 'townhall', TOWNHALL_X, TOWNHALL_Y);
    return state;
  }

  it('dresses a home for the nearest farm, bakery or workshop within reach', () => {
    const state = valley();
    const nearBakery = insertBuilding(state, 'cottage', 4, 4);
    const bakery = insertBuilding(state, 'bakery', 7, 4);
    const nearField = insertBuilding(state, 'cottage', 4, 30);
    insertBuilding(state, 'field', 4, 33);
    const nearWorkshop = insertBuilding(state, 'cottage', 40, 4);
    insertBuilding(state, 'workshop', 40, 7);
    const alone = insertBuilding(state, 'cottage', 40, 40);
    let trades = homeTrades(state);
    expect(trades.get(nearBakery.id)).toBe('baker');
    expect(trades.get(nearField.id)).toBe('farmer');
    expect(trades.get(nearWorkshop.id)).toBe('crafter');
    expect(trades.has(alone.id)).toBe(false);
    // An improved bakery still dresses its bakers.
    bakery.kind = 'bakery_2';
    trades = homeTrades(state);
    expect(trades.get(nearBakery.id)).toBe('baker');
    expect(tradeOf('coop_2')).toBe('farmer');
    expect(tradeOf('market')).toBeNull();
  });

  it('puts a share of the villagers of such a home in its hat, the same ones every time', () => {
    let hats = 0;
    for (let id = 1; id <= 2000; id++) if (wearsJobHead(id)) hats++;
    expect(hats / 2000).toBeGreaterThan(JOB_HEAD_SHARE - 0.05);
    expect(hats / 2000).toBeLessThan(JOB_HEAD_SHARE + 0.05);
    expect(wearsJobHead(77)).toBe(wearsJobHead(77));
    for (const head of Object.values(CITIZEN_JOB_HEADS)) expect(CITIZEN_HEADS).not.toContain(head);
  });

  it('gives some homes a dog or a cat, chosen by the home, and nothing else a pet', () => {
    const state = valley();
    let pets = 0;
    const kinds = new Set<string>();
    for (let i = 0; i < 400; i++) {
      const home = insertBuilding(state, 'cottage', (i % 20) * 2, 2 + Math.floor(i / 20) * 2);
      const pet = petOf(home);
      expect(petOf(home)).toBe(pet);
      if (pet) {
        pets++;
        kinds.add(pet);
      }
    }
    expect(pets / 400).toBeGreaterThan(PET_SHARE - 0.08);
    expect(pets / 400).toBeLessThan(PET_SHARE + 0.08);
    expect([...kinds].sort()).toEqual(['cat', 'dog']);
    expect(petOf(townHall(state)!)).toBeNull();
  });
});

describe('round nine: villagers and festival decorations', () => {
  it('draws a share of the villagers living in homes as children, fixed by id', () => {
    let children = 0;
    for (let id = 1; id <= 4000; id++) {
      const child = isChild({ id, home: 5 });
      expect(isChild({ id, home: 5 })).toBe(child);
      if (child) children++;
      // Crowd-test walkers have no home and are all grown up.
      expect(isChild({ id, home: 0 })).toBe(false);
    }
    expect(children / 4000).toBeGreaterThan(CHILD_SHARE - 0.03);
    expect(children / 4000).toBeLessThan(CHILD_SHARE + 0.03);
    expect(CITIZEN_HEADS).toContain('citizen_head_elder');
  });

  const NEW_DECOR: BuildingKind[] = [
    'rose_bush', 'topiary', 'bird_bath', 'sundial', 'picnic_blanket', 'maypole', 'pie_stall', 'festival_tent', 'bunting', 'lantern_string',
  ];

  it('puts the ten new pieces in the Garden, Paths and Decor tabs, the tent 2×2 and the strings paintable', () => {
    const tabs: Partial<Record<BuildingKind, Category>> = { lantern_string: 'paths' };
    for (const kind of NEW_DECOR) {
      const def = BUILDINGS[kind];
      expect(def.category, kind).toBe(tabs[kind] ?? 'decor');
      expect(def.beauty, kind).toBeGreaterThan(0);
      expect(def.level, kind).toBeLessThanOrEqual(MAX_LEVEL);
    }
    expect([BUILDINGS.festival_tent.w, BUILDINGS.festival_tent.h]).toEqual([2, 2]);
    expect(BUILDINGS.bunting.paint && BUILDINGS.lantern_string.paint).toBe(true);
    const state = newGame(SEED);
    state.level = 8;
    state.coins = 10_000;
    inEra(state, BUILDINGS.festival_tent.era);
    expect(placeBuilding(state, 'festival_tent', ...spot(4, 4))).not.toBeNull();
    expect(placeBuilding(state, 'maypole', ...spot(7, 4))).not.toBeNull();
  });

  it('makes no older decoration pointless, and none of the new ones is pointless either', () => {
    // The balance bot's rule: a piece is dominated by one open at the same level or
    // earlier that gives at least as much comfort per coin, as far, and per tile, and more of one.
    const decor = (Object.keys(BUILDINGS) as BuildingKind[]).filter((k) => isDecoration(k));
    const stats = (k: BuildingKind): [number, number, number] => {
      const d = BUILDINGS[k];
      return [d.beauty! / d.cost, d.beautyRadius!, d.beauty! / (d.w * d.h)];
    };
    const dominates = (o: BuildingKind, r: BuildingKind): boolean => {
      if (o === r || BUILDINGS[o].level > BUILDINGS[r].level) return false;
      const a = stats(o);
      const b = stats(r);
      return a.every((v, i) => v >= b[i]!) && a.some((v, i) => v > b[i]!);
    };
    for (const kind of NEW_DECOR) {
      for (const other of decor) {
        // Bridges and jetties are for crossing water; they are not in the running for comfort.
        if (BUILDINGS[other].onWater) continue;
        expect(dominates(other, kind), `${other} over ${kind}`).toBe(false);
        // Pieces that something older already beat (crates, barrels) are not counted against the new ones.
        const beaten = decor.some((d) => !NEW_DECOR.includes(d) && dominates(d, other));
        if (!beaten) expect(dominates(kind, other), `${kind} over ${other}`).toBe(false);
      }
    }
  });
});
