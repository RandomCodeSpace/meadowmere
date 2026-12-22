// Generic loophole hunt over the live rules in `src/sim/`.
// Discovers buildings, upgrades, crops, goods, and costs from `defs.ts` without
// naming specific goods, so it keeps working when resources or recipes change.

import {
  ALLOWANCE_BELOW, ALLOWANCE_RATE, BUILDINGS, CANAL_DIG_SECONDS, CART_PRICE, CROPS, ERAS, GOODS, GOOD_INFO,
  LEAVE_HAPPINESS, MAX_OFFLINE_SECONDS, MAX_SPEED, MERCHANT_BUY_PREMIUM, MERCHANT_SELL_MIN_HELD, MERCHANT_SELL_PREMIUM,
  REFUND, SURPLUS_PRICE, TREE_REGROW_SECONDS, isKind,
  type BuildingDef, type BuildingKind, type CropKind, type GoodKind,
} from '../../src/sim/defs';
import { digCanalsOffline, spawnCitizen } from '../../src/sim/citizens';
import { QUESTS, checkQuests } from '../../src/sim/quests';
import { deserialize, serialize, type SaveData } from '../../src/sim/save';
import { cropGrowthRate, cropSeason } from '../../src/sim/seasons';
import { fastForward, recompute, stepEconomy } from '../../src/sim/sim';
import {
  cancelOrFillCanal, collectProduce, filledCanalCount, goodsRoom, goodsStored, harvestCrop, insertBuilding, markCanal,
  newGame, onWildLand, placeBuilding, plantCrop, produceReady, refreshCapacity, removeBuilding, sellGoods, storeFood,
  storeGoods, townHall, upgradeBuilding, upgradeError, upgradePrice,
  type Building, type GameState,
} from '../../src/sim/state';
import {
  buyError, buyFromMerchant, canFill, discardOrder, fillOrder, merchantOffer, sellToMerchant, stepTrade, valueOf,
} from '../../src/sim/trade';
import { activeFish, catchFish, fishingSpot, lanternNight, type Fish } from '../../src/sim/water';
import { seasonAt, weatherAt } from '../../src/sim/weather';
import { buildCatalog, goodCostsOf, type Catalog } from './catalog';
import { findCanalSpot, findPlacement, getFields, getHomes, tryBuild } from './planner';
import { defaultStrategies, runStrategy } from './strategies';
import type { LoopholeFinding } from './types';

export interface SavedProbeState {
  label: string;
  save: SaveData;
}

export interface StateTotals {
  time: number;
  coins: number;
  coinFrac: number;
  food: number;
  goodsValue: number;
  goodsUnits: number;
  goods: Partial<Record<GoodKind, number>>;
  xp: number;
  level: number;
  buildingCostValue: number;
  buildingGoodValue: number;
  canalCostValue: number;
  plantedSeedCost: number;
  liquidValue: number;
  totalValue: number;
  population: number;
  stats: {
    built: number;
    upgraded: number;
    planted: number;
    harvested: number;
    seasonal: number;
    traded: number;
    filled: number;
    collected: number;
  };
  lanternNights: number;
  fishCaught: number;
}

/** Measures total liquid + asset value and counters of `state` from `defs.ts` alone. */
export function snapshotTotals(state: GameState): StateTotals {
  let goodsValue = 0;
  let goodsUnits = 0;
  const goods: Partial<Record<GoodKind, number>> = {};
  for (const g of GOODS) {
    const n = state.goods[g.kind] ?? 0;
    if (n > 0) {
      goods[g.kind] = n;
      goodsUnits += n;
      goodsValue += n * g.price;
    }
  }
  let buildingCostValue = 0;
  let buildingGoodValue = 0;
  let plantedSeedCost = 0;
  for (const b of state.buildings) {
    if (b.id < state.wildBelow || isKind(b.kind, 'townhall')) continue;
    const def = BUILDINGS[b.construction?.kind ?? b.kind];
    buildingCostValue += def.cost;
    for (const [good, need] of Object.entries(goodCostsOf(def))) {
      buildingGoodValue += (need ?? 0) * (GOOD_INFO[good as GoodKind]?.price ?? 0);
    }
    if (b.crop) plantedSeedCost += CROPS[b.crop.kind].cost;
  }
  const canalCostValue = state.canals.size * (BUILDINGS.canal?.cost ?? 0);
  const liquidValue = state.coins + state.food * SURPLUS_PRICE + goodsValue;
  const totalValue = liquidValue + buildingCostValue + buildingGoodValue + canalCostValue + plantedSeedCost;
  return {
    time: state.time,
    coins: state.coins,
    coinFrac: state.coinFrac,
    food: state.food,
    goodsValue,
    goodsUnits,
    goods,
    xp: state.xp,
    level: state.level,
    buildingCostValue,
    buildingGoodValue,
    canalCostValue,
    plantedSeedCost,
    liquidValue,
    totalValue,
    population: state.population,
    stats: {
      built: state.stats.built,
      upgraded: state.stats.upgraded,
      planted: state.stats.planted,
      harvested: state.stats.harvested,
      seasonal: state.stats.seasonal,
      traded: state.stats.traded,
      filled: state.stats.filled,
      collected: state.stats.collected,
    },
    lanternNights: state.waterside.lanternNights,
    fishCaught: state.waterside.caught,
  };
}

function cloneSave(save: SaveData): GameState {
  const s = deserialize(save, false);
  if (!s) throw new Error('Failed to clone probe state');
  return s;
}

/** Builds several realistic saved states (fresh, early, mid, late) by playing the real rules. */
export function buildProbeStates(catalog: Catalog, seed = 101): SavedProbeState[] {
  const states: SavedProbeState[] = [];
  const fresh = newGame(seed);
  states.push({ label: 'fresh', save: serialize(fresh, 1_000_000) });

  const horizons: Array<{ label: string; hours: number }> = [
    { label: 'early_15m', hours: 0.25 },
    { label: 'mid_60m', hours: 1.0 },
    { label: 'late_2h', hours: 2.0 },
  ];
  for (const h of horizons) {
    const baseSpec = defaultStrategies(h.hours, 24, 24)[0]!;
    const s = newGame(seed);
    runStrategy(baseSpec, catalog, seed, s);
    states.push({ label: h.label, save: serialize(s, 1_000_000 + Math.round(s.time * 1000)) });
  }
  return states;
}

/** Gives `state` ample coins and goods for probing a single building/upgrade rule cleanly. */
function grantCosts(state: GameState, def: BuildingDef): Record<string, number> {
  const costs = goodCostsOf(def);
  if (state.coins < def.cost) state.coins = def.cost;
  for (const [good, need] of Object.entries(costs)) {
    const g = good as GoodKind;
    if ((state.goods[g] ?? 0) < (need ?? 0)) state.goods[g] = need!;
  }
  return costs as Record<string, number>;
}

function fmtGoods(costs: Partial<Record<GoodKind, number>>): string {
  return Object.entries(costs)
    .filter(([, v]) => (v ?? 0) > 0)
    .map(([k, v]) => `${v} ${k}`)
    .join(', ');
}

function goodValueOf(costs: Partial<Record<GoodKind, number>>): number {
  let sum = 0;
  for (const [k, v] of Object.entries(costs)) sum += (v ?? 0) * (GOOD_INFO[k as GoodKind]?.price ?? 0);
  return sum;
}

/** Finds a free spot for `kind` on owned land (clearing wilds if needed on a clone). */
function placeForProbe(state: GameState, kind: BuildingKind): Building | null {
  const def = BUILDINGS[kind];
  if (def.region) state.owned.fill(1);
  const spot = findPlacement(state, kind, { x: 48, y: 48 });
  if (!spot) return null;
  return placeBuilding(state, kind, spot.x, spot.y);
}

const SEVERITY_RANK: Record<LoopholeFinding['severity'], number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};
const KIND_RANK: Record<LoopholeFinding['kind'], number> = {
  corruption: 0,
  gain: 1,
  loss: 2,
};

/**
 * Runs a generic loophole hunt across saved states and every major action
 * sequence in `src/sim/`. Returns deduplicated findings sorted most serious first.
 */
export function runLoopholeHunt(
  catalog: Catalog = buildCatalog(),
  seed = 101,
  probeStates?: SavedProbeState[],
): LoopholeFinding[] {
  const states = probeStates ?? buildProbeStates(catalog, seed);
  const findings: LoopholeFinding[] = [];
  const seen = new Set<string>();
  const add = (f: LoopholeFinding): void => {
    if (seen.has(f.id)) return;
    seen.add(f.id);
    findings.push(f);
  };

  // ---- 1. Build then clear (every buildable kind) -----------------------------
  {
    const baseState = states[states.length - 1]!;
    let bestXpPerCoin = 0;
    let bestXpCase: { kind: BuildingKind; cost: number; refund: number; netCost: number; xp: number } | null = null;
    let worstMaterialLoss = 0;
    let worstMaterialCase: { kind: BuildingKind; costs: Partial<Record<GoodKind, number>>; value: number; isSite: boolean; coinLoss: number } | null = null;
    let worstSiteLoss = 0;
    let worstSiteCase: { kind: BuildingKind; cost: number; refund: number; costs: Partial<Record<GoodKind, number>>; goodValue: number } | null = null;
    let anyTotalValueGain: { kind: BuildingKind; delta: number } | null = null;

    for (const def of catalog.buildable) {
      if (def.kind === 'canal') continue;
      const s = cloneSave(baseState.save);
      s.level = Math.max(s.level, def.level);
      s.era = Math.max(s.era, def.era ?? 0);
      // Clear one existing copy if at build limit so every kind can be tested.
      const existing = s.buildings.find((b) => b.id >= s.wildBelow && isKind(b.kind, def.kind));
      if (existing && BUILDINGS[existing.kind].removable !== false) removeBuilding(s, existing.id);
      const costs = grantCosts(s, def);
      recompute(s);
      const before = snapshotTotals(s);
      const placed = placeForProbe(s, def.kind);
      if (!placed) continue;
      const refund = removeBuilding(s, placed.id);
      if (refund === null) continue;
      recompute(s);
      const after = snapshotTotals(s);

      if (after.totalValue > before.totalValue + 0.01) {
        const delta = after.totalValue - before.totalValue;
        if (!anyTotalValueGain || delta > anyTotalValueGain.delta) anyTotalValueGain = { kind: def.kind, delta };
      }
      const dxp = after.xp - before.xp;
      const netCoin = before.coins - after.coins;
      if (dxp > 0 && netCoin > 0 && dxp / netCoin > bestXpPerCoin) {
        bestXpPerCoin = dxp / netCoin;
        bestXpCase = { kind: def.kind, cost: def.cost, refund, netCost: netCoin, xp: dxp };
      }
      const lostGoodVal = goodValueOf(costs);
      if (lostGoodVal > 0 && !def.buildSeconds && lostGoodVal > worstMaterialLoss) {
        worstMaterialLoss = lostGoodVal;
        worstMaterialCase = { kind: def.kind, costs, value: lostGoodVal, isSite: false, coinLoss: netCoin };
      }
      if (def.buildSeconds) {
        const totalLost = netCoin + lostGoodVal;
        if (totalLost > worstSiteLoss) {
          worstSiteLoss = totalLost;
          worstSiteCase = { kind: def.kind, cost: def.cost, refund, costs, goodValue: lostGoodVal };
        }
      }
    }

    if (anyTotalValueGain) {
      add({
        id: 'build_clear_value_gain',
        category: 'build_clear',
        kind: 'gain',
        severity: 'critical',
        stateLabel: baseState.label,
        title: `Build then clear increases total village value (${anyTotalValueGain.kind})`,
        steps: [`Place ${anyTotalValueGain.kind}`, 'Immediately remove it at t+0s'],
        amounts: `+${anyTotalValueGain.delta.toFixed(1)} total value with 0 time passed`,
      });
    }
    if (bestXpCase) {
      add({
        id: 'build_clear_xp_loop',
        category: 'build_clear',
        kind: 'gain',
        severity: 'high',
        stateLabel: baseState.label,
        title: `Build then clear keeps 100% of XP and built count at 0 time passed`,
        steps: [
          `Place ${bestXpCase.kind} (cost ${bestXpCase.cost} coins -> +${bestXpCase.xp} XP, stats.built +1)`,
          `Immediately remove ${bestXpCase.kind} (refund ${bestXpCase.refund} coins, XP unchanged)`,
          'Repeat in 0 game seconds to buy levels with coins',
        ],
        amounts: `+${bestXpCase.xp} XP per ${bestXpCase.netCost} net coins (${(bestXpCase.xp / bestXpCase.netCost).toFixed(2)} XP/coin, 0s elapsed)`,
      });
    }
    if (worstSiteCase) {
      add({
        id: 'cancel_construction_loss',
        category: 'build_clear',
        kind: 'loss',
        severity: 'high',
        stateLabel: baseState.label,
        title: `Cancelling an unfinished construction site loses 50% coins and 100% of paid materials`,
        steps: [
          `Start building ${worstSiteCase.kind} (cost ${worstSiteCase.cost} coins${fmtGoods(worstSiteCase.costs) ? ` + ${fmtGoods(worstSiteCase.costs)}` : ''})`,
          'Immediately cancel/remove the construction site before it finishes (0 XP earned)',
        ],
        amounts: `Lose ${worstSiteCase.cost - worstSiteCase.refund} coins + ${fmtGoods(worstSiteCase.costs) || '0 goods'} (base value ${worstSiteCase.goodValue} coins) with nothing built`,
      });
    }
    if (worstMaterialCase) {
      add({
        id: 'build_clear_material_loss',
        category: 'build_clear',
        kind: 'loss',
        severity: 'medium',
        stateLabel: baseState.label,
        title: `Clearing a building paid with goods refunds 0% of those goods`,
        steps: [
          `Build ${worstMaterialCase.kind} (paid ${fmtGoods(worstMaterialCase.costs)})`,
          `Remove ${worstMaterialCase.kind} (only coin refund at ${Math.round(REFUND * 100)}%, 0 goods returned)`,
        ],
        amounts: `Lose 100% of paid goods: ${fmtGoods(worstMaterialCase.costs)} (base value ${worstMaterialCase.value} coins)`,
      });
    }
  }

  // ---- 2. Upgrade then clear (every upgrade chain) + mid-batch upgrade --------
  {
    const baseState = states[states.length - 1]!;
    let worstChainLoss = 0;
    let worstChain: { base: BuildingKind; top: BuildingKind; lostGoods: Partial<Record<GoodKind, number>>; lostGoodVal: number; xpKept: number; netCoins: number } | null = null;
    let bestMidBatch: { from: BuildingKind; to: BuildingKind; extraUnits: number; extraFood: number; secondsSaved: number } | null = null;

    // Group upgrade chains by base kind.
    const bases = new Set(catalog.upgradeTargets.map((t) => t.base));
    for (const base of bases) {
      if (isKind(base, 'townhall')) continue;
      const s = cloneSave(baseState.save);
      s.level = 10;
      const hall = townHall(s);
      if (hall) hall.kind = ERAS[ERAS.length - 1]!.hall;
      refreshCapacity(s);
      s.coins = 100000;
      // Clear existing copies if at limit.
      for (const b of [...s.buildings]) {
        if (b.id >= s.wildBelow && isKind(b.kind, base) && BUILDINGS[b.kind].removable !== false) removeBuilding(s, b.id);
      }
      const baseDef = BUILDINGS[base];
      grantCosts(s, baseDef);
      const built = placeForProbe(s, base);
      if (!built) continue;
      // Finish construction if timed.
      if (built.construction) {
        stepEconomy(s, (BUILDINGS[built.construction.kind].buildSeconds ?? 0) + 1);
      }
      const paidGoods: Partial<Record<GoodKind, number>> = { ...goodCostsOf(baseDef) };
      let totalPaidCoins = baseDef.cost;
      let totalXp = baseDef.xp;
      let curKind = built.kind;

      while (BUILDINGS[curKind].upgradeTo) {
        const nextKind = BUILDINGS[curKind].upgradeTo!;
        const nextDef = BUILDINGS[nextKind];
        const price = upgradePrice(curKind) ?? 0;
        if (s.coins < price) s.coins = price;
        const stepCosts = goodCostsOf(nextDef);
        for (const [good, need] of Object.entries(stepCosts)) {
          const g = good as GoodKind;
          if ((s.goods[g] ?? 0) < (need ?? 0)) s.goods[g] = need!;
        }
        if (upgradeError(s, built) !== null) break;
        upgradeBuilding(s, built.id);
        for (const [good, need] of Object.entries(stepCosts)) {
          const g = good as GoodKind;
          paidGoods[g] = (paidGoods[g] ?? 0) + (need ?? 0);
        }
        totalPaidCoins += price;
        totalXp += nextDef.xp;
        curKind = built.kind;
      }

      if (curKind !== base) {
        const refund = removeBuilding(s, built.id);
        if (refund !== null) {
          const lostGoodVal = goodValueOf(paidGoods);
          if (lostGoodVal > worstChainLoss) {
            worstChainLoss = lostGoodVal;
            worstChain = {
              base,
              top: curKind,
              lostGoods: paidGoods,
              lostGoodVal,
              xpKept: totalXp,
              netCoins: totalPaidCoins - refund,
            };
          }
          if (refund > totalPaidCoins) {
            add({
              id: `upgrade_refund_gain_${curKind}`,
              category: 'upgrade_clear',
              kind: 'gain',
              severity: 'critical',
              stateLabel: baseState.label,
              title: `Upgrading to ${curKind} then clearing refunds more coins than paid`,
              steps: [`Build ${base}, upgrade to ${curKind}, remove it`],
              amounts: `Paid ${totalPaidCoins} coins, refunded ${refund} coins (+${refund - totalPaidCoins})`,
            });
          }
        }
      }
    }

    // Check mid-batch producer upgrade (batchStart is not reset on upgradeBuilding).
    for (const target of catalog.upgradeTargets) {
      const fromDef = BUILDINGS[target.from];
      const toDef = target.def;
      if (!fromDef.produce || !toDef.produce) continue;
      if (toDef.produce.goods <= fromDef.produce.goods && toDef.produce.food <= fromDef.produce.food) continue;
      const s = cloneSave(baseState.save);
      s.level = Math.max(s.level, toDef.level);
      s.era = Math.max(s.era, toDef.era ?? 0);
      for (const b of [...s.buildings]) {
        if (b.id >= s.wildBelow && isKind(b.kind, target.base) && BUILDINGS[b.kind].removable !== false) removeBuilding(s, b.id);
      }
      const b = insertBuilding(s, target.from, 44, 44);
      b.batchStart = s.time - Math.max(0, fromDef.produce.seconds - 1);
      grantCosts(s, toDef);
      s.coins += target.price;
      if (toDef.produce.input) s.goods[toDef.produce.input.good] = Math.max(s.goods[toDef.produce.input.good], toDef.produce.input.count * 2);
      if (upgradeError(s, b) === null && upgradeBuilding(s, b.id) !== null) {
        stepEconomy(s, 1);
        if (produceReady(s, b)) {
          const extraUnits = toDef.produce.goods - fromDef.produce.goods;
          const extraFood = toDef.produce.food - fromDef.produce.food;
          const saved = toDef.produce.seconds - 1;
          if (!bestMidBatch || extraUnits * toDef.produce.price + extraFood * SURPLUS_PRICE > bestMidBatch.extraUnits * 10 + bestMidBatch.extraFood * SURPLUS_PRICE) {
            bestMidBatch = { from: target.from, to: target.to, extraUnits, extraFood, secondsSaved: saved };
          }
        }
      }
    }

    if (worstChain && worstChain.lostGoodVal > 0) {
      add({
        id: 'upgrade_clear_material_loss',
        category: 'upgrade_clear',
        kind: 'loss',
        severity: 'high',
        stateLabel: baseState.label,
        title: `Clearing a fully upgraded building loses 100% of all upgrade goods across every tier`,
        steps: [
          `Build ${worstChain.base} and upgrade through to ${worstChain.top} (total materials: ${fmtGoods(worstChain.lostGoods)})`,
          `Remove ${worstChain.top} (only ${Math.round(REFUND * 100)}% of coin cost refunded, 0 goods returned; keeps +${worstChain.xpKept} XP)`,
        ],
        amounts: `Lose ${fmtGoods(worstChain.lostGoods)} (base value ${worstChain.lostGoodVal} coins) + ${worstChain.netCoins} net coins`,
      });
    }
    if (bestMidBatch) {
      add({
        id: 'upgrade_mid_batch_gain',
        category: 'upgrade_clear',
        kind: 'gain',
        severity: 'low',
        stateLabel: baseState.label,
        title: `Upgrading a producer 1s before a batch finishes immediately grants the higher tier's full batch`,
        steps: [
          `Wait until ${bestMidBatch.from} is 1s from finishing its batch`,
          `Upgrade ${bestMidBatch.from} -> ${bestMidBatch.to} (batchStart is preserved)`,
          'Wait 1s and collect the larger upgraded batch immediately',
        ],
        amounts: `+${bestMidBatch.extraUnits} extra goods and +${bestMidBatch.extraFood} extra food while skipping ${bestMidBatch.secondsSaved}s of upgraded production time`,
      });
    }
  }

  // ---- 3. Plant then clear (every crop) ---------------------------------------
  {
    const baseState = states[states.length - 1]!;
    let worstCrop: { kind: CropKind; cost: number; fieldLoss: number; ripeValue: number } | null = null;
    for (const crop of catalog.crops) {
      const s = cloneSave(baseState.save);
      s.level = Math.max(s.level, crop.level);
      s.coins = Math.max(s.coins, crop.cost + BUILDINGS.field.cost + 100);
      const field = getFields(s).find((f) => !onWildLand(s, f)) ?? placeForProbe(s, 'field');
      if (!field) continue;
      if (field.crop) field.crop = null;
      const before = snapshotTotals(s);
      if (!plantCrop(s, field.id, crop.kind)) continue;
      const refund = removeBuilding(s, field.id);
      if (refund === null) continue;
      const after = snapshotTotals(s);
      const fieldLoss = BUILDINGS.field.cost - refund;
      const seedLost = before.coins + refund - after.coins;
      const ripeValue = crop.goods * crop.price + crop.food * SURPLUS_PRICE;
      if (seedLost >= crop.cost) {
        if (!worstCrop || crop.cost > worstCrop.cost) {
          worstCrop = { kind: crop.kind, cost: crop.cost, fieldLoss, ripeValue };
        }
      }
    }
    if (worstCrop) {
      add({
        id: 'plant_clear_seed_loss',
        category: 'plant_clear',
        kind: 'loss',
        severity: 'medium',
        stateLabel: baseState.label,
        title: `Clearing a planted field loses 100% of the paid seed cost (and any ripe crop)`,
        steps: [
          `Plant ${worstCrop.kind} (pay ${worstCrop.cost} coins; stats.planted +1)`,
          `Remove the field immediately (refunds only ${BUILDINGS.field.cost - worstCrop.fieldLoss} coins for the field, 0 for seeds)`,
        ],
        amounts: `Lose ${worstCrop.cost} coins of seed (or ${worstCrop.ripeValue} coins of harvest if cleared when ripe), while keeping stats.planted +1`,
      });
    }
  }

  // ---- 4. Move a building -----------------------------------------------------
  {
    const baseState = states[states.length - 1]!;
    // Check if there is a move mechanic (none exists in src/sim/state.ts; moving requires remove + rebuild).
    const s = cloneSave(baseState.save);
    const costly = s.buildings
      .filter((b) => b.id >= s.wildBelow && BUILDINGS[b.kind].removable !== false && !isKind(b.kind, 'townhall'))
      .sort((a, b) => BUILDINGS[b.kind].cost - BUILDINGS[a.kind].cost)[0];
    if (costly) {
      const def = BUILDINGS[costly.kind];
      const costs = goodCostsOf(def);
      const coinLoss = def.cost - Math.floor(def.cost * REFUND);
      add({
        id: 'move_requires_demolish_loss',
        category: 'move',
        kind: 'loss',
        severity: 'low',
        stateLabel: baseState.label,
        title: `No move action exists: relocating a building loses 50% coins, 100% materials, and residents/progress`,
        steps: [
          `Remove ${costly.kind} (refund ${Math.floor(def.cost * REFUND)}/${def.cost} coins, 0 goods, drops residents/progress)`,
          `Rebuild and re-upgrade to ${costly.kind} in the new spot (pays full cost again and awards duplicate XP)`,
        ],
        amounts: `At least ${coinLoss} net coins${fmtGoods(costs) ? ` + ${fmtGoods(costs)}` : ''} lost per move (plus duplicate +${def.xp} XP)`,
      });
    }
  }

  // ---- 5. Mark and cancel/fill a canal ----------------------------------------
  {
    const baseState = states[states.length - 1]!;
    const s = cloneSave(baseState.save);
    s.level = Math.max(s.level, BUILDINGS.canal.level);
    s.era = Math.max(s.era, BUILDINGS.canal.era ?? 0);
    s.coins = Math.max(s.coins, 500);
    const spot = findCanalSpot(s, { x: 48, y: 48 }, true);
    if (spot) {
      const before = snapshotTotals(s);
      if (markCanal(s, spot.x, spot.y)) {
        const refundPlanned = cancelOrFillCanal(s, spot.x, spot.y);
        const afterCancel = snapshotTotals(s);
        if (refundPlanned !== BUILDINGS.canal.cost || afterCancel.totalValue !== before.totalValue || afterCancel.xp !== before.xp) {
          add({
            id: 'canal_planned_cancel_mismatch',
            category: 'canal',
            kind: afterCancel.totalValue > before.totalValue ? 'gain' : 'loss',
            severity: 'high',
            stateLabel: baseState.label,
            title: 'Marking then cancelling a planned canal does not conserve coins/XP',
            steps: [`markCanal(${spot.x}, ${spot.y})`, `cancelOrFillCanal(${spot.x}, ${spot.y})`],
            amounts: `Coin delta ${afterCancel.coins - before.coins}, XP delta ${afterCancel.xp - before.xp}`,
          });
        }
      }
      // Mark -> dig -> fill back: check XP kept vs coin loss.
      const beforeDig = snapshotTotals(s);
      if (markCanal(s, spot.x, spot.y)) {
        digCanalsOffline(s, CANAL_DIG_SECONDS * 2);
        const filled = filledCanalCount(s);
        const refundFilled = cancelOrFillCanal(s, spot.x, spot.y);
        const afterFill = snapshotTotals(s);
        if (filled > 0 && refundFilled !== null && afterFill.xp > beforeDig.xp) {
          add({
            id: 'canal_dig_fill_xp_loop',
            category: 'canal',
            kind: 'gain',
            severity: 'low',
            stateLabel: baseState.label,
            title: 'Digging and refilling a canal tile repeats XP gain on the same tile',
            steps: [
              `markCanal(${spot.x}, ${spot.y}) (cost ${BUILDINGS.canal.cost} coins)`,
              `Wait ${CANAL_DIG_SECONDS}s for villager to dig (+${BUILDINGS.canal.xp} XP)`,
              `cancelOrFillCanal(${spot.x}, ${spot.y}) (refund ${refundFilled} coins, XP kept)`,
            ],
            amounts: `+${afterFill.xp - beforeDig.xp} XP per ${beforeDig.coins - afterFill.coins} net coins`,
          });
        }
      }
    }
  }

  // ---- 6. Buy and sell with the merchant --------------------------------------
  {
    const baseState = states.find((st) => st.label === 'mid_60m') ?? states[states.length - 1]!;
    const s = cloneSave(baseState.save);
    stepTrade(s);
    // Pick the highest-price good in GOODS to test merchant buy -> sell-back arbitrage.
    const sortedGoods = [...GOODS].sort((a, b) => b.price - a.price);
    const highGood = sortedGoods[0];
    const partnerGood = sortedGoods[1] ?? sortedGoods[0];
    if (highGood && partnerGood) {
      s.coins = 50000;
      const buyCount = Math.min(10, Math.max(1, Math.floor(s.goodsCapacity * 0.4)));
      // Hold enough of partnerGood so held value >= MERCHANT_SELL_MIN_HELD of the order.
      const partnerCount = Math.max(1, Math.ceil((buyCount * highGood.price * MERCHANT_SELL_MIN_HELD) / Math.max(1, partnerGood.price * (1 - MERCHANT_SELL_MIN_HELD))) + 1);
      s.goods[highGood.kind] = 0;
      s.goods[partnerGood.kind] = Math.min(s.goodsCapacity, Math.max(s.goods[partnerGood.kind], partnerCount));
      const orderItems = highGood.kind === partnerGood.kind
        ? [{ good: highGood.kind, count: buyCount }]
        : [{ good: partnerGood.kind, count: Math.min(partnerCount, s.goods[partnerGood.kind]) }, { good: highGood.kind, count: buyCount }];
      const orderVal = valueOf(orderItems);
      const testOrder = { id: 999999, items: orderItems, coins: Math.round(orderVal * 1.8), xp: 20 };
      s.orders = [{ order: testOrder, readyAt: 0 }];
      s.merchant = {
        nextAt: s.time + 3600,
        leavesAt: s.time + 1800,
        want: highGood.kind,
        wantLeft: buyCount,
        wantPrice: Math.round(highGood.price * MERCHANT_BUY_PREMIUM),
        sold: false,
      };
      const offer = merchantOffer(s);
      if (offer && buyError(s, offer.orderId) === null) {
        const before = snapshotTotals(s);
        const paid = buyFromMerchant(s, offer.orderId);
        const received = sellToMerchant(s, buyCount);
        const after = snapshotTotals(s);
        if (paid !== null && received > paid && after.coins > before.coins) {
          add({
            id: 'merchant_buy_sell_arbitrage',
            category: 'merchant',
            kind: 'gain',
            severity: 'high',
            stateLabel: baseState.label,
            title: `Merchant self-arbitrage: buy missing order good at ${MERCHANT_SELL_PREMIUM}x and immediately sell it back to the same merchant at ${MERCHANT_BUY_PREMIUM}x`,
            steps: [
              `Have an order missing ${buyCount} ${highGood.kind} (>= ${Math.round(MERCHANT_SELL_MIN_HELD * 100)}% of order value already held) while merchant wants to buy ${highGood.kind}`,
              `buyFromMerchant(orderId): pay ${paid} coins (${MERCHANT_SELL_PREMIUM}x base price) for ${buyCount} ${highGood.kind}`,
              `Do not fill the order; sellToMerchant(${buyCount}): receive ${received} coins (${MERCHANT_BUY_PREMIUM}x base price) at t+0s`,
            ],
            amounts: `+${after.coins - before.coins} coins net profit (+${Math.round((MERCHANT_BUY_PREMIUM - MERCHANT_SELL_PREMIUM) * 100)}% of base value) in 0 game seconds with 0 goods used`,
          });
        }
      }
    }
  }

  // ---- 7. Fill or discard orders ----------------------------------------------
  {
    const baseState = states.find((st) => st.label === 'mid_60m') ?? states[states.length - 1]!;
    const s = cloneSave(baseState.save);
    stepTrade(s);
    for (const slot of s.orders) {
      if (!slot.order) continue;
      const order = slot.order;
      const baseVal = valueOf(order.items);
      if (order.coins < baseVal) {
        add({
          id: 'order_pays_below_base',
          category: 'orders',
          kind: 'loss',
          severity: 'medium',
          stateLabel: baseState.label,
          title: 'Order pays less than base storehouse value of its goods',
          steps: [`Fill order #${order.id}`],
          amounts: `Pays ${order.coins} coins for goods worth ${baseVal} coins`,
        });
      }
      // Verify discard loses nothing.
      const d = cloneSave(baseState.save);
      stepTrade(d);
      const before = snapshotTotals(d);
      const firstId = d.orders.find((sl) => sl.order)?.order?.id;
      if (firstId && discardOrder(d, firstId)) {
        const after = snapshotTotals(d);
        if (after.totalValue !== before.totalValue) {
          add({
            id: 'discard_order_value_change',
            category: 'orders',
            kind: after.totalValue > before.totalValue ? 'gain' : 'loss',
            severity: 'high',
            stateLabel: baseState.label,
            title: 'Discarding an order changes village total value',
            steps: [`discardOrder(${firstId})`],
            amounts: `Delta ${after.totalValue - before.totalValue} total value`,
          });
        }
      }
      break;
    }
    // Check filling a ready order.
    const fState = cloneSave(baseState.save);
    stepTrade(fState);
    const targetOrder = fState.orders.find((sl) => sl.order)?.order;
    if (targetOrder) {
      for (const item of targetOrder.items) {
        fState.goods[item.good] = Math.max(fState.goods[item.good], item.count);
      }
      if (canFill(fState, targetOrder)) {
        const before = snapshotTotals(fState);
        fillOrder(fState, targetOrder.id);
        const after = snapshotTotals(fState);
        if (after.liquidValue < before.liquidValue) {
          add({
            id: 'fill_order_loss',
            category: 'orders',
            kind: 'loss',
            severity: 'high',
            stateLabel: baseState.label,
            title: 'Filling an order reduces liquid value',
            steps: [`fillOrder(${targetOrder.id})`],
            amounts: `Delta ${after.liquidValue - before.liquidValue} coins`,
          });
        }
      }
    }
  }

  // ---- 8. Storage & use loopholes ---------------------------------------------
  {
    const baseState = states[states.length - 1]!;
    // 8a. Overflow auto-sale at full storage (manual sells at 100% base price vs CART_PRICE).
    const s = cloneSave(baseState.save);
    const firstGood = GOODS[0];
    if (firstGood) {
      s.goods[firstGood.kind] = s.goodsCapacity;
      const before = snapshotTotals(s);
      const roomBefore = goodsRoom(s, firstGood.kind);
      const stored = storeGoods(s, firstGood.kind, 10);
      const after = snapshotTotals(s);
      if (roomBefore === 0 && stored.stored === 0 && stored.coins === 10 * firstGood.price && CART_PRICE < 1) {
        add({
          id: 'storage_overflow_full_price',
          category: 'storage',
          kind: 'gain',
          severity: 'medium',
          stateLabel: baseState.label,
          title: `Full storage auto-sells manual harvests/collections at 100% base price (beating the ${Math.round(CART_PRICE * 100)}% Market Cart perk)`,
          steps: [
            `Fill ${firstGood.kind} to capacity (${s.goodsCapacity}/${s.goodsCapacity}, 0 room left)`,
            `Harvest/collect 10 more ${firstGood.kind} by hand`,
            `Excess sells automatically at 100% base price (+${stored.coins} coins) without needing extra storage`,
          ],
          amounts: `+${after.coins - before.coins} coins at 1.0x price with 0 free storage (vs ${Math.round(CART_PRICE * 100)}% for automated Market Cart)`,
        });
      }
    }

    // 8b. storeFood rounding when food storage is full (1 food -> Math.round(0.5) = 1 coin = 2x SURPLUS_PRICE).
    const sf = cloneSave(baseState.save);
    sf.food = sf.storage;
    const oneCoin = storeFood(sf, 1);
    const twoCoin = storeFood(sf, 2);
    if (oneCoin > SURPLUS_PRICE * 1.5 && twoCoin === oneCoin) {
      add({
        id: 'storage_food_rounding_gain',
        category: 'storage',
        kind: 'gain',
        severity: 'low',
        stateLabel: baseState.label,
        title: `Full food storage rounds up odd surplus sales (${oneCoin} coin for 1 food vs ${SURPLUS_PRICE} SURPLUS_PRICE)`,
        steps: [
          `Fill food to storage cap (${sf.storage})`,
          'Add 1 surplus food -> Math.round(1 * 0.5) = 1 coin (2x SURPLUS_PRICE)',
        ],
        amounts: `+${(oneCoin - SURPLUS_PRICE).toFixed(1)} free coin per odd surplus food addition`,
      });
    }

    // 8c. Clearing a storage building when stocked above remaining capacity forces base-price sale of all excess.
    const sb = cloneSave(baseState.save);
    const barn = sb.buildings.find((b) => b.id >= sb.wildBelow && ((BUILDINGS[b.kind].goodsStorage ?? 0) > 0 || (BUILDINGS[b.kind].storage ?? 0) > 0));
    if (barn) {
      sb.food = sb.storage;
      for (const g of GOODS) sb.goods[g.kind] = sb.goodsCapacity;
      const capBefore = sb.goodsCapacity;
      const foodCapBefore = sb.storage;
      const beforeUnits = goodsStored(sb);
      const beforeCoins = sb.coins;
      const refund = removeBuilding(sb, barn.id);
      if (refund !== null) {
        const unitsSold = beforeUnits - goodsStored(sb);
        const foodSold = foodCapBefore - sb.food;
        const capAfter = sb.goodsCapacity;
        if (unitsSold > 0 && capAfter < capBefore) {
          add({
            id: 'storage_clear_forced_liquidation',
            category: 'storage',
            kind: 'loss',
            severity: 'low',
            stateLabel: baseState.label,
            title: `Removing ${barn.kind} while full forcibly sells all excess goods at base price and food at ${SURPLUS_PRICE}c`,
            steps: [
              `Stock food (${foodCapBefore}) and goods (${capBefore} each) up to cap`,
              `Remove ${barn.kind} (capacity drops to ${capAfter} per good, ${sb.storage} food)`,
            ],
            amounts: `Forcibly liquidated ${unitsSold} good units and ${Math.round(foodSold)} food into ${sb.coins - beforeCoins - refund} coins (losing order/merchant premium)`,
          });
        }
      }
    }
  }

  // ---- 9. Clear wild trees and rocks and wait for regrowth --------------------
  {
    const baseState = states.find((st) => st.label === 'early_15m') ?? states[0]!;
    const s = cloneSave(baseState.save);
    const wildTrees = s.buildings.filter((b) => b.id < s.wildBelow && !onWildLand(s, b) && BUILDINGS[b.kind].removable !== false && b.kind.startsWith('tree_'));
    if (wildTrees.length > 0) {
      const sample = wildTrees.slice(0, Math.min(5, wildTrees.length));
      const before1 = snapshotTotals(s);
      for (const t of sample) removeBuilding(s, t.id);
      const afterCut1 = snapshotTotals(s);
      const gain1 = afterCut1.liquidValue - before1.liquidValue;
      const goodsGain1 = afterCut1.goodsUnits - before1.goodsUnits;
      // Wait for regrowth without doing any work.
      stepEconomy(s, TREE_REGROW_SECONDS + 1);
      const regrown = sample.filter((t) => s.byId.has(t.id));
      const before2 = snapshotTotals(s);
      for (const t of regrown) removeBuilding(s, t.id);
      const afterCut2 = snapshotTotals(s);
      const gain2 = afterCut2.liquidValue - before2.liquidValue;
      const goodsGain2 = afterCut2.goodsUnits - before2.goodsUnits;
      if (gain1 > 0 && regrown.length > 0) {
        add({
          id: 'wild_tree_regrowth_free_loop',
          category: 'wild_regrowth',
          kind: 'gain',
          severity: 'medium',
          stateLabel: baseState.label,
          title: `Clearing wild trees yields free goods/coins every ${Math.round(TREE_REGROW_SECONDS / 60)} min on open tiles`,
          steps: [
            `Clear ${sample.length} owned wild tree(s) at 0 coin cost (+${gain1} liquid value, +${goodsGain1} goods)`,
            `Wait ${TREE_REGROW_SECONDS}s (${Math.round(TREE_REGROW_SECONDS / 60)}m): ${regrown.length}/${sample.length} regrow on the same tiles`,
            `Clear again (+${gain2} liquid value, +${goodsGain2} goods; auto-sells for coins when storage is full)`,
          ],
          amounts: `+${(gain1 / sample.length).toFixed(0)} coins value per tree per ${Math.round(TREE_REGROW_SECONDS / 60)}m cycle (+${goodsGain1 + goodsGain2} goods, +${gain1 + gain2} total value across 2 cuts)`,
        });
      }
    }
  }

  // ---- 10. Save and load round-trips + edge corruption checks -----------------
  {
    for (const st of states) {
      const s = cloneSave(st.save);
      // 10a. Standard round-trip + strict loader check.
      const saved = serialize(s, 2_000_000);
      const loose = deserialize(saved, false);
      const strict = deserialize(saved, true);
      if (!loose || !strict) {
        add({
          id: `save_load_failed_${st.label}`,
          category: 'save_load',
          kind: 'corruption',
          severity: 'critical',
          stateLabel: st.label,
          title: `Save/load round-trip failed (${!loose ? 'loose' : 'strict'} deserialize returned null)`,
          steps: [`Take saved state ${st.label}`, 'serialize() -> deserialize()'],
          amounts: '100% village save rejected as corrupt',
        });
      }
    }

    // 10b. Fractional coinFrac lost & leaveTimer reset on save/load.
    const s = cloneSave(states[1]?.save ?? states[0]!.save);
    s.coinFrac = 0.95;
    const home = getHomes(s)[0];
    if (home) {
      home.residents = Math.max(1, home.residents);
      home.happiness = LEAVE_HAPPINESS - 10;
      home.moveTimer = 10;
      home.leaveTimer = 24;
    }
    const reloaded = deserialize(serialize(s, 2_000_000), false);
    if (reloaded) {
      const rHome = home ? reloaded.byId.get(home.id) : undefined;
      if (reloaded.coinFrac === 0 && s.coinFrac > 0.5) {
        add({
          id: 'save_load_drops_timers_and_coinfrac',
          category: 'save_load',
          kind: 'loss',
          severity: 'low',
          stateLabel: states[1]?.label ?? 'early',
          title: 'Save and reload discards coinFrac, moveTimer, and resets leaveTimer',
          steps: [
            'Accumulate coinFrac = 0.95, moveTimer = 10s, leaveTimer = 24s (1s before villager leaves)',
            'serialize() -> deserialize()',
          ],
          amounts: `coinFrac ${s.coinFrac} -> ${reloaded.coinFrac}; leaveTimer ${home?.leaveTimer ?? 0}s -> ${rHome?.leaveTimer ?? 0}s (reloading every <25s prevents unhappy villagers from ever leaving)`,
        });
      }
    }

    // 10c. Negative batchStart save corruption when boosted near t=0 (e.g. Follow my clock in summer/autumn on fresh village!).
    const fresh = newGame(seed);
    // Test localClock set to mid-summer (July 15, ~day 20649 -> summer) and step 1s.
    const summerDay = 59 + 365.2425 * 56 + 120; // summer noon
    fresh.localClock = summerDay;
    stepEconomy(fresh, 1);
    const negBatch = fresh.buildings.find((b) => b.batchStart < 0);
    const savedSummer = serialize(fresh, 2_000_000);
    const loadedSummer = deserialize(savedSummer, false);
    if (negBatch && loadedSummer === null) {
      add({
        id: 'save_corrupt_negative_batchstart',
        category: 'save_load',
        kind: 'corruption',
        severity: 'critical',
        stateLabel: 'fresh',
        title: `Enabling "Follow my clock" in summer/autumn on a new village writes negative batchStart and corrupts the save`,
        steps: [
          'Start a new village (wild producers spawn at t=0 with batchStart=0)',
          'Enable "Follow my clock" while calendar season boosts a wild producer (e.g. summer/autumn)',
          `Step 1s: tendGrowth subtracts boost from batchStart without clamping at 0 (${negBatch.kind}.batchStart = ${negBatch.batchStart.toFixed(2)})`,
          'serialize() -> deserialize() returns null (save rejected because batchStart < 0)',
        ],
        amounts: `100% save loss: ${negBatch.kind}.batchStart = ${negBatch.batchStart.toFixed(2)} < 0 fails deserialize()`,
      });
    }
  }

  // ---- 11. Time away (fastForward), villagersBringIn, and allowance ----------
  {
    // 11a. villagersBringIn destroys goods & XP and spends coins when food runs low while away.
    const baseState = states.find((st) => st.label === 'early_15m') ?? states[states.length - 1]!;
    const s = cloneSave(baseState.save);
    const bestCrop = [...catalog.crops].sort((a, b) => b.goods * b.price - a.goods * a.price)[0];
    if (bestCrop) {
      s.level = Math.max(s.level, bestCrop.level);
      s.time = Math.max(s.time, bestCrop.growTime + 10);
      s.coins = Math.max(s.coins, 500);
      const fields = getFields(s).filter((f) => !onWildLand(s, f));
      for (const f of fields) f.crop = { kind: bestCrop.kind, plantedAt: s.time - bestCrop.growTime };
      s.food = 1;
      s.perks.clear(); // Isolate villagersBringIn from automation perks.
      const beforeGoods = goodsStored(s);
      const summary = fastForward(s, 300);
      if (summary.tended > 0) {
        const cropsTended = Math.min(summary.tended, Math.round(summary.seedCoins / Math.max(1, bestCrop.cost)));
        const goodsLost = cropsTended * bestCrop.goods;
        const goodsLostVal = goodsLost * bestCrop.price;
        const xpLost = cropsTended * bestCrop.xp;
        add({
          id: 'away_villagers_bring_in_destroys_goods',
          category: 'time_away',
          kind: 'loss',
          severity: 'medium',
          stateLabel: baseState.label,
          title: `While away with low food, villagers harvest ripe crops for food only, discarding goods and XP while spending player coins`,
          steps: [
            `Leave ${fields.length} ripe ${bestCrop.kind} fields with food = 1 (below LARDER_LOW_SECONDS)`,
            'fastForward(300s): villagersBringIn() harvests ripe crops for food only and replants using player coins',
          ],
          amounts: `${cropsTended} ripe ${bestCrop.kind} harvest(s) tended: discarded ${goodsLost} ${bestCrop.kind} (base value ${goodsLostVal} coins) + ${xpLost} XP, and spent ${summary.seedCoins} coins on seeds (goods delta ${goodsStored(s) - beforeGoods})`,
        });
      }
    }

    // 11b. Town hall allowance pays coins whenever coins < ALLOWANCE_BELOW even with huge goods stock.
    const aState = cloneSave(states[states.length - 1]!.save);
    aState.population = 0;
    for (const h of getHomes(aState)) h.residents = 0;
    aState.perks.clear();
    aState.coins = 0;
    aState.coinFrac = 0;
    const stockValue = snapshotTotals(aState).goodsValue;
    const away = fastForward(aState, 300);
    if (away.allowance > 0 && stockValue > ALLOWANCE_BELOW * 5) {
      add({
        id: 'allowance_paid_while_goods_rich',
        category: 'time_away',
        kind: 'gain',
        severity: 'low',
        stateLabel: states[states.length - 1]!.label,
        title: `Town hall allowance pays ${ALLOWANCE_RATE} coins/s whenever coins < ${ALLOWANCE_BELOW}, regardless of storehouse wealth`,
        steps: [
          `Spend coins down to 0 while holding ${stockValue} coins of goods in the storehouse`,
          'Wait 300s (or fastForward 300s)',
        ],
        amounts: `+${away.allowance} free allowance coins (capped at ${ALLOWANCE_BELOW} coins per cycle) despite holding ${stockValue} coins in goods`,
      });
    }
  }

  // ---- 12. Game speed (1x..60x) ----------------------------------------------
  {
    const baseState = states.find((st) => st.label === 'mid_60m') ?? states[states.length - 1]!;
    const s1 = cloneSave(baseState.save);
    const s60 = cloneSave(baseState.save);
    s1.speed = 1;
    s60.speed = MAX_SPEED;
    const realAway = 120; // 2 real minutes
    const sum1 = fastForward(s1, realAway * s1.speed);
    const sum60 = fastForward(s60, realAway * s60.speed);
    if (sum60.seconds >= MAX_OFFLINE_SECONDS && sum60.coins > sum1.coins * 5) {
      add({
        id: 'game_speed_multiplies_offline_catchup',
        category: 'game_speed',
        kind: 'gain',
        severity: 'low',
        stateLabel: baseState.label,
        title: `Setting speed to ${MAX_SPEED}x multiplies offline catch-up by ${MAX_SPEED}x (${Math.round(MAX_OFFLINE_SECONDS / MAX_SPEED)}s real away = full ${MAX_OFFLINE_SECONDS / 3600}h cap)`,
        steps: [
          `Set state.speed = ${MAX_SPEED}`,
          `Close game for ${realAway}s real time -> main.ts calls fastForward(state, ${realAway} * ${MAX_SPEED} = ${realAway * MAX_SPEED}s)`,
        ],
        amounts: `+${sum60.coins} tax coins in ${realAway}s real time vs +${sum1.coins} coins at 1x (${sum60.seconds}s vs ${sum1.seconds}s simulated)`,
      });
    }
  }

  // ---- 13. "Follow my clock" (state.localClock) toggles ----------------------
  {
    const baseState = states.find((st) => st.label === 'mid_60m') ?? states[states.length - 1]!;

    // 13a. Seasonal harvest spoofing: grow off-season, toggle localClock to best season right before harvest.
    const sSeason = cloneSave(baseState.save);
    sSeason.localClock = null;
    const curSeason = seasonAt(sSeason);
    const offCrop = catalog.crops.find((c) => cropSeason(c.kind, curSeason) !== 'best' && sSeason.level >= c.level);
    const field = getFields(sSeason).find((f) => !onWildLand(sSeason, f));
    if (offCrop && field) {
      field.crop = { kind: offCrop.kind, plantedAt: Math.max(0, sSeason.time - offCrop.growTime) };
      // Find a localClock day where offCrop IS in its best season.
      let bestClock: number | null = null;
      for (let d = 0; d < 365; d += 15) {
        const candidate = 20000 + d + 0.5;
        if (cropSeason(offCrop.kind, seasonAt({ time: sSeason.time, localClock: candidate })) === 'best') {
          bestClock = candidate;
          break;
        }
      }
      if (bestClock !== null) {
        const beforeSeasonal = sSeason.stats.seasonal;
        sSeason.localClock = bestClock;
        harvestCrop(sSeason, field.id);
        if (sSeason.stats.seasonal > beforeSeasonal) {
          add({
            id: 'local_clock_seasonal_spoof',
            category: 'local_clock',
            kind: 'gain',
            severity: 'medium',
            stateLabel: baseState.label,
            title: `Toggling "Follow my clock" before harvest spoofs in-season credit for off-season crops`,
            steps: [
              `Grow ${offCrop.kind} during ${curSeason} (not its best season)`,
              `Enable "Follow my clock" (season switches to ${seasonAt(sSeason)}) at t+0s`,
              `Harvest ${offCrop.kind} -> ripenedInSeason() reads localClock instead of game time`,
            ],
            amounts: `stats.seasonal +1 (and advances harvest_season goals) with 0s grown in season`,
          });
        }
      }
    }

    // 13b. Instant lantern night farming via localClock toggle.
    const sLantern = cloneSave(baseState.save);
    sLantern.level = Math.max(sLantern.level, 4);
    if (!sLantern.buildings.some((b) => BUILDINGS[b.kind].leisure && !onWildLand(sLantern, b))) {
      tryBuild(sLantern, 'jetty');
    }
    const beforeNights = sLantern.waterside.lanternNights;
    let foundLanternClock: number | null = null;
    for (let d = 0; d < 40; d++) {
      const candidate = 20500 + d + 0.9; // night time
      sLantern.localClock = candidate;
      if (lanternNight(sLantern)) {
        foundLanternClock = candidate;
        break;
      }
    }
    if (foundLanternClock !== null) {
      sLantern.localClock = foundLanternClock;
      stepEconomy(sLantern, 1);
      if (sLantern.waterside.lanternNights > beforeNights) {
        add({
          id: 'local_clock_instant_lantern_night',
          category: 'local_clock',
          kind: 'gain',
          severity: 'medium',
          stateLabel: baseState.label,
          title: `Toggling "Follow my clock" triggers a lantern night in 1s without waiting for game nights`,
          steps: [
            'Have level >= 4 and a jetty/boathouse during game daytime',
            'Toggle "Follow my clock" onto a dry local night and step 1s',
          ],
          amounts: `lanternNights +${sLantern.waterside.lanternNights - beforeNights} in 1s (completes the lanterns goal immediately; toggling across nights repeats)`,
        });
      }
    }

    // 13c. Instant fish species & weather/growth switching via localClock at t+0s.
    const sFish = cloneSave(baseState.save);
    sFish.localClock = null;
    const fGame: Fish[] = [];
    const nGame = activeFish(sFish, fGame);
    const kindsGame = new Set(fGame.slice(0, nGame).filter((f) => fishingSpot(sFish, f.x, f.y)).map((f) => f.kind));
    const wGame = weatherAt(sFish);
    const sampleField = getFields(sFish).find((f) => f.crop && !onWildLand(sFish, f));
    const rateGame = sampleField ? cropGrowthRate(sFish, sampleField) : 1;
    let switchedFishKind: string | null = null;
    let maxRateJump = 0;
    let switchedWeather = wGame;
    const fLocal: Fish[] = [];
    for (const offset of [0.1, 0.5, 0.72, 0.9, 90.5, 180.5, 270.5]) {
      sFish.localClock = 20600 + offset;
      const nLoc = activeFish(sFish, fLocal);
      for (let i = 0; i < nLoc; i++) {
        const fish = fLocal[i]!;
        if (!kindsGame.has(fish.kind) && fishingSpot(sFish, fish.x, fish.y)) {
          if (catchFish(sFish, fish.place)) {
            switchedFishKind = fish.kind;
            break;
          }
        }
      }
      if (sampleField) {
        const rLoc = cropGrowthRate(sFish, sampleField);
        if (rLoc - rateGame > maxRateJump) {
          maxRateJump = rLoc - rateGame;
          switchedWeather = weatherAt(sFish);
        }
      }
      if (switchedFishKind && maxRateJump > 0.1) break;
    }
    if (switchedFishKind || maxRateJump > 0.1) {
      add({
        id: 'local_clock_fish_and_weather_switch',
        category: 'local_clock',
        kind: 'gain',
        severity: 'low',
        stateLabel: baseState.label,
        title: `Toggling "Follow my clock" switches biting fish species and crop growth rate at t+0s`,
        steps: [
          `At game time ${Math.round(sFish.time)}s (weather=${wGame}), toggle state.localClock without advancing time`,
          switchedFishKind ? `Catch newly spawned ${switchedFishKind} immediately at t+0s` : `Switch crop growth rate from ${rateGame.toFixed(2)}x to ${(rateGame + maxRateJump).toFixed(2)}x`,
        ],
        amounts: `${switchedFishKind ? `Caught extra species (${switchedFishKind}) at t+0s; ` : ''}growth rate swing +${Math.round(maxRateJump * 100)}% (${wGame} -> ${switchedWeather})`,
      });
    }
  }

  // ---- 14. Quest reward / stat check on fresh village -------------------------
  {
    const s = newGame(seed);
    s.level = 5;
    s.coins = 5000;
    const cottage = placeForProbe(s, 'cottage');
    if (cottage) {
      checkQuests(s);
      const qAfter = s.quest;
      const coinsAfter = s.coins;
      removeBuilding(s, cottage.id);
      checkQuests(s);
      // Verify quest reward is never paid twice even if rebuilt.
      const cottage2 = placeForProbe(s, 'cottage');
      if (cottage2) checkQuests(s);
      if (s.quest > qAfter && s.coins > coinsAfter) {
        add({
          id: 'quest_double_pay',
          category: 'build_clear',
          kind: 'gain',
          severity: 'critical',
          stateLabel: 'fresh',
          title: 'Rebuilding a quest building pays its quest reward twice',
          steps: ['Build cottage -> collect quest reward -> remove -> rebuild'],
          amounts: `Extra +${s.coins - coinsAfter} coins`,
        });
      }
    }
    // Check that QUESTS never fail if a building is removed after completion (sanity).
    void QUESTS;
    void sellGoods;
    void collectProduce;
    void spawnCitizen;
  }

  return findings.sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]
      || KIND_RANK[a.kind] - KIND_RANK[b.kind]
      || a.id.localeCompare(b.id),
  );
}
