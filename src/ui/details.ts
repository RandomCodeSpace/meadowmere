// What the strip shows about one thing: a building, a plot of land for sale, or
// a resource. The town hall has a view of its own (hall.ts).

import { icon, iconName, type IconName } from '../icons';
import {
  BUILDINGS, CROPS, CROP_ORDER, ERAS, HAND_SECONDS, IRRIGATION_GROWTH, NEED_INFO, NEED_ORDER, REGION_INFO, WEATHER, isKind,
  type BuildingDef, type BuildingKind, type CropKind, type ProduceDef,
} from '../sim/defs';
import { regionEra } from '../sim/eras';
import { automated, handsFamily, handsOn, speedOf } from '../sim/hands';
import { improveAllPlan } from '../sim/improve';
import { buildTime, hands, improveTime } from '../sim/research';
import { cropPaceNote, momentAt, producePaceNote, produceRate } from '../sim/seasons';
import { cropGrowthRate, weatherGrowthRate } from '../sim/sim';
import {
  amountOf, canLendHand, cropProgress, cropStage, defNow, improvementCost, isIrrigated, landError, plotLevel, plotPrice, plotRect, plotsForSale, plotsOwned, produceProgress, produceReady,
  regionAt, upgradeError, waitsForRoom, type Building, type GameState,
} from '../sim/state';
import { seasonAt, weatherAt } from '../sim/weather';
import { withA } from '../sim/words';
import { cropCard, cropIcon, markShort, pictureOf, priceHtml, priceWords } from './build';
import { escapeHtml, formatTime, number, rate, setAttr, setText, toggle } from './dom';
import { awningOf, factsHtml, factsOf, gainsOf, type Fact } from './facts';
import {
  flow, given, limit, lookOf, priceOf, ruleName, sourcesOf, stock, stuck, type Resource,
} from './resources';
import { button, dyn, note, type Panel, type PanelView, type Parts } from './panel';
import { firstMaker, laterMaker, roomHelp } from './play';
import { moodIcon } from './topbar';

export type Subject =
  | { type: 'building'; building: Building }
  | { type: 'plot'; plot: number }
  | { type: 'resource'; resource: Resource };

/** Does what a button of the strip says: its `data-act`, and the button. */
export type DetailsAct = (act: string, button: HTMLElement, subject: Subject) => void;

const REGION_ICONS: Record<string, IconName> = { valley: 'building', hills: 'mountains', river: 'waves', forest: 'pine', road: 'caravan' };

/** How far something has come: its picture, a bar that fills and the time left. */
function progress(picture: IconName, label: string, more = ''): string {
  return `<div class="work" role="group" aria-label="${label}">${icon(picture)}<span><span class="bar"><i data-dyn="growth"></i></span><span class="left">${dyn('left')}${more}</span></span></div>`;
}

/** A harvest or a batch goes in whole or waits. In place of the button that brings it in: the way to what helps (see roomHelp). */
const MAKE_ROOM = button('go', 'room', 'No room in store. See what helps', `${icon('crate')}<span><b>Make room</b></span>`);

const paceNote = (pace: string): string => {
  if (!pace) return '';
  const [symbol, ...words] = pace.split(' ');
  return `<small class="pace">${icon(iconName(symbol!))}${escapeHtml(words.join(' '))}</small>`;
};

/** Moving a building and clearing it (or stopping the work on it), over the strip's right end: what can be done with any of them. */
export function quietHtml(b: Building): string {
  const work = b.construction?.kind ?? b.improvement?.to;
  const clear = work ? `${b.construction ? 'Cancel' : 'Stop'} work on ${BUILDINGS[work].name}` : `Clear ${BUILDINGS[b.kind].name}`;
  return `<span class="quiets">${button('quiet', 'move', 'Move', icon('move'))}`
    + `${!work && BUILDINGS[b.kind].removable === false ? '' : button('quiet', 'remove', clear, icon('sweep'))}</span>`;
}

/**
 * Improving every building like this one with one tap: how many, and the whole
 * price. While the village is at it: how many are still to come, and a stop.
 * Nothing for a building that is the only one behind.
 */
export function allHtml(state: GameState, b: Building): string {
  const plan = improveAllPlan(state, b.kind);
  if (!plan || (plan.count < 2 && !plan.on)) return '';
  if (plan.on) {
    return `<span class="all">${icon('hammer')}<b class="line">${plan.count} to go</b>${button('danger', 'improve-stop', 'Begin no more of them', '<span><b>Stop</b></span>')}</span>`;
  }
  const price = priceOf(state, plan.cost);
  return `<span class="all">${button('also', 'improve-all', `Improve all ${plan.count} for ${priceWords(price)}. ${plan.now} can begin now`,
    `${icon('upgrade')}<span><b>Improve ${plan.count}</b><span class="price">${priceHtml(price)}</span></span>`)}</span>`;
}

/**
 * What there is to do while the builders are at work: lending them a hand, with
 * the time the work still takes. Pale while they need none (see `refreshLend`).
 */
export function lendHtml(state: GameState, b: Building, picture: string, left: string, rank: 'go' | 'also' = 'go'): string {
  const work = BUILDINGS[(b.construction?.kind ?? b.improvement?.to)!].name;
  return button(rank, 'lend', `Lend the builders a hand: ${work} is ready ${HAND_SECONDS} seconds sooner`,
    `${picture}<span><b>Lend a hand</b><span class="price">${icon('hammer')}${dyn(left)}</span></span>`, canLendHand(state, b) ? '' : ' disabled');
}

/** Keeps that button true between two writes. */
export function refreshLend(panel: Panel, state: GameState, b: Building): void {
  const el = panel.find('[data-act="lend"]') as HTMLButtonElement | null;
  const off = !canLendHand(state, b);
  if (el && el.disabled !== off) el.disabled = off;
}

/** The button that improves a building in place, or says what opens it or how long the work still takes. `rank` is `also` beside something more pressing. */
export function upgradeHtml(state: GameState, b: Building, baseUrl: string, rank: 'go' | 'also' = 'go'): string {
  const def = BUILDINGS[b.kind];
  if (!def.upgradeTo) return '';
  const to = BUILDINGS[def.upgradeTo];
  const why = upgradeError(state, b);
  const price = priceOf(state, improvementCost(state, b.kind));
  const locked = why === 'level' ? `${icon('locked')}${icon('star')}<b>${to.level}</b>`
    : why === 'era' ? `${icon('locked')}<b>${ERAS[to.era ?? 0]!.name}</b>` : why === 'needs' ? `${icon('locked')}${priceHtml(price)}` : '';
  const says = why === 'level' ? `. Opens at level ${to.level}` : why === 'era' ? `. Opens when you become ${withA(ERAS[to.era ?? 0]!.name)}`
    : why === 'needs' ? '. The village is not ready yet' : why ? '. Not enough to pay for it' : '';
  const gains = gainsOf(def, to, state.era);
  const name = isKind(b.kind, 'townhall') ? ERAS[state.era + 1]?.name ?? to.name : to.name;
  if (why === 'busy') {
    return lendHtml(state, b, pictureOf(to.kind, state.era, baseUrl), 'improve-left', rank);
  }
  const label = `Upgrade to ${to.name} for ${priceWords(price)}${gains.length ? `. ${gains.map((g) => g.label).join(', ')}` : ''}${says}`;
  return button(rank, 'upgrade', label, `${pictureOf(to.kind, state.era, baseUrl)}<span><b>${name}</b><span class="price">`
    + `${locked || `${!why || rank === 'go' ? factsHtml(gains.slice(0, 1)) : ''}${priceHtml(price)}`}</span></span>`, `${why ? ' disabled' : ''} data-to="${to.kind}"`);
}

/** Keeps that button true between two writes: the time its work still takes, and in coral what the village cannot pay for yet. */
export function refreshUpgrade(panel: Panel, state: GameState, b: Building): void {
  const { improvement } = b;
  if (improvement) setText(panel.dyn('improve-left')!, formatTime(improveTime(state, improvement.to) - (state.time - improvement.startedAt)));
  refreshLend(panel, state, b);
  const el = panel.find('[data-act="upgrade"]');
  if (el && BUILDINGS[b.kind].upgradeTo) markShort(el, priceOf(state, improvementCost(state, b.kind)));
}

export class DetailsView implements PanelView {
  private panel!: Panel;

  constructor(readonly subject: Subject, private baseUrl: string, private onAct: DetailsAct) {}

  get id(): Subject['type'] {
    return this.subject.type;
  }

  act(act: string, button: HTMLElement): void {
    this.onAct(act, button, this.subject);
  }

  /** The era the pictures are of. */
  private era = 0;
  /** The button that improves all like this one, as it is now. */
  private all = '';

  update(panel: Panel, state: GameState): void {
    this.panel = panel;
    this.era = state.era;
    const subject = this.subject;
    if (subject.type === 'plot') this.plot(state, subject.plot);
    else if (subject.type === 'resource') this.resource(state, subject.resource);
    else this.building(state, subject.building);
  }

  private write(key: string, awning: string, parts: () => Parts): void {
    this.panel.write(`${key}|${this.era}|${this.all}`, awning, 'Details', parts);
  }

  private dyn(name: string): HTMLElement | null {
    return this.panel.dyn(name);
  }

  private fill(share: number): void {
    this.panel.fill(share);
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
      const reason = error === 'sea' ? 'Out in the sea: not for sale' : error === 'adjacent' ? 'Buy the land beside it first'
        : error === 'level' ? `Buy it at level ${level}`
          : error === 'era' ? 'Opens in a later era' : error === 'coins' ? 'Not enough coins' : error === 'owned' ? 'Yours already' : '';
      return {
        who: icon(REGION_ICONS[region]!), name,
        facts: factsHtml([
          { icon: 'map', text: `${plotsOwned(state)}/${plotsForSale(state)}`, label: `${plotsOwned(state)} of ${plotsForSale(state)} plots are yours` },
          // The button shows what is in the way: then the price stands here.
          locked ? { icon: 'coins', text: number(price), label: `Costs ${number(price)} coins` } : { icon: 'star', text: String(level), label: `Opens at level ${level}` },
        ]),
        middle: error === 'adjacent' || error === 'sea' ? note('map', reason, true) : info ? `<p class="about">${info.desc}</p>` : '',
        actions: error === 'owned' || error === 'sea' ? '' : button('go', 'buy', error ? `${reason}. ${number(price)} coins` : `Buy this land for ${number(price)} coins`,
          `<span><b>Buy</b><span class="price">${locked || cost}</span></span>`, `${error ? ' disabled' : ''} data-plot="${plot}" data-price="${price}"`),
      };
    });
  }

  // ---- A resource -----------------------------------------------------------------

  private resource(state: GameState, resource: Resource): void {
    const most = limit(state, resource);
    const look = lookOf(state, resource);
    const sources = sourcesOf(state, resource).slice(0, 4);
    // Full, and something waits: then what makes room is all there is to say.
    const what = ruleName(resource);
    const help = what !== 'coins' && stuck(state, resource) ? roomHelp(state, what) : null;
    const barn = help?.improve;
    // Nothing makes it yet: what does, one tap away.
    const make = help || what === 'coins' ? null : firstMaker(state, what);
    // Or what will, once the village may build it.
    const later = help || what === 'coins' ? null : laterMaker(state, what);
    this.write(`resource|${resource}|${look.name}|${most}|${help ? `${help.text}|${barn && upgradeError(state, barn)}|${state.coins >= defNow(state, 'barn').cost}` : `${sources.join()}|${make}`}`, 'plant', () => {
      /** Opens Build with it in hand. */
      const buildButton = (kind: BuildingKind, act: string): string => button('go', act, `Build: ${defNow(state, kind).name}, ${number(defNow(state, kind).cost)} coins`,
        `${pictureOf(defNow(state, kind).kind, this.era, this.baseUrl)}<span><b>${defNow(state, kind).name}</b><span class="price">${icon('coins')}<b>${number(defNow(state, kind).cost)}</b></span></span>`, ` data-kind="${kind}"`);
      if (help) {
        return {
          who: icon(look.icon), name: look.name, facts: `<span class="fact">${dyn('stock')}</span>`, middle: note('crate', escapeHtml(help.text), true),
          actions: barn ? upgradeHtml(state, barn, this.baseUrl)
            : help.build ? buildButton(help.build, 'make-room')
              : help.wish ? button('go', 'make-room', 'Show the wish', '<span><b>Show me</b></span>')
                : help.ship ? button('go', 'make-room', 'Show the ship', '<span><b>Show me</b></span>')
                  : help.site ? button('go', 'make-room', help.text.slice(help.text.indexOf('.') + 2), '<span><b>Show me</b></span>')
                    : help.show ? button('go', 'make-room', `Show the ${BUILDINGS[help.show.kind].name}`, '<span><b>Show me</b></span>') : '',
        };
      }
      const from = sources.map((kind) => `<span class="mini" role="img" aria-label="${defNow(state, kind).name}">${pictureOf(defNow(state, kind).kind, this.era, this.baseUrl)}</span>`).join('');
      const uses: Fact[] = resource === 'food' ? [{ icon: 'villagers', text: '', label: 'Villagers eat it' }]
        : [{ icon: 'hammer', text: '', label: 'Building' }, { icon: 'upgrade', text: '', label: 'Upgrades' }];
      if (resource === 'coins') uses.unshift({ icon: 'seeds', text: '', label: 'Seeds' });
      return {
        who: icon(look.icon), name: look.name,
        facts: `<span class="fact">${dyn('stock')}</span>`,
        middle: `<div class="flow"><span class="from">${from}${look.wild ? icon(look.wild) : ''}</span>${dyn('gain')}<i class="arrow"></i>${icon(look.icon)}<i class="arrow"></i>`
          + `${dyn('use')}<span class="to">${uses.map((u) => `<span role="img" aria-label="${u.label}">${icon(u.icon)}</span>`).join('')}</span></div>`,
        actions: make ? buildButton(make, 'make') : later ? button('go', 'wait', `${BUILDINGS[later.kind].name}: opens ${later.era === undefined ? `at level ${later.level}` : `in the ${ERAS[later.era]!.name}`}`,
          `${pictureOf(later.kind, this.era, this.baseUrl)}<span><b>${BUILDINGS[later.kind].name}</b><span class="price">${icon('locked')}${later.era === undefined ? icon('star') : ''}<b>${later.era === undefined ? later.level : ERAS[later.era]!.name}</b></span></span>`, ' disabled') : '',
      };
    });
    const have = Math.floor(stock(state, resource));
    setText(this.dyn('stock')!, most === null ? number(have) : `${number(have)} / ${number(most)}`);
    if (help) {
      if (barn) refreshUpgrade(this.panel, state, barn);
      return;
    }
    const { gain, use } = flow(state, resource);
    setText(this.dyn('gain')!, `+${rate(gain)}/min`);
    setText(this.dyn('use')!, use ? `−${rate(use)}/min` : '');
  }

  // ---- A building -------------------------------------------------------------------

  private building(state: GameState, b: Building): void {
    this.all = b.construction ? '' : allHtml(state, b);
    if (b.construction) this.site(state, b);
    else if (BUILDINGS[b.kind].housing) this.home(state, b);
    else if (isKind(b.kind, 'field')) this.field(state, b);
    else if (BUILDINGS[b.kind].produce) this.workplace(state, b, BUILDINGS[b.kind].produce!);
    else this.other(state, b);
    refreshUpgrade(this.panel, state, b);
  }

  private site(state: GameState, b: Building): void {
    const site = b.construction!;
    const target = BUILDINGS[site.kind];
    this.write(`site|${b.id}|${site.kind}|${site.startedAt}`, awningOf(site.kind), () => ({
      who: pictureOf(site.kind, this.era, this.baseUrl), name: target.name, facts: factsHtml(factsOf(target, state.era).slice(0, 3)),
      middle: progress('building', 'Under construction'),
      actions: lendHtml(state, b, icon('hammer'), 'site-left'),
      over: this.all + quietHtml(b),
    }));
    const total = buildTime(state, site.kind);
    const elapsed = Math.max(0, state.time - site.startedAt);
    this.fill(total > 0 ? elapsed / total : 1);
    setText(this.dyn('left')!, formatTime(Math.max(0, total - elapsed)));
    setText(this.dyn('site-left')!, `−${HAND_SECONDS}s`);
    refreshLend(this.panel, state, b);
  }

  private home(state: GameState, b: Building): void {
    const def = BUILDINGS[b.kind];
    this.write(`home|${b.id}|${b.kind}|${upgradeError(state, b)}`, 'homes', () => ({
      who: pictureOf(b.kind, this.era, this.baseUrl), name: def.name,
      facts: `<span class="fact">${icon('villagers')}${dyn('residents')}</span><span class="fact"><span data-dyn="mood"></span>${dyn('happy')}</span>`,
      middle: `<div class="needs">${NEED_ORDER.map((need) => `<button class="need" data-act="need" data-need="${need}">`
        + `${icon(iconName(NEED_INFO[need].emoji))}<span class="bar"><i data-dyn="need-${need}"></i></span><b data-dyn="state-${need}"></b></button>`).join('')}</div>`,
      actions: upgradeHtml(state, b, this.baseUrl), over: this.all + quietHtml(b),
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
      const box = this.panel.find(`[data-need="${need}"]`)!;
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
        middle: (crop && !ripe ? progress(cropIcon(crop.kind), 'Growing', paceNote(pace)) : '') + (row ? `<div class="keep">${row}</div>` : ''),
        actions: (full ? MAKE_ROOM : ripe ? button('go', 'harvest', `Harvest ${crop!.name.toLowerCase()}`, `${icon('sickle')}<span><b>Harvest</b></span>`) : '')
          + upgradeHtml(state, b, this.baseUrl, ripe ? 'also' : 'go'),
        over: this.all + quietHtml(b),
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
        middle: ready ? '' : progress(gives.icon, `${p.name} on the way`, paceNote(pace)),
        actions: (full ? MAKE_ROOM : ready ? button('go', 'collect', `Collect ${amount} ${gives.name}`,
          `<span><b>Collect</b><span class="price"><span class="cost">${icon(gives.icon)}<b>+${number(amount)}</b></span></span></span>`) : '')
          + upgradeHtml(state, b, this.baseUrl, ready ? 'also' : 'go'),
        over: this.all + quietHtml(b),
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
      actions: upgradeHtml(state, b, this.baseUrl), over: this.all + quietHtml(b),
    }));
  }
}
