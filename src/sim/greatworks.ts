// The Great Works of the last three ages, each built in eight steps: the Tower
// of Light and the Sky Lift stand in the valley on tiles of their own, the Wind
// Garden floats in the sea past the map's edge, off the harbour bay, and takes
// no land. This is what the picture needs to know of them (see
// src/render/greatworkview.ts): which there are, how far each is and where the
// garden lies. What a step costs and gives belongs here too once there are rules.

import { HARBOUR_Y, NO_SEA, seaAway, type CoastVillage } from './coast';
import { MAP_W, type GreatWorkKind } from './defs';
import { landmarkSites } from './landmarks';

/** How far a work is, and the tile in the top left corner of its place. The Wind Garden's place is `windGardenSite`, whatever these say. */
export interface GreatWork {
  step: number;
  x: number;
  y: number;
}
export type GreatWorks = Partial<Record<GreatWorkKind, GreatWork>>;

/** How much larger than its model the Wind Garden stands in the sea. */
export const GARDEN_SIZE = 1.3;
/** Half of it, with the sails that reach over its islands. */
export const GARDEN_HALF = 5;

/** The middle of the Wind Garden: in open water off the harbour bay, clear of the landmarks. Null in a village without a sea. */
export function windGardenSite(village: CoastVillage): { x: number; z: number } | null {
  if (village.headlands === NO_SEA) return null;
  const others = landmarkSites(village).filter((site) => site.wet);
  const free = (x: number, z: number): boolean => -seaAway(village, x, z) >= GARDEN_HALF
    && others.every((site) => Math.hypot(site.x - x, site.z - z) >= site.half + GARDEN_HALF + 0.6);
  // As near to the bay as there is room, and only then further out.
  for (let out = 0.35; out < 8; out++) {
    for (let d = 0; d <= 26; d += 0.5) {
      for (const z of [HARBOUR_Y + d, HARBOUR_Y - d]) if (free(MAP_W + GARDEN_HALF + out, z)) return { x: MAP_W + GARDEN_HALF + out, z };
    }
  }
  return null;
}
