import { MAX_LEVEL } from '../../src/sim/defs';
import { QUESTS } from '../../src/sim/quests';
import type {
  BalanceReport, BuildingAnalysisRow, CropAnalysisRow, DeadEndProbe,
  ProduceAnalysisRow, RunSummary, StrategyAggregate, UpgradeAnalysisRow,
} from './types';
import type { CropBenchmarkRow, StrategySpec } from './strategies';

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

export function aggregateStrategy(spec: StrategySpec, runs: RunSummary[]): StrategyAggregate {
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

  return {
    strategy: spec.id,
    description: spec.description,
    session: spec.session,
    seeds: runs.map((r) => r.seed),
    runs,
    levelMedianWall,
    levelMedianActive,
    questMedianWall,
    deadEndCount: runs.filter((r) => r.endReason === 'dead_end').length,
    medianFinalLevel: median(runs.map((r) => r.finalLevel)),
    medianFinalCoins: Math.round(median(runs.map((r) => r.finalCoins))),
    medianFinalPop: Math.round(median(runs.map((r) => r.finalPopulation))),
    medianFinalHappiness: Math.round(median(runs.map((r) => r.finalHappiness)) * 10) / 10,
    medianFinalQuest: Math.round(median(runs.map((r) => r.finalQuest))),
  };
}

function pad(s: string | number, w: number, right = false): string {
  const str = String(s);
  return right ? str.padStart(w) : str.padEnd(w);
}

export function formatTextReport(
  report: BalanceReport,
  cropBenchmarks: CropBenchmarkRow[],
  jsonPath: string,
): string {
  const lines: string[] = [];
  lines.push('Meadowmere Balance Report');
  lines.push(`Generated: ${report.generatedAt}`);
  lines.push(`JSON report: ${jsonPath}`);
  lines.push('');

  // 1. Crop economics table.
  lines.push('## Crops (derived from src/sim/defs.ts)');
  lines.push(
    [
      pad('crop', 9), pad('lv', 2, true), pad('grow', 5, true), pad('cost', 4, true),
      pad('net$', 4, true), pad('food', 4, true), pad('xp', 3, true),
      pad('net$/s', 7, true), pad('surp$/s', 7, true), pad('food/s', 6, true),
      pad('xp/s', 6, true), pad('surp$/h', 7, true), pad('dominated(active)', 44), 'dominated(every style)',
    ].join(' '),
  );
  for (const c of report.cropAnalysis) {
    lines.push(
      [
        pad(c.kind, 9), pad(c.level, 2, true), pad(`${c.growTime}s`, 5, true), pad(c.cost, 4, true),
        pad(c.netCoins, 4, true), pad(c.food, 4, true), pad(c.xp, 3, true),
        pad(c.netCoinsPerSec.toFixed(3), 7, true), pad(c.surplusCoinsPerSec.toFixed(3), 7, true),
        pad(c.foodPerSec.toFixed(3), 6, true), pad(c.xpPerSec.toFixed(3), 6, true),
        pad(c.surplusCoinsPerHarvest.toFixed(0), 7, true),
        pad(c.strictlyDominatedByAtActive.length > 0 ? c.strictlyDominatedByAtActive.join(',') : '-', 44),
        c.strictlyDominatedEverywhere.length > 0 ? c.strictlyDominatedEverywhere.join(',') : '-',
      ].join(' '),
    );
  }
  lines.push('');

  // 2. Crop head-to-head benchmark.
  lines.push('## Crop head-to-head (4 fixed fields, full storage, level max)');
  lines.push(
    [pad('crop', 9), pad('mode', 14), pad('coinsΔ', 8, true), pad('xpΔ', 6, true), pad('harvests', 8, true)].join(' '),
  );
  for (const b of cropBenchmarks) {
    lines.push(
      [
        pad(b.crop, 9), pad(b.mode, 14),
        pad(b.coinsDelta >= 0 ? `+${b.coinsDelta}` : b.coinsDelta, 8, true),
        pad(`+${b.xpDelta}`, 6, true), pad(b.harvested, 8, true),
      ].join(' '),
    );
  }
  lines.push('');

  // 2b. Animal produce table.
  lines.push('## Animal pens (derived from src/sim/defs.ts `produce`)');
  lines.push(
    [
      pad('kind', 10), pad('lv', 2, true), pad('cost', 4, true), pad('sz', 3, true),
      pad('job', 3, true), pad('time', 5, true), pad('food', 4, true), pad('coin', 4, true),
      pad('xp', 3, true), pad('$/s', 6, true), pad('surp$/s', 7, true), pad('food/s', 6, true),
      pad('xp/s', 6, true), pad('payback(surp)', 13, true),
    ].join(' '),
  );
  for (const p of report.produceAnalysis) {
    lines.push(
      [
        pad(p.kind, 10), pad(p.level, 2, true), pad(p.cost, 4, true), pad(p.tiles, 3, true),
        pad(p.jobs, 3, true), pad(`${p.seconds}s`, 5, true), pad(p.food, 4, true), pad(p.coins, 4, true),
        pad(p.xp, 3, true), pad(p.coinsPerSec.toFixed(3), 6, true), pad(p.surplusCoinsPerSec.toFixed(3), 7, true),
        pad(p.foodPerSec.toFixed(3), 6, true), pad(p.xpPerSec.toFixed(3), 6, true),
        pad(fmtTime(p.paybackSecondsSurplus), 13, true),
      ].join(' '),
    );
  }
  lines.push('');

  // 2c. Home upgrade table.
  lines.push('## Home upgrades (derived from src/sim/defs.ts `upgradeTo`)');
  lines.push(
    [
      pad('upgrade', 22), pad('lv', 2, true), pad('price', 5, true), pad('total', 5, true),
      pad('+hou', 4, true), pad('$/+pop', 6, true), pad('tot$/p', 6, true), pad('xp', 3, true),
      pad('payback(maxHap)', 15, true),
    ].join(' '),
  );
  for (const u of report.upgradeAnalysis) {
    lines.push(
      [
        pad(`${u.from}->${u.to}`, 22), pad(u.level, 2, true), pad(u.upgradeCost, 5, true),
        pad(u.totalCost, 5, true), pad(`+${u.addedHousing}`, 4, true),
        pad(Math.round(u.costPerAddedVillager), 6, true), pad(Math.round(u.totalCostPerVillager), 6, true),
        pad(u.xp, 3, true), pad(fmtTime(u.upgradePaybackSeconds), 15, true),
      ].join(' '),
    );
  }
  lines.push('');

  // 3. Building value table.
  lines.push('## Buildings (derived from src/sim/defs.ts)');
  lines.push(
    [
      pad('kind', 10), pad('lv', 2, true), pad('cost', 4, true), pad('sz', 3, true),
      pad('xp', 3, true), pad('xp/$', 5, true), pad('hou', 3, true), pad('job', 3, true),
      pad('sto', 3, true), pad('bon', 4, true), pad('bty', 3, true), pad('rad', 3, true),
      pad('bty/$', 6, true), pad('bty/t', 5, true), pad('payback', 8, true), 'decor dominated by',
    ].join(' '),
  );
  for (const b of report.buildingAnalysis) {
    lines.push(
      [
        pad(b.kind, 10), pad(b.level, 2, true), pad(b.cost, 4, true), pad(b.tiles, 3, true),
        pad(b.xp, 3, true), pad(b.xpPerCoin.toFixed(2), 5, true), pad(b.housing, 3, true), pad(b.jobs, 3, true),
        pad(b.storage, 3, true), pad(b.harvestBonus > 0 ? `+${Math.round(b.harvestBonus * 100)}%` : '-', 4, true),
        pad(b.beauty, 3, true), pad(b.waterRadius || b.marketRadius || b.beautyRadius, 3, true),
        pad(b.beauty > 0 ? b.beautyPerCoin.toFixed(3) : '-', 6, true),
        pad(b.beauty > 0 ? b.beautyPerTile.toFixed(1) : '-', 5, true),
        pad(b.paybackSeconds !== null ? fmtTime(b.paybackSeconds) : '-', 8, true),
        b.dominatedDecorBy.length > 0 ? b.dominatedDecorBy.join(',') : '-',
      ].join(' '),
    );
  }
  lines.push('');

  // 4. Level pacing summary across strategies (median wall time, plus active time for casual).
  lines.push('## Level pacing (median wall time across seeds; active time in brackets for away schedules)');
  const lvHeader = [pad('strategy', 22), ...Array.from({ length: MAX_LEVEL - 1 }, (_, i) => pad(`L${i + 2}`, 7, true)), pad('end', 10)];
  lines.push(lvHeader.join(' '));
  for (const agg of report.strategies) {
    const isCasual = agg.session.awaySchedule.length > 0;
    const cols = [
      pad(agg.strategy, 22),
      ...Array.from({ length: MAX_LEVEL - 1 }, (_, i) => pad(fmtTime(agg.levelMedianWall[i + 2]), 7, true)),
      pad(agg.deadEndCount > 0 ? `DEAD(${agg.deadEndCount})` : agg.runs[0]?.endReason ?? '-', 10),
    ];
    lines.push(cols.join(' '));
    if (isCasual) {
      const actCols = [
        pad('  (active time)', 22),
        ...Array.from({ length: MAX_LEVEL - 1 }, (_, i) => pad(fmtTime(agg.levelMedianActive[i + 2]), 7, true)),
        pad(`q=${agg.medianFinalQuest}/${QUESTS.length}`, 10),
      ];
      lines.push(actCols.join(' '));
    }
  }
  lines.push('');

  // 5. Final state summary & quest pacing per strategy.
  lines.push('## Strategy summaries (median across seeds)');
  lines.push(
    [
      pad('strategy', 22), pad('wall', 7, true), pad('active', 7, true),
      pad('lv', 3, true), pad('coins', 7, true), pad('pop', 4, true),
      pad('hap', 5, true), pad('quest', 6, true), pad('harv', 5, true),
      pad('coll', 4, true), pad('upg', 3, true), pad('away$', 6, true), pad('awQ$', 5, true),
    ].join(' '),
  );
  for (const agg of report.strategies) {
    const r0 = agg.runs[0]!;
    lines.push(
      [
        pad(agg.strategy, 22),
        pad(fmtTime(median(agg.runs.map((r) => r.wallTime))), 7, true),
        pad(fmtTime(median(agg.runs.map((r) => r.activeTime))), 7, true),
        pad(agg.medianFinalLevel, 3, true),
        pad(agg.medianFinalCoins, 7, true),
        pad(agg.medianFinalPop, 4, true),
        pad(agg.medianFinalHappiness.toFixed(1), 5, true),
        pad(`${agg.medianFinalQuest}/${QUESTS.length}`, 6, true),
        pad(Math.round(median(agg.runs.map((r) => r.totalHarvested))), 5, true),
        pad(Math.round(median(agg.runs.map((r) => r.totalCollected))), 4, true),
        pad(Math.round(median(agg.runs.map((r) => r.totalUpgraded))), 3, true),
        pad(Math.round(median(agg.runs.map((r) => r.awayCoinsEarned))), 6, true),
        pad(Math.round(median(agg.runs.map((r) => r.awayGoalCoinsEarned))), 5, true),
      ].join(' '),
    );
    if (r0.awaySecondsRaw > r0.awaySecondsApplied) {
      lines.push(`   note: away capped ${fmtTime(r0.awaySecondsApplied)} / ${fmtTime(r0.awaySecondsRaw)} raw (${Math.round((r0.awaySecondsApplied / r0.awaySecondsRaw) * 100)}%)`);
    }
  }
  lines.push('');

  // 5b. Trading per strategy.
  lines.push('## Trading (median across seeds)');
  lines.push(
    [
      pad('strategy', 22), pad('orders', 6, true), pad('thrown', 6, true), pad('order$', 7, true),
      pad('sold$', 7, true), pad('merch$', 7, true), pad('bought$', 7, true), pad('trades', 6, true),
    ].join(' '),
  );
  for (const agg of report.strategies) {
    const m = (pick: (r: RunSummary) => number): number => Math.round(median(agg.runs.map(pick)));
    lines.push(
      [
        pad(agg.strategy, 22),
        pad(m((r) => r.trade.ordersFilled), 6, true),
        pad(m((r) => r.trade.ordersDiscarded), 6, true),
        pad(m((r) => r.trade.orderCoins), 7, true),
        pad(m((r) => r.trade.soldCoins), 7, true),
        pad(m((r) => r.trade.merchantSoldCoins), 7, true),
        pad(m((r) => r.trade.merchantBoughtCoins), 7, true),
        pad(m((r) => r.trade.merchantTrades), 6, true),
      ].join(' '),
    );
  }
  lines.push('');

  // 6. Goal pacing (median wall time for selected key strategies).
  lines.push('## Goal pacing (median wall time)');
  const questStrats = ['attentive', 'attentive_no_comfort', 'attentive_no_services', 'greedy', 'casual_30m', 'casual_120m']
    .map((id) => report.strategies.find((s) => s.strategy === id))
    .filter((s): s is StrategyAggregate => Boolean(s));
  lines.push([pad('#', 2, true), pad('goal', 38), ...questStrats.map((s) => pad(s.strategy.slice(0, 10), 10, true))].join(' '));
  for (let q = 0; q < QUESTS.length; q++) {
    lines.push(
      [
        pad(q, 2, true),
        pad(QUESTS[q]!.text.slice(0, 38), 38),
        ...questStrats.map((s) => pad(fmtTime(s.questMedianWall[q]), 10, true)),
      ].join(' '),
    );
  }
  lines.push('');

  // 6b. Land: when each plot was bought (median across seeds that got that far).
  lines.push('## Land purchases (median wall time, active time in brackets; price and why, first seed)');
  for (const agg of report.strategies) {
    const most = Math.max(0, ...agg.runs.map((r) => r.landTimes.length));
    if (most === 0) continue;
    lines.push(`### ${agg.strategy}: ${agg.runs.map((r) => r.landTimes.length).join('/')} plots bought by seed`);
    const first = agg.runs[0]!;
    for (let n = 1; n <= most; n++) {
      const marks = agg.runs.map((r) => r.landTimes[n - 1]).filter((m): m is NonNullable<typeof m> => m !== undefined);
      const mark = first.landTimes[n - 1];
      lines.push([
        pad(`#${n}`, 4),
        pad(fmtTime(median(marks.map((m) => m.wallTime))), 8, true),
        pad(`(${fmtTime(median(marks.map((m) => m.activeTime)))})`, 10, true),
        pad(mark ? `🪙${mark.price}` : '', 8, true),
        pad(mark ? `lv${mark.level}` : '', 5, true),
        mark ? mark.reason : '',
        marks.length < agg.runs.length ? `(${marks.length}/${agg.runs.length} seeds)` : '',
      ].join(' '));
    }
  }
  lines.push('');

  // 7. Time-series snapshots (seed 0) for main strategies.
  lines.push('## Progression snapshots (first seed)');
  for (const id of ['attentive', 'greedy', 'farmer', 'casual_30m', 'casual_120m', 'casual_240m']) {
    const agg = report.strategies.find((s) => s.strategy === id);
    if (!agg) continue;
    const run = agg.runs[0]!;
    lines.push(`### ${id} (seed ${run.seed}) — ${run.endReason}: ${run.endDetail}`);
    lines.push([pad('time', 7, true), pad('act', 6, true), pad('lv', 2, true), pad('pop', 3, true), pad('hap', 5, true), pad('coins', 7, true), pad('food', 6, true), pad('fld', 3, true), pad('hom', 3, true), pad('q', 2, true)].join(' '));
    // Subsample to <= 12 rows.
    const step = Math.max(1, Math.ceil(run.snapshots.length / 10));
    const shown = run.snapshots.filter((_, idx) => idx === 0 || idx === run.snapshots.length - 1 || idx % step === 0);
    for (const sn of shown) {
      lines.push(
        [
          pad(fmtTime(sn.time), 7, true), pad(fmtTime(sn.activeTime), 6, true), pad(sn.level, 2, true),
          pad(sn.population, 3, true), pad(sn.happiness.toFixed(1), 5, true), pad(sn.coins, 7, true),
          pad(sn.food.toFixed(0), 6, true), pad(sn.fields, 3, true), pad(sn.homes, 3, true), pad(sn.quest, 2, true),
        ].join(' '),
      );
    }
    const builtStr = Object.entries(run.buildingCounts).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0)).map(([k, v]) => `${k}:${v}`).join(' ');
    const cropStr = Object.entries(run.cropPlantCounts).map(([k, v]) => `${k}:${v}`).join(' ');
    lines.push(`   buildings: ${builtStr || '-'}`);
    lines.push(`   planted:   ${cropStr || '-'}`);
  }
  lines.push('');

  // 8. Dead-end probes.
  lines.push('## Dead-end probes (seed 0)');
  for (const p of report.deadEndProbes) {
    lines.push(`- ${p.name}: coins=${p.coins}, food=${p.food}, pop=${p.population}, planted=${p.plantedCrops}, inc/s=${p.incomePerSec.toFixed(3)}, playerRefund=${p.removablePlayerRefund}, wild=${p.wildRemovableCount} (${p.wildRemovableRefund}g)`);
    lines.push(`  deadEnd(noWild)=${p.deadEndIgnoringWild}, deadEnd(withWild)=${p.deadEndWithWild} | ${p.steps.join(' ')}`);
  }

  return lines.join('\n');
}

export type { CropAnalysisRow, BuildingAnalysisRow, DeadEndProbe, ProduceAnalysisRow, UpgradeAnalysisRow };
