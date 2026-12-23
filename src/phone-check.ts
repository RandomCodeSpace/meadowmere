// The phone check behind the five taps on the version (Settings, Looks): a
// flight over the player's own village, how fast it was drawn, and a short
// report to copy. Only the plan, the arithmetic and the words, no DOM;
// main.ts flies and draws it, src/ui/phonecheck.ts shows the result.

import type { GameState } from './sim/state';

export type PartName = 'normal' | 'close' | 'high' | 'map' | 'again';

/**
 * What is looked at, and for how many seconds. The last is the first once more, the same way over the same houses: only
 * that, before and after a minute of work, says what the heat does to the phone.
 */
export const PARTS: readonly { name: PartName; words: string; seconds: number }[] = [
  { name: 'normal', words: 'Normal view', seconds: 15 },
  { name: 'close', words: 'Close', seconds: 15 },
  { name: 'high', words: 'From high up', seconds: 15 },
  { name: 'map', words: 'Map', seconds: 15 },
  { name: 'again', words: 'Normal again', seconds: 15 },
];
/** Before the first of them, not measured: the camera gets there, and what was still loading is done. */
export const LEAD_IN = 1.5;
/** The camera gets to each part in so many seconds (they count), and then goes round the town in a circle. */
const ARRIVE = 1;
/** Seconds for the whole circle, and how wide it is for each tile across the screen: the same pace for the eye at any zoom. */
const ROUND = 14;
const WIDE = 0.4;
/** Room for so many frames: all parts at 120 a second, and some to spare. */
const MOST_FRAMES = 12_000;
/** The share of the frames that counts as the slowest. */
const SLOWEST = 0.05;

export interface PartNumbers {
  name: PartName;
  frames: number;
  /** Frames a second: on the whole, and over the slowest 5% of them. */
  fps: number;
  low: number;
  /** Milliseconds. */
  longest: number;
  /** The most of each in one frame. */
  draws: number;
  triangles: number;
}

/** Frames a second on the whole and over the slowest 5%, and the longest frame. `ms`: how long each took. All 0 without frames. */
export function measure(ms: ArrayLike<number>): Pick<PartNumbers, 'frames' | 'fps' | 'low' | 'longest'> {
  const sorted = Array.from(ms).sort((a, b) => b - a);
  const frames = sorted.length;
  if (!frames) return { frames, fps: 0, low: 0, longest: 0 };
  const slow = sorted.slice(0, Math.ceil(frames * SLOWEST));
  const rate = (list: readonly number[]): number => (1000 * list.length) / Math.max(1e-3, list.reduce((sum, v) => sum + v, 0));
  return { frames, fps: rate(sorted), low: rate(slow), longest: sorted[0]! };
}

/** The frames as they come. Writing one down allocates nothing: the check must not slow down what it measures. */
export class FrameLog {
  private ms = new Float32Array(MOST_FRAMES);
  private count = 0;
  private parts: { name: PartName; from: number; draws: number; triangles: number }[] = [];

  begin(name: PartName): void {
    this.parts.push({ name, from: this.count, draws: 0, triangles: 0 });
  }

  add(ms: number, draws: number, triangles: number): void {
    const part = this.parts[this.parts.length - 1];
    if (!part || this.count === MOST_FRAMES) return;
    this.ms[this.count++] = ms;
    if (draws > part.draws) part.draws = draws;
    if (triangles > part.triangles) part.triangles = triangles;
  }

  numbers(): PartNumbers[] {
    return this.parts.map(({ name, from, draws, triangles }, i) => ({
      name, draws, triangles, ...measure(this.ms.subarray(from, this.parts[i + 1]?.from ?? this.count)),
    }));
  }
}

/** A check while it runs. It plays on a copy of the village: the village itself stands still meanwhile. */
export class PhoneCheck {
  readonly log = new FrameLog();
  /** The part that runs, -1 before the first. */
  private at = -1;
  private gone = 0;

  /** `pace`: shorter parts, for automated checks. */
  constructor(readonly village: GameState, private pace = 1) {}

  private length(at: number): number {
    return at < 0 ? LEAD_IN : PARTS[at]!.seconds * this.pace;
  }

  /** One more frame, which took `ms`. Says which part begins with it, or that it is all over. */
  frame(ms: number, draws: number, triangles: number): PartName | 'over' | null {
    this.log.add(ms, draws, triangles);
    this.gone += ms / 1000;
    if (this.gone < this.length(this.at)) return null;
    this.gone = 0;
    const next = PARTS[++this.at];
    if (!next) return 'over';
    this.log.begin(next.name);
    return next.name;
  }

  /** Whole seconds until it is over. */
  get left(): number {
    let left = -this.gone;
    for (let i = this.at; i < PARTS.length; i++) left += this.length(i);
    return Math.max(0, Math.ceil(left));
  }

  /** How far round the circle the camera is, 0 to 1 for each time round. */
  get round(): number {
    return Math.max(0, this.gone - ARRIVE) / ROUND;
  }
}

/** Where the camera looks on its way round the point (x, z), `round` of the circle on, with `span` tiles across the screen. */
export function circle(x: number, z: number, span: number, round: number, out: { x: number; z: number }): void {
  const angle = round * 2 * Math.PI;
  out.x = x + Math.sin(angle) * span * WIDE;
  out.z = z + Math.cos(angle) * span * WIDE;
}

/** How much slower the same view was in the end, in parts of 1 (0.1: a tenth slower; below 0: faster). */
export function slowed(parts: readonly PartNumbers[]): number {
  const first = parts.find((p) => p.name === 'normal')?.fps ?? 0;
  const last = parts.find((p) => p.name === 'again')?.fps ?? 0;
  return first && last ? 1 - last / first : 0;
}

/** A phone in Low Power Mode draws 30 frames a second and no more, near and far alike: that says nothing about the village. */
const HELD = { from: 27, to: 31, low: 24 };
/** From here on nobody sees a hitch, and below that everybody does (frames a second; milliseconds for one frame). */
const SMOOTH = { fps: 55, low: 40, longest: 120 };
const SLOW = { fps: 35 };
/** From here on it is worth a word that the end was slower than the beginning. */
const TIRED = 0.1;

export interface Verdict { word: 'Smooth' | 'Some hitches' | 'Slow' | 'Held at 30'; text: string }

/** Frames a second over all parts together. */
export function overall(parts: readonly PartNumbers[]): number {
  let [frames, seconds] = [0, 0];
  for (const p of parts) {
    if (!p.frames) continue;
    frames += p.frames;
    seconds += p.frames / p.fps;
  }
  return seconds ? frames / seconds : 0;
}

/** What it comes to, for the player. The worst part counts. */
export function judge(parts: readonly PartNumbers[]): Verdict {
  const seen = parts.filter((p) => p.frames > 0);
  if (!seen.length) return { word: 'Slow', text: 'Nothing could be measured.' };
  const end = slowed(parts) >= TIRED ? ' It got slower towards the end.' : '';
  if (seen.every((p) => p.fps >= HELD.from && p.fps <= HELD.to && p.low >= HELD.low)) {
    return { word: 'Held at 30', text: 'It stayed at 30 pictures a second all the time. Is Low Power Mode on?' };
  }
  if (seen.every((p) => p.fps >= SMOOTH.fps && p.low >= SMOOTH.low && p.longest <= SMOOTH.longest)) return { word: 'Smooth', text: `Your village runs well on this phone.${end}` };
  if (seen.some((p) => p.fps < SLOW.fps)) return { word: 'Slow', text: `Your village is hard work for this phone.${end}` };
  return { word: 'Some hitches', text: `It runs well most of the time.${end}` };
}

/** What stands in the report beside the numbers. Nothing here says who or where the player is. */
export interface About {
  version: string;
  /** CSS pixels, and device pixels for each. */
  screen: { width: number; height: number; ratio: number };
  /** Pixels that are drawn. */
  drawn: { width: number; height: number };
  held: 'upright' | 'sideways';
  installed: boolean;
  settings: { sharpness: string; shadows: boolean; weather: boolean; saveBattery: boolean; sound: boolean; worldSounds: boolean; speed: number };
  /** `crowd`: the walkers of the crowd test. */
  village: { age: string; level: number; buildings: number; people: number; crowd: number; sky: string };
}

const onOff = (on: boolean): string => (on ? 'on' : 'off');
const whole = (n: number): string => String(Math.round(n));

/** The text behind "Copy report". */
export function report(parts: readonly PartNumbers[], { version, screen, drawn, held, installed, settings: s, village: v }: About): string {
  const words = (name: PartName): string => PARTS.find((p) => p.name === name)!.words;
  const worst = parts.reduce<PartNumbers | null>((a, b) => (a && a.longest >= b.longest ? a : b), null);
  const [first, last] = [parts.find((p) => p.name === 'normal'), parts.find((p) => p.name === 'again')];
  const heat = slowed(parts);
  return [
    `Meadowmere phone check: ${judge(parts).word}`,
    `Version ${version}, ${installed ? 'on the Home Screen' : 'in the browser'}, held ${held}`,
    `Screen ${screen.width}×${screen.height} at ${Number(screen.ratio.toFixed(2))}x, drawn ${drawn.width}×${drawn.height}`,
    `Settings: sharpness ${s.sharpness}, shadows ${onOff(s.shadows)}, weather ${onOff(s.weather)}, Save battery ${onOff(s.saveBattery)}, `
      + `sound ${onOff(s.sound)}, world sounds ${onOff(s.worldSounds)}, speed ${s.speed}×`,
    `Village: ${v.age}, level ${v.level}, ${v.buildings} buildings, ${v.people} people${v.crowd ? ` and ${v.crowd} of the crowd test` : ''}, ${v.sky}`,
    ...parts.map((p) => (p.frames ? `${words(p.name)}: ${whole(p.fps)} frames a second, slowest 5% ${whole(p.low)}, longest ${whole(p.longest)} ms, `
      + `${p.draws} draws, ${whole(p.triangles / 1000)}k triangles` : `${words(p.name)}: nothing measured`)),
    ...(first?.frames && last?.frames ? [`Heat: the same view had ${whole(first.fps)} at first and ${whole(last.fps)} in the end (${heat > 0 ? '−' : '+'}${whole(Math.abs(heat) * 100)}%)`] : []),
    ...(worst?.frames ? [`Longest frame: ${whole(worst.longest)} ms, ${words(worst.name)}`] : []),
  ].join('\n');
}
