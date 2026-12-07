import { describe, expect, it } from 'vitest';
import {
  FiniteField, InfiniteField, reveal, countAt, Game, boardForPlayers, getChallenge,
  numberVisible, FADE_AFTER, isGhost, type BloomState, type WatcherState, type PlayerInput,
  NO_INPUT, SPAWN_SAFE_RADIUS, CHUNK, touchedTiles,
} from '../src';

const still = () => NO_INPUT;

function walkTo(g: Game, id: string, tx: number, ty: number, maxT = 20) {
  const p = g.players.get(id)!;
  const step = 1 / 60;
  for (let t = 0; t < maxT && p.alive; t += step) {
    const dx = tx + 0.5 - p.x, dy = ty + 0.5 - p.y;
    if (Math.hypot(dx, dy) < 0.08) break;
    const d = Math.hypot(dx, dy);
    const k = Math.min(1, d * 2);
    const input: PlayerInput = { mx: (dx / d) * k, my: (dy / d) * k, jump: false };
    g.tick(step, () => input);
  }
}

describe('finite field', () => {
  it('places exactly the requested mines and none near the spawn', () => {
    for (let seed = 1; seed < 60; seed++) {
      const f = new FiniteField({ width: 16, height: 16, mines: 40, seed });
      let n = 0;
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (f.mine(x, y)) n++;
      expect(n).toBe(40);
      for (let dy = -SPAWN_SAFE_RADIUS; dy <= SPAWN_SAFE_RADIUS; dy++)
        for (let dx = -SPAWN_SAFE_RADIUS; dx <= SPAWN_SAFE_RADIUS; dx++)
          expect(f.mine(f.spawn.x + dx, f.spawn.y + dy)).toBe(false);
    }
  });

  it('is deterministic for a seed', () => {
    const a = new FiniteField({ width: 20, height: 20, mines: 64, seed: 7 });
    const b = new FiniteField({ width: 20, height: 20, mines: 64, seed: 7 });
    for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) expect(a.mine(x, y)).toBe(b.mine(x, y));
  });

  it('flood fills zeros and stops at numbers', () => {
    const f = new FiniteField({ width: 16, height: 16, mines: 40, seed: 3 });
    const r = reveal(f, f.spawn.x, f.spawn.y);
    expect(r.mine).toBe(false);
    expect(r.cells.length).toBeGreaterThanOrEqual(1);
    for (const [x, y, n] of r.cells) {
      expect(f.mine(x, y)).toBe(false);
      expect(n).toBe(countAt(f, x, y));
      if (n === 0) {
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++)
          if (f.inside(x + dx, y + dy)) expect(f.revealed(x + dx, y + dy)).toBe(true);
      }
    }
  });

  it('spawn tile is always a zero (guaranteed opening)', () => {
    for (let seed = 1; seed < 40; seed++) {
      const f = new FiniteField({ width: 16, height: 16, mines: 40, seed });
      expect(countAt(f, f.spawn.x, f.spawn.y)).toBe(0);
    }
  });

  it('flags protect a tile from being revealed', () => {
    const f = new FiniteField({ width: 10, height: 10, mines: 10, seed: 9 });
    f.setFlag(0, 0, 'a');
    expect(reveal(f, 0, 0).cells.length).toBe(0);
    expect(f.revealed(0, 0)).toBe(false);
  });
});

describe('infinite field', () => {
  it('is consistent across chunk edges and seeds', () => {
    const a = new InfiniteField({ seed: 42, density: 0.16 });
    const b = new InfiniteField({ seed: 42, density: 0.16 });
    for (let y = -CHUNK - 3; y < CHUNK + 3; y++) for (let x = -CHUNK - 3; x < CHUNK + 3; x++)
      expect(a.mine(x, y)).toBe(b.mine(x, y));
    const c = new InfiniteField({ seed: 43, density: 0.16 });
    let diff = 0;
    for (let x = 5; x < 200; x++) if (a.mine(x, 7) !== c.mine(x, 7)) diff++;
    expect(diff).toBeGreaterThan(0);
  });

  it('density is roughly right and spawn is safe', () => {
    const f = new InfiniteField({ seed: 1, density: 0.16 });
    let n = 0, total = 0;
    for (let y = 10; y < 110; y++) for (let x = 10; x < 110; x++) { total++; if (f.mine(x, y)) n++; }
    expect(n / total).toBeGreaterThan(0.13);
    expect(n / total).toBeLessThan(0.19);
    expect(f.mine(0, 0)).toBe(false);
    expect(countAt(f, 0, 0)).toBe(0);
  });

  it('floods across negative coordinates and chunk borders', () => {
    const f = new InfiniteField({ seed: 5, density: 0.16 });
    const r = reveal(f, 0, 0);
    expect(r.mine).toBe(false);
    for (const [x, y] of r.cells) expect(f.revealed(x, y)).toBe(true);
    expect(f.revealedCount()).toBe(r.cells.length);
  });
});

describe('game', () => {
  it('board size scales with players', () => {
    expect(boardForPlayers(1)).toEqual({ width: 16, height: 16, mines: 40 });
    expect(boardForPlayers(3).width).toBe(20);
    expect(boardForPlayers(5).width).toBe(24);
    expect(boardForPlayers(1, true).mines).toBe(Math.round(256 * 0.21));
  });

  it('counts down, then lets players move', () => {
    const g = new Game({ mode: 'classic', seed: 1, countdown: 1 });
    const p = g.addPlayer('a', 'A', '#f00');
    const x0 = p.x;
    g.tick(0.5, () => ({ mx: 1, my: 0, jump: false }));
    expect(p.x).toBe(x0);
    for (let i = 0; i < 60; i++) g.tick(1 / 60, () => ({ mx: 1, my: 0, jump: false }));
    expect(g.phase).toBe('playing');
    expect(p.x).toBeGreaterThan(x0);
  });

  it('barely touching a tile steps on it', () => {
    expect(touchedTiles({ x: 5.5, y: 5.5 })).toEqual([[5, 5]]);
    const edge = touchedTiles({ x: 5.75, y: 5.5 });
    expect(edge[0]).toEqual([5, 5]);
    expect(edge).toContainEqual([6, 5]);
    expect(touchedTiles({ x: 5.8, y: 5.2 })).toEqual(expect.arrayContaining([[5, 5], [6, 5], [5, 4], [6, 4]]));
  });

  it('drop-in rounds start closed and open the safe patch on landing', () => {
    const g = new Game({ mode: 'classic', seed: 5, width: 26, height: 26, mines: 100, countdown: 0, dropIn: 10, randomSpawn: true });
    const p = g.addPlayer('a', 'A', '#f00');
    expect(g.field.revealedCount()).toBe(0);
    expect(p.z).toBe(10);
    const s = g.field.spawn;
    expect(countAt(g.field, s.x, s.y)).toBe(0);
    g.tick(0.5, still);
    expect(g.time).toBe(0);
    for (let i = 0; i < 120; i++) g.tick(1 / 60, still);
    expect(p.z).toBe(0);
    expect(g.field.revealed(s.x, s.y)).toBe(true);
    expect(g.field.revealedCount()).toBeGreaterThan(8);
    expect(g.time).toBeGreaterThan(0);
  });

  it('stepping on a mine kills; the round is lost when all are dead', () => {
    const g = new Game({ mode: 'classic', seed: 11, countdown: 0 });
    g.addPlayer('a', 'A', '#f00');
    g.tick(0.01, still);
    const f = g.field as FiniteField;
    let mx = -1, my = -1;
    for (let y = 0; y < f.height && mx < 0; y++) for (let x = 0; x < f.width; x++) if (f.mine(x, y)) { mx = x; my = y; break; }
    const p = g.players.get('a')!;
    p.x = mx + 0.5; p.y = my + 0.5;
    g.tick(1 / 60, still);
    expect(p.alive).toBe(false);
    expect(g.phase).toBe('lost');
  });

  it('a player who reveals every safe tile wins and is MVP', () => {
    const g = new Game({ mode: 'classic', seed: 21, width: 8, height: 8, mines: 6, countdown: 0 });
    g.addPlayer('a', 'A', '#f00');
    g.tick(0.01, still);
    const f = g.field as FiniteField;
    const p = g.players.get('a')!;
    for (let y = 0; y < 8 && g.phase === 'playing'; y++) for (let x = 0; x < 8 && g.phase === 'playing'; x++) {
      if (f.mine(x, y) || f.revealed(x, y)) continue;
      p.x = x + 0.5; p.y = y + 0.5; p.z = 0;
      g.tick(1 / 60, still);
    }
    expect(g.phase).toBe('won');
    expect(g.winners).toEqual(['a']);
    expect(g.mvp).toBe('a');
  });

  it('walking off the edge drops you back at spawn with damage', () => {
    const g = new Game({ mode: 'classic', seed: 2, width: 12, height: 12, mines: 20, countdown: 0 });
    const p = g.addPlayer('a', 'A', '#f00');
    g.tick(0.01, still);
    p.x = -0.6; p.y = 4.5;
    for (let i = 0; i < 200; i++) g.tick(1 / 60, still);
    expect(p.alive).toBe(true);
    expect(p.hp).toBeLessThan(100);
    expect(Math.floor(p.x)).toBe(g.field.spawn.x);
  });

  it('flag reach is enforced and toggles', () => {
    const g = new Game({ mode: 'classic', seed: 4, width: 24, height: 24, mines: 60, countdown: 0 });
    const p = g.addPlayer('a', 'A', '#f00');
    g.tick(0.01, still);
    const f = g.field;
    expect(g.toggleFlag('a', 0, 0)).toBe(false); // too far
    let tx = -1, ty = -1;
    for (let r = 1; r < 6 && tx < 0; r++) for (let dx = -r; dx <= r; dx++) {
      const x = Math.floor(p.x) + dx, y = Math.floor(p.y) + r;
      if (f.inside(x, y) && !f.revealed(x, y)) { tx = x; ty = y; break; }
    }
    expect(g.toggleFlag('a', tx, ty)).toBe(true);
    expect(f.flag(tx, ty)).toBe('a');
    expect(g.toggleFlag('a', tx, ty)).toBe(true);
    expect(f.flag(tx, ty)).toBeUndefined();
  });

  it('a seeded scripted walk path can clear a small board', () => {
    const g = new Game({ mode: 'classic', seed: 99, width: 7, height: 7, mines: 3, countdown: 0 });
    g.addPlayer('a', 'A', '#f00');
    g.tick(0.01, still);
    const f = g.field as FiniteField;
    for (let guard = 0; guard < 60 && g.phase === 'playing'; guard++) {
      let target: [number, number] | null = null;
      for (let y = 0; y < 7 && !target; y++) for (let x = 0; x < 7; x++)
        if (!f.mine(x, y) && !f.revealed(x, y)) { target = [x, y]; break; }
      if (!target) break;
      // Flag mines on the way so the path is safe.
      for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++)
        if (f.mine(x, y) && f.flag(x, y) === undefined) f.setFlag(x, y, 'a');
      walkTo(g, 'a', target[0], target[1]);
    }
    expect(g.phase).toBe('won');
  });
});

describe('challenges', () => {
  it('fade hides numbers after 37.5 s', () => {
    const g = new Game({ mode: 'classic', seed: 1, countdown: 0, challenges: ['fade'] });
    g.addPlayer('a', 'A', '#f00');
    g.tick(0.01, still);
    const s = g.field.spawn;
    expect(numberVisible(g, s.x, s.y)).toBe(true);
    for (let t = 0; t < FADE_AFTER + 1; t += 0.5) g.tick(0.5, still);
    expect(numberVisible(g, s.x, s.y)).toBe(false);
  });

  it('watcher kills on the called number only after the grace period', () => {
    const g = new Game({ mode: 'classic', seed: 8, countdown: 0, challenges: ['watcher'] });
    const p = g.addPlayer('a', 'A', '#f00');
    g.tick(0.01, still);
    const w = getChallenge<WatcherState>(g, 'watcher')!;
    // Find a revealed numbered tile.
    let tx = -1, ty = -1, n = 0;
    const f = g.field as FiniteField;
    for (let y = 0; y < f.height && tx < 0; y++) for (let x = 0; x < f.width; x++)
      if (f.revealed(x, y) && !f.mine(x, y) && countAt(f, x, y) > 0) { tx = x; ty = y; n = countAt(f, x, y); break; }
    expect(tx).toBeGreaterThanOrEqual(0);
    w.number = n; w.armedAt = 0; w.next = 99;
    p.x = tx + 0.5; p.y = ty + 0.5;
    g.tick(1 / 60, still);
    expect(p.alive).toBe(true); // grace: revealed at time ~0, now < 1 s
    for (let i = 0; i < 70; i++) { p.x = tx + 0.5; p.y = ty + 0.5; g.tick(1 / 60, still); }
    expect(p.alive).toBe(false);
  });

  it('bloom loses the round when it reaches the edge', () => {
    const g = new Game({ mode: 'classic', seed: 3, countdown: 0, challenges: ['bloom'] });
    g.addPlayer('a', 'A', '#f00');
    g.tick(0.01, still);
    const b = getChallenge<BloomState>(g, 'bloom')!;
    expect(b.cells.size).toBe(1);
    for (let i = 0; i < 2000 && g.phase === 'playing'; i++) g.tick(0.25, still);
    expect(b.edge || b.trapped).toBe(true);
    if (b.edge) { expect(g.phase).toBe('lost'); expect(g.loseReason).toBe('bloom'); }
  });

  it('ghostfloor tiles have no floor and cannot be revealed', () => {
    const g = new Game({ mode: 'classic', seed: 3, countdown: 0, challenges: ['ghostfloor'] });
    g.addPlayer('a', 'A', '#f00');
    g.tick(0.01, still);
    let found = false;
    for (let y = 0; y < 16 && !found; y++) for (let x = 0; x < 16; x++) if (isGhost(g, x, y)) {
      expect(g.ground(x, y)).toBe(false);
      expect(g.canReveal(x, y)).toBe(false);
      found = true; break;
    }
    expect(found).toBe(true);
  });

  it('barrage disables jumping', () => {
    const g = new Game({ mode: 'classic', seed: 3, countdown: 0, challenges: ['barrage'] });
    const p = g.addPlayer('a', 'A', '#f00');
    g.tick(0.01, still);
    g.tick(1 / 60, () => ({ mx: 0, my: 0, jump: true }));
    expect(p.z).toBe(0);
  });
});
