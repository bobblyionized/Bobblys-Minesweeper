import { hash3, mulberry32 } from './rng';

export const NEIGHBORS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1], [0, -1], [1, -1],
  [-1, 0], [1, 0],
  [-1, 1], [0, 1], [1, 1],
];

/** A minefield. Finite boards and the infinite board share this shape. */
export interface Field {
  readonly infinite: boolean;
  readonly seed: number;
  /** Spawn tile (the centre of the guaranteed opening). */
  readonly spawn: { x: number; y: number };
  inside(x: number, y: number): boolean;
  mine(x: number, y: number): boolean;
  revealed(x: number, y: number): boolean;
  setRevealed(x: number, y: number): void;
  flag(x: number, y: number): string | undefined;
  setFlag(x: number, y: number, owner: string | undefined): void;
  /** Safe tiles still hidden; Infinity on the infinite field. */
  safeRemaining(): number;
  /** Total tiles revealed (safe ones). */
  revealedCount(): number;
  /** A field that only knows what the server told it supplies counts directly. */
  countOf?(x: number, y: number): number;
}

export function countAt(f: Field, x: number, y: number): number {
  if (f.countOf) return f.countOf(x, y);
  let n = 0;
  for (const [dx, dy] of NEIGHBORS) if (f.inside(x + dx, y + dy) && f.mine(x + dx, y + dy)) n++;
  return n;
}

/** Spawn safety: no mines within this Chebyshev radius of the spawn tile. */
export const SPAWN_SAFE_RADIUS = 1;

export interface FiniteOptions {
  width: number;
  height: number;
  mines: number;
  seed: number;
  /** Put the guaranteed-safe opening somewhere random instead of the centre. */
  randomSpawn?: boolean;
}

export class FiniteField implements Field {
  readonly infinite = false;
  readonly width: number;
  readonly height: number;
  readonly seed: number;
  readonly mineCount: number;
  readonly spawn: { x: number; y: number };
  private readonly mines: Uint8Array;
  private readonly shown: Uint8Array;
  private readonly flags = new Map<number, string>();
  private safeLeft: number;
  private shownCount = 0;

  constructor(o: FiniteOptions) {
    this.width = Math.max(5, Math.floor(o.width));
    this.height = Math.max(5, Math.floor(o.height));
    this.seed = o.seed >>> 0;
    const rng = mulberry32(this.seed);
    if (o.randomSpawn) {
      const m = Math.min(3, Math.floor(Math.min(this.width, this.height) / 2) - 1);
      this.spawn = {
        x: m + Math.floor(rng() * (this.width - m * 2)),
        y: m + Math.floor(rng() * (this.height - m * 2)),
      };
    } else this.spawn = { x: Math.floor(this.width / 2), y: Math.floor(this.height / 2) };
    const n = this.width * this.height;
    this.mines = new Uint8Array(n);
    this.shown = new Uint8Array(n);
    const candidates: number[] = [];
    for (let y = 0; y < this.height; y++)
      for (let x = 0; x < this.width; x++)
        if (Math.max(Math.abs(x - this.spawn.x), Math.abs(y - this.spawn.y)) > SPAWN_SAFE_RADIUS)
          candidates.push(y * this.width + x);
    const count = Math.max(0, Math.min(Math.floor(o.mines), candidates.length));
    for (let i = 0; i < count; i++) {
      const j = i + Math.floor(rng() * (candidates.length - i));
      const t = candidates[i]; candidates[i] = candidates[j]; candidates[j] = t;
      this.mines[candidates[i]] = 1;
    }
    this.mineCount = count;
    this.safeLeft = n - count;
  }

  inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }
  private idx(x: number, y: number) { return y * this.width + x; }
  mine(x: number, y: number): boolean {
    return this.inside(x, y) && this.mines[this.idx(x, y)] === 1;
  }
  revealed(x: number, y: number): boolean {
    return this.inside(x, y) && this.shown[this.idx(x, y)] === 1;
  }
  setRevealed(x: number, y: number): void {
    if (!this.inside(x, y)) return;
    const i = this.idx(x, y);
    if (this.shown[i]) return;
    this.shown[i] = 1;
    this.flags.delete(i);
    if (!this.mines[i]) { this.safeLeft--; this.shownCount++; }
  }
  flag(x: number, y: number) { return this.inside(x, y) ? this.flags.get(this.idx(x, y)) : undefined; }
  setFlag(x: number, y: number, owner: string | undefined) {
    if (!this.inside(x, y)) return;
    const i = this.idx(x, y);
    if (owner === undefined) this.flags.delete(i); else this.flags.set(i, owner);
  }
  safeRemaining() { return this.safeLeft; }
  revealedCount() { return this.shownCount; }
  flagCount() { return this.flags.size; }
}

/**
 * A client's copy of a board whose mines live on the server. It only knows revealed tiles
 * (with their numbers), flags, and mines that have been shown.
 */
export class MirrorField implements Field {
  readonly infinite = false;
  readonly seed = 0;
  readonly spawn: { x: number; y: number };
  private readonly shown: Uint8Array;
  private readonly counts: Int8Array;
  private readonly known = new Set<number>();
  private readonly flags = new Map<number, string>();
  private safeLeft: number;
  private shownCount = 0;

  constructor(readonly width: number, readonly height: number, readonly mineCount: number, spawn: { x: number; y: number }) {
    this.spawn = spawn;
    this.shown = new Uint8Array(width * height);
    this.counts = new Int8Array(width * height);
    this.safeLeft = width * height - mineCount;
  }

  inside(x: number, y: number) { return x >= 0 && y >= 0 && x < this.width && y < this.height; }
  private idx(x: number, y: number) { return y * this.width + x; }
  mine(x: number, y: number) { return this.inside(x, y) && this.known.has(this.idx(x, y)); }
  revealed(x: number, y: number) { return this.inside(x, y) && this.shown[this.idx(x, y)] === 1; }
  /** Plain setRevealed is not used: the server sends numbers with each tile. */
  setRevealed() { /* see apply */ }
  /** Apply a tile the server revealed; n < 0 means it was a mine. */
  apply(x: number, y: number, n: number) {
    if (!this.inside(x, y)) return;
    const i = this.idx(x, y);
    if (this.shown[i]) return;
    this.shown[i] = 1;
    this.flags.delete(i);
    if (n < 0) { this.known.add(i); return; }
    this.counts[i] = n;
    this.safeLeft--;
    this.shownCount++;
  }
  /** Mark a hidden mine as known (for showing it after a loss). */
  showMine(x: number, y: number) { if (this.inside(x, y)) this.known.add(this.idx(x, y)); }
  countOf(x: number, y: number) { return this.inside(x, y) ? this.counts[this.idx(x, y)] : 0; }
  flag(x: number, y: number) { return this.inside(x, y) ? this.flags.get(this.idx(x, y)) : undefined; }
  setFlag(x: number, y: number, owner: string | undefined) {
    if (!this.inside(x, y)) return;
    const i = this.idx(x, y);
    if (owner === undefined) this.flags.delete(i); else this.flags.set(i, owner);
  }
  safeRemaining() { return this.safeLeft; }
  revealedCount() { return this.shownCount; }
  flagCount() { return this.flags.size; }
}

export const CHUNK = 32;

export interface InfiniteOptions { seed: number; density: number }

/** Endless field. Mines are a pure hash of (seed, x, y); reveal state lives in chunks. */
export class InfiniteField implements Field {
  readonly infinite = true;
  readonly seed: number;
  readonly density: number;
  readonly spawn = { x: 0, y: 0 };
  private readonly chunks = new Map<string, Uint8Array>();
  private readonly flags = new Map<string, string>();
  private shownCount = 0;

  constructor(o: InfiniteOptions) {
    this.seed = o.seed >>> 0;
    this.density = Math.min(0.4, Math.max(0.02, o.density));
  }
  inside(): boolean { return true; }
  mine(x: number, y: number): boolean {
    if (Math.max(Math.abs(x), Math.abs(y)) <= SPAWN_SAFE_RADIUS) return false;
    return hash3(this.seed, x, y) < this.density;
  }
  private chunk(x: number, y: number, create: boolean) {
    const cx = Math.floor(x / CHUNK), cy = Math.floor(y / CHUNK);
    const key = cx + ',' + cy;
    let c = this.chunks.get(key);
    if (!c && create) { c = new Uint8Array(CHUNK * CHUNK); this.chunks.set(key, c); }
    return c;
  }
  private local(x: number, y: number) {
    const lx = ((x % CHUNK) + CHUNK) % CHUNK, ly = ((y % CHUNK) + CHUNK) % CHUNK;
    return ly * CHUNK + lx;
  }
  revealed(x: number, y: number): boolean {
    const c = this.chunk(x, y, false);
    return !!c && c[this.local(x, y)] === 1;
  }
  setRevealed(x: number, y: number): void {
    const c = this.chunk(x, y, true)!;
    const i = this.local(x, y);
    if (c[i]) return;
    c[i] = 1;
    this.flags.delete(x + ',' + y);
    if (!this.mine(x, y)) this.shownCount++;
  }
  flag(x: number, y: number) { return this.flags.get(x + ',' + y); }
  setFlag(x: number, y: number, owner: string | undefined) {
    const k = x + ',' + y;
    if (owner === undefined) this.flags.delete(k); else this.flags.set(k, owner);
  }
  safeRemaining() { return Infinity; }
  revealedCount() { return this.shownCount; }
  chunkCount() { return this.chunks.size; }
}

export interface RevealResult {
  /** Tiles newly revealed: [x, y, count]. */
  cells: Array<[number, number, number]>;
  mine: boolean;
}

/** Cap for a single flood fill (protects the infinite field). */
export const FLOOD_CAP = 20000;

/** Reveal a tile the way stepping on it does. Flagged tiles are protected. */
export function reveal(f: Field, x: number, y: number): RevealResult {
  const out: RevealResult = { cells: [], mine: false };
  if (!f.inside(x, y) || f.revealed(x, y) || f.flag(x, y) !== undefined) return out;
  if (f.mine(x, y)) {
    f.setRevealed(x, y);
    out.mine = true;
    out.cells.push([x, y, -1]);
    return out;
  }
  const stack: Array<[number, number]> = [[x, y]];
  f.setRevealed(x, y);
  while (stack.length) {
    const [cx, cy] = stack.pop()!;
    const n = countAt(f, cx, cy);
    out.cells.push([cx, cy, n]);
    if (n !== 0 || out.cells.length >= FLOOD_CAP) continue;
    for (const [dx, dy] of NEIGHBORS) {
      const nx = cx + dx, ny = cy + dy;
      if (!f.inside(nx, ny) || f.revealed(nx, ny) || f.mine(nx, ny)) continue;
      // Flags on safe zero-neighbours are lifted by the flood, like classic Minesweeper.
      if (f.flag(nx, ny) !== undefined) f.setFlag(nx, ny, undefined);
      f.setRevealed(nx, ny);
      stack.push([nx, ny]);
    }
  }
  return out;
}
