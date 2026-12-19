// Game state and the player's direct actions (place, remove, plant, harvest).
// Pure data and logic: nothing here touches the DOM or the renderer.

import {
  BASE_STORAGE, BUILDINGS, CROPS, LEVEL_XP, MAP_H, MAP_W, MAX_HARVEST_BONUS, MAX_LEVEL, REFUND,
  START_COINS, START_FOOD, SURPLUS_PRICE,
  type BuildingKind, type CropKind, type NeedKind,
} from './defs';

export interface Crop {
  kind: CropKind;
  /** Game time (seconds) when it was planted. */
  plantedAt: number;
}

export type Needs = Record<NeedKind, number>;

export interface Building {
  id: number;
  kind: BuildingKind;
  /** Tile of the corner with the smallest x and y. */
  x: number;
  y: number;
  crop: Crop | null;
  /** Pens only: game time (seconds) when the batch now being made was started. */
  batchStart: number;
  // The rest is only meaningful for homes.
  residents: number;
  happiness: number;
  needs: Needs;
  moveTimer: number;
  leaveTimer: number;
}

export type CitizenState = 'home' | 'going' | 'visiting' | 'returning';

export interface Citizen {
  id: number;
  /** Home building id, or 0 for a stress-test walker. */
  home: number;
  /** Position in tile units; the centre of tile (3, 4) is (3.5, 4.5). */
  x: number;
  y: number;
  /** Position one step ago, for smooth drawing between steps. */
  px: number;
  py: number;
  dirX: number;
  dirY: number;
  path: number[];
  pi: number;
  state: CitizenState;
  timer: number;
  dest: number;
  tint: number;
  hidden: boolean;
  walking: boolean;
}

export type GameEvent =
  | { type: 'levelup'; level: number }
  | { type: 'movein'; building: number }
  | { type: 'leave'; building: number }
  | { type: 'quest'; text: string; reward: number };

export interface Stats {
  planted: number;
  harvested: number;
  built: number;
  /** Homes improved in place. */
  upgraded: number;
  /** Times the player collected from a pen of animals. */
  collected: number;
}

export interface GameState {
  seed: number;
  rng: number;
  /** Game time in seconds. Keeps running (capped) while the game is closed. */
  time: number;
  coins: number;
  food: number;
  xp: number;
  level: number;
  nextId: number;
  buildings: Building[];
  byId: Map<number, Building>;
  /** Building id occupying each tile, 0 when empty. */
  grid: Int32Array;
  /** 1 where the tile is water. */
  water: Uint8Array;
  citizens: Citizen[];
  /** Bumps whenever a building is added or removed. */
  rev: number;
  derivedRev: number;
  population: number;
  housing: number;
  jobs: number;
  storage: number;
  harvestBonus: number;
  happiness: number;
  quest: number;
  stats: Stats;
  events: GameEvent[];
  coinFrac: number;
  needsTimer: number;
  /** Ids of buildings villagers like to walk to. Derived. */
  places: number[];
  /**
   * Everything with an id below this grew wild when the valley was made
   * (trees, rocks). The player did not pay for it, so clearing it pays nothing.
   */
  wildBelow: number;
}

export const tileIndex = (x: number, y: number): number => y * MAP_W + x;
export const inBounds = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < MAP_W && y < MAP_H;

/** Deterministic random number in [0, 1); advances the state's generator. */
export function random(state: { rng: number }): number {
  let t = (state.rng = (state.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Deterministic hash of a tile to [0, 1). Used for terrain, never for gameplay rolls. */
export function hash2(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth noise in [0, 1) with features about `scale` tiles wide. */
export function smoothNoise(x: number, y: number, scale: number, seed: number): number {
  const fx = x / scale;
  const fy = y / scale;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const a = hash2(x0, y0, seed);
  const b = hash2(x0 + 1, y0, seed);
  const c = hash2(x0, y0 + 1, seed);
  const d = hash2(x0 + 1, y0 + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

const PONDS = [
  { cx: 36.5, cy: 11.5, rx: 5.4, ry: 3.7 },
  { cx: 9.5, cy: 37.5, rx: 3.6, ry: 2.7 },
];

export function createWater(seed: number): Uint8Array {
  const water = new Uint8Array(MAP_W * MAP_H);
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      for (const p of PONDS) {
        const dx = (x + 0.5 - p.cx) / p.rx;
        const dy = (y + 0.5 - p.cy) / p.ry;
        if (dx * dx + dy * dy + (hash2(x, y, seed) - 0.5) * 0.3 < 1) water[tileIndex(x, y)] = 1;
      }
    }
  }
  return water;
}

function emptyNeeds(): Needs {
  return { food: 0, water: 0, jobs: 0, market: 0, beauty: 0 };
}

function makeBuilding(id: number, kind: BuildingKind, x: number, y: number): Building {
  return {
    id, kind, x, y, crop: null, batchStart: 0,
    residents: 0, happiness: 50, needs: emptyNeeds(), moveTimer: 0, leaveTimer: 0,
  };
}

function occupy(state: GameState, b: Building, value: number): void {
  const def = BUILDINGS[b.kind];
  for (let dy = 0; dy < def.h; dy++) {
    for (let dx = 0; dx < def.w; dx++) state.grid[tileIndex(b.x + dx, b.y + dy)] = value;
  }
}

/** Adds a building with no checks and no cost. Used by new-game setup and loading. */
export function insertBuilding(state: GameState, kind: BuildingKind, x: number, y: number, id?: number): Building {
  const b = makeBuilding(id ?? state.nextId++, kind, x, y);
  // A pen starts its first batch the moment it is built.
  b.batchStart = state.time;
  state.buildings.push(b);
  state.byId.set(b.id, b);
  occupy(state, b, b.id);
  state.rev++;
  return b;
}

export function emptyState(seed: number): GameState {
  return {
    seed, rng: seed | 0, time: 0,
    coins: START_COINS, food: START_FOOD, xp: 0, level: 1, nextId: 1,
    buildings: [], byId: new Map(), grid: new Int32Array(MAP_W * MAP_H),
    water: createWater(seed), citizens: [],
    rev: 1, derivedRev: 0,
    population: 0, housing: 0, jobs: 0, storage: BASE_STORAGE, harvestBonus: 0,
    happiness: 50, quest: 0, stats: { planted: 0, harvested: 0, built: 0, upgraded: 0, collected: 0 },
    events: [], coinFrac: 0, needsTimer: 0, places: [], wildBelow: 0,
  };
}

export const TOWNHALL_X = Math.floor(MAP_W / 2) - 2;
export const TOWNHALL_Y = Math.floor(MAP_H / 2) - 2;

export function newGame(seed: number): GameState {
  const state = emptyState(seed);
  insertBuilding(state, 'townhall', TOWNHALL_X, TOWNHALL_Y);

  const cx = MAP_W / 2;
  const cy = MAP_H / 2;
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const i = tileIndex(x, y);
      if (state.water[i] || state.grid[i]) continue;
      // Keep a clearing around the town hall for the player's first buildings.
      const fromCentre = Math.max(Math.abs(x + 0.5 - cx), Math.abs(y + 0.5 - cy));
      if (fromCentre < 7.5) continue;
      const edge = Math.min(x, y, MAP_W - 1 - x, MAP_H - 1 - y);
      const forest = smoothNoise(x, y, 6, state.seed + 11);
      let chance = forest > 0.6 ? 0.42 : 0.012;
      if (edge < 3) chance += 0.2;
      const roll = hash2(x, y, state.seed + 23);
      if (roll < chance) {
        const pine = smoothNoise(x, y, 9, state.seed + 37) > 0.5;
        // Among the broadleaf woods, the odd birch.
        const birch = !pine && hash2(x, y, state.seed + 53) < 0.22;
        insertBuilding(state, pine ? 'tree_pine' : birch ? 'tree_birch' : 'tree_oak', x, y);
      } else if (roll > 0.992) {
        insertBuilding(state, 'rock', x, y);
      }
    }
  }
  state.wildBelow = state.nextId;
  return state;
}

export type PlaceError = 'bounds' | 'water' | 'occupied' | 'coins' | 'level';

/** Why `kind` cannot go at (x, y), or null when it can. */
export function placementError(state: GameState, kind: BuildingKind, x: number, y: number, free = false): PlaceError | null {
  const def = BUILDINGS[kind];
  if (!inBounds(x, y) || !inBounds(x + def.w - 1, y + def.h - 1)) return 'bounds';
  for (let dy = 0; dy < def.h; dy++) {
    for (let dx = 0; dx < def.w; dx++) {
      const i = tileIndex(x + dx, y + dy);
      if (state.water[i]) return 'water';
      if (state.grid[i]) return 'occupied';
    }
  }
  if (!free) {
    if (state.level < def.level) return 'level';
    if (state.coins < def.cost) return 'coins';
  }
  return null;
}

/**
 * Totals that follow directly from which buildings exist. Refreshed at once
 * when the player builds or clears, so a harvest in the same moment already
 * counts the new barn or windmill.
 */
export function refreshCapacity(state: GameState): void {
  let housing = 0;
  let jobs = 0;
  let storage = BASE_STORAGE;
  let bonus = 0;
  for (const b of state.buildings) {
    const def = BUILDINGS[b.kind];
    housing += def.housing ?? 0;
    jobs += def.jobs ?? 0;
    storage += def.storage ?? 0;
    bonus += def.harvestBonus ?? 0;
  }
  state.housing = housing;
  state.jobs = jobs;
  state.storage = storage;
  state.harvestBonus = Math.min(bonus, MAX_HARVEST_BONUS);
}

export function placeBuilding(state: GameState, kind: BuildingKind, x: number, y: number): Building | null {
  if (placementError(state, kind, x, y)) return null;
  const def = BUILDINGS[kind];
  state.coins -= def.cost;
  state.stats.built++;
  const b = insertBuilding(state, kind, x, y);
  refreshCapacity(state);
  addXp(state, def.xp);
  return b;
}

/** Coins the player gets back for clearing a building: part of its cost, or nothing for what grew wild. */
export function refundOf(state: GameState, b: Building): number {
  if (b.id < state.wildBelow) return 0;
  return Math.floor(BUILDINGS[b.kind].cost * REFUND);
}

/** Removes a building and returns the coins refunded, or null if it cannot be removed. */
export function removeBuilding(state: GameState, id: number): number | null {
  const b = state.byId.get(id);
  if (!b) return null;
  const def = BUILDINGS[b.kind];
  if (def.removable === false) return null;
  occupy(state, b, 0);
  state.byId.delete(id);
  state.buildings.splice(state.buildings.indexOf(b), 1);
  if (b.residents > 0) {
    state.citizens = state.citizens.filter((c) => c.home !== id);
    state.population -= b.residents;
  }
  const refund = refundOf(state, b);
  state.coins += refund;
  state.rev++;
  refreshCapacity(state);
  // Food that no longer fits (a barn was cleared) is sold, as at harvest.
  if (state.food > state.storage) {
    state.coins += Math.round((state.food - state.storage) * SURPLUS_PRICE);
    state.food = state.storage;
  }
  return refund;
}

export type UpgradeError = 'top' | 'level' | 'coins';

/** Coins it costs to improve a building of this kind, or null when it cannot be improved. */
export function upgradePrice(kind: BuildingKind): number | null {
  const next = BUILDINGS[kind].upgradeTo;
  return next ? BUILDINGS[next].cost - BUILDINGS[kind].cost : null;
}

/** Why a building cannot be improved right now, or null when it can. */
export function upgradeError(state: GameState, b: Building): UpgradeError | null {
  const next = BUILDINGS[b.kind].upgradeTo;
  if (!next) return 'top';
  if (state.level < BUILDINGS[next].level) return 'level';
  if (state.coins < upgradePrice(b.kind)!) return 'coins';
  return null;
}

/**
 * Improves a building in place: same spot, same villagers, the next kind up.
 * Returns the coins spent, or null if it could not be done.
 */
export function upgradeBuilding(state: GameState, id: number): number | null {
  const b = state.byId.get(id);
  if (!b || upgradeError(state, b)) return null;
  const price = upgradePrice(b.kind)!;
  const next = BUILDINGS[b.kind].upgradeTo!;
  state.coins -= price;
  b.kind = next;
  state.stats.upgraded++;
  state.rev++;
  refreshCapacity(state);
  addXp(state, BUILDINGS[next].xp);
  return price;
}

export function buildingAt(state: GameState, x: number, y: number): Building | null {
  if (!inBounds(x, y)) return null;
  const id = state.grid[tileIndex(x, y)];
  return id ? state.byId.get(id) ?? null : null;
}

/** Growth from 0 (just planted) to 1 (ripe). */
export function cropProgress(state: GameState, b: Building): number {
  if (!b.crop) return 0;
  return Math.min(1, Math.max(0, (state.time - b.crop.plantedAt) / CROPS[b.crop.kind].growTime));
}

/** 0 = empty, 1 = sprout, 2 = growing, 3 = ripe. */
export function cropStage(state: GameState, b: Building): 0 | 1 | 2 | 3 {
  if (!b.crop) return 0;
  const p = cropProgress(state, b);
  return p >= 1 ? 3 : p >= 0.3 ? 2 : 1;
}

export type PlantError = 'notfield' | 'busy' | 'coins' | 'level';

export function plantError(state: GameState, b: Building | null, kind: CropKind): PlantError | null {
  if (!b || b.kind !== 'field') return 'notfield';
  if (b.crop) return 'busy';
  const def = CROPS[kind];
  if (state.level < def.level) return 'level';
  if (state.coins < def.cost) return 'coins';
  return null;
}

export function plantCrop(state: GameState, id: number, kind: CropKind): boolean {
  const b = state.byId.get(id) ?? null;
  if (plantError(state, b, kind) || !b) return false;
  state.coins -= CROPS[kind].cost;
  b.crop = { kind, plantedAt: state.time };
  state.stats.planted++;
  return true;
}

export interface HarvestResult {
  crop: CropKind;
  food: number;
  coins: number;
  xp: number;
}

export function harvestCrop(state: GameState, id: number): HarvestResult | null {
  const b = state.byId.get(id);
  if (!b || !b.crop || cropStage(state, b) !== 3) return null;
  const def = CROPS[b.crop.kind];
  const food = Math.round(def.food * (1 + state.harvestBonus));
  let coins = def.coins;
  state.food += food;
  // Whatever does not fit in storage is sold on the spot.
  if (state.food > state.storage) {
    coins += Math.round((state.food - state.storage) * SURPLUS_PRICE);
    state.food = state.storage;
  }
  state.coins += coins;
  state.stats.harvested++;
  const result: HarvestResult = { crop: b.crop.kind, food, coins, xp: def.xp };
  b.crop = null;
  addXp(state, def.xp);
  return result;
}

// ---- Animals ----------------------------------------------------------------

/** How far a pen's current batch has come, from 0 (just started) to 1 (ready). 0 for anything else. */
export function produceProgress(state: GameState, b: Building): number {
  const produce = BUILDINGS[b.kind].produce;
  if (!produce) return 0;
  return Math.min(1, Math.max(0, (state.time - b.batchStart) / produce.seconds));
}

/** True when a pen has a finished batch waiting to be collected. */
export function produceReady(state: GameState, b: Building): boolean {
  const produce = BUILDINGS[b.kind].produce;
  return !!produce && state.time - b.batchStart >= produce.seconds;
}

export interface CollectResult {
  kind: BuildingKind;
  food: number;
  coins: number;
  xp: number;
}

/** Collects a pen's finished batch and starts the next one at once. */
export function collectProduce(state: GameState, id: number): CollectResult | null {
  const b = state.byId.get(id);
  if (!b || !produceReady(state, b)) return null;
  const produce = BUILDINGS[b.kind].produce!;
  // The windmill only helps crops.
  const food = produce.food;
  let coins = produce.coins;
  state.food += food;
  // Whatever does not fit in storage is sold on the spot, as at harvest.
  if (state.food > state.storage) {
    coins += Math.round((state.food - state.storage) * SURPLUS_PRICE);
    state.food = state.storage;
  }
  state.coins += coins;
  state.stats.collected++;
  b.batchStart = state.time;
  addXp(state, produce.xp);
  return { kind: b.kind, food, coins, xp: produce.xp };
}

export function xpForLevel(level: number): number {
  return LEVEL_XP[Math.min(level, MAX_LEVEL) - 1]!;
}

export function addXp(state: GameState, amount: number): void {
  state.xp += amount;
  while (state.level < MAX_LEVEL && state.xp >= xpForLevel(state.level + 1)) {
    state.level++;
    state.events.push({ type: 'levelup', level: state.level });
  }
}

/** Centre of a building in tile units. */
export function centreOf(b: Building): { x: number; y: number } {
  const def = BUILDINGS[b.kind];
  return { x: b.x + def.w / 2, y: b.y + def.h / 2 };
}
