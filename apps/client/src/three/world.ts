import * as THREE from 'three';
import type { Game } from '@bobbly/sim';
import type { Particles } from '../render/particles';
import { skinById, type FlagSkin } from '../render/palette';
import { Avatar, type AvatarPose } from './avatar';
import { BoardMesh } from './board';
import { Lobby, LOBBY_CZ, PRACTICE } from './lobby';
import { Sky, skyById, type Lighting } from './sky';

export interface WorldOptions {
  shadows: boolean;
  /** Screen pixels per rendered pixel; 1 is sharp. */
  pixelSize: number;
  fov: number;
  colorblind: boolean;
  selection: boolean;
  selectionHue: number;
  shake: boolean;
  cameraLock: boolean;
  sensitivity: number;
  invertY: boolean;
  particles: boolean;
  /** Straight-down camera that follows the player with north up. */
  topDown: boolean;
}

interface Debris { mesh: THREE.Mesh; v: THREE.Vector3; spin: THREE.Vector3; life: number }

const DEFAULT_PITCH = 0.72;
const DEFAULT_DIST = 9;
/** How far right of the player the camera sits during shift lock. */
const SHOULDER = 1.1;

export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly board = new BoardMesh();
  readonly lobby = new Lobby();
  readonly exploded = new Set<string>();
  readonly armed = new Set<string>();
  /** The little practice board in the lobby, drawn only for this player. */
  readonly practice = new BoardMesh();
  practiceGame: Game | null = null;
  readonly practiceExploded = new Set<string>();
  practiceHover: [number, number] | null = null;
  skinFor: (owner: string) => FlagSkin = () => skinById('classic');
  private sky = new Sky();
  private hemi = new THREE.HemisphereLight('#ffffff', '#888888', 1);
  private sun = new THREE.DirectionalLight('#ffffff', 2);
  private overlay: CanvasRenderingContext2D;
  private avatars = new Map<string, Avatar>();
  private touched = new Set<string>();
  private debris: Debris[] = [];
  private chunks: THREE.InstancedMesh;
  private rings: THREE.Mesh[] = [];
  private spheres: THREE.Mesh[] = [];
  private lighting: Lighting | null = null;
  private skyKey = '';
  private w = 0;
  private h = 0;
  game: Game | null = null;
  opts: WorldOptions = {
    shadows: false, pixelSize: 3, fov: 70, colorblind: false, selection: true, selectionHue: 210,
    shake: true, cameraLock: false, sensitivity: 1, invertY: false, particles: true, topDown: false,
  };
  skyId = 'default';
  clock = 14;
  cam = { yaw: 0, pitch: DEFAULT_PITCH, dist: DEFAULT_DIST, target: new THREE.Vector3(8, 0, 8) };
  spectate = false;
  /** Shift lock is on: the camera sits over the right shoulder so the centre of the screen is free to aim. */
  shoulder = false;
  private shoulderK = 0;
  private shakeT = 0;
  private shakeMag = 0;
  private time = 0;

  constructor(gl: HTMLCanvasElement, overlay: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas: gl, antialias: false });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.05, 900);
    this.overlay = overlay.getContext('2d')!;
    this.scene.add(this.sky.mesh, this.hemi, this.sun, this.sun.target, this.board.group, this.lobby.group);
    this.practice.group.position.set(PRACTICE.x, 0, PRACTICE.z);
    this.lobby.group.add(this.practice.group);
    this.sun.castShadow = false;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -22; sc.right = sc.top = 22; sc.near = 1; sc.far = 90;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.02;
    this.scene.fog = new THREE.Fog('#a8daf2', 60, 220);
    this.chunks = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), 3000);
    this.chunks.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3000 * 3), 3);
    this.chunks.frustumCulled = false;
    this.chunks.count = 0;
    this.scene.add(this.chunks);
    for (let i = 0; i < 12; i++) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(1, 0.06, 6, 40), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
      r.rotation.x = Math.PI / 2;
      r.visible = false;
      this.rings.push(r);
      const s = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }));
      s.visible = false;
      this.spheres.push(s);
      this.scene.add(r, s);
    }
    this.resize();
  }

  resize() {
    this.w = innerWidth; this.h = innerHeight;
    const px = this.opts.pixelSize;
    this.renderer.setPixelRatio(px <= 1 ? Math.min(2, devicePixelRatio || 1) : 1 / px);
    // updateStyle must be true: the canvas has to be exactly the window's size, or clicks and drawing disagree on scaled displays.
    this.renderer.setSize(this.w, this.h, true);
    const o = this.overlay.canvas;
    const dpr = Math.min(2, devicePixelRatio || 1);
    o.width = Math.round(this.w * dpr); o.height = Math.round(this.h * dpr);
    o.style.width = this.w + 'px'; o.style.height = this.h + 'px';
    this.camera.aspect = this.w / this.h;
    this.camera.updateProjectionMatrix();
  }

  setOptions(o: WorldOptions) {
    const scaleChanged = o.pixelSize !== this.opts.pixelSize;
    this.opts = { ...o };
    this.sun.castShadow = o.shadows;
    this.camera.fov = o.fov;
    this.camera.updateProjectionMatrix();
    if (scaleChanged) this.resize();
  }

  /** Shows a board. The lobby floats just east of it. */
  setGame(game: Game | null) {
    if (game !== this.game) { this.board.clearFlags(); this.exploded.clear(); this.armed.clear(); }
    this.game = game;
    this.board.group.visible = !!game;
    if (!game) return;
    const f = game.field as unknown as { width: number; height: number };
    this.lobby.group.position.set(f.width + 5, 5, f.height / 2 - LOBBY_CZ);
  }

  lobbyToWorld(x: number, z: number, y = 0): THREE.Vector3 {
    const o = this.lobby.group.position;
    return new THREE.Vector3(o.x + x, o.y + y, o.z + z);
  }

  applyCamera(c: { dx: number; dy: number; zoom: number }) {
    const s = this.opts.sensitivity;
    const topDown = this.opts.topDown && !this.spectate;
    if (!topDown && (!this.opts.cameraLock || this.spectate || this.shoulder)) {
      this.cam.yaw -= c.dx * 0.005 * s;
      this.cam.pitch = clamp(this.cam.pitch + c.dy * 0.004 * s * (this.opts.invertY ? -1 : 1), this.shoulder ? 0.05 : 0.12, 1.5);
    }
    if (c.zoom) this.cam.dist = clamp(this.cam.dist * Math.pow(1.12, c.zoom), 3, this.spectate ? 90 : 45);
  }

  /** Turns screen-relative input (my = -1 forward) into board directions. */
  turn(mx: number, my: number): [number, number] {
    const c = Math.cos(this.cam.yaw), s = Math.sin(this.cam.yaw);
    return [mx * c + my * s, -mx * s + my * c];
  }

  resetCamera() { this.cam.pitch = DEFAULT_PITCH; this.cam.dist = DEFAULT_DIST; }

  follow(target: THREE.Vector3, dt: number, snap = false) {
    if (this.opts.topDown && !this.spectate) this.cam.yaw = 0;
    else if (this.opts.cameraLock && !this.spectate && !this.shoulder) {
      const d = Math.atan2(Math.sin(-this.cam.yaw), Math.cos(-this.cam.yaw));
      this.cam.yaw += d * Math.min(1, dt * 6);
      this.cam.pitch += (1.05 - this.cam.pitch) * Math.min(1, dt * 6);
    }
    const k = snap ? 1 : 1 - Math.exp(-dt * 14);
    this.cam.target.lerp(target, k);
  }

  /** Puts the camera where it belongs this frame. Call before picking so the aim matches what is drawn. */
  placeCamera(dt: number) {
    const topDown = this.opts.topDown && !this.spectate;
    this.shoulderK += ((this.shoulder && !topDown && !this.spectate ? 1 : 0) - this.shoulderK) * Math.min(1, dt * 10);
    const t = this.cam.target.clone();
    if (this.shoulderK > 0.001) t.addScaledVector(new THREE.Vector3(Math.cos(this.cam.yaw), 0, -Math.sin(this.cam.yaw)), SHOULDER * this.shoulderK);
    if (topDown) {
      // Looking straight down, 'up' on screen has to be north instead of the sky.
      this.camera.up.set(0, 0, -1);
      this.camera.position.set(t.x, t.y + this.cam.dist * 1.2, t.z);
    } else {
      this.camera.up.set(0, 1, 0);
      const cp = Math.cos(this.cam.pitch);
      this.camera.position.set(
        t.x + Math.sin(this.cam.yaw) * cp * this.cam.dist,
        t.y + Math.sin(this.cam.pitch) * this.cam.dist,
        t.z + Math.cos(this.cam.yaw) * cp * this.cam.dist,
      );
    }
    if (this.shakeT > 0) {
      this.shakeT -= dt;
      const m = this.shakeMag * Math.max(0, this.shakeT / 0.3) * 0.015;
      this.camera.position.add(new THREE.Vector3((Math.random() - 0.5) * m, (Math.random() - 0.5) * m, (Math.random() - 0.5) * m));
    }
    this.camera.lookAt(t);
    this.camera.updateMatrixWorld();
  }

  project(x: number, y: number, z: number): [number, number, number] | null {
    return this.projectWorld(new THREE.Vector3(x, z, y));
  }

  projectWorld(v: THREE.Vector3): [number, number, number] | null {
    const p = v.clone().project(this.camera);
    if (p.z > 1 || p.z < -1) return null;
    return [(p.x + 1) / 2 * this.w, (1 - p.y) / 2 * this.h, p.z];
  }

  /** The board tile under a screen point, using each tile's real height. */
  pickTile(px: number, py: number, flagsBlock: boolean): [number, number] | null {
    if (!this.game) return null;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(px / this.w * 2 - 1, -(py / this.h) * 2 + 1), this.camera);
    return this.board.pick(this.game, ray.ray.origin, ray.ray.direction, flagsBlock);
  }

  /** The practice-board tile under a screen point. */
  pickPractice(px: number, py: number, flagsBlock: boolean): [number, number] | null {
    if (!this.practiceGame) return null;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(px / this.w * 2 - 1, -(py / this.h) * 2 + 1), this.camera);
    return this.practice.pick(this.practiceGame, ray.ray.origin, ray.ray.direction, flagsBlock);
  }

  shake(mag: number) {
    if (!this.opts.shake) return;
    this.shakeMag = Math.max(this.shakeMag, mag);
    this.shakeT = 0.3;
  }

  setAvatar(id: string, color: string, pos: THREE.Vector3, facing: number, pose: AvatarPose, dt: number, snap = false) {
    let a = this.avatars.get(id);
    if (!a) {
      a = new Avatar(color);
      this.avatars.set(id, a);
      this.scene.add(a.group);
      snap = true;
    }
    a.setColor(color);
    a.group.visible = true;
    a.group.position.copy(pos);
    a.face(facing, dt, snap);
    a.animate(pose, dt);
    this.touched.add(id);
  }

  breakAvatar(id: string, from: THREE.Vector3 | null) {
    const a = this.avatars.get(id);
    if (!a || !a.group.visible) return;
    for (const p of a.pieces()) {
      p.mesh.position.copy(p.pos);
      const out = from ? p.pos.clone().sub(from).setY(0).normalize() : new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize();
      const v = out.multiplyScalar(2 + Math.random() * 3).setY(4 + Math.random() * 4);
      this.debris.push({ mesh: p.mesh, v, spin: new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8), life: 3.5 });
      this.scene.add(p.mesh);
    }
    a.group.visible = false;
  }

  render(dt: number, hover: [number, number] | null, hoverNear: boolean, fx: Particles) {
    this.time += dt;
    const theme = skyById(this.skyId);
    const key = theme.id + ':' + this.clock.toFixed(2);
    if (key !== this.skyKey || !this.lighting) {
      this.skyKey = key;
      const L = this.sky.apply(theme, this.clock, this.time);
      this.lighting = L;
      // Flat, slightly dim lighting, like a game on low graphics.
      this.hemi.color.copy(L.hemiSky);
      this.hemi.groundColor.copy(L.hemiGround).lerp(L.hemiSky, 0.35);
      this.hemi.intensity = L.hemiIntensity * 0.95;
      this.sun.color.copy(L.sunColor);
      this.sun.intensity = L.sunIntensity * 0.5;
      (this.scene.fog as THREE.Fog).color.copy(L.fog);
    }
    this.sky.setTime(this.time);
    this.sky.mesh.position.copy(this.camera.position);
    const t = this.cam.target, sd = this.lighting.sunDir;
    this.sun.position.set(t.x + sd.x * 40, t.y + sd.y * 40, t.z + sd.z * 40);
    this.sun.target.position.copy(t);

    if (this.game) {
      this.board.update(this.game, {
        colorblind: this.opts.colorblind, exploded: this.exploded, armed: this.armed, hover, hoverNear,
        selection: this.opts.selection, selectionColor: new THREE.Color().setHSL(this.opts.selectionHue / 360, 0.85, 0.55),
        skinFor: this.skinFor,
      });
    }
    this.practice.group.visible = !!this.practiceGame;
    if (this.practiceGame) {
      this.practice.update(this.practiceGame, {
        colorblind: this.opts.colorblind, exploded: this.practiceExploded, armed: new Set(), hover: this.practiceHover, hoverNear: true,
        selection: this.opts.selection, selectionColor: new THREE.Color().setHSL(this.opts.selectionHue / 360, 0.85, 0.55),
        skinFor: this.skinFor,
      });
    }
    this.lobby.update(this.time, this.padProgress);

    for (const [id, a] of this.avatars) if (!this.touched.has(id)) a.group.visible = false;
    this.touched.clear();

    this.updateDebris(dt);
    this.drawParticles(fx);
    this.renderer.render(this.scene, this.camera);

    const o = this.overlay;
    const dpr = o.canvas.width / this.w;
    o.setTransform(dpr, 0, 0, dpr, 0, 0);
    o.clearRect(0, 0, this.w, this.h);
    fx.drawText(o, this);
  }

  padProgress: Record<string, number> = {};

  private updateDebris(dt: number) {
    const keep: Debris[] = [];
    for (const d of this.debris) {
      d.life -= dt;
      if (d.life <= 0) { this.scene.remove(d.mesh); continue; }
      d.v.y -= 20 * dt;
      d.mesh.position.addScaledVector(d.v, dt);
      d.mesh.rotation.x += d.spin.x * dt; d.mesh.rotation.y += d.spin.y * dt; d.mesh.rotation.z += d.spin.z * dt;
      if (d.life < 0.6) d.mesh.scale.setScalar(d.life / 0.6);
      keep.push(d);
    }
    this.debris = keep;
  }

  private drawParticles(fx: Particles) {
    const arr = this.chunks.instanceMatrix.array as Float32Array;
    const carr = this.chunks.instanceColor!.array as Float32Array;
    const c = new THREE.Color();
    let n = 0, ri = 0, si = 0;
    for (const p of fx.items()) {
      if (p.kind === 'text') continue;
      const a = Math.max(0, Math.min(1, p.life / p.max));
      if (p.kind === 'ring') {
        const k = 1 - a;
        const pool = p.sphere ? this.spheres : this.rings;
        const idx = p.sphere ? si++ : ri++;
        if (idx >= pool.length) continue;
        const m = pool[idx];
        m.visible = true;
        m.position.set(p.x, p.z, p.y);
        m.scale.setScalar(p.sphere ? 0.2 + p.size * 0.55 * Math.sqrt(k) : 0.2 + p.size * 0.5 * k);
        const mat = m.material as THREE.MeshBasicMaterial;
        mat.color.set(p.color); mat.opacity = p.sphere ? a * 0.75 : a;
        continue;
      }
      if (!this.opts.particles && p.kind === 'chunk') continue;
      if (n >= 3000) continue;
      const s = p.size * (p.kind === 'spark' ? Math.max(0.3, a) : 1) * 1.4;
      const o = n * 16;
      arr[o] = s; arr[o + 1] = 0; arr[o + 2] = 0; arr[o + 3] = 0;
      arr[o + 4] = 0; arr[o + 5] = s; arr[o + 6] = 0; arr[o + 7] = 0;
      arr[o + 8] = 0; arr[o + 9] = 0; arr[o + 10] = s; arr[o + 11] = 0;
      arr[o + 12] = p.x; arr[o + 13] = p.z; arr[o + 14] = p.y; arr[o + 15] = 1;
      c.set(p.color);
      carr[n * 3] = c.r; carr[n * 3 + 1] = c.g; carr[n * 3 + 2] = c.b;
      n++;
    }
    for (; ri < this.rings.length; ri++) this.rings[ri].visible = false;
    for (; si < this.spheres.length; si++) this.spheres[si].visible = false;
    this.chunks.count = n;
    this.chunks.instanceMatrix.needsUpdate = true;
    this.chunks.instanceColor!.needsUpdate = true;
  }
}

function clamp(v: number, a: number, b: number) { return v < a ? a : v > b ? b : v; }
