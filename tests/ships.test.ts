// The ships at anchor that want something: the kinds as data, when they come, what each asks and gives, and saves.

import { describe, expect, it } from 'vitest';
import {
  BUILDINGS, LANDMARKS, ERAS, FISH, REQUEST_GIFTS, SHIPS, SHIPS_AT_ONCE, SHIP_CRATE_SHARE, SHIP_DOCK_PAY, SHIP_FIND_MAX, SHIP_FIND_MIN, SHIP_FIRST, SHIP_MAX_GAP, SHIP_MAX_SHARE,
  SHIP_MIN_GAP, SHIP_PARTS, SHIP_PAY, SHIP_PRICE_CYCLE, SHIP_PRICE_MAX, SHIP_PRICE_MIN, SHIP_RACE_SECONDS, SHIP_RESEARCH_SECONDS, SHIP_STAY,
  SHIP_WORK_SECONDS, SHIP_XP, SHIP_XP_GIFT, SIGHTS, STORES, VALUE, type FishKind, type ShipKind,
} from '../src/sim/defs';
import { resourceInfo } from '../src/sim/eras';
import { iconName } from '../src/icons';
import { toPutUp } from '../src/sim/categories';
import { stepFestivals } from '../src/sim/festivals';
import { newJob } from '../src/sim/goods';
import { gladness, requestsOf } from '../src/sim/requests';
import { startResearch } from '../src/sim/research';
import { deserialize, serialize } from '../src/sim/save';
import { recompute, stepEconomy } from '../src/sim/sim';
import { findPlace, giveShip, makeShip, shipCoins, shipError, shipMore, shipPrice, shipsAtOnce, shipsOf, showSight, stepShips } from '../src/sim/ships';
import {
  centreOf, emptyState, insertBuilding, limitOf, placeBuilding, placementError, refreshCapacity, removeBuilding, tileIndex, townHall,
  type GameState, type Ship,
} from '../src/sim/state';
import { WEATHER_SPELL_SECONDS } from '../src/sim/defs';
import { weatherAt } from '../src/sim/weather';
import { ask, put } from './helpers';

const KINDS = Object.keys(SHIPS) as ShipKind[];
const reload = (state: GameState): GameState | null => deserialize(JSON.parse(JSON.stringify(serialize(state, 0))), true);

/** A village in `era` with a farm, workplaces, a jetty by a pond and a store half full. */
function village(era = 2, seed = 777): GameState {
  const state = emptyState(seed);
  state.water.fill(0);
  for (let y = 60; y < 66; y++) for (let x = 40; x < 50; x++) state.water[tileIndex(x, y)] = 1;
  state.owned.fill(1);
  insertBuilding(state, ERAS[Math.min(era, ERAS.length - 1)]!.hall, 45, 45);
  for (const kind of ['school_4', 'windmill', 'woodcutter_lodge', 'stonecutter_yard', 'barn'] as const) put(state, kind);
  insertBuilding(state, 'jetty', 44, 59);
  const home = insertBuilding(state, 'cottage', 30, 30);
  home.happiness = 70;
  state.wildBelow = 0;
  state.level = 10;
  state.time = SHIP_FIRST;
  refreshCapacity(state);
  recompute(state);
  for (const what of STORES) state[what] = Math.floor(limitOf(state, what) / 2);
  state.coins = 5000;
  // Ages the game does not have yet are asked for by name.
  state.era = era;
  return state;
}

/** What has to be true before a ship of this kind comes. */
function ready(state: GameState, kind: ShipKind): void {
  const { during, gives } = SHIPS[kind];
  if (during === 'wind') while (!['windy', 'storm'].includes(weatherAt(state))) state.time += WEATHER_SPELL_SECONDS;
  if (during === 'festival') {
    state.festivals.now = 'festival_kites';
    state.festivals.until = state.time + 200;
  }
  if (gives === 'research') startResearch(state, 'fire_keeping');
  if (gives === 'work') {
    const b = put(state, 'barn_4');
    b.improvement = { to: 'barn_5', startedAt: state.time };
    state.sites.push(b);
  }
  if (gives === 'landmark') state.restoring = { kind: 'old_lighthouse', ...newJob() };
}

/** A ship of this kind in the first place at anchor. */
function ship(state: GameState, kind: ShipKind): Ship {
  ready(state, kind);
  for (let i = 0; i < 3000; i++) {
    const s = makeShip(state);
    if (s?.kind !== kind) continue;
    state.ships.slots[0] = { ship: s, nextAt: state.time + 400 };
    state.ships.last = kind;
    if (s.what) state[s.what] = Math.max(state[s.what], s.need);
    return s;
  }
  throw new Error(`no ${kind}`);
}

const eraOf = (kind: ShipKind): number => SHIPS[kind].age - 1;

describe('the kinds of ship', () => {
  it('are enough, in every age, with short words and a picture, and most take goods and give no coins', () => {
    expect(KINDS.length).toBeGreaterThanOrEqual(8);
    // Each has a name of its own.
    expect(new Set(KINDS.map((k) => SHIPS[k].name)).size).toBe(KINDS.length);
    for (let age = 1; age <= 7; age++) expect(KINDS.some((k) => SHIPS[k].age === age), `age ${age}`).toBe(true);
    for (const kind of KINDS) {
      expect(SHIPS[kind].text.length, kind).toBeLessThanOrEqual(46);
      expect(SHIPS[kind].name.length, kind).toBeLessThanOrEqual(18);
      expect(iconName(SHIPS[kind].emoji), kind).not.toBe('unknown');
    }
    const takes = KINDS.filter((k) => ['bring', 'swap', 'race', 'parts', 'sell'].includes(SHIPS[k].ask.do));
    expect(takes.length).toBeGreaterThan(KINDS.length / 2);
    expect(KINDS.filter((k) => SHIPS[k].gives === 'coins')).toEqual(['trader']);
    for (const kind of SIGHTS) expect(BUILDINGS[kind]).toBeTruthy();
  });

  it('come only from their age on', () => {
    for (let era = 0; era < 7; era++) {
      const state = village(era);
      const seen = new Set<ShipKind>();
      for (let i = 0; i < 500; i++) seen.add(makeShip(state)!.kind);
      for (const kind of seen) expect(eraOf(kind), `${kind} in era ${era}`).toBeLessThanOrEqual(era);
      expect(seen.size, `era ${era}`).toBeGreaterThanOrEqual(4);
    }
  });

  it('ask only for goods the village makes, never more than a share of the store, and more from a full one', () => {
    for (let era = 0; era < 7; era++) {
      const state = village(era);
      for (let i = 0; i < 300; i++) {
        const s = makeShip(state)!;
        if (s.what) expect(s.need, s.kind).toBeLessThanOrEqual(limitOf(state, s.what) * SHIP_MAX_SHARE);
        if (s.gives) expect(s.count * VALUE[s.gives], s.kind).toBeGreaterThan(s.need * VALUE[s.what!]);
      }
    }
    const state = village(4);
    const half = ship(state, 'big_order');
    const full = village(4);
    for (const what of STORES) full[what] = limitOf(full, what);
    expect(ship(full, 'big_order').need / limitOf(full, 'food')).toBeGreaterThan(0.15);
    expect(half.need).toBeGreaterThan(0);

    const bare = village(0);
    for (const b of [...bare.buildings]) if (b.kind === 'stonecutter_yard' || b.kind === 'woodcutter_lodge') removeBuilding(bare, b.id);
    for (let i = 0; i < 300; i++) expect([null, 'food']).toContain(makeShip(bare)!.what);
  });
});

describe('ships coming and going', () => {
  it('come after the first minutes, every six to ten minutes, one at a time, and two from the fifth age on', () => {
    const state = village(0);
    state.time = 0;
    const came: number[] = [];
    let had = 0;
    for (let t = 1; t < 3 * 3600; t++) {
      state.time = t;
      stepShips(state);
      const now = state.ships.slots[0]!.ship?.id ?? 0;
      if (now && now !== had) came.push(t);
      had = now;
      expect(state.ships.slots[1]!.ship).toBeNull();
    }
    expect(came[0]).toBe(SHIP_FIRST);
    came.slice(1).forEach((t, i) => {
      expect(t - came[i]!).toBeGreaterThanOrEqual(SHIP_MIN_GAP - 1);
      expect(t - came[i]!).toBeLessThanOrEqual(SHIP_MAX_GAP + 1);
    });
    expect(state.events.filter((e) => e.type === 'ship')).toHaveLength(1);

    expect([0, 3, 4, 6].map((era) => shipsAtOnce({ ...state, era }))).toEqual([1, 1, 2, 2]);
    const city = village(4);
    let both = 0;
    for (let t = 0; t < 3600; t++) {
      city.time++;
      stepShips(city);
      const [a, b] = city.ships.slots.map((s) => s.ship?.kind);
      if (a && b) {
        both++;
        expect(a).not.toBe(b);
      }
    }
    expect(both).toBeGreaterThan(600);
  });

  it('go without a word and take nothing', () => {
    const state = village();
    const s = ship(state, 'gardener');
    const before = [state.coins, state.food, state.wood, state.stone, state.xp];
    state.time = s.until - 1;
    stepShips(state);
    expect(state.ships.slots[0]!.ship).toBe(s);
    expect(s.until - SHIP_FIRST).toBe(SHIP_STAY);
    state.time++;
    state.events.length = 0;
    stepShips(state);
    expect(state.ships.slots[0]!.ship).toBeNull();
    expect([state.coins, state.food, state.wood, state.stone, state.xp]).toEqual(before);
    expect(state.events).toEqual([]);
  });

  it('give more with a fishing dock or a boathouse, and need none', () => {
    const state = village(4);
    expect(shipMore(state)).toBe(1);
    put(state, 'boathouse');
    expect(shipMore(state)).toBeCloseTo(1 + SHIP_DOCK_PAY);
    put(state, 'fishing_dock');
    expect(shipMore(state)).toBeCloseTo(1 + SHIP_DOCK_PAY);
    expect(ship(state, 'explorers').xp).toBe(Math.round(SHIP_XP[4]! * SHIP_XP_GIFT * (1 + SHIP_DOCK_PAY)));
  });
});

describe('helping a ship', () => {
  it('works for every kind, gives what it says and fills the bar of the season', () => {
    for (const kind of KINDS) {
      const state = village(eraOf(kind));
      const s = ship(state, kind);
      const { ask, gives } = SHIPS[kind];
      // Its bubble shows what it wants: the goods, or the building.
      const wants = s.what ? resourceInfo(s.what, state.era).emoji : s.target ? BUILDINGS[state.byId.get(s.target)!.kind].emoji : SHIPS[kind].emoji;
      expect(shipsOf(state)[0]!.picture, kind).toBe(wants);
      expect(iconName(wants), kind).not.toBe('unknown');
      const bar = state.festivals.bars.reduce((a, b) => a + b, 0);
      const xp = state.xp;
      let last = s;
      state.events.length = 0;
      if (ask.do === 'count') {
        state.waterside.caught += s.need;
        stepShips(state);
      } else if (ask.do === 'sight') expect(showSight(state, s.target), kind).toBe(true);
      else if (ask.do === 'find') expect(findPlace(state, s.x + 0.5, s.y + 0.5), kind).toBe(true);
      else {
        for (let i = 0; i < (ask.do === 'parts' ? SHIP_PARTS : 1); i++) {
          last = state.ships.slots[0]!.ship!;
          state[last.what!] = last.need;
          if (last.gives) state[last.gives] = 0;
          expect(giveShip(state, last.id), kind).toBe(last);
          expect(state[last.what!], kind).toBe(0);
        }
      }
      if (ask.do === 'race') {
        expect(shipError(state, s)).toBe('on');
        state.time += SHIP_RACE_SECONDS;
        stepShips(state);
      }
      expect(state.ships.slots[0]!.ship, kind).toBeNull();
      const thanks = state.events.filter((e) => e.type === 'ship');
      expect(thanks, kind).toHaveLength(ask.do === 'parts' ? SHIP_PARTS : 1);
      for (const e of thanks) if (e.type === 'ship') for (const g of e.gains) expect(iconName(g.emoji), kind).not.toBe('unknown');
      expect(state.xp, kind).toBeGreaterThan(xp);
      expect(state.coins > 5000, kind).toBe(gives === 'coins');
      expect(gladness(state) > 0, kind).toBe(gives === 'glad');
      expect(REQUEST_GIFTS.filter((gift) => toPutUp(state).includes(gift)), kind).toEqual(gives === 'decor' ? [s.prize] : []);
      expect(state.waterside.book[s.prize as FishKind] ?? 0, kind).toBe(gives === 'fish' ? 1 : 0);
      if (gives === 'goods') expect(state[s.gives!], kind).toBe(s.count);
      if (state.festivals.last < 0) expect(state.festivals.bars.reduce((a, b) => a + b, 0), kind).toBeGreaterThan(bar);
    }
  });

  it('helps the running research, and the longest improvement', () => {
    const state = village(3);
    giveShip(state, ship(state, 'scholar').id);
    expect(state.research!.done).toBe(SHIP_RESEARCH_SECONDS);
    const town = village(4);
    const s = ship(town, 'builders');
    const { startedAt } = town.sites.find((b) => b.improvement)!.improvement!;
    giveShip(town, s.id);
    expect(town.sites.find((b) => b.improvement)!.improvement!.startedAt).toBe(startedAt - SHIP_WORK_SECONDS);
    // Nothing to help with: they do not come.
    const idle = village(3);
    for (let i = 0; i < 300; i++) expect(['scholar', 'builders']).not.toContain(makeShip(idle)!.kind);
  });

  it('brings a crate of what a landmark\'s step still needs, for something else, and takes nothing when no work is on', () => {
    const state = village(4);
    state.landmarks.old_lighthouse = 1;
    const s = ship(state, 'crate');
    expect(shipsOf(state)[0]!.text).toContain(LANDMARKS.old_lighthouse.name);
    const { restoring } = state;
    const { food, stone } = LANDMARKS.old_lighthouse.steps[1].goods as { food: number; stone: number };
    // The step takes food and stone, so the ship asks for wood.
    expect(s.what).toBe('wood');
    const wood = state.wood;
    state.restoring = null;
    expect([shipError(state, s), giveShip(state, s.id), state.wood]).toEqual(['idle', null, wood]);
    // It has nearly all: a crate could bring less than its share.
    state.restoring = { ...restoring!, brought: { food, wood: 0, stone: stone * 0.9 } };
    expect(shipError(state, s)).toBe('idle');
    // Never more than is missing.
    state.restoring = { ...restoring!, brought: { food: food - 7, wood: 0, stone: 0 } };
    expect(shipsOf(state)[0]!.gains.map((g) => g.text)).toEqual(['+7', `+${stone * SHIP_CRATE_SHARE}`, `+${s.xp}`]);
    expect(giveShip(state, s.id)).toBe(s);
    expect(state.restoring!.brought).toEqual({ food, wood: 0, stone: stone * SHIP_CRATE_SHARE });
    expect(state.wood).toBe(wood - s.need);
    const idle = village(4);
    for (let i = 0; i < 300; i++) expect(makeShip(idle)!.kind).not.toBe('crate');
  });

  it('writes large numbers with a comma, as wishes do', () => {
    const state = village(5);
    ship(state, 'gardener').need = 1200;
    expect(shipsOf(state)[0]!.text).toContain('1,200');
    ask(state, 'food', 1300);
    expect(requestsOf(state)[0]!.text).toContain('1,300');
  });

  it('needs the goods, and room for what comes', () => {
    const state = village(1);
    const s = ship(state, 'cargo');
    state[s.what!] = s.need - 1;
    expect([shipError(state, s), giveShip(state, s.id)]).toEqual(['short', null]);
    state[s.what!] = s.need;
    state[s.gives!] = limitOf(state, s.gives!);
    expect([shipError(state, s), giveShip(state, s.id)]).toEqual(['room', null]);
    state[s.gives!] = 0;
    expect(giveShip(state, s.id + 1)).toBeNull();
    expect(giveShip(state, s.id)).toBe(s);
    expect(giveShip(state, s.id)).toBeNull();
  });

  it('gets a price from a trader that goes up and down within its limits', () => {
    const state = village(0);
    const s = ship(state, 'trader');
    const prices: number[] = [];
    for (let t = 0; t < SHIP_PRICE_CYCLE; t++) {
      state.time++;
      prices.push(shipPrice(state, s));
      expect(shipCoins(state, s)).toBe(Math.round(s.coins * shipPrice(state, s)));
    }
    expect(Math.min(...prices)).toBeGreaterThanOrEqual(SHIP_PRICE_MIN);
    expect(Math.max(...prices)).toBeLessThanOrEqual(SHIP_PRICE_MAX);
    expect(Math.max(...prices) - Math.min(...prices)).toBeGreaterThan(0.8 * (SHIP_PRICE_MAX - SHIP_PRICE_MIN));
    expect(s.coins).toBeLessThanOrEqual(SHIP_PAY[0]! + 8);
  });

  it('hides the place of a bottle on open land not far from the hall, and only a tap near it finds it', () => {
    for (let seed = 1; seed < 30; seed++) {
      const state = village(0, seed);
      const s = ship(state, 'bottle');
      const hall = centreOf(townHall(state)!);
      const far = Math.hypot(s.x + 0.5 - hall.x, s.y + 0.5 - hall.y);
      expect(far).toBeGreaterThan(SHIP_FIND_MIN - 1.5);
      expect(far).toBeLessThan(SHIP_FIND_MAX + 1.5);
      expect(state.grid[tileIndex(s.x, s.y)] || state.water[tileIndex(s.x, s.y)]).toBeFalsy();
      expect(findPlace(state, s.x + 4, s.y)).toBe(false);
      expect(findPlace(state, s.x + 1, s.y + 1)).toBe(true);
    }
  });

  it('lets a visitor go when the building they came for is gone', () => {
    const state = village(1);
    const s = ship(state, 'passenger');
    expect(shipsOf(state)[0]!.text).toContain(BUILDINGS[state.byId.get(s.target)!.kind].name);
    expect(showSight(state, townHall(state)!.id)).toBe(false);
    removeBuilding(state, s.target);
    stepShips(state);
    expect(state.ships.slots[0]!.ship).toBeNull();
  });

  it('gives a present that is put up, put away and put up again', () => {
    const state = village(0);
    const s = ship(state, 'gardener');
    giveShip(state, s.id);
    const kind = s.prize as (typeof REQUEST_GIFTS)[number];
    let at: { x: number; y: number } | null = null;
    for (let y = 48; y < 58 && !at; y++) for (let x = 48; x < 58 && !at; x++) if (placementError(state, kind, x, y) === null) at = { x, y };
    for (let i = 0; i < 2; i++) {
      const b = placeBuilding(state, kind, at!.x, at!.y)!;
      expect(toPutUp(state)).toEqual([]);
      expect(placementError(state, kind, at!.x + 3, at!.y + 3)).toBe('limit');
      expect(removeBuilding(state, b.id)).toEqual({ coins: 0, wood: 0, stone: 0 });
      expect(toPutUp(state)).toEqual([kind]);
    }
  });

  it('gives the rare fish that is still missing first', () => {
    const rare = (Object.keys(FISH) as FishKind[]).filter((k) => FISH[k].rare);
    const state = village(1);
    for (const kind of rare.slice(1)) state.waterside.book[kind] = 1;
    expect(ship(state, 'fishmonger').prize).toBe(rare[0]);
  });
});

describe('ships in saves', () => {
  it('come back as they were, each kind, with the presents', () => {
    for (const kind of KINDS.filter((k) => eraOf(k) < ERAS.length)) {
      const state = village(eraOf(kind));
      ship(state, kind);
      state.ships.gifts = { sunflowers: 2 };
      const loaded = reload(state);
      expect(loaded, kind).not.toBeNull();
      expect(loaded!.ships, kind).toEqual(state.ships);
    }
  });

  it('begin in a village from before them', () => {
    const state = village();
    const save = JSON.parse(JSON.stringify(serialize(state, 0)));
    delete save.fl;
    const loaded = deserialize(save, true)!;
    expect(loaded.ships.slots).toHaveLength(Math.max(...SHIPS_AT_ONCE));
    loaded.time = 5000;
    // Not at once, but as soon as from one ship to the next.
    for (let i = 0; i < SHIP_MIN_GAP - 5; i++) stepEconomy(loaded, 1);
    expect(loaded.ships.last).toBeNull();
    for (let i = 0; i < SHIP_MAX_GAP - SHIP_MIN_GAP + 10; i++) stepEconomy(loaded, 1);
    expect(loaded.ships.last).not.toBeNull();
  });

  it('are refused when broken, and one of a later version has sailed', () => {
    const state = village();
    ship(state, 'gardener');
    const save = JSON.parse(JSON.stringify(serialize(state, 0)));
    const later = JSON.parse(JSON.stringify(save));
    later.fl[0][0][1][1] = 'submarine';
    expect(deserialize(later, true)).toBeNull();
    expect(deserialize(later)!.ships.slots[0]!.ship).toBeNull();
    for (const [i, value] of [[0, -1], [4, 'x'], [12, null]] as const) {
      const broken = JSON.parse(JSON.stringify(save));
      broken.fl[0][0][1][i] = value;
      expect(deserialize(broken)).toBeNull();
    }
  });
});

it('a festival brings its guests', () => {
  const state = village(1);
  state.festivals.bars.fill(1e9);
  stepFestivals(state);
  expect(ship(state, 'guests').what).toBe('food');
});
