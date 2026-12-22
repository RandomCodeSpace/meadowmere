// What a new village shows, and when (src/ui/quiet.ts).

import { describe, expect, it } from 'vitest';
import { QUESTS } from '../src/sim/quests';
import { insertBuilding, newGame, refreshCapacity, TOWNHALL_X, TOWNHALL_Y } from '../src/sim/state';
import { appearing } from '../src/ui/quiet';

describe('a quiet start', () => {
  it('brings each thing when it first means something, and none before', () => {
    const state = newGame(7);
    expect(appearing(state, [])).toEqual([]);
    insertBuilding(state, 'cottage', TOWNHALL_X + 5, TOWNHALL_Y);
    refreshCapacity(state);
    expect(appearing(state, [])).toEqual(['people']);
    insertBuilding(state, 'field', TOWNHALL_X - 4, TOWNHALL_Y + 4);
    expect(appearing(state, ['people'])).toEqual(['seeds']);
    state.quest = QUESTS.findIndex((q) => q.id === 'pop4') + 1;
    expect(appearing(state, ['people', 'seeds'])).toEqual(['map']);
    state.quest = QUESTS.findIndex((q) => q.id === 'order1');
    expect(appearing(state, ['people', 'seeds', 'map'])).toEqual(['orders']);
    // The first tree cleared; stone when buildings begin to ask for it.
    state.wood = 2;
    expect(appearing(state, ['people', 'seeds', 'map', 'orders'])).toEqual(['wood']);
    state.wood = 0;
    state.level = 3;
    expect(appearing(state, ['people', 'seeds', 'map', 'orders', 'wood'])).toEqual(['stone']);
    expect(appearing(state, ['people', 'seeds', 'map', 'orders', 'wood', 'stone'])).toEqual([]);
  });
});
