import { SERVER } from './net';

/** Cloud save: a username + password account on the rooms server. Only the session token is kept here. */

const KEY = 'bobbly-minesweeper-account';

export interface Session { token: string; username: string }

export function loadSession(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return s && typeof s.token === 'string' && typeof s.username === 'string' ? s : null;
  } catch { return null; }
}

function storeSession(s: Session | null) {
  try { if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY); } catch { /* blocked */ }
}

async function call(path: string, method: string, body?: unknown, token?: string): Promise<Record<string, unknown>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = 'Bearer ' + token;
  let res: Response;
  try {
    res = await fetch(SERVER + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' });
  } catch {
    throw new Error("Couldn't reach the server.");
  }
  const data = await res.json().catch(() => ({})) as Record<string, unknown>;
  if (!res.ok) throw new Error(typeof data.error === 'string' ? data.error : `Something went wrong (${res.status}).`);
  return data;
}

/** Signs up or logs in. Returns the session and whatever profile the account has saved (null if none). */
export async function signIn(kind: 'register' | 'login', username: string, password: string): Promise<{ session: Session; profile: unknown }> {
  const data = await call('/api/' + kind, 'POST', { username, password });
  const session = { token: String(data.token), username: String(data.username) };
  storeSession(session);
  return { session, profile: data.profile ?? null };
}

export async function uploadProfile(s: Session, profile: unknown): Promise<void> {
  try {
    await call('/api/profile', 'PUT', { profile }, s.token);
  } catch (e) {
    if (e instanceof Error && /log in again/i.test(e.message)) storeSession(null);
    throw e;
  }
}

export async function signOut(s: Session): Promise<void> {
  storeSession(null);
  await call('/api/logout', 'POST', {}, s.token).catch(() => undefined);
}
