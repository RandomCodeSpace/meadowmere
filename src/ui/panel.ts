// The strip that shows one thing at a time (`#panel`): a building, a resource,
// the goals, the settings. What it shows is a `PanelView`; this file is the
// strip around it: who or what on the left, how it is doing in the middle, what
// can be done on the right beside close, and pictures over it. See docs/menus.md.

import type { GameState } from '../sim/state';
import { icon, type IconName } from '../icons';
import { $, escapeHtml, setAttr } from './dom';
import { CROSS, Strip } from './strip';

export interface Parts {
  /** The picture on the left. */
  who?: string;
  /** The heading, and the facts under it. */
  name?: string;
  tags?: string;
  facts?: string;
  middle?: string;
  actions?: string;
  /** What lies over the strip, straight on the village: groups at its left end, quiet pictures at its right. */
  over?: string;
}

export interface PanelView {
  /** What it is about: 'building', 'settings' and so on. */
  readonly id: string;
  /** Writes itself, through `Panel.write`. Called a few times a second, so it writes only what changed. */
  update(panel: Panel, state: GameState): void;
  /** A button with this `data-act` was pressed. Closing is not told: see `closed`. */
  act?(act: string, button: HTMLElement, state: GameState): void;
  /** A list or a field of the view was changed. */
  change?(field: HTMLElement, state: GameState): void;
  /** The strip was closed or shows something else now. */
  closed?(): void;
}

/** A button with a picture and a word or a price. The ranks are in docs/menus.md. */
export function button(rank: 'go' | 'also' | 'quiet' | 'danger', act: string, label: string, body: string, more = ''): string {
  return `<button class="btn ${rank}" data-act="${act}" aria-label="${escapeHtml(label)}"${more}>${body}</button>`;
}

/** A place in the markup for text that changes often, written with `Panel.dyn`. */
export const dyn = (name: string, text = ''): string => `<b data-dyn="${name}">${text}</b>`;

/** A short note in the middle: something to know, or in coral something that is in the way. */
export function note(picture: IconName, text: string, bad = false): string {
  return `<p class="say${bad ? ' bad' : ''}">${icon(picture)}<span>${text}</span></p>`;
}

/** The groups of a menu, standing over the strip; the open one has the awning's colour and its name. */
export function tabsHtml(tabs: readonly { id: string; name: string; icon: IconName }[], open: string): string {
  return `<div class="tabs">${tabs.map((t) => `<button class="tab${t.id === open ? ' active' : ''}" data-act="tab" data-tab="${t.id}" aria-pressed="${t.id === open}" aria-label="${t.name}">`
    + `${icon(t.icon)}${t.id === open ? `<b>${t.name}</b>` : ''}</button>`).join('')}</div>`;
}

export class Panel {
  readonly root = $('#panel');
  readonly strip: Strip;
  private track = this.root.querySelector<HTMLElement>('.track')!;
  private acts = this.root.querySelector<HTMLElement>('.acts')!;
  private over = this.root.querySelector<HTMLElement>('.over')!;
  private current: PanelView | null = null;
  private state: GameState | null = null;
  private key = '';
  /**
   * True once a finger has gone down on the strip since it opened. The tap on
   * the map that opens it ends with a click where the finger is, which can be
   * on one of its buttons: only a press that starts on the strip counts.
   */
  private pressed = false;

  constructor(close: () => void, private press: () => void) {
    this.strip = new Strip(this.root, close);
    this.root.querySelector('.close')!.innerHTML = CROSS;
    this.root.addEventListener('pointerdown', () => { this.pressed = true; });
    this.root.addEventListener('click', (e) => {
      // A click with no press (detail 0) comes from a keyboard or a screen reader.
      if (!this.pressed && e.detail !== 0) return;
      const target = (e.target as Element).closest<HTMLElement>('[data-act]');
      if (!target || !this.current || !this.state) return;
      this.press();
      if (target.dataset.act === 'close') close();
      else {
        this.current.act?.(target.dataset.act!, target, this.state);
        // What the press changed shows at once, not at the next update.
        this.current?.update(this, this.state);
      }
    });
    this.root.addEventListener('change', (e) => {
      if (this.state) this.current?.change?.(e.target as HTMLElement, this.state);
    });
  }

  get view(): PanelView | null {
    return this.current;
  }

  /** Opens the strip on a view, or closes it. */
  show(view: PanelView | null): void {
    const before = this.current;
    this.current = view;
    this.key = '';
    this.pressed = false;
    if (view) this.root.dataset.view = view.id;
    if (this.root.hidden !== !view) this.root.hidden = !view;
    if (before !== view) before?.closed?.();
  }

  update(state: GameState): void {
    this.state = state;
    this.current?.update(this, state);
  }

  /** Shows the current view again from the start, after something about it changed. */
  refresh(): void {
    this.key = '';
    if (this.state) this.update(this.state);
  }

  /** Writes the strip when `key` changed. True when it did. `awning` is one of the colours in menus.css. */
  write(key: string, awning: string, label: string, parts: () => Parts): boolean {
    if (key === this.key) return false;
    const fresh = this.key === '';
    this.key = key;
    const p = parts();
    setAttr(this.root, 'data-awning', awning);
    setAttr(this.root, 'aria-label', label);
    this.track.innerHTML = (p.who ? `<span class="who">${p.who}</span>` : '')
      + (p.name === undefined ? '' : `<div class="name"><h2>${p.name}${p.tags ?? ''}</h2><div class="facts">${p.facts ?? ''}</div></div>`)
      + `<div class="middle">${p.middle ?? ''}</div>`;
    this.acts.innerHTML = p.actions ?? '';
    this.over.innerHTML = p.over ?? '';
    this.strip.measure();
    if (fresh) this.strip.to(0);
    return true;
  }

  /** The place for text named `name` in the view's markup. */
  dyn(name: string): HTMLElement | null {
    return this.root.querySelector(`[data-dyn="${name}"]`);
  }

  /** Fills the bar named `name` to a share of 0 to 1. */
  fill(share: number, name = 'growth'): void {
    const bar = this.dyn(name);
    if (!bar) return;
    const fill = `scaleX(${Math.min(1, Math.max(0, share)).toFixed(3)})`;
    if (bar.style.transform !== fill) bar.style.transform = fill;
  }

  /** Brings a card of the row into sight. */
  reveal(selector: string): void {
    this.find(selector)?.dispatchEvent(new CustomEvent('reveal', { bubbles: true }));
  }

  find<T extends HTMLElement = HTMLElement>(selector: string): T | null {
    return this.root.querySelector<T>(selector);
  }
}
