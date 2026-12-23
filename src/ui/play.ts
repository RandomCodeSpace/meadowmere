// Player-facing choices and hints. No DOM or layout, so any menu can use them.
import { BUILDINGS, CROPS, CROP_ORDER, MAX_LEVEL, REQUESTS, SEASONS, WEATHER, isKind, type BuildingKind, type Stored } from '../sim/defs';
import { resourceInfo } from '../sim/eras';
import { storeKeeper } from '../sim/places';
import { requestsOf } from '../sim/requests';
import { makersOf } from '../sim/resources';
import { cropsIn } from '../sim/seasons';
import { shipsOf } from '../sim/ships';
import { takerOf, type SiteKind } from '../sim/sites';
import { atBuildLimit, givesOf, improvementCost, improvementRefund, isReady, onWildLand, refundOf, townHall, upgradeError, xpForLevel, type Building, type GameState } from '../sim/state';
import { forecast, seasonAt, seasonDay, spellAt, spellWind, weatherAt } from '../sim/weather';

export function skyDetails(state: GameState) {
  const { level, xp } = state;
  const season = SEASONS[seasonAt(state)];
  const { day, of } = seasonDay(state);
  const k = spellAt(state.time);
  return {
    level, xp, remaining: level >= MAX_LEVEL ? null : Math.max(0, Math.ceil(xpForLevel(level + 1) - xp)),
    season, day, of, now: WEATHER[weatherAt(state)],
    wind: spellWind(state.seed, k),
    later: forecast(state, 2).map(f => ({ weather: WEATHER[f.kind], minutes: Math.max(1, Math.round(f.in / 60)) })),
    best: cropsIn(season.kind, 'best').map(kind => CROPS[kind]),
  };
}

export function removalDetails(state: GameState, b: Building) {
  if (b.improvement) {
    return {
      action: 'Stop work', question: 'Stop work on the ' + BUILDINGS[b.improvement.to].name + '?', loss: 'Nothing is lost.',
      refund: improvementRefund(state, b),
    };
  }
  const def = BUILDINGS[b.construction?.kind ?? b.kind];
  const action = b.construction ? 'Cancel build' : 'Clear';
  const loss = b.construction ? 'Nothing is lost.'
    : def.housing ? 'Everyone who lives here will leave.'
    : b.crop ? 'The crop will be lost.'
    : def.storage ? 'What is in store stays.'
    : 'You cannot undo this.';
  const question = b.construction ? 'Cancel work on ' + def.name + '?' : 'Clear ' + def.name + '?';
  return { action, question, loss, refund: refundOf(state, b) };
}

/** What to open for a villager's wish: the goods to hand over, a building, the tool to build with, the merchant, or nothing but the place. */
export function wishHelp(state: GameState, id: number): { give?: true; building?: Building; tool?: { type: 'build'; kind: BuildingKind }; merchant?: true } {
  const wish = requestsOf(state).find((r) => r.id === id);
  if (!wish) return {};
  const { ask } = REQUESTS[wish.kind];
  const build = (kinds: readonly BuildingKind[]): { tool?: { type: 'build'; kind: BuildingKind } } => {
    const kind = kinds.find((k) => BUILDINGS[k].level <= state.level && (BUILDINGS[k].era ?? 0) <= state.era);
    return kind ? { tool: { type: 'build', kind } } : {};
  };
  switch (ask.do) {
    case 'bring': return wish.give ? { give: true } : {};
    case 'place': return build(ask.kinds);
    case 'path': return build(['road']);
    case 'need': {
      const kind = ask.need === 'water' ? 'well' : 'market';
      // No more of them may be built: the one there is can move nearer.
      const there = atBuildLimit(state, kind) ? state.buildings.find((b) => isKind(b.kind, kind) && !onWildLand(state, b)) : undefined;
      return there ? { building: there } : build([kind]);
    }
    case 'improve': return { building: state.byId.get(wish.building) };
    case 'assign': return { building: state.buildings.find((b) => isKind(b.kind, 'field') && !b.assign && !onWildLand(state, b)) };
    case 'count': return ask.stat === 'traded' ? { merchant: true } : {};
  }
}

/** Something that can be paid right now and uses some of what the store is full of: a wish, a ship, a landmark or a Great Work, or a better building. */
function useFor(state: GameState, what: Stored): Room | null {
  const wish = requestsOf(state).find((w) => w.give && w.what === what);
  if (wish) return { text: 'Your store is full. A villager wishes for some.', wish: wish.id };
  const ship = shipsOf(state).find((s) => s.give && s.what === what);
  if (ship) return { text: 'Your store is full. A ship wants some.', ship: ship.id };
  const site = takerOf(state, what);
  if (site) return { text: `Your store is full. ${site.place ? 'Choose a place for' : 'Bring some to'} the ${site.name}.`, site: site.kind };
  if (what === 'food') return null;
  // The one that takes the most of it. The barn comes after all of these: it makes room, but uses little.
  const takes = (b: Building): number => improvementCost(state, b.kind)[what];
  const better = state.buildings.filter((b) => takes(b) > 0 && !isKind(b.kind, 'barn') && !onWildLand(state, b) && upgradeError(state, b) === null)
    .reduce<Building | null>((most, b) => (most && takes(most) >= takes(b) ? most : b), null);
  if (!better) return null;
  return { text: `Your store is full. Improve the ${BUILDINGS[better.kind].name.toLowerCase()}.`, show: better };
}

interface Room { text: string; improve?: Building; build?: BuildingKind; show?: Building; wish?: number; ship?: number; site?: SiteKind }

/** What helps when the store is full of something: using it, else what makes room. In a few words, and what to open or build for it, or nothing. */
export function roomHelp(state: GameState, what: Stored): Room {
  const use = useFor(state, what);
  if (use) return use;
  const keeper = storeKeeper(state);
  const name = (b: Building): string => BUILDINGS[b.kind].name.toLowerCase();
  if (state.sites.some((b) => b.construction && isKind(b.construction.kind, 'barn'))) return { text: 'Your store is full. The barn is nearly built.' };
  const barn = keeper && isKind(keeper.kind, 'barn') ? keeper : undefined;
  const why = barn ? upgradeError(state, barn) : null;
  if (barn && why === 'busy') return { text: `Your store is full. The ${name(barn)} is being improved.`, show: barn };
  if (barn && why !== 'top' && why !== 'level' && why !== 'era') return { text: `Your store is full. Improve the ${name(barn)}.`, improve: barn };
  const { level, era = 0 } = BUILDINGS.barn;
  if (state.level >= level && state.era >= era && !atBuildLimit(state, 'barn')) return { text: `Your store is full. Build ${barn ? 'one more' : 'a'} barn.`, build: 'barn' };
  const hall = townHall(state);
  if (barn && why === 'era' && hall) return { text: 'Your store is full. The next town hall makes room.', show: hall };
  return { text: `Your store is full. Use some${barn ? '' : `: a barn opens at level ${level}`}.` };
}

/** What to build when nothing in the village makes this yet, or null: something does or soon will, or it is not open yet. */
export function firstMaker(state: GameState, what: Stored): BuildingKind | null {
  const makers = makersOf(what);
  if (state.buildings.some((b) => makers.some((kind) => isKind(b.construction?.kind ?? b.kind, kind)))) return null;
  return makers.find((kind) => BUILDINGS[kind].category && BUILDINGS[kind].level <= state.level && (BUILDINGS[kind].era ?? 0) <= state.era) ?? null;
}

/** While nothing makes this and nothing that does may be built yet: what will, and the level or the age it opens at. */
export function laterMaker(state: GameState, what: Stored): { kind: BuildingKind; level?: number; era?: number } | null {
  // Those of the outer regions need land there first: no use to a player who asks for the first wood or stone.
  const makers = makersOf(what).filter((kind) => BUILDINGS[kind].category && !BUILDINGS[kind].region);
  if (firstMaker(state, what) || state.buildings.some((b) => makers.some((kind) => isKind(b.construction?.kind ?? b.kind, kind)))) return null;
  const [kind] = makers.sort((a, b) => (BUILDINGS[a].era ?? 0) - (BUILDINGS[b].era ?? 0) || BUILDINGS[a].level - BUILDINGS[b].level);
  if (!kind) return null;
  const { era = 0, level } = BUILDINGS[kind];
  return era > state.era ? { kind, era } : { kind, level };
}

/** Where more of a resource comes from: a ready building first, else one that makes it, else what to sow or build. */
export function orderSource(state: GameState, what: Stored) {
  const info = resourceInfo(what, state.era);
  const hint = info.emoji + ' ' + info.from + ' ' + info.use;
  const makers = state.buildings.filter(b => givesOf(b) === what && !onWildLand(state, b));
  const ready = makers.find(b => isReady(state, b));
  if (what === 'food') {
    const crop = CROP_ORDER.filter(kind => CROPS[kind].level <= state.level).pop()!;
    const fields = state.buildings.filter(b => isKind(b.kind, 'field'));
    const building = ready ?? (fields.some(b => !b.crop) ? undefined : makers[0]);
    return { building, tool: fields.length ? { type: 'seed', crop } as const : { type: 'build', kind: 'field' } as const, hint };
  }
  const open = makersOf(what).find(kind => BUILDINGS[kind].category && BUILDINGS[kind].level <= state.level && (BUILDINGS[kind].era ?? 0) <= state.era);
  return { building: ready ?? makers[0], tool: { type: 'build', kind: open ?? 'woodcutter_lodge' } as const, hint };
}
