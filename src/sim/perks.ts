// Perks: buildings that look after themselves. A perk is bought once for a
// family of buildings (fields, pens and ponds, workplaces) and then works on
// every building of it that does not have it switched off. This is the one
// place the rules apply them; the numbers are in defs.ts (PERKS and below).

import {
  AUTO_DELAY, AUTO_ROOM, AUTO_XP, BASE_KIND, BUILDINGS, CART_PRICE, CROPS, PERK_FAMILY, PERK_ORDER, PERK_SPEED, PERKS, RAIN_GROWTH,
  type BuildingKind, type CropKind, type GoodKind, type PerkFamily, type PerkKind,
} from './defs';
import {
  addXp, batchGoods, goodsRoom, onWildLand, produceReady, takeBatch, takeHarvest, type Building, type GameState,
  type StoreRule,
} from './state';

/** The perk family a building of this kind belongs to, or null when it makes nothing. */
export function perkFamily(kind: BuildingKind): PerkFamily | null {
  return PERK_FAMILY[BASE_KIND[kind]] ?? null;
}

/** The perks that work on a family, in the overview's order. */
export function perksOfFamily(family: PerkFamily): PerkKind[] {
  return PERK_ORDER.filter((p) => PERKS[p].families.includes(family));
}

/** Worked out once, so the rules and the picture can ask every frame without making anything. */
const FOR_KIND = Object.fromEntries((Object.keys(BUILDINGS) as BuildingKind[]).map((kind) => {
  const family = perkFamily(kind);
  const perks = family ? perksOfFamily(family) : [];
  const find = (effect: string): PerkKind | null => perks.find((p) => PERKS[p].effect === effect) ?? null;
  return [kind, { perks, auto: find('auto'), speed: find('speed') }];
})) as unknown as Record<BuildingKind, { perks: readonly PerkKind[]; auto: PerkKind | null; speed: PerkKind | null }>;

/** The perks that work on a building of this kind, in the overview's order. */
export function perksFor(kind: BuildingKind): readonly PerkKind[] {
  return FOR_KIND[kind].perks;
}

/** True when the village has unlocked the perk. */
export function hasPerk(state: GameState, perk: PerkKind): boolean {
  return state.perks.has(perk);
}

/** True when the perk works on this building right now: bought, of its family, and not switched off here. */
export function perkOn(state: GameState, b: Building, perk: PerkKind): boolean {
  if (!state.perks.has(perk)) return false;
  const family = perkFamily(b.kind);
  return family !== null && PERKS[perk].families.includes(family) && (b.perksOff & PERKS[perk].bit) === 0;
}

/** The perk that brings in what this building makes without a tap (harvest hands, herders, carters), if any. */
export function autoPerk(kind: BuildingKind): PerkKind | null {
  return FOR_KIND[kind].auto;
}

/** The perk that makes this building quicker (rich soil, good fodder, better tools), if any. */
export function speedPerk(kind: BuildingKind): PerkKind | null {
  return FOR_KIND[kind].speed;
}

/**
 * True when something looks after this building: its harvest or batch is
 * brought in without a tap, or (a field) it is sown again with its own crop.
 */
export function automated(state: GameState, b: Building): boolean {
  const auto = autoPerk(b.kind);
  const on = (auto !== null && perkOn(state, b, auto)) || (b.kind === 'field' && b.assign !== null && perkOn(state, b, 'replant'));
  // What grows wild on land not yet bought is nobody's to look after.
  return on && !onWildLand(state, b);
}

/** How much faster than usual this building grows its crop or makes its batch: 1, or more with a 'speed' perk. */
export function speedOf(state: GameState, b: Building): number {
  const perk = speedPerk(b.kind);
  return perk && perkOn(state, b, perk) ? 1 + PERK_SPEED : 1;
}

export type PerkError = 'owned' | 'era' | 'coins' | 'stone';

/** Why the village cannot buy a perk right now, or null when it can. */
export function perkError(state: GameState, perk: PerkKind): PerkError | null {
  const def = PERKS[perk];
  if (state.era < def.era) return 'era';
  if (perk !== 'cart' || state.perks.has(perk)) return 'owned';
  if (state.coins < def.cost) return 'coins';
  if (state.goods.stone < (def.stone ?? 0)) return 'stone';
  return null;
}

/** Buys a perk for its whole family. Returns true when it was bought. */
export function buyPerk(state: GameState, perk: PerkKind): boolean {
  if (perkError(state, perk)) return false;
  const def = PERKS[perk];
  state.coins -= def.cost;
  state.goods.stone -= def.stone ?? 0;
  state.perks.add(perk);
  state.perkRev++;
  return true;
}

/** Switches a bought perk on or off for one building. Returns true when it now is as asked. */
export function switchPerk(state: GameState, id: number, perk: PerkKind, on: boolean): boolean {
  const b = state.byId.get(id);
  if (perk !== 'cart' || !b || !perksFor(b.kind).includes(perk) || !state.perks.has(perk)) return false;
  const bit = PERKS[perk].bit;
  b.perksOff = on ? b.perksOff & ~bit : b.perksOff | bit;
  if (on) b.stuck = false;
  state.perkRev++;
  return true;
}

export type AssignError = 'notfield' | 'perk' | 'level';

/** Why a field cannot be given this crop to keep (null: no crop), or null when it can. */
export function assignError(state: GameState, b: Building | undefined, crop: CropKind | null): AssignError | null {
  if (!b || b.kind !== 'field') return 'notfield';
  if (!state.perks.has('replant')) return 'perk';
  if (crop && state.level < CROPS[crop].level) return 'level';
  return null;
}

/**
 * Gives a field a crop to keep, or none. An empty field is sown with it at
 * once if the purse allows (see `sow`). Returns true when it was done.
 */
export function assignCrop(state: GameState, id: number, crop: CropKind | null): boolean {
  const b = state.byId.get(id);
  if (assignError(state, b, crop) || !b) return false;
  b.assign = crop;
  state.perkRev++;
  if (crop) sow(state, b);
  return true;
}

/** Sows an empty field with the crop it keeps, when the seed drill works on it and the purse allows. */
function sow(state: GameState, b: Building): boolean {
  if (b.crop || !b.assign || !perkOn(state, b, 'replant') || onWildLand(state, b)) return false;
  const crop = CROPS[b.assign];
  if (state.level < crop.level || state.coins < crop.cost) return false;
  state.coins -= crop.cost;
  b.crop = { kind: crop.kind, plantedAt: state.time };
  return true;
}

/** Room automation leaves free for each good (see AUTO_ROOM). */
export function autoRoom(state: GameState): number {
  return Math.floor(state.goodsCapacity * AUTO_ROOM);
}

/**
 * True when automation may take `goods` units in: the storehouse has room for
 * all of them besides what it leaves free, or the market cart sells what does not fit.
 */
function fits(state: GameState, b: Building, good: GoodKind, goods: number): boolean {
  return goodsRoom(state, good) - autoRoom(state) >= goods || perkOn(state, b, 'cart');
}

/** How automation stores what it brings in: the room it leaves free, and the market cart's price for the rest. */
function storeRule(state: GameState, b: Building): StoreRule {
  return { sellShare: perkOn(state, b, 'cart') ? CART_PRICE : 1, keepFree: autoRoom(state) };
}

/**
 * Runs once a game second, and so while the game catches up after being
 * closed: the perks do their work. `rain` is how hard it rains (0 to 1); a
 * 'speed' perk quickens growth by its share of whatever the weather gives, so
 * the two multiply. Automation never takes in more than the storehouse holds
 * (see `fits`): a building waiting for room is marked `stuck`.
 */
export function stepPerks(state: GameState, rain: number): void {
  if (state.perks.size === 0) return;
  const now = state.time;
  for (const b of state.producers) {
    b.stuck = false;
    if (onWildLand(state, b)) continue;
    if (b.kind === 'field') {
      const crop = b.crop;
      if (!crop) {
        sow(state, b);
        continue;
      }
      const def = CROPS[crop.kind];
      const age = now - crop.plantedAt;
      if (age < def.growTime) {
        // Growing faster moves the planting back, as the rain does (see `waterCrops` in sim.ts).
        if (perkOn(state, b, 'soil')) crop.plantedAt = Math.max(0, crop.plantedAt - PERK_SPEED * (1 + RAIN_GROWTH * rain));
        continue;
      }
      if (!perkOn(state, b, 'harvest')) continue;
      if (!fits(state, b, def.kind, def.goods)) {
        b.stuck = true;
        continue;
      }
      if (age < def.growTime * (1 + AUTO_DELAY)) continue;
      takeHarvest(state, b, storeRule(state, b));
      addXp(state, Math.round(def.xp * AUTO_XP));
      state.automated++;
      sow(state, b);
      continue;
    }
    const produce = BUILDINGS[b.kind].produce;
    if (!produce) continue;
    const age = now - b.batchStart;
    if (age < produce.seconds) {
      const perk = speedPerk(b.kind);
      if (perk && perkOn(state, b, perk)) b.batchStart -= PERK_SPEED;
      continue;
    }
    const auto = autoPerk(b.kind);
    if (!auto || !perkOn(state, b, auto) || !produceReady(state, b)) continue;
    // Automatic milling must leave enough timber for a building. Manual collection still works.
    if (produce.input?.good === 'wood' && state.goods.wood - produce.input.count < BUILDINGS.workshop.wood!) continue;
    if (!fits(state, b, produce.good, batchGoods(state, b))) {
      b.stuck = true;
      continue;
    }
    if (age < produce.seconds * (1 + AUTO_DELAY)) continue;
    takeBatch(state, b, storeRule(state, b));
    addXp(state, Math.round(produce.xp * AUTO_XP));
    state.automated++;
  }
}

/** Buildings automation is waiting on for room in the storehouse. */
export function stuckCount(state: GameState): number {
  let n = 0;
  for (const b of state.producers) if (b.stuck) n++;
  return n;
}
