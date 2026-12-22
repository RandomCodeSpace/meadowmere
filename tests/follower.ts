// A player who knows nothing of the game and only does what the guide points at
// (src/ui/guide.ts), one tap every few seconds. When the guide points at nothing
// they put down what they hold and wait. For tests/first-minutes.test.ts.

import { BUILD_GROUPS } from '../src/sim/categories';
import { BUILDINGS, MAP_H, MAP_W, type BuildingKind } from '../src/sim/defs';
import { currentQuest } from '../src/sim/quests';
import { startResearch } from '../src/sim/research';
import { canGive, giveRequest } from '../src/sim/requests';
import { step } from '../src/sim/sim';
import {
  buyPlot, collectProduce, cropStage, harvestCrop, markCanal, placeBuilding, placementError, plantCrop, produceReady, upgradeBuilding, type GameState,
} from '../src/sim/state';
import { swapWithMerchant } from '../src/sim/trade';
import { activeFish, catchFish, fishingSpot, type Fish } from '../src/sim/water';
import { handStep, type GuideContext, type GuideStep } from '../src/ui/guide';

/** Seconds between two taps of somebody who reads along. */
const TAP_SECONDS = 2.5;

export interface Follower {
  state: GameState;
  ctx: GuideContext;
  nextTap: number;
}

export const follower = (state: GameState): Follower => ({ state, ctx: { tool: { type: 'none' }, selected: null, sheet: null, plot: null }, nextTap: 0 });

/** The free place for a building nearest to where the guide puts it. */
function freePlace(state: GameState, kind: BuildingKind, near: { x: number; y: number }): { x: number; y: number } | null {
  const { w, h } = BUILDINGS[kind];
  let best: { x: number; y: number } | null = null;
  let bestD = Infinity;
  for (let y = 0; y <= MAP_H - h; y++) {
    for (let x = 0; x <= MAP_W - w; x++) {
      const d = (x + w / 2 - near.x) ** 2 + (y + h / 2 - near.y) ** 2;
      if (d >= bestD || placementError(state, kind, x, y) !== null) continue;
      best = { x, y };
      bestD = d;
    }
  }
  return best;
}

function tap(p: Follower, s: GuideStep): void {
  const { state, ctx } = p;
  switch (s.kind) {
    case 'tool':
      if (s.tool === 'orders') ctx.sheet = 'orders';
      // Tapping the tool in hand puts it away.
      else if (ctx.tool.type === s.tool) ctx.tool = { type: 'none' };
      else ctx.tool = s.tool === 'build' ? { type: 'build', kind: s.building! } : { type: 'seed', crop: s.crop ?? 'wheat' };
      break;
    case 'tab': ctx.tool = { type: 'build', kind: BUILD_GROUPS.find((g) => g.id === s.group)!.kinds[0]! }; break;
    case 'card': ctx.tool = { type: 'build', kind: s.building }; break;
    case 'seed': ctx.tool = { type: 'seed', crop: s.crop }; break;
    case 'place': {
      const at = freePlace(state, s.building, s.near);
      if (!at) break;
      if (s.building === 'canal') markCanal(state, at.x, at.y);
      else placeBuilding(state, s.building, at.x, at.y);
      break;
    }
    case 'tile': {
      const b = state.byId.get(s.id)!;
      // What is ready to gather puts away what is in hand.
      if (cropStage(state, b) === 3 || produceReady(state, b)) {
        ctx.tool = { type: 'none' };
        if (!harvestCrop(state, b.id)) collectProduce(state, b.id);
      } else if (ctx.tool.type === 'seed') plantCrop(state, b.id, ctx.tool.crop);
      else ctx.selected = b;
      break;
    }
    case 'panel': {
      const id = ctx.selected?.id ?? 0;
      if (s.act === 'buy') buyPlot(state, ctx.plot!);
      else if (s.act === 'upgrade') upgradeBuilding(state, id);
      else if (s.act === 'plant') plantCrop(state, id, s.crop ?? 'wheat');
      else if (s.act === 'research') startResearch(state, s.tech!);
      ctx.selected = null;
      ctx.plot = null;
      break;
    }
    case 'sheet': {
      if (s.act === 'merchant-swap') swapWithMerchant(state);
      else for (const { request } of state.requests.slots) if (request && canGive(state, request)) { giveRequest(state, request.id); break; }
      ctx.sheet = null;
      break;
    }
    case 'plot': ctx.plot = s.plots[0]!; break;
    case 'wagon': ctx.sheet = 'merchant'; break;
    case 'close': Object.assign(ctx, { tool: { type: 'none' }, selected: null, sheet: null, plot: null }); break;
  }
}

/** Taps a fish that swims near the jetty, which is all a goal about fish says. */
function tapFish(state: GameState): void {
  if (!currentQuest(state)?.quest.id.startsWith('fish')) return;
  const seen: Fish[] = [];
  const n = activeFish(state, seen);
  for (const f of seen.slice(0, n)) if (fishingSpot(state, f.x, f.y) && catchFish(state, f.place)) return;
}

/** Lets a second of play go by, with a tap when it is time for one. Returns what the guide points at. */
export function follow(p: Follower): GuideStep | null {
  const { state, ctx } = p;
  const s = handStep(state, ctx);
  if (state.time >= p.nextTap) {
    p.nextTap = state.time + TAP_SECONDS;
    if (s) tap(p, s);
    else {
      Object.assign(ctx, { tool: { type: 'none' }, selected: null, sheet: null, plot: null });
      tapFish(state);
    }
  }
  for (let i = 0; i < 10; i++) step(state, 0.1);
  return s;
}
