// Generic loophole hunt over the live rules in `src/sim/`, from villages that
// were really played. Buildings, chains, crops and costs come from `defs.ts`,
// so it keeps working when they change. Two rules hold for every probe:
// acting while no time passes never makes the village worth more, and
// nothing pays its experience or its goal twice.

import {
  BUILDINGS, CANAL_DIG_SECONDS, CROPS, ERAS, GREAT_WORKS, LANDMARKS, LANDMARK_KINDS, LEAVE_SECONDS, MAX_LEVEL, REFUND, REQUESTS, REQUEST_MINUTE_BASE,
  REQUEST_MINUTE_PER_LEVEL, STORES, TREE_REGROW_SECONDS,
  VALUE, isKind, type BuildingDef, type BuildingKind, type Stored,
  FESTIVAL_ORDER, REQUEST_GIFTS, SHIP_PAY, SHIP_PRICE_MAX,
} from '../../src/sim/defs';
import { payLevel } from '../../src/sim/eras';
import { finishDig } from '../../src/sim/citizens';
import { bringToWork } from '../../src/sim/greatworks';
import { FINISHED, bringToLandmark } from '../../src/sim/landmarks';
import { QUESTS, checkQuests } from '../../src/sim/quests';
import { refundText } from '../../src/sim/resources';
import { deserialize, serialize, type SaveData } from '../../src/sim/save';
import { recompute, stepEconomy, wealth } from '../../src/sim/sim';
import {
  cancelImprovement, cancelOrFillCanal, finishImprovement, insertBuilding, markCanal, newGame, onWildLand, paidFor, placeBuilding, plantCrop,
  produceReady, refreshCapacity, refundOf, removeBuilding, stepConstruction, tileIndex, townHall, upgradeBuilding, upgradeError,
  type Building, type Cost, type GameState,
  limitOf,
  defNow,
} from '../../src/sim/state';
import { makeShip, shipMore, stepShips } from '../../src/sim/ships';
import { cheer, stepFestivals } from '../../src/sim/festivals';
import { makeRequest, stepRequests } from '../../src/sim/requests';
import { payMore, refundMore } from '../../src/sim/research';
import { makeDeal, swapWithMerchant } from '../../src/sim/trade';
import { buildCatalog, type Catalog } from './catalog';
import { findCanalSpot, findPlacement, getFields, getHomes } from './planner';
import { defaultStrategies, runStrategy } from './strategies';
import type { LoopholeFinding } from './types';

export interface SavedProbeState {
  label: string;
  save: SaveData;
}

/** What a cost is worth in coins. */
function costValue(cost: Cost): number {
  return cost.coins + cost.wood * VALUE.wood + cost.stone * VALUE.stone;
}

/** Everything the player has, in coins: the purse, the store, and what clearing the village would give back. */
export function worthOf(state: GameState): number {
  let sum = wealth(state) + state.canals.size * Math.floor(BUILDINGS.canal.cost * REFUND);
  for (const b of state.buildings) if (b.id >= state.wildBelow) sum += costValue(refundOf(state, b));
  return sum;
}

function load(save: SaveData): GameState {
  const s = deserialize(save, false);
  if (!s) throw new Error('Failed to clone probe state');
  return s;
}

/** Several realistic saved villages (fresh, early, mid, late), made by playing the real rules. */
export function buildProbeStates(catalog: Catalog, seed = 101): SavedProbeState[] {
  const states: SavedProbeState[] = [{ label: 'fresh', save: serialize(newGame(seed), 1_000_000) }];
  for (const { label, hours } of [{ label: 'early_15m', hours: 0.25 }, { label: 'mid_60m', hours: 1 }, { label: 'late_2h', hours: 2 }]) {
    const s = newGame(seed);
    runStrategy(defaultStrategies(hours, 24, 24)[0]!, catalog, seed, s);
    states.push({ label, save: serialize(s, 1_000_000 + Math.round(s.time * 1000)) });
  }
  return states;
}

/** The village with everything open and plenty of everything, for probing one rule cleanly. */
function rich(save: SaveData): GameState {
  const s = load(save);
  s.level = MAX_LEVEL;
  s.xp = 0;
  const hall = townHall(s);
  if (hall) hall.kind = ERAS[ERAS.length - 1]!.hall;
  s.owned.fill(1);
  refreshCapacity(s);
  s.coins = 1e6;
  for (const what of STORES) s[what] = 1e5;
  recompute(s);
  return s;
}

/** Puts up `kind` on free ground, clearing one of its kind first when there may be no more. */
function put(s: GameState, kind: BuildingKind): Building | null {
  const spot = findPlacement(s, kind, { x: 48, y: 48 });
  return spot ? placeBuilding(s, kind, spot.x, spot.y) : null;
}

/** Lets a building site finish, with nothing else in the village moving on. */
function finish(s: GameState, b: Building): void {
  if (!b.construction) return;
  b.construction.startedAt = s.time - (BUILDINGS[b.construction.kind].buildSeconds ?? 0);
  stepConstruction(s, s.time);
}

const clearable = (s: GameState, kind: BuildingKind): Building[] =>
  s.buildings.filter((b) => b.id >= s.wildBelow && isKind(b.kind, kind) && BUILDINGS[b.kind].removable !== false);

const SEVERITY_RANK: Record<LoopholeFinding['severity'], number> = { critical: 0, high: 1, medium: 2, low: 3 };
const KIND_RANK: Record<LoopholeFinding['kind'], number> = { corruption: 0, gain: 1, loss: 2 };

/**
 * Tries every sequence of actions that could give something for nothing, or
 * take something away unfairly, and returns what it finds, most serious first.
 */
export function runLoopholeHunt(
  catalog: Catalog = buildCatalog(),
  seed = 101,
  probeStates?: SavedProbeState[],
): LoopholeFinding[] {
  const states = probeStates ?? buildProbeStates(catalog, seed);
  const last = states[states.length - 1]!;
  const mid = states.find((st) => st.label === 'mid_60m') ?? last;
  const findings: LoopholeFinding[] = [];
  const add = (f: LoopholeFinding): void => {
    if (!findings.some((o) => o.id === f.id)) findings.push(f);
  };
  /** Runs `act`; a village worth more after it, or with more experience than `xp` allows, is a finding. */
  const probe = (
    s: GameState, id: string, category: LoopholeFinding['category'], label: string, steps: string[], act: () => void, xpAllowed = 0,
  ): void => {
    const before = worthOf(s);
    const xp = s.xp;
    const level = s.level;
    act();
    const gained = worthOf(s) - before;
    if (gained > 0.01) {
      add({ id: `${id}_value`, category, kind: 'gain', severity: 'critical', stateLabel: label, title: `${steps.join(', then ')}: more than before`, steps, amounts: `+${gained.toFixed(1)} coins' worth` });
    }
    if (s.level > level || s.xp - xp > xpAllowed + 0.01) {
      add({ id: `${id}_xp`, category, kind: 'gain', severity: 'high', stateLabel: label, title: `${steps.join(', then ')}: experience again`, steps, amounts: `+${(s.xp - xp).toFixed(1)} XP` });
    }
  };

  // ---- 1. Build, then clear: an unfinished one, a finished one, and the same again --------
  for (const def of catalog.buildable) {
    if (def.kind === 'canal') continue;
    const s = rich(last.save);
    for (const old of clearable(s, def.kind)) removeBuilding(s, old.id);
    // The village has had one like it before: its experience is paid.
    for (let k: BuildingKind | undefined = def.kind; k; k = BUILDINGS[k].upgradeTo) s.raised[k] = Math.max(s.raised[k] ?? 0, 1);
    const built = s.stats.built;
    const before = { coins: s.coins, wood: s.wood, stone: s.stone };
    probe(s, `build_clear_${def.kind}`, 'build_clear', last.label, [`build ${def.kind}`, 'clear it at once'], () => {
      const b = put(s, def.kind);
      if (!b) return;
      const site = !!b.construction;
      const refund = removeBuilding(s, b.id);
      if (site && refund && (s.coins !== before.coins || s.wood !== before.wood || s.stone !== before.stone)) {
        add({
          id: 'cancel_construction_loss', category: 'build_clear', kind: 'loss', severity: 'high', stateLabel: last.label,
          title: 'Cancelling an unfinished building does not give everything back', steps: [`start ${def.kind}`, 'cancel it'], amounts: `Back: ${refundText(refund, s.era)}`,
        });
      }
    });
    probe(s, `finish_clear_${def.kind}`, 'build_clear', last.label, [`build ${def.kind} again`, 'let it finish', 'clear it'], () => {
      const b = put(s, def.kind);
      if (!b) return;
      finish(s, b);
      const refund = removeBuilding(s, b.id)!;
      for (const what of ['wood', 'stone'] as const) {
        const paid = defNow(s, def.kind)[what] ?? 0;
        if (paid > 1 && refund[what] === 0) {
          add({
            id: 'build_clear_material_loss', category: 'build_clear', kind: 'loss', severity: 'medium', stateLabel: last.label,
            title: `Clearing a building gives none of its ${what} back`, steps: [`build ${def.kind}`, 'clear it'], amounts: `${paid} ${what} lost`,
          });
        }
      }
    });
    if (s.stats.built > built + 1) {
      add({
        id: 'build_clear_count', category: 'build_clear', kind: 'gain', severity: 'medium', stateLabel: last.label,
        title: 'Building and clearing the same thing counts as building more', steps: [`build and clear ${def.kind} twice`], amounts: `stats.built +${s.stats.built - built}`,
      });
    }
  }

  // ---- 2. Every chain to its top, then clear it; and improving just before a batch -----------
  for (const base of new Set(catalog.upgradeTargets.map((t) => t.base))) {
    if (isKind(base, 'townhall')) continue;
    const s = rich(last.save);
    for (const old of clearable(s, base)) removeBuilding(s, old.id);
    const chain: BuildingDef[] = [];
    for (let k: BuildingKind | undefined = base; k; k = BUILDINGS[k].upgradeTo) chain.push(BUILDINGS[k]);
    for (const d of chain) s.raised[d.kind] = Math.max(s.raised[d.kind] ?? 0, 1);
    probe(s, `chain_${base}`, 'upgrade_clear', last.label, [`build ${base}`, `improve it to ${chain[chain.length - 1]!.name}`, 'clear it'], () => {
      const b = put(s, base);
      if (!b) return;
      finish(s, b);
      while (BUILDINGS[b.kind].upgradeTo && upgradeError(s, b) === null) {
        // Started and stopped again, then done.
        const had = { coins: s.coins, wood: s.wood, stone: s.stone };
        upgradeBuilding(s, b.id);
        cancelImprovement(s, b.id);
        if (s.coins !== had.coins || s.wood !== had.wood || s.stone !== had.stone) {
          add({
            id: 'stop_improvement_mismatch', category: 'upgrade_clear', kind: s.coins > had.coins ? 'gain' : 'loss', severity: 'high', stateLabel: last.label,
            title: 'Stopping an improvement does not give back just what was paid', steps: [`improve ${b.kind}`, 'stop the work'], amounts: `${s.coins - had.coins} coins`,
          });
        }
        upgradeBuilding(s, b.id);
        finishImprovement(s, b);
      }
      const paid = paidFor(s, b.kind);
      const refund = removeBuilding(s, b.id)!;
      if (refund.coins > paid.coins || refund.wood > paid.wood || refund.stone > paid.stone) {
        add({
          id: `chain_refund_${base}`, category: 'upgrade_clear', kind: 'gain', severity: 'critical', stateLabel: last.label,
          title: `Clearing ${b.kind} gives back more than was paid`, steps: [`build and improve ${base}`, 'clear it'], amounts: `${refundText(refund, s.era)} for ${refundText(paid, s.era)}`,
        });
      }
    });
  }
  for (const { from, to, base } of catalog.upgradeTargets) {
    const lower = BUILDINGS[from].produce;
    const higher = BUILDINGS[to].produce;
    if (!lower || !higher || isKind(from, 'townhall')) continue;
    const s = rich(last.save);
    for (const old of clearable(s, base)) removeBuilding(s, old.id);
    const spot = findPlacement(s, base, { x: 48, y: 48 });
    if (!spot) continue;
    const b = insertBuilding(s, from, spot.x, spot.y);
    b.batchStart = s.time - (lower.seconds - 1);
    recompute(s);
    if (upgradeBuilding(s, b.id) === null) continue;
    finishImprovement(s, b);
    stepEconomy(s, 1);
    if (higher.amount > lower.amount && produceReady(s, b)) {
      add({
        id: 'upgrade_mid_batch_gain', category: 'upgrade_clear', kind: 'gain', severity: 'low', stateLabel: last.label,
        title: 'Improving a building just before its batch gives the bigger batch at once', steps: [`wait until ${from} is 1s from its batch`, `improve it to ${to}`],
        amounts: `+${higher.amount - lower.amount} ${higher.gives}`,
      });
    }
  }

  // ---- 3. Plant, then clear --------------------------------------------------------------------
  for (const crop of catalog.crops) {
    const s = rich(last.save);
    const field = getFields(s).find((f) => !onWildLand(s, f)) ?? put(s, 'field');
    if (!field) continue;
    field.crop = null;
    const before = worthOf(s);
    probe(s, `plant_clear_${crop.kind}`, 'plant_clear', last.label, [`plant ${crop.kind}`, 'clear the field'], () => {
      if (!plantCrop(s, field.id, crop.kind)) return;
      removeBuilding(s, field.id);
      if (before - worthOf(s) > 0.01) {
        add({
          id: 'plant_clear_seed_loss', category: 'plant_clear', kind: 'loss', severity: 'medium', stateLabel: last.label,
          title: 'Clearing a planted field loses its seed', steps: [`plant ${crop.kind}`, 'clear the field'], amounts: `${CROPS[crop.kind].cost} coins of seed`,
        });
      }
    });
  }

  // ---- 4. Mark a canal and cancel it; dig, fill in and dig again ----------------------------------
  {
    const s = rich(last.save);
    const spot = findCanalSpot(s, { x: 48, y: 48 }, true);
    if (spot) {
      const coins = s.coins;
      probe(s, 'canal_cancel', 'canal', last.label, ['mark a canal', 'cancel it'], () => {
        markCanal(s, spot.x, spot.y);
        cancelOrFillCanal(s, spot.x, spot.y);
      });
      if (s.coins !== coins) {
        add({
          id: 'canal_cancel_loss', category: 'canal', kind: 'loss', severity: 'medium', stateLabel: last.label,
          title: 'Cancelling a marked canal does not give everything back', steps: ['mark a canal', 'cancel it'], amounts: `${coins - s.coins} coins lost`,
        });
      }
      const dig = (): void => {
        markCanal(s, spot.x, spot.y);
        finishDig(s, tileIndex(spot.x, spot.y));
        cancelOrFillCanal(s, spot.x, spot.y);
      };
      dig();
      probe(s, 'canal_dig_fill', 'canal', last.label, ['dig a canal', `fill it in after ${CANAL_DIG_SECONDS}s of work`, 'the same again'], dig);
    }
  }

  // ---- 5. Swap with the merchant, whatever he deals in ------------------------------------------------
  for (const take of STORES) {
    for (const give of STORES) {
      if (take === give) continue;
      const s = load(last.save);
      // He takes what there is most of and gives what there is least of, by worth.
      for (const what of STORES) s[what] = (what === take ? 1 : what === give ? 0 : 0.5) * (s.storage * VALUE.food) / VALUE[what];
      s.merchant.deal = makeDeal(s);
      s.merchant.leavesAt = s.time + 100;
      s.merchant.dealsLeft = 1;
      const { takes, gives } = s.merchant.deal;
      probe(s, `swap_${take}_${give}`, 'merchant', last.label, [`swap ${takes} ${s.merchant.deal.take} for ${gives} ${s.merchant.deal.give}`], () => swapWithMerchant(s));
    }
  }

  // ---- 6. Wishes: building what one asks for and clearing it again earns no more than its minutes are worth; none that goes away costs anything ----
  {
    const s = load(mid.save);
    for (let i = 0; i < 400; i++) {
      s.requests.last = null;
      const r = makeRequest(s);
      if (!r || r.what || !['place', 'need', 'path'].includes(REQUESTS[r.kind].ask.do)) continue;
      const { ask, minutes } = REQUESTS[r.kind];
      const kinds = ask.do === 'place' ? ask.kinds : [ask.do === 'path' ? 'road' : ask.do === 'need' && ask.need === 'water' ? 'well' : 'market'] as const;
      // What the village cannot build yet it cannot build and clear either.
      const open = kinds.filter((kind) => s.level >= BUILDINGS[kind].level && s.era >= (BUILDINGS[kind].era ?? 0));
      const lost = Math.min(...open.map((kind) => defNow(s, kind).cost)) * (1 - REFUND - refundMore(s));
      const work = minutes * (REQUEST_MINUTE_BASE + REQUEST_MINUTE_PER_LEVEL * payLevel(s)) * (1 + payMore(s, 'wishes'));
      if (r.coins - lost > work + 1) {
        add({
          id: `wish_${r.kind}_churn`, category: 'wishes', kind: 'gain', severity: 'medium', stateLabel: mid.label,
          title: 'Building for a wish and clearing it again pays more than the work', steps: [`grant ${r.kind}`, 'clear it'], amounts: `${r.coins} coins for ${Math.round(lost)} lost`,
        });
      }
    }
    probe(s, 'wish_ignored', 'wishes', mid.label, ['let every wish go away'], () => {
      for (const slot of s.requests.slots) if (slot.request) slot.request.until = 0;
      stepRequests(s);
      return true;
    });
  }

  // ---- 6b. Festivals: a decoration put up and away gives nothing, and one season has one festival, however much is done ----
  {
    const s = rich(last.save);
    s.festivals.won = [...FESTIVAL_ORDER];
    probe(s, 'festival_decor', 'festivals', last.label, ['put up what a festival gave', 'put it away'], () => {
      for (const kind of FESTIVAL_ORDER) {
        const b = put(s, kind);
        if (b) removeBuilding(s, b.id);
      }
    });
    const held = s.festivals.last;
    s.events.length = 0;
    for (let i = 0; i < 2000; i++) {
      cheer(s, 'wish');
      stepFestivals(s);
    }
    const begun = s.events.filter((e) => e.type === 'festival').length;
    if (begun > (held === s.festivals.last ? 0 : 1)) {
      add({
        id: 'festival_twice', category: 'festivals', kind: 'gain', severity: 'high', stateLabel: last.label,
        title: 'More than one festival in a season', steps: ['fill the bar again and again'], amounts: `${begun} festivals`,
      });
    }
  }

  // ---- 6c. Ships: one gives no more than its pay above what it took, one that is left alone costs nothing, and a present is only put away ----
  {
    const s = rich(last.save);
    for (let i = 0; i < 400; i++) {
      s.ships.last = null;
      for (const slot of s.ships.slots) slot.ship = null;
      for (const what of STORES) s[what] = limitOf(s, what) / 2;
      const ship = makeShip(s);
      if (!ship?.what || (ship.coins === 0 && !ship.gives)) continue;
      const gain = (ship.gives ? ship.count * VALUE[ship.gives] : ship.coins * SHIP_PRICE_MAX) - ship.need * VALUE[ship.what];
      const most = Math.max(...SHIP_PAY) * shipMore(s) * Math.max(1, SHIP_PRICE_MAX - 1);
      if (gain > most + 1) {
        add({
          id: `ship_${ship.kind}_gain`, category: 'ships', kind: 'gain', severity: 'high', stateLabel: last.label,
          title: 'A ship pays more than its table says', steps: [`help ${ship.kind}`], amounts: `${Math.round(gain)} coins above ${Math.round(most)}`,
        });
      }
    }
    s.ships.slots[0]!.ship = makeShip(s);
    probe(s, 'ship_ignored', 'ships', last.label, ['let a ship sail'], () => {
      for (const slot of s.ships.slots) if (slot.ship) slot.ship.until = 0;
      stepShips(s);
      return true;
    });
    for (const kind of REQUEST_GIFTS) s.ships.gifts[kind] = 1;
    probe(s, 'present_churn', 'ships', last.label, ['put up a present', 'put it away'], () => {
      for (const kind of REQUEST_GIFTS) {
        const b = put(s, kind);
        if (b) removeBuilding(s, b.id);
      }
    });
    if (REQUEST_GIFTS.some((kind) => s.ships.gifts[kind] !== 1)) {
      add({ id: 'present_twice', category: 'ships', kind: 'gain', severity: 'high', stateLabel: last.label, title: 'A present becomes two, or none', steps: ['put it up', 'put it away'], amounts: JSON.stringify(s.ships.gifts) });
    }
  }

  // ---- 7. A full store: everything waits, and clearing a barn takes nothing away ------------------------------
  {
    const s = load(last.save);
    for (const h of getHomes(s)) h.residents = 0;
    s.population = 0;
    for (const what of STORES) s[what] = s.storage;
    for (const b of s.producers) if (!b.crop) b.batchStart = 0;
    const lost = (step: string, had: Record<Stored, number>): void => {
      for (const what of STORES) {
        if (s[what] >= had[what] - 0.01) continue;
        add({
          id: 'full_store_loss', category: 'storage', kind: 'loss', severity: 'high', stateLabel: last.label,
          title: 'A full store loses something', steps: ['fill the store', step], amounts: `${had[what] - s[what]} ${what}`,
        });
      }
    };
    const full = { food: s.food, wood: s.wood, stone: s.stone };
    stepEconomy(s, 30);
    lost('wait', full);
    const barn = s.buildings.find((b) => b.id >= s.wildBelow && (BUILDINGS[b.kind].storage ?? 0) > 0 && BUILDINGS[b.kind].removable !== false);
    if (barn && removeBuilding(s, barn.id)) lost(`clear ${barn.kind}`, full);
  }

  // ---- 8. Trees grow again: the free wood of a tap, an accepted gift, reported to keep an eye on its size ----------
  {
    const s = load((states.find((st) => st.label === 'early_15m') ?? last).save);
    const trees = s.buildings.filter((b) => b.id < s.wildBelow && !onWildLand(s, b) && b.kind.startsWith('tree_')).slice(0, 5);
    if (trees.length > 0) {
      const before = wealth(s);
      for (const t of trees) removeBuilding(s, t.id);
      const each = (wealth(s) - before) / trees.length;
      if (each * 3600 / TREE_REGROW_SECONDS > 100) {
        add({
          id: 'wild_tree_income', category: 'wild_regrowth', kind: 'gain', severity: 'medium', stateLabel: 'early_15m',
          title: 'A wild tree brings more than 100 coins an hour for a tap', steps: ['clear a tree', `wait ${TREE_REGROW_SECONDS}s`, 'clear it again'], amounts: `${each.toFixed(1)} coins' worth a tree`,
        });
      }
    }
  }

  // ---- 9. Save and load ---------------------------------------------------------------------------------------------
  for (const st of states) {
    const saved = serialize(load(st.save), 2_000_000);
    for (const strict of [false, true]) {
      if (deserialize(saved, strict)) continue;
      add({
        id: `save_load_failed_${st.label}`, category: 'save_load', kind: 'corruption', severity: 'critical', stateLabel: st.label,
        title: `A saved village does not load (${strict ? 'strict' : 'lenient'})`, steps: ['save', 'load'], amounts: 'the whole village',
      });
    }
  }
  {
    const s = load(mid.save);
    s.coinFrac = 0.95;
    const home = getHomes(s)[0];
    if (home) {
      home.residents = Math.max(1, home.residents);
      home.leaveTimer = LEAVE_SECONDS - 1;
    }
    const again = deserialize(serialize(s, 2_000_000), false);
    if (again && (Math.abs(again.coinFrac - 0.95) > 1e-3 || (home && (again.byId.get(home.id)?.leaveTimer ?? 0) < LEAVE_SECONDS - 1.01))) {
      add({
        id: 'save_load_drops_timers', category: 'save_load', kind: 'gain', severity: 'low', stateLabel: mid.label,
        title: 'Saving and loading starts timers again or drops part of a coin', steps: ['save', 'load'], amounts: `coin fraction ${again.coinFrac}`,
      });
    }
  }

  // ---- 10. The town hall's help for a village that has plenty in store --------------------------------------------------
  {
    const s = load(last.save);
    s.population = 0;
    for (const h of getHomes(s)) h.residents = 0;
    s.quest = QUESTS.length;
    s.coins = 0;
    s.coinFrac = 0;
    s.food = s.storage;
    s.wood = s.storage;
    stepEconomy(s, 1);
    if (s.coins + s.coinFrac > 0) {
      add({
        id: 'allowance_while_rich', category: 'storage', kind: 'gain', severity: 'low', stateLabel: last.label,
        title: 'The town hall helps a village whose store is full', steps: ['spend every coin', 'keep a full store', 'wait'], amounts: `+${(s.coins + s.coinFrac).toFixed(2)} coins a second`,
      });
    }
  }

  // ---- 11. "Follow my clock" changes nothing that counts ------------------------------------------------------------------
  {
    const run = (clock: number | null): string => {
      const s = load(mid.save);
      s.localClock = clock;
      for (let i = 0; i < 120; i++) stepEconomy(s, 1);
      const { savedAt: _, ...rest } = serialize(s, 0) as SaveData & { savedAt: number };
      return JSON.stringify(rest);
    };
    if (run(null) !== run(20_649.9)) {
      add({
        id: 'local_clock_changes_village', category: 'local_clock', kind: 'gain', severity: 'medium', stateLabel: mid.label,
        title: 'Following the phone\'s clock changes the village', steps: ['switch "Follow my clock"', 'play two minutes'], amounts: 'a different village',
      });
    }
  }

  // ---- 12. A goal pays once ----------------------------------------------------------------------------------------------------
  {
    const s = newGame(seed);
    s.level = 5;
    s.coins = 5000;
    const first = put(s, 'cottage');
    checkQuests(s);
    if (first) {
      const { quest, coins } = s;
      removeBuilding(s, first.id);
      put(s, 'cottage');
      checkQuests(s);
      if (s.quest !== quest || s.coins > coins) {
        add({
          id: 'quest_double_pay', category: 'build_clear', kind: 'gain', severity: 'critical', stateLabel: 'fresh',
          title: 'Building the same thing again pays its goal again', steps: ['build', 'clear', 'build again'], amounts: `+${s.coins - coins} coins`,
        });
      }
    }
  }

  // ---- 13. Landmarks and Great Works: they take what they say, once, and a rare fish comes once a season ----------------------------
  {
    const s = rich(last.save);
    s.landmarks = {};
    s.works = {};
    s.restoring = null;
    s.quest = QUESTS.length;
    s.goalsPaid = QUESTS.map((q) => q.id);
    const sites = [
      ...LANDMARK_KINDS.map((kind) => ({ kind, step: LANDMARKS[kind].steps[0], bring: (at: GameState, what: Stored) => bringToLandmark(at, kind, what), brought: (at: GameState) => at.restoring?.brought })),
      { kind: 'wind_garden', step: GREAT_WORKS.wind_garden.steps[0]!, bring: (at: GameState, what: Stored) => bringToWork(at, 'wind_garden', what), brought: (at: GameState) => at.works.wind_garden?.brought },
    ];
    for (const { kind, step, bring, brought } of sites) {
      const has = Object.fromEntries(STORES.map((what) => [what, s[what]])) as Record<Stored, number>;
      const coins = s.coins;
      // Brought again and again, with a save and a load in between, no more goes over than it takes, and nothing comes back.
      probe(s, `landmark_goods_${kind}`, 'landmarks', last.label, [`bring all it takes to ${kind}`, 'save and load', 'bring it again'], () => {
        for (let n = 0; n < 40; n++) {
          for (const what of STORES) bring(s, what);
          for (const what of STORES) s[what] = has[what];
        }
        for (const what of STORES) if ((brought(s)?.[what] ?? 0) !== (step.goods[what] ?? 0)) throw new Error(`${kind} took ${brought(s)?.[what]} ${what} for ${step.goods[what]}`);
        const again = load(serialize(s, 0));
        if (JSON.stringify(brought(again)) !== JSON.stringify(brought(s))) throw new Error(`${kind} is lost in a save`);
        for (const what of STORES) if (bring(again, what) > 0) throw new Error(`${kind} takes ${what} twice`);
        if (s.coins !== coins) throw new Error(`${kind} moves coins`);
      });
      s.restoring = null;
    }
    // Every season's fish once, however often the village is loaded.
    s.landmarks = Object.fromEntries(LANDMARK_KINDS.map((kind) => [kind, FINISHED]));
    let t = s;
    let guests = 0;
    for (let i = 0; i < 6; i++) {
      t.events.length = 0;
      for (let k = 0; k < 3; k++) stepEconomy(t, 1);
      guests += t.events.filter((e) => e.type === 'guest').length;
      t = load(serialize(t, 0));
    }
    if (guests > 1) {
      add({ id: 'landmark_guest_again', category: 'landmarks', kind: 'gain', severity: 'high', stateLabel: last.label, title: 'The rare fish of the season comes again after a load', steps: ['save', 'load', 'wait'], amounts: `${guests} fish` });
    }
  }

  return findings.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]
    || KIND_RANK[a.kind] - KIND_RANK[b.kind]
    || a.id.localeCompare(b.id));
}
