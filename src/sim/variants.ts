// Which look-alike model each home, tree, rock, animal and villager is drawn with.
// Pure and deterministic: the same tile, pen or villager always gets the same
// model, so nothing here is saved. Only the picture depends on it.

import {
  ANIMAL_VARIANTS, ANIMAL_VARIANT_SHARE, BASE_KIND, BUILDINGS, CHILD_SHARE, CITIZEN_BODIES, CITIZEN_HEADS, ERAS, ERA_LOOKS, JOB_HEAD_REACH,
  JOB_HEAD_SHARE, MODEL_VARIANTS, PET_DOG_SHARE, PET_SHARE,
  type AnimalKind, type BuildingKind, type Trade,
} from './defs';
import { centreOf, hash2, type Building, type GameState } from './state';

/** Model drawn for a building of `kind` on tile (x, y) in the valley made from `seed`. */
export function modelFor(kind: BuildingKind, x: number, y: number, seed: number): string {
  const variants = MODEL_VARIANTS[kind];
  if (!variants) return kind;
  // Keep the veranda on the same plots through upgrades. The third plot
  // starts with a single front gable and gets its twin at the last tier.
  const salt = BUILDINGS[kind].housing ? 461 : 409;
  const count = kind === 'cottage_2' ? MODEL_VARIANTS.cottage_3!.length : variants.length;
  return variants[Math.floor(hash2(x, y, seed + salt) * count)] ?? kind;
}

/** The models `modelsFor` names, worked out once for every kind and era. */
const ERA_MODELS = new Map<string, string[][]>();
for (const kind of Object.keys(BUILDINGS) as BuildingKind[]) {
  const styles = ERA_LOOKS[kind] ?? [];
  for (const model of MODEL_VARIANTS[kind] ?? [kind]) ERA_MODELS.set(model, ERAS.map((_, era) => {
    const names: string[] = [];
    for (let e = era; e > 0; e--) {
      const style = ERAS[e]!.style;
      const name = `${model}_${style}`;
      if (styles.includes(style) && !names.includes(name)) names.push(name);
    }
    names.push(model);
    return names;
  }));
}

/**
 * The looks of a chosen `model` in `era`, best first: its
 * era's style (`<model>_<style>`, see ERA_LOOKS), then each earlier era's, then
 * its own model. The renderer draws the first the art has made, so an era's
 * models drop in by name. Never allocates.
 */
export function modelsFor(model: string, era: number): readonly string[] {
  const table = ERA_MODELS.get(model)!;
  return table[Math.max(0, Math.min(table.length - 1, era))]!;
}

/** Index into ANIMAL_VARIANTS for animal `i` in the pen with id `pen`: the usual coat (0) or the other one (1). */
export function animalVariant(pen: number, i: number): number {
  return hash2(pen, i, 419) < ANIMAL_VARIANT_SHARE ? 1 : 0;
}

/** Model drawn for animal `i` in the pen with id `pen`. */
export function animalModel(animal: AnimalKind, pen: number, i: number): string {
  return ANIMAL_VARIANTS[animal][animalVariant(pen, i)]!;
}

/** Index into CITIZEN_BODIES for the villager with this id. */
export function citizenBody(id: number): number {
  return Math.floor(hash2(id, 0, 421) * CITIZEN_BODIES.length);
}

/** Index into CITIZEN_HEADS for the villager with this id. */
export function citizenHead(id: number): number {
  return Math.floor(hash2(id, 1, 431) * CITIZEN_HEADS.length);
}

/**
 * True when this villager is drawn as a child: a share (`CHILD_SHARE`) of the
 * villagers who live in a home, fixed by id. Wandering crowd-test walkers
 * (home 0) are all grown-ups. Only the picture: a child counts as a villager.
 */
export function isChild(citizen: { id: number; home: number }): boolean {
  return citizen.home !== 0 && hash2(citizen.id, 5, 449) < CHILD_SHARE;
}

/**
 * Farm work, whatever tab of the build menu it is in: fields, the barn and
 * the windmill, the animals kept in the valley, and the weaver's reeds.
 */
const FARM_WORK: ReadonlySet<BuildingKind> = new Set<BuildingKind>([
  'field', 'barn', 'windmill', 'coop', 'sheep_pen', 'cow_pen', 'fish_pond', 'duck_house', 'basket_weaver',
]);

/** The trade a workplace of this kind dresses its neighbours for, or null for any other building. */
export function tradeOf(kind: BuildingKind): Trade | null {
  const base = BASE_KIND[kind];
  if (base === 'bakery') return 'baker';
  if (base === 'workshop') return 'crafter';
  return FARM_WORK.has(base) ? 'farmer' : null;
}

/**
 * For every home, the trade of the nearest farm building, bakery or workshop
 * within `JOB_HEAD_REACH` tiles (centre to centre). Homes with none nearby
 * are left out. Runs when the map changes, not every frame.
 */
export function homeTrades(state: GameState): Map<number, Trade> {
  const work: { x: number; y: number; trade: Trade }[] = [];
  for (const b of state.buildings) {
    const trade = tradeOf(b.kind);
    if (trade) work.push({ ...centreOf(b), trade });
  }
  const out = new Map<number, Trade>();
  if (work.length === 0) return out;
  for (const home of state.buildings) {
    if (!BUILDINGS[home.kind].housing) continue;
    const c = centreOf(home);
    let best = JOB_HEAD_REACH * JOB_HEAD_REACH;
    let trade: Trade | null = null;
    for (const w of work) {
      const d = (w.x - c.x) ** 2 + (w.y - c.y) ** 2;
      if (d <= best) {
        best = d;
        trade = w.trade;
      }
    }
    if (trade) out.set(home.id, trade);
  }
  return out;
}

/** True when the villager with this id wears their trade's hat, if their home has a trade. */
export function wearsJobHead(id: number): boolean {
  return hash2(id, 2, 433) < JOB_HEAD_SHARE;
}

/** The pet that lives at a home, chosen by its id, or null for none. */
export function petOf(home: Building): 'dog' | 'cat' | null {
  if (!BUILDINGS[home.kind].housing || hash2(home.id, 3, 439) >= PET_SHARE) return null;
  return hash2(home.id, 4, 443) < PET_DOG_SHARE ? 'dog' : 'cat';
}
