// The sea and villages from before it. The saves were made by the game as it was
// on 22 December 2026 (the balance bot's attentive player at 1, 3 and 8 hours),
// before there was a sea. Nothing in them may be lost.
import { describe, expect, it } from 'vitest';
import { HARBOUR_Y, NO_SEA } from '../src/sim/coast';
import { BASE_KIND, BUILDINGS, CROPS, ERAS, FISH_ORDER, MAP_H, MAP_W, OLD_CROPS, PLOTS_X, PLOTS_Y, PLOT_COUNT, PLOT_MIN_LAND, PLOT_SIZE, START_PLOT_X, START_PLOT_Y, WATER_VERSION, type BuildingKind } from '../src/sim/defs';
import { groundFor } from '../src/sim/places';
import { decodeBackup, deserialize, encodeBackupSync, serialize, type SaveData } from '../src/sim/save';
import { regionEra } from '../src/sim/eras';
import { bySea, harbourPlots, inSea } from '../src/sim/shore';
import {
  besides, centreOf, createWater, emptyState, insertBuilding, newGame, placementError, plotBordersOwned, plotColumn, plotIndex, plotLand,
  plotOfTile, plotRow, refreshCapacity, regionAt, riverTile, tileIndex, townHall, type GameState,
} from '../src/sim/state';
import { activeFish, waterBodies, type Fish } from '../src/sim/water';
import { firstOf } from './helpers';

const FILES = import.meta.glob<string>('./fixtures/before-the-sea-*.json', { query: '?raw', import: 'default', eager: true });
const read = (name: string): SaveData => JSON.parse(FILES[`./fixtures/before-the-sea-${name}.json`]!) as SaveData;
const NAMES = ['1h', '3h', '8h'];
const SEEDS = [1, 42, 101, 202, 303, 777, 20261222];
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const load = (save: unknown, strict = false): GameState => {
  const state = deserialize(copy(save), strict);
  expect(state).not.toBeNull();
  return state!;
};
const beside = (state: GameState, b: { kind: BuildingKind; x: number; y: number }): boolean =>
  besides(state, 'water', b.x, b.y, BUILDINGS[b.kind].w, BUILDINGS[b.kind].h);

/** Everything the player had is there: what they built, their land, villagers, crops and canals, all dry. */
function keepsAll(old: SaveData, state: GameState): void {
  const before = emptyState(old.seed, old.wv ?? 1);
  for (const b of old.b) insertBuilding(before, firstOf(b[1]), b[2], b[3], b[0]);
  for (const [id, saved, x, y, residents, , crop, plantedAt] of old.b) {
    const kind = firstOf(saved);
    const b = state.byId.get(id);
    const def = BUILDINGS[kind];
    if (id < old.wb!) {
      // What grew wild goes only where the sea came, and never from the player's land.
      if (!b) expect(before.water[tileIndex(x, y)] === 0 && inSea(state, x, y, def.w, def.h) && !state.owned[plotIndex(Math.floor(x / PLOT_SIZE), Math.floor(y / PLOT_SIZE))]).toBe(true);
      continue;
    }
    // (Of what level it is today: tests/levels.test.ts.)
    expect(b && [BASE_KIND[b.kind], b.x, b.y, b.residents]).toEqual([kind, x, y, residents]);
    if (crop) {
      // Its crop may be one that is gone: then the field has the one it became, ripe at the same moment.
      const { now, growTime } = OLD_CROPS[crop]!;
      expect(b!.crop!.kind).toBe(now);
      expect(b!.crop!.plantedAt + CROPS[now].growTime, crop).toBeCloseTo(plantedAt + growTime, 6);
    }
    if (def.beside === 'water' && beside(before, b!)) expect(beside(state, b!), kind).toBe(true);
    for (let dy = 0; dy < def.h; dy++) {
      for (let dx = 0; dx < def.w; dx++) {
        expect(inSea(state, x + dx, y + dy), kind).toBe(false);
        expect(state.water[tileIndex(x + dx, y + dy)], kind).toBe(before.water[tileIndex(x + dx, y + dy)]);
      }
    }
  }
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const i = tileIndex(x, y);
      if (before.water[i] && !state.water[i]) expect.fail(`water gone at ${x},${y}`);
      const mine = state.owned[plotIndex(Math.floor(x / PLOT_SIZE), Math.floor(y / PLOT_SIZE))];
      if (mine && inSea(state, x, y)) expect.fail(`owned land under the sea at ${x},${y}`);
    }
  }
}

describe.each(NAMES)('a village from before the sea: %s', (name) => {
  const old = read(name);

  it('keeps everything, plainly and from the cloud alike', () => {
    for (const strict of [false, true]) {
      const state = load(old, strict);
      keepsAll(old, state);
      expect(serialize(state, 1).land).toEqual(old.land);
      expect([state.food, state.level, state.time, state.waterVersion]).toEqual([old.food, old.level, old.time, 2]);
      // The goods of that time are paid out (tests/old-saves.test.ts counts them).
      expect(state.coins).toBeGreaterThanOrEqual(old.coins);
    }
  });

  it('keeps everything with only some of the eastern land bought, and with a building on land that is not', () => {
    for (const keep of [0, 0b1, 0b1000, 0b10100, 0b11110111]) {
      const some = copy(old);
      const row = (dy: number): number => dy + PLOTS_Y / 2 - 1;
      const east = PLOTS_X / 2;
      some.land = some.land!.filter(([dx, dy]) => dx !== east || keep & (1 << row(dy)));
      const state = load(some);
      keepsAll(some, state);
      for (const [dx, dy] of some.land) if (dx === east) expect(state.headlands & (1 << row(dy))).toBeTruthy();
    }
  });

  it('is decided once: buying and building later changes nothing', () => {
    const state = load(old);
    state.owned.fill(1);
    const again = load(serialize(state, 1), true);
    expect(again.headlands).toBe(state.headlands);
    expect([...again.water]).toEqual([...state.water]);
    expect([...again.coast]).toEqual([...state.coast]);
  });
});

describe('the sea', () => {
  it('comes to a village that owns nothing in the east, beyond its river', () => {
    const state = load(read('1h'));
    expect(state.headlands).toBe(0);
    let sea = 0;
    for (let y = 0; y < MAP_H; y++) sea += Math.max(0, MAP_W - state.coast[y]!);
    expect(sea).toBeGreaterThan(80);
    // The pond, the brook and the river have the numbers they had, for the fish already caught.
    const before = waterBodies(createWater(state.seed, 2));
    waterBodies(state.water, state.waterRev, state.coast).slice(0, before.length)
      .forEach((b, i) => expect([...b.tiles]).toEqual([...before[i]!.tiles]));
  });

  it('gives a new village one river and one sea, with fish of their own', () => {
    for (const seed of SEEDS) {
      const state = newGame(seed);
      expect(state.waterVersion).toBe(WATER_VERSION);
      const bodies = waterBodies(state.water, state.waterRev, state.coast);
      expect(bodies.filter((b) => b.sea)).toHaveLength(1);
      expect(bodies.filter((b) => b.river)).toHaveLength(1);
      const fish: Fish[] = [];
      const kinds = new Set<string>();
      for (state.time = 0; state.time < 14400; state.time += 40) {
        const n = activeFish(state, fish);
        for (let i = 0; i < n; i++) if (fish[i]!.sea) kinds.add(fish[i]!.kind);
      }
      for (const kind of ['mackerel', 'cod', 'flounder']) expect(kinds, `seed ${seed}`).toContain(kind);
      for (const kind of ['trout', 'pike', 'eel', 'perch', 'carp']) expect(kinds).not.toContain(kind);
    }
  });

  it('leaves ground for everything that needs the water, on every plot of the shore for sale', () => {
    for (const seed of SEEDS) {
      const state = newGame(seed);
      state.owned.fill(0);
      const middle = (row: number): number => row * PLOT_SIZE + PLOT_SIZE / 2;
      for (let row = 1; row < PLOTS_Y - 1; row++) {
        // The mouth of the bay is open sea.
        if (plotLand(state, plotIndex(PLOTS_X - 1, row)) < PLOT_MIN_LAND) {
          expect(row).toBe(Math.floor(HARBOUR_Y / PLOT_SIZE));
          continue;
        }
        state.owned.fill(0);
        state.owned[plotIndex(PLOTS_X - 1, row)] = 1;
        for (const kind of ['fishing_dock', 'water_mill', 'boathouse'] as const) {
          expect(groundFor(state, kind, 90, middle(row)), `seed ${seed} row ${row} ${kind}`).not.toBeNull();
        }
      }
      // A jetty runs north to south, so it needs the shore to turn: the bay does, on both sides.
      state.owned.fill(1);
      let jetties = 0;
      for (let y = 30; y < 56; y++) for (let x = 60; x < 84; x++) if (placementError(state, 'jetty', x, y, true) === null && inSea(state, x, y, 1, 3)) jetties++;
      expect(jetties, `seed ${seed}`).toBeGreaterThan(5);
      const dock = { x: state.coast[24]! - 2, y: 24 };
      expect(bySea(state, dock.x, dock.y, 2, 2)).toBe(true);
    }
  });

  it('lies two plots from the hall, and every plot of the shore can be bought up to', () => {
    for (const seed of SEEDS) {
      const state = newGame(seed);
      const hall = centreOf(townHall(state)!);
      const tip = { x: state.coast[HARBOUR_Y]!, y: HARBOUR_Y + 0.5 };
      expect(Math.hypot(tip.x - hall.x, tip.y - hall.y)).toBeLessThan(1.5 * PLOT_SIZE);
      // The land a village starts with is all dry of the sea; the plot beside it has the head of the bay.
      for (let plot = 0; plot < PLOT_COUNT; plot++) if (state.owned[plot]) expect(plotLand(state, plot)).toBe(PLOT_SIZE ** 2);
      const head = plotOfTile(tip.x, HARBOUR_Y);
      expect(plotBordersOwned(state, head)).toBe(true);
      expect(plotLand(state, head)).toBeGreaterThan((PLOT_SIZE ** 2) / 2);
      // Bought one beside another, by the shortest way: how many plots it takes to each plot of the shore.
      const steps = new Map<number, number>();
      let edge = [...state.owned.keys()].filter((plot) => state.owned[plot]);
      for (const plot of edge) steps.set(plot, 0);
      while (edge.length > 0) {
        const next: number[] = [];
        for (const plot of edge) {
          const [px, py] = [plotColumn(plot), plotRow(plot)];
          for (const [x, y] of [[px - 1, py], [px + 1, py], [px, py - 1], [px, py + 1]] as const) {
            if (x < 0 || y < 0 || x >= PLOTS_X || y >= PLOTS_Y) continue;
            const other = plotIndex(x, y);
            if (steps.has(other) || plotLand(state, other) < PLOT_MIN_LAND) continue;
            steps.set(other, steps.get(plot)! + 1);
            next.push(other);
          }
        }
        edge = next;
      }
      for (let plot = 0; plot < PLOT_COUNT; plot++) expect(steps.has(plot)).toBe(plotLand(state, plot) >= PLOT_MIN_LAND);
      // The river's region is no further than it was: three plots.
      expect(Math.min(...[1, 2, 3, 4, 5, 6].map((row) => steps.get(plotIndex(PLOTS_X - 1, row)) ?? Infinity))).toBe(3);
    }
  });

  it('has room for a fishing dock on the bay, once the era that opens the river has come, and in a new village only', () => {
    for (const seed of SEEDS) {
      const state = newGame(seed);
      expect(harbourPlots(state)).toEqual([]);
      state.owned[plotIndex(START_PLOT_X + 2, START_PLOT_Y)] = 1;
      expect(harbourPlots(state)).toHaveLength(1);
      const at = (): { x: number; y: number } | null => groundFor(state, 'fishing_dock', 60, HARBOUR_Y);
      expect(at()).toBeNull();
      townHall(state)!.kind = ERAS[regionEra('river')]!.hall;
      state.rev++;
      refreshCapacity(state);
      const spot = at()!;
      expect(spot, `seed ${seed}`).not.toBeNull();
      expect(regionAt(spot.x - 1, spot.y - 1)).toBe('valley');
      // By the sea, not by just any water: never at the ponds or the brook.
      for (let y = 36; y < 60; y++) {
        for (let x = 36; x < 72; x++) if (placementError(state, 'fishing_dock', x, y, true) === null) expect(bySea(state, x, y, 2, 2)).toBe(true);
      }
      // What the river drives, and what grows in the forest, keep to their regions.
      expect(groundFor(state, 'water_mill', 60, HARBOUR_Y)).toBeNull();
      const dock = insertBuilding(state, 'fishing_dock', spot.x - 1, spot.y - 1);
      const again = load(serialize(state, 1), true);
      expect(again.byId.get(dock.id)?.kind).toBe('fishing_dock');
    }
    // A village from before the sea: only in the river's region, though the sea lies there too.
    const old = load(read('8h'));
    old.owned.fill(1);
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < 84; x++) expect(placementError(old, 'fishing_dock', x, y, true)).not.toBeNull();
  });

  it('takes the brook in at its full width, whatever the seed, and leaves room for a footbridge on the land a village starts with', () => {
    for (let seed = 1; seed <= 250; seed++) {
      const state = newGame(seed);
      const brook = waterBodies(state.water, state.waterRev, state.coast)
        .find((b) => !b.sea && !b.river && b.tiles.some((i) => i % MAP_W >= 58 && i < HARBOUR_Y * MAP_W))!;
      // Sides of its tiles that open on the sea: it is two tiles wide.
      let open = 0;
      for (const i of brook.tiles) {
        const [x, y] = [i % MAP_W, Math.floor(i / MAP_W)];
        for (const [dx, dy] of [[1, 0], [0, 1], [0, -1]] as const) if (inSea(state, x + dx, y + dy)) open++;
      }
      expect(open, `seed ${seed}`).toBeGreaterThanOrEqual(2);
      let bridges = 0;
      for (let y = 36; y < 60; y++) for (let x = 36; x < 60; x++) if (placementError(state, 'bridge', x, y, true) === null) bridges++;
      expect(bridges, `seed ${seed}`).toBeGreaterThan(0);
    }
  });

  it('leaves a new village at least as much of the valley to build on as before it came', () => {
    for (let seed = 1; seed <= 250; seed++) {
      const dry = (version: number): number => {
        const water = createWater(seed, version);
        let n = 0;
        for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) if (regionAt(x, y) === 'valley' && !water[tileIndex(x, y)]) n++;
        return n;
      };
      expect(dry(3), `seed ${seed}`).toBeGreaterThanOrEqual(dry(2));
    }
  });

  it('never moves the water of a village made before it: tile by tile as on 22 December 2026', () => {
    const sums: [seed: number, version: number, headlands: number, sum: string][] = [
      [1, 1, NO_SEA, '8b0eb97a'],
      [1, 2, NO_SEA, '37a9c371'],
      [1, 2, 0, '37911586'],
      [1, 2, 24, '3cf97cf0'],
      [42, 1, NO_SEA, '814e6899'],
      [42, 2, NO_SEA, 'ec2bd912'],
      [42, 2, 0, 'e4164369'],
      [42, 2, 24, '75e2ff05'],
      [20261222, 1, NO_SEA, 'cb8fbff2'],
      [20261222, 2, NO_SEA, '456f114a'],
      [20261222, 2, 0, 'e41cbe98'],
      [20261222, 2, 24, '87418cb9'],
    ];
    for (const [seed, version, headlands, sum] of sums) {
      let hash = 0x811c9dc5;
      for (const wet of createWater(seed, version, headlands)) hash = Math.imul(hash ^ wet, 0x01000193) >>> 0;
      expect(hash.toString(16), `seed ${seed}, version ${version}, headlands ${headlands}`).toBe(sum);
    }
  });

  it('is kept by a save and a backup code, which still refuse a building in it', async () => {
    const state = newGame(777);
    state.waterside.book = { minnow: 3, cod: 2, lanternjaw: 1 };
    state.waterside.taken.set(17, 99);
    const save = copy(serialize(state, 1));
    const again = load(save, true);
    expect([...again.water]).toEqual([...state.water]);
    expect(again.waterside.book).toEqual(state.waterside.book);
    expect([...again.waterside.taken]).toEqual([[17, 99]]);
    expect((await decodeBackup(encodeBackupSync(state, 1))).ok).toBe(true);
    save.b.push([state.nextId, 'well', MAP_W - 1, 30, 0, 50, 0, 0]);
    expect(deserialize(save, true)).toBeNull();
    expect(emptyState(1).headlands).toBe(NO_SEA);
  });
});

/** What an older game takes from a save and writes again: the fields and fish it knows. */
function throughOlderGame(save: SaveData): SaveData {
  const { sh: _dropped, ...rest } = copy(save);
  // It refuses these: a water version it does not know, fish it does not know, a tree growing back in the old river.
  expect(rest.wv).toBeLessThanOrEqual(2);
  const known = FISH_ORDER.slice(0, 10) as string[];
  for (const kind of Object.keys(rest.w!.b)) expect(known).toContain(kind);
  for (const entry of rest.w!.t) for (const n of entry) expect(Number.isSafeInteger(n) && n >= 0).toBe(true);
  const water = createWater(rest.seed, rest.wv);
  for (const [, , tile] of rest.trees!) expect(water[tile]).toBe(0);
  for (const [id, , x, y] of rest.b) if (id < rest.wb!) expect(water[tileIndex(x, y)], `wild at ${x},${y}`).toBe(0);
  return rest;
}

describe('an older game that meets a village with a sea', () => {
  it('can read it, and the village comes back with its sea and its sea fish', () => {
    for (const seed of SEEDS) {
      const state = newGame(seed);
      state.waterside.book = { trout: 1, mackerel: 4 };
      const back = load(throughOlderGame(serialize(state, 1)), true);
      expect([...back.water]).toEqual([...state.water]);
      expect([...back.coast]).toEqual([...state.coast]);
      expect(back.waterVersion).toBe(WATER_VERSION);
      expect(back.waterside.book).toEqual(state.waterside.book);
      expect(back.buildings.length).toBe(state.buildings.length);
    }
    for (const name of NAMES) {
      const state = load(read(name));
      const back = load(throughOlderGame(serialize(state, 1)), true);
      expect([...back.coast]).toEqual([...state.coast]);
    }
  });

  it('may build where the sea or the new river is: that ground stays land', () => {
    const state = newGame(101);
    state.owned.fill(1);
    const save = throughOlderGame(serialize(state, 1));
    let river = -1;
    for (let i = 80 * MAP_W; river < 0; i++) if (state.water[i] && !inSea(state, i % MAP_W, 80) && i % MAP_W > 84 && !riverTile(i % MAP_W, 80, 101)) river = i % MAP_W;
    save.b.push([state.nextId, 'well', MAP_W - 1, 30, 0, 50, 0, 0], [state.nextId + 1, 'well', river, 80, 0, 50, 0, 0]);
    save.nextId += 2;
    for (const strict of [false, true]) {
      const back = load(save, strict);
      expect(back.headlands).toBe(1 << 2);
      expect(back.water[tileIndex(MAP_W - 1, 30)]).toBe(0);
      expect(back.water[tileIndex(river, 80)]).toBe(0);
      expect(load(serialize(back, 1)).headlands).toBe(1 << 2);
    }
  });
});
