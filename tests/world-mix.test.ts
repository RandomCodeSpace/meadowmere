// What one hears of the world: by place, zoom, hour, season and weather.
import { describe, expect, it } from 'vitest';
import { DAY_SECONDS, MAP_H, SEASON_DAYS, WEATHER_BLEND_SECONDS, WEATHER_SPELL_SECONDS, type Season, type WeatherKind } from '../src/sim/defs';
import { coastAt } from '../src/sim/coast';
import { deserialize, type SaveData } from '../src/sim/save';
import { newGame, townHall, type GameState } from '../src/sim/state';
import { emptySky, seasonAt, skyAt } from '../src/sim/weather';
import { FULL, LAYERS, UNHEARD, emptyMix, worldMix, type Layer, type WorldMix } from '../src/world-mix';

const FILES = import.meta.glob<string>('./fixtures/before-four-resources-attentive-8h.json', { query: '?raw', import: 'default', eager: true });
const town = (): GameState => deserialize(JSON.parse(Object.values(FILES)[0]!) as SaveData)!;
const middle = (s: GameState): { x: number; z: number; span: number } => ({ x: townHall(s)!.x + 1.5, z: townHall(s)!.y + 1.5, span: 14 });
const hear = (s: GameState, view: { x: number; z: number; span: number }): WorldMix => worldMix(s, view, 0, emptyMix());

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
    for (const s of [town(), newGame(101)]) {
      const views = [middle(s), { ...bay(s), span: 16 }, { x: 40, z: -8, span: 20 }, { x: 48, z: 48, span: 60 }];
      for (const view of views) {
        const mix = emptyMix();
        const after = emptyMix();
        let most = 0;
        let jump = 0;
        for (let i = 0; i < 1500; i++) {
          s.time = i * 29.3;
          worldMix(s, view, 0, mix);
          const levels = LAYERS.map((layer) => mix.level[layer]);
          expect(levels.filter((v) => v !== 0 && !(v > UNHEARD / 2 && v <= 1))).toEqual([]);
          most = Math.max(most, Math.hypot(...levels));
          s.time += 0.25;
          worldMix(s, view, 0, after);
          jump = Math.max(jump, ...LAYERS.map((layer) => Math.abs(after.level[layer] - mix.level[layer])));
        }
        expect(most).toBeLessThanOrEqual(FULL + 1e-9);
        expect(jump).toBeLessThan(0.06);
      }
    }
  });

  it('knows no sea in a village without one', () => {
    const s = newGame(101);
    s.headlands = -1;
    const mix = hear(s, { x: 90, z: 43, span: 14 });
    expect(Number.isFinite(mix.seaSide)).toBe(true);
    expect(Number.isFinite(mix.level.sea)).toBe(true);
  });
});
