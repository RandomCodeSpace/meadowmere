// Buildings that look after themselves: harvest hands, herders and carters bring
// in what is ready, and the seed drill sows a field again. All of it comes from
// research (see research.ts), works on every building of its family, and can be
// switched off for one building. The numbers are in defs.ts (AUTO_DELAY, AUTO_XP).

import { AUTO_DELAY, AUTO_XP, BASE_KIND, BUILDINGS, CROPS, HANDS_FAMILY, RAIN_GROWTH, isKind, type BuildingKind, type CropKind, type HandsFamily } from './defs';
import { hands, speedMore } from './research';
import { addXp, onWildLand, produceReady, takeBatch, takeHarvest, waitsForRoom, type Building, type GameState } from './state';

/** Whose hands bring in what a building of this kind makes, or null when it makes nothing. */
export function handsFamily(kind: BuildingKind): HandsFamily | null {
  return HANDS_FAMILY[BASE_KIND[kind]] ?? null;
}

/** True when what this building makes is brought in without a tap: the village knows how, and it is not switched off here. */
export function handsOn(state: GameState, b: Building): boolean {
  const family = handsFamily(b.kind);
  return family !== null && !b.handsOff && hands(state, family);
}

/** Switches the hands off (or on again) for one building. False when the village has none for it yet. */
export function switchHands(state: GameState, id: number, on: boolean): boolean {
  const b = state.byId.get(id);
  const family = b ? handsFamily(b.kind) : null;
  if (!b || !family || !hands(state, family)) return false;
  b.handsOff = !on;
  state.techRev++;
  return true;
}

/**
 * True when something looks after this building: its harvest or batch is
 * brought in without a tap, or (a field) it is sown again with its own crop.
 */
export function automated(state: GameState, b: Building): boolean {
  const on = handsOn(state, b) || (isKind(b.kind, 'field') && b.assign !== null && hands(state, 'sow'));
  // What grows wild on land not yet bought is nobody's to look after.
  return on && !onWildLand(state, b);
}

/** How much faster than usual this building grows its crop or makes its batch: 1, or more with what the village knows. */
export function speedOf(state: GameState, b: Building): number {
  return 1 + speedMore(state, b.kind);
}

export type AssignError = 'notfield' | 'tech' | 'level';

/** Why a field cannot be given this crop to keep (null: no crop), or null when it can. */
export function assignError(state: GameState, b: Building | undefined, crop: CropKind | null): AssignError | null {
  if (!b || !isKind(b.kind, 'field')) return 'notfield';
  if (!hands(state, 'sow')) return 'tech';
  if (crop && state.level < CROPS[crop].level) return 'level';
  return null;
}

/**
 * Gives a field a crop to keep, or none. An empty field is sown with it at
 * once if the purse allows (see `sow`). Returns true when it was done.
 */
export function assignCrop(state: GameState, id: number, crop: CropKind | null): boolean {
  const b = state.byId.get(id);
  if (assignError(state, b, crop) || !b) return false;
  b.assign = crop;
  state.techRev++;
  if (crop) sow(state, b);
  return true;
}

/** Sows an empty field with the crop it keeps, when the village has the seed drill and the purse allows. */
function sow(state: GameState, b: Building): boolean {
  if (b.crop || !b.assign || !hands(state, 'sow') || onWildLand(state, b)) return false;
  const crop = CROPS[b.assign];
  if (state.level < crop.level || state.coins < crop.cost) return false;
  state.coins -= crop.cost;
  b.crop = { kind: crop.kind, plantedAt: state.time };
  return true;
}

/**
 * Runs once a game second: the hands do their work, and what grows or is made
 * goes as much faster as the village knows how. `rain` is how hard it rains (0
 * to 1): quicker growth multiplies with it. What does not fit in the store
 * waits (see `waitsForRoom`).
 */
export function stepHands(state: GameState, rain: number): void {
  if (state.known.size === 0) return;
  const now = state.time;
  const producers = state.producers;
  for (let i = 0; i < producers.length; i++) {
    const b = producers[i]!;
    if (onWildLand(state, b)) continue;
    if (isKind(b.kind, 'field')) {
      const crop = b.crop;
      if (!crop) {
        sow(state, b);
        continue;
      }
      const def = CROPS[crop.kind];
      const age = now - crop.plantedAt;
      if (age < def.growTime) {
        // Growing faster moves the planting back, as the rain does (see `tendGrowth` in seasons.ts).
        const faster = speedMore(state, b.kind);
        if (faster > 0) crop.plantedAt = Math.max(0, crop.plantedAt - faster * (1 + RAIN_GROWTH * rain));
        continue;
      }
      if (!handsOn(state, b) || age < def.growTime * (1 + AUTO_DELAY) || waitsForRoom(state, b)) continue;
      takeHarvest(state, b);
      addXp(state, Math.round(def.xp * AUTO_XP));
      state.automated++;
      sow(state, b);
      continue;
    }
    const produce = BUILDINGS[b.kind].produce;
    if (!produce) continue;
    const age = now - b.batchStart;
    if (age < produce.seconds) {
      const faster = speedMore(state, b.kind);
      if (faster > 0) b.batchStart -= faster;
      continue;
    }
    if (!handsOn(state, b) || !produceReady(state, b)) continue;
    if (age < produce.seconds * (1 + AUTO_DELAY) || waitsForRoom(state, b)) continue;
    takeBatch(state, b);
    addXp(state, Math.round(produce.xp * AUTO_XP));
    state.automated++;
  }
}
