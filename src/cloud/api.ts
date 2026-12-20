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

export async function passkey(create: boolean, name?: string) {
  const path = create ? '/register' : '/login';
  const options = await request<PublicKeyCredentialCreationOptionsJSON & PublicKeyCredentialRequestOptionsJSON>(
    path + '/options', undefined, 'POST', { name },
  );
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
