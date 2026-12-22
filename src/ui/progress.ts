// What the town hall asks of the village before it can be raised, for the
// hall's strip: how many buildings of each group are up to date, which ones are
// behind, and which the village still has to build. The rules work it out
// (`leftBehind` in src/sim/eras.ts); this gives each group its picture.

import type { IconName } from '../icons';
import type { BuildingKind, Group } from '../sim/defs';
import { leftBehind } from '../sim/eras';
import type { GameState } from '../sim/state';

export interface HallGroup {
  id: Group;
  name: string;
  icon: IconName;
  /** Buildings up to date for this age, of `need`: those that stand, and those the next age still misses. */
  have: number;
  need: number;
  /** The buildings that can still be improved or are still being worked on, the nearest to the hall first. */
  behind: number[];
  /** The kinds the next age asks for that do not stand yet, or too few of them. */
  missing: { kind: BuildingKind; count: number }[];
}

const LOOKS: Readonly<Record<Group, { name: string; icon: IconName }>> = {
  research: { name: 'Key skills', icon: 'village' },
  homes: { name: 'Homes', icon: 'home' },
  farm: { name: 'Farm', icon: 'wheat' },
  work: { name: 'Work', icon: 'pickaxe' },
  services: { name: 'Services', icon: 'market' },
  storage: { name: 'Storage', icon: 'crate' },
};

/** The groups with something in them, in the order the hall shows them. */
export function hallGroups(state: GameState): HallGroup[] {
  return leftBehind(state).filter((g) => g.total > 0)
    .map((g) => ({ id: g.group, ...LOOKS[g.group], have: g.ready, need: g.total, behind: g.behind, missing: g.missing }));
}
