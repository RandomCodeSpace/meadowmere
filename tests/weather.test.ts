import { describe, expect, it } from 'vitest';
import {
  BUILDINGS, CROPS, DAY_SECONDS, DAY_START, MIST_UNTIL, NIGHT_OUTING_CHANCE, RAIN_GROWTH, SUNNY_HAPPINESS, TICK, WEATHER,
  WEATHER_SPELL_SECONDS, type WeatherKind,
} from '../src/sim/defs';
import { deserialize, serialize } from '../src/sim/save';
import { fastForward, step, stepEconomy, weatherHappiness } from '../src/sim/sim';
import {
  TOWNHALL_X, TOWNHALL_Y, cropProgress, insertBuilding, newGame, plantCrop, type GameState,
} from '../src/sim/state';
import {
  dayCount, dayPhase, emptySky, fairMorningSeed, forecast, isNight, localDays, mistAt, seasonAt, skyAt, spellAt, spellWeather, spellWind,
  sunUp, timeOfDay, weatherAt,
} from '../src/sim/weather';

const SEED = 1234;

/** The first spell from `from` on whose weather is `kind`, for seed `seed`. */
function findSpell(seed: number, kind: WeatherKind, from = 0): number {
  for (let k = from; k < from + 5000; k++) if (spellWeather(seed, k) === kind) return k;
  throw new Error(`no ${kind} spell`);
}

/** A village with one field of `crop` planted at `time`, and nothing else going on. */
function fieldAt(time: number, crop: keyof typeof CROPS = 'pumpkin'): { state: GameState; id: number } {
  const state = newGame(SEED);
  state.time = time;
  state.coins = 1000;
  state.level = 10;
  const field = insertBuilding(state, 'field', TOWNHALL_X + 4, TOWNHALL_Y);
  expect(plantCrop(state, field.id, crop)).toBe(true);
  return { state, id: field.id };
}

describe('the clock', () => {
  it('starts a new village in the morning and turns once a game day', () => {
    const state = newGame(SEED);
    expect(timeOfDay(state)).toBeCloseTo(DAY_START);
    expect(dayPhase(timeOfDay(state))).toBe('day');
    state.time = DAY_SECONDS / 2;
    expect(timeOfDay(state)).toBeCloseTo((DAY_START + 0.5) % 1);
    state.time = DAY_SECONDS * 3;
    expect(timeOfDay(state)).toBeCloseTo(DAY_START);
    expect(dayCount(state)).toBeCloseTo(3 + DAY_START);
  });

  it('names every part of the day in order', () => {
    const seen: string[] = [];
    for (let t = 0; t < 1; t += 0.005) {
      const phase = dayPhase(t);
      if (seen[seen.length - 1] !== phase) seen.push(phase);
    }
    expect(seen).toEqual(['night', 'dawn', 'sunrise', 'day', 'golden', 'dusk', 'night']);
    expect(sunUp(0.5)).toBe(true);
    expect(sunUp(0.1)).toBe(false);
    expect(isNight(0.9)).toBe(true);
    expect(isNight(0.5)).toBe(false);
  });

  it('follows the phone clock while asked to, and never saves it', () => {
    const state = newGame(SEED);
    // 21:00 local time.
    state.localClock = localDays(new Date(2026, 11, 20, 21, 0, 0));
    expect(timeOfDay(state)).toBeCloseTo(21 / 24, 4);
    expect(dayPhase(timeOfDay(state))).toBe('night');
    const loaded = deserialize(JSON.parse(JSON.stringify(serialize(state, Date.now())))) as GameState;
    expect(loaded.localClock).toBeNull();
    expect(timeOfDay(loaded)).toBeCloseTo(DAY_START);
  });
});

describe('weather', () => {
  it('starts new valleys in clear weather without changing the weather of a saved seed', () => {
    for (const start of [0, 1, 101, 4321, 0x7fffffff]) {
      const seed = fairMorningSeed(start);
      expect(weatherAt({ seed, time: 0, localClock: null })).toBe('clear');
      expect(spellWeather(seed, 1)).toBe('clear');
      expect(fairMorningSeed(seed)).toBe(seed);
    }
    const wet = Array.from({ length: 100 }, (_, i) => i).find(i => spellWeather(i, 0) === 'rain')!;
    expect(fairMorningSeed(wet)).not.toBe(wet);
    expect(spellWeather(wet, 0)).toBe('rain');
  });

  it('follows from the seed and the time alone, so a reload shows the same sky', () => {
    const state = newGame(SEED);
    state.time = 12345;
    const loaded = deserialize(JSON.parse(JSON.stringify(serialize(state, Date.now())))) as GameState;
    expect(loaded.time).toBe(state.time);
    expect(weatherAt(loaded)).toBe(weatherAt(state));
    const a = skyAt(state, emptySky());
    const b = skyAt(loaded, emptySky());
    expect(b).toEqual(a);
    // Other valleys have other weather.
    const runs = (seed: number): string => Array.from({ length: 40 }, (_, k) => spellWeather(seed, k)).join();
    expect(runs(SEED)).not.toBe(runs(SEED + 1));
  });

  it('is mostly fair, sometimes rainy, and only now and then stormy', () => {
    const count: Record<string, number> = {};
    const spells = 20000;
    for (let k = 0; k < spells; k++) {
      const kind = spellWeather(SEED, k);
      count[kind] = (count[kind] ?? 0) + 1;
    }
    const share = (kind: WeatherKind): number => (count[kind] ?? 0) / spells;
    expect(share('clear')).toBeGreaterThan(0.4);
    expect(share('clear')).toBeLessThan(0.6);
    expect(share('cloudy')).toBeGreaterThan(0.08);
    expect(share('windy')).toBeGreaterThan(0.05);
    const wet = share('drizzle') + share('rain') + share('storm');
    expect(wet).toBeGreaterThan(0.15);
    expect(wet).toBeLessThan(0.4);
    expect(share('storm')).toBeGreaterThan(0.005);
    expect(share('storm')).toBeLessThan(0.08);
    // Mist is a morning thing, never a whole spell.
    expect(share('mist')).toBe(0);
  });

  it('clouds over before it rains: no clear spell is followed straight by a storm', () => {
    for (let k = 0; k < 20000; k++) {
      if (spellWeather(SEED, k) === 'clear') expect(spellWeather(SEED, k + 1)).not.toBe('storm');
    }
  });

  it('lays mist on some mornings, and only in the morning', () => {
    let mornings = 0;
    for (let day = 0; day < 200; day++) {
      if (mistAt(SEED, day + 0.27) > 0.9) mornings++;
      for (const t of [0.05, 0.15, 0.5, 0.7, 0.9]) expect(mistAt(SEED, day + t)).toBe(0);
    }
    expect(mornings).toBeGreaterThan(40);
    expect(mornings).toBeLessThan(140);
    const state = newGame(SEED);
    let misty = 0;
    for (let time = 0; time < DAY_SECONDS * 60; time += 10) {
      state.time = time;
      if (weatherAt(state) !== 'mist') continue;
      misty++;
      const t = timeOfDay(state);
      expect(t).toBeGreaterThan(0.2);
      expect(t).toBeLessThan(MIST_UNTIL);
    }
    expect(misty).toBeGreaterThan(0);
  });

  it('blows harder in a storm than on a clear day, and turns slowly', () => {
    const calm = spellWind(SEED, findSpell(SEED, 'clear'));
    const storm = spellWind(SEED, findSpell(SEED, 'storm'));
    expect(storm).toBeGreaterThan(calm);
    const state = newGame(SEED);
    const sky = emptySky();
    let last = skyAt(state, sky).windAngle;
    for (let time = 1; time < 3000; time += 1) {
      state.time = time;
      const angle = skyAt(state, sky).windAngle;
      expect(Math.abs(angle - last)).toBeLessThan(0.05);
      last = angle;
    }
  });

  it('eases from one spell into the next instead of switching', () => {
    const k = findSpell(SEED, 'rain', 1);
    const state = newGame(SEED);
    state.time = k * WEATHER_SPELL_SECONDS + 100;
    const sky = emptySky();
    expect(skyAt(state, sky).rain).toBeCloseTo(WEATHER.rain.rain);
    let last = sky.rain;
    for (let time = (k + 1) * WEATHER_SPELL_SECONDS - 60; time < (k + 1) * WEATHER_SPELL_SECONDS + 5; time++) {
      state.time = time;
      const rain = skyAt(state, sky).rain;
      expect(Math.abs(rain - last)).toBeLessThan(0.05);
      last = rain;
    }
  });

  it('forecasts the weather the spells ahead will bring', () => {
    const state = newGame(SEED);
    state.time = 5000;
    const ahead = forecast(state, 3);
    expect(ahead.length).toBeGreaterThan(0);
    let previous = weatherAt({ ...state, time: state.time });
    for (const f of ahead) {
      expect(f.in).toBeGreaterThan(0);
      const at = state.time + f.in;
      expect(spellWeather(SEED, spellAt(at))).toBe(f.kind);
      expect(f.kind).not.toBe(previous === 'mist' ? undefined : previous);
      previous = f.kind;
    }
  });
});

describe('weather and the rules', () => {
  it('rain waters the crops: they ripen sooner than in dry weather', () => {
    const wet = findSpell(SEED, 'rain', 3);
    const dry = findSpell(SEED, 'clear', 3);
    // Cabbages, which grow at their usual pace in spring, when both spells fall.
    const rainy = fieldAt(wet * WEATHER_SPELL_SECONDS + 1, 'cabbage');
    const sunny = fieldAt(dry * WEATHER_SPELL_SECONDS + 1, 'cabbage');
    for (const v of [rainy, sunny]) expect(seasonAt(v.state)).toBe('spring');
    // Half a spell, all of it inside the one weather.
    for (const v of [rainy, sunny]) stepEconomy(v.state, 100);
    const grow = CROPS.cabbage.growTime;
    const sunnyProgress = cropProgress(sunny.state, sunny.state.byId.get(sunny.id)!);
    const rainyProgress = cropProgress(rainy.state, rainy.state.byId.get(rainy.id)!);
    expect(sunnyProgress).toBeCloseTo(100 / grow, 4);
    expect(rainyProgress).toBeCloseTo((100 * (1 + RAIN_GROWTH * WEATHER.rain.rain)) / grow, 2);
  });

  it('never moves a planting time before the start of the game, and leaves ripe crops alone', () => {
    const wet = findSpell(SEED, 'rain', 3);
    const { state, id } = fieldAt(wet * WEATHER_SPELL_SECONDS + 1, 'wheat');
    stepEconomy(state, 60);
    const field = state.byId.get(id)!;
    expect(cropProgress(state, field)).toBe(1);
    const planted = field.crop!.plantedAt;
    stepEconomy(state, 30);
    expect(field.crop!.plantedAt).toBe(planted);
    // A crop planted at the very start in the rain cannot go below zero (a save would reject it).
    // The rain must come before a pumpkin planted at the start is ripe.
    const seed = Array.from({ length: 200 }, (_, i) => i).find((i) => spellWeather(i, 4) === 'rain')!;
    const early = newGame(seed);
    early.time = 4 * WEATHER_SPELL_SECONDS + 1;
    const f = insertBuilding(early, 'field', TOWNHALL_X + 4, TOWNHALL_Y);
    f.crop = { kind: 'pumpkin', plantedAt: 0.5 };
    stepEconomy(early, 5);
    expect(f.crop.plantedAt).toBe(0);
  });

  it('rain that falls while the game is closed waters the crops the same as live play', () => {
    const wet = findSpell(SEED, 'rain', 3);
    const away = fieldAt(wet * WEATHER_SPELL_SECONDS - 60, 'cabbage');
    const live = fieldAt(wet * WEATHER_SPELL_SECONDS - 60, 'cabbage');
    fastForward(away.state, 600);
    for (let i = 0; i < 6000; i++) stepEconomy(live.state, TICK);
    const a = away.state.byId.get(away.id)!.crop!.plantedAt;
    const b = live.state.byId.get(live.id)!.crop!.plantedAt;
    expect(a).toBeLessThan(wet * WEATHER_SPELL_SECONDS - 60);
    // Catching up checks the weather every five seconds instead of every tenth: at each change of
    // weather it may count up to five seconds at the new pace, so within a couple of seconds of growth.
    expect(Math.abs(a - b)).toBeLessThan(2);
  });

  it('clear skies lift happiness while the sun is up, and only then', () => {
    const k = findSpell(SEED, 'clear', 3);
    const state = newGame(SEED);
    // The middle of the spell, then the same weather at a different hour.
    let sunnyTimes = 0;
    let darkTimes = 0;
    for (let time = k * WEATHER_SPELL_SECONDS; time < (k + 1) * WEATHER_SPELL_SECONDS; time += 5) {
      state.time = time;
      if (weatherAt(state) !== 'clear') continue;
      const lift = weatherHappiness(state);
      if (sunUp(timeOfDay(state))) {
        expect(lift).toBe(SUNNY_HAPPINESS);
        sunnyTimes++;
      } else {
        expect(lift).toBe(0);
        darkTimes++;
      }
    }
    expect(sunnyTimes + darkTimes).toBeGreaterThan(0);
    state.time = findSpell(SEED, 'rain', 3) * WEATHER_SPELL_SECONDS + 10;
    expect(weatherHappiness(state)).toBe(0);

    // A home in the sun settles a few points happier than the same home in the rain.
    const settle = (time: number): number => {
      const v = newGame(SEED);
      v.time = time;
      v.localClock = DAY_START + 0.2; // midday, whatever the game time
      const home = insertBuilding(v, 'cottage', TOWNHALL_X + 5, TOWNHALL_Y + 5);
      v.food = 0;
      stepEconomy(v, 30);
      return home.happiness;
    };
    const sunnyHome = settle(findSpell(SEED, 'clear', 3) * WEATHER_SPELL_SECONDS + 5);
    const rainyHome = settle(findSpell(SEED, 'rain', 3) * WEATHER_SPELL_SECONDS + 5);
    expect(sunnyHome - rainyHome).toBeCloseTo(SUNNY_HAPPINESS, 0);
  });

  it('villagers stay in at night and go out again by day', () => {
    const outside = (night: boolean): number => {
      const state = newGame(SEED);
      state.food = 500;
      for (let i = 0; i < 6; i++) {
        const home = insertBuilding(state, 'cottage', TOWNHALL_X - 6 + i * 2, TOWNHALL_Y + 5);
        home.happiness = 90;
      }
      insertBuilding(state, 'well', TOWNHALL_X + 5, TOWNHALL_Y - 3);
      for (let s = 0; s < 120 / TICK; s++) step(state, TICK);
      expect(state.population).toBeGreaterThan(6);
      state.localClock = night ? 0.95 : 0.5;
      let seen = 0;
      let samples = 0;
      for (let s = 0; s < 240 / TICK; s++) {
        step(state, TICK);
        if (s > 60 / TICK && s % 10 === 0) {
          samples++;
          for (const c of state.citizens) if (!c.hidden) seen++;
        }
      }
      return seen / samples / state.population;
    };
    const day = outside(false);
    const night = outside(true);
    expect(day).toBeGreaterThan(0.2);
    expect(night).toBeLessThan(day * NIGHT_OUTING_CHANCE * 3);
  });

  it('a storm does no harm: nothing is lost or damaged', () => {
    const k = findSpell(SEED, 'storm', 3);
    const { state } = fieldAt(k * WEATHER_SPELL_SECONDS + 1);
    const home = insertBuilding(state, 'cottage', TOWNHALL_X + 5, TOWNHALL_Y + 5);
    const before = state.buildings.map((b) => `${b.id}:${b.kind}`).join();
    stepEconomy(state, WEATHER_SPELL_SECONDS - 2);
    expect(state.buildings.map((b) => `${b.id}:${b.kind}`).join()).toBe(before);
    expect(state.byId.get(home.id)).toBe(home);
    expect(BUILDINGS[home.kind].housing).toBeGreaterThan(0);
  });
});
