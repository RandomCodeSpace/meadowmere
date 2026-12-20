const base = import.meta.env.VITE_CLOUD_URL?.replace(/\/+$/, '');
export const enabled = !!base;
export const sessionKey = 'meadowmere.cloud.' + base;

export class CloudError extends Error {
  constructor(readonly status: number) { super('Cloud request failed'); }
}

export async function request<T>(path: string, token?: string, method = 'GET', data?: unknown, keepalive = false): Promise<T> {
  const headers = new Headers();
  if (token) headers.set('Authorization', 'Bearer ' + token);
  let body: BodyInit | undefined = JSON.stringify(data);
  if (body) {
    headers.set('Content-Type', 'application/json');
    // Background fetches share a 64 KiB budget. Large valleys compress well.
    if (keepalive && body.length > 60000 && typeof CompressionStream === 'function') {
      const zipped = new Blob([body]).stream().pipeThrough(new CompressionStream('gzip'));
      body = await new Response(zipped).blob();
      headers.set('Content-Type', 'application/gzip');
    }
  }
  const response = await fetch(base + path, {
    method, headers, body, keepalive, credentials: 'omit', cache: 'no-store', redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new CloudError(response.status);
  return response.json();
}

const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base ?? '');

interface GoogleIdentity {
  initialize(config: { client_id: string; nonce: string; callback: (result: { credential: string }) => void }): void;
  renderButton(parent: HTMLElement, options: { text: string; size: string; width: number }): void;
}

let googleScript: Promise<GoogleIdentity> | undefined;

function loadGoogle() {
  return googleScript ??= new Promise<GoogleIdentity>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.onload = () => {
      const { google } = window as Window & { google?: { accounts: { id: GoogleIdentity } } };
      if (google?.accounts?.id) resolve(google.accounts.id);
      else reject();
    };
    script.onerror = () => reject();
    document.head.append(script);
  }).catch((error) => {
    googleScript = undefined;
    throw error;
  });
}

export async function googleButton(parent: HTMLElement, signIn: (challenge: string, credential: string) => void) {
  if (!enabled || (!local && location.protocol !== 'https:')) return;
  try {
    const { clientId, challenge } = await request<{ clientId?: string; challenge: string }>('/google/options', undefined, 'POST', {});
    if (!clientId || !parent.isConnected) return;
    const identity = await loadGoogle();
    if (!parent.isConnected || parent.closest('#sheet[hidden]')) return;
    identity.initialize({
      client_id: clientId, nonce: challenge,
      callback: ({ credential }) => {
        if (parent.isConnected) signIn(challenge, credential);
      },
    });
    parent.hidden = false;
    identity.renderButton(parent, { text: 'continue_with', size: 'large', width: Math.min(parent.clientWidth, 400) });
  } catch {
    parent.hidden = false;
    parent.textContent = 'Google sign-in is unavailable. Reopen Settings to retry.';
  }
}
