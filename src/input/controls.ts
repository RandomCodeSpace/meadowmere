// Touch and mouse handling: one finger pans or performs a game action,
// two fingers pan and zoom, the mouse wheel zooms.

import type { GameRenderer } from '../render/renderer';
import { stage } from '../ui/stage';

export interface Point {
  /** Ground position in tile units. */
  gx: number;
  gy: number;
  /** Position on the stage (the landscape game screen) in CSS pixels. */
  sx: number;
  sy: number;
}

export interface ControlHandlers {
  /**
   * A finger went down. Return true to treat the drag as a game action
   * (placing, sweeping across fields); false lets it pan the map.
   */
  strokeStart(p: Point): boolean;
  strokeMove(p: Point): void;
  /** `cancelled` when a second finger turned the gesture into a pinch. */
  strokeEnd(p: Point, cancelled: boolean): void;
  /** A press and release without dragging. */
  tap(p: Point): void;
  /** A second tap at the same place straight after the first (which was already acted on, without waiting). */
  doubleTap(p: Point): void;
  /** Mouse moved with no button held (desktop only); null when it leaves. */
  hover(p: Point | null): void;
  /** Any press, used to unlock sound on the first touch. */
  press(): void;
  /** A right click or Escape (desktop only): put the tool away, or close what is open. */
  cancel(): void;
  /** The player manually panned, pinched or scrolled the camera. */
  cameraMove?(): void;
  /** True while the camera is up over the whole world: fingers do not move it, and pinching in is a tap there. */
  world(): boolean;
}

const TAP_SLOP = 9;
const FRICTION = 6;
/** How soon after a tap, and how near it, another makes a double tap. */
export const DOUBLE_TAP_MS = 280;
export const DOUBLE_TAP_SLOP = 24;

type Mode = 'idle' | 'pending' | 'pan' | 'stroke' | 'pinch';

export class Controls {
  private pointers = new Map<number, { x: number; y: number }>();
  private mode: Mode = 'idle';
  private startX = 0;
  private startY = 0;
  private anchor = { x: 0, y: 0 };
  private velocity = { x: 0, z: 0 };
  private lastMoveTime = 0;
  private pinchDistance = 1;
  private pinchSpan = 1;
  private lastTap = { time: -Infinity, x: 0, y: 0 };
  /** Scratch for turning page positions into stage positions. */
  private at = { x: 0, y: 0 };

  constructor(private canvas: HTMLCanvasElement, private renderer: GameRenderer, private handlers: ControlHandlers) {
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onUp);
    canvas.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'mouse' && this.pointers.size === 0) handlers.hover(null);
    });
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    // A right click (desktop) puts the tool away instead of opening the browser's menu.
    // The press itself does it (onDown); the menu event covers a Control-click on a Mac,
    // which presses the main button, and is skipped when the press already did.
    canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (performance.now() - this.cancelledAt < 600) return;
      this.cancel();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      this.cancel();
    });
    // Stop Safari from zooming or scrolling the page itself.
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
      document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
    }
    document.addEventListener('touchmove', (e) => {
      if (e.target === canvas) e.preventDefault();
    }, { passive: false });
    // A finger that was down when the game went to the background may never
    // report lifting; forget every touch so the next one starts clean.
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.reset();
    });
    window.addEventListener('blur', () => this.reset());
  }

  /** True while a touch/drag is held or the camera is coasting with inertia. */
  get moving(): boolean {
    return this.pointers.size > 0 || Math.hypot(this.velocity.x, this.velocity.z) > 0.05;
  }

  /** When a right click last put things away (performance.now()). */
  private cancelledAt = -Infinity;

  /** A right click or Escape: drop the gesture in progress and let the game put the tool away. */
  private cancel(): void {
    this.cancelledAt = performance.now();
    this.reset();
    this.handlers.cancel();
  }

  /** Abandons whatever gesture is in progress. */
  reset(): void {
    if (this.mode === 'stroke') this.handlers.strokeEnd(this.point(this.startX, this.startY), true);
    this.pointers.clear();
    this.mode = 'idle';
    this.velocity.x = this.velocity.z = 0;
  }

  /**
   * A page position (clientX/clientY) as a game point. The canvas fills the
   * stage from its corner, so a stage position is a canvas position; on an
   * upright screen the stage is turned, and this turns the finger with it.
   */
  private point(x: number, y: number): Point {
    const s = stage.fromPage(x, y, this.at);
    const g = this.renderer.screenToGround(s.x, s.y);
    return { gx: g.x, gy: g.y, sx: s.x, sy: s.y };
  }

  private onDown = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button === 2) {
      this.cancel();
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    this.canvas.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.handlers.press();
    this.velocity.x = this.velocity.z = 0;

    if (this.pointers.size === 1) {
      const p = this.point(e.clientX, e.clientY);
      this.startX = e.clientX;
      this.startY = e.clientY;
      this.anchor = { x: p.gx, y: p.gy };
      this.lastMoveTime = performance.now();
      this.mode = this.handlers.strokeStart(p) ? 'stroke' : 'pending';
    } else if (this.pointers.size === 2) {
      if (this.mode === 'stroke') this.handlers.strokeEnd(this.point(e.clientX, e.clientY), true);
      this.beginPinch();
    }
  };

  private beginPinch(): void {
    const [a, b] = [...this.pointers.values()];
    if (!a || !b) return;
    this.mode = 'pinch';
    this.pinchDistance = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
    this.pinchSpan = this.renderer.view.span;
    const mid = this.point((a.x + b.x) / 2, (a.y + b.y) / 2);
    this.anchor = { x: mid.gx, y: mid.gy };
  }

  /** Moves the view so that `anchor` sits under the given screen point. */
  private pin(clientX: number, clientY: number): void {
    if (this.handlers.world()) return;
    this.handlers.cameraMove?.();
    const p = this.point(clientX, clientY);
    const view = this.renderer.view;
    const beforeX = view.x;
    const beforeZ = view.z;
    view.x += this.anchor.x - p.gx;
    view.z += this.anchor.y - p.gy;
    this.renderer.applyView();
    const now = performance.now();
    const dt = Math.max(1, now - this.lastMoveTime) / 1000;
    this.lastMoveTime = now;
    // Smoothed speed of the map under the finger, for the glide after release.
    this.velocity.x += ((view.x - beforeX) / dt - this.velocity.x) * 0.5;
    this.velocity.z += ((view.z - beforeZ) / dt - this.velocity.z) * 0.5;
  }

  private onMove = (e: PointerEvent): void => {
    const tracked = this.pointers.get(e.pointerId);
    if (!tracked) {
      if (e.pointerType === 'mouse') this.handlers.hover(this.point(e.clientX, e.clientY));
      return;
    }
    tracked.x = e.clientX;
    tracked.y = e.clientY;

    switch (this.mode) {
      case 'pending':
        if (Math.hypot(e.clientX - this.startX, e.clientY - this.startY) > TAP_SLOP) {
          this.mode = 'pan';
          this.pin(e.clientX, e.clientY);
        }
        break;
      case 'pan':
        this.pin(e.clientX, e.clientY);
        break;
      case 'stroke':
        this.handlers.strokeMove(this.point(e.clientX, e.clientY));
        break;
      case 'pinch': {
        const [a, b] = [...this.pointers.values()];
        if (!a || !b) break;
        const distance = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
        if (this.handlers.world()) {
          if (distance > this.pinchDistance * 1.2) {
            this.pinchDistance = Infinity;
            this.handlers.tap(this.point((a.x + b.x) / 2, (a.y + b.y) / 2));
          }
          break;
        }
        this.renderer.view.span = (this.pinchSpan * this.pinchDistance) / distance;
        this.renderer.applyView();
        this.pin((a.x + b.x) / 2, (a.y + b.y) / 2);
        break;
      }
    }
  };

  private onUp = (e: PointerEvent): void => {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.delete(e.pointerId);
    const p = this.point(e.clientX, e.clientY);
    const cancelled = e.type === 'pointercancel';

    if (this.mode === 'pinch') {
      if (this.pointers.size >= 2) {
        // A third finger lifted: keep pinching with the two that remain.
        this.beginPinch();
        return;
      }
      const [rest] = [...this.pointers.values()];
      if (rest) {
        // One finger is still down: carry on panning from where it is.
        const here = this.point(rest.x, rest.y);
        this.anchor = { x: here.gx, y: here.gy };
        this.mode = 'pan';
      } else {
        this.mode = 'idle';
      }
      this.velocity.x = this.velocity.z = 0;
      return;
    }

    if (this.mode === 'stroke') this.handlers.strokeEnd(p, cancelled);
    else if (this.mode === 'pending' && !cancelled) this.tapped(p, e.timeStamp);
    else if (this.mode === 'pan' && performance.now() - this.lastMoveTime > 80) {
      // The finger rested before lifting: no glide.
      this.velocity.x = this.velocity.z = 0;
    }
    if (this.pointers.size === 0) this.mode = 'idle';
  };

  /** `now` is when the finger tapped, not when the game got to it: a busy moment between two quick taps must not part them. */
  private tapped(p: Point, now: number): void {
    const last = this.lastTap;
    const twice = now - last.time < DOUBLE_TAP_MS && Math.hypot(p.sx - last.x, p.sy - last.y) < DOUBLE_TAP_SLOP;
    last.time = twice ? -Infinity : now;
    last.x = p.sx;
    last.y = p.sy;
    if (twice) this.handlers.doubleTap(p);
    else this.handlers.tap(p);
  }

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    if (this.handlers.world()) {
      if (e.deltaY < 0) this.handlers.tap(this.point(e.clientX, e.clientY));
      return;
    }
    this.handlers.press();
    this.handlers.cameraMove?.();
    const p = this.point(e.clientX, e.clientY);
    this.anchor = { x: p.gx, y: p.gy };
    // Trackpad pinches arrive as ctrl+wheel with small deltas.
    const strength = e.ctrlKey ? 0.012 : 0.0016;
    this.renderer.view.span *= Math.exp(e.deltaY * strength);
    this.renderer.applyView();
    this.lastMoveTime = performance.now();
    this.pin(e.clientX, e.clientY);
    this.velocity.x = this.velocity.z = 0;
  };

  /** Call once per frame: glides the map after a flick. */
  update(dt: number): void {
    if (this.mode !== 'idle') return;
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    if (speed < 0.05) return;
    const view = this.renderer.view;
    view.x += this.velocity.x * dt;
    view.z += this.velocity.z * dt;
    const decay = Math.exp(-FRICTION * dt);
    this.velocity.x *= decay;
    this.velocity.z *= decay;
    this.renderer.applyView();
  }
}
