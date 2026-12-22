// What a building does, as pictures with numbers: the menus show these in place
// of sentences. `label` is the same fact in words, for screen readers.

import type { IconName } from '../icons';
import { icon } from '../icons';
import { groupOf } from '../sim/categories';
import { BASE_KIND, BUILDINGS, REGION_INFO, type BuildingDef, type BuildingKind } from '../sim/defs';
import { helpOf, outputOf } from './resources';
import { number, rate } from './dom';

export interface Fact {
  icon: IconName;
  text: string;
  label: string;
}

/** What a building gives in a village of `era`, the most important first. */
export function factsOf(def: BuildingDef, era: number): Fact[] {
  const facts: Fact[] = [];
  const add = (icon: IconName, text: string, label: string): void => { facts.push({ icon, text, label }); };
  if (def.housing) add('villagers', String(def.housing), `Home for ${def.housing} villagers`);
  if (def.rent) add('coins', `+${Math.round(def.rent * 100)}%`, `The family pays ${Math.round(def.rent * 100)}% more`);
  if (def.crops) add('wheat', `+${Math.round(def.crops * 100)}%`, `Its harvests are ${Math.round(def.crops * 100)}% bigger`);
  const makes = outputOf(def, era);
  if (makes) add(makes.icon, `+${rate(makes.perMinute)}/min`, `${rate(makes.perMinute)} ${makes.name} a minute`);
  if (def.helps) {
    const { icon, label } = helpOf(def.helps, era);
    add(icon, `+${Math.round(def.helps.bonus * 100)}%`, label);
  }
  if (def.storage) add('crate', `+${number(def.storage)}`, `Room for ${number(def.storage)} more food and of each building material`);
  if (def.waterRadius) add('water', `${def.waterRadius} tiles`, `Water for homes within ${def.waterRadius} tiles`);
  if (def.marketRadius) add('market', `${def.marketRadius} tiles`, `Shopping for homes within ${def.marketRadius} tiles`);
  if (def.beauty) add('spring', `+${def.beauty}`, `Comfort +${def.beauty} for homes within ${def.beautyRadius} tiles`);
  if (def.leisure) add(def.leisure === 'boat' ? 'boat' : 'waves', `${def.leisureRadius ?? ''} tiles`, `Homes within ${def.leisureRadius} tiles enjoy the water on fair days`);
  if (def.fishing) add('fishing', 'Fish', 'Catch fish from here');
  if (def.light) add('lantern', `+${def.light}`, `Comfort +${def.light} more after dark`);
  if (def.shelter) add('rain', `+${def.shelter}`, `Comfort +${def.shelter} more in the rain`);
  if (def.pathBeauty) add('path', `+${def.pathBeauty}`, `Comfort +${def.pathBeauty} more beside a path`);
  if (def.doorstep) add('home', `+${def.doorstep}`, `Comfort +${def.doorstep} for a home it touches`);
  if (def.jobs) add('hammer', String(def.jobs), `Work for ${def.jobs}`);
  return facts;
}

/** The picture and the short name of each region past the valley. */
export const REGION_SIGNS: Record<keyof typeof REGION_INFO, { icon: IconName; text: string }> = {
  hills: { icon: 'mountains', text: 'Hills' }, river: { icon: 'waves', text: 'River' }, forest: { icon: 'pine', text: 'Forest' }, road: { icon: 'path', text: 'Road' },
};

/** Where a building has to go, or null when it may stand anywhere on dry land. */
export function placeOf(def: BuildingDef): Fact | null {
  const beside = def.beside === 'water' ? 'beside the water' : def.beside === 'road' ? 'beside the road' : '';
  if (def.region) return { ...REGION_SIGNS[def.region], label: `Only in the ${REGION_INFO[def.region].name}${def.harbour ? ' or by a harbour bay' : ''}${beside && `, ${beside}`}` };
  if (def.onWater) return { icon: 'waves', text: 'On water', label: 'Goes on the water, from the shore' };
  return beside ? { icon: 'waves', text: 'Shore', label: `Only ${beside}` } : null;
}

/** What an upgrade adds: the facts that are new or better, as differences where they are plain numbers. */
export function gainsOf(from: BuildingDef, to: BuildingDef, era: number): Fact[] {
  const before = new Map(factsOf(from, era).map((f) => [f.icon, f]));
  const gains: Fact[] = [];
  for (const f of factsOf(to, era)) {
    const old = before.get(f.icon);
    if (old?.text === f.text) continue;
    const plain = (text: string): number => (/^\+?[\d,]+$/.test(text) ? Number(text.replace(/,/g, '')) : NaN);
    const more = plain(f.text) - plain(old?.text ?? '0');
    const added = Number.isFinite(more) ? `+${number(more)}` : f.text;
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
