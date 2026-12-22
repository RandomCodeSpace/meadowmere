// The first-time guide's choice of what to point at next (src/ui/guide.ts).
// Pure rules over the game state; what it looks like is checked in tests/e2e.

import { describe, expect, it } from 'vitest';
import { BUILDINGS, CROPS, CROP_ORDER, ERAS, RESOURCE_INFO, type Stored } from '../src/sim/defs';
import { QUESTS, checkQuests } from '../src/sim/quests';
import {
  TOWNHALL_X, TOWNHALL_Y, landError, landPrice, markCanal, newGame, placeBuilding, plotIndex, plantCrop, removeBuilding, townHall,
  type Building, type GameState,
} from '../src/sim/state';
import { orderSource } from '../src/ui/play';
import { cartSpot } from '../src/sim/trade';
import { catchUp } from './helpers';
import { buyablePlots, goalBlocker, goalMood, goalSite, goalTool, goalWaiting, guideStep, handStep, neededResource, siteFor, type GuideContext, type GuideStep } from '../src/ui/guide';

const none: GuideContext = { tool: { type: 'none' }, selected: null };
const building = (kind: Parameters<typeof placeBuilding>[1]): GuideContext => ({ tool: { type: 'build', kind }, selected: null });

/** Places a piece near the town hall and lets the goals notice. */
function place(state: GameState, kind: Parameters<typeof placeBuilding>[1], dx: number, dy: number): Building {
  const b = placeBuilding(state, kind, TOWNHALL_X + dx, TOWNHALL_Y + dy);
  expect(b, `${kind} at ${dx},${dy}`).not.toBeNull();
  checkQuests(state);
  return b!;
}

describe('what an order lacks', () => {
  it('leads to a ready building, then to one that makes it, then to what to sow or build', () => {
    const state = newGame(101);
    expect(orderSource(state, 'food').tool).toEqual({ type: 'build', kind: 'field' });
    const field = place(state, 'field', 5, 0);
    expect(orderSource(state, 'food')).toMatchObject({ building: undefined, tool: { type: 'seed', crop: 'wheat' } });
    plantCrop(state, field.id, 'wheat');
    expect(orderSource(state, 'food').building).toBe(field);
    expect(orderSource(state, 'wood')).toMatchObject({ building: undefined, tool: { type: 'build', kind: 'woodcutter_lodge' } });
    expect(orderSource(state, 'wood').hint).toContain(RESOURCE_INFO.wood.from);
  });
});

describe('first-time guide', () => {
  it('leads a new village through building its first cottage', () => {
    const state = newGame(7);
    expect(guideStep(state, none)).toMatchObject({ kind: 'tool', tool: 'build', text: 'Tap Build' });
    // In another part of the build menu: point at the right tab, then the card.
    expect(guideStep(state, building('field'))).toMatchObject({ kind: 'tab', group: 'homes' });
    expect(guideStep(state, building('cottage'))).toMatchObject({ kind: 'place', building: 'cottage' });
    // Tapping the goal opens the build menu at the cottage.
    expect(goalTool(state)).toEqual({ type: 'build', kind: 'cottage' });
  });

  it('puts the well by the cottage, then moves on to the field and planting', () => {
    const state = newGame(7);
    const home = place(state, 'cottage', 5, 0);
    expect(state.quest).toBe(1);
    // The well is in Homes, beside the cottage: from another tab, back to Homes; from the cottage, its card.
    expect(guideStep(state, building('fence'))).toMatchObject({ kind: 'tab', group: 'homes', text: 'Open Homes' });
    expect(guideStep(state, building('cottage'))).toMatchObject({ kind: 'card', building: 'well' });
    const step = guideStep(state, building('well'));
    expect(step).toMatchObject({ kind: 'place', building: 'well' });
    if (step?.kind === 'place') expect(step.near).toEqual({ x: home.x + 1, y: home.y + 1 });

    place(state, 'well', 5, 3);
    const field = place(state, 'field', -4, 4);
    expect(state.quest).toBe(3);
    expect(guideStep(state, none)).toMatchObject({ kind: 'tool', tool: 'seed', text: 'Tap Plant' });
    expect(guideStep(state, { tool: { type: 'seed', crop: 'wheat' }, selected: null })).toEqual({ kind: 'tile', id: field.id, text: 'Tap to sow' });
    // The field's own panel offers seeds too.
    expect(guideStep(state, { tool: { type: 'none' }, selected: field })).toMatchObject({ kind: 'panel', act: 'plant' });
  });

  it('points at a ripe field, whatever is in hand', () => {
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
    // With seeds or a building in hand too: the tap puts them away by itself.
    for (const ctx of [none, building('field'), { tool: { type: 'seed', crop: 'wheat' }, selected: null } as GuideContext]) {
      expect(guideStep(state, ctx)).toEqual({ kind: 'tile', id: field.id, text: 'Tap to harvest' });
    }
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

  it('points at the order board, whatever tier the hall is', () => {
    const state = newGame(7);
    state.level = 10;
    state.coins = 100_000;
    state.quest = QUESTS.findIndex((q) => q.id === 'order1');
    state.orders[0] = { order: { id: 1, want: 'wood', count: 2, coins: 20, xp: 2 }, readyAt: 0 };
    state.wood = 5;
    const hall = townHall(state)!;
    for (const era of ERAS) {
      hall.kind = era.hall;
      state.rev++;
      expect(guideStep(state, none), era.hall).toEqual({ kind: 'tool', tool: 'orders', text: 'Tap for orders' });
    }
  });
});

describe('the hand while the goal waits', () => {
  /** A village waiting for its first villagers, its one field growing. */
  function waiting(): { state: GameState; field: Building } {
    const state = newGame(7);
    place(state, 'cottage', 5, 0);
    place(state, 'well', 5, 3);
    const field = place(state, 'field', -4, 4);
    plantCrop(state, field.id, 'wheat');
    state.quest = QUESTS.findIndex((q) => q.id === 'pop4');
    state.happiness = 90;
    expect(guideStep(state, none)).toBeNull();
    return { state, field };
  }

  it('gathers, sows, fills an order and lays out another field, in that order', () => {
    const { state, field } = waiting();
    expect(handStep(state, none)).toEqual({ kind: 'tool', tool: 'build', building: 'field', text: 'Tap Build' });
    const second = place(state, 'field', -4, 7);
    expect(handStep(state, none)).toMatchObject({ kind: 'tool', tool: 'seed' });
    expect(handStep(state, { tool: { type: 'seed', crop: 'wheat' }, selected: null })).toMatchObject({ kind: 'tile', id: second.id });
    state.time += CROPS.wheat.growTime + 1;
    expect(handStep(state, none)).toMatchObject({ kind: 'tile', id: field.id, text: 'Tap to harvest' });
    // Both growing, few villagers: enough fields. An order that can be filled, once the player knows what orders are.
    plantCrop(state, second.id, 'wheat');
    state.byId.get(field.id)!.crop!.plantedAt = state.time;
    expect(handStep(state, none)).toBeNull();
    state.orders[0] = { order: { id: 1, want: 'food', count: 2, coins: 20, xp: 2 }, readyAt: 0 };
    expect(handStep(state, none)).toBeNull();
    state.stats.filled = 1;
    expect(handStep(state, none)).toMatchObject({ kind: 'tool', tool: 'orders' });
    expect(handStep(state, { ...none, sheet: 'orders' })).toMatchObject({ kind: 'sheet', act: 'fill', order: 1, text: 'Fill this order' });
  });

  it('keeps something to eat: wheat before slow crops, and no order that would empty the store', () => {
    const { state } = waiting();
    place(state, 'field', -4, 7);
    state.level = 3;
    state.population = 3;
    state.food = 15;
    state.stats.filled = 1;
    state.orders[0] = { order: { id: 1, want: 'food', count: 20, coins: 20, xp: 2 }, readyAt: 0 };
    // Potatoes in hand, hungry villagers.
    expect(handStep(state, { tool: { type: 'seed', crop: 'potato' }, selected: null })).toEqual({ kind: 'seed', crop: 'wheat', text: 'Pick Wheat' });
    state.food = 30;
    expect(handStep(state, { tool: { type: 'seed', crop: 'potato' }, selected: null })).toMatchObject({ kind: 'tile' });
    for (const b of state.buildings) if (b.kind === 'field') b.crop ??= { kind: 'wheat', plantedAt: state.time };
    expect(handStep(state, none)).not.toMatchObject({ tool: 'orders' });
    state.food = 50;
    expect(handStep(state, none)).toMatchObject({ tool: 'orders' });
  });

  it('keeps the coins a building of the goal needs, and leaves a grown village to the player', () => {
    const { state } = waiting();
    state.quest = QUESTS.findIndex((q) => q.id === 'market');
    state.coins = BUILDINGS.market.cost - 1;
    expect(handStep(state, none)).toBeNull();
    state.quest = QUESTS.findIndex((q) => q.id === 'pop4');
    expect(handStep(state, none)).not.toBeNull();
    state.era = 1;
    expect(handStep(state, none)).toBeNull();
  });

  it('points at the close button of a strip in the way, only when something waits behind it', () => {
    const { state } = waiting();
    const close = { kind: 'close', text: 'Tap to close' };
    const home = state.buildings.find((b) => b.kind === 'cottage')!;
    expect(handStep(state, { tool: { type: 'none' }, selected: home })).toEqual(close);
    expect(handStep(state, { ...none, sheet: 'settings' })).toEqual(close);
    expect(handStep(state, { ...none, plot: 0 })).toEqual(close);
    // The map and moving buildings are no strips.
    expect(handStep(state, { ...none, sheet: 'other' })).toBeNull();
    state.coins = 0;
    expect(handStep(state, { ...none, sheet: 'settings' })).toBeNull();
  });

  it('sees a new home that nobody wants, whatever the mood of those who live elsewhere', () => {
    const { state } = waiting();
    const far = place(state, 'cottage', -4, 7);
    for (const b of state.buildings) if (b.kind === 'cottage') Object.assign(b, { residents: 4, happiness: 90, needs: { food: 1, water: 1, jobs: 1, market: 0, beauty: 1 } });
    state.quest = QUESTS.findIndex((q) => q.id === 'pop8');
    state.population = 4;
    state.housing = 8;
    state.happiness = 90;
    expect(guideStep(state, building('well'))).toBeNull();
    Object.assign(far, { residents: 0, happiness: 45, needs: { food: 1, water: 0, jobs: 1, market: 0, beauty: 0.4 } });
    expect(guideStep(state, building('well'))).toMatchObject({ kind: 'place', building: 'well', near: { x: far.x + 1, y: far.y + 1 } });
  });

  it('leads unhappy villagers’ goals to what their homes miss most, by the home that misses it', () => {
    const { state } = waiting();
    const home = state.buildings.find((b) => b.kind === 'cottage')!;
    state.level = 2;
    state.happiness = 40;
    home.needs = { food: 1, water: 1, jobs: 1, market: 1, beauty: 0 };
    expect(goalMood(state)).toBe(true);
    const step = guideStep(state, building('flowerbed'));
    expect(step).toMatchObject({ kind: 'place', building: 'flowerbed', near: { x: home.x + 1, y: home.y + 1 }, reach: BUILDINGS.flowerbed.beautyRadius });
    const at = siteFor(state, step as Extract<GuideStep, { kind: 'place' }>)!;
    expect(Math.hypot(at.x + 0.5 - home.x - 1, at.y + 0.5 - home.y - 1)).toBeLessThanOrEqual(BUILDINGS.flowerbed.beautyRadius!);
    home.needs.water = 0;
    home.needs.beauty = 1;
    expect(guideStep(state, building('well'))).toMatchObject({ kind: 'place', building: 'well' });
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
    const state = at('village');
    // Homes first; then, with only the market missing, the market.
    expect(goalTool(state)).toEqual({ type: 'build', kind: 'cottage' });
    catchUp(state);
    const market = state.buildings.find((b) => b.kind === 'market')!;
    state.owned.fill(1);
    expect(removeBuilding(state, market.id)).not.toBeNull();
    expect(goalTool(state)).toEqual({ type: 'build', kind: 'market' });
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

  const order = (state: GameState, want: Stored, count: number): void => {
    state.orders[0] = { order: { id: state.nextOrderId++, want, count, coins: 100, xp: 5 }, readyAt: 0 };
  };

  it('leads from an order for food to sowing, harvesting and filling it', () => {
    const state = at('orders10');
    state.food = 0;
    order(state, 'food', 30);
    const field = place(state, 'field', -4, 4);
    expect(neededResource(state)).toBe('food');
    const step = guideStep(state, none);
    expect(step).toMatchObject({ kind: 'tool', tool: 'seed', text: 'Tap Plant' });
    // Any crop will do: they all give food.
    for (const crop of CROP_ORDER) {
      expect(guideStep(state, { tool: { type: 'seed', crop }, selected: null })).toMatchObject({ kind: 'tile', id: field.id });
    }
    expect(guideStep(state, { tool: { type: 'none' }, selected: field })).toMatchObject({ kind: 'panel', act: 'plant' });
    plantCrop(state, field.id, 'wheat');
    // Growing: wait.
    expect(guideStep(state, none)).toBeNull();
    state.time += CROPS.wheat.growTime;
    expect(guideStep(state, none)).toMatchObject({ kind: 'tile', id: field.id, text: 'Harvest for an order' });
    state.food = 30;
    // Now it can be filled: the order board, then Fill on it.
    expect(guideStep(state, none)).toEqual({ kind: 'tool', tool: 'orders', text: 'Tap for orders' });
    expect(goalTool(state)).toBeNull();
    expect(guideStep(state, { ...none, sheet: 'orders' })).toMatchObject({ kind: 'sheet', act: 'fill', order: 1, text: 'Fill this order' });
    // Any other sheet: nothing to point at in it.
    expect(guideStep(state, { ...none, sheet: 'settings' })).toBeNull();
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
    expect(guideStep(state, building('cottage'))).toMatchObject({ kind: 'tool', text: 'Tap to close' });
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
    state.food = 0;
    order(state, 'food', 30);
    expect(state.buildings.some((b) => b.kind === 'field')).toBe(false);
    expect(guideStep(state, none)).toMatchObject({ kind: 'tool', tool: 'build' });
    expect(guideStep(state, building('field'))).toMatchObject({ kind: 'place', building: 'field' });
  });

  it('points at the merchant\'s wagon while he is here, then at his swap', () => {
    const state = at('merchant');
    expect(guideStep(state, none)).toBeNull();
    state.merchant = { nextAt: state.time + 9999, leavesAt: state.time + 600, deal: { take: 'wood', takes: 10, give: 'food', gives: 48 }, dealsLeft: 3 };
    const spot = cartSpot(state)!;
    expect(guideStep(state, none)).toEqual({ kind: 'wagon', x: spot.x + 1, y: spot.y + 0.5, text: 'Tap the wagon' });
    // Too little of what he takes: nothing to tap in his sheet.
    expect(guideStep(state, { ...none, sheet: 'merchant' })).toBeNull();
    state.wood = 10;
    expect(guideStep(state, { ...none, sheet: 'merchant' })).toMatchObject({ kind: 'sheet', act: 'merchant-swap' });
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
