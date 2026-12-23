// A player who knows nothing of the game and only does what the guide points at
// (src/ui/guide.ts), one tap every few seconds. When the guide points at nothing
// they put down what they hold and wait. The tests play them, and `pnpm balance -- --followers`.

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
  buyPlot, collectProduce, cropStage, harvestCrop, isReady, markCanal, newGame, onWildLand, placeBuilding, placementError, plantCrop, produceReady, removeBuilding, upgradeBuilding, waitsForRoom, type GameState,
} from '../src/sim/state';
import { fieldTaken, strokeShown, strokeToShow } from '../src/sim/stroke';
import { caravanHere, fillOrder, swapWithMerchant } from '../src/sim/trade';
import { catchFish, fishNear } from '../src/sim/water';
import { fairMorningSeed } from '../src/sim/weather';
import { handStep, siteFor, type GuideContext, type GuideStep } from '../src/ui/guide';

/** Seconds between two taps of somebody who reads along. */
const TAP_SECONDS = 2.5;

export interface Follower {
  state: GameState;
  ctx: GuideContext;
  nextTap: number;
  /** The hand's lesson of the stroke: when it may show the next time, when the showing that runs is over, and how many there were. */
  lesson: { next: number; until: number; shown: number };
}

export const follower = (state: GameState): Follower => ({ state, ctx: { tool: { type: 'none' }, selected: null, sheet: null, plot: null }, nextTap: 0, lesson: { next: 0, until: 0, shown: 0 } });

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

/** True while the hand gives its lesson of the stroke, as `teach` in src/ui/guide.ts does. These players watch it, and go on tapping. */
function watches({ state, ctx, lesson }: Follower, now: number): boolean {
  if (now < lesson.until) return true;
  const free = !ctx.sheet && !ctx.selected && !ctx.label && (ctx.plot ?? null) === null && ctx.tool.type !== 'build';
  if (!free || now < lesson.next) return false;
  lesson.next = now + 0.5;
  if (!strokeToShow(state, ctx.tool.type === 'seed' ? ctx.tool.crop : null)) return false;
  lesson.until = now + 6;
  lesson.next = lesson.until + 20;
  if (++lesson.shown === 3) strokeShown(state);
  return true;
}

/** Lets a second of play go by, with a tap when it is time for one. Returns what the guide points at. This one knows the stroke: who does not is played by `playFollower`. */
export function follow(p: Follower): GuideStep | null {
  const { state, ctx } = p;
  state.strokeKnown = true;
  const s = handStep(state, ctx);
  if (state.time >= p.nextTap) {
    p.nextTap = state.time + TAP_SECONDS;
    if (s) tap(p, s);
    else putAway(ctx);
  }
  for (let i = 0; i < 10; i++) step(state, 0.1);
  return s;
}

/** Four who follow it, each at a pace of their own: seconds from tap to tap, and after `here` seconds of play they look away for `away`. */
export const FOLLOWERS = [
  { who: 'very quick', pace: 0.9, here: 1, away: 0 },
  { who: 'quick', pace: 2.5, here: 1, away: 0 },
  { who: 'very slow', pace: 10, here: 1, away: 0 },
  { who: 'looks away', pace: 3, here: 40, away: 60 },
] as const;

export interface FollowerRun {
  /** Minutes until the Village, and until the hand first showed the stroke; null when it did not come. */
  village: number | null;
  lesson: number | null;
  /** The minutes each goal stood, in the order they came up. */
  stood: Map<string, number>;
  /** Seconds without anything to eat. */
  hungry: number;
  /** The longest time, in seconds, in which something ripe had room in the store and the hand showed nothing; and the minute it ended. */
  silent: number;
  silentAt: number;
}

/** Nothing is open, something ripe has room, and the hand rests. */
const rests = ({ state, ctx }: Follower): boolean => !ctx.sheet && !ctx.selected && (ctx.plot ?? null) === null
  && state.producers.some((b) => !onWildLand(state, b) && isReady(state, b) && !waitsForRoom(state, b)) && !handStep(state, ctx);

/**
 * Plays new village number `n` until it is a Village, for so many minutes at most. The rules say when the lesson may be shown; on the screen a button or
 * a roof can be in front of the fields. `sees` false is a player for whom that is always so.
 */
export function playFollower({ pace, here, away }: (typeof FOLLOWERS)[number], n: number, minutes: number, sees = true): FollowerRun {
  const p = follower(newGame(fairMorningSeed(n * 7654321)));
  const { state, ctx } = p;
  const run: FollowerRun = { village: null, lesson: null, stood: new Map(), hungry: 0, silent: 0, silentAt: 0 };
  let quiet = 0;
  for (let tick = 0; tick < minutes * 600 && run.village === null; tick++) {
    const t = tick / 10;
    const goal = currentQuest(state)?.quest.id ?? '';
    run.stood.set(goal, (run.stood.get(goal) ?? 0) + 1 / 600);
    if (t % (here + away) < here) {
      if (sees && watches(p, t)) run.lesson ??= t / 60;
      else if (t >= p.nextTap) {
        p.nextTap = t + pace;
        const s = handStep(state, ctx);
        if (s) tap(p, s);
        else putAway(ctx);
      }
    }
    step(state, 0.1);
    state.events.length = 0;
    if (tick % 10 === 0) {
      if (state.food < 1 && state.population > 0) run.hungry++;
      quiet = t >= p.lesson.until && rests(p) ? quiet + 1 : 0;
      if (quiet > run.silent) Object.assign(run, { silent: quiet, silentAt: t / 60 });
    }
    if (state.era > 0) run.village = (tick + 1) / 600;
  }
  return run;
}
