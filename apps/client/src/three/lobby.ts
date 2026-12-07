import * as THREE from 'three';
import { GRAVITY, JUMP_V, WALK_SPEED } from '@bobbly/sim';
import { skinById } from '../render/palette';
import { makeFlag } from './flags';
import { dirtTex, grassTex, leafTex, plankTex, SignFace, stoneTex, sunDecalTexture, textSprite, waterTex } from './textures';

/**
 * The sky lobby: a floating island with levels. Units are tiles; y is height.
 *   Plaza    x 0..24,  z 0..16, y 0      START pads and the centre of everything
 *   Terrace  x 4..20,  z -6..0, y 1.2    info boards, up a staircase from the plaza
 *   Garden   x 0..24,  z 16..24, y -0.9  fountain, trees and benches, down a staircase
 *   Practice x 27..37, z 3..13, y 0      the 8x8 practice board, across a bridge
 *   Lookout  x 26..32, z 18..24, y -0.9  a small viewpoint off the garden
 */
export const LOBBY_CZ = 8;
export const PRACTICE = { x: 28, z: 4, size: 8 };
export const LOBBY_SPAWN = { x: 12, z: 10 };
const R = 0.3;
const STEP_UP = 0.45;

export interface Pad { id: string; x: number; z: number; half: number }
/** A bench seat. Walking into its zone sits you down. */
export interface Seat { x: number; z: number; y: number; facing: number; cx: number; cz: number; hx: number; hz: number }

/** Walkable ground. Ramps rise from h0 at the low edge to h1 at the high edge along an axis. */
interface Region { x0: number; z0: number; x1: number; z1: number; h: number; ramp?: { axis: 'x' | 'z'; from: number; to: number; h0: number; h1: number } }
interface Box2 { x0: number; z0: number; x1: number; z1: number }

const REGIONS: Region[] = [
  { x0: 0, z0: 0, x1: 24, z1: 16, h: 0 },
  { x0: 4, z0: -6, x1: 20, z1: 0, h: 1.2 },
  { x0: 10, z0: 0, x1: 14, z1: 2.4, h: 0, ramp: { axis: 'z', from: 2.4, to: 0, h0: 0, h1: 1.2 } },
  { x0: 0, z0: 16, x1: 24, z1: 24, h: -0.9 },
  { x0: 10, z0: 15.6, x1: 14, z1: 18, h: 0, ramp: { axis: 'z', from: 15.6, to: 18, h0: 0, h1: -0.9 } },
  { x0: 24, z0: 7, x1: 27, z1: 9, h: 0 },
  { x0: 27, z0: 3, x1: 37, z1: 13, h: 0 },
  { x0: 24, z0: 20, x1: 26, z1: 22, h: -0.9 },
  { x0: 26, z0: 18, x1: 32, z1: 24, h: -0.9 },
];

export class Lobby {
  readonly group = new THREE.Group();
  readonly pads: Pad[] = [
    { id: 'start1', x: 6.5, z: 8, half: 2.2 },
    { id: 'start2', x: 17.5, z: 8, half: 2.2 },
  ];
  readonly seats: Record<string, Seat> = {
    bench1: { x: 8.2, z: 21, y: -0.9 + 0.45, facing: 0, cx: 8.2, cz: 21, hx: 0.45, hz: 1.1 },
    bench2: { x: 15.8, z: 21, y: -0.9 + 0.45, facing: Math.PI, cx: 15.8, cz: 21, hx: 0.45, hz: 1.1 },
    bench3: { x: 29, z: 23.3, y: -0.9 + 0.45, facing: -Math.PI / 2, cx: 29, cz: 23.4, hx: 1.1, hz: 0.45 },
  };
  readonly signs: { info: SignFace; stats: SignFace; round: SignFace; tip: SignFace; next: SignFace; log: SignFace };
  /** Extra ground supplied by the game, used for the practice board's tiles. */
  floorHook: ((x: number, z: number) => number | null) | null = null;
  private solids: Box2[] = [];
  private infinity = new THREE.Group();
  private padRings: THREE.Mesh[] = [];
  private labels: THREE.Sprite[] = [];
  private water: THREE.Texture = waterTex().clone();

  constructor() {
    const g = this.group;
    // Floors and the dirt underside of each level.
    this.slab(0, 0, 24, 16, 0, 'stone');
    this.slab(4, -6, 20, 0, 1.2, 'stone');
    this.slab(0, 16, 24, 24, -0.9, 'grass');
    this.slab(27, 3, 37, 13, 0, 'grass');
    this.slab(26, 18, 32, 24, -0.9, 'grass');
    this.underside(0, -6, 24, 24, -0.9, 3.2);
    this.underside(27, 3, 37, 13, 0, 2.2);
    this.underside(26, 18, 32, 24, -0.9, 1.6);
    // Paths on the plaza.
    this.box(24, 0.02, 1.4, '#e8e0e3', 12, 0.01, 8);
    this.box(1.4, 0.02, 16, '#e8e0e3', 12, 0.01, 8);
    // Stairs up to the terrace and down to the garden, drawn as steps (walked as ramps).
    for (let i = 0; i < 4; i++) this.texBox(4, 0.3 * (i + 1), 0.6, 'stone', 12, 0.15 * (i + 1), 2.4 - 0.3 - i * 0.6);
    for (let i = 0; i < 4; i++) this.texBox(4, 0.9 - 0.225 * i, 0.6, 'stone', 12, -0.9 + (0.9 - 0.225 * i) / 2, 15.6 + 0.3 + i * 0.6);
    // Bridges.
    this.texBox(3, 0.25, 2, 'plank', 25.5, -0.125, 8);
    this.texBox(2, 0.25, 2, 'plank', 25, -1.025, 21);

    // START pads.
    const decal = sunDecalTexture();
    for (const p of this.pads) {
      this.box(6.2, 0.02, 6.2, '#ece4e7', p.x, 0.012, p.z);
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
      const label = textSprite('START', '#ffffff', 0.55);
      label.position.set(p.x, 2.4, p.z);
      g.add(label);
      this.labels.push(label);
    }
    const practiceLabel = textSprite('PRACTICE', '#ffe36b', 0.5);
    practiceLabel.position.set(PRACTICE.x + 4, 2.2, PRACTICE.z - 0.4);
    g.add(practiceLabel);

    // Railings, with gaps for stairs and bridges.
    const rail = (ax: number, az: number, bx: number, bz: number, y: number) => this.rail(ax, az, bx, bz, y);
    rail(0, 0, 4, 0, 0); rail(20, 0, 24, 0, 0); rail(0, 0, 0, 16, 0); rail(24, 0, 24, 7, 0); rail(24, 9, 24, 16, 0);
    rail(4, -6, 20, -6, 1.2); rail(4, -6, 4, 0, 1.2); rail(20, -6, 20, 0, 1.2); rail(4, 0, 10, 0, 1.2); rail(14, 0, 20, 0, 1.2);
    rail(0, 16, 10, 16, 0); rail(14, 16, 24, 16, 0);
    rail(0, 16, 0, 24, -0.9); rail(0, 24, 24, 24, -0.9); rail(24, 16, 24, 20, -0.9); rail(24, 22, 24, 24, -0.9);
    rail(24, 7, 27, 7, 0); rail(24, 9, 27, 9, 0);
    rail(27, 3, 37, 3, 0); rail(37, 3, 37, 13, 0); rail(27, 13, 37, 13, 0); rail(27, 3, 27, 7, 0); rail(27, 9, 27, 13, 0);
    rail(24, 20, 26, 20, -0.9); rail(24, 22, 26, 22, -0.9);
    rail(26, 18, 32, 18, -0.9); rail(32, 18, 32, 24, -0.9); rail(26, 24, 32, 24, -0.9); rail(26, 18, 26, 20, -0.9); rail(26, 22, 26, 24, -0.9);

    // Boards on the terrace, plus the tip board and your records on the plaza.
    this.signs = {
      info: new SignFace(512, 410, '#c6c1ca', '#4a4652'),
      stats: new SignFace(512, 215, '#c6c1ca', '#4a4652'),
      round: new SignFace(512, 180, '#c6c1ca', '#4a4652'),
      tip: new SignFace(512, 330, '#c6c1ca', '#4a4652'),
      next: new SignFace(512, 270, '#3e6286', '#e6eefc'),
      log: new SignFace(512, 470, '#2f3a48', '#e6eefc'),
    };
    const frame = '#8a7a6a';
    this.board(this.signs.info, 7.5, -5.4, 4.0, 3.2, 1.0, 0, frame, 1.2);
    this.board(this.signs.stats, 12, -5.4, 4.0, 1.65, 2.55, 0, frame, 1.2);
    this.board(this.signs.round, 12, -5.4, 4.0, 1.4, 1.0, 0, frame, 1.2, false);
    this.board(this.signs.log, 16.5, -5.4, 4.0, 3.6, 0.8, 0, '#2a3340', 1.2);
    this.solids.push({ x0: 5.2, z0: -6, x1: 18.8, z1: -5 });
    this.board(this.signs.tip, 0.62, 8, 3.8, 2.5, 1.0, Math.PI / 2, frame, 0);
    this.solids.push({ x0: 0, z0: 5.9, x1: 1.0, z1: 10.1 });
    this.board(this.signs.next, 23.38, 12.5, 4.4, 2.5, 0.9, -Math.PI / 2, '#2e4a66', 0);
    this.solids.push({ x0: 23, z0: 10, x1: 24, z1: 15 });

    // Garden: fountain, trees, benches, lamps.
    this.water.needsUpdate = true;
    this.fountain(12, 21);
    for (const [x, z] of [[2.5, 18.5], [21.5, 18.5], [2.5, 22.5], [21.5, 22.5], [34.5, 11], [30, 19.5]]) this.tree(x, z, z > 15 ? -0.9 : 0);
    this.bench(8.2, 21, -Math.PI / 2, -0.9);
    this.bench(15.8, 21, Math.PI / 2, -0.9);
    this.bench(29, 23.55, 0, -0.9);
    for (const [x, z, y] of [[1, 1, 0], [23, 1, 0], [1, 15, 0], [23, 15, 0], [5, -5.5, 1.2], [19, -5.5, 1.2], [6, 23.5, -0.9], [18, 23.5, -0.9], [28, 4, 0], [36, 12, 0]]) this.lamp(x, z, y);
    this.plant(2.5, 2.5, 0);
    this.plant(21.5, 2.5, 0);
    for (const [x, z] of [[9.4, 2.2], [14.6, 2.2]]) {
      const f = makeFlag(skinById('classic'));
      f.scale.setScalar(2);
      f.position.set(x, 0, z);
      f.rotation.y = -0.4;
      g.add(f);
      this.solids.push({ x0: x - 0.3, z0: z - 0.3, x1: x + 0.3, z1: z + 0.3 });
    }
    this.buildInfinity();
    this.infinity.position.set(12, 2.9, -1.2);
    g.add(this.infinity);
  }

  // -- building helpers ----------------------------------------------------

  private box(w: number, h: number, d: number, color: string, x: number, y: number, z: number) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    this.group.add(m);
    return m;
  }

  private texBox(w: number, h: number, d: number, kind: TexKind, x: number, y: number, z: number) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), texMat(kind, w, d, h));
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    this.group.add(m);
    return m;
  }

  private slab(x0: number, z0: number, x1: number, z1: number, top: number, kind: TexKind) {
    this.texBox(x1 - x0, 0.6, z1 - z0, kind, (x0 + x1) / 2, top - 0.3, (z0 + z1) / 2);
  }

  /** A stepped chunk of dirt and stone hanging under a level, so the island looks like it floats. */
  private underside(x0: number, z0: number, x1: number, z1: number, top: number, depth: number) {
    const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    let y = top - 0.6;
    for (let i = 0; i < 3; i++) {
      const k = 1 - i * 0.24, h = depth / 3;
      this.texBox(w * k, h, d * k, 'dirt', cx, y - h / 2, cz);
      y -= h;
    }
  }

  private rail(ax: number, az: number, bx: number, bz: number, y: number) {
    const len = Math.hypot(bx - ax, bz - az);
    const horiz = az === bz;
    for (const ry of [0.45, 0.85]) this.texBox(horiz ? len : 0.12, 0.12, horiz ? 0.12 : len, 'plank', (ax + bx) / 2, y + ry, (az + bz) / 2);
    const n = Math.max(1, Math.round(len / 2.5));
    for (let j = 0; j <= n; j++) this.texBox(0.22, 1.0, 0.22, 'plank', ax + (bx - ax) * j / n, y + 0.5, az + (bz - az) * j / n);
    // An invisible edge the body can't cross.
    const t = 0.15;
    this.solids.push(horiz ? { x0: Math.min(ax, bx), z0: az - t, x1: Math.max(ax, bx), z1: az + t } : { x0: ax - t, z0: Math.min(az, bz), x1: ax + t, z1: Math.max(az, bz) });
  }

  private board(face: SignFace, x: number, z: number, w: number, h: number, bottom: number, rotY: number, frame: string, floorY: number, legs = true) {
    const b = new THREE.Group();
    const fr = new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, h + 0.2, 0.14), texMat('plank', w + 0.2, 0.14, h + 0.2, frame));
    fr.position.y = bottom + h / 2;
    fr.castShadow = true;
    const facePlane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: face.texture }));
    facePlane.position.set(0, bottom + h / 2, 0.075);
    b.add(fr, facePlane);
    if (legs) for (const lx of [-w / 2 + 0.3, w / 2 - 0.3]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, bottom, 0.16), texMat('plank', 0.16, 0.16, bottom));
      leg.position.set(lx, bottom / 2, -0.02);
      leg.castShadow = true;
      b.add(leg);
    }
    b.position.set(x, floorY, z);
    b.rotation.y = rotY;
    this.group.add(b);
  }

  private bench(x: number, z: number, rotY: number, y: number) {
    const b = new THREE.Group();
    const add = (w: number, h: number, d: number, kind: TexKind, px: number, py: number, pz: number, tint?: string) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), texMat(kind, w, d, h, tint));
      m.position.set(px, py, pz);
      m.castShadow = m.receiveShadow = true;
      b.add(m);
    };
    add(2.3, 0.14, 0.75, 'plank', 0, 0.38, 0, '#8fb4e0');
    add(2.3, 0.6, 0.16, 'plank', 0, 0.75, 0.32, '#8fb4e0');
    for (const sx of [-1.18, 1.18]) add(0.18, 0.62, 0.85, 'stone', sx, 0.31, 0.02);
    b.position.set(x, y, z);
    b.rotation.y = rotY;
    this.group.add(b);
  }

  private tree(x: number, z: number, y: number) {
    const t = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.BoxGeometry(0.4, 2, 0.4), texMat('plank', 0.4, 0.4, 2, '#8a5a30'));
    trunk.position.y = 1;
    t.add(trunk);
    for (const [lx, ly, lz, s] of [[0, 2.4, 0, 1.6], [0.6, 2.0, 0.3, 1], [-0.6, 2.1, -0.3, 1], [0.2, 3.1, -0.2, 1], [-0.3, 2.8, 0.5, 0.8]]) {
      const l = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), texMat('leaf', s, s, s));
      l.position.set(lx, ly, lz);
      t.add(l);
    }
    t.traverse(o => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    t.position.set(x, y, z);
    this.group.add(t);
    this.solids.push({ x0: x - 0.35, z0: z - 0.35, x1: x + 0.35, z1: z + 0.35 });
  }

  private lamp(x: number, z: number, y: number) {
    this.texBox(0.18, 2.2, 0.18, 'stone', x, y + 1.1, z);
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), new THREE.MeshBasicMaterial({ color: '#ffe9a8' }));
    top.position.set(x, y + 2.4, z);
    this.group.add(top);
    this.texBox(0.5, 0.1, 0.5, 'stone', x, y + 2.65, z);
    this.solids.push({ x0: x - 0.2, z0: z - 0.2, x1: x + 0.2, z1: z + 0.2 });
  }

  private plant(x: number, z: number, y: number) {
    this.texBox(0.8, 0.6, 0.8, 'stone', x, y + 0.3, z);
    for (const [lx, ly, lz, s] of [[0, 0.9, 0, 0.6], [0.25, 1.2, 0.1, 0.4], [-0.2, 1.1, -0.15, 0.4]]) this.texBox(s, s, s, 'leaf', x + lx, y + ly, z + lz);
    this.solids.push({ x0: x - 0.45, z0: z - 0.45, x1: x + 0.45, z1: z + 0.45 });
  }

  private fountain(x: number, z: number) {
    const y = -0.9;
    for (const [w, d, dx, dz] of [[3.4, 0.4, 0, -1.5], [3.4, 0.4, 0, 1.5], [0.4, 2.6, -1.5, 0], [0.4, 2.6, 1.5, 0]]) this.texBox(w, 0.6, d, 'stone', x + dx, y + 0.3, z + dz);
    const pool = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.1, 2.6), new THREE.MeshLambertMaterial({ map: this.water }));
    pool.position.set(x, y + 0.35, z);
    this.group.add(pool);
    this.texBox(0.5, 1.4, 0.5, 'stone', x, y + 0.7, z);
    this.texBox(1.0, 0.15, 1.0, 'stone', x, y + 1.45, z);
    const spout = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.5, 0.3), new THREE.MeshLambertMaterial({ map: this.water, transparent: true, opacity: 0.85 }));
    spout.position.set(x, y + 1.8, z);
    this.group.add(spout);
    this.solids.push({ x0: x - 1.75, z0: z - 1.75, x1: x + 1.75, z1: z + 1.75 });
  }

  /** The infinity sign, rebuilt from little cubes. */
  private buildInfinity() {
    const geo = new THREE.BoxGeometry(0.13, 0.13, 0.13);
    const white = mat('#f4f4f6'), dark = mat('#2a2a30');
    const n = 40;
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2, d = 1 + Math.sin(t) ** 2;
      const c = new THREE.Mesh(geo, i % 5 === 0 ? dark : white);
      c.position.set(Math.cos(t) / d * 0.9, Math.sin(t) * Math.cos(t) / d * 0.9, 0);
      c.castShadow = true;
      this.infinity.add(c);
    }
  }

  // -- queries ---------------------------------------------------------------

  /** Ground height at a point, or null over the void. */
  floorAt(x: number, z: number): number | null {
    let best: number | null = null;
    for (const r of REGIONS) {
      if (x < r.x0 || x > r.x1 || z < r.z0 || z > r.z1) continue;
      let h = r.h;
      if (r.ramp) {
        const v = r.ramp.axis === 'z' ? z : x;
        const k = Math.max(0, Math.min(1, (v - r.ramp.from) / (r.ramp.to - r.ramp.from)));
        h = r.ramp.h0 + (r.ramp.h1 - r.ramp.h0) * k;
      }
      if (best === null || h > best) best = h;
    }
    const hook = this.floorHook?.(x, z);
    if (hook !== null && hook !== undefined && best !== null) best = Math.max(best, hook);
    return best;
  }

  /** Keeps a body on the island, out of furniture, and off ledges it can't step up. */
  resolve(x: number, z: number, px: number, pz: number, y: number): [number, number] {
    const ok = (ax: number, az: number) => {
      const f = this.floorAt(ax, az);
      return f !== null && f <= y + STEP_UP && !this.blocked(ax, az);
    };
    if (!ok(x, z)) {
      if (ok(x, pz)) z = pz;
      else if (ok(px, z)) x = px;
      else { x = px; z = pz; }
    }
    return [x, z];
  }

  private blocked(x: number, z: number) {
    for (const s of this.solids) {
      const cx = Math.max(s.x0, Math.min(x, s.x1)), cz = Math.max(s.z0, Math.min(z, s.z1));
      if (Math.hypot(x - cx, z - cz) < R) return true;
    }
    return false;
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
    this.infinity.position.y = 2.9 + Math.sin(time * 1.6) * 0.08;
    this.water.offset.set(time * 0.05, time * 0.03);
    this.pads.forEach((p, i) => {
      const m = this.padRings[i].material as THREE.MeshBasicMaterial;
      const prog = padProgress[p.id] ?? 0;
      m.opacity = prog > 0 ? 0.4 + 0.5 * prog : 0.12 + 0.08 * Math.sin(time * 2 + i);
      this.labels[i].position.y = 2.4 + Math.sin(time * 1.4 + i) * 0.08;
    });
  }
}

type TexKind = 'stone' | 'grass' | 'plank' | 'leaf' | 'dirt';
const TEX = { stone: stoneTex, grass: grassTex, plank: plankTex, leaf: leafTex, dirt: dirtTex };

const matCache = new Map<string, THREE.MeshLambertMaterial>();
function mat(color: string) {
  let m = matCache.get(color);
  if (!m) { m = new THREE.MeshLambertMaterial({ color }); matCache.set(color, m); }
  return m;
}

/** A pixel-textured material whose texture repeats about once per tile across the top. */
function texMat(kind: TexKind, w: number, d: number, h: number, tint = '#ffffff') {
  const key = `${kind}:${w.toFixed(2)}:${d.toFixed(2)}:${h.toFixed(2)}:${tint}`;
  let m = matCache.get(key);
  if (!m) {
    const t = TEX[kind]().clone();
    t.repeat.set(Math.max(1, Math.round(Math.max(w, d))), Math.max(1, Math.round(Math.max(h, Math.min(w, d)))));
    t.needsUpdate = true;
    m = new THREE.MeshLambertMaterial({ map: t, color: tint });
    matCache.set(key, m);
  }
  return m;
}

/** A walking body for the lobby. y is the height above the island's base level. */
export class LobbyBody {
  x = LOBBY_SPAWN.x; z = LOBBY_SPAWN.z; y = 0;
  vx = 0; vz = 0; vy = 0;
  facing = -Math.PI / 2;
  seat: string | null = null;
  /** The seat you just got up from; you won't sit on it again until you step off it. */
  private leftSeat: string | null = null;

  place(x: number, z: number, lobby?: Lobby) {
    this.x = x; this.z = z; this.y = lobby?.floorAt(x, z) ?? 0;
    this.vx = this.vz = this.vy = 0; this.seat = null; this.leftSeat = null;
  }

  /** Height above the ground under the body (0 when standing). */
  lift(lobby: Lobby) { return this.y - (lobby.floorAt(this.x, this.z) ?? this.y); }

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
    [this.x, this.z] = lobby.resolve(this.x + this.vx * dt, this.z + this.vz * dt, px, pz, this.y);
    const ground = lobby.floorAt(this.x, this.z) ?? this.y;
    // Stay glued to steps and ramps; a real ledge (more than a quarter tile) starts a fall.
    if (this.vy <= 0 && this.y - ground < 0.25) {
      this.y = ground;
      this.vy = 0;
      if (jump) this.vy = JUMP_V;
    }
    if (this.y > ground || this.vy > 0) {
      this.vy -= GRAVITY * dt;
      this.y += this.vy * dt;
      if (this.y <= ground) { this.y = ground; this.vy = 0; }
    }
    const here = lobby.seatAt(this.x, this.z);
    if (here !== this.leftSeat) this.leftSeat = null;
    if (here && here !== this.leftSeat && this.y - ground < 0.6 && this.vy <= 0) { this.seat = here; this.vx = this.vz = this.vy = 0; }
  }

  get speed() { return Math.hypot(this.vx, this.vz); }
}
