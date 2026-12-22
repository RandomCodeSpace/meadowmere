// The drawn edge of fresh water (src/render/effects.ts): it is rounded, and keeps off the trees that stand by it.
import { describe, expect, it } from 'vitest';
import { bankShare } from '../src/render/effects';
import { MAP_H, MAP_W } from '../src/sim/defs';
import { deserialize, type SaveData } from '../src/sim/save';
import { newGame, tileIndex, type GameState } from '../src/sim/state';

const FILES = import.meta.glob<string>('./fixtures/before-*.json', { query: '?raw', import: 'default', eager: true });
const VILLAGES = [...Object.values(FILES).map((text) => deserialize(JSON.parse(text) as SaveData)!), ...[101, 7, 42].map((seed) => newGame(seed))];
/** Water shows where the outline passes about this (the banks wander a little round it). */
const WATER = 0.47;

function drawn(state: GameState, keepOff: boolean): { trees: number[]; water: number[] } {
  const wet = (x: number, y: number): number => (x >= 0 && y >= 0 && x < MAP_W && y < MAP_H ? state.water[tileIndex(x, y)]! : 0);
  const stands = new Set(state.buildings.filter((b) => /^(tree_|bush$)/.test(b.kind)).map((b) => tileIndex(b.x, b.y)));
  const tree = (x: number, y: number): boolean => keepOff && x >= 0 && y >= 0 && x < MAP_W && y < MAP_H && stands.has(tileIndex(x, y));
  /** What the middle of a tile shows: the mean of its corners. */
  const middle = (x: number, y: number): number => (bankShare(x, y, wet, tree) + bankShare(x + 1, y, wet, tree) + bankShare(x, y + 1, wet, tree) + bankShare(x + 1, y + 1, wet, tree)) / 4;
  const out = { trees: [] as number[], water: [] as number[] };
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
    if (wet(x, y)) out.water.push(middle(x, y));
    else if (stands.has(tileIndex(x, y))) out.trees.push(middle(x, y));
  }
  return out;
}

describe('the drawn bank', () => {
  it('keeps off the trees beside it, and closes no water', () => {
    let before = 0;
    let after = 0;
    for (const state of VILLAGES) {
      const plain = drawn(state, false);
      const kept = drawn(state, true);
      before += plain.trees.filter((v) => v > 0.3).length;
      after += kept.trees.filter((v) => v > 0.3).length;
      // Nothing gains water by it, and what showed as water still does.
      kept.trees.forEach((v, i) => expect(v).toBeLessThanOrEqual(plain.trees[i]! + 1e-9));
      kept.water.forEach((v, i) => { if (plain.water[i]! > WATER) expect(v).toBeGreaterThan(WATER); });
    }
    expect(before).toBeGreaterThan(20);
    // Those left stand by a ditch or a corner of water that would close.
    expect(after).toBeLessThan(before / 4);
  });

  it('is the share of water round a corner where no tree stands', () => {
    const wet = (x: number, y: number): number => (x < 3 && y < 3 ? 1 : 0);
    const none = (): boolean => false;
    expect(bankShare(1, 1, wet, none)).toBe(1);
    expect(bankShare(3, 1, wet, none)).toBe(0.5);
    expect(bankShare(3, 3, wet, none)).toBe(0.25);
    expect(bankShare(5, 5, wet, none)).toBe(0);
  });
});
