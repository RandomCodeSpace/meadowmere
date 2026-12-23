import {
  ALLOWANCE_BELOW, ALLOWANCE_RATE, BUILDINGS, CROPS, EAT_SECONDS, ERAS, CANAL_DIG_SECONDS, CANAL_MAX_WORKERS, MAP_H, MAP_W, MATERIALS, MAX_LEVEL,
  MOVE_IN_HAPPINESS, LEVEL_OF, PLOT_COUNT, REQUESTS, REQUEST_NEAR, SHIPS, STORES, TAX_RATE, TECHS, TECH_ORDER, THANKS_LAST_ERA, TICK, VALUE, isKind, DAY_SECONDS, SEASON_DAYS,
  type BuildingDef, type BuildingKind, type CropDef, type CropKind, type Material, type Region, type TechKind,
} from '../../src/sim/defs';
import { findPlace, giveShip, shipsOf, showSight } from '../../src/sim/ships';
import { giveRequest, requestHave } from '../../src/sim/requests';
import { doorTile, finishDig } from '../../src/sim/citizens';
import { assignCrop } from '../../src/sim/hands';
import { bestSchool, hands, improveTime, keyTechs, known, nextTowards, openTechs, schoolAge } from '../../src/sim/research';
import { openWorks, workError } from '../../src/sim/greatworks';
import { before, newActsLog, trackActs, type Before } from './acts';
import { trackAge, type AgesLog } from './ages';
import { newLandmarkLog, buildTogether, trackLandmarks, type LandmarkLog } from './landmarks';
import { newThingsLog, shortOf, trackThings, wildTree, type ThingsLog } from './things';
import { newResearchLog, startNextResearch, techSavings, trackResearch, type ResearchLog } from './research';
import { QUESTS, currentQuest, goalIndex, hallOf, isEraGoal } from '../../src/sim/quests';
import { activeFish, catchFish, collectBatch, fishingSpot, type Fish } from '../../src/sim/water';
import { cropSeason } from '../../src/sim/seasons';
import { seedFor } from '../../src/sim/seeds';
import { seasonAt, yearPosition } from '../../src/sim/weather';
import { doorstep, recompute, stepEconomy, taxesPerSecond } from '../../src/sim/sim';
import { LAST_ERA, eraNeeds, leftBehind, populationCap, regionEra, type GroupState } from '../../src/sim/eras';
import {
  ROAD_Y, buyPlot, centreOf, cropStage, filledCanalCount, harvestCrop, improvementCost, isIrrigated, landError, landLevel, landPrice, markCanal, newGame, onWildLand, plotOfTile,
  plotPrice, plotRect, ringPlotsBought, ringPriceFor,
  regionAt,
  placeBuilding, placementError, plantCrop, plotsBought, plotsOwned, produceReady, removeBuilding,
  tileIndex, townHall, upgradeBuilding, upgradeError, upgradePrice,
  type Building, type GameState, type Order,
  atBuildLimit, canLendHand, defNow, lendHand,
} from '../../src/sim/state';
import {
  canFill, caravanHere, fillOrder, merchantHere, swapError, swapWithMerchant,
} from '../../src/sim/trade';
import {
  batchWorth, hasMaterials, harvestBonusOf, materialCostsOf, neededProducer, pickBestCrop, stepMaterialsOf, unlockedBuildings,
  type Catalog, type CropSelectMode,
} from './catalog';
import {
  centroid, choosePlotToBuy, clearOwnedWildNear, countBaseKind, countPlayerBaseKind, 
  findBestBeautyPlacement, findCanalSpot, findPlacement, findUnhappyHomes, findWaterPlacement, freeOwnedTileShare,
  getFields, getHomes, getPens, getUpgradables, initialWildIds, layoutKey, outOfRoom, ownsWater,
  removableRefunds, removeWildBuilding, tryBuild, tryBuildHome,
} from './planner';
import type {
  CropBenchmarkRow, DeadEndProbe, EndReason, GoalStall, HappinessStats, LandMark, LevelMark, QuestMark,
  RunSummary, SessionConfig, Snapshot, UpgradeMark,
} from './types';

export interface UpgradeWeights {
  housing: number;
  produce: number;
  water: number;
  market: number;
  storage: number;
  goodsStorage: number;
  jobs: number;
  beauty: number;
  xp: number;
  /** Coin multiple above upgrade price before taking low-urgency prestige upgrades (e.g. townhall_2/3). */
  prestigeBuffer: number;
}

export interface StrategySpec {
  id: string;
  description: string;
  /** Whether this style models a sensible human player (used in building verdicts). */
  sensible?: boolean;
  /** True for casual players who play in short sittings, tap slowly, and occasionally forget things. */
  casual?: boolean;
  /** Probability (0..1) of skipping an action look (deterministic per-bot RNG, never touches `state.rng`). */
  forgetChance?: number;
  session: SessionConfig;
  kind: 'attentive' | 'greedy' | 'farmer' | 'builder' | 'trader' | 'careless';
  /**
   * Buys land out towards each of the four outer regions once its first
   * workplace unlocks, so their producers can be built there. Default: on for
   * attentive, builder and trader styles.
   */
  explore?: boolean;
  /** Feature toggles for controlled experiments and style shaping. */
  buildWater?: boolean;
  buildMarket?: boolean;
  buildBeauty?: boolean;
  buildBonus?: boolean;
  buildStorage?: boolean;
  buildPens?: boolean;
  upgradeBuildings?: boolean;
  followQuests?: boolean;
  /** Crop selection strategy during normal play. */
  cropMode: CropSelectMode;
  /** Crop selection used just before logging off (for casual players). */
  forcedCrop?: CropKind;
  /** Target caps and style knobs. */
  maxHomes?: number;
  targetFieldsMin?: number;
  targetFieldsMax?: number;
  /** Prefer workplaces over extra fields once baseline fields are built. */
  preferWorkplaces?: boolean;
  /** Do not build additional fields (used by standardized crop benchmarks). */
  fixedFields?: boolean;
  /** Variety penalty on repeated decor kinds (0 = pure cheapest efficiency, 0.4–1.5 = varied props & landmarks). */
  decorVariety?: number;
  /** Extra decor / waterfront props to place proactively when coins allow (for builder/decorator). */
  proactiveDecor?: boolean;
  /** Buy wild land when out of room, space is tight, quest asks, or coins to spare. */
  buyLand?: boolean;
  /** Buy land proactively when dry empty owned tile share falls below this (0..1). */
  landTightShare?: number;
  /** Buy land with spare coins once coins - reserve >= price * landSpareMultiple. */
  landSpareMultiple?: number;
  /** Grants what villagers wish for, and trades with the caravans and the merchant (default true). */
  trade?: boolean;
  /** Researches at the school and gives fields a crop to keep (default true). */
  research?: boolean;
  /** Restores landmarks with what it can spare (default true). */
  landmarks?: boolean;
  /** Fraction of storehouse capacity at which unneeded goods are sold early. */
  sellWhenFull?: number;
  /** Target goods capacity per field/pen for traders & expanding farms. */
  wantGoodsCapacity?: number;
  /** Upgrade scoring weights (defaults provided by style). */
  upgradeWeights?: Partial<UpgradeWeights>;
  /** Careless behaviour options. */
  carelessMode?: 'decor' | 'churn' | 'salvage';
  /** Snapshot interval in wall-clock seconds. */
  snapshotEvery: number;
  /** Seconds of active time with no goal progress before recording a goal stall (default 600 = 10 min). */
  stallSeconds?: number;
}

export interface TradeTotals {
  /** Wishes granted, those that went away, and the coins they paid. */
  granted: number;
  missed: number;
  wishCoins: number;
  soldCoins: number;
  merchantSoldCoins: number;
  merchantBoughtCoins: number;
  merchantTrades: number;
  caravansFilled: number;
  caravanCoins: number;
  shipsHelped: number;
  shipsMissed: number;
  shipGain: number[];
  taxes: number[];
  paid: number[];
  other: number[];
  shipKinds: Record<string, number>;
  /** Minutes into its season at which each festival began. */
  festivals: number[];
}

interface BeautyCache {
  key: string;
  spots: Map<BuildingKind, { x: number; y: number; effectiveBeauty: number; covered: number } | null>;
}

interface ActionCtx {
  state: GameState;
  catalog: Catalog;
  spec: StrategySpec;
  weights: UpgradeWeights;
  wildIds: Set<number>;
  totalActions: number;
  totalRemoved: number;
  wildCleared: number;
  totalUpgradesAll: number;
  upgradeCounts: Partial<Record<BuildingKind, number>>;
  upgradeTimes: UpgradeMark[];
  seenUpgradeTargets: Set<BuildingKind>;
  cropPlantCounts: Partial<Record<CropKind, number>>;
  didChurn: boolean;
  landTimes: LandMark[];
  activeTime: number;
  /** Every wish there has been. */
  wishes: Set<number>;
  /** Every ship there has been that wanted something. */
  ships: Set<number>;
  trade: TradeTotals;
  /** How long the game was closed so far. The village stood still. */
  awaySeconds: number;
  sheetTap: boolean;
  beautyCache: BeautyCache;
  research: ResearchLog;
  landmarks: LandmarkLog;
  things: ThingsLog;
  /** Local PRNG state for casual forgetfulness; never touches `state.rng`. */
  botRng: number;
  /** Cached split of `getPens(state)` into player vs wild pens, keyed by `state.rev`. */
  pensRev: number;
  playerPens: Building[];
  wildPens: Building[];
  /** Cached unlocked pens and pure workplaces keyed by `level * 16 + era`. */
  unlockKey: number;
  unlockedPens: BuildingDef[];
  unlockedWorkplaces: BuildingDef[];
}

/** Deterministic [0, 1) draw for bot-only behaviour (separate from `state.rng`). */
function botRand(ctx: ActionCtx): number {
  ctx.botRng = (Math.imul(ctx.botRng, 1664525) + 1013904223) >>> 0;
  return ctx.botRng / 0x100000000;
}

function isCasualSpec(spec: StrategySpec): boolean {
  return spec.casual === true || spec.session.awaySchedule.length > 0;
}

/** A tap in an open sheet takes this share of the time of an action on the map. */
const SHEET_TAP = 1 / 3;
const DEFAULT_STALL_SECONDS = 10 * 60;

const BASE_UPGRADE_WEIGHTS: UpgradeWeights = {
  housing: 1.0,
  produce: 1.3,
  water: 1.2,
  market: 1.2,
  storage: 1.0,
  goodsStorage: 1.1,
  jobs: 1.0,
  beauty: 0.9,
  xp: 0.6,
  prestigeBuffer: 1.8,
};

export function resolveUpgradeWeights(spec: StrategySpec): UpgradeWeights {
  const base = { ...BASE_UPGRADE_WEIGHTS };
  if (spec.kind === 'builder') {
    base.housing = 1.4;
    base.beauty = 1.8;
    base.jobs = 1.5;
    base.water = 1.5;
    base.market = 1.5;
    base.xp = 1.2;
    base.prestigeBuffer = 1.25;
  } else if (spec.kind === 'farmer') {
    base.produce = 2.0;
    base.storage = 1.6;
    base.goodsStorage = 1.4;
    base.prestigeBuffer = 2.4;
  } else if (spec.kind === 'trader') {
    base.goodsStorage = 2.2;
    base.produce = 1.8;
    base.market = 1.6;
    base.prestigeBuffer = 1.6;
  }
  return { ...base, ...(spec.upgradeWeights ?? {}) };
}

// ---- Goal stall & happiness trackers (exported for unit tests) ----------------

export class GoalStallTracker {
  private readonly threshold: number;
  private questIndex = -1;
  private lastProgress = -1;
  private lastProgressActive = 0;
  private lastProgressWall = 0;
  private activeStall: GoalStall | null = null;
  readonly stalls: GoalStall[] = [];

  constructor(thresholdSeconds = DEFAULT_STALL_SECONDS) {
    this.threshold = Math.max(1, thresholdSeconds);
  }

  update(state: GameState, activeTime: number): void {
    const cq = currentQuest(state);
    if (!cq) {
      this.closeStall(state.time, activeTime, false);
      this.questIndex = goalIndex(state);
      return;
    }

    const qIdx = goalIndex(state);
    const progress = cq.current;

    if (qIdx !== this.questIndex || progress > this.lastProgress) {
      this.closeStall(state.time, activeTime, false);
      this.questIndex = qIdx;
      this.lastProgress = progress;
      this.lastProgressActive = activeTime;
      this.lastProgressWall = state.time;
      return;
    }

    const stalledActive = activeTime - this.lastProgressActive;
    if (stalledActive >= this.threshold) {
      if (!this.activeStall) {
        this.activeStall = {
          questIndex: qIdx,
          questId: cq.quest.id,
          questText: cq.quest.text,
          startWallTime: this.lastProgressWall,
          endWallTime: state.time,
          wallDuration: state.time - this.lastProgressWall,
          activeDuration: stalledActive,
          unresolved: false,
        };
      } else {
        this.activeStall.endWallTime = state.time;
        this.activeStall.wallDuration = state.time - this.lastProgressWall;
        this.activeStall.activeDuration = stalledActive;
      }
    }
  }

  finish(state: GameState, activeTime: number): void {
    this.update(state, activeTime);
    this.closeStall(state.time, activeTime, true);
  }

  private closeStall(wallTime: number, activeTime: number, unresolved: boolean): void {
    if (!this.activeStall) return;
    this.activeStall.endWallTime = wallTime;
    this.activeStall.wallDuration = Math.max(0, wallTime - this.lastProgressWall);
    this.activeStall.activeDuration = Math.max(0, activeTime - this.lastProgressActive);
    this.activeStall.unresolved = unresolved;
    this.stalls.push(this.activeStall);
    this.activeStall = null;
  }
}

export class HappinessTracker {
  private weightedSum = 0;
  private totalWeight = 0;
  private min = Infinity;
  private max = -Infinity;
  private above80 = 0;
  private above90 = 0;
  private belowMoveIn = 0;

  sample(happiness: number, hasHomes: boolean, dt: number): void {
    if (!hasHomes || dt <= 0) return;
    this.weightedSum += happiness * dt;
    this.totalWeight += dt;
    if (happiness < this.min) this.min = happiness;
    if (happiness > this.max) this.max = happiness;
    if (happiness >= 80) this.above80 += dt;
    if (happiness >= 90) this.above90 += dt;
    if (happiness < MOVE_IN_HAPPINESS) this.belowMoveIn += dt;
  }

  summary(finalHappiness: number): HappinessStats {
    if (this.totalWeight <= 0) {
      const h = Math.round(finalHappiness * 10) / 10;
      return {
        final: h,
        mean: h,
        min: h,
        max: h,
        shareAbove80: h >= 80 ? 1 : 0,
        shareAbove90: h >= 90 ? 1 : 0,
        shareBelowMoveIn: h < MOVE_IN_HAPPINESS ? 1 : 0,
      };
    }
    return {
      final: Math.round(finalHappiness * 10) / 10,
      mean: Math.round((this.weightedSum / this.totalWeight) * 10) / 10,
      min: Math.round(this.min * 10) / 10,
      max: Math.round(this.max * 10) / 10,
      shareAbove80: Math.round((this.above80 / this.totalWeight) * 1000) / 1000,
      shareAbove90: Math.round((this.above90 / this.totalWeight) * 1000) / 1000,
      shareBelowMoveIn: Math.round((this.belowMoveIn / this.totalWeight) * 1000) / 1000,
    };
  }
}

// ---- Trading decision helpers (exported for unit tests) -----------------------

/** Picks the best crop to plant: one in season while a goal asks for that, otherwise by the strategy's crop mode. */
export function pickCropToPlant(
  state: GameState,
  catalog: Catalog,
  opts: {
    mode: CropSelectMode;
    forcedCrop?: CropKind;
  },
): CropDef | null {
  if (opts.forcedCrop) {
    return pickBestCrop(catalog, state.level, state.coins, opts.mode, opts.forcedCrop);
  }
  const season = seasonAt(state);

  const fields = getFields(state);

  // 0. A goal or a wish for a harvest in season: sow what thrives now until enough fields grow to finish it.
  const cq = currentQuest(state);
  const goal = cq?.quest.id ?? '';
  const wish = state.requests.slots.find((s) => s.request?.kind === 'season')?.request;
  const wanted = Math.max(goal.startsWith('harvest_season') && cq ? cq.target - cq.current : 0, wish ? wish.need - requestHave(state, wish) : 0);
  if (wanted > 0) {
    const growingInSeason = fields.filter((f) => f.crop && cropSeason(f.crop.kind, season) === 'best').length;
    if (growingInSeason < wanted) {
      const inSeason = pickBestCrop(catalog, state.level, state.coins, opts.mode, undefined, season, true);
      if (inSeason) return inSeason;
    }
  }

  // Who does not count the seconds takes the seed that Plant suggests.
  const suggested = opts.mode === 'balanced' ? seedFor(state) : null;
  return suggested ? CROPS[suggested] : pickBestCrop(catalog, state.level, state.coins, opts.mode, undefined, season);
}

/** The technology the active goal leads to; the hall's and its research goal, to the first key one still unknown. */
function goalTech(state: GameState): TechKind | undefined {
  const quest = currentQuest(state)?.quest;
  // With every goal done, the last age's are still worth having.
  if (!quest || quest.group === 'research' || hallOf(quest) !== undefined) return keyTechs(state.era).find((tech) => !known(state, tech));
  // A goal of so many skills: the cheapest there is to learn next, or the first of those a better school teaches.
  if (quest.id.startsWith('skills')) {
    return openTechs(state).sort((a, b) => TECHS[a].coins - TECHS[b].coins)[0]
      ?? TECH_ORDER.find((tech) => TECHS[tech].age <= state.era + 1 && !known(state, tech));
  }
  return quest.tech;
}

/** Materials kept back for the active goal (era hall, what is left behind, goal building), read from `defs.ts`. */
export function materialReserve(state: GameState): Partial<Record<Material, number>> {
  const keep: Partial<Record<Material, number>> = {};
  const addMax = (costs: ReturnType<typeof materialCostsOf>): void => {
    for (const { material, count } of costs) keep[material] = Math.max(keep[material] ?? 0, count);
  };
  const cq = currentQuest(state);
  if (cq?.quest.building) addMax(materialCostsOf(defNow(state, cq.quest.building)));
  if (cq?.quest.id === 'school') addMax(stepMaterialsOf(BUILDINGS.school_2));
  const tech = goalTech(state);
  if (tech && !known(state, tech)) {
    const { age, cost } = TECHS[nextTowards(state, tech)];
    const to = BUILDINGS[bestSchool(state)?.kind ?? 'school'].upgradeTo;
    if (schoolAge(state) < age) { if (to) addMax(stepMaterialsOf(BUILDINGS[to])); }
    else if (cost.what !== 'food') keep[cost.what] = cost.amount;
  }
  if (isEraGoal(state)) {
    const hall = townHall(state);
    const next = hall ? BUILDINGS[hall.kind].upgradeTo : undefined;
    if (next) addMax(stepMaterialsOf(BUILDINGS[next]));
  }
  if (isEraGoal(state) || cq?.quest.group) {
    for (const g of leftBehind(state)) {
      if (cq?.quest.group && g.group !== cq.quest.group) continue;
      for (const { kind } of g.missing) addMax(materialCostsOf(defNow(state, kind)));
      for (const id of g.behind) {
        const to = BUILDINGS[state.byId.get(id)!.kind].upgradeTo;
        if (to) addMax(stepMaterialsOf(BUILDINGS[to]));
      }
    }
  }
  return keep;
}

/** True when giving this much away would leave less material than the active goal needs, a caravan without what it came for, or villagers without a few minutes' food. */
function leavesTooLittle(state: GameState, order: Pick<Order, 'want' | 'count'>): boolean {
  const caravan = state.caravan.order;
  const waits = caravan && caravan !== order && caravanHere(state) && caravan.want === order.want ? caravan.count : 0;
  const keep = order.want === 'food' ? state.population * 4 : materialReserve(state)[order.want] ?? 0;
  return state[order.want] - order.count < Math.max(keep, waits);
}

/**
 * Executes one sensible trading action (fill the caravan's order, grant a wish, swap with the merchant).
 */
export function pickTradeAction(ctx: ActionCtx): boolean {
  const { state, trade } = ctx;

  // 0. A caravan's big order first: it leaves after a while.
  const caravan = state.caravan.order;
  if (caravan && caravanHere(state) && canFill(state, caravan) && !leavesTooLittle(state, caravan) && fillOrder(state, caravan.id)) {
    trade.caravansFilled++;
    trade.caravanCoins += caravan.coins;
    trade.other[state.era] = (trade.other[state.era] ?? 0) + caravan.coins - caravan.count * VALUE[caravan.want];
    ctx.totalActions++;
    ctx.sheetTap = true;
    return true;
  }

  // 1. What a villager wishes for.
  if (wishAction(ctx)) return true;

  // 2. What a ship wants.
  if (shipAction(ctx)) return true;

  // 3. Swap with the travelling merchant what there is plenty of (always while a goal asks for it).
  if (merchantHere(state) && swapError(state) === null) {
    const deal = state.merchant.deal!;
    if (currentQuest(state)?.quest.id === 'merchant' || state[deal.take] - deal.takes >= state.storage * 0.4) {
      if (swapWithMerchant(state)) {
        trade.merchantTrades++;
        ctx.totalActions++;
        ctx.sheetTap = true;
        return true;
      }
    }
  }

  return false;
}

/** Puts up the cheapest of `kinds` near a home, for a villager's wish. */
function placeByHome(state: GameState, home: Building, kinds: readonly BuildingKind[]): boolean {
  const at = centreOf(home);
  const cheap = [...kinds].sort((a, b) => defNow(state, a).cost - defNow(state, b).cost);
  for (const kind of cheap) {
    const { w, h, cost } = defNow(state, kind);
    if (state.coins < cost * 1.5) return false;
    let best: { x: number; y: number; d: number } | null = null;
    for (let y = home.y - REQUEST_NEAR; y <= home.y + REQUEST_NEAR + 1; y++) {
      for (let x = home.x - REQUEST_NEAR; x <= home.x + REQUEST_NEAR + 1; x++) {
        const d = Math.hypot(x + w / 2 - at.x, y + h / 2 - at.y);
        if (d <= REQUEST_NEAR && (!best || d < best.d) && tileIndex(x, y) !== doorTile(state, home) && placementError(state, kind, x, y) === null) best = { x, y, d };
      }
    }
    if (best) return placeBuilding(state, kind, best.x, best.y) !== null;
  }
  return false;
}

/** Does one thing for a villager's wish: hands over goods, builds, improves, fishes. What the farm brings in anyway needs nothing here. */
function wishAction(ctx: ActionCtx): boolean {
  const { state } = ctx;
  for (const { request: r } of state.requests.slots) {
    if (!r) continue;
    ctx.wishes.add(r.id);
    const { ask } = REQUESTS[r.kind];
    const home = state.byId.get(r.home);
    if (!home) continue;
    let done = false;
    switch (ask.do) {
      case 'bring':
        done = !leavesTooLittle(state, { want: r.what!, count: r.need }) && giveRequest(state, r.id) !== null;
        ctx.sheetTap = done;
        break;
      case 'place': done = placeByHome(state, home, ask.kinds); break;
      case 'need': done = placeByHome(state, home, [ask.need === 'water' ? 'well' : 'market']); break;
      case 'path': {
        const door = doorTile(state, home);
        done = door >= 0 && placeBuilding(state, 'road', door % MAP_W, Math.floor(door / MAP_W)) !== null;
        break;
      }
      case 'improve': {
        const b = state.byId.get(r.target);
        if (b && upgradeError(state, b) === null && !isEraGoal(state) && state.coins - upgradePrice(state, b.kind)! >= goalReserve(state, ctx.spec)) return executeUpgrade(ctx, b);
        break;
      }
      case 'assign': {
        const field = getFields(state).find((f) => !f.assign && !onWildLand(state, f));
        done = !!field && assignCrop(state, field.id, field.crop?.kind ?? 'wheat');
        break;
      }
      case 'count':
        if (ask.stat === 'caught') done = catchOne(state);
        else if (ask.stat === 'traded') done = swapWithMerchant(state) !== null;
    }
    if (!done) continue;
    ctx.totalActions++;
    return true;
  }
  return false;
}

/** Helps a ship: a trader when the price is good or it is about to leave, anyone else at once. */
function shipAction(ctx: ActionCtx): boolean {
  const { state } = ctx;
  for (const s of shipsOf(state)) {
    ctx.ships.add(s.id);
    let done = false;
    if (s.what) {
      if (!s.give || leavesTooLittle(state, { want: s.what, count: s.need }) || (SHIPS[s.kind].gives === 'coins' && !s.good && s.left > 60)) continue;
      done = giveShip(state, s.id) !== null;
      ctx.sheetTap = done;
    } else if (s.building) done = showSight(state, s.building);
    else if (s.place) done = findPlace(state, s.place.x, s.place.y);
    else done = catchOne(state);
    if (!done) continue;
    ctx.totalActions++;
    return true;
  }
  return false;
}

/** Lets the villagers dig the marked canals as `stepCitizens` would, without walking them there. */
export function digCanals(state: GameState, dt: number): void {
  let work = Math.min(state.population, CANAL_MAX_WORKERS) * dt;
  for (const [tile, canal] of [...state.canals]) {
    if (work <= 0) return;
    if (canal.phase !== 'planned') continue;
    const done = Math.min(work, CANAL_DIG_SECONDS - canal.progress);
    canal.progress += done;
    work -= done;
    if (canal.progress >= CANAL_DIG_SECONDS - 1e-9) finishDig(state, tile);
  }
}

// ---- Generic upgrade decision helper (exported for unit tests) ----------------

export interface UpgradeCandidate {
  building: Building;
  from: BuildingKind;
  to: BuildingKind;
  price: number;
  score: number;
  reason: string;
}

function countNewlyCovered(
  homes: Building[],
  source: Building,
  curRadius: number,
  nextRadius: number,
): number {
  if (nextRadius <= curRadius || homes.length === 0) return 0;
  const src = centreOf(source);
  const rCur2 = curRadius * curRadius;
  const rNext2 = nextRadius * nextRadius;
  let n = 0;
  for (const h of homes) {
    const hc = centreOf(h);
    const d2 = (hc.x - src.x) ** 2 + (hc.y - src.y) ** 2;
    if (d2 > rCur2 && d2 <= rNext2) n++;
  }
  return n;
}

/**
 * Evaluates every currently upgradeable building in `state.buildings` purely
 * from its `BuildingDef` deltas (`housing`, `produce`, `waterRadius`,
 * `marketRadius`, `storage`, `goodsStorage`, `jobs`, `beauty`, `beautyRadius`,
 * `harvestBonus`, `xp`) and returns the highest-scoring affordable upgrade.
 */
export function pickUpgradeCandidate(
  state: GameState,
  opts: {
    weights: UpgradeWeights;
    reserve: number;
    unhappy: { noWater: Building[]; noMarket: Building[]; lowBeauty: Building[] };
    homesFilledAndHappy: boolean;
    wantMoreStorage: boolean;
    wantMoreJobs: boolean;
    upgradeQuestActive: boolean;
    allowPrestige: boolean;
  },
): UpgradeCandidate | null {
  const { weights, reserve, unhappy } = opts;
  const spendable = state.coins - reserve;
  if (spendable <= 0) return null;

  let best: UpgradeCandidate | null = null;

  const keepMaterials = materialReserve(state);
  for (const b of getUpgradables(state)) {
    if (upgradeError(state, b) !== null) continue;
    const def = BUILDINGS[b.kind];
    const to = def.upgradeTo!;
    const next = BUILDINGS[to];
    // Materials saved for the next era or goal building are not spent on unrelated upgrades.
    if (!isKind(to, 'townhall')
      && MATERIALS.some((m) => keepMaterials[m] && next.improve![m] && state[m] - next.improve![m] < keepMaterials[m])) continue;
    const price = upgradePrice(state, b.kind)!;
    if (price > spendable) continue;

    let utility = 0;
    let reason = 'prestige';

    // 1. Housing upgrades (e.g. cottage -> cottage_2 -> cottage_3)
    const addHousing = (next.housing ?? 0) - (def.housing ?? 0);
    if (addHousing > 0) {
      if (opts.upgradeQuestActive) {
        utility += 2000;
        reason = 'quest';
      } else if (opts.homesFilledAndHappy) {
        // Upgrading in place adds villagers with 0 extra land tiles.
        utility += (addHousing / price) * 18000 * weights.housing;
        reason = 'housing';
      }
    }

    // 2. Animal / producer upgrades (e.g. coop -> coop_2, or any future producer tier)
    if (def.produce && next.produce) {
      const curRate = batchWorth(def.produce) / def.produce.seconds;
      const nextRate = batchWorth(next.produce) / next.produce.seconds;
      const deltaRate = Math.max(0, nextRate - curRate);
      if (deltaRate > 0) {
        utility += (deltaRate / price) * 450000 * weights.produce;
        reason = 'produce';
      }
    }

    // 3. Water / market radius upgrades (e.g. well -> well_2, market -> market_2)
    const addWater = (next.waterRadius ?? 0) - (def.waterRadius ?? 0);
    if (addWater > 0) {
      const newlyCovered = countNewlyCovered(unhappy.noWater, b, def.waterRadius ?? 0, next.waterRadius ?? 0);
      if (newlyCovered > 0) {
        utility += newlyCovered * 400 * weights.water;
        reason = 'water_coverage';
      } else if (opts.allowPrestige && spendable >= price * weights.prestigeBuffer) {
        utility += (addWater / price) * 2000 * weights.water;
      }
    }

    const addMarket = (next.marketRadius ?? 0) - (def.marketRadius ?? 0);
    if (addMarket > 0) {
      const newlyCovered = countNewlyCovered(unhappy.noMarket, b, def.marketRadius ?? 0, next.marketRadius ?? 0);
      if (newlyCovered > 0) {
        utility += newlyCovered * 350 * weights.market;
        reason = 'market_coverage';
      } else if (opts.allowPrestige && spendable >= price * weights.prestigeBuffer) {
        utility += (addMarket / price) * 3500 * weights.market;
      }
    }

    // 4. Food & goods storage upgrades (e.g. barn -> barn_2)
    const addStorage = (next.storage ?? 0) - (def.storage ?? 0);
    if (addStorage > 0 && opts.wantMoreStorage) {
      utility += (addStorage / price) * 140 * weights.storage;
      reason = 'storage';
    }
    if (addStorage > 0 && opts.allowPrestige && spendable >= price * weights.prestigeBuffer) {
      utility += (addStorage / price) * 80 * weights.storage;
    }

    // 5. Workplace / jobs upgrades (e.g. workshop_2, bakery_2, townhall_2/3, market_2)
    const addJobs = (next.jobs ?? 0) - (def.jobs ?? 0);
    if (addJobs > 0) {
      if (opts.wantMoreJobs) {
        utility += (addJobs / price) * 22000 * weights.jobs;
        if (reason === 'prestige') reason = 'jobs';
      } else if (opts.allowPrestige && spendable >= price * weights.prestigeBuffer) {
        utility += (addJobs / price) * 5000 * weights.jobs;
      }
    }

    // 6. Beauty / landmark upgrades (e.g. tavern -> tavern_2, townhall -> townhall_2 -> townhall_3)
    const addBeauty = (next.beauty ?? 0) - (def.beauty ?? 0);
    const addBeautyRadius = (next.beautyRadius ?? 0) - (def.beautyRadius ?? 0);
    if (addBeauty > 0 || addBeautyRadius > 0) {
      const src = centreOf(b);
      const rNext2 = (next.beautyRadius ?? 0) ** 2;
      let helped = 0;
      for (const h of unhappy.lowBeauty) {
        const hc = centreOf(h);
        if ((hc.x - src.x) ** 2 + (hc.y - src.y) ** 2 <= rNext2) helped++;
      }
      if (helped > 0) {
        utility += (helped * (addBeauty + addBeautyRadius * 0.5) / price) * 8000 * weights.beauty;
        if (reason === 'prestige') reason = 'beauty';
      } else if (opts.allowPrestige && spendable >= price * weights.prestigeBuffer) {
        utility += ((addBeauty * 2 + addBeautyRadius) / price) * 3500 * weights.beauty;
      }
    }

    // 7. Harvest bonus upgrades (for future windmill upgrades)
    const addBonus = harvestBonusOf(next) - harvestBonusOf(def);
    if (addBonus > 0) {
      utility += (addBonus / price) * 80000;
      reason = 'harvest_bonus';
    }

    // 8. A new era: more villagers, storage and buildings. Worth more than anything else here.
    if (isKind(to, 'townhall')) {
      utility += 6000;
      reason = 'era';
    }

    // 9. Prestige / XP value when player has comfortable coins above price.
    if (opts.allowPrestige && spendable >= price * weights.prestigeBuffer && next.xp > 0) {
      utility += (next.xp / price) * 400 * weights.xp;
    }

    if (utility <= 0) continue;
    if (!best || utility > best.score) {
      best = { building: b, from: b.kind, to, price, score: utility, reason };
    }
  }

  return best;
}

/**
 * Lays one path tile against the side of a home that has no path or arch to
 * its door (see `doorstep`), on the free tile nearest the hall side. Returns
 * true when it laid one.
 */
export function layDoorstep(state: GameState): boolean {
  for (const home of getHomes(state)) {
    if (doorstep(state, home) > 0) continue;
    const def = BUILDINGS[home.kind];
    const spots: { x: number; y: number }[] = [];
    for (let d = 0; d < def.w; d++) spots.push({ x: home.x + d, y: home.y + def.h }, { x: home.x + d, y: home.y - 1 });
    for (let d = 0; d < def.h; d++) spots.push({ x: home.x + def.w, y: home.y + d }, { x: home.x - 1, y: home.y + d });
    for (const spot of spots) {
      if (placementError(state, 'road', spot.x, spot.y) !== null) continue;
      if (placeBuilding(state, 'road', spot.x, spot.y)) return true;
    }
  }
  return false;
}

// ---- Generic beauty & decoration decision helper (exported for unit tests) ----

export interface BeautyPick {
  def: BuildingDef;
  x: number;
  y: number;
  effectiveBeauty: number;
  score: number;
}

/**
 * Picks a decoration/beauty building to cover unhappy homes, balancing
 * efficiency (`effectiveBeauty / cost`) with variety (`decorVariety`) and
 * landmark XP value, using a per-layout spatial cache for speed.
 */
export function pickBeautyBuild(
  state: GameState,
  catalog: Catalog,
  lowBeautyHomes: Building[],
  reserve: number,
  opts: {
    variety: number;
    cache?: BeautyCache;
    preferLandmarks?: boolean;
  },
): BeautyPick | null {
  if (lowBeautyHomes.length === 0) return null;
  const anchor = centroid(state, lowBeautyHomes);
  const key = layoutKey(state);
  const cache = opts.cache && opts.cache.key === key ? opts.cache : { key, spots: new Map() };
  if (opts.cache && opts.cache.key !== key) {
    opts.cache.key = key;
    opts.cache.spots.clear();
  }

  const unlocked = unlockedBuildings(catalog.beautyProviders, state.level, state.era);
  let best: BeautyPick | null = null;
  let bestAffordable: BeautyPick | null = null;
  const spendable = state.coins - reserve;

  for (const d of unlocked) {
    // Skip water decor if we don't own any water tiles.
    if (d.onWater && !ownsWater(state)) continue;
    let spot = cache.spots.get(d.kind);
    if (spot === undefined) {
      spot = findBestBeautyPlacement(state, d, lowBeautyHomes, anchor);
      cache.spots.set(d.kind, spot);
    }
    if (!spot) continue;

    const existing = countPlayerBaseKind(state, d.kind);
    const varietyFactor = opts.variety > 0 ? 1 / (1 + existing * opts.variety) : 1;
    const landmarkBoost = opts.preferLandmarks && ((d.beautyRadius ?? 0) >= 5 || (d.beauty ?? 0) >= 5) ? 1.55 : 1.0;
    const xpFactor = 1 + (d.xp / Math.max(1, d.cost)) * 2.5;
    const score = (spot.effectiveBeauty / d.cost) * varietyFactor * landmarkBoost * xpFactor;
    const pick: BeautyPick = { def: d, x: spot.x, y: spot.y, effectiveBeauty: spot.effectiveBeauty, score };

    if (!best || score > best.score) best = pick;
    if (d.cost <= spendable && (!bestAffordable || score > bestAffordable.score)) {
      bestAffordable = pick;
    }
  }

  if (best && best.def.cost <= spendable) return best;
  // If village happiness is below 75 or saving would take too long, build the best affordable option now.
  if (bestAffordable && (state.happiness < 75 || (best && best.def.cost > spendable * 2.2))) {
    return bestAffordable;
  }
  return null;
}

/**
 * Picks a proactive decoration (unbuilt landmark, newer prop, or waterfront
 * jetty/bridge) for a builder/decorator once essential needs are met.
 */
export function pickProactiveDecor(
  state: GameState,
  catalog: Catalog,
  reserve: number,
): { def: BuildingDef; x: number; y: number } | null {
  const spendable = state.coins - reserve;
  if (spendable <= 0) return null;
  const anchor = centroid(state, getHomes(state));

  // 1. Place unbuilt waterfront pieces (jetty, bridge, future docks) when water is owned.
  if (ownsWater(state)) {
    for (const wd of unlockedBuildings(catalog.waterDecor, state.level, state.era)) {
      if (countPlayerBaseKind(state, wd.kind) === 0 && wd.cost <= spendable) {
        const spot = findWaterPlacement(state, wd.kind, anchor);
        if (spot) return { def: wd, x: spot.x, y: spot.y };
      }
    }
  }

  // 2. Build one of each unlocked decor landmark and prop (prioritizing unbuilt high-XP landmarks, then unbuilt props).
  const unbuiltLandmarks = unlockedBuildings(catalog.decorLandmarks, state.level, state.era)
    .filter((d) => countPlayerBaseKind(state, d.kind) === 0 && d.cost <= spendable)
    .sort((a, b) => b.xp / Math.max(1, b.cost) - a.xp / Math.max(1, a.cost));
  for (const lm of unbuiltLandmarks) {
    const spot = tryFindLandSpot(state, lm.kind, anchor);
    if (spot) return { def: lm, x: spot.x, y: spot.y };
  }

  const unbuiltProps = unlockedBuildings(catalog.decorProps, state.level, state.era)
    .filter((d) => countPlayerBaseKind(state, d.kind) === 0 && d.cost <= spendable)
    .sort((a, b) => b.level - a.level || b.beauty! / b.cost - a.beauty! / a.cost);
  for (const prop of unbuiltProps) {
    const spot = tryFindLandSpot(state, prop.kind, anchor);
    if (spot) return { def: prop, x: spot.x, y: spot.y };
  }

  return null;
}

function tryFindLandSpot(state: GameState, kind: BuildingKind, anchor: { x: number; y: number }): { x: number; y: number } | null {
  const def = defNow(state, kind);
  if (state.level < def.level || state.coins < def.cost) return null;
  const homes = getHomes(state);
  const center = homes.length > 0 ? centroid(state, homes) : anchor;
  return findPlacement(state, kind, center);
}

// ---- Generic land buying decision helper (exported for unit tests) ------------

export function evaluateLandBuy(
  state: GameState,
  opts: {
    buyLand: boolean;
    reserve: number;
    tightShare: number;
    spareMultiple: number;
    wantWater: boolean;
  },
): { plot: number; price: number; reason: LandMark['reason'] } | null {
  if (!opts.buyLand || plotsOwned(state) >= PLOT_COUNT) return null;
  // Valley plots and ring plots have prices of their own: start from the cheaper of the two.
  const price = Math.min(landPrice(state), ringPriceFor(ringPlotsBought(state)));
  if (state.coins - opts.reserve < price) return null;

  const cq = currentQuest(state);
  const qText = cq?.quest.text.toLowerCase() ?? '';
  const goalWantsLand = qText.includes('plot') || qText.includes('wild land') || qText.includes('own ') && qText.includes('land');
  const tight = freeOwnedTileShare(state) < opts.tightShare;
  const needWater = opts.wantWater && !ownsWater(state) && state.coins - opts.reserve >= price * 1.25;

  const reason: LandMark['reason'] | null = outOfRoom(state)
    ? 'room'
    : goalWantsLand
      ? 'goal'
      : tight
        ? 'tight'
        : needWater
          ? 'water'
          : state.coins - opts.reserve >= price * opts.spareMultiple
            ? 'spare'
            : null;
  if (!reason) return null;

  const middle = centroid(state, getHomes(state));
  const plot = choosePlotToBuy(state, middle, reason === 'water' || (opts.wantWater && !ownsWater(state)));
  if (plot < 0) return null;
  const cost = plotPrice(state, plot);
  if (state.coins - opts.reserve < cost) return null;
  return { plot, price: cost, reason };
}

// ---- Core action execution ----------------------------------------------------

function recordUpgrade(ctx: ActionCtx, from: BuildingKind, to: BuildingKind): void {
  ctx.totalUpgradesAll++;
  ctx.upgradeCounts[to] = (ctx.upgradeCounts[to] ?? 0) + 1;
  if (!ctx.seenUpgradeTargets.has(to)) {
    ctx.seenUpgradeTargets.add(to);
    ctx.upgradeTimes.push({
      from,
      to,
      tier: ctx.catalog.tierOf[to] ?? 2,
      // When the work is done.
      wallTime: ctx.state.time + ctx.awaySeconds + improveTime(ctx.state, to),
      activeTime: ctx.activeTime + improveTime(ctx.state, to),
    });
  }
}

function executeUpgrade(ctx: ActionCtx, building: Building): boolean {
  const from = building.kind;
  const to = BUILDINGS[from].upgradeTo;
  if (!to) return false;
  if (upgradeBuilding(ctx.state, building.id) === null) return false;
  recordUpgrade(ctx, from, to);
  ctx.totalActions++;
  return true;
}

// ---- The outer regions ------------------------------------------------------------

type RingRegion = Exclude<Region, 'valley'>;

/** The earliest buildable workplace of each outer region, derived from `defs.ts` in unlock order. */
const REGION_ORDER: { region: RingRegion; first: BuildingKind }[] = (() => {
  const byRegion = new Map<RingRegion, BuildingDef>();
  for (const d of Object.values(BUILDINGS)) {
    if (!d.region || d.category === null || d.paint) continue;
    const cur = byRegion.get(d.region);
    if (!cur || (d.era ?? 0) < (cur.era ?? 0) || ((d.era ?? 0) === (cur.era ?? 0) && (d.level < cur.level || (d.level === cur.level && d.cost < cur.cost)))) {
      byRegion.set(d.region, d);
    }
  }
  return [...byRegion.entries()]
    .map(([region, def]) => ({ region, first: def.kind, era: Math.max(regionEra(region), def.era ?? 0), level: def.level }))
    .sort((a, b) => a.era - b.era || a.level - b.level)
    .map(({ region, first }) => ({ region, first }));
})();

/** Target point in each region's edge of the map, to buy land directly towards. */
const REGION_EDGE: Record<RingRegion, { x: number; y: number }> = {
  hills: { x: MAP_W / 2, y: 6 },
  river: { x: MAP_W - 6, y: MAP_H / 2 },
  forest: { x: MAP_W / 2, y: MAP_H - 6 },
  // The western road runs along ROAD_Y, so target the plot containing it directly.
  road: { x: 6, y: ROAD_Y + 0.5 },
};

function plotRegion(plot: number): Region {
  const r = plotRect(plot);
  return regionAt(r.x + Math.floor(r.w / 2), r.y + Math.floor(r.h / 2));
}

function ownsRegion(state: GameState, region: RingRegion): boolean {
  if (region === 'road') return state.owned[plotOfTile(0, ROAD_Y)] === 1;
  for (let plot = 0; plot < PLOT_COUNT; plot++) {
    if (state.owned[plot] === 1 && plotRegion(plot) === region) return true;
  }
  return false;
}

/** Region required by a quest (derived from `Quest.building` -> `BuildingDef.region`). */
function questRegion(quest: { id: string; building?: BuildingKind } | undefined): RingRegion | null {
  if (!quest?.building) return null;
  return BUILDINGS[quest.building].region ?? null;
}

/** True when a quest asks for land in the outer regions (either explicitly or via a region building). */
function isRegionGoal(quest: { id: string; building?: BuildingKind } | undefined): boolean {
  if (!quest) return false;
  return quest.id === 'wilds' || quest.id === 'regions4' || questRegion(quest) !== null;
}

/** The region a player would buy land towards next: the goal's region first, else the first unlocked unowned region. */
export function nextRegion(state: GameState): RingRegion | null {
  const goalRegion = questRegion(currentQuest(state)?.quest);
  if (goalRegion && state.era >= regionEra(goalRegion) && !ownsRegion(state, goalRegion)) {
    return goalRegion;
  }
  for (const { region, first } of REGION_ORDER) {
    // A region's land opens only in its era (see ERAS); its workplace may open later still.
    if (state.level < BUILDINGS[first].level || state.era < regionEra(region) || state.era < (BUILDINGS[first].era ?? 0)) continue;
    if (!ownsRegion(state, region)) return region;
  }
  return null;
}

/**
 * The next adjacent unowned plot directly towards `region` (ignoring coin
 * affordability so the bot saves for the direct route instead of snaking around
 * the outer ring); -1 when none is unlocked/adjacent.
 */
export function plotTowards(state: GameState, region: RingRegion): number {
  const goal = REGION_EDGE[region];
  const roadPlot = region === 'road' ? plotOfTile(0, ROAD_Y) : -1;
  let best = -1;
  let bestScore = Infinity;
  for (let plot = 0; plot < PLOT_COUNT; plot++) {
    const err = landError(state, plot);
    if (err !== null && err !== 'coins') continue;
    const r = plotRect(plot);
    const matchesTarget = region === 'road' ? plot === roadPlot : plotRegion(plot) === region;
    const score = (matchesTarget ? 0 : 1000) + Math.hypot(r.x + r.w / 2 - goal.x, r.y + r.h / 2 - goal.y);
    if (score < bestScore) {
      bestScore = score;
      best = plot;
    }
  }
  return best;
}

/** Buys land one plot at a time out to the next region the player is ready to work. */
function tryBuyTowardsRegion(ctx: ActionCtx, reserve: number): boolean {
  const { state, spec } = ctx;
  const goal = isRegionGoal(currentQuest(state)?.quest);
  const explores = spec.explore ?? (spec.kind === 'attentive' || spec.kind === 'builder' || spec.kind === 'trader');
  if ((!explores && !goal) || spec.buyLand === false) return false;
  const region = nextRegion(state);
  if (!region) return false;
  // A player who drops in now and then goes when the goal banner says so.
  if (isCasualSpec(spec) && !goal) return false;
  const plot = plotTowards(state, region);
  if (plot < 0 || landError(state, plot) !== null) return false;
  const price = plotPrice(state, plot);
  if (state.coins - reserve < price * (goal ? 1 : 2) || buyPlot(state, plot) === null) return false;
  ctx.landTimes.push({
    bought: plotsBought(state), price, level: state.level, reason: 'region', wallTime: state.time + ctx.awaySeconds, activeTime: ctx.activeTime,
  });
  ctx.totalActions++;
  return true;
}

function tryBuyLand(ctx: ActionCtx, reserve: number): boolean {
  const { state, spec } = ctx;
  // The land a goal's building stands on comes before the building.
  if (tryBuyTowardsRegion(ctx, isRegionGoal(currentQuest(state)?.quest) ? 0 : reserve)) return true;
  // While saving for the direct route to a region a goal asks for, do not spend coins on unrelated plots.
  if (spec.followQuests !== false && isRegionGoal(currentQuest(state)?.quest) && nextRegion(state) !== null) return false;
  const pick = evaluateLandBuy(state, {
    buyLand: spec.buyLand !== false,
    reserve,
    tightShare: spec.landTightShare ?? (spec.kind === 'builder' ? 0.28 : 0.18),
    spareMultiple: spec.landSpareMultiple ?? (spec.kind === 'builder' ? 1.5 : spec.kind === 'trader' ? 2.2 : 2.0),
    wantWater: spec.proactiveDecor === true && unlockedBuildings(ctx.catalog.waterDecor, state.level, state.era).length > 0,
  });
  if (!pick) return false;
  if (buyPlot(state, pick.plot) === null) return false;
  ctx.landTimes.push({
    bought: plotsBought(state),
    price: pick.price,
    level: state.level,
    reason: pick.reason,
    wallTime: state.time + ctx.awaySeconds,
    activeTime: ctx.activeTime,
  });
  ctx.totalActions++;
  return true;
}

/**
 * Collects one ready pen or workplace. Wild berry bushes on bought land come
 * last (`wild`), after everything else a session has to do: there can be
 * dozens, and a player picks them when there is nothing better to tap.
 */
function collectOneReadyPen(ctx: ActionCtx, wild = false): boolean {
  if (ctx.pensRev !== ctx.state.rev) {
    ctx.pensRev = ctx.state.rev;
    ctx.playerPens.length = 0;
    ctx.wildPens.length = 0;
    for (const b of getPens(ctx.state)) {
      if (ctx.wildIds.has(b.id)) ctx.wildPens.push(b);
      else ctx.playerPens.push(b);
    }
  }
  const list = wild ? ctx.wildPens : ctx.playerPens;
  for (const b of list) {
    if (produceReady(ctx.state, b)) {
      if (collectBatch(ctx.state, b.id)) {
        ctx.totalActions++;
        return true;
      }
    }
  }
  return false;
}

/** True while any canal tile is still planned (not yet dug by villagers). */
function hasPlannedCanal(state: GameState): boolean {
  for (const c of state.canals.values()) if (c.phase === 'planned') return true;
  return false;
}

/**
 * Marks a canal tile from owned water towards fields (exported for unit tests).
 * Waits while villagers are already digging a planned tile.
 */
export function markCanalTowardsFields(state: GameState): boolean {
  const def = BUILDINGS.canal;
  if (state.level < def.level || state.era < (def.era ?? 0) || state.coins < def.cost) return false;
  if (hasPlannedCanal(state)) return false;
  const fields = getFields(state);
  const dryFields = fields.filter((f) => !isIrrigated(state, f.x, f.y));
  const target = centroid(state, dryFields.length > 0 ? dryFields : fields.length > 0 ? fields : getHomes(state));
  const spot = findCanalSpot(state, target, filledCanalCount(state) === 0);
  if (!spot) return false;
  return markCanal(state, spot.x, spot.y);
}

/** Handles the canal goal: mark a canal tile from water towards fields, clearing shore wilds if needed. */
function canalAction(ctx: ActionCtx): boolean {
  const { state } = ctx;
  const def = BUILDINGS.canal;
  if (state.level < def.level || state.era < (def.era ?? 0) || state.coins < def.cost) return false;
  if (filledCanalCount(state) > 0 || hasPlannedCanal(state)) return false;
  if (markCanalTowardsFields(state)) {
    ctx.totalActions++;
    return true;
  }
  const fields = getFields(state);
  const target = centroid(state, fields.length > 0 ? fields : getHomes(state));
  const shore = ownedWaterNear(state, target);
  if (shore && clearOwnedWildNear(state, ctx.wildIds, shore) !== null) {
    ctx.wildCleared++;
    ctx.totalRemoved++;
    ctx.totalActions++;
    return true;
  }
  return false;
}

const fishSeen: Fish[] = [];

/**
 * While a goal asks for fish (or for lanterns, which float from a jetty): a
 * jetty first if there is nowhere to fish from, then any fish showing within
 * reach, tapped as a player would.
 */
function fishAction(ctx: ActionCtx): boolean {
  const { state } = ctx;
  const id = currentQuest(state)?.quest.id ?? '';
  if (id !== 'fish1' && !id.startsWith('fishbook') && id !== 'lanterns') return false;
  if (!state.buildings.some((b) => BUILDINGS[b.kind].fishing && !onWildLand(state, b))) {
    if (state.coins < BUILDINGS.jetty.cost || state.level < BUILDINGS.jetty.level) return false;
    if (!tryBuild(state, 'jetty')) return false;
    ctx.totalActions++;
    return true;
  }
  if (id === 'lanterns') return false;
  if (!catchOne(state)) return false;
  ctx.totalActions++;
  return true;
}

/** Catches any fish that shows within reach. */
function catchOne(state: GameState): boolean {
  const n = activeFish(state, fishSeen);
  for (let i = 0; i < n; i++) {
    const f = fishSeen[i]!;
    if (fishingSpot(state, f.x, f.y) && catchFish(state, f.place)) return true;
  }
  return false;
}

function harvestOneRipe(ctx: ActionCtx): boolean {
  for (const f of getFields(ctx.state)) {
    if (cropStage(ctx.state, f) === 3) {
      if (harvestCrop(ctx.state, f.id)) {
        ctx.totalActions++;
        return true;
      }
    }
  }
  return false;
}

function plantOneEmpty(ctx: ActionCtx): boolean {
  const { state, catalog, spec } = ctx;
  const crop = pickCropToPlant(state, catalog, { mode: spec.cropMode, forcedCrop: spec.forcedCrop });
  if (!crop) return false;
  for (const f of getFields(state)) {
    if (!f.crop) {
      if (plantCrop(state, f.id, crop.kind)) {
        ctx.cropPlantCounts[crop.kind] = (ctx.cropPlantCounts[crop.kind] ?? 0) + 1;
        ctx.totalActions++;
        return true;
      }
    }
  }
  return false;
}

/**
 * Keeps the school at work (see research.ts here), and gives fields a crop to keep once the seed drill is known. A casual player gives every field one, an active player half
 * (the rest stay free for what the orders ask).
 */
function researchAction(ctx: ActionCtx): boolean {
  const { state, spec, catalog } = ctx;
  if (spec.research === false) return false;
  const wanted = goalTech(state);
  // The better school a goal asks for is paid before anything it teaches.
  if (currentQuest(state)?.quest.id !== 'school' && startNextResearch(state, wanted)) {
    ctx.totalActions++;
    return true;
  }
  // A school too small for what the village needs next: improve it.
  const school = bestSchool(state);
  if (school && !school.improvement && LEVEL_OF[school.kind] <= state.era && upgradeError(state, school) === null) return executeUpgrade(ctx, school);
  if (!hands(state, 'sow')) return false;
  const isCasual = isCasualSpec(spec);
  const fields = getFields(state).filter((f) => !onWildLand(state, f));
  const kept = fields.filter((f) => f.assign).length;
  if (kept >= (isCasual || wanted === 'seed_drill' && kept === 0 ? fields.length : Math.ceil(fields.length / 2))) return false;
  const crop = pickCropToPlant(state, catalog, { mode: spec.cropMode });
  if (!crop) return false;
  const field = fields.find((f) => !f.assign);
  if (!field || !assignCrop(state, field.id, crop.kind)) return false;
  ctx.totalActions++;
  return true;
}

function bestUnlocked(list: BuildingDef[], level: number, coins: number, era = Infinity): BuildingDef | null {
  const avail = unlockedBuildings(list, level, era).filter((d) => d.cost <= coins);
  return avail.length > 0 ? avail[0]! : null;
}

function highestHousingUnlocked(catalog: Catalog, level: number, coins: number, era = Infinity): BuildingDef | null {
  const avail = unlockedBuildings(catalog.homes, level, era).filter((d) => d.cost <= coins);
  if (avail.length === 0) return null;
  return avail.reduce((best, d) =>
    (d.housing ?? 0) / d.cost > (best.housing ?? 0) / best.cost ? d : best,
  );
}

/** When something cannot yet be built or improved for lack of a material, puts up the first building that makes it. */
function trySupplyMaterials(ctx: ActionCtx, costs: ReturnType<typeof materialCostsOf>): boolean {
  const { state, catalog } = ctx;
  for (const { material, count } of costs) {
    if (state[material] >= count) continue;
    const producer = neededProducer(state, catalog, material);
    if (!producer || producer.region) continue;
    if (state.coins >= producer.cost && hasMaterials(state, producer) && tryBuild(state, producer.kind)) {
      ctx.totalActions++;
      return true;
    }
  }
  return false;
}

/** Working towards the next era: raise the hall once it can be, otherwise bring up what is still behind. */
function eraAction(ctx: ActionCtx): boolean {
  const { state } = ctx;
  const hall = townHall(state);
  if (!hall || state.era >= LAST_ERA) return false;
  if (upgradeError(state, hall) === null) return executeUpgrade(ctx, hall);
  const nextHall = BUILDINGS[hall.kind].upgradeTo ? BUILDINGS[BUILDINGS[hall.kind].upgradeTo!] : null;
  if (nextHall && trySupplyMaterials(ctx, stepMaterialsOf(nextHall))) return true;
  return groupAction(ctx, leftBehind(state));
}

/** Builds what these groups still miss, then improves what is behind, the nearest to the hall first. */
function groupAction(ctx: ActionCtx, groups: readonly GroupState[]): boolean {
  const { state } = ctx;
  for (const { kind } of groups.flatMap((g) => g.missing)) {
    const def = defNow(state, kind);
    if (state.level < def.level || state.era < (def.era ?? 0)) continue;
    // Regions are bought towards by tryBuyTowardsRegion, and their goals build there.
    if (def.region) continue;
    if (!hasMaterials(state, def)) {
      if (trySupplyMaterials(ctx, materialCostsOf(def))) return true;
      continue;
    }
    if (state.coins < def.cost) continue;
    const homes = getHomes(state);
    if (tryBuild(state, def.kind, centroid(state, homes), homes, def.beautyRadius ?? 0)) {
      ctx.totalActions++;
      return true;
    }
  }
  // What the key skills need is kept for them: the rest is improved with what is over.
  const learning = currentQuest(state)?.quest.group === 'research';
  const keep = learning ? materialReserve(state) : {};
  // A better school comes before all the rest, when it is what the key skills wait for.
  const school = bestSchool(state);
  const tech = goalTech(state);
  if (learning && school && !school.improvement && tech && schoolAge(state) < TECHS[nextTowards(state, tech)].age) {
    const error = upgradeError(state, school);
    if (error === null) return executeUpgrade(ctx, school);
    if (error === 'coins') return false;
  }
  for (const id of groups.flatMap((g) => g.behind)) {
    const b = state.byId.get(id)!;
    const cost = improvementCost(state, b.kind);
    if (!isKind(b.kind, 'school') && MATERIALS.some((m) => cost[m] > 0 && state[m] - cost[m] < (keep[m] ?? 0))) continue;
    const error = upgradeError(state, b);
    if (error === null) return executeUpgrade(ctx, b);
    if ((error === 'wood' || error === 'stone') && trySupplyMaterials(ctx, stepMaterialsOf(BUILDINGS[BUILDINGS[b.kind].upgradeTo!]))) return true;
  }
  return false;
}

/** The home that a goal of so many villagers still needs once nearly all beds are taken; null when it needs none. From the Town on homes are bought for their worth, as in every measure so far. */
function goalHome(state: GameState): BuildingDef | null {
  const people = Number(/^pop(\d+)$/.exec(currentQuest(state)?.quest.id ?? '')?.[1] ?? 0);
  return state.era < 2 && state.housing < people && state.population >= state.housing - 1 && !atBuildLimit(state, 'cottage') ? defNow(state, 'cottage') : null;
}

/** The coins put by for the active goal: the building it names, or the skill, or the school that skill needs. */
function goalReserve(state: GameState, spec: StrategySpec): number {
  if (spec.followQuests === false) return 0;
  let reserve = 0;
  const kind = currentQuest(state)?.quest.building;
  if (kind) {
    const def = defNow(state, kind);
    const missing = kind === 'canal' ? filledCanalCount(state) === 0 : countBaseKind(state, kind) === 0;
    if (missing && state.level >= def.level && state.era >= (def.era ?? 0)) reserve = def.cost;
  }
  reserve = Math.max(reserve, goalHome(state)?.cost ?? 0);
  // One building to improve: the cheapest of its kind.
  const improve = currentQuest(state)?.quest.improve;
  if (improve && spec.upgradeBuildings !== false) {
    const prices = state.buildings.filter((b) => isKind(b.kind, improve) && !b.improvement && !b.construction && BUILDINGS[b.kind].upgradeTo)
      .map((b) => upgradePrice(state, b.kind)!);
    if (prices.length) reserve = Math.max(reserve, Math.min(...prices));
  }
  // A goal of a whole group: the next of its buildings, the cheapest first.
  const group = currentQuest(state)?.quest.group;
  if (group && group !== 'research' && spec.upgradeBuildings !== false) {
    const prices = leftBehind(state).find((g) => g.group === group)!.behind.map((id) => state.byId.get(id)!)
      .filter((b) => !b.improvement && !b.construction).map((b) => upgradePrice(state, b.kind)!);
    if (prices.length) reserve = Math.max(reserve, Math.min(...prices));
  }
  const tech = goalTech(state);
  if (spec.research !== false && tech && !known(state, tech)) reserve = Math.max(reserve, techSavings(state, tech));
  return reserve;
}

function questBuildAction(ctx: ActionCtx): boolean {
  const { state, catalog, spec } = ctx;
  const cq = currentQuest(state);
  if (!cq) return false;
  if (isEraGoal(state)) return eraAction(ctx);
  // While the school works on the key skills there is time for all the rest.
  if (cq.quest.group) return groupAction(ctx, leftBehind(state).filter((g) => cq.quest.group === 'research' || g.group === cq.quest.group));
  if (cq.quest.id === 'canal' || cq.quest.building === 'canal') return canalAction(ctx);
  const text = cq.quest.text.toLowerCase();

  const home = goalHome(state);
  if (home && state.coins >= home.cost && (hasMaterials(state, home) || trySupplyMaterials(ctx, materialCostsOf(home))) && tryBuildHome(state, home, spec.buildWater !== false)) {
    ctx.totalActions++;
    return true;
  }
  const { improve } = cq.quest;
  if (improve && spec.upgradeBuildings !== false) {
    for (const b of state.buildings) if (isKind(b.kind, improve) && upgradeError(state, b) === null && executeUpgrade(ctx, b)) return true;
  }

  // Prefer the structured `Quest.building` field so wording changes never break the bot.
  const targetDef = cq.quest.building
    ? defNow(state, cq.quest.building)
    : catalog.buildable.find((def) => {
        if (def.kind === 'canal') return false;
        const name = def.name.toLowerCase();
        return (
          text.includes(`build a ${name}`)
          || text.includes(`open a ${name}`)
          || text.includes(`dig a ${name}`)
          || text.includes(`lay out a ${name}`)
        );
      });

  if (targetDef && targetDef.kind !== 'canal' && countBaseKind(state, targetDef.kind) === 0 && state.level >= targetDef.level && state.era >= (targetDef.era ?? 0)) {
    if (!hasMaterials(state, targetDef)) {
      return trySupplyMaterials(ctx, materialCostsOf(targetDef));
    }
    if (state.coins >= targetDef.cost) {
      if (targetDef.waterRadius && spec.buildWater === false) return false;
      if (targetDef.marketRadius && spec.buildMarket === false) return false;
      if (targetDef.beauty && !targetDef.jobs && spec.buildBeauty === false) return false;
      if (targetDef.jobs && targetDef.beauty && spec.buildBeauty === false) return false;
      if (targetDef.storage && spec.buildStorage === false) return false;
      if (targetDef.helps && spec.buildBonus === false) return false;
      if (targetDef.produce && spec.buildPens === false) return false;
      const homes = getHomes(state);
      const radius = targetDef.waterRadius ?? targetDef.marketRadius ?? targetDef.beautyRadius ?? 0;
      const b = targetDef.housing
        ? tryBuildHome(state, targetDef, spec.buildWater !== false)
        : tryBuild(state, targetDef.kind, centroid(state, homes), homes, radius)
          ?? (targetDef.beside === 'water' ? buildByWater(state, targetDef.kind, centroid(state, homes)) : null);
      if (b) {
        ctx.totalActions++;
        return true;
      }
      // Something that must stand by the water or in an outer region, with wild trees/rocks in the way: clear one.
      if (targetDef.region) {
        const anchor = targetDef.beside === 'water'
          ? ownedWaterNear(state, REGION_EDGE[targetDef.region]) ?? REGION_EDGE[targetDef.region]
          : REGION_EDGE[targetDef.region];
        if (clearOwnedWildInRegion(state, ctx.wildIds, targetDef.region, anchor) !== null) {
          ctx.wildCleared++;
          ctx.totalRemoved++;
          ctx.totalActions++;
          return true;
        }
      } else if (targetDef.beside === 'water') {
        const shore = ownedWaterNear(state, centroid(state, homes));
        if (shore && clearOwnedWildNear(state, ctx.wildIds, shore) !== null) {
          ctx.wildCleared++;
          ctx.totalRemoved++;
          ctx.totalActions++;
          return true;
        }
      }
    }
  }
  return false;
}

/** Clears one wild tree, rock or outcrop on owned land inside `region` nearest `anchor`. */
function clearOwnedWildInRegion(
  state: GameState,
  wildIds: Set<number>,
  region: RingRegion,
  anchor: { x: number; y: number },
): number | null {
  let target: Building | null = null;
  let bestDist2 = Infinity;
  for (const b of state.buildings) {
    if (!wildIds.has(b.id) || BUILDINGS[b.kind].removable === false || onWildLand(state, b)) continue;
    if (regionAt(b.x, b.y) !== region) continue;
    const c = centreOf(b);
    const d2 = (c.x - anchor.x) ** 2 + (c.y - anchor.y) ** 2;
    if (d2 < bestDist2) {
      bestDist2 = d2;
      target = b;
    }
  }
  if (!target) return null;
  wildIds.delete(target.id);
  return removeBuilding(state, target.id)?.coins ?? null;
}

/**
 * Builds `kind` where it can stand beside the water, on the free spot nearest
 * `at` anywhere on the player's land, for when the usual search near the homes
 * finds no shore. Returns the building, or null when there is no such spot.
 */
function buildByWater(state: GameState, kind: BuildingKind, at: { x: number; y: number }): Building | null {
  let best: { x: number; y: number } | null = null;
  let bestD = Infinity;
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const d = (x - at.x) ** 2 + (y - at.y) ** 2;
      if (d >= bestD || placementError(state, kind, x, y) !== null) continue;
      best = { x, y };
      bestD = d;
    }
  }
  return best ? placeBuilding(state, kind, best.x, best.y) : null;
}

/** The owned water tile nearest a point, or null when the village owns no water. */
function ownedWaterNear(state: GameState, at: { x: number; y: number }): { x: number; y: number } | null {
  let best: { x: number; y: number } | null = null;
  let bestD = Infinity;
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      if (!state.water[y * MAP_W + x] || !state.owned[plotOfTile(x, y)]) continue;
      const d = (x + 0.5 - at.x) ** 2 + (y + 0.5 - at.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = { x: x + 0.5, y: y + 0.5 };
      }
    }
  }
  return best;
}

function countHarvestBonusBuilt(state: GameState, catalog: Catalog): number {
  let n = 0;
  for (const def of catalog.harvestBonusProviders) n += countBaseKind(state, def.kind);
  return n;
}

/** Picks at most one human action according to strategy. Returns true if an action happened. */
function takeOneAction(ctx: ActionCtx): boolean {
  const { state, catalog, spec } = ctx;

  // 1. Careless probes.
  if (spec.kind === 'careless') return takeCarelessAction(ctx);

  // 2. Collect ready animal produce right away.
  if (collectOneReadyPen(ctx)) return true;
  if (fishAction(ctx)) return true;

  const fields = getFields(state);
  const reserveForSeeds = Math.min(fields.length * catalog.minCropCost, 40);
  const foodNeedLow = state.population > 0 && state.food < state.population * 6;
  const urgentFarm = fields.length === 0 || fields.every((f) => !f.crop) || foodNeedLow;

  // Trade actions (orders & merchant).
  if (spec.trade !== false && pickTradeAction(ctx)) return true;

  // 3. Standardized fixed-field crop benchmark mode.
  if (spec.fixedFields) {
    if (harvestOneRipe(ctx)) return true;
    if (fields.some((f) => !f.crop) && plantOneEmpty(ctx)) return true;
    return false;
  }

  // 4. Greedy expander: homes and fields as fast as coins allow, ignoring services/comfort.
  if (spec.kind === 'greedy') {
    if (harvestOneRipe(ctx)) return true;
    const fieldDef = defNow(state, 'field');
    const homeDef = highestHousingUnlocked(catalog, state.level, state.coins, state.era);
    const homes = getHomes(state);
    if (fieldDef && fields.length === 0 && state.coins >= fieldDef.cost) {
      if (tryBuild(state, fieldDef.kind)) {
        ctx.totalActions++;
        return true;
      }
    }
    if (!urgentFarm) {
      if (homeDef && (homes.length <= fields.length || !fieldDef)) {
        if (tryBuildHome(state, homeDef, false)) {
          ctx.totalActions++;
          return true;
        }
      }
      if (fieldDef && state.coins >= fieldDef.cost + catalog.minCropCost) {
        if (tryBuild(state, fieldDef.kind)) {
          ctx.totalActions++;
          return true;
        }
      }
    }
    if (fields.some((f) => !f.crop) && plantOneEmpty(ctx)) return true;
    return false;
  }

  // 5. Sensible human styles: attentive, farmer, builder, trader, casual_*.
  recompute(state);
  const homes = getHomes(state);
  const fieldDef = defNow(state, 'field');
  // Enough homes for what the next era asks for, but none past what this era houses.
  const nextEra = ERAS[state.era + 1];
  const maxHomes = Math.max(spec.maxHomes ?? 12, nextEra ? Math.ceil(nextEra.needs.population / 9) + 2 : 0);
  const minFields = spec.targetFieldsMin ?? 4;
  // A bigger village eats more: about a field for every eight villagers, whatever the style.
  const maxFields = Math.max(spec.targetFieldsMax ?? 16, Math.ceil(state.population / 8));

  // If planner ran out of room, clear a wild tree on owned land before buying land.
  if (outOfRoom(state) && clearOwnedWildNear(state, ctx.wildIds, centroid(state, homes)) !== null) {
    ctx.wildCleared++;
    ctx.totalRemoved++;
    ctx.totalActions++;
    return true;
  }

  // Working on the next era with its villagers and buildings in hand: save up for the hall
  // (happiness comes and goes with the hour and the weather, so it does not stop the saving).
  const hall = townHall(state);
  const eraReserve = hall && isEraGoal(state) && BUILDINGS[hall.kind].upgradeTo
    && eraNeeds(state, state.era + 1).every((n) => n.met || (n.kind !== 'population' && n.kind !== 'group'))
    ? upgradePrice(state, hall.kind)! : 0;

  // Quests and land purchases.
  if (spec.followQuests !== false && questBuildAction(ctx)) return true;
  if (researchAction(ctx)) return true;
  if (spec.landmarks !== false) {
    if (buildTogether(state, ctx.landmarks, materialReserve(state))) {
      ctx.totalActions++;
      return true;
    }
    // A Great Work of the valley wants a place first.
    const place = openWorks(state).find((kind) => workError(state, kind) === 'place') as BuildingKind | undefined;
    if (place && tryBuild(state, place)) {
      ctx.totalActions++;
      return true;
    }
  }
  if (tryBuyLand(ctx, Math.max(reserveForSeeds, eraReserve, goalReserve(state, spec)))) return true;

  // When the active goal asks for a land plot or outer region we have unlocked, save coins for it instead of spending down on extras.
  const activeGoal = currentQuest(state)?.quest;
  const activeGoalText = activeGoal?.text.toLowerCase() ?? '';
  const savingForLandQuest =
    spec.followQuests !== false
    && spec.buyLand !== false
    && plotsOwned(state) < PLOT_COUNT
    && state.level >= landLevel(state)
    && (activeGoalText.includes('plot') || activeGoalText.includes('wild land') || (activeGoalText.includes('own ') && activeGoalText.includes('land')));
  let regionPlotReserve = 0;
  if (spec.followQuests !== false && spec.buyLand !== false && isRegionGoal(activeGoal)) {
    const neededRegion = nextRegion(state);
    if (neededRegion) {
      const targetPlot = plotTowards(state, neededRegion);
      if (targetPlot >= 0) regionPlotReserve = plotPrice(state, targetPlot);
    }
  }
  const goalBuildReserve = goalReserve(state, spec);
  const optionalReserve = Math.max(
    eraReserve,
    regionPlotReserve,
    goalBuildReserve,
    savingForLandQuest ? Math.max(reserveForSeeds, landPrice(state)) : reserveForSeeds,
  );

  // Urgent farming if food is low or nothing is growing.
  if (urgentFarm) {
    if (harvestOneRipe(ctx)) return true;
    if (fields.some((f) => !f.crop) && plantOneEmpty(ctx)) return true;
  }

  // If food is critically low, add a field before anything else.
  if (foodNeedLow && fields.length < Math.max(maxFields, 20) && fieldDef && state.coins >= fieldDef.cost + reserveForSeeds) {
    if (tryBuild(state, fieldDef.kind)) {
      ctx.totalActions++;
      return true;
    }
  }

  // A goal of a better school comes up when little is missing: only the farm goes on until it is paid for.
  if (spec.followQuests !== false && activeGoal?.id === 'school' && !bestSchool(state)?.improvement) {
    if (harvestOneRipe(ctx)) return true;
    if (fields.some((f) => !f.crop) && plantOneEmpty(ctx)) return true;
    return false;
  }

  // Service & comfort checks for existing homes.
  const unhappy = findUnhappyHomes(state);
  const weights = ctx.weights;

  // Before building a second well or market, check if upgrading an existing one covers uncovered homes!
  if (spec.upgradeBuildings !== false && (unhappy.noWater.length > 0 || unhappy.noMarket.length > 0)) {
    const coverageUpgrade = pickUpgradeCandidate(state, {
      weights,
      reserve: reserveForSeeds,
      unhappy,
      homesFilledAndHappy: false,
      wantMoreStorage: false,
      wantMoreJobs: false,
      upgradeQuestActive: false,
      allowPrestige: false,
    });
    if (coverageUpgrade && (coverageUpgrade.reason === 'water_coverage' || coverageUpgrade.reason === 'market_coverage')) {
      if (executeUpgrade(ctx, coverageUpgrade.building)) return true;
    }
  }

  if (spec.buildWater !== false && unhappy.noWater.length > 0) {
    const waterDef = bestUnlocked(catalog.waterProviders, state.level, state.coins - reserveForSeeds, state.era);
    if (waterDef) {
      const b = tryBuild(state, waterDef.kind, centroid(state, unhappy.noWater), unhappy.noWater, waterDef.waterRadius ?? 0);
      if (b) {
        ctx.totalActions++;
        return true;
      }
    }
  }

  if (spec.buildMarket !== false && unhappy.noMarket.length > 0) {
    const marketDef = bestUnlocked(catalog.marketProviders, state.level, state.coins - reserveForSeeds, state.era);
    if (marketDef) {
      const b = tryBuild(state, marketDef.kind, centroid(state, unhappy.noMarket), unhappy.noMarket, marketDef.marketRadius ?? 0);
      if (b) {
        ctx.totalActions++;
        return true;
      }
    }
  }

  if (spec.buildBeauty !== false && unhappy.lowBeauty.length > 0) {
    // Homes that are happy enough can wait for more comfort while a goal is saved for.
    const pick = pickBeautyBuild(state, catalog, unhappy.lowBeauty, state.happiness < 75 ? reserveForSeeds : optionalReserve, {
      variety: spec.decorVariety ?? 0.5,
      cache: ctx.beautyCache,
      preferLandmarks: spec.kind === 'builder' || state.level >= 4,
    });
    if (pick && placeBuilding(state, pick.def.kind, pick.x, pick.y)) {
      ctx.totalActions++;
      return true;
    }
  }

  // Baseline fields scaled with village size & style.
  const desiredFields = spec.kind === 'farmer'
    ? Math.min(maxFields, Math.max(minFields, 8 + state.level * 2))
    : Math.min(maxFields, Math.max(minFields, Math.ceil(state.housing / 2)));
  if (fieldDef && fields.length < desiredFields && state.coins >= fieldDef.cost + optionalReserve) {
    if (tryBuild(state, fieldDef.kind)) {
      ctx.totalActions++;
      return true;
    }
  }

  // Build barns when the store gets tight.
  const goodsTight = STORES.some((what) => state[what] >= state.storage * 0.72);
  const foodStorageTight = state.population >= 10 && state.storage < state.population * 12;

  const unlockKey = state.level * 16 + state.era;
  if (ctx.unlockKey !== unlockKey) {
    ctx.unlockKey = unlockKey;
    ctx.unlockedPens = unlockedBuildings(catalog.pens, state.level, state.era);
    ctx.unlockedWorkplaces = unlockedBuildings(catalog.pureWorkplaces, state.level, state.era);
  }

  // Animal pens / producers (discovered from defs.ts `produce`): farmers & traders build them early.
  if (spec.buildPens !== false && fields.length >= Math.min(4, minFields)) {
    const maxPerPen = spec.kind === 'farmer' ? 2 : 1;
    for (const penDef of ctx.unlockedPens) {
      if (countBaseKind(state, penDef.kind) < maxPerPen && state.coins - optionalReserve >= penDef.cost) {
        if (tryBuild(state, penDef.kind)) {
          ctx.totalActions++;
          return true;
        }
      }
    }
  }

  // Harvest bonus providers (e.g. windmill), one at a time.
  if (spec.buildBonus !== false && fields.length >= 6) {
    const bonusDef = bestUnlocked(catalog.harvestBonusProviders, state.level, state.coins - optionalReserve, state.era);
    if (bonusDef && countHarvestBonusBuilt(state, catalog) < 2) {
      if (tryBuild(state, bonusDef.kind)) {
        ctx.totalActions++;
        return true;
      }
    }
  }

  // Storage & goods storage providers (e.g. barn): upgrade existing barn first if possible, else build up to cap.
  const maxStorageBuildings = spec.kind === 'trader' || spec.kind === 'farmer' ? 3 : 2;
  if (spec.buildStorage !== false && (foodStorageTight || goodsTight)) {
    const storageDef = bestUnlocked(catalog.storageProviders, state.level, state.coins - optionalReserve, state.era);
    if (storageDef && countBaseKind(state, storageDef.kind) < maxStorageBuildings) {
      if (tryBuild(state, storageDef.kind)) {
        ctx.totalActions++;
        return true;
      }
    }
  }

  // Keep jobs >= housing. Prefer workplaces (workshop, bakery, school, tavern) once baseline fields are in place.
  const wantMoreJobs = state.jobs < state.housing;
  if (wantMoreJobs) {
    const useWorkplaces = spec.preferWorkplaces === true || fields.length >= maxFields;
    if (!useWorkplaces && fields.length < maxFields && fieldDef && state.coins >= fieldDef.cost + reserveForSeeds) {
      if (tryBuild(state, fieldDef.kind)) {
        ctx.totalActions++;
        return true;
      }
    } else {
      const workplace = pickWorkplace(state, catalog, state.coins - optionalReserve);
      if (workplace && tryBuild(state, workplace.kind)) {
        ctx.totalActions++;
        return true;
      }
    }
  }

  // Builders and balanced players also build one of each unlocked workplace/service (workshop, bakery, school, tavern) when coins allow.
  if (spec.kind === 'builder' || (spec.kind === 'attentive' && state.level >= 4)) {
    for (const wp of ctx.unlockedWorkplaces) {
      const wantOne = spec.kind === 'builder' ? 1 : (state.jobs <= state.housing + 4 ? 1 : 0);
      if (wantOne > 0 && countBaseKind(state, wp.kind) === 0 && state.coins - optionalReserve >= wp.cost * (spec.kind === 'builder' ? 1.1 : 1.6)) {
        if (tryBuild(state, wp.kind)) {
          ctx.totalActions++;
          return true;
        }
      }
    }
  }

  // Generic building upgrades across ALL upgradeable tiers (cottage_2/3, townhall_2/3, barn_2, coop_2, well_2, market_2, tavern_2, workshop_2, bakery_2).
  const allHomesSatisfied =
    homes.length === 0
    || (homes.every((h) => h.residents >= (BUILDINGS[h.kind].housing ?? 0) - 1) && state.happiness >= 65);
  if (spec.upgradeBuildings !== false) {
    const cq = currentQuest(state);
    const upg = pickUpgradeCandidate(state, {
      weights,
      reserve: optionalReserve,
      unhappy,
      homesFilledAndHappy: allHomesSatisfied && homes.length >= 2,
      wantMoreStorage: foodStorageTight || goodsTight,
      wantMoreJobs: wantMoreJobs || state.jobs < state.housing + 2,
      upgradeQuestActive: cq?.quest.id === 'home2',
      allowPrestige: homes.length >= 2 && state.happiness >= 70,
    });
    if (upg && executeUpgrade(ctx, upg.building)) return true;
  }

  // Add homes while under style cap and existing homes are filled & happy, and the era has room.
  if (homes.length < maxHomes && allHomesSatisfied && state.housing < populationCap(state.era)) {
    const homeDef = highestHousingUnlocked(catalog, state.level, state.coins - optionalReserve, state.era);
    if (homeDef) {
      if (tryBuildHome(state, homeDef, spec.buildWater !== false)) {
        ctx.totalActions++;
        return true;
      }
    }
  }

  // A path to every home's door: the cheapest comfort there is.
  if (spec.buildBeauty !== false && state.coins - optionalReserve >= BUILDINGS.road.cost * 4 && layDoorstep(state)) {
    ctx.totalActions++;
    return true;
  }

  // Proactive decorating (landmarks, newer props, bridges/jetties) for builder/decorator or wealthy attentive players.
  if (spec.buildBeauty !== false && (spec.proactiveDecor || (spec.kind === 'attentive' && state.coins > 1200))) {
    const decorReserve = spec.proactiveDecor ? Math.max(optionalReserve, 120) : Math.max(optionalReserve, 800);
    const decor = pickProactiveDecor(state, catalog, decorReserve);
    if (decor && placeBuilding(state, decor.def.kind, decor.x, decor.y)) {
      ctx.totalActions++;
      return true;
    }
  }

  // Finally, harvest ripe crops, plant empty fields, pick wild berries, and tidy the storehouse.
  if (harvestOneRipe(ctx)) return true;
  if (fields.some((f) => !f.crop) && plantOneEmpty(ctx)) return true;
  if (collectOneReadyPen(ctx, true)) return true;
  // With nothing better to do, an attentive player lends the builders a hand.
  const site = spec.kind === 'attentive' ? state.sites.find((b) => canLendHand(state, b)) : undefined;
  if (site && lendHand(state, site.id) !== null) {
    ctx.totalActions++;
    return true;
  }
  // Or clears a tree or a rock, while something waits for the wood or the stone.
  const wild = spec.kind === 'attentive' ? shortOf(state).map((what) => wildTree(state, what)).find((b) => b) : undefined;
  if (wild && removeBuilding(state, wild.id)) {
    ctx.wildIds.delete(wild.id);
    ctx.wildCleared++;
    ctx.totalRemoved++;
    ctx.totalActions++;
    return true;
  }
  return false;
}

function pickWorkplace(state: GameState, catalog: Catalog, spendable: number): BuildingDef | null {
  const candidates = unlockedBuildings(catalog.pureWorkplaces, state.level, state.era).filter((d) => d.cost <= spendable);
  if (candidates.length === 0) return null;
  // Prefer unbuilt workplaces first (for variety & upgrade paths), then best jobs/cost.
  return candidates.reduce((best, cur) => {
    const bestScore = ((best.jobs ?? 0) / best.cost) * (countBaseKind(state, best.kind) === 0 ? 1.5 : 1);
    const curScore = ((cur.jobs ?? 0) / cur.cost) * (countBaseKind(state, cur.kind) === 0 ? 1.5 : 1);
    return curScore > bestScore ? cur : best;
  });
}

function takeCarelessAction(ctx: ActionCtx): boolean {
  const { state, catalog, spec } = ctx;
  const mode = spec.carelessMode ?? 'decor';

  if (mode === 'decor') {
    const waste = bestUnlocked(catalog.nonProductive, state.level, state.coins, state.era);
    if (waste && tryBuild(state, waste.kind)) {
      ctx.totalActions++;
      return true;
    }
    return false;
  }

  if (!ctx.didChurn) {
    const waste = bestUnlocked(catalog.nonProductive, state.level, state.coins, state.era);
    if (waste) {
      const b = tryBuild(state, waste.kind);
      if (b) {
        ctx.totalActions++;
        removeBuilding(state, b.id);
        ctx.totalRemoved++;
        ctx.totalActions++;
        return true;
      }
    }
    ctx.didChurn = true;
  }

  if (mode === 'churn') return false;

  if (harvestOneRipe(ctx)) return true;
  const fieldDef = defNow(state, 'field');
  if (getFields(state).length === 0 && fieldDef && state.coins >= fieldDef.cost + catalog.minCropCost) {
    if (tryBuild(state, fieldDef.kind)) {
      ctx.totalActions++;
      return true;
    }
  }
  if (getFields(state).some((f) => !f.crop) && plantOneEmpty(ctx)) return true;

  if (getFields(state).length === 0 && fieldDef && state.coins < fieldDef.cost + catalog.minCropCost) {
    if (removeWildBuilding(state, ctx.wildIds) !== null) {
      ctx.wildCleared++;
      ctx.totalRemoved++;
      ctx.totalActions++;
      return true;
    }
  }
  return false;
}

function isDeadEndIgnoringWild(state: GameState, catalog: Catalog, wildIds: Set<number>): boolean {
  const foodShare = state.population > 0 ? Math.max(0, Math.min(1, state.food / (state.population * 3))) : 0;
  if (state.population > 0 && foodShare > 0) return false;
  const fields = getFields(state);
  if (fields.some((f) => f.crop !== null)) return false;
  const refunds = removableRefunds(state, wildIds);
  const coinsWithAllowance = ALLOWANCE_RATE > 0 ? Math.max(state.coins, ALLOWANCE_BELOW) : state.coins;
  const effectiveCoins = coinsWithAllowance + refunds.playerRefund;
  if (fields.length > 0 && coinsWithAllowance >= catalog.minCropCost) return false;
  return effectiveCoins < catalog.minFieldAndCropCost;
}

function recordSnapshot(state: GameState, wallTime: number, activeTime: number): Snapshot {
  return {
    time: wallTime,
    activeTime,
    level: state.level,
    xp: state.xp,
    coins: Math.round(state.coins),
    food: Math.round(state.food * 10) / 10,
    storage: state.storage,
    goods: state.wood + state.stone,
    goodsCapacity: state.storage * 2,
    population: state.population,
    housing: state.housing,
    jobs: state.jobs,
    happiness: Math.round(state.happiness * 10) / 10,
    fields: getFields(state).length,
    homes: getHomes(state).length,
    plots: plotsOwned(state),
    quest: state.quest,
    harvested: state.stats.harvested,
    built: state.stats.built,
  };
}

function countBuildingsByKind(state: GameState, wildIds: Set<number>): Partial<Record<BuildingKind, number>> {
  const counts: Partial<Record<BuildingKind, number>> = {};
  for (const b of state.buildings) {
    if (wildIds.has(b.id) || isKind(b.kind, 'townhall')) continue;
    counts[b.kind] = (counts[b.kind] ?? 0) + 1;
  }
  if (state.canals.size > 0) counts.canal = state.canals.size;
  return counts;
}

function drainMarks(
  state: GameState,
  wallTime: number,
  activeTime: number,
  seenLevels: Set<number>,
  levelTimes: LevelMark[],
  cameUp: Map<number, number>,
  questTimes: QuestMark[],
  trade: TradeTotals,
): { count: number; coins: number } {
  if (!seenLevels.has(state.level)) {
    for (let lv = 2; lv <= state.level; lv++) {
      if (!seenLevels.has(lv)) {
        seenLevels.add(lv);
        levelTimes.push({ level: lv, wallTime, activeTime });
      }
    }
  }
  const up = goalIndex(state);
  if (!cameUp.has(up)) cameUp.set(up, wallTime);
  for (const id of state.goalsPaid.slice(questTimes.length)) {
    const index = QUESTS.findIndex((q) => q.id === id);
    questTimes.push({ index, id, text: QUESTS[index]!.text, wallTime, activeTime, open: wallTime - (cameUp.get(index) ?? wallTime) });
  }
  const wishes = { count: 0, coins: 0 };
  for (const event of state.events) {
    const { era } = state;
    if (event.type === 'ship' && event.coins >= 0) {
      const { ship } = event;
      trade.shipsHelped++;
      trade.shipKinds[ship.kind] = (trade.shipKinds[ship.kind] ?? 0) + 1;
      trade.shipGain[era] = (trade.shipGain[era] ?? 0) + event.coins + (ship.gives ? ship.count * VALUE[ship.gives] : 0) - (ship.gives || SHIPS[ship.kind].gives === 'coins' ? ship.need * VALUE[ship.what!] : 0);
    }
    if (event.type === 'request') trade.paid[era] = (trade.paid[era] ?? 0) + event.request.coins - (event.request.what ? event.request.need * VALUE[event.request.what] : 0);
    if (event.type === 'quest') trade.other[era] = (trade.other[era] ?? 0) + event.reward;
    if (event.type === 'festival') trade.festivals.push((yearPosition(state) % 1) * SEASON_DAYS * DAY_SECONDS / 60);
    if (event.type !== 'request') continue;
    wishes.count++;
    wishes.coins += event.request.coins;
  }
  trade.wishCoins += wishes.coins;
  state.events.length = 0;
  return wishes;
}

/** True when the next town hall can be raised this moment. */
function hallReady(state: GameState): boolean {
  const hall = townHall(state);
  return !!hall && upgradeError(state, hall) === null && eraNeeds(state, state.era + 1).every((n) => n.met);
}

/** Runs one strategy for one seed from a fresh game (or custom state for crop benchmarks). */
export function runStrategy(
  spec: StrategySpec,
  catalog: Catalog,
  seed: number,
  initialState?: GameState,
  /** Shown the village at the start of each age, and at its end whenever the next hall can be raised. */
  onAge?: (state: GameState, age: number, when: 'start' | 'end') => void,
): RunSummary {
  const state = initialState ?? newGame(seed);
  const wildIds = initialState ? new Set<number>() : initialWildIds(state);
  const { session } = spec;
  const ctx: ActionCtx = {
    state,
    catalog,
    spec,
    weights: resolveUpgradeWeights(spec),
    wildIds,
    totalActions: 0,
    totalRemoved: 0,
    wildCleared: 0,
    totalUpgradesAll: 0,
    upgradeCounts: {},
    upgradeTimes: [],
    seenUpgradeTargets: new Set(),
    cropPlantCounts: {},
    didChurn: false,
    activeTime: 0,
    wishes: new Set(),
    ships: new Set(),
    awaySeconds: 0,
    sheetTap: false,
    trade: {
      granted: 0,
      missed: 0,
      wishCoins: 0,
      soldCoins: 0,
      merchantSoldCoins: 0,
      merchantBoughtCoins: 0,
      merchantTrades: 0,
      caravansFilled: 0,
      caravanCoins: 0,
      shipsHelped: 0,
      shipsMissed: 0,
      shipGain: [],
      taxes: [],
      paid: [],
      other: [],
      shipKinds: {},
      festivals: [],
    },
    landTimes: [],
    beautyCache: { key: '', spots: new Map() },
    research: newResearchLog(),
    landmarks: newLandmarkLog(),
    things: newThingsLog(),
    botRng: ((seed ^ 0x5bf03635) >>> 0) || 1,
    pensRev: -1,
    playerPens: [],
    wildPens: [],
    unlockKey: -1,
    unlockedPens: [],
    unlockedWorkplaces: [],
  };

  const ages: AgesLog = [];
  const acts = newActsLog();
  onAge?.(state, state.era + 1, 'start');
  const levelTimes: LevelMark[] = [];
  const questTimes: QuestMark[] = [];
  const seenLevels = new Set<number>([state.level]);
  /** When each goal first came up. */
  const cameUp = new Map<number, number>();
  const snapshots: Snapshot[] = [recordSnapshot(state, 0, 0)];
  let nextSnapshot = spec.snapshotEvery;

  const stallTracker = new GoalStallTracker(spec.stallSeconds ?? DEFAULT_STALL_SECONDS);
  const happinessTracker = new HappinessTracker();
  const goalStood: Record<string, number> = {};
  let rewardGap = 0;

  const minActionGap = 60 / Math.max(1, session.actionsPerMinute);
  let activeTime = 0;
  let actionCooldown = 0;
  let lookCooldown = 0;
  let sessions = 0;
  let awayIdx = 0;
  let endReason: EndReason = 'horizon';
  let endDetail = `Reached ${Math.round(session.horizonSeconds / 60)} min horizon`;

  /** Time on the wall: the village's own time, and the time the game was closed. */
  const wall = (): number => state.time + ctx.awaySeconds;
  const isContinuous = session.awaySchedule.length === 0;
  const forgetChance = spec.forgetChance ?? 0;
  let idleNoActionSeconds = 0;

  while (wall() + 1e-9 < session.horizonSeconds) {
    sessions++;
    const sessionEnd = isContinuous && session.activeSeconds >= session.horizonSeconds
      ? session.horizonSeconds
      : state.time + Math.min(session.horizonSeconds - wall(), session.activeSeconds);

    // Adaptive step up to 1.0 s (needsTick runs every 1 s, actions run on exact cooldown).
    while (state.time + 1e-9 < sessionEnd) {
      const waitAction = Math.max(actionCooldown, lookCooldown);
      const toDecision = waitAction > 1e-9 ? waitAction : TICK;
      const toSnapshot = nextSnapshot > wall() ? nextSnapshot - wall() : 1.0;
      const toEnd = sessionEnd - state.time;
      const dt = Math.max(1e-6, Math.min(1.0, toDecision, toSnapshot, toEnd));

      // Who leaves the landmarks alone passes their goals by, unpaid: they would hold up all that follow.
      if (spec.landmarks === false && QUESTS[state.quest]?.landmark) state.quest++;
      if (state.canals.size > 0) digCanals(state, dt);
      ctx.trade.taxes[state.era] = (ctx.trade.taxes[state.era] ?? 0) + taxesPerSecond(state) * dt;
      const had = state.coins;
      let era = state.era;
      stepEconomy(state, dt);
      let income = Math.max(0, state.coins - had);
      let tapped = false;
      let was: Before | null = null;
      if (era !== state.era) onAge?.(state, state.era + 1, 'start');
      era = state.era;
      activeTime += dt;
      ctx.activeTime = activeTime;
      trackResearch(ctx.research, state, dt, wall(), activeTime);
      trackLandmarks(ctx.landmarks, state, dt, wall());
      trackThings(ctx.things, state, dt);
      actionCooldown = Math.max(0, actionCooldown - dt);
      lookCooldown = Math.max(0, lookCooldown - dt);

      happinessTracker.sample(state.happiness, state.housing > 0, dt);

      if (actionCooldown <= 1e-9 && lookCooldown <= 1e-9) {
        if (forgetChance > 0 && botRand(ctx) < forgetChance) {
          lookCooldown = session.lookIntervalSeconds;
        } else {
          ctx.sheetTap = false;
          if (onAge && hallReady(state)) onAge(state, state.era + 1, 'end');
          const look = before(state);
          const acted = takeOneAction(ctx);
          tapped = acted;
          if (acted) was = look;
          income += Math.max(0, state.coins - look.coins);
          if (acted) {
            actionCooldown = ctx.sheetTap ? minActionGap * SHEET_TAP : minActionGap;
            idleNoActionSeconds = 0;
          } else {
            lookCooldown = session.lookIntervalSeconds;
          }
        }
      }

      if (spec.kind === 'careless' && ctx.didChurn && spec.carelessMode === 'churn') {
        if (isDeadEndIgnoringWild(state, catalog, wildIds)) {
          endReason = 'dead_end';
          endDetail = `0 pop, 0 planted crops, ${state.coins} coins after churning decor (ignoring wild tree refunds)`;
          drainMarks(state, wall(), activeTime, seenLevels, levelTimes, cameUp, questTimes, ctx.trade);
          snapshots.push(recordSnapshot(state, wall(), activeTime));
          break;
        }
      }

      trackActs(acts, state, dt, income, was, era);
      trackAge(ages, state, dt, income, tapped, drainMarks(state, wall(), activeTime, seenLevels, levelTimes, cameUp, questTimes, ctx.trade));
      stallTracker.update(state, activeTime);
      const goalUp = currentQuest(state)?.quest.id;
      if (goalUp) goalStood[goalUp] = (goalStood[goalUp] ?? 0) + dt;
      if (state.era <= THANKS_LAST_ERA) rewardGap = Math.max(rewardGap, state.time - state.thanks.since);

      if (wall() + 1e-9 >= nextSnapshot) {
        snapshots.push(recordSnapshot(state, wall(), activeTime));
        while (nextSnapshot <= wall() + 1e-9) nextSnapshot += spec.snapshotEvery;
      }

      idleNoActionSeconds += dt;
      if (spec.kind === 'careless' && spec.carelessMode === 'decor' && idleNoActionSeconds > 120) {
        if (isDeadEndIgnoringWild(state, catalog, wildIds)) {
          endReason = 'dead_end';
          endDetail = `0 pop, 0 planted crops, ${state.coins} coins after spending on decor (ignoring wild tree refunds)`;
        } else {
          endReason = 'stalled_no_progress';
          endDetail = `No productive actions taken for 120s (coins=${state.coins}, pop=${state.population})`;
        }
        break;
      }
    }

    if (endReason !== 'horizon') break;

    if (!isContinuous) {
      // The village stands still while the game is closed: only the clock on the wall goes on.
      ctx.awaySeconds += session.awaySchedule[awayIdx % session.awaySchedule.length]!;
      awayIdx++;
    } else if (spec.casual) {
      // Between 30-minute sittings no time passes (#101), but the player picks up fresh.
      actionCooldown = 0;
      lookCooldown = 0;
    }
  }

  stallTracker.finish(state, activeTime);
  if (state.era === LAST_ERA) onAge?.(state, LAST_ERA + 1, 'end');
  if (snapshots[snapshots.length - 1]?.time !== wall()) {
    snapshots.push(recordSnapshot(state, wall(), activeTime));
  }
  if (endReason === 'horizon' && state.level >= MAX_LEVEL && state.quest >= QUESTS.length) {
    endReason = 'max_level_and_quests';
    endDetail = `Reached max level ${MAX_LEVEL} and completed all ${QUESTS.length} quests`;
  }

  ctx.trade.granted = state.stats.filled;
  ctx.trade.missed = ctx.wishes.size - state.stats.filled;
  ctx.trade.shipsMissed = Math.max(0, ctx.ships.size - ctx.trade.shipsHelped);

  const totalStallActiveSeconds = stallTracker.stalls.reduce((s, g) => s + g.activeDuration, 0);
  const totalStallWallSeconds = stallTracker.stalls.reduce((s, g) => s + g.wallDuration, 0);

  return {
    strategy: spec.id,
    seed,
    endReason,
    endDetail,
    wallTime: wall(),
    activeTime,
    finalLevel: state.level,
    finalXp: state.xp,
    finalCoins: Math.round(state.coins),
    finalFood: Math.round(state.food * 10) / 10,
    finalStorage: state.storage,
    finalGoods: state.wood + state.stone,
    finalGoodsCapacity: state.storage * 2,
    finalPopulation: state.population,
    finalHousing: state.housing,
    finalHappiness: Math.round(state.happiness * 10) / 10,
    happinessStats: happinessTracker.summary(state.happiness),
    finalQuest: state.quest,
    totalHarvested: state.stats.harvested,
    totalPlanted: state.stats.planted,
    totalBuilt: state.stats.built,
    totalRemoved: ctx.totalRemoved,
    wildCleared: ctx.wildCleared,
    sessions,
    totalActions: ctx.totalActions,
    awaySeconds: ctx.awaySeconds,
    totalCollected: state.stats.collected,
    totalUpgraded: state.stats.upgraded,
    totalUpgradesAll: ctx.totalUpgradesAll,
    levelTimes,
    questTimes,
    landTimes: ctx.landTimes,
    upgradeTimes: ctx.upgradeTimes,
    upgradeCounts: ctx.upgradeCounts,
    research: ctx.research,
    landmarks: ctx.landmarks,
    things: ctx.things,
    ages,
    acts,
    totalAutomated: state.automated,
    goalStalls: stallTracker.stalls,
    goalStood,
    rewardGap,
    totalStallActiveSeconds,
    totalStallWallSeconds,
    snapshots,
    buildingCounts: countBuildingsByKind(state, wildIds),
    cropPlantCounts: ctx.cropPlantCounts,
    trade: ctx.trade,
  };
}

/** Builds concrete, reproducible dead-end probes directly from real player actions. */
export function runDeadEndProbes(catalog: Catalog, seed: number): DeadEndProbe[] {
  const probes: DeadEndProbe[] = [];
  const makeProbe = (name: string, description: string, fn: (s: GameState, wildIds: Set<number>, steps: string[]) => void): DeadEndProbe => {
    const s = newGame(seed);
    const wildIds = initialWildIds(s);
    const steps: string[] = [];
    fn(s, wildIds, steps);
    recompute(s);
    const refunds = removableRefunds(s, wildIds);
    const pop = s.population;
    const fields = getFields(s);
    const planted = fields.filter((f) => f.crop !== null).length;
    const foodShare = pop > 0 ? Math.max(0, Math.min(1, s.food / (pop * 3))) : 0;
    const incomePerSec = pop > 0 ? pop * TAX_RATE * foodShare * (0.4 + 0.8 * s.happiness / 100) : 0;
    const coinsWithAllowance = ALLOWANCE_RATE > 0 ? Math.max(s.coins, ALLOWANCE_BELOW) : s.coins;
    const effectiveNoWild = coinsWithAllowance + refunds.playerRefund;
    const effectiveWithWild = effectiveNoWild + refunds.wildRefund;
    const canPlant = fields.length > 0 && coinsWithAllowance >= catalog.minCropCost;
    const deadNoWild = incomePerSec <= 0 && planted === 0 && !canPlant && effectiveNoWild < catalog.minFieldAndCropCost;
    const deadWithWild = incomePerSec <= 0 && planted === 0 && !canPlant && effectiveWithWild < catalog.minFieldAndCropCost;
    return {
      name,
      description,
      steps,
      coins: s.coins,
      food: Math.round(s.food * 10) / 10,
      population: pop,
      plantedCrops: planted,
      removablePlayerRefund: refunds.playerRefund,
      wildRemovableCount: refunds.wildCount,
      wildRemovableRefund: refunds.wildRefund,
      minFieldAndCropCost: catalog.minFieldAndCropCost,
      minCropCost: catalog.minCropCost,
      deadEndIgnoringWild: deadNoWild,
      deadEndWithWild: deadWithWild,
      incomePerSec,
    };
  };

  probes.push(makeProbe(
    'churn_cheapest_item',
    'Repeatedly buy and remove the cheapest buildable until coins drop below its cost.',
    (s, _wildIds, steps) => {
      const cheap = catalog.nonProductive[0] ?? BUILDINGS.road;
      let cycles = 0;
      while (s.coins >= cheap.cost) {
        const b = tryBuild(s, cheap.kind);
        if (!b) break;
        removeBuilding(s, b.id);
        cycles++;
      }
      steps.push(`Buy and remove ${cheap.kind} ${cycles} times.`);
    },
  ));

  probes.push(makeProbe(
    'homes_no_water_no_field',
    'Spend all coins on homes and cheapest filler with no well or field.',
    (s, _wildIds, steps) => {
      const home = catalog.homes[0] ?? BUILDINGS.cottage;
      const cheap = catalog.nonProductive[0] ?? BUILDINGS.road;
      let homes = 0;
      while (s.coins >= home.cost) {
        if (!tryBuild(s, home.kind)) break;
        homes++;
      }
      let fillers = 0;
      while (s.coins >= cheap.cost) {
        if (!tryBuild(s, cheap.kind)) break;
        fillers++;
      }
      for (let i = 0; i < 120; i++) stepEconomy(s, 1);
      steps.push(`Build ${homes} ${home.kind}, then ${fillers} ${cheap.kind}, wait 120s.`);
    },
  ));

  probes.push(makeProbe(
    'starvation_no_services',
    'Build 1 home, drain coins, deplete food to 0, wait 300s.',
    (s, _wildIds, steps) => {
      const home = catalog.homes[0] ?? BUILDINGS.cottage;
      const cheap = catalog.nonProductive[0] ?? BUILDINGS.road;
      const c = tryBuild(s, home.kind);
      while (s.coins >= cheap.cost) {
        const r = tryBuild(s, cheap.kind);
        if (!r) break;
        removeBuilding(s, r.id);
      }
      s.food = 0;
      if (c) c.residents = 0;
      for (let i = 0; i < 300; i++) stepEconomy(s, 1);
      steps.push(`Build 1 ${home.kind}, drain coins, deplete food to 0, wait 300s (eat rate 1/${EAT_SECONDS}s).`);
    },
  ));

  probes.push(makeProbe(
    'empty_field_zero_coins',
    'Place 1 field, drain remaining coins to 0 via buy/remove.',
    (s, _wildIds, steps) => {
      const field = catalog.fields[0] ?? BUILDINGS.field;
      const cheap = catalog.nonProductive[0] ?? BUILDINGS.road;
      tryBuild(s, field.kind);
      while (s.coins >= cheap.cost) {
        const r = tryBuild(s, cheap.kind);
        if (!r) break;
        removeBuilding(s, r.id);
      }
      steps.push(`Build 1 ${field.kind}, drain coins via ${cheap.kind} churn.`);
    },
  ));

  return probes;
}

/**
 * Default player suite covering distinct sensible human styles (attentive, farmer,
 * builder, trader), a greedy baseline, and a casual style (30-minute sittings,
 * slow pace, occasional forgotten checks, with no time passing between sittings).
 */
export function defaultStrategies(
  activeHours: number,
  _awayHours: number,
  apm: number,
  stallMinutes = 10,
): StrategySpec[] {
  const activeHorizon = activeHours * 3600;
  const stallSeconds = stallMinutes * 60;
  const casualApm = Math.max(6, Math.round(apm * 0.35));
  const snapActive = Math.max(180, Math.round(activeHorizon / 24));

  return [
    {
      id: 'attentive',
      description: 'Balanced human: quests, services, varied decor, upgrades across tiers, orders, merchant, land.',
      sensible: true,
      kind: 'attentive',
      maxHomes: 12,
      targetFieldsMin: 4,
      targetFieldsMax: 16,
      decorVariety: 0.6,
      cropMode: 'surplus',
      stallSeconds,
      session: {
        activeSeconds: activeHorizon,
        awaySchedule: [],
        horizonSeconds: activeHorizon,
        actionsPerMinute: apm,
        lookIntervalSeconds: 5,
      },
      snapshotEvery: snapActive,
    },
    {
      id: 'farmer',
      description: 'Farm-first human: heavy fields (up to 24), all animal pens, windmills, barns, farm upgrades, modest homestead.',
      sensible: true,
      kind: 'farmer',
      maxHomes: 6,
      targetFieldsMin: 8,
      targetFieldsMax: 24,
      decorVariety: 0.3,
      cropMode: 'surplus',
      landTightShare: 0.2,
      landSpareMultiple: 2.4,
      stallSeconds,
      session: {
        activeSeconds: activeHorizon,
        awaySchedule: [],
        horizonSeconds: activeHorizon,
        actionsPerMinute: apm,
        lookIntervalSeconds: 4,
      },
      snapshotEvery: snapActive,
    },
    {
      id: 'builder',
      description: 'Builder/decorator: expands homes, upgrades every building tier, places varied props, landmarks & waterfront pieces.',
      sensible: true,
      kind: 'builder',
      maxHomes: 16,
      targetFieldsMin: 4,
      targetFieldsMax: 12,
      preferWorkplaces: true,
      decorVariety: 1.4,
      proactiveDecor: true,
      landTightShare: 0.28,
      landSpareMultiple: 1.5,
      cropMode: 'balanced',
      stallSeconds,
      session: {
        activeSeconds: activeHorizon,
        awaySchedule: [],
        horizonSeconds: activeHorizon,
        actionsPerMinute: apm,
        lookIntervalSeconds: 5,
      },
      snapshotEvery: snapActive,
    },
    {
      id: 'trader',
      description: 'Trader: big storehouse, all pens, plants for orders & merchant wants, cycles stale orders, buys profitable bundles.',
      sensible: true,
      kind: 'trader',
      maxHomes: 10,
      targetFieldsMin: 6,
      targetFieldsMax: 18,
      decorVariety: 0.5,
      sellWhenFull: 0.65,
      wantGoodsCapacity: 240,
      cropMode: 'surplus',
      stallSeconds,
      session: {
        activeSeconds: activeHorizon,
        awaySchedule: [],
        horizonSeconds: activeHorizon,
        actionsPerMinute: apm,
        lookIntervalSeconds: 4,
      },
      snapshotEvery: snapActive,
    },
    {
      id: 'greedy',
      description: 'Diagnostic contrast: rushes homes and fields while ignoring water, market, beauty and upgrades.',
      sensible: false,
      kind: 'greedy',
      cropMode: 'surplus',
      stallSeconds,
      session: {
        activeSeconds: activeHorizon,
        awaySchedule: [],
        horizonSeconds: activeHorizon,
        actionsPerMinute: apm,
        lookIntervalSeconds: 5,
      },
      snapshotEvery: snapActive,
    },
    {
      id: 'casual_30m',
      description: 'Casual player: 30 min sittings at slow pace, occasionally forgets a check, no time passing between sittings.',
      sensible: true,
      casual: true,
      forgetChance: 0.3,
      kind: 'attentive',
      maxHomes: 12,
      decorVariety: 0.6,
      cropMode: 'balanced',
      stallSeconds,
      session: {
        activeSeconds: 30 * 60,
        awaySchedule: [],
        horizonSeconds: activeHorizon,
        actionsPerMinute: casualApm,
        lookIntervalSeconds: 20,
      },
      snapshotEvery: snapActive,
    },
  ];
}

/**
 * Apples-to-apples crop comparison starting from a standardized farm at max level.
 */
export function runCropComparison(
  catalog: Catalog,
  seed: number,
  apm: number,
): CropBenchmarkRow[] {
  const results: CropBenchmarkRow[] = [];
  const casualApm = Math.max(6, Math.round(apm * 0.35));

  for (const crop of catalog.crops) {
    for (const mode of ['active_30m', 'casual_30m_x4'] as const) {
      const s = newGame(seed);
      s.level = MAX_LEVEL;
      s.coins = 500;
      s.food = s.storage;
      const startCoins = s.coins;
      const startFood = s.food;
      const startXp = s.xp;
      for (let i = 0; i < 4; i++) {
        const b = tryBuild(s, 'field');
        if (b) {
          s.coins += BUILDINGS.field.cost;
          s.xp -= BUILDINGS.field.xp;
        }
      }
      s.quest = QUESTS.length;
      const spec: StrategySpec = {
        id: `bench_${crop.kind}_${mode}`,
        description: `Crop benchmark for ${crop.kind} (${mode})`,
        kind: 'farmer',
        casual: mode === 'casual_30m_x4',
        forgetChance: mode === 'casual_30m_x4' ? 0.3 : 0,
        maxHomes: 0,
        fixedFields: true,
        cropMode: 'coins',
        forcedCrop: crop.kind,
        session: mode === 'active_30m'
          ? { activeSeconds: 30 * 60, awaySchedule: [], horizonSeconds: 30 * 60, actionsPerMinute: apm, lookIntervalSeconds: 5 }
          : { activeSeconds: 30 * 60, awaySchedule: [], horizonSeconds: 30 * 60, actionsPerMinute: casualApm, lookIntervalSeconds: 20 },
        snapshotEvery: 3600,
      };
      const run = runStrategy(spec, catalog, seed, s);
      results.push({
        crop: crop.kind,
        mode,
        coinsDelta: Math.round(run.finalCoins - startCoins),
        foodDelta: Math.round(run.finalFood - startFood),
        xpDelta: Math.round(run.finalXp - startXp),
        harvested: run.totalHarvested,
      });
    }
  }
  return results;
}

export { type Building };
