// Where the hand needs words and where the button has its own (`saysItself` in src/ui/guide.ts), read from what the strips really write.

import { describe, expect, it } from 'vitest';
import { BUILDINGS, ERAS } from '../src/sim/defs';
import { makeShip } from '../src/sim/ships';
import { openSites, type SiteKind } from '../src/sim/sites';
import { recompute } from '../src/sim/sim';
import { defNow, insertBuilding, limitOf, newGame, townHall, type GameState } from '../src/sim/state';
import { cropCard, priceHtml } from '../src/ui/build';
import { saysItself } from '../src/ui/guide';
import { HallView, type HallHandlers } from '../src/ui/hall';
import { LandmarkView } from '../src/ui/landmark';
import { OrdersView, type StallHost } from '../src/ui/orders';
import type { Panel, PanelView, Parts } from '../src/ui/panel';
import { priceOf } from '../src/ui/resources';
import { ShipsView } from '../src/ui/ships';
import { ask, askFor } from './helpers';

/** The words on each button with this action, in the strip as the view writes it. */
function buttons(view: PanelView, state: GameState, act: string): string[] {
  let parts: Parts = {};
  const written = new Error('written');
  const panel = { write: (_key: string, _awning: string, _label: string, make: () => Parts) => { parts = make(); throw written; } };
  try {
    view.update(panel as unknown as Panel, state);
  } catch (e) {
    if (e !== written) throw e;
  }
  const html = [parts.middle, parts.actions, parts.over].join('');
  const found = [...html.matchAll(new RegExp(`<button[^>]*data-act="${act}"[^>]*>(.*?)</button>`, 'gs'))].map((m) => words(m[1]!));
  expect(found.length, act).toBeGreaterThan(0);
  return found;
}
const words = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

function village(era: number): GameState {
  const state = newGame(7);
  state.owned.fill(1);
  townHall(state)!.kind = ERAS[era]!.hall;
  state.rev++;
  recompute(state);
  Object.assign(state, { era, level: 20, coins: 1e6, quest: 60 });
  for (const what of ['food', 'wood', 'stone'] as const) state[what] = limitOf(state, what);
  return state;
}

describe('the hand has words only where the button has none', () => {
  it('leaves wishes and the town hall to their own words', () => {
    const state = village(0);
    const home = insertBuilding(state, 'cottage', 30, 30);
    ask(state, 'food', 5);
    askFor(state, 'seat', home, 1);
    const wishes = new OrdersView({} as StallHost);
    for (const text of [...buttons(wishes, state, 'fill'), ...buttons(wishes, state, 'wish')]) expect(saysItself(text), text).toBe(true);
    const raise = buttons(new HallView(townHall(state)!, '', {}, { mark: () => undefined } as unknown as HallHandlers), state, 'upgrade');
    expect(raise[0]).toMatch(/^Raise/);
    expect(saysItself(raise[0]!)).toBe(true);
  });

  it('leaves the card of a ship to its own words, goods to give or something to do', () => {
    const state = village(4);
    for (const goods of [true, false]) {
      let ship = makeShip(state);
      while (!ship || !!ship.what !== goods) ship = makeShip(state);
      state.ships.slots[0]!.ship = ship;
      expect(buttons(new ShipsView({} as StallHost), state, 'ship')).toEqual([goods ? 'Give' : 'Show me']);
    }
    for (const text of ['Give', 'Show me']) expect(saysItself(text)).toBe(true);
  });

  it('speaks for the crates of a landmark and of a Great Work, but not for “Choose a place”', () => {
    const state = village(6);
    const strip = (kind: SiteKind): LandmarkView => new LandmarkView(kind, '', () => undefined, () => undefined);
    for (const kind of ['hollow_tree', 'wind_garden'] as const) {
      expect(openSites(state)).toContain(kind);
      for (const crate of buttons(strip(kind), state, 'bring')) expect(saysItself(crate), crate).toBe(false);
    }
    for (const place of buttons(strip('sky_lift'), state, 'place')) expect(saysItself(place), place).toBe(true);
  });

  it('speaks for cards that show a picture and a price, at every age, and for the seeds', () => {
    for (const era of ERAS.keys()) {
      const state = village(era);
      for (const kind of ['cottage', 'market', 'barn', 'tavern'] as const) {
        const card = words(priceHtml(priceOf(state, defNow(state, kind))));
        expect(card, BUILDINGS[kind].kind).toMatch(/\d/);
        expect(saysItself(card), card).toBe(false);
      }
    }
    const seeds = words(cropCard(village(0), 'wheat', false, 'plant'));
    expect(saysItself(seeds), seeds).toBe(false);
    expect(saysItself('')).toBe(false);
  });
});
