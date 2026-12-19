// A short chain of goals that teaches the game and gives the player direction.

import { BUILDINGS, type BuildingKind } from './defs';
import { addXp, type GameState } from './state';

export interface Quest {
  /** Never changes and is never reused: saves remember the current goal by it. */
  id: string;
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
  { id: 'cottage', text: 'Build a cottage', reward: 40, progress: (s) => [Math.min(homes(s), 1), 1] },
  { id: 'well', text: 'Dig a well near the cottage', reward: 40, progress: (s) => [count(s, 'well'), 1] },
  { id: 'field', text: 'Lay out a field', reward: 30, progress: (s) => [count(s, 'field'), 1] },
  { id: 'plant', text: 'Plant wheat in the field', reward: 20, progress: (s) => [Math.min(s.stats.planted, 1), 1] },
  { id: 'harvest1', text: 'Harvest your first crop', reward: 50, progress: (s) => [Math.min(s.stats.harvested, 1), 1] },
  { id: 'pop4', text: 'Welcome 4 villagers', reward: 80, progress: (s) => [Math.min(s.population, 4), 4] },
  { id: 'harvest10', text: 'Harvest 10 crops', reward: 80, progress: (s) => [Math.min(s.stats.harvested, 10), 10] },
  { id: 'pop8', text: 'Grow to 8 villagers', reward: 120, progress: (s) => [Math.min(s.population, 8), 8] },
  { id: 'market', text: 'Open a market', reward: 150, progress: (s) => [count(s, 'market'), 1] },
  { id: 'coop', text: 'Build a chicken coop', reward: 120, progress: (s) => [count(s, 'coop'), 1] },
  { id: 'fields4', text: 'Have 4 fields growing', reward: 120, progress: (s) => [Math.min(growing(s), 4), 4] },
  { id: 'collect5', text: 'Collect from your animals 5 times', reward: 150, progress: (s) => [Math.min(s.stats.collected, 5), 5] },
  {
    id: 'happy80', text: 'Reach 80% happiness with 12 villagers', reward: 300,
    progress: (s) => [s.population >= 12 ? Math.min(Math.round(s.happiness), 80) : 0, 80],
  },
  { id: 'barn', text: 'Build a barn', reward: 200, progress: (s) => [count(s, 'barn'), 1] },
  { id: 'upgrade', text: 'Upgrade a cottage', reward: 250, progress: (s) => [Math.min(s.stats.upgraded, 1), 1] },
  { id: 'pop24', text: 'Grow to 24 villagers', reward: 350, progress: (s) => [Math.min(s.population, 24), 24] },
  { id: 'windmill', text: 'Build a windmill', reward: 300, progress: (s) => [count(s, 'windmill'), 1] },
  { id: 'harvest60', text: 'Harvest 60 crops', reward: 400, progress: (s) => [Math.min(s.stats.harvested, 60), 60] },
  { id: 'tavern', text: 'Open a tavern', reward: 400, progress: (s) => [count(s, 'tavern'), 1] },
  {
    id: 'happy90', text: 'Reach 90% happiness with 40 villagers', reward: 1000,
    progress: (s) => [s.population >= 40 ? Math.min(Math.round(s.happiness), 90) : 0, 90],
  },
];

/** What a save stores for the goal the player is working on. */
export function questId(state: GameState): string {
  return QUESTS[state.quest]?.id ?? DONE;
}

const DONE = 'done';

/** True when `id` names a current goal or the finished marker. */
export function isKnownQuestId(id: string): boolean {
  return id === DONE || QUESTS.some((q) => q.id === id);
}

// Saves made before goals had ids stored a position in the list as it was at
// the time. These are those lists, oldest first; which one applies shows in
// which counters the save has.
const ORIGINAL = [
  'cottage', 'well', 'field', 'plant', 'harvest1', 'pop4', 'harvest10', 'pop8', 'market', 'fields4',
  'happy80', 'barn', 'pop24', 'windmill', 'harvest60', 'tavern', 'happy90',
];
const WITH_UPGRADES = [...ORIGINAL.slice(0, 12), 'upgrade', ...ORIGINAL.slice(12)];
const WITH_ANIMALS = [
  ...WITH_UPGRADES.slice(0, 9), 'coop', 'fields4', 'collect5', ...WITH_UPGRADES.slice(10),
];

/**
 * Where in today's list of goals a saved village is. `id` is what newer saves
 * store; `position` and the counters are all that older saves have. Goals
 * added to the game before the saved one are skipped; goals added after it
 * come up in their turn, and a village that had finished every goal it knew
 * moves on to the first one it has never seen.
 */
export function questFromSave(
  id: unknown, position: unknown, stats: { upgraded?: unknown; collected?: unknown } | undefined,
): number {
  const indexOf = (goal: string): number => QUESTS.findIndex((q) => q.id === goal);
  if (typeof id === 'string') {
    if (id === DONE) return QUESTS.length;
    const found = indexOf(id);
    if (found >= 0) return found;
  }
  if (typeof position !== 'number' || !Number.isFinite(position) || position <= 0) return 0;
  const known = stats?.collected !== undefined ? WITH_ANIMALS : stats?.upgraded !== undefined ? WITH_UPGRADES : ORIGINAL;
  const goal = known[Math.floor(position)];
  if (goal !== undefined) return Math.max(0, indexOf(goal));
  const unseen = QUESTS.findIndex((q) => !known.includes(q.id));
  return unseen >= 0 ? unseen : QUESTS.length;
}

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
