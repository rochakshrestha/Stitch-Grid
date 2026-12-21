import type { CraftDef, CraftId, PaletteColor, StitchSpec } from './types.ts';

const c = (id: string, name: string, hex: string, symbol: string, stitch?: StitchSpec): PaletteColor =>
  stitch ? { id, name, hex, symbol, stitch } : { id, name, hex, symbol };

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
  knitting: {
    id: 'knitting',
    name: 'Knitting',
    tagline: 'Knit & purl symbols, colorwork & stitch checks',
    description:
      'Each square is one stitch. Palette entries carry a stitch code, stitch consumption and production, so charts can be checked row by row and turned into knitting instructions.',
    defaultSize: { width: 30, height: 30 },
    showSymbols: true,
    unit: 'stitch',
    defaultPalette: [
      c('knit', 'Knit', '#f6e7c8', 'K', { code: 'k', label: 'knit', consumes: 1, produces: 1 }),
      c('purl', 'Purl', '#b9c4bd', 'P', { code: 'p', label: 'purl', consumes: 1, produces: 1 }),
      c('yarn-over', 'Yarn over', '#f9a825', 'O', { code: 'yo', label: 'yarn over', consumes: 0, produces: 1 }),
      c('k2tog', 'K2tog', '#e0603c', '/', { code: 'k2tog', label: 'knit 2 together', consumes: 2, produces: 1 }),
      c('ssk', 'SSK', '#22736c', '\\', { code: 'ssk', label: 'slip slip knit', consumes: 2, produces: 1 }),
      c('slip', 'Slip', '#fffcf5', 'V', { code: 'sl', label: 'slip', consumes: 1, produces: 1 }),
      c('cable', 'Cable', '#8d7bc6', 'C', { code: 'c4f', label: 'cable 4 front', consumes: 4, produces: 4 }),
      c('no-stitch', 'No stitch', '#efe6d4', '•', { code: '-', label: 'no stitch', consumes: 0, produces: 0, noStitch: true }),
      c('red', 'Red', '#e53935', 'R', { code: 'k', label: 'red knit', consumes: 1, produces: 1 }),
      c('blue', 'Blue', '#1e88e5', 'B', { code: 'k', label: 'blue knit', consumes: 1, produces: 1 }),
      c('green', 'Green', '#43a047', 'G', { code: 'k', label: 'green knit', consumes: 1, produces: 1 }),
    ],
  },
  crochet: {
    id: 'crochet',
    name: 'Crochet',
    tagline: 'Stitch symbols, graphgans & written rows',
    description:
      'Each square is one crochet stitch or block. Use symbols for single crochet, chains, increases and decreases, then generate written rows and check stitch counts.',
    defaultSize: { width: 24, height: 24 },
    showSymbols: true,
    unit: 'stitch',
    defaultPalette: [
      c('single-crochet', 'Single crochet', '#f6e7c8', 'X', { code: 'sc', label: 'single crochet', consumes: 1, produces: 1 }),
      c('chain', 'Chain', '#f9a825', 'O', { code: 'ch', label: 'chain', consumes: 1, produces: 1 }),
      c('double-crochet', 'Double crochet', '#22736c', 'T', { code: 'dc', label: 'double crochet', consumes: 1, produces: 1 }),
      c('increase', 'Increase', '#e0603c', 'V', { code: 'inc', label: 'increase', consumes: 1, produces: 2 }),
      c('decrease', 'Decrease', '#8d7bc6', 'A', { code: 'dec', label: 'decrease', consumes: 2, produces: 1 }),
      c('slip-stitch', 'Slip stitch', '#fffcf5', '•', { code: 'sl st', label: 'slip stitch', consumes: 1, produces: 1 }),
      c('red', 'Red', '#e53935', 'R', { code: 'sc', label: 'red single crochet', consumes: 1, produces: 1 }),
      c('blue', 'Blue', '#1e88e5', 'B', { code: 'sc', label: 'blue single crochet', consumes: 1, produces: 1 }),
      c('green', 'Green', '#43a047', 'G', { code: 'sc', label: 'green single crochet', consumes: 1, produces: 1 }),
    ],
  },
};

/** Crafts whose palette entries carry stitch semantics. */
export const STITCH_CRAFTS: CraftId[] = ['knitting', 'crochet'];

export const CRAFT_LIST: CraftDef[] = Object.values(CRAFTS);

export const CRAFT_IDS = Object.keys(CRAFTS) as CraftId[];

export function isCraftId(value: string): value is CraftId {
  return (CRAFT_IDS as string[]).includes(value);
}

export function getDefaultPalette(craft: CraftId): PaletteColor[] {
  return CRAFTS[craft].defaultPalette.map((color) => ({ ...color, ...(color.stitch ? { stitch: { ...color.stitch } } : {}) }));
}

export function usesStitchSemantics(craft: CraftId): boolean {
  return STITCH_CRAFTS.includes(craft);
}

export const SYMBOL_POOL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcdefghijklmnopqrstuvwxyz';
