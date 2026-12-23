// What a small thing in the village says when it is tapped: a villager, an
// animal, a crop, a tree, a pond. A name and a few facts, straight over it, and
// at most one button. Longer stories belong to the strip.

import { icon, iconName, type IconName } from '../icons';
import {
  BUILDINGS, CANAL_DIG_SECONDS, IRRIGATION_GROWTH, IRRIGATION_RADIUS, NEED_INFO, REFUND, ROCK_STONE, TREE_REGROW_SECONDS, TREE_WOOD, isKind, FESTIVALS,
  type Trade,
} from '../sim/defs';
import { animalInfo, cropInfo, decorInfo, isClearableNature, isDecorOrPath, natureInfo, petInfo, villagerInfo, villagerName } from '../sim/inspect';
import { requestOf } from '../sim/requests';
import { regionAt, tileIndex, waitsForRoom, type Building, type GameState } from '../sim/state';
import { inSea } from '../sim/shore';
import { fishNear } from '../sim/water';
import { formatTime } from './dom';
import type { Fact } from './facts';
import { given, lookOf } from './resources';
import { moodIcon } from './topbar';

export type LabelKind = 'villager' | 'animal' | 'pet' | 'duck' | 'crop' | 'nature' | 'decor' | 'pond' | 'boat' | 'beyond';
export type LabelAct = 'clear' | 'harvest' | 'collect' | 'open' | 'fill-canal';

export interface Label {
  kind: LabelKind;
  icon: IconName;
  title: string;
  facts: (Fact & { low?: boolean })[];
  action?: { act: LabelAct; text: string; icon: IconName; label: string; gains: Fact[]; go?: boolean };
}

/** What a label is about. */
export type LabelTarget =
  | { type: 'citizen'; id: number }
  /** The same villager, on the day they move in: only their name. */
  | { type: 'newcomer'; id: number }
  | { type: 'animal'; penId: number; index: number }
  | { type: 'pet'; homeId: number; model: 'dog' | 'cat' }
  | { type: 'duck'; id: number }
  | { type: 'boat'; ship: boolean; wx: number; wy: number }
  | { type: 'building'; id: number }
  | { type: 'water'; gx: number; gy: number; wx: number; wy: number }
  | { type: 'beyond'; side: number; wx: number; wy: number };

/** What lies past each edge of the map: north, east, south and west. */
const BEYOND: readonly [IconName, string][] = [
  ['mountains', 'The high fells'], ['waves', 'The open sea'], ['pine', 'The deep woods'], ['path', 'The road west'],
];

const fact = (icon: IconName, text: string, label = text): Fact => ({ icon, text, label });

/** The pace of a crop or a batch as the rules word it ("📈 +15% now · Spring"): its picture and the figure. */
function paceFact(pace: string): Fact[] {
  const figure = /[+−-]\d+%/.exec(pace)?.[0];
  return figure ? [fact(figure.startsWith('+') ? 'upgrade' : 'decline', figure, pace)] : [];
}

/** What to say about a target now, or null when it is gone. */
export function labelOf(state: GameState, target: LabelTarget, trades: ReadonlyMap<number, Trade>): Label | null {
  switch (target.type) {
    case 'citizen': {
      const c = state.citizens.find((x) => x.id === target.id);
      const wish = requestOf(state, target.id);
      // Indoors a villager is asked at home, but only about a wish.
      if (!c || (c.hidden && !wish)) return null;
      const v = villagerInfo(state, c, trades);
      if (wish) return { kind: 'villager', icon: moodIcon(v.happiness), title: v.name, facts: [fact(iconName(wish.emoji), wish.text)] };
      const face = moodIcon(v.happiness);
      return {
        kind: 'villager', icon: face, title: v.name,
        facts: [
          fact('happy', `${v.happiness}%`, `Happiness ${v.happiness}%`), fact('hammer', v.job), fact('home', v.homeName),
          ...(v.need ? [{ ...fact(iconName(NEED_INFO[v.need].emoji), NEED_INFO[v.need].name, v.hint), low: true }] : []),
        ],
      };
    }
    case 'newcomer': {
      const c = state.citizens.find((x) => x.id === target.id);
      return c && !c.hidden ? { kind: 'villager', icon: 'happy', title: `Hello, I am ${villagerName(c.id, state.seed)}!`, facts: [] } : null;
    }
    case 'animal': {
      const pen = state.byId.get(target.penId);
      const a = pen && animalInfo(state, pen);
      if (!pen || !a) return null;
      const { icon, name } = given(a.gives, state.era);
      const gives = [fact(icon, `+${a.amount}`, `${a.amount} ${name}`)];
      return {
        kind: 'animal', icon: iconName(a.emoji), title: a.label,
        facts: a.ready ? [] : [fact('time', Number.isFinite(a.timeLeft) ? formatTime(a.timeLeft) : 'Resting', 'Time left'), ...gives, ...paceFact(a.pace)],
        action: a.ready ? { act: 'collect', text: 'Collect', icon: iconName(a.produceEmoji), label: `Collect ${a.produceName.toLowerCase()}`, gains: gives, go: true }
          : { act: 'open', text: BUILDINGS[pen.kind].name, icon: iconName(a.emoji), label: `${BUILDINGS[pen.kind].name}: more`, gains: [] },
      };
    }
    case 'pet': {
      const p = petInfo(state, target.homeId, target.model);
      return { kind: 'pet', icon: 'pets', title: p.name, facts: [fact('home', p.ownerHome, `Lives at the ${p.ownerHome}`)] };
    }
    case 'duck': return { kind: 'duck', icon: 'duck', title: 'Quack!', facts: [] };
    case 'boat': return { kind: 'boat', icon: 'boat', title: target.ship ? 'Ahoy!' : 'Hello there!', facts: [] };
    case 'beyond': return { kind: 'beyond', icon: BEYOND[target.side]![0], title: BEYOND[target.side]![1], facts: [] };
    case 'water': return water(state, target.gx, target.gy, target.wx, target.wy);
    case 'building': {
      const b = state.byId.get(target.id);
      return b ? standing(state, b) : null;
    }
  }
}

function water(state: GameState, gx: number, gy: number, wx: number, wy: number): Label | null {
  const canal = state.canals.get(tileIndex(gx, gy));
  if (!canal) {
    if (!state.water[tileIndex(gx, gy)]) return null;
    const title = inSea(state, gx, gy) ? 'Sea' : regionAt(gx, gy) === 'river' ? 'River' : 'Pond';
    return {
      kind: 'pond', icon: title === 'Pond' ? 'water' : 'waves', title,
      facts: fishNear(state, wx, wy, 0.95) ? [fact('fishing', 'Catch it from a jetty', 'A fish! Catch it from a jetty, a bridge, a fishing dock or a boathouse close by')] : [],
    };
  }
  const { phase } = canal;
  const share = `${Math.min(100, Math.round((canal.progress / CANAL_DIG_SECONDS) * 100))}%`;
  const back = phase === 'planned' ? BUILDINGS.canal.cost : Math.floor(BUILDINGS.canal.cost * REFUND);
  return {
    kind: 'pond', icon: phase === 'planned' ? 'pickaxe' : phase === 'dug' ? 'soil' : 'water', title: phase === 'planned' ? 'Planned canal' : phase === 'dug' ? 'Dry ditch' : 'Canal',
    facts: [
      ...(phase === 'planned' ? [fact('pickaxe', share, `${share} dug`)] : []),
      ...(phase === 'dug' ? [fact('water', 'Needs water', 'Fills when it meets water')]
        : [fact('wheat', `+${Math.round(IRRIGATION_GROWTH * 100)}%`, `Fields within ${IRRIGATION_RADIUS} tiles grow ${Math.round(IRRIGATION_GROWTH * 100)}% faster`), fact('water', `${IRRIGATION_RADIUS} tiles`)]),
    ],
    action: {
      act: 'fill-canal', text: phase === 'planned' ? 'Cancel' : 'Fill in', icon: 'sweep', label: phase === 'planned' ? 'Cancel the canal' : 'Fill in the canal',
      gains: [fact('coins', `+${back}`, `${back} coins back`)],
    },
  };
}

/** A crop, something that grows wild, a path or a decoration. */
function standing(state: GameState, b: Building): Label | null {
  const name = BUILDINGS[b.kind].name.toLowerCase();
  // What a festival gave is never lost.
  const [text, label] = Object.hasOwn(FESTIVALS, b.kind) ? ['Put away', `Put the ${name} away`] : ['Clear', `Clear the ${name}`];
  const clear = (gains: Fact[]): Label['action'] => ({ act: 'clear', text, icon: 'sweep', label, gains });
  if (isKind(b.kind, 'field') && b.crop) {
    const c = cropInfo(state, b);
    if (!c) return null;
    const gives = [fact('food', `+${c.food}`, `${c.food} food`)];
    return {
      kind: 'crop', icon: iconName(c.emoji), title: c.name,
      facts: c.ready ? [] : [fact('time', formatTime(c.timeLeft), 'Time left'), ...gives, ...(c.irrigated ? [fact('water', `+${Math.round(IRRIGATION_GROWTH * 100)}%`, 'Watered by a canal')] : []), ...paceFact(c.pace)],
      // Its strip has the rest: a better field, a crop to keep, Clear; with a full store what makes room.
      action: c.ready && !waitsForRoom(state, b) ? { act: 'harvest', text: 'Harvest', icon: 'sickle', label: `Harvest ${c.name.toLowerCase()}`, gains: gives, go: true }
        : { act: 'open', text: BUILDINGS[b.kind].name, icon: 'wheat', label: `${BUILDINGS[b.kind].name}: more`, gains: [] },
    };
  }
  if (isClearableNature(b.kind)) {
    const n = natureInfo(state, b);
    const wild = b.id < state.wildBelow;
    const tree = b.kind.startsWith('tree_');
    const from = wild && b.kind === 'rock' ? lookOf(state, 'wall') : wild && tree ? lookOf(state, 'frame') : null;
    const count = b.kind === 'rock' ? ROCK_STONE : TREE_WOOD;
    return {
      kind: 'nature', icon: iconName(n.emoji), title: n.name,
      facts: [
        ...(n.beauty > 0 ? [fact('spring', `+${n.beauty}`, `Comfort +${n.beauty} for homes within ${n.beautyRadius} tiles`)] : []),
        ...(wild && tree ? [fact('seedling', `back in ${formatTime(TREE_REGROW_SECONDS)}`, `Grows back in ${formatTime(TREE_REGROW_SECONDS)} on open ground`)] : []),
      ],
      action: clear(from ? [fact(from.icon, `+${count}`, `${count} ${from.name.toLowerCase()}`)] : n.refund > 0 ? [fact('coins', `+${n.refund}`, `${n.refund} coins back`)] : []),
    };
  }
  if (!isDecorOrPath(b.kind)) return null;
  const d = decorInfo(state, b);
  return {
    kind: 'decor', icon: iconName(d.emoji), title: d.name,
    facts: d.isPath ? [fact('speed', 'Faster walks', 'Villagers walk faster on paths')]
      : [fact('spring', `+${d.beauty}`, `Comfort +${d.beauty} for homes within ${d.beautyRadius} tiles`), { ...fact('home', String(d.homesNearby), `${d.homesNearby} homes near it`), low: !d.homesNearby }],
    action: clear([]),
  };
}

/** A label's markup: only its texts change while it stays about the same thing (`labelKey`). */
export function labelHtml(l: Label): string {
  const pictured = (f: Fact, more = ''): string => `<span class="fact${more}" role="img" aria-label="${f.label}">${icon(f.icon)}<b class="cut">${f.text}</b></span>`;
  const a = l.action;
  return `<div class="title">${icon(l.icon)}<b class="cut">${l.title}</b></div>`
    + (l.facts.length ? `<div class="facts">${l.facts.map((f) => pictured(f, f.low ? ' low' : '')).join('')}</div>` : '')
    + (a ? `<button class="${a.go ? 'go' : ''}" data-bubble="${a.act}" aria-label="${[a.label, ...a.gains.map((g) => g.label)].join(', ')}">${icon(a.icon)}<b>${a.text}</b>`
      + `${a.gains.map((g) => `<span class="cost">${icon(g.icon)}<b>${g.text}</b></span>`).join('')}</button>` : '');
}
