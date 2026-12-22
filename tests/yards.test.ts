// The paved ground between the houses of a grown town.
import { describe, expect, it } from 'vitest';
import { YARD_ERA, layYards, pavedAt } from '../src/render/yards';
import { MAP_H, MAP_W, type BuildingKind } from '../src/sim/defs';
import { emptyState, insertBuilding, removeBuilding, tileIndex, type GameState } from '../src/sim/state';

/** Three homes and a workshop with a lane of one tile between them and a tree where the lanes meet, from (20, 20). */
function court(): GameState {
  const state = emptyState(5);
  state.water.fill(0);
  for (const [kind, x, y] of [['cottage', 20, 20], ['cottage', 23, 20], ['cottage', 20, 23], ['workshop', 23, 23], ['tree_oak', 22, 22], ['field', 26, 20]] as [BuildingKind, number, number][]) insertBuilding(state, kind, x, y);
  return state;
}
const lay = (state: GameState, era = YARD_ERA): Uint8Array => {
  const out = new Uint8Array(MAP_W * MAP_H);
  layYards(state, era, out);
  return out;
};

describe('yards', () => {
  it('pave what lies between three buildings or more from Steam Town on, and never before', () => {
    const state = court();
    expect(lay(state, YARD_ERA - 1).some((v) => v === 1)).toBe(false);
    const yards = lay(state);
    const at = (x: number, y: number): number => yards[tileIndex(x, y)]!;
    expect([at(22, 21), at(22, 23), at(23, 22), at(21, 22)]).toEqual([1, 1, 1, 1]);
    // On under the walls, so that no grass shows at their foot.
    expect(at(21, 21)).toBe(1);
    // A tree keeps its soil, a field its earth, and far from the houses it is meadow.
    expect([at(22, 22), at(26, 20), at(30, 30)]).toEqual([0, 0, 0]);
  });

  it('leave water alone and end where the houses go', () => {
    const state = court();
    state.water[tileIndex(22, 23)] = 1;
    const yards = lay(state);
    expect(yards[tileIndex(22, 23)]).toBe(0);
    expect(layYards(state, YARD_ERA, yards)).toBe(false);
    for (const b of [...state.buildings]) if (b.kind === 'cottage') removeBuilding(state, b.id);
    expect(layYards(state, YARD_ERA, yards)).toBe(true);
    expect(yards.some((v) => v === 1)).toBe(false);
  });

  it('join the streets beside them', () => {
    const state = court();
    insertBuilding(state, 'road', 22, 25);
    const yards = lay(state);
    expect(pavedAt(state, yards, 22, 25)).toBe(true);
    expect(yards[tileIndex(22, 25)]).toBe(0);
    expect(pavedAt(state, yards, -1, 3)).toBe(false);
  });
});
