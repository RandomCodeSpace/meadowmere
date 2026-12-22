// The fish book: every kind that can be caught, a dark shape until the first
// one. A tap on a kind says where and when it rises.

import { icon } from '../icons';
import { FISH, FISH_ORDER, type FishKind } from '../sim/defs';
import type { GameState } from '../sim/state';
import { fishKindsCaught } from '../sim/water';
import { stallTabs, Stall } from './orders';
import type { Panel } from './panel';

/** There are two pictures of fish, a plain and a striped one: turning their colours (degrees) gives every kind its own look. */
const LOOKS: Record<FishKind, ['fish' | 'reef fish', number]> = {
  minnow: ['fish', 0], perch: ['reef fish', 0], carp: ['reef fish', 190], trout: ['fish', 200], pike: ['fish', 265],
  catfish: ['reef fish', 60], eel: ['fish', 40], sunscale: ['reef fish', 25], moonfin: ['fish', 90], stormrunner: ['reef fish', 270],
  mackerel: ['reef fish', 160], cod: ['fish', 220], flounder: ['reef fish', 330], lanternjaw: ['fish', 160],
};

export class FishBookView extends Stall {
  readonly id = 'fishbook';
  private shown: FishKind = FISH_ORDER[0]!;

  update(panel: Panel, state: GameState): void {
    const { book } = state.waterside;
    const { shown } = this;
    panel.write(`fish|${shown}|${FISH_ORDER.map((k) => book[k] ?? 0).join()}`, 'water', 'Fish book', () => ({
      name: 'Fish book', facts: `<span class="fact">${icon('check')}<b>${fishKindsCaught(state)}/${FISH_ORDER.length}</b></span>`,
      middle: `<div class="opts">${FISH_ORDER.map((k) => {
        const def = FISH[k];
        const n = book[k] ?? 0;
        return `<button class="card fish${n ? '' : ' unknown'}${k === shown ? ' active' : ''}" data-act="fish" data-fish="${k}" aria-pressed="${k === shown}"`
          + ` aria-label="${n ? `${def.name}, ${n} caught` : 'Not caught yet'}. ${def.note}"><i style="filter:hue-rotate(${LOOKS[k][1]}deg)">${icon(LOOKS[k][0])}</i>`
          + `<span class="tag"><b>${n ? def.name.split(' ').at(-1) : '?'}</b>${n > 1 ? `<small>×${n}</small>` : ''}</span></button>`;
      }).join('')}</div>`,
      over: `${stallTabs(state, this.id)}<span class="note"><b class="line">${FISH[shown].note}</b></span>`,
    }));
  }

  override act(act: string, target: HTMLElement, state: GameState): void {
    super.act(act, target, state);
    if (act === 'fish') this.shown = target.dataset.fish as FishKind;
  }
}
