// The village map: the living world itself. The camera flies up until all of it
// shows (main.ts does that), and a few pins stand on it: the town hall, the
// regions by name, and what wants the player. A tap on one, or on any place,
// flies down there. The pins are laid out once the camera has arrived and
// again only when something they show changed: nothing here runs every frame.

import { icon, type IconName } from '../icons';
import { BUILDINGS, MAP_H, MAP_W, REGION_INFO, type Region } from '../sim/defs';
import { places, type Place, type PlaceKind } from '../sim/places';
import { riverAt } from '../sim/coast';
import { inSea } from '../sim/shore';
import { landError, landPrice, plotOfTile, plotRect, regionAt, townHall, type GameState } from '../sim/state';
import { number, setAttr, toggle } from './dom';
import { REGION_SIGNS } from './facts';
import { stage } from './stage';
import { CROSS } from './strip';

/** What a pin leads to: a kind of place, the goal's, home, or a region. */
export type MapGoal = PlaceKind | 'goal' | 'ship' | 'hall' | keyof typeof REGION_SIGNS;

export interface MapHandlers {
  /** Fly down to a place, or to a bare point of ground. */
  go(place: Place, kind: MapGoal | null): void;
  /** Back down to where the camera came from. */
  leave(): void;
  /** Where the current goal is, or null when it has no place on the map. */
  goal(): Place | null;
  /** Where the ships that want something lie. */
  ships(): Place[];
  /** The player wants to rearrange the village. */
  edit(): void;
  click(): void;
  /** Where ground point (x, y) shows on the stage now. */
  project(x: number, y: number): { x: number; y: number };
}

/** What the pins of each kind look like, the most important first: a later one makes room. */
const PINS: { kind: Exclude<MapGoal, keyof typeof REGION_SIGNS>; icon: IconName; name: string }[] = [
  { kind: 'hall', icon: 'town hall', name: 'Town hall' },
  { kind: 'goal', icon: 'goal', name: 'Goal' },
  { kind: 'ready', icon: 'basket', name: 'Ready to collect' },
  { kind: 'home', icon: 'sad', name: 'Homes missing something' },
  { kind: 'stuck', icon: 'crate', name: 'Your store is full' },
  { kind: 'caravan', icon: 'caravan', name: 'Caravan' },
  { kind: 'merchant', icon: 'merchant', name: 'Merchant' },
  { kind: 'ship', icon: 'boat', name: 'A ship wants something' },
  { kind: 'chart', icon: 'map', name: 'The place on the map from the sea' },
  { kind: 'landmark', icon: 'building', name: 'A place that needs goods' },
  { kind: 'land', icon: 'coins', name: 'Land for sale' },
];

/** The middle of the land of every region of a village, and of the river itself: what the sea took does not count. */
export function regionMiddles(state: GameState): Partial<Record<Region, { x: number; y: number }>> {
  const sum: Partial<Record<Region, { x: number; y: number; n: number }>> = {};
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W && !inSea(state, x, y); x++) {
      const region = regionAt(x, y);
      if (region === 'river' && !riverAt(state, x, y)) continue;
      const s = (sum[region] ??= { x: 0, y: 0, n: 0 });
      s.x += x + 0.5;
      s.y += y + 0.5;
      s.n++;
    }
  }
  return Object.fromEntries(Object.entries(sum).map(([region, s]) => [region, { x: s.x / s.n, y: s.y / s.n }]));
}

/** A box on the screen: its middle, and half its size. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Moves each box to the free spot nearest to where it wants to be: within
 * `area` of the screen, clear of `taken` and of the boxes before it.
 */
export function spread(boxes: readonly Box[], taken: readonly Box[], area: { left: number; top: number; right: number; bottom: number }): void {
  const placed = [...taken];
  for (const b of boxes) {
    const outside = (x: number, y: number): boolean => x < area.left + b.w || y < area.top + b.h || x > area.right - b.w || y > area.bottom - b.h;
    const from = { x: Math.min(area.right - b.w, Math.max(area.left + b.w, b.x)), y: Math.min(area.bottom - b.h, Math.max(area.top + b.h, b.y)) };
    search: for (let far = 0; far < 400; far += 4) {
      const steps = far ? 24 : 1;
      for (let i = 0; i < steps; i++) {
        // Turning from straight up, first to one side and then to the other.
        const angle = ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * 2 * Math.PI) / steps;
        b.x = from.x + Math.sin(angle) * far;
        b.y = from.y - Math.cos(angle) * far;
        if (outside(b.x, b.y)) continue;
        if (!placed.some((p) => Math.abs(p.x - b.x) < p.w + b.w && Math.abs(p.y - b.y) < p.h + b.h)) break search;
      }
    }
    placed.push(b);
  }
}

interface Pin {
  el: HTMLButtonElement;
  kind: MapGoal;
  place: Place | null;
}

export class VillageMap {
  private root = document.createElement('section');
  private pins: Pin[] = [];
  private found: Partial<Record<MapGoal, Place[]>> = {};
  /** Which of several places a pin goes to next. */
  private turn: Partial<Record<MapGoal, number>> = {};
  private key = '';
  private state: GameState | null = null;
  private here = false;
  private lookedAt = 0;

  constructor(private ui: HTMLElement, private handlers: MapHandlers) {
    this.root.id = 'map';
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Village map');
    const add = (className: string, label: string, html: string): HTMLButtonElement => {
      const el = document.createElement('button');
      el.className = className;
      el.setAttribute('aria-label', label);
      el.innerHTML = html;
      this.root.append(el);
      return el;
    };
    const pin = (kind: MapGoal, className: string, label: string, html: string, place: Place | null): void => {
      const el = add(className, label, html);
      el.dataset.map = kind;
      this.pins.push({ el, kind, place });
    };
    for (const p of PINS) pin(p.kind, 'pin', p.name, `${icon(p.icon)}<em class="badge" hidden></em><b class="cut" hidden></b>`, null);
    for (const kind of Object.keys(REGION_SIGNS) as (keyof typeof REGION_SIGNS)[]) {
      const sign = REGION_SIGNS[kind];
      pin(kind, 'pin region', REGION_INFO[kind].name, `${icon(sign.icon)}<b class="cut">${sign.text}</b>`, null);
    }
    const edit = add('edit', 'Move buildings', `${icon('hammer')}<b class="cut">Move buildings</b>`);
    const close = add('close', 'Close', CROSS);
    ui.append(this.root);
    this.root.addEventListener('click', (e) => {
      const button = (e.target as Element).closest('button');
      if (!button) return;
      handlers.click();
      if (button === close) handlers.leave();
      else if (button === edit) handlers.edit();
      else this.visit(this.pins.find((p) => p.el === button)!);
    });
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** The camera sets off: the tools go, and the pins wait until it is there. */
  open(state: GameState): void {
    this.root.hidden = false;
    this.here = false;
    this.key = '';
    this.state = state;
    const middles = regionMiddles(state);
    for (const pin of this.pins) {
      if (!(pin.kind in REGION_SIGNS)) continue;
      const at = middles[pin.kind as Region];
      pin.place = at ? { ...at, count: 1 } : null;
      pin.el.hidden = !at;
    }
    toggle(this.root, 'here', false);
    toggle(this.ui, 'map-open', true);
  }

  /** The camera has arrived. */
  arrived(): void {
    if (!this.isOpen || !this.state) return;
    this.here = true;
    this.lookedAt = 0;
    this.update(this.state);
    toggle(this.root, 'here', true);
  }

  close(): void {
    this.root.hidden = true;
    toggle(this.ui, 'map-open', false);
  }

  /** Shows what changed. Call a few times a second; does nothing while closed or on the way. */
  update(state: GameState): void {
    const now = performance.now();
    if (!this.isOpen || !this.here || now - this.lookedAt < 300) return;
    this.lookedAt = now;
    this.state = state;
    const found: typeof this.found = places(state);
    const goal = this.handlers.goal();
    const hall = townHall(state);
    found.goal = goal ? [goal] : [];
    found.ship = this.handlers.ships();
    // One sign to a place.
    if (goal?.site) found.landmark = found.landmark!.filter((p) => p.site !== goal.site);
    found.hall = hall ? [{ x: hall.x + BUILDINGS[hall.kind].w / 2, y: hall.y + BUILDINGS[hall.kind].h / 2, count: 1 }] : [];
    this.found = found;
    const price = landPrice(state);
    let key = `${stage.width}x${stage.height}|${price}`;
    for (const { kind } of PINS) for (const p of found[kind]!) key += `|${kind}${Math.round(p.x)},${Math.round(p.y)},${p.count}`;
    if (key === this.key) return;
    this.key = key;
    PINS.forEach(({ kind, name }, i) => {
      const pin = this.pins[i]!;
      const list = found[kind]!;
      pin.place = list[(this.turn[kind] ?? 0) % Math.max(1, list.length)] ?? null;
      pin.el.hidden = !pin.place;
      const count = kind === 'land' ? 1 : list.reduce((n, p) => n + p.count, 0);
      const badge = pin.el.querySelector<HTMLElement>('.badge')!;
      badge.hidden = count < 2;
      badge.textContent = String(count);
      if (kind === 'land') {
        const tag = pin.el.querySelector<HTMLElement>('b')!;
        tag.hidden = false;
        tag.textContent = number(price);
      }
      setAttr(pin.el, 'aria-label', kind === 'land' ? `${name}: ${number(price)} coins` : count > 1 ? `${name}: ${count}` : name);
    });
    this.layOut();
  }

  /** Stands every pin on its place, clear of the others and of the interface. */
  private layOut(): void {
    const rects = ['#sky', '#map .edit', '#map .close', '#top', '#toasts'].map((what) => stage.rect(document.querySelector(what)!.getBoundingClientRect()));
    // A finger that means a button may land a little beside it.
    const taken = rects.map((r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width / 2 + 6, h: r.height / 2 + 10 }));
    // From the level in one corner to close in the other: clear of the phone's island and its home indicator.
    const area = { left: rects[0]!.left, top: rects[0]!.top, right: rects[2]!.right, bottom: rects[2]!.bottom };
    const shown = this.pins.filter((p) => p.place);
    const boxes = shown.map(({ el, place }) => {
      const at = this.handlers.project(place!.x, place!.y);
      const h = el.offsetHeight / 2;
      return { x: at.x, y: at.y - h, w: el.offsetWidth / 2, h };
    });
    spread(boxes, taken, area);
    shown.forEach(({ el }, i) => {
      const b = boxes[i]!;
      el.style.transform = `translate(${Math.round(b.x - b.w)}px, ${Math.round(b.y - b.h)}px)`;
    });
  }

  /** Flies down to a pin's place; the next time the same pin leads to the next one of its kind. */
  private visit(pin: Pin): void {
    if (!pin.place) return;
    this.turn[pin.kind] = (this.turn[pin.kind] ?? 0) + 1;
    this.handlers.go(pin.place, pin.kind);
  }

  /** A tap on the world: that plot when it is for sale, or that place. */
  tap(x: number, y: number): void {
    if (!this.state || !this.here) return;
    const gx = Math.min(MAP_W - 0.5, Math.max(0.5, x));
    const gy = Math.min(MAP_H - 0.5, Math.max(0.5, y));
    this.handlers.click();
    const plot = plotOfTile(Math.floor(gx), Math.floor(gy));
    if (landError(this.state, plot) === null) {
      const r = plotRect(plot);
      this.handlers.go({ x: r.x + r.w / 2, y: r.y + r.h / 2, count: 1, plot }, 'land');
    } else this.handlers.go({ x: gx, y: gy, count: 1 }, null);
  }
}
