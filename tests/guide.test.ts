// The first-time guide's choice of what to point at next (src/ui/guide.ts).
// Pure rules over the game state; what it looks like is checked in tests/e2e.

import { describe, expect, it } from 'vitest';
import { BUILDINGS, CROPS } from '../src/sim/defs';
import { QUESTS, checkQuests } from '../src/sim/quests';
import {
  TOWNHALL_X, TOWNHALL_Y, newGame, placeBuilding, plantCrop, townHall, upgradeBuilding, type Building, type GameState,
} from '../src/sim/state';
import { goalBlocker, goalTool, goalWaiting, guideStep, type GuideContext } from '../src/ui/guide';

const none: GuideContext = { tool: { type: 'none' }, selected: null };
const building = (kind: Parameters<typeof placeBuilding>[1]): GuideContext => ({ tool: { type: 'build', kind }, selected: null });

/** Places a piece near the town hall and lets the goals notice. */
function place(state: GameState, kind: Parameters<typeof placeBuilding>[1], dx: number, dy: number): Building {
  const b = placeBuilding(state, kind, TOWNHALL_X + dx, TOWNHALL_Y + dy);
  expect(b, `${kind} at ${dx},${dy}`).not.toBeNull();
  checkQuests(state);
  return b!;
}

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
    expect(guideStep(state, building('cottage'))).toMatchObject({ kind: 'tab', category: 'services', text: 'Open Village' });
    expect(guideStep(state, building('road'))).toMatchObject({ kind: 'card', building: 'well' });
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
    state.quest = QUESTS.findIndex((q) => q.id === 'order1');
    state.orders[0] = { order: { id: 1, items: [{ good: 'wheat', count: 2 }], coins: 20, xp: 2 }, readyAt: 0 };
    state.goods.wheat = 5;
    const hall = townHall(state)!;
    for (const kind of ['townhall', 'townhall_2', 'townhall_3']) {
      expect(hall.kind).toBe(kind);
      expect(guideStep(state, none), kind).toEqual({ kind: 'tile', id: hall.id, text: 'Tap for orders' });
      upgradeBuilding(state, hall.id);
    }
  });
});
