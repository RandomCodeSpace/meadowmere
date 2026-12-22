// What each age of a village was like: how long it took, what came in and
// from where, how many wishes were granted, and what its next hall waited for.

import { ERAS, type Stored } from '../../src/sim/defs';
import { eraNeeds } from '../../src/sim/eras';
import { limitOf, townHall, type GameState } from '../../src/sim/state';

export interface AgeLog {
  seconds: number;
  /** Coins that came in, from everything, and from wishes alone. */
  income: number;
  wishCoins: number;
  wishes: number;
  /** Taps of the player that did something, the longest time between two of them, and the time since the last. */
  taps: number;
  longestGap: number;
  gap: number;
  /** Coins in the chest when the age was over. */
  left: number;
  /** Seconds the next hall waited for each need, more than one at a time, and those it was being raised in. */
  waits: Record<string, number>;
  /** Seconds each store was full, or nearly: what is made then is of no use. */
  full: Record<Stored, number>;
}

export type AgesLog = AgeLog[];

const STORED: readonly Stored[] = ['food', 'wood', 'stone'];
/** A store this full takes no more of most batches. */
const FULL = 0.97;

const at = (log: AgesLog, era: number): AgeLog => log[era] ??= { seconds: 0, income: 0, wishCoins: 0, wishes: 0, taps: 0, longestGap: 0, gap: 0, left: 0, waits: {}, full: { food: 0, wood: 0, stone: 0 } };

/** Counts `dt` seconds, in which `income` coins came in, the player did something useful or not, and the wishes just granted. */
export function trackAge(log: AgesLog, state: GameState, dt: number, income: number, tapped: boolean, wishes: { count: number; coins: number }): void {
  const age = at(log, state.era);
  age.income += income;
  age.wishes += wishes.count;
  age.wishCoins += wishes.coins;
  age.left = state.coins;
  if (dt <= 0) return;
  age.gap += dt;
  age.longestGap = Math.max(age.longestGap, age.gap);
  if (tapped) {
    age.taps++;
    age.gap = 0;
  }
  const before = Math.floor(age.seconds / 10);
  age.seconds += dt;
  // Every ten seconds is often enough to see what is full, and what the hall waits for.
  if (Math.floor(age.seconds / 10) === before) return;
  for (const what of STORED) if (state[what] >= limitOf(state, what) * FULL) age.full[what] += 10;
  if (state.era + 1 >= ERAS.length) return;
  if (townHall(state)?.improvement) {
    age.waits.raising = (age.waits.raising ?? 0) + 10;
    return;
  }
  for (const n of eraNeeds(state, state.era + 1)) {
    if (n.met) continue;
    const what = n.group?.group ?? n.kind;
    age.waits[what] = (age.waits[what] ?? 0) + 10;
  }
}

/** The report's lines: `runs` of one style each. */
export function agesTable(styles: readonly { name: string; runs: readonly AgesLog[] }[], median: (values: number[]) => number, time: (seconds: number) => string): string[] {
  const lines = ['## Ages (median: how long, taps a minute and the longest time between two, coins a minute, wishes an hour, share of the coins that wishes paid, coins left at the end, how long the stores of food, wood and stone were full, what the next hall waited for)'];
  for (const { name, runs } of styles) {
    ERAS.forEach((era, i) => {
      const logs = runs.flatMap((r) => r[i] ?? []).filter((a) => a.seconds > 0);
      if (!logs.length) return;
      const m = (of: (a: AgeLog) => number): number => median(logs.map(of));
      const waits = new Set(logs.flatMap((a) => Object.keys(a.waits)));
      const share = [...waits].map((w) => [w, m((a) => (a.waits[w] ?? 0) / a.seconds)] as const).filter(([, s]) => s >= 0.1).sort((a, b) => b[1] - a[1]);
      lines.push([
        name.padEnd(14), era.name.padEnd(14), time(m((a) => a.seconds)).padStart(7), `${Math.round(m((a) => (60 * a.income) / a.seconds))}/min`.padStart(9),
        `${m((a) => (60 * a.taps) / a.seconds).toFixed(1)} taps`.padStart(10), time(m((a) => a.longestGap)).padStart(6),
        `${Math.round(m((a) => (3600 * a.wishes) / a.seconds))}/h`.padStart(6), `${Math.round(100 * m((a) => (a.income ? a.wishCoins / a.income : 0)))}%`.padStart(4),
        `${Math.round(m((a) => a.left))} left`.padStart(13), ` full ${STORED.map((what) => `${Math.round(100 * m((a) => a.full[what] / a.seconds))}%`).join('/')} `, ` ${share.map(([w, s]) => `${w} ${Math.round(100 * s)}%`).join(' · ')}`,
      ].join(' '));
    });
  }
  return [...lines, ''];
}
