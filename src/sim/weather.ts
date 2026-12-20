// The time of day and the weather. Both follow from the village's seed and its
// game time alone, so they need nothing saved, a reload shows the same sky, and
// catching up after the game was closed sees the same rain fall. The one
// exception is the player's choice to follow the phone's own clock: then the
// game sets `state.localClock` and the time of day comes from that instead.

import {
  DAY_PHASES, DAY_SECONDS, DAY_START, MIST_CHANCE, MIST_UNTIL, STORM_SHARE, STORM_WETNESS, SUNRISE, SUNSET, WEATHER,
  WEATHER_BLEND_SECONDS, WEATHER_SPELL_SECONDS, WEATHER_WETNESS, WIND_SPREAD, WIND_TURN_SECONDS,
  type DayPhase, type WeatherKind,
} from './defs';
import { hash2, type GameState } from './state';

const smooth = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Smooth noise along one axis: a hashed value every whole step, eased in between. */
function noise1(x: number, seed: number): number {
  const i = Math.floor(x);
  const a = hash2(i, 0, seed);
  const b = hash2(i + 1, 0, seed);
  return a + (b - a) * smooth(x - i);
}

// ---- The clock ------------------------------------------------------------------

/**
 * Days since the village began, with the fraction of today after the point:
 * from the game's own clock, or from the phone's while the player follows it.
 */
export function dayCount(state: Pick<GameState, 'time' | 'localClock'>): number {
  return state.localClock ?? state.time / DAY_SECONDS + DAY_START;
}

/** The time of day, from 0 (midnight) through 0.5 (noon) to just below 1. */
export function timeOfDay(state: Pick<GameState, 'time' | 'localClock'>): number {
  const days = dayCount(state);
  return days - Math.floor(days);
}

/** Which part of the day a time of day falls in. */
export function dayPhase(t: number): DayPhase {
  let phase: DayPhase = 'night';
  for (let i = 0; i < DAY_PHASES.length; i++) if (t >= DAY_PHASES[i]!.from) phase = DAY_PHASES[i]!.phase;
  return phase;
}

export const sunUp = (t: number): boolean => t >= SUNRISE && t < SUNSET;
export const isNight = (t: number): boolean => dayPhase(t) === 'night';

/** The phone's clock as days since 1970 in local time, for `state.localClock`. */
export function localDays(now: Date): number {
  return (now.getTime() - now.getTimezoneOffset() * 60000) / 86400000;
}

// ---- Weather -------------------------------------------------------------------

/** Which spell of weather a moment of game time falls in (see WEATHER_SPELL_SECONDS). */
export const spellAt = (time: number): number => Math.floor(time / WEATHER_SPELL_SECONDS);

/**
 * How wet spell `k` is, from 0 to 1. A new value is drawn every other spell
 * and the spells between take the average of their neighbours, so the sky
 * clouds over before it rains and clears through drizzle.
 */
export function wetness(seed: number, k: number): number {
  return noise1(k / 2, seed + 911);
}

/** The weather of spell `k`, mist aside (mist belongs to the morning, see `weatherAt`). */
export function spellWeather(seed: number, k: number): WeatherKind {
  const w = wetness(seed, k);
  if (w < WEATHER_WETNESS[0]) return 'clear';
  if (w < WEATHER_WETNESS[1]) return 'cloudy';
  if (w < WEATHER_WETNESS[2]) return 'drizzle';
  // A storm never breaks out of a clear sky.
  const stormy = w >= STORM_WETNESS && wetness(seed, k - 1) >= WEATHER_WETNESS[0];
  return stormy && hash2(k, 1, seed + 913) < STORM_SHARE ? 'storm' : 'rain';
}

/** How hard the wind blows through spell `k`, from 0 to 1. */
export function spellWind(seed: number, k: number): number {
  const base = WEATHER[spellWeather(seed, k)].wind;
  return Math.min(1, Math.max(0.02, base + (hash2(k, 2, seed + 917) - 0.5) * WIND_SPREAD));
}

/** True when day number `day` starts with mist on the ground. */
export const mistyMorning = (seed: number, day: number): boolean => hash2(day, 3, seed + 919) < MIST_CHANCE;

const DAWN = DAY_PHASES.find((p) => p.phase === 'dawn')!.from;

/** How thick the morning mist is at this moment, from 0 to 1, before any rain clears it. */
export function mistAt(seed: number, days: number): number {
  const day = Math.floor(days);
  if (!mistyMorning(seed, day)) return 0;
  const t = days - day;
  return smooth((t - DAWN) / 0.04) * (1 - smooth((t - (MIST_UNTIL - 0.06)) / 0.06));
}

/** The weather now, as the rules see it: the spell's weather, or mist on a dry misty morning. */
export function weatherAt(state: Pick<GameState, 'seed' | 'time' | 'localClock'>): WeatherKind {
  const kind = spellWeather(state.seed, spellAt(state.time));
  if ((kind === 'clear' || kind === 'cloudy') && mistAt(state.seed, dayCount(state)) > 0.35) return 'mist';
  return kind;
}

/** Direction the wind blows towards, as an angle on the map (0 along +x, a quarter turn along +y). */
export function windAngle(seed: number, time: number): number {
  return noise1(time / WIND_TURN_SECONDS, seed + 923) * Math.PI * 4;
}

/** Everything the picture needs to know about the sky. Filled by `skyAt`; all numbers 0 to 1 unless said. */
export interface Sky {
  /** The weather as the rules see it (see `weatherAt`). */
  kind: WeatherKind;
  /** The time of day (see `timeOfDay`). */
  day: number;
  rain: number;
  cloud: number;
  /** Mist on the ground. */
  mist: number;
  /** How much of a thunderstorm there is. */
  storm: number;
  wind: number;
  /** Direction the wind blows towards (see `windAngle`). */
  windAngle: number;
}

export const emptySky = (): Sky => ({ kind: 'clear', day: 0, rain: 0, cloud: 0, mist: 0, storm: 0, wind: 0, windAngle: 0 });

/**
 * The sky right now, filled into `out`. Each spell turns into the next over
 * its last seconds, so rain comes on and eases off instead of switching.
 */
export function skyAt(state: Pick<GameState, 'seed' | 'time' | 'localClock'>, out: Sky): Sky {
  const { seed, time } = state;
  const k = spellAt(time);
  const into = time - k * WEATHER_SPELL_SECONDS;
  const blend = smooth((into - (WEATHER_SPELL_SECONDS - WEATHER_BLEND_SECONDS)) / WEATHER_BLEND_SECONDS);
  const a = WEATHER[spellWeather(seed, k)];
  const b = WEATHER[spellWeather(seed, k + 1)];
  out.kind = weatherAt(state);
  out.day = timeOfDay(state);
  // Called every frame: no closures, nothing made.
  out.rain = lerp(a.rain, b.rain, blend);
  out.cloud = lerp(a.cloud, b.cloud, blend);
  out.storm = lerp(a.kind === 'storm' ? 1 : 0, b.kind === 'storm' ? 1 : 0, blend);
  out.wind = lerp(spellWind(seed, k), spellWind(seed, k + 1), blend);
  out.mist = mistAt(seed, dayCount(state)) * clamp01(1 - out.rain * 2);
  out.windAngle = windAngle(seed, time);
  return out;
}

export interface Forecast {
  kind: WeatherKind;
  /** Game seconds from now until it starts. */
  in: number;
}

/** The next `count` changes of weather (spells with the same weather as the one before are skipped). */
export function forecast(state: Pick<GameState, 'seed' | 'time'>, count: number): Forecast[] {
  const out: Forecast[] = [];
  let k = spellAt(state.time);
  let last = spellWeather(state.seed, k);
  // Look no further ahead than a day.
  for (let i = 0; i < 12 && out.length < count; i++) {
    k++;
    const kind = spellWeather(state.seed, k);
    if (kind === last) continue;
    out.push({ kind, in: k * WEATHER_SPELL_SECONDS - state.time });
    last = kind;
  }
  return out;
}
