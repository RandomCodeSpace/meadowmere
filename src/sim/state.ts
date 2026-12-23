// Game state and the player's direct actions (place, remove, plant, harvest).
// Pure data and logic: nothing here touches the DOM or the renderer.

import {
  BASE_STORAGE, BASE_KIND, BUILDINGS, BUILD_LIMITS, CROPS, FESTIVALS, HAND_GAP, HAND_SECONDS, IRRIGATION_RADIUS, LEVEL_XP, MAP_H, MAP_W,
  MAX_HELP, MAX_LEVEL, REFUND, REQUEST_NEW_HOME_ERA, REQUEST_SLOTS, SHIPS_AT_ONCE, START_COINS, START_FOOD, WATER_VERSION, builtAs, isKind,
  LAND_LEVEL_CAP, LAND_LEVEL_FIRST, LAND_PLOTS_PER_LEVEL, LAND_PRICE_BASE, LAND_PRICE_GROWTH, LAND_PRICE_ROUND,
  LAND_PRICE_STEP, LAND_XP_SHARE, RING_PRICE_BASE, RING_PRICE_STEP,
  MATERIALS, OUTCROP_STONE, ROCK_STONE, TREE_REGROW_SECONDS, TREE_WOOD,
  GREAT_WORKS, STARS, STAR_TAXES, ORIGINAL_MAP_SIZE, VALLEY_MAP_SIZE, PLOT_COUNT, PLOT_MIN_LAND, PLOT_SIZE, PLOTS_X, PLOTS_Y, RING, START_PLOT_X, START_PLOT_Y,
  type BuildingDef, type BuildingKind, type CropKind, type FishKind, type GreatWorkKind, type Helped, type LandmarkKind, type NeedKind, type Region, type RequestKind, type ShipKind,
  type Resource, type TechKind, type FestivalKind,
  type Stored,
} from './defs';
import {
  buildTime, hands, helpMore, improveTime, payMore, priceShare, reachMore, refundMore, storeMore, yieldMore,
} from './research';
import type { Job } from './goods';
import type { WorkState } from './greatworks';
import type { LandmarkSteps } from './landmarks';
import { bySea, harbourOpen } from './shore';
import { atLeast, eraNeedsMet, eraOfHall, regionEra } from './eras';
import { cheer } from './festivals';
import { ripenedInSeason } from './seasons';
import { sownAgain } from './seeds';
import { emptyThanks, type Thanks } from './thanks';
import { HARBOUR_Y, NO_SEA, SEA_VERSION, coastRow, coastRows, riverAt, riverLine } from './coast';

export interface Crop {
  kind: CropKind;
  /** Game time (seconds) when it was planted. */
  plantedAt: number;
}

export type Needs = Record<NeedKind, number>;

export interface Building {
  id: number;
  kind: BuildingKind;
  /** Tile of the corner with the smallest x and y. */
  x: number;
  y: number;
  crop: Crop | null;
  /** When the crop last taken from this field was ripe, until it is sown again (see seeds.ts). Not saved. */
  restSince?: number;
  construction?: { kind: BuildingKind; startedAt: number };
  /**
   * Being improved into this kind. Until it is done the building stays what it
   * was: its homes, its work and its room in the store all go on.
   */
  improvement?: { to: BuildingKind; startedAt: number };
  /** Game time when the player last lent the builders a hand here (see `lendHand`). Not saved. */
  lentAt?: number;
  /** Pens only: game time (seconds) when the batch now being made was started. */
  batchStart: number;
  // The rest is only meaningful for homes.
  residents: number;
  happiness: number;
  needs: Needs;
  moveTimer: number;
  leaveTimer: number;
  /**
   * Homes only, derived from what stands around them (never saved): comfort
   * points at any hour, the extra after dark from lights, and the extra while
   * it rains from shelter. See `recompute` in sim.ts.
   */
  comfort: number;
  comfortNight: number;
  comfortRain: number;
  /**
   * Fields only: the crop the field keeps, sown again whenever it is empty
   * while the village has the seed drill (see src/sim/hands.ts), or null.
   */
  assign: CropKind | null;
  /** The player wants to bring in by hand what this one makes, whatever the village knows (see src/sim/hands.ts). */
  handsOff: boolean;
  /**
   * How much more a harvest or batch here gives, from the helpers that reach
   * it (0.5 = 50% more; see `HelpDef`) and what the village knows. Derived, never saved.
   */
  bonus: number;
}

/** `beyond`: past the map's edge, at a landmark or on the way between it and the map. */
export type CitizenState = 'home' | 'going' | 'visiting' | 'returning' | 'digging' | 'beyond';

export type CanalPhase = 'planned' | 'dug' | 'filled';

export interface CanalTile {
  /** 'planned' = staked route, 'dug' = dry ditch, 'filled' = water in state.water. */
  phase: CanalPhase;
  /** Seconds spent digging this tile so far (0..CANAL_DIG_SECONDS). */
  progress: number;
  /** Id of the villager currently assigned to dig this tile, or 0. Transient, not saved. */
  worker: number;
}

export interface Citizen {
  id: number;
  /** Home building id, or 0 for a stress-test walker. */
  home: number;
  /** Position in tile units; the centre of tile (3, 4) is (3.5, 4.5). */
  x: number;
  y: number;
  /** Position one step ago, for smooth drawing between steps. */
  px: number;
  py: number;
  dirX: number;
  dirY: number;
  path: number[];
  pi: number;
  state: CitizenState;
  timer: number;
  dest: number;
  tint: number;
  hidden: boolean;
  walking: boolean;
  /** Transient pause timer (seconds) after the player taps this villager to say hello. Not saved. */
  greetTimer?: number;
  /** Transient tile index of the planned canal this villager is walking to or digging. Not saved. */
  digTile?: number;
  /** Transient: the landmark this villager is going to, at, or coming back from, and the tile where the way there leaves the map. Not saved. */
  site?: LandmarkKind;
  way?: number;
  /** Transient: on such a trip, until home again: these find a way between wild trees. Not saved. */
  woods?: boolean;
  /** Transient: at work there, rather than on a visit. Not saved. */
  working?: boolean;
}

export type GameEvent =
  | { type: 'levelup'; level: number }
  | { type: 'movein'; building: number }
  | { type: 'leave'; building: number }
  | { type: 'quest'; text: string; reward: number; wood: number }
  /** A villager thanks the player for `what`, with a few coins (see thanks.ts). */
  | { type: 'thanks'; citizen: number; what: string; coins: number }
  | { type: 'merchant'; arrived: boolean }
  | { type: 'caravan'; arrived: boolean }
  /** A villager's wish was granted; `gift` is what they put by their home in return, if anything. */
  /** `waits`: there was no room for the present, so it waits in Build. */
  | { type: 'request'; request: Request; gift: BuildingKind | null; waits?: true }
  | { type: 'lanterns' }
  /** A season's festival begins. It gives its decoration, or a basket of goods when the village has that already. */
  | { type: 'festival'; kind: FestivalKind; basket: { what: Stored; count: number } | null }
  /** A ship was helped and pays; or, with -1 coins, the first ship ever that wants something. */
  | { type: 'ship'; ship: Ship; coins: number; gains: { emoji: string; text: string }[] }
  /** A building has become the next kind up. The town hall says so with `era` instead. */
  | { type: 'improved'; building: number }
  /** A step of a landmark is done. */
  | { type: 'landmark'; kind: LandmarkKind; step: number }
  /** A step of a Great Work is done. */
  | { type: 'work'; kind: GreatWorkKind; step: number }
  /** The rare fish of the season has come by itself. */
  | { type: 'guest'; fish: FishKind; first: boolean }
  /** The school has found out something new. */
  | { type: 'research'; tech: TechKind }
  /** The town hall was raised: the village is now in this era (see ERAS). */
  | { type: 'era'; era: number };

/** What a caravan asks for: bring this much of one resource, get these coins and experience. */
export interface Order {
  /** Never reused, so a button can name exactly the order it shows. */
  id: number;
  want: Stored;
  count: number;
  coins: number;
  xp: number;
}

/** What a villager wishes for (see src/sim/requests.ts). */
export interface Request {
  /** Never reused; shares its numbers with the orders. */
  id: number;
  kind: RequestKind;
  /** The villager who asks, and the building they live in. */
  citizen: number;
  home: number;
  /** How much is asked, and what the count was at when they asked. */
  need: number;
  from: number;
  /** The building to be improved, or 0. */
  target: number;
  /** The goods asked for, for a wish to be brought something. */
  what: Stored | null;
  /** The technology it is about, if any. */
  tech: TechKind | null;
  /** Game time it goes away. */
  until: number;
  coins: number;
  xp: number;
}

/** Room for one wish. Empty, somebody has a new one at `readyAt` (game time). */
export interface RequestSlot {
  request: Request | null;
  readyAt: number;
  /** The kind of the wish that was here before: the next here is another. */
  was: RequestKind | null;
}

export interface Requests {
  slots: RequestSlot[];
  /** The kind of the last wish there came: the next is another, wherever it comes. */
  last: RequestKind | null;
  /** Game time until which every home is glad of the wishes granted. */
  gladUntil: number;
  /** The home improved last, until somebody there wishes for something beside it (see REQUEST_NEW_HOME_ERA); 0 when there is none. */
  newHome: number;
}

/**
 * Caravans from the next town, while the village has a caravan stop. One at a
 * time; it waits at the stop with one big order until it is filled or it leaves.
 */
export interface Caravan {
  /** Game time of the next arrival; 0 while none is planned (no stop yet). */
  nextAt: number;
  /** Game time it leaves; 0 while none is here. */
  leavesAt: number;
  /** What the caravan here asks for; null while none is here. */
  order: Order | null;
}

/** The travelling merchant. Away while `leavesAt` is 0. */
export interface Merchant {
  /** Game time of his next arrival; 0 until the first visit has been planned. */
  nextAt: number;
  /** Game time he leaves; 0 while he is away. */
  leavesAt: number;
  /** What he swaps while he is here, and in how many more equal deals. */
  deal: MerchantDeal | null;
  dealsLeft: number;
}

/** What something costs, or gives back. */
export interface Cost {
  coins: number;
  wood: number;
  stone: number;
}

/** A ship at anchor that wants something (see src/sim/ships.ts). */
export interface Ship {
  /** Never reused; shares its numbers with the orders. */
  id: number;
  kind: ShipKind;
  /** Game time it stops asking, or the race is over. */
  until: number;
  /** The goods it asks for, how many, and what the count was at when it came. */
  what: Stored | null;
  need: number;
  from: number;
  /** The building it is about, or 0. */
  target: number;
  /** The tile it is about, for a place to be found. */
  x: number;
  y: number;
  /** Which part of a big order this is, from 1; 0 for any other. */
  part: number;
  /** Game time its race began, or 0. */
  startedAt: number;
  /** What it pays (for a trader, what the goods are worth), and the goods it gives. */
  coins: number;
  xp: number;
  gives: Stored | null;
  count: number;
  /** The decoration or the fish it leaves, if that is its thanks. */
  prize: BuildingKind | FishKind | null;
}

export interface ShipSlot {
  ship: Ship | null;
  /** Game time the next comes; 0 until that is planned. */
  nextAt: number;
}

export interface Ships {
  /** As many as may ever want something at once (see SHIPS_AT_ONCE). */
  slots: ShipSlot[];
  /** The kind of the last one there was: the next is another. Null before the first. */
  last: ShipKind | null;
  /** Presents (`BuildingDef.gift`, not a festival's) that wait to be put up, by kind. */
  gifts: Partial<Record<BuildingKind, number>>;
}

/** The merchant takes this much of one resource and gives that much of another. */
export interface MerchantDeal {
  take: Stored;
  takes: number;
  give: Stored;
  gives: number;
}

export interface Stats {
  planted: number;
  harvested: number;
  built: number;
  /** Homes improved in place. */
  upgraded: number;
  /** Times the player collected from a pen of animals. */
  collected: number;
  /** Wishes granted, and orders filled on the order board there was before them. */
  filled: number;
  /** Swaps with the travelling merchant. */
  traded: number;
  /** Caravan orders filled. */
  caravans: number;
  /** Crops the player harvested in their best season (see CROP_SEASONS). */
  seasonal: number;
  /** Potatoes the player harvested. */
  potatoes: number;
}

/** The season's festivals (see src/sim/festivals.ts). */
export interface Festivals {
  /** Points in the bar of each season (see SEASON_ORDER): what is not filled waits for the next year. */
  bars: number[];
  /** The season of the last festival, counted from the first day of the village (see `seasonNumber`), or -1. */
  last: number;
  /** Decorations won, in the order they came. */
  won: FestivalKind[];
  /** The festival that is on, or null, and the game time it ends. */
  now: FestivalKind | null;
  until: number;
  /** The minute of play the last points came in, and the points it has had. */
  minute: number;
  fresh: number;
}

/** Life on the water that the village remembers (see src/sim/water.ts). */
export interface Waterside {
  /** Fish caught of each kind, by the player or the fishers: the fish book. */
  book: Partial<Record<FishKind, number>>;
  /** Fish the player has caught by hand. */
  caught: number;
  /** For each place a fish shows (see `fishPlaces`), the last showing of it that was caught. */
  taken: Map<number, number>;
  /** Lantern nights held, and the number of the last (see `lanternNightNumber`), or -1. */
  lanternNights: number;
  lastLanternNight: number;
}

export interface GameState {
  seed: number;
  rng: number;
  /** Simulation seconds per real second, shared by devices playing this village. */
  speed: number;
  /** Game time in seconds. It runs only while the game is open and on screen. */
  time: number;
  /**
   * The phone's clock as local days since 1970 (see `localDays` in weather.ts)
   * while the player has chosen to follow it, else null. It only sets the light
   * (see `skyTime`): no rule reads it. Set by the game every frame; never saved.
   */
  localClock: number | null;
  /** This village began with a long first day (see LONG_DAY_SUNSET). Those from before there was one keep theirs. */
  longDay: boolean;
  coins: number;
  /** In store, each up to `storage`. An older save may hold more: it is kept until used. */
  food: number;
  wood: number;
  stone: number;
  xp: number;
  level: number;
  nextId: number;
  buildings: Building[];
  byId: Map<number, Building>;
  /** Building id occupying each tile, 0 when empty. */
  grid: Int32Array;
  /** 1 where the tile is water. */
  water: Uint8Array;
  /** Planned, dug (dry) and filled canal tiles, keyed by tileIndex(x, y). */
  canals: Map<number, CanalTile>;
  /** Bumps whenever water tiles or canal phases change. */
  waterRev: number;
  /** Version of the water generator used for this village (see WATER_VERSION). */
  waterVersion: number;
  /** Plots of the eastern edge that stay land by the sea, one bit a row of plots, or NO_SEA (see src/sim/coast.ts). */
  headlands: number;
  /** The first tile of sea in every row of the map, MAP_W or more where there is none. Derived. */
  coast: Uint8Array;
  citizens: Citizen[];
  /** Bumps whenever a building is added or removed. */
  rev: number;
  derivedRev: number;
  population: number;
  housing: number;
  jobs: number;
  /** The most food, wood and stone the store holds, each. Derived from the town hall and the barns. */
  storage: number;
  requests: Requests;
  festivals: Festivals;
  ships: Ships;
  /** Id the next wish or caravan's order gets. */
  nextOrderId: number;
  merchant: Merchant;
  caravan: Caravan;
  /** How much more taxes the homes pay, from the bakeries (0.1 = 10%). Derived. */
  taxBonus: number;
  /** How much more the villagers pay for the level of their homes (see `BuildingDef.rent`), on average. */
  rent: number;
  /**
   * The most buildings of each kind (or better) the village has had at once.
   * Each counts and pays its experience once, however often it is cleared and built again.
   */
  raised: Partial<Record<BuildingKind, number>>;
  /** The settlement era (index into ERAS), from the town hall's tier. Derived. */
  era: number;
  happiness: number;
  quest: number;
  /**
   * Ids of the goals whose reward has been paid. A goal's reward is paid once:
   * a goal that comes round again (the list was reordered) is passed over
   * without paying.
   */
  goalsPaid: string[];
  /** The goal that has come up (see `goalIndex` in quests.ts), or -1. Never saved. */
  goalUp: number;
  /** When the player last had something from the village, and what they had had and done by then (see thanks.ts). Only the time is saved. */
  thanks: Thanks;
  /** Fields harvested or sown with a tap for each since the game was opened (see stroke.ts). Not saved. */
  fieldTaps: number;
  /** The player slides a finger over several fields, or has been shown how. */
  strokeKnown: boolean;
  /** How many seconds fields have stood ripe or empty lately, until the player had sown them again (see seeds.ts). */
  fieldRest: number;
  /** Game time when there was last plenty of food in the store. Not saved. */
  plentyAt: number;
  stats: Stats;
  events: GameEvent[];
  coinFrac: number;
  needsTimer: number;
  /** Ids of buildings villagers like to walk to. Derived. */
  places: number[];
  /**
   * Everything with an id below this grew wild when the valley was made
   * (trees, rocks). Clearing it can yield materials but never a coin refund.
   */
  wildBelow: number;
  /** Buildings being built or improved, so only those need a clock. Derived. */
  sites: Building[];
  /** The sorts of building, by their first kind, that the village is improving all of, in the order asked for (see improve.ts). */
  improveAll: BuildingKind[];
  /** A felled wild tree keeps its original id, but the tile is free to build on. */
  regrowth: { id: number; kind: BuildingKind; x: number; y: number; cutAt: number }[];
  /** 1 for every plot of land the player owns, by plot index (see `plotIndex`). */
  owned: Uint8Array;
  waterside: Waterside;
  /** The technologies the village knows (see TECHS and src/sim/research.ts). */
  known: Set<TechKind>;
  /** The one being researched at the school, paid for, and how much of its `seconds` is done; or null. */
  research: { tech: TechKind; done: number } | null;
  /** How far each landmark is restored (see src/sim/landmarks.ts): 0 a ruin to 3 finished. One not named is a ruin. */
  landmarks: LandmarkSteps;
  /** The Great Works begun (see src/sim/greatworks.ts). Where one stands is a building of its name; the garden has its place in the sea. */
  works: Partial<Record<GreatWorkKind, WorkState>>;
  /** The landmark being worked on, with what has been brought for its step and how many of its seconds are done; or null. */
  restoring: (Job & { kind: LandmarkKind }) | null;
  /** The number of the last season that brought its rare fish (see `stepLandmarks`), or -1. */
  fishSeason: number;
  /** The part of a point of experience the technologies have come to. Never saved. */
  xpFrac: number;
  /** Fields and everything with a batch to make, for the hands to look after. Derived. */
  producers: Building[];
  /** Harvests and batches automation has brought in. A running count, never saved. */
  automated: number;
  /** Bumps whenever research starts, stops or ends, or hands or a kept crop change. Never saved. */
  techRev: number;
}

export const tileIndex = (x: number, y: number): number => y * MAP_W + x;
export const inBounds = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < MAP_W && y < MAP_H;

/** Deterministic random number in [0, 1); advances the state's generator. */
export function random(state: { rng: number }): number {
  let t = (state.rng = (state.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Deterministic hash of a tile to [0, 1). Used for terrain, never for gameplay rolls. */
export function hash2(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth noise in [0, 1) with features about `scale` tiles wide. */
export function smoothNoise(x: number, y: number, scale: number, seed: number): number {
  const fx = x / scale;
  const fy = y / scale;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const a = hash2(x0, y0, seed);
  const b = hash2(x0 + 1, y0, seed);
  const c = hash2(x0, y0 + 1, seed);
  const d = hash2(x0 + 1, y0 + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Corner of the 3×3 town hall on a map `size` tiles across: as near the middle as it goes. */
export const townHallAt = (size: number): number => Math.floor(size / 2) - 2;

/**
 * How far everything on the original map moves to sit the same way around the
 * town hall on today's map. 0 while the map has not grown.
 */
export const GROWN_X = townHallAt(MAP_W) - townHallAt(ORIGINAL_MAP_SIZE);
export const GROWN_Y = townHallAt(MAP_H) - townHallAt(ORIGINAL_MAP_SIZE);

/**
 * Which region of the map a tile lies in (see `Region`): the valley in the
 * middle, or the region of the nearest edge within `RING` tiles of it. Where
 * two edges are equally near (the diagonal of a corner) the first of north
 * (y = 0), east (x = MAP_W - 1), south and west wins.
 */
export function regionAt(x: number, y: number): Region {
  const north = y;
  const east = MAP_W - 1 - x;
  const south = MAP_H - 1 - y;
  const west = x;
  const near = Math.min(north, east, south, west);
  if (near >= RING) return 'valley';
  if (near === north) return 'hills';
  if (near === east) return 'river';
  if (near === south) return 'forest';
  return 'road';
}

/** How many tiles into the ring a tile lies: 0 in the valley, up to RING at the map's edge. */
export function ringDepth(x: number, y: number): number {
  return Math.max(0, RING - Math.min(y, MAP_W - 1 - x, MAP_H - 1 - y, x));
}

/**
 * The middle of the river at row y, in tiles: it winds down the eastern
 * region from the top of the map to the bottom in a village from before the
 * sea (see src/sim/coast.ts for the others), never nearer the valley than
 * two tiles, so it never floods land a village moved from a smaller map had.
 */
export function riverCentre(y: number, seed: number): number {
  const phase = riverPhase(seed);
  return MAP_W - RING + 6 + 1.6 * Math.sin(y / 7.5 + phase) + 0.7 * Math.sin(y / 3.1 + phase * 2);
}
/** Where along its bends the river starts, for a seed (see `riverCentre`). */
export const riverPhase = (seed: number): number => hash2(seed, 7, 613) * Math.PI * 2;
/** Half the river's width, in tiles. */
export const RIVER_HALF = 1.45;

/**
 * True when the river covers tile (x, y), its bends worked out from the seed.
 * Defined past the map's edge too, where the scenery carries the river on.
 */
export function riverTile(x: number, y: number, seed: number): boolean {
  return Math.abs(x + 0.5 - riverCentre(y + 0.5, seed)) < RIVER_HALF + (hash2(x, y, seed + 617) - 0.5) * 0.2;
}

/** The ponds, the brook and the river as they lay before the sea, for the last seed asked for. */
let before: { seed: number; water: Uint8Array } | null = null;
/** Where water lay before the sea, in a village made by it: nothing grows wild there, as an older game would see it stand in water. */
function oldWater(state: GameState, x: number, y: number): boolean {
  if (state.waterVersion < SEA_VERSION) return false;
  if (before?.seed !== state.seed) before = { seed: state.seed, water: createWater(state.seed, SEA_VERSION - 1) };
  return before.water[tileIndex(x, y)] === 1;
}

/** Where the valley's own map (VALLEY_MAP_SIZE) starts on today's map. */
const VALLEY_X = townHallAt(MAP_W) - townHallAt(VALLEY_MAP_SIZE);
const VALLEY_Y = townHallAt(MAP_H) - townHallAt(VALLEY_MAP_SIZE);

/** The row the western road runs along, from the map's edge to the valley: through the town hall's middle. */
export const ROAD_Y = townHallAt(MAP_H) + 1;

/**
 * Ponds, placed from the middle of the map. The first two were on the
 * original map and keep their place around the town hall; the third lies
 * wholly in the land the bigger valley added (below row 60 of today's map,
 * past the bottom edge of a moved 48×48 village even with the shore's
 * wobble), so it never floods anything an old village had.
 */
const PONDS = [
  { cx: 12.5, cy: -12.5, rx: 5.4, ry: 3.7 },
  { cx: -14.5, cy: 13.5, rx: 3.6, ry: 2.7 },
  { cx: 26.5, cy: 28.0, rx: 4.4, ry: 3.1 },
];

/**
 * Extra ponds added in water version 2: two small ponds inside the starting
 * 2×2 plots and one in the eastern meadow, so water is reachable early. Kept
 * out of version 1 so existing villages never change under the player.
 */
const EXTRA_PONDS = [
  { cx: -8.5, cy: -8.5, rx: 2.5, ry: 1.9 },
  { cx: 8.0, cy: 8.0, rx: 2.6, ry: 2.0 },
  { cx: 20.5, cy: 6.5, rx: 3.1, ry: 2.4 },
];

/**
 * Of all these ponds, the ones a village made by the sea has: one beside the
 * hall on either side and one in the south-west. The harbour bay lies where
 * the others were, or gives the valley as much water as they did.
 */
const SEA_VILLAGE_PONDS = [EXTRA_PONDS[0]!, EXTRA_PONDS[1]!, PONDS[1]!];

/** Middle of the valley brook at row y (from version 2 on, strictly inside the valley). */
function brookCentre(y: number, seed: number): number {
  const phase = hash2(seed, 19, 641) * Math.PI * 2;
  return MAP_W / 2 + 13.5 + 1.8 * Math.sin(y / 5.5 + phase);
}

/** The rows where the brook of a village made by the sea rises, and where it begins to bend east into the head of the bay. */
const SEA_BROOK = { from: 29, bend: 33 } as const;
/** Middle of that brook at row y: at HARBOUR_Y the whole of it is in the bay, whatever the seed. */
function seaBrookCentre(y: number, seed: number): number {
  const t = Math.max(0, Math.min(1, (y - SEA_BROOK.bend) / (HARBOUR_Y - SEA_BROOK.bend)));
  const own = brookCentre(y, seed);
  return own + (coastRow(HARBOUR_Y, seed) + 1 - own) * t * t * (3 - 2 * t);
}

/** The water of a map; `headlands` as in `GameState`, by default the sea of a village made by it and none before. */
export function createWater(seed: number, version = 1, headlands = version >= SEA_VERSION ? 0 : NO_SEA): Uint8Array {
  const water = new Uint8Array(MAP_W * MAP_H);
  const village = { seed, waterVersion: version, headlands };
  const coast = coastRows(village);
  const bySea = version >= SEA_VERSION;
  const ponds = bySea ? SEA_VILLAGE_PONDS : version >= 2 ? [...PONDS, ...EXTRA_PONDS] : PONDS;
  // The brook runs past the starting valley; in a village made by the sea, into the head of the bay.
  const [brookFrom, brookTo] = bySea ? [SEA_BROOK.from, HARBOUR_Y] : [18, 48];
  const brookAt = bySea ? seaBrookCentre : brookCentre;
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      // The wobble of the shore is worked out in the original map's tiles, so a
      // village moved from it keeps exactly the ponds it had.
      const wobble = (hash2(x - GROWN_X, y - GROWN_Y, seed) - 0.5) * 0.3;
      for (const p of ponds) {
        const dx = (x + 0.5 - MAP_W / 2 - p.cx) / p.rx;
        const dy = (y + 0.5 - MAP_H / 2 - p.cy) / p.ry;
        if (dx * dx + dy * dy + wobble < 1) water[tileIndex(x, y)] = 1;
      }
      // A gentle brook along the east side of the starting valley.
      if (version >= 2 && y >= brookFrom && y <= brookTo && regionAt(x, y) === 'valley') {
        let half = 1.05 + (hash2(x, y, seed + 643) - 0.5) * 0.18;
        // As wide across its own course where it bends.
        if (bySea) half *= Math.sqrt(1 + (brookAt(y + 1, seed) - brookAt(y, seed)) ** 2);
        if (Math.abs(x + 0.5 - brookAt(y + 0.5, seed)) < half) water[tileIndex(x, y)] = 1;
      }
      // The sea, and the river in the eastern region.
      if (x >= coast[y]! || (x >= MAP_W - RING && riverAt(village, x, y))) water[tileIndex(x, y)] = 1;
    }
  }
  return water;
}

export function emptyRequests(): Requests {
  return { slots: Array.from({ length: REQUEST_SLOTS }, () => ({ request: null, readyAt: 0, was: null })), last: null, gladUntil: 0, newHome: 0 };
}

function emptyNeeds(): Needs {
  return { food: 0, water: 0, jobs: 0, market: 0, beauty: 0 };
}

function makeBuilding(id: number, kind: BuildingKind, x: number, y: number): Building {
  return {
    id, kind, x, y, crop: null, batchStart: 0,
    residents: 0, happiness: 50, needs: emptyNeeds(), moveTimer: 0, leaveTimer: 0,
    comfort: 0, comfortNight: 0, comfortRain: 0,
    assign: null, handsOff: false, bonus: 0,
  };
}

function occupy(state: GameState, b: Building, value: number): void {
  const def = BUILDINGS[b.kind];
  for (let dy = 0; dy < def.h; dy++) {
    for (let dx = 0; dx < def.w; dx++) state.grid[tileIndex(b.x + dx, b.y + dy)] = value;
  }
}

/** Adds a building with no checks and no cost. Used by new-game setup and loading. */
export function insertBuilding(state: GameState, kind: BuildingKind, x: number, y: number, id?: number): Building {
  const b = makeBuilding(id ?? state.nextId++, kind, x, y);
  // A pen starts its first batch the moment it is built.
  b.batchStart = state.time;
  state.buildings.push(b);
  state.byId.set(b.id, b);
  occupy(state, b, b.id);
  for (let i = state.regrowth.length - 1; i >= 0; i--) {
    const tree = state.regrowth[i]!;
    if (state.grid[tileIndex(tree.x, tree.y)] === b.id) state.regrowth.splice(i, 1);
  }
  state.rev++;
  return b;
}

export function emptyState(seed: number, waterVersion = 1, headlands = waterVersion >= SEA_VERSION ? 0 : NO_SEA): GameState {
  return {
    seed, rng: seed | 0, speed: 1, time: 0, localClock: null, longDay: false,
    coins: START_COINS, food: START_FOOD, wood: 0, stone: 0, xp: 0, level: 1, nextId: 1,
    buildings: [], byId: new Map(), grid: new Int32Array(MAP_W * MAP_H),
    water: createWater(seed, waterVersion, headlands), canals: new Map(), waterRev: 1, waterVersion,
    headlands, coast: coastRows({ seed, waterVersion, headlands }), citizens: [],
    rev: 1, derivedRev: 0,
    population: 0, housing: 0, jobs: 0, storage: BASE_STORAGE, taxBonus: 0, rent: 0, raised: {}, era: 0,
    requests: emptyRequests(), festivals: emptyFestivals(), ships: emptyShips(), nextOrderId: 1,
    merchant: { nextAt: 0, leavesAt: 0, deal: null, dealsLeft: 0 },
    caravan: { nextAt: 0, leavesAt: 0, order: null },
    happiness: 50, quest: 0, goalsPaid: [], goalUp: -1, thanks: emptyThanks(), fieldTaps: 0, strokeKnown: false, fieldRest: 0, plentyAt: 0,
    stats: { planted: 0, harvested: 0, built: 0, upgraded: 0, collected: 0, filled: 0, traded: 0, caravans: 0, seasonal: 0, potatoes: 0 },
    events: [], coinFrac: 0, needsTimer: 0, places: [], wildBelow: 0, sites: [], improveAll: [], regrowth: [],
    // A blank map owns all its land; `newGame` keeps only the middle.
    owned: new Uint8Array(PLOT_COUNT).fill(1),
    waterside: emptyWaterside(),
    known: new Set(), research: null, landmarks: {}, works: {}, restoring: null, fishSeason: -1, xpFrac: 0, producers: [], automated: 0, techRev: 0,
  };
}

export function emptyFestivals(): Festivals {
  return { bars: [0, 0, 0, 0], last: -1, won: [], now: null, until: 0, minute: 0, fresh: 0 };
}

export function emptyShips(): Ships {
  return { slots: Array.from({ length: Math.max(...SHIPS_AT_ONCE) }, () => ({ ship: null, nextAt: 0 })), last: null, gifts: {} };
}

export function emptyWaterside(): Waterside {
  return { book: {}, caught: 0, taken: new Map(), lanternNights: 0, lastLanternNight: -1 };
}

export const TOWNHALL_X = townHallAt(MAP_W);
export const TOWNHALL_Y = townHallAt(MAP_H);

/** A tree of the valley's mix for this tile: pine woods in patches, broadleaf elsewhere with the odd birch. */
function treeAt(x: number, y: number, seed: number): BuildingKind {
  const pine = smoothNoise(x, y, 9, seed + 37) > 0.5;
  return pine ? 'tree_pine' : hash2(x, y, seed + 53) < 0.22 ? 'tree_birch' : 'tree_oak';
}

/** True when the 2×2 block from (x, y) is on the map, dry, free and all in `region`. */
function freeBlock(state: GameState, x: number, y: number, region: Region): boolean {
  for (let dy = 0; dy < 2; dy++) {
    for (let dx = 0; dx < 2; dx++) {
      const tx = x + dx;
      const ty = y + dy;
      if (!inBounds(tx, ty) || regionAt(tx, ty) !== region) return false;
      const i = tileIndex(tx, ty);
      if (state.water[i] || state.grid[i] || oldWater(state, tx, ty)) return false;
    }
  }
  return true;
}

/**
 * What grows wild on a free tile of the outer ring: stony hills with crags
 * and the odd pine; a meadow by the river; deep forest with wild berries; open
 * country along the western road, which is already laid to the valley.
 */
function growRegion(state: GameState, region: Exclude<Region, 'valley'>, x: number, y: number, id?: number): Building | null {
  const roll = hash2(x, y, state.seed + 23);
  const seed = state.seed;
  switch (region) {
    case 'hills': {
      if (roll < 0.035 && freeBlock(state, x, y, 'hills')) return insertBuilding(state, 'outcrop', x, y, id);
      if (roll < 0.15) return insertBuilding(state, 'rock', x, y, id);
      if (roll < 0.15 + 0.12 * smoothNoise(x, y, 5, seed + 71)) return insertBuilding(state, 'tree_pine', x, y, id);
      return null;
    }
    case 'river': {
      // Trees along the banks, thinning away from the water.
      const river = state.waterVersion >= SEA_VERSION ? riverLine : riverCentre;
      const bank = Math.abs(x + 0.5 - river(y + 0.5, seed));
      const chance = bank < 3.2 ? 0.16 : 0.06;
      if (roll < chance) return insertBuilding(state, hash2(x, y, seed + 53) < 0.4 ? 'tree_birch' : 'tree_oak', x, y, id);
      if (roll > 0.995) return insertBuilding(state, 'rock', x, y, id);
      return null;
    }
    case 'forest': {
      // Thick woods with clearings, and wild berries in the undergrowth.
      const thick = smoothNoise(x, y, 5, seed + 79) > 0.32 ? 0.42 : 0.1;
      if (roll < thick) return insertBuilding(state, treeAt(x, y, seed), x, y, id);
      if (roll > 0.975) return insertBuilding(state, 'berry_bush', x, y, id);
      return null;
    }
    case 'road': {
      if (y === ROAD_Y) return insertBuilding(state, 'road', x, y, id);
      // A verge kept clear either side of the road.
      if (Math.abs(y - ROAD_Y) <= 2) return null;
      if (roll < 0.07) return insertBuilding(state, treeAt(x, y, seed), x, y, id);
      if (roll > 0.993) return insertBuilding(state, 'rock', x, y, id);
      return null;
    }
  }
}

/**
 * What grows wild on a free tile when the valley is made: woods in patches,
 * the odd rock, and a clearing around the town hall; in the outer ring, each
 * region's own (see `growRegion`). Decided by the tile and the seed alone.
 * Returns what was put there, if anything.
 */
export function growWild(state: GameState, x: number, y: number, id?: number): Building | null {
  const i = tileIndex(x, y);
  if (state.water[i] || state.grid[i] || oldWater(state, x, y)) return null;
  const region = regionAt(x, y);
  if (region !== 'valley') return growRegion(state, region, x, y, id);
  // Keep a clearing around the town hall for the player's first buildings.
  const fromCentre = Math.max(Math.abs(x + 0.5 - MAP_W / 2), Math.abs(y + 0.5 - MAP_H / 2));
  if (fromCentre < 7.5) return null;
  // Worked out on the valley's own map (see VALLEY_MAP_SIZE), so it grows as it always did:
  // woods in patches, thicker towards its edge, where it meets the ring.
  const vx = x - VALLEY_X;
  const vy = y - VALLEY_Y;
  const edge = Math.min(vx, vy, VALLEY_MAP_SIZE - 1 - vx, VALLEY_MAP_SIZE - 1 - vy);
  const forest = smoothNoise(vx, vy, 6, state.seed + 11);
  let chance = forest > 0.6 ? 0.42 : 0.012;
  if (edge < 3) chance += 0.2;
  const roll = hash2(vx, vy, state.seed + 23);
  if (roll < chance) return insertBuilding(state, treeAt(vx, vy, state.seed), x, y, id);
  if (roll > 0.992) return insertBuilding(state, 'rock', x, y, id);
  return null;
}

export function newGame(seed: number): GameState {
  const state = emptyState(seed, WATER_VERSION);
  insertBuilding(state, 'townhall', TOWNHALL_X, TOWNHALL_Y);

  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) growWild(state, x, y);
  }
  state.wildBelow = state.nextId;
  state.owned = startingLand();
  state.longDay = true;
  return state;
}

// ---- Land -------------------------------------------------------------------

export const plotIndex = (px: number, py: number): number => py * PLOTS_X + px;
export const plotColumn = (plot: number): number => plot % PLOTS_X;
export const plotRow = (plot: number): number => Math.floor(plot / PLOTS_X);
/** The plot a tile lies in. The tile must be on the map. */
export const plotOfTile = (x: number, y: number): number =>
  plotIndex(Math.min(PLOTS_X - 1, Math.floor(x / PLOT_SIZE)), Math.min(PLOTS_Y - 1, Math.floor(y / PLOT_SIZE)));

/** True for a plot in the 2×2 block in the middle of the map, which every village owns from the start. */
export function isStartPlot(plot: number): boolean {
  const dx = plotColumn(plot) - START_PLOT_X;
  const dy = plotRow(plot) - START_PLOT_Y;
  return dx >= 0 && dx < 2 && dy >= 0 && dy < 2;
}

/** The land a new village owns: the middle 2×2 block of plots. */
export function startingLand(): Uint8Array {
  const owned = new Uint8Array(PLOT_COUNT);
  for (let plot = 0; plot < PLOT_COUNT; plot++) if (isStartPlot(plot)) owned[plot] = 1;
  return owned;
}

/** Tiles covered by a plot: the corner with the smallest x and y, and the size. */
export function plotRect(plot: number): { x: number; y: number; w: number; h: number } {
  const x = plotColumn(plot) * PLOT_SIZE;
  const y = plotRow(plot) * PLOT_SIZE;
  // Tiles left over at the far edge (a map that is not a whole number of plots) belong to the last plot.
  const w = plotColumn(plot) === PLOTS_X - 1 ? MAP_W - x : PLOT_SIZE;
  const h = plotRow(plot) === PLOTS_Y - 1 ? MAP_H - y : PLOT_SIZE;
  return { x, y, w, h };
}

export function tileOwned(state: GameState, x: number, y: number): boolean {
  return state.owned[plotOfTile(x, y)] === 1;
}

/** True when any tile under a building is on land the player does not own. */
export function onWildLand(state: GameState, b: Building): boolean {
  const def = BUILDINGS[b.kind];
  if (def.w === 1 && def.h === 1) return state.owned[plotOfTile(b.x, b.y)] !== 1;
  for (let dy = 0; dy < def.h; dy++) {
    for (let dx = 0; dx < def.w; dx++) if (state.owned[plotOfTile(b.x + dx, b.y + dy)] !== 1) return true;
  }
  return false;
}

export function plotsOwned(state: GameState): number {
  let n = 0;
  for (let plot = 0; plot < PLOT_COUNT; plot++) n += state.owned[plot]!;
  return n;
}

/** Plots bought so far, not counting the ones every village starts with. */
export function plotsBought(state: GameState): number {
  let n = 0;
  for (let plot = 0; plot < PLOT_COUNT; plot++) if (state.owned[plot] && !isStartPlot(plot)) n++;
  return n;
}

/** The region a plot belongs to: the region at its middle (a corner plot goes with the edge that wins there). */
export function plotRegion(plot: number): Region {
  const r = plotRect(plot);
  return regionAt(r.x + Math.floor(r.w / 2), r.y + Math.floor(r.h / 2));
}

/** 1 for every plot of the outer ring, by plot index. Worked out once: it depends only on the map. */
const RING_PLOTS = ((): Uint8Array => {
  const ring = new Uint8Array(PLOT_COUNT);
  for (let plot = 0; plot < PLOT_COUNT; plot++) if (plotRegion(plot) !== 'valley') ring[plot] = 1;
  return ring;
})();

/** True for a plot of the outer ring, which has prices of its own (see RING_PRICE_BASE). */
export function isRingPlot(plot: number): boolean {
  return RING_PLOTS[plot] === 1;
}

/** Plots of the outer ring bought so far. */
export function ringPlotsBought(state: GameState): number {
  let n = 0;
  for (let plot = 0; plot < PLOT_COUNT; plot++) if (state.owned[plot] && RING_PLOTS[plot]) n++;
  return n;
}

/** Plots of the valley bought so far: what valley prices go up with. */
export function valleyPlotsBought(state: GameState): number {
  return plotsBought(state) - ringPlotsBought(state);
}

/** Coins the n-th valley plot bought costs (n from 0). */
export function landPriceFor(n: number): number {
  const raw = LAND_PRICE_BASE + LAND_PRICE_STEP * n + LAND_PRICE_GROWTH * n * n;
  return Math.round(raw / LAND_PRICE_ROUND) * LAND_PRICE_ROUND;
}

/** Coins the m-th plot of the outer ring bought costs (m from 0). */
export function ringPriceFor(m: number): number {
  return Math.round((RING_PRICE_BASE + RING_PRICE_STEP * m) / LAND_PRICE_ROUND) * LAND_PRICE_ROUND;
}

/** Level the n-th valley plot bought needs (n from 0). */
export function landLevelFor(n: number): number {
  return Math.min(LAND_LEVEL_CAP, MAX_LEVEL, LAND_LEVEL_FIRST + Math.floor(n / LAND_PLOTS_PER_LEVEL));
}

/** What the next valley plot costs, whichever it is. */
export function landPrice(state: GameState): number {
  return landPriceFor(valleyPlotsBought(state));
}

/** Level the next valley plot needs, whichever it is. */
export function landLevel(state: GameState): number {
  return landLevelFor(valleyPlotsBought(state));
}

/** What this plot costs now: a valley price, or a ring price for a plot of the outer ring. */
export function plotPrice(state: GameState, plot: number): number {
  return isRingPlot(plot) ? ringPriceFor(ringPlotsBought(state)) : landPrice(state);
}

/** Level this plot needs now. */
export function plotLevel(state: GameState, plot: number): number {
  return isRingPlot(plot) ? LAND_LEVEL_FIRST : landLevel(state);
}

/** True when a plot shares an edge with one the player owns. */
export function plotBordersOwned(state: GameState, plot: number): boolean {
  const px = plotColumn(plot);
  const py = plotRow(plot);
  return (px > 0 && state.owned[plot - 1] === 1)
    || (px < PLOTS_X - 1 && state.owned[plot + 1] === 1)
    || (py > 0 && state.owned[plot - PLOTS_X] === 1)
    || (py < PLOTS_Y - 1 && state.owned[plot + PLOTS_X] === 1);
}

/** Tiles of a plot that are not under the sea. */
export function plotLand(state: GameState, plot: number): number {
  const r = plotRect(plot);
  let land = 0;
  for (let y = r.y; y < r.y + r.h; y++) land += Math.max(0, Math.min(r.w, state.coast[y]! - r.x));
  return land;
}

/** Plots there are to own: all but those out in the sea. */
export function plotsForSale(state: GameState): number {
  let n = 0;
  for (let plot = 0; plot < PLOT_COUNT; plot++) if (state.owned[plot] || plotLand(state, plot) >= PLOT_MIN_LAND) n++;
  return n;
}

/** `sea`: hardly any land in it. `era`: land of an outer region the village's era has not opened yet (see ERAS). */
export type LandError = 'nowhere' | 'sea' | 'owned' | 'adjacent' | 'era' | 'level' | 'coins';

/** Why a plot cannot be bought right now, or null when it can. */
export function landError(state: GameState, plot: number): LandError | null {
  if (!Number.isInteger(plot) || plot < 0 || plot >= PLOT_COUNT) return 'nowhere';
  if (state.owned[plot]) return 'owned';
  if (plotLand(state, plot) < PLOT_MIN_LAND) return 'sea';
  if (!plotBordersOwned(state, plot)) return 'adjacent';
  if (state.era < regionEra(plotRegion(plot))) return 'era';
  if (state.level < plotLevel(state, plot)) return 'level';
  if (state.coins < plotPrice(state, plot)) return 'coins';
  return null;
}

/** Buys a plot of wild land. Returns the coins paid, or null if it could not be bought. */
export function buyPlot(state: GameState, plot: number): number | null {
  if (landError(state, plot)) return null;
  const price = plotPrice(state, plot);
  state.coins -= price;
  state.owned[plot] = 1;
  addXp(state, Math.round(price * LAND_XP_SHARE));
  return price;
}

/**
 * `shore`: a bridge or jetty that does not sit across the water the way it
 * must (see `BuildingDef.onWater`).
 * `connect`: a canal tile that does not touch water or another canal tile.
 */
export type PlaceError =
  | 'limit' | 'bounds' | 'wild' | 'water' | 'occupied' | 'shore' | 'region' | 'beside' | 'connect' | 'wood' | 'stone' | 'coins' | 'level' | 'era';

/** True when tile (x, y) is a dug/planned/filled canal tile. */
export function isCanal(state: GameState, x: number, y: number): boolean {
  return inBounds(x, y) && state.canals.has(tileIndex(x, y));
}

/** True when tile (x, y) is a canal tile that has filled with water. */
export function isFilledCanal(state: GameState, x: number, y: number): boolean {
  return inBounds(x, y) && state.canals.get(tileIndex(x, y))?.phase === 'filled';
}

/** Count of canal tiles that are filled with water. */
export function filledCanalCount(state: GameState): number {
  let n = 0;
  for (const c of state.canals.values()) if (c.phase === 'filled') n++;
  return n;
}

/** True when an orthogonal neighbour of (x, y) holds water (natural or filled canal). */
export function hasAdjacentWater(state: GameState, x: number, y: number): boolean {
  if (x > 0 && state.water[tileIndex(x - 1, y)]) return true;
  if (x < MAP_W - 1 && state.water[tileIndex(x + 1, y)]) return true;
  if (y > 0 && state.water[tileIndex(x, y - 1)]) return true;
  if (y < MAP_H - 1 && state.water[tileIndex(x, y + 1)]) return true;
  return false;
}

/** True when an orthogonal neighbour of (x, y) is water or another canal tile (planned, dug or filled). */
export function canalConnects(state: GameState, x: number, y: number): boolean {
  const dirs: [number, number][] = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  for (const [dx, dy] of dirs) {
    const nx = x + dx;
    const ny = y + dy;
    if (!inBounds(nx, ny)) continue;
    const i = tileIndex(nx, ny);
    if (state.water[i] || state.canals.has(i)) return true;
  }
  return false;
}

/** True when tile (x, y) has any water tile within IRRIGATION_RADIUS tiles (Chebyshev distance). */
export function isIrrigated(state: GameState, x: number, y: number): boolean {
  const x0 = Math.max(0, x - IRRIGATION_RADIUS);
  const x1 = Math.min(MAP_W - 1, x + IRRIGATION_RADIUS);
  const y0 = Math.max(0, y - IRRIGATION_RADIUS);
  const y1 = Math.min(MAP_H - 1, y + IRRIGATION_RADIUS);
  for (let ty = y0; ty <= y1; ty++) {
    const row = ty * MAP_W;
    for (let tx = x0; tx <= x1; tx++) {
      if (state.water[row + tx]) return true;
    }
  }
  return false;
}

/** Marks a planned canal tile at (x, y) for villagers to dig. Paid when marked. */
export function markCanal(state: GameState, x: number, y: number): boolean {
  if (placementError(state, 'canal', x, y)) return false;
  state.coins -= BUILDINGS.canal.cost;
  const regrowing = state.regrowth.findIndex(t => t.x === x && t.y === y);
  if (regrowing !== -1) state.regrowth.splice(regrowing, 1);
  state.canals.set(tileIndex(x, y), { phase: 'planned', progress: 0, worker: 0 });
  state.rev++;
  state.waterRev++;
  return true;
}

/**
 * Cancels a planned canal tile (full refund) or fills back a dug/filled canal
 * tile (REFUND share). Returns the coins refunded, or null when refused.
 */
export function cancelOrFillCanal(state: GameState, x: number, y: number): number | null {
  if (!inBounds(x, y)) return null;
  const i = tileIndex(x, y);
  const canal = state.canals.get(i);
  if (!canal) return null;
  if (state.grid[i] !== 0) return null;
  if (canal.worker) {
    const c = state.citizens.find((w) => w.id === canal.worker);
    if (c && c.digTile === i) {
      c.digTile = undefined;
      c.state = 'visiting';
      c.walking = false;
      c.path = [];
      c.pi = 0;
      c.timer = 0.5;
    }
  }
  const cost = BUILDINGS.canal.cost;
  const refund = canal.phase === 'planned' ? cost : Math.floor(cost * REFUND);
  if (canal.phase === 'filled') state.water[i] = 0;
  state.canals.delete(i);
  state.coins += refund;
  state.rev++;
  state.waterRev++;
  return refund;
}

/**
 * Floods every dug canal tile connected (through water or other dug tiles) to
 * existing water. Returns how many tiles filled in.
 */
export function floodCanals(state: GameState): number {
  const queue: number[] = [];
  for (const [i, canal] of state.canals) {
    if (canal.phase !== 'dug') continue;
    const x = i % MAP_W;
    const y = (i / MAP_W) | 0;
    if (hasAdjacentWater(state, x, y)) {
      canal.phase = 'filled';
      state.water[i] = 1;
      queue.push(i);
    }
  }
  let filled = queue.length;
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head]!;
    const x = i % MAP_W;
    const y = (i / MAP_W) | 0;
    const neighbours: [number, number][] = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]];
    for (const [nx, ny] of neighbours) {
      if (!inBounds(nx, ny)) continue;
      const ni = tileIndex(nx, ny);
      const next = state.canals.get(ni);
      if (!next || next.phase !== 'dug') continue;
      next.phase = 'filled';
      state.water[ni] = 1;
      queue.push(ni);
      filled++;
    }
  }
  if (filled > 0) {
    state.rev++;
    state.waterRev++;
  }
  return filled;
}

/** True when tile (x, y) is on the map and dry. */
function dry(state: GameState, x: number, y: number): boolean {
  return inBounds(x, y) && !state.water[tileIndex(x, y)];
}

/** True when tile (x, y) holds a bridge or a jetty. */
function onWaterAt(state: GameState, x: number, y: number): boolean {
  if (!inBounds(x, y)) return false;
  const id = state.grid[tileIndex(x, y)];
  return !!id && !!BUILDINGS[state.byId.get(id)?.kind ?? 'road'].onWater;
}

/**
 * True when a bridge or jetty of `kind`, three tiles along y from (x, y),
 * sits across the water as it must (see `BuildingDef.onWater`).
 */
export function spansWater(state: GameState, kind: BuildingKind, x: number, y: number): boolean {
  const def = BUILDINGS[kind];
  const last = y + def.h - 1;
  if (def.onWater === 'jetty') {
    // One end on the shore, everything else out on the water.
    for (const land of [y, last]) {
      let ok = true;
      for (let ty = y; ty <= last && ok; ty++) ok = dry(state, x, ty) === (ty === land);
      if (ok) return true;
    }
    return false;
  }
  if (def.onWater === 'bridge') {
    // The middle over water, and each end on the shore or reaching it (or a jetty or bridge) in one more step.
    for (let ty = y + 1; ty < last; ty++) if (dry(state, x, ty)) return false;
    const reaches = (end: number, past: number): boolean =>
      dry(state, x, end) || dry(state, x, past) || onWaterAt(state, x, past);
    return reaches(y, y - 1) && reaches(last, last + 1);
  }
  return false;
}

/**
 * Derived per-revision index over `state.buildings`, cached in a WeakMap so
 * copies like edit drafts (`startEdit`) never share state with the live village.
 * Automatically rebuilt whenever `state.rev`, `state.wildBelow`, or
 * `state.buildings.length` changes.
 */
export interface BuildingIndex {
  rev: number;
  wildBelow: number;
  length: number;
  /** Monotonic stamp incremented on every rebuild so downstream caches (e.g. `leftBehind`) stay in sync. */
  epoch: number;
  /** All homes (`def.housing > 0`), in `state.buildings` order. */
  homes: Building[];
  /** Fields and everything with `def.produce`, in `state.buildings` order. */
  producers: Building[];
  /** Buildings with `def.waterRadius > 0`, in `state.buildings` order. */
  wells: Building[];
  /** Buildings with `def.marketRadius > 0`, in `state.buildings` order. */
  markets: Building[];
  /** Buildings with `def.beauty > 0`, in `state.buildings` order. */
  pretty: Building[];
  /** Buildings with `def.helps`, in `state.buildings` order. */
  helpers: Building[];
  /** Buildings matching `isKind(b.kind, 'school')`, in `state.buildings` order. */
  schools: Building[];
  /** Buildings with `def.leisure`, in `state.buildings` order. */
  leisure: Building[];
  /** Buildings with `def.fishing`, in `state.buildings` order. */
  fishing: Building[];
  /** Buildings with `def.produce?.gives === 'wood' | 'stone'`, in `state.buildings` order. */
  materialProducers: Building[];
  /** Player buildings (`b.id >= state.wildBelow`), in `state.buildings` order. */
  player: Building[];
  /** First building matching `isKind(b.kind, 'townhall')`. */
  hall: Building | undefined;
  /** Last building matching `isKind(b.kind, 'townhall')` (for era resolution). */
  eraHall: Building | undefined;
  /** First building matching `isKind(b.kind, 'caravan_stop')`. */
  caravanStop: Building | undefined;
  /** Count of player buildings (including sites and upgrade tiers) by base kind. */
  playerBaseCounts: Partial<Record<BuildingKind, number>>;
  /** Count of all buildings by base kind. */
  baseCounts: Partial<Record<BuildingKind, number>>;
  /** Raw capacity totals before research multipliers. */
  housing: number;
  jobs: number;
  storage: number;
}

const buildingIndexCache = new WeakMap<GameState, BuildingIndex>();
let nextIndexEpoch = 1;

/** Returns the up-to-date derived index of `state.buildings`, rebuilding once per revision (or when `force` is true). */
export function buildingIndex(state: GameState, force = false): BuildingIndex {
  const cached = buildingIndexCache.get(state);
  const len = state.buildings.length;
  if (!force && cached && cached.rev === state.rev && cached.wildBelow === state.wildBelow && cached.length === len) {
    return cached;
  }
  const homes: Building[] = [];
  const producers: Building[] = [];
  const wells: Building[] = [];
  const markets: Building[] = [];
  const pretty: Building[] = [];
  const helpers: Building[] = [];
  const schools: Building[] = [];
  const leisure: Building[] = [];
  const fishing: Building[] = [];
  const materialProducers: Building[] = [];
  const player: Building[] = [];
  const playerBaseCounts: Partial<Record<BuildingKind, number>> = {};
  const baseCounts: Partial<Record<BuildingKind, number>> = {};
  let hall: Building | undefined;
  let eraHall: Building | undefined;
  let caravanStop: Building | undefined;
  let housing = 0;
  let jobs = 0;
  let storage = BASE_STORAGE;

  const buildings = state.buildings;
  const wildBelow = state.wildBelow;
  for (let i = 0; i < len; i++) {
    const b = buildings[i]!;
    const kind = b.kind;
    const def = BUILDINGS[kind];
    const base = BASE_KIND[kind];
    baseCounts[base] = (baseCounts[base] ?? 0) + 1;
    if (b.id >= wildBelow) {
      player.push(b);
      const pBase = b.construction ? BASE_KIND[b.construction.kind] : base;
      playerBaseCounts[pBase] = (playerBaseCounts[pBase] ?? 0) + 1;
    }
    if (base === 'townhall') {
      if (!hall) hall = b;
      eraHall = b;
    } else if (base === 'school') {
      schools.push(b);
    } else if (base === 'caravan_stop' && !caravanStop) {
      caravanStop = b;
    }
    if (def.housing) {
      homes.push(b);
      housing += def.housing;
    }
    if (def.jobs) jobs += def.jobs;
    if (def.storage) storage += def.storage;
    if (def.produce || base === 'field') producers.push(b);
    if (def.produce && (def.produce.gives === 'wood' || def.produce.gives === 'stone')) materialProducers.push(b);
    if (def.waterRadius) wells.push(b);
    if (def.marketRadius) markets.push(b);
    if (def.beauty) pretty.push(b);
    if (def.helps) helpers.push(b);
    if (def.leisure) leisure.push(b);
    if (def.fishing) fishing.push(b);
  }

  const idx: BuildingIndex = {
    rev: state.rev, wildBelow, length: len, epoch: nextIndexEpoch++,
    homes, producers, wells, markets, pretty, helpers, schools, leisure, fishing, materialProducers, player,
    hall, eraHall, caravanStop, playerBaseCounts, baseCounts, housing, jobs, storage,
  };
  buildingIndexCache.set(state, idx);
  return idx;
}

/** Count player buildings, including sites and all upgrade tiers, against the same allowance. */
export function buildingCount(state: GameState, kind: BuildingKind): number {
  return buildingIndex(state).playerBaseCounts[BASE_KIND[kind]] ?? 0;
}

/** How many of a kind (of any level) a village in `era` may have, or undefined for as many as it likes. */
export function buildLimit(kind: BuildingKind, era: number): number | undefined {
  const limits = BUILD_LIMITS[BASE_KIND[kind]];
  return limits?.[Math.min(era, limits.length - 1)];
}

export function atBuildLimit(state: GameState, kind: BuildingKind): boolean {
  const cap = buildLimit(kind, state.era);
  return cap !== undefined && buildingCount(state, kind) >= cap;
}

/** What a kind is when this village builds it now: the level of its age, with that level's name and price. */
export const defNow = (state: GameState, kind: BuildingKind): BuildingDef => BUILDINGS[builtAs(kind, state.era)];

/** True for a festival's decoration that the village has won, or a Great Work of its age, that stands nowhere, and for a present that waits to be put up. */
export function canPutUp(state: GameState, kind: BuildingKind): boolean {
  const mine = Object.hasOwn(GREAT_WORKS, kind) ? state.era + 1 >= GREAT_WORKS[kind as GreatWorkKind].age : state.festivals.won.includes(kind as FestivalKind);
  return (state.ships.gifts[kind] ?? 0) > 0 || (mine && buildingCount(state, kind) === 0);
}

/** Why `kind` cannot go at (x, y), or null when it can. */
export function placementError(state: GameState, kind: BuildingKind, x: number, y: number, free = false): PlaceError | null {
  const def = BUILDINGS[kind];
  if (!inBounds(x, y) || !inBounds(x + def.w - 1, y + def.h - 1)) return 'bounds';
  for (let dy = 0; dy < def.h; dy++) {
    for (let dx = 0; dx < def.w; dx++) {
      const tx = x + dx;
      const ty = y + dy;
      const i = tileIndex(tx, ty);
      if (!tileOwned(state, tx, ty)) return 'wild';
      if (kind === 'canal') {
        if (state.water[i] || state.canals.has(i)) return 'water';
        if (state.grid[i]) return 'occupied';
        continue;
      }
      const roadOnCanal = kind === 'road' && isFilledCanal(state, tx, ty);
      if (state.water[i] && !def.onWater && !roadOnCanal) return 'water';
      if (state.canals.has(i) && !def.onWater && !roadOnCanal) return 'occupied';
      if (state.grid[i]) return 'occupied';
    }
  }
  if (kind === 'canal' && !canalConnects(state, x, y)) return 'connect';
  if (def.onWater && !spansWater(state, kind, x, y)) return 'shore';
  if (def.region && !(harbourOpen(state, kind) && bySea(state, x, y, def.w, def.h))) {
    for (let dy = 0; dy < def.h; dy++) {
      for (let dx = 0; dx < def.w; dx++) if (regionAt(x + dx, y + dy) !== def.region) return 'region';
    }
  }
  if (def.beside && !besides(state, def.beside, x, y, def.w, def.h)) return 'beside';
  if (!free) {
    if (state.level < def.level) return 'level';
    if (state.era < (def.era ?? 0)) return 'era';
    if (def.gift ? !canPutUp(state, kind) : atBuildLimit(state, kind)) return 'limit';
    const now = defNow(state, kind);
    if (state.coins < now.cost) return 'coins';
    for (const m of MATERIALS) if (state[m] < (now[m] ?? 0)) return m;
  }
  return null;
}

/** True when a tile touching the side of the `w` × `h` block from (x, y) is open water, or a path. */
export function besides(state: GameState, what: 'water' | 'road', x: number, y: number, w: number, h: number): boolean {
  const test = (tx: number, ty: number): boolean => {
    if (!inBounds(tx, ty)) return false;
    const i = tileIndex(tx, ty);
    if (what === 'water') return state.water[i] === 1 && state.grid[i] === 0;
    const id = state.grid[i];
    return !!id && state.byId.get(id)?.kind === 'road';
  };
  for (let d = 0; d < w; d++) if (test(x + d, y - 1) || test(x + d, y + h)) return true;
  for (let d = 0; d < h; d++) if (test(x - 1, y + d) || test(x + w, y + d)) return true;
  return false;
}

/**
 * Totals that follow directly from which buildings exist. Refreshed at once
 * when the player builds or clears, so a harvest in the same moment already
 * counts the new barn.
 */
export function refreshCapacity(state: GameState): void {
  const idx = buildingIndex(state, true);
  state.housing = idx.housing;
  state.jobs = idx.jobs;
  state.storage = Math.round(idx.storage * (1 + storeMore(state, 'all')));
  // A map without a town hall (only ever a test's or a tool's) keeps the era it was given.
  if (idx.eraHall) state.era = eraOfHall(idx.eraHall.kind);
}

/** What a helper is for: the buildings its bonus goes to (see `HelpDef`), or null for a building nothing helps. */
export function helpedBy(kind: BuildingKind): Helped | null {
  if (isKind(kind, 'field')) return 'fields';
  const produce = BUILDINGS[kind].produce;
  if (!produce) return null;
  if (produce.animal) return 'pens';
  return produce.gives === 'wood' || produce.gives === 'stone' ? produce.gives : null;
}

const STAR_IDS: ReadonlySet<string> = new Set(STARS.map((star) => star.id));
/** True for a goal that gives the town hall a star. */
export const isStar = (goal: string): boolean => STAR_IDS.has(goal);

/** Stars the town hall has earned, for good. */
export function hallStars(state: GameState): number {
  let n = 0;
  for (const id of state.goalsPaid) if (isStar(id)) n++;
  return n;
}

/**
 * Works out what the helpers add, everywhere: those of the whole village add
 * up, and of those that reach only so far the best one near a building counts.
 */
export function refreshBonuses(state: GameState): void {
  const village: Record<Helped, number> = { fields: 0, pens: 0, wood: 0, stone: 0, taxes: 0 };
  // What the village knows comes on top of the most that helpers can add.
  const more: Record<Helped, number> = { fields: 0, pens: 0, wood: 0, stone: 0, taxes: 0 };
  const near: Building[] = [];
  for (const b of buildingIndex(state).helpers) {
    const helps = BUILDINGS[b.kind].helps!;
    if (helps.radius) near.push(b);
    else {
      village[helps.what] += helps.bonus;
      more[helps.what] += helps.bonus * helpMore(state, b.kind);
    }
  }
  state.taxBonus = Math.min(MAX_HELP, village.taxes) + more.taxes + STAR_TAXES * hallStars(state);
  for (const b of state.producers) {
    const what = helpedBy(b.kind);
    let best = 0;
    const c = centreOf(b);
    for (const helper of near) {
      const helps = BUILDINGS[helper.kind].helps!;
      if (helps.what !== what || helps.bonus <= best) continue;
      const h = centreOf(helper);
      if ((h.x - c.x) ** 2 + (h.y - c.y) ** 2 <= (helps.radius! + reachMore(state, helper.kind)) ** 2) best = helps.bonus;
    }
    b.bonus = (what ? Math.min(MAX_HELP, village[what] + best) + more[what] : 0) + yieldMore(state, b.kind) + (BUILDINGS[b.kind].crops ?? 0);
  }
}

/**
 * Experience for a building just finished or improved into `kind`, once for
 * each the village has ever had at the same time: clearing one and building it
 * again pays nothing. Returns true when it paid.
 */
export function buildXp(state: GameState, kind: BuildingKind): boolean {
  let count = 0;
  for (const b of buildingIndex(state).player) if (atLeast(b.kind, kind)) count++;
  return payRaised(state, kind, count);
}

/** The same for one built new at a later level: it has passed every level before. True when its first level paid. */
function newXp(state: GameState, kind: BuildingKind): boolean {
  const base = BASE_KIND[kind];
  const paid = buildXp(state, base);
  for (let k = base; k !== kind;) buildXp(state, k = BUILDINGS[k].upgradeTo!);
  return paid;
}

/** Pays the experience of `kind` when the village now has more of them than ever before. */
export function payRaised(state: GameState, kind: BuildingKind, count: number): boolean {
  if (count <= (state.raised[kind] ?? 0)) return false;
  state.raised[kind] = count;
  addXp(state, BUILDINGS[kind].xp);
  return true;
}

/** Builds at (x, y). What has levels is built at the level of the village's age, at the price of all levels up to it. */
export function placeBuilding(state: GameState, first: BuildingKind, x: number, y: number): Building | null {
  if (placementError(state, first, x, y)) return null;
  const kind = builtAs(first, state.era);
  const def = BUILDINGS[kind];
  state.coins -= def.cost;
  for (const m of MATERIALS) state[m] -= def[m] ?? 0;
  if (def.buildSeconds) {
    const site = insertBuilding(state, 'construction_site', x, y);
    site.construction = { kind, startedAt: state.time };
    state.sites.push(site);
    return site;
  }
  const b = insertBuilding(state, kind, x, y);
  if (state.ships.gifts[kind]) state.ships.gifts[kind]!--;
  refreshCapacity(state);
  if (newXp(state, kind)) state.stats.built++;
  return b;
}

/** Finishes what is being built and improved, and grows felled trees again: only those need a clock. */
export function stepConstruction(state: GameState, previousTime: number): void {
  for (let i = state.sites.length - 1; i >= 0; i--) {
    const b = state.sites[i]!;
    if (b.improvement) {
      if (state.time - b.improvement.startedAt + 1e-8 >= improveTime(state, b.improvement.to)) finishImprovement(state, b);
      continue;
    }
    const { kind, startedAt } = b.construction!;
    const duration = buildTime(state, kind);
    const age = state.time - startedAt;
    if (age + 1e-8 < duration) {
      if (age >= duration / 2 && previousTime - startedAt < duration / 2) state.rev++;
      continue;
    }
    state.sites.splice(i, 1);
    b.kind = kind;
    delete b.construction;
    b.batchStart = startedAt + duration;
    state.rev++;
    if (newXp(state, kind)) state.stats.built++;
  }
  for (let i = state.regrowth.length - 1; i >= 0; i--) {
    const t = state.regrowth[i]!;
    const age = state.time - t.cutAt;
    if (age + 1e-8 < TREE_REGROW_SECONDS) {
      if (age >= TREE_REGROW_SECONDS / 2 && previousTime - t.cutAt < TREE_REGROW_SECONDS / 2) state.rev++;
      continue;
    }
    state.regrowth.splice(i, 1);
    if (!state.grid[tileIndex(t.x, t.y)]) insertBuilding(state, t.kind, t.x, t.y, t.id);
  }
}

/** What building one of this kind, as it is, costs: a new building of a later level takes the price of all of them. */
export function buildCost(kind: BuildingKind): Cost {
  const { cost, wood = 0, stone = 0 } = BUILDINGS[kind];
  return { coins: cost, wood, stone };
}

/** All that a building of this kind costs the village today step by step: building the first level, and every improvement up to it. Never more than `buildCost`. */
export function paidFor(state: GameState, kind: BuildingKind): Cost {
  const base = BASE_KIND[kind];
  const paid = buildCost(base);
  for (let k = base; k !== kind; k = BUILDINGS[k].upgradeTo!) {
    const cost = improvementCost(state, k);
    paid.coins += cost.coins;
    for (const m of MATERIALS) paid[m] += cost[m];
  }
  return paid;
}

/**
 * What the player gets back for clearing a building: everything while it is
 * still being built, later REFUND of all that was paid (and everything for an
 * improvement that is not finished), and the seed of a crop that is not ripe
 * yet. Nothing for what grew wild.
 */
export function refundOf(state: GameState, b: Building): Cost {
  if (b.id < state.wildBelow) return { coins: 0, wood: 0, stone: 0 };
  if (b.construction) return buildCost(b.construction.kind);
  const paid = paidFor(state, b.kind);
  const share = REFUND + refundMore(state);
  const seed = b.crop && cropStage(state, b) < 3 ? CROPS[b.crop.kind].cost : 0;
  const open = improvementRefund(state, b);
  return {
    coins: Math.floor(paid.coins * share) + seed + open.coins,
    wood: Math.floor(paid.wood * share) + open.wood,
    stone: Math.floor(paid.stone * share) + open.stone,
  };
}

/** What the improvement of `from` into the next kind costs the village, or nothing when there is none: coins and at most one material. */
export function improvementCost(state: GameState, from: BuildingKind): Cost {
  const next = BUILDINGS[from].upgradeTo;
  if (!next) return { coins: 0, wood: 0, stone: 0 };
  const { coins, wood, stone } = BUILDINGS[next].improve!;
  return {
    coins: Math.round(coins * priceShare(state, 'coins')),
    wood: Math.round(wood * priceShare(state, 'wood')),
    stone: Math.round(stone * priceShare(state, 'stone')),
  };
}

/** What stopping an improvement that is not finished gives back: all that was paid for it. */
export function improvementRefund(state: GameState, b: Building): Cost {
  return b.improvement ? improvementCost(state, b.kind) : { coins: 0, wood: 0, stone: 0 };
}

/** Removes a building and returns what it gave back, or null if it cannot be removed. */
export function removeBuilding(state: GameState, id: number): Cost | null {
  const b = state.byId.get(id);
  if (!b) return null;
  const def = BUILDINGS[b.kind];
  if (def.removable === false) return null;
  // Trees and rocks on wild land stay until the land is bought.
  if (onWildLand(state, b)) return null;
  const refund = refundOf(state, b);
  // A present is only put away.
  if (def.gift && !Object.hasOwn(FESTIVALS, b.kind)) state.ships.gifts[b.kind] = (state.ships.gifts[b.kind] ?? 0) + 1;
  occupy(state, b, 0);
  state.byId.delete(id);
  state.buildings.splice(state.buildings.indexOf(b), 1);
  if (b.residents > 0) {
    state.citizens = state.citizens.filter((c) => c.home !== id);
    state.population -= b.residents;
  }
  if (b.construction || b.improvement) state.sites.splice(state.sites.indexOf(b), 1);
  if (b.id < state.wildBelow) {
    if (b.kind === 'tree_oak' || b.kind === 'tree_pine' || b.kind === 'tree_birch') {
      state.wood += TREE_WOOD;
      state.regrowth.push({ id, kind: b.kind, x: b.x, y: b.y, cutAt: state.time });
    } else if (b.kind === 'rock' || b.kind === 'outcrop') {
      state.stone += b.kind === 'rock' ? ROCK_STONE : OUTCROP_STONE;
    }
  }
  state.coins += refund.coins;
  for (const m of MATERIALS) state[m] += refund[m];
  state.rev++;
  refreshCapacity(state);
  return refund;
}

/**
 * `busy`: it is being improved already. `era`: the improvement opens in a later
 * era. `needs`: a town hall whose next era the village is not ready for
 * (villagers, happiness, buildings; see `eraNeeds`).
 */
export type UpgradeError = 'top' | 'busy' | 'level' | 'era' | 'needs' | 'coins' | 'wood' | 'stone';

/** Coins it costs the village to improve a building of this kind, or null when it cannot be improved. */
export function upgradePrice(state: GameState, kind: BuildingKind): number | null {
  return BUILDINGS[kind].upgradeTo ? improvementCost(state, kind).coins : null;
}

/** Why a building cannot be improved right now, or null when it can. */
export function upgradeError(state: GameState, b: Building): UpgradeError | null {
  const next = BUILDINGS[b.kind].upgradeTo;
  if (!next) return 'top';
  if (b.improvement) return 'busy';
  if (state.level < BUILDINGS[next].level) return 'level';
  if (state.era < (BUILDINGS[next].era ?? 0)) return 'era';
  if (isKind(next, 'townhall') && !eraNeedsMet(state, eraOfHall(next))) return 'needs';
  const cost = improvementCost(state, b.kind);
  if (state.coins < cost.coins) return 'coins';
  for (const m of MATERIALS) if (state[m] < cost[m]) return m;
  return null;
}

/**
 * What a batch has come to so far stays what it is when the building becomes
 * one that makes more: it is a smaller share of the bigger batch.
 */
function scaleBatch(state: GameState, b: Building, next: BuildingKind): void {
  const was = BUILDINGS[b.kind].produce;
  const now = BUILDINGS[next].produce;
  if (was && now) b.batchStart = state.time - produceProgress(state, b) * (was.amount / now.amount) * now.seconds;
}

/**
 * Starts improving a building in place: same spot, same villagers, the next
 * kind up once the work is done (see `improveTime`). Returns the coins
 * spent, or null if it could not be done. Any number may go on at once.
 */
export function upgradeBuilding(state: GameState, id: number): number | null {
  const b = state.byId.get(id);
  if (!b || upgradeError(state, b)) return null;
  const cost = improvementCost(state, b.kind);
  state.coins -= cost.coins;
  for (const m of MATERIALS) state[m] -= cost[m];
  b.improvement = { to: BUILDINGS[b.kind].upgradeTo!, startedAt: state.time };
  state.sites.push(b);
  state.rev++;
  return cost.coins;
}

/**
 * Stops an improvement that is not finished, and gives back all that was paid
 * for it. Null when there is none. It ends an order to improve all of the sort
 * too: that would only begin the same work again a second later.
 */
export function cancelImprovement(state: GameState, id: number): Cost | null {
  const b = state.byId.get(id);
  if (!b?.improvement) return null;
  const refund = improvementRefund(state, b);
  state.coins += refund.coins;
  for (const m of MATERIALS) state[m] += refund[m];
  delete b.improvement;
  state.sites.splice(state.sites.indexOf(b), 1);
  state.improveAll = state.improveAll.filter((first) => first !== BASE_KIND[b.kind]);
  state.rev++;
  return refund;
}

/** True when the player can lend the builders a hand here now: something is built or improved, and the last time is long enough ago. */
export const canLendHand = (state: GameState, b: Building): boolean =>
  !!(b.construction ?? b.improvement) && state.time - (b.lentAt ?? -HAND_GAP) >= HAND_GAP;

/** Lends the builders a hand: the work is done a little sooner, never before now. Returns the seconds taken off, or null when it cannot be done. */
export function lendHand(state: GameState, id: number): number | null {
  const b = state.byId.get(id);
  if (!b || !canLendHand(state, b)) return null;
  const work = (b.construction ?? b.improvement)!;
  const total = b.construction ? buildTime(state, b.construction.kind) : improveTime(state, b.improvement!.to);
  const off = Math.min(HAND_SECONDS, Math.max(0, total - (state.time - work.startedAt)));
  work.startedAt -= off;
  b.lentAt = state.time;
  // A site is drawn by how far it has come.
  state.rev++;
  return off;
}

/** The work is done: the building is the next kind from now on. */
export function finishImprovement(state: GameState, b: Building): void {
  if (!b.improvement) return;
  const next = b.improvement.to;
  delete b.improvement;
  state.sites.splice(state.sites.indexOf(b), 1);
  scaleBatch(state, b, next);
  b.kind = next;
  // The goal asks for a bigger home; a market or a hall improved does not count.
  if (BUILDINGS[next].housing) {
    state.stats.upgraded++;
    if (state.era >= REQUEST_NEW_HOME_ERA) state.requests.newHome = b.id;
  }
  state.rev++;
  refreshCapacity(state);
  buildXp(state, next);
  cheer(state, 'improve');
  state.events.push(isKind(next, 'townhall') ? { type: 'era', era: state.era } : { type: 'improved', building: b.id });
}

/** The town hall, at whatever tier it has been improved to. */
export function townHall(state: GameState): Building | undefined {
  return buildingIndex(state).hall;
}

export function buildingAt(state: GameState, x: number, y: number): Building | null {
  if (!inBounds(x, y)) return null;
  const id = state.grid[tileIndex(x, y)];
  return id ? state.byId.get(id) ?? null : null;
}

/** Growth from 0 (just planted) to 1 (ripe). */
export function cropProgress(state: GameState, b: Building): number {
  if (!b.crop) return 0;
  return Math.min(1, Math.max(0, (state.time - b.crop.plantedAt) / CROPS[b.crop.kind].growTime));
}

/** 0 = empty, 1 = sprout, 2 = growing, 3 = ripe. */
export function cropStage(state: GameState, b: Building): 0 | 1 | 2 | 3 {
  if (!b.crop) return 0;
  const p = cropProgress(state, b);
  return p >= 1 ? 3 : p >= 0.3 ? 2 : 1;
}

export type PlantError = 'notfield' | 'wild' | 'busy' | 'coins' | 'level';

export function plantError(state: GameState, b: Building | null, kind: CropKind): PlantError | null {
  if (!b || !isKind(b.kind, 'field')) return 'notfield';
  if (onWildLand(state, b)) return 'wild';
  if (b.crop) return 'busy';
  const def = CROPS[kind];
  if (state.level < def.level) return 'level';
  if (state.coins < def.cost) return 'coins';
  return null;
}

export function plantCrop(state: GameState, id: number, kind: CropKind): boolean {
  const b = state.byId.get(id) ?? null;
  if (plantError(state, b, kind) || !b) return false;
  state.coins -= CROPS[kind].cost;
  sownAgain(state, b);
  b.crop = { kind, plantedAt: state.time };
  if (hands(state, 'sow')) b.assign = kind;
  state.stats.planted++;
  return true;
}

// ---- The store --------------------------------------------------------------------

/** The most the store holds of a resource. */
export function limitOf(state: GameState, what: Stored): number {
  return Math.round(state.storage * (1 + storeMore(state, what)));
}

/** Room left in the store for a resource. Never less than none, though an older save may hold more than fits. */
export function roomFor(state: GameState, what: Stored): number {
  return Math.max(0, limitOf(state, what) - state[what]);
}

/** True when this much of a resource can be taken in whole. Coins always can. */
export function fits(state: GameState, what: Resource, amount: number): boolean {
  return what === 'coins' || amount <= roomFor(state, what);
}

/** The resource this field's crop or this building's batch gives, or null when it makes nothing (now). */
export function givesOf(b: Building): Resource | null {
  return b.crop ? 'food' : BUILDINGS[b.kind].produce?.gives ?? null;
}

/** How much of it a harvest or batch here gives, with the helpers that reach it. */
export function amountOf(b: Building): number {
  const base = b.crop ? CROPS[b.crop.kind].food : BUILDINGS[b.kind].produce?.amount ?? 0;
  return Math.round(base * (1 + b.bonus));
}

/** True when a field's crop is ripe or a building's batch finished, whether or not there is room for it. */
export function isReady(state: GameState, b: Building): boolean {
  return b.crop ? cropStage(state, b) === 3 : produceReady(state, b);
}

/** True when what is ready here waits for room in the store. It keeps: nothing is lost, and nothing more is made. */
export function waitsForRoom(state: GameState, b: Building): boolean {
  const gives = givesOf(b);
  return gives !== null && isReady(state, b) && !fits(state, gives, amountOf(b));
}

export interface HarvestResult {
  crop: CropKind;
  food: number;
  xp: number;
}

/** Takes in a ripe crop and leaves the field empty. No experience, no counting. The caller has seen that it fits. */
export function takeHarvest(state: GameState, b: Building): HarvestResult {
  const def = CROPS[b.crop!.kind];
  const food = amountOf(b);
  state.food += food;
  b.crop = null;
  return { crop: def.kind, food, xp: def.xp };
}

export function harvestCrop(state: GameState, id: number): HarvestResult | null {
  const b = state.byId.get(id);
  if (!b || !b.crop || cropStage(state, b) !== 3 || waitsForRoom(state, b)) return null;
  // When it ripened: its planting time has moved with its pace (see seasons.ts), so exactly this.
  const ripeAt = b.crop.plantedAt + CROPS[b.crop.kind].growTime;
  const result = takeHarvest(state, b);
  b.restSince = ripeAt;
  state.stats.harvested++;
  cheer(state, 'harvest');
  if (ripenedInSeason(result.crop, ripeAt)) state.stats.seasonal++;
  if (result.crop === 'potato') state.stats.potatoes++;
  addXp(state, result.xp);
  return result;
}

// ---- Animals and workplaces -------------------------------------------------------

/** How far a pen's current batch has come, from 0 (just started) to 1 (ready). 0 for anything else. */
export function produceProgress(state: GameState, b: Building): number {
  const produce = BUILDINGS[b.kind].produce;
  if (!produce) return 0;
  return Math.min(1, Math.max(0, (state.time - b.batchStart) / produce.seconds));
}

/**
 * True when a pen or workplace has a finished batch waiting to be collected.
 * What grows wild on land the player has not bought (a berry bush in the
 * forest) cannot be picked until the land is theirs.
 */
export function produceReady(state: GameState, b: Building): boolean {
  const produce = BUILDINGS[b.kind].produce;
  return !!produce && state.time - b.batchStart >= produce.seconds && !onWildLand(state, b);
}

export interface CollectResult {
  kind: BuildingKind;
  gives: Resource;
  amount: number;
  xp: number;
}

/** Takes in a finished batch and starts the next one. No experience, no counting. The caller has seen that it fits. */
export function takeBatch(state: GameState, b: Building): CollectResult {
  const { gives, xp } = BUILDINGS[b.kind].produce!;
  const amount = amountOf(b);
  state[gives] += amount;
  b.batchStart = state.time;
  return { kind: b.kind, gives, amount, xp };
}

/** Collects a finished batch, if the store has room for it, and starts the next one at once. */
export function collectProduce(state: GameState, id: number): CollectResult | null {
  const b = state.byId.get(id);
  if (!b || !produceReady(state, b) || waitsForRoom(state, b)) return null;
  const result = takeBatch(state, b);
  state.stats.collected++;
  cheer(state, 'collect');
  addXp(state, result.xp);
  return result;
}

export function xpForLevel(level: number): number {
  return LEVEL_XP[Math.min(level, MAX_LEVEL) - 1]!;
}

export function addXp(state: GameState, amount: number): void {
  state.xpFrac += amount * payMore(state, 'xp');
  const more = Math.floor(state.xpFrac + 1e-9);
  state.xpFrac -= more;
  state.xp += amount + more;
  while (state.level < MAX_LEVEL && state.xp >= xpForLevel(state.level + 1)) {
    state.level++;
    state.events.push({ type: 'levelup', level: state.level });
  }
}

/** Centre of a building in tile units. */
export function centreOf(b: Building): { x: number; y: number } {
  const def = BUILDINGS[b.kind];
  return { x: b.x + def.w / 2, y: b.y + def.h / 2 };
}
