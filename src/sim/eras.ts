// The five settlement eras: which one a village is in, what it needs for the
// next, and what a saved village from before eras is placed in.
// Pure rules over the data in defs.ts (ERAS); nothing here changes the state.

import {
  BASE_KIND, BUILDINGS, ERAS, GROUPS, GROUP_INFO, LEGACY_MARKET_TOWN_CAP, MAP_H, MAP_W, MATERIALS, REGION_ERA, RESOURCE_INFO, isKind,
  type BuildingKind, type Group, type Material, type Region, type Resource, type ResourceDef, type TechKind,
} from './defs';
import { keyTechs, known } from './research';
import { improvementCost, type GameState } from './state';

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

// ---- Nothing left behind -----------------------------------------------------------

/** Every building some era asks for by name. */
const ASKED = new Set(ERAS.flatMap((era) => era.needs.buildings.map((kind) => BASE_KIND[kind])));

/**
 * What each kind is for in the village, from what it does, so a new building
 * or a longer chain needs nothing here. The town hall is judged by itself, and
 * what is only there to be pretty never holds the village up, unless an era
 * asks for it by name (the clock tower).
 */
const GROUP_OF = Object.fromEntries((Object.keys(BUILDINGS) as BuildingKind[]).map((kind): [BuildingKind, Group | null] => {
  const first = BASE_KIND[kind];
  const def = BUILDINGS[first];
  if (first === 'townhall') return [kind, null];
  if (def.housing) return [kind, 'homes'];
  if (first === 'field' || def.produce?.gives === 'food' || def.produce?.animal) return [kind, 'farm'];
  if (def.storage && def.jobs) return [kind, 'storage'];
  if (def.waterRadius || def.marketRadius || (def.category === 'services' && def.jobs)) return [kind, 'services'];
  if (def.jobs && (def.helps?.what === 'fields' || def.helps?.what === 'pens')) return [kind, 'farm'];
  if (def.jobs || def.produce || def.upgradeTo) return [kind, 'work'];
  return [kind, ASKED.has(first) ? 'services' : null];
})) as Record<BuildingKind, Group | null>;

export function upkeepGroup(kind: BuildingKind): Group | null {
  return GROUP_OF[kind];
}

/** True when nothing that `era` or an era before it opens would improve a building of `kind`. */
export function upToDate(kind: BuildingKind, era: number): boolean {
  const next = BUILDINGS[kind].upgradeTo;
  return !next || (BUILDINGS[next].era ?? 0) > era;
}

/** One of each of these must stand before a hall is raised to `era`: what it and every era before it name. */
export function essentials(era: number): BuildingKind[] {
  return [...new Set(ERAS.slice(0, era + 1).flatMap((def) => def.needs.buildings))];
}

/** How far one group of buildings is from being ready for the next hall. */
export interface GroupState {
  group: Group;
  /** This many are ready, of this many: every one the village has, and those it must still build. */
  ready: number;
  total: number;
  /** Ids of those with an improvement open to them, or still being built or improved: the nearest to the hall first. */
  behind: number[];
  /** What must still be built, and how many of each. */
  missing: { kind: BuildingKind; count: number }[];
  /** For the group of research: the key technologies not known yet, in the order they are learned. */
  techs: TechKind[];
}

/**
 * What is still behind before the hall can be raised from `era` to the next:
 * buildings without every improvement the eras so far have opened, buildings
 * not finished yet, essentials that do not stand, and key technologies the
 * village does not know. The town hall's list, the
 * goals, the guide and the rule itself (`eraNeedsMet`) all read this one list.
 */
export function leftBehind(state: GameState, era = state.era): GroupState[] {
  const groups = GROUPS.map((group): GroupState => ({ group, ready: 0, total: 0, behind: [], missing: [], techs: [] }));
  const of = (kind: BuildingKind): GroupState | undefined => groups.find((g) => g.group === GROUP_OF[kind]);
  const middle = (b: { kind: BuildingKind; x: number; y: number }): [number, number] =>
    [b.x + BUILDINGS[b.kind].w / 2, b.y + BUILDINGS[b.kind].h / 2];
  const hall = state.buildings.find((b) => isKind(b.kind, 'townhall'));
  const [hx, hy] = hall ? middle(hall) : [MAP_W / 2, MAP_H / 2];
  const far = new Map<number, number>();
  const have = new Map<BuildingKind, number>();
  for (const b of state.buildings) {
    // What grew wild (a berry bush in the forest) was never the player's: it counts for nothing.
    if (b.id < state.wildBelow) continue;
    const kind = b.construction?.kind ?? b.kind;
    const g = of(kind);
    if (!g) continue;
    const first = BASE_KIND[kind];
    have.set(first, (have.get(first) ?? 0) + 1);
    g.total++;
    if (!b.construction && upToDate(kind, era)) {
      g.ready++;
      continue;
    }
    const [x, y] = middle(b);
    far.set(b.id, (x - hx) ** 2 + (y - hy) ** 2);
    g.behind.push(b.id);
  }
  for (const g of groups) g.behind.sort((a, b) => far.get(a)! - far.get(b)! || a - b);

  const ask = (kind: BuildingKind, count: number): void => {
    const short = count - (have.get(kind) ?? 0);
    const g = of(kind);
    if (short <= 0 || !g) return;
    g.missing.push({ kind, count: short });
    g.total += short;
  };
  const needs = ERAS[era + 1]?.needs;
  if (needs) {
    ask('cottage', needs.homes);
    ask('field', needs.fields);
    for (const kind of essentials(era + 1)) ask(BASE_KIND[kind], 1);
  }
  const research = groups.find((g) => g.group === 'research')!;
  const keys = keyTechs(era);
  research.techs = keys.filter((tech) => !known(state, tech));
  research.total = keys.length;
  research.ready = keys.length - research.techs.length;
  return groups;
}

/** One thing an era needs, for the town hall's list: where the village is, and where it must get to. */
export interface EraNeed {
  kind: 'population' | 'happiness' | 'group' | 'level' | 'coins' | 'wood' | 'stone';
  emoji: string;
  text: string;
  have: number;
  need: number;
  met: boolean;
  /** For a group of buildings: which, and what holds it back. */
  group?: GroupState;
}

/**
 * Everything raising the hall to `era` asks for, in the order the hall lists
 * them: villagers, happiness, each group of buildings, then the hall's own level, wood
 * or stone, and coins. An era already reached, or one past the next, still lists its
 * needs (the next is the one that matters).
 */
export function eraNeeds(state: GameState, era: number): EraNeed[] {
  const def = ERAS[era];
  if (!def) return [];
  const hall = BUILDINGS[def.hall];
  const before = ERAS[era - 1];
  const cost = before ? improvementCost(state, before.hall) : { coins: hall.cost, wood: 0, stone: 0 };
  const out: EraNeed[] = [];
  const pop = state.population;
  out.push({ kind: 'population', emoji: '👥', text: `${def.needs.population} villagers`, have: pop, need: def.needs.population, met: pop >= def.needs.population });
  const happy = Math.round(state.happiness);
  out.push({ kind: 'happiness', emoji: '😊', text: `${def.needs.happiness}% happy`, have: happy, need: def.needs.happiness, met: happy >= def.needs.happiness });
  for (const g of leftBehind(state, era - 1)) {
    if (g.total === 0) continue;
    const info = GROUP_INFO[g.group];
    out.push({ kind: 'group', emoji: info.emoji, text: g.group === 'research' ? info.name : `${info.name} up to date`, have: g.ready, need: g.total, met: g.ready >= g.total, group: g });
  }
  out.push({ kind: 'level', emoji: '⭐', text: `Level ${hall.level}`, have: state.level, need: hall.level, met: state.level >= hall.level });
  for (const m of MATERIALS) {
    const need = cost[m];
    if (!need) continue;
    const info = resourceInfo(m, state.era);
    out.push({ kind: m, emoji: info.emoji, text: `${need} ${info.name.toLowerCase()}`, have: state[m], need, met: state[m] >= need });
  }
  const price = cost.coins;
  out.push({ kind: 'coins', emoji: '🪙', text: `${price} coins`, have: state.coins, need: price, met: state.coins >= price });
  return out;
}

/**
 * True when the village has the villagers and happiness raising its hall to
 * `era` asks for, and has left nothing behind. The hall's level, coins and materials are checked like
 * any improvement's (see `upgradeError`).
 */
export function eraNeedsMet(state: GameState, era: number): boolean {
  for (const need of eraNeeds(state, era)) {
    if ((need.kind === 'population' || need.kind === 'happiness' || need.kind === 'group') && !need.met) return false;
  }
  return true;
}
