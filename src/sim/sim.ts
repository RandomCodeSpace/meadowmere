// The simulation step: economy, happiness, population, and villagers.

import {
  ALLOWANCE_BELOW, ALLOWANCE_RATE, BEAUTY_TARGET, BUILDINGS, EAT_SECONDS, HUNGRY_HAPPINESS, IRRIGATION_GROWTH,
  LARDER_LOW_SECONDS, LEAVE_HAPPINESS, MAX_OFFLINE_SECONDS, MOVE_IN_HAPPINESS, NEED_ORDER, NEED_WEIGHTS, RAIN_GROWTH,
  SUNNY_HAPPINESS, TAX_RATE, WEATHER, CROPS,
} from './defs';
import { VISITABLE, digCanalsOffline, removeCitizenOf, spawnCitizen, stepCitizens } from './citizens';
import { populationCap } from './eras';
import { checkQuests } from './quests';
import { caravanHere, stepTrade } from './trade';
import {
  besides, buildingAt, cropStage, isIrrigated, produceReady, stepConstruction, refreshCapacity, villagersBringIn, type Building, type GameState, type Needs,
} from './state';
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
  let population = 0;
  const homes: Building[] = [];
  const wells: Building[] = [];
  const markets: Building[] = [];
  const pretty: Building[] = [];
  const places: number[] = [];

  for (const b of state.buildings) {
    const def = BUILDINGS[b.kind];
    population += b.residents;
    if (def.housing) homes.push(b);
    if (def.waterRadius) wells.push(b);
    if (def.marketRadius) markets.push(b);
    if (def.beauty) pretty.push(b);
    if (VISITABLE.has(b.kind)) places.push(b.id);
  }

  state.population = population;
  state.places = places;

  // What each pretty thing gives: its comfort, more beside a path (a birch along the way).
  const worth: number[] = [];
  for (const p of pretty) {
    const def = BUILDINGS[p.kind];
    worth.push(def.beauty! + (def.pathBeauty && besides(state, 'road', p.x, p.y, def.w, def.h) ? def.pathBeauty : 0));
  }
  for (const home of homes) {
    home.needs.water = wells.some((w) => within(home, w, BUILDINGS[w.kind].waterRadius!)) ? 1 : 0;
    home.needs.market = markets.some((m) => within(home, m, BUILDINGS[m.kind].marketRadius!)) ? 1 : 0;
    let beauty = doorstep(state, home);
    let night = 0;
    let rain = 0;
    for (let i = 0; i < pretty.length; i++) {
      const p = pretty[i]!;
      const def = BUILDINGS[p.kind];
      if (!within(home, p, def.beautyRadius!)) continue;
      beauty += worth[i]!;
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
  let homes = 0;
  for (const b of state.buildings) {
    if (!BUILDINGS[b.kind].housing) continue;
    b.needs.food = food;
    b.needs.jobs = jobs;
    b.needs.beauty = comfortNow(b, night, rain);
    homes++;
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

/** Total growth speed multiplier for a field right now (weather/season × irrigation). */
export function cropGrowthRate(state: GameState, b: Building, rain = WEATHER[weatherAt(state)].rain): number {
  const irrigated = b.kind === 'field' && isIrrigated(state, b.x, b.y);
  return weatherGrowthRate(rain) * (irrigated ? 1 + IRRIGATION_GROWTH : 1);
}

/**
 * Rain and irrigation speed up growing crops: each growing crop is moved
 * further along for each second of game time (its planting time shifts back,
 * so a save needs nothing new).
 */
function boostCrops(state: GameState, rain: number): void {
  const weather = weatherGrowthRate(rain);
  for (const b of state.buildings) {
    const crop = b.crop;
    if (!crop || state.time - crop.plantedAt >= CROPS[crop.kind].growTime) continue;
    const rate = weather * (isIrrigated(state, b.x, b.y) ? 1 + IRRIGATION_GROWTH : 1);
    if (rate > 1) crop.plantedAt = Math.max(0, crop.plantedAt - (rate - 1));
  }
}

/** Runs once per game second: needs, happiness, people moving in and out, goals. */
function needsTick(state: GameState): void {
  // Running low, villagers bring in a ripe harvest themselves.
  if (state.population > 0 && state.food < (state.population * LARDER_LOW_SECONDS) / EAT_SECONDS && villagersBringIn(state)) {
    state.tended++;
  }
  const food = foodNeed(state);
  const jobs = jobsNeed(state);
  const rain = WEATHER[weatherAt(state)].rain;
  boostCrops(state, rain);
  const sunny = weatherHappiness(state);
  stepWaterside(state);
  const water = waterBonus(state);
  const night = !sunUp(timeOfDay(state));

  let weighted = 0;
  let potential = 0;
  let homes = 0;
  // No more move in than the era houses: raise the town hall to grow past it.
  const cap = populationCap(state.era);

  for (const b of state.buildings) {
    const capacity = BUILDINGS[b.kind].housing;
    if (!capacity) continue;
    b.needs.food = food;
    b.needs.jobs = jobs;
    b.needs.beauty = comfortNow(b, night, rain > 0);
    const target = Math.min(100, happinessTarget(b.needs) + sunny + waterHappiness(state, b, water));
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
      if (++b.leaveTimer >= 25) {
        b.leaveTimer = 0;
        b.residents--;
        state.population--;
        removeCitizenOf(state, b.id);
        state.events.push({ type: 'leave', building: b.id });
      }
    } else {
      b.leaveTimer = 0;
    }

    homes++;
    potential += b.happiness;
    weighted += b.happiness * b.residents;
  }

  state.happiness = state.population > 0 ? weighted / state.population : homes > 0 ? potential / homes : 50;
  stepTrade(state);
  checkQuests(state);
}

interface EconomyIncome {
  taxes: number;
  allowance: number;
}

function stepEconomyCore(state: GameState, dt: number, income?: EconomyIncome): void {
  const previousTime = state.time;
  state.time += dt;
  stepConstruction(state, previousTime);
  recompute(state);

  const pop = state.population;
  if (pop > 0) {
    state.food = Math.max(0, state.food - (pop * dt) / EAT_SECONDS);
    // Villagers pay taxes only as far as they are fed, and more when happy.
    // A village left alone therefore earns until its food runs out, no longer.
    state.coinFrac += pop * TAX_RATE * foodNeed(state) * (0.4 + (0.8 * state.happiness) / 100) * dt;
    if (state.coinFrac >= 1) {
      const whole = Math.floor(state.coinFrac);
      state.coins += whole;
      state.coinFrac -= whole;
      if (income) income.taxes += whole;
    }
  }
  if (state.coins < ALLOWANCE_BELOW) {
    state.coinFrac += ALLOWANCE_RATE * dt;
    if (state.coinFrac >= 1) {
      const whole = Math.floor(state.coinFrac);
      state.coins += whole;
      state.coinFrac -= whole;
      if (income) income.allowance += whole;
    }
  }

  state.needsTimer += dt;
  while (state.needsTimer >= 1) {
    state.needsTimer -= 1;
    needsTick(state);
  }
}

/** Everything except villagers walking around. Safe to call with a large `dt`. */
export function stepEconomy(state: GameState, dt: number): void {
  stepEconomyCore(state, dt);
}

export function step(state: GameState, dt: number): void {
  stepEconomy(state, dt);
  stepCitizens(state, dt);
}

export interface AwaySummary {
  seconds: number;
  /** Coins earned in taxes, not counting goal rewards or the allowance. */
  coins: number;
  /** Coins paid by the town hall allowance while the purse was low. */
  allowance: number;
  villagers: number;
  ripe: number;
  /** Goals completed while away, and the coins they paid. */
  goals: number;
  goalCoins: number;
  /** Levels gained while away. */
  levels: number;
  /** Pens of animals with something to collect. */
  pens: number;
  /** True when there are villagers and the food store is empty on return. */
  hungry: boolean;
  /** New orders that appeared on the board. */
  orders: number;
  /** The travelling merchant: still here on return, came and went, or neither. */
  merchant: 'here' | 'came' | null;
  /** True when a caravan waits at the stop on return. */
  caravan: boolean;
  /** Harvests and batches the villagers brought in themselves while the food store ran low. */
  tended: number;
  /** Coins they paid for seed to sow those fields again. */
  seedCoins: number;
}

/**
 * Catches the village up after the game was closed or in the background.
 * Goals and level-ups reached meanwhile stay in `state.events` so the game can
 * still announce them; villagers coming and going are dropped as noise.
 */
export function fastForward(state: GameState, seconds: number): AwaySummary {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.min(seconds, MAX_OFFLINE_SECONDS)) : 0;
  const villagers = state.population;
  const level = state.level;
  const orders = state.nextOrderId;
  const before = state.events.length;
  const merchantWasHere = state.merchant.leavesAt > 0;
  const tended = state.tended;
  const seed = state.tendedSeed;
  const income: EconomyIncome = { taxes: 0, allowance: 0 };
  let left = total;
  while (left > 0) {
    const dt = Math.min(5, left);
    digCanalsOffline(state, dt);
    stepEconomyCore(state, dt, income);
    left -= dt;
  }

  let goals = 0;
  let goalCoins = 0;
  let merchantCame = false;
  let lastMerchant = -1;
  for (let i = before; i < state.events.length; i++) {
    const event = state.events[i]!;
    if (event.type !== 'merchant') continue;
    if (event.arrived) merchantCame = true;
    lastMerchant = i;
  }
  // A short time away shows no welcome-back sheet, so the merchant's news is
  // announced like any other: that he has parked, if he is here now, or that
  // he moved on, if the player saw him before. A visit that came and went
  // wholly while away is told only in the summary. (The sheet, which tells
  // all of it, clears the announcements.)
  const last = lastMerchant >= 0 ? state.events[lastMerchant] : undefined;
  const keepMerchant = last?.type === 'merchant' && (last.arrived || (merchantWasHere && !merchantCame)) ? lastMerchant : -1;
  let kept = before;
  // Caravans that came and went while away are not news; one waiting now is told in the summary.
  for (let i = before; i < state.events.length; i++) {
    const event = state.events[i]!;
    if (event.type === 'movein' || event.type === 'leave' || event.type === 'caravan' || event.type === 'lanterns') continue;
    if (event.type === 'merchant' && i !== keepMerchant) continue;
    if (event.type === 'quest') {
      goals++;
      goalCoins += event.reward;
    }
    state.events[kept++] = event;
  }
  state.events.length = kept;

  let ripe = 0;
  for (const b of state.buildings) if (cropStage(state, b) === 3) ripe++;
  let pens = 0;
  for (const b of state.buildings) if (produceReady(state, b)) pens++;
  return {
    seconds: total, coins: income.taxes, allowance: income.allowance, villagers: state.population - villagers, ripe,
    goals, goalCoins, levels: state.level - level, pens,
    hungry: state.population > 0 && state.food <= 0,
    orders: state.nextOrderId - orders,
    merchant: state.merchant.leavesAt > 0 ? 'here' : merchantCame ? 'came' : null,
    caravan: caravanHere(state),
    tended: state.tended - tended,
    seedCoins: state.tendedSeed - seed,
  };
}
