import sharp from 'sharp';
import {
  ChartError,
  analyzeImage,
  describeColor,
  gridFromInput,
  looksLikeSvgText,
  normalizeGauge,
  normalizeHex,
  normalizePattern,
  parseSvgGrid,
  resizeRgba,
  type AnalyzeImageOptions,
  type GaugeSpec,
  type ImageCrop,
  type ImportAnalysis,
  type PaletteInputColor,
  type PatternSettings,
  type RgbaImage,
} from '@stitchgrid/core';

const MAX_IMAGE_BYTES = 30 * 1024 * 1024;
const MAX_INPUT_PIXELS = 60_000_000;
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
    const { data, info } = await sharp(Buffer.from(bytes), { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'none' })
      .rotate() // honour EXIF orientation from phone cameras
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const image: RgbaImage = { width: info.width, height: info.height, data: new Uint8Array(data) };
    return resizeRgba(image, MAX_ANALYSIS_SIDE, MAX_ANALYSIS_SIDE);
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

export interface ParsedImportPayload {
  imageBytes?: Uint8Array;
  analyze: AnalyzeImageOptions;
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
  const bgRaw = get('background');
  if (bgRaw !== undefined && bgRaw !== null && bgRaw !== '') {
    const text = String(bgRaw).trim();
    if (text === 'auto' || text === 'none') background = text;
    else background = normalizeHex(text);
  } else if (get('removeBackground') !== undefined || get('remove_background') !== undefined) {
    background = asBool(get('removeBackground') ?? get('remove_background'), true) ? 'auto' : 'none';
  }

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
  if (isBlobLike(fileField)) return new Uint8Array(await fileField.arrayBuffer());
  const imageField = body.image ?? body.imageBase64 ?? body.image_base64;
  if (isBlobLike(imageField)) return new Uint8Array(await imageField.arrayBuffer());
  if (typeof imageField === 'string' && imageField.trim() !== '') return decodeImageString(imageField);
  return undefined;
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
}> {
  const parsed = parseImportPayload(rawBody);
  const bytes = await extractImageBytes(rawBody);
  if (!bytes) return { parsed };

  // Stitch Fiddle-style SVG exports carry an exact `<g id="Grid">` cell layer; parse it
  // directly instead of rasterizing so margins, rulers and grid lines never interfere.
  const head = new TextDecoder().decode(bytes.subarray(0, 8192));
  if (looksLikeSvgText(head)) {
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
    return { parsed, bytes, analysis };
  }

  const image = await decodeImage(bytes);
  const analysis = analyzeImage(image, parsed.analyze);
  return { parsed, bytes, analysis, image };
}

/** Small helper so API docs / tests can describe which fields are accepted. */
export const IMPORT_FIELDS_DOC = [
  'Image sources: multipart `file` (PNG/JPG/WebP/GIF/TIFF or Stitch Fiddle SVG with a `<g id="Grid">` cell layer) or JSON `image` (base64 string or data URL). SVG grids are parsed directly for exact cells and colors.',
  'Grid controls: `offsetX`, `offsetY`, `cellWidth`, `cellHeight`, `cols`/`width`, `rows`/`height` (pixels unless noted; also accepted nested under `grid`). Omit them to auto-detect.',
  'Sampling: `sample: "majority"` (area, default) or `"center"` (nearest pixel at the cell centre).',
  'Colors: `maxColors` (default 12), or `palette: [{name, hex}]` to quantize into a fixed palette.',
  'Background: `background: "auto"` (default, border color → empty), `"none"`, or a hex like `"#ffffff"`; `backgroundTolerance` (0–442, default 36). Transparent pixels are always empty.',
  'Region crop: `crop: {x, y, width, height}` in source pixels.',
  'Swatch / gauge: `gauge: { swatchWidthCm, swatchHeightCm, stitches, rows, yarn? }` (e.g. `{ "swatchWidthCm": 10, "swatchHeightCm": 10, "stitches": 21, "rows": 30 }` for a 10×10 cm swatch) converts the grid into finished cm sizes.',
  'Preview: `includePreview: true` on `/api/import/image` adds `previewPng` (a data URL) to the JSON response.',
  'Multi-part proposal: `proposeParts: true` on `/api/import/image` adds `parts: [{ id, label, crop, grid, width, height, palette, cells, symbolRows, background, stats, confidence }]` — horizontal bands with different cell pitches suggested as separate charts (e.g. cap body + cuff). Review/adjust before saving with POST /api/projects.',
] as const;
