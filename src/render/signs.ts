// Which signs float over the village. One cause has one sign, and few show at a
// time, the most useful first: what villagers wish for, who has come to trade, a
// store that is full, an old place or a Great Work that takes goods, something to
// gather, what homes miss, work that goes on.
// Pure (no three.js); the renderer draws what is chosen here.

import { BUILDINGS, NEED_ORDER, isKind, type NeedKind } from '../sim/defs';
import { automated } from '../sim/hands';
import { missingNeed, storeKeeper } from '../sim/places';
import { canGive } from '../sim/requests';
import type { SiteKind } from '../sim/sites';
import {
  buildingIndex, centreOf, cropStage, produceReady, waitsForRoom, type Building, type Citizen, type GameState, type Request,
} from '../sim/state';

export type Cause = 'wish' | 'merchant' | 'caravan' | 'full' | 'site' | 'crop' | 'goods' | 'work' | NeedKind;

export interface Sign {
  cause: Cause;
  /** What it stands over: a building, the villager with a wish, or a place that takes goods. The merchant's wagon is none of them. */
  building: Building | null;
  citizen: Citizen | null;
  site: SiteSign | null;
  /** A wish, and whether what it asks for is there to be given. */
  request: Request | null;
  ready: boolean;
}

/** A landmark or a Great Work that goods can be brought to now, and where its sign stands. */
export interface SiteSign { kind: SiteKind; x: number; y: number; z: number }

/** Signs over the village at one time, at most. */
export const MOST_SIGNS = 5;
/** Seen from higher up than this (tiles across the screen), only wishes and trade show. */
export const FAR_SPAN = 32;

/** What the choice needs to know of the picture. */
export interface Sight {
  /** True when a point of the ground shows on the screen. */
  sees(x: number, y: number): boolean;
  /** The middle of what shows, and tiles across the screen. */
  x: number;
  y: number;
  span: number;
  /** The merchant's wagon, while it stands there. */
  wagon: { x: number; y: number } | null;
  /** The village's caravan stop, while a caravan waits there. */
  caravan: Building | null;
  /** The places that goods can be brought to now. */
  sites: readonly SiteSign[];
}

export class Signs {
  shown: Sign[] = [];
  /** Where the sign of each cause was last: it stays there while it can, and else goes on to the nearest. */
  private last = new Map<Cause, { id: number; x: number; y: number }>();
  private site: SiteKind | null = null;

  /** Chooses anew. A few times a second is enough. */
  choose(state: GameState, sight: Sight): void {
    const out: Sign[] = [];
    const near = sight.span <= FAR_SPAN;
    const add = (cause: Cause, building: Building | null, citizen: Citizen | null = null, request: Request | null = null, ready = false, site: SiteSign | null = null): void => {
      if (out.length < MOST_SIGNS) out.push({ cause, building, citizen, request, ready, site });
    };
    /** The one building that stands for a cause. */
    const one = (cause: Cause, from: readonly Building[], test: (b: Building) => boolean): void => {
      if (out.length >= MOST_SIGNS) return;
      const was = this.last.get(cause);
      const start = was && sight.sees(was.x, was.y) ? was : sight;
      let best: Building | null = null;
      let bestD = Infinity;
      for (const b of from) {
        if (!test(b)) continue;
        const c = centreOf(b);
        const d = b.id === was?.id ? -1 : Math.hypot(c.x - start.x, c.y - start.y);
        if (d >= bestD || !sight.sees(c.x, c.y)) continue;
        bestD = d;
        best = b;
      }
      if (!best) return;
      this.last.set(cause, { id: best.id, ...centreOf(best) });
      add(cause, best);
    };

    const wishes: Sign[] = [];
    for (const { request } of state.requests.slots) {
      const citizen = request && state.citizens.find((c) => c.id === request.citizen);
      if (!citizen || !sight.sees(citizen.x, citizen.y)) continue;
      wishes.push({ cause: 'wish', building: null, citizen, request, ready: canGive(state, request), site: null });
    }
    // Those that can be granted right now first.
    out.push(...wishes.sort((a, b) => Number(b.ready) - Number(a.ready)));
    if (sight.wagon && sight.sees(sight.wagon.x, sight.wagon.y)) add('merchant', null);
    if (sight.caravan) one('caravan', [sight.caravan], () => true);

    if (near) {
      const { producers, homes } = buildingIndex(state);
      const keeper = storeKeeper(state);
      if (keeper && producers.some((b) => waitsForRoom(state, b))) one('full', [keeper], () => true);
      // One of them too, the nearest, and it stays with that one while it can.
      const apart = (s: SiteSign): number => (s.kind === this.site ? -1 : Math.hypot(s.x - sight.x, s.z - sight.y));
      const site = sight.sites.filter((s) => sight.sees(s.x, s.z)).reduce<SiteSign | null>((a, b) => (a && apart(a) <= apart(b) ? a : b), null);
      if (site) add('site', null, null, null, false, site);
      this.site = site?.kind ?? null;
      // What looks after itself, or finds no room, does not ask for a finger.
      const ready = (b: Building): boolean => !automated(state, b) && !waitsForRoom(state, b);
      one('crop', producers, (b) => isKind(b.kind, 'field') && cropStage(state, b) === 3 && ready(b));
      one('goods', producers, (b) => !!BUILDINGS[b.kind].produce && produceReady(state, b) && ready(b));
      for (const need of NEED_ORDER) one(need, homes, (b) => missingNeed(b) === need);
      one('work', state.sites, (b) => !!b.improvement);
    }
    this.shown = out;
  }
}
