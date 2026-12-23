// What the menus read: the four resources (src/ui/resources.ts), the facts
// shown in place of sentences (src/ui/facts.ts), and the pictures and the font
// the interface ships.

// @ts-expect-error The project has no types for Node, which the tests run in.
import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import page from '../index.html?raw';
import { ICONS_FILE } from '../src/icons';
import { thumbnailKeys, thumbnailOf } from '../src/render/pack';
import { BUILDINGS, CROPS, ERAS, MATERIALS, RESOURCE_INFO, TICK } from '../src/sim/defs';
import { flows } from '../src/sim/resources';
import { QUESTS } from '../src/sim/quests';
import { cropGrowthRate, momentAt, produceRate } from '../src/sim/seasons';
import { recompute, step } from '../src/sim/sim';
import { insertBuilding, newGame, type GameState } from '../src/sim/state';
import { factsHtml, factsOf } from '../src/ui/facts';
import { RESOURCES, flow, limit, lookOf, materialCost, materialSource, outputOf, priceOf, purse, sourcesOf, stock } from '../src/ui/resources';
import { compact, number } from '../src/ui/dom';
import { fitGoal, type Fit } from '../src/ui/topbar';

const ALL = Object.values(BUILDINGS);
const css = readFileSync('src/ui/menus.css', 'utf8');
const menuSources: Record<string, string> = {
  'index.html': page,
  ...import.meta.glob<string>(['../src/ui/{build,details,topbar,strip,facts}.ts'], { query: '?raw', import: 'default', eager: true }),
};

function village(): GameState {
  const state = newGame(7);
  const hall = state.buildings.find((b) => b.kind === 'townhall')!;
  insertBuilding(state, 'cottage', hall.x + 4, hall.y);
  insertBuilding(state, 'coop', hall.x + 7, hall.y);
  recompute(state);
  return state;
}

describe('the four resources', () => {
  it('reads each one and its limit from the rules, and coins have none', () => {
    const state = village();
    Object.assign(state, { coins: 321.7, food: 45, wood: 12, stone: 7 });
    expect(RESOURCES.map((r) => stock(state, r))).toEqual([321.7, 45, 12, 7]);
    expect(limit(state, 'coins')).toBeNull();
    // One limit for the other three.
    expect(RESOURCES.slice(1).map((r) => limit(state, r))).toEqual([state.storage, state.storage, state.storage]);
  });

  it('gives every resource a name, a picture and a colour, the one place a menu gets them', () => {
    const state = village();
    const looks = RESOURCES.map((r) => lookOf(state, r));
    expect(new Set(looks.map((l) => l.name)).size).toBe(4);
    for (const look of looks) expect(look.colour).toMatch(/^#[0-9a-f]{6}$/);
    // No menu names a material itself: with the ages, wood turns into steel.
    for (const [file, text] of Object.entries(menuSources)) expect(text.match(/['"`>]\s*(wood|stone)\b/gi), file).toBeNull();
  });

  it('shows a material under the name and picture its era gives it', () => {
    const state = village();
    const before = lookOf(state, 'frame');
    expect(lookOf(state, 'frame')).toBe(before);
    const era = ERAS[2] as { materials?: unknown };
    era.materials = { wood: { ...RESOURCE_INFO.wood, name: 'Steel', emoji: '🔧' } };
    try {
      state.era = 2;
      expect(lookOf(state, 'frame')).toMatchObject({ name: 'Steel', icon: 'settings', colour: before.colour });
      expect(lookOf(state, 'wall').name).toBe('Stone');
      expect(priceOf(state, BUILDINGS.workshop)[1]).toMatchObject({ id: 'frame', good: 'wood', name: 'steel', icon: 'settings' });
      expect(factsOf(BUILDINGS.sawmill, 2)[0]).toMatchObject({ icon: 'settings', label: '50% more steel' });
      expect(outputOf(BUILDINGS.woodcutter_lodge, 2)).toMatchObject({ name: 'steel' });
    } finally {
      delete era.materials;
    }
  });

  it('says where to get more of a material: from its maker once there is one', () => {
    const state = village();
    expect(materialSource(state, 'wood')).toBe("clear wild trees or build a Woodcutter's Lodge");
    expect(materialSource(state, 'stone')).toBe('clear wild rocks or build a Stone Yard');
    insertBuilding(state, 'woodcutter_lodge', 30, 30);
    expect(materialSource(state, 'wood')).toBe("collect from your Woodcutter's Lodge or clear wild trees");
  });

  it('writes a price as coins and materials, with what the village has of each', () => {
    const state = village();
    state.coins = 99.9;
    state.wood = 1;
    const price = priceOf(state, BUILDINGS.workshop);
    expect(price[0]).toMatchObject({ id: 'coins', need: BUILDINGS.workshop.cost, have: 99 });
    expect(price.slice(1).map((p) => [p.good, p.need])).toEqual(materialCost(BUILDINGS.workshop).map((m) => [m.good, m.count]));
    expect(price.find((p) => p.id === 'frame')).toMatchObject({ have: 1, icon: 'wood' });
    const before = purse(state);
    state.stone += 1;
    expect(purse(state)).not.toBe(before);
  });

  it('shows no building with more than coins and one material, and every part of a price', () => {
    for (const def of ALL) {
      const shown = priceOf(village(), def);
      expect(shown.length, def.kind).toBeLessThanOrEqual(2);
      expect(shown.length, def.kind).toBe(1 + MATERIALS.filter((m) => def[m]).length);
    }
  });

  it('says the taxes a minute as the rules then pay them', () => {
    const state = village();
    const home = state.buildings.find((b) => b.kind === 'cottage')!;
    home.residents = state.population = 4;
    state.coins = 1000;
    state.food = state.storage;
    // Taxes only: no goal may pay meanwhile.
    state.quest = QUESTS.length;
    recompute(state);
    const said = flow(state, 'coins').gain / 60;
    const before = state.coins + state.coinFrac;
    for (let i = 0; i < 100; i++) step(state, TICK);
    const paid = (state.coins + state.coinFrac - before) / (100 * TICK);
    expect(said).toBeGreaterThan(0);
    // Happiness drifts a little meanwhile.
    expect(paid / said).toBeGreaterThan(0.8);
    expect(paid / said).toBeLessThan(1.2);
  });

  it('counts what pens and fields make a minute, and what villagers eat', () => {
    const state = village();
    const eggs = BUILDINGS.coop.produce!;
    // As the season, the weather and the hour have it now (seasons.ts).
    expect(flow(state, 'food').gain).toBeCloseTo((eggs.amount * 60 * produceRate(eggs.boost, momentAt(state))) / eggs.seconds);
    const hall = state.buildings.find((b) => b.kind === 'townhall')!;
    const pens = flow(state, 'food').gain;
    const field = insertBuilding(state, 'field', hall.x, hall.y + 5);
    field.crop = { kind: 'wheat', plantedAt: 0 };
    recompute(state);
    expect(flow(state, 'food').gain).toBeCloseTo(pens + (CROPS.wheat.food * 60 * cropGrowthRate(state, field)) / CROPS.wheat.growTime);
    // Sowing it again costs seeds.
    expect(flow(state, 'coins').use).toBeGreaterThan(0);
    expect(flow(state, 'food').use).toBe(flows(state).food.use);
    expect(flow(state, 'frame')).toEqual({ gain: 0, use: 0 });
  });

  it('names where each resource comes from, what the village has first', () => {
    const state = village();
    expect(sourcesOf(state, 'coins')).toEqual(['cottage', 'sheep_pen', 'basket_weaver', 'mine']);
    // An improved one stands for its whole chain.
    state.buildings.find((b) => b.kind === 'cottage')!.kind = 'cottage_2';
    expect(sourcesOf(state, 'coins')[0]).toBe('cottage_2');
    expect(sourcesOf(state, 'food')[0]).toBe('coop');
    expect(sourcesOf(state, 'food')).toContain('field');
    expect(sourcesOf(state, 'frame')).toEqual(['woodcutter_lodge']);
    expect(sourcesOf(state, 'wall')).toContain('stonecutter_yard');
  });
});

describe('facts in place of sentences', () => {
  it('has one for every building, each with words for a screen reader', () => {
    for (const def of ALL) {
      if (def.category === null && !def.housing) continue;
      const facts = factsOf(def, 0);
      // A field, a canal and a wild bush say what they are for in their description.
      if (!['field', 'canal'].includes(def.kind)) expect(facts.length, def.kind).toBeGreaterThan(0);
      for (const f of facts) expect(f.label, def.kind).toMatch(/\w+ .*\w/);
      expect(factsHtml(facts)).not.toMatch(/undefined|NaN|\p{Extended_Pictographic}/u);
    }
  });

  it('says a workplace’s batches as an amount a minute', () => {
    const p = BUILDINGS.woodcutter_lodge.produce!;
    expect(outputOf(BUILDINGS.woodcutter_lodge, 0)).toEqual({ icon: 'wood', name: 'wood', perMinute: (p.amount * 60) / p.seconds });
  });
});

describe('what the interface ships', () => {
  it('has a picture for every building the player can build or improve to', () => {
    const shipped = new Set(thumbnailKeys());
    expect(new Set(thumbnailKeys()).size).toBe(thumbnailKeys().length);
    for (const def of ALL) {
      if (def.category === null && !Object.values(BUILDINGS).some((d) => d.upgradeTo === def.kind)) continue;
      for (let era = 0; era < ERAS.length; era++) expect(shipped.has(thumbnailOf(def.kind, era)!), `${def.kind} in era ${era}`).toBe(true);
    }
    // In the look of its age, as the village draws it.
    expect(thumbnailOf('cottage_4', 3)).toBe('cottage_a4');
    expect(thumbnailOf('bench', 3)).toBe('bench_a4');
    expect(thumbnailOf('sundial', 3)).toBe('sundial');
  });

  it('bundles a small font with its licence, and loads it before the first text', () => {
    expect(statSync('public/fonts/playpen-sans.woff2').size).toBeLessThan(30_000);
    expect(readFileSync('public/fonts/OFL.txt', 'utf8')).toMatch(/SIL OPEN FONT LICENSE/i);
    expect(page).toContain('href="./fonts/playpen-sans.woff2" as="font"');
    expect(css).toContain("url('/fonts/playpen-sans.woff2')");
    expect(ICONS_FILE).toBe('icons/village.webp');
  });
});

describe('the row along the top', () => {
  it('comes to rest at every width and with any number of coins, and never flips to and fro', () => {
    /** The widths of the numbers as measured on an iPhone: the coins on top of the rest, which stands closer with the words under the flag. */
    const level = 42;
    const numbers = (fit: Fit, coins: number): number => {
      const text = fit.short ? compact(coins) : number(coins);
      return 440 - (fit.under || fit.narrow ? 18 : 0) + [...text].reduce((w, c) => w + (c === ',' || c === '.' ? 5 : 10.5), 0);
    };
    const steps = new Set<string>();
    for (const coins of [0, 999, 5000, 9999, 50_000, 123_456, 999_999, 1_234_567, 12_345_678, 123_456_789]) {
      let fit: Fit = { narrow: false, short: false, under: false };
      // The phone is turned and turned back: each width comes from the one before it, wider and narrower.
      for (const all of [...Array.from({ length: 160 }, (_, i) => 640 + i * 2), ...Array.from({ length: 160 }, (_, i) => 960 - i * 2)]) {
        for (let i = 0; i < 5; i++) fit = fitGoal(fit, { all, numbers: numbers(fit, coins), level });
        const next = fitGoal(fit, { all, numbers: numbers(fit, coins), level });
        expect(next, `${coins} coins, ${all} wide`).toEqual(fit);
        steps.add(JSON.stringify(fit));
      }
    }
    // A long count needs more room than a short one.
    const wide = { all: 844, numbers: 530, level: 47 };
    expect(fitGoal({ narrow: false, short: true, under: false }, { ...wide, digits: 2 }).under).toBe(false);
    expect(fitGoal({ narrow: false, short: true, under: false }, { ...wide, digits: 6 }).under).toBe(true);
    // All of them happen: long numbers, short ones, the words under the flag, and the narrow phone.
    expect(steps.size).toBe(4);
  });
});
