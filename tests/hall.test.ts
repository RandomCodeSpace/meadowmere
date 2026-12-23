// What the town hall's strip shows: how much of each group is up to date for
// the age, what is behind and what is missing (src/ui/progress.ts, from the
// rules' own list), and the goal flag's row of things to do (src/ui/goals.ts).

import { describe, expect, it } from 'vitest';
import { isDecoration } from '../src/sim/categories';
import { BUILDINGS, ERAS, FESTIVAL_POINTS, type BuildingKind, type Group } from '../src/sim/defs';
import { ask } from './helpers';
import { essentials, upToDate } from '../src/sim/eras';
import { stepFestivals } from '../src/sim/festivals';
import { QUESTS, currentQuest, hallOf } from '../src/sim/quests';
import { keyTechs } from '../src/sim/research';
import { recompute } from '../src/sim/sim';
import { centreOf, insertBuilding, newGame, onWildLand, townHall, type GameState } from '../src/sim/state';
import { wishesOf } from '../src/ui/goals';
import { HallView, type HallHandlers } from '../src/ui/hall';
import { hallGroups, type HallGroup } from '../src/ui/progress';

/** A village in `era` with these buildings on free ground of its own, in rows away from the hall, that knows all the next hall asks for. */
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
  for (const tech of keyTechs(era)) state.known.add(tech);
  recompute(state);
  state.era = era;
  return state;
}

const group = (state: GameState, id: Group) => hallGroups(state).find((g) => g.id === id);
const stillToBuild = (g: HallGroup): number => g.missing.reduce((n, m) => n + m.count, 0);
const kindsMissing = (g: HallGroup): BuildingKind[] => g.missing.map((m) => m.kind);

describe('nothing left behind', () => {
  it('counts what stands by group, and as up to date what this age has nothing better for', () => {
    const kinds: BuildingKind[] = ['cottage', 'cottage_2', 'cottage_3', 'well', 'market', 'barn', 'coop', 'field', 'windmill'];
    // Stone Houses open with the Town: before that, a Timber House is the best there is.
    expect(BUILDINGS.cottage_3.era).toBe(2);
    // The next hall asks for more homes than these three: those still to be built count too.
    const need = (era: number): number => Math.max(3, ERAS[era + 1]!.needs.homes);
    expect(group(village(1, kinds), 'homes')).toMatchObject({ have: 2, need: need(1) });
    const state = village(2, kinds);
    expect(group(state, 'homes')).toMatchObject({ have: 1, need: need(2) });
    expect(upToDate('cottage_2', 2)).toBe(false);
    for (const g of hallGroups(state)) {
      expect(g.have + g.behind.length + stillToBuild(g), g.id).toBe(g.need);
      expect(g.need, g.id).toBeGreaterThan(0);
    }
  });

  it('leaves out what is only pretty, what grew wild, what is laid, and the hall itself', () => {
    const state = village(0, ['bench', 'tree_oak', 'fence', 'fountain', 'road', 'cottage']);
    const counted = hallGroups(state).filter((g) => g.id !== 'research').reduce((n, g) => n + g.need - stillToBuild(g), 0);
    expect(counted).toBe(1);
    // There is far more on the player's land than that.
    expect(state.buildings.filter((b) => !onWildLand(state, b) && !isDecoration(b.kind)).length).toBeGreaterThan(3);
  });

  it('counts the key skills the next hall asks for', () => {
    const state = village(1, ['cottage']);
    const need = keyTechs(1).length;
    expect(group(state, 'research')).toMatchObject({ have: need, need, behind: [], missing: [] });
    state.known.delete('plough');
    expect(group(state, 'research')).toMatchObject({ have: need - 1, need });
  });

  it('lists what is behind from the hall outwards', () => {
    const state = village(4, ['cottage', 'cottage', 'cottage', 'cottage', 'cottage_5', 'cottage']);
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
    // The Steam Town asks for a market and a quarry.
    const without = village(2, ['cottage']);
    expect(kindsMissing(group(without, 'services')!)).toContain('market');
    expect(kindsMissing(group(without, 'work')!)).toContain('quarry');
    const withMarket = village(2, ['cottage', 'market']);
    const services = group(withMarket, 'services')!;
    expect(kindsMissing(services)).not.toContain('market');
    expect(services.behind).toHaveLength(1);
    // A sight the age asks for has a place too: nothing the hall needs goes unsaid.
    const town = village(3, ['cottage']);
    expect(hallGroups(town).flatMap(kindsMissing)).toEqual(expect.arrayContaining(['clock_tower', 'caravan_stop']));
  });

  it('shows with each tap the next building that is behind, then each kind still to be built, and goes round again', () => {
    const state = village(2, ['cottage', 'market', 'market_3', 'market']);
    const services = group(state, 'services')!;
    expect(services.behind).toHaveLength(2);
    expect(services.missing.length).toBeGreaterThan(1);
    const seen: (number | BuildingKind)[] = [];
    const see = (at: number | BuildingKind): void => { seen.push(at); };
    const nothing = (): void => undefined;
    const handlers: HallHandlers = { show: see, build: see, upgrade: nothing, mark: nothing, other: nothing };
    const tap = (): void => new HallView(townHall(state)!, '/', turn, handlers).act('group', { dataset: { group: 'services' } } as unknown as HTMLElement, state);
    const turn = {};
    const round = [...services.behind, ...kindsMissing(services)];
    for (let i = 0; i <= round.length; i++) tap();
    expect(seen).toEqual([...round, round[0]]);
    // One that is being worked on needs nothing more.
    const [first, second] = services.behind;
    state.byId.get(second!)!.improvement = { to: 'market_2', startedAt: state.time };
    tap();
    expect(seen.at(-1)).toBe(kindsMissing(services)[0]);
    expect(seen.at(-2)).toBe(first);
  });

  it('has nothing left once every building is at its age’s best and nothing is missing', () => {
    // The last age asks for nothing more, so only what stands counts.
    const state = village(6, ['cottage_7', 'market_7']);
    for (const g of hallGroups(state)) expect(g, g.id).toMatchObject({ have: g.need, behind: [], missing: [] });
    // Before it, all the next hall asks for has to stand, at its best.
    const best = (kind: BuildingKind): BuildingKind => {
      const next = BUILDINGS[kind].upgradeTo;
      return next && (BUILDINGS[next].era ?? 0) <= 0 ? best(next) : kind;
    };
    const { homes, fields } = ERAS[1]!.needs;
    const hamlet = village(0, [...Array<BuildingKind>(homes).fill('cottage'), ...Array<BuildingKind>(fields).fill('field'), ...essentials(1)].map(best));
    for (const g of hallGroups(hamlet)) expect(g, g.id).toMatchObject({ have: g.need, behind: [], missing: [] });
  });
});

describe('the goal flag', () => {
  it('shows the current goal with how far it has come and what it pays', () => {
    const state = newGame(7);
    state.quest = state.goalUp = QUESTS.findIndex((q) => q.id === 'orders10');
    state.stats.filled = 4;
    state.festivals.bars[0] = FESTIVAL_POINTS / 4;
    const festival = { id: 'festival', text: 'Kite Festival', have: 25, need: 100 };
    expect(wishesOf(state, '/')).toMatchObject([{ id: 'goal', text: 'Grant 10 wishes', have: 4, need: 10, reward: [{ icon: 'coins', text: '+250' }] }, festival]);
    // What villagers wish for stands beside it, also when every goal is done, and the season's festival at the end.
    ask(state, 'wood', 7);
    const wish = { text: 'I need 7 wood for repairs.', have: 0, need: 7, give: false, reward: [{ icon: 'coins', text: '+100' }, { icon: 'star', text: '+5' }] };
    expect(wishesOf(state, '/')).toMatchObject([{ id: 'goal' }, wish, festival]);
    state.quest = QUESTS.length;
    state.wood = 9;
    expect(wishesOf(state, '/')).toMatchObject([{ ...wish, have: 7, give: true }, festival]);
    state.requests.slots[0]!.request = null;
    expect(wishesOf(state, '/')).toMatchObject([festival]);
    // While it is on there is nothing to fill.
    state.festivals.bars[0] = FESTIVAL_POINTS;
    stepFestivals(state);
    expect(wishesOf(state, '/')).toEqual([]);
  });

  it('has a picture for every goal, of the building it asks for when it asks for one', () => {
    const state = newGame(7);
    for (const i of QUESTS.keys()) {
      state.quest = i;
      // One that is still far off lets the next one come up.
      const { quest } = currentQuest(state)!;
      const [wish] = wishesOf(state, '/');
      expect(wish!.picture, quest.id).toContain(quest.building || quest.improve || quest.landmark || hallOf(quest) !== undefined ? '<img' : 'class="art"');
    }
  });

  it('shows the hall that is next, not the last one there is', () => {
    const state = newGame(7);
    for (const id of ['village', QUESTS.find((q) => q.saves)!.id]) {
      state.quest = QUESTS.findIndex((q) => q.id === id);
      expect(currentQuest(state)!.quest.id).toBe(id);
      expect(wishesOf(state, '/')[0]!.picture).toMatch(/townhall_a2\b/);
    }
  });
});
