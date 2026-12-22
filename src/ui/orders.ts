// The strips about trade: the order board with a caravan's big order, and the
// travelling merchant. They share their groups, over the strip, with the fish
// book. What is asked for comes from trade.ts.

import { icon, type IconName } from '../icons';
import type { Stored } from '../sim/defs';
import type { GameState } from '../sim/state';
import { merchantHere } from '../sim/trade';
import { formatTime, number, setText } from './dom';
import { button, dyn, note, tabsHtml, type Panel, type PanelView } from './panel';
import { boardOf, dealOf, type Deal, type TradePart } from './trade';

export type StallId = 'orders' | 'merchant' | 'fishbook';

/** What the strips behind the order board can do. */
export interface StallHost {
  /** Opens another of them. */
  open(id: StallId): void;
  fill(order: number): void;
  discard(order: number): void;
  /** Makes the merchant's deal once. */
  swap(): void;
  /** Shows where something comes from. */
  source(what: Stored): void;
}

const STALLS: readonly { id: StallId; name: string; icon: IconName }[] = [
  { id: 'orders', name: 'Orders', icon: 'orders' }, { id: 'merchant', name: 'Merchant', icon: 'merchant' },
  { id: 'fishbook', name: 'Fish book', icon: 'fish' },
];

/** The groups over the strip. The merchant's is there while he is. */
export function stallTabs(state: GameState, open: StallId): string {
  return tabsHtml(STALLS.filter((s) => s.id !== 'merchant' || open === 'merchant' || merchantHere(state)), open);
}

/** One of the strips behind the order board: a tap on a group goes to another. */
export abstract class Stall implements PanelView {
  abstract readonly id: StallId;
  constructor(protected host: StallHost) {}
  abstract update(panel: Panel, state: GameState): void;

  act(act: string, button: HTMLElement, _state: GameState): void {
    if (act === 'tab' && button.dataset.tab !== this.id) this.host.open(button.dataset.tab as StallId);
  }
}

/** A part of a trade in words, for screen readers. */
const words = (p: TradePart): string => `${number(p.count)} ${p.name}`;

/**
 * After an order goes the row closes up under the finger: for this long
 * (milliseconds) a second tap must not land on the next one's button.
 */
const CALM = 400;

export class OrdersView extends Stall {
  readonly id = 'orders';
  private calmUntil = 0;
  /** The order whose bin was tapped once: the next tap throws it away. */
  private sure = 0;

  update(panel: Panel, state: GameState): void {
    const board = boardOf(state);
    const key = board.map((s) => ('id' in s ? `${s.id}${s.ready}` : '-')).join('|');
    panel.write(`orders|${this.sure}|${merchantHere(state)}|${key}`, 'pretty', 'Orders', () => ({
      middle: board.length ? board.map((s, i) => {
        if (!('id' in s)) return `<p class="card-note" role="img" aria-label="A new order comes soon">${icon('time')}${dyn(`slot-${i}`)}</p>`;
        const w = s.want;
        const inside = `${icon(w.icon)}<span>${dyn(`have-${s.id}`)}<small>/${number(w.count)}</small></span>`;
        const want = s.ready ? `<span class="want" role="img" aria-label="${words(w)}: enough">${inside}</span>`
          : `<button class="want low" data-act="source" data-want="${w.what}" aria-label="${words(w)}: ${number(w.have)} in store. Where it comes from">${inside}</button>`;
        const sure = this.sure === s.id;
        return `<div class="order${s.leavesAt === undefined ? '' : ' caravan'}">`
          + (s.leavesAt === undefined ? '' : `<span class="until" role="img" aria-label="The caravan's order">${icon('caravan')}${dyn('leaves')}</span>`)
          + `<span class="wants">${want}</span>`
          + `<span class="gain"><span class="cost">${icon('coins')}<b>+${number(s.coins)}</b></span><span class="cost">${icon('star')}<b>+${number(s.xp)}</b></span></span>`
          + button('go', 'fill', `Fill for ${number(s.coins)} coins`, '<span><b>Fill</b></span>', ` data-order="${s.id}"${s.ready ? '' : ' disabled'}`)
          + (s.leavesAt === undefined ? button(sure ? 'danger' : 'quiet', 'discard', sure ? 'Tap again to throw it away' : 'Throw away', icon('sweep'), ` data-order="${s.id}"`) : '')
          + '</div>';
      }).join('') : note('orders', 'Orders come once your village makes something.'),
      over: stallTabs(state, this.id),
    }));
    board.forEach((s, i) => {
      if (!('id' in s)) setText(panel.dyn(`slot-${i}`)!, formatTime(s.readyAt - state.time));
      else setText(panel.dyn(`have-${s.id}`)!, number(s.want.have));
      if ('leavesAt' in s) setText(panel.dyn('leaves')!, formatTime(s.leavesAt! - state.time));
    });
  }

  override act(act: string, target: HTMLElement, state: GameState): void {
    super.act(act, target, state);
    const id = Number(target.dataset.order);
    if (act === 'source') this.host.source(target.dataset.want as Stored);
    if ((act !== 'fill' && act !== 'discard') || performance.now() < this.calmUntil) return;
    if (act === 'discard' && this.sure !== id) {
      this.sure = id;
      return;
    }
    this.sure = 0;
    this.calmUntil = performance.now() + CALM;
    if (act === 'fill') this.host.fill(id);
    else this.host.discard(id);
  }
}

export class MerchantView extends Stall {
  readonly id = 'merchant';

  update(panel: Panel, state: GameState): void {
    const here = merchantHere(state);
    const deal = dealOf(state);
    panel.write(`merchant|${here}|${deal && `${words(deal.gives)}|${words(deal.gets)}|${deal.left}|${deal.why}`}`, 'pretty', 'Merchant', () => ({
      who: icon('merchant'), name: 'Merchant', facts: here ? `<span class="fact">${icon('time')}${dyn('leaves')}</span>` : '',
      middle: deal ? this.deal(deal) : note('merchant', here ? 'Nothing more to trade today.' : 'He has moved on. He will be back.'),
      over: stallTabs(state, this.id),
    }));
    const left = panel.dyn('leaves');
    if (left) setText(left, formatTime(state.merchant.leavesAt - state.time));
  }

  private deal(d: Deal): string {
    const part = (p: TradePart, sign = ''): string => `<span class="cost">${icon(p.icon)}<b>${sign}${number(p.count)}</b></span>`;
    const what = `${words(d.gives)} for ${words(d.gets)}`;
    return `<div class="order"><span class="swap" role="img" aria-label="${what}">${part(d.gives)}<i class="arrow"></i>${part(d.gets, '+')}</span>`
      + `<small class="why">${d.why ?? `${d.left} more`}</small>`
      + `${button('go', 'merchant-swap', `Swap ${what}`, '<span><b>Swap</b></span>', d.why ? ' disabled' : '')}</div>`;
  }

  override act(act: string, target: HTMLElement, state: GameState): void {
    super.act(act, target, state);
    if (act === 'merchant-swap') this.host.swap();
  }
}
