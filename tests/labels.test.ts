// What the interface says about small things in the village (src/ui/labels.ts),
// and how it reads orders, caravans and the merchant's deals (src/ui/trade.ts).

import { describe, expect, it } from 'vitest';
import { BUILDINGS, CROPS, ROCK_STONE, TREE_WOOD } from '../src/sim/defs';
import { TOWNHALL_X, TOWNHALL_Y, emptyState, insertBuilding, newGame, type GameState } from '../src/sim/state';
import { labelHtml, labelOf } from '../src/ui/labels';
import { boardOf, dealsOf } from '../src/ui/trade';

const NO_TRADES = new Map();
const about = (state: GameState, id: number) => labelOf(state, { type: 'building', id }, NO_TRADES);

describe('labels over small things', () => {
  it('say what clearing something wild brings, and nothing for a building', () => {
    const state = newGame(7);
    for (const [kind, count] of [['tree_oak', TREE_WOOD], ['rock', ROCK_STONE]] as const) {
      const wild = state.buildings.find((b) => b.kind === kind && b.id < state.wildBelow)!;
      const label = about(state, wild.id)!;
      expect(label.title).toBe(BUILDINGS[kind].name);
      expect(label.action).toMatchObject({ act: 'clear', gains: [{ text: `+${count}` }] });
    }
    expect(about(state, state.buildings.find((b) => b.kind.startsWith('townhall'))!.id)).toBeNull();
    expect(about(state, 999_999)).toBeNull();
  });

  it('show a crop with its time, and the harvest as the one green button once it is ripe', () => {
    const state = emptyState(7);
    const field = insertBuilding(state, 'field', TOWNHALL_X + 6, TOWNHALL_Y);
    field.crop = { kind: 'wheat', plantedAt: state.time };
    expect(about(state, field.id)).toMatchObject({ kind: 'crop', title: CROPS.wheat.name, action: { act: 'clear' } });
    expect(about(state, field.id)!.facts[0]).toMatchObject({ icon: 'time' });
    field.crop.plantedAt = -1e6;
    expect(about(state, field.id)).toMatchObject({ facts: [], action: { act: 'harvest', go: true } });
    expect(labelHtml(about(state, field.id)!).match(/<button/g)).toHaveLength(1);
  });

  it('keep to at most four facts for a home’s decoration, a villager’s needs and water', () => {
    const state = emptyState(7);
    const bench = insertBuilding(state, 'bench', TOWNHALL_X + 6, TOWNHALL_Y);
    expect(about(state, bench.id)!.facts).toMatchObject([{ icon: 'spring' }, { icon: 'home', text: '0', low: true }]);
    const i = state.water.indexOf(1);
    const label = labelOf(state, { type: 'water', gx: i % 96, gy: Math.floor(i / 96), wx: 0, wy: 0 }, NO_TRADES)!;
    expect(label.title).toMatch(/Pond|River/);
    expect(label.action).toBeUndefined();
  });
});

describe('trade as the menus read it', () => {
  it('puts the caravan first, and marks what can be filled', () => {
    const state = emptyState(7);
    state.goods.wheat = 5;
    state.orders = [
      { order: { id: 1, items: [{ good: 'wheat', count: 4 }], coins: 30, xp: 3 }, readyAt: 0 },
      { order: null, readyAt: 120 },
    ];
    state.caravan.order = { id: 2, items: [{ good: 'wheat', count: 40 }], coins: 900, xp: 40 };
    state.caravan.leavesAt = 500;
    expect(boardOf(state)).toMatchObject([
      { id: 2, ready: false, leavesAt: 500, wants: [{ count: 40, have: 5, good: 'wheat' }] }, { id: 1, ready: true, coins: 30 }, { readyAt: 120 },
    ]);
  });

  it('offers the merchant’s deals only while he is here, and says why one cannot be made', () => {
    const state = emptyState(7);
    Object.assign(state.merchant, { want: 'eggs', wantLeft: 10, wantPrice: 14, leavesAt: 0 });
    expect(dealsOf(state)).toEqual([]);
    state.merchant.leavesAt = 900;
    expect(dealsOf(state)).toMatchObject([{ id: 'sell', times: [], why: 'None in store' }]);
    state.goods.eggs = 1;
    expect(dealsOf(state)[0]!.times).toEqual([1]);
    state.goods.eggs = 30;
    expect(dealsOf(state)[0]).toMatchObject({ times: [1, 10], gives: [{ count: 1 }], gets: [{ icon: 'coins', count: 14 }] });
  });
});
