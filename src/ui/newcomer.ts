// Who has just moved in and is going to say hello by name: the first villager
// of each of the first homes, later only one now and then. That stays news
// until they have been out of the door once, however long they take: at night
// they may stay in for a while.

import type { Building, Citizen, GameState } from '../sim/state';

/** In this many first homes the first villager to move in says hello by name; later every so many villagers, one does. */
export const GREET_HOMES = 5;
export const GREET_EVERY = 10;

export class Newcomer {
  private id = 0;
  private out = false;

  /** Somebody moved in there. Returns who, by their number (0 for nobody). */
  moved(state: GameState, home: Building): number {
    let id = 0;
    for (const c of state.citizens) if (c.home === home.id) id = c.id;
    let homes = 0;
    for (const b of state.buildings) if (b.residents > 0) homes++;
    if (homes <= GREET_HOMES ? home.residents === 1 : state.population % GREET_EVERY === 0) {
      this.id = id;
      this.out = false;
    }
    return id;
  }

  /** The newcomer who has not said hello yet, while they are out of doors for the first time. */
  outside(state: GameState): Citizen | null {
    if (!this.id) return null;
    const c = state.citizens.find((x) => x.id === this.id);
    // Moved away, or home again without a moment for it.
    if (!c || (c.hidden && this.out)) this.id = 0;
    if (!c || c.hidden) return null;
    this.out = true;
    return c;
  }

  /** They have said hello, or another village begins: villagers' numbers start again there. */
  done(): void {
    this.id = 0;
  }
}
