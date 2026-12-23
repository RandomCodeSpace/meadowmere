// What stands along the top and in the bottom corners while no menu is open:
// the level, the goal, the resources, villagers and happiness, and the tools.
// All of it lies straight on the village (src/ui/menus.css, `.cut`).

import { emblem, icon, type IconName } from '../icons';
import { MAX_LEVEL, SEASONS, WEATHER } from '../sim/defs';
import { populationCap } from '../sim/eras';
import { QUESTS, currentQuest, goalIndex, hallOf } from '../sim/quests';
import { toGive } from '../sim/requests';
import { xpForLevel, type GameState } from '../sim/state';
import { canFill, caravanHere } from '../sim/trade';
import { seasonAt, weatherAt } from '../sim/weather';
import { $, compact, number, setAttr, setHtml, setText, toggle } from './dom';
import { RESOURCES, limit, lookOf, stock, stuck, type Resource, type ResourceLook } from './resources';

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
/** What the goal needs beside the level, in widths of the level's square: flag, a count of up to three digits and two lines of words. */
const GOAL_WIDTH = 5;
/** And for each digit more ("524/700"). */
const GOAL_DIGIT = 0.37;
/** And this much more before long numbers come back, and before the words go back beside the flag (under it the numbers
 *  stand closer, see menus.css): more than each of the two takes, or the whole row flips to and fro in every frame. */
const LONG_NUMBERS = 1.6;
const WORDS_BESIDE = 0.6;

/** How the row makes room for the goal. */
export interface Fit { narrow: boolean; short: boolean; under: boolean }

/**
 * How to make room next, from how it is made now and the widths that gave
 * (pixels: the whole row, the numbers in it, the level's square), and from the
 * digits in the goal's count. The goal
 * always keeps its words: with little room the numbers are written short
 * first, and only if that is not enough the words go under the flag. One step
 * at a time, because each changes the widths.
 */
export function fitGoal(now: Fit, { all, numbers, level, digits = 0 }: { all: number; numbers: number; level: number; digits?: number }): Fit {
  const narrow = all < NARROW;
  const free = level ? (all - numbers) / level - 1 - GOAL_DIGIT * Math.max(0, digits - 3) : Infinity;
  return {
    narrow,
    short: narrow || now.under || free < GOAL_WIDTH + (now.short ? LONG_NUMBERS : 0),
    under: !narrow && now.short && free < GOAL_WIDTH + (now.under ? WORDS_BESIDE : 0),
  };
}

interface Stat {
  el: HTMLElement;
  value: HTMLElement;
  bar: HTMLElement | null;
  shown: number;
  most: number | null;
  low: boolean;
  /** What was made waits for room. */
  stuck: boolean;
  short: boolean;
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
  private ui = $('#ui');
  private fitted: Fit = { narrow: false, short: false, under: false };
  private questKey = '';
  private questState: GameState | null = null;
  private popKey = '';
  private moodIconKey = '';
  private moodShown = -1;
  private levelShown = -1;
  private skyKey = '';
  private ordersShown = -1;
  private upgradesShown = -1;

  constructor() {
    // The pictures that never change.
    for (const [id, name] of FIXED) $(id).querySelector('.art')!.outerHTML = icon(name);
    const ruler = $('#ruler');
    const top = $('#top');
    this.room.all = ruler.clientWidth;
    this.fit();
    // From here on widths come from the observer, which knows them anyway: nothing asks for a layout, and what follows from them waits for the next update.
    const watch = new ResizeObserver((entries) => {
      for (const { target, borderBoxSize } of entries) this.room[target === ruler ? 'all' : target === top ? 'numbers' : 'level'] = borderBoxSize[0]!.inlineSize;
    });
    for (const el of [ruler, top, this.sky]) watch.observe(el);
    for (const id of RESOURCES) {
      const el = $(`#stat-${id}`);
      this.stats.set(id, { el, value: el.querySelector('b')!, bar: el.querySelector('.bar i'), shown: NaN, most: null, low: false, stuck: false, short: false, look: null });
    }
  }

  /** What the observer saw last: the width of the whole row, of the numbers in it, and of the level's square; and how many digits the goal's count has. */
  private room = { all: 0, numbers: 0, level: 0, digits: 0 };

  private fit(): void {
    this.fitted = fitGoal(this.fitted, this.room);
    toggle(this.ui, 'narrow', this.fitted.narrow);
    toggle(this.ui, 'goal-under', this.fitted.under);
  }

  /** `clock` is the time as the menus write it, `upgrades` how many buildings can be improved now. */
  update(state: GameState, clock: string, upgrades: number): void {
    this.fit();
    for (const [id, stat] of this.stats) {
      // The three stores have a bar to say how full they are: in the late ages, with a long goal beside them, there is no room for every digit.
      const write = this.fitted.short || id !== 'coins' ? compact : number;
      const have = Math.floor(stock(state, id));
      const most = limit(state, id);
      // A material can change its name and picture with the age.
      const look = lookOf(state, id);
      const low = id === 'food' && state.population > 0 && state.food < state.population * 3;
      const full = stuck(state, id);
      if (have === stat.shown && most === stat.most && look === stat.look && this.fitted.short === stat.short && low === stat.low && full === stat.stuck) continue;
      setText(stat.value, write(have));
      if (look !== stat.look) {
        stat.look = look;
        stat.el.querySelector('.art')!.outerHTML = icon(look.icon);
        stat.el.style.setProperty('--bar', look.colour);
      }
      // Coming in by the handful, a number gives a little jump.
      if (have >= stat.shown + 5) this.bump(stat.el);
      stat.shown = have;
      stat.most = most;
      stat.low = low;
      stat.stuck = full;
      stat.short = this.fitted.short;
      setAttr(stat.el, 'aria-label', `${look.name}: ${number(have)}${most === null ? '' : ` of ${number(most)}`}${full ? ', full' : ''}`);
      if (most === null || !stat.bar) continue;
      const fill = `scaleX(${Math.min(1, have / most).toFixed(3)})`;
      if (stat.bar.style.transform !== fill) stat.bar.style.transform = fill;
      toggle(stat.el, 'full', have >= most);
      toggle(stat.el, 'stuck', full);
      if (id === 'food') toggle(stat.el, 'low', low);
    }

    // Homes beyond what the era houses stand empty: the count says so, until the hall is raised.
    const cap = populationCap(state.era);
    const beds = Math.min(cap, state.housing);
    const popLow = state.housing > cap && state.population >= cap;
    const popKey = `${state.population}|${beds}|${popLow ? 1 : 0}`;
    if (popKey !== this.popKey) {
      this.popKey = popKey;
      setText(this.popVal, String(state.population));
      toggle(this.pop, 'low', popLow);
      setAttr(this.pop, 'aria-label', `Villagers: ${state.population}, beds for ${beds}`);
    }
    const mood = Math.round(state.happiness);
    const moodName = moodIcon(state.happiness);
    if (moodName !== this.moodIconKey) {
      this.moodIconKey = moodName;
      setHtml(this.happyIco, icon(moodName));
    }
    if (mood !== this.moodShown) {
      this.moodShown = mood;
      setText(this.happyVal, `${mood}%`);
      setAttr(this.happy, 'aria-label', `Happiness ${mood}%`);
    }

    if (state.level !== this.levelShown) {
      this.levelShown = state.level;
      setText(this.level, String(state.level));
    }
    const from = xpForLevel(state.level);
    const to = state.level >= MAX_LEVEL ? from : xpForLevel(state.level + 1);
    const fill = `scaleX(${(to > from ? Math.min(1, (state.xp - from) / (to - from)) : 1).toFixed(2)})`;
    if (this.xp.style.transform !== fill) this.xp.style.transform = fill;
    const season = seasonAt(state);
    const weather = weatherAt(state);
    const skyKey = `${state.level}|${season}|${weather}|${clock}`;
    if (skyKey !== this.skyKey) {
      this.skyKey = skyKey;
      setAttr(this.sky, 'aria-label', `Level ${state.level}. ${SEASONS[season].name}, ${WEATHER[weather].name.toLowerCase()}, ${clock}`);
    }

    let ready = toGive(state);
    if (caravanHere(state) && state.caravan.order && canFill(state, state.caravan.order)) ready++;
    if (ready !== this.ordersShown) {
      this.ordersShown = ready;
      this.badge(this.orders, ready, '');
    }
    if (upgrades !== this.upgradesShown) {
      this.upgradesShown = upgrades;
      this.badge(this.build, upgrades, icon('upgrade'));
    }
    this.goal(state);
  }

  private badge(el: HTMLElement, count: number, before: string): void {
    if (el.hidden !== (count === 0)) el.hidden = count === 0;
    if (count) setHtml(el, before + count);
  }

  private goal(state: GameState): void {
    const st = state.stats;
    // Coins count for a goal of saving them.
    const at = goalIndex(state);
    const key = `${state.rev}|${at}|${QUESTS[at]?.saves === undefined ? '' : Math.floor(state.coins)}|${state.population}|${Math.round(state.happiness)}|${st.planted}|${st.harvested}|${st.filled}|${st.collected}|${st.upgraded}|${st.traded}|${st.caravans}|${state.techRev}|${state.level}`;
    if (state === this.questState && key === this.questKey) return;
    this.questState = state;
    this.questKey = key;
    const goal = currentQuest(state);
    if (this.quest.hidden !== !goal) this.quest.hidden = !goal;
    if (!goal) return;
    const count = `${number(goal.current)}/${number(goal.target)}`;
    this.room.digits = count.replace(/\D/g, '').length;
    this.fit();
    const hall = hallOf(goal.quest);
    setHtml(this.quest, `${hall === undefined ? icon('goal') : emblem(hall + 1)}<b class="count">${count}</b><span class="what">${goal.quest.text}</span>`);
    setAttr(this.quest, 'aria-label', `Goal: ${goal.quest.text}, ${count}. Reward ${goal.quest.reward} coins${goal.quest.wood ? ` and ${goal.quest.wood} wood` : ''}`);
  }

  private bump(el: HTMLElement): void {
    el.classList.remove('bump');
    requestAnimationFrame(() => el.classList.add('bump'));
  }
}
