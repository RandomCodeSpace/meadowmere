// The storehouse: every good the village keeps, to sell for coins. It goes away
// when the village has only the four resources: then remove this file, its
// group in orders.ts and `sell` in hud.ts.

import { icon } from '../icons';
import { GOODS, GOOD_INFO, MATERIALS, type GoodKind } from '../sim/defs';
import type { GameState } from '../sim/state';
import { compact, number } from './dom';
import { stallTabs, Stall } from './orders';
import { button, type Panel } from './panel';
import { goodIcon } from './resources';

const SHELF: GoodKind[] = [...MATERIALS, ...GOODS.map((g) => g.kind).filter((g) => !MATERIALS.some((m) => m === g))];

export class StorehouseView extends Stall {
  readonly id = 'storehouse';
  private good: GoodKind | null = null;

  update(panel: Panel, state: GameState): void {
    const room = state.goodsCapacity;
    const { good } = this;
    const n = good ? state.goods[good] : 0;
    panel.write(`store|${good}|${room}|${SHELF.map((g) => state.goods[g]).join()}`, 'work', 'Storehouse', () => ({
      name: good ? GOOD_INFO[good].name : 'Storehouse',
      facts: `<span class="fact" role="img" aria-label="Room for ${room} of each">${icon('crate')}<b>${good ? `${number(n)}/` : ''}${number(room)}</b></span>`,
      middle: `<div class="opts">${SHELF.map((g) => {
        const count = state.goods[g];
        return `<button class="card${count ? '' : ' full'}${count >= room ? ' brim' : ''}${g === good ? ' active' : ''}" data-act="good" data-good="${g}" aria-pressed="${g === good}"`
          + ` aria-label="${GOOD_INFO[g].name}: ${count} of ${room}">${icon(goodIcon(g))}<span class="tag"><b>${compact(count)}</b></span></button>`;
      }).join('')}</div>`,
      actions: good && n ? (n > 1 ? button('also', 'sell', `Sell 1 for ${GOOD_INFO[good].price} coins`, '<span><b>Sell 1</b></span>', ' data-count="1"') : '')
        + button('go', 'sell', `Sell ${n} for ${n * GOOD_INFO[good].price} coins`, `<span><b>Sell ${number(n)}</b><span class="price"><span class="cost">${icon('coins')}<b>+${number(n * GOOD_INFO[good].price)}</b></span></span></span>`, ` data-count="${n}"`) : '',
      over: stallTabs(state, this.id),
    }));
  }

  override act(act: string, target: HTMLElement, state: GameState): void {
    super.act(act, target, state);
    if (act === 'good') this.good = target.dataset.good as GoodKind;
    else if (act === 'sell' && this.good) this.host.sell(this.good, Number(target.dataset.count));
  }
}
