// The simulation step: economy, happiness, population, and villagers.

import {
  ALLOWANCE_BELOW, ALLOWANCE_RATE, BEAUTY_TARGET, BUILDINGS, EAT_SECONDS, HUNGRY_HAPPINESS,
  LEAVE_HAPPINESS, LEAVE_SECONDS, MOVE_IN_HAPPINESS, NEED_ORDER, NEED_WEIGHTS, RAIN_GROWTH,
  STORES, SUNNY_HAPPINESS, TAX_RATE, VALUE, WEATHER,
} from './defs';
import { VISITABLE, removeCitizenOf, spawnCitizen, stepCitizens } from './citizens';
import { populationCap } from './eras';
import { festivity, stepFestivals } from './festivals';
import { stepSeeds } from './seeds';
import { stepThanks } from './thanks';
import { stepShips } from './ships';
import { stepHands } from './hands';
import { stepImproveAll } from './improve';
import { checkQuests } from './quests';
import { stepWorks } from './greatworks';
import { stepLandmarks } from './landmarks';
import { gladness, stepRequests } from './requests';
import { comfortMore, fishEachSeason, happyMore, payMore, reachMore, stepResearch } from './research';
import { stepTrade } from './trade';
import {
  besides, buildingAt, buildingIndex, stepConstruction, refreshBonuses, refreshCapacity, type Building, type GameState, type Needs,
} from './state';
import { momentAt, tendGrowth } from './seasons';
import { sunUp, timeOfDay, weatherAt } from './weather';
import { stepWaterside, waterBonus, waterHappiness } from './water';

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Happiness (0–100) a home settles at when its needs stay as they are. */
export function happinessTarget(needs: Needs): number {
  let total = 0;
  for (const need of NEED_ORDER) total += NEED_WEIGHTS[need] * needs[need];
  // Hunger drags everything else down with it.
  return total * (HUNGRY_HAPPINESS + (1 - HUNGRY_HAPPINESS) * needs.food);
}

/** True when the centres of two buildings are at most `radius` tiles apart. */
export function within(a: Building, b: Building, radius: number): boolean {
  const da = BUILDINGS[a.kind];
  const db = BUILDINGS[b.kind];
  const dx = a.x + da.w / 2 - (b.x + db.w / 2);
  const dy = a.y + da.h / 2 - (b.y + db.h / 2);
  return dx * dx + dy * dy <= radius * radius;
}

/** Refreshes everything that depends only on which buildings exist. */
export function recompute(state: GameState): void {
  if (state.derivedRev === state.rev) return;
  state.derivedRev = state.rev;

  refreshCapacity(state);
  const idx = buildingIndex(state);

  const homes = idx.homes;
  const wells = idx.wells;
  const markets = idx.markets;
  const pretty = idx.pretty;

  let population = 0;
  let rent = 0;
  for (let i = 0; i < homes.length; i++) {
    const { residents, kind } = homes[i]!;
    population += residents;
    rent += residents * (BUILDINGS[kind].rent ?? 0);
  }

  const places: number[] = [];
  for (let i = 0; i < state.buildings.length; i++) {
    const b = state.buildings[i]!;
    if (VISITABLE.has(b.kind)) places.push(b.id);
  }

  state.population = population;
  state.rent = population > 0 ? rent / population : 0;
  state.places = places;
  state.producers = idx.producers;
  refreshBonuses(state);

  if (homes.length === 0) return;

  // Bounding box of all homes' centres: skip distant wild trees that cannot reach any home.
  let hMinX = Infinity;
  let hMaxX = -Infinity;
  let hMinY = Infinity;
  let hMaxY = -Infinity;
  for (let i = 0; i < homes.length; i++) {
    const h = homes[i]!;
    const hd = BUILDINGS[h.kind];
    const cx = h.x + hd.w / 2;
    const cy = h.y + hd.h / 2;
    if (cx < hMinX) hMinX = cx;
    if (cx > hMaxX) hMaxX = cx;
    if (cy < hMinY) hMinY = cy;
    if (cy > hMaxY) hMaxY = cy;
  }

  // What each nearby pretty thing gives, kept in exact `state.buildings` order.
  const nearPretty: Building[] = [];
  const nearWorth: number[] = [];
  const nearRadius: number[] = [];
  for (let i = 0; i < pretty.length; i++) {
    const p = pretty[i]!;
    const def = BUILDINGS[p.kind];
    const r = def.beautyRadius! + reachMore(state, p.kind);
    const pcx = p.x + def.w / 2;
    const pcy = p.y + def.h / 2;
    if (pcx + r < hMinX || pcx - r > hMaxX || pcy + r < hMinY || pcy - r > hMaxY) continue;
    const comfort = def.beauty! + (def.pathBeauty && besides(state, 'road', p.x, p.y, def.w, def.h) ? def.pathBeauty : 0);
    nearPretty.push(p);
    nearWorth.push(comfort * (1 + comfortMore(state, p.kind)));
    nearRadius.push(r);
  }

  for (let hi = 0; hi < homes.length; hi++) {
    const home = homes[hi]!;
    home.needs.water = wells.some((w) => within(home, w, BUILDINGS[w.kind].waterRadius! + reachMore(state, w.kind))) ? 1 : 0;
    home.needs.market = markets.some((m) => within(home, m, BUILDINGS[m.kind].marketRadius! + reachMore(state, m.kind))) ? 1 : 0;
    let beauty = doorstep(state, home);
    let night = 0;
    let rain = 0;
    for (let i = 0; i < nearPretty.length; i++) {
      const p = nearPretty[i]!;
      if (!within(home, p, nearRadius[i]!)) continue;
      const def = BUILDINGS[p.kind];
      beauty += nearWorth[i]!;
      night += def.light ?? 0;
      rain += def.shelter ?? 0;
    }
    home.comfort = beauty;
    home.comfortNight = night;
    home.comfortRain = rain;
    home.needs.beauty = clamp01(beauty / BEAUTY_TARGET);
  }
}

/**
 * Comfort a home gets from the way to its door: the best path or arch (see
 * `BuildingDef.doorstep`) touching one of its sides, counted once.
 */
export function doorstep(state: GameState, home: Building): number {
  const def = BUILDINGS[home.kind];
  let best = 0;
  const test = (x: number, y: number): void => {
    const b = buildingAt(state, x, y);
    const value = b ? BUILDINGS[b.kind].doorstep ?? 0 : 0;
    if (value > best) best = value;
  };
  for (let d = 0; d < def.w; d++) {
    test(home.x + d, home.y - 1);
    test(home.x + d, home.y + def.h);
  }
  for (let d = 0; d < def.h; d++) {
    test(home.x - 1, home.y + d);
    test(home.x + def.w, home.y + d);
  }
  return best;
}

/**
 * The comfort need of a home right now: its comfort at any hour, with its
 * lights after dark and its shelter in the rain.
 */
export function comfortNow(home: Building, night: boolean, rain: boolean): number {
  return clamp01((home.comfort + (night ? home.comfortNight : 0) + (rain ? home.comfortRain : 0)) / BEAUTY_TARGET);
}

/** How well fed the village is, from 0 to 1. The same for every home. */
function foodNeed(state: GameState): number {
  const pop = state.population;
  return pop === 0 ? (state.food > 0 ? 1 : 0) : clamp01(state.food / (pop * 3));
}

/** Share of villagers who have work, from 0 to 1. The same for every home. */
function jobsNeed(state: GameState): number {
  return state.population === 0 ? 1 : clamp01(state.jobs / state.population);
}

/**
 * Fills in what a save does not store: every home's food and work needs and
 * the village's overall happiness, from the homes' saved happiness. Without
 * this a loaded village would show 50% and empty bars until its first tick.
 */
export function settleNeeds(state: GameState): void {
  recompute(state);
  const food = foodNeed(state);
  const jobs = jobsNeed(state);
  const night = !sunUp(timeOfDay(state));
  const rain = WEATHER[weatherAt(state)].rain > 0;
  let weighted = 0;
  let potential = 0;
  const homeList = buildingIndex(state).homes;
  const homes = homeList.length;
  for (let i = 0; i < homes; i++) {
    const b = homeList[i]!;
    b.needs.food = food;
    b.needs.jobs = jobs;
    b.needs.beauty = comfortNow(b, night, rain);
    potential += b.happiness;
    weighted += b.happiness * b.residents;
  }
  state.happiness = state.population > 0 ? weighted / state.population : homes > 0 ? potential / homes : 50;
}

/** Points of happiness the weather adds to every home right now: some for clear skies while the sun is up. */
export function weatherHappiness(state: GameState): number {
  return weatherAt(state) === 'clear' && sunUp(timeOfDay(state)) ? SUNNY_HAPPINESS : 0;
}

/**
 * Weather and season growth speed multiplier for crops right now (1 = normal).
 * Combine any weather/season boosts here so crop speed has one owner.
 */
export function weatherGrowthRate(rain: number): number {
  return 1 + RAIN_GROWTH * rain;
}

export { cropGrowthRate } from './seasons';

/** Runs once per game second: needs, happiness, people moving in and out, goals. */
function needsTick(state: GameState): void {
  const moment = momentAt(state);
  const rain = WEATHER[moment.weather].rain;
  stepResearch(state);
  stepLandmarks(state, fishEachSeason(state));
  stepWorks(state);
  stepHands(state, rain);
  const food = foodNeed(state);
  const jobs = jobsNeed(state);
  // The season, the weather and the hour speed up or slow down what grows (see seasons.ts).
  tendGrowth(state, moment);
  const sunny = weatherHappiness(state);
  stepWaterside(state);
  const water = waterBonus(state);
  const night = !sunUp(timeOfDay(state));
  const glad = happyMore(state, night) + gladness(state) + festivity(state);

  let weighted = 0;
  let potential = 0;
  let rent = 0;
  // No more move in than the era houses: raise the town hall to grow past it.
  const cap = populationCap(state.era);
  const homeList = buildingIndex(state).homes;
  const homes = homeList.length;

  for (let i = 0; i < homes; i++) {
    const b = homeList[i]!;
    const capacity = BUILDINGS[b.kind].housing!;
    b.needs.food = food;
    b.needs.jobs = jobs;
    b.needs.beauty = comfortNow(b, night, rain > 0);
    const target = Math.min(100, happinessTarget(b.needs) + glad + sunny + waterHappiness(state, b, water));
    b.happiness += Math.max(-4, Math.min(4, target - b.happiness));

    if (b.residents < capacity && b.happiness >= MOVE_IN_HAPPINESS && state.population < cap) {
      // Happier homes fill faster: from 14 s per villager down to 5 s.
      const wait = 14 - 9 * clamp01((b.happiness - MOVE_IN_HAPPINESS) / (100 - MOVE_IN_HAPPINESS));
      if (++b.moveTimer >= wait) {
        b.moveTimer = 0;
        b.residents++;
        state.population++;
        spawnCitizen(state, b);
        state.events.push({ type: 'movein', building: b.id });
      }
    } else {
      b.moveTimer = 0;
    }

    if (b.residents > 0 && b.happiness < LEAVE_HAPPINESS) {
      if (++b.leaveTimer >= LEAVE_SECONDS) {
        b.leaveTimer = 0;
        b.residents--;
        state.population--;
        removeCitizenOf(state, b.id);
        state.events.push({ type: 'leave', building: b.id });
      }
    } else {
      b.leaveTimer = 0;
    }

    potential += b.happiness;
    weighted += b.happiness * b.residents;
    rent += b.residents * (BUILDINGS[b.kind].rent ?? 0);
  }

  state.happiness = state.population > 0 ? weighted / state.population : homes > 0 ? potential / homes : 50;
  state.rent = state.population > 0 ? rent / state.population : 0;
  stepImproveAll(state);
  stepTrade(state);
  stepRequests(state);
  stepShips(state);
  stepFestivals(state);
  checkQuests(state);
  stepThanks(state);
  stepSeeds(state);
}

/**
 * Coins the homes pay each second. Villagers pay only as far as they are fed,
 * more when happy, and more in a home of a better level, so a village left alone earns until its food runs out.
 */
export function taxesPerSecond(state: GameState): number {
  return state.population * TAX_RATE * foodNeed(state) * (0.4 + (0.8 * state.happiness) / 100) * (1 + state.taxBonus + payMore(state, 'taxes')) * (1 + state.rent);
}

/** What the village has in coins and in store, in coins. */
export function wealth(state: GameState): number {
  let sum = state.coins;
  for (const what of STORES) sum += state[what] * VALUE[what];
  return sum;
}

/** Everything except villagers walking around. Safe to call with a large `dt`. */
export function stepEconomy(state: GameState, dt: number): void {
  const previousTime = state.time;
  state.time += dt;
  stepConstruction(state, previousTime);
  recompute(state);

  const pop = state.population;
  if (pop > 0) {
    state.food = Math.max(0, state.food - (pop * dt) / EAT_SECONDS);
    state.coinFrac += taxesPerSecond(state) * dt;
    if (state.coinFrac >= 1) {
      const whole = Math.floor(state.coinFrac);
      state.coins += whole;
      state.coinFrac -= whole;
    }
  }
  if (wealth(state) < ALLOWANCE_BELOW) {
    state.coinFrac += ALLOWANCE_RATE * dt;
    if (state.coinFrac >= 1) {
      const whole = Math.floor(state.coinFrac);
      state.coins += whole;
      state.coinFrac -= whole;
    }
  }

  state.needsTimer += dt;
  while (state.needsTimer >= 1) {
    state.needsTimer -= 1;
    needsTick(state);
  }
}

export function step(state: GameState, dt: number): void {
  stepEconomy(state, dt);
  stepCitizens(state, dt);
}
