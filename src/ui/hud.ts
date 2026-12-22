// The interface over the village: it owns the top bar and tools (topbar.ts), the
// Build and Plant strips (build.ts) and the strip about one thing (details.ts),
// and holds the bubble, the messages and the sheets not yet moved to a strip.

import type { Cloud, Earlier } from '../cloud/sync';
import { icon, withIcons } from '../icons';
import {
  BASE_KIND, BUILDINGS, CART_PRICE, CROPS, CROP_ORDER, ERAS, FISH, FISH_ORDER, GOODS, GOOD_INFO, LEAVE_HAPPINESS, MATERIALS, MAX_SPEED,
  MOVE_IN_HAPPINESS, NEED_INFO, NEED_ORDER, NEED_WEIGHTS, PERKS, PERK_ORDER, SUNNY_HAPPINESS, WEATHER,
  type BuildingKind, type CropKind, type GoodKind, type NeedKind, type PerkKind, type Season,
} from '../sim/defs';
import { eraNeeds, type EraNeed } from '../sim/eras';
import { autoRoom, perkError, perkOn } from '../sim/perks';
import { currentQuest } from '../sim/quests';
import type { BackupResult, BackupSummary, SaveData } from '../sim/save';
import { cropSeasonLine, seasonArrival } from '../sim/seasons';
import { weatherHappiness } from '../sim/sim';
import { townHall, upgradeError, upgradePrice, type Building, type GameState, type GoodCount, type Needs, type Order } from '../sim/state';
import { buyError, canFill, caravanHere, merchantHere, merchantOffer } from '../sim/trade';
import { fishKindsCaught, waterBonus } from '../sim/water';
import { seasonAt, sunUp, timeOfDay, weatherAt } from '../sim/weather';
import { BuildStrip, pictureOf } from './build';
import { CHANGELOG, type ChangeEntry } from './changelog';
import { DetailsStrip, type Subject } from './details';
import { $, compact, escapeHtml, forget, formatTime, number, setHtml, setText, toggle } from './dom';
import { fitSheet } from './pages';
import { farmEffects, orderSource, removalDetails, skyDetails } from './play';
import { RESOURCES, materialCost, purse, type Resource } from './resources';
import { stage } from './stage';
import { stripBox } from './strip';
import { keepMapTapsOff, onSwipe } from './swipe';
import { TopBar } from './topbar';

export type Tool =
  | { type: 'none' }
  | { type: 'build'; kind: BuildingKind }
  | { type: 'seed'; crop: CropKind };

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
  /** Starts editing the village with this building picked up. */
  move(building: Building): void;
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
  /** Opens or closes the village map. */
  map(): void;
  /** Goes to a building, wherever it is, and opens its panel. */
  show(building: Building): void;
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
  /** Any interface press, for the click sound. */
  click(): void;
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

/** A snapshot when the player taps the clock. Keep farm details off the forecast. */
function skyPanel(state: GameState): string {
  const { level, xp, remaining, season, day, of, now, wind, later, best } = skyDetails(state);
  const next = remaining === null ? 'Top level' : number(remaining) + ' XP to level ' + (level + 1);
  const time = clockText(timeOfDay(state), state.localClock === null ? 10 : 1);
  const ahead = later.map(({ weather, minutes }) =>
    '<div>' + weather.emoji + '<b>' + weather.name + '</b>In ' + minutes + ' min</div>').join('');
  const crops = best.map(c => '<span>' + c.emoji + ' ' + c.name + '</span>').join('');
  return '<button class="close" data-act="close" aria-label="Close">✕</button>'
    + `<h2>${season.emoji} ${season.name}, day ${day} of ${of}</h2>`
    + `<div class="sky-xp">⭐ Level ${level} · ${number(xp)} XP <small>${next}</small></div>`
    + `<div class="forecast"><div>${skyEmoji(state)}<b>${now.name}</b>${time} · ${windWord(wind)}</div>`
    + (ahead || '<div>No change ahead</div>') + '</div>'
    + `<div class="sky-crops"><b>In season</b>${crops}</div>`
    + '<button class="btn plain" data-act="farm-weather">Effects on the farm ›</button>';
}

/** A list of goods, e.g. "🌾 8 · 🥕 3". */
function goodsLine(items: readonly GoodCount[]): string {
  return items.map((i) => `${GOOD_INFO[i.good].emoji} ${i.count}`).join(' · ');
}

/** Buildings ready to improve, gathered by kind: each kind has the same upgrade at the same price. */
export function groupUpgrades(ready: readonly Building[]): Building[][] {
  const groups = new Map<BuildingKind, Building[]>();
  for (const b of ready) {
    const same = groups.get(b.kind);
    if (same) same.push(b);
    else groups.set(b.kind, [b]);
  }
  return [...groups.values()];
}

/** Of the buildings of `kind` ready to improve, the one after `shown` (the id shown last), going round. */
export function nextUpgrade(ready: readonly Building[], kind: BuildingKind, shown?: number): Building | undefined {
  const same = ready.filter((b) => b.kind === kind);
  return same[(same.findIndex((b) => b.id === shown) + 1) % (same.length || 1)];
}

const STORE_GOODS = [...MATERIALS.map(m => GOOD_INFO[m]), ...GOODS.filter(g => !MATERIALS.some(m => m === g.kind))];

const binIcon = '<svg viewBox="0 0 32 32" aria-hidden="true" fill="#e56247" stroke="#86372c" stroke-width="2" stroke-linejoin="round">'
  + '<path d="M6 10h20l-2 17q0 2-3 2H11q-3 0-3-2Z"/><path fill="#ff9372" d="M4 10V6h7l1-3h8l1 3h7v4Z"/>'
  + '<path stroke="#ffdbb2" stroke-linecap="round" d="M12 15l.6 9M16 15v9M20 15l-.6 9"/></svg>';

function shortcut(action: string, label: string, art: string): string {
  return `<button class="btn plain shortcut" data-act="${action}" aria-label="${label}" title="${label}">${art}</button>`;
}

/** The hall's shortcut marks an available upgrade. */
function hallButton(state: GameState): string {
  const hall = townHall(state);
  if (!hall) return '';
  const def = BUILDINGS[hall.kind];
  const ready = def.upgradeTo && upgradeError(state, hall) === null;
  return shortcut('show-hall', ready ? `Improve the ${def.name}` : def.name, ready ? '🏛️⬆️' : '🏛️')
    + shortcut('show-perks', 'Automation', '⚙️');
}

/** Keep the original indexes so changing quantities update in place under a player's finger. */
function missingNeeds(needs: EraNeed[]): string {
  const items = needs.map((need, i) => {
    if (need.met) return '';
    const label = need.building ? need.text : `<b data-dyn="era-have-${i}">${eraFigure(need)}</b>`;
    return `<li title="${need.text}">${need.emoji} ${label}</li>`;
  }).join('');
  return items ? `<ul class="era-needs">${items}</ul>` : '';
}

function eraFigure(need: EraNeed): string {
  return `${number(Math.floor(need.have))}/${number(need.need)}${need.kind === 'happiness' ? '%' : ''}`;
}

export type SheetKind = 'sky' | 'removal' | 'settings' | 'cloud' | 'happiness' | 'storehouse' | 'orders' | 'merchant' | 'fishbook' | 'upgrades' | 'perks' | 'other';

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

/** What a perk costs, in words: "🪙 1,500" or "🪙 2,500 · 🪨 20". */
function perkPrice(perk: PerkKind): string {
  const def = PERKS[perk];
  return `🪙 ${number(def.cost)}${def.stone ? ` · 🪨 ${def.stone}` : ''}`;
}

export class Hud {
  private top = new TopBar();
  private build: BuildStrip;
  private details: DetailsStrip;
  /** The season last shown, to say so when a new one comes (null until the first frame of a village). */
  private shownSeason: Season | null = null;
  private seasonState: GameState | null = null;
  private upgradeKey = '';
  private readyUpgrades: Building[] = [];
  /** Of several buildings with the same upgrade, the one shown last: the next tap shows the next one. */
  private shownUpgrade: Partial<Record<BuildingKind, number>> = {};
  private ui = $('#ui');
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
  private toolbar = $('#toolbar');
  private sheet = $('#sheet');
  private sheetCard = $('#sheet-card');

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
  /** A map tap can open a sheet under the finger before WebKit sends its click. */
  private sheetPressed = false;
  private buttonPointer: number | null = null;

  constructor(private handlers: HudHandlers, private settings: Settings, private baseUrl: string) {
    keepMapTapsOff(this.ui);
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

    this.build = new BuildStrip({
      setTool: (tool) => handlers.setTool(tool),
      select: (b) => handlers.select(b),
      toast: (text, kind) => this.toast(text, kind),
      upgrades: () => this.showUpgrades(),
      click: () => handlers.click(),
    }, baseUrl);
    this.details = new DetailsStrip({
      close: () => {
        handlers.click();
        handlers.select(null);
      },
      act: (act, button, subject) => this.onDetails(act, button, subject),
    }, baseUrl);
    this.toolbar.addEventListener('click', (e) => {
      const button = (e.target as Element).closest<HTMLElement>('[data-tool]');
      if (!button) return;
      handlers.click();
      if (button.dataset.tool === 'build') this.build.open();
      else handlers.setTool({ type: 'seed', crop: this.build.crop });
    });
    $('#btn-orders').addEventListener('click', () => {
      handlers.click();
      this.showOrders();
    });
    $('#btn-town').addEventListener('click', () => {
      handlers.click();
      handlers.map();
    });
    onSwipe(this.sheetCard, (by) => {
      const button = this.sheetCard.querySelector<HTMLButtonElement>(`.page-turn:not([hidden]) [data-turn="${by}"]`);
      button?.click();
    });
    for (const id of RESOURCES) {
      $(`#stat-${id}`).addEventListener('click', () => {
        handlers.click();
        this.showResource(id);
      });
    }
    $('#stat-pop').addEventListener('click', () => {
      handlers.click();
      this.showHappiness();
    });
    $('#quest').addEventListener('click', () => {
      handlers.click();
      handlers.goal();
      // The flag and the count say how far; a tap says what and what for.
      const goal = this.state && this.state.level >= 3 ? currentQuest(this.state) : null;
      if (goal) this.toast(`🎯 ${goal.quest.text} · +${goal.quest.reward} 🪙`);
    });
    this.bubble.addEventListener('click', (e) => {
      const target = (e.target as Element).closest<HTMLElement>('[data-bubble]');
      if (!target) return;
      handlers.click();
      const act = target.dataset.bubble;
      if (act === 'close') handlers.bubbleClose();
      else if (act === 'clear' || act === 'harvest' || act === 'collect' || act === 'open' || act === 'fill-canal') handlers.bubbleAction(act);
    });
    $('#stat-happy').addEventListener('click', () => {
      handlers.click();
      this.showHappiness();
    });
    $('#sky').addEventListener('click', () => {
      handlers.click();
      if (this.state) this.openSheet(skyPanel(this.state), 'sky');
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

  // ---- Per-frame-ish refresh ------------------------------------------------

  update(state: GameState): void {
    if (this.buttonPointer !== null && state === this.state) return;
    if (state !== this.state) this.upgradeKey = '';
    this.state = state;
    // A new season is news (not on the first frame of a village, loaded or new).
    const season = seasonAt(state);
    if (state !== this.seasonState) {
      this.seasonState = state;
      this.shownSeason = season;
    } else if (season !== this.shownSeason) {
      this.shownSeason = season;
      this.toast(seasonArrival(season), 'good');
    }
    const key = `${purse(state)}|${state.rev}|${state.level}|${state.era}|${state.population}|${Math.round(state.happiness)}`;
    if (key !== this.upgradeKey) {
      this.upgradeKey = key;
      this.readyUpgrades.length = 0;
      for (const b of state.buildings) {
        if (BUILDINGS[b.kind].upgradeTo && !upgradeError(state, b)) this.readyUpgrades.push(b);
      }
      if (this.openSheetKind === 'upgrades') setHtml(this.sheetCard, this.upgradesHtml(state));
    }
    this.top.update(state, clockText(timeOfDay(state), state.localClock === null ? 10 : 1), this.readyUpgrades.length);
    this.build.update(state, this.readyUpgrades.length);
    this.details.update(state);
    this.markOpen();
    // Rewritten only when a number changed, so the close button is not replaced under a finger.
    if (this.openSheetKind === 'happiness') setHtml(this.sheetCard, this.happinessHtml(state));
    else if (this.openSheetKind === 'storehouse') setHtml(this.sheetCard, this.storehouseHtml(state));
    else if (this.openSheetKind === 'fishbook') setHtml(this.sheetCard, this.fishBookHtml(state));
    else if (this.openSheetKind === 'perks') setHtml(this.sheetCard, this.perksHtml(state));
    else if (this.openSheetKind === 'orders') this.refreshOrders(state);
    else if (this.openSheetKind === 'merchant') this.refreshMerchant(state);
  }

  setPerf(text: string): void {
    setText(this.perf, text);
  }

  // ---- Tools and palette -----------------------------------------------------

  setTool(tool: Tool): void {
    this.build.setTool(tool);
    this.markOpen();
  }

  /** Upgrade cards use the same picture as their building in Build. */
  private buildingPicture(kind: BuildingKind): string {
    return pictureOf(kind, this.baseUrl);
  }

  /** An open strip takes the bottom of the screen, and the tools make room for it. */
  private markOpen(): void {
    toggle(this.ui, 'menu-open', !this.build.root.hidden || !this.details.root.hidden);
  }

  // ---- The strip about one thing ------------------------------------------------

  /** Keep the refund and final decision away from the original Clear button. */
  requestRemoval(b: Building): void {
    if (!this.state) return;
    const { action, loss, refund, question } = removalDetails(this.state, b);
    this.openSheet('<h2>' + question + '</h2>'
      + '<p>' + loss + (refund ? ' You get ' + number(refund) + ' 🪙 back.' : '') + '</p>'
      + '<div class="sheet-actions"><button class="btn" data-act="close">Keep</button>'
      + '<button class="btn danger" data-act="remove-confirm" disabled data-id="' + b.id + '" data-kind="' + b.kind + '">' + action + '</button></div>', 'removal');
    // A double tap on a bubble could land inside the sheet while it opens.
    const confirm = this.sheetCard.querySelector<HTMLButtonElement>('[data-act="remove-confirm"]')!;
    setTimeout(() => { confirm.disabled = false; }, 350);
  }

  select(building: Building | null): void {
    if (building) this.toasts.querySelectorAll('.toast.info').forEach((el) => el.remove());
    this.show(building && { type: 'building', building });
  }

  /** Opens the strip for a plot of wild land, or closes it. */
  selectPlot(plot: number | null): void {
    this.show(plot === null ? null : { type: 'plot', plot });
  }

  /** Opens the strip on a resource: where it comes from, what uses it, and how fast. */
  showResource(resource: Resource): void {
    this.handlers.setTool({ type: 'none' });
    this.handlers.select(null);
    this.show({ type: 'resource', resource });
  }

  private show(subject: Subject | null): void {
    this.details.show(subject);
    if (!this.state) return;
    this.details.update(this.state);
    this.markOpen();
  }

  private onDetails(act: string, target: HTMLElement, subject: Subject): void {
    if (act === 'close') return;
    this.handlers.click();
    if (subject.type === 'plot') {
      // The button names the plot and the price it shows, so a second tap on a
      // button that is already out of date cannot buy anything the player did not see.
      if (act === 'buy') this.handlers.buy(Number(target.dataset.plot), Number(target.dataset.price));
      return;
    }
    if (subject.type !== 'building') return;
    const b = subject.building;
    switch (act) {
      case 'need': {
        const need = NEED_INFO[target.dataset.need as NeedKind];
        this.toast(`${need.emoji} ${target.classList.contains('low') ? need.hint : `${need.name}: all they need`}`, 'info');
        break;
      }
      case 'harvest': this.handlers.harvest(b.id); break;
      case 'collect': this.handlers.collect(b.id); break;
      case 'plant': this.handlers.plant(b.id, target.dataset.crop as CropKind); break;
      case 'remove': this.requestRemoval(b); break;
      case 'move': this.handlers.move(b); break;
      case 'move': this.handlers.move(b); break;
      case 'upgrade': this.handlers.upgrade(b.id, target.dataset.to as BuildingKind); break;
      case 'orders':
        this.handlers.select(null);
        this.showOrders();
        break;
      case 'perks':
        this.handlers.select(null);
        this.showPerks();
        break;
      case 'perk-switch': {
        const perk = target.dataset.perk as PerkKind;
        this.handlers.switchPerk(b.id, perk, !perkOn(this.state!, b, perk));
        break;
      }
      case 'assign': this.handlers.assign(b.id, (target.dataset.crop || null) as CropKind | null); break;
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
    // The coin is an inline image, so a space alone can leave it on a line of its own.
    setHtml(el, escapeHtml(text).replace(/([+−]?[\d,]+) 🪙/g, '<span class="coin-amount">$1 🪙</span>'));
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
    if (titleEl) resized = setText(titleEl, data.title);
    for (let i = 0; i < data.lines.length; i++) {
      const el = this.bubble.querySelector(`[data-bline="${i}"]`);
      const text = data.lines[i]!;
      if (el && setText(el, text)) resized = true;
    }
    if (this.bubble.hidden || resized || this.bubbleW === 0) {
      this.bubble.hidden = false;
      const r = stage.rect(this.bubble.getBoundingClientRect());
      this.bubbleW = r.width;
      this.bubbleH = r.height;
      let floor = stage.height;
      for (const el of [this.build.root, this.details.root]) {
        const box = stripBox(el);
        if (box) floor = Math.min(floor, box.top);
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

  /** True while the strip on a resource is open. */
  get resourceOpen(): boolean {
    return this.details.resourceOpen;
  }

  private openSheet(html: string, kind: SheetKind): void {
    this.sheetToken++;
    this.pendingRestore = null;
    this.openSheetKind = kind;
    if (this.sheet.hidden) this.sheetPressed = false;
    this.sheet.hidden = false;
    this.sheetCard.dataset.page = '0';
    this.sheetCard.dataset.kind = kind;
    forget(this.sheetCard);
    setHtml(this.sheetCard, html);
  }

  /** Forgets what the player last picked. Call when a fresh village starts. */
  reset(): void {
    this.build.reset();
    this.shownUpgrade = {};
    this.stressOn = false;
  }

  closeSheet(): void {
    this.sheetToken++;
    this.backupCode = '';
    this.pendingRestore = null;
    this.openSheetKind = null;
    this.sheet.hidden = true;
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
      return `<div class="row"><span>${title}<small>⭐ ${Number(save.level)} · 🪙 ${number(save.coins)} · 👥 ${villagers}</small>`
        + `<small>🕒 ${escapeHtml(formatSavedAt(save.savedAt))} · ${Number(save.speed ?? 1)}×</small></span>`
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
      + rows.map(row => `<div class="row"><span>⭐ ${Number(row.level)} · ${escapeHtml(formatSavedAt(row.savedAt))}</span>`
        + `<button class="btn" data-cloud="restore" data-revision="${Number(row.revision)}">Restore</button></div>`).join('')
      + '<div class="sheet-actions"><button class="btn plain" data-act="settings-back">Back</button></div>', 'cloud');
  }

  private settingsTab = 'Play';
  private guideCrop: CropKind = 'wheat';

  private settingsHtml(): string {
    const s = this.settings;
    const toggle = (key: keyof Settings, title: string, note: string, icon = ''): string =>
      `<div class="row"><span>${icon} ${title}<small>${note}</small></span><button class="switch${s[key] ? ' on' : ''}" data-act="toggle" data-key="${key}" aria-label="${title}"></button></div>`;
    const speed = this.state?.speed ?? 1;
    const sharp: [Sharpness, string][] = [['full', 'Full'], ['balanced', 'Balanced'], ['saver', 'Saver']];
    const tabs = ['Play', 'Village', 'Guide', ...(this.cloud ? ['Cloud'] : []), 'More'];
    const head = '<button class="close" data-act="close" aria-label="Close">✕</button><h2>Settings</h2>'
      + '<div class="settings-tabs">' + tabs.map(tab => `<button data-settings="${tab}" aria-pressed="${tab === this.settingsTab}">${tab}</button>`).join('') + '</div>';
    if (this.settingsTab === 'Cloud' && this.cloud) return head + '<section class="cloud">' + this.cloudHtml() + '</section>';
    if (this.settingsTab === 'Guide' && this.state) {
      const c = CROPS[this.guideCrop];
      return head + '<div class="crop-guide">' + CROP_ORDER.map(crop =>
        `<button data-guide-crop="${crop}" aria-pressed="${crop === this.guideCrop}">${CROPS[crop].emoji} ${CROPS[crop].name}</button>`).join('') + '</div>'
        + `<div class="crop-notes"><b>${c.name}</b> · 🪙 ${c.cost} · ⏱️ ${formatTime(c.growTime)} · +${c.goods} ${c.emoji} (🪙 ${c.price} each) · +${c.food} 🍞<br>${cropSeasonLine(this.guideCrop, seasonAt(this.state))}</div>`
        + `<div class="icon-key"><span>${icon('hammer')} Build</span><span>${icon('seeds')} Plant</span><span>${icon('orders')} Orders</span><span>${icon('map')} Map</span>`
        + '<span>⚙️ Automation</span><span>📦 Storehouse</span>'
        + '<span>🐟 Fish book</span><span>🧳 Merchant</span><span>✋ Stop replanting</span><span>🔒 Unlock level</span>'
        + `<span>📈 In season</span><span>📉 Slow now</span><span>${binIcon} Throw away</span><span>✅ Fill order</span></div>`;
    }
    if (this.settingsTab === 'Play') return head + '<div class="play-options">'
      + `<label class="row"><span>⏩ Game speed<small>Saved with your village, including time away</small></span>`
      + `<select class="btn plain small" data-role="speed" aria-label="Game speed">${Array.from({ length: MAX_SPEED }, (_, i) =>
        `<option value="${i + 1}"${speed === i + 1 ? ' selected' : ''}>${i + 1}×</option>`).join('')}</select></label>`
      + toggle('sound', 'Sound', 'Follows the iPhone silent switch', '🎺')
      + toggle('shadows', 'Shadows', 'Turn off if the game feels slow', '🌙')
      + toggle('weatherFx', 'Weather effects', 'Rain, leaves, fireflies and birds. Turn off to save battery', '🌧️')
      + toggle('followClock', speed > 1 ? 'Clock paused > 1×' : 'Follow my clock', 'Day and night follow the time on this phone', '🕒')
      + toggle('roofColors', 'Roof colours (reload)', 'A roof\'s colour shows what the building is for', '🎨')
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
    if (this.cloud && !this.cloud.connected) forget(this.sheetCard);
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
      + `<div>⭐ Level ${summary.level} · 👥 ${summary.population} · 🪙 ${number(summary.coins)}</div>`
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
      + `<h2>${moodEmoji(state.happiness)} Happiness ${Math.round(state.happiness)}% <small>🏡 ${homes}</small></h2>`
      + `<div class="needs">${rows}</div>`
      + (worst ? `<p>${NEED_INFO[worst].emoji} ${NEED_INFO[worst].hint}</p>` : '<p>Everyone has what they need.</p>')
      + (weatherHappiness(state) > 0 ? `<p>☀️ Sunshine +${SUNNY_HAPPINESS}</p>` : '')
      + this.waterLines(state)
      + `<p>👥 Move in above ${MOVE_IN_HAPPINESS}% · Leave below ${LEAVE_HAPPINESS}%</p>`
      + '<p>🪙 Happy villagers pay more tax. Hunger stops taxes and arrivals.</p>';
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
    let rows = '';
    for (let i = 0; i < FISH_ORDER.length; i += 2) {
      rows += '<div class="fish-pair">';
      for (const kind of FISH_ORDER.slice(i, i + 2)) {
        const def = FISH[kind];
        const n = book[kind] ?? 0;
        const name = n ? `${def.name} <b class="count">×${n}</b>` : '???';
        rows += `<div class="fish-row${n ? '' : ' unknown'}">${n ? def.emoji : '❔'}`
          + `<span>${name}<small>${def.note}</small></span></div>`;
      }
      rows += '</div>';
    }
    return `<button class="close" data-act="close" aria-label="Close">✕</button>`
      + `<h2>📖 Fish book ${fishKindsCaught(state)}/${FISH_ORDER.length}</h2>`
      + rows
      + `<div class="sheet-actions"><small>Tap fish near a jetty, bridge, fishing dock or boathouse.</small>${shortcut('show-storehouse', 'Storehouse', '📦')}</div>`;
  }

  private perksHtml(state: GameState): string {
    const milestones = ERAS.slice(1).map((era, i) => {
      const names = PERK_ORDER.filter(p => p !== 'cart' && PERKS[p].era === i + 1).map(p => PERKS[p].name);
      return `<div class="row perk-row${state.era > i ? ' owned' : ''}"><span>${era.emoji} ${era.name}<small>${names.join(' · ')}</small></span>`
        + (state.era > i ? '<span class="perk-owned" title="Active">✅</span>' : '<span class="perk-lock">🔒</span>') + '</div>';
    }).join('');
    const cart = perkError(state, 'cart');
    return '<button class="close" data-act="close" aria-label="Close">✕</button><h2>⚙️ Automation</h2>'
      + '<p>Town Hall upgrades unlock jobs that run while you’re away.</p>'
      + `<div class="milestones">${milestones}</div>`
      + `<div class="row"><span>🛒 Market cart<small>Optional at City. Sells excess for ${Math.round(CART_PRICE * 100)}% of its price.</small></span>`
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
      + `<div class="sheet-actions">${shortcut('show-orders', 'Order board', '📋')}`
      + shortcut('show-fishbook', `Fish book ${fishKindsCaught(state)}/${FISH_ORDER.length}`, '🐟')
      + (merchantHere(state) ? shortcut('show-merchant', 'Merchant', '🧳') : '')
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
    const label = `${g.name} · ${have} in stock, ${item.count} needed`;
    const content = `${g.emoji}<span>${have}<small>/${item.count}</small></span>`;
    if (have >= item.count) return `<span class="want ok" role="img" aria-label="${label}">${content}</span>`;
    return `<button class="want" data-act="source" data-good="${item.good}" aria-label="${label}. Find source">${content}</button>`;
  }

  showUpgrades(): void {
    if (!this.state) return;
    this.handlers.setTool({ type: 'none' });
    this.openSheet(this.upgradesHtml(this.state), 'upgrades');
  }

  private upgradesHtml(state: GameState): string {
    const ready = this.readyUpgrades;
    let html = '<button class="close" data-act="close" aria-label="Close">✕</button>';
    if (ready.length) {
      html += `<h2>Ready to upgrade · ${ready.length}</h2>`;
      // One card for each kind of building, with how many there are; a tap goes to one of them on the map.
      const cards = groupUpgrades(ready);
      for (let i = 0; i < cards.length; i += 4) {
        html += '<div class="upgrade-row">';
        for (const same of cards.slice(i, i + 4)) {
          const b = same[0]!;
          const def = BUILDINGS[b.kind];
          const next = BUILDINGS[def.upgradeTo!];
          const costs = materialCost(next);
          const price = upgradePrice(b.kind);
          const costLabel = `${price} coins` + costs.map(m => `, ${m.count} ${GOOD_INFO[m.good].name}`).join('');
          const label = `${def.name} → ${next.name}${same.length > 1 ? ` · ${same.length} of them` : ''}`;
          html += `<button class="btn plain" data-act="view-upgrade" data-id="${b.id}" title="${label}" aria-label="${label} · ${costLabel}">`
            + `${this.buildingPicture(BASE_KIND[b.kind])}<span>${next.name}</span><small>🗺️${same.length > 1 ? ` ×${same.length}` : ''}</small>`
            + `<small class="price">🪙 ${price} ${goodsLine(costs)}</small></button>`;
        }
        html += '</div>';
      }
    }
    const next = ERAS[state.era + 1];
    if (!ready.length) html += '<h2>Town Hall</h2>';
    if (next) {
      const missing = missingNeeds(eraNeeds(state, state.era + 1));
      if (missing) {
        html += `<section><h3>Next hall · ${BUILDINGS[next.hall].name}</h3>${missing}</section>`
          + `<div class="sheet-actions">${hallButton(state)}</div>`;
      }
    } else if (!ready.length) html += '<p>Your hall is at its highest level. No other upgrades are ready.</p>';
    return html;
  }

  private ordersHtml(state: GameState): string {
    const card = (order: Order, caravan = false): string => {
      const ready = canFill(state, order);
      return `<div class="order${caravan ? ' caravan' : ''}${ready ? ' ready' : ''}"><div>`
        + (caravan ? '<div class="caravan-head">🐫 Caravan from the next town · leaves in <span data-dyn="caravan-left"></span></div>' : '')
        + `<div class="wants">${order.items.map((item) => this.wantHtml(state, item)).join('')}</div></div>`
        + `<div class="reward"><span>🪙 +${number(order.coins)}</span><span>⭐ +${order.xp}</span></div>`
        + (caravan ? '' : `<button class="btn plain shortcut" data-act="discard" data-order="${order.id}" aria-label="Throw away" title="Throw away">${binIcon}</button>`)
        + `<button class="btn plain shortcut" data-act="fill" data-order="${order.id}" aria-label="Fill" title="Fill"${ready ? '' : ' disabled'}>✅</button></div>`;
    };
    const caravan = caravanHere(state) && state.caravan.order ? card(state.caravan.order, true) : '';
    const cards = caravan + state.orders.map((slot, i) => slot.order ? card(slot.order)
      : `<div class="order empty">New order in <span data-dyn="slot-${i}"></span></div>`).join('');
    const merchant = merchantHere(state) ? shortcut('show-merchant', 'Merchant', '🧳') : '';
    return `<button class="close" data-act="close" aria-label="Close">✕</button>`
      + `<h2>📋 Order board</h2>`
      + `<div class="orders">${cards}</div>`
      + `<div class="sheet-actions">${hallButton(state)}${shortcut('show-storehouse', 'Storehouse', '📦')}${merchant}</div>`;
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
    const close = '<button class="close" data-act="close" aria-label="Close">✕</button><h2>🧳 Travelling merchant';
    if (!merchantHere(state)) {
      return `${close}</h2><p>The merchant has left. Look for his wagon by the Town Hall in an hour or two.</p>`;
    }
    const m = state.merchant;
    let buys: string;
    if (m.want && m.wantLeft > 0) {
      const g = GOOD_INFO[m.want];
      const have = state.goods[m.want];
      const most = Math.min(have, m.wantLeft);
      buys = `<span>${g.emoji} ${g.name} · 🪙 ${m.wantPrice} each<small>📦 ${have} in stock · Wants ${m.wantLeft}</small></span>`
        + `<button class="btn plain small" data-act="merchant-sell" data-count="1"${have ? '' : ' disabled'}>Sell 1</button>`
        + (most > 1 ? `<button class="btn small" data-act="merchant-sell" data-count="${most}">Sell ${most} · 🪙 ${number(most * m.wantPrice)}</button>` : '');
    } else {
      buys = '<p>All sales complete.</p>';
    }
    const offer = merchantOffer(state);
    let sells: string;
    if (offer) {
      const error = buyError(state, offer.orderId);
      const note = error === 'coins' ? 'Not enough coins.' : error === 'space' ? 'No room in the storehouse.' : '';
      sells = `<span>For your order · ${goodsLine(offer.items)}${note ? `<small>${note}</small>` : ''}</span>`
        + `<button class="btn small" data-act="merchant-buy" data-order="${offer.orderId}"${error ? ' disabled' : ''}>Buy · 🪙 ${number(offer.price)}</button>`;
    } else {
      sells = m.sold ? '<p>Sold out.</p>' : '<p>Nearly fill an order to buy the missing goods here.</p>';
    }
    return `${close} <small>⏱️ <span data-dyn="merchant-left"></span></small></h2>`
      + `<div class="row">${buys}</div><div class="row">${sells}</div>`
      + `<div class="sheet-actions">${shortcut('show-orders', 'Order board', '📋')}</div>`;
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
    const tab = el.closest<HTMLElement>('[data-settings], [data-guide-crop]');
    if (tab) {
      this.handlers.click();
      if (tab.dataset.guideCrop) this.guideCrop = tab.dataset.guideCrop as CropKind;
      else this.settingsTab = tab.dataset.settings!;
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
      case 'remove-confirm': {
        const b = this.state?.byId.get(Number(target.dataset.id));
        this.closeSheet();
        // A site may have finished while the player was deciding.
        if (b && b.kind === target.dataset.kind) this.handlers.remove(b.id);
        return;
      }
      case 'farm-weather': {
        if (!this.state) return;
        const lines = farmEffects(this.state);
        this.openSheet('<button class="close" data-act="close" aria-label="Close">✕</button><h2>On the farm</h2>'
          + lines.map(line => '<p>' + line + '</p>').join('')
          + '<button class="btn plain" data-act="forecast">‹ Forecast</button>', 'sky');
        return;
      }
      case 'forecast':
        if (this.state) this.openSheet(skyPanel(this.state), 'sky');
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
      case 'source': {
        if (!this.state) return;
        const { building, tool, hint } = orderSource(this.state, target.dataset.good as GoodKind);
        this.closeSheet();
        if (building) this.handlers.select(building);
        else this.handlers.setTool(tool);
        this.toast(hint);
        return;
      }
      case 'view-upgrade': {
        const b = this.state?.byId.get(Number(target.dataset.id));
        // If supplies changed during the press, the details show what is missing.
        if (b) {
          const next = nextUpgrade(this.readyUpgrades, b.kind, this.shownUpgrade[b.kind]) ?? b;
          this.shownUpgrade[b.kind] = next.id;
          this.closeSheet();
          this.handlers.show(next);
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
        if (hall) this.handlers.show(hall);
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
