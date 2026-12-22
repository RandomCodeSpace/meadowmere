// Behind the level: how far to the next one, the season, the weather now and
// what comes, the crops that thrive, and what all that does on the farm.

import { icon, iconName, type IconName } from '../icons';
import { BUILDINGS, CROPS, CROP_ORDER, SEASONS, WEATHER, type ProduceDef } from '../sim/defs';
import { cropRate, momentAt, produceRate } from '../sim/seasons';
import { onWildLand, xpForLevel, type GameState } from '../sim/state';
import { skyTime, sunUp, weatherAt } from '../sim/weather';
import { cropIcon } from './build';
import { clockText, number, setText } from './dom';
import { dyn, type Panel, type PanelView } from './panel';
import { skyDetails } from './play';

/** The weather's symbol, with the moon for the sun on a clear night. */
export function skyEmoji(state: GameState): string {
  const kind = weatherAt(state);
  return kind === 'clear' && !sunUp(skyTime(state)) ? '🌙' : WEATHER[kind].emoji;
}

interface Pace {
  icon: IconName;
  rate: number;
  /** For example "Corn +25%". */
  label: string;
}

/** What the season, the weather and the hour make quicker or slower now: crops, and what the village's buildings make. */
export function pacesNow(state: GameState): Pace[] {
  const m = momentAt(state);
  const made = new Map<string, ProduceDef>();
  for (const b of state.producers) {
    const produce = BUILDINGS[b.kind].produce;
    if (produce?.boost && !onWildLand(state, b)) made.set(produce.name, produce);
  }
  const all: [IconName, string, number][] = [
    ...CROP_ORDER.filter((c) => state.level >= CROPS[c].level).map((c): [IconName, string, number] => [cropIcon(c), CROPS[c].name, cropRate(c, m)]),
    ...[...made.values()].map((p): [IconName, string, number] => [iconName(p.emoji), p.name, produceRate(p.boost, m)]),
  ];
  return all.filter(([, , rate]) => Math.abs(rate - 1) > 0.005).map(([picture, name, rate]) => {
    const by = Math.round((rate - 1) * 100);
    return { icon: picture, rate, label: `${name} ${by > 0 ? '+' : '−'}${Math.abs(by)}%` };
  });
}

const row = (label: string, arrow: IconName, paces: readonly Pace[]): string => (paces.length
  ? `<div class="thrive" role="group" aria-label="${label}">${icon(arrow)}${paces.map((p) => `<span role="img" aria-label="${p.label}">${icon(p.icon)}</span>`).join('')}</div>` : '');

export class SkyView implements PanelView {
  readonly id = 'sky';

  update(panel: Panel, state: GameState): void {
    const { level, xp, remaining, season, day, of, now, later } = skyDetails(state);
    const paces = pacesNow(state);
    const sky = skyEmoji(state);
    panel.write(`sky|${level}|${season.kind}|${day}|${sky}|${now.name}|${later.map((l) => l.weather.name).join()}|${paces.map((p) => p.label).join()}`, 'water', 'Level and weather', () => ({
      who: icon(iconName(SEASONS[season.kind].emoji)), name: season.name, tags: ` <small>${day}/${of}</small>`,
      facts: `<span class="fact" role="img" aria-label="Level ${level}">${icon('star')}<b>${level}</b></span><span class="xp"><span class="bar"><i data-dyn="xp"></i></span></span>${dyn('left')}`,
      middle: `<div class="needs"><span class="need" role="img" aria-label="${now.name} now">${icon(iconName(sky))}${dyn('clock')}</span>`
        + later.map((l, i) => `<span class="need" role="img" aria-label="${l.weather.name} next">${icon(iconName(l.weather.emoji))}${dyn(`later-${i}`)}</span>`).join('') + '</div>'
        + row('Faster now', 'upgrade', paces.filter((p) => p.rate > 1)) + row('Slower now', 'decline', paces.filter((p) => p.rate < 1)),
    }));
    const from = xpForLevel(level);
    panel.fill(remaining === null ? 1 : (xp - from) / (xp - from + remaining), 'xp');
    setText(panel.dyn('left')!, remaining === null ? 'Top' : `${number(remaining)} to go`);
    setText(panel.dyn('clock')!, clockText(skyTime(state), state.localClock === null ? 10 : 1).replace(/[\s\u202f]?[AP]M/i, ''));
    later.forEach((l, i) => setText(panel.dyn(`later-${i}`)!, `${l.minutes}m`));
  }
}
