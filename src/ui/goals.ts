// The goal flag's strip: what the village could do next, one card each: the
// current goal, then what villagers and ships wish for, and the season's festival.

import { icon, iconName, type IconName } from '../icons';
import { BUILDINGS, ERAS, FESTIVALS } from '../sim/defs';
import { resourceInfo } from '../sim/eras';
import { festivalOf } from '../sim/festivals';
import { currentQuest, hallOf } from '../sim/quests';
import { requestsOf } from '../sim/requests';
import { shipsOf } from '../sim/ships';
import { siteOf, siteOfGoal } from '../sim/sites';
import { defNow, type GameState } from '../sim/state';
import { pictureOf } from './build';
import { escapeHtml, number, setText } from './dom';
import { sitePicture } from './landmark';
import type { Panel, PanelView } from './panel';

/** Something to do, with how far it has come and what it gives. */
export interface Wish {
  id: string;
  /** Its picture, as markup. */
  picture: string;
  text: string;
  have: number;
  need: number;
  reward: { icon: IconName; text: string }[];
  /** All it asks for is there: one tap grants it. */
  give?: boolean;
}

export function wishesOf(state: GameState, baseUrl: string): Wish[] {
  const asked: Wish[] = requestsOf(state).map((r): Wish => ({
    id: `wish-${r.id}`, picture: icon(iconName(r.emoji)), text: r.text, have: r.have, need: r.need, give: r.give,
    reward: [{ icon: 'coins', text: `+${number(r.coins)}` }, { icon: 'star', text: `+${number(r.xp)}` }],
  }));
  asked.push(...shipsOf(state).map((s): Wish => ({
    id: `ship-${s.id}`, picture: icon(iconName(s.emoji)), text: s.text, have: s.have, need: s.need,
    reward: s.gains.map((g) => ({ icon: iconName(g.emoji), text: g.text })),
  })));
  const { kind: next, share, wait, left } = festivalOf(state);
  if (wait === 0 && left === 0) asked.push({
    id: 'festival', picture: pictureOf(next, state.era, baseUrl), text: FESTIVALS[next].name,
    have: Math.floor(share * 100), need: 100, reward: [{ icon: 'festival', text: '+1' }],
  });
  const goal = currentQuest(state);
  if (!goal) return asked;
  const { quest, current, target } = goal;
  const site = siteOfGoal(state, quest);
  const hall = hallOf(quest);
  const kind = quest.building ?? quest.improve;
  const built = hall !== undefined ? pictureOf(ERAS[hall]!.hall, hall, baseUrl) : kind && BUILDINGS[kind] ? pictureOf(defNow(state, kind).kind, state.era, baseUrl) : icon('goal');
  return [{
    id: 'goal', picture: site ? sitePicture(site, siteOf(state, site).at, baseUrl) : built,
    text: quest.text, have: current, need: target, reward: [{ icon: 'coins', text: `+${number(quest.reward)}` }, ...(quest.wood ? [{ icon: iconName(resourceInfo('wood', state.era).emoji), text: `+${quest.wood}` }] : [])],
  }, ...asked];
}

export class GoalsView implements PanelView {
  readonly id = 'goals';

  /** `follow` helps with a wish: it opens what is needed, or shows the place. */
  constructor(private baseUrl: string, private follow: (id: string) => void) {}

  update(panel: Panel, state: GameState): void {
    const wishes = wishesOf(state, this.baseUrl);
    // What villagers say is a sentence already, a goal is not.
    const spoken = (w: Wish): string => `${w.text.replace(/\.$/, '')}. ${w.give ? 'Give' : 'Show me'}`;
    panel.write(`goals|${wishes.map((w) => `${w.id}:${w.text}:${w.give ? 1 : 0}`).join('|')}`, 'pretty', 'Goals', () => ({
      who: icon('goal'),
      middle: wishes.length ? wishes.map((w) => `<button class="wish" data-act="follow" data-wish="${w.id}" aria-label="${escapeHtml(spoken(w))}">`
        + `${w.picture}<span><b class="text">${escapeHtml(w.text)}</b><span class="line"><span class="bar"><i data-dyn="fill-${w.id}"></i></span><b data-dyn="count-${w.id}"></b>`
        + `${w.reward.map((r) => `<span class="cost">${icon(r.icon)}<b>${r.text}</b></span>`).join('')}</span></span><span class="chip">${w.give ? 'Give' : 'Go'}</span></button>`).join('')
        : '<p class="about">Every goal is done. The village is yours to shape.</p>',
    }));
    for (const w of wishes) {
      panel.fill(w.have / w.need, `fill-${w.id}`);
      setText(panel.dyn(`count-${w.id}`)!, `${number(w.have)}/${number(w.need)}`);
    }
  }

  act(act: string, button: HTMLElement): void {
    if (act === 'follow') this.follow(button.dataset.wish!);
  }
}
