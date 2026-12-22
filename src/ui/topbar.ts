// What stands along the top and in the bottom corners while no menu is open:
// the level, the goal, the resources, villagers and happiness, and the tools.
// All of it lies straight on the village (src/ui/menus.css, `.cut`).

import { icon, type IconName } from '../icons';
import { MAX_LEVEL, SEASONS, WEATHER } from '../sim/defs';
import { populationCap } from '../sim/eras';
import { currentQuest } from '../sim/quests';
import { xpForLevel, type GameState } from '../sim/state';
import { canFill, caravanHere } from '../sim/trade';
import { seasonAt, weatherAt } from '../sim/weather';
import { $, compact, number, setAttr, setHtml, setText, toggle } from './dom';
import { RESOURCES, limit, lookOf, stock, type Resource, type ResourceLook } from './resources';

/** A mood picture for a happiness of 0 to 100. */
export function moodIcon(happiness: number): IconName {
  return happiness >= 80 ? 'happy' : happiness >= 60 ? 'content' : happiness >= 40 ? 'neutral' : happiness >= 25 ? 'sad' : 'angry';
}

const FIXED: readonly [string, IconName][] = [
  ['#stat-pop', 'villagers'], ['#btn-settings', 'settings'], ['#btn-orders', 'orders'], ['#btn-town', 'map'], ['#btn-news', 'letter'],
  ['#toolbar [data-tool="seed"]', 'seeds'], ['#toolbar [data-tool="build"]', 'hammer'],
];

/** With less than this between the safe areas (pixels), long numbers are written short and menus.css packs closer. */
const NARROW = 680;

interface Stat {
  el: HTMLElement;
  value: HTMLElement;
  bar: HTMLElement | null;
  shown: number;
  look: ResourceLook | null;
}

export class TopBar {
  private stats = new Map<Resource, Stat>();
  private pop = $('#stat-pop');
  private popVal = this.pop.querySelector('b')!;
  private happy = $('#stat-happy');
  private happyIco = this.happy.querySelector('.ico')!;
  private happyVal = this.happy.querySelector('b')!;
  private sky = $('#sky');
  private level = $('#level-badge');
  private xp = $('#xp-fill');
  private quest = $('#quest');
  private orders = $('#btn-orders').querySelector<HTMLElement>('.badge')!;
  private build = $('#toolbar [data-tool="build"]').querySelector<HTMLElement>('.badge')!;
  private narrow = false;
  private questKey = '';
  private questState: GameState | null = null;

  constructor() {
    // The pictures that never change.
    for (const [id, name] of FIXED) $(id).querySelector('.art')!.outerHTML = icon(name);
    const ui = $('#ui');
    const ruler = $('#ruler');
    const measure = (): void => {
      this.narrow = ruler.clientWidth < NARROW;
      toggle(ui, 'narrow', this.narrow);
    };
    measure();
    new ResizeObserver(measure).observe(ruler);
    for (const id of RESOURCES) {
      const el = $(`#stat-${id}`);
      this.stats.set(id, { el, value: el.querySelector('b')!, bar: el.querySelector('.bar i'), shown: NaN, look: null });
    }
  }

  /** `clock` is the time as the menus write it, `upgrades` how many buildings can be improved now. */
  update(state: GameState, clock: string, upgrades: number): void {
    const write = this.narrow ? compact : number;
    for (const [id, stat] of this.stats) {
      const have = Math.floor(stock(state, id));
      const most = limit(state, id);
      setText(stat.value, write(have));
      // A material can change its name and picture with the age.
      const look = lookOf(state, id);
      if (look !== stat.look) {
        stat.look = look;
        stat.el.querySelector('.art')!.outerHTML = icon(look.icon);
        stat.el.style.setProperty('--bar', look.colour);
      }
      // Coming in by the handful, a number gives a little jump.
      if (have >= stat.shown + 5) this.bump(stat.el);
      stat.shown = have;
      setAttr(stat.el, 'aria-label', `${look.name}: ${number(have)}${most === null ? '' : ` of ${number(most)}`}`);
      if (most === null || !stat.bar) continue;
      const fill = `scaleX(${Math.min(1, have / most).toFixed(3)})`;
      if (stat.bar.style.transform !== fill) stat.bar.style.transform = fill;
      toggle(stat.el, 'full', have >= most);
      if (id === 'food') toggle(stat.el, 'low', state.population > 0 && state.food < state.population * 3);
    }

    // Homes beyond what the era houses stand empty: the count says so, until the hall is raised.
    const cap = populationCap(state.era);
    const beds = Math.min(cap, state.housing);
    setText(this.popVal, String(state.population));
    toggle(this.pop, 'low', state.housing > cap && state.population >= cap);
    setAttr(this.pop, 'aria-label', `Villagers: ${state.population}, beds for ${beds}`);
    const mood = Math.round(state.happiness);
    setHtml(this.happyIco, icon(moodIcon(state.happiness)));
    setText(this.happyVal, `${mood}%`);
    setAttr(this.happy, 'aria-label', `Happiness ${mood}%`);

    setText(this.level, String(state.level));
    const from = xpForLevel(state.level);
    const to = state.level >= MAX_LEVEL ? from : xpForLevel(state.level + 1);
    const fill = `scaleX(${(to > from ? Math.min(1, (state.xp - from) / (to - from)) : 1).toFixed(2)})`;
    if (this.xp.style.transform !== fill) this.xp.style.transform = fill;
    setAttr(this.sky, 'aria-label', `Level ${state.level}. ${SEASONS[seasonAt(state)].name}, ${WEATHER[weatherAt(state)].name.toLowerCase()}, ${clock}`);

    let ready = 0;
    for (const slot of state.orders) if (slot.order && canFill(state, slot.order)) ready++;
    if (caravanHere(state) && state.caravan.order && canFill(state, state.caravan.order)) ready++;
    this.badge(this.orders, ready, '');
    this.badge(this.build, upgrades, icon('upgrade'));
    this.goal(state);
  }

  private badge(el: HTMLElement, count: number, before: string): void {
    if (el.hidden !== (count === 0)) el.hidden = count === 0;
    if (count) setHtml(el, before + count);
  }

  private goal(state: GameState): void {
    // While the player is new the goal says what to do; later the flag and the count are enough.
    const words = state.level < 3;
    toggle(this.quest, 'words', words);
    const st = state.stats;
    const key = `${state.rev}|${state.quest}|${state.population}|${Math.round(state.happiness)}|${st.planted}|${st.harvested}|${st.filled}|${st.collected}|${st.upgraded}|${st.traded}|${st.caravans}|${state.perkRev}|${state.level}`;
    if (state === this.questState && key === this.questKey) return;
    this.questState = state;
    this.questKey = key;
    const goal = currentQuest(state);
    if (this.quest.hidden !== !goal) this.quest.hidden = !goal;
    if (!goal) return;
    const count = `${goal.current}/${goal.target}`;
    setHtml(this.quest, `${icon('goal')}<b class="count">${count}</b>${words ? `<span class="what">${goal.quest.text}</span>` : ''}`);
    setAttr(this.quest, 'aria-label', `Goal: ${goal.quest.text}, ${count}. Reward ${goal.quest.reward} coins`);
  }

  private bump(el: HTMLElement): void {
    el.classList.remove('bump');
    void el.offsetWidth;
    el.classList.add('bump');
  }
}
