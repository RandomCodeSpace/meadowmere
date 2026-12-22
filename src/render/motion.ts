// How each moving part of a building moves by itself, by the name the art gives it (`<model>__<part>`).

/** `wind` turns with the wind, `river` with the current, `turn` steadily; `ride` goes up and down and rests at either end; the rest go to and fro. */
export type Way = 'wind' | 'river' | 'turn' | 'flap' | 'circle' | 'rock' | 'sway' | 'slide' | 'hover' | 'ride';
export interface Motion {
  way: Way;
  /** Radians a second for `turn`; how quick a to and fro is; for `ride` how many ways a second. */
  speed: number;
  /** How far: radians, or tiles along the axis for `slide`, `hover` and `ride`. */
  reach: number;
  /** Where a `ride` begins, along the axis from where the art has the part. */
  from: number;
}

const m = (way: Way, speed = 1, reach = 0, from = 0): Motion => ({ way, speed, reach, from });
const MOTIONS: Readonly<Record<string, Motion>> = {
  sails: m('wind'), rotor: m('wind', 1.5), wheel: m('river'), paddle: m('turn', 2.2),
  flag: m('flap', 1, 0.21), banner: m('flap', 1, 0.07), banner_left: m('flap', 1, 0.07), banner_right: m('flap', 1, 0.07), rack: m('flap', 1, 0.21),
  bees: m('circle'), boat: m('rock'),
  saw: m('turn', 2.6), flywheel: m('turn', 1.8), treadwheel: m('turn', 0.5), bucketwheel: m('turn', 0.6), winder: m('turn', 0.9),
  roller: m('turn', 1.2), gear: m('turn', 0.5), rings: m('turn', 0.5), gems: m('turn', 0.4), atom: m('turn', 0.8),
  dish: m('sway', 0.25, 0.7), telescope: m('sway', 0.2, 0.45), crane: m('sway', 0.45, 0.4), shovel: m('sway', 0.55, 0.45), arm: m('sway', 0.8, 0.45),
  bell: m('sway', 1.8, 0.28), load: m('sway', 1.1, 0.09), hoist: m('sway', 0.9, 0.12), ladle: m('sway', 0.6, 0.16), crank: m('sway', 1.3, 0.3),
  hammer: m('slide', 2.2, 0.09), lift: m('slide', 0.7, 0.16), shuttle: m('slide', 1.6, 0.1), printer: m('slide', 0.8, 0.14),
  drone: m('hover', 1.1, 0.05),
  // The festivals (art/build_festivals.py).
  kites: m('sway', 0.5, 0.3), chimes: m('sway', 0.9, 0.1), blossoms: m('turn', 0.3), rays: m('turn', 0.25), fluke: m('sway', 0.7, 0.16), fireflies: m('turn', 0.35),
  crown: m('turn', 0.25), gaze: m('sway', 0.35, 0.5), stars: m('turn', 0.35), lanterns: m('turn', 0.2), scarf: m('flap', 1, 0.2),
  // Of the Great Works: the crown of the Tower of Light, and the cabin of the Sky Lift, up its whole stem.
  lamps: m('turn', 0.12), cabin: m('ride', 0.055, 21.4, -2.4),
};

/** How far along a `ride` is, 0 to 1, after so many ways: up, a rest, down, a rest. */
export function rideAt(ways: number): number {
  const round = ways % 2;
  const t = Math.min(1, Math.max(0, (round < 1 ? round : 2 - round) * 1.3 - 0.15));
  return t * t * (3 - 2 * t);
}

/** The motion of a part, or null for one that only moves when touched (a door). */
export function motionOf(key: string): Motion | null {
  return MOTIONS[key.slice(key.indexOf('__') + 2)] ?? null;
}

export const movesByItself = (key: string): boolean => key.includes('__') && motionOf(key) !== null;
