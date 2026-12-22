import type { Replay } from '../shared/replay';

const encoder = new TextEncoder();
const keys = new WeakMap<D1Database, CryptoKey>();
async function signingKey(db: D1Database) {
  const cached = keys.get(db);
  if (cached) return cached;
  const row = await db
    .prepare('SELECT secret FROM replay_signing WHERE id=?')
    .bind(1)
    .first<{ secret: string }>();
  if (!row?.secret) throw Error('Missing replay signing key');
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(row.secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
  keys.set(db, key);
  return key;
}

export function replayProof(
  db: D1Database,
  code: string,
  key: string,
  expires: number,
  replay: Replay,
): Promise<string>;
export function replayProof(
  db: D1Database,
  code: string,
  key: string,
  expires: number,
  replay: Replay,
  proof: string,
): Promise<boolean>;
export async function replayProof(
  db: D1Database,
  code: string,
  key: string,
  expires: number,
  replay: Replay,
  proof?: string,
) {
  const secret = await signingKey(db);
  const payload = encoder.encode(JSON.stringify([code, key, expires, replay]));
  if (proof !== undefined) {
    if (!/^[A-Za-z0-9+/]{43}=$/.test(proof)) return false;
    return crypto.subtle.verify(
      'HMAC',
      secret,
      Uint8Array.from(atob(proof), (c) => c.charCodeAt(0)),
      payload,
    );
  }
  const signature = await crypto.subtle.sign('HMAC', secret, payload);
  return btoa(String.fromCharCode(...new Uint8Array(signature)));
}
