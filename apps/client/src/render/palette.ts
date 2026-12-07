/** Bobbly's Minesweeper palette: grass-green closed tiles, pale yellow open tiles, sky backdrop. */
export const PAL = {
  closedA: '#a9d685',
  closedB: '#98ca74',
  openA: '#ece6a2',
  openB: '#e3dc94',
  scorched: '#151515',
  mine: '#26232f',
  ink: '#26232f',
};

/** Classic minesweeper number colours. */
export const NUMBER_COLORS: Record<number, string> = {
  1: '#1f3fe6', 2: '#5aa81a', 3: '#e3272d', 4: '#1c1c8e',
  5: '#8e1d1d', 6: '#11a3a3', 7: '#222222', 8: '#7a7a7a',
};

/** Colour-blind friendly alternates (distinct by lightness and hue). */
export const NUMBER_COLORS_CB: Record<number, string> = {
  1: '#0072b2', 2: '#009e73', 3: '#d55e00', 4: '#cc79a7',
  5: '#8c510a', 6: '#56b4e9', 7: '#000000', 8: '#999999',
};

export const AVATAR_COLORS = ['#ef5a6f', '#4f9cf0', '#5cc67a', '#b07cf0', '#ff9a3c', '#2fc4c0', '#f06cc0', '#8d6e63', '#f5cd30', '#ffffff', '#34405e', '#222222'];

export type Rarity = 'common' | 'rare' | 'legendary' | 'special' | 'event' | 'milestone';
export type FlagShape = 'standard' | 'thin' | 'short' | 'tall' | 'pennant' | 'tilted' | 'lefty' | 'holes' | 'twin' | 'wire' | 'banner' | 'stub';

export interface FlagSkin {
  id: string;
  name: string;
  rarity: Rarity;
  cloth: string;
  trim: string;
  pole: string;
  pattern?: 'stripe' | 'dot' | 'split' | 'star' | 'wave' | 'check';
  shape?: FlagShape;
  glow?: string;
  unlock: string;
  /** Can drop at random when you win a round. */
  drop?: boolean;
  /** Has a tiny chance to mutate when you win with it equipped. */
  mutatable?: boolean;
}

const D = 'Random drop';

export const FLAG_SKINS: FlagSkin[] = [
  { id: 'classic', name: 'Red', rarity: 'common', cloth: '#e3201c', trim: '#a8150f', pole: '#1c1c1c', unlock: 'Starter flag' },
  { id: 'sky', name: 'Sky', rarity: 'common', cloth: '#4f9cf0', trim: '#2f6fc0', pole: '#1c1c1c', unlock: 'Starter flag' },
  { id: 'mint', name: 'Mint', rarity: 'common', cloth: '#5cc67a', trim: '#3a9a58', pole: '#1c1c1c', unlock: 'Starter flag' },
  { id: 'orange', name: 'Orange', rarity: 'common', cloth: '#e8641c', trim: '#b04a10', pole: '#1c1c1c', unlock: D, drop: true },
  { id: 'lemon', name: 'Lemon', rarity: 'common', cloth: '#f5d63a', trim: '#c0a020', pole: '#1c1c1c', unlock: D, drop: true },
  { id: 'grape', name: 'Grape', rarity: 'common', cloth: '#7a3fc0', trim: '#5a2a90', pole: '#1c1c1c', unlock: D, drop: true },
  { id: 'slate', name: 'Slate', rarity: 'common', cloth: '#5a6878', trim: '#3a4450', pole: '#1c1c1c', unlock: D, drop: true },
  { id: 'snow', name: 'Snow', rarity: 'common', cloth: '#f4f6fa', trim: '#c8ccd8', pole: '#1c1c1c', unlock: D, drop: true },
  { id: 'thin', name: 'Thin', rarity: 'common', cloth: '#e3201c', trim: '#a8150f', pole: '#1c1c1c', shape: 'thin', unlock: D, drop: true, mutatable: true },
  { id: 'short', name: 'Short', rarity: 'common', cloth: '#4f9cf0', trim: '#2f6fc0', pole: '#1c1c1c', shape: 'short', unlock: D, drop: true },
  { id: 'pennant', name: 'Pennant', rarity: 'common', cloth: '#f5d63a', trim: '#c0a020', pole: '#1c1c1c', shape: 'pennant', unlock: D, drop: true },
  { id: 'tilted', name: 'Tilted', rarity: 'common', cloth: '#e8641c', trim: '#b04a10', pole: '#1c1c1c', shape: 'tilted', unlock: D, drop: true },
  { id: 'lefty', name: 'Lefty', rarity: 'common', cloth: '#5cc67a', trim: '#3a9a58', pole: '#1c1c1c', shape: 'lefty', unlock: D, drop: true },
  { id: 'swiss', name: 'Swiss', rarity: 'common', cloth: '#f5d63a', trim: '#c0a020', pole: '#1c1c1c', shape: 'holes', unlock: D, drop: true },
  { id: 'stub', name: 'Stub', rarity: 'common', cloth: '#f07aa0', trim: '#c05078', pole: '#1c1c1c', shape: 'stub', unlock: D, drop: true },
  { id: 'candy', name: 'Candy', rarity: 'rare', cloth: '#ffffff', trim: '#f06c9a', pole: '#f06c9a', pattern: 'stripe', unlock: 'Win 10 rounds' },
  { id: 'polka', name: 'Polka', rarity: 'rare', cloth: '#ffcf3f', trim: '#2a1a2e', pole: '#2a1a2e', pattern: 'dot', unlock: 'Reveal 2,000 tiles' },
  { id: 'ocean', name: 'Ocean', rarity: 'rare', cloth: '#1c6ad0', trim: '#9ad8ff', pole: '#0c2a50', pattern: 'wave', unlock: D, drop: true, mutatable: true },
  { id: 'sunrise', name: 'Sunrise', rarity: 'rare', cloth: '#ff9a3c', trim: '#ff4a6a', pole: '#3a2016', pattern: 'split', unlock: D, drop: true },
  { id: 'berry', name: 'Berry', rarity: 'rare', cloth: '#b0184a', trim: '#ffb0c8', pole: '#3a0a1a', pattern: 'dot', unlock: D, drop: true },
  { id: 'forest', name: 'Forest', rarity: 'rare', cloth: '#2a7a3a', trim: '#a8e070', pole: '#2a1a0a', pattern: 'check', unlock: D, drop: true },
  { id: 'tower', name: 'Tower', rarity: 'rare', cloth: '#5a6878', trim: '#ffffff', pole: '#2a2a30', pattern: 'stripe', shape: 'tall', unlock: D, drop: true },
  { id: 'twin', name: 'Twin', rarity: 'rare', cloth: '#4f9cf0', trim: '#e3201c', pole: '#1c1c1c', shape: 'twin', unlock: D, drop: true },
  { id: 'wire', name: 'Wire', rarity: 'rare', cloth: '#38e0b0', trim: '#38e0b0', pole: '#1c1c1c', shape: 'wire', unlock: D, drop: true, mutatable: true },
  { id: 'banner', name: 'Banner', rarity: 'rare', cloth: '#7a3fc0', trim: '#ffd23f', pole: '#2a1a2e', pattern: 'star', shape: 'banner', unlock: D, drop: true },
  { id: 'dusk', name: 'Dusk', rarity: 'legendary', cloth: '#7a4bd8', trim: '#ff9a3c', pole: '#2a1a2e', pattern: 'split', glow: '#c9a0ff', unlock: 'Win 100 rounds' },
  { id: 'nova', name: 'Nova', rarity: 'legendary', cloth: '#1c2350', trim: '#ffe36b', pole: '#c0c6e0', pattern: 'star', glow: '#ffe36b', unlock: 'Win in under 60 seconds' },
  { id: 'prism', name: 'Prism', rarity: 'legendary', cloth: '#ffffff', trim: '#5ad0ff', pole: '#e0e8ff', pattern: 'star', glow: '#a0f0ff', unlock: D, drop: true, mutatable: true },
  { id: 'molten', name: 'Molten', rarity: 'legendary', cloth: '#ff4a10', trim: '#ffd23f', pole: '#2a0a00', pattern: 'wave', glow: '#ff8a3c', unlock: D, drop: true },
  { id: 'borealis', name: 'Borealis', rarity: 'legendary', cloth: '#0a2a3a', trim: '#4affa0', pole: '#0a1a20', pattern: 'split', glow: '#4affa0', unlock: D, drop: true },
  { id: 'beacon', name: 'Beacon', rarity: 'legendary', cloth: '#ffe36b', trim: '#ffffff', pole: '#c0c6e0', shape: 'tall', glow: '#fff3a0', unlock: D, drop: true },
  { id: 'phantom', name: 'Phantom', rarity: 'legendary', cloth: '#d8e4ff', trim: '#d8e4ff', pole: '#8090b0', shape: 'wire', glow: '#d8e4ff', unlock: D, drop: true },
  { id: 'played', name: 'Newcomer', rarity: 'special', cloth: '#ffffff', trim: '#1c1c1c', pole: '#1c1c1c', pattern: 'check', unlock: 'Play the game' },
  { id: 'sixer', name: 'Sixer', rarity: 'special', cloth: '#14969c', trim: '#ffffff', pole: '#0c5c60', pattern: 'check', unlock: 'Find a 6' },
  { id: 'sevens', name: 'Lucky Seven', rarity: 'special', cloth: '#2a1a2e', trim: '#ffcf3f', pole: '#ffcf3f', pattern: 'star', glow: '#ffcf3f', unlock: 'Find a 7 or 8' },
  { id: 'win1', name: 'First Win', rarity: 'milestone', cloth: '#ffcf3f', trim: '#c08a10', pole: '#5a3b2a', unlock: 'Win 1 round' },
  { id: 'win50', name: 'Fifty', rarity: 'milestone', cloth: '#c0c6e0', trim: '#6a7090', pole: '#6a7090', pattern: 'stripe', unlock: 'Win 50 rounds' },
  { id: 'win250', name: 'Quarter K', rarity: 'milestone', cloth: '#2a7a3a', trim: '#ffe36b', pole: '#ffe36b', pattern: 'star', unlock: 'Win 250 rounds' },
  { id: 'win500', name: 'Five Hundred', rarity: 'milestone', cloth: '#ffe36b', trim: '#ff9a3c', pole: '#ffe36b', pattern: 'star', glow: '#fff3a0', unlock: 'Win 500 rounds' },
  { id: 'harvest', name: 'Harvest', rarity: 'event', cloth: '#d86a2a', trim: '#5a8a2a', pole: '#3a2016', pattern: 'check', unlock: 'Seasonal event (coming later)' },
];

/** Chance per win that a flag of this rarity drops (checked rarest first). */
export const DROP_CHANCE = { legendary: 0.005, rare: 0.05, common: 0.15 };
/** Chance per win that an equipped mutatable flag mutates (lasts until you leave). */
export const MUTATION_CHANCE = 1 / 888;

export function skinById(id: string): FlagSkin {
  return FLAG_SKINS.find(s => s.id === id) ?? FLAG_SKINS[0];
}

/** The temporary, glowing version of a flag. */
export function mutated(skin: FlagSkin): FlagSkin {
  return { ...skin, id: skin.id + '#mut', name: 'Mutated ' + skin.name, glow: '#ff7af0', trim: '#ffffff', pattern: skin.pattern ?? 'star' };
}
