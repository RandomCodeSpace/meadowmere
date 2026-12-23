// The seed that Plant and the hand suggest: by how long fields really rest until the player sows them again, in play time alone.

import { expect, it } from 'vitest';
import { CROPS, FIELD_REST_MOST, PATIENT_CROPS } from '../src/sim/defs';
import { deserialize, serialize } from '../src/sim/save';
import { seedFor, stepSeeds } from '../src/sim/seeds';
import { stepEconomy } from '../src/sim/sim';
import { TOWNHALL_X, TOWNHALL_Y, emptyState, harvestCrop, insertBuilding, limitOf, plantCrop, refreshCapacity, type Building, type GameState } from '../src/sim/state';
import { whyFirst } from '../src/ui/build';
import { handStep, type GuideContext } from '../src/ui/guide';

function village(): { state: GameState; field: Building } {
  const state = emptyState(5);
  state.water.fill(0);
  insertBuilding(state, 'townhall', TOWNHALL_X, TOWNHALL_Y);
  const field = insertBuilding(state, 'field', TOWNHALL_X + 6, TOWNHALL_Y);
  Object.assign(state, { coins: 1000, level: 5, food: 0 });
  refreshCapacity(state);
  return { state, field };
}

/** Sows wheat, comes back so many seconds after it is ripe, brings it in and sows again; `times` over. */
function play(state: GameState, field: Building, late: number, times = 25): void {
  for (let i = 0; i < times; i++) {
    plantCrop(state, field.id, 'wheat');
    field.crop!.plantedAt = state.time - CROPS.wheat.growTime - late;
    state.food = 0;
    expect(harvestCrop(state, field.id)).not.toBeNull();
  }
}

it('is none for a player who is there when crops are ripe, and takes longer the longer the fields rest', () => {
  const { state, field } = village();
  state.time = 5000;
  play(state, field, 3);
  expect(seedFor(state)).toBeNull();
  play(state, field, 40);
  expect(seedFor(state)).toBe('potato');
  play(state, field, 90);
  expect(seedFor(state)).toBe('corn');
  // Back at the fields in time, they have their quick wheat again.
  play(state, field, 3);
  expect(seedFor(state)).toBeNull();
});

it('is a crop the player can sow: opened, and paid for', () => {
  const { state } = village();
  state.fieldRest = FIELD_REST_MOST;
  state.level = CROPS.corn.level - 1;
  expect(seedFor(state)).toBe('potato');
  state.level = 1;
  expect(seedFor(state)).toBeNull();
  state.level = 5;
  state.coins = CROPS.corn.cost - 1;
  expect(seedFor(state)).toBe('potato');
  for (const [, crop] of PATIENT_CROPS) expect(CROPS[crop].growTime).toBeLessThanOrEqual(5 * 60);
});

it('one very long wait changes little, and closing the game changes nothing', () => {
  const { state, field } = village();
  state.time = 50_000;
  play(state, field, 3);
  play(state, field, 20_000, 1);
  expect(state.fieldRest).toBeLessThan(PATIENT_CROPS[0]![0]);
  const saved = JSON.parse(JSON.stringify(serialize(state, 0)));
  const loaded = deserialize({ ...saved, savedAt: 0 })!;
  expect(loaded.fieldRest).toBeCloseTo(state.fieldRest, 0);
  // A crop that was ripe when the game was closed has waited only as long as the village has lived since.
  plantCrop(loaded, loaded.buildings.find((b) => b.kind === 'field')!.id, 'wheat');
  const again = deserialize(JSON.parse(JSON.stringify(serialize(loaded, 1e12))))!;
  expect(again.time).toBe(loaded.time);
});

it('counts no rest while there is plenty of food: nothing is lost then', () => {
  const { state, field } = village();
  state.time = 5000;
  plantCrop(state, field.id, 'wheat');
  field.crop!.plantedAt = state.time - CROPS.wheat.growTime;
  harvestCrop(state, field.id);
  for (let i = 0; i < 600; i++) {
    state.food = limitOf(state, 'food');
    state.time++;
    stepSeeds(state);
  }
  state.time += 5;
  plantCrop(state, field.id, 'wheat');
  expect(state.fieldRest).toBeLessThan(1);
});

it('says what the player gains, with the real numbers', () => {
  expect(whyFirst('corn')).toBe(`Corn needs fewer taps: ${CROPS.corn.food} food from one harvest.`);
  expect(whyFirst('potato')).toBe(`Potatoes need fewer taps: ${CROPS.potato.food} food from one harvest.`);
  // For the same food it is true: more of it for each harvest than wheat gives.
  for (const [, crop] of PATIENT_CROPS) expect(CROPS[crop].food).toBeGreaterThan(CROPS.wheat.food);
});

it('is what the hand leads to, but a seed in hand is the player\'s choice', () => {
  const { state, field } = village();
  const ctx = (tool: GuideContext['tool']): GuideContext => ({ tool, selected: null });
  state.quest = 3;
  state.stats.planted = 5;
  insertBuilding(state, 'field', TOWNHALL_X + 8, TOWNHALL_Y);
  stepEconomy(state, 1);
  expect(handStep(state, ctx({ type: 'none' }))).toEqual({ kind: 'tool', tool: 'seed', text: 'Tap Plant' });
  state.fieldRest = 60;
  expect(handStep(state, ctx({ type: 'none' }))).toEqual({ kind: 'tool', tool: 'seed', crop: 'corn', text: 'Tap Plant' });
  expect(handStep(state, ctx({ type: 'seed', crop: 'wheat' }))).toMatchObject({ kind: 'tile', text: 'Tap to sow' });
  expect(handStep(state, { tool: { type: 'none' }, selected: field })).toMatchObject({ kind: 'panel', act: 'plant', crop: 'corn', text: 'Plant corn' });
});
