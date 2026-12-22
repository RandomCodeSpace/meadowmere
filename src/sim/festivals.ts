// The season's festivals. Each season has a bar that fills through ordinary
// play. When it is full the festival begins: the villagers come to the square
// by the town hall for a few minutes, and the village gets the one decoration
// that only this festival has. A bar that is not full when the season ends
// keeps its points until that season comes again, so nothing is ever missed.

import {
  DAY_SECONDS, FESTIVALS, FESTIVAL_BASKET, FESTIVAL_DEEDS, FESTIVAL_EXTRA_SHARE, FESTIVAL_HAPPINESS, FESTIVAL_MINUTE_POINTS, FESTIVAL_ORDER,
  FESTIVAL_POINTS, FESTIVAL_SECONDS, SEASON_DAYS, SEASON_ORDER, STORES, type Deed, type FestivalKind, type Stored,
} from './defs';
import { payMore } from './research';
import { limitOf, type GameState } from './state';
import { dayCount } from './weather';

/** The seasons since the village began, from 0. */
const seasonNumber = (state: GameState): number => Math.floor(dayCount(state) / SEASON_DAYS);

/** The festival of a season, by its number: the first of its three the village has not had, and after that each in turn, year by year. */
function festivalIn(state: GameState, season: number): FestivalKind {
  const three = FESTIVAL_ORDER.filter((kind) => FESTIVALS[kind].season === SEASON_ORDER[season % 4]);
  return three.find((kind) => !state.festivals.won.includes(kind)) ?? three[Math.floor(season / 4) % three.length]!;
}

/** The festival this season holds. */
export const festivalAt = (state: GameState): FestivalKind => festivalIn(state, seasonNumber(state));

/** True once the festival of this season has begun: the next one is the next season's. */
export const festivalHeld = (state: GameState): boolean => state.festivals.last === seasonNumber(state);

/** True while the villagers celebrate. */
export const festivalOn = (state: GameState): boolean => state.festivals.now !== null;

/** Points of happiness every home has from the festival that is on. */
export const festivity = (state: GameState): number => (festivalOn(state) ? FESTIVAL_HAPPINESS * (1 + payMore(state, 'festivals')) : 0);

/** Something the player did fills the bar of the season. */
export function cheer(state: GameState, deed: Deed): void {
  if (festivalHeld(state)) return;
  const f = state.festivals;
  const minute = Math.floor(state.time / 60);
  if (f.minute !== minute) {
    f.minute = minute;
    f.fresh = 0;
  }
  const { points } = FESTIVAL_DEEDS[deed];
  const full = Math.min(points, Math.max(0, FESTIVAL_MINUTE_POINTS - f.fresh));
  f.fresh += points;
  const season = seasonNumber(state) % 4;
  f.bars[season] = Math.min(FESTIVAL_POINTS, f.bars[season]! + full + (points - full) * FESTIVAL_EXTRA_SHARE);
}

/** What there is least of, for its limit. */
const scarcest = (state: GameState): Stored =>
  STORES.reduce((a, b) => (state[b] / limitOf(state, b) < state[a] / limitOf(state, a) ? b : a));

/** Once a game second: a full bar begins the festival, and one that is over ends. */
export function stepFestivals(state: GameState): void {
  const f = state.festivals;
  if (f.now) {
    if (state.time < f.until) return;
    f.now = null;
  }
  const season = seasonNumber(state) % 4;
  if (f.bars[season]! < FESTIVAL_POINTS || festivalHeld(state)) return;
  const kind = festivalAt(state);
  f.bars[season] = 0;
  f.last = seasonNumber(state);
  f.now = kind;
  f.until = state.time + FESTIVAL_SECONDS;
  let basket: { what: Stored; count: number } | null = null;
  if (f.won.includes(kind)) {
    const what = scarcest(state);
    basket = { what, count: Math.round(limitOf(state, what) * FESTIVAL_BASKET * (1 + payMore(state, 'festivals'))) };
    state[what] += basket.count;
  } else {
    f.won.push(kind);
  }
  state.events.push({ type: 'festival', kind, basket });
}

/** What the interface shows of the festivals. */
export interface FestivalView {
  /** The festival that is on, or the next there is. */
  kind: FestivalKind;
  /** How full its bar is, from 0 to 1. */
  share: number;
  /** Seconds the festival that is on still lasts, or 0. */
  left: number;
  /** Seconds until the next season, when this season's festival is over and `kind` is that of the next; else 0. */
  wait: number;
}

export function festivalOf(state: GameState): FestivalView {
  const f = state.festivals;
  if (f.now) return { kind: f.now, share: 1, left: f.until - state.time, wait: 0 };
  const season = seasonNumber(state) + (festivalHeld(state) ? 1 : 0);
  return {
    kind: festivalIn(state, season), share: f.bars[season % 4]! / FESTIVAL_POINTS, left: 0,
    wait: festivalHeld(state) ? (season * SEASON_DAYS - dayCount(state)) * DAY_SECONDS : 0,
  };
}
