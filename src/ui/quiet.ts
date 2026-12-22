// A quiet start. In a new village the screen shows only what means something
// yet; each other number and button appears when it first does, with a few
// words. All of them have their place from the start and only become visible,
// so nothing ever moves under a finger. A village from before, or from another
// phone, shows everything.

import { BUILDINGS } from '../sim/defs';
import { QUESTS } from '../sim/quests';
import type { GameState } from '../sim/state';

export type Thing = 'people' | 'seeds' | 'orders' | 'map' | 'wood' | 'stone';

const goal = (id: string): number => QUESTS.findIndex((q) => q.id === id);
/** From this level on buildings and improvements ask for wood and stone. */
const MATERIALS_LEVEL = Math.min(...Object.values(BUILDINGS).filter((d) => d.wood || d.stone).map((d) => d.level));

/** What appears, when it first means something, and what is said then. */
const THINGS: Record<Thing, { where: string; when(state: GameState): boolean; hello: string }> = {
  people: { where: '#stat-pop, #stat-happy', when: (s) => s.housing > 0, hello: '👋 Villagers can move in now' },
  seeds: { where: '#toolbar [data-tool="seed"], #stat-food', when: (s) => s.buildings.some((b) => b.kind === 'field'), hello: '🌱 Your first seeds are here' },
  map: { where: '#btn-town', when: (s) => s.quest > goal('pop4') || s.goalsPaid.includes('pop4'), hello: '🗺️ Now see the whole valley' },
  orders: { where: '#btn-orders', when: (s) => s.requests.slots.some((slot) => slot.request) || s.stats.filled > 0, hello: '📋 A villager has a wish' },
  wood: { where: '#stat-frame', when: (s) => s.wood > 0 || s.level >= MATERIALS_LEVEL, hello: '🪵 Wood is for better buildings' },
  stone: { where: '#stat-wall', when: (s) => s.stone > 0 || s.level >= MATERIALS_LEVEL, hello: '🪨 Stone is for strong buildings' },
};
const ORDER = Object.keys(THINGS) as Thing[];

/** What a village is ready for that is not in `shown` yet. */
export const appearing = (state: GameState, shown: readonly Thing[]): Thing[] => ORDER.filter((t) => !shown.includes(t) && THINGS[t].when(state));

const KEY = 'meadowmere.quiet.v1';
interface Quiet {
  /** The village it is about, by its seed. */
  seed: number;
  shown: Thing[];
}

export class QuietStart {
  private quiet: Quiet | null = null;

  constructor(private say: (text: string) => void) {}

  /** A new village: only the goal, the coins, the level, Settings and Build are there. */
  begin(state: GameState): void {
    this.quiet = { seed: state.seed, shown: [] };
    this.apply();
  }

  /** A loaded village goes on where it was. */
  resume(state: GameState): void {
    try {
      const kept = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Quiet | null;
      this.quiet = kept?.seed === state.seed && Array.isArray(kept.shown) ? kept : null;
    } catch {
      this.quiet = null;
    }
    this.apply();
  }

  /** Shows what has begun to mean something. Call as often as the numbers. */
  update(state: GameState): void {
    const quiet = this.quiet;
    if (!quiet) return;
    // Another village was brought back.
    if (quiet.seed !== state.seed) {
      this.end();
      return;
    }
    const now = appearing(state, quiet.shown);
    if (!now.length) return;
    quiet.shown.push(...now);
    this.apply();
    for (const thing of now) {
      for (const el of document.querySelectorAll(THINGS[thing].where)) {
        el.classList.add('fresh');
        el.addEventListener('animationend', () => el.classList.remove('fresh'), { once: true });
      }
      this.say(THINGS[thing].hello);
    }
  }

  /** Everything is there, without a word. */
  end(): void {
    this.quiet = null;
    this.apply();
  }

  private apply(): void {
    const { quiet } = this;
    for (const thing of ORDER) {
      const yet = !!quiet && !quiet.shown.includes(thing);
      for (const el of document.querySelectorAll(THINGS[thing].where)) {
        el.classList.toggle('yet', yet);
        // One that popped in under an open strip never finished: the next time it shall again.
        if (yet) el.classList.remove('fresh');
      }
    }
    try {
      if (quiet && quiet.shown.length < ORDER.length) localStorage.setItem(KEY, JSON.stringify(quiet));
      else localStorage.removeItem(KEY);
    } catch { /* No storage: everything is there next time. */ }
  }
}
