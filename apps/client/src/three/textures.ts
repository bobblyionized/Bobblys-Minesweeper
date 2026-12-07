import * as THREE from 'three';
import type { FlagSkin } from '../render/palette';

export const FONT = 'Merienda, Georgia, serif';

export function canvasTex(c: HTMLCanvasElement, repeat = false): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')!];
}

// ---------------------------------------------------------------------------
// Pixel art: tiny textures drawn pixel by pixel and shown with crisp nearest filtering.

/** A small texture drawn on a size x size grid, shown without smoothing. */
export function pixelTex(size: number, draw: (px: (x: number, y: number, c: string) => void, g: CanvasRenderingContext2D) => void, h = size): THREE.CanvasTexture {
  const [c, g] = makeCanvas(size, h);
  draw((x, y, col) => { g.fillStyle = col; g.fillRect(x, y, 1, 1); }, g);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Deterministic noise so textures look the same every load. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

const cache = new Map<string, THREE.CanvasTexture>();
function cached(key: string, make: () => THREE.CanvasTexture) {
  let t = cache.get(key);
  if (!t) { t = make(); cache.set(key, t); }
  return t;
}

/** Light speckled texture for tile tops; the tile colour tints it. */
export const tileTopTex = () => cached('tileTop', () => pixelTex(16, px => {
  const r = rng(7);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const v = r();
    px(x, y, v < 0.12 ? '#d9d9d9' : v < 0.2 ? '#ffffff' : v < 0.26 ? '#e8e8e8' : '#f2f2f2');
  }
}));

/** Dirt with a grass lip, for the sides of the board's tile columns. */
export const dirtSideTex = () => cached('dirtSide', () => pixelTex(16, px => {
  const r = rng(11);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const v = r();
    if (y < 3 || (y === 3 && v < 0.5)) px(x, y, v < 0.3 ? '#6fa84a' : '#86bf5c');
    else px(x, y, v < 0.15 ? '#5b3d26' : v < 0.3 ? '#8a6240' : v < 0.36 ? '#9a7a5a' : '#74512f');
  }
}));

export const stoneTex = () => cached('stone', () => pixelTex(16, px => {
  const r = rng(23);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const seam = y % 8 === 0 || (x + (Math.floor(y / 8) % 2) * 8) % 16 === 0;
    const v = r();
    px(x, y, seam ? '#a99ea4' : v < 0.15 ? '#cfc4ca' : v < 0.3 ? '#e2d9dd' : '#d8cdd2');
  }
}));

export const plankTex = () => cached('plank', () => pixelTex(16, px => {
  const r = rng(31);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const v = r();
    px(x, y, y % 4 === 0 ? '#7a5230' : v < 0.2 ? '#a8743f' : v < 0.3 ? '#c28c52' : '#b47e46');
  }
}));

export const leafTex = () => cached('leaf', () => pixelTex(16, px => {
  const r = rng(41);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const v = r();
    px(x, y, v < 0.2 ? '#3f8a34' : v < 0.45 ? '#5cb04a' : v < 0.55 ? '#7ccc5e' : '#4e9e3e');
  }
}));

export const grassTex = () => cached('grass', () => pixelTex(16, px => {
  const r = rng(53);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const v = r();
    px(x, y, v < 0.15 ? '#6fae4c' : v < 0.3 ? '#9ad070' : v < 0.34 ? '#b8e08c' : '#86c25e');
  }
}));

export const waterTex = () => cached('water', () => pixelTex(16, px => {
  const r = rng(61);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const v = r();
    px(x, y, (y + Math.floor(x / 4)) % 6 === 0 ? '#bfe6ff' : v < 0.25 ? '#3d8fd6' : '#4fa3e6');
  }
}));

export const dirtTex = () => cached('dirt', () => pixelTex(16, px => {
  const r = rng(71);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const v = r();
    px(x, y, v < 0.15 ? '#5b3d26' : v < 0.3 ? '#8a6240' : v < 0.36 ? '#6a6a70' : '#74512f');
  }
}));

/** Character body: light speckle with a darker pixel edge, tinted by the player's colour. */
export const bodyTex = () => cached('body', () => pixelTex(8, px => {
  const r = rng(83);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const edge = x === 0 || y === 0 || x === 7 || y === 7;
    px(x, y, edge ? '#b8b8b8' : r() < 0.2 ? '#e6e6e6' : '#f6f6f6');
  }
}));

/** 5x7 pixel digits. */
const DIGITS: Record<number, string[]> = {
  1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  2: ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  3: ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
  4: ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  5: ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  6: ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'],
  7: ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  8: ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
};

/** White pixel number glyphs 1-8; the tile tints them per instance. Index 0 is unused. */
export function numberTextures(): THREE.Texture[] {
  const out: THREE.Texture[] = [new THREE.Texture()];
  for (let n = 1; n <= 8; n++) {
    out.push(pixelTex(9, px => {
      DIGITS[n].forEach((row, y) => [...row].forEach((ch, x) => { if (ch === '#') px(x + 2, y + 1, '#ffffff'); }));
    }));
  }
  return out;
}

/** Classic blocky-character smile: two oval eyes and a curved mouth, drawn by hand. */
export function faceTexture(): THREE.Texture {
  const [c, g] = makeCanvas(128, 128);
  g.fillStyle = '#f5cd30';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#1a1a1a';
  g.beginPath(); g.ellipse(44, 52, 7, 13, 0, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.ellipse(84, 52, 7, 13, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#1a1a1a';
  g.lineWidth = 7;
  g.lineCap = 'round';
  g.beginPath(); g.arc(64, 70, 26, 0.18 * Math.PI, 0.82 * Math.PI); g.stroke();
  return canvasTex(c);
}

/** The lobby pad decal: a curved nine-bladed sun on white. */
export function sunDecalTexture(): THREE.Texture {
  const S = 512;
  const [c, g] = makeCanvas(S, S);
  g.fillStyle = '#f1eef1';
  g.fillRect(0, 0, S, S);
  const cx = S / 2, cy = S / 2;
  const r0 = S * 0.14, r1 = S * 0.17, r2 = S * 0.42;
  g.fillStyle = '#121212';
  const blades = 9;
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * Math.PI * 2;
    const b0 = a - 0.32, b1 = a + 0.3, tip = a + 0.42;
    g.beginPath();
    g.moveTo(cx + Math.cos(b0) * r1, cy + Math.sin(b0) * r1);
    g.quadraticCurveTo(cx + Math.cos(a - 0.05) * r2 * 0.62, cy + Math.sin(a - 0.05) * r2 * 0.62, cx + Math.cos(tip) * r2, cy + Math.sin(tip) * r2);
    g.quadraticCurveTo(cx + Math.cos(a + 0.36) * r2 * 0.5, cy + Math.sin(a + 0.36) * r2 * 0.5, cx + Math.cos(b1) * r1, cy + Math.sin(b1) * r1);
    g.closePath();
    g.fill();
  }
  g.lineWidth = S * 0.035;
  g.strokeStyle = '#121212';
  g.fillStyle = '#f1eef1';
  g.beginPath(); g.arc(cx, cy, r0 + S * 0.02, 0, Math.PI * 2); g.fill(); g.stroke();
  return canvasTex(c);
}

/** Flag cloth with the skin's pattern. */
export function clothTexture(skin: FlagSkin): THREE.Texture {
  const [c, g] = makeCanvas(128, 96);
  const W = 128, H = 96;
  g.fillStyle = skin.cloth;
  g.fillRect(0, 0, W, H);
  g.fillStyle = skin.trim;
  switch (skin.pattern) {
    case 'stripe': for (let i = 0; i < 3; i++) g.fillRect(0, 12 + i * 30, W, 12); break;
    case 'dot':
      for (const [x, y] of [[32, 30], [80, 30], [56, 66], [104, 66], [16, 72]]) { g.beginPath(); g.arc(x, y, 11, 0, Math.PI * 2); g.fill(); }
      break;
    case 'split': g.fillRect(0, H / 2, W, H / 2); break;
    case 'check': for (let y = 0; y < 4; y++) for (let x = 0; x < 5; x++) if ((x + y) & 1) g.fillRect(x * 26, y * 24, 26, 24); break;
    case 'wave':
      g.beginPath(); g.moveTo(0, H);
      for (let x = 0; x <= W; x += 8) g.lineTo(x, H * 0.55 + Math.sin(x / 14) * 8);
      g.lineTo(W, H); g.closePath(); g.fill();
      break;
    case 'star': {
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 14 : 32, a = -Math.PI / 2 + i * Math.PI / 5;
        g.lineTo(W / 2 + Math.cos(a) * r, H / 2 + Math.sin(a) * r);
      }
      g.closePath(); g.fill();
      break;
    }
    default:
      g.fillRect(0, H - 8, W, 8);
  }
  if (skin.shape === 'holes') {
    g.globalCompositeOperation = 'destination-out';
    for (const [x, y, r] of [[30, 28, 11], [76, 22, 8], [96, 60, 13], [44, 68, 9], [110, 24, 6]]) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); }
    g.globalCompositeOperation = 'source-over';
  }
  // Sample the pattern down to a 16 x 12 pixel grid so the cloth looks like pixel art.
  return pixelTex(16, (_px, small) => {
    small.imageSmoothingEnabled = false;
    small.drawImage(c, 0, 0, 16, 12);
  }, 12);
}

/** A sign face whose text can be rewritten. */
export class SignFace {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly texture: THREE.CanvasTexture;
  private last = '';

  constructor(readonly w: number, readonly h: number, private bg: string, private ink: string) {
    [this.canvas, this.ctx] = makeCanvas(w, h);
    this.texture = canvasTex(this.canvas);
  }

  set(title: string, lines: Array<string | [string, string]>) {
    const key = title + '|' + lines.map(l => (Array.isArray(l) ? l.join('\t') : l)).join('|');
    if (key === this.last) return;
    this.last = key;
    const g = this.ctx, W = this.w, H = this.h;
    g.fillStyle = this.bg;
    g.fillRect(0, 0, W, H);
    const pad = W * 0.04;
    const rows = lines.reduce((n, l) => n + (Array.isArray(l) ? 1 : Math.max(1, Math.ceil(l.length / 34))), 0);
    const lineFit = Math.min(W * 0.065, (H - pad * 2) / (rows * 1.28 + 2.1));
    const titleSize = Math.round(lineFit * 1.35);
    g.textBaseline = 'alphabetic';
    g.textAlign = 'left';
    g.font = `700 ${titleSize}px ${FONT}`;
    g.lineWidth = Math.max(2, titleSize * 0.08);
    g.strokeStyle = 'rgba(40,40,50,0.55)';
    g.fillStyle = '#f4f2f6';
    const ty = pad + titleSize;
    g.strokeText(title, pad, ty);
    g.fillText(title, pad, ty);
    g.fillStyle = 'rgba(80,80,90,0.5)';
    g.fillRect(pad * 0.6, ty + titleSize * 0.25, W - pad * 1.2, Math.max(3, H * 0.008));
    const size = Math.round(titleSize * 0.74);
    g.font = `400 ${size}px ${FONT}`;
    let y = ty + titleSize * 0.35 + size * 1.25;
    const maxW = W - pad * 2;
    for (const l of lines) {
      if (Array.isArray(l)) {
        g.fillStyle = this.ink;
        g.textAlign = 'left'; g.fillText(l[0], pad, y);
        g.textAlign = 'right'; g.fillText(l[1], W - pad, y);
        g.textAlign = 'left';
        y += size * 1.28;
        continue;
      }
      for (const row of wrap(g, l, maxW)) {
        g.fillStyle = this.ink;
        g.fillText(row, pad, y);
        y += size * 1.28;
      }
    }
    this.texture.needsUpdate = true;
  }
}

function wrap(g: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(' ');
  const rows: string[] = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (g.measureText(t).width > maxW && cur) { rows.push(cur); cur = w; } else cur = t;
  }
  if (cur) rows.push(cur);
  return rows;
}

/** Text that always faces the camera, like a floating label. */
export function textSprite(text: string, color: string, height = 0.6): THREE.Sprite {
  const [c, g] = makeCanvas(512, 128);
  g.font = `700 72px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 10;
  g.strokeStyle = 'rgba(30,30,40,0.75)';
  g.strokeText(text, 256, 66);
  g.fillStyle = color;
  g.fillText(text, 256, 66);
  const m = new THREE.SpriteMaterial({ map: canvasTex(c), transparent: true, depthWrite: false });
  const s = new THREE.Sprite(m);
  s.scale.set(height * 4, height, 1);
  return s;
}
