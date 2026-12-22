// The strip along the bottom while the village is being edited: the pieces put
// away in a row that scrolls, and Undo and Done beside close, which here means
// Cancel. Only markup: what it shows is an `EditView` and what it does is an
// `EditActions`, both from editor.ts.

import { icon } from '../icons';
import { BUILDINGS, type BuildingKind } from '../sim/defs';
import { setHtml, setText, toggle } from './dom';
import type { EditView } from './editor';
import { stage } from './stage';
import { CROSS, Strip } from './strip';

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

/** A finger moving this far sideways on a piece scrolls the row and lets the piece be. */
const SLOP = 8;

export class EditStrip {
  readonly el = document.createElement('section');
  private track: HTMLElement;
  private note: HTMLElement;
  private strip: Strip;
  private key = '';
  /** The last press began on a piece of the tray. */
  private onPiece = false;

  constructor(parent: HTMLElement, private picture: (kind: BuildingKind) => string, private actions: EditActions) {
    this.el.id = 'edit-strip';
    this.el.className = 'strip';
    this.el.dataset.awning = 'land';
    this.el.setAttribute('aria-label', 'Edit the village');
    this.el.innerHTML = '<i class="awning"></i>'
      + '<div class="over"><span class="note"><b class="line"></b></span></div>'
      + '<div class="view"><div class="track"></div></div><div class="acts">'
      + `<button class="btn quiet" data-edit="sweep" aria-label="Sweep up paths and small decorations">${icon('sweep')}</button>`
      + '<button class="btn also" data-edit="undo" aria-label="Undo"><span><b>Undo</b></span></button>'
      + '<button class="btn go" data-edit="done" aria-label="Done"><span><b>Done</b></span></button></div>'
      + `<button class="close" data-edit="cancel" aria-label="Cancel">${CROSS}</button>`;
    this.track = this.el.querySelector('.track')!;
    this.note = this.el.querySelector('.line')!;
    parent.append(this.el);
    this.strip = new Strip(this.el, () => actions.cancel());
    this.el.addEventListener('click', (e) => {
      // A press on a piece has done its work (see `listen`), and the strip may show other buttons by now.
      if (this.onPiece && e.detail !== 0) return;
      const target = (e.target as Element).closest<HTMLElement>('[data-edit]');
      if (!target) return;
      actions.click();
      switch (target.dataset.edit) {
        case 'sweep': actions.sweep(); break;
        case 'undo': actions.undo(); break;
        case 'cancel': actions.cancel(); break;
        case 'done': actions.done(); break;
        case 'put-away': actions.putAwaySelected(); break;
        case 'take': actions.take(target.dataset.kind as BuildingKind); break;
      }
    });
    this.listen();
  }

  show(view: EditView): void {
    const key = JSON.stringify(view);
    if (key === this.key) return;
    this.key = key;
    const button = (act: string): HTMLButtonElement => this.el.querySelector(`[data-edit="${act}"]`)!;
    button('sweep').setAttribute('aria-pressed', String(view.sweeping));
    button('undo').disabled = !view.canUndo;
    toggle(button('cancel'), 'sure', view.confirming);
    const selected = view.selected && BUILDINGS[view.selected];
    setText(this.note, selected ? selected.name : view.sweeping ? 'Sweep over paths, fences and flowers'
      : view.brush ? BUILDINGS[view.brush].name : view.tray.length ? '' : 'Drag a building to move it');
    setHtml(this.track, selected
      ? `<span class="who">${this.picture(selected.kind)}</span><button class="btn also" data-edit="put-away" aria-label="Put away">${icon('crate')}<span><b>Put away</b></span></button>`
      : view.tray.map(({ kind, count }) =>
        `<button class="card piece${kind === view.brush ? ' active' : ''}" data-edit="take" data-kind="${kind}" aria-label="${BUILDINGS[kind].name}: ${count} put away">`
        + `${this.picture(kind)}<span class="tag"><b>${count}</b></span></button>`).join(''));
    this.strip.measure();
  }

  remove(): void {
    this.strip.stop();
    this.el.remove();
  }

  /** A press on a piece that leaves the strip takes the piece along; one that goes sideways scrolls the row (strip.ts). */
  private listen(): void {
    let id = -1;
    let kind: BuildingKind | null = null;
    let pulling = false;
    const from = { x: 0, y: 0 };
    const at = { x: 0, y: 0 };
    this.el.addEventListener('pointerdown', (e) => {
      const piece = (e.target as Element).closest<HTMLElement>('.piece');
      this.onPiece = !!piece;
      if (!piece || !e.isPrimary || e.button !== 0) return;
      id = e.pointerId;
      kind = piece.dataset.kind as BuildingKind;
      pulling = false;
      stage.fromPage(e.clientX, e.clientY, from);
      // Kept on the strip itself: the piece's own button is redrawn as it leaves the tray.
      this.el.setPointerCapture(id);
    });
    this.el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id || !kind) return;
      stage.fromPage(e.clientX, e.clientY, at);
      if (!pulling) {
        const across = Math.abs(at.x - from.x);
        if (across > SLOP && across > Math.abs(at.y - from.y)) {
          kind = null;
          return;
        }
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
      pulling = false;
    };
    this.el.addEventListener('pointerup', end);
    this.el.addEventListener('pointercancel', end);
  }
}
