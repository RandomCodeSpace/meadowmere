// A question before something that cannot be undone. It stands in the strip like
// everything else; close, a swipe down or a tap on the village all mean no.

import { escapeHtml } from './dom';
import { button, type Panel, type PanelView } from './panel';

export interface Question {
  /** What it is about: names it for tests and for the guide. */
  id: string;
  picture: string;
  title: string;
  text: string;
  /** Facts beside the title, such as what comes back. */
  facts?: string;
  yes: string;
  /** What yes does. The strip is closed by then. */
  then(): void;
}

/** A double tap on what asked could land on yes while the strip opens. */
const CALM = 350;

export class ConfirmView implements PanelView {
  readonly id = 'confirm';
  private from = performance.now();

  constructor(private question: Question, private close: () => void) {}

  update(panel: Panel): void {
    const q = this.question;
    panel.write(`confirm|${q.id}`, 'ask', q.title, () => ({
      who: q.picture, name: escapeHtml(q.title), facts: q.facts ?? '', middle: `<p class="about">${escapeHtml(q.text)}</p>`,
      actions: button('danger', 'yes', q.yes, `<span><b>${escapeHtml(q.yes)}</b></span>`),
    }));
  }

  act(act: string): void {
    if (act !== 'yes' || performance.now() - this.from < CALM) return;
    this.close();
    this.question.then();
  }
}
