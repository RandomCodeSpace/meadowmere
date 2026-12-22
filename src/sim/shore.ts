// The sea in a saved village: which land a village from before the sea keeps,
// and how a save says so without an older version of the game losing the village.
//
// A version from before the sea takes a save with a water version it does not
// know for a broken one, and starts a new village. So a save never names one:
// it says 2 at most, and what is new goes into the list of fish caught
// (`SaveData.w.t`), which every version since that list began reads, keeps and
// writes again without a look at places it does not have. A village that has
// been through an older version comes back with its own sea and sea fish.

import { BUILDINGS, FISH_ORDER, FISH, MAP_H, MAP_W, PLOTS_Y, PLOT_COUNT, PLOT_SIZE, WATER_VERSION, type BuildingKind, type FishKind } from './defs';
import { NO_SEA, SEA_VERSION, coastRows } from './coast';
import { regionEra } from './eras';
import { inBounds, isRingPlot, plotIndex, plotLand, tileIndex, type GameState } from './state';

/** The newest water version an older game reads. */
const OLD_WATER_VERSION = 2;
/** The place in the list of fish caught that says which sea a village has: far beyond any place a fish can show. */
const SEA_MARK = 1_000_000;
/** In the mark: the village was made by the sea. Below it, its headlands (see `GameState.headlands`). */
const MADE_BY_SEA = 1 << PLOTS_Y;
/** Places after the mark: how many of each fish of the sea were caught, in the fish book's order. */
const SEA_FISH: readonly FishKind[] = FISH_ORDER.filter((kind) => FISH[kind].water === 'sea');

export const isSeaPlace = (place: number): boolean => place >= SEA_MARK;

/** The water version to save: never one an older game does not know. */
export const savedWaterVersion = (state: GameState): number => Math.min(state.waterVersion, OLD_WATER_VERSION);

/** What a save's list of fish caught carries about the sea. */
export function seaToSave(state: GameState): [number, number][] {
  if (state.headlands === NO_SEA) return [];
  const out: [number, number][] = [[SEA_MARK, state.headlands + (state.waterVersion >= SEA_VERSION ? MADE_BY_SEA : 0)]];
  SEA_FISH.forEach((kind, i) => {
    const n = state.waterside.book[kind];
    if (n) out.push([SEA_MARK + 1 + i, n]);
  });
  return out;
}

/** Reads one entry of that list into `state`: a fish of the sea caught. */
export function readSeaFish(state: GameState, place: number, count: number): void {
  const kind = SEA_FISH[place - SEA_MARK - 1];
  if (kind && count > 0) state.waterside.book[kind] = count;
}

/** What `seaOfSave` needs of a save. Everything in it is still unchecked. */
interface RawSave {
  b?: unknown;
  cn?: unknown;
  wb?: unknown;
  w?: unknown;
  sh?: unknown;
}

export interface SavedSea {
  waterVersion: number;
  headlands: number;
  /** Tiles the player has built or dug on where today's water would be: they stay land. */
  dry: number[];
}

function markOf(w: unknown): number | null {
  const list = (w as { t?: unknown } | null | undefined)?.t;
  if (!Array.isArray(list)) return null;
  const entry = list.find((e: unknown) => Array.isArray(e) && e[0] === SEA_MARK) as unknown[] | undefined;
  const mark = entry?.[1];
  return typeof mark === 'number' && Number.isInteger(mark) && mark >= 0 && mark < MADE_BY_SEA * 2 ? mark : null;
}

/**
 * The sea of a saved village. One with a mark has the sea the mark says. One
 * without is from before the sea, which comes now: every plot of the eastern
 * edge the player owns or has built on stays land (`headlands`), and once
 * saved it never changes again. In either, a plot with a building or a canal
 * standing where the sea would be (put there in an older version, which shows
 * land there) becomes a headland too, so nothing the player made is ever under water.
 * Places in the save are `shiftX`, `shiftY` off today's (see `deserialize`).
 */
export function seaOfSave(
  d: RawSave, seed: number, version: number, owned: Uint8Array, shiftX: number, shiftY: number, hallX: number, hallY: number,
): SavedSea {
  const mark = markOf(d.w);
  const waterVersion = mark !== null && mark >= MADE_BY_SEA ? WATER_VERSION : version;
  // Last saved by a game that knows the sea: it stands as it is, and a building in the water is a broken save.
  if (mark !== null && d.sh === 1) return { waterVersion, headlands: mark % MADE_BY_SEA, dry: [] };
  let headlands = mark === null ? 0 : mark % MADE_BY_SEA;
  if (mark === null && waterVersion < SEA_VERSION) {
    for (let row = 0; row < PLOTS_Y; row++) if (owned[plotIndex(MAP_W / PLOT_SIZE - 1, row)]) headlands |= 1 << row;
  }
  const rows = coastRows({ seed, waterVersion, headlands });
  const dry: number[] = [];
  const take = (x: number, y: number): void => {
    if (!inBounds(x, y)) return;
    if (x >= rows[y]!) headlands |= 1 << Math.floor(y / PLOT_SIZE);
    dry.push(tileIndex(x, y));
  };
  const wild = typeof d.wb === 'number' ? d.wb : 0;
  if (Array.isArray(d.b)) {
    for (const entry of d.b as unknown[]) {
      if (!Array.isArray(entry)) continue;
      const [id, kind, x, y] = entry as unknown[];
      if (typeof id !== 'number' || id < wild || typeof kind !== 'string' || !Object.hasOwn(BUILDINGS, kind)) continue;
      if (!Number.isInteger(x) || !Number.isInteger(y)) continue;
      const def = BUILDINGS[kind as BuildingKind];
      // What stands in the water by right stays in it, but no sea comes to it that was not there.
      if (def.onWater && mark !== null) continue;
      for (let dy = 0; dy < def.h; dy++) for (let dx = 0; dx < def.w; dx++) take((x as number) + shiftX + dx, (y as number) + shiftY + dy);
    }
  }
  if (Array.isArray(d.cn)) {
    for (const entry of d.cn as unknown[]) {
      if (Array.isArray(entry) && Number.isInteger(entry[0]) && Number.isInteger(entry[1])) take(hallX + entry[0], hallY + entry[1]);
    }
  }
  // Only a village that has the new river can have something standing in it; everything else is checked as ever.
  return { waterVersion, headlands, dry: waterVersion >= SEA_VERSION ? dry.filter((i) => i % MAP_W >= MAP_W - PLOT_SIZE) : [] };
}

/**
 * True when a building of the harbour may stand by the sea anywhere, not only
 * in its region: in a village made by the sea, from the era that opens that
 * region. A village from before the sea keeps to the region.
 */
export function harbourOpen(state: GameState, kind: BuildingKind): boolean {
  const def = BUILDINGS[kind];
  return !!def.harbour && state.waterVersion >= SEA_VERSION && state.era >= regionEra(def.region ?? 'valley');
}

/** The owned plots of the valley with some of the bay in them. */
export function harbourPlots(state: GameState): number[] {
  const out: number[] = [];
  for (let plot = 0; plot < PLOT_COUNT; plot++) {
    if (state.owned[plot] && !isRingPlot(plot) && plotLand(state, plot) < PLOT_SIZE ** 2) out.push(plot);
  }
  return out;
}

/** True when any tile of the `w` × `h` block from (x, y) is sea. */
export function inSea(state: GameState, x: number, y: number, w = 1, h = 1): boolean {
  for (let ty = y; ty < y + h; ty++) if (ty >= 0 && ty < MAP_H && x + w > state.coast[ty]!) return true;
  return false;
}

/** True when a side of the `w` × `h` block from (x, y) touches the open sea. */
export function bySea(state: GameState, x: number, y: number, w: number, h: number): boolean {
  for (let dy = 0; dy < h; dy++) if (x + w < MAP_W && inSea(state, x + w, y + dy)) return true;
  return (y > 0 && inSea(state, x, y - 1, w)) || (y + h < MAP_H && inSea(state, x, y + h, w));
}
