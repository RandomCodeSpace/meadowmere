// A short chain of goals that teaches the game and gives the player direction.

import { BUILDINGS, type BuildingKind } from './defs';
import { addXp, type GameState } from './state';

export interface Quest {
  text: string;
  reward: number;
  /** [current, target] */
  progress(state: GameState): [number, number];
}

function count(state: GameState, ...kinds: BuildingKind[]): number {
  let n = 0;
  for (const b of state.buildings) if (kinds.includes(b.kind)) n++;
  return n;
}

/** Homes of any size. */
function homes(state: GameState): number {
  let n = 0;
  for (const b of state.buildings) if (BUILDINGS[b.kind].housing) n++;
  return n;
}

/** Fields with a crop in them, ripe or not. */
function growing(state: GameState): number {
  let n = 0;
  for (const b of state.buildings) if (b.crop) n++;
  return n;
}

export const QUESTS: Quest[] = [
  { text: 'Build a cottage', reward: 40, progress: (s) => [Math.min(homes(s), 1), 1] },
  { text: 'Dig a well near the cottage', reward: 40, progress: (s) => [count(s, 'well'), 1] },
  { text: 'Lay out a field', reward: 30, progress: (s) => [count(s, 'field'), 1] },
  { text: 'Plant wheat in the field', reward: 20, progress: (s) => [Math.min(s.stats.planted, 1), 1] },
  { text: 'Harvest your first crop', reward: 50, progress: (s) => [Math.min(s.stats.harvested, 1), 1] },
  { text: 'Welcome 4 villagers', reward: 80, progress: (s) => [Math.min(s.population, 4), 4] },
  { text: 'Harvest 10 crops', reward: 80, progress: (s) => [Math.min(s.stats.harvested, 10), 10] },
  { text: 'Grow to 8 villagers', reward: 120, progress: (s) => [Math.min(s.population, 8), 8] },
  { text: 'Open a market', reward: 150, progress: (s) => [count(s, 'market'), 1] },
  { text: 'Build a chicken coop', reward: 120, progress: (s) => [count(s, 'coop'), 1] },
  { text: 'Have 4 fields growing', reward: 120, progress: (s) => [Math.min(growing(s), 4), 4] },
  { text: 'Collect from your animals 5 times', reward: 150, progress: (s) => [Math.min(s.stats.collected, 5), 5] },
  {
    text: 'Reach 80% happiness with 12 villagers', reward: 300,
    progress: (s) => [s.population >= 12 ? Math.min(Math.round(s.happiness), 80) : 0, 80],
  },
  { text: 'Build a barn', reward: 200, progress: (s) => [count(s, 'barn'), 1] },
  { text: 'Upgrade a cottage', reward: 250, progress: (s) => [Math.min(s.stats.upgraded, 1), 1] },
  { text: 'Grow to 24 villagers', reward: 350, progress: (s) => [Math.min(s.population, 24), 24] },
  { text: 'Build a windmill', reward: 300, progress: (s) => [count(s, 'windmill'), 1] },
  { text: 'Harvest 60 crops', reward: 400, progress: (s) => [Math.min(s.stats.harvested, 60), 60] },
  { text: 'Open a tavern', reward: 400, progress: (s) => [count(s, 'tavern'), 1] },
  {
    text: 'Reach 90% happiness with 40 villagers', reward: 1000,
    progress: (s) => [s.population >= 40 ? Math.min(Math.round(s.happiness), 90) : 0, 90],
  },
];

export function currentQuest(state: GameState): { quest: Quest; current: number; target: number } | null {
  const quest = QUESTS[state.quest];
  if (!quest) return null;
  const [current, target] = quest.progress(state);
  return { quest, current, target };
}

export function checkQuests(state: GameState): void {
  for (;;) {
    const quest = QUESTS[state.quest];
    if (!quest) return;
    const [current, target] = quest.progress(state);
    if (current < target) return;
    state.coins += quest.reward;
    state.quest++;
    state.events.push({ type: 'quest', text: quest.text, reward: quest.reward });
    addXp(state, Math.round(quest.reward / 10));
  }
}
