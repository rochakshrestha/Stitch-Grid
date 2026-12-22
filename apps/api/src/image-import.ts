import sharp from 'sharp';
import {
  ChartError,
  analyzeImage,
  normalizeGauge,
  normalizePattern,
  type AnalyzeImageOptions,
  type ImageAnalysisResult,
  type PaletteColor,
  type PaletteInputColor,
  type RgbaImage,
} from '@stitchgrid/core';

export const IMPORT_FIELDS_DOC = [
  '`title` — optional chart title',
  '`craft` — `pixel`, `cross-stitch`, `fuse-beads`, `diamond-painting`, `knitting`, or `crochet`',
  '`file` (multipart) or `image` (JSON base64/data URL) — PNG, JPG, WebP, or SVG',
  '`width` / `height` — target grid size in stitches (optional)',
  '`maxColors` — maximum auto-detected palette colors (default 12)',
  '`background` — `"auto"` (default), `"none"`, or a hex color like `"#ffffff"`',
  '`offsetX`, `offsetY`, `cellWidth`, `cellHeight` — optional explicit grid alignment',
  '`proposeParts` — set true to propose multi-part crop boxes',
  '`includePreview` — set true to include a base64 `previewPng`',
];

export interface ParsedImportRequest {
  title?: string;
  craft?: string;
  width?: number;
  height?: number;
  palette?: PaletteInputColor[];
  cells?: number[][];
  rows?: string[];
  mapping?: Record<string, string | null>;
  note?: string;
  gauge?: ReturnType<typeof normalizeGauge>;
  pattern?: ReturnType<typeof normalizePattern>;
  analyze: AnalyzeImageOptions;
  proposeParts: boolean;
  includePreview: boolean;
}

function toNum(v: unknown): number | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function toBool(v: unknown): boolean {
  if (typeof v === 'boolean') return v;
  return /^(1|true|yes|on)$/i.test(String(v ?? ''));
}

function parseJsonField<T>(v: unknown): T | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v === 'string') {
    try {
      return JSON.parse(v) as T;
    } catch {
      return undefined;
    }
  }
  return v as T;
}

async function decodeImageBytes(bytes: Uint8Array): Promise<RgbaImage> {
  const { data, info } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return {
    width: info.width,
    height: info.height,
    data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
  };
}

export async function analyzeImportRequest(rawBody: unknown): Promise<{
  parsed: ParsedImportRequest;
  analysis: ImageAnalysisResult | null;
  bytes: Uint8Array | null;
  image: RgbaImage | null;
}> {
  const body = (rawBody ?? {}) as Record<string, unknown>;
  const width = toNum(body.width);
  const height = toNum(body.height);
  const maxColors = toNum(body.maxColors);
  const offsetX = toNum(body.offsetX);
  const offsetY = toNum(body.offsetY);
  const cellWidth = toNum(body.cellWidth);
  const cellHeight = toNum(body.cellHeight);
  const palette = parseJsonField<PaletteInputColor[]>(body.palette);
  const cells = parseJsonField<number[][]>(body.cells);
  const rows = parseJsonField<string[]>(body.rows ?? body.symbolRows);
  const mapping = parseJsonField<Record<string, string | null>>(body.mapping);
  const gaugeRaw = parseJsonField(body.gauge);
  const patternRaw = parseJsonField(body.pattern);

  const parsed: ParsedImportRequest = {
    title: typeof body.title === 'string' && body.title.trim() ? body.title.trim() : undefined,
    craft: typeof body.craft === 'string' && body.craft.trim() ? body.craft.trim() : undefined,
    width,
    height,
    palette,
    cells,
    rows,
    mapping,
    note: typeof body.note === 'string' ? body.note : undefined,
    gauge: gaugeRaw === undefined ? undefined : normalizeGauge(gaugeRaw),
    pattern: patternRaw === undefined ? undefined : normalizePattern(patternRaw),
    proposeParts: toBool(body.proposeParts),
    includePreview: toBool(body.includePreview),
    analyze: {
      title: typeof body.title === 'string' && body.title.trim() ? body.title.trim() : undefined,
      width,
      height,
      maxColors,
      background: typeof body.background === 'string' ? body.background : 'auto',
      palette: Array.isArray(palette)
        ? (palette
            .filter((p) => p && typeof p.hex === 'string')
            .map((p, idx) => ({
              id: p.id ?? `color-${idx + 1}`,
              name: p.name ?? `Color ${idx + 1}`,
              hex: p.hex,
              symbol: p.symbol ?? String(idx + 1),
            })) as PaletteColor[])
        : undefined,
      grid: {
        ...(offsetX !== undefined ? { offsetX } : {}),
        ...(offsetY !== undefined ? { offsetY } : {}),
        ...(cellWidth !== undefined ? { cellWidth } : {}),
        ...(cellHeight !== undefined ? { cellHeight } : {}),
      },
    },
  };

  let bytes: Uint8Array | null = null;
  const fileVal = body.file;
  const imageVal = body.image;
  if (fileVal && typeof fileVal === 'object' && 'arrayBuffer' in (fileVal as Blob)) {
    bytes = new Uint8Array(await (fileVal as Blob).arrayBuffer());
  } else if (typeof imageVal === 'string' && imageVal.trim()) {
    const clean = imageVal.includes(',') ? imageVal.split(',')[1]! : imageVal.trim();
    bytes = new Uint8Array(Buffer.from(clean, 'base64'));
  }

  if (!bytes || bytes.length === 0) {
    return { parsed, analysis: null, bytes: null, image: null };
  }

  let image: RgbaImage;
  try {
    image = await decodeImageBytes(bytes);
  } catch (err) {
    throw new ChartError(`Could not decode image: ${err instanceof Error ? err.message : 'unsupported format'}`);
  }

  const analysis = analyzeImage(image, parsed.analyze);
  return { parsed, analysis, bytes, image };
}
