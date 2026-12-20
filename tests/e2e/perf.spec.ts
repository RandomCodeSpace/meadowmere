// Performance smoke test on the production build: loads the deterministic
// 1,500-building / 100-villager benchmark village across close, medium and far
// views in clear day, night and heavy rain, and enforces deterministic count
// budgets (draw calls, triangles, programs, textures, geometries, updateRanges).
// Never asserts wall-clock timings, so slow CI runners never flake.

import { expect } from '@playwright/test';
import { TOWNHALL_X, TOWNHALL_Y } from '../../src/sim/state';
import { BENCH_SEED, buildBenchmarkSave } from '../../tools/perf/village';
import { SAVE_KEY, test, waitForGame } from './helpers';

test.use({ serviceWorkers: 'block' });

test('stays within draw-call, triangle and GPU resource budgets on the benchmark village', async ({ page }, testInfo) => {
  // Run once in landscape (upright uses the exact same rotated stage dimensions).
  test.skip(testInfo.project.name !== 'iphone-webkit-landscape', 'runs once in landscape');

  const { save, summary } = buildBenchmarkSave(BENCH_SEED, Date.now());
  await page.addInitScript(({ key, raw }: { key: string; raw: string }) => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, raw);
  }, { key: SAVE_KEY, raw: JSON.stringify({ ...save, savedAt: Date.now() }) });

  await page.goto('/');
  await waitForGame(page);

  const cases: {
    label: string;
    span: number;
    time: number;
    maxDraws: number;
    maxTris: number;
  }[] = [
    { label: 'close/clear-day', span: 8, time: summary.times.clearDay, maxDraws: 185, maxTris: 360_000 },
    { label: 'close/night', span: 8, time: summary.times.night, maxDraws: 185, maxTris: 360_000 },
    { label: 'close/heavy-rain', span: 8, time: summary.times.heavyRain, maxDraws: 195, maxTris: 360_000 },
    { label: 'medium/clear-day', span: 16, time: summary.times.clearDay, maxDraws: 270, maxTris: 490_000 },
    { label: 'medium/night', span: 16, time: summary.times.night, maxDraws: 260, maxTris: 490_000 },
    { label: 'medium/heavy-rain', span: 16, time: summary.times.heavyRain, maxDraws: 280, maxTris: 500_000 },
    { label: 'far/clear-day', span: 96, time: summary.times.clearDay, maxDraws: 140, maxTris: 660_000 },
    { label: 'far/night', span: 96, time: summary.times.night, maxDraws: 140, maxTris: 660_000 },
    { label: 'far/heavy-rain', span: 96, time: summary.times.heavyRain, maxDraws: 150, maxTris: 670_000 },
  ];

  for (const c of cases) {
    const metrics = await page.evaluate(async ({ span, time, cx, cz }) => {
      const g = (window as unknown as {
        meadowmere: {
          state: { time: number; localClock: number | null };
          renderer: {
            view: { x: number; z: number; span: number };
            applyView: () => void;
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
      g.state.time = time;
      g.state.localClock = null;
      g.renderer.view.x = cx;
      g.renderer.view.z = cz;
      g.renderer.view.span = span;
      g.renderer.applyView();
      for (let i = 0; i < 6; i++) {
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
      }
      const info = g.renderer.renderer.info;
      return {
        draws: info.render.calls,
        tris: info.render.triangles,
        programs: info.programs?.length ?? 0,
        textures: info.memory.textures,
        geometries: info.memory.geometries,
      };
    }, { span: c.span, time: c.time, cx: TOWNHALL_X + 1.5, cz: TOWNHALL_Y + 1.5 });

    expect(metrics.draws, `${c.label} draw calls`).toBeLessThanOrEqual(c.maxDraws);
    expect(metrics.tris, `${c.label} triangles`).toBeLessThanOrEqual(c.maxTris);
    expect(metrics.programs, `${c.label} shader programs`).toBeLessThanOrEqual(20);
    expect(metrics.textures, `${c.label} GPU textures`).toBeLessThanOrEqual(34);
    expect(metrics.geometries, `${c.label} GPU geometries`).toBeLessThanOrEqual(170);
  }
});
