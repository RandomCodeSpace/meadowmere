// @ts-expect-error The tests run in Node; the game's types do not know it.
import { readFileSync } from 'node:fs';
// @ts-expect-error As above.
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { MAP_H, MAP_W } from '../src/sim/defs';
import { coastAt } from '../src/sim/coast';
import { BORDER, BorderLand } from '../src/render/border';
import { LAMP } from '../src/render/harbour';
import { LAND_BORDER, readLand } from '../src/render/landfile';
import { Terrain } from '../src/render/terrain';
import { WORLD_SPAN, borderReach, fitWorld, groundReach, widestSpan } from '../src/render/view';

const bytes = gunzipSync(readFileSync('public/land.bin'));
const file = readLand(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
// Villages made by the sea, villages from before it, and a bare map without one.
const VILLAGES = [101, 424242].flatMap((seed) => [{ seed, waterVersion: 3, headlands: 0 }, { seed, waterVersion: 2, headlands: 0b100 }, { seed, waterVersion: 2, headlands: -1 }]);
const lands = VILLAGES.map((village) => {
  const land = new BorderLand(village);
  return { village, land, terrain: new Terrain(file, land, (x, z, h, slope) => land.wood(x, z, h, slope)) };
});

describe('the natural land past the map', () => {
  it('is deep enough for anything the screen can show, level where it meets the map, and never hides the map', () => {
    expect(BORDER).toBeGreaterThanOrEqual(borderReach(MAP_W, MAP_H));
    expect(LAND_BORDER).toBe(BORDER);
    for (const { terrain } of lands) {
      for (let k = 0; k <= MAP_W; k += 3) {
        for (const [x, z] of [[k, 0], [k, MAP_H], [0, k], [MAP_W, k]]) expect(terrain.heightAt(x!, z!)).toBeCloseTo(0, 5);
        // South and east of the map the camera looks over the land at the map, so nothing there may stand taller than it is far from the edge.
        for (let d = 1; d <= BORDER; d += 1.5) {
          expect(terrain.heightAt(k, MAP_H + d), `south ${k} ${d}`).toBeLessThan(Math.max(0.05, d - 1));
          expect(terrain.heightAt(MAP_W + d, k), `east ${k} ${d}`).toBeLessThan(Math.max(0.05, d - 1));
        }
      }
    }
  });

  it("goes under the sea along the village's own coast, with no wood standing in it", () => {
    for (const { village, terrain, land } of lands) {
      if (!land.sea) continue;
      for (let y = -30; y < MAP_H + 30; y += 2) {
        if (y >= 0 && y < MAP_H) continue;
        const x = coastAt(village, y);
        expect(terrain.heightAt(x + 4, y + 0.5), `row ${y}`).toBeLessThan(0);
        expect(terrain.woodAt(x + 2, y + 0.5), `row ${y}`).toBe(0);
      }
    }
  });

  it('gives the lighthouse level ground above the sea in every village', () => {
    for (const { terrain, land } of lands) {
      if (!land.sea) continue;
      const ground = terrain.heightAt(LAMP.x, LAMP.z);
      expect(ground).toBeGreaterThan(1.8);
      for (const [dx, dz] of [[0.8, 0], [-0.8, 0], [0, 0.8], [0, -0.8]]) expect(Math.abs(terrain.heightAt(LAMP.x + dx!, LAMP.z + dz!) - ground)).toBeLessThan(0.45);
    }
  });
});

describe('the view from high up', () => {
  it('goes further out than play does, and never past the end of the southern wood', () => {
    for (const [w, h] of [[874, 402], [1280, 720], [1024, 768]] as const) {
      for (const [x, z] of [[-99, -99], [MAP_W / 2, MAP_H / 2], [200, 200]] as const) {
        const view = { x, z, span: 999 };
        fitWorld(view, w, h, MAP_W, MAP_H, BORDER);
        expect(view.span).toBe(WORLD_SPAN);
        expect(view.z + groundReach(view.span, w, h)).toBeLessThanOrEqual(MAP_H + BORDER + 1e-9);
      }
      const close = { x: 48, z: 48, span: 5 };
      fitWorld(close, w, h, MAP_W, MAP_H, BORDER);
      expect(close.span).toBeCloseTo(widestSpan(MAP_W, MAP_H, w, h));
    }
  });
});
