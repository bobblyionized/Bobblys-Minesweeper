/**
 * Cloud save: username + password accounts in D1. Passwords are stored as salted PBKDF2-SHA256
 * hashes; sessions are random bearer tokens. Nothing here logs passwords or tokens.
 */

export interface AccountEnv { DB: D1Database }

const USERNAME = /^[a-z0-9_]{3,16}$/;
const ITERATIONS = 10000;
const SESSION_MS = 30 * 24 * 3600 * 1000;
const MAX_PROFILE = 64 * 1024;
const ATTEMPTS_PER_MIN = 5;

function allowedOrigin(origin: string | null): string | null {
  if (!origin) return null;
  if (origin === 'https://bobblyionized.github.io') return origin;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return null;
}

export function accountCors(req: Request): Record<string, string> {
  const o = allowedOrigin(req.headers.get('Origin'));
  return o ? {
    'Access-Control-Allow-Origin': o,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Vary': 'Origin',
  } : { 'Vary': 'Origin' };
}

function json(req: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...accountCors(req), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
function randomHex(bytes: number) { const a = new Uint8Array(bytes); crypto.getRandomValues(a); return hex(a); }

async function hashPassword(password: string, saltHex: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const salt = new Uint8Array(saltHex.match(/../g)!.map(h => parseInt(h, 16)));
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS }, key, 256);
  return hex(bits);
}

function sameText(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  const text = await req.text();
  if (text.length > MAX_PROFILE + 1024) return null;
  try { const v = JSON.parse(text); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; }
}

async function rateLimited(env: AccountEnv, ip: string): Promise<boolean> {
  const now = Date.now();
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM attempts WHERE ip = ? AND at > ?').bind(ip, now - 60000).first<{ n: number }>();
  await env.DB.prepare('INSERT INTO attempts (ip, at) VALUES (?, ?)').bind(ip, now).run();
  if (Math.random() < 0.05) await env.DB.prepare('DELETE FROM attempts WHERE at < ?').bind(now - 3600000).run();
  return (row?.n ?? 0) >= ATTEMPTS_PER_MIN;
}

async function newSession(env: AccountEnv, username: string): Promise<string> {
  const token = randomHex(32);
  await env.DB.prepare('INSERT INTO sessions (token, username, expires) VALUES (?, ?, ?)').bind(token, username, Date.now() + SESSION_MS).run();
  return token;
}

async function sessionUser(env: AccountEnv, req: Request): Promise<string | null> {
  const m = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.get('Authorization') ?? '');
  if (!m) return null;
  const row = await env.DB.prepare('SELECT username, expires FROM sessions WHERE token = ?').bind(m[1]).first<{ username: string; expires: number }>();
  if (!row || row.expires < Date.now()) return null;
  return row.username;
}

/** A saved profile must look like a profile: an object with sane numeric stats. */
function validProfile(p: Record<string, unknown>): boolean {
  for (const k of ['wins', 'rounds', 'tilesTotal', 'timePlayed', 'mvpWins']) {
    if (k in p && (typeof p[k] !== 'number' || !Number.isFinite(p[k] as number) || (p[k] as number) < 0)) return false;
  }
  if ('flags' in p && !Array.isArray(p.flags)) return false;
  if ('badges' in p && !Array.isArray(p.badges)) return false;
  return true;
}

/** Handles /api/register, /api/login, /api/logout and /api/profile. Returns null for other paths. */
export async function handleAccounts(req: Request, env: AccountEnv, path: string): Promise<Response | null> {
  if (!['/api/register', '/api/login', '/api/logout', '/api/profile'].includes(path)) return null;
  if (req.method === 'OPTIONS') return new Response(null, { headers: accountCors(req) });
  const ip = req.headers.get('CF-Connecting-IP') ?? 'unknown';

  if ((path === '/api/register' || path === '/api/login') && req.method === 'POST') {
    if (await rateLimited(env, ip)) return json(req, 429, { error: 'Too many tries. Wait a minute and try again.' });
    const body = await readJson(req);
    const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    if (!USERNAME.test(username)) return json(req, 400, { error: 'Usernames are 3 to 16 letters, numbers or underscores.' });
    if (password.length < 6 || password.length > 200) return json(req, 400, { error: 'Passwords need at least 6 characters.' });

    if (path === '/api/register') {
      const exists = await env.DB.prepare('SELECT 1 FROM users WHERE username = ?').bind(username).first();
      if (exists) return json(req, 409, { error: 'That username is taken.' });
      const salt = randomHex(16);
      const hash = await hashPassword(password, salt);
      await env.DB.prepare('INSERT INTO users (username, display, salt, hash, profile, updated) VALUES (?, ?, ?, ?, NULL, ?)')
        .bind(username, String(body?.username).trim().slice(0, 16), salt, hash, Date.now()).run();
      return json(req, 200, { token: await newSession(env, username), username, profile: null });
    }

    const user = await env.DB.prepare('SELECT salt, hash, profile FROM users WHERE username = ?').bind(username).first<{ salt: string; hash: string; profile: string | null }>();
    // Hash anyway when the user is missing so both cases take about the same time.
    const hash = await hashPassword(password, user?.salt ?? '00'.repeat(16));
    if (!user || !sameText(hash, user.hash)) return json(req, 401, { error: 'Wrong username or password.' });
    let profile: unknown = null;
    try { profile = user.profile ? JSON.parse(user.profile) : null; } catch { profile = null; }
    return json(req, 200, { token: await newSession(env, username), username, profile });
  }

  const username = await sessionUser(env, req);
  if (!username) return json(req, 401, { error: 'Please log in again.' });

  if (path === '/api/logout' && req.method === 'POST') {
    const token = (req.headers.get('Authorization') ?? '').slice(7);
    await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(token).run();
    return json(req, 200, { ok: true });
  }

  if (path === '/api/profile' && req.method === 'GET') {
    const row = await env.DB.prepare('SELECT profile, updated FROM users WHERE username = ?').bind(username).first<{ profile: string | null; updated: number }>();
    let profile: unknown = null;
    try { profile = row?.profile ? JSON.parse(row.profile) : null; } catch { profile = null; }
    return json(req, 200, { username, profile, updated: row?.updated ?? 0 });
  }

  if (path === '/api/profile' && req.method === 'PUT') {
    const body = await readJson(req);
    const profile = body?.profile;
    if (!profile || typeof profile !== 'object' || Array.isArray(profile) || !validProfile(profile as Record<string, unknown>)) return json(req, 400, { error: 'That save does not look right.' });
    const text = JSON.stringify(profile);
    if (text.length > MAX_PROFILE) return json(req, 413, { error: 'Save is too large.' });
    const now = Date.now();
    await env.DB.prepare('UPDATE users SET profile = ?, updated = ? WHERE username = ?').bind(text, now, username).run();
    return json(req, 200, { ok: true, updated: now });
  }

  return json(req, 405, { error: 'Not allowed.' });
}
