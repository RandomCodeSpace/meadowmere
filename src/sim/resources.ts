// The four resources in plain words and numbers, for the interface: what a
// helper does, which buildings bring each resource in, and how much of it
// comes in and goes out a minute. Where each comes from and what it is for is
// `resourceInfo` in eras.ts. Nothing here changes the state.

import {
  BUILDINGS, CROPS, EAT_SECONDS, HELPED_NAMES, RESOURCES, WEATHER,
  type BuildingKind, type HelpDef, type Resource,
} from './defs';
import { resourceInfo } from './eras';
import { speedOf } from './hands';
import { cropGrowthRate, momentAt, produceRate } from './seasons';
import { taxesPerSecond, weatherGrowthRate } from './sim';
import { amountOf, givesOf, onWildLand, waitsForRoom, type Cost, type GameState } from './state';

/** What a helper does, in one number, e.g. "50% more wood" or "25% more food from fields within 4 tiles". */
export function helpText(helps: HelpDef, era: number): string {
  const { what } = helps;
  const name = what === 'wood' || what === 'stone' ? resourceInfo(what, era).name.toLowerCase() : HELPED_NAMES[what];
  return `${Math.round(helps.bonus * 100)}% more ${name}${helps.radius ? ` within ${helps.radius} tiles` : ''}`;
}

/** What clearing something gives back in a village of `era`, e.g. "+60 🪙 +5 🪵", or '' for nothing. */
export function refundText(refund: Cost, era: number): string {
  return (['coins', 'wood', 'stone'] as const).filter((what) => refund[what] > 0)
    .map((what) => `+${refund[what].toLocaleString('en-US')} ${resourceInfo(what, era).emoji}`).join(' ');
}

/** The buildings that make a resource, in the order of BUILDINGS. Fields make food too, once sown. */
export function makersOf(what: Resource): BuildingKind[] {
  return (Object.keys(BUILDINGS) as BuildingKind[]).filter((kind) => (kind === 'field' ? what === 'food' : BUILDINGS[kind].produce?.gives === what));
}

/** What one villager eats a minute. */
export const EATEN_PER_MINUTE = 60 / EAT_SECONDS;

export interface Flow {
  /** A minute, at the pace of this moment, when everything is brought in as soon as it is ready. */
  income: number;
  /** A minute: what the villagers eat, and the seeds to sow each field again. Building takes the rest. */
  use: number;
}

/** What comes in and goes out of each resource a minute. A building waiting for room in the store counts for nothing. */
export function flows(state: GameState): Record<Resource, Flow> {
  const out = Object.fromEntries(RESOURCES.map((what) => [what, { income: 0, use: 0 }])) as Record<Resource, Flow>;
  out.food.use = state.population * EATEN_PER_MINUTE;
  out.coins.income = taxesPerSecond(state) * 60;
  const moment = momentAt(state);
  for (const b of state.producers) {
    const gives = givesOf(b);
    if (!gives || onWildLand(state, b) || waitsForRoom(state, b)) continue;
    if (b.crop) {
      const crop = CROPS[b.crop.kind];
      // A quicker pace (a tractor) multiplies with the rain, as in `stepHands`.
      const rate = cropGrowthRate(state, b, undefined, moment) + (speedOf(state, b) - 1) * weatherGrowthRate(WEATHER[moment.weather].rain);
      const rounds = (60 * rate) / crop.growTime;
      out.food.income += amountOf(b) * rounds;
      out.coins.use += crop.cost * rounds;
    } else {
      const produce = BUILDINGS[b.kind].produce!;
      const rate = produceRate(produce.boost, moment) + (speedOf(state, b) - 1);
      out[gives].income += (amountOf(b) * 60 * rate) / produce.seconds;
    }
  }
  return out;
}

/** True when the village can pay `cost` within so many minutes, at what comes in now. */
export function payableWithin(state: GameState, cost: Cost & { food?: number }, minutes: number, income = flows(state)): boolean {
  return (['coins', 'food', 'wood', 'stone'] as const).every((what) => (cost[what] ?? 0) - state[what] <= income[what].income * minutes);
}
