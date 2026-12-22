// How the village feels: what homes have of each need, on average. A tap on
// one that is short goes to the home that misses it most.

import { icon, iconName, type IconName } from '../icons';
import { BUILDINGS, LEAVE_HAPPINESS, MOVE_IN_HAPPINESS, NEED_INFO, NEED_ORDER, SUNNY_HAPPINESS, type NeedKind } from '../sim/defs';
import { populationCap } from '../sim/eras';
import { gladness } from '../sim/requests';
import { weatherHappiness } from '../sim/sim';
import type { Building, GameState } from '../sim/state';
import { waterBonus } from '../sim/water';
import { setText } from './dom';
import { factsHtml, type Fact } from './facts';
import { dyn, note, type Panel, type PanelView } from './panel';
import { moodIcon } from './topbar';

/** What lifts the whole village's mood just now. */
function lifts(state: GameState): Fact[] {
  const out: Fact[] = [];
  const add = (icon: IconName, by: number, label: string): void => { if (by > 0) out.push({ icon, text: `+${by}`, label }); };
  add('sunshine', weatherHappiness(state) > 0 ? SUNNY_HAPPINESS : 0, `Sunshine: +${SUNNY_HAPPINESS}`);
  add('star', gladness(state), `Wishes granted: +${gladness(state)}`);
  const water = waterBonus(state);
  add('lantern', water.lanterns, `Lanterns on the water tonight: +${water.lanterns}`);
  add('waves', water.homes.swim.size ? water.swim : 0, `Homes by a jetty swim today: +${water.swim}`);
  add('boat', water.homes.boat.size ? water.boat : 0, `Homes by a boathouse are out in boats: +${water.boat}`);
  return out;
}

export class MoodView implements PanelView {
  readonly id = 'happiness';

  constructor(private show: (home: Building) => void) {}

  update(panel: Panel, state: GameState): void {
    const homes = state.buildings.filter((b) => BUILDINGS[b.kind].housing);
    const face = moodIcon(state.happiness);
    const average = (need: NeedKind): number => (homes.length ? homes.reduce((sum, b) => sum + b.needs[need], 0) / homes.length : 0);
    const met = NEED_ORDER.map((need) => (average(need) >= 0.995 ? 1 : 0)).join('');
    const up = lifts(state);
    panel.write(`mood|${face}|${homes.length > 0}|${met}|${up.map((f) => f.label).join()}`, 'homes', 'Happiness', () => ({
      who: icon(face), name: dyn('mood'), facts: `<span class="fact">${icon('villagers')}${dyn('people')}</span>${factsHtml(up)}`,
      middle: homes.length ? `<div class="needs">${NEED_ORDER.map((need, i) => `<button class="need${met[i] === '1' ? '' : ' low'}" data-act="need" data-need="${need}" aria-label="${NEED_INFO[need].name}${met[i] === '1' ? ', every home has it' : `. ${NEED_INFO[need].hint}`}">`
        + `${icon(iconName(NEED_INFO[need].emoji))}<span class="bar"><i data-dyn="fill-${need}"></i></span>${met[i] === '1' ? `<b>${icon('check')}</b>` : dyn(`share-${need}`)}</button>`).join('')}</div>`
        : note('home', 'Build a cottage: villagers move in once it is a nice place to live.'),
      over: `<span class="note"><b class="line">New villagers come above ${MOVE_IN_HAPPINESS}%. Below ${LEAVE_HAPPINESS}% they leave.</b></span>`,
    }));
    setText(panel.dyn('mood')!, `Happiness ${Math.round(state.happiness)}%`);
    setText(panel.dyn('people')!, `${state.population}/${Math.min(populationCap(state.era), state.housing)}`);
    if (!homes.length) return;
    for (const need of NEED_ORDER) {
      const share = average(need);
      panel.fill(share, `fill-${need}`);
      const el = panel.dyn(`share-${need}`);
      if (el) setText(el, `${Math.round(share * 100)}%`);
    }
  }

  act(act: string, button: HTMLElement, state: GameState): void {
    if (act !== 'need') return;
    const need = button.dataset.need as NeedKind;
    let worst: Building | null = null;
    for (const b of state.buildings) if (BUILDINGS[b.kind].housing && b.needs[need] < (worst?.needs[need] ?? 0.995)) worst = b;
    if (worst) this.show(worst);
  }
}
