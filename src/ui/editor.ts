// Editing the village: what a finger does to the draft (src/sim/arrange.ts)
// and what the strip along the bottom offers (`view`, drawn by editstrip.ts).
// No markup here, and nothing reaches the real village before Done.

import type { Point } from '../input/controls';
import type { GameRenderer, Ghost } from '../render/renderer';
import {
  applyLayout, canUndo, drop, fixedBy, freeSpot, isSmall, kindOf, lift, newStep, putAway, spotError, spotsOf, startEdit, undo,
  type Edit, type LayoutProblem, type Spot,
} from '../sim/arrange';
import { BUILDINGS, type BuildingKind } from '../sim/defs';
import { buildingAt, inBounds, type Building, type GameState, type PlaceError } from '../sim/state';

/** What the strip shows. */
export interface EditView {
  /** The pieces put away, by kind, in the order they first went in. */
  tray: { kind: BuildingKind; count: number }[];
  /** The small piece now being painted from the tray. */
  brush: BuildingKind | null;
  /** Sweeping: a finger over paths and small decorations puts them away. */
  sweeping: boolean;
  /** The building tapped last, which can be put away. */
  selected: BuildingKind | null;
  canUndo: boolean;
  /** Cancel was tapped with changes made: a second tap drops them. */
  confirming: boolean;
}

export interface EditorHost {
  renderer: GameRenderer;
  /** Says in short why a piece cannot stand there. */
  refuse(error: PlaceError, kind: BuildingKind): void;
  say(text: string, kind: 'info' | 'bad'): void;
  sound(name: 'place' | 'remove' | 'tap'): void;
  /** A test for ground showing in the free part of the screen as it is now, and the ground in its middle. */
  sight(): (x: number, y: number) => boolean;
  middle(): { x: number; y: number };
  /** True when a point of the stage is over the strip. */
  overStrip(sx: number, sy: number): boolean;
  /** Glides the camera to a piece that needs the player. */
  goTo(b: Building): void;
  /** The strip has something new to show. */
  changed(): void;
  /** Editing is over: the new layout is in place, or the old one stays. */
  close(applied: boolean): void;
}

/** How far (pixels) a finger moves before a press becomes a drag. */
const SLOP = 8;
const CONFIRM_MS = 3000;

type Press =
  | { type: 'move'; id: number }
  | { type: 'hold' }
  | { type: 'sweep' }
  | { type: 'paint' };

/** The piece off the ground: under a finger, or waiting for one. */
interface Hand {
  id: number;
  /** Where it came from, or null for the tray. */
  from: Spot | null;
  /** The tile its corner is over, or null while it is over the strip. */
  at: { x: number; y: number } | null;
  error: PlaceError | null;
  crop: string | null;
}

export class Editor {
  readonly edit: Edit;
  private hand: Hand | null = null;
  private selected: number | null = null;
  private brush: BuildingKind | null = null;
  private sweeping = false;
  private confirmBy = 0;

  private press: Press | null = null;
  private start: Point | null = null;
  private begun = false;
  /** From the finger to the corner of the piece it holds, in tiles. */
  private grip = { x: 0, y: 0 };
  /** The last tile a sweep or a painted row reached. */
  private last: { x: number; y: number } | null = null;
  /** Where the finger is on the stage, for scrolling at the edge. */
  readonly finger = { x: 0, y: 0 };

  constructor(private state: GameState, private host: EditorHost, pickUp?: Building) {
    this.edit = startEdit(state);
    if (!pickUp) return;
    newStep(this.edit);
    this.raise(pickUp.id);
    this.show();
  }

  get view(): EditView {
    const tray = new Map<BuildingKind, number>();
    for (const id of this.edit.tray) {
      if (this.hand?.id === id) continue;
      const kind = kindOf(this.edit.pieces.get(id)!);
      tray.set(kind, (tray.get(kind) ?? 0) + 1);
    }
    const b = this.selected === null ? undefined : this.edit.state.byId.get(this.selected);
    return {
      tray: [...tray].map(([kind, count]) => ({ kind, count })),
      brush: this.brush, sweeping: this.sweeping, selected: b ? kindOf(b) : null,
      canUndo: canUndo(this.edit), confirming: performance.now() < this.confirmBy,
    };
  }

  /** Where the press now moving something began, for scrolling at the edge; null when nothing is on the move. */
  get pushing(): Point | null {
    return this.begun ? this.start : null;
  }

  // ---- The strip's buttons ---------------------------------------------------------

  sweep(): void {
    this.settle();
    this.sweeping = !this.sweeping;
    this.brush = null;
    this.select(null);
  }

  /** A piece in the tray was tapped: a small one is painted from now on, any other goes to the nearest free ground in sight. */
  take(kind: BuildingKind): void {
    this.settle();
    this.select(null);
    this.sweeping = false;
    if (isSmall(kind)) {
      this.brush = this.brush === kind ? null : kind;
      this.host.changed();
      return;
    }
    this.brush = null;
    const id = this.fromTray(kind);
    if (id === null) return;
    const m = this.host.middle();
    const spot = freeSpot(this.edit, id, m.x, m.y, this.host.sight());
    if (!spot) {
      this.host.say('No room for it in sight. Move the map, then tap it again.', 'bad');
      return;
    }
    newStep(this.edit);
    drop(this.edit, id, null, spot.x, spot.y);
    this.host.sound('place');
    this.select(id);
  }

  /** A finger drags a piece out of the tray. */
  pull(kind: BuildingKind, p: Point): void {
    this.settle();
    this.select(null);
    this.brush = null;
    const id = this.fromTray(kind);
    if (id === null) return;
    const def = BUILDINGS[this.edit.pieces.get(id)!.kind];
    newStep(this.edit);
    this.raise(id);
    this.grip = { x: -def.w / 2, y: -def.h / 2 };
    this.press = { type: 'hold' };
    this.start = p;
    this.begun = true;
    this.strokeMove(p);
    this.host.changed();
  }

  putAwaySelected(): void {
    const id = this.selected;
    if (id === null) return;
    newStep(this.edit);
    putAway(this.edit, id);
    this.host.sound('remove');
    this.select(null);
  }

  undo(): void {
    this.settle();
    if (undo(this.edit)) this.host.sound('tap');
    if (this.brush && this.fromTray(this.brush) === null) this.brush = null;
    this.select(null);
  }

  /** Drops every change, after a second tap when there are any. */
  cancel(): void {
    this.settle();
    if (canUndo(this.edit) && performance.now() >= this.confirmBy) {
      this.confirmBy = performance.now() + CONFIRM_MS;
      this.host.say('Tap Cancel again to put everything back as it was.', 'info');
      this.host.changed();
      setTimeout(() => this.host.changed(), CONFIRM_MS + 50);
      return;
    }
    this.host.close(false);
  }

  /** Takes over the new layout, or says what is still in the way. */
  done(): void {
    this.settle();
    const left = this.edit.tray.length;
    if (left > 0) {
      this.host.say(`${left} still put away. Place ${left === 1 ? 'it' : 'them'} first.`, 'bad');
      return;
    }
    const problem: LayoutProblem | null = applyLayout(this.state, spotsOf(this.edit, this.state));
    if (!problem) {
      this.host.close(true);
      return;
    }
    const b = this.edit.state.byId.get(problem.id);
    if (!b) return;
    this.host.refuse(problem.error, kindOf(b));
    this.select(b.id);
    this.host.goTo(b);
  }

  /** Escape, or a right click: lets go of whatever is in hand. */
  release(): void {
    this.press = null;
    this.settle();
    this.brush = null;
    this.sweeping = false;
    this.select(null);
  }

  // ---- Fingers on the map ------------------------------------------------------------

  /** True when the press is for a piece; false leaves it to move the map. */
  strokeStart(p: Point): boolean {
    this.start = p;
    this.begun = false;
    this.last = null;
    this.press = null;
    this.finger.x = p.sx;
    this.finger.y = p.sy;
    if (this.hand) {
      if (!this.nearHand(p)) return false;
      this.grip = { x: this.hand.at!.x - p.gx, y: this.hand.at!.y - p.gy };
      this.press = { type: 'hold' };
      return true;
    }
    if (this.brush) {
      this.press = { type: 'paint' };
      return true;
    }
    const b = this.under(p);
    if (!b || !this.edit.pieces.has(b.id)) return false;
    if (this.sweeping && isSmall(b.kind)) {
      this.press = { type: 'sweep' };
      return true;
    }
    this.grip = { x: b.x - p.gx, y: b.y - p.gy };
    this.press = { type: 'move', id: b.id };
    return true;
  }

  strokeMove(p: Point): void {
    const press = this.press;
    if (!press || !this.start) return;
    this.finger.x = p.sx;
    this.finger.y = p.sy;
    if (!this.begun) {
      if (Math.hypot(p.sx - this.start.sx, p.sy - this.start.sy) < SLOP) return;
      this.begun = true;
      if (press.type === 'move') {
        newStep(this.edit);
        this.raise(press.id);
        this.select(null);
      } else if (press.type !== 'hold') {
        newStep(this.edit);
        this.along(press.type, this.start);
      }
    }
    if (press.type === 'sweep' || press.type === 'paint') {
      this.along(press.type, p);
      return;
    }
    if (!this.hand) return;
    this.hand.at = this.host.overStrip(p.sx, p.sy) ? null
      : { x: Math.round(p.gx + this.grip.x), y: Math.round(p.gy + this.grip.y) };
    this.show();
  }

  strokeEnd(p: Point, cancelled: boolean): void {
    const press = this.press;
    const begun = this.begun;
    this.press = null;
    this.begun = false;
    if (!press) return;
    if (cancelled) {
      // A second finger came down to pinch: whatever was in hand goes back.
      if (begun) this.settle();
      this.host.changed();
      return;
    }
    if (press.type === 'sweep' || press.type === 'paint') {
      if (!begun) {
        newStep(this.edit);
        this.along(press.type, p, true);
      }
      this.host.changed();
      return;
    }
    if (press.type === 'move' && !begun) {
      this.host.sound('tap');
      this.select(press.id);
      return;
    }
    if (begun) this.putDown();
  }

  /** A tap on open ground, or on what cannot move. */
  tap(p: Point): void {
    if (this.hand) {
      const def = BUILDINGS[this.edit.pieces.get(this.hand.id)!.kind];
      const was = this.hand.at;
      this.hand.at = { x: Math.round(p.gx - def.w / 2), y: Math.round(p.gy - def.h / 2) };
      const error = spotError(this.edit, this.hand.id, this.hand.at.x, this.hand.at.y);
      if (!error) {
        this.putDown();
        return;
      }
      this.host.refuse(error, kindOf(this.edit.pieces.get(this.hand.id)!));
      this.hand.at = was;
      this.show();
      return;
    }
    const b = this.under(p);
    const why = b ? fixedBy(this.state, b) : null;
    if (why) this.host.say(why === 'wild' ? '🔒 Wild trees and rocks stay where they grew.' : '🔒 That land is not yours yet.', 'info');
    this.select(null);
  }

  // ---- Pieces ----------------------------------------------------------------------------

  private under(p: Point): Building | null {
    return this.host.renderer.pickBuilding(p.sx, p.sy, this.edit.state).building;
  }

  /** The piece of this kind put away last. */
  private fromTray(kind: BuildingKind): number | null {
    for (let i = this.edit.tray.length - 1; i >= 0; i--) {
      const id = this.edit.tray[i]!;
      if (kindOf(this.edit.pieces.get(id)!) === kind) return id;
    }
    return null;
  }

  /** Takes a piece off the ground, or out of the tray, into the hand. */
  private raise(id: number): void {
    const b = this.edit.pieces.get(id);
    if (!b) return;
    const crop = this.host.renderer.cropKey(this.edit.state, b);
    const from = lift(this.edit, id);
    this.hand = { id, from, at: from ? { x: from.x, y: from.y } : null, error: null, crop };
    this.host.sound('tap');
  }

  /** Lets go of the piece in hand, where it is held: there, or back where it was with the reason, or into the tray over the strip. */
  private putDown(): void {
    const hand = this.hand;
    if (!hand) return;
    this.hand = null;
    if (!hand.at) {
      if (hand.from) {
        // Down again first, so that putting it away is a move from there.
        drop(this.edit, hand.id, hand.from, hand.from.x, hand.from.y);
        putAway(this.edit, hand.id);
        this.host.sound('remove');
      }
      this.show();
      this.host.changed();
      return;
    }
    const error = drop(this.edit, hand.id, hand.from, hand.at.x, hand.at.y);
    if (error) this.host.refuse(error, kindOf(this.edit.pieces.get(hand.id)!));
    else this.host.sound('place');
    this.show();
    this.select(this.edit.state.byId.has(hand.id) ? hand.id : null);
  }

  /** Puts whatever is in hand back where it came from. */
  private settle(): void {
    const hand = this.hand;
    this.hand = null;
    this.press = null;
    this.begun = false;
    if (hand?.from) drop(this.edit, hand.id, hand.from, hand.from.x, hand.from.y);
    this.show();
  }

  private nearHand(p: Point): boolean {
    const hand = this.hand!;
    if (!hand.at) return false;
    const def = BUILDINGS[this.edit.pieces.get(hand.id)!.kind];
    const r = this.host.renderer;
    const c = r.groundToScreen(hand.at.x + def.w / 2, hand.at.y + def.h / 2, 0.8);
    const corner = r.groundToScreen(hand.at.x + def.w, hand.at.y + def.h);
    return Math.hypot(p.sx - c.x, p.sy - c.y) < Math.max(34, Math.abs(corner.y - c.y) + 12);
  }

  /** Sweeps up, or paints, every tile from the last one to the finger: a fast finger skips none. */
  private along(what: 'sweep' | 'paint', p: Point, only = false): void {
    const x = Math.floor(p.gx);
    const y = Math.floor(p.gy);
    const from = this.last;
    if (from?.x === x && from.y === y) return;
    this.last = { x, y };
    const n = from ? Math.max(Math.abs(x - from.x), Math.abs(y - from.y)) : 1;
    for (let i = 1; i <= n; i++) {
      const tx = from ? Math.round(from.x + ((x - from.x) * i) / n) : x;
      const ty = from ? Math.round(from.y + ((y - from.y) * i) / n) : y;
      if (what === 'sweep') this.sweepUp(tx, ty, only ? p : null);
      else if (!this.paint(tx, ty, only)) return;
    }
  }

  private sweepUp(x: number, y: number, tapped: Point | null): void {
    // A tap means what shows under the finger (the top of a lamp); a sweep, the ground it passes.
    const b = tapped ? this.under(tapped) : inBounds(x, y) ? buildingAt(this.edit.state, x, y) : null;
    if (!b || !isSmall(b.kind) || !putAway(this.edit, b.id)) return;
    this.host.sound('remove');
    this.host.changed();
  }

  /** Lays one piece of the brush. False when the tray has no more. */
  private paint(x: number, y: number, only: boolean): boolean {
    const id = this.brush && this.fromTray(this.brush);
    if (!id) return false;
    const error = drop(this.edit, id, null, x, y);
    if (error) {
      if (only) this.host.refuse(error, this.brush!);
      return true;
    }
    this.host.sound('place');
    if (this.fromTray(this.brush!) === null) this.brush = null;
    this.host.changed();
    return true;
  }

  private select(id: number | null): void {
    this.selected = id;
    this.confirmBy = 0;
    this.host.renderer.setSelection(id === null ? null : this.edit.state.byId.get(id) ?? null);
    this.host.changed();
  }

  /** Shows the piece in hand over the ground: green where it fits, red where it does not. */
  private show(): void {
    const hand = this.hand;
    let ghost: Ghost | null = null;
    if (hand?.at) {
      const b = this.edit.pieces.get(hand.id)!;
      hand.error = spotError(this.edit, hand.id, hand.at.x, hand.at.y);
      ghost = { kind: b.kind, x: hand.at.x, y: hand.at.y, valid: !hand.error, lifted: true, crop: hand.crop };
    }
    this.host.renderer.setGhost(ghost);
  }
}
