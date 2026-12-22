// The village map: the whole valley on one small card, drawn from the game
// state, to see where things are and go there. It is turned the way the camera
// looks, so up on the map is up on the screen and the camera's frame is a
// plain rectangle.
//
// The land is painted only while the card is open and something on it changed;
// the camera's frame over it is an element of its own, moved without painting.

import { ICONS_FILE, iconIndex, withIcons } from '../icons';
import { isDecoration } from '../sim/categories';
import {
  BUILDINGS, FAMILY_COLORS, MAP_H, MAP_W, NEED_INFO, PLOT_COUNT, familyOf, type Region,
} from '../sim/defs';
import { places, type Place, type PlaceKind } from '../sim/places';
import { landError, plotOfTile, plotRect, regionAt, townHall, type GameState } from '../sim/state';
import { stage } from './stage';

const SQRT3 = Math.sqrt(3);

/** Where the map's tiles lie on the card: pixels a tile moves sideways, and the corner of the box round it. */
export interface MapFit {
  unit: number;
  left: number;
  top: number;
}

/** The map as large as fits a `width` × `height` box, in its middle. */
export function fitMap(width: number, height: number): MapFit {
  const unit = Math.min(width, height * SQRT3) / (MAP_W + MAP_H);
  return { unit, left: (width - unit * (MAP_W + MAP_H)) / 2, top: (height - (unit * (MAP_W + MAP_H)) / SQRT3) / 2 };
}

/** Where ground point (x, y) shows on the card. */
export function toCard(fit: MapFit, x: number, y: number): { x: number; y: number } {
  return { x: fit.left + (x - y + MAP_H) * fit.unit, y: fit.top + ((x + y) * fit.unit) / SQRT3 };
}

/** The ground point at a point on the card, which can lie off the map. */
export function fromCard(fit: MapFit, x: number, y: number): { x: number; y: number } {
  const across = (x - fit.left) / fit.unit - MAP_H;
  const down = ((y - fit.top) * SQRT3) / fit.unit;
  return { x: (across + down) / 2, y: (down - across) / 2 };
}

/** The size on the card of what a screen of `width` × `height` pixels shows at a zoom of `span`. */
export function frameSize(fit: MapFit, span: number, width: number, height: number): { w: number; h: number } {
  const scale = (span / Math.min(width, height)) * Math.SQRT2 * fit.unit;
  return { w: width * scale, h: height * scale };
}

/** What a player can ask the map for: a kind of place, the goal's, or home. */
export type MapGoal = PlaceKind | 'goal' | 'hall';

export interface MapHandlers {
  /** Go to a place (gliding there), or to a bare point of ground. */
  go(place: Place, kind: MapGoal | null): void;
  /** A finger dragging over the map: show this point now. */
  look(x: number, y: number): void;
  /** Where the current goal is, or null when it has no place on the map. */
  goal(): Place | null;
  /** The player wants to rearrange the village. */
  edit(): void;
  click(): void;
}

/** The buttons in the corners of the card, each shown only while there is something to go to. */
const CHIPS: { kind: MapGoal; icon: string; name: string; corner: 'tl' | 'bl' | 'br' }[] = [
  { kind: 'goal', icon: '🎯', name: 'Goal', corner: 'tl' },
  { kind: 'ready', icon: '🧺', name: 'Ready to collect', corner: 'tl' },
  { kind: 'stuck', icon: '📦', name: 'Waiting for room in the storehouse', corner: 'tl' },
  { kind: 'hall', icon: '🏛️', name: 'Town hall', corner: 'bl' },
  { kind: 'home', icon: '🙁', name: 'Homes missing something', corner: 'bl' },
  { kind: 'land', icon: '🪙', name: 'Land for sale', corner: 'br' },
  { kind: 'caravan', icon: '🐫', name: 'Caravan', corner: 'br' },
  { kind: 'merchant', icon: '🧳', name: 'Merchant', corner: 'br' },
];

/** Pins drawn on the map, the first ones first where they would lie on each other. */
const PINS: { kind: MapGoal; most: number }[] = [
  { kind: 'hall', most: 1 }, { kind: 'goal', most: 1 }, { kind: 'caravan', most: 1 }, { kind: 'stuck', most: 2 },
  { kind: 'home', most: 2 }, { kind: 'ready', most: 3 }, { kind: 'merchant', most: 1 },
];
const PIN = 9;
/** A finger this near a pin (pixels) means the pin. */
const PIN_REACH = 16;

const REGION_ICONS: [string, number, number][] = [
  ['⛰️', MAP_W / 2, 6], ['🌊', MAP_W - 6, MAP_H / 2], ['🌲', MAP_W / 2, MAP_H - 6], ['🐫', 6, MAP_H / 2],
];
/** Ground colours by region: the player's own land, and wild land. */
const GROUND: Record<Region, [number, number]> = {
  valley: [0xa8d468, 0x7fae5c],
  hills: [0xb9bd98, 0x8e9a7c],
  river: [0x9fcf86, 0x74a673],
  forest: [0x86b85e, 0x58894f],
  road: [0xcdbf82, 0x9f9c68],
};
const WATER = 0x58b9dc;
const PATH = 0xe7cd9b;
const css = (hex: number): string => `#${hex.toString(16).padStart(6, '0')}`;

interface Pin {
  x: number;
  y: number;
  kind: MapGoal;
  place: Place;
}

export class VillageMap {
  private root = document.createElement('section');
  private canvas = document.createElement('canvas');
  private frame = document.createElement('i');
  private icons = new Image();
  /** One pixel a tile: the ground, stretched onto the card. */
  private tiles = document.createElement('canvas');
  private fit: MapFit = { unit: 1, left: 0, top: 0 };
  private pins: Pin[] = [];
  private found: Partial<Record<MapGoal, Place[]>> = {};
  /** Which of several places a chip goes to next. */
  private turn: Partial<Record<MapGoal, number>> = {};
  private chips = new Map<MapGoal, HTMLButtonElement>();
  private paintKey = '';
  private state: GameState | null = null;
  private shown = { x: NaN, z: NaN, span: NaN };
  private lookedAt = 0;

  constructor(ui: HTMLElement, baseUrl: string, private handlers: MapHandlers) {
    this.root.id = 'map';
    this.root.hidden = true;
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Village map');
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', 'The valley from above. Tap a place to go there.');
    this.frame.className = 'frame';
    const view = document.createElement('div');
    view.className = 'view';
    view.append(this.canvas, this.frame);
    this.root.append(view);
    for (const corner of ['tl', 'bl', 'br']) {
      const group = document.createElement('div');
      group.className = `chips ${corner}`;
      for (const chip of CHIPS) {
        if (chip.corner !== corner) continue;
        const button = document.createElement('button');
        button.dataset.map = chip.kind;
        button.innerHTML = `${withIcons(chip.icon)}<b></b>`;
        this.chips.set(chip.kind, button);
        group.append(button);
      }
      this.root.append(group);
    }
    const close = document.createElement('button');
    close.className = 'close';
    close.setAttribute('aria-label', 'Close');
    close.textContent = '✕';
    this.root.append(close);
    const edit = document.createElement('button');
    edit.className = 'edit';
    edit.setAttribute('aria-label', 'Edit the village');
    edit.title = 'Edit the village';
    edit.innerHTML = withIcons('🔨');
    this.root.append(edit);
    ui.append(this.root);

    this.icons.src = baseUrl + ICONS_FILE;
    this.icons.addEventListener('load', () => { this.paintKey = ''; });
    this.tiles.width = MAP_W;
    this.tiles.height = MAP_H;

    this.root.addEventListener('click', (e) => {
      const button = (e.target as Element).closest('button');
      if (!button) return;
      handlers.click();
      if (button === close) this.close();
      else if (button === edit) {
        this.close();
        handlers.edit();
      }
      else this.visit(button.dataset.map as MapGoal);
    });
    this.listen();
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(state: GameState): void {
    this.root.hidden = false;
    this.paintKey = '';
    this.shown.span = NaN;
    this.lookedAt = 0;
    this.update(state);
  }

  close(): void {
    this.root.hidden = true;
  }

  /** Paints what changed. Call a few times a second; does nothing while closed. */
  update(state: GameState): void {
    const now = performance.now();
    if (this.root.hidden || now - this.lookedAt < 300) return;
    this.lookedAt = now;
    this.state = state;
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    if (!width || !height) return;
    const found: typeof this.found = places(state);
    const goal = this.handlers.goal();
    const hall = townHall(state);
    found.goal = goal ? [goal] : [];
    found.hall = hall ? [{ x: hall.x + BUILDINGS[hall.kind].w / 2, y: hall.y + BUILDINGS[hall.kind].h / 2, count: 1 }] : [];
    this.found = found;

    let key = `${width}x${height}|${state.rev}|${state.waterRev}|${state.era}`;
    for (const { kind, name } of CHIPS) {
      const list = found[kind]!;
      key += `|${kind}`;
      for (const p of list) key += `${p.x.toFixed(1)},${p.y.toFixed(1)},${p.need ?? ''};`;
      const chip = this.chips.get(kind)!;
      let count = 0;
      for (const p of list) count += p.count;
      const label = count > 1 ? `${name}: ${count}` : name;
      if (chip.hidden !== (count === 0)) chip.hidden = count === 0;
      if (chip.getAttribute('aria-label') === label) continue;
      chip.setAttribute('aria-label', label);
      chip.title = label;
      chip.lastElementChild!.textContent = count > 1 ? String(count) : '';
    }
    if (key === this.paintKey) return;
    this.paintKey = key;
    this.fit = fitMap(width, height);
    this.paint(state, width, height);
  }

  /** Moves the camera's frame. Call every frame: it writes only when the camera moved. */
  follow(view: { x: number; z: number; span: number }): void {
    if (this.root.hidden) return;
    const s = this.shown;
    if (view.x === s.x && view.z === s.z && view.span === s.span) return;
    s.x = view.x;
    s.z = view.z;
    s.span = view.span;
    const size = frameSize(this.fit, view.span, stage.width, stage.height);
    const at = toCard(this.fit, view.x, view.z);
    this.frame.style.width = `${size.w.toFixed(1)}px`;
    this.frame.style.height = `${size.h.toFixed(1)}px`;
    this.frame.style.transform = `translate(${(at.x - size.w / 2).toFixed(1)}px, ${(at.y - size.h / 2).toFixed(1)}px)`;
  }

  /** Goes to the next place of a kind, and puts the map away. */
  private visit(kind: MapGoal): void {
    const list = this.found[kind] ?? [];
    if (!list.length) return;
    const n = (this.turn[kind] ?? 0) % list.length;
    this.turn[kind] = n + 1;
    this.close();
    this.handlers.go(list[n]!, kind);
  }

  /** A tap goes there; a drag moves the camera along under the finger. */
  private listen(): void {
    let id = -1;
    let dragging = false;
    const from = { x: 0, y: 0 };
    const at = { x: 0, y: 0 };
    const ground = (e: PointerEvent): { x: number; y: number; cx: number; cy: number } => {
      const box = stage.rect(this.canvas.getBoundingClientRect());
      stage.fromPage(e.clientX, e.clientY, at);
      const cx = at.x - box.left;
      const cy = at.y - box.top;
      const g = fromCard(this.fit, cx, cy);
      return { x: Math.min(MAP_W, Math.max(0, g.x)), y: Math.min(MAP_H, Math.max(0, g.y)), cx, cy };
    };
    this.canvas.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      id = e.pointerId;
      dragging = false;
      this.canvas.setPointerCapture(id);
      stage.fromPage(e.clientX, e.clientY, from);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      const g = ground(e);
      if (!dragging && Math.hypot(at.x - from.x, at.y - from.y) < 8) return;
      dragging = true;
      this.handlers.look(g.x, g.y);
    });
    this.canvas.addEventListener('pointerup', (e) => {
      if (e.pointerId !== id) return;
      id = -1;
      if (dragging || !this.state) return;
      const g = ground(e);
      this.handlers.click();
      this.close();
      let pin: Pin | null = null;
      let best = PIN_REACH;
      for (const p of this.pins) {
        const d = Math.hypot(p.x - g.cx, p.y - g.cy);
        if (d < best) {
          best = d;
          pin = p;
        }
      }
      if (pin) {
        this.handlers.go(pin.place, pin.kind);
        return;
      }
      const plot = plotOfTile(Math.min(MAP_W - 1, Math.floor(g.x)), Math.min(MAP_H - 1, Math.floor(g.y)));
      if (landError(this.state, plot) === null) {
        const r = plotRect(plot);
        this.handlers.go({ x: r.x + r.w / 2, y: r.y + r.h / 2, count: 1, plot }, 'land');
      } else this.handlers.go({ x: g.x, y: g.y, count: 1 }, null);
    });
    this.canvas.addEventListener('pointercancel', () => { id = -1; });
  }

  private paint(state: GameState, width: number, height: number): void {
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
    const ctx = this.canvas.getContext('2d')!;
    const { unit } = this.fit;

    // The ground, a pixel a tile.
    const flat = this.tiles.getContext('2d')!;
    const image = flat.createImageData(MAP_W, MAP_H);
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        const i = y * MAP_W + x;
        const owned = state.owned[plotOfTile(x, y)] === 1;
        let hex = state.water[i] ? WATER : GROUND[regionAt(x, y)][owned ? 0 : 1];
        const kind = state.grid[i] ? state.byId.get(state.grid[i]!)?.kind : undefined;
        let shade = 1;
        if (kind === 'road') hex = PATH;
        else if (kind && (kind.startsWith('tree_') || kind === 'bush')) shade = 0.82;
        else if (kind === 'rock' || kind === 'outcrop') hex = 0xb4b2a6;
        image.data[i * 4] = (hex >> 16) * shade;
        image.data[i * 4 + 1] = ((hex >> 8) & 255) * shade;
        image.data[i * 4 + 2] = (hex & 255) * shade;
        image.data[i * 4 + 3] = 255;
      }
    }
    flat.putImageData(image, 0, 0);

    // From here on one unit is a tile, laid down the way the camera sees it.
    const across = unit * ratio;
    const down = across / SQRT3;
    ctx.setTransform(across, down, -across, down, (this.fit.left + MAP_H * unit) * ratio, this.fit.top * ratio);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.tiles, 0, 0);

    // Land for sale, and the edge of the village's own land.
    for (const p of this.found.land ?? []) {
      const r = plotRect(p.plot!);
      ctx.fillStyle = '#ffd34d66';
      ctx.fillRect(r.x + 0.6, r.y + 0.6, r.w - 1.2, r.h - 1.2);
      ctx.strokeStyle = '#ffe07a';
      ctx.lineWidth = 0.9;
      ctx.strokeRect(r.x + 0.9, r.y + 0.9, r.w - 1.8, r.h - 1.8);
    }
    ctx.strokeStyle = '#fff8dc';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    for (let plot = 0; plot < PLOT_COUNT; plot++) {
      if (!state.owned[plot]) continue;
      const r = plotRect(plot);
      const wild = (x: number, y: number): boolean => x < 0 || y < 0 || x >= MAP_W || y >= MAP_H || !state.owned[plotOfTile(x, y)];
      const x1 = r.x + r.w;
      const y1 = r.y + r.h;
      if (wild(r.x, r.y - 1)) { ctx.moveTo(r.x, r.y); ctx.lineTo(x1, r.y); }
      if (wild(r.x, y1)) { ctx.moveTo(r.x, y1); ctx.lineTo(x1, y1); }
      if (wild(r.x - 1, r.y)) { ctx.moveTo(r.x, r.y); ctx.lineTo(r.x, y1); }
      if (wild(x1, r.y)) { ctx.moveTo(x1, r.y); ctx.lineTo(x1, y1); }
    }
    ctx.stroke();

    const far: { x: number; y: number; color: number }[] = [];
    // Buildings in their family's colour, with a little wall under each so they stand off the ground.
    for (const b of state.buildings) {
      const def = BUILDINGS[b.kind];
      if (def.flat || b.id < state.wildBelow) continue;
      const family = familyOf(b.construction?.kind ?? b.kind);
      const color = family ? FAMILY_COLORS[family] : undefined;
      if (color === undefined || (isDecoration(b.kind) && def.w * def.h < 4)) continue;
      if (b.kind === 'field') {
        ctx.fillStyle = '#c99b3f';
        ctx.fillRect(b.x + 0.1, b.y + 0.1, def.w - 0.2, def.h - 0.2);
        continue;
      }
      // The quarry, the docks and the stop stand alone far out: a dot that shows.
      if (regionAt(b.x, b.y) !== 'valley' && !isDecoration(b.kind)) {
        far.push({ x: b.x + def.w / 2, y: b.y + def.h / 2, color });
        continue;
      }
      ctx.fillStyle = '#4a2f1ca0';
      ctx.fillRect(b.x + 0.25, b.y + 0.25, def.w, def.h);
      ctx.fillStyle = css(color);
      ctx.fillRect(b.x - 0.25, b.y - 0.25, def.w, def.h);
    }

    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    for (const b of far) {
      const p = toCard(this.fit, b.x, b.y);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = css(b.color);
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = '#fff6da';
      ctx.stroke();
    }
    this.pins.length = 0;
    for (const { kind, most } of PINS) {
      for (const place of (this.found[kind] ?? []).slice(0, most)) {
        const p = toCard(this.fit, place.x, place.y);
        if (this.pins.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < PIN * 1.7)) continue;
        this.pins.push({ x: p.x, y: p.y, kind, place });
      }
    }
    for (const [icon, x, y] of REGION_ICONS) {
      const p = toCard(this.fit, x, y);
      if (!this.pins.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 20)) this.icon(ctx, icon, p.x, p.y, 17);
    }
    // The first pins last, so they lie on top.
    for (let i = this.pins.length - 1; i >= 0; i--) this.pin(ctx, this.pins[i]!);
  }

  private pin(ctx: CanvasRenderingContext2D, pin: Pin): void {
    const icon = pin.place.need ? NEED_INFO[pin.place.need].emoji : CHIPS.find((c) => c.kind === pin.kind)!.icon;
    ctx.beginPath();
    ctx.arc(pin.x, pin.y, PIN, 0, Math.PI * 2);
    ctx.fillStyle = pin.kind === 'stuck' ? '#ffc9b8' : '#fff6da';
    ctx.shadowColor = '#2a180c99';
    ctx.shadowBlur = 3;
    ctx.shadowOffsetY = 1;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = '#8a5426';
    ctx.stroke();
    this.icon(ctx, icon, pin.x, pin.y, 13);
  }

  private icon(ctx: CanvasRenderingContext2D, symbol: string, x: number, y: number, size: number): void {
    if (!this.icons.complete || !this.icons.naturalWidth) return;
    const tile = iconIndex(symbol);
    const side = this.icons.naturalWidth / 10;
    ctx.drawImage(this.icons, (tile % 10) * side, Math.floor(tile / 10) * side, side, side, x - size / 2, y - size / 2, size, size);
  }
}
