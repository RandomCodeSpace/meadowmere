// The landmarks: twelve old places past the map's edge, three each by the
// coast, in the mountains, in the forest and along the old road. Each is
// restored in three steps, one landmark at a time: it is cleared, built and
// finished. A step takes goods, which the player brings in as many trips as it
// needs (see goods.ts), and play time; a few villagers walk out and work on it
// meanwhile (see citizens.ts), but it does not wait for them. A finished one
// helps the whole village for good.
//
// All numbers are data (LANDMARKS in defs.ts). A gift is an effect like that of
// a technology, and the rules read both through the same functions (research.ts).

import { NO_SEA, LIGHTHOUSE, oldRoadAt, riverAway, seaAway, type CoastVillage } from './coast';
import {
  ERAS, FISH, FISH_ORDER, LANDMARKS, LANDMARK_AREAS, LANDMARK_KINDS, LANDMARK_XP, MAP_H, MAP_W, SEASON_DAYS,
  type BuildStep, type FishKind, type LandmarkArea, type LandmarkKind, type Stored,
} from './defs';
import { bring, canBring, cratesOf, load, newJob, shareBrought, workOn, type Crate, type Job } from './goods';
import { RIVER_HALF, addXp, hash2, inBounds, refreshCapacity, tileIndex, type GameState } from './state';
import { dayCount } from './weather';

/** How far each landmark's restoring has come: 0 a ruin, 1 cleared, 2 being built, 3 finished. One not named is a ruin. */
export type LandmarkSteps = Partial<Record<LandmarkKind, number>>;
export const FINISHED = 3;

/** What every village from before there were landmarks has: the lighthouse it always saw shine. */
export const OLD_LANDMARKS: Readonly<LandmarkSteps> = { old_lighthouse: FINISHED };

export const landmarkStep = (state: Pick<GameState, 'landmarks'>, kind: LandmarkKind): number => state.landmarks[kind] ?? 0;

// ---- Restoring ----------------------------------------------------------------------------

/** `era`: of an age the village has not reached. `busy`: another one is being worked on. `working`: all it takes is there, and the work goes on. `short`: the stores have nothing to spare for it now. */
export type LandmarkError = 'finished' | 'era' | 'busy' | 'working' | 'short';

/** The step a landmark waits for, or null when it is finished. */
export function nextStep(state: Pick<GameState, 'landmarks'>, kind: LandmarkKind): BuildStep | null {
  return LANDMARKS[kind].steps[landmarkStep(state, kind)] ?? null;
}

/** The step of this landmark that is being worked on, or null when none is. */
const jobOf = (state: GameState, kind: LandmarkKind): Job | null => (state.restoring?.kind === kind ? state.restoring : null);

/** Why nothing can be brought to a landmark right now, or null when something can. */
export function landmarkError(state: GameState, kind: LandmarkKind): LandmarkError | null {
  const step = nextStep(state, kind);
  if (!step) return 'finished';
  if (LANDMARKS[kind].age > state.era + 1) return 'era';
  const job = jobOf(state, kind);
  if (state.restoring && !job) return 'busy';
  if (job && shareBrought(step, job) >= 1) return 'working';
  return canBring(state, step, job) ? null : 'short';
}

/** What the next step of a landmark takes, what is there, and what a trip would bring. Empty for a finished one. */
export function landmarkCrates(state: GameState, kind: LandmarkKind): Crate[] {
  const step = nextStep(state, kind);
  return step ? cratesOf(state, step, jobOf(state, kind)) : [];
}

/** Brings a load of `what` to a landmark; the first one begins the work. Returns how much it was, 0 when it cannot be done. */
export function bringToLandmark(state: GameState, kind: LandmarkKind, what: Stored): number {
  if (landmarkError(state, kind)) return 0;
  const step = nextStep(state, kind)!;
  const job = jobOf(state, kind);
  if (load(state, step, job, what) === 0) return 0;
  if (!job) {
    state.restoring = { kind, ...newJob() };
    state.techRev++;
  }
  return bring(state, step, state.restoring!, what);
}

/** Seconds of work the running step still needs, or 0 when none runs. */
export function restoringLeft(state: GameState): number {
  const running = state.restoring;
  return running ? Math.max(0, nextStep(state, running.kind)!.seconds - running.done) : 0;
}

/** The season's number, counted from the first of the village. */
const seasonNumber = (state: GameState): number => Math.floor(dayCount(state) / SEASON_DAYS);

const RARE = FISH_ORDER.filter((kind) => FISH[kind].rare);

/** The rare fish that comes this season: one the fish book does not have yet, while there is any. */
function guest(state: GameState, n: number): FishKind {
  const missing = RARE.filter((kind) => !state.waterside.book[kind]);
  const pool = missing.length > 0 ? missing : RARE;
  return pool[Math.floor(hash2(seasonNumber(state), n, state.seed + 947) * pool.length)]!;
}

/** Runs once a game second: the work goes on, and each season its rare fish come. */
export function stepLandmarks(state: GameState, fishEachSeason: number): void {
  if (fishEachSeason > 0 && seasonNumber(state) > state.fishSeason) {
    state.fishSeason = seasonNumber(state);
    for (let n = 0; n < fishEachSeason; n++) {
      const kind = guest(state, n);
      const { book } = state.waterside;
      const first = !book[kind];
      book[kind] = (book[kind] ?? 0) + 1;
      state.food += FISH[kind].food;
      addXp(state, FISH[kind].xp);
      state.events.push({ type: 'guest', fish: kind, first });
    }
  }
  const running = state.restoring;
  if (!running) return;
  if (!workOn(nextStep(state, running.kind)!, running)) return;
  const step = landmarkStep(state, running.kind) + 1;
  state.landmarks[running.kind] = step;
  state.restoring = null;
  state.techRev++;
  state.rev++;
  refreshCapacity(state);
  addXp(state, LANDMARK_XP * LANDMARKS[running.kind].age);
  state.events.push({ type: 'landmark', kind: running.kind, step });
}

// ---- For the goals, the map and the interface -----------------------------------------------

/** The landmarks the village has restored itself: the lighthouse of an old village was never a ruin to it. */
export function restored(state: GameState): number {
  let n = 0;
  for (const kind of LANDMARK_KINDS) if (kind !== 'old_lighthouse' && landmarkStep(state, kind) === FINISHED) n++;
  return n;
}

/** The landmarks the village can work on in its era, whether or not it can pay: one begun first, then in the order they open. */
export function openLandmarks(state: GameState): LandmarkKind[] {
  return LANDMARK_KINDS.filter((kind) => LANDMARKS[kind].age <= state.era + 1 && landmarkStep(state, kind) < FINISHED)
    .sort((a, b) => landmarkStep(state, b) - landmarkStep(state, a));
}

/** The one to go to next: the one being worked on, else the first open. Null when all that are open are finished. */
export function nextLandmark(state: GameState): LandmarkKind | null {
  return state.restoring?.kind ?? openLandmarks(state)[0] ?? null;
}

/** What stands in the way of a landmark's next step, in words; '' when nothing does. */
export function landmarkReason(state: GameState, kind: LandmarkKind, why = landmarkError(state, kind)): string {
  switch (why) {
    case 'era': return ERAS[LANDMARKS[kind].age - 1] ? `Opens in the ${ERAS[LANDMARKS[kind].age - 1]!.name}` : 'Not yet';
    case 'busy': return 'One at a time';
    case 'working': return 'Villagers are at work';
    case 'short': return 'Your stores have nothing to spare';
    default: return '';
  }
}

// ---- Where they stand -------------------------------------------------------------------------
//
// All of them stand past the map's edge, so no village can own, build on or
// clear the ground under them, in old saves as in new ones. They follow from
// the village's land alone: nothing is saved.

export interface LandmarkSite {
  kind: LandmarkKind;
  area: LandmarkArea;
  /** The middle of it, in tiles. */
  x: number;
  z: number;
  /** Turned about the vertical (radians): only what stands on the road, to follow it. */
  turn: number;
  /** How much larger than its model it stands: these are the great things of the land. */
  size: number;
  /** Half of what it covers. */
  half: number;
  /** Whether it stands in the sea. */
  wet: boolean;
}

/** The lighthouse is as large as the one on the cape was before there were landmarks (LAMP.size in harbour.ts), so its lamp keeps its place. */
const SIZE: Partial<Record<LandmarkKind, number>> = {
  old_lighthouse: 1.15, hollow_tree: 1.45, star_watch: 1.45, ancient_gate: 1.45, stone_circle: 1.4, whale_bones: 1.45,
};
const USUAL_SIZE = 1.2;
/** Half of a model of 3 x 3 tiles with what hangs over them. */
const MODEL_HALF = 1.62;
const halfOf = (kind: LandmarkKind): number => (SIZE[kind] ?? USUAL_SIZE) * MODEL_HALF;
/** Half of the largest: any landmark fits where this much room is. */
const WIDEST = 1.45 * MODEL_HALF;
/** How far past the map's edge the middle of a landmark stands: room for a path between it and the edge. */
const OUT = 3.2;
/**
 * The stretch of the northern and of the southern edge the landmarks spread over (tiles from the west): clear of the cape
 * and the river, and wholly inside the view from high up, which leaves out the map's corners in the north-west and south-east.
 */
const SPREAD = { mountains: [40, 81], forest: [9, 67] } as const;

/** Dry ground for a landmark: clear of the sea, the river and the old road. */
function dry(village: CoastVillage, x: number, z: number): boolean {
  return seaAway(village, x, z) > WIDEST + 1.2 && riverAway(village, x, z) > RIVER_HALF + WIDEST + 0.6
    && (x > 0 || Math.abs(z - oldRoadAt(village.seed, x)) > WIDEST + 0.8);
}

/** The place nearest to `at` between `from` and `to` that is `fit`, or null. */
function nearest(at: number, from: number, to: number, fit: (v: number) => boolean): number | null {
  for (let d = 0; d <= to - from; d += 0.5) {
    for (const v of [at + d, at - d]) if (v >= from && v <= to && fit(v)) return v;
  }
  return null;
}

/** The landmarks of a village's land, in the order of LANDMARK_AREAS. Those of the coast only where there is a sea. */
export function landmarkSites(village: CoastVillage): LandmarkSite[] {
  const { seed } = village;
  const sites: LandmarkSite[] = [];
  const add = (area: LandmarkArea, kind: LandmarkKind, x: number, z: number, turn = 0): void => {
    sites.push({ kind, area, x, z, turn, size: SIZE[kind] ?? USUAL_SIZE, half: halfOf(kind), wet: kind === 'sunken_harbour' || kind === 'whale_bones' });
  };

  if (village.headlands !== NO_SEA) {
    // Where the lighthouse always stood (LAMP in harbour.ts).
    add('coast', 'old_lighthouse', LIGHTHOUSE.x, LIGHTHOUSE.y + 0.5);
    // In the shallows east of the map, one either side of the harbour bay (where the land reaches too far out, the nearest place that is water).
    for (const [kind, from, to, salt] of [['sunken_harbour', 12, 30, 1], ['whale_bones', 54, 65, 2]] as const) {
      const x = MAP_W + halfOf(kind) + 0.35;
      const z = nearest(from + 2 + hash2(seed, salt, 977) * (to - from - 4), from, to, (v) => {
        const out = -seaAway(village, x, v);
        return out > halfOf(kind) && out < 9;
      });
      if (z !== null) add('coast', kind, x, z);
    }
  }

  // Three stretches of the edge, one landmark in each: which one stands where is the village's own.
  for (const [area, z, salt] of [['mountains', -OUT, 3], ['forest', MAP_H + OUT, 4]] as const) {
    const kinds = LANDMARK_AREAS[area];
    const first = Math.floor(hash2(seed, salt, 977) * 3);
    const way = hash2(seed, salt, 983) < 0.5 ? 1 : 2;
    const [west, east] = SPREAD[area];
    const stretch = (east - west) / 3;
    for (let k = 0; k < 3; k++) {
      const from = west + stretch * k + 3;
      const to = west + stretch * (k + 1) - 3;
      const x = nearest(from + hash2(seed, salt, 991 + k) * (to - from), from, to, (v) => dry(village, v, z));
      if (x !== null) add(area, kinds[(first + way * k) % 3]!, x, z);
    }
  }

  // Along the old road: the gate at the valley's entrance; the inn up the road's bank, so far aside that the gate does not
  // hide it; and further out than anyone who drives in comes into sight, for they keep to the level ground, the bridge.
  const road = (x: number): number => oldRoadAt(seed, x);
  const inn = -4.4;
  add('road', 'travellers_inn', inn, road(inn) - 5.3);
  for (const [kind, x] of [['stone_bridge', -11.4], ['ancient_gate', -4.6]] as const) {
    add('road', kind, x, road(x), Math.atan2(road(x + 1) - road(x - 1), -2) + Math.PI);
  }
  return sites;
}

let sitesOf = '';
let sites: LandmarkSite[] = [];

/** Where a landmark of this village stands, or undefined for one of the coast in a village without a sea. The sites are worked out once. */
export function landmarkSite(village: CoastVillage, kind: LandmarkKind): LandmarkSite | undefined {
  const key = `${village.seed} ${village.waterVersion} ${village.headlands}`;
  if (key !== sitesOf) {
    sitesOf = key;
    sites = landmarkSites(village);
  }
  return sites.find((s) => s.kind === kind);
}

/** How far from a landmark's middle a villager may leave the map to walk to it. */
const LEAVE = 14;

/** The tile of the map nearest to a landmark that `fit` allows, or -1: from there villagers go on to it. */
export function wayOut(site: LandmarkSite, fit: (x: number, y: number) => boolean): number {
  let best = -1;
  let bestD = LEAVE * LEAVE;
  const x0 = Math.floor(site.x), y0 = Math.floor(site.z);
  for (let y = Math.max(0, y0 - LEAVE); y <= Math.min(MAP_H - 1, y0 + LEAVE); y++) {
    for (let x = Math.max(0, x0 - LEAVE); x <= Math.min(MAP_W - 1, x0 + LEAVE); x++) {
      const d = (x + 0.5 - site.x) ** 2 + (y + 0.5 - site.z) ** 2;
      if (d >= bestD || !inBounds(x, y) || !fit(x, y)) continue;
      bestD = d;
      best = tileIndex(x, y);
    }
  }
  return best;
}
