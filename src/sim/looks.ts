// Which of the seven ages a building is drawn in. A building that can be
// improved wears the age of its own level, so one left behind is seen at once;
// what has no levels (the street, a jetty, a hive) goes with the village. Pure;
// only the picture depends on it. The models are `<kind>_a<age>` (art/agekit.py).

import { AGES, BASE_KIND, BOUNDARY_CORNERS, BUILDINGS, LEVEL_OF, STARS, type BuildingKind } from './defs.ts';

const KINDS = Object.keys(BUILDINGS) as BuildingKind[];

/** The first age each family of buildings has a look for (all go up to the last); a family not listed keeps its one model. */
export const LOOK_FROM: Partial<Record<BuildingKind, number>> = {
  ...Object.fromEntries(KINDS.filter((kind) => BASE_KIND[kind] === kind && BUILDINGS[kind].upgradeTo).map((kind) => [kind, LEVEL_OF[kind]])),
  // These have no levels: all of them change when the hall is raised.
  jetty: 1, bridge: 1, beehive: 1, lamp: 1, fence: 1, cart: 1, bench: 1,
};

/**
 * What stands for pleasure has fewer looks, each for more than one age: the look (named by its first age) in each age of
 * the village, or 0 for the model without an age (art/build_ages_leisure.py). Like the street it goes with the village.
 */
export const LOOK_SHARED: Partial<Record<BuildingKind, readonly number[]>> = {
  chapel: [0, 0, 3, 3, 5, 6, 6], bandstand: [0, 0, 3, 3, 5, 6, 6], festival_tent: [0, 0, 3, 3, 5, 6, 6],
};

/** The last age a village can reach. */
export const LAST_AGE = AGES;

export const familyBase = (kind: BuildingKind): BuildingKind => BASE_KIND[kind] ?? kind;

/** The age (1 is the first) a building of `kind` shows in a village of this era, or 0 when its family has no looks. */
export function lookAge(kind: BuildingKind, era: number): number {
  const base = familyBase(kind);
  const shared = LOOK_SHARED[base];
  if (shared) return shared[Math.max(0, Math.min(LAST_AGE - 1, era))]!;
  if (!LOOK_FROM[base]) return 0;
  return BUILDINGS[base].upgradeTo ? LEVEL_OF[kind] : Math.max(1, Math.min(LAST_AGE, era + 1));
}

/** Families with more than one look for each age, so that a street is no row of copies: `<kind>_a<age>`, `_2`, `_3`. */
export const LOOK_ALIKES: Partial<Record<BuildingKind, number>> = { cottage: 3 };

const name = (base: string, age: number, alike: number): string => `${base}_a${age}${alike ? `_${alike + 1}` : ''}`;

/** By family, then age, then look-alike. */
const NAMES = new Map<BuildingKind, readonly (readonly string[])[]>();
for (const base of [...Object.keys(LOOK_FROM), ...Object.keys(LOOK_SHARED)] as BuildingKind[]) {
  NAMES.set(base, Array.from({ length: LAST_AGE + 1 }, (_, age) => Array.from({ length: LOOK_ALIKES[base] ?? 1 }, (_, i) => name(base, age, i))));
}

/**
 * The model of that look, or null when the family has none. `pick` (0 to 1,
 * from the tile it stands on) chooses among look-alikes; without it, the first,
 * which is the one the menus show. Never allocates.
 */
export function lookModel(kind: BuildingKind, era: number, pick = 0): string | null {
  const age = lookAge(kind, era);
  if (!age) return null;
  const alikes = NAMES.get(familyBase(kind))![age]!;
  return alikes[Math.min(alikes.length - 1, Math.floor(pick * alikes.length))]!;
}

/** Corner pieces of the fences that have looks, by their own name: `fence_corner_a<age>`. */
const CORNERS = new Map<string, { kind: BuildingKind; names: readonly string[] }>();
for (const [kind, corner] of Object.entries(BOUNDARY_CORNERS) as [BuildingKind, string | null][]) {
  if (corner && LOOK_FROM[kind]) CORNERS.set(corner, { kind, names: Array.from({ length: LAST_AGE + 1 }, (_, age) => name(corner, age, 0)) });
}

/** The corner piece of a fence or wall in a village of this era, or null for one that has none. */
export function cornerModel(kind: BuildingKind, era: number): string | null {
  const corner = BOUNDARY_CORNERS[kind] ?? null;
  return corner && (CORNERS.get(corner)?.names[lookAge(kind, era)] ?? corner);
}

/** The model of a villager's body or head in an age, 1 to 7 (`#` in its name stands for the age). */
export const citizenModel = (model: string, age: number): string => model.replace('#', String(age));

/** What drives on the paths in an age (src/render/traffic.ts). */
export const vehicleModel = (age: number): string => `vehicle_a${age}`;
/** The merchant's vehicle in an age; in the Town he keeps the covered wagon he always had. */
export const merchantModel = (age: number): string => (age === 3 ? 'merchant_wagon' : `merchant_wagon_a${age}`);

/** What the town hall of the last age wears for the stars it has earned (see STARS): a ring with a star for each, and a crown with the last. Null without any. */
export const hallStarsModel = (stars: number): string | null =>
  (stars > 0 ? `hall_stars_a${LAST_AGE}${stars > 1 ? `_${Math.min(stars, STARS.length)}` : ''}` : null);

/** What the caravan comes with: of the village's age, but never older than the first stop. */
export const caravanModel = (era: number): string => `caravan_vehicle_a${Math.max(LOOK_FROM.caravan_stop!, Math.min(LAST_AGE, era + 1))}`;

/** Every look the game can show today; `pictures` only those the menus show. */
export function lookKeys(pictures = false): string[] {
  const keys: string[] = [];
  for (const [base, first] of Object.entries(LOOK_FROM) as [BuildingKind, number][]) {
    for (let age = first; age <= LAST_AGE; age++) keys.push(...(pictures ? [name(base, age, 0)] : NAMES.get(base)![age]!));
  }
  for (const [base, ages] of Object.entries(LOOK_SHARED) as [BuildingKind, readonly number[]][]) {
    for (const age of new Set(ages)) if (age) keys.push(name(base, age, 0));
  }
  if (!pictures) for (const { kind, names } of CORNERS.values()) keys.push(...names.slice(LOOK_FROM[kind]));
  return keys;
}

/**
 * Parses any age-keyed model name (`<stem>_a<1..7>`, optional look-alike `_<2..9>`,
 * optional moving part `__<part>`), or null for models that do not vary by age.
 * Used by pack splitting, `ModelLibrary.resolve` and tests so buildings, fences,
 * villagers, ships and traffic follow one rule.
 */
export function ageLookOf(model: string): { stem: string; age: number; suffix: string } | null {
  const base = model.split('__')[0]!;
  const m = /^(.+)_a([1-7])(_[2-9])?$/.exec(base);
  return m ? { stem: m[1]!, age: Number(m[2]), suffix: m[3] ?? '' } : null;
}

/** The family a look belongs to and its age, or null for any other model. */
export function lookOf(model: string): { kind: BuildingKind; age: number } | null {
  const m = /^(.+)_a([1-7])(?:_[2-9])?$/.exec(model);
  if (!m) return null;
  const kind = CORNERS.get(m[1]!)?.kind ?? (Object.hasOwn(LOOK_FROM, m[1]!) || Object.hasOwn(LOOK_SHARED, m[1]!) ? m[1] as BuildingKind : null);
  return kind && { kind, age: Number(m[2]) };
}

/**
 * The ages (1..LAST_AGE, sorted ascending) a village needs to draw all its
 * current buildings and villagers, or `[1]` for a brand-new village.
 */
export function neededAges(state: { era: number; buildings: readonly { kind: BuildingKind }[] } | null): number[] {
  if (!state) return [1];
  const ages = new Set<number>();
  // The village's current era age is always needed for villagers, streets and the hall.
  ages.add(Math.max(1, Math.min(LAST_AGE, state.era + 1)));
  for (const b of state.buildings) {
    const model = lookModel(b.kind, state.era);
    if (!model) continue;
    const look = lookOf(model);
    if (look) ages.add(look.age);
  }
  return [...ages].sort((a, b) => a - b);
}

/** The next age to load ahead of time for a village in `era`, or 0 when already at the last age. */
export function nextAgeFor(era: number): number {
  const next = era + 2;
  return next >= 1 && next <= LAST_AGE ? next : 0;
}
