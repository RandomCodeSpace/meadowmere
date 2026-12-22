// The first-time guide's choice of what to point at next (src/ui/guide.ts).
// Pure rules over the game state; what it looks like is checked in tests/e2e.

import { describe, expect, it } from 'vitest';
import { BUILDINGS, CROPS, ERAS, type GoodKind } from '../src/sim/defs';
import { QUESTS, checkQuests } from '../src/sim/quests';
import {
  TOWNHALL_X, TOWNHALL_Y, landError, landPrice, markCanal, newGame, placeBuilding, plotIndex, plantCrop, townHall,
  type Building, type GameState,
} from '../src/sim/state';
import { orderSource, welcomeBackLines } from '../src/ui/play';
import { fastForward } from '../src/sim/sim';
import { cartSpot } from '../src/sim/trade';
import { buyablePlots, goalBlocker, goalSite, goalTool, goalWaiting, guideStep, neededGood, type GuideContext } from '../src/ui/guide';

const none: GuideContext = { tool: { type: 'none' }, selected: null };
const building = (kind: Parameters<typeof placeBuilding>[1]): GuideContext => ({ tool: { type: 'build', kind }, selected: null });

/** Places a piece near the town hall and lets the goals notice. */
function place(state: GameState, kind: Parameters<typeof placeBuilding>[1], dx: number, dy: number): Building {
  const b = placeBuilding(state, kind, TOWNHALL_X + dx, TOWNHALL_Y + dy);
  expect(b, `${kind} at ${dx},${dy}`).not.toBeNull();
  checkQuests(state);
  return b!;
}

describe('returning to play', () => {
  it('prioritizes food, blocked storage and a waiting caravan over past events', () => {
    const summary = fastForward(newGame(101), 0);
    const lines = welcomeBackLines({
      ...summary, hungry: true, stuck: 2, caravan: true, orders: 3, ripe: 8, merchant: 'came', levels: 1,
    }, 5);
    expect(lines).toEqual([expect.stringContaining('food'), expect.stringContaining('Sell'), expect.stringContaining('caravan')]);
  });

  it('finds a recipe that uses an ingredient and follows a crop from seed to field', () => {
    const state = newGame(101);
    const recipe = Object.values(BUILDINGS).find(d => d.produce?.input)!.produce!;
    expect(orderSource(state, recipe.input!.good).hint).toContain(recipe.name.toLowerCase());
    const field = place(state, 'field', 5, 0);
    const crop = Object.values(CROPS).find(c => c.level <= state.level)!.kind;
    expect(orderSource(state, crop).tool).toEqual({ type: 'seed', crop });
    plantCrop(state, field.id, crop);
    expect(orderSource(state, crop).building).toBe(field);
  });
});

describe('first-time guide', () => {
  it('leads a new village through building its first cottage', () => {
    const state = newGame(7);
    expect(guideStep(state, none)).toMatchObject({ kind: 'tool', tool: 'build', text: 'Tap Build' });
    // In another part of the build menu: point at the right tab, then the card.
    expect(guideStep(state, building('field'))).toMatchObject({ kind: 'tab', category: 'homes' });
    expect(guideStep(state, building('cottage'))).toMatchObject({ kind: 'place', building: 'cottage' });
    // Tapping the goal opens the build menu at the cottage.
    expect(goalTool(state)).toEqual({ type: 'build', kind: 'cottage' });
  });

  it('puts the well by the cottage, then moves on to the field and planting', () => {
    const state = newGame(7);
    const home = place(state, 'cottage', 5, 0);
    expect(state.quest).toBe(1);
    // The well is in Homes, beside the cottage: from another tab, back to Homes; from the cottage, its card.
    expect(guideStep(state, building('road'))).toMatchObject({ kind: 'tab', category: 'homes', text: 'Open Village' });
    expect(guideStep(state, building('cottage'))).toMatchObject({ kind: 'card', building: 'well' });
    const step = guideStep(state, building('well'));
    expect(step).toMatchObject({ kind: 'place', building: 'well' });
    if (step?.kind === 'place') expect(step.near).toEqual({ x: home.x + 1, y: home.y + 1 });

    place(state, 'well', 5, 3);
    const field = place(state, 'field', -4, 4);
    expect(state.quest).toBe(3);
    expect(guideStep(state, none)).toMatchObject({ kind: 'tool', tool: 'seed', text: 'Tap Plant' });
    expect(guideStep(state, { tool: { type: 'seed', crop: 'wheat' }, selected: null })).toEqual({ kind: 'tile', id: field.id, text: 'Tap the field to sow' });
    // The field's own panel offers seeds too.
    expect(guideStep(state, { tool: { type: 'none' }, selected: field })).toMatchObject({ kind: 'panel', act: 'plant' });
  });

  it('points at a ripe field, asking to put a tool away first', () => {
    const state = newGame(7);
    place(state, 'cottage', 5, 0);
    place(state, 'well', 5, 3);
    const field = place(state, 'field', -4, 4);
    plantCrop(state, field.id, 'wheat');
    checkQuests(state);
    // Growing: nothing to point at, and asking says so.
    expect(guideStep(state, none)).toBeNull();
    expect(goalWaiting(state)).toMatch(/growing/);
    state.time += CROPS.wheat.growTime + 1;
    expect(guideStep(state, { tool: { type: 'seed', crop: 'wheat' }, selected: null })).toMatchObject({ kind: 'tool', tool: 'seed', text: 'Tap Done' });
    expect(guideStep(state, none)).toEqual({ kind: 'tile', id: field.id, text: 'Tap to harvest' });
    expect(guideStep(state, { tool: { type: 'none' }, selected: field })).toMatchObject({ kind: 'panel', act: 'harvest' });
  });

  it('says what is missing instead of pointing at something that cannot be built', () => {
    const state = newGame(7);
    state.coins = BUILDINGS.cottage.cost - 25;
    expect(guideStep(state, none)).toBeNull();
    expect(goalTool(state)).toBeNull();
    expect(goalBlocker(state)).toBe(`The Cottage costs ${BUILDINGS.cottage.cost} 🪙: 25 more to go`);
  });

  it('steps aside once the goal is met, before the village pays out for it', () => {
    const state = newGame(7);
    placeBuilding(state, 'cottage', TOWNHALL_X + 5, TOWNHALL_Y);
    // Not yet checked: still goal 0, but already done.
    expect(state.quest).toBe(0);
    expect(guideStep(state, building('cottage'))).toBeNull();
  });

  it('points at the town hall for the order board at every tier', () => {
    const state = newGame(7);
    state.level = 10;
    state.coins = 100_000;
    state.goods.stone = 100;
    state.quest = QUESTS.findIndex((q) => q.id === 'order1');
    state.orders[0] = { order: { id: 1, items: [{ good: 'wheat', count: 2 }], coins: 20, xp: 2 }, readyAt: 0 };
    state.goods.wheat = 5;
    const hall = townHall(state)!;
    for (const era of ERAS) {
      hall.kind = era.hall;
      state.rev++;
      expect(guideStep(state, none), era.hall).toEqual({ kind: 'tile', id: hall.id, text: 'Tap for orders' });
    }
  });
});

describe('the guide for trading, land and the merchant', () => {
  /** A village at `goal`, rich and at level 8, with orders on the board cleared. */
  function at(goal: string): GameState {
    const state = newGame(7);
    state.level = 8;
    state.coins = 100_000;
    state.quest = QUESTS.findIndex((q) => q.id === goal);
    for (const slot of state.orders) slot.order = null;
    for (const slot of state.orders) slot.readyAt = Infinity;
    return state;
  }
  it('opens the exact prerequisite card, including a jetty and the next hall’s market', () => {
    for (const id of ['fish1', 'fishbook4', 'lanterns']) expect(goalTool(at(id))).toEqual({ type: 'build', kind: 'jetty' });
    expect(goalTool(at('village'))).toEqual({ type: 'build', kind: 'market' });
  });

  it('marks one shore tile, then waits for digging instead of asking for another purchase', () => {
    const state = at('canal');
    state.era = 1;
    const site = goalSite(state, 'canal')!;
    expect(markCanal(state, Math.floor(site.x), Math.floor(site.y))).toBe(true);
    state.coins = 0;
    expect(goalBlocker(state)).toBeNull();
    expect(goalTool(state)).toBeNull();
    expect(goalWaiting(state)).toMatch(/Villagers will dig/);
  });

  const order = (state: GameState, items: { good: GoodKind; count: number }[]): void => {
    state.orders[0] = { order: { id: state.nextOrderId++, items, coins: 100, xp: 5 }, readyAt: 0 };
  };

  it('leads from an order to sowing, harvesting and filling it', () => {
    const state = at('orders10');
    order(state, [{ good: 'carrot', count: 3 }]);
    const field = place(state, 'field', -4, 4);
    expect(neededGood(state)).toBe('carrot');
    // Seeds open on the crop the order asks for.
    expect(guideStep(state, none)).toEqual({ kind: 'tool', tool: 'seed', crop: 'carrot', text: 'Tap Plant' });
    expect(goalTool(state)).toEqual({ type: 'seed', crop: 'carrot' });
    expect(guideStep(state, { tool: { type: 'seed', crop: 'wheat' }, selected: null })).toEqual({ kind: 'seed', crop: 'carrot', text: 'Pick Carrots' });
    expect(guideStep(state, { tool: { type: 'seed', crop: 'carrot' }, selected: null })).toMatchObject({ kind: 'tile', id: field.id });
    expect(guideStep(state, { tool: { type: 'none' }, selected: field })).toMatchObject({ kind: 'panel', act: 'plant', crop: 'carrot' });
    plantCrop(state, field.id, 'carrot');
    // Growing: wait.
    expect(guideStep(state, none)).toBeNull();
    state.time += CROPS.carrot.growTime;
    expect(guideStep(state, none)).toMatchObject({ kind: 'tile', id: field.id, text: 'Harvest for an order' });
    state.goods.carrot = 3;
    // Now it can be filled: the town hall, then Fill on the board.
    const hall = townHall(state)!;
    expect(guideStep(state, none)).toEqual({ kind: 'tile', id: hall.id, text: 'Tap for orders' });
    expect(guideStep(state, { ...none, sheet: 'orders' })).toEqual({ kind: 'sheet', act: 'fill', text: 'Fill this order' });
    // Any other sheet: nothing to point at in it.
    expect(guideStep(state, { ...none, sheet: 'settings' })).toBeNull();
  });

  it('keeps guiding the player to corn even with a full wheat store', () => {
    const state = at('order1');
    order(state, [{ good: 'corn', count: 5 }]);
    place(state, 'field', -4, 4);
    state.goods.wheat = state.goodsCapacity;
    expect(guideStep(state, none)).toMatchObject({ kind: 'tool', tool: 'seed', crop: 'corn' });
    expect(guideStep(state, { ...none, sheet: 'storehouse' })).toBeNull();
  });

  it('leads to wild land for sale nearest the town hall, then to Buy', () => {
    const state = at('land1');
    const step = guideStep(state, none);
    expect(step?.kind).toBe('plot');
    if (step?.kind !== 'plot') return;
    expect(step.plots).toEqual(buyablePlots(state));
    expect(step.plots.length).toBeGreaterThan(0);
    for (const plot of step.plots) expect(landError(state, plot)).toBeNull();
    expect(guideStep(state, { ...none, plot: step.plots[0] })).toEqual({ kind: 'panel', act: 'buy', text: 'Tap to buy' });
    expect(guideStep(state, building('cottage'))).toMatchObject({ kind: 'tool', text: 'Tap Done' });
    // Too poor: nothing to point at, and asking says what it costs.
    state.coins = landPrice(state) - 1;
    expect(guideStep(state, none)).toBeNull();
    expect(goalWaiting(state)).toMatch(/wild land/);
  });

  it('does not point at Buy when a non-adjacent wild plot is selected', () => {
    const state = newGame(7); state.level = 5; state.coins = 50_000;
    state.quest = QUESTS.findIndex((q) => q.id === 'land1');
    const corner = plotIndex(0, 0);
    expect(landError(state, corner)).toBe('adjacent');
    const step = guideStep(state, { tool: { type: 'none' }, selected: null, plot: corner });
    expect(step?.kind).not.toBe('panel');
    // It leads to land that can be bought instead.
    expect(step).toMatchObject({ kind: 'plot', plots: buyablePlots(state) });
  });

  it('guides the player to build a field on goal "plant" if they cleared it', () => {
    const state = newGame(7); state.quest = QUESTS.findIndex((q) => q.id === 'plant');
    expect(guideStep(state, { tool: { type: 'none' }, selected: null })).toMatchObject({ kind: 'tool', tool: 'build' });
    expect(guideStep(state, building('field'))).toMatchObject({ kind: 'place', building: 'field' });
  });

  it('builds a field for an order when the village has none', () => {
    const state = at('orders10');
    order(state, [{ good: 'carrot', count: 3 }]);
    expect(state.buildings.some((b) => b.kind === 'field')).toBe(false);
    expect(guideStep(state, none)).toMatchObject({ kind: 'tool', tool: 'build' });
    expect(guideStep(state, building('field'))).toMatchObject({ kind: 'place', building: 'field' });
  });

  it('points at the merchant\'s wagon while he is here, then at what he will buy', () => {
    const state = at('merchant');
    expect(guideStep(state, none)).toBeNull();
    state.merchant = { nextAt: state.time + 9999, leavesAt: state.time + 600, want: 'wheat', wantLeft: 10, wantPrice: 5, sold: false };
    const spot = cartSpot(state)!;
    expect(guideStep(state, none)).toEqual({ kind: 'wagon', x: spot.x + 1, y: spot.y + 0.5, text: 'Tap the wagon' });
    // Nothing he wants in the storehouse, and no order he can complete: nothing to tap in his sheet.
    expect(guideStep(state, { ...none, sheet: 'merchant' })).toBeNull();
    state.goods.wheat = 4;
    expect(guideStep(state, { ...none, sheet: 'merchant' })).toEqual({ kind: 'sheet', act: 'merchant-sell', text: 'Sell to him' });
  });

  it('shows nothing for map goals while a sheet covers the map', () => {
    const state = newGame(7);
    expect(guideStep(state, { ...none, sheet: 'happiness' })).toBeNull();
  });
});

describe('the guide for perks', () => {
  /** A village of the era a perk opens in, rich enough for it, on the goal that asks for it. */
  function onGoal(id: string, era: number): GameState {
    const state = newGame(7);
    state.level = 10;
    state.coins = 20000;
    townHall(state)!.kind = ERAS[era]!.hall;
    state.rev++;
    state.quest = QUESTS.findIndex((q) => q.id === id);
    return state;
  }

  it('points directly at the crop even when the player could not afford the old perk', () => {
    const state = onGoal('assign', 1);
    const field = place(state, 'field', 5, 0);
    state.coins = 10;
    expect(guideStep(state, none)).toMatchObject({ kind: 'tile', id: field.id });
    expect(guideStep(state, { ...none, selected: field })).toMatchObject({ kind: 'panel', act: 'assign', crop: 'wheat' });
    expect(goalWaiting(state)).toContain('Plant a crop');
  });
});
