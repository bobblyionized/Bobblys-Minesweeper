import { describe, expect, it } from 'vitest';
import { KICK_BAN_MS, MAX_PLAYERS, RoomCore, VOTE_TIME, type ServerMsg } from '../src/room';

function setup() {
  let t = 0;
  const inbox = new Map<string, ServerMsg[]>();
  const kicked: string[] = [];
  const room = new RoomCore('test', (to, msg, except) => {
    for (const id of to ? [to] : [...room.members.keys()]) {
      if (id === except) continue;
      if (!inbox.has(id)) inbox.set(id, []);
      inbox.get(id)!.push(msg);
    }
  }, () => t, () => 0.42, cid => kicked.push(cid));
  const advance = (ms: number) => { t += ms; room.tick(); };
  const last = <K extends ServerMsg['t']>(id: string, type: K) =>
    [...(inbox.get(id) ?? [])].reverse().find(m => m.t === type) as Extract<ServerMsg, { t: K }> | undefined;
  return { room, inbox, advance, last, kicked };
}

function joinAll(s: ReturnType<typeof setup>, ids: string[]) {
  for (const id of ids) {
    s.room.join(id);
    s.room.message(id, { t: 'hello', name: id, color: '#123456', flag: 'classic', wins: 3 });
  }
}

function startRound(s: ReturnType<typeof setup>, id: string) {
  s.room.message(id, { t: 'pad', on: true });
  for (let i = 0; i < 16; i++) s.advance(250);
  return s.last(id, 'round')!.snap;
}

describe('room', () => {
  it('welcomes, announces joins and cleans names', () => {
    const s = setup();
    s.room.join('a');
    expect(s.last('a', 'welcome')!.id).toBe('a');
    s.room.message('a', { t: 'hello', name: '  <Bob>\u0007 ', color: 'red', flag: '../x', wins: -5 });
    const j = s.last('a', 'join')!.p;
    expect(j.name).toBe('<Bob>');
    expect(j.color).toBe('#ef5a6f');
    expect(j.flag).toBe('classic');
    expect(j.wins).toBe(0);
  });

  it('turns players away when full', () => {
    const s = setup();
    joinAll(s, Array.from({ length: MAX_PLAYERS }, (_, i) => 'p' + i));
    expect(s.room.join('late')).toBe(false);
    expect(s.last('late', 'full')).toBeTruthy();
  });

  it('starts a round after holding a pad, always on the same board', () => {
    const s = setup();
    joinAll(s, ['a', 'b']);
    s.room.message('a', { t: 'pad', on: true });
    s.advance(1000);
    expect(s.last('b', 'starting')!.left).toBe(2);
    s.room.message('a', { t: 'pad', on: false });
    s.advance(250);
    expect(s.last('b', 'starting')!.left).toBe(null);
    const snap = startRound(s, 'a');
    expect(snap.w).toBe(26);
    expect(snap.mines).toBe(100);
    expect(snap.players.sort()).toEqual(['a', 'b']);
    expect(snap.cells.length).toBe(0);
  });

  it('reveals only tiles near the player and hides mines from snapshots', () => {
    const s = setup();
    joinAll(s, ['a']);
    const snap = startRound(s, 'a');
    const { x, y } = snap.spawn;
    s.room.message('a', { t: 'pos', x: x + 10.5, y: y + 0.5, z: 0, f: 0, w: 'board' });
    s.room.message('a', { t: 'step', cells: [[x, y]] });
    expect(s.last('a', 'reveal')).toBeUndefined();
    s.room.message('a', { t: 'pos', x: x + 0.5, y: y + 0.5, z: 0, f: 0, w: 'board' });
    s.room.message('a', { t: 'step', cells: [[x, y]] });
    const r = s.last('a', 'reveal')!;
    expect(r.cells.length).toBeGreaterThan(8);
    expect(r.cells.every(c => c[2] >= 0)).toBe(true);
  });

  it('a mine kills the player and the end lists the other mines left to right', () => {
    const s = setup();
    joinAll(s, ['a']);
    startRound(s, 'a');
    const f = s.room.round!.field;
    let mx = -1, my = -1;
    for (let x = 0; x < f.width && mx < 0; x++) for (let y = 0; y < f.height; y++) if (f.mine(x, y)) { mx = x; my = y; break; }
    f.setFlag(f.width - 1, f.height - 1, f.mine(f.width - 1, f.height - 1) ? 'a' : undefined);
    s.room.message('a', { t: 'pos', x: mx + 0.5, y: my + 0.5, z: 0, f: 0, w: 'board' });
    s.room.message('a', { t: 'step', cells: [[mx, my]] });
    expect(s.last('a', 'boom')).toMatchObject({ x: mx, y: my, by: 'a' });
    const end = s.last('a', 'end')!;
    expect(end.won).toBe(false);
    expect(end.mines.length).toBeGreaterThan(50);
    expect(end.mines.some(([x, y]) => x === mx && y === my)).toBe(false);
    const sorted = [...end.mines].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    expect(end.mines).toEqual(sorted);
    expect(s.room.phase).toBe('lobby');
  });

  it('clearing every safe tile wins for whoever is alive', () => {
    const s = setup();
    joinAll(s, ['a', 'b']);
    startRound(s, 'a');
    const f = s.room.round!.field;
    for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) {
      if (f.mine(x, y) || f.revealed(x, y)) continue;
      s.room.message('a', { t: 'pos', x: x + 0.5, y: y + 0.5, z: 0, f: 0, w: 'board' });
      s.room.message('a', { t: 'step', cells: [[x, y]] });
    }
    const end = s.last('b', 'end')!;
    expect(end.won).toBe(true);
    expect(end.mvp).toBe('a');
    expect(end.alive.sort()).toEqual(['a', 'b']);
  });

  it('a round ends when the last living player leaves', () => {
    const s = setup();
    joinAll(s, ['a', 'b']);
    startRound(s, 'a');
    s.room.message('a', { t: 'quit' });
    expect(s.room.phase).toBe('round');
    s.room.leave('b');
    expect(s.last('a', 'end')!.won).toBe(false);
  });

  it('allows six players', () => {
    expect(MAX_PLAYERS).toBe(6);
  });

  it('one mine takes the whole team down', () => {
    const s = setup();
    joinAll(s, ['a', 'b', 'c']);
    startRound(s, 'a');
    const f = s.room.round!.field;
    let mx = -1, my = -1;
    for (let x = 0; x < f.width && mx < 0; x++) for (let y = 0; y < f.height; y++) if (f.mine(x, y)) { mx = x; my = y; break; }
    s.room.message('b', { t: 'pos', x: mx + 0.5, y: my + 0.5, z: 0, f: 0, w: 'board' });
    s.room.message('b', { t: 'step', cells: [[mx, my]] });
    const end = s.last('c', 'end')!;
    expect(end.won).toBe(false);
    expect(end.alive).toEqual([]);
    expect(s.room.phase).toBe('lobby');
  });

  it('falling to death also ends the round for everyone, but quitting does not', () => {
    const s = setup();
    joinAll(s, ['a', 'b', 'c']);
    startRound(s, 'a');
    s.room.message('a', { t: 'quit' });
    expect(s.room.phase).toBe('round');
    s.room.message('b', { t: 'died' });
    expect(s.last('c', 'end')!.alive).toEqual([]);
  });

  it('votekick needs three players and a majority of the others', () => {
    const s = setup();
    joinAll(s, ['a', 'b']);
    s.room.message('a', { t: 'votekick', target: 'b' });
    expect(s.last('b', 'vote')).toBeUndefined();
    joinAll(s, ['c', 'd']);
    s.room.message('a', { t: 'votekick', target: 'd' });
    const v = s.last('c', 'vote')!;
    expect(v.need).toBe(2);
    expect(v.yes).toBe(1);
    s.room.message('d', { t: 'ballot', yes: false });
    s.room.message('b', { t: 'ballot', yes: true });
    expect(s.last('a', 'voteend')).toMatchObject({ target: 'd', passed: true });
    expect(s.last('d', 'kicked')).toBeTruthy();
    expect(s.kicked).toContain('d');
    expect(s.room.members.has('d')).toBe(false);
  });

  it('a failed or timed out vote keeps the player', () => {
    const s = setup();
    joinAll(s, ['a', 'b', 'c', 'd']);
    s.room.message('a', { t: 'votekick', target: 'd' });
    s.room.message('b', { t: 'ballot', yes: false });
    s.room.message('c', { t: 'ballot', yes: false });
    expect(s.last('a', 'voteend')).toMatchObject({ passed: false });
    s.room.message('a', { t: 'votekick', target: 'd' });
    s.advance(VOTE_TIME * 1000 + 10);
    expect(s.last('a', 'voteend')).toMatchObject({ passed: false });
    expect(s.room.members.has('d')).toBe(true);
  });

  it('a kicked device cannot come back for ten minutes', () => {
    const s = setup();
    for (const id of ['a', 'b', 'c']) {
      s.room.join(id);
      s.room.message(id, { t: 'hello', name: id, color: '#123456', flag: 'classic', wins: 0, did: 'device-' + id + '-0000' });
    }
    s.room.message('a', { t: 'votekick', target: 'c' });
    s.room.message('b', { t: 'ballot', yes: true });
    expect(s.room.members.has('c')).toBe(false);
    s.room.join('c2');
    s.room.message('c2', { t: 'hello', name: 'c', color: '#123456', flag: 'classic', wins: 0, did: 'device-c-0000' });
    expect(s.last('c2', 'kicked')).toBeTruthy();
    expect(s.room.members.has('c2')).toBe(false);
    s.advance(KICK_BAN_MS + 1000);
    s.room.join('c3');
    s.room.message('c3', { t: 'hello', name: 'c', color: '#123456', flag: 'classic', wins: 0, did: 'device-c-0000' });
    expect(s.room.members.get('c3')?.hello).toBe(true);
  });
});