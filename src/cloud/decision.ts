import { serialize, type SaveData } from '../sim/save';
import { newGame } from '../sim/state';

export function contents(data: SaveData) {
  return JSON.stringify({ ...data, savedAt: 0 });
}

// Only a valley that has never been played can be replaced without asking.
// Time, random numbers and the order board advance even behind Settings.
export function decide(local: SaveData, base: number | null, revision: number) {
  if (revision === base) return 'current';
  if (base !== null) return 'choose';
  if (revision === 0) return 'upload';
  const fresh = serialize(newGame(local.seed), 0);
  for (const key of ['coins', 'food', 'level', 'xp', 'quest', 'nextId', 'land', 'b', 'stats', 'g'] as const) {
    if (JSON.stringify(local[key]) !== JSON.stringify(fresh[key])) return 'choose';
  }
  return 'download';
}
