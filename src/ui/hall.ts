// The town hall's strip: the next hall, and what the village still has to do
// for it. A tap on a group that is behind goes to the next building in it; the
// buildings that are behind carry a small mark on the map while this is open.

import { emblem, icon, iconName } from '../icons';
import { BUILDINGS, ERAS, STARS, STAR_TAXES, type BuildingKind, type Group } from '../sim/defs';
import { eraNeeds, populationCap, type EraNeed } from '../sim/eras';
import { toGive } from '../sim/requests';
import { improveTime } from '../sim/research';
import { defNow, hallStars, improvementCost, upgradeError, type Building, type GameState } from '../sim/state';
import { canFill, caravanHere } from '../sim/trade';
import { withA } from '../sim/words';
import { markShort, pictureOf, priceHtml, priceWords } from './build';
import { lendHtml, quietHtml, refreshLend } from './details';
import { escapeHtml, formatTime, number, setText } from './dom';
import { factsHtml } from './facts';
import { button, dyn, type Panel, type PanelView } from './panel';
import { hallGroups, type HallGroup } from './progress';
import { TUTORIAL_GOALS } from './guide';
import { priceOf, purse } from './resources';
import { techIcon } from './techs';

/** For each group, the building (by id) or the kind still to be built that a tap on it showed last. */
export type HallTurn = Partial<Record<Group, number | BuildingKind>>;

export interface HallHandlers {
  /** Goes to a building and opens it. */
  show(id: number): void;
  /** Opens Build on a building the village still needs. */
  build(kind: BuildingKind): void;
  upgrade(id: number, to: BuildingKind): void;
  /** Marks these buildings on the map, or none. */
  mark(ids: readonly number[] | null): void;
  /** Move, stopping the work, the orders, the research, happiness and the level: what the rest of the strip opens. */
  other(act: string): void;
}

const FIGURES: Partial<Record<EraNeed['kind'], string>> = { population: 'happiness', happiness: 'happiness', level: 'sky' };

export class HallView implements PanelView {
  readonly id = 'hall';
  private groups: HallGroup[] = [];
  private lookKey = '';
  private priceKey = '';
  private marked = '';

  /** `turn` remembers, for each group, what was shown last: the next tap shows the next one. */
  constructor(readonly building: Building, private baseUrl: string, private turn: HallTurn, private handlers: HallHandlers) {}

  update(panel: Panel, state: GameState): void {
    const b = this.building;
    // In the first minutes only what it is: all that the next one waits for would be a wall of zeros.
    if (state.era === 0 && state.quest < TUTORIAL_GOALS) {
      panel.write('hall|new', 'hall', 'Town hall', () => ({
        who: pictureOf(b.kind, state.era, this.baseUrl), name: 'Town hall', middle: '<p class="about">Your village grows around it. Later you make it bigger here.</p>', over: quietHtml(b),
      }));
      return;
    }
    const lookKey = `${state.rev}|${state.era}`;
    if (lookKey !== this.lookKey) {
      this.lookKey = lookKey;
      this.groups = hallGroups(state);
      // What is being worked on already carries a hammer.
      const ids = this.groups.flatMap((g) => g.behind).filter((id) => !working(state, id));
      if (ids.join() !== this.marked) {
        this.marked = ids.join();
        this.handlers.mark(ids);
      }
    }
    const next = ERAS[state.era + 1];
    const era = next ?? ERAS[state.era]!;
    const to = BUILDINGS[era.hall];
    const why = next ? upgradeError(state, b) : 'top';
    // While the hall is being raised all of it is paid: nothing is asked for.
    const work = b.improvement;
    // The level only while it is short: with the rest done, it is what the button waits for.
    const figures = work ? [] : eraNeeds(state, state.era + 1).filter((n) => FIGURES[n.kind] && !(n.kind === 'level' && n.met));
    const met = figures.map((n) => (n.met ? 1 : 0)).join('');
    const stars = hallStars(state);
    const wrote = panel.write(`hall|${b.id}|${b.kind}|${state.era}|${stars}|${why}|${met}|${this.groups.map((g) => `${g.have}/${g.need}${g.missing.map((m) => m.kind).join('+')}`).join()}`, 'hall', 'Town hall', () => {
      const cap = populationCap(state.era + (next ? 1 : 0));
      const price = next ? priceOf(state, improvementCost(state, b.kind)) : [];
      // The level is a need of the price: while it is short the button says so.
      const locked = why === 'level' ? `${icon('locked')}${icon('star')}<b>${to.level}</b>` : (why === 'needs' ? icon('locked') : '') + priceHtml(price);
      const says = why === 'level' ? `. Opens at level ${to.level}` : why === 'needs' ? '. The village is not ready yet' : why ? '. Not enough to pay for it' : '';
      return {
        who: pictureOf(era.hall, state.era + (next ? 1 : 0), this.baseUrl), name: `${emblem(state.era + (next ? 2 : 1))}${era.name}`, tags: ` <small>${state.era + (next ? 2 : 1)}/${ERAS.length}</small>`,
        facts: factsHtml([{ icon: 'villagers', text: String(cap), label: `Room for ${cap} villagers` },
          ...(next ? [] : [{ icon: 'star' as const, text: `${stars}/${STARS.length}`, label: `${stars} of ${STARS.length} stars. Each one brings ${Math.round(STAR_TAXES * 100)}% more taxes` }])]),
        middle: work ? `<p class="about">${escapeHtml(era.desc)}</p>`
          : `<div class="needs">${this.groups.map((g) => this.tile(state, g)).join('')}${figures.map((n) => this.figure(n)).join('')}</div>`,
        actions: work ? lendHtml(state, b, '', 'improve-left')
          : next ? button('go', 'upgrade', `Raise the town hall: become ${withA(era.name)} for ${priceWords(price)}${says}`,
          `<span><b>Raise</b><span class="price">${locked}</span></span>`, `${why ? ' disabled' : ''} data-to="${to.kind}"`) : '',
        over: `<span class="quiets">${button('quiet', 'orders', 'Wishes', `${icon('orders')}<em class="badge" data-dyn="orders" hidden></em>`)}`
          + `${button('quiet', 'research', 'Research', techIcon('research'))}</span>${quietHtml(b)}`,
      };
    });
    if (wrote) this.priceKey = '';
    refreshLend(panel, state, b);
    if (work) setText(panel.dyn('improve-left')!, formatTime(Math.max(0, work.startedAt + improveTime(state, work.to) - state.time)));
    for (const need of figures) {
      const el = panel.dyn(`have-${need.kind}`);
      if (el) setText(el, figure(need));
      panel.fill(need.have / need.need, `fill-${need.kind}`);
    }
    if (next && !work && purse(state) !== this.priceKey) {
      this.priceKey = purse(state);
      markShort(panel.find('[data-act="upgrade"]')!, priceOf(state, improvementCost(state, b.kind)));
    }
    let ready = toGive(state);
    if (caravanHere(state) && state.caravan.order && canFill(state, state.caravan.order)) ready++;
    const badge = panel.dyn('orders')!;
    if (badge.hidden !== !ready) badge.hidden = !ready;
    setText(badge, String(ready));
  }

  private tile(state: GameState, g: HallGroup): string {
    const done = g.have >= g.need;
    const build = g.missing.map((m) => `${m.count > 1 ? `${m.count} × ` : ''}${defNow(state, m.kind).name}`);
    const label = `${g.name}: ${g.have} of ${g.need} ${g.id === 'research' ? 'known' : 'up to date'}${build.length ? `. Still to build: ${build.join(', ')}` : ''}${done ? '' : g.id === 'research' ? '. Show what the school teaches' : '. Show the next one'}`;
    return `<button class="need${done ? '' : ' low'}" data-act="group" data-group="${g.id}" aria-label="${label}">${g.id === 'research' ? techIcon('research') : icon(g.icon)}`
      + `<span class="bar"><i style="transform: scaleX(${(g.have / g.need).toFixed(3)})"></i></span><b>${done ? icon('check') : `${g.have}/${g.need}`}</b></button>`;
  }

  private figure(need: EraNeed): string {
    return `<button class="need${need.met ? '' : ' low'}" data-act="${FIGURES[need.kind]!}" data-need="${need.kind}" aria-label="${need.text}${need.met ? ', done' : `, ${figure(need)}`}">`
      + `${icon(iconName(need.emoji))}<span class="bar"><i data-dyn="fill-${need.kind}"></i></span>${need.met ? `<b>${icon('check')}</b>` : dyn(`have-${need.kind}`, figure(need))}</button>`;
  }

  act(act: string, target: HTMLElement, state: GameState): void {
    if (act === 'upgrade') {
      const to = BUILDINGS[this.building.kind].upgradeTo;
      if (to) this.handlers.upgrade(this.building.id, to);
      return;
    }
    if (act !== 'group') {
      this.handlers.other(act);
      return;
    }
    const group = hallGroups(state).find((g) => g.id === target.dataset.group);
    if (!group) return;
    if (group.id === 'research') {
      this.handlers.other('research');
      return;
    }
    // What is being worked on needs nothing more: it shows only when it is all there is.
    const idle = group.behind.filter((id) => !working(state, id));
    const waiting = [...(idle.length || group.missing.length ? idle : group.behind), ...group.missing.map((m) => m.kind)];
    if (!waiting.length) return;
    // After the one shown last, going round; what it was may be done by now.
    const last = this.turn[group.id];
    const next = waiting[last === undefined ? 0 : (waiting.indexOf(last) + 1) % waiting.length]!;
    this.turn[group.id] = next;
    if (typeof next === 'number') this.handlers.show(next);
    else this.handlers.build(next);
  }

  closed(): void {
    this.handlers.mark(null);
  }
}

/** Is it still being built or improved? */
function working(state: GameState, id: number): boolean {
  const b = state.byId.get(id);
  return !!(b?.construction || b?.improvement);
}

function figure(need: EraNeed): string {
  return `${number(Math.floor(need.have))}/${number(need.need)}${need.kind === 'happiness' ? '%' : ''}`;
}
