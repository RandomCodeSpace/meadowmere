// A landmark's strip: over it its name and a line of its story, in it its four steps as
// pictures of the place itself, what it gives once it is whole, and the next
// step with its price and time. While villagers work there the button makes
// room for the time they still need. Everything here comes from
// src/sim/landmarks.ts.

import { thumbFile } from '../assets';
import { icon, type IconName } from '../icons';
import { LANDMARKS, type LandmarkKind } from '../sim/defs';
import { FINISHED, landmarkError, landmarkReason, landmarkStep, nextStep, restoringLeft } from '../sim/landmarks';
import type { GameState } from '../sim/state';
import { markShort, priceHtml, priceWords } from './build';
import { escapeHtml, formatTime, setText } from './dom';
import { button, dyn, type Panel, type PanelView } from './panel';
import { stepPrice } from './resources';

/** What each gift looks like. */
const GIFT_ICONS: Record<LandmarkKind, IconName> = {
  old_lighthouse: 'boat', sunken_harbour: 'fishing', whale_bones: 'fish', hot_spring: 'happy', star_watch: 'star', ice_cave: 'food',
  hollow_tree: 'berries', stone_circle: 'festival', water_wheel: 'axe', travellers_inn: 'orders', stone_bridge: 'caravan', ancient_gate: 'coins',
};

/** What is done in each step: on its button, and told of when it is done. */
export const STEP_WORDS: readonly { act: string; done: string }[] = [
  { act: 'Clear it', done: 'is cleared' }, { act: 'Build it', done: 'is taking shape' }, { act: 'Finish it', done: 'stands again' },
];
const STEP_NAMES = ['Ruin', 'Cleared', 'Being built', 'Finished'] as const;

/** A landmark's picture at a step. */
export const landmarkPicture = (kind: LandmarkKind, step: number, baseUrl: string): string =>
  `<img class="pic" src="${baseUrl}${thumbFile(`${kind}_${step}`)}" alt="" draggable="false">`;

export class LandmarkView implements PanelView {
  readonly id = 'landmark';

  constructor(readonly kind: LandmarkKind, private baseUrl: string, private restore: (kind: LandmarkKind) => void) {}

  update(panel: Panel, state: GameState): void {
    const { kind } = this;
    const { name, story, gift } = LANDMARKS[kind];
    const at = landmarkStep(state, kind);
    const why = landmarkError(state, kind);
    const running = why === 'running';
    panel.write(`landmark|${kind}|${at}|${why}`, 'land', name, () => ({
      over: `<span class="title tale"><b>${escapeHtml(name)}</b><span>${escapeHtml(story)}</span></span>`,
      middle: `<ol class="phases" aria-label="${STEP_NAMES[at]}${running ? `, villagers at work on ${STEP_NAMES[at + 1]!.toLowerCase()}` : ''}">`
        + STEP_NAMES.map((words, step) => `<li class="phase${step < at ? ' past' : step === at ? ' now' : running && step === at + 1 ? ' next' : ''}" aria-label="${words}">`
          + `${landmarkPicture(kind, step, this.baseUrl)}${step > 0 && step <= at ? icon('check') : ''}</li>`).join('')
        + `</ol><span class="gift${at === FINISHED && !gift.waits ? ' given' : ''}">${icon(GIFT_ICONS[kind])}<span><b>${gift.short}</b>`
        + `<small>${gift.waits ? `${icon('locked')}Comes with ${gift.waits}` : at === FINISHED ? 'For good' : 'Once it is finished'}</small></span></span>`,
      actions: this.action(state, at),
    }));
    if (running) {
      setText(panel.dyn('left')!, formatTime(Math.ceil(restoringLeft(state))));
      panel.fill(state.restoring!.done / nextStep(state, kind)!.seconds);
    } else {
      const go = panel.find('[data-act="restore"]');
      if (go) markShort(go, stepPrice(state, nextStep(state, kind)!));
    }
  }

  private action(state: GameState, at: number): string {
    const step = nextStep(state, this.kind);
    if (!step) return '';
    const { act } = STEP_WORDS[at]!;
    const why = landmarkError(state, this.kind);
    if (why === 'running') {
      return `<div class="at-work" role="group" aria-label="Villagers are at work here">${icon('hammer')}<span><span class="bar"><i data-dyn="growth"></i></span>${dyn('left')}</span></div>`;
    }
    const price = stepPrice(state, step);
    const reason = landmarkReason(state, this.kind);
    const waits = why === 'era' || why === 'busy';
    return button('go', 'restore', `${act}: ${priceWords(price)}, ${formatTime(step.seconds)}${reason ? `. ${reason}` : ''}`,
      `<span><b>${act}</b><span class="price">${waits ? `${icon('locked')}<b>${why === 'era' ? reason.replace('Opens in the ', '') : reason}</b>`
        : `${priceHtml(price)}<span class="cost">${icon('time')}<b>${formatTime(step.seconds)}</b></span>`}</span></span>`, why ? ' disabled' : '');
  }

  act(act: string): void {
    if (act === 'restore') this.restore(this.kind);
  }
}
