import { describe, expect, it } from 'vitest';
import {
  BUILDINGS, CANAL_DIG_SECONDS, CROPS, IRRIGATION_GROWTH, MAP_H, MAP_W, RAIN_GROWTH, REFUND, RING, TICK, WATER_VERSION,
} from '../src/sim/defs';
import { spawnCitizen } from '../src/sim/citizens';
import { findPath } from '../src/sim/path';
import { QUESTS, checkQuests } from '../src/sim/quests';
import { decodeBackup, deserialize, encodeBackup, serialize } from '../src/sim/save';
import { cropGrowthRate, fastForward, step, weatherGrowthRate } from '../src/sim/sim';
import {
  TOWNHALL_X, TOWNHALL_Y, cancelOrFillCanal, createWater, emptyState, filledCanalCount, floodCanals,
  insertBuilding, isIrrigated, markCanal, newGame, placeBuilding, placementError, plantCrop, refreshCapacity,
  regionAt, removeBuilding, tileIndex, tileOwned, type GameState,
} from '../src/sim/state';
import { waterBodies } from '../src/sim/water';
import { spellWeather } from '../src/sim/weather';

const SEED = 777;

function villageReady(seed = SEED): GameState {
  const state = emptyState(seed, WATER_VERSION);
  state.owned.fill(1);
  state.level = 6;
  state.coins = 5000;
  state.food = 500;
  insertBuilding(state, 'townhall_2', TOWNHALL_X, TOWNHALL_Y);
  refreshCapacity(state);
  return state;
}

function clearTime(seed: number, kind: 'clear' | 'rain'): number {
  for (let k = 0; k < 500; k++) {
    if (spellWeather(seed, k) === kind) return k * 270 + 10;
  }
  throw new Error(`no ${kind} spell`);
}

function clearTile(state: GameState, x: number, y: number): void {
  const id = state.grid[tileIndex(x, y)];
  if (id) removeBuilding(state, id);
}

describe('water generation v2 and save compatibility', () => {
  it('adds starter ponds inside the starting 2x2 plots and keeps new water strictly inside the valley', () => {
    for (const seed of [1, 42, 777]) {
      const state = newGame(seed);
      expect(state.waterVersion).toBe(WATER_VERSION);
      let startWater = 0;
      for (let y = 36; y < 60; y++) {
        for (let x = 36; x < 60; x++) {
          if (state.water[tileIndex(x, y)] && tileOwned(state, x, y)) startWater++;
        }
      }
      // Two starter ponds plus edge of the NE pond.
      expect(startWater).toBeGreaterThan(25);
      const v1 = createWater(seed, 1);
      for (let y = 0; y < MAP_H; y++) {
        for (let x = 0; x < MAP_W; x++) {
          const i = tileIndex(x, y);
          // Outside the valley, only the sea and the river in the east are new.
          if (state.water[i] && !v1[i] && x < MAP_W - RING) expect(regionAt(x, y)).toBe('valley');
        }
      }
    }
  });

  it('keeps version 1 water for older saves without wv', () => {
    const oldState = emptyState(SEED, 1);
    const saved = serialize(oldState, 1000);
    delete saved.wv;
    const loaded = deserialize(saved)!;
    expect(loaded.waterVersion).toBe(1);
    expect(Array.from(loaded.water)).toEqual(Array.from(oldState.water));
  });
});

describe('canals: marking, villager digging, flooding, cancelling and filling', () => {
  it('requires era 1, level 3, coins, owned land, and connection to water or another canal', () => {
    const state = villageReady();
    state.water.fill(0);
    state.water[tileIndex(52, 46)] = 1;

    // Disconnected tile is refused.
    expect(placementError(state, 'canal', 56, 46)).toBe('connect');
    // Era 0 refuses canal.
    state.era = 0;
    const hall = state.buildings[0]!;
    hall.kind = 'townhall';
    refreshCapacity(state);
    expect(placementError(state, 'canal', 53, 46)).toBe('era');
    hall.kind = 'townhall_2';
    refreshCapacity(state);
    // Low level refuses canal.
    state.level = 2;
    expect(placementError(state, 'canal', 53, 46)).toBe('level');
    state.level = 6;
    // Wild land refuses canal.
    state.owned.fill(0);
    expect(placementError(state, 'canal', 53, 46)).toBe('wild');
    state.owned.fill(1);
    // Already water refuses canal.
    expect(placementError(state, 'canal', 52, 46)).toBe('water');

    // Connected to water works, and chaining a second planned tile works too.
    expect(markCanal(state, 53, 46)).toBe(true);
    expect(state.coins).toBe(5000 - BUILDINGS.canal.cost);
    expect(state.canals.get(tileIndex(53, 46))?.phase).toBe('planned');
    expect(markCanal(state, 54, 46)).toBe(true);
    expect(state.canals.get(tileIndex(54, 46))?.phase).toBe('planned');
  });

  it('has villagers walk out, dig planned tiles over time, and fill connected tiles', () => {
    const state = villageReady();
    state.water.fill(0);
    state.water[tileIndex(52, 46)] = 1;
    const home = insertBuilding(state, 'cottage', 49, 46);
    home.residents = 2;
    const a = spawnCitizen(state, home);
    const b = spawnCitizen(state, home);
    // Ensure deterministic adult villagers (id choice can land on child hash otherwise).
    a.id = 9001;
    b.id = 9002;
    state.citizens = [a, b].filter((c) => c.home !== 0);
    state.population = state.citizens.length;

    expect(markCanal(state, 53, 46)).toBe(true);
    expect(markCanal(state, 54, 46)).toBe(true);
    expect(state.water[tileIndex(53, 46)]).toBe(0);
    expect(state.water[tileIndex(54, 46)]).toBe(0);

    // Step forward until both tiles are dug and filled.
    for (let t = 0; t < 40; t += TICK) step(state, TICK);
    expect(state.canals.get(tileIndex(53, 46))?.phase).toBe('filled');
    expect(state.canals.get(tileIndex(54, 46))?.phase).toBe('filled');
    expect(state.water[tileIndex(53, 46)]).toBe(1);
    expect(state.water[tileIndex(54, 46)]).toBe(1);
    expect(filledCanalCount(state)).toBe(2);
  });

  it('keeps an isolated dug ditch dry until a connecting tile fills, then floods both', () => {
    const state = villageReady();
    state.water.fill(0);
    state.water[tileIndex(52, 46)] = 1;
    state.canals.set(tileIndex(53, 46), { phase: 'planned', progress: 0, worker: 0 });
    state.canals.set(tileIndex(54, 46), { phase: 'dug', progress: CANAL_DIG_SECONDS, worker: 0 });
    expect(floodCanals(state)).toBe(0);
    expect(state.water[tileIndex(54, 46)]).toBe(0);

    // Dig the middle tile: flooding cascades to both.
    state.canals.get(tileIndex(53, 46))!.phase = 'dug';
    expect(floodCanals(state)).toBe(2);
    expect(state.water[tileIndex(53, 46)]).toBe(1);
    expect(state.water[tileIndex(54, 46)]).toBe(1);
  });

  it('digs planned canals during offline catch-up (fastForward)', () => {
    const state = villageReady();
    state.water.fill(0);
    state.water[tileIndex(52, 46)] = 1;
    const home = insertBuilding(state, 'cottage', 49, 46);
    home.residents = 1;
    const c = spawnCitizen(state, home);
    c.id = 9001; // adult
    state.population = 1;
    expect(markCanal(state, 53, 46)).toBe(true);
    expect(markCanal(state, 54, 46)).toBe(true);

    fastForward(state, CANAL_DIG_SECONDS * 3);
    expect(filledCanalCount(state)).toBe(2);
    expect(state.water[tileIndex(53, 46)]).toBe(1);
    expect(state.water[tileIndex(54, 46)]).toBe(1);
  });

  it('refunds planned tiles in full and dug/filled tiles at REFUND, and allows roads over filled canals', () => {
    const state = villageReady();
    state.water.fill(0);
    state.water[tileIndex(52, 46)] = 1;
    expect(markCanal(state, 53, 46)).toBe(true);
    expect(cancelOrFillCanal(state, 53, 46)).toBe(BUILDINGS.canal.cost);
    expect(state.coins).toBe(5000);
    expect(state.canals.size).toBe(0);

    // Fill back a filled canal.
    expect(markCanal(state, 53, 46)).toBe(true);
    state.canals.get(tileIndex(53, 46))!.phase = 'dug';
    floodCanals(state);
    expect(state.water[tileIndex(53, 46)]).toBe(1);

    // Waterside buildings can be built next to an open filled canal.
    clearTile(state, 53, 45);
    expect(placeBuilding(state, 'duck_house', 53, 45)).not.toBeNull();

    // Road can cross a filled canal; canal cannot be filled while the road is on it.
    const road = placeBuilding(state, 'road', 53, 46);
    expect(road).not.toBeNull();
    expect(cancelOrFillCanal(state, 53, 46)).toBeNull();
    // Villagers can path across the canal road.
    expect(findPath(state, 53, 45, { x: 53, y: 47, w: 1, h: 1 })).not.toBeNull();

    // Remove the road, then fill back the canal.
    removeBuilding(state, road!.id);
    const coinsBefore = state.coins;
    expect(cancelOrFillCanal(state, 53, 46)).toBe(Math.floor(BUILDINGS.canal.cost * REFUND));
    expect(state.coins).toBe(coinsBefore + Math.floor(BUILDINGS.canal.cost * REFUND));
    expect(state.water[tileIndex(53, 46)]).toBe(0);
  });

  it('round-trips canals and roads on filled canals through save and strict backup codes', async () => {
    const state = villageReady();
    state.water.fill(0);
    state.water[tileIndex(52, 46)] = 1;
    markCanal(state, 53, 46);
    state.canals.get(tileIndex(53, 46))!.phase = 'dug';
    floodCanals(state);
    markCanal(state, 54, 46);
    state.canals.get(tileIndex(54, 46))!.progress = 3.5;
    placeBuilding(state, 'road', 53, 46);

    const code = await encodeBackup(state, Date.now());
    const result = await decodeBackup(code);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.waterVersion).toBe(WATER_VERSION);
    expect(result.state.canals.get(tileIndex(53, 46))?.phase).toBe('filled');
    expect(result.state.water[tileIndex(53, 46)]).toBe(1);
    expect(result.state.canals.get(tileIndex(54, 46))?.phase).toBe('planned');
    expect(result.state.canals.get(tileIndex(54, 46))?.progress).toBeCloseTo(3.5, 2);
  });

  it('updates waterBodies cache when waterRev bumps', () => {
    const state = villageReady();
    state.water.fill(0);
    state.water[tileIndex(52, 46)] = 1;
    const before = waterBodies(state.water, state.waterRev);
    expect(before[0]!.tiles.length).toBe(1);
    state.water[tileIndex(53, 46)] = 1;
    state.waterRev++;
    const after = waterBodies(state.water, state.waterRev);
    expect(after).not.toBe(before);
    expect(after[0]!.tiles.length).toBe(2);
  });

  it('completes the canal goal once a canal fills with water', () => {
    const state = villageReady();
    state.water.fill(0);
    state.water[tileIndex(52, 46)] = 1;
    state.quest = QUESTS.findIndex((q) => q.id === 'canal');
    const coins = state.coins;
    markCanal(state, 53, 46);
    checkQuests(state);
    expect(state.quest).toBe(QUESTS.findIndex((q) => q.id === 'canal'));

    state.canals.get(tileIndex(53, 46))!.phase = 'dug';
    floodCanals(state);
    checkQuests(state);
    expect(state.quest).toBeGreaterThan(QUESTS.findIndex((q) => q.id === 'canal'));
    expect(state.coins).toBe(coins - BUILDINGS.canal.cost + QUESTS.find((q) => q.id === 'canal')!.reward);
  });
});

describe('irrigation and combined growth rate', () => {
  it('marks fields within 2 tiles of water as irrigated and multiplies with rain', () => {
    const state = villageReady();
    state.water.fill(0);
    state.water[tileIndex(50, 46)] = 1;
    const near = insertBuilding(state, 'field', 52, 46);
    const far = insertBuilding(state, 'field', 55, 46);

    expect(isIrrigated(state, near.x, near.y)).toBe(true);
    expect(isIrrigated(state, far.x, far.y)).toBe(false);

    // Clear weather: irrigated field grows at 1 + IRRIGATION_GROWTH.
    state.time = clearTime(state.seed, 'clear');
    expect(cropGrowthRate(state, near)).toBeCloseTo(1 + IRRIGATION_GROWTH, 5);
    expect(cropGrowthRate(state, far)).toBeCloseTo(1, 5);
    plantCrop(state, near.id, 'wheat');
    plantCrop(state, far.id, 'wheat');
    for (let t = 0; t < 10; t += TICK) step(state, TICK);
    const nearProg = (state.time - near.crop!.plantedAt) / CROPS.wheat.growTime;
    const farProg = (state.time - far.crop!.plantedAt) / CROPS.wheat.growTime;
    expect(nearProg).toBeGreaterThan(farProg * 1.25);

    // Rain weather: multipliers combine multiplicatively.
    state.time = clearTime(state.seed, 'rain');
    const rainRate = weatherGrowthRate(0.75);
    expect(rainRate).toBeCloseTo(1 + RAIN_GROWTH * 0.75, 5);
    expect(cropGrowthRate(state, near, 0.75)).toBeCloseTo(rainRate * (1 + IRRIGATION_GROWTH), 5);
  });
});
