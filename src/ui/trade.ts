// What caravans, wishes and the travelling merchant ask for and give, as parts
// a menu can show: a picture, a count and how much of it the village has. This
// is the only file of the interface that knows how the rules write a trade
// down. When they change, change this file and nothing else.

import type { IconName } from '../icons';
import type { Stored } from '../sim/defs';
import type { GameState } from '../sim/state';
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

/** The caravan's big order. */
export interface OrderCard {
  id: number;
  want: TradePart;
  coins: number;
  xp: number;
  ready: boolean;
  /** Game time the caravan leaves at. */
  leavesAt: number;
}

/** What the merchant does: he takes `gives` and hands over `gets`. */
export interface Deal {
  gives: TradePart;
  gets: TradePart;
  /** How often he does it yet. */
  left: number;
  /** Why it cannot be done now, in a word or two. */
  why?: string;
}

/** So many of a resource, with what the village has of it. */
export function partOf(state: GameState, what: Stored, count: number): TradePart {
  return { ...given(what, state.era), count, have: Math.floor(state[what]), what };
}

/** What the caravan at the stop asks for, or null when there is none. */
export function caravanOf(state: GameState): OrderCard | null {
  const { order, leavesAt } = state.caravan;
  if (!order || !caravanHere(state)) return null;
  return { id: order.id, want: partOf(state, order.want, order.count), coins: order.coins, xp: order.xp, ready: canFill(state, order), leavesAt };
}

/** What the merchant offers, or null when he is away or has nothing more to trade. */
export function dealOf(state: GameState): Deal | null {
  const { deal, dealsLeft } = state.merchant;
  const error = swapError(state);
  if (!deal || error === 'gone') return null;
  const gives = partOf(state, deal.take, deal.takes);
  return {
    gives, gets: partOf(state, deal.give, deal.gives), left: dealsLeft,
    why: error === 'short' ? `Only ${gives.have.toLocaleString('en-US')} in store` : error ? 'No room in store' : undefined,
  };
}
