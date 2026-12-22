// The season's festivals: the bar that ordinary play fills, what a festival gives, and saves.

import { describe, expect, it } from 'vitest';
import {
  BUILDINGS, DAY_SECONDS, FESTIVALS, FESTIVAL_BASKET, FESTIVAL_DEEDS, FESTIVAL_EXTRA_SHARE, FESTIVAL_HAPPINESS, FESTIVAL_MINUTE_POINTS,
  FESTIVAL_ORDER, FESTIVAL_POINTS, FESTIVAL_SECONDS, FESTIVAL_SQUARE, SEASON_DAYS, SEASON_ORDER, type Deed, type FestivalKind,
} from '../src/sim/defs';
import { cheer, festivalAt, festivalOf, festivalOn, stepFestivals } from '../src/sim/festivals';
import { isDecoration } from '../src/sim/categories';
import { deserialize, serialize } from '../src/sim/save';
import { step, stepEconomy } from '../src/sim/sim';
import { canPutUp, insertBuilding, limitOf, newGame, placeBuilding, placementError, removeBuilding, townHall, type GameState } from '../src/sim/state';
import { seasonAt } from '../src/sim/weather';

/** A village at noon of the first day of a season, counted from its first. */
function village(season = 0): GameState {
  const state = newGame(4);
  state.longDay = false;
  state.time = (season * SEASON_DAYS + 0.2) * DAY_SECONDS;
  return state;
}

const bar = (state: GameState): number => state.festivals.bars.reduce((a, b) => a + b, 0);

function hold(state: GameState): FestivalKind {
  state.festivals.bars[SEASON_ORDER.indexOf(seasonAt(state))] = FESTIVAL_POINTS;
  stepFestivals(state);
  return state.festivals.now!;
}

/** Goes on to the next season, with no festival on. */
function nextSeason(state: GameState): void {
  state.time += SEASON_DAYS * DAY_SECONDS;
  stepFestivals(state);
}

const reload = (state: GameState): GameState | null => deserialize(JSON.parse(JSON.stringify(serialize(state, 0))), true);

function spot(state: GameState, kind: FestivalKind): { x: number; y: number } {
  const hall = townHall(state)!;
  for (let y = hall.y - 6; y < hall.y + 9; y++) for (let x = hall.x - 6; x < hall.x + 9; x++) if (placementError(state, kind, x, y, true) === null) return { x, y };
  throw new Error('no room');
}

describe('the bar of the season', () => {
  it('has three festivals for each season, each with a decoration of its own', () => {
    for (const season of SEASON_ORDER) expect(FESTIVAL_ORDER.filter((k) => FESTIVALS[k].season === season), season).toHaveLength(3);
    for (const kind of FESTIVAL_ORDER) {
      expect(isDecoration(kind), kind).toBe(true);
      expect([BUILDINGS[kind].cost, BUILDINGS[kind].xp, BUILDINGS[kind].category], kind).toEqual([0, 0, null]);
    }
  });

  it('fills by each deed, and by less for more in the same minute', () => {
    for (const deed of Object.keys(FESTIVAL_DEEDS) as Deed[]) {
      const state = village();
      cheer(state, deed);
      const { points } = FESTIVAL_DEEDS[deed];
      const full = Math.min(points, FESTIVAL_MINUTE_POINTS);
      expect(bar(state), deed).toBeCloseTo(full + (points - full) * FESTIVAL_EXTRA_SHARE);
    }
    const state = village();
    for (let i = 0; i < FESTIVAL_MINUTE_POINTS + 8; i++) cheer(state, 'harvest');
    expect(bar(state)).toBeCloseTo(FESTIVAL_MINUTE_POINTS + 8 * FESTIVAL_EXTRA_SHARE);
    state.time += 60;
    cheer(state, 'harvest');
    expect(bar(state)).toBeCloseTo(FESTIVAL_MINUTE_POINTS + 8 * FESTIVAL_EXTRA_SHARE + 1);
  });

  it('keeps what is in it until its season comes again', () => {
    const state = village();
    cheer(state, 'wish');
    nextSeason(state);
    cheer(state, 'fish');
    expect(state.festivals.bars).toEqual([8, 4, 0, 0]);
    for (let i = 0; i < 3; i++) nextSeason(state);
    expect(festivalOf(state)).toMatchObject({ kind: 'festival_kites', share: 8 / FESTIVAL_POINTS, wait: 0 });
  });
});

describe('a festival', () => {
  it('begins when the bar is full, gives its decoration, lifts every home and ends', () => {
    const state = village();
    expect(hold(state)).toBe('festival_kites');
    expect(state.events).toContainEqual({ type: 'festival', kind: 'festival_kites', basket: null });
    expect(festivalOn(state)).toBe(true);
    expect(festivalOf(state)).toMatchObject({ kind: 'festival_kites', left: FESTIVAL_SECONDS });
    // Nothing more comes in this season.
    cheer(state, 'research');
    expect(bar(state)).toBe(0);
    state.time += FESTIVAL_SECONDS;
    stepFestivals(state);
    expect(festivalOn(state)).toBe(false);
    const next = festivalOf(state);
    expect(next.kind).toBe('festival_sun_catcher');
    expect(next.wait).toBeGreaterThan(0);
    expect(next.wait).toBeLessThan(SEASON_DAYS * DAY_SECONDS);
  });

  it('is another each year until the village has all twelve, and then brings a basket of what there is least of', () => {
    const state = village();
    const held: FestivalKind[] = [];
    for (let i = 0; i < 12; i++) {
      held.push(hold(state));
      nextSeason(state);
    }
    expect(new Set(held).size).toBe(12);
    expect(held.slice(0, 5)).toEqual(['festival_kites', 'festival_sun_catcher', 'festival_straw_giant', 'festival_ice_garden', 'festival_chimes']);
    Object.assign(state, { food: 100, wood: 90, stone: 3, events: [] });
    const kind = hold(state);
    const count = Math.round(limitOf(state, 'stone') * FESTIVAL_BASKET);
    expect(state.events).toEqual([{ type: 'festival', kind, basket: { what: 'stone', count } }]);
    expect(state.stone).toBe(3 + count);
    expect(state.festivals.won).toHaveLength(12);
  });

  it('that was missed comes back the next year', () => {
    const state = village(4);
    expect(festivalAt(state)).toBe('festival_kites');
  });

  it('brings the villagers to the square, by night too', () => {
    const state = village();
    const hall = townHall(state)!;
    for (let i = 0; i < 4; i++) {
      const at = spot(state, 'festival_kites');
      insertBuilding(state, 'cottage', at.x, at.y);
    }
    state.food = 200;
    for (const b of state.buildings) if (b.kind === 'cottage') b.happiness = 90;
    for (let t = 0; t < 240; t++) stepEconomy(state, 1);
    expect(state.citizens.length).toBeGreaterThan(4);
    state.time = 0.7 * DAY_SECONDS;
    const { w, h } = BUILDINGS[hall.kind];
    const there = (): number => state.citizens.filter((c) => !c.hidden && c.x >= hall.x - FESTIVAL_SQUARE && c.x <= hall.x + w + FESTIVAL_SQUARE
      && c.y >= hall.y - FESTIVAL_SQUARE && c.y <= hall.y + h + FESTIVAL_SQUARE).length;
    hold(state);
    let most = 0;
    for (let i = 0; i < 1200; i++) {
      step(state, 0.1);
      most = Math.max(most, there());
    }
    expect(most).toBeGreaterThanOrEqual(3);
    expect(FESTIVAL_HAPPINESS).toBeGreaterThan(0);
  });
});

describe('a decoration that was won', () => {
  it('is put up for nothing, once, and can be put away and put up again', () => {
    const state = village();
    const { x, y } = spot(state, 'festival_kites');
    expect(placementError(state, 'festival_kites', x, y)).toBe('limit');
    hold(state);
    const { coins, xp } = state;
    expect(canPutUp(state, 'festival_kites')).toBe(true);
    const b = placeBuilding(state, 'festival_kites', x, y)!;
    expect(b).not.toBeNull();
    const other = spot(state, 'festival_kites');
    expect(placementError(state, 'festival_kites', other.x, other.y)).toBe('limit');
    expect(removeBuilding(state, b.id)).toEqual({ coins: 0, wood: 0, stone: 0 });
    expect(placeBuilding(state, 'festival_kites', other.x, other.y)).not.toBeNull();
    expect([state.coins, state.xp]).toEqual([coins, xp]);
  });
});

describe('saves', () => {
  it('keep the bars, what was won and the festival that is on', () => {
    const state = village();
    hold(state);
    const { x, y } = spot(state, 'festival_kites');
    placeBuilding(state, 'festival_kites', x, y);
    state.festivals.bars[2] = 12.5;
    const loaded = reload(state)!;
    expect(loaded.festivals).toEqual(state.festivals);
    expect(loaded.buildings.some((b) => b.kind === 'festival_kites')).toBe(true);
  });

  it('from before the festivals begin with the season they stand in', () => {
    const state = village(6);
    const { fe: _, ...old } = serialize(state, 0);
    const loaded = deserialize(JSON.parse(JSON.stringify(old)), true)!;
    expect(festivalOf(loaded)).toEqual({ kind: 'festival_straw_giant', share: 0, left: 0, wait: 0 });
  });

  it('that make no sense are refused', () => {
    const good = serialize(village(), 0);
    for (const fe of [[], [[0, 0, 0], -1, [], 0, 0, 0, 0], [[0, 0, 0, -1], -1, [], 0, 0, 0, 0], [[0, 0, 0, 0], -1, ['cottage'], 0, 0, 0, 0], [[0, 0, 0, 0], -1, ['festival_whale', 'festival_whale'], 0, 0, 0, 0]]) {
      expect(deserialize(JSON.parse(JSON.stringify({ ...good, fe })), true), JSON.stringify(fe)).toBeNull();
    }
  });
});
