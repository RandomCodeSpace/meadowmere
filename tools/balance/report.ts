import { ERAS, MAX_LEVEL } from '../../src/sim/defs';
import { landmarkTable } from './landmarks';
import { researchTable } from './research';
import { actsTable } from './acts';
import { agesTable } from './ages';
import { thingsTable } from './things';
import { QUESTS } from '../../src/sim/quests';
import {
  analyzeBuildings, analyzeCrops, analyzeProduce, analyzeUpgrades, buildCatalog,
  evaluateBuildingVerdicts, exportConstants, type Catalog,
} from './catalog';
import { runLoopholeHunt } from './loopholes';
import {
  defaultStrategies, runCropComparison, runDeadEndProbes, runStrategy, type StrategySpec,
} from './strategies';
import type {
  BalanceConfig, BalanceReport, BuildingAnalysisRow, BuildingVerdict, CropAnalysisRow, CropBenchmarkRow,
  CurvePoint, DeadEndProbe, HappinessStats, LoopholeFinding, ProduceAnalysisRow, RunSummary, StallSummary,
  StalledQuestSummary, StrategyAggregate, UpgradeAnalysisRow,
} from './types';

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

export function fmtTime(seconds: number | null | undefined): string {
  if (seconds == null) return '-';
  if (seconds < 120) return `${Math.round(seconds)}s`;
  if (seconds < 7200) return `${(seconds / 60).toFixed(1)}m`;
  return `${(seconds / 3600).toFixed(2)}h`;
}

function fmtPct(share: number): string {
  return `${Math.round(share * 100)}%`;
}

function buildMedianCurves(runs: RunSummary[]): CurvePoint[] {
  if (runs.length === 0) return [];
  const maxLen = Math.max(...runs.map((r) => r.snapshots.length));
  if (maxLen === 0) return [];
  // Subsample to <= 12 evenly spaced points for compact, diffable curves.
  const step = Math.max(1, Math.ceil(maxLen / 10));
  const indices: number[] = [];
  for (let i = 0; i < maxLen; i += step) indices.push(i);
  if (indices[indices.length - 1] !== maxLen - 1) indices.push(maxLen - 1);

  return indices.map((idx) => {
    const picks = runs.map((r) => r.snapshots[Math.min(idx, r.snapshots.length - 1)]!);
    return {
      time: Math.round(median(picks.map((s) => s.time))),
      activeTime: Math.round(median(picks.map((s) => s.activeTime))),
      level: Math.round(median(picks.map((s) => s.level)) * 10) / 10,
      coins: Math.round(median(picks.map((s) => s.coins))),
      food: Math.round(median(picks.map((s) => s.food)) * 10) / 10,
      storage: Math.round(median(picks.map((s) => s.storage))),
      goods: Math.round(median(picks.map((s) => s.goods))),
      goodsCapacity: Math.round(median(picks.map((s) => s.goodsCapacity))),
      population: Math.round(median(picks.map((s) => s.population))),
      happiness: Math.round(median(picks.map((s) => s.happiness)) * 10) / 10,
    };
  });
}

function aggregateHappiness(runs: RunSummary[]): HappinessStats {
  return {
    final: Math.round(median(runs.map((r) => r.happinessStats.final)) * 10) / 10,
    mean: Math.round(median(runs.map((r) => r.happinessStats.mean)) * 10) / 10,
    min: Math.round(median(runs.map((r) => r.happinessStats.min)) * 10) / 10,
    max: Math.round(median(runs.map((r) => r.happinessStats.max)) * 10) / 10,
    shareAbove80: Math.round(median(runs.map((r) => r.happinessStats.shareAbove80)) * 1000) / 1000,
    shareAbove90: Math.round(median(runs.map((r) => r.happinessStats.shareAbove90)) * 1000) / 1000,
    shareBelowMoveIn: Math.round(median(runs.map((r) => r.happinessStats.shareBelowMoveIn)) * 1000) / 1000,
  };
}

function aggregateStalls(runs: RunSummary[], thresholdSeconds: number): StallSummary {
  const byQuest = new Map<number, { questId: string; questText: string; activeDurs: number[]; wallDurs: number[]; runs: Set<number> }>();
  let maxStallActive = 0;

  runs.forEach((run, runIdx) => {
    for (const s of run.goalStalls) {
      if (s.activeDuration > maxStallActive) maxStallActive = s.activeDuration;
      let entry = byQuest.get(s.questIndex);
      if (!entry) {
        entry = { questId: s.questId, questText: s.questText, activeDurs: [], wallDurs: [], runs: new Set() };
        byQuest.set(s.questIndex, entry);
      }
      entry.activeDurs.push(s.activeDuration);
      entry.wallDurs.push(s.wallDuration);
      entry.runs.add(runIdx);
    }
  });

  const stalledQuests: StalledQuestSummary[] = [...byQuest.entries()]
    .map(([questIndex, v]) => ({
      questIndex,
      questId: v.questId,
      questText: v.questText,
      runsStalled: v.runs.size,
      medianActiveDuration: Math.round(median(v.activeDurs)),
      medianWallDuration: Math.round(median(v.wallDurs)),
    }))
    .sort((a, b) => b.runsStalled - a.runsStalled || b.medianActiveDuration - a.medianActiveDuration || a.questIndex - b.questIndex);

  return {
    stallThresholdSeconds: thresholdSeconds,
    medianStallCount: Math.round(median(runs.map((r) => r.goalStalls.length)) * 10) / 10,
    medianStallActiveSeconds: Math.round(median(runs.map((r) => r.totalStallActiveSeconds))),
    medianStallWallSeconds: Math.round(median(runs.map((r) => r.totalStallWallSeconds))),
    maxStallActiveSeconds: Math.round(maxStallActive),
    stalledQuests,
  };
}

export function aggregateStrategy(spec: StrategySpec, runs: RunSummary[], catalog: Catalog): StrategyAggregate {
  const levelMedianWall: Record<number, number | null> = {};
  const levelMedianActive: Record<number, number | null> = {};
  for (let lv = 2; lv <= MAX_LEVEL; lv++) {
    const walls = runs.map((r) => r.levelTimes.find((m) => m.level === lv)?.wallTime).filter((v): v is number => v !== undefined);
    const actives = runs.map((r) => r.levelTimes.find((m) => m.level === lv)?.activeTime).filter((v): v is number => v !== undefined);
    levelMedianWall[lv] = walls.length > 0 ? median(walls) : null;
    levelMedianActive[lv] = actives.length > 0 ? median(actives) : null;
  }

  const questMedianWall: Record<number, number | null> = {};
  for (let q = 0; q < QUESTS.length; q++) {
    const walls = runs.map((r) => r.questTimes.find((m) => m.index === q)?.wallTime).filter((v): v is number => v !== undefined);
    questMedianWall[q] = walls.length > 0 ? median(walls) : null;
  }

  const upgradeMedianWall: Record<string, number | null> = {};
  const upgradeMedianActive: Record<string, number | null> = {};
  for (const target of catalog.upgradeTargets) {
    const walls = runs.map((r) => r.upgradeTimes.find((m) => m.to === target.to)?.wallTime).filter((v): v is number => v !== undefined);
    const actives = runs.map((r) => r.upgradeTimes.find((m) => m.to === target.to)?.activeTime).filter((v): v is number => v !== undefined);
    upgradeMedianWall[target.to] = walls.length > 0 ? median(walls) : null;
    upgradeMedianActive[target.to] = actives.length > 0 ? median(actives) : null;
  }

  return {
    strategy: spec.id,
    description: spec.description,
    sensible: spec.sensible !== false,
    session: spec.session,
    seeds: runs.map((r) => r.seed),
    runs,
    levelMedianWall,
    levelMedianActive,
    questMedianWall,
    upgradeMedianWall,
    upgradeMedianActive,
    deadEndCount: runs.filter((r) => r.endReason === 'dead_end').length,
    medianFinalLevel: median(runs.map((r) => r.finalLevel)),
    medianFinalCoins: Math.round(median(runs.map((r) => r.finalCoins))),
    medianFinalFood: Math.round(median(runs.map((r) => r.finalFood)) * 10) / 10,
    medianFinalGoods: Math.round(median(runs.map((r) => r.finalGoods))),
    medianFinalGoodsCapacity: Math.round(median(runs.map((r) => r.finalGoodsCapacity))),
    medianFinalPop: Math.round(median(runs.map((r) => r.finalPopulation))),
    medianFinalHappiness: Math.round(median(runs.map((r) => r.finalHappiness)) * 10) / 10,
    medianFinalQuest: Math.round(median(runs.map((r) => r.finalQuest))),
    medianUpgradeCount: Math.round(median(runs.map((r) => r.totalUpgradesAll))),
    medianPlotsBought: Math.round(median(runs.map((r) => r.landTimes.length))),
    happinessStats: aggregateHappiness(runs),
    stallSummary: aggregateStalls(runs, spec.stallSeconds ?? 600),
    curves: buildMedianCurves(runs),
  };
}

function pad(s: string | number, w: number, right = false): string {
  const str = String(s);
  return right ? str.padStart(w) : str.padEnd(w);
}

export function formatTextReport(
  report: BalanceReport,
  jsonPath: string,
): string {
  const lines: string[] = [];
  lines.push('Meadowmere Balance Report');
  lines.push(`Generated: ${report.generatedAt} | Runtime: ${(report.runtimeMs / 1000).toFixed(2)}s`);
  lines.push(
    `Config: hours=${report.config.activeHours}h, awayHours=${report.config.awayHours}h, `
    + `seeds=[${report.config.seeds.join(',')}], apm=${report.config.apm}, stall=${report.config.stallMinutes}m`,
  );
  lines.push(`JSON report: ${jsonPath}`);
  lines.push('');

  // 1. Level pacing summary across strategies: each of the first levels, then every fifth.
  const levels = Array.from({ length: MAX_LEVEL - 1 }, (_, i) => i + 2).filter((lv) => lv <= 10 || lv % 5 === 0);
  lines.push('## Level pacing (median wall time across seeds; active time below for away schedules)');
  const lvHeader = [
    pad('strategy', 16),
    ...levels.map((lv) => pad(`L${lv}`, 7, true)),
    pad('end', 10),
  ];
  lines.push(lvHeader.join(' '));
  for (const agg of report.strategies) {
    const isCasual = agg.session.awaySchedule.length > 0;
    const cols = [
      pad(agg.strategy, 16),
      ...levels.map((lv) => pad(fmtTime(agg.levelMedianWall[lv]), 7, true)),
      pad(agg.deadEndCount > 0 ? `DEAD(${agg.deadEndCount})` : agg.runs[0]?.endReason ?? '-', 10),
    ];
    lines.push(cols.join(' '));
    if (isCasual) {
      const actCols = [
        pad('  (active)', 16),
        ...levels.map((lv) => pad(fmtTime(agg.levelMedianActive[lv]), 7, true)),
        pad(`q=${agg.medianFinalQuest}/${QUESTS.length}`, 10),
      ];
      lines.push(actCols.join(' '));
    }
  }
  lines.push('');

  // 2. Strategy summaries (coins, food, goods, happiness, upgrades, land, quests).
  lines.push('## Strategy summaries (median across seeds)');
  lines.push(
    [
      pad('strategy', 14), pad('wall', 7, true), pad('act', 6, true),
      pad('lv', 3, true), pad('coins', 7, true), pad('food', 5, true),
      pad('goods', 7, true), pad('pop', 4, true), pad('hap(m/f)', 11, true),
      pad('>=80%', 5, true), pad('quest', 6, true), pad('upgs', 4, true),
      pad('plots', 5, true), pad('stalls', 6, true),
    ].join(' '),
  );
  for (const agg of report.strategies) {
    lines.push(
      [
        pad(agg.strategy, 14),
        pad(fmtTime(median(agg.runs.map((r) => r.wallTime))), 7, true),
        pad(fmtTime(median(agg.runs.map((r) => r.activeTime))), 6, true),
        pad(agg.medianFinalLevel, 3, true),
        pad(agg.medianFinalCoins, 7, true),
        pad(Math.round(agg.medianFinalFood), 5, true),
        pad(`${agg.medianFinalGoods}/${agg.medianFinalGoodsCapacity}`, 7, true),
        pad(agg.medianFinalPop, 4, true),
        pad(`${agg.happinessStats.mean.toFixed(0)}/${agg.happinessStats.final.toFixed(0)}`, 11, true),
        pad(fmtPct(agg.happinessStats.shareAbove80), 5, true),
        pad(`${agg.medianFinalQuest}/${QUESTS.length}`, 6, true),
        pad(agg.medianUpgradeCount, 4, true),
        pad(agg.medianPlotsBought, 5, true),
        pad(agg.stallSummary.medianStallCount, 6, true),
      ].join(' '),
    );
  }
  lines.push('');

  // 2b. Time to each settlement era (the town hall raised to that era's tier).
  lines.push('## Era pacing (median wall time to each era, runs that reached it /seeds; active time below for away schedules)');
  lines.push([pad('strategy', 18), ...ERAS.slice(1).map((e) => pad(e.name, 15, true))].join(' '));
  for (const agg of report.strategies) {
    const reached = (hall: string): number => agg.runs.filter((r) => r.upgradeTimes.some((m) => m.to === hall)).length;
    const cell = (hall: string, t: number | null | undefined): string =>
      t === null || t === undefined ? `- 0/${agg.runs.length}` : `${fmtTime(t)} ${reached(hall)}/${agg.runs.length}`;
    lines.push([pad(agg.strategy, 18), ...ERAS.slice(1).map((e) => pad(cell(e.hall, agg.upgradeMedianWall[e.hall]), 15, true))].join(' '));
    if (agg.session.awaySchedule.length > 0) {
      lines.push([pad('  (active)', 18), ...ERAS.slice(1).map((e) => pad(fmtTime(agg.upgradeMedianActive[e.hall]), 15, true))].join(' '));
    }
  }
  lines.push('');

  // 2c. Research: what was found out when, and whether the hall ever waited for it.
  lines.push(...researchTable(report.strategies.map((agg) => ({ name: agg.strategy, runs: agg.runs.map((r) => r.research) })), median, fmtTime));
  lines.push(...landmarkTable(report.strategies.map((agg) => ({ name: agg.strategy, runs: agg.runs.map((r) => r.landmarks) })), median, fmtTime));
  lines.push(...thingsTable(report.strategies.map((agg) => ({ name: agg.strategy, runs: agg.runs.map((r) => r.things) })), median, fmtTime));

  // 2d. What each age was like.
  lines.push(...agesTable(report.strategies.map((agg) => ({ name: agg.strategy, runs: agg.runs.map((r) => r.ages) })), median, fmtTime));
  lines.push(...actsTable(report.strategies.map((agg) => ({ name: agg.strategy, runs: agg.runs.map((r) => r.acts) })), median, fmtTime));

  // 3. Time to each upgrade tier across strategies.
  lines.push('## Upgrade tier pacing (median wall time to first upgrade of each tier)');
  const stratCols = report.strategies;
  lines.push(
    [
      pad('upgrade', 22), pad('lv', 2, true), pad('price', 5, true),
      ...stratCols.map((s) => pad(s.strategy.slice(0, 10), 10, true)),
    ].join(' '),
  );
  for (const u of report.upgradeAnalysis) {
    lines.push(
      [
        pad(`${u.from}->${u.to}`, 22),
        pad(u.level, 2, true),
        pad(u.upgradeCost, 5, true),
        ...stratCols.map((s) => pad(fmtTime(s.upgradeMedianWall[u.to]), 10, true)),
      ].join(' '),
    );
  }
  lines.push('');

  // 4. Trading summary per style.
  lines.push('## Trading (median across seeds)');
  lines.push(
    [
      pad('strategy', 14), pad('wishes', 6, true), pad('missed', 6, true), pad('wish$', 7, true),
      pad('sold$', 7, true), pad('merch$', 7, true), pad('bought$', 7, true), pad('trades', 6, true),
      pad('harv', 5, true), pad('coll', 5, true), pad('caravn', 6, true), pad('carav$', 7, true),
      pad('festiv', 6, true), pad('after', 6, true), pad('ships', 6, true), pad('left', 5, true), 'ships/wishes as a share of all coins, less the worth of the goods given, by era',
    ].join(' '),
  );
  for (const agg of report.strategies) {
    const m = (pick: (r: RunSummary) => number): number => Math.round(median(agg.runs.map(pick)));
    lines.push(
      [
        pad(agg.strategy, 14),
        pad(m((r) => r.trade.granted), 6, true),
        pad(m((r) => r.trade.missed), 6, true),
        pad(m((r) => r.trade.wishCoins), 7, true),
        pad(m((r) => r.trade.soldCoins), 7, true),
        pad(m((r) => r.trade.merchantSoldCoins), 7, true),
        pad(m((r) => r.trade.merchantBoughtCoins), 7, true),
        pad(m((r) => r.trade.merchantTrades), 6, true),
        pad(m((r) => r.totalHarvested), 5, true),
        pad(m((r) => r.totalCollected), 5, true),
        pad(m((r) => r.trade.caravansFilled ?? 0), 6, true),
        pad(m((r) => r.trade.caravanCoins ?? 0), 7, true),
        pad(m((r) => r.trade.festivals.length), 6, true),
        pad(`${m((r) => median(r.trade.festivals))}m`, 6, true),
        pad(m((r) => r.trade.shipsHelped), 6, true),
        pad(m((r) => r.trade.shipsMissed), 5, true),
        [0, 1, 2, 3, 4].map((era) => {
          const share = (of: (t: RunSummary['trade']) => number[]): string => `${Math.round(100 * median(agg.runs.flatMap(({ trade: t }) => {
            const all = (t.taxes[era] ?? 0) + (t.shipGain[era] ?? 0) + (t.paid[era] ?? 0) + (t.other[era] ?? 0);
            return all > 0 ? [(of(t)[era] ?? 0) / all] : [];
          })))}%`;
          return agg.runs.some((r) => r.trade.taxes[era]) ? `${share((t) => t.shipGain)}/${share((t) => t.paid)}` : '-';
        }).join(' '),
      ].join(' '),
    );
  }
  lines.push('');

  // 5. Goal stalls (no progress for N active minutes).
  lines.push(`## Goal stalls (no progress for >= ${report.config.stallMinutes}m active time)`);
  lines.push(
    [
      pad('strategy', 14), pad('stalls', 6, true), pad('totAct', 7, true), pad('totWall', 8, true),
      pad('maxAct', 7, true), 'top stalled goals',
    ].join(' '),
  );
  for (const agg of report.strategies) {
    const st = agg.stallSummary;
    const top = st.stalledQuests
      .slice(0, 3)
      .map((q) => `#${q.questIndex} ${q.questId} (${fmtTime(q.medianActiveDuration)}, ${q.runsStalled}/${agg.runs.length})`)
      .join('; ');
    lines.push(
      [
        pad(agg.strategy, 14),
        pad(st.medianStallCount, 6, true),
        pad(fmtTime(st.medianStallActiveSeconds), 7, true),
        pad(fmtTime(st.medianStallWallSeconds), 8, true),
        pad(fmtTime(st.maxStallActiveSeconds), 7, true),
        top || '-',
      ].join(' '),
    );
  }
  lines.push('');

  // 6. Goal pacing table across key styles.
  lines.push('## Goal pacing (median wall time)');
  const questStrats = report.strategies.filter((s) => s.sensible).slice(0, 7);
  lines.push([pad('#', 2, true), pad('goal', 36), ...questStrats.map((s) => pad(s.strategy.slice(0, 10), 10, true))].join(' '));
  for (let q = 0; q < QUESTS.length; q++) {
    lines.push(
      [
        pad(q, 2, true),
        pad(QUESTS[q]!.text.slice(0, 36), 36),
        ...questStrats.map((s) => pad(fmtTime(s.questMedianWall[q]), 10, true)),
      ].join(' '),
    );
  }
  lines.push('');

  // 7. Coins / food / goods / happiness curves per style (median across seeds).
  lines.push('## Coins / food / goods / happiness curves (median across seeds)');
  for (const agg of report.strategies) {
    const run0 = agg.runs[0]!;
    lines.push(`### ${agg.strategy} (hap mean=${agg.happinessStats.mean} min=${agg.happinessStats.min} >=80%=${fmtPct(agg.happinessStats.shareAbove80)})`);
    lines.push(
      [
        pad('wall', 7, true), pad('act', 6, true), pad('lv', 4, true), pad('coins', 7, true),
        pad('food/sto', 10, true), pad('goods/cap', 9, true), pad('pop', 4, true), pad('hap', 5, true),
      ].join(' '),
    );
    for (const pt of agg.curves) {
      lines.push(
        [
          pad(fmtTime(pt.time), 7, true),
          pad(fmtTime(pt.activeTime), 6, true),
          pad(pt.level.toFixed(0), 4, true),
          pad(pt.coins, 7, true),
          pad(`${Math.round(pt.food)}/${pt.storage}`, 10, true),
          pad(`${pt.goods}/${pt.goodsCapacity}`, 9, true),
          pad(pt.population, 4, true),
          pad(pt.happiness.toFixed(1), 5, true),
        ].join(' '),
      );
    }
    const builtStr = Object.entries(run0.buildingCounts)
      .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
      .slice(0, 14)
      .map(([k, v]) => `${k}:${v}`)
      .join(' ');
    const upgStr = Object.entries(run0.upgradeCounts)
      .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
      .map(([k, v]) => `${k}:${v}`)
      .join(' ');
    lines.push(`   buildings(s0): ${builtStr || '-'}`);
    lines.push(`   upgrades(s0):  ${upgStr || '-'}`);
  }
  lines.push('');

  // 8. Buildings never worth building (static + empirical across sensible styles).
  lines.push('## Buildings never worth building (static dominance / 0 economy value / unbuilt by sensible styles)');
  if (report.neverWorthBuilding.length === 0) {
    lines.push('None — every buildable building and upgrade tier was worth building.');
  } else {
    lines.push([pad('kind', 20), pad('cat', 8), pad('lv', 2, true), pad('cost', 5, true), pad('built', 5, true), 'reason'].join(' '));
    for (const v of report.neverWorthBuilding) {
      lines.push(
        [
          pad(v.isUpgrade ? `${v.kind} (upg)` : v.kind, 20),
          pad(v.category ?? '-', 8),
          pad(v.level, 2, true),
          pad(v.cost, 5, true),
          pad(v.totalBuiltAcrossStyles, 5, true),
          v.reasons.join('; '),
        ].join(' '),
      );
    }
  }
  lines.push('');

  // 9. Static tables: crops, animal pens, all upgrades.
  lines.push('## Crops (derived from src/sim/defs.ts)');
  lines.push(
    [
      pad('crop', 10), pad('lv', 2, true), pad('grow', 5, true), pad('cost', 4, true),
      pad('net$', 4, true), pad('food', 4, true), pad('xp', 3, true),
      pad('surp$/s', 7, true), pad('xp/s', 6, true), pad('surp$/h', 7, true), 'dominated(every style)',
    ].join(' '),
  );
  for (const c of report.cropAnalysis) {
    lines.push(
      [
        pad(c.kind, 10), pad(c.level, 2, true), pad(`${c.growTime}s`, 5, true), pad(c.cost, 4, true),
        pad(c.netCoins, 4, true), pad(c.food, 4, true), pad(c.xp, 3, true),
        pad(c.surplusCoinsPerSec.toFixed(3), 7, true), pad(c.xpPerSec.toFixed(3), 6, true),
        pad(c.surplusCoinsPerHarvest.toFixed(0), 7, true),
        c.strictlyDominatedEverywhere.length > 0 ? c.strictlyDominatedEverywhere.join(',') : '-',
      ].join(' '),
    );
  }
  lines.push('');

  lines.push('## All building upgrades (derived from src/sim/defs.ts `upgradeTo`)');
  lines.push(
    [
      pad('upgrade', 22), pad('lv', 2, true), pad('price', 5, true), pad('xp', 3, true),
      pad('+hou', 4, true), pad('+job', 4, true), pad('+sto', 4, true), pad('+gds', 4, true),
      pad('+rad', 4, true), pad('+bty', 4, true), pad('payback', 9, true),
    ].join(' '),
  );
  for (const u of report.upgradeAnalysis) {
    const rad = u.addedWaterRadius || u.addedMarketRadius || u.addedBeautyRadius;
    lines.push(
      [
        pad(`${u.from}->${u.to}`, 22), pad(u.level, 2, true), pad(u.upgradeCost, 5, true), pad(u.xp, 3, true),
        pad(u.addedHousing ? `+${u.addedHousing}` : '-', 4, true),
        pad(u.addedJobs ? `+${u.addedJobs}` : '-', 4, true),
        pad(u.addedStorage ? `+${u.addedStorage}` : '-', 4, true),
        pad(u.addedGoodsStorage ? `+${u.addedGoodsStorage}` : '-', 4, true),
        pad(rad ? `+${rad}` : '-', 4, true),
        pad(u.addedBeauty ? `+${u.addedBeauty}` : '-', 4, true),
        pad(fmtTime(u.upgradePaybackSeconds), 9, true),
      ].join(' '),
    );
  }
  lines.push('');

  lines.push('## Animal pens / producers (derived from src/sim/defs.ts `produce`)');
  lines.push(
    [
      pad('kind', 10), pad('lv', 2, true), pad('cost', 4, true), pad('time', 5, true),
      pad('food', 4, true), pad('coin', 4, true), pad('xp', 3, true),
      pad('surp$/s', 7, true), pad('payback', 9, true),
    ].join(' '),
  );
  for (const p of report.produceAnalysis) {
    lines.push(
      [
        pad(p.kind, 10), pad(p.level, 2, true), pad(p.cost, 4, true), pad(`${p.seconds}s`, 5, true),
        pad(p.food, 4, true), pad(p.coins, 4, true), pad(p.xp, 3, true),
        pad(p.surplusCoinsPerSec.toFixed(3), 7, true), pad(fmtTime(p.paybackSecondsSurplus), 9, true),
      ].join(' '),
    );
  }
  lines.push('');

  // 10. Dead-end probes.
  lines.push('## Dead-end probes (seed 0)');
  for (const p of report.deadEndProbes) {
    lines.push(
      `- ${p.name}: coins=${p.coins}, food=${p.food}, pop=${p.population}, `
      + `deadEnd(noWild)=${p.deadEndIgnoringWild}, deadEnd(withWild)=${p.deadEndWithWild}`,
    );
  }

  // 11. Loophole hunt (when included).
  if (report.loopholes && report.loopholes.length > 0) {
    lines.push('');
    lines.push(`## Loophole hunt (${report.loopholes.length} findings, most serious first)`);
    for (const f of report.loopholes) {
      lines.push(`- [${f.severity.toUpperCase()}/${f.kind}] ${f.title} (${f.stateLabel})`);
      lines.push(`  Steps: ${f.steps.join(' -> ')}`);
      lines.push(`  Amounts: ${f.amounts}`);
    }
  }

  return lines.join('\n');
}

export function formatCompareReport(
  before: BalanceReport,
  after: BalanceReport,
  beforeLabel = 'before',
  afterLabel = 'after',
): string {
  const lines: string[] = [];
  lines.push('Meadowmere Balance Comparison');
  lines.push(`Before: ${beforeLabel} (hours=${before.config.activeHours}h, seeds=[${before.config.seeds.join(',')}], runtime=${(before.runtimeMs / 1000).toFixed(2)}s)`);
  lines.push(`After:  ${afterLabel} (hours=${after.config.activeHours}h, seeds=[${after.config.seeds.join(',')}], runtime=${(after.runtimeMs / 1000).toFixed(2)}s)`);
  if (before.runtimeMs > 0) {
    const pct = ((after.runtimeMs - before.runtimeMs) / before.runtimeMs) * 100;
    lines.push(`Runtime delta: ${(after.runtimeMs - before.runtimeMs) >= 0 ? '+' : ''}${((after.runtimeMs - before.runtimeMs) / 1000).toFixed(2)}s (${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%)`);
  }
  lines.push('');

  const beforeMap = new Map(before.strategies.map((s) => [s.strategy, s]));
  const afterMap = new Map(after.strategies.map((s) => [s.strategy, s]));
  const ids = [...new Set([...beforeMap.keys(), ...afterMap.keys()])];

  const fmtDelta = (a: number, b: number, suffix = ''): string => {
    const d = b - a;
    if (Math.abs(d) < 1e-9) return '=';
    const sign = d > 0 ? '+' : '';
    return `${sign}${Number.isInteger(d) ? d : d.toFixed(1)}${suffix}`;
  };
  const fmtTimeDelta = (a: number | null | undefined, b: number | null | undefined): string => {
    if (a == null && b == null) return '-';
    if (a == null) return `->${fmtTime(b)}`;
    if (b == null) return `${fmtTime(a)}->-`;
    const d = b - a;
    if (Math.abs(d) < 0.5) return `${fmtTime(b)} (=)`;
    return `${fmtTime(b)} (${d > 0 ? '+' : '-'}${fmtTime(Math.abs(d))})`;
  };

  let diffCount = 0;

  lines.push('## Strategy outcome deltas (after vs before)');
  lines.push(
    [
      pad('strategy', 14), pad('lv', 8, true), pad('coins', 14, true),
      pad('pop', 10, true), pad('hap', 10, true), pad('quest', 10, true),
      pad('upgs', 8, true), pad('plots', 8, true), pad('stalls', 8, true),
    ].join(' '),
  );
  for (const id of ids) {
    const a = beforeMap.get(id);
    const b = afterMap.get(id);
    if (!a) {
      diffCount++;
      lines.push(`${pad(id, 14)} (added in after: lv=${b!.medianFinalLevel}, coins=${b!.medianFinalCoins}, pop=${b!.medianFinalPop})`);
      continue;
    }
    if (!b) {
      diffCount++;
      lines.push(`${pad(id, 14)} (removed in after)`);
      continue;
    }
    const rowDiff =
      a.medianFinalLevel !== b.medianFinalLevel
      || a.medianFinalCoins !== b.medianFinalCoins
      || a.medianFinalPop !== b.medianFinalPop
      || a.medianFinalHappiness !== b.medianFinalHappiness
      || a.medianFinalQuest !== b.medianFinalQuest
      || a.medianUpgradeCount !== b.medianUpgradeCount
      || a.medianPlotsBought !== b.medianPlotsBought
      || a.stallSummary.medianStallCount !== b.stallSummary.medianStallCount;
    if (rowDiff) diffCount++;
    lines.push(
      [
        pad(id, 14),
        pad(fmtDelta(a.medianFinalLevel, b.medianFinalLevel), 8, true),
        pad(fmtDelta(a.medianFinalCoins, b.medianFinalCoins), 14, true),
        pad(fmtDelta(a.medianFinalPop, b.medianFinalPop), 10, true),
        pad(fmtDelta(a.medianFinalHappiness, b.medianFinalHappiness), 10, true),
        pad(fmtDelta(a.medianFinalQuest, b.medianFinalQuest), 10, true),
        pad(fmtDelta(a.medianUpgradeCount, b.medianUpgradeCount), 8, true),
        pad(fmtDelta(a.medianPlotsBought, b.medianPlotsBought), 8, true),
        pad(fmtDelta(a.stallSummary.medianStallCount, b.stallSummary.medianStallCount), 8, true),
      ].join(' '),
    );
  }
  lines.push('');

  lines.push('## Era pacing deltas (median wall time)');
  lines.push([pad('strategy', 14), ...ERAS.slice(1).map((e) => pad(e.name, 18, true))].join(' '));
  for (const id of ids) {
    const a = beforeMap.get(id);
    const b = afterMap.get(id);
    if (!a || !b) continue;
    const cols = ERAS.slice(1).map((e) => {
      const ta = a.upgradeMedianWall[e.hall];
      const tb = b.upgradeMedianWall[e.hall];
      if ((ta ?? null) !== (tb ?? null)) diffCount++;
      return pad(fmtTimeDelta(ta, tb), 18, true);
    });
    lines.push([pad(id, 14), ...cols].join(' '));
  }
  lines.push('');

  lines.push('## Level pacing deltas (levels that changed)');
  let anyLevelDiff = false;
  for (const id of ids) {
    const a = beforeMap.get(id);
    const b = afterMap.get(id);
    if (!a || !b) continue;
    const changes: string[] = [];
    for (let lv = 2; lv <= MAX_LEVEL; lv++) {
      const ta = a.levelMedianWall[lv];
      const tb = b.levelMedianWall[lv];
      if ((ta ?? null) !== (tb ?? null)) {
        diffCount++;
        changes.push(`L${lv}: ${fmtTimeDelta(ta, tb)}`);
      }
    }
    if (changes.length > 0) {
      anyLevelDiff = true;
      lines.push(`  ${pad(id, 14)} ${changes.join(', ')}`);
    }
  }
  if (!anyLevelDiff) lines.push('  None.');
  lines.push('');

  const beforeBad = new Set(before.neverWorthBuilding.map((v) => v.kind));
  const afterBad = new Set(after.neverWorthBuilding.map((v) => v.kind));
  const addedBad = [...afterBad].filter((k) => !beforeBad.has(k));
  const clearedBad = [...beforeBad].filter((k) => !afterBad.has(k));
  lines.push('## Building verdict changes');
  if (addedBad.length === 0 && clearedBad.length === 0) {
    lines.push('  None.');
  } else {
    diffCount++;
    if (addedBad.length > 0) lines.push(`  Newly flagged: ${addedBad.join(', ')}`);
    if (clearedBad.length > 0) lines.push(`  Cleared:       ${clearedBad.join(', ')}`);
  }
  lines.push('');
  lines.push(diffCount === 0 ? 'Summary: No pacing or outcome differences.' : `Summary: ${diffCount} difference(s) found.`);
  return lines.join('\n');
}

export function assembleReport(
  config: BalanceConfig,
  strategies: StrategySpec[],
  runsByStrategy: Map<string, RunSummary[]>,
  cropBenchmarks: CropBenchmarkRow[],
  deadEndProbes: DeadEndProbe[],
  runtimeMs: number,
  catalog: Catalog = buildCatalog(),
  loopholes?: LoopholeFinding[],
): BalanceReport {
  const aggregates = strategies.map((spec) => aggregateStrategy(spec, runsByStrategy.get(spec.id) ?? [], catalog));
  const cropAnalysis = analyzeCrops(catalog);
  const produceAnalysis = analyzeProduce(catalog);
  const upgradeAnalysis = analyzeUpgrades(catalog);
  const buildingAnalysis = analyzeBuildings(catalog);
  const { all: buildingVerdicts, neverWorthBuilding } = evaluateBuildingVerdicts(
    catalog,
    buildingAnalysis,
    upgradeAnalysis,
    aggregates,
  );

  return {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    runtimeMs,
    config,
    constants: exportConstants(),
    cropAnalysis,
    produceAnalysis,
    upgradeAnalysis,
    buildingAnalysis,
    buildingVerdicts,
    neverWorthBuilding,
    deadEndProbes,
    ...(loopholes !== undefined ? { loopholes } : {}),
    strategies: aggregates,
    cropBenchmarks,
  };
}

/** Synchronous, pure report generator (no Node builtins; safe for browser/tests). */
export function buildReport(
  config: BalanceConfig,
  styles?: string[] | null,
  opts?: { includeCropBenchmarks?: boolean; includeDeadEndProbes?: boolean; includeLoopholes?: boolean },
): BalanceReport {
  const t0 = performance.now();
  const catalog = buildCatalog();
  let strategies = defaultStrategies(config.activeHours, config.awayHours, config.apm, config.stallMinutes);
  if (styles && styles.length > 0) {
    const wanted = new Set(styles);
    strategies = strategies.filter((s) => wanted.has(s.id));
  }
  const runsByStrategy = new Map<string, RunSummary[]>();
  for (const spec of strategies) {
    runsByStrategy.set(spec.id, config.seeds.map((seed) => runStrategy(spec, catalog, seed)));
  }
  const cropBenchmarks = opts?.includeCropBenchmarks === false
    ? []
    : runCropComparison(catalog, config.seeds[0] ?? 101, config.apm);
  const deadEndProbes = opts?.includeDeadEndProbes === false
    ? []
    : runDeadEndProbes(catalog, config.seeds[0] ?? 101);
  const loopholes = opts?.includeLoopholes ? runLoopholeHunt(catalog, config.seeds[0] ?? 101) : undefined;
  return assembleReport(config, strategies, runsByStrategy, cropBenchmarks, deadEndProbes, Math.round(performance.now() - t0), catalog, loopholes);
}

export type {
  BuildingAnalysisRow, BuildingVerdict, CropAnalysisRow, CropBenchmarkRow, DeadEndProbe, ProduceAnalysisRow,
  UpgradeAnalysisRow,
};
