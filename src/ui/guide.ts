// The first-time guide: a pulsing pointer on the next thing to tap, worked out
// from the current goal and what the player has open. It never blocks a touch
// (nothing here takes pointer events) and steps aside while the player is busy:
// during the first goals, and for a player who does what it says, it shows at
// once; after that only when the player has stopped for a moment or tapped the
// goal banner to ask.
//
// `guideStep` (the goal's next step) and `handStep` (that, or the work there is
// while the goal waits) are the pure part, tested in tests/guide.test.ts and,
// by a player who only follows, in tests/follow.test.ts; `Guide` puts it on screen.

import { icon } from '../icons';
import {
  BUILDINGS, CROPS, ERAS, GROUP_INFO, LANTERN_LEVEL, MAP_H, MAP_W, MOVE_IN_HAPPINESS, NEED_ORDER, NEED_WEIGHTS, PLOT_COUNT, PLOT_SIZE, REGION_INFO, REQUESTS, REQUEST_NEAR,
  MATERIALS, SEASONS, STORES, TECHS, TECH_ORDER, isKind, type BuildingDef, type BuildingKind, type CropKind, type Material, type NeedKind, type Region, type Stored, type TechKind,
} from '../sim/defs';
import { eraNeeds, leftBehind, populationCap, resourceInfo, type GroupState } from '../sim/eras';
import { HARBOUR_Y } from '../sim/coast';
import { missingNeed, roomForWork } from '../sim/places';
import { harbourOpen, harbourPlots } from '../sim/shore';
import { groupOf, isDecoration } from '../sim/categories';
import {
  bestSchool, buildTime, improveTime, known, nextTowards, openTechs, reasonText, researchError, researchLeft, researchWaits, schoolAge,
} from '../sim/research';
import { QUESTS, currentQuest, goalIndex, hallOf, isEraGoal, regionsOwned } from '../sim/quests';
import { requestsOf, type RequestView } from '../sim/requests';
import { siteOf, siteOfGoal, siteSpot, takerOf, type SiteKind } from '../sim/sites';
import { cropSeason, cropsIn, listWords } from '../sim/seasons';
import { seedFor } from '../sim/seeds';
import { shipsOf } from '../sim/ships';
import { STROKE_LEAST, strokeShown, strokeRoom, strokeToShow, type Stroke } from '../sim/stroke';
import { happinessTarget } from '../sim/sim';
import {
  WAGON_H, WAGON_W, canFill, caravanHere, caravanStop, cartSpot, merchantHere, swapError,
} from '../sim/trade';
import {
  amountOf, atBuildLimit, buildingAt, canPutUp, cropStage, defNow, givesOf, hasAdjacentWater, isReady, landError, limitOf, onWildLand, placementError, plotLand, plotRect, regionAt, roomFor,
  improvementCost, tileOwned, townHall, upgradeError, upgradePrice, waitsForRoom,
  type Building, type Cost, type GameState, centreOf, landLevel, landPrice,
} from '../sim/state';
import { activeFish, fishingSpot, type Fish } from '../sim/water';
import { seasonAt } from '../sim/weather';
import { withA } from '../sim/words';
import { formatTime, setText } from './dom';
import type { Tool } from './hud';
import { panelsNow } from './lazy';
import { hasMaterials, materialCost, materialSource } from './resources';
import type { SlideHand } from './slide';
import { stage, type StageRect } from './stage';
import { goalBox, progressBox, stripBox } from './strip';

export type GuideStep =
  /** A toolbar button. Seeds, when the goal wants a particular crop, open on it. */
  | { kind: 'tool'; tool: 'build' | 'seed' | 'orders'; text: string; crop?: CropKind; building?: BuildingKind }
  | { kind: 'tab'; group: string; text: string }
  | { kind: 'card'; building: BuildingKind; text: string }
  /** A seed card in the open seed menu. */
  | { kind: 'seed'; crop: CropKind; text: string }
  /** Free ground for `building`, found near `near` (tile units, and within `reach` tiles of it) where the player can see it. */
  | { kind: 'place'; building: BuildingKind; near: { x: number; y: number }; reach?: number; text: string }
  /** Something already on the map. */
  | { kind: 'tile'; id: number; text: string }
  /** A button in the open building or land panel; a seed button names its crop, a card of the school what it teaches. */
  | { kind: 'panel'; act: string; text: string; crop?: CropKind; tech?: TechKind }
  /** A button in an open strip: for a wish, a ship or the caravan's order, that one's; for a group over the strip, its `tab`. */
  | { kind: 'sheet'; act: string; order?: number; what?: Stored; tab?: string; text: string }
  /** The strip in the way of the next step: its close button. */
  | { kind: 'close'; text: string }
  /** Wild land for sale: the first of these plots that is in sight, nearest the town hall first. */
  | { kind: 'plot'; plots: number[]; text: string }
  /** The merchant's wagon, at this point on the ground (tile units). */
  | { kind: 'wagon'; x: number; y: number; text: string }
  /** Fish that can be caught now, each at its point of the water, the nearest to the town hall first. */
  | { kind: 'fish'; at: { x: number; y: number }[]; text: string }
  /** The button of the label that stands over something small. */
  | { kind: 'label'; act: string; text: string }
  /** A landmark or a Great Work. */
  | { kind: 'landmark'; x: number; y: number; text: string };

export interface GuideContext {
  tool: Tool;
  selected: Building | null;
  /** The sheet open over the map, if any: only steps inside a trading sheet show then. */
  sheet?: string | null;
  /** The plot of wild land whose panel is open, if any. */
  plot?: number | null;
  /** A label stands over something the player tapped: the hand waits while it is read. Over a building or a tree, its id. */
  label?: boolean | number;
  /** The wish the player asked to be shown ("Show me"): the hand leads to its end. */
  wish?: number;
}

/** The goals that ask for one building, and which building (`Quest.building`). */
const BUILD_GOALS: Readonly<Record<string, BuildingKind>> = Object.fromEntries(
  QUESTS.flatMap((q) => (q.building ? [[q.id, q.building]] : [])),
);

/** The owned water tile nearest the town hall, for something that must stand by the water; null when none is owned. */
function waterNearHall(state: GameState): { x: number; y: number } | null {
  const h = hall(state);
  const hx = h ? h.x + 1.5 : MAP_W / 2;
  const hy = h ? h.y + 1.5 : MAP_H / 2;
  let best: { x: number; y: number } | null = null;
  let bestD = Infinity;
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      if (!state.water[y * MAP_W + x] || !tileOwned(state, x, y)) continue;
      const d = (x + 0.5 - hx) ** 2 + (y + 0.5 - hy) ** 2;
      if (d < bestD) {
        bestD = d;
        best = { x: x + 0.5, y: y + 0.5 };
      }
    }
  }
  return best;
}

type RingRegion = Exclude<Region, 'valley'>;

/** The region a plot lies in, by the tile at its middle. */
function plotRegion(plot: number): Region {
  const r = plotRect(plot);
  return regionAt(r.x + Math.floor(r.w / 2), r.y + Math.floor(r.h / 2));
}

/** True when a building of `kind` can stand somewhere on this plot, whatever it costs. */
function fits(state: GameState, kind: BuildingKind, plot: number): boolean {
  const { x, y, w, h } = plotRect(plot);
  for (let ty = y; ty < y + h; ty++) for (let tx = x; tx < x + w; tx++) if (placementError(state, kind, tx, ty, true) === null) return true;
  return false;
}

/** Where the player owns land a building of a region can stand on: in the region, or for the harbour by the sea. Null when nowhere. */
function groundOf(state: GameState, kind: BuildingKind): { x: number; y: number } | null {
  const plot = harbourOpen(state, kind) ? harbourPlots(state).find((p) => fits(state, kind, p)) : undefined;
  if (plot !== undefined) {
    const r = plotRect(plot);
    return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
  }
  return ownedIn(state, kind);
}

/**
 * The middle of the owned plot nearest the town hall where a building of a region can stand, or null when there is none: a
 * caravan stop has to be by a road, and the plot at the corner of its region may have none.
 */
function ownedIn(state: GameState, kind: BuildingKind): { x: number; y: number } | null {
  const h = hall(state);
  const hx = h ? h.x + 1.5 : MAP_W / 2;
  const hy = h ? h.y + 1.5 : MAP_H / 2;
  let best: { x: number; y: number } | null = null;
  let bestD = Infinity;
  for (let plot = 0; plot < PLOT_COUNT; plot++) {
    if (!state.owned[plot] || plotRegion(plot) !== BUILDINGS[kind].region) continue;
    const r = plotRect(plot);
    const c = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
    const d = Math.hypot(c.x - hx, c.y - hy);
    if (d < bestD && fits(state, kind, plot)) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

/** Where the middle of a region's edge of the map is, to lead the player towards it. */
function regionMiddle(region: RingRegion): { x: number; y: number } {
  switch (region) {
    case 'hills': return { x: MAP_W / 2, y: 0 };
    case 'river': return { x: MAP_W, y: MAP_H / 2 };
    case 'forest': return { x: MAP_W / 2, y: MAP_H };
    case 'road': return { x: 0, y: MAP_H / 2 };
  }
}

/** Goals that come again with a bigger number share the beginning of their ids: "pop4" and "pop300" are both of the series "pop". */
const seriesOf = (id: string): string => /^([a-z]+)\d+$/.exec(id)?.[1] ?? '';

/** How many villagers a goal asks for, and how happy, if it does. */
function peopleGoal(id: string): { people: number; happy?: number } | null {
  if (id === 'happy80') return { people: 16, happy: 80 };
  if (id === 'happy90') return { people: 40, happy: 90 };
  return seriesOf(id) === 'pop' ? { people: Number(id.slice(3)) } : null;
}

/** True for a goal of learning something, whatever it is. */
const learnsAny = (id: string): boolean => id === 'research1' || seriesOf(id) === 'skills';
/** What can be learned now, or once the school is good enough for it. */
const learnable = (state: GameState): TechKind[] => {
  const open = openTechs(state);
  return open.length > 0 ? open : TECH_ORDER.filter((tech) => !known(state, tech) && TECHS[tech].age <= state.era + 1);
};

/**
 * A home with free beds that nobody will move into as things are. The village's
 * mood does not tell: it is that of those who live there. (A home just built
 * has no needs worked out yet, food among them.)
 */
const unwanted = (state: GameState): Building | undefined => state.buildings.find((b) => b.residents < (BUILDINGS[b.kind].housing ?? 0)
  && b.needs.food > 0 && b.happiness < MOVE_IN_HAPPINESS && happinessTarget(b.needs) < MOVE_IN_HAPPINESS && !onWildLand(state, b));

/** A home nobody wants, or one that says with a sign what it misses: the hand goes where the signs are. */
const wanting = (state: GameState): Building | undefined => unwanted(state)
  ?? state.buildings.find((b) => !!BUILDINGS[b.kind].housing && b.needs.food > 0 && !onWildLand(state, b) && missingNeed(b) !== null);

/** True when homes are not yet happy enough for such a goal, or for more villagers to move in. */
const unhappyFor = (state: GameState, goal: { happy?: number }): boolean => state.happiness < Math.max(MOVE_IN_HAPPINESS + 10, goal.happy ?? 0) || !!unwanted(state);

/** True while the current goal waits for happier homes: the mood strip says what they miss. */
export function goalMood(state: GameState): boolean {
  const people = peopleGoal(currentQuest(state)?.quest.id ?? '');
  return !!people && state.housing >= people.people && unhappyFor(state, people);
}

/** Food for this many meals of every villager (five minutes) stays in the store: the hand never leads into hunger. */
const MEALS = 10;
const hungry = (state: GameState, taken = 0): boolean => state.population > 0 && state.food - taken < state.population * MEALS;
/**
 * Food comes before a building; once the player has begun with one, only when half of that food is gone. With a slow player the
 * food swings round the line, and the hand went from Build to a ripe field and back for an hour.
 */
const foodFirst = (state: GameState, ctx: GuideContext): boolean => state.food < state.population * (ctx.tool.type === 'build' ? MEALS / 2 : MEALS);

/**
 * The first wish that can be granted and leaves the villagers enough to eat and
 * the goal its wood and stone. The one the player asked to be shown always can.
 */
const readyWish = (state: GameState, asked?: number | null): number | undefined => requestsOf(state).find((w) => w.give
  && (w.id === asked || (w.what === 'food' ? !hungry(state, w.need) : !w.what || !savedFor(state, w.what, w.need))))?.id;

const FREE: Cost = { coins: 0, wood: 0, stone: 0 };

/** What the next thing to pay for the current goal costs: a building, an improvement, a skill or the hall. What is brought to a landmark has no price: any load will do. */
function goalPrice(state: GameState): Cost {
  const quest = currentQuest(state)?.quest;
  if (!quest) return FREE;
  const kind = BUILD_GOALS[quest.id];
  if (kind) return priceOf(defNow(state, kind));
  const { order } = state.caravan;
  if (quest.id === 'caravan1' || seriesOf(quest.id) === 'caravans') return order && order.want !== 'food' ? { ...FREE, [order.want]: order.count } : FREE;
  const { improve } = quest;
  if (improve) {
    const b = nearest(state, (x) => isKind(x.kind, improve));
    return b && !b.improvement ? improvementCost(state, b.kind) : FREE;
  }
  if (learnsAny(quest.id)) return techPrice(state, learnable(state));
  if (quest.tech) return known(state, quest.tech) ? FREE : techPrice(state, [quest.tech]);
  const people = peopleGoal(quest.id);
  if (people) {
    if (state.housing + bedsComing(state) >= people.people) return FREE;
    if (!atBuildLimit(state, 'cottage')) return priceOf(defNow(state, 'cottage'));
    const home = nearest(state, (b) => moreBeds(state, b));
    return home ? improvementCost(state, home.kind) : FREE;
  }
  if (quest.group === undefined && hallOf(quest) === undefined && quest.id !== 'star_best') return FREE;
  for (const g of leftBehind(state)) {
    if (quest.group && g.group !== quest.group) continue;
    if (g.missing[0]) return priceOf(defNow(state, g.missing[0].kind));
    if (g.techs.length > 0 && !state.research) return techPrice(state, g.techs);
    const next = g.behind.map((id) => state.byId.get(id)!).find((b) => !b.improvement && !b.construction);
    if (next) return improvementCost(state, next.kind);
  }
  const top = hallOf(quest) !== undefined && townHall(state);
  return top && !top.improvement ? improvementCost(state, top.kind) : FREE;
}

const priceOf = (def: BuildingDef): Cost => ({ coins: def.cost, wood: def.wood ?? 0, stone: def.stone ?? 0 });

/** What the first of these skills waits for: its own price, or that of the better school it needs. */
function techPrice(state: GameState, wanted: readonly TechKind[]): Cost {
  const school = bestSchool(state);
  if (!school) return priceOf(defNow(state, 'school'));
  if (state.research || !wanted[0]) return FREE;
  const { age, coins, cost } = TECHS[nextTowards(state, wanted[0])];
  if (schoolAge(state) < age) return school.improvement ? FREE : improvementCost(state, school.kind);
  return { ...FREE, coins, [cost.what]: cost.amount };
}

/** True when the goal needs this wood or stone: it stays in the store, like the coins (see `workFlow`). */
const savedFor = (state: GameState, what: Material, need: number): boolean => state[what] - need < goalPrice(state)[what];
/** The same for all that something costs. */
const takesSaved = (state: GameState, cost: Partial<Cost>): boolean => MATERIALS.some((m) => !!cost[m] && savedFor(state, m, cost[m]!));

/** Goals before this one are the tutorial: the guide shows for them straight away. */
export const TUTORIAL_GOALS = QUESTS.findIndex((q) => q.id === 'harvest1') + 1;

const doneStep = (tool: Tool): GuideStep | null =>
  tool.type === 'none' ? null : { kind: 'tool', tool: tool.type, text: 'Tap to close' };

function centre(b: Building): { x: number; y: number } {
  const def = BUILDINGS[b.kind];
  return { x: b.x + def.w / 2, y: b.y + def.h / 2 };
}

function hall(state: GameState): Building | undefined {
  return townHall(state);
}

/** The building of `kinds` (with an optional test) nearest the town hall. */
function nearest(state: GameState, test: (b: Building) => boolean): Building | null {
  const h = hall(state);
  const hx = h ? h.x : MAP_W / 2;
  const hy = h ? h.y : MAP_H / 2;
  let best: Building | null = null;
  let bestD = Infinity;
  for (const b of state.buildings) {
    if (!test(b)) continue;
    const d = Math.abs(b.x - hx) + Math.abs(b.y - hy);
    if (d < bestD) {
      bestD = d;
      best = b;
    }
  }
  return best;
}

/**
 * Building one `kind`: the menu, its group, its card, and free ground for it.
 * With `by` it is for that home, within `reach` tiles (else as far as it
 * helps); null when there is no ground for it there.
 */
function buildFlow(state: GameState, ctx: GuideContext, kind: BuildingKind, by?: Building, reach?: number): GuideStep | null {
  const def = BUILDINGS[kind];
  const now = defNow(state, kind);
  if (state.level < def.level || state.era < (def.era ?? 0) || state.coins < now.cost || !hasMaterials(state, now) || (def.gift ? !canPutUp(state, kind) : !def.category || atBuildLimit(state, kind))) return null;
  if (state.sites.some((b) => b.construction?.kind === kind)) return null;
  const tool = ctx.tool;
  const within = by && { reach: reach ?? def.beautyRadius ?? def.waterRadius ?? def.marketRadius };
  if (by && !siteFor(state, { kind: 'place', building: kind, near: centre(by), ...within, text: '' })) return null;
  if (tool.type !== 'build') return ctx.selected ? null : { kind: 'tool', tool: 'build', building: kind, text: 'Tap Build' };
  const group = groupOf(kind);
  if (groupOf(tool.kind) !== group) return { kind: 'tab', group: group.id, text: `Open ${group.name}` };
  if (tool.kind !== kind) return { kind: 'card', building: kind, text: `Pick the ${now.name}` };
  // A well belongs by the homes it serves; a building of the outer regions in
  // its region; everything else near the town hall.
  const home = by ?? (kind === 'well' ? nearest(state, (b) => !!BUILDINGS[b.kind].housing) : null);
  const region = def.region ? groundOf(state, kind) : null;
  const water = !region && (def.beside === 'water' || def.onWater || kind === 'canal') ? waterNearHall(state) : null;
  const near = by ? centre(by) : region ?? water ?? (home ? centre(home) : hall(state) ? centre(hall(state)!) : { x: MAP_W / 2, y: MAP_H / 2 });
  const text = kind === 'canal' ? 'Mark this tile'
    : isEraGoal(state) ? 'Build the ' + now.name + ' first'
    : def.paint ? 'Tap, or drag for more' : 'Tap here to build';
  return { kind: 'place', building: kind, near, ...within, text };
}

/** The home a market belongs by, for it serves only those near it: one whose villager wishes for a market, else the one in the middle of them all. */
function servedHome(state: GameState, kind: BuildingKind): Building | undefined {
  if (!BUILDINGS[kind].marketRadius) return undefined;
  const wish = requestsOf(state).find((w) => { const { ask } = REQUESTS[w.kind]; return ask.do === 'need' && ask.need === 'market'; });
  const homes = state.buildings.filter((b) => !!BUILDINGS[b.kind].housing && !onWildLand(state, b));
  const far = (b: Building): number => homes.reduce((sum, o) => sum + Math.hypot(o.x - b.x, o.y - b.y), 0);
  return (wish && state.byId.get(wish.home)) ?? homes.reduce<Building | undefined>((best, b) => (best && far(best) <= far(b) ? best : b), undefined);
}

/** What gives homes each thing they can miss: the first of these that can be built now. */
const NEED_BUILDS: Record<NeedKind, readonly BuildingKind[]> = {
  food: ['field'], water: ['well'], jobs: ['market', 'coop', 'field'], market: ['market'], beauty: ['flowerbed', 'bush'],
};

/** Why the hand leads to a building when a home stands empty without it. */
const FOR_EMPTY: Record<NeedKind, string> = {
  food: 'Food for the empty home', water: 'Water for the empty home', jobs: 'Work for the empty home',
  market: 'Market for the empty home', beauty: 'Flowers for the empty home',
};

/** Making homes happier: building what they miss most, by the home that misses it most. One that stands empty or shows a sign comes first. */
function needFlow(state: GameState, ctx: GuideContext): GuideStep | null {
  const empty = unwanted(state);
  const first = empty ?? wanting(state);
  const homes = first ? [first] : state.buildings.filter((b) => BUILDINGS[b.kind].housing);
  const missing = NEED_ORDER.map((need) => ({
    need, lost: NEED_WEIGHTS[need] * homes.reduce((sum, b) => sum + 1 - b.needs[need], 0),
    home: homes.reduce<Building | undefined>((worst, b) => (worst && worst.needs[need] <= b.needs[need] ? worst : b), undefined),
  })).filter((m) => m.lost > 0.5).sort((a, b) => b.lost - a.lost);
  for (const { need, home } of missing) {
    for (const kind of NEED_BUILDS[need]) {
      const step = buildFlow(state, ctx, kind, home);
      if (step) return empty && step.kind === 'tool' ? { ...step, text: FOR_EMPTY[need] } : step;
    }
  }
  return null;
}

/**
 * The hall waits for villagers, and a home stands empty because nobody will move in: what that home lacks comes before the
 * harvest, or a slow player with a ripe field at every tap waits for ever. Food for five minutes comes first.
 */
function emptyFlow(state: GameState, ctx: GuideContext): GuideStep | null {
  return foodFirst(state, ctx) || !unwanted(state) ? null : needFlow(state, ctx);
}

/** Sowing an empty field: with `want`, that crop (an order asks for it); otherwise the seed in hand, or wheat. */
function plantFlow(state: GameState, ctx: GuideContext, want?: CropKind): GuideStep | null {
  const empty = nearest(state, (b) => isKind(b.kind, 'field') && !b.crop);
  if (!empty) return null;
  // The seed in hand is the player's choice; before that, the one that suits them.
  const pick = want ?? seedFor(state) ?? undefined;
  const crop = want ?? (ctx.tool.type === 'seed' ? ctx.tool.crop : pick ?? 'wheat');
  if (state.coins < CROPS[crop].cost || state.level < CROPS[crop].level) return null;
  if (ctx.tool.type !== 'seed') {
    // One field alone is quicker from its own strip: a tap on it, with whatever in hand, and a seed. (The first time shows where Plant is.)
    const alone = state.stats.planted > 0 && !ctx.selected && !state.buildings.some((b) => b !== empty && isKind(b.kind, 'field') && !b.crop);
    if (alone) return { kind: 'tile', id: empty.id, text: 'Tap the field' };
    if (ctx.selected?.id === empty.id) {
      return pick ? { kind: 'panel', act: 'plant', crop: pick, text: `Plant ${CROPS[pick].name.toLowerCase()}` } : { kind: 'panel', act: 'plant', text: 'Pick a seed' };
    }
    if (ctx.selected) return null;
    return pick ? { kind: 'tool', tool: 'seed', crop: pick, text: 'Tap Plant' } : { kind: 'tool', tool: 'seed', text: 'Tap Plant' };
  }
  if (ctx.tool.crop !== crop) return { kind: 'seed', crop, text: `Pick ${CROPS[crop].name}` };
  return { kind: 'tile', id: empty.id, text: 'Tap to sow' };
}

/**
 * Points at something on the map to tap, then at its panel button. Seeds or a
 * building in hand need not be put away first for what is ready to gather: the
 * tap does that by itself (`strokeStart` in main.ts).
 */
function gatherFlow(ctx: GuideContext, target: Building, act: string, text: string, button: string): GuideStep | null {
  if (ctx.selected?.id === target.id) return { kind: 'panel', act, text: button };
  // A field with a crop in it has a label first, with the way to its strip.
  if (ctx.label === target.id && target.crop && act !== 'harvest') return { kind: 'label', act: 'open', text: 'Tap for more' };
  if (ctx.tool.type !== 'none' && act !== 'harvest' && act !== 'collect') return doneStep(ctx.tool);
  if (ctx.selected) return null;
  return { kind: 'tile', id: target.id, text };
}

/**
 * Finding out one of these (or anything at all): a school first, then a better
 * one if they need it, then the research itself in the school's list. Nothing
 * to point at while something is being found out.
 */
function researchFlow(state: GameState, ctx: GuideContext, wanted: readonly TechKind[] = openTechs(state)): GuideStep | null {
  const school = bestSchool(state);
  if (!school) return ctx.sheet ? null : buildFlow(state, ctx, 'school');
  if (state.research) return ctx.sheet ? null : improveSchool(state, ctx, state.research.tech);
  const next = wanted.map((tech) => nextTowards(state, tech));
  const ready = next.find((tech) => researchError(state, tech) === null);
  if (ctx.sheet) return null;
  if (ready) {
    const step = gatherFlow(ctx, school, 'research', 'Tap the school', 'Study this');
    return step?.kind === 'panel' ? { ...step, tech: ready } : step;
  }
  return next.length > 0 ? improveSchool(state, ctx, next[0]!) : null;
}

/** The school's next improvement, when a technology waits for it. */
function improveSchool(state: GameState, ctx: GuideContext, tech: TechKind): GuideStep | null {
  const school = bestSchool(state);
  if (!school || schoolAge(state) >= TECHS[tech].age || upgradeError(state, school) !== null) return null;
  return gatherFlow(ctx, school, 'upgrade', 'Improve the school', 'Tap to improve');
}

/** Why nothing is being found out for one of these right now, in words. */
function researchWaiting(state: GameState, wanted: readonly TechKind[]): string {
  if (!bestSchool(state)) return goalNeeds(state, 'school') ?? '🏫 Build a school to research new skills.';
  const running = state.research;
  if (running && !researchWaits(state)) return `🏫 The school is working on ${TECHS[running.tech].name}: ${formatTime(Math.ceil(researchLeft(state)))} to go.`;
  const tech = running?.tech ?? (wanted[0] && nextTowards(state, wanted[0]));
  return tech ? `🏫 ${TECHS[tech].name}: ${reasonText(state, tech).toLowerCase() || 'start it at the school'}.` : '🏫 Research something at the school.';
}

function techFlow(state: GameState, ctx: GuideContext, tech: TechKind): GuideStep | null {
  if (!known(state, tech)) return researchFlow(state, ctx, [tech]);
  if (ctx.sheet) return null;
  if (tech === 'herders') return buildFlow(state, ctx, 'coop');
  if (ctx.selected && isKind(ctx.selected.kind, 'field')) return { kind: 'panel', act: 'assign', crop: 'wheat', text: 'Pick a crop to keep' };
  const field = nearest(state, (b) => isKind(b.kind, 'field'));
  return field ? gatherFlow(ctx, field, 'assign', 'Tap a field', 'Pick a crop to keep') : buildFlow(state, ctx, 'field');
}

/** Sowing an empty field, or building one first when the village has none (the player cleared them). */
function sowFlow(state: GameState, ctx: GuideContext, want?: CropKind): GuideStep | null {
  return plantFlow(state, ctx, want) ?? (state.buildings.some((b) => isKind(b.kind, 'field')) ? null : buildFlow(state, ctx, 'field'));
}

function harvestFlow(state: GameState, ctx: GuideContext): GuideStep | null {
  const may = gatherable(state);
  const ripe = nearest(state, (b) => isKind(b.kind, 'field') && may(b));
  if (ripe) return gatherFlow(ctx, ripe, 'harvest', 'Tap to harvest', 'Tap Harvest');
  if (state.buildings.some((b) => b.crop)) return null;
  return sowFlow(state, ctx);
}

/** Every field is taken: bringing in what is ripe makes room for the crop that is wanted. */
function freeField(state: GameState, ctx: GuideContext): GuideStep | null {
  const may = gatherable(state);
  const ripe = nearest(state, (b) => isKind(b.kind, 'field') && may(b));
  return ripe && gatherFlow(ctx, ripe, 'harvest', 'Tap to harvest', 'Tap Harvest');
}

/** Harvesting a crop the goal names: a ripe one, else sowing it. */
function cropFlow(state: GameState, ctx: GuideContext, want: CropKind): GuideStep | null {
  const may = gatherable(state);
  const ripe = nearest(state, (b) => b.crop?.kind === want && may(b));
  if (ripe) return gatherFlow(ctx, ripe, 'harvest', 'Tap to harvest', 'Tap Harvest');
  return state.buildings.some((b) => b.crop?.kind === want) ? null : sowFlow(state, ctx, want) ?? freeField(state, ctx);
}

/** Harvesting a crop in its season: a ripe one if there is one, else sowing the dearest one in season the player can. */
function seasonFlow(state: GameState, ctx: GuideContext): GuideStep | null {
  const season = seasonAt(state);
  const inSeason = (b: Building): boolean => !!b.crop && cropSeason(b.crop.kind, season) === 'best';
  const may = gatherable(state);
  const ripe = nearest(state, (b) => isKind(b.kind, 'field') && inSeason(b) && may(b));
  if (ripe) return gatherFlow(ctx, ripe, 'harvest', 'Tap to harvest', 'Tap Harvest');
  if (state.buildings.some(inSeason)) return null;
  // They can take their time to grow: something to eat comes first.
  if (hungry(state)) return harvestFlow(state, ctx);
  const want = cropsIn(season, 'best').filter((k) => CROPS[k].level <= state.level && CROPS[k].cost <= state.coins).pop();
  return want ? sowFlow(state, ctx, want) ?? freeField(state, ctx) : null;
}

// ---- While the goal waits --------------------------------------------------------

/** How many fields the hand asks for: these to begin with, and one more for every few villagers. */
const FIRST_FIELDS = 2;
const VILLAGERS_A_FIELD = 4;
/** Share of the store from which the hand lets fields rest while coins are being saved. */
const PLENTY = 0.75;
/** From this share of a store on the hand looks for a place that can use it: in the first age when the next harvest may find no room, later sooner. */
const NEARLY_FULL = 0.9;
const MUCH = 0.7;
/** And no more homes than fields can feed, with a player who does other things too. */
const VILLAGERS_FED = 3;
/** From this happiness on it leaves the homes as they are, and the coins in the purse: goals ask for more when it is time. */
const HAPPY = 70;

/** What the goal waits to gather, or null when that is nothing of its own kind. */
function goalHarvest(state: GameState): ((b: Building) => boolean) | null {
  switch (currentQuest(state)?.quest.id) {
    case 'collect5': return (b) => !b.crop && givesOf(b) === 'food';
    case 'harvest_season': return (b) => b.crop?.kind === 'potato';
    case 'harvest_season10': return (b) => !!b.crop && cropSeason(b.crop.kind, seasonAt(state)) === 'best';
    default: return null;
  }
}

/** Food that the smallest harvest the goal waits for brings, growing or ripe; 0 when it waits for none. */
function goalRoom(state: GameState): number {
  const first = goalHarvest(state);
  let least = Infinity;
  if (first) for (const b of state.buildings) if (first(b) && !onWildLand(state, b)) least = Math.min(least, amountOf(b));
  return least < Infinity ? least : 0;
}

/**
 * What the hand may lead to gathering now: ready, with room for it. Food that is not what the goal waits for leaves the room for
 * that, and for a moment for the row of ripe fields over which the hand shows the stroke. A quick player takes a small harvest as
 * soon as it fits, so with a full store there was never room for a bigger one: the potatoes of a goal stood ripe for eight minutes.
 * Every way of the hand to a harvest asks this, or one takes the room that another keeps.
 */
function gatherable(state: GameState): (b: Building) => boolean {
  const first = goalHarvest(state);
  const left = roomFor(state, 'food') - Math.max(strokeRoom(state), goalRoom(state));
  return (b) => isReady(state, b) && !waitsForRoom(state, b) && (givesOf(b) !== 'food' || !!first?.(b) || amountOf(b) <= left);
}

/** The hand leaves something ripe because the goal needs the room: it shows what for, or it looks as if it had forgotten the field. */
function roomFlow(state: GameState, ctx: GuideContext): GuideStep | null {
  const first = goalHarvest(state);
  const left = roomFor(state, 'food') - goalRoom(state);
  if (!first || !state.buildings.some((b) => !onWildLand(state, b) && isReady(state, b) && !waitsForRoom(state, b) && givesOf(b) === 'food' && !first(b) && amountOf(b) > left)) return null;
  const b = nearest(state, (x) => first(x) && !onWildLand(state, x));
  if (!b) return null;
  if (ctx.tool.type !== 'none') return doneStep(ctx.tool);
  const { name } = b.crop ? CROPS[b.crop.kind] : BUILDINGS[b.kind].produce!;
  return { kind: 'tile', id: b.id, text: `Keep room for the ${name.toLowerCase()}` };
}

/**
 * The work that is always there: gather what is ready, sow what stands empty,
 * give what a villager wishes for; then with coins to spare one more field while
 * the village has few, one more home when all beds are taken, and what homes
 * miss. Null when there is nothing to do but wait.
 */
function workFlow(state: GameState, ctx: GuideContext): GuideStep | null {
  const may = gatherable(state);
  const ready = nearest(state, (b) => !onWildLand(state, b) && may(b));
  if (ready) {
    return isKind(ready.kind, 'field') ? gatherFlow(ctx, ready, 'harvest', 'Tap to harvest', 'Tap Harvest') : gatherFlow(ctx, ready, 'collect', 'Tap to collect', 'Tap Collect');
  }
  // The coins the goal is saving for stay in the purse; but the homes and fields of a hamlet come before the coins for its hall.
  const id = currentQuest(state)?.quest.id ?? '';
  const price = BUILD_GOALS[id] || !hamlet(state) ? goalPrice(state) : FREE;
  const spare = state.coins - (seriesOf(id) === 'land' ? landPrice(state) : price.coins);
  // With a full store more food helps nobody; seeds cost coins too, so while they are being saved fields rest a little sooner.
  // But a field the player has opened for it is sown: what the hand began, it leads to the end.
  const begun = !!ctx.selected && isKind(ctx.selected.kind, 'field') && !ctx.selected.crop;
  if (begun || state.food < state.storage * (spare < 0 && price.coins ? PLENTY : 1)) {
    // The seed in hand; with little to eat the quickest, but for a player who is seldom there for it.
    const sow = plantFlow(state, ctx, hungry(state) && !seedFor(state) ? 'wheat' : undefined);
    if (sow) return sow;
  }
  // Wishes have a goal of their own first.
  if (state.stats.filled > 0 && readyWish(state)) return wishFlow(state, ctx);
  const fields = state.buildings.filter((b) => isKind(b.kind, 'field')).length;
  if (fields < FIRST_FIELDS + state.population / VILLAGERS_A_FIELD && spare >= defNow(state, 'field').cost + CROPS.wheat.cost) {
    const more = buildFlow(state, ctx, 'field');
    if (more) return more;
  }
  // No sooner than the player has met the first villagers, and never more than there is food for.
  if (state.quest < TUTORIAL_GOALS) return null;
  const want = wanting(state) && state.coins >= BUILDINGS.flowerbed.cost ? needFlow(state, ctx) : null;
  if (want) return want;
  if (hungry(state)) return wishFlow(state, ctx);
  // With a store nearly full of food there is enough for another family, whatever the fields give.
  const fed = state.food >= state.storage * PLENTY ? Infinity : fields * VILLAGERS_FED;
  // Who is told to save is not led to spend: while a hamlet saves for its hall, only the beds that hall needs, and the hand says so.
  const hallNeeds = hamlet(state) && hallOf(currentQuest(state)?.quest) !== undefined ? ERAS[state.era + 1]!.needs.population : Infinity;
  if (state.housing <= state.population && state.housing < Math.min(populationCap(state.era), fed, hallNeeds) && spare >= defNow(state, 'cottage').cost) {
    const home = buildFlow(state, ctx, 'cottage');
    if (home) return hallNeeds < Infinity ? forHall(home) : home;
  }
  const happier = state.happiness < HAPPY && spare >= BUILDINGS.flowerbed.cost ? needFlow(state, ctx) : null;
  // A wish costs little and pays it back.
  const more = happier ?? wishFlow(state, ctx) ?? clearFlow(state, ctx, price);
  if (more) return more;
  // While coins are being saved: fish bring some, and are there for a tap.
  return spare < 0 && state.buildings.some((b) => BUILDINGS[b.kind].fishing && !onWildLand(state, b)) ? fishFlow(state, ctx) : null;
}

/** Wood or stone missing for this price, from the trees and rocks on the village's land. */
function clearFlow(state: GameState, ctx: GuideContext, price: Cost): GuideStep | null {
  const short = MATERIALS.find((m) => state[m] < price[m]);
  if (!short) return null;
  const gives = (b: Building): boolean => b.id < state.wildBelow && (short === 'wood' ? b.kind.startsWith('tree_') : b.kind === 'rock') && !onWildLand(state, b);
  if (typeof ctx.label === 'number' && ctx.label) {
    const b = state.byId.get(ctx.label);
    if (b && gives(b)) return { kind: 'label', act: 'clear', text: 'Tap Clear' };
  }
  const wild = nearest(state, gives);
  if (!wild) return null;
  if (ctx.tool.type !== 'none') return doneStep(ctx.tool);
  return { kind: 'tile', id: wild.id, text: short === 'wood' ? 'A tree gives wood' : 'A rock gives stone' };
}

/** The wood or stone the goal is short of, from the building that has it ready. */
function fetchFlow(state: GameState, ctx: GuideContext): GuideStep | null {
  const price = goalPrice(state);
  const short = MATERIALS.find((m) => state[m] < price[m]);
  return short ? bringFlow(state, ctx, short, 'your goal') : null;
}

const hamlet = (state: GameState): boolean => state.era === 0;

/**
 * True while the player learns the village: until the first town hall, and on through the first goals of the Village up to its
 * school, because right after the hall a new player asks what comes now. Later the hand helps with goals, wishes and hunger only.
 */
const learning = (state: GameState): boolean => hamlet(state) || (state.era === 1 && state.quest <= SCHOOL_GOAL && !state.goalsPaid.includes('school'));
const SCHOOL_GOAL = QUESTS.findIndex((q) => q.id === 'school');

/**
 * What the hand points at: the next step of the goal, or while the goal waits
 * for something (a crop to ripen, villagers to come), the work that is always
 * there. With a strip in the way of that, its close button.
 */
export function handStep(state: GameState, ctx: GuideContext): GuideStep | null {
  // The map and moving buildings are no strips: there the hand rests.
  // The player reads how the phone did, and copies it: no hand at the button that closes it.
  if (ctx.sheet === 'phone-check') return null;
  if (ctx.sheet === 'other') return guideStep(state, ctx);
  // A Great Work in hand: where it fits.
  const room = ctx.tool.type === 'build' ? roomForWork(state, ctx.tool.kind) : null;
  if (room) return { kind: 'place', building: (ctx.tool as Extract<Tool, { type: 'build' }>).kind, near: room.at, text: 'Tap here to build' };
  const asked = ctx.wish ? requestsOf(state).find((w) => w.id === ctx.wish) : undefined;
  const lead = (c: GuideContext): GuideStep | null => (asked && oneWish(state, c, asked)) || guideStep(state, c) || idleStep(state, c);
  const step = lead(ctx);
  const open = !!ctx.sheet || !!ctx.selected || (ctx.plot ?? null) !== null;
  if (step && !(step.kind === 'tool' && open)) return step;
  if (!open) return learning(state) ? roomFlow(state, ctx) : null;
  if (ctx.sheet === 'orders' && readyWish(state, ctx.wish)) return wishFlow(state, ctx);
  // Something waits behind the open strip.
  return step || lead({ tool: { type: 'none' }, selected: null }) ? { kind: 'close', text: 'Tap to close' } : null;
}

/** What there is to do while the goal waits: while the player learns all the village's work, later that only while food is short, then what the goal is short of and what villagers wish for. */
function idleStep(state: GameState, ctx: GuideContext): GuideStep | null {
  const quest = currentQuest(state);
  // Done: the village is about to notice, and the next goal comes.
  if (quest && quest.current >= quest.target) return null;
  if ((ctx.plot ?? null) !== null) return null;
  // A wish leads to the merchant's strip, and on in it.
  if (ctx.sheet === 'merchant') return wishFlow(state, ctx);
  if (ctx.sheet) return fullFlow(state, ctx);
  // The player asked to be shown a wish, and it can be given.
  if (ctx.wish && readyWish(state, ctx.wish)) return wishFlow(state, ctx);
  if (quest && learning(state)) return (hamlet(state) ? null : fetchFlow(state, ctx)) ?? fullFlow(state, ctx) ?? workFlow(state, ctx);
  return (hungry(state) ? workFlow(state, ctx) : null) ?? fetchFlow(state, ctx) ?? fullFlow(state, ctx) ?? wishFlow(state, ctx);
}

// ---- Trading, land and the merchant ---------------------------------------------

/** What villagers wish for: hand over what is there, else the first that something can be done for now. */
function wishFlow(state: GameState, ctx: GuideContext): GuideStep | null {
  const wishes = requestsOf(state);
  const ready = readyWish(state, ctx.wish);
  if (ctx.sheet === 'orders') return ready ? { kind: 'sheet', act: 'fill', order: ready, text: 'Give it' } : null;
  if ((ctx.sheet && ctx.sheet !== 'merchant') || wishes.length === 0) return null;
  if (ready && !ctx.sheet) {
    if (ctx.tool.type !== 'none') return doneStep(ctx.tool);
    return ctx.selected ? null : { kind: 'tool', tool: 'orders', text: 'Tap for wishes' };
  }
  for (const wish of wishes) {
    const step = oneWish(state, ctx, wish);
    if (step) return step;
  }
  return null;
}

/** The next tap for one wish, to its very end; null when there is nothing to do for it but wait. */
function oneWish(state: GameState, ctx: GuideContext, wish: RequestView): GuideStep | null {
  const { ask } = REQUESTS[wish.kind];
  const home = state.byId.get(wish.home);
  // What the goal is saving for is not for a wish, but for one the player asked to be shown.
  const kept = (cost: Partial<Cost>): boolean => ctx.wish !== wish.id && takesSaved(state, cost);
  switch (ask.do) {
    case 'place':
    case 'need': {
      if (!home) return null;
      const kinds: readonly BuildingKind[] = ask.do === 'place' ? ask.kinds : ask.need === 'water' ? ['well'] : ['market'];
      // The one already in hand will do as well as the first.
      const held = ctx.tool.type === 'build' && kinds.includes(ctx.tool.kind) ? ctx.tool.kind : null;
      for (const kind of held ? [held, ...kinds] : kinds) {
        if (kept(priceOf(defNow(state, kind)))) continue;
        const step = buildFlow(state, ctx, kind, home, ask.do === 'place' ? REQUEST_NEAR : undefined);
        if (step) return step;
      }
      // No more of them may be built: the player who asked is led to moving the one there is, which costs nothing.
      if (ask.do === 'need' && ctx.wish === wish.id && atBuildLimit(state, kinds[0]!)) {
        const there = nearest(state, (b) => isKind(b.kind, kinds[0]!) && !onWildLand(state, b));
        return there && gatherFlow(ctx, there, 'move', `Tap the ${BUILDINGS[there.kind].name}`, 'Move it nearer');
      }
      return null;
    }
    // Only a tile that touches the house is a path to its door.
    case 'path': return home ? buildFlow(state, ctx, 'road', home, BUILDINGS[home.kind].w / 2 + 0.6) : null;
    case 'improve': {
      const b = state.byId.get(wish.building);
      return b && upgradeError(state, b) === null && !showsOrder(state, b) && !kept(improvementCost(state, b.kind)) ? gatherFlow(ctx, b, 'upgrade', `Improve the ${BUILDINGS[b.kind].name}`, 'Tap to improve') : null;
    }
    case 'assign': {
      const field = nearest(state, (b) => isKind(b.kind, 'field') && !b.assign && !onWildLand(state, b));
      if (ctx.selected && isKind(ctx.selected.kind, 'field')) return { kind: 'panel', act: 'assign', crop: 'wheat', text: 'Pick a crop to keep' };
      return field && gatherFlow(ctx, field, 'assign', 'Tap a field', 'Pick a crop to keep');
    }
    case 'count':
      switch (ask.stat) {
        case 'traded': {
          const { deal } = state.merchant;
          return deal && kept({ [deal.take]: deal.takes }) ? null : merchantFlow(state, ctx);
        }
        case 'caught': return ctx.sheet ? null : fishFlow(state, ctx);
        case 'seasonal': return ctx.sheet ? null : seasonFlow(state, ctx);
        case 'collected': return ctx.sheet ? null : penFlow(state, ctx);
        case 'harvested': return ctx.sheet ? null : harvestFlow(state, ctx);
        default: return null;
      }
    case 'bring': return bringFlow(state, ctx, wish.what!, 'a wish');
  }
}

/** Getting more of something into the store: from a building that has it ready, and food from the fields too. */
function bringFlow(state: GameState, ctx: GuideContext, what: Stored, whom: string): GuideStep | null {
  if (ctx.sheet) return null;
  const may = gatherable(state);
  const maker = nearest(state, (b) => BUILDINGS[b.kind].produce?.gives === what && may(b));
  if (maker) return gatherFlow(ctx, maker, 'collect', `Collect ${what} for ${whom}`, 'Tap Collect');
  if (what !== 'food') return null;
  const ripe = nearest(state, (b) => isKind(b.kind, 'field') && may(b));
  if (ripe) return gatherFlow(ctx, ripe, 'harvest', `Harvest for ${whom}`, 'Tap Harvest');
  // Already growing: nothing to do but wait for it.
  return state.buildings.some((b) => b.crop) ? null : sowFlow(state, ctx);
}

/** A pen or a workplace with something to collect and room for it. */
function penFlow(state: GameState, ctx: GuideContext): GuideStep | null {
  const may = gatherable(state);
  const pen = nearest(state, (b) => !b.crop && may(b));
  return pen ? gatherFlow(ctx, pen, 'collect', 'Tap to collect', 'Tap Collect') : null;
}

/** Catching a fish: somewhere to fish from first, then those that can be reached now, or of these only what is not in the fish book yet (`fresh`). They come and go: null while there is none. */
function fishFlow(state: GameState, ctx: GuideContext, fresh = false): GuideStep | null {
  if (!state.buildings.some((b) => BUILDINGS[b.kind].fishing && !onWildLand(state, b))) return buildFlow(state, ctx, 'jetty');
  const h = hall(state);
  const far = (f: Fish): number => Math.hypot(f.x - (h?.x ?? 0), f.y - (h?.y ?? 0));
  const here = shoal.slice(0, activeFish(state, shoal))
    .filter((f) => !(fresh && state.waterside.book[f.kind]) && fishingSpot(state, f.x, f.y)).sort((a, b) => far(a) - far(b));
  if (!here.length) return null;
  if (ctx.tool.type !== 'none') return doneStep(ctx.tool);
  return ctx.selected ? null : { kind: 'fish', at: here.map((f) => ({ x: f.x + 0.5, y: f.y + 0.5 })), text: 'Tap the fish' };
}
const shoal: Fish[] = [];

/** Plots of wild land that can be bought now, nearest the town hall first; empty when none can. */
export function buyablePlots(state: GameState): number[] {
  const h = hall(state);
  const hx = h ? h.x + 1.5 : MAP_W / 2;
  const hy = h ? h.y + 1.5 : MAP_H / 2;
  const out: { plot: number; d: number }[] = [];
  for (let plot = 0; plot < PLOT_COUNT; plot++) {
    if (landError(state, plot) !== null) continue;
    const r = plotRect(plot);
    out.push({ plot, d: Math.hypot(r.x + r.w / 2 - hx, r.y + r.h / 2 - hy) });
  }
  out.sort((a, b) => a.d - b.d || a.plot - b.plot);
  return out.map((p) => p.plot);
}

/**
 * Buying land: tap wild land beside the village, then Buy in its panel. With
 * `towards`, plots in that region come first, then the rest nearest to it, so
 * the pointer leads out to the region one plot at a time. A building of the
 * `harbour` is led to the sea, wherever that is nearest.
 */
function landFlow(state: GameState, ctx: GuideContext, towards?: RingRegion, harbour = false): GuideStep | null {
  let plots = buyablePlots(state);
  if (plots.length === 0) return null;
  const there = (plot: number): boolean => plotRegion(plot) === towards || (harbour && plotLand(state, plot) < PLOT_SIZE ** 2);
  if (towards) {
    const goal = harbour ? { x: state.coast[HARBOUR_Y]!, y: HARBOUR_Y } : regionMiddle(towards);
    const score = (plot: number): number => {
      const r = plotRect(plot);
      return (there(plot) ? 0 : 1000) + Math.hypot(r.x + r.w / 2 - goal.x, r.y + r.h / 2 - goal.y);
    };
    plots = [...plots].sort((a, b) => score(a) - score(b) || a - b);
  }
  // Buy only on a plot that can be bought; on any other, lead to one that can.
  if (ctx.plot !== undefined && ctx.plot !== null) {
    if (!plots.includes(ctx.plot)) return { kind: 'plot', plots, text: 'Tap land by the village' };
    const text = towards && !there(ctx.plot) ? 'Toward the ' + (harbour ? 'sea' : REGION_INFO[towards].name) : 'Tap to buy';
    return { kind: 'panel', act: 'buy', text };
  }
  if (ctx.sheet) return null;
  if (ctx.tool.type !== 'none') return doneStep(ctx.tool);
  if (ctx.selected) return null;
  return { kind: 'plot', plots, text: 'Tap the wild land' };
}

/** The travelling merchant, while he is here: his wagon, then what he will trade. */
function merchantFlow(state: GameState, ctx: GuideContext): GuideStep | null {
  // With too little of what he takes there is nothing to tap in his strip.
  if (!merchantHere(state) || swapError(state)) return null;
  if (ctx.sheet === 'merchant') return { kind: 'sheet', act: 'merchant-swap', text: 'Swap with him' };
  if (ctx.sheet) return null;
  if (ctx.tool.type !== 'none') return doneStep(ctx.tool);
  if (ctx.selected) return null;
  const spot = cartSpot(state);
  return spot ? { kind: 'wagon', x: spot.x + WAGON_W / 2, y: spot.y + WAGON_H / 2, text: 'Tap the wagon' } : null;
}

/** A caravan's order: its stop while one waits there, then Fill on the board. */
function caravanFlow(state: GameState, ctx: GuideContext): GuideStep | null {
  const stop = caravanStop(state);
  const order = state.caravan.order;
  if (!stop || !order || !caravanHere(state)) return null;
  if (!canFill(state, order)) return bringFlow(state, ctx, order.want, 'the caravan');
  if (ctx.sheet === 'orders') return { kind: 'sheet', act: 'fill', order: order.id, text: 'Fill the caravan' };
  if (ctx.sheet) return null;
  if (ctx.tool.type !== 'none') return doneStep(ctx.tool);
  return ctx.selected ? null : { kind: 'tile', id: stop.id, text: 'Tap the caravan' };
}

/** To the landmark or Great Work that goods can be brought to, and the crate that takes them (`what`, or any). */
function siteFlow(state: GameState, ctx: GuideContext, kind: SiteKind, what?: Stored): GuideStep | null {
  const { why, name } = siteOf(state, kind);
  if (why === 'place') return ctx.sheet ? null : buildFlow(state, ctx, kind as BuildingKind);
  const at = siteSpot(state, kind);
  if (!at || why !== null) return null;
  if (ctx.sheet === 'landmark') return { kind: 'sheet', act: 'bring', ...(what && { what }), text: 'Tap to bring it' };
  if (ctx.sheet) return null;
  if (ctx.tool.type !== 'none') return doneStep(ctx.tool);
  return ctx.selected ? null : { kind: 'landmark', ...at, text: `Tap the ${name}` };
}

/** A ship that takes goods: its card behind the wishes, to the button on it. */
function shipFlow(ctx: GuideContext, id: number): GuideStep | null {
  if (ctx.sheet === 'ships') return { kind: 'sheet', act: 'ship', order: id, text: 'Give it' };
  if (ctx.sheet === 'orders') return { kind: 'sheet', act: 'tab', tab: 'ships', text: 'Tap for ships' };
  if (ctx.sheet) return null;
  if (ctx.tool.type !== 'none') return doneStep(ctx.tool);
  return ctx.selected ? null : { kind: 'tool', tool: 'orders', text: 'A ship wants some' };
}

/**
 * A store that holds much, to where some of it can be brought, a ship first because it sails on: never food the villagers need, nor what the goal is
 * saving for. While the player learns the village only food, and later: the first wood and stone are for the next building.
 */
function fullFlow(state: GameState, ctx: GuideContext): GuideStep | null {
  const early = learning(state);
  for (const what of STORES) {
    if (state[what] < limitOf(state, what) * (early ? NEARLY_FULL : MUCH) || (early && what !== 'food')) continue;
    const stays = (n: number): boolean => (what === 'food' ? !hungry(state, n) : !savedFor(state, what, n));
    const ship = shipsOf(state).find((s) => s.give && s.what === what && stays(s.need));
    const toShip = ship ? shipFlow(ctx, ship.id) : null;
    if (toShip) return toShip;
    const site = takerOf(state, what);
    const trip = site ? siteOf(state, site.kind).crates.find((c) => c.what === what)!.now : 0;
    if (!stays(trip)) continue;
    const step = site && siteFlow(state, ctx, site.kind, what);
    if (step) return step;
  }
  return null;
}

const beds = (kind: BuildingKind | undefined): number => (kind && BUILDINGS[kind].housing) || 0;
/** Beds that the homes being built and improved will bring. */
const bedsComing = (state: GameState): number =>
  state.sites.reduce((sum, b) => sum + (b.improvement ? beds(b.improvement.to) - beds(b.kind) : beds(b.construction?.kind)), 0);
/** True for a home that has more beds once it is improved, and is not being worked on. */
const moreBeds = (state: GameState, b: Building): boolean =>
  beds(b.kind) > 0 && beds(BUILDINGS[b.kind].upgradeTo) > beds(b.kind) && !b.improvement && !b.construction && !onWildLand(state, b);

/** Room for so many villagers when no more homes may be built, or none can be paid: a home that has more beds once it is improved. */
function bedsFlow(state: GameState, ctx: GuideContext, wanted: number): GuideStep | null {
  if (state.housing + bedsComing(state) >= wanted) return null;
  const helps = (b: Building): boolean => moreBeds(state, b) && upgradeError(state, b) === null;
  const home = ctx.selected && helps(ctx.selected) ? ctx.selected : nearest(state, helps);
  return home && gatherFlow(ctx, home, 'upgrade', 'A better home has room', 'Tap to improve');
}

/** What the player should tap next for the current goal, or null when there is nothing to point at. */
export function guideStep(state: GameState, ctx: GuideContext): GuideStep | null {
  const quest = currentQuest(state);
  // Done, and only waiting for the village to notice and pay out.
  if (!quest || quest.current >= quest.target) return null;
  const id = quest.quest.id;

  switch (seriesOf(id)) {
    case 'orders': return wishFlow(state, ctx);
    case 'land': return landFlow(state, ctx);
    case 'skills': return researchFlow(state, ctx, learnable(state));
    case 'caravans': return caravanFlow(state, ctx);
    case 'fishbook': return ctx.sheet ? null : fishFlow(state, ctx, true);
  }
  switch (id) {
    case 'order1':
    case 'star_wishes':
      return wishFlow(state, ctx);
    case 'star_fish':
      return ctx.sheet ? null : fishFlow(state, ctx, true);
    case 'wilds':
    case 'regions4': {
      const owned = regionsOwned(state);
      const next = (['forest', 'river', 'hills', 'road'] as const).find((r) => !owned.has(r));
      return next ? landFlow(state, ctx, next) : null;
    }
    case 'caravan1':
      return caravanFlow(state, ctx);
    case 'merchant':
      return merchantFlow(state, ctx);
  }
  if (quest.quest.landmark) {
    const site = siteOfGoal(state, quest.quest);
    return site && siteFlow(state, ctx, site);
  }
  if (id === 'research1') return researchFlow(state, ctx, learnable(state));
  if (quest.quest.group === 'research') return researchFlow(state, ctx, missingTechs(state));
  if (quest.quest.tech) return techFlow(state, ctx, quest.quest.tech);
  // Every other goal happens on the map: nothing to point at while a sheet covers it, but for an order in the way of the goal.
  if (ctx.sheet === 'orders' && (quest.quest.group || hallOf(quest.quest) !== undefined || id === 'star_best')) {
    const stop = caravanStop(state);
    if (stop && showsOrder(state, stop) && leftBehind(state).some((g) => g.behind.includes(stop.id))) return caravanFlow(state, ctx);
  }
  if (ctx.sheet) return null;

  if (hallOf(quest.quest) !== undefined) return eraFlow(state, ctx);

  if (quest.quest.group || id === 'star_best') {
    const groups = leftBehind(state).filter((o) => id === 'star_best' || o.group === quest.quest.group);
    for (const { kind } of groups.flatMap((g) => g.missing)) {
      const step = buildFlow(state, ctx, kind);
      if (step) return step;
    }
    return improveFlow(state, ctx, groups);
  }

  if (quest.quest.improve) return improveOne(state, ctx, quest.quest.improve);

  const kind = BUILD_GOALS[id];
  // A building of the outer regions needs land there first.
  const region = kind ? BUILDINGS[kind].region : undefined;
  if (region && !groundOf(state, kind!)) return landFlow(state, ctx, region, harbourOpen(state, kind!));
  if (kind === 'canal' && diggingFromWater(state)) return null;
  if (kind) return buildFlow(state, ctx, kind, servedHome(state, kind)) ?? buildFlow(state, ctx, kind);

  switch (id) {
    case 'plant':
      return sowFlow(state, ctx);
    case 'harvest1':
    case 'harvest10':
      return harvestFlow(state, ctx);
    case 'harvest_season':
      return cropFlow(state, ctx, 'potato');
    case 'harvest_season10':
      return seasonFlow(state, ctx);
    case 'collect5':
      return penFlow(state, ctx);
    case 'fish1':
      return fishFlow(state, ctx);
    case 'lanterns':
      // Somewhere to float them from comes first: a jetty.
      return state.buildings.some((b) => !onWildLand(state, b) && BUILDINGS[b.kind].leisure) ? null : buildFlow(state, ctx, 'jetty');
  }

  const people = peopleGoal(id);
  if (people) {
    // Hungry villagers stop paying and nobody moves in: food first.
    if (foodFirst(state, ctx)) return harvestFlow(state, ctx);
    if (state.housing < people.people) return buildFlow(state, ctx, 'cottage') ?? bedsFlow(state, ctx, people.people);
    if (unhappyFor(state, people)) return needFlow(state, ctx);
  }
  return null;
}

/** Improving one building of `kind`, the nearest that can be; one is enough, and it takes a while. Without any, building it. */
function improveOne(state: GameState, ctx: GuideContext, kind: BuildingKind): GuideStep | null {
  if (state.sites.some((b) => b.improvement && isKind(b.kind, kind))) return null;
  if (!nearest(state, (b) => isKind(b.kind, kind))) return buildFlow(state, ctx, kind);
  const b = nearest(state, (x) => isKind(x.kind, kind) && upgradeError(state, x) === null);
  return b && gatherFlow(ctx, b, 'upgrade', `Improve the ${BUILDINGS[b.kind].name}`, 'Tap to improve');
}

/**
 * The tool that starts on the current goal, for a tap on the goal banner: the
 * build menu open at the right building, or seeds in hand. Null when the goal
 * is not about building or planting.
 */
export function goalTool(state: GameState): Tool | null {
  const step = guideStep(state, { tool: { type: 'none' }, selected: null });
  if (step?.kind !== 'tool' || step.tool === 'orders') return null;
  if (step.tool === 'seed') return { type: 'seed', crop: step.crop ?? 'wheat' };
  return step.building ? { type: 'build', kind: step.building } : null;
}

function diggingFromWater(state: GameState): boolean {
  for (const [tile, canal] of state.canals) {
    if (canal.phase === 'planned' && hasAdjacentWater(state, tile % MAP_W, Math.floor(tile / MAP_W))) return true;
  }
  return false;
}

/** On a goal tap only, find a legal site even if the shore or region is off screen. */
export function goalSite(state: GameState, kind: BuildingKind): { x: number; y: number } | null {
  const def = BUILDINGS[kind];
  if (!def.region && !def.beside && !def.onWater && kind !== 'canal') return null;
  const near = (def.region && groundOf(state, kind)) || waterNearHall(state);
  if (!near) return null;
  let best = Infinity;
  let site = null;
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const distance = (x + def.w / 2 - near.x) ** 2 + (y + def.h / 2 - near.y) ** 2;
      if (distance >= best || placementError(state, kind, x, y, true)) continue;
      if (kind === 'canal' && !hasAdjacentWater(state, x, y)) continue;
      best = distance;
      site = { x: x + def.w / 2, y: y + def.h / 2 };
    }
  }
  return site;
}

/**
 * Why the current goal's building cannot be built yet, in words for the
 * player ("The Market costs 250 🪙: 40 more to go"), or null when it can.
 */
export function goalBlocker(state: GameState): string | null {
  const quest = currentQuest(state);
  const kind = quest ? BUILD_GOALS[quest.quest.id] : undefined;
  return kind ? goalNeeds(state, kind) : null;
}

/** Why a building cannot be built yet, in words, or null when it can. */
function goalNeeds(state: GameState, kind: BuildingKind): string | null {
  if (kind === 'canal' && diggingFromWater(state)) return null;
  if (state.sites.some((b) => b.construction?.kind === kind)) return null;
  const def = BUILDINGS[kind];
  if (state.level < def.level) return `The ${def.name} opens at level ${def.level}`;
  if (state.era < (def.era ?? 0)) return `The ${def.name} opens in the ${ERAS[def.era!]!.name} era`;
  const now = defNow(state, kind);
  const short = Math.ceil(now.cost - state.coins);
  if (short > 0) return `The ${now.name} costs ${now.cost} 🪙: ${short} more to go`;
  for (const m of materialCost(now)) {
    const have = state[m.good];
    if (have < m.count) {
      const g = resourceInfo(m.good, state.era);
      return `The ${now.name} needs ${m.count} ${g.emoji} ${g.name.toLowerCase()} (have ${have}): ${materialSource(state, m.good)}`;
    }
  }
  return null;
}

/** A new home while coins are being saved for a hall: the hand says why at its first step. */
const forHall = (step: GuideStep): GuideStep => (step.kind === 'tool' ? { ...step, text: 'Beds for the new hall' } : step);

/**
 * Reaching the next era: the town hall when it can be raised, else the first
 * building the era asks for that can be built now. Waiting on villagers, what
 * an empty home lacks; on happiness, a level or coins, nothing to point at
 * (see `goalWaiting`).
 */
function eraFlow(state: GameState, ctx: GuideContext): GuideStep | null {
  const hall = townHall(state);
  if (!hall) return null;
  if (upgradeError(state, hall) === null) {
    const next = ERAS[state.era + 1];
    return gatherFlow(ctx, hall, 'upgrade', 'Raise the town hall', next ? `Become ${withA(next.name)}` : 'Tap to raise');
  }
  // What still has to be built first: improving takes time, and can go on beside it.
  const groups = leftBehind(state);
  for (const g of groups) {
    for (const { kind } of g.missing) {
      const def = BUILDINGS[kind];
      if (state.level < def.level || state.era < (def.era ?? 0)) continue;
      const step = def.region && !groundOf(state, kind) ? landFlow(state, ctx, def.region, harbourOpen(state, kind)) : buildFlow(state, ctx, kind);
      if (step) return def.housing ? forHall(step) : step;
    }
  }
  const people = ERAS[state.era + 1]?.needs.population ?? 0;
  if (state.population < people && groups.every((g) => g.ready >= g.total)) return emptyFlow(state, ctx);
  const techs = missingTechs(state);
  return (techs.length > 0 ? researchFlow(state, ctx, techs) : null) ?? improveFlow(state, ctx, groups);
}

/** The key technologies the next hall still asks for. */
const missingTechs = (state: GameState): TechKind[] => leftBehind(state).find((g) => g.group === 'research')!.techs;

/** The caravan's stop shows its order for as long as one waits there, and its own strip only then: the order comes first. */
const showsOrder = (state: GameState, b: Building): boolean => isKind(b.kind, 'caravan_stop') && caravanHere(state);

/** The next building that is behind and can be improved now, the nearest to the hall first. */
function improveFlow(state: GameState, ctx: GuideContext, groups: readonly GroupState[]): GuideStep | null {
  for (const g of groups) {
    // One already picked is as good as the nearest.
    const ids = ctx.selected && g.behind.includes(ctx.selected.id) ? [ctx.selected.id, ...g.behind] : g.behind;
    for (const id of ids) {
      const b = state.byId.get(id)!;
      if (upgradeError(state, b) !== null) continue;
      if (showsOrder(state, b)) {
        const step = caravanFlow(state, ctx);
        if (step) return step;
        continue;
      }
      return gatherFlow(ctx, b, 'upgrade', `Improve the ${BUILDINGS[b.kind].name}`, 'Tap to improve');
    }
  }
  return null;
}

/** What holds a group back, in words: what to build, what is being worked on, and what the next improvement still needs. */
function groupWaiting(state: GameState, g: GroupState): string {
  if (g.group === 'research') return researchWaiting(state, g.techs);
  const { emoji } = GROUP_INFO[g.group];
  const build = g.missing.map((m) => (m.count > 1 ? `${m.count} more of the ${defNow(state, m.kind).name}` : withA(defNow(state, m.kind).name)));
  if (build.length) return `${emoji} Still to build: ${listWords(build)}.`;
  const waiting = g.behind.map((id) => state.byId.get(id)!);
  const next = waiting.find((b) => !b.improvement && !b.construction);
  if (!next) return `🔨 The work goes on: ${waiting.length} still to finish.`;
  const to = BUILDINGS[BUILDINGS[next.kind].upgradeTo!];
  if (state.level < to.level) return `${emoji} The ${to.name} opens at level ${to.level}.`;
  const costs = [`${upgradePrice(state, next.kind)} 🪙`, ...materialCost(improvementCost(state, next.kind)).map((m) => `${m.count} ${resourceInfo(m.good, state.era).emoji}`)];
  return `${emoji} Improve each to the ${to.name}: ${costs.join(' and ')}. ${g.ready} of ${g.total} are ready.`;
}

/** What the next era still needs, in words, e.g. "Town needs: 55 villagers (41), a School". */
function eraWaiting(state: GameState): string {
  const next = ERAS[state.era + 1];
  if (!next) return `${ERAS[state.era]!.emoji} Your village is ${withA(ERAS[state.era]!.name)}.`;
  const missing = eraNeeds(state, state.era + 1).filter((n) => !n.met)
    .map((n) => (n.kind === 'group' ? `${n.text.toLowerCase()} (${n.have} of ${n.need})` : `${n.text} (${Math.floor(n.have)} now)`));
  const hall = townHall(state);
  if (hall?.improvement) return `🔨 The town hall is being raised. ${formatTime(improveTime(state, hall.improvement.to) - (state.time - hall.improvement.startedAt))} to go.`;
  if (missing.length === 0) return `${next.emoji} Tap the town hall, then raise it to become ${withA(next.name)}.`;
  return `${next.emoji} To become ${withA(next.name)}, the village needs ${missing.join(', ')}. Tap the town hall to see the list.`;
}

/** What the goal of restoring an old place or building a Great Work waits for. */
function siteWaiting(state: GameState): string {
  const kind = siteOfGoal(state, currentQuest(state)?.quest);
  if (!kind) return `🏛️ More old places open in the ${ERAS[state.era + 1]?.name ?? 'next era'}.`;
  const { name, why, reason, left } = siteOf(state, kind);
  if (why === 'working') return `🔨 Villagers are at work on the ${name}: ${formatTime(left)} to go.`;
  return `🔨 ${name}: ${reason.toLowerCase()}`;
}

/** What to tell a player who asks about a goal the guide has nothing to point at right now. */
export function goalWaiting(state: GameState): string {
  const id = currentQuest(state)?.quest.id ?? '';
  const group = currentQuest(state)?.quest.group;
  if (group) return groupWaiting(state, leftBehind(state).find((g) => g.group === group)!);
  if (isEraGoal(state)) return eraWaiting(state);
  if (id === 'canal' && diggingFromWater(state)) return '⛏️ Villagers will dig it, then it fills with water.';
  if (id === 'harvest_season10') {
    const season = SEASONS[seasonAt(state)];
    const best = cropsIn(season.kind, 'best').filter((k) => CROPS[k].level <= state.level);
    const names = listWords(best.map((k) => `${CROPS[k].emoji} ${CROPS[k].name.toLowerCase()}`));
    return best.length
      ? `${season.emoji} It is ${season.name.toLowerCase()}: ${names} thrive now. Harvest them before the season turns.`
      : `${season.emoji} Nothing you can grow thrives now. Plant shows each crop's season.`;
  }
  if (id.startsWith('harvest') || id === 'plant') {
    if (state.buildings.some((b) => b.crop)) return '🌾 Your crops are growing.';
    return '🌱 Build a field, then plant seeds in it.';
  }
  if (currentQuest(state)?.quest.landmark) return siteWaiting(state);
  if (id === 'collect5') return '🥚 The animals are busy. Come back soon.';
  if (learnsAny(id)) return researchWaiting(state, learnable(state));
  const improve = currentQuest(state)?.quest.improve;
  if (improve) {
    const { name, emoji, upgradeTo } = BUILDINGS[improve];
    const what = name.toLowerCase();
    const at = state.sites.find((b) => b.improvement && isKind(b.kind, improve))?.improvement;
    if (at) return `🔨 The ${what} is being improved: ${formatTime(improveTime(state, at.to) - (state.time - at.startedAt))} to go.`;
    const next = BUILDINGS[upgradeTo!];
    return state.level < next.level ? `${emoji} The ${next.name} opens at level ${next.level}.`
      : `${emoji} Tap the ${what} to improve it to the ${next.name}: ${upgradePrice(state, improve)} 🪙 and ${materialCost(improvementCost(state, improve)).map((m) => `${m.count} ${resourceInfo(m.good, state.era).emoji}`).join(' ')}.`;
  }
  const tech = currentQuest(state)?.quest.tech;
  if (tech) {
    if (!known(state, tech)) return researchWaiting(state, [tech]);
    if (tech === 'herders') return '🐔 Build a pen. What it makes is collected automatically.';
    return '🌱 Plant a crop or choose one in a field’s details to grow it again after each harvest.';
  }
  if (seriesOf(id) === 'fishbook' || id === 'star_fish') return '🎣 Look for a fish that is not in your book yet. Each kind has its hour and its weather.';
  if (id === 'fish1') {
    return '🎣 Tap a fish swimming near your jetty.';
  }
  if (id === 'lanterns') return `🏮 Lanterns float on some dry nights, from level ${LANTERN_LEVEL}.`;
  if (seriesOf(id) === 'land') {
    const price = `${landPrice(state)} 🪙`;
    return state.level < landLevel(state) ? `🪧 More wild land opens at level ${landLevel(state)}, for ${price}.`
      : state.coins < landPrice(state) ? `🪧 A plot of wild land costs ${price}. Save up for it.` : `🪧 Tap the wild land beside your village: ${price}.`;
  }
  if (id === 'order1' || id === 'star_wishes' || seriesOf(id) === 'orders') return '✉️ A villager with a bubble has a wish. Tap them to see it.';
  const kind = BUILD_GOALS[id];
  const site = kind ? state.sites.find((b) => b.construction?.kind === kind) : undefined;
  if (kind && site?.construction) {
    const total = buildTime(state, kind);
    const left = Math.max(0, total - (state.time - site.construction.startedAt));
    return `🚧 Your ${BUILDINGS[kind].name} is under construction (${formatTime(left)} left).`;
  }
  const region = kind ? BUILDINGS[kind].region : undefined;
  if (region && !groundOf(state, kind!)) {
    const price = `${landPrice(state)} 🪙 at level ${landLevel(state)}.`;
    if (harbourOpen(state, kind!)) return `🌊 Buy land by the sea first: ${price}`;
    return `${REGION_INFO[region].emoji} Buy land in the ${REGION_INFO[region].name} first: ${price}`;
  }
  if (id === 'wilds' || id === 'regions4') {
    return `🧭 Buy land on the way out of the valley: ${landPrice(state)} 🪙 at level ${landLevel(state)}.`;
  }
  if (id === 'caravan1' || seriesOf(id) === 'caravans') {
    return caravanHere(state)
      ? '🐫 A caravan waits at the stop. Fill its order.'
      : '🐫 A caravan comes about once an hour.';
  }
  if (id === 'merchant') return '🧳 The merchant comes every hour or two. Tap his wagon.';
  const people = peopleGoal(id);
  if (people && state.housing < people.people) {
    return state.sites.some((b) => BUILDINGS[b.improvement?.to ?? b.construction?.kind ?? b.kind].housing) ? '🔨 Villagers are at work on more beds.'
      : '🏡 Every bed will be taken. Improve your homes, or build one more.';
  }
  if (people) return '👋 Villagers move into happy homes with food in store.';
  if (id === 'star_best') return groupWaiting(state, leftBehind(state).find((g) => g.ready < g.total)!);
  if (id.startsWith('star_level')) return '⭐ Everything you do in the village brings experience.';
  return goalBlocker(state) ?? '🎯 This goal comes with time.';
}

type PlaceStep = Extract<GuideStep, { kind: 'place' }>;

/**
 * The free ground nearest to where a building belongs (tile of its corner)
 * that is `good`, with a tile of room around it where there is any. Shores and
 * regions leave less choice, and something pretty may stand right by a door.
 * A field goes right beside another: one stroke of the finger takes a row of
 * them (see src/sim/stroke.ts), and scattered over the village it takes none.
 */
export function siteFor(state: GameState, { building: kind, near, reach = Infinity }: PlaceStep, good: (x: number, y: number) => boolean = () => true): { x: number; y: number } | null {
  const def = BUILDINGS[kind];
  const cx = Math.round(near.x - def.w / 2);
  const cy = Math.round(near.y - def.h / 2);
  const close = !!def.region || !!def.beside || !!def.onWater || kind === 'canal' || isDecoration(kind);
  const isField = (b: Building | null): boolean => !!b && isKind(b.kind, 'field');
  const inRow = (x: number, y: number): boolean => [[-2, 0], [2, 0], [0, -2], [0, 2]].some(([dx, dy]) => {
    const b = buildingAt(state, x + dx!, y + dy!);
    return isField(b) && b!.x === x + dx! && b!.y === y + dy!;
  });
  // Rather among the houses than nowhere.
  return (isKind(kind, 'field') ? search(false, true) : null) ?? search(close) ?? (close ? null : search(true));

  function search(close: boolean, row = false): { x: number; y: number } | null {
    for (let r = 0; r <= 12; r++) {
      for (let y = cy - r; y <= cy + r; y++) {
        for (let x = cx - r; x <= cx + r; x++) {
          if (Math.max(Math.abs(x - cx), Math.abs(y - cy)) !== r || placementError(state, kind, x, y) !== null) continue;
          if (Math.hypot(x + def.w / 2 - near.x, y + def.h / 2 - near.y) > reach) continue;
          let clear = true;
          for (let ty = y - 1; ty <= y + def.h && clear && !close; ty++) {
            for (let tx = x - 1; tx <= x + def.w && clear; tx++) {
              const by = buildingAt(state, tx, ty);
              if (by && !(row && isField(by))) clear = false;
            }
          }
          if (!clear || (row && !inRow(x, y)) || (kind === 'canal' && !hasAdjacentWater(state, x, y)) || !good(x, y)) continue;
          return { x, y };
        }
      }
    }
    return null;
  }
}

// ---- On screen ------------------------------------------------------------------

interface Projector {
  groundToScreen(x: number, y: number, height?: number, out?: { x: number; y: number }): { x: number; y: number };
  /** The first of these points of the water that a finger reaches, or that is off the screen; null when all are hidden. */
  openWater(state: GameState, points: readonly { x: number; y: number }[]): { x: number; y: number } | null;
  /** A point of a building that a finger really reaches as things stand (tiles, and height), or its top when all of it is hidden. */
  pointOn(state: GameState, b: Building): { x: number; y: number; h: number };
  /** What a finger finds at a point of the screen. */
  pickBuilding(sx: number, sy: number, state: GameState): { building: Building | null };
}

/** How long the player must pause, after the tutorial goals, before the pointer offers help. */
const IDLE_MS = 5000;
/** The same while the player may be reading: a label, or a strip whose close button is next. */
const READ_MS = 9000;
/** And while they look through Build or Plant, which they opened themselves; only in the first era. */
const LOOK_MS = 15000;
/** A press this near (pixels) to what the hand points at is taken as following it. */
const FOLLOW_REACH = 60;
/** The hand teaches the stroke in so many showings at most, this long after the last press and after the showing before. */
const SHOWINGS = 3;
const LESSON_MS = 1500;
const LESSON_GAP_MS = 20_000;
/** How long what the hand points at may be out of sight before it points at the way there. */
const LOST_MS = 1200;
/** The hand's size on the stage (34 px type) and how far it bobs (styles.css, #guide .hand and guide-down). */
/** True for a button that says itself what it does ("Give", "Raise"): with a word of its own. A price or a time ("48.0k", "2m") is none. */
export const saysItself = (text: string): boolean => /\p{L}{3,}/u.test(text);
/** Their words are a name, not what a tap does: the goal, and a skill to study. */
const NAMES = '#quest, .study';
const HAND_H = 34;
const HAND_W = 47;
const HAND_BOB = 8;

function stepKey(step: GuideStep | null): string {
  if (!step) return '';
  switch (step.kind) {
    case 'tool': return `tool:${step.tool}`;
    case 'tab': return `tab:${step.group}`;
    case 'card': return `card:${step.building}`;
    case 'place': return `place:${step.building}`;
    case 'tile': return `tile:${step.id}`;
    case 'panel': return `panel:${step.act}:${step.crop ?? step.tech ?? ''}`;
    case 'seed': return `seed:${step.crop}`;
    case 'sheet': return `sheet:${step.act}:${step.order ?? step.what ?? step.tab ?? ''}`;
    case 'close': return 'close';
    case 'plot': return 'plot';
    case 'wagon': return 'wagon';
    case 'fish': return 'fish';
    case 'label': return `label:${step.act}`;
    case 'landmark': return 'landmark';
  }
}

export class Guide {
  private root = document.createElement('div');
  private tip = document.createElement('div');
  private placeTip = document.createElement('div');
  private ui = document.getElementById('ui')!;
  private canvas = document.getElementById('game')!;
  private questEl = document.getElementById('quest');
  private panelEl = document.getElementById('panel');
  private paletteEl = document.getElementById('palette');
  private toolbarEl = document.getElementById('toolbar');
  private progressEl = document.getElementById('progress');

  private step: GuideStep | null = null;
  private key = '';
  /** Ground point the pointer follows, for steps on the map. */
  private ground: { x: number; y: number; h: number } | null = null;
  /** A free spot found for a 'place' step: tile of its corner. */
  private spot: { x: number; y: number } | null = null;
  private visible = false;
  private shownX = NaN;
  private shownY = NaN;
  /** Where the hand is: above the target pointing down, below it pointing up, or beside it pointing back. */
  private side: 'up' | 'down' | 'side' | 'side-left' = 'up';
  /** How far from the target's middle the hand starts, so it never lies on the target or the buttons beside it. */
  private reach = 18;
  /** How much further out its label is: over the tabs, when the hand points at a card below them. */
  private tipGap = 40;
  /** Below 1, the hand is shrunk by this much to fit between the goal and the menu (see `fitBelowTop`). */
  private tight = 1;
  private shownTight = NaN;
  private ringW = 56;
  private ringH = 56;
  private shownSide = '';
  private shownReach = NaN;
  private shownTipGap = NaN;
  private shownRingW = NaN;
  private shownRingH = NaN;
  /** Below the goal banner: the top of the map, for which side the hand goes. Measured when chrome changes. */
  private topLimit = 0;
  /** Top of the lowest menus: an open strip, or the tools. */
  private bottomLimit = 0;
  /** Where the interface stands over the map: the numbers along the top, the level and goal, the menus at the bottom. */
  private topBar: StageRect | null = null;
  private progress: StageRect | null = null;
  private menus: StageRect[] = [];
  private chromeKey = '';
  private chromeBaseKey = '';
  private lastSafeCheck = 0;
  private targetPosKey = '';
  private targetPos = { x: 0, y: 0, ok: false };
  private groundHitKey = '';
  private groundHitClear = false;
  private stepCacheState: GameState | null = null;
  private stepCacheKey = '';
  private stepCacheValue: GuideStep | null = null;
  private lastPress = performance.now();
  private asked = false;
  private pressing = false;
  private placeTipsLeft: number;
  private screen = { x: 0, y: 0 };
  /** Measured once per step, so the label can be kept on screen without layout reads per frame. */
  private tipWidth = 0;
  /** The button says itself what it does: only the ring and the hand. */
  private mute = false;
  private tipHeight = 0;
  /** Where the label goes when above (or below) the hand it would lie on the numbers or the goal: beside the hand. */
  private tipAt: '' | 'right' | 'left' = '';
  private tipShift = 0;
  private searchedAt = 0;

  constructor(private projector: Projector, placeTipsSeen: number, private onPlaceTip: () => void, onBuild: (kind: BuildingKind, x: number, y: number) => void) {
    this.placeTipsLeft = Math.max(0, 3 - placeTipsSeen);
    this.root.id = 'guide';
    this.root.hidden = true;
    this.root.setAttribute('aria-hidden', 'true');
    this.root.innerHTML = `<i class="ring"></i><span class="hand">${icon('glove')}</span>`;
    this.tip.className = 'tip';
    this.root.append(this.tip);
    this.placeTip.id = 'place-tip';
    this.placeTip.hidden = true;
    this.placeTip.textContent = 'Lift to build here. Slide onto the menu to cancel.';
    this.ui.append(this.root, this.placeTip);
    // A map tap can move the guide under the finger before Safari dispatches
    // its click. Only a press that started on this same prompt can place it.
    let pressed: ReturnType<Guide['preview']> = null;
    this.root.addEventListener('click', () => {
      const at = this.preview();
      const start = pressed;
      pressed = null;
      if (at && start && start.kind === at.kind && start.x === at.x && start.y === at.y) onBuild(at.kind, at.x, at.y);
    });
    document.addEventListener('pointerdown', (e) => {
      pressed = this.root.contains(e.target as Node) && e.isPrimary && e.button === 0 ? this.preview() : null;
      if (pressed) {
        this.follows = this.armed = true;
        return;
      }
      this.lastPress = performance.now();
      this.pressing = true;
      this.endLesson();
      this.follows = this.armed = false;
      if (this.visible) {
        const at = stage.fromPage(e.clientX, e.clientY, this.screen);
        this.follows = this.armed = Math.abs(at.x - this.lastX) < Math.max(FOLLOW_REACH, this.ringW / 2) && Math.abs(at.y - this.lastY) < Math.max(FOLLOW_REACH, this.ringH / 2);
      }
    }, { capture: true, passive: true });
    const up = (): void => {
      this.pressing = false;
    };
    document.addEventListener('pointerup', up, { capture: true, passive: true });
    document.addEventListener('pointercancel', () => { pressed = null; up(); }, { capture: true, passive: true });
  }

  /** The player asked (tapped the goal): show the pointer now, whatever the goal. */
  ask(): void {
    this.asked = true;
    this.lastPress = 0;
  }

  /** Steps aside at once, until the next `update`: something else has the player's eyes. */
  rest(): void {
    this.endLesson();
    this.visible = false;
    this.root.hidden = true;
  }

  /** For automated checks: what the pointer is showing. */
  get current(): GuideStep | null {
    return this.visible ? this.step : null;
  }

  /** True while the player follows the guide: in the first goals, or having asked by tapping the goal. */
  private leading = false;
  /** The last press was where the hand pointed: the next step shows at once. */
  private follows = false;
  /** Such a press can move the map once, to a next step that is out of sight (`followGuide` in main.ts). */
  armed = false;
  /** Something on the map the step points at that lies under a menu or off the screen, and since when. */
  private away: { x: number; y: number } | null = null;
  private hiddenSince = 0;

  /** The hand points at the goal's flag, as the way to a place that is out of sight: a tap there shows the place. */
  byGoal = false;

  /** Where the map must go for the player who follows: to where the next building belongs, or to what is out of sight; else null. */
  get lost(): { x: number; y: number } | null {
    if (!this.leading || this.pressing) return null;
    if (this.step?.kind === 'place') return this.spot ? null : this.step.near;
    return this.away;
  }

  /**
   * Works out the step and where it is. Call a few times a second, not every
   * frame. While the strip is about nothing on the map (`ctx.sheet`) only a step inside it shows.
   */
  update(state: GameState, ctx: GuideContext): void {
    const tutorial = state.quest < TUTORIAL_GOALS;
    const still = performance.now() - this.lastPress;
    const active = !this.pressing && (tutorial || still > IDLE_MS || this.asked || this.follows);
    this.leading = tutorial || this.asked || this.follows;
    if (!this.pressing) this.byGoal = false;
    if (this.teach(state, ctx)) {
      // One hand at a time.
      this.step = this.away = this.ground = null;
      this.key = '';
      this.visible = false;
      this.root.hidden = true;
      return;
    }
    let step: GuideStep | null = null;
    if (active && state.quest < QUESTS.length) {
      const toolKey = ctx.tool.type === 'build' ? `b:${ctx.tool.kind}` : ctx.tool.type === 'seed' ? `s:${ctx.tool.crop}` : ctx.tool.type;
      const st = state.stats;
      const cacheKey = `${state.rev}|${goalIndex(state)}|${state.level}|${Math.floor(state.coins)}|${state.wood}|${state.stone}|${state.population}|${Math.floor(state.time)}|${st.planted}|${st.harvested}|${st.filled}|${st.collected}|${st.upgraded}|${st.caravans}|${toolKey}|${ctx.selected?.id ?? 0}|${ctx.plot ?? -1}|${ctx.sheet ?? ''}|${state.techRev}|${ctx.label ?? 0}|${ctx.wish ?? 0}`;
      if (state === this.stepCacheState && cacheKey === this.stepCacheKey) {
        step = this.stepCacheValue;
      } else {
        this.stepCacheState = state;
        this.stepCacheKey = cacheKey;
        step = handStep(state, ctx);
        this.stepCacheValue = step;
      }
      if (ctx.sheet && step?.kind !== 'sheet' && step?.kind !== 'close') step = null;
      // Over a label only its own button: the player is reading it.
      if (ctx.label && still < READ_MS && step?.kind !== 'label') step = null;
      // Closing a strip is no use to a player who is reading it, or choosing what to build.
      const looking = ctx.tool.type !== 'none';
      if ((step?.kind === 'close' || (step?.kind === 'tool' && looking)) && !this.follows && !this.asked
        && (looking ? state.era > 0 || still < LOOK_MS : still < READ_MS)) step = null;
    }
    const key = stepKey(step);
    if (key !== this.key) {
      // The player did the last thing: the next one is new, so the tutorial
      // pause rule starts again from here.
      this.key = key;
      this.step = step;
      this.spot = null;
      this.searchedAt = 0;
      this.hiddenSince = 0;
      this.asked = this.asked && !!step;
      this.root.classList.toggle('place', step?.kind === 'place');
    }
    this.step = step;

    let show = !!step && active;
    this.ground = null;
    this.away = null;

    if (show && step) {
      const chromeChanged = this.measure();
      let target: Element | null = null;
      switch (step.kind) {
        case 'tool':
          // The tools make room for an open strip: closing it is the way back to them.
          target = document.querySelector('.strip:not([hidden]) .close') ?? document.querySelector(step.tool === 'orders' ? '#btn-orders' : `#toolbar [data-tool="${step.tool}"]`);
          break;
        case 'close': target = document.querySelector('.strip:not([hidden]) .close'); break;
        case 'tab': target = document.querySelector(`#tabs [data-group="${step.group}"]`); break;
        case 'card': target = document.querySelector(`#cards [data-kind="${step.building}"]`); break;
        case 'panel':
          target = document.querySelector(`#panel [data-act="${step.act}"]${step.crop ? `[data-crop="${step.crop}"]` : step.tech ? `[data-tech="${step.tech}"]` : ''}`);
          break;
        case 'seed': target = document.querySelector(`#cards [data-crop="${step.crop}"]`); break;
        case 'sheet': {
          // The last enabled one: "Sell all" rather than "Sell 1", the bigger sale to the merchant.
          const buttons = document.querySelectorAll(`#panel [data-act="${step.act}"]${step.order ? `[data-order="${step.order}"]` : ''}${step.what ? `[data-what="${step.what}"]` : ''}${step.tab ? `[data-tab="${step.tab}"]` : ''}:not([disabled], [aria-disabled])`);
          target = buttons[buttons.length - 1] ?? null;
          break;
        }
        case 'label': target = document.querySelector(`#bubble:not([hidden]) [data-bubble="${step.act}"]`); break;
        case 'fish': {
          // The nearest that shows: a roof in front of the water hides some.
          const at = this.projector.openWater(state, step.at);
          if (at) this.ground = { x: at.x, y: at.y, h: 0 };
          break;
        }
        case 'wagon':
        case 'landmark':
          this.ground = { x: step.x, y: step.y, h: 0.3 };
          break;
        case 'plot': {
          // The nearest plot for sale whose middle is in sight, clear of the interface.
          for (const plot of step.plots) {
            const r = plotRect(plot);
            const p = this.projector.groundToScreen(r.x + r.w / 2, r.y + r.h / 2, 0, this.screen);
            if (!this.clearOfInterface(p.x, p.y, 30, 20, 20)) continue;
            if (stage.elementAt(p.x, p.y) !== this.canvas) continue;
            this.ground = { x: r.x + r.w / 2, y: r.y + r.h / 2, h: 0 };
            break;
          }
          break;
        }
        case 'tile': {
          const b = state.byId.get(step.id);
          if (b) this.ground = this.reachable(state, b);
          break;
        }
        case 'place': {
          // A search that found nothing is not repeated more than once a second.
          const now = performance.now();
          if ((!this.spot || !this.spotStillGood(state, step.building, this.spot)) && now - this.searchedAt > 1000) {
            this.spot = this.findSpot(state, step);
            this.searchedAt = this.spot ? 0 : now;
          }
          if (this.spot) {
            const def = BUILDINGS[step.building];
            this.ground = { x: this.spot.x + def.w / 2, y: this.spot.y + def.h / 2, h: 0 };
          }
          break;
        }
      }
      if (!target && (step.kind === 'tile' || step.kind === 'place' || step.kind === 'plot' || step.kind === 'wagon' || step.kind === 'fish' || step.kind === 'landmark')) target = this.wayTo(step.kind === 'place', chromeChanged);
      this.byGoal = !!target && target === this.questEl;
      const words = target?.classList.contains('close') ? 'Tap to close' : target && target === this.questEl ? 'Show me' : step.text;
      this.mute = !!target && !target.matches(NAMES) && saysItself(target.textContent ?? '');
      if (setText(this.tip, this.mute ? '' : words)) this.tipWidth = 0;
      // The player is reading about the picked building, over the group pictures.
      if (target && step.kind === 'tab' && this.paletteEl?.querySelector('.note[aria-expanded="true"]')) target = null;
      if (target) {
        const dynamicTarget = step.kind === 'tab' || step.kind === 'card' || step.kind === 'seed' || step.kind === 'panel' || step.kind === 'sheet';
        // Where the button is now, not where it was when the step began: the
        // phone's safe areas can arrive after the first layout (an installed
        // app's home indicator), and they move the buttons with no other sign.
        let r = (target === this.questEl && goalBox()) || stage.rect(target.getBoundingClientRect());
        const posKey = `${key}|${this.chromeKey}|${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}`;
        if (dynamicTarget || chromeChanged || posKey !== this.targetPosKey) {
          this.targetPosKey = posKey;
          // Cards stand in a row that scrolls sideways (strip.ts): bring the one pointed at into sight.
          if (step.kind === 'card' || step.kind === 'seed' || step.kind === 'sheet' || (step.kind === 'panel' && (step.crop || step.tech))) {
            target.dispatchEvent(new CustomEvent('reveal', { bubbles: true }));
            r = stage.rect(target.getBoundingClientRect());
          }
          this.targetPos.ok = r.width !== 0 && !(target as HTMLElement).closest('[hidden]');
          this.targetPos.x = r.left + r.width / 2;
          this.targetPos.y = r.top + r.height / 2;
          if (this.targetPos.ok) this.aim(target, r);
        }
        if (!this.targetPos.ok) show = false;
        else this.moveTo(this.targetPos.x, this.targetPos.y, true);
      } else if (this.ground) {
        this.ringW = this.ringH = 56;
        this.targetPosKey = '';
        const p = this.projector.groundToScreen(this.ground.x, this.ground.y, this.ground.h, this.screen);
        this.moveTo(p.x, p.y);
      } else {
        show = false;
      }
    }
    if (show !== this.visible) {
      this.visible = show;
      this.root.hidden = !show;
    }
    if (show && this.tipWidth === 0 && !this.mute) {
      this.tipWidth = this.tip.offsetWidth;
      this.tipHeight = this.tip.offsetHeight;
      this.shownX = NaN;
      this.moveTo(this.lastX, this.lastY, this.lastUi);
    }
  }

  private tipBox = { left: 0, top: 0, right: 0, bottom: 0 };

  /** Where the hand's words stand over the village, or null while it rests. */
  get words(): { left: number; top: number; right: number; bottom: number } | null {
    if (this.lesson) return this.slide!.words;
    return this.visible && !this.mute ? this.tipBox : null;
  }

  // ---- The stroke over the fields (src/sim/stroke.ts, slide.ts) -------------------

  private slide: SlideHand | null = null;
  /** The showing that runs. */
  private lesson: Stroke | null = null;
  private lessonState: GameState | null = null;
  private showings = 0;
  private nextLesson = 0;
  /** The hand has begun to teach it: when the player does it next, that deserves a word. */
  private taught = false;

  /** True while the hand slides over the fields: it needs every frame. */
  get teaching(): boolean {
    return !!this.lesson;
  }

  /** The player has drawn one finger over fields. True once, when the hand had shown them how. */
  learnt(): boolean {
    const { taught } = this;
    this.taught = false;
    return taught;
  }

  /** Begins or goes on with a showing, when it is time for one. True while it runs. */
  private teach(state: GameState, ctx: GuideContext): boolean {
    if (state !== this.lessonState) {
      this.lesson = null;
      this.slide?.end();
      this.lessonState = state;
      this.showings = this.nextLesson = 0;
      this.taught = false;
    }
    if (state.strokeKnown) {
      this.endLesson();
      return false;
    }
    const seed = ctx.tool.type === 'seed' ? ctx.tool.crop : null;
    // A player who has just asked about the goal is shown that first.
    const asking = this.asked && this.lastPress === 0;
    const free = !this.pressing && !asking && !ctx.sheet && !ctx.selected && !ctx.label && (ctx.plot ?? null) === null && (seed || ctx.tool.type === 'none');
    if (this.lesson) {
      // Something else took the fields, or the map moved them away.
      const { act, fields } = this.lesson;
      this.measure();
      if (free && fields.every((b) => state.byId.has(b.id) && (act === 'sow' ? !!seed && !b.crop : cropStage(state, b) === 3) && this.fieldClear(b))) return true;
      this.endLesson();
      return false;
    }
    const now = performance.now();
    if (!free || now < this.nextLesson || (now - this.lastPress < LESSON_MS && !this.follows)) return false;
    // Not looked for more than twice a second.
    this.nextLesson = now + 500;
    const panels = panelsNow();
    const stroke = panels && strokeToShow(state, seed);
    if (!stroke) return false;
    this.measure();
    const fields = this.fieldsInSight(state, stroke.fields);
    if (!fields) return false;
    this.slide ??= new panels.SlideHand(this.ui, (b) => !this.overlapsTop(b.left, b.top, b.right, b.bottom) && !this.menus.some((m) => b.left < m.right && b.right > m.left && b.top < m.bottom && b.bottom > m.top));
    this.lesson = { act: stroke.act, fields };
    this.taught = true;
    this.slide.begin(fields.map(centreOf), stroke.act === 'sow' ? 'Slide to sow' : 'Slide to harvest', matchMedia('(prefers-reduced-motion: reduce)').matches, now);
    this.slide.frame(now, this.projector);
    return true;
  }

  /** Ends the showing that runs. After the last that counts it never comes again. */
  private endLesson(): void {
    if (!this.lesson) return;
    this.lesson = null;
    const seen = this.slide!.end();
    this.nextLesson = performance.now() + (seen ? LESSON_GAP_MS : LESSON_MS);
    if (seen && ++this.showings >= SHOWINGS) strokeShown(this.lessonState!);
  }

  /** The middle of a field is in sight, with room for the hand under it. */
  private fieldClear(b: Building): boolean {
    const c = centreOf(b);
    const p = this.projector.groundToScreen(c.x, c.y, 0, this.screen);
    return this.clearOfInterface(p.x, p.y, 30, 20, 54);
  }

  /** The longest part of the row that shows, from the end where a finger finds the field: the stroke has to begin on it. */
  private fieldsInSight(state: GameState, row: readonly Building[]): Building[] | null {
    let best: Building[] = [];
    let run: Building[] = [];
    for (const b of row) {
      if (this.fieldClear(b) && stage.elementAt(this.screen.x, this.screen.y) === this.canvas) run.push(b);
      else run = [];
      if (run.length > best.length) best = run;
    }
    if (best.length < STROKE_LEAST) return null;
    const found = (b: Building): boolean => {
      const c = centreOf(b);
      const p = this.projector.groundToScreen(c.x, c.y, 0, this.screen);
      return this.projector.pickBuilding(p.x, p.y, state).building === b;
    };
    return found(best[0]!) ? best : found(best[best.length - 1]!) ? best.reverse() : null;
  }

  private touch = { id: 0, at: 0, x: 0, y: 0, h: 0 };

  /** Where on a building a tap means it: behind a higher roof its middle does not show. Looked up again twice a second, for the map moves. */
  private reachable(state: GameState, b: Building): { x: number; y: number; h: number } {
    const { touch } = this;
    const now = performance.now();
    if (touch.id !== b.id || now - touch.at > 500) Object.assign(touch, this.projector.pointOn(state, b), { id: b.id, at: now });
    return { x: touch.x, y: touch.y, h: touch.h };
  }

  /**
   * For a spot on the map (`ground`): null while it is in sight. Under a menu
   * or off the screen, the map goes there by itself for the player who follows
   * (`lost`). When it has not, the button that leads there: a strip's close
   * button, or the goal, which shows the place.
   */
  private wayTo(site: boolean, chromeChanged: boolean): Element | null {
    if (this.ground) {
      const p = this.projector.groundToScreen(this.ground.x, this.ground.y, this.ground.h, this.screen);
      const hitKey = `${Math.round(p.x / 4)}|${Math.round(p.y / 4)}|${this.chromeKey}`;
      if (chromeChanged || hitKey !== this.groundHitKey) {
        this.groundHitKey = hitKey;
        this.groundHitClear = stage.elementAt(p.x, p.y) === this.canvas;
      }
      if (this.groundHitClear) {
        this.hiddenSince = 0;
        return null;
      }
    }
    // A suggested site that went out of sight: look for one in sight next time.
    if (site) this.spot = null;
    this.away = this.ground;
    this.ground = null;
    const now = performance.now();
    this.hiddenSince ||= now;
    return now - this.hiddenSince < LOST_MS ? null : document.querySelector('.strip:not([hidden]) .close') ?? this.questEl;
  }

  /** Every frame: keeps a pointer on the map pinned to its spot while the map moves. Writes only a transform. */
  frame(): void {
    if (this.lesson && !this.slide!.frame(performance.now(), this.projector)) this.endLesson();
    if (!this.visible || !this.ground) return;
    const p = this.projector.groundToScreen(this.ground.x, this.ground.y, this.ground.h, this.screen);
    this.moveTo(p.x, p.y);
  }

  /** Where the map is clear of the interface, measured only when the stage's size or what is open changes. */
  private measure(): boolean {
    const qHidden = !this.questEl || this.questEl.hidden;
    const pHidden = !this.panelEl || this.panelEl.hidden;
    const palHidden = !this.paletteEl || this.paletteEl.hidden;
    // The goal's length too: a longer goal is a wider banner. And where its words stand (`goal-under`, `narrow`).
    const goal = qHidden || !this.questEl ? 0 : this.questEl.textContent?.length ?? 0;
    const baseKey = `${stage.width}|${stage.height}|${qHidden ? 1 : 0}|${pHidden ? 1 : 0}|${palHidden ? 1 : 0}|${goal}|${this.ui.className}`;
    const now = performance.now();
    // Skip redundant layout reads between steady ticks while still catching late safe-area shifts promptly.
    if (baseKey === this.chromeBaseKey && now - this.lastSafeCheck < 350) return false;
    this.chromeBaseKey = baseKey;
    this.lastSafeCheck = now;
    // Where the toolbar and the goal stand, which the safe areas move (and may arrive late).
    const tools = this.toolbarEl ? this.toolbarEl.getBoundingClientRect() : null;
    const top = this.progressEl ? this.progressEl.getBoundingClientRect() : null;
    const placed = `${Math.round(tools?.left ?? 0)},${Math.round(tools?.top ?? 0)},${Math.round(top?.left ?? 0)},${Math.round(top?.top ?? 0)}`;
    const nextKey = `${baseKey}|${placed}`;
    if (nextKey === this.chromeKey) return false;
    this.chromeKey = nextKey;
    this.progress = progressBox();
    this.topLimit = Math.max(90, !qHidden && this.progress ? this.progress.bottom : 120);
    const box = (el: Element | null): StageRect | null => {
      if (!el || (el as HTMLElement).hidden) return null;
      const r = stage.rect(el.getBoundingClientRect());
      return r.width && r.height ? r : null;
    };
    this.topBar = box(document.getElementById('top'));
    // An open strip with what stands over it, or the tools in the corners.
    this.menus.length = 0;
    let bottom = stage.height;
    for (const r of [this.panelEl && stripBox(this.panelEl), this.paletteEl && stripBox(this.paletteEl), box(this.toolbarEl), box(document.getElementById('places'))]) {
      if (!r) continue;
      this.menus.push(r);
      bottom = Math.min(bottom, r.top);
    }
    this.bottomLimit = bottom;
    return true;
  }

  /**
   * True when a point on the screen is clear of the interface: `side` from the
   * screen's edges and every piece of it, `above` more below the top of the
   * screen's furniture (a roof stands up from its spot), and `slide` above the
   * menus (a finger sliding from there must not run onto them).
   */
  private clearOfInterface(x: number, y: number, side: number, above: number, slide: number): boolean {
    if (x < side || x > stage.width - side || y < side || y > stage.height - side) return false;
    const inside = (r: StageRect | null, top: number, bottom: number): boolean =>
      !!r && x > r.left - side && x < r.right + side && y > r.top - top && y < r.bottom + bottom;
    if (inside(this.topBar, side, above) || inside(this.progress, side, above)) return false;
    for (const r of this.menus) if (inside(r, slide, side)) return false;
    return true;
  }

  /**
   * For a button: which side of it the hand goes and how far out, so the hand
   * and its label lie outside the row (or menu) the button is in and never on
   * the button or its neighbours, and a ring that fits the button.
   */
  private aim(target: Element, r: StageRect): void {
    this.tight = 1;
    this.tipGap = 40;
    this.ringW = Math.round(r.width + 8);
    this.ringH = Math.round(r.height + 8);
    const cy = r.top + r.height / 2;
    const group = target.closest('#palette, #toolbar, #places, #panel, #top, #progress') ?? target;
    // What belongs to it can stand outside its own box: pictures over a strip, and the goal's words under the flag.
    const all = group === this.progressEl ? progressBox() : group.matches('.strip') ? stripBox(group) : null;
    const g = group === target ? r : all ?? stage.rect(group.getBoundingClientRect());
    if (g.top + g.height / 2 < stage.height / 2) {
      this.side = 'down';
      this.reach = Math.round(g.bottom - cy + 4);
    } else {
      this.side = 'up';
      this.reach = Math.round(cy - g.top + 4);
      if (target.closest('#cards')) {
        // Right at the card, in front of the tabs over it, which the player is done with; the label stays above them.
        const card = Math.round(r.height / 2 + 4);
        this.tipGap = Math.max(40, this.reach - card);
        this.reach = card;
      } else if (this.mute && group.matches('.strip') && this.handFits(group, r)) this.reach = Math.round(r.height / 2 + 4);
      else this.fitBelowTop(r, g);
    }
  }

  /** Without words the hand stands right at a button of a strip, unless a button or a line over the strip is there. */
  private handFits(strip: Element, r: StageRect): boolean {
    const cx = r.left + r.width / 2;
    const [left, right, bottom] = [cx - HAND_W * 0.4, cx + HAND_W * 0.6, r.top - 4];
    for (const el of strip.querySelectorAll('.over > *')) {
      const o = stage.rect(el.getBoundingClientRect());
      if (o.width && left < o.right && right > o.left && bottom - HAND_H - HAND_BOB < o.bottom && bottom > o.top) return false;
    }
    return true;
  }

  /**
   * Above a button low on the screen (a tab of the build menu), the hand and
   * its bob may reach up onto the goal: on a short screen the gap between the
   * goal and the menu is less than a hand. Then the hand shrinks to fit the
   * gap, its fingertip just above the menu, and its label goes beside it in
   * the same gap (`tight`), so neither lies on the goal.
   */
  private fitBelowTop(r: StageRect, g: StageRect): void {
    this.tight = 1;
    const cx = r.left + r.width / 2;
    const bottom = g.top - 2;
    const left = cx - HAND_W * 0.4;
    const right = cx + HAND_W * 0.6;
    if (!this.overlapsTop(left, bottom - HAND_H - HAND_BOB, right, bottom)) return;
    let above = 0;
    for (const t of [this.topBar, this.progress]) {
      if (t && left < t.right && right > t.left && t.bottom < bottom) above = Math.max(above, t.bottom);
    }
    const room = bottom - above - 2;
    this.tight = Math.max(0.5, Math.min(1, room / (HAND_H + HAND_BOB)));
    this.reach = Math.round(r.top + r.height / 2 - bottom);
  }

  /** For a building the guide suggests placing: where, so the map can show it there. */
  preview(): { kind: BuildingKind; x: number; y: number } | null {
    const step = this.step;
    if (!this.visible || step?.kind !== 'place' || !this.spot) return null;
    return { kind: step.building, x: this.spot.x, y: this.spot.y };
  }

  private lastX = 0;
  private lastY = 0;
  private lastUi = false;

  /** Puts the ring at `x, y`; `ui` when it is a button, already aimed by `aim`. Writes only what changed. */
  private moveTo(x: number, y: number, ui = false): void {
    this.lastX = x;
    this.lastY = y;
    this.lastUi = ui;
    if (!ui) {
      // A spot on the map: the hand and its label go on whichever side has
      // room, above it (pointing down) near the menus at the bottom, below it near the top.
      // On a short screen with a menu open neither may have room for the hand
      // and its label without lying on the menu: then they go beside the spot.
      const need = 100;
      const roomAbove = y - this.topLimit;
      const roomBelow = (y > this.bottomLimit ? stage.height : this.bottomLimit) - y;
      if (roomAbove >= need && !(roomBelow >= need && y < stage.height * 0.45)) this.side = 'up';
      else if (roomBelow >= need) this.side = 'down';
      else if (x + 70 + this.tipWidth < stage.width - 8) this.side = 'side';
      else if (x - 70 - this.tipWidth > 8) this.side = 'side-left';
      else this.side = roomBelow > roomAbove ? 'down' : 'up';
      this.reach = this.side === 'side' || this.side === 'side-left' ? 26 : 18;
      this.tipGap = 40;
      this.tight = 1;
    }
    if (this.tight !== this.shownTight) {
      this.shownTight = this.tight;
      this.root.classList.toggle('tight', this.tight < 1);
      this.root.style.setProperty('--hand-scale', this.tight.toFixed(3));
      this.shownX = NaN;
    }
    if (this.side !== this.shownSide) {
      this.shownSide = this.side;
      this.root.classList.toggle('below', this.side === 'down');
      this.root.classList.toggle('side', this.side === 'side' || this.side === 'side-left');
      this.root.classList.toggle('flip', this.side === 'side-left');
      this.shownX = NaN;
    }
    if (this.reach !== this.shownReach) {
      this.shownReach = this.reach;
      this.root.style.setProperty('--reach', `${this.reach}px`);
    }
    if (this.tipGap !== this.shownTipGap) {
      this.shownTipGap = this.tipGap;
      this.root.style.setProperty('--tip-gap', `${this.tipGap}px`);
    }
    if (this.ringW !== this.shownRingW || this.ringH !== this.shownRingH) {
      this.shownRingW = this.ringW;
      this.shownRingH = this.ringH;
      this.root.style.setProperty('--ring-w', `${this.ringW}px`);
      this.root.style.setProperty('--ring-h', `${this.ringH}px`);
    }
    if (ui !== this.root.classList.contains('ui')) this.root.classList.toggle('ui', ui);
    if (Math.abs(x - this.shownX) < 0.5 && Math.abs(y - this.shownY) < 0.5) return;
    this.shownX = x;
    this.shownY = y;
    this.root.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    // Keep the label inside the screen when the target is near an edge (beside it, it already is).
    const half = this.tipWidth / 2;
    const beside = this.side === 'side' || this.side === 'side-left';
    const shift = beside ? 0 : Math.round(Math.max(8 + half - x, Math.min(0, stage.width - 8 - half - x)));
    // A label above (or below) the hand that would lie on the numbers or the goal goes beside the hand.
    let tipAt: '' | 'right' | 'left' = '';
    if (!beside && this.tight < 1) {
      // Squeezed under the goal: the label beside the hand, in the same gap.
      tipAt = x + 30 + this.tipWidth < stage.width - 8 ? 'right' : 'left';
    } else if (!beside) {
      const near = this.reach + this.tipGap;
      const top = this.side === 'up' ? y - near - this.tipHeight : y + near;
      const left = x + shift - half;
      if (this.overlapsTop(left, top, left + this.tipWidth, top + this.tipHeight)) {
        tipAt = x + 30 + this.tipWidth < stage.width - 8 ? 'right' : 'left';
      }
    }
    // Where the words stand now (CSS px inside `#stage`).
    const left = tipAt === 'right' ? x + 30 : tipAt === 'left' ? x - 30 - this.tipWidth
      : this.side === 'side' ? x + this.reach + this.tipGap : beside ? x - this.reach - this.tipGap - this.tipWidth : x + shift - half;
    const middle = beside ? y : (this.side === 'up' ? -1 : 1) * (tipAt ? this.reach + 20 : this.reach + this.tipGap + this.tipHeight / 2) + y;
    const { tipBox } = this;
    tipBox.left = left;
    tipBox.right = left + this.tipWidth;
    tipBox.top = middle - this.tipHeight / 2;
    tipBox.bottom = middle + this.tipHeight / 2;
    if (tipAt !== this.tipAt) {
      this.tipAt = tipAt;
      this.root.classList.toggle('tip-right', tipAt === 'right');
      this.root.classList.toggle('tip-left', tipAt === 'left');
    }
    if (shift !== this.tipShift) {
      this.tipShift = shift;
      this.root.style.setProperty('--tip-shift', `${shift}px`);
    }
  }

  /** True when a box on the stage lies on the numbers along the top or the level and goal. */
  private overlapsTop(left: number, top: number, right: number, bottom: number): boolean {
    const a = this.topBar;
    const b = this.progress;
    return (!!a && left < a.right && right > a.left && top < a.bottom && bottom > a.top)
      || (!!b && left < b.right && right > b.left && top < b.bottom && bottom > b.top);
  }

  private spotStillGood(state: GameState, kind: BuildingKind, spot: { x: number; y: number }): boolean {
    return placementError(state, kind, spot.x, spot.y) === null;
  }

  /** A site in sight, clear of the interface: room for the roof above, and below (a slide from there must not run onto the menus). */
  private findSpot(state: GameState, step: PlaceStep): { x: number; y: number } | null {
    const { w, h } = BUILDINGS[step.building];
    return siteFor(state, step, (x, y) => {
      const p = this.projector.groundToScreen(x + w / 2, y + h / 2);
      return this.clearOfInterface(p.x, p.y, 40, 30, 50) && stage.elementAt(p.x, p.y) === this.canvas;
    });
  }

  // ---- Placing a building with a sliding finger --------------------------------

  /**
   * A building is being slid into place (or not, with null). Shows where the
   * menu turns into a cancel area and, the first few times, how the gesture works.
   */
  placing(at: { x: number; y: number } | null, cancelling = false): void {
    this.ui.classList.toggle('placing', !!at);
    this.ui.classList.toggle('cancelling', !!at && cancelling);
    // Over the menu, the menu itself says "let go to cancel".
    const tip = !!at && !cancelling && this.placeTipsLeft > 0;
    if (tip && this.placeTip.hidden) {
      this.placeTip.hidden = false;
    } else if (!tip && !this.placeTip.hidden) {
      this.placeTip.hidden = true;
    }
    if (tip && at) {
      this.placeTip.style.transform = `translate3d(${Math.round(at.x)}px, ${Math.round(at.y)}px, 0)`;
    }
  }

  /** A slide ended with a building placed: one fewer tip to show. */
  placed(): void {
    if (this.placeTipsLeft <= 0) return;
    this.placeTipsLeft--;
    this.onPlaceTip();
  }
}
