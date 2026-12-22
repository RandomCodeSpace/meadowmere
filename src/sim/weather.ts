// The time of day and the weather. Both follow from the village's seed and its
// game time alone, so they need nothing saved and a reload shows the same sky.
// The player may have the light follow the phone's own clock instead: then the
// game sets `state.localClock`, which only `skyTime` reads. No rule does.

import {
  DAY_PHASES, DAY_SECONDS, DAY_START, LONG_DAY_SUNSET, LONG_DAY_UNTIL, MIST_UNTIL, SEASONS, SEASON_DAYS, SEASON_ORDER, SUNRISE,
  SUNSET, WEATHER, WEATHER_BLEND_SECONDS, WEATHER_SPELL_SECONDS, WIND_SPREAD, WIND_TURN_SECONDS,
  type DayPhase, type Season, type WeatherKind,
} from './defs';
import { weatherOfSpell } from './spells';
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

/** What tells the time in a village. */
type Clock = Pick<GameState, 'time'> & Partial<Pick<GameState, 'longDay'>>;

/** When the clock of a new village is again that of any other (game time). */
export const LONG_DAY_END = (LONG_DAY_UNTIL - DAY_START) * DAY_SECONDS;

/** Days since the village began, with the fraction of today after the point. */
export function dayCount({ time, longDay }: Clock): number {
  if (!longDay || time >= LONG_DAY_END) return time / DAY_SECONDS + DAY_START;
  if (time < LONG_DAY_SUNSET) return lerp(DAY_START, SUNSET, time / LONG_DAY_SUNSET);
  return lerp(SUNSET, LONG_DAY_UNTIL, (time - LONG_DAY_SUNSET) / (LONG_DAY_END - LONG_DAY_SUNSET));
}

/** The time of day, from 0 (midnight) through 0.5 (noon) to just below 1. */
export function timeOfDay(state: Clock): number {
  const days = dayCount(state);
  return days - Math.floor(days);
}

/** The hour the sky shows: the time of day, or the phone's while the player follows it. For the picture only. */
export function skyTime(state: Clock & Pick<GameState, 'localClock'>): number {
  return state.localClock === null ? timeOfDay(state) : state.localClock - Math.floor(state.localClock);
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

// ---- Seasons --------------------------------------------------------------------

const mod = (a: number, n: number): number => a - Math.floor(a / n) * n;

/**
 * How far through the year the village is, from 0 (the first day of spring)
 * to just below 4: the whole number is the season (see SEASON_ORDER), the
 * fraction how far into it. A season lasts SEASON_DAYS days and a new village
 * starts in spring.
 */
export function yearPosition(state: Clock): number {
  return mod(dayCount(state) / SEASON_DAYS, 4);
}

/** The season of a year position (see `yearPosition`). */
export const seasonOf = (year: number): Season => SEASON_ORDER[Math.floor(year) & 3]!;

/** The season now. */
export const seasonAt = (state: Clock): Season => seasonOf(yearPosition(state));

/** The season at a moment of game time. */
const seasonAtTime = (time: number): Season => seasonAt({ time });

/** The day of the season it is, from 1, and how many days the season has. */
export function seasonDay(state: Clock): { day: number; of: number } {
  const year = yearPosition(state);
  return { day: Math.min(SEASON_DAYS, Math.floor((year - Math.floor(year)) * SEASON_DAYS) + 1), of: SEASON_DAYS };
}

// ---- Weather -------------------------------------------------------------------

/** Which spell of weather a moment of game time falls in (see WEATHER_SPELL_SECONDS). */
export const spellAt = (time: number): number => Math.floor(time / WEATHER_SPELL_SECONDS);

let lastSeed = NaN;
let lastSeason: Season | undefined;
/** The spells looked up last, as the sky is read every frame: `spellKeys[k & 7]` says which one is kept there. */
const spellKeys = new Float64Array(8).fill(NaN);
const spellKinds: WeatherKind[] = new Array<WeatherKind>(8).fill('clear');
const seasonOfSpell = (k: number): Season => lastSeason ?? seasonAtTime(k * WEATHER_SPELL_SECONDS);

/**
 * The weather of spell `k` (see src/sim/spells.ts), mist aside (mist belongs
 * to the morning, see `weatherAt`), in `season` (by default the one each spell
 * starts in).
 */
export function spellWeather(seed: number, k: number, season?: Season): WeatherKind {
  if (seed !== lastSeed || season !== lastSeason) {
    lastSeed = seed;
    lastSeason = season;
    spellKeys.fill(NaN);
  }
  const slot = k & 7;
  if (spellKeys[slot] !== k) {
    spellKinds[slot] = weatherOfSpell(seed, k, seasonOfSpell);
    spellKeys[slot] = k;
  }
  return spellKinds[slot]!;
}

/** The spells of the long first day that must be clear: the first two, and those of its evening and night. */
const CLEAR_SPELLS: readonly number[] = [0, 1, ...Array.from(
  { length: spellAt(LONG_DAY_END) - spellAt(LONG_DAY_SUNSET) }, (_, i) => spellAt(LONG_DAY_SUNSET) + i)];

/**
 * Picks a valley with a fair first day: no morning mist, a clear start, a
 * clear evening and night, and dry between. Only for a fresh start: a village
 * keeps its seed, and with it its weather.
 */
export function fairMorningSeed(seed: number): number {
  const fair = (): boolean => !mistyMorning(seed, 0, 'spring') && CLEAR_SPELLS.every((k) => spellWeather(seed, k) === 'clear')
    && ['clear', 'cloudy', 'windy'].includes(spellWeather(seed, 2));
  while (!fair()) seed = (seed + 1) & 0x7fffffff;
  return seed;
}

/** How hard the wind blows through spell `k`, from 0 to 1. */
export function spellWind(seed: number, k: number, season?: Season): number {
  const base = WEATHER[spellWeather(seed, k, season)].wind;
  return Math.min(1, Math.max(0.02, base + (hash2(k, 2, seed + 917) - 0.5) * WIND_SPREAD));
}

/** True when day number `day` starts with mist on the ground: one of every two days, and others by the season (see SeasonDef.mist). */
export const mistyMorning = (seed: number, day: number, season: Season = seasonAtTime((day - DAY_START) * DAY_SECONDS)): boolean =>
  hash2(day, 3, seed + 919) < SEASONS[season].mist || (hash2(Math.floor(day / 2), 12, seed + 919) < 0.5) === (Math.floor(day / 2) * 2 === day);

const DAWN = DAY_PHASES.find((p) => p.phase === 'dawn')!.from;

/** How thick the morning mist is at this moment, from 0 to 1, before any rain clears it. */
export function mistAt(seed: number, days: number, season?: Season): number {
  const day = Math.floor(days);
  if (!mistyMorning(seed, day, season)) return 0;
  const t = days - day;
  return smooth((t - DAWN) / 0.04) * (1 - smooth((t - (MIST_UNTIL - 0.06)) / 0.06));
}

/** The weather now, as the rules see it: the spell's weather, or mist on a dry misty morning. */
export function weatherAt(state: Clock & Pick<GameState, 'seed'>): WeatherKind {
  const k = spellAt(state.time);
  const kind = spellWeather(state.seed, k);
  if ((kind === 'clear' || kind === 'cloudy') && mistAt(state.seed, dayCount(state), seasonAt(state)) > 0.35) return 'mist';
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
  /** The hour it shows (see `skyTime`). */
  day: number;
  rain: number;
  /** How hard it snows. */
  snow: number;
  cloud: number;
  /** How far through the year (see `yearPosition`), from 0 to just below 4. */
  year: number;
  /** Mist on the ground. */
  mist: number;
  /** How much of a thunderstorm there is. */
  storm: number;
  /** How far the air is still and dry enough for mist and fog to lie: 0 in wind, rain or snow. */
  still: number;
  wind: number;
  /** Direction the wind blows towards (see `windAngle`). */
  windAngle: number;
}

export const emptySky = (): Sky => ({
  kind: 'clear', day: 0, rain: 0, snow: 0, cloud: 0, year: 0, mist: 0, storm: 0, still: 1, wind: 0, windAngle: 0,
});

/**
 * The sky right now, filled into `out`. Each spell turns into the next over
 * its last seconds, so rain comes on and eases off instead of switching.
 */
export function skyAt(state: Clock & Pick<GameState, 'seed' | 'localClock'>, out: Sky): Sky {
  const { seed, time } = state;
  const k = spellAt(time);
  const into = time - k * WEATHER_SPELL_SECONDS;
  const blend = smooth((into - (WEATHER_SPELL_SECONDS - WEATHER_BLEND_SECONDS)) / WEATHER_BLEND_SECONDS);
  const a = WEATHER[spellWeather(seed, k)];
  const b = WEATHER[spellWeather(seed, k + 1)];
  out.kind = weatherAt(state);
  out.day = skyTime(state);
  out.year = yearPosition(state);
  // Called every frame: no closures, nothing made.
  out.rain = lerp(a.rain, b.rain, blend);
  out.snow = lerp(a.snow, b.snow, blend);
  out.cloud = lerp(a.cloud, b.cloud, blend);
  out.storm = lerp(a.kind === 'storm' ? 1 : 0, b.kind === 'storm' ? 1 : 0, blend);
  out.wind = lerp(spellWind(seed, k), spellWind(seed, k + 1), blend);
  const windy = lerp(a.kind === 'windy' ? 1 : 0, b.kind === 'windy' ? 1 : 0, blend);
  out.still = clamp01(1 - (out.rain + out.snow + windy) * 2);
  out.mist = mistAt(seed, dayCount(state), seasonOf(out.year)) * out.still;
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
