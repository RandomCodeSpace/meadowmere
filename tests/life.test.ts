// Pond life and pets: only the picture, but they must never stand on land,
// swim up the bank, or walk into a house.

import { describe, expect, it } from 'vitest';
import { BUILDINGS, DUCKS_MAX, DUCKS_MIN, MAP_H, MAP_W } from '../src/sim/defs';
import { emptyState, insertBuilding, newGame, placeBuilding, placementError, tileIndex, type GameState } from '../src/sim/state';
import { petOf } from '../src/sim/variants';
import { petYards, pondDecor } from '../src/render/life';
import { keepsGrass, wearInto } from '../src/render/ground';

const SEED = 1234;

/** True when every tile within one step of tile (x, y), corners too, is water. */
function deep(state: GameState, x: number, y: number): boolean {
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!state.water[tileIndex(x + dx, y + dy)]) return false;
  return true;
}

describe('pond life', () => {
  it('floats lily pads on open water and grows reeds only in the shallows', () => {
    const state = newGame(SEED);
    const { lilies, reeds, riverReeds, riverRocks } = pondDecor(state);
    expect(lilies.length).toBeGreaterThan(3);
    expect(reeds.length).toBeGreaterThan(5);
    for (const pad of lilies) {
      const x = Math.floor(pad.x);
      const y = Math.floor(pad.z);
      expect(state.water[tileIndex(x, y)]).toBe(1);
      // Not against the bank.
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) expect(state.water[tileIndex(x + dx!, y + dy!)]).toBe(1);
    }
    expect(riverReeds.length).toBeGreaterThan(0);
    expect(riverRocks.length).toBeGreaterThan(0);
    for (const reed of [...reeds, ...riverReeds, ...riverRocks]) {
      // Nudged toward the bank, but rooted in a water tile that touches it.
      const x = Math.round(reed.x - 0.5);
      const y = Math.round(reed.z - 0.5);
      expect(state.water[tileIndex(x, y)]).toBe(1);
      const touches = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !state.water[tileIndex(x + dx!, y + dy!)]);
      expect(touches).toBe(true);
    }
    // The same valley always looks the same.
    expect(pondDecor(newGame(SEED))).toEqual(pondDecor(state));
  });

  it('keeps a few ducks on each pond, well away from the shore', () => {
    const state = newGame(SEED);
    const { ducks } = pondDecor(state);
    // Between the fewest and the most on every pond (a duck's id says which pond it is on).
    const perPond = new Map<number, number>();
    for (const duck of ducks) perPond.set(Math.floor((duck.id - 1) / 64), (perPond.get(Math.floor((duck.id - 1) / 64)) ?? 0) + 1);
    expect(perPond.size).toBeGreaterThanOrEqual(2);
    for (const n of perPond.values()) {
      expect(n).toBeGreaterThanOrEqual(DUCKS_MIN);
      expect(n).toBeLessThanOrEqual(DUCKS_MAX);
    }
    for (const duck of ducks) {
      expect(duck.model).toBe('duck');
      const { x0, x1, z0, z1 } = duck.yard;
      expect(x1).toBeGreaterThan(x0);
      expect(z1).toBeGreaterThan(z0);
      // Every tile the yard touches has water all round it.
      for (let y = Math.floor(z0); y <= Math.floor(z1); y++) {
        for (let x = Math.floor(x0); x <= Math.floor(x1); x++) expect(deep(state, x, y), `${x},${y}`).toBe(true);
      }
    }
    expect(new Set(ducks.map((d) => d.id)).size).toBe(ducks.length);
  });

  it('gives ducks that share a patch a lane each', () => {
    // A small pond with a bridge over it leaves little open water, so ducks share.
    for (const seed of [SEED, 101, 7, 42]) {
      const state = newGame(seed);
      state.owned.fill(1);
      state.level = 10;
      state.coins = 100_000;
      for (let i = 0; i < MAP_W * MAP_H; i++) {
        if (placementError(state, 'jetty', i % MAP_W, Math.floor(i / MAP_W)) === null) placeBuilding(state, 'jetty', i % MAP_W, Math.floor(i / MAP_W));
      }
      const groups = new Map<object, { i?: number; n?: number }[]>();
      for (const duck of pondDecor(state).ducks) groups.set(duck.yard, [...(groups.get(duck.yard) ?? []), duck]);
      for (const group of groups.values()) {
        expect(group.map((d) => d.n ?? 1)).toEqual(group.map(() => group.length));
        expect(new Set(group.map((d) => d.i ?? 0)).size).toBe(group.length);
      }
    }
  });

  it('clears pads, reeds and ducks from under a bridge or jetty', () => {
    const state = newGame(SEED);
    // All the land bought, so the ponds are open to building on.
    state.owned.fill(1);
    // Cover every possible spot, even beyond the current hall's jetty limit.
    for (let i = 0; i < MAP_W * MAP_H; i++) {
      const x = i % MAP_W;
      const y = Math.floor(i / MAP_W);
      if (placementError(state, 'jetty', x, y, true) === null) insertBuilding(state, 'jetty', x, y);
    }
    const covered = (x: number, y: number): boolean => state.grid[tileIndex(Math.floor(x), Math.floor(y))] !== 0;
    expect(state.buildings.filter((b) => b.kind === 'jetty').length).toBeGreaterThan(4);
    const { lilies, reeds, ducks } = pondDecor(state);
    for (const s of [...lilies, ...reeds]) expect(covered(Math.round(s.x - 0.5) + 0.5, Math.round(s.z - 0.5) + 0.5)).toBe(false);
    for (const duck of ducks) {
      for (let y = Math.floor(duck.yard.z0); y <= Math.floor(duck.yard.z1); y++) {
        for (let x = Math.floor(duck.yard.x0); x <= Math.floor(duck.yard.x1); x++) expect(covered(x, y)).toBe(false);
      }
    }
  });
});

describe('pets', () => {
  it('potter on free ground along one side of their home, never inside a building', () => {
    const state = emptyState(SEED);
    state.water.fill(0);
    const homes = [];
    for (let i = 0; i < 40; i++) homes.push(insertBuilding(state, 'cottage', 2 + (i % 8) * 5, 2 + Math.floor(i / 8) * 5));
    // Hem one pet's home in on its front.
    const hemmed = homes.find((h) => petOf(h))!;
    insertBuilding(state, 'field', hemmed.x, hemmed.y + 2);
    const pets = petYards(state);
    expect(pets.length).toBe(homes.filter((h) => petOf(h)).length);
    for (const pet of pets) {
      expect(['dog', 'cat']).toContain(pet.model);
      const home = state.byId.get(pet.id)!;
      expect(petOf(home)).toBe(pet.model);
      const { x0, x1, z0, z1 } = pet.yard;
      for (let y = Math.floor(z0); y <= Math.floor(z1); y++) {
        for (let x = Math.floor(x0); x <= Math.floor(x1); x++) expect(state.grid[tileIndex(x, y)], `${x},${y}`).toBe(0);
      }
      // Beside the home: within one tile of its footprint.
      const def = BUILDINGS[home.kind];
      expect(x0).toBeGreaterThan(home.x - 1);
      expect(x1).toBeLessThan(home.x + def.w + 1);
      expect(z0).toBeGreaterThan(home.y - 1);
      expect(z1).toBeLessThan(home.y + def.h + 1);
    }
    // The hemmed-in pet went round the side instead.
    const moved = pets.find((p) => p.id === hemmed.id)!;
    expect(moved.yard.z0).toBeLessThan(hemmed.y + 2);
  });

  it('keeps a pet indoors when its home is walled in', () => {
    const state = emptyState(SEED);
    state.water.fill(0);
    let home = insertBuilding(state, 'cottage', 10, 10);
    while (!petOf(home)) home = insertBuilding(state, 'cottage', 10 + (home.id % 10) * 3, 20);
    for (let y = home.y - 1; y <= home.y + 2; y++) {
      for (let x = home.x - 1; x <= home.x + 2; x++) if (!state.grid[tileIndex(x, y)]) insertBuilding(state, 'hedge', x, y);
    }
    expect(petYards(state).some((p) => p.id === home.id)).toBe(false);
  });
});

describe('worn ground', () => {
  it('is bare beside a home, barer between two, whole at a wild tree, and cleared when the home goes', () => {
    const state = emptyState(SEED);
    const res = 4;
    const data = new Uint8Array(MAP_W * res * MAP_H * res * 4).fill(9);
    const at = (x: number, y: number): [number, number] => {
      const o = (Math.floor(y * res) * MAP_W * res + Math.floor(x * res)) * 4;
      return [data[o + 2]!, data[o + 3]!];
    };
    const home = insertBuilding(state, 'cottage', 10, 10);
    wearInto(state, data, MAP_W * res, MAP_H * res, res);
    const [worn, foot] = at(12.4, 11);
    expect(worn).toBeGreaterThan(100);
    expect(foot).toBeGreaterThan(0);
    expect(at(14, 11)).toEqual([0, 0]);
    // The layers for owned land are left alone.
    expect(data[0]).toBe(9);
    insertBuilding(state, 'cottage', 13, 10);
    wearInto(state, data, MAP_W * res, MAP_H * res, res);
    expect(at(12.4, 11)[0]).toBeGreaterThan(worn);

    const wild = { ...state, buildings: [{ ...home, kind: 'tree_oak' as const }] };
    wearInto(wild, data, MAP_W * res, MAP_H * res, res);
    expect(at(10.5, 10.5)[0]).toBe(0);
    expect(at(10.5, 10.5)[1]).toBeGreaterThan(0);
    expect(at(12.4, 11)).toEqual([0, 0]);
  });
});

describe('grass at the feet of things', () => {
  it('grows under wild trees and rocks and under nothing built, a Well House included', () => {
    const state = newGame(SEED);
    const wild = state.buildings.find((b) => b.id < state.wildBelow && (b.kind === 'tree_oak' || b.kind === 'rock'))!;
    expect(wild).toBeDefined();
    expect(keepsGrass(state, wild.id)).toBe(true);
    expect(keepsGrass(state, 0)).toBe(true);
    // A well improved into a Well House (no build-menu category, one tile) is built.
    const well = insertBuilding(state, 'well_2', 0, 0);
    expect(BUILDINGS.well_2.category).toBeNull();
    expect(keepsGrass(state, well.id)).toBe(false);
    // A tree the player planted is built too.
    expect(keepsGrass(state, insertBuilding(state, 'tree_oak', 1, 0).id)).toBe(false);
    // The town hall was there from the start, among the wild ids, but it was built.
    const hall = state.buildings.find((b) => b.kind === 'townhall')!;
    expect(hall.id).toBeLessThan(state.wildBelow);
    expect(keepsGrass(state, hall.id)).toBe(false);
    // So was the old western road: no grass comes up through it.
    const old = state.buildings.filter((b) => b.kind === 'road' && b.id < state.wildBelow);
    expect(old.length).toBeGreaterThan(5);
    for (const road of old) expect(keepsGrass(state, road.id)).toBe(false);
  });
});
