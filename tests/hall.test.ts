// What the town hall's strip shows: how much of each group is up to date for
// the age, what is behind and what is missing (src/ui/progress.ts), and the
// goal flag's row of things to do (src/ui/goals.ts).

import { describe, expect, it } from 'vitest';
import { isDecoration } from '../src/sim/categories';
import { BUILDINGS, ERAS, type BuildingKind } from '../src/sim/defs';
import { QUESTS } from '../src/sim/quests';
import { recompute } from '../src/sim/sim';
import { centreOf, insertBuilding, newGame, onWildLand, townHall, type GameState } from '../src/sim/state';
import { wishesOf } from '../src/ui/goals';
import { hallGroups, upToDate, type HallGroupId } from '../src/ui/progress';

/** A village in `era` with these buildings on free ground of its own, in rows away from the hall. */
function village(era: number, kinds: BuildingKind[]): GameState {
  const state = newGame(7);
  state.owned.fill(1);
  townHall(state)!.kind = ERAS[era]!.hall;
  let x = 30;
  let y = 30;
  for (const kind of kinds) {
    insertBuilding(state, kind, x, y);
    x += 4;
    if (x > 60) {
      x = 30;
      y += 4;
    }
  }
  recompute(state);
  state.era = era;
  return state;
}

const group = (state: GameState, id: HallGroupId) => hallGroups(state).find((g) => g.id === id);

describe('nothing left behind', () => {
  it('counts what stands by group, and as up to date what this age has nothing better for', () => {
    const kinds: BuildingKind[] = ['cottage', 'cottage_2', 'cottage_3', 'well', 'market', 'barn', 'coop', 'field', 'windmill'];
    // Grand Houses open with the Village: before that, a Timber House is the best there is.
    expect(BUILDINGS.cottage_3.era).toBe(1);
    expect(group(village(0, kinds), 'homes')).toMatchObject({ have: 2, need: 3 });
    const state = village(1, kinds);
    expect(group(state, 'homes')).toMatchObject({ have: 1, need: 3 });
    expect(upToDate(state, state.buildings.find((b) => b.kind === 'cottage_2')!)).toBe(false);
    for (const g of hallGroups(state)) {
      expect(g.have + g.behind.length + g.missing.length, g.id).toBe(g.need);
      expect(g.need, g.id).toBeGreaterThan(0);
    }
  });

  it('leaves out what is only pretty, what grew wild, what is laid, and the hall itself', () => {
    const state = village(0, ['bench', 'tree_oak', 'fence', 'fountain', 'road', 'cottage']);
    const counted = hallGroups(state).reduce((n, g) => n + g.need - g.missing.length, 0);
    expect(counted).toBe(1);
    // There is far more on the player's land than that.
    expect(state.buildings.filter((b) => !onWildLand(state, b) && !isDecoration(b.kind)).length).toBeGreaterThan(3);
  });

  it('lists what is behind from the hall outwards', () => {
    const state = village(4, ['cottage', 'cottage', 'cottage', 'cottage', 'cottage_3', 'cottage']);
    const homes = group(state, 'homes')!;
    expect(homes.behind).toHaveLength(5);
    const hall = centreOf(townHall(state)!);
    const far = homes.behind.map((id) => {
      const c = centreOf(state.byId.get(id)!);
      return Math.hypot(c.x - hall.x, c.y - hall.y);
    });
    expect(far).toEqual([...far].sort((a, b) => a - b));
  });

  it('counts a building the next age asks for as missing, and as behind once a lower one stands', () => {
    // Market Town asks for a covered market and a quarry.
    const without = village(2, ['cottage']);
    expect(group(without, 'services')!.missing).toContain('market');
    expect(group(without, 'work')!.missing).toContain('quarry');
    const withMarket = village(2, ['cottage', 'market']);
    const services = group(withMarket, 'services')!;
    expect(services.missing).not.toContain('market');
    expect(services.behind).toHaveLength(1);
    // A sight the age asks for has a place too: nothing the hall needs goes unsaid.
    const town = village(3, ['cottage']);
    expect(hallGroups(town).flatMap((g) => g.missing)).toEqual(expect.arrayContaining(['clock_tower', 'caravan_stop']));
  });

  it('has nothing left once every building is at its age’s best and nothing is missing', () => {
    const state = village(4, ['cottage_3', 'market_2']);
    for (const g of hallGroups(state)) expect(g.have, g.id).toBe(g.need);
  });
});

describe('the goal flag', () => {
  it('shows the current goal with how far it has come and what it pays', () => {
    const state = newGame(7);
    state.quest = QUESTS.findIndex((q) => q.id === 'orders10');
    state.stats.filled = 4;
    expect(wishesOf(state, '/')).toMatchObject([{ id: 'goal', text: 'Fill 10 orders', have: 4, need: 10, reward: [{ icon: 'coins', count: 250 }] }]);
    state.quest = QUESTS.length;
    expect(wishesOf(state, '/')).toEqual([]);
  });

  it('has a picture for every goal, of the building it asks for when it asks for one', () => {
    const state = newGame(7);
    for (const [i, quest] of QUESTS.entries()) {
      state.quest = i;
      const [wish] = wishesOf(state, '/');
      expect(wish!.picture, quest.id).toContain(quest.building ? '<img' : quest.era !== undefined ? '<img' : 'class="art"');
    }
  });
});
