import type { Game } from './game';
import type { Player } from './player';
import { hash3 } from './rng';
import { countAt } from './field';

export type ChallengeId =
  | 'scramble' | 'fade' | 'drift' | 'glitch' | 'ember'
  | 'ghostfloor' | 'barrage' | 'watcher' | 'bloom';

export interface ChallengeInfo {
  id: ChallengeId;
  name: string;
  blurb: string;
  skill: number;
  agility: number;
  luck: number;
}

export const CHALLENGES: ChallengeInfo[] = [
  { id: 'scramble', name: 'Scramble', blurb: 'Open tiles look closed, and the numbers spin and change color.', skill: 1, agility: 0, luck: 0 },
  { id: 'fade', name: 'Fade', blurb: 'Numbers vanish 37.5 seconds after they appear. Remember them.', skill: 2, agility: 1, luck: 0 },
  { id: 'drift', name: 'Drift', blurb: 'Every tile shoves you in its own direction.', skill: 0, agility: 2, luck: 1 },
  { id: 'glitch', name: 'Glitch', blurb: 'Tiles flicker out of existence, and phantom flags appear and vanish.', skill: 1, agility: 0, luck: 2 },
  { id: 'ember', name: 'Ember', blurb: 'Tiles you stand on glow, then burn. Keep moving.', skill: 2, agility: 2, luck: 0 },
  { id: 'ghostfloor', name: 'Ghostfloor', blurb: 'Waves turn the floor to air. You can flag ghost tiles but not open them.', skill: 1, agility: 3, luck: 0 },
  { id: 'barrage', name: 'Barrage', blurb: 'Turrets in the corners and centre fire bullet patterns. No jumping.', skill: 1, agility: 3, luck: 1 },
  { id: 'watcher', name: 'Watcher', blurb: 'Every 3 seconds the Watcher calls a number. Do not stand on it. Flags explode.', skill: 3, agility: 2, luck: 1 },
  { id: 'bloom', name: 'Bloom', blurb: 'A bloom spreads over closed tiles. Wall it in before it reaches the edge.', skill: 3, agility: 0, luck: 3 },
];

export interface ChallengeImpl {
  id: ChallengeId;
  noJump?: boolean;
  init?(g: Game): void;
  tick?(g: Game, dt: number): void;
  push?(g: Game, p: Player): [number, number] | undefined;
  onStand?(g: Game, p: Player, tx: number, ty: number, dt: number): void;
  ground?(g: Game, x: number, y: number): boolean;
  canReveal?(g: Game, x: number, y: number): boolean;
  canFlag?(g: Game, x: number, y: number): boolean;
  onReveal?(g: Game, cells: Array<[number, number, number]>): void;
  /** Safe tiles that do not need revealing to win. */
  safeExempt?(g: Game): number;
  forceLose?(g: Game): boolean;
}

const key = (x: number, y: number) => x + ',' + y;

// ---- Fade -------------------------------------------------------------
export const FADE_AFTER = 37.5;
export function numberVisible(g: Game, x: number, y: number): boolean {
  if (!g.challenges.some(c => c.id === 'fade')) return true;
  const t = g.revealTime(x, y);
  return t === undefined || g.time - t < FADE_AFTER;
}

// ---- Drift ------------------------------------------------------------
export const DRIFT_SPEED = 2.4;
export function driftDir(seed: number, x: number, y: number): [number, number] {
  const a = Math.floor(hash3(seed ^ 0xd1f7, x, y) * 8) * (Math.PI / 4);
  return [Math.cos(a), Math.sin(a)];
}

// ---- Ghostfloor --------------------------------------------------------
export function ghostPhase(g: Game, x: number, y: number): number {
  // 0..1 position in the wave; tiles in [0, 0.28) are air.
  const v = ((x + y) * 0.12 - g.time * 0.32) % 1;
  return v < 0 ? v + 1 : v;
}
export function isGhost(g: Game, x: number, y: number): boolean {
  if (g.phase !== 'playing') return false;
  const s = g.field.spawn;
  if (x === s.x && y === s.y) return false;
  return ghostPhase(g, x, y) < 0.28;
}

// ---- Barrage -----------------------------------------------------------
export interface Bullet { x: number; y: number; vx: number; vy: number }

// ---- Watcher -----------------------------------------------------------
export const WATCH_EVERY = 3;
export const WATCH_WARN = 0.6;
export const WATCH_GRACE = 1;

export function makeChallenges(ids: ChallengeId[]): ChallengeImpl[] {
  const out: ChallengeImpl[] = [];
  for (const id of new Set(ids)) {
    const f = FACTORIES[id];
    if (f) out.push(f());
  }
  return out;
}

export function getChallenge<T extends ChallengeImpl>(g: Game, id: ChallengeId): T | undefined {
  return g.challenges.find(c => c.id === id) as T | undefined;
}

export interface GlitchState extends ChallengeImpl { holes: Map<string, number>; next: number }
export interface EmberState extends ChallengeImpl { tiles: Map<string, { ignite: number; end: number }>; acc: Map<string, number> }
export interface BarrageState extends ChallengeImpl { bullets: Bullet[]; next: number; wave: number }
export interface WatcherState extends ChallengeImpl { number: number; armedAt: number; next: number }
export interface BloomState extends ChallengeImpl { cells: Set<string>; next: number; edge: boolean; trapped: boolean; safeInfected: number }

const FACTORIES: Record<ChallengeId, () => ChallengeImpl> = {
  scramble: () => ({ id: 'scramble' }),
  fade: () => ({ id: 'fade' }),

  drift: () => ({
    id: 'drift',
    push(g, p) {
      if (p.z > 0 || p.falling) return undefined;
      const tx = Math.floor(p.x), ty = Math.floor(p.y);
      if (!g.field.inside(tx, ty)) return undefined;
      const [dx, dy] = driftDir(g.config.seed, tx, ty);
      return [dx * DRIFT_SPEED, dy * DRIFT_SPEED];
    },
  }),

  glitch: () => {
    const st: GlitchState = {
      id: 'glitch', holes: new Map(), next: 1.5,
      tick(g, dt) {
        for (const [k, until] of st.holes) if (g.time >= until) st.holes.delete(k);
        st.next -= dt;
        if (st.next > 0) return;
        st.next = 1.2 + g.rng() * 1.3;
        const f = g.field as unknown as { width?: number; height?: number };
        const w = f.width ?? 16, h = f.height ?? 16;
        const s = g.field.spawn;
        // A tile drops out briefly.
        for (let i = 0; i < 2; i++) {
          const x = Math.floor(g.rng() * w), y = Math.floor(g.rng() * h);
          if (Math.abs(x - s.x) <= 1 && Math.abs(y - s.y) <= 1) continue;
          st.holes.set(key(x, y), g.time + 1.1);
        }
        // A phantom flag appears on a closed tile.
        const x = Math.floor(g.rng() * w), y = Math.floor(g.rng() * h);
        if (g.field.inside(x, y) && !g.field.revealed(x, y) && g.field.flag(x, y) === undefined) {
          g.field.setFlag(x, y, '#glitch');
          g.emit({ type: 'flag', x, y, owner: '#glitch', by: '#glitch' });
        }
        // Sometimes a flag is eaten.
        if (g.rng() < 0.45) {
          for (let tries = 0; tries < 30; tries++) {
            const fx = Math.floor(g.rng() * w), fy = Math.floor(g.rng() * h);
            if (g.field.flag(fx, fy) !== undefined) {
              g.field.setFlag(fx, fy, undefined);
              g.emit({ type: 'flag', x: fx, y: fy, owner: undefined, by: '#glitch' });
              break;
            }
          }
        }
      },
      ground(_g, x, y) { return !st.holes.has(key(x, y)); },
    };
    return st;
  },

  ember: () => {
    const st: EmberState = {
      id: 'ember', tiles: new Map(), acc: new Map(),
      onStand(g, p, tx, ty, dt) {
        const k = key(tx, ty);
        const t = st.tiles.get(k);
        if (!t || g.time >= t.end) st.tiles.set(k, { ignite: g.time + 1, end: g.time + 5 });
        const cur = st.tiles.get(k)!;
        if (g.time >= cur.ignite && g.time < cur.end) {
          const a = (st.acc.get(p.id) ?? 0) + dt;
          if (a >= 0.25) { st.acc.set(p.id, a - 0.25); g.hurt(p, 11, 'fire'); }
          else st.acc.set(p.id, a);
        }
      },
    };
    return st;
  },

  ghostfloor: () => ({
    id: 'ghostfloor',
    ground(g, x, y) { return !isGhost(g, x, y); },
    canReveal(g, x, y) { return !isGhost(g, x, y); },
  }),

  barrage: () => {
    const st: BarrageState = {
      id: 'barrage', noJump: true, bullets: [], next: 2, wave: 0,
      tick(g, dt) {
        const f = g.field as unknown as { width?: number; height?: number };
        const w = f.width ?? 16, h = f.height ?? 16;
        st.next -= dt;
        if (st.next <= 0) {
          st.next = 1.6;
          st.wave++;
          const emitters: Array<[number, number]> = [[0.5, 0.5], [w - 0.5, 0.5], [0.5, h - 0.5], [w - 0.5, h - 0.5], [w / 2, h / 2]];
          const kind = st.wave % 3;
          for (const [ex, ey] of emitters) {
            if (kind === 0) {
              for (let i = 0; i < 8; i++) {
                const a = i * Math.PI / 4 + st.wave * 0.3;
                st.bullets.push({ x: ex, y: ey, vx: Math.cos(a) * 3.6, vy: Math.sin(a) * 3.6 });
              }
            } else {
              let target: Player | null = null, best = Infinity;
              for (const p of g.players.values()) {
                if (!p.alive) continue;
                const d = Math.hypot(p.x - ex, p.y - ey);
                if (d < best) { best = d; target = p; }
              }
              if (!target) continue;
              const base = Math.atan2(target.y - ey, target.x - ex);
              const spread = kind === 1 ? [-0.18, 0, 0.18] : [0];
              for (const s of spread) st.bullets.push({ x: ex, y: ey, vx: Math.cos(base + s) * 4.6, vy: Math.sin(base + s) * 4.6 });
            }
          }
        }
        const keep: Bullet[] = [];
        for (const b of st.bullets) {
          b.x += b.vx * dt; b.y += b.vy * dt;
          if (b.x < -1 || b.y < -1 || b.x > w + 1 || b.y > h + 1) continue;
          let hit = false;
          for (const p of g.players.values()) {
            if (!p.alive || p.falling) continue;
            if (Math.hypot(p.x - b.x, p.y - b.y) < 0.38) { g.hurt(p, 9, 'bullet'); hit = true; break; }
          }
          if (!hit) keep.push(b);
        }
        st.bullets = keep;
      },
    };
    return st;
  },

  watcher: () => {
    const st: WatcherState = {
      id: 'watcher', number: 0, armedAt: 0, next: WATCH_EVERY,
      tick(g, dt) {
        st.next -= dt;
        if (st.next <= 0) {
          st.next = WATCH_EVERY;
          st.number = 1 + Math.floor(g.rng() * 8);
          st.armedAt = g.time + WATCH_WARN;
        }
      },
      onStand(g, p, tx, ty) {
        const f = g.field;
        if (!f.inside(tx, ty)) return;
        if (f.flag(tx, ty) !== undefined) {
          f.setFlag(tx, ty, undefined);
          g.emit({ type: 'flag', x: tx, y: ty, owner: undefined, by: p.id });
          g.explode(tx, ty, p);
          return;
        }
        if (!st.number || g.time < st.armedAt || !f.revealed(tx, ty) || f.mine(tx, ty)) return;
        const t = g.revealTime(tx, ty) ?? 0;
        if (g.time - t < WATCH_GRACE) return;
        if (countAt(f, tx, ty) === st.number) g.kill(p, 'watcher');
      },
    };
    return st;
  },

  bloom: () => {
    const st: BloomState = {
      id: 'bloom', cells: new Set(), next: 2.5, edge: false, trapped: false, safeInfected: 0,
      init(g) {
        // Seed on the closed tile nearest the centre.
        const s = g.field.spawn;
        for (let r = 1; r < 30; r++) {
          for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            const x = s.x + dx, y = s.y + dy;
            if (g.field.inside(x, y) && !g.field.revealed(x, y)) { infect(g, x, y); return; }
          }
        }
      },
      tick(g, dt) {
        if (st.trapped || st.edge) return;
        st.next -= dt;
        if (st.next > 0) return;
        st.next = 2.2;
        const options: Array<[number, number]> = [];
        for (const k of st.cells) {
          const [x, y] = k.split(',').map(Number);
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = x + dx, ny = y + dy;
            if (g.field.inside(nx, ny) && !g.field.revealed(nx, ny) && !st.cells.has(key(nx, ny))) options.push([nx, ny]);
          }
        }
        if (!options.length) { st.trapped = true; return; }
        const [x, y] = options[Math.floor(g.rng() * options.length)];
        infect(g, x, y);
      },
      canReveal(_g, x, y) { return !st.cells.has(key(x, y)); },
      safeExempt() { return st.safeInfected; },
      forceLose() { return st.edge; },
    };
    function infect(g: Game, x: number, y: number) {
      st.cells.add(key(x, y));
      if (!g.field.mine(x, y)) st.safeInfected++;
      const f = g.field as unknown as { width?: number; height?: number };
      if (x === 0 || y === 0 || x === (f.width ?? 0) - 1 || y === (f.height ?? 0) - 1) st.edge = true;
    }
    return st;
  },
};
