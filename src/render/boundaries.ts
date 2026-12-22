// Fences, walls and festival strings drawn as runs that follow the row. Each
// tile shows a straight length, a turned one or a corner, chosen from its
// neighbours of the same kind every time the map changes. Only the picture depends on this: the
// rules see one tile each. No three.js here, so the tests can check it.

import { BOUNDARY_CORNERS, ERAS, MAP_H, MAP_W, type BuildingKind } from '../sim/defs';
import { cornerModel, lookModel } from '../sim/looks';
import type { GameState } from '../sim/state';

/** Neighbour bits: north is -y, east +x, south +y, west -x. */
export const NORTH = 1;
export const EAST = 2;
export const SOUTH = 4;
export const WEST = 8;

/**
 * One model, turned about the vertical in quarter turns (three.js sense: one
 * turn takes the model's +x to -z, so a straight along x runs along y).
 *
 * The straight model runs along x. The corner model's arms point west and
 * north; turned once they point south and west, twice east and south, three
 * times north and east.
 */
export interface Piece {
  model: string;
  turns: number;
}

/** What one tile shows: a piece, and for a T or a cross a second piece laid over it. */
export interface BoundaryLook {
  main: Piece;
  extra: Piece | null;
}

/** Which way a corner piece must turn to join these two neighbours. */
const CORNER_TURNS: Partial<Record<number, number>> = {
  [WEST | NORTH]: 0,
  [SOUTH | WEST]: 1,
  [EAST | SOUTH]: 2,
  [NORTH | EAST]: 3,
};

/**
 * The look for each of the 16 neighbour masks:
 * - alone: a straight length along x;
 * - an end (one neighbour): straight, pointing at the neighbour;
 * - a straight run: straight along it;
 * - a turn: the corner piece, turned to join the two;
 * - a T: straight along the through run, and a corner joining the stem to one side;
 * - a cross: straights along x and along y.
 */
function lookFor(straight: string, corner: string | null, mask: number): BoundaryLook {
  const along = (turns: number): Piece => ({ model: straight, turns });
  const turned = (arms: number): Piece => ({ model: corner!, turns: CORNER_TURNS[arms]! });
  const ns = mask & (NORTH | SOUTH);
  const ew = mask & (EAST | WEST);
  // A string with no corner piece: a turn or a T is a straight along each row, crossing.
  if (!corner) return { main: along(ns && !ew ? 1 : 0), extra: ns && ew ? along(1) : null };
  switch (mask) {
    case NORTH | EAST | SOUTH | WEST: return { main: along(0), extra: along(1) };
    case EAST | SOUTH | WEST: return { main: along(0), extra: turned(SOUTH | WEST) };
    case NORTH | EAST | WEST: return { main: along(0), extra: turned(WEST | NORTH) };
    case NORTH | SOUTH | WEST: return { main: along(1), extra: turned(WEST | NORTH) };
    case NORTH | EAST | SOUTH: return { main: along(1), extra: turned(NORTH | EAST) };
  }
  if (CORNER_TURNS[mask] !== undefined) return { main: turned(mask), extra: null };
  // Alone, an end, or a straight run: along y only when the neighbours are all north or south.
  return { main: along(ns && !ew ? 1 : 0), extra: null };
}

/** Every look of every boundary kind, by era and neighbours, made once, so drawing a row allocates nothing. */
const LOOKS = new Map<BuildingKind, BoundaryLook[][]>();
for (const kind of Object.keys(BOUNDARY_CORNERS) as BuildingKind[]) {
  LOOKS.set(kind, ERAS.map((_, era) => {
    const straight = lookModel(kind, era) ?? kind;
    return Array.from({ length: 16 }, (_, mask) => lookFor(straight, cornerModel(kind, era), mask));
  }));
}

export function isBoundary(kind: BuildingKind): boolean {
  return LOOKS.has(kind);
}

function holds(state: GameState, kind: BuildingKind, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) return false;
  const id = state.grid[y * MAP_W + x]!;
  return id !== 0 && state.byId.get(id)?.kind === kind;
}

/** Which of the four neighbours of tile (x, y) hold a building of `kind`. */
export function boundaryMask(state: GameState, kind: BuildingKind, x: number, y: number): number {
  return (holds(state, kind, x, y - 1) ? NORTH : 0) | (holds(state, kind, x + 1, y) ? EAST : 0)
    | (holds(state, kind, x, y + 1) ? SOUTH : 0) | (holds(state, kind, x - 1, y) ? WEST : 0);
}

/** The look of a `kind` boundary on tile (x, y) of this map in an era, or null when `kind` is not a boundary. */
export function boundaryLook(state: GameState, kind: BuildingKind, x: number, y: number, era = state.era): BoundaryLook | null {
  const looks = LOOKS.get(kind)?.[Math.max(0, Math.min(era, ERAS.length - 1))];
  return looks ? looks[boundaryMask(state, kind, x, y)]! : null;
}

/** The look for a neighbour mask, for the tests. */
export function lookOfMask(kind: BuildingKind, mask: number, era = 0): BoundaryLook | null {
  return LOOKS.get(kind)?.[era]?.[mask] ?? null;
}
