// What one hears of the world from where the camera is: how loud the sea, the
// wind, the rain, the birds, the crickets, the town, a fire at a door and the train
// are, by the place on the map, the zoom, the hour, the season and the weather. Pure numbers, no audio
// (src/world-sounds.ts makes the sounds), so tests/world-mix.test.ts can check them.
// Asked a few times a second; reads the village, never changes it.

import { BASE_KIND, BUILDINGS, LEVEL_OF, SEASON_ORDER, type BuildingKind, type Season } from './sim/defs';
import { coastAt } from './sim/coast';
import { buildingIndex, type Building, type GameState } from './sim/state';
import { emptySky, skyAt } from './sim/weather';

export const LAYERS = ['sea', 'wind', 'rain', 'birds', 'crickets', 'town', 'fire', 'train'] as const;
export type Layer = (typeof LAYERS)[number];

/** The train of the Steam Town: its engine, how fast it goes (0 stands, 1 its full pace), and how often it has whistled. */
export interface Train { x: number; z: number; pace: number; calls: number }

/** What only the picture knows, because no rule needs it. */
export interface Happening {
  /** Flashes of lightning since the game began. */
  strikes: number;
  /** Null while there is none, or it is far away. */
  train: Train | null;
}

export const NOTHING: Happening = { strikes: 0, train: null };

export interface WorldMix {
  /** How loud each is, from 0 (not heard: no sound is made at all) to 1. */
  level: Record<Layer, number>;
  /** Where the sea, the fire and the train lie on the screen, from -1 (left) to 1. */
  seaSide: number;
  fireSide: number;
  trainSide: number;
  /** How fast the train goes, and its whistles so far: one is heard for each. */
  pace: number;
  calls: number;
  /** How hard the wind blows and it rains, 0 to 1: they sound different, not only louder. */
  gale: number;
  downpour: number;
  /** How close the ear is to the ground: 1 by the houses, less from high up. */
  near: number;
  /** Flashes of lightning seen so far: thunder follows each one. */
  strikes: number;
}

export const emptyMix = (): WorldMix => ({
  level: { sea: 0, wind: 0, rain: 0, birds: 0, crickets: 0, town: 0, fire: 0, train: 0 },
  seaSide: 0, fireSide: 0, trainSide: 0, pace: 0, calls: 0, gale: 0, downpour: 0, near: 1, strikes: 0,
});

/** What is quieter than this is not worth making. */
export const UNHEARD = 0.03;
/**
 * All layers together never get louder than one and a half of them at their full level: where much
 * goes on at once, each gives way. So the world stays below a tap whatever the sky does.
 */
export const FULL = 1.5;
/**
 * Never more layers than this at once, a roll of thunder counted as one: the softest give way. An ear follows no more, and
 * with the taps it keeps to the voices of src/audio.ts.
 */
export const MOST = 3;
/** One that is heard gives way only to one this much louder, or two that are nearly equal would take turns. */
const STAYS = 1.35;
/** The train comes seldom, the wind is always there: it keeps its place against what is up to this much louder. */
const SELDOM = 2;

/** How loud the birds and the crickets are through the day: [time of day, level], in between a straight line. */
const BIRD_HOURS: readonly (readonly [number, number])[] = [[0.19, 0], [0.24, 1], [0.34, 0.85], [0.48, 0.3], [0.64, 0.25], [0.7, 0.45], [0.77, 0]];
const CRICKET_HOURS: readonly (readonly [number, number])[] = [[0, 0.8], [0.17, 0.6], [0.22, 0], [0.74, 0], [0.82, 1], [1, 0.8]];
const TOWN_HOURS: readonly (readonly [number, number])[] = [[0, 0.06], [0.2, 0.06], [0.3, 0.7], [0.45, 1], [0.68, 1], [0.8, 0.6], [0.92, 0.15], [1, 0.06]];
const FIRE_HOURS: readonly (readonly [number, number])[] = [[0, 0.85], [0.2, 0.7], [0.28, 0.15], [0.66, 0.15], [0.78, 0.9], [0.86, 1], [1, 0.85]];
const BIRD_SEASONS: Record<Season, number> = { spring: 1, summer: 0.8, autumn: 0.5, winter: 0.2 };
const CRICKET_SEASONS: Record<Season, number> = { spring: 0.45, summer: 1, autumn: 0.5, winter: 0 };
/** So many villagers at home and at work around the ear make the full murmur of a town. */
const CROWD = 120;

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

function along(curve: readonly (readonly [number, number])[], t: number): number {
  if (t <= curve[0]![0]) return curve[0]![1];
  for (let i = 1; i < curve.length; i++) {
    const [to, b] = curve[i]!;
    if (t > to) continue;
    const [from, a] = curve[i - 1]!;
    return a + ((b - a) * (t - from)) / (to - from);
  }
  return curve[curve.length - 1]![1];
}

/** Two seasons meet over their last tenth, so that no day begins with a jump. */
function seasonal(table: Record<Season, number>, year: number): number {
  const i = Math.floor(year);
  const a = table[SEASON_ORDER[i & 3]!];
  return a + (table[SEASON_ORDER[(i + 1) & 3]!] - a) * smooth((year - i - 0.9) / 0.1);
}

/** Homes and the hall have a fire at the door in the first two ages (HEARTHS in src/render/lamplight.ts). */
const OLD_AGES = 2;
export const hasFire = (kind: BuildingKind): boolean => (BASE_KIND[kind] === 'cottage' || BASE_KIND[kind] === 'townhall') && LEVEL_OF[kind] <= OLD_AGES;
/** The train is heard this much further than what stands in the village: its halt is some 50 tiles west of the hall, and faintly one hears it there too. */
const TRAIN_CARRIES = 60;

const shore = { distance: Infinity, side: 0 };

/** The nearest sea to a place: how many tiles away (0 out on it), and on which side of the screen. */
function nearestSea(state: GameState, x: number, z: number, reach: number): typeof shore {
  shore.distance = Infinity;
  shore.side = 0;
  for (let y = Math.ceil(z - reach); y <= z + reach; y += 2) {
    const dx = Math.max(0, coastAt(state, y) - x);
    const dz = dx === 0 && Math.abs(y - z) <= 1 ? 0 : y - z;
    const d = Math.hypot(dx, dz);
    if (d >= shore.distance) continue;
    shore.distance = d;
    shore.side = sideOf(dx, dz);
  }
  return shore;
}

const sky = emptySky();
const before = emptyMix().level;

/** Where on the screen something lies that is (dx, dz) away: across it runs along (1, 0, -1), see src/render/view.ts. */
const sideOf = (dx: number, dz: number): number => (dx - dz) / Math.SQRT2 / (Math.hypot(dx, dz) + 4);

/** What is heard from `view`, written into `out`; what `out` held is what was heard until now. */
export function worldMix(state: GameState, view: { x: number; z: number; span: number }, happening: Happening, out: WorldMix): WorldMix {
  skyAt(state, sky);
  const { level } = out;
  for (const layer of LAYERS) before[layer] = level[layer];
  const near = 1 / (1 + Math.max(0, view.span - 14) / 30);
  // From higher up one hears further, and each thing less.
  const reach = 9 + view.span * 0.45;

  const index = buildingIndex(state);
  let crowd = 0;
  for (const b of index.player) {
    const people = b.residents + (BUILDINGS[b.kind].jobs ?? 0);
    if (people === 0) continue;
    const dx = b.x - view.x;
    const dz = b.y - view.z;
    const f = 1 + (dx * dx + dz * dz) / (reach * reach);
    crowd += people / (f * f);
  }
  const built = clamp01(Math.log2(1 + crowd) / Math.log2(1 + CROWD));
  const sea = nearestSea(state, view.x, view.z, reach + 6);
  const bySea = smooth(1 - sea.distance / (reach + 6));
  // Up in the hills of the north, and past the map's edge, nothing breaks the wind.
  const open = smooth((14 - view.z) / 16);
  const calm = 1 - smooth((sky.wind - 0.35) / 0.5);
  const dry = clamp01(1 - 2.2 * sky.rain - 1.2 * sky.snow);

  level.sea = near * bySea * (0.85 + 0.15 * sky.wind);
  level.wind = smooth((sky.wind - 0.1) / 0.8) * (1 - 0.35 * built + 0.25 * open) * (0.6 + 0.4 * near);
  level.rain = Math.sqrt(sky.rain) * (0.45 + 0.55 * near);
  level.birds = near * along(BIRD_HOURS, sky.day) * seasonal(BIRD_SEASONS, sky.year) * dry * (0.35 + 0.65 * calm) * (1 - 0.5 * built) * (1 - 0.6 * bySea);
  level.crickets = near * along(CRICKET_HOURS, sky.day) * seasonal(CRICKET_SEASONS, sky.year) * dry * calm * (1 - 0.5 * built) * (1 - 0.6 * bySea);
  level.town = near * built * along(TOWN_HOURS, sky.day) * (1 - 0.6 * sky.rain - 0.3 * sky.snow);

  // A fire is a small sound: only from close by. The hall is not among the player's buildings: a village begins with it.
  let fire = Infinity;
  const burns = (b: Building | undefined): void => {
    if (!b || !hasFire(b.kind)) return;
    const dx = b.x + BUILDINGS[b.kind].w / 2 - view.x, dz = b.y + BUILDINGS[b.kind].h / 2 - view.z;
    const d = Math.hypot(dx, dz);
    if (d < fire) { fire = d; out.fireSide = sideOf(dx, dz); }
  };
  burns(index.hall);
  index.homes.forEach(burns);
  level.fire = near * near * smooth(1 - fire / (4 + view.span * 0.5)) * along(FIRE_HOURS, sky.day) * (1 - 0.7 * sky.rain);
  const { train } = happening;
  level.train = 0;
  if (train) {
    const dx = train.x - view.x, dz = train.z - view.z;
    level.train = near * smooth(1 - Math.hypot(dx, dz) / (reach + TRAIN_CARRIES)) * Math.sqrt(train.pace);
    out.trainSide = sideOf(dx, dz);
    out.pace = train.pace;
    out.calls = train.calls;
  }

  let heard = 0;
  for (const layer of LAYERS) {
    const v = clamp01(level[layer]);
    level[layer] = v < UNHEARD ? 0 : v;
    if (level[layer] > 0) heard++;
  }
  // In a storm one place is kept for the thunder.
  for (const places = sky.storm > 0 ? MOST - 1 : MOST; heard > places; heard--) {
    let least: Layer = 'sea', worth = Infinity;
    for (const layer of LAYERS) {
      const v = level[layer] * (before[layer] > 0 ? STAYS : 1) * (layer === 'train' ? SELDOM : 1);
      if (v > 0 && v < worth) { worth = v; least = layer; }
    }
    level[least] = 0;
  }
  let power = 0;
  for (const layer of LAYERS) power += level[layer] ** 2;
  const give = Math.min(1, FULL / Math.sqrt(power || 1));
  for (const layer of LAYERS) level[layer] *= give;

  out.seaSide = sea.distance === Infinity ? 0 : sea.side;
  out.gale = sky.wind;
  out.downpour = sky.rain;
  out.near = near;
  out.strikes = happening.strikes;
  return out;
}
