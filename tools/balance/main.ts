import { mkdtempSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { buildCatalog } from './catalog';
import { runLoopholeHunt } from './loopholes';
import { assembleReport, buildReport, formatTextReport } from './report';
import {
  defaultStrategies, runCropComparison, runDeadEndProbes, runStrategy,
  type StrategySpec,
} from './strategies';
import type { BalanceConfig, BalanceReport, CropBenchmarkRow, DeadEndProbe, LoopholeFinding, RunSummary } from './types';

export interface CliOptions extends BalanceConfig {
  styles: string[] | null;
  outPath: string | null;
  loopholes: boolean;
  loopholesOnly: boolean;
}

export function parseArgs(argv: string[]): CliOptions {
  let seeds = [101, 202, 303];
  let activeHours = 2;
  let awayHours = 72;
  let apm = 24;
  let stallMinutes = 10;
  let styles: string[] | null = null;
  let outPath: string | null = null;
  let loopholes = false;
  let loopholesOnly = false;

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
    } else if (arg === '--stall-minutes' && next) {
      stallMinutes = Number.parseFloat(next);
      i++;
    } else if (arg === '--styles' && next) {
      styles = next.split(',').map((s) => s.trim()).filter(Boolean);
      i++;
    } else if (arg === '--out' && next) {
      outPath = next;
      i++;
    } else if (arg === '--loopholes') {
      loopholes = true;
    } else if (arg === '--loopholes-only') {
      loopholes = true;
      loopholesOnly = true;
    }
  }
  return { seeds, activeHours, awayHours, apm, stallMinutes, styles, outPath, loopholes, loopholesOnly };
}

function selectStrategies(opts: CliOptions): StrategySpec[] {
  let strategies = defaultStrategies(opts.activeHours, opts.awayHours, opts.apm, opts.stallMinutes);
  if (opts.styles && opts.styles.length > 0) {
    const wanted = new Set(opts.styles);
    strategies = strategies.filter((s) => wanted.has(s.id));
  }
  return strategies;
}

type WorkerJob =
  | { id: number; kind: 'strategy'; spec: StrategySpec; seed: number }
  | { id: number; kind: 'crops'; seed: number; apm: number }
  | { id: number; kind: 'probes'; seed: number }
  | { id: number; kind: 'loopholes'; seed: number };

type WorkerReply =
  | { id: number; kind: 'strategy'; result: RunSummary }
  | { id: number; kind: 'crops'; result: CropBenchmarkRow[] }
  | { id: number; kind: 'probes'; result: DeadEndProbe[] }
  | { id: number; kind: 'loopholes'; result: LoopholeFinding[] };

if (!isMainThread && parentPort) {
  const catalog = buildCatalog();
  parentPort.on('message', (job: WorkerJob) => {
    if (job.kind === 'strategy') {
      parentPort!.postMessage({ id: job.id, kind: 'strategy', result: runStrategy(job.spec, catalog, job.seed) } satisfies WorkerReply);
    } else if (job.kind === 'crops') {
      parentPort!.postMessage({ id: job.id, kind: 'crops', result: runCropComparison(catalog, job.seed, job.apm) } satisfies WorkerReply);
    } else if (job.kind === 'probes') {
      parentPort!.postMessage({ id: job.id, kind: 'probes', result: runDeadEndProbes(catalog, job.seed) } satisfies WorkerReply);
    } else if (job.kind === 'loopholes') {
      parentPort!.postMessage({ id: job.id, kind: 'loopholes', result: runLoopholeHunt(catalog, job.seed) } satisfies WorkerReply);
    }
  });
}

async function runParallel(opts: CliOptions, workerEntry: string): Promise<BalanceReport> {
  const t0 = performance.now();
  const strategies = selectStrategies(opts);

  // Schedule heaviest jobs (long away schedules) first so all cores finish together.
  const jobs: WorkerJob[] = [];
  let nextId = 0;
  const strategyJobs: Array<{ jobId: number; strategyId: string; seedIndex: number }> = [];
  const orderedSpecs = [...strategies].sort((a, b) => b.session.horizonSeconds - a.session.horizonSeconds);
  for (const spec of orderedSpecs) {
    opts.seeds.forEach((seed, seedIndex) => {
      const jobId = nextId++;
      jobs.push({ id: jobId, kind: 'strategy', spec, seed });
      strategyJobs.push({ jobId, strategyId: spec.id, seedIndex });
    });
  }
  const cropsJobId = nextId++;
  jobs.push({ id: cropsJobId, kind: 'crops', seed: opts.seeds[0] ?? 101, apm: opts.apm });
  const probesJobId = nextId++;
  jobs.push({ id: probesJobId, kind: 'probes', seed: opts.seeds[0] ?? 101 });
  const loopholesJobId = opts.loopholes ? nextId++ : -1;
  if (opts.loopholes) jobs.push({ id: loopholesJobId, kind: 'loopholes', seed: opts.seeds[0] ?? 101 });

  const workerCount = Math.max(1, Math.min(availableParallelism(), jobs.length));
  if (workerCount <= 1) {
    return buildReport(
      { seeds: opts.seeds, activeHours: opts.activeHours, awayHours: opts.awayHours, apm: opts.apm, stallMinutes: opts.stallMinutes },
      opts.styles,
    );
  }

  const results = new Map<number, WorkerReply>();
  let cursor = 0;

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    let remaining = jobs.length;
    const workers: Worker[] = [];

    const finish = (err?: Error): void => {
      if (settled) return;
      settled = true;
      for (const w of workers) void w.terminate();
      if (err) reject(err);
      else resolve();
    };

    const dispatch = (w: Worker): void => {
      if (cursor >= jobs.length) return;
      w.postMessage(jobs[cursor++]);
    };

    for (let i = 0; i < workerCount; i++) {
      const w = new Worker(workerEntry);
      workers.push(w);
      w.on('message', (reply: WorkerReply) => {
        results.set(reply.id, reply);
        remaining--;
        if (remaining === 0) finish();
        else dispatch(w);
      });
      w.on('error', (err: Error) => finish(err));
      w.on('exit', (code: number) => {
        if (!settled && code !== 0) finish(new Error(`Balance worker exited with code ${code}`));
      });
      dispatch(w);
    }
  });

  const runsByStrategy = new Map<string, RunSummary[]>();
  for (const spec of strategies) runsByStrategy.set(spec.id, new Array<RunSummary>(opts.seeds.length));
  for (const meta of strategyJobs) {
    const reply = results.get(meta.jobId);
    if (reply?.kind === 'strategy') {
      runsByStrategy.get(meta.strategyId)![meta.seedIndex] = reply.result;
    }
  }
  const cropReply = results.get(cropsJobId);
  const probeReply = results.get(probesJobId);
  const loopholeReply = loopholesJobId >= 0 ? results.get(loopholesJobId) : undefined;
  const cropBenchmarks = cropReply?.kind === 'crops' ? cropReply.result : [];
  const deadEndProbes = probeReply?.kind === 'probes' ? probeReply.result : [];
  const loopholes = loopholeReply?.kind === 'loopholes' ? loopholeReply.result : undefined;

  return assembleReport(
    { seeds: opts.seeds, activeHours: opts.activeHours, awayHours: opts.awayHours, apm: opts.apm, stallMinutes: opts.stallMinutes },
    strategies,
    runsByStrategy,
    cropBenchmarks,
    deadEndProbes,
    Math.round(performance.now() - t0),
    undefined,
    loopholes,
  );
}

/** Writes the JSON report, without `--out` into a new folder that only this user can write to, and returns its path. */
function saveReport(outPath: string | null, report: unknown): string {
  const path = outPath ?? join(mkdtempSync(join(tmpdir(), 'meadowmere-report-')), 'balance.json');
  writeFileSync(path, JSON.stringify(report, null, 2));
  return path;
}

export async function main(argv: string[] = process.argv.slice(2), workerEntry?: string): Promise<void> {
  const opts = parseArgs(argv);
  if (opts.loopholesOnly) {
    const t0 = performance.now();
    const catalog = buildCatalog();
    const loopholes = runLoopholeHunt(catalog, opts.seeds[0] ?? 101);
    const out = {
      generatedAt: new Date().toISOString(),
      runtimeMs: Math.round(performance.now() - t0),
      seed: opts.seeds[0] ?? 101,
      loopholes,
    };
    const path = saveReport(opts.outPath, out);
    console.log(`Meadowmere Loophole Hunt (${loopholes.length} findings, ${(out.runtimeMs / 1000).toFixed(2)}s)`);
    console.log(`JSON report: ${path}\n`);
    for (const f of loopholes) {
      console.log(`- [${f.severity.toUpperCase()}/${f.kind}] ${f.title} (${f.stateLabel})`);
      console.log(`  Steps: ${f.steps.join(' -> ')}`);
      console.log(`  Amounts: ${f.amounts}`);
    }
    return;
  }
  const report = workerEntry
    ? await runParallel(opts, workerEntry)
    : buildReport(
        { seeds: opts.seeds, activeHours: opts.activeHours, awayHours: opts.awayHours, apm: opts.apm, stallMinutes: opts.stallMinutes },
        opts.styles,
        { includeLoopholes: opts.loopholes },
      );
  console.log(formatTextReport(report, saveReport(opts.outPath, report)));
}
