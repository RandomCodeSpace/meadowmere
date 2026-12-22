// Where on the map the current goal is: the thing to tap, the land to buy, or
// the ground to build on. Follows the guide's own steps (see guide.ts).

import { landmarkSite, nextLandmark } from '../sim/landmarks';
import type { Place } from '../sim/places';
import { currentQuest } from '../sim/quests';
import { centreOf, plotRect, townHall, type GameState } from '../sim/state';
import { goalTool, guideStep, type GuideStep } from './guide';

/** Where a step of the guide is on the map, or null for a step in the menus. */
export function stepPlace(state: GameState, step: GuideStep | null): Place | null {
  switch (step?.kind) {
    case 'tile': {
      const b = state.byId.get(step.id);
      return b ? { ...centreOf(b), count: 1 } : null;
    }
    case 'fish':
      return { ...step.at[0]!, count: 1 };
    case 'plot': {
      const r = plotRect(step.plots[0]!);
      return { x: r.x + r.w / 2, y: r.y + r.h / 2, count: 1, plot: step.plots[0]! };
    }
    case 'wagon':
    case 'landmark':
      return { x: step.x, y: step.y, count: 1 };
    case 'place':
      return { x: step.near.x, y: step.near.y, count: 1 };
    default:
      return null;
  }
}

/** Where the goal is, or null when it is nowhere in particular: in the menus, or anywhere by the town hall. */
export function goalPlace(state: GameState): Place | null {
  const landmark = currentQuest(state)?.quest.landmark ? nextLandmark(state) : null;
  const site = landmark && landmarkSite(state, landmark);
  if (site) return { x: site.x, y: site.z, count: 1, landmark: site.kind };
  const place = stepPlace(state, guideStep(state, { tool: goalTool(state) ?? { type: 'none' }, selected: null }));
  const hall = townHall(state);
  if (!place || !hall) return place;
  const c = centreOf(hall);
  return Math.hypot(place.x - c.x, place.y - c.y) < 1 ? null : place;
}
