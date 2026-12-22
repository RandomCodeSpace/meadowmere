// The rules pass: being away gently, the merchant's pacing, a niche for every
// decoration, and the outer ring's land prices.

import { describe, expect, it } from 'vitest';
import {
  BEAUTY_TARGET, BUILDINGS, CROPS, EAT_SECONDS, LAND_LEVEL_FIRST, LARDER_LOW_SECONDS, LEAVE_HAPPINESS, MAX_LEVEL,
  PLOT_COUNT, RING_PRICE_BASE, RING_PRICE_STEP, START_PLOT_X, START_PLOT_Y, TICK,
} from '../src/sim/defs';
import { comfortNow, doorstep, fastForward, recompute, step } from '../src/sim/sim';
import {
  TOWNHALL_X, TOWNHALL_Y, buyPlot, collectProduce, cropStage, emptyState, goodsStored, insertBuilding, isRingPlot, landError, landPrice,
  newGame, placeBuilding, plotIndex, plotLevel, plotPrice, plotsBought, refreshCapacity, ringPlotsBought, ringPriceFor, townHall, villagersBringIn,
  type GameState,
} from '../src/sim/state';
import { welcomeBackLines } from '../src/ui/play';

const SEED = 1234;
const spot = (dx: number, dy: number): [number, number] => [TOWNHALL_X + dx, TOWNHALL_Y + dy];

function run(state: GameState, seconds: number): void {
  const steps = Math.round(seconds / TICK);
  for (let i = 0; i < steps; i++) step(state, TICK);
}

describe('villagers bring in the harvest when the larder runs low', () => {
  it('takes in a ripe crop for its food only and sows the same seed again', () => {
    const state = newGame(SEED);
    state.coins = 1000;
    const field = placeBuilding(state, 'field', ...spot(4, 0))!;
    field.crop = { kind: 'carrot', plantedAt: state.time - CROPS.carrot.growTime };
    const before = { xp: state.xp, harvested: state.stats.harvested, goods: goodsStored(state), coins: state.coins };
    state.food = 0;
    expect(villagersBringIn(state)).toBe(true);
    expect(state.food).toBe(CROPS.carrot.food);
    expect(state.xp).toBe(before.xp);
    expect(state.stats.harvested).toBe(before.harvested);
    expect(goodsStored(state)).toBe(before.goods);
    expect(state.coins).toBe(before.coins - CROPS.carrot.cost);
    expect(field.crop?.kind).toBe('carrot');
    expect(cropStage(state, field)).toBe(1);
    // Nothing ripe and no pen ready: nothing to bring in.
    expect(villagersBringIn(state)).toBe(false);
  });

  it('leaves the field empty when the purse cannot pay for seed', () => {
    const state = newGame(SEED);
    const field = placeBuilding(state, 'field', ...spot(4, 0))!;
    field.crop = { kind: 'wheat', plantedAt: -CROPS.wheat.growTime };
    state.coins = 0;
    expect(villagersBringIn(state)).toBe(true);
    expect(field.crop).toBeNull();
  });

  it('only steps in once the store is down to the last few minutes of eating', () => {
    const state = newGame(SEED);
    const home = insertBuilding(state, 'cottage', ...spot(4, 4));
    home.residents = 4;
    const field = placeBuilding(state, 'field', ...spot(4, 0))!;
    field.crop = { kind: 'wheat', plantedAt: -CROPS.wheat.growTime };
    recompute(state);
    state.food = (4 * LARDER_LOW_SECONDS) / EAT_SECONDS + 20;
    run(state, 1.05);
    expect(cropStage(state, field)).toBe(3);
    state.food = 1;
    run(state, 1.05);
    expect(state.food).toBeGreaterThan(5);
    expect(state.tended).toBe(1);
  });

  it('keeps a well-farmed village fed and content through two hours away, where it used to starve', () => {
    const make = (): GameState => {
      const state = emptyState(SEED);
      state.coins = 5000;
      state.level = MAX_LEVEL;
      insertBuilding(state, 'townhall', 20, 14);
      for (let i = 0; i < 4; i++) insertBuilding(state, 'cottage', 20 + i * 3, 20).residents = 4;
      placeBuilding(state, 'well', 24, 23);
      placeBuilding(state, 'market', 28, 23);
      placeBuilding(state, 'garden', 21, 23);
      for (let i = 0; i < 6; i++) {
        const f = placeBuilding(state, 'field', 20 + i * 2, 27)!;
        f.crop = { kind: 'corn', plantedAt: state.time };
      }
      recompute(state);
      state.food = 60;
      return state;
    };
    const state = make();
    const summary = fastForward(state, 2 * 3600);
    expect(summary.tended).toBeGreaterThan(10);
    expect(state.population).toBe(16);
    expect(state.happiness).toBeGreaterThan(LEAVE_HAPPINESS + 10);
    expect(welcomeBackLines(summary).some((l) => l.includes('brought in'))).toBe(true);
    // The player's own harvests and goals are untouched.
    expect(state.stats.harvested).toBe(0);
  });

  it('still starves a village with no farm, so farming keeps its point', () => {
    const state = emptyState(SEED);
    for (let i = 0; i < 4; i++) insertBuilding(state, 'cottage', 20 + i * 3, 20).residents = 4;
    recompute(state);
    state.food = 60;
    const summary = fastForward(state, 3600);
    expect(state.food).toBeLessThan(10);
    expect(summary.tended).toBe(0);
    expect(state.happiness).toBeLessThan(50);
  });
});

describe('a niche for every decoration', () => {
  /** A lone cottage in the clearing, with nothing around it yet. */
  const lone = (): { state: GameState; home: ReturnType<typeof insertBuilding> } => {
    const state = emptyState(SEED);
    state.coins = 1e5;
    state.level = MAX_LEVEL;
    const home = insertBuilding(state, 'cottage', 30, 30);
    return { state, home };
  };

  it('a path to the door makes a home cosier, once, and a rose arch more so', () => {
    const { state, home } = lone();
    recompute(state);
    expect(home.comfort).toBe(0);
    placeBuilding(state, 'road', home.x - 1, home.y);
    placeBuilding(state, 'road', home.x - 1, home.y + 1);
    recompute(state);
    expect(doorstep(state, home)).toBe(BUILDINGS.road.doorstep);
    expect(home.comfort).toBe(BUILDINGS.road.doorstep! + 0);
    placeBuilding(state, 'flower_arch', home.x + 2, home.y);
    recompute(state);
    expect(doorstep(state, home)).toBe(BUILDINGS.flower_arch.doorstep);
    expect(home.comfort).toBe(BUILDINGS.flower_arch.doorstep! + BUILDINGS.flower_arch.beauty!);
  });

  it('a birch beside a path counts double', () => {
    const { state, home } = lone();
    const birch = placeBuilding(state, 'tree_birch', home.x + 3, home.y)!;
    recompute(state);
    expect(home.comfort).toBe(BUILDINGS.tree_birch.beauty);
    placeBuilding(state, 'road', birch.x + 1, birch.y);
    recompute(state);
    expect(home.comfort).toBe(BUILDINGS.tree_birch.beauty! + BUILDINGS.tree_birch.pathBeauty!);
  });

  it('lanterns cheer homes after dark, and pines shelter them in the rain', () => {
    const { state, home } = lone();
    placeBuilding(state, 'lantern_post', home.x + 2, home.y);
    placeBuilding(state, 'tree_pine', home.x - 1, home.y);
    recompute(state);
    const base = BUILDINGS.lantern_post.beauty! + BUILDINGS.tree_pine.beauty!;
    expect(home.comfort).toBe(base);
    expect(home.comfortNight).toBe(BUILDINGS.lantern_post.light);
    expect(home.comfortRain).toBe(BUILDINGS.tree_pine.shelter);
    expect(comfortNow(home, false, false)).toBeCloseTo(base / BEAUTY_TARGET, 6);
    expect(comfortNow(home, true, false)).toBeCloseTo((base + BUILDINGS.lantern_post.light!) / BEAUTY_TARGET, 6);
    expect(comfortNow(home, false, true)).toBeCloseTo((base + BUILDINGS.tree_pine.shelter!) / BEAUTY_TARGET, 6);
    // The hour decides: at midnight by the phone's clock the lantern counts.
    state.localClock = 20000;
    run(state, 1.05);
    expect(home.needs.beauty).toBeGreaterThanOrEqual((base + BUILDINGS.lantern_post.light!) / BEAUTY_TARGET - 1e-9);
    state.localClock = 20000.5;
    run(state, 1.05);
    expect(home.needs.beauty).toBeLessThan((base + BUILDINGS.lantern_post.light!) / BEAUTY_TARGET);
  });

  it('a haystack near a pen gives one more of its goods a batch', () => {
    const { state } = lone();
    const coop = placeBuilding(state, 'coop', 20, 30)!;
    state.time += 1000;
    const plain = collectProduce(state, coop.id)!;
    expect(plain.goods).toBe(BUILDINGS.coop.produce!.goods);
    placeBuilding(state, 'haystack', coop.x + 2, coop.y);
    state.time += 1000;
    const fed = collectProduce(state, coop.id)!;
    expect(fed.goods).toBe(BUILDINGS.coop.produce!.goods + BUILDINGS.haystack.penGoods!);
  });

  it('barrels keep more food and crates more goods', () => {
    const { state } = lone();
    const food = state.storage;
    const goods = state.goodsCapacity;
    placeBuilding(state, 'barrel_stack', 20, 20);
    placeBuilding(state, 'crate_stack', 21, 20);
    expect(state.storage).toBe(food + BUILDINGS.barrel_stack.storage!);
    expect(state.goodsCapacity).toBe(goods + BUILDINGS.crate_stack.goodsStorage!);
  });
});

describe('land in the outer ring', () => {
  /** The plot due west of the middle block, `n` plots out (the last is in the ring). */
  const west = (n: number): number => plotIndex(START_PLOT_X - n, START_PLOT_Y);

  it('prices ring plots on their own, cheaper, without raising the valley price', () => {
    expect(isRingPlot(west(1))).toBe(false);
    expect(isRingPlot(west(START_PLOT_X))).toBe(true);
    const state = newGame(SEED);
    state.coins = 1e6;
    state.level = MAX_LEVEL;
    townHall(state)!.kind = 'townhall_5';
    refreshCapacity(state);
    for (let n = 1; n < START_PLOT_X; n++) expect(buyPlot(state, west(n))).not.toBeNull();
    const valley = landPrice(state);
    const ring = west(START_PLOT_X);
    expect(plotPrice(state, ring)).toBe(RING_PRICE_BASE);
    expect(plotPrice(state, ring)).toBeLessThan(valley);
    expect(plotLevel(state, ring)).toBe(LAND_LEVEL_FIRST);
    expect(buyPlot(state, ring)).toBe(RING_PRICE_BASE);
    expect(ringPlotsBought(state)).toBe(1);
    expect(landPrice(state)).toBe(valley);
    expect(ringPriceFor(1)).toBe(Math.round((RING_PRICE_BASE + RING_PRICE_STEP) / 50) * 50);
    expect(plotsBought(state)).toBe(START_PLOT_X);
  });

  it('asks the ring price of a player who can afford it but not the valley price', () => {
    const state = newGame(SEED);
    state.level = MAX_LEVEL;
    for (let plot = 0; plot < PLOT_COUNT; plot++) state.owned[plot] = isRingPlot(plot) ? 0 : 1;
    townHall(state)!.kind = 'townhall_5';
    refreshCapacity(state);
    state.coins = RING_PRICE_BASE;
    expect(landError(state, west(START_PLOT_X))).toBeNull();
  });
});
