// The four resources the interface shows: coins, food and two building
// materials, one for frames and one for walls; all but coins against one limit.
// This is the only file of the interface that knows where the rules keep them,
// and what they are called, look like and are made by. A material can change its
// name and picture with the age (wood, then steel), so no menu names one: they
// ask here. Today food has a store of its own, and the materials are two of the
// storehouse's goods. When the rules move, change this file and nothing else.
//
// Everything here reads the rules. A building that still costs planks, or makes
// a good that is none of the four, is shown with that good, never hidden.

import type { IconName } from '../icons';
import { iconName } from '../icons';
import {
  BUILDINGS, CROPS, EAT_SECONDS, GOOD_INFO, MATERIALS, isKind, type BuildingDef, type BuildingKind, type GoodKind,
} from '../sim/defs';
import { taxPerSecond } from '../sim/sim';
import { onWildLand, type GameState } from '../sim/state';

export type Resource = 'coins' | 'food' | 'frame' | 'wall';
export const RESOURCES: readonly Resource[] = ['coins', 'food', 'frame', 'wall'];

/** The good of the rules each building material is. */
const GOOD_OF = { frame: 'wood', wall: 'stone' } as const;
const RESOURCE_OF: Partial<Record<GoodKind, Resource>> = { wood: 'frame', stone: 'wall' };

export interface ResourceLook {
  name: string;
  icon: IconName;
  /** The colour of its bar. */
  colour: string;
  /** What growing wild gives some of it when cleared, as a picture. */
  wild?: IconName;
}

const LOOKS: Readonly<Record<Resource, ResourceLook>> = {
  coins: { name: 'Coins', icon: 'coins', colour: '#e3a11d' },
  food: { name: 'Food', icon: 'food', colour: '#5c9c37' },
  frame: { name: 'Wood', icon: 'wood', colour: '#5c9c37', wild: 'tree' },
  wall: { name: 'Stone', icon: 'stone', colour: '#5c9c37', wild: 'mountains' },
};

/** What a resource is called and looks like in the village's age. */
export function lookOf(_state: GameState, resource: Resource): ResourceLook {
  return LOOKS[resource];
}

/** How much of it the village has. */
export function stock(state: GameState, resource: Resource): number {
  return resource === 'coins' ? state.coins : resource === 'food' ? state.food : state.goods[GOOD_OF[resource]];
}

/** How much of it fits, or null for coins, which always fit. */
export function limit(state: GameState, resource: Resource): number | null {
  return resource === 'coins' ? null : resource === 'food' ? state.storage : state.goodsCapacity;
}

// ---- What things cost --------------------------------------------------------------

export type MaterialKind = typeof MATERIALS[number];

export interface MaterialNeed {
  good: MaterialKind;
  count: number;
}

/** The materials a building or an upgrade costs, in display order. */
export function materialCost(def: BuildingDef): MaterialNeed[] {
  const out: MaterialNeed[] = [];
  for (const good of MATERIALS) if (def[good]) out.push({ good, count: def[good] });
  return out;
}

/** True when the village holds every material `def` costs. */
export function hasMaterials(state: GameState, def: BuildingDef): boolean {
  return MATERIALS.every((m) => state.goods[m] >= (def[m] ?? 0));
}

/** One part of a price: its picture, its amount, and what the village has of it. */
export interface PricePart {
  id: Resource | 'other';
  /** Of a material: the good it is, for `materialSource`. */
  good?: MaterialKind;
  icon: IconName;
  name: string;
  need: number;
  have: number;
}

/** What a building costs, coins first (`coins` when an upgrade has a price of its own). */
export function priceOf(state: GameState, def: BuildingDef, coins = def.cost): PricePart[] {
  return [
    { id: 'coins', icon: 'coins', name: 'coins', need: coins, have: Math.floor(state.coins) },
    ...materialCost(def).map((m): PricePart => ({
      id: RESOURCE_OF[m.good] ?? 'other', good: m.good, icon: iconName(GOOD_INFO[m.good].emoji), name: GOOD_INFO[m.good].name.toLowerCase(), need: m.count, have: state.goods[m.good],
    })),
  ];
}

/** Changes when anything a price is paid with does: menus compare it before they mark prices again. */
export function purse(state: GameState): string {
  let key = String(Math.floor(state.coins));
  for (const m of MATERIALS) key += `|${state.goods[m]}`;
  return key;
}

/** Whether a good is one that buildings are built with. */
export function isMaterial(good: GoodKind): good is MaterialKind {
  return (MATERIALS as readonly GoodKind[]).includes(good);
}

/** Where to get more of a building material, in words. */
export function materialSource(state: GameState, good: MaterialKind): string {
  switch (good) {
    case 'wood':
      return state.buildings.some((b) => isKind(b.kind, 'woodcutter_lodge'))
        ? "collect from your Woodcutter's Lodge or clear wild trees"
        : "clear wild trees or build a Woodcutter's Lodge";
    case 'stone':
      if (state.buildings.some((b) => isKind(b.kind, 'stonecutter_yard'))) return 'collect from your Stone Yard or clear rocks';
      if (state.buildings.some((b) => isKind(b.kind, 'quarry'))) return 'collect from your Quarry or clear rocks';
      return 'clear wild rocks or build a Stone Yard';
    case 'planks':
      if (state.buildings.some((b) => isKind(b.kind, 'sawmill'))) return 'saw wood at your Sawmill';
      if (state.sites.some((b) => b.construction?.kind === 'sawmill')) return 'wait for your Sawmill to finish';
      return 'build a Sawmill to saw wood into planks';
  }
}

/** What to say when a building cannot be placed for lack of a material. */
export function shortMaterialToast(state: GameState, name: string, mat: MaterialKind, need: number): string {
  const g = GOOD_INFO[mat];
  return `${name} needs ${need} ${g.emoji} (have ${state.goods[mat]}): ${materialSource(state, mat)}`;
}

// ---- What things make --------------------------------------------------------------

/** What a building makes in a minute while it is kept busy. */
export interface Output {
  icon: IconName;
  name: string;
  perMinute: number;
}

export function outputOf(def: BuildingDef): Output[] {
  const p = def.produce;
  if (!p) return [];
  const batches = 60 / p.seconds;
  const out: Output[] = [];
  if (p.food) out.push({ icon: 'food', name: 'food', perMinute: p.food * batches });
  if (p.goods) out.push({ icon: goodIcon(p.good), name: GOOD_INFO[p.good].name.toLowerCase(), perMinute: p.goods * batches });
  return out;
}

export function goodIcon(good: GoodKind): IconName {
  return iconName(GOOD_INFO[good].emoji);
}

/** Whether a building brings the village some of a resource. */
export function makes(def: BuildingDef, resource: Resource): boolean {
  if (resource === 'coins') return !!def.housing;
  if (resource === 'food') return def.kind === 'field' || !!def.produce?.food;
  return def.produce?.good === GOOD_OF[resource];
}

/** What comes in and goes out of a resource in a minute as the village stands now. */
export function flow(state: GameState, resource: Resource): { gain: number; use: number } {
  if (resource === 'coins') return { gain: taxPerSecond(state) * 60, use: 0 };
  const good = resource === 'food' ? null : GOOD_OF[resource];
  let gain = 0;
  for (const b of state.buildings) {
    if (b.construction) continue;
    if (b.crop) {
      if (resource === 'food') gain += (CROPS[b.crop.kind].food * (1 + state.harvestBonus) * 60) / CROPS[b.crop.kind].growTime;
      continue;
    }
    const p = BUILDINGS[b.kind].produce;
    if (!p || onWildLand(state, b)) continue;
    const made = resource === 'food' ? p.food : p.good === good ? p.goods : 0;
    gain += (made * 60) / p.seconds;
  }
  let use = 0;
  if (resource === 'food') use = (state.population * 60) / EAT_SECONDS;
  return { gain, use };
}

/** The buildings a resource comes from, the ones the village has first, in the order they open. */
export function sourcesOf(state: GameState, resource: Resource): BuildingKind[] {
  const has = (kind: BuildingKind): boolean => state.buildings.some((b) => isKind(b.kind, kind));
  return Object.values(BUILDINGS)
    .filter((d) => d.category !== null && !d.paint && makes(d, resource) || (resource === 'food' && d.kind === 'field'))
    .sort((a, b) => Number(has(b.kind)) - Number(has(a.kind)) || a.level - b.level)
    .map((d) => d.kind);
}
