// What orders, caravans and the travelling merchant ask for and give, as parts
// a menu can show: a picture, a count and how much of it the village has. This
// is the only file of the interface that knows how the rules write a trade
// down. When they change, change this file and nothing else.

import type { IconName } from '../icons';
import { GOOD_INFO, type GoodKind } from '../sim/defs';
import type { GameState, Order } from '../sim/state';
import { buyError, canFill, caravanHere, merchantHere, merchantOffer } from '../sim/trade';
import { goodIcon } from './resources';

export interface TradePart {
  icon: IconName;
  name: string;
  count: number;
  /** What the village has of it. */
  have: number;
  /** What the rules call it, for `orderSource`. Coins have none. */
  good?: GoodKind;
}

export interface OrderCard {
  id: number;
  wants: TradePart[];
  coins: number;
  xp: number;
  ready: boolean;
  /** The caravan's: game time it leaves at. */
  leavesAt?: number;
}

/** A place on the board: an order, or the game time the next one comes. */
export type Slot = OrderCard | { readyAt: number };

/** One thing the merchant does: he takes `gives` and hands over `gets`. */
export interface Deal {
  id: 'sell' | 'buy';
  gives: TradePart[];
  gets: TradePart[];
  /** How often it can be done, each with a button; empty when it cannot be done now. */
  times: number[];
  /** Why not, in a word or two. */
  why?: string;
  /** What a button names, so that a second tap never makes another deal: the order it is for. */
  order?: number;
}

function goodPart(state: GameState, good: GoodKind, count: number): TradePart {
  return { icon: goodIcon(good), name: GOOD_INFO[good].name.toLowerCase(), count, have: state.goods[good], good };
}

function coinPart(state: GameState, count: number): TradePart {
  return { icon: 'coins', name: 'coins', count, have: Math.floor(state.coins) };
}

function cardOf(state: GameState, order: Order): OrderCard {
  return { id: order.id, wants: order.items.map((i) => goodPart(state, i.good, i.count)), coins: order.coins, xp: order.xp, ready: canFill(state, order) };
}

/** Everything on the board, a caravan's big order first. */
export function boardOf(state: GameState): Slot[] {
  const board: Slot[] = state.orders.map((s) => (s.order ? cardOf(state, s.order) : { readyAt: s.readyAt }));
  if (caravanHere(state)) board.unshift({ ...cardOf(state, state.caravan.order!), leavesAt: state.caravan.leavesAt });
  return board;
}

/** What the merchant offers while he is here. */
export function dealsOf(state: GameState): Deal[] {
  if (!merchantHere(state)) return [];
  const m = state.merchant;
  const deals: Deal[] = [];
  if (m.want && m.wantLeft > 0) {
    const most = Math.min(state.goods[m.want], m.wantLeft);
    deals.push({
      id: 'sell', gives: [goodPart(state, m.want, 1)], gets: [coinPart(state, m.wantPrice)],
      times: most > 1 ? [1, most] : most ? [1] : [], why: most ? undefined : 'None in store',
    });
  }
  const offer = merchantOffer(state);
  if (offer) {
    const error = buyError(state, offer.orderId);
    deals.push({
      id: 'buy', gives: [coinPart(state, offer.price)], gets: offer.items.map((i) => goodPart(state, i.good, i.count)),
      times: error ? [] : [1], why: error === 'coins' ? 'Not enough coins' : error ? 'No room in store' : undefined, order: offer.orderId,
    });
  }
  return deals;
}
