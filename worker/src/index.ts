import { Failure, options, session, verify, type Env } from './auth';

const maxBytes = 512 * 1024;
const day = 86400000;

async function read(request: Request, limit = maxBytes): Promise<Record<string, unknown>> {
  const stream = request.body;
  if (!stream) throw new Failure(400, 'Missing body');
  try {
    const reader = (request.headers.get('Content-Type') === 'application/gzip'
      ? stream.pipeThrough(new DecompressionStream('gzip')) : stream).getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true });
    let text = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      limit -= value.byteLength;
      if (limit < 0) {
        void reader.cancel().catch(() => {});
        throw new Failure(413, 'Save too large');
      }
      text += decoder.decode(value, { stream: true });
    }
    const data = JSON.parse(text + decoder.decode());
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch (e) {
    if (e instanceof Failure) throw e;
  }
  throw new Failure(400, 'Invalid JSON');
}

function saveJson(value: unknown) {
  const save = value as { v: number; savedAt: number; b: unknown[] };
  if (!Number.isSafeInteger(save?.v) || !Number.isFinite(save.savedAt) || !Array.isArray(save.b)) {
    throw new Failure(400, 'Invalid save');
  }
  return JSON.stringify(save);
}

async function write(db: D1Database, account: string, body: Record<string, unknown>, restore: boolean) {
  const { base, revision } = body;
  if (typeof base !== 'number' || !Number.isSafeInteger(base) || base < 0) throw new Failure(400, 'Invalid base');
  let data: string;
  if (restore) {
    if (typeof revision !== 'number' || !Number.isSafeInteger(revision)) throw new Failure(400, 'Invalid revision');
    const saved = await db.prepare('SELECT data FROM saves WHERE account = ? AND revision = ?')
      .bind(account, revision).first<string>('data');
    if (!saved) throw new Failure(404, 'Unknown revision');
    data = saved;
  } else {
    data = saveJson(body.save);
  }
  // When choosing the cloud copy, append the local village immediately below it.
  // Both rows share one conditional insert. No intermediate head is ever visible.
  const archive = restore && body.local ? saveJson(body.local) : null;
  const now = Date.now();
  const next = base + (archive ? 2 : 1);
  const [insert] = await db.batch([
    db.prepare(`INSERT INTO saves (account, revision, created, data)
      SELECT ?1, n, ?2, payload FROM (
        SELECT ?3 AS n, ?4 AS payload UNION ALL SELECT ?3 - 1, ?5 WHERE ?5 IS NOT NULL
      ) WHERE COALESCE((SELECT max(revision) FROM saves WHERE account = ?1), 0) = ?6`)
      .bind(account, now, next, data, archive, base),
    db.prepare(`DELETE FROM saves WHERE account = ?1 AND revision <=
      (SELECT max(revision) - 10 FROM saves WHERE account = ?1)
      AND revision NOT IN (SELECT max(revision) FROM saves WHERE account = ?1 AND created >= ?2
        GROUP BY CAST(created / 86400000 AS INTEGER))`).bind(account, now - 30 * day),
  ]);
  if (!insert!.meta.changes) throw new Failure(409, 'Cloud save changed');
  return { revision: next, created: now, ...(restore ? { save: JSON.parse(data) } : {}) };
}

async function route(request: Request, env: Env, origin: string) {
  const path = new URL(request.url).pathname;
  const auth = /^\/(register|login|google)\/(options|verify)$/.exec(path);
  const db = env.DB;
  if (auth && request.method === 'POST') {
    const body = await read(request, 65536);
    return auth[2] === 'options' ? options(env, origin, auth[1]!, body.name) : verify(env, origin, auth[1]!, body);
  }
  const { hash, account } = await session(env, request);
  switch (request.method + ' ' + path) {
    case 'GET /save': {
      const row = await db.prepare('SELECT revision, created, data FROM saves WHERE account = ? ORDER BY revision DESC LIMIT 1')
        .bind(account).first<{ revision: number; created: number; data: string }>();
      return row ? { revision: row.revision, created: row.created, save: JSON.parse(row.data) } : { revision: 0 };
    }
    case 'PUT /save':
      return write(db, account, await read(request), false);
    case 'GET /history':
      return (await db.prepare(`SELECT revision, created, json_extract(data, '$.savedAt') AS savedAt,
        json_extract(data, '$.level') AS level FROM saves WHERE account = ? ORDER BY revision DESC`)
        .bind(account).all()).results;
    case 'POST /restore':
      return write(db, account, await read(request), true);
    case 'DELETE /session':
      await db.prepare('DELETE FROM sessions WHERE digest = ?').bind(hash).run();
      return {};
    case 'DELETE /account':
      await db.prepare('DELETE FROM accounts WHERE id = ?').bind(account).run();
      return {};
    default:
      throw new Failure(404, 'Unknown endpoint');
  }
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') ?? '';
    const headers = new Headers({ Vary: 'Origin', 'Cache-Control': 'no-store' });
    try {
      if (origin !== 'https://randomcodespace.github.io' &&
          !(env.LOCAL_DEV === 'true' && /^http:\/\/localhost:\d+$/.test(origin))) {
        throw new Failure(403, 'Origin not allowed');
      }
      headers.set('Access-Control-Allow-Origin', origin);
      if (request.method === 'OPTIONS') {
        headers.set('Access-Control-Allow-Methods', 'POST, GET, PUT, DELETE');
        headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        headers.set('Access-Control-Max-Age', '600');
        return new Response(null, { status: 204, headers });
      }
      return Response.json(await route(request, env, origin), { headers });
    } catch (error) {
      const failure = error instanceof Failure ? error : new Failure(500, 'Cloud save unavailable');
      return Response.json({ error: failure.message }, { status: failure.status, headers });
    }
  },
} satisfies ExportedHandler<Env>;
