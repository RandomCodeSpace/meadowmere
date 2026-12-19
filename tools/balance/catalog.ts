import {
  BASE_STORAGE, BEAUTY_TARGET, BUILDINGS, CROPS, CROP_ORDER, EAT_SECONDS,
  LEAVE_HAPPINESS, LEVEL_XP, MAX_HARVEST_BONUS, MAX_LEVEL, MAX_OFFLINE_SECONDS, MOVE_IN_HAPPINESS,
  NEED_WEIGHTS, REFUND, START_COINS, START_FOOD, SURPLUS_PRICE, TAX_RATE,
  type BuildingDef, type BuildingKind, type CropDef, type CropKind,
} from '../../src/sim/defs';
import { upgradePrice } from '../../src/sim/state';
import type { BuildingAnalysisRow, CropAnalysisRow, ProduceAnalysisRow, UpgradeAnalysisRow } from './types';

export interface Catalog {
  buildable: BuildingDef[];
  homes: BuildingDef[];
  upgradableHomes: BuildingDef[];
  fields: BuildingDef[];
  pens: BuildingDef[];
  waterProviders: BuildingDef[];
  marketProviders: BuildingDef[];
  beautyProviders: BuildingDef[];
  storageProviders: BuildingDef[];
  harvestBonusProviders: BuildingDef[];
  jobProviders: BuildingDef[];
  walkableDecor: BuildingDef[];
  nonProductive: BuildingDef[];
  crops: CropDef[];
  minCropCost: number;
  minFieldAndCropCost: number;
}

/** Derives all building and crop roles directly from defs.ts. */
export function buildCatalog(): Catalog {
  const all = Object.values(BUILDINGS);
  const buildable = all.filter((d) => d.category !== null);
  const homes = buildable.filter((d) => (d.housing ?? 0) > 0).sort((a, b) => a.level - b.level || a.cost - b.cost);
  const upgradableHomes = all.filter((d) => (d.housing ?? 0) > 0 && d.upgradeTo !== undefined);
  // Field is currently the only plantable building type.
  const fields = buildable.filter((d) => d.kind === 'field').sort((a, b) => a.cost - b.cost);
  const pens = buildable
    .filter((d) => d.produce !== undefined)
    .sort((a, b) => a.level - b.level || a.cost - b.cost);
  const waterProviders = buildable.filter((d) => (d.waterRadius ?? 0) > 0).sort((a, b) => a.cost - b.cost);
  const marketProviders = buildable.filter((d) => (d.marketRadius ?? 0) > 0).sort((a, b) => a.cost - b.cost);
  const beautyProviders = buildable
    .filter((d) => (d.beauty ?? 0) > 0)
    .sort((a, b) => a.cost / (a.beauty ?? 1) - b.cost / (b.beauty ?? 1));
  const storageProviders = buildable.filter((d) => (d.storage ?? 0) > 0).sort((a, b) => a.cost - b.cost);
  const harvestBonusProviders = buildable
    .filter((d) => (d.harvestBonus ?? 0) > 0)
    .sort((a, b) => a.cost / (a.harvestBonus ?? 1) - b.cost / (b.harvestBonus ?? 1));
  const jobProviders = buildable.filter((d) => (d.jobs ?? 0) > 0).sort((a, b) => a.cost / (a.jobs ?? 1) - b.cost / (b.jobs ?? 1));
  const walkableDecor = buildable.filter((d) => d.walkable === true).sort((a, b) => a.cost - b.cost);
  const nonProductive = buildable
    .filter((d) => !(d.housing ?? 0) && d.kind !== 'field' && !d.produce && !(d.jobs ?? 0) && !(d.storage ?? 0) && !(d.harvestBonus ?? 0))
    .sort((a, b) => a.cost - b.cost);

  const crops = CROP_ORDER.map((k) => CROPS[k]);
  const minCropCost = Math.min(...crops.map((c) => c.cost));
  const minFieldCost = fields.length > 0 ? Math.min(...fields.map((f) => f.cost)) : Infinity;

  return {
    buildable, homes, upgradableHomes, fields, pens, waterProviders, marketProviders, beautyProviders,
    storageProviders, harvestBonusProviders, jobProviders, walkableDecor, nonProductive,
    crops, minCropCost, minFieldAndCropCost: minFieldCost + minCropCost,
  };
}

export function unlockedBuildings(list: BuildingDef[], level: number): BuildingDef[] {
  return list.filter((d) => d.level <= level);
}

export function unlockedCrops(catalog: Catalog, level: number): CropDef[] {
  return catalog.crops.filter((c) => c.level <= level);
}

export function pickBestCrop(
  catalog: Catalog,
  level: number,
  coins: number,
  mode: 'coins' | 'surplus' | 'food' | 'xp' | 'harvest' | 'surplus_harvest' | 'balanced',
  forced?: CropKind,
): CropDef | null {
  if (forced) {
    const def = CROPS[forced];
    return def.level <= level && def.cost <= coins ? def : null;
  }
  const affordable = unlockedCrops(catalog, level).filter((c) => c.cost <= coins);
  if (affordable.length === 0) return null;

  const score = (c: CropDef): number => {
    const net = c.goods * c.price - c.cost;
    const surplus = net + c.food * SURPLUS_PRICE;
    switch (mode) {
      case 'coins': return net / c.growTime;
      case 'surplus': return surplus / c.growTime;
      case 'food': return c.food / c.growTime;
      case 'xp': return c.xp / c.growTime;
      case 'harvest': return net;
      case 'surplus_harvest': return surplus;
      case 'balanced': return (surplus / c.growTime) * 0.6 + (c.xp / c.growTime) * 3;
    }
  };
  return affordable.reduce((best, cur) => (score(cur) > score(best) ? cur : best));
}

export function analyzeCrops(catalog: Catalog): CropAnalysisRow[] {
  const rows: CropAnalysisRow[] = catalog.crops.map((c) => {
    const netCoins = c.goods * c.price - c.cost;
    const foodPerSec = c.food / c.growTime;
    const netCoinsPerSec = netCoins / c.growTime;
    const xpPerSec = c.xp / c.growTime;
    const surplusCoinsPerHarvest = netCoins + c.food * SURPLUS_PRICE;
    const surplusCoinsPerSec = surplusCoinsPerHarvest / c.growTime;
    return {
      kind: c.kind,
      name: c.name,
      level: c.level,
      growTime: c.growTime,
      cost: c.cost,
      food: c.food,
      coins: c.goods * c.price,
      netCoins,
      xp: c.xp,
      foodPerSec,
      netCoinsPerSec,
      xpPerSec,
      surplusCoinsPerSec,
      netCoinsPerHarvest: netCoins,
      surplusCoinsPerHarvest,
      roi: netCoins / c.cost,
      strictlyDominatedByAtActive: [],
      strictlyDominatedEverywhere: [],
    };
  });

  for (const r of rows) {
    for (const o of rows) {
      if (o.kind === r.kind) continue;
      if (o.level > r.level) continue;
      const geAll =
        o.foodPerSec >= r.foodPerSec &&
        o.netCoinsPerSec >= r.netCoinsPerSec &&
        o.surplusCoinsPerSec >= r.surplusCoinsPerSec &&
        o.xpPerSec >= r.xpPerSec;
      const gtAny =
        o.foodPerSec > r.foodPerSec ||
        o.netCoinsPerSec > r.netCoinsPerSec ||
        o.surplusCoinsPerSec > r.surplusCoinsPerSec ||
        o.xpPerSec > r.xpPerSec;
      if (geAll && gtAny) r.strictlyDominatedByAtActive.push(o.kind);
    }
  }

  // A player who looks in every T seconds gets one harvest per max(grow, T):
  // per second while looking all the time, per harvest once T is longer than
  // both crops grow. Between the two the comparison moves from one to the
  // other, so these two ends decide it.
  const measures = (r: CropAnalysisRow): number[] => [r.netCoins, r.food, r.xp, r.surplusCoinsPerHarvest];
  for (const r of rows) {
    for (const o of rows) {
      if (o.kind === r.kind) continue;
      const ends: [number, number][] = [];
      measures(r).forEach((v, i) => {
        const w = measures(o)[i]!;
        ends.push([v / r.growTime, w / o.growTime], [v, w]);
      });
      if (ends.every(([v, w]) => w >= v) && ends.some(([v, w]) => w > v)) r.strictlyDominatedEverywhere.push(o.kind);
    }
  }
  return rows;
}

export function analyzeProduce(catalog: Catalog): ProduceAnalysisRow[] {
  return catalog.pens.map((d) => {
    const p = d.produce!;
    // Goods valued at their base price: what selling them at the storehouse pays.
    const coins = p.goods * p.price;
    const surplusPerCollection = coins + p.food * SURPLUS_PRICE;
    const coinsPerSec = coins / p.seconds;
    const surplusCoinsPerSec = surplusPerCollection / p.seconds;
    return {
      kind: d.kind,
      name: d.name,
      animal: p.animal,
      level: d.level,
      cost: d.cost,
      tiles: d.w * d.h,
      jobs: d.jobs ?? 0,
      seconds: p.seconds,
      food: p.food,
      coins,
      xp: p.xp,
      coinsPerSec,
      surplusCoinsPerSec,
      foodPerSec: p.food / p.seconds,
      xpPerSec: p.xp / p.seconds,
      surplusPerCollection,
      paybackSecondsNoSurplus: coinsPerSec > 0 ? d.cost / coinsPerSec : null,
      paybackSecondsSurplus: surplusCoinsPerSec > 0 ? d.cost / surplusCoinsPerSec : null,
    };
  });
}

export function analyzeUpgrades(): UpgradeAnalysisRow[] {
  const maxMult = 0.4 + 0.8;
  const rows: UpgradeAnalysisRow[] = [];
  for (const def of Object.values(BUILDINGS)) {
    // Homes only: the report weighs added beds against the price.
    if (!def.upgradeTo || !def.housing) continue;
    const next = BUILDINGS[def.upgradeTo];
    const cost = upgradePrice(def.kind)!;
    const addedHousing = (next.housing ?? 0) - (def.housing ?? 0);
    const addedMaxTaxPerSec = addedHousing * TAX_RATE * maxMult;
    rows.push({
      from: def.kind,
      to: next.kind,
      fromName: def.name,
      toName: next.name,
      level: next.level,
      upgradeCost: cost,
      totalCost: next.cost,
      addedHousing,
      costPerAddedVillager: addedHousing > 0 ? cost / addedHousing : 0,
      totalCostPerVillager: (next.housing ?? 0) > 0 ? next.cost / (next.housing ?? 1) : 0,
      xp: next.xp,
      addedMaxTaxPerSec,
      upgradePaybackSeconds: addedMaxTaxPerSec > 0 ? cost / addedMaxTaxPerSec : null,
    });
  }
  return rows;
}

export function analyzeBuildings(catalog: Catalog): BuildingAnalysisRow[] {
  const maxMult = 0.4 + 0.8; // happiness = 100
  const rows: BuildingAnalysisRow[] = catalog.buildable.map((d) => {
    const tiles = d.w * d.h;
    const housing = d.housing ?? 0;
    const beauty = d.beauty ?? 0;
    const maxTaxPerSec = housing * TAX_RATE * maxMult;
    return {
      kind: d.kind,
      name: d.name,
      category: d.category,
      level: d.level,
      cost: d.cost,
      tiles,
      xp: d.xp,
      xpPerCoin: d.cost > 0 ? d.xp / d.cost : 0,
      housing,
      jobs: d.jobs ?? 0,
      storage: d.storage ?? 0,
      harvestBonus: d.harvestBonus ?? 0,
      waterRadius: d.waterRadius ?? 0,
      marketRadius: d.marketRadius ?? 0,
      beauty,
      beautyRadius: d.beautyRadius ?? 0,
      beautyPerCoin: d.cost > 0 ? beauty / d.cost : 0,
      beautyPerTile: tiles > 0 ? beauty / tiles : 0,
      dominatedDecorBy: [],
      maxTaxPerSec,
      paybackSeconds: maxTaxPerSec > 0 ? d.cost / maxTaxPerSec : null,
    };
  });

  // Check pure-decor domination (category === 'decor' with no jobs/storage/housing/etc).
  const pureDecor = rows.filter((r) => r.category === 'decor' && r.beauty > 0);
  for (const r of pureDecor) {
    for (const o of pureDecor) {
      if (o.kind === r.kind || o.level > r.level) continue;
      const ge = o.beautyPerCoin >= r.beautyPerCoin && o.beautyRadius >= r.beautyRadius && o.beautyPerTile >= r.beautyPerTile;
      const gt = o.beautyPerCoin > r.beautyPerCoin || o.beautyRadius > r.beautyRadius || o.beautyPerTile > r.beautyPerTile;
      if (ge && gt) r.dominatedDecorBy.push(o.kind);
    }
  }
  return rows;
}

export function exportConstants(): Record<string, number> {
  return {
    START_COINS,
    START_FOOD,
    BASE_STORAGE,
    EAT_SECONDS,
    TAX_RATE,
    SURPLUS_PRICE,
    REFUND,
    MAX_OFFLINE_SECONDS,
    MAX_HARVEST_BONUS,
    BEAUTY_TARGET,
    MOVE_IN_HAPPINESS,
    LEAVE_HAPPINESS,
    MAX_LEVEL,
    ...Object.fromEntries(LEVEL_XP.map((v, i) => [`LEVEL_XP_${i + 1}`, v])),
    ...Object.fromEntries(Object.entries(NEED_WEIGHTS).map(([k, v]) => [`NEED_WEIGHT_${k}`, v])),
  };
}

export function isWildKind(kind: BuildingKind): boolean {
  const def = BUILDINGS[kind];
  return def.category === null && def.removable !== false;
}
