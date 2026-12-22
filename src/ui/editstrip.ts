// The strip along the bottom while the village is being edited. Only markup:
// what it shows is an `EditView` and what it does is an `EditActions`, both
// from editor.ts.

import { withIcons } from '../icons';
import { BUILDINGS, type BuildingKind } from '../sim/defs';
import type { EditView } from './editor';
import { stage } from './stage';

export interface EditActions {
  sweep(): void;
  putAwaySelected(): void;
  undo(): void;
  cancel(): void;
  done(): void;
  take(kind: BuildingKind): void;
  /** A piece dragged off the strip, at a point of the stage; then where it goes, and where it is let go. */
  pull(kind: BuildingKind, sx: number, sy: number): void;
  pullTo(sx: number, sy: number): void;
  pullEnd(sx: number, sy: number, cancelled: boolean): void;
  click(): void;
}

/** Room one piece of the tray takes, and the two arrows, in pixels. */
const CARD = 50;
const ARROWS = 60;

export class EditStrip {
  readonly el = document.createElement('section');
  private middle = document.createElement('div');
  private page = 0;
  private view: EditView | null = null;
  private key = '';
  /** The last press began on a piece of the tray. */
  private onPiece = false;

  constructor(parent: HTMLElement, private picture: (kind: BuildingKind) => string, private actions: EditActions) {
    this.el.id = 'edit-strip';
    this.el.setAttribute('aria-label', 'Edit the village');
    const button = (act: string, label: string, html: string, plain = true): string =>
      `<button class="btn${plain ? ' plain' : ''}" data-edit="${act}" aria-label="${label}" title="${label}">${withIcons(html)}</button>`;
    this.el.innerHTML = button('sweep', 'Sweep up paths and small decorations', '🧹')
      + '<div class="tray"></div>' + button('undo', 'Undo', 'Undo') + button('cancel', 'Cancel', 'Cancel') + button('done', 'Done', '✅ Done', false);
    this.middle = this.el.querySelector('.tray')!;
    parent.append(this.el);
    this.el.addEventListener('click', (e) => {
      // A press on a piece has done its work (see `listen`), and the strip may show other buttons by now.
      if (this.onPiece && e.detail !== 0) return;
      const target = (e.target as Element).closest<HTMLElement>('[data-edit]');
      if (!target) return;
      actions.click();
      const kind = target.dataset.kind as BuildingKind;
      switch (target.dataset.edit) {
        case 'sweep': actions.sweep(); break;
        case 'undo': actions.undo(); break;
        case 'cancel': actions.cancel(); break;
        case 'done': actions.done(); break;
        case 'put-away': actions.putAwaySelected(); break;
        case 'take': actions.take(kind); break;
        case 'prev': this.turn(-1); break;
        case 'next': this.turn(1); break;
      }
    });
    this.listen();
  }

  show(view: EditView): void {
    this.view = view;
    const key = JSON.stringify([view, this.page, this.middle.clientWidth]);
    if (key === this.key) return;
    this.key = key;
    const set = (act: string, change: (b: HTMLButtonElement) => void): void => change(this.el.querySelector(`[data-edit="${act}"]`)!);
    set('sweep', (b) => b.setAttribute('aria-pressed', String(view.sweeping)));
    set('undo', (b) => { b.disabled = !view.canUndo; });
    set('cancel', (b) => b.classList.toggle('danger', view.confirming));
    let html: string;
    if (view.selected) {
      const name = BUILDINGS[view.selected].name;
      html = `${this.picture(view.selected)}<b>${name}</b><button class="btn plain" data-edit="put-away">📦 Put away</button>`;
    } else if (view.tray.length) {
      const room = this.middle.clientWidth;
      const all = Math.floor(room / CARD);
      const per = view.tray.length <= all ? all : Math.max(1, Math.floor((room - ARROWS) / CARD));
      const pages = Math.ceil(view.tray.length / per);
      this.page = Math.max(0, Math.min(this.page, pages - 1));
      const arrow = (act: string, label: string, text: string, off: boolean): string =>
        pages > 1 ? `<button class="pager-btn" data-edit="${act}" aria-label="${label}"${off ? ' disabled' : ''}>${text}</button>` : '';
      html = arrow('prev', 'Previous pieces', '‹', this.page === 0)
        + view.tray.slice(this.page * per, (this.page + 1) * per).map(({ kind, count }) =>
          `<button class="piece${kind === view.brush ? ' active' : ''}" data-edit="take" data-kind="${kind}" aria-label="${BUILDINGS[kind].name}: ${count} put away" title="${BUILDINGS[kind].name}">`
          + `${this.picture(kind)}<b>${count}</b></button>`).join('')
        + arrow('next', 'More pieces', '›', this.page === pages - 1);
    } else {
      html = `<span class="note">${view.sweeping ? 'Sweep over paths, fences and flowers' : 'Drag a building to move it'}</span>`;
    }
    this.middle.innerHTML = withIcons(html);
  }

  remove(): void {
    this.el.remove();
  }

  private turn(by: number): void {
    this.page += by;
    if (this.view) this.show(this.view);
  }

  /** A press on a piece that leaves the strip takes the piece along. */
  private listen(): void {
    let id = -1;
    let kind: BuildingKind | null = null;
    let pulling = false;
    const at = { x: 0, y: 0 };
    this.el.addEventListener('pointerdown', (e) => {
      const piece = (e.target as Element).closest<HTMLElement>('.piece');
      this.onPiece = !!piece;
      if (!piece || !e.isPrimary || e.button !== 0) return;
      id = e.pointerId;
      kind = piece.dataset.kind as BuildingKind;
      pulling = false;
      // Kept on the strip itself: the piece's own button is redrawn as it leaves the tray.
      this.el.setPointerCapture(id);
    });
    this.el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id || !kind) return;
      stage.fromPage(e.clientX, e.clientY, at);
      if (!pulling) {
        if (at.y >= stage.rect(this.el.getBoundingClientRect()).top - 4) return;
        pulling = true;
        this.actions.pull(kind, at.x, at.y);
      } else this.actions.pullTo(at.x, at.y);
    });
    const end = (e: PointerEvent): void => {
      if (e.pointerId !== id) return;
      id = -1;
      const taken = kind;
      kind = null;
      stage.fromPage(e.clientX, e.clientY, at);
      if (pulling) this.actions.pullEnd(at.x, at.y, e.type === 'pointercancel');
      // The capture turns the click away from the piece: a tap is told here.
      else if (e.type === 'pointerup' && taken) {
        this.actions.click();
        this.actions.take(taken);
      }
    };
    this.el.addEventListener('pointerup', end);
    this.el.addEventListener('pointercancel', end);
  }
}
