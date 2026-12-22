// Automation: the jobs villagers take over, by the age that brings them. A tap
// on one says what it does.

import { icon, iconName } from '../icons';
import { ERAS, PERKS, PERK_ORDER, type PerkKind } from '../sim/defs';
import { hasPerk } from '../sim/perks';
import type { GameState } from '../sim/state';
import type { Panel, PanelView } from './panel';

export class AutomationView implements PanelView {
  readonly id = 'perks';
  private shown: PerkKind = PERK_ORDER[0]!;

  update(panel: Panel, state: GameState): void {
    const { shown } = this;
    const def = PERKS[shown];
    panel.write(`perks|${shown}|${state.perks.size}`, 'work', 'Automation', () => ({
      who: icon('automation'), name: 'Automation',
      facts: `<span class="fact">${icon('check')}<b>${state.perks.size}/${PERK_ORDER.length}</b></span>`,
      middle: `<div class="opts">${PERK_ORDER.map((p) => {
        const perk = PERKS[p];
        const has = hasPerk(state, p);
        const age = ERAS[perk.era]!.name;
        return `<button class="card perk ${has ? 'owned' : 'locked'}${p === shown ? ' active' : ''}" data-act="perk" data-perk="${p}" aria-pressed="${p === shown}"`
          + ` aria-label="${perk.name}. ${perk.desc} ${has ? 'At work' : `Opens with the ${age}`}">${icon(iconName(perk.emoji))}`
          + `<span class="tag">${icon(has ? 'check' : 'locked')}<b>${has ? perk.name : age}</b></span></button>`;
      }).join('')}</div>`,
      over: `<span class="note"><b class="line">${def.name}</b><b class="about">${def.desc}</b></span>`,
    }));
  }

  act(act: string, target: HTMLElement): void {
    if (act === 'perk') this.shown = target.dataset.perk as PerkKind;
  }
}
