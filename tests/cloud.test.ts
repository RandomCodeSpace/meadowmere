import { expect, test } from 'vitest';
import { contents, decide } from '../src/cloud/decision';
import { MAP_H, MAP_W } from '../src/sim/defs';
import { deserialize, serialize } from '../src/sim/save';
import { emptyState, insertBuilding, newGame, tileIndex, TOWNHALL_X, TOWNHALL_Y } from '../src/sim/state';

test('a new sign-in asks before either uploading or downloading', () => {
  expect(decide(null, 0)).toBe('choose');
  expect(decide(null, 3)).toBe('choose');
  expect(decide(3, 3)).toBe('current');
  expect(decide(3, 4)).toBe('choose');
});

test('a late background upload matches the disk copy only when the village is identical', () => {
  const disk = serialize(newGame(42), 123);
  expect(contents(disk)).toBe(contents({ ...disk, savedAt: 124 }));
  expect(contents(disk)).not.toBe(contents({ ...disk, coins: disk.coins + 1 }));
});

test('speed travels with the village, defaults to normal on old saves and stays bounded', () => {
  const state = newGame(42);
  state.speed = 10;
  const save = serialize(state, 123);
  expect(deserialize(save, true)?.speed).toBe(10);
  expect(deserialize({ ...save, speed: undefined }, true)?.speed).toBe(1);
  for (const speed of [0, -1, 1.5, 61, '10']) expect(deserialize({ ...save, speed }, true)).toBeNull();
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
