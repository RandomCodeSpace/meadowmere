// A player who only does what the guide's hand points at (src/ui/guide.ts):
// the first quarter of an hour must never leave them without a next step while
// there is something to do, and must end in a village that grows.

import { describe, expect, it } from 'vitest';
import { groupOf } from '../src/sim/categories';
import { BUILDINGS, type BuildingKind } from '../src/sim/defs';
import { currentQuest } from '../src/sim/quests';
import {
  buyPlot, cropStage, harvestCrop, newGame, placeBuilding, plantCrop, plantError, produceReady, upgradeBuilding, waitsForRoom,
  type GameState,
} from '../src/sim/state';
import { startResearch } from '../src/sim/research';
import { giveRequest } from '../src/sim/requests';
import { swapWithMerchant } from '../src/sim/trade';
import { collectBatch } from '../src/sim/water';
import { handStep, siteFor, type GuideContext, type GuideStep } from '../src/ui/guide';
import { pass } from './helpers';

const MINUTES = 15;
/** What it takes to see the hand and tap there: a quick player, and one who looks about. */
const PACES = [2, 5];

/** Does what the hand asks for, as a tap in the game would. */
function obey(state: GameState, ctx: GuideContext, step: GuideStep): void {
  const rest = (): void => {
    ctx.tool = { type: 'none' };
    ctx.selected = null;
    ctx.sheet = null;
    ctx.plot = null;
  };
  switch (step.kind) {
    case 'tool':
      // With a strip open the way back to the tools is its close button.
      if (ctx.tool.type !== 'none') return rest();
      if (step.tool === 'orders') ctx.sheet = 'orders';
      else if (step.tool === 'seed') ctx.tool = { type: 'seed', crop: step.crop ?? 'wheat' };
      else ctx.tool = { type: 'build', kind: step.building ?? 'cottage' };
      return;
    case 'close': return rest();
    case 'tab':
      ctx.tool = { type: 'build', kind: (Object.keys(BUILDINGS) as BuildingKind[]).find((k) => BUILDINGS[k].category && groupOf(k).id === step.group)! };
      return;
    case 'card': ctx.tool = { type: 'build', kind: step.building }; return;
    case 'seed': ctx.tool = { type: 'seed', crop: step.crop }; return;
    case 'place': {
      const at = siteFor(state, step);
      expect(at && placeBuilding(state, step.building, at.x, at.y), `room for a ${step.building}`).toBeTruthy();
      return;
    }
    case 'tile': {
      const b = state.byId.get(step.id)!;
      if (cropStage(state, b) === 3 || produceReady(state, b)) {
        // Ready to gather: that puts away what is in hand.
        rest();
        if (b.kind === 'field') harvestCrop(state, b.id);
        else collectBatch(state, b.id);
      } else if (ctx.tool.type === 'seed' && !plantError(state, b, ctx.tool.crop)) plantCrop(state, b.id, ctx.tool.crop);
      else {
        rest();
        ctx.selected = b;
      }
      return;
    }
    case 'panel':
      if (step.act === 'buy') buyPlot(state, ctx.plot!);
      else if (step.act === 'plant') plantCrop(state, ctx.selected!.id, step.crop ?? 'wheat');
      else if (step.act === 'upgrade') upgradeBuilding(state, ctx.selected!.id);
      else if (step.act === 'research') expect(startResearch(state, step.tech!)).toBeTruthy();
      else throw new Error(`the hand points at ${step.act}`);
      return rest();
    case 'sheet':
      if (step.act === 'fill') expect(giveRequest(state, step.order!)).toBeTruthy();
      else swapWithMerchant(state);
      return;
    case 'plot': rest(); ctx.plot = step.plots[0]!; return;
    case 'wagon': rest(); ctx.sheet = 'merchant'; return;
  }
}

/** Something waits for a tap: a ripe crop or a full pen with room for it, or an empty field while food is wanted. (Fields may rest while coins are being saved: src/ui/guide.ts.) */
const waiting = (state: GameState): boolean => state.buildings.some((b) => ((b.kind === 'field' && !b.crop && state.food < state.storage * 0.75) || cropStage(state, b) === 3 || produceReady(state, b))
  && !waitsForRoom(state, b) && b.id >= state.wildBelow);

describe('following the hand', () => {
  for (const pace of PACES) for (const seed of [5, 7, 33, 101, 404, 2024]) {
    it(`leads village ${seed} through its first quarter of an hour without a pause, at ${pace} seconds a tap`, () => {
      const state = newGame(seed);
      const ctx: GuideContext = { tool: { type: 'none' }, selected: null, sheet: null, plot: null };
      const log: string[] = [];
      /** Seconds without a step, while something waits for a tap and at all, and the longest of each. */
      let silent = 0;
      let longest = 0;
      let quiet = 0;
      let quietest = 0;
      let most = 0;
      let last = '';
      let turns = 0;
      while (state.time < MINUTES * 60) {
        const step = handStep(state, ctx);
        // Never led into hunger: nobody who moved in leaves again.
        expect(state.food, log.slice(-8).join('\n')).toBeGreaterThan(0);
        expect(state.population).toBeGreaterThanOrEqual(most);
        most = state.population;
        const goal = currentQuest(state)?.quest.id ?? '';
        if (!step) {
          silent = waiting(state) ? silent + 1 : 0;
          longest = Math.max(longest, silent);
          quietest = Math.max(quietest, ++quiet);
          pass(state, 1);
          if (log.at(-1)?.startsWith('...') !== true) log.push(`... ${goal}`);
          continue;
        }
        expect(step.text.split(' ').length, step.text).toBeLessThanOrEqual(5);
        silent = quiet = 0;
        // Never round in circles, opening and closing the same thing: soon something in the village must change.
        const village = [goal, state.rev, ...Object.values(state.stats)].join();
        turns = village === last ? turns + 1 : 0;
        last = village;
        expect(turns, log.slice(-6).join('\n')).toBeLessThan(6);
        log.push(`${Math.floor(state.time / 60)}:${String(Math.floor(state.time % 60)).padStart(2, '0')} ${goal}: ${step.kind} ${step.text}`);
        obey(state, ctx, step);
        pass(state, pace);
      }
      expect(longest).toBeLessThanOrEqual(5);
      // Everything grows and nobody wants anything: soon something ripens.
      expect(quietest).toBeLessThanOrEqual(40);
      expect(state.population).toBeGreaterThanOrEqual(8);
    });
  }
});
