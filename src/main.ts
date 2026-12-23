// Wires everything together: loads models and the saved village, runs the
// fixed-step simulation, and turns touches into game actions.

import type { GameAudio, Sfx } from './audio';
import { emptyMix, worldMix, type WorldMix } from './world-mix';
import { Controls, type Point } from './input/controls';
import { onTheWay } from './input/way';
import { ModelLibrary } from './render/models';
import { loadLand } from './render/terrain';
import { GameRenderer, MAX_SPAN, type SceneCue } from './render/renderer';
import { stepsFromLink } from './render/landmarkview';
import { worksFromLink } from './render/greatworkview';
import { isGreatWork } from './sim/greatworks';
import { improveAll, improveAllPlan, stopImproveAll } from './sim/improve';
import { FINISHED } from './sim/landmarks';
import { STEP_WORDS, bringTo, isWork, siteOf, siteOfGoal, siteSpot, type SiteKind } from './sim/sites';
import { greetCitizen, setStressWalkers, stressWalkerCount } from './sim/citizens';
import {
  BASE_KIND, BUILDINGS, CROPS, ERAS, FISH, GREAT_WORKS, GREAT_WORK_STEPS, LANDMARKS, MAP_H, MAP_W, REGION_INFO, SEASONS, SHIPS, TECHS, TICK, WEATHER, isKind, FESTIVALS,
  type BuildingKind, type CropKind, type Stored, type TechKind,
} from './sim/defs';
import { SEA_VERSION } from './sim/coast';
import { harbourOpen } from './sim/shore';
import { fieldTaken, STROKE_LEAST } from './sim/stroke';
import { catchError, catchFish, collectBatch, fishNear } from './sim/water';
import { listWords } from './sim/seasons';
import { fairMorningSeed, seasonAt, skyTime, sunUp, weatherAt } from './sim/weather';
import { regionEra, resourceInfo } from './sim/eras';
import { neededAges, nextAgeFor } from './sim/looks';
import { groundFor, isParticular, roomForWork, storeKeeper, type Place } from './sim/places';
import { besideHall, edgePush, groundOffset, spanFor } from './render/view';
import { currentQuest, isEraGoal } from './sim/quests';
import { assignCrop, switchHands } from './sim/hands';
import { buildTime, bestSchool, improveTime, reasonText, researchError, startResearch, stopResearch } from './sim/research';
import {
  isClearableNature, isDecorOrPath, villagerInfo,
  villagerName,
} from './sim/inspect';
import { SAVE_KEY, openVillage, type Opening } from './keep';
import type { About, PartName, PhoneCheck } from './phone-check';
import { decodeBackup, deserialize, encodeBackup, serialize, type SaveData } from './sim/save';
import { refundText } from './sim/resources';
import { step } from './sim/sim';
import { withA } from './sim/words';
import {
  buildingAt, buildingIndex, improvementCost, lendHand, cancelImprovement, cancelOrFillCanal, centreOf, cropStage, givesOf, harvestCrop, markCanal, newGame,
  defNow, placeBuilding, placementError, plantCrop, plantError, produceReady, removeBuilding, townHall, upgradeError, waitsForRoom,
  upgradeBuilding, buyPlot, inBounds, landError, plotPrice, onWildLand, plotOfTile, plotRect, regionAt, tileIndex,
  tileOwned, type Building, type GameState, type PlaceError,
} from './sim/state';
import { Guide, goalBlocker, goalMood, goalSite, goalTool, goalWaiting, guideStep, handStep, type GuideContext } from './ui/guide';
import { giveRequest, requestOf, requestsOf, wishSpots } from './sim/requests';
import { findPlace, giveShip, shipsOf, showSight } from './sim/ships';
import { caravanHere, fillOrder, merchantHere, swapWithMerchant } from './sim/trade';
import { Hud, type Tool } from './ui/hud';
import { labelOf, type LabelAct, type LabelTarget } from './ui/labels';
import { pictureOf } from './ui/build';
import { roomHelp, wishHelp } from './ui/play';
import { techIcon } from './ui/techs';
import { compact, formatTime } from './ui/dom';
import { goalPlace, stepPlace } from './ui/goalplace';
import type { Editor } from './ui/editor';
import type { EditStrip } from './ui/editstrip';
import { loadPanels, onPanelsError, panelsNow, type Panels } from './ui/lazy';
import type { VillageMap } from './ui/map';
import type { CheckLine } from './ui/phonecheck';
import { Newcomer } from './ui/newcomer';
import { materialCost, shortMaterialToast } from './ui/resources';
import { DEFAULT_SETTINGS, type Settings, type Sharpness } from './ui/settings-types';
import { stage, type StageRect } from './ui/stage';
import { progressBox, stripBox } from './ui/strip';
import { AgeMoment } from './moment';

const SETTINGS_KEY = 'meadowmere.settings.v1';
const PIXEL_RATIO: Record<Sharpness, number> = { full: 3, balanced: 2, saver: 1.5 };
const STRESS_WALKERS = 500;

/** What lies past each edge of the map, north, east, south and west (see src/render/border.ts). */
/** Which edge of the map a point past it lies beyond: north, east, south or west, by which it is furthest past. */
function beyondSide(x: number, y: number): number {
  const past = [-y, x - MAP_W, y - MAP_H, -x];
  let best = 0;
  for (let i = 1; i < 4; i++) if (past[i]! > past[best]!) best = i;
  return best;
}

/** One line for each era about what it brings, read while the camera is there (see moment.ts). */
const AGE_LINES: readonly string[] = [
  '', 'Smoke rises over your market.', 'The bells ring for your town.', 'The railway has reached your town.',
  'The power lines have reached your town.', 'The wind works for your town now.', 'The first airship rises.',
];
/** What is heard with it. */
const CUE_SOUNDS: Readonly<Record<SceneCue, readonly [Sfx, { pitch?: number; volume?: number }]>> = {
  fire: ['sparkle', { pitch: 0.8 }], bell: ['bells', {}], whistle: ['whistle', {}], light: ['erapop', { pitch: 1.5 }], wind: ['whoosh', {}], rise: ['whoosh', { pitch: 0.75 }],
};

const PLACE_MESSAGES: Record<PlaceError, string> = {
  limit: 'No more of these in this era',
  bounds: 'The map ends here',
  wild: 'That land is not yours yet',
  water: 'You cannot build on water',
  occupied: 'Something is in the way',
  shore: 'Lay it across the water from the shore',
  region: 'That is built only in its own region',
  beside: 'Build it beside the water',
  connect: 'A canal must connect to water',
  wood: "Not enough wood. Clear wild trees or build a Woodcutter's Lodge",
  stone: 'Not enough stone. Clear wild rocks or build a Stone Yard',
  coins: 'Not enough coins',
  level: 'Not unlocked yet',
  era: 'Opens in a later era: raise the town hall',
};

/**
 * A finger dragging across the map to do something. Nothing happens until it
 * has `begun`: the finger moved a little, or lifted again as a tap. That way
 * the first finger of a two-finger pinch never places, plants or picks anything.
 */
type Stroke = { start: Point; begun: boolean; was?: Point } & (
  | { type: 'build'; kind: BuildingKind; origin: { x: number; y: number }; last: string; placed: number; warned: boolean }
  | { type: 'seed'; crop: CropKind; count: number; warned: boolean }
  /** `first` is what the finger went down on: its roof or its marker can show over other ground. */
  | { type: 'harvest'; count: number; first?: Building | null }
);

/** Away for this long (ms), the player is welcomed back. */
const AWAY_MS = 30 * 60 * 1000;

/** Moving part reaction played on tap (PR #41 split models), keyed by BASE_KIND. */
const TAP_PARTS: Partial<Record<BuildingKind, [string, 'swing' | 'shake' | 'spin']>> = {
  tree_oak: ['canopy', 'shake'],
  tree_pine: ['canopy', 'shake'],
  tree_birch: ['canopy', 'shake'],
  tree_apple: ['canopy', 'shake'],
  cottage: ['door', 'swing'],
  townhall: ['door', 'swing'],
  tavern: ['door', 'swing'],
  bakery: ['door', 'swing'],
  windmill: ['door', 'swing'],
  clock_tower: ['door', 'swing'],
  barn: ['door_left', 'swing'],
  coop: ['gate', 'swing'],
  sheep_pen: ['gate', 'swing'],
  cow_pen: ['gate', 'swing'],
  well: ['bucket', 'swing'],
  school: ['bell', 'swing'],
  chapel: ['bell', 'swing'],
  workshop: ['mallet', 'swing'],
  cart: ['wheels', 'spin'],
  quarry: ['crane', 'swing'],
  mine: ['lantern', 'swing'],
};

/** A finger building this near the edge of the screen (pixels) moves the map on, after a moment, at up to this many screens a second. */
const EDGE = 40;
const EDGE_WAIT = 0.2;
const EDGE_SPEED = 0.9;

/**
 * Tiles across the short side of the screen: the usual zoom, which the game opens at, a double tap goes back out to and
 * a glide to a far place comes in to; and as near as a double tap goes.
 */
const ZOOM_USUAL = 18;
/** What the hand leads to stays this far (pixels) inside the free part of the screen: room for the hand and its words. */
const LEAD_ROOM = { x: 90, y: 44 };
const ZOOM_CLOSE = 8;

/** How far (CSS pixels) a finger moves before a drag starts acting. */
const STROKE_SLOP = 8;

function readJson(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be full or blocked (private browsing); the game still plays.
  }
}

/** What the player reads when the save could not be opened as a whole (see src/keep.ts). */
const NOT_WHOLE: Partial<Record<Opening, string>> = {
  mended: 'A small part of your village could not be read and starts afresh. Everything else is here.',
  before: 'Your last save could not be read. This is your village as it was before the update.',
  lost: 'Your village could not be read. A copy of it is kept safe on this device.',
  again: 'Your earlier village can be read again. Here it is.',
};

interface ActiveBubble {
  target: LabelTarget;
  /** Game render clock time to auto-hide, or 0 to stay open until dismissed. */
  until: number;
}

/** Defers loading the Web Audio synth until the first sound or user gesture. */
function lazyAudio(): GameAudio {
  let real: GameAudio | null = null;
  let loading: Promise<GameAudio | null> | null = null;
  let muted = false;
  const load = (): Promise<GameAudio | null> => {
    if (!loading) {
      loading = import('./audio').then(({ createAudio }) => {
        real = createAudio();
        real.setMuted(muted);
        return real;
      }, () => {
        loading = null;
        return null;
      });
    }
    return loading;
  };
  return {
    unlock(): void {
      if (real) real.unlock();
      else void load().then((a) => a?.unlock());
    },
    setMuted(m: boolean): void {
      muted = m;
      real?.setMuted(m);
    },
    isMuted(): boolean {
      return muted;
    },
    play(name: Sfx, options?: { pitch?: number; volume?: number }): void {
      if (muted) return;
      if (real) real.play(name, options);
      else void load().then((a) => { if (!muted) a?.play(name, options); });
    },
    // Before the first tap there is nothing to keep going.
    world(ask): void { real?.world(ask); },
  };
}

const CLOSED_MAP = { isOpen: false } as const;

/**
 * Keeps missing offline building pictures quiet and reloads them once the
 * network returns. The service worker serves a 1x1 transparent PNG on an
 * offline thumbnail miss (no console error); real thumbnails are 160x160.
 */
function watchPictures(): void {
  let retry = 0;
  const reload = (img: HTMLImageElement): void => {
    const src = img.getAttribute('src');
    if (!src) return;
    img.style.visibility = '';
    img.src = `${src.split('?')[0]}?r=${++retry}`;
  };
  document.addEventListener('load', (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || !img.classList.contains('pic')) return;
    if (img.naturalWidth > 1) {
      img.style.visibility = '';
      delete img.dataset.retried;
    } else if (navigator.onLine && !img.dataset.retried) {
      img.dataset.retried = '1';
      reload(img);
    }
  }, true);
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (img instanceof HTMLImageElement && img.classList.contains('pic')) img.style.visibility = 'hidden';
  }, true);
  window.addEventListener('online', () => {
    for (const img of document.querySelectorAll<HTMLImageElement>('img.pic')) {
      if (img.complete && img.naturalWidth <= 1) {
        delete img.dataset.retried;
        reload(img);
      }
    }
  });
}

class Game {
  state: GameState;
  private tool: Tool = { type: 'none' };
  private selected: Building | null = null;
  /** The plot of wild land whose panel is open, or null. */
  private selectedPlot: number | null = null;
  private bubble: ActiveBubble | null = null;
  private bubblePt = { x: 0, y: 0 };
  private stroke: Stroke | null = null;
  private audio = lazyAudio();
  private lastWorldSound = 0;
  private worldHeard = emptyMix();
  /** What the world sounds like from where the camera is. */
  private heardNow = (): WorldMix => worldMix(this.check?.village ?? this.state, this.renderer.view, this.renderer.happening, this.worldHeard);
  private hud: Hud;
  private guide: Guide;
  /** The camera gliding to show a building the player picked (see `reveal`). */
  /** `cover`: the menus' new height at the bottom, taken once the view is back within it (see syncCover). */
  /** `zoom`: the span changes along with it. `seconds`: how long it takes, for a long way. `end`: what to do on arriving. */
  private glide: {
    fromX: number; fromZ: number; toX: number; toZ: number; t: number; cover?: number;
    zoom?: { from: number; to: number }; seconds?: number; end?: () => void;
  } | null = null;
  private mapView: VillageMap | null = null;
  get map(): { readonly isOpen: boolean } { return this.mapView ?? CLOSED_MAP; }
  private get mapOpen(): boolean { return this.mapView?.isOpen ?? false; }
  /** The village is being rearranged: time stands still, and fingers and the picture belong to the editor's draft. */
  private editor: Editor | null = null;
  private strip: EditStrip | null = null;
  /** A phone check runs: time, picture and sounds belong to its copy of the village, and the camera flies by itself. */
  private check: PhoneCheck | null = null;
  private checkLine: CheckLine | null = null;
  /** Where the camera was before it, and the point it goes round. */
  private checkFrom = { x: 0, z: 0, span: ZOOM_USUAL };
  private checkAt = { x: 0, y: 0 };
  /** The camera may go to the guide's next spot: not again until a tool is picked, nor once the player moved the map. */
  private leads = false;
  private fitted = { x: 0, z: 0, span: 0 };
  /** Era announcement waiting for the transformation wave to finish (or be skipped). */
  private pendingEra: number | null = null;
  private eraPopped = 0;
  private lastEraPopAt = 0;
  /** The moment an age begins: the light, its name, and what it brings to the land (see moment.ts). */
  private readonly moment = new AgeMoment({
    view: () => this.renderer.view,
    look: (view) => {
      Object.assign(this.renderer.view, view);
      this.renderer.applyView();
    },
    hush: (on) => {
      this.renderer.hushed = on;
      this.hud.hush(on);
    },
    scene: () => this.renderer.ageScene(),
    raise: () => this.renderer.raiseScene(),
    say: (on) => this.hud.ageLine(on ? AGE_LINES[this.state.era] ?? null : null),
    over: () => {
      this.renderer.endScene();
      this.prefetchAges();
      // The hall's strip stepped aside for it.
      if (this.selected && isKind(this.selected.kind, 'townhall')) this.hud.select(this.selected);
    },
  });
  /** Where the menus are while a building is slid into place: letting go over them cancels. */
  private cancelRects: StageRect[] = [];
  private overMenu = false;
  /** A mouse is over the map (desktop), drawing its own preview. */
  private hovering = false;
  private controls: Controls;
  private settings: Settings;

  private lastFrame = performance.now();
  private lastInputAt = performance.now();
  private accumulator = 0;
  private clock = 0;
  private lastHud = 0;
  private coverKey = '';
  private coverDirty = true;
  private lastSave = performance.now();
  private savePending = false;
  private guideCtx: GuideContext = { tool: this.tool, selected: null, plot: null, sheet: null };
  /** True while the phone has taken the graphics memory away. */
  private contextLost = false;
  private paused = false;
  private frozenAt = 0;

  private frames: number[] = [];
  private perfSince = performance.now();
  /** Updates this player has not read about yet, shown once nothing else is open. */

  constructor(
    private canvas: HTMLCanvasElement,
    readonly renderer: GameRenderer,
    loaded: GameState | null,
    saved: SaveData | null,
    how: Opening,
  ) {
    this.settings = { ...DEFAULT_SETTINGS, ...(readJson(SETTINGS_KEY) as Partial<Settings> | null) };

    // Time stands still while the game is closed: the village goes on from the moment it was saved.
    if (loaded) {
      this.state = loaded;
      this.syncClock();
    } else {
      this.state = newGame(fairMorningSeed((Math.random() * 0x7fffffff) | 0));
    }

    this.hud = new Hud({
      setTool: (tool) => this.setTool(tool),
      select: (b) => this.select(b),
      harvest: (id) => this.harvest(this.state.byId.get(id) ?? null),
      collect: (id) => this.collect(this.state.byId.get(id) ?? null),
      plant: (id, crop) => {
        if (!this.plant(this.state.byId.get(id) ?? null, crop, 0)) return;
        // With more fields to sow the seed stays in hand; the last one was all there was to do.
        if (this.state.buildings.some((b) => isKind(b.kind, 'field') && !b.crop && !onWildLand(this.state, b))) this.setTool({ type: 'seed', crop });
        else this.select(null);
      },
      remove: (id) => this.remove(this.state.byId.get(id) ?? null),
      assign: (id, crop) => {
        if (!assignCrop(this.state, id, crop)) return;
        if (crop) this.audio.play('plant');
        this.hud.update(this.state);
      },
      switchHands: (id, on) => {
        if (switchHands(this.state, id, on)) this.hud.update(this.state);
      },
      research: (tech) => this.research(tech),
      bringTo: (kind, what) => this.bringTo(kind, what),
      placeWork: (kind) => this.placeWork(kind),
      changingAge: () => this.pendingEra !== null,
      openSite: (kind) => this.openSite(kind),
      upgrade: (id, to) => this.upgrade(this.state.byId.get(id) ?? null, to),
      lend: (id) => this.lend(id),
      improveAll: (kind, on) => this.improveAll(kind, on),
      buy: (plot, price) => this.buy(plot, price),
      settings: (settings) => this.applySettings(settings),
      speed: (speed) => {
        if (speed === this.state.speed) return;
        this.state.speed = speed;
        this.syncClock();
        this.save();
        this.hud.cloud?.sync('speed');
      },
      stress: (on) => setStressWalkers(this.state, on ? STRESS_WALKERS : 0),
      phoneCheck: () => this.startCheck(),
      backup: () => encodeBackup(this.state, Date.now()),
      inspectBackup: (code) => decodeBackup(code),
      restore: (state) => this.restore(state),
      reset: () => this.reset(),
      goal: () => this.goalHelp(),
      showStep: () => this.showStep(),
      map: () => this.flyUp(),
      newsRead: () => this.newsRead(),
      move: (building) => this.edit(building),
      mark: (ids) => renderer.setBehind(ids),
      show: (building) => this.goTo({ ...centreOf(building), count: 1, building }),
      fill: (id) => this.fill(id),
      wish: (id) => this.wish(id),
      swap: () => this.swap(),
      ship: (id) => this.helpShip(id),
      bubbleAction: (act) => this.onBubbleAction(act),
      click: () => {
        this.audio.unlock();
        this.audio.play('tap');
      },
    }, this.settings, import.meta.env.BASE_URL);
    if (import.meta.env.VITE_CLOUD_URL?.replace(/\/+$/, '')) {
      const startupSave = loaded ? saved : null;
      void import('./cloud/sync').then(({ Cloud }) => {
        this.hud.cloud = new Cloud(
          this.hud,
          () => serialize(this.state, this.contextLost ? this.frozenAt : Date.now()),
          (state) => this.restore(state),
          startupSave,
          how === 'before' || how === 'lost' || how === 'again',
        );
        this.hud.cloud.sync('resume');
        this.hud.refreshCloud();
      });
    }

    this.guide = new Guide(renderer, this.settings.placeTips ?? 0, () => {
      this.settings.placeTips = (this.settings.placeTips ?? 0) + 1;
      writeJson(SETTINGS_KEY, this.settings);
    }, (kind, x, y) => {
      if (this.tool.type !== 'build' || this.tool.kind !== kind || this.stroke || this.renderer.eraAnimating) return;
      const error = this.build(kind, x, y, 0);
      if (error) this.refuse(error, kind);
      else this.keepInSight(x, y);
      this.guide.update(this.state, this.guideContext());
      this.showSuggestion();
    });

    onPanelsError(() => this.onPanelsChunkError());
    this.controls = new Controls(canvas, renderer, {
      press: () => {
        this.audio.unlock();
        // The player took hold of the map: stop any glide towards a building. A flight from the whole world ends by itself.
        if (!renderer.world) this.glide = null;
      },
      world: () => renderer.world,
      cameraMove: () => {
        this.glide = null;
        this.leads = this.guide.armed = false;
        this.moment.drop();
      },
      strokeStart: (p) => (this.editor ? this.editor.strokeStart(p) : this.strokeStart(p)),
      strokeMove: (p) => (this.editor ? this.editor.strokeMove(p) : this.strokeMove(p)),
      strokeEnd: (p, cancelled) => (this.editor ? this.editor.strokeEnd(p, cancelled) : this.strokeEnd(p, cancelled)),
      tap: (p) => {
        if (renderer.world) {
          if (this.mapView?.isOpen) this.mapView.tap(p.gx, p.gy);
        } else if (this.editor) this.editor.tap(p);
        else this.tap(p);
      },
      doubleTap: (p) => {
        if (!renderer.world) this.doubleTap(p);
      },
      hover: (p) => this.hover(p),
      // Right click or Escape: put Build or Plant away; with neither out,
      // close an open sheet, panel or bubble.
      cancel: () => {
        if (this.check) this.stopCheck();
        else if (this.editor) this.editor.release();
        else if (this.mapOpen) this.flyBack();
        else if (this.tool.type !== 'none') this.setTool({ type: 'none' });
        else if (this.hud.sheetKind) this.hud.closeSheet();
        else {
          this.closeBubble();
          this.select(null);
        }
      },
    });

    this.applySettings(this.settings);
    // Measured first: where the town goes depends on the screen's shape.
    this.resize();
    this.centreOnTown();
    window.addEventListener('resize', () => this.resize());
    window.visualViewport?.addEventListener('resize', () => this.resize());
    // The phone turned, or rotation lock was switched: lay out again. The view
    // (position and zoom) is kept, and the stage is landscape either way.
    stage.onTurn(() => this.resize());
    // An installed iPhone game can report the turn before the page has its new
    // size, which left the picture stretched to the new shape. Whenever the
    // canvas itself ends up a different size, size the picture to it again.
    if (typeof ResizeObserver === 'function') {
      let seenW = this.canvas.clientWidth;
      let seenH = this.canvas.clientHeight;
      new ResizeObserver(() => {
        if (this.canvas.clientWidth === seenW && this.canvas.clientHeight === seenH) return;
        seenW = this.canvas.clientWidth;
        seenH = this.canvas.clientHeight;
        this.resize();
      }).observe(this.canvas);
    }
    const markInput = (): void => { this.lastInputAt = performance.now(); };
    window.addEventListener('pointerdown', markInput, { capture: true, passive: true });
    window.addEventListener('pointermove', markInput, { capture: true, passive: true });
    window.addEventListener('wheel', markInput, { capture: true, passive: true });
    window.addEventListener('keydown', markInput, { capture: true, passive: true });
    window.visualViewport?.addEventListener('scroll', () => this.syncViewport());

    document.addEventListener('visibilitychange', () => this.onVisibility());
    window.addEventListener('pagehide', () => this.save(true));
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.save();
      this.frozenAt = Date.now();
      this.contextLost = true;
    });
    // A step of a landmark or a Great Work is done: the camera glides there, and as it arrives the step springs up.
    const rises = (site: { x: number; z: number; tall?: number }): void => {
      if (this.check || this.editor || this.stroke || this.mapOpen || this.tool.type !== 'none' || renderer.eraAnimating || this.moment.active) return;
      this.closeBubble();
      this.glideTo(site.x, site.z, site.tall ? this.freeArea() : null, undefined, site.tall);
    };
    renderer.landmarks.onStep = renderer.works.onStep = rises;
    renderer.onRaised = (finished) => {
      if (!this.check) this.audio.play(finished ? 'era' : 'quest');
    };
    // The graphics memory was taken away (common after a long time in the
    // background on iOS). Reloading from the save is the reliable way back.
    canvas.addEventListener('webglcontextrestored', () => location.reload());

    if (loaded) this.hud.quiet.resume(this.state);
    else this.hud.quiet.begin(this.state);
    watchPictures();
    this.hud.update(this.state);
    this.hud.loaded();
    requestAnimationFrame((now) => {
      this.frame(now);
      // Said after the first picture: that one takes long on a slow phone, and the words would be gone before anybody could read them.
      if (loaded && saved) this.welcomeBack(Date.now() - saved.savedAt);
      const word = NOT_WHOLE[how];
      if (word) this.hud.toast(word, 'bad');
      // Warm the deferred UI panels chunk right after the first frame, and check What's new once it arrives.
      void loadPanels().then((p) => {
        if (!p) return;
        try {
          if (saved) this.hud.offerNews(p.unseenChanges(localStorage.getItem(WHATS_NEW_KEY)));
          else localStorage.setItem(WHATS_NEW_KEY, p.NEWEST_CHANGE);
        } catch { /* No storage: skip the note. */ }
      });
      // Start background next-age loading and offline caching strictly after the first frame has rendered.
      setTimeout(() => {
        this.prefetchAges();
        registerServiceWorker(this);
      }, 500);
    });
  }

  // ---- Settings, saving, lifecycle ----------------------------------------

  /**
   * Sets the time of day from the phone's clock while the player follows it
   * (see `GameState.localClock`), else leaves the game's own clock in charge.
   */
  private syncClock(): void {
    if (!this.settings.followClock || this.state.speed > 1) {
      this.state.localClock = null;
      return;
    }
    const now = Date.now();
    // The time zone is looked up once a minute, not every frame.
    if (now - this.zoneAt > 60000) {
      this.zoneAt = now;
      this.zoneOffset = new Date(now).getTimezoneOffset();
    }
    this.state.localClock = (now - this.zoneOffset * 60000) / 86400000;
  }

  private zoneAt = -Infinity;
  private zoneOffset = 0;

  private applySettings(settings: Settings): void {
    this.settings = settings;
    this.renderer.setEffects(settings.weatherFx);
    this.renderer.sparing = settings.saveBattery;
    this.syncClock();
    this.audio.setMuted(!settings.sound);
    this.renderer.setQuality({ shadows: settings.shadows, maxPixelRatio: PIXEL_RATIO[settings.sharpness] });
    writeJson(SETTINGS_KEY, settings);
  }

  private syncViewport(): void {
    const vv = window.visualViewport;
    if (!vv) return;
    const style = document.documentElement.style;
    style.setProperty('--vvt', `${Math.round(vv.offsetTop)}px`);
    style.setProperty('--vvh', `${Math.round(vv.height)}px`);
    // How much of the page's end the keyboard covers: the strips keep clear of it.
    style.setProperty('--keys', `${Math.max(0, Math.round(innerHeight - vv.offsetTop - vv.height))}px`);
  }

  private resize(): void {
    stage.measure();
    this.syncViewport();
    // The canvas's own (untransformed) size: the landscape size even while the stage is turned.
    this.renderer.resize(this.canvas.clientWidth, this.canvas.clientHeight);
    if (this.mapView?.isOpen && !this.glide) {
      this.renderer.worldView(this.renderer.view);
      this.renderer.applyView();
    }
  }

  private centreOnTown(): void {
    const view = this.renderer.view;
    const hall = townHall(this.state);
    const at = hall ? centreOf(hall) : { x: MAP_W / 2, y: MAP_H / 2 };
    view.span = ZOOM_USUAL;
    if (this.state.waterVersion >= SEA_VERSION) {
      // A village made by the sea opens left of the middle, clear of the goal's words, with the harbour bay (see src/sim/coast.ts)
      // and its ship in sight on the right. For that a young one is seen from a little further away, on a narrow screen most:
      // there the goal stands under the level, and the hall goes a little lower.
      const short = Math.min(stage.width, stage.height);
      const narrow = document.getElementById('ui')!.classList.contains('narrow');
      if (this.state.era < 2) view.span *= narrow ? 1.22 : 1.11;
      const from = groundOffset((narrow ? -0.06 : -0.1) * stage.width, (narrow ? -0.06 : -0.1) * stage.height, view.span, short);
      view.x = at.x - from.x;
      view.z = at.y - from.z;
      this.renderer.applyView();
      return;
    }
    view.x = at.x;
    view.z = at.y;
    this.renderer.applyView();
    // On a short screen the menus open along the bottom half: start with the hall above the middle.
    if (stage.height <= 540) {
      const mid = this.renderer.screenToGround(stage.width / 2, stage.height / 2);
      const above = this.renderer.screenToGround(stage.width / 2, stage.height * 0.38);
      view.x += mid.x - above.x;
      view.z += mid.y - above.y;
      this.renderer.applyView();
    }
  }

  save(hide = false): void {
    this.savePending = false;
    // While the graphics are gone the village stands still, so the save keeps the moment it stopped.
    const data = serialize(this.state, this.contextLost ? this.frozenAt : Date.now());
    writeJson(SAVE_KEY, data);
    this.lastSave = performance.now();
    this.hud.cloud?.saved(data, hide);
  }

  /** Defers periodic autosave off the frame callback so serialization never spikes a render frame. */
  private scheduleSave(): void {
    if (this.savePending) return;
    this.savePending = true;
    const run = (): void => {
      if (!this.savePending) return;
      this.save();
    };
    const ric = (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    if (ric) ric(run, { timeout: 2000 });
    else setTimeout(run, 0);
  }

  /** Loads any ages this village wears now and the next age ahead of raising the town hall. */
  prefetchAges(): void {
    const models = this.renderer.models;
    for (const age of neededAges(this.state)) void models.ensureAge(age);
    if (this.state.festivals.won.length > 0 || this.state.buildings.some((b) => Object.hasOwn(FESTIVALS, b.kind))) {
      void models.ensureFestivals(undefined, true);
    }
    if (this.renderer.eraAnimating || this.pendingEra !== null || this.moment.active) return;
    const next = nextAgeFor(this.state.era);
    if (next) void models.ensureAge(next, undefined, true);
  }

  private restore(state: GameState): void {
    this.endEdit();
    this.state = state;
    this.prefetchAges();
    this.syncClock();
    this.pendingEra = null;
    this.moment.drop();
    this.renderer.skipEraTransition();
    this.stroke = null;
    this.accumulator = 0;
    this.lastFrame = performance.now();
    this.hud.reset();
    this.closeBubble();
    this.setTool({ type: 'none' });
    this.select(null);
    this.centreOnTown();
    this.save();
    this.hud.update(this.state);
    this.hud.toast('Village restored.', 'good');
  }

  private reset(): void {
    this.endEdit();
    this.state = newGame(fairMorningSeed((Math.random() * 0x7fffffff) | 0));
    this.prefetchAges();
    this.pendingEra = null;
    this.moment.drop();
    this.renderer.skipEraTransition();
    this.stroke = null;
    this.hud.reset();
    this.closeBubble();
    this.setTool({ type: 'none' });
    this.select(null);
    // Nobody and nothing of the old village comes along: its newcomer, a glide to somewhere in it, its unread news.
    this.newcomer.done();
    this.glide = null;
    this.hud.offerNews([]);
    this.newsRead();
    this.centreOnTown();
    this.save();
    this.hud.quiet.begin(this.state);
    this.hud.update(this.state);
    this.hud.toast('A fresh valley. Build a cottage to begin.', 'info');
  }

  private newsRead(): void {
    const loaded = panelsNow();
    if (loaded) {
      try { localStorage.setItem(WHATS_NEW_KEY, loaded.NEWEST_CHANGE); } catch { /* The letter comes again next time. */ }
    } else {
      void loadPanels().then((p) => {
        if (!p) return;
        try { localStorage.setItem(WHATS_NEW_KEY, p.NEWEST_CHANGE); } catch { /* The letter comes again next time. */ }
      });
    }
  }

  /** Called when the deferred UI chunk cannot be loaded (e.g. an open page after a new release removed old hashes). */
  private onPanelsChunkError(): void {
    this.save(true);
    this.hud.offerUpdate(() => {
      this.save(true);
      void navigator.serviceWorker?.getRegistration?.()
        .then((reg) => {
          if (reg?.waiting) {
            reg.waiting.postMessage('skip-waiting');
            setTimeout(() => location.reload(), 1500);
          } else {
            location.reload();
          }
        })
        .catch(() => location.reload());
    });
    this.hud.toast('A new version is ready. Tap New version to reload.', 'info');
  }

  /** After a while away: the village stood still, and this is what it was busy with. Nothing is ever lost or missed. */
  private welcomeBack(awayMs: number): void {
    if (!(awayMs >= AWAY_MS)) return;
    this.hud.toast('Your village waited for you', 'good');
    const goal = currentQuest(this.state)?.quest.text;
    if (goal) this.hud.toast(`🎯 ${goal}`, 'info');
  }

  private hiddenAt = 0;

  private onVisibility(): void {
    if (document.hidden) {
      this.hiddenAt = Date.now();
      this.stopCheck();
      this.save(true);
      return;
    }
    // The graphics never came back while the game was hidden: start again from the save.
    if (this.contextLost) {
      location.reload();
      return;
    }
    // Nothing happened in the village meanwhile.
    this.syncClock();
    this.lastFrame = performance.now();
    this.accumulator = 0;
    if (this.hiddenAt) this.welcomeBack(Date.now() - this.hiddenAt);
    this.hud.cloud?.sync('resume');
  }

  /** Shows a notice when some or all 3D models failed to load. */
  warnMissingModels(): void {
    this.hud.toast('The graphics did not load. Reload the page to try again.', 'bad');
  }

  /** Shows the "update ready" button; accepting saves and switches versions. */
  offerUpdate(accept: () => void): void {
    this.hud.offerUpdate(() => {
      this.save();
      accept();
    });
  }

  /** Runs the village forward at once. Used by automated checks. */
  advance(seconds: number): void {
    for (let t = 0; t < seconds; t += TICK) step(this.state, TICK);
  }

  /** Pauses or resumes the live simulation and render loop. Used by automated checks. */
  setPaused(paused: boolean): void {
    this.paused = paused;
    if (!paused) {
      this.lastFrame = performance.now();
      this.accumulator = 0;
    }
  }

  /** Replaces the village from a save without UI toasts. Used by automated checks. */
  loadSave(save: SaveData): boolean {
    const loaded = deserialize(save);
    if (!loaded) return false;
    this.endEdit();
    this.state = loaded;
    this.prefetchAges();
    this.pendingEra = null;
    this.moment.drop();
    this.renderer.skipEraTransition();
    this.syncClock();
    this.stroke = null;
    this.accumulator = 0;
    this.select(null);
    this.closeBubble();
    return true;
  }

  /**
   * Where on the page (clientX/clientY, what a finger touches) a point of the
   * ground shows. Used by automated checks; follows the stage's turn.
   */
  pagePoint(x: number, y: number, height = 0): { x: number; y: number } {
    const s = this.renderer.groundToScreen(x, y, height);
    return stage.toPage(s.x, s.y, { x: 0, y: 0 });
  }

  // ---- Tools and selection --------------------------------------------------

  private setTool(tool: Tool): void {
    this.tool = tool;
    this.leads = true;
    this.stroke = null;
    this.renderer.setGhost(null);
    this.renderer.setGridVisible(tool.type !== 'none');
    if (tool.type !== 'none') {
      this.flyBack();
      this.closeBubble();
      if (this.selected || this.selectedPlot !== null) this.select(null);
      // Any other strip makes room too.
      this.hud.closeSheet();
    }
    // Measure the palette with the previous panel out of the shared row.
    this.hud.setTool(tool);
    if (tool.type === 'build' && (isParticular(tool.kind) || isGreatWork(tool.kind))) this.showGround(tool.kind);
    if (tool.type === 'none') this.wished = 0;
    this.markWish();
  }

  /** The wish the player asked to be shown ("Show me"), until it is granted or they turn to something else; 0 for none. */
  private wished = 0;
  private wishKey = '';

  /** With something in hand that a villager wishes for by their home: marks the home, and the tiles by it that count. With a Great Work: where it fits. */
  private markWish(): void {
    const kind = this.tool.type === 'build' ? this.tool.kind : null;
    const key = kind ? `${kind}|${this.state.rev}|${this.wished}|${this.state.requests.slots.map((s) => s.request?.id ?? 0).join()}` : '';
    if (key === this.wishKey) return;
    this.wishKey = key;
    const room = kind && isGreatWork(kind) ? roomForWork(this.state, kind) : null;
    this.renderer.setWishSpots(room ? { home: null, tiles: room.tiles } : kind && wishSpots(this.state, kind, this.wished));
  }

  private goalKey = '';
  private goalAt: StageRect | null = null;

  /** Where the level and the goal's words stand: no sign goes there. Measured only when they changed, before anything new is written in the frame. */
  private goalWords(): StageRect | null {
    const key = `${stage.width}|${stage.height}|${document.getElementById('quest')!.textContent}|${document.getElementById('ui')!.className}`;
    if (key !== this.goalKey) {
      this.goalKey = key;
      this.goalAt = progressBox();
    }
    return this.goalAt;
  }

  /** What was in hand when a tap on wild land showed its price: building goes on once it is bought. */
  private resume: Tool | null = null;

  private select(building: Building | null): void {
    this.resume = null;
    if (building) {
      this.flyBack();
      this.closeBubble();
      if (this.tool.type !== 'none') this.setTool({ type: 'none' });
    }
    else this.wished = 0;
    this.selected = building;
    this.selectedPlot = null;
    this.renderer.setSelection(building);
    this.renderer.setPlotSelection(null);
    this.hud.select(building);
    if (building) this.reveal(building);
  }

  private openBubble(target: LabelTarget, autoHideSeconds = 0): void {
    this.bubble = { target, until: autoHideSeconds > 0 ? this.clock + autoHideSeconds : 0 };
    this.refreshBubble();
    this.placeBubble();
  }

  private closeBubble(): void {
    if (!this.bubble) return;
    this.bubble = null;
    this.renderer.words.label = null;
    this.hud.showBubble(null);
  }

  private onBubbleAction(act: LabelAct): void {
    const bubble = this.bubble;
    if (!bubble) return;
    if (act === 'open' && bubble.target.type === 'animal') {
      const pen = this.state.byId.get(bubble.target.penId) ?? null;
      this.closeBubble();
      if (pen) this.select(pen);
      return;
    }
    if (act === 'fill-canal' && bubble.target.type === 'water') {
      this.fillCanal(bubble.target.gx, bubble.target.gy);
      this.closeBubble();
      return;
    }
    if (bubble.target.type !== 'building') return;
    const b = this.state.byId.get(bubble.target.id) ?? null;
    if (!b) {
      this.closeBubble();
      return;
    }
    if (act === 'open') this.select(b);
    else if (act === 'clear') {
      this.closeBubble();
      if (isClearableNature(b.kind) && b.id < this.state.wildBelow) this.remove(b);
      else this.hud.requestRemoval(b);
    } else if (act === 'harvest') {
      this.harvest(b);
      this.closeBubble();
    } else if (act === 'collect') {
      this.collect(b);
      this.closeBubble();
    }
  }

  private refreshBubble(): void {
    const bubble = this.bubble;
    if (!bubble) return;
    if (bubble.until > 0 && this.clock >= bubble.until) {
      this.closeBubble();
      return;
    }
    const data = labelOf(this.state, bubble.target, this.renderer.tradesMap);
    if (!data) {
      this.closeBubble();
      return;
    }
    this.hud.showBubble(data);
  }

  private placeBubble(): void {
    const bubble = this.bubble;
    if (!bubble) return;
    const t = bubble.target;
    const pt = this.bubblePt;
    switch (t.type) {
      case 'citizen':
      case 'newcomer': {
        const c = this.state.citizens.find((x) => x.id === t.id);
        if (!c || (c.hidden && !requestOf(this.state, t.id))) {
          this.closeBubble();
          return;
        }
        // Indoors they are asked at their home, and the bubble stands over its roof.
        this.renderer.groundToScreen(c.x, c.y, c.hidden ? 1.9 : 1.05, pt);
        break;
      }
      case 'animal':
        if (!this.renderer.animalScreen(t.penId, t.index, 0.72, pt)) {
          this.closeBubble();
          return;
        }
        break;
      case 'pet':
        if (!this.renderer.critterScreen(t.model, t.homeId, 0.58, pt)) {
          this.closeBubble();
          return;
        }
        break;
      case 'duck':
        if (!this.renderer.critterScreen('duck', t.id, 0.42, pt)) {
          this.closeBubble();
          return;
        }
        break;
      case 'building': {
        const b = this.state.byId.get(t.id);
        if (!b) {
          this.closeBubble();
          return;
        }
        const c = centreOf(b);
        const h = isKind(b.kind, 'field') ? 0.55 : isClearableNature(b.kind) && b.kind !== 'rock' ? 1.35 : b.kind === 'road' ? 0.15 : 0.85;
        this.renderer.groundToScreen(c.x, c.y, h, pt);
        break;
      }
      case 'water':
      case 'boat':
      case 'beyond':
        this.renderer.groundToScreen(t.wx, t.wy, 0.15, pt);
        break;
    }
    this.hud.positionBubble(pt.x, pt.y);
    this.renderer.words.label = this.hud.labelBox;
  }

  /**
   * Lets the view go as far down the map as the open menus hide (see fitView),
   * so ground at the map's lower edges can be brought up above them. When a
   * menu closes, the view glides back onto the map before the limit narrows.
   */
  private syncCover(): void {
    const key = `${stage.width}|${stage.height}|${this.menuEls[0]!.hidden ? 0 : 1}|${this.menuEls[1]!.hidden ? 0 : 1}|${this.hud.sheetKind ?? ''}|${this.tool.type}`;
    if (!this.coverDirty && key === this.coverKey) return;
    this.coverDirty = false;
    this.coverKey = key;
    let top = stage.height;
    for (const el of this.menuEls) {
      if (el.hidden) continue;
      const r = stage.rect(el.getBoundingClientRect());
      if (r.height) top = Math.min(top, r.top);
    }
    const cover = Math.max(0, Math.round(stage.height - top));
    const r = this.renderer;
    if (cover > r.coverBottom) {
      r.coverBottom = cover;
      // A menu opened again while the view was gliding back: it may stay where it is.
      if (this.glide?.cover !== undefined) this.glide = null;
      return;
    }
    if (cover === r.coverBottom) return;
    if (this.glide) {
      this.coverDirty = true;
      return;
    }
    const to = r.fittedView(cover, this.fitted);
    if (Math.abs(to.x - r.view.x) < 1e-6 && Math.abs(to.z - r.view.z) < 1e-6) {
      r.coverBottom = cover;
      return;
    }
    this.glide = { fromX: r.view.x, fromZ: r.view.z, toX: to.x, toZ: to.z, t: 0, cover };
  }

  private menuEls: HTMLElement[] = [document.getElementById('palette')!, document.getElementById('panel')!];

  /**
   * The part of the screen the interface leaves free, in stage pixels: above
   * the open menu and under the goal, or on a short screen (a phone sideways)
   * beside the goal where that leaves more room. Null when there is hardly any.
   */
  private freeArea(): { l: number; t: number; r: number; b: number } | null {
    let menu = stage.height;
    for (const el of this.menuEls) menu = Math.min(menu, stripBox(el)?.top ?? menu);
    const tools = stage.rect(document.getElementById('toolbar')!.getBoundingClientRect());
    if (tools.height) menu = Math.min(menu, tools.top);
    const w = this.canvas.clientWidth;
    // Hidden, neither takes any room (and an empty rectangle turned upright would lie at the bottom).
    const box = (id: string): StageRect => {
      const r = document.getElementById(id)!.getBoundingClientRect();
      return r.height ? stage.rect(r) : { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
    };
    const progress = progressBox() ?? { right: 0, bottom: 0 };
    const top = box('top');
    let free = { l: 12, t: Math.max(progress.bottom, 60) + 12, r: w - 12, b: menu - 12 };
    const beside = { l: progress.right + 12, t: top.bottom + 24, r: w - 12, b: menu - 12 };
    if (beside.r - beside.l >= 160 && beside.b - beside.t > free.b - free.t) free = beside;
    return free.r - free.l < 60 || free.b - free.t < 60 ? null : free;
  }

  /**
   * Glides the map so a building is not hidden behind the menus: one the player
   * picked, whose panel opens along the bottom, or one just `placed` with the
   * build menu open (which then moves the map only as far as it must).
   */
  private reveal(b: Building, placed = false): void {
    this.syncCover();
    const free = this.freeArea();
    if (!free) return;
    const def = BUILDINGS[b.kind];
    const c = centreOf(b);
    const s = this.renderer.groundToScreen(c.x, c.y, def.flat ? 0 : 0.6);
    // Out of sight altogether: bring it to the middle.
    if (!placed && (s.x < 0 || s.x > stage.width || s.y < 0 || s.y > stage.height)) {
      this.glideTo(c.x, c.y, free);
      return;
    }
    // The point is the building's middle; its roof needs room above it, and its near corner below.
    const foot = this.renderer.groundToScreen(b.x + def.w, b.y + def.h).y - s.y;
    const left = free.l + 48;
    const right = free.r - 48;
    const above = placed ? -Infinity : free.t + 70;
    const below = free.b - Math.max(20, foot);
    if (s.x >= (placed ? 0 : left) && s.x <= (placed ? stage.width : right) && s.y >= above && s.y <= below) return;
    const clamp = (v: number, lo: number, hi: number): number => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
    const tx = placed ? s.x : clamp(s.x, left + 20, right - 20);
    const ty = clamp(s.y, above + 10, below - 10);
    const from = this.renderer.screenToGround(s.x, s.y);
    const to = this.renderer.screenToGround(tx, ty);
    const view = this.renderer.view;
    this.glide = { fromX: view.x, fromZ: view.z, toX: view.x + from.x - to.x, toZ: view.z + from.y - to.y, t: 0 };
  }

  /** Where the camera was when it set off to show the whole world. */
  private before = { x: 0, z: 0, span: ZOOM_USUAL };

  private ensureMap(p: Panels): VillageMap {
    if (!this.mapView) {
      this.mapView = new p.VillageMap(document.getElementById('ui')!, {
        go: (place, kind) => {
          this.mapView?.close();
          if (kind === 'hall') this.goHome();
          else this.goTo(kind === 'stuck' ? { ...place, building: undefined } : place);
          if (kind === 'stuck') this.hud.showStuck();
          if (kind === 'goal') this.guide.ask();
          if (kind === 'ship') this.hud.showShips();
        },
        leave: () => this.flyBack(),
        goal: () => goalPlace(this.state),
        ships: () => this.renderer.shipPlaces(this.state),
        edit: () => {
          this.flyBack();
          this.edit();
        },
        project: (x, y) => this.renderer.groundToScreen(x, y),
        click: () => {
          this.audio.unlock();
          this.audio.play('tap');
        },
      });
    }
    return this.mapView;
  }

  /** The map button: the camera flies up until the whole world shows, and the pins come out (see src/ui/map.ts). */
  private flyUp(): void {
    const run = (p: Panels): void => {
      if (this.mapOpen || this.editor || this.renderer.eraAnimating || this.pendingEra !== null) return;
      this.setTool({ type: 'none' });
      this.closeBubble();
      this.select(null);
      const r = this.renderer;
      // On the way back down from the last look the camera has not been anywhere new.
      if (!r.world) Object.assign(this.before, r.view);
      this.moment.drop();
      this.leads = false;
      r.coverBottom = 0;
      r.world = true;
      const map = this.ensureMap(p);
      map.open(this.state);
      const to = r.worldView(this.fitted);
      this.fly(to.x, to.z, to.span, () => map.arrived());
    };
    const loaded = panelsNow();
    if (loaded) run(loaded);
    else {
      // While the code is on its way the last tap counts: a strip that waits for it too stays away, and so does the map once something else was opened.
      this.hud.closeSheet();
      void loadPanels(true).then((p) => { if (p && this.tool.type === 'none' && !this.hud.sheetKind) run(p); });
    }
  }

  /** Puts the map away, back to where the camera was. Does nothing while it is not open. */
  private flyBack(): void {
    if (!this.mapView?.isOpen) return;
    this.mapView.close();
    this.fly(this.before.x, this.before.z, this.before.span);
  }

  private fly(x: number, z: number, span: number, end?: () => void): void {
    const view = this.renderer.view;
    this.glide = { fromX: view.x, fromZ: view.z, toX: x, toZ: z, t: 0, zoom: { from: view.span, to: span }, seconds: 0.8, end };
  }

  /**
   * Glides ground point (x, y) to the middle of the free part of the screen, coming closer when zoomed far out.
   * For something `tall` that stands there it is the middle of it, and the view goes back until all of it shows.
   */
  private glideTo(x: number, y: number, free = this.freeArea(), end?: () => void, tall = 0): void {
    const view = this.renderer.view;
    const short = Math.min(stage.width, stage.height);
    const span = Math.max(Math.min(this.renderer.world ? this.before.span : view.span, ZOOM_USUAL), tall && spanFor(tall, free ? free.b - free.t : stage.height, short));
    const dx = free ? (free.l + free.r - stage.width) / 2 : 0;
    const dy = free ? (free.t + free.b - stage.height) / 2 : 0;
    const off = groundOffset(dx, dy, span, short);
    const to = { x: x - tall / 2 - off.x, z: y - tall / 2 - off.z };
    const far = Math.hypot(to.x - view.x, to.z - view.z);
    this.moment.drop();
    this.glide = {
      fromX: view.x, fromZ: view.z, toX: to.x, toZ: to.z, t: 0,
      zoom: { from: view.span, to: span }, seconds: Math.min(0.9, 0.35 + far / 80), end,
    };
  }

  /**
   * Brings what the hand leads to into sight, with the town hall as near to the middle as that allows. Each such thing in the
   * middle would carry the view away from the village step by step: it comes back only when the next one is out of sight.
   */
  private leadTo(x: number, y: number, free = this.freeArea()): void {
    const hall = townHall(this.state);
    if (!hall || !free) {
      this.glideTo(x, y, free);
      return;
    }
    const c = centreOf(hall);
    const r = this.renderer;
    // As far apart as they will be at the zoom the glide ends with.
    const nearer = r.view.span / Math.min(r.view.span, ZOOM_USUAL);
    const a = r.groundToScreen(x, y);
    const b = r.groundToScreen(c.x, c.y);
    const at = besideHall((b.x - a.x) * nearer, (b.y - a.y) * nearer, (free.r - free.l) / 2, (free.b - free.t) / 2, LEAD_ROOM);
    const off = groundOffset(at.x, at.y, Math.min(r.view.span, ZOOM_USUAL), Math.min(stage.width, stage.height));
    this.glideTo(x - off.x, y - off.z, free);
  }

  /** Goes to a place on the map: its building with its panel open, its land with the price, or just there. */
  private goTo(place: Place): void {
    this.setTool({ type: 'none' });
    if (place.site) {
      this.openSite(place.site);
      return;
    }
    this.closeBubble();
    const b = place.building;
    if (b) this.select(b);
    else if (place.plot !== undefined) this.selectPlot(place.plot);
    else this.select(null);
    this.syncCover();
    this.glideTo(place.x, place.y, this.freeArea(), b && (() => this.reactBuilding(b)));
  }

  /** Back to the town hall, as the game opens. */
  private goHome(): void {
    this.setTool({ type: 'none' });
    this.select(null);
    const view = this.renderer.view;
    const from = { x: view.x, z: view.z, span: view.span };
    this.centreOnTown();
    const to = { x: view.x, z: view.z, span: view.span };
    Object.assign(view, from);
    this.renderer.applyView();
    this.glide = {
      fromX: from.x, fromZ: from.z, toX: to.x, toZ: to.z, t: 0, zoom: { from: from.span, to: to.span },
      seconds: Math.min(0.9, 0.35 + Math.hypot(to.x - from.x, to.z - from.z) / 80),
    };
  }

  /** True when a ground point shows in the free part of the screen. */
  private inSight(x: number, y: number, free: { l: number; t: number; r: number; b: number }): boolean {
    const s = this.renderer.groundToScreen(x, y, 0, this.sightPt);
    return s.x > free.l && s.x < free.r && s.y > free.t && s.y < free.b;
  }

  private sightPt = { x: 0, y: 0 };

  /** A building that goes only in some places was picked in the build menu: show the nearest such ground, if none is in sight. */
  private showGround(kind: BuildingKind): void {
    this.syncCover();
    const free = this.freeArea();
    if (!free) return;
    const view = this.renderer.view;
    // A Great Work belongs by the town, wherever the player is looking just now.
    const at = isGreatWork(kind) ? roomForWork(this.state, kind)?.at : groundFor(this.state, kind, view.x, view.z, (x, y) => this.inSight(x, y, free));
    if (at && !this.inSight(at.x, at.y, free)) this.glideTo(at.x, at.y, free);
  }

  /** The guide has a building to place and no room for it on the screen, or points at something out of sight: go there. */
  private followGuide(): void {
    const lost = (this.leads || this.guide.armed) && !this.glide && !this.stroke ? this.guide.lost : null;
    if (!lost) return;
    this.leads = this.guide.armed = false;
    this.leadTo(lost.x, lost.y);
  }

  /** Two quick taps: closer to what is under the finger, or from close by back out again. */
  private doubleTap(p: Point): void {
    // Petting an animal again and again is not a wish to zoom.
    if (this.skipEra()) return;
    if (!this.editor && (this.greeted || (this.tool.type === 'none' && this.renderer.pickEntity(p.sx, p.sy, this.state)))) {
      this.tap(p);
      return;
    }
    // The first tap may have opened something: this was not what it was for.
    this.closeBubble();
    if (this.selected || this.selectedPlot !== null) this.select(null);
    const view = this.renderer.view;
    const to = view.span > ZOOM_CLOSE * 1.3 ? Math.max(ZOOM_CLOSE, view.span / 1.8) : ZOOM_USUAL;
    const k = to / view.span;
    this.moment.drop();
    this.glide = {
      fromX: view.x, fromZ: view.z, toX: p.gx + (view.x - p.gx) * k, toZ: p.gy + (view.z - p.gy) * k, t: 0,
      zoom: { from: view.span, to },
    };
  }

  /**
   * With the build menu open and no finger down, shows the building the goal
   * asks for, faintly, where the guide suggests putting it.
   */
  private showSuggestion(): void {
    if (this.stroke || this.tool.type !== 'build') return;
    const at = this.guide.preview();
    if (at && at.kind === this.tool.kind) this.renderer.setGhost({ kind: at.kind, x: at.x, y: at.y, valid: true, faint: true });
    else if (!this.hovering) this.renderer.setGhost(null);
  }

  /** What the guide needs to know about what the player has open. */
  private guideContext(): GuideContext {
    this.guideCtx.tool = this.tool;
    this.guideCtx.selected = this.selected;
    this.guideCtx.plot = this.selectedPlot;
    const over = this.bubble?.target;
    this.guideCtx.label = over?.type === 'building' ? over.id : !!over && over.type !== 'newcomer';
    this.guideCtx.wish = this.wished;
    this.guideCtx.sheet = this.mapOpen || this.editor ? 'other' : this.hud.sheetKind;
    return this.guideCtx;
  }

  /** Bring the requested plot or shore above the open menu. */
  private showGoalPoint(x: number, y: number): void {
    this.syncCover();
    const r = this.renderer;
    const target = r.screenToGround(stage.width / 2, (stage.height - r.coverBottom) / 2 + 12);
    this.glide = { fromX: r.view.x, fromZ: r.view.z, toX: r.view.x + x - target.x, toZ: r.view.z + y - target.y, t: 0 };
  }

  /** Brings the map to where the hand would lead, when it points at the goal's flag for that. False when it does not. */
  private showStep(): boolean {
    const place = this.guide.byGoal && stepPlace(this.state, handStep(this.state, this.guideContext()));
    if (!place) return false;
    this.guide.ask();
    this.leadTo(place.x, place.y);
    return true;
  }

  /** The goal banner was tapped: open what the goal needs, or say what it is waiting for. */
  private goalHelp(): void {
    this.wished = 0;
    const goal = currentQuest(this.state)?.quest;
    if (goal?.id === 'caravan1' && caravanHere(this.state)) {
      this.hud.showOrders();
      return;
    }
    if (goal?.landmark) {
      const kind = siteOfGoal(this.state, goal);
      if (kind) this.openSite(kind);
      else this.hud.toast(goalWaiting(this.state), 'info');
      this.guide.ask();
      return;
    }
    const blocker = goalBlocker(this.state);
    if (blocker) {
      this.hud.toast(blocker, 'info');
      return;
    }
    const tool = goalTool(this.state);
    if (tool) {
      this.setTool(tool);
      if (tool.type === 'build') {
        const site = goalSite(this.state, tool.kind);
        if (site) this.showGoalPoint(site.x, site.y);
      }
    } else {
      const ctx = { tool: this.tool, selected: this.selected, plot: this.selectedPlot };
      const step = guideStep(this.state, ctx);
      if (step?.kind === 'wagon') this.hud.showMerchant();
      else if (step?.kind === 'plot') {
        const plot = step.plots[0]!;
        const r = plotRect(plot);
        this.selectPlot(plot);
        this.showGoalPoint(r.x + r.w / 2, r.y + r.h / 2);
      } else if (isEraGoal(this.state)) this.select(townHall(this.state) ?? null);
      else if (step?.kind === 'tool' && step.tool === 'orders') this.hud.showOrders();
      else if (!step && goalMood(this.state) && !handStep(this.state, ctx)) this.hud.showHappiness();
      else if (!step) this.hud.toast(goalWaiting(this.state), 'info');
    }
    this.guide.ask();
    this.guide.update(this.state, this.guideContext());
    // What the goal wants may be anywhere on the map: show it.
    if (this.hud.sheetKind) return;
    const place = stepPlace(this.state, handStep(this.state, this.guideContext()));
    const free = this.freeArea();
    if (place && free && !this.inSight(place.x, place.y, free) && !this.guide.preview()) this.leadTo(place.x, place.y, free);
  }

  /** Opens the panel for a plot of wild land. */
  private selectPlot(plot: number): void {
    this.closeBubble();
    if (this.tool.type !== 'none') this.setTool({ type: 'none' });
    this.select(null);
    this.selectedPlot = plot;
    this.renderer.setPlotSelection(plot);
    this.hud.selectPlot(plot);
  }

  // ---- Rearranging the village (src/ui/editor.ts) ------------------------------

  /** Starts editing the village, with a building already picked up when the player chose Move on it. */
  private edit(pickUp?: Building): void {
    const run = (p: Panels): void => {
      if (this.editor || this.renderer.eraAnimating || this.pendingEra !== null) return;
      this.setTool({ type: 'none' });
      this.closeBubble();
      this.select(null);
      this.flyBack();
      this.moment.drop();
      const r = this.renderer;
      const point = (sx: number, sy: number): Point => {
        const g = r.screenToGround(sx, sy);
        return { gx: g.x, gy: g.y, sx, sy };
      };
      const strip = new p.EditStrip(document.getElementById('ui')!, (kind) => pictureOf(kind, this.state.era, import.meta.env.BASE_URL), {
        sweep: () => this.editor?.sweep(),
        putAwaySelected: () => this.editor?.putAwaySelected(),
        undo: () => this.editor?.undo(),
        cancel: () => this.editor?.cancel(),
        done: () => this.editor?.done(),
        take: (kind) => this.editor?.take(kind),
        pull: (kind, sx, sy) => this.editor?.pull(kind, point(sx, sy)),
        pullTo: (sx, sy) => this.editor?.strokeMove(point(sx, sy)),
        pullEnd: (sx, sy, cancelled) => this.editor?.strokeEnd(point(sx, sy), cancelled),
        click: () => this.audio.play('tap'),
      });
      this.strip = strip;
      this.menuEls.push(strip.el);
      document.getElementById('ui')!.classList.add('editing');
      this.editor = new p.Editor(this.state, {
        renderer: r,
        refuse: (error, kind) => this.refuse(error, kind),
        say: (text, kind) => this.hud.toast(text, kind),
        sound: (name) => this.audio.play(name),
        sight: () => {
          const free = this.freeArea();
          return (x, y) => !!free && this.inSight(x, y, free);
        },
        middle: () => r.screenToGround(stage.width / 2, stage.height * 0.45),
        overStrip: (sx, sy) => this.overStrip(sx, sy),
        goTo: (b) => {
          const c = centreOf(b);
          this.glideTo(c.x, c.y);
        },
        changed: () => {
          if (this.editor) strip.show(this.editor.view);
        },
        close: (applied) => {
          this.endEdit();
          if (!applied) return;
          this.save();
          this.hud.toast('The village is rearranged.', 'good');
        },
      }, pickUp);
      r.continueWith(this.editor.edit.state);
      r.setArranging(this.editor.edit.state);
      strip.show(this.editor.view);
    };
    const loaded = panelsNow();
    if (loaded) run(loaded);
    else void loadPanels(true).then((p) => { if (p) run(p); });
  }

  private overStrip(sx: number, sy: number): boolean {
    if (!this.strip) return false;
    const r = stage.rect(this.strip.el.getBoundingClientRect());
    return sx >= r.left && sx <= r.right && sy >= r.top;
  }

  /** Back to the village as it now is, and its time runs on. */
  private endEdit(): void {
    if (this.check) {
      this.stopCheck();
      this.glide = null;
    }
    if (!this.editor) return;
    this.editor = null;
    this.menuEls.splice(this.menuEls.indexOf(this.strip!.el), 1);
    this.strip!.remove();
    this.strip = null;
    this.cancelRects = [];
    document.getElementById('ui')!.classList.remove('editing');
    this.renderer.setGhost(null);
    this.renderer.setSelection(null);
    this.renderer.setArranging(null);
    this.renderer.continueWith(this.state);
  }

  // ---- The phone check (src/phone-check.ts) ------------------------------------

  private checkMod: Panels | null = null;

  /** Flies over the village by itself and measures how fast it is drawn. `pace`: shorter parts, for automated checks. */
  startCheck(pace = 1): void {
    const r = this.renderer;
    if (this.check || this.editor || this.mapOpen || r.eraAnimating || this.pendingEra !== null || this.moment.active) return;
    Object.assign(this.checkFrom, r.view);
    const run = (p: Panels): void => {
      if (this.check || this.editor || this.mapOpen || r.eraAnimating || this.pendingEra !== null || this.moment.active) return;
      this.checkMod = p;
      this.hud.closeSheet();
      this.setTool({ type: 'none' });
      this.closeBubble();
      this.select(null);
      this.leads = this.guide.armed = false;
      r.coverBottom = 0;
      Object.assign(this.checkFrom, r.view);
      const hall = townHall(this.state);
      this.checkAt = hall ? centreOf(hall) : { x: MAP_W / 2, y: MAP_H / 2 };
      this.check = new p.PhoneCheck(structuredClone(this.state), pace);
      this.checkLine = new p.CheckLine(document.getElementById('ui')!, () => this.stopCheck());
      this.checkLine.update(this.check.left);
      r.continueWith(this.check.village);
      this.checkView('normal');
    };
    const loaded = panelsNow();
    if (loaded) run(loaded);
    else void loadPanels(true).then((p) => { if (p) run(p); });
  }

  /** Sets off to where a part of the check begins. */
  private checkView(part: PartName): void {
    const p = this.checkMod;
    if (!p) return;
    // From high up: as far as this screen allows. Aimed further, the view would stop short in a few frames and then slide sideways.
    const span = part === 'close' ? ZOOM_CLOSE : part === 'high' ? this.renderer.widest() : ZOOM_USUAL;
    p.circle(this.checkAt.x, this.checkAt.y, span, 0, this.fitted);
    const { x, z } = this.fitted;
    if (part === 'map') {
      this.flyUp();
      Object.assign(this.before, { x, z, span });
    } else if (this.mapOpen) this.flyBack();
    else this.fly(x, z, span);
  }

  /** Once a frame while it runs: notes the last one, and moves the camera on. */
  private flyCheck(check: PhoneCheck, ms: number): void {
    const p = this.checkMod;
    if (!p) return;
    const r = this.renderer;
    const begins = check.frame(ms, r.drawCalls, r.triangles);
    if (begins === 'over') this.stopCheck(true);
    else if (begins) this.checkView(begins);
    else if (!this.glide && !this.mapOpen && !r.world) {
      p.circle(this.checkAt.x, this.checkAt.y, r.view.span, check.round, r.view);
      r.applyView();
    }
  }

  /** Back to the village as it was, and its time runs on. `done`: the check came to its end, and says how it went. */
  private stopCheck(done = false): void {
    const { check, checkMod: p } = this;
    if (!check) return;
    this.check = null;
    this.checkLine?.remove();
    this.checkLine = null;
    this.accumulator = 0;
    this.renderer.continueWith(this.state);
    Object.assign(this.before, this.checkFrom);
    if (this.mapOpen) this.flyBack();
    else this.fly(this.before.x, this.before.z, this.before.span);
    if (!done || !p) {
      this.hud.toast('Phone check stopped', 'info');
      return;
    }
    const parts = check.log.numbers();
    this.hud.showCheck(p.judge(parts), p.overall(parts), p.report(parts, this.aboutPhone(p)));
  }

  /** What the report says beside the numbers: nothing about who or where the player is. */
  private aboutPhone(p: Panels): About {
    const { settings: s, state, renderer: r, canvas } = this;
    const crowd = stressWalkerCount(state);
    return {
      version: p.VERSION,
      screen: { width: stage.width, height: stage.height, ratio: window.devicePixelRatio },
      drawn: { width: Math.round(canvas.clientWidth * r.pixelRatio), height: Math.round(canvas.clientHeight * r.pixelRatio) },
      held: stage.turned ? 'upright' : 'sideways',
      installed: p.isStandalone(),
      settings: {
        sharpness: s.sharpness, shadows: s.shadows, weather: s.weatherFx, saveBattery: s.saveBattery, sound: s.sound, worldSounds: s.worldSounds, speed: state.speed,
      },
      village: {
        age: `${ERAS[state.era]!.name} (age ${state.era + 1} of ${ERAS.length})`, level: state.level, buildings: buildingIndex(state).player.length,
        people: state.citizens.length - crowd, crowd,
        sky: `${SEASONS[seasonAt(state)].name}, ${WEATHER[weatherAt(state)].name}, ${sunUp(skyTime(state)) ? 'day' : 'night'}`,
      },
    };
  }

  // ---- Actions ---------------------------------------------------------------

  private float(x: number, y: number, height: number, text: string): void {
    const s = this.renderer.groundToScreen(x, y, height);
    this.hud.floater(s.x, s.y, text);
  }

  private anchor(kind: BuildingKind, p: Point, origin?: { x: number; y: number }): { x: number; y: number } {
    const def = BUILDINGS[kind];
    let x = Math.round(p.gx - def.w / 2);
    let y = Math.round(p.gy - def.h / 2);
    if (origin) {
      // While dragging, keep new pieces lined up with the first one.
      x = origin.x + Math.round((x - origin.x) / def.w) * def.w;
      y = origin.y + Math.round((y - origin.y) / def.h) * def.h;
    }
    return { x, y };
  }

  private refuse(error: PlaceError, kind: BuildingKind): void {
    const def = BUILDINGS[kind];
    const now = defNow(this.state, kind);
    const message = error === 'level' ? `${def.name} unlocks at level ${def.level}`
      : error === 'era' ? `${def.name} opens when you become ${withA(ERAS[def.era ?? 0]!.name)}: raise the town hall`
      : error === 'region' && def.region ? `Build it in the ${REGION_INFO[def.region].name}${harbourOpen(this.state, kind) ? ' or by the sea' : ''}`
        : error === 'beside' && def.beside === 'road' ? 'Build it beside the road'
          : error === 'wood' || error === 'stone'
            ? shortMaterialToast(this.state, now.name, error, now[error] ?? 0)
            : error === 'water' && kind === 'canal' ? 'Already water or marked for a canal'
              : PLACE_MESSAGES[error];
    this.hud.toast(message, 'bad');
    this.audio.play('error');
  }

  /** Tries to build; returns the reason when it cannot. */
  private build(kind: BuildingKind, x: number, y: number, run: number): PlaceError | null {
    const error = placementError(this.state, kind, x, y);
    if (error) return error;
    if (kind === 'canal') {
      markCanal(this.state, x, y);
      this.audio.play('plant', { pitch: 0.9 + Math.min(run, 8) * 0.04 });
      this.renderer.digBurst(x + 0.5, y + 0.5, 4);
      return null;
    }
    const built = placeBuilding(this.state, kind, x, y)!;
    const def = BUILDINGS[built.construction?.kind ?? built.kind];
    this.audio.play('place', { pitch: 1 + Math.min(run, 8) * 0.04 });
    const c = centreOf(built);
    if (!def.flat) this.renderer.dustBurst(c.x, c.y, def.w, def.h);
    const spent: string[] = [];
    if (def.cost >= 50) spent.push(`−${def.cost} 🪙`);
    for (const m of materialCost(def)) spent.push(`−${m.count} ${resourceInfo(m.good, this.state.era).emoji}`);
    if (spent.length > 0) this.float(c.x, c.y, 1.4, spent.join('  '));
    if (built.construction && def.buildSeconds) {
      this.hud.toast(`🚧 Building ${def.name} · ${formatTime(buildTime(this.state, def.kind))}`, 'info');
    }
    return null;
  }

  private fillCanal(gx: number, gy: number): void {
    const refund = cancelOrFillCanal(this.state, gx, gy);
    if (refund === null) {
      this.hud.toast('Clear what stands on the canal first', 'bad');
      this.audio.play('error');
      return;
    }
    this.audio.play('remove');
    this.renderer.digBurst(gx + 0.5, gy + 0.5, 7);
    if (refund > 0) this.float(gx + 0.5, gy + 0.5, 0.7, `+${refund} 🪙`);
  }

  private harvest(b: Building | null, run = 0): boolean {
    if (b && waitsForRoom(this.state, b)) return this.noRoom(b, run);
    const result = b ? harvestCrop(this.state, b.id) : null;
    if (!b || !result) return false;
    fieldTaken(this.state, run);
    const c = centreOf(b);
    this.renderer.harvestBurst(c.x, c.y, result.crop);
    this.float(c.x, c.y, 0.9, `+${result.food} 🍞`);
    this.audio.play('harvest', { pitch: 1 + Math.min(run, 10) * 0.06 });
    return true;
  }

  /** The store is full: what is ready keeps, and the player is told once a stroke. */
  private noRoom(b: Building, run: number): boolean {
    if (run === 0) {
      this.hud.toast(roomHelp(this.state, givesOf(b) as Stored).text, 'bad');
      this.audio.play('error');
    }
    return false;
  }

  /** Collects a pen's finished batch: eggs, wool or milk. */
  private collect(b: Building | null, run = 0): boolean {
    if (b && waitsForRoom(this.state, b)) return this.noRoom(b, run);
    const result = b ? collectBatch(this.state, b.id) : null;
    if (!b || !result) return false;
    const c = centreOf(b);
    this.reactBuilding(b, 'bounce');
    this.renderer.collectBurst(c.x, c.y, result.kind);
    this.renderer.heartBurst(c.x, c.y, 0.85, 2);
    const count = BUILDINGS[result.kind].produce?.count ?? 0;
    for (let i = 0; i < count; i++) this.renderer.pokeAnimal(b.id, i);
    this.float(c.x, c.y, 1.1, `+${result.amount} ${resourceInfo(result.gives, this.state.era).emoji}`);
    this.audio.play('harvest', { pitch: 1 + Math.min(run, 10) * 0.06 });
    // The fishers bring a fish home for the fish book.
    if (result.fish && result.first) this.hud.toast(`📖 New in the fish book: ${FISH[result.fish].name}`, 'good');
    return true;
  }

  /** True when a finger is nearer to a fish's shadow than to the duck at ground point (x, y), as both show on the screen. */
  private fishNearer(p: Point, x: number, y: number): boolean {
    const fish = fishNear(this.state, p.gx, p.gy, 0.95);
    if (!fish) return false;
    const away = (gx: number, gy: number, height: number): number => {
      const at = this.renderer.groundToScreen(gx, gy, height);
      return Math.hypot(at.x - p.sx, at.y - p.sy);
    };
    return away(fish.x + 0.5, fish.y + 0.5, 0) < away(x, y, 0.16);
  }

  /**
   * A tap on a fish's shadow: caught, when somewhere to fish from is near;
   * otherwise it darts off and the player is told what fishing needs.
   */
  private fish(gx: number, gy: number): boolean {
    // A building on the bank under the finger wins over a fish beside it.
    const under = buildingAt(this.state, Math.floor(gx), Math.floor(gy));
    if (under && !BUILDINGS[under.kind].onWater) return false;
    const fish = fishNear(this.state, gx, gy, 0.95);
    if (!fish) return false;
    // Out of reach: the tap shows the water as usual, which says how to fish (see the pond bubble).
    if (catchError(this.state, fish.place) === 'reach') return false;
    this.select(null);
    this.closeBubble();
    const x = fish.x + 0.5;
    const y = fish.y + 0.5;
    const result = catchFish(this.state, fish.place);
    if (!result) return false;
    const def = FISH[result.kind];
    this.renderer.fishCatch(x, y, !!def.rare);
    this.audio.play('splash');
    this.audio.play('harvest', { pitch: def.rare ? 1.4 : 1.15 });
    this.float(x, y, 0.8, `${def.emoji} ${def.name}  +${result.food} 🍞`);
    if (result.first) this.hud.toast(`📖 New in the fish book: ${def.name}${def.rare ? ' (rare!)' : ''}`, 'good');
    return true;
  }

  // ---- Trading ---------------------------------------------------------------

  /** Coins from a sale float up over the town hall. */
  private paid(coins: number): void {
    const hall = townHall(this.state);
    if (hall) {
      const c = centreOf(hall);
      this.float(c.x, c.y, 2.6, `+${coins} 🪙`);
    }
    this.audio.play('harvest', { pitch: 1.25 });
  }

  /** One of the merchant's deals: what came in floats up over the town hall. */
  private swap(): void {
    const deal = swapWithMerchant(this.state);
    const hall = townHall(this.state);
    if (!deal) return;
    if (hall) {
      const c = centreOf(hall);
      this.float(c.x, c.y, 2.6, `−${deal.takes} ${resourceInfo(deal.take, this.state.era).emoji}  +${deal.gives} ${resourceInfo(deal.give, this.state.era).emoji}`);
    }
    this.audio.play('harvest', { pitch: 1.25 });
  }

  /** Helps a ship: hands over the goods, or goes to what it is about. The thanks come with the event (see `handleEvents`). */
  private helpShip(id: number): void {
    const ship = shipsOf(this.state).find((s) => s.id === id);
    if (!ship) return;
    if (ship.what) {
      const given = giveShip(this.state, id);
      if (given?.startedAt) this.audio.play('movein');
      return;
    }
    const building = this.state.byId.get(ship.building);
    if (building) {
      const c = centreOf(building);
      // Only there: the tap on it is what shows it.
      this.goTo({ x: c.x, y: c.y, count: 1 });
      this.reactBuilding(building);
      this.hud.toast(`Tap the ${BUILDINGS[building.kind].name}`, 'info');
    } else if (ship.place) {
      this.goTo({ ...ship.place, count: 1 });
      this.hud.toast('Tap the place on the map', 'info');
    } else {
      this.setTool({ type: 'none' });
      this.select(null);
      this.hud.toast('Tap a fish near a jetty, a dock or a bridge', 'info');
    }
  }

  /** Grants the wish or fills the caravan's order with this id: only the one the button showed, and only once. */
  private fill(id: number): void {
    const order = fillOrder(this.state, id);
    if (!order) {
      // The villager's thanks come with the event (see `handleEvents`).
      giveRequest(this.state, id);
      return;
    }
    this.paid(order.coins);
    this.audio.play('quest');
    this.hud.toast(`🐫 Caravan filled  +${order.coins} 🪙 +${order.xp} ⭐`, 'good');
  }

  /** Helps with a villager's wish: hands over the goods, opens what it takes, or goes to the villager. */
  private wish(id: number): void {
    const wish = requestsOf(this.state).find((r) => r.id === id);
    if (!wish) return;
    const { give, building, tool, merchant } = wishHelp(this.state, id);
    if (give) {
      this.fill(id);
      return;
    }
    if (merchant) {
      this.select(null);
      this.hud.showMerchant();
    } else if (building) this.goTo({ ...centreOf(building), count: 1, building });
    else if (tool) {
      this.setTool(tool);
      const home = this.state.byId.get(wish.home);
      // Above the open menu, and near enough to see the marks round it.
      this.syncCover();
      if (home) this.glideTo(centreOf(home).x, centreOf(home).y);
    } else {
      // Where it can be done, or whose wish it is while there is nothing to do but wait.
      const place = stepPlace(this.state, handStep(this.state, { tool: { type: 'none' }, selected: null, wish: id }));
      this.goTo(place ? { ...place, building: undefined } : { x: wish.x, y: wish.y, count: 1 });
      if (!place) this.openBubble({ type: 'citizen', id: wish.citizen });
    }
    // The hand leads there, to the end.
    this.wished = id;
    this.markWish();
    this.guide.ask();
  }

  /** True when a finger on this building should start a harvest stroke: a ripe field or a pen with something to collect, and room for it. A tap on a full one shows what it waits for. */
  private gatherable(b: Building | null): boolean {
    if (!b || waitsForRoom(this.state, b)) return false;
    return isKind(b.kind, 'field') ? cropStage(this.state, b) === 3 : produceReady(this.state, b);
  }

  private plant(b: Building | null, crop: CropKind, run: number): boolean {
    const error = plantError(this.state, b, crop);
    if (error || !b) {
      if (error === 'coins') {
        this.hud.toast(`Not enough coins for ${CROPS[crop].name.toLowerCase()}`, 'bad');
        this.audio.play('error');
      }
      return false;
    }
    plantCrop(this.state, b.id, crop);
    fieldTaken(this.state, run);
    this.audio.play('plant', { pitch: 1 + Math.min(run, 10) * 0.05 });
    return true;
  }

  private upgrade(b: Building | null, to: BuildingKind): void {
    // The button names what it buys. A second tap on a button that is already
    // out of date must not buy the next size up at a price the player never saw.
    if (!b || BUILDINGS[b.kind].upgradeTo !== to) return;
    const price = upgradeBuilding(this.state, b.id);
    if (price === null) return;
    if (isKind(b.kind, 'townhall')) {
      const next = nextAgeFor(this.state.era);
      if (next) this.renderer.prepareAge(next);
    }
    const def = BUILDINGS[to];
    const c = centreOf(b);
    this.audio.play('place', { pitch: 1.2 });
    this.renderer.dustBurst(c.x, c.y, def.w, def.h);
    const spent = [`−${price} 🪙`, ...materialCost(improvementCost(this.state, b.kind)).map((m) => `−${m.count} ${resourceInfo(m.good, this.state.era).emoji}`)];
    this.float(c.x, c.y, 1.6, spent.join('  '));
    // It becomes the new building once the work is done (see handleEvents).
    this.hud.toast(`🔨 ${def.name}: ready in ${formatTime(improveTime(this.state, to))}`, 'info');
    this.hud.update(this.state);
  }

  /** Improves every building like this one: as many as can be paid begin now, the rest as coins come in. Or begins no more of them. */
  private improveAll(kind: BuildingKind, on: boolean): void {
    const plan = improveAllPlan(this.state, kind);
    if (!on) {
      if (!stopImproveAll(this.state, kind)) return;
      this.audio.play('tap');
      this.hud.toast('🔨 Stopped. Work that has begun goes on', 'info');
    } else {
      if (!plan || !improveAll(this.state, kind)) return;
      this.audio.play('place', { pitch: 1.2 });
      for (const b of this.state.sites) {
        if (!b.improvement || b.improvement.startedAt !== this.state.time) continue;
        const c = centreOf(b);
        const { w, h } = BUILDINGS[b.kind];
        this.renderer.dustBurst(c.x, c.y, w, h);
      }
      // What the others wait for: coins, or the material that is short.
      const why = this.state.buildings.map((b) => (BASE_KIND[b.kind] === plan.first ? upgradeError(this.state, b) : null)).find((e) => e === 'coins' || e === 'wood' || e === 'stone');
      const rest = plan.count - plan.now;
      const short = why === 'wood' || why === 'stone' ? resourceInfo(why, this.state.era).name.toLowerCase() : 'coins';
      const started = plan.now ? `${rest ? '' : 'All '}${plan.now} started` : '';
      this.hud.toast(`🔨 ${[started, rest ? `${rest} ${rest === 1 ? 'waits' : 'wait'} for ${short}` : ''].filter(Boolean).join(', ')}`, 'good');
    }
    this.hud.update(this.state);
  }

  /** Lends the builders a hand: the work is ready a little sooner. */
  private lend(id: number): void {
    const b = this.state.byId.get(id);
    const off = b ? lendHand(this.state, id) : null;
    if (!b || off === null) return;
    const c = centreOf(b);
    const { w, h } = BUILDINGS[b.construction?.kind ?? b.kind];
    this.audio.play('place', { pitch: 1.35 });
    this.renderer.dustBurst(c.x, c.y, w, h);
    this.float(c.x, c.y, 1.6, `🔨 −${Math.ceil(off)}s`);
    this.hud.update(this.state);
  }

  /** Starts a research, or stops the one that runs (null), which gives back all that was paid. */
  private research(tech: TechKind | null): void {
    if (tech === null) {
      const stopped = stopResearch(this.state);
      if (stopped) this.hud.toast(`🏫 ${stopped.name} stopped. All that was paid came back.`, 'info');
      return;
    }
    const why = researchError(this.state, tech);
    if (why !== null || !startResearch(this.state, tech)) {
      this.hud.toast(why === 'busy' ? '🏫 One thing at a time' : `🏫 ${TECHS[tech].name}: ${reasonText(this.state, tech, why).toLowerCase()}`, 'bad');
      this.audio.play('error');
      return;
    }
    this.audio.play('place', { pitch: 1.2 });
    this.scheduleSave();
  }

  /** Goes to a landmark or a Great Work, with its strip open; to choosing its place for one that has none. */
  private openSite(kind: SiteKind): void {
    const spot = siteSpot(this.state, kind);
    if (!spot) {
      this.placeWork(kind);
      return;
    }
    this.closeBubble();
    this.hud.showSite(kind);
    this.syncCover();
    this.glideTo(spot.x, spot.y, this.freeArea(), undefined, Math.max(1.2, isWork(kind) ? this.renderer.works.tall(kind) : 0));
  }

  /** Takes a Great Work in hand, to choose its place. */
  private placeWork(kind: SiteKind): void {
    if (siteOf(this.state, kind).why !== 'place') return;
    this.setTool({ type: 'build', kind: kind as BuildingKind });
    this.guide.ask();
  }

  /** Brings a load from the stores to a landmark or a Great Work: the work goes on as far as the goods reach. */
  private bringTo(kind: SiteKind, what: Stored): void {
    const amount = bringTo(this.state, kind, what);
    if (!amount) {
      const { name, reason, crates } = siteOf(this.state, kind);
      const crate = crates.find((c) => c.what === what);
      const { emoji, name: goods } = resourceInfo(what, this.state.era);
      if (crate && crate.have >= crate.need) this.hud.toast(`${emoji} All the ${goods.toLowerCase()} is there`, 'info');
      else {
        this.hud.toast(reason ? `🔨 ${name}: ${reason.toLowerCase()}` : what === 'food' ? `${emoji} Your villagers need this food. Bring some later` : `${emoji} Not enough ${goods.toLowerCase()} in your store yet`, 'bad');
        this.audio.play('error');
      }
      return;
    }
    const spot = siteSpot(this.state, kind);
    if (spot) this.float(spot.x, spot.y, 1.6, `−${compact(amount)} ${resourceInfo(what, this.state.era).emoji}`);
    this.audio.play('place', { pitch: 1.2 });
    this.hud.update(this.state);
    this.scheduleSave();
  }

  /** Buys a plot of wild land, if it is still the one on show at the price shown. */
  private buy(plot: number, price: number): void {
    if (plot !== this.selectedPlot || price !== plotPrice(this.state, plot)) return;
    const error = landError(this.state, plot);
    if (error) {
      if (error !== 'owned') {
        const r = plotRect(plot);
        const region = regionAt(r.x + Math.floor(r.w / 2), r.y + Math.floor(r.h / 2));
        this.hud.toast(error === 'sea' ? 'Out in the sea: not for sale' : error === 'coins' ? 'Not enough coins' : error === 'level' ? 'Not unlocked yet'
          : error === 'era' && region !== 'valley' ? `The ${REGION_INFO[region].name} opens when you become ${withA(ERAS[regionEra(region)]!.name)}`
            : 'Buy the land beside it first', 'bad');
        this.audio.play('error');
      }
      return;
    }
    buyPlot(this.state, plot);
    const r = plotRect(plot);
    this.renderer.landBurst(plot);
    this.audio.play('place', { pitch: 0.85 });
    this.float(r.x + r.w / 2, r.y + r.h / 2, 1.5, `−${price} 🪙`);
    this.hud.toast('🪧 The land is yours', 'good');
    const { resume } = this;
    this.select(null);
    if (resume) this.setTool(resume);
    this.hud.update(this.state);
  }

  private remove(b: Building | null): void {
    if (!b) return;
    if (onWildLand(this.state, b)) {
      this.hud.toast('That land is not yours yet. Tap it to buy it', 'info');
      return;
    }
    const c = centreOf(b);
    if (b.improvement) {
      const { to } = b.improvement;
      const back = refundText(cancelImprovement(this.state, b.id)!, this.state.era);
      this.audio.play('remove');
      this.float(c.x, c.y, 0.8, back);
      this.hud.toast(`🔨 Work on the ${BUILDINGS[to].name} stopped (${back})`, 'info');
      this.hud.update(this.state);
      return;
    }
    const siteKind = b.construction?.kind;
    const before = { coins: this.state.coins, wood: this.state.wood, stone: this.state.stone };
    const refund = removeBuilding(this.state, b.id);
    if (refund === null) {
      this.hud.toast(`The ${BUILDINGS[b.kind].name.toLowerCase()} stays where it is`, 'info');
      return;
    }
    this.audio.play('remove');
    const def = BUILDINGS[b.kind];
    if (!def.flat) this.renderer.dustBurst(c.x, c.y, def.w, def.h);
    // The refund, or the wood or stone of what grew wild.
    const gains = refundText({
      coins: Math.round(this.state.coins - before.coins), wood: this.state.wood - before.wood, stone: this.state.stone - before.stone,
    }, this.state.era);
    if (gains) this.float(c.x, c.y, 0.8, gains);
    if (siteKind) this.hud.toast(`🚧 ${BUILDINGS[siteKind].name} cancelled${gains ? ` (${gains})` : ''}`, 'info');
    if (def.gift) this.hud.toast(`${def.name} waits in Build, under Pretty`, 'info');
    if (this.selected === b) this.select(null);
  }

  // ---- Touch handling ---------------------------------------------------------

  private ghost(kind: BuildingKind, at: { x: number; y: number }): void {
    this.renderer.setGhost({ kind: defNow(this.state, kind).kind, x: at.x, y: at.y, valid: placementError(this.state, kind, at.x, at.y) === null });
  }

  private strokeStart(p: Point): boolean {
    if (this.renderer.eraAnimating) return false;
    const tool = this.tool;
    // With no tool, what shows under the finger; a tool works on the ground itself.
    const under = tool.type === 'none' ? this.renderer.pickBuilding(p.sx, p.sy, this.state).building
      : buildingAt(this.state, Math.floor(p.gx), Math.floor(p.gy));

    // Something ready to collect under the finger while building or planting:
    // put the tool away and collect it, so the menu need not be closed first.
    if ((tool.type === 'build' || tool.type === 'seed') && this.gatherable(under)) {
      this.setTool({ type: 'none' });
      this.stroke = { type: 'harvest', count: 0, start: p, begun: false };
      return true;
    }

    if (tool.type === 'build') {
      this.cancelRects = [...document.querySelectorAll('#palette, #toolbar')]
        .map((el) => stage.rect(el.getBoundingClientRect())).filter((r) => r.width > 0);
      this.overMenu = false;
      const origin = this.anchor(tool.kind, p);
      this.stroke = { type: 'build', kind: tool.kind, origin, last: '', placed: 0, warned: false, start: p, begun: false };
      this.ghost(tool.kind, origin);
      return true;
    }
    if (tool.type === 'seed' && under && isKind(under.kind, 'field') && !under.crop) {
      this.stroke = { type: 'seed', crop: tool.crop, count: 0, warned: false, start: p, begun: false };
      return true;
    }
    if (tool.type === 'none' && this.gatherable(under)) {
      this.stroke = { type: 'harvest', count: 0, first: under, start: p, begun: false };
      return true;
    }
    return false;
  }

  /** Does the stroke's job at one point: paint a piece, sow a field, or harvest one. */
  private act(stroke: Stroke, p: Point): void {
    if (stroke.type === 'build') {
      this.paint(p);
      return;
    }
    const under = stroke.type === 'harvest' && stroke.first && p === stroke.start ? stroke.first
      : buildingAt(this.state, Math.floor(p.gx), Math.floor(p.gy));
    if (stroke.type === 'seed') this.sow(under);
    else if (under && isKind(under.kind, 'field') && this.harvest(under, stroke.count)) stroke.count++;
    else if (under && BUILDINGS[under.kind].produce && this.collect(under, stroke.count)) stroke.count++;
  }

  /** Places paintable pieces (paths, fields, trees) under a dragging finger. */
  private paint(p: Point): void {
    const stroke = this.stroke;
    if (stroke?.type !== 'build') return;
    const at = this.anchor(stroke.kind, p, stroke.origin);
    const key = `${at.x},${at.y}`;
    if (key !== stroke.last) {
      stroke.last = key;
      const error = this.build(stroke.kind, at.x, at.y, stroke.placed);
      if (!error) stroke.placed++;
      // Only complain about the first tap, or once when coins or materials run out.
      else if (!stroke.warned && (error === 'coins' || error === 'wood' || error === 'stone' || error === 'level' || stroke.placed === 0)) {
        stroke.warned = true;
        this.refuse(error, stroke.kind);
      }
    }
    this.ghost(stroke.kind, at);
  }

  private sow(field: Building | null): void {
    const stroke = this.stroke;
    if (stroke?.type !== 'seed' || !field || !isKind(field.kind, 'field') || field.crop) return;
    if (plantError(this.state, field, stroke.crop) === 'coins') {
      if (!stroke.warned) this.plant(field, stroke.crop, 0);
      stroke.warned = true;
      return;
    }
    if (this.plant(field, stroke.crop, stroke.count)) stroke.count++;
  }

  private strokeMove(p: Point): void {
    const stroke = this.stroke;
    if (!stroke) return;
    this.finger.x = p.sx;
    this.finger.y = p.sy;
    if (stroke.type === 'build' && !BUILDINGS[stroke.kind].paint) {
      // Sliding back onto the menus puts the building back; say so while it is there.
      this.overMenu = this.cancelRects.some((r) => p.sx >= r.left && p.sx <= r.right && p.sy >= r.top && p.sy <= r.bottom);
      if (this.overMenu) this.renderer.setGhost(null);
      else this.ghost(stroke.kind, this.anchor(stroke.kind, p));
      if (!stroke.begun && Math.hypot(p.sx - stroke.start.sx, p.sy - stroke.start.sy) >= STROKE_SLOP) stroke.begun = true;
      if (stroke.begun) this.guide.placing({ x: p.sx, y: p.sy }, this.overMenu);
      return;
    }
    if (!stroke.begun) {
      if (Math.hypot(p.sx - stroke.start.sx, p.sy - stroke.start.sy) < STROKE_SLOP) return;
      stroke.begun = true;
      this.act(stroke, stroke.start);
    }
    if (stroke.type === 'build') {
      this.act(stroke, p);
      return;
    }
    // However quick the finger is, it leaves out no field on its way.
    onTheWay(stroke.was ?? stroke.start, p, 0.8, (gx, gy) => this.act(stroke, { ...p, gx, gy }));
    stroke.was = p;
  }

  /** Where the building finger is on the stage, and how long it has been by the edge. */
  private finger = { x: 0, y: 0 };
  private waited = 0;

  /** Moves the map on while a finger slides a building, or lays a row, up to the edge of what shows. */
  private pushEdge(dt: number): void {
    const e = this.editor;
    const stroke = this.stroke;
    const f = e ? e.finger : this.finger;
    const s = e ? e.pushing : stroke?.type === 'build' && stroke.begun && !this.overMenu ? stroke.start : null;
    if (e && this.strip) this.cancelRects = [stage.rect(this.strip.el.getBoundingClientRect())];
    if (!s || (e && this.overStrip(f.x, f.y))) {
      this.waited = 0;
      return;
    }
    let bottom = stage.height;
    for (const r of this.cancelRects) if (f.x > r.left && f.x < r.right) bottom = Math.min(bottom, r.top);
    const across = edgePush(f.x, 0, stage.width, EDGE);
    const down = edgePush(f.y, 0, bottom, EDGE);
    // A finger that went down by the edge has to move further towards it to push.
    const towards = (across !== 0 && across * (f.x - s.sx) > 0) || (down !== 0 && down * (f.y - s.sy) > 0);
    this.waited = towards ? this.waited + dt : 0;
    if (this.waited < EDGE_WAIT) return;
    const view = this.renderer.view;
    const by = EDGE_SPEED * view.span * dt;
    const x = view.x;
    const z = view.z;
    const off = groundOffset(across, down, by, 1);
    view.x += off.x;
    view.z += off.z;
    this.renderer.applyView();
    if (view.x === x && view.z === z) return;
    const g = this.renderer.screenToGround(f.x, f.y);
    const p = { gx: g.x, gy: g.y, sx: f.x, sy: f.y };
    if (e) e.strokeMove(p);
    else this.strokeMove(p);
  }

  private strokeEnd(p: Point, cancelled: boolean): void {
    const stroke = this.stroke;
    if (stroke && !cancelled) {
      if (stroke.type === 'build' && !BUILDINGS[stroke.kind].paint) {
        if (this.overMenu) {
          this.hud.toast(`${defNow(this.state, stroke.kind).name} put back`, 'info');
        } else {
          const at = this.anchor(stroke.kind, p);
          const error = this.build(stroke.kind, at.x, at.y, 0);
          if (error) this.inTheWay(error, stroke.kind, at, stroke.begun ? null : p);
          else {
            this.keepInSight(at.x, at.y);
            if (stroke.begun) this.guide.placed();
            // There is only one of it.
            if (BUILDINGS[stroke.kind].gift) this.setTool({ type: 'none' });
            if (isGreatWork(stroke.kind)) this.openSite(stroke.kind);
          }
        }
      } else if (!stroke.begun) {
        // Pressed and let go without dragging: a tap acts on that one spot.
        const at = stroke.type === 'build' ? this.anchor(stroke.kind, stroke.start, stroke.origin) : null;
        const error = at && stroke.type === 'build' ? placementError(this.state, stroke.kind, at.x, at.y) : null;
        if (error && at && stroke.type === 'build') this.inTheWay(error, stroke.kind, at, stroke.start);
        else this.act(stroke, stroke.start);
      }
      if (stroke.type === 'build' && stroke.placed > 0) {
        const [x, y] = stroke.last.split(',');
        this.keepInSight(Number(x), Number(y));
      }
    }
    // One finger over the whole row, as the hand showed it.
    if (stroke && stroke.type !== 'build' && stroke.count >= STROKE_LEAST && this.guide.learnt()) this.hud.toast('All in one stroke!', 'good');
    this.stroke = null;
    this.overMenu = false;
    this.guide.placing(null);
    this.renderer.setGhost(null);
  }

  /**
   * A building cannot go where the finger put it. A tap (`p`) on something of
   * the player's own means that thing; a tree or rock in the way shows its label,
   * with Clear, and land that is not theirs what it costs. Else words say why.
   */
  private inTheWay(error: PlaceError, kind: BuildingKind, at: { x: number; y: number }, p: Point | null): void {
    const touched = p && this.renderer.pickBuilding(p.sx, p.sy, this.state).building;
    // Of trees, the one that stands there counts, not one whose crown shows in front of it.
    if (touched && !isClearableNature(touched.kind) && !onWildLand(this.state, touched)) {
      this.touch(touched);
      return;
    }
    const { w, h } = BUILDINGS[kind];
    let blocker: Building | null = null;
    for (let y = at.y; y < at.y + h; y++) {
      for (let x = at.x; x < at.x + w; x++) {
        if (error === 'wild' && p && inBounds(x, y) && !tileOwned(this.state, x, y)) {
          // Bought, the player goes on building.
          const tool = this.tool;
          this.selectPlot(plotOfTile(x, y));
          this.resume = tool;
          return;
        }
        blocker ??= buildingAt(this.state, x, y);
      }
    }
    if (error === 'occupied' && blocker) {
      if (isClearableNature(blocker.kind)) {
        this.touch(blocker);
        return;
      }
      this.reactBuilding(blocker);
      this.hud.toast(`The ${BUILDINGS[blocker.kind].name.toLowerCase()} is in the way`, 'bad');
      this.audio.play('error');
      return;
    }
    this.refuse(error, kind);
  }

  private reactBuilding(b: Building, fallback: 'bounce' | 'sway' | 'shake' = 'bounce'): void {
    const part = TAP_PARTS[BASE_KIND[b.kind]];
    if (part && this.renderer.animatePart(b.id, part[0], part[1])) return;
    this.renderer.pokeBuilding(b, fallback);
  }

  /** The last tap was on a villager or an animal: it is over and done with, not the first half of a double tap. */
  private greeted = false;

  private tap(p: Point): void {
    this.greeted = false;
    // One tap jumps an active era transformation straight to its end state.
    if (this.skipEra()) return;
    const gx = Math.floor(p.gx);
    const gy = Math.floor(p.gy);
    // What shows under the finger. A roof or a treetop stands over ground further back, which the tap does not mean.
    const touched = this.renderer.pickBuilding(p.sx, p.sy, this.state);
    const standing = touched.height > 0;

    // A landmark stands past the map's edge, and higher than what is before it; a Great Work is drawn apart from the buildings.
    const site = this.tool.type !== 'none' ? null
      : this.renderer.pickSign(p.sx, p.sy) ?? (standing ? null : this.renderer.pickLandmark(p.sx, p.sy) ?? this.renderer.pickWork(p.sx, p.sy));
    if (site) {
      this.audio.play('tap');
      this.openSite(site);
      return;
    }

    // A boat answers a greeting, out on the sea past the map too; a fish by its side wins.
    const boat = standing ? null : this.renderer.boatUnder(p.sx, p.sy);
    if (boat) {
      if (inBounds(gx, gy) && this.fish(p.gx, p.gy)) return;
      this.select(null);
      this.renderer.hailBoat(boat.x, boat.y);
      this.audio.play('bell', { pitch: boat.ship ? 1 : 1.35 });
      this.openBubble({ type: 'boat', ship: boat.ship, wx: boat.x, wy: boat.y }, 2.4);
      return;
    }

    // Past the map's edge is only scenery (see src/render/border.ts): a word on where the land goes, nothing more.
    if (!standing && !inBounds(gx, gy)) {
      this.select(null);
      this.openBubble({ type: 'beyond', side: beyondSide(p.gx, p.gy), wx: p.gx, wy: p.gy }, 2.4);
      return;
    }

    // A ship at anchor that wants something, and the place on a map from the sea.
    if (touched.ship !== undefined) {
      this.select(null);
      this.audio.play('tap');
      this.hud.showShips(this.state.ships.slots[touched.ship]?.ship?.id);
      return;
    }
    if (findPlace(this.state, touched.chart?.x ?? p.gx, touched.chart?.y ?? p.gy)) {
      this.select(null);
      this.closeBubble();
      return;
    }

    // The letter over a villager with a wish.
    if (touched?.citizen) {
      this.select(null);
      this.audio.play('tap');
      this.hud.showOrders(requestOf(this.state, touched.citizen)?.id);
      return;
    }

    // Moving creatures win over the ground or buildings under them (cheap screen-space pick).
    const hit = this.renderer.pickEntity(p.sx, p.sy, this.state);
    // Except a duck beside the fish the finger is on: the duck stays, the fish is soon gone.
    if (hit?.type === 'duck' && !standing && this.fishNearer(p, hit.x, hit.y) && this.fish(p.gx, p.gy)) return;
    if (hit && !this.renderer.hides(touched, p.sx, p.sy, hit.x, hit.y)) {
      this.greeted = true;
      this.select(null);
      if (hit.type === 'citizen') {
        const citizen = greetCitizen(this.state, hit.id);
        if (citizen) {
          const info = villagerInfo(this.state, citizen, this.renderer.tradesMap);
          this.renderer.pokeCitizen(hit.id);
          this.renderer.heartBurst(citizen.x, citizen.y, 1.0, 1);
          const pitch = info.ageGroup === 'Child' ? 1.18 : info.ageGroup === 'Elder' ? 0.86 : 1.0;
          this.audio.play('voice', { pitch });
          const wish = requestOf(this.state, hit.id);
          if (wish) this.hud.showOrders(wish.id);
          else this.openBubble({ type: 'citizen', id: hit.id });
          return;
        }
      } else if (hit.type === 'animal') {
        if (!this.renderer.animatePart(hit.penId, 'head', 'swing', hit.index)) {
          this.renderer.pokeAnimal(hit.penId, hit.index);
        }
        this.renderer.heartBurst(hit.x, hit.y, 0.65, 2);
        const pitch = hit.animal === 'chicken' ? 1.32 : hit.animal === 'sheep' ? 0.95 : 0.68;
        const pen = this.state.byId.get(hit.penId);
        if (pen && produceReady(this.state, pen)) {
          this.collect(pen);
          this.audio.play('chirp', { pitch, volume: 0.75 });
          this.openBubble({ type: 'animal', penId: hit.penId, index: hit.index }, 2.6);
        } else {
          this.audio.play('chirp', { pitch });
          this.openBubble({ type: 'animal', penId: hit.penId, index: hit.index });
        }
        return;
      } else if (hit.type === 'pet') {
        if (!this.renderer.animatePart(hit.homeId, 'head', 'swing')) {
          this.renderer.pokeCritter(hit.homeId, hit.model);
        }
        this.renderer.heartBurst(hit.x, hit.y, 0.55, 2);
        this.audio.play('chirp', { pitch: hit.model === 'cat' ? 1.35 : 0.85 });
        this.openBubble({ type: 'pet', homeId: hit.homeId, model: hit.model });
        return;
      } else if (hit.type === 'duck') {
        if (!this.renderer.animatePart(hit.id, 'duck_head', 'swing')) {
          this.renderer.pokeCritter(hit.id, 'duck');
        }
        this.renderer.rippleBurst(hit.x, hit.y, true);
        this.audio.play('quack');
        this.openBubble({ type: 'duck', id: hit.id }, 2.0);
        return;
      }
    }

    // A fish's shadow under the finger: try to catch it.
    if (!standing && this.fish(p.gx, p.gy)) return;

    if (merchantHere(this.state) && (touched.cart || (!standing && this.renderer.onCart(gx, gy)))) {
      this.closeBubble();
      this.select(null);
      if (!this.renderer.animatePart(-1, 'head', 'swing')) this.renderer.pokeCart();
      const cart = this.renderer.cartTile;
      if (cart) this.renderer.sparkleBurst(cart.x + 1, cart.y + 0.5, 1.0, 6);
      this.audio.play('tap');
      this.hud.showMerchant();
      return;
    }
    const under = touched.building;
    // Wild land: a tap shows what the plot costs.
    const land = standing && under ? under : { x: gx, y: gy };
    if (inBounds(land.x, land.y) && !tileOwned(this.state, land.x, land.y)) {
      this.closeBubble();
      this.selectPlot(plotOfTile(land.x, land.y));
      return;
    }
    if (under) {
      if (!touched.marker) showSight(this.state, under.id);
      this.touch(under, touched.marker);
      return;
    }
    const at = { type: 'water', gx, gy } as const;
    this.select(null);
    if (this.state.canals.has(tileIndex(gx, gy))) {
      this.openBubble({ ...at, wx: gx + 0.5, wy: gy + 0.5 });
    } else if (this.state.water[tileIndex(gx, gy)]) {
      this.renderer.rippleBurst(p.gx, p.gy, true);
      this.audio.play('splash');
      this.openBubble({ ...at, wx: p.gx, wy: p.gy }, 4.0);
    } else {
      this.closeBubble();
      if (this.tool.type === 'seed') this.showEmptyFields();
      else {
        // Open ground: only a rustle.
        this.renderer.grassBurst(p.gx, p.gy);
        this.audio.play('rustle', { pitch: 1.4, volume: 0.3 });
      }
    }
  }

  /** Seeds in hand and a tap beside the fields: the ones that can take them give a jump. */
  private showEmptyFields(): void {
    let any = false;
    for (const b of this.state.buildings) {
      if (!isKind(b.kind, 'field') || b.crop || onWildLand(this.state, b)) continue;
      this.renderer.pokeBuilding(b, 'bounce');
      any = true;
    }
    if (any) this.audio.play('tap');
    else this.hud.toast(this.state.buildings.some((b) => isKind(b.kind, 'field')) ? 'Every field is growing' : 'Build a field first', 'info');
  }

  /**
   * A tap on something that stands on the player's land, whatever is in hand:
   * small things say what they are in a label, with the tool still in hand;
   * buildings open their strip, which puts it away.
   */
  private touch(b: Building, marker = false): void {
    if (isGreatWork(b.kind)) {
      this.audio.play('tap');
      this.openSite(b.kind);
      return;
    }
    const c = centreOf(b);
    if (!marker && waitsForRoom(this.state, b)) this.noRoom(b, 0);
    if (isClearableNature(b.kind)) {
      this.select(null);
      if (b.kind === 'rock') {
        this.reactBuilding(b, 'shake');
        this.renderer.rockDustBurst(c.x, c.y);
        this.audio.play('clink');
      } else {
        this.reactBuilding(b, 'sway');
        this.renderer.leafBurst(c.x, c.y, b.kind === 'tree_apple');
        this.audio.play('rustle');
      }
      this.openBubble({ type: 'building', id: b.id });
      return;
    }
    if (isDecorOrPath(b.kind)) {
      this.select(null);
      if (b.kind === 'road') {
        this.renderer.sparkleBurst(c.x, c.y, 0.25, 5);
        this.audio.play('sparkle', { pitch: 1.15 });
      } else {
        this.reactBuilding(b, 'bounce');
        this.renderer.sparkleBurst(c.x, c.y, 0.65, 6);
        this.audio.play('sparkle');
      }
      this.openBubble({ type: 'building', id: b.id });
      return;
    }
    if (isKind(b.kind, 'field') && b.crop) {
      this.select(null);
      this.renderer.pokeBuilding(b, 'sway', true);
      this.renderer.leafBurst(c.x, c.y, false, 0.45);
      this.audio.play('rustle', { pitch: 1.15, volume: 0.7 });
      this.openBubble({ type: 'building', id: b.id });
      return;
    }
    this.closeBubble();
    this.reactBuilding(b, 'bounce');
    this.audio.play('tap');
    // The box floating over the barn, or the hall before there is one: the store is full.
    if (marker && b === storeKeeper(this.state)) {
      this.select(null);
      if (this.hud.showStuck()) return;
    }
    if (isKind(b.kind, 'townhall')) this.renderer.sparkleBurst(c.x, c.y, 1.8, 5);
    // A caravan's order shows at its stop too.
    if (isKind(b.kind, 'caravan_stop') && caravanHere(this.state)) {
      this.select(null);
      this.hud.showOrders();
    } else this.select(b);
  }

  /** What was just built at a tile stays clear of the build menu. */
  private keepInSight(x: number, y: number): void {
    const b = buildingAt(this.state, x, y);
    if (b) this.reveal(b, true);
  }

  private hover(p: Point | null): void {
    this.hovering = !!p;
    if (this.stroke || this.editor) return;
    if (p && this.tool.type === 'build') this.ghost(this.tool.kind, this.anchor(this.tool.kind, p));
    else this.renderer.setGhost(null);
  }

  // ---- Frame -------------------------------------------------------------------

  private handleEvents(): void {
    const events = this.state.events;
    if (events.length === 0) return;
    for (const event of events) {
      switch (event.type) {
        case 'levelup': {
          const crops = Object.values(CROPS).filter(d => d.level === event.level).map(d => d.emoji + ' ' + d.name);
          const buildings = Object.values(BUILDINGS).filter(d => d.level === event.level && (d.era ?? 0) <= this.state.era);
          const names = [...crops, ...buildings.slice(0, 2).map(d => d.name)];
          if (buildings.length > 2) names.push((buildings.length - 2) + ' more');
          this.hud.toast(`⭐ Level ${event.level}!${names.length ? ` New: ${listWords(names)}` : ''}`, 'good');
          this.audio.play('levelup');
          break;
        }
        case 'quest':
          this.hud.toast(`🎯 Done: ${event.text}${event.reward ? `  +${event.reward} 🪙` : ''}${event.wood ? ` +${event.wood} 🪵` : ''}`, 'good');
          this.audio.play('quest');
          break;
        case 'thanks': {
          const who = this.state.citizens.find((c) => c.id === event.citizen);
          const home = this.state.byId.get(who?.home ?? 0);
          if (who && home) {
            // Where they stand and wave, or over their home.
            const { x, y } = who.hidden ? centreOf(home) : who;
            this.float(x, y, who.hidden ? 2 : 1.2, `+${event.coins} 🪙`);
            this.renderer.heartBurst(x, y, who.hidden ? 1.4 : 0.7, 3);
          }
          this.renderer.wave(event.citizen, 5);
          this.hud.toast(`😊 ${villagerName(event.citizen, this.state.seed)}: thank you for ${event.what}.  +${event.coins} 🪙`, 'good');
          this.audio.play('quest');
          break;
        }
        case 'landmark': {
          const { name, gift } = LANDMARKS[event.kind];
          this.hud.toast(`${name} ${STEP_WORDS[event.step - 1]!}${event.step === FINISHED ? `: ${gift.short}` : ''}`, 'good');
          break;
        }
        case 'work': {
          const { name, gift } = GREAT_WORKS[event.kind];
          this.hud.toast(event.step === GREAT_WORK_STEPS ? `The ${name} is finished: ${gift.short}` : `The ${name} grows: ${event.step} of ${GREAT_WORK_STEPS}`, 'good');
          break;
        }
        case 'guest':
          this.hud.toast(`${FISH[event.fish].emoji} ${withA(FISH[event.fish].name).replace('a', 'A')} came to the whale bones${event.first ? ', new in your fish book' : ''}`, 'good');
          this.audio.play('splash');
          break;
        case 'research': {
          const { name, short } = TECHS[event.tech];
          this.hud.toast(`${name}: ${short}`, 'good', techIcon(event.tech));
          const school = bestSchool(this.state);
          if (school) this.reactBuilding(school);
          this.audio.play('quest');
          break;
        }
        case 'improved': {
          const b = this.state.byId.get(event.building);
          if (!b) break;
          const def = BUILDINGS[b.kind];
          const c = centreOf(b);
          this.renderer.dustBurst(c.x, c.y, def.w, def.h);
          this.reactBuilding(b, 'bounce');
          this.hud.toast(def.housing ? `⬆️ ${def.name}: room for ${def.housing} villagers` : `⬆️ Your ${def.name} is ready`, 'good');
          this.audio.play('place', { pitch: 1.2, volume: 0.7 });
          break;
        }
        case 'era': {
          const from = this.renderer.currentEra >= 0 ? this.renderer.currentEra : Math.max(0, event.era - 1);
          this.beginEraTransition(from, event.era);
          this.prefetchAges();
          break;
        }
        case 'merchant':
          if (event.arrived) {
            this.hud.toast('🧳 The merchant is here', 'good');
            this.audio.play('movein');
          } else {
            this.hud.toast('🧳 The merchant has left', 'info');
          }
          break;
        case 'caravan':
          if (event.arrived) {
            this.hud.toast('🐫 A caravan is here with a big order', 'good');
            this.audio.play('movein');
          } else {
            this.hud.toast('🐫 The caravan has left', 'info');
          }
          break;
        case 'request': {
          const { request, gift, waits } = event;
          const home = this.state.byId.get(request.home);
          if (home) {
            const c = centreOf(home);
            this.float(c.x, c.y, 2, `+${request.coins} 🪙`);
            this.renderer.heartBurst(c.x, c.y, 1.4, 3);
          }
          this.hud.toast(`😊 Thank you!  +${request.coins} 🪙 +${request.xp} ⭐${gift ? `  ${BUILDINGS[gift].emoji} A present: ${BUILDINGS[gift].name}` : ''}`, 'good');
          if (waits) this.hud.toast('Your present waits in Build, under Pretty', 'info');
          this.audio.play('quest');
          break;
        }
        case 'ship': {
          const { ship, coins, gains } = event;
          if (coins < 0) {
            this.hud.toast('🚣 A ship by the coast wants to talk to you', 'good');
            this.audio.play('movein');
            break;
          }
          if (ship.x || ship.y) this.renderer.sparkleBurst(ship.x + 0.5, ship.y + 0.5, 0.4, 10);
          if (SHIPS[ship.kind].gives === 'decor') this.hud.toast('Your present waits in Build, under Pretty', 'info');
          const target = this.state.byId.get(ship.target);
          if (target) this.renderer.heartBurst(centreOf(target).x, centreOf(target).y, 1.4, 3);
          this.hud.toast(`${SHIPS[ship.kind].emoji} Thank you!  ${gains.map((g) => `${g.text} ${g.emoji}`).join(' ')}`, 'good');
          this.audio.play('quest');
          break;
        }
        case 'festival': {
          const { kind, basket } = event;
          void this.renderer.models.ensureFestivals(undefined, true);
          const hall = townHall(this.state);
          if (hall) {
            const c = centreOf(hall);
            this.renderer.eraBurst(c.x, c.y);
          }
          const gift = basket ? `+${basket.count} ${resourceInfo(basket.what, this.state.era).emoji}` : `${BUILDINGS[kind].name} is yours`;
          this.hud.toast(`${BUILDINGS[kind].emoji} ${FESTIVALS[kind].name}!  ${gift}`, 'good');
          this.audio.play('era');
          break;
        }
        case 'lanterns':
          this.hud.toast('🏮 Lantern night on the water', 'good');
          this.audio.play('movein', { volume: 0.6 });
          break;
        case 'movein':
        case 'leave': {
          const home = this.state.byId.get(event.building);
          if (!home) break;
          const c = centreOf(home);
          this.float(c.x, c.y, 1.6, event.type === 'movein' ? '👋' : '😢');
          if (event.type === 'movein') {
            this.audio.play('movein', { volume: 0.7 });
            // They wave on their first way out, and some say who they are.
            this.renderer.wave(this.newcomer.moved(this.state, home), 5);
          }
          break;
        }
      }
    }
    events.length = 0;
  }

  private newcomer = new Newcomer();

  /** The newcomer is out of the door: their name, where the player can see it and has a moment. The camera stays. */
  private greetNewcomer(): void {
    const c = this.newcomer.outside(this.state);
    if (!c || this.bubble || this.stroke || this.editor || this.renderer.world || this.renderer.eraAnimating || this.hud.sheetKind) return;
    const free = this.freeArea();
    if (!free || !this.inSight(c.x, c.y, free)) return;
    this.newcomer.done();
    this.renderer.wave(c.id);
    this.renderer.heartBurst(c.x, c.y, 1.0, 1);
    this.audio.play('voice', { volume: 0.5 });
    this.openBubble({ type: 'newcomer', id: c.id }, 3.5);
  }

  private beginEraTransition(fromEra: number, toEra: number): void {
    // Seen from where the player was, not from up over the whole world.
    if (this.renderer.world) {
      this.mapView?.close();
      this.glide = null;
      this.renderer.world = false;
      Object.assign(this.renderer.view, this.before);
      this.renderer.applyView();
    }
    if (this.pendingEra !== null && this.pendingEra !== toEra) {
      this.finishEra(this.pendingEra);
    }
    this.pendingEra = toEra;
    // Leave the map clear for the wave and the tap that skips it.
    if (this.selected && isKind(this.selected.kind, 'townhall')) this.hud.select(null);
    this.eraPopped = 0;
    this.lastEraPopAt = 0;
    this.renderer.startEraTransition(fromEra, toEra);
    this.audio.play('erawave');
    this.hud.foretell();
    const hall = townHall(this.state);
    if (!hall) return;
    const c = centreOf(hall);
    const { view } = this.renderer;
    // Someone who builds, sows or reads a strip is not taken away from it: for them there is the light and the name.
    const busy = this.tool.type !== 'none' || this.menuEls.some((el) => !el.hidden);
    const less = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.moment.drop();
    this.renderer.stageAge(toEra + 1);
    // The whole town with its hall a little below the middle: over it are the fireworks, under it the name.
    const town = { x: c.x - 1.2, z: c.y - 1.2, span: Math.min(MAX_SPAN, Math.max(16, Math.min(view.span * 1.25, 23))) };
    const home = { x: c.x, z: c.y, span: Math.min(view.span, ZOOM_USUAL) };
    this.moment.begin(town, home, { trip: !busy, still: less || busy });
  }

  /** One tap ends whatever is going on of the beginning of an age. */
  private skipEra(): boolean {
    if (!this.renderer.eraAnimating && this.pendingEra === null) return this.moment.end();
    const era = this.pendingEra ?? this.state.era;
    this.renderer.skipEraTransition();
    this.moment.end();
    this.finishEra(era);
    return true;
  }

  private finishEra(era: number): void {
    this.pendingEra = null;
    this.moment.named();
    if (!this.moment.active) this.prefetchAges();
    const def = ERAS[era];
    if (!def) return;
    const hall = townHall(this.state);
    if (hall) {
      const c = centreOf(hall);
      this.renderer.eraBurst(c.x, c.y);
    }
    this.audio.play('era');
    this.hud.celebrate(era);
    this.hud.announce(`${def.emoji} Your village is now ${withA(def.name)}!`);
  }

  private meter(now: number, raw: number): void {
    this.frames.push(raw);
    const elapsed = now - this.perfSince;
    if (elapsed < 500) return;
    const count = this.frames.length;
    const sorted = [...this.frames].sort((a, b) => a - b);
    const median = sorted[count >> 1] ?? 0;
    const worst = sorted[count - 1] ?? 0;
    const r = this.renderer;
    this.hud.setPerf(
      `${((count * 1000) / elapsed).toFixed(0)} fps   ${median.toFixed(1)} ms (worst ${worst.toFixed(0)})\n`
      + `${r.drawCalls} draws   ${(r.triangles / 1000).toFixed(0)}k tris   ${r.visibleCitizens} walking${r.visibleAnimals ? `   ${r.visibleAnimals} animals` : ''}\n`
      + `${Math.round(this.canvas.clientWidth * r.pixelRatio)}×${Math.round(this.canvas.clientHeight * r.pixelRatio)} @${r.pixelRatio}x`,
    );
    this.frames.length = 0;
    this.perfSince = now;
  }

  /** True when the player is interacting or a smooth animation needs the full frame rate. */
  private needsFullRate(now: number): boolean {
    return this.stroke !== null
      || this.glide !== null
      || this.moment.active
      || this.editor !== null
      || this.check !== null
      || this.guide.teaching
      || this.controls.moving
      || this.renderer.animating
      || now - this.lastInputAt < 800;
  }

  private frame = (now: number): void => {
    requestAnimationFrame(this.frame);
    // Nothing can be drawn until the graphics come back (the page then reloads).
    if (this.contextLost || this.paused) return;
    if (this.settings.saveBattery && !this.needsFullRate(now) && now - this.lastFrame < 31) return;
    const raw = now - this.lastFrame;
    this.lastFrame = now;
    const dt = Math.min(0.1, raw / 1000);

    this.syncClock();
    const { check } = this;
    const village = check?.village ?? this.state;
    if (!this.editor) this.accumulator += dt * village.speed;
    let steps = 0;
    while (this.accumulator >= TICK && steps < 4 * village.speed) {
      step(village, TICK);
      this.accumulator -= TICK;
      steps++;
    }
    if (this.accumulator >= TICK) this.accumulator = 0;
    if (check) {
      // What happens in the copy is only a picture: nobody is told, paid or thanked.
      village.events.length = 0;
      village.localClock = this.state.localClock;
      this.flyCheck(check, raw);
    }
    this.handleEvents();
    if (this.selected && !this.state.byId.has(this.selected.id)) this.select(null);
    if (this.selectedPlot !== null && this.state.owned[this.selectedPlot]) this.select(null);

    this.controls.update(dt);
    this.pushEdge(dt);
    const glide = this.glide;
    if (glide) {
      glide.t = Math.min(1, glide.t + dt / (glide.seconds ?? 0.35));
      const e = 1 - (1 - glide.t) ** 3;
      const view = this.renderer.view;
      view.x = glide.fromX + (glide.toX - glide.fromX) * e;
      view.z = glide.fromZ + (glide.toZ - glide.fromZ) * e;
      if (glide.zoom) view.span = glide.zoom.from + (glide.zoom.to - glide.zoom.from) * e;
      this.renderer.applyView();
      if (glide.t >= 1) {
        if (glide.cover !== undefined) this.renderer.coverBottom = glide.cover;
        this.glide = null;
        glide.end?.();
      }
    }
    // Down again from the whole world: from here on the view keeps to its limits.
    if (this.renderer.world && !this.mapOpen && !this.glide) {
      this.renderer.world = false;
      this.renderer.applyView();
    }
    if (!glide) this.moment.update(dt);
    this.clock += dt;
    this.renderer.render(this.check?.village ?? this.editor?.edit.state ?? this.state, this.accumulator / TICK, this.clock, dt);
    if (this.renderer.eraAnimating) {
      const pops = this.renderer.eraPops;
      if (pops > this.eraPopped && this.clock - this.lastEraPopAt >= 0.09) {
        this.eraPopped = pops;
        this.lastEraPopAt = this.clock;
        const pitch = 0.8 + Math.min(1, this.renderer.eraProgress) * 0.65;
        this.audio.play('erapop', { pitch, volume: 0.7 });
      }
    }
    for (let cue = this.renderer.consumeCue(); cue; cue = this.renderer.consumeCue()) {
      const [sound, options] = CUE_SOUNDS[cue];
      this.audio.play(sound, options);
    }
    const doneEra = this.renderer.consumeEraFinished();
    if (doneEra !== null) this.finishEra(doneEra);
    if (this.bubble) this.placeBubble();

    if (this.settings.perf) this.meter(now, raw);
    if (now - this.lastWorldSound > 250) {
      this.lastWorldSound = now;
      this.audio.world(this.settings.worldSounds ? this.heardNow : null);
    }
    if (now - this.lastHud > 120) {
      this.lastHud = now;
      this.renderer.words.goal = this.goalWords();
      this.hud.update(this.state);
      this.syncCover();
      // A strip about something else: the label of what was tapped before goes.
      if (this.bubble && this.hud.sheetKind) this.closeBubble();
      if (this.bubble) this.refreshBubble();
      this.markWish();
      // While an age begins no sign and no hand stands over it, not even for a player who is busy and keeps their strip.
      this.renderer.hushed = this.moment.active;
      if (this.moment.active || this.check) this.guide.rest();
      else {
        this.greetNewcomer();
        this.guide.update(this.state, this.guideContext());
        this.followGuide();
        this.showSuggestion();
      }
      if (this.check) {
        // Something wants an answer, such as the choice between two saves.
        if (this.hud.sheetKind) this.stopCheck();
        else this.checkLine?.update(this.check.left);
      }
      if (this.hud.sheetKind) this.flyBack();
      this.mapView?.update(this.state);
    }
    this.guide.frame();
    this.renderer.words.hand = this.guide.words;
    // The village stands still while the check runs: there is nothing to save.
    if (now - this.lastSave > 10000 && !this.check) this.scheduleSave();
  };
}

/** Registers offline support and offers a reload when a new version has downloaded. */
function registerServiceWorker(game: Game): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || !window.isSecureContext) return;
  const sw = navigator.serviceWorker;
  // Only an update should reload the page, not the very first install: reload
  // when this page was already running a stored copy, or the player accepted
  // an update (which can also happen in the session that first installed it).
  const hadController = !!sw.controller;
  let accepted = false;
  sw.addEventListener('controllerchange', () => {
    if (hadController || accepted) location.reload();
  });
  const warmAges = (worker: ServiceWorker | null | undefined): void => {
    if (!worker || !navigator.onLine) return;
    const priority = neededAges(game.state);
    const next = nextAgeFor(game.state.era);
    if (next && !priority.includes(next)) priority.push(next);
    worker.postMessage({ type: 'cache-all-ages', age: game.state.era + 1, priority });
  };
  sw.register('./sw.js').then((registration) => {
    const offer = (worker: ServiceWorker | null): void => {
      if (!worker) return;
      game.offerUpdate(() => {
        accepted = true;
        // A newer copy may have replaced the one this offer was made for.
        (registration.waiting ?? worker).postMessage('skip-waiting');
        // If the switch never announces itself, a plain reload still picks up the newest copy.
        setTimeout(() => location.reload(), 4000);
      });
    };
    // A copy that finished downloading earlier and is waiting behind the one in use.
    if (registration.active) offer(registration.waiting);
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      // It is an update only if a copy was already in use when this one
      // arrived. Asking later is too late: the very first copy can take over
      // the page before its 'installed' event is handled.
      const update = !!registration.active;
      worker?.addEventListener('statechange', () => {
        if (update && worker.state === 'installed') offer(worker);
      });
    });
    // Cache the ages not needed yet once the worker is active and the game is running.
    void sw.ready.then((reg) => warmAges(reg.active));
    // A Home Screen app can resume the same page for days without a navigation.
    const checkForUpdate = (): void => {
      if (document.hidden || !navigator.onLine || !registration.active || registration.installing) return;
      warmAges(registration.active);
      void registration.update().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', checkForUpdate);
    window.addEventListener('online', checkForUpdate);
  }).catch(() => undefined);
}

const WHATS_NEW_KEY = 'meadowmere.whatsnew.seen';

async function boot(): Promise<void> {
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  stage.measure();
  const fill = document.getElementById('loading-fill');
  const text = document.getElementById('loading-text');
  try {
    // The name of the built file is new with every version.
    const { state: loaded, save: saved, how } = openVillage({
      getItem: (key) => localStorage.getItem(key),
      setItem: (key, value) => localStorage.setItem(key, value),
    }, new URL(import.meta.url).pathname);
    const models = new ModelLibrary();
    const land = loadLand(import.meta.env.BASE_URL);
    await models.load(import.meta.env.BASE_URL, {
      ages: neededAges(loaded),
      festivals: !!loaded?.buildings.some((b) => Object.hasOwn(FESTIVALS, b.kind)),
      onProgress: (done, total) => {
        if (fill) fill.style.transform = `scaleX(${done / total})`;
      },
    });
    const renderer = new GameRenderer(canvas, models, await land);
    // `?landmarks=3` shows every landmark finished, `?landmarks=hollow_tree:2,ice_cave:1` some of them: only to look at, nothing is saved.
    renderer.testLandmarks = stepsFromLink(location.search);
    // `?works=5` shows every Great Work at step 5, `?works=tower_of_light:8` one: the same.
    renderer.testWorks = worksFromLink(location.search);
    const game = new Game(canvas, renderer, loaded, saved, how);
    if (models.missing.length > 0) game.warnMissingModels();
    (window as unknown as { meadowmere: Game }).meadowmere = game;
    void navigator.storage?.persist?.();
  } catch (error) {
    if (text) text.textContent = 'This device could not start the game (3D graphics unavailable).';
    throw error;
  }
}

void boot();
