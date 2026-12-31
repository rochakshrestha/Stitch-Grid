import { CRAFTS, CRAFT_IDS, SYMBOL_POOL, getDefaultPalette, isCraftId } from './presets.ts';
import { normalizeGauge } from './gauge.ts';
import { computeFillCells, type FloodFillConnectivity, type FloodFillMode } from './fill.ts';
import { ChartError, LIMITS } from './types.ts';
import type { ChartDoc, ChartLayer, ChartLayerGroup, CraftId, GaugeSpec, PaletteColor, PatternSettings, StitchSpec } from './types.ts';

/* ------------------------------------------------------------------ */
/* Palette & validation helpers                                        */
/* ------------------------------------------------------------------ */

const HEX_RE = /^#([0-9a-f]{6})$/;

export function normalizeHex(input: string): string {
  if (typeof input !== 'string') throw new ChartError('Color hex must be a string like "#1e88e5".');
  let hex = input.trim().toLowerCase();
  if (!hex.startsWith('#')) hex = `#${hex}`;
  if (/^#[0-9a-f]{3}$/.test(hex)) {
    hex = `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`;
  }
  if (!HEX_RE.test(hex)) throw new ChartError(`Invalid color hex "${input}". Use a 6-digit hex like "#1e88e5".`);
  return hex;
}

export function slugify(input: string): string {
  const slug = input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'color';
}

function uniqueId(base: string, used: Set<string>): string {
  if (!used.has(base)) return base;
  let n = 2;
  while (used.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

function nextSymbol(used: Set<string>): string {
  for (const ch of SYMBOL_POOL) {
    if (!used.has(ch)) return ch;
  }
  throw new ChartError(`Palette is full (${LIMITS.maxPalette} colors max). Remove a color first.`);
}

export interface PaletteInputColor {
  id?: string;
  name: string;
  hex: string;
  symbol?: string;
  stitch?: StitchSpec | null;
}

/** Validate + normalize optional stitch metadata. Undefined/null means "plain color". */
export function normalizeStitch(input: unknown, label = 'stitch'): StitchSpec | undefined {
  if (input === undefined || input === null) return undefined;
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new ChartError(`${label} must be an object like {"code":"k","consumes":1,"produces":1}.`);
  }
  const raw = input as Record<string, unknown>;
  const code = raw.code === undefined || raw.code === null ? '' : String(raw.code).trim();
  if (!code) throw new ChartError(`${label}.code is required (e.g. "k", "p", "yo", "sc").`);
  if (code.length > 16) throw new ChartError(`${label}.code must be 16 characters or fewer.`);
  const num = (value: unknown, key: string) => {
    if (value === undefined || value === null || value === '') return 1;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 999) {
      throw new ChartError(`${label}.${key} must be a number between 0 and 999.`);
    }
    return Math.round(value * 100) / 100;
  };
  const out: StitchSpec = { code };
  if (raw.label !== undefined && raw.label !== null && String(raw.label).trim() !== '') {
    out.label = String(raw.label).trim().slice(0, 80);
  }
  const consumes = num(raw.consumes, 'consumes');
  const produces = num(raw.produces, 'produces');
  out.consumes = consumes;
  out.produces = produces;
  if (raw.noStitch === true) out.noStitch = true;
  return out;
}

/** Validate + normalize optional written-pattern settings. Returns null for an empty config. */
export function normalizePattern(input: unknown, label = 'pattern'): PatternSettings | null {
  if (input === undefined || input === null) return null;
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new ChartError(`${label} must be an object like {"mode":"round","start":"left"}.`);
  }
  const raw = input as Record<string, unknown>;
  const out: PatternSettings = {};
  if (raw.mode !== undefined && raw.mode !== null && raw.mode !== '') {
    if (raw.mode !== 'flat' && raw.mode !== 'round' && raw.mode !== 'c2c') {
      throw new ChartError(`${label}.mode must be "flat", "round" or "c2c".`);
    }
    out.mode = raw.mode;
  }
  if (raw.start !== undefined && raw.start !== null && raw.start !== '') {
    if (raw.start !== 'left' && raw.start !== 'right') {
      throw new ChartError(`${label}.start must be "left" or "right".`);
    }
    out.start = raw.start;
  }
  if (raw.rowWord !== undefined && raw.rowWord !== null && String(raw.rowWord).trim() !== '') {
    out.rowWord = String(raw.rowWord).trim().slice(0, 12);
  }
  if (raw.notes !== undefined && raw.notes !== null && String(raw.notes).trim() !== '') {
    out.notes = String(raw.notes).trim().slice(0, 2000);
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** Validate + normalize a user supplied palette (ids & symbols are made unique). */
export function finalizePalette(input: PaletteInputColor[]): PaletteColor[] {
  if (!Array.isArray(input) || input.length === 0) throw new ChartError('Palette must be a non-empty array of colors.');
  if (input.length > LIMITS.maxPalette) throw new ChartError(`Palette can hold at most ${LIMITS.maxPalette} colors.`);
  const usedIds = new Set<string>();
  const usedSymbols = new Set<string>();
  const out: PaletteColor[] = [];
  for (const [i, raw] of input.entries()) {
    if (!raw || typeof raw !== 'object') throw new ChartError(`Palette entry ${i + 1} must be an object with name and hex.`);
    const name = String(raw.name ?? '').trim();
    if (!name) throw new ChartError(`Palette entry ${i + 1} needs a name.`);
    const hex = normalizeHex(raw.hex);
    const id = uniqueId(slugify(raw.id ?? name), usedIds);
    usedIds.add(id);
    let symbol: string;
    if (raw.symbol != null && String(raw.symbol).trim() !== '') {
      symbol = [...String(raw.symbol).trim()][0]!;
      if (usedSymbols.has(symbol)) throw new ChartError(`Symbol "${symbol}" is used twice in the palette. Symbols must be unique.`);
    } else {
      symbol = nextSymbol(usedSymbols);
    }
    usedSymbols.add(symbol);
    const stitch = normalizeStitch(raw.stitch, `Palette entry ${i + 1} stitch`);
    out.push({ id, name: name.slice(0, 40), hex, symbol, ...(stitch ? { stitch } : {}) });
  }
  return out;
}

function paletteRefList(palette: PaletteColor[]): string {
  return palette.map((c) => `${c.id} (${c.name} ${c.hex} "${c.symbol}")`).join(', ');
}

/** Resolve a color reference — palette id, hex code, or symbol — to a palette index. */
export function resolveColorIndex(palette: PaletteColor[], ref: string): number {
  if (typeof ref !== 'string' || ref.trim() === '') {
    throw new ChartError(`Color reference must be a palette color id. Available: ${paletteRefList(palette)}`);
  }
  const raw = ref.trim();
  const lower = raw.toLowerCase();
  let idx = palette.findIndex((c) => c.id === raw);
  if (idx >= 0) return idx;
  idx = palette.findIndex((c) => c.id === lower);
  if (idx >= 0) return idx;
  idx = palette.findIndex((c) => c.symbol === raw);
  if (idx >= 0) return idx;
  if (/^#?[0-9a-f]{3}([0-9a-f]{3})?$/i.test(raw)) {
    try {
      const hex = normalizeHex(raw);
      idx = palette.findIndex((c) => c.hex === hex);
      if (idx >= 0) return idx;
    } catch {
      /* fall through to error below */
    }
  }
  throw new ChartError(`Unknown color "${ref}". Available colors: ${paletteRefList(palette)}`);
}

/* ------------------------------------------------------------------ */
/* IDs & construction                                                  */
/* ------------------------------------------------------------------ */

const ID_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export function generateChartId(): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  let out = '';
  for (const b of bytes) out += ID_ALPHABET[b % ID_ALPHABET.length];
  return `${out.slice(0, 5)}-${out.slice(5)}`;
}

export function createEmptyCells(width: number, height: number): number[][] {
  return Array.from({ length: height }, () => Array.from({ length: width }, () => -1));
}

export const BASE_LAYER_ID = 'base';

/* ------------------------------------------------------------------ */
/* Layers                                                              */
/* ------------------------------------------------------------------ */

export function baseLayer(cells: number[][], id = BASE_LAYER_ID, name = 'Base'): ChartLayer {
  return { id, name, visible: true, locked: false, cells: cells.map((row) => row.slice()) };
}

export function generateLayerId(used: Iterable<string> = []): string {
  const taken = new Set(used);
  for (;;) {
    const bytes = new Uint8Array(4);
    crypto.getRandomValues(bytes);
    let out = '';
    for (const b of bytes) out += ID_ALPHABET[b % ID_ALPHABET.length];
    const id = `layer-${out}`;
    if (!taken.has(id)) return id;
  }
}

export function generateLayerGroupId(used: Iterable<string> = []): string {
  const taken = new Set(used);
  for (;;) {
    const bytes = new Uint8Array(4);
    crypto.getRandomValues(bytes);
    let out = '';
    for (const b of bytes) out += ID_ALPHABET[b % ID_ALPHABET.length];
    const id = `group-${out}`;
    if (!taken.has(id)) return id;
  }
}

/** Flatten layers bottom-to-top: topmost visible non-empty cell wins. */
export function flattenLayers(layers: ChartLayer[], width: number, height: number): number[][] {
  const out = createEmptyCells(width, height);
  for (const layer of layers) {
    if (!layer.visible) continue;
    for (let r = 0; r < height; r++) {
      const row = layer.cells[r];
      if (!row) continue;
      const outRow = out[r]!;
      for (let c = 0; c < width; c++) {
        const v = row[c];
        if (v !== undefined && v >= 0) outRow[c] = v;
      }
    }
  }
  return out;
}

/** Resolve a chart's editable layers, groups and active id, materializing a Base layer for old charts. */
export function resolveChartLayers(doc: Pick<ChartDoc, 'cells' | 'layers' | 'activeLayerId' | 'layerGroups'>): {
  layers: ChartLayer[];
  activeLayerId: string;
  layerGroups: ChartLayerGroup[];
} {
  const seenGroupIds = new Set<string>();
  const layerGroups: ChartLayerGroup[] = [];
  if (Array.isArray(doc.layerGroups)) {
    for (const [idx, raw] of doc.layerGroups.entries()) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
      const g = raw as Partial<ChartLayerGroup>;
      const id = typeof g.id === 'string' && g.id.trim() ? g.id.trim().slice(0, 60) : `group-${idx + 1}`;
      if (seenGroupIds.has(id)) continue;
      if (layerGroups.length >= LIMITS.maxLayerGroups) break;
      seenGroupIds.add(id);
      const rawName = typeof g.name === 'string' ? g.name.trim() : '';
      layerGroups.push({ id, name: (rawName || `Group ${layerGroups.length + 1}`).slice(0, 60) });
    }
  }
  const knownGroupIds = new Set(layerGroups.map((g) => g.id));
  const layers: ChartLayer[] =
    doc.layers && doc.layers.length > 0
      ? doc.layers.map((layer, idx) => {
          const rawGroupId = typeof layer.groupId === 'string' ? layer.groupId.trim() : '';
          const groupId = rawGroupId && knownGroupIds.has(rawGroupId) ? rawGroupId : undefined;
          const out: ChartLayer = {
            id: typeof layer.id === 'string' && layer.id ? layer.id : `layer-${idx + 1}`,
            name: typeof layer.name === 'string' && layer.name ? layer.name : idx === 0 ? 'Base' : `Layer ${idx + 1}`,
            visible: layer.visible !== false,
            locked: layer.locked === true,
            cells: layer.cells.map((row) => row.slice()),
          };
          if (groupId) out.groupId = groupId;
          return out;
        })
      : [baseLayer(doc.cells)];
  const usedGroupIds = new Set(layers.map((l) => l.groupId).filter((v): v is string => typeof v === 'string' && v.length > 0));
  const prunedGroups = layerGroups.filter((g) => usedGroupIds.has(g.id));
  const activeLayerId =
    doc.activeLayerId && layers.some((l) => l.id === doc.activeLayerId)
      ? doc.activeLayerId
      : layers[layers.length - 1]!.id;
  return { layers, activeLayerId, layerGroups: prunedGroups };
}

/** Validate layers passed through PUT /state or snapshots. */
export function validateChartLayers(input: unknown, width: number, height: number, paletteSize: number): ChartLayer[] {
  if (!Array.isArray(input) || input.length === 0) {
    throw new ChartError('layers must be a non-empty array of { id, name, visible?, locked?, groupId?, cells } objects.');
  }
  if (input.length > LIMITS.maxLayers) {
    throw new ChartError(`A chart can have at most ${LIMITS.maxLayers} layers.`);
  }
  const usedIds = new Set<string>();
  return input.map((raw, idx) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new ChartError(`layers[${idx}] must be an object with id, name and cells.`);
    }
    const r = raw as Record<string, unknown>;
    const id = r.id === undefined || r.id === null || String(r.id).trim() === '' ? `layer-${idx + 1}` : String(r.id).trim();
    if (id.length > 60) throw new ChartError(`layers[${idx}].id must be 60 characters or fewer.`);
    if (usedIds.has(id)) throw new ChartError(`Duplicate layer id "${id}".`);
    usedIds.add(id);
    const rawName = r.name === undefined || r.name === null ? '' : String(r.name).trim();
    const name = (rawName || (idx === 0 ? 'Base' : `Layer ${idx + 1}`)).slice(0, 60);
    const rawGroupId = r.groupId === undefined || r.groupId === null ? '' : String(r.groupId).trim();
    if (rawGroupId.length > 60) throw new ChartError(`layers[${idx}].groupId must be 60 characters or fewer.`);
    if (r.cells === undefined) throw new ChartError(`layers[${idx}] ("${name}") needs a cells matrix.`);
    const cells = validateCells(r.cells as number[][], width, height, paletteSize);
    const out: ChartLayer = { id, name, visible: r.visible !== false, locked: r.locked === true, cells };
    if (rawGroupId) out.groupId = rawGroupId;
    return out;
  });
}

/** Validate layer group definitions passed through PUT /state or snapshots. */
export function validateChartGroups(input: unknown): ChartLayerGroup[] {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input)) {
    throw new ChartError('layerGroups must be an array of { id, name } objects.');
  }
  if (input.length > LIMITS.maxLayerGroups) {
    throw new ChartError(`A chart can have at most ${LIMITS.maxLayerGroups} layer groups.`);
  }
  const usedIds = new Set<string>();
  return input.map((raw, idx) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new ChartError(`layerGroups[${idx}] must be an object with id and name.`);
    }
    const r = raw as Record<string, unknown>;
    const id = r.id === undefined || r.id === null || String(r.id).trim() === '' ? `group-${idx + 1}` : String(r.id).trim();
    if (id.length > 60) throw new ChartError(`layerGroups[${idx}].id must be 60 characters or fewer.`);
    if (usedIds.has(id)) throw new ChartError(`Duplicate layer group id "${id}".`);
    usedIds.add(id);
    const rawName = r.name === undefined || r.name === null ? '' : String(r.name).trim();
    const name = (rawName || `Group ${idx + 1}`).slice(0, 60);
    return { id, name };
  });
}

function assertSide(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new ChartError(`${label} must be a whole number between ${LIMITS.minSide} and ${LIMITS.maxSide}.`);
  }
  if (value < LIMITS.minSide || value > LIMITS.maxSide) {
    throw new ChartError(`${label} must be between ${LIMITS.minSide} and ${LIMITS.maxSide} (got ${value}).`);
  }
  return value;
}

/** Validate a numeric cells matrix (rows x cols, palette indices or -1 for empty). */
export function validateCells(cells: number[][], width: number, height: number, paletteSize: number): number[][] {
  if (!Array.isArray(cells) || cells.length !== height) {
    throw new ChartError(`cells must have exactly ${height} rows (one per grid row).`);
  }
  const out: number[][] = [];
  for (const [r, line] of cells.entries()) {
    if (!Array.isArray(line) || line.length !== width) {
      throw new ChartError(`cells row ${r + 1} must have exactly ${width} columns.`);
    }
    out.push(
      line.map((v, c) => {
        if (typeof v !== 'number' || !Number.isInteger(v) || v < -1 || v >= paletteSize) {
          throw new ChartError(
            `cells[${r}][${c}] = ${JSON.stringify(v)} is not valid. Use -1 for empty or a palette index 0..${paletteSize - 1}.`,
          );
        }
        return v;
      }),
    );
  }
  return out;
}

/**
 * Parse symbol-grid rows (e.g. ["DDTT...", "DDTT..."]) into a numeric cells matrix.
 * Characters resolve from `mapping` first, then palette symbols. `.` and space are empty
 * unless explicitly mapped. Rows must all have the same width.
 */
export function parseSymbolRows(
  rows: string[],
  palette: PaletteColor[],
  mapping: Record<string, string | null> = {},
): { width: number; height: number; cells: number[][] } {
  if (!Array.isArray(rows) || rows.length === 0 || rows.some((r) => typeof r !== 'string')) {
    throw new ChartError('rows must be a non-empty array of strings (one string per grid row), e.g. ["RR..", "RR.."].');
  }
  if (rows.length > LIMITS.maxSide) {
    throw new ChartError(`Symbol grid has too many rows (${rows.length}); maximum is ${LIMITS.maxSide}.`);
  }
  const height = rows.length;
  const width = rows[0]!.length;
  if (width === 0) throw new ChartError('Symbol rows cannot be empty.');
  if (width > LIMITS.maxSide) {
    throw new ChartError(`Symbol grid is too wide (${width}); maximum is ${LIMITS.maxSide}.`);
  }
  for (let r = 0; r < height; r++) {
    if (rows[r]!.length !== width) {
      throw new ChartError(`Symbol row ${r + 1} has ${rows[r]!.length} columns but row 1 has ${width}. All rows must have the same width.`);
    }
  }
  const cache = new Map<string, number>();
  const cells: number[][] = [];
  for (let r = 0; r < height; r++) {
    const row: number[] = [];
    const line = rows[r]!;
    for (let c = 0; c < width; c++) {
      const ch = line[c]!;
      let idx: number;
      if (cache.has(ch)) {
        idx = cache.get(ch)!;
      } else if (Object.prototype.hasOwnProperty.call(mapping, ch)) {
        const mapped = mapping[ch];
        idx = mapped === null || mapped === undefined || mapped === '' ? -1 : resolveColorIndex(palette, mapped);
        cache.set(ch, idx);
      } else if (ch === '.' || ch === ' ') {
        idx = -1;
        cache.set(ch, idx);
      } else {
        try {
          idx = resolveColorIndex(palette, ch);
          cache.set(ch, idx);
        } catch (err) {
          const detail = err instanceof Error ? err.message : String(err);
          throw new ChartError(`Symbol grid row ${r + 1}, col ${c + 1}: ${detail}`);
        }
      }
      row.push(idx);
    }
    cells.push(row);
  }
  return { width, height, cells };
}

export interface CreateChartInput {
  id?: string;
  title?: string;
  craft: string;
  width?: number;
  height?: number;
  palette?: PaletteInputColor[];
  /** Optional full grid of palette indices (rows x cols, -1 = empty). */
  cells?: number[][];
  /** Optional symbol-grid rows (alternative to `cells`), e.g. ["RR..", "RR.."]. */
  rows?: string[];
  /** Alias for `rows`. */
  symbolRows?: string[];
  /** Optional character → color override used with `rows`. */
  mapping?: Record<string, string | null>;
  /** Optional swatch/gauge used to derive finished physical dimensions in centimetres. */
  gauge?: GaugeSpec | null;
  /** Optional written-pattern settings (flat/round/c2c, start side, row word, notes). */
  pattern?: PatternSettings | null;
}

export function createChartDoc(input: CreateChartInput): ChartDoc {
  if (!input || typeof input.craft !== 'string' || !isCraftId(input.craft)) {
    throw new ChartError(`Unknown craft "${input?.craft}". Choose one of: ${CRAFT_IDS.join(', ')}.`);
  }
  const craft: CraftId = input.craft;
  const def = CRAFTS[craft];
  const title = (input.title ?? 'Untitled chart').trim().slice(0, 120) || 'Untitled chart';
  const palette = input.palette ? finalizePalette(input.palette) : getDefaultPalette(craft);
  const rowsInput = input.rows ?? input.symbolRows;
  if (input.cells !== undefined && rowsInput !== undefined) {
    throw new ChartError('Provide either "cells" (numeric matrix) or "rows" (symbol grid), not both.');
  }

  let width: number;
  let height: number;
  let cells: number[][];

  if (rowsInput !== undefined) {
    const parsed = parseSymbolRows(rowsInput, palette, input.mapping ?? {});
    width = assertSide(input.width ?? parsed.width, 'width');
    height = assertSide(input.height ?? parsed.height, 'height');
    if (parsed.width !== width || parsed.height !== height) {
      throw new ChartError(
        `Symbol grid is ${parsed.width}x${parsed.height} but width/height is ${width}x${height}. Omit width/height or match the grid.`,
      );
    }
    cells = parsed.cells;
  } else if (input.cells !== undefined) {
    if (!Array.isArray(input.cells) || input.cells.length === 0) {
      throw new ChartError('"cells" must be a non-empty rows x cols matrix of palette indices (-1 = empty).');
    }
    const inferredHeight = input.cells.length;
    const inferredWidth = Array.isArray(input.cells[0]) ? input.cells[0]!.length : 0;
    width = assertSide(input.width ?? inferredWidth, 'width');
    height = assertSide(input.height ?? inferredHeight, 'height');
    cells = validateCells(input.cells, width, height, palette.length);
  } else {
    width = assertSide(input.width ?? def.defaultSize.width, 'width');
    height = assertSide(input.height ?? def.defaultSize.height, 'height');
    cells = createEmptyCells(width, height);
  }

  return {
    id: input.id ?? generateChartId(),
    title,
    craft,
    width,
    height,
    palette,
    cells,
    layers: [baseLayer(cells)],
    activeLayerId: BASE_LAYER_ID,
    version: 1,
    gauge: normalizeGauge(input.gauge ?? null),
    pattern: normalizePattern(input.pattern),
  };
}

/* ------------------------------------------------------------------ */
/* Ops                                                                 */
/* ------------------------------------------------------------------ */

type LayerTarget = {
  /** Target layer id. Defaults to the chart's activeLayerId. */
  layerId?: string;
  /** Apply this operation to every layer (used by structural row/column shifts). */
  allLayers?: boolean;
};

/** Optional mask limiting a fill to a rectangle or a list of 1-based "row,col" cell keys. */
export type FillClip =
  | { row1: number; col1: number; row2: number; col2: number }
  | { cells: string[] };

export type ChartOp =
  | ({ type: 'set'; cells: Array<[number, number, string | null]> } & LayerTarget)
  | ({ type: 'clear'; row1: number; col1: number; row2: number; col2: number } & LayerTarget)
  | ({ type: 'rect'; row1: number; col1: number; row2: number; col2: number; color: string; outline?: boolean } & LayerTarget)
  | ({
      type: 'fill';
      row: number;
      col: number;
      color: string;
      /** Match 4-connected cells (default) or every matching cell in the clip. */
      mode?: FloodFillMode;
      /** Neighbour connectivity for connected fills (default 4). */
      connectivity?: FloodFillConnectivity;
      /** Use the visible composite as the fill boundary while writing the result to the target layer. */
      sampleAllLayers?: boolean;
      /** Extra palette color ids/references treated as matching the start color (similar-color fill). */
      matchColors?: string[];
      /** Restrict which cells can be filled (selection clipping). */
      clip?: FillClip;
    } & LayerTarget)
  | ({ type: 'line'; row1: number; col1: number; row2: number; col2: number; color: string } & LayerTarget)
  | ({ type: 'stamp'; row: number; col: number; pattern: string[]; mapping?: Record<string, string | null> } & LayerTarget)
  | ({ type: 'replaceColor'; from: string; to: string | null } & LayerTarget)
  | ({ type: 'swapColors'; a: string; b: string } & LayerTarget)
  | { type: 'shift'; dRow: number; dCol: number }
  | { type: 'flip'; axis: 'horizontal' | 'vertical' }
  | ({ type: 'moveRegion'; row1: number; col1: number; row2: number; col2: number; dRow: number; dCol: number; copy?: boolean } & LayerTarget)
  | ({ type: 'flipRegion'; row1: number; col1: number; row2: number; col2: number; axis: 'horizontal' | 'vertical' } & LayerTarget)
  | ({ type: 'rotateRegion'; row1: number; col1: number; row2: number; col2: number; direction: 'cw' | 'ccw' } & LayerTarget)
  | ({
      type: 'tileRegion';
      row1: number;
      col1: number;
      row2: number;
      col2: number;
      /** Total copies across including the original (default 1). */
      repeatCols?: number;
      /** Total copies down including the original (default 1). */
      repeatRows?: number;
      gapCols?: number;
      gapRows?: number;
      /** Horizontal tiling direction: copies to the right (ltr, default) or left (rtl) of the original. */
      direction?: 'ltr' | 'rtl';
    } & LayerTarget)
  | ({
      type: 'scaleRegion';
      row1: number;
      col1: number;
      row2: number;
      col2: number;
      /** 2 doubles the section (each stitch becomes 2×2); 0.5 halves it in place on the target layer. */
      factor: 2 | 0.5;
      /** Write the scaled result onto a new layer above the target layer, leaving the original layer untouched. */
      toNewLayer?: boolean;
    } & LayerTarget)
  | { type: 'resize'; width: number; height: number; offsetRow?: number; offsetCol?: number }
  | { type: 'paletteAdd'; color: PaletteInputColor }
  | { type: 'paletteUpdate'; id: string; name?: string; hex?: string; symbol?: string; stitch?: StitchSpec | null }
  | { type: 'paletteRemove'; id: string }
  | { type: 'paletteReorder'; id: string; toIndex: number }
  | { type: 'layerAdd'; id?: string; name?: string; groupId?: string | null }
  | { type: 'layerDuplicate'; id?: string; name?: string }
  | { type: 'layerRename'; id?: string; name: string }
  | { type: 'layerUpdate'; id?: string; visible?: boolean; locked?: boolean }
  | { type: 'layerRemove'; id?: string }
  | { type: 'layerReorder'; id?: string; toIndex: number }
  | { type: 'layerActivate'; id: string }
  | { type: 'layerGroupCreate'; id?: string; name?: string; layerIds?: string[] }
  | { type: 'layerGroupRename'; id: string; name: string }
  | { type: 'layerGroupRemove'; id: string }
  | { type: 'layerGroupAssign'; id: string; layerIds: string[] }
  | { type: 'layerGroupUnassign'; id?: string; layerIds: string[] };

function intOrThrow(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new ChartError(`${label} must be a whole number (got ${JSON.stringify(value)}).`);
  }
  return value;
}

function clampBounds(doc: ChartDoc, row1: number, col1: number, row2: number, col2: number) {
  const r1 = Math.max(1, Math.min(row1, row2));
  const r2 = Math.min(doc.height, Math.max(row1, row2));
  const c1 = Math.max(1, Math.min(col1, col2));
  const c2 = Math.min(doc.width, Math.max(col1, col2));
  if (r1 > r2 || c1 > c2) {
    throw new ChartError(`Rectangle rows ${row1}..${row2}, cols ${col1}..${col2} is outside the ${doc.width}x${doc.height} grid.`);
  }
  return { r1, r2, c1, c2 };
}

function assertCell(doc: ChartDoc, row: number, col: number) {
  if (row < 1 || row > doc.height || col < 1 || col > doc.width) {
    throw new ChartError(
      `Cell (row ${row}, col ${col}) is outside the ${doc.width}x${doc.height} grid. Rows are 1..${doc.height}, columns are 1..${doc.width}.`,
    );
  }
}

interface Work {
  doc: ChartDoc;
  palette: PaletteColor[];
  layers: ChartLayer[];
  layerGroups: ChartLayerGroup[];
  activeLayerId: string;
  /** Scratch reference to the cells matrix currently being edited. */
  cells: number[][];
}

const EDIT_OP_TYPES = new Set<string>([
  'set',
  'clear',
  'rect',
  'fill',
  'line',
  'stamp',
  'replaceColor',
  'swapColors',
  'moveRegion',
  'flipRegion',
  'rotateRegion',
  'tileRegion',
]);

function layerById(work: Work, id: unknown): ChartLayer {
  const raw = id === undefined || id === null || String(id).trim() === '' ? work.activeLayerId : String(id).trim();
  const layer = work.layers.find((l) => l.id === raw);
  if (!layer) {
    throw new ChartError(
      `Unknown layer "${raw}". Available layers: ${work.layers.map((l) => `${l.id} ("${l.name}")`).join(', ')}.`,
    );
  }
  return layer;
}

function resolveEditTargets(work: Work, op: ChartOp & LayerTarget): ChartLayer[] {
  if (op.allLayers === true) return work.layers;
  if (op.layerId !== undefined && typeof op.layerId !== 'string') {
    throw new ChartError(`${op.type}: "layerId" must be a string.`);
  }
  const layer = layerById(work, op.layerId);
  if (layer.locked) throw new ChartError(`Layer "${layer.name}" is locked. Unlock it before editing.`);
  if (!layer.visible) throw new ChartError(`Layer "${layer.name}" is hidden. Show it before editing.`);
  return [layer];
}

function uniqueLayerName(work: Work, base: string): string {
  const names = new Set(work.layers.map((l) => l.name));
  if (!names.has(base)) return base.slice(0, 60);
  let n = 2;
  while (names.has(`${base} ${n}`)) n++;
  return `${base} ${n}`.slice(0, 60);
}

function groupById(work: Work, id: unknown): ChartLayerGroup {
  const raw = typeof id === 'string' ? id.trim() : '';
  const group = work.layerGroups.find((g) => g.id === raw);
  if (!group) {
    const available = work.layerGroups.map((g) => `${g.id} ("${g.name}")`).join(', ');
    throw new ChartError(`Unknown layer group "${raw}". Available groups: ${available || 'none'}.`);
  }
  return group;
}

function uniqueGroupName(work: Work, base: string): string {
  const names = new Set(work.layerGroups.map((g) => g.name));
  if (!names.has(base)) return base.slice(0, 60);
  let n = 2;
  while (names.has(`${base} ${n}`)) n++;
  return `${base} ${n}`.slice(0, 60);
}

function layersByIds(work: Work, layerIds: unknown): ChartLayer[] {
  if (!Array.isArray(layerIds) || layerIds.length === 0) {
    throw new ChartError('layerIds must be a non-empty array of layer ids.');
  }
  const out: ChartLayer[] = [];
  const seen = new Set<string>();
  for (const raw of layerIds) {
    if (typeof raw !== 'string' || !raw.trim()) {
      throw new ChartError('layerIds must contain non-empty layer id strings.');
    }
    const layer = layerById(work, raw);
    if (seen.has(layer.id)) continue;
    seen.add(layer.id);
    out.push(layer);
  }
  return out;
}

/** Drop group definitions that no longer contain any layers. */
function pruneEmptyGroups(work: Work) {
  const used = new Set(
    work.layers.map((l) => l.groupId).filter((v): v is string => typeof v === 'string' && v.length > 0),
  );
  work.layerGroups = work.layerGroups.filter((g) => used.has(g.id));
}

/** Keep every grouped block contiguous by moving the selected layers to their topmost position. */
function makeLayersContiguous(work: Work, layerIds: Set<string>) {
  const targets = work.layers.filter((l) => layerIds.has(l.id));
  if (targets.length < 2) return;
  const topIndex = Math.max(...targets.map((l) => work.layers.indexOf(l)));
  const blockStart = topIndex - targets.length + 1;
  const rest = work.layers.filter((l) => !layerIds.has(l.id));
  rest.splice(blockStart, 0, ...targets);
  work.layers = rest;
}

function fillClipPredicate(work: Work, clip: unknown): ((row: number, col: number) => boolean) | undefined {
  if (clip === undefined || clip === null) return undefined;
  if (typeof clip !== 'object' || Array.isArray(clip)) {
    throw new ChartError('fill: "clip" must be a rectangle or { cells: ["row,col", ...] }.');
  }
  const raw = clip as Record<string, unknown>;
  if (Array.isArray(raw.cells)) {
    const keys = new Set<string>();
    for (const entry of raw.cells) {
      if (typeof entry !== 'string') throw new ChartError('fill: clip.cells must be an array of "row,col" strings.');
      const parts = entry.split(',');
      const row = Number(parts[0]);
      const col = Number(parts[1]);
      if (parts.length !== 2 || !Number.isInteger(row) || !Number.isInteger(col)) {
        throw new ChartError(`fill: invalid clip cell "${entry}" (expected "row,col").`);
      }
      keys.add(`${row},${col}`);
    }
    return (row, col) => keys.has(`${row + 1},${col + 1}`);
  }
  const row1 = intOrThrow(raw.row1, 'fill clip row1');
  const col1 = intOrThrow(raw.col1, 'fill clip col1');
  const row2 = intOrThrow(raw.row2, 'fill clip row2');
  const col2 = intOrThrow(raw.col2, 'fill clip col2');
  const r1 = Math.min(row1, row2);
  const r2 = Math.max(row1, row2);
  const c1 = Math.min(col1, col2);
  const c2 = Math.max(col1, col2);
  return (row, col) => row + 1 >= r1 && row + 1 <= r2 && col + 1 >= c1 && col + 1 <= c2;
}

function applyFillToLayer(
  work: Work,
  op: Extract<ChartOp, { type: 'fill' }>,
  targetCells: number[][],
  sourceCells: number[][],
): void {
  const row = intOrThrow(op.row, 'row');
  const col = intOrThrow(op.col, 'col');
  assertCell(work.doc, row, col);
  const idx = resolveColorIndex(work.palette, op.color);
  const connectivity = op.connectivity ?? 4;
  if (connectivity !== 4 && connectivity !== 8) {
    throw new ChartError('fill: "connectivity" must be 4 or 8.');
  }
  const mode = op.mode ?? 'connected';
  if (mode !== 'connected' && mode !== 'all') {
    throw new ChartError('fill: "mode" must be "connected" or "all".');
  }
  const within = fillClipPredicate(work, op.clip);
  const startValue = sourceCells[row - 1]?.[col - 1] ?? -1;
  if (startValue === idx) return;

  const matchIdx = new Set<number>();
  if (startValue >= 0) matchIdx.add(startValue);
  if (op.matchColors !== undefined) {
    if (!Array.isArray(op.matchColors)) {
      throw new ChartError('fill: "matchColors" must be an array of palette color ids.');
    }
    for (const ref of op.matchColors) {
      if (typeof ref !== 'string') throw new ChartError('fill: matchColors entries must be color id strings.');
      matchIdx.add(resolveColorIndex(work.palette, ref));
    }
  }
  const matches =
    startValue < 0
      ? (value: number) => value < 0
      : (value: number) => matchIdx.has(value);
  const region = computeFillCells(sourceCells, row - 1, col - 1, {
    connectivity,
    mode,
    matches,
    ...(within ? { within } : {}),
  });
  for (const [r, c] of region) targetCells[r]![c] = idx;
}

function applyOne(work: Work, op: ChartOp, opIndex: number): void {
  if (!op || typeof op !== 'object' || typeof (op as { type?: unknown }).type !== 'string') {
    throw new ChartError(`Op #${opIndex + 1} must be an object with a "type" field.`);
  }
  // Halving without a new layer edits only the target layer(s) in place; doubling is structural and grows every layer.
  if (op.type === 'scaleRegion' && op.factor === 0.5 && !op.toNewLayer) {
    const targets = resolveEditTargets(work, op as ChartOp & LayerTarget);
    for (const layer of targets) {
      work.cells = layer.cells;
      applyOneRaw(work, op, opIndex);
      layer.cells = work.cells;
    }
    return;
  }
  if (op.type === 'fill') {
    const targets = resolveEditTargets(work, op);
    const composite = op.sampleAllLayers ? flattenLayers(work.layers, work.doc.width, work.doc.height) : null;
    for (const layer of targets) {
      applyFillToLayer(work, op, layer.cells, composite ?? layer.cells);
    }
    return;
  }
  if (EDIT_OP_TYPES.has(op.type)) {
    const targets = resolveEditTargets(work, op as ChartOp & LayerTarget);
    for (const layer of targets) {
      work.cells = layer.cells;
      applyOneRaw(work, op, opIndex);
      layer.cells = work.cells;
    }
    return;
  }
  applyOneRaw(work, op, opIndex);
}

function applyOneRaw(work: Work, op: ChartOp, opIndex: number): void {
  if (!op || typeof op !== 'object' || typeof (op as { type?: unknown }).type !== 'string') {
    throw new ChartError(`Op #${opIndex + 1} must be an object with a "type" field.`);
  }
  const { width, height } = work.doc;

  switch (op.type) {
    case 'set': {
      if (!Array.isArray(op.cells)) throw new ChartError('set: "cells" must be an array of [row, col, color] tuples.');
      for (const entry of op.cells) {
        if (!Array.isArray(entry) || entry.length < 3) {
          throw new ChartError('set: each cell must be [row, col, colorId] (use null to erase).');
        }
        const [row, col, color] = entry as [unknown, unknown, unknown];
        const r = intOrThrow(row, 'set row');
        const c = intOrThrow(col, 'set col');
        assertCell(work.doc, r, c);
        let idx = -1;
        if (color !== null && color !== undefined && color !== '') {
          if (typeof color !== 'string') throw new ChartError('set: color must be a palette color id string or null.');
          idx = resolveColorIndex(work.palette, color);
        }
        work.cells[r - 1]![c - 1] = idx;
      }
      return;
    }
    case 'clear': {
      const row1 = intOrThrow(op.row1, 'row1');
      const col1 = intOrThrow(op.col1, 'col1');
      const row2 = intOrThrow(op.row2, 'row2');
      const col2 = intOrThrow(op.col2, 'col2');
      const { r1, r2, c1, c2 } = clampBounds(work.doc, row1, col1, row2, col2);
      for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) work.cells[r - 1]![c - 1] = -1;
      return;
    }
    case 'rect': {
      const row1 = intOrThrow(op.row1, 'row1');
      const col1 = intOrThrow(op.col1, 'col1');
      const row2 = intOrThrow(op.row2, 'row2');
      const col2 = intOrThrow(op.col2, 'col2');
      const idx = resolveColorIndex(work.palette, op.color);
      const { r1, r2, c1, c2 } = clampBounds(work.doc, row1, col1, row2, col2);
      for (let r = r1; r <= r2; r++) {
        for (let c = c1; c <= c2; c++) {
          if (op.outline && r !== r1 && r !== r2 && c !== c1 && c !== c2) continue;
          work.cells[r - 1]![c - 1] = idx;
        }
      }
      return;
    }
    case 'line': {
      const row1 = intOrThrow(op.row1, 'row1');
      const col1 = intOrThrow(op.col1, 'col1');
      const row2 = intOrThrow(op.row2, 'row2');
      const col2 = intOrThrow(op.col2, 'col2');
      assertCell(work.doc, row1, col1);
      assertCell(work.doc, row2, col2);
      const idx = resolveColorIndex(work.palette, op.color);
      for (const [r, c] of linePoints(row1, col1, row2, col2)) work.cells[r - 1]![c - 1] = idx;
      return;
    }
    case 'stamp': {
      const row = intOrThrow(op.row, 'row');
      const col = intOrThrow(op.col, 'col');
      if (!Array.isArray(op.pattern) || op.pattern.length === 0 || op.pattern.some((l) => typeof l !== 'string')) {
        throw new ChartError('stamp: "pattern" must be a non-empty array of strings (one string per row).');
      }
      const mapping = op.mapping ?? {};
      const cache = new Map<string, number>();
      for (const [i, line] of op.pattern.entries()) {
        for (let j = 0; j < line.length; j++) {
          const ch = line[j]!;
          if (ch === ' ' || ch === '.') continue;
          let idx: number;
          if (cache.has(ch)) {
            idx = cache.get(ch)!;
          } else if (Object.prototype.hasOwnProperty.call(mapping, ch)) {
            const mapped = mapping[ch];
            idx = mapped === null || mapped === undefined || mapped === '' ? -1 : resolveColorIndex(work.palette, mapped);
            cache.set(ch, idx);
          } else {
            try {
              idx = resolveColorIndex(work.palette, ch);
              cache.set(ch, idx);
            } catch {
              throw new ChartError(
                `stamp: pattern character "${ch}" (pattern row ${i + 1}) does not match a palette symbol or id. ` +
                  `Pass mapping like {"${ch}": "blue"} using these colors: ${paletteRefList(work.palette)}`,
              );
            }
          }
          if (idx === -1) continue;
          const r = row + i;
          const c = col + j;
          if (r >= 1 && r <= height && c >= 1 && c <= width) work.cells[r - 1]![c - 1] = idx;
        }
      }
      return;
    }
    case 'replaceColor': {
      const from = resolveColorIndex(work.palette, op.from);
      const to = op.to === null || op.to === '' ? -1 : resolveColorIndex(work.palette, op.to);
      if (from === to) return;
      for (let r = 0; r < height; r++)
        for (let c = 0; c < width; c++) if (work.cells[r]![c] === from) work.cells[r]![c] = to;
      return;
    }
    case 'shift': {
      const dRow = intOrThrow(op.dRow, 'dRow');
      const dCol = intOrThrow(op.dCol, 'dCol');
      for (const layer of work.layers) {
        const next = createEmptyCells(width, height);
        for (let r = 0; r < height; r++) {
          for (let c = 0; c < width; c++) {
            const nr = r + dRow;
            const nc = c + dCol;
            if (nr >= 0 && nr < height && nc >= 0 && nc < width) next[nr]![nc] = layer.cells[r]![c]!;
          }
        }
        layer.cells = next;
      }
      return;
    }
    case 'flip': {
      if (op.axis !== 'horizontal' && op.axis !== 'vertical') {
        throw new ChartError('flip: "axis" must be "horizontal" (left↔right) or "vertical" (top↔bottom).');
      }
      for (const layer of work.layers) {
        if (op.axis === 'horizontal') {
          layer.cells = layer.cells.map((row) => [...row].reverse());
        } else {
          layer.cells = [...layer.cells].reverse().map((row) => [...row]);
        }
      }
      return;
    }
    case 'moveRegion': {
      const row1 = intOrThrow(op.row1, 'row1');
      const col1 = intOrThrow(op.col1, 'col1');
      const row2 = intOrThrow(op.row2, 'row2');
      const col2 = intOrThrow(op.col2, 'col2');
      const dRow = intOrThrow(op.dRow, 'dRow');
      const dCol = intOrThrow(op.dCol, 'dCol');
      const { r1, r2, c1, c2 } = clampBounds(work.doc, row1, col1, row2, col2);
      // Snapshot the block first so overlapping moves work.
      const block: number[][] = [];
      for (let r = r1; r <= r2; r++) block.push(work.cells[r - 1]!.slice(c1 - 1, c2));
      if (!op.copy) {
        for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) work.cells[r - 1]![c - 1] = -1;
      }
      for (let i = 0; i < block.length; i++) {
        for (let j = 0; j < block[i]!.length; j++) {
          const nr = r1 + i + dRow;
          const nc = c1 + j + dCol;
          if (nr >= 1 && nr <= height && nc >= 1 && nc <= width) work.cells[nr - 1]![nc - 1] = block[i]![j]!;
        }
      }
      return;
    }
    case 'flipRegion': {
      const row1 = intOrThrow(op.row1, 'row1');
      const col1 = intOrThrow(op.col1, 'col1');
      const row2 = intOrThrow(op.row2, 'row2');
      const col2 = intOrThrow(op.col2, 'col2');
      if (op.axis !== 'horizontal' && op.axis !== 'vertical') {
        throw new ChartError('flipRegion: "axis" must be "horizontal" (left↔right) or "vertical" (top↔bottom).');
      }
      const { r1, r2, c1, c2 } = clampBounds(work.doc, row1, col1, row2, col2);
      if (op.axis === 'horizontal') {
        for (let r = r1; r <= r2; r++) {
          const seg = work.cells[r - 1]!.slice(c1 - 1, c2).reverse();
          for (let c = c1; c <= c2; c++) work.cells[r - 1]![c - 1] = seg[c - c1]!;
        }
      } else {
        // deep-copy the rows so swapping doesn't alias the same arrays
        const rows = work.cells
          .slice(r1 - 1, r2)
          .reverse()
          .map((row) => row.slice());
        for (let i = 0; i < rows.length; i++) {
          for (let c = c1; c <= c2; c++) work.cells[r1 - 1 + i]![c - 1] = rows[i]![c - 1]!;
        }
      }
      return;
    }
    case 'rotateRegion': {
      const row1 = intOrThrow(op.row1, 'row1');
      const col1 = intOrThrow(op.col1, 'col1');
      const row2 = intOrThrow(op.row2, 'row2');
      const col2 = intOrThrow(op.col2, 'col2');
      if (op.direction !== 'cw' && op.direction !== 'ccw') {
        throw new ChartError('rotateRegion: "direction" must be "cw" (rotate right) or "ccw" (rotate left).');
      }
      const { r1, r2, c1, c2 } = clampBounds(work.doc, row1, col1, row2, col2);
      const oldH = r2 - r1 + 1;
      const oldW = c2 - c1 + 1;
      const block: number[][] = [];
      for (let r = r1; r <= r2; r++) block.push(work.cells[r - 1]!.slice(c1 - 1, c2));
      // Clear the original region, then place the rotated block anchored at its top-left.
      for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) work.cells[r - 1]![c - 1] = -1;
      for (let i = 0; i < oldH; i++) {
        for (let j = 0; j < oldW; j++) {
          const ni = op.direction === 'cw' ? j : oldW - 1 - j;
          const nj = op.direction === 'cw' ? oldH - 1 - i : i;
          const nr = r1 + ni;
          const nc = c1 + nj;
          if (nr >= 1 && nr <= height && nc >= 1 && nc <= width) work.cells[nr - 1]![nc - 1] = block[i]![j]!;
        }
      }
      return;
    }
    case 'tileRegion': {
      const row1 = intOrThrow(op.row1, 'row1');
      const col1 = intOrThrow(op.col1, 'col1');
      const row2 = intOrThrow(op.row2, 'row2');
      const col2 = intOrThrow(op.col2, 'col2');
      const { r1, r2, c1, c2 } = clampBounds(work.doc, row1, col1, row2, col2);
      const repeatCols = op.repeatCols === undefined ? 1 : intOrThrow(op.repeatCols, 'repeatCols');
      const repeatRows = op.repeatRows === undefined ? 1 : intOrThrow(op.repeatRows, 'repeatRows');
      const gapCols = op.gapCols === undefined ? 0 : intOrThrow(op.gapCols, 'gapCols');
      const gapRows = op.gapRows === undefined ? 0 : intOrThrow(op.gapRows, 'gapRows');
      if (repeatCols < 1 || repeatCols > 100 || repeatRows < 1 || repeatRows > 100) {
        throw new ChartError('tileRegion: repeatCols and repeatRows must be whole numbers from 1 to 100.');
      }
      if (gapCols < 0 || gapRows < 0) throw new ChartError('tileRegion: gapCols and gapRows cannot be negative.');
      const direction = op.direction ?? 'ltr';
      if (direction !== 'ltr' && direction !== 'rtl') {
        throw new ChartError('tileRegion: direction must be "ltr" or "rtl".');
      }
      const block: number[][] = [];
      for (let r = r1; r <= r2; r++) block.push(work.cells[r - 1]!.slice(c1 - 1, c2));
      const h = block.length;
      const w = block[0]?.length ?? 0;
      const rowStride = h + gapRows;
      const colStride = w + gapCols;
      for (let br = 0; br < repeatRows; br++) {
        const baseRow = r1 + br * rowStride;
        if (baseRow > height) break;
        for (let bc = 0; bc < repeatCols; bc++) {
          const baseCol = direction === 'rtl' ? c1 - bc * colStride : c1 + bc * colStride;
          if (direction === 'ltr' ? baseCol > width : baseCol + w - 1 < 1) break;
          if (br === 0 && bc === 0) continue;
          for (let i = 0; i < h; i++) {
            const nr = baseRow + i;
            if (nr < 1 || nr > height) continue;
            for (let j = 0; j < w; j++) {
              const nc = baseCol + j;
              if (nc < 1 || nc > width) continue;
              work.cells[nr - 1]![nc - 1] = block[i]![j]!;
            }
          }
        }
      }
      return;
    }
    case 'scaleRegion': {
      const row1 = intOrThrow(op.row1, 'row1');
      const col1 = intOrThrow(op.col1, 'col1');
      const row2 = intOrThrow(op.row2, 'row2');
      const col2 = intOrThrow(op.col2, 'col2');
      if (op.factor !== 2 && op.factor !== 0.5) {
        throw new ChartError('scaleRegion: "factor" must be 2 (double) or 0.5 (halve).');
      }
      const { r1, r2, c1, c2 } = clampBounds(work.doc, row1, col1, row2, col2);
      const oldW = c2 - c1 + 1;
      const oldH = r2 - r1 + 1;
      const outW = op.factor === 2 ? oldW * 2 : Math.ceil(oldW / 2);
      const outH = op.factor === 2 ? oldH * 2 : Math.ceil(oldH / 2);
      if (op.toNewLayer === true) {
        if (work.layers.length >= LIMITS.maxLayers) {
          throw new ChartError(`scaleRegion: a chart can have at most ${LIMITS.maxLayers} layers.`);
        }
        const targets = resolveEditTargets(work, op as ChartOp & LayerTarget);
        const source = targets[0]!;
        const block: number[][] = [];
        for (let r = r1; r <= r2; r++) block.push(source.cells[r - 1]!.slice(c1 - 1, c2));
        if (op.factor === 2) {
          // Grow the canvas right/bottom only if the doubled section would extend past the edge;
          // existing layers keep their coordinates (padded with empty cells), preserving the design.
          const newW = Math.max(width, c1 - 1 + outW);
          const newH = Math.max(height, r1 - 1 + outH);
          assertSide(newW, 'width');
          assertSide(newH, 'height');
          if (newW !== width || newH !== height) {
            for (const layer of work.layers) {
              const next = createEmptyCells(newW, newH);
              for (let r = 0; r < height; r++) {
                for (let c = 0; c < width; c++) next[r]![c] = layer.cells[r]![c]!;
              }
              layer.cells = next;
            }
            work.doc.width = newW;
            work.doc.height = newH;
          }
          const cells = createEmptyCells(newW, newH);
          for (let r = 0; r < oldH; r++) {
            for (let c = 0; c < oldW; c++) {
              const v = block[r]![c]!;
              const nr = r1 - 1 + r * 2;
              const nc = c1 - 1 + c * 2;
              cells[nr]![nc] = v;
              cells[nr]![nc + 1] = v;
              cells[nr + 1]![nc] = v;
              cells[nr + 1]![nc + 1] = v;
            }
          }
          const id = generateLayerId(work.layers.map((l) => l.id));
          const layer: ChartLayer = { id, name: uniqueLayerName(work, 'Double selection'), visible: true, locked: false, cells };
          work.layers.push(layer);
          work.activeLayerId = id;
          return;
        }
        // Halving to a new layer stays inside the current canvas; the original layer is not cleared.
        const cells = createEmptyCells(width, height);
        for (let r = 0; r < outH; r++) {
          for (let c = 0; c < outW; c++) {
            cells[r1 - 1 + r]![c1 - 1 + c] = block[r * 2]![c * 2]!;
          }
        }
        const id = generateLayerId(work.layers.map((l) => l.id));
        const layer: ChartLayer = { id, name: uniqueLayerName(work, 'Halve selection'), visible: true, locked: false, cells };
        work.layers.push(layer);
        work.activeLayerId = id;
        return;
      }
      if (op.factor === 0.5) {
        // Halving stays inside the current chart: sample every other stitch to the top-left of the section
        // and clear the leftover cells of the section (so it looks white/empty without removing grid rows/cols).
        const block: number[][] = [];
        for (let r = r1; r <= r2; r++) block.push(work.cells[r - 1]!.slice(c1 - 1, c2));
        for (let r = 0; r < oldH; r++) {
          for (let c = 0; c < oldW; c++) {
            work.cells[r1 - 1 + r]![c1 - 1 + c] =
              r < outH && c < outW ? block[r * 2]![c * 2]! : -1;
          }
        }
        return;
      }
      // Doubling grows the section 2× and shifts every layer's outside content right/below.
      const newW = width - oldW + outW;
      const newH = height - oldH + outH;
      assertSide(newW, 'width');
      assertSide(newH, 'height');
      const dW = outW - oldW;
      const dH = outH - oldH;
      for (const layer of work.layers) {
        const next = createEmptyCells(newW, newH);
        // Copy cells outside the section; content right of / below it shifts to make room.
        for (let r = 1; r <= height; r++) {
          for (let c = 1; c <= width; c++) {
            if (r >= r1 && r <= r2 && c >= c1 && c <= c2) continue;
            const nr = r > r2 ? r + dH : r;
            const nc = c > c2 ? c + dW : c;
            next[nr - 1]![nc - 1] = layer.cells[r - 1]![c - 1]!;
          }
        }
        for (let r = 0; r < oldH; r++) {
          for (let c = 0; c < oldW; c++) {
            const v = layer.cells[r1 - 1 + r]![c1 - 1 + c]!;
            const nr = r1 - 1 + r * 2;
            const nc = c1 - 1 + c * 2;
            next[nr]![nc] = v;
            next[nr]![nc + 1] = v;
            next[nr + 1]![nc] = v;
            next[nr + 1]![nc + 1] = v;
          }
        }
        layer.cells = next;
      }
      work.doc.width = newW;
      work.doc.height = newH;
      return;
    }
    case 'resize': {
      const newW = assertSide(op.width, 'width');
      const newH = assertSide(op.height, 'height');
      // Optional offsets let the content shift inside the new canvas:
      // old cell (r, c) 0-based → new cell (r + offsetRow, c + offsetCol); cells outside are cropped.
      // Adding rows above = height + n with offsetRow: n · removing top rows = height − n with offsetRow: −n.
      const offR = op.offsetRow === undefined ? 0 : intOrThrow(op.offsetRow, 'offsetRow');
      const offC = op.offsetCol === undefined ? 0 : intOrThrow(op.offsetCol, 'offsetCol');
      for (const layer of work.layers) {
        const next = createEmptyCells(newW, newH);
        for (let r = 0; r < height; r++) {
          for (let c = 0; c < width; c++) {
            const nr = r + offR;
            const nc = c + offC;
            if (nr >= 0 && nr < newH && nc >= 0 && nc < newW) next[nr]![nc] = layer.cells[r]![c]!;
          }
        }
        layer.cells = next;
      }
      work.doc.width = newW;
      work.doc.height = newH;
      return;
    }
    case 'swapColors': {
      const a = resolveColorIndex(work.palette, op.a ?? '');
      const b = resolveColorIndex(work.palette, op.b ?? '');
      if (a === b) return;
      for (let r = 0; r < height; r++) {
        for (let c = 0; c < width; c++) {
          const v = work.cells[r]![c]!;
          if (v === a) work.cells[r]![c] = b;
          else if (v === b) work.cells[r]![c] = a;
        }
      }
      return;
    }
    case 'paletteAdd': {
      if (!op.color || typeof op.color !== 'object') throw new ChartError('paletteAdd: "color" must be {name, hex, symbol?}.');
      if (work.palette.length >= LIMITS.maxPalette) {
        throw new ChartError(`Palette is full (${LIMITS.maxPalette} colors max).`);
      }
      const usedIds = new Set(work.palette.map((c) => c.id));
      const usedSymbols = new Set(work.palette.map((c) => c.symbol));
      const name = String(op.color.name ?? '').trim();
      if (!name) throw new ChartError('paletteAdd: color needs a name.');
      const hex = normalizeHex(op.color.hex);
      const id = uniqueId(slugify(op.color.id ?? name), usedIds);
      let symbol: string;
      if (op.color.symbol != null && String(op.color.symbol).trim() !== '') {
        symbol = [...String(op.color.symbol).trim()][0]!;
        if (usedSymbols.has(symbol)) {
          throw new ChartError(`paletteAdd: symbol "${symbol}" is already used. Free symbols: ${[...SYMBOL_POOL].filter((s) => !usedSymbols.has(s)).slice(0, 12).join(' ')}`);
        }
      } else {
        symbol = nextSymbol(usedSymbols);
      }
      const stitch = normalizeStitch(op.color.stitch, 'paletteAdd stitch');
      work.palette.push({ id, name: name.slice(0, 40), hex, symbol, ...(stitch ? { stitch } : {}) });
      return;
    }
    case 'paletteUpdate': {
      const idx = resolveColorIndex(work.palette, op.id ?? '');
      const current = work.palette[idx]!;
      const next = { ...current };
      if (op.name !== undefined) {
        const name = String(op.name).trim();
        if (!name) throw new ChartError('paletteUpdate: name cannot be empty.');
        next.name = name.slice(0, 40);
      }
      if (op.hex !== undefined) next.hex = normalizeHex(op.hex);
      if (op.symbol !== undefined) {
        const symbol = [...String(op.symbol).trim()][0];
        if (!symbol) throw new ChartError('paletteUpdate: symbol cannot be empty.');
        if (work.palette.some((c, i) => i !== idx && c.symbol === symbol)) {
          throw new ChartError(`paletteUpdate: symbol "${symbol}" is already used by another color.`);
        }
        next.symbol = symbol;
      }
      if (Object.prototype.hasOwnProperty.call(op, 'stitch')) {
        if (op.stitch === null) delete next.stitch;
        else {
          const stitch = normalizeStitch(op.stitch, 'paletteUpdate stitch');
          if (stitch) next.stitch = stitch;
          else delete next.stitch;
        }
      }
      work.palette[idx] = next;
      return;
    }
    case 'paletteRemove': {
      if (work.palette.length <= 1) throw new ChartError('paletteRemove: a chart needs at least one color.');
      const idx = resolveColorIndex(work.palette, op.id ?? '');
      work.palette.splice(idx, 1);
      for (const layer of work.layers) {
        for (let r = 0; r < height; r++) {
          for (let c = 0; c < width; c++) {
            const v = layer.cells[r]![c]!;
            if (v === idx) layer.cells[r]![c] = -1;
            else if (v > idx) layer.cells[r]![c] = v - 1;
          }
        }
      }
      return;
    }
    case 'paletteReorder': {
      const from = resolveColorIndex(work.palette, op.id ?? '');
      const to = intOrThrow(op.toIndex, 'toIndex');
      if (to < 0 || to >= work.palette.length) {
        throw new ChartError(`paletteReorder: toIndex must be between 0 and ${work.palette.length - 1}.`);
      }
      if (from === to) return;
      const oldIds = work.palette.map((c) => c.id);
      const [moved] = work.palette.splice(from, 1);
      work.palette.splice(to, 0, moved!);
      // Cell values are palette indices, so remap every layer to follow the moved swatch.
      const idToNew = new Map(work.palette.map((c, i) => [c.id, i]));
      for (const layer of work.layers) {
        for (let r = 0; r < height; r++) {
          for (let c = 0; c < width; c++) {
            const v = layer.cells[r]![c]!;
            if (v >= 0 && v < oldIds.length) {
              const id = oldIds[v]!;
              const mapped = idToNew.get(id);
              if (mapped !== undefined) layer.cells[r]![c] = mapped;
            }
          }
        }
      }
      // Keep the active doc cells in sync until applyOps flattens layers.
      for (let r = 0; r < height; r++) {
        for (let c = 0; c < width; c++) {
          const v = work.cells[r]![c]!;
          if (v >= 0 && v < oldIds.length) {
            const id = oldIds[v]!;
            const mapped = idToNew.get(id);
            if (mapped !== undefined) work.cells[r]![c] = mapped;
          }
        }
      }
      return;
    }
    case 'layerAdd': {
      if (work.layers.length >= LIMITS.maxLayers) {
        throw new ChartError(`layerAdd: a chart can have at most ${LIMITS.maxLayers} layers.`);
      }
      const usedIds = work.layers.map((l) => l.id);
      let id: string;
      if (op.id !== undefined && op.id !== null && String(op.id).trim() !== '') {
        id = String(op.id).trim().slice(0, 60);
        if (usedIds.includes(id)) throw new ChartError(`layerAdd: layer id "${id}" already exists.`);
      } else {
        id = generateLayerId(usedIds);
      }
      const rawName = op.name === undefined || op.name === null ? '' : String(op.name).trim();
      const name = uniqueLayerName(work, rawName || `Layer ${work.layers.length + 1}`);
      const group = op.groupId === undefined || op.groupId === null || op.groupId === '' ? null : groupById(work, op.groupId);
      const layer: ChartLayer = { id, name, visible: true, locked: false, cells: createEmptyCells(width, height) };
      if (group) {
        layer.groupId = group.id;
        const members = work.layers.filter((l) => l.groupId === group.id);
        const topIndex = members.length ? Math.max(...members.map((l) => work.layers.indexOf(l))) : work.layers.length - 1;
        work.layers.splice(topIndex + 1, 0, layer);
      } else {
        work.layers.push(layer);
      }
      work.activeLayerId = id;
      return;
    }
    case 'layerDuplicate': {
      if (work.layers.length >= LIMITS.maxLayers) {
        throw new ChartError(`layerDuplicate: a chart can have at most ${LIMITS.maxLayers} layers.`);
      }
      const source = layerById(work, op.id);
      const id = generateLayerId(work.layers.map((l) => l.id));
      const rawName = op.name === undefined || op.name === null ? '' : String(op.name).trim();
      const name = uniqueLayerName(work, rawName || `${source.name} copy`);
      const copy: ChartLayer = {
        id,
        name,
        visible: true,
        locked: false,
        cells: source.cells.map((row) => row.slice()),
      };
      if (source.groupId) copy.groupId = source.groupId;
      const at = work.layers.indexOf(source);
      work.layers.splice(at + 1, 0, copy);
      work.activeLayerId = id;
      return;
    }
    case 'layerRename': {
      const layer = layerById(work, op.id);
      const name = String(op.name ?? '').trim();
      if (!name) throw new ChartError('layerRename: name cannot be empty.');
      layer.name = name.slice(0, 60);
      return;
    }
    case 'layerUpdate': {
      const layer = layerById(work, op.id);
      if (op.visible !== undefined) {
        if (typeof op.visible !== 'boolean') throw new ChartError('layerUpdate: "visible" must be true or false.');
        layer.visible = op.visible;
      }
      if (op.locked !== undefined) {
        if (typeof op.locked !== 'boolean') throw new ChartError('layerUpdate: "locked" must be true or false.');
        layer.locked = op.locked;
      }
      return;
    }
    case 'layerRemove': {
      const layer = layerById(work, op.id);
      if (work.layers.length <= 1) throw new ChartError('layerRemove: a chart needs at least one layer.');
      const idx = work.layers.indexOf(layer);
      work.layers.splice(idx, 1);
      if (work.activeLayerId === layer.id) {
        work.activeLayerId = work.layers[Math.min(idx, work.layers.length - 1)]!.id;
      }
      pruneEmptyGroups(work);
      return;
    }
    case 'layerReorder': {
      const layer = layerById(work, op.id);
      const toIndex = intOrThrow(op.toIndex, 'toIndex');
      if (toIndex < 0 || toIndex >= work.layers.length) {
        throw new ChartError(`layerReorder: toIndex must be between 0 and ${work.layers.length - 1}.`);
      }
      const fromIndex = work.layers.indexOf(layer);
      work.layers.splice(fromIndex, 1);
      work.layers.splice(toIndex, 0, layer);
      for (const group of work.layerGroups) {
        const indexes = work.layers.map((l, i) => (l.groupId === group.id ? i : -1)).filter((i) => i >= 0);
        if (indexes.length > 0 && indexes[indexes.length - 1]! - indexes[0]! !== indexes.length - 1) {
          throw new ChartError(`layerReorder: cannot split group "${group.name}". Reorder layers within their group or ungroup them first.`);
        }
      }
      return;
    }
    case 'layerActivate': {
      const layer = layerById(work, op.id);
      work.activeLayerId = layer.id;
      return;
    }
    case 'layerGroupCreate': {
      if (work.layerGroups.length >= LIMITS.maxLayerGroups) {
        throw new ChartError(`layerGroupCreate: a chart can have at most ${LIMITS.maxLayerGroups} layer groups.`);
      }
      const targets = op.layerIds === undefined ? [layerById(work, undefined)] : layersByIds(work, op.layerIds);
      const usedIds = work.layerGroups.map((g) => g.id);
      let id: string;
      if (op.id !== undefined && op.id !== null && String(op.id).trim() !== '') {
        id = String(op.id).trim().slice(0, 60);
        if (usedIds.includes(id)) throw new ChartError(`layerGroupCreate: group id "${id}" already exists.`);
      } else {
        id = generateLayerGroupId(usedIds);
      }
      const rawName = op.name === undefined || op.name === null ? '' : String(op.name).trim();
      const name = uniqueGroupName(work, rawName || `Group ${work.layerGroups.length + 1}`);
      work.layerGroups.push({ id, name });
      for (const target of targets) target.groupId = id;
      makeLayersContiguous(work, new Set(targets.map((t) => t.id)));
      pruneEmptyGroups(work);
      return;
    }
    case 'layerGroupRename': {
      const group = groupById(work, op.id);
      const name = String(op.name ?? '').trim();
      if (!name) throw new ChartError('layerGroupRename: name cannot be empty.');
      group.name = name.slice(0, 60);
      return;
    }
    case 'layerGroupRemove': {
      const group = groupById(work, op.id);
      for (const layer of work.layers) {
        if (layer.groupId === group.id) delete layer.groupId;
      }
      work.layerGroups = work.layerGroups.filter((g) => g.id !== group.id);
      return;
    }
    case 'layerGroupAssign': {
      const group = groupById(work, op.id);
      const targets = layersByIds(work, op.layerIds);
      for (const target of targets) target.groupId = group.id;
      const memberIds = new Set(work.layers.filter((l) => l.groupId === group.id).map((l) => l.id));
      makeLayersContiguous(work, memberIds);
      pruneEmptyGroups(work);
      return;
    }
    case 'layerGroupUnassign': {
      const onlyGroup = op.id !== undefined && op.id !== null && op.id !== '' ? groupById(work, op.id).id : null;
      const targets = layersByIds(work, op.layerIds);
      for (const target of targets) {
        if (!target.groupId) continue;
        if (onlyGroup && target.groupId !== onlyGroup) continue;
        delete target.groupId;
      }
      pruneEmptyGroups(work);
      return;
    }
    default: {
      const t = (op as { type: string }).type;
      throw new ChartError(
        `Unknown op type "${t}". Supported ops: set, clear, rect, fill, line, stamp, replaceColor, swapColors, shift, flip, moveRegion, flipRegion, rotateRegion, tileRegion, scaleRegion, resize, paletteAdd, paletteUpdate, paletteRemove, paletteReorder, layerAdd, layerDuplicate, layerRename, layerUpdate, layerRemove, layerReorder, layerActivate, layerGroupCreate, layerGroupRename, layerGroupRemove, layerGroupAssign, layerGroupUnassign.`,
      );
    }
  }
}

/** Bresenham line points (1-based, inclusive). */
export function linePoints(row1: number, col1: number, row2: number, col2: number): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  let r = row1;
  let c = col1;
  const dr = Math.abs(row2 - row1);
  const dc = Math.abs(col2 - col1);
  const sr = row1 < row2 ? 1 : -1;
  const sc = col1 < col2 ? 1 : -1;
  let err = dc - dr;
  for (;;) {
    pts.push([r, c]);
    if (r === row2 && c === col2) break;
    const e2 = 2 * err;
    if (e2 > -dr) {
      err -= dr;
      c += sc;
    }
    if (e2 < dc) {
      err += dc;
      r += sr;
    }
  }
  return pts;
}

/** Apply a batch of ops atomically. Returns a new document (input is not mutated). */
export function applyOps(doc: ChartDoc, ops: ChartOp[]): ChartDoc {
  if (!Array.isArray(ops)) throw new ChartError('"ops" must be an array of operations.');
  if (ops.length > LIMITS.maxOps) {
    throw new ChartError(`Too many operations in one batch (${ops.length}); maximum is ${LIMITS.maxOps}.`);
  }
  const resolved = resolveChartLayers(doc);
  const work: Work = {
    doc: { ...doc, palette: doc.palette, cells: doc.cells },
    palette: doc.palette.map((c) => ({ ...c })),
    layers: resolved.layers,
    layerGroups: resolved.layerGroups,
    activeLayerId: resolved.activeLayerId,
    cells: doc.cells.map((row) => row.slice()),
  };
  ops.forEach((op, i) => applyOne(work, op, i));
  pruneEmptyGroups(work);
  const cells = flattenLayers(work.layers, work.doc.width, work.doc.height);
  const next: ChartDoc = {
    ...work.doc,
    palette: work.palette,
    cells,
    layers: work.layers,
    activeLayerId: work.activeLayerId,
  };
  if (work.layerGroups.length > 0) next.layerGroups = work.layerGroups;
  else delete next.layerGroups;
  return next;
}

/* ------------------------------------------------------------------ */
/* Stats & ASCII                                                       */
/* ------------------------------------------------------------------ */

export interface ColorStat extends PaletteColor {
  count: number;
}

export interface ChartStats {
  totalCells: number;
  filledCells: number;
  emptyCells: number;
  totalStitches: number;
  colorsUsed: number;
  palette: ColorStat[];
}

export function computeStats(doc: ChartDoc): ChartStats {
  const counts = new Array<number>(doc.palette.length).fill(0);
  let filled = 0;
  for (const row of doc.cells) {
    for (const v of row) {
      if (v >= 0 && v < counts.length) {
        counts[v]!++;
        filled++;
      }
    }
  }
  const total = doc.width * doc.height;
  return {
    totalCells: total,
    filledCells: filled,
    emptyCells: total - filled,
    totalStitches: filled,
    colorsUsed: counts.filter((n) => n > 0).length,
    palette: doc.palette.map((color, i) => ({ ...color, count: counts[i]! })),
  };
}

/** Compact, token-friendly text rendering of the chart for LLMs and logs. */
export function chartToAscii(doc: ChartDoc, opts: { numbers?: boolean; legend?: boolean } = {}): string {
  const showNumbers = opts.numbers !== false;
  const showLegend = opts.legend !== false;
  const lines: string[] = [];
  const header = `${doc.title} — ${doc.width}x${doc.height} ${CRAFTS[doc.craft].name.toLowerCase()} (v${doc.version})`;
  lines.push(header);
  if (showLegend) {
    lines.push(
      'Legend: ' +
        doc.palette.map((c, i) => {
          return `${c.symbol}=${c.id} ${c.hex}`;
        }).join(', ') +
        ' | .=empty',
    );
  }
  if (showNumbers) {
    const rw = String(doc.height).length;
    const pad = ' '.repeat(rw + 3);
    if (doc.width <= 100) {
      const tens = Array.from({ length: doc.width }, (_, i) => (Math.floor((i + 1) / 10) % 10 === 0 ? ' ' : String(Math.floor((i + 1) / 10)))).join('');
      const units = Array.from({ length: doc.width }, (_, i) => String((i + 1) % 10)).join('');
      lines.push(pad + tens);
      lines.push(pad + units);
    }
  }
  const rw = String(doc.height).length;
  doc.cells.forEach((row, r) => {
    const cells = row.map((v) => (v >= 0 && v < doc.palette.length ? doc.palette[v]!.symbol : '.')).join('');
    lines.push(`${String(r + 1).padStart(rw, ' ')} | ${cells}`);
  });
  return lines.join('\n');
}
