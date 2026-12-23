// The Build and Plant strips: a row of pictures with price tags, the groups
// standing over the strip, and a line on what is picked. See docs/menus.md.

import { thumbFile } from '../assets';
import { icon, iconName, type IconName } from '../icons';
import { thumbnailOf } from '../render/pack';
import { BUILD_GROUPS, groupOf, kindOpen, prettyPart, tabLock, toPutUp, type BuildGroup, type GroupId, type TabLock } from '../sim/categories';
import {
  BUILDINGS, BUILD_LIMITS, CROPS, CROP_ORDER, ERAS, PLOT_COUNT, REGION_INFO, isKind, type BuildingKind, type CropKind,
} from '../sim/defs';
import { regionEra } from '../sim/eras';
import { isGreatWork } from '../sim/greatworks';
import { cropTag } from '../sim/seasons';
import { seedFor } from '../sim/seeds';
import { atBuildLimit, buildLimit, buildingCount, canPutUp, defNow, upgradeError, xpForLevel, type Building, type GameState } from '../sim/state';
import { seasonAt } from '../sim/weather';
import { withA } from '../sim/words';
import { $, escapeHtml, forget, formatTime, number, setAttr, setHtml, toggle } from './dom';
import { factsHtml, factsOf, placeOf } from './facts';
import type { Tool } from './hud';
import { given, materialSource, priceOf, purse, type PricePart } from './resources';
import { CROSS, Strip } from './strip';

export interface BuildHandlers {
  setTool(tool: Tool): void;
  select(building: Building | null): void;
  toast(text: string, kind?: 'good' | 'bad' | 'info'): void;
  /** Opens what can be improved now. */
  upgrades(): void;
  click(): void;
}

/** A building's picture for a card or a panel, as a village of this era builds it. */
export function pictureOf(kind: BuildingKind, era: number, baseUrl: string): string {
  const key = thumbnailOf(kind, era);
  return key ? `<img class="pic" src="${baseUrl}${thumbFile(key)}" alt="" draggable="false">` : `<span class="pic">${BUILDINGS[kind].emoji}</span>`;
}

/** A price as pictures with numbers. What the village is short of is marked by `markShort`. */
export function priceHtml(price: readonly PricePart[]): string {
  return price.map((p) => `<span class="cost" data-part="${p.id}">${icon(p.icon)}<b>${number(p.need)}</b></span>`).join('');
}

/** Marks the parts of a price the village is short of. True when any is. */
export function markShort(el: Element, price: readonly PricePart[]): boolean {
  let short = false;
  for (const p of price) {
    if (p.have < p.need) short = true;
  }
  el.querySelectorAll('.cost').forEach((part, i) => toggle(part, 'short', !!price[i] && price[i].have < price[i].need));
  return short;
}

/** A price in words, for screen readers. */
export const priceWords = (price: readonly PricePart[]): string => price.map((p) => `${p.need} ${p.name}`).join(', ');

/** The picture of a crop: its harvest. */
export const cropIcon = (crop: CropKind): IconName => iconName(CROPS[crop].emoji);

/** Why a crop that takes its time is suggested to a player who is seldom at the fields. */
const WHY_FIRST: Partial<Record<CropKind, string>> = {
  potato: 'Potatoes wait for you while you are away from the fields.',
  corn: 'Corn waits for you while you are away from the fields.',
};

/** A crop's card: in Plant, and in the details of a field, where `act` is what a tap on it does. */
export function cropCard(state: GameState, crop: CropKind, active: boolean, act?: 'plant' | 'assign'): string {
  const def = CROPS[crop];
  const locked = state.level < def.level;
  const season = locked ? null : cropTag(crop, seasonAt(state));
  const label = locked ? `${def.name}, opens at level ${def.level}`
    : `${def.name}, ${def.cost} coins, ${formatTime(def.growTime)}, ${def.food} food${season ? `, ${season.text.toLowerCase()}` : ''}`;
  return `<button class="card crop${active ? ' active' : ''}${locked ? ' locked' : ''}" aria-label="${label}" data-crop="${crop}"${act ? ` data-act="${act}"` : ''}`
    + `${locked && act ? ' disabled' : ''}>${icon(cropIcon(crop))}`
    + (season ? `<span class="season ${season.cls}">${icon(season.cls === 'good' ? 'upgrade' : 'decline')}</span>` : '')
    + `<span class="tag">${locked ? `${icon('locked')}<b>${def.level}</b>` : `<span class="cost" data-part="coins">${icon('coins')}<b>${def.cost}</b></span><b class="time">${formatTime(def.growTime)}</b>`}</span></button>`;
}

/** What opens a group of the build menu that has nothing to build yet, in a few words. */
function lockWords(state: GameState, group: BuildGroup, lock: TabLock): string {
  if (lock.need === 'level') {
    return `🔒 ${group.name} opens at level ${lock.level}: ${Math.max(0, Math.ceil(xpForLevel(lock.level) - state.xp))} ⭐ to go`;
  }
  if (lock.need === 'era') return `🔒 ${group.name} opens when you become ${withA(ERAS[lock.era]!.name)}`;
  const region = REGION_INFO[lock.region];
  const era = regionEra(lock.region);
  return `${region.emoji} Buy land in the ${region.name} first${state.era < era ? ', once you are ' + withA(ERAS[era]!.name) : ''}`;
}

export class BuildStrip {
  readonly root = $('#palette');
  private tabs = $('#tabs');
  private cards = $('#cards');
  private note = this.root.querySelector<HTMLButtonElement>('.note')!;
  private strip: Strip;
  private tool: Tool = { type: 'none' };
  private group: GroupId = 'homes';
  private lastKind: Partial<Record<GroupId, BuildingKind>> = {};
  private lastCrop: CropKind = 'wheat';
  /** The seed that Plant put first when it was opened, because it suits the player (see src/sim/seeds.ts). */
  private suits: CropKind | null = null;
  /** The player has picked another than that one: Plant opens on theirs. */
  private ownSeed = false;
  /** Why it is first has been said since the game was opened. */
  private saidWhy = false;
  /** How far each group's row was scrolled when the player left it. */
  private left: Partial<Record<GroupId | 'plant', number>> = {};
  private state: GameState | null = null;
  private rowKey = '';
  private picked = '';
  private stockKey = '';
  private tabsKey = '';
  private prices: { el: HTMLElement; kind: BuildingKind | null; coins: number }[] = [];

  constructor(private handlers: BuildHandlers, private baseUrl: string) {
    this.strip = new Strip(this.root, () => handlers.setTool({ type: 'none' }));
    const close = this.root.querySelector('.close')!;
    close.innerHTML = CROSS;
    close.addEventListener('click', () => {
      handlers.click();
      handlers.setTool({ type: 'none' });
    });
    this.tabs.addEventListener('click', (e) => {
      const tab = (e.target as Element).closest<HTMLElement>('button');
      if (!tab || !this.state) return;
      handlers.click();
      if (tab.id === 'btn-upgrades') {
        handlers.upgrades();
        return;
      }
      const group = BUILD_GROUPS.find((g) => g.id === tab.dataset.group)!;
      // A group with nothing to build yet still opens, to show what is coming, and says what opens it.
      const lock = tabLock(this.state, group.kinds);
      if (lock) handlers.toast(lockWords(this.state, group, lock), 'info');
      this.open(group.id);
    });
    this.note.addEventListener('click', () => {
      handlers.click();
      setAttr(this.note, 'aria-expanded', String(this.note.getAttribute('aria-expanded') !== 'true'));
    });
    this.cards.addEventListener('click', (e) => {
      const card = (e.target as Element).closest<HTMLElement>('.card');
      if (!card || !this.state) return;
      handlers.click();
      if (card.dataset.crop) this.pickCrop(this.state, card.dataset.crop as CropKind);
      else this.pickKind(this.state, card.dataset.kind as BuildingKind);
    });
  }

  /** The crop Plant opens on: the one that suits the player, until they pick another; else the one planted last. */
  get crop(): CropKind {
    return (!this.ownSeed && this.state && seedFor(this.state)) || this.lastCrop;
  }

  /** Opens Build where the player left it, or on a group: the same card picked, the row scrolled as it was. */
  open(group: GroupId = this.group): void {
    this.handlers.setTool({ type: 'build', kind: this.kindFor(group) });
  }

  setTool(tool: Tool): void {
    const before = this.tool;
    this.tool = tool;
    if (before.type !== 'none') this.left[before.type === 'build' ? this.group : 'plant'] = this.strip.offset;
    if (tool.type === 'build') {
      this.group = groupOf(tool.kind).id;
      this.lastKind[this.group] = tool.kind;
      if (tool.kind === 'canal' && !(before.type === 'build' && before.kind === 'canal')) {
        this.handlers.toast('⛏️ Mark tiles from the water’s edge. Villagers dig the canal.', 'info');
      }
    } else if (tool.type === 'seed') {
      this.lastCrop = tool.crop;
      if (before.type !== 'seed') this.suggest(tool.crop);
    }
    // Opened again, the cards are put in order again.
    if (before.type !== tool.type) this.rowKey = '';
    if (this.state) this.update(this.state);
  }

  /** Plant opens: what suits the player stands first, and once a visit a line says why. */
  private suggest(crop: CropKind): void {
    this.suits = this.state && seedFor(this.state);
    const why = this.suits && WHY_FIRST[this.suits];
    if (!why || crop !== this.suits || this.saidWhy) return;
    this.saidWhy = true;
    this.handlers.toast(`${CROPS[crop].emoji} ${why}`, 'info');
  }

  /** Forgets what the player last picked. Call when a fresh village starts. */
  reset(): void {
    this.group = 'homes';
    this.lastKind = {};
    this.lastCrop = 'wheat';
    this.suits = null;
    this.ownSeed = this.saidWhy = false;
    this.left = {};
    this.rowKey = '';
  }

  /** The card a group opens on: the one last picked there, else a Great Work that waits for its place, else its first open card, else its first. */
  private kindFor(group: GroupId): BuildingKind {
    const last = this.lastKind[group];
    const state = this.state;
    // What is put up only once has no card any more when it stands.
    if (last && state && !atBuildLimit(state, last) && (!BUILDINGS[last].gift || canPutUp(state, last))) return last;
    const work = state && group === 'pretty' && toPutUp(state).find(isGreatWork);
    if (work) return work;
    const kinds = BUILD_GROUPS.find((g) => g.id === group)!.kinds;
    return (state && kinds.find((kind) => kindOpen(state, kind) && !atBuildLimit(state, kind))) || last || kinds[0]!;
  }

  private pickCrop(state: GameState, crop: CropKind): void {
    const def = CROPS[crop];
    if (state.level < def.level) {
      this.handlers.toast(`🔒 ${def.name} opens at level ${def.level}: ${Math.max(0, Math.ceil(xpForLevel(def.level) - state.xp))} ⭐ to go`, 'info');
      return;
    }
    const short = Math.ceil(def.cost - state.coins);
    if (short > 0) this.handlers.toast(`${def.emoji} ${short} 🪙 more to go`, 'bad');
    this.ownSeed = this.suits !== null && crop !== this.suits;
    this.handlers.setTool({ type: 'seed', crop });
  }

  private pickKind(state: GameState, kind: BuildingKind): void {
    const def = BUILDINGS[kind];
    if (state.level < def.level) {
      this.handlers.toast(`🔒 ${def.name} opens at level ${def.level}: ${Math.max(0, Math.ceil(xpForLevel(def.level) - state.xp))} ⭐ to go`, 'info');
      return;
    }
    if (state.era < (def.era ?? 0)) {
      this.handlers.toast(`🔒 ${def.name} opens when you become ${withA(ERAS[def.era!]!.name)}`, 'info');
      return;
    }
    if (atBuildLimit(state, kind)) {
      // No more of these: show one that can be improved instead.
      const same = state.buildings.filter((b) => isKind(b.kind, kind) && BUILDINGS[b.kind].upgradeTo);
      const better = same.find((b) => !upgradeError(state, b)) ?? same[0];
      const more = BUILD_LIMITS[kind]!.findIndex((most) => most > buildingCount(state, kind));
      if (better) this.handlers.select(better);
      else this.handlers.toast(more > state.era ? `Become ${withA(ERAS[more]!.name)} to build another ${def.name}` : `You have every ${def.name} there can be`, 'info');
      return;
    }
    // Still picked, so the player can see it, but say plainly why it will not build yet.
    const now = defNow(state, kind);
    const short = priceOf(state, now).filter((p) => p.have < p.need).pop();
    if (short?.id === 'coins') this.handlers.toast(`${now.name}: ${short.need - short.have} 🪙 more to go`, 'bad');
    else if (short) this.handlers.toast(`${now.name}: ${materialSource(state, short.good!)}`, 'bad');
    this.handlers.setTool({ type: 'build', kind });
  }

  update(state: GameState, upgrades = this.upgrades): void {
    this.state = state;
    this.upgrades = upgrades;
    const tool = this.tool;
    if (this.root.hidden !== (tool.type === 'none')) this.root.hidden = tool.type === 'none';
    if (tool.type === 'none') return;

    const build = tool.type === 'build';
    let owned = 0;
    for (let p = 0; p < PLOT_COUNT; p++) if (state.owned[p]) owned = (owned * 31 + p + 1) | 0;
    const won = build && this.group === 'pretty' ? toPutUp(state) : [];
    const rowKey = `${build ? this.group : 'plant'}|${won.join()}|${state.level}|${state.era}|${build ? '' : seasonAt(state)}`;
    const pick = tool.type === 'build' ? tool.kind : tool.crop;
    const rebuilt = rowKey !== this.rowKey;
    if (rebuilt) {
      this.rowKey = rowKey;
      this.stockKey = this.picked = '';
      setAttr(this.root, 'data-awning', build ? this.group : 'plant');
      setAttr(this.root, 'aria-label', build ? 'Build' : 'Plant');
      this.cards.innerHTML = build ? this.kindCards(state, won) : [...CROP_ORDER].sort((a, b) => Number(b === this.suits) - Number(a === this.suits)).map((c) => cropCard(state, c, false)).join('');
      this.prices = [...this.cards.querySelectorAll<HTMLElement>('.card:not(.locked)')].map((el) => {
        const kind = (el.dataset.kind as BuildingKind | undefined) ?? null;
        return { el, kind, coins: kind ? defNow(state, kind).cost : CROPS[el.dataset.crop as CropKind].cost };
      });
      this.strip.measure();
    }
    this.refreshTabs(state, build, owned);
    this.refreshStock(state);
    if (pick !== this.picked) {
      this.picked = pick;
      for (const card of this.cards.querySelectorAll<HTMLElement>('.card')) {
        const on = (card.dataset.kind ?? card.dataset.crop) === pick;
        toggle(card, 'active', on);
        setAttr(card, 'aria-pressed', String(on));
      }
      setAttr(this.note, 'aria-expanded', 'false');
      if (rebuilt) this.strip.to(this.left[build ? this.group : 'plant'] ?? 0);
      this.strip.show(this.cards.querySelector('.card.active')!);
    }
  }

  private upgrades = 0;

  /** `won` is what waits to be put up for nothing: it stands first. */
  private kindCards(state: GameState, won: readonly BuildingKind[]): string {
    // What can be built now stands first, then what the village has all it may of, then what is still to come.
    const rank = (kind: BuildingKind): number => (!kindOpen(state, kind) ? 2 : atBuildLimit(state, kind) ? 1 : 0);
    const kinds = BUILD_GROUPS.find((g) => g.id === this.group)!.kinds
      .map((kind, i) => ({ kind, i, rank: rank(kind) })).sort((a, b) => a.rank - b.rank || a.i - b.i);
    let html = won.map((kind) => this.kindCard(state, kind, false)).join('');
    if (html) html += '<i class="gap"></i>';
    let part = '';
    for (const { kind, rank: r } of kinds) {
      if (this.group === 'pretty' && r === 0 && prettyPart(kind) !== part) {
        if (part) html += '<i class="gap"></i>';
        part = prettyPart(kind);
      }
      html += this.kindCard(state, kind, r === 2);
    }
    return html;
  }

  private kindCard(state: GameState, kind: BuildingKind, locked: boolean): string {
    // Still closed: what opens it, and what it is called then.
    const def = locked ? BUILDINGS[kind] : defNow(state, kind);
    const price = priceOf(state, def);
    const byLevel = state.level < def.level;
    const free = !locked && def.gift;
    const label = free ? `${def.name}, yours to put up` : locked ? `${def.name}, opens ${byLevel ? `at level ${def.level}` : `when you become ${withA(ERAS[def.era ?? 0]!.name)}`}` : `${def.name}, ${priceWords(price)}`;
    const tag = free ? icon(isGreatWork(kind) ? 'hammer' : 'festival') : locked ? `${icon('locked')}<b>${byLevel ? def.level : ERAS[def.era ?? 0]!.name}</b>`
      : priceHtml(price) + (BUILD_LIMITS[kind] ? `<span class="done">${icon('check')}<b class="quota"></b></span>` : '');
    return `<button class="card${locked ? ' locked' : ''}" data-kind="${kind}" aria-label="${escapeHtml(label)}">${pictureOf(def.kind, state.era, this.baseUrl)}<span class="tag">${tag}</span></button>`;
  }

  private refreshTabs(state: GameState, show: boolean, owned: number): void {
    const key = show ? `${this.group}|${state.level}|${state.era}|${owned}|${this.upgrades}` : '';
    if (key === this.tabsKey) return;
    this.tabsKey = key;
    let html = '';
    if (show) {
      for (const g of BUILD_GROUPS) {
        const lock = tabLock(state, g.kinds);
        const on = g.id === this.group;
        html += `<button data-group="${g.id}" class="tab${on ? ' active' : ''}${lock ? ' locked' : ''}" aria-pressed="${on}" aria-label="${g.name}: ${g.what}">`
          + `${icon(g.icon)}${on ? `<b>${g.name}</b>` : ''}${lock ? `<span class="lock">${icon('locked')}</span>` : ''}</button>`;
      }
      if (this.upgrades) html += `<button id="btn-upgrades" class="tab" aria-label="Ready to upgrade: ${this.upgrades}">${icon('upgrade')}<b class="cut">${this.upgrades}</b></button>`;
    }
    this.tabs.innerHTML = html;
  }

  /** What the player can pay for, how many stand, and the line on the picked card. */
  private refreshStock(state: GameState): void {
    const tool = this.tool;
    if (tool.type === 'none') return;
    const key = `${purse(state)}|${state.rev}|${tool.type === 'build' ? tool.kind : tool.crop}`;
    if (key === this.stockKey) return;
    this.stockKey = key;
    for (const { el, kind, coins } of this.prices) {
      if (!kind) {
        toggle(el.querySelector('.cost')!, 'short', state.coins < coins);
        toggle(el, 'poor', state.coins < coins);
        continue;
      }
      toggle(el, 'poor', markShort(el, priceOf(state, defNow(state, kind))));
      const most = buildLimit(kind, state.era);
      if (most === undefined) continue;
      const count = buildingCount(state, kind);
      el.querySelector('.quota')!.textContent = `${count}/${most}`;
      toggle(el, 'full', count >= most);
    }
    if (tool.type === 'build') this.noteKind(state, tool.kind);
    else this.noteCrop(state, tool.crop);
  }

  private noteKind(state: GameState, kind: BuildingKind): void {
    const def = defNow(state, kind);
    const most = buildLimit(kind, state.era);
    // Where it goes comes first: with that wrong, nothing else matters.
    const place = placeOf(def);
    const facts = [...(place ? [place] : []), ...factsOf(def, state.era)];
    setHtml(this.note, `<span class="about cut">${escapeHtml(def.desc)}</span>`
      + `<span class="line"><b class="name">${escapeHtml(def.name)}</b>${factsHtml(facts.slice(0, 2))}`
      + (most === undefined ? '' : `<b class="quota" aria-label="${buildingCount(state, kind)} of ${most} built">${buildingCount(state, kind)}/${most}</b>`) + '</span>');
  }

  private noteCrop(state: GameState, crop: CropKind): void {
    const def = CROPS[crop];
    const season = cropTag(crop, seasonAt(state));
    const food = given('food', state.era);
    setHtml(this.note, `<span class="line"><b class="name">${def.name}</b>`
      + factsHtml([
        { icon: food.icon, text: `+${def.food}`, label: `${def.food} ${food.name} a harvest` },
        ...(season ? [{ icon: season.cls === 'good' ? 'upgrade' as const : 'decline' as const, text: season.text, label: season.text }] : []),
      ]) + '</span>');
  }

  /** Writes everything again on the next update. */
  refresh(): void {
    this.rowKey = this.tabsKey = '';
    forget(this.note);
  }
}
