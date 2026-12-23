// The seed that suits how a player plays. Who is always at the fields does best with what grows quickest; for who is not, a
// crop that takes longer gives far more for the same taps. How long fields stand ripe or empty until the player has sown
// them again says which it is: only play time counts, so nothing changes while the game is closed.

import { CROPS, FIELD_REST_MOST, FIELD_REST_SHARE, FOOD_PLENTY, PATIENT_CROPS, type CropKind } from './defs';
import { limitOf, type Building, type GameState } from './state';

/** Runs once a game second. */
export function stepSeeds(state: GameState): void {
  if (state.food >= FOOD_PLENTY * limitOf(state, 'food')) state.plentyAt = state.time;
}

/** The player sows a field again: how long it rested since its last crop was ripe counts from now on. */
export function sownAgain(state: GameState, field: Building): void {
  if (field.restSince === undefined) return;
  state.fieldRest += FIELD_REST_SHARE * (Math.min(FIELD_REST_MOST, state.time - Math.max(field.restSince, state.plentyAt)) - state.fieldRest);
  field.restSince = undefined;
}

/** The crop to suggest to a player whose fields rest for long, if they can sow it now; null for one who keeps up with any. */
export function seedFor(state: GameState): CropKind | null {
  for (const [rest, crop] of PATIENT_CROPS) {
    if (state.fieldRest >= rest && state.level >= CROPS[crop].level && state.coins >= CROPS[crop].cost) return crop;
  }
  return null;
}
