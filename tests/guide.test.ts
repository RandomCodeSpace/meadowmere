// The first-time guide's choice of what to point at next (src/ui/guide.ts).
// Pure rules over the game state; what it looks like is checked in tests/e2e.

import { describe, expect, it } from 'vitest';
import { BUILDINGS, CROPS, CROP_ORDER, ERAS, FISH_ORDER, LANDMARKS, LANDMARK_KINDS, MAP_W, PLOT_COUNT, REQUEST_NEAR, RESOURCE_INFO, TECHS, TECH_ORDER, type BuildingKind } from '../src/sim/defs';
import { QUESTS, checkQuests, currentQuest } from '../src/sim/quests';
import {
  ROAD_Y, TOWNHALL_X, TOWNHALL_Y, defNow, landError, landPrice, limitOf, markCanal, newGame, placeBuilding, plotIndex, plotRect, plantCrop, regionAt, refreshCapacity, improvementCost, insertBuilding, removeBuilding, xpForLevel, placementError, townHall, upgradeBuilding, waitsForRoom,
  buildLimit, buildingIndex, type Building, type GameState,
} from '../src/sim/state';
import { firstMaker, laterMaker, orderSource, wishHelp } from '../src/ui/play';
import { eraNeeds } from '../src/sim/eras';
import { requestsOf, wishSpots } from '../src/sim/requests';
import { recompute } from '../src/sim/sim';
import { makeShip } from '../src/sim/ships';
import { bringTo, takerOf } from '../src/sim/sites';
import { cartSpot } from '../src/sim/trade';
import { activeFish, fishNear, type Fish } from '../src/sim/water';
import { keyTechs, learn, startResearch } from '../src/sim/research';
import { deserialize, serialize } from '../src/sim/save';
import { STROKE_TAPS } from '../src/sim/stroke';
import { putAway, tap } from './follower';
import { ask, askFor, catchUp, put } from './helpers';
import { buyablePlots, goalBlocker, goalMood, goalSite, goalTool, goalWaiting, guideStep, handStep, siteFor, type GuideContext, type GuideStep } from '../src/ui/guide';

const none: GuideContext = { tool: { type: 'none' }, selected: null };
const building = (kind: Parameters<typeof placeBuilding>[1]): GuideContext => ({ tool: { type: 'build', kind }, selected: null });

/** Places a piece near the town hall and lets the goals notice. */
function place(state: GameState, kind: Parameters<typeof placeBuilding>[1], dx: number, dy: number): Building {
  const b = placeBuilding(state, kind, TOWNHALL_X + dx, TOWNHALL_Y + dy);
  expect(b, `${kind} at ${dx},${dy}`).not.toBeNull();
  checkQuests(state);
  return b!;
}

/** The same on the free ground nearest to there. */
function placeBy(state: GameState, kind: Parameters<typeof placeBuilding>[1], dx: number, dy: number): Building {
  for (let r = 0; r < 12; r++) for (let y = dy - r; y <= dy + r; y++) for (let x = dx - r; x <= dx + r; x++) {
    if (placementError(state, kind, TOWNHALL_X + x, TOWNHALL_Y + y) === null) return place(state, kind, x, y);
  }
  throw new Error(`no room for ${kind}`);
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

describe('a resource that nothing makes', () => {
  it('names what to build for it, or what will make it and when that opens', () => {
    const state = newGame(7);
    state.level = 3;
    expect(firstMaker(state, 'wood')).toBe('woodcutter_lodge');
    expect(laterMaker(state, 'wood')).toBeNull();
    expect(firstMaker(state, 'stone')).toBeNull();
    expect(laterMaker(state, 'stone')).toEqual({ kind: 'stonecutter_yard', era: 1 });
    state.era = 1;
    state.level = 1;
    expect(laterMaker(state, 'stone')).toEqual({ kind: 'stonecutter_yard', level: BUILDINGS.stonecutter_yard.level });
    put(state, 'stonecutter_yard');
    expect(laterMaker(state, 'stone')).toBeNull();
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

  it('points at the wishes, whatever tier the hall is', () => {
    const state = newGame(7);
    state.level = 10;
    state.coins = 100_000;
    state.quest = QUESTS.findIndex((q) => q.id === 'order1');
    ask(state, 'wood', 2);
    state.wood = 5;
    const hall = townHall(state)!;
    for (const era of ERAS) {
      hall.kind = era.hall;
      state.rev++;
      expect(guideStep(state, none), era.hall).toEqual({ kind: 'tool', tool: 'orders', text: 'Tap for wishes' });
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

  it('leads who saves for the first hall to no new home, but for the beds that hall needs', () => {
    const { state } = waiting();
    // Every bed is taken, there is plenty of food, and there are coins for a cottage.
    Object.assign(state, { level: 4, food: state.storage * 0.8, requests: { ...state.requests, slots: [] } });
    const home = state.buildings.find((b) => b.kind === 'cottage')!;
    Object.assign(home, { residents: 4, happiness: 90, needs: { food: 1, water: 1, jobs: 1, market: 1, beauty: 1 } });
    // All the fields a hamlet may have, growing.
    state.coins = 4000;
    for (let i = 1; i < buildLimit('field', 0)!; i++) plantCrop(state, placeBy(state, 'field', -4, 7).id, 'wheat');
    state.coins = 300;
    const { population, homes } = ERAS[1]!.needs;
    const step = (id: string, beds: number) => {
      state.quest = QUESTS.findIndex((q) => q.id === id);
      state.goalUp = -1;
      state.housing = state.population = beds;
      expect(currentQuest(state)!.quest.id).toBe(id);
      return handStep(state, none);
    };
    const more = { tool: 'build', building: 'cottage', text: 'Beds for the new hall' };
    const saving = [...QUESTS.filter((q) => q.saves === 1 && q.progress(state)[0] < q.progress(state)[1]).map((q) => q.id), 'village'];
    expect(saving.length).toBeGreaterThan(3);
    // The hall asks for so many homes, and for so many villagers in them.
    for (const id of saving) expect(step(id, population), id).toMatchObject(more);
    // All that the hall asks for is there, but for the villagers.
    catchUp(state);
    expect(buildingIndex(state).homes.length).toBeGreaterThanOrEqual(homes);
    for (const b of buildingIndex(state).homes) Object.assign(b, { residents: 4, happiness: 90, needs: { food: 1, water: 1, jobs: 1, market: 1, beauty: 1 } });
    Object.assign(state, { coins: 300, food: state.storage * 0.8 });
    for (const id of saving) {
      expect(step(id, population - 4), id).toMatchObject(more);
      expect(JSON.stringify(step(id, population)), id).not.toContain('cottage');
    }
    // With any other goal another family is welcome.
    expect(step('pop32', population)).toMatchObject({ ...more, text: 'Tap Build' });
  });

  it('gathers, sows, grants a wish and lays out another field, in that order', () => {
    const { state, field } = waiting();
    expect(handStep(state, none)).toEqual({ kind: 'tool', tool: 'build', building: 'field', text: 'Tap Build' });
    const second = place(state, 'field', -4, 7);
    // The one empty field: over the field itself, whatever is in hand, and then a seed.
    for (const ctx of [none, building('field')]) expect(handStep(state, ctx)).toEqual({ kind: 'tile', id: second.id, text: 'Tap the field' });
    expect(handStep(state, { tool: { type: 'none' }, selected: second })).toMatchObject({ kind: 'panel', act: 'plant' });
    expect(handStep(state, { tool: { type: 'seed', crop: 'wheat' }, selected: null })).toMatchObject({ kind: 'tile', id: second.id });
    state.time += CROPS.wheat.growTime + 1;
    expect(handStep(state, none)).toMatchObject({ kind: 'tile', id: field.id, text: 'Tap to harvest' });
    // Both growing, few villagers: enough fields. A wish that can be granted, once the player knows what wishes are.
    plantCrop(state, second.id, 'wheat');
    state.byId.get(field.id)!.crop!.plantedAt = state.time;
    expect(handStep(state, none)).toBeNull();
    ask(state, 'food', 2);
    expect(handStep(state, none)).toMatchObject({ kind: 'tool', tool: 'orders' });
    expect(handStep(state, { ...none, sheet: 'orders' })).toEqual({ kind: 'sheet', act: 'fill', order: state.requests.slots[0]!.request!.id, text: 'Give it' });
  });

  it('keeps the wood for the building the goal asks for', () => {
    const { state } = waiting();
    for (const b of state.buildings) if (b.kind === 'field') b.crop ??= { kind: 'wheat', plantedAt: state.time };
    state.stats.filled = 1;
    state.coins = 0;
    state.quest = QUESTS.findIndex((q) => q.id === 'barn');
    ask(state, 'wood', 5);
    state.wood = BUILDINGS.barn.wood! + 4;
    expect(handStep(state, none)).not.toMatchObject({ tool: 'orders' });
    state.wood++;
    expect(handStep(state, none)).toMatchObject({ kind: 'tool', tool: 'orders' });
  });

  it('keeps something to eat: wheat before slow crops, and no wish that would empty the store', () => {
    const { state } = waiting();
    place(state, 'field', -4, 7);
    state.level = 3;
    state.population = 3;
    state.food = 15;
    state.stats.filled = 1;
    ask(state, 'food', 20);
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

  it('leaves room in the store for the goal’s potatoes, and for three fields of the lesson, before it takes a small harvest', () => {
    const { state, field } = waiting();
    for (let i = 0; i < 2; i++) plantCrop(state, placeBy(state, 'field', -4, 7).id, 'wheat');
    const [potatoes] = state.buildings.filter((b) => b.crop && b !== field);
    Object.assign(state, { level: 3, quest: QUESTS.findIndex((q) => q.id === 'harvest_season'), goalUp: -1, coins: 0, requests: { ...state.requests, slots: [] } });
    for (const b of state.buildings) if (b.crop) b.crop = { kind: 'wheat', plantedAt: b === field ? -1e6 : state.time };
    potatoes!.crop = { kind: 'potato', plantedAt: state.time };
    const room = (free: number) => { state.food = state.storage - free; return handStep(state, none); };
    const { wheat, potato } = CROPS;
    expect(currentQuest(state)!.quest.id).toBe('harvest_season');
    // Growing or ripe, their room stays free; with more of it the wheat goes in.
    expect(room(wheat.food + potato.food)).toMatchObject({ kind: 'tile', id: field.id });
    // It says why it leaves the ripe wheat; when there is no room for that either, there is nothing to say.
    const why = { kind: 'tile', id: potatoes!.id, text: 'Keep room for the potatoes' };
    expect(room(wheat.food + potato.food - 1)).toMatchObject(why);
    expect(room(wheat.food - 1)).not.toMatchObject({ text: why.text });
    potatoes!.crop.plantedAt = -1e6;
    expect(room(potato.food - 1)).toMatchObject(why);
    expect(room(potato.food)).toMatchObject({ kind: 'tile', id: potatoes!.id });
    // Another goal, and the lesson is not due: whatever fits goes in.
    potatoes!.crop = { kind: 'wheat', plantedAt: state.time };
    state.quest = QUESTS.findIndex((q) => q.id === 'pop8');
    expect(room(potato.food)).toMatchObject({ kind: 'tile', id: field.id });
    // Due: room for three of the row.
    state.fieldTaps = STROKE_TAPS;
    for (const b of state.buildings) if (b.crop) b.crop.plantedAt = -1e6;
    expect(room(4 * wheat.food - 1)).toBeNull();
    expect(room(4 * wheat.food)).toMatchObject({ kind: 'tile', id: field.id });
    // But not for long.
    state.time += 15;
    for (const b of state.buildings) if (b.crop) b.crop.plantedAt = -1e6;
    expect(room(4 * wheat.food - 1)).toMatchObject({ kind: 'tile', id: field.id });
  });

  it('takes no ripe field for a wish while the goal’s eggs need the room', () => {
    const { state, field } = waiting();
    Object.assign(state, { level: 4, coins: 5000 });
    const coop = placeBy(state, 'coop', 0, 4);
    // Nowhere else to take the food of a full store.
    Object.assign(state, { quest: QUESTS.findIndex((q) => q.id === 'collect5'), goalUp: -1, coins: 0, landmarks: { hollow_tree: 3, whale_bones: 3 } });
    state.stats.collected = 4;
    field.crop!.plantedAt = -1e6;
    askFor(state, 'harvest', state.buildings.find((b) => b.kind === 'cottage')!, 0, 3);
    const eggs = BUILDINGS.coop.produce!.amount;
    expect(currentQuest(state)!.quest.id).toBe('collect5');
    state.food = state.storage - eggs - CROPS.wheat.food;
    expect(handStep(state, none)).toMatchObject({ kind: 'tile', id: field.id });
    state.food++;
    expect(handStep(state, none)).toMatchObject({ kind: 'tile', id: coop.id, text: 'Keep room for the eggs' });
  });

  it('does not go from Build to a ripe field and back while the food swings round five minutes of it', () => {
    const { state, field } = waiting();
    field.crop!.plantedAt = -1e6;
    const home = state.buildings.find((b) => b.kind === 'cottage')!;
    Object.assign(home, { residents: 3, happiness: 60, needs: { food: 1, water: 1, jobs: 1, market: 1, beauty: 0 } });
    Object.assign(state, { level: 4, population: 3, housing: 4, happiness: 60, coins: 1000, food: 30 });
    expect(handStep(state, none)).toMatchObject({ kind: 'tool', tool: 'build', building: 'flowerbed' });
    state.food = 29;
    expect(handStep(state, none)).toMatchObject({ kind: 'tile', id: field.id });
    expect(handStep(state, building('flowerbed'))).toMatchObject({ kind: 'place', building: 'flowerbed' });
    state.food = 14;
    expect(handStep(state, building('flowerbed'))).toMatchObject({ kind: 'tile', id: field.id });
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

describe('the hand leads to the end of what can be done', () => {
  /** Follows the hand for at most `taps` taps, until `done`. Returns what it pointed at. */
  function lead(state: GameState, ctx: GuideContext, done: () => boolean, taps = 8): string[] {
    const seen: string[] = [];
    while (!done()) {
      const step = handStep(state, ctx);
      expect(step, `silent after ${seen.join(', ')}`).not.toBeNull();
      expect(seen.length, seen.join(', ')).toBeLessThan(taps);
      seen.push('building' in step! ? `${step.kind} ${step.building}` : step!.text);
      tap({ state, ctx }, step!);
    }
    return seen;
  }

  /** A village with a home, whose goal is out of reach for now. */
  function village(): { state: GameState; home: Building } {
    const state = newGame(7);
    const home = place(state, 'cottage', 5, 0);
    place(state, 'well', 5, 3);
    state.owned.fill(1);
    state.level = 4;
    // Saving for the market, with one field that grows.
    state.quest = QUESTS.findIndex((q) => q.id === 'market');
    state.coins = BUILDINGS.market.cost - 1;
    plantCrop(state, place(state, 'field', -4, 4).id, 'wheat');
    for (const slot of state.requests.slots) slot.readyAt = Infinity;
    recompute(state);
    return { state, home };
  }

  function placeJetty(state: GameState): void {
    const step = handStep(state, building('jetty')) ?? null;
    const at = step?.kind === 'place' ? siteFor(state, step) : null;
    if (at) placeBuilding(state, 'jetty', at.x, at.y);
  }

  it('points at a fish that can be caught, for a goal and for a wish, and builds a jetty first', () => {
    for (const wished of [false, true]) {
      const { state, home } = village();
      state.quest = QUESTS.findIndex((q) => q.id === (wished ? 'market' : 'fish1'));
      state.era = wished ? 1 : 0;
      if (wished) askFor(state, 'fish', home);
      const ctx: GuideContext = { tool: { type: 'none' }, selected: null };
      expect(lead(state, ctx, () => state.buildings.some((b) => b.kind === 'jetty'))).toEqual(['tool jetty', 'place jetty']);
      ctx.tool = { type: 'none' };
      const fish: Fish[] = [];
      // Fish come and go: silent only while none is within reach.
      let shown = 0;
      for (; shown < 3 && state.time < 900; state.time += 5) {
        const step = handStep(state, ctx);
        if (step?.kind !== 'fish') {
          const jetty = state.buildings.find((b) => b.kind === 'jetty')!;
          for (const f of fish.slice(0, activeFish(state, fish))) expect(Math.hypot(f.x - jetty.x, f.y - jetty.y)).toBeGreaterThan(2);
          continue;
        }
        expect(step.text).toBe('Tap the fish');
        expect(fishNear(state, step.at[0]!.x, step.at[0]!.y, 0.6)).not.toBeNull();
        shown++;
      }
      expect(shown).toBe(3);
      tap({ state, ctx }, handStep(state, ctx)!);
      expect(state.waterside.caught).toBe(1);
    }
  });

  it('finds a place for the well by a home that is built in, and goes on to what else helps when there is none', () => {
    const { state, home } = village();
    const well = state.buildings.find((b) => b.kind === 'well')!;
    expect(removeBuilding(state, well.id)).not.toBeNull();
    Object.assign(home, { residents: 0, happiness: 45, needs: { food: 1, water: 0, jobs: 1, market: 0, beauty: 0.4 } });
    // Fences on every second tile: no spot near the home has a free ring round it.
    const reach = BUILDINGS.well.waterRadius! + 2;
    state.coins = 100_000;
    for (let y = home.y - reach; y <= home.y + reach; y++) for (let x = home.x - reach; x <= home.x + reach; x++) if ((x + y) % 2) placeBuilding(state, 'fence', x, y);
    state.coins = BUILDINGS.market.cost - 1;
    const ctx: GuideContext = { tool: { type: 'none' }, selected: null };
    lead(state, ctx, () => state.buildings.some((b) => b.kind === 'well'));
    const near = state.buildings.find((b) => b.kind === 'well')!;
    expect(Math.hypot(near.x + 0.5 - home.x - 1, near.y + 0.5 - home.y - 1)).toBeLessThanOrEqual(BUILDINGS.well.waterRadius!);
    // No ground at all: never "Pick the Well" and then nothing.
    expect(removeBuilding(state, near.id)).not.toBeNull();
    state.coins = 100_000;
    for (let y = home.y - reach; y <= home.y + reach; y++) for (let x = home.x - reach; x <= home.x + reach; x++) placeBuilding(state, 'fence', x, y);
    state.coins = BUILDINGS.market.cost - 1;
    for (const c of [none, building('well'), building('cottage')]) expect(JSON.stringify(handStep(state, c)), JSON.stringify(c.tool)).not.toContain('"well"');
  });

  it.each([0, 1, 3, 5])('brings an empty home what it lacks before the harvest, while the hall of age %i waits only for villagers', (era) => {
    const { state, home } = village();
    expect(removeBuilding(state, state.buildings.find((b) => b.kind === 'well')!.id)).not.toBeNull();
    townHall(state)!.kind = ERAS[era]!.hall;
    state.rev++;
    recompute(state);
    catchUp(state);
    state.rev++;
    const { population } = ERAS[era + 1]!.needs;
    const full = { happiness: 90, needs: { food: 1, water: 1, jobs: 1, market: 1, beauty: 1 } };
    for (const b of buildingIndex(state).homes) Object.assign(b, full, { residents: BUILDINGS[b.kind].housing });
    const lacks = { residents: 0, happiness: 45, needs: { food: 1, water: 0, jobs: 1, market: 0, beauty: 0 } };
    Object.assign(home, lacks);
    Object.assign(state, { population: population - 1, food: population * 20, storage: population * 40, happiness: 90, coins: 1e6, wood: 1e4, stone: 1e4, level: 30, quest: QUESTS.findIndex((q) => q.era === era + 1), goalUp: -1 });
    expect(currentQuest(state)!.quest.era).toBe(era + 1);
    expect(eraNeeds(state, era + 1).filter((need) => !need.met).map((need) => need.kind)).toEqual(['population']);
    const field = state.buildings.find((b) => b.crop)!;
    field.crop!.plantedAt = -1e6;
    const ctx: GuideContext = { tool: { type: 'none' }, selected: null };
    expect(handStep(state, ctx)).toMatchObject({ kind: 'tool', tool: 'build', building: 'well', text: 'Water for the empty home' });
    // Food for five minutes comes first. But the well, once begun, is not dropped when the villagers have a bite: only when half of that is gone.
    state.food = state.population * 10 - 1;
    expect(handStep(state, ctx)).toMatchObject({ kind: 'tile', id: field.id });
    ctx.tool = { type: 'build', kind: 'well' };
    expect(handStep(state, ctx)).toMatchObject({ kind: 'place', building: 'well' });
    state.food = state.population * 5 - 1;
    expect(handStep(state, ctx)).toMatchObject({ kind: 'tile', id: field.id });
    putAway(ctx);
    state.food = population * 20;
    const wells = buildingIndex(state).wells.length;
    lead(state, ctx, () => buildingIndex(state).wells.length > wells);
    const well = buildingIndex(state).wells.at(-1)!;
    expect(Math.hypot(well.x + 0.5 - home.x - 1, well.y + 0.5 - home.y - 1)).toBeLessThanOrEqual(BUILDINGS.well.waterRadius!);
    // Now somebody will move in: nothing more is bought for that home.
    recompute(state);
    expect(home.needs.water).toBe(1);
    putAway(ctx);
    expect(JSON.stringify(handStep(state, ctx))).not.toContain('empty home');
  });

  it('leads to the end of a wish for a bench, a tree, flowers, a lamp or a path that costs little, in every era', () => {
    for (const era of [0, 1]) {
      for (const [kind, what] of [['seat', 'bench'], ['tree', 'tree_oak'], ['flowers', 'flowerbed'], ['light', 'lantern_post'], ['path', 'road']] as const) {
        const { state, home } = village();
        state.era = era;
        const id = askFor(state, kind, home);
        const wish = requestsOf(state).find((w) => w.id === id)!;
        expect(wish.have).toBe(0);
        const seen = lead(state, { tool: { type: 'none' }, selected: null }, () => (requestsOf(state).find((w) => w.id === id)?.have ?? 1) >= 1);
        expect(seen, kind).toContain(`place ${what}`);
      }
    }
  });

  it('asks for one better cottage, not for a second while the first is being improved', () => {
    const { state, home } = village();
    place(state, 'cottage', -6, 0);
    state.quest = QUESTS.findIndex((q) => q.id === 'home2');
    Object.assign(state, { coins: 5000, wood: 100, stone: 100, level: 10, era: 1 });
    const step = guideStep(state, none);
    expect(step).toMatchObject({ kind: 'tile', text: 'Improve the Cottage' });
    expect(upgradeBuilding(state, home.id)).not.toBeNull();
    expect(guideStep(state, none)).toBeNull();
  });

  it('has a first step for every goal of every age that a rich village can work on', () => {
    // These wait for somebody to come, for a dry night, or for whatever else the player does.
    const waits = ['merchant', 'caravan1', 'caravans12', 'lanterns', 'orders10', 'star_wishes', 'star_level30', 'star_level50', 'collect5', 'order1'];
    const silent: string[] = [];
    let tried = 0;
    let era = 0;
    for (const [i, quest] of QUESTS.entries()) {
      if (quest.era !== undefined) era = quest.era;
      const { state } = village();
      townHall(state)!.kind = ERAS[quest.era === undefined ? era : era - 1]!.hall;
      state.rev++;
      refreshCapacity(state);
      state.level = 60;
      Object.assign(state, { coins: 1e7, food: 100, wood: 1e5, stone: 1e5, population: 4, happiness: 90 });
      // The valley is the village's, the outer land is not.
      state.owned.fill(0);
      state.owned[plotIndex(4, 4)] = 1;
      for (const b of state.buildings) if (b.kind === 'cottage') Object.assign(b, { residents: 4, happiness: 95, needs: { food: 1, water: 1, jobs: 1, market: 1, beauty: 0 } });
      state.quest = state.goalUp = i;
      const now = currentQuest(state);
      if (now?.quest !== quest || now.current >= now.target || quest.waits?.(state) || waits.includes(quest.id)) continue;
      if (quest.id.startsWith('fish') || quest.id === 'star_fish') placeJetty(state);
      tried++;
      let step = guideStep(state, none);
      for (let t = 0; !step && t < 300; t += 10) {
        state.time += 10;
        step = guideStep(state, none);
      }
      if (!step) silent.push(`${quest.id}: ${goalWaiting(state)}`);
    }
    expect(silent).toEqual([]);
    expect(tried).toBeGreaterThan(QUESTS.length * 0.6);
  });

  it('leads on to land by the road when the land in the west has no place for the caravan stop', () => {
    const { state } = village();
    townHall(state)!.kind = ERAS[3]!.hall;
    state.rev++;
    refreshCapacity(state);
    Object.assign(state, { coins: 1e6, wood: 1e4, stone: 1e4, level: 20 });
    // Only a corner of the west, far from the old road.
    const corner = Array.from({ length: PLOT_COUNT }, (_, plot) => plot).filter((plot) => { const r = plotRect(plot); return r.x === 0 && regionAt(0, r.y + 6) === 'road'; }).at(-1)!;
    expect(plotRect(corner).y).toBeGreaterThan(ROAD_Y + 6);
    state.owned.fill(0);
    state.owned[plotIndex(4, 4)] = 1;
    state.owned[corner] = 1;
    state.quest = state.goalUp = QUESTS.findIndex((q) => q.id === 'caravan');
    // It asks for land until there is some by the road, and then builds there.
    let bought = 0;
    for (let ask = guideStep(state, none); ask?.kind === 'plot'; ask = guideStep(state, none)) {
      state.owned[ask.plots[0]!] = 1;
      expect(++bought).toBeLessThan(40);
    }
    expect(bought).toBeGreaterThan(0);
    const step = guideStep(state, { ...none, tool: { type: 'build', kind: 'caravan_stop' } });
    expect(step).toMatchObject({ kind: 'place', building: 'caravan_stop' });
    const site = siteFor(state, step as Extract<GuideStep, { kind: 'place' }>)!;
    expect(placementError(state, 'caravan_stop', site.x, site.y)).toBeNull();
  });

  it('leads to a better home when every bed is taken and no more homes can be built', () => {
    const { state, home } = village();
    townHall(state)!.kind = ERAS[1]!.hall;
    state.rev++;
    refreshCapacity(state);
    Object.assign(state, { coins: 100_000, food: 500, wood: 100, stone: 100, level: 10, housing: 4, population: 4 });
    state.quest = state.goalUp = QUESTS.findIndex((q) => q.id === 'pop32');
    expect(guideStep(state, none)).toMatchObject({ kind: 'tool', building: 'cottage' });
    // As many homes as the age allows.
    const more = buildLimit('cottage', 1)! - 1;
    for (let i = 0; i < more; i++) put(state, 'cottage');
    refreshCapacity(state);
    state.housing = 4;
    expect(guideStep(state, none)).toMatchObject({ kind: 'tile', text: 'A better home has room' });
    expect(guideStep(state, { tool: { type: 'none' }, selected: home })).toMatchObject({ kind: 'panel', act: 'upgrade' });
  });

  it('puts the market where it reaches the homes, by one whose villager wishes for it', () => {
    const { state } = village();
    state.coins = BUILDINGS.market.cost;
    state.coins = 5000;
    const far = placeBy(state, 'cottage', -10, 6);
    const reach = BUILDINGS.market.marketRadius!;
    const site = (): { x: number; y: number } => {
      const step = handStep(state, building('market'));
      expect(step).toMatchObject({ kind: 'place', building: 'market', reach });
      return siteFor(state, step as Extract<GuideStep, { kind: 'place' }>)!;
    };
    const away = (at: { x: number; y: number }, b: Building): number => Math.hypot(at.x + BUILDINGS.market.w / 2 - b.x - 1, at.y + BUILDINGS.market.h / 2 - b.y - 1);
    askFor(state, 'shops', far);
    expect(away(site(), far)).toBeLessThanOrEqual(reach);
    state.requests.slots[0]!.request = null;
    // In the middle of three homes.
    placeBy(state, 'cottage', -10, 10);
    expect(away(site(), far)).toBeLessThanOrEqual(reach);
  });

  it('leads the player who asked to moving the market nearer when no more of them may be built', () => {
    const { state, home } = village();
    expect(removeBuilding(state, state.buildings.find((b) => b.kind === 'well')!.id)).not.toBeNull();
    state.coins = 5000;
    const market = placeBy(state, 'market', -10, 6);
    const id = askFor(state, 'shops', home);
    expect(wishHelp(state, id)).toEqual({ building: market });
    expect(handStep(state, { ...none, wish: id })).toMatchObject({ kind: 'tile', id: market.id });
    expect(handStep(state, { tool: { type: 'none' }, selected: market, wish: id })).toMatchObject({ kind: 'panel', act: 'move', text: 'Move it nearer' });
    // Nobody is sent there who did not ask.
    expect(handStep(state, none)).not.toMatchObject({ id: market.id });
  });

  it('keeps the coins for a plot of land that is the goal, and says what it costs', () => {
    const { state } = village();
    state.quest = state.goalUp = QUESTS.findIndex((q) => q.id === 'land1');
    state.owned.fill(0);
    state.owned[plotIndex(4, 4)] = 1;
    Object.assign(state, { level: 3, coins: landPrice(state) - 1, population: 4, housing: 4 });
    expect(handStep(state, none)).not.toMatchObject({ tool: 'build' });
    expect(goalWaiting(state)).toBe(`🪧 A plot of wild land costs ${landPrice(state)} 🪙. Save up for it.`);
    state.coins++;
    expect(handStep(state, none)).toMatchObject({ kind: 'plot' });
    expect(goalWaiting(state)).toBe(`🪧 Tap the wild land beside your village: ${landPrice(state)} 🪙.`);
    state.level = 1;
    expect(goalWaiting(state)).toContain('opens at level');
  });

  it('leaves the next room in a full store to the pen the goal waits for', () => {
    const { state } = village();
    state.coins = 5000;
    const coop = placeBy(state, 'coop', 0, 4);
    state.quest = state.goalUp = QUESTS.findIndex((q) => q.id === 'collect5');
    state.stats.collected = 4;
    state.time += 3600;
    // Room for a harvest, but not for the eggs.
    state.food = state.storage - 20;
    recompute(state);
    expect(waitsForRoom(state, coop)).toBe(true);
    expect(handStep(state, none)).not.toMatchObject({ text: 'Tap to harvest' });
    state.food = 0;
    for (const b of state.buildings) b.crop = null;
    expect(handStep(state, none)).toMatchObject({ kind: 'tile', id: coop.id });
  });

  it('ends with a seed what it began with a tap on the field, also when the store has just become full', () => {
    const { state } = village();
    const field = place(state, 'field', -4, 7);
    state.stats.planted = 1;
    expect(handStep(state, none)).toEqual({ kind: 'tile', id: field.id, text: 'Tap the field' });
    state.food = state.storage;
    expect(handStep(state, none)).not.toMatchObject({ text: 'Tap the field' });
    expect(handStep(state, { tool: { type: 'none' }, selected: field })).toMatchObject({ kind: 'panel', act: 'plant' });
  });

  it('stays with the wish the player asked to be shown, before the goal and other wishes', () => {
    const { state, home } = village();
    state.coins = BUILDINGS.market.cost;
    expect(handStep(state, none)).toMatchObject({ building: 'market' });
    askFor(state, 'flowers', home);
    const id = askFor(state, 'seat', home, 1);
    // With "Show me" the tool is in hand at once: the hand goes on to the place, not to the close button.
    const step = handStep(state, { ...building('bench'), wish: id });
    expect(step).toMatchObject({ kind: 'place', building: 'bench', near: { x: home.x + 1, y: home.y + 1 }, reach: REQUEST_NEAR });
    expect(handStep(state, { ...none, wish: id })).toMatchObject({ kind: 'tool', building: 'bench' });
  });

  it('marks the home of a wish and the tiles where it counts', () => {
    const { state, home } = village();
    expect(wishSpots(state, 'bench')).toBeNull();
    const second = place(state, 'cottage', -6, 0);
    askFor(state, 'seat', home);
    const id = askFor(state, 'seat', second, 1);
    askFor(state, 'path', home, 2);
    expect(wishSpots(state, 'cottage')).toBeNull();
    expect(wishSpots(state, 'bench')!.home).toBe(home);
    const { home: asked, tiles } = wishSpots(state, 'bench', id)!;
    expect(asked).toBe(second);
    expect(tiles.length).toBeGreaterThan(20);
    for (const at of [tiles[0]!, tiles.at(-1)!]) {
      expect(placeBuilding(state, 'bench', at % MAP_W, Math.floor(at / MAP_W))).not.toBeNull();
      expect(requestsOf(state).find((w) => w.id === id)!.have).toBeGreaterThan(0);
      state.requests.slots[1]!.request!.from++;
    }
    // A path counts only where it touches the house.
    for (const at of wishSpots(state, 'road')!.tiles) {
      const dx = Math.max(home.x - (at % MAP_W), (at % MAP_W) - home.x - 1, 0);
      const dy = Math.max(home.y - Math.floor(at / MAP_W), Math.floor(at / MAP_W) - home.y - 1, 0);
      expect(dx + dy).toBe(1);
    }
  });

  it('clears a tree for the wood the goal is short of, by the button of its label', () => {
    const { state } = village();
    state.quest = QUESTS.findIndex((q) => q.id === 'barn');
    state.level = BUILDINGS.barn.level;
    state.coins = BUILDINGS.barn.cost;
    state.wood = BUILDINGS.barn.wood! - 2;
    for (const b of state.buildings) if (b.kind === 'cottage') Object.assign(b, { residents: 4, happiness: 95, needs: { food: 1, water: 1, jobs: 1, market: 1, beauty: 1 } });
    const ctx: GuideContext = { tool: { type: 'none' }, selected: null };
    expect(lead(state, ctx, () => state.wood >= BUILDINGS.barn.wood!, 6)).toEqual(['A tree gives wood', 'Tap Clear']);
    expect(handStep(state, ctx)).toMatchObject({ kind: 'tool', building: 'barn' });
  });
});

describe('the guide for trading, land and the merchant', () => {
  /** A village at `goal`, rich and at level 8, where nobody wishes for anything. */
  function at(goal: string): GameState {
    const state = newGame(7);
    state.level = 8;
    state.coins = 100_000;
    state.quest = state.goalUp = QUESTS.findIndex((q) => q.id === goal);
    for (const slot of state.requests.slots) slot.readyAt = Infinity;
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

  it('leads from a wish for food to sowing, harvesting and giving it', () => {
    const state = at('orders10');
    state.food = 0;
    ask(state, 'food', 30);
    const field = place(state, 'field', -4, 4);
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
    expect(guideStep(state, none)).toMatchObject({ kind: 'tile', id: field.id, text: 'Harvest for a wish' });
    state.food = 30;
    // Now it can be given: the wishes, then Give on the one.
    expect(guideStep(state, none)).toEqual({ kind: 'tool', tool: 'orders', text: 'Tap for wishes' });
    expect(goalTool(state)).toBeNull();
    expect(guideStep(state, { ...none, sheet: 'orders' })).toMatchObject({ kind: 'sheet', act: 'fill', text: 'Give it' });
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
    ask(state, 'food', 30);
    expect(state.buildings.some((b) => b.kind === 'field')).toBe(false);
    expect(guideStep(state, none)).toMatchObject({ kind: 'tool', tool: 'build' });
    expect(guideStep(state, building('field'))).toMatchObject({ kind: 'place', building: 'field' });
  });

  it('builds beside the home of the villager who wishes for something near it', () => {
    const state = at('order1');
    const home = place(state, 'cottage', 8, 6);
    ask(state, 'wood', 5);
    Object.assign(state.requests.slots[0]!.request!, { kind: 'seat', what: null, need: 1, home: home.id });
    const step = guideStep(state, building('bench'));
    expect(step).toMatchObject({ kind: 'place', near: { x: home.x + 1, y: home.y + 1 } });
  });

  it('points at the merchant\'s wagon while he is here, then at his swap', () => {
    const state = at('merchant');
    expect(guideStep(state, none)).toBeNull();
    state.merchant = { nextAt: state.time + 9999, leavesAt: state.time + 600, deal: { take: 'wood', takes: 10, give: 'food', gives: 48 }, dealsLeft: 3 };
    const spot = cartSpot(state)!;
    // Too little of what he takes: nothing to tap in his strip, so no way there either.
    for (const ctx of [none, { ...none, sheet: 'merchant' as const }]) expect(guideStep(state, ctx)).toBeNull();
    state.wood = 10;
    expect(guideStep(state, none)).toEqual({ kind: 'wagon', x: spot.x + 1, y: spot.y + 0.5, text: 'Tap the wagon' });
    expect(guideStep(state, { ...none, sheet: 'merchant' })).toMatchObject({ kind: 'sheet', act: 'merchant-swap' });
  });

  it('shows nothing for map goals while a sheet covers the map', () => {
    const state = newGame(7);
    expect(guideStep(state, { ...none, sheet: 'happiness' })).toBeNull();
  });
});

describe('the guide for what the school teaches', () => {
  /** A rich village of an era, on a goal. */
  function onGoal(id: string, era: number): GameState {
    const state = newGame(7);
    state.level = 10;
    state.coins = 20000;
    townHall(state)!.kind = ERAS[era]!.hall;
    state.rev++;
    state.quest = QUESTS.findIndex((q) => q.id === id);
    return state;
  }

  it('leads to a school, to what it teaches, to a better school, and then to the use of it', () => {
    const state = onGoal('assign', 1);
    expect(guideStep(state, none)).toMatchObject({ kind: 'tool', building: 'school' });
    const school = place(state, 'school', -8, 0);
    refreshCapacity(state);
    // The plough comes first in its line, and a hamlet's school does not teach it.
    expect(guideStep(state, none)).toBeNull();
    expect(goalWaiting(state)).toContain('level 2 school');
    state.food = state.wood = 500;
    expect(guideStep(state, none)).toMatchObject({ kind: 'tile', id: school.id });
    expect(guideStep(state, { ...none, selected: school })).toMatchObject({ kind: 'panel', act: 'upgrade' });
    school.kind = 'school_2';
    expect(guideStep(state, { ...none, selected: school })).toMatchObject({ kind: 'panel', act: 'research' });
    expect(startResearch(state, 'plough')).toBe(true);
    // While the school teaches, the goals after it have their turn. With nothing else to do it says what it waits for.
    expect(currentQuest(state)!.quest.id).not.toBe('assign');
    const at = QUESTS.findIndex((q) => q.id === 'assign') + 1;
    state.goalsPaid.push(...QUESTS.slice(at, at + QUESTS.slice(at).findIndex((q) => q.tech)).map((q) => q.id));
    expect(currentQuest(state)!.quest.id).toBe('assign');
    expect(guideStep(state, { ...none, sheet: 'research' })).toBeNull();
    expect(guideStep(state, none)).toBeNull();
    expect(goalWaiting(state)).toContain('Plough');
  });

  it('points directly at the crop to keep once the seed drill is known', () => {
    const state = onGoal('assign', 1);
    state.wood = 50;
    learn(state, 'seed_drill');
    const field = place(state, 'field', 5, 0);
    state.coins = 10;
    expect(guideStep(state, none)).toMatchObject({ kind: 'tile', id: field.id });
    expect(guideStep(state, { ...none, selected: field })).toMatchObject({ kind: 'panel', act: 'assign', crop: 'wheat' });
    expect(goalWaiting(state)).toContain('Plant a crop');
  });
});

describe('the hand and a store that is nearly full', () => {
  /** An Electric City with nothing else to do for the hand: the goal waits, and nobody wishes for anything. */
  function city(): GameState {
    const state = newGame(7);
    state.owned.fill(1);
    state.level = 20;
    townHall(state)!.kind = ERAS[4]!.hall;
    state.rev++;
    state.landmarks = Object.fromEntries(LANDMARK_KINDS.map((kind) => [kind, LANDMARKS[kind].steps.length]));
    refreshCapacity(state);
    recompute(state);
    state.quest = QUESTS.length;
    for (const slot of state.requests.slots) slot.request = null;
    state.food = state.wood = state.stone = 0;
    return state;
  }

  it('leads to the place of a Great Work, to the work, and to the crate for what is full', () => {
    const state = city();
    expect(handStep(state, none)).toBeNull();
    state.food = limitOf(state, 'food') * 0.69;
    expect(handStep(state, none)).toBeNull();
    // After the first age a store need not be nearly full.
    state.food = limitOf(state, 'food') * 0.71;
    expect(handStep(state, none)).toMatchObject({ kind: 'tool', tool: 'build', building: 'tower_of_light' });
    expect(handStep(state, building('tower_of_light'))).toMatchObject({ kind: 'place', building: 'tower_of_light' });
    const at = handStep(state, building('tower_of_light')) as GuideStep & { kind: 'place' };
    const spot = siteFor(state, at)!;
    expect(placeBuilding(state, 'tower_of_light', spot.x, spot.y)).not.toBeNull();
    expect(handStep(state, none)).toMatchObject({ kind: 'landmark', text: 'Tap the Tower of Light' });
    const open = { ...none, sheet: 'landmark' };
    expect(handStep(state, open)).toEqual({ kind: 'sheet', act: 'bring', what: 'food', text: 'Tap to bring it' });
    expect(bringTo(state, 'tower_of_light', 'food')).toBeGreaterThan(0);
    // The store has room again: the hand rests.
    expect(handStep(state, open)).toBeNull();
    expect(handStep(state, none)).toBeNull();
    state.wood = limitOf(state, 'wood');
    expect(handStep(state, open)).toMatchObject({ act: 'bring', what: 'wood' });
  });

  it('leads to a ship that takes it before anything else, to the end', () => {
    const state = city();
    insertBuilding(state, 'tower_of_light', TOWNHALL_X + 8, TOWNHALL_Y + 8);
    state.food = limitOf(state, 'food') * 0.8;
    expect(handStep(state, none)).toMatchObject({ kind: 'landmark' });
    let ship = makeShip(state);
    while (ship?.what !== 'food') ship = makeShip(state);
    state.ships.slots[0]!.ship = ship;
    const ctx = { ...none };
    expect(handStep(state, ctx)).toMatchObject({ kind: 'tool', tool: 'orders' });
    tap({ state, ctx }, handStep(state, ctx)!);
    expect(handStep(state, ctx)).toMatchObject({ kind: 'sheet', act: 'tab', tab: 'ships' });
    tap({ state, ctx }, handStep(state, ctx)!);
    expect(handStep(state, ctx)).toMatchObject({ kind: 'sheet', act: 'ship', order: ship.id });
    // With the crates of the work open, those come first.
    expect(handStep(state, { ...none, sheet: 'landmark' })).toMatchObject({ act: 'bring', what: 'food' });
    const { food } = state;
    tap({ state, ctx }, handStep(state, ctx)!);
    expect(state.food).toBe(food - ship.need);
    // Food the villagers need stays.
    state.ships.slots[0]!.ship = { ...ship, id: ship.id + 1 };
    state.population = Math.ceil((state.food - ship.need) / 10) + 1;
    expect(handStep(state, none)).not.toMatchObject({ kind: 'tool', tool: 'orders' });
  });

  it('never brings away the wood the goal is saving for, nor food the villagers need', () => {
    const state = city();
    insertBuilding(state, 'tower_of_light', TOWNHALL_X + 8, TOWNHALL_Y + 8);
    // A building is the goal, coins are what it waits for, and its wood lies in a store that holds much.
    const goal = QUESTS.findIndex((q) => q.building && !q.waits && q.progress(state)[0] < q.progress(state)[1] && (defNow(state, q.building).wood ?? 0) > 0);
    expect(goal).toBeGreaterThan(-1);
    state.wood = limitOf(state, 'wood');
    expect(state.wood).toBeGreaterThan(0);
    expect(takerOf(state, 'wood')).toMatchObject({ kind: 'tower_of_light' });
    expect(handStep(state, none)).toMatchObject({ kind: 'landmark' });
    state.quest = goal;
    state.coins = 0;
    expect(currentQuest(state)?.quest).toBe(QUESTS[goal]);
    // The first step takes little: enough stays for the goal. The last would take all of three quarters of a store.
    expect(handStep(state, none)).toMatchObject({ kind: 'landmark' });
    state.works.tower_of_light = { step: 7, done: 0, brought: { food: 0, wood: 0, stone: 0 } };
    state.wood = limitOf(state, 'wood') * 0.75;
    expect(takerOf(state, 'wood')).toMatchObject({ kind: 'tower_of_light' });
    expect(handStep(state, none)?.kind).not.toBe('landmark');
    state.quest = QUESTS.length;
    expect(handStep(state, none)).toMatchObject({ kind: 'landmark' });
    // Food is for the villagers first: what stays after a trip is still enough by the hand's own measure.
    state.wood = 0;
    state.population = Math.floor(limitOf(state, 'food') / 20);
    state.food = limitOf(state, 'food') * 0.9;
    expect(handStep(state, none)).toMatchObject({ kind: 'landmark' });
    expect(bringTo(state, 'tower_of_light', 'food')).toBeGreaterThan(0);
    expect(state.food).toBeGreaterThanOrEqual(state.population * 10);
  });

  it('leaves the wood of the first age for the next building', () => {
    const state = newGame(7);
    state.quest = QUESTS.findIndex((q) => q.id === 'pop12');
    state.wood = limitOf(state, 'wood');
    expect(takerOf(state, 'wood')).toMatchObject({ kind: 'hollow_tree' });
    expect(handStep(state, none)?.kind).not.toBe('landmark');
  });
});

describe('the hand after the first age', () => {
  /** A village that is not hungry and short of what `goal` costs, with a home and nobody who wishes for anything. */
  function grown(goal: string, era = 1): { state: GameState; home: Building; ctx: GuideContext } {
    const state = newGame(7);
    state.owned.fill(1);
    Object.assign(state, { level: 12, coins: 200000, food: 300 });
    townHall(state)!.kind = ERAS[era]!.hall;
    state.rev++;
    const home = place(state, 'cottage', 5, 0);
    for (const slot of state.requests.slots) slot.readyAt = Infinity;
    state.quest = QUESTS.findIndex((q) => q.id === goal);
    state.wood = state.stone = 0;
    recompute(state);
    return { state, home, ctx: { tool: { type: 'none' }, selected: null } };
  }
  /** A building that stands there, whatever it costs. */
  function put(state: GameState, kind: BuildingKind, dx: number, dy: number): Building {
    const b = insertBuilding(state, kind, TOWNHALL_X + dx, TOWNHALL_Y + dy);
    refreshCapacity(state);
    recompute(state);
    return b;
  }

  /** Taps where the hand points until `done`, and says what it pointed at. */
  function lead(state: GameState, ctx: GuideContext, done: () => boolean, taps = 8): string[] {
    const seen: string[] = [];
    while (!done()) {
      const step = handStep(state, ctx);
      expect(step, `silent after ${seen.join(', ')}`).not.toBeNull();
      expect(seen.length, seen.join(', ')).toBeLessThan(taps);
      seen.push(step!.text);
      tap({ state, ctx }, step!);
    }
    return seen;
  }

  it('fetches the wood the goal is short of, keeps it from wishes, and gives what is over', () => {
    const { state } = grown('school');
    put(state, 'school', -8, 0);
    const lodge = put(state, 'woodcutter_lodge', -8, 5);
    const { wood } = improvementCost(state, 'school');
    expect(wood).toBeGreaterThan(0);
    lodge.batchStart = -1e6;
    expect(handStep(state, none)).toMatchObject({ kind: 'tile', id: lodge.id, text: 'Collect wood for your goal' });
    lodge.batchStart = state.time;
    const id = ask(state, 'wood', 5);
    state.wood = wood - 1;
    expect(handStep(state, none)).not.toMatchObject({ tool: 'orders' });
    // The one the player asked to be shown can be given all the same.
    expect(handStep(state, { ...none, wish: id })).toMatchObject({ tool: 'orders' });
    // Enough for the school: the goal first, then the wish.
    state.wood = wood + 5;
    expect(handStep(state, none)).toMatchObject({ text: 'Improve the School' });
    state.quest = QUESTS.findIndex((q) => q.id === 'caravan1');
    expect(handStep(state, none)).toMatchObject({ tool: 'orders' });
  });

  it('spends nothing the goal is saving for on a wish for a better building', () => {
    const { state, home } = grown('watermill', 2);
    home.kind = 'cottage_2';
    refreshCapacity(state);
    const { stone } = improvementCost(state, home.kind);
    expect(stone).toBeGreaterThan(0);
    askFor(state, 'my_home', home);
    state.stone = stone;
    expect(handStep(state, none)).toBeNull();
    state.quest = QUESTS.findIndex((q) => q.id === 'caravan1');
    expect(handStep(state, none)).toMatchObject({ kind: 'tile', id: home.id });
  });

  it('brings in food while the village is short of it, in every age', () => {
    for (let era = 1; era < ERAS.length; era++) {
      const { state } = grown('caravan1', era);
      const field = put(state, 'field', -4, 4);
      field.crop = { kind: 'wheat', plantedAt: -1e6 };
      state.population = 20;
      expect(handStep(state, none), ERAS[era]!.name).toBeNull();
      state.food = 20;
      expect(handStep(state, none), ERAS[era]!.name).toMatchObject({ kind: 'tile', id: field.id, text: 'Tap to harvest' });
    }
  });

  it('leads to a better field through the label of its crop, also when the store is full', () => {
    for (const plantedAt of [0, -1e6]) {
      const { state, ctx } = grown('ready_farm_1');
      // As many as the Town asks for, all but one of them better already.
      const field = put(state, 'field', -4, 4);
      for (let i = 0; i < 9; i++) put(state, 'field_2', 12 + 2 * (i % 3), 8 + 2 * Math.floor(i / 3));
      for (const b of state.buildings) if (b.kind.startsWith('field')) b.crop = { kind: 'wheat', plantedAt };
      put(state, 'coop_2', -12, 8);
      Object.assign(state, { food: state.storage, wood: 200, stone: 200 });
      expect(lead(state, ctx, () => !!field.improvement).slice(-3)).toEqual(['Improve the Field', 'Tap for more', 'Tap to improve']);
    }
  });

  it('goes on in the merchant’s strip for a wish to trade', () => {
    const { state, home, ctx } = grown('caravan1');
    state.wood = 10;
    state.merchant = { nextAt: state.time + 9999, leavesAt: state.time + 600, deal: { take: 'wood', takes: 10, give: 'food', gives: 48 }, dealsLeft: 3 };
    askFor(state, 'swap', home);
    expect(lead(state, ctx, () => state.stats.traded > 0)).toEqual(['Tap the wagon', 'Swap with him']);
  });

  it('fills the order of a caravan before it asks for a better stop, and gathers what the order wants', () => {
    const { state, ctx } = grown('ready_services_4', 4);
    const stop = insertBuilding(state, 'caravan_stop', TOWNHALL_X - 8, TOWNHALL_Y);
    refreshCapacity(state);
    Object.assign(state, { stone: 5000, wood: 5000, coins: 1e6 });
    // The only one that is behind.
    for (const b of [...state.buildings]) if (b !== stop && b.kind !== 'townhall_5' && b.id >= state.wildBelow) removeBuilding(state, b.id);
    state.caravan = { ...state.caravan, leavesAt: state.time + 9999, order: { id: 9001, want: 'food', count: 100, coins: 50, xp: 5 } };
    state.food = 300;
    const seen = lead(state, ctx, () => !!stop.improvement, 16).filter((t) => t !== 'Tap to close');
    expect(seen.slice(-4)).toEqual(['Tap the caravan', 'Fill the caravan', expect.stringMatching(/^Improve the /), 'Tap to improve']);
    expect(state.stats.caravans).toBe(1);
  });

  it('puts the key skills aside while the school teaches one, and comes back to them; no goal is lost or paid twice', () => {
    let { state } = grown('ready_research_5', 5);
    state.goalsPaid = QUESTS.slice(0, state.quest).map((q) => q.id);
    put(state, 'school_6', -8, 0);
    for (const slot of state.requests.slots) slot.readyAt = 1e9;
    for (const tech of TECH_ORDER) if (TECHS[tech].age < 6) learn(state, tech);
    Object.assign(state, { wood: 2000, stone: 2000, food: 2000, coins: 82000, xp: xpForLevel(state.level) });
    const up = (): string => {
      checkQuests(state);
      return currentQuest(state)!.quest.id;
    };
    const keys = keyTechs(5).filter((tech) => TECHS[tech].age === 6);
    const other = TECH_ORDER.find((tech) => TECHS[tech].age === 6 && !TECHS[tech].key && !TECHS[tech].after)!;
    expect(keys.length).toBeGreaterThan(1);
    expect(up()).toBe('ready_research_5');
    // Something else at the school does not count.
    expect(startResearch(state, other)).toBe(true);
    expect(up()).toBe('ready_research_5');
    learn(state, other);
    state.research = null;
    for (const [i, tech] of keys.entries()) {
      expect(handStep(state, none)).toMatchObject({ kind: 'tile', text: 'Tap the school' });
      expect(startResearch(state, tech)).toBe(true);
      expect(up()).toBe('ready_homes_5');
      // There is work for the coins.
      expect(guideStep(state, none), tech).not.toBeNull();
      state = deserialize(JSON.parse(JSON.stringify(serialize(state, 0))), true)!;
      expect(up()).toBe('ready_homes_5');
      learn(state, tech);
      state.research = null;
      if (i === keys.length - 1) break;
      expect(up()).toBe('ready_research_5');
      expect(state.goalsPaid).not.toContain('ready_research_5');
    }
    const { coins } = state;
    expect(up()).toBe('ready_homes_5');
    expect(state.coins).toBe(coins + QUESTS.find((q) => q.id === 'ready_research_5')!.reward);
    expect(up()).toBe('ready_homes_5');
    expect(state.goalsPaid.filter((id) => id === 'ready_research_5')).toHaveLength(1);
  });

  it('knows every goal that asks for villagers, land, skills, fish or caravans', () => {
    for (const [goal, era, text] of [['pop190', 4, 'Tap Build'], ['pop230', 5, 'Tap Build'], ['pop300', 6, 'Tap Build'], ['land24', 4, 'Tap the wild land'], ['land36', 5, 'Tap the wild land']] as const) {
      const { state } = grown(goal, era);
      if (goal.startsWith('land')) {
        const { owned } = newGame(7);
        state.owned.set(owned);
      }
      state.wood = state.stone = 2000;
      expect(guideStep(state, none), goal).toMatchObject({ text });
    }
    const { state } = grown('skills26', 4);
    for (const tech of TECH_ORDER.slice(0, 25)) learn(state, tech);
    const school = put(state, 'school', -8, 0);
    Object.assign(state, { wood: 5000, stone: 5000, food: 5000 });
    // The next skills ask for a better school than this one.
    expect(guideStep(state, none)).toMatchObject({ kind: 'tile', id: school.id, text: 'Improve the school' });
    const fisher = grown('fishbook8', 4).state;
    for (const fish of FISH_ORDER.slice(0, 7)) fisher.waterside.book[fish] = 1;
    fisher.wood = fisher.stone = 2000;
    expect(guideStep(fisher, none)).toMatchObject({ building: 'jetty' });
    const trader = grown('caravans12', 4).state;
    trader.stats.caravans = 11;
    const stop = put(trader, 'caravan_stop', -8, 0);
    trader.caravan = { ...trader.caravan, leavesAt: trader.time + 9999, order: { id: 9001, want: 'food', count: 100, coins: 50, xp: 5 } };
    expect(guideStep(trader, none)).toMatchObject({ kind: 'tile', id: stop.id, text: 'Tap the caravan' });
  });
});
