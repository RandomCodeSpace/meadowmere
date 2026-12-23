// The signs over the village (src/render/signs.ts), and a store that is full.

import { describe, expect, it } from 'vitest';
import { spawnCitizen } from '../src/sim/citizens';
import { recompute } from '../src/sim/sim';
import { BUILDINGS, CROPS, ERAS, GREAT_WORKS, LANDMARKS, LANDMARK_KINDS } from '../src/sim/defs';
import { nextLandmark, nextStep } from '../src/sim/landmarks';
import { places, storeKeeper } from '../src/sim/places';
import { makeShip } from '../src/sim/ships';
import { emptyState, improvementCost, insertBuilding, limitOf, newGame, plantCrop, refreshCapacity, townHall, type Building, type GameState } from '../src/sim/state';
import { FAR_SPAN, MOST_SIGNS, Signs, type Sight } from '../src/render/signs';
import { roomHelp } from '../src/ui/play';
import { stuck } from '../src/ui/resources';
import { ask, put } from './helpers';

const sight = (more: Partial<Sight> = {}): Sight => ({ sees: () => true, x: 48, y: 48, span: 18, wagon: null, caravan: null, sites: [], ...more });
const causes = (signs: Signs): string[] => signs.shown.map((s) => s.cause);

/** `count` fields with ripe wheat, in a row. */
function ripe(state: GameState, count: number): Building[] {
  const fields = Array.from({ length: count }, (_, i) => insertBuilding(state, 'field', 40 + i * 3, 50));
  state.coins = 1000;
  for (const f of fields) plantCrop(state, f.id, 'wheat');
  state.time += CROPS.wheat.growTime * 3;
  return fields;
}

describe('signs over the village', () => {
  it('are one for each cause, near the middle, and go on to the next when that is done', () => {
    const state = emptyState(7);
    const fields = ripe(state, 6);
    const signs = new Signs();
    signs.choose(state, sight({ x: 47, y: 51 }));
    expect(causes(signs)).toEqual(['crop']);
    expect(signs.shown[0]!.building).toBe(fields[2]);
    // It stays while the map moves a little, and goes on beside where it was, not back to the middle.
    signs.choose(state, sight({ x: 41, y: 51 }));
    expect(signs.shown[0]!.building).toBe(fields[2]);
    fields[2]!.crop = null;
    state.rev++;
    signs.choose(state, sight({ x: 56, y: 51 }));
    expect([fields[1], fields[3]]).toContain(signs.shown[0]!.building);
    // Only what shows on the screen has one.
    signs.choose(state, sight({ sees: () => false }));
    expect(signs.shown).toEqual([]);
  });

  it('are few, wishes and trade first, and from high up nothing else', () => {
    const state = emptyState(7);
    ripe(state, 3);
    const homes = [0, 1, 2, 3].map((i) => insertBuilding(state, 'cottage', 40 + i * 4, 40));
    homes.forEach((h, i) => Object.assign(h, { happiness: 20, needs: { food: 1, water: i < 2 ? 0 : 1, jobs: 1, market: i < 2 ? 1 : 0, beauty: 1 } }));
    const signs = new Signs();
    signs.choose(state, sight());
    // Two homes without water are one cause, two without a market another.
    expect(causes(signs)).toEqual(['crop', 'water', 'market']);
    state.food = 100;
    spawnCitizen(state, homes[0]!);
    ask(state, 'food', 5);
    signs.choose(state, sight({ wagon: { x: 50, y: 45 }, caravan: homes[3]! }));
    expect(causes(signs)).toEqual(['wish', 'merchant', 'caravan', 'crop', 'water']);
    expect(signs.shown).toHaveLength(MOST_SIGNS);
    expect(signs.shown[0]).toMatchObject({ ready: true, building: null });
    signs.choose(state, sight({ wagon: { x: 50, y: 45 }, span: FAR_SPAN + 1 }));
    expect(causes(signs)).toEqual(['wish', 'merchant']);
  });

  it('show a full store once, over the barn, and nothing over the fields that wait', () => {
    const state = emptyState(7);
    ripe(state, 5);
    const hall = put(state, 'townhall');
    refreshCapacity(state);
    state.food = limitOf(state, 'food');
    const signs = new Signs();
    signs.choose(state, sight());
    expect(signs.shown).toMatchObject([{ cause: 'full', building: hall }]);
    const barn = put(state, 'barn');
    refreshCapacity(state);
    state.food = limitOf(state, 'food');
    signs.choose(state, sight());
    expect(signs.shown).toMatchObject([{ cause: 'full', building: barn }]);
    expect(storeKeeper(state)).toBe(barn);
    expect(places(state).stuck).toEqual([expect.objectContaining({ building: barn, count: 5 })]);
    expect(stuck(state, 'food')).toBe(true);
    expect(stuck(state, 'frame')).toBe(false);
    state.food = 0;
    signs.choose(state, sight());
    expect(causes(signs)).toEqual(['crop']);
    expect(stuck(state, 'food')).toBe(false);
  });

  it('show one place that takes goods, the nearest, and stay with it', () => {
    const state = emptyState(7);
    const signs = new Signs();
    const tower = { kind: 'tower_of_light' as const, x: 40, y: 1, z: 40 };
    const tree = { kind: 'hollow_tree' as const, x: 52, y: 1, z: 48 };
    signs.choose(state, sight({ sites: [tower, tree] }));
    expect(signs.shown).toMatchObject([{ cause: 'site', building: null, site: tree }]);
    signs.choose(state, sight({ x: 41, y: 41, sites: [tower, tree] }));
    expect(signs.shown[0]!.site).toBe(tree);
    signs.choose(state, sight({ x: 41, y: 41, sites: [tower] }));
    expect(signs.shown[0]!.site).toBe(tower);
    signs.choose(state, sight({ sites: [tower], span: FAR_SPAN + 1 }));
    expect(signs.shown).toEqual([]);
  });

  it('put the wish that can be granted before the others', () => {
    const state = emptyState(7);
    const home = insertBuilding(state, 'cottage', 48, 48);
    state.food = 100;
    spawnCitizen(state, home);
    spawnCitizen(state, home);
    const later = ask(state, 'wood', 5);
    const now = ask(state, 'food', 5, 1);
    const signs = new Signs();
    signs.choose(state, sight());
    expect(signs.shown.filter((s) => s.request).map((s) => [s.request!.id, s.ready])).toEqual([[now, true], [later, false]]);
  });
});

describe('what helps when the store is full', () => {
  it('is the barn: to build, to improve, to wait for, or the next hall', () => {
    const state = emptyState(7);
    const hall = put(state, 'townhall');
    // Nothing else can be paid, and every old place is restored.
    state.coins = 0;
    state.landmarks = Object.fromEntries(LANDMARK_KINDS.map((k) => [k, LANDMARKS[k].steps.length]));
    state.level = BUILDINGS.barn.level - 1;
    expect(roomHelp(state, 'food')).toEqual({ text: `Your store is full. Use some: a barn opens at level ${BUILDINGS.barn.level}.` });
    state.level = BUILDINGS.barn.level;
    expect(roomHelp(state, 'food')).toEqual({ text: 'Your store is full. Build a barn.', build: 'barn' });
    const barn = put(state, 'barn');
    state.level = 10;
    state.era = 0;
    const next = BUILDINGS[BUILDINGS.barn.upgradeTo!];
    if ((next.era ?? 0) > 0) expect(roomHelp(state, 'food')).toMatchObject({ show: hall });
    state.era = next.era ?? 0;
    // Said whether or not the purse is full: the button shows what is short.
    state.coins = 0;
    expect(roomHelp(state, 'food')).toEqual({ text: 'Your store is full. Improve the barn.', improve: barn });
    barn.improvement = { to: next.kind, startedAt: 0, paid: { coins: 0, wood: 0, stone: 0 } } as Building['improvement'];
    expect(roomHelp(state, 'food')).toMatchObject({ text: 'Your store is full. The barn is being improved.', show: barn });
  });

  it('is first of all what can use some of it now: a wish, a ship, an old place, a better building', () => {
    const state = newGame(7);
    state.owned.fill(1);
    state.level = 10;
    put(state, 'barn');
    const home = put(state, 'cottage');
    spawnCitizen(state, home);
    // The hall says which age it is.
    townHall(state)!.kind = ERAS[1]!.hall;
    state.rev++;
    refreshCapacity(state);
    Object.assign(state, { coins: 100_000, food: limitOf(state, 'food'), wood: limitOf(state, 'wood'), stone: limitOf(state, 'stone') });
    const wish = ask(state, 'food', 5);
    expect(roomHelp(state, 'food')).toEqual({ text: 'Your store is full. A villager wishes for some.', wish });
    // It wants food: that is no help for wood.
    expect(roomHelp(state, 'wood').wish).toBeUndefined();
    state.requests.slots[0]!.request = null;
    let ship = makeShip(state);
    while (ship?.what !== 'food') ship = makeShip(state);
    state.ships.slots[0]!.ship = ship;
    expect(roomHelp(state, 'food')).toEqual({ text: 'Your store is full. A ship wants some.', ship: ship.id });
    expect(roomHelp(state, 'wood').ship).toBeUndefined();
    state.ships.slots[0]!.ship = null;

    // The first old place takes food.
    const old = nextLandmark(state)!;
    expect(nextStep(state, old)!.goods.food).toBeGreaterThan(0);
    expect(roomHelp(state, 'food')).toEqual({ text: `Your store is full. Bring some to the ${LANDMARKS[old].name}.`, site: old });
    expect(nextStep(state, old)!.goods.stone).toBeUndefined();
    expect(roomHelp(state, 'stone').site).toBeUndefined();
    // It costs no coins.
    state.coins = 0;
    expect(roomHelp(state, 'food').site).toBe(old);
    state.coins = 100_000;
    state.landmarks = Object.fromEntries(LANDMARK_KINDS.map((k) => [k, LANDMARKS[k].steps.length]));
    expect(improvementCost(state, home.kind).wood).toBeGreaterThan(0);
    expect(roomHelp(state, 'wood')).toEqual({ text: 'Your store is full. Improve the cottage.', show: home });
    state.coins = 0;
    expect(roomHelp(state, 'wood').show).not.toBe(home);
  });

  it('is a Great Work of the age: to bring some, or to choose its place first', () => {
    const state = newGame(7);
    state.owned.fill(1);
    state.level = 20;
    townHall(state)!.kind = ERAS[4]!.hall;
    state.landmarks = Object.fromEntries(LANDMARK_KINDS.map((k) => [k, LANDMARKS[k].steps.length]));
    state.rev++;
    refreshCapacity(state);
    recompute(state);
    state.food = limitOf(state, 'food');
    expect(roomHelp(state, 'food')).toEqual({ text: `Your store is full. Choose a place for the ${GREAT_WORKS.tower_of_light.name}.`, site: 'tower_of_light' });
    put(state, 'tower_of_light');
    expect(roomHelp(state, 'food')).toEqual({ text: `Your store is full. Bring some to the ${GREAT_WORKS.tower_of_light.name}.`, site: 'tower_of_light' });
  });
});
