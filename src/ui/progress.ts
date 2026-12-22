// What the town hall asks of the village before it can be raised, for the
// hall's strip: how many buildings of each group are up to date, which ones are
// behind, and which the village still has to build.
//
// This is the only file of the interface that works this out. Today it follows
// `eraNeeds` and what each building could be improved to in this era. When the
// rules say it themselves, read it from them here and change nothing else.

import type { IconName } from '../icons';
import { isDecoration } from '../sim/categories';
import { BASE_KIND, BUILDINGS, isKind, type BuildingKind, type Category } from '../sim/defs';
import { eraNeeds } from '../sim/eras';
import { centreOf, onWildLand, townHall, type Building, type GameState } from '../sim/state';

export type HallGroupId = 'homes' | 'farm' | 'work' | 'services' | 'storage';

export interface HallGroup {
  id: HallGroupId;
  name: string;
  icon: IconName;
  /** Buildings up to date for this age, of `need`: those that stand, and those the next age still misses. */
  have: number;
  need: number;
  /** The buildings that can still be improved, the nearest to the hall first. */
  behind: number[];
  /** The buildings the next age asks for that do not stand yet. */
  missing: BuildingKind[];
}

const LOOKS: readonly { id: HallGroupId; name: string; icon: IconName }[] = [
  { id: 'homes', name: 'Homes', icon: 'home' },
  { id: 'farm', name: 'Farm', icon: 'wheat' },
  { id: 'work', name: 'Work', icon: 'pickaxe' },
  { id: 'services', name: 'Services', icon: 'market' },
  { id: 'storage', name: 'Storage', icon: 'crate' },
];
const GROUP_OF: Partial<Record<Category, HallGroupId>> = {
  homes: 'homes', farm: 'farm', animals: 'farm', crafts: 'work', wilds: 'work', water: 'work', services: 'services', storage: 'storage',
};
/** What is laid or grows rather than stands. */
const LAID: readonly BuildingKind[] = ['road', 'canal', 'berry_bush'];

function groupOf(kind: BuildingKind): HallGroupId | null {
  const base = BASE_KIND[kind];
  const { category, housing } = BUILDINGS[base];
  if (!category || LAID.includes(base) || isDecoration(base)) return null;
  // A well serves homes; it is not one.
  return category === 'homes' && !housing ? 'services' : GROUP_OF[category] ?? null;
}

/** True when this age has nothing better for a building. */
export function upToDate(state: GameState, b: Building): boolean {
  const next = BUILDINGS[b.kind].upgradeTo;
  return !next || state.era < (BUILDINGS[next].era ?? 0);
}

/** The groups with something in them, in the order the hall shows them. */
export function hallGroups(state: GameState): HallGroup[] {
  const groups = new Map<HallGroupId, HallGroup>(LOOKS.map((l) => [l.id, { ...l, have: 0, need: 0, behind: [], missing: [] }]));
  const hall = townHall(state);
  const from = hall ? centreOf(hall) : { x: 0, y: 0 };
  const far = (id: number): number => {
    const c = centreOf(state.byId.get(id)!);
    return Math.hypot(c.x - from.x, c.y - from.y);
  };
  for (const b of state.buildings) {
    if (b.id < state.wildBelow || b.construction || onWildLand(state, b)) continue;
    const id = groupOf(b.kind);
    if (!id) continue;
    const group = groups.get(id)!;
    group.need++;
    if (upToDate(state, b)) group.have++;
    else group.behind.push(b.id);
  }
  for (const need of eraNeeds(state, state.era + 1)) {
    if (need.met || !need.building) continue;
    // One that stands and is behind is counted already.
    if (state.buildings.some((b) => isKind(b.kind, BASE_KIND[need.building!]))) continue;
    const base = BASE_KIND[need.building];
    // A sight the age asks for (the clock tower) is a service to the whole village.
    const group = groups.get(groupOf(base) ?? 'services')!;
    group.need++;
    group.missing.push(base);
  }
  for (const group of groups.values()) group.behind.sort((a, b) => far(a) - far(b));
  return [...groups.values()].filter((g) => g.need > 0);
}
