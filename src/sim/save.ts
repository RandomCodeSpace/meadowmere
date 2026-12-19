// Turning the game state into a small JSON object and back.

import { BUILDINGS, CROPS, type BuildingKind, type CropKind } from './defs';
import { spawnCitizen } from './citizens';
import { questFromSave, questId } from './quests';
import { settleNeeds } from './sim';
import { emptyState, insertBuilding, type GameState, type Stats } from './state';

export const SAVE_VERSION = 1;

/**
 * [id, kind, x, y, residents, happiness, crop kind or 0, planted-at time, batch start]
 * The batch start (pens only) was added later; older saves stop after the planted-at time.
 */
type SavedBuilding = [number, BuildingKind, number, number, number, number, CropKind | 0, number, number?];

export interface SaveData {
  v: number;
  seed: number;
  rng: number;
  time: number;
  coins: number;
  food: number;
  xp: number;
  level: number;
  nextId: number;
  quest: number;
  /** Id of the goal being worked on, or 'done'. Older saves have only `quest`. */
  q?: string;
  stats: Stats;
  /** Ids below this grew wild (see `GameState.wildBelow`). Missing in older saves. */
  wb?: number;
  /** Wall-clock time of the save in milliseconds, for catching up later. */
  savedAt: number;
  b: SavedBuilding[];
}

export function serialize(state: GameState, now: number): SaveData {
  return {
    v: SAVE_VERSION,
    seed: state.seed,
    rng: state.rng,
    time: state.time,
    coins: state.coins,
    food: state.food,
    xp: state.xp,
    level: state.level,
    nextId: state.nextId,
    quest: state.quest,
    q: questId(state),
    stats: { ...state.stats },
    wb: state.wildBelow,
    savedAt: now,
    b: state.buildings.map((b) => [
      b.id, b.kind, b.x, b.y, b.residents, Math.round(b.happiness),
      b.crop ? b.crop.kind : 0, b.crop ? b.crop.plantedAt : 0,
      ...(BUILDINGS[b.kind].produce ? [b.batchStart] : []),
    ] as SavedBuilding),
  };
}

/** Rebuilds a game from saved data, or returns null if the data is not usable. */
export function deserialize(data: unknown): GameState | null {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as Partial<SaveData>;
  if (d.v !== SAVE_VERSION || !Array.isArray(d.b) || typeof d.seed !== 'number') return null;

  const state = emptyState(d.seed);
  state.rng = d.rng ?? d.seed;
  state.time = d.time ?? 0;
  state.coins = d.coins ?? 0;
  state.food = d.food ?? 0;
  state.xp = d.xp ?? 0;
  state.level = d.level ?? 1;
  state.quest = questFromSave(d.q, d.quest, d.stats);
  state.stats = { planted: 0, harvested: 0, built: 0, upgraded: 0, collected: 0, ...d.stats };
  state.wildBelow = typeof d.wb === 'number' && Number.isFinite(d.wb) ? d.wb : 0;

  let maxId = 0;
  for (const entry of d.b) {
    const [id, kind, x, y, residents, happiness, cropKind, plantedAt] = entry;
    if (!(kind in BUILDINGS)) continue;
    const b = insertBuilding(state, kind, x, y, id);
    b.residents = residents;
    b.happiness = happiness;
    if (cropKind && cropKind in CROPS) b.crop = { kind: cropKind, plantedAt };
    // A pen saved without a batch start begins a fresh batch.
    const batchStart = entry[8];
    if (typeof batchStart === 'number' && Number.isFinite(batchStart)) b.batchStart = batchStart;
    maxId = Math.max(maxId, id);
  }
  state.nextId = Math.max(d.nextId ?? 1, maxId + 1);

  // Villagers are not saved; they are put back at home. Doing so draws random
  // numbers for their clothes, which must not disturb the saved sequence.
  const rng = state.rng;
  for (const b of state.buildings) {
    for (let i = 0; i < b.residents; i++) spawnCitizen(state, b);
  }
  state.rng = rng;
  settleNeeds(state);
  return state;
}
