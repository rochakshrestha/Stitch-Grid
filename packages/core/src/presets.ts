import type { CraftDef, CraftId, PaletteColor } from './types.ts';

const c = (id: string, name: string, hex: string, symbol: string): PaletteColor => ({ id, name, hex, symbol });

export const COLORS = {
  red: c('red', 'Red', '#e53935', 'R'),
  orange: c('orange', 'Orange', '#fb8c00', 'O'),
  yellow: c('yellow', 'Yellow', '#fdd835', 'Y'),
  green: c('green', 'Green', '#43a047', 'G'),
  blue: c('blue', 'Blue', '#1e88e5', 'B'),
  purple: c('purple', 'Purple', '#8e24aa', 'P'),
  pink: c('pink', 'Pink', '#ec407a', 'K'),
  white: c('white', 'White', '#ffffff', 'W'),
  black: c('black', 'Black', '#212121', 'X'),
  brown: c('brown', 'Brown', '#6d4c41', 'N'),
  skin: c('skin', 'Peach', '#f3c6a5', 'S'),
  gray: c('gray', 'Gray', '#9e9e9e', 'A'),
  cream: c('cream', 'Cream', '#f6e7c8', 'C'),
  lightblue: c('lightblue', 'Sky', '#81d4fa', 'L'),
  lime: c('lime', 'Lime', '#aeea00', 'M'),
  navy: c('navy', 'Navy', '#283593', 'D'),
  teal: c('teal', 'Teal', '#00897b', 'T'),
  magenta: c('magenta', 'Magenta', '#d81b60', 'F'),
  gold: c('gold', 'Gold', '#f9a825', 'E'),
  ivory: c('ivory', 'Ivory', '#fff8e7', 'V'),
} as const;

const P = COLORS;

export const CRAFTS: Record<CraftId, CraftDef> = {
  pixel: {
    id: 'pixel',
    name: 'Pixel art',
    tagline: 'Sprites, icons & pixel scenes',
    description: 'A pure grid of colored squares. Great for sprites, game art and quick pixel sketches.',
    defaultSize: { width: 20, height: 20 },
    showSymbols: false,
    unit: 'pixel',
    defaultPalette: [P.red, P.orange, P.yellow, P.green, P.blue, P.purple, P.pink, P.white, P.black, P.brown, P.skin, P.gray],
  },
  'cross-stitch': {
    id: 'cross-stitch',
    name: 'Cross stitch',
    tagline: 'Symbols, floss colors & written rows',
    description: 'One square = one cross stitch. Every color gets a symbol so the chart stays readable when printed.',
    defaultSize: { width: 30, height: 30 },
    showSymbols: true,
    unit: 'stitch',
    defaultPalette: [P.black, P.white, P.red, P.orange, P.yellow, P.green, P.blue, P.purple, P.pink, P.brown, P.gray, P.cream],
  },
  'fuse-beads': {
    id: 'fuse-beads',
    name: 'Fuse beads',
    tagline: 'Pegboard-friendly bead layouts',
    description: 'Pixel-perfect bead placements sized for standard pegboards. Each square is one bead.',
    defaultSize: { width: 29, height: 29 },
    showSymbols: false,
    unit: 'bead',
    defaultPalette: [P.red, P.orange, P.yellow, P.green, P.blue, P.purple, P.pink, P.white, P.black, P.brown, P.gray, P.lime],
  },
  'diamond-painting': {
    id: 'diamond-painting',
    name: 'Diamond painting',
    tagline: 'Drill symbols on a crisp grid',
    description: 'Each cell is one drill. Symbols and a color legend make big canvases easy to follow.',
    defaultSize: { width: 40, height: 40 },
    showSymbols: true,
    unit: 'drill',
    defaultPalette: [P.black, P.white, P.red, P.orange, P.yellow, P.green, P.blue, P.purple, P.pink, P.brown, P.gray, P.lightblue, P.cream, P.navy],
  },
};

export const CRAFT_LIST: CraftDef[] = Object.values(CRAFTS);

export const CRAFT_IDS = Object.keys(CRAFTS) as CraftId[];

export function isCraftId(value: string): value is CraftId {
  return (CRAFT_IDS as string[]).includes(value);
}

export function getDefaultPalette(craft: CraftId): PaletteColor[] {
  return CRAFTS[craft].defaultPalette.map((color) => ({ ...color }));
}

export const SYMBOL_POOL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcdefghijklmnopqrstuvwxyz';
