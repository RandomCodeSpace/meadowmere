// The hand that teaches the stroke, and the finger that does it: how the hand moves (src/ui/slide.ts), and that a quick finger misses no field (src/input/way.ts).

import { describe, expect, it } from 'vitest';
import { onTheWay } from '../src/input/way';
import { SLIDES, arrowAt, lookAt, type Look } from '../src/ui/slide';

const fresh = (): Look => ({ done: 0, along: 0, down: 0, seen: 0, trail: 0, over: false });
/** A whole showing, looked at 60 times a second. */
function showing(fields: number, still = false): (Look & { t: number })[] {
  const all: (Look & { t: number })[] = [];
  for (let t = 0; t < 60; t += 1 / 60) {
    const look = { ...lookAt(t, fields, still, fresh()), t };
    all.push(look);
    if (look.over) break;
  }
  return all;
}

describe('the hand over the fields', () => {
  it('presses down first, slides to the end and lifts there, twice', () => {
    const all = showing(4);
    expect(all.at(-1)!.over).toBe(true);
    for (const look of all) {
      // It moves only while it is down: never through the air over the fields.
      if (look.along > 0 && look.along < 1) expect(look.down).toBe(1);
      for (const v of [look.along, look.down, look.seen, look.trail]) expect(v >= 0 && v <= 1).toBe(true);
    }
    const starts = all.filter((l, i) => l.along > 0 && (i === 0 || all[i - 1]!.along === 0)).length;
    const ends = all.filter((l, i) => l.along === 1 && all[i - 1]!.along < 1).length;
    expect([starts, ends]).toEqual([SLIDES, SLIDES]);
    expect(all.at(-2)!.done).toBe(SLIDES);
  });

  it('goes slowly, a little longer over a long row, and jumps back only while nothing of it shows', () => {
    const [three, five] = [showing(3), showing(5)];
    const seconds = (all: Look[]): number => all.filter((l) => l.along > 0 && l.along < 1).length / 60 / SLIDES;
    expect(seconds(three)).toBeGreaterThan(1.3);
    expect(seconds(five)).toBeGreaterThan(seconds(three));
    expect(five.at(-1)!.t).toBeLessThan(10);
    three.forEach((l, i) => {
      if (i && l.along < three[i - 1]!.along) expect(three[i - 1]!.seen).toBeLessThan(0.1);
    });
  });

  it('stands still for a player who asks for less motion, and long enough to be read', () => {
    const all = showing(3, true);
    expect(all.at(-1)!.t).toBeGreaterThan(4);
    for (const l of all) expect([l.along, l.down, l.seen, l.trail]).toEqual([0, 1, 1, 1]);
    const [side, tip, other] = arrowAt([10, 10, 50, 10, 90, 10], 0, 0).split(' ').map((p) => p.split(',').map(Number)) as [number[], number[], number[]];
    expect(tip).toEqual([90, 10]);
    expect(side[0]).toBeLessThan(90);
    expect(side[0]).toBeCloseTo(other[0]!);
    expect(side[1]! + other[1]!).toBeCloseTo(20);
  });
});

it('a quick finger leaves out nothing on its way', () => {
  const seen: [number, number][] = [];
  onTheWay({ gx: 1, gy: 1 }, { gx: 9, gy: 1 }, 0.8, (gx, gy) => seen.push([gx, gy]));
  // Four fields of two tiles between two points of the finger: each is met.
  expect(new Set(seen.map(([x]) => Math.floor(x / 2)))).toEqual(new Set([0, 1, 2, 3, 4]));
  expect(seen.at(-1)).toEqual([9, 1]);
  const none: number[] = [];
  onTheWay({ gx: 3, gy: 3 }, { gx: 3, gy: 3 }, 0.8, (gx) => none.push(gx));
  expect(none).toEqual([3]);
});
