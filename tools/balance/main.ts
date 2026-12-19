import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { analyzeBuildings, analyzeCrops, analyzeProduce, analyzeUpgrades, buildCatalog, exportConstants } from './catalog';
import { aggregateStrategy, formatTextReport } from './report';
import { defaultStrategies, runCropComparison, runDeadEndProbes, runStrategy } from './strategies';
import type { BalanceReport } from './types';

function parseArgs(argv: string[]): {
  seeds: number[];
  activeHours: number;
  awayHours: number;
  apm: number;
  outPath: string;
} {
  let seeds = [101, 202, 303];
  let activeHours = 2;
  let awayHours = 72;
  let apm = 24;
  let outPath = join(tmpdir(), 'meadowmere-balance.json');

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--seeds' && next) {
      seeds = next.split(',').map((s) => Number.parseInt(s.trim(), 10)).filter(Number.isFinite);
      i++;
    } else if (arg === '--hours' && next) {
      activeHours = Number.parseFloat(next);
      i++;
    } else if (arg === '--away-hours' && next) {
      awayHours = Number.parseFloat(next);
      i++;
    } else if (arg === '--apm' && next) {
      apm = Number.parseFloat(next);
      i++;
    } else if (arg === '--out' && next) {
      outPath = next;
      i++;
    }
  }
  return { seeds, activeHours, awayHours, apm, outPath };
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
  const { seeds, activeHours, awayHours, apm, outPath } = parseArgs(argv);
  const catalog = buildCatalog();
  const strategies = defaultStrategies(activeHours, awayHours, apm);

  const aggregates = strategies.map((spec) => {
    const runs = seeds.map((seed) => runStrategy(spec, catalog, seed));
    return aggregateStrategy(spec, runs);
  });

  const cropBenchmarks = runCropComparison(catalog, seeds[0] ?? 101, apm);
  const deadEndProbes = runDeadEndProbes(catalog, seeds[0] ?? 101);

  const report: BalanceReport = {
    generatedAt: new Date().toISOString(),
    constants: exportConstants(),
    cropAnalysis: analyzeCrops(catalog),
    produceAnalysis: analyzeProduce(catalog),
    upgradeAnalysis: analyzeUpgrades(),
    buildingAnalysis: analyzeBuildings(catalog),
    deadEndProbes,
    strategies: aggregates,
  };

  writeFileSync(outPath, JSON.stringify({ ...report, cropBenchmarks }, null, 2));
  console.log(formatTextReport(report, cropBenchmarks, outPath));
}
