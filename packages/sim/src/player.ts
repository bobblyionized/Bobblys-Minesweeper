/** Player physics. Units: tiles, seconds. Tile (x, y) covers [x, x+1) x [y, y+1). */

export const MAX_HP = 100;
export const WALK_SPEED = 3.4;
export const ACCEL = 28;
export const FRICTION = 22;
export const JUMP_V = 5.4;
export const GRAVITY = 20;
/** How far below the floor a falling player goes before the fall resolves. */
export const FALL_DEPTH = -6;
export const FALL_DAMAGE = 35;
/** Flag reach, in tiles (centre to centre). */
export const FLAG_REACH = 6;
export const PLAYER_RADIUS = 0.28;

export interface PlayerInput {
  /** Desired move direction in board space, each in [-1, 1]. */
  mx: number;
  my: number;
  jump: boolean;
}

export const NO_INPUT: PlayerInput = { mx: 0, my: 0, jump: false };

export interface Player {
  id: string;
  name: string;
  color: string;
  flagSkin: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  hp: number;
  alive: boolean;
  falling: boolean;
  /** Facing angle in radians (board space), for the renderer. */
  facing: number;
  revealed: number;
  /** Seconds of invulnerability left after a respawn. */
  shield: number;
  /** Seconds since last damage, for hurt flashes. */
  hurtT: number;
}

export function makePlayer(id: string, name: string, color: string, flagSkin = 'classic'): Player {
  return {
    id, name, color, flagSkin,
    x: 0.5, y: 0.5, z: 0, vx: 0, vy: 0, vz: 0,
    hp: MAX_HP, alive: true, falling: false, facing: Math.PI / 2,
    revealed: 0, shield: 0, hurtT: 99,
  };
}

export function placeAt(p: Player, tx: number, ty: number) {
  p.x = tx + 0.5; p.y = ty + 0.5; p.z = 0;
  p.vx = p.vy = p.vz = 0;
  p.falling = false;
}

export function footTile(p: Player): [number, number] {
  return [Math.floor(p.x), Math.floor(p.y)];
}

/** Half-width of the player's footprint for stepping on tiles. Barely touching a tile counts. */
export const TOUCH_RADIUS = 0.3;

/** Every tile the player's footprint overlaps, the one under the centre first. */
export function touchedTiles(p: { x: number; y: number }, r = TOUCH_RADIUS): Array<[number, number]> {
  const cx = Math.floor(p.x), cy = Math.floor(p.y);
  const out: Array<[number, number]> = [[cx, cy]];
  for (let ty = Math.floor(p.y - r); ty <= Math.floor(p.y + r); ty++)
    for (let tx = Math.floor(p.x - r); tx <= Math.floor(p.x + r); tx++)
      if (tx !== cx || ty !== cy) out.push([tx, ty]);
  return out;
}

/**
 * Advance one player by dt. `ground(x, y)` says whether there is floor under that tile.
 * Returns 'fell' when a fall finished this tick.
 */
export function stepPlayer(
  p: Player, input: PlayerInput, dt: number,
  ground: (tx: number, ty: number) => boolean,
  opts: { canJump: boolean; push?: [number, number] } = { canJump: true },
): 'fell' | null {
  if (!p.alive) return null;
  p.hurtT += dt;
  if (p.shield > 0) p.shield = Math.max(0, p.shield - dt);

  if (p.falling) {
    p.vz -= GRAVITY * dt;
    p.z += p.vz * dt;
    p.x += p.vx * dt * 0.4;
    p.y += p.vy * dt * 0.4;
    return p.z <= FALL_DEPTH ? 'fell' : null;
  }

  let mx = input.mx, my = input.my;
  const len = Math.hypot(mx, my);
  if (len > 1) { mx /= len; my /= len; }
  const tvx = mx * WALK_SPEED, tvy = my * WALK_SPEED;
  const rate = len > 0.05 ? ACCEL : FRICTION;
  p.vx = approach(p.vx, tvx, rate * dt);
  p.vy = approach(p.vy, tvy, rate * dt);
  if (len > 0.05) p.facing = Math.atan2(my, mx);

  let px = opts.push ? opts.push[0] : 0, py = opts.push ? opts.push[1] : 0;
  p.x += (p.vx + px) * dt;
  p.y += (p.vy + py) * dt;

  if (p.z > 0 || p.vz > 0) {
    p.vz -= GRAVITY * dt;
    p.z += p.vz * dt;
    if (p.z <= 0) { p.z = 0; p.vz = 0; }
  } else if (input.jump && opts.canJump) {
    p.vz = JUMP_V;
    p.z = 0.0001;
  }

  if (p.z <= 0) {
    const [tx, ty] = footTile(p);
    if (!ground(tx, ty)) { p.falling = true; p.vz = 0; }
  }
  return null;
}

function approach(v: number, target: number, d: number) {
  if (v < target) return Math.min(target, v + d);
  if (v > target) return Math.max(target, v - d);
  return v;
}

/** Apply damage; returns true if this killed the player. */
export function damage(p: Player, amount: number): boolean {
  if (!p.alive || p.shield > 0 || amount <= 0) return false;
  p.hp = Math.max(0, p.hp - amount);
  p.hurtT = 0;
  if (p.hp <= 0) { p.alive = false; return true; }
  return false;
}
