import * as THREE from 'three';
import { GRAVITY, JUMP_V, WALK_SPEED } from '@bobbly/sim';
import { skinById } from '../render/palette';
import { makeFlag } from './flags';
import { SignFace, sunDecalTexture, textSprite } from './textures';

/** Lobby units are tiles. Local origin is the platform's north-west corner of the main floor; floor top is y = 0. */
export const LOBBY_W = 22;
export const LOBBY_D = 10.5;
export const LOBBY_EXT = { x0: 11, x1: 22, z0: -5, z1: 0 };
const R = 0.3;

export interface Pad { id: string; x: number; z: number; half: number }
/** A bench seat. Walking into its zone sits you down. */
export interface Seat { x: number; z: number; y: number; facing: number; cx: number; cz: number; hx: number; hz: number }

interface Box2 { x0: number; z0: number; x1: number; z1: number }

const WALK: Box2[] = [
  { x0: 0.25 + R, z0: 0.25 + R, x1: LOBBY_W - 0.25 - R, z1: LOBBY_D - 0.25 - R },
  { x0: LOBBY_EXT.x0 + 0.25 + R, z0: LOBBY_EXT.z0 + 0.25 + R, x1: LOBBY_EXT.x1 - 0.25 - R, z1: 0.8 },
];

export class Lobby {
  readonly group = new THREE.Group();
  readonly pads: Pad[] = [
    { id: 'start1', x: 5.8, z: 5.4, half: 2.2 },
    { id: 'start2', x: 16.2, z: 5.4, half: 2.2 },
  ];
  readonly seats: Record<string, Seat> = {
    bench1: { x: 11.1, z: 9.7, y: 0.45, facing: -Math.PI / 2, cx: 11.1, cz: 9.75, hx: 1.1, hz: 0.45 },
    bench2: { x: 21.25, z: -2.4, y: 0.45, facing: Math.PI, cx: 21.3, cz: -2.4, hx: 0.45, hz: 1.1 },
  };
  readonly signs: { info: SignFace; stats: SignFace; round: SignFace; tip: SignFace; next: SignFace };
  private solids: Box2[] = [];
  private infinity: THREE.Group;
  private padRings: THREE.Mesh[] = [];
  private labels: THREE.Sprite[] = [];

  constructor() {
    const g = this.group;
    const floor = '#d6cbcf', light = '#e3dbde', rail = '#e8e4e8', frame = '#a8a3ad';
    this.box(LOBBY_W, 0.7, LOBBY_D, floor, LOBBY_W / 2, -0.35, LOBBY_D / 2);
    this.box(11, 0.7, 5, floor, 16.5, -0.35, -2.5);
    this.box(LOBBY_W - 1, 0.5, LOBBY_D - 1, '#b9adb2', LOBBY_W / 2, -0.9, LOBBY_D / 2);
    this.box(2.4, 0.02, 9.6, light, 16.6, 0.01, -0.4);
    this.box(LOBBY_W - 1.2, 0.02, 1.0, light, LOBBY_W / 2, 0.01, 1.2);
    const decal = sunDecalTexture();
    for (const p of this.pads) {
      this.box(6.2, 0.02, 6.2, light, p.x, 0.012, p.z);
      const pad = new THREE.Mesh(new THREE.BoxGeometry(p.half * 2, 0.05, p.half * 2), [
        mat('#f1eef1'), mat('#f1eef1'), new THREE.MeshLambertMaterial({ map: decal }), mat('#f1eef1'), mat('#f1eef1'), mat('#f1eef1'),
      ]);
      pad.position.set(p.x, 0.025, p.z);
      pad.receiveShadow = true;
      g.add(pad);
      const ring = new THREE.Mesh(new THREE.RingGeometry(p.half * 1.02, p.half * 1.12, 4, 1, Math.PI / 4), new THREE.MeshBasicMaterial({ color: '#7ad0ff', transparent: true, opacity: 0, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.scale.setScalar(Math.SQRT2);
      ring.position.set(p.x, 0.06, p.z);
      g.add(ring);
      this.padRings.push(ring);
    }
    for (const p of this.pads) {
      const label = textSprite('START', '#ffffff', 0.55);
      label.position.set(p.x, 2.4, p.z);
      g.add(label);
      this.labels.push(label);
    }

    // Fence around the L-shaped edge.
    const poly: Array<[number, number]> = [[0, 0], [11, 0], [11, -5], [22, -5], [22, 10.5], [0, 10.5], [0, 0]];
    for (let i = 0; i < poly.length - 1; i++) {
      const [ax, az] = poly[i], [bx, bz] = poly[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      const horiz = az === bz;
      const inset = 0.12;
      for (const y of [0.45, 0.82]) this.box(horiz ? len : 0.1, 0.1, horiz ? 0.1 : len, rail, mx + (horiz ? 0 : (ax === 0 || ax === 11 ? inset : -inset)), y, mz + (horiz ? (az === LOBBY_D ? -inset : inset) : 0));
      const n = Math.max(1, Math.round(len / 3.6));
      for (let j = 0; j <= n; j++) {
        const t = j / n;
        const px = ax + (bx - ax) * t + (horiz ? 0 : (ax === 0 || ax === 11 ? inset : -inset));
        const pz = az + (bz - az) * t + (horiz ? (az === LOBBY_D ? -inset : inset) : 0);
        this.box(0.22, 1.0, 0.22, rail, px, 0.5, pz);
      }
    }

    // Boards.
    this.signs = {
      info: new SignFace(512, 410, '#c6c1ca', '#4a4652'),
      stats: new SignFace(512, 215, '#c6c1ca', '#4a4652'),
      round: new SignFace(512, 180, '#c6c1ca', '#4a4652'),
      tip: new SignFace(512, 330, '#c6c1ca', '#4a4652'),
      next: new SignFace(512, 270, '#3e6286', '#e6eefc'),
    };
    this.board(this.signs.info, 14.7, -4.55, 4.0, 3.2, 1.0, 0, frame);
    this.board(this.signs.stats, 19.0, -4.55, 4.0, 1.65, 2.55, 0, frame);
    this.board(this.signs.round, 19.0, -4.55, 4.0, 1.4, 1.0, 0, frame, false);
    this.solids.push({ x0: 12.4, z0: -5, x1: 21.6, z1: -4.2 });
    this.board(this.signs.tip, 0.62, 5.0, 3.8, 2.5, 1.0, Math.PI / 2, frame);
    this.solids.push({ x0: 0, z0: 2.9, x1: 1.0, z1: 7.1 });
    this.board(this.signs.next, 21.38, 3.7, 5.0, 2.6, 0.9, -Math.PI / 2, '#2e4a66');
    this.solids.push({ x0: 21.0, z0: 1.0, x1: 22, z1: 6.4 });

    // Benches.
    this.bench(11.1, 9.75, 0);
    this.bench(21.3, -2.4, Math.PI / 2);

    // Table with a few flag crates on it.
    this.box(1.7, 0.1, 1.1, '#56515c', 16.6, 0.8, 8.9);
    for (const [dx, dz] of [[-0.7, -0.45], [0.7, -0.45], [-0.7, 0.45], [0.7, 0.45]]) this.box(0.1, 0.8, 0.1, '#46424c', 16.6 + dx, 0.4, 8.9 + dz);
    ['#e3201c', '#4f9cf0', '#f5d63a', '#b07cf0'].forEach((c, i) => this.box(0.22, 0.22, 0.22, c, 16.1 + (i % 2) * 1.0, 0.96, 8.65 + Math.floor(i / 2) * 0.5));
    this.solids.push({ x0: 15.6, z0: 8.2, x1: 17.6, z1: 9.6 });

    this.plant(1.5, 8.9);
    this.plant(20.6, 8.9);
    this.solids.push({ x0: 0.9, z0: 8.3, x1: 2.1, z1: 9.5 }, { x0: 20.0, z0: 8.3, x1: 21.2, z1: 9.5 });

    for (const [x, z] of [[12.0, -1.0], [1.6, 1.3]]) {
      const f = makeFlag(skinById('classic'));
      f.scale.setScalar(2.2);
      f.position.set(x, 0, z);
      f.rotation.y = -0.4;
      g.add(f);
      this.solids.push({ x0: x - 0.3, z0: z - 0.3, x1: x + 0.3, z1: z + 0.3 });
    }

    this.infinity = new THREE.Group();
    const curve = new THREE.CatmullRomCurve3(Array.from({ length: 64 }, (_, i) => {
      const t = (i / 64) * Math.PI * 2, d = 1 + Math.sin(t) ** 2;
      return new THREE.Vector3(Math.cos(t) / d * 0.75, Math.sin(t) * Math.cos(t) / d * 0.75, 0);
    }), true);
    const tubeW = new THREE.Mesh(new THREE.TubeGeometry(curve, 128, 0.075, 10, true), new THREE.MeshLambertMaterial({ color: '#f4f4f6' }));
    const tubeB = new THREE.Mesh(new THREE.TubeGeometry(curve, 128, 0.095, 10, true), new THREE.MeshBasicMaterial({ color: '#2a2a30', side: THREE.BackSide }));
    tubeW.castShadow = true;
    this.infinity.add(tubeW, tubeB);
    this.infinity.position.set(10.2, 1.1, 1.8);
    g.add(this.infinity);
  }

  private box(w: number, h: number, d: number, color: string, x: number, y: number, z: number) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    this.group.add(m);
    return m;
  }

  private board(face: SignFace, x: number, z: number, w: number, h: number, bottom: number, rotY: number, frame: string, legs = true) {
    const b = new THREE.Group();
    const fr = new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, h + 0.2, 0.14), mat(frame));
    fr.position.y = bottom + h / 2;
    fr.castShadow = true;
    const facePlane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: face.texture }));
    facePlane.position.set(0, bottom + h / 2, 0.075);
    b.add(fr, facePlane);
    if (legs) for (const lx of [-w / 2 + 0.3, w / 2 - 0.3]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, bottom, 0.16), mat(frame));
      leg.position.set(lx, bottom / 2, -0.02);
      leg.castShadow = true;
      b.add(leg);
    }
    const base = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.12, 0.8), mat('#d0c6ca'));
    base.position.set(0, 0.06, 0.1);
    base.receiveShadow = true;
    if (legs) b.add(base);
    b.position.set(x, 0, z);
    b.rotation.y = rotY;
    this.group.add(b);
  }

  private bench(x: number, z: number, rotY: number) {
    const b = new THREE.Group();
    const add = (w: number, h: number, d: number, c: string, px: number, py: number, pz: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(c));
      m.position.set(px, py, pz);
      m.castShadow = m.receiveShadow = true;
      b.add(m);
    };
    add(2.3, 0.14, 0.75, '#2c5d94', 0, 0.38, 0);
    add(2.3, 0.6, 0.16, '#2c5d94', 0, 0.75, 0.32);
    for (const sx of [-1.18, 1.18]) add(0.18, 0.62, 0.85, '#7ea4c8', sx, 0.31, 0.02);
    b.position.set(x, 0, z);
    b.rotation.y = rotY;
    this.group.add(b);
  }

  private plant(x: number, z: number) {
    const p = new THREE.Group();
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.34, 0.6, 16), mat('#dcaab4'));
    pot.position.y = 0.3;
    const soil = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.04, 16), mat('#5a3a2a'));
    soil.position.y = 0.58;
    p.add(pot, soil);
    const trunk = mat('#6a3e22');
    const seg = (x0: number, y0: number, len: number, rz: number, rx: number) => {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.1, len, 0.1), trunk);
      s.position.set(x0, y0 + len / 2, 0);
      s.rotation.set(rx, 0, rz);
      p.add(s);
    };
    seg(0, 0.58, 0.55, 0, 0); seg(0.12, 1.0, 0.45, -0.6, 0); seg(-0.1, 1.0, 0.4, 0.7, 0.2);
    const leaf = new THREE.MeshLambertMaterial({ color: '#5cb04a', transparent: true, opacity: 0.78 });
    for (const [lx, ly, lz, s] of [[0.42, 1.35, 0, 0.42], [-0.36, 1.3, 0.1, 0.36], [0.05, 1.55, -0.1, 0.4], [0.3, 1.1, 0.25, 0.3], [-0.2, 1.6, 0.2, 0.3]]) {
      const l = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), leaf);
      l.position.set(lx, ly, lz);
      l.rotation.set(lx * 2, ly, lz * 3);
      p.add(l);
    }
    p.traverse(o => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    p.position.set(x, 0, z);
    this.group.add(p);
  }

  /** Keeps a body inside the fence and out of furniture. */
  resolve(x: number, z: number, px: number, pz: number): [number, number] {
    const inside = (ax: number, az: number) => WALK.some(b => ax >= b.x0 && ax <= b.x1 && az >= b.z0 && az <= b.z1);
    if (!inside(x, z)) {
      if (inside(x, pz)) z = pz;
      else if (inside(px, z)) x = px;
      else { x = px; z = pz; }
    }
    for (const s of this.solids) {
      const cx = Math.max(s.x0, Math.min(x, s.x1)), cz = Math.max(s.z0, Math.min(z, s.z1));
      const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz);
      if (d < R) {
        if (d > 1e-4) { x = cx + dx / d * R; z = cz + dz / d * R; }
        else { x = px; z = pz; }
      }
    }
    return [x, z];
  }

  padAt(x: number, z: number): Pad | null {
    return this.pads.find(p => Math.abs(x - p.x) < p.half && Math.abs(z - p.z) < p.half) ?? null;
  }

  seatAt(x: number, z: number): string | null {
    for (const [id, s] of Object.entries(this.seats)) if (Math.abs(x - s.cx) < s.hx && Math.abs(z - s.cz) < s.hz) return id;
    return null;
  }

  update(time: number, padProgress: Record<string, number>) {
    this.infinity.rotation.y = time * 0.8;
    this.infinity.position.y = 1.1 + Math.sin(time * 1.6) * 0.08;
    this.pads.forEach((p, i) => {
      const m = this.padRings[i].material as THREE.MeshBasicMaterial;
      const prog = padProgress[p.id] ?? 0;
      m.opacity = prog > 0 ? 0.4 + 0.5 * prog : 0.12 + 0.08 * Math.sin(time * 2 + i);
      this.labels[i].position.y = 2.4 + Math.sin(time * 1.4 + i) * 0.08;
    });
  }
}

const matCache = new Map<string, THREE.MeshLambertMaterial>();
function mat(color: string) {
  let m = matCache.get(color);
  if (!m) { m = new THREE.MeshLambertMaterial({ color }); matCache.set(color, m); }
  return m;
}

/** A simple walking body for the lobby (same speed and jump as on the board). */
export class LobbyBody {
  x = 5.8; z = 5.4; y = 0;
  vx = 0; vz = 0; vy = 0;
  facing = -Math.PI / 2;
  seat: string | null = null;
  /** The seat you just got up from; you won't sit on it again until you step off it. */
  private leftSeat: string | null = null;

  place(x: number, z: number) { this.x = x; this.z = z; this.y = 0; this.vx = this.vz = this.vy = 0; this.seat = null; this.leftSeat = null; }

  step(lobby: Lobby, mx: number, my: number, jump: boolean, dt: number) {
    if (this.seat) {
      const s = lobby.seats[this.seat];
      this.x = s.x; this.z = s.z; this.y = s.y; this.facing = s.facing;
      // Like a Roblox seat: only jumping gets you up.
      if (jump) { this.leftSeat = this.seat; this.seat = null; this.vy = JUMP_V; }
      else return;
    }
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    const k = Math.min(1, dt * 9);
    this.vx += (mx * WALK_SPEED - this.vx) * k;
    this.vz += (my * WALK_SPEED - this.vz) * k;
    if (len > 0.05) this.facing = Math.atan2(my, mx);
    const px = this.x, pz = this.z;
    [this.x, this.z] = lobby.resolve(this.x + this.vx * dt, this.z + this.vz * dt, px, pz);
    if (this.y > 0 || this.vy > 0) {
      this.vy -= GRAVITY * dt;
      this.y += this.vy * dt;
      if (this.y <= 0) { this.y = 0; this.vy = 0; }
    } else if (jump) this.vy = JUMP_V;
    const here = lobby.seatAt(this.x, this.z);
    if (here !== this.leftSeat) this.leftSeat = null;
    if (here && here !== this.leftSeat && this.y < 0.6 && this.vy <= 0) { this.seat = here; this.vx = this.vz = this.vy = 0; }
  }

  get speed() { return Math.hypot(this.vx, this.vz); }
}
