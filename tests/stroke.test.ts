// When the hand shows that one stroke of the finger takes several fields: once, and only to a player who taps them one by one.

import { expect, it } from 'vitest';
import { CROPS, EAT_SECONDS } from '../src/sim/defs';
import { deserialize, serialize } from '../src/sim/save';
import { TOWNHALL_X, TOWNHALL_Y, emptyState, insertBuilding, newGame, refreshCapacity, type Building, type GameState } from '../src/sim/state';
import { STROKE_HOLD, STROKE_LEAST, STROKE_TAPS, fieldTaken, strokeRoom, strokeShown, strokeToShow } from '../src/sim/stroke';
import { handStep } from '../src/ui/guide';
import { follower, putAway, tap } from './follower';
import { pass } from './helpers';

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

it('goes over a tile of open ground between two fields, but not over more', () => {
  const at = (gap: number): GameState => {
    const { state, fields } = village([[0, 0]]);
    for (const i of [1, 2]) insertBuilding(state, 'field', fields[0]!.x + i * (2 + gap), fields[0]!.y).crop = { kind: 'wheat', plantedAt: 0 };
    refreshCapacity(state);
    return state;
  };
  expect(strokeToShow(at(1), null)!.fields).toHaveLength(3);
  expect(strokeToShow(at(2), null)).toBeNull();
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
  // Over no more of a longer row than there is room for.
  const long = village([...ROW, [3, 0], [4, 0]]).state;
  long.food = long.storage - 4 * CROPS.wheat.food;
  expect(strokeToShow(long, null)!.fields).toHaveLength(4);
});

it('asks for room for three fields of a row that are ripe or soon will be, only while the lesson is due', () => {
  const { state, fields } = village(ROW);
  const three = 3 * CROPS.wheat.food;
  const sown = (left: number) => { for (const f of fields) f.crop = { kind: 'wheat', plantedAt: state.time - CROPS.wheat.growTime + left }; };
  expect(strokeRoom(state)).toBe(three);
  sown(STROKE_HOLD - 1);
  expect(strokeRoom(state)).toBe(three);
  sown(STROKE_HOLD + 1);
  expect(strokeRoom(state)).toBe(0);
  sown(0);
  fields[1]!.crop = null;
  expect(strokeRoom(state)).toBe(0);
  fields[1]!.crop = { kind: 'wheat', plantedAt: 0 };
  state.fieldTaps = STROKE_TAPS - 1;
  expect(strokeRoom(state)).toBe(0);
  fieldTaken(state, 0);
  expect(strokeRoom(state)).toBe(three);
  // Not for ever, where it cannot be shown; and never again after it.
  state.fieldTaps = 100;
  expect(strokeRoom(state)).toBe(0);
  state.fieldTaps = STROKE_TAPS;
  strokeShown(state);
  expect(strokeRoom(state)).toBe(0);
});

it('keeps that room for a short time only, and not when what is eaten meanwhile does not make enough of it', () => {
  const { state } = village(ROW);
  const three = 3 * CROPS.wheat.food;
  const from = state.time;
  expect(strokeRoom(state)).toBe(three);
  state.time = from + STROKE_HOLD - 0.1;
  expect(strokeRoom(state)).toBe(three);
  for (const later of [STROKE_HOLD, STROKE_HOLD + 30]) {
    state.time = from + later;
    expect(strokeRoom(state)).toBe(0);
  }
  state.time = from + 100;
  expect(strokeRoom(state)).toBe(three);
  state.food = state.storage - three + (STROKE_HOLD * state.population) / EAT_SECONDS;
  expect(strokeRoom(state)).toBe(three);
  state.food++;
  expect(strokeRoom(state)).toBe(0);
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

// The real rules, and fields where the hand puts them: scattered over the village, no three ever lay side by side.
it.each([101, 202, 303])('comes within ten minutes to a new player who follows the hand, quick or very slow (village %i)', (seed) => {
  for (const pace of [2.5, 10]) {
    const p = follower(newGame(seed));
    const { state, ctx } = p;
    let lesson = null;
    for (let next = 0; !lesson && state.time < 600;) {
      const free = !ctx.sheet && !ctx.selected && !ctx.label && (ctx.plot ?? null) === null && ctx.tool.type !== 'build';
      lesson = free ? strokeToShow(state, ctx.tool.type === 'seed' ? ctx.tool.crop : null) : null;
      if (state.time >= next) {
        next = state.time + pace;
        const s = handStep(state, ctx);
        if (s) tap(p, s);
        else putAway(ctx);
      }
      pass(state, 1);
    }
    expect(lesson?.fields.length, `a tap every ${pace} seconds`).toBeGreaterThanOrEqual(STROKE_LEAST);
  }
});
