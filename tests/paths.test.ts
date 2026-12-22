// How path tiles meet their neighbours, and the light lamps throw on the ground.
import { describe, expect, it } from 'vitest';
import { DIAGONAL, LANE, PATH, PATH_PAINT_GLSL, SIDE, pathAlone, pathAt, pathCode } from '../src/render/paths';
import { HEARTHS, LAMP_COLORS, lampColor, poolsInto } from '../src/render/lamplight';
import { LAST_AGE, lookKeys, lookOf } from '../src/sim/looks';
import { ERAS, MAP_H, MAP_W, PATH_COLORS, PATH_STYLES } from '../src/sim/defs';
import { emptyState, insertBuilding } from '../src/sim/state';

/** A map drawn with # for a path; reads a tile as `pathCode` wants it. */
const plan = (...rows: string[]) => (x: number, y: number): boolean => rows[y]?.[x] === '#';
const sides = (code: number): number => code & 15;
const lane = (code: number): number => (code / LANE) & 15;

describe('paths', () => {
  it('gives every era a surface of its own, with colours', () => {
    expect(new Set(ERAS.map((era) => era.path)).size).toBe(ERAS.length);
    expect(ERAS.map((era) => PATH_STYLES.indexOf(era.path))).toEqual(ERAS.map((_, i) => i));
    for (const style of PATH_STYLES) expect(PATH_COLORS[style]).toHaveLength(2);
  });

  it('knows a path alone, a run, a turn, a T and a crossing, and runs the lane through each', () => {
    expect(pathCode(plan('#'), 0, 0)).toBe(PATH);
    const run = pathCode(plan('###'), 1, 0);
    expect([sides(run), lane(run)]).toEqual([SIDE.east + SIDE.west, SIDE.east + SIDE.west]);
    const turn = pathCode(plan('## ', ' # '), 1, 0);
    expect([sides(turn), lane(turn)]).toEqual([SIDE.south + SIDE.west, SIDE.south + SIDE.west]);
    const tee = pathCode(plan('###', ' # '), 1, 0);
    expect(lane(tee)).toBe(SIDE.east + SIDE.south + SIDE.west);
    const cross = pathCode(plan(' # ', '###', ' # '), 1, 1);
    expect([sides(cross), lane(cross), cross & 0xf0]).toEqual([15, 15, 0]);
  });

  it('leaves a square two tiles wide open, with no lane across it', () => {
    const square = plan('##', '##');
    for (const [x, y, corner] of [[0, 0, DIAGONAL.southEast], [1, 0, DIAGONAL.southWest], [0, 1, DIAGONAL.northEast], [1, 1, DIAGONAL.northWest]] as const) {
      const code = pathCode(square, x, y);
      expect(lane(code)).toBe(0);
      expect(code & 0xf0).toBe(corner);
    }
  });

  it('makes both tiles agree on whether a lane crosses the edge between them', () => {
    let seed = 7;
    const random = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let round = 0; round < 40; round++) {
      const rows = Array.from({ length: 9 }, () => Array.from({ length: 9 }, () => (random() < 0.6 ? '#' : ' ')).join(''));
      const isPath = plan(...rows);
      for (let y = 0; y < 9; y++) {
        for (let x = 0; x < 9; x++) {
          if (!isPath(x, y)) continue;
          const here = lane(pathCode(isPath, x, y));
          if (isPath(x + 1, y)) expect(!!(here & SIDE.east)).toBe(!!(lane(pathCode(isPath, x + 1, y)) & SIDE.west));
          if (isPath(x, y + 1)) expect(!!(here & SIDE.south)).toBe(!!(lane(pathCode(isPath, x, y + 1)) & SIDE.north));
        }
      }
    }
  });

  it('is stepping stones in every age where no path is beside it, a corner of another or not', () => {
    const state = emptyState(5);
    state.water.fill(0);
    for (const [x, y] of [[30, 30], [31, 31], [40, 40], [41, 40]] as const) insertBuilding(state, 'road', x, y);
    expect([pathAlone(state, 30, 30), pathAlone(state, 31, 31), pathAlone(state, 40, 40), pathAlone(state, 41, 40)]).toEqual([true, true, false, false]);
    expect(PATH_PAINT_GLSL).toContain('if ((code & 15) == 0) return pathStones(');
  });

  it('runs on over a bridge, and stops at the edge of the map', () => {
    const state = emptyState(5);
    state.water.fill(0);
    insertBuilding(state, 'road', 10, 10);
    insertBuilding(state, 'bridge', 11, 10);
    insertBuilding(state, 'fence', 9, 10);
    expect([pathAt(state, 10, 10), pathAt(state, 11, 11), pathAt(state, 9, 10), pathAt(state, -1, 0), pathAt(state, 0, MAP_H)]).toEqual([true, true, false, false, false]);
  });
});

describe('lamplight on the ground', () => {
  it('is brightest at the lamp, gone a few tiles away, never past full, and cleared with the lamp', () => {
    const res = 3;
    const data = new Uint8Array(MAP_W * res * MAP_H * res);
    const at = (x: number, y: number): number => data[Math.floor(y * res) * MAP_W * res + Math.floor(x * res)]!;
    poolsInto(data, [20.5, 30.5, 2, 0.8]);
    const alone = at(20.5, 30.5);
    expect(alone).toBeGreaterThan(150);
    expect(at(21.5, 30.5)).toBeLessThan(alone);
    expect(at(24, 30.5)).toBe(0);
    poolsInto(data, [20.5, 30.5, 2, 0.8, 21, 30.5, 2, 0.8, 0, 0, 2, 0.8]);
    expect(at(20.5, 30.5)).toBeGreaterThan(alone);
    expect(at(0.2, 0.2)).toBeGreaterThan(100);
    poolsInto(data, [20.5, 30.5, 2, 0.4]);
    expect(at(20.5, 30.5)).toBeLessThan(alone * 0.6);
    poolsInto(data, []);
    expect(data.every((v) => v === 0)).toBe(true);
  });

  it('burns a fire at the door of every home and hall of the first two ages, inside their own ground', () => {
    const dark = lookKeys().filter((key) => { const look = lookOf(key); return look && look.age <= 2 && (look.kind === 'cottage' || look.kind === 'townhall'); });
    expect(dark.length).toBeGreaterThanOrEqual(8);
    expect(Object.keys(HEARTHS).sort()).toEqual([...dark].sort());
    for (const key of dark) {
      const [x, high, z] = HEARTHS[key]!, half = key.startsWith('cottage') ? 1 : 1.5;
      expect(Math.max(Math.abs(x), Math.abs(z)), key).toBeLessThanOrEqual(half);
      expect(high, key).toBeLessThan(1.2);
      // On the sides the viewer sees.
      expect(Math.max(x, z), key).toBeGreaterThan(0.4);
    }
  });

  it('has a light of its own for the lamps of every age, warm at first, cool in the last, and about as bright', () => {
    expect(LAMP_COLORS).toHaveLength(LAST_AGE);
    const warmth = LAMP_COLORS.map((c) => c.r - c.b);
    expect(warmth.every((w, i) => i === 0 || w <= warmth[i - 1]!)).toBe(true);
    expect(warmth[0]).toBeGreaterThan(0.6);
    expect(warmth.at(-1)).toBeLessThan(0);
    const bright = LAMP_COLORS.map((c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b);
    expect(Math.max(...bright) / Math.min(...bright)).toBeLessThan(1.35);
    expect(lampColor(0)).toBe(LAMP_COLORS[0]);
    expect(lampColor(99)).toBe(LAMP_COLORS.at(-1));
  });
});
