// The interface over the village: it owns the top bar and tools (topbar.ts), the
// Build and Plant strips (build.ts) and the strip that shows one thing at a time
// (panel.ts) with its views, and holds the bubble, the messages and the sheets
// not yet moved to the strip.

import type { Cloud, Earlier } from '../cloud/sync';
import { withIcons } from '../icons';
import {
  BUILDINGS, CART_PRICE, ERAS, FISH, FISH_ORDER, GOODS, GOOD_INFO, MATERIALS, NEED_INFO, PERKS, PERK_ORDER, isKind,
  type BuildingKind, type CropKind, type GoodKind, type NeedKind, type PerkKind, type Season,
} from '../sim/defs';
import { autoRoom, perkError, perkOn } from '../sim/perks';
import type { BackupResult, SaveData } from '../sim/save';
import { seasonArrival } from '../sim/seasons';
import { townHall, upgradeError, type Building, type GameState, type GoodCount, type Order } from '../sim/state';
import { buyError, canFill, caravanHere, merchantHere, merchantOffer } from '../sim/trade';
import { fishKindsCaught } from '../sim/water';
import { seasonAt, timeOfDay } from '../sim/weather';
import { BuildStrip, pictureOf } from './build';
import type { ChangeEntry } from './changelog';
import { ConfirmView } from './confirm';
import { DetailsView, type Subject } from './details';
import { $, clockText, compact, escapeHtml, forget, formatTime, number, setHtml, setText, toggle } from './dom';
import { factsHtml } from './facts';
import { GoalsView } from './goals';
import { HallView } from './hall';
import { MoodView } from './mood';
import { fitSheet } from './pages';
import { Panel, type PanelView } from './panel';
import { orderSource, removalDetails } from './play';
import type { HallGroupId } from './progress';
import { RESOURCES, purse, type Resource } from './resources';
import { CloudView, NewsView, SettingsView, type Settings, type SettingsHost, type SettingsTab } from './settings';
import { SkyView } from './sky';
import { stage } from './stage';
import { stripBox } from './strip';
import { keepMapTapsOff, onSwipe } from './swipe';
import { TopBar } from './topbar';

export type Tool =
  | { type: 'none' }
  | { type: 'build'; kind: BuildingKind }
  | { type: 'seed'; crop: CropKind };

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
  /** Marks these buildings on the map as behind, or none. */
  mark(ids: readonly number[] | null): void;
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

/** A list of goods, e.g. "🌾 8 · 🥕 3". */
function goodsLine(items: readonly GoodCount[]): string {
  return items.map((i) => `${GOOD_INFO[i.good].emoji} ${i.count}`).join(' · ');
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

/** The sheets not yet moved to the strip. */
type SheetKind = 'storehouse' | 'orders' | 'merchant' | 'fishbook' | 'perks';

/** What a perk costs, in words: "🪙 1,500" or "🪙 2,500 · 🪨 20". */
function perkPrice(perk: PerkKind): string {
  const def = PERKS[perk];
  return `🪙 ${number(def.cost)}${def.stone ? ` · 🪨 ${def.stone}` : ''}`;
}

export class Hud {
  private top = new TopBar();
  private build: BuildStrip;
  private panel: Panel;
  private settingsHost: SettingsHost;
  /** The season last shown, to say so when a new one comes (null until the first frame of a village). */
  private shownSeason: Season | null = null;
  private seasonState: GameState | null = null;
  private upgradeKey = '';
  private readyUpgrades: Building[] = [];
  /** Of each group of the hall that is behind, the building shown last: the next tap shows the next one. */
  private shownBehind: Partial<Record<HallGroupId, number>> = {};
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
  private openSheetKind: SheetKind | null = null;
  /**
   * Until this time (performance.now) the trading sheets ignore their buttons:
   * just after one opens (the tap on the map that opened it must not also press
   * what now lies under the finger) and just after an order goes.
   */
  private boardCalm = 0;
  /** A map tap can open a sheet under the finger before WebKit sends its click. */
  private sheetPressed = false;
  private buttonPointer: number | null = null;

  constructor(private handlers: HudHandlers, settings: Settings, private baseUrl: string) {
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
      upgrades: () => this.showHall(),
      click: () => handlers.click(),
    }, baseUrl);
    this.panel = new Panel(() => handlers.select(null), () => handlers.click());
    this.settingsHost = {
      settings, baseUrl, stress: false,
      open: (view) => this.open(view),
      toast: (text, kind) => this.toast(text, kind),
      apply: () => {
        this.perf.hidden = !settings.perf;
        handlers.settings(settings);
      },
      speed: (value) => handlers.speed(value),
      setStress: (on) => {
        this.settingsHost.stress = on;
        handlers.stress(on);
      },
      backup: () => handlers.backup(),
      inspectBackup: (code) => handlers.inspectBackup(code),
      restore: (state) => handlers.restore(state),
      reset: () => handlers.reset(),
    };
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
      // While the player is new the goal says what to do, and a tap on it helps at once.
      if ((this.state?.level ?? 1) < 3) handlers.goal();
      else this.open(new GoalsView(baseUrl, () => {
        handlers.select(null);
        handlers.goal();
      }));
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
      this.open(new SkyView());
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
    }
    this.top.update(state, clockText(timeOfDay(state), state.localClock === null ? 10 : 1), this.readyUpgrades.length);
    this.build.update(state, this.readyUpgrades.length);
    this.panel.update(state);
    this.markOpen();
    // Rewritten only when a number changed, so the close button is not replaced under a finger.
    if (this.openSheetKind === 'storehouse') setHtml(this.sheetCard, this.storehouseHtml(state));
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

  /** An open strip takes the bottom of the screen, and the tools make room for it. */
  private markOpen(): void {
    toggle(this.ui, 'menu-open', !this.build.root.hidden || !this.panel.root.hidden);
  }

  // ---- The strip about one thing ------------------------------------------------

  /** Asks before a building goes: what is lost, and what comes back. */
  requestRemoval(b: Building): void {
    if (!this.state) return;
    const { action, loss, refund, question } = removalDetails(this.state, b);
    const { id, kind } = b;
    this.open(new ConfirmView({
      id: 'remove', picture: pictureOf(b.construction?.kind ?? kind, this.state.era, this.baseUrl), title: question, text: loss, yes: action,
      facts: refund ? factsHtml([{ icon: 'coins', text: `+${number(refund)}`, label: `You get ${number(refund)} coins back` }]) : '',
      then: () => {
        const now = this.state?.byId.get(id);
        // A site may have finished while the player was deciding.
        if (now?.kind === kind) this.handlers.remove(id);
      },
    }, () => this.handlers.select(null)));
  }

  /** Opens the strip on a building the player picked, or closes it. Only main.ts calls this: it knows what is picked. */
  select(building: Building | null): void {
    if (building) this.toasts.querySelectorAll('.toast.info').forEach((el) => el.remove());
    if (building && isKind(building.kind, 'townhall') && !building.construction) this.show(this.hallView(building));
    else this.show(building && this.detailsOf({ type: 'building', building }));
  }

  /** Opens the strip for a plot of wild land, or closes it. */
  selectPlot(plot: number | null): void {
    this.show(plot === null ? null : this.detailsOf({ type: 'plot', plot }));
  }

  /** Opens the strip on a resource: where it comes from, what uses it, and how fast. */
  showResource(resource: Resource): void {
    this.open(this.detailsOf({ type: 'resource', resource }));
  }

  /** Opens the town hall's strip, wherever the hall is. */
  showHall(): void {
    const hall = this.state && townHall(this.state);
    if (hall) this.handlers.select(hall);
  }

  /** Opens the strip on something that is not picked on the map, with the tools and whatever was open put away. */
  private open(view: PanelView | null): void {
    this.closeSheet();
    this.handlers.setTool({ type: 'none' });
    this.handlers.select(null);
    this.show(view);
  }

  private show(view: PanelView | null): void {
    if (view) this.closeSheet();
    this.panel.show(view);
    if (this.state) this.panel.update(this.state);
    this.markOpen();
  }

  private detailsOf(subject: Subject): DetailsView {
    return new DetailsView(subject, this.baseUrl, (act, button, s) => this.onDetails(act, button, s));
  }

  private hallView(hall: Building): HallView {
    return new HallView(hall, this.baseUrl, this.shownBehind, {
      show: (id) => {
        const b = this.state?.byId.get(id);
        if (b) this.handlers.show(b);
      },
      build: (kind) => this.handlers.setTool({ type: 'build', kind }),
      upgrade: (id, to) => this.handlers.upgrade(id, to),
      mark: (ids) => this.handlers.mark(ids),
      other: (act) => {
        switch (act) {
          case 'move': this.handlers.move(hall); break;
          case 'orders': this.handlers.select(null); this.showOrders(); break;
          case 'perks': this.handlers.select(null); this.showPerks(); break;
          case 'happiness': this.showHappiness(); break;
          case 'sky': this.open(new SkyView()); break;
        }
      },
    });
  }

  private onDetails(act: string, target: HTMLElement, subject: Subject): void {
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
      case 'upgrade': this.handlers.upgrade(b.id, target.dataset.to as BuildingKind); break;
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
      for (const el of [this.build.root, this.panel.root]) {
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

  /** What is open that is not something on the map: a sheet, or one of the strip's own views. */
  get sheetKind(): string | null {
    const view = this.panel.view?.id;
    return this.openSheetKind ?? (view && !['building', 'plot', 'hall'].includes(view) ? view : null);
  }

  private openSheet(html: string, kind: SheetKind): void {
    this.panel.show(null);
    this.markOpen();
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
    this.shownBehind = {};
    this.settingsHost.stress = false;
  }

  /** Closes a sheet, or a view of the strip that is about nothing on the map. */
  closeSheet(): void {
    if (this.sheetKind && !this.openSheetKind) {
      this.panel.show(null);
      this.markOpen();
    }
    this.openSheetKind = null;
    this.sheet.hidden = true;
  }

  // ---- Settings and the cloud ------------------------------------------------------

  get cloud(): Cloud | undefined {
    return this.settingsHost.cloud;
  }

  set cloud(cloud: Cloud | undefined) {
    this.settingsHost.cloud = cloud;
  }

  showSettings(tab: SettingsTab = 'play'): void {
    this.open(new SettingsView(this.settingsHost, tab));
  }

  /** The cloud has something new to say: an open Settings strip shows it. */
  refreshCloud(): void {
    if (this.panel.view?.id === 'settings' && this.state) this.panel.update(this.state);
  }

  cloudChoice(local: SaveData, remote?: SaveData): void {
    this.open(new CloudView(this.settingsHost, { local, remote }));
  }

  cloudHistory(earlier: Earlier[]): void {
    this.open(new CloudView(this.settingsHost, { earlier }));
  }

  /** What changed in the latest updates, shown after one. */
  showWhatsNew(entries: ChangeEntry[]): void {
    if (entries.length) this.open(new NewsView(entries));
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
    this.open(new MoodView((home) => this.handlers.show(home)));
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
      case 'show-perks':
        this.showPerks();
        return;
      case 'show-hall':
        this.closeSheet();
        this.showHall();
        return;
    }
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
