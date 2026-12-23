// Memoised loader for the deferred UI chunk (panels.ts). Once preloaded right
// after the first frame, `panelsNow()` returns the module synchronously.

export type Panels = typeof import('./panels');

let loaded: Panels | null = null;
let inflight: Promise<Panels> | null = null;

export const panelsNow = (): Panels | null => loaded;

export function loadPanels(): Promise<Panels> {
  if (loaded) return Promise.resolve(loaded);
  if (!inflight) {
    inflight = import('./panels').then((m) => {
      loaded = m;
      return m;
    }, (err) => {
      inflight = null;
      throw err;
    });
  }
  return inflight;
}
