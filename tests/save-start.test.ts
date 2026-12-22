// A village that has only just begun must always load again, whatever hurries its batches.
import { describe, expect, it } from 'vitest';
import { deserialize, serialize } from '../src/sim/save';
import { stepEconomy } from '../src/sim/sim';
import { newGame } from '../src/sim/state';
import { localDays } from '../src/sim/weather';

const berries = (state: ReturnType<typeof newGame>) => state.buildings.filter((b) => b.kind === 'berry_bush');

describe('saving in the first minutes', () => {
  it('loads a new village that follows the clock, in every month', () => {
    for (let month = 0; month < 12; month++) {
      const state = newGame(101);
      expect(berries(state).length).toBeGreaterThan(0);
      for (let second = 0; second < 90; second++) {
        state.localClock = localDays(new Date(2027, month, 15, 12, 0, second));
        stepEconomy(state, 1);
      }
      const saved = JSON.parse(JSON.stringify(serialize(state, 0)));
      expect(deserialize(saved), `month ${month}`).not.toBeNull();
      expect(deserialize(saved, true), `month ${month}, from the cloud`).not.toBeNull();
    }
  });

  it('repairs a save whose batch began before the village', () => {
    const state = newGame(101);
    const bush = berries(state)[0]!;
    bush.batchStart = 5;
    const saved = JSON.parse(JSON.stringify(serialize(state, 0)));
    const row = saved.b.find((entry: number[]) => entry[0] === bush.id);
    expect(row[8]).toBe(5);
    row[8] = -0.3;
    const loaded = deserialize(saved);
    expect(loaded).not.toBeNull();
    expect(berries(loaded!)[0]!.batchStart).toBe(0);
  });
});
