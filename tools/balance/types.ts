import type { BuildingKind, CropKind } from '../../src/sim/defs';

export interface SessionConfig {
  /** Length of each active play window in seconds. */
  activeSeconds: number;
  /** Away durations (seconds) cycled between active windows via fastForward. Empty = continuous active play. */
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
  /** Why the bot bought it: it had run out of room, had coins to spare, or a goal asked for it. */
  reason: 'room' | 'spare' | 'goal';
  wallTime: number;
  activeTime: number;
}

export interface QuestMark {
  index: number;
  text: string;
  wallTime: number;
  activeTime: number;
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
  finalPopulation: number;
  finalHousing: number;
  finalHappiness: number;
  finalQuest: number;
  totalHarvested: number;
  totalPlanted: number;
  totalBuilt: number;
  totalRemoved: number;
  wildCleared: number;
  sessions: number;
  totalActions: number;
  awaySecondsRaw: number;
  awaySecondsApplied: number;
  awayCoinsEarned: number;
  awayGoalCoinsEarned: number;
  awayGoalsCompleted: number;
  totalCollected: number;
  totalUpgraded: number;
  levelTimes: LevelMark[];
  questTimes: QuestMark[];
  landTimes: LandMark[];
  snapshots: Snapshot[];
  buildingCounts: Partial<Record<BuildingKind, number>>;
  cropPlantCounts: Partial<Record<CropKind, number>>;
  trade: {
    ordersFilled: number;
    ordersDiscarded: number;
    orderCoins: number;
    soldCoins: number;
    merchantSoldCoins: number;
    merchantBoughtCoins: number;
    merchantTrades: number;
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
   * with food sold) for a player who checks in at any interval: per second
   * when looking all the time, per harvest when away longer than either grows,
   * and in between. Any level, so a later crop that makes this one pointless counts.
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
  harvestBonus: number;
  waterRadius: number;
  marketRadius: number;
  beauty: number;
  beautyRadius: number;
  beautyPerCoin: number;
  beautyPerTile: number;
  /** True if another unlocked-at-same-or-lower-level pure decor item strictly beats this one on beauty/cost, radius, and tile efficiency. */
  dominatedDecorBy: BuildingKind[];
  /** Estimated coin/sec added at full happiness from housing taxes (assuming 100% happiness). */
  maxTaxPerSec: number;
  /** Seconds for a single filled home to pay back build cost at max happiness. */
  paybackSeconds: number | null;
}

export interface StrategyAggregate {
  strategy: string;
  description: string;
  session: SessionConfig;
  seeds: number[];
  runs: RunSummary[];
  levelMedianWall: Record<number, number | null>;
  levelMedianActive: Record<number, number | null>;
  questMedianWall: Record<number, number | null>;
  deadEndCount: number;
  medianFinalLevel: number;
  medianFinalCoins: number;
  medianFinalPop: number;
  medianFinalHappiness: number;
  medianFinalQuest: number;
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
  level: number;
  upgradeCost: number;
  totalCost: number;
  addedHousing: number;
  costPerAddedVillager: number;
  totalCostPerVillager: number;
  xp: number;
  addedMaxTaxPerSec: number;
  upgradePaybackSeconds: number | null;
}

export interface BalanceReport {
  generatedAt: string;
  constants: Record<string, number>;
  cropAnalysis: CropAnalysisRow[];
  produceAnalysis: ProduceAnalysisRow[];
  upgradeAnalysis: UpgradeAnalysisRow[];
  buildingAnalysis: BuildingAnalysisRow[];
  deadEndProbes: DeadEndProbe[];
  strategies: StrategyAggregate[];
}
