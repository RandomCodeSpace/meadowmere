// The interface over the village: it owns the top bar and tools (topbar.ts), the
// Build and Plant strips (build.ts) and the strip that shows one thing at a time
// (panel.ts) with its views, and holds the bubble, the messages and the sheets
// not yet moved to the strip.

import type { Cloud, Earlier } from '../cloud/sync';
import { withIcons } from '../icons';
import {
  BUILDINGS, ERAS, FISH, FISH_ORDER, NEED_INFO, isKind,
  type BuildingKind, type CropKind, type Group, type NeedKind, type Season, type Stored, type TechKind,
} from '../sim/defs';
import { resourceInfo } from '../sim/eras';
import { requestsOf } from '../sim/requests';
import type { BackupResult, SaveData } from '../sim/save';
import { LAST_TECH_AGE, researchLeft, researchLines, teachers, type TechView } from '../sim/research';
import { seasonArrival } from '../sim/seasons';
import { townHall, upgradeError, type Building, type GameState, type Order } from '../sim/state';
import { canFill, caravanHere, merchantHere, swapError } from '../sim/trade';
import { fishKindsCaught } from '../sim/water';
import { seasonAt, skyTime } from '../sim/weather';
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
import { RESOURCES, partsBack, purse, type Resource } from './resources';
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

export type BubbleAction = 'clear' | 'harvest' | 'collect' | 'open' | 'fill-canal' | 'wish';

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
  /** Lets a building collect itself, or not. */
  switchHands(id: number, on: boolean): void;
  /** Starts a research, or stops the one that runs. */
  research(tech: TechKind | null): void;
  /** Goes to a building, wherever it is, and opens its panel. */
  show(building: Building): void;
  /** Grants the wish with this id, or fills the caravan's order: only that one. */
  fill(id: number): void;
  /** Helps with a villager's wish: opens what it needs, or goes to them. */
  wish(id: number): void;
  /** Makes the travelling merchant's deal once. */
  swap(): void;
  /** Action button inside the anchored world bubble (Clear / Harvest / Collect). */
  bubbleAction(act: BubbleAction): void;
  /** Close button on the anchored world bubble. */
  bubbleClose(): void;
  /** Any interface press, for the click sound. */
  click(): void;
}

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
    + shortcut('show-research', 'Research', '🏫');
}

/** The sheets not yet moved to the strip. */
type SheetKind = 'orders' | 'merchant' | 'fishbook' | 'research';

/** What runs stands first in the list of research, then what can be started. */
const RESEARCH_ORDER = { running: 0, open: 1, closed: 2, known: 3 };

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
  private shownBehind: Partial<Record<Group, number>> = {};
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
      else this.open(new GoalsView(baseUrl, (id) => {
        const wish = /^wish-(\d+)$/.exec(id);
        if (wish) {
          handlers.wish(Number(wish[1]));
          return;
        }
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
      else if (act === 'clear' || act === 'harvest' || act === 'collect' || act === 'open' || act === 'fill-canal' || act === 'wish') handlers.bubbleAction(act);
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
    this.top.update(state, clockText(skyTime(state), state.localClock === null ? 10 : 1), this.readyUpgrades.length);
    this.build.update(state, this.readyUpgrades.length);
    this.panel.update(state);
    this.markOpen();
    // Rewritten only when a number changed, so the close button is not replaced under a finger.
    if (this.openSheetKind === 'fishbook') setHtml(this.sheetCard, this.fishBookHtml(state));
    else if (this.openSheetKind === 'research') this.refreshResearch(state);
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
      facts: factsHtml(partsBack(this.state, refund).map((p) => ({ icon: p.icon, text: `+${number(p.count)}`, label: `You get ${number(p.count)} ${p.name.toLowerCase()} back` }))),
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
          case 'remove': this.requestRemoval(hall); break;
          case 'orders': this.handlers.select(null); this.showOrders(); break;
          case 'research': this.handlers.select(null); this.showResearch(); break;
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
      case 'research':
        this.handlers.select(null);
        this.showResearch();
        break;
      case 'hands': this.handlers.switchHands(b.id, target.getAttribute('aria-pressed') !== 'true'); break;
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
      + `<div class="sheet-actions"><small>Tap fish near a jetty, bridge, fishing dock or boathouse.</small>${shortcut('show-orders', 'Wishes', '📋')}</div>`;
  }

  /**
   * What the school can teach, in words: what is being found out, then what can
   * be started or is still closed, age by age. A plain list until the school
   * has a strip of its own; everything in it comes from `researchLines`.
   */
  private researchHtml(state: GameState): string {
    const row = (v: TechView): string => {
      const { tech, status } = v;
      const material = resourceInfo(tech.cost.what, state.era).emoji;
      const words = `<span>${tech.emoji} ${tech.name}${tech.key ? ' ⭐' : ''}<small>${tech.short}</small></span>`;
      if (status === 'running') {
        return `<div class="row">${words}<span>${v.reason || '<b data-dyn="research-left"></b>'}</span>`
          + `<button class="btn plain" data-act="research-stop" aria-label="Stop researching ${tech.name}. All that was paid comes back">✕</button></div>`;
      }
      if (status === 'closed') return `<div class="row"><span>🔒 ${tech.name}<small>${v.reason}</small></span></div>`;
      const price = `🪙 ${number(tech.coins)} ${material} ${number(tech.cost.amount)}`;
      return `<div class="row">${words}<button class="btn primary" data-act="research" data-tech="${tech.kind}"${v.why ? ' disabled' : ''}`
        + ` aria-label="Research ${tech.name} for ${price}, ${formatTime(v.seconds)}${v.why ? `. ${v.reason}` : ''}">${price} · ${formatTime(v.seconds)}</button></div>`;
    };
    const rows: string[] = [];
    let learned = 0;
    for (let age = 1; age <= Math.min(LAST_TECH_AGE, state.era + 1); age++) {
      const views = researchLines(state, age).flatMap((line) => line.techs);
      learned += views.filter((v) => v.status === 'known').length;
      rows.push(...views.filter((v) => v.status !== 'known').sort((x, y) => RESEARCH_ORDER[x.status] - RESEARCH_ORDER[y.status]).map(row));
    }
    const { at, of } = teachers(state);
    return '<button class="close" data-act="close" aria-label="Close">✕</button><h2>🏫 Research</h2>'
      + `<p>${of ? `${at}/${of} teachers · ` : 'Build a school to begin. '}${learned} known${rows.length ? '. The town hall asks for those with a ⭐.' : '. Everything of this era is known.'}</p>${rows.join('')}`;
  }

  private refreshResearch(state: GameState): void {
    setHtml(this.sheetCard, this.researchHtml(state));
    const left = this.sheetCard.querySelector('[data-dyn="research-left"]');
    if (left) setText(left, formatTime(Math.ceil(researchLeft(state))));
  }

  showResearch(): void {
    if (!this.state) return;
    this.openSheet(this.researchHtml(this.state), 'research');
    this.refreshResearch(this.state);
  }

  showFishBook(): void {
    if (this.state) this.openSheet(this.fishBookHtml(this.state), 'fishbook');
  }

  showHappiness(): void {
    this.open(new MoodView((home) => this.handlers.show(home)));
  }

  // ---- Trading sheets -------------------------------------------------------------

  /** What a wish or the caravan asks for with how much there is, marked when it is enough; a tap shows where to get more. */
  private wantHtml(state: GameState, order: Pick<Order, 'want' | 'count'>): string {
    const have = Math.floor(state[order.want]);
    const r = resourceInfo(order.want, state.era);
    const label = `${r.name} · ${have} in store, ${order.count} needed`;
    const content = `${r.emoji}<span>${compact(have)}<small>/${order.count}</small></span>`;
    if (have >= order.count) return `<span class="want ok" role="img" aria-label="${label}">${content}</span>`;
    return `<button class="want" data-act="source" data-want="${order.want}" aria-label="${label}. Find source">${content}</button>`;
  }

  private ordersHtml(state: GameState): string {
    const card = (order: Order): string => {
      const ready = canFill(state, order);
      return `<div class="order caravan${ready ? ' ready' : ''}"><div>`
        + '<div class="caravan-head">🐫 Caravan from the next town · leaves in <span data-dyn="caravan-left"></span></div>'
        + `<div class="wants">${this.wantHtml(state, order)}</div></div>`
        + `<div class="reward"><span>🪙 +${number(order.coins)}</span><span>⭐ +${order.xp}</span></div>`
        + `<button class="btn plain shortcut" data-act="fill" data-order="${order.id}" aria-label="Fill" title="Fill"${ready ? '' : ' disabled'}>✅</button></div>`;
    };
    const caravan = caravanHere(state) && state.caravan.order ? card(state.caravan.order) : '';
    const wishes = requestsOf(state).map((r) => {
      const count = r.need > 1 ? ` <small>${r.have}/${r.need}</small>` : '';
      return `<div class="order${r.give ? ' ready' : ''}"><div><b>${r.emoji} ${escapeHtml(r.text)}</b>${r.what ? '' : count}`
        + (r.what ? `<div class="wants">${this.wantHtml(state, { want: r.what, count: r.need })}</div>` : '') + '</div>'
        + `<div class="reward"><span>🪙 +${number(r.coins)}</span><span>⭐ +${r.xp}</span></div>`
        + (r.give ? `<button class="btn plain shortcut" data-act="fill" data-order="${r.id}" aria-label="Give" title="Give">✅</button>`
          : `<button class="btn plain shortcut" data-act="wish" data-order="${r.id}" aria-label="Show me" title="Show me">🧭</button>`) + '</div>';
    }).join('');
    const cards = caravan + (wishes || '<div class="order empty">Nobody has a wish just now.</div>');
    const merchant = merchantHere(state) ? shortcut('show-merchant', 'Merchant', '🧳') : '';
    return `<button class="close" data-act="close" aria-label="Close">✕</button>`
      + `<h2>📋 Wishes</h2>`
      + `<div class="orders">${cards}</div>`
      + `<div class="sheet-actions">${hallButton(state)}${shortcut('show-fishbook', `Fish book ${fishKindsCaught(state)}/${FISH_ORDER.length}`, '🐟')}${merchant}</div>`;
  }

  private refreshOrders(state: GameState): void {
    setHtml(this.sheetCard, this.ordersHtml(state));
    // Countdowns tick in place, so the buttons are not replaced every second.
    const left = this.sheetCard.querySelector('[data-dyn="caravan-left"]');
    if (left) setText(left, formatTime(state.caravan.leavesAt - state.time));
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
    const { deal, dealsLeft } = state.merchant;
    const error = swapError(state);
    const name = (what: Stored): string => resourceInfo(what, state.era).name.toLowerCase();
    const row = !deal || error === 'gone' ? '<p>All deals done. He will be back another day.</p>'
      : `<span>${resourceInfo(deal.take, state.era).emoji} ${deal.takes} ${name(deal.take)} for ${resourceInfo(deal.give, state.era).emoji} ${deal.gives} ${name(deal.give)}`
        + `<small>${error === 'short' ? `You have ${number(Math.floor(state[deal.take]))} ${name(deal.take)}.` : error === 'room' ? `No room for ${name(deal.give)} in the store.` : `${dealsLeft} more like this`}</small></span>`
        + `<button class="btn small" data-act="merchant-swap"${error ? ' disabled' : ''}>Swap</button>`;
    return `${close} <small>⏱️ <span data-dyn="merchant-left"></span></small></h2>`
      + `<div class="row">${row}</div>`
      + `<div class="sheet-actions">${shortcut('show-orders', 'Wishes', '📋')}</div>`;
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
      case 'wish':
        this.closeSheet();
        this.handlers.wish(Number(target.dataset.order));
        return;
      case 'fill': {
        // The board closes up under the finger once a wish goes; a quick second
        // tap must not land on the next one's button.
        const now = performance.now();
        if (now < this.boardCalm) return;
        this.boardCalm = now + 400;
        const id = Number(target.dataset.order);
        this.handlers.fill(id);
        if (this.state) this.update(this.state);
        return;
      }
      case 'merchant-swap':
        if (performance.now() < this.boardCalm) return;
        this.handlers.swap();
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
      case 'source': {
        if (!this.state) return;
        const { building, tool, hint } = orderSource(this.state, target.dataset.want as Stored);
        this.closeSheet();
        if (building) this.handlers.select(building);
        else this.handlers.setTool(tool);
        this.toast(hint);
        return;
      }
      case 'show-research':
        this.showResearch();
        return;
      case 'research':
        this.handlers.research(target.dataset.tech as TechKind);
        if (this.state) this.update(this.state);
        return;
      case 'research-stop':
        this.handlers.research(null);
        if (this.state) this.update(this.state);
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
