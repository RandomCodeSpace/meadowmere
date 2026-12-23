// The strips about trade: what villagers wish for with a caravan's big order,
// and the travelling merchant. They share their groups, over the strip, with the festival
// (festival.ts) and the fish book. What is asked for comes from trade.ts.

import { icon, iconName, type IconName } from '../icons';
import type { FestivalKind, Stored } from '../sim/defs';
import { villagerName } from '../sim/inspect';
import { requestsOf } from '../sim/requests';
import type { GameState } from '../sim/state';
import { merchantHere } from '../sim/trade';
import { escapeHtml, formatTime, number, setText } from './dom';
import { button, dyn, note, tabsHtml, type Panel, type PanelView } from './panel';
import { caravanOf, dealOf, partOf, type Deal, type TradePart } from './trade';

export type StallId = 'orders' | 'ships' | 'festival' | 'merchant' | 'fishbook';

/** What the strips behind the wishes can do. */
export interface StallHost {
  /** Opens another of them. */
  open(id: StallId): void;
  /** Hands over what a wish or the caravan asks for. */
  fill(id: number): void;
  /** Helps with a wish: opens what it takes, or goes to the villager. */
  wish(id: number): void;
  /** Makes the merchant's deal once. */
  swap(): void;
  /** Hands over what a ship asks for, or goes to the place it is about. */
  ship(id: number): void;
  /** Puts up a festival's decoration, goes to it where it stands, or says when it can be won. */
  festival(kind: FestivalKind): void;
  /** Shows where something comes from. */
  source(what: Stored): void;
}

const STALLS: readonly { id: StallId; name: string; icon: IconName }[] = [
  { id: 'orders', name: 'Wishes', icon: 'orders' }, { id: 'ships', name: 'Ships', icon: 'boat' }, { id: 'festival', name: 'Festival', icon: 'festival' }, { id: 'merchant', name: 'Merchant', icon: 'merchant' },
  { id: 'fishbook', name: 'Fish book', icon: 'fish' },
];

/** The groups over the strip. The merchant's and the ships' are there while they are. */
export function stallTabs(state: GameState, open: StallId): string {
  return tabsHtml(STALLS.filter((s) => s.id === open || (s.id === 'merchant' ? merchantHere(state) : s.id !== 'ships' || state.ships.slots.some((slot) => slot.ship))), open);
}

/** One of the strips behind the wishes: a tap on a group goes to another. */
export abstract class Stall implements PanelView {
  abstract readonly id: StallId;
  constructor(protected host: StallHost) {}
  abstract update(panel: Panel, state: GameState): void;

  act(act: string, button: HTMLElement, _state: GameState): void {
    if (act === 'tab' && button.dataset.tab !== this.id) this.host.open(button.dataset.tab as StallId);
  }
}

/** A part of a trade in words, for screen readers. */
export const words = (p: TradePart): string => `${number(p.count)} ${p.name}`;

/**
 * After a wish is granted the row closes up under the finger: for this long
 * (milliseconds) a second tap must not land on the next one's button.
 */
const CALM = 400;

export class OrdersView extends Stall {
  readonly id = 'orders';
  private calmUntil = 0;

  /** `first` is the wish that was tapped: it stands in front. */
  constructor(host: StallHost, private first = 0) {
    super(host);
  }

  update(panel: Panel, state: GameState): void {
    const caravan = caravanOf(state);
    const wishes = requestsOf(state).sort((x, y) => Number(y.id === this.first) - Number(x.id === this.first))
      .map((r) => ({ ...r, want: r.what && partOf(state, r.what, r.need) }));
    const key = wishes.map((w) => `${w.id}${w.give}${w.text}`).join('|');
    panel.write(`orders|${merchantHere(state)}|${caravan?.id}${caravan?.ready}|${key}`, 'pretty', 'Wishes', () => ({
      middle: (caravan ? `<div class="order caravan"><span class="until" role="img" aria-label="The caravan's order">${icon('caravan')}${dyn('leaves')}</span>`
        + `${wantHtml(caravan.id, caravan.want, caravan.ready)}${gainHtml(caravan)}`
        + `${button('go', 'fill', `Fill for ${number(caravan.coins)} coins`, '<span><b>Fill</b></span>', ` data-order="${caravan.id}"${caravan.ready ? '' : ' disabled'}`)}</div>` : '')
        + (wishes.map((w) => `<div class="order wish">${bubbleHtml(w)}<span class="asks"><b class="who-asks">${escapeHtml(villagerName(w.citizen, state.seed))}</b><b>${escapeHtml(w.text)}</b></span>${gainHtml(w)}`
          + (w.give ? button('go', 'fill', `Give for ${number(w.coins)} coins`, '<span><b>Give</b></span>', ` data-order="${w.id}"`)
            : button('also', 'wish', 'Show me', '<span><b>Show me</b></span>', ` data-order="${w.id}"`)) + '</div>').join('')
          || (caravan ? '' : note('orders', 'Nobody has a wish just now.'))),
      over: stallTabs(state, this.id),
    }));
    for (const w of wishes) if (!w.give && (w.want || w.need > 1)) setText(panel.dyn(`have-${w.id}`)!, number(w.want ? w.want.have : w.have));
    if (!caravan) return;
    setText(panel.dyn(`have-${caravan.id}`)!, number(caravan.want.have));
    setText(panel.dyn('leaves')!, formatTime(caravan.leavesAt - state.time));
  }

  override act(act: string, target: HTMLElement, state: GameState): void {
    super.act(act, target, state);
    const id = Number(target.dataset.order);
    if (act === 'source') this.host.source(target.dataset.want as Stored);
    if ((act !== 'fill' && act !== 'wish') || performance.now() < this.calmUntil) return;
    this.calmUntil = performance.now() + CALM;
    if (act === 'fill') this.host.fill(id);
    else this.host.wish(id);
  }
}

/** The goods asked for with how much there is; a tap on what is short shows where it comes from. */
export function wantHtml(id: number, w: TradePart, ready: boolean): string {
  const inside = `${icon(w.icon)}<span>${dyn(`have-${id}`)}<small>/${number(w.count)}</small></span>`;
  return `<span class="wants">${ready ? `<span class="want" role="img" aria-label="${words(w)}: enough">${inside}</span>`
    : `<button class="want low" data-act="source" data-want="${w.what}" aria-label="${words(w)}: ${number(w.have)} in store. Where it comes from">${inside}</button>`}</span>`;
}

/**
 * What a wish is about, as in its bubble over the village. While something is
 * missing, how much is there of how much, and a tap shows where goods come from;
 * when it is all there, only how much, with the tick.
 */
export function bubbleHtml(w: { id: number; emoji: string; need: number; give: boolean; want: TradePart | null }): string {
  const count = w.give ? `<span class="enough">${number(w.need)}${icon('check')}</span>`
    : w.need > 1 || w.want ? `<span>${dyn(`have-${w.id}`)}/${number(w.need)}</span>` : '';
  const inside = `${icon(iconName(w.emoji))}${count}`;
  if (w.want && !w.give) {
    return `<button class="bubble counts low" data-act="source" data-want="${w.want.what}" aria-label="${words(w.want)}: ${number(w.want.have)} in store. Where it comes from">${inside}</button>`;
  }
  return `<span class="bubble${count ? ' counts' : ''}">${inside}</span>`;
}

const gainHtml = (o: { coins: number; xp: number }): string =>
  `<span class="gain"><span class="cost">${icon('coins')}<b>+${number(o.coins)}</b></span><span class="cost">${icon('star')}<b>+${number(o.xp)}</b></span></span>`;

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
