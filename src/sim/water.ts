// Life on the water: fish rising in the ponds and the river and caught by hand
// from a jetty, a bridge, a dock or a boathouse; the fish book; swimming and
// boating on fair days; and lantern nights on the water. Where and when a fish
// shows follows from the seed and the game time alone, like the weather, so
// nothing about a fish is saved but which showings were caught.

import {
  BUILDINGS, FISH, FISH_BITE_TWILIGHT, FISH_BITE_WET, FISH_CYCLE, FISH_ORDER, FISH_PLACES_MAX, FISH_PLACES_MIN,
  FISH_REACH, FISH_STAY, RARE_FISH_TWILIGHT, RARE_FISH_WET,
  FISH_TILES, LANTERN_HAPPINESS, LANTERN_LEVEL, LANTERN_NIGHT_SHARE, MAP_H, MAP_W, BOAT_HAPPINESS, SWIM_HAPPINESS,
  WEATHER, type FishKind, type WeatherKind, type DayPhase,
} from './defs';
import {
  addXp, buildingIndex, centreOf, collectProduce, hash2, onWildLand, regionAt,
  type Building, type CollectResult, type GameState,
} from './state';
import { cheer } from './festivals';
import { catchMore, nightFishMore } from './research';
import { bySea } from './shore';
import { dayCount, dayPhase, isNight, sunUp, timeOfDay, weatherAt } from './weather';

// ---- Bodies of water and the places fish show -----------------------------------

/** One pond, the river, or a stretch of sea: water joined edge to edge. */
export interface WaterBody {
  /** Its number, in the order the map is read (row by row from the top). */
  id: number;
  /** The river, rather than a still pond. */
  river: boolean;
  /** The sea. */
  sea: boolean;
  /** Its tiles, as tile indices, in reading order. */
  tiles: Int32Array;
  /** How many places on it a fish may show at once. */
  places: number;
}

const bodiesOf = new WeakMap<Uint8Array, { rev: number; coast?: Uint8Array; bodies: WaterBody[] }>();

/**
 * The ponds and the river of a map, then its sea, if its `coast` is given.
 * Rebuilt when `rev` (state.waterRev) changes.
 */
export function waterBodies(water: Uint8Array, rev = 0, coast?: Uint8Array): WaterBody[] {
  const known = bodiesOf.get(water);
  if (known && known.rev === rev && known.coast === coast) return known.bodies;
  const isSea = (i: number): boolean => coast !== undefined && i % MAP_W >= coast[(i / MAP_W) | 0]!;
  const bodies: WaterBody[] = [];
  const seen = new Uint8Array(MAP_W * MAP_H);
  // The sea last, so that the ponds and the river keep the numbers they always had.
  for (let from = 0; from < seen.length * 2; from++) {
    const start = from % seen.length;
    const sea = from >= seen.length;
    if (seen[start] || !water[start] || isSea(start) !== sea) continue;
    const tiles: number[] = [];
    const stack = [start];
    seen[start] = 1;
    let river = false;
    while (stack.length > 0) {
      const i = stack.pop()!;
      tiles.push(i);
      const x = i % MAP_W;
      const y = (i - x) / MAP_W;
      if (regionAt(x, y) !== 'valley') river = true;
      const near = [x > 0 ? i - 1 : -1, x < MAP_W - 1 ? i + 1 : -1, y > 0 ? i - MAP_W : -1, y < MAP_H - 1 ? i + MAP_W : -1];
      for (const n of near) {
        if (n < 0 || seen[n] || !water[n] || isSea(n) !== sea) continue;
        seen[n] = 1;
        stack.push(n);
      }
    }
    tiles.sort((a, b) => a - b);
    const places = Math.max(FISH_PLACES_MIN, Math.min(FISH_PLACES_MAX, Math.round(tiles.length / FISH_TILES)));
    bodies.push({ id: bodies.length, river: river && !sea, sea, tiles: Int32Array.from(tiles), places });
  }
  bodiesOf.set(water, { rev, coast, bodies });
  return bodies;
}

/** A place on a body of water where a fish may show; numbered so it can be saved. */
const placeId = (body: number, k: number): number => body * 16 + k;

/** A fish showing in the water right now. */
export interface Fish {
  /** The place it shows at (see `placeId`) and which showing of that place it is. */
  place: number;
  showing: number;
  /** Its tile. */
  x: number;
  y: number;
  kind: FishKind;
  river: boolean;
  sea: boolean;
  /** Seconds since it rose, and seconds until it goes down again. */
  age: number;
  left: number;
}

const newFish = (): Fish => ({ place: 0, showing: 0, x: 0, y: 0, kind: 'minnow', river: false, sea: false, age: 0, left: 0 });

/** Scratch for the moment a showing began: read without making anything. */
const then = { seed: 0, time: 0, longDay: false };

/** Which kinds bite on this water, in this part of the day, in this weather; in the fish book's order. */
export function fishThatBite(river: boolean, phase: DayPhase, weather: WeatherKind, sea = false): FishKind[] {
  return FISH_ORDER.filter((kind) => bites(kind, river, phase, weather, sea));
}

function bites(kind: FishKind, river: boolean, phase: DayPhase, weather: WeatherKind, sea: boolean): boolean {
  const def = FISH[kind];
  if (def.water !== 'any' && def.water !== (sea ? 'sea' : river ? 'river' : 'pond')) return false;
  if (def.phases && !def.phases.includes(phase)) return false;
  if (def.weather && !def.weather.includes(weather)) return false;
  return true;
}

const twilight = (phase: DayPhase): boolean => phase === 'dawn' || phase === 'dusk';
const wet = (weather: WeatherKind): boolean => WEATHER[weather].rain > 0;

/**
 * How long a fish shows once it rises, in seconds: longer in wet weather and
 * at dawn and dusk, when the fish are biting (never a whole FISH_CYCLE), and
 * by `nightMore` at night, when something draws them (`nightFishMore`).
 */
export function fishStay(phase: DayPhase, weather: WeatherKind, nightMore = 0): number {
  const stay = FISH_STAY * (wet(weather) ? FISH_BITE_WET : 1) * (twilight(phase) ? FISH_BITE_TWILIGHT : 1) * (phase === 'night' ? 1 + nightMore : 1);
  return Math.min(FISH_CYCLE - 2, stay);
}

/** How often a kind is the fish against the others: rare ones turn up more in the rain and at dawn and dusk. */
function fishWeight(kind: FishKind, phase: DayPhase, weather: WeatherKind): number {
  const def = FISH[kind];
  if (!def.rare) return def.weight;
  return def.weight * (wet(weather) ? RARE_FISH_WET : 1) * (twilight(phase) ? RARE_FISH_TWILIGHT : 1);
}

/** A kind for this water and moment, picked by `roll` (0 to 1) by weight among those that bite. */
export function pickFish(river: boolean, phase: DayPhase, weather: WeatherKind, roll: number, sea = false): FishKind {
  let total = 0;
  for (let i = 0; i < FISH_ORDER.length; i++) {
    const kind = FISH_ORDER[i]!;
    if (bites(kind, river, phase, weather, sea)) total += fishWeight(kind, phase, weather);
  }
  let left = roll * total;
  for (let i = 0; i < FISH_ORDER.length; i++) {
    const kind = FISH_ORDER[i]!;
    if (!bites(kind, river, phase, weather, sea)) continue;
    left -= fishWeight(kind, phase, weather);
    if (left < 0) return kind;
  }
  // The minnow bites everywhere, always.
  return 'minnow';
}

/**
 * Fills `out` with the fish of place `k` of `body` if one shows now and has
 * not been caught. Returns false when none does. Makes nothing.
 */
function fishOf(state: GameState, body: WaterBody, k: number, out: Fish): boolean {
  const place = placeId(body.id, k);
  const seed = state.seed;
  const shift = hash2(place, 5, seed + 929) * FISH_CYCLE;
  const clock = state.time + shift;
  const showing = Math.floor(clock / FISH_CYCLE);
  const age = clock - showing * FISH_CYCLE;
  // Longest showing first, so the weather is looked up only for a place that may show a fish.
  if (age >= FISH_CYCLE - 2) return false;
  if (state.waterside.taken.get(place) === showing) return false;
  const tile = body.tiles[Math.floor(hash2(place, showing, seed + 931) * body.tiles.length)]!;
  // Never under a bridge or a jetty.
  if (state.grid[tile] !== 0) return false;
  // How long it shows and what kind it is follow the moment it rose, so it stays the same fish while it shows.
  const rose = state.time - age;
  then.seed = seed;
  then.time = rose;
  then.longDay = state.longDay;
  const phase = dayPhase(timeOfDay(then));
  const weather = weatherAt(then);
  const stay = fishStay(phase, weather, nightFishMore(state));
  if (age >= stay) return false;
  const kind = pickFish(body.river, phase, weather, hash2(place, showing, seed + 937), body.sea);
  out.place = place;
  out.showing = showing;
  out.x = tile % MAP_W;
  out.y = (tile - out.x) / MAP_W;
  out.kind = kind;
  out.river = body.river;
  out.sea = body.sea;
  out.age = age;
  out.left = stay - age;
  return true;
}

/**
 * Every fish showing now, written into `out` (which grows as needed; its
 * objects are reused, so this makes nothing once it has grown). Returns how many.
 */
export function activeFish(state: GameState, out: Fish[]): number {
  const bodies = waterBodies(state.water, state.waterRev, state.coast);
  let n = 0;
  for (let b = 0; b < bodies.length; b++) {
    const body = bodies[b]!;
    for (let k = 0; k < body.places; k++) {
      if (n >= out.length) out.push(newFish());
      if (fishOf(state, body, k, out[n]!)) n++;
    }
  }
  return n;
}

/** The fish showing at a place now, or null. */
export function fishAtPlace(state: GameState, place: number): Fish | null {
  const body = waterBodies(state.water, state.waterRev, state.coast)[Math.floor(place / 16)];
  const k = place % 16;
  if (!body || k >= body.places) return null;
  const fish = newFish();
  return fishOf(state, body, k, fish) ? fish : null;
}

/** The fish showing nearest to a point on the map, within `radius` tiles of its tile's middle, or null. */
export function fishNear(state: GameState, x: number, y: number, radius: number): Fish | null {
  const all: Fish[] = [];
  const n = activeFish(state, all);
  let best: Fish | null = null;
  let bestD = radius * radius;
  for (let i = 0; i < n; i++) {
    const f = all[i]!;
    const dx = f.x + 0.5 - x;
    const dy = f.y + 0.5 - y;
    const d = dx * dx + dy * dy;
    if (d <= bestD) {
      bestD = d;
      best = f;
    }
  }
  return best;
}

// ---- Catching -------------------------------------------------------------------

/** Somewhere on the player's land to fish from within reach of a tile, or null. */
export function fishingSpot(state: GameState, x: number, y: number): Building | null {
  let best: Building | null = null;
  let bestD = FISH_REACH * FISH_REACH;
  const list = buildingIndex(state).fishing;
  for (let i = 0; i < list.length; i++) {
    const b = list[i]!;
    if (onWildLand(state, b)) continue;
    const c = centreOf(b);
    const dx = c.x - (x + 0.5);
    const dy = c.y - (y + 0.5);
    const d = dx * dx + dy * dy;
    if (d <= bestD) {
      bestD = d;
      best = b;
    }
  }
  return best;
}

/** True when the village can fish: something to fish from, with water in reach of it. */
export function canFish(state: GameState): boolean {
  return state.buildings.some((b) => {
    if (!BUILDINGS[b.kind].fishing || onWildLand(state, b)) return false;
    const c = centreOf(b);
    return waterBodies(state.water, state.waterRev).some((body) => body.tiles.some((tile) =>
      state.grid[tile] === 0 && Math.hypot((tile % MAP_W) + 0.5 - c.x, Math.floor(tile / MAP_W) + 0.5 - c.y) <= FISH_REACH));
  });
}

export type CatchError = 'gone' | 'reach';

export interface CatchResult {
  kind: FishKind;
  food: number;
  xp: number;
  /** The first of its kind in the fish book. */
  first: boolean;
}

/** Why the fish at a place cannot be caught now, or null when it can. */
export function catchError(state: GameState, place: number): CatchError | null {
  const fish = fishAtPlace(state, place);
  if (!fish) return 'gone';
  return fishingSpot(state, fish.x, fish.y) ? null : 'reach';
}

/** Puts a fish in the fish book; true when it is the first of its kind. */
function logFish(state: GameState, kind: FishKind): boolean {
  const book = state.waterside.book;
  const first = !book[kind];
  book[kind] = (book[kind] ?? 0) + 1;
  return first;
}

/** Catches the fish showing at a place. Returns what it gave, or null if it could not be caught. */
export function catchFish(state: GameState, place: number): CatchResult | null {
  const fish = fishAtPlace(state, place);
  if (!fish || !fishingSpot(state, fish.x, fish.y)) return null;
  const def = FISH[fish.kind];
  state.waterside.taken.set(place, fish.showing);
  state.waterside.caught++;
  cheer(state, 'fish');
  const first = logFish(state, fish.kind);
  const food = Math.round(def.food * (1 + catchMore(state)));
  state.food += food;
  addXp(state, def.xp);
  return { kind: fish.kind, food, xp: def.xp, first };
}

/**
 * Collects a finished batch (see `collectProduce`). The fishers at a fishing
 * dock also bring home one fish for the fish book: whatever bites at this
 * moment on the river, or in the sea for a dock by the sea, picked by the batch.
 */
export function collectBatch(state: GameState, id: number): (CollectResult & { fish?: FishKind; first?: boolean }) | null {
  const b = state.byId.get(id);
  const started = b?.batchStart ?? 0;
  const result = collectProduce(state, id);
  if (!result || !b) return result;
  if (BUILDINGS[b.kind].fishing && BUILDINGS[b.kind].produce?.boost === 'fish') {
    const sea = bySea(state, b.x, b.y, BUILDINGS[b.kind].w, BUILDINGS[b.kind].h);
    const kind = pickFish(true, dayPhase(timeOfDay(state)), weatherAt(state), hash2(b.id, Math.floor(started), state.seed + 941), sea);
    return { ...result, fish: kind, first: logFish(state, kind) };
  }
  return result;
}

/** Kinds in the fish book. */
export function fishKindsCaught(state: GameState): number {
  let n = 0;
  for (const kind of FISH_ORDER) if (state.waterside.book[kind]) n++;
  return n;
}

// ---- Leisure: swimming, boats and lantern nights --------------------------------

interface Leisure {
  rev: number;
  /** Ids of homes in reach of a jetty to swim off, and of a boathouse. */
  swim: Set<number>;
  boat: Set<number>;
  /** The village has somewhere to float lanterns from. */
  lanterns: boolean;
}

const leisureOf = new WeakMap<GameState, Leisure>();

/** Which homes can swim or row, worked out again only when something is built or cleared. */
function leisure(state: GameState): Leisure {
  let known = leisureOf.get(state);
  if (known && known.rev === state.rev) return known;
  known = { rev: state.rev, swim: new Set(), boat: new Set(), lanterns: false };
  const idx = buildingIndex(state);
  const places = idx.leisure.filter((b) => !onWildLand(state, b));
  known.lanterns = places.length > 0;
  for (const home of idx.homes) {
    const h = centreOf(home);
    for (const p of places) {
      const def = BUILDINGS[p.kind];
      const c = centreOf(p);
      const r = def.leisureRadius ?? 0;
      if ((c.x - h.x) ** 2 + (c.y - h.y) ** 2 > r * r) continue;
      (def.leisure === 'swim' ? known.swim : known.boat).add(home.id);
    }
  }
  leisureOf.set(state, known);
  return known;
}

/** Warm enough to swim: a clear sky in the middle of the day. */
export function swimmingWeather(state: GameState): boolean {
  return weatherAt(state) === 'clear' && dayPhase(timeOfDay(state)) === 'day';
}

/** Fair enough for the boats: clear or cloudy, with the sun up. */
export function boatingWeather(state: GameState): boolean {
  const w = weatherAt(state);
  return (w === 'clear' || w === 'cloudy') && sunUp(timeOfDay(state));
}

/**
 * Nights are numbered so that a night's evening and the small hours after it
 * share a number: the night that began on day d is night d.
 */
export function lanternNightNumber(state: Pick<GameState, 'time'>): number {
  return Math.floor(dayCount(state) - 0.5);
}

/** True while lanterns float on the water: a lantern night, dry, at a village with a jetty or a boathouse. */
export function lanternNight(state: GameState): boolean {
  if (state.level < LANTERN_LEVEL || !isNight(timeOfDay(state))) return false;
  if (WEATHER[weatherAt(state)].rain > 0) return false;
  if (hash2(lanternNightNumber(state), 5, state.seed + 943) >= LANTERN_NIGHT_SHARE) return false;
  return leisure(state).lanterns;
}

/** What life on the water gives homes right now: worked out once a tick, then read per home. */
export interface WaterBonus {
  swim: number;
  boat: number;
  /** For every home. */
  lanterns: number;
  homes: Leisure;
}

export function waterBonus(state: GameState): WaterBonus {
  return {
    swim: swimmingWeather(state) ? SWIM_HAPPINESS : 0,
    boat: boatingWeather(state) ? BOAT_HAPPINESS : 0,
    lanterns: lanternNight(state) ? LANTERN_HAPPINESS : 0,
    homes: leisure(state),
  };
}

/** Points of happiness life on the water adds to a home right now. */
export function waterHappiness(state: GameState, home: Building, bonus = waterBonus(state)): number {
  return bonus.lanterns + (bonus.homes.swim.has(home.id) ? bonus.swim : 0) + (bonus.homes.boat.has(home.id) ? bonus.boat : 0);
}

/** Once a game second: counts a lantern night when one begins. */
export function stepWaterside(state: GameState): void {
  if (!lanternNight(state)) return;
  const night = lanternNightNumber(state);
  if (state.waterside.lastLanternNight === night) return;
  state.waterside.lastLanternNight = night;
  state.waterside.lanternNights++;
  state.events.push({ type: 'lanterns' });
}
