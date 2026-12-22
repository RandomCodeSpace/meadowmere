import { describe, expect, it } from 'vitest';
import { DAY_SECONDS, HEAVY_SPELLS, SEASON_DAYS, WEATHER, type WeatherKind } from '../src/sim/defs';
import { seaFog, snowLine, windAt } from '../src/sim/vista';
import { emptySky, fairMorningSeed, skyAt, spellWeather, timeOfDay, weatherAt } from '../src/sim/weather';

const at = (seed: number, time: number) => ({ seed, time, localClock: null });
const KINDS = Object.keys(WEATHER) as WeatherKind[];
const SEEDS = Array.from({ length: 40 }, (_, i) => fairMorningSeed(i * 1234567));
const YEAR = DAY_SECONDS * SEASON_DAYS * 4;

describe('the plan of the weather', () => {
  it('shows a player every kind within about two hours of play, from whenever they start', () => {
    let all = 0;
    let windows = 0;
    for (const seed of SEEDS) {
      for (let from = 0; from < YEAR; from += 1800) {
        const seen = new Set<WeatherKind>();
        for (let t = from; t < from + 7200; t += 30) seen.add(weatherAt(at(seed, t)));
        expect(seen.size, `seed ${seed} from ${from}`).toBeGreaterThanOrEqual(KINDS.length - 3);
        if (seen.size === KINDS.length) all++;
        windows++;
      }
    }
    expect(all / windows).toBeGreaterThan(0.75);
  });

  it('never keeps the view poor for more than twenty minutes', () => {
    const sky = emptySky();
    for (const seed of SEEDS) {
      let poor = 0;
      for (let t = 0; t < YEAR; t += 15) {
        skyAt(at(seed, t), sky);
        const now = sky.mist > 0.3 || sky.snow > 0.3 || sky.storm > 0.3 || sky.rain > 0.5;
        poor = now ? poor + 15 : 0;
        expect(poor).toBeLessThanOrEqual(20 * 60);
      }
      let run = 0;
      for (let k = 0; k < 300; k++) {
        run = ['rain', 'storm', 'snow'].includes(spellWeather(seed, k)) ? run + 1 : 0;
        expect(run).toBeLessThanOrEqual(HEAVY_SPELLS);
      }
    }
  });

  it('answers the same whatever was asked before', () => {
    const forward = Array.from({ length: 60 }, (_, k) => spellWeather(9, k));
    for (let k = 59; k >= 0; k--) {
      spellWeather(10, k + 3);
      spellWeather(9, k + 8, 'winter');
      expect(spellWeather(9, k)).toBe(forward[k]);
    }
  });
});

describe('fog, snow on the peaks and the wind', () => {
  it('brings fog from the sea, mostly in the morning, before the valley has any, and none in wind or rain', () => {
    const sky = emptySky();
    let morning = 0;
    let all = 0;
    for (const seed of SEEDS) {
      let last = seaFog(at(seed, 0));
      for (let t = 0; t < YEAR; t += 10) {
        const state = at(seed, t);
        const fog = seaFog(state);
        expect(fog).toBeGreaterThanOrEqual(0);
        expect(fog).toBeLessThanOrEqual(1);
        expect(Math.abs(fog - last)).toBeLessThan(0.55);
        last = fog;
        skyAt(state, sky);
        expect(fog).toBeGreaterThanOrEqual(sky.mist - 1e-9);
        if (sky.rain > 0.5 || sky.snow > 0.5 || sky.storm > 0.5) expect(fog).toBe(0);
        const day = timeOfDay(state);
        all += fog;
        if (day > 0.14 && day < 0.42) morning += fog;
      }
    }
    expect(all).toBeGreaterThan(0);
    expect(morning / all).toBeGreaterThan(0.8);
  });

  it('moves the snow line slowly, lowest in winter, and never bares the peaks', () => {
    for (const seed of SEEDS) {
      const line = (days: number): number => snowLine(at(seed, days * DAY_SECONDS));
      for (let d = 0; d < SEASON_DAYS * 8; d += 0.05) {
        expect(line(d)).toBeGreaterThanOrEqual(0.1);
        expect(line(d)).toBeLessThanOrEqual(1);
        expect(Math.abs(line(d + 0.05) - line(d))).toBeLessThan(0.03);
      }
      const summer = line(SEASON_DAYS * 1.5);
      expect(summer).toBeLessThan(0.25);
      expect(line(SEASON_DAYS * 3.5)).toBeGreaterThan(0.75);
    }
  });

  it('blows as the sky says, hard on a windy day', () => {
    const wind = { strength: 0, angle: 0 };
    let k = 0;
    while (spellWeather(5, k) !== 'windy') k++;
    const state = at(5, k * 270 + 100);
    expect(windAt(state, wind)).toBe(wind);
    const sky = skyAt(state, emptySky());
    expect([wind.strength, wind.angle]).toEqual([sky.wind, sky.windAngle]);
    expect(wind.strength).toBeGreaterThan(0.6);
    expect(sky.mist).toBe(0);
  });
});
