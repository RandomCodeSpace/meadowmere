// The school's strip (src/ui/school.ts) and the pictures of what it teaches.

import { describe, expect, it } from 'vitest';
import script from '../art/build_research_icons.py?raw';
import { TECH_ORDER } from '../src/sim/defs';
import { keyTechs, learn } from '../src/sim/research';
import { TOWNHALL_X, TOWNHALL_Y, insertBuilding, newGame, type GameState } from '../src/sim/state';
import { lessonsOf } from '../src/ui/school';
import { TECH_COLUMNS, TECH_ROWS, techIcon } from '../src/ui/techs';

function village(): GameState {
  const state = newGame(7);
  insertBuilding(state, 'school', TOWNHALL_X + 8, TOWNHALL_Y);
  Object.assign(state, { coins: 5000, food: 500, wood: 200, stone: 200 });
  return state;
}

describe('the pictures of what the school teaches', () => {
  it('stand in the sheet in the order of the tree', () => {
    const rows = [...script.slice(script.indexOf('ROWS = ['), script.indexOf('\n]\n')).matchAll(/^ {4}\[(.*)\],$/gm)]
      .map((row) => [...row[1]!.matchAll(/"(\w+)"/g)].map((name) => name[1]!));
    expect(rows.flat()).toEqual([...TECH_ORDER, 'research', 'scholar']);
    expect(rows).toHaveLength(TECH_ROWS);
    for (const row of rows.slice(0, -1)) expect(row).toHaveLength(TECH_COLUMNS);
  });

  it('are each found at their own place', () => {
    expect(techIcon('digging_stick')).toContain('background-position:0% 0%');
    expect(techIcon('stories')).toContain('background-position:100% 0%');
    expect(techIcon('research')).toContain('background-position:0% 100%');
    expect(new Set(TECH_ORDER.map(techIcon)).size).toBe(TECH_ORDER.length);
  });
});

describe('the order of the strip', () => {
  const order = (state: GameState): string[] => lessonsOf(state).map((v) => v.status);

  it('puts what the hall waits for first, then the rest, what is closed, and what is known', () => {
    const state = village();
    const lessons = lessonsOf(state);
    expect(lessons.slice(0, 2).map((v) => v.tech.kind)).toEqual(keyTechs(0));
    expect(order(state)).toEqual(['open', 'open', 'open', 'closed', 'closed', 'closed']);
    learn(state, 'digging_stick');
    expect(lessonsOf(state).at(-1)!.tech.kind).toBe('digging_stick');
    expect(lessonsOf(state)[0]!.tech.kind).toBe('stone_axe');
  });

  it('puts what is being studied before everything, and shows nothing of ages to come', () => {
    const state = village();
    state.research = { tech: 'fire_keeping', done: 3 };
    expect(lessonsOf(state)[0]!.tech.kind).toBe('fire_keeping');
    expect(lessonsOf(state).every((v) => v.tech.age === 1)).toBe(true);
    state.era = 1;
    expect(lessonsOf(state)).toHaveLength(12);
  });
});
