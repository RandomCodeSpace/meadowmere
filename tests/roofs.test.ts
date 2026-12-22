// Each building's family, and the family colours on the map and on the roofs the art paints.

// @ts-expect-error The project has no types for Node, which the tests run in.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BUILDINGS, CATEGORIES, FAMILY_COLORS, familyName, familyOf, type BuildingKind, type Family } from '../src/sim/defs';
import { LOOK_FROM } from '../src/sim/looks';
import { LIT_COLORS, OWN_LIGHTS } from '../src/render/pack';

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

describe('families of buildings', () => {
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

  const kit = readFileSync(new URL('../art/agekit.py', import.meta.url), 'utf8');

  it('has the art paint every kind for the use the rules give it', () => {
    const uses = JSON.parse(/^USES = (\{[^}]*\})/m.exec(kit)![1]!) as Record<Family, BuildingKind[]>;
    const painted = new Map(Object.entries(uses).flatMap(([use, kinds]) => kinds.map((kind) => [kind, use] as const)));
    for (const kind of Object.keys(LOOK_FROM) as BuildingKind[]) {
      const family = familyOf(kind);
      // Lamps, fences, carts and benches have no roof.
      expect(painted.get(kind), kind).toBe(family === 'paths' || family === 'decor' ? undefined : family);
    }
    for (const kind of painted.keys()) expect(Object.keys(LOOK_FROM), kind).toContain(kind);
  });

  it('has a light of its own colour for the lamp of each use, unlike the warm windows', () => {
    const lamps = Object.values(JSON.parse(/^LAMPS = (\{[^}]*\})/m.exec(kit)![1]!) as Record<string, string[]>).map((tones) => tones.map((c) => parseInt(c.slice(1), 16)));
    expect(lamps).toHaveLength(4);
    for (const [rim, pane, heart] of lamps as [number, number, number][]) {
      for (const tone of [rim, pane, heart]) expect(OWN_LIGHTS).toContain(tone);
      // Brighter from the rim to the heart, and told apart by the pane.
      expect(lab(rgb(pane))[0]!).toBeGreaterThan(lab(rgb(rim))[0]! + 10);
      expect(lab(rgb(heart))[0]!).toBeGreaterThan(lab(rgb(pane))[0]! + 4);
      for (const warm of LIT_COLORS) expect(deltaE(lab(rgb(pane)), lab(rgb(warm)))).toBeGreaterThan(5);
      for (const other of lamps) if (other[1] !== pane) expect(deltaE(lab(rgb(pane)), lab(rgb(other[1]!)))).toBeGreaterThan(25);
    }
  });

  it('gives the roofs of each age the hues of the family colours', () => {
    const table = /^PAINT = \{([^]*?)^\}/m.exec(kit)![1]!;
    const families = (Object.keys(FAMILY_COLORS) as Family[]).filter((f) => f !== 'homes');
    // The Hamlet's straw is only tinted, and the last age has pale shells.
    for (const age of [2, 3, 4, 5, 6]) {
      const roofs = new RegExp(`^    ${age}: \\[\\(\\w+, (\\{[^}]*\\})`, 'm').exec(table)![1]!;
      const tones = JSON.parse(roofs) as Partial<Record<Family, string>>;
      expect(Object.keys(tones).filter((f) => f !== 'homes').sort(), `age ${age}`).toEqual(families.filter((f) => f in tones).sort());
      for (const family of families) {
        if (!tones[family]) continue;
        const roof = lab(rgb(parseInt(tones[family].slice(1), 16)));
        const near = families.map((f) => ({ f, d: deltaE(roof, lab(rgb(FAMILY_COLORS[f]!))) })).sort((a, b) => a.d - b.d)[0]!;
        expect(near.f, `${family} in age ${age}`).toBe(family);
      }
    }
  });
});
