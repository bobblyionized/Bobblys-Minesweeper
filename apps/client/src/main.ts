import './styles.css';
import * as THREE from 'three';
import {
  chainStep, DROP_HEIGHT, FLAG_REACH, Game, MAX_PLAYERS, MirrorField, randomSeed, REPLAY_TIME, START_HOLD,
  touchedTiles, type FiniteField, type GameEvent, type PlayerInfo, type PosMsg, type RoundSnap, type ServerMsg,
} from '@bobbly/sim';
import { Particles } from './render/particles';
import { AVATAR_COLORS, DROP_CHANCE, FLAG_SKINS, MUTATION_CHANCE, mutated, skinById, type FlagSkin } from './render/palette';
import { Input, isTyping } from './input';
import { setMusic, setMusicVolume, sfx, setVolume } from './audio';
import { BADGES, SKY_UNLOCKS, WIN_EFFECTS, loadProfile, normalizeProfile, resetProfile, saveProfile, skyUnlocked, type Profile } from './store';
import { loadSession, signIn, signOut, uploadProfile, type Session } from './account';
import { icon } from './ui/icons';
import { Menu } from './ui/menu';
import { Chat } from './chat';
import { World } from './three/world';
import { TOP_CLOSED, TOP_OPEN } from './three/board';
import { LobbyBody, LOBBY_SPAWN, PRACTICE } from './three/lobby';
import { skyById } from './three/sky';
import { flagPreview } from './three/previews';
import { AVATAR_HEIGHT, type AvatarPose } from './three/avatar';
import { deviceId, listRooms, LocalLink, NetLink, newPublicRoom, pickRoom, privateRoom, randomCode, type Link, type RoomListing } from './net';

type Mode = 'lobby' | 'round';

interface Chain { list: Array<[number, number]>; i: number; t: number; step: number }

/** The board the room is playing (or last played), as this client sees it. */
interface Board {
  game: Game;
  field: MirrorField;
  players: string[];
  /** This client is playing in it. */
  mine: boolean;
  over: boolean;
  won: boolean;
  endAt: number;
  chain: Chain | null;
  landed: boolean;
  dead: Set<string>;
  tiles: Map<string, number>;
  diedAt: number;
  milestone: number;
  /** Players whose avatar has already shattered. */
  broken: Set<string>;
}

interface Peer { info: PlayerInfo; snaps: Array<PosMsg & { at: number }>; tag: HTMLElement; pos: THREE.Vector3 | null }

const VERSION = '0.9';
const UPDATE_LOG = [
  'Everyone joins public servers now, up to 6 players.',
  'One mine takes the whole team down, with a replay.',
  'Shift lock is back. Arrow keys turn the camera.',
  'New top-down camera mode in Settings.',
  'A bigger island, a garden and a practice board.',
  'Pixel-art textures and blocky models.',
  'Votekick, music and cloud save.',
];
const DEMO_BOARD = { width: 26, height: 26, mines: 100 };
const SPAWN_OFFSETS: Array<[number, number]> = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
const INTERP_DELAY = 110;
const TIPS = [
  'MVP is calculated only based off of tiles revealed.',
  'Hold right mouse to turn the camera. Scroll to zoom in and out.',
  'A blank tile has no mines around it, so its neighbours open for you.',
  'Flags stop you from stepping on a tile by accident.',
  'Even barely touching a tile steps on it. Watch your edges.',
  'Every win has a small chance to drop a new flag.',
  'Press 1 to put your flag away or take it back out.',
  'Open Menu > Servers to find other players or make a private server.',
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
let link: Link | null = null;
let myId = '';
let region = '';
let roomJoinedAt = performance.now();
const peers = new Map<string, Peer>();
let board: Board | null = null;
let demo: Game | null = null;
let starting: number | null = null;
let padOn = false;
let padT = 0;
let emote: string | null = null;
let mutation: string | null = null;
let flagOut = true;
let fpsAcc = 0, fpsFrames = 0;
let saveTimer = 0;
let signTimer = 0;
let posTimer = 0;
let tipIndex = 0;
let savedDist = 9;
let fadeT = 0;
let hoverState: [number, number] | null = null;
let hoverNear = false;
let lastHello = '';
let serverList: RoomListing[] | null = null;
let serverError = false;
let booted = false;
const pending = new Map<string, number>();
const prev = { x: 0, y: 0, z: 0 };
let alpha = 1;
const body = new LobbyBody();
let session = { games: 0, wins: 0, tiles: 0, flagsWon: 0, fastest: 0, joined: 0 };
const bubbles: Array<{ el: HTMLElement; until: number; id: string }> = [];
let unread = 0;
let account: Session | null = loadSession();
const cloud = { busy: false, message: '', lastSaved: 0, lastJson: '' };
let cloudTimer = 0;
/** The camera looks at the mine that ended the round for a moment before the chain. */
let replay: { x: number; y: number; by: string; until: number } | null = null;
let vote: { target: string; by: string; yes: number; no: number; need: number; endsAt: number; voted: boolean } | null = null;
const kickedFrom: string[] = [];
const DID = deviceId();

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
    servers: () => ({
      kind: link?.kind ?? 'solo', room: link?.room ?? 'solo', region, players: peers.size + 1,
      age: (performance.now() - roomJoinedAt) / 1000, theme: skyById(profile.sky).name, rooms: serverList, error: serverError,
    }),
    refreshServers,
    joinRoom: id => joinRoom(id),
    quickPlay: () => void quickPlay(),
    createPrivate: () => {
      const code = randomCode(5);
      joinRoom(privateRoom(code));
      chat.info(`Private server created. Share the code ${code} so friends can join from Menu > Servers.`);
    },
    joinCode: code => joinRoom(privateRoom(code)),
    newPublic: () => joinRoom(newPublicRoom()),
    account: () => ({ user: account?.username ?? null, busy: cloud.busy, message: cloud.message, lastSaved: cloud.lastSaved }),
    signIn: (kind, u, p) => void doSignIn(kind, u, p),
    signOut: () => { const s = account; account = null; cloud.message = 'Logged out. Your progress stays on this device.'; if (s) void signOut(s); menu.render(); },
    saveNow: () => void cloudSave(true, true),
    click: () => sfx.click(),
  });
  applySettings();
  fx.floor = (x, y) => {
    if (!board) return null;
    const tx = Math.floor(x), ty = Math.floor(y);
    return board.field.inside(tx, ty) ? (board.field.revealed(tx, ty) ? TOP_OPEN : TOP_CLOSED) : null;
  };
  addEventListener('resize', () => world.resize());
  addEventListener('keydown', onKey);
  addEventListener('pointerdown', () => sfx.unlock(), { once: true });
  world.lobby.floorHook = practiceFloor;
  newPractice();
  startDemo();
  enterLobby(true);
  last = performance.now();
  requestAnimationFrame(frame);
  await quickPlay(true);
}

function finishLoading() {
  if (booted) return;
  booted = true;
  document.getElementById('loading')?.classList.add('gone');
  setTimeout(() => document.getElementById('loading')?.remove(), 600);
  chat.server(`Welcome to Bobbly's Minesweeper, ${profile.name}!`);
  if (!profile.badges.includes('played')) {
    award('played');
    saveProfile(profile);
    chat.server('Walk with W A S D and jump with Space. Hold right mouse to turn the camera, and click tiles to flag them.');
  }
}

function skinFor(owner: string): FlagSkin {
  if (owner === myId) {
    const s = skinById(profile.flagSkin);
    return mutation === s.id ? mutated(s) : s;
  }
  if (owner === 'bot') return skinById('sky');
  return skinById(peers.get(owner)?.info.flag ?? 'classic');
}

function applySettings() {
  const s = profile.settings;
  setVolume(s.volume);
  setMusicVolume(s.musicVolume);
  if (!skyUnlocked(profile, profile.sky)) profile.sky = 'default';
  world.skyId = profile.sky;
  world.clock = s.clockTime;
  world.setOptions({
    shadows: s.shadows, pixelSize: s.pixelSize, fov: s.fov, colorblind: s.colorblind,
    selection: s.selectionBox, selectionHue: s.selectionHue, shake: s.shake, cameraLock: s.cameraLock,
    sensitivity: s.sensitivity, invertY: s.invertY, particles: s.particles, topDown: s.topDown,
  });
  chat?.setVisible(s.showChat);
  $('people').style.display = s.showPeople ? '' : 'none';
  $('slot').style.display = s.showHotbar ? '' : 'none';
  $('fps').style.display = s.showFps ? '' : 'none';
  ($('slot').querySelector('img') as HTMLImageElement).src = flagPreview(skinFor(myId), false);
  sendHello();
}

function sendHello(force = false) {
  if (!link || !myId) return;
  const h = { t: 'hello' as const, name: profile.name, color: profile.color, flag: profile.flagSkin, wins: profile.wins, did: DID };
  const key = JSON.stringify(h);
  if (key === lastHello && !force) return;
  lastHello = key;
  link.send(h);
}

// ---------------------------------------------------------------------------
// Cloud save

async function doSignIn(kind: 'register' | 'login', username: string, password: string) {
  if (cloud.busy) return;
  cloud.busy = true;
  cloud.message = kind === 'register' ? 'Creating your account...' : 'Logging in...';
  menu.render();
  try {
    const res = await signIn(kind, username, password);
    account = res.session;
    if (res.profile && confirm('This account already has a cloud save.\n\nOK: load the cloud save here.\nCancel: keep this device\'s progress and upload it instead.')) {
      profile = normalizeProfile(res.profile);
      mutation = null;
      saveProfile(profile);
      applySettings();
      cloud.lastJson = JSON.stringify(profile);
      cloud.lastSaved = Date.now();
      cloud.message = 'Loaded your cloud save.';
    } else {
      if (kind === 'register' && profile.name === 'Player') { profile.name = username.trim().slice(0, 16); saveProfile(profile); applySettings(); }
      await cloudSave(true);
      cloud.message = kind === 'register' ? 'Account created. Your progress is saved to the cloud.' : "Logged in. This device's progress is now your cloud save.";
    }
  } catch (e) {
    cloud.message = e instanceof Error ? e.message : 'Something went wrong.';
  }
  cloud.busy = false;
  menu.render();
}

async function cloudSave(force: boolean, report = false) {
  if (!account) return;
  const text = JSON.stringify(profile);
  if (!force && text === cloud.lastJson) return;
  try {
    await uploadProfile(account, profile);
    cloud.lastJson = text;
    cloud.lastSaved = Date.now();
    if (report) cloud.message = 'Saved to the cloud.';
  } catch (e) {
    if (!loadSession()) { account = null; cloud.message = 'Your session ran out. Log in again to keep saving to the cloud.'; }
    else if (report) cloud.message = e instanceof Error ? e.message : 'Save failed.';
  }
  if (report) menu.render();
}

// ---------------------------------------------------------------------------
// Rooms

function connect(next: Link) {
  if (link) { link.onMessage = () => {}; link.onClose = () => {}; link.close(); }
  for (const p of peers.values()) p.tag.remove();
  peers.clear();
  for (const b of bubbles) b.el.remove();
  bubbles.length = 0;
  board = null;
  myId = '';
  lastHello = '';
  starting = null;
  padOn = false;
  pending.clear();
  session = { games: 0, wins: 0, tiles: 0, flagsWon: 0, fastest: 0, joined: 0 };
  link = next;
  next.onMessage = m => { if (link === next) onServer(m); };
  next.onClose = reason => {
    if (link !== next) return;
    chat.info(`Lost the connection to the server (${reason}). Playing solo.`);
    connect(new LocalLink());
  };
  startDemo();
  enterLobby(true);
}

function joinRoom(id: string) {
  chat.info(id.startsWith('p-') ? `Joining private server ${id.slice(2)}...` : `Joining server ${id.slice(2)}...`);
  connect(new NetLink(id));
}

async function quickPlay(first = false) {
  try {
    const rooms = await listRooms();
    serverList = rooms;
    serverError = false;
    const pick = pickRoom(rooms, [...kickedFrom, ...(first ? [] : [link?.room ?? ''])]);
    joinRoom(pick ?? newPublicRoom());
  } catch {
    serverError = true;
    if (first || link?.kind !== 'solo') {
      connect(new LocalLink());
      chat.info("Couldn't reach the online servers, so you're playing solo. Try Menu > Servers later.");
    }
  }
}

function refreshServers() {
  serverList = null;
  menu.render();
  listRooms().then(r => { serverList = r; serverError = false; }, () => { serverList = null; serverError = true; }).finally(() => menu.render());
}

function addPeer(info: PlayerInfo, pos: PosMsg | null) {
  if (info.id === myId) return;
  const old = peers.get(info.id);
  if (old) { old.info = info; return; }
  const tag = document.createElement('div');
  tag.className = 'nametag';
  hud.appendChild(tag);
  peers.set(info.id, { info, snaps: pos ? [{ ...pos, at: performance.now() }] : [], tag, pos: null });
}

function nameOf(id: string) { return id === myId ? profile.name : peers.get(id)?.info.name ?? 'Someone'; }

function onServer(m: ServerMsg) {
  switch (m.t) {
    case 'meta': region = m.region; break;
    case 'welcome': {
      myId = m.id;
      roomJoinedAt = performance.now();
      for (const p of m.players) addPeer(p, p.pos);
      starting = m.starting;
      sendHello(true);
      session.joined = 1 + peers.size;
      if (m.round) setBoard(m.round);
      finishLoading();
      if (link?.kind === 'online') {
        const n = peers.size;
        server(`You joined ${link.room.startsWith('p-') ? 'private server ' : 'server '}${link.room.slice(2)}. ${n === 0 ? "You're the only one here for now." : `${n} other player${n > 1 ? 's' : ''} here.`}`);
      } else server('Playing solo. Stand on a START pad to begin a round.');
      break;
    }
    case 'join':
      if (m.p.id === myId) break;
      if (!peers.has(m.p.id)) { session.joined++; server(`${m.p.name} joined the server.`); }
      addPeer(m.p, null);
      break;
    case 'info': { const p = peers.get(m.p.id); if (p) p.info = m.p; break; }
    case 'leave': {
      const p = peers.get(m.id);
      if (!p) break;
      p.tag.remove();
      peers.delete(m.id);
      server(`${p.info.name} left the server.`);
      break;
    }
    case 'pos': {
      const p = peers.get(m.id);
      if (!p) break;
      p.snaps.push({ ...m, at: performance.now() });
      if (p.snaps.length > 30) p.snaps.splice(0, p.snaps.length - 30);
      break;
    }
    case 'starting':
      if (m.left !== null && m.left !== starting) sfx.tick();
      starting = m.left;
      break;
    case 'round': setBoard(m.snap); break;
    case 'reveal': onReveal(m.cells, m.by); break;
    case 'flag':
      if (!board) break;
      board.field.setFlag(m.x, m.y, m.owner ?? undefined);
      if (m.by === myId) { if (m.owner) sfx.flag(); else sfx.unflag(); }
      break;
    case 'boom': onBoom(m.x, m.y, m.by); break;
    case 'out':
      board?.dead.add(m.id);
      if (m.id !== myId) server(`${nameOf(m.id)} is out.`);
      break;
    case 'end': endRound(m); break;
    case 'chat': {
      const color = m.id === myId ? profile.color : peers.get(m.id)?.info.color ?? '#ffffff';
      chat.say(nameOf(m.id), color, m.text);
      if (!profile.settings.showChat) unread++;
      bubble(m.id, m.text);
      break;
    }
    case 'vote':
      if (!vote || vote.target !== m.target) server(`${nameOf(m.by)} started a vote to kick ${nameOf(m.target)}.`);
      vote = { target: m.target, by: m.by, yes: m.yes, no: m.no, need: m.need, endsAt: Date.now() + m.left * 1000, voted: vote?.target === m.target ? vote.voted || m.by === myId : m.by === myId };
      break;
    case 'voteend':
      server(m.passed ? `${nameOf(m.target)} was kicked by vote.` : `The vote to kick ${nameOf(m.target)} failed.`);
      vote = null;
      break;
    case 'kicked': {
      const room = link?.room ?? '';
      if (room) kickedFrom.push(room);
      if (link) link.onClose = () => {};
      chat.info('You were kicked from that server by a vote. Finding another one...');
      void quickPlay();
      break;
    }
    case 'full':
      chat.info('That server is full. Finding another one...');
      joinRoom(newPublicRoom());
      break;
  }
}

// ---------------------------------------------------------------------------
// Board from the server

function setBoard(snap: RoundSnap) {
  const field = new MirrorField(snap.w, snap.h, snap.mines, snap.spawn);
  for (const [x, y, n] of snap.cells) field.apply(x, y, n);
  for (const [x, y, o] of snap.flags) field.setFlag(x, y, o);
  const game = new Game({ mode: 'classic', seed: 0, countdown: 0, dropIn: DROP_HEIGHT, remote: { localId: myId, field } });
  if (snap.started) { game.timing = true; game.time = snap.time; }
  const playing = snap.players.includes(myId) && !snap.over;
  demo = null;
  board = {
    game, field, players: snap.players, mine: playing, over: snap.over, won: false, endAt: 0, chain: null,
    landed: false, dead: new Set(snap.dead), tiles: new Map(), diedAt: 0, milestone: 0, broken: new Set(snap.dead),
  };
  replay = null;
  world.setGame(game);
  for (const [x, y] of snap.exploded) world.exploded.add(x + ',' + y);
  if (!playing) {
    if (!snap.over) server("A round started. You'll be in the next one; watch it from the lobby or press Spectate.");
    return;
  }
  const me = game.addPlayer(myId, profile.name, profile.color, profile.flagSkin);
  const [ox, oy] = SPAWN_OFFSETS[Math.max(0, snap.players.indexOf(myId)) % SPAWN_OFFSETS.length];
  me.x = snap.spawn.x + ox + 0.5;
  me.y = snap.spawn.y + oy + 0.5;
  game.drainEvents();
  prev.x = me.x; prev.y = me.y; prev.z = me.z; alpha = 1;
  pending.clear();
  mode = 'round';
  padOn = false;
  emote = null;
  world.spectate = false;
  world.cam.yaw = 0;
  world.follow(new THREE.Vector3(me.x, TOP_CLOSED + me.z * 0.25 + 0.5, me.y), 0, true);
  $('pad').className = 'pad-ring';
  flashFade();
  server(`Round starting! ${snap.w} x ${snap.h}, ${snap.mines} mines${snap.players.length > 1 ? `, ${snap.players.length} players` : ''}. Good luck!`);
}

function onReveal(cells: Array<[number, number, number]>, by: string) {
  const b = board;
  if (!b) return;
  for (const [x, y, n] of cells) b.field.apply(x, y, n);
  b.game.markRevealed(cells);
  for (const [x, y] of cells) pending.delete(x + ',' + y);
  const safe = cells.filter(c => c[2] >= 0);
  b.tiles.set(by, (b.tiles.get(by) ?? 0) + safe.length);
  if (by !== myId || !safe.length) return;
  const me = b.game.players.get(myId);
  if (me) me.revealed += safe.length;
  if (safe.length > 6) sfx.bigReveal(); else sfx.reveal(safe.length);
  const big = Math.max(...safe.map(c => c[2]));
  if (big >= 6) {
    server(`${profile.name} found a ${big}!`);
    award('six');
    if (big >= 7) award('seven');
  }
  const f = b.field;
  const pct = 1 - f.safeRemaining() / (f.width * f.height - f.mineCount);
  for (const m of [0.5, 0.9]) if (pct >= m && b.milestone < m && pct < 1) { b.milestone = m; server(`The board is ${Math.round(m * 100)}% cleared!`); }
}

/** A mine went off: the whole team goes down. The camera shows the mine, then everyone shatters. */
function onBoom(x: number, y: number, by: string) {
  const b = board;
  if (!b) return;
  world.exploded.add(x + ',' + y);
  for (const id of b.players) b.dead.add(id);
  const me = b.game.players.get(myId);
  if (me) { me.alive = false; me.hp = 0; }
  b.diedAt = performance.now();
  fx.explosion(x, y);
  sfx.explode();
  world.shake(16);
  breakPlayer(by, new THREE.Vector3(x + 0.5, 0, y + 0.5));
  replay = { x, y, by, until: performance.now() + REPLAY_TIME * 1000 };
  showBanner(`${nameOf(by)} stepped on a mine!`);
  server(by === myId
    ? pickLine(['uh oh, incoming!!!', 'KABOOM!', `${profile.name} found a mine the hard way.`, 'that tile was NOT safe...'])
    : pickLine([`uh oh, ${nameOf(by)} hit a mine!`, `KABOOM! ${nameOf(by)} took everyone with them.`, `${nameOf(by)} found a mine the hard way.`]));
}

function breakPlayer(id: string, from: THREE.Vector3 | null) {
  const b = board;
  if (!b || b.broken.has(id)) return;
  b.broken.add(id);
  world.breakAvatar(id, from);
}

/** After the replay, everyone left on the board shatters too. */
function tickReplay() {
  if (!replay || performance.now() < replay.until) return;
  const from = new THREE.Vector3(replay.x + 0.5, 0, replay.y + 0.5);
  if (board) for (const id of board.players) breakPlayer(id, from);
  replay = null;
  hideBanner();
}

let bannerTimer = 0;
function showBanner(text: string, ms = REPLAY_TIME * 1000 + 600) {
  const el = $('banner');
  el.textContent = text;
  el.className = 'banner small show';
  clearTimeout(bannerTimer);
  bannerTimer = window.setTimeout(hideBanner, ms);
}
function hideBanner() { $('banner').className = 'banner small'; }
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
      <button data-h="kickbtn">Votekick</button>
    </div>
    <div class="info-box"><div>Mines: <span data-h="mines">0</span></div><div>Flags: <span data-h="flags">0</span></div><div>Timer: <span data-h="timer">0.00</span></div></div>
    <button class="people-toggle" data-h="ptoggle" aria-label="People">${icon.people(22)}</button>
    <button class="eye" data-h="eye" aria-label="Hide interface">${icon.eye(22)}</button>
    <div class="people" data-h="people"></div>
    <button class="slot on" data-h="slot" title="Flag (press 1)"><img alt=""><b>1</b></button>
    <div class="nametag" data-h="tag"></div>
    <div class="crosshair" data-h="cross"></div>
    <div class="status" data-h="status"></div>
    <div class="banner small" data-h="banner"></div>
    <div class="vote-box" data-h="vote"></div>
    <div class="kick-list" data-h="kicklist"></div>
    <div class="pad-ring" data-h="pad"><span></span><div class="bar"><i></i></div></div>
    <div class="fps" data-h="fps"></div>
    <div class="fade" data-h="fade"></div>
    ${input.isTouch ? `<button class="touch-jump" data-h="jump" aria-label="Jump">${icon.jump(30)}</button><div class="stick" data-h="stick"><i></i></div>` : ''}`;
  const tap = (k: string, fn: () => void) => $(k).addEventListener('click', () => { if (profile.settings.uiSounds) sfx.click(); fn(); });
  tap('menu', () => menu.toggle());
  tap('menubtn', () => menu.toggle());
  tap('chatbtn', () => chat.open());
  tap('spectate', toggleSpectate);
  tap('lobbybtn', () => { if (mode === 'round') leaveRound(); else { body.place(LOBBY_SPAWN.x, LOBBY_SPAWN.z, world.lobby); emote = null; } });
  tap('kickbtn', toggleKickList);
  $('kicklist').addEventListener('click', e => {
    const t = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-kick]');
    if (!t) return;
    link?.send({ t: 'votekick', target: t.dataset.kick! });
    $('kicklist').classList.remove('show');
  });
  $('vote').addEventListener('click', e => {
    const t = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-ballot]');
    if (t) castBallot(t.dataset.ballot === 'yes');
  });
  tap('ptoggle', () => { profile.settings.showPeople = !profile.settings.showPeople; saveProfile(profile); applySettings(); });
  tap('eye', () => hud.classList.toggle('clean'));
  tap('slot', toggleFlagTool);
  const jb = hud.querySelector('[data-h=jump]');
  if (jb) jb.addEventListener('touchstart', e => { input.pressJump(); e.preventDefault(); e.stopPropagation(); }, { passive: false });
}

function toggleKickList() {
  const el = $('kicklist');
  if (el.classList.contains('show')) { el.classList.remove('show'); return; }
  const others = [...peers.values()];
  el.innerHTML = peers.size + 1 < 3
    ? '<p>Votekick needs at least 3 players in the server.</p>'
    : '<p>Start a vote to kick:</p>' + others.map(p => `<button data-kick="${esc(p.info.id)}">${esc(p.info.name)}</button>`).join('');
  el.classList.add('show');
}

function castBallot(yes: boolean) {
  if (!vote || vote.voted || vote.target === myId) return;
  vote.voted = true;
  link?.send({ t: 'ballot', yes });
}

function renderVote() {
  const el = $('vote');
  if (!vote) { el.className = 'vote-box'; return; }
  const left = Math.max(0, Math.ceil((vote.endsAt - Date.now()) / 1000));
  const mine = vote.target === myId;
  const html = `<b>Votekick ${esc(nameOf(vote.target))}?</b><span>${vote.yes} / ${vote.need} yes &middot; ${left}s</span>`
    + (mine ? '<em>A vote to kick you is running.</em>'
      : vote.voted ? '<em>You voted.</em>'
      : '<div><button data-ballot="yes">Yes (Y)</button><button data-ballot="no">No (N)</button></div>');
  if (el.innerHTML !== html) el.innerHTML = html;
  el.className = 'vote-box show';
}

function toggleFlagTool() {
  flagOut = !flagOut;
  $('slot').classList.toggle('on', flagOut);
  sfx.click();
}

function playingIds(): Set<string> {
  const b = board;
  if (!b || b.over) return new Set();
  return new Set(b.players.filter(id => !b.dead.has(id) && (id === myId || peers.has(id))));
}

function peopleHtml() {
  const playing = playingIds();
  const all: Array<{ id: string; name: string; wins: number }> = [{ id: myId, name: profile.name, wins: profile.wins }];
  for (const [id, p] of peers) all.push({ id, name: p.info.name, wins: p.info.wins });
  const row = (p: { id: string; name: string; wins: number }) => `<div class="pr${p.id === myId ? ' me' : ''}"><span>${esc(p.name)}</span><span>${p.wins}</span></div>`;
  const inRound = all.filter(p => playing.has(p.id)), inLobby = all.filter(p => !playing.has(p.id));
  return `<div class="ph"><button data-close-people aria-label="Close">${icon.close(14)}</button><span>People</span><span>Wins</span></div>
    <div class="sec ${inRound.some(p => p.id === myId) ? '' : 'cur'}"><span>Lobby</span><span>${inLobby.length}</span></div>${inLobby.map(row).join('')}
    <div class="sec ${inRound.some(p => p.id === myId) ? 'cur' : ''}"><span>Playing</span><span>${inRound.length}</span></div>${inRound.map(row).join('')}`;
}

let peopleKey = '';
function updateHud(dt: number) {
  const g = board?.game ?? null;
  if (g && board) {
    $('mines').textContent = String(board.field.mineCount);
    $('flags').textContent = String(board.field.flagCount());
    $('timer').textContent = g.time.toFixed(2);
  } else { $('mines').textContent = '0'; $('flags').textContent = '0'; $('timer').textContent = '0.00'; }

  const playing = playingIds();
  const pk = `${profile.name}|${profile.wins}|${[...peers.values()].map(p => p.info.name + p.info.wins).join(',')}|${[...playing].join(',')}`;
  if (pk !== peopleKey) {
    peopleKey = pk;
    $('people').innerHTML = peopleHtml();
    $('people').querySelector('[data-close-people]')?.addEventListener('click', () => { profile.settings.showPeople = false; saveProfile(profile); applySettings(); });
  }
  $('spectate').classList.toggle('on', world.spectate);
  $('cross').style.display = input.shiftLocked && !world.spectate ? '' : 'none';

  const status = $('status');
  if (mode === 'lobby') {
    status.textContent = board && !board.over ? 'Round in progress. You can spectate it.'
      : starting !== null ? `Starting in ${starting}...` : 'Stand on a START pad to begin';
  } else if (board) {
    const me = board.game.players.get(myId);
    status.textContent = board.over ? (board.won ? 'Board cleared!' : 'Round over') : !board.landed ? 'Dropping in...' : me && !me.alive ? 'You blew up' : '';
  }

  const tag = $('tag');
  const mePos = avatarWorld();
  const mePr = world.projectWorld(mePos.clone().add(new THREE.Vector3(0, AVATAR_HEIGHT + 0.3, 0)));
  const me = board?.game.players.get(myId);
  const showMe = profile.settings.showNames && (mode === 'lobby' || (me && (me.alive || me.falling)));
  placeTag(tag, showMe ? mePr : null, profile.name, mode === 'round' && me ? me.revealed : null);

  const now = performance.now();
  for (let i = bubbles.length - 1; i >= 0; i--) if (now > bubbles[i].until) { bubbles[i].el.remove(); bubbles.splice(i, 1); }
  const stack = new Map<string, number>();
  for (let i = bubbles.length - 1; i >= 0; i--) {
    const b = bubbles[i];
    const at = b.id === myId ? mePos : peers.get(b.id)?.pos;
    const pr = at ? world.projectWorld(at.clone().add(new THREE.Vector3(0, AVATAR_HEIGHT + 0.3, 0))) : null;
    const k = stack.get(b.id) ?? 0;
    stack.set(b.id, k + 1);
    b.el.style.display = pr ? '' : 'none';
    if (pr) { b.el.style.left = pr[0] + 'px'; b.el.style.top = (pr[1] - 24 - k * 38) + 'px'; }
  }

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
}

function placeTag(tag: HTMLElement, pr: [number, number, number] | null, name: string, tiles: number | null) {
  if (!pr || !profile.settings.showNames) { tag.style.display = 'none'; return; }
  tag.style.display = '';
  tag.style.left = pr[0] + 'px';
  tag.style.top = pr[1] + 'px';
  const html = esc(name) + (tiles !== null ? `<small>(${tiles})</small>` : '');
  if (tag.innerHTML !== html) tag.innerHTML = html;
}

function flashFade() { fadeT = 1; }

function toggleSpectate() {
  world.spectate = !world.spectate;
  if (world.spectate) {
    savedDist = world.cam.dist;
    const f = board?.field ?? demo?.field as FiniteField | undefined;
    world.cam.dist = f ? Math.max(f.width, f.height) * 1.3 : 34;
    world.cam.pitch = 1.05;
  } else { world.resetCamera(); world.cam.dist = savedDist; }
}

// ---------------------------------------------------------------------------
// Chat

function onChat(text: string) {
  if (text.startsWith('/')) { command(text.slice(1).trim()); return; }
  link?.send({ t: 'chat', text });
}

function bubble(id: string, text: string) {
  const el = document.createElement('div');
  el.className = 'bubble';
  el.textContent = text;
  hud.appendChild(el);
  bubbles.push({ el, until: performance.now() + 5000, id });
  const mine = bubbles.filter(b => b.id === id);
  if (mine.length > 3) { mine[0].el.remove(); bubbles.splice(bubbles.indexOf(mine[0]), 1); }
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
// Keys

function onKey(e: KeyboardEvent) {
  if (isTyping(e)) return;
  if (e.code === 'Slash') { e.preventDefault(); chat.open(); input.clearKeys(); return; }
  if (e.code === 'Escape' || e.code === 'KeyM') { menu.toggle(); input.clearKeys(); return; }
  if (menu.isOpen) return;
  if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && profile.settings.shiftLockKey && !e.repeat) input.toggleShiftLock();
  if (e.code === 'Digit1') toggleFlagTool();
  if (e.code === 'KeyY') castBallot(true);
  if (e.code === 'KeyN') castBallot(false);
}

// ---------------------------------------------------------------------------
// Lobby

function enterLobby(silent = false) {
  if (mode === 'round' && link) link.send({ t: 'pad', on: false });
  mode = 'lobby';
  world.spectate = false;
  body.place(LOBBY_SPAWN.x + (Math.random() - 0.5) * 2, LOBBY_SPAWN.z + (Math.random() - 0.5) * 2, world.lobby);
  body.facing = -Math.PI / 2;
  emote = null;
  padOn = false;
  padT = 0;
  if (board) world.setGame(board.game);
  else if (demo) world.setGame(demo);
  world.cam.yaw = 0;
  world.follow(avatarWorld().add(new THREE.Vector3(0, 0.6, 0)), 0, true);
  if (!silent) flashFade();
}

function startDemo() {
  demo = new Game({ mode: 'classic', seed: randomSeed(), ...DEMO_BOARD, countdown: 0 });
  const bot = demo.addPlayer('bot', 'Bobbly', AVATAR_COLORS[1]);
  bot.shield = 1e9;
  demo.drainEvents();
  if (!board) world?.setGame(demo);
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
  const nx = Math.floor(p.x + Math.sign(dx) * 0.9), ny = Math.floor(p.y + Math.sign(dy) * 0.9);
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
  if (p.alive) world.setAvatar('bot', p.color, new THREE.Vector3(p.x, TOP_OPEN, p.y), p.facing, pose(Math.hypot(p.vx, p.vy), false, false, false, null, false, false), dt);
  else startDemo();
}

function lobbyFrame(dt: number) {
  const inp = input.read();
  const [mx, my] = world.turn(inp.mx, inp.my);
  if (Math.hypot(mx, my) > 0.1 || inp.jump) emote = null;
  body.step(world.lobby, mx, my, inp.jump, dt);

  const pad = body.lift(world.lobby) < 0.05 && !body.seat && !menu.isOpen ? world.lobby.padAt(body.x, body.z) : null;
  const on = !!pad && (!board || board.over);
  if (on !== padOn) { padOn = on; padT = 0; link?.send({ t: 'pad', on }); }
  if (padOn) padT += dt;
  world.padProgress = pad && padOn ? { [pad.id]: Math.min(1, padT / START_HOLD) } : {};
  const padEl = $('pad');
  if (padOn || starting !== null) {
    padEl.className = 'pad-ring show';
    padEl.querySelector('span')!.textContent = `Starting in ${starting ?? Math.max(1, Math.ceil(START_HOLD - padT))}`;
    (padEl.querySelector('i') as HTMLElement).style.width = Math.min(100, (padOn ? padT : START_HOLD - (starting ?? START_HOLD)) / START_HOLD * 100) + '%';
  } else padEl.className = 'pad-ring';

  tickPractice();
  if (!board && demo) tickDemo(dt);
  if (board) board.game.tick(dt, () => ({ mx: 0, my: 0, jump: false }));

  const pos = avatarWorld();
  world.setAvatar(myId || 'me', profile.color, pos, body.facing, pose(body.speed, body.lift(world.lobby) > 0.02, false, !!body.seat, emote, false, false), dt);
  world.shoulder = input.shiftLocked;
  followCamera(pos.clone().add(new THREE.Vector3(0, input.shiftLocked ? 1.3 : 0.6, 0)), dt);
  world.placeCamera(dt);

  let ph: [number, number] | null = null;
  if (practice && !practiceResetAt && flagOut && !menu.isOpen && (input.mouseIn || input.shiftLocked) && !input.isTouch) {
    ph = world.pickPractice(input.mouseX, input.mouseY, !profile.settings.clicksIgnoreFlags);
    if (ph && practice.field.revealed(ph[0], ph[1])) ph = null;
  }
  world.practiceHover = ph;

  sendPos(dt, { x: body.x, y: body.z, z: body.y, f: body.facing, w: 'lobby', s: body.seat ? 1 : 0, e: emote });

  signTimer -= dt;
  if (signTimer <= 0) { signTimer = 1; updateSigns(); }
}

function sendPos(dt: number, p: PosMsg, force = false) {
  posTimer -= dt;
  if (!force && posTimer > 0) return;
  posTimer = 1 / 15;
  link?.send({ t: 'pos', ...p });
}

// ---------------------------------------------------------------------------
// Practice board: an 8x8 board on the lobby islet, local to this player, no stats.

let practice: Game | null = null;
let practiceResetAt = 0;

function newPractice() {
  const g = new Game({ mode: 'classic', seed: randomSeed(), width: PRACTICE.size, height: PRACTICE.size, mines: 10, countdown: 0 });
  g.addPlayer('practice', profile.name, profile.color, profile.flagSkin);
  g.phase = 'playing';
  g.drainEvents();
  practice = g;
  world.practiceGame = g;
  world.practiceExploded.clear();
}

function tickPractice() {
  const g = practice;
  if (!g) return;
  const now = performance.now();
  if (practiceResetAt) { if (now >= practiceResetAt) { practiceResetAt = 0; newPractice(); } return; }
  const p = g.players.get('practice')!;
  p.x = body.x - PRACTICE.x;
  p.y = body.z - PRACTICE.z;
  p.flagSkin = profile.flagSkin;
  if (g.field.inside(Math.floor(p.x), Math.floor(p.y)) && body.lift(world.lobby) < 0.05 && !body.seat) {
    for (const [tx, ty] of touchedTiles(p)) { g.stepOn(p, tx, ty); if (!p.alive) break; }
  }
  for (const c of input.takeClicks()) {
    if (!flagOut) continue;
    const t = world.pickPractice(c.x, c.y, !profile.settings.clicksIgnoreFlags);
    if (t) g.toggleFlag('practice', t[0], t[1]);
  }
  const o = world.lobby.group.position;
  for (const e of g.drainEvents()) {
    if (e.type === 'reveal' && e.cells.some(c => c[2] >= 0)) sfx.reveal(e.cells.length);
    if (e.type === 'flag') { if (e.owner) sfx.flag(); else sfx.unflag(); }
    if (e.type === 'explode') {
      world.practiceExploded.add(e.x + ',' + e.y);
      fx.explosion(o.x + PRACTICE.x + e.x, o.z + PRACTICE.z + e.y, 10, o.y);
      sfx.explode();
      world.shake(6);
      chat.info('Boom! The practice board resets.');
      body.place(PRACTICE.x - 1.5, PRACTICE.z + PRACTICE.size / 2, world.lobby);
      practiceResetAt = now + 1500;
    }
  }
  if (!practiceResetAt && g.field.safeRemaining() === 0) {
    fx.confetti(o.x + PRACTICE.x + 4, o.z + PRACTICE.z + 4, 6, o.y);
    sfx.win();
    chat.info('Practice board cleared! A new one is coming up.');
    practiceResetAt = now + 2500;
  }
}

function practiceFloor(x: number, z: number): number | null {
  const g = practice;
  if (!g) return null;
  const tx = Math.floor(x - PRACTICE.x), ty = Math.floor(z - PRACTICE.z);
  if (!g.field.inside(tx, ty)) return null;
  return g.field.revealed(tx, ty) || world.practiceExploded.has(tx + ',' + ty) ? TOP_OPEN : TOP_CLOSED;
}

function updateSigns() {
  const s = world.lobby.signs;
  const age = Math.floor((performance.now() - roomJoinedAt) / 1000);
  const type = link?.kind === 'online' ? (link.room.startsWith('p-') ? 'Private Server' : 'Public Server') : 'Solo Server';
  s.info.set('Server Info:', [
    `Region: ${region || 'Sky Island'}`, `Age: ${age} seconds`, `Version: ${VERSION}`, `Type: ${type}`, `Theme: ${skyById(profile.sky).name}`,
  ]);
  s.stats.set('Server Stats:', [
    `Games played: ${session.games}`, `Games won: ${session.wins}`, `Tiles revealed: ${session.tiles}`,
    `Flags won: ${session.flagsWon}`, `Players joined: ${session.joined}`, `Fastest win: ${session.fastest ? session.fastest.toFixed(2) + 's' : '--'}`,
  ]);
  const b = board;
  let progress = 0, mvp = 'nobody yet', mvpTiles = '';
  if (b) {
    const f = b.field;
    progress = Math.round((1 - f.safeRemaining() / (f.width * f.height - f.mineCount)) * 100);
    let best = 0;
    for (const [id, n] of b.tiles) if (n > best) { best = n; mvp = nameOf(id); mvpTiles = `(${n})`; }
  }
  s.round.set('Round Stats:', [
    `Status: ${!b ? 'Waiting' : !b.over ? 'Ongoing' : b.won ? 'Won' : 'Lost'}`,
    [`MVP: ${mvp}`, mvpTiles],
    `Progress: ${progress}% Cleared`,
  ]);
  if (age % 8 === 0) tipIndex = (tipIndex + 1) % TIPS.length;
  s.tip.set('Tip:', [TIPS[tipIndex]]);
  s.log.set('Update v0.9', UPDATE_LOG);
  const mins = Math.floor(profile.timePlayed / 60);
  const best = profile.bestTimes.standard;
  s.next.set('Your Records:', [
    `Wins: ${profile.wins}`, `MVP wins: ${profile.mvpWins}`, `Fastest win: ${best ? best.toFixed(2) + 's' : '--'}`,
    `Tiles revealed: ${profile.tilesTotal}`, `Time played: ${mins} minutes`,
  ]);
}

// ---------------------------------------------------------------------------
// Playing a round

function leaveRound() {
  if (mode !== 'round') return;
  const b = board;
  const me = b?.game.players.get(myId);
  if (b && !b.over && me?.alive) {
    me.alive = false;
    link?.send({ t: 'quit' });
    server(`${profile.name} went back to the lobby.`);
  }
  enterLobby();
}

function roundFrame(dt: number) {
  const b = board!;
  const g = b.game;
  const me = g.players.get(myId)!;
  if (!menu.isOpen) {
    acc += dt;
    while (acc >= STEP) {
      const raw = input.read();
      const dropping = !b.landed;
      const [mx, my] = dropping || b.over ? [0, 0] : world.turn(raw.mx, raw.my);
      if (Math.hypot(mx, my) > 0.1 || raw.jump) emote = null;
      const inp = { mx, my, jump: dropping ? false : raw.jump };
      if (inp.jump && me.alive && me.z === 0 && !me.falling) sfx.jump();
      prev.x = me.x; prev.y = me.y; prev.z = me.z;
      g.tick(STEP, () => inp);
      acc -= STEP;
      if (!b.landed && me.z <= 0) { b.landed = true; world.shake(8); sfx.go(); }
    }
  } else acc = 0;
  alpha = menu.isOpen ? 1 : acc / STEP;

  const pos = avatarWorld();
  if ((me.alive || me.falling || replay) && !b.broken.has(myId)) {
    world.setAvatar(myId, profile.color, pos, me.facing,
      pose(Math.hypot(me.vx, me.vy), me.z > 0.01, me.falling, false, emote, me.hurtT < 0.15, me.shield > 0), dt);
  }
  // While dropping in, the camera waits near the ground so the player falls into view.
  const camY = !b.landed ? TOP_CLOSED + me.z * 0.25 : me.falling ? TOP_OPEN + Math.max(me.z, -3) : pos.y;
  world.shoulder = input.shiftLocked;
  // With shift lock the camera aims from head height so the crosshair lands on tiles ahead.
  followCamera(new THREE.Vector3(pos.x, camY + (input.shiftLocked ? 1.3 : 0.6), pos.z), dt);
  world.placeCamera(dt);

  const flagsBlock = !profile.settings.clicksIgnoreFlags;
  if (!menu.isOpen) {
    for (const c of input.takeClicks()) {
      if (!flagOut || b.over || !b.landed || !me.alive) continue;
      const t = world.pickTile(c.x, c.y, flagsBlock);
      if (t) g.toggleFlag(myId, t[0], t[1]);
    }
  } else input.takeClicks();
  handleLocal(g.drainEvents(), dt);

  if (!b.over && !me.alive && performance.now() - b.diedAt > 3000) { enterLobby(); return; }
  if (b.over && performance.now() >= b.endAt && (!b.chain || b.chain.i >= b.chain.list.length)) { enterLobby(); return; }

  let hover: [number, number] | null = null, near = false;
  if (input.mouseIn && !input.isTouch && !menu.isOpen && me.alive && !b.over && flagOut && b.landed) {
    hover = world.pickTile(input.mouseX, input.mouseY, flagsBlock);
    if (hover && b.field.revealed(hover[0], hover[1])) hover = null;
    if (hover) near = Math.hypot(hover[0] + 0.5 - me.x, hover[1] + 0.5 - me.y) <= FLAG_REACH;
  }
  hoverState = hover; hoverNear = near;
}

/** Things the local simulation asks for or reports: steps and flags go to the server. */
function handleLocal(events: GameEvent[], dt: number) {
  const b = board!;
  const me = b.game.players.get(myId)!;
  const steps: Array<[number, number]> = [];
  const now = performance.now();
  for (const e of events) {
    switch (e.type) {
      case 'stepRequest': {
        const k = e.x + ',' + e.y;
        const sent = pending.get(k);
        if (b.over || !me.alive || b.field.revealed(e.x, e.y) || (sent !== undefined && now - sent < 400)) break;
        pending.set(k, now);
        steps.push([e.x, e.y]);
        break;
      }
      case 'flagRequest':
        link?.send({ t: 'flag', x: e.x, y: e.y });
        break;
      case 'hurt': if (e.id === myId) sfx.hurt(); break;
      case 'fall': if (e.id === myId) { sfx.fall(); world.shake(6); server(`${profile.name} fell off the board!`); } break;
      case 'death':
        if (e.id !== myId || e.cause === 'mine') break;
        breakPlayer(myId, null);
        b.diedAt = now;
        link?.send({ t: 'died' });
        server(`${profile.name} fell off the edge of the world...`);
        break;
    }
  }
  const p: PosMsg = { x: me.x, y: me.y, z: me.z, f: me.facing, w: 'board', s: me.falling ? 2 : 0, e: emote };
  sendPos(dt, p, steps.length > 0);
  if (steps.length) link?.send({ t: 'step', cells: steps.slice(0, 9) });
}

function followCamera(target: THREE.Vector3, dt: number) {
  if (replay && (mode === 'round' || world.spectate)) {
    world.cam.yaw += dt * 0.5;
    world.follow(new THREE.Vector3(replay.x + 0.5, TOP_OPEN + 0.3, replay.y + 0.5), dt);
    return;
  }
  if (world.spectate) {
    const f = (board?.field ?? demo?.field) as { width: number; height: number } | undefined;
    world.follow(f ? new THREE.Vector3(f.width / 2, 0, f.height / 2) : target, dt);
  } else world.follow(target, dt);
}

function avatarWorld(): THREE.Vector3 {
  if (mode === 'lobby' || !board) return world.lobbyToWorld(body.x, body.z, body.y);
  const me = board.game.players.get(myId);
  if (!me) return new THREE.Vector3();
  // Blend between the last two physics steps; skip the blend after a teleport.
  const k = Math.hypot(me.x - prev.x, me.y - prev.y) > 1.5 ? 1 : alpha;
  const x = prev.x + (me.x - prev.x) * k, y = prev.y + (me.y - prev.y) * k, z = prev.z + (me.z - prev.z) * k;
  return new THREE.Vector3(x, boardFloor(x, y, me.falling) + z, y);
}

function boardFloor(x: number, y: number, falling: boolean) {
  const f = board?.field;
  const tx = Math.floor(x), ty = Math.floor(y);
  return falling || !f || !f.inside(tx, ty) || f.revealed(tx, ty) ? TOP_OPEN : TOP_CLOSED;
}

function pose(speed: number, airborne: boolean, falling: boolean, sitting: boolean, em: string | null, hurt: boolean, shield: boolean): AvatarPose {
  return { speed, airborne, falling, sitting, emote: em, hurt, shield };
}

// ---------------------------------------------------------------------------
// Other players, drawn a little in the past so their movement is smooth.

function drawPeers(dt: number) {
  const at = performance.now() - INTERP_DELAY;
  for (const [id, p] of peers) {
    const s = p.snaps;
    while (s.length > 2 && s[1].at <= at) s.shift();
    if (!s.length) { p.pos = null; p.tag.style.display = 'none'; continue; }
    const a = s[0], b = s[1] ?? s[0];
    const k = b.at > a.at ? Math.max(0, Math.min(1, (at - a.at) / (b.at - a.at))) : 1;
    const x = a.x + (b.x - a.x) * k, y = a.y + (b.y - a.y) * k, z = a.z + (b.z - a.z) * k;
    const w = k < 0.5 ? a.w : b.w;
    const span = Math.max(1, b.at - a.at) / 1000;
    const speed = a.w === b.w ? Math.hypot(b.x - a.x, b.y - a.y) / span : 0;
    let pos: THREE.Vector3;
    const onBoard = w === 'board';
    if (!onBoard) pos = world.lobbyToWorld(x, y, z);
    else {
      if (!board || board.broken.has(id)) { p.pos = null; p.tag.style.display = 'none'; continue; }
      const falling = ((b.s ?? 0) & 2) !== 0;
      pos = new THREE.Vector3(x, boardFloor(x, y, falling) + z, y);
    }
    p.pos = pos;
    const sitting = !onBoard && ((b.s ?? 0) & 1) !== 0;
    world.setAvatar(id, p.info.color, pos, b.f, pose(speed, z > 0.02 && !sitting, ((b.s ?? 0) & 2) !== 0, sitting, b.e ?? null, false, false), dt);
    const pr = world.projectWorld(pos.clone().add(new THREE.Vector3(0, AVATAR_HEIGHT + 0.3, 0)));
    placeTag(p.tag, pr, p.info.name, onBoard && board ? board.tiles.get(id) ?? 0 : null);
  }
}

// ---------------------------------------------------------------------------
// Chain explosions after a loss: every other mine goes off, left to right. Flagged mines stay put.

function tickChain(b: Board, dt: number) {
  const c = b.chain!;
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
// Progress and results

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

function endRound(m: Extract<ServerMsg, { t: 'end' }>) {
  const b = board;
  if (!b || b.over) return;
  b.over = true;
  b.won = m.won;
  b.game.time = m.time;
  b.game.timing = false;
  const f = b.field;
  const n = m.mines.length;
  const step = chainStep(n);
  const wait = replay ? REPLAY_TIME : 0;
  b.endAt = performance.now() + (m.won ? 4500 : 3000 + (wait + 0.7 + n * step) * 1000);
  if (!m.won) {
    for (const [x, y] of m.mines) { f.showMine(x, y); world.armed.add(x + ',' + y); }
    b.chain = n && profile.settings.chainExplosions ? { list: m.mines, i: 0, t: -0.7 - wait, step } : null;
    // A fall took the team down: no mine to look at, everyone shatters now.
    if (!replay) for (const id of b.players) breakPlayer(id, null);
  }
  const t = m.time.toFixed(2);
  if (m.won) {
    sfx.win();
    const cx = f.width / 2, cy = f.height / 2, spread = Math.max(f.width, f.height);
    const eff = profile.winEffect;
    if (eff === 'fireworks') fx.fireworks(cx, cy, spread); else if (eff === 'starfall') fx.starfall(cx, cy, spread);
    else if (eff === 'rings') fx.rings(cx, cy); else fx.confetti(cx, cy, spread);
    if (m.time < 30) server(`WHAT?! ${t}s?! That's unreal!`);
    else if (m.time < 60) server(`Wow! ${t}s is pretty decent!`);
    else if (m.time < 120) server(`${t}s. Nice and steady!`);
    else server(`Cleared in ${t}s. A win is a win!`);
    if (m.mvp) server(`MVP: ${nameOf(m.mvp)} (${m.tiles[m.mvp] ?? 0} tiles)`);
  } else {
    sfx.lose();
    if (!b.dead.size || !b.mine) server('Round over. Stand on a START pad for the next one.');
  }
  if (!b.mine) return;

  const before = unlockSnapshot();
  const mine = m.tiles[myId] ?? 0;
  const alive = m.alive.includes(myId);
  profile.rounds++;
  session.games++;
  profile.tilesTotal += mine;
  session.tiles += mine;
  if (!alive) profile.deaths++;
  if (profile.tilesTotal >= 2000) award('tiles2000');
  if (m.won && alive) {
    session.wins++;
    if (!session.fastest || m.time < session.fastest) session.fastest = m.time;
    emote = 'cheer';
    profile.wins++;
    if (m.mvp === myId) profile.mvpWins++;
    for (const [w, id] of [[1, 'win1'], [10, 'win10'], [50, 'win50'], [100, 'win100'], [250, 'win250'], [500, 'win500'], [1000, 'win1000']] as const)
      if (profile.wins >= w) award(id);
    const prevBest = profile.bestTimes.standard;
    if (!prevBest || m.time < prevBest) { profile.bestTimes.standard = m.time; if (prevBest) server(`New best time: ${t}s!`); }
    if (m.time < 60) award('fast');
    rollDrop();
    rollMutation();
  }
  const after = unlockSnapshot();
  for (const s of after.skies) if (!before.skies.includes(s)) server(`New sky unlocked: ${skyById(s).name}! Find it in Menu > Customization.`);
  for (const e of after.effects) if (!before.effects.includes(e)) server(`New win effect unlocked: ${WIN_EFFECTS.find(x => x.id === e)!.name}!`);
  saveProfile(profile);
  sendHello();
  void cloudSave(false);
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
  if (input.shiftLocked && (menu.isOpen || chat.typing)) input.toggleShiftLock(false);
  setMusic(mode === 'round' ? 'round' : 'lobby');
  const cam = input.takeCamera(dt);
  if (!menu.isOpen) world.applyCamera(cam);
  hoverState = null;
  if (mode === 'round' && board?.game.players.has(myId)) roundFrame(dt);
  else { if (mode === 'round') mode = 'lobby'; lobbyFrame(dt); }
  tickReplay();
  if (board?.chain) tickChain(board, dt);
  drawPeers(dt);
  world.render(dt, mode === 'round' ? hoverState : null, hoverNear, fx);
  updateHud(dt);
  renderVote();
  if (!document.hidden) profile.timePlayed += dt;
  cloudTimer += dt;
  if (cloudTimer > 60) { cloudTimer = 0; void cloudSave(false); }
  saveTimer += dt;
  if (saveTimer > 15) { saveTimer = 0; saveProfile(profile); }
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

// Test hook for automated checks.
(window as unknown as Record<string, unknown>).__bobbly = {
  get board() { return board; }, get mode() { return mode; }, get world() { return world; }, get profile() { return profile; },
  get menu() { return menu; }, get chat() { return chat; }, get link() { return link; }, get myId() { return myId; },
  get peers() { return peers; }, get starting() { return starting; },
  input, body, step, command, joinRoom, connect, LocalLink, quickPlay,
};

void boot();
