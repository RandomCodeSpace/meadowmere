// Goods for what the whole village builds together: a step of a landmark or of a
// Great Work takes so much food, wood and stone, and never coins. The player
// brings what the stores can spare, in as many trips as it needs, and the work
// goes on as far as the goods reach. So full stores always have somewhere to go.

import { EAT_SECONDS, KEEP_FOOD_MINUTES, STORES, TRIP_MIN, type BuildStep, type Stored } from './defs';
import { limitOf, type GameState } from './state';

/** One step being built: what has been brought for it, and how many of its seconds are done. */
export interface Job {
  brought: Record<Stored, number>;
  done: number;
  /** When somebody is next sent out to work there. Never saved. */
  callAt?: number;
}

export const newJob = (): Job => ({ brought: { food: 0, wood: 0, stone: 0 }, done: 0 });

/** One of the things a step takes: how much it needs, how much is there, and how much one trip would bring now (0: not worth the way). */
export interface Crate {
  what: Stored;
  need: number;
  have: number;
  now: number;
}

/** What the store can give away: of the food, the villagers keep what they eat in a few minutes. */
const spare = (state: GameState, what: Stored): number =>
  Math.max(0, Math.floor(state[what] - (what === 'food' ? (state.population * 60 * KEEP_FOOD_MINUTES) / EAT_SECONDS : 0)));

/** How much of `what` a trip brings now: all that is missing, or a load that is worth the way, or nothing. */
export function load(state: GameState, step: BuildStep, job: Job | null, what: Stored): number {
  const missing = (step.goods[what] ?? 0) - (job?.brought[what] ?? 0);
  if (missing <= 0) return 0;
  const n = Math.min(missing, spare(state, what));
  return n >= missing || n >= limitOf(state, what) * TRIP_MIN ? n : 0;
}

/** What a step takes, for the interface. */
export function cratesOf(state: GameState, step: BuildStep, job: Job | null): Crate[] {
  return STORES.filter((what) => step.goods[what]).map((what) => ({ what, need: step.goods[what]!, have: job?.brought[what] ?? 0, now: load(state, step, job, what) }));
}

/** True when a trip can be made now, with anything the step still needs. */
export const canBring = (state: GameState, step: BuildStep, job: Job | null): boolean => STORES.some((what) => load(state, step, job, what) > 0);

/** Carries a load over. Returns how much it was. */
export function bring(state: GameState, step: BuildStep, job: Job, what: Stored): number {
  const n = load(state, step, job, what);
  state[what] -= n;
  job.brought[what] += n;
  return n;
}

/** How much of what a step takes is there, from 0 to 1: of all it takes alike. */
export function shareBrought(step: BuildStep, job: Job): number {
  let sum = 0;
  let kinds = 0;
  for (const what of STORES) {
    const need = step.goods[what];
    if (!need) continue;
    kinds++;
    sum += Math.min(1, job.brought[what] / need);
  }
  return kinds ? sum / kinds : 1;
}

/** True while there is work to do with the goods that are there. */
export const goesOn = (step: BuildStep, job: Job): boolean => job.done < step.seconds * shareBrought(step, job);

/** One second of work, as far as the goods reach. True once the step is done. */
export function workOn(step: BuildStep, job: Job): boolean {
  if (goesOn(step, job)) job.done += 1;
  return shareBrought(step, job) >= 1 && job.done + 1e-8 >= step.seconds;
}
