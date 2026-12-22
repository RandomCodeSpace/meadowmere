import {
  BASE_KIND, BASE_STORAGE, BEAUTY_TARGET, BUILDINGS, CROPS, CROP_ORDER, EAT_SECONDS,
  LEAVE_HAPPINESS, LEVEL_XP, MAP_H, MAP_W, MATERIALS, MAX_HELP, MAX_LEVEL,
  MOVE_IN_HAPPINESS, NEED_WEIGHTS, PLOT_COUNT, PLOT_SIZE, REFUND, START_COINS, START_FOOD, TAX_RATE, VALUE,
  IN_SEASON_GROWTH, OFF_SEASON_GROWTH, builtAs, isKind,
  type BuildingDef, type BuildingKind, type CropDef, type CropKind, type Material, type ProduceDef, type Season,
} from '../../src/sim/defs';
import { isDecoration } from '../../src/sim/categories';
import { cropSeason } from '../../src/sim/seasons';
import { atBuildLimit, onWildLand, type GameState } from '../../src/sim/state';
import type {
  BuildingAnalysisRow, BuildingVerdict, CropAnalysisRow, ProduceAnalysisRow, StrategyAggregate, UpgradeAnalysisRow,
} from './types';

export interface UpgradeTargetInfo {
  from: BuildingKind;
  to: BuildingKind;
  base: BuildingKind;
  tier: number;
  def: BuildingDef;
  price: number;
}

/** The wood and stone a building or an improvement costs. */
export function materialCostsOf(def: BuildingDef): Array<{ material: Material; count: number }> {
  return MATERIALS.filter((m) => (def[m] ?? 0) > 0).map((m) => ({ material: m, count: def[m]! }));
}

/** The wood and stone of the step into `to`. */
export function stepMaterialsOf(to: BuildingDef): Array<{ material: Material; count: number }> {
  return MATERIALS.filter((m) => (to.improve?.[m] ?? 0) > 0).map((m) => ({ material: m, count: to.improve![m] }));
}

/** What the village builds when it builds a `kind`: the level of its age, at the price of that. */
export function defNow(state: GameState, kind: BuildingKind): BuildingDef {
  return BUILDINGS[builtAs(kind, state.era)];
}

/** True when the store holds the wood and stone `def` costs. */
export function hasMaterials(state: GameState, def: BuildingDef): boolean {
  return materialCostsOf(def).every((c) => state[c.material] >= c.count);
}

export interface Catalog {
  buildable: BuildingDef[];
  /** Every building that can be improved into another via `upgradeTo`. */
  upgradable: BuildingDef[];
  /** Every upgrade target reachable via `upgradeTo`, ordered by unlock level then tier. */
  upgradeTargets: UpgradeTargetInfo[];
  /** Tier depth (1 = base, 2 = first upgrade, 3 = second upgrade, ...). */
  tierOf: Record<BuildingKind, number>;
  homes: BuildingDef[];
  upgradableHomes: BuildingDef[];
  fields: BuildingDef[];
  /** Every buildable producer (animal pens and any future `produce`-based buildings). */
  pens: BuildingDef[];
  /** Buildable makers of each material, ordered by era, level, then cost. */
  makersOf: Record<Material, BuildingDef[]>;
  waterProviders: BuildingDef[];
  marketProviders: BuildingDef[];
  beautyProviders: BuildingDef[];
  /** Pure decor items with high reach/beauty (landmarks). */
  decorLandmarks: BuildingDef[];
  /** Pure decor props placed on land (smaller reach/beauty). */
  decorProps: BuildingDef[];
  /** Buildings placed on water/shore (bridges, jetties, future docks). */
  waterDecor: BuildingDef[];
  storageProviders: BuildingDef[];
  harvestBonusProviders: BuildingDef[];
  jobProviders: BuildingDef[];
  /** Workplaces whose primary role is jobs (not homes, fields, pens, storage, water, market, harvest bonus). */
  pureWorkplaces: BuildingDef[];
  walkableDecor: BuildingDef[];
  nonProductive: BuildingDef[];
  crops: CropDef[];
  minCropCost: number;
  minFieldAndCropCost: number;
}

/** Computes the upgrade tier depth (1 for base buildings, 2+ for upgrades) from `BUILDINGS`. */
export function computeUpgradeTiers(): Record<BuildingKind, number> {
  const parent = new Map<BuildingKind, BuildingKind>();
  for (const def of Object.values(BUILDINGS)) {
    if (def.upgradeTo) parent.set(def.upgradeTo, def.kind);
  }
  const tierOf = {} as Record<BuildingKind, number>;
  for (const kind of Object.keys(BUILDINGS) as BuildingKind[]) {
    let tier = 1;
    let cur = kind;
    const seen = new Set<BuildingKind>([cur]);
    while (parent.has(cur)) {
      cur = parent.get(cur)!;
      if (seen.has(cur)) break;
      seen.add(cur);
      tier++;
    }
    tierOf[kind] = tier;
  }
  return tierOf;
}

/** What a building of the whole village's fields adds to every harvest (a windmill). */
export function harvestBonusOf(d: BuildingDef): number {
  return d.helps?.what === 'fields' && !d.helps.radius ? d.helps.bonus : 0;
}

/** What a batch is worth in coins. */
export function batchWorth(p: ProduceDef): number {
  return p.gives === 'coins' ? p.amount : p.amount * VALUE[p.gives];
}

/** True when a building def is a plantable field (discovered by kind or farm capability). */
export function isFieldDef(d: BuildingDef): boolean {
  return isKind(d.kind, 'field');
}

/** Derives all building, upgrade, good and crop roles directly from `src/sim/defs.ts`. */
export function buildCatalog(): Catalog {
  const all = Object.values(BUILDINGS);
  const tierOf = computeUpgradeTiers();
  const buildable = all.filter((d) => d.category !== null);
  const upgradable = all.filter((d) => d.upgradeTo !== undefined);
  const upgradeTargets: UpgradeTargetInfo[] = upgradable
    .map((d) => {
      const to = d.upgradeTo!;
      const next = BUILDINGS[to];
      return {
        from: d.kind,
        to,
        base: BASE_KIND[to],
        tier: tierOf[to],
        def: next,
        price: next.improve!.coins,
      };
    })
    .sort((a, b) => a.def.level - b.def.level || a.tier - b.tier || a.price - b.price);

  const homes = buildable.filter((d) => (d.housing ?? 0) > 0).sort((a, b) => a.level - b.level || a.cost - b.cost);
  const upgradableHomes = all.filter((d) => (d.housing ?? 0) > 0 && d.upgradeTo !== undefined);
  const fields = buildable.filter(isFieldDef).sort((a, b) => a.cost - b.cost);
  const pens = buildable
    .filter((d) => d.produce !== undefined)
    .sort((a, b) => a.level - b.level || a.cost - b.cost);
  const waterProviders = buildable.filter((d) => (d.waterRadius ?? 0) > 0).sort((a, b) => a.cost - b.cost);
  const marketProviders = buildable.filter((d) => (d.marketRadius ?? 0) > 0).sort((a, b) => a.cost - b.cost);
  const beautyProviders = buildable
    .filter((d) => (d.beauty ?? 0) > 0)
    .sort((a, b) => a.cost / (a.beauty ?? 1) - b.cost / (b.beauty ?? 1));
  const waterDecor = buildable
    .filter((d) => d.onWater !== undefined)
    .sort((a, b) => a.level - b.level || a.cost - b.cost);
  // Decorations from every tab (garden, paths, decor and the rest), not only the Decor tab.
  const landDecor = buildable.filter((d) => isDecoration(d.kind) && !d.onWater);
  const decorLandmarks = landDecor
    .filter((d) => (d.beautyRadius ?? 0) >= 5 || (d.beauty ?? 0) >= 5)
    .sort((a, b) => a.level - b.level || a.cost - b.cost);
  const decorProps = landDecor
    .filter((d) => (d.beautyRadius ?? 0) < 5 && (d.beauty ?? 0) < 5)
    .sort((a, b) => a.level - b.level || a.cost - b.cost);
  const storageProviders = buildable.filter((d) => (d.storage ?? 0) > 0).sort((a, b) => a.cost - b.cost);
  const harvestBonusProviders = buildable
    .filter((d) => harvestBonusOf(d) > 0)
    .sort((a, b) => a.cost / harvestBonusOf(a) - b.cost / harvestBonusOf(b));
  const jobProviders = buildable.filter((d) => (d.jobs ?? 0) > 0).sort((a, b) => a.cost / (a.jobs ?? 1) - b.cost / (b.jobs ?? 1));
  const pureWorkplaces = jobProviders.filter(
    (d) =>
      !isFieldDef(d)
      && !d.housing
      && !d.produce
      && !harvestBonusOf(d)
      && !d.storage
      && !d.marketRadius
      && !d.waterRadius,
  );
  const walkableDecor = buildable.filter((d) => d.walkable === true && !d.onWater).sort((a, b) => a.cost - b.cost);
  const nonProductive = buildable
    .filter(
      (d) =>
        !(d.housing ?? 0)
        && !isFieldDef(d)
        && !d.produce
        && !(d.jobs ?? 0)
        && !(d.storage ?? 0)
        && !d.helps
        && !d.onWater
        && d.kind !== 'canal',
    )
    .sort((a, b) => a.cost - b.cost);

  const crops = CROP_ORDER.map((k) => CROPS[k]);
  const minCropCost = Math.min(...crops.map((c) => c.cost));
  const minFieldCost = fields.length > 0 ? Math.min(...fields.map((f) => f.cost)) : Infinity;

  const makersOf = Object.fromEntries(MATERIALS.map((m) => [m, buildable.filter((d) => d.produce?.gives === m)
    .sort((a, b) => (a.era ?? 0) - (b.era ?? 0) || a.level - b.level || a.cost - b.cost)])) as Record<Material, BuildingDef[]>;

  return {
    buildable,
    upgradable,
    upgradeTargets,
    tierOf,
    homes,
    upgradableHomes,
    fields,
    pens,
    makersOf,
    waterProviders,
    marketProviders,
    beautyProviders,
    decorLandmarks,
    decorProps,
    waterDecor,
    storageProviders,
    harvestBonusProviders,
    jobProviders,
    pureWorkplaces,
    walkableDecor,
    nonProductive,
    crops,
    minCropCost,
    minFieldAndCropCost: minFieldCost + minCropCost,
  };
}

/** The first building that would make `material`, or null when the village already makes it or none is open yet. */
export function neededProducer(state: GameState, catalog: Catalog, material: Material): BuildingDef | null {
  if (state.buildings.some((b) => BUILDINGS[b.kind].produce?.gives === material && !onWildLand(state, b))) return null;
  const first = catalog.makersOf[material].find((def) => def.level <= state.level && (def.era ?? 0) <= state.era && !atBuildLimit(state, def.kind));
  return first ? defNow(state, first.kind) : null;
}

/** What a player at `level`, in settlement era `era` (see ERAS), can build from `list`: each at the level of that era. */
export function unlockedBuildings(list: BuildingDef[], level: number, era = Infinity): BuildingDef[] {
  return list.filter((d) => d.level <= level && (d.era ?? 0) <= era).map((d) => BUILDINGS[builtAs(d.kind, era)]);
}

export function unlockedCrops(catalog: Catalog, level: number): CropDef[] {
  return catalog.crops.filter((c) => c.level <= level);
}

export type CropSelectMode = 'coins' | 'surplus' | 'food' | 'xp' | 'harvest' | 'surplus_harvest' | 'balanced';

export function pickBestCrop(
  catalog: Catalog,
  level: number,
  coins: number,
  mode: CropSelectMode,
  forced?: CropKind,
  /**
   * The season now: a player who plans plants for it, so each crop counts
   * at its pace in this season (see CROP_SEASONS). With
   * `inSeasonOnly`, only crops that thrive in it are considered.
   */
  season?: Season,
  inSeasonOnly = false,
): CropDef | null {
  if (forced) {
    const def = CROPS[forced];
    return def.level <= level && def.cost <= coins ? def : null;
  }
  const affordable = unlockedCrops(catalog, level).filter((c) => c.cost <= coins
    && (!inSeasonOnly || (season !== undefined && cropSeason(c.kind, season) === 'best')));
  if (affordable.length === 0) return null;

  const score = (c: CropDef): number => {
    const fit = season === undefined ? null : cropSeason(c.kind, season);
    const pace = fit === 'best' ? IN_SEASON_GROWTH : fit === 'slow' ? OFF_SEASON_GROWTH : 1;
    const grow = c.growTime / pace;
    // Everything a crop gives is food, worth coins on the order board.
    const net = c.food * VALUE.food - c.cost;
    const surplus = net;
    switch (mode) {
      case 'coins': return net / grow;
      case 'surplus': return surplus / grow;
      case 'food': return c.food / grow;
      case 'xp': return c.xp / grow;
      case 'harvest': return net;
      case 'surplus_harvest': return surplus;
      case 'balanced': return (surplus / grow) * 0.6 + (c.xp / grow) * 3;
    }
  };
  return affordable.reduce((best, cur) => (score(cur) > score(best) ? cur : best));
}

export function analyzeCrops(catalog: Catalog): CropAnalysisRow[] {
  const rows: CropAnalysisRow[] = catalog.crops.map((c) => {
    const netCoins = -c.cost;
    const foodPerSec = c.food / c.growTime;
    const netCoinsPerSec = netCoins / c.growTime;
    const xpPerSec = c.xp / c.growTime;
    const surplusCoinsPerHarvest = netCoins + c.food * VALUE.food;
    const surplusCoinsPerSec = surplusCoinsPerHarvest / c.growTime;
    return {
      kind: c.kind,
      name: c.name,
      level: c.level,
      growTime: c.growTime,
      cost: c.cost,
      food: c.food,
      coins: 0,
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
        o.foodPerSec >= r.foodPerSec
        && o.netCoinsPerSec >= r.netCoinsPerSec
        && o.surplusCoinsPerSec >= r.surplusCoinsPerSec
        && o.xpPerSec >= r.xpPerSec;
      const gtAny =
        o.foodPerSec > r.foodPerSec
        || o.netCoinsPerSec > r.netCoinsPerSec
        || o.surplusCoinsPerSec > r.surplusCoinsPerSec
        || o.xpPerSec > r.xpPerSec;
      if (geAll && gtAny) r.strictlyDominatedByAtActive.push(o.kind);
    }
  }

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
  // Include upgraded producers too (e.g. coop_2) so their marginal economics are visible.
  const allProducers = Object.values(BUILDINGS)
    .filter((d) => d.produce !== undefined)
    .sort((a, b) => a.level - b.level || a.cost - b.cost);
  const list = allProducers.length > 0 ? allProducers : catalog.pens;
  return list.map((d) => {
    const p = d.produce!;
    const coins = p.gives === 'coins' ? p.amount : 0;
    const food = p.gives === 'food' ? p.amount : 0;
    const surplusPerCollection = batchWorth(p);
    const coinsPerSec = coins / p.seconds;
    const surplusCoinsPerSec = surplusPerCollection / p.seconds;
    return {
      kind: d.kind,
      name: d.name,
      // A workplace of the outer regions has no animals: its region stands in.
      animal: p.animal ?? d.region ?? '-',
      level: d.level,
      cost: d.cost,
      tiles: d.w * d.h,
      jobs: d.jobs ?? 0,
      seconds: p.seconds,
      food,
      coins,
      xp: p.xp,
      coinsPerSec,
      surplusCoinsPerSec,
      foodPerSec: food / p.seconds,
      xpPerSec: p.xp / p.seconds,
      surplusPerCollection,
      paybackSecondsNoSurplus: coinsPerSec > 0 ? d.cost / coinsPerSec : null,
      paybackSecondsSurplus: surplusCoinsPerSec > 0 ? d.cost / surplusCoinsPerSec : null,
    };
  });
}

/** Analyzes every `upgradeTo` step in `BUILDINGS`, not just homes. */
export function analyzeUpgrades(catalog: Catalog): UpgradeAnalysisRow[] {
  const maxMult = 0.4 + 0.8;
  const rows: UpgradeAnalysisRow[] = [];
  for (const target of catalog.upgradeTargets) {
    const def = BUILDINGS[target.from];
    const next = target.def;
    const cost = target.price;
    const addedHousing = (next.housing ?? 0) - (def.housing ?? 0);
    const addedJobs = (next.jobs ?? 0) - (def.jobs ?? 0);
    const addedStorage = (next.storage ?? 0) - (def.storage ?? 0);
    const addedGoodsStorage = 0;
    const addedWaterRadius = (next.waterRadius ?? 0) - (def.waterRadius ?? 0);
    const addedMarketRadius = (next.marketRadius ?? 0) - (def.marketRadius ?? 0);
    const addedBeauty = (next.beauty ?? 0) - (def.beauty ?? 0);
    const addedBeautyRadius = (next.beautyRadius ?? 0) - (def.beautyRadius ?? 0);
    const addedHarvestBonus = harvestBonusOf(next) - harvestBonusOf(def);
    const curProduceCoins = def.produce ? batchWorth(def.produce) / def.produce.seconds : 0;
    const nextProduceCoins = next.produce ? batchWorth(next.produce) / next.produce.seconds : 0;
    const curProduceFood = def.produce?.gives === 'food' ? def.produce.amount / def.produce.seconds : 0;
    const nextProduceFood = next.produce?.gives === 'food' ? next.produce.amount / next.produce.seconds : 0;
    const addedProduceCoinsPerSec = nextProduceCoins - curProduceCoins;
    const addedProduceFoodPerSec = nextProduceFood - curProduceFood;
    const addedMaxTaxPerSec = addedHousing * TAX_RATE * maxMult;
    const directCoinsPerSec = addedMaxTaxPerSec + Math.max(0, addedProduceCoinsPerSec);
    rows.push({
      from: def.kind,
      to: next.kind,
      fromName: def.name,
      toName: next.name,
      tier: target.tier,
      category: BUILDINGS[target.base].category,
      level: next.level,
      upgradeCost: cost,
      totalCost: next.cost,
      xp: next.xp,
      xpPerCoin: cost > 0 ? next.xp / cost : 0,
      addedHousing,
      addedJobs,
      addedStorage,
      addedGoodsStorage,
      addedWaterRadius,
      addedMarketRadius,
      addedBeauty,
      addedBeautyRadius,
      addedHarvestBonus,
      addedProduceCoinsPerSec,
      addedProduceFoodPerSec,
      costPerAddedVillager: addedHousing > 0 ? cost / addedHousing : 0,
      totalCostPerVillager: (next.housing ?? 0) > 0 ? next.cost / (next.housing ?? 1) : 0,
      addedMaxTaxPerSec,
      upgradePaybackSeconds: directCoinsPerSec > 0 ? cost / directCoinsPerSec : null,
    });
  }
  return rows;
}

/**
 * The niche a decoration fills beyond plain comfort (light after dark, shelter
 * in the rain, more beside a path, a path to a door, fodder for pens, a little
 * storage), or null for plain comfort. A niche cannot be compared on comfort
 * per coin alone, so such decor is never called dominated.
 */
export function decorNiche(d: BuildingDef): string | null {
  if (d.light) return `light +${d.light} after dark`;
  if (d.shelter) return `shelter +${d.shelter} in rain`;
  if (d.pathBeauty) return `+${d.pathBeauty} beside a path`;
  if (d.doorstep) return `doorstep +${d.doorstep}`;
  if (d.helps) return `+${d.helps.bonus * 100}% ${d.helps.what}`;
  if (d.storage) return `+${d.storage} storage`;
  return null;
}

export function analyzeBuildings(catalog: Catalog): BuildingAnalysisRow[] {
  const maxMult = 0.4 + 0.8;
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
      goodsStorage: 0,
      harvestBonus: harvestBonusOf(d),
      waterRadius: d.waterRadius ?? 0,
      marketRadius: d.marketRadius ?? 0,
      beauty,
      beautyRadius: d.beautyRadius ?? 0,
      beautyPerCoin: d.cost > 0 ? beauty / d.cost : 0,
      beautyPerTile: tiles > 0 ? beauty / tiles : 0,
      dominatedDecorBy: [],
      dominatedWorkplaceBy: [],
      maxTaxPerSec,
      paybackSeconds: maxTaxPerSec > 0 ? d.cost / maxTaxPerSec : null,
    };
  });

  // Check pure-decor domination (land decor only, so water bridges/jetties are compared separately).
  // Decor that also gives work or leisure on the water (a boathouse) is more than its beauty: left out,
  // as is decor with a niche of its own (see `decorNiche`).
  const pureDecor = rows.filter((r) => isDecoration(r.kind) && !BUILDINGS[r.kind].onWater
    && !BUILDINGS[r.kind].jobs && !BUILDINGS[r.kind].leisure && !decorNiche(BUILDINGS[r.kind]));
  for (const r of pureDecor) {
    for (const o of pureDecor) {
      if (o.kind === r.kind || o.level > r.level) continue;
      const ge = o.beautyPerCoin >= r.beautyPerCoin && o.beautyRadius >= r.beautyRadius && o.beautyPerTile >= r.beautyPerTile;
      const gt = o.beautyPerCoin > r.beautyPerCoin || o.beautyRadius > r.beautyRadius || o.beautyPerTile > r.beautyPerTile;
      if (ge && gt) r.dominatedDecorBy.push(o.kind);
    }
  }

  // Check pure-workplace domination (buildings offering only jobs, no beauty/service/storage/produce).
  const pureJobs = rows.filter(
    (r) =>
      r.jobs > 0
      && r.housing === 0
      && r.beauty === 0
      && r.storage === 0
      && r.goodsStorage === 0
      && r.waterRadius === 0
      && r.marketRadius === 0
      && !BUILDINGS[r.kind].helps
      && !isFieldDef(BUILDINGS[r.kind])
      && !BUILDINGS[r.kind].produce
      // A workplace of the outer regions does something of its own (a caravan stop brings caravans).
      && !BUILDINGS[r.kind].region,
  );
  for (const r of pureJobs) {
    for (const o of pureJobs) {
      if (o.kind === r.kind || o.level > r.level) continue;
      const oPerCoin = o.jobs / o.cost;
      const rPerCoin = r.jobs / r.cost;
      const oPerTile = o.jobs / o.tiles;
      const rPerTile = r.jobs / r.tiles;
      if (oPerCoin >= rPerCoin && oPerTile >= rPerTile && (oPerCoin > rPerCoin || oPerTile > rPerTile)) {
        r.dominatedWorkplaceBy.push(o.kind);
      }
    }
  }

  return rows;
}

/**
 * Evaluates every buildable building and upgrade target against both static defs
 * and observed usage across sensible human styles, flagging items that are
 * never worth building (dominated, zero economy benefit, or never chosen).
 */
export function evaluateBuildingVerdicts(
  catalog: Catalog,
  buildingAnalysis: BuildingAnalysisRow[],
  upgradeAnalysis: UpgradeAnalysisRow[],
  aggregates: StrategyAggregate[],
): { all: BuildingVerdict[]; neverWorthBuilding: BuildingVerdict[] } {
  const sensible = aggregates.filter((a) => a.sensible);
  const analysisByKind = new Map(buildingAnalysis.map((r) => [r.kind, r]));
  void upgradeAnalysis;

  const countInAgg = (agg: StrategyAggregate, kind: BuildingKind, isUpgrade: boolean): number => {
    let total = 0;
    for (const run of agg.runs) {
      if (isUpgrade) {
        total += run.upgradeCounts[kind] ?? 0;
      } else {
        // Count buildings of this kind OR upgraded versions whose base is this kind.
        for (const [k, n] of Object.entries(run.buildingCounts)) {
          if (BASE_KIND[k as BuildingKind] === kind) total += n ?? 0;
        }
      }
    }
    return total;
  };

  const verdicts: BuildingVerdict[] = [];

  for (const def of catalog.buildable) {
    const row = analysisByKind.get(def.kind);
    const builtByStrategies: Partial<Record<string, number>> = {};
    let totalBuiltAcrossStyles = 0;
    for (const agg of sensible) {
      const c = countInAgg(agg, def.kind, false);
      if (c > 0) builtByStrategies[agg.strategy] = c;
      totalBuiltAcrossStyles += c;
    }

    const reasons: string[] = [];
    const hasEconomyRole =
      (def.housing ?? 0) > 0
      || (def.jobs ?? 0) > 0
      || (def.storage ?? 0) > 0
      || (def.waterRadius ?? 0) > 0
      || (def.marketRadius ?? 0) > 0
      || (def.beauty ?? 0) > 0
      || def.helps !== undefined
      || def.produce !== undefined
      || decorNiche(def) !== null
      || isFieldDef(def)
      || def.kind === 'canal';

    if (!hasEconomyRole && def.xp === 0) {
      reasons.push('no simulation benefit (0 xp, no housing/jobs/beauty/storage/services)');
    }
    if (row && row.dominatedDecorBy.length > 0) {
      reasons.push(`strictly dominated decor by ${row.dominatedDecorBy.slice(0, 3).join(', ')}`);
    }
    if (row && row.dominatedWorkplaceBy.length > 0) {
      reasons.push(`strictly dominated workplace by ${row.dominatedWorkplaceBy.join(', ')}`);
    }
    if (totalBuiltAcrossStyles === 0) {
      reasons.push('never built by any sensible strategy');
    }

    const worthBuilding =
      reasons.length === 0
      || (totalBuiltAcrossStyles > 0 && hasEconomyRole && (!row || (row.dominatedDecorBy.length === 0 && row.dominatedWorkplaceBy.length === 0)));

    verdicts.push({
      kind: def.kind,
      name: def.name,
      category: def.category,
      level: def.level,
      cost: def.cost,
      isUpgrade: false,
      builtByStrategies,
      totalBuiltAcrossStyles,
      worthBuilding,
      reasons,
    });
  }

  for (const target of catalog.upgradeTargets) {
    const builtByStrategies: Partial<Record<string, number>> = {};
    let totalBuiltAcrossStyles = 0;
    for (const agg of sensible) {
      const c = countInAgg(agg, target.to, true);
      if (c > 0) builtByStrategies[agg.strategy] = c;
      totalBuiltAcrossStyles += c;
    }
    const reasons: string[] = [];
    if (totalBuiltAcrossStyles === 0) {
      reasons.push(`upgrade never bought by any sensible strategy (cost ${target.price}, level ${target.def.level})`);
    }
    verdicts.push({
      kind: target.to,
      name: target.def.name,
      category: BUILDINGS[target.base].category,
      level: target.def.level,
      cost: target.price,
      isUpgrade: true,
      builtByStrategies,
      totalBuiltAcrossStyles,
      worthBuilding: totalBuiltAcrossStyles > 0 && reasons.length === 0,
      reasons,
    });
  }

  const neverWorthBuilding = verdicts.filter((v) => !v.worthBuilding);
  return { all: verdicts, neverWorthBuilding };
}

export function exportConstants(): Record<string, number> {
  return {
    MAP_W,
    MAP_H,
    PLOT_SIZE,
    PLOT_COUNT,
    START_COINS,
    START_FOOD,
    BASE_STORAGE,
    EAT_SECONDS,
    TAX_RATE,
    VALUE_FOOD: VALUE.food,
    VALUE_WOOD: VALUE.wood,
    VALUE_STONE: VALUE.stone,
    REFUND,
    MAX_HELP,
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
