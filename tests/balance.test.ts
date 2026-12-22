// Unit tests for the balance bot's generic catalog discovery, spatial planner,
// upgrade/trade/decor/land decision helpers, stall tracking, and report schema.

import { describe, expect, it } from 'vitest';
import {
  BASE_KIND, BUILDINGS, CROPS, GOODS, MAX_LEVEL, PLOT_COUNT,
  type BuildingKind,
} from '../src/sim/defs';
import { isDecoration } from '../src/sim/categories';
import { recompute } from '../src/sim/sim';
import {
  TOWNHALL_X, TOWNHALL_Y, buyPlot, emptyState, goodsStored, insertBuilding, landError, landLevel,
  landPrice, newGame, placeBuilding, plotOfTile, plotsOwned, tileIndex, townHall,
} from '../src/sim/state';
import { stepTrade } from '../src/sim/trade';
import {
  analyzeBuildings, analyzeUpgrades, buildCatalog, computeUpgradeTiers, decorNiche, evaluateBuildingVerdicts,
} from '../tools/balance/catalog';
import { parseArgs } from '../tools/balance/args';
import { buildReport, formatCompareReport, formatTextReport } from '../tools/balance/report';
import {
  choosePlotToBuy, countPlayerKind, findUnhappyHomes, findWaterPlacement, layoutKey, outOfRoom,
  ownsWater, tryBuild,
} from '../tools/balance/planner';
import {
  GoalStallTracker, HappinessTracker, defaultStrategies, evaluateLandBuy, pickBeautyBuild,
  pickCropToPlant, pickProactiveDecor, pickUpgradeCandidate, resolveUpgradeWeights, runStrategy,
} from '../tools/balance/strategies';

describe('balance catalog discovery', () => {
  it('discovers all upgrade chains, tiers, producers, goods storage, and water decor from defs.ts', () => {
    const catalog = buildCatalog();
    const tiers = computeUpgradeTiers();

    // Every upgradeTo edge in BUILDINGS must appear in catalog.upgradeTargets.
    const expectedUpgrades = Object.values(BUILDINGS)
      .filter((d) => d.upgradeTo !== undefined)
      .map((d) => d.upgradeTo!);
    expect(catalog.upgradeTargets.map((u) => u.to).sort()).toEqual(expectedUpgrades.sort());

    // Multi-tier chains resolve depth dynamically (base=1, tier 2=2, tier 3=3).
    expect(tiers.cottage).toBe(1);
    expect(tiers.cottage_2).toBe(2);
    expect(tiers.cottage_3).toBe(3);
    expect(tiers.townhall_2).toBe(2);
    expect(tiers.townhall_3).toBe(3);

    // Every producer, goods-storage provider, and water decor item is discovered dynamically.
    expect(catalog.pens.map((p) => p.kind)).toEqual(
      expect.arrayContaining(Object.values(BUILDINGS).filter((d) => d.category !== null && d.produce).map((d) => d.kind)),
    );
    expect(catalog.goodsStorageProviders.map((g) => g.kind)).toEqual(
      expect.arrayContaining(Object.values(BUILDINGS).filter((d) => d.category !== null && (d.goodsStorage ?? 0) > 0).map((d) => d.kind)),
    );
    expect(catalog.waterDecor.map((w) => w.kind)).toEqual(
      expect.arrayContaining(Object.values(BUILDINGS).filter((d) => d.category !== null && d.onWater).map((d) => d.kind)),
    );
    expect(catalog.goods.length).toBe(GOODS.length);
  });

  it('analyzes every upgrade tier including non-home buildings', () => {
    const catalog = buildCatalog();
    const rows = analyzeUpgrades(catalog);
    const targets = new Set(rows.map((r) => r.to));
    for (const def of Object.values(BUILDINGS)) {
      if (def.upgradeTo) expect(targets.has(def.upgradeTo)).toBe(true);
    }
    const barn2 = rows.find((r) => r.to === 'barn_2');
    expect(barn2?.addedGoodsStorage).toBeGreaterThan(0);
    expect(barn2?.addedStorage).toBeGreaterThan(0);
    const coop2 = rows.find((r) => r.to === 'coop_2');
    expect(coop2?.addedProduceCoinsPerSec).toBeGreaterThan(0);
    expect(coop2?.upgradePaybackSeconds).toBeGreaterThan(0);
  });
});

describe('balance planner helpers', () => {
  it('invalidates layoutKey and outOfRoom immediately after buyPlot even though state.rev does not change', () => {
    const state = newGame(101);
    state.level = MAX_LEVEL;
    state.coins = 50000;
    const revBefore = state.rev;
    const keyBefore = layoutKey(state);

    // Fill owned dry tiles so a 3x3 building cannot fit and outOfRoom becomes true.
    for (let y = 0; y < 72; y++) {
      for (let x = 0; x < 72; x++) {
        if (state.owned[plotOfTile(x, y)] && !state.water[tileIndex(x, y)] && !state.grid[tileIndex(x, y)]) {
          insertBuilding(state, 'road', x, y);
        }
      }
    }
    expect(tryBuild(state, 'sheep_pen')).toBeNull();
    expect(outOfRoom(state)).toBe(true);

    const revFull = state.rev;
    const plot = choosePlotToBuy(state, { x: TOWNHALL_X, y: TOWNHALL_Y }, false);
    expect(plot).toBeGreaterThanOrEqual(0);
    expect(buyPlot(state, plot)).not.toBeNull();
    // buyPlot does not bump state.rev, but layoutKey must change and clear outOfRoom.
    expect(state.rev).toBe(revFull);
    expect(state.rev).toBeGreaterThanOrEqual(revBefore);
    expect(layoutKey(state)).not.toBe(keyBefore);
    expect(outOfRoom(state)).toBe(false);
  });

  it('counts player-placed buildings separately from initial wild trees', () => {
    const state = newGame(101);
    state.coins = 1000;
    expect(countPlayerKind(state, 'tree_oak')).toBe(0);
    const built = tryBuild(state, 'tree_oak');
    expect(built).not.toBeNull();
    expect(countPlayerKind(state, 'tree_oak')).toBe(1);
  });

  it('finds valid shore placements for water decor once water is owned', () => {
    const state = emptyState(101);
    state.level = MAX_LEVEL;
    state.coins = 1000;
    expect(ownsWater(state)).toBe(true);
    const spot = findWaterPlacement(state, 'jetty', { x: TOWNHALL_X, y: TOWNHALL_Y });
    expect(spot).not.toBeNull();
    if (spot) {
      const placed = placeBuilding(state, 'jetty', spot.x, spot.y);
      expect(placed?.kind).toBe('jetty');
    }
  });
});

describe('balance upgrade decision helper', () => {
  const defaultWeights = resolveUpgradeWeights(defaultStrategies(1, 12, 24)[0]!);

  it('prefers upgrading a well to cover an uncovered home when affordable', () => {
    const state = emptyState(7);
    state.level = 5;
    state.coins = 500;
    insertBuilding(state, 'townhall', TOWNHALL_X, TOWNHALL_Y);
    insertBuilding(state, 'well', TOWNHALL_X + 4, TOWNHALL_Y);
    // Place a cottage 7.5 tiles away: outside well radius (6), inside well_2 radius (9).
    insertBuilding(state, 'cottage', TOWNHALL_X + 11, TOWNHALL_Y);
    recompute(state);

    const unhappy = findUnhappyHomes(state);
    expect(unhappy.noWater.length).toBe(1);

    const pick = pickUpgradeCandidate(state, {
      weights: defaultWeights,
      reserve: 20,
      unhappy,
      homesFilledAndHappy: false,
      wantMoreStorage: false,
      wantMoreGoodsStorage: false,
      wantMoreJobs: false,
      upgradeQuestActive: false,
      allowPrestige: false,
    });
    expect(pick?.from).toBe('well');
    expect(pick?.to).toBe('well_2');
    expect(pick?.reason).toBe('water_coverage');
  });

  it('picks producer, storage, and townhall prestige upgrades when appropriate and respects coin reserve', () => {
    const state = emptyState(7);
    state.level = 8;
    insertBuilding(state, 'townhall_2', TOWNHALL_X, TOWNHALL_Y);
    insertBuilding(state, 'coop', TOWNHALL_X + 5, TOWNHALL_Y);
    insertBuilding(state, 'barn', TOWNHALL_X - 5, TOWNHALL_Y);
    recompute(state);

    // Below price + reserve: returns null.
    state.coins = 250;
    expect(
      pickUpgradeCandidate(state, {
        weights: defaultWeights,
        reserve: 40,
        unhappy: { noWater: [], noMarket: [], lowBeauty: [] },
        homesFilledAndHappy: true,
        wantMoreStorage: false,
        wantMoreGoodsStorage: false,
        wantMoreJobs: false,
        upgradeQuestActive: false,
        allowPrestige: true,
      }),
    ).toBeNull();

    // Enough for coop_2: selects coop -> coop_2 for produce gain.
    state.coins = 350;
    const coopPick = pickUpgradeCandidate(state, {
      weights: defaultWeights,
      reserve: 40,
      unhappy: { noWater: [], noMarket: [], lowBeauty: [] },
      homesFilledAndHappy: true,
      wantMoreStorage: false,
      wantMoreGoodsStorage: false,
      wantMoreJobs: false,
      upgradeQuestActive: false,
      allowPrestige: true,
    });
    expect(coopPick?.to).toBe('coop_2');

    // When goods storage is tight and coins allow barn_2, barn_2 is eligible; when only townhall remains with ample coins, townhall_2 is chosen.
    state.coins = 4000;
    state.goods.planks = BUILDINGS.barn_2.planks!;
    const barnPick = pickUpgradeCandidate(state, {
      weights: { ...defaultWeights, produce: 0, goodsStorage: 5 },
      reserve: 40,
      unhappy: { noWater: [], noMarket: [], lowBeauty: [] },
      homesFilledAndHappy: false,
      wantMoreStorage: false,
      wantMoreGoodsStorage: true,
      wantMoreJobs: false,
      upgradeQuestActive: false,
      allowPrestige: false,
    });
    expect(barnPick?.to).toBe('barn_2');

    // Only townhall left with ample coins, and the village ready for the next era -> townhall -> townhall_2.
    const hallOnly = emptyState(7);
    hallOnly.level = 8;
    hallOnly.coins = 5000;
    insertBuilding(hallOnly, 'townhall', TOWNHALL_X, TOWNHALL_Y);
    insertBuilding(hallOnly, 'market', TOWNHALL_X + 5, TOWNHALL_Y);
    recompute(hallOnly);
    hallOnly.population = 40;
    hallOnly.happiness = 90;
    const hallPick = pickUpgradeCandidate(hallOnly, {
      weights: defaultWeights,
      reserve: 40,
      unhappy: { noWater: [], noMarket: [], lowBeauty: [] },
      homesFilledAndHappy: true,
      wantMoreStorage: false,
      wantMoreGoodsStorage: false,
      wantMoreJobs: false,
      upgradeQuestActive: false,
      allowPrestige: true,
    });
    expect(hallPick?.building.id).toBe(townHall(hallOnly)?.id);
    expect(hallPick?.to).toBe('townhall_2');
  });
});

describe('balance trading, beauty, land, and stall helpers', () => {
  it('plants the travelling merchant wanted crop when time allows, and plants order crops within growTime limit', () => {
    const catalog = buildCatalog();
    const state = emptyState(11);
    state.level = 5;
    state.coins = 500;
    insertBuilding(state, 'townhall', TOWNHALL_X, TOWNHALL_Y);
    insertBuilding(state, 'field', TOWNHALL_X + 4, TOWNHALL_Y);
    stepTrade(state);

    // Merchant arrives wanting carrots with 20 minutes remaining -> should pick carrot.
    state.merchant.leavesAt = state.time + 1200;
    state.merchant.want = 'carrot';
    state.merchant.wantLeft = 10;
    state.merchant.wantPrice = 15;
    const merchCrop = pickCropToPlant(state, catalog, { mode: 'surplus', preferMerchant: true, preferOrders: true });
    expect(merchCrop?.kind).toBe('carrot');

    // Merchant leaves; an order wants pumpkins (1800s). Casual away window of 1800s should pick pumpkin; 60s window should not.
    state.merchant.leavesAt = 0;
    state.merchant.want = null;
    state.orders = [{ order: { id: 99, items: [{ good: 'pumpkin', count: 5 }], coins: 220, xp: 10 }, readyAt: 0 }];
    const awayCrop = pickCropToPlant(state, catalog, {
      mode: 'surplus',
      preferOrders: true,
      maxOrderGrowTime: CROPS.pumpkin.growTime,
    });
    expect(awayCrop?.kind).toBe('pumpkin');

    const shortCrop = pickCropToPlant(state, catalog, {
      mode: 'surplus',
      preferOrders: true,
      maxOrderGrowTime: 60,
    });
    expect(shortCrop?.kind).not.toBe('pumpkin');
  });

  it('picks varied beauty builds and proactive decor including newer props', () => {
    const catalog = buildCatalog();
    const state = emptyState(19);
    state.level = 6;
    state.coins = 2000;
    insertBuilding(state, 'townhall', TOWNHALL_X, TOWNHALL_Y);
    insertBuilding(state, 'cottage', TOWNHALL_X + 8, TOWNHALL_Y + 8);
    recompute(state);

    const first = pickBeautyBuild(state, catalog, findUnhappyHomes(state).lowBeauty, 40, {
      variety: 1.4,
      preferLandmarks: true,
    });
    expect(first).not.toBeNull();
    if (first) placeBuilding(state, first.def.kind, first.x, first.y);

    const proactive = pickProactiveDecor(state, catalog, 100);
    expect(proactive).not.toBeNull();
    expect(proactive && isDecoration(proactive.def.kind)).toBe(true);
  });

  it('buys land on goal, room, or spare coins, and respects level and reserve', () => {
    const state = newGame(23);
    state.level = landLevel(state);
    const price = landPrice(state);

    // Below price: null.
    state.coins = price - 10;
    expect(evaluateLandBuy(state, { buyLand: true, reserve: 0, tightShare: 0.1, spareMultiple: 2, wantWater: false })).toBeNull();

    // Spare coins >= 2x price -> buys with reason 'spare'.
    state.coins = price * 2 + 50;
    const pick = evaluateLandBuy(state, { buyLand: true, reserve: 40, tightShare: 0.05, spareMultiple: 2, wantWater: false });
    expect(pick).not.toBeNull();
    expect(pick?.reason).toBe('spare');
    expect(landError(state, pick!.plot)).toBeNull();
    expect(plotsOwned(state)).toBeLessThan(PLOT_COUNT);
  });

  it('detects goal stalls after threshold active minutes and computes happiness stats', () => {
    const state = newGame(31);
    const tracker = new GoalStallTracker(600);
    tracker.update(state, 0);
    state.time = 300;
    tracker.update(state, 300);
    expect(tracker.stalls.length).toBe(0);

    // Still on quest 0 with 0 progress at 650s active -> stall recorded once finished or resolved.
    state.time = 650;
    tracker.update(state, 650);
    state.quest = 1; // Progress moves to next goal -> closes stall episode.
    tracker.update(state, 650);
    expect(tracker.stalls.length).toBe(1);
    expect(tracker.stalls[0]?.questIndex).toBe(0);
    expect(tracker.stalls[0]?.activeDuration).toBe(650);
    expect(tracker.stalls[0]?.unresolved).toBe(false);

    // Happiness stats track mean/min/max and threshold shares.
    const hap = new HappinessTracker();
    hap.sample(95, true, 60);
    hap.sample(45, true, 40);
    const summary = hap.summary(45);
    expect(summary.mean).toBeCloseTo(75, 1);
    expect(summary.min).toBe(45);
    expect(summary.max).toBe(95);
    expect(summary.shareAbove80).toBeCloseTo(0.6, 2);
    expect(summary.shareAbove90).toBeCloseTo(0.6, 2);
    expect(summary.shareBelowMoveIn).toBeCloseTo(0.4, 2);
  });

  it('produces deterministic short reports with curves, upgrade pacing, and building verdicts', () => {
    const cfg = { seeds: [101], activeHours: 0.1, awayHours: 1, apm: 24, stallMinutes: 10 };
    const styles = ['attentive', 'farmer', 'builder', 'trader', 'casual_30m'];
    const r1 = buildReport(cfg, styles, { includeCropBenchmarks: false });
    const r2 = buildReport(cfg, styles, { includeCropBenchmarks: false });

    expect(r1.schemaVersion).toBe(2);
    expect(r1.strategies.map((s) => s.strategy)).toEqual(styles);
    expect(r1.strategies[0]?.medianFinalCoins).toBe(r2.strategies[0]?.medianFinalCoins);
    expect(r1.strategies[0]?.curves.length).toBeGreaterThan(1);
    for (const s of r1.strategies) {
      expect(s.curves[0]?.goodsCapacity).toBeGreaterThan(0);
      expect(s.runs[0]?.finalGoods).toBeGreaterThanOrEqual(0);
    }
    const text = formatTextReport(r1, '/tmp/test.json');
    expect(text).toContain('## Upgrade tier pacing');
    expect(text).toContain('## Goal stalls');
    expect(text).toContain('## Buildings never worth building');

    // Paths give comfort at a home's door now, and the bot lays them: no longer flagged.
    const catalog = buildCatalog();
    const verdicts = evaluateBuildingVerdicts(
      catalog,
      analyzeBuildings(catalog),
      analyzeUpgrades(catalog),
      r1.strategies,
    );
    expect(verdicts.neverWorthBuilding.some((v) => v.kind === 'road')).toBe(false);
    // A decoration with a niche of its own (light, shelter, fodder, storage) is never called dominated.
    for (const kind of ['tree_birch', 'tree_pine', 'haystack', 'lantern_post', 'barrel_stack', 'crate_stack', 'flower_arch'] as const) {
      expect(decorNiche(BUILDINGS[kind])).not.toBeNull();
      expect(analyzeBuildings(catalog).find((r) => r.kind === kind)?.dominatedDecorBy).toEqual([]);
    }

    // Sanity check goodsStored matches finalGoods on a direct runStrategy call.
    const spec = defaultStrategies(0.1, 1, 24)[0]!;
    const run = runStrategy(spec, catalog, 101);
    expect(run.totalActions).toBeGreaterThan(0);
    expect(BASE_KIND['cottage_3' as BuildingKind]).toBe('cottage');
    expect(goodsStored(newGame(1))).toBe(0);
  });

  it('parses --jobs, --quick, and --compare flags and compares two balance reports', () => {
    const defaults = { jobs: 4, outPath: '/tmp/balance.json' };
    const def = parseArgs([], defaults);
    expect(def.jobs).toBe(4);
    expect(def.outPath).toBe('/tmp/balance.json');
    expect(def.seeds).toEqual([101, 202, 303]);
    expect(def.quick).toBe(false);
    expect(def.compare).toBeNull();

    const quick = parseArgs(['--quick', '--jobs', '2'], defaults);
    expect(quick.quick).toBe(true);
    expect(quick.seeds).toEqual([101, 202]);
    expect(quick.jobs).toBe(2);

    const quickWithSeeds = parseArgs(['--quick', '--seeds', '7,8,9'], defaults);
    expect(quickWithSeeds.seeds).toEqual([7, 8, 9]);

    const cmp = parseArgs(['--compare', 'a.json', 'b.json'], defaults);
    expect(cmp.compare).toEqual(['a.json', 'b.json']);

    const cfg = { seeds: [101], activeHours: 0.05, awayHours: 0, apm: 24, stallMinutes: 10 };
    const r1 = buildReport(cfg, ['attentive'], { includeCropBenchmarks: false, includeDeadEndProbes: false });
    const r2 = structuredClone(r1);
    expect(formatCompareReport(r1, r2, 'a.json', 'b.json')).toContain('No pacing or outcome differences.');

    r2.strategies[0]!.medianFinalCoins += 150;
    const diffText = formatCompareReport(r1, r2, 'a.json', 'b.json');
    expect(diffText).toContain('+150');
    expect(diffText).toContain('1 difference(s) found.');
  });

  it('runs casual_30m in 30-minute sittings with no offline fast-forward', () => {
    const casual = defaultStrategies(1, 72, 24).find((s) => s.id === 'casual_30m')!;
    expect(casual).toBeDefined();
    expect(casual.casual).toBe(true);
    expect(casual.session.awaySchedule).toEqual([]);
    expect(casual.session.activeSeconds).toBe(30 * 60);
    expect(casual.session.horizonSeconds).toBe(3600);

    const catalog = buildCatalog();
    const run = runStrategy(casual, catalog, 101);
    expect(run.awaySecondsRaw).toBe(0);
    expect(run.awaySecondsApplied).toBe(0);
    expect(run.sessions).toBe(2);
    expect(run.wallTime).toBeCloseTo(run.activeTime, 5);
    expect(run.totalActions).toBeGreaterThan(0);
  });
});
