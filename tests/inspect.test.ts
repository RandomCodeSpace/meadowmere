// Tests for pure interaction helpers and villager greeting pause in src/sim/.

import { describe, expect, it } from 'vitest';
import { BUILDINGS, CROPS } from '../src/sim/defs';
import { GREET_SECONDS, greetCitizen, spawnCitizen, stepCitizens } from '../src/sim/citizens';
import {
  animalInfo, cropInfo, decorInfo, isClearableNature, isDecorOrPath, natureInfo, petInfo, petName, pondLine,
  villagerAgeGroup, villagerInfo, villagerName,
} from '../src/sim/inspect';
import { momentAt, produceRate } from '../src/sim/seasons';
import { recompute } from '../src/sim/sim';
import {
  TOWNHALL_X, TOWNHALL_Y, emptyState, insertBuilding, placeBuilding, plantCrop, refundOf, removeBuilding, tileIndex,
} from '../src/sim/state';
import { homeTrades } from '../src/sim/variants';

describe('greetCitizen', () => {
  it('stops a visible villager, turns them toward the camera, and resumes after the pause', () => {
    const state = emptyState(7);
    const home = insertBuilding(state, 'cottage', TOWNHALL_X + 4, TOWNHALL_Y);
    insertBuilding(state, 'townhall', TOWNHALL_X, TOWNHALL_Y);
    const c = spawnCitizen(state, home);
    c.hidden = false;
    c.walking = true;
    c.x = c.px = TOWNHALL_X + 4;
    c.y = c.py = TOWNHALL_Y + 3;
    c.dirX = -1;
    c.dirY = 0;
    c.state = 'going';
    c.path = [tileIndex(TOWNHALL_X + 5, TOWNHALL_Y + 3)];
    c.pi = 0;

    expect(greetCitizen(state, c.id)).toBe(c);
    expect(c.walking).toBe(false);
    expect(c.greetTimer).toBe(GREET_SECONDS);
    expect(c.dirX).toBeCloseTo(Math.SQRT1_2, 5);
    expect(c.dirY).toBeCloseTo(Math.SQRT1_2, 5);

    const startX = c.x;
    const startY = c.y;
    stepCitizens(state, 1.0);
    expect(c.x).toBe(startX);
    expect(c.y).toBe(startY);
    expect(c.walking).toBe(false);
    expect(c.greetTimer).toBeCloseTo(GREET_SECONDS - 1.0, 5);

    // Finish the greeting timer; the villager resumes walking on the next step.
    stepCitizens(state, GREET_SECONDS);
    expect(c.greetTimer).toBe(0);
    stepCitizens(state, 0.2);
    expect(c.x).toBeGreaterThan(startX);
  });

  it('ignores hidden villagers and unknown ids', () => {
    const state = emptyState(9);
    const home = insertBuilding(state, 'cottage', TOWNHALL_X + 4, TOWNHALL_Y);
    const c = spawnCitizen(state, home);
    expect(c.hidden).toBe(true);
    expect(greetCitizen(state, c.id)).toBeNull();
    expect(greetCitizen(state, 999999)).toBeNull();
  });
});

describe('inspect helpers', () => {
  it('classifies clearable nature and decor/paths cleanly', () => {
    expect(isClearableNature('tree_oak')).toBe(true);
    expect(isClearableNature('tree_pine')).toBe(true);
    expect(isClearableNature('tree_birch')).toBe(true);
    expect(isClearableNature('tree_apple')).toBe(true);
    expect(isClearableNature('bush')).toBe(true);
    expect(isClearableNature('rock')).toBe(true);
    expect(isClearableNature('cottage')).toBe(false);
    expect(isClearableNature('bench')).toBe(false);

    expect(isDecorOrPath('road')).toBe(true);
    expect(isDecorOrPath('bench')).toBe(true);
    expect(isDecorOrPath('fountain')).toBe(true);
    expect(isDecorOrPath('tree_oak')).toBe(false);
    expect(isDecorOrPath('cottage')).toBe(false);
    expect(isDecorOrPath('field')).toBe(false);
  });

  it('derives deterministic villager info including happiness hint', () => {
    const state = emptyState(42);
    insertBuilding(state, 'townhall', TOWNHALL_X, TOWNHALL_Y);
    const home = insertBuilding(state, 'cottage', TOWNHALL_X + 4, TOWNHALL_Y);
    home.happiness = 48;
    home.needs = { food: 1, water: 0, jobs: 1, market: 1, beauty: 1 };
    const c = spawnCitizen(state, home);
    const trades = homeTrades(state);

    const a = villagerInfo(state, c, trades);
    const b = villagerInfo(state, c, trades);
    expect(a).toEqual(b);
    expect(a.name).toBe(villagerName(c.id, state.seed));
    expect(['Child', 'Adult', 'Elder']).toContain(a.ageGroup);
    expect(a.ageGroup).toBe(villagerAgeGroup(c));
    expect(a.homeName).toBe(BUILDINGS.cottage.name);
    expect(a.happiness).toBe(48);
    expect(a.need).toBe('water');
    expect(a.hint.toLowerCase()).toContain('well');
  });

  it('reports pet info deterministically with owner household', () => {
    const state = emptyState(11);
    const home = insertBuilding(state, 'cottage', TOWNHALL_X + 4, TOWNHALL_Y);
    const info = petInfo(state, home.id, 'dog');
    expect(info.name).toBe(petName(home.id, 'dog', state.seed));
    expect(info.label).toBe('Dog');
    expect(info.ownerHome).toBe(BUILDINGS.cottage.name);
  });

  it('reports animal produce and countdown accurately', () => {
    const state = emptyState(12);
    const coop = insertBuilding(state, 'coop', TOWNHALL_X + 4, TOWNHALL_Y);
    const start = animalInfo(state, coop)!;
    expect(start.ready).toBe(false);
    expect(start.produceName).toBe('Eggs');
    expect(start.timeLeft).toBeCloseTo(BUILDINGS.coop.produce!.seconds / produceRate('eggs', momentAt(state)), 4);

    state.time += 30;
    const mid = animalInfo(state, coop)!;
    expect(mid.ready).toBe(false);
    expect(mid.timeLeft).toBeCloseTo((BUILDINGS.coop.produce!.seconds - 30) / produceRate('eggs', momentAt(state)), 4);

    state.time += BUILDINGS.coop.produce!.seconds;
    const ready = animalInfo(state, coop)!;
    expect(ready.ready).toBe(true);
    expect(ready.timeLeft).toBe(0);
  });

  it('reports crop info and time left while growing and when ripe', () => {
    const state = emptyState(13);
    state.coins = 100;
    const field = insertBuilding(state, 'field', TOWNHALL_X + 4, TOWNHALL_Y);
    expect(cropInfo(state, field)).toBeNull();
    expect(plantCrop(state, field.id, 'wheat')).toBe(true);

    const young = cropInfo(state, field)!;
    expect(young.ready).toBe(false);
    expect(young.name).toBe(CROPS.wheat.name);
    expect(young.timeLeft).toBeCloseTo(CROPS.wheat.growTime / young.growthRate, 4);

    state.time += CROPS.wheat.growTime;
    const ripe = cropInfo(state, field)!;
    expect(ripe.ready).toBe(true);
    expect(ripe.timeLeft).toBe(0);
  });

  it('reports wild vs planted nature clearing info and actually clears with removeBuilding', () => {
    const state = emptyState(14);
    const wildTree = insertBuilding(state, 'tree_oak', TOWNHALL_X + 4, TOWNHALL_Y);
    state.wildBelow = state.nextId;
    state.coins = 100;
    const plantedTree = placeBuilding(state, 'tree_oak', TOWNHALL_X + 5, TOWNHALL_Y)!;

    const wildInfo = natureInfo(state, wildTree);
    expect(wildInfo.wild).toBe(true);
    expect(wildInfo.refund).toBe(0);
    expect(wildInfo.cost).toBe(0);

    const plantedInfo = natureInfo(state, plantedTree);
    expect(plantedInfo.wild).toBe(false);
    expect(plantedInfo.refund).toBe(refundOf(state, plantedTree).coins);
    expect(plantedInfo.refund).toBeGreaterThan(0);

    expect(removeBuilding(state, wildTree.id)!.coins).toBe(0);
    expect(state.byId.has(wildTree.id)).toBe(false);
  });

  it('computes decor beauty and nearby happiness impact from sim rules', () => {
    const state = emptyState(15);
    insertBuilding(state, 'cottage', TOWNHALL_X + 4, TOWNHALL_Y);
    const bench = insertBuilding(state, 'bench', TOWNHALL_X + 6, TOWNHALL_Y);
    const path = insertBuilding(state, 'road', TOWNHALL_X + 4, TOWNHALL_Y + 2);
    recompute(state);

    const bInfo = decorInfo(state, bench);
    expect(bInfo.isPath).toBe(false);
    expect(bInfo.beauty).toBe(BUILDINGS.bench.beauty);
    expect(bInfo.beautyRadius).toBe(BUILDINGS.bench.beautyRadius);
    expect(bInfo.homesNearby).toBe(1);
    expect(bInfo.happinessBoost).toBeGreaterThan(0);

    const pInfo = decorInfo(state, path);
    expect(pInfo.isPath).toBe(true);
    expect(pInfo.beauty).toBe(0);
    expect(pInfo.homesNearby).toBe(0);
  });

  it('returns deterministic pond flavour lines on water tiles', () => {
    const state = emptyState(2026);
    const idx = state.water.findIndex((w) => w === 1);
    expect(idx).toBeGreaterThanOrEqual(0);
    const gx = idx % 72;
    const gy = Math.floor(idx / 72);
    expect(pondLine(state, gx, gy)).toBe(pondLine(state, gx, gy));
    expect(pondLine(state, gx, gy).length).toBeGreaterThan(10);
  });
});
