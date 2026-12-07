import { MAX_PLAYERS, RoomCore, type ClientMsg, type ServerMsg } from '@bobbly/sim';

/** The rooms server. `?server=http://localhost:8787` points a dev build at a local wrangler. */
export const SERVER = new URLSearchParams(location.search).get('server') ?? 'https://bobblys-minesweeper.mathbattles.workers.dev';

export interface RoomListing { id: string; n: number; phase: string; region: string }

/** A connection to a room. Solo play runs the same room rules in the page. */
export interface Link {
  readonly kind: 'solo' | 'online';
  readonly room: string;
  send(m: ClientMsg): void;
  close(): void;
  onMessage: (m: ServerMsg) => void;
  onClose: (reason: string) => void;
}

export class LocalLink implements Link {
  readonly kind = 'solo';
  readonly room = 'solo';
  onMessage: (m: ServerMsg) => void = () => {};
  onClose: (reason: string) => void = () => {};
  private core: RoomCore;
  private timer: ReturnType<typeof setInterval>;

  constructor() {
    this.core = new RoomCore('solo', (_to, msg, except) => {
      if (except === 'me') return;
      queueMicrotask(() => this.onMessage(msg));
    });
    this.timer = setInterval(() => this.core.tick(), 200);
    queueMicrotask(() => { this.onMessage({ t: 'meta', region: 'Local' }); this.core.join('me'); });
  }

  send(m: ClientMsg) { this.core.message('me', m); }
  close() { clearInterval(this.timer); }
  /** Runs the pads immediately; used by tests that step frames by hand. */
  tick() { this.core.tick(); }
}

export class NetLink implements Link {
  readonly kind = 'online';
  onMessage: (m: ServerMsg) => void = () => {};
  onClose: (reason: string) => void = () => {};
  private ws: WebSocket;
  private closed = false;

  constructor(readonly room: string) {
    this.ws = new WebSocket(SERVER.replace(/^http/, 'ws') + '/api/ws?room=' + encodeURIComponent(room));
    this.ws.onmessage = e => {
      if (typeof e.data !== 'string') return;
      let m: ServerMsg;
      try { m = JSON.parse(e.data); } catch { return; }
      this.onMessage(m);
    };
    this.ws.onclose = e => { if (!this.closed) { this.closed = true; this.onClose(e.reason || 'disconnected'); } };
  }

  send(m: ClientMsg) { if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m)); }
  close() { this.closed = true; this.ws.close(); }
}

export async function listRooms(timeoutMs = 4000): Promise<RoomListing[]> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(SERVER + '/api/rooms', { signal: ctl.signal, cache: 'no-store' });
    if (!res.ok) throw new Error('rooms ' + res.status);
    const list = await res.json() as RoomListing[];
    return Array.isArray(list) ? list : [];
  } finally { clearTimeout(timer); }
}

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export function randomCode(n: number) {
  const a = new Uint32Array(n);
  crypto.getRandomValues(a);
  return Array.from(a, v => ALPHABET[v % ALPHABET.length]).join('');
}
export const newPublicRoom = () => 'r-' + randomCode(6);

/** The fullest public room that still has space (the list comes sorted fullest first). */
export function pickRoom(list: RoomListing[], exclude: string[] = []): string | null {
  const open = list.filter(r => r.id.startsWith('r-') && r.n < MAX_PLAYERS && !exclude.includes(r.id)).sort((a, b) => b.n - a.n);
  return open[0]?.id ?? null;
}

/** A random id kept in this browser, so a votekick ban sticks across reconnects. */
export function deviceId(): string {
  const KEY = 'bobbly-minesweeper-device';
  let id = '';
  try { id = localStorage.getItem(KEY) ?? ''; } catch { /* blocked */ }
  if (!/^[a-z0-9-]{8,40}$/.test(id)) {
    id = 'd-' + randomCode(16);
    try { localStorage.setItem(KEY, id); } catch { /* blocked */ }
  }
  return id;
}
export const privateRoom = (code: string) => 'p-' + code.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10);
