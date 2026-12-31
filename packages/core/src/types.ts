export type CraftId = 'pixel' | 'cross-stitch' | 'fuse-beads' | 'diamond-painting' | 'knitting' | 'crochet';

/**
 * Craft-aware stitch metadata attached to a palette entry.
 * For knitting/crochet charts a palette entry can represent a stitch type (knit, purl, yarn over,
 * single crochet, increase…) as well as a color, so written instructions and stitch-count checks
 * work without a second grid.
 */
export interface StitchSpec {
  /** Short written-pattern code, e.g. "k", "p", "yo", "sc". */
  code: string;
  /** Optional human-readable name; falls back to the palette color name. */
  label?: string;
  /** Stitches consumed from the previous row/round (default 1). */
  consumes?: number;
  /** Stitches produced for the next row/round (default 1). */
  produces?: number;
  /** True for visual spacers that are not worked (no-stitch). */
  noStitch?: boolean;
}

export type PatternMode = 'flat' | 'round' | 'c2c';

export interface PatternSettings {
  /** flat = alternating RS/WS rows; round = worked in the round; c2c = corner-to-corner diagonals. */
  mode?: PatternMode;
  /** Where the first row/diagonal starts. */
  start?: 'left' | 'right';
  /** Row word in written instructions ("Row", "Rnd", …). */
  rowWord?: string;
  /** Extra notes for the pattern sheet. */
  notes?: string;
}

export type MakeDirection = 'row' | 'column' | 'diagonal';
export type MakeDimMode = 'done' | 'todo' | 'except-current' | 'none';

/** Personal progress through a chart (the "Make mode" follow-along state). */
export interface ChartProgress {
  direction: MakeDirection;
  /** 1-based cursor row / column / diagonal index (counted from `start`). */
  cursor: number;
  start: 'start' | 'end';
  dim: MakeDimMode;
  /** Dimming strength 0.15–0.75. */
  brightness: number;
  /** Marked cells as "r,c" keys (1-based). */
  done: string[];
}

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
  /** Optional craft-aware stitch metadata (used by knitting/crochet instructions & checks). */
  stitch?: StitchSpec;
}

/** Named folder for related layers in the layer stack. */
export interface ChartLayerGroup {
  id: string;
  name: string;
}

/** One editable layer. Layers are stored bottom-to-top; -1 means transparent (show lower layers). */
export interface ChartLayer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  /** Optional layer group id; grouped layers are kept contiguous in the layer stack. */
  groupId?: string | null;
  /** rows x cols; -1 = transparent, otherwise index into the chart palette */
  cells: number[][];
}

export interface ChartDoc {
  id: string;
  title: string;
  craft: CraftId;
  width: number;
  height: number;
  palette: PaletteColor[];
  /** rows x cols; -1 = empty, otherwise index into palette. Always the flattened visible composite. */
  cells: number[][];
  /** Editable layers, bottom-to-top. Optional for old records; a single Base layer is assumed when absent. */
  layers?: ChartLayer[];
  /** Optional layer groups (folders). Layers reference these by `groupId`. */
  layerGroups?: ChartLayerGroup[];
  /** Layer targeted by ops that don't specify layerId (defaults to the topmost layer). */
  activeLayerId?: string;
  version: number;
  /** Optional measured yarn swatch / gauge used to convert the grid to finished centimetres. */
  gauge?: GaugeSpec | null;
  /** Optional written-pattern settings (row direction, in-the-round, c2c, notes). */
  pattern?: PatternSettings | null;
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
  pattern?: PatternSettings | null;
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
  maxLayers: 32,
  maxLayerGroups: 16,
  maxOps: 500,
} as const;
