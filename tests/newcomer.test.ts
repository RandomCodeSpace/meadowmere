// Who says hello by name on moving in (src/ui/newcomer.ts).

import { describe, expect, it } from 'vitest';
import { spawnCitizen } from '../src/sim/citizens';
import { emptyState, type Building, type GameState } from '../src/sim/state';
import { GREET_EVERY, GREET_HOMES, Newcomer } from '../src/ui/newcomer';
import { put } from './helpers';

/** One more villager moves into a home. */
function moveIn(state: GameState, newcomer: Newcomer, home: Building): number {
  home.residents++;
  state.population++;
  const { id } = spawnCitizen(state, home);
  expect(newcomer.moved(state, home)).toBe(id);
  return id;
}
const hide = (state: GameState, id: number, hidden: boolean): void => {
  state.citizens.find((c) => c.id === id)!.hidden = hidden;
};

describe('a newcomer who says hello', () => {
  it('is the first of a home, on the first way out, however long that takes', () => {
    const state = emptyState(7);
    const newcomer = new Newcomer();
    const home = put(state, 'cottage');
    const first = moveIn(state, newcomer, home);
    // Indoors for half an hour, a night perhaps, while somebody else moves in.
    for (let i = 0; i < 100; i++) {
      state.time += 18;
      expect(newcomer.outside(state)).toBeNull();
    }
    const second = moveIn(state, newcomer, home);
    hide(state, second, false);
    expect(newcomer.outside(state)).toBeNull();
    hide(state, first, false);
    expect(newcomer.outside(state)?.id).toBe(first);
    // Not greeted yet (out of sight, say): still news while they are out.
    expect(newcomer.outside(state)?.id).toBe(first);
    newcomer.done();
    expect(newcomer.outside(state)).toBeNull();
  });

  it('is no news any more once they are home again', () => {
    const state = emptyState(7);
    const newcomer = new Newcomer();
    const id = moveIn(state, newcomer, put(state, 'cottage'));
    hide(state, id, false);
    expect(newcomer.outside(state)?.id).toBe(id);
    hide(state, id, true);
    expect(newcomer.outside(state)).toBeNull();
    hide(state, id, false);
    expect(newcomer.outside(state)).toBeNull();
  });

  it('comes once from each of the first homes, then only now and then', () => {
    const state = emptyState(7);
    const newcomer = new Newcomer();
    const said: number[] = [];
    for (let i = 0; i < GREET_HOMES + 3; i++) {
      const home = put(state, 'cottage');
      for (let n = 0; n < 4; n++) {
        const id = moveIn(state, newcomer, home);
        hide(state, id, false);
        if (newcomer.outside(state)?.id === id) said.push(state.population);
        newcomer.done();
      }
    }
    const firsts = Array.from({ length: GREET_HOMES }, (_, i) => i * 4 + 1);
    const later = Array.from({ length: 10 }, (_, i) => (i + 1) * GREET_EVERY).filter((n) => n > GREET_HOMES * 4 && n <= state.population);
    expect(said).toEqual([...firsts, ...later]);
  });

  it('is forgotten with the old village, where numbers start again', () => {
    const old = emptyState(7);
    const newcomer = new Newcomer();
    const id = moveIn(old, newcomer, put(old, 'cottage'));
    newcomer.done();
    const fresh = emptyState(8);
    const home = put(fresh, 'cottage');
    const other = spawnCitizen(fresh, home);
    other.id = id;
    other.hidden = false;
    expect(newcomer.outside(fresh)).toBeNull();
  });
});
