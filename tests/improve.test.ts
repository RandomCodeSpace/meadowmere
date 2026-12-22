// "Improve all": the price shown before is the price paid, the coins go to one
// building after another, and the player can stop at any time.

import { describe, expect, it } from 'vitest';
import { BASE_KIND, BUILDINGS, ERAS, MAX_LEVEL, STORES, isKind, type BuildingKind } from '../src/sim/defs';
import { leftBehind, upToDate } from '../src/sim/eras';
import { improveAll, improveAllPlan, stepImproveAll, stopImproveAll } from '../src/sim/improve';
import { deserialize, serialize } from '../src/sim/save';
import { recompute } from '../src/sim/sim';
import {
  TOWNHALL_X, TOWNHALL_Y, cancelImprovement, emptyState, insertBuilding, placeBuilding, refreshCapacity, removeBuilding,
  type Building, type GameState,
} from '../src/sim/state';
import { pass, put } from './helpers';

/** A village in `era` with its hall and `count` cottages as they were first built, at the top level and rich. */
function village(era: number, count = 4): GameState {
  const state = emptyState(5);
  state.water.fill(0);
  insertBuilding(state, ERAS[era]!.hall, TOWNHALL_X, TOWNHALL_Y);
  for (let i = 0; i < count; i++) put(state, 'cottage');
  state.level = MAX_LEVEL;
  refreshCapacity(state);
  recompute(state);
  rich(state);
  return state;
}

function rich(state: GameState): void {
  state.coins = 1e6;
  for (const what of STORES) state[what] = 1e5;
}

/** What the village has of all a price can ask for. */
const purse = (state: GameState): { coins: number; wood: number; stone: number } => ({ coins: state.coins, wood: state.wood, stone: state.stone });
const homes = (state: GameState): Building[] => state.buildings.filter((b) => isKind(b.kind, 'cottage'));
const atWork = (state: GameState): number => homes(state).filter((b) => b.improvement).length;

/** Lets the village work on what was asked for until nothing of it is left. Nobody earns anything meanwhile. */
function finish(state: GameState, each: () => void = () => {}): void {
  for (let s = 0; s < 20000 && (state.improveAll.length || state.sites.length); s++) {
    const before = purse(state);
    const working = new Set(state.sites.map((b) => b.id));
    pass(state, 1);
    // Taxes, wishes and the like are not the matter here: only what was begun is paid.
    const begun = state.sites.filter((b) => !working.has(b.id)).length;
    if (!begun) Object.assign(state, before);
    each();
  }
  expect(state.improveAll).toEqual([]);
}

describe('the price of all', () => {
  it('is every step of every building of the sort, up to the age of the village', () => {
    for (let era = 1; era < ERAS.length; era++) {
      const state = village(era, 3);
      let coins = 0;
      let wood = 0;
      let stone = 0;
      let kind: BuildingKind = 'cottage';
      while (!upToDate(kind, era)) {
        kind = BUILDINGS[kind].upgradeTo!;
        coins += BUILDINGS[kind].improve!.coins;
        wood += BUILDINGS[kind].improve!.wood;
        stone += BUILDINGS[kind].improve!.stone;
      }
      const plan = improveAllPlan(state, 'cottage')!;
      expect(plan, ERAS[era]!.name).toMatchObject({ first: 'cottage', count: 3, now: 3, on: false, cost: { coins: 3 * coins, wood: 3 * wood, stone: 3 * stone } });
      // Whichever level is asked about, it is the same sort.
      expect(improveAllPlan(state, kind)).toEqual(plan);
    }
  });

  it('is what the village then pays, for each sort of building and in every age', () => {
    const sorts = [...new Set(Object.values(BASE_KIND))].filter((k) => BUILDINGS[k].upgradeTo && k !== 'townhall');
    expect(sorts.length).toBeGreaterThan(20);
    for (let era = 1; era < ERAS.length; era += 2) {
      for (const first of sorts) {
        if (upToDate(first, era)) continue;
        const state = village(era, 0);
        put(state, first);
        put(state, first);
        refreshCapacity(state);
        const plan = improveAllPlan(state, first)!;
        expect(plan, first).toMatchObject({ first, count: 2 });
        const before = purse(state);
        // Straight through the steps, so that nothing the village earns meanwhile is in the way.
        improveAll(state, first);
        for (let i = 0; i < 20 && state.improveAll.length; i++) {
          for (const b of state.sites) b.improvement!.startedAt = -1e6;
          const had = purse(state);
          pass(state, 0.1);
          Object.assign(state, had);
          stepImproveAll(state);
        }
        const paid = { coins: before.coins - state.coins, wood: before.wood - state.wood, stone: before.stone - state.stone };
        expect(paid, `${first} in ${ERAS[era]!.name}`).toEqual(plan.cost);
        expect(state.buildings.filter((b) => isKind(b.kind, first)).every((b) => upToDate(b.kind, era)), first).toBe(true);
        expect(state.improveAll).toEqual([]);
      }
    }
  });

  it('leaves out what is paid for already, and is null when nothing is left to pay for', () => {
    const state = village(1, 2);
    const all = improveAllPlan(state, 'cottage')!;
    improveAll(state, 'cottage');
    // Both are being worked on: nothing more to pay, and nothing more to ask.
    expect(atWork(state)).toBe(2);
    expect(state.coins).toBe(1e6 - all.cost.coins);
    expect(improveAllPlan(state, 'cottage')).toBeNull();
    expect(improveAll(state, 'cottage')).toBe(false);
    expect(improveAllPlan(state, 'townhall')).toBeNull();
    expect(improveAllPlan(state, 'bench')).toBeNull();
    expect(improveAllPlan(state, 'market')).toBeNull();
  });

  it('counts as ready only what the village can pay for this moment', () => {
    const state = village(1, 4);
    const { coins, wood } = BUILDINGS.cottage_2.improve!;
    state.coins = coins * 3 + 1;
    expect(improveAllPlan(state, 'cottage')!.now).toBe(3);
    state.wood = wood * 2;
    expect(improveAllPlan(state, 'cottage')!.now).toBe(2);
    state.coins = coins - 1;
    expect(improveAllPlan(state, 'cottage')!.now).toBe(0);
  });
});

describe('improving all', () => {
  it('begins as many as can be paid, and the others as the coins come in', () => {
    const state = village(1, 5);
    const { coins } = BUILDINGS.cottage_2.improve!;
    state.coins = coins * 2;
    expect(improveAll(state, 'cottage')).toBe(true);
    expect(atWork(state)).toBe(2);
    expect(state.coins).toBe(0);
    expect(improveAllPlan(state, 'cottage')).toMatchObject({ count: 3, on: true });
    stepImproveAll(state);
    expect(atWork(state)).toBe(2);
    state.coins = coins;
    stepImproveAll(state);
    expect(atWork(state)).toBe(3);
    state.coins = coins * 10;
    stepImproveAll(state);
    expect(atWork(state)).toBe(5);
    expect(state.coins).toBe(coins * 8);
    finish(state);
    expect(homes(state).every((b) => b.kind === 'cottage_2')).toBe(true);
  });

  it('takes a building left far behind up level by level', () => {
    const state = village(4, 2);
    const seen = new Set<BuildingKind>();
    improveAll(state, 'cottage');
    finish(state, () => homes(state).forEach((b) => seen.add(b.kind)));
    expect([...seen]).toEqual(['cottage', 'cottage_2', 'cottage_3', 'cottage_4', 'cottage_5']);
    expect(leftBehind(state).find((g) => g.group === 'homes')!.behind).toEqual([]);
  });

  it('keeps the order in which it was asked: what comes later takes no coins from what came first', () => {
    const state = village(1, 2);
    const well = put(state, 'well');
    refreshCapacity(state);
    state.coins = 0;
    improveAll(state, 'cottage');
    improveAll(state, 'well');
    improveAll(state, 'cottage');
    expect(state.improveAll).toEqual(['cottage', 'well']);
    // Enough for the well, not for a cottage.
    state.coins = BUILDINGS.well_2.improve!.coins;
    expect(state.coins).toBeLessThan(BUILDINGS.cottage_2.improve!.coins);
    stepImproveAll(state);
    expect(well.improvement).toBeUndefined();
    rich(state);
    stepImproveAll(state);
    expect(well.improvement).toBeDefined();
    expect(atWork(state)).toBe(2);
  });

  it('goes on with the next sort while a material is missing for the first', () => {
    const state = village(1, 1);
    const well = put(state, 'well');
    refreshCapacity(state);
    state.wood = 0;
    improveAll(state, 'cottage');
    improveAll(state, 'well');
    expect(atWork(state)).toBe(0);
    expect(!!well.improvement).toBe(BUILDINGS.well_2.improve!.wood === 0);
  });

  it('stops when the player says so; what has begun goes on', () => {
    const state = village(1, 4);
    state.coins = BUILDINGS.cottage_2.improve!.coins * 2;
    improveAll(state, 'cottage');
    expect(stopImproveAll(state, 'cottage_2')).toBe(true);
    expect(stopImproveAll(state, 'cottage')).toBe(false);
    rich(state);
    finish(state);
    expect(homes(state).filter((b) => b.kind === 'cottage_2')).toHaveLength(2);
  });

  it('ends when the player stops the work on one: it does not begin again by itself', () => {
    const state = village(1, 3);
    improveAll(state, 'cottage');
    const [b] = homes(state);
    const coins = state.coins;
    cancelImprovement(state, b!.id);
    expect(state.coins).toBe(coins + BUILDINGS.cottage_2.improve!.coins);
    expect(state.improveAll).toEqual([]);
    pass(state, 3);
    expect(b!.improvement).toBeUndefined();
  });

  it('takes what is built or cleared meanwhile as it comes', () => {
    const state = village(2, 3);
    improveAll(state, 'cottage');
    removeBuilding(state, homes(state)[0]!.id);
    put(state, 'cottage');
    state.rev++;
    // One that is still being built is left alone: it is built at the level of the age.
    const spot = put(state, 'bench');
    removeBuilding(state, spot.id);
    state.owned.fill(1);
    expect(placeBuilding(state, 'cottage', spot.x, spot.y + 3) ?? placeBuilding(state, 'cottage', spot.x + 3, spot.y)).not.toBeNull();
    finish(state);
    expect(homes(state)).toHaveLength(4);
    expect(homes(state).every((b) => b.kind === 'cottage_3')).toBe(true);
  });

  it('is saved and goes on after loading', () => {
    const state = village(1, 3);
    state.coins = 0;
    expect(serialize(state, 0).ia).toBeUndefined();
    improveAll(state, 'cottage');
    const save = serialize(state, 0);
    expect(save.ia).toEqual(['cottage']);
    const loaded = deserialize(JSON.parse(JSON.stringify(save)))!;
    expect(loaded.improveAll).toEqual(['cottage']);
    rich(loaded);
    pass(loaded, 1);
    expect(atWork(loaded)).toBe(3);
  });

  it('reads past names it does not know', () => {
    const state = village(1, 1);
    const save = { ...serialize(state, 0), ia: ['cottage', 'cottage', 'cottage_2', 'townhall', 'castle', 'bench', '__proto__'] };
    expect(deserialize(JSON.parse(JSON.stringify(save)))!.improveAll).toEqual(['cottage']);
    expect(deserialize(JSON.parse(JSON.stringify({ ...save, ia: 'cottage' })))).toBeNull();
  });
});
