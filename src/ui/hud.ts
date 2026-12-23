// The interface over the village: it owns the top bar and tools (topbar.ts), the
// Build and Plant strips (build.ts) and the strip that shows one thing at a time
// (panel.ts) with its views, and holds the messages and the label over what was
// tapped in the village.

import type { Cloud, Earlier } from '../cloud/sync';
import { emblem, icon } from '../icons';
import type { Verdict } from '../phone-check';
import {
  BUILDINGS, TECHS, ERAS, NEED_INFO, isKind, FESTIVALS, type BuildingKind, type CropKind, type NeedKind, type Season, type Stored,
  type TechKind, type FestivalKind,
} from '../sim/defs';
import type { BackupResult, SaveData } from '../sim/save';
import { bestSchool } from '../sim/research';
import { seasonArrival } from '../sim/seasons';
import type { SiteKind } from '../sim/sites';
import { canPutUp, givesOf, improvementCost, townHall, upgradeError, type Building, type GameState } from '../sim/state';
import { seasonAt, skyTime } from '../sim/weather';
import { BuildStrip, pictureOf } from './build';
import type { ChangeEntry } from './changelog';
import type { Subject } from './details';
import { $, clockText, escapeHtml, number, setHtml, setText, toggle } from './dom';
import { factsHtml } from './facts';
import type { HallTurn } from './hall';
import { labelHtml, type Label, type LabelAct } from './labels';
import { loadPanels, panelsNow, type Panels } from './lazy';
import type { StallHost, StallId } from './orders';
import { Panel, type PanelView } from './panel';
import { orderSource, removalDetails, roomHelp } from './play';
import { RESOURCES, partsBack, ruleName, shownAs, stuck, type Resource } from './resources';
import { QuietStart } from './quiet';
import type { Settings, SettingsHost, SettingsTab } from './settings-types';
import { stage, type StageRect } from './stage';
import { progressBox, stripBox } from './strip';
import { keepMapTapsOff } from './maptaps';
import { techIcon } from './techs';
import { TopBar } from './topbar';

export type Tool =
  | { type: 'none' }
  | { type: 'build'; kind: BuildingKind }
  | { type: 'seed'; crop: CropKind };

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
  /** Lends the builders at work on a building a hand. */
  lend(id: number): void;
  /** Improves every building like this one, one after another as it can be paid, or begins no more of them. */
  improveAll(kind: BuildingKind, on: boolean): void;
  /** Buy a plot of wild land at `price`, the price its button showed. */
  buy(plot: number, price: number): void;
  settings(settings: Settings): void;
  speed(value: number): void;
  /** Turns the 500-walker performance test on or off. */
  stress(on: boolean): void;
  phoneCheck(): void;
  /** Encodes the current village into a hand-carried backup code. */
  backup(): Promise<string>;
  /** Validates and decodes a pasted backup code without changing the village. */
  inspectBackup(code: string): Promise<BackupResult>;
  /** Replaces the current village with a previously decoded backup state. */
  restore(state: GameState): void;
  reset(): void;
  /** The goal banner was tapped: help with the current goal. */
  /** Shows the place the hand leads to, when it points at the goal's flag for that. */
  showStep(): boolean;
  goal(): void;
  /** Opens or closes the village map. */
  map(): void;
  /** Marks these buildings on the map as behind, or none. */
  mark(ids: readonly number[] | null): void;
  /** Lets a building collect itself, or not. */
  switchHands(id: number, on: boolean): void;
  /** True while the village turns into its next age before the player's eyes. */
  changingAge(): boolean;
  /** Goes to a landmark or a Great Work, with its strip open. */
  openSite(kind: SiteKind): void;
  /** Brings goods to a landmark or a Great Work, or takes the work in hand to choose its place. */
  bringTo(kind: SiteKind, what: Stored): void;
  placeWork(kind: SiteKind): void;
  /** Starts a research, or stops the one that runs. */
  research(tech: TechKind | null): void;
  /** Goes to a building, wherever it is, and opens its panel. */
  show(building: Building): void;
  /** Grants the wish with this id, or fills the caravan's order: only that one. */
  fill(id: number): void;
  /** Helps with a villager's wish: opens what it needs, or goes to them. */
  wish(id: number): void;
  /** Hands over what a ship asks for, or goes to the place it is about. */
  ship(id: number): void;
  /** Makes the travelling merchant's deal once. */
  swap(): void;
  /** The button of the label over something in the village. */
  bubbleAction(act: LabelAct): void;
  /** The player has read what is new. */
  newsRead(): void;
  /** Any interface press, for the click sound. */
  click(): void;
}

/** News, an answer to what was asked, or why something cannot be done. */
export type MessageKind = 'good' | 'bad' | 'info';

/** How long a message stands; menus.css fades it out at the end. */
const TOAST_MS = 3100;

export class Hud {
  private top = new TopBar();
  private build: BuildStrip;
  private panel: Panel;
  private settingsHost: SettingsHost;
  private stallHost: StallHost;
  /** The season last shown, to say so when a new one comes (null until the first frame of a village). */
  private shownSeason: Season | null = null;
  private seasonState: GameState | null = null;
  private upgradeKey = '';
  private upgradeCoins = -1;
  private nextUpgradeCoins = Infinity;
  private readyUpgradeCount = 0;
  /** Of each group of the hall that is behind, what was shown last: the next tap shows the next one. */
  private shownBehind: HallTurn = {};
  private ui = $('#ui');
  private perf = $('#perf');
  private toasts = $('#toasts');
  private floaters = $('#floaters');
  private bubble = $('#bubble');
  private bubbleHtml = '';
  private goalBox: StageRect | null = null;
  private bubbleRoof = 54;
  private bubbleW = 0;
  private bubbleH = 0;
  /** Top of the tools and menus along the bottom, measured with the bubble: it stays above them. */
  private bubbleFloor = 0;
  private bubblePosX = NaN;
  private bubblePosY = NaN;
  private toolbar = $('#toolbar');

  /** What a new village does not show yet. */
  readonly quiet = new QuietStart((text) => this.toast(text, 'good'));
  private state: GameState | null = null;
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
      settings, baseUrl, stress: false, tests: false,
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
      phoneCheck: () => handlers.phoneCheck(),
      backup: () => handlers.backup(),
      inspectBackup: (code) => handlers.inspectBackup(code),
      restore: (state) => handlers.restore(state),
      reset: () => handlers.reset(),
    };
    this.stallHost = {
      open: (id) => this.showStall(id),
      fill: (id) => handlers.fill(id),
      wish: (id) => handlers.wish(id),
      swap: () => handlers.swap(),
      ship: (id) => handlers.ship(id),
      festival: (kind) => this.putUp(kind),
      source: (what) => this.showSource(what),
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
    this.letter.addEventListener('click', () => {
      handlers.click();
      if (this.news.length) this.openLazy((p) => new p.NewsView(this.news), true);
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
      // The hand sent the player here, for a place that is out of sight.
      if (handlers.showStep()) return;
      // While the player is new the goal says what to do, and a tap on it helps at once.
      if ((this.state?.level ?? 1) < 3) handlers.goal();
      else this.openLazy((p) => new p.GoalsView(baseUrl, (id) => {
        if (id === 'festival') {
          this.showStall('festival');
          return;
        }
        const ship = /^ship-(\d+)$/.exec(id);
        if (ship) {
          this.showShips(Number(ship[1]));
          return;
        }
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
      handlers.bubbleAction(target.dataset.bubble as LabelAct);
    });
    $('#stat-happy').addEventListener('click', () => {
      handlers.click();
      this.showHappiness();
    });
    $('#sky').addEventListener('click', () => {
      handlers.click();
      this.openLazy((p) => new p.SkyView());
    });
    $('#btn-settings').addEventListener('click', () => {
      handlers.click();
      this.showSettings();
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
    const key = `${state.wood}|${state.stone}|${state.rev}|${state.level}|${state.era}|${state.population}|${Math.round(state.happiness)}|${state.known.size}`;
    if (key !== this.upgradeKey || state.coins < this.upgradeCoins || state.coins >= this.nextUpgradeCoins) {
      this.upgradeKey = key;
      this.upgradeCoins = state.coins;
      this.nextUpgradeCoins = Infinity;
      let count = 0;
      for (const b of state.buildings) {
        if (!BUILDINGS[b.kind].upgradeTo) continue;
        const err = upgradeError(state, b);
        if (!err) count++;
        else if (err === 'coins') {
          const price = improvementCost(state, b.kind).coins;
          if (price < this.nextUpgradeCoins) this.nextUpgradeCoins = price;
        }
      }
      this.readyUpgradeCount = count;
    }
    this.top.update(state, clockText(skyTime(state), state.localClock === null ? 10 : 1), this.readyUpgradeCount);
    this.build.update(state, this.readyUpgradeCount);
    this.panel.update(state);
    this.quiet.update(state);
    this.markOpen();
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
    const picture = pictureOf(b.construction?.kind ?? kind, this.state.era, this.baseUrl);
    const facts = factsHtml(partsBack(this.state, refund).map((p) => ({ icon: p.icon, text: `+${number(p.count)}`, label: `You get ${number(p.count)} ${p.name.toLowerCase()} back` })));
    this.openLazy((p) => new p.ConfirmView({
      id: 'remove', picture, title: question, text: loss, yes: action,
      facts,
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
    if (!building) this.show(null);
    else if (isKind(building.kind, 'townhall') && !building.construction) this.showLazy((p) => this.hallView(p, building));
    else if (isKind(building.kind, 'school') && !building.construction) this.showLazy((p) => this.schoolView(p, building));
    else this.showLazy((p) => this.detailsOf(p, { type: 'building', building }));
  }

  /** Opens the strip for a plot of wild land, or closes it. */
  selectPlot(plot: number | null): void {
    if (plot === null) this.show(null);
    else this.showLazy((p) => this.detailsOf(p, { type: 'plot', plot }));
  }

  /** Opens the strip on a resource: where it comes from, what uses it, and how fast. */
  showResource(resource: Resource): void {
    this.openLazy((p) => this.detailsOf(p, { type: 'resource', resource }));
  }

  /** Opens the strip on the part of the store that is full. False when nothing waits for room. */
  showStuck(): boolean {
    const full = this.state && RESOURCES.find((id) => stuck(this.state!, id));
    if (full) this.showResource(full);
    return !!full;
  }

  /** Opens the town hall's strip, wherever the hall is. */
  showHall(): void {
    const hall = this.state && townHall(this.state);
    if (hall) this.handlers.select(hall);
  }

  private panelSeq = 0;

  /** Opens the strip on something that is not picked on the map, with the tools and whatever was open put away. */
  private open(view: PanelView | null): void {
    this.handlers.setTool({ type: 'none' });
    this.handlers.select(null);
    this.show(view);
    // Read, from the letter or from Settings.
    if (view?.id === 'news' && this.news.length) {
      this.offerNews([]);
      this.handlers.newsRead();
    }
  }

  /** Opens a deferred panel view synchronously once the chunk is preloaded, else as soon as it arrives. */
  private openLazy(make: (p: Panels) => PanelView | null, isNews = false): void {
    this.handlers.setTool({ type: 'none' });
    this.handlers.select(null);
    const seq = ++this.panelSeq;
    const finish = (p: Panels): void => {
      if (this.panelSeq !== seq) return;
      const view = make(p);
      this.applyView(view);
      if ((isNews || view?.id === 'news') && this.news.length) {
        this.offerNews([]);
        this.handlers.newsRead();
      }
    };
    const loaded = panelsNow();
    if (loaded) finish(loaded);
    else void loadPanels(true).then((p) => { if (p) finish(p); });
  }

  private showLazy(make: (p: Panels) => PanelView | null): void {
    const seq = ++this.panelSeq;
    const finish = (p: Panels): void => {
      if (this.panelSeq !== seq) return;
      this.applyView(make(p));
    };
    const loaded = panelsNow();
    if (loaded) finish(loaded);
    else void loadPanels(true).then((p) => { if (p) finish(p); });
  }

  private show(view: PanelView | null): void {
    this.panelSeq++;
    this.applyView(view);
  }

  private applyView(view: PanelView | null): void {
    this.panel.show(view);
    if (this.state) this.panel.update(this.state);
    this.markOpen();
  }

  private detailsOf(p: Panels, subject: Subject): PanelView {
    return new p.DetailsView(subject, this.baseUrl, (act, button, s) => this.onDetails(act, button, s));
  }

  private hallView(p: Panels, hall: Building): PanelView {
    return new p.HallView(hall, this.baseUrl, this.shownBehind, {
      show: (id) => {
        const b = this.state?.byId.get(id);
        if (b) this.handlers.show(b);
      },
      build: (kind) => this.handlers.setTool({ type: 'build', kind }),
      upgrade: (id, to) => this.handlers.upgrade(id, to),
      mark: (ids) => this.handlers.mark(ids),
      other: (act) => {
        switch (act) {
          case 'lend': this.handlers.lend(hall.id); break;
          case 'move': this.handlers.move(hall); break;
          case 'remove': this.requestRemoval(hall); break;
          case 'orders': this.showOrders(); break;
          case 'research': this.showResearch(); break;
          case 'happiness': this.showHappiness(); break;
          case 'sky': this.openLazy((m) => new m.SkyView()); break;
        }
      },
    });
  }

  private schoolView(p: Panels, school: Building): PanelView {
    return new p.SchoolView(school, this.baseUrl, {
      research: (tech) => this.handlers.research(tech),
      stop: (tech) => this.openLazy((m) => new m.ConfirmView({
        id: 'research-stop', picture: techIcon(tech), title: `Stop studying ${TECHS[tech].name}?`, yes: 'Stop it',
        text: 'You lose the time, not the price.', then: () => this.handlers.research(null),
      }, () => this.handlers.select(school))),
      upgrade: (id, to) => this.handlers.upgrade(id, to),
      say: (text) => this.toast(text),
      other: (act) => {
        if (act === 'lend') this.handlers.lend(school.id);
        else if (act === 'move') this.handlers.move(school);
        else if (act === 'remove') this.requestRemoval(school);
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
    if (subject.type === 'resource') {
      if (act === 'make') {
        this.handlers.setTool({ type: 'build', kind: target.dataset.kind as BuildingKind });
        return;
      }
      const what = ruleName(subject.resource);
      if (what === 'coins') return;
      // The store is full: what uses some of it, or makes room (see roomHelp).
      const { improve, build, show, wish, ship, site } = roomHelp(this.state!, what);
      if (act === 'upgrade' && improve) this.handlers.upgrade(improve.id, target.dataset.to as BuildingKind);
      else if (act === 'make-room' && build) this.handlers.setTool({ type: 'build', kind: build });
      else if (act !== 'make-room') return;
      else if (wish) this.showOrders(wish);
      else if (ship) this.showShips(ship);
      else if (site) this.handlers.openSite(site);
      else if (show) this.handlers.show(show);
      return;
    }
    const b = subject.building;
    switch (act) {
      case 'need': {
        const need = NEED_INFO[target.dataset.need as NeedKind];
        this.toast(`${need.emoji} ${target.classList.contains('low') ? need.hint : `${need.name}: all they need`}`, 'info');
        break;
      }
      case 'harvest': this.handlers.harvest(b.id); break;
      case 'collect': this.handlers.collect(b.id); break;
      case 'room': this.showResource(shownAs(givesOf(b)!)); break;
      case 'plant': this.handlers.plant(b.id, target.dataset.crop as CropKind); break;
      case 'remove': this.requestRemoval(b); break;
      case 'move': this.handlers.move(b); break;
      case 'upgrade': this.handlers.upgrade(b.id, target.dataset.to as BuildingKind); break;
      case 'lend': this.handlers.lend(b.id); break;
      case 'improve-all': this.handlers.improveAll(b.kind, true); break;
      case 'improve-stop': this.handlers.improveAll(b.kind, false); break;
      case 'hands': this.handlers.switchHands(b.id, target.getAttribute('aria-pressed') !== 'true'); break;
      case 'assign': this.handlers.assign(b.id, (target.dataset.crop || null) as CropKind | null); break;
    }
  }

  // ---- Toasts and floating rewards ---------------------------------------------

  /**
   * While an age begins the numbers, buttons and signs step aside, and news waits: what is on the screen is the village,
   * and the name of the age or the one line of what it brings.
   */
  hush(on: boolean): void {
    this.ui.classList.toggle('hushed', on);
    this.held = on;
    if (on) this.later.unshift(...[...this.toasts.children].map((el) => (el as HTMLElement).dataset).filter((d) => d.text).map((d) => ({ text: d.text!, kind: d.kind as MessageKind, picture: d.picture ?? '' })));
    if (on) this.toasts.replaceChildren();
    else this.nextToast();
  }

  private held = false;

  /** One line across the lower part of the screen about what an age has brought; null takes it away. */
  ageLine(text: string | null): void {
    let line = this.ui.querySelector<HTMLElement>('#age-line');
    if (!line) {
      if (!text) return;
      line = document.createElement('p');
      line.id = 'age-line';
      line.className = 'cut';
      line.setAttribute('aria-live', 'polite');
      this.ui.append(line);
    }
    if (text) line.textContent = text;
    line.classList.toggle('show', text !== null);
  }

  /** An age is about to begin: its emblem is fetched while the light is on its way. */
  foretell(): void {
    new Image().src = `${this.baseUrl}icons/emblems.webp`;
  }

  /**
   * The emblem and the name of a new era under its hall, gone again after a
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
    banner.innerHTML = `${emblem(era + 1)}<b class="cut">${def.name}</b><small class="cut">${era + 1}/${ERAS.length}</small>`;
    banner.hidden = false;
    // Restart the animation when a second era comes before the first banner is gone.
    banner.classList.remove('show');
    void banner.offsetWidth;
    banner.classList.add('show');
  }

  /** Messages that wait their turn, each as long on the screen as any other. */
  private later: { text: string; kind: MessageKind; picture: string }[] = [];

  /**
   * A short message. News waits its turn, so that none is pushed away unread;
   * why something cannot be done comes at once, in place of the last such answer.
   * `picture` is markup, for one that `text` has no symbol for.
   */
  toast(text: string, kind: MessageKind = 'info', picture = ''): void {
    if (kind === 'bad') {
      this.toasts.querySelector('.bad')?.remove();
      this.showToast(text, kind, picture);
      return;
    }
    const known = [...this.toasts.children].some((el) => (el as HTMLElement).dataset.text === text) || this.later.some((m) => m.text === text);
    if (known) return;
    this.later.push({ text, kind, picture });
    this.nextToast();
  }

  /** The word about a new age: at once, and before all the news that came while the village changed. */
  announce(text: string): void {
    if (this.held) {
      // The screen is clear for the age itself: it is the first word when all is back.
      this.later.unshift({ text, kind: 'good', picture: '' });
      return;
    }
    this.showToast(text, 'good', '');
    this.nextToast();
  }

  /** Two at a time, and one over the map with its signs. None while the village changes: the word about its new age comes first. */
  private nextToast(): void {
    if (this.held || this.handlers.changingAge()) return;
    const most = this.ui.classList.contains('map-open') ? 1 : 2;
    while (this.later.length && this.toasts.children.length < most) {
      const { text, kind, picture } = this.later.shift()!;
      this.showToast(text, kind, picture);
    }
  }

  private showToast(text: string, kind: MessageKind, picture: string): void {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.dataset.text = text;
    el.dataset.kind = kind;
    if (picture) el.dataset.picture = picture;
    // The coin is an inline image, so a space alone can leave it on a line of its own.
    setHtml(el, picture + escapeHtml(text).replace(/([+−]?[\d,]+) 🪙/g, '<span class="coin-amount">$1 🪙</span>'));
    this.toasts.append(el);
    setTimeout(() => {
      el.remove();
      this.nextToast();
    }, TOAST_MS);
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

  // ---- The label over something in the village --------------------------------------

  /** Shows what was tapped (labels.ts), or nothing. */
  showBubble(label: Label | null): void {
    if (!label) {
      this.bubble.hidden = true;
      this.bubblePosX = this.bubblePosY = NaN;
      return;
    }
    // A button is not replaced under a finger.
    if (this.buttonPointer !== null && !this.bubble.hidden) return;
    const html = labelHtml(label);
    if (html === this.bubbleHtml && !this.bubble.hidden) return;
    this.bubbleHtml = html;
    this.bubble.dataset.kind = label.kind;
    this.bubble.innerHTML = html;
    this.bubble.hidden = false;
    const r = stage.rect(this.bubble.getBoundingClientRect());
    this.bubbleW = r.width;
    this.bubbleH = r.height;
    this.goalBox = progressBox();
    this.bubbleRoof = Math.round(stage.rect($('#top').getBoundingClientRect()).bottom) + 6;
    this.bubbleFloor = Math.min(...[this.build.root, this.panel.root].map((el) => stripBox(el)?.top ?? stage.height));
  }

  /** Where the label stands (CSS px inside `#stage`). */
  readonly labelBox = { left: 0, top: 0, right: 0, bottom: 0 };

  /** Puts the label over a point of the stage (CSS px inside `#stage`), and under it near the top. Zero allocations. */
  positionBubble(sx: number, sy: number): void {
    if (this.bubble.hidden) return;
    const w = this.bubbleW;
    const h = this.bubbleH;
    const pad = 10;
    let x = Math.round(Math.min(Math.max(pad, stage.width - pad - w), Math.max(pad, sx - w / 2)));
    const floor = this.bubbleFloor - pad - h;
    let y = Math.round(sy - h - 8 < 54 ? Math.min(floor, sy + 16) : Math.min(floor, sy - h - 8));
    // Never over the numbers, and beside the goal and its words.
    const goal = this.goalBox;
    y = Math.max(y, this.bubbleRoof);
    if (goal && x < goal.right + pad && y < goal.bottom) x = Math.round(Math.min(stage.width - pad - w, goal.right + pad));
    if (x === this.bubblePosX && y === this.bubblePosY) return;
    this.bubblePosX = x;
    this.bubblePosY = y;
    Object.assign(this.labelBox, { left: x, top: y, right: x + w, bottom: y + h });
    this.bubble.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  }

  // ---- Strips about nothing on the map -----------------------------------------------

  /** What the strip shows when that is not something on the map: 'orders', 'settings' and so on. */
  get sheetKind(): string | null {
    const view = this.panel.view?.id;
    return view && !['building', 'plot', 'hall', 'school'].includes(view) ? view : null;
  }

  /** Forgets what the player last picked. Call when a fresh village starts. */
  reset(): void {
    this.build.reset();
    this.later.length = 0;
    this.toasts.replaceChildren();
    this.shownBehind = {};
    this.settingsHost.stress = false;
  }

  /** Closes the strip when it is about nothing on the map. */
  closeSheet(): void {
    // One that was tapped but still waits for its code does not come any more: the last tap counts.
    this.panelSeq++;
    if (!this.sheetKind) return;
    this.panel.show(null);
    this.markOpen();
  }

  // ---- Settings and the cloud ------------------------------------------------------

  get cloud(): Cloud | undefined {
    return this.settingsHost.cloud;
  }

  set cloud(cloud: Cloud | undefined) {
    this.settingsHost.cloud = cloud;
  }

  showSettings(tab: SettingsTab = 'play'): void {
    this.openLazy((p) => new p.SettingsView(this.settingsHost, tab));
  }

  /** The cloud has something new to say: an open Settings strip shows it. */
  refreshCloud(): void {
    if (this.panel.view?.id === 'settings' && this.state) this.panel.update(this.state);
  }

  /** The end of a phone check: how it went, frames a second, and the report to copy. */
  showCheck(verdict: Verdict, fps: number, text: string): void {
    this.openLazy((p) => new p.PhoneCheckView(verdict, fps, text, (words, kind) => this.toast(words, kind)));
  }

  cloudChoice(local: SaveData, remote?: SaveData): void {
    this.openLazy((p) => new p.CloudView(this.settingsHost, { local, remote }));
  }

  cloudHistory(earlier: Earlier[]): void {
    this.openLazy((p) => new p.CloudView(this.settingsHost, { earlier }));
  }

  /** What changed in the latest updates, shown after one. */
  private news: ChangeEntry[] = [];
  private letter = $('#btn-news');

  /** What is new since the last visit waits in a letter beside the map. It never opens by itself, and goes once read. */
  offerNews(entries: ChangeEntry[]): void {
    this.news = entries;
    this.letter.hidden = !entries.length;
  }

  // ---- Trade, the fish book and automation ---------------------------------------------

  /** `first` is the wish or the ship that was tapped. */
  private showStall(id: StallId, first = 0): void {
    const host = this.stallHost;
    this.openLazy((p) => (id === 'orders' ? new p.OrdersView(host, first) : id === 'merchant' ? new p.MerchantView(host)
      : id === 'ships' ? new p.ShipsView(host, first) : id === 'festival' ? new p.FestivalView(host, this.baseUrl)
      : new p.FishBookView(host)));
  }

  /** Opens the strip of a landmark or a Great Work. Only main.ts calls this: it brings the place itself into sight. */
  showSite(kind: SiteKind): void {
    this.openLazy((p) => new p.LandmarkView(kind, this.baseUrl, (which, what) => this.handlers.bringTo(which, what), (which) => this.handlers.placeWork(which)));
  }

  /** Goes to the school, whose strip says what it teaches, or to building one. */
  showResearch(): void {
    if (!this.state) return;
    const school = bestSchool(this.state) ?? this.state.sites.find((b) => b.construction && isKind(b.construction.kind, 'school'));
    if (school) this.handlers.show(school);
    else this.handlers.setTool({ type: 'build', kind: 'school' });
  }

  /** The wishes and the caravan's order; the wish `first` in front. */
  showOrders(first = 0): void { this.showStall('orders', first); }

  /** What the ships at anchor want; the ship `first` in front. */
  showShips(first = 0): void { this.showStall('ships', first); }

  private putUp(kind: FestivalKind): void {
    if (!this.state) return;
    const there = this.state.buildings.find((b) => b.kind === kind);
    if (there) this.handlers.show(there);
    else if (canPutUp(this.state, kind)) this.handlers.setTool({ type: 'build', kind });
    else this.toast(`${BUILDINGS[kind].name}: the ${FESTIVALS[kind].name}, in ${FESTIVALS[kind].season}`, 'info');
  }

  showMerchant(): void { this.showStall('merchant'); }

  showHappiness(): void { this.openLazy((p) => new p.MoodView((home) => this.handlers.show(home))); }

  /** Shows where a resource comes from: the building that makes it, or what to build or sow. */
  private showSource(what: Stored): void {
    if (!this.state) return;
    const { building, tool, hint } = orderSource(this.state, what);
    if (building) this.handlers.show(building);
    else {
      this.closeSheet();
      this.handlers.setTool(tool);
    }
    this.toast(hint);
  }

  /** Shows a button offering to switch to a freshly downloaded version. */
  offerUpdate(accept: () => void): void {
    if (document.getElementById('update')) return;
    const button = document.createElement('button');
    button.id = 'update';
    button.innerHTML = `${icon('star')}<b>New version</b>`;
    button.setAttribute('aria-label', 'A new version is ready. Update now');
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
