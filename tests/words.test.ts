// Words put together from names (src/sim/words.ts), as the player reads them.

import { describe, expect, it } from 'vitest';
import { BUILDINGS, ERAS } from '../src/sim/defs';
import { QUESTS } from '../src/sim/quests';
import { newGame, townHall } from '../src/sim/state';
import { withA } from '../src/sim/words';
import { goalWaiting } from '../src/ui/guide';

/** "a" before a vowel, or "an" before anything else. */
const WRONG = /\ba [aeio]|\ban [^aeio]/i;

describe('a and an', () => {
  it('fit the name of every age', () => {
    expect(ERAS.map((e) => withA(e.name))).toEqual([
      'a Hamlet', 'a Village', 'a Town', 'a Steam Town', 'an Electric City', 'a Green City', 'a Sky City',
    ]);
  });

  it('fit in every goal, and in what the goal of the next age waits for', () => {
    for (const { text } of QUESTS) expect(text).not.toMatch(WRONG);
    const state = newGame(7);
    for (const [era, { hall, name }] of ERAS.entries()) {
      townHall(state)!.kind = hall;
      state.era = era;
      state.rev++;
      state.quest = QUESTS.findIndex((q) => q.era === era + 1);
      if (state.quest < 0) continue;
      const says = goalWaiting(state);
      expect(says, name).toContain(withA(ERAS[era + 1]!.name));
      expect(says).not.toMatch(WRONG);
    }
  });

  it('fit the name of every building', () => {
    for (const { name } of Object.values(BUILDINGS)) expect(withA(name)).toMatch(/^[AEIOU]/.test(name) ? /^an / : /^a /);
  });
});
