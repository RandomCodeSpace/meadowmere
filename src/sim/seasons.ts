// What the seasons, the weather and the hour do to the farm: how fast each crop
// grows, how fast each pen and workplace makes its batch, and how much a
// harvest gives. All of it comes from the moment (see `momentAt`), which
// follows from the seed and the clock alone, so nothing here is saved.
// The numbers are in defs.ts (CROP_SEASONS, PRODUCE_BOOSTS and around).

import {
  BUILDINGS, CROPS, CROP_ORDER, CROP_SEASONS, DAY_PHASES, IN_SEASON_GROWTH, OFF_SEASON_GROWTH,
  PRODUCE_BOOSTS, IRRIGATION_GROWTH, RAIN_GROWTH, SEASONS, SNOW_GROWTH, WEATHER,
  type Boost, type BoostKind, type CropKind, type DayPhase, type Season, type WeatherKind,
} from './defs';
import { steady } from './research';
import { buildingIndex, isIrrigated, type Building, type GameState } from './state';
import { dayPhase, seasonAt, timeOfDay, weatherAt } from './weather';

/** The season, the weather and the part of the day: everything a boost depends on. */
export interface Moment {
  season: Season;
  weather: WeatherKind;
  phase: DayPhase;
  /** The village knows how to keep the seasons, or the weather, from slowing anything. */
  steadySeasons?: boolean;
  steadyWeather?: boolean;
}

export function momentAt(state: Pick<GameState, 'seed' | 'time' | 'known'>): Moment {
  return {
    season: seasonAt(state), weather: weatherAt(state), phase: dayPhase(timeOfDay(state)),
    steadySeasons: steady(state, 'seasons'), steadyWeather: steady(state, 'weather'),
  };
}

// ---- Crops ------------------------------------------------------------------------

/** Whether a crop thrives in a season ('best'), grows slowly in it ('slow'), or neither (null). */
export function cropSeason(kind: CropKind, season: Season): 'best' | 'slow' | null {
  const def = CROP_SEASONS[kind];
  return def.best.includes(season) ? 'best' : def.slow.includes(season) ? 'slow' : null;
}

/**
 * How fast a crop grows at this moment, against its `growTime` (1 as listed,
 * 1.25 a quarter faster): its season, then snow slowing it or rain watering it.
 */
export function cropRate(kind: CropKind, m: Moment): number {
  const fit = cropSeason(kind, m.season);
  let rate = fit === 'best' ? IN_SEASON_GROWTH : fit === 'slow' && !m.steadySeasons ? OFF_SEASON_GROWTH : 1;
  const weather = WEATHER[m.weather];
  if (weather.snow > 0 && !m.steadyWeather) rate *= SNOW_GROWTH;
  return rate + RAIN_GROWTH * weather.rain;
}

/** Current field growth, including the local irrigation multiplier. */
export function cropGrowthRate(state: GameState, b: Building, rain?: number, m = momentAt(state)): number {
  const rate = b.crop ? cropRate(b.crop.kind, m) : 1 + RAIN_GROWTH * WEATHER[m.weather].rain;
  const adjusted = rain === undefined ? rate : rate + RAIN_GROWTH * (rain - WEATHER[m.weather].rain);
  return adjusted * (isIrrigated(state, b.x, b.y) ? 1 + IRRIGATION_GROWTH : 1);
}

/**
 * True when a crop ripened in its best season: the goals count those. It is
 * the season it ripened in, not the one it is picked in, so a crop sown in its
 * season and picked later still counts. A crop's planting time
 * moves with its pace (see `tendGrowth`), so it ripened at `ripeAt` =
 * planting time + grow time.
 */
export function ripenedInSeason(kind: CropKind, ripeAt: number): boolean {
  return cropSeason(kind, seasonAt({ time: ripeAt })) === 'best';
}

/** Crops that thrive in a season, or grow slowly in it, in the seed cards' order. */
export function cropsIn(season: Season, fit: 'best' | 'slow'): CropKind[] {
  return CROP_ORDER.filter((kind) => cropSeason(kind, season) === fit);
}

// ---- Pens and workplaces ------------------------------------------------------------

/** True when every condition of a boost holds at this moment. */
export function boostHolds(b: Boost, m: Moment): boolean {
  if (b.weather && b.rate < 1 && m.steadyWeather) return false;
  return (!b.seasons || b.seasons.includes(m.season))
    && (!b.weather || b.weather.includes(m.weather))
    && (!b.phases || b.phases.includes(m.phase));
}

/** How fast batches come at this moment, against the building's `seconds` (1 as listed, 0 not at all). */
export function produceRate(boost: BoostKind | undefined, m: Moment): number {
  if (!boost) return 1;
  const boosts = PRODUCE_BOOSTS[boost];
  let rate = 1;
  for (let i = 0; i < boosts.length; i++) if (boostHolds(boosts[i]!, m)) rate *= boosts[i]!.rate;
  return rate;
}

/** The boosts of a batch that hold at this moment. */
export function boostsNow(boost: BoostKind | undefined, m: Moment): Boost[] {
  return boost ? PRODUCE_BOOSTS[boost].filter((b) => boostHolds(b, m)) : [];
}

// ---- The rule ---------------------------------------------------------------------

/**
 * Runs once a game second: every growing crop and every unfinished batch moves
 * on by its rate instead of by one second. Its start moves back (faster) or
 * forward (slower), so a save needs nothing new. A batch or crop that is done
 * waits as it is.
 */
export function tendGrowth(state: GameState, m: Moment): void {
  const time = state.time;
  const producers = buildingIndex(state).producers;
  for (let i = 0; i < producers.length; i++) {
    const b = producers[i]!;
    const crop = b.crop;
    if (crop) {
      if (time - crop.plantedAt >= CROPS[crop.kind].growTime) continue;
      const extra = cropGrowthRate(state, b, undefined, m) - 1;
      if (extra !== 0) crop.plantedAt = Math.min(time, Math.max(0, crop.plantedAt - extra));
      continue;
    }
    const produce = BUILDINGS[b.kind].produce;
    if (!produce || time - b.batchStart >= produce.seconds) continue;
    const extra = produceRate(produce.boost, m) - 1;
    if (extra !== 0) b.batchStart = Math.min(time, b.batchStart - extra);
  }
}

// ---- In plain words ------------------------------------------------------------------

/** "a", "a and b", "a, b and c". */
export function listWords(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

const cropNames = (kinds: readonly CropKind[]): string => listWords(kinds.map((k) => CROPS[k].name.toLowerCase()));

/** "+20%", "−25%", or "resting" for a rate of 0. */
export function rateWords(rate: number): string {
  if (rate <= 0) return 'resting';
  const pct = Math.round((rate - 1) * 100);
  return pct >= 0 ? `+${pct}%` : `−${-pct}%`;
}

/** The names of the conditions that make a set of boosts hold, e.g. "Rain, Dusk". */
export function boostReasons(boosts: readonly Boost[], m: Moment): string {
  const names: string[] = [];
  const add = (name: string): void => {
    if (!names.includes(name)) names.push(name);
  };
  for (const b of boosts) {
    if (b.weather) add(WEATHER[m.weather].name);
    if (b.seasons) add(SEASONS[m.season].name);
    if (b.phases) add(DAY_PHASES.find((p) => p.phase === m.phase)!.name);
  }
  return names.join(', ');
}

/**
 * What the season, the weather and the hour are doing for the farm right now,
 * a line each (only those that do something), e.g.
 * "🌧️ Rain: crops grow faster, hens lay less, fish are biting."
 */
export function boostLines(m: Moment): string[] {
  const season: string[] = [];
  const weather: string[] = [];
  const phase: string[] = [];
  const add = (list: string[], text: string): void => {
    if (!list.includes(text)) list.push(text);
  };
  const best = cropsIn(m.season, 'best');
  const slow = cropsIn(m.season, 'slow');
  if (best.length) season.push(`${cropNames(best)} thrive`);
  if (slow.length) season.push(`${cropNames(slow)} grow slowly`);
  const w = WEATHER[m.weather];
  if (w.rain > 0) weather.push('crops grow faster');
  if (w.snow > 0) weather.push('crops grow slowly under the snow');
  for (const boost of Object.keys(PRODUCE_BOOSTS) as BoostKind[]) {
    for (const b of boostsNow(boost, m)) add(b.weather ? weather : b.phases ? phase : season, b.text);
  }
  const lines: string[] = [];
  const s = SEASONS[m.season];
  if (season.length) lines.push(`${s.emoji} ${s.name}: ${season.join(', ')}.`);
  if (weather.length) lines.push(`${w.emoji} ${w.name}: ${weather.join(', ')}.`);
  if (phase.length) lines.push(`🌅 ${DAY_PHASES.find((p) => p.phase === m.phase)!.name}: ${phase.join(', ')}.`);
  return lines;
}

/** Said when a season comes, e.g. "🍂 Autumn has come: wheat and pumpkins thrive. Golden leaves…". */
export function seasonArrival(season: Season): string {
  const def = SEASONS[season];
  const best = cropsIn(season, 'best');
  return `${def.emoji} ${def.name} has come${best.length ? `: ${cropNames(best)} thrive` : ''}. ${def.arrive}`;
}

/** What sets a crop's pace now, e.g. ["Spring", "Rain"]: its season if it thrives or slows in it, and rain or snow. */
function cropReasons(kind: CropKind, m: Moment): string[] {
  const out: string[] = [];
  if (cropSeason(kind, m.season)) out.push(SEASONS[m.season].name);
  const w = WEATHER[m.weather];
  if (w.rain > 0 || w.snow > 0) out.push(w.name);
  return out;
}

/** A crop's pace now in a few words, e.g. "📈 +15% now · Spring", or '' at its usual pace. */
export function cropPaceNote(kind: CropKind, m: Moment): string {
  return paceNote(cropRate(kind, m), cropReasons(kind, m).join(', '));
}

/** A pen's or workplace's pace now in a few words, e.g. "📉 −20% now · Rain", "💤 Resting · Winter", or ''. */
export function producePaceNote(boost: BoostKind | undefined, m: Moment): string {
  return paceNote(produceRate(boost, m), boostReasons(boostsNow(boost, m), m));
}

function paceNote(rate: number, why: string): string {
  if (Math.abs(rate - 1) < 0.005) return '';
  if (rate <= 0) return `💤 Resting${why ? ` · ${why}` : ''}`;
  return `${rate > 1 ? '📈' : '📉'} ${rateWords(rate)} now${why ? ` · ${why}` : ''}`;
}

/** A seed card's tag for a season: in season, slow now, or nothing. */
export function cropTag(kind: CropKind, season: Season): { cls: 'good' | 'slow'; text: string } | null {
  const fit = cropSeason(kind, season);
  return fit === 'best' ? { cls: 'good', text: 'In season' } : fit === 'slow' ? { cls: 'slow', text: 'Slow now' } : null;
}

/** One line on what a crop's season does for it, for the seed card's description. */
export function cropSeasonLine(kind: CropKind, season: Season): string {
  const def = CROP_SEASONS[kind];
  const pct = (rate: number): number => Math.round(Math.abs(rate - 1) * 100);
  const best = listWords(def.best.map((s) => SEASONS[s].name.toLowerCase()));
  const slow = def.slow.length ? ` and ${pct(OFF_SEASON_GROWTH)}% slower in ${listWords(def.slow.map((s) => SEASONS[s].name.toLowerCase()))}` : ', and is hardy in winter';
  const now = cropSeason(kind, season) === 'best' ? ' In season now!' : cropSeason(kind, season) === 'slow' ? ' Slow this season.' : '';
  return `Grows ${pct(IN_SEASON_GROWTH)}% faster in ${best}${slow}.${now}`;
}

// ---- The slowest it can go ----------------------------------------------------------

const ALL_WEATHER = Object.keys(WEATHER) as WeatherKind[];
const ALL_PHASES = [...new Set(DAY_PHASES.map((p) => p.phase))];

/** Every season, weather and part of the day together that can happen (no snow but in winter, no rain in it). */
function* moments(): Generator<Moment> {
  for (const season of Object.keys(SEASONS) as Season[]) {
    for (const weather of ALL_WEATHER) {
      if ((WEATHER[weather].snow > 0) !== SEASONS[season].snow && (WEATHER[weather].snow > 0 || WEATHER[weather].rain > 0)) continue;
      for (const phase of ALL_PHASES) yield { season, weather, phase };
    }
  }
}

/** The slowest a crop can grow at any moment of the year, against its `growTime`. */
export function slowestCropRate(kind: CropKind): number {
  let min = Infinity;
  for (const m of moments()) min = Math.min(min, cropRate(kind, m));
  return min;
}

/** The slowest a batch can come at any moment of the year. */
export function slowestProduceRate(boost: BoostKind | undefined): number {
  let min = Infinity;
  for (const m of moments()) min = Math.min(min, produceRate(boost, m));
  return min;
}
