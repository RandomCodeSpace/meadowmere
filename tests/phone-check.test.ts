// The phone check: the arithmetic, the plan, the word it comes to and the report (src/phone-check.ts).

import { describe, expect, it } from 'vitest';
import { circle, FrameLog, judge, LEAD_IN, measure, overall, PARTS, PhoneCheck, report, slowed, type About, type PartName, type PartNumbers } from '../src/phone-check';
import { serialize } from '../src/sim/save';
import { step } from '../src/sim/sim';
import { newGame, type GameState } from '../src/sim/state';
import { TICK } from '../src/sim/defs';
import { BENCH_SEED, buildBenchmarkVillage } from '../tools/perf/village';

const part = (name: PartName, fps: number, low = fps, longest = 1000 / low): PartNumbers => ({ name, frames: 100, fps, low, longest, draws: 200, triangles: 300_400 });
const all = (fps: number, low = fps, longest = 1000 / low): PartNumbers[] => PARTS.map((p) => part(p.name, fps, low, longest));

const ABOUT: About = {
  version: '2026.12.23', screen: { width: 844, height: 390, ratio: 3 }, drawn: { width: 2532, height: 1170 }, held: 'upright', installed: true,
  settings: { sharpness: 'full', shadows: true, weather: true, saveBattery: false, sound: true, worldSounds: false, speed: 1 },
  village: { age: 'Electric City (age 5 of 7)', level: 31, buildings: 412, people: 188, crowd: 0, sky: 'Winter, Snow, night' },
};

describe('the arithmetic', () => {
  it('takes the mean over the time, not over the frames', () => {
    // One second: 50 frames of 10 ms and 10 of 50 ms.
    const ms = [...Array<number>(50).fill(10), ...Array<number>(10).fill(50)];
    const m = measure(ms);
    expect(m.frames).toBe(60);
    expect(m.fps).toBeCloseTo(60);
    expect(m.longest).toBe(50);
    // The slowest 5% are 3 frames of 50 ms.
    expect(m.low).toBeCloseTo(20);
  });

  it('counts at least one frame as the slowest, and nothing without frames', () => {
    expect(measure([20, 10]).low).toBeCloseTo(50);
    expect(measure([])).toEqual({ frames: 0, fps: 0, low: 0, longest: 0 });
  });

  it('keeps the parts apart, with the most draws and triangles of each', () => {
    const log = new FrameLog();
    log.add(500, 999, 999);
    log.begin('normal');
    log.add(10, 5, 100);
    log.add(10, 7, 90);
    log.begin('close');
    log.add(20, 3, 50);
    const [normal, close] = log.numbers();
    expect(normal).toMatchObject({ name: 'normal', frames: 2, longest: 10, draws: 7, triangles: 100 });
    expect(normal!.fps).toBeCloseTo(100);
    expect(close).toMatchObject({ name: 'close', frames: 1, longest: 20, draws: 3, triangles: 50 });
    expect(overall([normal!, close!])).toBeCloseTo(75);
    expect(overall([])).toBe(0);
  });

  it('compares the same view at the beginning and in the end', () => {
    expect(slowed([part('normal', 60), part('map', 20), part('again', 45)])).toBeCloseTo(0.25);
    expect(slowed([part('normal', 60)])).toBe(0);
  });
});

describe('the plan', () => {
  it('looks at every part for its time, one after the other, and then is over', () => {
    const check = new PhoneCheck(newGame(7));
    const seconds = PARTS.reduce((sum, p) => sum + p.seconds, 0);
    expect(check.left).toBe(Math.ceil(LEAD_IN + seconds));
    const seen: [string, number][] = [];
    let at = 0;
    for (let over = false; !over; at += 0.01) {
      const begins = check.frame(10, 1, 1);
      if (begins) seen.push([begins, at]);
      over = begins === 'over';
      expect(at).toBeLessThan(200);
    }
    expect(seen.map(([name]) => name)).toEqual([...PARTS.map((p) => p.name), 'over']);
    seen.slice(1).forEach(([, when], i) => expect(when - seen[i]![1]).toBeCloseTo(PARTS[i]!.seconds, 1));
    expect(check.left).toBe(0);
    for (const p of check.log.numbers()) expect(p.fps).toBeCloseTo(100, 0);
  });

  it('has room for every frame of a phone with 120 a second', () => {
    const check = new PhoneCheck(newGame(7));
    let frames = 0;
    while (check.frame(1000 / 120, 1, 1) !== 'over') frames++;
    expect(check.log.numbers().reduce((sum, p) => sum + p.frames, 0)).toBeGreaterThan(frames - LEAD_IN * 120 - 2);
    expect(check.log.numbers().at(-1)!.frames).toBeGreaterThan(1700);
  });

  it('goes the same way round at the end as at the beginning', () => {
    const [first, last] = [PARTS[0]!, PARTS.at(-1)!];
    expect([first.name, last.name, last.seconds]).toEqual(['normal', 'again', first.seconds]);
    const at = { x: 0, z: 0 };
    circle(48, 40, 10, 0, at);
    expect(at).toEqual({ x: 48, z: 44 });
    circle(48, 40, 10, 0.5, at);
    expect(at.x).toBeCloseTo(48);
    expect(at.z).toBeCloseTo(36);
  });

  it('plays on a copy: the village is not touched, and the copy goes on as the village would', () => {
    const village = buildBenchmarkVillage(BENCH_SEED);
    const before = JSON.stringify(serialize(village, 1));
    const { village: copy } = new PhoneCheck(structuredClone(village));
    const minute = (state: GameState): string => {
      for (let t = 0; t < 600; t++) step(state, TICK);
      return JSON.stringify(serialize(state, 1));
    };
    const after = minute(copy);
    expect(after).not.toBe(before);
    expect(JSON.stringify(serialize(village, 1))).toBe(before);
    expect(minute(village)).toBe(after);
  });
});

describe('the word', () => {
  it('is Smooth, Some hitches or Slow, and the worst part counts', () => {
    expect(judge(all(60, 57)).word).toBe('Smooth');
    expect(judge(all(118, 80)).word).toBe('Smooth');
    expect(judge(all(60, 30)).word).toBe('Some hitches');
    expect(judge(all(60, 57, 300)).word).toBe('Some hitches');
    expect(judge([...all(60), part('high', 25)]).word).toBe('Slow');
    expect(judge([]).word).toBe('Slow');
  });

  it('asks about Low Power Mode when every part stays at 30', () => {
    expect(judge(all(30, 28))).toMatchObject({ word: 'Held at 30', text: expect.stringContaining('Low Power Mode') });
    expect(judge(all(30, 15)).word).toBe('Slow');
    expect(judge([...all(30, 28), part('map', 60)]).word).toBe('Slow');
  });

  it('says when the end was slower than the beginning', () => {
    const tired = all(60).map((p) => (p.name === 'again' ? part('again', 50) : p));
    expect(judge(tired).text).toContain('slower towards the end');
    expect(judge(all(60)).text).not.toContain('slower');
  });
});

describe('the report', () => {
  it('has everything in a few short lines', () => {
    const parts = [part('normal', 60, 55), part('close', 59, 50), part('high', 48, 30, 71), part('map', 57, 41), part('again', 54, 45)];
    expect(report(parts, ABOUT)).toBe([
      'Meadowmere phone check: Some hitches',
      'Version 2026.12.23, on the Home Screen, held upright',
      'Screen 844×390 at 3x, drawn 2532×1170',
      'Settings: sharpness full, shadows on, weather on, Save battery off, sound on, world sounds off, speed 1×',
      'Village: Electric City (age 5 of 7), level 31, 412 buildings, 188 people, Winter, Snow, night',
      'Normal view: 60 frames a second, slowest 5% 55, longest 18 ms, 200 draws, 300k triangles',
      'Close: 59 frames a second, slowest 5% 50, longest 20 ms, 200 draws, 300k triangles',
      'From high up: 48 frames a second, slowest 5% 30, longest 71 ms, 200 draws, 300k triangles',
      'Map: 57 frames a second, slowest 5% 41, longest 24 ms, 200 draws, 300k triangles',
      'Normal again: 54 frames a second, slowest 5% 45, longest 22 ms, 200 draws, 300k triangles',
      'Heat: the same view had 60 at first and 54 in the end (−10%)',
      'Longest frame: 71 ms, From high up',
    ].join('\n'));
  });

  it('names the crowd of the crowd test, and a part without frames', () => {
    const text = report([part('normal', 60), { ...part('close', 0), frames: 0 }], { ...ABOUT, installed: false, village: { ...ABOUT.village, crowd: 500 } });
    expect(text).toContain('188 people and 500 of the crowd test');
    expect(text).toContain('in the browser');
    expect(text).toContain('Close: nothing measured');
    expect(text).not.toContain('Heat');
  });
});
