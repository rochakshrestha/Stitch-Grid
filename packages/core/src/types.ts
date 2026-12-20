export type CraftId = 'pixel' | 'cross-stitch' | 'fuse-beads' | 'diamond-painting';

/**
 * Yarn / stitch gauge measured from a rectangular swatch.
 * Example: a merino swatch 10 x 10 cm with 21 stitches and 30 rows is
 * { swatchWidthCm: 10, swatchHeightCm: 10, stitches: 21, rows: 30 }.
 */
export interface GaugeSpec {
  /** Measured swatch width in centimetres. */
  swatchWidthCm: number;
  /** Measured swatch height in centimetres. */
  swatchHeightCm: number;
  /** Stitches counted across swatchWidthCm. */
  stitches: number;
  /** Rows counted over swatchHeightCm. */
  rows: number;
  /** Optional yarn / needle label, e.g. "Merino 4-ply". */
  yarn?: string;
}

/** Physical dimensions implied by a grid (columns x rows) at a given gauge. */
export interface FinishedSize {
  widthCm: number;
  heightCm: number;
  widthMm: number;
  heightMm: number;
  widthIn: number;
  heightIn: number;
  stitchesPerCm: number;
  rowsPerCm: number;
  stitchWidthCm: number;
  rowHeightCm: number;
}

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
  /** Optional measured yarn swatch / gauge used to convert the grid to finished centimetres. */
  gauge?: GaugeSpec | null;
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
  gauge?: GaugeSpec | null;
  finishedSize?: FinishedSize | null;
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
