// One finger slid over fields that lie side by side harvests or sows them all. Players who tap them one by one are shown it
// once, by the hand (src/ui/guide.ts): when is decided here.

import { CROPS, EAT_SECONDS, isKind, type CropKind } from './defs';
import { amountOf, buildingIndex, cropProgress, cropStage, fits, onWildLand, roomFor, type Building, type GameState } from './state';

/** So many fields are taken one by one before the hand shows the quicker way. */
export const STROKE_TAPS = 10;
/** From so many fields side by side it is worth it, and no more than so many are shown. */
export const STROKE_LEAST = 3;
const STROKE_MOST = 5;
/** After so many the hand keeps no more room for it (`strokeRoom`): the fields are never where the player looks. */
const STROKE_LATE = 100;
/** It keeps room no longer than so many seconds in one piece, and then not again for the pause: a late lesson is better than a hand that rests (15 seconds at most). */
export const STROKE_HOLD = 12;
const STROKE_PAUSE = 45;
/** When it last began to. */
const heldFrom = new WeakMap<GameState, number>();

export interface Stroke {
  act: 'harvest' | 'sow';
  /** The fields in the order in which the finger passes over them: the straight line from the middle of one to the next crosses no more than a tile of other ground. */
  fields: Building[];
}

/** The player has harvested or sown a field: `run` is how many the same finger had taken before it without leaving the screen. */
export function fieldTaken(state: GameState, run: number): void {
  if (run > 0) state.strokeKnown = true;
  else state.fieldTaps++;
}

/** The hand has shown it: never again. */
export function strokeShown(state: GameState): void {
  state.strokeKnown = true;
}

/** Two fields side by side, with a tile between them at most: open ground does nothing under the finger, and in older villages the hand left a tile round every field. */
const beside = (a: Building, b: Building): boolean => {
  const x = Math.abs(a.x - b.x);
  const y = Math.abs(a.y - b.y);
  return ((x === 2 || x === 3) && y < 2) || ((y === 2 || y === 3) && x < 2);
};

/** The longest way over fields side by side, straight on where it can. */
function wayOver(fields: readonly Building[]): Building[] {
  let best: Building[] = [];
  const walk = (way: Building[]): void => {
    if (way.length > best.length) best = [...way];
    const at = way[way.length - 1]!;
    const from = way[way.length - 2];
    const ahead = from && fields.find((f) => f.x - at.x === at.x - from.x && f.y - at.y === at.y - from.y);
    for (const next of ahead ? [ahead, ...fields.filter((f) => f !== ahead)] : fields) {
      if (best.length === STROKE_MOST) return;
      if (!way.includes(next) && beside(at, next)) walk([...way, next]);
    }
  };
  for (const field of fields) walk([field]);
  return best;
}

/**
 * The stroke the hand should show now, or null: never when the player knows it, and not before they have tapped enough
 * fields one by one. With `seed` in hand it goes over empty fields, if the coins do for all of them, else over ripe ones,
 * if the store has room for all of them.
 */
export function strokeToShow(state: GameState, seed: CropKind | null): Stroke | null {
  if (state.strokeKnown || state.fieldTaps < STROKE_TAPS) return null;
  const mine = buildingIndex(state).producers.filter((b) => isKind(b.kind, 'field') && !onWildLand(state, b));
  if (seed) {
    const fields = wayOver(mine.filter((b) => !b.crop));
    if (fields.length >= STROKE_LEAST && state.coins >= CROPS[seed].cost * fields.length) return { act: 'sow', fields };
  }
  const fields = wayOver(mine.filter((b) => cropStage(state, b) === 3));
  // No more of them than there is room for.
  while (fields.length > STROKE_LEAST && !fits(state, 'food', foodOf(fields))) fields.pop();
  return fields.length >= STROKE_LEAST && fits(state, 'food', foodOf(fields)) ? { act: 'harvest', fields } : null;
}

const foodOf = (fields: readonly Building[]): number => fields.reduce((sum, b) => sum + amountOf(b), 0);

/**
 * Room in the store that the lesson needs: for three fields of a row, 0 when none is due. Whoever takes every field as soon as it
 * fits has no room for three once the store is full, and never sees it. Nobody waits long for it: the three are ripe or will be
 * within `STROKE_HOLD` seconds, and what is eaten in that time makes room enough.
 */
export function strokeRoom(state: GameState): number {
  if (state.strokeKnown || state.fieldTaps < STROKE_TAPS || state.fieldTaps >= STROKE_LATE) return 0;
  const soon = buildingIndex(state).producers.filter((b) => isKind(b.kind, 'field') && !!b.crop && !onWildLand(state, b)
    && (1 - cropProgress(state, b)) * CROPS[b.crop.kind].growTime <= STROKE_HOLD);
  const ripe = wayOver(soon.filter((b) => cropStage(state, b) === 3));
  const row = ripe.length >= STROKE_LEAST ? ripe : wayOver(soon);
  if (row.length < STROKE_LEAST) return 0;
  const room = foodOf(row.slice(0, STROKE_LEAST));
  if (room - roomFor(state, 'food') > (STROKE_HOLD * state.population) / EAT_SECONDS) return 0;
  let from = heldFrom.get(state) ?? -Infinity;
  if (state.time >= from + STROKE_HOLD + STROKE_PAUSE) heldFrom.set(state, (from = state.time));
  return state.time < from + STROKE_HOLD ? room : 0;
}
