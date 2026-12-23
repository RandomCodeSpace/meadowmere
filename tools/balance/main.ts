import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism, constants, setPriority, tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { encodeBackupSync, serialize } from '../../src/sim/save';
import { parseArgs as parseCliArgs, type CliOptions } from './args';
import { buildCatalog, type Catalog } from './catalog';
import { FOLLOWERS } from '../../tests/follower';
import { formatFollowers, runFollower, type FollowerResult } from './followers';
import { runLoopholeHunt } from './loopholes';
import { assembleReport, formatCompareReport, formatTextReport } from './report';
import {
  defaultStrategies, runCropComparison, runDeadEndProbes, runStrategy,
  type StrategySpec,
} from './strategies';
import type { BalanceReport, CropBenchmarkRow, DeadEndProbe, LoopholeFinding, RunSummary } from './types';

export type { CliOptions };

export function defaultJobs(): number {
  return Math.max(1, Math.floor(availableParallelism() / 2));
}

function lowerPriority(): void {
  try {
    setPriority(0, constants.priority.PRIORITY_LOW);
  } catch {
    // Some environments restrict process priority changes.
  }
}

export function parseArgs(argv: string[]): CliOptions {
  return parseCliArgs(argv, { jobs: defaultJobs() });
}

function selectStrategies(opts: CliOptions): StrategySpec[] {
  let strategies = defaultStrategies(opts.activeHours, opts.awayHours, opts.apm, opts.stallMinutes);
  if (opts.styles && opts.styles.length > 0) {
    const wanted = new Set(opts.styles);
    strategies = strategies.filter((s) => wanted.has(s.id));
  }
  if (!opts.landmarks) strategies = strategies.map((s) => ({ ...s, landmarks: false }));
  return strategies;
}

type WorkerJob =
  | { id: number; label: string; kind: 'strategy'; spec: StrategySpec; seed: number; saves: string | null }
  | { id: number; label: string; kind: 'crops'; seed: number; apm: number }
  | { id: number; label: string; kind: 'probes'; seed: number }
  | { id: number; label: string; kind: 'loopholes'; seed: number }
  | { id: number; label: string; kind: 'follower'; player: number; n: number };

/** Plays one village; with `saves` it leaves the village there as it stood at the start and the end of each age: a save, and a backup to load in Settings. */
function play(job: Extract<WorkerJob, { kind: 'strategy' }>, catalog: Catalog): RunSummary {
  const { saves } = job;
  if (!saves) return runStrategy(job.spec, catalog, job.seed);
  mkdirSync(saves, { recursive: true });
  return runStrategy(job.spec, catalog, job.seed, undefined, (state, age, when) => {
    const file = join(saves, `${job.spec.id}-${job.seed}-age${age}-${when}`);
    writeFileSync(`${file}.json`, JSON.stringify(serialize(state, Date.now())));
    writeFileSync(`${file}.txt`, encodeBackupSync(state, Date.now()));
  });
}

type WorkerReply =
  | { id: number; label: string; kind: 'strategy'; result: RunSummary }
  | { id: number; label: string; kind: 'crops'; result: CropBenchmarkRow[] }
  | { id: number; label: string; kind: 'probes'; result: DeadEndProbe[] }
  | { id: number; label: string; kind: 'loopholes'; result: LoopholeFinding[] }
  | { id: number; label: string; kind: 'follower'; result: FollowerResult };

function run(job: WorkerJob, catalog: Catalog): WorkerReply {
  const { id, label } = job;
  switch (job.kind) {
    case 'strategy': return { id, label, kind: job.kind, result: play(job, catalog) };
    case 'crops': return { id, label, kind: job.kind, result: runCropComparison(catalog, job.seed, job.apm) };
    case 'probes': return { id, label, kind: job.kind, result: runDeadEndProbes(catalog, job.seed) };
    case 'loopholes': return { id, label, kind: job.kind, result: runLoopholeHunt(catalog, job.seed) };
    case 'follower': return { id, label, kind: job.kind, result: runFollower(job.player, job.n) };
  }
}

if (!isMainThread && parentPort) {
  lowerPriority();
  const catalog = buildCatalog();
  parentPort.on('message', (job: WorkerJob) => parentPort!.postMessage(run(job, catalog)));
}

function createProgress(total: number, workers: number, t0: number): {
  tick: (done: number, label: string) => void;
  finish: () => void;
} {
  const tty = Boolean(process.stderr.isTTY);
  const render = (done: number, label: string): string => {
    const pct = total > 0 ? Math.round((done / total) * 100) : 100;
    const secs = ((performance.now() - t0) / 1000).toFixed(1);
    return `Balance: ${done}/${total} (${pct}%) | ${workers}w | ${secs}s | ${label}`;
  };
  if (tty) {
    process.stderr.write(`\r${render(0, 'starting')}\x1b[K`);
  }
  return {
    tick(done: number, label: string): void {
      if (tty) {
        process.stderr.write(`\r${render(done, label)}\x1b[K`);
      }
    },
    finish(): void {
      const line = render(total, 'done');
      if (tty) {
        process.stderr.write(`\r${line}\x1b[K\n`);
      } else {
        process.stderr.write(`${line}\n`);
      }
    },
  };
}

/** Does all the jobs, on so many worker threads at most, and returns each one's result by its id. */
async function runPool(jobs: readonly WorkerJob[], maxWorkers: number, t0: number, workerEntry?: string): Promise<Map<number, WorkerReply>> {
  const workerCount = workerEntry ? Math.max(1, Math.min(maxWorkers, jobs.length)) : 1;
  const progress = createProgress(jobs.length, workerCount, t0);
  const results = new Map<number, WorkerReply>();

  if (!workerEntry || workerCount <= 1) {
    const catalog = buildCatalog();
    let done = 0;
    for (const job of jobs) {
      results.set(job.id, run(job, catalog));
      done++;
      progress.tick(done, job.label);
    }
    progress.finish();
  } else {
    let cursor = 0;
    let done = 0;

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
          done++;
          remaining--;
          progress.tick(done, reply.label);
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
    progress.finish();
  }
  return results;
}

async function runJobs(opts: CliOptions, workerEntry?: string): Promise<BalanceReport> {
  const t0 = performance.now();
  const strategies = selectStrategies(opts);

  // Schedule heaviest jobs first so all workers finish together.
  const jobs: WorkerJob[] = [];
  let nextId = 0;
  const strategyJobs: Array<{ jobId: number; strategyId: string; seedIndex: number }> = [];
  const orderedSpecs = [...strategies].sort((a, b) => b.session.horizonSeconds - a.session.horizonSeconds);
  for (const spec of orderedSpecs) {
    opts.seeds.forEach((seed, seedIndex) => {
      const jobId = nextId++;
      jobs.push({ id: jobId, label: `${spec.id}#${seed}`, kind: 'strategy', spec, seed, saves: opts.saves });
      strategyJobs.push({ jobId, strategyId: spec.id, seedIndex });
    });
  }
  const cropsJobId = nextId++;
  jobs.push({ id: cropsJobId, label: 'crops', kind: 'crops', seed: opts.seeds[0] ?? 101, apm: opts.apm });
  const probesJobId = nextId++;
  jobs.push({ id: probesJobId, label: 'probes', kind: 'probes', seed: opts.seeds[0] ?? 101 });
  const loopholesJobId = opts.loopholes ? nextId++ : -1;
  if (opts.loopholes) jobs.push({ id: loopholesJobId, label: 'loopholes', kind: 'loopholes', seed: opts.seeds[0] ?? 101 });

  const results = await runPool(jobs, opts.jobs, t0, workerEntry);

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
  if (opts.compare) {
    const [beforePath, afterPath] = opts.compare;
    const before = JSON.parse(readFileSync(beforePath, 'utf8')) as BalanceReport;
    const after = JSON.parse(readFileSync(afterPath, 'utf8')) as BalanceReport;
    console.log(formatCompareReport(before, after, beforePath, afterPath));
    return;
  }
  lowerPriority();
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
  if (opts.followers) {
    // The slowest players first, so that all workers finish together.
    const jobs = FOLLOWERS.flatMap(({ who }, player) => Array.from({ length: opts.followers }, (_, i): WorkerJob =>
      ({ id: player * opts.followers + i, label: `${who}#${i + 1}`, kind: 'follower', player, n: i + 1 }))).reverse();
    const replies = [...(await runPool(jobs, opts.jobs, performance.now(), workerEntry)).values()];
    console.log(formatFollowers(replies.flatMap((r) => (r.kind === 'follower' ? [r.result] : []))));
    return;
  }
  const report = await runJobs(opts, workerEntry);
  console.log(formatTextReport(report, saveReport(opts.outPath, report)));
}
