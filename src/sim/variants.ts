// Which look-alike model each tree, rock, animal and villager is drawn with.
// Pure and deterministic: the same tile, pen or villager always gets the same
// model, so nothing here is saved. Only the picture depends on it.

import {
  ANIMAL_VARIANTS, ANIMAL_VARIANT_SHARE, CITIZEN_BODIES, CITIZEN_HEADS, MODEL_VARIANTS,
  type AnimalKind, type BuildingKind,
} from './defs';
import { hash2 } from './state';

/** Model drawn for a building of `kind` on tile (x, y) in the valley made from `seed`. */
export function modelFor(kind: BuildingKind, x: number, y: number, seed: number): string {
  const variants = MODEL_VARIANTS[kind];
  if (!variants) return kind;
  return variants[Math.floor(hash2(x, y, seed + 409) * variants.length)]!;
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
