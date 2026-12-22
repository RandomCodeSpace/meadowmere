import {
  ALLOWANCE_BELOW, ALLOWANCE_RATE, BUILDINGS, CROPS, EAT_SECONDS, ERAS, GOODS, MAX_HARVEST_BONUS,
  MAP_H, MAP_W, MAX_LEVEL, MAX_OFFLINE_SECONDS, MOVE_IN_HAPPINESS, PERK_ORDER, PERKS, PLOT_COUNT, SURPLUS_PRICE, TAX_RATE, TICK, isKind,
  type BuildingDef, type BuildingKind, type CropDef, type CropKind, type GoodKind, type PerkKind, type Region,
} from '../../src/sim/defs';
import { digCanalsOffline } from '../../src/sim/citizens';
import { assignCrop, buyPerk, perkError, perkFamily } from '../../src/sim/perks';
import { QUESTS, currentQuest, isEraGoal } from '../../src/sim/quests';
import { activeFish, catchFish, collectBatch, fishingSpot, type Fish } from '../../src/sim/water';
import { cropSeason } from '../../src/sim/seasons';
import { seasonAt } from '../../src/sim/weather';
import { doorstep, fastForward, recompute, stepEconomy } from '../../src/sim/sim';
import { LAST_ERA, eraNeeds, populationCap, regionEra } from '../../src/sim/eras';
import {
  ROAD_Y, buyPlot, centreOf, cropStage, filledCanalCount, goodsStored, harvestCrop, isIrrigated, landError, landLevel, landPrice, markCanal, newGame, onWildLand, plotOfTile,
  plotPrice, plotRect, ringPlotsBought, ringPriceFor,
  regionAt,
  placeBuilding, placementError, plantCrop, plotsBought, plotsOwned, produceReady, removeBuilding, sellGoods,
  townHall, upgradeBuilding, upgradeError, upgradePrice,
  type Building, type GameState,
} from '../../src/sim/state';
import {
  buyError, buyFromMerchant, canFill, caravanHere, discardOrder, fillOrder, merchantHere, merchantOffer, sellToMerchant,
} from '../../src/sim/trade';
import {
  goodCostsOf, hasGoodCosts, neededRecipeCrops, neededUpstreamProducer, pickBestCrop, produceInputsOf, unlockedBuildings,
  type Catalog, type CropSelectMode,
} from './catalog';
import {
  centroid, choosePlotToBuy, clearOwnedWildNear, countBaseKind, countPlayerBaseKind, countPlayerKind,
  findBestBeautyPlacement, findCanalSpot, findPlacement, findUnhappyHomes, findWaterPlacement, freeOwnedTileShare,
  getFields, getHomes, getPens, getUpgradables, initialWildIds, layoutKey, outOfRoom, ownsWater,
  removableRefunds, removeWildBuilding, tryBuild, tryBuildHome,
} from './planner';
import type {
  CropBenchmarkRow, DeadEndProbe, EndReason, GoalStall, HappinessStats, LandMark, LevelMark, QuestMark,
  PerkMark, RunSummary, SessionConfig, Snapshot, UpgradeMark,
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
  offlineCropMode?: CropSelectMode;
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
  /** Uses the storehouse, the order board and the merchant (default true). */
  trade?: boolean;
  /** Buys perks and gives fields a crop to keep (default true). */
  perks?: boolean;
  /** Seconds before discarding an unfilled order not waiting on growing crops. */
  orderPatienceSeconds?: number;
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
  ordersFilled: number;
  ordersDiscarded: number;
  orderCoins: number;
  soldCoins: number;
  merchantSoldCoins: number;
  merchantBoughtCoins: number;
  merchantTrades: number;
  caravansFilled: number;
  caravanCoins: number;
}

interface BeautyCache {
  key: string;
  spots: Map<BuildingKind, { x: number; y: number; effectiveBeauty: number; covered: number } | null>;
}

interface ActionCtx {
  state: GameState;
  catalog: Catalog;
  spec: StrategySpec;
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
  beforeOffline: boolean;
  landTimes: LandMark[];
  activeTime: number;
  orderSeen: Map<number, number>;
  trade: TradeTotals;
  sessionLeft: number;
  nextAwaySeconds: number;
  sheetTap: boolean;
  beautyCache: BeautyCache;
  perkTimes: PerkMark[];
}

/** A tap in an open sheet takes this share of the time of an action on the map. */
const SHEET_TAP = 1 / 3;
const DEFAULT_ORDER_PATIENCE = 18 * 60;
const DEFAULT_SELL_WHEN_FULL = 0.7;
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
      this.questIndex = state.quest;
      return;
    }

    const qIdx = state.quest;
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

/** Units of each good requested by all orders currently on the board. */
export function orderDemand(state: GameState): Map<GoodKind, number> {
  const demand = new Map<GoodKind, number>();
  for (const slot of state.orders) {
    if (!slot.order) continue;
    for (const item of slot.order.items) demand.set(item.good, (demand.get(item.good) ?? 0) + item.count);
  }
  // A caravan waiting at the stop: what it asks for is kept too.
  if (caravanHere(state)) {
    for (const item of state.caravan.order!.items) demand.set(item.good, (demand.get(item.good) ?? 0) + item.count);
  }
  return demand;
}

/** Units of each good the orders on the board still need beyond what is stored. */
export function orderShortfall(state: GameState): Map<GoodKind, number> {
  const short = orderDemand(state);
  for (const [good, need] of short) short.set(good, need - state.goods[good]);
  return short;
}

/** True if every missing good in `order` is a crop already growing on at least one field. */
function orderWaitingOnCrop(state: GameState, order: { items: Array<{ good: GoodKind; count: number }> }): boolean {
  let missingAny = false;
  const fields = getFields(state);
  for (const item of order.items) {
    if (state.goods[item.good] >= item.count) continue;
    missingAny = true;
    const growing = fields.some((f) => f.crop?.kind === item.good);
    if (!growing) return false;
  }
  return missingAny;
}

/**
 * Picks the best crop to plant considering:
 * 1. Travelling merchant's wanted crop (2.5× base price!) when it can ripen before he leaves.
 * 2. Active order board shortfalls (including for casual players when the crop ripens during the away gap).
 * 3. Fallback to `pickBestCrop` using the strategy's crop mode.
 */
export function pickCropToPlant(
  state: GameState,
  catalog: Catalog,
  opts: {
    mode: CropSelectMode;
    forcedCrop?: CropKind;
    preferOrders?: boolean;
    preferMerchant?: boolean;
    /** Max grow time acceptable for order/merchant planting (Infinity in continuous active play). */
    maxOrderGrowTime?: number;
  },
): CropDef | null {
  if (opts.forcedCrop) {
    return pickBestCrop(catalog, state.level, state.coins, opts.mode, opts.forcedCrop);
  }
  const season = seasonAt(state);

  const fields = getFields(state);

  // 0. A goal of harvesting in season: sow what thrives now until enough fields grow to finish it.
  const cq = currentQuest(state);
  const goal = cq?.quest.id ?? '';
  if (goal.startsWith('harvest_season') && cq) {
    const growingInSeason = fields.filter((f) => f.crop && cropSeason(f.crop.kind, season) === 'best').length;
    if (growingInSeason < Math.max(1, cq.target - cq.current)) {
      const inSeason = pickBestCrop(catalog, state.level, state.coins, opts.mode, undefined, season, true);
      if (inSeason) return inSeason;
    }
  }

  // 1. If the travelling merchant is here and wants a crop we can grow before he leaves, plant it (2.5x value).
  if (opts.preferMerchant !== false && merchantHere(state) && state.merchant.want && state.merchant.wantLeft > 0) {
    const want = state.merchant.want;
    const cropDef = (CROPS as Partial<Record<GoodKind, CropDef>>)[want];
    if (cropDef && state.level >= cropDef.level && state.coins >= cropDef.cost) {
      const timeLeft = state.merchant.leavesAt - state.time;
      const growingUnits = fields.reduce((acc, f) => acc + (f.crop?.kind === cropDef.kind ? cropDef.goods : 0), 0);
      const stillNeeded = state.merchant.wantLeft - (state.goods[cropDef.kind] + growingUnits);
      if (stillNeeded > 0 && cropDef.growTime + 20 <= timeLeft) {
        return cropDef;
      }
    }
  }

  // 2. Plant crops needed by open orders, weighted toward orders closest to completion and highest value/sec.
  if (opts.preferOrders !== false) {
    const maxGrow = opts.maxOrderGrowTime ?? Infinity;
    const short = orderShortfall(state);
    for (const f of fields) {
      if (f.crop) short.set(f.crop.kind, (short.get(f.crop.kind) ?? 0) - CROPS[f.crop.kind].goods);
    }

    // Score each order (including a waiting caravan) by how close to complete it is.
    const cropUrgency = new Map<CropKind, number>();
    const activeOrders: Array<{ order: NonNullable<GameState['orders'][number]['order']>; weight: number }> = [];
    if (caravanHere(state) && state.caravan.order) {
      activeOrders.push({ order: state.caravan.order, weight: 2.5 });
    }
    for (const slot of state.orders) {
      if (slot.order) activeOrders.push({ order: slot.order, weight: 1 });
    }
    for (const { order, weight } of activeOrders) {
      if (canFill(state, order)) continue;
      let missingUnits = 0;
      let totalUnits = 0;
      for (const item of order.items) {
        totalUnits += item.count;
        missingUnits += Math.max(0, item.count - state.goods[item.good]);
      }
      const completionBoost = (1 + (totalUnits - missingUnits) / Math.max(1, totalUnits)) * weight;
      for (const item of order.items) {
        const crop = (CROPS as Partial<Record<GoodKind, CropDef>>)[item.good];
        if (!crop) continue;
        const need = short.get(crop.kind) ?? 0;
        if (need <= 0 || state.level < crop.level || state.coins < crop.cost) continue;
        if (crop.growTime > maxGrow) continue;
        const valueRate = (Math.min(need, crop.goods) * crop.price * 1.8) / crop.growTime;
        const score = valueRate * completionBoost;
        if (score > (cropUrgency.get(crop.kind) ?? 0)) cropUrgency.set(crop.kind, score);
      }
    }

    let best: CropDef | null = null;
    let bestScore = 0;
    for (const [kind, score] of cropUrgency) {
      if (score > bestScore) {
        bestScore = score;
        best = CROPS[kind];
      }
    }
    if (best) return best;
  }

  // 3. Grow crops needed as inputs by any owned recipe building (derived from defs.ts).
  const maxGrow = opts.maxOrderGrowTime ?? Infinity;
  const recipeCrops = neededRecipeCrops(state, catalog);
  for (const f of fields) {
    if (f.crop && recipeCrops.has(f.crop.kind)) {
      recipeCrops.set(f.crop.kind, recipeCrops.get(f.crop.kind)! - CROPS[f.crop.kind].goods);
    }
  }
  let bestRecipeCrop: CropDef | null = null;
  let bestNeed = 0;
  for (const [kind, need] of recipeCrops) {
    const crop = CROPS[kind];
    if (need <= 0 || state.level < crop.level || state.coins < crop.cost || crop.growTime > maxGrow) continue;
    if (need > bestNeed) {
      bestNeed = need;
      bestRecipeCrop = crop;
    }
  }
  if (bestRecipeCrop) return bestRecipeCrop;

  return pickBestCrop(catalog, state.level, state.coins, opts.mode, undefined, season);
}

/**
 * Goods kept back for the active goal (era hall, era buildings, goal building,
 * or goal perk), derived purely from `defs.ts` without naming any good.
 */
export function materialReserve(state: GameState): Partial<Record<GoodKind, number>> {
  const keep: Partial<Record<GoodKind, number>> = {};
  const addMax = (costs: Partial<Record<GoodKind, number>>): void => {
    for (const [good, need] of Object.entries(costs)) {
      const k = good as GoodKind;
      if ((need ?? 0) > (keep[k] ?? 0)) keep[k] = need!;
    }
  };
  const cq = currentQuest(state);
  if (cq?.quest.building) addMax(goodCostsOf(BUILDINGS[cq.quest.building]));
  if (cq?.quest.perk) addMax(goodCostsOf(PERKS[cq.quest.perk]));
  if (isEraGoal(state)) {
    const hall = townHall(state);
    const next = hall ? BUILDINGS[hall.kind].upgradeTo : undefined;
    if (next) addMax(goodCostsOf(BUILDINGS[next]));
    for (const need of eraNeeds(state, state.era + 1)) {
      if (need.kind === 'building' && !need.met && need.building) {
        addMax(goodCostsOf(BUILDINGS[need.building]));
      }
    }
  }
  return keep;
}

/** True when filling `order` would leave less of any reserved good than the active goal needs. */
function eatsReservedGoods(state: GameState, order: { items: Array<{ good: GoodKind; count: number }> }): boolean {
  const keep = materialReserve(state);
  for (const item of order.items) {
    const need = keep[item.good] ?? 0;
    if (need > 0 && state.goods[item.good] - item.count < need) return true;
  }
  return false;
}

/** True when filling an ordinary order would take goods needed by a waiting caravan. */
function eatsCaravanGoods(state: GameState, order: { items: Array<{ good: GoodKind; count: number }> }): boolean {
  const caravan = state.caravan.order;
  if (!caravan || !caravanHere(state)) return false;
  for (const item of order.items) {
    const need = caravan.items.find((c) => c.good === item.good)?.count ?? 0;
    if (need > 0 && state.goods[item.good] - item.count < need) return true;
  }
  return false;
}

/** True when the village owns a building whose recipe consumes `good`. */
function ownsRecipeUsing(state: GameState, good: GoodKind): boolean {
  return state.buildings.some(
    (b) => b.id >= state.wildBelow && !onWildLand(state, b) && produceInputsOf(BUILDINGS[b.kind]).some((i) => i.good === good),
  );
}

/**
 * Sells spare goods not needed by active orders, recipes, building costs, or the current merchant.
 * Returns coins earned from selling one kind, or 0 if nothing sold.
 */
function sellOneSpareGood(state: GameState, catalog: Catalog, fullShare: number): number {
  const demand = orderDemand(state);
  const goalKeep = materialReserve(state);
  // Sell lowest-price spare goods first so higher-value goods stay for future orders.
  const ordered = [...GOODS].sort((a, b) => a.price - b.price);
  for (const g of ordered) {
    if (merchantHere(state) && state.merchant.want === g.kind && state.merchant.wantLeft > 0) continue;
    // Building materials and active recipe inputs are kept back rather than sold at base price.
    const keep = Math.max(
      goalKeep[g.kind] ?? 0,
      catalog.materialMaxCost[g.kind] ?? 0,
      ownsRecipeUsing(state, g.kind) ? (catalog.recipeInputKeep[g.kind] ?? 0) : 0,
    );
    if (state.goods[g.kind] < state.goodsCapacity * fullShare) continue;
    const spare = state.goods[g.kind] - (demand.get(g.kind) ?? 0) - keep;
    if (spare <= 0) continue;
    const coins = sellGoods(state, g.kind, spare);
    if (coins > 0) return coins;
  }
  return 0;
}

/**
 * Executes one sensible trading action (fill order, sell to merchant, buy profitable
 * merchant bundle, discard stale order,
 * or sell surplus goods).
 */
export function pickTradeAction(ctx: ActionCtx, late: boolean): boolean {
  const { state, trade, spec } = ctx;
  const sellThreshold = spec.sellWhenFull ?? DEFAULT_SELL_WHEN_FULL;
  const patience = spec.orderPatienceSeconds ?? DEFAULT_ORDER_PATIENCE;

  if (late) return tidyGoods(ctx, 0, patience);

  // 0. A caravan's big order first: it leaves after a while.
  const caravan = state.caravan.order;
  if (caravan && caravanHere(state) && canFill(state, caravan) && !eatsReservedGoods(state, caravan) && fillOrder(state, caravan.id)) {
    trade.caravansFilled++;
    trade.caravanCoins += caravan.coins;
    ctx.totalActions++;
    ctx.sheetTap = true;
    return true;
  }

  // 1. Fill highest-paying fillable order (without taking goods from a waiting caravan or reserved goal materials).
  let bestFill: { id: number; coins: number } | null = null;
  for (const slot of state.orders) {
    const order = slot.order;
    if (!order) continue;
    if (!ctx.orderSeen.has(order.id)) ctx.orderSeen.set(order.id, ctx.activeTime);
    if (canFill(state, order) && !eatsReservedGoods(state, order) && !eatsCaravanGoods(state, order) && (!bestFill || order.coins > bestFill.coins)) {
      bestFill = { id: order.id, coins: order.coins };
    }
  }
  if (bestFill && fillOrder(state, bestFill.id)) {
    trade.ordersFilled++;
    trade.orderCoins += bestFill.coins;
    ctx.totalActions++;
    ctx.sheetTap = true;
    return true;
  }

  // 2. Trade with the travelling merchant whenever he is parked.
  if (merchantHere(state)) {
    const m = state.merchant;
    const caravanNeed = caravanHere(state) && state.caravan.order && m.want
      ? (state.caravan.order.items.find((c) => c.good === m.want)?.count ?? 0)
      : 0;
    const sellable = m.want ? Math.max(0, state.goods[m.want] - caravanNeed) : 0;
    if (m.want && m.wantLeft > 0 && sellable > 0) {
      const coins = sellToMerchant(state, sellable);
      if (coins > 0) {
        trade.merchantSoldCoins += coins;
        trade.merchantTrades++;
        ctx.totalActions++;
        ctx.sheetTap = true;
        return true;
      }
    }

    const offer = merchantOffer(state);
    const order = offer && state.orders.find((slot) => slot.order?.id === offer.orderId)?.order;
    const merchantQuestActive = currentQuest(state)?.quest.id === 'merchant';
    const profitable = offer && order && (order.coins > offer.price || (merchantQuestActive && order.coins + 300 > offer.price));
    if (offer && order && profitable && state.coins >= offer.price + 20) {
      if (buyError(state, offer.orderId) === null) {
        const paid = buyFromMerchant(state, offer.orderId);
        if (paid !== null) {
          trade.merchantBoughtCoins += paid;
          trade.merchantTrades++;
          ctx.totalActions++;
          ctx.sheetTap = true;
          return true;
        }
      }
    }
  }

  return tidyGoods(ctx, sellThreshold, patience);
}

function tidyGoods(ctx: ActionCtx, fullShare: number, patience: number): boolean {
  const { state, trade } = ctx;
  for (const slot of state.orders) {
    const order = slot.order;
    if (!order || canFill(state, order)) continue;
    if (orderWaitingOnCrop(state, order)) continue;
    const age = ctx.activeTime - (ctx.orderSeen.get(order.id) ?? ctx.activeTime);
    if (age > patience && discardOrder(state, order.id)) {
      trade.ordersDiscarded++;
      ctx.totalActions++;
      ctx.sheetTap = true;
      return true;
    }
  }

  if (ctx.beforeOffline || GOODS.some(g => state.goods[g.kind] >= state.goodsCapacity * fullShare)) {
    const coins = sellOneSpareGood(state, ctx.catalog, ctx.beforeOffline ? 0 : fullShare);
    if (coins > 0) {
      trade.soldCoins += coins;
      ctx.totalActions++;
      ctx.sheetTap = true;
      return true;
    }
  }
  return false;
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
    wantMoreGoodsStorage: boolean;
    wantMoreJobs: boolean;
    upgradeQuestActive: boolean;
    allowPrestige: boolean;
  },
): UpgradeCandidate | null {
  const { weights, reserve, unhappy } = opts;
  const spendable = state.coins - reserve;
  if (spendable <= 0) return null;

  let best: UpgradeCandidate | null = null;

  const keepGoods = materialReserve(state);
  for (const b of getUpgradables(state)) {
    if (upgradeError(state, b) !== null) continue;
    const def = BUILDINGS[b.kind];
    const to = def.upgradeTo!;
    const next = BUILDINGS[to];
    // Materials saved for the next era or goal building are not spent on unrelated upgrades.
    if (!isKind(to, 'townhall')) {
      let eats = false;
      for (const [good, cost] of Object.entries(goodCostsOf(next))) {
        const keep = keepGoods[good as GoodKind] ?? 0;
        if (keep > 0 && state.goods[good as GoodKind] - (cost ?? 0) < keep) {
          eats = true;
          break;
        }
      }
      if (eats) continue;
    }
    const price = upgradePrice(b.kind)!;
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
      const curRate = (def.produce.goods * def.produce.price + def.produce.food * SURPLUS_PRICE) / def.produce.seconds;
      const nextRate = (next.produce.goods * next.produce.price + next.produce.food * SURPLUS_PRICE) / next.produce.seconds;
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
    const addGoods = (next.goodsStorage ?? 0) - (def.goodsStorage ?? 0);
    if (addStorage > 0 && opts.wantMoreStorage) {
      utility += (addStorage / price) * 140 * weights.storage;
      reason = 'storage';
    }
    if (addGoods > 0 && opts.wantMoreGoodsStorage) {
      utility += (addGoods / price) * 600 * weights.goodsStorage;
      reason = 'goods_storage';
    }
    if ((addStorage > 0 || addGoods > 0) && opts.allowPrestige && spendable >= price * weights.prestigeBuffer) {
      utility += ((addStorage * 0.25 + addGoods) / price) * 250 * Math.max(weights.storage, weights.goodsStorage);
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
    const addBonus = (next.harvestBonus ?? 0) - (def.harvestBonus ?? 0);
    if (addBonus > 0 && state.harvestBonus < MAX_HARVEST_BONUS) {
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
      if (countPlayerKind(state, wd.kind) === 0 && wd.cost <= spendable) {
        const spot = findWaterPlacement(state, wd.kind, anchor);
        if (spot) return { def: wd, x: spot.x, y: spot.y };
      }
    }
  }

  // 2. Build one of each unlocked decor landmark and prop (prioritizing unbuilt high-XP landmarks, then unbuilt props).
  const unbuiltLandmarks = unlockedBuildings(catalog.decorLandmarks, state.level, state.era)
    .filter((d) => countPlayerKind(state, d.kind) === 0 && d.cost <= spendable)
    .sort((a, b) => b.xp / Math.max(1, b.cost) - a.xp / Math.max(1, a.cost));
  for (const lm of unbuiltLandmarks) {
    const spot = tryFindLandSpot(state, lm.kind, anchor);
    if (spot) return { def: lm, x: spot.x, y: spot.y };
  }

  const unbuiltProps = unlockedBuildings(catalog.decorProps, state.level, state.era)
    .filter((d) => countPlayerKind(state, d.kind) === 0 && d.cost <= spendable)
    .sort((a, b) => b.level - a.level || b.beauty! / b.cost - a.beauty! / a.cost);
  for (const prop of unbuiltProps) {
    const spot = tryFindLandSpot(state, prop.kind, anchor);
    if (spot) return { def: prop, x: spot.x, y: spot.y };
  }

  return null;
}

function tryFindLandSpot(state: GameState, kind: BuildingKind, anchor: { x: number; y: number }): { x: number; y: number } | null {
  const def = BUILDINGS[kind];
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
      wallTime: ctx.state.time,
      activeTime: ctx.activeTime,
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
  const casual = spec.session.awaySchedule.length > 0;
  if (casual && !goal) return false;
  const plot = plotTowards(state, region);
  if (plot < 0 || landError(state, plot) !== null) return false;
  const price = plotPrice(state, plot);
  if (state.coins - reserve < price * (goal ? 1 : 2) || buyPlot(state, plot) === null) return false;
  ctx.landTimes.push({
    bought: plotsBought(state), price, level: state.level, reason: 'region', wallTime: state.time, activeTime: ctx.activeTime,
  });
  ctx.totalActions++;
  return true;
}

function tryBuyLand(ctx: ActionCtx, reserve: number): boolean {
  const { state, spec } = ctx;
  if (tryBuyTowardsRegion(ctx, reserve)) return true;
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
    wallTime: state.time,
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
  for (const b of getPens(ctx.state)) {
    if (ctx.wildIds.has(b.id) !== wild) continue;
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
  if (id !== 'fish1' && id !== 'fishbook4' && id !== 'lanterns') return false;
  if (!state.buildings.some((b) => BUILDINGS[b.kind].fishing && !onWildLand(state, b))) {
    if (state.coins < BUILDINGS.jetty.cost || state.level < BUILDINGS.jetty.level) return false;
    if (!tryBuild(state, 'jetty')) return false;
    ctx.totalActions++;
    return true;
  }
  if (id === 'lanterns') return false;
  const n = activeFish(state, fishSeen);
  for (let i = 0; i < n; i++) {
    const f = fishSeen[i]!;
    if (fishingSpot(state, f.x, f.y) && catchFish(state, f.place)) {
      ctx.totalActions++;
      return true;
    }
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
  const isCasual = spec.session.awaySchedule.length > 0;
  const mode = ctx.beforeOffline && spec.offlineCropMode ? spec.offlineCropMode : spec.cropMode;
  const maxOrderGrowTime = !isCasual
    ? Infinity
    : ctx.beforeOffline
      ? Math.max(ctx.nextAwaySeconds, 120)
      : Math.max(ctx.sessionLeft, 60);

  const crop = pickCropToPlant(state, catalog, {
    mode,
    forcedCrop: spec.forcedCrop,
    preferOrders: spec.trade !== false,
    preferMerchant: spec.trade !== false,
    maxOrderGrowTime,
  });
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
 * Buildings of the village (on its own land) each perk would work on: worth
 * buying once there are enough of them. The market cart counts everything.
 */
export function perkWorth(state: GameState, perk: PerkKind): number {
  let n = 0;
  for (const b of state.producers) {
    const family = perkFamily(b.kind);
    if (family && PERKS[perk].families.includes(family) && b.id >= state.wildBelow && !onWildLand(state, b)) n++;
  }
  return n;
}

/** How many buildings of its families make a perk worth its price, for a player who is not asked to buy it by a goal. */
const PERK_WORTH: Record<PerkKind, number> = { replant: 4, harvest: 4, herd: 2, haul: 2, soil: 6, fodder: 3, tools: 3, cart: 8 };

/**
 * Perks: buys one the goal asks for as soon as it can, any other once the
 * village has enough buildings for it and coins to spare; then gives fields a
 * crop to keep. A casual player gives every field one, an active player half
 * (the rest stay free for what the orders ask).
 */
function perkAction(ctx: ActionCtx, reserve: number): boolean {
  const { state, spec, catalog } = ctx;
  if (spec.perks === false) return false;
  const goalPerk = currentQuest(state)?.quest.perk;
  for (const perk of PERK_ORDER) {
    if (perkError(state, perk)) continue;
    const def = PERKS[perk];
    const forGoal = perk === goalPerk;
    if (!forGoal && (perkWorth(state, perk) < PERK_WORTH[perk] || state.coins < def.cost * 1.5 + reserve)) continue;
    if (!buyPerk(state, perk)) continue;
    ctx.perkTimes.push({ perk, wallTime: state.time, activeTime: ctx.activeTime });
    ctx.totalActions++;
    return true;
  }
  if (!state.perks.has('replant')) return false;
  const isCasual = spec.session.awaySchedule.length > 0;
  const fields = getFields(state).filter((f) => !onWildLand(state, f));
  const kept = fields.filter((f) => f.assign).length;
  if (kept >= (isCasual || goalPerk === 'replant' && kept === 0 ? fields.length : Math.ceil(fields.length / 2))) return false;
  const mode = isCasual && !state.perks.has('harvest') && spec.offlineCropMode ? spec.offlineCropMode : spec.cropMode;
  const crop = pickCropToPlant(state, catalog, { mode, preferOrders: false, preferMerchant: false, maxOrderGrowTime: Infinity });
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

/**
 * When `def` cannot yet be built or upgraded because it lacks a good cost,
 * tries to build the first missing upstream producer (e.g. sawmill for planks,
 * woodcutter for wood) derived generically from `defs.ts`.
 */
function trySupplyMissingGoods(ctx: ActionCtx, def: BuildingDef): boolean {
  const { state, catalog } = ctx;
  for (const [good, need] of Object.entries(goodCostsOf(def))) {
    if ((state.goods[good as GoodKind] ?? 0) >= (need ?? 0)) continue;
    const producer = neededUpstreamProducer(state, catalog, good as GoodKind);
    if (!producer || producer.region) continue;
    if (state.coins >= producer.cost && hasGoodCosts(state, producer) && tryBuild(state, producer.kind)) {
      ctx.totalActions++;
      return true;
    }
  }
  return false;
}

/**
 * Working towards the next era: raise the hall once it can be, otherwise put
 * up (or improve into) the first building the era asks for that is open now,
 * or build an upstream producer if a required material is missing.
 */
function eraAction(ctx: ActionCtx): boolean {
  const { state } = ctx;
  const hall = townHall(state);
  if (!hall || state.era >= LAST_ERA) return false;
  if (upgradeError(state, hall) === null) return executeUpgrade(ctx, hall);
  const nextHall = BUILDINGS[hall.kind].upgradeTo ? BUILDINGS[BUILDINGS[hall.kind].upgradeTo!] : null;
  if (nextHall && !hasGoodCosts(state, nextHall) && trySupplyMissingGoods(ctx, nextHall)) return true;
  for (const need of eraNeeds(state, state.era + 1)) {
    if (need.kind !== 'building' || need.met || !need.building) continue;
    const def = BUILDINGS[need.building];
    if (!def.category) {
      // An improvement (a covered market): improve the first of its kind that can be.
      for (const b of state.buildings) {
        if (BUILDINGS[b.kind].upgradeTo === need.building && upgradeError(state, b) === null) return executeUpgrade(ctx, b);
      }
      if (!hasGoodCosts(state, def) && trySupplyMissingGoods(ctx, def)) return true;
      continue;
    }
    if (state.level < def.level || state.era < (def.era ?? 0)) continue;
    if (def.region) continue; // Regions are bought towards by tryBuyTowardsRegion, and their goals build there.
    if (!hasGoodCosts(state, def)) {
      if (trySupplyMissingGoods(ctx, def)) return true;
      continue;
    }
    if (state.coins < def.cost) continue;
    const homes = getHomes(state);
    const b = tryBuild(state, def.kind, centroid(state, homes), homes, def.beautyRadius ?? 0);
    if (b) {
      ctx.totalActions++;
      return true;
    }
  }
  return false;
}

function questBuildAction(ctx: ActionCtx): boolean {
  const { state, catalog, spec } = ctx;
  const cq = currentQuest(state);
  if (!cq) return false;
  if (isEraGoal(state)) return eraAction(ctx);
  if (cq.quest.id === 'canal' || cq.quest.building === 'canal') return canalAction(ctx);
  const text = cq.quest.text.toLowerCase();

  if (text.includes('upgrade') && spec.upgradeBuildings !== false) {
    for (const h of getHomes(state)) {
      if (upgradeError(state, h) === null) {
        if (executeUpgrade(ctx, h)) return true;
      }
    }
  }

  // Prefer the structured `Quest.building` field so wording changes never break the bot.
  const targetDef = cq.quest.building
    ? BUILDINGS[cq.quest.building]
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
    if (!hasGoodCosts(state, targetDef)) {
      return trySupplyMissingGoods(ctx, targetDef);
    }
    if (state.coins >= targetDef.cost) {
      if (targetDef.waterRadius && spec.buildWater === false) return false;
      if (targetDef.marketRadius && spec.buildMarket === false) return false;
      if (targetDef.beauty && !targetDef.jobs && spec.buildBeauty === false) return false;
      if (targetDef.jobs && targetDef.beauty && spec.buildBeauty === false) return false;
      if (targetDef.storage && spec.buildStorage === false) return false;
      if (targetDef.harvestBonus && spec.buildBonus === false) return false;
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
  return removeBuilding(state, target.id);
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

function maxHarvestBonusCount(catalog: Catalog): number {
  const bonusDef = catalog.harvestBonusProviders[0];
  if (!bonusDef?.harvestBonus) return 0;
  return Math.ceil(MAX_HARVEST_BONUS / bonusDef.harvestBonus);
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

  // Before logging off, harvest ripe crops, plant long/order crops, tidy storehouse.
  if (ctx.beforeOffline) {
    if (harvestOneRipe(ctx)) return true;
    if (fields.some((f) => !f.crop) && plantOneEmpty(ctx)) return true;
    if (spec.trade !== false && pickTradeAction(ctx, true)) return true;
  }

  // Trade actions (orders & merchant).
  if (spec.trade !== false && pickTradeAction(ctx, false)) return true;

  // 3. Standardized fixed-field crop benchmark mode.
  if (spec.fixedFields) {
    if (harvestOneRipe(ctx)) return true;
    if (fields.some((f) => !f.crop) && plantOneEmpty(ctx)) return true;
    return spec.trade !== false && pickTradeAction(ctx, true);
  }

  // 4. Greedy expander: homes and fields as fast as coins allow, ignoring services/comfort.
  if (spec.kind === 'greedy') {
    if (harvestOneRipe(ctx)) return true;
    const fieldDef = catalog.fields[0];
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
    return spec.trade !== false && pickTradeAction(ctx, true);
  }

  // 5. Sensible human styles: attentive, farmer, builder, trader, casual_*.
  recompute(state);
  const homes = getHomes(state);
  const fieldDef = catalog.fields[0];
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
    && eraNeeds(state, state.era + 1).every((n) => n.met || (n.kind !== 'population' && n.kind !== 'building'))
    ? upgradePrice(hall.kind)! : 0;

  // Quests and land purchases.
  if (spec.followQuests !== false && questBuildAction(ctx)) return true;
  if (perkAction(ctx, Math.max(reserveForSeeds, eraReserve))) return true;
  if (tryBuyLand(ctx, Math.max(reserveForSeeds, eraReserve))) return true;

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
  let goalBuildReserve = 0;
  if (spec.followQuests !== false && activeGoal?.building) {
    const bDef = BUILDINGS[activeGoal.building];
    const missing = bDef.kind === 'canal'
      ? filledCanalCount(state) === 0
      : countBaseKind(state, bDef.kind) === 0;
    if (missing && state.level >= bDef.level && state.era >= (bDef.era ?? 0)) {
      goalBuildReserve = bDef.cost;
    }
  }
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

  // Service & comfort checks for existing homes.
  const unhappy = findUnhappyHomes(state);
  const weights = resolveUpgradeWeights(spec);

  // Before building a second well or market, check if upgrading an existing one covers uncovered homes!
  if (spec.upgradeBuildings !== false && (unhappy.noWater.length > 0 || unhappy.noMarket.length > 0)) {
    const coverageUpgrade = pickUpgradeCandidate(state, {
      weights,
      reserve: reserveForSeeds,
      unhappy,
      homesFilledAndHappy: false,
      wantMoreStorage: false,
      wantMoreGoodsStorage: false,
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
    const pick = pickBeautyBuild(state, catalog, unhappy.lowBeauty, reserveForSeeds, {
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
  if (fieldDef && fields.length < desiredFields && state.coins >= fieldDef.cost + reserveForSeeds) {
    if (tryBuild(state, fieldDef.kind)) {
      ctx.totalActions++;
      return true;
    }
  }

  // Trader & farmer storehouse / goods capacity check (build barns when storehouse gets tight).
  const wantGoodsCap = spec.wantGoodsCapacity ?? (spec.kind === 'trader' ? 180 : 120);
  const goodsTight = GOODS.some(g => state.goods[g.kind] >= state.goodsCapacity * 0.72) || state.goodsCapacity < Math.min(wantGoodsCap, 60 + state.level * 20);
  const foodStorageTight = state.population >= 10 && state.storage < state.population * 12;

  // Animal pens / producers (discovered from defs.ts `produce`): farmers & traders build them early.
  if (spec.buildPens !== false && fields.length >= Math.min(4, minFields)) {
    const maxPerPen = spec.kind === 'farmer' ? 2 : 1;
    for (const penDef of unlockedBuildings(catalog.pens, state.level, state.era)) {
      if (countBaseKind(state, penDef.kind) < maxPerPen && state.coins - reserveForSeeds >= penDef.cost) {
        if (tryBuild(state, penDef.kind)) {
          ctx.totalActions++;
          return true;
        }
      }
    }
  }

  // Harvest bonus providers (e.g. windmill) up to MAX_HARVEST_BONUS.
  if (spec.buildBonus !== false && state.harvestBonus < MAX_HARVEST_BONUS && fields.length >= 6) {
    const bonusDef = bestUnlocked(catalog.harvestBonusProviders, state.level, state.coins - optionalReserve, state.era);
    if (bonusDef && countHarvestBonusBuilt(state, catalog) < maxHarvestBonusCount(catalog)) {
      if (tryBuild(state, bonusDef.kind)) {
        ctx.totalActions++;
        return true;
      }
    }
  }

  // Storage & goods storage providers (e.g. barn): upgrade existing barn first if possible, else build up to cap.
  const maxStorageBuildings = spec.kind === 'trader' || spec.kind === 'farmer' ? 3 : 2;
  if (spec.buildStorage !== false && (foodStorageTight || goodsTight)) {
    const storageList = goodsTight && catalog.goodsStorageProviders.length > 0
      ? catalog.goodsStorageProviders
      : catalog.storageProviders;
    const storageDef = bestUnlocked(storageList, state.level, state.coins - optionalReserve, state.era);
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
    for (const wp of unlockedBuildings(catalog.pureWorkplaces, state.level, state.era)) {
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
      wantMoreStorage: foodStorageTight,
      wantMoreGoodsStorage: goodsTight,
      wantMoreJobs: wantMoreJobs || state.jobs < state.housing + 2,
      upgradeQuestActive: cq?.quest.text.toLowerCase().includes('upgrade') ?? false,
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
  return spec.trade !== false && pickTradeAction(ctx, true);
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
  const fieldDef = catalog.fields[0];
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

function recordSnapshot(state: GameState, activeTime: number): Snapshot {
  return {
    time: state.time,
    activeTime,
    level: state.level,
    xp: state.xp,
    coins: Math.round(state.coins),
    food: Math.round(state.food * 10) / 10,
    storage: state.storage,
    goods: goodsStored(state),
    goodsCapacity: state.goodsCapacity * GOODS.length,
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
  activeTime: number,
  seenLevels: Set<number>,
  levelTimes: LevelMark[],
  seenQuests: Set<number>,
  questTimes: QuestMark[],
): void {
  if (!seenLevels.has(state.level)) {
    for (let lv = 2; lv <= state.level; lv++) {
      if (!seenLevels.has(lv)) {
        seenLevels.add(lv);
        levelTimes.push({ level: lv, wallTime: state.time, activeTime });
      }
    }
  }
  if (!seenQuests.has(state.quest)) {
    for (let q = 0; q < state.quest; q++) {
      if (!seenQuests.has(q)) {
        seenQuests.add(q);
        questTimes.push({
          index: q,
          id: QUESTS[q]?.id ?? `q${q}`,
          text: QUESTS[q]?.text ?? `#${q}`,
          wallTime: state.time,
          activeTime,
        });
      }
    }
  }
  state.events.length = 0;
}

/** Runs one strategy for one seed from a fresh game (or custom state for crop benchmarks). */
export function runStrategy(
  spec: StrategySpec,
  catalog: Catalog,
  seed: number,
  initialState?: GameState,
): RunSummary {
  const state = initialState ?? newGame(seed);
  const wildIds = initialState ? new Set<number>() : initialWildIds(state);
  const { session } = spec;
  const ctx: ActionCtx = {
    state,
    catalog,
    spec,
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
    beforeOffline: false,
    activeTime: 0,
    orderSeen: new Map(),
    sessionLeft: Infinity,
    nextAwaySeconds: 0,
    sheetTap: false,
    trade: {
      ordersFilled: 0,
      ordersDiscarded: 0,
      orderCoins: 0,
      soldCoins: 0,
      merchantSoldCoins: 0,
      merchantBoughtCoins: 0,
      merchantTrades: 0,
      caravansFilled: 0,
      caravanCoins: 0,
    },
    landTimes: [],
    beautyCache: { key: '', spots: new Map() },
    perkTimes: [],
  };

  const levelTimes: LevelMark[] = [];
  const questTimes: QuestMark[] = [];
  const seenLevels = new Set<number>([state.level]);
  const seenQuests = new Set<number>();
  for (let q = 0; q < state.quest; q++) seenQuests.add(q);
  const snapshots: Snapshot[] = [recordSnapshot(state, 0)];
  let nextSnapshot = spec.snapshotEvery;

  const stallTracker = new GoalStallTracker(spec.stallSeconds ?? DEFAULT_STALL_SECONDS);
  const happinessTracker = new HappinessTracker();

  const minActionGap = 60 / Math.max(1, session.actionsPerMinute);
  let activeTime = 0;
  let actionCooldown = 0;
  let lookCooldown = 0;
  let sessions = 0;
  let awayIdx = 0;
  let awaySecondsRaw = 0;
  let awaySecondsApplied = 0;
  let awayCoinsEarned = 0;
  let awayGoalCoinsEarned = 0;
  let awayGoalsCompleted = 0;
  let endReason: EndReason = 'horizon';
  let endDetail = `Reached ${Math.round(session.horizonSeconds / 60)} min horizon`;

  const isContinuous = session.awaySchedule.length === 0;
  let idleNoActionSeconds = 0;

  while (state.time + 1e-9 < session.horizonSeconds) {
    sessions++;
    const sessionEnd = isContinuous
      ? session.horizonSeconds
      : Math.min(session.horizonSeconds, state.time + session.activeSeconds);
    ctx.nextAwaySeconds = isContinuous
      ? 0
      : Math.min(MAX_OFFLINE_SECONDS, session.awaySchedule[awayIdx % session.awaySchedule.length]!);

    // Adaptive step up to 1.0 s (needsTick runs every 1 s, actions run on exact cooldown).
    while (state.time + 1e-9 < sessionEnd) {
      const waitAction = Math.max(actionCooldown, lookCooldown);
      const toDecision = waitAction > 1e-9 ? waitAction : TICK;
      const toSnapshot = nextSnapshot > state.time ? nextSnapshot - state.time : 1.0;
      const toEnd = sessionEnd - state.time;
      const dt = Math.max(1e-6, Math.min(1.0, toDecision, toSnapshot, toEnd));

      if (state.canals.size > 0) digCanalsOffline(state, dt);
      stepEconomy(state, dt);
      activeTime += dt;
      ctx.activeTime = activeTime;
      actionCooldown = Math.max(0, actionCooldown - dt);
      lookCooldown = Math.max(0, lookCooldown - dt);

      happinessTracker.sample(state.happiness, state.housing > 0, dt);

      const nearEndOfSession = !isContinuous && sessionEnd - state.time < 25;
      ctx.beforeOffline = nearEndOfSession;
      ctx.sessionLeft = isContinuous ? Infinity : sessionEnd - state.time;

      if (actionCooldown <= 1e-9 && lookCooldown <= 1e-9) {
        ctx.sheetTap = false;
        const acted = takeOneAction(ctx);
        if (acted) {
          actionCooldown = ctx.sheetTap ? minActionGap * SHEET_TAP : minActionGap;
          idleNoActionSeconds = 0;
        } else {
          lookCooldown = session.lookIntervalSeconds;
        }
      }

      if (spec.kind === 'careless' && ctx.didChurn && spec.carelessMode === 'churn') {
        if (isDeadEndIgnoringWild(state, catalog, wildIds)) {
          endReason = 'dead_end';
          endDetail = `0 pop, 0 planted crops, ${state.coins} coins after churning decor (ignoring wild tree refunds)`;
          drainMarks(state, activeTime, seenLevels, levelTimes, seenQuests, questTimes);
          snapshots.push(recordSnapshot(state, activeTime));
          break;
        }
      }

      drainMarks(state, activeTime, seenLevels, levelTimes, seenQuests, questTimes);
      stallTracker.update(state, activeTime);

      if (state.time + 1e-9 >= nextSnapshot) {
        snapshots.push(recordSnapshot(state, activeTime));
        while (nextSnapshot <= state.time + 1e-9) nextSnapshot += spec.snapshotEvery;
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
    if (state.time + 1e-9 >= session.horizonSeconds) break;

    if (!isContinuous) {
      const away = session.awaySchedule[awayIdx % session.awaySchedule.length]!;
      awayIdx++;
      awaySecondsRaw += away;
      const summary = fastForward(state, away);
      awaySecondsApplied += summary.seconds;
      awayCoinsEarned += summary.coins;
      awayGoalCoinsEarned += summary.goalCoins;
      awayGoalsCompleted += summary.goals;
      drainMarks(state, activeTime, seenLevels, levelTimes, seenQuests, questTimes);
      stallTracker.update(state, activeTime);
      if (state.time + 1e-9 >= nextSnapshot) {
        snapshots.push(recordSnapshot(state, activeTime));
        while (nextSnapshot <= state.time + 1e-9) nextSnapshot += spec.snapshotEvery;
      }
    }
  }

  stallTracker.finish(state, activeTime);
  if (snapshots[snapshots.length - 1]?.time !== state.time) {
    snapshots.push(recordSnapshot(state, activeTime));
  }
  if (endReason === 'horizon' && state.level >= MAX_LEVEL && state.quest >= QUESTS.length) {
    endReason = 'max_level_and_quests';
    endDetail = `Reached max level ${MAX_LEVEL} and completed all ${QUESTS.length} quests`;
  }

  const totalStallActiveSeconds = stallTracker.stalls.reduce((s, g) => s + g.activeDuration, 0);
  const totalStallWallSeconds = stallTracker.stalls.reduce((s, g) => s + g.wallDuration, 0);

  return {
    strategy: spec.id,
    seed,
    endReason,
    endDetail,
    wallTime: state.time,
    activeTime,
    finalLevel: state.level,
    finalXp: state.xp,
    finalCoins: Math.round(state.coins),
    finalFood: Math.round(state.food * 10) / 10,
    finalStorage: state.storage,
    finalGoods: goodsStored(state),
    finalGoodsCapacity: state.goodsCapacity * GOODS.length,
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
    awaySecondsRaw,
    awaySecondsApplied,
    awayCoinsEarned,
    awayGoalCoinsEarned,
    awayGoalsCompleted,
    totalCollected: state.stats.collected,
    totalUpgraded: state.stats.upgraded,
    totalUpgradesAll: ctx.totalUpgradesAll,
    levelTimes,
    questTimes,
    landTimes: ctx.landTimes,
    upgradeTimes: ctx.upgradeTimes,
    upgradeCounts: ctx.upgradeCounts,
    perkTimes: ctx.perkTimes,
    totalAutomated: state.automated,
    goalStalls: stallTracker.stalls,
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
 * builder, trader), a greedy baseline, and casual schedules using fastForward.
 */
export function defaultStrategies(
  activeHours: number,
  awayHours: number,
  apm: number,
  stallMinutes = 10,
): StrategySpec[] {
  const activeHorizon = activeHours * 3600;
  const awayHorizon = awayHours * 3600;
  const stallSeconds = stallMinutes * 60;
  const casualApm = Math.max(8, Math.round(apm * 0.5));
  const snapActive = Math.max(180, Math.round(activeHorizon / 24));
  const snapAway = Math.max(3600, Math.round(awayHorizon / 18));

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
      orderPatienceSeconds: 15 * 60,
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
      description: 'Casual check-ins: 2 min active at half APM, 30 min away (fastForward), repeats.',
      sensible: true,
      kind: 'attentive',
      maxHomes: 12,
      decorVariety: 0.6,
      cropMode: 'balanced',
      offlineCropMode: 'surplus_harvest',
      stallSeconds,
      session: {
        activeSeconds: 120,
        awaySchedule: [30 * 60],
        horizonSeconds: awayHorizon,
        actionsPerMinute: casualApm,
        lookIntervalSeconds: 8,
      },
      snapshotEvery: snapAway,
    },
    {
      id: 'casual_120m',
      description: `Casual check-ins: 2 min active at half APM, ${MAX_OFFLINE_SECONDS / 60} min away (at offline cap), repeats.`,
      sensible: true,
      kind: 'attentive',
      maxHomes: 12,
      decorVariety: 0.6,
      cropMode: 'balanced',
      offlineCropMode: 'surplus_harvest',
      stallSeconds,
      session: {
        activeSeconds: 120,
        awaySchedule: [120 * 60],
        horizonSeconds: awayHorizon,
        actionsPerMinute: casualApm,
        lookIntervalSeconds: 8,
      },
      snapshotEvery: snapAway,
    },
    {
      id: 'casual_daily',
      description: 'Few-times-a-day phone player: 3 min active at half APM, 4h/6h/14h away via fastForward.',
      sensible: true,
      kind: 'attentive',
      maxHomes: 12,
      decorVariety: 0.7,
      cropMode: 'balanced',
      offlineCropMode: 'surplus_harvest',
      stallSeconds,
      session: {
        activeSeconds: 180,
        awaySchedule: [4 * 3600, 6 * 3600, 14 * 3600],
        horizonSeconds: awayHorizon,
        actionsPerMinute: casualApm,
        lookIntervalSeconds: 8,
      },
      snapshotEvery: snapAway,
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
        maxHomes: 0,
        fixedFields: true,
        cropMode: 'coins',
        forcedCrop: crop.kind,
        session: mode === 'active_30m'
          ? { activeSeconds: 30 * 60, awaySchedule: [], horizonSeconds: 30 * 60, actionsPerMinute: apm, lookIntervalSeconds: 5 }
          : { activeSeconds: 120, awaySchedule: [30 * 60], horizonSeconds: 4 * 32 * 60, actionsPerMinute: apm, lookIntervalSeconds: 5 },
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
