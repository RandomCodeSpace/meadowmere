// The Great Works of the last three ages, each built in eight steps: the Tower
// of Light and the Sky Lift stand in the valley on tiles of their own (their
// place is a building of that name, put up for nothing), the Wind Garden floats
// in the sea past the map's edge, off the harbour bay, and takes no land.
//
// A step takes goods, brought in as many trips as it needs (see goods.ts), and
// play time, as a landmark's does; but all that are open can be worked on side by
// side, and beside a landmark. They are where the full stores of the last ages
// go. Nothing in the game waits for one. All numbers are data (GREAT_WORKS).

import { HARBOUR_Y, NO_SEA, seaAway, type CoastVillage } from './coast';
import {
  ERAS, GREAT_WORKS, GREAT_WORK_KINDS, GREAT_WORK_STEPS, GREAT_WORK_XP, MAP_W, type BuildStep, type BuildingKind, type GreatWorkKind, type Stored,
} from './defs';
import { bring, canBring, cratesOf, goesOn, newJob, shareBrought, workOn, type Crate, type Job } from './goods';
import { landmarkSites } from './landmarks';
import { addXp, type Building, type GameState } from './state';

/** How far a work has come: the steps that are done, and what there is for the next one. */
export interface WorkState extends Job {
  step: number;
}

/** How a work is drawn: how far it is, and the tile in the top left corner of its place. The Wind Garden's place is `windGardenSite`, whatever these say. */
export interface GreatWork {
  step: number;
  x: number;
  y: number;
}
export type GreatWorks = Partial<Record<GreatWorkKind, GreatWork>>;

export const workStep = (state: Pick<GameState, 'works'>, kind: GreatWorkKind): number => state.works[kind]?.step ?? 0;

/** True for a building that is the place of a Great Work. */
export const isGreatWork = (kind: BuildingKind): kind is BuildingKind & GreatWorkKind => (GREAT_WORK_KINDS as readonly string[]).includes(kind);

/** The place of a work of the valley, or undefined while it has none. */
export const placeOfWork = (state: GameState, kind: GreatWorkKind): Building | undefined => state.buildings.find((b) => b.kind === kind);

/** True for a work that has a place to stand: the garden's is in the sea, if there is one. */
export const hasPlace = (state: GameState, kind: GreatWorkKind): boolean => (kind === 'wind_garden' ? state.headlands !== NO_SEA : !!placeOfWork(state, kind));

/** `era`: of an age the village has not reached. `place`: the player has not chosen its place yet. `working`: all it takes is there. `short`: the stores have nothing to spare for it now. */
export type WorkError = 'finished' | 'era' | 'place' | 'working' | 'short';

/** The step a work waits for, or null when it is finished. */
export const nextWorkStep = (state: GameState, kind: GreatWorkKind): BuildStep | null => GREAT_WORKS[kind].steps[workStep(state, kind)] ?? null;

/** Why nothing can be brought to a work right now, or null when something can. */
export function workError(state: GameState, kind: GreatWorkKind): WorkError | null {
  const step = nextWorkStep(state, kind);
  if (!step) return 'finished';
  if (GREAT_WORKS[kind].age > state.era + 1) return 'era';
  if (!hasPlace(state, kind)) return 'place';
  const job = state.works[kind] ?? null;
  if (job && shareBrought(step, job) >= 1) return 'working';
  return canBring(state, step, job) ? null : 'short';
}

/** What the next step of a work takes, what is there, and what a trip would bring. Empty for a finished one. */
export function workCrates(state: GameState, kind: GreatWorkKind): Crate[] {
  const step = nextWorkStep(state, kind);
  return step ? cratesOf(state, step, state.works[kind] ?? null) : [];
}

/** Brings a load of `what` to a work. Returns how much it was, 0 when it cannot be done. */
export function bringToWork(state: GameState, kind: GreatWorkKind, what: Stored): number {
  if (workError(state, kind)) return 0;
  let work = state.works[kind];
  if (!work) {
    work = state.works[kind] = { step: 0, ...newJob() };
    state.rev++;
  }
  return bring(state, nextWorkStep(state, kind)!, work, what);
}

/** Seconds of work the next step still needs. */
export const workLeft = (state: GameState, kind: GreatWorkKind): number => Math.max(0, (nextWorkStep(state, kind)?.seconds ?? 0) - (state.works[kind]?.done ?? 0));

/** True while villagers have something to do there. */
export function workGoesOn(state: GameState, kind: GreatWorkKind): boolean {
  const work = state.works[kind];
  const step = nextWorkStep(state, kind);
  return !!work && !!step && goesOn(step, work);
}

/** Runs once a game second: the work goes on as far as the goods reach. */
export function stepWorks(state: GameState): void {
  for (let i = 0; i < GREAT_WORK_KINDS.length; i++) {
    const kind = GREAT_WORK_KINDS[i]!;
    const work = state.works[kind];
    if (!work || work.step >= GREAT_WORK_STEPS || !workOn(nextWorkStep(state, kind)!, work)) continue;
    state.works[kind] = { step: work.step + 1, ...newJob() };
    state.techRev++;
    state.rev++;
    addXp(state, GREAT_WORK_XP * GREAT_WORKS[kind].age);
    state.events.push({ type: 'work', kind, step: work.step + 1 });
  }
}

/** The works the village can build on in its era, finished ones aside, whether or not there is something to bring. */
export const openWorks = (state: GameState): GreatWorkKind[] =>
  GREAT_WORK_KINDS.filter((kind) => GREAT_WORKS[kind].age <= state.era + 1 && workStep(state, kind) < GREAT_WORK_STEPS && (kind !== 'wind_garden' || hasPlace(state, kind)));

/** What stands in the way of a work's next step, in words; '' when nothing does. */
export function workReason(state: GameState, kind: GreatWorkKind, why = workError(state, kind)): string {
  switch (why) {
    case 'era': return `Opens in the ${ERAS[GREAT_WORKS[kind].age - 1]!.name}`;
    case 'place': return 'Choose a place for it';
    case 'working': return 'Villagers are at work';
    case 'short': return 'Your stores have nothing to spare';
    default: return '';
  }
}

/** The works that have a place or something for their first step, as they are drawn. */
export function worksToDraw(state: GameState): GreatWorks {
  const out: GreatWorks = {};
  for (const kind of GREAT_WORK_KINDS) {
    const step = workStep(state, kind);
    const at = placeOfWork(state, kind);
    if (at || (kind === 'wind_garden' && state.works[kind])) out[kind] = { step, x: at?.x ?? 0, y: at?.y ?? 0 };
  }
  return out;
}

/** How much larger than its model the Wind Garden stands in the sea. */
export const GARDEN_SIZE = 1.3;
/** Half of it, with the sails that reach over its islands. */
export const GARDEN_HALF = 5;

/** The middle of the Wind Garden: in open water off the harbour bay, clear of the landmarks. Null in a village without a sea. */
export function windGardenSite(village: CoastVillage): { x: number; z: number } | null {
  if (village.headlands === NO_SEA) return null;
  const others = landmarkSites(village).filter((site) => site.wet);
  const free = (x: number, z: number): boolean => -seaAway(village, x, z) >= GARDEN_HALF
    && others.every((site) => Math.hypot(site.x - x, site.z - z) >= site.half + GARDEN_HALF + 0.6);
  // As near to the bay as there is room, and only then further out.
  for (let out = 0.35; out < 8; out++) {
    for (let d = 0; d <= 26; d += 0.5) {
      for (const z of [HARBOUR_Y + d, HARBOUR_Y - d]) if (free(MAP_W + GARDEN_HALF + out, z)) return { x: MAP_W + GARDEN_HALF + out, z };
    }
  }
  return null;
}
