// A player who only follows the hand (tests/follower.ts) in two late cities with full stores and no Great Work begun:
// between two things done, the hand never comes back to what it pointed at already. tests/e2e/late-hand.spec.ts plays
// the same by taps on the screen.

import { expect, it } from 'vitest';
import { deserialize, type SaveData } from '../src/sim/save';
import { step } from '../src/sim/sim';
import { handStep } from '../src/ui/guide';
import green from './fixtures/green-city-late.json';
import sky from './fixtures/sky-city-late.json';
import { follower, putAway, tap } from './follower';
import { deeds } from './helpers';

it.each([['Green City', green], ['Sky City', sky]])('in a late %s every way the hand leads ends in something done, for ten minutes', (_, save) => {
  const p = follower(deserialize(save as unknown as SaveData)!);
  const { state, ctx } = p;
  const end = state.time + 600;
  /** Pointed at since the last thing done. */
  const shown = new Set<string>();
  const trail: string[] = [];
  let done = 0;
  while (state.time < end) {
    const s = handStep(state, ctx);
    if (s) {
      const key = JSON.stringify(s);
      expect(shown.has(key), `the hand comes back to ${key}:\n${trail.join('\n')}`).toBe(false);
      shown.add(key);
      trail.push(s.text);
      const id = s.kind === 'tile' ? s.id : ctx.selected?.id;
      const before = deeds(state, id);
      tap(p, s);
      if (deeds(state, id) !== before) {
        done++;
        shown.clear();
      }
    } else putAway(ctx);
    for (let i = 0; i < 25; i++) step(state, 0.1);
    state.events.length = 0;
  }
  expect(done, trail.join('\n')).toBeGreaterThan(10);
}, 60_000);
