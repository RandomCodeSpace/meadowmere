// Lending the builders a hand, and the stars the town hall earns after the last age.

import { describe, expect, it } from 'vitest';
import {
  BUILDINGS, ERAS, FISH_ORDER, HAND_GAP, HAND_SECONDS, MAX_LEVEL, STARS, STAR_TAXES, STORES, TICK,
} from '../src/sim/defs';
import { LAST_ERA } from '../src/sim/eras';
import { QUESTS, checkQuests, currentQuest } from '../src/sim/quests';
import { improveTime } from '../src/sim/research';
import { deserialize, serialize } from '../src/sim/save';
import { recompute } from '../src/sim/sim';
import {
  TOWNHALL_X, TOWNHALL_Y, canLendHand, cancelImprovement, emptyState, hallStars, insertBuilding, lendHand, placeBuilding, refreshCapacity, townHall,
  upgradeBuilding, type GameState,
} from '../src/sim/state';
import { fishKindsCaught } from '../src/sim/water';
import { catchUp, pass, put } from './helpers';

function village(era: number): GameState {
  const state = emptyState(5);
  state.water.fill(0);
  state.owned.fill(1);
  insertBuilding(state, ERAS[era]!.hall, TOWNHALL_X, TOWNHALL_Y);
  state.level = MAX_LEVEL;
  state.coins = 1e7;
  for (const what of STORES) state[what] = 1e6;
  state.time = 1000;
  refreshCapacity(state);
  recompute(state);
  return state;
}

describe('lending the builders a hand', () => {
  it('takes a little off the work, and only once in a while for each site', () => {
    const state = village(1);
    const [a, b] = [put(state, 'barn'), put(state, 'market')];
    expect(canLendHand(state, a)).toBe(false);
    expect(lendHand(state, a.id)).toBeNull();
    upgradeBuilding(state, a.id);
    upgradeBuilding(state, b.id);
    expect(lendHand(state, a.id)).toBe(HAND_SECONDS);
    expect(state.time - a.improvement!.startedAt).toBe(HAND_SECONDS);
    expect(lendHand(state, a.id)).toBeNull();
    // The other site has builders of its own.
    expect(lendHand(state, b.id)).toBe(HAND_SECONDS);
    state.time += HAND_GAP;
    expect(canLendHand(state, a)).toBe(true);
  });

  it('never makes the work ready before now, and costs and gives nothing else', () => {
    const state = village(1);
    const b = put(state, 'barn');
    upgradeBuilding(state, b.id);
    const purse = [state.coins, state.wood, state.stone, state.xp];
    const total = improveTime(state, b.improvement!.to);
    state.time += total - 4;
    expect(lendHand(state, b.id)).toBeCloseTo(4);
    expect(b.improvement!.startedAt + total).toBeCloseTo(state.time);
    expect([state.coins, state.wood, state.stone, state.xp]).toEqual(purse);
    pass(state, TICK);
    expect(b.kind).toBe('barn_2');
    expect(canLendHand(state, b)).toBe(false);
  });

  it('works for a building that is new, and stopping the work still gives back just what was paid', () => {
    const state = village(1);
    const site = placeBuilding(state, 'workshop', TOWNHALL_X + 8, TOWNHALL_Y)!;
    expect(site.construction).toBeDefined();
    const at = site.construction!.startedAt;
    expect(lendHand(state, site.id)).toBe(HAND_SECONDS);
    expect(site.construction!.startedAt).toBe(at - HAND_SECONDS);

    const b = put(state, 'barn');
    const coins = state.coins;
    upgradeBuilding(state, b.id);
    lendHand(state, b.id);
    cancelImprovement(state, b.id);
    expect(state.coins).toBe(coins);
  });

  it('makes no work more than a third shorter', () => {
    const state = village(LAST_ERA - 1);
    catchUp(state);
    state.population = 1000;
    state.happiness = 100;
    state.coins = 1e7;
    for (const what of STORES) state[what] = 1e6;
    const hall = townHall(state)!;
    expect(upgradeBuilding(state, hall.id)).not.toBeNull();
    const total = improveTime(state, hall.improvement!.to);
    const from = state.time;
    while (state.time - hall.improvement!.startedAt < total) {
      lendHand(state, hall.id);
      state.time++;
    }
    expect(state.time - from).toBeGreaterThanOrEqual(total * (1 - HAND_SECONDS / HAND_GAP) - HAND_GAP);
    expect(state.time - from).toBeLessThan(total);
  });
});

describe('the stars of the town hall', () => {
  /** A village in the last age that has done every goal but the stars. */
  function done(): GameState {
    const state = village(LAST_ERA);
    state.quest = QUESTS.findIndex((q) => q.id === STARS[0]!.id);
    state.goalsPaid = QUESTS.slice(0, state.quest).map((q) => q.id);
    state.level = 20;
    return state;
  }

  it('are goals after everything else, one for each row of the table', () => {
    expect(QUESTS.slice(-STARS.length).map((q) => q.id)).toEqual(STARS.map((s) => s.id));
    expect(STARS.find((s) => s.ask === 'fish')!.need).toBe(FISH_ORDER.length);
    for (const star of STARS) if (star.ask === 'level') expect(star.need).toBeLessThanOrEqual(MAX_LEVEL);
  });

  it('come once each, stay for good, and make the villagers pay a little more', () => {
    const state = done();
    expect(currentQuest(state)!.quest.id).toBe('star_best');
    checkQuests(state);
    expect(hallStars(state)).toBe(0);
    const taxes = state.taxBonus;
    catchUp(state);
    const before = state.taxBonus;
    checkQuests(state);
    expect(hallStars(state)).toBe(1);
    expect(state.taxBonus).toBeCloseTo(before + STAR_TAXES);
    expect(taxes).toBeLessThanOrEqual(before);
    // Something new to improve does not take the star away.
    put(state, 'cottage');
    refreshCapacity(state);
    checkQuests(state);
    expect(hallStars(state)).toBe(1);

    state.level = MAX_LEVEL;
    state.stats.filled = 1e6;
    for (const kind of FISH_ORDER) state.waterside.book[kind] = 1;
    expect(fishKindsCaught(state)).toBe(FISH_ORDER.length);
    const coins = state.coins;
    checkQuests(state);
    expect(hallStars(state)).toBe(STARS.length);
    expect(state.coins - coins).toBe(STARS.slice(1).reduce((sum, s) => sum + s.reward, 0));
    checkQuests(state);
    expect(hallStars(state)).toBe(STARS.length);
  });

  it('are saved with the goals', () => {
    const state = done();
    catchUp(state);
    checkQuests(state);
    const loaded = deserialize(JSON.parse(JSON.stringify(serialize(state, 0))))!;
    expect(hallStars(loaded)).toBe(1);
    recompute(loaded);
    expect(loaded.taxBonus).toBeCloseTo(state.taxBonus);
  });

  it('are not for an earlier age', () => {
    const state = village(LAST_ERA - 1);
    catchUp(state);
    const [have] = QUESTS.find((q) => q.id === 'star_best')!.progress(state);
    expect(have).toBe(0);
  });

  it('stand on a hall that is the last there is', () => {
    expect(BUILDINGS[ERAS[LAST_ERA]!.hall].upgradeTo).toBeUndefined();
  });
});
