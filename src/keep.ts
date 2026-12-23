// Opens the village of this device, and never loses it. A save the game cannot
// read as a whole (a fault, or one made by a newer version) is put aside as it
// was, then the village opens without the part that is wrong. When that cannot
// help either, it opens as it was before the last update. Without this the
// game would begin a new village and save it over the old one.

import { deserialize, type SaveData } from './sim/save';
import type { GameState } from './sim/state';

export const SAVE_KEY = 'meadowmere.save.v1';
/** A save that could not be read as a whole, just as it was. */
export const KEPT_KEY = 'meadowmere.save.kept';
/** The village as it was when a new version of the game first opened it. */
export const BEFORE_KEY = 'meadowmere.save.before';
/** The version of the game that opened the village last. */
export const VERSION_KEY = 'meadowmere.save.version';

/** Something that keeps texts by name, as `localStorage` does. */
export type Shelf = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * How the village came: there is none yet; whole; without a part that was
 * wrong; as it was before the last update; not at all; or back again, because
 * this version of the game can read the one that was put aside.
 */
export type Opening = 'none' | 'whole' | 'mended' | 'before' | 'lost' | 'again';

export interface Opened {
  how: Opening;
  state: GameState | null;
  save: SaveData | null;
}

/**
 * The parts of a save a village can do without, the least loss first. Older
 * saves lack each of them, so the loader knows what to do then. What decides
 * where water, land and buildings are is not among them.
 */
export const SPARE_PARTS = [
  'ty', 'cw', 'sk', 'fl', 'ia', 'fe', 'rq', 'o', 'oi', 'lt', 'cf', 'md', 'm', 'cv', 'im', 'ab', 'pk', 'cn', 'trees', 'gp', 'q', 'stats', 'g', 'gw', 'lb', 'lm', 'rs', 'w',
] as const satisfies readonly (keyof SaveData)[];

function read(data: unknown): GameState | null {
  try {
    return deserialize(data);
  } catch {
    return null;
  }
}

const without = (save: SaveData, parts: readonly string[]): SaveData =>
  Object.fromEntries(Object.entries(save).filter(([key]) => !parts.includes(key))) as unknown as SaveData;

/** Opens a save without the part that is wrong, or, if there are several, without the first few that it takes. */
function withoutParts(save: SaveData): GameState | null {
  const there = SPARE_PARTS.filter((part) => part in save);
  for (const part of there) {
    const state = read(without(save, [part]));
    if (state) return state;
  }
  for (let count = 2; count <= there.length; count++) {
    const state = read(without(save, there.slice(0, count)));
    if (state) return state;
  }
  return null;
}

/** Most buildings that may be wrong in a save worth mending. */
const MOST_WRONG = 24;

/** The save without the buildings the game cannot read, such as those of a newer version; null when that does not help. */
function withoutWrongBuildings(save: SaveData): SaveData | null {
  if (!Array.isArray(save.b)) return null;
  const bare = without(save, SPARE_PARTS);
  const isHall = (row: unknown): boolean => Array.isArray(row) && String(row[1]).startsWith('townhall');
  const halls = save.b.filter(isHall);
  const rows = save.b.filter((row) => !isHall(row));
  const reads = (count: number): boolean => read({ ...bare, b: [...halls, ...rows.slice(0, count)] }) !== null;
  if (!reads(0)) return null;
  for (let wrong = 0; wrong <= MOST_WRONG; wrong++) {
    if (reads(rows.length)) {
      const sound = new Set([...halls, ...rows]);
      return { ...save, b: save.b.filter((row) => sound.has(row)) };
    }
    // The first row that is wrong: all before it can be read, all up to it cannot.
    let good = 0;
    let bad = rows.length;
    while (bad - good > 1) {
      const middle = (good + bad) >> 1;
      if (reads(middle)) good = middle;
      else bad = middle;
    }
    rows.splice(bad - 1, 1);
  }
  return null;
}

/** Opens a damaged save with as little left out as possible. */
export function mend(data: unknown): GameState | null {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const save = data as SaveData;
  const state = withoutParts(save);
  if (state) return state;
  const sound = withoutWrongBuildings(save);
  return sound && (read(sound) ?? withoutParts(sound));
}

function parse(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Opens the village on this device. `version` names the build that asks. */
export function openVillage(shelf: Shelf, version: string): Opened {
  const get = (key: string): string | null => {
    try { return shelf.getItem(key); } catch { return null; }
  };
  const put = (key: string, value: string): void => {
    try { shelf.setItem(key, value); } catch { /* Storage can be full or blocked; the game still plays. */ }
  };
  const raw = get(SAVE_KEY);
  if (!raw) return { how: 'none', state: null, save: null };
  const save = parse(raw) as SaveData | null;
  const whole = read(save);
  if (whole) {
    if (get(VERSION_KEY) !== version) {
      put(BEFORE_KEY, raw);
      put(VERSION_KEY, version);
      // An older copy of the game may have put a village aside that this one can read. The one played for longer is the player's.
      const aside = get(KEPT_KEY);
      const back = parse(aside) as SaveData | null;
      const again = read(back);
      if (aside && again && again.time > whole.time) {
        put(SAVE_KEY, aside);
        put(KEPT_KEY, raw);
        return { how: 'again', state: again, save: back };
      }
    }
    return { how: 'whole', state: whole, save };
  }

  // A long save is a large village: a short one never takes its place.
  if (raw.length >= (get(KEPT_KEY)?.length ?? 0)) put(KEPT_KEY, raw);
  const mended = mend(save);
  if (mended) return { how: 'mended', state: mended, save };
  const before = parse(get(BEFORE_KEY)) as SaveData | null;
  const earlier = read(before) ?? mend(before);
  if (earlier) return { how: 'before', state: earlier, save: before };
  return { how: 'lost', state: null, save: null };
}
