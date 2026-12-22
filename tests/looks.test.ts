// The looks of the ages: which one a building wears, and that the art has them all.
import { describe, expect, it } from 'vitest';
import { readModel } from '../tools/assets.mjs';
import { BUILDINGS, CITIZEN_BODIES, CITIZEN_HEADS, CLOTH_COLORS, CLOTH_SHADES, ERAS, type BuildingKind } from '../src/sim/defs';
import { allModelKeys } from '../src/render/pack';
import { LAST_AGE, LOOK_FROM, citizenModel, cornerModel, familyBase, lookAge, lookKeys, lookModel, lookOf } from '../src/sim/looks';
import { DYED_MARK, markBuilding, markDyed } from '../src/render/models';
import { motionOf, movesByItself } from '../src/render/motion';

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
    expect(lookModel('school_4', 3, 0.99)).toBe('school_a4');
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
});
