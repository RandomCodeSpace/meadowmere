// Players who only follow the hand (tests/follower.ts), slow and very quick, in nine new villages.

import { expect, it } from 'vitest';
import { FOLLOWERS, playFollower } from './follower';

const VILLAGES = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const [veryQuick, quick, verySlow, looksAway] = FOLLOWERS;
/** Seconds the hand may show nothing while something ripe has room in the store: any longer, and it looks as if it had forgotten the field. */
const SILENT = 15;

// One village stood for half an hour and more with all the hall needs but four villagers: their home had no water, and with a
// ripe field at every tap the hand never came to the well.
it.each([verySlow, looksAway].flatMap((player) => VILLAGES.map((n) => ({ ...player, n }))))('becomes a Village within 45 minutes, with food in the store: village $n, $who', ({ n, ...player }) => {
  const { village, hungry, stood, silent, silentAt } = playFollower(player, n, 45);
  expect(village, [...stood.keys()].pop()).not.toBeNull();
  expect(hungry).toBeLessThan(60);
  expect(silent, `in minute ${silentAt.toFixed(1)}`).toBeLessThanOrEqual(SILENT);
}, 60_000);

// Whoever taps every 0.9 seconds soon has a full store. A small harvest went in as soon as it fitted, so the potatoes of a goal
// stood ripe for eight minutes, and three ripe fields never had room at once.
it('keeps no goal of a very quick player waiting behind a full store for over four minutes, and teaches the stroke within ten', () => {
  const runs = VILLAGES.map((n) => playFollower(veryQuick, n, 10));
  for (const [i, { stood }] of runs.entries()) for (const [goal, minutes] of stood) expect(minutes, `${goal} in village ${VILLAGES[i]}`).toBeLessThanOrEqual(4);
  expect(runs.filter(({ lesson }) => lesson !== null).length).toBeGreaterThanOrEqual(8);
}, 60_000);

// The room it kept for the lesson once let the hand rest for 48 seconds beside six ripe fields; with real taps, where a row is not always in sight, for 58.
it.each([{ ...veryQuick, sees: true }, { ...veryQuick, sees: false }, { ...quick, sees: true }])('never leaves a ripe field that has room for over 15 seconds without a word: $who, sees the lesson: $sees', ({ sees, ...player }) => {
  for (const n of VILLAGES) {
    const { silent, silentAt } = playFollower(player, n, 15, sees);
    expect(silent, `village ${n}, minute ${silentAt.toFixed(1)}`).toBeLessThanOrEqual(SILENT);
  }
}, 60_000);
