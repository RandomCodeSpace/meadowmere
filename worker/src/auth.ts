import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse,
  verifyRegistrationResponse, type AuthenticationResponseJSON, type RegistrationResponseJSON,
} from '@simplewebauthn/server';

export interface Env {
  DB: D1Database;
  SESSION_KEY: string;
  LOCAL_DEV?: string;
}

export class Failure extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

const encoder = new TextEncoder();
const day = 86400000;

async function digest(secret: string, token: string) {
  if (!secret || secret.length < 32) throw new Failure(503, 'Cloud save is not configured');
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = await crypto.subtle.sign('HMAC', key, encoder.encode(token));
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

export async function session(env: Env, request: Request) {
  const token = request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9-]{72})$/)?.[1];
  if (!token) throw new Failure(401, 'Sign in first');
  const hash = await digest(env.SESSION_KEY, token);
  const now = Date.now();
  const row = await env.DB.prepare(`UPDATE sessions SET
    requests = CASE WHEN minute = ?1 THEN requests + 1 ELSE 1 END, minute = ?1
    WHERE digest = ?2 AND expires > ?3 RETURNING account, requests`)
    .bind(Math.floor(now / 60000), hash, now).first<{ account: string; requests: number }>();
  if (!row) throw new Failure(401, 'Sign in again');
  if (row.requests > 30) throw new Failure(429, 'Try again in a minute');
  return { hash, account: row.account };
}

export async function options(db: D1Database, origin: string, ceremony: string, name: unknown) {
  const rpID = new URL(origin).hostname;
  const account = crypto.randomUUID();
  const label = typeof name === 'string' && name.trim() ? name.trim().slice(0, 32) : 'Meadowmere';
  const result = ceremony === 'register'
    ? await generateRegistrationOptions({
      rpID, rpName: 'Meadowmere', userID: encoder.encode(account),
      userName: label + ' ' + account.slice(0, 6), userDisplayName: label,
      supportedAlgorithmIDs: [-7, -257],
      authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
    })
    : await generateAuthenticationOptions({ rpID, userVerification: 'required' });
  const now = Date.now();
  await db.batch([
    db.prepare('DELETE FROM challenges WHERE expires <= ?').bind(now),
    db.prepare('DELETE FROM sessions WHERE expires <= ?').bind(now),
    db.prepare('INSERT INTO challenges VALUES (?, ?, ?, ?, ?)').bind(result.challenge, origin, ceremony, account, now + 120000),
  ]);
  return result;
}

export async function verify(env: Env, origin: string, ceremony: string, body: Record<string, unknown>) {
  const db = env.DB;
  const challenge = body.challenge;
  const denied = new Failure(401, 'Invalid or expired passkey request');
  if (typeof challenge !== 'string') throw denied;
  const ticket = await db.prepare(`DELETE FROM challenges
    WHERE challenge = ? AND origin = ? AND ceremony = ? AND expires > ? RETURNING account`)
    .bind(challenge, origin, ceremony, Date.now()).first<{ account: string }>();
  if (!ticket) throw denied;
  const checks = {
    expectedChallenge: challenge, expectedOrigin: origin,
    expectedRPID: new URL(origin).hostname, requireUserVerification: true,
  };
  const token = crypto.randomUUID() + crypto.randomUUID();
  const hash = await digest(env.SESSION_KEY, token);
  let account = ticket.account;
  let statement: D1PreparedStatement;
  if (ceremony === 'register') {
    const result = await verifyRegistrationResponse({
      ...checks, response: body.credential as RegistrationResponseJSON, supportedAlgorithmIDs: [-7, -257],
    }).catch(() => null);
    if (!result?.verified) throw denied;
    const { id, publicKey, counter } = result.registrationInfo.credential;
    statement = db.prepare('INSERT INTO accounts VALUES (?, ?, ?, ?)').bind(account, id, publicKey, counter);
  } else {
    const response = body.credential as AuthenticationResponseJSON;
    if (typeof response?.id !== 'string') throw denied;
    const user = await db.prepare('SELECT * FROM accounts WHERE credential = ?').bind(response.id)
      .first<{ id: string; public_key: number[]; counter: number }>();
    if (!user) throw denied;
    account = user.id;
    const result = await verifyAuthenticationResponse({
      ...checks, response, credential: { id: response.id, publicKey: new Uint8Array(user.public_key), counter: user.counter },
    }).catch(() => null);
    if (!result?.verified) throw denied;
    statement = db.prepare('UPDATE accounts SET counter = max(counter, ?) WHERE id = ?')
      .bind(result.authenticationInfo.newCounter, account);
  }
  await db.batch([statement, db.prepare('INSERT INTO sessions (digest, account, expires) VALUES (?, ?, ?)')
    .bind(hash, account, Date.now() + 365 * day)]);
  return { token };
}
