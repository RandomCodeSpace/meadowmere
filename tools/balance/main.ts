import { readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism, constants, setPriority, tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { parseArgs as parseCliArgs, type CliOptions } from './args';
import { buildCatalog } from './catalog';
import { assembleReport, formatCompareReport, formatTextReport } from './report';
import {
  defaultStrategies, runCropComparison, runDeadEndProbes, runStrategy,
  type StrategySpec,
} from './strategies';
import type { BalanceReport, CropBenchmarkRow, DeadEndProbe, RunSummary } from './types';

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
  return parseCliArgs(argv, {
    jobs: defaultJobs(),
    outPath: join(tmpdir(), 'meadowmere-balance.json'),
  });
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
  | { id: number; label: string; kind: 'strategy'; spec: StrategySpec; seed: number }
  | { id: number; label: string; kind: 'crops'; seed: number; apm: number }
  | { id: number; label: string; kind: 'probes'; seed: number };

type WorkerReply =
  | { id: number; label: string; kind: 'strategy'; result: RunSummary }
  | { id: number; label: string; kind: 'crops'; result: CropBenchmarkRow[] }
  | { id: number; label: string; kind: 'probes'; result: DeadEndProbe[] };

if (!isMainThread && parentPort) {
  lowerPriority();
  const catalog = buildCatalog();
  parentPort.on('message', (job: WorkerJob) => {
    if (job.kind === 'strategy') {
      parentPort!.postMessage({ id: job.id, label: job.label, kind: 'strategy', result: runStrategy(job.spec, catalog, job.seed) } satisfies WorkerReply);
    } else if (job.kind === 'crops') {
      parentPort!.postMessage({ id: job.id, label: job.label, kind: 'crops', result: runCropComparison(catalog, job.seed, job.apm) } satisfies WorkerReply);
    } else if (job.kind === 'probes') {
      parentPort!.postMessage({ id: job.id, label: job.label, kind: 'probes', result: runDeadEndProbes(catalog, job.seed) } satisfies WorkerReply);
    }
  });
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
      jobs.push({ id: jobId, label: `${spec.id}#${seed}`, kind: 'strategy', spec, seed });
      strategyJobs.push({ jobId, strategyId: spec.id, seedIndex });
    });
  }
  const cropsJobId = nextId++;
  jobs.push({ id: cropsJobId, label: 'crops', kind: 'crops', seed: opts.seeds[0] ?? 101, apm: opts.apm });
  const probesJobId = nextId++;
  jobs.push({ id: probesJobId, label: 'probes', kind: 'probes', seed: opts.seeds[0] ?? 101 });

  const workerCount = workerEntry ? Math.max(1, Math.min(opts.jobs, jobs.length)) : 1;
  const progress = createProgress(jobs.length, workerCount, t0);
  const results = new Map<number, WorkerReply>();

  if (!workerEntry || workerCount <= 1) {
    const catalog = buildCatalog();
    let done = 0;
    for (const job of jobs) {
      if (job.kind === 'strategy') {
        results.set(job.id, { id: job.id, label: job.label, kind: 'strategy', result: runStrategy(job.spec, catalog, job.seed) });
      } else if (job.kind === 'crops') {
        results.set(job.id, { id: job.id, label: job.label, kind: 'crops', result: runCropComparison(catalog, job.seed, job.apm) });
      } else {
        results.set(job.id, { id: job.id, label: job.label, kind: 'probes', result: runDeadEndProbes(catalog, job.seed) });
      }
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
  const cropBenchmarks = cropReply?.kind === 'crops' ? cropReply.result : [];
  const deadEndProbes = probeReply?.kind === 'probes' ? probeReply.result : [];

  return assembleReport(
    { seeds: opts.seeds, activeHours: opts.activeHours, awayHours: opts.awayHours, apm: opts.apm, stallMinutes: opts.stallMinutes },
    strategies,
    runsByStrategy,
    cropBenchmarks,
    deadEndProbes,
    Math.round(performance.now() - t0),
  );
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
  const report = await runJobs(opts, workerEntry);
  writeFileSync(opts.outPath, JSON.stringify(report, null, 2));
  console.log(formatTextReport(report, opts.outPath));
}
