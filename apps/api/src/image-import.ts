import sharp from 'sharp';
import {
  ChartError,
  analyzeImage,
  cleanIsolatedCells,
  computeCellConfidenceMap,
  convertGenericImage,
  cropRgba,
  describeColor,
  detectBandTiles,
  detectGraphGrid,
  detectRepeatingTile,
  detectShiftedBands,
  gridFromInput,
  looksLikeSvgText,
  normalizeGauge,
  normalizeHex,
  normalizePattern,
  parseSvgGrid,
  reconstructRepeatingPattern,
  sampleBandAwareCellRaster,
  sampleCleanCellRaster,
  suggestSafeBackgroundMode,
  type AnalyzeImageOptions,
  type BandTileSummary,
  type DitherMode,
  type GaugeSpec,
  type GraphGridKind,
  type ImageCrop,
  type ImportAnalysis,
  type PaletteInputColor,
  type PartRegion,
  type PatternBand,
  type PatternSettings,
  type RgbaImage,
} from '@stitchgrid/core';

const MAX_IMAGE_BYTES = 30 * 1024 * 1024;
const MAX_SVG_BYTES = 5 * 1024 * 1024;
const MAX_INPUT_PIXELS = 40_000_000;
// Huge uploads (e.g. phone photos) are downscaled before analysis so a 200×200 grid
// stays fast; chart cells are far coarser than this anyway.
const MAX_ANALYSIS_SIDE = 2400;

/** Decode PNG / JPEG / WebP / GIF / TIFF / SVG bytes into raw RGBA pixels via sharp. */
export async function decodeImage(bytes: Uint8Array): Promise<RgbaImage> {
  if (bytes.length === 0) throw new ChartError('The uploaded image is empty.');
  if (bytes.length > MAX_IMAGE_BYTES) {
    throw new ChartError(`Image is too large (${(bytes.length / 1024 / 1024).toFixed(1)} MB). Maximum size is ${MAX_IMAGE_BYTES / 1024 / 1024} MB.`);
  }
  try {
    // Downscale inside the sharp pipeline before materializing raw RGBA so a large
    // compressed image cannot allocate a full-resolution pixel buffer in the API.
    const { data, info } = await sharp(Buffer.from(bytes), { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'none' })
      .rotate() // honour EXIF orientation from phone cameras
      .resize(MAX_ANALYSIS_SIDE, MAX_ANALYSIS_SIDE, { fit: 'inside', withoutEnlargement: true })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    return { width: info.width, height: info.height, data: new Uint8Array(data) };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new ChartError(`Could not decode image (${detail}). Upload a PNG, JPG, WebP, GIF, TIFF or SVG file.`);
  }
}

function base64ToBytes(input: string): Uint8Array {
  const cleaned = input.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
  const padded = cleaned + '='.repeat((4 - (cleaned.length % 4)) % 4);
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(padded)) throw new ChartError('image is not valid base64 data.');
  return new Uint8Array(Buffer.from(padded, 'base64'));
}

/** Decode a base64 string or `data:image/...;base64,...` URL into bytes. */
export function decodeImageString(value: string): Uint8Array {
  const trimmed = value.trim();
  if (!trimmed) throw new ChartError('image must be a non-empty base64 string or data URL.');
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(trimmed);
  if (m) {
    if (m[2]) return base64ToBytes(m[3]!);
    return new TextEncoder().encode(decodeURIComponent(m[3]!));
  }
  return base64ToBytes(trimmed);
}

function isBlobLike(value: unknown): value is Blob {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Blob).arrayBuffer === 'function' &&
    typeof (value as Blob).size === 'number'
  );
}

function maybeJson(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  if (!text || (text[0] !== '{' && text[0] !== '[')) return value;
  try {
    return JSON.parse(text);
  } catch {
    return value;
  }
}

function asNumber(value: unknown): number | undefined {
  const v = maybeJson(value);
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return undefined;
}

function asInt(value: unknown): number | undefined {
  const n = asNumber(value);
  if (n === undefined || !Number.isInteger(n)) return undefined;
  return n;
}

function asBool(value: unknown, fallback: boolean): boolean {
  const v = value;
  if (v === undefined || v === null || v === '') return fallback;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') {
    if (/^(1|true|yes|on)$/i.test(v)) return true;
    if (/^(0|false|no|off)$/i.test(v)) return false;
  }
  return fallback;
}

function parsePalette(value: unknown): PaletteInputColor[] | undefined {
  const raw = maybeJson(value);
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (!Array.isArray(raw)) throw new ChartError('palette must be an array of { name?, hex } objects or hex strings.');
  if (raw.length === 0) return undefined;
  return raw.map((entry, i) => {
    if (typeof entry === 'string') {
      const hex = normalizeHex(entry);
      return { name: describeColor(hex), hex };
    }
    if (entry && typeof entry === 'object') {
      const obj = entry as Record<string, unknown>;
      const hex = String(obj.hex ?? '');
      if (!hex) throw new ChartError(`palette[${i}] needs a "hex" color.`);
      return {
        id: typeof obj.id === 'string' ? obj.id : undefined,
        name: typeof obj.name === 'string' && obj.name.trim() ? obj.name : describeColor(hex),
        hex,
        symbol: typeof obj.symbol === 'string' && obj.symbol.trim() ? obj.symbol : undefined,
        ...(obj.stitch && typeof obj.stitch === 'object' ? { stitch: obj.stitch as PaletteInputColor['stitch'] } : {}),
      };
    }
    throw new ChartError(`palette[${i}] must be a hex string or { name?, hex } object.`);
  });
}

function parseCrop(value: unknown): Partial<ImageCrop> | undefined {
  const raw = maybeJson(value);
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new ChartError('crop must be { x, y, width, height } in pixels.');
  const obj = raw as Record<string, unknown>;
  const crop: Partial<ImageCrop> = {};
  const x = asNumber(obj.x);
  const y = asNumber(obj.y);
  const width = asNumber(obj.width);
  const height = asNumber(obj.height);
  if (x !== undefined) crop.x = x;
  if (y !== undefined) crop.y = y;
  if (width !== undefined) crop.width = width;
  if (height !== undefined) crop.height = height;
  return Object.keys(crop).length > 0 ? crop : undefined;
}

function parseMapping(value: unknown): Record<string, string | null> | undefined {
  const raw = maybeJson(value);
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new ChartError('mapping must be an object like {"D":"#4a3728"} or {"x":"blue"}.');
  const out: Record<string, string | null> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v === null || v === undefined) out[k] = null;
    else if (typeof v === 'string') out[k] = v;
    else throw new ChartError(`mapping["${k}"] must be a color reference string or null.`);
  }
  return out;
}

export type ImportMode = 'auto' | 'grid' | 'generic';

export interface ImportWarning {
  code:
    | 'shifted_band'
    | 'half_cell_offset'
    | 'low_confidence_cells'
    | 'tile_reconstructed'
    | 'tile_detected'
    | 'off_grid_band'
    | 'specks_cleaned';
  severity: 'info' | 'warning';
  startRow?: number;
  endRow?: number;
  message: string;
  suggestedFlags?: string[];
  actionTaken?: string;
}

export interface ImportDiagnostics {
  mode: ImportMode;
  matchedKind: GraphGridKind | 'svg' | 'generic';
  confidence?: number;
  cropApplied?: ImageCrop;
  bands?: PatternBand[];
  shiftedBandCount?: number;
  tile?: {
    periodX: number;
    periodY: number;
    startRow: number;
    endRow: number;
    confidence: number;
    applied: boolean;
    changedCells: number;
  } | null;
  bandTiles?: BandTileSummary[];
  cleanedCells?: number;
  lowConfidenceCount?: number;
  warnings?: ImportWarning[];
}

export interface ParsedImportPayload {
  imageBytes?: Uint8Array;
  analyze: AnalyzeImageOptions;
  mode: ImportMode;
  dither: DitherMode;
  bandAware: boolean;
  snapToTile: boolean;
  cleanSpecks: boolean;
  excludeGridLines?: boolean;
  explicitBackground: boolean;
  title?: string;
  craft?: string;
  note?: string;
  cells?: number[][];
  rows?: string[];
  mapping?: Record<string, string | null>;
  palette?: PaletteInputColor[];
  width?: number;
  height?: number;
  gauge?: GaugeSpec | null;
  pattern?: PatternSettings | null;
  includePreview: boolean;
  proposeParts: boolean;
}

/**
 * Normalize the many shapes an import request can take: JSON bodies, multipart/form-data
 * (where every field arrives as a string or File) and base64 / data-URL images.
 */
export function parseImportPayload(rawBody: unknown): ParsedImportPayload {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>;
  const get = (key: string): unknown => body[key];

  // Image bytes: multipart file field (File / Blob) or JSON base64 / data URL.
  let imageBytes: Uint8Array | undefined;
  const fileField = get('file') ?? get('imageFile');
  const imageField = get('image') ?? get('imageBase64') ?? get('image_base64');
  if (isBlobLike(fileField)) {
    if (fileField.size === 0) throw new ChartError('The uploaded file is empty.');
    if (fileField.size > MAX_IMAGE_BYTES) throw new ChartError('Image is too large. Maximum size is 30 MB.');
  }
  if (isBlobLike(imageField) && !fileField) {
    // Handled in the async route via decodeImportImage(); mark here only for size checks.
  }

  // Nested grid object + flat fields (width/height are aliases for cols/rows in image grids).
  const nestedGridRaw = maybeJson(body.grid);
  const nestedGrid =
    nestedGridRaw && typeof nestedGridRaw === 'object' && !Array.isArray(nestedGridRaw)
      ? (nestedGridRaw as Record<string, unknown>)
      : {};
  const baseGrid = gridFromInput({
    offsetX: asNumber(nestedGrid.offsetX ?? get('offsetX') ?? get('offset_x')),
    offsetY: asNumber(nestedGrid.offsetY ?? get('offsetY') ?? get('offset_y')),
    cellWidth: asNumber(nestedGrid.cellWidth ?? get('cellWidth') ?? get('cell_width')),
    cellHeight: asNumber(nestedGrid.cellHeight ?? get('cellHeight') ?? get('cell_height')),
    cols: asInt(nestedGrid.cols ?? get('cols') ?? get('columns')),
    rows: asInt(nestedGrid.rows ?? get('rows')),
  });
  // Top-level width/height act as cols/rows aliases for image grids.
  const topWidth = asInt(get('width'));
  const topHeight = asInt(get('height'));
  let gridInput = baseGrid;
  if (topWidth !== undefined || topHeight !== undefined) {
    gridInput = { ...(gridInput ?? {}) };
    if (gridInput.cols === undefined && topWidth !== undefined) gridInput.cols = topWidth;
    if (gridInput.rows === undefined && topHeight !== undefined) gridInput.rows = topHeight;
  }

  let background: AnalyzeImageOptions['background'] = 'auto';
  let explicitBackground = false;
  const bgRaw = get('background');
  if (bgRaw !== undefined && bgRaw !== null && bgRaw !== '') {
    explicitBackground = true;
    const text = String(bgRaw).trim();
    if (text === 'auto' || text === 'none') background = text;
    else background = normalizeHex(text);
  } else if (get('removeBackground') !== undefined || get('remove_background') !== undefined) {
    explicitBackground = true;
    background = asBool(get('removeBackground') ?? get('remove_background'), true) ? 'auto' : 'none';
  }

  const modeRaw = get('mode');
  let mode: ImportMode = 'auto';
  if (modeRaw !== undefined && modeRaw !== null && modeRaw !== '') {
    const text = String(modeRaw).trim().toLowerCase();
    if (text === 'auto' || text === 'grid' || text === 'generic') mode = text;
    else if (text === 'photo') mode = 'generic';
    else throw new ChartError('mode must be "auto", "grid", or "generic".');
  }

  const ditherRaw = get('dither');
  let dither: DitherMode = 'none';
  if (ditherRaw !== undefined && ditherRaw !== null && ditherRaw !== '') {
    const text = String(ditherRaw).trim().toLowerCase();
    if (text === 'none' || text === 'floyd-steinberg' || text === 'atkinson' || text === 'sierra' || text === 'bayer') dither = text;
    else throw new ChartError('dither must be "none", "floyd-steinberg", "atkinson", "sierra", or "bayer".');
  }

  const bandAware = asBool(get('bandAware') ?? get('band_aware'), true);
  const snapToTile = asBool(get('snapToTile') ?? get('snap_to_tile'), false);
  const cleanSpecks = asBool(get('cleanSpecks') ?? get('clean_specks'), false);
  const excludeGridLinesRaw = get('excludeGridLines') ?? get('exclude_grid_lines');
  const excludeGridLines =
    excludeGridLinesRaw === undefined || excludeGridLinesRaw === null || excludeGridLinesRaw === ''
      ? undefined
      : asBool(excludeGridLinesRaw, true);

  const sampleRaw = get('sample') ?? get('sampling');
  let sample: AnalyzeImageOptions['sample'] = 'majority';
  if (sampleRaw !== undefined && sampleRaw !== null && sampleRaw !== '') {
    const text = String(sampleRaw).trim().toLowerCase();
    if (text === 'majority' || text === 'area') sample = 'majority';
    else if (text === 'center' || text === 'centre' || text === 'nearest' || text === 'nearest-center') sample = 'center';
    else throw new ChartError('sample must be "majority" (area) or "center" (nearest pixel at the cell center).');
  }

  const palette = parsePalette(get('palette'));
  const crop = parseCrop(get('crop'));
  const mapping = parseMapping(get('mapping'));
  const maxColors = asInt(get('maxColors') ?? get('max_colors')) ?? 12;
  const clarityRaw = asNumber(get('clarity') ?? get('image_clarity'));
  const clarity = clarityRaw === undefined ? 0 : Math.max(0, Math.min(100, clarityRaw));
  const backgroundTolerance = asNumber(get('backgroundTolerance') ?? get('background_tolerance')) ?? 36;
  const alphaThreshold = asNumber(get('alphaThreshold') ?? get('alpha_threshold')) ?? 16;
  const includePreview = asBool(get('includePreview') ?? get('include_preview') ?? get('preview'), false);
  const proposeParts = asBool(get('proposeParts') ?? get('propose_parts') ?? get('parts'), false);
  const gaugeRaw = get('gauge') ?? get('swatch');
  const gauge = gaugeRaw === undefined ? undefined : normalizeGauge(maybeJson(gaugeRaw));
  const patternRaw = get('pattern');
  const pattern = patternRaw === undefined ? undefined : normalizePattern(maybeJson(patternRaw));

  const analyze: AnalyzeImageOptions = {
    grid: gridInput,
    sample,
    maxColors,
    clarity,
    palette,
    background,
    backgroundTolerance,
    alphaThreshold,
    crop,
  };

  // Grid import payloads.
  let cellsRaw = maybeJson(get('cells'));
  let cells: number[][] | undefined;
  if (cellsRaw !== undefined && cellsRaw !== null && cellsRaw !== '') {
    if (!Array.isArray(cellsRaw) || cellsRaw.some((row) => !Array.isArray(row))) {
      throw new ChartError('cells must be a rows x cols matrix of palette indices (-1 = empty).');
    }
    cells = cellsRaw as number[][];
  }
  const rowsRaw = maybeJson(get('rows') ?? get('symbolRows') ?? get('symbol_rows') ?? get('symbolGrid') ?? get('gridRows'));
  // `rows` is also a grid dimension for images; only treat it as symbol rows when it is an array (or JSON array string).
  let rows: string[] | undefined;
  if (Array.isArray(rowsRaw) && rowsRaw.every((r) => typeof r === 'string')) rows = rowsRaw as string[];
  else if (Array.isArray(rowsRaw)) {
    throw new ChartError('rows must be an array of equal-length strings, one per grid row, e.g. ["RR..", "RR.."].');
  }

  const titleRaw = get('title');
  const craftRaw = get('craft');
  const noteRaw = get('note');
  return {
    imageBytes,
    pattern,
    analyze,
    mode,
    dither,
    bandAware,
    snapToTile,
    cleanSpecks,
    excludeGridLines,
    explicitBackground,
    title: typeof titleRaw === 'string' ? titleRaw : undefined,
    craft: typeof craftRaw === 'string' ? craftRaw : undefined,
    note: typeof noteRaw === 'string' ? noteRaw : undefined,
    cells,
    rows,
    mapping,
    palette,
    width: topWidth,
    height: topHeight,
    gauge,
    includePreview,
    proposeParts,
  };
}

/** Resolve image bytes from a File/Blob field or base64-string body field. */
export async function extractImageBytes(rawBody: unknown): Promise<Uint8Array | undefined> {
  const body = (rawBody && typeof rawBody === 'object' ? rawBody : {}) as Record<string, unknown>;
  const fileField = body.file ?? body.imageFile;
  if (isBlobLike(fileField)) {
    if (fileField.size > MAX_IMAGE_BYTES) throw new ChartError('Image is too large. Maximum size is 30 MB.');
    const bytes = new Uint8Array(await fileField.arrayBuffer());
    if (bytes.length > MAX_IMAGE_BYTES) throw new ChartError('Image is too large. Maximum size is 30 MB.');
    return bytes;
  }
  const imageField = body.image ?? body.imageBase64 ?? body.image_base64;
  if (isBlobLike(imageField)) {
    if (imageField.size > MAX_IMAGE_BYTES) throw new ChartError('Image is too large. Maximum size is 30 MB.');
    const bytes = new Uint8Array(await imageField.arrayBuffer());
    if (bytes.length > MAX_IMAGE_BYTES) throw new ChartError('Image is too large. Maximum size is 30 MB.');
    return bytes;
  }
  if (typeof imageField === 'string' && imageField.trim() !== '') {
    if (imageField.length > Math.ceil(MAX_IMAGE_BYTES * 1.5)) {
      throw new ChartError('Image is too large. Maximum size is 30 MB.');
    }
    const bytes = decodeImageString(imageField);
    if (bytes.length > MAX_IMAGE_BYTES) throw new ChartError('Image is too large. Maximum size is 30 MB.');
    return bytes;
  }
  return undefined;
}

function recomputeAnalysisStats(analysis: ImportAnalysis, nextCells: number[][]): ImportAnalysis {
  const colorCounts = new Array<number>(analysis.palette.length).fill(0);
  let filledCells = 0;
  for (const row of nextCells) {
    for (const v of row) {
      if (v >= 0 && v < colorCounts.length) {
        colorCounts[v]! += 1;
        filledCells += 1;
      }
    }
  }
  const totalCells = analysis.width * analysis.height;
  const symbolRows = nextCells.map((row) => row.map((v) => (v >= 0 && analysis.palette[v] ? analysis.palette[v]!.symbol : '.')).join(''));
  return {
    ...analysis,
    cells: nextCells,
    symbolRows,
    stats: {
      totalCells,
      filledCells,
      emptyCells: totalCells - filledCells,
      colorsUsed: colorCounts.filter((n) => n > 0).length,
      colorCounts,
    },
  };
}

/**
 * Shared route implementation behind `POST /api/import/image` and `POST /api/charts/import`:
 * parses the request, decodes the image (if any) and runs the core analysis pipeline.
 */
export async function analyzeImportRequest(rawBody: unknown): Promise<{
  parsed: ParsedImportPayload;
  bytes?: Uint8Array;
  analysis?: ImportAnalysis;
  image?: RgbaImage;
  diagnostics?: ImportDiagnostics;
}> {
  const parsed = parseImportPayload(rawBody);
  const bytes = await extractImageBytes(rawBody);
  if (!bytes) return { parsed };
  if (bytes.length > MAX_IMAGE_BYTES) {
    throw new ChartError('Image is too large. Maximum size is 30 MB.');
  }

  // Stitch Fiddle-style SVG exports carry an exact `<g id="Grid">` cell layer; parse it
  // directly instead of rasterizing so margins, rulers and grid lines never interfere.
  const head = new TextDecoder().decode(bytes.subarray(0, 8192));
  if (looksLikeSvgText(head)) {
    if (bytes.length > MAX_SVG_BYTES) {
      throw new ChartError('SVG is too large. Maximum size is 5 MB.');
    }
    const text = new TextDecoder().decode(bytes);
    const targetPalette = parsed.analyze.palette?.map((c) => ({
      id: c.id,
      name: c.name,
      hex: c.hex,
      symbol: c.symbol,
    }));
    const analysis = parseSvgGrid(text, {
      maxColors: parsed.analyze.maxColors,
      palette: targetPalette,
    });
    return { parsed, bytes, analysis, diagnostics: { mode: 'grid', matchedKind: 'svg', confidence: 1 } };
  }

  const image = await decodeImage(bytes);

  // Generic photo / illustration mode with perceptual Lab quantization and optional dithering.
  if (parsed.mode === 'generic') {
    const analysis = convertGenericImage(image, {
      targetWidth: parsed.width ?? parsed.analyze.grid?.cols,
      targetHeight: parsed.height ?? parsed.analyze.grid?.rows,
      maxColors: parsed.analyze.maxColors,
      clarity: parsed.analyze.clarity,
      palette: parsed.analyze.palette,
      background: parsed.analyze.background,
      backgroundTolerance: parsed.analyze.backgroundTolerance,
      alphaThreshold: parsed.analyze.alphaThreshold,
      dither: parsed.dither,
      crop: parsed.analyze.crop,
    });
    return {
      parsed,
      bytes,
      analysis,
      image,
      diagnostics: { mode: 'generic', matchedKind: 'generic' },
    };
  }

  const hasExplicitGrid = Boolean(parsed.analyze.grid && Object.keys(parsed.analyze.grid).length > 0);
  let analysis: ImportAnalysis;
  let diagnostics: ImportDiagnostics;

  let confMap: number[][] | null = null;

  if (!hasExplicitGrid) {
    const sourceRegion = parsed.analyze.crop ? cropRgba(image, parsed.analyze.crop) : image;
    const match = detectGraphGrid(sourceRegion);
    if (match && match.isGraphGrid) {
      const effectiveCrop: ImageCrop = parsed.analyze.crop
        ? {
            x: Math.round(parsed.analyze.crop.x ?? 0) + match.crop.x,
            y: Math.round(parsed.analyze.crop.y ?? 0) + match.crop.y,
            width: match.crop.width,
            height: match.crop.height,
          }
        : match.crop;
      const cropped = cropRgba(image, effectiveCrop);

      let bg = parsed.analyze.background;
      if (!parsed.explicitBackground && match.kind === 'pixel-grid') {
        const hint = suggestSafeBackgroundMode(sourceRegion);
        bg = hint.mode === 'keep' ? 'none' : hint.mode === 'custom' ? hint.color : 'auto';
      }

      const useCleanSampling = parsed.excludeGridLines !== false;
      const bands = parsed.bandAware ? detectShiftedBands(cropped, match.grid) : [];
      const shiftedBandCount = bands.filter((b) => b.isShifted).length;

      if (useCleanSampling) {
        const cellRaster =
          parsed.bandAware && shiftedBandCount > 0
            ? sampleBandAwareCellRaster(cropped, match.grid, bands)
            : sampleCleanCellRaster(cropped, match.grid);
        const raw = analyzeImage(cellRaster, {
          ...parsed.analyze,
          crop: undefined,
          grid: { offsetX: 0, offsetY: 0, cellWidth: 1, cellHeight: 1, cols: cellRaster.width, rows: cellRaster.height },
          sample: 'center',
          background: bg,
        });
        analysis = { ...raw, grid: match.grid };
      } else {
        analysis = analyzeImage(cropped, {
          ...parsed.analyze,
          crop: undefined,
          grid: match.grid,
          background: bg,
        });
      }

      confMap = computeCellConfidenceMap(cropped, match.grid);
      let lowConfidenceCount = 0;
      for (const row of confMap) {
        for (const v of row) {
          if (v < 0.78) lowConfidenceCount += 1;
        }
      }

      diagnostics = {
        mode: parsed.mode,
        matchedKind: match.kind,
        confidence: match.confidence,
        cropApplied: effectiveCrop,
        bands,
        shiftedBandCount,
        lowConfidenceCount,
      };
    } else {
      analysis = analyzeImage(image, parsed.analyze);
      diagnostics = { mode: parsed.mode, matchedKind: 'none' };
    }
  } else {
    analysis = analyzeImage(image, parsed.analyze);
    diagnostics = { mode: parsed.mode, matchedKind: 'none' };
  }

  // Optional pattern reconstruction passes (per-band tile consensus + isolated speck cleanup).
  if (parsed.snapToTile) {
    const recon = reconstructRepeatingPattern(analysis.cells, { bands: diagnostics.bands });
    if (recon.applied) {
      analysis = recomputeAnalysisStats(analysis, recon.cells);
    }
    diagnostics.tile = {
      periodX: recon.periodX,
      periodY: recon.periodY,
      startRow: recon.startRow,
      endRow: recon.endRow,
      confidence: recon.confidence,
      applied: recon.applied,
      changedCells: recon.changedCells,
    };
    if (recon.bandTiles && recon.bandTiles.length > 0) {
      diagnostics.bandTiles = recon.bandTiles;
    }
  } else {
    const detectedBands = detectBandTiles(analysis.cells, { bands: diagnostics.bands });
    if (detectedBands.length > 0) {
      const primary = detectedBands.reduce((best, b) =>
        b.endRow - b.startRow > best.endRow - best.startRow ? b : best,
      );
      diagnostics.tile = {
        periodX: primary.periodX,
        periodY: primary.periodY,
        startRow: primary.startRow,
        endRow: primary.endRow,
        confidence: primary.confidence,
        applied: false,
        changedCells: 0,
      };
      diagnostics.bandTiles = detectedBands.map((b) => ({
        periodX: b.periodX,
        periodY: b.periodY,
        startRow: b.startRow,
        endRow: b.endRow,
        confidence: b.confidence,
        applied: false,
        changedCells: 0,
      }));
    } else {
      const detectedTile = detectRepeatingTile(analysis.cells);
      if (detectedTile) {
        diagnostics.tile = {
          periodX: detectedTile.periodX,
          periodY: detectedTile.periodY,
          startRow: detectedTile.startRow,
          endRow: detectedTile.endRow,
          confidence: detectedTile.confidence,
          applied: false,
          changedCells: 0,
        };
      }
    }
  }

  if (parsed.cleanSpecks) {
    const cleaned = cleanIsolatedCells(analysis.cells);
    if (cleaned.cleaned > 0) {
      analysis = recomputeAnalysisStats(analysis, cleaned.cells);
    }
    diagnostics.cleanedCells = cleaned.cleaned;
  }

  diagnostics.warnings = buildImportWarnings(diagnostics, confMap, parsed);

  return { parsed, bytes, analysis, image, diagnostics };
}

function rowRangeLabel(startRow: number, endRow: number): string {
  const last = Math.max(startRow, endRow - 1);
  return startRow === last ? `row ${startRow}` : `rows ${startRow}–${last}`;
}

export function buildImportWarnings(
  diagnostics: ImportDiagnostics,
  confMap: number[][] | null,
  parsed: Pick<ParsedImportPayload, 'bandAware' | 'snapToTile' | 'cleanSpecks' | 'proposeParts'>,
): ImportWarning[] {
  const warnings: ImportWarning[] = [];

  for (const band of diagnostics.bands ?? []) {
    if (!band.isShifted) continue;
    const isHalfCell =
      Math.abs(band.shiftX) >= band.cellWidth * 0.35 || Math.abs(band.shiftY) >= band.cellHeight * 0.35;
    const range = rowRangeLabel(band.startRow, band.endRow);
    const flags: string[] = [];
    if (!parsed.bandAware) flags.push('bandAware=true');
    if (!parsed.proposeParts && band.endRow - band.startRow >= 5) flags.push('proposeParts=true');
    warnings.push({
      code: isHalfCell ? 'half_cell_offset' : 'shifted_band',
      severity: isHalfCell ? 'warning' : 'info',
      startRow: band.startRow,
      endRow: band.endRow,
      message: isHalfCell
        ? `${range}: half-cell offset detected (shiftX=${band.shiftX}px, shiftY=${band.shiftY}px), ${parsed.bandAware ? 'snapped' : 'not snapped'}`
        : `${range}: shifted grid band (shiftX=${band.shiftX}px, shiftY=${band.shiftY}px), ${parsed.bandAware ? 'snapped' : 'not snapped'}`,
      ...(flags.length > 0 ? { suggestedFlags: flags } : {}),
      ...(parsed.bandAware ? { actionTaken: 'bandAware_snapped' } : {}),
    });
  }

  const bandTiles = diagnostics.bandTiles ?? (diagnostics.tile && diagnostics.tile.periodX > 0 ? [diagnostics.tile] : []);
  const coveredRows = new Set<number>();
  for (const t of bandTiles) {
    for (let r = t.startRow; r < t.endRow; r++) coveredRows.add(r);
    const range = rowRangeLabel(t.startRow, t.endRow);
    if (t.applied) {
      warnings.push({
        code: 'tile_reconstructed',
        severity: 'info',
        startRow: t.startRow,
        endRow: t.endRow,
        message: `${range}: repeating ${t.periodX}×${t.periodY} tile regularized (${t.changedCells} cells updated, confidence ${t.confidence})`,
        actionTaken: 'snapToTile',
      });
    } else {
      warnings.push({
        code: 'tile_detected',
        severity: 'info',
        startRow: t.startRow,
        endRow: t.endRow,
        message: `${range}: repeating ${t.periodX}×${t.periodY} motif detected (confidence ${t.confidence})`,
        suggestedFlags: ['snapToTile=true'],
      });
    }
  }

  if (confMap && confMap.length > 0) {
    const noisyRows = confMap.map((row) => {
      let low = 0;
      for (const v of row) if (v < 0.78) low += 1;
      return { low, noisy: row.length > 0 && low / row.length >= 0.25 };
    });
    let rStart = -1;
    let lowSum = 0;
    const flushCluster = (rEnd: number) => {
      if (rStart < 0) return;
      let uncoveredCount = 0;
      for (let r = rStart; r < rEnd; r++) {
        if (!coveredRows.has(r)) uncoveredCount += 1;
      }
      const range = rowRangeLabel(rStart, rEnd);
      const flags: string[] = [];
      if (!parsed.snapToTile) flags.push('snapToTile=true');
      if (!parsed.proposeParts && rEnd - rStart >= 5) flags.push('proposeParts=true');
      if (!parsed.cleanSpecks) flags.push('cleanSpecks=true');
      const unregularized = parsed.snapToTile && uncoveredCount > 0;
      warnings.push({
        code: unregularized ? 'off_grid_band' : 'low_confidence_cells',
        severity: 'warning',
        startRow: rStart,
        endRow: rEnd,
        message: unregularized
          ? `${range}: ${lowSum} low-confidence cells not matched by a repeating tile (possible pitch change or anti-aliased stripe)`
          : `${range}: ${lowSum} low-confidence cells (off-grid transitions or anti-aliased pixels)`,
        ...(flags.length > 0 ? { suggestedFlags: flags } : {}),
      });
      rStart = -1;
      lowSum = 0;
    };
    for (let r = 0; r <= noisyRows.length; r++) {
      const info = r < noisyRows.length ? noisyRows[r]! : null;
      if (info && info.noisy) {
        if (rStart < 0) rStart = r;
        lowSum += info.low;
      } else {
        flushCluster(r);
      }
    }
  }

  if ((diagnostics.cleanedCells ?? 0) > 0) {
    warnings.push({
      code: 'specks_cleaned',
      severity: 'info',
      message: `Removed ${diagnostics.cleanedCells} isolated 1-cell speck(s)`,
      actionTaken: 'cleanSpecks',
    });
  }

  return warnings;
}

/**
 * Analyze one proposed part region using the same clean-sampling, band-aware,
 * tile-reconstruction, and diagnostics pipeline as the top-level image importer.
 */
export function analyzePartRegion(
  baseImage: RgbaImage,
  region: PartRegion,
  parsed: ParsedImportPayload,
  autoBg: AnalyzeImageOptions['background'],
): { analysis: ImportAnalysis; diagnostics: ImportDiagnostics } {
  const cropped = cropRgba(baseImage, region.crop);
  const useCleanSampling = parsed.excludeGridLines !== false;
  const bands = parsed.bandAware ? detectShiftedBands(cropped, region.grid) : [];
  const shiftedBandCount = bands.filter((b) => b.isShifted).length;

  let analysis: ImportAnalysis;
  if (useCleanSampling) {
    const cellRaster =
      parsed.bandAware && shiftedBandCount > 0
        ? sampleBandAwareCellRaster(cropped, region.grid, bands)
        : sampleCleanCellRaster(cropped, region.grid);
    const raw = analyzeImage(cellRaster, {
      ...parsed.analyze,
      crop: undefined,
      grid: { offsetX: 0, offsetY: 0, cellWidth: 1, cellHeight: 1, cols: cellRaster.width, rows: cellRaster.height },
      sample: 'center',
      background: autoBg,
    });
    analysis = { ...raw, grid: region.grid };
  } else {
    analysis = analyzeImage(baseImage, {
      ...parsed.analyze,
      crop: region.crop,
      grid: region.grid,
      background: autoBg,
    });
  }

  const confMap = computeCellConfidenceMap(cropped, region.grid);
  let lowConfidenceCount = 0;
  for (const row of confMap) {
    for (const v of row) if (v < 0.78) lowConfidenceCount += 1;
  }

  const diagnostics: ImportDiagnostics = {
    mode: parsed.mode,
    matchedKind: 'lined-grid',
    confidence: region.confidence,
    cropApplied: region.crop,
    bands,
    shiftedBandCount,
    lowConfidenceCount,
  };

  if (parsed.snapToTile) {
    const recon = reconstructRepeatingPattern(analysis.cells, { bands });
    if (recon.applied) {
      analysis = recomputeAnalysisStats(analysis, recon.cells);
    }
    diagnostics.tile = {
      periodX: recon.periodX,
      periodY: recon.periodY,
      startRow: recon.startRow,
      endRow: recon.endRow,
      confidence: recon.confidence,
      applied: recon.applied,
      changedCells: recon.changedCells,
    };
    if (recon.bandTiles && recon.bandTiles.length > 0) {
      diagnostics.bandTiles = recon.bandTiles;
    }
  } else {
    const detectedBands = detectBandTiles(analysis.cells, { bands });
    if (detectedBands.length > 0) {
      const primary = detectedBands.reduce((best, b) =>
        b.endRow - b.startRow > best.endRow - best.startRow ? b : best,
      );
      diagnostics.tile = {
        periodX: primary.periodX,
        periodY: primary.periodY,
        startRow: primary.startRow,
        endRow: primary.endRow,
        confidence: primary.confidence,
        applied: false,
        changedCells: 0,
      };
      diagnostics.bandTiles = detectedBands.map((b) => ({
        periodX: b.periodX,
        periodY: b.periodY,
        startRow: b.startRow,
        endRow: b.endRow,
        confidence: b.confidence,
        applied: false,
        changedCells: 0,
      }));
    }
  }

  if (parsed.cleanSpecks) {
    const cleaned = cleanIsolatedCells(analysis.cells);
    if (cleaned.cleaned > 0) {
      analysis = recomputeAnalysisStats(analysis, cleaned.cells);
    }
    diagnostics.cleanedCells = cleaned.cleaned;
  }

  diagnostics.warnings = buildImportWarnings(diagnostics, confMap, parsed);
  return { analysis, diagnostics };
}

/** Small helper so API docs / tests can describe which fields are accepted. */
export const IMPORT_FIELDS_DOC = [
  'Image sources: multipart `file` (PNG/JPG/WebP/GIF/TIFF or Stitch Fiddle SVG with a `<g id="Grid">` cell layer) or JSON `image` (base64 string or data URL). SVG grids are parsed directly for exact cells and colors.',
  'Import mode: `mode: "auto"` (default — detects graph-grid / pixel-grid patterns automatically), `"grid"`, or `"generic"` (photos/illustrations with perceptual CIE Lab quantization).',
  'Grid controls: `offsetX`, `offsetY`, `cellWidth`, `cellHeight`, `cols`/`width`, `rows`/`height` (pixels unless noted; also accepted nested under `grid`). Omit them to auto-detect. In `generic` mode, `width`/`height` set the target chart dimensions.',
  'Pattern reconstruction: `excludeGridLines` (default true for matched graph grids), `bandAware` (default true, snaps shifted bands/cuffs), `snapToTile` (default false, reconstructs repeating motif via consensus vote), `cleanSpecks` (default false, removes 1-cell specks).',
  'Sampling & dithering: `sample: "majority"` (area, default) or `"center"` (nearest pixel at the cell centre); `dither: "none"` (default), `"floyd-steinberg"`, `"atkinson"`, `"sierra"`, or `"bayer"` in `generic` mode.',
  'Colors: `maxColors` (default 12), `clarity` (0–100, default 0 — merges subtle gradients and near-identical shades so noisy cells do not split into extra colors), or `palette: [{name, hex}]` to quantize into a fixed palette.',
  'Background: `background: "auto"` (default, border color → empty), `"none"`, or a hex color like `"#ffffff"`; `backgroundTolerance` (0–442, default 36). Transparent pixels are always empty.',
  'Region crop: `crop: {x, y, width, height}` in source pixels.',
  'Swatch / gauge: `gauge: { swatchWidthCm, swatchHeightCm, stitches, rows, yarn? }` (e.g. `{ "swatchWidthCm": 10, "swatchHeightCm": 10, "stitches": 21, "rows": 30 }` for a 10×10 cm swatch) converts the grid into finished cm sizes.',
  'Preview: `includePreview: true` on `/api/import/image` adds `previewPng` (a data URL) to the JSON response.',
  'Multi-part proposal: `proposeParts: true` on `/api/import/image` adds `parts: [{ id, label, crop, grid, width, height, palette, cells, symbolRows, background, stats, confidence }]` — horizontal bands with different cell pitches suggested as separate charts (e.g. cap body + cuff). Review/adjust before saving with POST /api/projects.',
] as const;
