// A player who only does what the guide's hand points at (src/ui/guide.ts):
// the first quarter of an hour must never leave them without a next step while
// there is something to do, and must end in a village that grows.

import { describe, expect, it } from 'vitest';
import { groupOf } from '../src/sim/categories';
import { BUILDINGS, REQUESTS, type BuildingKind } from '../src/sim/defs';
import { currentQuest } from '../src/sim/quests';
import {
  amountOf, buyPlot, cropStage, givesOf, harvestCrop, newGame, placeBuilding, plantCrop, plantError, produceReady, removeBuilding, roomFor, upgradeBuilding, waitsForRoom,
  type Building, type GameState,
} from '../src/sim/state';
import { startResearch } from '../src/sim/research';
import { giveRequest, requestsOf, wishSpots } from '../src/sim/requests';
import { swapWithMerchant } from '../src/sim/trade';
import { catchFish, collectBatch, fishNear } from '../src/sim/water';
import { handStep, siteFor, type GuideContext, type GuideStep } from '../src/ui/guide';
import { bringLoad } from './follower';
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
    ctx.label = false;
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
        // What grew wild has a label with its button, everything else a strip.
        if (b.id < state.wildBelow) ctx.label = b.id;
        else ctx.selected = b;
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
      if (step.act === 'bring') expect(bringLoad(state, step)).toBeGreaterThan(0);
      else if (step.act === 'fill') expect(giveRequest(state, step.order!)).toBeTruthy();
      else swapWithMerchant(state);
      return;
    case 'plot': rest(); ctx.plot = step.plots[0]!; return;
    case 'wagon': rest(); ctx.sheet = 'merchant'; return;
    case 'landmark': rest(); ctx.sheet = 'landmark'; return;
    case 'fish': rest(); expect(catchFish(state, fishNear(state, step.at[0]!.x, step.at[0]!.y, 1)!.place)).toBeTruthy(); return;
    case 'label': expect(removeBuilding(state, ctx.label as number)).toBeTruthy(); return rest();
  }
}

/** The goal waits for a pen or for potatoes that would find no room after this harvest: it leaves the room in the store to them. */
const leftForGoal = (state: GameState, b: Building): boolean => {
  const id = currentQuest(state)?.quest.id;
  const goal = id === 'collect5' ? (x: Building) => !x.crop && givesOf(x) === 'food' : id === 'harvest_season' ? (x: Building) => x.crop?.kind === 'potato' : null;
  return !!goal && givesOf(b) === 'food' && !goal(b) && state.buildings.some((x) => goal(x) && amountOf(b) + amountOf(x) > roomFor(state, 'food'));
};

/** Something waits for a tap: a ripe crop or a full pen with room for it, or an empty field while food is wanted. (Fields may rest while coins are being saved: src/ui/guide.ts.) */
const waiting = (state: GameState): boolean => state.buildings.some((b) => ((b.kind === 'field' && !b.crop && state.food < state.storage * 0.75) || cropStage(state, b) === 3 || produceReady(state, b))
  && !waitsForRoom(state, b) && b.id >= state.wildBelow && !leftForGoal(state, b));

/** Something the village can pay for now is wished for by a home with room beside it. */
const wishWaits = (state: GameState): boolean => requestsOf(state).some((w) => {
  const { ask } = REQUESTS[w.kind];
  return ask.do === 'place' && ask.kinds.some((k) => state.level >= BUILDINGS[k].level && state.era >= (BUILDINGS[k].era ?? 0) && state.coins >= BUILDINGS[k].cost
    && !BUILDINGS[k].wood && !BUILDINGS[k].stone && !!wishSpots(state, k, w.id)?.tiles.length);
});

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
          silent = waiting(state) || wishWaits(state) ? silent + 1 : 0;
          longest = Math.max(longest, silent);
          quietest = Math.max(quietest, ++quiet);
          pass(state, 1);
          if (log.at(-1)?.startsWith('...') !== true) log.push(`... ${goal}`);
          continue;
        }
        expect(step.text.split(' ').length, step.text).toBeLessThanOrEqual(5);
        silent = quiet = 0;
        // Why it leaves a ripe field: a word to read and no step. This player waits too.
        if (step.text.startsWith('Keep room for')) {
          pass(state, 1);
          continue;
        }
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
