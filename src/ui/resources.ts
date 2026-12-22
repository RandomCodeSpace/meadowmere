// The four resources the interface shows: coins, food and two building
// materials, one for frames and one for walls; all but coins against one limit.
// This is the only file of the interface that knows where the rules keep them,
// and what they are called, look like and are made by. A material can change its
// name and picture with the era (`resourceInfo` in src/sim/eras.ts), so no menu
// names one: they ask here. When the rules move, change this file and nothing else.
//
// Everything here reads the rules, and changes nothing.

import type { IconName } from '../icons';
import { iconName } from '../icons';
import {
  BASE_KIND, BUILDINGS, LEVEL_OF, MATERIALS, type BuildingDef, type BuildingKind, type HelpDef, type LandmarkStep, type Material, type Resource as Stock, type ResourceDef, type TechDef,
} from '../sim/defs';
import { resourceInfo } from '../sim/eras';
import { isStuck } from '../sim/places';
import { flows, helpText, makersOf } from '../sim/resources';
import { limitOf, onWildLand, type Cost, type GameState } from '../sim/state';
import { withA } from '../sim/words';

export type Resource = 'coins' | 'food' | 'frame' | 'wall';
export const RESOURCES: readonly Resource[] = ['coins', 'food', 'frame', 'wall'];

/** The resource of the rules each one is, and the other way round. */
const RULES: Readonly<Record<Resource, Stock>> = { coins: 'coins', food: 'food', frame: 'wood', wall: 'stone' };
/** What the rules call it. */
export const ruleName = (resource: Resource): Stock => RULES[resource];
const SHOWN: Readonly<Record<Stock, Resource>> = { coins: 'coins', food: 'food', wood: 'frame', stone: 'wall' };
export const shownAs = (what: Stock): Resource => SHOWN[what];

export interface ResourceLook {
  name: string;
  icon: IconName;
  /** The colour of its bar. */
  colour: string;
  /** What growing wild gives some of it when cleared, as a picture. */
  wild?: IconName;
}

const BARS: Readonly<Record<Resource, Pick<ResourceLook, 'colour' | 'wild'>>> = {
  coins: { colour: '#e3a11d' },
  food: { colour: '#5c9c37' },
  frame: { colour: '#5c9c37', wild: 'tree' },
  wall: { colour: '#5c9c37', wild: 'mountains' },
};
/** One look for each entry of the rules' tables, so that a menu can tell a new one by comparing. */
const looks = new Map<ResourceDef, ResourceLook>();

/** What a resource is called and looks like in the village's era. */
export function lookOf(state: GameState, resource: Resource): ResourceLook {
  return lookIn(state.era, resource);
}

function lookIn(era: number, resource: Resource): ResourceLook {
  const info = resourceInfo(RULES[resource], era);
  let look = looks.get(info);
  if (!look) looks.set(info, look = { name: info.name, icon: iconName(info.emoji), ...BARS[resource] });
  return look;
}

/** How much of it the village has. */
export function stock(state: GameState, resource: Resource): number {
  return state[RULES[resource]];
}

/** How much of it fits, or null for coins, which always fit. */
export function limit(state: GameState, resource: Resource): number | null {
  return resource === 'coins' ? null : limitOf(state, RULES[resource] as Material | 'food');
}

/** True when something the village has made waits, because no more of this fits. */
export function stuck(state: GameState, resource: Resource): boolean {
  return resource !== 'coins' && isStuck(state, RULES[resource] as Material | 'food');
}

// ---- What things cost --------------------------------------------------------------

export interface MaterialNeed {
  good: Material;
  count: number;
}

/** The material a building or an upgrade costs: one at most. */
export function materialCost(cost: Partial<Record<Material, number>>): MaterialNeed[] {
  return MATERIALS.flatMap((good) => (cost[good] ? [{ good, count: cost[good] }] : []));
}

/** True when the village holds every material `def` costs. */
export function hasMaterials(state: GameState, def: BuildingDef): boolean {
  return MATERIALS.every((m) => state[m] >= (def[m] ?? 0));
}

/** One part of a price: its picture, its amount, and what the village has of it. */
export interface PricePart {
  id: Resource;
  /** Of a material: which, for `materialSource`. */
  good?: Material;
  icon: IconName;
  name: string;
  need: number;
  have: number;
}

/** What a building costs, or an upgrade (as `improvementCost` gives it), coins first. */
export function priceOf(state: GameState, cost: BuildingDef | Cost): PricePart[] {
  return [part(state, 'coins', 'coins' in cost ? cost.coins : cost.cost), ...materialCost(cost).map((m) => part(state, SHOWN[m.good], m.count, m.good))];
}

function part(state: GameState, id: Resource, need: number, good?: Material): PricePart {
  const look = lookOf(state, id);
  return { id, good, icon: look.icon, name: look.name.toLowerCase(), need, have: Math.floor(stock(state, id)) };
}

/** What a technology costs: coins and one resource. */
export function researchPrice(state: GameState, tech: TechDef): PricePart[] {
  return [part(state, 'coins', tech.coins), part(state, SHOWN[tech.cost.what], tech.cost.amount)];
}

/** What a step of a landmark costs: coins and one resource. */
export const stepPrice = (state: GameState, step: LandmarkStep): PricePart[] => [part(state, 'coins', step.coins), part(state, SHOWN[step.cost.what], step.cost.amount)];

/** What clearing something or stopping the work on it gives back, a part for each resource. */
export function partsBack(state: GameState, back: Cost): { icon: IconName; name: string; count: number }[] {
  return RESOURCES.flatMap((what) => {
    const rule = RULES[what];
    const count = rule === 'food' ? 0 : back[rule];
    const { icon, name } = lookOf(state, what);
    return count ? [{ icon, name, count }] : [];
  });
}

/** Changes when anything a price is paid with does: menus compare it before they mark prices again. */
export function purse(state: GameState): string {
  let key = String(Math.floor(state.coins));
  for (const m of MATERIALS) key += `|${state[m]}`;
  return key;
}

const CLEAR: Readonly<Record<Material, string>> = { wood: 'clear wild trees', stone: 'clear wild rocks' };

/** Where to get more of a building material, in words. */
export function materialSource(state: GameState, good: Material): string {
  const maker = state.buildings.find((b) => BUILDINGS[b.kind].produce?.gives === good);
  if (maker) return `collect from your ${BUILDINGS[maker.kind].name} or ${CLEAR[good]}`;
  const first = makersOf(good).map((kind) => BUILDINGS[kind]).filter((d) => d.category !== null).sort((a, b) => a.level - b.level)[0]!;
  return `${CLEAR[good]} or build ${withA(first.name)}`;
}

/** What to say when a building cannot be placed for lack of a material. */
export function shortMaterialToast(state: GameState, name: string, mat: Material, need: number): string {
  return `${name} needs ${need} ${resourceInfo(mat, state.era).emoji} (have ${state[mat]}): ${materialSource(state, mat)}`;
}

// ---- What things make --------------------------------------------------------------

/** What a building makes, or an amount of it: its picture and name in that era. */
export function given(what: Stock, era: number): { icon: IconName; name: string } {
  const look = lookIn(era, SHOWN[what]);
  return { icon: look.icon, name: look.name.toLowerCase() };
}

/** What a building makes in a minute while it is kept busy, or null when it makes nothing. */
export function outputOf(def: BuildingDef, era: number): { icon: IconName; name: string; perMinute: number } | null {
  const p = def.produce;
  return p ? { ...given(p.gives, era), perMinute: (p.amount * 60) / p.seconds } : null;
}

const HELPED: Partial<Record<HelpDef['what'], IconName>> = { fields: 'wheat', pens: 'sheep', taxes: 'coins' };

/** What a building does for others: a picture of what it helps, and the words. */
export function helpOf(helps: HelpDef, era: number): { icon: IconName; label: string } {
  return { icon: HELPED[helps.what] ?? given(helps.what as Material, era).icon, label: helpText(helps, era) };
}

/** What comes in and goes out of a resource in a minute as the village stands now. */
export function flow(state: GameState, resource: Resource): { gain: number; use: number } {
  const { income, use } = flows(state)[RULES[resource]];
  return { gain: income, use };
}

/** The buildings a resource comes from, the ones the village has first, in the order they open. */
export function sourcesOf(state: GameState, resource: Resource): BuildingKind[] {
  const makers = new Set(makersOf(RULES[resource]));
  if (resource === 'coins') for (const def of Object.values(BUILDINGS)) if (def.housing) makers.add(def.kind);
  // Each chain once: the best of it the village has, else the one to build.
  const best = new Map<BuildingKind, BuildingKind>();
  for (const b of state.buildings) {
    if (!makers.has(b.kind) || onWildLand(state, b)) continue;
    const had = best.get(BASE_KIND[b.kind]);
    if (!had || LEVEL_OF[b.kind] > LEVEL_OF[had]) best.set(BASE_KIND[b.kind], b.kind);
  }
  return [...makers].filter((kind) => BASE_KIND[kind] === kind)
    .sort((a, b) => Number(best.has(b)) - Number(best.has(a)) || BUILDINGS[a].level - BUILDINGS[b].level)
    .map((kind) => best.get(kind) ?? kind);
}
