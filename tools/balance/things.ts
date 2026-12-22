// How much there is to do: every second of play, how many different useful
// things a player could do right now, and the longest a village went with fewer
// than three of them, or with none.

import { BUILDINGS, CROPS, MATERIALS, PLOT_COUNT, REQUESTS, isKind, type BuildingKind, type Material, type Stored } from '../../src/sim/defs';
import { eraNeeds, leftBehind, populationCap } from '../../src/sim/eras';
import { openWorks, workCrates, workError } from '../../src/sim/greatworks';
import { landmarkCrates, landmarkError, openLandmarks } from '../../src/sim/landmarks';
import { currentQuest, regionsOwned } from '../../src/sim/quests';
import { canGive } from '../../src/sim/requests';
import { shipsOf } from '../../src/sim/ships';
import { openTechs, researchError } from '../../src/sim/research';
import { canFill, caravanHere, merchantHere, swapError } from '../../src/sim/trade';
import {
  atBuildLimit, canLendHand, improvementCost, landError, onWildLand, produceReady, cropStage, tileOwned, townHall, upgradeError, waitsForRoom, type Building, type GameState,
  defNow,
} from '../../src/sim/state';
import { activeFish, fishingSpot, type Fish } from '../../src/sim/water';

/** What the plan promises an active player at any moment. */
export const ENOUGH_THINGS = 3;

export interface ThingsLog {
  seconds: number;
  /** Seconds with at least ENOUGH_THINGS, and with nothing. */
  enough: number;
  none: number;
  /** The longest stretch with fewer than ENOUGH_THINGS, and with nothing, in each era. */
  longestFew: number[];
  longestNone: number[];
  /** Seconds in each era, and those with at least ENOUGH_THINGS. */
  inEra: number[];
  enoughInEra: number[];
  /** Seconds in each era with fewer than two things, and the longest stretch of it: what waiting for a big price feels like. */
  bareInEra: number[];
  longestBare: number[];
  /** When each thing was last there to do, and the seconds in each era with ENOUGH_THINGS there within the last RECENT_SECONDS: a quick player leaves nothing open for long. */
  last: Map<string, number>;
  recentInEra: number[];
  /** Seconds in each era with each sort of thing to do. */
  sorts: Record<string, number>[];
  few: number;
  bare: number;
  empty: number;
  /** Seconds since the last look. */
  unseen: number;
}

export const newThingsLog = (): ThingsLog => ({ seconds: 0, enough: 0, none: 0, longestFew: [], longestNone: [], inEra: [], enoughInEra: [], bareInEra: [], longestBare: [], last: new Map(), recentInEra: [], sorts: [], few: 0, bare: 0, empty: 0, unseen: 0 });

const seen: Fish[] = [];

/**
 * First levels of what makes, helps or stores something. Only what has levels:
 * a haystack or a stack of crates can always be put up for a few coins, and
 * nobody needs another one, so it is no useful thing to do.
 */
const WORTH_BUILDING = Object.values(BUILDINGS).filter((d) => d.category && d.upgradeTo && (d.produce || d.helps || d.storage)).map((d) => d.kind);

/** Land to put it on is there: anywhere, or a plot of its region. */
function regionOpen(state: GameState, kind: BuildingKind): boolean {
  const { region } = BUILDINGS[kind];
  return !region || regionsOwned(state).has(region);
}

/** A building the player may put up now, and can pay for. */
function buildable(state: GameState, kind: BuildingKind): boolean {
  const def = defNow(state, kind);
  return state.level >= def.level && state.era >= (def.era ?? 0) && state.coins >= def.cost
    && state.wood >= (def.wood ?? 0) && state.stone >= (def.stone ?? 0) && !atBuildLimit(state, kind);
}

/** The materials that an improvement, a landmark or a Great Work waits for. */
export function shortOf(state: GameState): Material[] {
  const wanted: Partial<Record<Stored, number>>[] = leftBehind(state).flatMap((g) => g.behind).map((id) => improvementCost(state, state.byId.get(id)!.kind));
  const next = state.restoring?.kind ?? openLandmarks(state)[0];
  const crates = [...(next ? landmarkCrates(state, next) : []), ...openWorks(state).flatMap((kind) => workCrates(state, kind))];
  return MATERIALS.filter((what) => wanted.some((cost) => (cost[what] ?? 0) > state[what]) || crates.some((c) => c.what === what && c.need - c.have > state[what]));
}

/** A wild tree (for wood) or rock (for stone) on the village's own land, or undefined. */
export const wildTree = (state: GameState, what: Material): Building | undefined =>
  state.buildings.find((b) => b.id < state.wildBelow && b.kind.startsWith(what === 'wood' ? 'tree_' : 'rock') && tileOwned(state, b.x, b.y));

/** The different useful things to do now. Looking around, or decorating for its own sake, does not count. */
export function usefulThings(state: GameState): string[] {
  const out: string[] = [];
  // What the hands look after counts too: a tap in time brings a fifth more and five times the experience (AUTO_DELAY, AUTO_XP).
  const mine = state.producers.filter((b) => !onWildLand(state, b) && !waitsForRoom(state, b));
  if (mine.some((b) => isKind(b.kind, 'field') && cropStage(state, b) === 3)) out.push('harvest');
  if (mine.some((b) => !isKind(b.kind, 'field') && produceReady(state, b))) out.push('collect');
  if (state.coins >= CROPS.wheat.cost && mine.some((b) => isKind(b.kind, 'field') && !b.crop)) out.push('sow');
  const fishing = activeFish(state, seen);
  if (seen.slice(0, fishing).some((f) => fishingSpot(state, f.x, f.y))) out.push('fish');
  for (const { request: r } of state.requests.slots) {
    if (!r) continue;
    const { ask } = REQUESTS[r.kind];
    const target = state.byId.get(r.target);
    // What a wish asks to harvest, collect or fish is counted above; goods to be brought only once they are there.
    const now = ask.do === 'bring' ? canGive(state, r)
      : ask.do === 'place' ? ask.kinds.some((kind) => buildable(state, kind))
        : ask.do === 'path' ? buildable(state, 'road')
          : ask.do === 'need' ? buildable(state, ask.need === 'water' ? 'well' : 'market')
            : ask.do === 'improve' ? !!target && upgradeError(state, target) === null
              : ask.do === 'assign' || (ask.do === 'count' && ask.stat === 'traded');
    if (now) out.push(`wish ${r.kind}`);
  }
  // The same for what a ship asks for: fish are counted above.
  for (const s of shipsOf(state)) if (s.give || s.building || s.place) out.push(`ship ${s.kind}`);
  const wished = new Set(state.requests.slots.map((s) => s.request?.target));
  const hall = townHall(state);
  if (state.buildings.some((b: Building) => b !== hall && !wished.has(b.id) && upgradeError(state, b) === null)) out.push('improve');
  if (hall && upgradeError(state, hall) === null && eraNeeds(state, state.era + 1).every((n) => n.met)) out.push('raise the hall');
  if (openTechs(state).some((tech) => researchError(state, tech) === null)) out.push('research');
  if (openLandmarks(state).some((kind) => landmarkError(state, kind) === null)) out.push('landmark');
  if (openWorks(state).some((kind) => [null, 'place'].includes(workError(state, kind)))) out.push('great work');
  if (state.sites.some((b) => canLendHand(state, b))) out.push('hand');
  const goal = currentQuest(state)?.quest.building;
  if (goal && buildable(state, goal)) out.push('goal');
  // What the next hall asks for, or another workplace, helper or store.
  if (WORTH_BUILDING.some((kind) => kind !== goal && buildable(state, kind) && regionOpen(state, kind))) out.push('build');
  // Wild trees and rocks on the village's own land, while something waits for what they give.
  for (const what of shortOf(state)) if (wildTree(state, what)) out.push(`clear for ${what}`);
  if (state.housing < populationCap(state.era) && goal !== 'cottage' && buildable(state, 'cottage')) out.push('home');
  for (let plot = 0; plot < PLOT_COUNT; plot++) {
    if (landError(state, plot) !== null) continue;
    out.push('land');
    break;
  }
  if (caravanHere(state) && canFill(state, state.caravan.order!)) out.push('caravan');
  if (merchantHere(state) && swapError(state) === null) out.push('merchant');
  return out;
}

/** What was there to do this short a time ago was within reach. */
const RECENT_SECONDS = 30;

/** How often to look: working out all there is to do takes a while. No stretch is known to better than this. */
const LOOK_SECONDS = 4;

/** Counts `passed` active seconds. */
export function trackThings(log: ThingsLog, state: GameState, passed: number): void {
  log.unseen += passed;
  if (log.unseen < LOOK_SECONDS) return;
  const dt = log.unseen;
  log.unseen = 0;
  const things = usefulThings(state);
  const n = things.length;
  log.seconds += dt;
  if (n >= ENOUGH_THINGS) log.enough += dt;
  if (n === 0) log.none += dt;
  log.few = n >= ENOUGH_THINGS ? 0 : log.few + dt;
  log.bare = n >= 2 ? 0 : log.bare + dt;
  log.empty = n > 0 ? 0 : log.empty + dt;
  const { era } = state;
  log.bareInEra[era] = (log.bareInEra[era] ?? 0) + (n < 2 ? dt : 0);
  log.longestBare[era] = Math.max(log.longestBare[era] ?? 0, log.bare);
  for (const what of things) log.last.set(what, state.time);
  let recent = 0;
  for (const at of log.last.values()) if (at > state.time - RECENT_SECONDS) recent++;
  log.recentInEra[era] = (log.recentInEra[era] ?? 0) + (recent >= ENOUGH_THINGS ? dt : 0);
  const sorts = log.sorts[era] ??= {};
  for (const what of new Set(things.map((t) => t.split(' ')[0]!))) sorts[what] = (sorts[what] ?? 0) + dt;
  log.inEra[era] = (log.inEra[era] ?? 0) + dt;
  log.enoughInEra[era] = (log.enoughInEra[era] ?? 0) + (n >= ENOUGH_THINGS ? dt : 0);
  log.longestFew[era] = Math.max(log.longestFew[era] ?? 0, log.few);
  log.longestNone[era] = Math.max(log.longestNone[era] ?? 0, log.empty);
}

/** The report's lines about it, for each style: `runs` of it. */
export function thingsTable(styles: readonly { name: string; runs: readonly ThingsLog[] }[], median: (values: number[]) => number, time: (seconds: number) => string): string[] {
  const lines = [`## Things to do (share of play with at least ${ENOUGH_THINGS} useful things, and with none; the longest with fewer than ${ENOUGH_THINGS}, and with none, in each era: median, worst)`];
  for (const { name, runs } of styles) {
    if (runs.length === 0) continue;
    const share = (of: (r: ThingsLog) => number): string => `${(100 * median(runs.map((r) => (r.seconds ? of(r) / r.seconds : 0)))).toFixed(1)}%`;
    const eras = Math.max(0, ...runs.map((r) => r.longestFew.length));
    const longest = (of: (r: ThingsLog) => number[]): string => Array.from({ length: eras }, (_, era) => {
      const values = runs.flatMap((r) => of(r)[era] ?? []);
      return `${time(median(values))}/${time(Math.max(...values))}`;
    }).join(' ');
    const enough = Array.from({ length: eras }, (_, era) => `${Math.round(100 * median(runs.flatMap((r) => (r.inEra[era] ? r.enoughInEra[era]! / r.inEra[era]! : []))))}%`).join(' ');
    const bare = Array.from({ length: eras }, (_, era) => `${Math.round(100 * median(runs.flatMap((r) => (r.inEra[era] ? r.bareInEra[era]! / r.inEra[era]! : []))))}%`).join(' ');
    lines.push(`${name.padEnd(16)} enough ${share((r) => r.enough)} (by era ${enough}) · none ${share((r) => r.none)} · fewer ${longest((r) => r.longestFew)} · none ${longest((r) => r.longestNone)}`);
    const recent = Array.from({ length: eras }, (_, era) => `${Math.round(100 * median(runs.flatMap((r) => (r.inEra[era] ? r.recentInEra[era]! / r.inEra[era]! : []))))}%`).join(' ');
    lines.push(`${''.padEnd(16)} enough within the last ${RECENT_SECONDS} s by era ${recent}`);
    lines.push(`${''.padEnd(16)} fewer than two by era ${bare} · longest ${longest((r) => r.longestBare)}`);
  }
  return [...lines, ''];
}
