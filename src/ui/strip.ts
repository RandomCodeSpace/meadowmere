// The one container of the menus: a slim strip along the bottom of the stage,
// under a striped awning. What stands over it (group pictures, the chosen
// building's line) lies straight on the village. Close is always at its right
// end; swiping it down closes it too. See docs/menus.md.
//
// A row that is too long for the strip scrolls sideways under the finger. The
// row is moved with a transform, so the phone does not paint it again, and in
// stage coordinates, so it follows the finger on an upright (turned) screen.

import { stage, type StageRect } from './stage';

/** How far (pixels) a finger moves before it scrolls the row or pulls the strip down, and how far down closes it. */
const SLOP = 8;
const CLOSE = 34;
/** What is left of a flick's speed after a second, and the slowest worth moving for (pixels a second). */
const GLIDE = 0.02;
const SLOWEST = 20;

export const CROSS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="4.5" stroke-linecap="round" d="M5 5l14 14M19 5L5 19"/></svg>';

/** Where a strip stands on the stage, with what stands over it. */
export function stripBox(strip: Element): StageRect | null {
  if ((strip as HTMLElement).hidden) return null;
  const r = stage.rect(strip.getBoundingClientRect());
  if (!r.height) return null;
  for (const el of strip.querySelectorAll('.over > *')) {
    const o = stage.rect(el.getBoundingClientRect());
    if (o.height && o.top < r.top) r.top = o.top;
  }
  r.height = r.bottom - r.top;
  return r;
}

/** The box of an element on the stage, with the goal's words in it wherever they stand; null when hidden. */
function withWords(id: string): StageRect | null {
  const all = stage.rect(document.getElementById(id)!.getBoundingClientRect());
  if (!all.height) return null;
  const words = document.querySelector('#quest .what');
  const r = words && stage.rect(words.getBoundingClientRect());
  if (r?.height) {
    all.left = Math.min(all.left, r.left);
    all.right = Math.max(all.right, r.right);
    all.bottom = Math.max(all.bottom, r.bottom);
    all.width = all.right - all.left;
    all.height = all.bottom - all.top;
  }
  return all;
}

/** Where the level and the goal stand on the stage, and the goal alone. */
export const progressBox = (): StageRect | null => withWords('progress');
export const goalBox = (): StageRect | null => withWords('quest');

/** A strip's behaviour: its row scrolls sideways, and a pull down closes it. `stop` lets go of the page when the strip goes. */
export class Strip {
  private view: HTMLElement;
  private track: HTMLElement;
  /** How far the row is scrolled, and the furthest it goes. */
  private at = 0;
  private end = 0;
  private speed = 0;
  private running = false;
  private last = 0;
  private more = '';
  private life = new AbortController();

  constructor(readonly root: HTMLElement, close: () => void) {
    this.view = root.querySelector<HTMLElement>('.view')!;
    this.track = root.querySelector<HTMLElement>('.track')!;
    this.listen(close);
    if (typeof ResizeObserver !== 'undefined') {
      const watch = new ResizeObserver(() => this.measure());
      watch.observe(this.view);
      watch.observe(this.track);
      this.life.signal.addEventListener('abort', () => watch.disconnect());
    }
  }

  /** Call when the strip is taken off the page. */
  stop(): void {
    this.speed = 0;
    this.life.abort();
  }

  /** Where the row is scrolled to, to come back to it. */
  get offset(): number {
    return this.at;
  }

  /** Reads the row's length again. Call after its cards change. */
  measure(): void {
    this.end = Math.max(0, this.track.scrollWidth - this.view.clientWidth);
    this.to(this.at);
  }

  /** Scrolls the row to `x`, as far as it goes. */
  to(x: number): void {
    this.at = Math.min(this.end, Math.max(0, x));
    this.track.style.transform = this.at ? `translate3d(${-this.at.toFixed(1)}px, 0, 0)` : '';
    // The row fades out at an end that has more.
    const more = `${this.at > 1 ? 'left ' : ''}${this.at < this.end - 1 ? 'right' : ''}`;
    if (more !== this.more) this.view.dataset.more = this.more = more;
  }

  /** Brings a card of the row into sight, whole. */
  show(card: Element): void {
    if (!this.track.contains(card)) return;
    this.speed = 0;
    const view = stage.rect(this.view.getBoundingClientRect());
    const r = stage.rect(card.getBoundingClientRect());
    // Room for the fade, and to see that there is a next one.
    const room = Math.min(40, Math.max(0, (view.width - r.width) / 2));
    if (r.left < view.left + room) this.to(this.at + r.left - view.left - room);
    else if (r.right > view.right - room) this.to(this.at + r.right - view.right + room);
  }

  private listen(close: () => void): void {
    const root = this.root;
    const { signal } = this.life;
    let id = -1;
    let mode: '' | 'row' | 'pull' = '';
    let swiped = false;
    let fromAt = 0;
    let when = 0;
    const from = { x: 0, y: 0 };
    const now = { x: 0, y: 0 };
    let lastX = 0;

    root.addEventListener('pointerdown', (e) => {
      swiped = false;
      this.speed = 0;
      if (!e.isPrimary || (e.target as Element).closest('input, textarea, select')) return;
      id = e.pointerId;
      mode = '';
      stage.fromPage(e.clientX, e.clientY, from);
      fromAt = this.at;
      lastX = from.x;
      when = e.timeStamp;
    });
    window.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      stage.fromPage(e.clientX, e.clientY, now);
      const dx = now.x - from.x;
      const dy = now.y - from.y;
      if (!mode) {
        if (Math.abs(dx) > SLOP && Math.abs(dx) > Math.abs(dy)) mode = 'row';
        else if (dy > SLOP && dy > 1.5 * Math.abs(dx)) mode = 'pull';
        else return;
      }
      if (mode === 'pull') {
        root.style.transform = `translateY(${Math.max(0, dy)}px)`;
        return;
      }
      this.to(fromAt - dx);
      const dt = e.timeStamp - when;
      if (dt > 0) this.speed = 0.6 * ((lastX - now.x) / dt) * 1000 + 0.4 * this.speed;
      lastX = now.x;
      when = e.timeStamp;
    }, { signal });
    const end = (e: PointerEvent): void => {
      if (e.pointerId !== id) return;
      id = -1;
      if (!mode) return;
      swiped = true;
      if (mode === 'pull') {
        root.style.transform = '';
        if (e.type === 'pointerup' && now.y - from.y >= CLOSE) close();
      } else if (e.timeStamp - when < 80 && Math.abs(this.speed) > SLOWEST) this.glide();
      mode = '';
    };
    window.addEventListener('pointerup', end, { signal });
    window.addEventListener('pointercancel', end, { signal });
    // A swipe never presses what is under it.
    root.addEventListener('click', (e) => {
      if (!swiped || e.detail === 0) return;
      swiped = false;
      e.stopPropagation();
      e.preventDefault();
    }, true);
    this.view.addEventListener('wheel', (e) => {
      if (!this.end) return;
      e.preventDefault();
      this.to(this.at + (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY));
    }, { passive: false });
    // A keyboard, a screen reader or the guide moves on to a card out of sight.
    this.view.addEventListener('focusin', (e) => {
      if ((e.target as Element).matches(':focus-visible')) this.show(e.target as Element);
    });
    root.addEventListener('reveal', (e) => this.show(e.target as Element));
  }

  /** Lets the row run on after a flick, slower and slower. */
  private glide(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    requestAnimationFrame(this.step);
  }

  private step = (now: number): void => {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.to(this.at + this.speed * dt);
    this.speed *= GLIDE ** dt;
    if (Math.abs(this.speed) < SLOWEST || this.at <= 0 || this.at >= this.end) {
      this.running = false;
      this.speed = 0;
      return;
    }
    requestAnimationFrame(this.step);
  };
}
