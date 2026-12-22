// The school's strip: what it teaches, in one row. What is being studied comes
// first, with its time and the scholars at work, then what can be studied now,
// then what is still closed with the one thing it waits for, and small at the
// end what the village knows. What the town hall waits for carries the hall's
// own mark, as on the hall's strip. Everything here comes from research.ts.

import { icon } from '../icons';
import { BUILDINGS, TECHS, type BuildingKind, type TechKind } from '../sim/defs';
import { LAST_TECH_AGE, researchLines, teachers, type TechView } from '../sim/research';
import { upgradeError, type Building, type GameState } from '../sim/state';
import { markShort, priceHtml, priceWords } from './build';
import { quietHtml, refreshUpgrade, upgradeHtml } from './details';
import { formatTime, setText } from './dom';
import { awningOf } from './facts';
import { button, dyn, type Panel, type PanelView } from './panel';
import { researchPrice } from './resources';
import { techIcon } from './techs';

export interface SchoolHandlers {
  /** Starts a research. */
  research(tech: TechKind): void;
  /** Asks before the running one is stopped. */
  stop(tech: TechKind): void;
  upgrade(id: number, to: BuildingKind): void;
  /** Says a word on something that waits. */
  say(text: string): void;
  /** Move, or clear: what the rest of the strip opens. */
  other(act: string): void;
}

/** How many teach, of the school's posts: the more, the quicker it goes. */
const SCHOLARS = `<span class="scholars" role="img" aria-label="Scholars at work">${techIcon('scholar')}${dyn('scholars')}</span>`;

/** Everything of the ages the village has reached, in the order of the strip. */
export function lessonsOf(state: GameState): TechView[] {
  const all: TechView[] = [];
  for (let age = 1; age <= Math.min(LAST_TECH_AGE, state.era + 1); age++) all.push(...researchLines(state, age).flatMap((l) => l.techs));
  // What the hall waits for comes first of what can be studied.
  const place = (v: TechView): number => ({ running: 0, open: v.tech.key ? 1 : 2, closed: v.tech.key ? 3 : 4, known: 5 })[v.status];
  return all.sort((a, b) => place(a) - place(b));
}

export class SchoolView implements PanelView {
  readonly id = 'school';
  /** The known one the player asked about: the title over the strip says what it does. */
  private asked: TechKind | null = null;

  constructor(readonly building: Building, private baseUrl: string, private handlers: SchoolHandlers) {}

  update(panel: Panel, state: GameState): void {
    const b = this.building;
    const lessons = lessonsOf(state);
    const { asked } = this;
    panel.write(`school|${b.id}|${b.kind}|${state.era}|${upgradeError(state, b)}|${asked}|${lessons.map((v) => `${v.tech.kind}${v.status}${v.why ?? ''}`).join()}`, awningOf('school'), 'School', () => {
      const cards = (status: TechView['status']): string => lessons.filter((v) => v.status === status).map((v) => this.card(state, v)).join('');
      const groups = [cards('running') + cards('open'), cards('closed'), cards('known')].filter(Boolean);
      return {
        middle: `<div class="lessons">${groups.join('<i class="gap"></i>')}</div>`,
        actions: upgradeHtml(state, b, this.baseUrl),
        over: `<span class="title">${asked ? `${techIcon(asked)}<b>${TECHS[asked].name}: ${TECHS[asked].short}</b>`
          : `${techIcon('research')}<b>${BUILDINGS[b.kind].name}</b>${state.research ? '' : SCHOLARS}`}</span>${quietHtml(b)}`,
      };
    });
    const { at, of } = teachers(state);
    const scholars = panel.dyn('scholars');
    if (scholars) setText(scholars, `${at}/${of}`);
    for (const v of lessons) {
      if (v.status === 'open') {
        setText(panel.dyn(`time-${v.tech.kind}`)!, formatTime(v.seconds));
        markShort(panel.find(`[data-tech="${v.tech.kind}"]`)!, researchPrice(state, v.tech));
      } else if (v.status === 'running') {
        const left = panel.dyn('left');
        if (left) setText(left, formatTime(v.seconds));
        panel.fill(state.research!.done / v.tech.seconds);
      }
    }
    refreshUpgrade(panel, state, b);
  }

  private card(state: GameState, { tech, status, why, reason, seconds }: TechView): string {
    const picture = techIcon(tech.kind);
    if (status === 'known') {
      return `<button class="known" data-act="known" data-tech="${tech.kind}" aria-pressed="${this.asked === tech.kind}" aria-label="${tech.name}: ${tech.short}. Known">${picture}${icon('check')}</button>`;
    }
    const name = `<b class="what">${tech.name}</b>`;
    const does = `<small>${tech.short}</small>`;
    const words = name + does;
    const hall = tech.key ? `<i class="hall-waits">${icon('town hall')}</i>` : '';
    const says = `${tech.name}: ${tech.short}.${tech.key ? ' The town hall waits for it.' : ''}`;
    const classes = `study ${status}${tech.key ? ' key' : ''}${why === 'busy' ? ' waits' : why && status === 'open' ? ' poor' : ''}`;
    if (status === 'running') {
      return `<div class="${classes}" role="group" aria-label="${says} Being studied">${picture}<span>${words}`
        + (reason ? `<span class="tag">${icon('locked')}<b>${reason}</b></span>` : `<span class="line"><span class="bar"><i data-dyn="growth"></i></span>${dyn('left')}${SCHOLARS}</span>`)
        + `</span>${hall}${button('quiet', 'research-stop', `Stop studying ${tech.name}`, icon('sweep'), ` data-tech="${tech.kind}"`)}</div>`;
    }
    if (status === 'closed') {
      const after = why === 'after' ? tech.after! : null;
      return `<button class="${classes}" data-act="closed" data-tech="${tech.kind}" aria-label="${says} ${reason}">${picture}<span>${name}`
        // The lock and what it waits for come before what it does, as on a button that is locked.
        + `<span class="tag">${icon('locked')}${after ? techIcon(after) : ''}<b>${after ? TECHS[after].name : reason.replace('Needs a level', 'School level').replace(' school', '')}</b></span>${does}</span>${hall}</button>`;
    }
    const price = researchPrice(state, tech);
    return `<button class="${classes}" data-act="research" data-tech="${tech.kind}" aria-label="Study ${says} ${priceWords(price)}, ${formatTime(seconds)}${reason ? `. ${reason}` : ''}">${picture}<span>${words}`
      + `<span class="tag">${priceHtml(price)}<span class="time">${icon('time')}${dyn(`time-${tech.kind}`)}</span></span></span>${hall}</button>`;
  }

  act(act: string, target: HTMLElement): void {
    const tech = target.dataset.tech as TechKind;
    switch (act) {
      case 'research': this.handlers.research(tech); break;
      case 'research-stop': this.handlers.stop(tech); break;
      case 'known': this.asked = this.asked === tech ? null : tech; break;
      case 'closed': this.leadOn(tech, target); break;
      case 'upgrade': {
        const to = BUILDINGS[this.building.kind].upgradeTo;
        if (to) this.handlers.upgrade(this.building.id, to);
        break;
      }
      default: this.handlers.other(act);
    }
  }

  /** A closed one leads to what opens it: the one before it in its line, or a better school. */
  private leadOn(tech: TechKind, target: HTMLElement): void {
    const { after, age, name } = TECHS[tech];
    const first = after && target.parentElement!.querySelector(`[data-tech="${after}"]:not(.known)`);
    if (first) {
      first.dispatchEvent(new CustomEvent('reveal', { bubbles: true }));
      first.animate([{ transform: 'none' }, { transform: 'translateY(-3px)' }, { transform: 'none' }], { duration: 220 });
    } else this.handlers.say(`🏫 ${name}: improve the school to level ${age}`);
  }
}
