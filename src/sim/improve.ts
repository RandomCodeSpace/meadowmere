// "Improve all": one tap has every building of a sort brought up to the
// village's age, one after another, as the coins and materials come in. The
// player sees the whole price before, can stop at any time, and what has begun
// then goes on. Nothing here gives or costs anything of its own: each step is
// an improvement like any other (`upgradeBuilding`).

import { BASE_KIND, BUILDINGS, type BuildingKind } from './defs';
import { leftBehind, upToDate } from './eras';
import { improveTime } from './research';
import { improvementCost, upgradeBuilding, upgradeError, type Building, type Cost, type GameState } from './state';

/** Buildings of the sort `first` names that the village's age can still improve, the nearest to the hall first. Those being worked on too. */
function behind(state: GameState, first: BuildingKind): Building[] {
  const out: Building[] = [];
  for (const g of leftBehind(state)) {
    for (const id of g.behind) {
      const b = state.byId.get(id)!;
      if (BASE_KIND[b.kind] === first && !b.construction) out.push(b);
    }
  }
  return out;
}

export interface ImproveAllPlan {
  /** The kind the sort was first built as. */
  first: BuildingKind;
  /** Buildings with something still to pay for. */
  count: number;
  /** All it still costs to bring every one of them up to the village's age: several levels for one left far behind. */
  cost: Cost;
  /** How many could start this moment, with what the village has. */
  now: number;
  /** Seconds the longest of them takes from one end to the other, once all is paid for. */
  seconds: number;
  /** True while the village is at it. */
  on: boolean;
}

/** What improving all buildings of the sort of `kind` comes to, or null when there is nothing left to pay for. */
export function improveAllPlan(state: GameState, kind: BuildingKind): ImproveAllPlan | null {
  const first = BASE_KIND[kind];
  const plan: ImproveAllPlan = { first, count: 0, cost: { coins: 0, wood: 0, stone: 0 }, now: 0, seconds: 0, on: state.improveAll.includes(first) };
  const have: Cost = { coins: state.coins, wood: state.wood, stone: state.stone };
  for (const b of behind(state, first)) {
    // What is being worked on is paid for; only what comes after it is not.
    let at = b.improvement?.to ?? b.kind;
    let seconds = 0;
    let steps = 0;
    for (; !upToDate(at, state.era); at = BUILDINGS[at].upgradeTo!) {
      const step = improvementCost(state, at);
      for (const what of ['coins', 'wood', 'stone'] as const) plan.cost[what] += step[what];
      if (steps++ === 0 && !b.improvement && step.coins <= have.coins && step.wood <= have.wood && step.stone <= have.stone) {
        plan.now++;
        for (const what of ['coins', 'wood', 'stone'] as const) have[what] -= step[what];
      }
      seconds += improveTime(state, BUILDINGS[at].upgradeTo!);
    }
    if (steps) plan.count++;
    plan.seconds = Math.max(plan.seconds, seconds);
  }
  return plan.count ? plan : null;
}

/** Begins to improve all buildings of the sort of `kind`: as many at once as can be paid, the rest as soon as they can. False when there is nothing to improve. */
export function improveAll(state: GameState, kind: BuildingKind): boolean {
  const plan = improveAllPlan(state, kind);
  if (!plan) return false;
  if (!plan.on) state.improveAll.push(plan.first);
  stepImproveAll(state);
  return true;
}

/** Starts no more of them. What has begun goes on. False when the village was not at it. */
export function stopImproveAll(state: GameState, kind: BuildingKind): boolean {
  const at = state.improveAll.indexOf(BASE_KIND[kind]);
  if (at < 0) return false;
  state.improveAll.splice(at, 1);
  return true;
}

/** Once a game second: the next of them that can be paid for. What was asked for first comes first: nothing asked for later takes its coins. */
export function stepImproveAll(state: GameState): void {
  const { improveAll } = state;
  for (let i = 0; i < improveAll.length; i++) {
    let left = false;
    let saving = false;
    for (const b of behind(state, improveAll[i]!)) {
      left = true;
      const error = upgradeError(state, b);
      if (error === null) upgradeBuilding(state, b.id);
      else if (error === 'coins') saving = true;
      if (saving) break;
    }
    if (!left) improveAll.splice(i--, 1);
    else if (saving) return;
  }
}
