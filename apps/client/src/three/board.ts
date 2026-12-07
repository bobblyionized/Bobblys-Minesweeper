import * as THREE from 'three';
import { countAt, type Game } from '@bobbly/sim';
import { NUMBER_COLORS, NUMBER_COLORS_CB, PAL, type FlagSkin } from '../render/palette';
import { FLAG_HEIGHT, makeFlag } from './flags';
import { numberTextures } from './textures';

export const TOP_CLOSED = 0.14;
export const TOP_OPEN = 0;
const BOTTOM = -0.7;
const CAP = 4096;

export interface BoardView {
  colorblind: boolean;
  /** Mines that have blown up: their tile turns black. Keys "x,y". */
  exploded: Set<string>;
  /** Mines shown but not yet blown up (waiting in the chain). */
  armed: Set<string>;
  hover: [number, number] | null;
  hoverNear: boolean;
  selection: boolean;
  selectionColor: THREE.Color;
  skinFor: (owner: string) => FlagSkin;
}

const colorCache = new Map<string, THREE.Color>();
function col(hex: string): THREE.Color {
  let c = colorCache.get(hex);
  if (!c) { c = new THREE.Color(hex); colorCache.set(hex, c); }
  return c;
}

function instanced(geo: THREE.BufferGeometry, mat: THREE.Material, cap: number, colors = true) {
  const m = new THREE.InstancedMesh(geo, mat, cap);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  if (colors) { m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); m.instanceColor.setUsage(THREE.DynamicDrawUsage); }
  m.count = 0;
  m.frustumCulled = false;
  return m;
}

function writeMatrix(arr: Float32Array, i: number, x: number, y: number, z: number, sy = 1) {
  const o = i * 16;
  arr[o] = 1; arr[o + 1] = 0; arr[o + 2] = 0; arr[o + 3] = 0;
  arr[o + 4] = 0; arr[o + 5] = sy; arr[o + 6] = 0; arr[o + 7] = 0;
  arr[o + 8] = 0; arr[o + 9] = 0; arr[o + 10] = 1; arr[o + 11] = 0;
  arr[o + 12] = x; arr[o + 13] = y; arr[o + 14] = z; arr[o + 15] = 1;
}

function writeColor(arr: Float32Array, i: number, c: THREE.Color) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }

export class BoardMesh {
  readonly group = new THREE.Group();
  private tiles: THREE.InstancedMesh;
  private numbers: THREE.InstancedMesh[] = [];
  private mineBase: THREE.InstancedMesh;
  private mineDome: THREE.InstancedMesh;
  private selection = new THREE.Group();
  private selMat = new THREE.MeshBasicMaterial({ color: '#3a8aff' });
  private flags = new Map<string, { g: THREE.Group; skin: string }>();

  constructor() {
    this.tiles = instanced(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial(), CAP);
    this.tiles.castShadow = true;
    this.tiles.receiveShadow = true;
    const plane = new THREE.PlaneGeometry(0.8, 0.8);
    plane.rotateX(-Math.PI / 2);
    const tex = numberTextures();
    this.numbers.push(new THREE.InstancedMesh(plane, new THREE.MeshBasicMaterial(), 1));
    for (let n = 1; n <= 8; n++) {
      const m = instanced(plane, new THREE.MeshBasicMaterial({ map: tex[n], transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), CAP);
      m.renderOrder = 2;
      this.numbers.push(m);
    }
    const baseGeo = new THREE.CylinderGeometry(0.3, 0.33, 0.09, 16);
    baseGeo.translate(0, 0.045, 0);
    const domeGeo = new THREE.SphereGeometry(0.2, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    domeGeo.scale(1, 0.7, 1);
    domeGeo.translate(0, 0.08, 0);
    this.mineBase = instanced(baseGeo, new THREE.MeshLambertMaterial({ color: '#4a4a52' }), 1024, false);
    this.mineDome = instanced(domeGeo, new THREE.MeshLambertMaterial({ color: '#e0262b' }), 1024, false);
    for (let i = 0; i < 4; i++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(i < 2 ? 1.04 : 0.06, 0.05, i < 2 ? 0.06 : 1.04), this.selMat);
      bar.position.set(i === 2 ? -0.5 : i === 3 ? 0.5 : 0, 0, i === 0 ? -0.5 : i === 1 ? 0.5 : 0);
      this.selection.add(bar);
    }
    this.selection.visible = false;
    this.group.add(this.tiles, ...this.numbers.slice(1), this.mineBase, this.mineDome, this.selection);
  }

  static top(game: Game, x: number, y: number): number {
    return game.field.revealed(x, y) ? TOP_OPEN : TOP_CLOSED;
  }

  update(game: Game, v: BoardView) {
    const f = game.field;
    const fd = f as unknown as { width: number; height: number };
    const colors = v.colorblind ? NUMBER_COLORS_CB : NUMBER_COLORS;
    const tm = this.tiles.instanceMatrix.array as Float32Array, tc = this.tiles.instanceColor!.array as Float32Array;
    const bm = this.mineBase.instanceMatrix.array as Float32Array, dm = this.mineDome.instanceMatrix.array as Float32Array;
    const nCount = new Array(9).fill(0);
    let ti = 0, mi = 0;
    const seen = new Set<string>();

    for (let y = 0; y < fd.height; y++) for (let x = 0; x < fd.width; x++) {
      if (ti >= CAP) break;
      const k = x + ',' + y;
      const cx = x + 0.5, cz = y + 0.5;
      const revealed = f.revealed(x, y);
      const mine = f.mine(x, y);
      const owner = f.flag(x, y);
      const light = ((x + y) & 1) === 0;
      const blown = mine && v.exploded.has(k);
      const top = revealed || blown ? TOP_OPEN : TOP_CLOSED;
      const c = blown ? col(PAL.scorched) : col(revealed ? (light ? PAL.openA : PAL.openB) : (light ? PAL.closedA : PAL.closedB));
      writeMatrix(tm, ti, cx, (top + BOTTOM) / 2, cz, top - BOTTOM);
      writeColor(tc, ti, c);
      ti++;

      if (revealed && !mine) {
        const n = countAt(f, x, y);
        if (n > 0) {
          const i = nCount[n]++;
          writeMatrix(this.numbers[n].instanceMatrix.array as Float32Array, i, cx, top + 0.006, cz);
          writeColor(this.numbers[n].instanceColor!.array as Float32Array, i, col(colors[n]));
        }
      }

      if (mine && !blown && owner === undefined && (v.armed.has(k) || revealed) && mi < 1024) {
        writeMatrix(bm, mi, cx, top, cz);
        writeMatrix(dm, mi, cx, top, cz);
        mi++;
      }

      if (owner !== undefined && !revealed) {
        seen.add(k);
        const skin = v.skinFor(owner);
        let fl = this.flags.get(k);
        if (fl && fl.skin !== skin.id) { this.group.remove(fl.g); fl = undefined; }
        if (!fl) {
          fl = { g: makeFlag(skin), skin: skin.id };
          fl.g.rotation.y = -0.55;
          fl.g.position.set(cx, top, cz);
          this.group.add(fl.g);
          this.flags.set(k, fl);
        }
      }
    }
    for (const [k, fl] of this.flags) if (!seen.has(k)) { this.group.remove(fl.g); this.flags.delete(k); }

    this.tiles.count = ti;
    this.tiles.instanceMatrix.needsUpdate = true;
    this.tiles.instanceColor!.needsUpdate = true;
    this.tiles.computeBoundingSphere();
    this.mineBase.count = this.mineDome.count = mi;
    this.mineBase.instanceMatrix.needsUpdate = this.mineDome.instanceMatrix.needsUpdate = true;
    for (let n = 1; n <= 8; n++) {
      const m = this.numbers[n];
      m.count = nCount[n];
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor!.needsUpdate = true;
    }

    if (v.hover && v.selection) {
      const [hx, hy] = v.hover;
      this.selection.visible = true;
      this.selection.position.set(hx + 0.5, BoardMesh.top(game, hx, hy) + 0.03, hy + 0.5);
      this.selMat.color.copy(v.hoverNear ? v.selectionColor : col('#ff4040'));
    } else this.selection.visible = false;
  }

  /**
   * The tile a ray hits, walking the grid cell by cell and testing each column's real height.
   * With flagsBlock, a flag's height counts too, so clicking a flag picks its tile.
   */
  pick(game: Game, o: THREE.Vector3, d: THREE.Vector3, flagsBlock: boolean): [number, number] | null {
    const f = game.field;
    if (d.y >= -1e-6) return null;
    const maxH = flagsBlock ? FLAG_HEIGHT : TOP_CLOSED;
    const height = (x: number, y: number) => {
      if (!f.inside(x, y)) return -Infinity;
      let h = f.revealed(x, y) ? TOP_OPEN : TOP_CLOSED;
      if (flagsBlock && f.flag(x, y) !== undefined && !f.revealed(x, y)) h = FLAG_HEIGHT;
      return h;
    };
    const tStart = Math.max(0, (maxH - o.y) / d.y);
    const tEnd = (TOP_OPEN - 1e-4 - o.y) / d.y;
    if (tEnd < tStart) return null;
    const px = o.x + d.x * tStart, pz = o.z + d.z * tStart;
    let x = Math.floor(px), z = Math.floor(pz);
    const stepX = Math.sign(d.x), stepZ = Math.sign(d.z);
    const dX = d.x !== 0 ? Math.abs(1 / d.x) : Infinity, dZ = d.z !== 0 ? Math.abs(1 / d.z) : Infinity;
    let tMaxX = d.x > 0 ? tStart + (x + 1 - px) * dX : d.x < 0 ? tStart + (px - x) * dX : Infinity;
    let tMaxZ = d.z > 0 ? tStart + (z + 1 - pz) * dZ : d.z < 0 ? tStart + (pz - z) * dZ : Infinity;
    for (let i = 0; i < 600; i++) {
      const tExit = Math.min(tMaxX, tMaxZ, tEnd);
      const yExit = o.y + d.y * tExit;
      if (height(x, z) >= yExit) return [x, z];
      if (tExit >= tEnd) break;
      if (tMaxX < tMaxZ) { x += stepX; tMaxX += dX; } else { z += stepZ; tMaxZ += dZ; }
    }
    return null;
  }

  clearFlags() {
    for (const fl of this.flags.values()) this.group.remove(fl.g);
    this.flags.clear();
  }
}
