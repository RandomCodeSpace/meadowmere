// A villager says thank you. While the player saves for something large, nothing is paid and no level comes for a while: then
// somebody who lives there thanks them for what they did in that time, with a few coins. Play time only, and only in the first ages.

import { BUILDINGS, THANKS_COINS, THANKS_LAST_ERA, THANKS_MINUTES, isKind } from './defs';
import { onWildLand, type Building, type Citizen, type GameState } from './state';

export interface Thanks {
  /** Game time of the last goal paid, level or thank-you. */
  since: number;
  /** Goals paid and levels then, together. */
  had: number;
  /** What the player had harvested, collected, caught and granted by then. */
  did: number[];
}

export const emptyThanks = (): Thanks => ({ since: 0, had: -1, did: [0, 0, 0, 0] });

const had = (state: GameState): number => state.goalsPaid.length + state.level;
const did = (state: GameState): number[] => [state.stats.harvested, state.stats.collected, state.waterside.caught, state.stats.filled];

/** From now on, or from `since` on for a village that was saved then. */
export function thanksFrom(state: GameState, since = state.time): void {
  state.thanks = { since: Math.min(since, state.time), had: had(state), did: did(state) };
}

/** What was collected last, by its name: a batch begins when the one before it is taken. */
function collectedLast(state: GameState): string {
  let last: Building | undefined;
  for (const b of state.producers) {
    if (!isKind(b.kind, 'field') && !onWildLand(state, b) && (!last || b.batchStart > last.batchStart)) last = b;
  }
  return last ? `the ${BUILDINGS[last.kind].produce!.name.toLowerCase()}` : 'your work';
}

/** Who says it: somebody who is out of doors, so that the player sees them wave; with everybody at home, anybody. */
function whoThanks({ citizens, time }: GameState): Citizen {
  const from = Math.floor(time) % citizens.length;
  for (let i = 0; i < citizens.length; i++) {
    const c = citizens[(from + i) % citizens.length]!;
    if (!c.hidden) return c;
  }
  return citizens[from]!;
}

/** Runs once a game second, after the goals. */
export function stepThanks(state: GameState): void {
  if (state.era > THANKS_LAST_ERA) return;
  if (had(state) !== state.thanks.had) {
    thanksFrom(state);
    return;
  }
  if (state.time - state.thanks.since < THANKS_MINUTES * 60 || !state.citizens.length) return;
  const now = did(state);
  const more = now.map((n, i) => n - state.thanks.did[i]!);
  const most = Math.max(...more);
  // Nobody thanks for nothing: it waits until something is done.
  if (most <= 0) return;
  const what = ['the bread', collectedLast(state), 'the fish', 'your help'][more.indexOf(most)]!;
  state.coins += THANKS_COINS;
  state.events.push({ type: 'thanks', citizen: whoThanks(state).id, what, coins: THANKS_COINS });
  thanksFrom(state);
}
