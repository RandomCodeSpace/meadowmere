// The looks of the ages: which one a building wears, and that the art has them all.
import { describe, expect, it, vi } from 'vitest';
import { buildModelPacks, readModel } from '../tools/assets.mjs';
import { BASE_KIND, BUILDINGS, CITIZEN_BODIES, CITIZEN_HEADS, CLOTH_COLORS, CLOTH_SHADES, ERAS, LEVEL_OF, STARS, type BuildingKind } from '../src/sim/defs';
import { allModelKeys, decodePack, type PackedModel } from '../src/render/pack';
import { LAST_AGE, LOOK_FROM, LOOK_SHARED, ageLookOf, hallStarsModel, citizenModel, cornerModel, familyBase, lookAge, lookKeys, lookModel, lookOf, neededAges, nextAgeFor } from '../src/sim/looks';
import { DYED_MARK, ModelLibrary, markBuilding, markDyed } from '../src/render/models';
import { motionOf, movesByItself } from '../src/render/motion';
import { RIPE_WHEAT } from '../src/render/sky';

const kinds = (Object.keys(BUILDINGS) as BuildingKind[]).filter((kind) => LOOK_FROM[familyBase(kind)]);

describe('looks of the ages', () => {
  it('names only looks and pictures the art has made', () => {
    expect(lookKeys().length).toBeGreaterThan(120);
    const pictures = Object.keys(import.meta.glob('../art/thumbs/*.png'));
    for (const key of lookKeys()) expect(readModel(key), key).not.toBeNull();
    for (const key of lookKeys(true)) expect(pictures).toContain(`../art/thumbs/${key}.png`);
    for (const kind of kinds) for (let era = 0; era < ERAS.length; era++) expect(lookKeys()).toContain(lookModel(kind, era));
  });

  it('draws a building in the age of its level, and what has none in that of the village', () => {
    // The level of a building is the age it is drawn in, whatever the village is by now.
    for (const kind of kinds) if (BASE_KIND[kind] !== kind || BUILDINGS[kind].upgradeTo) for (let era = 0; era < ERAS.length; era++) expect(lookAge(kind, era), kind).toBe(LEVEL_OF[kind]);
    expect(ERAS.map((era, i) => lookAge(era.hall, i))).toEqual([1, 2, 3, 4, 5, 6, 7]);
    // What has no levels wears the age of the village.
    expect(ERAS.map((_, era) => lookAge('jetty', era))).toEqual([1, 2, 3, 4, 5, 6, 7]);
    // Some buildings only come into the world in a later age.
    expect(lookAge('mine', 0)).toBe(4);
    expect(lookAge('tree_oak', 2)).toBe(0);
    expect(lookModel('stone_wall', 2)).toBeNull();
  });

  it('changes the whole street with the era: lamps, fences, carts and benches have no tiers', () => {
    for (const kind of ['lamp', 'fence', 'cart', 'bench'] as const) {
      expect(ERAS.map((_, era) => lookModel(kind, era))).toEqual(ERAS.map((_, era) => `${kind}_a${era + 1}`));
    }
    expect(cornerModel('fence', 2)).toBe('fence_corner_a3');
    expect(cornerModel('stone_wall', 2)).toBe('stone_wall_corner');
    expect(cornerModel('bunting', 2)).toBeNull();
    expect(lookOf('fence_corner_a3')).toEqual({ kind: 'fence', age: 3 });
    expect(lookKeys()).toContain('fence_corner_a5');
    expect(lookKeys(true)).not.toContain('fence_corner_a5');
  });

  it('puts a ring with a star for each on the hall of the last age, and a crown with the last of them', () => {
    const models = STARS.map((_, i) => hallStarsModel(i + 1)!);
    expect(hallStarsModel(0)).toBeNull();
    expect(models).toEqual(['hall_stars_a7', 'hall_stars_a7_2', 'hall_stars_a7_3', 'hall_stars_a7_4', 'hall_stars_a7_5']);
    expect(hallStarsModel(STARS.length + 3)).toBe(models.at(-1));
    for (const model of models) {
      expect(allModelKeys()).toContain(model);
      expect(readModel(model), model).not.toBeNull();
      // It comes with the hall that wears it, and is no building of its own.
      expect(ageLookOf(model)!.age).toBe(LAST_AGE);
      expect(lookOf(model)).toBeNull();
    }
  });

  it('gives the church, the bandstand and the fair four looks for the seven ages, and the first while one loads', () => {
    for (const kind of ['chapel', 'bandstand', 'festival_tent'] as const) {
      expect(ERAS.map((_, era) => lookModel(kind, era))).toEqual([null, null, `${kind}_a3`, `${kind}_a3`, `${kind}_a5`, `${kind}_a6`, `${kind}_a6`]);
      expect(LOOK_SHARED[kind]).toHaveLength(LAST_AGE);
      expect(lookKeys().filter((key) => lookOf(key)?.kind === kind)).toHaveLength(3);
      expect(allModelKeys()).toContain(kind);
      const library = new ModelLibrary();
      const one = new Float32Array(9);
      library.assemble([{ name: kind, positions: one, normals: one, colors: one.slice(), lit: null }]);
      expect(library.resolve(`${kind}_a5`)).toBe(kind);
    }
    expect(neededAges({ era: 3, buildings: [{ kind: 'chapel' }] })).toEqual([3, 4]);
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
    expect([0, 0.4, 0.99].map((pick) => lookModel('cottage_4', 3, pick))).toEqual(['cottage_a4', 'cottage_a4_2', 'cottage_a4_3']);
    expect(lookModel('school_4', 3, 0.99)).toBe('school_a4');
    expect(lookKeys(true)).not.toContain('cottage_a4_2');
    expect(lookOf('cottage_a4_2')).toEqual({ kind: 'cottage', age: 4 });
  });

  it('reads the family and the age back from a model', () => {
    expect(lookOf('stonecutter_yard_a4')).toEqual({ kind: 'stonecutter_yard', age: 4 });
    for (const name of ['tree_oak_2', 'barn_a9', 'nothing_a2', 'cottage_a4__door']) expect(lookOf(name)).toBeNull();
  });

  it('marks a building for a shade of its own, but not its lamps or its plants', () => {
    // Stone, a leaf, a lit window, verdigris and a roof painted a yellowish green.
    const colors = new Float32Array([0.5, 0.5, 0.5, 0.11, 0.38, 0.05, 0.9, 0.7, 0.3, 0.03, 0.27, 0.24, 0.29, 0.41, 0.115]);
    markBuilding(colors, new Uint8Array([0, 0, 1, 0, 0]), false);
    expect([2, 5, 8, 11, 14].map((v) => colors[v]! > 1)).toEqual([true, false, false, true, true]);
  });

  it('lets the seasons turn the garden of a building, never its roof, and nothing on it once roofs are planted', () => {
    const names = ['market_a1', 'school_a1', 'market_a6', 'cottage_a6', 'tavern_a6', 'townhall_a6', 'cottage_a7', 'school_a7', 'cottage_a5_3', 'chapel'];
    const packed = new Map<string, PackedModel>();
    for (const { bytes } of buildModelPacks({ compress: false }).files.values()) for (const model of decodePack(bytes.slice().buffer as ArrayBuffer)) if (names.includes(model.name)) packed.set(model.name, model);
    const library = new ModelLibrary();
    const plain = new Map([...packed].map(([name, model]) => [name, model.colors.slice()]));
    library.assemble([...packed.values()]);
    const turns = (name: string, roof = false): number => {
      const before = plain.get(name)!;
      const after = library.get(name).getAttribute('color').array;
      let area = 0;
      for (let v = 0; v < before.length; v += 3) {
        const [r, g, b] = [before[v]!, before[v + 1]!, before[v + 2]!];
        // As the shader sees it: green, not lit, and without a mark (see SEASON_COLOR and LIT_VERTEX in sky.ts).
        if (g > r * 1.03 && b < r && (!roof || r > g * 0.6) && after[v]! < 1.5 && after[v + 2]! < 1.5) area++;
      }
      return area;
    };
    // The green roofs of the Hamlet (the cabbages on its stall are leaves), and all that grows on the roofs of the last two ages.
    for (const name of names.slice(0, 2)) expect(turns(name, true), name).toBe(0);
    for (const name of names.slice(2, 8)) expect(turns(name), name).toBe(0);
    // The garden round a home of the Electric City still turns.
    expect(turns('cottage_a5_3')).toBeGreaterThan(20);
    // The chapel has one look for every age, and is a building too.
    expect(Math.max(...library.get('chapel').getAttribute('color').array)).toBeGreaterThan(2);
  });

  it('dresses the villagers of every age, in clothes the art has made and colours of the age', () => {
    const packed = allModelKeys();
    for (let age = 1; age <= LAST_AGE; age++) {
      const wardrobe = [...CITIZEN_BODIES, ...CITIZEN_HEADS].map((name) => citizenModel(name, age));
      for (const key of wardrobe) {
        expect(readModel(key), key).not.toBeNull();
        expect(packed).toContain(key);
      }
      expect(wardrobe.filter((key) => key.includes(`_a${age}`))).toHaveLength(5);
    }
    expect(packed).not.toContain(`citizen_body_a${LAST_AGE + 1}`);
    expect(CLOTH_COLORS.length).toBeGreaterThanOrEqual(LAST_AGE);
    for (const colors of CLOTH_COLORS) expect(new Set(colors).size).toBe(CLOTH_SHADES);
  });

  it('lets only the white cloth of a villager take their own colour, in any shade', () => {
    const colors = new Float32Array([1, 1, 1, 0.55, 0.55, 0.55, 1, 0.9, 0.72, 0.08, 0.036, 0.023]);
    markDyed(colors);
    expect([1, 4, 7, 10].map((g) => colors[g]! >= DYED_MARK)).toEqual([false, false, true, true]);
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
    })).toEqual([1, 2, 3, 4]);
    expect(ERAS.map((_, era) => nextAgeFor(era))).toEqual([2, 3, 4, 5, 6, 7, 0]);
  });

  it('falls back to the newest loaded look and swaps cleanly when the target age arrives', () => {
    const stub = (name: string): PackedModel => ({
      name,
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      colors: new Float32Array([0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5]),
      lit: null,
    });
    expect(ageLookOf('cottage_a4_2')).toEqual({ stem: 'cottage', age: 4, suffix: '_2' });
    expect(ageLookOf('fence_corner_a3')).toEqual({ stem: 'fence_corner', age: 3, suffix: '' });
    expect(ageLookOf('citizen_body_a2_2')).toEqual({ stem: 'citizen_body', age: 2, suffix: '_2' });
    expect(ageLookOf('citizen_head_a5_3')).toEqual({ stem: 'citizen_head', age: 5, suffix: '_3' });
    expect(ageLookOf('ship_a4__wheel')).toEqual({ stem: 'ship', age: 4, suffix: '' });
    expect(ageLookOf('wagon_a2')).toEqual({ stem: 'wagon', age: 2, suffix: '' });
    for (const plain of ['tree_oak_2', 'citizen_head_baker', 'stone_wall_corner', 'barn_a9']) {
      expect(ageLookOf(plain), plain).toBeNull();
    }

    const lib = new ModelLibrary();
    lib.assemble([
      stub('cottage_a1'), stub('cottage_a2'),
      stub('fence_a1'), stub('fence_corner_a1'), stub('lamp_a1'), stub('cart_a1'), stub('bench_a1'),
      stub('ship_a1'), stub('wagon_a1'),
      ...CITIZEN_BODIES.map((t) => stub(citizenModel(t, 1))),
      ...CITIZEN_HEADS.map((t) => stub(citizenModel(t, 1))),
    ]);
    const v1 = lib.version;
    // Target age 4 is not loaded yet: resolve returns the newest loaded look for every age-keyed family.
    expect(lib.resolve('cottage_a4')).toBe('cottage_a2');
    expect(lib.resolve('cottage_a2')).toBe('cottage_a2');
    expect(lib.resolve('fence_a4')).toBe('fence_a1');
    expect(lib.resolve('fence_corner_a4')).toBe('fence_corner_a1');
    expect(lib.resolve('lamp_a4')).toBe('lamp_a1');
    expect(lib.resolve('cart_a4')).toBe('cart_a1');
    expect(lib.resolve('bench_a4')).toBe('bench_a1');
    expect(lib.resolve('ship_a4')).toBe('ship_a1');
    expect(lib.resolve('wagon_a4')).toBe('wagon_a1');

    // Villager bodies and heads resolve together: if only bodies of age 3 exist, stay on age 1.
    const wardrobe = [...CITIZEN_BODIES, ...CITIZEN_HEADS];
    lib.assemble(CITIZEN_BODIES.map((t) => stub(citizenModel(t, 3))));
    expect(lib.resolveAge(3, wardrobe)).toBe(1);
    lib.assemble(CITIZEN_HEADS.filter((t) => t.includes('#')).map((t) => stub(citizenModel(t, 3))));
    expect(lib.resolveAge(3, wardrobe)).toBe(3);

    // When age 4 arrives, version advances and resolve returns the exact target look.
    lib.assemble([stub('cottage_a4'), stub('fence_a4'), stub('fence_corner_a4'), stub('ship_a4')]);
    expect(lib.version).toBeGreaterThan(v1);
    expect(lib.resolve('cottage_a4')).toBe('cottage_a4');
    expect(lib.resolve('fence_a4')).toBe('fence_a4');
    expect(lib.resolve('fence_corner_a4')).toBe('fence_corner_a4');
    expect(lib.resolve('ship_a4')).toBe('ship_a4');
    expect(lib.placeholderKeys).toEqual([]);
  });

  it('never lets a renderer pass an age-keyed look straight to models.get without resolve', () => {
    const renderSources = import.meta.glob('../src/render/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    const violations: string[] = [];
    const directAgeGet = /models\.(?:get|screen|far)\(\s*(?!this\.models\.resolve|models\.resolve)(?:(?:lookModel|cornerModel|citizenModel|vehicleModel|merchantModel|caravanModel)\s*\(|[^)]*(?:_a[1-7]\b|_a\$\{|\.main\.model|\.extra\.model))/g;
    for (const [file, source] of Object.entries(renderSources)) {
      if (file.endsWith('/models.ts') || file.endsWith('/pack.ts')) continue;
      for (const match of source.matchAll(directAgeGet)) {
        const line = source.slice(0, match.index).split('\n').length;
        violations.push(`${file}:${line}: ${match[0]}`);
      }
      // Every boundaryLook .model read in a renderer must pass through models.resolve(...).
      for (const match of source.matchAll(/\blook\.(?:main|extra\??)\.model\b/g)) {
        const before = source.slice(Math.max(0, (match.index ?? 0) - 24), match.index);
        if (!/resolve\(\s*$/.test(before)) {
          const line = source.slice(0, match.index).split('\n').length;
          violations.push(`${file}:${line}: un-resolved ${match[0]}`);
        }
      }
    }
    expect(
      violations,
      'Every age-keyed model lookup in src/render/ must go through models.resolve(...) (or models.resolveAge(...) for paired parts); see AGENTS.md.',
    ).toEqual([]);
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

  it('gives ripe wheat a colour that no home roof of the first ages has, on a foot as green as young corn', () => {
    const names = ['wheat_ripe', 'cottage_a1', 'cottage_a1_2', 'cottage_a1_3', 'cottage_a2', 'cottage_a2_2', 'cottage_a2_3'];
    const packed = new Map<string, PackedModel>();
    for (const { bytes } of buildModelPacks({ compress: false }).files.values()) for (const model of decodePack(bytes.slice().buffer as ArrayBuffer)) if (names.includes(model.name)) packed.set(model.name, model);
    /** The mean colour of a model between two heights, as the shader leaves it. */
    const mean = (name: string, from: number, to: number, wheat = false): [number, number, number] => {
      const { positions, colors } = packed.get(name)!;
      const sum: [number, number, number] = [0, 0, 0];
      for (let v = 0; v < positions.length; v += 3) {
        const y = positions[v + 1]!;
        if (y < from || y > to) continue;
        const c = [colors[v]!, colors[v + 1]!, colors[v + 2]!];
        const lum = 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
        const t = Math.min(1, Math.max(0, (y - RIPE_WHEAT.from) / (RIPE_WHEAT.to - RIPE_WHEAT.from)));
        const foot = RIPE_WHEAT.footMix * (1 - t * t * (3 - 2 * t));
        for (let k = 0; k < 3; k++) {
          const ears = c[k]! + (RIPE_WHEAT.ears[k]! * (0.5 + 0.95 * lum) - c[k]!) * RIPE_WHEAT.earsMix;
          sum[k]! += wheat ? ears + (RIPE_WHEAT.foot[k]! * (0.6 + lum) - ears) * foot : c[k]!;
        }
      }
      return sum;
    };
    /** From red (0) over gold to yellow and green (1 and more). */
    const hue = ([r, g]: readonly number[]): number => g! / r!;
    const roofs = names.slice(1).map((name) => hue(mean(name, 1, 3)));
    const ears = hue(mean('wheat_ripe', 0.55, 1, true));
    expect(Math.max(...roofs)).toBeLessThan(ears - 0.15);
    // In the art it stands among them.
    expect(hue(mean('wheat_ripe', 0.55, 1))).toBeLessThan(ears - 0.15);
    expect(ears).toBeLessThan(1);
    expect(hue(mean('wheat_ripe', 0, 0.2, true))).toBeGreaterThan(1.5);
  });
});
