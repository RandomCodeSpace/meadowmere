// The first fifteen minutes of a new player: the goals, the guide, the first
// wishes and the long first day, as somebody meets them who only does what the
// guide points at (tests/follower.ts).

import { describe, expect, it } from 'vitest';
import { BUILDINGS, CROPS, DAY_SECONDS, ERAS, LONG_DAY_SUNSET, REQUEST_ALL_FROM, REQUEST_SLOTS, TECHS, WEATHER, type TechKind } from '../src/sim/defs';
import { QUESTS, checkQuests, currentQuest, isEraGoal } from '../src/sim/quests';
import { mostRequests, requestsOf } from '../src/sim/requests';
import { learn } from '../src/sim/research';
import { deserialize, serialize } from '../src/sim/save';
import { buyPlot, insertBuilding, newGame, type GameState } from '../src/sim/state';
import { LONG_DAY_END, dayCount, emptySky, fairMorningSeed, isNight, skyAt, sunUp, timeOfDay, weatherAt } from '../src/sim/weather';
import { buyablePlots } from '../src/ui/guide';
import { follow, follower } from './follower';
import { pass } from './helpers';

const at = (id: string): number => QUESTS.findIndex((q) => q.id === id);
const reload = (state: GameState): GameState => deserialize(JSON.parse(JSON.stringify(serialize(state, 0))), true)!;

describe('a player who only follows the guide', () => {
  it.each([1, 2, 3, 4])('has a growing village after fifteen minutes, is never hungry and never long without something to do (%i)', (n) => {
    const p = follower(newGame(fairMorningSeed(n * 7654321)));
    const { state } = p;
    let wait = 0;
    let longest = 0;
    let least = Infinity;
    const asked: number[] = [];
    let atBarn = 0;
    while (state.time < 22 * 60) {
      wait = follow(p) ? 0 : wait + 1;
      longest = Math.max(longest, wait);
      least = Math.min(least, state.food);
      if (currentQuest(state)?.quest.id === 'barn' && !state.buildings.some((b) => (b.construction?.kind ?? b.kind) === 'barn')) atBarn++;
      const wishes = requestsOf(state).length;
      expect(wishes).toBeLessThanOrEqual(mostRequests(state));
      if (state.population < REQUEST_ALL_FROM) expect(wishes).toBeLessThan(REQUEST_SLOTS);
      for (const w of requestsOf(state)) {
        expect(state.stats.harvested).toBeGreaterThan(0);
        if (w.what === 'food' && state.stats.filled === 0) asked.push(w.need);
      }
      // Coins never pile up: there is a goal that wants them, and only the town hall, with what it asks for first, wants many.
      const forHall = isEraGoal(state) || currentQuest(state)?.quest.group !== undefined;
      if (state.time < 15 * 60) expect(state.coins, `coins at ${Math.round(state.time)} s`).toBeLessThan(forHall ? BUILDINGS[ERAS[1]!.hall].improve!.coins : 750);
    }
    expect(state.population).toBeGreaterThanOrEqual(12);
    expect(least).toBeGreaterThan(30);
    expect(longest).toBeLessThanOrEqual(45);
    // The research goal brings most of the wood for the barn, so its goal is not a long wait.
    expect(atBarn).toBeGreaterThan(0);
    expect(atBarn).toBeLessThanOrEqual(90);
    // The first wishes ask for what one or two harvests give.
    for (const need of asked) expect(need).toBeLessThanOrEqual(2 * CROPS.wheat.food);
  });
});

describe('the goals of the first minutes', () => {
  it('bring wood for the barn with the first research, once, beside the coins', () => {
    const state = newGame(7);
    state.quest = at('research1');
    learn(state, Object.keys(TECHS)[0] as TechKind);
    const { coins, wood } = state;
    checkQuests(state);
    const { reward, wood: gift } = QUESTS[at('research1')]!;
    expect(gift).toBeGreaterThan(0);
    expect(gift).toBeLessThan(BUILDINGS.barn.wood!);
    expect([state.coins, state.wood]).toEqual([coins + reward, wood + gift!]);
    expect(state.events).toContainEqual(expect.objectContaining({ type: 'quest', reward, wood: gift }));
    checkQuests(state);
    expect(state.wood).toBe(wood + gift!);
  });

  it('let a goal that takes a while wait behind the ones after it, and pay each once', () => {
    const state = newGame(7);
    state.quest = at('collect5');
    state.coins = 5000;
    state.level = 5;
    checkQuests(state);
    expect(currentQuest(state)!.quest.id).toBe('land1');
    expect(buyPlot(state, buyablePlots(state)[0]!)).not.toBeNull();
    const coins = state.coins;
    checkQuests(state);
    expect(state.coins).toBe(coins + QUESTS[at('land1')]!.reward);
    expect(currentQuest(state)!.quest.id).toBe('happy80');
    // A save keeps both: what still waits, and what is paid.
    const loaded = reload(state);
    checkQuests(loaded);
    expect([loaded.coins, currentQuest(loaded)!.quest.id]).toEqual([state.coins, 'happy80']);
    // Nearly done, it comes up; then the list goes on where it was.
    loaded.stats.collected = 4;
    checkQuests(loaded);
    expect(currentQuest(loaded)!.quest.id).toBe('collect5');
    loaded.stats.collected = 5;
    checkQuests(loaded);
    expect(loaded.coins).toBe(state.coins + QUESTS[at('collect5')]!.reward);
    expect(currentQuest(loaded)!.quest.id).toBe('happy80');
  });

  it('keep the coins for the barn: once its goal is up, one that waited does not take its place', () => {
    const state = newGame(7);
    state.quest = at('land1');
    state.goalsPaid = QUESTS.slice(0, at('barn')).map((q) => q.id).filter((id) => id !== 'land1');
    state.coins = 0;
    checkQuests(state);
    expect(currentQuest(state)!.quest.id).toBe('barn');
    state.coins = 5000;
    checkQuests(state);
    expect(currentQuest(state)!.quest.id).toBe('barn');
    insertBuilding(state, 'barn', 60, 60);
    state.rev++;
    checkQuests(state);
    expect(currentQuest(state)!.quest.id).toBe('land1');
  });

  it('go on from where a village of the old list stands, without paying for the goals that are new', () => {
    for (const id of ['harvest10', 'pop8', 'fields4', 'harvest_season', 'collect5', 'happy80']) {
      const save = JSON.parse(JSON.stringify(serialize(newGame(7), 0)));
      Object.assign(save, { q: id, gp: [] });
      delete save.stats.potatoes;
      const state = deserialize(save, true)!;
      const { coins } = state;
      expect(QUESTS[state.quest]!.id).toBe(id);
      checkQuests(state);
      expect(state.coins).toBe(coins);
      expect(state.quest).toBe(at(id));
    }
  });
});

describe('the first day of a new village', () => {
  it('is light for fifteen minutes, its night is clear, and at noon of the second day the clock is that of any village', () => {
    const state = newGame(fairMorningSeed(5));
    const other = newGame(state.seed);
    other.longDay = false;
    let last = 0;
    let night = 0;
    for (state.time = 0; state.time < LONG_DAY_END; state.time += 5) {
      // The hours only ever go forward.
      expect(dayCount(state)).toBeGreaterThan(last);
      last = dayCount(state);
      if (state.time < LONG_DAY_SUNSET) expect(sunUp(timeOfDay(state))).toBe(true);
      const sky = skyAt(state, emptySky());
      if (state.time < LONG_DAY_SUNSET) expect([sky.rain, sky.snow]).toEqual([0, 0]);
      if (!isNight(timeOfDay(state))) continue;
      night += 5;
      expect(weatherAt(state)).toBe('clear');
    }
    expect(night).toBeGreaterThan(3 * 60);
    for (const time of [LONG_DAY_END, LONG_DAY_END + 77, DAY_SECONDS * 9]) {
      state.time = other.time = time;
      expect(dayCount(state)).toBeCloseTo(dayCount(other), 9);
    }
  });

  it('is dry until the evening in every new village', () => {
    for (let i = 0; i < 60; i++) {
      const state = newGame(fairMorningSeed(i * 40503));
      for (state.time = 0; state.time < LONG_DAY_SUNSET; state.time += 30) expect(WEATHER[weatherAt(state)].rain + WEATHER[weatherAt(state)].snow).toBe(0);
    }
  });

  it('is kept by a save, and never comes to a village from before it', () => {
    const state = newGame(7);
    pass(state, 700);
    expect(timeOfDay(reload(state))).toBe(timeOfDay(state));
    const save = JSON.parse(JSON.stringify(serialize(state, 0)));
    delete save.ld;
    const old = deserialize(save, true)!;
    expect(old.longDay).toBe(false);
    expect(dayCount(old)).toBeGreaterThan(dayCount(state));
  });
});
