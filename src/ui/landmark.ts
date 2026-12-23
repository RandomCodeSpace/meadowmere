// The strip of a landmark or a Great Work: over it its name, a line of its story
// and what it gives once it is whole, in it its steps as pictures of the place
// itself, and a crate for each thing the next step takes. A tap on a crate
// brings what the stores can spare; the work goes on as far as the goods reach.
// Everything here comes from src/sim/sites.ts.

import { thumbFile } from '../assets';
import { icon, type IconName } from '../icons';
import type { Stored } from '../sim/defs';
import type { Crate } from '../sim/goods';
import { isWork, siteOf, type Site, type SiteKind } from '../sim/sites';
import type { GameState } from '../sim/state';
import { compact, escapeHtml, formatTime, setText } from './dom';
import { button, dyn, type Panel, type PanelView } from './panel';
import { storedLook } from './resources';

/** What each gift looks like. */
const GIFT_ICONS: Record<SiteKind, IconName> = {
  old_lighthouse: 'night', sunken_harbour: 'fishing', whale_bones: 'fish', hot_spring: 'happy', star_watch: 'star', ice_cave: 'food',
  hollow_tree: 'berries', stone_circle: 'festival', water_wheel: 'axe', travellers_inn: 'orders', stone_bridge: 'caravan', ancient_gate: 'coins',
  tower_of_light: 'happy', wind_garden: 'happy', sky_lift: 'happy',
};

/** What is told when a step of a landmark is done. */
export const STEP_WORDS: readonly string[] = ['is cleared', 'is taking shape', 'stands again'];
const STEP_NAMES = ['Ruin', 'Cleared', 'Being built', 'Finished'] as const;

/** A picture of it at a step. A Great Work that is not begun shows what its first step will be. */
export const sitePicture = (kind: SiteKind, step: number, baseUrl: string): string =>
  `<img class="pic" src="${baseUrl}${thumbFile(`${kind}_${isWork(kind) ? Math.max(1, step) : step}`)}" alt="" draggable="false">`;

export class LandmarkView implements PanelView {
  readonly id = 'landmark';

  constructor(readonly kind: SiteKind, private baseUrl: string, private bring: (kind: SiteKind, what: Stored) => void, private place: (kind: SiteKind) => void) {}

  update(panel: Panel, state: GameState): void {
    const site = siteOf(state, this.kind);
    const { kind, name, story, gift, steps, at, why, begun } = site;
    const done = at === steps;
    panel.write(`landmark|${kind}|${at}|${why}|${state.era}|${begun ? 1 : 0}|${site.crates.map((c) => `${c.have}:${c.now > 0 ? 1 : 0}`).join()}`, 'land', name, () => ({
      over: `<span class="title tale"><b>${escapeHtml(name)}${isWork(kind) && !done ? ` ${at}/${steps}` : ''}</b><span>${escapeHtml(story)}</span></span>`
        + `<span class="gift" role="img" aria-label="${done ? 'It gives' : 'Once it is finished'}: ${gift.short}">${icon(GIFT_ICONS[kind])}<b>${gift.short}</b>${done ? icon('check') : ''}</span>`,
      middle: isWork(kind) ? this.work(site) : this.ruin(site),
      actions: this.action(state, site),
    }));
    const left = panel.dyn('left');
    if (left) setText(left, formatTime(Math.ceil(site.left)));
    if (begun && site.seconds > 0) panel.fill(1 - site.left / site.seconds);
  }

  private phase(kind: SiteKind, step: number, words: string, state: 'past' | 'now' | 'next' | ''): string {
    return `<li class="phase${state && ` ${state}`}" aria-label="${words}">${sitePicture(kind, step, this.baseUrl)}${state === 'past' ? icon('check') : ''}</li>`;
  }

  /** A landmark's four pictures, from the ruin on. */
  private ruin({ kind, at, begun }: Site): string {
    return `<ol class="phases" aria-label="${STEP_NAMES[at]}">` + STEP_NAMES.map((words, step) =>
      this.phase(kind, step, words, step < at ? 'past' : step === at ? 'now' : begun && step === at + 1 ? 'next' : '')).join('') + '</ol>';
  }

  /** A Great Work: as it stands, or its first step while there is nothing yet, and what it will be in the end. */
  private work({ kind, at, steps, begun }: Site): string {
    return `<ol class="phases" aria-label="Step ${at} of ${steps}">`
      + [...new Set([Math.max(1, at), steps])].map((step) => this.phase(kind, step, step === steps ? 'Finished' : `Step ${step}`, step === at ? 'now' : begun && step === at + 1 ? 'next' : '')).join('')
      + '</ol>';
  }

  private action(state: GameState, { name, why, reason, crates }: Site): string {
    if (why === 'finished') return '';
    if (why === 'place') return button('go', 'place', `Choose a place for the ${name}`, `${icon('hammer')}<b>Choose a place</b>`);
    if (why === 'era' || why === 'busy') {
      return button('go', 'wait', reason, `<span class="price">${icon('locked')}<b>${reason.replace('Opens in the ', '')}</b></span>`, ' disabled');
    }
    const time = `<div class="at-work" role="group" aria-label="${why === 'working' ? 'Villagers are at work here' : 'Work to do'}">${icon('hammer')}<span><span class="bar"><i data-dyn="growth"></i></span>${dyn('left')}</span></div>`;
    return why === 'working' ? time : crates.map((c) => this.crate(state, c)).join('') + time;
  }

  /** One thing the step takes: how much of it is there, and, while the stores have some to spare, a tap brings it. A pale one says why nothing can come. */
  private crate(state: GameState, { what, need, have, now }: Crate): string {
    const { icon: picture, name } = storedLook(state, what);
    const full = have >= need;
    const label = full ? `All the ${name} is there` : `${now > 0 ? 'Bring' : 'Nothing to spare yet:'} ${name}, ${have} of ${need} there`;
    return button(now > 0 ? 'go' : 'also', 'bring', label, `${icon(full ? 'check' : picture)}<span class="crate"><b>${have > 0 ? `${compact(have)}<small>/${compact(need)}</small>` : compact(need)}</b>`
      + `<span class="bar"><i style="transform:scaleX(${(have / need).toFixed(3)})"></i></span></span>`, ` data-what="${what}"${now > 0 ? '' : ' aria-disabled="true"'}`);
  }

  act(act: string, pressed: HTMLElement): void {
    if (act === 'bring') this.bring(this.kind, pressed.dataset.what as Stored);
    if (act === 'place') this.place(this.kind);
  }
}
