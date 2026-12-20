// The on-screen interface: stats, goal, build and seed palettes, the panel for
// a selected building, toasts, and the settings sheets. Plain DOM over the canvas.

import { CHANGELOG, type ChangeEntry } from './changelog';
import {
  DAY_PHASES, SEASONS, IRRIGATION_GROWTH, SUNNY_HAPPINESS, WEATHER, ERAS, isKind, type Season,
  BUILDINGS, BUILD_LIMITS, CATEGORIES, CROPS, CROP_ORDER, GOODS, GOOD_INFO, MAX_LEVEL, MAX_SPEED, MOVE_IN_HAPPINESS, LEAVE_HAPPINESS, NEED_INFO,
  MATERIALS, NEED_ORDER, NEED_WEIGHTS, REFUND, REGION_INFO, TREE_REGROW_SECONDS, STAND_INS, type BuildingDef, type BuildingKind, type Category, type CropKind, type GoodKind,
  type NeedKind, type ProduceDef, PLOT_COUNT, FAMILY_COLORS, familyName, familyOf, type Family,
  CART_PRICE, PERKS, PERK_ORDER,
  type PerkKind,
} from '../sim/defs';
import { automated, autoRoom, perkError, perkOn, perksFor, speedOf } from '../sim/perks';
import { currentQuest } from '../sim/quests';
import { kindOpen, kindsIn, tabLock, type TabLock } from '../sim/categories';
import { eraNeeds, populationCap, regionEra, type EraNeed } from '../sim/eras';
import type { BackupResult, BackupSummary, SaveData } from '../sim/save';
import type { Cloud, Earlier } from '../cloud/sync';
import { cropGrowthRate, weatherGrowthRate, weatherHappiness, type AwaySummary } from '../sim/sim';
import {
  atBuildLimit, buildingCount, cropProgress, cropStage, goodsStored, isIrrigated, produceProgress, produceReady, produceWaiting, refundOf, townHall, upgradeError, upgradePrice,
  xpForLevel, landError, plotLevel, plotPrice, plotsOwned, plotRect, regionAt,
  type Building, type GameState, type GoodCount, type Needs,
} from '../sim/state';
import { buyError, canFill, caravanHere, merchantHere, merchantOffer } from '../sim/trade';
import { stage } from './stage';
import { fitSheet, prepareSheet } from './pages';
import { withIcons } from '../icons';
import { dayPhase, forecast, seasonAt, seasonDay, spellAt, spellSeason, spellWind, sunUp, timeOfDay, weatherAt } from '../sim/weather';
import {
  boostLines, cropPaceNote, cropSeasonLine, cropTag, momentAt, producePaceNote, produceRate, seasonArrival,
} from '../sim/seasons';
import { fishKindsCaught, waterBonus } from '../sim/water';
import { FISH, FISH_ORDER } from '../sim/defs';

export type Tool =
  | { type: 'none' }
  | { type: 'build'; kind: BuildingKind }
  | { type: 'seed'; crop: CropKind }
  | { type: 'remove' };

export type Sharpness = 'full' | 'balanced' | 'saver';

export interface Settings {
  sound: boolean;
  perf: boolean;
  shadows: boolean;
  sharpness: Sharpness;
  /** The time of day follows the phone's own clock instead of the game's twenty-minute day. */
  followClock: boolean;
  /** Rain, leaves, dust, fireflies and birds. Off for low-power play. */
  weatherFx: boolean;
  /** Roofs painted in their building's family colour (FAMILY_COLORS) rather than the art's own. */
  roofColors: boolean;
  /** How many times the "lift to build" tip has been shown while placing (it stops after a few). */
  placeTips: number;
}

// The frame-rate meter is for testing; a new player should not meet it on the first screen.
export const DEFAULT_SETTINGS: Settings = {
  sound: true, perf: false, shadows: true, sharpness: 'full', followClock: false, weatherFx: true, roofColors: true, placeTips: 0,
};

export type BubbleAction = 'clear' | 'harvest' | 'collect' | 'open' | 'fill-canal';

export type BubbleKind = 'villager' | 'animal' | 'pet' | 'duck' | 'crop' | 'nature' | 'decor' | 'pond';

export interface BubbleData {
  kind: BubbleKind;
  title: string;
  lines: string[];
  action?: { label: string; act: BubbleAction; danger?: boolean };
  /** Small ephemeral speech bubble (e.g. duck quack) with no close button. */
  ephemeral?: boolean;
}

export interface HudHandlers {
  setTool(tool: Tool): void;
  select(building: Building | null): void;
  harvest(id: number): void;
  /** Collects what a pen of animals has made. */
  collect(id: number): void;
  plant(id: number, crop: CropKind): void;
  /** Buys a perk for its whole family. */
  buyPerk(perk: PerkKind): void;
  /** Switches a perk on or off for one building. */
  switchPerk(id: number, perk: PerkKind, on: boolean): void;
  /** Gives a field a crop to keep, or none. */
  assign(id: number, crop: CropKind | null): void;
  remove(id: number): void;
  /** Improve a home into `to`, the kind its button showed. */
  upgrade(id: number, to: BuildingKind): void;
  /** Buy a plot of wild land at `price`, the price its button showed. */
  buy(plot: number, price: number): void;
  settings(settings: Settings): void;
  speed(value: number): void;
  /** Turns the 500-walker performance test on or off. */
  stress(on: boolean): void;
  /** Encodes the current village into a hand-carried backup code. */
  backup(): Promise<string>;
  /** Validates and decodes a pasted backup code without changing the village. */
  inspectBackup(code: string): Promise<BackupResult>;
  /** Replaces the current village with a previously decoded backup state. */
  restore(state: GameState): void;
  reset(): void;
  /** The goal banner was tapped: help with the current goal. */
  goal(): void;
  centreOnTown(): void;
  /** Sells up to `count` units of a good from the storehouse at base price. */
  sell(good: GoodKind, count: number): void;
  /** Fills or throws away the order with this id, and only that one. */
  fill(orderId: number): void;
  discard(orderId: number): void;
  /** Sells the merchant up to `count` of the good he wants. */
  sellToMerchant(count: number): void;
  /** Buys the merchant's bundle for the order with this id. */
  buyFromMerchant(orderId: number): void;
  /** Action button inside the anchored world bubble (Clear / Harvest / Collect). */
  bubbleAction(act: BubbleAction): void;
  /** Close button on the anchored world bubble. */
  bubbleClose(): void;
  /** The welcome-back sheet was closed. */
  welcomeClosed?: () => void;
  /** Any interface press, for the click sound. */
  click(): void;
}

const $ = <T extends HTMLElement>(selector: string): T => document.querySelector(selector) as T;

const lastText = new WeakMap<Element, string>();
export function setText(el: Element, text: string): void {
  if (lastText.get(el) === text) return;
  lastText.set(el, text);
  if (/\p{Extended_Pictographic}/u.test(text)) el.innerHTML = withIcons(escapeHtml(text));
  else el.textContent = text;
}

function setHtml(el: Element, html: string): void {
  if (lastText.get(el) === html) return;
  lastText.set(el, html);
  el.innerHTML = withIcons(html);
  if (el instanceof HTMLElement && el.id === 'sheet-card') prepareSheet(el);
}

const number = (n: number): string => {
  const v = Math.floor(n);
  if (v >= 0 && v < 1000) return String(v);
  const s = String(v);
  const neg = s.charCodeAt(0) === 45 ? 1 : 0;
  let out = '';
  for (let i = s.length - 1, g = 0; i >= neg; i--, g++) {
    if (g > 0 && g % 3 === 0) out = ',' + out;
    out = s[i]! + out;
  }
  return neg ? '-' + out : out;
};
/** Short form for the narrow top bar: 12,345 becomes 12.3k. */
const compact = (n: number): string => (n >= 10000 ? `${(Math.floor(n / 100) / 10).toFixed(1)}k` : number(n));

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (ch) => (
    ch === '&' ? '&amp;' : ch === '<' ? '&lt;' : ch === '>' ? '&gt;' : ch === '"' ? '&quot;' : '&#39;'
  ));
}

function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || !!window.matchMedia?.('(display-mode: standalone)').matches;
}

function safetyLine(persisted: boolean | null | 'loading', standalone: boolean): string {
  const storage = persisted === 'loading'
    ? 'Checking browser storage…'
    : persisted === true
      ? 'Persistent storage is granted.'
      : persisted === false
        ? 'Persistent storage is not granted; the browser may clear saved data.'
        : 'This browser does not report persistent storage.';
  return standalone ? storage : `${storage} Add Meadowmere to your home screen to keep your village safe.`;
}

function formatSavedAt(ms: number): string {
  if (!ms) return 'Unknown date';
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** A time of day (0 midnight) as the phone shows times, e.g. "8:40 PM". `step` rounds down to that many minutes. */
let lastClockKey = -1;
let lastClockText = '';
export function clockText(day: number, step = 1): string {
  const minutes = Math.floor((day * 1440) / step) * step;
  const key = minutes * 16 + step;
  if (key === lastClockKey) return lastClockText;
  lastClockKey = key;
  lastClockText = clockFormat.format(new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60));
  return lastClockText;
}
const clockFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

/** The weather's picture, with the moon for the sun on a clear night. */
export function skyEmoji(state: GameState): string {
  const kind = weatherAt(state);
  return kind === 'clear' && !sunUp(timeOfDay(state)) ? '🌙' : WEATHER[kind].emoji;
}

/** How the wind is blowing, in a word, from its strength (0 to 1). */
export function windWord(strength: number): string {
  return strength < 0.25 ? 'Calm' : strength < 0.5 ? 'A light breeze' : strength < 0.72 ? 'Breezy' : 'Gusty';
}

/**
 * The weather chip's bubble: the weather and the hour, the wind, what the
 * weather is doing for the village, and what is coming next (game seconds
 * pass as real ones while the game is open, whichever clock the day follows).
 */
export function skyLines(state: GameState): string {
  const kind = weatherAt(state);
  const def = WEATHER[kind];
  const t = timeOfDay(state);
  const phase = DAY_PHASES.find((p) => p.phase === dayPhase(t))!.name;
  const step = state.localClock === null ? 10 : 1;
  const k = spellAt(state.time);
  const season = SEASONS[seasonAt(state)];
  const { day, of } = seasonDay(state);
  const parts = [
    `${season.emoji} ${season.name}, day ${day} of ${of}.`,
    `${skyEmoji(state)} ${def.name} · ${phase}, ${clockText(t, step)} · ${windWord(spellWind(state.seed, k, spellSeason(state, k)))}.`,
  ];
  // What the season, the weather and the hour do for the farm, a line each.
  parts.push(...boostLines(momentAt(state)));
  if (weatherHappiness(state) > 0) parts.push(`😊 Sunshine lifts everyone's mood (+${SUNNY_HAPPINESS}).`);
  const ahead = forecast(state, 2);
  if (ahead.length > 0) {
    const when = (seconds: number): string => `in ${Math.max(1, Math.round(seconds / 60))} min`;
    parts.push(`Later: ${ahead.map((f) => `${WEATHER[f.kind].emoji} ${WEATHER[f.kind].name.toLowerCase()} ${when(f.in)}`).join(', then ')}.`);
  }
  return parts.join(' ');
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  if (s < 60) return `${s}s`;
  if (s < 3600) return s % 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s / 60}m`;
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

/** What one collection gives, e.g. "+3 🥚 +14 🍞". */
function payLine(p: ProduceDef): string {
  return `+${p.goods} ${p.emoji}${p.food > 0 ? ` +${p.food} 🍞` : ''}`;
}

/** A list of goods, e.g. "🌾 8 · 🥕 3". */
function goodsLine(items: readonly GoodCount[]): string {
  return items.map((i) => `${GOOD_INFO[i.good].emoji} ${i.count}`).join(' · ');
}

/**
 * What an improvement adds, e.g. "Improved: work for 6, comfort +5 within 9 tiles."
 * Covers everything a building tier can raise: work, reach of water and
 * shopping, comfort, storage, and what a pen of animals gives each batch.
 */
export function upgradeGains(from: BuildingDef, to: BuildingDef): string {
  const gains: string[] = [];
  if ((to.jobs ?? 0) > (from.jobs ?? 0)) gains.push(`work for ${to.jobs}`);
  if ((to.waterRadius ?? 0) > (from.waterRadius ?? 0)) gains.push(`water within ${to.waterRadius} tiles`);
  if ((to.marketRadius ?? 0) > (from.marketRadius ?? 0)) gains.push(`shopping within ${to.marketRadius} tiles`);
  if ((to.beauty ?? 0) > (from.beauty ?? 0) || (to.beautyRadius ?? 0) > (from.beautyRadius ?? 0)) {
    gains.push(`comfort +${to.beauty} within ${to.beautyRadius} tiles`);
  }
  const food = (to.storage ?? 0) - (from.storage ?? 0);
  const goods = (to.goodsStorage ?? 0) - (from.goodsStorage ?? 0);
  if (food > 0) gains.push(`🍞 +${food} food storage`);
  if (goods > 0) gains.push(`📦 +${goods} per good`);
  const a = from.produce;
  const b = to.produce;
  if (b) {
    if (b.animal && b.count > (a?.count ?? 0)) gains.push(`${b.count} ${b.animal === 'sheep' ? 'sheep' : `${b.animal}s`}`);
    const batch: string[] = [];
    if (b.goods > (a?.goods ?? 0)) batch.push(`+${b.goods} ${b.emoji}`);
    if (b.food > (a?.food ?? 0)) batch.push(`+${b.food} 🍞`);
    if (batch.length) gains.push(`${batch.join(' ')} a batch`);
  }
  return gains.length ? `Improved: ${gains.join(', ')}.` : '';
}

type MaterialKind = typeof MATERIALS[number];
const STORE_GOODS = [...MATERIALS.map(m => GOOD_INFO[m]), ...GOODS.filter(g => !MATERIALS.some(m => m === g.kind))];

export interface MaterialNeed {
  good: MaterialKind;
  count: number;
}

/** Materials (wood, stone, planks) a building or upgrade costs, in display order. */
export function materialCost(def: BuildingDef): MaterialNeed[] {
  const out: MaterialNeed[] = [];
  for (const good of MATERIALS) if (def[good]) out.push({ good, count: def[good] });
  return out;
}

/** True when the storehouse holds every material `def` requires. */
export function hasMaterials(state: GameState, def: BuildingDef): boolean {
  return MATERIALS.every(m => state.goods[m] >= (def[m] ?? 0));
}

/** Plain hint telling the player where to get more of a construction material. */
export function materialSource(state: GameState, good: MaterialKind): string {
  switch (good) {
    case 'wood':
      return state.buildings.some((b) => isKind(b.kind, 'woodcutter_lodge'))
        ? "collect from your Woodcutter's Lodge or clear wild trees"
        : "clear wild trees or build a Woodcutter's Lodge";
    case 'stone':
      if (state.buildings.some((b) => isKind(b.kind, 'stonecutter_yard'))) return 'collect from your Stone Yard or clear rocks';
      if (state.buildings.some((b) => isKind(b.kind, 'quarry'))) return 'collect from your Quarry or clear rocks';
      return 'clear wild rocks or build a Stone Yard';
    case 'planks':
      if (state.buildings.some((b) => isKind(b.kind, 'sawmill'))) return 'saw wood at your Sawmill';
      if (state.sites.some((b) => b.construction?.kind === 'sawmill')) return 'wait for your Sawmill to finish';
      return 'build a Sawmill to saw wood into planks';
  }
}

/** Readable summary of required materials with what the player has, and where to get the first missing one. */
export function materialsSummary(state: GameState, def: BuildingDef): string {
  const mats = materialCost(def);
  if (mats.length === 0) return '';
  let short: MaterialKind | null = null;
  const parts = mats.map((m) => {
    const g = GOOD_INFO[m.good];
    const have = state.goods[m.good];
    if (have < m.count && !short) short = m.good;
    return `${g.emoji} ${m.count} ${g.name.toLowerCase()} (have ${have})`;
  });
  return short ? `${parts.join(', ')} — ${materialSource(state, short)}` : parts.join(', ');
}

/** Shortfall toast when a placement fails for lack of a material. */
export function shortMaterialToast(state: GameState, name: string, mat: MaterialKind, need: number): string {
  const g = GOOD_INFO[mat];
  const have = state.goods[mat];
  return `${name} needs ${need} ${g.emoji} ${g.name.toLowerCase()} (have ${have}): ${materialSource(state, mat)}`;
}

/** The button that improves a building in place, or says from which level it can. */
function upgradeButton(state: GameState, b: Building, label: string): string {
  const to = BUILDINGS[b.kind].upgradeTo;
  if (!to) return '';
  const why = upgradeError(state, b);
  const matText = materialCost(BUILDINGS[to]).map((m) => ` · ${GOOD_INFO[m.good].emoji} ${m.count}`).join('');
  if (why === 'level') return `<button class="btn plain" disabled>${label} at level ${BUILDINGS[to].level}</button>`;
  if (why === 'era') return `<button class="btn plain" disabled>${label} as a ${ERAS[BUILDINGS[to].era ?? 0]!.name}</button>`;
  // A town hall whose next era the village is not ready for: its list says what is missing.
  if (why === 'needs') return `<button class="btn plain" disabled>${label}: not ready yet</button>`;
  const short = why === 'coins' || why === 'wood' || why === 'stone' || why === 'planks';
  return `<button class="btn" data-act="upgrade" data-to="${to}"${short ? ' disabled' : ''}>${label} · 🪙 ${upgradePrice(b.kind)}${matText}</button>`;
}

/** Live cost/material line for an unlocked upgrade: what you need vs have, and where to get missing materials. */
function upgradeCostText(state: GameState, b: Building): string {
  const to = BUILDINGS[b.kind].upgradeTo;
  if (!to) return '';
  const why = upgradeError(state, b);
  if (why === 'level' || why === 'era' || why === 'needs') return '';
  const next = BUILDINGS[to];
  const price = upgradePrice(b.kind)!;
  const mats = materialsSummary(state, next);
  const coinsShort = Math.ceil(price - state.coins);
  if (!mats && coinsShort <= 0) return '';
  const parts: string[] = [];
  if (coinsShort > 0) parts.push(`🪙 ${number(price)} (have ${number(state.coins)})`);
  if (mats) parts.push(mats);
  return `Upgrade: ${parts.join(' · ')}`;
}

/**
 * The way from the order board to the town hall itself (a tap on the hall opens
 * the board). It says so when the hall can be improved right now.
 */
function hallButton(state: GameState): string {
  const hall = townHall(state);
  if (!hall) return '';
  const def = BUILDINGS[hall.kind];
  const label = def.upgradeTo && upgradeError(state, hall) === null ? `⬆️ Improve the ${def.name}` : `🏛️ ${def.name}`;
  return `<div class="sheet-actions"><button class="btn plain small" data-act="show-hall">${label}</button>`
    + '<button class="btn plain small" data-act="show-perks">⚙️ Automation</button></div>';
}

/**
 * The town hall's era section: which era the village is in and what it
 * houses, then what the next era opens and everything it needs, each ticked
 * off as it is met. Numbers that move (villagers, happiness, coins) are
 * written in by `eraFigures`, so the list is not rebuilt every moment.
 */
function eraSection(state: GameState): string {
  const now = ERAS[state.era]!;
  const cap = populationCap(state.era);
  const limit = `up to ${cap} villagers`;
  let html = `<p class="era-now"><b>${now.emoji} ${now.name}</b> · era ${state.era + 1} of ${ERAS.length} · ${limit}</p>`;
  const next = ERAS[state.era + 1];
  if (!next) return `${html}<p>Your village is a city: the last era. 🎉</p>`;
  html += `<h3 class="era-next">Next: ${next.emoji} ${next.name}</h3><ul class="era-needs">`;
  eraNeeds(state, state.era + 1).forEach((need, i) => {
    html += `<li class="${need.met ? 'met' : 'todo'}" data-dyn="era-need-${i}"><i>${need.met ? '✅' : need.emoji}</i>`
      + `<span>${need.text}</span><b data-dyn="era-have-${i}"></b></li>`;
  });
  return `${html}</ul>`;
}

/** What the town hall's list shows next to each need: how far along the village is. */
function eraFigure(need: EraNeed): string {
  if (need.kind === 'building') return need.met ? '' : 'to build';
  if (need.met) return '✓';
  return `${number(Math.floor(need.have))}/${number(need.need)}`;
}

export type SheetKind = 'settings' | 'cloud' | 'happiness' | 'storehouse' | 'orders' | 'merchant' | 'fishbook' | 'welcome' | 'upgrades' | 'perks' | 'other';


/** One line for a build card: what the animals or workers make, how often, and what it pays. */
function produceLine(p: ProduceDef): string {
  const who = p.animal ? `${p.count} ${p.animal === 'sheep' ? 'sheep' : `${p.animal}s`}: ` : '';
  const takes = p.input ? ` (uses ${p.input.count} ${GOOD_INFO[p.input.good].emoji})` : '';
  return `${who}${p.emoji} ${p.name.toLowerCase()} every ${formatTime(p.seconds)}, ${payLine(p)}${takes}.`;
}

/** Where a building of the outer regions goes, for its build card, e.g. "Only in the Northern Hills." */
function whereLine(def: BuildingDef): string {
  if (!def.region) return '';
  const side = def.beside === 'water' ? ', on the river bank' : def.beside === 'road' ? ', beside the road' : '';
  return `${REGION_INFO[def.region].emoji} Only in the ${REGION_INFO[def.region].name}${side}.`;
}

/** Material requirements (with have/need and source when short) and build time for a build card's hint. */
function buildCostLine(state: GameState, def: BuildingDef): string {
  const parts: string[] = [];
  const mats = materialsSummary(state, def);
  if (mats) parts.push(`Needs ${mats}.`);
  if (def.buildSeconds) parts.push(`⏱️ ${formatTime(def.buildSeconds)} to build.`);
  return parts.join(' ');
}

/** What opens a tab of the build menu that has nothing to build yet, in a sentence. */
function tabLockText(state: GameState, category: Category, lock: TabLock): string {
  const tab = CATEGORIES.find((c) => c.id === category)!;
  const def = BUILDINGS[lock.building];
  if (lock.need === 'level') {
    const xp = Math.max(0, Math.ceil(xpForLevel(lock.level) - state.xp));
    return `🔒 ${tab.name} opens at level ${lock.level} with the ${def.name}. ${xp} XP to go.`;
  }
  if (lock.need === 'era') return `🔒 ${tab.name} opens when you become a ${ERAS[lock.era]!.name}, with the ${def.name}.`;
  const region = REGION_INFO[lock.region];
  const era = regionEra(lock.region);
  const when = state.era < era ? `, which you can buy once you become a ${ERAS[era]!.name}` : ': tap the wild land at the edge of the map';
  return `${region.emoji} ${tab.name} buildings stand in the outer regions. Buy land in the ${region.name} first${when}.`;
}

/** The few characters on a closed tab: the level, the era or the land that opens it. */
function tabLockBadge(lock: TabLock): string {
  if (lock.need === 'level') return `Lv ${lock.level}`;
  if (lock.need === 'era') return ERAS[lock.era]!.name;
  return REGION_INFO[lock.region].emoji;
}

export function moodEmoji(happiness: number): string {
  return happiness >= 80 ? '😄' : happiness >= 60 ? '🙂' : happiness >= 40 ? '😐' : happiness >= 25 ? '🙁' : '😠';
}

/** The need dragging a home's happiness down the most, or null when all are met. */
export function worstNeed(needs: Needs): NeedKind | null {
  let worst: NeedKind | null = null;
  let gap = 0.5;
  for (const need of NEED_ORDER) {
    const missing = NEED_WEIGHTS[need] * (1 - needs[need]);
    if (missing > gap) {
      gap = missing;
      worst = need;
    }
  }
  return worst;
}

/** The picture of a ripe crop, as on the seed cards. */
const cropThumb = (baseUrl: string, crop: CropKind): string => `${baseUrl}thumbs/${crop}_ripe.png`;

/** What a perk costs, in words: "🪙 1,500" or "🪙 2,500 · 🪨 20". */
function perkPrice(perk: PerkKind): string {
  const def = PERKS[perk];
  return `🪙 ${number(def.cost)}${def.stone ? ` · 🪨 ${def.stone}` : ''}`;
}

/** The crop cards a field with the seed drill picks the crop it keeps from, the first being none. */
function keepCards(state: GameState, b: Building, baseUrl: string): string {
  const cards = [`<button class="card${b.assign ? '' : ' active'}" data-act="assign" data-crop=""><span class="glyph">✋</span>Once</button>`];
  for (const crop of CROP_ORDER) {
    const def = CROPS[crop];
    const locked = state.level < def.level;
    cards.push(`<button class="card${b.assign === crop ? ' active' : ''}${locked ? ' locked' : ''}" data-act="assign" data-crop="${crop}"${locked ? ' disabled' : ''}>`
      + `<img src="${cropThumb(baseUrl, crop)}" alt="" draggable="false">${def.name}`
      + `<span class="cost">🪙 ${def.cost}</span>${locked ? `<span class="lock">🔒 Lv ${def.level}</span>` : ''}</button>`);
  }
  return `<div class="keep"><b class="perks-title">🌱 Keeps</b><div class="keep-cards">${cards.join('')}</div></div>`;
}

/** Lines shown in the welcome-back sheet for an away summary. */
export function welcomeBackLines(summary: AwaySummary, level?: number): string[] {
  const lines: string[] = [];
  if (summary.levels > 0) lines.push(`⭐ You reached level ${level ?? ''}`.trim());
  if (summary.goals > 0) lines.push(`🎯 ${summary.goals} goal${summary.goals === 1 ? '' : 's'} completed, +${number(summary.goalCoins)} coins`);
  if (summary.coins > 0) lines.push(`🪙 +${number(summary.coins)} coins in taxes`);
  if (summary.allowance > 0) lines.push(`🏛️ +${number(summary.allowance)} coins from the town hall allowance`);
  if (summary.tended > 0) {
    const seed = summary.seedCoins > 0 ? `, −${number(summary.seedCoins)} coins of seed` : '';
    lines.push(`🧺 Villagers brought in ${summary.tended} harvest${summary.tended === 1 ? '' : 's'} themselves when the food ran low${seed}`);
  }
  if (summary.automated > 0) lines.push(`⚙️ The hands brought in ${summary.automated} harvest${summary.automated === 1 ? '' : 's'} and batch${summary.automated === 1 ? '' : 'es'} for you`);
  if (summary.stuck > 0) lines.push(`📦 Storage limits reached. ${summary.stuck} building${summary.stuck === 1 ? ' waits' : 's wait'} for room. Sell some goods.`);
  if (summary.ripe > 0) lines.push(`🌾 ${summary.ripe} field${summary.ripe === 1 ? ' is' : 's are'} ready to harvest`);
  if (summary.pens > 0) lines.push(`🥚 ${summary.pens} pen${summary.pens === 1 ? ' has' : 's have'} something to collect`);
  if (summary.villagers > 0) lines.push(`👋 ${summary.villagers} new villager${summary.villagers === 1 ? '' : 's'} moved in`);
  if (summary.villagers < 0) lines.push(`😢 ${-summary.villagers} villager${summary.villagers === -1 ? '' : 's'} moved away`);
  if (summary.orders > 0) lines.push(`📋 ${summary.orders} new order${summary.orders === 1 ? '' : 's'} at the town hall`);
  if (summary.merchant === 'here') lines.push('🧳 A travelling merchant is parked by the town hall');
  if (summary.merchant === 'came') lines.push('🧳 A travelling merchant came by while you were away');
  if (summary.caravan) lines.push('🐫 A caravan waits at the stop on the western road with a big order');
  if (lines.length === 0) lines.push('All quiet. Nothing changed.');
  // Taxes stop when the food runs out, so say so when that is why there were few.
  if (summary.hungry) lines.push('🍞 The food store ran empty, so taxes stopped. Harvest to get them going.');
  return lines;
}

export class Hud {
  private coins = $('#stat-coins');
  private coinsVal = this.coins.querySelector('b')!;
  private food = $('#stat-food');
  private foodVal = this.food.querySelector('b')!;
  private pop = $('#stat-pop');
  private popVal = this.pop.querySelector('b')!;
  private happy = $('#stat-happy');
  private happyIco = this.happy.querySelector('.ico')!;
  private happyVal = this.happy.querySelector('b')!;
  private sky = $('#sky');
  private skySeason = this.sky.querySelector('.season')!;
  /** The season last shown, to say so when a new one comes (null until the first frame of a village). */
  private shownSeason: Season | null = null;
  private seasonState: GameState | null = null;
  private skyIco = this.sky.querySelector('.ico')!;
  private skyVal = this.sky.querySelector('b')!;
  private goods = $('#stat-goods');
  private goodsVal = this.goods.querySelector('b')!;
  private levelBadge = $('#level-badge');
  private upgrades = $('#btn-upgrades');
  private upgradeKey = '';
  private readyUpgrades: Building[] = [];
  private xpFill = $('#xp-fill');
  private ui = $('#ui');
  private quest = $('#quest');
  private perf = $('#perf');
  private toasts = $('#toasts');
  private floaters = $('#floaters');
  private bubble = $('#bubble');
  private bubbleKey = '';
  private bubbleW = 0;
  private bubbleH = 0;
  /** Top of the tools and menus along the bottom, measured with the bubble: it stays above them. */
  private bubbleFloor = 0;
  private bubblePosX = NaN;
  private bubblePosY = NaN;
  private bubbleBelow = false;
  private bubbleTail = NaN;
  private panel = $('#panel');
  private palette = $('#palette');
  private tabs = $('#tabs');
  private cardsWrap = $('#cards-wrap');
  private cards = $('#cards');
  private cardsPager = $('#cards-pager');
  private pagerPrev = $('#cards-row [data-page="prev"]') as HTMLButtonElement;
  private pagerNext = $('#cards-row [data-page="next"]') as HTMLButtonElement;
  private paletteCards: { el: HTMLElement; cost: number; wood: number; stone: number; planks: number }[] = [];
  private palettePage = 0;
  private palettePerPage = 0;
  private palettePageScope = '';
  private paletteSelectedKey = '';
  private palettePagerKey = '';
  private cardsWrapWidth = 0;
  private lastPaletteCoins = -1;
  private lastPaletteWood = -1;
  private lastPaletteStone = -1;
  private lastPalettePlanks = -1;
  private paletteHintKey = '';
  private questState: GameState | null = null;
  private questSnap = '';
  /** Which plots the player owns, as one number: a tab of outer-region buildings opens with land there. */
  private ownedBits = 0;
  private tabsKey = '';
  private toolbar = $('#toolbar');
  private sheet = $('#sheet');
  private sheetCard = $('#sheet-card');

  private tool: Tool = { type: 'none' };
  private category: Category = 'homes';
  private lastKind: Partial<Record<Category, BuildingKind>> = {};
  private lastCrop: CropKind = 'wheat';
  private selected: Building | null = null;
  /** The plot of wild land whose panel is open, or null. */
  private plot: number | null = null;
  private panelKey = '';
  private paletteKey = '';
  private removeArmed = 0;
  private removeKind?: BuildingKind;
  private upgradeNoteKey = '';
  private lastCoins = 0;
  private state: GameState | null = null;
  private stressOn = false;
  private openSheetKind: SheetKind | null = null;
  private sheetToken = 0;
  private backupCode = '';
  private pendingRestore: { state: GameState; summary: BackupSummary; rawCode: string } | null = null;
  private storagePersisted: boolean | null | 'loading' = 'loading';
  /**
   * Until this time (performance.now) the trading sheets ignore their buttons:
   * just after one opens (the tap on the map that opened it must not also press
   * what now lies under the finger) and just after an order goes.
   */
  private boardCalm = 0;
  /**
   * True once a finger has gone down on the building panel since it opened.
   * The tap on the map that opens a panel along the bottom ends with a click
   * where the finger is, which can be on the panel's new Buy or Clear button:
   * only a press that starts on the panel may press its buttons.
   */
  private panelPressed = false;
  /** A map tap can open a sheet under the finger before WebKit sends its click. */
  private sheetPressed = false;
  private buttonPointer: number | null = null;

  constructor(private handlers: HudHandlers, private settings: Settings, private baseUrl: string) {
    // Replacing a button between press and release cancels the browser's click.
    this.ui.addEventListener('pointerdown', (e) => {
      if ((e.target as Element).closest('button')) this.buttonPointer = e.pointerId;
    }, true);
    const release = (e: PointerEvent) => {
      if (this.buttonPointer === e.pointerId) this.buttonPointer = null;
    };
    window.addEventListener('pointerup', release, true);
    window.addEventListener('pointercancel', release, true);
    window.addEventListener('blur', () => { this.buttonPointer = null; });

    this.toolbar.addEventListener('click', (e) => {
      const button = (e.target as Element).closest<HTMLElement>('[data-tool]');
      if (!button) return;
      handlers.click();
      const type = button.dataset.tool as Tool['type'];
      if (this.tool.type === type) handlers.setTool({ type: 'none' });
      else if (type === 'build') handlers.setTool({ type: 'build', kind: this.kindFor(this.category) });
      else if (type === 'seed') handlers.setTool({ type: 'seed', crop: this.lastCrop });
      else handlers.setTool({ type: 'remove' });
    });

    $('#btn-water').addEventListener('click', () => {
      handlers.click();
      if (this.tool.type === 'build' && this.category === 'water') handlers.setTool({ type: 'none' });
      else handlers.setTool({ type: 'build', kind: this.kindFor('water') });
    });
    $('#btn-bag').addEventListener('click', () => this.goods.click());
    $('#btn-orders').addEventListener('click', () => {
      handlers.click();
      this.showOrders();
    });
    $('#btn-town').addEventListener('click', () => {
      handlers.click();
      handlers.centreOnTown();
    });
    this.upgrades.addEventListener('click', () => {
      if (!this.state) return;
      handlers.click();
      this.openSheet(this.upgradesHtml(this.state), 'upgrades');
    });

    this.tabs.addEventListener('click', (e) => {
      const tab = (e.target as Element).closest<HTMLElement>('[data-category]');
      if (!tab) return;
      handlers.click();
      this.category = tab.dataset.category as Category;
      // A tab with nothing to build yet still opens, to show what is coming, and says what opens it.
      const lock = this.state ? tabLock(this.state, this.category) : null;
      if (lock && this.state) this.toast(tabLockText(this.state, this.category, lock), 'info');
      handlers.setTool({ type: 'build', kind: this.kindFor(this.category) });
    });

    // A description cut short on a low sheet shows in full when tapped, over the menu, until tapped again.
    this.palette.addEventListener('click', (e) => {
      const hint = (e.target as Element).closest<HTMLElement>('.hint');
      if (!hint || !(hint.classList.contains('more') || hint.classList.contains('open'))) return;
      handlers.click();
      hint.classList.toggle('open');
    });

    this.pagerPrev.addEventListener('click', () => {
      handlers.click();
      this.setPalettePage(this.palettePage - 1);
    });
    this.pagerNext.addEventListener('click', () => {
      handlers.click();
      this.setPalettePage(this.palettePage + 1);
    });
    this.cardsPager.addEventListener('click', (e) => {
      const dot = (e.target as Element).closest<HTMLElement>('[data-page-index]');
      if (!dot) return;
      handlers.click();
      this.setPalettePage(Number(dot.dataset.pageIndex));
    });
    // The goal guide dispatches this when its target card is on another page.
    this.cards.addEventListener('reveal-card', (e) => {
      const card = (e as CustomEvent<Element>).detail;
      const idx = this.paletteCards.findIndex((c) => c.el === card);
      if (idx >= 0 && this.palettePerPage > 0) this.setPalettePage(Math.floor(idx / this.palettePerPage));
    });
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver((entries) => {
        const w = Math.floor(entries[0]?.contentRect.width ?? 0);
        if (w <= 0 || w === this.cardsWrapWidth) return;
        this.cardsWrapWidth = w;
        if (!this.palette.hidden && this.paletteCards.length > 0) {
          const active = this.cards.querySelector<HTMLElement>('.card.active');
          this.layoutCardsPage(!!active && !active.hidden);
          this.reclampHint();
        }
      }).observe(this.cardsWrap);
    }

    this.cards.addEventListener('click', (e) => {
      const card = (e.target as Element).closest<HTMLElement>('.card');
      if (!card || !this.state) return;
      handlers.click();
      const name = card.dataset.kind ? BUILDINGS[card.dataset.kind as BuildingKind].name : CROPS[card.dataset.crop as CropKind].name;
      if (card.classList.contains('locked') && card.dataset.era && this.state.level >= Number(card.dataset.level)) {
        const era = ERAS[Number(card.dataset.era)]!;
        this.toast(`🔒 ${name} opens when you become a ${era.name}. Tap the town hall to see what it needs.`, 'info');
        return;
      }
      if (card.classList.contains('locked')) {
        const level = Number(card.dataset.level);
        const xp = Math.max(0, Math.ceil(xpForLevel(level) - this.state.xp));
        this.toast(`🔒 ${name} opens at level ${level}. ${xp} XP to go: goals, building and harvests all count.`, 'info');
        return;
      }
      // Still picked, so the player can see it, but say plainly why it will not build yet.
      if (card.dataset.kind) {
        const kind = card.dataset.kind as BuildingKind;
        const def = BUILDINGS[kind];
        if (atBuildLimit(this.state, kind)) {
          const existing = this.readyUpgrades.find(b => isKind(b.kind, kind))
            ?? this.state.buildings.find(b => isKind(b.kind, kind) && BUILDINGS[b.kind].upgradeTo);
          if (existing) handlers.select(existing);
          else this.toast(`${name} limit reached for this Town Hall.`, 'info');
          return;
        }
        const shortCoins = Math.ceil(def.cost - this.state.coins);
        const missingMats = materialCost(def).filter((m) => this.state!.goods[m.good] < m.count);
        if (missingMats.length > 0) {
          const parts: string[] = [];
          if (shortCoins > 0) parts.push(`🪙 ${def.cost} (have ${number(this.state.coins)})`);
          for (const m of missingMats) {
            const g = GOOD_INFO[m.good];
            parts.push(`${m.count} ${g.emoji} ${g.name.toLowerCase()} (have ${this.state.goods[m.good]})`);
          }
          this.toast(`${name} needs ${parts.join(', ')}: ${materialSource(this.state, missingMats[0]!.good)}`, 'bad');
        } else if (shortCoins > 0) {
          this.toast(`${name} costs ${def.cost} 🪙: ${shortCoins} more to go`, 'bad');
        }
        handlers.setTool({ type: 'build', kind });
      } else if (card.dataset.crop) {
        const short = Math.ceil(Number(card.dataset.cost) - this.state.coins);
        if (short > 0) this.toast(`${name} costs ${card.dataset.cost} 🪙: ${short} more to go`, 'bad');
        handlers.setTool({ type: 'seed', crop: card.dataset.crop as CropKind });
      }
    });

    // The top-bar numbers explain themselves when tapped (happiness opens its own sheet).
    $('#top').addEventListener('click', (e) => {
      const stat = (e.target as Element).closest<HTMLElement>('[data-tip]');
      if (!stat) return;
      handlers.click();
      this.toast(stat.dataset.tip!, 'info');
    });
    this.quest.addEventListener('click', () => {
      handlers.click();
      handlers.goal();
    });

    this.panel.addEventListener('pointerdown', () => {
      this.panelPressed = true;
    });
    this.panel.addEventListener('click', (e) => {
      // A click with no press (detail 0) comes from a keyboard or a screen reader.
      if (this.panelPressed || (e as MouseEvent).detail === 0) this.onPanelClick(e);
    });
    this.bubble.addEventListener('click', (e) => {
      const target = (e.target as Element).closest<HTMLElement>('[data-bubble]');
      if (!target) return;
      handlers.click();
      const act = target.dataset.bubble;
      if (act === 'close') handlers.bubbleClose();
      else if (act === 'clear' || act === 'harvest' || act === 'collect' || act === 'open' || act === 'fill-canal') handlers.bubbleAction(act);
    });
    this.happy.addEventListener('click', () => {
      handlers.click();
      this.showHappiness();
    });
    this.goods.addEventListener('click', () => {
      handlers.click();
      this.showStorehouse();
    });
    this.sky.addEventListener('click', () => {
      handlers.click();
      if (!this.state) return;
      const { xp, level } = this.state;
      const next = level >= MAX_LEVEL ? 'Top level' : `${Math.max(0, Math.ceil(xpForLevel(level + 1) - xp))} XP to level ${level + 1}`;
      this.toast(`Level ${level}, ${xp} XP. ${next}. ${skyLines(this.state)}`, 'info');
    });
    $('#btn-settings').addEventListener('click', () => {
      handlers.click();
      this.showSettings();
    });
    new ResizeObserver(() => fitSheet(this.sheetCard)).observe(this.sheet);
    this.sheet.addEventListener('pointerdown', () => {
      this.sheetPressed = true;
    });
    this.sheet.addEventListener('click', (e) => {
      if (this.sheetPressed || e.detail === 0) this.onSheetClick(e);
    });
    this.sheet.addEventListener('change', (e) => {
      const select = e.target as HTMLSelectElement;
      if (select.matches('[data-role="speed"]')) {
        this.handlers.speed(Number(select.value));
        setHtml(this.sheetCard, this.settingsHtml());
        this.showGoogle();
      }
    });
    this.sheet.addEventListener('input', (e) => {
      if (!(e.target as Element).matches('[data-role="restore-input"]')) return;
      const errorEl = this.sheetCard.querySelector<HTMLElement>('[data-dyn="restore-error"]');
      if (errorEl) errorEl.hidden = true;
    });
    this.perf.hidden = !settings.perf;
  }

  /** A family's roof colour as CSS, or '' when it has none or roofs keep the art's colours (see FAMILY_COLORS). */
  private familyCss(family: Family | null): string {
    const hex = family && this.settings.roofColors ? FAMILY_COLORS[family] : undefined;
    return hex === undefined ? '' : `#${hex.toString(16).padStart(6, '0')}`;
  }

  /** The card a tab opens on: the one last picked there, else its first open card, else its first. */
  private kindFor(category: Category): BuildingKind {
    const remembered = this.lastKind[category];
    if (remembered && this.state && !atBuildLimit(this.state, remembered)) return remembered;
    const kinds = kindsIn(category);
    return (this.state && kinds.find((kind) => kindOpen(this.state!, kind) && !atBuildLimit(this.state!, kind))) || remembered || kinds[0]!;
  }

  // ---- Per-frame-ish refresh ------------------------------------------------

  update(state: GameState): void {
    if (this.buttonPointer !== null && state === this.state) return;
    if (state !== this.state) this.upgradeKey = '';
    this.state = state;
    const coins = Math.floor(state.coins);
    setText(this.coinsVal, compact(coins));
    if (coins >= this.lastCoins + 5) this.bump(this.coins);
    this.lastCoins = coins;

    setHtml(this.foodVal, `${number(state.food)}<small>/${state.storage}</small>`);
    const foodLow = state.population > 0 && state.food < state.population * 3;
    if (this.food.classList.contains('low') !== foodLow) this.food.classList.toggle('low', foodLow);
    const stored = goodsStored(state);
    setText(this.goodsVal, compact(stored));
    const goodsFull = GOODS.some(g => state.goods[g.kind] >= state.goodsCapacity);
    if (this.goods.classList.contains('low') !== goodsFull) this.goods.classList.toggle('low', goodsFull);
    // Homes beyond what the era houses stand empty: the count says so, until the hall is raised.
    const cap = populationCap(state.era);
    const capped = state.housing > cap;
    setHtml(this.popVal, `${state.population}<small>/${capped ? cap : state.housing}</small>`);
    const full = capped && state.population >= cap;
    if (this.pop.classList.contains('low') !== full) this.pop.classList.toggle('low', full);
    const mood = moodEmoji(state.happiness);
    setText(this.happyIco, mood);
    setText(this.happyVal, `${Math.round(state.happiness)}%`);

    // The season, the weather and the hour: to ten game minutes on the game's clock, to the minute on the phone's.
    const season = seasonAt(state);
    setText(this.skySeason, SEASONS[season].emoji);
    // A new season is news (not on the first frame of a village, loaded or new).
    if (state !== this.seasonState) {
      this.seasonState = state;
      this.shownSeason = season;
    } else if (season !== this.shownSeason) {
      this.shownSeason = season;
      this.toast(seasonArrival(season), 'good');
    }
    const weather = skyEmoji(state);
    setText(this.skyIco, weather);
    setText(this.skyVal, clockText(timeOfDay(state), state.localClock === null ? 10 : 1));
    const night = dayPhase(timeOfDay(state)) === 'night';
    if (this.sky.classList.contains('night') !== night) this.sky.classList.toggle('night', night);

    setText(this.levelBadge, String(state.level));
    const from = xpForLevel(state.level);
    const to = state.level >= MAX_LEVEL ? from : xpForLevel(state.level + 1);
    const fill = to > from ? Math.min(1, (state.xp - from) / (to - from)) : 1;
    const width = `${Math.round(fill * 100)}%`;
    if (this.xpFill.style.width !== width) this.xpFill.style.width = width;
    // Words under the top-bar numbers while the player is new to them.
    const newbie = state.level < 3;
    if (this.ui.classList.contains('newbie') !== newbie) this.ui.classList.toggle('newbie', newbie);

    let ownedBits = 0;
    for (let p = 0; p < PLOT_COUNT; p++) if (state.owned[p]) ownedBits = (ownedBits * 31 + p + 1) | 0;
    this.ownedBits = ownedBits;
    const st = state.stats;
    const qSnap = `${state.rev}|${state.quest}|${state.population}|${Math.round(state.happiness)}|${ownedBits}|${st.planted}|${st.harvested}|${st.filled}|${st.collected}|${st.upgraded}|${st.traded}|${st.caravans}|${state.perkRev}`;
    if (state !== this.questState || qSnap !== this.questSnap) {
      this.questState = state;
      this.questSnap = qSnap;
      const quest = currentQuest(state);
      this.quest.hidden = !quest;
      if (quest) {
        setHtml(this.quest, `<span class="what">🎯 ${quest.quest.text}</span> <em>${quest.current}/${quest.target} · +${quest.quest.reward}🪙</em><span class="go" aria-hidden="true">›</span>`);
      }
    }

    const key = `${state.rev}|${state.level}|${state.era}|${coins}|${state.goods.wood}|${state.goods.stone}|${state.goods.planks}|${state.population}|${Math.round(state.happiness)}`;
    if (key !== this.upgradeKey) {
      this.upgradeKey = key;
      this.readyUpgrades.length = 0;
      for (const b of state.buildings) {
        if (BUILDINGS[b.kind].upgradeTo && !upgradeError(state, b)) this.readyUpgrades.push(b);
      }
      const count = this.readyUpgrades.length;
      setHtml(this.upgrades, `<img src="${this.baseUrl}thumbs/townhall.png" alt="" draggable="false">`
        + (count ? `Upgrades<b>${count}</b>` : 'Town Hall'));
      if (this.openSheetKind === 'upgrades') setHtml(this.sheetCard, this.upgradesHtml(state));
    }
    this.refreshPalette(state);
    this.refreshPanel(state);
    // Rewritten only when a number changed, so the close button is not replaced under a finger.
    if (this.openSheetKind === 'happiness') setHtml(this.sheetCard, this.happinessHtml(state));
    else if (this.openSheetKind === 'storehouse') setHtml(this.sheetCard, this.storehouseHtml(state));
    else if (this.openSheetKind === 'fishbook') setHtml(this.sheetCard, this.fishBookHtml(state));
    else if (this.openSheetKind === 'perks') setHtml(this.sheetCard, this.perksHtml(state));
    else if (this.openSheetKind === 'orders') this.refreshOrders(state);
    else if (this.openSheetKind === 'merchant') this.refreshMerchant(state);
  }

  private bump(el: HTMLElement): void {
    el.classList.remove('bump');
    void el.offsetWidth;
    el.classList.add('bump');
  }

  setPerf(text: string): void {
    setText(this.perf, text);
  }

  // ---- Tools and palette -----------------------------------------------------

  setTool(tool: Tool): void {
    this.tool = tool;
    if (tool.type === 'build') {
      this.category = BUILDINGS[tool.kind].category ?? this.category;
      this.lastKind[this.category] = tool.kind;
    } else if (tool.type === 'seed') {
      this.lastCrop = tool.crop;
    }
    // The tool in hand turns into its own way out: ✕ Done.
    for (const button of this.toolbar.querySelectorAll<HTMLElement>('[data-tool]')) {
      const active = button.dataset.tool === tool.type;
      button.classList.toggle('active', active);
      const ico = button.querySelector('.ico')!;
      const label = button.querySelector('.lbl')!;
      button.dataset.lbl ??= label.textContent ?? '';
      setText(ico, active ? '✕' : '');
      setText(label, active ? 'Done' : button.dataset.lbl);
    }
    this.paletteKey = '';
    this.paletteSelectedKey = '';
    if (this.state) this.refreshPalette(this.state);
  }

  /**
   * The tabs of the build menu: an icon over a short name, greyed with what
   * opens it while a tab has nothing to build yet. Every tab fits in one row
   * with no scrolling.
   */
  private refreshTabs(state: GameState, show: boolean): void {
    const key = show ? `${this.category}|${state.level}|${state.era}|${this.ownedBits}` : '';
    if (key === this.tabsKey) return;
    this.tabsKey = key;
    if (!show) {
      this.tabs.innerHTML = '';
      return;
    }
    let html = '';
    for (const c of CATEGORIES) {
      const lock = tabLock(state, c.id);
      const label = lock ? `${c.name}: ${tabLockText(state, c.id, lock)}` : `${c.name}: ${c.what}`;
      html += `<button data-category="${c.id}" class="${c.id === this.category ? 'active' : ''}${lock ? ' locked' : ''}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">`
        + `<span class="ico" aria-hidden="true">${c.emoji}</span><span class="lbl">${c.name}</span>`
        + `${this.familyCss(c.id) ? `<span class="swatch" style="--family:${this.familyCss(c.id)}" aria-hidden="true"></span>` : ''}`
        + `${lock ? `<span class="lock" aria-hidden="true">${tabLockBadge(lock)}</span>` : ''}</button>`;
    }
    this.tabs.innerHTML = withIcons(html);
  }

  private refreshPalette(state: GameState): void {
    const tool = this.tool;
    this.palette.hidden = tool.type === 'none';
    this.markOpen();
    if (tool.type === 'none') return;

    // The stage's size too: how many cards fit per page and how much description fits depend on it.
    const key = `${tool.type}|${tool.type === 'build' ? `${this.category}|${tool.kind}|${this.ownedBits}` : tool.type === 'seed' ? tool.crop : ''}|${state.level}|${state.era}|${seasonAt(state)}|${stage.width}x${stage.height}`;
    const rebuilt = key !== this.paletteKey;
    if (rebuilt) {
      this.paletteKey = key;
      this.refreshTabs(state, tool.type === 'build');
      let html = '';
      if (tool.type === 'build') {
        for (const kind of kindsIn(this.category)) {
          const def = BUILDINGS[kind];
          const eraLocked = state.era < (def.era ?? 0);
          const locked = state.level < def.level || eraLocked;
          const lock = state.level < def.level ? `🔒 Lv ${def.level}` : `🔒 ${ERAS[def.era ?? 0]!.name}`;
          const mats = materialCost(def);
          const matsHtml = mats.length > 0
            ? `<span class="mats">${mats.map((m) => `${GOOD_INFO[m.good].emoji}${m.count}`).join(' ')}</span>`
            : '';
          // A kind still drawn with a stand-in model has no picture of its own yet.
          const picture = def.flat || STAND_INS[kind]
            ? `<span class="glyph">${def.emoji}</span>`
            : `<img src="${this.baseUrl}thumbs/${kind}.png" alt="" draggable="false">`;
          const family = this.familyCss(familyOf(kind));
          const longName = def.name.length > 14 ? ' long' : '';
          const badge = locked ? `<span class="lock">${lock}</span>` : BUILD_LIMITS[kind] ? '<span class="lock quota"></span>' : '';
          html += `<button class="card${kind === tool.kind ? ' active' : ''}${locked ? ' locked' : ''}${family ? ' family' : ''}${longName}" data-kind="${kind}" data-level="${def.level}" data-cost="${def.cost}"${eraLocked ? ` data-era="${def.era}"` : ''}${family ? ` style="--family:${family}"` : ''}>`
            + `${picture}<span class="name">${def.name}</span><span class="cost">🪙 ${def.cost}</span>${matsHtml}${badge}</button>`;
        }
      } else if (tool.type === 'seed') {
        const season = seasonAt(state);
        for (const crop of CROP_ORDER) {
          const def = CROPS[crop];
          const locked = state.level < def.level;
          const tag = locked ? null : cropTag(crop, season);
          html += `<button class="card${crop === tool.crop ? ' active' : ''}${locked ? ' locked' : ''}" data-crop="${crop}" data-level="${def.level}" data-cost="${def.cost}"${tag ? ` data-season="${tag.cls}"` : ''}>`
            + `<img src="${cropThumb(this.baseUrl, crop)}" alt="" draggable="false"><span class="name">${def.name}</span>`
            + `<span class="cost">🪙 ${def.cost} · ${formatTime(def.growTime)}</span>${locked ? `<span class="lock">🔒 Lv ${def.level}</span>` : ''}`
            + `${tag ? `<span class="tag ${tag.cls}">${tag.text}</span>` : ''}</button>`;
        }
      }
      this.cards.innerHTML = withIcons(html);
      const hasCards = html !== '';
      this.cards.hidden = !hasCards;
      this.cardsWrap.hidden = !hasCards;
      this.paletteCards = [...this.cards.querySelectorAll<HTMLElement>('.card')].map((el) => {
        const def = el.dataset.kind ? BUILDINGS[el.dataset.kind as BuildingKind] : null;
        return {
          el,
          cost: Number(el.dataset.cost),
          wood: def?.wood ?? 0,
          stone: def?.stone ?? 0,
          planks: def?.planks ?? 0,
        };
      });
      const scope = tool.type === 'build' ? `build:${this.category}` : tool.type;
      const selectedKey = tool.type === 'build' ? `build:${tool.kind}` : tool.type === 'seed' ? `seed:${tool.crop}` : tool.type;
      const followSelection = scope !== this.palettePageScope || selectedKey !== this.paletteSelectedKey;
      this.palettePageScope = scope;
      this.paletteSelectedKey = selectedKey;
      this.palettePagerKey = '';
      if (hasCards) this.layoutCardsPage(followSelection);
      else this.cardsWrap.classList.remove('paged');
      this.lastPaletteCoins = -1;
      this.lastPaletteWood = -1;
      this.lastPaletteStone = -1;
      this.lastPalettePlanks = -1;
      this.paletteHintKey = '';
    }

    const hintKey = tool.type === 'build'
      ? `${key}|${state.goods.wood}|${state.goods.stone}|${state.goods.planks}|${state.rev}`
      : key;
    if (hintKey !== this.paletteHintKey) {
      this.paletteHintKey = hintKey;
      let how = '';
      let hint = '';
      if (tool.type === 'build') {
        for (const { el } of this.paletteCards) {
          const badge = el.querySelector('.quota');
          if (!badge) continue;
          const kind = el.dataset.kind as BuildingKind;
          const count = buildingCount(state, kind);
          const limit = BUILD_LIMITS[kind]![state.era]!;
          setText(badge, `${count}/${limit}`);
          badge.classList.toggle('full', count >= limit);
        }
        const def = BUILDINGS[tool.kind];
        how = tool.kind === 'canal'
          ? 'Tap beside water, or drag a route.'
          : def.paint ? 'Tap the map, or drag to lay several.' : 'Tap the map to build, or press and slide.';
        hint = [buildCostLine(state, def), whereLine(def), def.desc, def.produce ? produceLine(def.produce) : ''].filter(Boolean).join(' ');
        if (atBuildLimit(state, tool.kind)) {
          how = `${def.name} limit reached.`;
          const count = buildingCount(state, tool.kind);
          const more = BUILD_LIMITS[tool.kind]!.findIndex(limit => limit > count);
          hint = state.buildings.some(b => isKind(b.kind, tool.kind) && BUILDINGS[b.kind].upgradeTo)
            ? 'Tap the card to see upgrades.'
            : more > state.era ? `Become a ${ERAS[more]!.name} to build more.` : 'Choose another building.';
        }
      } else if (tool.type === 'seed') {
        const def = CROPS[tool.crop];
        how = 'Tap an empty field, or sweep across several.';
        hint = `${def.name}: +${def.goods} ${def.emoji} (🪙 ${def.price} each) and +${def.food} 🍞 per field. ${cropSeasonLine(tool.crop, seasonAt(state))}`;
      } else {
        how = 'Tap something to clear it.';
        hint = `Refunds ${Math.round(REFUND * 100)}% of coins for buildings. Clear wild rocks for stone and trees for wood. Trees grow back in ${formatTime(TREE_REGROW_SECONDS)} on open ground.`;
      }
      let hintEl = this.palette.querySelector<HTMLElement>('.hint');
      if (!hintEl) {
        hintEl = document.createElement('div');
        hintEl.className = 'hint';
        this.palette.append(hintEl);
      }
      const wasOpen = !rebuilt && hintEl.classList.contains('open');
      // What to do first, in bold; what the thing is after.
      hintEl.classList.remove('more', 'open');
      hintEl.innerHTML = withIcons(`<b>${escapeHtml(how)}</b> <span class="desc">${escapeHtml(hint.trim())}</span>`);
      this.clampHint(hintEl);
      if (wasOpen && hintEl.classList.contains('more')) hintEl.classList.add('open');
    }

    const coins = Math.floor(state.coins);
    const wood = state.goods.wood;
    const stone = state.goods.stone;
    const planks = state.goods.planks;
    if (coins !== this.lastPaletteCoins || wood !== this.lastPaletteWood || stone !== this.lastPaletteStone || planks !== this.lastPalettePlanks) {
      this.lastPaletteCoins = coins;
      this.lastPaletteWood = wood;
      this.lastPaletteStone = stone;
      this.lastPalettePlanks = planks;
      for (let i = 0; i < this.paletteCards.length; i++) {
        const c = this.paletteCards[i]!;
        const poorCoins = state.coins < c.cost;
        const poorMats = wood < c.wood || stone < c.stone || planks < c.planks;
        const poor = poorCoins || poorMats;
        if (c.el.classList.contains('poor') !== poor) c.el.classList.toggle('poor', poor);
        if (c.el.classList.contains('poor-coins') !== poorCoins) c.el.classList.toggle('poor-coins', poorCoins);
        if (c.el.classList.contains('poor-mats') !== poorMats) c.el.classList.toggle('poor-mats', poorMats);
      }
    }
  }

  /**
   * Fits all cards on one row when they fit; otherwise splits them into
   * tap-through pages with prev/next arrows and a page indicator, zero scroll.
   */
  private layoutCardsPage(followSelection: boolean): void {
    const total = this.paletteCards.length;
    if (total === 0) return;
    const phone = stage.height <= 540;
    const style = getComputedStyle(this.cardsWrap);
    const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
    const measured = this.cardsWrap.clientWidth - padX;
    const avail = measured > 0 ? measured : (this.cardsWrapWidth > 0 ? this.cardsWrapWidth : (phone ? 380 : 600));
    const minCardW = phone ? 92 : 90;
    const gap = phone ? 5 : 8;
    const arrowsReserve = phone ? 62 : 76;
    const fitsOneRow = total * minCardW + Math.max(0, total - 1) * gap <= avail;
    const perPage = fitsOneRow
      ? total
      : Math.max(1, Math.floor((avail - arrowsReserve + gap) / (minCardW + gap)));
    const pageCount = Math.ceil(total / perPage);
    this.palettePerPage = perPage;

    if (followSelection) {
      const activeIdx = this.paletteCards.findIndex((c) => c.el.classList.contains('active'));
      this.palettePage = activeIdx >= 0 ? Math.floor(activeIdx / perPage) : 0;
    } else if (this.palettePage >= pageCount) {
      this.palettePage = Math.max(0, pageCount - 1);
    }

    this.cards.style.setProperty('--cols', String(perPage));
    this.cardsWrap.classList.toggle('paged', pageCount > 1);
    this.applyPalettePage(pageCount);
  }

  private setPalettePage(page: number): void {
    const total = this.paletteCards.length;
    if (total === 0 || this.palettePerPage <= 0) return;
    const pageCount = Math.ceil(total / this.palettePerPage);
    const clamped = Math.max(0, Math.min(pageCount - 1, page));
    if (clamped === this.palettePage) return;
    this.palettePage = clamped;
    this.applyPalettePage(pageCount);
  }

  private applyPalettePage(pageCount: number): void {
    const paged = pageCount > 1;
    const start = this.palettePage * this.palettePerPage;
    const end = start + this.palettePerPage;
    for (let i = 0; i < this.paletteCards.length; i++) {
      const hide = i < start || i >= end;
      const el = this.paletteCards[i]!.el;
      if (el.hidden !== hide) el.hidden = hide;
    }
    this.pagerPrev.hidden = !paged;
    this.pagerNext.hidden = !paged;
    this.cardsPager.hidden = !paged;
    if (!paged) {
      this.palettePagerKey = '';
      return;
    }
    this.pagerPrev.disabled = this.palettePage <= 0;
    this.pagerNext.disabled = this.palettePage >= pageCount - 1;
    const pagerKey = `${this.palettePage}/${pageCount}`;
    if (pagerKey === this.palettePagerKey) return;
    this.palettePagerKey = pagerKey;
    let dots = '';
    for (let i = 0; i < pageCount; i++) {
      dots += `<button class="pager-dot${i === this.palettePage ? ' active' : ''}" data-page-index="${i}" aria-label="Page ${i + 1} of ${pageCount}" aria-current="${i === this.palettePage ? 'page' : 'false'}"></button>`;
    }
    this.cardsPager.innerHTML = `<span class="pager-dots">${dots}</span><span class="pager-count">${this.palettePage + 1}/${pageCount}</span>`;
  }

  private reclampHint(): void {
    const hintEl = this.palette.querySelector<HTMLElement>('.hint');
    if (!hintEl) return;
    const wasOpen = hintEl.classList.contains('open');
    hintEl.classList.remove('more', 'open');
    this.clampHint(hintEl);
    if (wasOpen && hintEl.classList.contains('more')) hintEl.classList.add('open');
  }

  /**
   * On a low sheet the description beside the cards has only the cards' height:
   * what does not fit is cut at the last whole line with an ellipsis, and the
   * description is marked to open in full when tapped. Measured only when the
   * menu's contents or the stage's size change, never per frame.
   */
  private clampHint(hint: HTMLElement): void {
    const desc = hint.querySelector<HTMLElement>('.desc');
    if (desc) desc.style.removeProperty('--lines');
    const how = hint.querySelector<HTMLElement>('b');
    if (!desc || !how) return;
    const style = getComputedStyle(hint);
    const padBottom = parseFloat(style.paddingBottom) || 0;
    const overflows = hint.scrollHeight > hint.clientHeight + 1
      || desc.offsetTop - hint.offsetTop + desc.offsetHeight > hint.clientHeight - padBottom + 0.5;
    if (!overflows) return;
    const room = hint.clientHeight - (parseFloat(style.paddingTop) || 0) - padBottom - how.offsetHeight;
    const line = parseFloat(getComputedStyle(desc).lineHeight) || 14;
    let lines = Math.max(1, Math.floor(room / line));
    desc.style.setProperty('--lines', String(lines));
    hint.classList.add('more');
    // Inline village artwork icons can make a line slightly taller than plain text.
    while (lines > 1 && desc.offsetTop - hint.offsetTop + desc.offsetHeight > hint.clientHeight - padBottom + 0.5) {
      lines--;
      desc.style.setProperty('--lines', String(lines));
    }
  }

  /** Marks while a menu or a building's details are open along the bottom: on a short screen the goal keeps to one line then. */
  private markOpen(): void {
    const open = !this.palette.hidden || !this.panel.hidden;
    if (open !== this.ui.classList.contains('menu-open')) this.ui.classList.toggle('menu-open', open);
  }

  // ---- Selected building panel ------------------------------------------------

  select(building: Building | null): void {
    if (building) this.toasts.querySelectorAll('.toast.info').forEach(el => el.remove());
    this.selected = building;
    this.plot = null;
    this.panelKey = '';
    this.panelPressed = false;
    this.removeArmed = 0;
    if (this.state) this.refreshPanel(this.state);
  }

  /** Opens the panel for a plot of wild land, or closes it. */
  selectPlot(plot: number | null): void {
    this.selected = null;
    this.plot = plot;
    this.panelKey = '';
    this.panelPressed = false;
    this.removeArmed = 0;
    if (this.state) this.refreshPanel(this.state);
  }

  private refreshPlotPanel(state: GameState, plot: number): void {
    const error = landError(state, plot);
    const price = plotPrice(state, plot);
    const level = plotLevel(state, plot);
    this.panel.classList.remove('site');
    const key = `plot|${plot}|${error}|${price}|${level}`;
    if (key === this.panelKey) return;
    this.panelKey = key;
    const facts = [`🪙 ${number(price)}`, `⭐ Level ${level}`, `🗺️ ${plotsOwned(state)}/${PLOT_COUNT} plots owned`];
    const r = plotRect(plot);
    const region = regionAt(r.x + Math.floor(r.w / 2), r.y + Math.floor(r.h / 2));
    const info = region === 'valley' ? null : REGION_INFO[region];
    const title = info ? `${info.emoji} ${info.name}` : '🪧 Wild land';
    const body = (info ? `<p>${info.desc} Not yours yet: buy it to build here.</p>` : `<p>Wild land, not yours yet. Buy it to build, farm and clear its trees.</p>`)
      + `<div class="facts">${facts.map((f) => `<span class="fact">${f}</span>`).join('')}</div>`;
    const reason = error === 'adjacent' ? 'Buy the land beside it first'
      : error === 'era' && region !== 'valley' ? `Opens when you become a ${ERAS[regionEra(region)]!.name}`
      : error === 'level' ? `Buy it at level ${level}`
        : error === 'coins' ? `Not enough coins · 🪙 ${number(price)}`
          : error === 'owned' ? 'Yours already' : '';
    const action = error
      ? `<button class="btn plain" disabled>${reason}</button>`
      : `<button class="btn" data-act="buy" data-plot="${plot}" data-price="${price}">🪧 Buy this land · 🪙 ${number(price)}</button>`;
    this.panel.innerHTML = withIcons(`<button class="close" data-act="close" aria-label="Close">✕</button><h2>${title}</h2>${body}<div class="actions">${action}</div>`);
  }

  private refreshPanel(state: GameState): void {
    if (this.plot !== null) {
      this.panel.hidden = false;
      this.panel.classList.remove('home');
      this.markOpen();
      this.refreshPlotPanel(state, this.plot);
      return;
    }
    const b = this.selected;
    this.panel.hidden = !b;
    this.markOpen();
    if (!b) return;
    const def = BUILDINGS[b.kind];
    const site = b.construction;
    // A home lays out its needs beside its name and buttons.
    const isHome = !site && !!def.housing;
    if (isHome !== this.panel.classList.contains('home')) this.panel.classList.toggle('home', isHome);
    const stage = !site && b.kind === 'field' ? cropStage(state, b) : 0;
    const armed = this.removeKind === b.kind && this.removeArmed > performance.now();
    const upgrade = !site && def.upgradeTo ? upgradeError(state, b) ?? 'ok' : '';
    const ready = !site && produceReady(state, b);
    const waiting = !site && produceWaiting(state, b);
    const waitHave = waiting && def.produce?.input ? state.goods[def.produce.input.good] : '';
    // What the season, the weather and the hour do to its pace now (see seasons.ts).
    const moment = momentAt(state);
    const pace = b.crop && stage !== 3 ? cropPaceNote(b.crop.kind, moment)
      : def.produce && !ready && !waiting ? producePaceNote(def.produce.good, moment) : '';
    // The town hall's list of needs is rebuilt only when one is met or lost.
    const needs = !site && isKind(b.kind, 'townhall') ? eraNeeds(state, state.era + 1) : null;
    const met = needs ? `${state.era}:${needs.map((n) => (n.met ? 1 : 0)).join('')}` : '';
    const siteKey = site ? `${site.kind}:${site.startedAt}` : '';
    const perks = perksFor(b.kind);
    const perkKey = perks.length ? `${state.perkRev}|${b.stuck}|${state.era}` : '';
    const key = `${b.id}|${b.kind}|${siteKey}|${b.crop?.kind ?? ''}|${stage === 3 ? 'ripe' : stage ? 'growing' : ''}|${state.level}|${armed}|${state.harvestBonus}|${upgrade}|${ready}|${waiting}|${waitHave}|${met}|${pace}|${b.kind === 'field' && !b.crop ? seasonAt(state) : ''}|${perkKey}`;

    if (key !== this.panelKey) {
      this.panelKey = key;
      this.upgradeNoteKey = '';
      this.panel.classList.toggle('site', !!site);
      let body = '';
      let actions = '';
      let title = b.kind === 'field' && b.crop ? `${CROPS[b.crop.kind].name} field` : def.name;
      if (site) {
        const target = BUILDINGS[site.kind];
        const mats = materialCost(target);
        const refund = refundOf(state, b);
        const facts = [
          `🪙 ${number(target.cost)}`,
          ...mats.map((m) => `${GOOD_INFO[m.good].emoji} ${m.count} ${GOOD_INFO[m.good].name.toLowerCase()}`),
        ];
        title = `🚧 Building ${target.name}`;
        body = `<p>Under construction · <span data-dyn="left"></span></p>`
          + '<div class="bar green"><i data-dyn="growth"></i></div>'
          + (armed ? `<p>Get ${number(refund)} 🪙 back. Materials will be lost.</p>`
            : `<div class="facts">${facts.map((f) => `<span class="fact">${f}</span>`).join('')}</div>`);
        actions = armed
          ? `<button class="btn danger" data-act="remove-confirm">Tap again to cancel</button>`
          : '<button class="btn plain" data-act="remove">Cancel build</button>';
      } else if (def.housing) {
        body = `<div class="facts"><span class="fact" data-dyn="residents"></span><span class="fact" data-dyn="mood"></span></div>`
          + `<div class="needs">${NEED_ORDER.map((need) => `<span class="need-label"><i>${NEED_INFO[need].emoji}</i> <small>${NEED_INFO[need].name}</small></span>`
            + `<div class="bar green"><i data-dyn="need-${need}"></i></div><span class="state" data-dyn="state-${need}"></span>`).join('')}`
          + `<span class="tip" data-dyn="tip"></span></div>`;
        if (def.upgradeTo) {
          const next = BUILDINGS[def.upgradeTo];
          // The number of beds is left out on a small phone upright, so the button fits beside Clear.
          actions = upgradeButton(state, b, `⬆️ ${next.name}<span class="more"> (${next.housing} 👥)</span>`);
          body += '<p class="cost-note" data-dyn="upgrade-note" hidden></p>';
        }
      } else if (b.kind === 'field') {
        const irrigated = isIrrigated(state, b.x, b.y);
        const irrNote = irrigated ? `<div class="facts"><span class="fact">💧 Irrigated (+${Math.round(IRRIGATION_GROWTH * 100)}% growth)</span></div>` : '';
        const keeps = b.assign && perkOn(state, b, 'replant') ? CROPS[b.assign] : null;
        if (!b.crop && keeps) {
          body = `${irrNote}<p>${keeps.emoji} Sown with ${keeps.name.toLowerCase()} again as soon as the purse has 🪙 ${keeps.cost}.</p>`;
        } else if (!b.crop && state.perks.has('replant')) {
          body = `${irrNote}<p>Pick a crop to plant and grow again after each harvest.</p>`;
        } else if (!b.crop) {
          body = `${irrNote}<p>Nothing planted. Pick a seed:</p>`;
          const season = seasonAt(state);
          actions = CROP_ORDER.filter((crop) => state.level >= CROPS[crop].level).map((crop) => {
            const c = CROPS[crop];
            const tag = cropTag(crop, season);
            return `<button class="btn" data-act="plant" data-crop="${crop}"${tag ? ` data-season="${tag.cls}"` : ''}>${c.emoji} ${c.name} · 🪙${c.cost}${tag?.cls === 'good' ? ' 🌱' : ''}</button>`;
          }).join('');
        } else if (stage === 3) {
          const c = CROPS[b.crop.kind];
          body = `${irrNote}<p>${c.emoji} ${c.name} are ready to harvest.</p>`;
          actions = `<button class="btn" data-act="harvest">Harvest +${c.goods} ${c.emoji} +${Math.round(c.food * (1 + state.harvestBonus))} 🍞</button>`;
        } else {
          const c = CROPS[b.crop.kind];
          body = `${irrNote}<p>${c.emoji} ${c.name} growing. <span data-dyn="left"></span></p><div class="bar green" style="margin-bottom:10px"><i data-dyn="growth"></i></div>`
            + (pace ? `<div class="facts"><span class="fact pace">${pace}</span></div>` : '');
        }
        if (state.perks.has('replant')) body += keepCards(state, b, this.baseUrl);
      } else if (def.produce) {
        const p = def.produce;
        const facts = [`${p.emoji} ${payLine(p)}`, `⏱️ Every ${formatTime(p.seconds)}`];
        if (p.input) {
          const inp = GOOD_INFO[p.input.good];
          facts.push(`Uses ${p.input.count} ${inp.emoji} ${inp.name.toLowerCase()}`);
          if (p.input.good === 'wood' && automated(state, b)) facts.push(`Keeps ${BUILDINGS.workshop.wood} wood for building`);
        }
        if (def.jobs) facts.push(`🔨 Work for ${def.jobs}`);
        if (pace) facts.push(pace);
        body = `<p>${def.desc}</p><div class="facts">${facts.map((f) => `<span class="fact">${f}</span>`).join('')}</div>`;
        if (ready) {
          if (!b.stuck) body += `<p>${p.emoji} ${p.name} ready to collect.</p>`;
          actions = `<button class="btn" data-act="collect">Collect ${payLine(p)}</button>`;
        } else if (waiting && p.input) {
          const input = GOOD_INFO[p.input.good];
          const src = p.input.good === 'wood' || p.input.good === 'stone' || p.input.good === 'planks'
            ? ` — ${materialSource(state, p.input.good)}`
            : '';
          body += `<p>${p.emoji} Waiting for ${p.input.count} ${input.emoji} ${input.name.toLowerCase()} in the storehouse (${state.goods[p.input.good]} there now${src}).</p>`;
        } else {
          body += `<p>${p.emoji} ${p.name} on the way. <span data-dyn="left"></span></p><div class="bar green" style="margin-bottom:10px"><i data-dyn="growth"></i></div>`;
        }
        if (def.upgradeTo) {
          const next = BUILDINGS[def.upgradeTo];
          actions += upgradeButton(state, b, `⬆️ ${next.name}`);
          const gains = upgradeGains(def, next);
          if (gains) body += `<p>${gains}</p>`;
          body += '<p class="cost-note" data-dyn="upgrade-note" hidden></p>';
        }
      } else if (isKind(b.kind, 'townhall')) {
        const facts: string[] = [];
        if (def.jobs) facts.push(`🔨 Work for ${def.jobs}`);
        if (def.beauty) facts.push(`🌳 Comfort +${def.beauty} within ${def.beautyRadius} tiles`);
        if (def.storage) facts.push(`🍞 +${def.storage} food storage`);
        if (def.goodsStorage) facts.push(`📦 +${def.goodsStorage} per good`);
        body = `<div class="facts">${facts.map(f => `<span class="fact">${f}</span>`).join('')}</div>` + eraSection(state);
        if (def.upgradeTo) {
          const next = ERAS[state.era + 1];
          actions = upgradeButton(state, b, next ? `${next.emoji} Become a ${next.name}` : `⬆️ ${BUILDINGS[def.upgradeTo].name}`);
        }
        actions += '<button class="btn plain" data-act="orders">📋 Orders</button>';
        actions += '<button class="btn plain" data-act="perks">⚙️ Automation</button>';
      } else {
        const facts: string[] = [];
        if (def.jobs) facts.push(`🔨 Work for ${def.jobs}`);
        if (def.waterRadius) facts.push(`💧 Water within ${def.waterRadius} tiles`);
        if (def.marketRadius) facts.push(`🛒 Shopping within ${def.marketRadius} tiles`);
        if (def.storage) facts.push(`🍞 +${def.storage} food storage`);
        if (def.goodsStorage) facts.push(`📦 +${def.goodsStorage} per good`);
        if (def.harvestBonus) facts.push(`🌾 +${Math.round(def.harvestBonus * 100)}% harvests`);
        if (def.beauty) facts.push(`🌳 Comfort +${def.beauty} within ${def.beautyRadius} tiles`);
        if (def.light) facts.push(`🏮 +${def.light} more after dark`);
        if (def.shelter) facts.push(`🌧️ +${def.shelter} more in the rain`);
        if (def.pathBeauty) facts.push(`🛤️ +${def.pathBeauty} more beside a path`);
        if (def.doorstep) facts.push(`🚪 Comfort +${def.doorstep} for a home it touches`);
        if (def.penGoods) facts.push(`🐔 +${def.penGoods} goods a batch for pens within ${def.beautyRadius} tiles`);
        body = isKind(b.kind, 'barn') ? '' : `<p>${def.desc}</p>`;
        if (facts.length) body += `<div class="facts">${facts.map((f) => `<span class="fact">${f}</span>`).join('')}</div>`;
        if (def.upgradeTo) {
          const next = BUILDINGS[def.upgradeTo];
          actions = upgradeButton(state, b, `⬆️ ${next.name}`);
          const gains = upgradeGains(def, next);
          if (gains) body += `<p>${gains}</p>`;
          body += '<p class="cost-note" data-dyn="upgrade-note" hidden></p>';
        }
      }
      if (perks.length) {
        if (b.stuck && (b.crop || def.produce)) {
          const good = b.crop?.kind ?? def.produce!.good;
          body = `<p class="stuck">📦 Make room for ${GOOD_INFO[good].name.toLowerCase()} or collect by hand.</p>${body}`;
          actions = `<button class="btn plain" data-act="storehouse">📦 Goods</button>${actions}`;
        }
        if (state.perks.has('cart')) {
          const on = perkOn(state, b, 'cart');
          actions += `<button class="btn plain" data-act="perk-switch" data-perk="cart" aria-pressed="${on}">🛒 Sell excess: ${on ? 'On' : 'Off'}</button>`;
        }
      }
      if (!site && def.removable !== false) {
        const refund = refundOf(state, b);
        actions += armed
          ? `<button class="btn danger" data-act="remove-confirm">Tap again to clear</button>`
          : `<button class="btn plain" data-act="remove">🧹 Clear${refund ? `<span class="more"> (+${refund} 🪙)</span>` : ''}</button>`;
      }
      if (automated(state, b)) title += ' <small class="auto-tag">⚙️ Auto</small>';
      // The colour of its roof, named: what the building is for.
      const family = familyOf(b.kind);
      // The town hall is its own family: its name already says so.
      const css = family === 'hall' ? '' : this.familyCss(family);
      // Drawn after the name by the stylesheet, so the heading's text stays the building's name.
      const tag = css ? ` data-family="${familyName(family!)}" style="--family:${css}"` : '';
      const main = `<h2${tag}>${title}</h2>${body}<div class="actions">${actions}</div>`;
      this.panel.innerHTML = withIcons(`<button class="close" data-act="close" aria-label="Close">✕</button>${main}`);
    }

    // Values that change every moment are written into the existing elements,
    // so buttons are never replaced under the player's finger.
    const dyn = (name: string): HTMLElement | null => this.panel.querySelector(`[data-dyn="${name}"]`);
    if (site) {
      const total = BUILDINGS[site.kind].buildSeconds ?? 0;
      const elapsed = Math.max(0, state.time - site.startedAt);
      const progress = total > 0 ? Math.min(1, elapsed / total) : 1;
      const left = Math.max(0, total - elapsed);
      const bar = dyn('growth');
      if (bar) bar.style.width = `${Math.round(progress * 100)}%`;
      const leftEl = dyn('left');
      if (leftEl) setText(leftEl, `${formatTime(left)} left (${Math.round(progress * 100)}%)`);
      return;
    }
    if (needs) {
      needs.forEach((need, i) => {
        const el = dyn(`era-have-${i}`);
        if (el) setText(el, eraFigure(need));
      });
    }
    if (def.housing) {
      setText(dyn('residents')!, `👥 ${b.residents}/${def.housing}`);
      setText(dyn('mood')!, `${moodEmoji(b.happiness)} ${Math.round(b.happiness)}% happy`);
      for (const need of NEED_ORDER) {
        const value = b.needs[need];
        dyn(`need-${need}`)!.style.width = `${Math.round(value * 100)}%`;
        setText(dyn(`state-${need}`)!, value >= 0.995 ? '✓' : `${Math.round(value * 100)}%`);
      }
      const worst = worstNeed(b.needs);
      setText(dyn('tip')!, worst ? `Needs ${NEED_INFO[worst].name.toLowerCase()}: ${NEED_INFO[worst].hint}` : '');
    } else if (def.produce && !ready && !waiting) {
      const progress = produceProgress(state, b);
      dyn('growth')!.style.width = `${Math.round(progress * 100)}%`;
      const rate = produceRate(def.produce.good, moment) + (speedOf(state, b) - 1);
      setText(dyn('left')!, rate > 0 ? `${formatTime((def.produce.seconds * (1 - progress)) / rate)} left` : 'Resting for now');
    } else if (b.crop && stage !== 3) {
      const growth = cropProgress(state, b);
      const rate = cropGrowthRate(state, b) + (speedOf(state, b) - 1) * weatherGrowthRate(WEATHER[weatherAt(state)].rain);
      dyn('growth')!.style.width = `${Math.round(growth * 100)}%`;
      setText(dyn('left')!, `${formatTime((CROPS[b.crop.kind].growTime * (1 - growth)) / rate)} left`);
    }
    const upgradeNote = dyn('upgrade-note');
    if (upgradeNote) {
      const costKey = `${state.rev}|${state.coins}|${state.goods.wood}|${state.goods.stone}|${state.goods.planks}`;
      if (costKey === this.upgradeNoteKey) return;
      this.upgradeNoteKey = costKey;
      const note = upgradeCostText(state, b);
      upgradeNote.hidden = !note;
      if (note) setText(upgradeNote, note);
    }
  }

  private onPanelClick(e: Event): void {
    const target = (e.target as Element).closest<HTMLElement>('[data-act]');
    if (target && this.plot !== null) {
      this.handlers.click();
      if (target.dataset.act === 'close') this.handlers.select(null);
      // The button names the plot and the price it shows, so a second tap on a
      // button that is already out of date cannot buy anything the player did not see.
      else if (target.dataset.act === 'buy') this.handlers.buy(Number(target.dataset.plot), Number(target.dataset.price));
      return;
    }
    const b = this.selected;
    if (!target || !b) return;
    this.handlers.click();
    switch (target.dataset.act) {
      case 'close': this.handlers.select(null); break;
      case 'harvest': this.handlers.harvest(b.id); break;
      case 'collect': this.handlers.collect(b.id); break;
      case 'plant': this.handlers.plant(b.id, target.dataset.crop as CropKind); break;
      case 'remove':
        // Cheap things go at once; anything costly, lived-in, planted or under construction asks for a second tap.
        if (!b.construction && BUILDINGS[b.kind].cost <= 30 && b.residents === 0 && !b.crop) this.handlers.remove(b.id);
        else {
          this.removeKind = b.kind;
          this.removeArmed = performance.now() + 3000;
          this.panelKey = '';
        }
        break;
      case 'remove-confirm': if (this.removeKind === b.kind) this.handlers.remove(b.id); break;
      case 'upgrade': this.handlers.upgrade(b.id, target.dataset.to as BuildingKind); break;
      case 'orders':
        this.handlers.select(null);
        this.showOrders();
        break;
      case 'perks':
        this.handlers.select(null);
        this.showPerks();
        break;
      case 'storehouse':
        this.handlers.select(null);
        this.showStorehouse();
        break;
      case 'perk-switch': {
        const perk = target.dataset.perk as PerkKind;
        this.handlers.switchPerk(b.id, perk, !perkOn(this.state!, b, perk));
        break;
      }
      case 'assign': {
        const crop = (target.dataset.crop || null) as CropKind | null;
        this.handlers.assign(b.id, crop);
        break;
      }
    }
  }

  // ---- Toasts and floating rewards ---------------------------------------------

  /**
   * A banner across the middle of the screen for a new era, gone again after a
   * few seconds. One element, reused; it never takes a touch.
   */
  celebrate(era: number): void {
    const def = ERAS[era];
    if (!def) return;
    let banner = this.ui.querySelector<HTMLElement>('#era-banner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'era-banner';
      banner.setAttribute('aria-live', 'polite');
      banner.addEventListener('animationend', (e) => {
        if (e.animationName === 'era-out') banner!.hidden = true;
      });
      this.ui.append(banner);
    }
    banner.innerHTML = withIcons(`<span class="era-emoji">${def.emoji}</span><b>${def.name}</b><small>Era ${era + 1} of ${ERAS.length}</small>`);
    banner.hidden = false;
    // Restart the animation when a second era comes before the first banner is gone.
    banner.classList.remove('show');
    void banner.offsetWidth;
    banner.classList.add('show');
  }

  toast(text: string, kind: 'good' | 'bad' | 'info' = 'info'): void {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    setText(el, text);
    this.toasts.append(el);
    while (this.toasts.children.length > 2) this.toasts.firstElementChild!.remove();
    setTimeout(() => el.remove(), 3100);
  }

  floater(x: number, y: number, text: string): void {
    if (this.floaters.children.length > 40) return;
    const el = document.createElement('span');
    el.className = 'floater';
    setText(el, text);
    el.style.left = `${Math.round(x)}px`;
    el.style.top = `${Math.round(y)}px`;
    el.addEventListener('animationend', () => el.remove());
    this.floaters.append(el);
  }

  // ---- Anchored world bubble -------------------------------------------------

  showBubble(data: BubbleData | null): void {
    if (!data) {
      if (!this.bubble.hidden) {
        this.bubble.hidden = true;
        this.bubbleKey = '';
        this.bubblePosX = this.bubblePosY = this.bubbleTail = NaN;
      }
      return;
    }
    const key = `${data.kind}|${data.ephemeral ? 1 : 0}|${data.lines.length}|${data.action?.act ?? ''}|${data.action?.label ?? ''}|${data.action?.danger ? 1 : 0}`;
    if (key !== this.bubbleKey) {
      this.bubbleKey = key;
      this.bubble.dataset.kind = data.kind;
      this.bubble.classList.toggle('compact', !!data.ephemeral);
      const close = data.ephemeral ? '' : '<button class="bubble-close" data-bubble="close" aria-label="Close">✕</button>';
      const lines = data.lines
        .map((_, i) => `<div class="bubble-line${i === 0 && data.kind === 'villager' ? ' mood' : ''}" data-bline="${i}"></div>`)
        .join('');
      const action = data.action
        ? `<button class="btn${data.action.danger ? ' danger' : ''} bubble-act" data-bubble="${data.action.act}">${escapeHtml(data.action.label)}</button>`
        : '';
      this.bubble.innerHTML = withIcons(`<div class="bubble-title"><span data-btitle></span>${close}</div>${lines}${action}`);
      this.bubblePosX = this.bubblePosY = this.bubbleTail = NaN;
    }
    let resized = false;
    const titleEl = this.bubble.querySelector('[data-btitle]');
    if (titleEl && lastText.get(titleEl) !== data.title) {
      setText(titleEl, data.title);
      resized = true;
    }
    for (let i = 0; i < data.lines.length; i++) {
      const el = this.bubble.querySelector(`[data-bline="${i}"]`);
      const text = data.lines[i]!;
      if (el && lastText.get(el) !== text) {
        setText(el, text);
        resized = true;
      }
    }
    if (this.bubble.hidden || resized || this.bubbleW === 0) {
      this.bubble.hidden = false;
      const r = stage.rect(this.bubble.getBoundingClientRect());
      this.bubbleW = r.width;
      this.bubbleH = r.height;
      let floor = stage.height;
      for (const el of [this.toolbar, this.palette, this.panel]) {
        if (el.hidden) continue;
        const m = stage.rect(el.getBoundingClientRect());
        if (m.height && m.bottom > stage.height / 2) floor = Math.min(floor, m.top);
      }
      this.bubbleFloor = floor;
    }
  }

  /** Anchors the visible bubble to a stage-space screen point (CSS px inside `#stage`). Zero allocations. */
  positionBubble(sx: number, sy: number): void {
    if (this.bubble.hidden) return;
    const w = this.bubbleW || 160;
    const h = this.bubbleH || 54;
    const pad = 10;
    const topSafe = 54;
    const floor = (this.bubbleFloor || stage.height) - pad;
    const half = w / 2;
    const rawX = sx - half;
    const maxX = Math.max(pad, stage.width - pad - w);
    const x = Math.round(Math.min(maxX, Math.max(pad, rawX)));
    const below = sy - h - 18 < topSafe;
    const y = Math.round(below ? Math.min(floor - h, sy + 16) : Math.max(pad, Math.min(floor - h, sy - h - 14)));
    const tail = Math.round(Math.max(-half + 16, Math.min(half - 16, sx - (x + half))));
    if (below !== this.bubbleBelow) {
      this.bubbleBelow = below;
      this.bubble.classList.toggle('below', below);
    }
    if (x !== this.bubblePosX || y !== this.bubblePosY) {
      this.bubblePosX = x;
      this.bubblePosY = y;
      this.bubble.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    }
    if (tail !== this.bubbleTail) {
      this.bubbleTail = tail;
      this.bubble.style.setProperty('--tail-shift', `${tail}px`);
    }
  }

  // ---- Sheets --------------------------------------------------------------------

  /** The sheet open over the map, or null. */
  get sheetKind(): SheetKind | null {
    return this.openSheetKind;
  }

  private openSheet(html: string, kind: SheetKind): void {
    this.sheetToken++;
    this.pendingRestore = null;
    this.openSheetKind = kind;
    if (this.sheet.hidden) this.sheetPressed = false;
    this.sheet.hidden = false;
    this.sheetCard.dataset.page = '0';
    this.sheetCard.dataset.kind = kind;
    lastText.delete(this.sheetCard);
    setHtml(this.sheetCard, html);
  }

  /** Forgets what the player last picked. Call when a fresh village starts. */
  reset(): void {
    this.category = 'homes';
    this.lastKind = {};
    this.lastCrop = 'wheat';
    this.palettePage = 0;
    this.palettePageScope = '';
    this.paletteSelectedKey = '';
    this.palettePagerKey = '';
    this.stressOn = false;
    this.lastCoins = 0;
  }

  closeSheet(): void {
    const wasWelcome = this.openSheetKind === 'welcome';
    this.sheetToken++;
    this.backupCode = '';
    this.pendingRestore = null;
    this.openSheetKind = null;
    this.sheet.hidden = true;
    if (wasWelcome) this.handlers.welcomeClosed?.();
  }

  private refreshStorageStatus(): void {
    const token = this.sheetToken;
    const apply = (value: boolean | null): void => {
      this.storagePersisted = value;
      if (this.sheetToken !== token || this.openSheetKind !== 'settings') return;
      const el = this.sheetCard.querySelector('[data-dyn="safety"]');
      if (el) setText(el, safetyLine(value, isStandalone()));
    };
    if (!navigator.storage?.persisted) {
      apply(null);
      return;
    }
    navigator.storage.persisted().then(apply, () => apply(null));
  }

  cloud?: Cloud;

  private cloudHtml(): string {
    const cloud = this.cloud!;
    const button = (act: string, label: string, style = 'plain') =>
      `<button class="btn ${style}" data-cloud="${act}"${cloud.busy ? ' disabled' : ''}>${label}</button>`;
    const note = cloud.status || (cloud.busy ? 'Signing in…' : 'Use the same Google account on each device to bring your village with you.');
    return '<h3>Cloud save</h3><p role="status">' + escapeHtml(note) + '</p>'
      + (cloud.connected
        ? button('choose', 'Pull or back up village', '')
          + (cloud.needsChoice ? '' : button('history', 'Restore an earlier save'))
          + '<div class="sheet-actions">' + button('signout', 'Sign out') + button('confirm', 'Delete cloud save', 'danger') + '</div>'
        : cloud.busy ? '' : '<div data-google hidden></div>');
  }

  private showGoogle(): void {
    const parent = this.sheetCard.querySelector<HTMLElement>('[data-google]');
    if (parent && !parent.hasChildNodes()) this.cloud?.showGoogle(parent);
  }

  refreshCloud(): void {
    if (this.sheetKind !== 'settings' || this.settingsTab !== 'Cloud') return;
    const section = this.sheetCard.querySelector<HTMLElement>('.cloud');
    if (section) setHtml(section, this.cloudHtml());
    else if (this.cloud) setHtml(this.sheetCard, this.settingsHtml());
    this.showGoogle();
    fitSheet(this.sheetCard);
  }

  cloudChoice(local: SaveData, remote?: SaveData): void {
    const option = (title: string, save: SaveData, act: string) => {
      const villagers = save.b.reduce((count, b) => count + Number(b[4]), 0);
      return `<div class="row"><span>${title}<small>Level ${Number(save.level)} &middot; ${number(save.coins)} coins &middot; ${villagers} villagers</small>`
        + `<small>Last played ${escapeHtml(formatSavedAt(save.savedAt))} · ${Number(save.speed ?? 1)}×</small></span>`
        + `<button class="btn" data-cloud="${act}">${act === 'local' ? 'Back up current' : 'Pull from account'}</button></div>`;
    };
    const note = remote ? 'The other village stays in your cloud history.' : 'No village is saved to this account yet.';
    this.openSheet('<h2>Choose a village</h2><p>' + note + ' Your choice turns on automatic cloud saves.</p>'
      + option('This device', local, 'local') + (remote ? option('Google account', remote, 'restore') : '')
      + '<div class="sheet-actions"><button class="btn plain" data-act="close">Decide later</button></div>', 'cloud');
  }

  cloudHistory(rows: Earlier[]): void {
    this.openSheet('<h2>Restore an earlier save</h2>'
      + (rows.length ? '<p>Your current village will stay in your cloud history.</p>' : '<p>No earlier saves yet.</p>')
      + rows.map(row => `<div class="row"><span>Level ${Number(row.level)}<small>${escapeHtml(formatSavedAt(row.savedAt))}</small></span>`
        + `<button class="btn" data-cloud="restore" data-revision="${Number(row.revision)}">Restore</button></div>`).join('')
      + '<div class="sheet-actions"><button class="btn plain" data-act="settings-back">Back</button></div>', 'cloud');
  }

  private settingsTab = 'Play';

  private settingsHtml(): string {
    const s = this.settings;
    const toggle = (key: keyof Settings, title: string, note: string): string =>
      `<div class="row"><span>${title}<small>${note}</small></span><button class="switch${s[key] ? ' on' : ''}" data-act="toggle" data-key="${key}" aria-label="${title}"></button></div>`;
    const speed = this.state?.speed ?? 1;
    const sharp: [Sharpness, string][] = [['full', 'Full'], ['balanced', 'Balanced'], ['saver', 'Saver']];
    const tabs = ['Play', 'Village', ...(this.cloud ? ['Cloud'] : []), 'More'];
    const head = '<button class="close" data-act="close" aria-label="Close">✕</button><h2>Settings</h2>'
      + '<div class="settings-tabs">' + tabs.map(tab => `<button data-settings="${tab}" aria-pressed="${tab === this.settingsTab}">${tab}</button>`).join('') + '</div>';
    if (this.settingsTab === 'Cloud' && this.cloud) return head + '<section class="cloud">' + this.cloudHtml() + '</section>';
    if (this.settingsTab === 'Play') return head + '<div class="play-options">'
      + `<label class="row"><span>Game speed<small>Saved with your village, including time away</small></span>`
      + `<select class="btn plain small" data-role="speed" aria-label="Game speed">${Array.from({ length: MAX_SPEED }, (_, i) =>
        `<option value="${i + 1}"${speed === i + 1 ? ' selected' : ''}>${i + 1}×</option>`).join('')}</select></label>`
      + toggle('sound', 'Sound', 'Follows the iPhone silent switch')
      + toggle('shadows', 'Shadows', 'Turn off if the game feels slow')
      + toggle('weatherFx', 'Weather effects', 'Rain, leaves, fireflies and birds. Turn off to save battery')
      + toggle('followClock', 'Follow my clock', speed > 1 ? 'Paused above 1× speed' : 'Day and night follow the time on this phone')
      + toggle('roofColors', 'Colour-coded roofs', 'A roof\'s colour shows what the building is for. Reloads the game')
      + `<div class="row"><span>Sharpness<small>Lower saves battery</small></span><div class="segments">${sharp.map(([value, label]) =>
        `<button data-act="sharp" data-value="${value}" class="${s.sharpness === value ? 'active' : ''}">${label}</button>`).join('')}</div></div>`
      + '</div>';
    if (this.settingsTab === 'More') return head
      + toggle('perf', 'Frame-rate meter', 'Shows frames per second on screen')
      + `<div class="row"><span>Crowd test<small>Adds 500 wandering villagers to test speed</small></span><button class="switch${this.stressOn ? ' on' : ''}" data-act="stress" aria-label="Crowd test"></button></div>`
      + `<div class="row"><span>Frame-rate test page<small>Measures what this phone really gives a web game</small></span><a class="link" href="${this.baseUrl}probe.html">Open</a></div>`;
    return head + '<div class="village-actions">'
      + '<button class="btn plain" data-act="whatsnew">📖 What’s new</button>'
      + '<button class="btn plain" data-act="backup">📦 Back up village</button>'
      + '<button class="btn plain" data-act="restore">🏡 Restore from code</button>'
      + '<button class="btn danger" data-act="reset">Start over</button></div>'
      + `<div class="row safety-row"><span>Is my village safe?<small data-dyn="safety">${escapeHtml(safetyLine(this.storagePersisted, isStandalone()))}</small></span></div>`;
  }

  /** What changed in the latest updates. `fromSettings` adds a way back to Settings. */
  showWhatsNew(entries: ChangeEntry[], fromSettings = false): void {
    if (entries.length === 0) return;
    this.openSheet(
      `<button class="close" data-act="close" aria-label="Close">✕</button><h2>What's new</h2>`
      + `<div class="whatsnew">${entries.map((e) => `<h3>${escapeHtml(e.date)}</h3><ul>${e.items.map((i) => `<li>${escapeHtml(i)}</li>`).join('')}</ul>`).join('')}</div>`
      + `<div class="sheet-actions">${fromSettings ? '<button class="btn plain" data-act="settings-back">Back</button>' : ''}<button class="btn" data-act="close">Play</button></div>`,
      'other',
    );
  }

  showSettings(): void {
    if (this.sheet.hidden) this.settingsTab = 'Play';
    // A previously rendered Google button may carry an expired sign-in challenge.
    if (this.cloud && !this.cloud.connected) lastText.delete(this.sheetCard);
    this.openSheet(this.settingsHtml(), 'settings');
    this.showGoogle();
    this.refreshStorageStatus();
  }

  private showBackup(): void {
    this.backupCode = '';
    const canShare = typeof navigator.share === 'function';
    this.openSheet(
      `<button class="close" data-act="close" aria-label="Close">✕</button>`
      + `<h2>Back up village</h2>`
      + `<p>Copy this code and keep it in Notes or a message so you can bring your village back if you switch phones or clear browser data.</p>`
      + `<textarea class="code-box" data-role="backup-output" readonly spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off" aria-label="Backup code">Preparing backup…</textarea>`
      + `<p class="backup-note" data-dyn="backup-note" role="status"></p>`
      + `<div class="sheet-actions">`
      + `<button class="btn" data-act="backup-copy" disabled>Copy</button>`
      + (canShare ? `<button class="btn plain" data-act="backup-share" disabled>Share</button>` : '')
      + `<button class="btn plain" data-act="settings-back">Back</button>`
      + `</div>`,
      'other',
    );
    const token = this.sheetToken;
    this.handlers.backup().then((code) => {
      if (this.sheetToken !== token) return;
      this.backupCode = code;
      const box = this.sheetCard.querySelector<HTMLTextAreaElement>('[data-role="backup-output"]');
      if (box) box.value = code;
      for (const btn of this.sheetCard.querySelectorAll<HTMLButtonElement>('[data-act="backup-copy"], [data-act="backup-share"]')) {
        btn.disabled = false;
      }
    }, () => {
      if (this.sheetToken !== token) return;
      const note = this.sheetCard.querySelector('[data-dyn="backup-note"]');
      if (note) setText(note, 'Could not create a backup code.');
    });
  }

  private showRestore(initialValue = ''): void {
    this.openSheet(
      `<button class="close" data-act="close" aria-label="Close">✕</button>`
      + `<h2>Restore village</h2>`
      + `<p>Paste a Meadowmere backup code below to check what it contains before replacing your village.</p>`
      + `<textarea class="code-box" data-role="restore-input" placeholder="MEADOWMERE-1-…" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off" aria-label="Backup code"></textarea>`
      + `<div class="backup-error" data-dyn="restore-error" role="alert" hidden></div>`
      + `<div class="sheet-actions">`
      + `<button class="btn" data-act="restore-check">Check code</button>`
      + `<button class="btn plain" data-act="settings-back">Back</button>`
      + `</div>`,
      'other',
    );
    const box = this.sheetCard.querySelector<HTMLTextAreaElement>('[data-role="restore-input"]');
    if (box && initialValue) box.value = initialValue;
  }

  private showRestoreConfirm(state: GameState, summary: BackupSummary, rawCode: string): void {
    this.openSheet(
      `<button class="close" data-act="close" aria-label="Close">✕</button>`
      + `<h2>Restore this village?</h2>`
      + `<p>This backup contains:</p>`
      + `<div class="summary">`
      + `<div>⭐ Level ${summary.level}</div>`
      + `<div>👥 ${summary.population} villager${summary.population === 1 ? '' : 's'}</div>`
      + `<div>🪙 ${number(summary.coins)} coins</div>`
      + `<div>🕒 Saved ${escapeHtml(formatSavedAt(summary.savedAt))}</div>`
      + `</div>`
      + `<p class="backup-warn">Your current village will be replaced. This cannot be undone.</p>`
      + `<div class="sheet-actions">`
      + `<button class="btn danger" data-act="restore-confirm">Replace my village</button>`
      + `<button class="btn plain" data-act="restore-edit">Back</button>`
      + `</div>`,
      'other',
    );
    this.pendingRestore = { state, summary, rawCode };
  }

  private happinessHtml(state: GameState): string {
    const average: Needs = { food: 0, water: 0, jobs: 0, market: 0, beauty: 0 };
    let homes = 0;
    for (const b of state.buildings) {
      if (!BUILDINGS[b.kind].housing) continue;
      homes++;
      for (const need of NEED_ORDER) average[need] += b.needs[need];
    }
    if (homes === 0) {
      return `<button class="close" data-act="close" aria-label="Close">✕</button><h2>Happiness</h2>`
        + `<p>No homes yet. Build a cottage and villagers will move in once it is a nice place to live.</p>`;
    }
    for (const need of NEED_ORDER) average[need] /= homes;
    const worst = worstNeed(average);
    const rows = NEED_ORDER.map((need) => `<span>${NEED_INFO[need].emoji} ${NEED_INFO[need].name}</span>`
      + `<div class="bar green"><i style="width:${Math.round(average[need] * 100)}%"></i></div>`
      + `<span class="state">${Math.round(average[need] * 100)}%</span>`).join('');
    return `<button class="close" data-act="close" aria-label="Close">✕</button>`
      + `<h2>${moodEmoji(state.happiness)} Happiness ${Math.round(state.happiness)}%</h2>`
      + `<p>How well your ${homes} home${homes === 1 ? ' is' : 's are'} looked after, on average.</p>`
      + `<div class="needs">${rows}</div>`
      + (worst ? `<p><b>Best next step:</b> ${NEED_INFO[worst].hint}</p>` : '<p>Everyone has what they need.</p>')
      + (weatherHappiness(state) > 0 ? `<p>☀️ The sunshine is lifting everyone's mood a little (+${SUNNY_HAPPINESS}).</p>` : '')
      + this.waterLines(state)
      + `<p>Villagers move into homes above ${MOVE_IN_HAPPINESS}% and start leaving below ${LEAVE_HAPPINESS}%. Happier villagers pay more in taxes; hungry ones pay none, and nobody moves into a hungry village.</p>`;
  }

  /** What life on the water is adding to the homes' mood right now, if anything. */
  private waterLines(state: GameState): string {
    const bonus = waterBonus(state);
    const lines: string[] = [];
    if (bonus.lanterns > 0) lines.push(`🏮 Lanterns float on the water tonight (+${bonus.lanterns} for every home).`);
    let swim = 0;
    let boat = 0;
    for (const b of state.buildings) {
      if (!BUILDINGS[b.kind].housing) continue;
      if (bonus.swim > 0 && bonus.homes.swim.has(b.id)) swim++;
      if (bonus.boat > 0 && bonus.homes.boat.has(b.id)) boat++;
    }
    if (swim > 0) lines.push(`🏊 A warm day for a swim off the jetty (+${bonus.swim} for ${swim} home${swim === 1 ? '' : 's'}).`);
    if (boat > 0) lines.push(`🚣 The boats are out (+${bonus.boat} for ${boat} home${boat === 1 ? '' : 's'}).`);
    return lines.map((l) => `<p>${l}</p>`).join('');
  }

  // ---- The fish book ----------------------------------------------------------------

  private fishBookHtml(state: GameState): string {
    const book = state.waterside.book;
    const rows = FISH_ORDER.map((kind) => {
      const def = FISH[kind];
      const n = book[kind] ?? 0;
      return n > 0
        ? `<div class="row fish-row"><span>${def.emoji} ${def.name}${def.rare ? ' <small class="rare">rare</small>' : ''} <b class="count">×${n}</b><small>${def.note}</small></span></div>`
        : `<div class="row fish-row unknown"><span>❔ ???<small>${def.note}</small></span></div>`;
    }).join('');
    return `<button class="close" data-act="close" aria-label="Close">✕</button>`
      + `<h2>📖 Fish book ${fishKindsCaught(state)}/${FISH_ORDER.length}</h2>`
      + `<p>Tap a fish swimming near a jetty, bridge, fishing dock or boathouse to catch it. Different fish bite in ponds and the river, by day and night, in sun and rain.</p>`
      + rows
      + `<div class="sheet-actions"><button class="btn plain" data-act="show-storehouse">📦 Storehouse</button></div>`;
  }

  private perksHtml(state: GameState): string {
    const milestones = ERAS.slice(1).map((era, i) => {
      const names = PERK_ORDER.filter(p => p !== 'cart' && PERKS[p].era === i + 1).map(p => PERKS[p].name);
      return `<div class="row perk-row${state.era > i ? ' owned' : ''}"><span>${era.emoji} ${era.name}<small>${names.join(' · ')}</small></span>`
        + (state.era > i ? '<span class="perk-owned">Active</span>' : '<span class="perk-lock">🔒</span>') + '</div>';
    }).join('');
    const cart = perkError(state, 'cart');
    return '<button class="close" data-act="close" aria-label="Close">✕</button><h2>⚙️ Automation</h2>'
      + '<p>Upgrade your Town Hall and villagers will take care of these jobs, even while you’re away.</p>'
      + milestones
      + `<div class="row"><span>🛒 Market cart<small>Optional at City. Sells new excess for ${Math.round(CART_PRICE * 100)}% of its price.</small></span>`
      + (cart === 'owned' ? '<span class="perk-owned">Owned</span>' : `<button class="btn small" data-act="perk-buy" data-perk="cart"${cart ? ' disabled' : ''}>${perkPrice('cart')}</button>`) + '</div>';
  }

  showPerks(): void {
    if (this.state) this.openSheet(this.perksHtml(this.state), 'perks');
  }

  showFishBook(): void {
    if (this.state) this.openSheet(this.fishBookHtml(this.state), 'fishbook');
  }

  showHappiness(): void {
    if (this.state) this.openSheet(this.happinessHtml(this.state), 'happiness');
  }

  // ---- Trading sheets -------------------------------------------------------------

  private selectedGood: GoodKind | null = null;

  private storehouseHtml(state: GameState): string {
    const capacity = state.goodsCapacity;
    const slots = STORE_GOODS.map((g, i) => {
      const count = state.goods[g.kind];
      const material = i < MATERIALS.length;
      const label = material ? `${g.name}<br>${count}/${capacity}` : compact(count);
      return `<button data-act="inspect" data-good="${g.kind}" aria-label="${g.name} ${count} of ${capacity}" aria-pressed="${this.selectedGood === g.kind}"`
        + ` class="slot${material ? ' material' : ''}${count === 0 ? ' empty' : count >= capacity ? ' full' : ''}">${g.emoji}<b>${label}</b></button>`;
    }).join('');
    const g = this.selectedGood && GOOD_INFO[this.selectedGood];
    const n = g ? state.goods[g.kind] : 0;
    const details = g ? `<strong>${g.emoji} ${g.name} · ${n}/${capacity}</strong>` + (n
      ? `<button class="btn small plain" data-act="sell" data-good="${g.kind}" data-count="1">Sell 1 · 🪙 ${g.price}</button>`
        + `<button class="btn small" data-act="sell" data-good="${g.kind}" data-count="${n}">Sell all · 🪙 ${number(n * g.price)}</button>`
      : '<small>None in store</small>')
      : `<span>Tap an item to sell. Workers leave ${autoRoom(state)} spaces per item for you.</span>`;
    return '<button class="close" data-act="close" aria-label="Close">✕</button>'
      + `<h2>📦 Storehouse <small>${capacity} per item</small></h2>`
      + `<div class="stock">${slots}</div><div class="sale">${details}</div>`
      + `<div class="sheet-actions"><button class="btn plain" data-act="show-orders">📋 Order board</button>`
      + `<button class="btn plain" data-act="show-fishbook">📖 Fish book ${fishKindsCaught(state)}/${FISH_ORDER.length}</button>`
      + (merchantHere(state) ? `<button class="btn plain" data-act="show-merchant">🧳 Merchant</button>` : '')
      + `</div>`;
  }

  showStorehouse(): void {
    this.selectedGood = null;
    this.boardCalm = performance.now() + 400;
    if (this.state) this.openSheet(this.storehouseHtml(this.state), 'storehouse');
  }

  /** One wanted good with how many the player has, marked when there are enough. */
  private wantHtml(state: GameState, item: GoodCount): string {
    const have = state.goods[item.good];
    const g = GOOD_INFO[item.good];
    return `<span class="want${have >= item.count ? ' ok' : ''}">${g.emoji} ${item.count} <small>${g.name.toLowerCase()} · have ${have}</small></span>`;
  }

  private upgradesHtml(state: GameState): string {
    const ready = this.readyUpgrades;
    let html = '<button class="close" data-act="close" aria-label="Close">✕</button>';
    if (ready.length) {
      html += `<h2>Ready to upgrade · ${ready.length}</h2>`;
      for (const b of ready) {
        const def = BUILDINGS[b.kind];
        const next = BUILDINGS[def.upgradeTo!];
        const costs = materialCost(next).map(m => ` · ${m.count} ${GOOD_INFO[m.good].name.toLowerCase()}`).join('');
        html += `<div class="row"><span>${def.name} → ${next.name}<small>${upgradePrice(b.kind)} coins${costs} · Tile ${b.x}, ${b.y}</small></span>`
          + `<button class="btn" data-act="view-upgrade" data-id="${b.id}">View</button></div>`;
      }
    }
    const next = ERAS[state.era + 1];
    if (!ready.length) html += '<h2>Town Hall</h2>';
    if (next) {
      const missing = eraNeeds(state, state.era + 1).filter(n => !n.met);
      if (missing.length) {
        const buildings = missing.filter(n => n.building).map(n => n.text);
        html += `<h3>Next hall · ${BUILDINGS[next.hall].name}</h3>`
          + (buildings.length ? `<p>Build ${buildings.join(' and ')}.</p>` : '<p>All required buildings are in place.</p>')
          + '<ul class="era-needs">' + missing.filter(n => !n.building).map(n =>
            `<li><i>${n.emoji}</i><span>${n.text}</span><b>${eraFigure(n)}</b></li>`).join('') + '</ul>' + hallButton(state);
      }
    } else if (!ready.length) html += '<p>Your hall is at its highest level. No other upgrades are ready.</p>';
    return html;
  }

  private ordersHtml(state: GameState): string {
    const c = state.caravan;
    const caravan = caravanHere(state) && c.order
      ? `<div class="order caravan${canFill(state, c.order) ? ' ready' : ''}">`
        + `<div class="caravan-head">🐫 Caravan from the next town · leaves in <span data-dyn="caravan-left"></span></div>`
        + `<div class="wants">${c.order.items.map((item) => this.wantHtml(state, item)).join('')}</div>`
        + `<div class="order-foot"><span class="reward">+${number(c.order.coins)} 🪙 +${c.order.xp} ⭐</span>`
        + `<button class="btn" data-act="fill" data-order="${c.order.id}"${canFill(state, c.order) ? '' : ' disabled'}>Fill</button></div></div>`
      : '';
    const cards = caravan + state.orders.map((slot, i) => {
      const order = slot.order;
      if (!order) return `<div class="order empty">New order in <span data-dyn="slot-${i}"></span></div>`;
      const ready = canFill(state, order);
      return `<div class="order${ready ? ' ready' : ''}">`
        + `<div class="wants">${order.items.map((item) => this.wantHtml(state, item)).join('')}</div>`
        + `<div class="order-foot"><span class="reward">+${number(order.coins)} 🪙 +${order.xp} ⭐</span>`
        + `<button class="btn plain small" data-act="discard" data-order="${order.id}">Throw away</button>`
        + `<button class="btn" data-act="fill" data-order="${order.id}"${ready ? '' : ' disabled'}>Fill</button></div></div>`;
    }).join('');
    const merchant = merchantHere(state)
      ? `<button class="btn plain" data-act="show-merchant">🧳 The merchant is here</button>`
      : '';
    return `<button class="close" data-act="close" aria-label="Close">✕</button>`
      + `<h2>📋 Order board</h2>`
      + hallButton(state)
      + `<div class="orders">${cards}</div>`
      + `<div class="sheet-actions"><button class="btn plain" data-act="show-storehouse">📦 Storehouse</button>${merchant}</div>`;
  }

  private refreshOrders(state: GameState): void {
    setHtml(this.sheetCard, this.ordersHtml(state));
    // Countdowns tick in place, so the buttons are not replaced every second.
    const left = this.sheetCard.querySelector('[data-dyn="caravan-left"]');
    if (left) setText(left, formatTime(state.caravan.leavesAt - state.time));
    state.orders.forEach((slot, i) => {
      const el = this.sheetCard.querySelector(`[data-dyn="slot-${i}"]`);
      if (el && !slot.order) setText(el, formatTime(slot.readyAt - state.time));
    });
  }

  showOrders(): void {
    if (!this.state) return;
    this.boardCalm = performance.now() + 400;
    this.openSheet('', 'orders');
    this.refreshOrders(this.state);
  }

  private merchantHtml(state: GameState): string {
    const close = `<button class="close" data-act="close" aria-label="Close">✕</button><h2>🧳 Travelling merchant</h2>`;
    if (!merchantHere(state)) {
      return `${close}<p>The merchant has moved on. He comes by every hour or two and parks his wagon beside the town hall.</p>`
        + `<div class="sheet-actions"><button class="btn" data-act="close">Back to the village</button></div>`;
    }
    const m = state.merchant;
    let buys: string;
    if (m.want && m.wantLeft > 0) {
      const g = GOOD_INFO[m.want];
      const have = state.goods[m.want];
      const most = Math.min(have, m.wantLeft);
      buys = `<p>He pays <b>🪙 ${m.wantPrice}</b> for each ${g.emoji} ${g.one.toLowerCase()} (the storehouse pays ${g.price}), up to ${m.wantLeft} more. You have ${have}.</p>`
        + `<div class="sheet-actions"><button class="btn plain" data-act="merchant-sell" data-count="1"${have > 0 ? '' : ' disabled'}>Sell 1</button>`
        + `<button class="btn" data-act="merchant-sell" data-count="${most}"${most > 0 ? '' : ' disabled'}>Sell ${most} · 🪙 ${number(most * m.wantPrice)}</button></div>`;
    } else {
      buys = '<p>He has bought all he wanted this time.</p>';
    }
    const offer = merchantOffer(state);
    let sells: string;
    if (offer) {
      const error = buyError(state, offer.orderId);
      const note = error === 'coins' ? 'Not enough coins.' : error === 'space' ? 'No room in the storehouse.' : '';
      sells = `<p>Everything still missing from one of your orders: <b>${goodsLine(offer.items)}</b> for 🪙 ${number(offer.price)}.${note ? ` ${note}` : ''}</p>`
        + `<div class="sheet-actions"><button class="btn" data-act="merchant-buy" data-order="${offer.orderId}"${error ? ' disabled' : ''}>Buy · 🪙 ${number(offer.price)}</button></div>`;
    } else {
      sells = m.sold
        ? '<p>He has sold you all he will this visit.</p>'
        : '<p>He sells what is missing from an order that is nearly complete. Gather most of one and come back.</p>';
    }
    return `${close}<p>Parked by the town hall for another <span data-dyn="merchant-left"></span>.</p>`
      + `<h3>He buys</h3>${buys}<h3>He sells</h3>${sells}`
      + `<div class="sheet-actions"><button class="btn plain" data-act="show-orders">📋 Order board</button></div>`;
  }

  private refreshMerchant(state: GameState): void {
    setHtml(this.sheetCard, this.merchantHtml(state));
    const left = this.sheetCard.querySelector('[data-dyn="merchant-left"]');
    if (left) setText(left, formatTime(state.merchant.leavesAt - state.time));
  }

  showMerchant(): void {
    if (!this.state) return;
    this.boardCalm = performance.now() + 400;
    this.openSheet('', 'merchant');
    this.refreshMerchant(this.state);
  }

  showWelcomeBack(summary: AwaySummary): void {
    const lines = welcomeBackLines(summary, this.state?.level);
    this.openSheet(`<h2>Welcome back</h2><p>While you were away (${formatTime(summary.seconds)} of game time):</p>`
      + `<div class="summary">${lines.map((l) => `<div>${l}</div>`).join('')}</div>`
      + `<div class="sheet-actions"><button class="btn" data-act="close">Back to the village</button></div>`, 'welcome');
  }

  private onSheetClick(e: Event): void {
    const el = e.target as Element;
    if (el === this.sheet) {
      this.closeSheet();
      return;
    }
    const turn = el.closest<HTMLElement>('[data-turn]');
    if (turn) {
      this.handlers.click();
      fitSheet(this.sheetCard, Number(this.sheetCard.dataset.page) + Number(turn.dataset.turn));
      return;
    }
    const tab = el.closest<HTMLElement>('[data-settings]');
    if (tab) {
      this.handlers.click();
      this.settingsTab = tab.dataset.settings!;
      this.openSheet(this.settingsHtml(), 'settings');
      this.showGoogle();
      this.refreshStorageStatus();
      return;
    }
    const cloudButton = el.closest<HTMLElement>('[data-cloud]');
    if (cloudButton && this.cloud) {
      this.handlers.click();
      const { cloud, revision } = cloudButton.dataset;
      if (cloud === 'confirm') {
        this.openSheet('<h2>Delete cloud save?</h2><p>This permanently deletes your cloud village and all earlier saves. The village on this phone stays here.</p>'
          + '<div class="sheet-actions"><button class="btn plain" data-act="settings-back">Cancel</button>'
          + '<button class="btn danger" data-cloud="delete">Delete cloud save</button></div>', 'cloud');
      } else {
        this.cloud.action(cloud!, revision ? Number(revision) : undefined);
      }
      return;
    }
    const target = el.closest<HTMLElement>('[data-act]');
    if (!target) return;
    this.handlers.click();
    switch (target.dataset.act) {
      case 'close':
        this.closeSheet();
        return;
      case 'perk-buy':
        this.handlers.buyPerk(target.dataset.perk as PerkKind);
        return;
      case 'toggle': {
        const key = target.dataset.key as 'sound' | 'perf' | 'shadows' | 'followClock' | 'weatherFx';
        this.settings[key] = !this.settings[key];
        break;
      }
      case 'sharp':
        this.settings.sharpness = target.dataset.value as Sharpness;
        break;
      case 'stress':
        this.stressOn = !this.stressOn;
        this.handlers.stress(this.stressOn);
        break;
      case 'settings-back':
        this.showSettings();
        return;
      case 'backup':
        this.showBackup();
        return;
      case 'whatsnew':
        this.showWhatsNew(CHANGELOG.slice(0, 5), true);
        return;
      case 'backup-copy': {
        const code = this.backupCode;
        const box = this.sheetCard.querySelector<HTMLTextAreaElement>('[data-role="backup-output"]');
        const note = this.sheetCard.querySelector('[data-dyn="backup-note"]');
        if (!code || !box) return;
        const selectFallback = (): void => {
          box.focus();
          box.select();
          box.setSelectionRange(0, box.value.length);
          if (note) setText(note, 'Code selected. Tap Copy to save it.');
        };
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(code).then(
            () => {
              if (note) setText(note, 'Copied to clipboard.');
            },
            selectFallback,
          );
        } else {
          selectFallback();
        }
        return;
      }
      case 'backup-share': {
        const code = this.backupCode;
        const note = this.sheetCard.querySelector('[data-dyn="backup-note"]');
        if (!code || typeof navigator.share !== 'function') return;
        navigator.share({ title: 'Meadowmere village backup', text: code }).catch((error: unknown) => {
          if ((error as { name?: string } | null)?.name === 'AbortError') return;
          if (note) setText(note, 'Could not share. Use Copy instead.');
        });
        return;
      }
      case 'restore':
        this.showRestore();
        return;
      case 'restore-edit':
        this.showRestore(this.pendingRestore?.rawCode ?? '');
        return;
      case 'restore-check': {
        const box = this.sheetCard.querySelector<HTMLTextAreaElement>('[data-role="restore-input"]');
        const errorEl = this.sheetCard.querySelector<HTMLElement>('[data-dyn="restore-error"]');
        if (!box) return;
        const raw = box.value;
        const token = this.sheetToken;
        const button = target as HTMLButtonElement;
        button.disabled = true;
        this.handlers.inspectBackup(raw).then((result) => {
          if (this.sheetToken !== token) return;
          button.disabled = false;
          if (!result.ok) {
            if (errorEl) {
              errorEl.hidden = false;
              setText(errorEl, result.message);
            }
            return;
          }
          this.showRestoreConfirm(result.state, result.summary, raw);
        }, () => {
          if (this.sheetToken !== token) return;
          button.disabled = false;
          if (errorEl) {
            errorEl.hidden = false;
            setText(errorEl, 'Could not read that backup code.');
          }
        });
        return;
      }
      case 'restore-confirm': {
        const pending = this.pendingRestore;
        if (!pending) return;
        this.closeSheet();
        this.handlers.restore(pending.state);
        return;
      }
      case 'reset':
        this.openSheet(`<h2>Erase this village?</h2><p>Every building, villager and coin will be gone. This cannot be undone.</p>`
          + `<div class="sheet-actions"><button class="btn danger" data-act="reset-confirm">Yes, erase it</button>`
          + `<button class="btn plain" data-act="close">Keep my village</button></div>`, 'other');
        return;
      case 'reset-confirm':
        this.closeSheet();
        this.handlers.reset();
        return;
      case 'inspect':
        this.selectedGood = target.dataset.good as GoodKind;
        if (this.state) setHtml(this.sheetCard, this.storehouseHtml(this.state));
        return;
      case 'sell':
        if (performance.now() < this.boardCalm) return;
        this.handlers.sell(target.dataset.good as GoodKind, Number(target.dataset.count));
        if (this.state) this.update(this.state);
        return;
      case 'fill':
      case 'discard': {
        // The board closes up under the finger once an order goes; a quick second
        // tap must not land on the next order's button.
        const now = performance.now();
        if (now < this.boardCalm) return;
        this.boardCalm = now + 400;
        const id = Number(target.dataset.order);
        if (target.dataset.act === 'fill') this.handlers.fill(id);
        else this.handlers.discard(id);
        if (this.state) this.update(this.state);
        return;
      }
      case 'merchant-sell':
        if (performance.now() < this.boardCalm) return;
        this.handlers.sellToMerchant(Number(target.dataset.count));
        if (this.state) this.update(this.state);
        return;
      case 'merchant-buy':
        if (performance.now() < this.boardCalm) return;
        this.handlers.buyFromMerchant(Number(target.dataset.order));
        if (this.state) this.update(this.state);
        return;
      case 'show-orders':
        this.showOrders();
        return;
      case 'show-merchant':
        this.showMerchant();
        return;
      case 'show-fishbook':
        this.showFishBook();
        return;
      case 'show-storehouse':
        this.showStorehouse();
        return;
      case 'view-upgrade': {
        const b = this.state?.byId.get(Number(target.dataset.id));
        // If supplies changed during the press, the details show what is missing.
        if (b) {
          this.closeSheet();
          this.handlers.select(b);
        }
        return;
      }
      case 'show-perks':
        this.showPerks();
        return;
      case 'show-hall': {
        // The hall itself: what it gives, and its next improvement.
        const hall = this.state ? townHall(this.state) : undefined;
        this.closeSheet();
        if (hall) this.handlers.select(hall);
        return;
      }
    }
    this.perf.hidden = !this.settings.perf;
    this.handlers.settings(this.settings);
    setHtml(this.sheetCard, this.settingsHtml());
    this.showGoogle();
  }

  /** Shows a button offering to switch to a freshly downloaded version. */
  offerUpdate(accept: () => void): void {
    if (document.getElementById('update')) return;
    const button = document.createElement('button');
    button.id = 'update';
    setText(button, '✨ New version ready. Tap to update');
    button.addEventListener('click', () => {
      button.textContent = 'Updating…';
      accept();
    }, { once: true });
    $('#progress').append(button);
  }

  /** Fades out the loading screen. */
  loaded(): void {
    const loading = document.getElementById('loading');
    if (!loading) return;
    loading.classList.add('done');
    setTimeout(() => loading.remove(), 400);
  }
}
