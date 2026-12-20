import { expect, test } from 'vitest';
import { contents, decide } from '../src/cloud/decision';
import { MAP_H, MAP_W } from '../src/sim/defs';
import { deserialize, serialize } from '../src/sim/save';
import { emptyState, insertBuilding, newGame, tileIndex, TOWNHALL_X, TOWNHALL_Y } from '../src/sim/state';

test('only an untouched phone automatically takes an existing cloud village', () => {
  const fresh = serialize(newGame(42), Date.now());
  expect(decide(fresh, null, 3)).toBe('download');
  expect(decide({ ...fresh, coins: fresh.coins + 1 }, null, 3)).toBe('choose');
  expect(decide({ ...fresh, b: fresh.b.slice(0, -1) }, null, 3)).toBe('choose');
  expect(decide(fresh, null, 0)).toBe('upload');
  expect(decide(fresh, 3, 3)).toBe('current');
  expect(decide(fresh, 3, 4)).toBe('choose');
});

test('a late background upload matches the disk copy only when the village is identical', () => {
  const disk = serialize(newGame(42), 123);
  expect(contents(disk)).toBe(contents({ ...disk, savedAt: 124 }));
  expect(contents(disk)).not.toBe(contents({ ...disk, coins: disk.coins + 1 }));
});

test('a full map of one-tile decorations fits the cloud limit', () => {
  const state = emptyState(42);
  state.time = 10000000;
  state.owned.fill(1);
  insertBuilding(state, 'townhall', TOWNHALL_X, TOWNHALL_Y);
  for (let x = 0; x < MAP_W; x++) for (let y = 0; y < MAP_H; y++) {
    const i = tileIndex(x, y);
    if (state.water[i] || state.grid[i]) continue;
    insertBuilding(state, 'pumpkin_patch_decor', x, y);
  }
  const data = serialize(state, Date.now());
  expect(deserialize(data, true)).toBeTruthy();
  const bytes = new TextEncoder().encode(JSON.stringify({ base: 10000, save: data })).length;
  expect(bytes).toBeLessThan(512 * 1024);
});
