// How the scripted players build what the whole village builds together, the
// landmarks and the Great Works, and what the report says about it: when each
// was finished, what they took in each age, and whether the materials they
// took ever kept the next hall waiting.

import { BUILDINGS, ERAS, LANDMARKS, LANDMARK_KINDS, GREAT_WORK_KINDS, GREAT_WORK_STEPS, STORES, type GreatWorkKind, type LandmarkKind, type Stored } from '../../src/sim/defs';
import { eraNeeds, LAST_ERA } from '../../src/sim/eras';
import { bringToWork, openWorks, workCrates, workError, workStep } from '../../src/sim/greatworks';
import type { Crate } from '../../src/sim/goods';
import { FINISHED, bringToLandmark, landmarkCrates, landmarkError, landmarkStep, openLandmarks } from '../../src/sim/landmarks';
import { townHall, type GameState } from '../../src/sim/state';

export interface LandmarkLog {
  /** When each was finished, in order. */
  times: { kind: LandmarkKind | GreatWorkKind; wallTime: number }[];
  /** What they have taken in each era, and in how many trips. */
  spent: Record<Stored, number>[];
  trips: number[];
  /** Active seconds in each era in which the next hall waited only for its price, and would not have but for them. */
  held: number[];
  /** Active seconds in all; with a landmark being worked on; and with none, but one that can be. */
  seconds: number;
  running: number;
  choice: number;
}

export const newLandmarkLog = (): LandmarkLog => ({ times: [], spent: [], trips: [], held: [], seconds: 0, running: 0, choice: 0 });

/** Counts `dt` active seconds. */
export function trackLandmarks(log: LandmarkLog, state: GameState, dt: number, wallTime: number): void {
  const done = (kind: LandmarkKind | GreatWorkKind): void => { if (!log.times.some((m) => m.kind === kind)) log.times.push({ kind, wallTime }); };
  for (const kind of LANDMARK_KINDS) if (landmarkStep(state, kind) === FINISHED) done(kind);
  for (const kind of GREAT_WORK_KINDS) if (workStep(state, kind) === GREAT_WORK_STEPS) done(kind);
  log.seconds += dt;
  if (state.restoring) log.running += dt;
  else if (openLandmarks(state).length > 0) log.choice += dt;
  const spent = log.spent[state.era];
  const hall = townHall(state);
  if (!spent || !hall || hall.improvement || state.era >= LAST_ERA || !BUILDINGS[hall.kind].upgradeTo) return;
  // Everything but the materials, and no more missing of those than went out there.
  const missing = eraNeeds(state, state.era + 1).filter((n) => !n.met);
  if (missing.length > 0 && missing.every((n) => (n.kind === 'wood' || n.kind === 'stone') && n.need - n.have <= spent[n.kind])) {
    log.held[state.era] = (log.held[state.era] ?? 0) + dt;
  }
}

/** Brings one load, of what there is most of for its limit, but nothing the village is keeping (`keep`). */
function carry(state: GameState, log: LandmarkLog, crates: readonly Crate[], keep: Partial<Record<Stored, number>>, bring: (what: Stored) => number): boolean {
  for (const { what, now } of crates) {
    if (now === 0 || state[what] - now < (keep[what] ?? 0)) continue;
    const spent = (log.spent[state.era] ??= { food: 0, wood: 0, stone: 0 });
    const n = bring(what);
    spent[what] += n;
    log.trips[state.era] = (log.trips[state.era] ?? 0) + 1;
    return n > 0;
  }
  return false;
}

/** Brings a load to the landmark that is being worked on or the next one, else to a Great Work. True when there was one. */
export function buildTogether(state: GameState, log: LandmarkLog, keep: Partial<Record<Stored, number>>): boolean {
  const next = state.restoring?.kind ?? openLandmarks(state).sort((a, b) => LANDMARKS[a].age - LANDMARKS[b].age)[0];
  if (next && landmarkError(state, next) === null && carry(state, log, landmarkCrates(state, next), keep, (what) => bringToLandmark(state, next, what))) return true;
  return openWorks(state).some((kind) => workError(state, kind) === null && carry(state, log, workCrates(state, kind), keep, (what) => bringToWork(state, kind, what)));
}

/** The report's lines about it, for each style: `runs` of it. */
export function landmarkTable(styles: readonly { name: string; runs: readonly LandmarkLog[] }[], median: (values: number[]) => number, time: (seconds: number) => string): string[] {
  const lines = ['## Landmarks and Great Works (longest time the next hall waited for the materials they had taken, in each era; share of play with a landmark being worked on, or one to start; finished; what they took in each era and in how many trips: medians)'];
  for (const { name, runs } of styles) {
    if (runs.length === 0) continue;
    const eras = Math.max(1, ...runs.map((r) => Math.max(r.held.length, r.spent.length)));
    const held = Array.from({ length: eras }, (_, era) => time(Math.max(...runs.map((r) => r.held[era] ?? 0))));
    const share = (of: (r: LandmarkLog) => number): string => `${Math.round(100 * median(runs.map((r) => (r.seconds ? of(r) / r.seconds : 0))))}%`;
    lines.push(`${name.padEnd(16)} held ${held.join(' ')} · worked on ${share((r) => r.running)} · or to start ${share((r) => r.running + r.choice)} · finished ${median(runs.map((r) => r.times.length))}`);
    lines.push('  ' + [...LANDMARK_KINDS, ...GREAT_WORK_KINDS].flatMap((kind) => {
      const at = runs.flatMap((r) => r.times.filter((m) => m.kind === kind).map((m) => m.wallTime));
      return at.length ? [`${kind} ${time(median(at))}${at.length < runs.length ? ` (${at.length})` : ''}`] : [];
    }).join(' · '));
    for (let era = 0; era < eras; era++) {
      const took = STORES.map((what) => `${what} ${Math.round(median(runs.map((r) => r.spent[era]?.[what] ?? 0)))}`).join(' · ');
      lines.push(`  ${ERAS[era]!.name.padEnd(14)} ${took} · trips ${median(runs.map((r) => r.trips[era] ?? 0))}`);
    }
  }
  return [...lines, ''];
}
