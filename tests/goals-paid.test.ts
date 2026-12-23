// A goal that is done is paid at once: an age the moment its hall stands, whatever goal is up then, and no goal waits once it is done.

import { describe, expect, it } from 'vitest';
import { BUILDINGS, ERAS, FISH, GREAT_WORK_STEPS, LANDMARK_KINDS, TECH_ORDER } from '../src/sim/defs';
import { LAST_ERA } from '../src/sim/eras';
import { FINISHED } from '../src/sim/landmarks';
import { QUESTS, currentQuest, isEraGoal } from '../src/sim/quests';
import { deserialize, serialize } from '../src/sim/save';
import { recompute, stepEconomy } from '../src/sim/sim';
import { TOWNHALL_X, TOWNHALL_Y, emptyState, finishImprovement, insertBuilding, isRingPlot, refreshCapacity, townHall, type GameState } from '../src/sim/state';
import { put } from './helpers';

const at = (id: string): number => QUESTS.findIndex((q) => q.id === id);
const goalOf = (era: number) => QUESTS.find((q) => q.era === era)!;
const paid = (state: GameState, id: string): number => state.goalsPaid.filter((p) => p === id).length;

/** A village in `era` that has done every goal before `id`, and has nothing to spend. */
function village(era: number, id: string): GameState {
  const state = emptyState(5);
  state.water.fill(0);
  state.owned.fill(0);
  insertBuilding(state, ERAS[era]!.hall, TOWNHALL_X, TOWNHALL_Y);
  state.quest = at(id);
  state.goalsPaid = QUESTS.slice(0, state.quest).map((q) => q.id);
  state.coins = state.food = state.wood = state.stone = 0;
  refreshCapacity(state);
  recompute(state);
  return state;
}

describe('the goal of an age', () => {
  // For each age, a goal that comes before it and that a village can have open when its hall stands.
  const open = ['orders10', 'happy90', 'quarry', 'regions4', 'pop190', 'pop230'];

  it('is paid within a second of its hall, once, and the goal that was open stays', () => {
    expect(open).toHaveLength(LAST_ERA);
    for (let era = 1; era <= LAST_ERA; era++) {
      const goal = goalOf(era);
      const before = open[era - 1]!;
      expect(at(before), before).toBeLessThan(at(goal.id));
      const state = village(era - 1, before);
      stepEconomy(state, 1);
      expect(paid(state, goal.id), goal.id).toBe(0);
      const hall = townHall(state)!;
      hall.improvement = { to: ERAS[era]!.hall, startedAt: 0 };
      finishImprovement(state, hall);
      expect(state.era).toBe(era);
      const coins = state.coins;
      stepEconomy(state, 1);
      expect(paid(state, goal.id), goal.id).toBe(1);
      expect(paid(state, before), before).toBe(0);
      expect(state.coins, goal.id).toBeGreaterThanOrEqual(coins + goal.reward);
      for (let i = 0; i < 5; i++) stepEconomy(state, 1);
      expect(state.events.filter((e) => e.type === 'quest' && e.text === goal.text)).toHaveLength(1);
      expect(paid(state, goal.id), goal.id).toBe(1);
    }
  });

  it('is paid once to a saved village that has the hall and never got its coins', () => {
    const old = village(1, 'orders10');
    const state = deserialize(JSON.parse(JSON.stringify(serialize(old, 0))))!;
    expect(paid(state, 'village')).toBe(0);
    const coins = state.coins;
    stepEconomy(state, 1);
    expect(paid(state, 'village')).toBe(1);
    expect(state.coins).toBeGreaterThanOrEqual(coins + 400);
    const again = deserialize(JSON.parse(JSON.stringify(serialize(state, 0))))!;
    again.events.length = 0;
    stepEconomy(again, 1);
    expect(paid(again, 'village')).toBe(1);
    expect(again.events.filter((e) => e.type === 'quest')).toEqual([]);
  });
});

describe('a goal that waits', () => {
  const works = (kind: 'tower_of_light' | 'wind_garden' | 'sky_lift') => (s: GameState): void => { s.works[kind] = { ...s.works[kind], step: GREAT_WORK_STEPS } as never; };
  const places = (n: number) => (s: GameState): void => { for (const kind of LANDMARK_KINDS.filter((k) => k !== 'old_lighthouse').slice(0, n)) s.landmarks[kind] = FINISHED; };
  const know = (n: number) => (s: GameState): void => { for (const tech of TECH_ORDER.slice(0, n)) s.known.add(tech); };
  /** What makes each goal with `waits` done, in the age it comes up in. */
  const DONE: Record<string, [era: number, make: (s: GameState) => void]> = {
    collect5: [0, (s) => { s.stats.collected = 5; }],
    land1: [0, (s) => { s.owned[s.owned.indexOf(0)] = 1; }],
    orders10: [0, (s) => { s.stats.filled = 10; }],
    orders15: [0, (s) => { s.stats.filled = 15; }],
    harvest100: [0, (s) => { s.stats.harvested = 100; }],
    collect30: [0, (s) => { s.stats.collected = 30; }],
    orders25: [0, (s) => { s.stats.filled = 25; }],
    collect40: [0, (s) => { s.stats.collected = 40; }],
    collect60: [0, (s) => { s.stats.collected = 60; }],
    landmark1: [1, places(1)],
    school: [1, (s) => { put(s, 'school_2'); }],
    windmill: [1, (s) => { put(s, 'windmill'); }],
    assign: [1, (s) => { s.known.add('seed_drill'); put(s, 'field').assign = 'wheat'; }],
    harvest_season10: [1, (s) => { s.stats.seasonal = 10; }],
    land6: [1, (s) => { s.owned.fill(1, 0, 6); }],
    land7: [1, (s) => { s.owned.fill(1, 0, 7); }],
    land8: [1, (s) => { s.owned.fill(1, 0, 8); }],
    fishbook4: [1, (s) => { for (const kind of Object.keys(FISH).slice(0, 4)) (s.waterside.book as Record<string, number>)[kind] = 1; }],
    happy90: [1, (s) => { for (let i = 0; i < 10; i++) Object.assign(put(s, 'cottage'), { residents: 4, happiness: 99 }); s.population = 40; }],
    wilds: [1, (s) => { s.owned[s.owned.findIndex((_, plot) => isRingPlot(plot))] = 1; }],
    forager: [1, (s) => { s.owned.fill(1); put(s, 'forager_hut'); }],
    fishing: [1, (s) => { s.owned.fill(1); put(s, 'fishing_dock'); }],
    landmark3: [2, places(3)],
    landmark5: [3, places(5)],
    work_tower_of_light: [4, works('tower_of_light')],
    skills26: [4, know(26)],
    landmark8: [4, places(8)],
    fishbook8: [4, (s) => { for (const kind of Object.keys(FISH).slice(0, 8)) (s.waterside.book as Record<string, number>)[kind] = 1; }],
    work_wind_garden: [5, works('wind_garden')],
    skills32: [5, know(32)],
    caravans12: [5, (s) => { s.stats.caravans = 12; }],
    work_sky_lift: [6, works('sky_lift')],
    skills42: [6, know(TECH_ORDER.length)],
    landmarks_all: [6, (s) => { for (const kind of LANDMARK_KINDS) s.landmarks[kind] = FINISHED; }],
  };

  it('is paid within a second of being done, with the stores empty and nothing else to do for it', () => {
    const waiting = QUESTS.filter((q) => (q.waits || q.quiet) && !q.group && !q.id.startsWith('star')).map((q) => q.id);
    expect(Object.keys(DONE)).toEqual(waiting);
    for (const [id, [era, make]] of Object.entries(DONE)) {
      const state = village(era, id);
      make(state);
      refreshCapacity(state);
      stepEconomy(state, 1);
      expect(paid(state, id), id).toBe(1);
      expect(currentQuest(state)?.quest.id, id).not.toBe(id);
    }
  });

  it('for old places is paid in its turn, while a Great Work before it waits for goods', () => {
    const state = village(4, 'work_tower_of_light');
    put(state, 'tower_of_light');
    state.goalsPaid.push('pop190');
    DONE.landmark8![1](state);
    stepEconomy(state, 1);
    expect(paid(state, 'landmark8')).toBe(1);
    expect(paid(state, 'work_tower_of_light')).toBe(0);
  });
});

describe('the goals round the first hall', () => {
  /** What was paid for along the way never comes up: the first hall stays the goal while the coins for it come in. */
  const byAndBy = ['orders15', 'harvest100', 'collect30', 'orders25', 'collect40', 'collect60'];

  it('stay on the hall while what the player does all the time pays as a surprise', () => {
    const state = village(0, 'orders15');
    state.goalsPaid.push('ready_research_0');
    Object.assign(state.stats, { filled: 14, harvested: 99, collected: 59 });
    stepEconomy(state, 1);
    expect(isEraGoal(state)).toBe(true);
    expect(byAndBy.filter((id) => paid(state, id))).toEqual(['collect30', 'collect40']);
    Object.assign(state.stats, { filled: 25, harvested: 100, collected: 60 });
    stepEconomy(state, 1);
    expect(byAndBy.filter((id) => paid(state, id))).toEqual(byAndBy);
    expect(isEraGoal(state)).toBe(true);
  });

  /** The steps on the way to the first hall: so many of its coins saved. */
  const steps = QUESTS.filter((q) => q.saves === 1);

  it('go up to the hall in steps, each paid once, and spending does not take one back', () => {
    const state = village(0, steps[0]!.id);
    for (const [i, step] of steps.entries()) {
      expect(currentQuest(state)!.quest.id).toBe(step.id);
      state.coins = step.progress(state)[1];
      stepEconomy(state, 1);
      expect(paid(state, step.id)).toBe(1);
      state.coins = 0;
      stepEconomy(state, 1);
      expect(currentQuest(state)!.quest.id).toBe(steps[i + 1]?.id ?? 'village');
    }
    expect(steps.map((q) => q.progress(state)[1]).at(-1)).toBeLessThan(BUILDINGS[ERAS[1]!.hall].improve!.coins);
  });

  // The goals from here on as they were saved until the first improvement was asked for after the hall instead of before it.
  const before = ['upgrade', 'ready_research_0', 'village', 'landmark1', 'stoneyard', 'canal', 'pop24', 'school', 'windmill', 'sawmill', 'workshop', 'duckhouse', 'assign', 'harvest60', 'harvest_season10'];
  /** The village as such a save has it: on the goal `q`, with `gp` paid beyond it. */
  function saved(era: number, q: string, gp: string[] = []): GameState {
    const save = JSON.parse(JSON.stringify(serialize(village(era, 'orders15'), 0)));
    return deserialize({ ...save, q, gp })!;
  }

  it('never come up, and hold up no other goal, for a village that is slow at them', () => {
    const state = village(1, 'harvest100');
    state.goalsPaid = QUESTS.slice(0, at('assign')).map((q) => q.id).filter((id) => id !== 'harvest100' && id !== 'school');
    state.stats.harvested = 83;
    put(state, 'school');
    recompute(state);
    // The better school is far off: it is still the goal to save for.
    expect(currentQuest(state)!.quest.id).toBe('school');
    // Once it stands, what it teaches is next.
    state.goalsPaid.push('school');
    expect(currentQuest(state)!.quest.id).toBe('assign');
    state.stats.harvested = 100;
    stepEconomy(state, 1);
    expect(paid(state, 'harvest100')).toBe(1);
    expect(currentQuest(state)!.quest.id).toBe('assign');
  });

  it('are not lost to a hamlet that was saving for the hall', () => {
    const state = saved(0, 'upgrade', ['ready_research_0']);
    stepEconomy(state, 1);
    expect(isEraGoal(state)).toBe(true);
    const hall = townHall(state)!;
    hall.improvement = { to: ERAS[1]!.hall, startedAt: 0 };
    finishImprovement(state, hall);
    stepEconomy(state, 1);
    expect(paid(state, 'village')).toBe(1);
    expect(currentQuest(state)!.quest.id).toBe('home2');
  });

  it('are paid once to a village on any of them, and never again', () => {
    for (const [i, q] of before.entries()) {
      if (i > 0 && i < 3) continue;
      // On the first improvement a village had been paid for the hall, or missed it.
      for (const gp of i === 0 ? [['ready_research_0'], ['ready_research_0', 'village', 'landmark1', 'stoneyard']] : [[]]) {
        const state = saved(1, q, gp);
        const had = new Set([...before.slice(0, i), ...gp]);
        stepEconomy(state, 1);
        const texts = new Set(state.events.flatMap((e) => (e.type === 'quest' ? [e.text] : [])));
        for (const quest of QUESTS) if (had.has(quest.id)) expect(texts.has(quest.text), `${q}: ${quest.id}`).toBe(false);
        if (had.has('village')) expect(texts.size, q).toBe(0);
        // The hall that stands, with the steps on the way to it that came later: together what its goal paid then.
        else expect([...texts].sort(), q).toEqual([...(i === 0 ? steps : []), goalOf(1)].map((g) => g.text).sort());
        // Whoever stands past the first improvement had been paid for it.
        expect(paid(state, 'home2'), q).toBe(i === 0 ? 0 : 1);
      }
    }
  });
});
