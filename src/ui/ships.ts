// The strip of the ships at anchor: what each one wants or brings, and for how
// long. One tap hands over what it asks for, or goes to the place it is about.

import { icon, iconName } from '../icons';
import type { Stored } from '../sim/defs';
import { shipsOf, type ShipView } from '../sim/ships';
import type { GameState } from '../sim/state';
import { escapeHtml, formatTime, number, setText } from './dom';
import { Stall, stallTabs, wantHtml, words, type StallHost } from './orders';
import { button, dyn, note, type Panel } from './panel';
import { partOf } from './trade';

/** Why nothing can be handed over, in a word or two, where the count of the goods does not say it. */
const WHY: Partial<Record<NonNullable<ShipView['why']>, string>> = { room: 'No room in store', idle: 'Nothing to help now', on: 'Rowing' };

export class ShipsView extends Stall {
  readonly id = 'ships';

  /** `first` is the ship that was tapped: it stands in front. */
  constructor(host: StallHost, private first = 0) {
    super(host);
  }

  update(panel: Panel, state: GameState): void {
    const ships = shipsOf(state).sort((a, b) => Number(b.id === this.first) - Number(a.id === this.first));
    panel.write(`ships|${ships.map((s) => `${s.id}${s.why}${s.good}${s.text}`).join('|')}`, 'pretty', 'Ships', () => ({
      middle: ships.map((s) => this.card(state, s)).join('') || note('boat', 'No ship wants anything just now.'),
      over: stallTabs(state, this.id),
    }));
    for (const s of ships) {
      setText(panel.dyn(`left-${s.id}`)!, formatTime(s.left));
      const have = panel.dyn(`have-${s.id}`);
      if (have) setText(have, number(s.what ? Math.floor(state[s.what]) : s.have));
      const price = panel.dyn(`price-${s.id}`);
      if (price) setText(price, s.gains[0]!.text);
    }
  }

  private card(state: GameState, s: ShipView): string {
    const want = s.what && s.why !== 'on' ? partOf(state, s.what, s.need) : null;
    const why = s.why ? WHY[s.why] : undefined;
    return `<div class="order ship"><span class="until">${icon(iconName(s.emoji))}${dyn(`left-${s.id}`)}</span>`
      + `<span class="asks"><b class="who-asks">${escapeHtml(s.name)}</b><b>${escapeHtml(s.text)}</b>${!s.what && s.need > 1 ? `<small>${dyn(`have-${s.id}`)}/${s.need}</small>` : ''}${why ? `<small>${why}</small>` : ''}</span>`
      + (!want ? '' : s.why === 'short' ? wantHtml(s.id, want, false)
        // There is enough: only what is asked.
        : `<span class="wants"><span class="want" role="img" aria-label="${words(want)}: enough">${icon(want.icon)}<b>${number(want.count)}</b></span></span>`)
      + `<span class="gain">${s.gains.map((g, i) => `<span class="cost">${icon(iconName(g.emoji))}${s.kind === 'trader' && i === 0 ? dyn(`price-${s.id}`) : `<b>${escapeHtml(g.text)}</b>`}${s.good && i === 0 ? icon('upgrade') : ''}</span>`).join('')}</span>`
      + (s.what ? button('go', 'ship', 'Give', `<span><b>Give</b></span>`, ` data-ship="${s.id}"${s.give ? '' : ' disabled'}`)
        : button('also', 'ship', 'Show me', '<span><b>Show me</b></span>', ` data-ship="${s.id}"`)) + '</div>';
  }

  override act(act: string, target: HTMLElement, state: GameState): void {
    super.act(act, target, state);
    if (act === 'source') this.host.source(target.dataset.want as Stored);
    if (act === 'ship') this.host.ship(Number(target.dataset.ship));
  }
}
