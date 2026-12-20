import type { SaveData } from '../sim/save';

export function contents(data: SaveData) {
  return JSON.stringify({ ...data, savedAt: 0 });
}

// A new sign-in has no agreed revision, even if this device or the account is empty.
export function decide(base: number | null, revision: number) {
  return base === revision ? 'current' : 'choose';
}
