// A player who knows nothing of the game and only does what the guide points at
// (src/ui/guide.ts), one tap every few seconds. When the guide points at nothing
// they put down what they hold and wait. For tests/first-minutes.test.ts.

import { BUILD_GROUPS } from '../src/sim/categories';
import { BUILDINGS, MAP_H, MAP_W, isKind, type BuildingKind } from '../src/sim/defs';
import { assignCrop } from '../src/sim/hands';
import { currentQuest } from '../src/sim/quests';
import { startResearch } from '../src/sim/research';
import { giveRequest } from '../src/sim/requests';
import { giveShip } from '../src/sim/ships';
import { step } from '../src/sim/sim';
import { bringTo, siteOf, siteOfGoal, takerOf } from '../src/sim/sites';
import {
  buyPlot, collectProduce, cropStage, harvestCrop, markCanal, placeBuilding, placementError, plantCrop, produceReady, removeBuilding, upgradeBuilding, waitsForRoom, type GameState,
} from '../src/sim/state';
import { fieldTaken } from '../src/sim/stroke';
import { caravanHere, fillOrder, swapWithMerchant } from '../src/sim/trade';
import { catchFish, fishNear } from '../src/sim/water';
import { handStep, siteFor, type GuideContext, type GuideStep } from '../src/ui/guide';

/** Seconds between two taps of somebody who reads along. */
const TAP_SECONDS = 2.5;

export interface Follower {
  state: GameState;
  ctx: GuideContext;
  nextTap: number;
}

export const follower = (state: GameState): Follower => ({ state, ctx: { tool: { type: 'none' }, selected: null, sheet: null, plot: null }, nextTap: 0 });

/** The free ground for a building nearest to where the guide wants it. */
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

/** A tap on the crate the hand points at, in the strip of the place it led to. Returns how much was brought. */
export function bringLoad(state: GameState, what: GuideStep & { kind: 'sheet' }): number {
  const kind = what.what ? takerOf(state, what.what)?.kind : siteOfGoal(state, currentQuest(state)?.quest);
  if (!kind) return 0;
  return bringTo(state, kind, what.what ?? siteOf(state, kind).crates.filter((c) => c.now > 0).at(-1)!.what);
}

/** Does what the guide points at. */
export function tap(p: Pick<Follower, 'state' | 'ctx'>, s: GuideStep): void {
  const { state } = p;
  const fields = state.stats.harvested + state.stats.planted;
  act(p, s);
  // As the game counts them: this player takes every field with a tap of its own.
  if (state.stats.harvested + state.stats.planted > fields) fieldTaken(state, 0);
}

function act(p: Pick<Follower, 'state' | 'ctx'>, s: GuideStep): void {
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
      // Where the hand itself puts it (`siteFor`); the nearest free ground when it knows none.
      const at = siteFor(state, s) ?? freePlace(state, s.building, s.near);
      if (!at) break;
      if (s.building === 'canal') markCanal(state, at.x, at.y);
      else placeBuilding(state, s.building, at.x, at.y);
      break;
    }
    case 'tile': {
      const b = state.byId.get(s.id)!;
      // What is ready to gather puts away what is in hand.
      if ((cropStage(state, b) === 3 || produceReady(state, b)) && !waitsForRoom(state, b)) {
        ctx.tool = { type: 'none' };
        if (!harvestCrop(state, b.id)) collectProduce(state, b.id);
      } else if (ctx.tool.type === 'seed') plantCrop(state, b.id, ctx.tool.crop);
      else if (isKind(b.kind, 'caravan_stop') && caravanHere(state)) ctx.sheet = 'orders';
      // What grew wild and a crop have a label with a button, everything else a strip.
      else if (b.crop || b.kind === 'rock' || b.kind.startsWith('tree_')) ctx.label = b.id;
      else ctx.selected = b;
      break;
    }
    case 'panel': {
      const id = ctx.selected?.id ?? 0;
      if (s.act === 'buy') buyPlot(state, ctx.plot!);
      else if (s.act === 'upgrade') upgradeBuilding(state, id);
      else if (s.act === 'plant') plantCrop(state, id, s.crop ?? 'wheat');
      else if (s.act === 'assign') assignCrop(state, id, s.crop ?? 'wheat');
      else if (s.act === 'research') startResearch(state, s.tech!);
      ctx.selected = null;
      ctx.plot = null;
      break;
    }
    case 'sheet': {
      if (s.act === 'tab') { ctx.sheet = s.tab!; break; }
      if (s.act === 'merchant-swap') swapWithMerchant(state);
      else if (s.act === 'bring') bringLoad(state, s);
      else if (s.act === 'ship') giveShip(state, s.order!);
      // The strip of wishes has the caravan's order too.
      else if (!giveRequest(state, s.order!)) fillOrder(state, s.order!);
      ctx.sheet = null;
      break;
    }
    case 'plot': ctx.plot = s.plots[0]!; break;
    case 'landmark': ctx.sheet = 'landmark'; break;
    case 'wagon': ctx.sheet = 'merchant'; break;
    case 'fish': catchFish(state, fishNear(state, s.at[0]!.x, s.at[0]!.y, 1)!.place); break;
    case 'label':
      if (s.act === 'open') ctx.selected = state.byId.get(ctx.label as number)!;
      else removeBuilding(state, ctx.label as number);
      ctx.label = false;
      break;
    case 'close': putAway(ctx); break;
  }
}

/** Puts down what is in hand and closes what is open. */
export const putAway = (ctx: GuideContext): void => { Object.assign(ctx, { tool: { type: 'none' }, selected: null, sheet: null, plot: null, label: false }); };

/** Lets a second of play go by, with a tap when it is time for one. Returns what the guide points at. */
export function follow(p: Follower): GuideStep | null {
  const { state, ctx } = p;
  const s = handStep(state, ctx);
  if (state.time >= p.nextTap) {
    p.nextTap = state.time + TAP_SECONDS;
    if (s) tap(p, s);
    else putAway(ctx);
  }
  for (let i = 0; i < 10; i++) step(state, 0.1);
  return s;
}
