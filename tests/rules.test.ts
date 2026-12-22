// The rules pass: being away gently, the merchant's pacing, a niche for every
// decoration, and the outer ring's land prices.

import { describe, expect, it } from 'vitest';
import {
  BEAUTY_TARGET, BUILDINGS, LAND_LEVEL_FIRST, MAX_LEVEL,
  PLOT_COUNT, RING_PRICE_BASE, RING_PRICE_STEP, START_PLOT_X, START_PLOT_Y, TICK,
} from '../src/sim/defs';
import { comfortNow, doorstep, recompute, step } from '../src/sim/sim';
import {
  buyPlot, collectProduce, cropStage, emptyState, insertBuilding, isRingPlot, landError, landPrice,
  newGame, placeBuilding, plotIndex, plotLevel, plotPrice, plotsBought, refreshCapacity, ringPlotsBought, ringPriceFor, townHall,
  type GameState,
} from '../src/sim/state';
import { pass, timeAt } from './helpers';

const SEED = 1234;

function run(state: GameState, seconds: number): void {
  const steps = Math.round(seconds / TICK);
  for (let i = 0; i < steps; i++) step(state, TICK);
}

describe('running out of food', () => {
  it('is up to the player: nobody harvests, sows or pays for them', () => {
    const state = emptyState(SEED);
    for (let i = 0; i < 4; i++) insertBuilding(state, 'cottage', 20 + i * 3, 20).residents = 4;
    const field = insertBuilding(state, 'field', 20, 27);
    field.crop = { kind: 'corn', plantedAt: 0 };
    recompute(state);
    state.food = 60;
    state.coins = 1000;
    pass(state, 3600);
    // Eaten, but for what was left when the last of them had gone.
    expect(state.food).toBeLessThan(10);
    expect(state.happiness).toBeLessThan(50);
    // The crop still stands, and not a coin was spent.
    expect(cropStage(state, field)).toBe(3);
    expect(state.coins).toBeGreaterThanOrEqual(1000);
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
    // The village's own hour decides: the phone's clock, if followed, only changes the light.
    state.time = timeAt(4, 0);
    state.localClock = 20000.5;
    run(state, 1.05);
    expect(home.needs.beauty).toBeGreaterThanOrEqual((base + BUILDINGS.lantern_post.light!) / BEAUTY_TARGET - 1e-9);
    state.time = timeAt(4, 0.5);
    state.localClock = 20000;
    run(state, 1.05);
    expect(home.needs.beauty).toBeLessThan((base + BUILDINGS.lantern_post.light!) / BEAUTY_TARGET);
  });

  it('a haystack makes the pens beside it give more; two of them no more than one', () => {
    const { state } = lone();
    state.water.fill(0);
    const coop = placeBuilding(state, 'coop', 20, 30)!;
    const far = insertBuilding(state, 'coop', 30, 40);
    const { amount } = BUILDINGS.coop.produce!;
    for (const [dy, expected] of [[-1, amount], [0, Math.round(amount * 1.2)], [1, Math.round(amount * 1.2)]] as const) {
      if (dy >= 0) placeBuilding(state, 'haystack', coop.x + 2, coop.y + dy);
      recompute(state);
      state.time += 1000;
      state.food = 0;
      expect(collectProduce(state, coop.id)!.amount).toBe(expected);
      expect(collectProduce(state, far.id)!.amount).toBe(amount);
    }
  });

  it('barrels and crates make a little more room for everything', () => {
    const { state } = lone();
    const room = state.storage;
    placeBuilding(state, 'barrel_stack', 20, 20);
    placeBuilding(state, 'crate_stack', 21, 20);
    expect(state.storage).toBe(room + BUILDINGS.barrel_stack.storage! + BUILDINGS.crate_stack.storage!);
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
