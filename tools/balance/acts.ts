// What a player does in each age: every tap by what it did, what was built and
// improved, and how long the village saved for the things it bought.

import type { Job } from '../../src/sim/goods';
import { BUILDINGS, ERAS } from '../../src/sim/defs';
import { isDecoration } from '../../src/sim/categories';
import { plotsOwned, townHall, type GameState } from '../../src/sim/state';

export interface ActsLog {
  /** Taps in each era, by what they did. */
  taps: Record<string, number>[];
  /** What was built or improved in each era, by its name. */
  works: Record<string, number>[];
  /** Coins spent in each era, by what the tap did. */
  spent: Record<string, number>[];
  /** The longest time in each era from one purchase to the next, and what the next one was. */
  saved: { seconds: number; what: string }[];
  /** The dearest single thing in each era, in seconds of what came in then. */
  dearest: { seconds: number; what: string }[];
  /** Seconds since the last purchase, and in each era; coins that came in in each era. */
  since: number;
  seconds: number[];
  income: number[];
}

export const newActsLog = (): ActsLog => ({ taps: [], works: [], spent: [], saved: [], dearest: [], since: 0, seconds: [], income: [] });

/** What costs less than this many seconds of what comes in is bought in passing: nobody saves for it. */
const PURCHASE_SECONDS = 30;

/** What the village looked like before a tap: enough to say afterwards what the tap did. */
export interface Before {
  coins: number;
  counts: number[];
  buildings: number;
  lastId: number;
  research: string | undefined;
  /** All that has been brought to landmarks and Great Works for the steps now being built. */
  goods: number;
  works: Set<number>;
  hand: number;
}

const counts = (s: GameState): number[] => [s.stats.caravans, s.stats.traded, s.stats.filled, s.waterside.caught, s.stats.harvested, s.stats.collected, s.stats.planted, plotsOwned(s)];
const COUNTED = ['fill the caravan', 'trade with the merchant', 'grant a wish', 'catch a fish', 'harvest', 'collect', 'sow', 'buy land'];
const latestHand = (s: GameState): number => s.sites.reduce((at, b) => Math.max(at, b.lentAt ?? -1), -1);

const total = (job: Job): number => job.brought.food + job.brought.wood + job.brought.stone;
const goods = (s: GameState): number => Object.values(s.works).reduce((sum, work) => sum + total(work), s.restoring ? total(s.restoring) : 0);

export function before(state: GameState): Before {
  return {
    coins: state.coins, counts: counts(state), buildings: state.buildings.length, lastId: state.buildings.reduce((id, b) => Math.max(id, b.id), 0),
    research: state.research?.tech, goods: goods(state), works: new Set(state.sites.filter((b) => b.improvement).map((b) => b.id)), hand: latestHand(state),
  };
}

/** Says what a tap did, and names what it built or improved. */
function told(was: Before, state: GameState): { what: string; work?: string } {
  const improving = state.sites.find((b) => b.improvement && !was.works.has(b.id));
  if (improving) {
    const name = improving === townHall(state) ? `the hall of a ${ERAS[state.era + 1]?.name}` : BUILDINGS[improving.improvement!.to].name;
    return improving === townHall(state) ? { what: 'raise the hall', work: name } : { what: 'improve a building', work: name };
  }
  const fresh = state.buildings.find((b) => b.id > was.lastId);
  if (fresh) {
    const kind = fresh.construction?.kind ?? fresh.kind;
    return { what: isDecoration(kind) ? 'put up a decoration' : 'build', work: BUILDINGS[kind].name };
  }
  if (state.research && state.research.tech !== was.research) return { what: 'begin a research' };
  if (goods(state) > was.goods) return { what: 'bring goods to build' };
  const now = counts(state);
  const counted = now.findIndex((n, i) => n > was.counts[i]!);
  if (counted >= 0) return { what: COUNTED[counted]! };
  if (latestHand(state) > was.hand) return { what: 'lend a hand' };
  if (state.buildings.length < was.buildings) return { what: 'clear a tree or rock' };
  return { what: 'something else' };
}

/** Counts `dt` seconds in which `income` coins came in, and the tap in them, if there was one. */
export function trackActs(log: ActsLog, state: GameState, dt: number, income: number, was: Before | null, era: number): void {
  log.since += dt;
  log.seconds[era] = (log.seconds[era] ?? 0) + dt;
  log.income[era] = (log.income[era] ?? 0) + income;
  if (!was) return;
  const { what, work } = told(was, state);
  const taps = log.taps[era] ??= {};
  taps[what] = (taps[what] ?? 0) + 1;
  if (work) {
    const works = log.works[era] ??= {};
    works[work] = (works[work] ?? 0) + 1;
  }
  if (was.coins > state.coins) {
    const spent = log.spent[era] ??= {};
    spent[what] = (spent[what] ?? 0) + was.coins - state.coins;
  }
  const rate = log.income[era]! / log.seconds[era]!;
  const price = (was.coins - state.coins) / Math.max(rate, 1e-6);
  if (price < PURCHASE_SECONDS) return;
  const bought = work ?? what;
  if (log.since > (log.saved[era]?.seconds ?? 0)) log.saved[era] = { seconds: log.since, what: bought };
  // The first minutes of an age say little about what comes in during it.
  if (log.seconds[era]! > 600 && price > (log.dearest[era]?.seconds ?? 0)) log.dearest[era] = { seconds: price, what: bought };
  log.since = 0;
}

/** The report's lines: `runs` of one style each, all villages of a style together. */
export function actsTable(styles: readonly { name: string; runs: readonly ActsLog[] }[], median: (values: number[]) => number, time: (seconds: number) => string): string[] {
  const lines = ['## Taps (share of all taps in each age, the ten most frequent; what was built and improved most; where the coins went; the longest time from one purchase to the next and the dearest single thing in minutes of what comes in: median, worst and what it was)'];
  const most = (logs: readonly Record<string, number>[], n: number, show: (count: number, all: number) => string): string => {
    const sum: Record<string, number> = {};
    for (const log of logs) for (const [what, count] of Object.entries(log)) sum[what] = (sum[what] ?? 0) + count;
    const all = Object.values(sum).reduce((a, b) => a + b, 0);
    return Object.entries(sum).sort((a, b) => b[1] - a[1]).slice(0, n).map(([what, count]) => `${what} ${show(count, all)}`).join(' · ');
  };
  const worst = (marks: readonly { seconds: number; what: string }[]): string => {
    if (!marks.length) return '-';
    const top = marks.reduce((a, b) => (b.seconds > a.seconds ? b : a));
    return `${time(median(marks.map((m) => m.seconds)))}/${time(top.seconds)} (${top.what})`;
  };
  for (const { name, runs } of styles) {
    ERAS.forEach((age, era) => {
      const of = <T>(pick: (log: ActsLog) => (T | undefined)[]): T[] => runs.map((r) => pick(r)[era]).filter((x) => x !== undefined);
      const taps = of((r) => r.taps);
      if (!taps.length) return;
      lines.push(`${name.padEnd(14)} ${age.name.padEnd(14)} ${most(taps, 10, (count, all) => `${Math.round((100 * count) / all)}%`)}`);
      lines.push(`${''.padEnd(29)} works: ${most(of((r) => r.works), 12, (count) => String(Math.round(count / runs.length)))}`);
      lines.push(`${''.padEnd(29)} coins: ${most(of((r) => r.spent), 6, (count, all) => `${Math.round((100 * count) / all)}%`)}`);
      lines.push(`${''.padEnd(29)} between purchases ${worst(of((r) => r.saved))} · dearest ${worst(of((r) => r.dearest))}`);
    });
  }
  return [...lines, ''];
}
