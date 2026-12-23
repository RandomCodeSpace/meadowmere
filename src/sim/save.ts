// Turning the game state into a small JSON object, a hand-carried backup code, and back.

import {
  AGES, BASE_KIND, BUILDINGS, CANAL_DIG_SECONDS, CROPS, FIELD_REST_MOST, THANKS_LAST_ERA, ERAS, FISH, LEVEL_OF, REQUESTS, REQUEST_GIFTS, REQUEST_GLAD_MAX, REQUEST_SLOTS, REQUEST_STAY, SHIPS, SHIP_FIRST, SHIP_MAX_GAP, SHIP_STAY, MAP_H, MAP_W,
  MAX_LEVEL, MAX_SPEED, MERCHANT_DEALS, OLD_AGES, OLD_CART_COST, OLD_CROPS, OLD_GOALS, OLD_GOODS, OLD_HIVE_COINS, OLD_LEVELS, OLD_PLANK_WOOD, STORES,
  VALUE, FESTIVALS, FESTIVAL_POINTS, FESTIVAL_SECONDS, type RequestKind, type ShipKind, type FishKind, type FestivalKind,
  WATER_VERSION, type BuildingKind, type CropKind, ORIGINAL_MAP_SIZE, PLOT_COUNT, PLOTS_X,
  PLOTS_Y, START_PLOT_X, START_PLOT_Y, OLD_PERKS, OLD_SCHOOL, GREAT_WORKS, GREAT_WORK_STEPS, LANDMARKS, TECHS, isKind, type GreatWorkKind, type LandmarkKind, type Stored, type TechKind,
} from './defs';
import type { Job } from './goods';
import { FINISHED, OLD_LANDMARKS, nextStep, type LandmarkSteps } from './landmarks';
import { spawnCitizen } from './citizens';
import { thanksFrom } from './thanks';
import { eraForPopulation, eraOfHall } from './eras';
import { keyTechs } from './research';
import { QUESTS, backToSchoolGoal, goalsPaidOnLoad, isKnownQuestId, paidAhead, questFromSave, questId, questInEra } from './quests';
import { requestsFromOrders, type OldOrder } from './requests';
import { makeCaravanOrder, makeDeal } from './trade';
import { settleNeeds } from './sim';
import { inSea, isSeaPlace, readSeaFish, savedWaterVersion, seaOfSave, seaToSave } from './shore';
import {
  emptyFestivals, emptyRequests, emptyShips, emptyState, growWild, inBounds, insertBuilding, isStartPlot, plotColumn, plotIndex, plotRect, plotRow,
  tileIndex, townHall, townHallAt, TOWNHALL_X, TOWNHALL_Y,
  type Building, type CanalPhase, type Festivals, type GameState, type MerchantDeal, type Order, type Request, type Ships, type Stats,
} from './state';

export const SAVE_VERSION = 1;
export const BACKUP_PREFIX = 'MEADOWMERE';
export const BACKUP_VERSION = 1;
export const MAX_BACKUP_LENGTH = 256 * 1024;
export const MAX_DECOMPRESSED_BYTES = 256 * 1024;
export const MAX_SAFE_ID = Number.MAX_SAFE_INTEGER - 1_000_000;
/** ~100 years in seconds; prevents precision loss when stepping `time += 0.1`. */
export const MAX_SAVE_TIME = 100 * 365 * 24 * 3600;
export const MAX_SAVE_VALUE = 1e12;

/** Food, wood and stone brought to something being built. */
type SavedGoods = [number, number, number];

/**
 * [id, kind, x, y, residents, happiness, crop kind or 0, planted-at time, batch start]
 * Sites use the batch slot for the start time, followed by the building being made.
 */
type SavedBuilding = [number, BuildingKind, number, number, number, number, CropKind | 0, number, number?, BuildingKind?];

/** A caravan's order: [id, coins, xp, [resource, count]]. Older saves name goods, up to three. */
type SavedOrder = [number, number, number, ...[string, number][]];
/** A place on the order board there was before villagers had wishes: when it gets a new order, and the one there (or 0). */
type SavedSlot = [number, SavedOrder | 0];

/** A villager's wish, field by field as in `Request`; 0 for no goods and no technology. */
type SavedRequest = [
  id: number, kind: RequestKind, citizen: number, home: number, need: number, from: number, target: number,
  what: Stored | 0, tech: TechKind | 0, until: number, coins: number, xp: number,
];
/** The wishes: each slot as [when somebody has a new one, the one there (or 0), the kind before it (or 0)], the kind that came last, and until when the homes are glad. */
interface SavedRequests {
  s: [number, SavedRequest | 0, RequestKind | 0][];
  l: RequestKind | 0;
  g: number;
  /** The home improved last, while somebody there may still wish for something beside it. */
  n?: number;
}
/**
 * The merchant: [next arrival, leaves at (0 = away)] and four numbers of the
 * trade he used to make. They are still written, as 0: an older version of the
 * game takes a save without them for a broken one, and starts a new village.
 */
type SavedMerchant = [number, number, string | 0, number, number, number];
/** The merchant's deal while he is here: [takes, how much, gives, how much, how many more times]. */
type SavedDeal = [Stored, number, Stored, number, number];
/** Caravans: [next arrival (0 = none planned), leaves at (0 = none here), its order or 0]. */
type SavedCaravan = [number, number, SavedOrder | 0];

/** The festivals: [the bars of the four seasons, the season of the last, decorations won, the one that is on or 0, when it ends, the minute of the last points, its points]. */
type SavedFestivals = [number[], number, FestivalKind[], FestivalKind | 0, number, number, number];

/** A ship that wants something: [id, kind, until, goods or 0, how many, count from, building or 0, x, y, part, race began, coins, experience, goods it gives or 0, how many, a decoration or a fish it leaves or 0]. */
type SavedShip = [number, ShipKind, number, Stored | 0, number, number, number, number, number, number, number, number, number, Stored | 0, number, BuildingKind | FishKind | 0];
/** The ships: for each place at anchor when the next comes and who is there or 0; the kind of the last one or 0; and the presents that wait to be put up. */
type SavedShips = [[number, SavedShip | 0][], ShipKind | 0, Partial<Record<BuildingKind, number>>];

/** Longest order board a save may hold, and most kinds of goods an old order asked for. */
const MAX_SAVED_SLOTS = 8;
const MAX_ORDER_ITEMS = 3;

const TREE_KINDS: readonly BuildingKind[] = ['tree_oak', 'tree_pine', 'tree_birch'];

export interface SaveData {
  v: number;
  seed: number;
  rng: number;
  speed?: number;
  time: number;
  /** The village began with a long first day (see `GameState.longDay`). Older ones did not. */
  ld?: 1;
  coins: number;
  food: number;
  xp: number;
  level: number;
  nextId: number;
  quest: number;
  /** Id of the goal being worked on, or 'done'. Older saves have only `quest`. */
  q?: string;
  /** `caravans` is missing in saves from before the outer regions, `seasonal` from before the seasons, `potatoes` from before wishes. */
  stats: Omit<Stats, 'caravans' | 'seasonal' | 'potatoes'> & Partial<Pick<Stats, 'caravans' | 'seasonal' | 'potatoes'>>;
  /** Ids below this grew wild (see `GameState.wildBelow`). Missing in older saves. */
  wb?: number;
  /** Trees returning on cleared tiles: id, species index, tile, time felled. */
  trees?: [number, number, number, number][];
  /**
   * Plots of land owned, each as [column, row] counted from the corner of the
   * 2×2 block of plots in the middle of the map, where the town hall stands.
   * Counted from there, not from the map's corner, so the land keeps its place
   * around the town hall if the map grows. Missing in saves made before land
   * could be bought: those own the whole map.
   */
  land?: [number, number][];
  /**
   * Size of the map the save was made on. Missing in saves made before the
   * map grew, which were made on ORIGINAL_MAP_SIZE.
   */
  mw?: number;
  mh?: number;
  /** Wall-clock time of the save in milliseconds, to show when it was made. No rule reads it. */
  savedAt: number;
  b: SavedBuilding[];
  // The store and trading. Saves from before them have none of these and start with no wood or
  // stone and the merchant's first visit unplanned.
  /** Wood and stone in store, left out when there is none. Older saves hold other goods too (see OLD_GOODS). */
  g?: Record<string, number>;
  /** The order board: only in saves from before villagers had wishes. */
  o?: SavedSlot[];
  /** What villagers wish for. Missing in saves from before it. */
  rq?: SavedRequests;
  /** The season's festivals. Missing in saves from before them: such a village begins with the season it stands in. */
  fe?: SavedFestivals;
  /** The ships that want something. Missing in saves from before them. */
  fl?: SavedShips;
  /** The id the next wish or caravan's order gets. */
  oi?: number;
  m?: SavedMerchant;
  md?: SavedDeal;
  /**
   * The most buildings of each kind there have been at once (see
   * `GameState.raised`). Missing in saves from before there were only four
   * resources: that is how such a save is known.
   */
  xb?: Partial<Record<BuildingKind, number>>;
  /** Caravans. Missing in saves from before the outer regions. */
  cv?: SavedCaravan;
  /** Life on the water. Missing in saves from before it, which start with an empty fish book. */
  w?: SavedWaterside;
  /**
   * Ids of goals paid for from the current goal on (every goal before it is
   * paid). Missing in saves from before rewards were recorded.
   */
  gp?: string[];
  /** The player knows that one stroke of the finger takes several fields (see `GameState.strokeKnown`). Missing until then. */
  sk?: 1;
  /** How long fields stand ripe or empty, in seconds (see `GameState.fieldRest`). Missing when they hardly do. */
  cw?: number;
  /** When the player last had a goal paid, a level or a thank-you (see thanks.ts). Missing in older saves: then from now on. */
  ty?: number;
  /**
   * Water map generator version. Missing in older saves, which keep version 1.
   * Never above 2: a village made by the sea says so in `w` (see src/sim/shore.ts).
   */
  wv?: number;
  /** Saved by a game that knows the sea. An older one that saves the village leaves this out (see src/sim/shore.ts). */
  sh?: 1;
  /** Canal tiles as [dx, dy, phase (0=planned, 1=dug, 2=filled), progress] from town hall corner. */
  cn?: [number, number, 0 | 1 | 2, number][];
  /** The fraction of a coin the taxes have come to. Missing in older saves. */
  cf?: number;
  /** Homes about to lose a villager, as [id, seconds unhappy]. Missing in older saves and while there is none. */
  lt?: [number, number][];
  /** Buildings being improved, as [id, kind it becomes, game time it was started]. Missing in older saves and while there is none. */
  im?: [number, BuildingKind, number][];
  /** Sorts of building the village is improving all of (see improve.ts). Missing while there is none. */
  ia?: BuildingKind[];
  /** The number of ages its levels are of. Missing in saves from before there was a level for each (see OLD_LEVELS). */
  ag?: number;
  /** The perks open: only in saves from before research (see OLD_PERKS). */
  pk?: string[];
  /** Research: what the village knows, what is being researched (or 0), and how many of its seconds are done. Missing in saves from before it. */
  rs?: [TechKind[], TechKind | 0, number];
  /**
   * Landmarks: the step each has reached (a ruin left out), the one being worked on (or 0) with how many seconds of its
   * step are done, and the last season that brought its rare fish. Missing in saves from before them.
   */
  lm?: [LandmarkSteps, LandmarkKind | 0, number, number];
  /** The food, wood and stone brought for that step. Without it all that the step takes is there: the first landmarks were paid for at once. */
  lb?: SavedGoods;
  /** The Great Works begun: the steps done, the seconds of the next one, and the food, wood and stone brought for it. */
  gw?: Record<string, [number, number, ...SavedGoods]>;
  /**
   * The crop each field keeps, as [id, crop, 1 when the hands are switched off
   * there]. Before research the last number was the perks switched off there,
   * which is over. Missing in older saves.
   */
  ab?: [number, CropKind | 0, number][];
}

/**
 * The fish book (kinds with none left out), fish caught by hand, the showings
 * caught as [place, showing] (see src/sim/water.ts) and after them the sea and
 * its fish (see src/sim/shore.ts), lantern nights held and the number of the last.
 */
interface SavedWaterside {
  b: Partial<Record<FishKind, number>>;
  c: number;
  t: [number, number][];
  n: number;
  l: number;
}

/** Most places a fish may show that a save remembers. */
const MAX_SAVED_PLACES = 4096;

export type BackupErrorCode =
  | 'empty'
  | 'too_large'
  | 'not_code'
  | 'newer_version'
  | 'corrupt'
  | 'unsupported';

export interface BackupSummary {
  level: number;
  population: number;
  coins: number;
  savedAt: number;
}

export type BackupResult =
  | { ok: true; state: GameState; savedAt: number; summary: BackupSummary }
  | { ok: false; code: BackupErrorCode; message: string };

const BACKUP_ERRORS: Record<BackupErrorCode, string> = {
  empty: 'Paste a backup code first.',
  too_large: 'That code is too large to be a Meadowmere backup.',
  not_code: 'That does not look like a Meadowmere backup code.',
  newer_version: 'This backup is from a newer version of Meadowmere. Update the game first.',
  corrupt: 'This backup code is damaged or incomplete. Check that the whole code was copied.',
  unsupported: 'This browser cannot read compressed backups.',
};

const err = (code: BackupErrorCode): { ok: false; code: BackupErrorCode; message: string } => ({
  ok: false,
  code,
  message: BACKUP_ERRORS[code],
});

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v);

function optionalNumber(v: unknown, fallback: number, min: number, max = Infinity): number | null {
  if (v === undefined) return fallback;
  if (!isFiniteNumber(v) || v < min || v > max) return null;
  return v;
}

function optionalInt(v: unknown, fallback: number, min: number, max: number): number | null {
  if (v === undefined) return fallback;
  if (!isInt(v) || v < min || v > max) return null;
  return v;
}

export function serialize(state: GameState, now: number): SaveData {
  return {
    v: SAVE_VERSION,
    seed: state.seed,
    rng: state.rng,
    speed: state.speed,
    time: state.time,
    ...(state.longDay ? { ld: 1 as const } : {}),
    coins: state.coins,
    food: state.food,
    xp: state.xp,
    level: state.level,
    nextId: state.nextId,
    quest: state.quest,
    q: questId(state),
    gp: paidAhead(state),
    ...(state.strokeKnown ? { sk: 1 as const } : {}),
    ...(state.era <= THANKS_LAST_ERA ? { ty: Math.round(state.thanks.since) } : {}),
    ...(state.fieldRest >= 1 ? { cw: Math.round(state.fieldRest) } : {}),
    stats: { ...state.stats },
    wb: state.wildBelow,
    trees: state.regrowth.map((t) => [t.id, TREE_KINDS.indexOf(t.kind), tileIndex(t.x, t.y), t.cutAt]),
    land: ownedLand(state),
    mw: MAP_W,
    mh: MAP_H,
    wv: savedWaterVersion(state),
    sh: 1,
    ...(state.canals.size > 0 ? { cn: serializeCanals(state) } : {}),
    savedAt: now,
    g: Object.fromEntries((['wood', 'stone'] as const).filter((m) => state[m] > 0).map((m) => [m, state[m]])),
    rq: {
      s: state.requests.slots.map(({ readyAt, request, was }) => [readyAt, request ? savedRequest(request) : 0, was ?? 0]),
      l: state.requests.last ?? 0,
      g: state.requests.gladUntil,
      ...(state.requests.newHome ? { n: state.requests.newHome } : {}),
    },
    fe: savedFestivals(state.festivals),
    fl: savedShips(state.ships),
    cv: [state.caravan.nextAt, state.caravan.leavesAt, state.caravan.order ? savedOrder(state.caravan.order) : 0],
    w: {
      b: riverBook(state),
      c: state.waterside.caught,
      t: [...state.waterside.taken, ...seaToSave(state)],
      n: state.waterside.lanternNights,
      l: state.waterside.lastLanternNight,
    },
    rs: [[...state.known], state.research?.tech ?? 0, state.research?.done ?? 0],
    lm: [{ ...state.landmarks }, state.restoring?.kind ?? 0, state.restoring?.done ?? 0, state.fishSeason],
    ...(state.restoring ? { lb: savedGoods(state.restoring) } : {}),
    ...(Object.keys(state.works).length ? {
      gw: Object.fromEntries(Object.entries(state.works).map(([kind, work]) => [kind, [work.step, work.done, ...savedGoods(work)] as [number, number, ...SavedGoods]])),
    } : {}),
    ...(state.buildings.some((b) => b.assign || b.handsOff) ? {
      ab: state.buildings.filter((b) => b.assign || b.handsOff).map((b): [number, CropKind | 0, number] => [b.id, b.assign ?? 0, b.handsOff ? 1 : 0]),
    } : {}),
    ...(state.coinFrac > 0 ? { cf: state.coinFrac } : {}),
    ...(state.buildings.some((b) => b.leaveTimer > 0) ? {
      lt: state.buildings.filter((b) => b.leaveTimer > 0).map((b): [number, number] => [b.id, b.leaveTimer]),
    } : {}),
    ...(state.sites.some((b) => b.improvement) ? {
      im: state.sites.filter((b) => b.improvement).map((b): [number, BuildingKind, number] => [b.id, b.improvement!.to, b.improvement!.startedAt]),
    } : {}),
    ...(state.improveAll.length ? { ia: [...state.improveAll] } : {}),
    ag: AGES,
    oi: state.nextOrderId,
    m: [state.merchant.nextAt, state.merchant.leavesAt, 0, 0, 0, 0],
    ...(state.merchant.deal ? { md: savedDeal(state.merchant.deal, state.merchant.dealsLeft) } : {}),
    xb: { ...state.raised },
    b: state.buildings.map((b) => [
      b.id, b.kind, b.x, b.y, b.residents, Math.round(b.happiness),
      b.crop ? b.crop.kind : 0, b.crop ? b.crop.plantedAt : 0,
      ...(b.construction ? [b.construction.startedAt, b.construction.kind] : BUILDINGS[b.kind].produce ? [Math.max(0, b.batchStart)] : []),
    ] as SavedBuilding),
  };
}

const savedGoods = ({ brought }: Job): SavedGoods => [brought.food, brought.wood, brought.stone];

function savedRequest(r: Request): SavedRequest {
  return [r.id, r.kind, r.citizen, r.home, r.need, r.from, r.target, r.what ?? 0, r.tech ?? 0, r.until, r.coins, r.xp];
}

const savedShips = (s: Ships): SavedShips => [s.slots.map(({ nextAt, ship: v }) => [nextAt, v ? [
  v.id, v.kind, v.until, v.what ?? 0, v.need, v.from, v.target, v.x, v.y, v.part, v.startedAt, v.coins, v.xp, v.gives ?? 0, v.count, v.prize ?? 0,
] : 0]), s.last ?? 0, { ...s.gifts }];

const savedFestivals = (f: Festivals): SavedFestivals => [[...f.bars], f.last, [...f.won], f.now ?? 0, f.until, f.minute, f.fresh];

/** The fish book without the fish of the sea, which an older game does not know (see `seaToSave`). */
function riverBook(state: GameState): Partial<Record<FishKind, number>> {
  return Object.fromEntries(Object.entries(state.waterside.book).filter(([kind]) => FISH[kind as FishKind].water !== 'sea'));
}

function savedOrder(order: Order): SavedOrder {
  return [order.id, order.coins, order.xp, [order.want, order.count]];
}

function savedDeal(deal: MerchantDeal, left: number): SavedDeal {
  return [deal.take, deal.takes, deal.give, deal.gives, left];
}

const CANAL_PHASES: readonly CanalPhase[] = ['planned', 'dug', 'filled'];

function serializeCanals(state: GameState): [number, number, 0 | 1 | 2, number][] {
  const out: [number, number, 0 | 1 | 2, number][] = [];
  for (const [i, canal] of state.canals) {
    const x = i % MAP_W;
    const y = (i / MAP_W) | 0;
    const p = canal.phase === 'planned' ? 0 : canal.phase === 'dug' ? 1 : 2;
    out.push([x - TOWNHALL_X, y - TOWNHALL_Y, p, Math.round(canal.progress * 100) / 100]);
  }
  out.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  return out;
}

function ownedLand(state: GameState): [number, number][] {
  const land: [number, number][] = [];
  for (let plot = 0; plot < PLOT_COUNT; plot++) {
    if (state.owned[plot]) land.push([plotColumn(plot) - START_PLOT_X, plotRow(plot) - START_PLOT_Y]);
  }
  return land;
}

/**
 * Which plots a save owns, or null if its list is not usable. A save without
 * a list was made before land could be bought, when the whole map it was made
 * on was free to build on: it owns every plot of that map (`made`, in today's
 * tiles), and the land a bigger map added around it is wild. Plots beyond this
 * map's edge are left out; the middle block is always owned.
 */
function loadLand(land: unknown, made: { x: number; y: number; w: number; h: number }): Uint8Array | null {
  const owned = new Uint8Array(PLOT_COUNT);
  if (land === undefined) {
    for (let plot = 0; plot < PLOT_COUNT; plot++) {
      const r = plotRect(plot);
      if (r.x < made.x + made.w && r.x + r.w > made.x && r.y < made.y + made.h && r.y + r.h > made.y) owned[plot] = 1;
    }
    return owned;
  }
  if (!Array.isArray(land) || land.length > 4096) return null;
  for (const entry of land) {
    if (!Array.isArray(entry) || entry.length !== 2 || !isInt(entry[0]) || !isInt(entry[1])) return null;
    const px = START_PLOT_X + entry[0];
    const py = START_PLOT_Y + entry[1];
    if (px >= 0 && py >= 0 && px < PLOTS_X && py < PLOTS_Y) owned[plotIndex(px, py)] = 1;
  }
  for (let plot = 0; plot < PLOT_COUNT; plot++) if (isStartPlot(plot)) owned[plot] = 1;
  return owned;
}

/**
 * A village saved before settlement eras is in the era of its town hall's
 * tier, or in the first era that houses all its villagers if that is later:
 * its hall is raised to that era for nothing, so nobody has to move out. A
 * village that had finished every goal before eras came goes on to the last
 * era's goal. Saves made since never need either. A village saved on a goal
 * that has since moved after the Town goal, and not yet a town, goes back to
 * the goal it had next (see `questInEra`). `before`: the save is from before
 * there was a level for each age.
 */
function placeInEra(state: GameState, before: boolean): void {
  const hall = state.buildings.find((b) => isKind(b.kind, 'townhall'));
  if (!hall) return;
  let population = 0;
  for (const b of state.buildings) population += b.residents;
  const era = before ? Math.max(eraOfHall(hall.kind), eraForPopulation(population)) : eraOfHall(hall.kind);
  hall.kind = ERAS[era]!.hall;
  state.rev++;
  // The goals ended with the fifth age: the first that came after it is next.
  if (before && state.quest >= QUESTS.length) state.quest = QUESTS.findIndex((q) => q.id === 'city') + (era < OLD_AGES - 1 ? 0 : 1);
  state.quest = questInEra(state.quest, era);
}

/**
 * What a kind from before there was a level for each age is called today: the
 * first level keeps its name, and each better one is as many ages on. Any
 * other name stays what it is. No building is worth less than it was by it.
 */
function renamed(kind: string): string {
  const [, first, tier] = /^(.+)_([2-5])$/.exec(kind) ?? [];
  if (!first || !(OLD_LEVELS as Record<string, unknown>)[first] || Number(tier) > OLD_LEVELS[first as BuildingKind]!.length) return kind;
  return `${first}_${LEVEL_OF[first as BuildingKind] + Number(tier) - 1}`;
}

/**
 * The level a building from before gets in a village of `era`: that of the age
 * it was drawn in then (at the best level its era opened it wore the era's age,
 * and one age less for each level it was behind), but never less than its own.
 */
function levelOfAge(kind: BuildingKind, era: number): BuildingKind {
  const first = BASE_KIND[kind];
  if (first === 'townhall' || !BUILDINGS[first].upgradeTo) return kind;
  const better = (OLD_LEVELS[first] ?? [0]).slice(LEVEL_OF[kind] - LEVEL_OF[first] + 1).filter((opened) => opened <= era).length;
  const age = Math.min(OLD_AGES, era + 1 - better);
  let k = kind;
  while (LEVEL_OF[k] < age && BUILDINGS[k].upgradeTo) k = BUILDINGS[k].upgradeTo!;
  return k;
}

/** Gives every building of a village from before its level of today. */
function giveLevels(state: GameState): void {
  const era = eraOfHall(townHall(state)?.kind ?? 'townhall');
  for (const b of state.buildings) b.kind = levelOfAge(b.kind, era);
  state.rev++;
}

/** Rebuilds a game from saved data, or returns null if the data is not usable. */
export function deserialize(data: unknown, strict = false): GameState | null {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const d = data as Partial<SaveData>;
  if (d.v !== SAVE_VERSION || !Array.isArray(d.b) || !isFiniteNumber(d.seed)) return null;
  if (d.b.length > MAP_W * MAP_H) return null;

  const rngVal = optionalNumber(d.rng, d.seed, -Infinity);
  const speed = optionalInt(d.speed, 1, 1, MAX_SPEED);
  if (speed === null) return null;
  const timeVal = optionalNumber(d.time, 0, 0, MAX_SAVE_TIME);
  const coinsVal = optionalNumber(d.coins, 0, 0, MAX_SAVE_VALUE);
  const foodVal = optionalNumber(d.food, 0, 0, MAX_SAVE_VALUE);
  const xpVal = optionalNumber(d.xp, 0, 0, MAX_SAVE_VALUE);
  const levelVal = optionalInt(d.level, 1, 1, MAX_LEVEL);
  const questVal = optionalInt(d.quest, 0, 0, MAX_SAVE_VALUE);
  const nextIdVal = optionalInt(d.nextId, 1, 1, MAX_SAFE_ID);
  if (
    rngVal === null || timeVal === null || coinsVal === null || foodVal === null
    || xpVal === null || levelVal === null || questVal === null || nextIdVal === null
  ) return null;
  if (d.q !== undefined) {
    if (typeof d.q !== 'string') return null;
    if (strict && !isKnownQuestId(d.q)) return null;
  }
  // A save from a smaller map is moved so its town hall sits where today's
  // does, and everything else keeps its place around it.
  const madeW = d.mw === undefined ? ORIGINAL_MAP_SIZE : d.mw;
  const madeH = d.mh === undefined ? ORIGINAL_MAP_SIZE : d.mh;
  if (!isInt(madeW) || !isInt(madeH) || madeW < 1 || madeH < 1 || madeW > MAP_W || madeH > MAP_H) return null;
  const shiftX = townHallAt(MAP_W) - townHallAt(madeW);
  const shiftY = townHallAt(MAP_H) - townHallAt(madeH);
  const grown = madeW < MAP_W || madeH < MAP_H;
  // The land the map gained grows wild, like a new valley. What grew wild must
  // have the lowest ids (see GameState.wildBelow), so the saved ids move up to
  // make room for at most one wild thing per new tile.
  const idShift = grown ? MAP_W * MAP_H - madeW * madeH + 1 : 0;
  const owned = loadLand(d.land, { x: shiftX, y: shiftY, w: madeW, h: madeH });
  if (!owned) return null;

  const stats: Stats = { planted: 0, harvested: 0, built: 0, upgraded: 0, collected: 0, filled: 0, traded: 0, caravans: 0, seasonal: 0, potatoes: 0 };
  if (d.stats !== undefined) {
    if (typeof d.stats !== 'object' || d.stats === null || Array.isArray(d.stats)) return null;
    const rawStats = d.stats as Partial<Record<keyof Stats, unknown>>;
    for (const key of ['planted', 'harvested', 'built', 'upgraded', 'collected', 'filled', 'traded', 'caravans', 'seasonal', 'potatoes'] as const) {
      const val = optionalInt(rawStats[key], 0, 0, MAX_SAVE_VALUE);
      if (val === null) return null;
      stats[key] = val;
    }
  }

  const waterVersion = optionalInt(d.wv, 1, 1, WATER_VERSION);
  if (waterVersion === null) return null;

  const sea = seaOfSave(d, d.seed, waterVersion, owned, shiftX, shiftY, TOWNHALL_X, TOWNHALL_Y);
  const state = emptyState(d.seed, sea.waterVersion, sea.headlands);
  for (const i of sea.dry) state.water[i] = 0;
  // The sea takes what grew wild where it comes.
  const seaComes = d.sh !== 1;
  state.rng = rngVal;
  state.time = timeVal;
  state.longDay = d.ld === 1;
  if (d.sk !== undefined && d.sk !== 1) return null;
  state.strokeKnown = d.sk === 1;
  const rest = optionalNumber(d.cw, 0, 0, FIELD_REST_MOST);
  if (rest === null) return null;
  state.fieldRest = rest;
  state.speed = speed;
  state.coins = coinsVal;
  state.food = foodVal;
  state.xp = xpVal;
  state.level = levelVal;
  state.quest = questFromSave(d.q, questVal, d.stats);
  state.stats = stats;
  state.owned = owned;

  if (d.cn !== undefined) {
    if (!Array.isArray(d.cn) || d.cn.length > MAP_W * MAP_H) return null;
    for (const entry of d.cn) {
      if (!Array.isArray(entry) || entry.length !== 4) return null;
      const [dx, dy, p, progress] = entry as unknown[];
      if (!isInt(dx) || !isInt(dy) || !isInt(p) || p < 0 || p > 2) return null;
      if (!isFiniteNumber(progress) || progress < 0 || progress > CANAL_DIG_SECONDS) return null;
      const cx = TOWNHALL_X + dx;
      const cy = TOWNHALL_Y + dy;
      if (!inBounds(cx, cy)) {
        if (strict) return null;
        continue;
      }
      const idx = tileIndex(cx, cy);
      if (strict && (state.canals.has(idx) || state.water[idx])) return null;
      const phase = CANAL_PHASES[p]!;
      state.canals.set(idx, { phase, progress, worker: 0 });
      if (phase === 'filled') state.water[idx] = 1;
    }
    if (state.canals.size > 0) state.waterRev++;
  }

  // Ids below this grew wild in the saved village (see GameState.wildBelow).
  const savedWb = isFiniteNumber(d.wb) ? Math.trunc(d.wb) : 0;
  // From before there were only four resources (see `SaveData.xb`), and before there was a level for each age.
  const old = d.xb === undefined;
  const before = d.ag === undefined;
  if (!before && d.ag !== AGES) return null;
  let maxId = 0;
  let townhalls = 0;
  for (const entry of d.b) {
    if (!Array.isArray(entry) || entry.length < 8) return null;
    if (strict && entry.length > 9 && entry[1] !== 'construction_site') return null;
    const [id, savedKind, savedX, savedY, residents, happiness, cropKind, plantedAt] = entry as unknown[];
    // Before research there was one school, worth what a village's is today.
    const named = savedKind === 'school' && d.rs === undefined ? 'school_2' : savedKind;
    const kind = before && typeof named === 'string' ? renamed(named) : named;
    if (!isInt(id) || id < 1 || id > MAX_SAFE_ID || state.byId.has(id + idShift)) return null;
    if (!isInt(savedX) || !isInt(savedY)) return null;
    const x = savedX + shiftX;
    const y = savedY + shiftY;
    if (typeof kind !== 'string') return null;
    if (!(kind in BUILDINGS)) {
      if (strict) return null;
      continue;
    }
    const def = BUILDINGS[kind as BuildingKind];
    if (!inBounds(x, y) || !inBounds(x + def.w - 1, y + def.h - 1)) return null;
    // Moved onto a bigger map, a wild tree or rock should never meet water, as
    // no pond reaches the old map's land; if one ever does, it is left out
    // rather than kept standing in the pond.
    if (!strict && grown && id < savedWb && !def.onWater && onWaterAt(state, x, y, def.w, def.h)) continue;
    if (seaComes && id < savedWb && inSea(state, x, y, def.w, def.h)) continue;
    for (let dy = 0; dy < def.h; dy++) {
      for (let dx = 0; dx < def.w; dx++) {
        const idx = tileIndex(x + dx, y + dy);
        if (state.grid[idx] !== 0) return null;
        const roadOnCanal = kind === 'road' && state.canals.get(idx)?.phase === 'filled';
        if (strict && state.water[idx] && !def.onWater && !roadOnCanal) return null;
      }
    }
    const maxResidents = def.housing ?? 0;
    if (!isInt(residents) || residents < 0 || residents > maxResidents) return null;
    if (!isFiniteNumber(happiness) || happiness < 0 || happiness > 100) return null;
    if (!isFiniteNumber(plantedAt) || plantedAt < 0 || plantedAt > MAX_SAVE_TIME) return null;
    if (strict && plantedAt > timeVal) return null;
    if (cropKind !== 0) {
      if (typeof cropKind !== 'string' || !Object.hasOwn(OLD_CROPS, cropKind)) {
        if (strict) return null;
      } else if (strict && !isKind(kind as BuildingKind, 'field')) {
        return null;
      }
    }
    // Builds before 22 December 2026 could save a batch hurried to before the
    // village began, and then refuse the whole save: it began with the village.
    const batchStart = isFiniteNumber(entry[8]) && entry[8] < 0 ? 0 : entry[8];
    // Helpers made something once: old saves hold a batch for them.
    if (strict && entry.length > 8 && !def.produce && !def.helps && kind !== 'construction_site') return null;
    if (batchStart !== undefined && (!isFiniteNumber(batchStart) || batchStart < 0 || batchStart > MAX_SAVE_TIME)) return null;

    if (isKind(kind as BuildingKind, 'townhall')) townhalls++;
    const b = insertBuilding(state, kind as BuildingKind, x, y, id + idShift);
    if (kind === 'construction_site') {
      const target = entry[9];
      if (entry.length !== 10 || typeof target !== 'string' || !BUILDINGS[target as BuildingKind]?.buildSeconds
        || typeof batchStart !== 'number' || batchStart > timeVal) return null;
      b.construction = { kind: target as BuildingKind, startedAt: batchStart };
      state.sites.push(b);
    }
    b.residents = residents;
    b.happiness = happiness;
    if (typeof cropKind === 'string') readCrop(state, b, cropKind, plantedAt, old);
    if (old && kind === 'beehive') state.coins += OLD_HIVE_COINS;
    if (savedKind === 'school' && kind === 'school_2') {
      state.coins += Math.max(0, OLD_SCHOOL.coins - def.cost);
      state.wood += Math.max(0, OLD_SCHOOL.wood - (def.wood ?? 0));
    }
    // A pen saved without a batch start begins a fresh batch.
    if (typeof batchStart === 'number' && def.produce) b.batchStart = batchStart;
    maxId = Math.max(maxId, id);
  }
  if (strict && townhalls !== 1) return null;
  placeInEra(state, before);
  if (before) giveLevels(state);
  // Goals paid for: ids of today's goals only, each once.
  let ahead: string[] | undefined;
  if (d.gp !== undefined) {
    if (!Array.isArray(d.gp) || d.gp.length > QUESTS.length) return null;
    const ids = d.gp.filter((id): id is string => typeof id === 'string' && id !== 'done' && isKnownQuestId(id));
    if (strict && (ids.length !== d.gp.length || new Set(ids).size !== ids.length)) return null;
    ahead = [...new Set(ids)].filter((id) => !Object.hasOwn(OLD_GOALS, id));
  }
  const back = d.rs === undefined ? backToSchoolGoal(state.quest) : null;
  if (back) {
    state.quest = back.quest;
    ahead = [...new Set([...(ahead ?? []), ...back.paid])];
  }
  state.goalsPaid = goalsPaidOnLoad(state.quest, ahead, d.q);
  state.nextId = Math.max(nextIdVal, maxId + 1);
  if (strict) {
    if (d.wb !== undefined && (!isInt(d.wb) || d.wb < 0 || d.wb > state.nextId)) return null;
    state.wildBelow = d.wb ?? 0;
  } else {
    const rawWb = isFiniteNumber(d.wb) ? Math.trunc(d.wb) : 0;
    state.wildBelow = Math.max(0, Math.min(state.nextId, rawWb));
  }
  if (grown) {
    state.nextId += idShift;
    state.wildBelow += idShift;
    let wildId = 1;
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        if (x >= shiftX && x < shiftX + madeW && y >= shiftY && y < shiftY + madeH) continue;
        if (growWild(state, x, y, wildId)) wildId++;
      }
    }
  }

  if (d.trees !== undefined) {
    if (!Array.isArray(d.trees) || d.trees.length > MAP_W * MAP_H) return null;
    const ids = new Set<number>();
    const tiles = new Set<number>();
    for (const tree of d.trees) {
      if (!Array.isArray(tree) || tree.length !== 4) return null;
      const [id, species, tile, cutAt] = tree;
      if (seaComes && isInt(tile) && tile >= 0 && inSea(state, tile % MAP_W, Math.floor(tile / MAP_W))) continue;
      if (!isInt(id) || id < 1 || id >= state.wildBelow || state.byId.has(id) || ids.has(id)
        || !isInt(species) || !TREE_KINDS[species] || !isFiniteNumber(cutAt) || cutAt < 0 || cutAt > timeVal
        || !isInt(tile) || tile < 0 || tile >= MAP_W * MAP_H || tiles.has(tile) || state.grid[tile] || state.water[tile]) return null;
      ids.add(id);
      tiles.add(tile);
      state.regrowth.push({ id, kind: TREE_KINDS[species]!, x: tile % MAP_W, y: Math.floor(tile / MAP_W), cutAt });
    }
  }
  if (!readRaised(state, d.xb, before, strict)) return null;
  if (d.rs === undefined) state.raised.school_2 = state.raised.school ?? 0;
  const gone = readTrade(state, d, strict);
  if (!gone) return null;
  if (!readWaterside(state, d.w, strict)) return null;
  if (!readResearch(state, d, strict) || !readLandmarks(state, d.lm, d.lb, strict) || !readWorks(state, d.gw, strict) || !readKept(state, d, idShift, strict)) return null;
  if (!readTimers(state, d, idShift) || !readImprovements(state, d.im, before, idShift)) return null;
  if (!readImproveAll(state, d.ia, strict)) return null;
  if (!readRequests(state, d.rq, idShift, strict) || !readFestivals(state, d.fe) || !readShips(state, d.fl, idShift, strict)) return null;

  // Villagers are not saved; they are put back at home. Doing so draws random
  // numbers for their clothes, which must not disturb the saved sequence.
  const rng = state.rng;
  for (const b of state.buildings) {
    for (let i = 0; i < b.residents; i++) spawnCitizen(state, b);
  }
  // Those with a wish are the same villagers as before: their looks and name follow from their id.
  const askers = new Set<number>();
  for (const { request: r } of state.requests.slots) {
    if (!r) continue;
    state.citizens.find((c) => c.home === r.home && !askers.has(c.id))!.id = r.citizen;
    askers.add(r.citizen);
  }
  state.rng = rng;
  settleNeeds(state);
  requestsFromOrders(state, gone.orders);
  // Orders and deals for goods that are gone make way for new ones, now that the store is known.
  if (gone.caravan) state.caravan.order = makeCaravanOrder(state);
  if (state.merchant.leavesAt > 0 && !state.merchant.deal) {
    state.merchant.deal = makeDeal(state);
    state.merchant.dealsLeft = MERCHANT_DEALS;
  }
  const since = optionalNumber(d.ty, state.time, 0, MAX_SAVE_TIME);
  if (since === null) return null;
  thanksFrom(state, since);
  return state;
}

/**
 * Puts a saved crop in its field. In an `old` save its goods are paid out in
 * coins. A crop that is gone becomes the one that takes its place, ripe at the
 * same moment, or is paid out whole when that one takes longer than the
 * village has stood.
 */
function readCrop(state: GameState, b: Building, kind: string, plantedAt: number, old: boolean): void {
  const was = Object.hasOwn(OLD_CROPS, kind) ? OLD_CROPS[kind] : undefined;
  if (!was) return;
  if (old) state.coins += was.coins;
  const start = was.now === kind ? plantedAt : plantedAt + was.growTime - CROPS[was.now].growTime;
  if (start >= 0) b.crop = { kind: was.now, plantedAt: start };
  else state.coins += Math.round(was.food * VALUE.food);
}

/** The crop a field is to keep, for one saved: a crop that is gone gives way to one the village can sow. */
function keptCrop(state: GameState, kind: string): CropKind {
  const { now } = OLD_CROPS[kind]!;
  return Object.hasOwn(CROPS, kind) || state.level >= CROPS[now].level ? now : 'potato';
}

/**
 * Reads which buildings have paid their experience (see `GameState.raised`).
 * Everything standing has, whatever the save says. False when it is broken.
 */
function readRaised(state: GameState, raw: unknown, before: boolean, strict: boolean): boolean {
  for (const b of state.buildings) {
    if (b.id < state.wildBelow) continue;
    let kind: BuildingKind | undefined = BASE_KIND[b.kind];
    for (; kind; kind = kind === b.kind ? undefined : BUILDINGS[kind].upgradeTo) state.raised[kind] = (state.raised[kind] ?? 0) + 1;
  }
  for (const c of state.canals.values()) if (c.phase !== 'planned') state.raised.canal = (state.raised.canal ?? 0) + 1;
  if (raw === undefined) return true;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return false;
  for (const [saved, count] of Object.entries(raw)) {
    if (!isInt(count) || count < 0) return false;
    const kind = before ? renamed(saved) : saved;
    if (Object.hasOwn(BUILDINGS, kind)) state.raised[kind as BuildingKind] = Math.max(count, state.raised[kind as BuildingKind] ?? 0);
    else if (strict) return false;
  }
  return true;
}

function onWaterAt(state: GameState, x: number, y: number, w: number, h: number): boolean {
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) if (state.water[tileIndex(x + dx, y + dy)]) return true;
  }
  return false;
}

/** Every bit there was for a perk switched off at one building: a save naming any other is broken. */
const OLD_PERK_BITS = 255;

/**
 * Reads what the village knows and is finding out. A save from before research
 * knows what its perks have become, and the key technologies of every era it
 * has left behind: its hall could not have been raised without them. False when
 * it is present but broken. A technology this game does not have is dropped,
 * except by the strict loader.
 */
function readResearch(state: GameState, d: Partial<SaveData>, strict: boolean): boolean {
  state.rev++;
  if (d.rs === undefined) {
    if (d.pk !== undefined && (!Array.isArray(d.pk) || d.pk.length > 64)) return false;
    const era = eraOfHall(townHall(state)?.kind ?? 'townhall');
    for (const tech of keyTechs(era - 1)) state.known.add(tech);
    for (const perk of (d.pk ?? []) as unknown[]) {
      if (typeof perk !== 'string') return false;
      if (perk === 'cart') state.coins += OLD_CART_COST;
      else if (Object.hasOwn(OLD_PERKS, perk)) state.known.add(OLD_PERKS[perk]!.tech);
      else if (strict) return false;
    }
    const sows = state.known.has('seed_drill');
    for (const { era: from, tech } of Object.values(OLD_PERKS)) if (from <= era) state.known.add(tech);
    // The seed drill came with the era since the save: what grows is what each field keeps.
    if (!sows && state.known.has('seed_drill')) for (const b of state.buildings) if (b.crop) b.assign = b.crop.kind;
    return true;
  }
  if (!Array.isArray(d.rs) || d.rs.length !== 3) return false;
  const [known, running, done] = d.rs as unknown[];
  if (!Array.isArray(known) || known.length > 256 || !isFiniteNumber(done) || done < 0) return false;
  for (const tech of known as unknown[]) {
    if (typeof tech !== 'string') return false;
    if (Object.hasOwn(TECHS, tech) && !state.known.has(tech as TechKind)) state.known.add(tech as TechKind);
    else if (strict) return false;
  }
  if (running === 0) return true;
  if (typeof running !== 'string') return false;
  if (!Object.hasOwn(TECHS, running) || state.known.has(running as TechKind)) return !strict;
  state.research = { tech: running as TechKind, done };
  return true;
}

/** Food, wood and stone brought to something being built, or null when it is broken. */
function readGoods(raw: unknown): Job['brought'] | null {
  if (!Array.isArray(raw) || raw.length !== STORES.length || !raw.every((n) => isFiniteNumber(n) && n >= 0)) return null;
  return Object.fromEntries(STORES.map((what, i) => [what, raw[i] as number])) as Job['brought'];
}

/** Reads the Great Works that are begun. False when they are present but broken. One this game does not have is dropped, except by the strict loader. */
function readWorks(state: GameState, raw: unknown, strict: boolean): boolean {
  if (raw === undefined) return true;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return false;
  for (const [kind, entry] of Object.entries(raw)) {
    if (!Array.isArray(entry)) return false;
    const [step, done, ...goods] = entry as unknown[];
    const brought = readGoods(goods);
    if (!isInt(step) || step < 0 || step > GREAT_WORK_STEPS || !isFiniteNumber(done) || done < 0 || !brought) return false;
    if (Object.hasOwn(GREAT_WORKS, kind)) state.works[kind as GreatWorkKind] = { step, done, brought };
    else if (strict) return false;
  }
  return true;
}

/**
 * Reads how far the landmarks are. A village from before them has the
 * lighthouse it always saw shine; all the others are ruins to it. False when
 * it is present but broken. A landmark this game does not have is dropped,
 * except by the strict loader.
 */
function readLandmarks(state: GameState, raw: unknown, goods: unknown, strict: boolean): boolean {
  if (raw === undefined) {
    state.landmarks = { ...OLD_LANDMARKS };
    return true;
  }
  if (!Array.isArray(raw) || raw.length !== 4) return false;
  const [steps, running, done, season] = raw as unknown[];
  if (typeof steps !== 'object' || steps === null || Array.isArray(steps) || !isFiniteNumber(done) || done < 0 || !isInt(season) || season < -1) return false;
  for (const [kind, step] of Object.entries(steps)) {
    if (!isInt(step) || step < 0 || step > FINISHED) return false;
    if (Object.hasOwn(LANDMARKS, kind)) state.landmarks[kind as LandmarkKind] = step;
    else if (strict) return false;
  }
  state.fishSeason = season;
  if (running === 0) return true;
  if (typeof running !== 'string') return false;
  const step = Object.hasOwn(LANDMARKS, running) ? nextStep(state, running as LandmarkKind) : null;
  if (!step) return !strict;
  const brought = goods === undefined ? { food: 0, wood: 0, stone: 0, ...step.goods } : readGoods(goods);
  if (!brought) return false;
  state.restoring = { kind: running as LandmarkKind, done, brought };
  return true;
}

/**
 * Reads the crop each field keeps, and where the hands are switched off, into
 * `state`, which already has its buildings (with ids moved up by `idShift`).
 * False when they are present but broken. A crop for a building that is not
 * there is dropped, except by the strict loader.
 */
function readKept(state: GameState, d: Partial<SaveData>, idShift: number, strict: boolean): boolean {
  if (d.ab !== undefined) {
    if (!Array.isArray(d.ab) || d.ab.length > MAP_W * MAP_H) return false;
    for (const entry of d.ab as unknown[]) {
      if (!Array.isArray(entry) || entry.length !== 3) return false;
      const [id, crop, off] = entry as unknown[];
      if (!isInt(id) || !isInt(off) || off < 0 || (off & ~OLD_PERK_BITS) !== 0) return false;
      if (crop !== 0 && (typeof crop !== 'string' || !Object.hasOwn(OLD_CROPS, crop))) {
        if (strict) return false;
        continue;
      }
      const b = state.byId.get(id + idShift);
      if (!b || (crop !== 0 && !isKind(b.kind, 'field'))) {
        if (strict) return false;
        continue;
      }
      b.assign = crop === 0 ? null : keptCrop(state, crop as string);
      b.handsOff = d.rs !== undefined && off === 1;
    }
  }
  return true;
}

/** Reads the clocks that would otherwise start again on loading. False when they are present but broken. */
function readTimers(state: GameState, d: Partial<SaveData>, idShift: number): boolean {
  if (d.cf !== undefined) {
    if (!isFiniteNumber(d.cf) || d.cf < 0 || d.cf >= 1) return false;
    state.coinFrac = d.cf;
  }
  if (d.lt !== undefined) {
    if (!Array.isArray(d.lt) || d.lt.length > MAP_W * MAP_H) return false;
    for (const entry of d.lt as unknown[]) {
      if (!Array.isArray(entry) || entry.length !== 2 || !isInt(entry[0]) || !isInt(entry[1]) || entry[1] < 0) return false;
      const home = state.byId.get(entry[0] + idShift);
      if (home) home.leaveTimer = entry[1];
    }
  }
  return true;
}

/** Reads the buildings being improved. False when they are present but broken. */
function readImprovements(state: GameState, raw: unknown, before: boolean, idShift: number): boolean {
  if (raw === undefined) return true;
  if (!Array.isArray(raw) || raw.length > state.buildings.length) return false;
  const era = eraOfHall(townHall(state)?.kind ?? 'townhall');
  for (const entry of raw as unknown[]) {
    if (!Array.isArray(entry) || entry.length !== 3) return false;
    let [id, to, startedAt] = entry as unknown[];
    if (!isInt(id) || !isFiniteNumber(startedAt) || startedAt < 0 || startedAt > state.time) return false;
    const b = state.byId.get(id + idShift);
    if (!b || b.improvement) return false;
    if (before) {
      // The building has its new level by now: so does what it was becoming.
      if (typeof to !== 'string' || !(renamed(to) in BUILDINGS)) return false;
      to = levelOfAge(renamed(to) as BuildingKind, era);
      if (to === b.kind) continue;
    }
    if (BUILDINGS[b.kind].upgradeTo !== to) return false;
    b.improvement = { to: to as BuildingKind, startedAt };
    state.sites.push(b);
  }
  return true;
}

/** Reads which sorts of building the village is improving all of. False when it is present but broken. */
function readImproveAll(state: GameState, raw: unknown, strict: boolean): boolean {
  if (raw === undefined) return true;
  if (!Array.isArray(raw) || raw.length > 64) return false;
  for (const kind of raw as unknown[]) {
    if (typeof kind !== 'string') return false;
    const sound = Object.hasOwn(BUILDINGS, kind) && BASE_KIND[kind as BuildingKind] === kind && BUILDINGS[kind].upgradeTo && !isKind(kind, 'townhall')
      && !state.improveAll.includes(kind as BuildingKind);
    if (sound) state.improveAll.push(kind as BuildingKind);
    else if (strict) return false;
  }
  return true;
}

/** Reads life on the water into `state`. False when it is present but broken. */
function readWaterside(state: GameState, raw: unknown, strict: boolean): boolean {
  if (raw === undefined) return true;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return false;
  const w = raw as Partial<Record<keyof SavedWaterside, unknown>>;
  if (typeof w.b !== 'object' || w.b === null || Array.isArray(w.b)) return false;
  for (const [kind, count] of Object.entries(w.b)) {
    if (!isInt(count) || count < 0 || count > MAX_SAVE_VALUE) return false;
    if (!Object.hasOwn(FISH, kind)) {
      if (strict) return false;
      continue;
    }
    if (count > 0) state.waterside.book[kind as FishKind] = count;
  }
  if (!isInt(w.c) || w.c < 0 || w.c > MAX_SAVE_VALUE) return false;
  if (!isInt(w.n) || w.n < 0 || w.n > MAX_SAVE_VALUE) return false;
  if (!isInt(w.l) || w.l < -1 || w.l > MAX_SAVE_TIME) return false;
  if (!Array.isArray(w.t) || w.t.length > MAX_SAVED_PLACES) return false;
  for (const entry of w.t as unknown[]) {
    if (!Array.isArray(entry) || entry.length !== 2 || !isInt(entry[0]) || !isInt(entry[1])) return false;
    if (entry[0] < 0 || entry[1] < 0) return false;
    if (isSeaPlace(entry[0])) readSeaFish(state, entry[0], entry[1]);
    else state.waterside.taken.set(entry[0], entry[1]);
  }
  state.waterside.caught = w.c;
  state.waterside.lanternNights = w.n;
  state.waterside.lastLanternNight = w.l;
  return true;
}

const isStored = (v: unknown): v is Stored => (STORES as readonly unknown[]).includes(v);
const isOldGood = (v: unknown): boolean => typeof v === 'string' && (v === 'planks' || Object.hasOwn(OLD_GOODS, v));

/** What a saved good is worth in coins. */
const worthOf = (what: unknown): number =>
  isStored(what) ? VALUE[what] : what === 'planks' ? OLD_PLANK_WOOD * VALUE.wood : OLD_GOODS[what as string] ?? 0;

/**
 * A saved order (see `SavedOrder`): false when broken; a null order when it is
 * an old one, for goods that are gone or for several at once.
 */
function readOrder(raw: unknown, strict: boolean): (OldOrder & { id: number }) | false {
  if (!Array.isArray(raw) || raw.length < 4 || raw.length > 3 + MAX_ORDER_ITEMS) return false;
  const [id, coins, xp, ...items] = raw as unknown[];
  if (!isInt(id) || id < 1 || !isInt(coins) || coins < 0 || !isInt(xp) || xp < 0) return false;
  for (const item of items) {
    if (!Array.isArray(item) || item.length !== 2 || !isInt(item[1]) || item[1] < 1) return false;
    if (strict && !isStored(item[0]) && !isOldGood(item[0])) return false;
  }
  if (new Set(items.map((item) => (item as unknown[])[0])).size !== items.length) return false;
  const [want, count] = items[0] as [unknown, number];
  const worth = (items as [unknown, number][]).reduce((sum, [what, n]) => sum + n * worthOf(what), 0);
  return { id, coins, worth, order: items.length === 1 && isStored(want) ? { id, want, count, coins, xp } : null };
}

/**
 * Reads the store, the caravan and the merchant into `state`,
 * which already has its buildings. Goods from before there were only four
 * resources are paid out in coins, and planks go back to the wood they were
 * made from. Returns the orders of an old order board, and whether the caravan
 * asks for goods that are gone and needs a new order; or null when any of it is broken. Anything the game has never had is dropped, except
 * by the strict loader (backup codes), which refuses it.
 */
function readTrade(state: GameState, d: Partial<SaveData>, strict: boolean): { orders: OldOrder[]; caravan: boolean } | null {
  if (d.g !== undefined) {
    if (typeof d.g !== 'object' || d.g === null || Array.isArray(d.g)) return null;
    for (const [key, count] of Object.entries(d.g)) {
      if (!isInt(count) || count < 0) return null;
      if (key === 'wood' || key === 'stone') state[key] += count;
      else if (key === 'planks') state.wood += count * OLD_PLANK_WOOD;
      else if (Object.hasOwn(OLD_GOODS, key)) state.coins += count * OLD_GOODS[key]!;
      else if (strict) return null;
    }
  }

  const gone: { orders: OldOrder[]; caravan: boolean } = { orders: [], caravan: false };
  let maxOrderId = 0;
  if (d.o !== undefined) {
    if (!Array.isArray(d.o) || d.o.length > MAX_SAVED_SLOTS) return null;
    for (const entry of d.o as unknown[]) {
      if (!Array.isArray(entry) || entry.length !== 2) return null;
      const [readyAt, raw] = entry as unknown[];
      if (!isFiniteNumber(readyAt) || readyAt < 0) return null;
      if (raw === 0) continue;
      const parsed = readOrder(raw, strict);
      if (!parsed) return null;
      maxOrderId = Math.max(maxOrderId, parsed.id);
      gone.orders.push(parsed);
    }
  }
  if (d.cv !== undefined) {
    if (!Array.isArray(d.cv) || d.cv.length !== 3) return null;
    const [nextAt, leavesAt, raw] = d.cv as unknown[];
    if (!isFiniteNumber(nextAt) || nextAt < 0 || !isFiniteNumber(leavesAt) || leavesAt < 0) return null;
    const parsed = raw === 0 ? null : readOrder(raw, strict);
    if (parsed === false) return null;
    if (parsed) maxOrderId = Math.max(maxOrderId, parsed.id);
    const here = parsed !== null && leavesAt > 0;
    state.caravan = here ? { nextAt: 0, leavesAt, order: parsed.order } : { nextAt: parsed ? 0 : nextAt, leavesAt: 0, order: null };
    gone.caravan = here && !parsed.order;
  }
  const nextOrderId = optionalNumber(d.oi, 1, 1);
  if (nextOrderId === null || !Number.isInteger(nextOrderId)) return null;
  state.nextOrderId = Math.max(nextOrderId, maxOrderId + 1);

  if (d.m !== undefined) {
    if (!Array.isArray(d.m) || d.m.length !== 6) return null;
    const [nextAt, leavesAt, want, ...rest] = d.m as unknown[];
    if (!isFiniteNumber(nextAt) || nextAt < 0 || !isFiniteNumber(leavesAt) || leavesAt < 0) return null;
    if (rest.some((n) => !isInt(n) || n < 0) || (rest[2] as number) > 1) return null;
    if (strict && want !== 0 && !isStored(want) && !isOldGood(want)) return null;
    // Here with no deal (an old save), he offers a new one (see `deserialize`).
    state.merchant = { nextAt, leavesAt, deal: null, dealsLeft: 0 };
  }
  if (d.md !== undefined) {
    if (!Array.isArray(d.md) || d.md.length !== 5) return null;
    const [take, takes, give, gives, left] = d.md as unknown[];
    if (!isStored(take) || !isStored(give) || take === give) return null;
    if (!isInt(takes) || takes < 1 || !isInt(gives) || gives < 1 || !isInt(left) || left < 0) return null;
    if (state.merchant.leavesAt > 0) {
      state.merchant.deal = { take, takes, give, gives };
      state.merchant.dealsLeft = left;
    }
  }
  return gone;
}

/**
 * Reads what villagers wish for. A wish that no longer holds together (its
 * home, its building or its kind is gone) is left out, except by the strict
 * loader, which refuses it. Without any, every villager may have a new one.
 */
function readRequests(state: GameState, raw: unknown, idShift: number, strict: boolean): boolean {
  state.requests = emptyRequests();
  if (raw === undefined) return true;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return false;
  const { s, l, g, n = 0 } = raw as Partial<Record<keyof SavedRequests, unknown>>;
  if (!Array.isArray(s) || s.length > MAX_SAVED_SLOTS || !isFiniteNumber(g) || g < 0 || !isInt(n) || n < 0) return false;
  const isKind = (v: unknown): v is RequestKind => typeof v === 'string' && Object.hasOwn(REQUESTS, v);
  if (strict && (s.length !== REQUEST_SLOTS || (l !== 0 && !isKind(l)))) return false;
  state.requests.last = isKind(l) ? l : null;
  state.requests.gladUntil = Math.min(g, state.time + REQUEST_GLAD_MAX);
  // One that was cleared since is no home any more.
  state.requests.newHome = n > 0 && state.byId.has(n + idShift) ? n + idShift : 0;
  const kinds = new Set<RequestKind>();
  const homes = new Map<number, number>();
  const citizens = new Set<number>();
  for (const [i, entry] of (s as unknown[]).entries()) {
    if (!Array.isArray(entry) || entry.length !== 3 || !isFiniteNumber(entry[0]) || entry[0] < 0) return false;
    if (strict && entry[2] !== 0 && !isKind(entry[2])) return false;
    const slot = state.requests.slots[i];
    if (!slot) break;
    slot.readyAt = entry[0];
    slot.was = isKind(entry[2]) ? entry[2] : null;
    if (entry[1] === 0) continue;
    const wish = entry[1] as unknown;
    if (!Array.isArray(wish) || wish.length !== 12) return false;
    const [id, kind, citizen, home, need, from, target, what, tech, until, coins, xp] = wish as unknown[];
    if (![id, citizen, home, need, from, target, coins, xp].every((n) => isInt(n) && n >= 0) || !isFiniteNumber(until) || until < 0) return false;
    const homeId = (home as number) + idShift;
    const about = target === 0 ? 0 : (target as number) + idShift;
    const askers = homes.get(homeId) ?? 0;
    const sound = isKind(kind) && !kinds.has(kind) && (id as number) >= 1 && (need as number) >= 1
      && (what === 0 ? REQUESTS[kind].ask.do !== 'bring' : isStored(what) && REQUESTS[kind].ask.do === 'bring')
      && (tech === 0 || (typeof tech === 'string' && Object.hasOwn(TECHS, tech)))
      && (REQUESTS[kind].ask.do === 'improve' ? state.byId.has(about) : about === 0)
      && askers < (state.byId.get(homeId)?.residents ?? 0)
      && (citizen as number) >= 1 && (citizen as number) < state.nextId && !state.byId.has(citizen as number) && !citizens.has(citizen as number);
    if (!sound) {
      if (strict) return false;
      continue;
    }
    kinds.add(kind);
    homes.set(homeId, askers + 1);
    citizens.add(citizen as number);
    slot.request = {
      id: id as number, kind, citizen: citizen as number, home: homeId, need: need as number, from: from as number, target: about,
      what: (what || null) as Stored | null, tech: (tech || null) as TechKind | null,
      until: Math.min(until, state.time + REQUEST_STAY), coins: coins as number, xp: xp as number,
    };
    state.nextOrderId = Math.max(state.nextOrderId, (id as number) + 1);
  }
  return true;
}

/** Reads the ships. One that this version does not know, or that is about something no longer there, has sailed. */
function readShips(state: GameState, raw: unknown, idShift: number, strict: boolean): boolean {
  state.ships = emptyShips();
  if (raw === undefined) return true;
  if (!Array.isArray(raw) || raw.length !== 3) return false;
  const [slots, last, gifts] = raw as unknown[];
  const isKind = (v: unknown): v is ShipKind => typeof v === 'string' && Object.hasOwn(SHIPS, v);
  if (!Array.isArray(slots) || slots.length > MAX_SAVED_SLOTS || (strict && last !== 0 && !isKind(last))) return false;
  if (typeof gifts !== 'object' || gifts === null || Array.isArray(gifts)) return false;
  for (const [kind, n] of Object.entries(gifts)) {
    if (!isInt(n) || n < 0) return false;
    if ((REQUEST_GIFTS as readonly string[]).includes(kind)) state.ships.gifts[kind as BuildingKind] = n;
    else if (strict) return false;
  }
  state.ships.last = isKind(last) ? last : null;
  for (const [i, entry] of (slots as unknown[]).entries()) {
    if (!Array.isArray(entry) || entry.length !== 2 || !isFiniteNumber(entry[0]) || entry[0] < 0) return false;
    const slot = state.ships.slots[i];
    if (!slot) break;
    slot.nextAt = Math.min(entry[0], Math.max(SHIP_FIRST, state.time + SHIP_MAX_GAP));
    if (entry[1] === 0) continue;
    const ship = entry[1] as unknown;
    if (!Array.isArray(ship) || ship.length !== 16) return false;
    const [id, kind, until, what, need, from, target, x, y, part, startedAt, coins, xp, gives, count, prize] = ship as unknown[];
    if (![id, need, from, target, x, y, part, coins, xp, count].every((n) => isInt(n) && n >= 0) || ![until, startedAt].every((n) => isFiniteNumber(n) && n >= 0)) return false;
    const ask = isKind(kind) ? SHIPS[kind].ask.do : null;
    const thanks = isKind(kind) ? SHIPS[kind].gives : null;
    const about = target === 0 ? 0 : (target as number) + idShift;
    const sound = ask !== null && (id as number) >= 1 && (need as number) >= 1 && (what === 0 || isStored(what)) && (gives === 0 || isStored(gives))
      && (what === 0) === (ask === 'count' || ask === 'sight' || ask === 'find') && (gives === 0) === (ask !== 'swap')
      && (thanks === 'fish' ? typeof prize === 'string' && Object.hasOwn(FISH, prize) : thanks === 'decor' ? (REQUEST_GIFTS as readonly unknown[]).includes(prize) : prize === 0)
      && (ask === 'sight' ? state.byId.has(about) : about === 0) && inBounds(x as number, y as number);
    if (!sound) {
      if (strict) return false;
      continue;
    }
    slot.ship = {
      id: id as number, kind: kind as ShipKind, until: Math.min(until as number, state.time + SHIP_STAY), what: (what || null) as Stored | null,
      need: need as number, from: from as number, target: about, x: x as number, y: y as number, part: part as number, startedAt: startedAt as number,
      coins: coins as number, xp: xp as number, gives: (gives || null) as Stored | null, count: count as number,
      prize: (prize || null) as BuildingKind | FishKind | null,
    };
    state.nextOrderId = Math.max(state.nextOrderId, (id as number) + 1);
  }
  return true;
}

/** Reads the festivals. What stands in the village has been won, whatever the save says. */
function readFestivals(state: GameState, raw: unknown): boolean {
  const f = state.festivals = emptyFestivals();
  if (raw !== undefined) {
    if (!Array.isArray(raw) || raw.length !== 7) return false;
    const [bars, last, won, now, until, minute, fresh] = raw as unknown[];
    const isFestival = (v: unknown): v is FestivalKind => typeof v === 'string' && Object.hasOwn(FESTIVALS, v);
    if (!Array.isArray(bars) || bars.length !== 4 || !bars.every((n) => isFiniteNumber(n) && n >= 0 && n <= FESTIVAL_POINTS)) return false;
    if (!Array.isArray(won) || !won.every(isFestival) || new Set(won).size !== won.length || (now !== 0 && !isFestival(now))) return false;
    if (!isInt(last) || last < -1 || !isInt(minute) || minute < 0 || ![until, fresh].every((n) => isFiniteNumber(n) && n >= 0)) return false;
    Object.assign(f, { bars: [...bars], last, won: [...won], now: now || null, until: Math.min(until as number, state.time + FESTIVAL_SECONDS), minute, fresh });
  }
  for (const b of state.buildings) if (Object.hasOwn(FESTIVALS, b.kind) && !f.won.includes(b.kind as FestivalKind)) f.won.push(b.kind as FestivalKind);
  return true;
}

// ---- Hand-carried backup codes --------------------------------------------

const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[i] = c >>> 0;
}

function crc32Hex(ascii: string): string {
  let c = 0xffffffff;
  for (let i = 0; i < ascii.length; i++) {
    c = CRC_TABLE[(c ^ ascii.charCodeAt(i)) & 0xff]! ^ (c >>> 8);
  }
  return ((c ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
}

const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LUT = new Int8Array(128).fill(-1);
for (let i = 0; i < B64_CHARS.length; i++) B64_LUT[B64_CHARS.charCodeAt(i)] = i;

function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const a = bytes[i]!;
    const b = i + 1 < len ? bytes[i + 1]! : 0;
    const c = i + 2 < len ? bytes[i + 2]! : 0;
    const n = (a << 16) | (b << 8) | c;
    out += B64_CHARS[(n >>> 18) & 63]!;
    out += B64_CHARS[(n >>> 12) & 63]!;
    if (i + 1 < len) out += B64_CHARS[(n >>> 6) & 63]!;
    if (i + 2 < len) out += B64_CHARS[n & 63]!;
  }
  return out;
}

function base64ToBytes(str: string): Uint8Array | null {
  const len = str.length;
  if (len === 0 || len % 4 === 1) return null;
  const outLen = Math.floor((len * 3) / 4);
  const out = new Uint8Array(outLen);
  let p = 0;
  for (let i = 0; i < len; i += 4) {
    const c0 = str.charCodeAt(i);
    const c1 = str.charCodeAt(i + 1);
    const v0 = c0 < 128 ? B64_LUT[c0]! : -1;
    const v1 = c1 < 128 ? B64_LUT[c1]! : -1;
    if (v0 < 0 || v1 < 0) return null;
    const has2 = i + 2 < len;
    const has3 = i + 3 < len;
    const c2 = has2 ? str.charCodeAt(i + 2) : 0;
    const c3 = has3 ? str.charCodeAt(i + 3) : 0;
    const v2 = has2 ? (c2 < 128 ? B64_LUT[c2]! : -1) : 0;
    const v3 = has3 ? (c3 < 128 ? B64_LUT[c3]! : -1) : 0;
    if (v2 < 0 || v3 < 0) return null;
    out[p++] = (v0 << 2) | (v1 >>> 4);
    if (has2) out[p++] = ((v1 & 0x0f) << 4) | (v2 >>> 2);
    if (has3) out[p++] = ((v2 & 0x03) << 6) | v3;
  }
  return out;
}

async function deflateRaw(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream !== 'function') return null;
  try {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    const writeDone = writer.write(bytes as Uint8Array<ArrayBuffer>).then(() => writer.close()).catch(() => null);
    const reader = cs.readable.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
    }
    const wrote = await writeDone;
    if (wrote === null) return null;
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  } catch {
    return null;
  }
}

type InflateResult =
  | { ok: true; bytes: Uint8Array }
  | { ok: false; reason: 'unsupported' | 'too_large' | 'corrupt' };

async function inflateRaw(bytes: Uint8Array, maxBytes: number): Promise<InflateResult> {
  if (typeof DecompressionStream !== 'function') return { ok: false, reason: 'unsupported' };
  try {
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    const writeDone = writer.write(bytes as Uint8Array<ArrayBuffer>).then(() => writer.close()).catch(() => null);
    const reader = ds.readable.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        await writer.abort().catch(() => undefined);
        await writeDone;
        return { ok: false, reason: 'too_large' };
      }
      chunks.push(value);
    }
    const wrote = await writeDone;
    if (wrote === null) return { ok: false, reason: 'corrupt' };
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { ok: true, bytes: out };
  } catch {
    return { ok: false, reason: 'corrupt' };
  }
}

function formatCode(mode: 'J' | 'Z', bytes: Uint8Array): string {
  const payload = bytesToBase64(bytes);
  const crc = crc32Hex(`${BACKUP_VERSION}-${mode}-${payload}`);
  return `${BACKUP_PREFIX}-${BACKUP_VERSION}-${mode}-${crc}-${payload}`;
}

/** Encodes a village into an uncompressed backup code. Always works synchronously. */
export function encodeBackupSync(state: GameState, now: number): string {
  return backupCodeOf(serialize(state, now));
}

/** An uncompressed backup code holding saved data as it is, such as a save made by an older version. */
export function backupCodeOf(data: SaveData): string {
  return formatCode('J', new TextEncoder().encode(JSON.stringify(data)));
}

/** Encodes a village into a backup code, compressing with deflate-raw when available. */
export async function encodeBackup(state: GameState, now: number, options?: { compress?: boolean }): Promise<string> {
  const json = JSON.stringify(serialize(state, now));
  const utf8 = new TextEncoder().encode(json);
  if (options?.compress !== false) {
    const compressed = await deflateRaw(utf8);
    if (compressed && compressed.byteLength < utf8.byteLength) {
      return formatCode('Z', compressed);
    }
  }
  return formatCode('J', utf8);
}

/** Validates and decodes a backup code into a village state without ever throwing. */
export async function decodeBackup(input: unknown): Promise<BackupResult> {
  if (typeof input !== 'string') return err('not_code');
  if (input.length > MAX_BACKUP_LENGTH) return err('too_large');

  const cleaned = input.replace(/[\s\u200B-\u200D\uFEFF\u00AD]+/g, '');
  if (cleaned.length === 0) return err('empty');

  const header = /^MEADOWMERE-(\d+)-/i.exec(cleaned);
  if (!header) return err('not_code');

  const versionStr = header[1]!;
  if (versionStr.startsWith('0')) return err('corrupt');
  if (versionStr.length > 9) return err('newer_version');
  const version = Number(versionStr);
  if (version > BACKUP_VERSION) return err('newer_version');
  if (version < 1) return err('corrupt');

  const rest = cleaned.slice(header[0].length);
  const parts = /^([JZ])-([0-9a-f]{8})-([A-Za-z0-9+/]+)$/i.exec(rest);
  if (!parts) return err('corrupt');

  const mode = parts[1]!;
  if (mode !== 'J' && mode !== 'Z') return err('corrupt');
  const expectedCrc = parts[2]!.toLowerCase();
  const payload = parts[3]!;

  if (crc32Hex(`${version}-${mode}-${payload}`) !== expectedCrc) return err('corrupt');

  const rawBytes = base64ToBytes(payload);
  if (!rawBytes) return err('corrupt');

  let jsonBytes: Uint8Array;
  if (mode === 'J') {
    if (rawBytes.byteLength > MAX_DECOMPRESSED_BYTES) return err('too_large');
    jsonBytes = rawBytes;
  } else {
    const inflated = await inflateRaw(rawBytes, MAX_DECOMPRESSED_BYTES);
    if (!inflated.ok) return err(inflated.reason);
    jsonBytes = inflated.bytes;
  }

  let parsed: unknown;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(jsonBytes);
    parsed = JSON.parse(text);
  } catch {
    return err('corrupt');
  }

  if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
    const innerVersion = (parsed as { v?: unknown }).v;
    if (isFiniteNumber(innerVersion) && innerVersion > SAVE_VERSION) return err('newer_version');
  }

  const state = deserialize(parsed, true);
  if (!state) return err('corrupt');

  const rawSavedAt = (parsed as { savedAt?: unknown }).savedAt;
  const savedAt = isFiniteNumber(rawSavedAt) && rawSavedAt > 0 ? rawSavedAt : 0;

  return {
    ok: true,
    state,
    savedAt,
    summary: {
      level: state.level,
      population: state.population,
      coins: Math.floor(state.coins),
      savedAt,
    },
  };
}
