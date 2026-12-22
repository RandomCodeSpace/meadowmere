// What the sky does to the sea and the mountains, for the picture: fog off the
// sea, how far the snow has come down the peaks, and the wind. Like the weather
// they follow from the seed and the clock alone: nothing here is saved, and no
// rule depends on it. Cheap enough to read every frame; nothing is made.

import { DAY_PHASES, MIST_UNTIL, SEA_BANK, SEA_BANK_SHARE } from './defs';
import { hash2, type GameState } from './state';
import { dayCount, emptySky, mistyMorning, seasonAt, skyAt, windAngle, yearPosition } from './weather';

type Clock = Pick<GameState, 'seed' | 'time' | 'localClock'> & Partial<Pick<GameState, 'longDay'>>;

const smooth = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const DAWN = DAY_PHASES.find((p) => p.phase === 'dawn')!.from;
/** How long before the valley's mist the sea's fog begins, and how long after it the last of it goes, in days. */
const BEFORE = 0.05;
const AFTER = 0.04;

const sky = emptySky();

/**
 * How thick the fog over the sea is, from 0 to 1. It rises at sea before dawn
 * on a misty morning, comes ashore with the valley's mist (`Sky.mist`), and is
 * the last to go. On other calm days a thin bank may pass off the shore. Wind,
 * rain and snow clear it.
 */
export function seaFog(state: Clock): number {
  const days = dayCount(state);
  const day = Math.floor(days);
  const t = days - day;
  let fog = 0;
  if (mistyMorning(state.seed, day, seasonAt(state))) {
    fog = smooth((t - (DAWN - BEFORE)) / 0.05) * (1 - smooth((t - (MIST_UNTIL + AFTER - 0.06)) / 0.06));
  }
  if (hash2(day, 9, state.seed + 967) < SEA_BANK_SHARE) {
    const middle = 0.5 + 0.35 * hash2(day, 10, state.seed + 967);
    fog = Math.max(fog, SEA_BANK * smooth(1 - Math.abs(t - middle) / 0.07));
  }
  if (fog === 0) return 0;
  skyAt(state, sky);
  return fog * sky.still;
}

/**
 * How far down the mountains the snow lies, from 0 (bare rock) to 1 (down to
 * the valley). Never quite 0: the peaks are white all year. Lowest at the end
 * of winter's middle, highest up in late summer; it moves by the hour of play,
 * not by the minute, and a little from day to day.
 */
export function snowLine(state: Clock): number {
  // 0 in the middle of summer, 1 in the middle of winter.
  const cold = (1 + Math.cos((yearPosition(state) - 3.55) * (Math.PI / 2))) / 2;
  const days = dayCount(state) / 2;
  const i = Math.floor(days);
  const a = hash2(i, 11, state.seed + 967);
  const drift = a + (hash2(i + 1, 11, state.seed + 967) - a) * smooth(days - i);
  return 0.1 + 0.76 * cold ** 1.4 + 0.1 * drift;
}

export interface Wind {
  /** How hard it blows, from 0 (calm) to 1. */
  strength: number;
  /** Where it blows to, as an angle on the map: 0 along +x (out to sea), a quarter turn along +y (south). */
  angle: number;
}

/** The wind now, written into `out`. The same as `skyAt` gives. */
export function windAt(state: Clock, out: Wind): Wind {
  skyAt(state, sky);
  out.strength = sky.wind;
  out.angle = windAngle(state.seed, state.time);
  return out;
}
