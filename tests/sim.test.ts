import { describe, expect, it } from 'vitest';
import {
  ALLOWANCE_BELOW, BASE_GOODS_STORAGE, BASE_STORAGE, BUILDINGS, CROPS, GOODS, GOOD_INFO, LEAVE_HAPPINESS, LEVEL_XP, MAP_H, MAP_W,
  MAX_OFFLINE_SECONDS, MERCHANT_BUY_PREMIUM, MERCHANT_MAX_GAP, MERCHANT_FIRST_MAX, MERCHANT_FIRST_MIN, MERCHANT_MIN_GAP, MERCHANT_SELL_PREMIUM, MERCHANT_STAY,
  MOVE_IN_HAPPINESS, ORDER_DISCARD_SECONDS, ORDER_MAX_SHARE, ORDER_PREMIUM_MAX, ORDER_PREMIUM_MIN, ORDER_REFILL_SECONDS,
  START_COINS, SURPLUS_PRICE, TICK, ANIMAL_VARIANTS, ANIMAL_VARIANT_SHARE, BASE_KIND, CITIZEN_BODIES, CITIZEN_HEADS,
  CITIZEN_JOB_HEADS, JOB_HEAD_SHARE, PET_SHARE,
  MODEL_VARIANTS, isKind, LAND_LEVEL_CAP, LAND_LEVEL_FIRST, LAND_PLOTS_PER_LEVEL, LAND_PRICE_BASE, LAND_PRICE_GROWTH,
  LAND_PRICE_ROUND, LAND_PRICE_STEP, LAND_XP_SHARE, MAX_LEVEL, ORIGINAL_MAP_SIZE, PLOT_COUNT, PLOT_SIZE, PLOTS_X, PLOTS_Y, START_PLOT_X,
  START_PLOT_Y, ORDER_RECENT_SHARE, RECENT_GOODS_SECONDS, CHILD_SHARE, ERAS,
  type BuildingKind, type Category, type GoodKind,
} from '../src/sim/defs';
import {
  animalModel, animalVariant, citizenBody, citizenHead, homeTrades, isChild, modelFor, modelsFor, petOf, tradeOf, wearsJobHead,
} from '../src/sim/variants';
import { doorTile, setStressWalkers, stressWalkerCount } from '../src/sim/citizens';
import { findPath, isWalkable } from '../src/sim/path';
import { QUESTS, checkQuests, currentQuest, questFromSave, questId } from '../src/sim/quests';
import { isDecoration } from '../src/sim/categories';
import {
  BACKUP_PREFIX, BACKUP_VERSION, MAX_BACKUP_LENGTH, MAX_DECOMPRESSED_BYTES, MAX_SAFE_ID, MAX_SAVE_TIME, MAX_SAVE_VALUE,
  backupCodeOf, decodeBackup, deserialize, encodeBackup, encodeBackupSync, serialize, type SaveData,
} from '../src/sim/save';
import { fastForward, happinessTarget, recompute, step } from '../src/sim/sim';
import {
  TOWNHALL_X, TOWNHALL_Y, addXp, buildingAt, buyPlot, landError, landLevel, landLevelFor, landPrice, landPriceFor,
  onWildLand, plotIndex, plotOfTile, plotRect, plotsBought, plotsOwned, tileOwned, townHallAt, collectProduce, cropProgress, cropStage, emptyState, goodsStored,
  harvestCrop, insertBuilding, newGame, placeBuilding, placementError, plantCrop, produceProgress, produceReady,
  refreshCapacity, refundOf, removeBuilding, sellGoods, storeGoods, tileIndex, townHall, upgradeBuilding, upgradeError, upgradePrice,
  type GameState,
} from '../src/sim/state';
import { VISITABLE } from '../src/sim/citizens';
import { upgradeGains } from '../src/ui/hud';
import { welcomeBackLines } from '../src/ui/play';
import { goalWaiting } from '../src/ui/guide';
import {
  anyOrderFillable, availableGoods, buyError, cartSpot, buyFromMerchant, canFill, discardOrder, fillOrder, makeOrder,
  madeRecently, merchantHere, merchantOffer, onWagon, orderSlotCount, sellToMerchant, valueOf,
} from '../src/sim/trade';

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
    expect(removeBuilding(state, cottage.id)).toBe(BUILDINGS.cottage.cost / 2);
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

  it('time away earns taxes only until the food runs out', () => {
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
    const short = fastForward(make(), 30 * 60);
    const long = fastForward(make(), 2 * 3600);
    expect(short.coins).toBeGreaterThan(0);
    expect(long.coins).toBe(short.coins);
    expect(long.hungry).toBe(true);
  });

  it('a player with nothing left is paid a small allowance, enough for a field and seeds', () => {
    const state = newGame(SEED);
    state.coins = 0;
    run(state, 10 * 60);
    expect(state.coins).toBe(ALLOWANCE_BELOW);
    expect(ALLOWANCE_BELOW).toBeGreaterThanOrEqual(BUILDINGS.field.cost + CROPS.wheat.cost);
    // It stops there: it is a safety net, not an income.
    run(state, 10 * 60);
    expect(state.coins).toBe(ALLOWANCE_BELOW);
  });

  it('clearing what grew wild pays nothing; clearing what was built pays half', () => {
    const state = newGame(SEED);
    const ownedOak = (s: GameState) => s.buildings.find((b) => b.kind === 'tree_oak' && !onWildLand(s, b))!;
    const wild = ownedOak(state);
    const coins = state.coins;
    expect(removeBuilding(state, wild.id)).toBe(0);
    expect(state.coins).toBe(coins);

    const planted = placeBuilding(state, 'tree_oak', ...spot(4, 0))!;
    expect(removeBuilding(state, planted.id)).toBe(Math.floor(BUILDINGS.tree_oak.cost / 2));

    // The difference survives a save.
    const other = ownedOak(state);
    const loaded = deserialize(JSON.parse(JSON.stringify(serialize(state, 1))))!;
    expect(removeBuilding(loaded, other.id)).toBe(0);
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
    expect(upgradeBuilding(state, cottage.id)).toBeNull();

    state.level = BUILDINGS.cottage_2.level;
    const price = upgradePrice('cottage')!;
    expect(price).toBe(BUILDINGS.cottage_2.cost - BUILDINGS.cottage.cost);
    const coins = state.coins;
    const rev = state.rev;
    expect(upgradeBuilding(state, cottage.id)).toBe(price);
    expect(state.coins).toBe(coins - price);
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
    state.coins = BUILDINGS.cottage.cost + upgradePrice('cottage')!;
    const cottage = placeBuilding(state, 'cottage', ...spot(4, 0))!;
    expect(upgradeBuilding(state, cottage.id)).not.toBeNull();
    expect(upgradeError(state, cottage)).toBe('coins');
    state.coins = 5000;
    // A home never needs stone: villagers' beds do not wait on the hills.
    expect(BUILDINGS.cottage_3.stone).toBeUndefined();
    expect(upgradeBuilding(state, cottage.id)).not.toBeNull();
    expect(cottage.kind).toBe('cottage_3');
    expect(upgradeError(state, cottage)).toBe('top');
    expect(upgradePrice('cottage_3')).toBeNull();

    const loaded = deserialize(JSON.parse(JSON.stringify(serialize(state, 1))))!;
    expect(loaded.byId.get(cottage.id)!.kind).toBe('cottage_3');
    expect(loaded.housing).toBe(BUILDINGS.cottage_3.housing);
    expect(loaded.stats.upgraded).toBe(2);

    expect(removeBuilding(state, cottage.id)).toBe(Math.floor(BUILDINGS.cottage_3.cost / 2));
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

  it('sells what does not fit in storage', () => {
    const state = newGame(SEED);
    const field = placeBuilding(state, 'field', ...spot(4, 0))!;
    plantCrop(state, field.id, 'wheat');
    run(state, CROPS.wheat.growTime + 1);
    state.food = BASE_STORAGE;
    const coins = state.coins;
    const result = harvestCrop(state, field.id)!;
    expect(state.food).toBe(BASE_STORAGE);
    // Only the food that did not fit is sold; the crop itself goes to the storehouse.
    expect(result.coins).toBe(Math.round(CROPS.wheat.food * SURPLUS_PRICE));
    expect(result.goods).toBe(CROPS.wheat.goods);
    expect(state.coins).toBe(coins + result.coins);
  });

  it('counts a windmill or barn built a moment before the harvest', () => {
    const state = newGame(SEED);
    state.coins = 5000;
    state.level = 5;
    const field = placeBuilding(state, 'field', ...spot(4, 0))!;
    plantCrop(state, field.id, 'wheat');
    run(state, 31);
    placeBuilding(state, 'windmill', ...spot(4, 3));
    // No simulation step in between: the bonus must already apply.
    const result = harvestCrop(state, field.id)!;
    expect(result.food).toBe(Math.round(CROPS.wheat.food * 1.25));

    const barn = placeBuilding(state, 'barn', ...spot(7, 0))!;
    expect(state.storage).toBe(BASE_STORAGE + BUILDINGS.barn.storage!);
    state.food = state.storage;
    const coins = state.coins;
    const refund = removeBuilding(state, barn.id)!;
    expect(state.storage).toBe(BASE_STORAGE);
    // What no longer fits is sold rather than left over the limit.
    expect(state.food).toBe(BASE_STORAGE);
    expect(state.coins).toBeGreaterThan(coins + refund);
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
      expect(def.produce!.food + def.produce!.goods * def.produce!.price).toBeGreaterThan(0);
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
    expect(result).toEqual({ kind: 'coop', food: produce.food, goods: produce.goods, coins: 0, xp: produce.xp });
    expect(state.food).toBe(food + produce.food);
    // Collecting pays in goods, not coins.
    expect(state.coins).toBe(coins);
    expect(state.goods[produce.good]).toBe(produce.goods);
    expect(state.xp).toBe(xp + produce.xp);
    expect(state.stats.collected).toBe(1);
    // The next batch starts at once.
    expect(produceReady(state, coop)).toBe(false);
    expect(collectProduce(state, coop.id)).toBeNull();
    run(state, produce.seconds + 0.5);
    expect(collectProduce(state, coop.id)).not.toBeNull();
    expect(state.stats.collected).toBe(2);
  });

  it('gives wool as goods only and ignores the windmill', () => {
    const state = farm();
    const pen = placeBuilding(state, 'sheep_pen', ...spot(4, 0))!;
    const cows = placeBuilding(state, 'cow_pen', ...spot(4, 4))!;
    placeBuilding(state, 'windmill', ...spot(8, 0));
    expect(state.harvestBonus).toBeGreaterThan(0);
    run(state, BUILDINGS.sheep_pen.produce!.seconds + 1);
    const food = state.food;
    expect(collectProduce(state, pen.id)!.food).toBe(0);
    expect(state.food).toBe(food);
    expect(collectProduce(state, cows.id)!.food).toBe(BUILDINGS.cow_pen.produce!.food);
  });

  it('sells what does not fit in storage', () => {
    const state = farm();
    const pen = placeBuilding(state, 'cow_pen', ...spot(4, 0))!;
    run(state, BUILDINGS.cow_pen.produce!.seconds + 1);
    state.food = state.storage - 5;
    const coins = state.coins;
    const result = collectProduce(state, pen.id)!;
    const produce = BUILDINGS.cow_pen.produce!;
    expect(state.food).toBe(state.storage);
    expect(result.coins).toBe(Math.round((produce.food - 5) * SURPLUS_PRICE));
    expect(state.coins).toBe(coins + result.coins);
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

  it('finishes a batch while the game is closed and counts the pens to collect', () => {
    const state = farm();
    const coop = placeBuilding(state, 'coop', ...spot(4, 0))!;
    placeBuilding(state, 'sheep_pen', ...spot(4, 3));
    run(state, 10);
    const summary = fastForward(state, BUILDINGS.coop.produce!.seconds);
    expect(produceReady(state, coop)).toBe(true);
    expect(summary.pens).toBe(1);
    const later = fastForward(state, 3600);
    expect(later.pens).toBe(2);
    // Still one batch each, however long it was.
    expect(collectProduce(state, coop.id)!.food).toBe(BUILDINGS.coop.produce!.food);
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

describe('time away', () => {
  it('ripens crops and pays taxes, up to the cap', () => {
    const state = newGame(SEED);
    placeBuilding(state, 'cottage', ...spot(4, 0));
    placeBuilding(state, 'well', ...spot(6, 1));
    const field = placeBuilding(state, 'field', ...spot(4, 3))!;
    run(state, 120);
    plantCrop(state, field.id, 'wheat');
    const before = state.time;
    const summary = fastForward(state, 10 * 3600);
    expect(summary.seconds).toBe(MAX_OFFLINE_SECONDS);
    expect(state.time - before).toBeCloseTo(MAX_OFFLINE_SECONDS, 3);
    expect(summary.ripe).toBe(1);
    expect(summary.coins).toBeGreaterThan(0);
    expect(state.food).toBeGreaterThanOrEqual(0);
  });

  it('keeps goals and level-ups to announce, drops comings and goings, and counts taxes apart from rewards', () => {
    const state = newGame(SEED);
    placeBuilding(state, 'cottage', ...spot(4, 0));
    placeBuilding(state, 'well', ...spot(6, 1));
    const field = placeBuilding(state, 'field', ...spot(4, 3))!;
    plantCrop(state, field.id, 'wheat');
    run(state, 31);
    harvestCrop(state, field.id);
    run(state, 1.1);
    // The next goal is "Welcome 4 villagers"; put the player just short of a level.
    expect(QUESTS[state.quest]!.text).toBe('Welcome 4 villagers');
    state.level = 2;
    state.xp = LEVEL_XP[2]! - 5;
    state.events.length = 0;
    const coins = state.coins;

    const summary = fastForward(state, 120);
    expect(summary.goals).toBeGreaterThanOrEqual(1);
    expect(summary.goalCoins).toBeGreaterThanOrEqual(80);
    expect(summary.levels).toBe(state.level - 2);
    expect(summary.levels).toBeGreaterThanOrEqual(1);
    expect(summary.coins).toBe(state.coins - coins - summary.goalCoins);
    expect(state.events.filter((e) => e.type === 'quest')).toHaveLength(summary.goals);
    expect(state.events.some((e) => e.type === 'levelup')).toBe(true);
    expect(state.events.some((e) => e.type === 'movein' || e.type === 'leave')).toBe(false);
  });

  it('treats a nonsense duration as no time at all', () => {
    const state = newGame(SEED);
    const summary = fastForward(state, Number.NaN);
    expect(summary.seconds).toBe(0);
    expect(state.time).toBe(0);
  });

  it('tracks the town hall allowance apart from taxes in AwaySummary and the welcome-back lines', () => {
    const state = newGame(SEED);
    state.coins = 5000;
    state.level = 5;
    state.food = 150;
    // A home with all other services, so hunger alone does not empty it.
    placeBuilding(state, 'cottage', ...spot(4, 0));
    placeBuilding(state, 'well', ...spot(6, 1));
    placeBuilding(state, 'market', ...spot(4, 3));
    placeBuilding(state, 'garden', ...spot(6, -2));
    run(state, 120);
    expect(state.population).toBeGreaterThan(0);

    // 0 coins and empty food store: villagers pay no taxes, only the allowance arrives.
    state.coins = 0;
    state.coinFrac = 0;
    state.food = 0;
    const summary = fastForward(state, 10 * 60);
    expect(summary.coins).toBe(0);
    expect(summary.allowance).toBe(ALLOWANCE_BELOW);
    expect(summary.hungry).toBe(true);
    expect(state.coins).toBe(ALLOWANCE_BELOW);

    const lines = welcomeBackLines(summary, state.level);
    expect(lines.some((l) => l.includes('in taxes'))).toBe(false);
    expect(lines.some((l) => l.includes(`+${ALLOWANCE_BELOW} coins from the town hall allowance`))).toBe(true);
    expect(lines.some((l) => l.includes('food store ran empty'))).toBe(true);

    // With fed villagers and 0 coins, taxes and allowance both contribute and sum to the coin gain.
    state.coins = 0;
    state.coinFrac = 0;
    state.food = 150;
    const before = state.coins;
    const mixed = fastForward(state, 10 * 60);
    expect(mixed.coins).toBeGreaterThan(0);
    expect(mixed.allowance).toBeGreaterThan(0);
    expect(mixed.coins + mixed.allowance + mixed.goalCoins).toBe(state.coins - before);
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
      wheat: number; carrot: number; pumpkin: number;
      coop: number; sheep: number; cow: number;
    };
  } {
    const state = newGame(SEED);
    state.level = 8;
    state.xp = 1350;
    state.coins = 25000;
    state.food = 180;
    state.goods.stone = 40;
    inEra(state, BUILDINGS.cottage_3.era);

    const c1 = placeBuilding(state, 'cottage', ...spot(4, 0))!;
    const c2 = placeBuilding(state, 'cottage', ...spot(4, -3))!;
    const c3 = placeBuilding(state, 'cottage', ...spot(4, 3))!;
    expect(upgradeBuilding(state, c2.id)).not.toBeNull();
    expect(upgradeBuilding(state, c3.id)).not.toBeNull();
    expect(upgradeBuilding(state, c3.id)).not.toBeNull();
    expect([c1.kind, c2.kind, c3.kind]).toEqual(['cottage', 'cottage_2', 'cottage_3']);

    placeBuilding(state, 'well', ...spot(6, 1));
    placeBuilding(state, 'market', ...spot(-3, 0));
    placeBuilding(state, 'garden', ...spot(6, -2));

    const wheat = placeBuilding(state, 'field', ...spot(-3, 3))!;
    const carrot = placeBuilding(state, 'field', ...spot(-3, -2))!;
    const pumpkin = placeBuilding(state, 'field', ...spot(0, 4))!;
    plantCrop(state, wheat.id, 'wheat');
    run(state, 15);
    plantCrop(state, carrot.id, 'carrot');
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

    // Trading: goods in store, one order thrown away (its slot waiting), and the merchant in the valley.
    state.goods.wheat = 12;
    state.goods.eggs = 3;
    state.goods.milk = 5;
    discardOrder(state, state.orders[0]!.order!.id);
    state.merchant.nextAt = state.time;
    run(state, 1.1);
    expect(merchantHere(state)).toBe(true);
    expect(state.orders[0]!.order).toBeNull();

    return {
      state,
      ids: {
        c1: c1.id, c2: c2.id, c3: c3.id,
        wheat: wheat.id, carrot: carrot.id, pumpkin: pumpkin.id,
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
      expect(loaded.byId.get(ids.carrot)!.crop).toEqual(state.byId.get(ids.carrot)!.crop);
      expect(loaded.byId.get(ids.pumpkin)!.crop).toEqual(state.byId.get(ids.pumpkin)!.crop);

      expect(loaded.byId.get(ids.coop)!.batchStart).toBe(state.byId.get(ids.coop)!.batchStart);
      expect(loaded.byId.get(ids.sheep)!.batchStart).toBe(state.byId.get(ids.sheep)!.batchStart);
      expect(loaded.byId.get(ids.cow)!.batchStart).toBe(state.byId.get(ids.cow)!.batchStart);
      expect(produceProgress(loaded, loaded.byId.get(ids.coop)!))
        .toBeCloseTo(produceProgress(state, state.byId.get(ids.coop)!), 6);

      expect(loaded.goods).toEqual(state.goods);
      expect(loaded.orders).toEqual(state.orders);
      expect(loaded.nextOrderId).toBe(state.nextOrderId);
      expect(loaded.merchant).toEqual(state.merchant);
      expect(loaded.goodsCapacity).toBe(state.goodsCapacity);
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
    expect(fastForward(state, 1).goalCoins).toBe(0);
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
    ['workshop', 'crafts', 360, 3], ['bakery', 'crafts', 480, 4], ['school', 'services', 900, 6],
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
      state.goods.wood = def.wood ?? 0;
      state.goods.stone = def.stone ?? 0;
      state.goods.planks = def.planks ?? 0;
      expect(placeBuilding(state, kind, ...spot(5, 0)), kind).not.toBeNull();
      expect(state.coins).toBe(0);
    }
  });

  it('gives work at the workshop, bakery and school', () => {
    const state = newGame(SEED);
    state.level = 6;
    state.coins = 10_000;
    inEra(state, BUILDINGS.school.era);
    recompute(state);
    const before = state.jobs;
    state.goods.wood = 8;
    state.goods.stone = 6;
    placeBuilding(state, 'workshop', ...spot(5, 0));
    fastForward(state, BUILDINGS.workshop.buildSeconds!);
    expect(state.jobs).toBe(before + 4);
    placeBuilding(state, 'bakery', ...spot(5, 3));
    fastForward(state, BUILDINGS.bakery.buildSeconds!);
    expect(state.jobs).toBe(before + 10);
    placeBuilding(state, 'school', ...spot(-4, 0));
    expect(state.jobs).toBe(before + 16);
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
  it('picks a home, tree or rock model per tile, the same every time', () => {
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

  it('keeps the veranda on the same plots when homes grow and materials change', () => {
    for (let x = 0; x < MAP_W; x++) {
      const house = modelFor('cottage_2', x, 6, SEED);
      const grand = modelFor('cottage_3', x, 6, SEED);
      expect(house === 'cottage_2_veranda').toBe(grand === 'cottage_3_veranda');
      for (const model of [house, grand]) {
        expect(modelsFor(model, 0)).toEqual([model]);
        expect(modelsFor(model, 4)).toEqual([`${model}_brick`, `${model}_stone`, `${model}_timber`, model]);
      }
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
  it('names one unit of every good in the singular', () => {
    expect(GOOD_INFO.potato.one).toBe('Potato');
    expect(GOOD_INFO.strawberry.one).toBe('Strawberry');
    expect(GOOD_INFO.eggs.one).toBe('Egg');
    for (const g of GOODS) {
      expect(g.one, g.kind).toBeTruthy();
      expect(g.one.toLowerCase(), g.kind).not.toMatch(/(ies|oes|s)$/);
    }
  });

  /** A village with goods to trade in and plenty of coins, past the first second so the board is full. */
  function market(level = 3): GameState {
    const state = newGame(SEED);
    state.coins = 100000;
    state.level = level;
    run(state, 1.1);
    return state;
  }

  /** Puts an order on the board in slot 0 that asks for exactly these goods. */
  function setOrder(state: GameState, items: { good: GoodKind; count: number }[], coins = 100): number {
    const id = state.nextOrderId++;
    state.orders[0] = { order: { id, items, coins, xp: 10 }, readyAt: 0 };
    return id;
  }

  it('knows every crop and every animal product as a good, with a base price', () => {
    const kinds = GOODS.map((g) => g.kind);
    for (const crop of Object.keys(CROPS)) expect(kinds).toContain(crop);
    for (const def of Object.values(BUILDINGS)) if (def.produce) expect(kinds).toContain(def.produce.good);
    expect(new Set(kinds).size).toBe(kinds.length);
    for (const g of GOODS) {
      expect(g.price).toBeGreaterThan(0);
      expect(Number.isInteger(g.price)).toBe(true);
      expect(g.batch).toBeGreaterThan(0);
    }
  });

  it('prices goods so a harvest sold at base pays what a harvest used to', () => {
    // What each harvest or collection paid in coins before trading.
    const before: Record<string, number> = { wheat: 8, carrot: 18, corn: 42, pumpkin: 130, eggs: 12, wool: 85, milk: 45 };
    // Crops added since trading came in have no "before".
    for (const g of GOODS) {
      if (before[g.kind] === undefined) continue;
      expect(Math.abs(g.batch * g.price - before[g.kind]!) / before[g.kind]!).toBeLessThan(0.05);
    }
  });

  it('puts a harvest into the storehouse and pays no coins for it', () => {
    const state = newGame(SEED);
    const field = placeBuilding(state, 'field', ...spot(4, 0))!;
    plantCrop(state, field.id, 'wheat');
    run(state, CROPS.wheat.growTime + 1);
    const coins = state.coins;
    const food = state.food;
    const result = harvestCrop(state, field.id)!;
    expect(result.goods).toBe(CROPS.wheat.goods);
    expect(result.coins).toBe(0);
    expect(state.goods.wheat).toBe(CROPS.wheat.goods);
    expect(state.coins).toBe(coins);
    expect(state.food).toBe(food + CROPS.wheat.food);
    expect(goodsStored(state)).toBe(CROPS.wheat.goods);
  });

  it('holds 60 of each good, 60 more per barn, and sells what does not fit at base price', () => {
    const state = market();
    expect(state.goodsCapacity).toBe(BASE_GOODS_STORAGE);
    state.goods.carrot = BASE_GOODS_STORAGE;
    expect(storeGoods(state, 'wood', 3)).toEqual({ stored: 3, coins: 0 });
    state.goods.wheat = BASE_GOODS_STORAGE - 2;
    const coins = state.coins;
    const { stored, coins: paid } = storeGoods(state, 'wheat', 5);
    expect(stored).toBe(2);
    expect(paid).toBe(3 * GOOD_INFO.wheat.price);
    expect(state.coins).toBe(coins + paid);
    expect(state.goods.wheat).toBe(BASE_GOODS_STORAGE);

    const barn = placeBuilding(state, 'barn', ...spot(4, 0))!;
    expect(state.goodsCapacity).toBe(BASE_GOODS_STORAGE + BUILDINGS.barn.goodsStorage!);
    state.goods.corn = state.goodsCapacity;
    expect(deserialize(serialize(state, Date.now()), true)!.goods).toEqual(state.goods);
    // Clearing the barn sells what no longer fits, at base price.
    const beforeClear = state.coins;
    const refund = removeBuilding(state, barn.id)!;
    expect(state.goods.wheat).toBe(BASE_GOODS_STORAGE);
    expect(state.goods.carrot).toBe(BASE_GOODS_STORAGE);
    expect(state.goods.corn).toBe(BASE_GOODS_STORAGE);
    expect(state.goods.wood).toBe(3);
    expect(state.coins).toBe(beforeClear + refund + BUILDINGS.barn.goodsStorage! * GOOD_INFO.corn.price);
  });

  it('sells goods from the storehouse at base price, one or all', () => {
    const state = market();
    state.goods.carrot = 7;
    const coins = state.coins;
    expect(sellGoods(state, 'carrot', 1)).toBe(GOOD_INFO.carrot.price);
    expect(sellGoods(state, 'carrot', 100)).toBe(6 * GOOD_INFO.carrot.price);
    expect(state.goods.carrot).toBe(0);
    expect(sellGoods(state, 'carrot', 1)).toBe(0);
    expect(state.coins).toBe(coins + 7 * GOOD_INFO.carrot.price);
  });

  it('fills the board with orders for goods the player can make, worth a premium', () => {
    for (const level of [1, 3, 5, 8]) {
      const state = market(level);
      if (level >= 2) placeBuilding(state, 'coop', ...spot(4, 0));
      run(state, 1.1);
      expect(state.orders).toHaveLength(orderSlotCount(level));
      expect(orderSlotCount(level)).toBe(level >= 5 ? 4 : 3);
      const allowed = new Set(availableGoods(state).map((g) => g.kind));
      for (let i = 0; i < 40; i++) {
        const order = makeOrder(state);
        expect(order.items.length).toBeGreaterThanOrEqual(1);
        expect(order.items.length).toBeLessThanOrEqual(Math.min(3, allowed.size));
        expect(new Set(order.items.map((it) => it.good)).size).toBe(order.items.length);
        let units = 0;
        for (const item of order.items) {
          expect(allowed.has(item.good)).toBe(true);
          expect(item.count).toBeGreaterThan(0);
          units += item.count;
        }
        expect(units).toBeLessThanOrEqual(state.goodsCapacity * ORDER_MAX_SHARE);
        const value = valueOf(order.items);
        expect(order.coins).toBeGreaterThanOrEqual(Math.floor(value * ORDER_PREMIUM_MIN));
        expect(order.coins).toBeLessThanOrEqual(Math.ceil(value * ORDER_PREMIUM_MAX));
        expect(order.xp).toBeGreaterThan(0);
      }
    }
    // Eggs only once there is a coop.
    const plain = market(8);
    expect(availableGoods(plain).some((g) => g.kind === 'eggs')).toBe(false);
    expect(availableGoods(market(1)).map((g) => g.kind)).toEqual(['wheat']);
  });

  it('draws most of what an order asks for from goods the farm made lately', () => {
    // Level 8: eight crops to choose from, of which the farm grows only corn and pumpkins.
    const state = market(8);
    const field = placeBuilding(state, 'field', ...spot(4, 3))!;
    for (const crop of ['corn', 'pumpkin'] as const) {
      plantCrop(state, field.id, crop);
      state.time += CROPS[crop].growTime;
      expect(harvestCrop(state, field.id)).not.toBeNull();
    }
    expect(Object.keys(state.produced).sort()).toEqual(['corn', 'pumpkin']);
    expect(state.produced.pumpkin).toBe(state.time);
    expect(madeRecently(state, 'corn')).toBe(true);
    expect(madeRecently(state, 'wheat')).toBe(false);
    const pool = availableGoods(state).length;
    let kinds = 0;
    let fromFarm = 0;
    for (let i = 0; i < 2000; i++) {
      const order = makeOrder(state);
      // Every order still asks for something the farm makes, unless the dice said otherwise twice.
      for (const item of order.items) {
        kinds++;
        if (item.good === 'corn' || item.good === 'pumpkin') fromFarm++;
      }
    }
    // Without the record, two goods out of eight would be about a quarter of the kinds asked for.
    const share = fromFarm / kinds;
    expect(share).toBeGreaterThan(0.55);
    expect(share).toBeLessThan(0.85);
    expect(share).toBeGreaterThan(2 / pool + 0.2);
    // Still a nudge towards crops never grown.
    const asked = new Set<string>();
    for (let i = 0; i < 300; i++) for (const item of makeOrder(state).items) asked.add(item.good);
    expect(asked.size).toBe(pool);
  });

  it('forgets what was made once it is older than the window, and asks for anything', () => {
    const state = market(8);
    const field = placeBuilding(state, 'field', ...spot(4, 3))!;
    plantCrop(state, field.id, 'corn');
    state.time += CROPS.corn.growTime;
    harvestCrop(state, field.id);
    state.time += RECENT_GOODS_SECONDS + 1;
    expect(madeRecently(state, 'corn')).toBe(false);
    let corn = 0;
    let kinds = 0;
    for (let i = 0; i < 2000; i++) {
      for (const item of makeOrder(state).items) {
        kinds++;
        if (item.good === 'corn') corn++;
      }
    }
    expect(corn / kinds).toBeLessThan(0.2);
  });

  it('counts eggs, wool and milk collected from pens as made', () => {
    const state = market(6);
    const coop = placeBuilding(state, 'coop', ...spot(4, 0))!;
    state.time += BUILDINGS.coop.produce!.seconds;
    expect(collectProduce(state, coop.id)).not.toBeNull();
    expect(madeRecently(state, 'eggs')).toBe(true);
    expect(ORDER_RECENT_SHARE).toBeGreaterThan(0.5);
  });

  it('keeps the record of recent goods in the save, and old saves start without one', () => {
    const state = market(8);
    const field = placeBuilding(state, 'field', ...spot(4, 3))!;
    plantCrop(state, field.id, 'carrot');
    state.time += CROPS.carrot.growTime;
    harvestCrop(state, field.id);
    // A good made long ago is left out of the save.
    state.produced.wheat = state.time - RECENT_GOODS_SECONDS - 10;
    const saved = JSON.parse(JSON.stringify(serialize(state, 1)));
    expect(saved.pr).toEqual({ carrot: state.time });
    const loaded = deserialize(saved)!;
    expect(loaded.produced).toEqual({ carrot: state.time });
    // The same orders follow from the same save.
    expect(makeOrder(loaded)).toEqual(makeOrder(state));

    delete saved.pr;
    expect(deserialize(saved)!.produced).toEqual({});
    // Broken values are refused; goods no longer in the game are dropped, except by backup codes.
    expect(deserialize({ ...saved, pr: { carrot: -1 } })).toBeNull();
    expect(deserialize({ ...saved, pr: [1] })).toBeNull();
    expect(deserialize({ ...saved, pr: { turnip: 5 } })!.produced).toEqual({});
    // A time in the future is brought back to now.
    expect(deserialize({ ...saved, pr: { carrot: state.time + 999 } })!.produced.carrot).toBe(state.time);
  });

  it('draws the same orders for the same save', () => {
    const a = market(6);
    const b = deserialize(JSON.parse(JSON.stringify(serialize(a, 1))))!;
    expect(b.orders).toEqual(a.orders);
    for (const s of [a, b]) {
      discardOrder(s, s.orders[1]!.order!.id);
      s.goods.wheat = 50;
      run(s, ORDER_DISCARD_SECONDS + 1);
    }
    expect(b.orders).toEqual(a.orders);
    expect(b.orders[1]!.order).not.toBeNull();
    // A different village gets different orders.
    const c = newGame(SEED + 1);
    c.level = 6;
    run(c, 1.1);
    expect(c.orders.map((o) => o.order!.items)).not.toEqual(a.orders.map((o) => o.order!.items));
  });

  it('fills only the order it names, once, taking the goods and paying coins and experience', () => {
    const state = market();
    const id = setOrder(state, [{ good: 'wheat', count: 8 }, { good: 'carrot', count: 3 }], 77);
    state.goods.wheat = 8;
    state.goods.carrot = 2;
    expect(canFill(state, state.orders[0]!.order!)).toBe(false);
    expect(fillOrder(state, id)).toBeNull();
    state.goods.carrot = 5;
    expect(anyOrderFillable(state)).toBe(true);
    const coins = state.coins;
    const xp = state.xp;
    const other = state.orders.slice(1).map((s) => s.order);
    expect(fillOrder(state, id)!.id).toBe(id);
    expect(state.coins).toBe(coins + 77);
    expect(state.xp).toBe(xp + 10);
    expect(state.goods.wheat).toBe(0);
    expect(state.goods.carrot).toBe(2);
    expect(state.stats.filled).toBe(1);
    expect(state.orders.slice(1).map((s) => s.order)).toEqual(other);
    // A second tap on the same button finds nothing to fill.
    expect(fillOrder(state, id)).toBeNull();
    expect(state.coins).toBe(coins + 77);
    expect(state.stats.filled).toBe(1);
  });

  it(`refills a filled slot after ${ORDER_REFILL_SECONDS} seconds and a thrown-away one after ${ORDER_DISCARD_SECONDS} seconds`, () => {
    const state = market();
    const id = setOrder(state, [{ good: 'wheat', count: 4 }]);
    state.goods.wheat = 4;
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
    const want = state.merchant.want!;
    expect(availableGoods(state).map((g) => g.kind)).toContain(want);
    expect(state.merchant.wantPrice).toBe(Math.round(GOOD_INFO[want].price * MERCHANT_BUY_PREMIUM));
    expect(state.merchant.wantLeft).toBeGreaterThan(0);

    state.events.length = 0;
    run(state, MERCHANT_STAY);
    expect(merchantHere(state)).toBe(false);
    expect(state.events).toContainEqual({ type: 'merchant', arrived: false });
    expect(state.merchant.want).toBeNull();
  });

  it('lets the player sell the merchant what he wants, up to his limit, at his price', () => {
    const state = market();
    state.merchant.nextAt = state.time;
    run(state, 1.1);
    const m = state.merchant;
    const want = m.want!;
    state.goods[want] = m.wantLeft + 5;
    const limit = m.wantLeft;
    const coins = state.coins;
    expect(sellToMerchant(state, 2)).toBe(2 * m.wantPrice);
    expect(sellToMerchant(state, 1000)).toBe((limit - 2) * m.wantPrice);
    expect(m.wantLeft).toBe(0);
    expect(state.goods[want]).toBe(5);
    expect(sellToMerchant(state, 1)).toBe(0);
    expect(state.coins).toBe(coins + limit * m.wantPrice);
    expect(state.stats.traded).toBe(2);
    // Gone, he buys nothing.
    run(state, MERCHANT_STAY + 1);
    expect(sellToMerchant(state, 1)).toBe(0);
  });

  it('sells the goods missing from a nearly complete order, once a visit', () => {
    const state = market();
    for (const slot of state.orders) {
      slot.order = null;
      slot.readyAt = Infinity;
    }
    const id = setOrder(state, [{ good: 'wheat', count: 10 }, { good: 'carrot', count: 6 }], 150);
    state.goods.wheat = 10;
    state.goods.carrot = 2;
    expect(merchantOffer(state)).toBeNull();
    state.merchant.nextAt = state.time;
    run(state, 1.1);
    const offer = merchantOffer(state)!;
    expect(offer.orderId).toBe(id);
    expect(offer.items).toEqual([{ good: 'carrot', count: 4 }]);
    expect(offer.price).toBe(Math.ceil(4 * GOOD_INFO.carrot.price * MERCHANT_SELL_PREMIUM));
    // Not for an order that was barely started.
    state.goods.wheat = 0;
    state.goods.carrot = 0;
    expect(merchantOffer(state)).toBeNull();
    state.goods.wheat = 10;
    state.goods.carrot = 2;

    expect(buyError(state, id + 99)).toBe('gone');
    const coins = state.coins;
    expect(buyFromMerchant(state, id)).toBe(offer.price);
    expect(state.coins).toBe(coins - offer.price);
    expect(state.goods.carrot).toBe(6);
    expect(canFill(state, state.orders[0]!.order!)).toBe(true);
    expect(state.stats.traded).toBe(1);
    // One bundle a visit: a second tap buys nothing.
    expect(buyFromMerchant(state, id)).toBeNull();
    expect(state.coins).toBe(coins - offer.price);

    // He will not sell what the player cannot pay for or has no room for.
    const poor = market();
    for (const slot of poor.orders) {
      slot.order = null;
      slot.readyAt = Infinity;
    }
    const pid = setOrder(poor, [{ good: 'wheat', count: 10 }, { good: 'carrot', count: 6 }]);
    poor.goods.wheat = 10;
    poor.goods.carrot = 2;
    poor.merchant.nextAt = poor.time;
    run(poor, 1.1);
    poor.coins = 1;
    expect(buyError(poor, pid)).toBe('coins');
    poor.coins = 100000;
    poor.goods.corn = poor.goodsCapacity;
    expect(buyError(poor, pid)).toBeNull();
    poor.goods.carrot = poor.goodsCapacity - 1;
    poor.orders[0]!.order!.items[1]!.count = poor.goodsCapacity + 1;
    expect(buyError(poor, pid)).toBe('space');
  });

  it('keeps the board and the merchant going while the game is closed', () => {
    const state = market();
    for (const slot of state.orders) {
      slot.order = null;
      slot.readyAt = state.time + 60;
    }
    state.merchant.nextAt = state.time + 600;
    const summary = fastForward(state, 3600);
    expect(state.orders.every((s) => s.order)).toBe(true);
    expect(summary.orders).toBe(3);
    // He came and went; it is in the summary, not in the announcements.
    expect(summary.merchant).toBe('came');
    expect(state.events.some((e) => e.type === 'merchant')).toBe(false);
    state.merchant.nextAt = state.time + 600;
    expect(fastForward(state, 1200).merchant).toBe('here');
    expect(fastForward(state, 10).merchant).toBe('here');
  });

  it('does not report merchant "came" when he was already here and only left', () => {
    const state = newGame(42); state.time = 1000;
    state.merchant = { nextAt: 15000, leavesAt: 1600, want: 'wheat', wantLeft: 10, wantPrice: 5, sold: false };
    const summary = fastForward(state, 1200);
    expect(state.merchant.leavesAt).toBe(0);
    expect(summary.merchant).toBeNull();
    // The player saw him: that he moved on is announced.
    expect(state.events.filter((e) => e.type === 'merchant')).toEqual([{ type: 'merchant', arrived: false }]);
  });

  it('announces a merchant who arrived during a short time away', () => {
    const state = newGame(42); state.time = 1000;
    state.events.length = 0;
    state.merchant = { nextAt: 1030, leavesAt: 0, want: null, wantLeft: 0, wantPrice: 0, sold: false };
    const summary = fastForward(state, 60);
    expect(summary.merchant).toBe('here');
    // Kept for the toast, as no welcome-back sheet shows after a minute away.
    expect(state.events.filter((e) => e.type === 'merchant')).toEqual([{ type: 'merchant', arrived: true }]);
  });

  it('saves and loads the storehouse, the board with its timers, and the merchant', () => {
    const state = market(6);
    state.goods.corn = 9;
    state.goods.pumpkin = 2;
    discardOrder(state, state.orders[2]!.order!.id);
    state.merchant.nextAt = state.time;
    run(state, 1.1);
    state.goods[state.merchant.want!] = 3;
    sellToMerchant(state, 1);
    const loaded = deserialize(JSON.parse(JSON.stringify(serialize(state, 1))))!;
    expect(loaded.goods).toEqual(state.goods);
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

  it('starts a save from before trading with an empty storehouse and fresh orders', () => {
    const old = {
      v: 1, seed: SEED, rng: 77, time: 500, coins: 900, food: 40, xp: 30, level: 2, nextId: 400, quest: 3, q: 'plant',
      stats: { planted: 2, harvested: 1, built: 3, upgraded: 0, collected: 0 }, savedAt: 1000,
      b: [[1, 'townhall', TOWNHALL_X, TOWNHALL_Y, 0, 50, 0, 0]],
    };
    for (const strict of [false, true]) {
      const loaded = deserialize(JSON.parse(JSON.stringify(old)), strict)!;
      expect(loaded).not.toBeNull();
      expect(goodsStored(loaded)).toBe(0);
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
    saved.g = { wheat: 4, gold: 9 };
    saved.o[0] = [0, [99, 50, 5, ['gold', 3]]];
    const loaded = deserialize(saved)!;
    expect(loaded.goods.wheat).toBe(4);
    expect(loaded.orders[0]!.order).toBeNull();
    expect(loaded.nextOrderId).toBeGreaterThan(99);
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
    const id = setOrder(state, [{ good: 'wheat', count: 1 }]);
    state.goods.wheat = 1;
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
    expect(fastForward(state, 2).goalCoins).toBe(0);
    expect(QUESTS[state.quest]!.id).toBe('pop8');

    // A village that had finished every goal before trading moves on to the goals added since:
    // the outer regions, then the merchant.
    const finished = make('done', older);
    expect(QUESTS[finished.quest]!.id).toBe('wilds');
    expect(fastForward(finished, 2).goalCoins).toBe(0);
    // One that finished every goal with trading goes on to the last era's goal, which came after.
    expect(QUESTS[make('done', { ...older, filled: 30, traded: 1 }).quest]!.id).toBe('city');
  });
});

describe('improving the town hall, the market and the tavern', () => {
  it('says what every improvement adds, the well, the barn and the coop included', () => {
    // Homes say it on their button instead (the beds).
    for (const def of Object.values(BUILDINGS)) {
      if (def.upgradeTo && !def.housing) expect(upgradeGains(def, BUILDINGS[def.upgradeTo]), def.kind).not.toBe('');
    }
    expect(upgradeGains(BUILDINGS.well, BUILDINGS.well_2)).toContain(`water within ${BUILDINGS.well_2.waterRadius} tiles`);
    expect(upgradeGains(BUILDINGS.barn, BUILDINGS.barn_2)).toContain(`🍞 +300 food storage`);
    expect(upgradeGains(BUILDINGS.barn, BUILDINGS.barn_2)).toContain(`📦 +80 per good`);
    const hens = BUILDINGS.coop_2.produce!;
    expect(upgradeGains(BUILDINGS.coop, BUILDINGS.coop_2)).toContain(`${hens.count} chickens`);
    expect(upgradeGains(BUILDINGS.coop, BUILDINGS.coop_2)).toContain(`+${hens.goods} ${hens.emoji} +${hens.food} 🍞 a batch`);
  });

  /** Every kind with something to become, and what it becomes. */
  const chains = (Object.keys(BUILDINGS) as BuildingKind[]).filter((k) => BUILDINGS[k].upgradeTo);

  /** A village at `level` with coins to spare and nothing living in it yet. */
  function rich(level: number): GameState {
    const state = newGame(SEED);
    state.level = level;
    state.coins = 100_000;
    state.goods.stone = 100;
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
      expect(upgradePrice(from), from).toBe(price);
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
      state.population = 1000;
      state.happiness = 100;
    };
    for (const kind of ['market_2', 'tavern', 'school', 'quarry', 'clock_tower', 'caravan_stop'] as BuildingKind[]) {
      insertBuilding(state, kind, 2 + 4 * ['market_2', 'tavern', 'school', 'quarry', 'clock_tower', 'caravan_stop'].indexOf(kind), 60);
    }
    recompute(state);
    const jobs = state.jobs;

    expect(upgradeError(state, hall)).toBe('level');
    state.level = 4;
    expect(upgradeError(state, hall)).toBe('needs');
    ready();
    const coins = state.coins;
    expect(upgradeBuilding(state, hall.id)).toBe(700);
    expect(state.coins).toBe(coins - 700);
    expect(state.events).toContainEqual({ type: 'era', era: 1 });
    expect(hall.kind).toBe('townhall_2');
    expect(townHall(state)).toBe(hall);
    expect(state.jobs).toBe(jobs + 2);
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
    expect(upgradeBuilding(state, hall.id)).toBe(2000);
    expect(hall.kind).toBe('townhall_3');
    state.level = 8;
    ready();
    // The Guildhall and the City Hall take stone from the hills too.
    expect(upgradeError(state, hall)).toBe('stone');
    state.goods.stone = BUILDINGS.townhall_4.stone!;
    expect(upgradeBuilding(state, hall.id)).toBe(5000);
    expect(state.goods.stone).toBe(0);
    state.level = 10;
    ready();
    state.goods.stone = BUILDINGS.townhall_5.stone!;
    expect(upgradeBuilding(state, hall.id)).toBe(10000);
    expect(hall.kind).toBe('townhall_5');
    expect(state.era).toBe(ERAS.length - 1);
    expect(state.jobs).toBe(jobs + 8);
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

    expect(upgradeBuilding(state, market.id)).toBe(600);
    // The inn is built with stone from the hills.
    expect(upgradeError(state, tavern)).toBe('stone');
    state.goods.stone = BUILDINGS.tavern_2.stone!;
    expect(upgradeBuilding(state, tavern.id)).toBe(900);
    recompute(state);
    expect(market.kind).toBe('market_2');
    expect(tavern.kind).toBe('tavern_2');
    expect(home.needs.market).toBe(1);
    expect(cosy.needs.beauty).toBeCloseTo(8 / 8);
    expect(state.jobs).toBe(jobs + 2 + 1);
    // Cleared, it gives back half of all it cost.
    const coins = state.coins;
    expect(removeBuilding(state, market.id)).toBe(Math.floor((250 + 600) / 2));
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
    upgradeBuilding(state, market.id);
    recompute(state);
    expect(state.places).toContain(hall.id);
    expect(state.places).toContain(market.id);
  });

  it('saves and loads an improved town hall, market and inn, also from a backup code', async () => {
    const state = rich(10);
    const market = placeBuilding(state, 'market', ...spot(4, 3))!;
    const tavern = placeBuilding(state, 'tavern', ...spot(-3, 0))!;
    inEra(state, 2);
    for (const b of [market, tavern]) expect(upgradeBuilding(state, b.id)).not.toBeNull();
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
      state.goods.wood = def.wood ?? 0;
      state.goods.stone = def.stone ?? 0;
      state.goods.planks = def.planks ?? 0;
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
    if (wildTree) expect(removeBuilding(state, wildTree.id)).toBe(0);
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

  it('can buy every plot on the map, one beside another', () => {
    const state = rich();
    let bought = 0;
    for (let round = 0; round < PLOT_COUNT; round++) {
      for (let p = 0; p < PLOT_COUNT; p++) if (buyPlot(state, p) !== null) bought++;
    }
    expect(bought).toBe(PLOT_COUNT - 4);
    expect(plotsOwned(state)).toBe(PLOT_COUNT);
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
      expect(fastForward(loaded, 1).goalCoins).toBe(0);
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
    expect(fastForward(done, 5).goalCoins).toBe(0);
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
    expect(refundOf(state, oldTree)).toBe(0);
    expect(refundOf(state, cottage)).toBe(Math.floor(BUILDINGS.cottage.cost / 2));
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
      expect(refundOf(state, b)).toBe(0);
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

describe('round six crops', () => {
  const NEW: [string, number, number][] = [['potato', 2, 120], ['strawberry', 3, 240], ['cabbage', 4, 600], ['sunflower', 6, 1200]];

  it('unlock at their levels and grow in their time', () => {
    for (const [kind, level, grow] of NEW) {
      const def = CROPS[kind as keyof typeof CROPS];
      expect([def.level, def.growTime], kind).toEqual([level, grow]);
    }
  });

  it('are goods of their own in the storehouse, asked for once they are unlocked', () => {
    for (const [kind, level] of NEW) {
      const good = GOOD_INFO[kind as GoodKind];
      const crop = CROPS[kind as keyof typeof CROPS];
      expect([good.price, good.batch, good.level], kind).toEqual([crop.price, crop.goods, level]);
      const state = newGame(SEED);
      state.level = level - 1;
      expect(availableGoods(state).some((g) => g.kind === kind), kind).toBe(false);
      state.level = level;
      expect(availableGoods(state).some((g) => g.kind === kind), kind).toBe(true);
    }
    // One entry per good, crops and animal products alike.
    expect(new Set(GOODS.map((g) => g.kind)).size).toBe(GOODS.length);
  });

  it('are planted, grown and harvested like any crop', () => {
    for (const [kind, level, grow] of NEW) {
      const state = newGame(SEED);
      state.level = level;
      state.coins = 1000;
      const field = placeBuilding(state, 'field', ...spot(5, 0))!;
      expect(plantCrop(state, field.id, kind as keyof typeof CROPS), kind).toBe(true);
      expect(state.coins).toBe(1000 - BUILDINGS.field.cost - CROPS[kind as keyof typeof CROPS].cost);
      state.time += grow - 1;
      expect(cropStage(state, field)).toBe(2);
      state.time += 1;
      const result = harvestCrop(state, field.id)!;
      expect(result.crop).toBe(kind);
      expect(state.goods[kind as GoodKind]).toBe(CROPS[kind as keyof typeof CROPS].goods);
    }
  });

  it('give each a place: none is worse than another crop both per second and per harvest', () => {
    // A player looking in all the time earns per second, one away for hours earns per harvest.
    const measures = (c: (typeof CROPS)[keyof typeof CROPS]): number[] => {
      const net = c.goods * c.price - c.cost;
      return [net, c.food, c.xp, net + c.food * SURPLUS_PRICE];
    };
    const all = Object.values(CROPS);
    for (const c of all) {
      for (const o of all) {
        if (o === c) continue;
        const ends: [number, number][] = [];
        measures(c).forEach((v, i) => {
          const w = measures(o)[i]!;
          ends.push([v / c.growTime, w / o.growTime], [v, w]);
        });
        const worse = ends.every(([v, w]) => w >= v) && ends.some(([v, w]) => w > v);
        expect(worse, `${c.kind} is never better than ${o.kind}`).toBe(false);
      }
    }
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
      expect(upgradePrice(from), from).toBe(price);
      expect(BASE_KIND[to]).toBe(from);
      expect(VISITABLE.has(to), to).toBe(true);
    }
  });

  it('gives a big barn more room for food and goods', () => {
    const state = valley(5);
    inEra(state, BUILDINGS.barn_2.era);
    const barn = placeBuilding(state, 'barn', 4, 4)!;
    const [food, goods] = [state.storage, state.goodsCapacity];
    expect(upgradeError(state, barn)).toBe('planks');
    state.goods.planks = BUILDINGS.barn_2.planks!;
    expect(upgradeBuilding(state, barn.id)).toBe(450);
    expect(state.goods.planks).toBe(0);
    expect(barn.kind).toBe('barn_2');
    expect(state.storage).toBe(food + 300);
    expect(state.goodsCapacity).toBe(goods + 80);
    expect(state.stats.upgraded).toBe(0);
  });

  it('gives a hen house more hens and a bigger batch of the same eggs', () => {
    const state = valley(4);
    const coop = placeBuilding(state, 'coop', 4, 4)!;
    expect(upgradeBuilding(state, coop.id)).toBe(260);
    expect(coop.kind).toBe('coop_2');
    const produce = BUILDINGS.coop_2.produce!;
    expect(produce.count).toBeGreaterThan(BUILDINGS.coop.produce!.count);
    expect(produce.goods).toBeGreaterThan(BUILDINGS.coop.produce!.goods);
    expect(produce.good).toBe('eggs');
    expect(produce.price).toBe(GOOD_INFO.eggs.price);
    expect(GOODS.filter((g) => g.kind === 'eggs')).toHaveLength(1);
    state.time += produce.seconds;
    const result = collectProduce(state, coop.id)!;
    expect(result.goods).toBe(produce.goods);
    expect(state.goods.eggs).toBe(produce.goods);
    // Still counts for the goal that asks for a coop, and its eggs can be asked for.
    expect(availableGoods(state).some((g) => g.kind === 'eggs')).toBe(true);
  });

  it('gives a well house a wider reach', () => {
    const state = valley(4);
    const well = placeBuilding(state, 'well', 4, 4)!;
    // A cottage whose centre is 8 tiles from the well's: beyond 6, within 9.
    const home = insertBuilding(state, 'cottage', 4 + 7.5 - 1 + 0.5, 4);
    recompute(state);
    expect(home.needs.water).toBe(0);
    upgradeBuilding(state, well.id);
    recompute(state);
    expect(well.kind).toBe('well_2');
    expect(home.needs.water).toBe(1);
  });

  it('gives more work at an improved bakery and workshop', () => {
    const state = valley(7);
    inEra(state, BUILDINGS.bakery_2.era);
    state.goods.wood = 8;
    state.goods.stone = 6;
    state.goods.planks = 10;
    const bakery = placeBuilding(state, 'bakery', 4, 4)!;
    const workshop = placeBuilding(state, 'workshop', 8, 4)!;
    fastForward(state, BUILDINGS.bakery.buildSeconds!);
    const jobs = state.jobs;
    upgradeBuilding(state, bakery.id);
    upgradeBuilding(state, workshop.id);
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

  it('puts about half the villagers of such a home in its hat, the same ones every time', () => {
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
    expect(CITIZEN_HEADS).toEqual(expect.arrayContaining(['citizen_head_4', 'citizen_head_5', 'citizen_head_elder']));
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
