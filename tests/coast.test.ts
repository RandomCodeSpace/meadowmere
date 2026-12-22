import { describe, expect, it } from 'vitest';
import {
  HARBOUR_DEPTH, HARBOUR_WIDTH, HARBOUR_Y, LIGHTHOUSE, NO_SEA, RIVER_MOUTH_Y, coastAt, coastLine, coastRow, coastRows, mouthRiverTile, riverAt, seaAt, seaTile,
  type CoastVillage,
} from '../src/sim/coast';
import { MAP_H, MAP_W, PLOT_SIZE, RING, START_PLOT_X } from '../src/sim/defs';
import { inBounds, riverCentre, riverTile } from '../src/sim/state';

const SEEDS = Array.from({ length: 40 }, (_, i) => i * 7919 + 101);
const MARGIN = 30;

/** Tiles of the coast's water or land with fewer than two neighbours like themselves, in and around the map. */
function strays(village: CoastVillage): string[] {
  const W = MAP_W + 9;
  const grid = new Uint8Array(W * (MAP_H + MARGIN * 2 + 2));
  for (let y = -MARGIN - 1; y <= MAP_H + MARGIN; y++) {
    const sea = coastAt(village, y);
    for (let x = MAP_W - RING - 3; x < W; x++) if (x >= sea || riverAt(village, x, y)) grid[(y + MARGIN + 1) * W + x] = 1;
  }
  const wet = (x: number, y: number): boolean => grid[(y + MARGIN + 1) * W + x] === 1;
  const out: string[] = [];
  for (let y = -MARGIN; y < MAP_H + MARGIN; y++) {
    for (let x = MAP_W - RING - 2; x < MAP_W + 8; x++) {
      const same = [wet(x - 1, y), wet(x + 1, y), wet(x, y - 1), wet(x, y + 1)].filter((w) => w === wet(x, y)).length;
      // The old river's own banks are ragged here and there, as they always were.
      const oldBank = village.waterVersion < 3 && Math.abs(x + 0.5 - riverCentre(y + 0.5, village.seed)) < 2.6;
      if (same < 2 && !oldBank) out.push(`${x},${y}`);
    }
  }
  return out;
}

describe('the coast', () => {
  it('is smooth, and defined past the map', () => {
    for (const seed of SEEDS) {
      for (let y = -MARGIN; y < MAP_H + MARGIN; y += 0.5) {
        // Steep only along the two sides of the bay.
        const most = Math.abs(y - HARBOUR_Y) < 3 * HARBOUR_WIDTH ? 0.45 * HARBOUR_DEPTH / HARBOUR_WIDTH : 1;
        expect(Math.abs(coastLine(y + 0.5, seed) - coastLine(y, seed))).toBeLessThan(most);
      }
    }
  });

  it('gives the sea about the outer third of the eastern region, and of the valley only the bay', () => {
    for (const seed of SEEDS) {
      let sea = 0;
      for (let y = 0; y < MAP_H; y++) {
        expect(coastRow(y, seed)).toBeGreaterThan(Math.abs(y - HARBOUR_Y) <= 7 ? 60 : MAP_W - RING);
        expect(seaTile(coastRow(y, seed), y, seed)).toBe(true);
        expect(seaTile(coastRow(y, seed) - 1, y, seed)).toBe(false);
        sea += Math.max(0, MAP_W - Math.max(MAP_W - RING, coastRow(y, seed)));
      }
      expect(sea / (RING * MAP_H)).toBeGreaterThan(0.25);
      expect(sea / (RING * MAP_H)).toBeLessThan(0.42);
    }
  });

  it('bends in for the harbour and out for the lighthouse, which stands on land past the map', () => {
    expect(inBounds(LIGHTHOUSE.x, LIGHTHOUSE.y)).toBe(false);
    for (const seed of SEEDS) {
      expect(coastRow(HARBOUR_Y, seed)).toBeLessThan(coastRow(HARBOUR_Y - 16, seed) - 3);
      expect(coastRow(HARBOUR_Y, seed)).toBeLessThan(coastRow(HARBOUR_Y + 14, seed) - 3);
      // Nearly to the land the village starts with, and never into it.
      expect(coastRow(HARBOUR_Y, seed) - (START_PLOT_X + 2) * PLOT_SIZE).toBeGreaterThanOrEqual(2);
      expect(coastRow(HARBOUR_Y, seed) - (START_PLOT_X + 2) * PLOT_SIZE).toBeLessThanOrEqual(6);
      for (const waterVersion of [1, 3]) {
        const village = { seed, waterVersion, headlands: 0 };
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            expect(seaAt(village, LIGHTHOUSE.x + dx, LIGHTHOUSE.y + dy) || riverAt(village, LIGHTHOUSE.x + dx, LIGHTHOUSE.y + dy)).toBe(false);
          }
        }
      }
    }
  });

  it('takes the river in at its mouth, in one unbroken course from the southern edge', () => {
    for (const seed of SEEDS) {
      let before: number[] = [];
      for (let y = MAP_H + MARGIN; y >= RIVER_MOUTH_Y; y--) {
        const row: number[] = [];
        for (let x = 0; x < MAP_W + 10; x++) if (mouthRiverTile(x, y, seed)) row.push(x);
        if (before.length > 0 && row.length > 0) expect(row.some((x) => before.includes(x)), `seed ${seed} row ${y}`).toBe(true);
        if (row.length === 0) expect(before.some((x) => seaTile(x, y, seed) || seaTile(x + 1, y + 1, seed)), `seed ${seed} mouth ${y}`).toBe(true);
        if (row.length === 0) break;
        expect(Math.min(...row)).toBeGreaterThanOrEqual(MAP_W - RING);
        before = row;
      }
    }
  });

  it('has no stray tiles, in a new village or an old one with any land kept', () => {
    for (const seed of SEEDS) {
      expect(strays({ seed, waterVersion: 3, headlands: 0 }), `new ${seed}`).toEqual([]);
      for (const headlands of [0, 1, 8, 24, 129, 255]) {
        expect(strays({ seed, waterVersion: 2, headlands }), `old ${seed} keeping ${headlands}`).toEqual([]);
      }
    }
  });
});

describe('the coast of a village from before the sea', () => {
  it('keeps the whole river, with land between it and the sea', () => {
    for (const seed of SEEDS) {
      const village = { seed, waterVersion: 2, headlands: 0 };
      for (let y = 0; y < MAP_H; y++) {
        for (let x = MAP_W - RING; x < MAP_W; x++) if (riverAt(village, x, y) !== riverTile(x, y, seed)) expect.fail(`${seed}: ${x},${y}`);
        expect(coastAt(village, y)).toBeGreaterThan(riverCentre(y + 0.5, seed) + 3);
      }
    }
  });

  it('keeps every plot asked for, whole, as a headland that slopes back to the shore', () => {
    for (const seed of SEEDS.slice(0, 8)) {
      for (let headlands = 0; headlands < 256; headlands += 5) {
        const village = { seed, waterVersion: 2, headlands };
        const rows = coastRows(village);
        for (let y = 0; y < MAP_H; y++) {
          if (headlands & (1 << Math.floor(y / PLOT_SIZE))) expect(rows[y]).toBeGreaterThanOrEqual(MAP_W);
          expect(rows[y]).toBe(coastAt(village, y));
          if (y > 3) expect(rows[y]).toBeLessThanOrEqual(MAP_W);
        }
      }
    }
  });

  it('has no sea where a map was made without one', () => {
    const village = { seed: 1, waterVersion: 1, headlands: NO_SEA };
    expect(seaAt(village, 500, 10)).toBe(false);
    expect([...coastRows(village)].every((x) => x >= MAP_W)).toBe(true);
  });
});
