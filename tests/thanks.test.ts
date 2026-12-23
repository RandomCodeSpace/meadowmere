// A villager says thank you when a while went by without a goal paid or a level, for what the player did in it.

import { expect, it } from 'vitest';
import { THANKS_COINS, THANKS_LAST_ERA, THANKS_MINUTES } from '../src/sim/defs';
import { deserialize, serialize } from '../src/sim/save';
import { addXp, newGame, type GameState } from '../src/sim/state';
import { stepThanks, thanksFrom } from '../src/sim/thanks';
import { spawnCitizen } from '../src/sim/citizens';
import { put } from './helpers';

const WHILE = THANKS_MINUTES * 60;

function village(): GameState {
  const state = newGame(7);
  const home = put(state, 'cottage');
  home.residents = 2;
  for (let i = 0; i < 2; i++) spawnCitizen(state, home);
  state.time = 1000;
  state.events.length = 0;
  stepThanks(state);
  return state;
}
const thanks = (state: GameState): GameState['events'] => state.events.filter((e) => e.type === 'thanks');

it('comes after six minutes without a reward, from somebody who lives there, for what was done most', () => {
  const state = village();
  const { coins } = state;
  state.stats.harvested += 4;
  state.waterside.caught++;
  state.time += WHILE - 1;
  stepThanks(state);
  expect(thanks(state)).toEqual([]);
  state.time++;
  stepThanks(state);
  expect(thanks(state)).toEqual([{ type: 'thanks', citizen: expect.any(Number), what: 'the bread', coins: THANKS_COINS }]);
  expect(state.citizens.map((c) => c.id)).toContain((thanks(state)[0] as { citizen: number }).citizen);
  expect(state.coins).toBe(coins + THANKS_COINS);
  // Then the while begins again.
  state.stats.filled++;
  state.time += WHILE - 1;
  stepThanks(state);
  expect(thanks(state)).toHaveLength(1);
});

it('comes from somebody who is out of doors, where the player sees them wave', () => {
  const state = village();
  for (const out of state.citizens) {
    for (const c of state.citizens) c.hidden = c !== out;
    state.events.length = 0;
    state.stats.harvested++;
    state.time += WHILE;
    stepThanks(state);
    expect(thanks(state)).toMatchObject([{ citizen: out.id }]);
  }
});

it('never thanks for nothing: it waits until something is done', () => {
  const state = village();
  state.time += 3 * WHILE;
  stepThanks(state);
  expect(thanks(state)).toEqual([]);
  state.stats.filled++;
  stepThanks(state);
  expect(thanks(state)).toMatchObject([{ what: 'your help' }]);
});

it('starts anew with a goal paid or a level', () => {
  const state = village();
  state.stats.harvested++;
  state.time += WHILE - 10;
  addXp(state, 100);
  expect(state.level).toBeGreaterThan(1);
  stepThanks(state);
  state.stats.harvested++;
  state.time += WHILE - 10;
  state.goalsPaid.push('well');
  stepThanks(state);
  state.time += WHILE - 10;
  stepThanks(state);
  expect(thanks(state)).toEqual([]);
});

it('belongs to the first ages', () => {
  const state = village();
  state.era = THANKS_LAST_ERA + 1;
  state.stats.harvested++;
  state.time += 2 * WHILE;
  stepThanks(state);
  expect(thanks(state)).toEqual([]);
});

it('goes on over a save, and what was done before it is not thanked for', () => {
  const state = village();
  thanksFrom(state);
  state.time += WHILE - 60;
  state.stats.harvested++;
  const loaded = deserialize(JSON.parse(JSON.stringify(serialize(state, 0))))!;
  expect(loaded.thanks.since).toBe(state.thanks.since);
  loaded.time += 60;
  stepThanks(loaded);
  expect(thanks(loaded)).toEqual([]);
  loaded.stats.collected++;
  stepThanks(loaded);
  expect(thanks(loaded)).toHaveLength(1);
  // An older save says nothing of it: it begins when the village is opened.
  const { ty: _, ...older } = JSON.parse(JSON.stringify(serialize(state, 0)));
  expect(deserialize(older)!.thanks.since).toBe(state.time);
});
