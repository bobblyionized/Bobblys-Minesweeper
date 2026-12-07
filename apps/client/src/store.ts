import { FLAG_SKINS } from './render/palette';

export interface Settings {
  volume: number;
  uiSounds: boolean;
  colorblind: boolean;
  shake: boolean;
  cameraLock: boolean;
  topDown: boolean;
  shiftLockKey: boolean;
  musicVolume: number;
  clicksIgnoreFlags: boolean;
  clockTime: number;
  selectionBox: boolean;
  selectionHue: number;
  sensitivity: number;
  invertY: boolean;
  fov: number;
  shadows: boolean;
  pixelSize: number;
  particles: boolean;
  showFps: boolean;
  showChat: boolean;
  showPeople: boolean;
  showHotbar: boolean;
  showNames: boolean;
  chainExplosions: boolean;
}

export interface Profile {
  name: string;
  color: string;
  flagSkin: string;
  sky: string;
  winEffect: string;
  wins: number;
  rounds: number;
  deaths: number;
  tilesTotal: number;
  timePlayed: number;
  mvpWins: number;
  dupes: { common: number; rare: number; legendary: number };
  bestTimes: Record<string, number>;
  badges: string[];
  flags: string[];
  /** Bumped when defaults change in a way old saves should pick up once. */
  ver: number;
  settings: Settings;
}

const KEY = 'bobbly-minesweeper-profile-v1';
const VER = 3;

export function defaultSettings(): Settings {
  return {
    volume: 0.6, uiSounds: true, colorblind: false, shake: true,
    cameraLock: false, topDown: false, shiftLockKey: true, musicVolume: 0.35, clicksIgnoreFlags: false, clockTime: 14,
    selectionBox: true, selectionHue: 210, sensitivity: 1,
    invertY: false, fov: 70, shadows: false, pixelSize: 3, particles: true, showFps: false,
    showChat: true, showPeople: true, showHotbar: true, showNames: true, chainExplosions: true,
  };
}

export function defaultProfile(): Profile {
  return {
    name: 'Player', color: '#ef5a6f', flagSkin: 'classic', sky: 'default', winEffect: 'confetti',
    wins: 0, rounds: 0, deaths: 0, tilesTotal: 0, timePlayed: 0, mvpWins: 0,
    dupes: { common: 0, rare: 0, legendary: 0 },
    bestTimes: {}, badges: [], flags: ['classic', 'sky', 'mint'],
    ver: VER,
    settings: defaultSettings(),
  };
}

export function loadProfile(): Profile {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultProfile();
    return normalizeProfile(JSON.parse(raw));
  } catch { return defaultProfile(); }
}

/** Fills in anything missing from a saved profile (local or cloud) and drops unknown flags and badges. */
export function normalizeProfile(raw: unknown): Profile {
  try {
    if (!raw || typeof raw !== 'object') return defaultProfile();
    const p = { ...defaultProfile(), ver: 1, ...(raw as Partial<Profile>) } as Profile;
    p.settings = { ...defaultSettings(), ...p.settings };
    p.dupes = { ...defaultProfile().dupes, ...p.dupes };
    if (p.ver < 2) p.settings.shadows = false;
    p.badges = p.badges.filter(b => BADGES.some(d => d.id === b));
    p.ver = VER;
    p.flags = p.flags.filter(id => FLAG_SKINS.some(f => f.id === id));
    if (!p.flags.includes(p.flagSkin)) p.flagSkin = 'classic';
    return p;
  } catch { return defaultProfile(); }
}

export function saveProfile(p: Profile) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage full or blocked */ }
}

export function resetProfile(): Profile {
  try { localStorage.removeItem(KEY); } catch { /* blocked */ }
  return defaultProfile();
}

export interface BadgeDef { id: string; name: string; desc: string; flag?: string }

export const BADGES: BadgeDef[] = [
  { id: 'played', name: 'You played the game!', desc: 'Join the sky island', flag: 'played' },
  { id: 'win1', name: '1 Win', desc: 'Win a round', flag: 'win1' },
  { id: 'win10', name: '10 Wins', desc: 'Win 10 rounds', flag: 'candy' },
  { id: 'win50', name: '50 Wins', desc: 'Win 50 rounds', flag: 'win50' },
  { id: 'win100', name: '100 Wins', desc: 'Win 100 rounds', flag: 'dusk' },
  { id: 'win250', name: '250 Wins', desc: 'Win 250 rounds', flag: 'win250' },
  { id: 'win500', name: '500 Wins', desc: 'Win 500 rounds', flag: 'win500' },
  { id: 'win1000', name: '1000 Wins', desc: 'Win 1,000 rounds' },
  { id: 'six', name: 'Find a 6', desc: 'Reveal a tile with a 6 on it', flag: 'sixer' },
  { id: 'seven', name: 'Find a 7+', desc: 'Reveal a tile with a 7 or 8 on it', flag: 'sevens' },
  { id: 'fast', name: 'Sub 60 Seconds', desc: 'Win a round in under 60 seconds', flag: 'nova' },
  { id: 'tiles2000', name: 'Busy Boots', desc: 'Reveal 2,000 tiles in total', flag: 'polka' },
];

export interface SkyUnlock { group: 'Default' | 'Tiles' | 'Playtime' | 'MVPs'; need: number; label: string }

/** What it takes to unlock each sky. */
export const SKY_UNLOCKS: Record<string, SkyUnlock> = {
  original: { group: 'Default', need: 0, label: 'Original' },
  clear: { group: 'Default', need: 0, label: 'Clear' },
  default: { group: 'Default', need: 0, label: 'Default' },
  golden: { group: 'Tiles', need: 2000, label: '2,000 Tiles' },
  cotton: { group: 'Tiles', need: 10000, label: '10,000 Tiles' },
  aurora: { group: 'Tiles', need: 40000, label: '40,000 Tiles' },
  overcast: { group: 'Playtime', need: 3600, label: '1 Hour' },
  storm: { group: 'Playtime', need: 5 * 3600, label: '5 Hours' },
  starfield: { group: 'Playtime', need: 10 * 3600, label: '10 Hours' },
  dawn: { group: 'MVPs', need: 10, label: '10 MVPs' },
  lagoon: { group: 'MVPs', need: 50, label: '50 MVPs' },
  void: { group: 'MVPs', need: 100, label: '100 MVPs' },
};

export function skyUnlocked(p: Profile, id: string): boolean {
  const u = SKY_UNLOCKS[id];
  if (!u) return false;
  if (u.group === 'Default') return true;
  if (u.group === 'Tiles') return p.tilesTotal >= u.need;
  if (u.group === 'Playtime') return p.timePlayed >= u.need;
  return p.mvpWins >= u.need;
}

export interface WinEffectDef { id: string; name: string; wins: number }
export const WIN_EFFECTS: WinEffectDef[] = [
  { id: 'confetti', name: 'Confetti', wins: 0 },
  { id: 'fireworks', name: 'Fireworks', wins: 5 },
  { id: 'starfall', name: 'Starfall', wins: 25 },
  { id: 'rings', name: 'Halo Rings', wins: 100 },
];
