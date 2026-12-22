// Small helpers the rules' tests share.

import { DAY_SECONDS, DAY_START } from '../src/sim/defs';
import { stepEconomy } from '../src/sim/sim';
import type { GameState } from '../src/sim/state';

/** Lets play time pass, a second at a time, without villagers walking about. */
export function pass(state: GameState, seconds: number): void {
  for (let left = seconds; left > 0; left -= 1) stepEconomy(state, Math.min(1, left));
}

/** The game time of an hour (0 to 1) on day number `day` (a village starts on day 0, at DAY_START). */
export const timeAt = (day: number, hour: number): number => (day + hour - DAY_START) * DAY_SECONDS;
