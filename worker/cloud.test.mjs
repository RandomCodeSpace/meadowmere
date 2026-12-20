import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { SignJWT } from 'jose';
import { afterAll, beforeAll, expect, test } from 'vitest';

const origin = 'https://randomcodespace.github.io';
const clientId = 'test.apps.googleusercontent.com';
const googleKey = generateKeyPairSync('rsa', { modulusLength: 2048 });
const mf = new Miniflare(convertV4MiniflareOptions({
  modules: true, scriptPath: 'dist/index.js', compatibilityDate: '2026-12-01',
  compatibilityFlags: ['nodejs_compat'], d1Databases: ['DB'],
  bindings: { SESSION_KEY: 'x'.repeat(32), GOOGLE_CLIENT_ID: clientId },
  outboundService: request => {
    if (request.url !== 'https://www.googleapis.com/oauth2/v3/certs') throw Error('Unexpected request');
    return Response.json({ keys: [{ ...googleKey.publicKey.export({ format: 'jwk' }), kid: 'test' }] });
  },
}));
let db;
beforeAll(async () => {
  db = await mf.getD1Database('DB');
  for (const sql of readFileSync('migrations/0001_cloud.sql', 'utf8').split(';')) {
    if (sql.trim()) await db.prepare(sql).run();
  }
}, 20000);
afterAll(() => mf.dispose());

async function call(method, path, body, token, status = 200, site = origin) {
  const headers = { Origin: site };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (Buffer.isBuffer(body)) headers['Content-Type'] = 'application/gzip';
  const res = await mf.dispatchFetch('https://cloud.test/' + path, {
    method, headers, body: Buffer.isBuffer(body) ? body : JSON.stringify(body),
  });
  expect(res.headers.get('Access-Control-Allow-Origin')).toBe(site === origin ? origin : null);
  const result = res.status === 204 ? null : await res.json();
  expect(res.status, JSON.stringify(result)?.slice(0, 150)).toBe(status);
  if (status >= 400) expect(result.error).toBeTruthy();
  return result;
}

// A discoverable ES256 test credential with user verification and none attestation.
const hash = data => createHash('sha256').update(data).digest();
const encode = data => data.toString('base64url');
const hex = data => Buffer.from(data, 'hex');
function authenticator() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const { x, y } = publicKey.export({ format: 'jwk' });
  const id = randomBytes(32);
  const cose = Buffer.concat([hex('a5010203262001215820'), Buffer.from(x, 'base64url'), hex('225820'), Buffer.from(y, 'base64url')]);
  let handle;
  return async ceremony => {
    const { challenge, user } = await call('POST', ceremony + '/options', { name: 'Willow' });
    const client = Buffer.from(JSON.stringify({ type: user ? 'webauthn.create' : 'webauthn.get', challenge, origin }));
    const response = { clientDataJSON: encode(client) };
    const rp = hash(new URL(origin).hostname);
    if (user) {
      handle = user.id;
      const auth = Buffer.concat([rp, hex('4500000000'), Buffer.alloc(16), hex('0020'), id, cose]);
      response.attestationObject = encode(Buffer.concat([
        hex('a363666d74646e6f6e656761747453746d74a068617574684461746158'), Buffer.of(auth.length), auth,
      ]));
    } else {
      const auth = Buffer.concat([rp, hex('0500000001')]);
      response.authenticatorData = encode(auth);
      response.signature = encode(sign('sha256', Buffer.concat([auth, hash(client)]), privateKey));
      response.userHandle = handle;
    }
    return { challenge, credential: { id: encode(id), rawId: encode(id), type: 'public-key', response, clientExtensionResults: {} } };
  };
}
const register = async () => (await call('POST', 'register/verify', await authenticator()('register'))).token;
const save = coins => ({ v: 1, savedAt: Date.now(), level: 1, b: [], coins });

async function googleLogin(sub, overrides = {}, privateKey = googleKey.privateKey) {
  const options = await call('POST', 'google/options', {});
  expect(options.clientId).toBe(clientId);
  const credential = await new SignJWT({
    iss: 'https://accounts.google.com', aud: clientId, sub, nonce: options.challenge,
    exp: Math.floor(Date.now() / 1000) + 600, ...overrides,
  }).setProtectedHeader({ alg: 'RS256', kid: 'test' }).sign(privateKey);
  return { challenge: options.challenge, credential };
}

test('Google sessions follow the verified subject across devices and keep separate saves', async () => {
  const first = await googleLogin('123');
  const { token } = await call('POST', 'google/verify', first);
  await call('POST', 'google/verify', first, null, 401);
  await call('PUT', 'save', { base: 0, save: save(82) }, token);
  const other = await call('POST', 'google/verify', await googleLogin('456'));
  expect(await call('GET', 'save', undefined, other.token)).toEqual({ revision: 0 });
  const second = await call('POST', 'google/verify', await googleLogin('123'));
  expect((await call('GET', 'save', undefined, second.token)).save.coins).toBe(82);
  await call('DELETE', 'account', undefined, second.token);
  await call('GET', 'save', undefined, token, 401);
});

test('Google requires the correct audience, issuer, expiry, nonce and signature', async () => {
  for (const claims of [{ aud: 'other' }, { iss: 'wrong' }, { exp: 1 }, { nonce: 'different' }]) {
    await call('POST', 'google/verify', await googleLogin('123', claims), null, 401);
  }
  const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
  await call('POST', 'google/verify', await googleLogin('123', {}, other.privateKey), null, 401);
});

test('restricts origins, requires a session, consumes and expires challenges', async () => {
  await call('OPTIONS', 'save', undefined, null, 204);
  for (const site of ['http://localhost:5173', origin + '.invalid']) {
    await call('POST', 'register/options', {}, null, 403, site);
  }
  await call('GET', 'save', undefined, null, 401);
  await call('GET', 'save', undefined, '0'.repeat(72), 401);
  const key = authenticator();
  const expired = await key('register');
  await db.prepare('UPDATE challenges SET expires = 0').run();
  await call('POST', 'register/verify', expired, null, 401);
  const registration = await key('register');
  const { token } = await call('POST', 'register/verify', registration);
  await call('POST', 'register/verify', registration, null, 401);
  await call('PUT', 'save', { base: 0, save: save(45) }, token);
  await call('DELETE', 'session', undefined, token);
  await call('GET', 'save', undefined, token, 401);
  const bad = await key('login');
  bad.credential.response.signature = 'AAAA';
  await call('POST', 'login/verify', bad, null, 401);
  const login = await key('login');
  const signed = await call('POST', 'login/verify', login);
  await call('POST', 'login/verify', login, null, 401);
  expect((await call('GET', 'save', undefined, signed.token)).save.coins).toBe(45);
  await call('DELETE', 'account', undefined, signed.token);
  await call('GET', 'save', undefined, signed.token, 401);
  await call('POST', 'login/verify', await key('login'), null, 401);
});

test('rejects stale writes, archives the losing local save, restores and isolates accounts', async () => {
  const token = await register();
  expect(await call('GET', 'save', undefined, token)).toEqual({ revision: 0 });
  await call('PUT', 'save', { base: 0, save: save(1) }, token);
  await call('PUT', 'save', { base: 0, save: save(2) }, token, 409);
  await call('POST', 'restore', { base: 0, revision: 1, local: save(3) }, token, 409);
  const chosen = await call('POST', 'restore', { base: 1, revision: 1, local: save(4) }, token);
  expect(chosen).toMatchObject({ revision: 3, save: { coins: 1 } });
  expect((await call('POST', 'restore', { base: 3, revision: 2 }, token)).save.coins).toBe(4);
  await call('POST', 'restore', { base: 0, revision: 2 }, await register(), 404);
});

test('retains the last ten plus daily saves within thirty days', async () => {
  const token = await register();
  for (let base = 0; base < 3; base++) await call('PUT', 'save', { base, save: save(base) }, token);
  await db.prepare('UPDATE saves SET created = created - 86400000 * (CASE WHEN revision = 1 THEN 31 ELSE 2 END)').run();
  for (let base = 3; base < 15; base++) await call('PUT', 'save', { base, save: save(base) }, token);
  const history = await call('GET', 'history', undefined, token);
  expect(history.map(s => s.revision)).toEqual([15,14,13,12,11,10,9,8,7,6,3]);
});

test('caps decoded bodies and throttles sessions', async () => {
  const token = await register();
  const large = { base: 0, save: { ...save(1), padding: 'x'.repeat(524288) } };
  await call('PUT', 'save', large, token, 413);
  await call('PUT', 'save', gzipSync(JSON.stringify(large)), token, 413);
  await call('PUT', 'save', gzipSync(JSON.stringify({ base: 0, save: save(1) })), token);
  await db.prepare('UPDATE sessions SET requests = 30, minute = ?').bind(Math.floor(Date.now() / 60000)).run();
  await call('GET', 'save', undefined, token, 429);
});
