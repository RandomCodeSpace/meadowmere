// How the scripted players restore landmarks, and what the report says about
// it: when each step was started, how much of the time there was one to work on,
// and whether what they cost ever kept the next hall waiting.

import { BUILDINGS, LANDMARKS, LANDMARK_KINDS, type LandmarkKind } from '../../src/sim/defs';
import { eraNeeds, LAST_ERA } from '../../src/sim/eras';
import { FINISHED, landmarkError, landmarkStep, nextStep, openLandmarks, startRestoring } from '../../src/sim/landmarks';
import { townHall, type GameState } from '../../src/sim/state';

export interface LandmarkLog {
  /** When each landmark was finished, in order. */
  times: { kind: LandmarkKind; wallTime: number }[];
  /** Coins and materials that landmarks have cost in each era. */
  spent: { coins: number; wood: number; stone: number }[];
  /** Active seconds in each era in which the next hall waited only for its price, and would not have but for the landmarks. */
  held: number[];
  /** Active seconds in all; with one being worked on; and with none, but one that can be. */
  seconds: number;
  running: number;
  choice: number;
}

export const newLandmarkLog = (): LandmarkLog => ({ times: [], spent: [], held: [], seconds: 0, running: 0, choice: 0 });

/** Counts `dt` active seconds. */
export function trackLandmarks(log: LandmarkLog, state: GameState, dt: number, wallTime: number): void {
  for (const kind of LANDMARK_KINDS) {
    if (landmarkStep(state, kind) === FINISHED && !log.times.some((m) => m.kind === kind)) log.times.push({ kind, wallTime });
  }
  log.seconds += dt;
  if (state.restoring) log.running += dt;
  else if (openLandmarks(state).length > 0) log.choice += dt;
  const spent = log.spent[state.era];
  const hall = townHall(state);
  if (!spent || !hall || hall.improvement || state.era >= LAST_ERA || !BUILDINGS[hall.kind].upgradeTo) return;
  // Everything but the price, and no more missing of that than went to landmarks.
  const missing = eraNeeds(state, state.era + 1).filter((n) => !n.met);
  if (missing.length > 0 && missing.every((n) => (n.kind === 'coins' || n.kind === 'wood' || n.kind === 'stone') && n.need - n.have <= spent[n.kind])) {
    log.held[state.era] = (log.held[state.era] ?? 0) + dt;
  }
}

/**
 * Starts the next step of a landmark when nobody works on one: at once when the
 * goal asks for it, else once the purse holds twice its price on top of
 * `reserve`. Those whose gift the game has come first. True when one was started.
 */
export function restoreNext(state: GameState, log: LandmarkLog, goal: boolean, reserve: number, keep: Partial<Record<'wood' | 'stone', number>>): boolean {
  if (state.restoring) return false;
  const open = openLandmarks(state).sort((a, b) => Number(!!LANDMARKS[a].gift.waits) - Number(!!LANDMARKS[b].gift.waits));
  for (const kind of open) {
    if (landmarkError(state, kind) !== null) continue;
    const { coins, cost } = nextStep(state, kind)!;
    if (state.coins - coins < reserve + (goal ? 0 : coins)) continue;
    // Food for a few minutes, and what the goal needs of the materials.
    if (state[cost.what] - cost.amount < (cost.what === 'food' ? state.population * 4 : keep[cost.what] ?? 0)) continue;
    const spent = (log.spent[state.era] ??= { coins: 0, wood: 0, stone: 0 });
    spent.coins += coins;
    if (cost.what !== 'food') spent[cost.what] += cost.amount;
    return startRestoring(state, kind);
  }
  return false;
}

/** The report's lines about landmarks, for each style: `runs` of it. */
export function landmarkTable(styles: readonly { name: string; runs: readonly LandmarkLog[] }[], median: (values: number[]) => number, time: (seconds: number) => string): string[] {
  const lines = ['## Landmarks (longest time the next hall waited for what they had cost, in each era; share of play with one being worked on, or one to start; finished)'];
  for (const { name, runs } of styles) {
    if (runs.length === 0) continue;
    const eras = Math.max(1, ...runs.map((r) => r.held.length));
    const held = Array.from({ length: eras }, (_, era) => time(Math.max(...runs.map((r) => r.held[era] ?? 0))));
    const share = (of: (r: LandmarkLog) => number): string => `${Math.round(100 * median(runs.map((r) => (r.seconds ? of(r) / r.seconds : 0))))}%`;
    lines.push(`${name.padEnd(16)} held ${held.join(' ')} · worked on ${share((r) => r.running)} · or to start ${share((r) => r.running + r.choice)} · finished ${median(runs.map((r) => r.times.length))}`);
    lines.push('  ' + LANDMARK_KINDS.flatMap((kind) => {
      const at = runs.flatMap((r) => r.times.filter((m) => m.kind === kind).map((m) => m.wallTime));
      return at.length ? [`${kind} ${time(median(at))}`] : [];
    }).join(' · '));
  }
  return [...lines, ''];
}
