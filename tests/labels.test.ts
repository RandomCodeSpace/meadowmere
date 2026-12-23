// What the interface says about small things in the village (src/ui/labels.ts),
// and how it reads caravans and the merchant's deals (src/ui/trade.ts).

import { describe, expect, it } from 'vitest';
import { BUILDINGS, CROPS, ROCK_STONE, TREE_WOOD } from '../src/sim/defs';
import { villagerName } from '../src/sim/inspect';
import { TOWNHALL_X, TOWNHALL_Y, emptyState, insertBuilding, newGame, type GameState } from '../src/sim/state';
import { ask } from './helpers';
import { spawnCitizen } from '../src/sim/citizens';
import { labelHtml, labelOf } from '../src/ui/labels';
import { caravanOf, dealOf } from '../src/ui/trade';

const NO_TRADES = new Map();
const about = (state: GameState, id: number) => labelOf(state, { type: 'building', id }, NO_TRADES);

describe('labels over small things', () => {
  it('put away what a festival gave, and do not call it cleared', () => {
    const state = newGame(7);
    const owl = insertBuilding(state, 'festival_leaf_owl', TOWNHALL_X + 6, TOWNHALL_Y + 6);
    expect(about(state, owl.id)).toMatchObject({ kind: 'decor', title: 'Leaf Owl', action: { act: 'clear', text: 'Put away', gains: [] } });
  });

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
    expect(about(state, field.id)).toMatchObject({ kind: 'crop', title: CROPS.wheat.name, action: { act: 'open', text: BUILDINGS.field.name } });
    expect(about(state, field.id)!.facts[0]).toMatchObject({ icon: 'time' });
    field.crop.plantedAt = -1e6;
    expect(about(state, field.id)).toMatchObject({ facts: [], action: { act: 'harvest', go: true, gains: [{ icon: 'food', text: `+${CROPS.wheat.food}` }] } });
    expect(labelHtml(about(state, field.id)!).match(/<button/g)).toHaveLength(1);
    // No room for it: the strip says what makes some.
    state.food = state.storage;
    expect(about(state, field.id)).toMatchObject({ action: { act: 'open' } });
  });

  it('say what a hen, a sheep and a cow bring: the resource with its amount, and what is collected in words', () => {
    const state = emptyState(7);
    for (const [kind, title, icon, name, collect] of [
      ['coop', 'Hen', 'food', 'food', 'Collect eggs'], ['sheep_pen', 'Sheep', 'coins', 'coins', 'Collect wool'], ['cow_pen', 'Cow', 'food', 'food', 'Collect milk'],
    ] as const) {
      const pen = insertBuilding(state, kind, TOWNHALL_X + 6, TOWNHALL_Y + 4 * state.buildings.length);
      const { amount } = BUILDINGS[kind].produce!;
      const brings = { icon, text: `+${amount}`, label: `${amount} ${name}` };
      const label = () => labelOf(state, { type: 'animal', penId: pen.id, index: 0 }, NO_TRADES)!;
      pen.batchStart = state.time;
      expect(label()).toMatchObject({ title, action: { act: 'open' } });
      expect(label().facts).toContainEqual(brings);
      pen.batchStart = -1e6;
      expect(label()).toMatchObject({ title, facts: [], action: { act: 'collect', label: collect, gains: [brings], go: true } });
    }
  });

  it('say who has just moved in, by the name the villager keeps', () => {
    const state = emptyState(7);
    const home = insertBuilding(state, 'cottage', TOWNHALL_X + 6, TOWNHALL_Y);
    const { id } = spawnCitizen(state, home);
    // Not while they are still indoors.
    expect(labelOf(state, { type: 'newcomer', id }, NO_TRADES)).toBeNull();
    state.citizens[0]!.hidden = false;
    const hello = labelOf(state, { type: 'newcomer', id }, NO_TRADES)!;
    expect(hello).toMatchObject({ title: `Hello, I am ${villagerName(id, state.seed)}!`, facts: [] });
    expect(hello.action).toBeUndefined();
    expect(labelOf(state, { type: 'citizen', id }, NO_TRADES)!.title).toBe(villagerName(id, state.seed));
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

describe('a villager with a wish', () => {
  it('says it, at home as well, and is the only one indoors with a label', () => {
    const state = emptyState(7);
    const home = insertBuilding(state, 'cottage', TOWNHALL_X + 6, TOWNHALL_Y);
    home.residents = 2;
    for (let i = 0; i < 2; i++) spawnCitizen(state, home);
    for (const c of state.citizens) c.hidden = true;
    ask(state, 'wood', 12);
    const [asks, other] = state.citizens.map((c) => labelOf(state, { type: 'citizen', id: c.id }, NO_TRADES));
    expect(asks!.facts).toMatchObject([{ text: 'I need 12 wood for repairs.' }]);
    expect(other).toBeNull();
  });
});

describe('trade as the menus read it', () => {
  it('shows the caravan’s order while it is here, and marks when it can be filled', () => {
    const state = emptyState(7);
    state.food = 5.4;
    state.caravan.order = { id: 2, want: 'food', count: 40, coins: 900, xp: 40 };
    expect(caravanOf(state)).toBeNull();
    state.caravan.leavesAt = 500;
    expect(caravanOf(state)).toMatchObject({ id: 2, ready: false, coins: 900, leavesAt: 500, want: { count: 40, have: 5, what: 'food', name: 'food' } });
    state.food = 40;
    expect(caravanOf(state)!.ready).toBe(true);
  });

  it('offers the merchant’s deal only while he is here and has some left, and says why it cannot be made', () => {
    const state = emptyState(7);
    Object.assign(state.merchant, { deal: { take: 'food', takes: 40, give: 'wood', gives: 5 }, dealsLeft: 2, leavesAt: 0 });
    state.food = 12;
    state.wood = 0;
    expect(dealOf(state)).toBeNull();
    state.merchant.leavesAt = 900;
    expect(dealOf(state)).toMatchObject({ gives: { count: 40, name: 'food' }, gets: { count: 5, name: 'wood' }, left: 2, why: 'Only 12 in store' });
    state.food = 40;
    expect(dealOf(state)!.why).toBeUndefined();
    // A full store is no hindrance: what he gives goes in.
    state.wood = state.storage;
    expect(dealOf(state)!.why).toBeUndefined();
    state.merchant.dealsLeft = 0;
    expect(dealOf(state)).toBeNull();
  });
});
