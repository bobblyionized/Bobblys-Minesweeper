export interface ViewLike { project(x: number, y: number, z: number): [number, number, number] | null }

/** Board-space particle (x, y on the board, z up). The 3D world draws chunks, sparks and rings. */
export interface Particle {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  life: number; max: number;
  size: number; color: string;
  kind: 'chunk' | 'ring' | 'spark' | 'text';
  text?: string;
  /** Sparks with float=true ignore gravity (fireworks trails, stars). */
  float?: boolean;
  /** Rings drawn as a blast sphere instead of a flat ring. */
  sphere?: boolean;
}

export class Particles {
  private list: Particle[] = [];
  /** Floor height, so chunks bounce on the board but fall forever off it. */
  floor: (x: number, y: number) => number | null = () => 0;

  items(): readonly Particle[] { return this.list; }

  clear() { this.list = []; }

  update(dt: number) {
    const keep: Particle[] = [];
    for (const p of this.list) {
      p.life -= dt;
      if (p.life <= 0) continue;
      if (p.kind === 'text') p.z += dt * 0.9;
      else if (p.kind !== 'ring') {
        if (!p.float) p.vz -= 14 * dt;
        else { p.vx *= 1 - dt * 1.5; p.vy *= 1 - dt * 1.5; p.vz *= 1 - dt * 1.5; p.vz -= 1.2 * dt; }
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        const fl = this.floor(p.x, p.y);
        if (fl !== null && p.z < fl && p.z > fl - 0.4) { p.z = fl; p.vz *= -0.35; p.vx *= 0.6; p.vy *= 0.6; }
      }
      keep.push(p);
    }
    this.list = keep;
  }

  dust(x: number, y: number, n = 4, color = '#e8dc90') {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 0.6 + Math.random() * 1.2;
      this.list.push({
        x: x + 0.5, y: y + 0.5, z: 0.1, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: 1.5 + Math.random() * 2,
        life: 0.5, max: 0.5, size: 0.06 + Math.random() * 0.05, color, kind: 'chunk',
      });
    }
  }

  explosion(x: number, y: number, chunks = 30, z = 0) {
    this.list.push({ x: x + 0.5, y: y + 0.5, z: z + 0.3, vx: 0, vy: 0, vz: 0, life: 0.55, max: 0.55, size: 2.4, color: '#ffb02a', kind: 'ring', sphere: true });
    this.list.push({ x: x + 0.5, y: y + 0.5, z: z + 0.3, vx: 0, vy: 0, vz: 0, life: 0.38, max: 0.38, size: 1.3, color: '#ff5a1a', kind: 'ring', sphere: true });
    const colors = ['#2a2033', '#5b4a6c', '#ff6a2a', '#ffd23f', '#a2d47a'];
    for (let i = 0; i < chunks; i++) {
      const a = Math.random() * Math.PI * 2, s = 1.5 + Math.random() * 4;
      this.list.push({
        x: x + 0.5, y: y + 0.5, z: z + 0.2, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: 3 + Math.random() * 5,
        life: 0.9 + Math.random() * 0.6, max: 1.5, size: 0.07 + Math.random() * 0.1,
        color: colors[i % colors.length], kind: 'chunk',
      });
    }
  }

  sparkle(x: number, y: number, color: string, n = 10, z = 0.5) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 0.5 + Math.random() * 1.5;
      this.list.push({
        x, y, z: z + Math.random() * 0.5, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: 2 + Math.random() * 2,
        life: 0.8, max: 0.8, size: 0.05 + Math.random() * 0.04, color, kind: 'spark',
      });
    }
  }

  confetti(cx: number, cy: number, spread: number, z = 0) {
    const colors = ['#ef5a6f', '#4f9cf0', '#5cc67a', '#ffcf3f', '#b07cf0', '#ff9a3c'];
    for (let i = 0; i < 160; i++) {
      const a = Math.random() * Math.PI * 2;
      this.list.push({
        x: cx + (Math.random() - 0.5) * spread, y: cy + (Math.random() - 0.5) * spread, z: z + 3 + Math.random() * 4,
        vx: Math.cos(a) * 0.8, vy: Math.sin(a) * 0.8, vz: 2 + Math.random() * 3,
        life: 2.5 + Math.random(), max: 3.5, size: 0.09, color: colors[i % colors.length], kind: 'spark',
      });
    }
  }

  fireworks(cx: number, cy: number, spread: number) {
    const colors = ['#ff5a6a', '#ffd23f', '#5ad0ff', '#7aff8a', '#d07aff'];
    for (let b = 0; b < 7; b++) {
      const bx = cx + (Math.random() - 0.5) * spread, by = cy + (Math.random() - 0.5) * spread, bz = 4 + Math.random() * 3;
      const col = colors[b % colors.length];
      for (let i = 0; i < 40; i++) {
        const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u), s = 3 + Math.random() * 1.5;
        this.list.push({
          x: bx, y: by, z: bz, vx: r * Math.cos(th) * s, vy: r * Math.sin(th) * s, vz: u * s,
          life: 1.4 + Math.random() * 0.6 + b * 0.05, max: 2, size: 0.1, color: col, kind: 'spark', float: true,
        });
      }
    }
  }

  starfall(cx: number, cy: number, spread: number) {
    for (let i = 0; i < 90; i++) {
      this.list.push({
        x: cx + (Math.random() - 0.5) * spread, y: cy + (Math.random() - 0.5) * spread, z: 6 + Math.random() * 6,
        vx: 0.6, vy: 0.3, vz: -2 - Math.random() * 2,
        life: 3 + Math.random(), max: 4, size: 0.14, color: i % 3 ? '#fff3a0' : '#ffffff', kind: 'spark', float: true,
      });
    }
  }

  rings(cx: number, cy: number) {
    const colors = ['#ffe36b', '#ffffff', '#9ad8ff'];
    for (let i = 0; i < 6; i++) {
      this.list.push({ x: cx, y: cy, z: 0.3 + i * 0.5, vx: 0, vy: 0, vz: 0, life: 1.2 + i * 0.25, max: 1.2 + i * 0.25, size: 4 + i, color: colors[i % 3], kind: 'ring' });
    }
  }

  floatText(x: number, y: number, text: string, color: string, z = 1.6) {
    this.list.push({ x, y, z, vx: 0, vy: 0, vz: 0, life: 1.3, max: 1.3, size: 26, color, kind: 'text', text });
  }

  /** Text particles are drawn flat on the 2D overlay canvas. */
  drawText(ctx: CanvasRenderingContext2D, v: ViewLike) {
    for (const p of this.list) {
      if (p.kind !== 'text') continue;
      const pr = v.project(p.x, p.y, p.z);
      if (!pr) continue;
      const [X, Y] = pr;
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life / p.max * 2));
      ctx.font = `700 ${p.size}px Merienda, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(20,20,30,0.7)';
      ctx.strokeText(p.text!, X, Y);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text!, X, Y);
      ctx.globalAlpha = 1;
    }
  }
}
