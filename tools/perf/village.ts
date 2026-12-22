// Builds a deterministic busy late-game village (~1,500 buildings, ~100
// villagers, all four outer regions plus wild plots) using the real rules,
// for repeatable performance benchmarks and regression tests.

import {
  BASE_KIND, BUILDINGS, CROP_ORDER, MAP_H, MAP_W, MAX_LEVEL, PLOT_COUNT,
  TICK, WEATHER_BLEND_SECONDS, WEATHER_SPELL_SECONDS,
  isKind, type BuildingKind, type CropKind,
} from '../../src/sim/defs';
import { spawnCitizen } from '../../src/sim/citizens';
import { serialize, type SaveData } from '../../src/sim/save';
import { recompute, settleNeeds, step } from '../../src/sim/sim';
import {
  TOWNHALL_X, TOWNHALL_Y, newGame, placeBuilding, placementError,
  plantCrop, plotColumn, plotRow, refreshCapacity, regionAt, removeBuilding, tileIndex, townHall,
  type Building, type GameState,
} from '../../src/sim/state';
import { emptySky, skyAt, spellAt, spellWeather, timeOfDay, weatherAt } from '../../src/sim/weather';

export const BENCH_SEED = 424242;
export const TARGET_BUILDINGS = 1500;
export const TARGET_VILLAGERS = 100;

export interface WeatherTimes {
  clearDay: number;
  night: number;
  heavyRain: number;
}

/** Deterministic hash in [0, 1) for layout choices. */
function pick(a: number, b: number, salt: number): number {
  let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(salt, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2654435761);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Finds deterministic game times (mid-spell, no blend) for clear day, clear night and heavy rain. */
export function weatherTimes(seed: number): WeatherTimes {
  let clearDay = -1;
  let night = -1;
  let heavyRain = -1;
  const sky = emptySky();
  const safeOffset = (WEATHER_SPELL_SECONDS - WEATHER_BLEND_SECONDS) * 0.5;
  for (let k = 2; k < 400 && (clearDay < 0 || night < 0 || heavyRain < 0); k++) {
    const base = k * WEATHER_SPELL_SECONDS + safeOffset;
    const kind = spellWeather(seed, k);
    for (let shift = -60; shift <= 60; shift += 15) {
      const time = base + shift;
      if (spellAt(time) !== k) continue;
      const probe = { seed, time, localClock: null };
      const tod = timeOfDay(probe);
      const w = weatherAt(probe);
      skyAt(probe, sky);
      if (clearDay < 0 && kind === 'clear' && w === 'clear' && tod >= 0.44 && tod <= 0.56) {
        clearDay = time;
      }
      if (night < 0 && kind === 'clear' && w === 'clear' && (tod <= 0.08 || tod >= 0.92)) {
        night = time;
      }
      if (heavyRain < 0 && (kind === 'storm' || kind === 'rain') && sky.rain >= 0.72 && tod >= 0.38 && tod <= 0.62) {
        heavyRain = time;
      }
    }
  }
  if (clearDay < 0 || night < 0 || heavyRain < 0) {
    throw new Error(`Could not find weather times for seed ${seed}: ${JSON.stringify({ clearDay, night, heavyRain })}`);
  }
  return { clearDay, night, heavyRain };
}

/** The levels of a building up to this kind, the first first. */
function levelsTo(kind: BuildingKind): BuildingKind[] {
  const levels = [BASE_KIND[kind]];
  while (levels.at(-1) !== kind) levels.push(BUILDINGS[levels.at(-1)!].upgradeTo!);
  return levels;
}

function tryPlace(state: GameState, kind: BuildingKind, x: number, y: number): Building | null {
  if (placementError(state, kind, x, y) !== null) return null;
  return placeBuilding(state, kind, x, y);
}

/**
 * Builds a realistic, deterministic busy village:
 * - ~1,500 buildings (homes, farms, pens, markets, windmills, lamps, fences, roads, decor, wild trees/rocks, all 4 outer regions)
 * - ~100 villagers out walking
 * - 60 of 64 plots owned (all 4 outer regions active, 4 corners left wild so wild-land shader and signposts run)
 */
export function buildBenchmarkVillage(seed = BENCH_SEED): GameState {
  const state = newGame(seed);
  state.level = MAX_LEVEL;
  state.coins = 5_000_000;
  state.food = 10_000;
  state.xp = 100_000;
  state.quest = 30;
  // Everything below costs wood or stone; what is left of it goes at the end.
  state.wood = state.stone = 1e6;

  // Own 60 of 64 plots: all valley and all 4 outer regions, leaving the 4 far corners wild
  // so wild-land shading and land signposts stay exercised too.
  for (let p = 0; p < PLOT_COUNT; p++) {
    const px = plotColumn(p);
    const py = plotRow(p);
    const corner = (px === 0 || px === 7) && (py === 0 || py === 7);
    state.owned[p] = corner ? 0 : 1;
  }

  // A steam town (see ERAS), so everything the village builds below is open: its hall is
  // raised directly, since the benchmark does not play its way to the era's needs.
  const hall = townHall(state);
  if (hall) {
    hall.kind = 'townhall_4';
    state.rev++;
    refreshCapacity(state);
  }

  // Clear scattered wild trees/rocks inside the central valley to make realistic
  // village clearings so total buildings (village + remaining wilds) land near TARGET_BUILDINGS.
  for (let i = state.buildings.length - 1; i >= 0; i--) {
    const b = state.buildings[i]!;
    if (b.id >= state.wildBelow) continue;
    if (isKind(b.kind, 'townhall')) continue;
    const dx = Math.abs(b.x - (TOWNHALL_X + 1));
    const dy = Math.abs(b.y - (TOWNHALL_Y + 1));
    if (dx <= 28 && dy <= 28 && pick(b.x, b.y, 99) < 0.72) {
      removeBuilding(state, b.id);
    }
  }

  // Lay main roads across the valley from the town hall in four directions.
  const cx = TOWNHALL_X + 1;
  const cy = TOWNHALL_Y + 1;
  for (let x = 14; x < MAP_W - 14; x++) {
    tryPlace(state, 'road', x, cy + 3);
    tryPlace(state, 'road', x, cy - 6);
    tryPlace(state, 'road', x, cy + 12);
  }
  for (let y = 14; y < MAP_H - 14; y++) {
    tryPlace(state, 'road', cx - 5, y);
    tryPlace(state, 'road', cx + 5, y);
    tryPlace(state, 'road', cx - 16, y);
    tryPlace(state, 'road', cx + 16, y);
  }

  // Place outer-region buildings in all four regions.
  const placeInRegion = (kind: BuildingKind, target: number): number => {
    const def = BUILDINGS[kind];
    let placed = 0;
    for (let y = 1; y < MAP_H - def.h && placed < target; y++) {
      for (let x = 1; x < MAP_W - def.w && placed < target; x++) {
        if (def.region && regionAt(x, y) !== def.region) continue;
        if (tryPlace(state, kind, x, y)) placed++;
      }
    }
    return placed;
  };
  placeInRegion('quarry', 4);
  placeInRegion('mine', 2);
  placeInRegion('fishing_dock', 4);
  placeInRegion('forager_hut', 4);
  placeInRegion('beehive', 6);
  placeInRegion('caravan_stop', 2);

  // Place core village buildings in concentric rings around the town hall.
  const homes: Building[] = [];
  const fields: Building[] = [];
  /** Rings of `kind`, `behind` so many levels behind the village's age (a new one is up to date). */
  const placeRing = (kind: BuildingKind, count: number, minR: number, maxR: number, stride = 3, behind = 0): Building[] => {
    const out: Building[] = [];
    for (let r = minR; r <= maxR && out.length < count; r += stride) {
      for (let dy = -r; dy <= r && out.length < count; dy += stride) {
        for (let dx = -r; dx <= r && out.length < count; dx += stride) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) < r - stride + 1) continue;
          const b = tryPlace(state, kind, cx + dx, cy + dy);
          if (!b) continue;
          const levels = levelsTo(b.construction?.kind ?? b.kind);
          const kindThen = levels[Math.max(0, levels.length - 1 - behind)]!;
          if (b.construction) b.construction.kind = kindThen;
          else b.kind = kindThen;
          state.rev++;
          out.push(b);
        }
      }
    }
    return out;
  };

  // Homes of three ages, with beds for a little more than TARGET_VILLAGERS.
  homes.push(...placeRing('cottage', 6, 5, 22, 3, 0)); // 6 * 10 = 60
  homes.push(...placeRing('cottage', 6, 6, 26, 3, 2)); // 6 * 6 = 36
  homes.push(...placeRing('cottage', 4, 8, 30, 3, 3)); // 4 * 4 = 16

  // Services, workshops, animated buildings (windmills, banners, clock towers, taverns, markets).
  placeRing('market', 4, 4, 24, 4, 0);
  placeRing('market', 4, 8, 30, 4, 1);
  placeRing('tavern', 3, 5, 24, 4, 0);
  placeRing('tavern', 3, 8, 30, 4, 1);
  placeRing('bakery', 3, 5, 24, 4, 0);
  placeRing('workshop', 3, 6, 26, 4, 0);
  placeRing('windmill', 6, 8, 30, 4, 1);
  placeRing('barn', 4, 8, 30, 4, 0);
  placeRing('well', 10, 4, 30, 5, 0);
  placeRing('school', 2, 6, 24, 5, 1);
  placeRing('chapel', 2, 6, 24, 5, 1);
  placeRing('clock_tower', 2, 5, 20, 4, 1);
  placeRing('bandstand', 2, 6, 22, 4, 1);
  placeRing('festival_tent', 3, 8, 28, 5, 1);
  placeRing('pie_stall', 4, 6, 26, 4, 1);
  placeRing('maypole', 3, 7, 26, 5, 1);
  placeRing('fountain', 4, 5, 24, 5, 1);
  placeRing('garden', 6, 6, 28, 4, 1);

  // Animal pens so Herd renders chickens, sheep, cows and produce icons.
  placeRing('coop', 4, 10, 32, 4, 0);
  placeRing('coop', 4, 10, 34, 4, 1);
  placeRing('sheep_pen', 4, 12, 34, 5, 1);
  placeRing('cow_pen', 4, 12, 34, 5, 1);

  // Fields planted with a mix of ripe, mid-growth and sprout crops.
  fields.push(...placeRing('field', 48, 8, 34, 2, 1));

  // Bridges / jetties wherever valid along ponds/river.
  let bridges = 0;
  let jetties = 0;
  for (let y = 12; y < MAP_H - 12 && (bridges < 4 || jetties < 4); y++) {
    for (let x = 12; x < MAP_W - 12 && (bridges < 4 || jetties < 4); x++) {
      if (bridges < 4 && tryPlace(state, 'bridge', x, y)) bridges++;
      else if (jetties < 4 && tryPlace(state, 'jetty', x, y)) jetties++;
    }
  }

  // Fences, stone walls, hedges, lantern strings, lamps, bunting, and decor.
  for (let x = cx - 18; x <= cx + 18; x++) {
    tryPlace(state, 'fence', x, cy + 16);
    tryPlace(state, 'stone_wall', x, cy - 16);
    tryPlace(state, 'hedge', x, cy + 18);
    if (x % 3 === 0) tryPlace(state, 'lantern_string', x, cy + 4);
    if (x % 4 === 0) tryPlace(state, 'bunting', x, cy - 5);
  }
  for (let y = cy - 16; y <= cy + 16; y++) {
    tryPlace(state, 'fence', cx - 18, y);
    tryPlace(state, 'stone_wall', cx + 18, y);
  }

  // Street lamps and lantern posts for night glow coverage.
  placeRing('lamp', 40, 4, 34, 3, 0);
  placeRing('lantern_post', 40, 5, 34, 3, 0);

  // Fill remaining count up to TARGET_BUILDINGS with a realistic mix of decor, paths, fences and trees.
  const fillerKinds: BuildingKind[] = [
    'road', 'tree_oak', 'tree_pine', 'tree_birch', 'tree_apple', 'bush',
    'flowerbed', 'rose_bush', 'bench', 'haystack', 'scarecrow',
    'fence', 'hedge', 'lamp', 'barrel_stack', 'crate_stack', 'cart',
    'bunting', 'topiary', 'bird_bath', 'sundial', 'picnic_blanket',
  ];
  for (let y = 2; y < MAP_H - 2 && state.buildings.length < TARGET_BUILDINGS; y++) {
    for (let x = 2; x < MAP_W - 2 && state.buildings.length < TARGET_BUILDINGS; x++) {
      const i = tileIndex(x, y);
      if (state.water[i] || state.grid[i]) continue;
      if (pick(x, y, 17) > 0.32) continue;
      const kind = fillerKinds[Math.floor(pick(x, y, 31) * fillerKinds.length)]!;
      tryPlace(state, kind, x, y);
    }
  }

  // Set deterministic midday clear weather before planting & spawning villagers.
  const times = weatherTimes(seed);
  state.time = times.clearDay;

  // Plant crops across all fields: half ripe (triggers icons), quarter mid, quarter sprout.
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i]!;
    const crop: CropKind = CROP_ORDER[i % CROP_ORDER.length]!;
    plantCrop(state, f.id, crop);
    if (f.crop) {
      const grow = i % 2 === 0 ? 1.05 : i % 4 === 1 ? 0.55 : 0.1;
      // Backdate plantedAt using crop grow time so stages stay consistent.
      f.crop.plantedAt = Math.max(0, state.time - grow * 600);
    }
  }

  // Make half the pens ready to collect so produce icons appear.
  let penIdx = 0;
  for (const b of state.buildings) {
    if (!BUILDINGS[b.kind].produce) continue;
    b.batchStart = penIdx++ % 2 === 0 ? Math.max(0, state.time - 1000) : state.time;
  }

  // Populate ~TARGET_VILLAGERS across homes.
  let spawned = 0;
  for (const h of homes) {
    const cap = BUILDINGS[h.kind].housing ?? 0;
    while (h.residents < cap && spawned < TARGET_VILLAGERS) {
      h.residents++;
      h.happiness = 88;
      const c = spawnCitizen(state, h);
      // Stagger wake timers so villagers quickly head out onto the paths.
      c.timer = (spawned % 10) * 0.2;
      spawned++;
    }
  }

  // Park merchant and caravan on the map so their models/crates/icons are active too.
  state.merchant.leavesAt = state.time + 1800;
  state.merchant.nextAt = state.time + 10000;
  state.merchant.deal = { take: 'food', takes: 48, give: 'wood', gives: 6 };

  recompute(state);
  settleNeeds(state);

  // Step 25 seconds of simulation so citizens are out walking on roads and orders exist.
  for (let t = 0; t < 25; t += TICK) {
    step(state, TICK);
  }
  // Trim excess wilds past TARGET_BUILDINGS so building count stays ~1,500.
  for (let i = state.buildings.length - 1; i >= 0 && state.buildings.length > TARGET_BUILDINGS; i--) {
    const b = state.buildings[i]!;
    if (b.id < state.wildBelow && !isKind(b.kind, 'townhall')) removeBuilding(state, b.id);
  }
  // Reset time cleanly to clearDay (keeping citizens' positions and crops).
  state.events.length = 0;
  state.coins = 50_000;
  state.wood = state.stone = 80;
  state.food = Math.max(state.food, 2000);

  return state;
}

/**
 * Moves the village's clock to `targetTime` (clearing `localClock`) while
 * shifting every crop, production batch and trader timer by the same delta.
 * Changing weather or time of day then leaves crop stages, pen readiness and
 * trader presence identical, so render counts isolate the sky and weather.
 */
export function shiftVillageTime(state: GameState, targetTime: number): void {
  const delta = targetTime - state.time;
  state.time = targetTime;
  state.localClock = null;
  if (delta === 0) return;
  for (const b of state.buildings) {
    if (b.crop) b.crop.plantedAt += delta;
    if (b.batchStart > 0) b.batchStart += delta;
  }
  if (state.merchant.leavesAt > 0) state.merchant.leavesAt += delta;
  if (state.merchant.nextAt > 0) state.merchant.nextAt += delta;
  if (state.caravan.leavesAt > 0) state.caravan.leavesAt += delta;
  if (state.caravan.nextAt > 0) state.caravan.nextAt += delta;
}

export function buildBenchmarkSave(seed = BENCH_SEED, now = 1700000000000): {
  save: SaveData;
  summary: { buildings: number; villagers: number; ownedPlots: number; seed: number; times: WeatherTimes };
} {
  const state = buildBenchmarkVillage(seed);
  const times = weatherTimes(seed);
  const save = serialize(state, now);
  return {
    save,
    summary: {
      buildings: state.buildings.length,
      villagers: state.citizens.length,
      ownedPlots: state.owned.reduce((a, v) => a + v, 0),
      seed,
      times,
    },
  };
}
