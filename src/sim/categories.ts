// The tabs of the build menu as rules: what is in each, in what order, and
// whether a tab has anything the player can build yet (and if not, what opens
// it). The names, icons and order of the tabs are CATEGORIES in defs.ts.
import { BUILDINGS, CATEGORIES, FESTIVAL_ORDER, GREAT_WORK_KINDS, REQUEST_GIFTS, type BuildingKind, type Category, type Region } from './defs';
import { regionsOwned } from './quests';
import { harbourOpen, harbourPlots } from './shore';
import { canPutUp, type GameState } from './state';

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

/**
 * The groups of the build menu, by what the player wants to do: give villagers
 * a home and what they need there, grow food, make things, build at the water,
 * or make the village pretty. A group follows from a building's category, with
 * a few that belong somewhere else set `APART`.
 */
export type GroupId = 'homes' | 'farm' | 'work' | 'water' | 'pretty';

const GROUP_OF: Record<Category, GroupId> = {
  homes: 'homes', services: 'homes', farm: 'farm', animals: 'farm', storage: 'farm', crafts: 'work', wilds: 'work',
  water: 'water', paths: 'pretty', decor: 'pretty',
};
/** The Great Works that take land of the village. */
const GREAT_WORKS_ON_LAND = GREAT_WORK_KINDS.filter((kind) => kind !== 'wind_garden');
const APART: Partial<Record<BuildingKind, GroupId>> = {
  road: 'homes', // villagers walk it, and it makes a home cosier
  canal: 'farm', // it waters fields
  berry_bush: 'farm',
  caravan_stop: 'work', // big orders for what the village makes
  clock_tower: 'pretty',
  barrel_stack: 'pretty',
  crate_stack: 'pretty',
  // Only there while the village can put one up (see `toPutUp`).
  ...Object.fromEntries([...GREAT_WORKS_ON_LAND, ...FESTIVAL_ORDER].map((kind) => [kind, 'pretty'])),
};

/** Pretty is long, so its cards stand in three parts: what grows, what stands along the street, and the sights. */
export const PRETTY_PARTS = ['plants', 'street', 'sights'] as const;
export type PrettyPart = typeof PRETTY_PARTS[number];
const PLANTS: readonly BuildingKind[] = [
  'tree_oak', 'tree_birch', 'tree_pine', 'tree_apple', 'bush', 'rose_bush', 'hedge', 'topiary', 'flowerbed', 'garden', 'pumpkin_patch_decor',
];

export function prettyPart(kind: BuildingKind): PrettyPart {
  if (PLANTS.includes(kind)) return 'plants';
  const def = BUILDINGS[kind];
  // A sight is seen from far: it lifts homes well away from it.
  return (def.beauty ?? 0) >= 5 ? 'sights' : 'street';
}

export interface BuildGroup {
  id: GroupId;
  name: string;
  /** The name of its picture (src/icons.ts). */
  icon: 'home' | 'wheat' | 'pickaxe' | 'waves' | 'spring';
  what: string;
  kinds: readonly BuildingKind[];
}

function buildGroup(id: GroupId, name: string, icon: BuildGroup['icon'], what: string): BuildGroup {
  const kinds = CATEGORIES.flatMap((c) => kindsIn(c.id)).filter((kind) => groupId(kind) === id);
  const part = (kind: BuildingKind): number => (id === 'pretty' ? PRETTY_PARTS.indexOf(prettyPart(kind)) : 0);
  kinds.sort((a, b) => part(a) - part(b) || BUILDINGS[a].level - BUILDINGS[b].level || (BUILDINGS[a].era ?? 0) - (BUILDINGS[b].era ?? 0));
  return { id, name, icon, what, kinds };
}

function groupId(kind: BuildingKind): GroupId {
  return APART[kind] ?? GROUP_OF[BUILDINGS[kind].category!];
}

export const BUILD_GROUPS: readonly BuildGroup[] = [
  buildGroup('homes', 'Homes', 'home', 'homes and what villagers need near them'),
  buildGroup('farm', 'Farm', 'wheat', 'fields, animals and what helps them'),
  buildGroup('work', 'Work', 'pickaxe', 'workplaces that make things'),
  buildGroup('water', 'Water', 'waves', 'jetties, bridges and boats'),
  buildGroup('pretty', 'Pretty', 'spring', 'plants, street pieces and sights'),
];

/** The group of the build menu a building's card is in. Upgrades and the town hall have none: ask for their first kind. */
export function groupOf(kind: BuildingKind): BuildGroup {
  const id = groupId(kind);
  return BUILD_GROUPS.find((g) => g.id === id)!;
}

/** What is the village's own to put up for nothing, a Great Work, what a festival gave or a present: the first cards of Pretty. */
export const toPutUp = (state: GameState): BuildingKind[] => [...GREAT_WORKS_ON_LAND, ...FESTIVAL_ORDER, ...REQUEST_GIFTS].filter((kind) => canPutUp(state, kind));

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
      return !region || regions.has(region) || (harbourOpen(state, kind) && harbourPlots(state).length > 0);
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
  return (def.category !== null || !!def.gift) && (def.beauty ?? 0) > 0 && !def.housing && !def.produce && (!def.jobs || !!def.leisure);
}
