// Which of the seven ages a building is drawn in. The look tells what has been
// kept up to date: a building at the best tier its village's era opens wears
// the era's age, and each tier it is behind takes it one age back. Pure; only
// the picture depends on it. The models are `<kind>_a<age>` (art/agekit.py).

import { BASE_KIND, BOUNDARY_CORNERS, BUILDINGS, ERAS, type BuildingKind } from './defs.ts';

/** The first age each family of buildings has a look for (all go up to 7); a family not listed keeps its one model. */
export const LOOK_FROM: Partial<Record<BuildingKind, number>> = {
  townhall: 1, cottage: 1, well: 1, market: 1, school: 1, barn: 1, field: 1, coop: 1, sheep_pen: 1, cow_pen: 1,
  woodcutter_lodge: 1, stonecutter_yard: 1, jetty: 1, bridge: 1, beehive: 1,
  tavern: 2, bakery: 2, sawmill: 2, workshop: 2, forager_hut: 2, basket_weaver: 2, duck_house: 2, fish_pond: 2, fishing_dock: 2,
  windmill: 3, clock_tower: 3, caravan_stop: 3, quarry: 3, water_mill: 3, boathouse: 3,
  mine: 4,
  // The street has no tiers: all of it changes when the hall is raised.
  lamp: 1, fence: 1, cart: 1, bench: 1,
};

/** Ages a village can reach today: one for each era. Looks of later ages stay out of the game until there is an era for them. */
export const LAST_AGE = ERAS.length;

export const familyBase = (kind: BuildingKind): BuildingKind => BASE_KIND[kind] ?? kind;

/** The age (1 is the first) a building of `kind` shows in a village of this era, or 0 when its family has no looks. */
export function lookAge(kind: BuildingKind, era: number): number {
  const base = familyBase(kind);
  const first = LOOK_FROM[base];
  if (!first) return 0;
  // Tiers from the first to this one, and how many better ones the era opens.
  let tier = 1;
  let better = 0;
  let passed = false;
  for (let k: BuildingKind | undefined = base; k; k = BUILDINGS[k].upgradeTo) {
    if (k === kind) passed = true;
    else if (!passed) tier++;
    else if ((BUILDINGS[k].era ?? 0) <= era) better++;
  }
  const age = base === 'townhall' ? tier : Math.max(tier, era + 1 - better);
  return Math.max(first, Math.min(LAST_AGE, age));
}

/** Families with more than one look for each age, so that a street is no row of copies: `<kind>_a<age>`, `_2`, `_3`. */
export const LOOK_ALIKES: Partial<Record<BuildingKind, number>> = { cottage: 3 };

const name = (base: string, age: number, alike: number): string => `${base}_a${age}${alike ? `_${alike + 1}` : ''}`;

/** By family, then age, then look-alike. */
const NAMES = new Map<BuildingKind, readonly (readonly string[])[]>();
for (const base of Object.keys(LOOK_FROM) as BuildingKind[]) {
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

/** What the caravan comes with; a stop has its first look in the Town. */
export const caravanModel = (era: number): string => `caravan_vehicle_a${lookAge('caravan_stop', era)}`;

/** Every look the game can show today; `pictures` only those the menus show. */
export function lookKeys(pictures = false): string[] {
  const keys: string[] = [];
  for (const [base, first] of Object.entries(LOOK_FROM) as [BuildingKind, number][]) {
    for (let age = first; age <= LAST_AGE; age++) keys.push(...(pictures ? [name(base, age, 0)] : NAMES.get(base)![age]!));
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
  const kind = CORNERS.get(m[1]!)?.kind ?? (Object.hasOwn(LOOK_FROM, m[1]!) ? m[1] as BuildingKind : null);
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
