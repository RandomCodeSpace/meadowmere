// Rearranging the village: buildings moved to other ground, for nothing and
// changing nothing else about them.
//
// The player edits a draft (`Edit`): a copy of the village to pick pieces up
// from, put away in a tray and lay down again. The village itself is not
// touched until `applyLayout` takes over the new places, all of them or none.
// Nothing here is saved: a village closed while it is being edited is simply
// as it was.

import { BUILDINGS, MAP_H, MAP_W, isKind, type BuildingKind } from './defs';
import { isDecoration } from './categories';
import {
  centreOf, onWildLand, placementError, tileIndex, type Building, type GameState, type PlaceError,
} from './state';

export interface Spot {
  id: number;
  /** Tile of the corner with the smallest x and y. */
  x: number;
  y: number;
}

export interface LayoutProblem {
  id: number;
  error: PlaceError;
}

/** What a building is, for the rules of where it may stand: a site already counts as what is being built. */
export const kindOf = (b: Building): BuildingKind => b.construction?.kind ?? b.kind;

/**
 * Why a building stays where it is: it grew wild there, or stands on land that
 * is not the village's. Null when it can move. The town hall and the old road
 * were there from the start too, but nobody would call them wild.
 */
export function fixedBy(state: GameState, b: Building): 'wild' | 'land' | null {
  if (b.id < state.wildBelow && b.kind !== 'road' && !isKind(b.kind, 'townhall')) return 'wild';
  return onWildLand(state, b) ? 'land' : null;
}

/** Small pieces laid by the row (paths, fences, flowers), which a finger can sweep up and paint again. */
export function isSmall(kind: BuildingKind): boolean {
  const def = BUILDINGS[kind];
  return def.w === 1 && def.h === 1 && (!!def.paint || isDecoration(kind));
}

/** Rules that depend on what else stands there (a path, the open bank, another bridge), not on the ground alone. */
function leans(kind: BuildingKind): boolean {
  return !!(BUILDINGS[kind].beside || BUILDINGS[kind].onWater);
}

function fill(grid: Int32Array, kind: BuildingKind, x: number, y: number, value: number): void {
  const def = BUILDINGS[kind];
  for (let dy = 0; dy < def.h; dy++) for (let dx = 0; dx < def.w; dx++) grid[tileIndex(x + dx, y + dy)] = value;
}

function isFree(grid: Int32Array, kind: BuildingKind, x: number, y: number): boolean {
  const def = BUILDINGS[kind];
  for (let dy = 0; dy < def.h; dy++) for (let dx = 0; dx < def.w; dx++) if (grid[tileIndex(x + dx, y + dy)]) return false;
  return true;
}

/**
 * Of the buildings that lean on others, those that could not be built where
 * `at` puts them, in any order. `probe` holds everything else already standing;
 * they are added to its grid as they fit. The ones in `kept` go in regardless,
 * as long as nothing stands on their tiles.
 */
function unsupported(
  probe: GameState, leaning: readonly Building[], at: (b: Building) => { x: number; y: number }, kept?: ReadonlySet<number>,
): LayoutProblem[] {
  const errorAt = (b: Building): PlaceError | null => placementError(probe, kindOf(b), at(b).x, at(b).y, true);
  const lay = (b: Building): void => fill(probe.grid, b.kind, at(b).x, at(b).y, b.id);
  // On the bank before what stands in the water, as the water beside them must be open.
  let left = [...leaning].sort((a, b) => Number(!!BUILDINGS[kindOf(a)].onWater) - Number(!!BUILDINGS[kindOf(b)].onWater));
  while (left.length > 0) {
    let next = left.filter((b) => {
      if (errorAt(b)) return true;
      lay(b);
      return false;
    });
    if (next.length === left.length) {
      const held = next.find((b) => kept?.has(b.id) && isFree(probe.grid, b.kind, at(b).x, at(b).y));
      if (!held) return next.map((b) => ({ id: b.id, error: errorAt(b)! }));
      lay(held);
      next = next.filter((b) => b !== held);
    }
    left = next;
  }
  return [];
}

/** The map with only what does not lean on anything standing on it, except the buildings in `without`. */
function groundwork(state: GameState, leaning: readonly Building[], without?: ReadonlyMap<number, Spot>): GameState {
  const grid = state.grid.slice();
  for (const b of leaning) fill(grid, b.kind, b.x, b.y, 0);
  if (without) for (const id of without.keys()) {
    const b = state.byId.get(id)!;
    fill(grid, b.kind, b.x, b.y, 0);
  }
  return { ...state, grid };
}

/**
 * What is wrong with a village where the buildings in `spots` stand in their
 * new places, or null when nothing is. Every rule of building holds for the
 * whole result. A building that is not moved and was already against a rule
 * (a stop whose path was cleared since) may stay so.
 */
export function layoutProblem(state: GameState, spots: readonly Spot[]): LayoutProblem | null {
  const moved = new Map<number, Spot>();
  for (const spot of spots) {
    const b = state.byId.get(spot.id);
    if (!b || moved.has(spot.id) || fixedBy(state, b)) return { id: spot.id, error: 'occupied' };
    if (!Number.isInteger(spot.x) || !Number.isInteger(spot.y)) return { id: spot.id, error: 'bounds' };
    moved.set(spot.id, spot);
  }
  const leaning = state.buildings.filter((b) => leans(kindOf(b)));
  const at = (b: Building): { x: number; y: number } => moved.get(b.id) ?? b;
  const probe = groundwork(state, leaning, moved);
  for (const [id, spot] of moved) {
    const b = state.byId.get(id)!;
    if (leans(kindOf(b))) continue;
    const error = placementError(probe, kindOf(b), spot.x, spot.y, true);
    if (error) return { id, error };
    fill(probe.grid, b.kind, spot.x, spot.y, id);
  }
  const bad = unsupported(probe, leaning, at);
  if (bad.length === 0) return null;
  const before = new Set(unsupported(groundwork(state, leaning), leaning, (b) => b).map((p) => p.id));
  for (const id of moved.keys()) before.delete(id);
  if (before.size === 0) return bad[0]!;
  const again = groundwork(state, leaning, moved);
  for (const [id, spot] of moved) {
    const b = state.byId.get(id)!;
    if (!leans(kindOf(b))) fill(again.grid, b.kind, spot.x, spot.y, id);
  }
  return unsupported(again, leaning, at, before)[0] ?? null;
}

/**
 * Moves the buildings in `spots`, all of them or, when anything is wrong,
 * none. Only where they stand changes: not what they are, hold, grow or make,
 * nor anything the village owns or has done.
 */
export function applyLayout(state: GameState, spots: readonly Spot[]): LayoutProblem | null {
  const problem = layoutProblem(state, spots);
  if (problem) return problem;
  const moved = spots.filter((s) => {
    const b = state.byId.get(s.id)!;
    return b.x !== s.x || b.y !== s.y;
  });
  if (moved.length === 0) return null;
  for (const { id } of moved) {
    const b = state.byId.get(id)!;
    fill(state.grid, b.kind, b.x, b.y, 0);
  }
  for (const { id, x, y } of moved) {
    const b = state.byId.get(id)!;
    b.x = x;
    b.y = y;
    fill(state.grid, b.kind, x, y, id);
  }
  // As when building: a felled tree does not grow back where something now stands.
  for (let i = state.regrowth.length - 1; i >= 0; i--) {
    if (state.grid[tileIndex(state.regrowth[i]!.x, state.regrowth[i]!.y)]) state.regrowth.splice(i, 1);
  }
  settleWalkers(state);
  state.rev++;
  return null;
}

/**
 * Villagers' routes were planned round the old village. Those indoors are at
 * home wherever it now stands; those out stop where they are and plan their
 * way back afresh, a few at a time. Draws no random numbers.
 */
function settleWalkers(state: GameState): void {
  for (const c of state.citizens) {
    if (c.state === 'home') {
      const home = state.byId.get(c.home);
      if (!home) continue;
      const at = centreOf(home);
      c.x = c.px = at.x;
      c.y = c.py = at.y;
      continue;
    }
    if (c.state === 'digging') continue;
    if (c.digTile !== undefined) {
      const canal = state.canals.get(c.digTile);
      if (canal?.worker === c.id) canal.worker = 0;
      c.digTile = undefined;
    }
    c.path = [];
    c.pi = 0;
    c.walking = false;
    c.state = 'visiting';
    c.timer = 0.2 + (c.id % 24) * 0.1;
  }
}

// ---- The draft ------------------------------------------------------------------

/** One piece going from a place (or the tray, null) to another. */
interface Move {
  id: number;
  from: Spot | null;
  to: Spot | null;
}

export interface Edit {
  /** The village as the player is making it, to look at and to test places on. Its time never moves. */
  state: GameState;
  /** Every piece that can move, by id, wherever it is now. */
  pieces: Map<number, Building>;
  /** Pieces put away, the last one last. */
  tray: number[];
  /** What was done, for Undo: each step is one press of the finger, however many pieces it touched. */
  steps: Move[][];
  /** Trees that will grow back, less those something stands on (see `GameState.regrowth`). */
  stumps: GameState['regrowth'];
}

/** A draft of the village, just as it is. */
export function startEdit(state: GameState): Edit {
  const buildings = state.buildings.map((b) => ({ ...b }));
  const byId = new Map(buildings.map((b) => [b.id, b]));
  const draft: GameState = {
    ...state, buildings, byId, grid: state.grid.slice(), citizens: [], events: [],
    // Nobody about while the village is being moved: no villagers, no merchant, no caravan.
    merchant: { ...state.merchant, leavesAt: 0 }, caravan: { ...state.caravan, leavesAt: 0, order: null },
  };
  const pieces = new Map(buildings.filter((b) => !fixedBy(state, b)).map((b) => [b.id, b]));
  return { state: draft, pieces, tray: [], steps: [], stumps: state.regrowth };
}

function changed(edit: Edit): void {
  const s = edit.state;
  s.regrowth = edit.stumps.filter((t) => !s.grid[tileIndex(t.x, t.y)]);
  s.rev++;
}

/** Takes a piece off the draft's map, without a step for Undo: it is in the player's hand. Null when it is not there or cannot move. */
export function lift(edit: Edit, id: number): Spot | null {
  const b = edit.state.byId.get(id);
  if (!b || !edit.pieces.has(id)) return null;
  const s = edit.state;
  fill(s.grid, b.kind, b.x, b.y, 0);
  s.byId.delete(id);
  s.buildings.splice(s.buildings.indexOf(b), 1);
  changed(edit);
  return { id, x: b.x, y: b.y };
}

/** Why a lifted (or put away) piece cannot be laid at (x, y), or null when it can. */
export function spotError(edit: Edit, id: number, x: number, y: number): PlaceError | null {
  const b = edit.pieces.get(id);
  return b ? placementError(edit.state, kindOf(b), x, y, true) : 'occupied';
}

function lay(edit: Edit, { id, x, y }: Spot): void {
  const b = edit.pieces.get(id)!;
  const s = edit.state;
  b.x = x;
  b.y = y;
  fill(s.grid, b.kind, x, y, id);
  s.byId.set(id, b);
  s.buildings.push(b);
  changed(edit);
}

/** Opens a step that everything done until the next one belongs to. */
export function newStep(edit: Edit): void {
  if (edit.steps.at(-1)?.length !== 0) edit.steps.push([]);
}

function record(edit: Edit, move: Move): void {
  if (edit.steps.length === 0) edit.steps.push([]);
  edit.steps.at(-1)!.push(move);
}

/**
 * Lays down a piece lifted from `from`, or from the tray (null). Where it does
 * not fit it goes back there, and the reason is returned.
 */
export function drop(edit: Edit, id: number, from: Spot | null, x: number, y: number): PlaceError | null {
  const error = spotError(edit, id, x, y);
  if (error || (from && from.x === x && from.y === y)) {
    if (from) lay(edit, from);
    return error;
  }
  if (!from) edit.tray.splice(edit.tray.indexOf(id), 1);
  const to = { id, x, y };
  lay(edit, to);
  record(edit, { id, from, to });
  return null;
}

/** Puts a piece away in the tray. False when it cannot be moved, or is not on the map. */
export function putAway(edit: Edit, id: number): boolean {
  const from = lift(edit, id);
  if (!from) return false;
  edit.tray.push(id);
  record(edit, { id, from, to: null });
  return true;
}

export const canUndo = (edit: Edit): boolean => edit.steps.some((step) => step.length > 0);

/** Takes back the last step. False when there is none. */
export function undo(edit: Edit): boolean {
  let step = edit.steps.pop();
  while (step?.length === 0) step = edit.steps.pop();
  if (!step) return false;
  // Backwards: each piece finds its old ground as free as it left it.
  for (let i = step.length - 1; i >= 0; i--) {
    const { id, from, to } = step[i]!;
    if (to) lift(edit, id);
    else edit.tray.splice(edit.tray.lastIndexOf(id), 1);
    if (from) lay(edit, from);
    else edit.tray.push(id);
  }
  return true;
}

/** Where every piece that is no longer in its old place now stands. */
export function spotsOf(edit: Edit, state: GameState): Spot[] {
  const out: Spot[] = [];
  for (const b of edit.state.buildings) {
    const was = state.byId.get(b.id);
    if (was && (was.x !== b.x || was.y !== b.y)) out.push({ id: b.id, x: b.x, y: b.y });
  }
  return out;
}

/** The free ground nearest (x, y) where a piece fits, among the tiles `near` allows; null when there is none. */
export function freeSpot(edit: Edit, id: number, x: number, y: number, near: (x: number, y: number) => boolean): Spot | null {
  const b = edit.pieces.get(id);
  if (!b) return null;
  const def = BUILDINGS[b.kind];
  let best: Spot | null = null;
  let bestD = Infinity;
  for (let ty = 0; ty < MAP_H; ty++) {
    for (let tx = 0; tx < MAP_W; tx++) {
      const cx = tx + def.w / 2;
      const cy = ty + def.h / 2;
      const d = (cx - x) ** 2 + (cy - y) ** 2;
      if (d >= bestD || !near(cx, cy) || spotError(edit, id, tx, ty)) continue;
      bestD = d;
      best = { id, x: tx, y: ty };
    }
  }
  return best;
}
