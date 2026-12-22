// How the scripted players use the school, and what the report says about it:
// when each technology was found out, how long the village stood ready for the
// next hall but for research, and how much of the time there was something to
// find out.

import { TECHS, TECH_ORDER, type TechKind } from '../../src/sim/defs';
import { eraNeeds, leftBehind, LAST_ERA } from '../../src/sim/eras';
import { bestSchool, known, nextTowards, openTechs, researchError, researchWaits, schoolAge, startResearch } from '../../src/sim/research';
import { upgradePrice, type GameState } from '../../src/sim/state';

export interface TechMark {
  tech: TechKind;
  wallTime: number;
  activeTime: number;
}

export interface ResearchLog {
  /** Technologies found out, in order. */
  times: TechMark[];
  /** Active seconds in each era with everything the next hall asks for but the research. */
  blocked: number[];
  /** Active seconds since the village could first have a school; those with a research going on; and those with none, but one there to pay for. */
  seconds: number;
  running: number;
  choice: number;
}

export const newResearchLog = (): ResearchLog => ({ times: [], blocked: [], seconds: 0, running: 0, choice: 0 });

/** Counts `dt` active seconds. */
export function trackResearch(log: ResearchLog, state: GameState, dt: number, wallTime: number, activeTime: number): void {
  if (state.known.size > log.times.length) {
    for (const tech of state.known) if (!log.times.some((m) => m.tech === tech)) log.times.push({ tech, wallTime, activeTime });
  }
  if (state.era < LAST_ERA && !leftBehind(state).every((g) => g.group !== 'research' || g.techs.length === 0)) {
    const only = eraNeeds(state, state.era + 1).every((n) => n.met || n.group?.group === 'research');
    if (only) log.blocked[state.era] = (log.blocked[state.era] ?? 0) + dt;
  }
  if (state.level < 2) return;
  log.seconds += dt;
  if (state.research && !researchWaits(state)) log.running += dt;
  else if (openTechs(state).length > 0) log.choice += dt;
}

/** What only its price stands in the way of. */
const PRICE: ReadonlySet<string | null> = new Set(['coins', 'food', 'wood', 'stone']);

/**
 * Starts the next research when the school is free: what the hall or a goal
 * asks for first, else the cheapest thing there is once the purse holds twice
 * its price. True when one was started.
 */
export function startNextResearch(state: GameState, goal?: TechKind): boolean {
  if (state.research) return false;
  const wanted = [...(goal ? [goal] : []), ...leftBehind(state).find((g) => g.group === 'research')!.techs].map((tech) => nextTowards(state, tech));
  for (const tech of wanted) if (researchError(state, tech) === null) return startResearch(state, tech);
  // Saving for a key technology that is only a matter of coins comes first, and for the goal's own whatever it lacks.
  if (wanted.some((tech) => researchError(state, tech) === 'coins')) return false;
  if (goal && !known(state, goal) && PRICE.has(researchError(state, nextTowards(state, goal)))) return false;
  const extra = openTechs(state).filter((tech) => researchError(state, tech) === null && state.coins >= 2 * TECHS[tech].coins)
    .sort((a, b) => TECHS[a].coins - TECHS[b].coins)[0];
  return extra !== undefined && startResearch(state, extra);
}

/** The coins the way to `tech` asks for next: a better school, or the technology before it, or itself. */
export function techSavings(state: GameState, tech: TechKind): number {
  const next = nextTowards(state, tech);
  const school = bestSchool(state);
  if (school && schoolAge(state) < TECHS[next].age) return school.improvement ? 0 : upgradePrice(state, school.kind) ?? 0;
  return TECHS[next].coins;
}

/** The report's lines about research, for each style: `runs` of it. */
export function researchTable(styles: readonly { name: string; runs: readonly ResearchLog[] }[], median: (values: number[]) => number, time: (seconds: number) => string): string[] {
  const lines = ['## Research (longest wait of the next hall for research alone, in each era; share of play with a research going on, or one to start; technologies known)'];
  for (const { name, runs } of styles) {
    if (runs.length === 0) continue;
    const eras = Math.max(0, ...runs.map((r) => r.blocked.length));
    const waits = Array.from({ length: eras }, (_, era) => time(Math.max(...runs.map((r) => r.blocked[era] ?? 0))));
    const share = (of: (r: ResearchLog) => number): string => `${Math.round(100 * median(runs.map((r) => (r.seconds ? of(r) / r.seconds : 0))))}%`;
    lines.push(`${name.padEnd(16)} waits ${waits.join(' ') || '-'} · going on ${share((r) => r.running)} · or to start ${share((r) => r.running + r.choice)} · known ${median(runs.map((r) => r.times.length))}`);
    lines.push('  ' + TECH_ORDER.flatMap((tech) => {
      const at = runs.flatMap((r) => r.times.filter((m) => m.tech === tech).map((m) => m.wallTime));
      return at.length ? [`${tech} ${time(median(at))}`] : [];
    }).join(' · '));
  }
  return [...lines, ''];
}
