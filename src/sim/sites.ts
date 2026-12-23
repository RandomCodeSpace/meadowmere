// What the whole village builds together, seen alike by the interface: a
// landmark (landmarks.ts) or a Great Work (greatworks.ts), its steps, what the
// next one takes and what a trip would bring. Nothing here has rules of its own.

import { GREAT_WORKS, GREAT_WORK_STEPS, LANDMARKS, type GreatWorkKind, type LandmarkKind, type Stored } from './defs';
import type { Crate } from './goods';
import { bringToWork, nextWorkStep, openWorks, placeOfWork, windGardenSite, workCrates, workError, workLeft, workReason, workStep, type WorkError } from './greatworks';
import {
  FINISHED, bringToLandmark, landmarkCrates, landmarkError, landmarkReason, landmarkSite, landmarkStep, nextLandmark, nextStep, restoringLeft, type LandmarkError,
} from './landmarks';
import type { Quest } from './quests';
import { centreOf, type GameState } from './state';

export type SiteKind = LandmarkKind | GreatWorkKind;
export const isWork = (kind: SiteKind): kind is GreatWorkKind => Object.hasOwn(GREAT_WORKS, kind);
/** What is told when a step of a landmark is done. */
export const STEP_WORDS: readonly string[] = ['is cleared', 'is taking shape', 'stands again'];

export interface Site {
  kind: SiteKind;
  name: string;
  story: string;
  gift: { short: string };
  /** How many steps it has, and how many are done. */
  steps: number;
  at: number;
  /** Why nothing can be brought now, or null when something can; and in words. */
  why: LandmarkError | WorkError | null;
  reason: string;
  crates: Crate[];
  /** True once something has been brought for the next step. */
  begun: boolean;
  /** Seconds of work in the next step, and how many are left. */
  seconds: number;
  left: number;
}

export function siteOf(state: GameState, kind: SiteKind): Site {
  if (isWork(kind)) {
    const { name, story, gift } = GREAT_WORKS[kind];
    const crates = workCrates(state, kind);
    return {
      kind, name, story, gift, steps: GREAT_WORK_STEPS, at: workStep(state, kind), why: workError(state, kind), reason: workReason(state, kind), crates,
      begun: crates.some((c) => c.have > 0), seconds: nextWorkStep(state, kind)?.seconds ?? 0, left: workLeft(state, kind),
    };
  }
  const { name, story, gift } = LANDMARKS[kind];
  const begun = state.restoring?.kind === kind;
  const seconds = nextStep(state, kind)?.seconds ?? 0;
  return {
    kind, name, story, gift, steps: FINISHED, at: landmarkStep(state, kind), why: landmarkError(state, kind), reason: landmarkReason(state, kind),
    crates: landmarkCrates(state, kind), begun, seconds, left: begun ? restoringLeft(state) : seconds,
  };
}

/** Brings a load of `what`. Returns how much it was, 0 when it cannot be done. */
export const bringTo = (state: GameState, kind: SiteKind, what: Stored): number => (isWork(kind) ? bringToWork(state, kind, what) : bringToLandmark(state, kind, what));

/** Its middle on the ground, or null for a work that has no place yet and for what stands in a sea the village has not. */
export function siteSpot(state: GameState, kind: SiteKind): { x: number; y: number } | null {
  if (!isWork(kind)) {
    const site = landmarkSite(state, kind);
    return site ? { x: site.x, y: site.z } : null;
  }
  if (kind === 'wind_garden') {
    const site = windGardenSite(state);
    return site && { x: site.x, y: site.z };
  }
  const place = placeOfWork(state, kind);
  return place ? centreOf(place) : null;
}

/** What a goal asks the village to build on, or null for any other goal. */
export const siteOfGoal = (state: GameState, quest: Quest | undefined): SiteKind | null => quest?.work ?? (quest?.landmark ? nextLandmark(state) : null);

/** All that the village can build on in its age: the landmark that is next, then the Great Works. */
export const openSites = (state: GameState): SiteKind[] => {
  const next = nextLandmark(state);
  return [...(next ? [next] : []), ...openWorks(state)];
};

/** Where some of what the store has can go now: a place that takes a load of it, else a work that waits for its place and will. */
export function takerOf(state: GameState, what: Stored): { kind: SiteKind; name: string; place: boolean } | null {
  const sites = openSites(state).map((kind) => siteOf(state, kind));
  const takes = sites.find((s) => s.why === null && s.crates.some((c) => c.what === what && c.now > 0));
  const waits = takes ?? sites.find((s) => s.why === 'place' && s.crates.some((c) => c.what === what));
  return waits ? { kind: waits.kind, name: waits.name, place: !takes } : null;
}
