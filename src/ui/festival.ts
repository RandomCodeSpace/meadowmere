// The strip of the season's festival: how full its bar is, what fills it, and
// the twelve decorations. A tap on one that was won puts it up, or goes to it.

import { icon } from '../icons';
import { BUILDINGS, FESTIVALS, FESTIVAL_ORDER, type FestivalKind } from '../sim/defs';
import { festivalOf } from '../sim/festivals';
import { canPutUp, type GameState } from '../sim/state';
import { pictureOf } from './build';
import { formatTime, setText } from './dom';
import { Stall, stallTabs, type StallHost } from './orders';
import { dyn, type Panel } from './panel';

export class FestivalView extends Stall {
  readonly id = 'festival';

  constructor(host: StallHost, private baseUrl: string) {
    super(host);
  }

  update(panel: Panel, state: GameState): void {
    const f = festivalOf(state);
    const { won } = state.festivals;
    const waiting = won.filter((kind) => canPutUp(state, kind));
    const words = f.left > 0 ? 'Everybody is in the square by the town hall.'
      : f.wait > 0 ? 'This one comes with the next season.'
        : 'Harvest, fish, grant wishes, improve and learn: all of it fills the bar.';
    panel.write(`festival|${f.kind}|${f.left > 0}|${f.wait > 0}|${won.join()}|${waiting.join()}`, 'pretty', 'Festival', () => ({
      who: pictureOf(f.kind, state.era, this.baseUrl), name: FESTIVALS[f.kind].name,
      facts: `<span class="fact">${icon(f.left > 0 || f.wait > 0 ? 'time' : 'festival')}${dyn('festival')}</span>`,
      middle: `<div class="opts">${[...waiting, ...FESTIVAL_ORDER.filter((kind) => !waiting.includes(kind))].map((kind) => {
        const has = won.includes(kind);
        const wait = waiting.includes(kind);
        return `<button class="card fish${has ? '' : ' unknown'}${wait ? ' active' : ''}" data-act="festival" data-festival="${kind}"`
          + ` aria-label="${has ? `${BUILDINGS[kind].name}. ${wait ? 'Put it up' : 'Show me'}` : `Not won yet: ${FESTIVALS[kind].name}, in ${FESTIVALS[kind].season}`}">`
          + `<i>${pictureOf(kind, state.era, this.baseUrl)}</i><span class="tag"><b>${wait ? 'Put up' : has ? BUILDINGS[kind].name.split(' ').at(-1) : '?'}</b></span></button>`;
      }).join('')}</div>`,
      over: `${stallTabs(state, this.id)}<span class="note"><b class="line">${words}</b></span>`,
    }));
    setText(panel.dyn('festival')!, f.left > 0 ? formatTime(f.left) : f.wait > 0 ? formatTime(f.wait) : `${Math.floor(f.share * 100)}%`);
  }

  override act(act: string, target: HTMLElement, state: GameState): void {
    super.act(act, target, state);
    if (act === 'festival') this.host.festival(target.dataset.festival as FestivalKind);
  }
}
