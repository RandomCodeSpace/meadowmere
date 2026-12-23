// The first four visits of a player who comes for half an hour at a time, taps seldom and looks away a lot (`casual_30m` of the
// balance bot). What only quick players try out holds up a slow one: no goal may stand in the way for long, something small comes
// at least every few minutes, and the first hall is up by the end of the second visit.

import { expect, it } from 'vitest';
import { QUESTS } from '../src/sim/quests';
import { fairMorningSeed } from '../src/sim/weather';
import { buildCatalog } from '../tools/balance/catalog';
import { defaultStrategies, runStrategy } from '../tools/balance/strategies';

const MINUTE = 60;
const VISITS = 4;
const LONGEST = 15 * MINUTE;
/** These may stand a little longer in a village where much goes wrong. Take one out as soon as the rules allow it. */
const UP_TO: Record<string, number> = { save_700: 18 * MINUTE, save_1050: 18 * MINUTE, land8: 18.5 * MINUTE };
const NO_REWARD = 7 * MINUTE;

it.each([5, 7, 9])('the hall in two visits, a reward every seven minutes, and no goal that stands for long (%i)', (n) => {
  const player = defaultStrategies(VISITS / 2, 0, 24).find((s) => s.id === 'casual_30m')!;
  const { goalStood, questTimes, rewardGap } = runStrategy(player, buildCatalog(), fairMorningSeed(n * 7654321));
  expect(questTimes.find((q) => q.id === 'village')!.activeTime).toBeLessThan(60 * MINUTE);
  expect(rewardGap).toBeLessThan(NO_REWARD);
  const stood = Object.entries(goalStood);
  expect(stood.length).toBeGreaterThan(20);
  expect(stood.filter(([id, seconds]) => seconds > (UP_TO[id] ?? LONGEST))).toEqual([]);
  // One that pays as a surprise is up for the moment in which it is paid.
  expect(stood.filter(([id, seconds]) => seconds > 2 && QUESTS.find((q) => q.id === id)!.quiet)).toEqual([]);
}, 60_000);
