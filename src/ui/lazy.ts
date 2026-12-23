// Memoised loader for the deferred UI chunk (panels.ts). Once preloaded right
// after the first frame, `panelsNow()` returns the module synchronously.
// If loading fails (for example after a deployment removes an old hashed chunk
// before a service worker cached it), the registered error handler saves the
// village and offers a reload into the new version.

export type Panels = typeof import('./panels');

let loaded: Panels | null = null;
let inflight: Promise<Panels> | null = null;
let onError: (() => void) | null = null;

export const panelsNow = (): Panels | null => loaded;

export function onPanelsError(handler: () => void): void {
  onError = handler;
}

export function loadPanels(notifyOnError = false): Promise<Panels | null> {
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
  return inflight.catch(() => {
    if (notifyOnError) onError?.();
    return null;
  });
}
