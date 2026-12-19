// The simulation step: economy, happiness, population, and villagers.

import {
  BASE_STORAGE, BEAUTY_TARGET, BUILDINGS, EAT_SECONDS, LEAVE_HAPPINESS, MAX_OFFLINE_SECONDS,
  MOVE_IN_HAPPINESS, NEED_ORDER, NEED_WEIGHTS, TAX_RATE,
} from './defs';
import { VISITABLE, removeCitizenOf, spawnCitizen, stepCitizens } from './citizens';
import { checkQuests } from './quests';
import { centreOf, cropStage, type Building, type GameState, type Needs } from './state';

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Happiness (0–100) a home settles at when its needs stay as they are. */
export function happinessTarget(needs: Needs): number {
  let total = 0;
  for (const need of NEED_ORDER) total += NEED_WEIGHTS[need] * needs[need];
  return total;
}

function within(a: Building, b: Building, radius: number): boolean {
  const ca = centreOf(a);
  const cb = centreOf(b);
  return Math.hypot(ca.x - cb.x, ca.y - cb.y) <= radius;
}

/** Refreshes everything that depends only on which buildings exist. */
export function recompute(state: GameState): void {
  if (state.derivedRev === state.rev) return;
  state.derivedRev = state.rev;

  let housing = 0;
  let jobs = 0;
  let storage = BASE_STORAGE;
  let bonus = 0;
  let population = 0;
  const homes: Building[] = [];
  const wells: Building[] = [];
  const markets: Building[] = [];
  const pretty: Building[] = [];
  const places: number[] = [];

  for (const b of state.buildings) {
    const def = BUILDINGS[b.kind];
    housing += def.housing ?? 0;
    jobs += def.jobs ?? 0;
    storage += def.storage ?? 0;
    bonus += def.harvestBonus ?? 0;
    population += b.residents;
    if (def.housing) homes.push(b);
    if (def.waterRadius) wells.push(b);
    if (def.marketRadius) markets.push(b);
    if (def.beauty) pretty.push(b);
    if (VISITABLE.has(b.kind)) places.push(b.id);
  }

  state.housing = housing;
  state.jobs = jobs;
  state.storage = storage;
  state.harvestBonus = Math.min(bonus, 0.5);
  state.population = population;
  state.places = places;

  for (const home of homes) {
    home.needs.water = wells.some((w) => within(home, w, BUILDINGS[w.kind].waterRadius!)) ? 1 : 0;
    home.needs.market = markets.some((m) => within(home, m, BUILDINGS[m.kind].marketRadius!)) ? 1 : 0;
    let beauty = 0;
    for (const p of pretty) {
      const def = BUILDINGS[p.kind];
      if (within(home, p, def.beautyRadius!)) beauty += def.beauty!;
    }
    home.needs.beauty = clamp01(beauty / BEAUTY_TARGET);
  }
}

/** Runs once per game second: needs, happiness, people moving in and out, goals. */
function needsTick(state: GameState): void {
  const pop = state.population;
  const foodNeed = pop === 0 ? (state.food > 0 ? 1 : 0) : clamp01(state.food / (pop * 3));
  const jobsNeed = pop === 0 ? 1 : clamp01(state.jobs / pop);

  let weighted = 0;
  let potential = 0;
  let homes = 0;

  for (const b of state.buildings) {
    const capacity = BUILDINGS[b.kind].housing;
    if (!capacity) continue;
    b.needs.food = foodNeed;
    b.needs.jobs = jobsNeed;
    const target = happinessTarget(b.needs);
    b.happiness += Math.max(-4, Math.min(4, target - b.happiness));

    if (b.residents < capacity && b.happiness >= MOVE_IN_HAPPINESS) {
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
  checkQuests(state);
}

/** Everything except villagers walking around. Safe to call with a large `dt`. */
export function stepEconomy(state: GameState, dt: number): void {
  state.time += dt;
  recompute(state);

  const pop = state.population;
  if (pop > 0) {
    state.food = Math.max(0, state.food - (pop * dt) / EAT_SECONDS);
    state.coinFrac += pop * TAX_RATE * (0.4 + (0.8 * state.happiness) / 100) * dt;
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

export interface AwaySummary {
  seconds: number;
  coins: number;
  villagers: number;
  ripe: number;
}

/** Catches the village up after the game was closed or in the background. */
export function fastForward(state: GameState, seconds: number): AwaySummary {
  const total = Math.max(0, Math.min(seconds, MAX_OFFLINE_SECONDS));
  const coins = state.coins;
  const villagers = state.population;
  let left = total;
  while (left > 0) {
    const dt = Math.min(5, left);
    stepEconomy(state, dt);
    left -= dt;
  }
  // Nobody was watching, so the little arrival notices would only be noise.
  state.events.length = 0;
  let ripe = 0;
  for (const b of state.buildings) if (cropStage(state, b) === 3) ripe++;
  return { seconds: total, coins: state.coins - coins, villagers: state.population - villagers, ripe };
}
