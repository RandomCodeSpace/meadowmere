// Deterministic performance smoke test on the production build: loads the
// fixed 1,500-building / 100-villager benchmark village at a pinned iPhone
// landscape viewport across close, medium and far views in clear day, night
// and heavy rain, and enforces draw-call, triangle and GPU resource budgets.
// Then the same for a Sky City the balance bot played to its end: it has more
// kinds of buildings, and once held 40 geometries more than the benchmark.
//
// Every source of run-to-run drift is pinned before measuring:
// - offline fast-forward is suppressed and the live rAF loop is paused
// - the village state is loaded cleanly from the fixed benchmark save
// - background tree/rock visibility culling & far clustering is drained first
// - switching weather shifts crop/batch/trader timers with the clock so crop
//   stages, pen readiness and merchant presence stay identical across cases
// - each case snaps weather/water transitions, clears transient particles and
//   birds, warms up any shadow-map rebuild on pass 1, and reads pass 2 (dt = 0)
// Never asserts wall-clock timings, so slow CI runners never flake.

import { expect } from '@playwright/test';
import { TOWNHALL_X, TOWNHALL_Y } from '../../src/sim/state';
import type { SaveData } from '../../src/sim/save';
import { BENCH_SEED, buildBenchmarkSave, weatherTimes, type WeatherTimes } from '../../tools/perf/village';
import skyCity from '../fixtures/sky-city-late.json' with { type: 'json' };
import { SAVE_KEY, test, waitForGame } from './helpers';

const VIEWPORT = { width: 756, height: 352 };
const FIXED_SAVED_AT = 1_700_000_000_000;
const FIXED_CLOCK = 10;

// Budgets: measured deterministic counts on main (c1f0f4a, iPhone 17 landscape
// 756x352 @3x) plus ~12-15% headroom for normal art/content additions while
// still catching real regressions (per-frame shadow redraws, broken chunking
// or LOD switching, unculled nature geometry, shader/texture/geometry leaks).
const MAX_PROGRAMS = 18;
const MAX_TEXTURES = 28;
const MAX_GEOMETRIES = 130;

test.use({ serviceWorkers: 'block', viewport: VIEWPORT });

interface PerfCase {
  label: string;
  span: number;
  time: number;
  maxDraws: number;
  maxTris: number;
}

interface PerfMetrics {
  label: string;
  span: number;
  draws: number;
  tris: number;
  programs: number;
  textures: number;
  geometries: number;
  lightening: boolean;
}

interface Village {
  save: SaveData;
  about: string;
  times: WeatherTimes;
  /** Most draws and triangles close by, at medium zoom and from far out. */
  most: readonly [draws: number, tris: number][];
}

const VILLAGES: Record<string, () => Village> = {
  'the benchmark village': () => {
    const { save, summary } = buildBenchmarkSave(BENCH_SEED, FIXED_SAVED_AT);
    return { save, about: `${summary.buildings}b/${summary.villagers}v`, times: summary.times, most: [[145, 300_000], [230, 440_000], [115, 540_000]] };
  },
  'a Sky City at its end': () => {
    const save = skyCity as unknown as SaveData;
    return { save, about: 'sky-city-late', times: weatherTimes(save.seed), most: [[165, 250_000], [245, 340_000], [130, 520_000]] };
  },
};

for (const [name, village] of Object.entries(VILLAGES)) test(`stays within draw-call, triangle and GPU resource budgets on ${name}`, async ({ page }, testInfo) => {
  // Run once in landscape (upright uses the exact same rotated stage dimensions).
  test.skip(testInfo.project.name !== 'iphone-webkit-landscape', 'runs once in landscape');

  const { save, about, times, most } = village();
  await page.addInitScript(({ key, baseSave }: { key: string; baseSave: SaveData }) => {
    if (!localStorage.getItem(key)) {
      localStorage.setItem(key, JSON.stringify({ ...baseSave, savedAt: Date.now() + 600_000 }));
    }
  }, { key: SAVE_KEY, baseSave: save });

  await page.goto('/');
  await waitForGame(page);

  const cases: PerfCase[] = ([['close', 8], ['medium', 16], ['far', 96]] as const).flatMap(([zoom, span], i) =>
    ([['clear-day', times.clearDay], ['night', times.night], ['heavy-rain', times.heavyRain]] as const).map(([sky, time]) => (
      { label: `${zoom}/${sky}`, span, time, maxDraws: most[i]![0], maxTris: most[i]![1] })));

  const { canvas, loaded, rows } = await page.evaluate(async ({ baseSave, cases: list, cx, cz, clock }) => {
    const g = (window as unknown as {
      meadowmere: {
        state: {
          time: number;
          localClock: number | null;
          buildings: { crop: { plantedAt: number } | null; batchStart: number }[];
          merchant: { leavesAt: number; nextAt: number };
          caravan: { leavesAt: number; nextAt: number };
        };
        setPaused: (paused: boolean) => void;
        loadSave: (s: SaveData) => boolean;
        renderer: {
          view: { x: number; z: number; span: number };
          applyView: () => void;
          lightening: boolean;
          finishLightening: () => void;
          renderSteady: (state: unknown, clock?: number) => void;
          models: { ensureAge: (age: number) => Promise<boolean>; ensureLandmarks: () => Promise<boolean> };
          renderer: {
            info: {
              render: { calls: number; triangles: number };
              memory: { textures: number; geometries: number };
              programs?: unknown[];
            };
          };
        };
      };
    }).meadowmere;

    // Pause the live loop, drain async model culling/clustering, and restore
    // the pristine benchmark village so boot timing never leaks into counts.
    g.setPaused(true);
    // Some models come after the first picture: with all of them there, nothing stands in for another.
    const { models } = g.renderer;
    await Promise.all([...[1, 2, 3, 4, 5, 6, 7].map((age) => models.ensureAge(age)), models.ensureLandmarks()]);
    g.renderer.finishLightening();
    const ok = g.loadSave(baseSave);

    const el = document.getElementById('game')!;
    const shiftClock = (targetTime: number): void => {
      const s = g.state;
      const delta = targetTime - s.time;
      s.time = targetTime;
      s.localClock = null;
      if (delta === 0) return;
      for (const b of s.buildings) {
        if (b.crop) b.crop.plantedAt += delta;
        if (b.batchStart > 0) b.batchStart += delta;
      }
      if (s.merchant.leavesAt > 0) s.merchant.leavesAt += delta;
      if (s.merchant.nextAt > 0) s.merchant.nextAt += delta;
      if (s.caravan.leavesAt > 0) s.caravan.leavesAt += delta;
      if (s.caravan.nextAt > 0) s.caravan.nextAt += delta;
    };

    const out: PerfMetrics[] = [];
    for (const c of list) {
      shiftClock(c.time);
      g.renderer.view.x = cx;
      g.renderer.view.z = cz;
      g.renderer.view.span = c.span;
      g.renderer.applyView();
      g.renderer.renderSteady(g.state, clock);
      const info = g.renderer.renderer.info;
      out.push({
        label: c.label,
        span: Math.round(g.renderer.view.span * 100) / 100,
        draws: info.render.calls,
        tris: info.render.triangles,
        programs: info.programs?.length ?? 0,
        textures: info.memory.textures,
        geometries: info.memory.geometries,
        lightening: g.renderer.lightening,
      });
    }
    return {
      canvas: { width: el.clientWidth, height: el.clientHeight },
      loaded: ok,
      rows: out,
    };
  }, {
    baseSave: save,
    cases,
    cx: TOWNHALL_X + 1.5,
    cz: TOWNHALL_Y + 1.5,
    clock: FIXED_CLOCK,
  });

  // Print measured numbers so every CI run and local check can be compared directly.
  const lines = [
    `[perf] village=${about} viewport=${canvas.width}x${canvas.height} project=${testInfo.project.name}`,
    ...rows.map((r, i) => {
      const c = cases[i]!;
      return `[perf] ${r.label.padEnd(18)} span=${String(r.span).padEnd(5)} draws=${String(r.draws).padStart(3)}/${c.maxDraws} tris=${String(r.tris).padStart(6)}/${c.maxTris} prg=${r.programs}/${MAX_PROGRAMS} tex=${r.textures}/${MAX_TEXTURES} geo=${r.geometries}/${MAX_GEOMETRIES}`;
    }),
  ];
  console.log(lines.join('\n'));

  expect(loaded, 'loaded pristine benchmark save').toBe(true);
  expect(canvas, 'pinned landscape canvas size').toEqual(VIEWPORT);

  for (let i = 0; i < cases.length; i++) {
    const c = cases[i]!;
    const metrics = rows[i]!;
    expect(metrics.lightening, `${c.label} background lightening finished`).toBe(false);
    expect(metrics.draws, `${c.label} draw calls`).toBeLessThanOrEqual(c.maxDraws);
    expect(metrics.tris, `${c.label} triangles`).toBeLessThanOrEqual(c.maxTris);
    expect(metrics.programs, `${c.label} shader programs`).toBeLessThanOrEqual(MAX_PROGRAMS);
    expect(metrics.textures, `${c.label} GPU textures`).toBeLessThanOrEqual(MAX_TEXTURES);
    expect(metrics.geometries, `${c.label} GPU geometries`).toBeLessThanOrEqual(MAX_GEOMETRIES);
  }
});
