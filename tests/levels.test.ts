// The table of the buildings: one row each, with all its levels (src/sim/defs.ts).

import { describe, expect, it } from 'vitest';
import raw from './fixtures/buildings-before-levels.json?raw';
import { BASE_KIND, BUILDINGS, LEVEL_OF, improveSeconds, type BuildingKind } from '../src/sim/defs';

/** Every kind as it was when each level was still written out as a building of its own. */
const before = JSON.parse(raw) as Record<string, object>;
const ALL = Object.keys(BUILDINGS) as BuildingKind[];

describe('the table of the buildings', () => {
  it('gives every kind there was before it, in the same order: menus and goals follow that order', () => {
    expect(ALL).toEqual(Object.keys(before));
  });

  it.each(Object.keys(before))('%s is the same in every field', (kind) => {
    const k = kind as BuildingKind;
    expect({ ...BUILDINGS[k], base: BASE_KIND[k], tier: LEVEL_OF[k], improveSeconds: improveSeconds(k) }).toStrictEqual(before[kind]);
  });

  it('names each level after the first, and only the first is in the build menu', () => {
    for (const kind of ALL) {
      expect(kind).toBe(LEVEL_OF[kind] === 1 ? BASE_KIND[kind] : `${BASE_KIND[kind]}_${LEVEL_OF[kind]}`);
      if (LEVEL_OF[kind] > 1) expect(BUILDINGS[kind].category).toBeNull();
    }
  });
});
