// Fences and walls that follow their row (src/render/boundaries.ts): which
// piece each tile shows, and that the turned pieces really point where the
// neighbours are.

import { describe, expect, it } from 'vitest';
import { BOUNDARY_CORNERS, BUILDINGS, ERAS, type BuildingKind } from '../src/sim/defs';
import { cornerModel, lookModel } from '../src/sim/looks';
import { allModelKeys } from '../src/render/pack';
import {
  EAST, NORTH, SOUTH, WEST, boundaryLook, boundaryMask, isBoundary, lookOfMask, type Piece,
} from '../src/render/boundaries';
import { emptyState, insertBuilding, removeBuilding, type GameState } from '../src/sim/state';

/** Boundaries with a corner piece (fences, walls), and strings hung between posts, which have none. */
const KINDS = (Object.keys(BOUNDARY_CORNERS) as BuildingKind[]).filter((kind) => BOUNDARY_CORNERS[kind]);
const STRINGS = (Object.keys(BOUNDARY_CORNERS) as BuildingKind[]).filter((kind) => !BOUNDARY_CORNERS[kind]);
const DIRS: [number, number, number][] = [[NORTH, 0, -1], [EAST, 1, 0], [SOUTH, 0, 1], [WEST, -1, 0]];

/**
 * Turns a direction on the map (x, y = renderer x, z) the way three.js turns a
 * model by `turns` quarter turns about +y: x' = x cos + z sin, z' = -x sin + z cos.
 */
function turn([x, y]: [number, number], turns: number): [number, number] {
  const a = turns * (Math.PI / 2);
  return [Math.round(x * Math.cos(a) + y * Math.sin(a)), Math.round(-x * Math.sin(a) + y * Math.cos(a))];
}

/** The neighbour bits a piece reaches, from the models as the artist made them. */
function reach(piece: Piece): number {
  // The straight model runs along x; the corner's arms point west and north (Blender -X and +Y).
  const arms: [number, number][] = !piece.model.includes('_corner') ? [[-1, 0], [1, 0]] : [[-1, 0], [0, -1]];
  let mask = 0;
  for (const arm of arms) {
    const [x, y] = turn(arm, piece.turns);
    for (const [bit, dx, dy] of DIRS) if (dx === x && dy === y) mask |= bit;
  }
  return mask;
}

function village(): GameState {
  const state = emptyState(5);
  state.water.fill(0);
  return state;
}

describe('fences and walls that follow the row', () => {
  it('draws every corner piece from the model pack', () => {
    expect(KINDS.sort()).toEqual(['fence', 'stone_wall']);
    expect(STRINGS.sort()).toEqual(['bunting', 'lantern_string']);
    for (const kind of STRINGS) {
      expect(isBoundary(kind)).toBe(true);
      expect(allModelKeys()).toContain(kind);
      expect(BUILDINGS[kind].paint).toBe(true);
    }
    for (const kind of KINDS) {
      expect(isBoundary(kind)).toBe(true);
      for (let era = 0; era < ERAS.length; era++) expect(allModelKeys()).toContain(cornerModel(kind, era));
    }
    expect(isBoundary('hedge')).toBe(false);
    expect(isBoundary('townhall')).toBe(false);
  });

  it('reaches exactly the neighbours of a run, a turn, a T and a cross', () => {
    for (const kind of KINDS) {
      for (let mask = 0; mask < 16; mask++) {
        const look = lookOfMask(kind, mask)!;
        const reached = reach(look.main) | (look.extra ? reach(look.extra) : 0);
        const count = [NORTH, EAST, SOUTH, WEST].filter((bit) => mask & bit).length;
        if (count >= 2) expect(reached, `${kind} mask ${mask}`).toBe(mask);
        // Alone or at an end: a straight piece, in line with the one neighbour.
        else {
          expect(look.main.model, `${kind} mask ${mask}`).toBe(lookModel(kind, 0) ?? kind);
          expect(look.extra).toBeNull();
          expect(reached & mask, `${kind} mask ${mask}`).toBe(mask);
        }
        // Only a T or a cross needs a second piece.
        expect(look.extra !== null, `${kind} mask ${mask}`).toBe(count >= 3);
      }
    }
  });

  it('strings festival rows straight, crossing where a row turns or branches', () => {
    for (const kind of STRINGS) {
      for (let mask = 0; mask < 16; mask++) {
        const look = lookOfMask(kind, mask)!;
        // Only ever the straight model, so every piece reaches both ends of its tile.
        expect(look.main.model).toBe(kind);
        if (look.extra) expect(look.extra.model).toBe(kind);
        const reached = reach(look.main) | (look.extra ? reach(look.extra) : 0);
        expect(reached & mask, `${kind} mask ${mask}`).toBe(mask);
        const crosses = (mask & (NORTH | SOUTH)) !== 0 && (mask & (EAST | WEST)) !== 0;
        expect(look.extra !== null, `${kind} mask ${mask}`).toBe(crosses);
      }
    }
    expect(lookOfMask('bunting', NORTH | SOUTH)).toEqual({ main: { model: 'bunting', turns: 1 }, extra: null });
    expect(lookOfMask('lantern_string', WEST | NORTH)).toEqual({
      main: { model: 'lantern_string', turns: 0 }, extra: { model: 'lantern_string', turns: 1 },
    });
  });

  it('uses a straight run for opposite neighbours and the corner piece for a turn', () => {
    expect(lookOfMask('fence', EAST | WEST)).toEqual({ main: { model: 'fence_a1', turns: 0 }, extra: null });
    expect(lookOfMask('fence', NORTH | SOUTH)).toEqual({ main: { model: 'fence_a1', turns: 1 }, extra: null });
    expect(lookOfMask('fence', 0)).toEqual({ main: { model: 'fence_a1', turns: 0 }, extra: null });
    expect(lookOfMask('stone_wall', WEST | NORTH)!.main).toEqual({ model: 'stone_wall_corner', turns: 0 });
    expect(lookOfMask('stone_wall', SOUTH | WEST)!.main).toEqual({ model: 'stone_wall_corner', turns: 1 });
    expect(lookOfMask('stone_wall', EAST | SOUTH)!.main).toEqual({ model: 'stone_wall_corner', turns: 2 });
    expect(lookOfMask('stone_wall', NORTH | EAST)!.main).toEqual({ model: 'stone_wall_corner', turns: 3 });
    expect(lookOfMask('fence', NORTH | EAST | SOUTH | WEST)).toEqual({
      main: { model: 'fence_a1', turns: 0 }, extra: { model: 'fence_a1', turns: 1 },
    });
  });

  it('builds a fence and its corners in the age of the era, and a wall always alike', () => {
    for (let era = 0; era < ERAS.length; era++) {
      expect(lookOfMask('fence', EAST | WEST, era)!.main.model).toBe(`fence_a${era + 1}`);
      expect(lookOfMask('fence', WEST | NORTH, era)!.main.model).toBe(`fence_corner_a${era + 1}`);
      expect(lookOfMask('stone_wall', WEST | NORTH, era)!.main.model).toBe('stone_wall_corner');
    }
    const state = village();
    insertBuilding(state, 'fence', 4, 4);
    expect([0, 3].map((era) => boundaryLook(state, 'fence', 4, 4, era)!.main.model)).toEqual(['fence_a1', 'fence_a4']);
  });

  it('reads the neighbours of the same kind from the map, and changes as they are added and cleared', () => {
    const state = village();
    // An L: three along x, then two more down from its west end.
    const pieces = [[10, 10], [11, 10], [12, 10], [10, 11], [10, 12]].map(([x, y]) => insertBuilding(state, 'fence', x!, y!));
    expect(boundaryMask(state, 'fence', 10, 10)).toBe(EAST | SOUTH);
    expect(boundaryLook(state, 'fence', 10, 10)!.main).toEqual({ model: 'fence_corner_a1', turns: 2 });
    expect(boundaryLook(state, 'fence', 11, 10)!.main).toEqual({ model: 'fence_a1', turns: 0 });
    expect(boundaryLook(state, 'fence', 10, 11)!.main).toEqual({ model: 'fence_a1', turns: 1 });
    // The end of the arm points along its run.
    expect(boundaryLook(state, 'fence', 10, 12)!.main).toEqual({ model: 'fence_a1', turns: 1 });

    // A piece to the west makes a T; clearing it again gives the corner back.
    const west = insertBuilding(state, 'fence', 9, 10);
    expect(boundaryMask(state, 'fence', 10, 10)).toBe(EAST | SOUTH | WEST);
    expect(boundaryLook(state, 'fence', 10, 10)!.extra).not.toBeNull();
    removeBuilding(state, west.id);
    expect(boundaryLook(state, 'fence', 10, 10)!.main).toEqual({ model: 'fence_corner_a1', turns: 2 });

    // A wall beside a fence does not join it.
    insertBuilding(state, 'stone_wall', 10, 9);
    expect(boundaryMask(state, 'fence', 10, 10)).toBe(EAST | SOUTH);
    expect(boundaryMask(state, 'stone_wall', 10, 9)).toBe(0);
    // Everything else is not a boundary.
    expect(boundaryLook(state, 'hedge', 10, 10)).toBeNull();
    expect(pieces).toHaveLength(5);
  });

  it('treats the edge of the map as no neighbour', () => {
    const state = village();
    insertBuilding(state, 'fence', 0, 0);
    insertBuilding(state, 'fence', 1, 0);
    expect(boundaryMask(state, 'fence', 0, 0)).toBe(EAST);
    expect(BUILDINGS.fence.paint).toBe(true);
  });
});
