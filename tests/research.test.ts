// Research at the school: the technologies as data, starting, stopping and
// finishing one, what each kind of effect does to the rules, and what a village
// from before research knows. The saves were made by the balance bot's attentive
// player on 22 December 2026, at 1, 3 and 8 hours, when perks came with the era.
import { describe, expect, it } from 'vitest';
import {
  BASE_KIND, BUILDINGS, CROPS, ERAS, GOAL_WAIT_MINUTES, GROUPS, IMPROVE_SECONDS, LEVEL_OF, OLD_PERKS, OLD_SCHOOL, REFUND, REQUEST_GAP, REQUEST_GAP_FIRST, REQUEST_QUICK, TECHS, TECH_LINES, TECH_ORDER, TEACHERS_QUICKER,
  VALUE, isKind, type BuildingKind, type Stored, type TechEffectKind, type TechKind,
} from '../src/sim/defs';
import { eraNeeds, eraNeedsMet, leftBehind } from '../src/sim/eras';
import { QUESTS, checkQuests, currentQuest } from '../src/sim/quests';
import {
  LAST_TECH_AGE, bestSchool, improveTime, keyTechs, known, learn, nextTowards, openTechs, researchError, researchLeft, researchLines, researchTime,
  researchWaits, schoolAge, startResearch, stopResearch, teachers,
} from '../src/sim/research';
import { stepRequests } from '../src/sim/requests';
import { flows } from '../src/sim/resources';
import { decodeBackup, deserialize, encodeBackupSync, serialize, type SaveData } from '../src/sim/save';
import { cropRate, momentAt, produceRate } from '../src/sim/seasons';
import { recompute, stepEconomy } from '../src/sim/sim';
import {
  addXp, amountOf, cancelImprovement, collectProduce, emptyState, improvementCost, insertBuilding, limitOf, newGame, paidFor, plantCrop, placeBuilding, refreshCapacity,
  refundOf, removeBuilding, roomFor, townHall, upgradeBuilding, upgradeError, type GameState,
} from '../src/sim/state';
import { makeCaravanOrder } from '../src/sim/trade';
import { catchUp, firstOf, improve, orderGain, pass, put } from './helpers';

const FILES = import.meta.glob<string>('./fixtures/before-research-*.json', { query: '?raw', import: 'default', eager: true });
const read = (hours: number): SaveData => JSON.parse(FILES[`./fixtures/before-research-${hours}h.json`]!) as SaveData;
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const SCHOOLS: BuildingKind[] = ['school', 'school_2', 'school_3', 'school_4', 'school_5', 'school_6', 'school_7'];

/** Bare ground in `era` with a hall, a school of the era's level and plenty of everything. */
function village(era = 0): GameState {
  const state = emptyState(777);
  state.owned.fill(1);
  insertBuilding(state, ERAS[era]!.hall, 45, 45);
  insertBuilding(state, SCHOOLS[era]!, 50, 45);
  state.level = Math.max(10, era ? BUILDINGS[ERAS[era]!.hall].level : 0);
  refreshCapacity(state);
  state.coins = 1e6;
  state.food = state.wood = state.stone = 1e5;
  // Paid already, so that only what a test does pays.
  state.quest = QUESTS.length;
  recompute(state);
  return state;
}

const purse = (state: GameState): number[] => [state.coins, state.food, state.wood, state.stone];

/** Only the research goes on: no taxes, no eating. */
function study(state: GameState, seconds: number): void {
  for (let i = 0; i < seconds; i++) stepEconomy(state, 1);
}

describe('the technologies', () => {
  it('are 42, two in each of three lines in each of seven ages', () => {
    expect(TECH_ORDER).toHaveLength(42);
    for (let age = 1; age <= 7; age++) {
      for (const line of TECH_LINES) {
        const pair = TECH_ORDER.filter((t) => TECHS[t].age === age && TECHS[t].line === line).map((t) => TECHS[t]);
        expect(pair, `${age} ${line}`).toHaveLength(2);
        expect([pair[0]!.after, pair[1]!.after]).toEqual([undefined, pair[0]!.kind]);
        expect([!!pair[0]!.key, !!pair[1]!.key]).toEqual([line !== 'life', false]);
      }
    }
    expect(LAST_TECH_AGE).toBe(ERAS.length);
  });

  it('each have one effect, at most six words with its number, a price in coins and one resource, and at most 30 minutes', () => {
    for (const def of Object.values(TECHS)) {
      expect(def.short.replace(/[+−-]?\d+%?/g, '').trim().split(/\s+/).length, def.kind).toBeLessThanOrEqual(6);
      expect((def.short.match(/\d+/g) ?? []).length, def.kind).toBeLessThanOrEqual(1);
      expect(def.coins).toBeGreaterThan(0);
      expect(def.cost.amount).toBeGreaterThan(0);
      expect(def.seconds).toBeGreaterThanOrEqual(60);
      expect(def.seconds).toBeLessThanOrEqual(1800);
      const number = /(\d+)(%?)/.exec(def.short);
      if (number) expect(Math.round(def.effect.by * (number[2] ? 100 : 1)), def.kind).toBe(def.effect.kind === 'refund' ? 50 : Number(number[1]));
    }
  });

  it('cost and take more from age to age', () => {
    const of = (age: number) => TECH_ORDER.filter((t) => TECHS[t].age === age).map((t) => TECHS[t]);
    for (let age = 2; age <= 7; age++) {
      expect(Math.min(...of(age).map((t) => t.coins))).toBeGreaterThan(Math.max(...of(age - 1).map((t) => t.coins)));
      expect(Math.min(...of(age).map((t) => t.seconds))).toBeGreaterThan(Math.min(...of(age - 1).map((t) => t.seconds)));
    }
  });

  it('can each be paid for from the store of the era they open in', () => {
    for (let era = 0; era < ERAS.length; era++) {
      const state = village(era);
      for (const t of TECH_ORDER.filter((k) => TECHS[k].age === era + 1)) expect(TECHS[t].cost.amount, t).toBeLessThanOrEqual(limitOf(state, TECHS[t].cost.what));
    }
  });

  it('have a school for each era, improved with it', () => {
    SCHOOLS.forEach((kind, i) => expect([BUILDINGS[kind].era ?? 0, LEVEL_OF[kind]]).toEqual([i, i + 1]));
  });
});

describe('researching', () => {
  it('needs a school, its level, the era and the first of its line, one at a time', () => {
    const state = village(0);
    expect(schoolAge(state)).toBe(1);
    expect(researchError(state, 'digging_stick')).toBeNull();
    expect(researchError(state, 'baskets')).toBe('after');
    expect(researchError(state, 'plough')).toBe('era');
    // Ages the game does not have yet are never offered.
    expect(researchError(state, 'greenhouse')).toBe('era');
    expect(startResearch(state, 'baskets')).toBe(false);
    expect(startResearch(state, 'digging_stick')).toBe(true);
    expect(researchError(state, 'digging_stick')).toBe('running');
    expect(researchError(state, 'stone_axe')).toBe('busy');
    learn(state, 'digging_stick');
    expect(researchError(state, 'digging_stick')).toBe('known');

    const town = village(2);
    expect(researchError(town, 'digging_stick')).toBeNull();
    removeBuilding(town, bestSchool(town)!.id);
    expect(researchError(town, 'digging_stick')).toBe('school');
    insertBuilding(town, 'school_2', 60, 60);
    expect([researchError(town, 'plough'), researchError(town, 'crop_rotation')]).toEqual([null, 'school']);

    state.research = null;
    state.coins = TECHS.stone_axe.coins - 1;
    expect(researchError(state, 'stone_axe')).toBe('coins');
    state.coins++;
    state.wood = TECHS.stone_axe.cost.amount - 1;
    expect(researchError(state, 'stone_axe')).toBe('wood');
  });

  it('takes its price at once and its time after, and tells when it is done', () => {
    const state = village(0);
    const before = purse(state);
    expect(startResearch(state, 'stone_axe')).toBe(true);
    const { coins, cost, seconds } = TECHS.stone_axe;
    expect(purse(state)).toEqual([before[0]! - coins, before[1], before[2]! - cost.amount, before[3]]);
    // Nobody lives here, so nobody teaches: the whole time.
    expect(teachers(state)).toEqual({ at: 0, of: BUILDINGS.school.jobs });
    expect(researchTime(state, 'stone_axe')).toBe(seconds);
    study(state, seconds - 1);
    expect(known(state, 'stone_axe')).toBe(false);
    expect(researchLeft(state)).toBeCloseTo(1);
    const xp = state.xp;
    study(state, 1);
    expect([known(state, 'stone_axe'), state.research]).toEqual([true, null]);
    expect(state.xp).toBeGreaterThan(xp);
    expect(state.events.filter((e) => e.type === 'research')).toEqual([{ type: 'research', tech: 'stone_axe' }]);
  });

  it('is quicker with teachers, by a third at most', () => {
    const state = village(1);
    const alone = researchTime(state, 'plough');
    state.population = Math.round(state.jobs / 2);
    expect(researchTime(state, 'plough')).toBeCloseTo(alone * (1 - TEACHERS_QUICKER / 2), 0);
    state.population = state.jobs * 3;
    expect(researchTime(state, 'plough')).toBeCloseTo(alone * (1 - TEACHERS_QUICKER));
    expect(TEACHERS_QUICKER).toBeLessThanOrEqual(1 / 3);
  });

  it('gives everything back when it is stopped, again and again', () => {
    const state = village(1);
    const before = purse(state);
    for (let i = 0; i < 5; i++) {
      startResearch(state, 'wheel');
      state.research!.done = 100;
      expect(stopResearch(state)?.kind).toBe('wheel');
      expect(purse(state)).toEqual(before);
    }
    expect([stopResearch(state), state.known.size, state.xp]).toEqual([null, 0, 0]);
    // What was done is lost: it starts from the beginning.
    startResearch(state, 'wheel');
    expect(state.research!.done).toBe(0);
  });

  it('waits without a school of its level, loses nothing, and goes on with a new one', () => {
    const state = village(1);
    startResearch(state, 'plough');
    study(state, 50);
    expect(state.research!.done).toBeCloseTo(50);
    removeBuilding(state, bestSchool(state)!.id);
    recompute(state);
    study(state, 500);
    expect([researchWaits(state), state.research!.done]).toEqual([true, 50]);
    insertBuilding(state, 'school', 60, 60);
    recompute(state);
    study(state, 10);
    expect(state.research!.done).toBeCloseTo(50);
    improve(state, bestSchool(state)!.id);
    study(state, TECHS.plough.seconds - 50);
    expect(known(state, 'plough')).toBe(true);
  });

  it('goes on while the school is improved', () => {
    const state = village(1);
    state.era = 2;
    townHall(state)!.kind = ERAS[2]!.hall;
    refreshCapacity(state);
    expect(upgradeBuilding(state, bestSchool(state)!.id)).not.toBeNull();
    startResearch(state, 'plough');
    study(state, 60);
    expect(state.research!.done).toBeCloseTo(60);
    study(state, Math.max(IMPROVE_SECONDS[1]!, TECHS.plough.seconds));
    expect([bestSchool(state)!.kind, known(state, 'plough')]).toEqual(['school_3', true]);
  });

  it('stands still while the game is closed', () => {
    const state = village(1);
    startResearch(state, 'plough');
    study(state, 30);
    const again = deserialize(copy(serialize(state, Date.now() - 1e9)), true)!;
    expect(again.research).toEqual(state.research);
    expect(researchLeft(again)).toBeCloseTo(researchLeft(state));
  });
});

describe('the lines of an age, for the interface', () => {
  it('show each technology as it stands, with the reason in words', () => {
    const state = village(1);
    learn(state, 'digging_stick');
    startResearch(state, 'plough');
    study(state, 10);
    const ages = [1, 2, 3].map((age) => researchLines(state, age));
    for (const lines of ages) expect(lines.map((l) => [l.line, l.techs.length])).toEqual(TECH_LINES.map((l) => [l, 2]));
    const views = ages.flatMap((lines) => lines.flatMap((l) => l.techs));
    const of = (tech: TechKind) => views.find((v) => v.tech.kind === tech)!;
    expect(of('digging_stick')).toMatchObject({ status: 'known', why: null, reason: '', seconds: 0 });
    expect(of('plough')).toMatchObject({ status: 'running', seconds: TECHS.plough.seconds - 10 });
    expect(of('baskets')).toMatchObject({ status: 'open', why: 'busy', seconds: TECHS.baskets.seconds });
    expect(of('seed_drill')).toMatchObject({ status: 'closed', why: 'after', reason: 'Needs Plough' });
    expect(of('crop_rotation')).toMatchObject({ status: 'closed', why: 'era', reason: 'Opens in the Town' });
    stopResearch(state);
    state.coins = 0;
    expect(researchLines(state, 1)[0]!.techs[1]).toMatchObject({ status: 'open', why: 'coins', reason: `Needs ${TECHS.baskets.coins} coins` });
    expect(openTechs(state)).toContain('baskets');
    removeBuilding(state, bestSchool(state)!.id);
    expect(researchLines(state, 1)[0]!.techs[1]).toMatchObject({ status: 'closed', why: 'school', reason: 'Needs a level 1 school' });
    expect(nextTowards(state, 'seed_drill')).toBe('plough');
  });
});

describe('what a technology does', () => {
  it('covers every kind of effect here', () => {
    const tested: TechEffectKind[] = ['yield', 'speed', 'help', 'store', 'reach', 'happy', 'comfort', 'price', 'time', 'pay', 'refund', 'hands', 'steady'];
    expect([...new Set(TECH_ORDER.map((t) => TECHS[t].effect.kind))].sort()).toEqual([...tested].sort());
  });

  it('yield: more from fields, wood or a few kinds, on top of the most that helpers add', () => {
    const state = village(3);
    const [field, lodge, yard, coop] = (['field', 'woodcutter_lodge_3', 'stonecutter_yard', 'coop_2'] as const).map((k) => put(state, k));
    plantCrop(state, field!.id, 'wheat');
    recompute(state);
    const before = [field, lodge, yard, coop].map((b) => amountOf(b!));
    for (const tech of ['digging_stick', 'plough', 'stone_axe', 'baskets'] as const) learn(state, tech);
    recompute(state);
    expect([field, lodge, yard, coop].map((b) => amountOf(b!))).toEqual([
      Math.round(CROPS.wheat.food * 1.2), Math.round(before[1]! * 1.15), before[2], Math.round(before[3]! * 1.15),
    ]);
    put(state, 'sawmill_4');
    recompute(state);
    expect(lodge!.bonus).toBeCloseTo(1.15);
  });

  it('help: the mills help a quarter more', () => {
    const state = village(2);
    const lodge = put(state, 'woodcutter_lodge');
    put(state, 'sawmill_3');
    recompute(state);
    expect(lodge.bonus).toBeCloseTo(0.75);
    learn(state, 'water_power');
    recompute(state);
    expect(lodge.bonus).toBeCloseTo(0.75 * 1.25);
  });

  it('store: more room in all, and more of food alone; what is ready always fits an empty store', () => {
    const state = village(4);
    const plain = state.storage;
    learn(state, 'wheel');
    expect(state.storage).toBe(Math.round(plain * 1.1));
    learn(state, 'cold_store');
    expect([limitOf(state, 'food'), limitOf(state, 'wood')]).toEqual([Math.round(state.storage * 1.25), state.storage]);
    state.food = state.storage;
    expect(roomFor(state, 'food')).toBeGreaterThan(0);

    // With everything known that gives more, and the smallest store an era can have.
    for (let era = 0; era < ERAS.length; era++) {
      const small = village(era);
      for (const t of TECH_ORDER) if (TECHS[t].age <= era + 1) learn(small, t);
      for (const kind of Object.keys(BUILDINGS) as BuildingKind[]) {
        const { produce } = BUILDINGS[kind];
        if (!produce || produce.gives === 'coins' || (BUILDINGS[kind].era ?? 0) > era) continue;
        expect(produce.amount * 3, kind).toBeLessThanOrEqual(limitOf(small, produce.gives));
      }
    }
  });

  it('reach: wells, markets, taverns and beehives reach further', () => {
    const state = village(4);
    const home = insertBuilding(state, 'cottage', 20, 20);
    const well = insertBuilding(state, 'well', 20 + BUILDINGS.well.waterRadius! + 2, 20);
    insertBuilding(state, 'market', 20 + BUILDINGS.market.marketRadius! + 1, 25);
    recompute(state);
    expect([home.needs.water, home.needs.market]).toEqual([0, 0]);
    learn(state, 'aqueduct');
    recompute(state);
    expect(home.needs.water).toBe(1);
    learn(state, 'tram');
    recompute(state);
    expect(home.needs.market).toBe(1);
    // For ever, one day.
    well.x = 90;
    state.known.delete('aqueduct');
    learn(state, 'sky_trams');
    recompute(state);
    expect(home.needs.water).toBe(1);

    const field = insertBuilding(state, 'field', 5, 80);
    insertBuilding(state, 'beehive', 80, 5);
    recompute(state);
    expect(field.bonus).toBe(0);
    learn(state, 'pollinator_drones');
    recompute(state);
    expect(field.bonus).toBeCloseTo(0.25);
  });

  it('happy and comfort: every home, or only after dark, or by the plants near it', () => {
    const settled = (...techs: TechKind[]): number => {
      const state = village(4);
      const home = insertBuilding(state, 'cottage', 20, 20);
      insertBuilding(state, 'flowerbed', 23, 20);
      home.residents = 4;
      for (const t of techs) learn(state, t);
      recompute(state);
      state.localClock = null;
      pass(state, 120);
      return home.happiness;
    };
    const plain = settled();
    expect(settled('fire_keeping')).toBeCloseTo(plain + 3);
    expect(settled('fire_keeping', 'herbs', 'radio')).toBeCloseTo(plain + 10);
    // Midday at the start: gas light waits for the night.
    expect(settled('gas_light')).toBeCloseTo(plain);
    expect(settled('parks')).toBeGreaterThan(plain);
  });

  it('price: improvements cost less, also the one under way, and a stop gives back what was paid', () => {
    const state = village(3);
    const home = put(state, 'cottage_3');
    const before = purse(state);
    const old = improvementCost(state, 'cottage_3');
    expect(old.stone).toBeGreaterThan(20);
    upgradeBuilding(state, home.id);
    learn(state, 'arches');
    const now = improvementCost(state, 'cottage_3');
    expect(now).toEqual({ ...old, stone: Math.round(old.stone * 0.95) });
    // The difference came back at once, so stopping gives back all that was paid and no more.
    cancelImprovement(state, home.id);
    expect(purse(state)).toEqual(before);
    // The hall's list names the price as it is now.
    expect(eraNeeds(state, 4).find((n) => n.kind === 'stone')!.need).toBe(Math.round(BUILDINGS.townhall_5.improve!.stone * 0.95));
    state.stone = now.stone;
    expect(upgradeError(state, home)).toBeNull();
    state.stone--;
    expect(upgradeError(state, home)).toBe('stone');
  });

  it('time: building, research and trade take less', () => {
    const state = village(4);
    const plain = [improveTime(state, 'cottage_2'), researchTime(state, 'tractor')];
    learn(state, 'rope');
    learn(state, 'crane');
    learn(state, 'printing');
    expect(improveTime(state, 'cottage_2')).toBeCloseTo(plain[0]! * 0.7);
    expect(researchTime(state, 'tractor')).toBeCloseTo(plain[1]! * 0.9);
    const site = placeBuilding(state, 'workshop', 60, 60)!;
    pass(state, Math.ceil(BUILDINGS.workshop.buildSeconds! * 0.7));
    expect(site.kind).toBe('workshop_5');
    // A wish that goes away, with a villager who is not there: how long until the next.
    const refill = (): number => {
      const slot = state.requests.slots[0]!;
      slot.request = { id: 1, kind: 'fish', citizen: 0, home: 0, need: 1, from: 0, target: 0, what: null, tech: null, until: 0, coins: 0, xp: 0 };
      stepRequests(state);
      return slot.readyAt - state.time;
    };
    expect(refill()).toBeCloseTo(REQUEST_GAP_FIRST);
    state.stats.filled = REQUEST_QUICK;
    expect(refill()).toBeCloseTo(REQUEST_GAP);
    learn(state, 'post');
    expect(refill()).toBeCloseTo(REQUEST_GAP * 0.8);
  });

  it('pay: more coins for wishes and caravans, and more experience to the last point', () => {
    const state = village(1);
    const rng = state.rng;
    const plain = makeCaravanOrder(state);
    learn(state, 'writing');
    state.rng = rng;
    const now = makeCaravanOrder(state);
    expect([now.want, now.count]).toEqual([plain.want, plain.count]);
    expect(now.coins / plain.coins).toBeCloseTo(1.05, 1);
    learn(state, 'stories');
    state.xp = 0;
    for (let i = 0; i < 100; i++) addXp(state, 1);
    expect(state.xp).toBe(105);
  });

  it('speed and steady: quicker work, and no season or weather that slows it', () => {
    const state = village(4);
    const lodge = put(state, 'woodcutter_lodge');
    lodge.batchStart = state.time;
    state.wood = 0;
    learn(state, 'steam_engine');
    learn(state, 'electricity');
    pass(state, Math.ceil(BUILDINGS.woodcutter_lodge.produce!.seconds / 1.3) + 1);
    expect(collectProduce(state, lodge.id)).not.toBeNull();

    const m = { ...momentAt(state), season: 'winter', weather: 'snow' } as const;
    const slow = cropRate('wheat', m);
    expect(slow).toBeLessThan(1);
    expect(cropRate('wheat', { ...m, steadySeasons: true, steadyWeather: true })).toBe(1);
    expect(produceRate('mushrooms', { ...m, steadyWeather: true })).toBeGreaterThanOrEqual(produceRate('mushrooms', m));
    learn(state, 'greenhouse');
    expect(momentAt(state)).toMatchObject({ steadySeasons: true, steadyWeather: false });
  });
});

describe('nothing comes from nothing', () => {
  it('whatever is known, clearing never gives back more than today\'s price', () => {
    for (const techs of [[], ['arches'], ['recycling'], ['arches', 'star_glass', 'recycling']] as TechKind[][]) {
      const state = village(4);
      for (const t of techs) learn(state, t);
      for (const kind of ['school', 'barn', 'cottage', 'stonecutter_yard'] as const) {
        const before = purse(state);
        // From its first level up, as a village that has grown with it.
        const b = insertBuilding(state, kind, 70, 70);
        const { cost, wood = 0 } = BUILDINGS[kind];
        state.coins -= cost;
        state.wood -= wood;
        while (improve(state, b.id) !== null);
        expect(LEVEL_OF[b.kind]).toBe(5);
        const share = techs.includes('recycling') ? 1 : REFUND;
        const paid = paidFor(state, b.kind);
        expect(refundOf(state, b)).toEqual({ coins: Math.floor(paid.coins * share), wood: Math.floor(paid.wood * share), stone: Math.floor(paid.stone * share) });
        removeBuilding(state, b.id);
        purse(state).forEach((have, i) => expect(have, `${techs.join()} ${kind}`).toBeLessThanOrEqual(before[i]!));
      }
    }
  });

  it('a new school after the old one was cleared pays no experience', () => {
    const state = village(1);
    removeBuilding(state, bestSchool(state)!.id);
    const first = placeBuilding(state, 'school', 60, 60)!;
    improve(state, first.id);
    removeBuilding(state, first.id);
    const { xp } = state;
    improve(state, placeBuilding(state, 'school', 60, 60)!.id);
    expect(state.xp).toBe(xp);
  });
});

describe('the town hall and the goals', () => {
  it('ask for the key technologies of every era so far', () => {
    expect(GROUPS[0]).toBe('research');
    expect(keyTechs(0)).toEqual(['digging_stick', 'stone_axe']);
    for (let era = 0; era < ERAS.length - 1; era++) {
      const state = village(era);
      state.population = 1000;
      state.happiness = 100;
      const g = leftBehind(state).find((o) => o.group === 'research')!;
      expect([g.ready, g.total, g.techs]).toEqual([0, 2 * (era + 1), keyTechs(era)]);
      catchUp(state);
      state.population = 1000;
      state.happiness = 100;
      expect(eraNeedsMet(state, era + 1), `era ${era}`).toBe(true);
      state.known.delete(keyTechs(era).at(-1)!);
      expect(eraNeedsMet(state, era + 1)).toBe(false);
    }
  });

  it('lead to the school early in the hamlet, and to each era\'s key technologies', () => {
    const ids = QUESTS.map((q) => q.id);
    expect(new Set(ids).size).toBe(ids.length);
    const order = ['woodcutter', 'school1', 'research1', 'ready_research_0', 'village', 'school', 'ready_research_1', 'town', 'ready_research_2', 'market_town', 'ready_research_3', 'city'];
    expect(order.map((id) => ids.indexOf(id))).toEqual(order.map((id) => ids.indexOf(id)).sort((a, b) => a - b));
    expect(order.every((id) => ids.includes(id))).toBe(true);
    const state = village(0);
    state.quest = ids.indexOf('research1');
    checkQuests(state);
    expect(QUESTS[state.quest]!.id).toBe('research1');
    learn(state, 'fire_keeping');
    checkQuests(state);
    expect(QUESTS[state.quest]!.id).not.toBe('research1');
  });
});

describe.each([1, 3, 8])('a village from before research, at %i hours', (hours) => {
  const old = read(hours);
  const era = ERAS.findIndex((e) => old.b.some(([, kind]) => kind === e.hall));

  it('knows what its perks have become and what its halls were raised on, and loses nothing', () => {
    // What the school costs less than it did is given back.
    const schools = old.b.filter(([, kind]) => kind === 'school').length;
    const back = { coins: schools * Math.max(0, OLD_SCHOOL.coins - BUILDINGS.school_2.cost), wood: schools * Math.max(0, OLD_SCHOOL.wood - BUILDINGS.school_2.wood!) };
    for (const strict of [false, true]) {
      const state = deserialize(copy(old), strict)!;
      expect(state).not.toBeNull();
      expect([state.coins, state.food, state.wood, state.stone, state.xp, state.level, state.era]).toEqual(
        [old.coins + back.coins + orderGain(old.o!, state, (kind) => VALUE[kind as Stored]), old.food, (old.g!.wood ?? 0) + back.wood, old.g!.stone ?? 0, old.xp, old.level, era]);
      for (const { era: from, tech } of Object.values(OLD_PERKS)) expect(known(state, tech), tech).toBe(from <= era);
      expect(leftBehind(state).find((g) => g.group === 'research')!.techs.every((t) => TECHS[t].age === era + 1)).toBe(true);
      // Every building stands (of what level it is today: tests/levels.test.ts).
      // What grew wild makes way for the sea (tests/shore.test.ts).
      const standing = old.b.filter(([id]) => id >= old.wb! || state.byId.has(id));
      expect(state.buildings).toHaveLength(standing.length);
      for (const [id, kind] of standing) expect(BASE_KIND[state.byId.get(id)!.kind]).toBe(firstOf(kind));
      for (const [id, crop] of old.ab ?? []) if (crop) expect(state.byId.get(id)!.assign).toBe(crop);
      expect(state.research).toBeNull();
    }
    const school = BUILDINGS.school_2;
    expect([school.jobs, school.beauty, school.beautyRadius]).toEqual([6, 6, 9]);
  });

  it('asks for a better school only once most of it is paid for', () => {
    const at = (id: string): number => QUESTS.findIndex((q) => q.id === id);
    const state = village(1);
    state.buildings.find((b) => b.kind === 'school_2')!.kind = 'school';
    state.quest = at('school');
    state.goalsPaid = QUESTS.slice(0, state.quest).map((q) => q.id);
    const cost = improvementCost(state, 'school');
    state.coins = 0;
    state.wood = cost.wood;
    const soon = cost.coins - Math.floor(flows(state).coins.income * GOAL_WAIT_MINUTES);
    expect(soon, 'the village is too rich for this test').toBeGreaterThan(0);
    checkQuests(state);
    // Nor can the windmill be paid for yet.
    expect(currentQuest(state)!.quest.id).toBe('sawmill');
    // A goal brought forward is paid, and the school's stays the first that is not.
    put(state, 'sawmill');
    checkQuests(state);
    expect(state.goalsPaid).toContain('sawmill');
    expect(currentQuest(state)!.quest.id).toBe('workshop');
    expect(QUESTS[state.quest]!.id).toBe('school');
    const again = deserialize(JSON.parse(JSON.stringify(serialize(state, 0))), true)!;
    checkQuests(again);
    expect(currentQuest(again)!.quest.id).toBe('workshop');
    // Nearly there, it comes up, and stays up when the coins go elsewhere.
    state.coins = soon + 1;
    checkQuests(state);
    expect(currentQuest(state)!.quest.id).toBe('school');
    state.coins = 0;
    checkQuests(state);
    expect(currentQuest(state)!.quest.id).toBe('school');
    // Done, the goals go on, and none pays twice.
    const paid = state.goalsPaid.length;
    state.buildings.find((b) => b.kind === 'school')!.kind = 'school_2';
    checkQuests(state);
    expect(currentQuest(state)!.quest.id).toBe('workshop');
    expect(state.goalsPaid.length).toBe(paid + 1);
  });

  it('never brings forward a goal that needs what the school has yet to teach', () => {
    const state = village(1);
    state.buildings.find((b) => b.kind === 'school_2')!.kind = 'school';
    state.quest = QUESTS.findIndex((q) => q.id === 'school');
    const until = QUESTS.findIndex((q) => q.id === 'assign');
    state.goalsPaid = QUESTS.slice(0, until).map((q) => q.id).filter((id) => id !== 'school');
    state.coins = 0;
    checkQuests(state);
    expect(currentQuest(state)!.quest.id).toBe('school');
  });

  it('pays no goal and no experience twice', () => {
    const state = deserialize(copy(old))!;
    const paid = new Set(state.goalsPaid);
    state.events.length = 0;
    pass(state, 5);
    for (const e of state.events) if (e.type === 'quest') expect(e.reward === 0 || !paid.has(QUESTS.find((q) => q.text === e.text)!.id)).toBe(true);
    if (old.xb!.school) expect(state.raised.school_2).toBeGreaterThanOrEqual(old.xb!.school);
  });

  it('comes through a save, a second load and a backup code as it is', async () => {
    const state = deserialize(copy(old))!;
    const saved = copy(serialize(state, 1));
    expect(saved.pk).toBeUndefined();
    const again = deserialize(copy(saved), true)!;
    // Villagers get new numbers at each load, as they always did.
    expect(copy(serialize(again, 1))).toEqual({ ...saved, nextId: expect.any(Number) });
    expect((await decodeBackup(encodeBackupSync(state, 1))).ok).toBe(true);
  });

  it('can research at once with a school, and is asked for one without', () => {
    const state = deserialize(copy(old))!;
    if (!state.buildings.some((b) => isKind(b.kind, 'school'))) expect(schoolAge(state)).toBe(0);
    else expect(openTechs(state).length).toBeGreaterThan(0);
  });
});

describe('a save', () => {
  it('keeps research, and refuses one that is broken', () => {
    const state = newGame(5);
    learn(state, 'digging_stick');
    state.research = { tech: 'plough', done: 12.5 };
    const data = copy(serialize(state, 1));
    expect(data.rs).toEqual([['digging_stick'], 'plough', 12.5]);
    expect(deserialize(copy(data), true)!.research).toEqual({ tech: 'plough', done: 12.5 });
    const odd = (rs: unknown): unknown => ({ ...copy(data), rs });
    // Something this game does not know: the plain loader drops it, the strict one refuses it.
    expect([...deserialize(odd([['digging_stick', 'time_travel'], 'warp', 1]))!.known]).toEqual(['digging_stick']);
    expect(deserialize(odd([['time_travel'], 0, 0]), true)).toBeNull();
    expect(deserialize(odd([[], 'warp', 0]), true)).toBeNull();
    expect(deserialize(odd([['plough'], 'plough', 0]), true)).toBeNull();
    for (const rs of ['all', [], [[], 0], [[1], 0, 0], [[], 0, -1], [[], 7, 0], [[], 0, null]]) expect(deserialize(odd(rs))).toBeNull();
  });
});
