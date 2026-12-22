// Repeatable performance benchmark & profiler for Meadowmere.
// Runs the production build in headless Chromium against a deterministic busy
// village (~1,500 buildings, ~100 villagers, all regions) across 3 views × 3
// weather/time states, plus cold-load timing, download sizes, and optional CDP
// CPU profiling.

import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { brotliCompressSync, constants as zlibConstants, gzipSync } from 'node:zlib';
import type { BrowserType } from '@playwright/test';
import { TOWNHALL_X, TOWNHALL_Y } from '../../src/sim/state';
import { BENCH_SEED, buildBenchmarkSave } from './village';

interface DistFileSize {
  file: string;
  raw: number;
  gzip: number;
  brotli: number;
}

interface BundleReport {
  modelsBin: DistFileSize;
  js: { total: DistFileSize; files: DistFileSize[] };
  css: { total: DistFileSize; files: DistFileSize[] };
  thumbs: { count: number; raw: number };
  other: { indexHtml: number; swJs: number };
  totalInitialRaw: number;
  totalInitialGzip: number;
  totalInitialBrotli: number;
}

interface ColdLoadReport {
  timeToFirstFrameMs: number;
  timeToInteractiveMs: number;
  longTaskCount: number;
  longTaskTotalMs: number;
  longTaskMaxMs: number;
  jsHeapMB: number;
  saveMs: number;
  saveBytes: number;
}

interface CellReport {
  view: 'close' | 'medium' | 'far';
  weather: 'clear-day' | 'night' | 'heavy-rain';
  span: number;
  frames: number;
  cpuMs: { median: number; p95: number; p99: number; mean: number };
  frameMs: { median: number; p95: number; p99: number };
  drawCalls: number;
  triangles: number;
  programs: number;
  textures: number;
  geometries: number;
  jsHeapMB: number;
  allocKBPerFrame: number;
  gcDrops: number;
  longTaskCount: number;
  longTaskMaxMs: number;
  visibleCitizens: number;
  visibleAnimals: number;
}

export interface PerfReport {
  timestamp: string;
  commit: string;
  village: {
    seed: number;
    buildings: number;
    villagers: number;
    ownedPlots: number;
  };
  bundle: BundleReport;
  coldLoad: ColdLoadReport;
  cells: CellReport[];
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.bin': 'application/octet-stream',
  '.webmanifest': 'application/manifest+json',
  '.ico': 'image/x-icon',
};

function measureFile(root: string, rel: string): DistFileSize {
  const buf = readFileSync(join(root, rel));
  const gzip = gzipSync(buf, { level: 9 }).length;
  const brotli = brotliCompressSync(buf, {
    params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11 },
  }).length;
  return { file: rel, raw: buf.length, gzip, brotli };
}

function measureBundle(distDir: string): BundleReport {
  const assetsDir = join(distDir, 'assets');
  const assetFiles = existsSync(assetsDir) ? readdirSync(assetsDir).sort() : [];
  const jsFiles = assetFiles.filter((f) => f.endsWith('.js')).map((f) => measureFile(distDir, `assets/${f}`));
  const cssFiles = assetFiles.filter((f) => f.endsWith('.css')).map((f) => measureFile(distDir, `assets/${f}`));
  const sum = (name: string, list: DistFileSize[]): DistFileSize => ({
    file: name,
    raw: list.reduce((a, f) => a + f.raw, 0),
    gzip: list.reduce((a, f) => a + f.gzip, 0),
    brotli: list.reduce((a, f) => a + f.brotli, 0),
  });
  const jsTotal = sum('assets/*.js', jsFiles);
  const entryJs = jsFiles.find((f) => f.file.startsWith('assets/index-')) ?? jsTotal;
  const cssTotal = sum('assets/*.css', cssFiles);
  const modelFiles = readdirSync(distDir).filter((f) => /^models-(?:base|a[1-7])(?:\.[0-9a-f]+)?\.bin$/.test(f)).sort();
  const modelBufs = modelFiles.map((f) => readFileSync(join(distDir, f)));
  // Model packs are already gzipped at build time; report raw (= gzip wire size) and brotli.
  const modelsRaw = modelBufs.reduce((a, b) => a + b.length, 0);
  const modelsBrotli = modelBufs.reduce((a, b) => a + brotliCompressSync(b, {
    params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 11 },
  }).length, 0);
  const modelsBin: DistFileSize = {
    file: 'models-*.bin',
    raw: modelsRaw,
    gzip: modelsRaw,
    brotli: modelsBrotli,
  };
  const thumbsDir = join(distDir, 'thumbs');
  const thumbFiles = existsSync(thumbsDir) ? readdirSync(thumbsDir).filter((f) => f.endsWith('.png')) : [];
  const thumbRaw = thumbFiles.reduce((a, f) => a + statSync(join(thumbsDir, f)).size, 0);
  const indexHtml = existsSync(join(distDir, 'index.html')) ? statSync(join(distDir, 'index.html')).size : 0;
  const swJs = existsSync(join(distDir, 'sw.js')) ? statSync(join(distDir, 'sw.js')).size : 0;

  return {
    modelsBin,
    js: { total: jsTotal, files: jsFiles },
    css: { total: cssTotal, files: cssFiles },
    thumbs: { count: thumbFiles.length, raw: thumbRaw },
    other: { indexHtml, swJs },
    totalInitialRaw: modelsBin.raw + entryJs.raw + cssTotal.raw + indexHtml,
    totalInitialGzip: modelsBin.gzip + entryJs.gzip + cssTotal.gzip + indexHtml,
    totalInitialBrotli: modelsBin.brotli + entryJs.brotli + cssTotal.brotli + indexHtml,
  };
}

function startStaticServer(distDir: string): Promise<{ url: string; close: () => Promise<void> }> {
  return new Promise((resolvePromise, reject) => {
    const server = createServer((req: IncomingMessage, res: ServerResponse) => {
      const reqPath = (req.url ?? '/').split('?')[0]!;
      const rel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
      const full = resolve(distDir, rel);
      if (!full.startsWith(resolve(distDir)) || !existsSync(full) || statSync(full).isDirectory()) {
        res.statusCode = 404;
        res.end('Not found');
        return;
      }
      const data = readFileSync(full);
      res.setHeader('Content-Type', MIME[extname(full)] ?? 'application/octet-stream');
      res.setHeader('Content-Length', String(data.length));
      res.setHeader('Cache-Control', 'no-store');
      res.end(data);
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        reject(new Error('Failed to bind port'));
        return;
      }
      resolvePromise({
        url: `http://127.0.0.1:${addr.port}/`,
        close: () => new Promise<void>((done) => server.close(() => done())),
      });
    });
  });
}

function findChrome(): string | undefined {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  for (const p of ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']) {
    if (existsSync(p)) return p;
  }
  return undefined;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p));
  return sorted[idx]!;
}

const r1 = (n: number): number => Math.round(n * 10) / 10;
const r2 = (n: number): number => Math.round(n * 100) / 100;

interface CpuProfileNode {
  id: number;
  callFrame: { functionName: string; url: string; lineNumber: number; columnNumber: number };
  hitCount?: number;
  children?: number[];
}

interface CpuProfile {
  nodes: CpuProfileNode[];
  samples?: number[];
  timeDeltas?: number[];
}

function summarizeProfile(profile: CpuProfile, topN = 25): { selfTop: { fn: string; loc: string; ms: number; pct: number }[]; totalMs: number } {
  const byId = new Map<number, CpuProfileNode>();
  for (const n of profile.nodes) byId.set(n.id, n);
  const selfUs = new Map<number, number>();
  const samples = profile.samples ?? [];
  const deltas = profile.timeDeltas ?? [];
  let totalUs = 0;
  for (let i = 0; i < samples.length; i++) {
    const id = samples[i]!;
    const dt = deltas[i] ?? 0;
    totalUs += dt;
    selfUs.set(id, (selfUs.get(id) ?? 0) + dt);
  }
  const agg = new Map<string, { fn: string; loc: string; us: number }>();
  for (const [id, us] of selfUs) {
    const n = byId.get(id);
    if (!n) continue;
    const cf = n.callFrame;
    const fn = cf.functionName || '(anonymous)';
    const file = cf.url ? cf.url.replace(/^http:\/\/127\.0\.0\.1:\d+\//, '') : '(native)';
    const loc = cf.lineNumber >= 0 ? `${file}:${cf.lineNumber + 1}` : file;
    const key = `${fn}|${loc}`;
    const prev = agg.get(key);
    if (prev) prev.us += us;
    else agg.set(key, { fn, loc, us });
  }
  const sorted = [...agg.values()].sort((a, b) => b.us - a.us).slice(0, topN);
  const totalMs = totalUs / 1000;
  return {
    totalMs: r1(totalMs),
    selfTop: sorted.map((s) => ({
      fn: s.fn,
      loc: s.loc,
      ms: r2(s.us / 1000),
      pct: totalUs > 0 ? r1((s.us / totalUs) * 100) : 0,
    })),
  };
}

interface HeapNode {
  callFrame: { functionName: string; url: string; lineNumber: number; columnNumber: number };
  selfSize: number;
  children?: HeapNode[];
}

function summarizeHeap(root: HeapNode, topN = 20): { totalKB: number; top: { fn: string; loc: string; kb: number; pct: number }[] } {
  const agg = new Map<string, { fn: string; loc: string; bytes: number }>();
  let total = 0;
  const walk = (n: HeapNode): void => {
    if (n.selfSize > 0) {
      total += n.selfSize;
      const cf = n.callFrame;
      const fn = cf.functionName || '(anonymous)';
      const file = cf.url ? cf.url.replace(/^http:\/\/127\.0\.0\.1:\d+\//, '') : '(native)';
      const loc = cf.lineNumber >= 0 ? `${file}:${cf.lineNumber + 1}` : file;
      const key = `${fn}|${loc}`;
      const prev = agg.get(key);
      if (prev) prev.bytes += n.selfSize;
      else agg.set(key, { fn, loc, bytes: n.selfSize });
    }
    if (n.children) for (const c of n.children) walk(c);
  };
  walk(root);
  const sorted = [...agg.values()].sort((a, b) => b.bytes - a.bytes).slice(0, topN);
  return {
    totalKB: r1(total / 1024),
    top: sorted.map((s) => ({
      fn: s.fn,
      loc: s.loc,
      kb: r1(s.bytes / 1024),
      pct: total > 0 ? r1((s.bytes / total) * 100) : 0,
    })),
  };
}

function kb(bytes: number): string {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function printReport(report: PerfReport): void {
  const { village, bundle, coldLoad, cells } = report;
  console.log(`\nMeadowmere Perf Benchmark (${report.commit})`);
  console.log(`Village: seed=${village.seed}, buildings=${village.buildings}, villagers=${village.villagers}, ownedPlots=${village.ownedPlots}/64`);

  console.log('\n== Download sizes ==');
  console.log(`  models.bin : raw=${kb(bundle.modelsBin.raw)} (gzipped), br=${kb(bundle.modelsBin.brotli)}`);
  console.log(`  JS total   : raw=${kb(bundle.js.total.raw)}, gz=${kb(bundle.js.total.gzip)}, br=${kb(bundle.js.total.brotli)} (${bundle.js.files.length} chunks)`);
  for (const f of bundle.js.files) {
    console.log(`    - ${f.file}: raw=${kb(f.raw)}, gz=${kb(f.gzip)}, br=${kb(f.brotli)}`);
  }
  console.log(`  CSS total  : raw=${kb(bundle.css.total.raw)}, gz=${kb(bundle.css.total.gzip)}, br=${kb(bundle.css.total.brotli)}`);
  console.log(`  Thumbs     : ${bundle.thumbs.count} PNGs, total=${kb(bundle.thumbs.raw)}`);
  console.log(`  Initial    : raw=${kb(bundle.totalInitialRaw)}, gz=${kb(bundle.totalInitialGzip)}, br=${kb(bundle.totalInitialBrotli)}`);

  console.log('\n== Cold load ==');
  console.log(`  TTFF=${coldLoad.timeToFirstFrameMs} ms | TTI=${coldLoad.timeToInteractiveMs} ms | LongTasks=${coldLoad.longTaskCount} (total ${coldLoad.longTaskTotalMs} ms, max ${coldLoad.longTaskMaxMs} ms) | Heap=${coldLoad.jsHeapMB} MB`);
  console.log(`  Save serialize+JSON: ${coldLoad.saveMs} ms (${kb(coldLoad.saveBytes)})`);

  console.log('\n== Render matrix (iPhone 844x390 @2x, headless Chromium) ==');
  const header = [
    'View'.padEnd(7),
    'Weather'.padEnd(11),
    'CPU med/p95/p99 (ms)'.padStart(22),
    'Draws'.padStart(6),
    'Tris'.padStart(9),
    'Prg'.padStart(4),
    'Tex'.padStart(4),
    'Geo'.padStart(5),
    'HeapMB'.padStart(7),
    'AllocKB/f'.padStart(10),
    'LT'.padStart(4),
  ].join(' | ');
  console.log(header);
  console.log('-'.repeat(header.length));
  for (const c of cells) {
    const cpu = `${c.cpuMs.median.toFixed(1)}/${c.cpuMs.p95.toFixed(1)}/${c.cpuMs.p99.toFixed(1)}`;
    console.log([
      c.view.padEnd(7),
      c.weather.padEnd(11),
      cpu.padStart(22),
      String(c.drawCalls).padStart(6),
      `${(c.triangles / 1000).toFixed(1)}k`.padStart(9),
      String(c.programs).padStart(4),
      String(c.textures).padStart(4),
      String(c.geometries).padStart(5),
      c.jsHeapMB.toFixed(1).padStart(7),
      c.allocKBPerFrame.toFixed(1).padStart(10),
      String(c.longTaskCount).padStart(4),
    ].join(' | '));
  }
}

function printDiff(base: PerfReport, curr: PerfReport): void {
  console.log(`\n== Diff (${base.commit} -> ${curr.commit}) ==`);
  const delta = (a: number, b: number, unit = ''): string => {
    const d = b - a;
    const pct = a !== 0 ? ` (${d >= 0 ? '+' : ''}${((d / a) * 100).toFixed(1)}%)` : '';
    return `${a.toFixed(1)} -> ${b.toFixed(1)}${unit}${pct}`;
  };
  console.log(`  JS gz    : ${delta(base.bundle.js.total.gzip / 1024, curr.bundle.js.total.gzip / 1024, ' KB')}`);
  console.log(`  TTFF     : ${delta(base.coldLoad.timeToFirstFrameMs, curr.coldLoad.timeToFirstFrameMs, ' ms')}`);
  console.log(`  TTI      : ${delta(base.coldLoad.timeToInteractiveMs, curr.coldLoad.timeToInteractiveMs, ' ms')}`);
  console.log(`  Save     : ${delta(base.coldLoad.saveMs, curr.coldLoad.saveMs, ' ms')}`);
  for (let i = 0; i < curr.cells.length; i++) {
    const b = base.cells[i];
    const c = curr.cells[i]!;
    if (!b) continue;
    console.log(
      `  ${c.view.padEnd(6)} ${c.weather.padEnd(10)} | CPU med: ${delta(b.cpuMs.median, c.cpuMs.median, 'ms')} | Draws: ${b.drawCalls}->${c.drawCalls} | Alloc/f: ${delta(b.allocKBPerFrame, c.allocKBPerFrame, 'KB')}`,
    );
  }
}

function parseArgs(argv: string[]): {
  noBuild: boolean;
  distDir?: string;
  frames: number;
  warmup: number;
  jsonOut?: string;
  jsonOnly: boolean;
  diffPath?: string;
  profile: boolean;
  profileOut?: string;
  dpr: number;
} {
  const opts: {
    noBuild: boolean;
    distDir?: string;
    frames: number;
    warmup: number;
    jsonOut?: string;
    jsonOnly: boolean;
    diffPath?: string;
    profile: boolean;
    profileOut?: string;
    dpr: number;
  } = { noBuild: false, frames: 30, warmup: 5, jsonOnly: false, profile: false, dpr: 2 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--no-build') opts.noBuild = true;
    else if (a === '--dist' && argv[i + 1]) opts.distDir = argv[++i];
    else if (a === '--json-only') opts.jsonOnly = true;
    else if (a === '--profile') opts.profile = true;
    else if (a === '--frames' && argv[i + 1]) opts.frames = Number(argv[++i]);
    else if (a === '--warmup' && argv[i + 1]) opts.warmup = Number(argv[++i]);
    else if (a === '--json' && argv[i + 1]) opts.jsonOut = argv[++i];
    else if (a === '--diff' && argv[i + 1]) opts.diffPath = argv[++i];
    else if (a === '--profile-out' && argv[i + 1]) { opts.profile = true; opts.profileOut = argv[++i]; }
    else if (a === '--dpr' && argv[i + 1]) opts.dpr = Number(argv[++i]);
  }
  return opts;
}

export async function main(argv: string[], chromium: BrowserType): Promise<void> {
  const opts = parseArgs(argv);
  const root = process.cwd();
  const distDir = opts.distDir ? resolve(root, opts.distDir) : join(root, 'dist');
  if (!opts.distDir && (!opts.noBuild || !existsSync(join(distDir, 'index.html')))) {
    if (!opts.jsonOnly) console.log('Building production bundle...');
    execSync('pnpm build', { cwd: root, stdio: opts.jsonOnly ? 'ignore' : 'pipe' });
  }

  let commit = 'unknown';
  try {
    commit = execSync('git rev-parse --short HEAD', { cwd: root, encoding: 'utf8' }).trim();
  } catch { /* ignore */ }

  const bundle = measureBundle(distDir);
  const tVillage = performance.now();
  const { save, summary } = buildBenchmarkSave(BENCH_SEED, Date.now());
  if (!opts.jsonOnly) {
    process.stderr.write(`Built village (${summary.buildings} buildings, ${summary.villagers} villagers) in ${Math.round(performance.now() - tVillage)} ms\n`);
  }
  const server = await startStaticServer(distDir);

  const chromePath = findChrome();
  const browser = await chromium.launch({
    executablePath: chromePath,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--enable-precise-memory-info',
      '--js-flags=--expose-gc',
    ],
  });

  try {
    const context = await browser.newContext({
      viewport: { width: 844, height: 390 },
      deviceScaleFactor: opts.dpr,
    });
    const page = await context.newPage();

    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    // Inject benchmark save and lightweight frame/long-task instrumentation before the app runs.
    const savePayload = JSON.stringify({ ...save, savedAt: Date.now() });
    await page.addInitScript((rawSave: string) => {
      if (!localStorage.getItem('meadowmere.save.v1')) {
        localStorage.setItem('meadowmere.save.v1', rawSave);
      }
      const w = window as unknown as {
        __perf: {
          firstFrameAt: number;
          longTasks: { start: number; duration: number }[];
          recording: boolean;
          cpuMs: number[];
          frameMs: number[];
          heaps: number[];
          lastRafAt: number;
          cellLongTasks: { start: number; duration: number }[];
        };
      };
      const perf = {
        firstFrameAt: 0,
        longTasks: [] as { start: number; duration: number }[],
        recording: false,
        cpuMs: [] as number[],
        frameMs: [] as number[],
        heaps: [] as number[],
        allocBytes: [] as number[],
        lastRafAt: 0,
        cellLongTasks: [] as { start: number; duration: number }[],
      };
      w.__perf = perf;

      try {
        const obs = new PerformanceObserver((list) => {
          for (const e of list.getEntries()) {
            const item = { start: e.startTime, duration: e.duration };
            perf.longTasks.push(item);
            if (perf.recording) perf.cellLongTasks.push(item);
          }
        });
        obs.observe({ type: 'longtask', buffered: true });
      } catch { /* unsupported */ }

      const origRaf = window.requestAnimationFrame.bind(window);
      const mem = () => (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0;
      (perf as unknown as { origRaf: typeof origRaf }).origRaf = origRaf;
      const wrapped = new WeakMap<FrameRequestCallback, FrameRequestCallback>();
      window.requestAnimationFrame = (cb: FrameRequestCallback): number => {
        let fn = wrapped.get(cb);
        if (!fn) {
          fn = (ts: number) => {
            const m0 = perf.recording ? mem() : 0;
            const t0 = performance.now();
            cb(ts);
            const dt = performance.now() - t0;
            if (!perf.firstFrameAt && (window as unknown as { meadowmere?: unknown }).meadowmere) {
              perf.firstFrameAt = performance.now();
            }
            if (perf.recording) {
              const m1 = mem();
              perf.cpuMs.push(dt);
              if (perf.lastRafAt > 0) perf.frameMs.push(t0 - perf.lastRafAt);
              perf.lastRafAt = t0;
              perf.heaps.push(m1);
              perf.allocBytes.push(m1 - m0);
            }
          };
          wrapped.set(cb, fn);
        }
        return origRaf(fn);
      };
    }, savePayload);

    await page.goto(server.url, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => {
      const w = window as unknown as { meadowmere?: unknown; __perf?: { firstFrameAt: number } };
      return !!w.meadowmere && (w.__perf?.firstFrameAt ?? 0) > 0;
    }, null, { timeout: 60_000 });
    if (!opts.jsonOnly) process.stderr.write('Cold load first frame complete\n');

    // Wait for cold-load TTI quiet window (no long tasks for 350ms, max 8s wait) and let startup settle.
    await page.waitForTimeout(1500);

    const coldLoad = await page.evaluate(() => {
      const w = window as unknown as {
        meadowmere: { save: () => void };
        gc?: () => void;
        __perf: { firstFrameAt: number; longTasks: { start: number; duration: number }[] };
      };
      const perf = w.__perf;
      const tasks = perf.longTasks;
      let tti = perf.firstFrameAt;
      for (const t of tasks) {
        if (t.start + t.duration > tti) tti = t.start + t.duration;
      }
      w.gc?.();
      const heap = ((performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0) / (1024 * 1024);

      // Measure save() cost (serialize + JSON.stringify + localStorage.setItem).
      const runs = 10;
      const t0 = performance.now();
      for (let i = 0; i < runs; i++) w.meadowmere.save();
      const saveMs = (performance.now() - t0) / runs;
      const saveBytes = new TextEncoder().encode(localStorage.getItem('meadowmere.save.v1') ?? '').length;

      return {
        timeToFirstFrameMs: Math.round(perf.firstFrameAt * 10) / 10,
        timeToInteractiveMs: Math.round(tti * 10) / 10,
        longTaskCount: tasks.length,
        longTaskTotalMs: Math.round(tasks.reduce((a, t) => a + t.duration, 0) * 10) / 10,
        longTaskMaxMs: Math.round(tasks.reduce((a, t) => Math.max(a, t.duration), 0) * 10) / 10,
        jsHeapMB: Math.round(heap * 100) / 100,
        saveMs: Math.round(saveMs * 100) / 100,
        saveBytes,
      };
    });

    // Wait a moment for background model lightening to finish before steady-state cells.
    await page.waitForTimeout(1500);

    const views: { name: 'close' | 'medium' | 'far'; span: number }[] = [
      { name: 'close', span: 8 },
      { name: 'medium', span: 16 },
      { name: 'far', span: 96 },
    ];
    const weathers: { name: 'clear-day' | 'night' | 'heavy-rain'; time: number }[] = [
      { name: 'clear-day', time: summary.times.clearDay },
      { name: 'night', time: summary.times.night },
      { name: 'heavy-rain', time: summary.times.heavyRain },
    ];

    const cdp = opts.profile ? await context.newCDPSession(page) : null;
    if (cdp) {
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.setSamplingInterval', { interval: 100 });
      await cdp.send('HeapProfiler.enable');
    }

    const cells: CellReport[] = [];
    let profileResult: CpuProfile | null = null;
    let heapResult: HeapNode | null = null;

    for (const v of views) {
      for (const wt of weathers) {
        const shouldProfile = !!cdp && v.name === 'medium' && wt.name === 'heavy-rain';
        // Configure view and weather.
        const actualSpan = await page.evaluate(({ span, time, cx, cz }) => {
          const w = window as unknown as {
            meadowmere: {
              state: { time: number; localClock: number | null };
              renderer: { view: { x: number; z: number; span: number }; applyView: () => void };
            };
          };
          w.meadowmere.state.time = time;
          w.meadowmere.state.localClock = null;
          w.meadowmere.renderer.view.x = cx;
          w.meadowmere.renderer.view.z = cz;
          w.meadowmere.renderer.view.span = span;
          w.meadowmere.renderer.applyView();
          return w.meadowmere.renderer.view.span;
        }, { span: v.span, time: wt.time, cx: TOWNHALL_X + 1.5, cz: TOWNHALL_Y + 1.5 });

        // Warm up frames so shader programs & wet/LOD states settle (use origRaf so warmup does not pollute measurements).
        await page.evaluate(async (warmup: number) => {
          const origRaf = (window as unknown as { __perf: { origRaf: typeof requestAnimationFrame } }).__perf.origRaf;
          for (let i = 0; i < warmup; i++) {
            await new Promise<void>((res) => origRaf(() => res()));
          }
        }, opts.warmup);

        if (shouldProfile) {
          await cdp!.send('Profiler.start');
          await cdp!.send('HeapProfiler.startSampling', { samplingInterval: 4096 });
        }

        const raw = await page.evaluate(async (frameCount: number) => {
          const w = window as unknown as {
            gc?: () => void;
            meadowmere: {
              renderer: {
                visibleCitizens: number;
                visibleAnimals: number;
                renderer: {
                  info: {
                    render: { calls: number; triangles: number };
                    memory: { textures: number; geometries: number };
                    programs?: unknown[];
                  };
                };
              };
            };
            __perf: {
              origRaf: typeof requestAnimationFrame;
              recording: boolean;
              cpuMs: number[];
              frameMs: number[];
              heaps: number[];
              allocBytes: number[];
              lastRafAt: number;
              cellLongTasks: { start: number; duration: number }[];
            };
          };
          w.gc?.();
          const p = w.__perf;
          p.cpuMs.length = 0;
          p.frameMs.length = 0;
          p.heaps.length = 0;
          p.allocBytes.length = 0;
          p.cellLongTasks.length = 0;
          p.lastRafAt = 0;
          p.recording = true;

          while (p.cpuMs.length < frameCount) {
            await new Promise<void>((res) => p.origRaf(() => res()));
          }
          p.recording = false;

          const r = w.meadowmere.renderer;
          const info = r.renderer.info;
          return {
            cpuMs: p.cpuMs.slice(0, frameCount),
            frameMs: p.frameMs.slice(),
            heaps: p.heaps.slice(0, frameCount),
            allocBytes: p.allocBytes.slice(0, frameCount),
            longTasks: p.cellLongTasks.slice(),
            drawCalls: info.render.calls,
            triangles: info.render.triangles,
            programs: info.programs?.length ?? 0,
            textures: info.memory.textures,
            geometries: info.memory.geometries,
            visibleCitizens: r.visibleCitizens,
            visibleAnimals: r.visibleAnimals,
          };
        }, opts.frames);

        if (shouldProfile) {
          const stopped = await cdp!.send('Profiler.stop');
          profileResult = stopped.profile as CpuProfile;
          const heapStopped = await cdp!.send('HeapProfiler.stopSampling');
          heapResult = (heapStopped.profile as { head: HeapNode }).head;
        }

        const sortedCpu = [...raw.cpuMs].sort((a, b) => a - b);
        const sortedFrame = [...raw.frameMs].sort((a, b) => a - b);
        const meanCpu = raw.cpuMs.reduce((a, b) => a + b, 0) / Math.max(1, raw.cpuMs.length);

        let posAllocBytes = 0;
        let posFrames = 0;
        let gcDrops = 0;
        for (let i = 0; i < raw.allocBytes.length; i++) {
          const diff = raw.allocBytes[i]!;
          if (diff >= 0) {
            posAllocBytes += diff;
            posFrames++;
          } else {
            gcDrops++;
          }
        }
        const allocKBPerFrame = posFrames > 0 ? posAllocBytes / posFrames / 1024 : 0;
        const lastHeapMB = (raw.heaps[raw.heaps.length - 1] ?? 0) / (1024 * 1024);

        cells.push({
          view: v.name,
          weather: wt.name,
          span: r1(actualSpan),
          frames: raw.cpuMs.length,
          cpuMs: {
            median: r2(percentile(sortedCpu, 0.5)),
            p95: r2(percentile(sortedCpu, 0.95)),
            p99: r2(percentile(sortedCpu, 0.99)),
            mean: r2(meanCpu),
          },
          frameMs: {
            median: r2(percentile(sortedFrame, 0.5)),
            p95: r2(percentile(sortedFrame, 0.95)),
            p99: r2(percentile(sortedFrame, 0.99)),
          },
          drawCalls: raw.drawCalls,
          triangles: raw.triangles,
          programs: raw.programs,
          textures: raw.textures,
          geometries: raw.geometries,
          jsHeapMB: r2(lastHeapMB),
          allocKBPerFrame: r2(allocKBPerFrame),
          gcDrops,
          longTaskCount: raw.longTasks.length,
          longTaskMaxMs: r1(raw.longTasks.reduce((a, t) => Math.max(a, t.duration), 0)),
          visibleCitizens: raw.visibleCitizens,
          visibleAnimals: raw.visibleAnimals,
        });
        if (!opts.jsonOnly) {
          const last = cells[cells.length - 1]!;
          process.stderr.write(`  [${v.name}/${wt.name}] cpu=${last.cpuMs.median}ms draws=${last.drawCalls} alloc=${last.allocKBPerFrame}KB/f\n`);
        }
      }
    }

    if (errors.length > 0 && !opts.jsonOnly) {
      console.error('Page errors during benchmark:', errors);
    }

    const report: PerfReport = {
      timestamp: new Date().toISOString(),
      commit,
      village: {
        seed: summary.seed,
        buildings: summary.buildings,
        villagers: summary.villagers,
        ownedPlots: summary.ownedPlots,
      },
      bundle,
      coldLoad,
      cells,
    };

    if (opts.jsonOut) {
      const dir = resolve(opts.jsonOut, '..');
      mkdirSync(dir, { recursive: true });
      writeFileSync(opts.jsonOut, JSON.stringify(report, null, 2));
    }

    if (opts.jsonOnly) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      printReport(report);
      if (opts.diffPath && existsSync(opts.diffPath)) {
        const base = JSON.parse(readFileSync(opts.diffPath, 'utf8')) as PerfReport;
        printDiff(base, report);
      }
      if (profileResult) {
        if (opts.profileOut) {
          mkdirSync(resolve(opts.profileOut, '..'), { recursive: true });
          writeFileSync(opts.profileOut, JSON.stringify(profileResult));
        }
        const sum = summarizeProfile(profileResult, 25);
        console.log(`\n== CDP CPU Profile (medium / heavy-rain, total sampled ${sum.totalMs} ms) ==`);
        for (const row of sum.selfTop) {
          console.log(`  ${row.pct.toFixed(1).padStart(5)}%  ${row.ms.toFixed(2).padStart(8)} ms  ${row.fn.padEnd(32)} ${row.loc}`);
        }
      }
      if (heapResult) {
        const hsum = summarizeHeap(heapResult, 20);
        console.log(`\n== CDP Heap Allocation Profile (medium / heavy-rain, total sampled ${hsum.totalKB} KB) ==`);
        for (const row of hsum.top) {
          console.log(`  ${row.pct.toFixed(1).padStart(5)}%  ${row.kb.toFixed(1).padStart(8)} KB  ${row.fn.padEnd(32)} ${row.loc}`);
        }
      }
    }
  } finally {
    await browser.close();
    await server.close();
  }
}
