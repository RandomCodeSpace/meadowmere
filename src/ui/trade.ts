// What orders, caravans and the travelling merchant ask for and give, as parts
// a menu can show: a picture, a count and how much of it the village has. This
// is the only file of the interface that knows how the rules write a trade
// down. When they change, change this file and nothing else.

import type { IconName } from '../icons';
import type { Stored } from '../sim/defs';
import type { GameState, Order } from '../sim/state';
import { canFill, caravanHere, swapError } from '../sim/trade';
import { given } from './resources';

export interface TradePart {
  icon: IconName;
  name: string;
  count: number;
  /** What the village has of it. */
  have: number;
  /** What the rules call it, for `orderSource`. */
  what: Stored;
}

export interface OrderCard {
  id: number;
  want: TradePart;
  coins: number;
  xp: number;
  ready: boolean;
  /** The caravan's: game time it leaves at. */
  leavesAt?: number;
}

/** A place on the board: an order, or the game time the next one comes. */
export type Slot = OrderCard | { readyAt: number };

/** What the merchant does: he takes `gives` and hands over `gets`. */
export interface Deal {
  gives: TradePart;
  gets: TradePart;
  /** How often he does it yet. */
  left: number;
  /** Why it cannot be done now, in a word or two. */
  why?: string;
}

function part(state: GameState, what: Stored, count: number): TradePart {
  return { ...given(what, state.era), count, have: Math.floor(state[what]), what };
}

function cardOf(state: GameState, order: Order): OrderCard {
  return { id: order.id, want: part(state, order.want, order.count), coins: order.coins, xp: order.xp, ready: canFill(state, order) };
}

/** Everything on the board, a caravan's big order first. */
export function boardOf(state: GameState): Slot[] {
  const board: Slot[] = state.orders.map((s) => (s.order ? cardOf(state, s.order) : { readyAt: s.readyAt }));
  if (caravanHere(state)) board.unshift({ ...cardOf(state, state.caravan.order!), leavesAt: state.caravan.leavesAt });
  return board;
}

/** What the merchant offers, or null when he is away or has nothing more to trade. */
export function dealOf(state: GameState): Deal | null {
  const { deal, dealsLeft } = state.merchant;
  const error = swapError(state);
  if (!deal || error === 'gone') return null;
  const gives = part(state, deal.take, deal.takes);
  return {
    gives, gets: part(state, deal.give, deal.gives), left: dealsLeft,
    why: error === 'short' ? `Only ${gives.have.toLocaleString('en-US')} in store` : error ? 'No room in store' : undefined,
  };
}
