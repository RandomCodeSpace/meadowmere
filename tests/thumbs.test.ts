// The shipped thumbnails, checked against their sources in art/. A file of its own, so that it runs beside the model pack (tests/pack.test.ts) and not after it.

import { describe, expect, it } from 'vitest';
import buildSource from '../src/ui/build.ts?raw';
import hudSource from '../src/ui/hud.ts?raw';
import { thumbnailKeys } from '../src/render/pack';
import {
  PALETTE_MAX_P99, PALETTE_MAX_RMSE, THUMB_SIZE, buildThumbnail, decodePng, encodePalettePng, encodePng, measurePaletteError,
} from '../tools/assets.mjs';

/** Two tests build every picture: 19 to 30 seconds on a slow machine of GitHub. */
const EVERY_PICTURE_MS = 90_000;

describe('thumbnails', () => {
  it('ships exactly the pictures the menus can show', () => {
    // Every picture of a building comes through pictureOf (build.ts), which asks thumbnailOf + thumbFile for it. Plant uses the harvest icons.
    expect([...(hudSource + buildSource).matchAll(/thumbs\/([^"'`]+)\.png/g)]).toEqual([]);
    expect([...(hudSource + buildSource).matchAll(/thumbFile\(([^)]+)\)/g)].map((m) => m[1])).toEqual(['key']);
    expect(thumbnailKeys()).toContain('cottage_a1');
    expect(thumbnailKeys()).not.toContain('wheat_ripe');
    expect(thumbnailKeys()).toContain('townhall_a5');
    expect(thumbnailKeys()).toContain('road');
    expect(thumbnailKeys()).toContain('canal');
    expect(thumbnailKeys()).not.toContain('wheat_mid');
  });

  it(`are ${THUMB_SIZE} px PNGs made from art/thumbs`, () => {
    for (const key of thumbnailKeys()) {
      const png = decodePng(buildThumbnail(key, false));
      expect([png.width, png.height], key).toEqual([THUMB_SIZE, THUMB_SIZE]);
    }
  }, EVERY_PICTURE_MS);

  it('writes PNGs that read back unchanged', () => {
    const w = 7;
    const h = 5;
    const rgba = new Uint8Array(w * h * 4).map((_, i) => (i * 37 + (i >> 3) * 11) & 0xff);
    for (const thorough of [false, true]) {
      const back = decodePng(encodePng(rgba, w, h, thorough));
      expect([back.width, back.height]).toEqual([w, h]);
      expect(Array.from(back.rgba)).toEqual(Array.from(rgba));
    }
  });

  it('round-trips indexed palette PNGs with transparency and falls back to RGBA when error is visible', () => {
    // Test 1-, 2-, 4- and 8-bit indexed depths (2, 4, 16, and 60 distinct colours including transparent and semi-transparent).
    for (const count of [2, 4, 16, 60]) {
      const w = 13;
      const h = 7;
      const palette: [number, number, number, number][] = [[0, 0, 0, 0]];
      for (let i = 1; i < count; i++) {
        const alpha = i % 3 === 1 ? Math.min(254, 40 + i * 3) : 255;
        palette.push([(i * 53) & 0xff, (i * 97) & 0xff, (i * 149) & 0xff, alpha]);
      }
      const rgba = new Uint8Array(w * h * 4);
      for (let p = 0; p < w * h; p++) {
        const c = palette[p % palette.length]!;
        rgba.set(c, p * 4);
      }
      for (const thorough of [false, true]) {
        const png = encodePalettePng(rgba, w, h, thorough);
        // Colour type at IHDR byte 9 (offset 8 sig + 8 chunk header + 9 = 25) must be 3 (indexed).
        expect(png[25], `count=${count}`).toBe(3);
        const back = decodePng(png);
        expect([back.width, back.height]).toEqual([w, h]);
        expect(Array.from(back.rgba)).toEqual(Array.from(rgba));
      }
    }

    // A smooth rainbow with >256 distinct saturated hues cannot fit 256 colours within the error limit
    // and must fall back cleanly to a full-colour RGBA PNG (colour type 6) that reads back unchanged.
    const rw = 48;
    const rh = 48;
    const rainbow = new Uint8Array(rw * rh * 4);
    for (let y = 0; y < rh; y++) {
      for (let x = 0; x < rw; x++) {
        const o = (y * rw + x) * 4;
        rainbow[o] = Math.round((x / (rw - 1)) * 255);
        rainbow[o + 1] = Math.round((y / (rh - 1)) * 255);
        rainbow[o + 2] = ((x * 17 + y * 31) % 256);
        rainbow[o + 3] = 255;
      }
    }
    const fallbackPng = encodePalettePng(rainbow, rw, rh, true);
    expect(fallbackPng[25]).toBe(6);
    const back = decodePng(fallbackPng);
    expect(Array.from(back.rgba)).toEqual(Array.from(rainbow));
    expect(measurePaletteError(rainbow, back.rgba)).toEqual({ rmse: 0, p99: 0 });
  });

  it('ships all thumbnails compactly within the perceptual error limit', () => {
    const keys = thumbnailKeys();
    let total = 0;
    for (const key of keys) {
      const png = buildThumbnail(key, true);
      total += png.length;
      const decoded = decodePng(png);
      expect([decoded.width, decoded.height], key).toEqual([THUMB_SIZE, THUMB_SIZE]);
      expect([3, 6]).toContain(png[25]);
    }
    // Average below 4.2 KB per picture (under 700 KB for the original 169 pictures, scales cleanly as more art lands).
    expect(total / keys.length).toBeLessThan(4300);
    expect(PALETTE_MAX_RMSE).toBeLessThanOrEqual(6.5);
    expect(PALETTE_MAX_P99).toBeLessThanOrEqual(20);
  }, EVERY_PICTURE_MS);
});
