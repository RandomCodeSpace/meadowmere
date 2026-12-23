// Cache invariance and bit-for-bit determinism tests for src/sim/ derived indexes.

import { describe, expect, it } from 'vitest';
import {
  BASE_KIND, BASE_STORAGE, BEAUTY_TARGET, BUILDINGS, LEVEL_OF, MAP_H, MAP_W, PLOT_COUNT,
  TECH_ORDER, TREE_REGROW_SECONDS, isKind, type BuildingKind,
} from '../src/sim/defs';
import { applyLayout, fixedBy, startEdit } from '../src/sim/arrange';
import { VISITABLE } from '../src/sim/citizens';
import { NO_SEA, SEA_VERSION, coastAt, coastRow, coastRows, mouthRiverTile, riverAt, seaAt, type CoastVillage } from '../src/sim/coast';
import { eraOfHall, leftBehind } from '../src/sim/eras';
import { bestSchool, comfortMore, learn, reachMore, storeMore } from '../src/sim/research';
import { deserialize, serialize } from '../src/sim/save';
import { doorstep, recompute, stepEconomy, within } from '../src/sim/sim';
import {
  buildingCount, buildingIndex, buyPlot, cancelImprovement, landError, newGame, onWildLand,
  placeBuilding, placementError, refreshCapacity, removeBuilding, tileIndex, townHall, upgradeBuilding,
  upgradeError, type Building, type GameState,
} from '../src/sim/state';
import { caravanStop, makes } from '../src/sim/trade';
import { buildCatalog } from '../tools/balance/catalog';
import { defaultStrategies, runStrategy } from '../tools/balance/strategies';

function idsOf(list: readonly Building[]): number[] {
  return list.map((b) => b.id);
}

/** Compares every derived cache and helper against a fresh full scan of `state.buildings`. */
function assertCachesMatchFullScan(state: GameState): void {
  const idx = buildingIndex(state);

  const expectedHomes: Building[] = [];
  const expectedProducers: Building[] = [];
  const expectedWells: Building[] = [];
  const expectedMarkets: Building[] = [];
  const expectedPretty: Building[] = [];
  const expectedHelpers: Building[] = [];
  const expectedSchools: Building[] = [];
  const expectedLeisure: Building[] = [];
  const expectedMaterialProducers: Building[] = [];
  const expectedPlayer: Building[] = [];
  const expectedPlayerBaseCounts: Partial<Record<BuildingKind, number>> = {};
  const expectedBaseCounts: Partial<Record<BuildingKind, number>> = {};
  let expectedHall: Building | undefined;
  let expectedEraHall: Building | undefined;
  let expectedCaravanStop: Building | undefined;
  let expectedHousing = 0;
  let expectedJobs = 0;
  let expectedStorage = BASE_STORAGE;

  for (const b of state.buildings) {
    const def = BUILDINGS[b.kind];
    const base = BASE_KIND[b.kind];
    expectedBaseCounts[base] = (expectedBaseCounts[base] ?? 0) + 1;
    if (b.id >= state.wildBelow) {
      expectedPlayer.push(b);
      const pBase = BASE_KIND[b.construction?.kind ?? b.kind];
      expectedPlayerBaseCounts[pBase] = (expectedPlayerBaseCounts[pBase] ?? 0) + 1;
    }
    if (isKind(b.kind, 'townhall')) {
      if (!expectedHall) expectedHall = b;
      expectedEraHall = b;
    }
    if (isKind(b.kind, 'school')) expectedSchools.push(b);
    if (isKind(b.kind, 'caravan_stop') && !expectedCaravanStop) expectedCaravanStop = b;
    if (def.housing) {
      expectedHomes.push(b);
      expectedHousing += def.housing;
    }
    if (def.jobs) expectedJobs += def.jobs;
    if (def.storage) expectedStorage += def.storage;
    if (def.produce || isKind(b.kind, 'field')) expectedProducers.push(b);
    if (def.produce?.gives === 'wood' || def.produce?.gives === 'stone') expectedMaterialProducers.push(b);
    if (def.waterRadius) expectedWells.push(b);
    if (def.marketRadius) expectedMarkets.push(b);
    if (def.beauty) expectedPretty.push(b);
    if (def.helps) expectedHelpers.push(b);
    if (def.leisure) expectedLeisure.push(b);
  }

  expect(idsOf(idx.homes)).toEqual(idsOf(expectedHomes));
  expect(idsOf(idx.producers)).toEqual(idsOf(expectedProducers));
  expect(idsOf(idx.wells)).toEqual(idsOf(expectedWells));
  expect(idsOf(idx.markets)).toEqual(idsOf(expectedMarkets));
  expect(idsOf(idx.pretty)).toEqual(idsOf(expectedPretty));
  expect(idsOf(idx.helpers)).toEqual(idsOf(expectedHelpers));
  expect(idsOf(idx.schools)).toEqual(idsOf(expectedSchools));
  expect(idsOf(idx.leisure)).toEqual(idsOf(expectedLeisure));
  expect(idsOf(idx.materialProducers)).toEqual(idsOf(expectedMaterialProducers));
  expect(idsOf(idx.player)).toEqual(idsOf(expectedPlayer));
  expect(idx.hall?.id).toBe(expectedHall?.id);
  expect(idx.eraHall?.id).toBe(expectedEraHall?.id);
  expect(idx.caravanStop?.id).toBe(expectedCaravanStop?.id);
  expect(idx.housing).toBe(expectedHousing);
  expect(idx.jobs).toBe(expectedJobs);
  expect(idx.storage).toBe(expectedStorage);
  expect(idx.playerBaseCounts).toEqual(expectedPlayerBaseCounts);
  expect(idx.baseCounts).toEqual(expectedBaseCounts);

  // Direct query helpers against full scans.
  expect(townHall(state)?.id).toBe(expectedHall?.id);
  expect(caravanStop(state)?.id).toBe(expectedCaravanStop?.id);

  let expectedBestSchool: Building | undefined;
  for (const b of state.buildings) {
    if (isKind(b.kind, 'school') && !onWildLand(state, b) && (!expectedBestSchool || LEVEL_OF[b.kind] > LEVEL_OF[expectedBestSchool.kind])) {
      expectedBestSchool = b;
    }
  }
  expect(bestSchool(state)?.id).toBe(expectedBestSchool?.id);

  for (const kind of ['cottage', 'field', 'school', 'well', 'market', 'woodcutter_lodge', 'stonecutter_yard', 'caravan_stop', 'barn'] as BuildingKind[]) {
    let refCount = 0;
    const base = BASE_KIND[kind];
    for (const b of state.buildings) {
      if (b.id >= state.wildBelow && BASE_KIND[b.construction?.kind ?? b.kind] === base) refCount++;
    }
    expect(buildingCount(state, kind)).toBe(refCount);
  }

  for (const what of ['wood', 'stone'] as const) {
    const refMakes = state.buildings.some((b) => BUILDINGS[b.kind].produce?.gives === what && !onWildLand(state, b));
    expect(makes(state, what)).toBe(refMakes);
  }

  // Recompute derived totals and per-home beauty/service needs and verify against full scan.
  recompute(state);
  expect(state.housing).toBe(expectedHousing);
  expect(state.jobs).toBe(expectedJobs);
  expect(state.storage).toBe(Math.round(expectedStorage * (1 + storeMore(state, 'all'))));
  if (expectedEraHall) expect(state.era).toBe(eraOfHall(expectedEraHall.kind));
  expect(idsOf(state.producers)).toEqual(idsOf(expectedProducers));
  expect(state.places).toEqual(state.buildings.filter((b) => VISITABLE.has(b.kind)).map((b) => b.id));

  const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
  for (const home of expectedHomes) {
    const refWater = expectedWells.some((w) => within(home, w, BUILDINGS[w.kind].waterRadius! + reachMore(state, w.kind))) ? 1 : 0;
    const refMarket = expectedMarkets.some((m) => within(home, m, BUILDINGS[m.kind].marketRadius! + reachMore(state, m.kind))) ? 1 : 0;
    let refBeauty = doorstep(state, home);
    let refNight = 0;
    let refRain = 0;
    for (const p of expectedPretty) {
      const def = BUILDINGS[p.kind];
      if (!within(home, p, def.beautyRadius! + reachMore(state, p.kind))) continue;
      // Mirror the exact road check in sim.ts recompute.
      let besideRoad = false;
      if (def.pathBeauty) {
        const test = (tx: number, ty: number): boolean => {
          if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) return false;
          const id = state.grid[tileIndex(tx, ty)];
          return !!id && state.byId.get(id)?.kind === 'road';
        };
        for (let d = 0; d < def.w && !besideRoad; d++) besideRoad = test(p.x + d, p.y - 1) || test(p.x + d, p.y + def.h);
        for (let d = 0; d < def.h && !besideRoad; d++) besideRoad = test(p.x - 1, p.y + d) || test(p.x + def.w, p.y + d);
      }
      const comfort = def.beauty! + (besideRoad ? def.pathBeauty! : 0);
      refBeauty += comfort * (1 + comfortMore(state, p.kind));
      refNight += def.light ?? 0;
      refRain += def.shelter ?? 0;
    }
    expect(home.needs.water).toBe(refWater);
    expect(home.needs.market).toBe(refMarket);
    expect(home.comfort).toBe(refBeauty);
    expect(home.comfortNight).toBe(refNight);
    expect(home.comfortRain).toBe(refRain);
    // As it was at the last tick: by day or after dark, in the rain or not.
    expect([0, refNight, refRain, refNight + refRain].map((more) => clamp01((refBeauty + more) / BEAUTY_TARGET))).toContain(home.needs.beauty);
  }

  // Verify cached leftBehind matches a fresh copy (uncached WeakMap entry).
  const freshCopy: GameState = { ...state };
  expect(leftBehind(state)).toEqual(leftBehind(freshCopy));
}

/** Deterministic FNV-1a 64-bit hex hash (pure JS, no Node crypto needed). */
function fnv64Hex(text: string): string {
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < text.length; i++) {
    h ^= BigInt(text.charCodeAt(i));
    h = (h * prime) & mask;
  }
  return h.toString(16).padStart(16, '0');
}

function stateDigest(s: GameState): string {
  recompute(s);
  return fnv64Hex(JSON.stringify({
    save: serialize(s, 0),
    rng: s.rng,
    time: s.time,
    coinFrac: s.coinFrac,
    xpFrac: s.xpFrac,
    needsTimer: s.needsTimer,
    population: s.population,
    housing: s.housing,
    jobs: s.jobs,
    storage: s.storage,
    taxBonus: s.taxBonus,
    era: s.era,
    happiness: s.happiness,
    automated: s.automated,
    places: s.places,
    producers: s.producers.map((b) => b.id),
    buildings: s.buildings.map((b) => [
      b.id, b.kind, b.x, b.y, b.residents, b.happiness, b.needs,
      b.comfort, b.comfortNight, b.comfortRain, b.bonus, b.moveTimer, b.leaveTimer,
      b.batchStart, b.crop, b.assign, b.handsOff,
    ]),
  }));
}

function findSpot(state: GameState, kind: BuildingKind, rng: () => number): { x: number; y: number } | null {
  for (let tries = 0; tries < 200; tries++) {
    const x = Math.floor(rng() * MAP_W);
    const y = Math.floor(rng() * MAP_H);
    if (placementError(state, kind, x, y) === null) return { x, y };
  }
  return null;
}

describe('sim derived caches', () => {
  it('matches a full scan after random builds, clears, edit-mode moves, improvements, saves, cloud restores, and tree regrowth', () => {
    let state = newGame(77);
    state.level = 10;
    state.coins = 200000;
    state.wood = 5000;
    state.stone = 5000;
    state.food = 5000;

    let seed = 1337;
    const rng = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 0x100000000;
    };

    const counts = {
      build: 0,
      clear: 0,
      move: 0,
      improve: 0,
      cancelImprove: 0,
      saveLoad: 0,
      cloudRestore: 0,
      regrow: 0,
      buyPlot: 0,
      learn: 0,
    };

    assertCachesMatchFullScan(state);

    const buildPool: BuildingKind[] = [
      'cottage', 'well', 'field', 'road', 'school', 'market', 'barn', 'coop',
      'woodcutter_lodge', 'stonecutter_yard', 'tree_birch', 'lantern_post', 'flower_arch',
    ];

    for (let step = 0; step < 90; step++) {
      // Ensure every mutation kind is exercised, plus random variety.
      const action = step < 12 ? step % 10 : Math.floor(rng() * 10);
      // What was put up so far falls an age behind, so that there is something to improve.
      if (step === 12 || step === 50) {
        const hall = buildingIndex(state).hall!;
        hall.kind = BUILDINGS[hall.kind].upgradeTo!;
        state.rev++;
        refreshCapacity(state);
      }

      if (action === 0 || action === 1) {
        const kind = buildPool[Math.floor(rng() * buildPool.length)]!;
        const spot = findSpot(state, kind, rng);
        if (spot && placeBuilding(state, kind, spot.x, spot.y)) {
          counts.build++;
          // Finish any construction sites half the time.
          if (state.sites.length > 0 && rng() < 0.5) stepEconomy(state, 120);
        }
      } else if (action === 2) {
        // Clear either a wild tree (to seed regrowth) or a removable player building.
        const preferWild = counts.regrow < 2 || rng() < 0.5;
        const candidates = state.buildings.filter((b) =>
          BUILDINGS[b.kind].removable !== false
          && !onWildLand(state, b)
          && (preferWild ? (b.id < state.wildBelow && (b.kind === 'tree_oak' || b.kind === 'tree_pine' || b.kind === 'tree_birch')) : b.id >= state.wildBelow),
        );
        if (candidates.length > 0) {
          const target = candidates[Math.floor(rng() * candidates.length)]!;
          if (removeBuilding(state, target.id)) counts.clear++;
        }
      } else if (action === 3) {
        // Move a player building in edit mode (also check startEdit draft isolation).
        const movable = state.buildings.filter((b) => !fixedBy(state, b) && !BUILDINGS[b.kind].beside && !BUILDINGS[b.kind].onWater);
        if (movable.length > 0) {
          const target = movable[Math.floor(rng() * movable.length)]!;
          const draft = startEdit(state);
          expect(buildingIndex(draft.state)).not.toBe(buildingIndex(state));
          const spot = findSpot(state, target.construction?.kind ?? target.kind, rng);
          if (spot && applyLayout(state, [{ id: target.id, x: spot.x, y: spot.y }]) === null) {
            counts.move++;
          }
        }
      } else if (action === 4) {
        // Start an improvement and either cancel it or finish it.
        let upgradable = state.buildings.filter((b) => upgradeError(state, b) === null);
        if (upgradable.length === 0) {
          const spot = findSpot(state, 'cottage', rng);
          if (spot) {
            const c = placeBuilding(state, 'cottage', spot.x, spot.y);
            if (c) {
              counts.build++;
              upgradable = [c];
            }
          }
        }
        if (upgradable.length > 0) {
          const target = upgradable[Math.floor(rng() * upgradable.length)]!;
          if (upgradeBuilding(state, target.id) !== null) {
            assertCachesMatchFullScan(state);
            if (counts.cancelImprove === 0 || (counts.improve > 0 && rng() < 0.35)) {
              cancelImprovement(state, target.id);
              counts.cancelImprove++;
            } else {
              stepEconomy(state, 3600);
              counts.improve++;
            }
          }
        }
      } else if (action === 5) {
        // Regular local save/load (strict = false).
        const loaded = deserialize(serialize(state, Date.now()), false);
        expect(loaded).not.toBeNull();
        state = loaded!;
        counts.saveLoad++;
      } else if (action === 6) {
        // Cloud/backup restore (strict = true).
        const restored = deserialize(serialize(state, Date.now()), true);
        expect(restored).not.toBeNull();
        state = restored!;
        counts.cloudRestore++;
      } else if (action === 7) {
        // Advance time so felled wild trees grow back via stepConstruction.
        if (state.regrowth.length === 0) {
          const wildTree = state.buildings.find((b) =>
            b.id < state.wildBelow && !onWildLand(state, b)
            && (b.kind === 'tree_oak' || b.kind === 'tree_pine' || b.kind === 'tree_birch'),
          );
          if (wildTree && removeBuilding(state, wildTree.id)) counts.clear++;
        }
        if (state.regrowth.length > 0) {
          const beforeRegrow = state.regrowth.length;
          stepEconomy(state, TREE_REGROW_SECONDS + 2);
          if (state.regrowth.length < beforeRegrow) counts.regrow++;
        }
      } else if (action === 8) {
        // Buy a plot of land (does not bump state.rev; onWildLand queries must still match).
        const buyable: number[] = [];
        for (let plot = 0; plot < PLOT_COUNT; plot++) {
          if (landError(state, plot) === null) buyable.push(plot);
        }
        if (buyable.length > 0) {
          const plot = buyable[Math.floor(rng() * buyable.length)]!;
          if (buyPlot(state, plot) !== null) counts.buyPlot++;
        }
      } else if (action === 9) {
        // Learn a technology (changes storeMore, comfortMore, reachMore, helpMore, yieldMore).
        const nextTech = TECH_ORDER.find((t) => !state.known.has(t));
        if (nextTech) {
          learn(state, nextTech);
          counts.learn++;
        }
      }

      assertCachesMatchFullScan(state);
    }

    expect(counts.build).toBeGreaterThan(0);
    expect(counts.clear).toBeGreaterThan(0);
    expect(counts.move).toBeGreaterThan(0);
    expect(counts.improve).toBeGreaterThan(0);
    expect(counts.cancelImprove).toBeGreaterThan(0);
    expect(counts.saveLoad).toBeGreaterThan(0);
    expect(counts.cloudRestore).toBeGreaterThan(0);
    expect(counts.regrow).toBeGreaterThan(0);
    expect(counts.buyPlot).toBeGreaterThan(0);
    expect(counts.learn).toBeGreaterThan(0);
  });

  it('produces identical state checksums and valid caches across 1-hour runs on two seeds', () => {
    const catalog = buildCatalog();
    const spec = defaultStrategies(1, 24, 24)[0]!;
    for (const seed of [101, 202]) {
      const a = newGame(seed);
      const b = newGame(seed);
      runStrategy(spec, catalog, seed, a);
      runStrategy(spec, catalog, seed, b);
      expect(stateDigest(a)).toBe(stateDigest(b));
      assertCachesMatchFullScan(a);
      const reloaded = deserialize(serialize(a, Date.now()), true);
      expect(reloaded).not.toBeNull();
      assertCachesMatchFullScan(reloaded!);
      expect(a.buildings.length).toBeGreaterThan(1000);
      expect(a.population).toBeGreaterThan(0);
    }
  });

  it('keeps coast and river row caches consistent across seeds, water versions, and headlands', () => {
    const villages: CoastVillage[] = [
      { seed: 101, waterVersion: SEA_VERSION, headlands: 0 },
      { seed: 202, waterVersion: SEA_VERSION, headlands: 0 },
      { seed: 303, waterVersion: 2, headlands: 0 },
      { seed: 303, waterVersion: 2, headlands: 0x55 },
      { seed: 404, waterVersion: 2, headlands: NO_SEA },
      { seed: 505, waterVersion: SEA_VERSION, headlands: 0 },
    ];
    // First pass populates caches; second pass interleaves villages and checks exact repeatability.
    const snap = (v: CoastVillage): number[] => {
      const out: number[] = [...coastRows(v)];
      for (let y = -70; y <= 170; y += 7) {
        out.push(coastAt(v, y), coastRow(y, v.seed));
        for (const x of [60, 75, 85, 92, 95]) {
          out.push(seaAt(v, x, y) ? 1 : 0, riverAt(v, x, y) ? 1 : 0, mouthRiverTile(x, y, v.seed) ? 1 : 0);
        }
      }
      return out;
    };
    const first = villages.map(snap);
    const second = villages.slice().reverse().map(snap).reverse();
    expect(second).toEqual(first);
  });
});
