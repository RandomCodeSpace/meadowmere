// Research at the school: what can be researched, what is, and what the village
// gets from what it knows. The technologies are data (TECHS in defs.ts). Every
// rule that a technology changes asks one function here, one for each kind of
// effect, so a new technology needs nothing but its line in that table.
//
// One research runs at a time. It is paid when it starts, all of it comes back
// when it is stopped, and it goes on only while a school of its level stands.

import {
  BASE_KIND, BUILDINGS, ERAS, HANDS_FAMILY, LEVEL_OF, MATERIALS, RESEARCH_XP, TEACHERS_QUICKER, TECHS, TECH_LINES, TECH_ORDER,
  improveSeconds, type BuildingKind, type Material, type Stored, type TechDef, type TechEffectKind, type TechKind, type TechLine,
} from './defs';
import { cheer } from './festivals';
import { addXp, buildingIndex, improvementCost, onWildLand, refreshCapacity, type Building, type GameState } from './state';

// ---- What the village knows -----------------------------------------------------------

/** What an effect needs to know of a village: a `GameState` is one. */
type Knows = Pick<GameState, 'known'>;

/** True when the village knows the technology: what the picture asks too. */
export function known(state: Knows, tech: TechKind): boolean {
  return state.known.has(tech);
}

/** The technologies of one kind of effect, so that the rules can ask every second without a search. */
const BY_EFFECT = new Map<TechEffectKind, TechDef[]>();
for (const tech of TECH_ORDER) {
  const { kind } = TECHS[tech].effect;
  BY_EFFECT.set(kind, [...(BY_EFFECT.get(kind) ?? []), TECHS[tech]]);
}

/** Precomputed matching technologies for one kind of effect on a single target tag, in TECH_ORDER. */
const BY_EFFECT_ONE = new Map<TechEffectKind, Map<string, readonly TechDef[]>>();
for (const [kind, list] of BY_EFFECT) {
  const byTag = new Map<string, TechDef[]>();
  for (const def of list) {
    for (const tag of def.effect.on) {
      let arr = byTag.get(tag);
      if (!arr) {
        arr = [];
        byTag.set(tag, arr);
      }
      if (!arr.includes(def)) arr.push(def);
    }
  }
  BY_EFFECT_ONE.set(kind, byTag);
}

/** What each kind of building goes by in the effects: its first level, its family of hands, and what helpers call it. */
const NAMES = Object.fromEntries((Object.keys(BUILDINGS) as BuildingKind[]).map((kind) => {
  const base = BASE_KIND[kind];
  const gives = BUILDINGS[kind].produce?.gives;
  return [kind, [base, HANDS_FAMILY[base], gives === 'wood' || gives === 'stone' ? gives : undefined].filter((n) => n !== undefined)];
})) as unknown as Record<BuildingKind, readonly string[]>;

/** Precomputed matching technologies per building kind for building-targeted effects, in TECH_ORDER. */
function buildForKind(kind: TechEffectKind): Record<BuildingKind, readonly TechDef[]> {
  const list = BY_EFFECT.get(kind) ?? [];
  return Object.fromEntries((Object.keys(BUILDINGS) as BuildingKind[]).map((bKind) => {
    const names = NAMES[bKind];
    return [bKind, list.filter((def) => def.effect.on.some((what) => names.includes(what)))];
  })) as unknown as Record<BuildingKind, readonly TechDef[]>;
}

const YIELD_FOR = buildForKind('yield');
const SPEED_FOR = buildForKind('speed');
const HELP_FOR = buildForKind('help');
const REACH_FOR = buildForKind('reach');
const COMFORT_FOR = buildForKind('comfort');

/** Sums `effect.by` for all known technologies in `list`, in exact `TECH_ORDER`. Allocates nothing. */
function sumList(state: Knows, list: readonly TechDef[] | undefined): number {
  if (state.known.size === 0 || !list || list.length === 0) return 0;
  let total = 0;
  for (let i = 0; i < list.length; i++) {
    const def = list[i]!;
    if (state.known.has(def.kind)) total += def.effect.by;
  }
  return total;
}

function sumOne(state: Knows, kind: TechEffectKind, what: string): number {
  if (state.known.size === 0) return 0;
  return sumList(state, BY_EFFECT_ONE.get(kind)?.get(what));
}

// ---- One function for each kind of effect ---------------------------------------------

/** How much more a harvest or a batch here gives (0.1 = 10%). */
export const yieldMore = (state: Knows, kind: BuildingKind): number => sumList(state, YIELD_FOR[kind]);
/** How much faster it grows or is made here. */
export const speedMore = (state: Knows, kind: BuildingKind): number => sumList(state, SPEED_FOR[kind]);
/** How much more of its own bonus a helper gives. */
export const helpMore = (state: Knows, kind: BuildingKind): number => sumList(state, HELP_FOR[kind]);
/** How many tiles further a service or helper of this kind reaches. */
export const reachMore = (state: Knows, kind: BuildingKind): number => sumList(state, REACH_FOR[kind]);
/** How much more comfort a pretty thing of this kind gives. */
export const comfortMore = (state: Knows, kind: BuildingKind): number => sumList(state, COMFORT_FOR[kind]);
/** Points of happiness for every home, more after dark. */
export const happyMore = (state: Knows, night: boolean): number => sumOne(state, 'happy', 'day') + (night ? sumOne(state, 'happy', 'night') : 0);
/** How much more coins an order or a ship pays, or how much more experience everything gives. */
export const payMore = (state: Knows, what: 'orders' | 'ships' | 'xp'): number => sumOne(state, 'pay', what);
/** How much more of its price clearing a building gives back. */
export const refundMore = (state: Knows): number => sumOne(state, 'refund', 'all');
/** How much more the store holds: of everything, and of one resource on top. */
export const storeMore = (state: Knows, what: 'all' | Stored): number => sumOne(state, 'store', what);
/** The share of its price an improvement still costs, in this resource. */
export const priceShare = (state: Knows, what: 'coins' | Material): number => 1 - sumOne(state, 'price', what);
/** The share of its time it still takes. */
export const timeShare = (state: Knows, what: 'build' | 'research' | 'trade'): number => 1 - sumOne(state, 'time', what);
/** True when work of this sort is done without a tap: what a family makes is brought in, or a field is sown again. */
export const hands = (state: Knows, what: 'fields' | 'pens' | 'works' | 'sow'): boolean => sumOne(state, 'hands', what) > 0;
/** True when the seasons no longer slow the crops, or the weather anything. */
export const steady = (state: Knows, what: 'seasons' | 'weather'): boolean => sumOne(state, 'steady', what) > 0;

/** Seconds it takes to improve a building into `kind` in this village. */
export const improveTime = (state: Knows, kind: BuildingKind): number => improveSeconds(kind) * timeShare(state, 'build');
/** Seconds it takes to build this kind in this village: 0 for one that stands at once. */
export const buildTime = (state: Knows, kind: BuildingKind): number => (BUILDINGS[kind].buildSeconds ?? 0) * timeShare(state, 'build');

// ---- The school ------------------------------------------------------------------------

/** The best school of the village, or undefined. */
export function bestSchool(state: GameState): Building | undefined {
  const schools = buildingIndex(state).schools;
  let best: Building | undefined;
  for (let i = 0; i < schools.length; i++) {
    const b = schools[i]!;
    if (!onWildLand(state, b) && (!best || LEVEL_OF[b.kind] > LEVEL_OF[best.kind])) best = b;
  }
  return best;
}

/** The age whose technologies the school can teach: its level, or 0 without one. */
export function schoolAge(state: GameState): number {
  const school = bestSchool(state);
  return school ? LEVEL_OF[school.kind] : 0;
}

/** Villagers teaching at the school, and its posts. The villagers share out evenly over all the work there is. */
export function teachers(state: GameState): { at: number; of: number } {
  const school = bestSchool(state);
  const of = school ? BUILDINGS[school.kind].jobs ?? 0 : 0;
  return { at: state.jobs > 0 ? Math.min(of, Math.round((of * state.population) / state.jobs)) : 0, of };
}

/** The share of its time a research still takes: less with teachers at the school, and with what makes research itself quicker. */
function pace(state: GameState): number {
  const { at, of } = teachers(state);
  return (1 - (of > 0 ? at / of : 0) * TEACHERS_QUICKER) * timeShare(state, 'research');
}

/** Seconds a technology takes in this village as it stands now. */
export function researchTime(state: GameState, tech: TechKind): number {
  return TECHS[tech].seconds * pace(state);
}

/** Seconds the running research still needs, or 0 when none runs. */
export function researchLeft(state: GameState): number {
  const running = state.research;
  return running ? Math.max(0, TECHS[running.tech].seconds - running.done) * pace(state) : 0;
}

/** True while the running research stands still, for want of a school of its level. */
export function researchWaits(state: GameState): boolean {
  return !!state.research && schoolAge(state) < TECHS[state.research.tech].age;
}

// ---- Researching ------------------------------------------------------------------------

/** The last age the game has: later ones are there as data only. */
export const LAST_TECH_AGE = ERAS.length;

/**
 * `era`: of an age the village has not reached (or the game does not have yet).
 * `school`: no school of its level. `after`: another one comes first. `busy`:
 * something else is being researched. The rest: not enough to pay for it.
 */
export type ResearchError = 'known' | 'running' | 'era' | 'after' | 'school' | 'busy' | 'coins' | Stored;

/** Why a technology cannot be started right now, or null when it can. */
export function researchError(state: GameState, tech: TechKind): ResearchError | null {
  const def = TECHS[tech];
  if (known(state, tech)) return 'known';
  if (state.research?.tech === tech) return 'running';
  if (def.age > Math.min(LAST_TECH_AGE, state.era + 1)) return 'era';
  if (def.after && !known(state, def.after)) return 'after';
  if (schoolAge(state) < def.age) return 'school';
  if (state.research) return 'busy';
  if (state.coins < def.coins) return 'coins';
  return state[def.cost.what] < def.cost.amount ? def.cost.what : null;
}

/** Starts a research and pays for it. False when it cannot be started. */
export function startResearch(state: GameState, tech: TechKind): boolean {
  if (researchError(state, tech)) return false;
  const { coins, cost } = TECHS[tech];
  state.coins -= coins;
  state[cost.what] -= cost.amount;
  state.research = { tech, done: 0 };
  state.techRev++;
  return true;
}

/** Stops the running research. All that was paid comes back, and what was done is lost. Null when none runs. */
export function stopResearch(state: GameState): TechDef | null {
  if (!state.research) return null;
  const def = TECHS[state.research.tech];
  state.coins += def.coins;
  state[def.cost.what] += def.cost.amount;
  state.research = null;
  state.techRev++;
  return def;
}

/** The village knows this from now on, and everything it changes follows at once. Pays no experience. */
export function learn(state: GameState, tech: TechKind): void {
  if (known(state, tech)) return;
  // An improvement under way was paid at the price of its day; if it is cheaper now, the difference comes back,
  // so that stopping it always gives back all that was paid.
  const working = state.sites.filter((b) => b.improvement);
  const paid = working.map((b) => improvementCost(state, b.kind));
  const sows = hands(state, 'sow');
  state.known.add(tech);
  working.forEach((b, i) => {
    const now = improvementCost(state, b.kind);
    state.coins += paid[i]!.coins - now.coins;
    for (const m of MATERIALS) state[m] += paid[i]![m] - now[m];
  });
  // What grows in a field is what it keeps, until the player picks another.
  if (!sows && hands(state, 'sow')) for (const b of state.buildings) if (b.crop && !b.assign) b.assign = b.crop.kind;
  state.techRev++;
  state.rev++;
  refreshCapacity(state);
}

/** Runs once a game second: the research goes on, while there is a school for it. */
export function stepResearch(state: GameState): void {
  const running = state.research;
  if (!running || researchWaits(state)) return;
  running.done += 1 / pace(state);
  const def = TECHS[running.tech];
  if (running.done + 1e-8 < def.seconds) return;
  state.research = null;
  learn(state, def.kind);
  addXp(state, RESEARCH_XP * def.age);
  cheer(state, 'research');
  state.events.push({ type: 'research', tech: def.kind });
}

// ---- For the town hall, the goals and the interface ---------------------------------------

/** The key technologies a village must know before its hall is raised from `era`: those of every age so far. */
export function keyTechs(era: number): TechKind[] {
  return TECH_ORDER.filter((tech) => TECHS[tech].key && TECHS[tech].age <= era + 1);
}

/** What to research next to get to know `tech`: itself, or the first unknown one it needs. */
export function nextTowards(state: Knows, tech: TechKind): TechKind {
  const first = TECHS[tech].after;
  return first && !known(state, first) ? nextTowards(state, first) : tech;
}

export type TechStatus = 'known' | 'running' | 'open' | 'closed';

/** One technology as the interface shows it. */
export interface TechView {
  tech: TechDef;
  /** `open`: it can be picked, once `why` (another one running, or its price) allows. `closed`: `why` says what opens it. */
  status: TechStatus;
  why: ResearchError | null;
  /** In words, for one that is closed or waits: at most a line. */
  reason: string;
  /** Seconds: what is left while it runs, else what it would take now. */
  seconds: number;
}

/** What stands in the way of a technology, in words; '' when nothing does. */
export function reasonText(state: GameState, tech: TechKind, why = researchError(state, tech)): string {
  const def = TECHS[tech];
  switch (why) {
    case 'era': return ERAS[def.age - 1] ? `Opens in the ${ERAS[def.age - 1]!.name}` : 'Not yet';
    case 'after': return `Needs ${TECHS[def.after!].name}`;
    case 'school': return `Needs a level ${def.age} school`;
    case 'busy': return 'One at a time';
    case 'running': return researchWaits(state) ? `Waits for a level ${def.age} school` : '';
    case 'coins': return `Needs ${def.coins} coins`;
    case 'food': case 'wood': case 'stone': return `Needs ${def.cost.amount} ${why}`;
    default: return '';
  }
}

export function techView(state: GameState, tech: TechKind): TechView {
  const why = researchError(state, tech);
  const status: TechStatus = why === 'known' || why === 'running' ? why : why === 'era' || why === 'after' || why === 'school' ? 'closed' : 'open';
  const seconds = Math.ceil(status === 'running' ? researchLeft(state) : status === 'known' ? 0 : researchTime(state, tech));
  return { tech: TECHS[tech], status, why: why === 'known' ? null : why, reason: reasonText(state, tech, why), seconds };
}

/** The three lines of an age (from 1), each with its two technologies as they stand. */
export function researchLines(state: GameState, age: number): { line: TechLine; techs: TechView[] }[] {
  return TECH_LINES.map((line) => ({
    line, techs: TECH_ORDER.filter((tech) => TECHS[tech].age === age && TECHS[tech].line === line).map((tech) => techView(state, tech)),
  }));
}

/** The technologies a player could start now if nothing else ran, whether or not they can pay. */
export function openTechs(state: GameState): TechKind[] {
  return TECH_ORDER.filter((tech) => techView(state, tech).status === 'open');
}

