// Player-facing choices and hints. No DOM or layout, so any menu can use them.
import { BUILDINGS, CROPS, CROP_ORDER, MAX_LEVEL, SEASONS, SUNNY_HAPPINESS, WEATHER, type Stored } from '../sim/defs';
import { resourceInfo } from '../sim/eras';
import { makersOf, refundText } from '../sim/resources';
import { boostLines, cropsIn, momentAt } from '../sim/seasons';
import { weatherHappiness } from '../sim/sim';
import { givesOf, improvementRefund, isReady, onWildLand, refundOf, xpForLevel, type Building, type GameState } from '../sim/state';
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

export function farmEffects(state: GameState): string[] {
  const lines = boostLines(momentAt(state));
  if (weatherHappiness(state) > 0) lines.push('☀️ Sunshine lifts happiness (+' + SUNNY_HAPPINESS + ').');
  return lines;
}

export function removalDetails(state: GameState, b: Building) {
  if (b.improvement) {
    return {
      action: 'Stop work', question: 'Stop work on the ' + BUILDINGS[b.improvement.to].name + '?', loss: 'Nothing is lost.',
      refund: refundText(improvementRefund(state, b), state.era),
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
  return { action, question, loss, refund: refundText(refundOf(state, b), state.era) };
}

/** Where more of a resource comes from: a ready building first, else one that makes it, else what to sow or build. */
export function orderSource(state: GameState, what: Stored) {
  const info = resourceInfo(what, state.era);
  const hint = info.emoji + ' ' + info.from + ' ' + info.use;
  const makers = state.buildings.filter(b => givesOf(b) === what && !onWildLand(state, b));
  const ready = makers.find(b => isReady(state, b));
  if (what === 'food') {
    const crop = CROP_ORDER.filter(kind => CROPS[kind].level <= state.level).pop()!;
    const fields = state.buildings.filter(b => b.kind === 'field');
    const building = ready ?? (fields.some(b => !b.crop) ? undefined : makers[0]);
    return { building, tool: fields.length ? { type: 'seed', crop } as const : { type: 'build', kind: 'field' } as const, hint };
  }
  const open = makersOf(what).find(kind => BUILDINGS[kind].category && BUILDINGS[kind].level <= state.level && (BUILDINGS[kind].era ?? 0) <= state.era);
  return { building: ready ?? makers[0], tool: { type: 'build', kind: open ?? 'woodcutter_lodge' } as const, hint };
}
