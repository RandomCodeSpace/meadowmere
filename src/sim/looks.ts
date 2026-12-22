// Which of the seven ages a building is drawn in. The look tells what has been
// kept up to date: a building at the best tier its village's era opens wears
// the era's age, and each tier it is behind takes it one age back. Pure; only
// the picture depends on it. The models are `<kind>_a<age>` (art/agekit.py).

import { BASE_KIND, BUILDINGS, ERAS, type BuildingKind } from './defs';

/** The first age each family of buildings has a look for (all go up to 7); a family not listed keeps its one model. */
export const LOOK_FROM: Partial<Record<BuildingKind, number>> = {
  townhall: 1, cottage: 1, well: 1, market: 1, school: 1, barn: 1, field: 1, coop: 1, sheep_pen: 1, cow_pen: 1,
  woodcutter_lodge: 1, stonecutter_yard: 1, jetty: 1, bridge: 1, beehive: 1,
  tavern: 2, bakery: 2, sawmill: 2, workshop: 2, forager_hut: 2, basket_weaver: 2, duck_house: 2, fish_pond: 2, fishing_dock: 2,
  windmill: 3, clock_tower: 3, caravan_stop: 3, quarry: 3, water_mill: 3, boathouse: 3,
  mine: 4,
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

const NAMES = new Map<BuildingKind, readonly string[]>();
for (const base of Object.keys(LOOK_FROM) as BuildingKind[]) {
  NAMES.set(base, Array.from({ length: LAST_AGE + 1 }, (_, age) => `${base}_a${age}`));
}

/** The model of that look, or null when the family has none. Never allocates. */
export function lookModel(kind: BuildingKind, era: number): string | null {
  const age = lookAge(kind, era);
  return age ? NAMES.get(familyBase(kind))![age]! : null;
}

/** Every look the game can show today. */
export function lookKeys(): string[] {
  const keys: string[] = [];
  for (const [base, first] of Object.entries(LOOK_FROM)) for (let age = first; age <= LAST_AGE; age++) keys.push(`${base}_a${age}`);
  return keys;
}

/** The family a look belongs to and its age, or null for any other model. */
export function lookOf(name: string): { kind: BuildingKind; age: number } | null {
  const m = /^(.+)_a([1-7])$/.exec(name);
  return m && Object.hasOwn(LOOK_FROM, m[1]!) ? { kind: m[1] as BuildingKind, age: Number(m[2]) } : null;
}
