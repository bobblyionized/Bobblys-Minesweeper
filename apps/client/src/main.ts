import './styles.css';
import * as THREE from 'three';
import { FLAG_REACH, Game, randomSeed, type FiniteField, type GameConfig, type GameEvent } from '@bobbly/sim';
import { Particles } from './render/particles';
import { AVATAR_COLORS, DROP_CHANCE, FLAG_SKINS, MUTATION_CHANCE, mutated, skinById, type FlagSkin } from './render/palette';
import { Input, isTyping } from './input';
import { sfx, setVolume } from './audio';
import { BADGES, SKY_UNLOCKS, WIN_EFFECTS, loadProfile, resetProfile, saveProfile, skyUnlocked, type Profile } from './store';
import { icon } from './ui/icons';
import { Menu } from './ui/menu';
import { Chat } from './chat';
import { World } from './three/world';
import { TOP_CLOSED, TOP_OPEN } from './three/board';
import { LobbyBody } from './three/lobby';
import { skyById } from './three/sky';
import { flagPreview } from './three/previews';
import { AVATAR_HEIGHT, type AvatarPose } from './three/avatar';

type Mode = 'lobby' | 'round';

interface Chain { list: Array<[number, number]>; i: number; t: number; step: number }

interface Run {
  game: Game;
  over: boolean;
  won: boolean;
  endAt: number;
  chain: Chain | null;
  milestone: number;
  landed: boolean;
}

const LOCAL = 'me';
const VERSION = 301;
const BOARD = { width: 26, height: 26, mines: 100 };
const DROP_HEIGHT = 14;
const START_HOLD = 3;
const TIPS = [
  'MVP is calculated only based off of tiles revealed.',
  'Hold right mouse to turn the camera. Scroll to zoom in and out.',
  'A blank tile has no mines around it, so its neighbours open for you.',
  'Flags stop you from stepping on a tile by accident.',
  'Jumping over a tile does not open it.',
  'Every win has a small chance to drop a new flag.',
  'Press 1 to put your flag away or take it back out.',
  'Some flags can mutate when you win with them equipped.',
  'Type /help in chat to see commands.',
  'New skies unlock as you reveal tiles, play longer and get MVPs.',
];

const gl = document.getElementById('gl') as HTMLCanvasElement;
const overlay = document.getElementById('game') as HTMLCanvasElement;
const hud = document.getElementById('hud')!;
const ui = document.getElementById('ui')!;

let world: World;
let menu: Menu;
let chat: Chat;
const fx = new Particles();
const input = new Input(overlay);
let profile: Profile = loadProfile();
let mode: Mode = 'lobby';
let run: Run | null = null;
let demo: Game | null = null;
let padHold: { id: string; t: number } | null = null;
let emote: string | null = null;
let mutation: string | null = null;
let flagOut = true;
let fpsAcc = 0, fpsFrames = 0;
let saveTimer = 0;
let signTimer = 0;
let tipIndex = 0;
let savedDist = 9;
/** Player position before the last physics step, so drawing can blend between steps. */
const prev = { x: 0, y: 0, z: 0 };
let alpha = 1;
let fadeT = 0;
let hoverState: [number, number] | null = null;
let hoverNear = false;
const body = new LobbyBody();
const serverStart = performance.now();
const session = { games: 0, wins: 0, tiles: 0, flagsWon: 0, fastest: 0 };
const bubbles: Array<{ el: HTMLElement; until: number }> = [];
let unread = 0;

const $ = <T extends HTMLElement = HTMLElement>(k: string) => hud.querySelector<T>(`[data-h=${k}]`)!;

// ---------------------------------------------------------------------------
// Boot

async function boot() {
  try {
    await Promise.race([
      Promise.all([document.fonts.load('700 40px Merienda'), document.fonts.load('400 40px Merienda')]),
      new Promise(r => setTimeout(r, 2500)),
    ]);
  } catch { /* fall back to Georgia */ }
  world = new World(gl, overlay);
  world.skinFor = skinFor;
  buildHud();
  chat = new Chat(hud, onChat, () => input.clearKeys());
  menu = new Menu(ui, {
    profile: () => profile,
    save: () => saveProfile(profile),
    applySettings,
    resetProgress: () => { profile = resetProfile(); mutation = null; applySettings(); chat.info('Progress reset.'); },
    server: () => ({ age: (performance.now() - serverStart) / 1000, theme: skyById(profile.sky).name }),
    click: () => sfx.click(),
  });
  applySettings();
  fx.floor = (x, y) => {
    if (mode !== 'round' || !run) return null;
    const tx = Math.floor(x), ty = Math.floor(y);
    return run.game.field.inside(tx, ty) ? (run.game.field.revealed(tx, ty) ? TOP_OPEN : TOP_CLOSED) : null;
  };
  addEventListener('resize', () => world.resize());
  addEventListener('keydown', onKey);
  addEventListener('pointerdown', () => sfx.unlock(), { once: true });
  enterLobby(true);
  chat.server(`Welcome to Bobbly's Minesweeper, ${profile.name}!`);
  if (!profile.badges.includes('played')) {
    award('played');
    saveProfile(profile);
    chat.server('Walk with W A S D and jump with Space. Hold right mouse to turn the camera.');
    chat.server('Click a tile to plant a flag. Stand on a START pad to begin a round.');
  } else chat.server('Stand on a START pad to begin a round.');
  document.getElementById('loading')!.classList.add('gone');
  setTimeout(() => document.getElementById('loading')?.remove(), 600);
  last = performance.now();
  requestAnimationFrame(frame);
}

function skinFor(owner: string): FlagSkin {
  if (owner === LOCAL) {
    const s = skinById(profile.flagSkin);
    return mutation === s.id ? mutated(s) : s;
  }
  return skinById('sky');
}

function applySettings() {
  const s = profile.settings;
  setVolume(s.volume);
  if (!skyUnlocked(profile, profile.sky)) profile.sky = 'default';
  world.skyId = profile.sky;
  world.clock = s.clockTime;
  world.setOptions({
    shadows: s.shadows, pixelSize: s.pixelSize, fov: s.fov, colorblind: s.colorblind,
    selection: s.selectionBox, selectionHue: s.selectionHue, shake: s.shake, cameraLock: s.cameraLock,
    sensitivity: s.sensitivity, invertY: s.invertY, particles: s.particles,
  });
  chat?.setVisible(s.showChat);
  $('people').style.display = s.showPeople ? '' : 'none';
  $('slot').style.display = s.showHotbar ? '' : 'none';
  $('fps').style.display = s.showFps ? '' : 'none';
  ($('slot').querySelector('img') as HTMLImageElement).src = flagPreview(skinFor(LOCAL), false);
  if (run) { const me = run.game.players.get(LOCAL); if (me) { me.color = profile.color; me.flagSkin = profile.flagSkin; me.name = profile.name; } }
}

// ---------------------------------------------------------------------------
// HUD

function buildHud() {
  hud.innerHTML = `
    <div class="topbar">
      <button data-h="menu" aria-label="Menu">${icon.menu(24)}</button>
      <button data-h="chatbtn" aria-label="Chat">${icon.chat(24)}<span class="badge" data-h="unread"></span></button>
    </div>
    <div class="side">
      <button data-h="spectate">Spectate</button>
      <button data-h="menubtn">Menu</button>
      <button data-h="lobbybtn">Lobby</button>
    </div>
    <div class="info-box"><div>Mines: <span data-h="mines">0</span></div><div>Flags: <span data-h="flags">0</span></div><div>Timer: <span data-h="timer">0.00</span></div></div>
    <button class="people-toggle" data-h="ptoggle" aria-label="People">${icon.people(22)}</button>
    <button class="eye" data-h="eye" aria-label="Hide interface">${icon.eye(22)}</button>
    <div class="people" data-h="people"></div>
    <button class="slot on" data-h="slot" title="Flag (press 1)"><img alt=""><b>1</b></button>
    <div class="nametag" data-h="tag"></div>
    <div class="status" data-h="status"></div>
    <div class="pad-ring" data-h="pad"><span></span><div class="bar"><i></i></div></div>
    <div class="fps" data-h="fps"></div>
    <div class="fade" data-h="fade"></div>
    ${input.isTouch ? `<button class="touch-jump" data-h="jump" aria-label="Jump">${icon.jump(30)}</button><div class="stick" data-h="stick"><i></i></div>` : ''}`;
  const tap = (k: string, fn: () => void) => $(k).addEventListener('click', () => { if (profile.settings.uiSounds) sfx.click(); fn(); });
  tap('menu', () => menu.toggle());
  tap('menubtn', () => menu.toggle());
  tap('chatbtn', () => chat.open());
  tap('spectate', toggleSpectate);
  tap('lobbybtn', () => { if (mode === 'round') leaveRound(); else { body.place(11, 5.4); emote = null; } });
  tap('ptoggle', () => { profile.settings.showPeople = !profile.settings.showPeople; saveProfile(profile); applySettings(); });
  tap('eye', () => hud.classList.toggle('clean'));
  tap('slot', toggleFlagTool);
  const jb = hud.querySelector('[data-h=jump]');
  if (jb) jb.addEventListener('touchstart', e => { input.pressJump(); e.preventDefault(); e.stopPropagation(); }, { passive: false });
}

function toggleFlagTool() {
  flagOut = !flagOut;
  $('slot').classList.toggle('on', flagOut);
  sfx.click();
}

function peopleHtml() {
  const playing = mode === 'round' && run && !run.over;
  const row = `<div class="pr"><span>${esc(profile.name)}</span><span>${profile.wins}</span></div>`;
  return `<div class="ph"><button data-close-people aria-label="Close">${icon.close(14)}</button><span>People</span><span>Wins</span></div>
    <div class="sec ${playing ? '' : 'cur'}"><span>Lobby</span><span>-</span></div>${playing ? '' : row}
    <div class="sec ${playing ? 'cur' : ''}"><span>Playing</span><span>-</span></div>${playing ? row : ''}`;
}

let peopleKey = '';
function updateHud(dt: number) {
  const g = run?.game ?? null;
  if (g) {
    const f = g.field as FiniteField;
    $('mines').textContent = String(f.mineCount);
    $('flags').textContent = String(f.flagCount());
    $('timer').textContent = g.time.toFixed(2);
  } else { $('mines').textContent = '0'; $('flags').textContent = '0'; $('timer').textContent = '0.00'; }

  const pk = `${mode}|${run?.over}|${profile.name}|${profile.wins}`;
  if (pk !== peopleKey) {
    peopleKey = pk;
    $('people').innerHTML = peopleHtml();
    $('people').querySelector('[data-close-people]')?.addEventListener('click', () => { profile.settings.showPeople = false; saveProfile(profile); applySettings(); });
  }
  $('spectate').classList.toggle('on', world.spectate);

  const status = $('status');
  if (mode === 'lobby') status.textContent = padHold ? `Starting in ${Math.ceil(START_HOLD - padHold.t)}...` : 'Stand on a START pad to begin';
  else if (run) status.textContent = run.over ? (run.won ? 'Board cleared!' : 'Round over') : !run.landed ? 'Dropping in...' : '';

  const tag = $('tag');
  const me = run?.game.players.get(LOCAL);
  const showTag = profile.settings.showNames && (mode === 'lobby' || (me && (me.alive || me.falling)));
  const head = avatarWorld().add(new THREE.Vector3(0, AVATAR_HEIGHT + 0.3, 0));
  const pr = world.projectWorld(head);
  if (showTag && pr) {
    tag.style.display = '';
    tag.style.left = pr[0] + 'px';
    tag.style.top = pr[1] + 'px';
    const tiles = mode === 'round' && me ? `<small>(${me.revealed})</small>` : '';
    const html = `${esc(profile.name)}${tiles}`;
    if (tag.innerHTML !== html) tag.innerHTML = html;
  } else tag.style.display = 'none';

  const badge = $('unread');
  badge.textContent = String(unread);
  badge.classList.toggle('show', unread > 0 && !profile.settings.showChat);

  fadeT = Math.max(0, fadeT - dt * 2.6);
  $('fade').style.opacity = String(fadeT);

  fpsAcc += dt; fpsFrames++;
  if (fpsAcc >= 0.5) { $('fps').textContent = Math.round(fpsFrames / fpsAcc) + ' FPS'; fpsAcc = 0; fpsFrames = 0; }

  const stick = input.stickState();
  const sEl = hud.querySelector<HTMLElement>('[data-h=stick]');
  if (sEl) {
    if (stick) {
      sEl.style.display = 'block';
      sEl.style.left = stick.ox + 'px'; sEl.style.top = stick.oy + 'px';
      const dx = stick.x - stick.ox, dy = stick.y - stick.oy, d = Math.hypot(dx, dy), m = Math.min(1, 50 / (d || 1));
      (sEl.firstElementChild as HTMLElement).style.transform = `translate(${dx * m}px, ${dy * m}px)`;
    } else sEl.style.display = 'none';
  }

  const now = performance.now();
  for (let i = bubbles.length - 1; i >= 0; i--) if (now > bubbles[i].until) { bubbles[i].el.remove(); bubbles.splice(i, 1); }
  bubbles.forEach((b, i) => {
    b.el.style.display = pr ? '' : 'none';
    if (pr) { b.el.style.left = pr[0] + 'px'; b.el.style.top = (pr[1] - 22 - (bubbles.length - 1 - i) * 38) + 'px'; }
  });
}

function flashFade() { fadeT = 1; }

function toggleSpectate() {
  world.spectate = !world.spectate;
  if (world.spectate) {
    savedDist = world.cam.dist;
    world.cam.dist = Math.max(BOARD.width, BOARD.height) * 1.3;
    world.cam.pitch = 1.05;
  } else { world.resetCamera(); world.cam.dist = savedDist; }
}

// ---------------------------------------------------------------------------
// Chat

function onChat(text: string) {
  if (text.startsWith('/')) { command(text.slice(1).trim()); return; }
  chat.say(profile.name, profile.color, text);
  const el = document.createElement('div');
  el.className = 'bubble';
  el.textContent = text;
  hud.appendChild(el);
  bubbles.push({ el, until: performance.now() + 5000 });
  while (bubbles.length > 3) bubbles.shift()!.el.remove();
}

function command(c: string) {
  const [cmd, ...rest] = c.split(/\s+/);
  const arg = rest.join(' ').toLowerCase();
  switch (cmd.toLowerCase()) {
    case 'help':
      chat.info('Commands: /e dance, /e wave, /e cheer, /sky <name>, /time <0-24>, /spectate, /fps, /clear');
      break;
    case 'e': case 'emote':
      if (['dance', 'wave', 'cheer'].includes(arg)) emote = arg; else chat.info('Emotes: dance, wave, cheer');
      break;
    case 'sky': {
      const s = Object.keys(SKY_UNLOCKS).find(id => id === arg || skyById(id).name.toLowerCase() === arg);
      if (!s) { chat.info('Skies: ' + Object.keys(SKY_UNLOCKS).map(id => skyById(id).name).join(', ')); break; }
      if (!skyUnlocked(profile, s)) { chat.info(`${skyById(s).name} is locked. It needs ${SKY_UNLOCKS[s].label}.`); break; }
      profile.sky = s; saveProfile(profile); applySettings(); chat.info(`Sky set to ${skyById(s).name}.`);
      break;
    }
    case 'time': {
      const t = Number(arg);
      if (!arg || !Number.isFinite(t) || t < 0 || t > 24) { chat.info('Use /time followed by a number from 0 to 24.'); break; }
      profile.settings.clockTime = t; saveProfile(profile); applySettings();
      break;
    }
    case 'spectate': toggleSpectate(); break;
    case 'fps': profile.settings.showFps = !profile.settings.showFps; saveProfile(profile); applySettings(); break;
    case 'clear': chat.clear(); break;
    default: chat.info(`Unknown command "/${cmd}". Type /help.`);
  }
}

function server(text: string) {
  chat.server(text);
  if (!profile.settings.showChat) unread++;
}

// ---------------------------------------------------------------------------
// Keys and interaction

function onKey(e: KeyboardEvent) {
  if (isTyping(e)) return;
  if (e.code === 'Slash') { e.preventDefault(); chat.open(); input.clearKeys(); return; }
  if (e.code === 'Escape' || e.code === 'KeyM') { menu.toggle(); input.clearKeys(); return; }
  if (menu.isOpen) return;
  if (e.code === 'Digit1') toggleFlagTool();
}

// ---------------------------------------------------------------------------
// Lobby

function enterLobby(first = false) {
  mode = 'lobby';
  world.spectate = false;
  body.place(11 + (Math.random() - 0.5) * 0.8, 5.4 + (Math.random() - 0.5) * 2);
  body.facing = -Math.PI / 2;
  emote = null;
  padHold = null;
  if (!run) startDemo();
  else world.setGame(run.game);
  world.cam.yaw = 0;
  world.follow(avatarWorld().add(new THREE.Vector3(0, 0.5, 0)), 0, true);
  if (!first) { flashFade(); server('Stand on a START pad when you are ready for the next round.'); }
}

function startDemo() {
  demo = new Game({ mode: 'classic', seed: randomSeed(), ...BOARD, countdown: 0 });
  const bot = demo.addPlayer('bot', 'Bobbly', AVATAR_COLORS[1]);
  bot.shield = 1e9;
  demo.drainEvents();
  world.setGame(demo);
}

let botTarget: [number, number] | null = null;
function tickDemo(dt: number) {
  const g = demo!;
  const p = g.players.get('bot')!;
  const f = g.field as FiniteField;
  if (g.phase !== 'playing' && g.phase !== 'countdown') { startDemo(); return; }
  if (!botTarget || f.revealed(botTarget[0], botTarget[1])) {
    let best: [number, number] | null = null, bd = Infinity;
    for (let y = 0; y < f.height; y++) for (let x = 0; x < f.width; x++) {
      if (f.revealed(x, y) || f.mine(x, y)) continue;
      const d = Math.hypot(x + 0.5 - p.x, y + 0.5 - p.y) + Math.random() * 2;
      if (d < bd) { bd = d; best = [x, y]; }
    }
    botTarget = best;
    if (!best) { startDemo(); return; }
  }
  const [tx, ty] = botTarget!;
  let dx = tx + 0.5 - p.x, dy = ty + 0.5 - p.y;
  const nx = Math.floor(p.x + Math.sign(dx) * 0.6), ny = Math.floor(p.y + Math.sign(dy) * 0.6);
  if (f.mine(nx, Math.floor(p.y)) && !f.revealed(nx, Math.floor(p.y))) dx = 0;
  if (f.mine(Math.floor(p.x), ny) && !f.revealed(Math.floor(p.x), ny)) dy = 0;
  if (dx === 0 && dy === 0) { dy = 1; botTarget = null; }
  const d = Math.hypot(dx, dy) || 1;
  g.tick(dt, () => ({ mx: dx / d * 0.55, my: dy / d * 0.55, jump: false }));
  if (Math.random() < 0.01) {
    for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) {
      const fx2 = Math.floor(p.x) + x, fy2 = Math.floor(p.y) + y;
      if (f.mine(fx2, fy2) && !f.revealed(fx2, fy2) && f.flag(fx2, fy2) === undefined) { g.toggleFlag('bot', fx2, fy2); return; }
    }
  }
  g.drainEvents();
  world.setAvatar('bot', p.color, new THREE.Vector3(p.x, TOP_OPEN, p.y), p.facing, pose(Math.hypot(p.vx, p.vy), false, false, false, null, false, false), dt);
}

function lobbyFrame(dt: number) {
  const inp = input.read();
  const [mx, my] = world.turn(inp.mx, inp.my);
  if (Math.hypot(mx, my) > 0.1 || inp.jump) emote = null;
  body.step(world.lobby, mx, my, inp.jump, dt);

  const pad = body.y < 0.05 && !body.seat ? world.lobby.padAt(body.x, body.z) : null;
  if (pad && !menu.isOpen) {
    if (!padHold || padHold.id !== pad.id) { padHold = { id: pad.id, t: 0 }; sfx.tick(); }
    const before = Math.ceil(START_HOLD - padHold.t);
    padHold.t += dt;
    if (Math.ceil(START_HOLD - padHold.t) !== before && padHold.t < START_HOLD) sfx.tick();
  } else padHold = null;
  world.padProgress = padHold ? { [padHold.id]: Math.min(1, padHold.t / START_HOLD) } : {};
  const padEl = $('pad');
  if (padHold) {
    padEl.className = 'pad-ring show';
    padEl.querySelector('span')!.textContent = `Starting in ${Math.ceil(START_HOLD - padHold.t)}`;
    (padEl.querySelector('i') as HTMLElement).style.width = Math.min(100, padHold.t / START_HOLD * 100) + '%';
    if (padHold.t >= START_HOLD) { padHold = null; startRun(); return; }
  } else padEl.className = 'pad-ring';

  if (!run && demo) tickDemo(dt);

  const pos = avatarWorld();
  world.setAvatar(LOCAL, profile.color, pos, body.facing, pose(body.speed, body.y > 0.02, false, !!body.seat, emote, false, false), dt);
  followCamera(pos.clone().add(new THREE.Vector3(0, 0.6, 0)), dt);
  world.placeCamera(dt);

  signTimer -= dt;
  if (signTimer <= 0) { signTimer = 1; updateSigns(); }
}

function updateSigns() {
  const s = world.lobby.signs;
  const age = Math.floor((performance.now() - serverStart) / 1000);
  s.info.set('Server Info:', [
    'Region: Sky Island', `Age: ${age} seconds`, `Version: ${VERSION}`, 'Type: Solo Server', `Theme: ${skyById(profile.sky).name}`,
  ]);
  s.stats.set('Server Stats:', [
    `Games played: ${session.games}`, `Games won: ${session.wins}`, `Tiles revealed: ${session.tiles}`,
    `Flags won: ${session.flagsWon}`, 'Players joined: 1', `Fastest win: ${session.fastest ? session.fastest.toFixed(2) + 's' : '--'}`,
  ]);
  const g = run?.game;
  let progress = 0;
  if (g) {
    const f = g.field as FiniteField;
    progress = Math.round((1 - f.safeRemaining() / (f.width * f.height - f.mineCount)) * 100);
  }
  const me = g?.players.get(LOCAL);
  s.round.set('Round Stats:', [
    `Status: ${!g ? 'Waiting' : mode === 'round' && !run!.over ? 'Ongoing' : run!.won ? 'Won' : 'Lost'}`,
    [`MVP: ${me && me.revealed > 0 ? profile.name : 'nobody yet'}`, me ? `(${me.revealed})` : ''],
    `Progress: ${progress}% Cleared`,
  ]);
  if (age % 8 === 0) tipIndex = (tipIndex + 1) % TIPS.length;
  s.tip.set('Tip:', [TIPS[tipIndex]]);
  const mins = Math.floor(profile.timePlayed / 60);
  const best = profile.bestTimes.standard;
  s.next.set('Your Records:', [
    `Wins: ${profile.wins}`, `MVP wins: ${profile.mvpWins}`, `Fastest win: ${best ? best.toFixed(2) + 's' : '--'}`,
    `Tiles revealed: ${profile.tilesTotal}`, `Time played: ${mins} minutes`,
  ]);
}

// ---------------------------------------------------------------------------
// Rounds

function startRun() {
  menu.close();
  demo = null;
  fx.clear();
  const config: GameConfig = { mode: 'classic', seed: randomSeed(), ...BOARD, countdown: 0, randomSpawn: true, dropIn: DROP_HEIGHT };
  const game = new Game(config);
  game.addPlayer(LOCAL, profile.name, profile.color, profile.flagSkin);
  game.drainEvents();
  run = { game, over: false, won: false, endAt: 0, chain: null, milestone: 0, landed: false };
  mode = 'round';
  padHold = null;
  emote = null;
  world.setGame(game);
  world.spectate = false;
  world.cam.yaw = 0;
  const me = game.players.get(LOCAL)!;
  prev.x = me.x; prev.y = me.y; prev.z = me.z; alpha = 1;
  world.follow(new THREE.Vector3(me.x, TOP_CLOSED + me.z * 0.25 + 0.5, me.y), 0, true);
  $('pad').className = 'pad-ring';
  flashFade();
  server(`Round starting! ${BOARD.width} x ${BOARD.height}, ${BOARD.mines} mines. Good luck!`);
}

function leaveRound() {
  if (!run || mode !== 'round') return;
  if (!run.over) {
    profile.rounds++; session.games++;
    run.over = true;
    saveProfile(profile);
    server(`${profile.name} went back to the lobby.`);
  }
  enterLobby();
}

function roundFrame(dt: number) {
  const r = run!;
  const g = r.game;
  const me = g.players.get(LOCAL)!;
  if (!menu.isOpen) {
    acc += dt;
    while (acc >= STEP) {
      const raw = input.read();
      const dropping = !r.landed;
      const [mx, my] = dropping ? [0, 0] : world.turn(raw.mx, raw.my);
      if (Math.hypot(mx, my) > 0.1 || raw.jump) emote = null;
      const inp = { mx, my, jump: dropping ? false : raw.jump };
      if (inp.jump && me.alive && me.z === 0 && !me.falling && g.phase === 'playing') sfx.jump();
      prev.x = me.x; prev.y = me.y; prev.z = me.z;
      g.tick(STEP, () => inp);
      acc -= STEP;
      if (!r.landed && me.z <= 0) { r.landed = true; world.shake(8); sfx.go(); }
    }
  } else acc = 0;
  alpha = menu.isOpen ? 1 : acc / STEP;

  const pos = avatarWorld();
  if (me.alive || me.falling) {
    world.setAvatar(LOCAL, profile.color, pos, me.facing,
      pose(Math.hypot(me.vx, me.vy), me.z > 0.01, me.falling, false, emote, me.hurtT < 0.15, me.shield > 0), dt);
  }
  // While dropping in, the camera waits near the ground so the cube falls into view.
  const camY = !r.landed ? TOP_CLOSED + me.z * 0.25 : me.falling ? TOP_OPEN + Math.max(me.z, -3) : pos.y;
  followCamera(new THREE.Vector3(pos.x, camY + 0.6, pos.z), dt);
  world.placeCamera(dt);

  const flagsBlock = !profile.settings.clicksIgnoreFlags;
  if (!menu.isOpen) {
    for (const c of input.takeClicks()) {
      if (!flagOut || r.over || !r.landed) continue;
      const t = world.pickTile(c.x, c.y, flagsBlock);
      if (t) g.toggleFlag(LOCAL, t[0], t[1]);
    }
    handleEvents(g.drainEvents());
  } else input.takeClicks();

  if (r.chain) tickChain(r, dt);
  if (r.over && performance.now() >= r.endAt && (!r.chain || r.chain.i >= r.chain.list.length)) { enterLobby(); return; }

  let hover: [number, number] | null = null, near = false;
  if (input.mouseIn && !input.isTouch && !menu.isOpen && me.alive && !r.over && flagOut && r.landed) {
    hover = world.pickTile(input.mouseX, input.mouseY, flagsBlock);
    if (hover && g.field.revealed(hover[0], hover[1])) hover = null;
    if (hover) near = Math.hypot(hover[0] + 0.5 - me.x, hover[1] + 0.5 - me.y) <= FLAG_REACH;
  }
  hoverState = hover; hoverNear = near;
}

function followCamera(target: THREE.Vector3, dt: number) {
  if (world.spectate) {
    const g = run?.game ?? demo;
    const f = g?.field as FiniteField | undefined;
    world.follow(f ? new THREE.Vector3(f.width / 2, 0, f.height / 2) : target, dt);
  } else world.follow(target, dt);
}

function avatarWorld(): THREE.Vector3 {
  if (mode === 'lobby') return world.lobbyToWorld(body.x, body.z, body.y);
  const me = run?.game.players.get(LOCAL);
  if (!me) return new THREE.Vector3();
  const g = run!.game;
  // Blend between the last two physics steps; skip the blend after a teleport.
  const jump = Math.hypot(me.x - prev.x, me.y - prev.y) > 1.5;
  const k = jump ? 1 : alpha;
  const x = prev.x + (me.x - prev.x) * k, y = prev.y + (me.y - prev.y) * k, z = prev.z + (me.z - prev.z) * k;
  const tx = Math.floor(x), ty = Math.floor(y);
  const floorY = me.falling || !g.field.inside(tx, ty) || g.field.revealed(tx, ty) ? TOP_OPEN : TOP_CLOSED;
  return new THREE.Vector3(x, (me.falling ? TOP_OPEN : floorY) + z, y);
}

function pose(speed: number, airborne: boolean, falling: boolean, sitting: boolean, em: string | null, hurt: boolean, shield: boolean): AvatarPose {
  return { speed, airborne, falling, sitting, emote: em, hurt, shield };
}

// ---------------------------------------------------------------------------
// Chain explosions: every other mine goes off, left to right. Flagged mines stay put.

function startChain(r: Run) {
  const f = r.game.field as FiniteField;
  const list: Array<[number, number]> = [];
  for (let x = 0; x < f.width; x++) for (let y = 0; y < f.height; y++) {
    if (f.mine(x, y) && !f.revealed(x, y) && f.flag(x, y) === undefined) list.push([x, y]);
  }
  for (const [x, y] of list) world.armed.add(x + ',' + y);
  if (!profile.settings.chainExplosions || !list.length) { r.chain = null; return; }
  const step = Math.max(0.02, Math.min(0.1, 3 / list.length));
  r.chain = { list, i: 0, t: -0.7, step };
  r.endAt = Math.max(r.endAt, performance.now() + (0.7 + list.length * step) * 1000 + 2500);
}

function tickChain(r: Run, dt: number) {
  const c = r.chain!;
  c.t += dt;
  while (c.t >= 0 && c.i < c.list.length) {
    const [x, y] = c.list[c.i];
    const k = x + ',' + y;
    world.armed.delete(k);
    world.exploded.add(k);
    fx.explosion(x, y, profile.settings.particles ? 6 : 0);
    if (c.i % 3 === 0) sfx.explode();
    world.shake(4);
    c.i++;
    c.t -= c.step;
  }
}

// ---------------------------------------------------------------------------
// Events, progress and results

function award(id: string) {
  if (profile.badges.includes(id)) return;
  profile.badges.push(id);
  const b = BADGES.find(x => x.id === id);
  if (b?.flag && !profile.flags.includes(b.flag)) profile.flags.push(b.flag);
  server(`${profile.name} earned the badge "${b?.name ?? id}"${b?.flag ? ' and a new flag' : ''}!`);
}

function rollDrop() {
  const r = Math.random();
  const rarity = r < DROP_CHANCE.legendary ? 'legendary' : r < DROP_CHANCE.legendary + DROP_CHANCE.rare ? 'rare'
    : r < DROP_CHANCE.legendary + DROP_CHANCE.rare + DROP_CHANCE.common ? 'common' : null;
  if (!rarity) return;
  const pool = FLAG_SKINS.filter(f => f.drop && f.rarity === rarity);
  const pick = pool[Math.floor(Math.random() * pool.length)];
  const R = rarity[0].toUpperCase() + rarity.slice(1);
  if (profile.flags.includes(pick.id)) {
    profile.dupes[rarity]++;
    server(`${profile.name} found a duplicate ${R} flag: ${pick.name}.`);
  } else {
    profile.flags.push(pick.id);
    session.flagsWon++;
    server(`${profile.name} found a ${R} flag: ${pick.name}!`);
  }
}

function rollMutation() {
  const s = skinById(profile.flagSkin);
  if (!s.mutatable || mutation === s.id || Math.random() >= MUTATION_CHANCE) return;
  mutation = s.id;
  server(`${profile.name}'s ${s.name} flag MUTATED into ${mutated(s).name}! It lasts until you leave.`);
  applySettings();
}

function unlockSnapshot() {
  return {
    skies: Object.keys(SKY_UNLOCKS).filter(id => skyUnlocked(profile, id)),
    effects: WIN_EFFECTS.filter(e => profile.wins >= e.wins).map(e => e.id),
  };
}

function handleEvents(events: GameEvent[]) {
  if (!run) return;
  const r = run;
  const g = r.game;
  for (const e of events) {
    switch (e.type) {
      case 'reveal': {
        if (e.by !== LOCAL) break;
        const safe = e.cells.filter(c => c[2] >= 0);
        if (!safe.length) break;
        if (safe.length > 6) sfx.bigReveal(); else sfx.reveal(safe.length);
        const f = g.field as FiniteField;
        const pct = 1 - f.safeRemaining() / (f.width * f.height - f.mineCount);
        for (const m of [0.5, 0.9]) if (pct >= m && r.milestone < m && pct < 1) { r.milestone = m; server(`The board is ${Math.round(m * 100)}% cleared!`); }
        break;
      }
      case 'explode': {
        world.exploded.add(e.x + ',' + e.y);
        sfx.explode();
        fx.explosion(e.x, e.y);
        world.shake(18);
        if (e.by === LOCAL) {
          world.breakAvatar(LOCAL, new THREE.Vector3(e.x + 0.5, 0, e.y + 0.5));
          server(pickLine(['uh oh, incoming!!!', 'KABOOM!', `${profile.name} found a mine the hard way.`, 'that tile was NOT safe...']));
        }
        break;
      }
      case 'flag':
        if (e.by === LOCAL) { if (e.owner) sfx.flag(); else sfx.unflag(); }
        break;
      case 'hurt':
        if (e.id === LOCAL) sfx.hurt();
        break;
      case 'fall':
        if (e.id === LOCAL) { sfx.fall(); world.shake(6); server(`${profile.name} fell off the board!`); }
        break;
      case 'death': {
        if (e.id !== LOCAL || e.cause === 'mine') break;
        world.breakAvatar(LOCAL, null);
        sfx.explode();
        server(e.cause === 'fall' ? `${profile.name} fell off the edge of the world...` : `${profile.name} is out!`);
        break;
      }
      case 'bigNumber':
        if (e.id === LOCAL) {
          server(`${profile.name} found a ${e.n}!`);
          if (e.n >= 6) award('six');
          if (e.n >= 7) award('seven');
        }
        break;
      case 'phase':
        if (e.phase === 'won' || e.phase === 'lost') endRound(e.phase === 'won');
        break;
    }
  }
}

function endRound(won: boolean) {
  if (!run || run.over) return;
  const r = run;
  r.over = true;
  r.won = won;
  r.endAt = performance.now() + (won ? 4500 : 3000);
  const g = r.game;
  const me = g.players.get(LOCAL)!;
  const before = unlockSnapshot();

  profile.rounds++;
  session.games++;
  profile.tilesTotal += me.revealed;
  session.tiles += me.revealed;
  if (!me.alive) profile.deaths++;
  if (profile.tilesTotal >= 2000) award('tiles2000');

  if (won) {
    sfx.win();
    session.wins++;
    if (!session.fastest || g.time < session.fastest) session.fastest = g.time;
    const f = g.field as FiniteField;
    const cx = f.width / 2, cy = f.height / 2, spread = Math.max(f.width, f.height);
    const eff = profile.winEffect;
    if (eff === 'fireworks') fx.fireworks(cx, cy, spread); else if (eff === 'starfall') fx.starfall(cx, cy, spread);
    else if (eff === 'rings') fx.rings(me.x, me.y); else fx.confetti(cx, cy, spread);
    emote = 'cheer';
    const t = g.time.toFixed(2);
    if (g.time < 30) server(`WHAT?! ${t}s?! That's unreal!`);
    else if (g.time < 60) server(`Wow! ${t}s is pretty decent!`);
    else if (g.time < 120) server(`${t}s. Nice and steady!`);
    else server(`Cleared in ${t}s. A win is a win!`);
    if (me.revealed > 0) { server(`MVP: ${profile.name} (${me.revealed} tiles)`); profile.mvpWins++; }
    profile.wins++;
    for (const [n, id] of [[1, 'win1'], [10, 'win10'], [50, 'win50'], [100, 'win100'], [250, 'win250'], [500, 'win500'], [1000, 'win1000']] as const)
      if (profile.wins >= n) award(id);
    const prev = profile.bestTimes.standard;
    if (!prev || g.time < prev) { profile.bestTimes.standard = g.time; if (prev) server(`New best time: ${t}s!`); }
    if (g.time < 60) award('fast');
    rollDrop();
    rollMutation();
  } else {
    sfx.lose();
    startChain(r);
  }
  const after = unlockSnapshot();
  for (const s of after.skies) if (!before.skies.includes(s)) server(`New sky unlocked: ${skyById(s).name}! Find it in Menu > Customization.`);
  for (const e of after.effects) if (!before.effects.includes(e)) server(`New win effect unlocked: ${WIN_EFFECTS.find(x => x.id === e)!.name}!`);
  saveProfile(profile);
}

function pickLine(lines: string[]) { return lines[Math.floor(Math.random() * lines.length)]; }

// ---------------------------------------------------------------------------
// Loop

let last = performance.now();
let acc = 0;
const STEP = 1 / 60;

function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  step(dt);
  requestAnimationFrame(frame);
}

function step(dt: number) {
  fx.update(dt);
  chat.tick(dt);
  input.enabled = !menu.isOpen && !chat.typing;
  hud.classList.toggle('menu-open', menu.isOpen);
  const cam = input.takeCamera();
  if (!menu.isOpen) world.applyCamera(cam);
  hoverState = null;
  if (mode === 'round' && run) roundFrame(dt);
  else lobbyFrame(dt);
  world.render(dt, mode === 'round' ? hoverState : null, hoverNear, fx);
  updateHud(dt);
  if (!document.hidden) profile.timePlayed += dt;
  saveTimer += dt;
  if (saveTimer > 15) { saveTimer = 0; saveProfile(profile); }
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

// Test hook for automated checks.
(window as unknown as Record<string, unknown>).__bobbly = {
  get run() { return run; }, get mode() { return mode; }, get world() { return world; }, get profile() { return profile; },
  get menu() { return menu; }, get chat() { return chat; }, input, body, startRun, enterLobby, step, command,
};

void boot();
