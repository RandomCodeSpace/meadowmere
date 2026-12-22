// Unit tests for the balance bot's generic catalog discovery, spatial planner,
// upgrade/trade/decor/land decision helpers, stall tracking, and report schema.

import { describe, expect, it } from 'vitest';
import {
  BASE_KIND, BUILDINGS, CANAL_DIG_SECONDS, CROPS, MATERIALS, MAX_LEVEL, PLOT_COUNT, STORES,
  type BuildingKind,
} from '../src/sim/defs';
import { spawnCitizen } from '../src/sim/citizens';
import { isDecoration } from '../src/sim/categories';
import { QUESTS, checkQuests } from '../src/sim/quests';
import { recompute } from '../src/sim/sim';
import {
  ROAD_Y, TOWNHALL_X, TOWNHALL_Y, buyPlot, emptyState, filledCanalCount, insertBuilding, landError, landLevel,
  landPrice, newGame, placeBuilding, plotOfTile, plotsOwned, refreshCapacity, tileIndex, townHall,
} from '../src/sim/state';
import { serialize } from '../src/sim/save';
import { catchUp } from './helpers';
import {
  analyzeBuildings, analyzeUpgrades, buildCatalog, computeUpgradeTiers, decorNiche, evaluateBuildingVerdicts,
  materialCostsOf, neededProducer,
} from '../tools/balance/catalog';
import { parseArgs } from '../tools/balance/args';
import { runLoopholeHunt } from '../tools/balance/loopholes';
import { buildReport, formatCompareReport, formatTextReport } from '../tools/balance/report';
import {
  choosePlotToBuy, countPlayerKind, findCanalSpot, findUnhappyHomes, findWaterPlacement, layoutKey, outOfRoom,
  ownsWater, tryBuild,
} from '../tools/balance/planner';
import {
  GoalStallTracker, HappinessTracker, defaultStrategies, digCanals, evaluateLandBuy, markCanalTowardsFields, materialReserve,
  nextRegion, pickBeautyBuild, pickCropToPlant, pickProactiveDecor, pickUpgradeCandidate, plotTowards,
  resolveUpgradeWeights, runStrategy,
} from '../tools/balance/strategies';

describe('balance catalog discovery', () => {
  it('discovers all upgrade chains, tiers, producers, storage, and water decor from defs.ts', () => {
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

    // Every producer, storage provider, and water decor item is discovered dynamically.
    expect(catalog.pens.map((p) => p.kind)).toEqual(
      expect.arrayContaining(Object.values(BUILDINGS).filter((d) => d.category !== null && d.produce).map((d) => d.kind)),
    );
    expect(catalog.storageProviders.map((g) => g.kind)).toEqual(
      expect.arrayContaining(Object.values(BUILDINGS).filter((d) => d.category !== null && (d.storage ?? 0) > 0).map((d) => d.kind)),
    );
    expect(catalog.waterDecor.map((w) => w.kind)).toEqual(
      expect.arrayContaining(Object.values(BUILDINGS).filter((d) => d.category !== null && d.onWater).map((d) => d.kind)),
    );
  });

  it('analyzes every upgrade tier including non-home buildings', () => {
    const catalog = buildCatalog();
    const rows = analyzeUpgrades(catalog);
    const targets = new Set(rows.map((r) => r.to));
    for (const def of Object.values(BUILDINGS)) {
      if (def.upgradeTo) expect(targets.has(def.upgradeTo)).toBe(true);
    }
    const barn2 = rows.find((r) => r.to === 'barn_2');
    expect(barn2?.addedStorage).toBeGreaterThan(0);
    const coop2 = rows.find((r) => r.to === 'coop_2');
    expect(coop2?.upgradePaybackSeconds).toBeGreaterThan(0);
  });
});

describe('balance planner helpers', () => {
  it('invalidates layoutKey and outOfRoom immediately after buyPlot even though state.rev does not change', () => {
    const state = newGame(101);
    state.level = MAX_LEVEL;
    state.coins = 50000;
    state.wood = 100;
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
    state.wood = 100;
    insertBuilding(state, 'townhall_2', TOWNHALL_X, TOWNHALL_Y);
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
          wantMoreJobs: false,
        upgradeQuestActive: false,
        allowPrestige: true,
      }),
    ).toBeNull();

    // As much again as the goal of the first cottage keeps back.
    state.wood = BUILDINGS.coop_2.improve!.wood + BUILDINGS.cottage_2.wood!;
    // Enough for coop_2: selects coop -> coop_2 for produce gain.
    state.coins = BUILDINGS.coop_2.improve!.coins + 90;
    const coopPick = pickUpgradeCandidate(state, {
      weights: defaultWeights,
      reserve: 40,
      unhappy: { noWater: [], noMarket: [], lowBeauty: [] },
      homesFilledAndHappy: true,
      wantMoreStorage: false,
      wantMoreJobs: false,
      upgradeQuestActive: false,
      allowPrestige: true,
    });
    expect(coopPick?.to).toBe('coop_2');

    // When storage is tight and coins allow barn_2, barn_2 is eligible; when only townhall remains with ample coins, townhall_2 is chosen.
    state.coins = 4000;
    state.wood = BUILDINGS.barn_2.improve!.wood + BUILDINGS.cottage_2.wood!;
    const barnPick = pickUpgradeCandidate(state, {
      weights: { ...defaultWeights, produce: 0, storage: 5 },
      reserve: 40,
      unhappy: { noWater: [], noMarket: [], lowBeauty: [] },
      homesFilledAndHappy: false,
      wantMoreStorage: true,
      wantMoreJobs: false,
      upgradeQuestActive: false,
      allowPrestige: false,
    });
    expect(barnPick?.to).toBe('barn_2');

    // Only townhall left with ample coins, and the village ready for the next era -> townhall -> townhall_2.
    const hallOnly = emptyState(7);
    hallOnly.level = 8;
    hallOnly.coins = 5000;
    hallOnly.wood = BUILDINGS.townhall_2.improve!.wood;
    insertBuilding(hallOnly, 'townhall', TOWNHALL_X, TOWNHALL_Y);
    catchUp(hallOnly);
    hallOnly.population = 40;
    hallOnly.happiness = 90;
    const hallPick = pickUpgradeCandidate(hallOnly, {
      weights: defaultWeights,
      reserve: 40,
      unhappy: { noWater: [], noMarket: [], lowBeauty: [] },
      homesFilledAndHappy: true,
      wantMoreStorage: false,
      wantMoreJobs: false,
      upgradeQuestActive: false,
      allowPrestige: true,
    });
    expect(hallPick?.building.id).toBe(townHall(hallOnly)?.id);
    expect(hallPick?.to).toBe('townhall_2');
  });
});

describe('balance trading, beauty, land, and stall helpers', () => {
  it('plants by the crop mode: the quickest for food while playing, the biggest harvest for few taps', () => {
    const catalog = buildCatalog();
    const state = emptyState(11);
    state.level = 5;
    state.coins = 500;
    const quick = pickCropToPlant(state, catalog, { mode: 'food' })!;
    const long = pickCropToPlant(state, catalog, { mode: 'harvest' })!;
    expect(CROPS[quick.kind].growTime).toBeLessThan(CROPS[long.kind].growTime);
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

    const spec = defaultStrategies(0.1, 1, 24)[0]!;
    const run = runStrategy(spec, catalog, 101);
    expect(run.totalActions).toBeGreaterThan(0);
    expect(BASE_KIND['cottage_3' as BuildingKind]).toBe('cottage');
  });

  it('marks canals towards fields, waits for digging, and completes the canal goal', () => {
    const state = newGame(101);
    state.level = 5;
    state.coins = 1000;
    townHall(state)!.kind = 'townhall_2';
    refreshCapacity(state);
    const home = insertBuilding(state, 'cottage', TOWNHALL_X + 4, TOWNHALL_Y);
    home.residents = 2;
    const worker = spawnCitizen(state, home);
    worker.id = 9001; // adult
    state.population = 2;
    state.quest = QUESTS.findIndex((q) => q.id === 'canal');

    const spot = findCanalSpot(state, { x: TOWNHALL_X, y: TOWNHALL_Y });
    expect(spot).not.toBeNull();
    // tryBuild must never place a dummy canal building.
    expect(tryBuild(state, 'canal')).toBeNull();

    expect(markCanalTowardsFields(state)).toBe(true);
    expect(state.canals.size).toBe(1);
    // Does not spam another tile while villagers are digging the planned one.
    expect(markCanalTowardsFields(state)).toBe(false);

    digCanals(state, CANAL_DIG_SECONDS);
    checkQuests(state);
    expect(filledCanalCount(state)).toBe(1);
    expect(state.quest).toBeGreaterThan(QUESTS.findIndex((q) => q.id === 'canal'));
  });

  it('walks directly towards regions without detouring around the ring and targets the western road plot', () => {
    const state = newGame(101);
    state.level = MAX_LEVEL;
    townHall(state)!.kind = 'townhall_4';
    refreshCapacity(state);
    // Buy straight south to the forest, leaving coins low so the next direct valley plot is unaffordable.
    state.coins = 10000;
    for (let i = 0; i < 3; i++) {
      const p = plotTowards(state, 'forest');
      expect(p).toBeGreaterThanOrEqual(0);
      expect(buyPlot(state, p)).not.toBeNull();
    }
    // With only enough coins for a cheap ring plot (not the direct valley plot to hills),
    // plotTowards('hills') still points straight north rather than snaking around the southern ring.
    state.coins = 500;
    const northPlot = plotTowards(state, 'hills');
    expect(northPlot).toBeGreaterThanOrEqual(0);
    expect(Math.floor(northPlot / 8)).toBe(2); // row 2 (directly north of starting rows 3..4)

    // For the western road, owning a north-west corner road plot does not satisfy nextRegion('road');
    // only the plot containing ROAD_Y counts.
    state.owned[plotOfTile(0, 12)] = 1;
    state.quest = QUESTS.findIndex((q) => q.id === 'caravan');
    expect(nextRegion(state)).toBe('road');
    state.owned[plotOfTile(0, ROAD_Y)] = 1;
    expect(nextRegion(state)).not.toBe('road');
  });

  it('keeps back the material the goal asks for, and finds who makes it', () => {
    const catalog = buildCatalog();
    const state = emptyState(17);
    state.level = 8;
    insertBuilding(state, 'townhall_4', TOWNHALL_X, TOWNHALL_Y);
    refreshCapacity(state);
    state.quest = QUESTS.findIndex((q) => q.id === 'mine');
    expect(materialReserve(state)).toEqual({ stone: BUILDINGS.mine.stone });
    expect(materialCostsOf(BUILDINGS.mine)).toEqual([{ material: 'stone', count: BUILDINGS.mine.stone }]);

    for (const material of MATERIALS) {
      const maker = neededProducer(state, catalog, material)!;
      expect(maker.produce?.gives).toBe(material);
      insertBuilding(state, maker.kind, TOWNHALL_X + (material === 'wood' ? 6 : -6), TOWNHALL_Y);
      expect(neededProducer(state, catalog, material)).toBeNull();
    }
  });

  it('lets no time pass in the village of a casual player while the game is closed', () => {
    const casual = defaultStrategies(1, 2, 24).find((s) => s.id === 'casual_30m')!;
    const spec = { ...casual, session: { ...casual.session, activeSeconds: 120, awaySchedule: [30 * 60], horizonSeconds: 2 * 3600 } };
    const run = runStrategy(spec, buildCatalog(), 101);
    expect(run.awaySeconds).toBeGreaterThan(3600);
    expect(run.wallTime).toBeCloseTo(run.activeTime + run.awaySeconds, 3);
    expect(run.activeTime).toBeLessThan(10 * 60);
  });

  it('finds no loophole in villages that were really played', () => {
    const catalog = buildCatalog();
    const mid = newGame(101);
    runStrategy(defaultStrategies(0.5, 1, 24)[0]!, catalog, 101, mid);
    const rich = newGame(101);
    rich.level = MAX_LEVEL;
    rich.coins = 5000;
    townHall(rich)!.kind = 'townhall_5';
    refreshCapacity(rich);
    for (const what of STORES) rich[what] = rich.storage / 2;
    insertBuilding(rich, 'cottage', TOWNHALL_X + 4, TOWNHALL_Y).residents = 4;
    insertBuilding(rich, 'field', TOWNHALL_X - 4, TOWNHALL_Y);
    insertBuilding(rich, 'barn', TOWNHALL_X, TOWNHALL_Y + 5);
    recompute(rich);
    const findings = runLoopholeHunt(catalog, 101, [
      { label: 'fresh', save: serialize(newGame(101), 1_000_000) },
      { label: 'mid_60m', save: serialize(mid, 2_000_000) },
      { label: 'late_2h', save: serialize(rich, 3_000_000) },
    ]);
    expect(findings).toEqual([]);
  });

  it('restores landmarks with what the hall does not need, and leaves them alone when told to', () => {
    const catalog = buildCatalog();
    const spec = defaultStrategies(1, 1, 24)[0]!;
    const played = runStrategy(spec, catalog, 101).landmarks;
    expect(played.times.length).toBeGreaterThan(0);
    expect(played.running).toBeGreaterThan(0);
    const without = runStrategy({ ...spec, landmarks: false, session: { ...spec.session, horizonSeconds: 1200 } }, catalog, 101).landmarks;
    expect(without.times).toEqual([]);
    expect(without.running).toBe(0);
  });

  it('parses --jobs, --quick, and --compare flags and compares two balance reports', () => {
    const defaults = { jobs: 4 };
    const def = parseArgs([], defaults);
    expect(def.jobs).toBe(4);
    expect(def.outPath).toBeNull();
    expect(def.loopholes).toBe(false);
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
    expect(run.awaySeconds).toBe(0);
    expect(run.sessions).toBe(2);
    expect(run.wallTime).toBeCloseTo(run.activeTime, 5);
    expect(run.totalActions).toBeGreaterThan(0);
  });
});
