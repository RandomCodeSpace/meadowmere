// The strip of the season's festival: its bar, what fills it (pictures with
// numbers), and the twelve decorations. A tap on one that was won puts it up, or
// goes to it; the others show the season they can be won in.

import { icon, iconName, type IconName } from '../icons';
import { BUILDINGS, FESTIVALS, FESTIVAL_DEEDS, FESTIVAL_ORDER, SEASONS, type FestivalKind, type Season } from '../sim/defs';
import { festivalOf } from '../sim/festivals';
import { canPutUp, type GameState } from '../sim/state';
import { pictureOf } from './build';
import { formatTime, setText } from './dom';
import { Stall, stallTabs, type StallHost } from './orders';
import { dyn, note, type Panel } from './panel';

const seasonIcon = (season: Season): IconName => iconName(SEASONS[season].emoji);

/** What fills the bar: a picture for each deed, and how much it counts. */
const deeds = (): string => `<div class="deeds">${Object.values(FESTIVAL_DEEDS).map((d) =>
  `<span class="fact" role="img" aria-label="${d.name}: ${d.points}">${icon(iconName(d.emoji))}<b>+${d.points}</b></span>`).join('')}</div>`;

export class FestivalView extends Stall {
  readonly id = 'festival';

  constructor(host: StallHost, private baseUrl: string) {
    super(host);
  }

  update(panel: Panel, state: GameState): void {
    const f = festivalOf(state);
    const { won } = state.festivals;
    const waiting = won.filter((kind) => canPutUp(state, kind));
    const phase = f.left > 0 ? 'now' : f.wait > 0 ? 'over' : 'fills';
    panel.write(`festival|${f.kind}|${phase}|${won.join()}|${waiting.join()}`, 'pretty', 'Festival', () => {
      const { name, season } = FESTIVALS[f.kind];
      // What can be put up comes first, then the one to win next, then the year round.
      const order = [...new Set([...waiting, f.kind, ...FESTIVAL_ORDER])];
      return {
        who: pictureOf(f.kind, state.era, this.baseUrl), name,
        facts: phase === 'fills'
          ? `<span class="fills" role="img" aria-label="What you do in the village fills the bar">${icon('festival')}<span class="bar"><i data-dyn="fill"></i></span>${dyn('festival')}</span>`
          : `<span class="fact">${icon('time')}${dyn('festival')}</span>`,
        middle: `${phase === 'fills' ? deeds() : note(phase === 'now' ? 'festival' : seasonIcon(season), phase === 'now' ? 'Everybody is in the square!' : `It comes with ${season}.`)}`
          + `<div class="opts">${order.map((kind) => this.card(state, kind, won.includes(kind), waiting.includes(kind), kind === f.kind)).join('')}</div>`,
        over: `${stallTabs(state, this.id)}<span class="note"><b class="line">${won.length}/${FESTIVAL_ORDER.length}</b></span>`,
      };
    });
    setText(panel.dyn('festival')!, phase === 'now' ? formatTime(f.left) : phase === 'over' ? formatTime(f.wait) : `${Math.floor(f.share * 100)}%`);
    if (phase === 'fills') panel.fill(f.share, 'fill');
  }

  /** One of the twelve: to put up, standing somewhere, or a shadow with the season it can be won in. */
  private card(state: GameState, kind: FestivalKind, has: boolean, wait: boolean, next: boolean): string {
    const { name, season } = FESTIVALS[kind];
    const says = has ? `${BUILDINGS[kind].name}. ${wait ? 'Put it up' : 'Show me'}` : `Not won yet: ${name}, in ${season}`;
    return `<button class="card fish${has ? '' : ' unknown'}${wait ? ' active' : ''}${next && !has ? ' next' : ''}" data-act="festival" data-festival="${kind}" aria-label="${says}">`
      + `<i>${pictureOf(kind, state.era, this.baseUrl)}</i><span class="tag">${has ? `<b>${wait ? 'Put up' : BUILDINGS[kind].name.split(' ').at(-1)}</b>` : icon(seasonIcon(season))}</span></button>`;
  }

  override act(act: string, target: HTMLElement, state: GameState): void {
    super.act(act, target, state);
    if (act === 'festival') this.host.festival(target.dataset.festival as FestivalKind);
  }
}
