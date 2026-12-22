// The strip about one thing: a building, a plot of land for sale, or a
// resource. Who it is on the left, how it is doing in the middle, what can be
// done with it on the right, beside close. See docs/menus.md.

import { icon, iconName, type IconName } from '../icons';
import {
  BUILDINGS, CROPS, CROP_ORDER, ERAS, IRRIGATION_GROWTH, NEED_INFO, NEED_ORDER, PLOT_COUNT, REGION_INFO, WEATHER, isKind,
  type BuildingDef, type CropKind, type ProduceDef,
} from '../sim/defs';
import { eraNeeds, populationCap, regionEra, type EraNeed } from '../sim/eras';
import { automated, handsFamily, handsOn, speedOf } from '../sim/hands';
import { buildTime, hands, improveTime } from '../sim/research';
import { cropPaceNote, momentAt, producePaceNote, produceRate } from '../sim/seasons';
import { cropGrowthRate, weatherGrowthRate } from '../sim/sim';
import {
  amountOf, cropProgress, cropStage, improvementCost, isIrrigated, landError, plotLevel, plotPrice, plotRect, plotsOwned, produceProgress, produceReady,
  regionAt, upgradeError, waitsForRoom, type Building, type GameState,
} from '../sim/state';
import { seasonAt, weatherAt } from '../sim/weather';
import { cropCard, cropIcon, markShort, pictureOf, priceHtml, priceWords } from './build';
import { $, escapeHtml, formatTime, number, rate, setAttr, setText, toggle } from './dom';
import { awningOf, factsHtml, factsOf, gainsOf, type Fact } from './facts';
import {
  flow, given, limit, lookOf, priceOf, purse, sourcesOf, stock, type Resource,
} from './resources';
import { CROSS, Strip } from './strip';
import { moodIcon } from './topbar';

export type Subject =
  | { type: 'building'; building: Building }
  | { type: 'plot'; plot: number }
  | { type: 'resource'; resource: Resource };

export interface DetailsHandlers {
  close(): void;
  /** A button of the strip was pressed: its `data-act`, and the button. */
  act(act: string, button: HTMLElement, subject: Subject): void;
}

interface Parts {
  /** The picture on the left. */
  who: string;
  /** The heading, and the facts under it. */
  name: string;
  tags?: string;
  facts: string;
  middle?: string;
  actions?: string;
  /** What lies over the strip's right end: moving it, and clearing it, well away from the green button. */
  quiet?: string;
}

/** The school's button, and the hall's, for the list of what can be researched. */
const RESEARCH_ICON = iconName('📖');
const REGION_ICONS: Record<string, IconName> = { valley: 'building', hills: 'mountains', river: 'waves', forest: 'pine', road: 'caravan' };

/** A button with a picture and a word or a price: `go` is the one thing to do here, `also` the others. */
function button(rank: 'go' | 'also' | 'quiet', act: string, label: string, body: string, more = ''): string {
  return `<button class="btn ${rank}" data-act="${act}" aria-label="${escapeHtml(label)}"${more}>${body}</button>`;
}

const dyn = (name: string, text = ''): string => `<b data-dyn="${name}">${text}</b>`;

/** How far something has come: its picture, a bar that fills and the time left. */
function progress(picture: IconName, label: string, more = ''): string {
  return `<div class="work" role="group" aria-label="${label}">${icon(picture)}<span><span class="bar"><i data-dyn="growth"></i></span><span class="left">${dyn('left')}${more}</span></span></div>`;
}

/** A short note in the middle: something to know, or in coral something that is in the way. */
function note(picture: IconName, text: string, bad = false): string {
  return `<p class="say${bad ? ' bad' : ''}">${icon(picture)}<span>${text}</span></p>`;
}

/** A harvest or a batch goes in whole or waits: nothing is lost, and nothing goes in. */
const NO_ROOM = note('crate', 'No room in store', true);

const paceNote = (pace: string): string => {
  if (!pace) return '';
  const [symbol, ...words] = pace.split(' ');
  return `<small class="pace">${icon(iconName(symbol!))}${escapeHtml(words.join(' '))}</small>`;
};

export class DetailsStrip {
  readonly root = $('#panel');
  private track = this.root.querySelector<HTMLElement>('.track')!;
  private acts = this.root.querySelector<HTMLElement>('.acts')!;
  private over = this.root.querySelector<HTMLElement>('.over')!;
  private strip: Strip;
  private subject: Subject | null = null;
  private key = '';
  private priceKey = '';
  /**
   * True once a finger has gone down on the strip since it opened. The tap on
   * the map that opens it ends with a click where the finger is, which can be
   * on one of its buttons: only a press that starts on the strip counts.
   */
  private pressed = false;

  constructor(handlers: DetailsHandlers, private baseUrl: string) {
    this.strip = new Strip(this.root, () => handlers.close());
    this.root.querySelector('.close')!.innerHTML = CROSS;
    this.root.addEventListener('pointerdown', () => { this.pressed = true; });
    this.root.addEventListener('click', (e) => {
      // A click with no press (detail 0) comes from a keyboard or a screen reader.
      if (!this.pressed && e.detail !== 0) return;
      const target = (e.target as Element).closest<HTMLElement>('[data-act]');
      if (!target || !this.subject) return;
      if (target.dataset.act === 'close') handlers.close();
      handlers.act(target.dataset.act!, target, this.subject);
    });
  }

  /** True while the strip is about a resource: nothing on the map is picked then. */
  get resourceOpen(): boolean {
    return this.subject?.type === 'resource';
  }

  show(subject: Subject | null): void {
    this.subject = subject;
    this.key = '';
    this.pressed = false;
  }

  /** The era the pictures are of. */
  private era = 0;

  update(state: GameState): void {
    this.era = state.era;
    const subject = this.subject;
    if (this.root.hidden !== !subject) this.root.hidden = !subject;
    if (!subject) return;
    if (subject.type === 'plot') this.plot(state, subject.plot);
    else if (subject.type === 'resource') this.resource(state, subject.resource);
    else this.building(state, subject.building);
  }

  /** Writes the strip when `key` changed. True when it did. */
  private write(what: string, awning: string, parts: () => Parts): boolean {
    const key = `${what}|${this.era}`;
    if (key === this.key) return false;
    const fresh = this.key === '';
    this.key = key;
    this.priceKey = '';
    const p = parts();
    setAttr(this.root, 'data-awning', awning);
    this.track.innerHTML = `<span class="who">${p.who}</span><div class="name"><h2>${p.name}${p.tags ?? ''}</h2><div class="facts">${p.facts}</div></div>`
      + `<div class="middle">${p.middle ?? ''}</div>`;
    this.acts.innerHTML = p.actions ?? '';
    this.over.innerHTML = p.quiet ?? '';
    this.strip.measure();
    if (fresh) this.strip.to(0);
    return true;
  }

  private dyn(name: string): HTMLElement | null {
    return this.root.querySelector(`[data-dyn="${name}"]`);
  }

  private fill(share: number): void {
    const bar = this.dyn('growth');
    if (bar) bar.style.transform = `scaleX(${Math.min(1, Math.max(0, share)).toFixed(3)})`;
  }

  // ---- Land for sale ------------------------------------------------------------

  private plot(state: GameState, plot: number): void {
    const error = landError(state, plot);
    const price = plotPrice(state, plot);
    const level = plotLevel(state, plot);
    const key = `plot|${plot}|${error}|${price}|${level}|${plotsOwned(state)}`;
    this.write(key, 'land', () => {
      const r = plotRect(plot);
      const region = regionAt(r.x + Math.floor(r.w / 2), r.y + Math.floor(r.h / 2));
      const info = region === 'valley' ? null : REGION_INFO[region];
      const name = info ? info.name : 'Wild land';
      const cost = `<span class="cost${error === 'coins' ? ' short' : ''}">${icon('coins')}<b>${number(price)}</b></span>`;
      const locked = error === 'level' ? `${icon('locked')}${icon('star')}<b>${level}</b>`
        : error === 'era' && region !== 'valley' ? `${icon('locked')}<b>${ERAS[regionEra(region)]!.name}</b>` : '';
      const reason = error === 'adjacent' ? 'Buy the land beside it first'
        : error === 'level' ? `Buy it at level ${level}`
          : error === 'era' ? 'Opens in a later era' : error === 'coins' ? 'Not enough coins' : error === 'owned' ? 'Yours already' : '';
      return {
        who: icon(REGION_ICONS[region]!), name,
        facts: factsHtml([
          { icon: 'map', text: `${plotsOwned(state)}/${PLOT_COUNT}`, label: `${plotsOwned(state)} of ${PLOT_COUNT} plots are yours` },
          // The button shows what is in the way: then the price stands here.
          locked ? { icon: 'coins', text: number(price), label: `Costs ${number(price)} coins` } : { icon: 'star', text: String(level), label: `Opens at level ${level}` },
        ]),
        middle: error === 'adjacent' ? note('map', reason, true) : info ? `<p class="about">${info.desc}</p>` : '',
        actions: error === 'owned' ? '' : button('go', 'buy', error ? `${reason}. ${number(price)} coins` : `Buy this land for ${number(price)} coins`,
          `<span><b>Buy</b><span class="price">${locked || cost}</span></span>`, `${error ? ' disabled' : ''} data-plot="${plot}" data-price="${price}"`),
      };
    });
  }

  // ---- A resource -----------------------------------------------------------------

  private resource(state: GameState, resource: Resource): void {
    const most = limit(state, resource);
    const look = lookOf(state, resource);
    const sources = sourcesOf(state, resource).slice(0, 4);
    this.write(`resource|${resource}|${look.name}|${most}|${sources.join()}`, 'plant', () => {
      const from = sources.map((kind) => `<span class="mini" role="img" aria-label="${BUILDINGS[kind].name}">${pictureOf(kind, this.era, this.baseUrl)}</span>`).join('');
      const uses: Fact[] = resource === 'food' ? [{ icon: 'villagers', text: '', label: 'Villagers eat it' }]
        : [{ icon: 'hammer', text: '', label: 'Building' }, { icon: 'upgrade', text: '', label: 'Upgrades' }];
      if (resource === 'coins') uses.unshift({ icon: 'seeds', text: '', label: 'Seeds' });
      return {
        who: icon(look.icon), name: look.name,
        facts: `<span class="fact">${dyn('stock')}</span>`,
        middle: `<div class="flow"><span class="from">${from}${look.wild ? icon(look.wild) : ''}</span>${dyn('gain')}<i class="arrow"></i>${icon(look.icon)}<i class="arrow"></i>`
          + `${dyn('use')}<span class="to">${uses.map((u) => `<span role="img" aria-label="${u.label}">${icon(u.icon)}</span>`).join('')}</span></div>`,
      };
    });
    const { gain, use } = flow(state, resource);
    const have = Math.floor(stock(state, resource));
    setText(this.dyn('stock')!, most === null ? number(have) : `${number(have)} / ${number(most)}`);
    setText(this.dyn('gain')!, `+${rate(gain)}/min`);
    setText(this.dyn('use')!, use ? `−${rate(use)}/min` : '');
  }

  // ---- A building -------------------------------------------------------------------

  private building(state: GameState, b: Building): void {
    if (b.construction) this.site(state, b);
    else if (BUILDINGS[b.kind].housing) this.home(state, b);
    else if (isKind(b.kind, 'townhall')) this.hall(state, b);
    else if (b.kind === 'field') this.field(state, b);
    else if (BUILDINGS[b.kind].produce) this.workplace(state, b, BUILDINGS[b.kind].produce!);
    else this.other(state, b);
    this.markPrices(state, b);
    const { improvement } = b;
    if (improvement) setText(this.dyn('improve-left')!, formatTime(improveTime(state, improvement.to) - (state.time - improvement.startedAt)));
  }

  /** What the village cannot pay for yet shows in coral. */
  private markPrices(state: GameState, b: Building): void {
    const key = purse(state);
    if (key === this.priceKey) return;
    this.priceKey = key;
    const el = this.acts.querySelector('[data-act="upgrade"]');
    const to = BUILDINGS[b.kind].upgradeTo;
    if (el && to) markShort(el, priceOf(state, improvementCost(state, b.kind)));
  }

  /** Moving a building and clearing it (or stopping the work on it): what can be done with any of them. */
  private quiet(b: Building): string {
    const work = b.construction?.kind ?? b.improvement?.to;
    return button('quiet', 'move', 'Move', icon('glove')) + (work ? button('quiet', 'remove', `${b.construction ? 'Cancel' : 'Stop'} work on ${BUILDINGS[work].name}`, icon('sweep'))
      : BUILDINGS[b.kind].removable === false ? '' : button('quiet', 'remove', `Clear ${BUILDINGS[b.kind].name}`, icon('sweep')));
  }

  /** The button that improves a building in place, or says what opens it or how long the work still takes. `rank` is `also` beside something more pressing. */
  private upgrade(state: GameState, b: Building, rank: 'go' | 'also' = 'go'): string {
    const def = BUILDINGS[b.kind];
    if (!def.upgradeTo) return '';
    const to = BUILDINGS[def.upgradeTo];
    const why = upgradeError(state, b);
    const price = priceOf(state, improvementCost(state, b.kind));
    const locked = why === 'level' ? `${icon('locked')}${icon('star')}<b>${to.level}</b>`
      : why === 'era' ? `${icon('locked')}<b>${ERAS[to.era ?? 0]!.name}</b>` : why === 'needs' ? `${icon('locked')}${priceHtml(price)}` : '';
    const says = why === 'level' ? `. Opens at level ${to.level}` : why === 'era' ? `. Opens when you become a ${ERAS[to.era ?? 0]!.name}`
      : why === 'needs' ? '. The village is not ready yet' : why ? '. Not enough to pay for it' : '';
    const gains = gainsOf(def, to, state.era);
    const name = isKind(b.kind, 'townhall') ? ERAS[state.era + 1]?.name ?? to.name : to.name;
    if (why === 'busy') {
      return `<button class="btn ${rank}" disabled aria-label="Improving to ${escapeHtml(to.name)}">${pictureOf(to.kind, this.era, this.baseUrl)}`
        + `<span><b>${name}</b><span class="price">${icon('hammer')}${dyn('improve-left')}</span></span></button>`;
    }
    const label = `Upgrade to ${to.name} for ${priceWords(price)}${gains.length ? `. ${gains.map((g) => g.label).join(', ')}` : ''}${says}`;
    return button(rank, 'upgrade', label, `${pictureOf(to.kind, this.era, this.baseUrl)}<span><b>${name}</b><span class="price">`
      + `${locked || `${!why || rank === 'go' ? factsHtml(gains.slice(0, 1)) : ''}${priceHtml(price)}`}</span></span>`, `${why ? ' disabled' : ''} data-to="${to.kind}"`);
  }

  private site(state: GameState, b: Building): void {
    const site = b.construction!;
    const target = BUILDINGS[site.kind];
    this.write(`site|${b.id}|${site.kind}|${site.startedAt}`, awningOf(site.kind), () => ({
      who: pictureOf(site.kind, this.era, this.baseUrl), name: target.name, facts: factsHtml(factsOf(target, state.era).slice(0, 3)),
      middle: progress('building', 'Under construction'),
      quiet: this.quiet(b),
    }));
    const total = buildTime(state, site.kind);
    const elapsed = Math.max(0, state.time - site.startedAt);
    this.fill(total > 0 ? elapsed / total : 1);
    setText(this.dyn('left')!, formatTime(Math.max(0, total - elapsed)));
  }

  private home(state: GameState, b: Building): void {
    const def = BUILDINGS[b.kind];
    this.write(`home|${b.id}|${b.kind}|${upgradeError(state, b)}`, 'homes', () => ({
      who: pictureOf(b.kind, this.era, this.baseUrl), name: def.name,
      facts: `<span class="fact">${icon('villagers')}${dyn('residents')}</span><span class="fact"><span data-dyn="mood"></span>${dyn('happy')}</span>`,
      middle: `<div class="needs">${NEED_ORDER.map((need) => `<button class="need" data-act="need" data-need="${need}">`
        + `${icon(iconName(NEED_INFO[need].emoji))}<span class="bar"><i data-dyn="need-${need}"></i></span><b data-dyn="state-${need}"></b></button>`).join('')}</div>`,
      actions: this.upgrade(state, b), quiet: this.quiet(b),
    }));
    setText(this.dyn('residents')!, `${b.residents}/${def.housing}`);
    const mood = this.dyn('mood')!;
    const face = moodIcon(b.happiness);
    if (mood.dataset.face !== face) {
      mood.dataset.face = face;
      mood.innerHTML = icon(face);
    }
    setText(this.dyn('happy')!, `${Math.round(b.happiness)}%`);
    for (const need of NEED_ORDER) {
      const value = b.needs[need];
      const met = value >= 0.995;
      const box = this.track.querySelector(`[data-need="${need}"]`)!;
      toggle(box, 'low', !met);
      setAttr(box, 'aria-label', `${NEED_INFO[need].name} ${Math.round(value * 100)}%${met ? '' : `. ${NEED_INFO[need].hint}`}`);
      const bar = this.dyn(`need-${need}`)!;
      const fill = `scaleX(${value.toFixed(2)})`;
      if (bar.style.transform !== fill) bar.style.transform = fill;
      const state = this.dyn(`state-${need}`)!;
      if (met !== (state.dataset.met === 'yes') || !state.dataset.met) {
        state.dataset.met = met ? 'yes' : 'no';
        state.innerHTML = met ? icon('check') : '';
      }
      if (!met) setText(state, `${Math.round(value * 100)}%`);
    }
  }

  private hall(state: GameState, b: Building): void {
    const now = ERAS[state.era]!;
    const next = ERAS[state.era + 1];
    // While it is being raised all of it is paid: there is nothing left to ask for.
    const needs = b.improvement ? [] : eraNeeds(state, state.era + 1);
    const met = needs.map((n) => (n.met ? 1 : n.group?.missing[0]?.kind ?? 0)).join('|');
    this.write(`hall|${b.kind}|${state.era}|${met}|${upgradeError(state, b)}`, 'hall', () => ({
      who: pictureOf(b.kind, this.era, this.baseUrl), name: now.name,
      tags: ` <small>${state.era + 1}/${ERAS.length}</small>`,
      facts: factsHtml([{ icon: 'villagers', text: String(populationCap(state.era)), label: `Room for ${populationCap(state.era)} villagers in this era` }]),
      // What is still missing stands first.
      middle: b.improvement ? `<p class="about">${escapeHtml(next!.desc)}</p>`
        : `<div class="needs era-needs">${needs.map((need, i) => ({ need, i })).sort((x, y) => Number(x.need.met) - Number(y.need.met) || x.i - y.i)
          .map(({ need, i }) => this.eraNeed(need, i)).join('')}</div>`,
      actions: (next ? this.upgrade(state, b) : '')
        + button('also', 'orders', 'Order board', icon('orders')) + button('also', 'research', 'Research', icon(RESEARCH_ICON)),
      quiet: this.quiet(b),
    }));
    needs.forEach((need, i) => {
      if (!need.met) setText(this.dyn(`era-have-${i}`)!, eraFigure(need));
    });
  }

  /** One thing the next hall needs. A group of buildings is a button: a tap goes to the next one that holds the village back. */
  private eraNeed(need: EraNeed, i: number): string {
    if (need.met) return `<span class="need" role="img" aria-label="${escapeHtml(need.text)}, done">${icon(iconName(need.emoji))}<b>${icon('check')}</b></span>`;
    const { group } = need;
    // What still has to be built shows its own picture.
    const build = group?.missing.map((m) => `${m.count > 1 ? `${m.count} × ` : ''}${BUILDINGS[m.kind].name}`) ?? [];
    const label = `${need.text}, ${eraFigure(need)}${build.length ? `. Still to build: ${build.join(', ')}` : ''}`;
    const body = `${build.length ? pictureOf(group!.missing[0]!.kind, this.era, this.baseUrl) : icon(iconName(need.emoji))}<b data-dyn="era-have-${i}">${eraFigure(need)}</b>`;
    return group ? `<button class="need low" data-act="behind" data-group="${group.group}" aria-label="${escapeHtml(label)}">${body}</button>`
      : `<span class="need low" role="img" aria-label="${escapeHtml(label)}">${body}</span>`;
  }

  /** What stands beside a building's name: that it looks after itself, and for one with hands of its own a switch for them. */
  private auto(state: GameState, b: Building): string {
    const family = handsFamily(b.kind);
    if (family && hands(state, family)) {
      const on = handsOn(state, b);
      return ` <button class="auto-tag${on ? '' : ' off'}" data-act="hands" aria-pressed="${on}" aria-label="${on ? 'Collects itself. Tap to collect by hand' : 'Collected by hand. Tap to let it collect itself'}">${icon('automation')}</button>`;
    }
    return automated(state, b) ? ` <span class="auto-tag" role="img" aria-label="Looks after itself">${icon('automation')}</span>` : '';
  }

  /** What a helper adds to a building, among its facts. */
  private helped(b: Building): Fact[] {
    const more = Math.round(b.bonus * 100);
    return more ? [{ icon: 'upgrade', text: `+${more}%`, label: `Helped by other buildings: ${more}% more` }] : [];
  }

  private field(state: GameState, b: Building): void {
    const crop = b.crop ? CROPS[b.crop.kind] : null;
    const ripe = !!crop && cropStage(state, b) === 3;
    const pace = crop && !ripe ? cropPaceNote(crop.kind, momentAt(state)) : '';
    const wet = isIrrigated(state, b.x, b.y);
    const repeat = hands(state, 'sow');
    const amount = crop ? amountOf(b) : 0;
    const full = waitsForRoom(state, b);
    this.write(`field|${b.id}|${b.kind}|${b.crop?.kind}|${ripe}|${pace}|${wet}|${b.assign}|${full}|${state.techRev}|${state.level}|${seasonAt(state)}|${amount}|${b.bonus}|${upgradeError(state, b)}`, 'farm', () => {
      const food = given('food', state.era);
      const facts: Fact[] = crop ? [{ icon: food.icon, text: `+${amount}`, label: `${amount} ${food.name} a harvest` }] : [];
      facts.push(...this.helped(b));
      if (wet) facts.push({ icon: 'water', text: `+${Math.round(IRRIGATION_GROWTH * 100)}%`, label: `Watered: grows ${Math.round(IRRIGATION_GROWTH * 100)}% faster` });
      const cards = (active: CropKind | null, act: 'plant' | 'assign'): string => CROP_ORDER.map((c) => cropCard(state, c, c === active, act)).join('');
      const stop = b.assign ? `<button class="card crop" data-act="assign" data-crop="" aria-label="Stop planting it again">${icon('glove')}<span class="tag"><b>Stop</b></span></button>` : '';
      const row = !crop && !repeat ? cards(null, 'plant') : repeat ? stop + cards(b.assign, 'assign') : '';
      return {
        who: crop ? icon(cropIcon(crop.kind)) : pictureOf(b.kind, this.era, this.baseUrl),
        name: crop ? crop.name : 'Field', tags: this.auto(state, b), facts: factsHtml(facts),
        middle: (full ? NO_ROOM : '') + (crop && !ripe ? progress(cropIcon(crop.kind), 'Growing', paceNote(pace)) : '') + (row ? `<div class="keep">${row}</div>` : ''),
        actions: (ripe ? button('go', 'harvest', `Harvest ${crop!.name.toLowerCase()}`, `${icon('sickle')}<span><b>Harvest</b></span>`, full ? ' disabled' : '') : '')
          + this.upgrade(state, b, ripe ? 'also' : 'go'),
        quiet: this.quiet(b),
      };
    });
    if (!crop || ripe) return;
    const growth = cropProgress(state, b);
    const speed = cropGrowthRate(state, b) + (speedOf(state, b) - 1) * weatherGrowthRate(WEATHER[weatherAt(state)].rain);
    this.fill(growth);
    setText(this.dyn('left')!, formatTime((crop.growTime * (1 - growth)) / speed));
  }

  private workplace(state: GameState, b: Building, p: ProduceDef): void {
    const def = BUILDINGS[b.kind];
    const ready = produceReady(state, b);
    const full = waitsForRoom(state, b);
    const amount = amountOf(b);
    const moment = momentAt(state);
    const pace = ready ? '' : producePaceNote(p.boost, moment);
    this.write(`work|${b.id}|${b.kind}|${ready}|${full}|${amount}|${b.bonus}|${pace}|${state.techRev}|${state.era}|${upgradeError(state, b)}`, awningOf(b.kind), () => {
      const gives = given(p.gives, state.era);
      const [first, ...more] = factsOf(def, state.era);
      return {
        who: pictureOf(b.kind, this.era, this.baseUrl), name: def.name, tags: this.auto(state, b), facts: factsHtml([first!, ...this.helped(b), ...more].slice(0, 3)),
        middle: full ? NO_ROOM : ready ? '' : progress(gives.icon, `${p.name} on the way`, paceNote(pace)),
        actions: (ready ? button('go', 'collect', `Collect ${amount} ${gives.name}`,
          `<span><b>Collect</b><span class="price"><span class="cost">${icon(gives.icon)}<b>+${number(amount)}</b></span></span></span>`, full ? ' disabled' : '') : '')
          + this.upgrade(state, b, ready ? 'also' : 'go'),
        quiet: this.quiet(b),
      };
    });
    if (ready) return;
    const share = produceProgress(state, b);
    const speed = produceRate(p.boost, moment) + (speedOf(state, b) - 1);
    this.fill(share);
    setText(this.dyn('left')!, speed > 0 ? formatTime((p.seconds * (1 - share)) / speed) : 'Resting');
  }

  private other(state: GameState, b: Building): void {
    const def: BuildingDef = BUILDINGS[b.kind];
    this.write(`other|${b.id}|${b.kind}|${upgradeError(state, b)}`, awningOf(b.kind), () => ({
      who: pictureOf(b.kind, this.era, this.baseUrl), name: def.name, facts: factsHtml(factsOf(def, state.era).slice(0, 4)),
      middle: def.upgradeTo ? '' : `<p class="about">${escapeHtml(def.desc)}</p>`,
      actions: this.upgrade(state, b) + (isKind(b.kind, 'school') ? button('also', 'research', 'Research', icon(RESEARCH_ICON)) : ''), quiet: this.quiet(b),
    }));
  }
}

function eraFigure(need: EraNeed): string {
  return `${number(Math.floor(need.have))}/${number(need.need)}${need.kind === 'happiness' ? '%' : ''}`;
}
