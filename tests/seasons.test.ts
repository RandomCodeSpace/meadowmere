// Seasons, and what the seasons, the weather and the hour do to the farm.

import { describe, expect, it } from 'vitest';
import {
  BUILDINGS, CROPS, CROP_ORDER, CROP_SEASONS, DAY_SECONDS, DAY_START, FISH_STAY, IN_SEASON_GROWTH, OFF_SEASON_GROWTH,
  PRODUCE_BOOSTS, RAIN_GROWTH, SEASONS, SEASON_DAYS, SEASON_ORDER, SNOW_GROWTH, TICK, WEATHER, WEATHER_SPELL_SECONDS,
  type ProduceGood, type Season, type WeatherKind,
} from '../src/sim/defs';
import { QUESTS, checkQuests } from '../src/sim/quests';
import { deserialize, serialize } from '../src/sim/save';
import {
  boostLines, cropPaceNote, cropRate, cropSeason, cropTag, momentAt, producePaceNote, produceRate, seasonArrival,
  slowestCropRate, slowestProduceRate,
} from '../src/sim/seasons';
import { fastForward, stepEconomy } from '../src/sim/sim';
import {
  TOWNHALL_X, TOWNHALL_Y, cropProgress, harvestCrop, insertBuilding, newGame, plantCrop, produceProgress, type GameState,
} from '../src/sim/state';
import { fishStay, pickFish } from '../src/sim/water';
import {
  forecast, localDays, seasonAt, seasonDay, spellAt, spellWeather, weatherAt, yearPosition,
} from '../src/sim/weather';

const SEED = 4321;
const SEASON_SECONDS = SEASON_DAYS * DAY_SECONDS;

/** A moment of game time, a little into a spell, in `season` with weather `kind` (as the rules see it). */
function findTime(seed: number, season: Season, kind: WeatherKind, from = 0): number {
  const probe = { seed, time: 0, localClock: null };
  for (let k = Math.ceil(from / WEATHER_SPELL_SECONDS); k < 20000; k++) {
    probe.time = k * WEATHER_SPELL_SECONDS + 5;
    if (seasonAt(probe) !== season || weatherAt(probe) !== kind) continue;
    // The whole minute after it keeps the same season and weather.
    probe.time += 60;
    const same = seasonAt(probe) === season && weatherAt(probe) === kind;
    probe.time -= 60;
    if (same) return probe.time;
  }
  throw new Error(`no ${kind} in ${season}`);
}

/** A village at `time`, rich and at the top level, with one field. */
function farm(time: number): { state: GameState; field: number } {
  const state = newGame(SEED);
  state.time = time;
  state.coins = 100_000;
  state.level = 10;
  const field = insertBuilding(state, 'field', TOWNHALL_X + 4, TOWNHALL_Y);
  return { state, field: field.id };
}

describe('the seasons', () => {
  it('start a new village in spring and turn every few game days, a year in four seasons', () => {
    const state = newGame(SEED);
    expect(seasonAt(state)).toBe('spring');
    expect(seasonDay(state)).toEqual({ day: 1, of: SEASON_DAYS });
    const seen: Season[] = [];
    for (let i = 0; i < 8; i++) {
      // The middle of each season in turn.
      state.time = (i + 0.5) * SEASON_SECONDS - DAY_START * DAY_SECONDS;
      seen.push(seasonAt(state));
    }
    expect(seen).toEqual([...SEASON_ORDER, ...SEASON_ORDER]);
    expect(yearPosition(state)).toBeGreaterThanOrEqual(0);
    expect(yearPosition(state)).toBeLessThan(4);
  });

  it('follow from the clock alone: a reload shows the same season, and nothing is saved for it', () => {
    const state = newGame(SEED);
    state.time = 2.3 * SEASON_SECONDS;
    const saved = JSON.parse(JSON.stringify(serialize(state, Date.now())));
    const loaded = deserialize(saved) as GameState;
    expect(seasonAt(loaded)).toBe(seasonAt(state));
    expect(seasonAt(state)).toBe('autumn');
    // (Only the count of crops harvested in season, a stat for the goals.)
    expect(Object.keys(saved).filter((k) => /season/i.test(k))).toEqual([]);
  });

  it("follow the phone's calendar while the game follows its clock", () => {
    const state = newGame(SEED);
    const at = (month: number, day: number): Season => {
      state.localClock = localDays(new Date(2026, month, day, 12));
      return seasonAt(state);
    };
    expect(at(2, 5)).toBe('spring');
    expect(at(4, 28)).toBe('spring');
    expect(at(6, 14)).toBe('summer');
    expect(at(9, 2)).toBe('autumn');
    expect(at(11, 20)).toBe('winter');
    expect(at(0, 15)).toBe('winter');
    expect(seasonDay(state).of).toBe(91);
  });

  it('give every season a crop that thrives in it from level 2, and every crop a season of its own', () => {
    for (const season of SEASON_ORDER) {
      expect(CROP_ORDER.some((k) => CROPS[k].level <= 2 && cropSeason(k, season) === 'best'), season).toBe(true);
    }
    for (const kind of CROP_ORDER) {
      expect(CROP_SEASONS[kind].best.length, kind).toBeGreaterThan(0);
      for (const s of CROP_SEASONS[kind].best) expect(CROP_SEASONS[kind].slow, kind).not.toContain(s);
    }
    expect(cropTag('strawberry', 'spring')).toEqual({ cls: 'good', text: 'In season' });
    expect(cropTag('strawberry', 'winter')).toEqual({ cls: 'slow', text: 'Slow now' });
    expect(cropTag('carrot', 'winter')).toBeNull();
  });
});

describe('weather through the year', () => {
  /** Share of spells of each kind in a season, over many years. */
  function shares(seed: number, season: Season): Partial<Record<WeatherKind, number>> {
    const counts: Partial<Record<WeatherKind, number>> = {};
    let n = 0;
    for (let k = 0; k < 40000; k++) {
      const kind = spellWeather(seed, k, season);
      counts[kind] = (counts[kind] ?? 0) + 1;
      n++;
    }
    for (const key of Object.keys(counts) as WeatherKind[]) counts[key]! /= n;
    return counts;
  }

  it('is clear in summer, wet in spring and autumn, and snows (never rains) in winter, with a cold snap either side', () => {
    const summer = shares(SEED, 'summer');
    const spring = shares(SEED, 'spring');
    const autumn = shares(SEED, 'autumn');
    const winter = shares(SEED, 'winter');
    expect(summer.clear!).toBeGreaterThan(spring.clear! + 0.1);
    expect(summer.clear!).toBeGreaterThan(autumn.clear! + 0.1);
    const wet = (s: Partial<Record<WeatherKind, number>>): number => (s.drizzle ?? 0) + (s.rain ?? 0) + (s.storm ?? 0);
    expect(wet(autumn)).toBeGreaterThan(wet(summer) * 1.2);
    expect(wet(winter)).toBe(0);
    expect(winter.snow!).toBeGreaterThan(0.1);
    expect(summer.snow ?? 0).toBe(0);
    for (const s of [spring, autumn]) {
      expect(s.snow!).toBeGreaterThan(0.03);
      expect(s.snow!).toBeLessThan(winter.snow! / 2);
    }
  });

  it('brings mist more often on autumn and winter mornings than in summer', () => {
    expect(SEASONS.autumn.mist).toBeGreaterThan(SEASONS.summer.mist);
    expect(SEASONS.winter.mist).toBeGreaterThan(SEASONS.summer.mist);
  });

  it("forecasts what will come in the season it will come in", () => {
    const state = newGame(SEED);
    // Just before winter: the forecast may say snow; never rain once winter has come.
    state.time = 4 * SEASON_SECONDS - DAY_START * DAY_SECONDS - 2000;
    for (const f of forecast(state, 3)) {
      const k = spellAt(state.time + f.in);
      expect(spellWeather(state.seed, k)).toBe(f.kind);
    }
  });
});

describe('crops through the seasons', () => {
  it('grow faster in their season and slower out of it, with rain on top and snow holding them back', () => {
    const m = { phase: 'day' as const };
    expect(cropRate('strawberry', { ...m, season: 'spring', weather: 'clear' })).toBeCloseTo(IN_SEASON_GROWTH);
    expect(cropRate('strawberry', { ...m, season: 'autumn', weather: 'clear' })).toBeCloseTo(OFF_SEASON_GROWTH);
    expect(cropRate('carrot', { ...m, season: 'autumn', weather: 'clear' })).toBe(1);
    expect(cropRate('carrot', { ...m, season: 'spring', weather: 'rain' }))
      .toBeCloseTo(IN_SEASON_GROWTH + RAIN_GROWTH * WEATHER.rain.rain);
    // A thunderstorm waters them like rain: it does no harm.
    expect(cropRate('wheat', { ...m, season: 'summer', weather: 'storm' })).toBeGreaterThan(IN_SEASON_GROWTH);
    expect(cropRate('potato', { ...m, season: 'winter', weather: 'snow' })).toBeCloseTo(IN_SEASON_GROWTH * SNOW_GROWTH);
    expect(cropRate('wheat', { ...m, season: 'winter', weather: 'snow' })).toBeCloseTo(OFF_SEASON_GROWTH * SNOW_GROWTH);
  });

  it('ripen sooner in season in a real village, with nothing new saved', () => {
    const time = findTime(SEED, 'spring', 'clear', 400);
    const a = farm(time);
    const b = farm(time);
    plantCrop(a.state, a.field, 'strawberry');
    plantCrop(b.state, b.field, 'corn');
    stepEconomy(a.state, 50);
    stepEconomy(b.state, 50);
    const pa = cropProgress(a.state, a.state.byId.get(a.field)!) * CROPS.strawberry.growTime;
    const pb = cropProgress(b.state, b.state.byId.get(b.field)!) * CROPS.corn.growTime;
    // Seconds of growth in 50 seconds: strawberries in season, corn at its usual pace.
    expect(pa).toBeCloseTo(50 * IN_SEASON_GROWTH, 0);
    expect(pb).toBeCloseTo(50, 0);
  });

  it('count a harvest for the season goals when the crop ripened in its season, even if picked after', () => {
    // Carrots sown late in spring ripen in spring; picked in summer they still count.
    const springEnd = SEASON_SECONDS - DAY_START * DAY_SECONDS;
    const { state, field } = farm(springEnd - 200);
    state.quest = QUESTS.findIndex((q) => q.id === 'harvest_season');
    plantCrop(state, field, 'carrot');
    stepEconomy(state, 400);
    expect(seasonAt(state)).toBe('summer');
    expect(harvestCrop(state, field)).not.toBeNull();
    expect(state.stats.seasonal).toBe(1);
    checkQuests(state);
    expect(QUESTS[state.quest]!.id).not.toBe('harvest_season');
    // Corn sown in spring and picked in spring is not in its season.
    const other = farm(400);
    plantCrop(other.state, other.field, 'corn');
    other.state.time += CROPS.corn.growTime * 2;
    expect(harvestCrop(other.state, other.field)).not.toBeNull();
    expect(other.state.stats.seasonal).toBe(0);
  });

  it('keep the count in a save, and start it at nothing for a save from before the seasons', () => {
    const state = newGame(SEED);
    state.stats.seasonal = 7;
    const saved = JSON.parse(JSON.stringify(serialize(state, Date.now())));
    expect((deserialize(saved) as GameState).stats.seasonal).toBe(7);
    delete saved.stats.seasonal;
    expect((deserialize(saved) as GameState).stats.seasonal).toBe(0);
  });
});

describe('pens and workplaces through the seasons', () => {
  const at = (season: Season, weather: WeatherKind, phase: 'day' | 'dawn' | 'dusk' | 'night' = 'day') => ({ season, weather, phase });

  it('lay fewer eggs in the rain and in winter, and more on a clear spring morning', () => {
    expect(produceRate('eggs', at('summer', 'rain'))).toBeLessThan(1);
    expect(produceRate('eggs', at('winter', 'cloudy'))).toBeLessThan(1);
    expect(produceRate('eggs', at('spring', 'clear', 'dawn'))).toBeGreaterThan(1);
    expect(produceRate('eggs', at('summer', 'clear'))).toBe(1);
    // Boosts that hold together multiply.
    expect(produceRate('eggs', at('winter', 'snow'))).toBeCloseTo(0.85);
  });

  it('grow thick wool in winter, bring in more fish in the rain and at dusk, and rest the bees in winter', () => {
    expect(produceRate('wool', at('winter', 'snow'))).toBeGreaterThan(1);
    expect(produceRate('fish', at('autumn', 'rain'))).toBeGreaterThan(produceRate('fish', at('autumn', 'clear')));
    expect(produceRate('fish', at('summer', 'clear', 'dusk'))).toBeGreaterThan(1);
    expect(produceRate('honey', at('summer', 'clear'))).toBeGreaterThan(1);
    expect(produceRate('honey', at('winter', 'clear'))).toBe(0);
    expect(produceRate('mushrooms', at('autumn', 'rain'))).toBeGreaterThan(produceRate('mushrooms', at('autumn', 'clear')));
    expect(produceRate('berries', at('summer', 'clear'))).toBeGreaterThan(produceRate('berries', at('winter', 'clear')));
    // The quarry and the mine work the same in any weather.
    expect(produceRate('stone', at('winter', 'snow'))).toBe(1);
    expect(produceRate('gems', at('autumn', 'storm'))).toBe(1);
  });

  it('stay gentle: nothing the player cannot plan for moves a batch more than a third', () => {
    for (const [good, boosts] of Object.entries(PRODUCE_BOOSTS) as [ProduceGood, NonNullable<(typeof PRODUCE_BOOSTS)[ProduceGood]>][]) {
      for (const b of boosts) {
        // Only the seasons, which the player can see coming, may do more.
        if (b.seasons) continue;
        expect(Math.abs(b.rate - 1), `${good}: ${b.text}`).toBeLessThanOrEqual(1 / 3);
      }
    }
  });

  it('know the slowest each can go, for anyone waiting on a batch', () => {
    // Hens: rain never falls in winter (it snows), so the two never slow them together.
    expect(slowestProduceRate('eggs')).toBeCloseTo(0.8);
    expect(slowestProduceRate('honey')).toBe(0);
    expect(slowestProduceRate('stone')).toBe(1);
    expect(slowestCropRate('wheat')).toBeCloseTo(OFF_SEASON_GROWTH * SNOW_GROWTH);
    expect(slowestCropRate('carrot')).toBeCloseTo(SNOW_GROWTH);
  });

  it('slow a coop in a real village in the rain, and stop a beehive through the winter', () => {
    const rain = findTime(SEED, 'summer', 'rain');
    const { state } = farm(rain);
    const coop = insertBuilding(state, 'coop', TOWNHALL_X - 6, TOWNHALL_Y);
    coop.batchStart = state.time;
    stepEconomy(state, 40);
    expect(produceProgress(state, coop) * BUILDINGS.coop.produce!.seconds).toBeCloseTo(40 * produceRate('eggs', momentAt(state)), 0);

    const winter = findTime(SEED, 'winter', 'cloudy');
    const cold = farm(winter).state;
    const hive = insertBuilding(cold, 'beehive', TOWNHALL_X - 6, TOWNHALL_Y);
    hive.batchStart = cold.time - 10;
    const before = produceProgress(cold, hive);
    stepEconomy(cold, 60);
    expect(produceProgress(cold, hive)).toBeCloseTo(before, 5);
  });

  it('catch up after time away exactly as if the game had stayed open, across a change of season', () => {
    const start = SEASON_SECONDS - DAY_START * DAY_SECONDS - 300;
    const live = farm(start).state;
    const away = farm(start).state;
    for (const s of [live, away]) {
      const pen = insertBuilding(s, 'sheep_pen', TOWNHALL_X - 6, TOWNHALL_Y);
      pen.batchStart = s.time;
    }
    for (let i = 0; i < 6000; i++) stepEconomy(live, TICK);
    fastForward(away, 600);
    const pen = (s: GameState) => s.buildings.find((b) => b.kind === 'sheep_pen')!;
    expect(seasonAt(live)).toBe('summer');
    expect(Math.abs(pen(live).batchStart - pen(away).batchStart)).toBeLessThan(2);
  });
});

describe('fish through the weather and the hour', () => {
  it('rise for longer in the rain and at dawn and dusk', () => {
    expect(fishStay('day', 'clear')).toBe(FISH_STAY);
    expect(fishStay('day', 'rain')).toBeGreaterThan(FISH_STAY);
    expect(fishStay('dusk', 'clear')).toBeGreaterThan(FISH_STAY);
    expect(fishStay('dusk', 'storm')).toBeLessThan(50);
  });

  it('turn up rare more often in the rain', () => {
    const rare = (weather: WeatherKind): number => {
      let n = 0;
      for (let roll = 0; roll < 1; roll += 0.001) if (pickFish(true, 'day', weather, roll) === 'stormrunner') n++;
      return n;
    };
    // The stormrunner bites only in heavy rain; how often it is the one grows with the rain's boost.
    expect(rare('rain')).toBeGreaterThan(0);
    expect(rare('clear')).toBe(0);
    expect(pickFish(false, 'dusk', 'clear', 0.999)).toBe('moonfin');
  });
});

describe('in plain words', () => {
  it("lists what today's weather does for the farm", () => {
    const lines = boostLines({ season: 'summer', weather: 'rain', phase: 'day' });
    const rain = lines.find((l) => l.includes('Rain:'))!;
    expect(rain).toContain('crops grow faster');
    expect(rain).toContain('hens lay less');
    expect(rain).toContain('fish are biting');
    expect(lines.find((l) => l.includes('Summer:'))).toMatch(/wheat, corn and sunflowers thrive/);
    expect(boostLines({ season: 'winter', weather: 'snow', phase: 'dusk' }).join(' ')).toMatch(/bees rest in the hive.*crops grow slowly under the snow.*Dusk: fish are biting/s);
  });

  it('names the pace of a crop or a pen and why', () => {
    expect(cropPaceNote('pumpkin', { season: 'autumn', weather: 'clear', phase: 'day' })).toBe('📈 +15% now · Autumn');
    expect(cropPaceNote('carrot', { season: 'summer', weather: 'cloudy', phase: 'day' })).toBe('');
    expect(producePaceNote('eggs', { season: 'summer', weather: 'rain', phase: 'day' })).toBe('📉 −20% now · Rain');
    expect(producePaceNote('honey', { season: 'winter', weather: 'clear', phase: 'day' })).toBe('💤 Resting · Winter');
  });

  it('greets each season with what thrives in it', () => {
    expect(seasonArrival('autumn')).toMatch(/^🍂 Autumn has come: potatoes, cabbages and pumpkins thrive\./);
    for (const s of SEASON_ORDER) expect(seasonArrival(s)).toContain(SEASONS[s].name);
  });
});
