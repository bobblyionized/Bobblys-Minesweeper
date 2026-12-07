import { countAt, FiniteField, reveal } from './field';
import { FLAG_REACH } from './player';

/**
 * One room's rules: the lobby, start pads and an authoritative board. The same code runs on the
 * Cloudflare Durable Object for online rooms and inside the browser for solo play.
 */

export const MAX_PLAYERS = 6;
export const START_HOLD = 3;
export const DROP_HEIGHT = 14;
/** Seconds the camera shows the mine that ended the round before the chain starts. */
export const REPLAY_TIME = 1.6;
export const VOTE_TIME = 30;
export const KICK_BAN_MS = 10 * 60 * 1000;

export interface PlayerInfo { id: string; name: string; color: string; flag: string; wins: number }

export interface PosMsg {
  x: number; y: number; z: number; f: number;
  /** Where the coordinates are: lobby-local or board. */
  w: 'lobby' | 'board';
  /** 1 = sitting, 2 = falling. */
  s?: number;
  e?: string | null;
}

export type ClientMsg =
  | { t: 'hello'; name: string; color: string; flag: string; wins: number; did?: string }
  | ({ t: 'pos' } & PosMsg)
  | { t: 'pad'; on: boolean }
  | { t: 'step'; cells: Array<[number, number]> }
  | { t: 'flag'; x: number; y: number }
  | { t: 'chat'; text: string }
  | { t: 'quit' }
  /** The player died without a mine (fell off); the whole team goes down. */
  | { t: 'died' }
  | { t: 'votekick'; target: string }
  | { t: 'ballot'; yes: boolean };

export interface RoundSnap {
  w: number; h: number; mines: number;
  spawn: { x: number; y: number };
  players: string[];
  cells: Array<[number, number, number]>;
  flags: Array<[number, number, string]>;
  exploded: Array<[number, number]>;
  dead: string[];
  started: boolean;
  time: number;
  over: boolean;
}

export type ServerMsg =
  | { t: 'welcome'; id: string; room: string; players: Array<PlayerInfo & { pos: PosMsg | null }>; round: RoundSnap | null; starting: number | null }
  | { t: 'join'; p: PlayerInfo }
  | { t: 'info'; p: PlayerInfo }
  | { t: 'leave'; id: string }
  | ({ t: 'pos'; id: string } & PosMsg)
  | { t: 'starting'; left: number | null }
  | { t: 'round'; snap: RoundSnap }
  | { t: 'reveal'; cells: Array<[number, number, number]>; by: string }
  | { t: 'flag'; x: number; y: number; owner: string | null; by: string }
  | { t: 'boom'; x: number; y: number; by: string }
  | { t: 'out'; id: string }
  | { t: 'end'; won: boolean; time: number; mvp: string | null; tiles: Record<string, number>; mines: Array<[number, number]>; alive: string[] }
  | { t: 'chat'; id: string; text: string }
  | { t: 'full' }
  /** left is seconds remaining, so clients don't depend on the server's clock. */
  | { t: 'vote'; target: string; by: string; yes: number; no: number; need: number; left: number }
  | { t: 'voteend'; target: string; passed: boolean }
  | { t: 'kicked' }
  /** Sent by the host, not the room rules: where the server is. */
  | { t: 'meta'; region: string };

/** Every round uses the same board, however many players there are. */
export function roomBoard() {
  return { width: 26, height: 26, mines: 100 };
}

/** Seconds between chain explosions after a loss; clients use the same timing. */
export function chainStep(count: number) { return Math.max(0.02, Math.min(0.1, 3 / Math.max(1, count))); }

interface Member { info: PlayerInfo; hello: boolean; did: string; pos: PosMsg | null; padSince: number | null; lastChat: number }

interface Vote { target: string; by: string; yes: Set<string>; no: Set<string>; endsAt: number }

interface Round {
  field: FiniteField;
  players: Set<string>;
  dead: Set<string>;
  tiles: Map<string, number>;
  exploded: Array<[number, number]>;
  t0: number | null;
  over: boolean;
  /** When pads work again after the round ends. */
  freeAt: number;
  time: number;
}

type Out = (to: string | null, msg: ServerMsg, except?: string) => void;

const COLOR = /^#[0-9a-f]{6}$/i;
const FLAG_ID = /^[a-z0-9]{1,24}$/;

function clean(s: unknown, max: number): string {
  if (typeof s !== 'string') return '';
  return s.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
}

function num(v: unknown): v is number { return typeof v === 'number' && Number.isFinite(v); }

export class RoomCore {
  readonly members = new Map<string, Member>();
  round: Round | null = null;
  private starting: number | null = null;
  private vote: Vote | null = null;
  /** Device ids kicked by a vote, and when they may come back. */
  private bans = new Map<string, number>();

  constructor(
    readonly id: string,
    private out: Out,
    private now: () => number = () => Date.now(),
    private rand: () => number = Math.random,
    /** Asks the host to drop a connection (after a votekick). */
    private kick: (cid: string) => void = () => {},
  ) {}

  get count() { return this.members.size; }

  /** 'round' while a round is being played, otherwise 'lobby'. */
  get phase(): 'lobby' | 'round' { return this.round && !this.round.over ? 'round' : 'lobby'; }

  join(cid: string): boolean {
    if (this.members.size >= MAX_PLAYERS) { this.out(cid, { t: 'full' }); return false; }
    this.members.set(cid, {
      info: { id: cid, name: 'Player', color: '#ef5a6f', flag: 'classic', wins: 0 },
      hello: false, did: '', pos: null, padSince: null, lastChat: 0,
    });
    const players = [...this.members.values()].filter(m => m.hello).map(m => ({ ...m.info, pos: m.pos }));
    this.out(cid, { t: 'welcome', id: cid, room: this.id, players, round: this.round ? this.snap(this.round) : null, starting: this.starting });
    return true;
  }

  leave(cid: string) {
    const m = this.members.get(cid);
    if (!m) return;
    this.members.delete(cid);
    if (m.hello) this.out(null, { t: 'leave', id: cid });
    if (this.vote) {
      if (this.vote.target === cid) this.endVote(false);
      else { this.vote.yes.delete(cid); this.vote.no.delete(cid); this.checkVote(); }
    }
    const r = this.round;
    if (r && !r.over && r.players.has(cid)) {
      r.players.delete(cid);
      r.dead.delete(cid);
      this.checkEnd(r);
    }
  }

  message(cid: string, raw: unknown) {
    const m = this.members.get(cid);
    if (!m || !raw || typeof raw !== 'object') return;
    const msg = raw as Record<string, unknown>;
    switch (msg.t) {
      case 'hello': {
        const first = !m.hello;
        m.info = {
          id: cid,
          name: clean(msg.name, 16) || 'Player',
          color: typeof msg.color === 'string' && COLOR.test(msg.color) ? msg.color : '#ef5a6f',
          flag: typeof msg.flag === 'string' && FLAG_ID.test(msg.flag) ? msg.flag : 'classic',
          wins: num(msg.wins) ? Math.max(0, Math.min(1e7, Math.floor(msg.wins))) : 0,
        };
        if (typeof msg.did === 'string' && /^[a-z0-9-]{8,40}$/.test(msg.did)) m.did = msg.did;
        const banned = m.did ? this.bans.get(m.did) ?? 0 : 0;
        if (banned > this.now()) { this.out(cid, { t: 'kicked' }); this.leave(cid); this.kick(cid); return; }
        m.hello = true;
        this.out(null, { t: first ? 'join' : 'info', p: m.info });
        break;
      }
      case 'pos': {
        if (!num(msg.x) || !num(msg.y) || !num(msg.z) || !num(msg.f) || (msg.w !== 'lobby' && msg.w !== 'board')) return;
        const pos: PosMsg = {
          x: msg.x, y: msg.y, z: msg.z, f: msg.f, w: msg.w,
          s: num(msg.s) ? msg.s & 3 : 0,
          e: typeof msg.e === 'string' && /^[a-z]{1,10}$/.test(msg.e) ? msg.e : null,
        };
        m.pos = pos;
        if (m.hello) this.out(null, { t: 'pos', id: cid, ...pos }, cid);
        break;
      }
      case 'pad':
        m.padSince = msg.on === true ? (m.padSince ?? this.now()) : null;
        break;
      case 'step': this.step(cid, m, msg.cells); break;
      case 'flag': this.flag(cid, m, msg.x, msg.y); break;
      case 'quit': {
        const r = this.round;
        if (!r || r.over || !r.players.has(cid) || r.dead.has(cid)) return;
        r.dead.add(cid);
        this.out(null, { t: 'out', id: cid });
        this.checkEnd(r);
        break;
      }
      case 'died': {
        const r = this.round;
        if (!r || r.over || !r.players.has(cid) || r.dead.has(cid)) return;
        this.out(null, { t: 'out', id: cid });
        this.teamDown(r);
        break;
      }
      case 'votekick': this.startVote(cid, m, msg.target); break;
      case 'ballot': {
        const v = this.vote;
        if (!v || cid === v.target || !m.hello) return;
        v.yes.delete(cid); v.no.delete(cid);
        (msg.yes === true ? v.yes : v.no).add(cid);
        this.broadcastVote();
        this.checkVote();
        break;
      }
      case 'chat': {
        const text = clean(msg.text, 140);
        const t = this.now();
        if (!text || t - m.lastChat < 400 || !m.hello) return;
        m.lastChat = t;
        this.out(null, { t: 'chat', id: cid, text });
        break;
      }
    }
  }

  /** Call a few times a second: runs the start pads and vote timers. */
  tick() {
    const t = this.now();
    if (this.vote && t >= this.vote.endsAt) this.endVote(false);
    for (const [did, until] of this.bans) if (until <= t) this.bans.delete(did);
    const r = this.round;
    const free = !r || (r.over && t >= r.freeAt);
    let held = -1;
    if (free) for (const m of this.members.values()) if (m.hello && m.padSince !== null) held = Math.max(held, (t - m.padSince) / 1000);
    const left = held >= 0 ? Math.max(0, Math.ceil(START_HOLD - held)) : null;
    if (left !== this.starting) {
      this.starting = left;
      this.out(null, { t: 'starting', left });
    }
    if (held >= START_HOLD) this.startRound();
  }

  private startRound() {
    const ids = [...this.members.values()].filter(m => m.hello).map(m => m.info.id);
    if (!ids.length) return;
    const b = roomBoard();
    const field = new FiniteField({ seed: Math.floor(this.rand() * 0xffffffff), ...b, randomSpawn: true });
    this.round = {
      field, players: new Set(ids), dead: new Set(), tiles: new Map(ids.map(id => [id, 0])),
      exploded: [], t0: null, over: false, freeAt: 0, time: 0,
    };
    for (const m of this.members.values()) m.padSince = null;
    this.starting = null;
    this.out(null, { t: 'starting', left: null });
    this.out(null, { t: 'round', snap: this.snap(this.round) });
  }

  private step(cid: string, m: Member, cells: unknown) {
    const r = this.round;
    if (!r || r.over || !r.players.has(cid) || r.dead.has(cid) || !Array.isArray(cells)) return;
    const p = m.pos;
    if (!p || p.w !== 'board' || p.z > 0.35) return;
    for (const c of cells.slice(0, 9)) {
      if (!Array.isArray(c) || !Number.isInteger(c[0]) || !Number.isInteger(c[1])) continue;
      const [x, y] = c as [number, number];
      if (Math.abs(x + 0.5 - p.x) > 1.35 || Math.abs(y + 0.5 - p.y) > 1.35) continue;
      const f = r.field;
      if (!f.inside(x, y) || f.revealed(x, y) || f.flag(x, y) !== undefined) continue;
      const res = reveal(f, x, y);
      if (res.mine) {
        r.exploded.push([x, y]);
        this.out(null, { t: 'reveal', cells: res.cells, by: cid });
        this.out(null, { t: 'boom', x, y, by: cid });
        this.teamDown(r);
        return;
      }
      if (!res.cells.length) continue;
      r.t0 ??= this.now();
      r.tiles.set(cid, (r.tiles.get(cid) ?? 0) + res.cells.length);
      this.out(null, { t: 'reveal', cells: res.cells, by: cid });
      if (f.safeRemaining() <= 0) { this.end(r, true); return; }
    }
  }

  private flag(cid: string, m: Member, x: unknown, y: unknown) {
    const r = this.round;
    if (!r || r.over || !r.players.has(cid) || r.dead.has(cid)) return;
    if (!Number.isInteger(x) || !Number.isInteger(y)) return;
    const tx = x as number, ty = y as number;
    const f = r.field;
    const p = m.pos;
    if (!f.inside(tx, ty) || f.revealed(tx, ty) || !p || p.w !== 'board') return;
    if (Math.hypot(tx + 0.5 - p.x, ty + 0.5 - p.y) > FLAG_REACH + 0.6) return;
    const owner = f.flag(tx, ty) === undefined ? cid : undefined;
    f.setFlag(tx, ty, owner);
    this.out(null, { t: 'flag', x: tx, y: ty, owner: owner ?? null, by: cid });
  }

  /** One player died, so the whole team goes down and the round is lost. */
  private teamDown(r: Round) {
    for (const id of r.players) r.dead.add(id);
    this.end(r, false);
  }

  private startVote(cid: string, m: Member, target: unknown) {
    if (this.vote || !m.hello || typeof target !== 'string' || target === cid) return;
    const t = this.members.get(target);
    if (!t || !t.hello || this.members.size < 3) return;
    this.vote = { target, by: cid, yes: new Set([cid]), no: new Set(), endsAt: this.now() + VOTE_TIME * 1000 };
    this.broadcastVote();
    this.checkVote();
  }

  /** Yes votes needed: more than half of everyone except the target. */
  private voteNeed() { return Math.floor((this.members.size - 1) / 2) + 1; }

  private broadcastVote() {
    const v = this.vote;
    if (!v) return;
    this.out(null, { t: 'vote', target: v.target, by: v.by, yes: v.yes.size, no: v.no.size, need: this.voteNeed(), left: Math.max(0, (v.endsAt - this.now()) / 1000) });
  }

  private checkVote() {
    const v = this.vote;
    if (!v) return;
    const need = this.voteNeed();
    const voters = this.members.size - 1;
    if (v.yes.size >= need) this.endVote(true);
    else if (v.yes.size + (voters - v.yes.size - v.no.size) < need) this.endVote(false);
  }

  private endVote(passed: boolean) {
    const v = this.vote;
    if (!v) return;
    this.vote = null;
    this.out(null, { t: 'voteend', target: v.target, passed });
    if (!passed) return;
    const m = this.members.get(v.target);
    if (m?.did) this.bans.set(m.did, this.now() + KICK_BAN_MS);
    this.out(v.target, { t: 'kicked' });
    this.leave(v.target);
    this.kick(v.target);
  }

  private checkEnd(r: Round) {
    if (r.over) return;
    if (r.players.size === 0) { this.end(r, false); return; }
    const alive = [...r.players].filter(id => !r.dead.has(id));
    if (!alive.length) this.end(r, false);
  }

  private end(r: Round, won: boolean) {
    r.over = true;
    const t = this.now();
    r.time = r.t0 ? (t - r.t0) / 1000 : 0;
    let mvp: string | null = null, best = 0;
    for (const [id, n] of r.tiles) if (n > best && this.members.has(id)) { best = n; mvp = id; }
    const mines: Array<[number, number]> = [];
    if (!won) {
      const f = r.field;
      for (let x = 0; x < f.width; x++) for (let y = 0; y < f.height; y++)
        if (f.mine(x, y) && !f.revealed(x, y) && f.flag(x, y) === undefined) mines.push([x, y]);
    }
    r.freeAt = t + (won ? 4500 : 3000 + (REPLAY_TIME + 0.7 + mines.length * chainStep(mines.length)) * 1000);
    const alive = [...r.players].filter(id => !r.dead.has(id));
    this.out(null, { t: 'end', won, time: r.time, mvp, tiles: Object.fromEntries(r.tiles), mines, alive });
  }

  private snap(r: Round): RoundSnap {
    const f = r.field;
    const cells: Array<[number, number, number]> = [];
    const flags: Array<[number, number, string]> = [];
    for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) {
      if (f.revealed(x, y)) cells.push([x, y, f.mine(x, y) ? -1 : countAt(f, x, y)]);
      const o = f.flag(x, y);
      if (o !== undefined) flags.push([x, y, o]);
    }
    return {
      w: f.width, h: f.height, mines: f.mineCount, spawn: { ...f.spawn }, players: [...r.players],
      cells, flags, exploded: [...r.exploded], dead: [...r.dead], started: r.t0 !== null,
      time: r.over ? r.time : r.t0 ? (this.now() - r.t0) / 1000 : 0, over: r.over,
    };
  }
}
