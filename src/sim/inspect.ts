// Pure, deterministic details shown when the player taps something in the
// village (villagers, animals, pets, crops, trees, rocks, decor, paths, ponds).
// Nothing here touches the DOM or three.js, and nothing adds saved state.

import {
  BEAUTY_TARGET, BUILDINGS, CITIZEN_HEADS, CROPS, NEED_INFO, NEED_ORDER, NEED_WEIGHTS,
  type AnimalKind, type BuildingKind, type CropKind, type NeedKind, type Trade,
} from './defs';
import { isDecoration } from './categories';
import { cropGrowthRate, within } from './sim';
import {
  cropProgress, cropStage, hash2, isIrrigated, produceProgress, produceReady, refundOf, tileIndex,
  type Building, type Citizen, type GameState,
} from './state';
import { cropPaceNote, momentAt, producePaceNote, produceRate } from './seasons';
import { citizenHead, isChild, wearsJobHead } from './variants';

/** Natural props on owned land whose tap bubble offers one-tap clearing. */
export const CLEARABLE_NATURE: ReadonlySet<BuildingKind> = new Set<BuildingKind>([
  'tree_oak', 'tree_pine', 'tree_birch', 'tree_apple', 'bush', 'rock',
]);

/** True for trees, bushes and rocks that open the clearable nature bubble. */
export function isClearableNature(kind: BuildingKind): boolean {
  return CLEARABLE_NATURE.has(kind);
}

/** True for paths and decorative objects (excluding clearable trees/bushes/rocks). */
export function isDecorOrPath(kind: BuildingKind): boolean {
  if (kind === 'road') return true;
  if (CLEARABLE_NATURE.has(kind)) return false;
  return isDecoration(kind);
}

const VILLAGER_NAMES = [
  'Alder', 'Bram', 'Clara', 'Daisy', 'Eldon', 'Fern', 'Gideon', 'Hazel',
  'Iris', 'Jonas', 'Klara', 'Linden', 'Mabel', 'Nolan', 'Olive', 'Pip',
  'Quinn', 'Rowan', 'Sage', 'Tessa', 'Ursa', 'Verna', 'Wren', 'Yarrow',
  'Bryn', 'Cora', 'Dori', 'Emil', 'Faye', 'Greta', 'Hugo', 'June',
] as const;

const DOG_NAMES = ['Bramble', 'Biscuit', 'Clover', 'Muffin', 'Pepper', 'Pebble', 'Rusty', 'Sprout'] as const;
const CAT_NAMES = ['Marmalade', 'Misty', 'Nutmeg', 'Pippin', 'Saffron', 'Thistle', 'Willow', 'Wisp'] as const;

const TRADE_LABELS: Record<Trade, string> = {
  farmer: 'Farmer',
  baker: 'Baker',
  crafter: 'Crafter',
};

const ANIMAL_LABELS: Record<AnimalKind, { name: string; emoji: string }> = {
  chicken: { name: 'Hen', emoji: '🐔' },
  sheep: { name: 'Sheep', emoji: '🐑' },
  cow: { name: 'Cow', emoji: '🐄' },
};

const POND_LINES = [
  'Small minnows dart beneath the lily pads.',
  'A quiet pond. The ducks seem right at home.',
  'Cool water glints between the reeds.',
  'Carp drift lazily through the shallow edge.',
  'Dragonflies skim over the pond on warm days.',
  'Smooth pebbles lie along the sandy bottom.',
] as const;

export function villagerName(id: number, seed: number): string {
  const index = Math.floor(hash2(id, 17, seed + 503) * VILLAGER_NAMES.length);
  return VILLAGER_NAMES[index]!;
}

export function petName(homeId: number, kind: 'dog' | 'cat', seed: number): string {
  const list = kind === 'dog' ? DOG_NAMES : CAT_NAMES;
  return list[Math.floor(hash2(homeId, kind === 'dog' ? 23 : 29, seed + 521) * list.length)]!;
}

export type AgeGroup = 'Child' | 'Elder' | 'Adult';

export function villagerAgeGroup(c: Citizen): AgeGroup {
  if (isChild(c)) return 'Child';
  if (CITIZEN_HEADS[citizenHead(c.id)] === 'citizen_head_elder') return 'Elder';
  return 'Adult';
}

export function moodLabel(happiness: number): string {
  if (happiness >= 80) return 'Delighted';
  if (happiness >= 60) return 'Content';
  if (happiness >= 40) return 'Okay';
  if (happiness >= 25) return 'Restless';
  return 'Unhappy';
}

export function moodFace(happiness: number): string {
  return happiness >= 80 ? '😄' : happiness >= 60 ? '🙂' : happiness >= 40 ? '😐' : happiness >= 25 ? '🙁' : '😠';
}

export function happierHint(state: GameState, home: Building | undefined): { need: NeedKind | null; text: string } {
  if (!home) {
    return { need: null, text: 'Enjoys strolling through the valley.' };
  }
  let worst: NeedKind | null = null;
  let gap = 0.5;
  for (const need of NEED_ORDER) {
    const missing = NEED_WEIGHTS[need] * (1 - home.needs[need]);
    if (missing > gap) {
      gap = missing;
      worst = need;
    }
  }
  if (!worst) return { need: null, text: 'All needs met — feeling right at home.' };
  if (worst === 'food' && state.population > 0 && state.food < state.population * 3) {
    return { need: 'food', text: 'Wants more food in store (harvest crops).' };
  }
  return { need: worst, text: `Would like ${NEED_INFO[worst].name.toLowerCase()}: ${NEED_INFO[worst].hint}` };
}

export interface VillagerInfo {
  id: number;
  name: string;
  ageGroup: AgeGroup;
  homeName: string;
  job: string;
  happiness: number;
  mood: string;
  moodEmoji: string;
  need: NeedKind | null;
  hint: string;
}

export function villagerInfo(state: GameState, c: Citizen, trades: ReadonlyMap<number, Trade>): VillagerInfo {
  const home = c.home ? state.byId.get(c.home) : undefined;
  const ageGroup = villagerAgeGroup(c);
  const trade = home ? trades.get(home.id) : undefined;
  const hasSchool = state.buildings.some((b) => b.kind === 'school');
  const job = ageGroup === 'Child'
    ? (hasSchool ? 'Pupil' : 'Playing')
    : trade && wearsJobHead(c.id)
      ? TRADE_LABELS[trade]
      : 'Villager';
  const happiness = home ? Math.round(home.happiness) : Math.round(state.happiness);
  const { need, text } = happierHint(state, home);
  return {
    id: c.id,
    name: villagerName(c.id, state.seed),
    ageGroup,
    homeName: home ? BUILDINGS[home.kind].name : 'Wandering',
    job,
    happiness,
    mood: moodLabel(happiness),
    moodEmoji: moodFace(happiness),
    need,
    hint: text,
  };
}

export interface PetInfo {
  homeId: number;
  name: string;
  kind: 'dog' | 'cat';
  label: string;
  emoji: string;
  ownerHome: string;
}

export function petInfo(state: GameState, homeId: number, kind: 'dog' | 'cat'): PetInfo {
  const home = state.byId.get(homeId);
  return {
    homeId,
    name: petName(homeId, kind, state.seed),
    kind,
    label: kind === 'dog' ? 'Dog' : 'Cat',
    emoji: kind === 'dog' ? '🐶' : '🐱',
    ownerHome: home ? BUILDINGS[home.kind].name : 'Village home',
  };
}

export interface AnimalInfo {
  penId: number;
  animal: AnimalKind;
  label: string;
  emoji: string;
  produceName: string;
  produceEmoji: string;
  goods: number;
  food: number;
  ready: boolean;
  progress: number;
  /** Seconds until ready at the pace of this moment (see seasons.ts); Infinity while resting. */
  timeLeft: number;
  /** What the season, weather or hour does to the pace now, e.g. "📉 −20% now · Rain", or ''. */
  pace: string;
}

export function animalInfo(state: GameState, pen: Building): AnimalInfo | null {
  const p = BUILDINGS[pen.kind].produce;
  // Workplaces of the outer regions have no animals to tell of.
  if (!p?.animal) return null;
  const progress = produceProgress(state, pen);
  const ready = produceReady(state, pen);
  const meta = ANIMAL_LABELS[p.animal];
  const moment = momentAt(state);
  return {
    penId: pen.id,
    animal: p.animal,
    label: meta.name,
    emoji: meta.emoji,
    produceName: p.name,
    produceEmoji: p.emoji,
    goods: p.goods,
    food: p.food,
    ready,
    progress,
    timeLeft: ready ? 0 : atPace(p.seconds * (1 - progress), produceRate(p.good, moment)),
    pace: ready ? '' : producePaceNote(p.good, moment),
  };
}

/** Seconds left at a pace (1 as listed): Infinity while it rests. */
function atPace(seconds: number, rate: number): number {
  return rate > 0 ? Math.max(0, seconds / rate) : Infinity;
}

export interface NatureInfo {
  id: number;
  kind: BuildingKind;
  name: string;
  emoji: string;
  wild: boolean;
  cost: number;
  refund: number;
  beauty: number;
  beautyRadius: number;
}

export function natureInfo(state: GameState, b: Building): NatureInfo {
  const def = BUILDINGS[b.kind];
  return {
    id: b.id,
    kind: b.kind,
    name: def.name,
    emoji: def.emoji,
    wild: b.id < state.wildBelow,
    cost: 0,
    refund: refundOf(state, b),
    beauty: def.beauty ?? 0,
    beautyRadius: def.beautyRadius ?? 0,
  };
}

export interface DecorInfo {
  id: number;
  kind: BuildingKind;
  name: string;
  emoji: string;
  isPath: boolean;
  beauty: number;
  beautyRadius: number;
  homesNearby: number;
  /** Up to this many happiness points contributed to each nearby home's comfort need. */
  happinessBoost: number;
  desc: string;
}

export function decorInfo(state: GameState, b: Building): DecorInfo {
  const def = BUILDINGS[b.kind];
  const beauty = def.beauty ?? 0;
  const beautyRadius = def.beautyRadius ?? 0;
  let homesNearby = 0;
  if (beauty > 0 && beautyRadius > 0) {
    for (const h of state.buildings) {
      if (BUILDINGS[h.kind].housing && within(b, h, beautyRadius)) homesNearby++;
    }
  }
  const happinessBoost = beauty > 0
    ? Math.min(NEED_WEIGHTS.beauty, Math.round((beauty / BEAUTY_TARGET) * NEED_WEIGHTS.beauty * 10) / 10)
    : 0;
  return {
    id: b.id,
    kind: b.kind,
    name: def.name,
    emoji: def.emoji,
    isPath: b.kind === 'road',
    beauty,
    beautyRadius,
    homesNearby,
    happinessBoost,
    desc: def.desc,
  };
}

export interface CropInfo {
  id: number;
  crop: CropKind;
  name: string;
  emoji: string;
  stage: 1 | 2 | 3;
  ready: boolean;
  progress: number;
  /** Seconds until ripe at the pace of this moment (see seasons.ts). */
  timeLeft: number;
  /** What the season and weather do to its pace now, e.g. "📈 +15% now · Spring", or ''. */
  pace: string;
  goods: number;
  food: number;
  irrigated: boolean;
  growthRate: number;
}

export function cropInfo(state: GameState, b: Building): CropInfo | null {
  if (b.kind !== 'field' || !b.crop) return null;
  const def = CROPS[b.crop.kind];
  const stage = cropStage(state, b);
  if (stage === 0) return null;
  const progress = cropProgress(state, b);
  const ready = stage === 3;
  const irrigated = isIrrigated(state, b.x, b.y);
  const growthRate = cropGrowthRate(state, b);
  const moment = momentAt(state);
  return {
    id: b.id,
    crop: def.kind,
    name: def.name,
    emoji: def.emoji,
    stage,
    ready,
    progress,
    timeLeft: ready ? 0 : Math.max(0, (def.growTime * (1 - progress)) / growthRate),
    pace: ready ? '' : cropPaceNote(def.kind, moment),
    goods: def.goods,
    food: Math.round(def.food * (1 + state.harvestBonus)),
    irrigated,
    growthRate,
  };
}

export function pondLine(state: GameState, gx: number, gy: number): string {
  const i = tileIndex(gx, gy);
  if (!state.water[i]) return POND_LINES[0]!;
  return POND_LINES[Math.floor(hash2(gx, gy, state.seed + 709) * POND_LINES.length)]!;
}
