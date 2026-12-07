import * as THREE from 'three';
import { bodyTex } from './textures';

/** The player is a standing block with two eyes. */
export const BW = 0.55;
export const BH = 1.15;
export const BD = 0.4;
export const AVATAR_HEIGHT = BH;

export interface AvatarPose {
  speed: number;
  airborne: boolean;
  falling: boolean;
  sitting: boolean;
  emote: string | null;
  hurt: boolean;
  shield: boolean;
}

const eyeGeo = new THREE.BoxGeometry(0.07, 0.13, 0.02);
const eyeMat = new THREE.MeshBasicMaterial({ color: '#1a1a22' });

export class Avatar {
  readonly group = new THREE.Group();
  private body = new THREE.Group();
  private cube: THREE.Mesh;
  private mat = new THREE.MeshLambertMaterial({ map: bodyTex() });
  private bubble: THREE.Mesh;
  private t = 0;
  private yaw = 0;
  private bob = 0;
  private wasAir = false;
  private squash = 0;

  constructor(color: string) {
    this.mat.color.set(color);
    this.cube = new THREE.Mesh(new THREE.BoxGeometry(BW, BH, BD), this.mat);
    this.cube.castShadow = true;
    this.cube.position.y = BH / 2;
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(this.cube.geometry),
      new THREE.LineBasicMaterial({ color: '#000000', transparent: true, opacity: 0.25 }),
    );
    this.cube.add(edges);
    for (const x of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(x * 0.11, BH * 0.3, BD / 2 + 0.006);
      this.cube.add(eye);
    }
    this.body.add(this.cube);
    this.bubble = new THREE.Mesh(
      new THREE.SphereGeometry(BH * 0.75, 20, 14),
      new THREE.MeshBasicMaterial({ color: '#7ac8ff', transparent: true, opacity: 0.22, depthWrite: false }),
    );
    this.bubble.position.y = BH / 2;
    this.bubble.visible = false;
    this.group.add(this.body, this.bubble);
  }

  setColor(color: string) { this.mat.color.set(color); }

  /** Facing in board space (radians, x right / y down). */
  face(angle: number, dt: number, snap = false) {
    const target = Math.atan2(Math.cos(angle), Math.sin(angle));
    let d = target - this.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    this.yaw += snap ? d : d * Math.min(1, dt * 14);
    this.group.rotation.y = this.yaw;
  }

  animate(p: AvatarPose, dt: number) {
    this.t += dt;
    const t = this.t;
    if (this.wasAir && !p.airborne && !p.falling) this.squash = 1;
    this.wasAir = p.airborne;
    this.squash = Math.max(0, this.squash - dt * 6);
    let sy = 1 - this.squash * 0.25, lift = 0, rx = 0, rz = 0, spin = 0;
    if (p.falling) { rx = t * 9; rz = t * 6; }
    else if (p.airborne) sy = 1.08;
    else if (p.sitting) sy = 0.85;
    else if (p.speed > 0.25) {
      this.bob += dt * (7 + p.speed * 2);
      lift = Math.abs(Math.sin(this.bob)) * 0.07;
      rz = Math.sin(this.bob) * 0.08;
    } else if (p.emote === 'dance') { spin = t * 6; lift = Math.abs(Math.sin(t * 8)) * 0.25; }
    else if (p.emote === 'wave') rz = Math.sin(t * 9) * 0.3;
    else if (p.emote === 'cheer') lift = Math.abs(Math.sin(t * 6)) * 0.5;
    this.body.position.y = lift;
    this.cube.scale.set(1 + (1 - sy) * 0.5, sy, 1 + (1 - sy) * 0.5);
    this.cube.position.y = BH * sy / 2;
    this.cube.rotation.set(rx, spin, rz);
    this.mat.emissive.setRGB(p.hurt ? 0.6 : 0, 0, 0);
    this.bubble.visible = p.shield;
    if (p.shield) (this.bubble.material as THREE.MeshBasicMaterial).opacity = 0.16 + 0.08 * Math.sin(t * 10);
  }

  /** Eight small blocks in the avatar's place, for when it gets blown up. */
  pieces(): Array<{ mesh: THREE.Mesh; pos: THREE.Vector3; quat: THREE.Quaternion }> {
    this.group.updateMatrixWorld(true);
    const centre = new THREE.Vector3();
    this.cube.getWorldPosition(centre);
    const geo = new THREE.BoxGeometry(BW / 2, BH / 2, BD / 2);
    const out = [];
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(geo, this.mat.clone());
      m.castShadow = true;
      const off = new THREE.Vector3((i & 1 ? 1 : -1) * BW / 4, (i & 2 ? 1 : -1) * BH / 4, (i & 4 ? 1 : -1) * BD / 4);
      out.push({ mesh: m, pos: centre.clone().add(off), quat: new THREE.Quaternion() });
    }
    return out;
  }
}
