import type { BuildingKind, CropKind } from '../../src/sim/defs';
import type { LandmarkLog } from './landmarks';
import type { ResearchLog } from './research';
import type { ThingsLog } from './things';
import type { ActsLog } from './acts';
import type { AgesLog } from './ages';

export interface SessionConfig {
  /** Length of each active play window in seconds. */
  activeSeconds: number;
  /** Away durations (seconds) the game is closed between active windows. Empty = continuous active play. */
  awaySchedule: number[];
  /** Total simulated wall-clock horizon in seconds. */
  horizonSeconds: number;
  /** Maximum player actions (build, remove, plant, harvest) per active minute. */
  actionsPerMinute: number;
  /** Seconds between "looks" at ripe fields during active play. */
  lookIntervalSeconds: number;
}

export interface Snapshot {
  time: number;
  activeTime: number;
  level: number;
  xp: number;
  coins: number;
  food: number;
  storage: number;
  goods: number;
  goodsCapacity: number;
  population: number;
  housing: number;
  jobs: number;
  happiness: number;
  fields: number;
  homes: number;
  plots: number;
  quest: number;
  harvested: number;
  built: number;
}

export interface CurvePoint {
  time: number;
  activeTime: number;
  level: number;
  coins: number;
  food: number;
  storage: number;
  goods: number;
  goodsCapacity: number;
  population: number;
  happiness: number;
}

export interface LevelMark {
  level: number;
  wallTime: number;
  activeTime: number;
}

export interface LandMark {
  /** Plots bought so far, this one included. */
  bought: number;
  price: number;
  level: number;
  /** Why the bot bought it: room, spare coins, quest goal, tight free space, or pond access. */
  reason: 'room' | 'spare' | 'goal' | 'tight' | 'water' | 'region';
  wallTime: number;
  activeTime: number;
}

export interface QuestMark {
  index: number;
  id: string;
  text: string;
  wallTime: number;
  activeTime: number;
  /** Seconds since it first came up. */
  open: number;
}

export interface UpgradeMark {
  from: BuildingKind;
  to: BuildingKind;
  tier: number;
  wallTime: number;
  activeTime: number;
}

export interface GoalStall {
  questIndex: number;
  questId: string;
  questText: string;
  startWallTime: number;
  endWallTime: number;
  wallDuration: number;
  activeDuration: number;
  /** True when the goal had still not progressed by the end of the run. */
  unresolved: boolean;
}

export interface HappinessStats {
  final: number;
  mean: number;
  min: number;
  max: number;
  /** Share of active time with homes present where happiness >= 80. */
  shareAbove80: number;
  /** Share of active time with homes present where happiness >= 90. */
  shareAbove90: number;
  /** Share of active time with homes present where happiness < MOVE_IN_HAPPINESS. */
  shareBelowMoveIn: number;
}

export type EndReason =
  | 'horizon'
  | 'dead_end'
  | 'max_level_and_quests'
  | 'stalled_no_progress';

export interface RunSummary {
  strategy: string;
  seed: number;
  endReason: EndReason;
  endDetail: string;
  wallTime: number;
  activeTime: number;
  finalLevel: number;
  finalXp: number;
  finalCoins: number;
  finalFood: number;
  finalStorage: number;
  finalGoods: number;
  finalGoodsCapacity: number;
  finalPopulation: number;
  finalHousing: number;
  finalHappiness: number;
  happinessStats: HappinessStats;
  finalQuest: number;
  totalHarvested: number;
  totalPlanted: number;
  totalBuilt: number;
  totalRemoved: number;
  wildCleared: number;
  sessions: number;
  totalActions: number;
  /** Time the game was closed. The village stood still. */
  awaySeconds: number;
  totalCollected: number;
  /** Home upgrades (matches state.stats.upgraded). */
  totalUpgraded: number;
  /** All building upgrades across every upgradeable kind. */
  totalUpgradesAll: number;
  levelTimes: LevelMark[];
  questTimes: QuestMark[];
  landTimes: LandMark[];
  upgradeTimes: UpgradeMark[];
  upgradeCounts: Partial<Record<BuildingKind, number>>;
  /** What was found out at the school, and how long that took. */
  research: ResearchLog;
  /** The landmarks restored, and whether they kept the next hall waiting. */
  landmarks: LandmarkLog;
  /** How much there was to do. */
  things: ThingsLog;
  /** What each age was like. */
  ages: AgesLog;
  /** What the player did in each age, and saved for. */
  acts: ActsLog;
  /** Harvests and batches the hands brought in. */
  totalAutomated: number;
  goalStalls: GoalStall[];
  /** Seconds each goal was up, by its id. */
  goalStood: Record<string, number>;
  /** The longest time in the first ages without a goal paid, a level or a villager's thanks, in seconds (see `src/sim/thanks.ts`). */
  rewardGap: number;
  totalStallActiveSeconds: number;
  totalStallWallSeconds: number;
  snapshots: Snapshot[];
  buildingCounts: Partial<Record<BuildingKind, number>>;
  cropPlantCounts: Partial<Record<CropKind, number>>;
  trade: {
    granted: number;
    missed: number;
    wishCoins: number;
    soldCoins: number;
    merchantSoldCoins: number;
    merchantBoughtCoins: number;
    merchantTrades: number;
    caravansFilled: number;
    caravanCoins: number;
    /** Ships helped, those that went without it, and what they gave in each era in coins and goods, less the worth of what they took for it. */
    shipsHelped: number;
    shipsMissed: number;
    shipGain: number[];
    /** The taxes of each era; and the coins of wishes, and of goals and caravans, less the worth of the goods given for them. */
    taxes: number[];
    paid: number[];
    other: number[];
    /** Ships helped, by kind. */
    shipKinds: Record<string, number>;
    /** Minutes into its season at which each festival began. */
    festivals: number[];
  };
}

export interface CropAnalysisRow {
  kind: CropKind;
  name: string;
  level: number;
  growTime: number;
  cost: number;
  food: number;
  coins: number;
  netCoins: number;
  xp: number;
  foodPerSec: number;
  netCoinsPerSec: number;
  xpPerSec: number;
  /** Net coins/sec if storage is full and all food sells at SURPLUS_PRICE. */
  surplusCoinsPerSec: number;
  /** Net coins per harvest (relevant for long offline check-ins). */
  netCoinsPerHarvest: number;
  /** Net coins per harvest including surplus food sale. */
  surplusCoinsPerHarvest: number;
  roi: number;
  /** Crops that strictly beat this one on food/s, netCoins/s, surplusCoins/s, and xp/s (same or lower level). */
  strictlyDominatedByAtActive: CropKind[];
  /**
   * Crops at least as good on every measure (net coins, food, experience, coins
   * with food sold) for a player who checks in at any interval.
   */
  strictlyDominatedEverywhere: CropKind[];
}

export interface BuildingAnalysisRow {
  kind: BuildingKind;
  name: string;
  category: string | null;
  level: number;
  cost: number;
  tiles: number;
  xp: number;
  xpPerCoin: number;
  housing: number;
  jobs: number;
  storage: number;
  goodsStorage: number;
  harvestBonus: number;
  waterRadius: number;
  marketRadius: number;
  beauty: number;
  beautyRadius: number;
  beautyPerCoin: number;
  beautyPerTile: number;
  /** Same-or-lower-level pure decor items that strictly dominate this one on beauty/cost, radius, and beauty/tile. */
  dominatedDecorBy: BuildingKind[];
  /** Same-or-lower-level pure workplaces that strictly dominate this one on jobs/cost and jobs/tile. */
  dominatedWorkplaceBy: BuildingKind[];
  /** Estimated coin/sec added at full happiness from housing taxes (assuming 100% happiness). */
  maxTaxPerSec: number;
  /** Seconds for a single filled home to pay back build cost at max happiness. */
  paybackSeconds: number | null;
}

export interface BuildingVerdict {
  kind: BuildingKind;
  name: string;
  category: string | null;
  level: number;
  cost: number;
  isUpgrade: boolean;
  builtByStrategies: Partial<Record<string, number>>;
  totalBuiltAcrossStyles: number;
  worthBuilding: boolean;
  reasons: string[];
}

export interface StalledQuestSummary {
  questIndex: number;
  questId: string;
  questText: string;
  runsStalled: number;
  medianActiveDuration: number;
  medianWallDuration: number;
}

export interface StallSummary {
  stallThresholdSeconds: number;
  medianStallCount: number;
  medianStallActiveSeconds: number;
  medianStallWallSeconds: number;
  maxStallActiveSeconds: number;
  stalledQuests: StalledQuestSummary[];
}

export interface StrategyAggregate {
  strategy: string;
  description: string;
  sensible: boolean;
  session: SessionConfig;
  seeds: number[];
  runs: RunSummary[];
  levelMedianWall: Record<number, number | null>;
  levelMedianActive: Record<number, number | null>;
  questMedianWall: Record<number, number | null>;
  upgradeMedianWall: Record<string, number | null>;
  upgradeMedianActive: Record<string, number | null>;
  deadEndCount: number;
  medianFinalLevel: number;
  medianFinalCoins: number;
  medianFinalFood: number;
  medianFinalGoods: number;
  medianFinalGoodsCapacity: number;
  medianFinalPop: number;
  medianFinalHappiness: number;
  medianFinalQuest: number;
  medianUpgradeCount: number;
  medianPlotsBought: number;
  happinessStats: HappinessStats;
  stallSummary: StallSummary;
  curves: CurvePoint[];
}

export interface DeadEndProbe {
  name: string;
  description: string;
  steps: string[];
  coins: number;
  food: number;
  population: number;
  plantedCrops: number;
  removablePlayerRefund: number;
  wildRemovableCount: number;
  wildRemovableRefund: number;
  minFieldAndCropCost: number;
  minCropCost: number;
  deadEndIgnoringWild: boolean;
  deadEndWithWild: boolean;
  incomePerSec: number;
}

export interface ProduceAnalysisRow {
  kind: BuildingKind;
  name: string;
  animal: string;
  level: number;
  cost: number;
  tiles: number;
  jobs: number;
  seconds: number;
  food: number;
  coins: number;
  xp: number;
  coinsPerSec: number;
  surplusCoinsPerSec: number;
  foodPerSec: number;
  xpPerSec: number;
  surplusPerCollection: number;
  paybackSecondsNoSurplus: number | null;
  paybackSecondsSurplus: number | null;
}

export interface UpgradeAnalysisRow {
  from: BuildingKind;
  to: BuildingKind;
  fromName: string;
  toName: string;
  tier: number;
  category: string | null;
  level: number;
  upgradeCost: number;
  totalCost: number;
  xp: number;
  xpPerCoin: number;
  addedHousing: number;
  addedJobs: number;
  addedStorage: number;
  addedGoodsStorage: number;
  addedWaterRadius: number;
  addedMarketRadius: number;
  addedBeauty: number;
  addedBeautyRadius: number;
  addedHarvestBonus: number;
  addedProduceCoinsPerSec: number;
  addedProduceFoodPerSec: number;
  costPerAddedVillager: number;
  totalCostPerVillager: number;
  addedMaxTaxPerSec: number;
  upgradePaybackSeconds: number | null;
}

export interface CropBenchmarkRow {
  crop: CropKind;
  mode: 'active_30m' | 'casual_30m_x4';
  coinsDelta: number;
  foodDelta: number;
  xpDelta: number;
  harvested: number;
}

export interface BalanceConfig {
  seeds: number[];
  activeHours: number;
  awayHours: number;
  apm: number;
  stallMinutes: number;
}

export interface LoopholeFinding {
  id: string;
  category:
    | 'build_clear' | 'upgrade_clear' | 'plant_clear' | 'move' | 'canal'
    | 'merchant' | 'wishes' | 'festivals' | 'ships' | 'storage' | 'wild_regrowth' | 'save_load'
    | 'landmarks' | 'time_away' | 'game_speed' | 'local_clock';
  kind: 'gain' | 'loss' | 'corruption';
  severity: 'critical' | 'high' | 'medium' | 'low';
  stateLabel: string;
  title: string;
  steps: string[];
  amounts: string;
}

export interface BalanceReport {
  schemaVersion: number;
  generatedAt: string;
  runtimeMs: number;
  config: BalanceConfig;
  constants: Record<string, number>;
  cropAnalysis: CropAnalysisRow[];
  produceAnalysis: ProduceAnalysisRow[];
  upgradeAnalysis: UpgradeAnalysisRow[];
  buildingAnalysis: BuildingAnalysisRow[];
  buildingVerdicts: BuildingVerdict[];
  neverWorthBuilding: BuildingVerdict[];
  deadEndProbes: DeadEndProbe[];
  loopholes?: LoopholeFinding[];
  strategies: StrategyAggregate[];
  cropBenchmarks: CropBenchmarkRow[];
}
