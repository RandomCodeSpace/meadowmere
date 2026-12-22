// Which weather each spell brings. The year has a plan, so that whoever plays
// for an hour or two has seen every kind of weather: every WEATHER_ROUND spells
// bring one storm (in winter, snow), one cold snap with snow in spring and
// autumn, and one windy spell, at places picked by the seed. The rest drifts
// with a smooth wetness. Nobody waits long for a clear view either: after
// HEAVY_SPELLS spells of rain, storm or snow in a row the sky lightens.

import { HEAVY_SPELLS, SEASONS, WEATHER_ROUND, WEATHER_WETNESS, type Season, type WeatherKind } from './defs';
import { hash2 } from './state';

const mod = (a: number, n: number): number => a - Math.floor(a / n) * n;
const smooth = (t: number): number => t * t * (3 - 2 * t);

/**
 * How wet spell `k` is, from 0 to 1. A new value is drawn every other spell
 * and the spells between take the average of their neighbours, so the sky
 * clouds over before it rains and clears through drizzle.
 */
export function wetness(seed: number, k: number): number {
  const i = Math.floor(k / 2);
  const a = hash2(i, 0, seed + 911);
  return a + (hash2(i + 1, 0, seed + 911) - a) * smooth(k / 2 - i);
}

/** What the plan of its round says about spell `k`, or null when it leaves it to the drift. */
function planned(seed: number, k: number, season: Season): WeatherKind | null {
  const round = Math.floor(k / WEATHER_ROUND);
  let i = mod(k, WEATHER_ROUND);
  // Every other round or so runs the other way about.
  if (hash2(round, 4, seed + 953) < 0.5) i = WEATHER_ROUND - 1 - i;
  const storm = 2 + Math.floor(hash2(round, 5, seed + 953) * 3);
  if (i === storm || i === storm + 2) return SEASONS[season].snow ? (i === storm ? 'snow' : 'cloudy') : i === storm ? 'drizzle' : 'rain';
  if (i === storm + 1) return SEASONS[season].snow ? 'snow' : 'storm';
  const cold = 7 + Math.floor(hash2(round, 6, seed + 953) * 2);
  if (i === cold) return season === 'summer' ? null : 'snow';
  if (i === 10 + Math.floor(hash2(round, 7, seed + 953) * 3)) return 'windy';
  return null;
}

const isHeavy = (kind: WeatherKind): boolean => kind === 'rain' || kind === 'storm' || kind === 'snow';

/** The weather of spell `k` before any break in a long run of it. */
function driven(seed: number, k: number, season: Season): WeatherKind {
  const plan = planned(seed, k, season);
  if (plan) return plan;
  const def = SEASONS[season];
  const w = wetness(seed, k) + def.wet;
  if (w >= WEATHER_WETNESS[1]) return def.snow ? 'snow' : w < WEATHER_WETNESS[2] ? 'drizzle' : 'rain';
  return w < WEATHER_WETNESS[0] ? 'clear' : 'cloudy';
}

/** The weather of spell `k`, mist aside; `seasonOf` says which season a spell belongs to. */
export function weatherOfSpell(seed: number, k: number, seasonOf: (k: number) => Season): WeatherKind {
  const kind = driven(seed, k, seasonOf(k));
  if (!isHeavy(kind)) return kind;
  let run = 0;
  while (run < 60 && isHeavy(driven(seed, k - run - 1, seasonOf(k - run - 1)))) run++;
  return run % (HEAVY_SPELLS + 1) === HEAVY_SPELLS ? 'cloudy' : kind;
}
