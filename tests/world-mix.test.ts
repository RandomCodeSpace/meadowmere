// What one hears of the world: by place, zoom, hour, season and weather.
import { describe, expect, it } from 'vitest';
import { BUILDINGS, DAY_SECONDS, MAP_H, SEASON_DAYS, WEATHER_BLEND_SECONDS, WEATHER_SPELL_SECONDS, type BuildingKind, type Season, type WeatherKind } from '../src/sim/defs';
import { coastAt } from '../src/sim/coast';
import { deserialize, type SaveData } from '../src/sim/save';
import { newGame, townHall, type GameState } from '../src/sim/state';
import { emptySky, seasonAt, skyAt } from '../src/sim/weather';
import { HEARTHS } from '../src/render/lamplight';
import { FULL, LAYERS, MOST, NOTHING, UNHEARD, emptyMix, hasFire, worldMix, type Happening, type Layer, type WorldMix } from '../src/world-mix';

const BUILDING_KINDS = Object.keys(BUILDINGS) as BuildingKind[];
const FILES = import.meta.glob<string>('./fixtures/before-four-resources-attentive-8h.json', { query: '?raw', import: 'default', eager: true });
const town = (): GameState => deserialize(JSON.parse(Object.values(FILES)[0]!) as SaveData)!;
const middle = (s: GameState): { x: number; z: number; span: number } => ({ x: townHall(s)!.x + 1.5, z: townHall(s)!.y + 1.5, span: 14 });
const hear = (s: GameState, view: { x: number; z: number; span: number }, happening: Happening = NOTHING): WorldMix => worldMix(s, view, happening, emptyMix());

/** Moves the clock to a moment of this kind. */
function at(s: GameState, kind: WeatherKind, from: number, to: number, season: Season = 'summer'): void {
  const sky = emptySky();
  for (let time = 0; time < SEASON_DAYS * 4 * DAY_SECONDS * 12; time += 7) {
    s.time = time;
    skyAt(s, sky);
    // Not while one weather turns into the next.
    const settled = time % WEATHER_SPELL_SECONDS < WEATHER_SPELL_SECONDS - WEATHER_BLEND_SECONDS;
    if (settled && sky.kind === kind && sky.day >= from && sky.day <= to && seasonAt(s) === season) return;
  }
  throw new Error(`no ${kind} between ${from} and ${to} in ${season}`);
}

/** Where the bay reaches furthest inland. */
function bay(s: GameState): { x: number; z: number } {
  let z = 0;
  for (let y = 0; y < MAP_H; y++) if (coastAt(s, y) < coastAt(s, z)) z = y;
  return { x: coastAt(s, z), z };
}

describe('what one hears of the world', () => {
  it('is the sea near the shore, softer from higher up, and none far inland', () => {
    const s = newGame(101);
    at(s, 'clear', 0.4, 0.6);
    const { x, z } = bay(s);
    const by = hear(s, { x: x - 2, z, span: 12 }).level.sea;
    expect(by).toBeGreaterThan(0.6);
    expect(hear(s, { x: x - 2, z, span: 34 }).level.sea).toBeLessThan(by * 0.75);
    expect(hear(s, { x: x - 9, z, span: 12 }).level.sea).toBeLessThan(by);
    expect(hear(s, { x: 14, z: 80, span: 12 }).level.sea).toBe(0);
    // From the west it lies on the right, along (1, 0, -1) of the screen.
    expect(hear(s, { x: x - 8, z, span: 12 }).seaSide).toBeGreaterThan(0.2);
  });

  it('is the wind and the rain of the weather', () => {
    const s = town();
    const view = middle(s);
    at(s, 'windy', 0.4, 0.6);
    const windy = hear(s, view);
    at(s, 'clear', 0.4, 0.6);
    const clear = hear(s, view);
    expect(windy.level.wind).toBeGreaterThan(clear.level.wind + 0.2);
    expect(clear.level.rain).toBe(0);
    // Harder up in the hills than between the houses.
    at(s, 'windy', 0.4, 0.6);
    expect(hear(s, { ...view, z: 0 }).level.wind).toBeGreaterThan(windy.level.wind);
    at(s, 'rain', 0.4, 0.6);
    const rain = hear(s, view);
    at(s, 'storm', 0.4, 0.6);
    const storm = hear(s, view);
    expect(rain.level.rain).toBeGreaterThan(0.5);
    expect(storm.downpour).toBeGreaterThan(rain.downpour);
  });

  it('is birds in the morning, crickets on a warm night, and neither in the rain', () => {
    const s = newGame(101);
    const meadow = { x: 30, z: 60, span: 12 };
    const level = (layer: Layer, kind: WeatherKind, from: number, to: number, season: Season): number => {
      at(s, kind, from, to, season);
      return hear(s, meadow).level[layer];
    };
    const morning = level('birds', 'clear', 0.24, 0.3, 'spring');
    expect(morning).toBeGreaterThan(0.5);
    expect(level('birds', 'clear', 0.5, 0.6, 'spring')).toBeLessThan(morning / 2);
    expect(level('birds', 'clear', 0.24, 0.3, 'winter')).toBeLessThan(morning / 2);
    expect(level('birds', 'clear', 0.85, 0.95, 'spring')).toBe(0);
    expect(level('birds', 'rain', 0.24, 0.3, 'spring')).toBe(0);
    expect(level('crickets', 'clear', 0.85, 0.95, 'summer')).toBeGreaterThan(0.5);
    expect(level('crickets', 'clear', 0.4, 0.6, 'summer')).toBe(0);
    expect(level('crickets', 'clear', 0.85, 0.95, 'winter')).toBe(0);
    expect(level('crickets', 'rain', 0.85, 0.95, 'summer')).toBe(0);
  });

  it('is the murmur of a town by its size and hour', () => {
    const big = town();
    const small = newGame(101);
    at(big, 'clear', 0.45, 0.6);
    at(small, 'clear', 0.45, 0.6);
    const day = hear(big, middle(big)).level.town;
    expect(day).toBeGreaterThan(0.5);
    expect(hear(small, middle(small)).level.town).toBeLessThan(day / 3);
    expect(hear(big, { x: 4, z: 4, span: 12 }).level.town).toBeLessThan(day / 2);
    at(big, 'clear', 0.9, 0.99);
    expect(hear(big, middle(big)).level.town).toBeLessThan(day / 4);
  });

  it('is never too much at once, never a hair of a sound, and moves without jumps', () => {
    // A train that comes and goes in the north-west.
    const train = (time: number): Happening => ({ strikes: 0, train: { x: -4 - 20 * Math.abs(Math.sin(time / 40)), z: 14, pace: Math.abs(Math.cos(time / 40)), calls: 0 } });
    for (const s of [town(), newGame(101)]) {
      const views = [middle(s), { ...bay(s), span: 16 }, { x: 40, z: -8, span: 20 }, { x: 48, z: 48, span: 60 }];
      for (const view of views) {
        const mix = emptyMix();
        const after = emptyMix();
        let most = 0;
        let jump = 0;
        for (let i = 0; i < 1500; i++) {
          s.time = i * 29.3;
          worldMix(s, view, train(s.time), mix);
          const levels = LAYERS.map((layer) => mix.level[layer]);
          expect(levels.filter((v) => v > 0).length).toBeLessThanOrEqual(MOST);
          expect(levels.filter((v) => v !== 0 && !(v > UNHEARD / 2 && v <= 1))).toEqual([]);
          most = Math.max(most, Math.hypot(...levels));
          // The next moment, with the same behind it; the train has a clock of its own.
          Object.assign(after.level, mix.level);
          const now = train(s.time);
          s.time += 0.25;
          worldMix(s, view, now, after);
          // One that gives way to another fades out: here only what goes on is looked at.
          jump = Math.max(jump, ...LAYERS.map((layer) => (after.level[layer] && mix.level[layer] ? Math.abs(after.level[layer] - mix.level[layer]) : 0)));
        }
        expect(most).toBeLessThanOrEqual(FULL + 1e-9);
        expect(jump).toBeLessThan(0.06);
      }
    }
  });

  it('is the fire at a door on a dry night, from close by, in the first two ages only', () => {
    const s = newGame(101);
    const hall = townHall(s)!;
    const by = { x: hall.x + 1.5, z: hall.y + 3, span: 11 };
    at(s, 'clear', 0.86, 0.95);
    const night = hear(s, by).level.fire;
    expect(night).toBeGreaterThan(0.5);
    expect(hear(s, { ...by, x: by.x + 14 }).level.fire).toBe(0);
    expect(hear(s, { ...by, span: 40 }).level.fire).toBeLessThan(night / 2);
    at(s, 'rain', 0.86, 0.95);
    expect(hear(s, by).level.fire).toBeLessThan(night * 0.8);
    at(s, 'clear', 0.45, 0.6);
    expect(hear(s, by).level.fire).toBeLessThan(night / 3);
    // Where one is seen, one is heard.
    const seen = new Set(Object.keys(HEARTHS).map((key) => key.replace(/_a(\d).*/, '_$1').replace(/_1$/, '')));
    expect(new Set(BUILDING_KINDS.filter(hasFire))).toEqual(seen);
  });

  it('is the train while it moves, further than anything in the village, from its side', () => {
    const s = town();
    at(s, 'clear', 0.45, 0.6);
    const go = (pace: number): Happening => ({ strikes: 0, train: { x: -3, z: 14, pace, calls: 2 } });
    const halt = { x: 2, z: 14, span: 14 };
    expect(hear(s, halt, go(1)).level.train).toBeGreaterThan(0.6);
    expect(hear(s, halt, go(1)).calls).toBe(2);
    expect(hear(s, halt, go(0)).level.train).toBe(0);
    expect(hear(s, halt).level.train).toBe(0);
    const off = hear(s, { x: 26, z: 20, span: 14 }, go(1));
    expect(off.level.train).toBeGreaterThan(0.1);
    expect(off.level.train).toBeLessThan(0.7);
    // In the middle of the town, faintly.
    const home = hear(s, middle(s), { strikes: 0, train: { x: -10, z: 52.6, pace: 0.6, calls: 0 } }).level;
    expect(home.train).toBeGreaterThan(0);
    expect(home.train).toBeLessThan(home.town / 4);
    expect(off.trainSide).toBeLessThan(0);
    expect(hear(s, { x: 80, z: 80, span: 14 }, go(1)).level.train).toBe(0);
  });

  it('keeps to the three loudest, one fewer in a storm, and does not swap two that are nearly equal', () => {
    const s = town();
    at(s, 'storm', 0.45, 0.6);
    const loud = (mix: WorldMix): Layer[] => LAYERS.filter((layer) => mix.level[layer] > 0);
    expect(loud(hear(s, { ...bay(s), span: 16 })).length).toBeLessThanOrEqual(MOST - 1);
    // Along the shore and back, a step at a time: what is heard changes a few times, not at every step.
    at(s, 'clear', 0.3, 0.33, 'spring');
    const mix = emptyMix();
    let changes = 0, last = '';
    for (let i = 0; i < 400; i++) {
      worldMix(s, { x: bay(s).x - 4 + 0.15 * Math.sin(i * 2.4), z: bay(s).z, span: 16 }, NOTHING, mix);
      const now = loud(mix).join();
      if (now !== last) changes++;
      last = now;
    }
    expect(changes).toBeLessThanOrEqual(2);
  });

  it('knows no sea in a village without one', () => {
    const s = newGame(101);
    s.headlands = -1;
    const mix = hear(s, { x: 90, z: 43, span: 14 });
    expect(Number.isFinite(mix.seaSide)).toBe(true);
    expect(Number.isFinite(mix.level.sea)).toBe(true);
  });
});
