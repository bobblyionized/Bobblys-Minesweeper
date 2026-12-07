import type { PlayerInput } from '@bobbly/sim';

export interface Click { x: number; y: number }

/**
 * Keyboard, mouse and touch input. Movement comes out screen-relative (my = -1 is forward);
 * the caller turns it by the camera yaw. Holding the right mouse button locks the cursor and turns
 * the camera, like Roblox without shift lock. Left click flags.
 */
export class Input {
  private keys = new Set<string>();
  mouseX = -1;
  mouseY = -1;
  mouseIn = false;
  private clicks: Click[] = [];
  private jumpQueued = false;
  private stick: { id: number; ox: number; oy: number; x: number; y: number } | null = null;
  private touchJump = false;
  private turning = false;
  private camTouch: { id: number; x: number; y: number; sx: number; sy: number; moved: number } | null = null;
  private camDX = 0;
  private camDY = 0;
  private zoom = 0;
  enabled = true;
  /** Shift lock: the cursor is locked to a crosshair, the mouse turns the camera, clicks aim at the centre. */
  shiftLocked = false;
  onShiftLock: (on: boolean) => void = () => {};
  readonly isTouch = matchMedia('(pointer: coarse)').matches;

  constructor(private el: HTMLElement) {
    addEventListener('keydown', e => {
      if (isTyping(e)) return;
      this.keys.add(e.code);
      if (e.code === 'Space') { this.jumpQueued = true; e.preventDefault(); }
      if (e.code.startsWith('Arrow')) e.preventDefault();
    });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => { this.clearKeys(); this.stopTurning(); });
    document.addEventListener('pointerlockchange', () => {
      // Esc or alt-tab dropped the lock: shift lock just turns off.
      if (this.shiftLocked && document.pointerLockElement !== el) { this.shiftLocked = false; this.onShiftLock(false); }
    });
    document.addEventListener('mousemove', e => {
      if (this.shiftLocked) {
        this.camDX += e.movementX; this.camDY += e.movementY;
        this.mouseX = innerWidth / 2; this.mouseY = innerHeight / 2; this.mouseIn = true;
        return;
      }
      if (this.turning) { this.camDX += e.movementX; this.camDY += e.movementY; return; }
      if (e.target !== el) return;
      this.mouseX = e.clientX; this.mouseY = e.clientY; this.mouseIn = true;
    });
    el.addEventListener('mouseleave', () => { if (!this.turning) this.mouseIn = false; });
    el.addEventListener('mousedown', e => {
      if (this.shiftLocked) {
        if (e.button === 0 && this.enabled) this.clicks.push({ x: innerWidth / 2, y: innerHeight / 2 });
        return;
      }
      if (e.button === 2) {
        this.turning = true;
        try { const r = el.requestPointerLock() as unknown as Promise<void> | undefined; r?.catch?.(() => {}); } catch { /* falls back to plain dragging */ }
        return;
      }
      if (e.button === 0 && this.enabled) this.clicks.push({ x: e.clientX, y: e.clientY });
    });
    document.addEventListener('mouseup', e => { if (e.button === 2) this.stopTurning(); });
    el.addEventListener('wheel', e => { this.zoom += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
    el.addEventListener('contextmenu', e => e.preventDefault());

    el.addEventListener('touchstart', e => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.clientX < innerWidth * 0.45 && !this.stick) {
          this.stick = { id: t.identifier, ox: t.clientX, oy: t.clientY, x: t.clientX, y: t.clientY };
        } else if (!this.camTouch) {
          this.camTouch = { id: t.identifier, x: t.clientX, y: t.clientY, sx: t.clientX, sy: t.clientY, moved: 0 };
        }
      }
      e.preventDefault();
    }, { passive: false });
    el.addEventListener('touchmove', e => {
      for (const t of Array.from(e.changedTouches)) {
        if (this.stick && t.identifier === this.stick.id) { this.stick.x = t.clientX; this.stick.y = t.clientY; }
        if (this.camTouch && t.identifier === this.camTouch.id) {
          const dx = t.clientX - this.camTouch.x, dy = t.clientY - this.camTouch.y;
          this.camTouch.moved += Math.abs(dx) + Math.abs(dy);
          if (this.camTouch.moved > 10) { this.camDX += dx; this.camDY += dy; }
          this.camTouch.x = t.clientX; this.camTouch.y = t.clientY;
        }
      }
      e.preventDefault();
    }, { passive: false });
    const end = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (this.stick && t.identifier === this.stick.id) this.stick = null;
        if (this.camTouch && t.identifier === this.camTouch.id) {
          if (this.camTouch.moved <= 10 && this.enabled) this.clicks.push({ x: this.camTouch.sx, y: this.camTouch.sy });
          this.camTouch = null;
        }
      }
    };
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
  }

  private stopTurning() {
    if (!this.turning) return;
    this.turning = false;
    if (!this.shiftLocked && document.pointerLockElement === this.el) document.exitPointerLock();
  }

  toggleShiftLock(on = !this.shiftLocked) {
    if (this.isTouch || on === this.shiftLocked) return;
    this.shiftLocked = on;
    if (on) {
      try { const r = this.el.requestPointerLock() as unknown as Promise<void> | undefined; r?.catch?.(() => { this.shiftLocked = false; this.onShiftLock(false); }); } catch { this.shiftLocked = false; }
    } else if (document.pointerLockElement === this.el) document.exitPointerLock();
    this.onShiftLock(this.shiftLocked);
  }

  /** True while the right mouse button is held to turn the camera. */
  get isTurning() { return this.turning; }

  clearKeys() { this.keys.clear(); this.jumpQueued = false; }

  pressJump() { this.touchJump = true; }

  stickState() { return this.stick; }

  read(): PlayerInput {
    if (!this.enabled) { this.jumpQueued = false; this.touchJump = false; return { mx: 0, my: 0, jump: false }; }
    let mx = 0, my = 0;
    const k = this.keys;
    if (k.has('KeyA')) mx -= 1;
    if (k.has('KeyD')) mx += 1;
    if (k.has('KeyW')) my -= 1;
    if (k.has('KeyS')) my += 1;
    if (this.stick) {
      const dx = this.stick.x - this.stick.ox, dy = this.stick.y - this.stick.oy;
      const d = Math.hypot(dx, dy);
      if (d > 8) { const m = Math.min(1, d / 55); mx = dx / d * m; my = dy / d * m; }
    }
    const jump = this.jumpQueued || this.touchJump || k.has('Space');
    this.jumpQueued = false;
    this.touchJump = false;
    return { mx, my, jump };
  }

  takeClicks(): Click[] {
    const c = this.clicks;
    this.clicks = [];
    return c;
  }

  /** Camera drag (in pixels, arrow keys included) and wheel steps since the last call. */
  takeCamera(dt: number): { dx: number; dy: number; zoom: number } {
    const k = this.keys;
    if (this.enabled) {
      // Left/Right turn about 2.2 rad/s, Up/Down tilt about 1.5 rad/s (the camera maps pixels to radians).
      this.camDX += ((k.has('ArrowLeft') ? -1 : 0) + (k.has('ArrowRight') ? 1 : 0)) * 440 * dt;
      this.camDY += ((k.has('ArrowDown') ? 1 : 0) + (k.has('ArrowUp') ? -1 : 0)) * 375 * dt;
    }
    const r = { dx: this.camDX, dy: this.camDY, zoom: this.zoom };
    this.camDX = this.camDY = this.zoom = 0;
    return r;
  }
}

export function isTyping(e: Event): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
}
