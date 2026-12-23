// The first four visits of a player who comes for half an hour at a time, taps seldom and looks away a lot (`casual_30m` of the
// balance bot). What only quick players try out holds up a slow one: no goal may stand in the way for long.

import { expect, it } from 'vitest';
import { QUESTS } from '../src/sim/quests';
import { fairMorningSeed } from '../src/sim/weather';
import { buildCatalog } from '../tools/balance/catalog';
import { defaultStrategies, runStrategy } from '../tools/balance/strategies';

const MINUTE = 60;
const VISITS = 4;
const LONGEST = 15 * MINUTE;
/** These still stand longer for this player. Take one out as soon as the rules allow it, and put none in. */
const TOO_LONG = ['fields4', 'village', 'pop32', 'landmark1'];

it.each([5, 7, 9])('no goal stands longer than fifteen minutes, and none that pays as a surprise comes up (%i)', (n) => {
  const player = defaultStrategies(VISITS / 2, 0, 24).find((s) => s.id === 'casual_30m')!;
  const { goalStood } = runStrategy(player, buildCatalog(), fairMorningSeed(n * 7654321));
  const stood = Object.entries(goalStood);
  expect(stood.length).toBeGreaterThan(20);
  expect(stood.filter(([id, seconds]) => seconds > LONGEST && !TOO_LONG.includes(id))).toEqual([]);
  // One that is done is up for the moment in which it is paid.
  expect(stood.filter(([id, seconds]) => seconds > 2 && QUESTS.find((q) => q.id === id)!.quiet)).toEqual([]);
}, 60_000);
