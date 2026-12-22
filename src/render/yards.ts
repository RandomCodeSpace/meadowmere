// The paved ground of a grown town. From Steam Town on, what lies between
// buildings that stand close together is no meadow any more: it is paved in the
// way of the age, as part of the ground's own shader (`yardLook` in paths.ts),
// so it costs no draw. Trees, gardens, fields and pens keep their soil.

import { isDecoration } from '../sim/categories';
import { BUILDINGS, MAP_H, MAP_W, familyOf, isKind } from '../sim/defs';
import { tileIndex, type Building, type GameState } from '../sim/state';
import { pathAt } from './paths';

/** The first era (from 0) whose towns are paved: Steam Town. */
export const YARD_ERA = 3;
/** So many buildings must stand within `CLOSE` tiles of a spot to make a yard of it. */
const NEIGHBOURS = 3;
const CLOSE = 2;

/** A house or a place of work with ground of its own round it: no pen, no field, nothing on the water and nothing that grows. */
function paves(b: Building | undefined, wildBelow: number): boolean {
  if (!b || b.id < wildBelow && !isKind(b.kind, 'townhall')) return false;
  const def = BUILDINGS[b.kind];
  return !def.onWater && !def.flat && (!!def.housing || !!def.jobs || isKind(b.kind, 'townhall') || isKind(b.kind, 'barn'))
    && !isDecoration(b.kind) && !isKind(b.kind, 'field') && familyOf(b.kind) !== 'animals';
}

/** Marks every yard tile with 1 in `out`, and gives back whether anything changed. */
export function layYards(state: GameState, era: number, out: Uint8Array): boolean {
  const near = new Map<number, number>();
  const last = new Map<number, number>();
  if (era >= YARD_ERA) {
    for (const b of state.buildings) {
      if (!paves(b, state.wildBelow)) continue;
      const def = BUILDINGS[b.kind];
      for (let y = Math.max(0, b.y - CLOSE); y < Math.min(MAP_H, b.y + def.h + CLOSE); y++) {
        for (let x = Math.max(0, b.x - CLOSE); x < Math.min(MAP_W, b.x + def.w + CLOSE); x++) {
          const t = tileIndex(x, y);
          if (last.get(t) === b.id) continue;
          last.set(t, b.id);
          near.set(t, (near.get(t) ?? 0) + 1);
        }
      }
    }
  }
  let changed = false;
  for (let t = 0; t < out.length; t++) {
    const id = state.grid[t]!;
    const yard = (near.get(t) ?? 0) >= NEIGHBOURS && !state.water[t] && !state.canals.has(t) && (id === 0 || paves(state.byId.get(id), state.wildBelow)) ? 1 : 0;
    if (out[t] !== yard) { out[t] = yard; changed = true; }
  }
  return changed;
}

/** Where paving goes on past a yard tile: another yard, or a path. */
export const pavedAt = (state: GameState, yards: Uint8Array, x: number, y: number): boolean =>
  x >= 0 && y >= 0 && x < MAP_W && y < MAP_H && (yards[tileIndex(x, y)] === 1 || pathAt(state, x, y));
