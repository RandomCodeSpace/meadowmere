// The looks of the ages: which one a building wears, and that the art has them all.
import { describe, expect, it, vi } from 'vitest';
import { readModel } from '../tools/assets.mjs';
import { BUILDINGS, ERAS, type BuildingKind } from '../src/sim/defs';
import { LAST_AGE, LOOK_FROM, familyBase, lookAge, lookKeys, lookModel, lookOf, neededAges, nextAgeFor } from '../src/sim/looks';
import { ModelLibrary, markBuilding } from '../src/render/models';
import { motionOf, movesByItself } from '../src/render/motion';
import type { PackedModel } from '../src/render/pack';

const kinds = (Object.keys(BUILDINGS) as BuildingKind[]).filter((kind) => LOOK_FROM[familyBase(kind)]);

describe('looks of the ages', () => {
  it('names only looks and pictures the art has made', () => {
    expect(lookKeys().length).toBeGreaterThan(120);
    const pictures = Object.keys(import.meta.glob('../art/thumbs/*.png'));
    for (const key of lookKeys()) expect(readModel(key), key).not.toBeNull();
    for (const key of lookKeys(true)) expect(pictures).toContain(`../art/thumbs/${key}.png`);
    for (const kind of kinds) for (let era = 0; era < ERAS.length; era++) expect(lookKeys()).toContain(lookModel(kind, era));
  });

  it('puts a building kept up to date in the age of its era, and each tier behind one age back', () => {
    expect([0, 1, 2, 3, 4].map((era) => lookAge('field', era))).toEqual([1, 2, 3, 4, 5]);
    expect([0, 1, 2, 3, 4].map((era) => lookAge('barn', era))).toEqual([1, 1, 1, 1, 1]);
    expect((['barn', 'barn_2', 'barn_3', 'barn_4', 'barn_5'] as const).map((kind) => lookAge(kind, 4))).toEqual([1, 2, 3, 4, 5]);
    expect(ERAS.map((era, i) => lookAge(era.hall, i))).toEqual([1, 2, 3, 4, 5]);
    // Some buildings only come into the world in a later age.
    expect(lookAge('mine', 0)).toBe(4);
    expect(lookAge('tree_oak', 2)).toBe(0);
    expect(lookModel('fence', 2)).toBeNull();
  });

  it('never takes a building back an age when the village moves on or the building improves', () => {
    for (const kind of kinds) {
      for (let era = 0; era < ERAS.length; era++) {
        const age = lookAge(kind, era);
        expect(age).toBeLessThanOrEqual(LAST_AGE);
        if (era) expect(age, `${kind} in era ${era}`).toBeGreaterThanOrEqual(lookAge(kind, era - 1));
        const next = BUILDINGS[kind].upgradeTo;
        if (next && (BUILDINGS[next].era ?? 0) <= era) expect(lookAge(next, era), `${kind} improved in era ${era}`).toBeGreaterThanOrEqual(age);
      }
    }
  });

  it('gives a street different homes, the same one each time, and shows the first in the menus', () => {
    expect([0, 0.4, 0.99].map((pick) => lookModel('cottage_3', 3, pick))).toEqual(['cottage_a4', 'cottage_a4_2', 'cottage_a4_3']);
    expect(lookModel('school', 3, 0.99)).toBe('school_a4');
    expect(lookKeys(true)).not.toContain('cottage_a4_2');
    expect(lookOf('cottage_a4_2')).toEqual({ kind: 'cottage', age: 4 });
  });

  it('reads the family and the age back from a model', () => {
    expect(lookOf('stonecutter_yard_a4')).toEqual({ kind: 'stonecutter_yard', age: 4 });
    for (const name of ['tree_oak_2', 'barn_a9', 'nothing_a2', 'cottage_a4__door']) expect(lookOf(name)).toBeNull();
  });

  it('marks a building for a shade of its own, but not its lamps or its plants', () => {
    const colors = new Float32Array([0.5, 0.5, 0.5, 0.1, 0.4, 0.1, 0.9, 0.7, 0.3, 0.03, 0.27, 0.24]);
    markBuilding(colors, new Uint8Array([0, 0, 1, 0]), false);
    expect([colors[2], colors[5], colors[8], colors[11]].map((v) => v! > 1)).toEqual([true, false, false, true]);
  });

  it('knows how each part moves, and leaves doors to the finger', () => {
    expect(motionOf('windmill_a3__sails')?.way).toBe('wind');
    expect(motionOf('water_mill_a4__wheel')?.way).toBe('river');
    expect(movesByItself('sawmill_a4__saw')).toBe(true);
    for (const key of ['cottage_a2__door', 'cottage_a2']) expect(movesByItself(key)).toBe(false);
  });

  it('finds the exact ages a village wears and the next age to prefetch', () => {
    expect(neededAges(null)).toEqual([1]);
    expect(neededAges({ era: 0, buildings: [{ kind: 'townhall' }, { kind: 'tree_oak' }] })).toEqual([1]);
    expect(neededAges({
      era: 3,
      buildings: [{ kind: 'townhall_4' }, { kind: 'barn' }, { kind: 'cottage_2' }, { kind: 'windmill' }, { kind: 'road' }],
    })).toEqual([1, 3, 4]);
    expect(ERAS.map((_, era) => nextAgeFor(era))).toEqual([2, 3, 4, 5, 0]);
  });

  it('falls back to the newest loaded look and swaps cleanly when the target age arrives', () => {
    const stub = (name: string): PackedModel => ({
      name,
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      colors: new Float32Array([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]),
      lit: null,
    });
    const lib = new ModelLibrary();
    lib.assemble([stub('cottage_a1'), stub('cottage_a2')]);
    const v1 = lib.version;
    // Target age 4 is not loaded yet: resolve returns the newest loaded look (a2).
    expect(lib.resolve('cottage_a4')).toBe('cottage_a2');
    expect(lib.resolve('cottage_a2')).toBe('cottage_a2');
    // When age 4 arrives, version advances and resolve returns the exact target look.
    lib.assemble([stub('cottage_a4')]);
    expect(lib.version).toBeGreaterThan(v1);
    expect(lib.resolve('cottage_a4')).toBe('cottage_a4');
  });

  it('keeps playing, stops retrying after a few failures, and resumes on reconnect', async () => {
    vi.useFakeTimers();
    const origFetch = globalThis.fetch;
    const origWindow = (globalThis as { window?: unknown }).window;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const listeners = new Map<string, Set<() => void>>();
    (globalThis as { window?: unknown }).window = {
      addEventListener: (ev: string, fn: () => void) => {
        if (!listeners.has(ev)) listeners.set(ev, new Set());
        listeners.get(ev)!.add(fn);
      },
    };
    const callsByUrl = new Map<string, number>();
    globalThis.fetch = vi.fn(async (url: string | URL | Request) => {
      const key = String(url);
      callsByUrl.set(key, (callsByUrl.get(key) ?? 0) + 1);
      throw new Error('offline');
    }) as unknown as typeof fetch;
    try {
      const lib = new ModelLibrary();
      await lib.load('/', { ages: [1] });
      expect(lib.hasAge(1)).toBe(false);
      const ok = await lib.ensureAge(2);
      expect(ok).toBe(false);
      expect(lib.hasAge(2)).toBe(false);
      expect(callsByUrl.get('/models-a2.bin')).toBe(1);
      // Retries with backoff (2s, 4s, 8s) up to MAX_AGE_RETRIES (3), then stops completely.
      await vi.advanceTimersByTimeAsync(60_000);
      expect(callsByUrl.get('/models-a2.bin')).toBe(4);
      // Advancing much longer or calling ensureAge again does not loop forever.
      await vi.advanceTimersByTimeAsync(600_000);
      expect(await lib.ensureAge(2)).toBe(false);
      expect(callsByUrl.get('/models-a2.bin')).toBe(4);
      // Reconnecting ('online' event) resets the cap and tries again.
      for (const fn of listeners.get('online') ?? []) fn();
      await vi.advanceTimersByTimeAsync(1);
      expect(callsByUrl.get('/models-a2.bin')).toBeGreaterThan(4);
      vi.clearAllTimers();
    } finally {
      globalThis.fetch = origFetch;
      (globalThis as { window?: unknown }).window = origWindow;
      warn.mockRestore();
      vi.useRealTimers();
    }
  });
});
