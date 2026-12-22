import { deserialize, type SaveData } from '../sim/save';
import type { GameState } from '../sim/state';
import type { Hud } from '../ui/hud';
import { CloudError, googleButton, request, sessionKey } from './api';
import { contents, decide } from './decision';

interface Session {
  token: string;
  base: number | null;
  saved: number;
  /** Local save confirmed by the server before this device went to sleep. */
  syncedAt?: number;
}
interface Revision { revision: number; created: number }
interface Head extends Revision { save: SaveData }
export interface Earlier { revision: number; savedAt: number; level: number }

function readSession(): Session | null {
  try {
    const stored = JSON.parse(localStorage.getItem(sessionKey) ?? 'null');
    return typeof stored?.token === 'string' ? stored : null;
  } catch { return null; }
}

/** The cloud copy holds what this game does not know. It is left as it is, and nothing is saved over it. */
export const NEWER = 'Your cloud village is from a newer game. Please update the game: close it and open it again.';

const nudgeKey = 'meadowmere.cloud.nudged';
/** The level from which a village is worth a word about the cloud, said once. */
const NUDGE_LEVEL = 5;

export class Cloud {
  private session = readSession();
  private conflict?: Head | { revision: 0; save?: undefined };
  private unreadable?: number;
  private running = false;
  private pending?: 'resume' | 'hide' | 'speed';
  private retry = 0;
  private timer?: number;
  private lastUpload = 0;
  private lastState = '';
  private nudged = false;
  message = '';
  busy = false;

  constructor(private hud: Hud, private snapshot: () => SaveData, private restore: (state: GameState) => void,
    private startup: SaveData | null, private ask = false) {
    if (!this.session) this.startup = null;
    try { this.nudged = !!localStorage.getItem(nudgeKey); } catch { this.nudged = true; }
    window.addEventListener('online', () => this.sync('resume'));
    // Once play has started a delayed response must never replace local moves.
    const playing = () => { this.startup = null; };
    window.addEventListener('pointerdown', playing, true);
    window.addEventListener('keydown', playing, true);
    window.addEventListener('change', playing, true);
  }

  get connected() { return !!this.session; }
  get needsChoice() { return !!this.conflict; }

  get status() {
    if (this.message) return this.message;
    if (this.conflict) return 'Auto-save is paused until you choose a village.';
    if (!this.session?.saved) return this.session ? 'Checking your cloud save...' : '';
    const minutes = Math.floor((Date.now() - this.session.saved) / 60000);
    const when = minutes < 1 ? 'just now' : minutes < 60 ? minutes + (minutes === 1 ? ' minute ago' : ' minutes ago')
      : 'on ' + new Date(this.session.saved).toLocaleString();
    return 'Saved to the cloud ' + when;
  }

  private persist() {
    try {
      if (this.session) localStorage.setItem(sessionKey, JSON.stringify(this.session));
      else localStorage.removeItem(sessionKey);
    } catch { this.message = 'This phone cannot remember your sign-in.'; }
  }

  saved(data: SaveData, hide: boolean) {
    if (!this.session) {
      if (!this.nudged && data.level >= NUDGE_LEVEL && !hide && !this.hud.sheetKind) {
        this.nudged = true;
        try { localStorage.setItem(nudgeKey, '1'); } catch { /* Once this visit. */ }
        this.hud.toast('Settings can keep a copy of your village safe', 'info');
      }
      return;
    }
    if (hide) {
      this.startup = data;
      this.sync('hide');
    } else if (!this.retry && Date.now() - this.lastUpload >= 60000) this.sync('tick');
    else this.hud.refreshCloud();
  }

  sync(reason: 'resume' | 'hide' | 'tick' | 'speed') {
    if (!this.session || this.conflict || this.unreadable) return;
    if (this.running) {
      if (reason !== 'tick') this.pending = reason;
      return;
    }
    void this.run(async () => {
      if (reason === 'resume' || this.session!.base === null) {
        // A village that could not be opened from this device must not take the place of the one in the cloud unasked.
        await this.check(this.ask);
        this.ask = false;
      } else {
        await this.upload(this.session!.base, reason === 'hide');
      }
    });
  }

  private async check(compare = false) {
    const session = this.session!;
    const head = await request<Head | { revision: 0; save?: undefined }>('/save', session.token);
    // A pagehide PUT may finish after the browser stops running JavaScript.
    // The exact village on disk proves we have that copy.
    if (!compare && session.base !== null && this.startup && head.save && contents(this.startup) === contents(head.save)) {
      this.mark(head, head.save);
      this.startup = null;
      return;
    }
    const before = this.startup;
    this.startup = null;
    // An untouched device can follow its own village on resume without writing
    // another revision. A different village or any unconfirmed edits still ask.
    if (!compare && session.base !== null && session.syncedAt !== undefined && head.revision > session.base && head.save
        && before && before.seed === head.save.seed && before.savedAt === session.syncedAt) {
      return this.apply(head);
    }
    if (!compare && decide(session.base, head.revision) === 'current') {
      return this.upload(head.revision, document.hidden);
    }
    if (head.save && !deserialize(head.save, true)) this.cannotRead(head);
    this.conflict = head;
    this.showChoice();
  }

  private showChoice() {
    if (this.conflict) this.hud.cloudChoice(this.snapshot(), this.conflict.save);
  }

  private mark(head: Revision, data: SaveData) {
    this.session!.base = head.revision;
    this.session!.saved = head.created;
    this.lastUpload = Date.now();
    this.lastState = contents(data);
    this.session!.syncedAt = this.startup && contents(this.startup) === this.lastState
      ? this.startup.savedAt : undefined;
    this.conflict = undefined;
    this.unreadable = undefined;
    this.persist();
  }

  private async upload(base: number, hide: boolean) {
    const save = this.snapshot();
    if (!this.conflict && this.lastState === contents(save)) {
      if (hide && this.startup && contents(this.startup) === this.lastState) {
        this.session!.syncedAt = this.startup.savedAt;
        this.persist();
      }
      return;
    }
    const head = await request<Revision>('/save', this.session!.token, 'PUT', { base, save }, hide);
    this.mark(head, save);
  }

  private cannotRead(head: Head): never {
    // Keep uploads paused but allow a deliberate rollback from history.
    this.unreadable = head.revision;
    this.conflict = undefined;
    this.hud.toast(NEWER, 'bad');
    throw new CloudError(422);
  }

  private apply(head: Head) {
    const state = deserialize(head.save, true);
    if (!state) this.cannotRead(head);
    // Time stood still in the saved village, as it does in a closed game.
    state.events.length = 0;
    this.hud.closeSheet();
    this.restore(state);
    this.mark(head, this.snapshot());
  }

  showGoogle(parent: HTMLElement) {
    void googleButton(parent, (challenge, credential) => {
      if (this.running || this.session || this.hud.sheetKind !== 'settings') return;
      void this.run(async () => {
        const { token } = await request<{ token: string }>('/google/verify', undefined, 'POST', { challenge, credential });
        this.session = { token, base: null, saved: 0 };
        this.persist();
        await this.check();
      }, true);
    });
  }

  action(action: string, revision?: number) {
    if (this.running) return;
    void this.run(async () => {
      const session = this.session!;
      if (action === 'choose') return this.check(true);
      if (action === 'signout' || action === 'delete') {
        await request(action === 'delete' ? '/account' : '/session', session.token, 'DELETE');
        this.disconnect();
        if (this.hud.sheetKind === 'cloud') this.hud.showSettings('cloud');
      } else if (action === 'history') {
        const rows = await request<Earlier[]>('/history', session.token);
        if (this.hud.sheetKind === 'settings') this.hud.cloudHistory(rows.slice(1));
      } else if (action === 'local') {
        await this.upload(this.conflict!.revision, false);
        if (this.hud.sheetKind === 'cloud') this.hud.showSettings('cloud');
      } else if (action === 'restore') {
        const base = this.conflict?.revision ?? this.unreadable ?? session.base;
        const head = await request<Head>('/restore', session.token, 'POST', {
          base, revision: revision ?? base, local: this.snapshot(),
        });
        // If play resumed during the request, never replace the new progress.
        if (this.hud.sheetKind === 'cloud') this.apply(head);
        else {
          this.conflict = head;
          this.showChoice();
        }
      }
    }, true);
  }

  private disconnect() {
    this.startup = null;
    this.unreadable = undefined;
    this.session = null;
    this.conflict = undefined;
    this.lastState = '';
    this.persist();
  }

  private async run(task: () => Promise<void>, manual = false) {
    this.running = true;
    this.busy = manual;
    this.message = '';
    clearTimeout(this.timer);
    this.hud.refreshCloud();
    try {
      try {
        await task();
      } catch (e) {
        if (!(e instanceof CloudError && e.status === 409)) throw e;
        this.conflict = undefined;
        await this.check();
      }
      this.retry = 0;
    } catch (e) {
      if (!this.session) {
        const name = e instanceof DOMException ? e.name : e instanceof CloudError ? 'server ' + e.status : 'network';
        this.message = 'Google sign-in did not finish. Please try again. (' + name + ')';
      } else if (e instanceof CloudError && e.status === 401) {
        this.disconnect();
        this.message = 'Please sign in again. Your village is still here.';
      } else if (e instanceof CloudError && e.status === 422) {
        this.message = NEWER;
      } else {
        this.message = manual ? 'Could not finish. Please try again.' : 'Cloud save paused. Trying again soon.';
        this.retry = Math.min(this.retry * 2 || 10000, 300000);
        this.timer = window.setTimeout(() => this.sync('resume'), this.retry);
      }
      if (this.hud.sheetKind === 'cloud') this.hud.showSettings('cloud');
    } finally {
      this.running = this.busy = false;
      this.hud.refreshCloud();
      const pending = this.pending;
      this.pending = undefined;
      if (pending) this.sync(pending);
    }
  }
}
