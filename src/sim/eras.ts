// The five settlement eras: which one a village is in, what it needs for the
// next, and what a saved village from before eras is placed in.
// Pure rules over the data in defs.ts (ERAS); nothing here changes the state.

import {
  BUILDINGS, ERAS, LEGACY_MARKET_TOWN_CAP, MATERIALS, REGION_ERA, RESOURCE_INFO, isKind,
  type BuildingKind, type Material, type Region, type Resource, type ResourceDef,
} from './defs';
import type { GameState } from './state';

/** The era each town hall tier belongs to, by kind. */
export const HALL_ERA: Partial<Record<BuildingKind, number>> = Object.fromEntries(ERAS.map((era, i) => [era.hall, i]));

/** The last era. */
export const LAST_ERA = ERAS.length - 1;

/** The era of a village whose town hall is of this kind (0 for anything that is not a hall). */
export function eraOfHall(kind: BuildingKind): number {
  return HALL_ERA[kind] ?? 0;
}

/** Most villagers a village in `era` houses. */
export function populationCap(era: number): number {
  return ERAS[Math.max(0, Math.min(LAST_ERA, era))]!.population;
}

/** Keep the original population thresholds when restoring a legacy village. */
export function eraForPopulation(population: number): number {
  for (let i = 0; i < ERAS.length; i++) {
    const cap = ERAS[i]!.hall === 'townhall_4' ? LEGACY_MARKET_TOWN_CAP : ERAS[i]!.population;
    if (population <= cap) return i;
  }
  return LAST_ERA;
}

/** A resource as a village in `era` knows it: its name, its picture, and in words where it comes from and what it is for. */
export function resourceInfo(what: Resource, era: number): ResourceDef {
  return ERAS[era]?.materials?.[what as Material] ?? RESOURCE_INFO[what];
}

/** The era from which land in this region can be bought (0 for the valley). */
export function regionEra(region: Region): number {
  return region === 'valley' ? 0 : REGION_ERA[region] ?? 0;
}

/** True when a building of `kind` is `need` or something `need` improves into. */
export function atLeast(kind: BuildingKind, need: BuildingKind): boolean {
  if (!isKind(kind, need) && kind !== need) return false;
  for (let k: BuildingKind | undefined = need; k; k = BUILDINGS[k].upgradeTo) if (k === kind) return true;
  return false;
}

/** True when the village has a building that is `need` or better. */
export function hasAtLeast(state: GameState, need: BuildingKind): boolean {
  // What grew wild (a berry bush in the forest) was never the player's: it counts for nothing.
  for (const b of state.buildings) if (b.id >= state.wildBelow && atLeast(b.kind, need)) return true;
  return false;
}

/** One thing an era needs, for the town hall's list: where the village is, and where it must get to. */
export interface EraNeed {
  kind: 'population' | 'happiness' | 'building' | 'level' | 'coins' | 'wood' | 'stone';
  emoji: string;
  text: string;
  have: number;
  need: number;
  met: boolean;
  /** For a building: which. */
  building?: BuildingKind;
}

/**
 * Everything raising the hall to `era` asks for, in the order the hall lists
 * them: villagers, happiness, the buildings, then the hall's own level, wood
 * or stone, and coins. An era already reached, or one past the next, still lists its
 * needs (the next is the one that matters).
 */
export function eraNeeds(state: GameState, era: number): EraNeed[] {
  const def = ERAS[era];
  if (!def) return [];
  const hall = BUILDINGS[def.hall];
  const out: EraNeed[] = [];
  const pop = state.population;
  out.push({ kind: 'population', emoji: '👥', text: `${def.needs.population} villagers`, have: pop, need: def.needs.population, met: pop >= def.needs.population });
  const happy = Math.round(state.happiness);
  out.push({ kind: 'happiness', emoji: '😊', text: `${def.needs.happiness}% happy`, have: happy, need: def.needs.happiness, met: happy >= def.needs.happiness });
  for (const need of def.needs.buildings) {
    const has = hasAtLeast(state, need);
    out.push({ kind: 'building', emoji: BUILDINGS[need].emoji, text: BUILDINGS[need].name, have: has ? 1 : 0, need: 1, met: has, building: need });
  }
  out.push({ kind: 'level', emoji: '⭐', text: `Level ${hall.level}`, have: state.level, need: hall.level, met: state.level >= hall.level });
  for (const m of MATERIALS) {
    const need = hall[m];
    if (!need) continue;
    const info = resourceInfo(m, state.era);
    out.push({ kind: m, emoji: info.emoji, text: `${need} ${info.name.toLowerCase()}`, have: state[m], need, met: state[m] >= need });
  }
  const before = ERAS[era - 1];
  const price = before ? hall.cost - BUILDINGS[before.hall].cost : hall.cost;
  out.push({ kind: 'coins', emoji: '🪙', text: `${price} coins`, have: state.coins, need: price, met: state.coins >= price });
  return out;
}

/**
 * True when the village has the villagers, happiness and buildings raising its
 * hall to `era` asks for. The hall's level, coins and materials are checked like
 * any improvement's (see `upgradeError`).
 */
export function eraNeedsMet(state: GameState, era: number): boolean {
  for (const need of eraNeeds(state, era)) {
    if ((need.kind === 'population' || need.kind === 'happiness' || need.kind === 'building') && !need.met) return false;
  }
  return true;
}
