// The first forty minutes of a player who only follows the hand (tests/follower.ts): there is always the next reward in sight,
// the Village comes in good time, and right after the first hall the hand says what comes now.

import { expect, it } from 'vitest';
import { newGame } from '../src/sim/state';
import { fairMorningSeed } from '../src/sim/weather';
import { follow, follower } from './follower';

const MINUTE = 60;

it.each([2, 6, 8])('has a goal paid or a new level at least every seven minutes, and no silence after the first hall (%i)', (n) => {
  const p = follower(newGame(fairMorningSeed(n * 7654321)));
  const { state } = p;
  let hall = Infinity;
  let last = 0;
  let had = '';
  let silent = 0;
  while (state.time < 40 * MINUTE) {
    silent = follow(p) ? 0 : silent + 1;
    if (state.era > 0) hall = Math.min(hall, state.time);
    if (state.time < hall + 5 * MINUTE && hall < Infinity) expect(silent, `silent ${Math.round(state.time - hall)} s after the hall`).toBeLessThanOrEqual(20);
    const has = `${state.goalsPaid.length} ${state.level}`;
    if (has !== had) [last, had] = [state.time, has];
    expect(state.time - last, `nothing new since minute ${(last / MINUTE).toFixed(1)}`).toBeLessThanOrEqual(7 * MINUTE);
    state.events.length = 0;
  }
  expect(hall).toBeGreaterThan(22 * MINUTE);
  expect(hall).toBeLessThan(30 * MINUTE);
  expect(state.goalsPaid).toEqual(expect.arrayContaining(['home2', 'stoneyard', 'lodge2', 'canal']));
}, 60_000);
