// Colour-coded roofs: each building's family, the family colours, and how a roof is painted.

import { describe, expect, it } from 'vitest';
import { BUILDINGS, CATEGORIES, FAMILY_COLORS, familyName, familyOf, type BuildingKind, type Family } from '../src/sim/defs';
import { HOME_ROOF_MARK, HOME_WALL_MARK, ROOF_MARK, markPaint, paintRoof, roofPaint } from '../src/render/models';
import { HOME_ROOFS, OTHER_ROOFS } from '../src/render/sky';
import { ROOF_COLORS } from '../src/render/pack';

const linear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const rgb = (hex: number): number[] => [16, 8, 0].map((s) => linear(((hex >> s) & 0xff) / 255));

// Machado, Oliveira and Fernandes (2009), full severity, on linear RGB.
const SIGHT: Record<string, number[][] | null> = {
  normal: null,
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
};

function lab([r, g, b]: number[]): number[] {
  const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r! + 0.3576 * g! + 0.1805 * b!) / 0.95047);
  const y = f(0.2126 * r! + 0.7152 * g! + 0.0722 * b!);
  const z = f((0.0193 * r! + 0.1192 * g! + 0.9505 * b!) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** CIEDE2000 colour difference. */
function deltaE([L1, a1, b1]: number[], [L2, a2, b2]: number[]): number {
  const rad = Math.PI / 180;
  const C7 = ((Math.hypot(a1!, b1!) + Math.hypot(a2!, b2!)) / 2) ** 7;
  const G = 0.5 * (1 - Math.sqrt(C7 / (C7 + 25 ** 7)));
  const A1 = a1! * (1 + G), A2 = a2! * (1 + G);
  const C1 = Math.hypot(A1, b1!), C2 = Math.hypot(A2, b2!);
  const hue = (x: number, y: number): number => (Math.atan2(y, x) / rad + 360) % 360;
  const h1 = hue(A1, b1!), h2 = hue(A2, b2!);
  let dh = C1 * C2 === 0 ? 0 : h2 - h1;
  if (dh > 180) dh -= 360;
  else if (dh < -180) dh += 360;
  const dH = 2 * Math.sqrt(C1 * C2) * Math.sin((dh / 2) * rad);
  const L = (L1! + L2!) / 2, C = (C1 + C2) / 2;
  let H = h1 + h2;
  if (C1 * C2 !== 0) H = Math.abs(h1 - h2) > 180 ? (H + (H < 360 ? 360 : -360)) / 2 : H / 2;
  const T = 1 - 0.17 * Math.cos((H - 30) * rad) + 0.24 * Math.cos(2 * H * rad) + 0.32 * Math.cos((3 * H + 6) * rad) - 0.2 * Math.cos((4 * H - 63) * rad);
  const SL = 1 + (0.015 * (L - 50) ** 2) / Math.sqrt(20 + (L - 50) ** 2), SC = 1 + 0.045 * C, SH = 1 + 0.015 * C * T;
  const RT = -2 * Math.sqrt(C ** 7 / (C ** 7 + 25 ** 7)) * Math.sin(60 * Math.exp(-(((H - 275) / 25) ** 2)) * rad);
  const dL = (L2! - L1!) / SL, dC = (C2 - C1) / SC, dHs = dH / SH;
  return Math.sqrt(dL ** 2 + dC ** 2 + dHs ** 2 + RT * dC * dHs);
}

describe('colour-coded roofs', () => {
  it('gives every tier of a building the family of the kind it was first built as', () => {
    expect(familyOf('townhall')).toBe('hall');
    expect(familyOf('townhall_5')).toBe('hall');
    expect(familyOf('cottage_3')).toBe('homes');
    expect(familyOf('market_2')).toBe(familyOf('market'));
    expect(familyOf('bakery_2')).toBe(familyOf('bakery'));
    for (const kind of Object.keys(BUILDINGS) as BuildingKind[]) {
      const family = familyOf(kind);
      if (family && family !== 'hall') expect(CATEGORIES.map((c) => c.id), kind).toContain(family);
    }
    expect(familyName('hall')).toBe('Town hall');
    expect(familyName('homes')).toBe('Homes');
  });

  it('has a colour for the family of every roof the art lets it paint', () => {
    for (const kind of Object.keys(ROOF_COLORS) as BuildingKind[]) {
      expect(roofPaint(kind), kind).not.toBeNull();
      expect(roofPaint(`${kind}_stone`) ?? roofPaint(kind), kind).not.toBeNull();
    }
    expect(roofPaint('tree_oak')).toBeNull();
    expect(roofPaint('bakery__door')).toBeNull();
  });

  it('keeps every two family colours apart, also for players who see red and green alike', () => {
    const families = Object.keys(FAMILY_COLORS) as Family[];
    for (const [sight, matrix] of Object.entries(SIGHT)) {
      const seen = (hex: number): number[] => {
        const c = rgb(hex);
        return lab(matrix ? matrix.map((row) => Math.min(1, Math.max(0, row[0]! * c[0]! + row[1]! * c[1]! + row[2]! * c[2]!))) : c);
      };
      for (let i = 0; i < families.length; i++) {
        for (let j = i + 1; j < families.length; j++) {
          const a = families[i]!, b = families[j]!;
          expect(deltaE(seen(FAMILY_COLORS[a]!), seen(FAMILY_COLORS[b]!)), `${a}/${b} (${sight})`).toBeGreaterThanOrEqual(12);
        }
      }
    }
  });

  it('gives each roof its own shade without it passing for another family', () => {
    const families = Object.keys(FAMILY_COLORS) as Family[];
    const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
    for (const [sight, matrix] of Object.entries(SIGHT)) {
      const seen = (c: number[]): number[] => lab(matrix ? matrix.map((row) => Math.min(1, Math.max(0, row[0]! * c[0]! + row[1]! * c[1]! + row[2]! * c[2]!))) : c);
      for (const family of families) {
        const range = family === 'homes' ? HOME_ROOFS : OTHER_ROOFS;
        for (const shade of [0, 0.5, 1]) {
          for (const hue of family === 'homes' ? [0, 0.5, 1] : [0]) {
            const color = rgb(FAMILY_COLORS[family]!).map((c, k) => Math.min(1, c * mix(range.dim, range.bright, shade)
              * (family === 'homes' ? mix(HOME_ROOFS.brick[k]!, HOME_ROOFS.apricot[k]!, hue) : 1)));
            const off = families.map((f) => deltaE(seen(color), seen(rgb(FAMILY_COLORS[f]!))));
            expect(families[off.indexOf(Math.min(...off))], `${family} ${shade} ${hue} (${sight})`).toBe(family);
          }
        }
      }
    }
  });

  it('marks roofs and the walls of homes by the blue of their colour, and leaves lit windows alone', () => {
    const roof = Uint8Array.from([1, 0, 0]);
    const lit = Uint8Array.from([0, 0, 1]);
    const blue = (home: boolean): number[] => {
      const colors = new Float32Array(9).fill(0.5);
      markPaint(colors, roof, lit, home);
      return [2, 5, 8].map((o) => colors[o]! - 0.5);
    };
    expect(blue(false)).toEqual([ROOF_MARK, 0, 0]);
    expect(blue(true)).toEqual([HOME_ROOF_MARK, HOME_WALL_MARK, 0]);
  });

  it('paints a roof its colour and keeps its light and shade, leaving the rest alone', () => {
    // Three roof vertices (a light tile, a mid one, one in shadow) and a wall.
    const colors = Float32Array.from([0.6, 0.3, 0.21, 0.4, 0.2, 0.14, 0.2, 0.1, 0.07, 0.8, 0.8, 0.7]);
    const roof = Uint8Array.from([1, 1, 1, 0]);
    const paint: [number, number, number] = [0.1, 0.3, 0.6];
    paintRoof(colors, roof, paint);
    const luma = (v: number): number => 0.2126 * colors[v * 3]! + 0.7152 * colors[v * 3 + 1]! + 0.0722 * colors[v * 3 + 2]!;
    expect(luma(0)).toBeGreaterThan(luma(1));
    expect(luma(1)).toBeGreaterThan(luma(2));
    // The mid tile is as bright as the roof on average, so it takes the colour itself.
    for (let k = 0; k < 3; k++) expect(colors[3 + k]).toBeCloseTo(paint[k]!, 5);
    // Hue follows the paint everywhere on the roof.
    for (let v = 0; v < 3; v++) expect(colors[v * 3 + 2]! / colors[v * 3]!).toBeCloseTo(6, 4);
    expect([...colors.slice(9)]).toEqual([...Float32Array.from([0.8, 0.8, 0.7])]);
  });
});
