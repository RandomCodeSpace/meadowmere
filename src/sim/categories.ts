// The tabs of the build menu as rules: what is in each, in what order, and
// whether a tab has anything the player can build yet (and if not, what opens
// it). The names, icons and order of the tabs are CATEGORIES in defs.ts.
import { BUILDINGS, CATEGORIES, type BuildingKind, type Category, type Region } from './defs';
import { regionsOwned } from './quests';
import type { GameState } from './state';

const BY_CATEGORY = new Map<Category, BuildingKind[]>();
for (const c of CATEGORIES) BY_CATEGORY.set(c.id, []);
for (const kind of Object.keys(BUILDINGS) as BuildingKind[]) {
  const category = BUILDINGS[kind].category;
  if (category) BY_CATEGORY.get(category)!.push(kind);
}
// By the level that opens them, then the era; otherwise in the order of BUILDINGS.
for (const kinds of BY_CATEGORY.values()) {
  kinds.sort((a, b) => BUILDINGS[a].level - BUILDINGS[b].level || (BUILDINGS[a].era ?? 0) - (BUILDINGS[b].era ?? 0));
}

/** The cards of a tab of the build menu, in the order they open. */
export function kindsIn(category: Category): readonly BuildingKind[] {
  return BY_CATEGORY.get(category) ?? [];
}

// Group related families in Build without changing roof colours or building rules.
function buildGroup(id: Category, name: string, also?: Category) {
  const families = also ? [id, also] : [id];
  const kinds = families.flatMap(kindsIn).sort((a, b) => BUILDINGS[a].level - BUILDINGS[b].level);
  const primary = CATEGORIES.find(c => c.id === id)!;
  const what = families.map(f => CATEGORIES.find(c => c.id === f)!.what).join(', ');
  return { id, name, emoji: primary.emoji, what, families, kinds };
}

export const BUILD_TABS = [
  buildGroup('homes', 'Village', 'services'),
  buildGroup('farm', 'Farm', 'animals'),
  buildGroup('storage', 'Storage'),
  buildGroup('crafts', 'Works', 'wilds'),
  buildGroup('paths', 'Routes', 'water'),
  buildGroup('decor', 'Decor'),
];

export function buildTab(category: Category) {
  return BUILD_TABS.find(tab => tab.families.includes(category))!;
}

/** Whether the village can build `kind` now as far as level and era go (land in its region aside). */
export function kindOpen(state: GameState, kind: BuildingKind): boolean {
  const def = BUILDINGS[kind];
  return state.level >= def.level && state.era >= (def.era ?? 0);
}

/** What still keeps every card of a tab closed: the soonest thing that would open one. */
export type TabLock =
  | { need: 'level'; level: number; building: BuildingKind }
  | { need: 'era'; era: number; building: BuildingKind }
  | { need: 'land'; region: Exclude<Region, 'valley'>; building: BuildingKind };

/**
 * Null when the player can build something from the tab now; otherwise what
 * opens it. A tab whose open cards all stand only in outer regions where the
 * player owns no land waits for land there.
 */
export function tabLock(state: GameState, category: Category | readonly BuildingKind[]): TabLock | null {
  const kinds = typeof category === 'string' ? kindsIn(category) : category;
  const open = kinds.filter((kind) => kindOpen(state, kind));
  if (open.length > 0) {
    const regions = regionsOwned(state);
    const placeable = open.find((kind) => {
      const region = BUILDINGS[kind].region;
      return !region || regions.has(region);
    });
    if (placeable) return null;
    return { need: 'land', region: BUILDINGS[open[0]!].region!, building: open[0]! };
  }
  // Nothing open by level and era: the lowest level among cards this era allows, else the nearest era.
  const thisEra = kinds.filter((kind) => state.era >= (BUILDINGS[kind].era ?? 0));
  if (thisEra.length > 0) {
    const building = thisEra.reduce((a, b) => (BUILDINGS[b].level < BUILDINGS[a].level ? b : a));
    return { need: 'level', level: BUILDINGS[building].level, building };
  }
  const building = kinds.reduce((a, b) => ((BUILDINGS[b].era ?? 0) < (BUILDINGS[a].era ?? 0) ? b : a));
  return { need: 'era', era: BUILDINGS[building].era ?? 0, building };
}

/**
 * A decoration: something built for its looks, whichever tab it is in (a tree,
 * a fence, a bench, a chapel, a scarecrow, a stack of barrels). It makes the
 * homes near it comfortable and has no home, work or harvest of its own, save a
 * boathouse, whose work is taking villagers out boating. A tap on one shows
 * the small bubble rather than the building panel; the balance bot buys them
 * for comfort.
 */
export function isDecoration(kind: BuildingKind): boolean {
  const def = BUILDINGS[kind];
  return def.category !== null && (def.beauty ?? 0) > 0 && !def.housing && !def.produce && (!def.jobs || !!def.leisure);
}
