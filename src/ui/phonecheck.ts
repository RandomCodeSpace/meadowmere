// What a phone check (src/phone-check.ts) shows: one line while it runs, and at
// its end one word, one sentence and the report to copy. Nothing is sent
// anywhere: the player pastes it.

import { icon } from '../icons';
import type { Verdict } from '../phone-check';
import { escapeHtml, setText } from './dom';
import { button, type Panel, type PanelView } from './panel';

/** A second tap on the card that began it could land on the line that has just come. */
const CALM = 500;

/** The line while it runs, in a button over the whole screen: a tap anywhere ends the check. */
export class CheckLine {
  private el = document.createElement('button');
  private words = document.createElement('span');
  private from = performance.now();

  constructor(parent: HTMLElement, stop: () => void) {
    this.el.id = 'phone-check';
    this.words.className = 'cut';
    this.el.append(this.words);
    this.el.addEventListener('click', () => {
      if (performance.now() - this.from > CALM) stop();
    });
    parent.append(this.el);
  }

  update(seconds: number): void {
    setText(this.words, `Phone check: ${seconds} s. Tap to stop`);
  }

  remove(): void {
    this.el.remove();
  }
}

export class PhoneCheckView implements PanelView {
  readonly id = 'phone-check';
  /** The clipboard was refused: the text itself stands there, selected. */
  private shown = false;
  private panel: Panel | null = null;

  constructor(private verdict: Verdict, private fps: number, private text: string, private toast: (text: string, kind: 'good' | 'info') => void) {}

  update(panel: Panel): void {
    this.panel = panel;
    const { word, text } = this.verdict;
    panel.write(`phone-check|${this.shown}`, 'land', 'Phone check', () => ({
      who: icon('phone'), name: word, facts: `<span class="fact"><b>${Math.round(this.fps)}</b> pictures a second</span>`,
      middle: this.shown ? `<textarea class="code" rows="1" readonly spellcheck="false" aria-label="Report">${escapeHtml(this.text)}</textarea>` : `<p class="about">${escapeHtml(text)}</p>`,
      actions: button('go', 'copy', 'Copy the report', '<span><b>Copy report</b></span>'),
    }));
  }

  act(act: string): void {
    if (act !== 'copy') return;
    const show = (): void => {
      this.shown = true;
      this.panel?.refresh();
      const box = this.panel?.find<HTMLTextAreaElement>('textarea');
      box?.focus();
      box?.select();
      this.toast('The report is selected. Copy it from there.', 'info');
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(this.text).then(() => this.toast('Copied', 'good'), show);
    else show();
  }
}
