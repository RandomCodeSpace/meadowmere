// The coast: where the land ends in the east. The sea fills the lower right of
// the screen, from the cape with the lighthouse in the north, round the harbour
// bay beside the village, to the mouth of the river in the south.
//
// Pure functions of the seed and the row, defined past the map's edges too, for
// the scenery there. In every row the sea begins at one tile and runs on east
// for ever, so there is never a stray tile of sea or land.
//
// These numbers decide the ground of every village by the sea. Never change
// them: a village would find its shore moved. Add a water version instead.

import { MAP_H, MAP_W, PLOTS_Y, PLOT_SIZE } from './defs';
import { RIVER_HALF, ROAD_Y, hash2, riverCentre, riverTile } from './state';

/** The first water version whose villages were made by the sea (see WATER_VERSION). */
export const SEA_VERSION = 3;
/** `GameState.headlands` of a map with no sea at all (a bare map in a test or a tool). */
export const NO_SEA = -1;

/**
 * The harbour bay: a long arm of the sea that reaches through the valley
 * nearly to the land a village starts with, so that a new player sees the town
 * hall and the sea together. The row it is deepest at, how far in it reaches,
 * and how wide it is (half of it, where it is a third as deep), in tiles.
 */
export const HARBOUR_Y = 43;
export const HARBOUR_DEPTH = 29;
export const HARBOUR_WIDTH = 5;
/** The row the river reaches the sea at, in a village made by the sea. */
export const RIVER_MOUTH_Y = 72;
/** Where the lighthouse stands: on the cape in the north-east, past the map's corner, so nothing is ever built there. */
export const LIGHTHOUSE = { x: 97, y: -4 } as const;

/** Land kept between the old river and the sea, in tiles. */
const SPIT = 3;
/** Past the southern edge, how many rows the old river still runs before it is in the sea. */
const OLD_MOUTH = 10;

const bump = (y: number, middle: number, width: number): number => Math.exp(-(((y - middle) / width) ** 2));
const smooth = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const phaseOf = (seed: number): number => hash2(seed, 11, 659) * Math.PI * 2;

/** The shore as it would run without a bay: the cape in the north, straight beaches, a point in the south. */
function openLine(y: number, seed: number): number {
  const phase = phaseOf(seed);
  // Straight where the river comes in, so the mouth is clean.
  const wander = 1 - bump(y, RIVER_MOUTH_Y - 1, 6);
  return 92.3 + wander * (0.5 * Math.sin(y / 6.3 + phase) + 0.25 * Math.sin(y / 2.9 + phase * 2))
    + 7.6 * bump(y, LIGHTHOUSE.y, 6)
    + 1.4 * bump(y, 88, 11);
}

/** The x (in tiles) where the land ends at height `y` on the map, in a village made by the sea. Smooth, and defined for every y. */
export function coastLine(y: number, seed: number): number {
  return openLine(y, seed) - HARBOUR_DEPTH * bump(y, HARBOUR_Y, HARBOUR_WIDTH);
}

/** `rowOf(y)`, with no row sticking out or in on its own: the middle one of three. */
function evened(rowOf: (y: number) => number, y: number): number {
  const above = rowOf(y - 1);
  const below = rowOf(y + 1);
  return Math.max(Math.min(above, below), Math.min(Math.max(above, below), rowOf(y)));
}

const CACHE_MIN = -128;
const CACHE_LEN = 384; // covers y in [-128, 255]
const UNSET = -2147483648;

let rowSeed = NaN;
const coastRowCache = new Int32Array(CACHE_LEN);
const riverWestCache = new Int32Array(CACHE_LEN);
const riverEastCache = new Int32Array(CACHE_LEN);
let mouthSplitRow = UNSET;

function ensureRowSeed(seed: number): void {
  if (rowSeed === seed) return;
  rowSeed = seed;
  coastRowCache.fill(UNSET);
  riverWestCache.fill(UNSET);
  riverEastCache.fill(UNSET);
  mouthSplitRow = UNSET;
}

let coastKeySeed = NaN;
let coastKeyVer = -1;
let coastKeyHead = -999;
const coastAtCache = new Int32Array(CACHE_LEN);

function ensureCoastVillage(seed: number, waterVersion: number, headlands: number): void {
  if (coastKeySeed === seed && coastKeyVer === waterVersion && coastKeyHead === headlands) return;
  coastKeySeed = seed;
  coastKeyVer = waterVersion;
  coastKeyHead = headlands;
  coastAtCache.fill(UNSET);
}

/** The first tile of sea in row `y` of a village made by the sea. */
export const coastRow = (y: number, seed: number): number => {
  const idx = y - CACHE_MIN;
  if (idx >= 0 && idx < CACHE_LEN && (y | 0) === y) {
    ensureRowSeed(seed);
    let v = coastRowCache[idx]!;
    if (v === UNSET) {
      v = evened((at) => Math.round(coastLine(at + 0.5, seed)), y);
      coastRowCache[idx] = v;
    }
    return v;
  }
  return evened((at) => Math.round(coastLine(at + 0.5, seed)), y);
};

/** True when tile (x, y) is sea in a village made by the sea. */
export const seaTile = (x: number, y: number, seed: number): boolean => x >= coastRow(y, seed);

/**
 * The middle of the river at height `y` in a village made by the sea: up from
 * the southern edge beside the forest, then round to the east and into the
 * sea at RIVER_MOUTH_Y. North of there it lies out in the sea.
 */
export function riverLine(y: number, seed: number): number {
  const phase = phaseOf(seed);
  return 87.5 + 0.8 * Math.sin(y / 7.5 + phase) + 0.3 * Math.sin(y / 3.3 + phase * 2)
    + 6.5 * Math.exp(Math.min(3, (RIVER_MOUTH_Y - y) / 3));
}

/** The tiles that river covers in row `y`: its bank from (west) or to (east), evened like the shore. */
function riverBank(y: number, seed: number, side: -1 | 1): number {
  const idx = y - CACHE_MIN;
  if (idx >= 0 && idx < CACHE_LEN && (y | 0) === y) {
    ensureRowSeed(seed);
    const cache = side === -1 ? riverWestCache : riverEastCache;
    let v = cache[idx]!;
    if (v === UNSET) {
      v = evened((at) => {
        const slope = riverLine(at + 1, seed) - riverLine(at, seed);
        return Math.round(riverLine(at + 0.5, seed) + side * RIVER_HALF * Math.sqrt(1 + slope * slope));
      }, y);
      cache[idx] = v;
    }
    return v;
  }
  return evened((at) => {
    // As wide across its own course where it runs aslant.
    const slope = riverLine(at + 1, seed) - riverLine(at, seed);
    return Math.round(riverLine(at + 0.5, seed) + side * RIVER_HALF * Math.sqrt(1 + slope * slope));
  }, y);
}

/** True when that river covers tile (x, y), on the land side of the shore. */
export function mouthRiverTile(x: number, y: number, seed: number): boolean {
  if (x >= coastRow(y, seed) || x < riverBank(y, seed, -1)) return false;
  if (x < riverBank(y, seed, 1)) return true;
  // The land between the river and the sea begins where it is three tiles wide, not as a sliver.
  ensureRowSeed(seed);
  if (mouthSplitRow === UNSET) {
    let found = 1_000_000;
    for (let row = Math.floor(RIVER_MOUTH_Y); row < CACHE_MIN + CACHE_LEN; row++) {
      if (coastRow(row, seed) - riverBank(row, seed, 1) > 2) {
        found = row;
        break;
      }
    }
    mouthSplitRow = found;
  }
  if (y < CACHE_MIN + CACHE_LEN) return y < mouthSplitRow;
  for (let row = Math.floor(RIVER_MOUTH_Y); row <= y; row++) if (coastRow(row, seed) - riverBank(row, seed, 1) > 2) return false;
  return true;
}

// ---- A village's own coast ---------------------------------------------------------

/** What a village's coast follows from. A `GameState` is one. */
export interface CoastVillage {
  seed: number;
  waterVersion: number;
  /**
   * Plots of the eastern edge that stay land whatever the sea does, one bit a
   * row of plots from the top; or NO_SEA.
   */
  headlands: number;
}

/** Rows from row `y` to the nearest plot kept as land, 0 inside one. */
function rowsToHeadland(headlands: number, y: number): number {
  let nearest = Infinity;
  for (let row = 0; row < PLOTS_Y; row++) {
    if (!(headlands & (1 << row))) continue;
    const top = row * PLOT_SIZE;
    nearest = Math.min(nearest, y < top ? top - y : Math.max(0, y - (top + PLOT_SIZE - 1)));
  }
  return nearest;
}

/**
 * The shore of a village from before the sea. Its river runs the whole way
 * down the eastern side and stays, so the sea keeps SPIT tiles off its bank.
 * Past the southern edge the shore swings in and takes the river.
 */
function oldLine(y: number, seed: number): number {
  // Only a shallow bay: the valley of such a village stays as it was.
  const line = openLine(y, seed) - 5.4 * bump(y, 52, 7);
  const inMap = Math.max(line, Math.min(MAP_W, riverCentre(y, seed) + RIVER_HALF + 0.1 + SPIT));
  if (y <= MAP_H) return inMap;
  const taken = riverCentre(y, seed) - RIVER_HALF - 1;
  const past = y - MAP_H;
  if (past <= OLD_MOUTH) return inMap + (taken - inMap) * smooth(past / OLD_MOUTH);
  return taken + (line - taken) * smooth((past - OLD_MOUTH) / 12);
}

/** The first tile of sea in row `y` of a village: for any row, on the map or past it. Infinity with no sea. */
export function coastAt(village: CoastVillage, y: number): number {
  const { seed, waterVersion, headlands } = village;
  if (headlands === NO_SEA) return Infinity;
  const idx = y - CACHE_MIN;
  if (idx >= 0 && idx < CACHE_LEN && (y | 0) === y) {
    ensureCoastVillage(seed, waterVersion, headlands);
    let v = coastAtCache[idx]!;
    if (v === UNSET) {
      const line = waterVersion >= SEA_VERSION ? coastLine : oldLine;
      v = evened((at) => Math.max(Math.round(line(at + 0.5, seed)), MAP_W - rowsToHeadland(headlands, at)), y);
      coastAtCache[idx] = v;
    }
    return v;
  }
  const line = waterVersion >= SEA_VERSION ? coastLine : oldLine;
  // A headland reaches the map's edge and slopes back a tile a row either side.
  return evened((at) => Math.max(Math.round(line(at + 0.5, seed)), MAP_W - rowsToHeadland(headlands, at)), y);
}

/** True when tile (x, y) is sea in a village: on the map or past it. */
export const seaAt = (village: CoastVillage, x: number, y: number): boolean => x >= coastAt(village, y);

/** True when a village's river covers tile (x, y), on the map or past it. */
export function riverAt(village: CoastVillage, x: number, y: number): boolean {
  if (village.waterVersion >= SEA_VERSION) return mouthRiverTile(x, y, village.seed) && !seaAt(village, x, y);
  if (village.headlands === NO_SEA) return riverTile(x, y, village.seed);
  if (y >= MAP_H + OLD_MOUTH || seaAt(village, x, y)) return false;
  if (riverTile(x, y, village.seed)) return true;
  // Past the map the land between them ends, and the sea takes the river.
  return y >= MAP_H + 2 && x + 0.5 > riverCentre(y + 0.5, village.seed);
}

/** The first tile of sea in every row of the map: what the rules read. MAP_W and up where a row has none. */
export function coastRows(village: CoastVillage): Uint8Array {
  const rows = new Uint8Array(MAP_H);
  for (let y = 0; y < MAP_H; y++) rows[y] = Math.min(255, coastAt(village, y));
  return rows;
}

// ---- The river, the sea and the old road past the map's edges -------------------------

/** How far a point is from the river's middle, where the river runs past the map's edges. Infinity elsewhere. */
export function riverAway(village: CoastVillage, x: number, y: number): number {
  if (y >= 0 && y <= MAP_H) return Infinity;
  if (village.waterVersion >= SEA_VERSION) return y > RIVER_MOUTH_Y ? Math.abs(x - riverLine(y, village.seed)) : Infinity;
  return Math.abs(x - riverCentre(y, village.seed));
}

/** About how many tiles a point lies from the sea, below 0 out in it. Infinity with no sea. */
export function seaAway(village: CoastVillage, x: number, y: number): number {
  if (village.headlands === NO_SEA) return Infinity;
  const row = Math.floor(y);
  const out = seaAt(village, Math.floor(x), row);
  let best = 12;
  for (let r = row - 12; r <= row + 12; r++) {
    const shore = coastAt(village, r);
    // The nearest point of the other side in that row.
    const dx = out ? Math.max(0, x - shore) : Math.max(0, shore - x);
    const dy = r === row ? 0 : r < row ? y - r - 1 : r - y;
    best = Math.min(best, Math.hypot(dx, dy));
  }
  return out ? -best : best;
}

/** The middle of the old road at x (x < 0): straight out of the valley, then winding away. */
export function oldRoadAt(seed: number, x: number): number {
  const phase = hash2(seed, 3, 811) * Math.PI * 2;
  const out = Math.max(0, -x);
  const t = smooth(out / 20);
  return ROAD_Y + 0.5 + t * t * (2.4 * Math.sin(out / 11 + phase) + 1.1 * Math.sin(out / 4.7 + phase * 2) * smooth((out - 10) / 20));
}
