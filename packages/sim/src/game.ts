import { countAt, FiniteField, InfiniteField, reveal, type Field } from './field';
import {
  damage, FALL_DAMAGE, FLAG_REACH, footTile, makePlayer, NO_INPUT, placeAt, stepPlayer, touchedTiles,
  type Player, type PlayerInput,
} from './player';
import { mulberry32 } from './rng';
import { makeChallenges, type ChallengeId, type ChallengeImpl } from './challenges';

export type Mode = 'classic' | 'infinite';
export type Phase = 'countdown' | 'playing' | 'won' | 'lost';

export interface GameConfig {
  mode: Mode;
  seed: number;
  width?: number;
  height?: number;
  mines?: number;
  /** Infinite mode mine density. */
  density?: number;
  challenges?: ChallengeId[];
  countdown?: number;
  /** Put the safe opening at a random spot (classic mode). */
  randomSpawn?: boolean;
  /**
   * Players fall in from this height instead of starting on an open patch. The opening is
   * not revealed for free; landing on it reveals it, and the timer starts then.
   */
  dropIn?: number;
  /**
   * Client copy of a server-run board. Only this player is simulated; stepping on or flagging a
   * tile asks the server (stepRequest / flagRequest events) instead of changing the board.
   */
  remote?: { localId: string; field: Field };
}

export type GameEvent =
  | { type: 'reveal'; cells: Array<[number, number, number]>; by: string }
  | { type: 'explode'; x: number; y: number; by: string }
  | { type: 'flag'; x: number; y: number; owner: string | undefined; by: string }
  | { type: 'hurt'; id: string; amount: number; cause: string }
  | { type: 'death'; id: string; cause: string }
  | { type: 'fall'; id: string }
  | { type: 'bigNumber'; id: string; n: number }
  | { type: 'phase'; phase: Phase }
  | { type: 'stepRequest'; x: number; y: number }
  | { type: 'flagRequest'; x: number; y: number };

/** Board size by player count (our own design; see plan). */
export function boardForPlayers(n: number, hard = false) {
  const base = n <= 1 ? { width: 16, height: 16, mines: 40 }
    : n <= 3 ? { width: 20, height: 20, mines: 64 }
    : { width: 24, height: 24, mines: 99 };
  if (hard) base.mines = Math.round(base.width * base.height * 0.21);
  return base;
}

export const INFINITE_DENSITY = 0.16;
const EXPLOSION_RADIUS = 1.6;
const EXPLOSION_DAMAGE = 40;
const RESPAWN_SHIELD = 1.5;

export class Game {
  readonly config: GameConfig;
  readonly field: Field;
  readonly players = new Map<string, Player>();
  readonly challenges: ChallengeImpl[];
  readonly rng: () => number;
  phase: Phase = 'countdown';
  /** Seconds left in the countdown. */
  countdown: number;
  /** Seconds since play started. */
  time = 0;
  /** Seconds since the game object was created. */
  clock = 0;
  winners: string[] = [];
  mvp: string | null = null;
  /** Set when a challenge ended the round early (e.g. 'bloom'). */
  loseReason: string | null = null;
  /** False until the first landing in drop-in rounds; the timer only runs while true. */
  timing: boolean;
  private events: GameEvent[] = [];
  /** When each tile was revealed (game time), keyed "x,y". */
  readonly revealedAt = new Map<string, number>();

  constructor(config: GameConfig) {
    this.config = config;
    this.rng = mulberry32((config.seed ^ 0x5bd1e995) >>> 0);
    this.field = config.remote ? config.remote.field : config.mode === 'infinite'
      ? new InfiniteField({ seed: config.seed, density: config.density ?? INFINITE_DENSITY })
      : new FiniteField({
        seed: config.seed,
        width: config.width ?? 16, height: config.height ?? 16, mines: config.mines ?? 40,
        randomSpawn: config.randomSpawn,
      });
    this.countdown = config.countdown ?? 3;
    this.challenges = makeChallenges(config.challenges ?? []);
    this.timing = !config.dropIn && !config.remote;
    if (!config.dropIn && !config.remote) {
      // The opening around the spawn is revealed for free so nobody starts on a guess.
      const r = reveal(this.field, this.field.spawn.x, this.field.spawn.y);
      if (r.cells.length) { this.stamp(r.cells); this.emit({ type: 'reveal', cells: r.cells, by: '' }); }
    }
    for (const c of this.challenges) c.init?.(this);
  }

  addPlayer(id: string, name: string, color: string, flagSkin?: string): Player {
    const p = makePlayer(id, name, color, flagSkin);
    const n = this.players.size;
    const s = this.field.spawn;
    const offs: Array<[number, number]> = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
    const [ox, oy] = offs[n % offs.length];
    placeAt(p, s.x + ox, s.y + oy);
    if (this.config.dropIn) p.z = this.config.dropIn;
    this.players.set(id, p);
    return p;
  }

  removePlayer(id: string) {
    this.players.delete(id);
    this.checkEnd();
  }

  emit(e: GameEvent) { this.events.push(e); }

  drainEvents(): GameEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  /** Is there floor under tile (x, y)? Challenges can remove floor. */
  ground(x: number, y: number): boolean {
    if (!this.field.inside(x, y)) return false;
    for (const c of this.challenges) if (c.ground && !c.ground(this, x, y)) return false;
    return true;
  }

  canReveal(x: number, y: number): boolean {
    for (const c of this.challenges) if (c.canReveal && !c.canReveal(this, x, y)) return false;
    return true;
  }

  canJump(): boolean {
    return !this.challenges.some(c => c.noJump);
  }

  count(x: number, y: number): number {
    return countAt(this.field, x, y);
  }

  tick(dt: number, inputs: Map<string, PlayerInput> | ((id: string) => PlayerInput)) {
    this.clock += dt;
    const get = typeof inputs === 'function' ? inputs : (id: string) => inputs.get(id) ?? NO_INPUT;
    if (this.phase === 'countdown') {
      this.countdown -= dt;
      if (this.countdown <= 0) {
        this.countdown = 0;
        this.phase = 'playing';
        this.emit({ type: 'phase', phase: 'playing' });
      }
      return;
    }
    if (this.phase !== 'playing') {
      // Keep falling bodies animating after the round ends.
      for (const p of this.players.values()) if (p.falling) stepPlayer(p, NO_INPUT, dt, () => false);
      return;
    }
    if (this.timing) this.time += dt;
    for (const c of this.challenges) c.tick?.(this, dt);

    const only = this.config.remote?.localId;
    for (const p of this.players.values()) {
      if (!p.alive || (only && p.id !== only)) continue;
      let push: [number, number] | undefined;
      for (const c of this.challenges) {
        const v = c.push?.(this, p);
        if (v) push = push ? [push[0] + v[0], push[1] + v[1]] : v;
      }
      const res = stepPlayer(p, get(p.id), dt, (x, y) => this.ground(x, y), { canJump: this.canJump(), push });
      if (res === 'fell') { this.onFell(p); continue; }
      if (p.falling || p.z > 0) continue;
      const [tx, ty] = footTile(p);
      for (const c of this.challenges) c.onStand?.(this, p, tx, ty, dt);
      if (!p.alive) continue;
      // Every tile the footprint touches counts, not just the one under the centre.
      for (const [x, y] of touchedTiles(p)) {
        this.stepOn(p, x, y);
        if (!p.alive) break;
      }
    }
    if (!this.config.remote) this.checkEnd();
  }

  /** What happens when a grounded player stands on tile (tx, ty). */
  stepOn(p: Player, tx: number, ty: number) {
    const f = this.field;
    if (!f.inside(tx, ty) || f.revealed(tx, ty) || f.flag(tx, ty) !== undefined) return;
    if (!this.canReveal(tx, ty)) return;
    if (this.config.remote) { this.emit({ type: 'stepRequest', x: tx, y: ty }); return; }
    this.timing = true;
    const r = reveal(f, tx, ty);
    this.stamp(r.cells);
    if (r.mine) {
      this.emit({ type: 'reveal', cells: r.cells, by: p.id });
      this.explode(tx, ty, p);
      return;
    }
    if (!r.cells.length) return;
    p.revealed += r.cells.length;
    this.emit({ type: 'reveal', cells: r.cells, by: p.id });
    let big = 0;
    for (const [, , n] of r.cells) if (n >= 6 && n > big) big = n;
    if (big) this.emit({ type: 'bigNumber', id: p.id, n: big });
    for (const c of this.challenges) c.onReveal?.(this, r.cells);
  }

  /** Record reveal times for tiles the server opened (remote mode). */
  markRevealed(cells: Array<[number, number, number]>) { this.timing = true; this.stamp(cells); }

  private stamp(cells: Array<[number, number, number]>) {
    for (const [x, y] of cells) this.revealedAt.set(x + ',' + y, this.time);
  }

  /** Game time a tile was revealed, or undefined. */
  revealTime(x: number, y: number): number | undefined {
    return this.revealedAt.get(x + ',' + y);
  }

  explode(tx: number, ty: number, victim: Player | null) {
    this.emit({ type: 'explode', x: tx, y: ty, by: victim?.id ?? '' });
    if (victim) this.kill(victim, 'mine');
    const cx = tx + 0.5, cy = ty + 0.5;
    for (const o of this.players.values()) {
      if (!o.alive || o === victim) continue;
      const d = Math.hypot(o.x - cx, o.y - cy);
      if (d > EXPLOSION_RADIUS) continue;
      const k = (EXPLOSION_RADIUS - d) / EXPLOSION_RADIUS;
      const nx = d > 0.01 ? (o.x - cx) / d : 1, ny = d > 0.01 ? (o.y - cy) / d : 0;
      o.vx += nx * 8 * k; o.vy += ny * 8 * k; o.vz = Math.max(o.vz, 4 * k); o.z = Math.max(o.z, 0.01);
      this.hurt(o, Math.round(EXPLOSION_DAMAGE * k), 'blast');
    }
  }

  hurt(p: Player, amount: number, cause: string) {
    if (!p.alive || amount <= 0 || p.shield > 0) return;
    const died = damage(p, amount);
    this.emit({ type: 'hurt', id: p.id, amount, cause });
    if (died) this.emit({ type: 'death', id: p.id, cause });
  }

  kill(p: Player, cause: string) {
    if (!p.alive) return;
    p.hp = 0;
    p.alive = false;
    this.emit({ type: 'death', id: p.id, cause });
  }

  private onFell(p: Player) {
    this.emit({ type: 'fall', id: p.id });
    const s = this.field.spawn;
    placeAt(p, s.x, s.y);
    this.hurt(p, FALL_DAMAGE, 'fall');
    if (p.alive) p.shield = RESPAWN_SHIELD;
  }

  /** Toggle a flag. Returns true if the board changed. */
  toggleFlag(id: string, x: number, y: number): boolean {
    if (this.phase !== 'playing' && this.phase !== 'countdown') return false;
    const p = this.players.get(id);
    if (!p || !p.alive) return false;
    const f = this.field;
    if (!f.inside(x, y) || f.revealed(x, y)) return false;
    if (Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y) > FLAG_REACH + 0.01) return false;
    for (const c of this.challenges) if (c.canFlag && !c.canFlag(this, x, y)) return false;
    if (this.config.remote) { this.emit({ type: 'flagRequest', x, y }); return true; }
    const owner = f.flag(x, y) === undefined ? id : undefined;
    f.setFlag(x, y, owner);
    this.emit({ type: 'flag', x, y, owner, by: id });
    return true;
  }

  private checkEnd() {
    if (this.phase !== 'playing') return;
    const alive = [...this.players.values()].filter(p => p.alive);
    const lose = this.challenges.find(c => c.forceLose?.(this));
    let remaining = this.field.safeRemaining();
    for (const c of this.challenges) remaining -= c.safeExempt?.(this) ?? 0;
    if (lose && this.players.size > 0) {
      this.phase = 'lost';
      this.loseReason = lose.id;
      this.pickMvp();
      this.emit({ type: 'phase', phase: 'lost' });
    } else if (!this.field.infinite && remaining <= 0 && alive.length > 0) {
      this.phase = 'won';
      this.winners = alive.map(p => p.id);
      this.pickMvp();
      this.emit({ type: 'phase', phase: 'won' });
    } else if (this.players.size > 0 && alive.length === 0) {
      this.phase = 'lost';
      this.pickMvp();
      this.emit({ type: 'phase', phase: 'lost' });
    }
  }

  private pickMvp() {
    let best: Player | null = null;
    for (const p of this.players.values()) if (!best || p.revealed > best.revealed) best = p;
    this.mvp = best && best.revealed > 0 ? best.id : null;
  }
}
