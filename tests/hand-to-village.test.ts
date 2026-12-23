// Two slow players who only follow the hand (tests/follower.ts), in nine new villages: nobody waits for ever for the first
// town hall. One village stood for half an hour and more with all it needs but four villagers: their home had no water, and
// with a ripe field at every tap the hand never came to the well.

import { expect, it } from 'vitest';
import { currentQuest } from '../src/sim/quests';
import { step } from '../src/sim/sim';
import { newGame } from '../src/sim/state';
import { fairMorningSeed } from '../src/sim/weather';
import { handStep } from '../src/ui/guide';
import { follower, putAway, tap } from './follower';

const PLAYERS = [
  { who: 'a tap every ten seconds', pace: 10, here: 1, away: 0 },
  { who: 'forty seconds of play, then a minute of looking away', pace: 3, here: 40, away: 60 },
];
const cases = PLAYERS.flatMap((player) => [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ ...player, n })));

it.each(cases)('becomes a Village within 45 minutes, with food in the store: village $n, $who', ({ n, pace, here, away }) => {
  const { state, ctx } = follower(newGame(fairMorningSeed(n * 7654321)));
  let hungry = 0;
  for (let next = 0; state.era < 1;) {
    expect(state.time / 60, `${currentQuest(state)?.quest.id}: ${state.population} villagers, ${state.housing} beds`).toBeLessThan(45);
    if (state.food < 1 && state.population > 0) hungry++;
    if (state.time >= next && state.time % (here + away) < here) {
      next = state.time + pace;
      const s = handStep(state, ctx);
      if (s) tap({ state, ctx }, s);
      else putAway(ctx);
    }
    for (let i = 0; i < 10; i++) step(state, 0.1);
    state.events.length = 0;
  }
  expect(hungry).toBeLessThan(60);
}, 60_000);
