import {
  ALLOWANCE_BELOW, ALLOWANCE_RATE, BUILDINGS, CROPS, EAT_SECONDS, GOODS, MAX_HARVEST_BONUS, MAX_LEVEL,
  MAX_OFFLINE_SECONDS, TAX_RATE, TICK, isKind, type BuildingDef, type BuildingKind, type CropDef, type CropKind, type GoodKind,
} from '../../src/sim/defs';
import { QUESTS, currentQuest } from '../../src/sim/quests';
import { fastForward, recompute, stepEconomy } from '../../src/sim/sim';
import {
  buyPlot, collectProduce, cropStage, goodsStored, harvestCrop, landError, landLevel, landPrice, newGame, placeBuilding,
  plantCrop, plotRect, plotsBought, plotsOwned, produceReady, removeBuilding, sellGoods, upgradeBuilding, upgradeError,
  upgradePrice,
  type Building, type GameState,
} from '../../src/sim/state';
import { PLOT_COUNT } from '../../src/sim/defs';
import {
  buyFromMerchant, canFill, discardOrder, fillOrder, merchantHere, merchantOffer, sellToMerchant,
} from '../../src/sim/trade';
import {
  pickBestCrop, unlockedBuildings, type Catalog,
} from './catalog';
import {
  centroid, countKind, findBestBeautyPlacement, findUnhappyHomes, getFields, getHomes,
  initialWildIds, outOfRoom, removableRefunds, removeWildBuilding, tryBuild, tryBuildHome,
} from './planner';
import type {
  DeadEndProbe, EndReason, LandMark, LevelMark, QuestMark, RunSummary, SessionConfig, Snapshot,
} from './types';

export interface StrategySpec {
  id: string;
  description: string;
  session: SessionConfig;
  kind: 'attentive' | 'greedy' | 'farmer' | 'careless';
  /** Attentive toggles for controlled experiments. */
  buildWater?: boolean;
  buildMarket?: boolean;
  buildBeauty?: boolean;
  buildBonus?: boolean;
  buildStorage?: boolean;
  buildPens?: boolean;
  upgradeHomes?: boolean;
  followQuests?: boolean;
  /** Crop selection strategy during normal play. */
  cropMode: 'coins' | 'surplus' | 'food' | 'xp' | 'harvest' | 'surplus_harvest' | 'balanced';
  /** Crop selection used just before logging off (for casual players). */
  offlineCropMode?: 'coins' | 'surplus' | 'food' | 'xp' | 'harvest' | 'surplus_harvest' | 'balanced';
  forcedCrop?: CropKind;
  /** Max homes (e.g. 0 for pure farmer). */
  maxHomes?: number;
  /** Do not build additional fields (used by standardized crop benchmarks). */
  fixedFields?: boolean;
  /** Careless behaviour options. */
  carelessMode?: 'decor' | 'churn' | 'salvage';
  /** Buy wild land when out of room or with coins to spare (attentive players). */
  buyLand?: boolean;
  /** Snapshot interval in wall-clock seconds. */
  snapshotEvery: number;
  /** Uses the storehouse, the order board and the merchant (default true). */
  trade?: boolean;
}

interface ActionCtx {
  state: GameState;
  catalog: Catalog;
  spec: StrategySpec;
  wildIds: Set<number>;
  totalActions: number;
  totalRemoved: number;
  wildCleared: number;
  cropPlantCounts: Partial<Record<CropKind, number>>;
  didChurn: boolean;
  beforeOffline: boolean;
  landTimes: LandMark[];
  /** Active play seconds elapsed so far. */
  activeTime: number;
  /** Active play time each order was first seen, to throw away ones that sit unfilled too long. */
  orderSeen: Map<number, number>;
  trade: TradeTotals;
  /** Seconds of play left in this sitting (Infinity for continuous play). */
  sessionLeft: number;
  /** The last action was a tap in the storehouse, order board or merchant sheet. */
  sheetTap: boolean;
}

export interface TradeTotals {
  ordersFilled: number;
  ordersDiscarded: number;
  orderCoins: number;
  /** Coins from selling goods at base price, by hand. (Overflow sold automatically is not counted.) */
  soldCoins: number;
  merchantSoldCoins: number;
  merchantBoughtCoins: number;
  merchantTrades: number;
}

/** A tap in an open sheet takes this share of the time of an action on the map. */
const SHEET_TAP = 1 / 3;
/** An order left unfilled this long (game seconds) is thrown away for a fresh one. */
const ORDER_PATIENCE = 20 * 60;
/** Sell goods no order needs, even with fields waiting, once the storehouse is this full. */
const SELL_WHEN_FULL = 0.7;

/** Units of each good requested by all orders currently on the board. */
function orderDemand(state: GameState): Map<GoodKind, number> {
  const demand = new Map<GoodKind, number>();
  for (const slot of state.orders) {
    if (!slot.order) continue;
    for (const item of slot.order.items) demand.set(item.good, (demand.get(item.good) ?? 0) + item.count);
  }
  return demand;
}

/** Units of each good the orders on the board still need beyond what is stored. */
function orderShortfall(state: GameState): Map<GoodKind, number> {
  const short = orderDemand(state);
  for (const [good, need] of short) short.set(good, need - state.goods[good]);
  return short;
}

/** True if every missing good in `order` is a crop already growing on at least one field. */
function orderWaitingOnCrop(state: GameState, order: { items: Array<{ good: GoodKind; count: number }> }): boolean {
  let missingAny = false;
  for (const item of order.items) {
    if (state.goods[item.good] >= item.count) continue;
    missingAny = true;
    const growing = getFields(state).some((f) => f.crop?.kind === item.good);
    if (!growing) return false;
  }
  return missingAny;
}

/**
 * What a sensible player does with goods, one action at a time: fill an order,
 * deal with the merchant (sell him what he wants, buy a bundle that completes
 * an order when it pays), throw away an order that has sat too long, and sell
 * what no order needs once the storehouse is getting full.
 */
function tradeAction(ctx: ActionCtx, late: boolean): boolean {
  const { state, trade } = ctx;
  if (late) return tidyGoods(ctx, 0);
  for (const slot of state.orders) {
    const order = slot.order;
    if (!order) continue;
    if (!ctx.orderSeen.has(order.id)) ctx.orderSeen.set(order.id, ctx.activeTime);
    if (canFill(state, order) && fillOrder(state, order.id)) {
      trade.ordersFilled++;
      trade.orderCoins += order.coins;
      ctx.totalActions++;
      ctx.sheetTap = true;
      return true;
    }
  }

  if (merchantHere(state)) {
    const m = state.merchant;
    if (m.want && m.wantLeft > 0 && state.goods[m.want] > 0) {
      const coins = sellToMerchant(state, state.goods[m.want]);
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
    if (offer && order && order.coins > offer.price && state.coins >= offer.price + 40) {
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

  // A storehouse full of goods no order wants would turn away the ones an order does.
  return tidyGoods(ctx, SELL_WHEN_FULL);
}

/**
 * Throws away stale orders and sells surplus once the storehouse is `full`
 * (a share of its capacity). Done early when the storehouse is nearly full,
 * otherwise only when fields and pens need nothing.
 */
function tidyGoods(ctx: ActionCtx, full: number): boolean {
  const { state, trade } = ctx;
  for (const slot of state.orders) {
    const order = slot.order;
    if (!order || canFill(state, order)) continue;
    if (orderWaitingOnCrop(state, order)) continue;
    if (ctx.activeTime - (ctx.orderSeen.get(order.id) ?? ctx.activeTime) > ORDER_PATIENCE && discardOrder(state, order.id)) {
      trade.ordersDiscarded++;
      ctx.totalActions++;
      ctx.sheetTap = true;
      return true;
    }
  }

  if (goodsStored(state) >= state.goodsCapacity * full || ctx.beforeOffline) {
    const demand = orderDemand(state);
    for (const g of GOODS) {
      const spare = state.goods[g.kind] - (demand.get(g.kind) ?? 0);
      if (spare <= 0) continue;
      // While the merchant wants it, keep it for him.
      if (merchantHere(state) && state.merchant.want === g.kind && state.merchant.wantLeft > 0) continue;
      const coins = sellGoods(state, g.kind, spare);
      if (coins > 0) {
        trade.soldCoins += coins;
        ctx.totalActions++;
        ctx.sheetTap = true;
        return true;
      }
    }
  }
  return false;
}

/** The crop the order board needs most, counting what is stored and what is already growing. */
function cropForOrders(state: GameState, affordable: (c: CropDef) => boolean): CropDef | null {
  const short = orderShortfall(state);
  for (const f of getFields(state)) {
    if (f.crop) short.set(f.crop.kind, (short.get(f.crop.kind) ?? 0) - CROPS[f.crop.kind].goods);
  }
  let best: CropDef | null = null;
  let bestNeed = 0;
  for (const crop of Object.values(CROPS)) {
    const need = short.get(crop.kind) ?? 0;
    if (need <= 0 || state.level < crop.level || !affordable(crop)) continue;
    // Value still missing, per second of growing: quick crops for small gaps first.
    const score = Math.min(need, crop.goods) * crop.price / crop.growTime;
    if (score > bestNeed) {
      bestNeed = score;
      best = crop;
    }
  }
  return best;
}

/**
 * Buys the plot of wild land a sensible player would: of those that can be
 * bought now, the one nearest the middle of the village. A player buys land
 * when there is no room left for what they want to build, or when the purse
 * holds well over the price (they have nothing better to spend it on), or when
 * the current goal asks for it.
 */
function tryBuyLand(ctx: ActionCtx, reserve: number): boolean {
  const { state, spec } = ctx;
  if (spec.buyLand === false || plotsOwned(state) >= PLOT_COUNT) return false;
  const price = landPrice(state);
  if (state.level < landLevel(state) || state.coins - reserve < price) return false;
  const goal = currentQuest(state)?.quest.id === 'land1' || currentQuest(state)?.quest.id === 'land8';
  const reason: LandMark['reason'] | null = outOfRoom(state) ? 'room'
    : state.coins - reserve >= price * LAND_SPARE ? 'spare'
      : goal ? 'goal' : null;
  if (!reason) return false;
  const middle = centroid(state, getHomes(state));
  let best = -1;
  let bestDist = Infinity;
  for (let plot = 0; plot < PLOT_COUNT; plot++) {
    if (landError(state, plot) !== null) continue;
    const r = plotRect(plot);
    const d = Math.hypot(r.x + r.w / 2 - middle.x, r.y + r.h / 2 - middle.y);
    if (d < bestDist) {
      bestDist = d;
      best = plot;
    }
  }
  if (best < 0 || buyPlot(state, best) === null) return false;
  ctx.landTimes.push({ bought: plotsBought(state), price, level: state.level, reason, wallTime: state.time, activeTime: ctx.activeTime });
  ctx.totalActions++;
  return true;
}

/** "Coins to spare" for land: the purse holds this many times the price. */
const LAND_SPARE = 2;

function recordPlant(ctx: ActionCtx, kind: CropKind): boolean {
  // Handled by caller with field id.
  ctx.cropPlantCounts[kind] = (ctx.cropPlantCounts[kind] ?? 0) + 1;
  ctx.totalActions++;
  return true;
}

function collectOneReadyPen(ctx: ActionCtx): boolean {
  for (const b of ctx.state.buildings) {
    if (produceReady(ctx.state, b)) {
      if (collectProduce(ctx.state, b.id)) {
        ctx.totalActions++;
        return true;
      }
    }
  }
  return false;
}

function tryUpgradeOneHome(ctx: ActionCtx, coinReserve: number): boolean {
  const { state } = ctx;
  for (const h of getHomes(state)) {
    const price = upgradePrice(h.kind);
    if (price === null || state.coins - coinReserve < price) continue;
    if (upgradeError(state, h) === null) {
      if (upgradeBuilding(state, h.id) !== null) {
        ctx.totalActions++;
        return true;
      }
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
  const mode = ctx.beforeOffline && spec.offlineCropMode ? spec.offlineCropMode : spec.cropMode;
  // Plant for the order board first, unless a benchmark forces one crop. A player on a short visit
  // plants for the time away instead: a quick crop for an order would cost a second harvest and
  // replanting before leaving, with no time for them.
  const forOrders = spec.forcedCrop || ctx.sessionLeft !== Infinity
    ? null
    : cropForOrders(state, (c) => c.cost <= state.coins);
  const crop = forOrders ?? pickBestCrop(catalog, state.level, state.coins, mode, spec.forcedCrop);
  if (!crop) return false;
  for (const f of getFields(state)) {
    if (!f.crop) {
      if (plantCrop(state, f.id, crop.kind)) {
        recordPlant(ctx, crop.kind);
        return true;
      }
    }
  }
  return false;
}

function bestUnlocked(list: BuildingDef[], level: number, coins: number): BuildingDef | null {
  const avail = unlockedBuildings(list, level).filter((d) => d.cost <= coins);
  return avail.length > 0 ? avail[0]! : null;
}

function highestHousingUnlocked(catalog: Catalog, level: number, coins: number): BuildingDef | null {
  const avail = unlockedBuildings(catalog.homes, level).filter((d) => d.cost <= coins);
  if (avail.length === 0) return null;
  // Prefer best housing-per-coin among unlocked homes.
  return avail.reduce((best, d) =>
    (d.housing ?? 0) / d.cost > (best.housing ?? 0) / best.cost ? d : best,
  );
}

function questBuildAction(ctx: ActionCtx): boolean {
  const { state, catalog } = ctx;
  const cq = currentQuest(state);
  if (!cq) return false;
  const text = cq.quest.text.toLowerCase();

  if (text.includes('upgrade') && ctx.spec.upgradeHomes !== false) {
    if (tryUpgradeOneHome(ctx, 0)) return true;
  }

  // Match quest requirements dynamically against catalog buildings where mentioned by name.
  for (const def of catalog.buildable) {
    const name = def.name.toLowerCase();
    if (text.includes(`build a ${name}`) || text.includes(`open a ${name}`) || text.includes(`dig a ${name}`) || text.includes(`lay out a ${name}`)) {
      if (countKind(state, def.kind) === 0 && state.level >= def.level && state.coins >= def.cost) {
        // Respect attentive experiment toggles for optional comfort/services.
        if (def.waterRadius && ctx.spec.buildWater === false) return false;
        if (def.marketRadius && ctx.spec.buildMarket === false) return false;
        if (def.beauty && !def.jobs && ctx.spec.buildBeauty === false) return false;
        if (def.jobs && def.beauty && ctx.spec.buildBeauty === false) return false;
        if (def.storage && ctx.spec.buildStorage === false) return false;
        if (def.harvestBonus && ctx.spec.buildBonus === false) return false;
        if (def.produce && ctx.spec.buildPens === false) return false;
        const homes = getHomes(state);
        const radius = def.waterRadius ?? def.marketRadius ?? def.beautyRadius ?? 0;
        const b = def.housing
          ? tryBuildHome(state, def, ctx.spec.buildWater !== false)
          : tryBuild(state, def.kind, centroid(state, homes), homes, radius);
        if (b) {
          ctx.totalActions++;
          return true;
        }
      }
    }
  }
  return false;
}

function maxWindmillsNeeded(catalog: Catalog): number {
  const bonusDef = catalog.harvestBonusProviders[0];
  if (!bonusDef?.harvestBonus) return 0;
  return Math.ceil(MAX_HARVEST_BONUS / bonusDef.harvestBonus);
}

function countWindmillsBuilt(state: GameState, catalog: Catalog): number {
  let n = 0;
  for (const def of catalog.harvestBonusProviders) n += countKind(state, def.kind);
  return n;
}

/** Picks at most one human action according to strategy. Returns true if an action happened. */
function takeOneAction(ctx: ActionCtx): boolean {
  const { state, catalog, spec } = ctx;

  // 1. Careless probes.
  if (spec.kind === 'careless') {
    return takeCarelessAction(ctx);
  }

  // 2. Collect ready animal produce and harvest ripe crops when looking (keep urgent income moving).
  if (collectOneReadyPen(ctx)) return true;

  const fields = getFields(state);
  const reserveForSeeds = Math.min(fields.length * catalog.minCropCost, 40);
  const foodNeedLow = state.population > 0 && state.food < state.population * 6;
  const urgentFarm = fields.length === 0 || fields.every((f) => !f.crop) || foodNeedLow;

  // Before logging off, prioritize harvesting/replanting long crops.
  if (ctx.beforeOffline) {
    if (harvestOneRipe(ctx)) return true;
    if (fields.some((f) => !f.crop) && plantOneEmpty(ctx)) return true;
    if (spec.trade !== false && tradeAction(ctx, true)) return true;
  }
  if (spec.trade !== false && tradeAction(ctx, false)) return true;

  // 3. Pure farmer: only add fields and farm.
  if (spec.kind === 'farmer') {
    if (harvestOneRipe(ctx)) return true;
    if (fields.some((f) => !f.crop) && plantOneEmpty(ctx)) return true;
    if (spec.trade !== false && tradeAction(ctx, true)) return true;
    if (spec.fixedFields) return false;
    const fieldDef = catalog.fields[0];
    if (fieldDef && state.coins >= fieldDef.cost + catalog.minCropCost) {
      if (tryBuild(state, fieldDef.kind)) {
        ctx.totalActions++;
        return true;
      }
    }
    return false;
  }

  // 4. Greedy expander: homes and fields as fast as coins allow, ignoring services/comfort.
  if (spec.kind === 'greedy') {
    if (harvestOneRipe(ctx)) return true;
    const fieldDef = catalog.fields[0];
    const homeDef = highestHousingUnlocked(catalog, state.level, state.coins);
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
    return spec.trade !== false && tradeAction(ctx, true);
  }

  // 5. Attentive player: follows quests, maintains happiness, balances farming, pens, upgrades, and homes.
  recompute(state);
  const homes = getHomes(state);
  const fieldDef = catalog.fields[0];
  const maxHomes = spec.maxHomes ?? Infinity;

  // Goals and land are rare, deliberate choices: a player makes them before the
  // next round of farming, however busy the fields are (in a two-minute visit
  // the fields alone would take every action). The goal comes first: it is
  // cheap and asked for; land is bought with what is left.
  if (spec.followQuests !== false && questBuildAction(ctx)) return true;
  if (tryBuyLand(ctx, reserveForSeeds)) return true;

  // If food is urgent or no crops are growing, farm first; otherwise act on village goals/expansion before replanting.
  if (urgentFarm) {
    if (harvestOneRipe(ctx)) return true;
    if (fields.some((f) => !f.crop) && plantOneEmpty(ctx)) return true;
  }

  if (spec.followQuests !== false && questBuildAction(ctx)) return true;

  if (foodNeedLow && fields.length < 20 && fieldDef && state.coins >= fieldDef.cost + reserveForSeeds) {
    if (tryBuild(state, fieldDef.kind)) {
      ctx.totalActions++;
      return true;
    }
  }

  // Service/comfort checks for existing homes.
  const unhappy = findUnhappyHomes(state);
  if (spec.buildWater !== false && unhappy.noWater.length > 0) {
    const waterDef = bestUnlocked(catalog.waterProviders, state.level, state.coins - reserveForSeeds);
    if (waterDef) {
      const b = tryBuild(state, waterDef.kind, centroid(state, unhappy.noWater), unhappy.noWater, waterDef.waterRadius ?? 0);
      if (b) {
        ctx.totalActions++;
        return true;
      }
    }
  }

  if (spec.buildMarket !== false && unhappy.noMarket.length > 0) {
    const marketDef = bestUnlocked(catalog.marketProviders, state.level, state.coins - reserveForSeeds);
    if (marketDef) {
      const b = tryBuild(state, marketDef.kind, centroid(state, unhappy.noMarket), unhappy.noMarket, marketDef.marketRadius ?? 0);
      if (b) {
        ctx.totalActions++;
        return true;
      }
    }
  }

  if (spec.buildBeauty !== false && unhappy.lowBeauty.length > 0) {
    const anchor = centroid(state, unhappy.lowBeauty);
    const unlockedBeauty = unlockedBuildings(catalog.beautyProviders, state.level);
    let bestPick: { def: BuildingDef; x: number; y: number; eff: number; ratio: number } | null = null;
    for (const d of unlockedBeauty) {
      const spot = findBestBeautyPlacement(state, d, unhappy.lowBeauty, anchor);
      if (!spot) continue;
      const ratio = spot.effectiveBeauty / d.cost;
      if (
        !bestPick
        || ratio > bestPick.ratio + 1e-9
        || (Math.abs(ratio - bestPick.ratio) <= 1e-9 && (spot.effectiveBeauty > bestPick.eff || (spot.effectiveBeauty === bestPick.eff && d.w * d.h < bestPick.def.w * bestPick.def.h)))
      ) {
        bestPick = { def: d, x: spot.x, y: spot.y, eff: spot.effectiveBeauty, ratio };
      }
    }
    if (bestPick) {
      if (state.coins - reserveForSeeds >= bestPick.def.cost) {
        if (placeBuilding(state, bestPick.def.kind, bestPick.x, bestPick.y)) {
          ctx.totalActions++;
          return true;
        }
      } else if (state.happiness < 60) {
        // When village happiness is low, take the best affordable stopgap immediately.
        const affordable = unlockedBeauty.filter((d) => d.cost <= state.coins - reserveForSeeds);
        if (affordable.length > 0) {
          const fallback = affordable[0]!;
          const b = tryBuild(state, fallback.kind, anchor, unhappy.lowBeauty, fallback.beautyRadius ?? 0);
          if (b) {
            ctx.totalActions++;
            return true;
          }
        }
      }
    }
  }

  // Ensure a baseline of fields scaled with village size (at least 4 early, up to 16).
  const targetFields = Math.min(16, Math.max(4, Math.ceil(state.housing / 2)));
  if (fieldDef && fields.length < targetFields && state.coins >= fieldDef.cost + reserveForSeeds) {
    if (tryBuild(state, fieldDef.kind)) {
      ctx.totalActions++;
      return true;
    }
  }

  // Keep jobs >= housing. Build fields up to 20, then passive workplaces (workshop, bakery, school, tavern).
  if (state.jobs < state.housing) {
    if (fields.length < 20 && fieldDef && state.coins >= fieldDef.cost + reserveForSeeds) {
      if (tryBuild(state, fieldDef.kind)) {
        ctx.totalActions++;
        return true;
      }
    } else if (fields.length >= targetFields) {
      const passiveJobs = unlockedBuildings(catalog.jobProviders, state.level)
        .filter((d) => d.kind !== 'field' && !d.produce && !d.harvestBonus && !d.storage && !d.marketRadius && !d.waterRadius)
        .sort((a, b) => a.cost / (a.jobs ?? 1) - b.cost / (b.jobs ?? 1));
      const jobDef = passiveJobs[0];
      if (jobDef && state.coins >= jobDef.cost + reserveForSeeds && tryBuild(state, jobDef.kind)) {
        ctx.totalActions++;
        return true;
      }
    }
  }

  // Harvest bonus (e.g. windmill) up to MAX_HARVEST_BONUS.
  if (spec.buildBonus !== false && state.harvestBonus < MAX_HARVEST_BONUS && fields.length >= 6) {
    const bonusDef = bestUnlocked(catalog.harvestBonusProviders, state.level, state.coins - reserveForSeeds);
    if (bonusDef && countWindmillsBuilt(state, catalog) < maxWindmillsNeeded(catalog)) {
      if (tryBuild(state, bonusDef.kind)) {
        ctx.totalActions++;
        return true;
      }
    }
  }

  // Animal pens (data-driven from defs.ts `produce`): build up to 1 of each unlocked pen.
  if (spec.buildPens !== false && fields.length >= 4) {
    for (const penDef of unlockedBuildings(catalog.pens, state.level)) {
      if (countKind(state, penDef.kind) === 0 && state.coins - reserveForSeeds >= penDef.cost) {
        if (tryBuild(state, penDef.kind)) {
          ctx.totalActions++;
          return true;
        }
      }
    }
  }

  // Storage (e.g. barn): build up to 2 when population grows past base storage comfort margin.
  if (spec.buildStorage !== false && state.population >= 12 && state.storage < state.population * 12) {
    const storageDef = bestUnlocked(catalog.storageProviders, state.level, state.coins - reserveForSeeds);
    if (storageDef && countKind(state, storageDef.kind) < 2) {
      if (tryBuild(state, storageDef.kind)) {
        ctx.totalActions++;
        return true;
      }
    }
  }

  // Upgrade homes when existing homes are happy and filled (before just spamming more cottages at higher levels).
  const allHomesSatisfied =
    homes.length === 0 ||
    (homes.every((h) => h.residents >= (BUILDINGS[h.kind].housing ?? 0) - 1) && state.happiness >= 65);
  if (spec.upgradeHomes !== false && allHomesSatisfied && homes.length >= 3) {
    if (tryUpgradeOneHome(ctx, reserveForSeeds)) return true;
  }

      // Keep a sensible max of 12-16 fields, and only add more homes while < maxHomes.
  if (homes.length < maxHomes && allHomesSatisfied) {
    const homeDef = highestHousingUnlocked(catalog, state.level, state.coins - reserveForSeeds);
    if (homeDef) {
      if (tryBuildHome(state, homeDef, spec.buildWater !== false)) {
        ctx.totalActions++;
        return true;
      }
    }
  }

  // Finally, harvest ripe crops and replant empty fields, then tidy the storehouse.
  if (harvestOneRipe(ctx)) return true;
  if (fields.some((f) => !f.crop) && plantOneEmpty(ctx)) return true;
  return spec.trade !== false && tradeAction(ctx, true);
}

function takeCarelessAction(ctx: ActionCtx): boolean {
  const { state, catalog, spec } = ctx;
  const mode = spec.carelessMode ?? 'decor';

  if (mode === 'decor') {
    // Spends all coins on the cheapest non-productive buildable (e.g. path / tree).
    const waste = bestUnlocked(catalog.nonProductive, state.level, state.coins);
    if (waste && tryBuild(state, waste.kind)) {
      ctx.totalActions++;
      return true;
    }
    return false;
  }

  // 'churn' or 'salvage': buys cheapest unlocked building and immediately removes it, burning coins.
  if (!ctx.didChurn) {
    const waste = bestUnlocked(catalog.nonProductive, state.level, state.coins);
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

  // Salvage mode: after draining coins, tries to recover by clearing wild trees/rocks, then farming.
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
        questTimes.push({ index: q, text: QUESTS[q]?.text ?? `#${q}`, wallTime: state.time, activeTime });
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
    cropPlantCounts: {},
    didChurn: false,
    beforeOffline: false,
    activeTime: 0,
    orderSeen: new Map(),
    sessionLeft: Infinity,
    sheetTap: false,
    trade: {
      ordersFilled: 0, ordersDiscarded: 0, orderCoins: 0, soldCoins: 0,
      merchantSoldCoins: 0, merchantBoughtCoins: 0, merchantTrades: 0,
    },
    landTimes: [],
  };

  const levelTimes: LevelMark[] = [];
  const questTimes: QuestMark[] = [];
  const seenLevels = new Set<number>([state.level]);
  const seenQuests = new Set<number>();
  for (let q = 0; q < state.quest; q++) seenQuests.add(q);
  const snapshots: Snapshot[] = [recordSnapshot(state, 0)];
  let nextSnapshot = spec.snapshotEvery;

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

    // Step in fixed 0.1 s ticks during the active session.
    while (state.time + 1e-9 < sessionEnd) {
      stepEconomy(state, TICK);
      activeTime += TICK;
      ctx.activeTime = activeTime;
      actionCooldown -= TICK;
      lookCooldown -= TICK;

      const nearEndOfSession = !isContinuous && sessionEnd - state.time < 25;
      ctx.beforeOffline = nearEndOfSession;
      ctx.sessionLeft = isContinuous ? Infinity : sessionEnd - state.time;

      // Only look/harvest/act on human cadence.
      if (actionCooldown <= 0 && lookCooldown <= 0) {
        ctx.sheetTap = false;
        const acted = takeOneAction(ctx);
        if (acted) {
          // A button in an open sheet (fill, sell all, throw away) is quicker than finding a field on the map.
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

      if (state.time >= nextSnapshot) {
        snapshots.push(recordSnapshot(state, activeTime));
        while (nextSnapshot <= state.time) nextSnapshot += spec.snapshotEvery;
      }

      idleNoActionSeconds += TICK;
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

    // Away period via fastForward, matching src/main.ts.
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
      if (state.time >= nextSnapshot) {
        snapshots.push(recordSnapshot(state, activeTime));
        while (nextSnapshot <= state.time) nextSnapshot += spec.snapshotEvery;
      }
    }
  }

  snapshots.push(recordSnapshot(state, activeTime));
  if (endReason === 'horizon' && state.level >= MAX_LEVEL && state.quest >= QUESTS.length) {
    endReason = 'max_level_and_quests';
    endDetail = `Reached max level ${MAX_LEVEL} and completed all ${QUESTS.length} quests`;
  }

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
    finalPopulation: state.population,
    finalHousing: state.housing,
    finalHappiness: Math.round(state.happiness * 10) / 10,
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
    levelTimes,
    questTimes,
    landTimes: ctx.landTimes,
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

  // Probe 1: Spend all 400 coins buying and demolishing roads (cost 4, refund 2 -> -2 per cycle).
  probes.push(makeProbe(
    'churn_cheapest_item',
    'Repeatedly buy and remove the cheapest buildable (road) until coins drop below its cost.',
    (s, _wildIds, steps) => {
      const road = BUILDINGS.road;
      let cycles = 0;
      while (s.coins >= road.cost) {
        const b = tryBuild(s, 'road');
        if (!b) break;
        removeBuilding(s, b.id);
        cycles++;
      }
      steps.push(`Buy and remove road ${cycles} times (net ${road.cost - Math.floor(road.cost * 0.5)} coins lost per cycle).`);
    },
  ));

  // Probe 2: Build 3 cottages (360) + 10 roads (40), no well/market/field.
  probes.push(makeProbe(
    'homes_no_water_no_field',
    'Spend all coins on cottages and paths with no well or field (tests recovery via cottage demolition).',
    (s, _wildIds, steps) => {
      let cottages = 0;
      while (s.coins >= BUILDINGS.cottage.cost) {
        if (!tryBuild(s, 'cottage')) break;
        cottages++;
      }
      let roads = 0;
      while (s.coins >= BUILDINGS.road.cost) {
        if (!tryBuild(s, 'road')) break;
        roads++;
      }
      for (let i = 0; i < 1200; i++) stepEconomy(s, TICK);
      steps.push(`Build ${cottages} cottages, then ${roads} paths, wait 120s.`);
    },
  ));

  // Probe 3: Churn everything including ALL wild trees and rocks.
  probes.push(makeProbe(
    'churn_including_wild_trees',
    'Clear every wild tree/rock on the map and churn all coins through buy+remove.',
    (s, wildIds, steps) => {
      let wild = 0;
      while (removeWildBuilding(s, wildIds) !== null) wild++;
      let cycles = 0;
      while (s.coins >= BUILDINGS.road.cost) {
        const b = tryBuild(s, 'road');
        if (!b) break;
        removeBuilding(s, b.id);
        cycles++;
      }
      steps.push(`Remove all ${wild} wild trees/rocks, then buy and remove road ${cycles} times.`);
    },
  ));

  // Probe 4: Starve a cottage with all other needs met vs only Town Hall jobs.
  probes.push(makeProbe(
    'starvation_no_services',
    'Drain coins to 0 via road churn, build 1 cottage with no well/market/food, wait 300s.',
    (s, _wildIds, steps) => {
      const c = tryBuild(s, 'cottage');
      while (s.coins >= BUILDINGS.road.cost) {
        const r = tryBuild(s, 'road');
        if (!r) break;
        removeBuilding(s, r.id);
      }
      s.food = 0;
      if (c) c.residents = 0;
      for (let i = 0; i < 3000; i++) stepEconomy(s, TICK);
      steps.push('Build 1 cottage, churn remaining coins via road buy/remove, deplete food to 0, wait 300s.');
      steps.push(`Villager eat rate = 1 per ${EAT_SECONDS}s; happiness target without food/water/market is below move-in threshold.`);
    },
  ));

  // Probe 5: 1 empty field, 0 coins, 0 pop (player spent coins after placing a field).
  probes.push(makeProbe(
    'empty_field_zero_coins',
    'Place 1 field, churn remaining coins to 0 via road buy/remove (cannot afford wheat seed).',
    (s, _wildIds, steps) => {
      tryBuild(s, 'field');
      while (s.coins >= BUILDINGS.road.cost) {
        const r = tryBuild(s, 'road');
        if (!r) break;
        removeBuilding(s, r.id);
      }
      steps.push('Build 1 field, buy and remove road until coins < 4. Field refund (15) is still < field+wheat (34).');
    },
  ));

  return probes;
}

/** Formats the default strategy suite for Meadowmere pacing evaluation. */
export function defaultStrategies(activeHours: number, awayHours: number, apm: number): StrategySpec[] {
  const activeHorizon = activeHours * 3600;
  const awayHorizon = awayHours * 3600;
  return [
    {
      id: 'attentive',
      description: 'Follows quests, keeps water/market/beauty/jobs/food healthy, active play.',
      kind: 'attentive',
      maxHomes: 12,
      cropMode: 'surplus',
      session: {
        activeSeconds: activeHorizon,
        awaySchedule: [],
        horizonSeconds: activeHorizon,
        actionsPerMinute: apm,
        lookIntervalSeconds: 5,
      },
      snapshotEvery: 180,
    },
    {
      id: 'attentive_no_comfort',
      description: 'Same as attentive, but ignores beauty/decor (isolates comfort need).',
      kind: 'attentive',
      buildBeauty: false,
      maxHomes: 12,
      cropMode: 'surplus',
      session: {
        activeSeconds: activeHorizon,
        awaySchedule: [],
        horizonSeconds: activeHorizon,
        actionsPerMinute: apm,
        lookIntervalSeconds: 5,
      },
      snapshotEvery: 180,
    },
    {
      id: 'attentive_no_services',
      description: 'Same as attentive, but ignores water, market and beauty (isolates all service happiness).',
      kind: 'attentive',
      buildWater: false,
      buildMarket: false,
      buildBeauty: false,
      maxHomes: 12,
      cropMode: 'surplus',
      session: {
        activeSeconds: activeHorizon,
        awaySchedule: [],
        horizonSeconds: activeHorizon,
        actionsPerMinute: apm,
        lookIntervalSeconds: 5,
      },
      snapshotEvery: 180,
    },
    {
      id: 'greedy',
      description: 'Builds homes and fields as fast as coins allow; ignores water/market/beauty.',
      kind: 'greedy',
      cropMode: 'surplus',
      session: {
        activeSeconds: activeHorizon,
        awaySchedule: [],
        horizonSeconds: activeHorizon,
        actionsPerMinute: apm,
        lookIntervalSeconds: 5,
      },
      snapshotEvery: 180,
    },
    {
      id: 'farmer',
      description: 'Pure farmer: 0 homes, invests everything in fields and crops.',
      kind: 'farmer',
      maxHomes: 0,
      cropMode: 'surplus',
      session: {
        activeSeconds: activeHorizon,
        awaySchedule: [],
        horizonSeconds: activeHorizon,
        actionsPerMinute: apm,
        lookIntervalSeconds: 5,
      },
      snapshotEvery: 180,
    },
    {
      id: 'casual_30m',
      description: 'Plays 2 min, leaves 30 min (fastForward), repeats.',
      kind: 'attentive',
      maxHomes: 12,
      cropMode: 'balanced',
      offlineCropMode: 'surplus_harvest',
      session: {
        activeSeconds: 120,
        awaySchedule: [30 * 60],
        horizonSeconds: awayHorizon,
        actionsPerMinute: apm,
        lookIntervalSeconds: 5,
      },
      snapshotEvery: 6 * 3600,
    },
    {
      id: 'casual_120m',
      description: 'Plays 2 min, leaves 120 min (fastForward at cap), repeats.',
      kind: 'attentive',
      maxHomes: 12,
      cropMode: 'balanced',
      offlineCropMode: 'surplus_harvest',
      session: {
        activeSeconds: 120,
        awaySchedule: [120 * 60],
        horizonSeconds: awayHorizon,
        actionsPerMinute: apm,
        lookIntervalSeconds: 5,
      },
      snapshotEvery: 12 * 3600,
    },
    {
      id: 'casual_240m',
      description: `Plays 2 min, leaves 240 min (capped to ${MAX_OFFLINE_SECONDS / 60} min by fastForward), repeats.`,
      kind: 'attentive',
      maxHomes: 12,
      cropMode: 'balanced',
      offlineCropMode: 'surplus_harvest',
      session: {
        activeSeconds: 120,
        awaySchedule: [240 * 60],
        horizonSeconds: awayHorizon,
        actionsPerMinute: apm,
        lookIntervalSeconds: 5,
      },
      snapshotEvery: 12 * 3600,
    },
    {
      id: 'casual_mixed',
      description: 'Plays 2 min, leaves 30/60/120/240 min rotating, repeats.',
      kind: 'attentive',
      maxHomes: 12,
      cropMode: 'balanced',
      offlineCropMode: 'surplus_harvest',
      session: {
        activeSeconds: 120,
        awaySchedule: [30 * 60, 60 * 60, 120 * 60, 240 * 60],
        horizonSeconds: awayHorizon,
        actionsPerMinute: apm,
        lookIntervalSeconds: 5,
      },
      snapshotEvery: 12 * 3600,
    },
    {
      id: 'careless_decor',
      description: 'Spends all starting coins on cheapest non-productive decor/paths.',
      kind: 'careless',
      carelessMode: 'decor',
      cropMode: 'coins',
      session: {
        activeSeconds: 30 * 60,
        awaySchedule: [],
        horizonSeconds: 30 * 60,
        actionsPerMinute: apm,
        lookIntervalSeconds: 5,
      },
      snapshotEvery: 5 * 60,
    },
    {
      id: 'careless_churn',
      description: 'Buys and removes cheapest item repeatedly until broke (no wild tree clearing).',
      kind: 'careless',
      carelessMode: 'churn',
      cropMode: 'coins',
      session: {
        activeSeconds: 30 * 60,
        awaySchedule: [],
        horizonSeconds: 30 * 60,
        actionsPerMinute: apm,
        lookIntervalSeconds: 5,
      },
      snapshotEvery: 5 * 60,
    },
    {
      id: 'careless_salvage',
      description: 'Churns coins until broke, then clears wild trees/rocks to recover via farming.',
      kind: 'careless',
      carelessMode: 'salvage',
      cropMode: 'coins',
      session: {
        activeSeconds: 30 * 60,
        awaySchedule: [],
        horizonSeconds: 30 * 60,
        actionsPerMinute: apm,
        lookIntervalSeconds: 5,
      },
      snapshotEvery: 5 * 60,
    },
  ];
}

/**
 * Apples-to-apples crop comparison starting from a standardized farm at max level.
 * Returns one row per crop for active play and one for 2m-on/30m-off casual play.
 */
export function runCropComparison(
  catalog: Catalog,
  seed: number,
  apm: number,
): Array<{ crop: CropKind; mode: 'active_30m' | 'casual_30m_x4'; coinsDelta: number; foodDelta: number; xpDelta: number; harvested: number }> {
  const results: Array<{ crop: CropKind; mode: 'active_30m' | 'casual_30m_x4'; coinsDelta: number; foodDelta: number; xpDelta: number; harvested: number }> = [];

  for (const crop of catalog.crops) {
    for (const mode of ['active_30m', 'casual_30m_x4'] as const) {
      const s = newGame(seed);
      s.level = MAX_LEVEL;
      s.coins = 500;
      s.food = s.storage; // Full storage so surplus selling is included cleanly.
      const startCoins = s.coins;
      const startFood = s.food;
      const startXp = s.xp;
      // Place 4 fields for free comparison (no XP/coins delta).
      for (let i = 0; i < 4; i++) {
        const b = tryBuild(s, 'field');
        if (b) {
          s.coins += BUILDINGS.field.cost;
          s.xp -= BUILDINGS.field.xp;
        }
      }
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
      // Keep planted crops from triggering quest payouts inside benchmark.
      s.quest = QUESTS.length;
      const run = runStrategy(spec, catalog, seed, s);
      // Wait: if fields are still growing at horizon, don't count unharvested seed spend as income loss unfairly, just report raw delta.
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

export type CropBenchmarkRow = ReturnType<typeof runCropComparison>[number];
export { type Building };
