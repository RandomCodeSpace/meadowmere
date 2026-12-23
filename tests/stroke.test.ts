// When the hand shows that one stroke of the finger takes several fields: once, and only to a player who taps them one by one.

import { expect, it } from 'vitest';
import { CROPS } from '../src/sim/defs';
import { deserialize, serialize } from '../src/sim/save';
import { TOWNHALL_X, TOWNHALL_Y, emptyState, insertBuilding, refreshCapacity, type Building, type GameState } from '../src/sim/state';
import { STROKE_TAPS, fieldTaken, strokeShown, strokeToShow } from '../src/sim/stroke';

/** A village with fields at these places, [column, row] of fields side by side, all ripe. */
function village(places: [number, number][], ripe = true): { state: GameState; fields: Building[] } {
  const state = emptyState(5);
  state.water.fill(0);
  insertBuilding(state, 'townhall', TOWNHALL_X, TOWNHALL_Y);
  state.time = 1000;
  state.coins = 1000;
  state.food = 0;
  const fields = places.map(([x, y]) => insertBuilding(state, 'field', TOWNHALL_X + 6 + 2 * x, TOWNHALL_Y + 2 * y));
  if (ripe) for (const f of fields) f.crop = { kind: 'wheat', plantedAt: 0 };
  refreshCapacity(state);
  for (let i = 0; i < STROKE_TAPS; i++) fieldTaken(state, 0);
  return { state, fields };
}
const ROW: [number, number][] = [[0, 0], [1, 0], [2, 0]];

it('comes after ten fields taken one by one, over three ripe ones side by side', () => {
  const { state, fields } = village(ROW);
  state.fieldTaps = STROKE_TAPS - 1;
  expect(strokeToShow(state, null)).toBeNull();
  fieldTaken(state, 0);
  const stroke = strokeToShow(state, null)!;
  expect(stroke.act).toBe('harvest');
  expect(stroke.fields.map((f) => f.id)).toEqual(fields.map((f) => f.id));
});

it('needs three that touch, and goes round a corner', () => {
  expect(strokeToShow(village([[0, 0], [1, 0], [3, 0], [1, 2]]).state, null)).toBeNull();
  // Corner to corner is not side by side: the finger would leave the fields.
  expect(strokeToShow(village([[0, 0], [1, 1], [2, 2]]).state, null)).toBeNull();
  const { fields } = strokeToShow(village([[0, 0], [1, 0], [1, 1], [0, 1]]).state, null)!;
  expect(fields).toHaveLength(4);
  for (let i = 1; i < fields.length; i++) expect(Math.abs(fields[i]!.x - fields[i - 1]!.x) + Math.abs(fields[i]!.y - fields[i - 1]!.y)).toBe(2);
  // A long row is shown in part, straight on.
  const long = strokeToShow(village([[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [1, 1]]).state, null)!;
  expect(long.fields).toHaveLength(5);
  expect(new Set(long.fields.map((f) => f.y)).size).toBe(1);
});

it('sows with seeds in hand, when the coins do for all of them', () => {
  const { state } = village(ROW, false);
  expect(strokeToShow(state, null)).toBeNull();
  expect(strokeToShow(state, 'potato')!.act).toBe('sow');
  state.coins = 3 * CROPS.potato.cost - 1;
  expect(strokeToShow(state, 'potato')).toBeNull();
});

it('waits for room in the store for all of them', () => {
  const { state } = village(ROW);
  state.food = state.storage - 2 * CROPS.wheat.food;
  expect(strokeToShow(state, null)).toBeNull();
  state.food -= CROPS.wheat.food;
  expect(strokeToShow(state, null)).not.toBeNull();
});

it('is shown once, never to a player who slides already, and a save remembers that', () => {
  const again = (state: GameState): GameState => deserialize(JSON.parse(JSON.stringify(serialize(state, 0))))!;
  const { state } = village(ROW);
  expect(serialize(state, 0)).not.toHaveProperty('sk');
  expect(again(state).strokeKnown).toBe(false);
  strokeShown(state);
  expect(strokeToShow(state, null)).toBeNull();
  expect(again(state).strokeKnown).toBe(true);
  const other = village(ROW).state;
  fieldTaken(other, 1);
  expect(strokeToShow(other, null)).toBeNull();
});
