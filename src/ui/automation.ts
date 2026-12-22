// Automation: the jobs villagers take over, by the age that brings them. A tap
// on one says what it does; the market cart is bought here.

import { icon, iconName } from '../icons';
import { ERAS, PERKS, PERK_ORDER, type PerkKind } from '../sim/defs';
import { hasPerk, perkError } from '../sim/perks';
import type { GameState } from '../sim/state';
import { number } from './dom';
import { button, type Panel, type PanelView } from './panel';
import { lookOf } from './resources';

export class AutomationView implements PanelView {
  readonly id = 'perks';
  private shown: PerkKind | null = null;

  constructor(private buy: (perk: PerkKind) => void) {}

  update(panel: Panel, state: GameState): void {
    const shown = this.shown ?? PERK_ORDER.find((p) => !hasPerk(state, p)) ?? PERK_ORDER[0]!;
    const def = PERKS[shown];
    const error = perkError(state, shown);
    const wrote = panel.write(`perks|${shown}|${error}|${PERK_ORDER.map((p) => Number(hasPerk(state, p))).join('')}`, 'work', 'Automation', () => ({
      who: icon('automation'), name: 'Automation',
      facts: `<span class="fact">${icon('check')}<b>${PERK_ORDER.filter((p) => hasPerk(state, p)).length}/${PERK_ORDER.length}</b></span>`,
      middle: `<div class="opts">${PERK_ORDER.map((p) => {
        const perk = PERKS[p];
        const has = hasPerk(state, p);
        const locked = !has && state.era < perk.era;
        return `<button class="card perk${has ? ' owned' : locked ? ' locked' : ''}${p === shown ? ' active' : ''}" data-act="perk" data-perk="${p}" aria-pressed="${p === shown}"`
          + ` aria-label="${perk.name}. ${perk.desc}${has ? ' At work' : locked ? ` Opens with the ${ERAS[perk.era]!.name}` : ''}">${icon(iconName(perk.emoji))}`
          + `<span class="tag">${has ? icon('check') : locked ? icon('locked') : ''}<b>${locked ? ERAS[perk.era]!.name : perk.name}</b></span></button>`;
      }).join('')}</div>`,
      actions: error === 'owned' || error === 'era' ? '' : button('go', 'perk-buy', `Buy the ${def.name} for ${number(def.cost)} coins${error ? '. Not enough to pay for it' : ''}`,
        `<span><b>Buy</b><span class="price"><span class="cost${error === 'coins' ? ' short' : ''}">${icon('coins')}<b>${number(def.cost)}</b></span>`
        + `${def.stone ? `<span class="cost${error === 'stone' ? ' short' : ''}">${icon(lookOf(state, 'wall').icon)}<b>${def.stone}</b></span>` : ''}</span></span>`, ` data-perk="${shown}"${error ? ' disabled' : ''}`),
      over: `<span class="note"><b class="line">${def.name}</b><b class="about">${def.desc}</b></span>`,
    }));
    if (wrote) panel.reveal('.card.active');
  }

  act(act: string, target: HTMLElement): void {
    if (act === 'perk') this.shown = target.dataset.perk as PerkKind;
    else if (act === 'perk-buy') this.buy(target.dataset.perk as PerkKind);
  }
}
