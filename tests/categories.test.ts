// The tabs of the build menu (src/sim/categories.ts, CATEGORIES in defs.ts):
// every buildable kind in exactly one tab, tabs of a sensible size in the
// order they come to matter, and what opens a tab that has nothing yet.

import { describe, expect, it } from 'vitest';
import { BUILDINGS, CATEGORIES, MAP_H, MAP_W, type BuildingKind, type Category, REQUEST_GIFTS } from '../src/sim/defs';
import { BUILD_GROUPS, PRETTY_PARTS, groupOf, isDecoration, kindsIn, prettyPart, tabLock } from '../src/sim/categories';
import { newGame, plotOfTile, type GameState } from '../src/sim/state';

const ALL = Object.keys(BUILDINGS) as BuildingKind[];
const firstLevel = (c: Category): number => Math.min(...kindsIn(c).map((k) => BUILDINGS[k].level));

describe('build menu tabs', () => {
  it('groups every buildable card exactly once, in five groups by what the player wants to do', () => {
    expect(BUILD_GROUPS.map((g) => g.name)).toEqual(['Homes', 'Farm', 'Work', 'Water', 'Pretty']);
    expect(BUILD_GROUPS.flatMap((g) => g.kinds).sort()).toEqual(CATEGORIES.flatMap((c) => kindsIn(c.id)).sort());
    for (const g of BUILD_GROUPS) for (const kind of g.kinds) expect(groupOf(kind), kind).toBe(g);
    // Every group has something to build, and all but the pretty things a row the player can look over.
    for (const g of BUILD_GROUPS) {
      expect(g.kinds.length, g.id).toBeGreaterThanOrEqual(4);
      if (g.id !== 'pretty') expect(g.kinds.length, g.id).toBeLessThanOrEqual(12);
    }
  });

  it('keeps in Water what stands on it, and out of the working groups what is only pretty', () => {
    const group = (kind: BuildingKind): string => groupOf(kind).id;
    expect(BUILD_GROUPS.find((g) => g.id === 'water')!.kinds).toEqual(['jetty', 'bridge', 'fishing_dock', 'boathouse']);
    // A canal waters fields; a path leads to a door; walls, arches, barrels and crates are for show.
    expect(group('canal')).toBe('farm');
    expect(group('road')).toBe('homes');
    for (const kind of ['stone_wall', 'flower_arch', 'fence', 'lamp', 'barrel_stack', 'crate_stack', 'clock_tower'] as const) expect(group(kind), kind).toBe('pretty');
    for (const kind of ['market', 'tavern', 'school', 'well'] as const) expect(group(kind), kind).toBe('homes');
    // Everything that makes something is where the player works for it.
    for (const kind of ALL) {
      if (BUILDINGS[kind].category && BUILDINGS[kind].produce) expect(['farm', 'work', 'water'], kind).toContain(group(kind));
    }
  });

  it('lists each group in the order its cards open, and the pretty things in three parts', () => {
    for (const g of BUILD_GROUPS) {
      const parts = g.id === 'pretty' ? PRETTY_PARTS.map((part) => g.kinds.filter((k) => prettyPart(k) === part)) : [g.kinds];
      expect(parts.flat(), g.id).toEqual(g.kinds);
      for (const part of parts) {
        const levels = part.map((k) => BUILDINGS[k].level);
        expect(part.length, g.id).toBeGreaterThan(0);
        expect(levels, g.id).toEqual([...levels].sort((a, b) => a - b));
      }
    }
  });

  it('puts every kind the player can build in exactly one tab, and none of the others', () => {
    const listed = CATEGORIES.flatMap((c) => kindsIn(c.id));
    expect(new Set(listed).size).toBe(listed.length);
    expect(new Set(listed)).toEqual(new Set(ALL.filter((k) => BUILDINGS[k].category !== null)));
    expect(new Set(CATEGORIES.map((c) => c.id)).size).toBe(CATEGORIES.length);
  });

  it('keeps each tab to a sensible handful: never a lone card, never a long scroll', () => {
    for (const c of CATEGORIES) {
      const n = kindsIn(c.id).length;
      expect(n, c.id).toBeGreaterThanOrEqual(2);
      if (c.id !== 'decor') expect(n, c.id).toBeLessThanOrEqual(16);
      expect(c.name.length, c.id).toBeLessThanOrEqual(8);
      expect(c.emoji, c.id).not.toBe('');
    }
    expect(new Set(CATEGORIES.map((c) => c.emoji)).size).toBe(CATEGORIES.length);
  });

  it('keeps farming and storage apart, and animals, crafts and the water in their own tabs', () => {
    expect(kindsIn('farm')).toEqual(['field', 'windmill']);
    expect(kindsIn('decor')).toEqual(expect.arrayContaining([
      'tree_oak', 'tree_birch', 'tree_pine', 'tree_apple', 'garden', 'hedge', 'scarecrow', 'bandstand', 'chapel',
    ]));
    expect(kindsIn('storage')).toEqual(expect.arrayContaining(['barn', 'barrel_stack', 'crate_stack']));
    expect(kindsIn('animals')).toEqual(expect.arrayContaining(['coop', 'sheep_pen', 'cow_pen', 'duck_house', 'fish_pond', 'beehive', 'haystack']));
    expect(kindsIn('crafts')).toEqual(expect.arrayContaining(['workshop', 'bakery', 'water_mill', 'basket_weaver']));
    expect(kindsIn('water')).toEqual(expect.arrayContaining(['jetty', 'bridge', 'boathouse', 'fishing_dock', 'canal']));
    expect(kindsIn('services')).toEqual(expect.arrayContaining(['market', 'tavern', 'school', 'clock_tower', 'caravan_stop']));
    expect(kindsIn('homes')).toEqual(['cottage', 'well']);
    // Everything that adds room to the store and makes nothing is in Storage.
    for (const k of ALL) {
      const d = BUILDINGS[k];
      if (d.category && d.storage && !d.produce) expect(d.category, k).toBe('storage');
    }
    // Every pen of animals is in Animals.
    for (const k of ALL) if (BUILDINGS[k].category && BUILDINGS[k].produce?.animal) expect(BUILDINGS[k].category, k).toBe('animals');
  });

  it('lists each tab in the order its cards open, and the tabs from what a new village needs first', () => {
    for (const c of CATEGORIES) {
      const levels = kindsIn(c.id).map((k) => BUILDINGS[k].level);
      expect(levels, c.id).toEqual([...levels].sort((a, b) => a - b));
    }
    // The first goals: a cottage and its well (Homes), then a field (Farm).
    expect(CATEGORIES.slice(0, 2).map((c) => c.id)).toEqual(['homes', 'farm']);
    expect(firstLevel('homes')).toBe(1);
    expect(firstLevel('farm')).toBe(1);
    // The outer wilds come last.
    expect(CATEGORIES[CATEGORIES.length - 1]!.id).toBe('wilds');
  });

  it('opens Homes, Farm, Paths and Decor in a new village and keeps the rest closed with what opens them', () => {
    const state = newGame(3);
    const open = CATEGORIES.filter((c) => tabLock(state, c.id) === null).map((c) => c.id);
    expect(open).toEqual(['homes', 'farm', 'paths', 'decor']);
    expect(tabLock(state, 'services')).toEqual({ need: 'level', level: 2, building: 'market' });
    expect(tabLock(state, 'crafts')).toEqual({ need: 'level', level: 3, building: 'workshop' });
    expect(tabLock(state, 'water')).toEqual({ need: 'level', level: 2, building: 'jetty' });
    state.level = 3;
    expect(tabLock(state, 'crafts')).toBeNull();
  });

  it('keeps the Wilds closed until the village owns land in a region where one of them can stand', () => {
    const state: GameState = newGame(3);
    expect(tabLock(state, 'wilds')).toMatchObject({ need: 'level', level: 3 });
    state.level = 5;
    expect(tabLock(state, 'wilds')).toMatchObject({ need: 'land', region: 'forest', building: 'berry_bush' });
    // Land in the river does not help: nothing in the Wilds stands there.
    state.owned[plotOfTile(MAP_W - 1, MAP_H / 2)] = 1;
    expect(tabLock(state, 'wilds')).toMatchObject({ need: 'land' });
    // Land in the hills does: a quarry can go there.
    state.owned[plotOfTile(MAP_W / 2, 0)] = 1;
    expect(tabLock(state, 'wilds')).toBeNull();
  });

  it('counts as decorations exactly the pieces built for their looks, whichever tab they are in', () => {
    // A present from a villager is one too, and in no tab.
    for (const k of REQUEST_GIFTS) expect(isDecoration(k), k).toBe(true);
    const decorations = ALL.filter((k) => isDecoration(k) && !BUILDINGS[k].gift);
    const tabs = new Set(decorations.map((k) => BUILDINGS[k].category));
    // Every card of Paths (but the bare path) and Decor is one.
    for (const c of ['paths', 'decor'] as const) {
      for (const k of kindsIn(c)) if (k !== 'road') expect(isDecoration(k), k).toBe(true);
    }
    // And so are a few that live by what they belong with.
    for (const k of ['scarecrow', 'haystack', 'barrel_stack', 'crate_stack', 'bandstand', 'chapel', 'clock_tower', 'bridge', 'jetty', 'boathouse'] as const) {
      expect(isDecoration(k), k).toBe(true);
    }
    // Homes, workplaces and the things that make goods are not.
    for (const k of ['cottage', 'well', 'road', 'market', 'tavern', 'school', 'workshop', 'coop', 'barn', 'quarry', 'fishing_dock', 'townhall'] as const) {
      expect(isDecoration(k), k).toBe(false);
    }
    expect(tabs.has(null)).toBe(false);
  });
});
