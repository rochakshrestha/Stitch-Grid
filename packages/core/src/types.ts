export type CraftId = 'pixel' | 'cross-stitch' | 'fuse-beads' | 'diamond-painting';

export interface PaletteColor {
  /** Stable slug used in ops, e.g. "blue" */
  id: string;
  name: string;
  /** Normalized lowercase #rrggbb */
  hex: string;
  /** Single glyph used on charts and in ASCII maps */
  symbol: string;
}

export interface ChartDoc {
  id: string;
  title: string;
  craft: CraftId;
  width: number;
  height: number;
  palette: PaletteColor[];
  /** rows x cols; -1 = empty, otherwise index into palette */
  cells: number[][];
  version: number;
}

export interface ChartRecord extends ChartDoc {
  createdAt: string;
  updatedAt: string;
}

export interface ChartSummary {
  id: string;
  title: string;
  craft: CraftId;
  width: number;
  height: number;
  version: number;
  stitches: number;
  colorsUsed: number;
  createdAt: string;
  updatedAt: string;
}

export interface VersionSummary {
  version: number;
  note: string | null;
  createdAt: string;
  stitches: number;
  colorsUsed: number;
}

export interface CraftDef {
  id: CraftId;
  name: string;
  tagline: string;
  description: string;
  defaultSize: { width: number; height: number };
  showSymbols: boolean;
  unit: string;
  defaultPalette: PaletteColor[];
}

export class ChartError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ChartError';
  }
}

export const LIMITS = {
  minSide: 1,
  maxSide: 200,
  maxPalette: 64,
} as const;
