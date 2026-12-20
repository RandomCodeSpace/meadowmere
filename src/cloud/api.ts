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

function decode(value: string) {
  return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
}

function encode(value: ArrayBuffer) {
  return btoa(String.fromCharCode(...new Uint8Array(value))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

type PasskeyOptions = PublicKeyCredentialCreationOptionsJSON & PublicKeyCredentialRequestOptionsJSON;
interface Prepared { at: number; options?: PasskeyOptions; loading: boolean }

// Safari only lets a page ask for a passkey straight after a tap. Waiting for the
// server first can use that up, so the request is fetched ahead, while Settings is
// open, and a tap goes to Face ID at once. The server keeps a request for 2 minutes.
const prepared = new Map<string, Prepared>();
const REFETCH_AFTER = 60000;
const USABLE_FOR = 100000;

// Passkeys need the published https game (or a cloud server on this computer);
// a local test page talking to the real server would only be refused.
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

export function preparePasskey(): void {
  if (!enabled || (!local && location.protocol !== 'https:')) return;
  for (const path of ['/register', '/login']) {
    const slot = prepared.get(path);
    if (slot && (slot.loading || Date.now() - slot.at < REFETCH_AFTER)) continue;
    const next: Prepared = { at: slot?.at ?? 0, options: slot?.options, loading: true };
    prepared.set(path, next);
    request<PasskeyOptions>(path + '/options', undefined, 'POST', {}).then((options) => {
      next.options = options;
      next.at = Date.now();
    }, () => { next.options = undefined; }).finally(() => { next.loading = false; });
  }
}

function takePrepared(path: string): PasskeyOptions | undefined {
  const slot = prepared.get(path);
  if (!slot?.options || Date.now() - slot.at > USABLE_FOR) return undefined;
  prepared.delete(path);
  return slot.options;
}

export async function passkey(create: boolean, name?: string) {
  const path = create ? '/register' : '/login';
  // No await before the passkey prompt when a request is ready (see above).
  const options = takePrepared(path) ?? await request<PasskeyOptions>(path + '/options', undefined, 'POST', {});
  const label = name?.trim().slice(0, 32);
  if (label && options.user) {
    options.user = { ...options.user, name: label + ' ' + options.user.name.slice(-6), displayName: label };
  }
  const challenge = decode(options.challenge);
  // Both ceremonies use discoverable credentials. There are no credential lists to decode.
  const key = (create
    ? await navigator.credentials.create({ publicKey: {
      ...options, challenge, user: { ...options.user, id: decode(options.user.id) },
      excludeCredentials: [], extensions: {}, attestation: 'none',
    } })
    : await navigator.credentials.get({ publicKey: {
      ...options, challenge, allowCredentials: [], extensions: {}, userVerification: 'required',
    } })) as PublicKeyCredential | null;
  if (!key) throw new CloudError(401);
  const r = key.response;
  const response = r instanceof AuthenticatorAttestationResponse
    ? { attestationObject: encode(r.attestationObject) }
    : assertion(r as AuthenticatorAssertionResponse);
  return request<{ token: string }>(path + '/verify', undefined, 'POST', {
    challenge: options.challenge,
    credential: {
      id: key.id, rawId: encode(key.rawId), type: key.type, clientExtensionResults: key.getClientExtensionResults(),
      response: { ...response, clientDataJSON: encode(r.clientDataJSON) },
    },
  });
}

function assertion(r: AuthenticatorAssertionResponse) {
  return {
    authenticatorData: encode(r.authenticatorData), signature: encode(r.signature),
    userHandle: r.userHandle ? encode(r.userHandle) : undefined,
  };
}
