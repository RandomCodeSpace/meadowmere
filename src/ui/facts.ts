// What a building does, as pictures with numbers: the menus show these in place
// of sentences. `label` is the same fact in words, for screen readers.

import type { IconName } from '../icons';
import { icon } from '../icons';
import { BUILDINGS, type BuildingDef, type BuildingKind } from '../sim/defs';
import { groupOf } from '../sim/categories';
import { BASE_KIND } from '../sim/defs';
import { outputOf } from './resources';
import { rate } from './dom';

export interface Fact {
  icon: IconName;
  text: string;
  label: string;
}

/** What a building gives, the most important first. */
export function factsOf(def: BuildingDef): Fact[] {
  const facts: Fact[] = [];
  const add = (icon: IconName, text: string, label: string): void => { facts.push({ icon, text, label }); };
  if (def.housing) add('villagers', String(def.housing), `Home for ${def.housing} villagers`);
  for (const o of outputOf(def)) add(o.icon, `+${rate(o.perMinute)}/min`, `${rate(o.perMinute)} ${o.name} a minute`);
  if (def.harvestBonus) add('wheat', `+${Math.round(def.harvestBonus * 100)}%`, `Harvests give ${Math.round(def.harvestBonus * 100)}% more food`);
  if (def.storage) add('food', `+${def.storage}`, `Room for ${def.storage} more food`);
  if (def.goodsStorage) add('crate', `+${def.goodsStorage}`, `Room for ${def.goodsStorage} more of each good`);
  if (def.waterRadius) add('water', `${def.waterRadius} tiles`, `Water for homes within ${def.waterRadius} tiles`);
  if (def.marketRadius) add('market', `${def.marketRadius} tiles`, `Shopping for homes within ${def.marketRadius} tiles`);
  if (def.beauty) add('spring', `+${def.beauty}`, `Comfort +${def.beauty} for homes within ${def.beautyRadius} tiles`);
  if (def.leisure) add(def.leisure === 'boat' ? 'boat' : 'waves', `${def.leisureRadius ?? ''} tiles`, `Homes within ${def.leisureRadius} tiles enjoy the water on fair days`);
  if (def.fishing) add('fishing', 'Fish', 'Catch fish from here');
  if (def.penGoods) add('sheep', `+${def.penGoods}`, `Pens within ${def.beautyRadius} tiles give ${def.penGoods} more a batch`);
  if (def.light) add('lantern', `+${def.light}`, `Comfort +${def.light} more after dark`);
  if (def.shelter) add('rain', `+${def.shelter}`, `Comfort +${def.shelter} more in the rain`);
  if (def.pathBeauty) add('path', `+${def.pathBeauty}`, `Comfort +${def.pathBeauty} more beside a path`);
  if (def.doorstep) add('home', `+${def.doorstep}`, `Comfort +${def.doorstep} for a home it touches`);
  if (def.jobs) add('hammer', String(def.jobs), `Work for ${def.jobs}`);
  return facts;
}

/** What an upgrade adds: the facts that are new or better, as differences where they are plain numbers. */
export function gainsOf(from: BuildingDef, to: BuildingDef): Fact[] {
  const before = new Map(factsOf(from).map((f) => [f.icon, f]));
  const gains: Fact[] = [];
  for (const f of factsOf(to)) {
    const old = before.get(f.icon);
    if (old?.text === f.text) continue;
    const more = Number(f.text) - Number(old?.text ?? 0);
    const added = Number.isFinite(more) && /^\+?\d+$/.test(f.text) ? `+${more}` : f.text;
    gains.push({ ...f, text: added });
  }
  return gains;
}

/** Facts as markup: a picture and its number each, with the words for screen readers. */
export function factsHtml(facts: readonly Fact[]): string {
  return facts.map((f) => `<span class="fact" role="img" aria-label="${f.label}">${icon(f.icon)}<b>${f.text}</b></span>`).join('');
}

/** The colour of the awning over a menu about a building: its group's in Build. */
export function awningOf(kind: BuildingKind): string {
  const base = BASE_KIND[kind];
  return BUILDINGS[base].category === null ? 'hall' : groupOf(base).id;
}
