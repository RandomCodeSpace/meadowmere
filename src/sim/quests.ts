// A short chain of goals that teaches the game and gives the player direction.

import { BASE_KIND, BUILDINGS, CROPS, ERAS, GOAL_WAIT_MINUTES, GREAT_WORKS, GREAT_WORK_STEPS, GROUPS, GROUP_INFO, LANDMARK_KINDS, LEVEL_OF, OLD_GOALS, PLOT_COUNT, REGION_INFO, SEASON_DAYS, STARS, isKind, type BuildingKind, type GreatWorkKind, type Group, type Region, type StarDef, type TechKind, TECH_ORDER } from './defs';
import { LAST_ERA, upkeepGroup, leftBehind } from './eras';
import { handsFamily, handsOn } from './hands';
import { workError, workStep } from './greatworks';
import { FINISHED, landmarkError, landmarkStep, nextLandmark, restored } from './landmarks';
import { hands } from './research';
import { payableWithin } from './resources';
import { addXp, buildingIndex, defNow, filledCanalCount, improvementCost, landPrice, onWildLand, plotRect, plotsBought, plotsOwned, isRingPlot, isStar, landError, refreshBonuses, regionAt, ringPlotsBought, ringPriceFor, type GameState } from './state';
import { fishKindsCaught } from './water';
import { dayCount } from './weather';
import { withA } from './words';

export interface Quest {
  /** Never changes and is never reused: saves remember the current goal by it. */
  id: string;
  text: string;
  reward: number;
  /** Wood that comes with the coins: a welcome before the first building that asks for a lot of it. */
  wood?: number;
  /** The building the goal asks for, when it asks for one built. */
  building?: BuildingKind;
  /** The building the goal asks to improve once, by the first kind of its family. */
  improve?: BuildingKind;
  /** For a goal of reaching an era: which (see `eraGoal`). */
  era?: number;
  /** For a step on the way to an era, the coins saved for its hall: which era. */
  saves?: number;
  /** For a goal of bringing a group of buildings up to date before the hall is raised: which. */
  group?: Group;
  /** The technology a goal asks the player to use, learned at the school. */
  tech?: TechKind;
  /** A goal of restoring landmarks. Never two at once: none is brought forward (see `goalIndex`). */
  landmark?: boolean;
  /** The Great Work a goal asks for: one of the goals of `landmark`. */
  work?: GreatWorkKind;
  /** True while the goal is still out of reach: the ones after it come up first (see `goalIndex`). Never asked once the goal is done. */
  waits?(state: GameState): boolean;
  /** It never comes up, and no other goal waits for it: it is paid as a surprise (see `byAndBy`). */
  quiet?: boolean;
  /** Once it has come up no goal that waited comes before it: what is saved for it is not spent on another. */
  stays?: boolean;
  /** One that waits steps back even when it had come up, and comes back when it no longer waits. */
  steps?: boolean;
  /** [current, target] */
  progress(state: GameState): [number, number];
}

/** Buildings of `kind`, counting any improved since (a covered market is still a market). */
function count(state: GameState, kind: BuildingKind): number {
  return buildingIndex(state).baseCounts[BASE_KIND[kind]] ?? 0;
}

/** 1 when a building of `kind` has been improved, 0 when none has. */
function improved(state: GameState, kind: BuildingKind): number {
  for (const b of state.buildings) if (isKind(b.kind, kind) && LEVEL_OF[b.kind] > 1) return 1;
  return 0;
}

/** Homes of any size. */
function homes(state: GameState): number {
  return buildingIndex(state).homes.length;
}

/** Buildings of `kind` on the player's own land: wild berry bushes in the forest do not count. */
function owned(state: GameState, kind: BuildingKind): number {
  const idx = buildingIndex(state);
  if ((idx.baseCounts[BASE_KIND[kind]] ?? 0) === 0) return 0;
  let n = 0;
  for (const b of state.buildings) if (isKind(b.kind, kind) && !onWildLand(state, b)) n++;
  return n;
}

/** The regions of the outer ring in which the player owns at least one plot (a corner plot counts for the region at its middle). */
export function regionsOwned(state: GameState): Set<Exclude<Region, 'valley'>> {
  const out = new Set<Exclude<Region, 'valley'>>();
  for (let plot = 0; plot < PLOT_COUNT; plot++) {
    if (!state.owned[plot]) continue;
    const r = plotRect(plot);
    const region = regionAt(r.x + Math.floor(r.w / 2), r.y + Math.floor(r.h / 2));
    if (region !== 'valley') out.add(region);
  }
  return out;
}

/** Fields given a crop to keep, sown again by the seed drill. */
function assigned(state: GameState): number {
  let n = 0;
  if (hands(state, 'sow')) for (const b of buildingIndex(state).producers) if (isKind(b.kind, 'field') && b.assign) n++;
  return n;
}

/** Pens and ponds whose batches the herders collect. */
function herded(state: GameState): number {
  let n = 0;
  for (const b of buildingIndex(state).producers) if (handsFamily(b.kind) === 'pens' && handsOn(state, b)) n++;
  return n;
}

/** True while saving for a better school would take longer than `GOAL_WAIT_MINUTES`, at what comes in now. */
function schoolFarOff(state: GameState): boolean {
  const school = buildingIndex(state).schools[0];
  if (!school || school.improvement) return false;
  return !payableWithin(state, improvementCost(state, school.kind), GOAL_WAIT_MINUTES);
}

/** True while saving for a building of `kind` would take longer than `GOAL_WAIT_MINUTES`. */
function farOff(state: GameState, kind: BuildingKind): boolean {
  const { cost, wood = 0, stone = 0 } = defNow(state, kind);
  return !payableWithin(state, { coins: cost, wood, stone }, GOAL_WAIT_MINUTES);
}

/** The same for the next plot of land. */
const landFarOff = (state: GameState): boolean => !payableWithin(state, { coins: landPrice(state), wood: 0, stone: 0 }, GOAL_WAIT_MINUTES);

/** The same for the first plot of the outer regions, with the plot on the way to it when none lies beside the player's land. */
function wildsFarOff(state: GameState): boolean {
  let near = false;
  for (let plot = 0; plot < PLOT_COUNT && !near; plot++) near = isRingPlot(plot) && [null, 'coins'].includes(landError(state, plot));
  const coins = ringPriceFor(ringPlotsBought(state)) + (near ? 0 : landPrice(state));
  return !payableWithin(state, { coins, wood: 0, stone: 0 }, GOAL_WAIT_MINUTES);
}

/** True until the player has land in any of the outer regions. */
const noWilds = (state: GameState): boolean => regionsOwned(state).size === 0;

/** So many plots of land, one after another: the goals after it come up while the coins for the next are far off. */
function landGoal(plots: number, reward: number): Quest {
  return { id: `land${plots}`, text: `Own ${plots} plots of land`, reward, waits: landFarOff, steps: true, progress: (s) => [Math.min(plotsOwned(s), plots), plots] };
}

/** True while the school is finding out a key technology the next hall asks for. */
function learningKey(state: GameState): boolean {
  return !!state.research && leftBehind(state).find((g) => g.group === 'research')!.techs.includes(state.research.tech);
}

/** True while there is nothing to bring to a landmark. */
function landmarkFarOff(state: GameState): boolean {
  const kind = nextLandmark(state);
  return !kind || landmarkError(state, kind) !== null;
}

/** The first landmark, step by step; later goals count whole ones. */
function landmarkGoal(count: number, reward: number): Quest {
  const first = count === 1;
  return {
    id: `landmark${count}`, reward, landmark: true, steps: true, waits: landmarkFarOff,
    text: first ? 'Restore an old place' : `Restore ${count} old places`,
    progress: (s) => {
      if (!first) return [Math.min(restored(s), count), count];
      return [Math.max(0, ...LANDMARK_KINDS.filter((k) => k !== 'old_lighthouse').map((k) => landmarkStep(s, k))), FINISHED];
    },
  };
}

/** Every landmark there is. The lighthouse of an old village, which was never a ruin to it, counts as done. */
const everyLandmark: Quest = {
  id: 'landmarks_all', reward: 40000, landmark: true, steps: true, waits: landmarkFarOff, text: 'Restore every old place',
  progress: (s) => [LANDMARK_KINDS.filter((k) => landmarkStep(s, k) === FINISHED).length, LANDMARK_KINDS.length],
};

/** A Great Work, step by step. It comes up while something can be brought to it, or a place chosen. */
function workGoal(kind: GreatWorkKind, reward: number): Quest {
  return {
    id: `work_${kind}`, reward, landmark: true, steps: true, work: kind, text: `Build the ${GREAT_WORKS[kind].name}`,
    waits: (s) => { const why = workError(s, kind); return why !== null && why !== 'place'; },
    progress: (s) => [workStep(s, kind), GREAT_WORK_STEPS],
  };
}

/** The goal of reaching an era: raise the town hall to it. */
function eraGoal(id: string, era: number, reward: number): Quest {
  const def = ERAS[era]!;
  return {
    id, reward, era, text: `Become ${withA(def.name)}: raise the ${BUILDINGS[def.hall].name}`,
    progress: (s) => [Math.min(s.era, era), era],
  };
}

/** A step on the way to the hall of `era`: so many of its coins are there. */
function saveGoal(era: number, coins: number, reward: number): Quest {
  return {
    id: `save_${coins}`, reward, saves: era, text: `Save ${coins.toLocaleString('en-US')} coins for the new hall`,
    progress: (s) => [s.era >= era ? coins : Math.min(Math.floor(s.coins), coins), coins],
  };
}

/**
 * The goals before the town hall can be raised from `era`: bring each group of
 * buildings up to date that the era has improvements for, and learn its key
 * technologies, so that the hall's
 * list holds no surprise. Worked out from the chains in defs.ts.
 */
function readyGoals(era: number): Quest[] {
  const opens = (group: Group): boolean => group === 'research' || Object.values(BUILDINGS).some((d) =>
    d.improve && d.era === era && upkeepGroup(d.kind) === group);
  return GROUPS.filter(opens).map((group): Quest => ({
    // While the school teaches one of them there is nothing to do for it: the goals after it come up until the school is free.
    ...(group === 'research' ? { waits: learningKey, steps: true } : {}),
    id: `ready_${group}_${era}`, group, text: `${GROUP_INFO[group].goal} for the ${ERAS[era + 1]!.name}`, reward: 100 * (era + 1),
    progress: (s) => {
      if (s.era > era) return [1, 1];
      const { ready, total } = leftBehind(s).find((g) => g.group === group)!;
      return [ready, Math.max(1, total)];
    },
  }));
}

/** The goal of a star for the town hall. The next one comes up while this is far off. */
function starGoal({ id, text, ask, need, reward }: StarDef): Quest {
  const have = (s: GameState): number => (ask === 'level' ? s.level : ask === 'fish' ? fishKindsCaught(s) : s.stats.filled);
  if (ask !== 'best') return { id, text, reward, waits: (s) => have(s) < need * 0.8, progress: (s) => [Math.min(have(s), need), need] };
  return {
    id, text, reward,
    progress: (s) => {
      const groups = leftBehind(s);
      const total = groups.reduce((sum, g) => sum + g.total, 0);
      return s.era < LAST_ERA ? [0, Math.max(1, total)] : [groups.reduce((sum, g) => sum + g.ready, 0), Math.max(1, total)];
    },
  };
}

/**
 * What a player does all the time, paid for now and then while they save for something. It never comes up, so the goal they
 * save for stays in sight: this pays as a surprise.
 */
function byAndBy(id: string, text: string, reward: number, need: number, have: (state: GameState) => number): Quest {
  return { id, text, reward, quiet: true, progress: (s) => [Math.min(have(s), need), need] };
}

export const QUESTS: Quest[] = [
  { id: 'cottage', building: 'cottage', text: 'Build a cottage', reward: 40, progress: (s) => [Math.min(homes(s), 1), 1] },
  { id: 'well', building: 'well', text: 'Dig a well nearby', reward: 40, progress: (s) => [count(s, 'well'), 1] },
  { id: 'field', building: 'field', text: 'Lay out a field', reward: 30, progress: (s) => [count(s, 'field'), 1] },
  { id: 'plant', text: 'Plant wheat in the field', reward: 20, progress: (s) => [Math.min(s.stats.planted, 1), 1] },
  { id: 'harvest1', text: 'Harvest your first crop', reward: 50, progress: (s) => [Math.min(s.stats.harvested, 1), 1] },
  { id: 'pop4', text: 'Welcome 4 villagers', reward: 50, progress: (s) => [Math.min(s.population, 4), 4] },
  { id: 'fields3', building: 'field', text: 'Have 3 fields', reward: 40, progress: (s) => [Math.min(owned(s, 'field'), 3), 3] },
  // It asked for ten once; the id stays, for the saves that stand on it.
  { id: 'harvest10', text: 'Harvest 6 crops', reward: 50, progress: (s) => [Math.min(s.stats.harvested, 6), 6] },
  { id: 'order1', text: "Grant a villager's wish", reward: 80, progress: (s) => [Math.min(s.stats.filled, 1), 1] },
  { id: 'pop8', text: 'Grow to 8 villagers', reward: 80, progress: (s) => [Math.min(s.population, 8), 8] },
  { id: 'market', building: 'market', text: 'Open a market', reward: 80, progress: (s) => [count(s, 'market'), 1] },
  { id: 'coop', building: 'coop', text: 'Build a chicken coop', reward: 60, progress: (s) => [count(s, 'coop'), 1] },
  // It asked for four that grow at the same time once: with quick wheat and few taps they never did.
  { id: 'fields4', building: 'field', text: 'Have 4 fields', reward: 60, progress: (s) => [Math.min(owned(s, 'field'), 4), 4] },
  // Life on the water, introduced a little at a time. Early, because from then on there is always a fish to look out for;
  // but not before the market and the coop, whose coins it would take.
  { id: 'fish1', text: 'Catch a fish from a jetty', reward: 120, progress: (s) => [Math.min(s.waterside.caught, 1), 1] },
  { id: 'pop12', text: 'Grow to 12 villagers', reward: 80, progress: (s) => [Math.min(s.population, 12), 12] },
  // The crop that thrives in the first spring, by its name (it asked for any crop in its season once; the id stays).
  { id: 'harvest_season', text: `Harvest ${CROPS.potato.name.toLowerCase()}`, reward: 120, progress: (s) => [Math.min(s.stats.potatoes, 1), 1] },
  // One coop takes a while for it: it comes up when most of it is done.
  { id: 'collect5', text: 'Collect from your animals 5 times', reward: 150, waits: (s) => s.stats.collected < 4, progress: (s) => [Math.min(s.stats.collected, 5), 5] },
  { id: 'land1', text: 'Buy a plot of wild land', reward: 150, waits: landFarOff, progress: (s) => [Math.min(plotsBought(s), 1), 1] },
  {
    id: 'happy80', text: 'Reach 80% happiness with 16 villagers', reward: 200,
    progress: (s) => [s.population >= 16 ? Math.min(Math.round(s.happiness), 80) : 0, 80],
  },
  // Wood and stone: a lodge before the first building that takes wood, a stone yard once the village opens it.
  { id: 'woodcutter', building: 'woodcutter_lodge', text: "Build a woodcutter's lodge", reward: 120, progress: (s) => [count(s, 'woodcutter_lodge'), 1] },
  // The school, early: what it teaches takes time, and the first hall raised asks for the key skills.
  { id: 'school1', building: 'school', text: 'Build a school', reward: 100, progress: (s) => [Math.min(count(s, 'school'), 1), 1] },
  { id: 'research1', text: 'Research something at the school', reward: 240, wood: 12, progress: (s) => [Math.min(s.known.size, 1), 1] },
  { id: 'barn', building: 'barn', text: 'Build a barn', reward: 200, stays: true, progress: (s) => [count(s, 'barn'), 1] },
  { id: 'orders10', text: 'Grant 10 wishes', reward: 250, waits: (s) => s.stats.filled < 7, progress: (s) => [Math.min(s.stats.filled, 10), 10] },
  // The coins for the first hall and the better school take a while to come in: no more than about seven minutes without a reward.
  byAndBy('orders15', 'Grant 15 wishes', 50, 15, (s) => s.stats.filled),
  byAndBy('harvest100', 'Harvest 100 crops', 100, 100, (s) => s.stats.harvested),
  byAndBy('collect30', 'Collect from your animals 30 times', 75, 30, (s) => s.stats.collected),
  byAndBy('orders25', 'Grant 25 wishes', 25, 25, (s) => s.stats.filled),
  byAndBy('collect40', 'Collect from your animals 40 times', 50, 40, (s) => s.stats.collected),
  byAndBy('collect60', 'Collect from your animals 60 times', 25, 60, (s) => s.stats.collected),
  ...readyGoals(0),
  // Its coins take a player who is slow half an hour: steps on the way, for a part of its reward.
  ...[350, 700, 1050, 1400].map((coins) => saveGoal(1, coins, 25)),
  eraGoal('village', 1, 300),
  // And now? One thing after another that a new village can do at once, cheap and dear in turn. The lodge early: a young village is short of wood.
  { id: 'home2', improve: 'cottage', text: 'Improve a cottage', reward: 250, progress: (s) => [Math.min(s.stats.upgraded, 1), 1] },
  landmarkGoal(1, 300),
  { id: 'stoneyard', building: 'stonecutter_yard', text: 'Build a stone yard', reward: 150, progress: (s) => [count(s, 'stonecutter_yard'), 1] },
  { id: 'lodge2', improve: 'woodcutter_lodge', text: "Improve the woodcutter's lodge", reward: 150, progress: (s) => [improved(s, 'woodcutter_lodge'), 1] },
  { id: 'canal', building: 'canal', text: 'Start a canal beside water', reward: 160, progress: (s) => [Math.min(filledCanalCount(s), 1), 1] },
  { id: 'pop32', text: 'Grow to 32 villagers', reward: 150, progress: (s) => [Math.min(s.population, 32), 32] },
  // First thing in a village, as soon as it is nearly paid for: its skills take a while to find out, and later goals ask for one of them.
  { id: 'school', improve: 'school', text: 'Improve the school', reward: 350, waits: schoolFarOff, progress: (s) => [improved(s, 'school'), 1] },
  { id: 'windmill', building: 'windmill', text: 'Build a windmill', reward: 250, waits: (s) => farOff(s, 'windmill'), progress: (s) => [count(s, 'windmill'), 1] },
  { id: 'sawmill', building: 'sawmill', text: 'Build a sawmill', reward: 200, progress: (s) => [count(s, 'sawmill'), 1] },
  { id: 'workshop', building: 'workshop', text: 'Build a workshop', reward: 175, progress: (s) => [count(s, 'workshop'), 1] },
  { id: 'duckhouse', building: 'duck_house', text: 'Build a duck house by the water', reward: 200, progress: (s) => [count(s, 'duck_house'), 1] },
  // What the school teaches, put to use: a field that sows itself, then pens that are collected without a tap.
  { id: 'assign', tech: 'seed_drill', text: 'Assign a crop to a field', reward: 300, steps: true, waits: (s) => !!s.research, progress: (s) => [Math.min(assigned(s), 1), 1] },
  // The seasons, once the player has seen one turn into the next: each crop thrives in its own (see CROP_SEASONS).
  { id: 'harvest_season10', text: 'Harvest 10 crops grown in their season', reward: 400, waits: (s) => dayCount(s) < SEASON_DAYS, progress: (s) => [Math.min(s.stats.seasonal, 10), 10] },
  landGoal(6, 150),
  landGoal(7, 150),
  landGoal(8, 200),
  { id: 'bakery', building: 'bakery', text: 'Build a bakery', reward: 250, progress: (s) => [count(s, 'bakery'), 1] },
  { id: 'tavern', building: 'tavern', text: 'Open a tavern', reward: 400, progress: (s) => [count(s, 'tavern'), 1] },
  { id: 'fishbook4', text: 'Catch 4 kinds of fish for the fish book', reward: 400, waits: (s) => fishKindsCaught(s) < 3, progress: (s) => [Math.min(fishKindsCaught(s), 4), 4] },
  { id: 'lanterns', text: 'Watch the villagers float lanterns', reward: 350, progress: (s) => [Math.min(s.waterside.lanternNights, 1), 1] },
  {
    // Not before most of them live here: until then it only stands in the way.
    id: 'happy90', text: 'Reach 90% happiness with 40 villagers', reward: 1000, waits: (s) => s.population < 38,
    progress: (s) => [s.population >= 40 ? Math.min(Math.round(s.happiness), 90) : 0, 90],
  },
  // The outer regions, one after another, in the order they unlock.
  { id: 'wilds', text: 'Buy land in the outer wilds', reward: 800, steps: true, waits: wildsFarOff, progress: (s) => [Math.min(regionsOwned(s).size, 1), 1] },
  { id: 'forager', building: 'forager_hut', text: `Build a forager's hut in the ${REGION_INFO.forest.name}`, reward: 500, waits: noWilds, progress: (s) => [Math.min(owned(s, 'forager_hut'), 1), 1] },
  { id: 'fishing', building: 'fishing_dock', text: 'Build a fishing dock by the water', reward: 700, waits: noWilds, progress: (s) => [Math.min(owned(s, 'fishing_dock'), 1), 1] },
  ...readyGoals(1),
  eraGoal('town', 2, 800),
  // Bigger works on the water, which open with the town.
  { id: 'boathouse', building: 'boathouse', text: 'Build a boathouse by the water', reward: 450, progress: (s) => [count(s, 'boathouse'), 1] },
  { id: 'watermill', building: 'water_mill', text: `Build a water mill on the ${REGION_INFO.river.name}`, reward: 900, progress: (s) => [Math.min(owned(s, 'water_mill'), 1), 1] },
  { id: 'autocollect', tech: 'herders', text: 'Have a pen with automatic collection', reward: 600, progress: (s) => [Math.min(herded(s), 1), 1] },
  { id: 'quarry', building: 'quarry', text: `Open a quarry in the ${REGION_INFO.hills.name}`, reward: 900, progress: (s) => [Math.min(owned(s, 'quarry'), 1), 1] },
  landmarkGoal(3, 900),
  ...readyGoals(2),
  eraGoal('market_town', 3, 1500),
  { id: 'clocktower', building: 'clock_tower', text: 'Build a clock tower', reward: 900, progress: (s) => [count(s, 'clock_tower'), 1] },
  { id: 'caravan', building: 'caravan_stop', text: `Build a caravan stop on the ${REGION_INFO.road.name}`, reward: 1000, progress: (s) => [Math.min(owned(s, 'caravan_stop'), 1), 1] },
  { id: 'caravan1', text: "Fill a caravan's order", reward: 800, progress: (s) => [Math.min(s.stats.caravans, 1), 1] },
  landmarkGoal(5, 1800),
  { id: 'mine', building: 'mine', text: 'Dig a mine in the hills', reward: 1500, progress: (s) => [Math.min(owned(s, 'mine'), 1), 1] },
  { id: 'regions4', text: 'Own land in all four regions', reward: 2500, progress: (s) => [regionsOwned(s).size, 4] },
  ...readyGoals(3),
  // Near the end, because the merchant comes only every hour or two: it never holds up another goal.
  { id: 'merchant', text: 'Trade with the travelling merchant', reward: 300, progress: (s) => [Math.min(s.stats.traded, 1), 1] },
  // Last of those from before there were seven ages, so a village that had finished every goal then goes on from here.
  eraGoal('city', 4, 5000),
  { id: 'statue', building: 'statue', text: `Raise the ${BUILDINGS.statue.name.toLowerCase()} of the founders`, reward: 4000, progress: (s) => [Math.min(count(s, 'statue'), 1), 1] },
  workGoal('tower_of_light', 10000),
  { id: 'skills26', text: 'Know 26 skills', reward: 6000, waits: (s) => s.known.size < 25, progress: (s) => [Math.min(s.known.size, 26), 26] },
  { id: 'pop190', text: 'Grow to 190 villagers', reward: 8000, progress: (s) => [Math.min(s.population, 190), 190] },
  landmarkGoal(8, 7000),
  { id: 'fishbook8', text: 'Catch 8 kinds of fish for the fish book', reward: 6000, waits: (s) => fishKindsCaught(s) < 7, progress: (s) => [Math.min(fishKindsCaught(s), 8), 8] },
  { id: 'land24', text: 'Own 24 plots of land', reward: 8000, progress: (s) => [Math.min(plotsOwned(s), 24), 24] },
  ...readyGoals(4),
  eraGoal('green_city', 5, 12000),
  workGoal('wind_garden', 20000),
  { id: 'skills32', text: 'Know 32 skills', reward: 12000, waits: (s) => s.known.size < 31, progress: (s) => [Math.min(s.known.size, 32), 32] },
  { id: 'pop230', text: 'Grow to 230 villagers', reward: 15000, progress: (s) => [Math.min(s.population, 230), 230] },
  { id: 'caravans12', text: "Fill 12 caravans' orders", reward: 12000, waits: (s) => s.stats.caravans < 11, progress: (s) => [Math.min(s.stats.caravans, 12), 12] },
  { id: 'land36', text: 'Own 36 plots of land', reward: 15000, progress: (s) => [Math.min(plotsOwned(s), 36), 36] },
  ...readyGoals(5),
  eraGoal('sky_city', 6, 30000),
  workGoal('sky_lift', 40000),
  { id: 'skills42', text: 'Know every skill', reward: 40000, waits: (s) => s.known.size < TECH_ORDER.length - 1, progress: (s) => [Math.min(s.known.size, TECH_ORDER.length), TECH_ORDER.length] },
  { id: 'pop300', text: 'Grow to 300 villagers', reward: 40000, progress: (s) => [Math.min(s.population, 300), 300] },
  everyLandmark,
  // The time after the last age: stars for the town hall.
  ...STARS.map(starGoal),
];

/** The era whose hall a goal is about: raising it, or saving for it. */
export const hallOf = (quest: Quest | undefined): number | undefined => quest?.era ?? quest?.saves;

/** True while the goal being worked on is reaching the next era. */
export function isEraGoal(state: GameState): boolean {
  return hallOf(QUESTS[goalIndex(state)]) !== undefined;
}

/** What a save stores for the goal the player is working on. */
export function questId(state: GameState): string {
  return QUESTS[state.quest]?.id ?? DONE;
}

const DONE = 'done';

/** True when `id` names a current goal or the finished marker. */
export function isKnownQuestId(id: string): boolean {
  return id === DONE || Object.hasOwn(OLD_GOALS, id) || QUESTS.some((q) => q.id === id);
}

// Saves made before goals had ids stored a position in the list as it was at
// the time. These are those lists, oldest first; which one applies shows in
// which counters the save has.
const ORIGINAL = [
  'cottage', 'well', 'field', 'plant', 'harvest1', 'pop4', 'harvest10', 'pop8', 'market', 'fields4',
  'happy80', 'barn', 'pop24', 'windmill', 'harvest60', 'tavern', 'happy90',
];
const WITH_UPGRADES = [...ORIGINAL.slice(0, 12), 'upgrade', ...ORIGINAL.slice(12)];
/** The goals of the outer regions, which came in after trading, between 'happy90' and 'merchant'. */
const REGION_GOALS = ['wilds', 'forager', 'fishing', 'quarry', 'caravan', 'caravan1', 'mine', 'regions4'];
const WITH_ANIMALS = [
  ...WITH_UPGRADES.slice(0, 9), 'coop', 'fields4', 'collect5', ...WITH_UPGRADES.slice(10),
];

/**
 * Where a village that had finished every goal in `known` goes on: the first
 * goal it has never seen that comes after the last one it knew. Goals added in
 * between are skipped, because the goals after them were finished already and
 * must not come round (and pay) again.
 */
function afterFinished(known: readonly string[]): number {
  let last = -1;
  for (let i = 0; i < QUESTS.length; i++) if (known.includes(QUESTS[i]!.id)) last = i;
  for (let i = last + 1; i < QUESTS.length; i++) if (!known.includes(QUESTS[i]!.id)) return i;
  return QUESTS.length;
}

/**
 * Where in today's list of goals a saved village is. `id` is what newer saves
 * store; `position` and the counters are all that older saves have. Goals
 * added to the game before the saved one are skipped; goals added after it
 * come up in their turn, and a village that had finished every goal it knew
 * moves on to the first new one after them (see `afterFinished`).
 */
export function questFromSave(
  id: unknown, position: unknown,
  stats: { upgraded?: unknown; collected?: unknown; filled?: unknown; caravans?: unknown } | undefined,
): number {
  const indexOf = (goal: string): number => QUESTS.findIndex((q) => q.id === goal);
  // A village saved on the merchant goal before the outer regions came has
  // finished none of the region goals, which now come before it: it starts on
  // them, and the merchant waits at the end as before.
  if (id === 'merchant' && stats?.caravans === undefined) return indexOf(REGION_GOALS[0]!);
  if (typeof id === 'string') {
    // A village saved before trading had finished the goals it knew then, not the trading ones.
    if (id === DONE) return stats?.filled !== undefined ? QUESTS.length : afterFinished(WITH_ANIMALS);
    const found = indexOf(OLD_GOALS[id] ?? id);
    if (found >= 0) return found;
  }
  if (typeof position !== 'number' || !Number.isFinite(position) || position <= 0) return 0;
  const known = stats?.collected !== undefined ? WITH_ANIMALS : stats?.upgraded !== undefined ? WITH_UPGRADES : ORIGINAL;
  const goal = known[Math.floor(position)];
  if (goal !== undefined) return Math.max(0, indexOf(OLD_GOALS[goal] ?? goal));
  return afterFinished(known);
}

/**
 * Goals that came before the Town goal until their buildings opened only in a
 * town, and where a village saved on one of them then goes on from: the goal
 * after the last one it had finished, in today's order. The boathouse goal came
 * after the fish book (the lantern goal is next today); the water mill goal
 * after the fishing dock (the Town goal is next).
 */
const MOVED_PAST_TOWN: Readonly<Record<string, string>> = { boathouse: 'lanterns', watermill: 'town' };

/**
 * Where a loaded village in `era` goes on from, given the goal its save named.
 * Today a village reaches those goals only once it is a town; a village on one
 * of them that is not a town yet was saved when they came earlier.
 */
export function questInEra(quest: number, era: number): number {
  const moved = MOVED_PAST_TOWN[QUESTS[quest]?.id ?? ''];
  if (moved === undefined || era >= QUESTS.find((q) => q.id === 'town')!.era!) return quest;
  return QUESTS.findIndex((q) => q.id === moved);
}

/** True when a goal has all it asks for. */
function done(state: GameState, quest: Quest): boolean {
  const [current, target] = quest.progress(state);
  return current >= target;
}

/**
 * The goal the player is on: the first that is not paid (`state.quest`), or
 * while that one waits (`Quest.waits`) the next that does not. A goal that has
 * come up stays up, unless it is one that steps back (`Quest.steps`: a landmark,
 * while its workers are busy; the key skills, while the school teaches one). A goal of using a technology is never brought
 * forward past the school's, which it builds on; a second landmark never past the first.
 * One that `stays` keeps its place until it is done.
 * One that is done never waits: it comes up to be paid. When all of them wait, it is the first that does, a landmark last.
 */
export function goalIndex(state: GameState): number {
  const up = QUESTS[state.goalUp];
  if (up?.stays && state.goalUp > state.quest && !state.goalsPaid.includes(up.id)) return state.goalUp;
  let landmark = false;
  let other = false;
  let first = -1;
  for (let i = state.quest; i < QUESTS.length; i++) {
    const q = QUESTS[i]!;
    if (other && q.tech) break;
    if (state.goalsPaid.includes(q.id) || ((q.quiet || (landmark && q.landmark)) && !done(state, q))) continue;
    if (!q.waits || (state.goalUp === i && !q.steps) || !q.waits(state) || done(state, q)) return i;
    if (first < 0 || QUESTS[first]!.landmark) first = i;
    if (q.landmark) landmark = true;
    else other = true;
  }
  return first < 0 ? state.quest : first;
}

export function currentQuest(state: GameState): { quest: Quest; current: number; target: number } | null {
  const quest = QUESTS[goalIndex(state)];
  if (!quest) return null;
  const [current, target] = quest.progress(state);
  return { quest, current, target };
}

/** Pays a goal that is done, once. */
function pay(state: GameState, quest: Quest): void {
  state.coins += quest.reward;
  state.wood += quest.wood ?? 0;
  state.goalsPaid.push(quest.id);
  state.events.push({ type: 'quest', text: quest.text, reward: quest.reward, wood: quest.wood ?? 0 });
  addXp(state, Math.round(quest.reward / 10));
  if (isStar(quest.id)) refreshBonuses(state);
}

export function checkQuests(state: GameState): void {
  // An age is paid the moment its hall stands, whatever goal is up then.
  for (let i = state.quest; i < QUESTS.length; i++) {
    const quest = QUESTS[i]!;
    if (quest.era !== undefined && state.era >= quest.era && !state.goalsPaid.includes(quest.id)) pay(state, quest);
  }
  for (;;) {
    // Never paid twice: a goal brought forward, or one the list moved after where the village had got to, is passed over.
    while (state.quest < QUESTS.length && state.goalsPaid.includes(QUESTS[state.quest]!.id)) state.quest++;
    const index = goalIndex(state);
    state.goalUp = index;
    const quest = QUESTS[index];
    if (!quest || !done(state, quest)) return;
    if (index === state.quest) state.quest++;
    pay(state, quest);
  }
}

/**
 * The school goal came after the tavern goal until there was research. A
 * village saved before that on a goal between the two places (`quest`) goes
 * back to it, so that its reward is not lost; the goals after it that the
 * village had finished are paid already. Null when `quest` is not one of them.
 */
export function backToSchoolGoal(quest: number): { quest: number; paid: string[] } | null {
  const at = (id: string): number => QUESTS.findIndex((q) => q.id === id);
  const school = at('school');
  if (quest <= school || quest > at('tavern')) return null;
  return { quest: school, paid: QUESTS.slice(school + 1, quest).map((q) => q.id) };
}

/** What a save stores of the goals paid: those from the current goal on (every goal before it is paid). */
export function paidAhead(state: GameState): string[] {
  const before = new Set(QUESTS.slice(0, state.quest).map((q) => q.id));
  return state.goalsPaid.filter((id) => !before.has(id));
}

/**
 * Goals that came after the boathouse goal until it moved after the Town goal
 * (the water mill goal moved with it): a village saved on one of them then had
 * been paid for the boathouse goal.
 */
const AFTER_OLD_BOATHOUSE: readonly string[] = ['lanterns', 'happy90', 'wilds', 'forager', 'fishing', 'watermill'];

/**
 * The goals a loaded village has been paid for: every goal before the one it
 * goes on from (`quest`), and those after it that its save names (`ahead`). A
 * save from before rewards were recorded names none: it was made with the list
 * as it was then (`saved` is the goal it was on), so one saved past where the
 * boathouse goal used to come counts that goal paid. (A village saved there in
 * the short while the moved list was out without this record loses that
 * reward rather than risk it being paid twice.)
 */
export function goalsPaidOnLoad(quest: number, ahead: readonly string[] | undefined, saved: unknown): string[] {
  const paid = QUESTS.slice(0, quest).map((q) => q.id);
  const more = ahead ?? (typeof saved === 'string' && AFTER_OLD_BOATHOUSE.includes(saved) ? ['boathouse'] : []);
  for (const id of more) if (!paid.includes(id)) paid.push(id);
  // Who had the coins of an age before there were steps on the way to its hall had those of the steps with them.
  const ages = new Set(QUESTS.filter((q) => q.era !== undefined && paid.includes(q.id)).map((q) => q.era));
  for (const q of QUESTS) if (ages.has(q.saves) && q.saves !== undefined && !paid.includes(q.id)) paid.push(q.id);
  return paid;
}
