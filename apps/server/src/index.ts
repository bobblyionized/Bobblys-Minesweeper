import { RoomCore, type ServerMsg } from '@bobbly/sim';
import { handleAccounts } from './accounts';

export interface Env {
  ROOMS: DurableObjectNamespace;
  REGISTRY: DurableObjectNamespace;
  DB: D1Database;
}

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS' };
const ROOM_ID = /^[a-z0-9-]{3,24}$/;

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const account = await handleAccounts(req, env, url.pathname);
    if (account) return account;
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (url.pathname === '/api/rooms') {
      const res = await registry(env).fetch('https://registry/list');
      return new Response(res.body, { headers: { ...CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }
    if (url.pathname === '/api/ws') {
      const room = (url.searchParams.get('room') ?? '').toLowerCase();
      if (!ROOM_ID.test(room)) return new Response('bad room id', { status: 400, headers: CORS });
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected a websocket', { status: 426, headers: CORS });
      const headers = new Headers(req.headers);
      headers.set('x-room', room);
      headers.set('x-colo', String((req as Request & { cf?: { colo?: string } }).cf?.colo ?? ''));
      return env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(new Request(req.url, { headers }));
    }
    return new Response("Bobbly's Minesweeper rooms", { headers: CORS });
  },
};

function registry(env: Env) { return env.REGISTRY.get(env.REGISTRY.idFromName('global')); }

/** One game room. Holds the sockets and runs the shared room rules in memory. */
export class Room implements DurableObject {
  private core: RoomCore | null = null;
  private sockets = new Map<string, WebSocket>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private roomId = '';
  private colo = '';
  private lastReport = 0;

  constructor(private state: DurableObjectState, private env: Env) {}

  async fetch(req: Request): Promise<Response> {
    this.roomId ||= req.headers.get('x-room') ?? 'room';
    this.colo ||= req.headers.get('x-colo') ?? '';
    this.core ??= new RoomCore(this.roomId, (to, msg, except) => this.send(to, msg, except), undefined, undefined, cid => {
      const ws = this.sockets.get(cid);
      this.sockets.delete(cid);
      try { ws?.close(4001, 'kicked'); } catch { /* already closed */ }
      this.report(true);
    });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    const cid = crypto.randomUUID().slice(0, 8);
    this.sockets.set(cid, server);
    server.send(JSON.stringify({ t: 'meta', region: this.colo } satisfies ServerMsg));
    if (!this.core.join(cid)) {
      this.sockets.delete(cid);
      server.close(1008, 'full');
      return new Response(null, { status: 101, webSocket: client });
    }
    server.addEventListener('message', ev => {
      if (typeof ev.data !== 'string' || ev.data.length > 4000) return;
      let data: unknown;
      try { data = JSON.parse(ev.data); } catch { return; }
      this.core?.message(cid, data);
    });
    const bye = () => {
      if (!this.sockets.delete(cid)) return;
      this.core?.leave(cid);
      this.report(true);
      if (!this.sockets.size && this.timer) { clearInterval(this.timer); this.timer = null; }
    };
    server.addEventListener('close', bye);
    server.addEventListener('error', bye);
    this.timer ??= setInterval(() => { this.core?.tick(); this.report(false); }, 250);
    this.report(true);
    return new Response(null, { status: 101, webSocket: client });
  }

  private send(to: string | null, msg: ServerMsg, except?: string) {
    const s = JSON.stringify(msg);
    const targets = to ? [[to, this.sockets.get(to)] as const] : [...this.sockets.entries()];
    for (const [id, ws] of targets) {
      if (!ws || id === except) continue;
      try { ws.send(s); } catch { /* closing */ }
    }
  }

  private report(force: boolean) {
    const t = Date.now();
    if (!force && t - this.lastReport < 15000) return;
    this.lastReport = t;
    const body = JSON.stringify({ id: this.roomId, n: this.core?.count ?? 0, phase: this.core?.phase ?? 'lobby', region: this.colo });
    this.state.waitUntil(registry(this.env).fetch('https://registry/report', { method: 'POST', body }).then(() => undefined, () => undefined));
  }
}

interface Listing { id: string; n: number; phase: string; region: string; at: number }

/** Keeps the list of public rooms. Rooms report in every few seconds; quiet ones drop off. */
export class Registry implements DurableObject {
  private rooms = new Map<string, Listing>();

  constructor(private state: DurableObjectState) {}

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/report' && req.method === 'POST') {
      const b = await req.json().catch(() => null) as Partial<Listing> | null;
      if (!b || typeof b.id !== 'string' || !ROOM_ID.test(b.id)) return new Response('bad', { status: 400 });
      const n = Math.max(0, Math.min(99, Number(b.n) || 0));
      if (n === 0) this.rooms.delete(b.id);
      else this.rooms.set(b.id, { id: b.id, n, phase: b.phase === 'round' ? 'round' : 'lobby', region: String(b.region ?? '').slice(0, 8), at: Date.now() });
      return new Response('ok');
    }
    const cutoff = Date.now() - 45000;
    for (const [id, r] of this.rooms) if (r.at < cutoff) this.rooms.delete(id);
    const list = [...this.rooms.values()].filter(r => !r.id.startsWith('p-')).map(({ at: _at, ...r }) => r).sort((a, b) => b.n - a.n);
    return new Response(JSON.stringify(list), { headers: { 'Content-Type': 'application/json' } });
  }
}
