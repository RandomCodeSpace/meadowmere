// The woods past the map's edge (src/render/border.ts): no line shows where the map ends.
import { describe, expect, it } from 'vitest';
import { BorderLand } from '../src/render/border';
import { MAP_H, MAP_W } from '../src/sim/defs';

const SEEDS = [101, 7, 42, 777, 31337];

describe('the woods past the edge of the map', () => {
  it('close over some eight tiles, in bays, from as thin as on the map', () => {
    const thick = new Map<number, number[]>();
    for (const seed of SEEDS) {
      const land = new BorderLand({ seed, waterVersion: 3, headlands: 0 });
      for (let x = 6; x < MAP_W - 30; x++) {
        // Level ground in the south, wherever there is a wood at all further out.
        if (land.wood(x, MAP_H + 14, 0, 0) < 0.95) continue;
        for (const d of [1, 2, 3, 4, 6, 8, 10, 14]) {
          const v = land.wood(x, MAP_H + d, 0, 0);
          if (v > 0.02) (thick.get(d) ?? thick.set(d, []).get(d)!).push(v);
        }
      }
    }
    const mean = (d: number): number => { const v = thick.get(d)!; return v.reduce((a, b) => a + b, 0) / v.length; };
    expect(mean(1)).toBeLessThan(0.55);
    expect(mean(14)).toBeGreaterThan(0.95);
    let last = 0;
    for (const d of [1, 2, 3, 4, 6, 8, 10, 14]) {
      expect(mean(d), `${d} tiles out`).toBeGreaterThan(last - 0.02);
      // Never a step.
      expect(mean(d) - last, `${d} tiles out`).toBeLessThan(d === 1 ? 0.55 : 0.3);
      last = mean(d);
    }
    // Bays: at one distance it is nearly closed here and open there.
    const four = thick.get(4)!;
    expect(four.filter((v) => v > 0.65).length).toBeGreaterThan(four.length * 0.1);
    expect(four.filter((v) => v < 0.4).length).toBeGreaterThan(four.length * 0.1);
  });

  it('begin at once where a hill does', () => {
    const land = new BorderLand({ seed: 101, waterVersion: 3, headlands: 0 });
    for (let x = 6; x < 60; x++) {
      const level = land.wood(x, MAP_H + 1, 0, 0);
      if (level > 0.02) expect(land.wood(x, MAP_H + 1, 2, 0)).toBeGreaterThan(level * 2);
    }
  });
});
