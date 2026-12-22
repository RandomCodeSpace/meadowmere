// Player-facing choices and hints. No DOM or layout, so any menu can use them.
import { BUILDINGS, CROPS, GOOD_INFO, MATERIALS, MAX_LEVEL, SEASONS, SUNNY_HAPPINESS, WEATHER, type CropKind, type GoodKind } from '../sim/defs';
import { boostLines, cropsIn, momentAt } from '../sim/seasons';
import { weatherHappiness } from '../sim/sim';
import { cropStage, onWildLand, produceReady, refundOf, xpForLevel, type Building, type GameState } from '../sim/state';
import { forecast, seasonAt, seasonDay, spellAt, spellSeason, spellWind, weatherAt } from '../sim/weather';

export function skyDetails(state: GameState) {
  const { level, xp } = state;
  const season = SEASONS[seasonAt(state)];
  const { day, of } = seasonDay(state);
  const k = spellAt(state.time);
  return {
    level, xp, remaining: level >= MAX_LEVEL ? null : Math.max(0, Math.ceil(xpForLevel(level + 1) - xp)),
    season, day, of, now: WEATHER[weatherAt(state)],
    wind: spellWind(state.seed, k, spellSeason(state, k)),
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
  const def = BUILDINGS[b.construction?.kind ?? b.kind];
  const action = b.construction ? 'Cancel build' : 'Clear';
  const loss = b.construction ? 'Materials will be lost.'
    : def.housing ? 'Everyone who lives here will leave.'
    : b.crop ? 'The crop will be lost.'
    : def.storage || def.goodsStorage ? 'Any surplus will be sold.'
    : 'You cannot undo this.';
  const question = b.construction ? 'Cancel work on ' + def.name + '?' : 'Clear ' + def.name + '?';
  return { action, question, loss, refund: refundOf(state, b) };
}

/** Show one village use, falling back to the sale price for trade goods. */
function useFor(good: GoodKind): string {
  const recipe = Object.values(BUILDINGS).find(d => d.produce?.input?.good === good);
  if (recipe?.produce) return 'Make ' + recipe.produce.name.toLowerCase() + ' at the ' + recipe.name + '.';
  const material = MATERIALS.find(m => m === good);
  const project = material && Object.values(BUILDINGS).find(d => d[material]);
  if (project) return 'Needed for the ' + project.name + '.';
  return 'Fill orders or sell for ' + GOOD_INFO[good].price + ' 🪙 each.';
}

/** Prefer a ready batch, including those in upgraded or alternative producers. */
export function orderSource(state: GameState, good: GoodKind) {
  const info = GOOD_INFO[good];
  if (!info.pen) {
    const crop = good as CropKind;
    const fields = state.buildings.filter(b => b.kind === 'field');
    const growing = fields.filter(b => b.crop?.kind === crop);
    const empty = fields.some(b => !b.crop);
    const building = growing.find(b => cropStage(state, b) === 3) ?? (empty ? undefined : growing[0]);
    const tool = fields.length ? { type: 'seed', crop } as const : { type: 'build', kind: 'field' } as const;
    const hint = info.emoji + ' Grow ' + info.name.toLowerCase() + ' in a field.'
      + (!empty && fields.length && !building ? ' Harvest a field first.' : ' ' + useFor(good));
    return { building, tool, hint };
  }
  const sources = state.buildings.filter(b => BUILDINGS[b.kind].produce?.good === good && !onWildLand(state, b));
  const building = sources.find(b => produceReady(state, b)) ?? sources[0];
  const def = BUILDINGS[building?.kind ?? info.pen];
  const hint = info.emoji + ' ' + info.name + ' from the ' + def.name + '. ' + useFor(good);
  return { building, tool: { type: 'build', kind: info.pen } as const, hint };
}
