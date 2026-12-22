import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { NO_SEA, seaAt } from '../src/sim/coast';
import { MAP_H, MAP_W } from '../src/sim/defs';
import { createWater, newGame, tileIndex, townHall } from '../src/sim/state';
import { BorderLand } from '../src/render/border';
import { Ships } from '../src/render/harbour';
import { ModelLibrary } from '../src/render/models';
import type { PackedModel } from '../src/render/pack';
import { Shoreline } from '../src/render/shoreline';

const SEEDS = [101, 7919, 424242, 31337, 99];

/** A stand-in for the model library: every ship a box. */
const models = {
  get: () => new THREE.BoxGeometry(1, 1, 3).toNonIndexed(),
  resolve: (key: string) => key,
  has: () => true,
  version: 1,
  still: new Map(),
  parts: new Map(),
} as unknown as ModelLibrary;

describe('the drawn shore', () => {
  it("stays close to the rules' own coast, and is a curve", () => {
    for (const seed of SEEDS) {
      const village = { seed, waterVersion: 3, headlands: 0 };
      const shore = new Shoreline(village);
      const water = createWater(seed, 3, 0);
      for (let y = 1; y < MAP_H - 1; y++) {
        for (let x = 50; x < MAP_W; x++) {
          const inland = shore.inland(x + 0.5, y + 0.5);
          // The middle of a tile of sea is always wet, where fish swim, and that of a tile of land dry, where a house may stand.
          if (seaAt(village, x, y) || shore.joins(x, y)) expect(inland, `${seed}: ${x},${y}`).toBeLessThan(-0.25);
          else if (!water[tileIndex(x, y)]) expect(inland, `${seed}: ${x},${y}`).toBeGreaterThan(0.05);
          expect(Math.abs(shore.inland(x + 1, y + 0.5) - shore.inland(x, y + 0.5))).toBeLessThan(2);
        }
      }
    }
  });

  it('is nowhere without a sea', () => {
    expect(new Shoreline({ seed: 5, waterVersion: 2, headlands: NO_SEA }).inland(90, 40)).toBe(Infinity);
  });
});

describe('the ships', () => {
  it('lie at anchor on open water near the village, and cross clear of the land', () => {
    for (const seed of SEEDS) {
      const state = newGame(seed);
      const land = new BorderLand(state);
      const ships = new Ships(new THREE.Scene(), models, () => {});
      ships.chart(land);
      const hall = townHall(state)!;
      ships.moor(state, land, hall.x + 1.5, hall.y + 1.5);
      expect(ships.berths).toHaveLength(2);
      for (const b of ships.berths) expect(land.inland(b.x, b.z)).toBeLessThan(-1.9);
      // The first one is in sight of a new village's first view.
      expect(Math.hypot(ships.berths[0]!.x - hall.x, ships.berths[0]!.z - hall.y)).toBeLessThan(30);
      let seen = 0;
      for (let time = 0; time < 400; time += 2) {
        ships.update(time, 1, 0.3, () => true);
        expect(ships.visible).toBeLessThanOrEqual(4);
        for (const w of ships.wakes) {
          if (w.x > 1e4) continue;
          seen++;
          expect(land.inland(w.x, w.y), `${seed} at ${time}`).toBeLessThan(-4);
          expect(Math.hypot(w.z, w.w)).toBeCloseTo(1, 5);
        }
      }
      expect(seen).toBeGreaterThan(100);
      // Nothing is drawn while none is on screen.
      ships.update(10, 1, 0.3, () => false);
      expect(ships.visible).toBe(0);
    }
  });

  it('stay away without a sea', () => {
    const land = new BorderLand({ seed: 5, waterVersion: 2, headlands: NO_SEA });
    const ships = new Ships(new THREE.Scene(), models, () => {});
    ships.chart(land);
    ships.moor(newGame(5), land, 48, 48);
    ships.update(10, 1, 0.3, () => true);
    expect(ships.berths).toHaveLength(0);
    expect(ships.visible).toBe(0);
  });

  it('resolve to the newest loaded age look and swap cleanly when the target age arrives', () => {
    const stub = (name: string): PackedModel => ({
      name,
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      colors: new Float32Array([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]),
      lit: null,
    });
    const lib = new ModelLibrary();
    lib.assemble([stub('ship_a1')]);
    const state = newGame(101);
    const land = new BorderLand(state);
    const ships = new Ships(new THREE.Scene(), lib, () => {});
    ships.chart(land);
    const hall = townHall(state)!;
    ships.moor(state, land, hall.x + 1.5, hall.y + 1.5);
    ships.update(10, 3, 0.3, () => true);
    expect(ships.modelKey).toBe('ship_a1');
    expect(lib.placeholderKeys).toEqual([]);
    lib.assemble([stub('ship_a3')]);
    ships.update(11, 3, 0.3, () => true);
    expect(ships.modelKey).toBe('ship_a3');
    expect(lib.placeholderKeys).toEqual([]);
  });
});
