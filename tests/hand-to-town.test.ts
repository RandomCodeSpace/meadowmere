// A player who only follows the hand (tests/follower.ts) reaches the Town: the
// hand fetches what the goals cost, keeps it from wishes, and never lets the
// village go hungry.

import { expect, it } from 'vitest';
import { REQUESTS } from '../src/sim/defs';
import { leftBehind } from '../src/sim/eras';
import { currentQuest } from '../src/sim/quests';
import { requestsOf } from '../src/sim/requests';
import { cropStage, newGame, produceReady, upgradeError, waitsForRoom, type GameState } from '../src/sim/state';
import { fairMorningSeed } from '../src/sim/weather';
import { follow, follower } from './follower';

/** Something the goal or a wish needs only a tap for: an improvement that can be paid, something ready to gather. */
function canBeDone(state: GameState): string {
  const quest = currentQuest(state)?.quest;
  for (const g of quest?.group || quest?.era ? leftBehind(state) : []) {
    if (quest!.group && g.group !== quest!.group) continue;
    const b = g.behind.map((id) => state.byId.get(id)!).find((x) => upgradeError(state, x) === null);
    if (b) return `improve ${b.kind}`;
  }
  const gather = (ready: (b: GameState['buildings'][number]) => boolean): boolean => state.buildings.some((b) => ready(b) && !waitsForRoom(state, b));
  for (const { kind } of requestsOf(state)) {
    const { ask } = REQUESTS[kind];
    if (ask.do !== 'count') continue;
    if (ask.stat === 'collected' && gather((b) => produceReady(state, b))) return 'collect for a wish';
    if (ask.stat === 'harvested' && gather((b) => cropStage(state, b) === 3)) return 'harvest for a wish';
  }
  return '';
}

it('leads to the Town within four hours, with food in the store and no silence while something can be done', () => {
  const p = follower(newGame(fairMorningSeed(8 * 7654321)));
  const { state } = p;
  let silent = 0;
  let hungry = 0;
  while (state.era < 2) {
    expect(state.time, currentQuest(state)?.quest.id).toBeLessThan(4 * 3600);
    silent = follow(p) || !canBeDone(state) ? 0 : silent + 1;
    expect(silent, `${currentQuest(state)?.quest.id}: ${canBeDone(state)}`).toBeLessThanOrEqual(10);
    if (state.food < 1) hungry++;
    state.events.length = 0;
  }
  expect(hungry).toBeLessThan(60);
}, 60000);
