// The hand that teaches the stroke: it presses down on the first of a few
// fields side by side and slides over them, twice and slowly, with a ring, a
// soft trail and a few words. When it comes is decided in src/sim/stroke.ts
// and guide.ts; here is how it moves. Loaded with the strips (panels.ts).

import { icon } from '../icons';
import { stage } from './stage';

/** Times it slides over the fields in one showing. */
export const SLIDES = 2;
/** Seconds: to press down, from the middle of one field to the next, to lift, and before it begins again. */
const PRESS = 0.6;
const EACH = 0.7;
const LEAST = 1.5;
const MOST = 3;
const LIFT = 0.45;
const REST = 0.5;
/** How long the still picture stands that takes its place for a player who asks for less motion. */
const STILL = 6;

export interface Look {
  /** How many slides are done. */
  done: number;
  /** The way over the fields, 0 to 1. */
  along: number;
  /** 0 the finger is over the field, 1 it is down on it. */
  down: number;
  /** How much of the hand shows, and of its trail. */
  seen: number;
  trail: number;
  over: boolean;
}

const part = (t: number, from: number, seconds: number): number => Math.min(1, Math.max(0, (t - from) / seconds));
const soft = (v: number): number => v * v * (3 - 2 * v);

/** How the hand looks `t` seconds into a showing over so many fields. `still`: it does not move. */
export function lookAt(t: number, fields: number, still: boolean, out: Look): Look {
  if (still) {
    out.done = Math.min(SLIDES, Math.floor((t / STILL) * SLIDES));
    out.along = 0;
    out.down = out.seen = out.trail = 1;
    out.over = t >= STILL;
    return out;
  }
  const move = Math.min(MOST, Math.max(LEAST, (fields - 1) * EACH));
  const whole = PRESS + move + LIFT + REST;
  const slide = Math.floor(t / whole);
  const at = t - slide * whole;
  const lifted = part(at, PRESS + move, LIFT);
  out.done = Math.min(SLIDES, slide + (at >= PRESS + move ? 1 : 0));
  out.along = soft(part(at, PRESS, move));
  out.down = soft(part(at, PRESS * 0.4, PRESS * 0.6)) * (1 - lifted);
  out.seen = part(at, 0, PRESS * 0.4) * (1 - lifted);
  out.trail = 1 - lifted;
  // No rest after the last.
  out.over = slide >= SLIDES || (slide === SLIDES - 1 && lifted === 1);
  return out;
}

interface Projector {
  groundToScreen(x: number, y: number, height?: number, out?: { x: number; y: number }): { x: number; y: number };
}
export interface Box { left: number; top: number; right: number; bottom: number }

/** How far the words stay from the middle of the fields: over them, under them with the hand between, or beside them. */
const OVER = 30;
const UNDER = 52;
const BESIDE = 44;
/** Room round the trail for its width, its soft edge and the arrow. */
const ROOM = 16;

export class SlideHand {
  private root = document.createElement('div');
  private finger: HTMLElement;
  private ring: HTMLElement;
  private hand: HTMLElement;
  private tip: HTMLElement;
  private trail: SVGSVGElement;
  private line: SVGPolylineElement;
  /** The golden rim of the trail: in snow the pale line alone is lost over the ripe corn. */
  private edge: SVGPolylineElement;
  private arrow: SVGPolylineElement;
  private spots: readonly { x: number; y: number }[] = [];
  /** Where they are on the stage: x, y, x, y and so on. */
  private at: number[] = [];
  private still = false;
  private from = 0;
  private wide = 0;
  private high = 0;
  private look: Look = { done: 0, along: 0, down: 0, seen: 0, trail: 0, over: false };
  private point = { x: 0, y: 0 };
  /** Where the words stand: the signs over the village keep off them. */
  readonly words: Box = { left: 0, top: 0, right: 0, bottom: 0 };

  /** `free`: nothing of the interface is in this box. */
  constructor(parent: HTMLElement, private free: (box: Box) => boolean) {
    this.root.id = 'slide';
    this.root.hidden = true;
    this.root.setAttribute('aria-hidden', 'true');
    this.root.innerHTML = '<svg><polyline class="edge" pathLength="1"/><polyline class="line" pathLength="1"/><polyline class="arrow"/></svg>'
      + `<div class="finger"><i class="ring"></i><span class="hand">${icon('glove')}</span></div><div class="tip"></div>`;
    const find = <T extends Element>(what: string): T => this.root.querySelector<T>(what)!;
    this.trail = find('svg');
    this.line = find('.line');
    this.edge = find('.edge');
    this.arrow = find('.arrow');
    this.finger = find('.finger');
    this.ring = find('.ring');
    this.hand = find('.hand');
    this.tip = find('.tip');
    parent.append(this.root);
  }

  /** Begins a showing over these points of the ground. */
  begin(spots: readonly { x: number; y: number }[], words: string, still: boolean, now: number): void {
    this.spots = spots;
    this.at.length = 0;
    this.still = still;
    this.from = now;
    this.tip.textContent = words;
    this.root.classList.toggle('still', still);
    this.root.hidden = false;
    this.wide = this.tip.offsetWidth;
    this.high = this.tip.offsetHeight;
  }

  /** Every frame. False when the showing is over. */
  frame(now: number, projector: Projector): boolean {
    const look = lookAt((now - this.from) / 1000, this.spots.length, this.still, this.look);
    if (look.over) return false;
    this.place(projector);
    const { at } = this;
    const way = look.along * (this.spots.length - 1);
    const i = Math.min(this.spots.length - 2, Math.floor(way)) * 2;
    const k = way - i / 2;
    const x = at[i]! + (at[i + 2]! - at[i]!) * k;
    const y = at[i + 1]! + (at[i + 3]! - at[i + 1]!) * k;
    this.finger.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    this.finger.style.opacity = look.seen.toFixed(2);
    this.hand.style.transform = `translateY(${((1 - look.down) * 16).toFixed(1)}px) scale(${(1.15 - look.down * 0.15).toFixed(3)})`;
    this.ring.style.transform = `scale(${(1.5 - look.down * 0.5).toFixed(3)})`;
    this.ring.style.opacity = look.down.toFixed(2);
    this.trail.style.opacity = look.trail.toFixed(2);
    this.line.style.strokeDashoffset = this.edge.style.strokeDashoffset = (this.still ? 0 : 1 - look.along).toFixed(3);
    return true;
  }

  /** Puts it away, and says whether the player saw enough of it to count: half of the first slide. */
  end(): boolean {
    this.root.hidden = true;
    return this.look.done > 0 || this.look.along >= 0.5;
  }

  /** Lays the trail and the words out again when the map has moved under them. */
  private place(projector: Projector): void {
    const { at, point } = this;
    let moved = at.length === 0;
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
    this.spots.forEach(({ x, y }, i) => {
      projector.groundToScreen(x, y, 0, point);
      if (!moved && Math.abs(point.x - at[i * 2]!) < 0.5 && Math.abs(point.y - at[i * 2 + 1]!) < 0.5) return;
      moved = true;
      at[i * 2] = point.x;
      at[i * 2 + 1] = point.y;
    });
    if (!moved) return;
    for (let i = 0; i < at.length; i += 2) {
      left = Math.min(left, at[i]!);
      right = Math.max(right, at[i]!);
      top = Math.min(top, at[i + 1]!);
      bottom = Math.max(bottom, at[i + 1]!);
    }
    const [x0, y0] = [left - ROOM, top - ROOM];
    this.trail.style.transform = `translate(${x0.toFixed(1)}px, ${y0.toFixed(1)}px)`;
    this.trail.setAttribute('width', String(Math.ceil(right - left + ROOM * 2)));
    this.trail.setAttribute('height', String(Math.ceil(bottom - top + ROOM * 2)));
    const points: string[] = [];
    for (let i = 0; i < at.length; i += 2) points.push(`${(at[i]! - x0).toFixed(1)},${(at[i + 1]! - y0).toFixed(1)}`);
    for (const line of [this.edge, this.line]) line.setAttribute('points', points.join(' '));
    if (this.still) this.arrow.setAttribute('points', arrowAt(at, x0, y0));
    this.say(left, top, right, bottom);
  }

  /** The words go over the fields, or where the interface is in the way under or beside them. */
  private say(left: number, top: number, right: number, bottom: number): void {
    const { words, wide, high } = this;
    const put = (x: number, y: number): boolean => {
      words.left = x;
      words.right = x + wide;
      words.top = y;
      words.bottom = y + high;
      return x >= 8 && words.right <= stage.width - 8 && y > 4 && words.bottom < stage.height - 4 && this.free(words);
    };
    const across = Math.max(8, Math.min(stage.width - 8 - wide, (left + right - wide) / 2));
    const middle = (top + bottom - high) / 2;
    if (!put(across, top - OVER - high) && !put(across, bottom + UNDER) && !put(right + BESIDE, middle) && !put(left - BESIDE - wide, middle)) put(across, top - OVER - high);
    this.tip.style.transform = `translate(${words.left.toFixed(1)}px, ${words.top.toFixed(1)}px)`;
  }
}

/** The head of an arrow at the end of the way `at` (x, y, x, y and so on), from the corner `x0, y0`. */
export function arrowAt(at: readonly number[], x0: number, y0: number): string {
  const n = at.length;
  const [x, y] = [at[n - 2]!, at[n - 1]!];
  const angle = Math.atan2(y - at[n - 3]!, x - at[n - 4]!);
  const side = (turn: number): string => `${(x - x0 - Math.cos(angle + turn) * 13).toFixed(1)},${(y - y0 - Math.sin(angle + turn) * 13).toFixed(1)}`;
  return `${side(0.6)} ${(x - x0).toFixed(1)},${(y - y0).toFixed(1)} ${side(-0.6)}`;
}
