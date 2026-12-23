// Settings, in four groups standing over the strip: how it plays, how it looks,
// the village itself, and its cloud save. Each setting is a card with a picture:
// a green tag is on. Backing up, bringing back and What's new open from here.

import type { Cloud, Earlier } from '../cloud/sync';
import { icon, type IconName } from '../icons';
import { MAX_SPEED } from '../sim/defs';
import type { BackupResult, SaveData } from '../sim/save';
import type { GameState } from '../sim/state';
import { CHANGELOG, type ChangeEntry } from './changelog';
import { ConfirmView } from './confirm';
import { escapeHtml, number, setText } from './dom';
import { button, tabsHtml, type Panel, type PanelView } from './panel';

export type Sharpness = 'full' | 'balanced' | 'saver';

export interface Settings {
  sound: boolean;
  /** Waves, wind, rain, birds and the murmur of the town behind the taps, while `sound` is on. */
  worldSounds: boolean;
  perf: boolean;
  shadows: boolean;
  sharpness: Sharpness;
  /** The time of day follows the phone's own clock instead of the game's twenty-minute day. */
  followClock: boolean;
  /** Rain, leaves, dust, fireflies and birds. Off for low-power play. */
  weatherFx: boolean;
  /** Fewer frames while watching the village; snaps back to full rate on any touch or animation. */
  saveBattery: boolean;
  /** How many times the "lift to build" tip has been shown while placing (it stops after a few). */
  placeTips: number;
}

// The frame-rate meter is for testing; a new player should not meet it on the first screen.
export const DEFAULT_SETTINGS: Settings = {
  sound: true, worldSounds: true, perf: false, shadows: true, sharpness: 'full', followClock: false, weatherFx: true, saveBattery: false, placeTips: 0,
};

/** What the settings need from the rest of the interface. */
export interface SettingsHost {
  settings: Settings;
  baseUrl: string;
  cloud?: Cloud;
  /** The 500-walker performance test is on. */
  stress: boolean;
  /** The player tapped the version number often enough: the cards for testing show, until the game is closed. */
  tests: boolean;
  open(view: PanelView | null): void;
  toast(text: string, kind?: 'good' | 'bad' | 'info'): void;
  /** Takes over changed settings. */
  apply(): void;
  speed(value: number): void;
  setStress(on: boolean): void;
  /** Flies over the village by itself and measures how fast it is drawn (src/phone-check.ts). */
  phoneCheck(): void;
  backup(): Promise<string>;
  inspectBackup(code: string): Promise<BackupResult>;
  restore(state: GameState): void;
  reset(): void;
}

export type SettingsTab = 'play' | 'looks' | 'village' | 'cloud';
type Toggle = 'sound' | 'worldSounds' | 'perf' | 'shadows' | 'followClock' | 'weatherFx' | 'saveBattery';

const SHARPNESS: readonly [Sharpness, string][] = [['full', 'Full'], ['balanced', 'Balanced'], ['saver', 'Saver']];

export function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  return nav.standalone === true || !!window.matchMedia?.('(display-mode: standalone)').matches;
}

export function formatSavedAt(ms: number): string {
  const date = new Date(ms);
  if (!ms || Number.isNaN(date.getTime())) return 'Unknown date';
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** The same for a card, where the year does not fit. */
function shortSavedAt(ms: number): string {
  const date = new Date(ms);
  if (!ms || Number.isNaN(date.getTime())) return 'Unknown date';
  return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

const tabs = (host: SettingsHost, open: SettingsTab): string => tabsHtml([
  { id: 'play', name: 'Play', icon: 'settings' }, { id: 'looks', name: 'Looks', icon: 'sunshine' }, { id: 'village', name: 'Village', icon: 'village' },
  ...(host.cloud ? [{ id: 'cloud', name: 'Cloud', icon: 'cloud' as const }] : []),
], open);

/** A card that does something: its picture and its name. */
const card = (act: string, picture: IconName, name: string, label: string, more = ''): string =>
  `<button class="card opt" data-act="${act}" aria-label="${escapeHtml(label)}"${more}>${icon(picture)}<span class="tag"><b>${name}</b></span></button>`;

/** What stands on a saved village's card. */
const saveFacts = (level: number, coins: number, people: number): string =>
  `<span class="cost">${icon('star')}<b>${level}</b></span><span class="cost">${icon('coins')}<b>${number(coins)}</b></span><span class="cost">${icon('villagers')}<b>${people}</b></span>`;

/** The date of the newest line of What's new is the game's version. */
export const VERSION = CHANGELOG[0]!.id.replaceAll('-', '.');
const VERSION_TAPS = 5;
/** The longest pause between two of them. */
const VERSION_PAUSE_MS = 700;

export class SettingsView implements PanelView {
  readonly id = 'settings';
  private safety = '';
  private taps = 0;
  private tappedAt = 0;

  constructor(private host: SettingsHost, private tab: SettingsTab = 'play') {}

  update(panel: Panel, state: GameState): void {
    const { settings: s, cloud } = this.host;
    const speed = state.speed;
    if (this.tab === 'cloud' && !cloud) this.tab = 'play';
    const key = `settings|${this.tab}|${speed}|${JSON.stringify(s)}|${this.host.stress}|${this.host.tests}|${cloud?.connected}|${cloud?.busy}|${cloud?.needsChoice}`;
    const wrote = panel.write(key, 'land', 'Settings', () => ({
      over: tabs(this.host, this.tab) + (this.tab === 'looks'
        ? `<button class="note" data-act="version" aria-label="Version ${VERSION}"><b class="line">Version ${VERSION}</b></button>`
        : `<span class="note"><b class="${this.tab === 'village' ? 'about' : 'line'}" data-dyn="note"></b></span>`),
      middle: `<div class="opts">${this.cards(speed)}</div>`,
    }));
    if (this.tab === 'cloud') {
      const status = cloud!.status || (cloud!.busy ? 'Signing in…' : 'Play the same village on every device');
      setText(panel.dyn('status')!, status);
      const google = panel.find('[data-google]');
      // Once: Google's script answers later than the next update.
      if (google && !google.dataset.asked) {
        google.dataset.asked = 'yes';
        cloud!.showGoogle(google);
      }
    }
    if (wrote && this.tab === 'village') this.checkStorage(panel);
    const note = panel.dyn('note');
    if (note) setText(note, this.tab === 'village' ? this.safety : '');
  }

  private toggle(key: Toggle, picture: IconName, name: string, note: string): string {
    const on = this.host.settings[key];
    return `<button class="card opt${on ? ' active' : ''}" data-act="toggle" data-key="${key}" aria-pressed="${on}" aria-label="${name}. ${note}">${icon(picture)}`
      + `<span class="tag">${on ? icon('check') : ''}<b>${name}</b></span></button>`;
  }

  private cards(speed: number): string {
    const { host } = this;
    switch (this.tab) {
      case 'play': return `<label class="card opt">${icon('speed')}<span class="tag"><b>Speed</b><select data-role="speed" aria-label="Game speed">${Array.from({ length: MAX_SPEED }, (_, i) =>
        `<option value="${i + 1}"${speed === i + 1 ? ' selected' : ''}>${i + 1}×</option>`).join('')}</select></span></label>`
        + this.toggle('sound', 'sound', 'Sound', 'Follows the silent switch of the phone')
        + this.toggle('worldSounds', 'bluebird', 'World sounds', 'Sea, wind, rain, birds and the town, while Sound is on')
        + this.toggle('followClock', 'time', 'My clock', speed > 1 ? 'Waits while the game runs faster' : 'Day and night follow the time on this phone');
      case 'looks': return this.toggle('weatherFx', 'rain', 'Weather', 'Rain, leaves, fireflies and birds. Off saves battery')
        + this.toggle('shadows', 'night', 'Shadows', 'Turn off if the game feels slow')
        + this.toggle('saveBattery', 'seedling', 'Save battery', 'Fewer frames while you only watch')
        + card('sharp', 'gems', `Sharp: ${SHARPNESS.find(([v]) => v === host.settings.sharpness)![1]}`, 'Sharpness. Lower saves battery')
        + (host.tests || host.stress || host.settings.perf ? this.tests() : '');
      case 'village': return card('whatsnew', 'letter', 'What’s new', "What's new in the latest updates")
        + card('backup', 'crate', 'Back up', 'Back up your village with a code')
        + card('restore', 'home', 'Bring back', 'Bring a village back from its code')
        + card('reset', 'sweep', 'Start over', 'Erase this village and start over');
      case 'cloud': return this.cloudCards();
    }
  }

  /** For testing on a phone: not there until the version number has been tapped five times. */
  private tests(): string {
    const { stress, baseUrl } = this.host;
    return card('phone-check', 'speed', 'Phone check', 'Flies over your village by itself and measures how smooth it is')
      + this.toggle('perf', 'lightning', 'Frame meter', 'Shows frames per second')
      + `<button class="card opt${stress ? ' active' : ''}" data-act="stress" aria-pressed="${stress}" aria-label="Crowd test. Adds 500 villagers to test speed">${icon('villagers')}<span class="tag"><b>Crowd test</b></span></button>`
      + `<a class="card opt" href="${baseUrl}probe.html" aria-label="Frame-rate test page">${icon('phone')}<span class="tag"><b>Test page</b></span></a>`;
  }

  private cloudCards(): string {
    const cloud = this.host.cloud!;
    const off = cloud.busy ? ' disabled' : '';
    return `<p class="card-note" role="status">${icon('cloud')}<span data-dyn="status"></span></p>`
      + (cloud.connected
        ? card('cloud', 'village', 'Choose', 'Bring a village from the cloud, or back this one up', ` data-cloud="choose"${off}`)
          + (cloud.needsChoice ? '' : card('cloud', 'time', 'Earlier', 'Bring back an earlier save', ` data-cloud="history"${off}`))
          + card('cloud', 'locked', 'Sign out', 'Sign out of the cloud', ` data-cloud="signout"${off}`)
          + card('cloud-delete', 'sweep', 'Delete', 'Delete the cloud save', off)
        : cloud.busy ? '' : '<div data-google hidden></div>');
  }

  private checkStorage(panel: Panel): void {
    const say = (kept: boolean | null): void => {
      this.safety = !isStandalone() ? 'Add the game to your Home Screen, so that iOS keeps your village.'
        : kept === false ? 'Back up now and then' : 'Kept on this phone';
      const el = panel.view === this ? panel.dyn('note') : null;
      if (el && this.tab === 'village') setText(el, this.safety);
    };
    say(null);
    navigator.storage?.persisted?.().then(say, () => undefined);
  }

  act(act: string, button: HTMLElement): void {
    const { host } = this;
    const { settings } = host;
    switch (act) {
      case 'tab':
        this.tab = button.dataset.tab as SettingsTab;
        break;
      case 'toggle': {
        const key = button.dataset.key as Toggle;
        settings[key] = !settings[key];
        host.apply();
        break;
      }
      case 'sharp':
        settings.sharpness = SHARPNESS[(SHARPNESS.findIndex(([v]) => v === settings.sharpness) + 1) % SHARPNESS.length]![0];
        host.apply();
        break;
      case 'stress': host.setStress(!host.stress); break;
      case 'phone-check': host.phoneCheck(); break;
      case 'version': {
        const now = performance.now();
        this.taps = now - this.tappedAt < VERSION_PAUSE_MS ? this.taps + 1 : 1;
        this.tappedAt = now;
        if (this.taps < VERSION_TAPS) break;
        this.taps = 0;
        host.tests = !host.tests;
        break;
      }
      case 'whatsnew': host.open(new NewsView(CHANGELOG.slice(0, 5), host)); break;
      case 'backup': host.open(new BackupView(host)); break;
      case 'restore': host.open(new BringBackView(host)); break;
      case 'reset':
        host.open(new ConfirmView({
          id: 'reset', picture: icon('sweep'), title: 'Erase this village?', yes: 'Erase it',
          text: 'Every building, villager and coin will be gone. This cannot be undone.', then: () => host.reset(),
        }, () => host.open(null)));
        break;
      case 'cloud': host.cloud?.action(button.dataset.cloud!); break;
      case 'cloud-delete':
        host.open(new ConfirmView({
          id: 'cloud-delete', picture: icon('cloud'), title: 'Delete the cloud save?', yes: 'Delete it',
          text: 'Your cloud village and all its earlier saves will be gone. The village on this phone stays.',
          then: () => {
            host.open(new SettingsView(host, 'cloud'));
            host.cloud?.action('delete');
          },
        }, () => host.open(null)));
        break;
    }
  }

  change(field: HTMLElement): void {
    if (field.matches('[data-role="speed"]')) this.host.speed(Number((field as HTMLSelectElement).value));
  }
}

/** The views behind Settings keep its groups over them: a tap on one goes back there. */
abstract class Behind implements PanelView {
  abstract readonly id: string;
  constructor(protected host: SettingsHost, protected tab: SettingsTab = 'village') {}
  abstract update(panel: Panel, state: GameState): void;

  act(act: string, button: HTMLElement): void {
    if (act === 'tab') this.host.open(new SettingsView(this.host, button.dataset.tab as SettingsTab));
  }

  protected get over(): string {
    return tabs(this.host, this.tab);
  }
}

/** How many lines What's new shows at most: a row nobody slides to the end of tells nothing. */
const NEWS_LINES = 12;

/** What changed in the latest updates, a card for each piece of news. */
export class NewsView implements PanelView {
  readonly id = 'whatsnew';

  private readonly entries: ChangeEntry[] = [];

  /** The newest NEWS_LINES of `entries`. `host` when it was opened from Settings, which stands over it then. */
  constructor(entries: readonly ChangeEntry[], private host?: SettingsHost) {
    let room = NEWS_LINES;
    for (const e of entries) {
      if (room <= 0) break;
      this.entries.push({ ...e, items: e.items.slice(0, room) });
      room -= e.items.length;
    }
  }

  update(panel: Panel): void {
    panel.write('news', 'pretty', "What's new", () => ({
      who: icon('letter'), name: 'What’s new',
      facts: `<span class="fact"><b>${escapeHtml(this.entries[0]!.date)}</b></span>`,
      middle: `<div class="news">${this.entries.map((e, i) => (i ? `<b class="date">${escapeHtml(e.date)}</b>` : '')
        + e.items.map((item) => `<p class="card-note"><span>${escapeHtml(item)}</span></p>`).join('')).join('')}</div>`,
      over: this.host ? tabs(this.host, 'village') : '',
    }));
  }

  act(act: string, button: HTMLElement): void {
    if (act === 'tab' && this.host) this.host.open(new SettingsView(this.host, button.dataset.tab as SettingsTab));
  }
}

class BackupView extends Behind {
  readonly id = 'backup';
  private code = '';
  private asked = false;

  update(panel: Panel): void {
    panel.write(`backup|${!!this.code}`, 'land', 'Back up village', () => ({
      who: icon('crate'), name: 'Back up', facts: '<span class="fact">Keep this code in Notes</span>',
      middle: `<textarea class="code" data-role="backup-output" rows="1" readonly spellcheck="false" aria-label="Backup code">${this.code || 'Preparing…'}</textarea>`,
      actions: (typeof navigator.share === 'function' ? button('also', 'share', 'Share the code', '<span><b>Share</b></span>', this.code ? '' : ' disabled') : '')
        + button('go', 'copy', 'Copy the code', '<span><b>Copy</b></span>', this.code ? '' : ' disabled'),
      over: this.over,
    }));
    if (this.asked) return;
    this.asked = true;
    this.host.backup().then((code) => {
      this.code = code;
      if (panel.view === this) panel.refresh();
    }, () => this.host.toast('Could not make a backup code', 'bad'));
  }

  override act(act: string, target: HTMLElement): void {
    super.act(act, target);
    const { code } = this;
    if (!code) return;
    if (act === 'share') {
      navigator.share({ title: 'Meadowmere village backup', text: code }).catch((error: unknown) => {
        if ((error as { name?: string } | null)?.name !== 'AbortError') this.host.toast('Could not share. Copy it instead.', 'bad');
      });
    } else if (act === 'copy') {
      const select = (): void => {
        const box = target.closest('.strip')!.querySelector('textarea')!;
        box.focus();
        box.select();
        this.host.toast('The code is selected. Copy it from there.', 'info');
      };
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(code).then(() => this.host.toast('Copied', 'good'), select);
      else select();
    }
  }
}

class BringBackView extends Behind {
  readonly id = 'restore';
  private checking = false;

  constructor(host: SettingsHost, private code = '') {
    super(host);
  }

  update(panel: Panel): void {
    panel.write('restore', 'land', 'Bring a village back', () => ({
      who: icon('home'), name: 'Bring back', facts: '<span class="fact">Paste your backup code</span>',
      middle: `<textarea class="code" data-role="restore-input" rows="1" placeholder="MEADOWMERE-1-…" spellcheck="false" autocomplete="off" autocorrect="off" autocapitalize="off" aria-label="Backup code">${escapeHtml(this.code)}</textarea>`,
      actions: button('go', 'check', 'Check the code', '<span><b>Check</b></span>'),
      over: this.over,
    }));
  }

  override act(act: string, target: HTMLElement): void {
    super.act(act, target);
    if (act !== 'check' || this.checking) return;
    const { host } = this;
    this.code = target.closest('.strip')!.querySelector('textarea')!.value;
    this.checking = true;
    host.inspectBackup(this.code).then((result) => {
      this.checking = false;
      if (!target.isConnected) return;
      if (!result.ok) {
        host.toast(result.message, 'bad');
        return;
      }
      const { state, summary } = result;
      host.open(new ConfirmView({
        id: 'restore', picture: icon('home'), title: 'Bring this village back?', yes: 'Replace mine',
        facts: `<span class="facts">${saveFacts(summary.level, summary.coins, summary.population)}</span>`,
        text: `Saved ${formatSavedAt(summary.savedAt)}. Your village here will be replaced. This cannot be undone.`,
        then: () => host.restore(state),
      }, () => host.open(null)));
    }, () => {
      this.checking = false;
      host.toast('Could not read that code', 'bad');
    });
  }
}

/** Two villages to choose from, or a row of earlier saves of one. */
export class CloudView extends Behind {
  readonly id = 'cloud';

  constructor(host: SettingsHost, private saves: { local: SaveData; remote?: SaveData } | { earlier: Earlier[] }) {
    super(host, 'cloud');
  }

  update(panel: Panel): void {
    const { saves } = this;
    const option = (picture: IconName, title: string, when: number, facts: string, act: string, more = ''): string =>
      `<button class="wish" data-act="cloud" data-cloud="${act}"${more} aria-label="${escapeHtml(title)}, saved ${escapeHtml(formatSavedAt(when))}">${icon(picture)}`
      + `<span><b class="text">${title}</b><span class="line">${facts}</span><small>${escapeHtml(shortSavedAt(when))}</small></span></button>`;
    const facts = (s: SaveData): string => saveFacts(Number(s.level), Number(s.coins), s.b.reduce((n, b) => n + Number(b[4]), 0));
    panel.write('cloud', 'water', 'Cloud save', () => ('earlier' in saves ? {
      who: icon('time'), name: 'Earlier saves',
      middle: saves.earlier.length ? saves.earlier.map((e) => option('village', `Level ${Number(e.level)}`, e.savedAt, '', 'restore', ` data-revision="${Number(e.revision)}"`)).join('')
        : '<p class="about">No earlier saves yet.</p>',
      over: this.over,
    } : {
      who: icon('cloud'), name: 'Which village?',
      middle: option('phone', 'Keep this one', saves.local.savedAt, facts(saves.local), 'local')
        + (saves.remote ? option('cloud', 'Take this one', saves.remote.savedAt, facts(saves.remote), 'restore') : '')
        + `<p class="about">${saves.remote ? 'The other one stays among your earlier saves.' : 'No village is saved to this account yet.'}</p>`,
      over: this.over,
    }));
  }

  override act(act: string, target: HTMLElement): void {
    super.act(act, target);
    if (act !== 'cloud') return;
    const { cloud, revision } = target.dataset;
    this.host.cloud?.action(cloud!, revision ? Number(revision) : undefined);
  }
}
