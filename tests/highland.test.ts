import { describe, expect, it } from 'vitest';
import { MAP_H, MAP_W } from '../src/sim/defs';
import { BORDER, BorderLand } from '../src/render/border';
import { Triangles, addStepped, onTread, placePeaks, stepHeight } from '../src/render/highland';
import { LAMP } from '../src/render/harbour';
import { WORLD_SPAN, fitWorld, groundReach, widestSpan } from '../src/render/view';

const VILLAGES = [101, 7919, 424242, 31337].flatMap((seed) => [
  { seed, waterVersion: 3, headlands: 0 }, { seed, waterVersion: 2, headlands: 0 }, { seed, waterVersion: 2, headlands: 0b11 }, { seed, waterVersion: 1, headlands: -1 },
]);

describe('the high ground', () => {
  it('cuts a triangle into steps that cover it exactly, every piece facing up', () => {
    const out = new Triangles();
    addStepped(out, [[0, 0, 0.4], [0, 4, 9.1], [4, 0, 13.6]], 1, (_band, _share, _x, _y, _z, _face, p) => p.fill(0, 3));
    const at = out.take(0, 3);
    const normals = out.take(3, 3);
    let area = 0;
    for (let t = 0; t < out.count * 3; t += 9) {
      area += Math.abs((at[t + 3]! - at[t]!) * (at[t + 8]! - at[t + 2]!) - (at[t + 6]! - at[t]!) * (at[t + 5]! - at[t + 2]!)) / 2;
      expect(normals[t + 1]).toBeGreaterThan(0);
    }
    expect(area).toBeCloseTo(8, 4);
  });

  it('climbs without a gap or a step down', () => {
    // The meadows fall a hair from their edge towards the next wall, so the edge catches the light.
    for (let rise = -2; rise < 20; rise += 0.01) {
      const step = stepHeight(rise + 0.01) - stepHeight(rise);
      expect(step).toBeGreaterThan(-0.001);
      expect(step).toBeLessThan(0.1);
    }
    expect(stepHeight(-5)).toBe(0);
  });

  it('keeps its peaks out of the sea, the river and the road', () => {
    for (const village of VILLAGES) {
      const land = new BorderLand(village);
      const peaks = placePeaks(village.seed, BORDER, MAP_W, MAP_H, (x, z) => (land.inland(x, z) < 1 ? 0 : land.open(x, z)));
      expect(peaks.length).toBeGreaterThan(12);
      for (const p of peaks) {
        expect(p.x < 0 || p.z < 0).toBe(true);
        expect(land.inland(p.x, p.z)).toBeGreaterThan(1);
        expect(land.open(p.x, p.z)).toBeGreaterThan(0.4);
      }
    }
  });

  it('gives the lighthouse level ground above the sea in every village', () => {
    for (const village of VILLAGES.filter((v) => v.headlands >= 0)) {
      const land = new BorderLand(village);
      const ground = land.height(LAMP.x, LAMP.z);
      expect(ground).toBeGreaterThan(2);
      for (const [dx, dz] of [[0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]]) expect(land.height(LAMP.x + dx!, LAMP.z + dz!), JSON.stringify(village)).toBeCloseTo(ground, 1);
      expect(onTread(land.rise(LAMP.x, LAMP.z))).toBe(true);
      expect(land.inland(LAMP.x, LAMP.z)).toBeGreaterThan(1.4);
    }
  });
});

describe('the view from high up', () => {
  it('goes further out than play does, and never past the end of the southern wood', () => {
    for (const [w, h] of [[874, 402], [844, 390], [1280, 720], [1024, 768]] as const) {
      for (const [x, z] of [[-99, -99], [MAP_W / 2, MAP_H / 2], [200, 200]] as const) {
        const view = { x, z, span: 999 };
        fitWorld(view, w, h, MAP_W, MAP_H, BORDER);
        expect(view.span).toBe(WORLD_SPAN);
        expect(view.z + groundReach(view.span, w, h)).toBeLessThanOrEqual(MAP_H + BORDER + 1e-9);
        expect(view.x).toBeGreaterThanOrEqual(0);
        expect(view.x).toBeLessThanOrEqual(MAP_W);
      }
      const close = { x: 48, z: 48, span: 5 };
      fitWorld(close, w, h, MAP_W, MAP_H, BORDER);
      expect(close.span).toBeCloseTo(widestSpan(MAP_W, MAP_H, w, h));
    }
  });
});
