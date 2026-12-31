import { GoogleGenAI } from '@google/genai';
import {
  normalizeGarmentLayout,
  type GarmentLayoutState,
  type GarmentMotifItem,
  type GarmentPresetZone,
} from '@stitchgrid/core';

export class AiFitError extends Error {
  status: number;
  constructor(message: string, status = 500) {
    super(message);
    this.name = 'AiFitError';
    this.status = status;
  }
}

export interface AiFitWarningSummary {
  id: string;
  kind: string;
  severity: 'warn' | 'info';
  title: string;
  detail: string;
  motifId?: string;
}

export interface AiFitMotifMeta {
  id: string;
  label: string;
  sourceWidth: number;
  sourceHeight: number;
  sourceAspect: number;
}

export interface AiFitContext {
  cols: number;
  rows: number;
  plannedCols: number;
  plannedRows: number;
  actualWidthCm: number;
  actualHeightCm: number;
  targetWidthCm: number;
  targetHeightCm: number;
  cellAspect: number;
  crownRounds: number;
  ribMultiple: number;
  ribStartRow: number;
  maxFloat: number;
  floatThreshold: number;
  sweaterGuides?: {
    construction: string;
    neckLeftCol: number;
    neckRightCol: number;
    neckDepthRows: number;
    armholeInsetCols: number;
    armholeBottomRow: number;
    yokeBottomRow: number;
    yokeDecreaseRows: number[];
  } | null;
  warnings: AiFitWarningSummary[];
  motifsMeta: AiFitMotifMeta[];
}

export interface AiFitRequest {
  prompt: string;
  layout: unknown;
  context: AiFitContext;
}

export interface AiFitResponse {
  summary: string;
  changes: string[];
  layout: GarmentLayoutState;
  skippedLockedIds: string[];
}

const MODEL_ID = 'gemini-helium';

const VALID_ZONES = new Set<GarmentPresetZone>(['custom', 'center', 'yoke', 'hem', 'band', 'pocket']);

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    summary: {
      type: 'string',
      description: 'Concise 1-2 sentence explanation of how the layout was fitted to solve the user request and warnings.',
    },
    changes: {
      type: 'array',
      items: { type: 'string' },
      description: 'Short plain-English list (1-6 items) of concrete adjustments made.',
    },
    gridOverrides: {
      type: 'object',
      properties: {
        cols: {
          type: 'integer',
          description: 'Optional new cast-on column count (e.g. nearest ribbing multiple). Omit if unchanged.',
        },
        rows: {
          type: 'integer',
          description: 'Optional new row count. Omit if unchanged.',
        },
      },
    },
    ribRows: {
      type: 'integer',
      description: 'Optional updated ribbing row count only if needed to fit the pattern or requested by user.',
    },
    motifs: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Exact motif id from the input layout.' },
          col: { type: 'integer', description: '0-based top-left column.' },
          row: { type: 'integer', description: '0-based top-left row.' },
          widthStitches: { type: 'integer', description: 'Motif width in stitches (>= 4).' },
          heightRounds: { type: 'integer', description: 'Motif height in rounds (>= 4).' },
          repeatX: { type: 'integer', description: 'Horizontal repeat count (1..24).' },
          gapCols: { type: 'integer', description: 'Empty stitch gap between repeats (0..100).' },
          presetZone: {
            type: 'string',
            enum: ['custom', 'center', 'yoke', 'hem', 'band', 'pocket'],
            description: 'Closest semantic placement zone.',
          },
          flipX: { type: 'boolean', description: 'Horizontal mirror flip.' },
          flipY: { type: 'boolean', description: 'Vertical mirror flip.' },
        },
        required: ['id', 'col', 'row', 'widthStitches', 'heightRounds', 'repeatX', 'gapCols', 'presetZone'],
      },
    },
  },
  required: ['summary', 'changes', 'motifs'],
};

const SYSTEM_INSTRUCTION = `You are a knitting garment pattern fitting assistant inside StitchGrid's Garment Studio.
Your job is to adjust motif placements, sizes, repeats, spacing, and (when helpful) cast-on column overrides so motifs fit cleanly on the garment grid while respecting knitting constraints.

Rules:
- Only adjust motif IDs that exist in the input layout. Never touch motifs marked locked: true.
- Respect physical knit stitch aspect ratio (cellAspect = stitchWidthCm / rowHeightCm, typically ~0.77 for stockinette). When preserving proportions, compute: heightRounds ≈ round(widthStitches * cellAspect / sourceAspect).
- Keep motifs completely inside the usable body area:
  - row >= 0 and row + heightRounds <= ribStartRow (do not overlap bottom ribbing).
  - For beanie: avoid the crown decrease zone when possible (row >= crownRounds).
  - For sweater: avoid neckline cutout (row < neckDepthRows between neckLeftCol..neckRightCol) and armhole/raglan shaping zones.
  - When wrapX is false: keep col >= 0 and col + totalSpan <= cols, where totalSpan = repeatX * widthStitches + (repeatX - 1) * gapCols.
  - When wrapX is true: for seamless bands/repeats, choose repeatX, widthStitches, and gapCols so repeatX * (widthStitches + gapCols) equals or divides cols cleanly with no awkward seam split.
- For ribbing multiple warnings, you may adjust gridOverrides.cols to the nearest multiple of ribMultiple (within a few stitches of plannedCols).
- Keep changes minimal and faithful to the user's request — don't randomly shrink or flip motifs if not helpful.
- Return concise, maker-friendly explanations with exact stitch/row numbers.`;

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new AiFitError(
      'GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in Settings > Secrets (or your server environment) to enable AI Fit.',
      503,
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function mapUpstreamError(err: unknown): AiFitError {
  if (err instanceof AiFitError) return err;
  const anyErr = err as { status?: number; code?: number; message?: string } | null;
  const rawStatus = typeof anyErr?.status === 'number' ? anyErr.status : typeof anyErr?.code === 'number' ? anyErr.code : 0;
  const message = err instanceof Error ? err.message : String(err ?? 'Unknown Gemini API error');
  const upper = message.toUpperCase();

  if (rawStatus === 403 || upper.includes('PERMISSION_DENIED') || upper.includes('API_KEY_INVALID')) {
    return new AiFitError(
      'The Gemini API rejected the server API key. Please check GEMINI_API_KEY in Settings > Secrets.',
      502,
    );
  }
  if (rawStatus === 429 || upper.includes('RESOURCE_EXHAUSTED') || upper.includes('QUOTA')) {
    return new AiFitError(
      'Gemini API quota reached (429). Wait a moment and try again, or select a billing-enabled API key in Settings > Secrets.',
      429,
    );
  }
  if (rawStatus === 404 || upper.includes('NOT_FOUND')) {
    return new AiFitError(
      `Gemini model "${MODEL_ID}" was not found for this API configuration.`,
      502,
    );
  }
  return new AiFitError(`AI Fit request failed: ${message.slice(0, 240)}`, 502);
}

interface ProposedMotifPatch {
  id: string;
  col?: number;
  row?: number;
  widthStitches?: number;
  heightRounds?: number;
  repeatX?: number;
  gapCols?: number;
  presetZone?: string;
  flipX?: boolean;
  flipY?: boolean;
}

interface ProposedFitPayload {
  summary?: string;
  changes?: unknown[];
  gridOverrides?: { cols?: number | null; rows?: number | null };
  ribRows?: number;
  motifs?: ProposedMotifPatch[];
}

function intOrFallback(val: unknown, fallback: number, min: number, max: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function clampSweaterGuides(raw: unknown): AiFitContext['sweaterGuides'] {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const sg = raw as Record<string, unknown>;
  const int = (val: unknown, fallback: number, min: number, max: number) => intOrFallback(val, fallback, min, max);
  const decreaseRows = Array.isArray(sg.yokeDecreaseRows)
    ? sg.yokeDecreaseRows.slice(0, 80).map((v) => intOrFallback(v, 0, -10000, 10000))
    : [];
  return {
    construction: String(sg.construction ?? '').trim().slice(0, 40),
    neckLeftCol: int(sg.neckLeftCol, 0, -1000, 1000),
    neckRightCol: int(sg.neckRightCol, 0, -1000, 1000),
    neckDepthRows: int(sg.neckDepthRows, 0, 0, 1000),
    armholeInsetCols: int(sg.armholeInsetCols, 0, 0, 1000),
    armholeBottomRow: int(sg.armholeBottomRow, 0, -1000, 1000),
    yokeBottomRow: int(sg.yokeBottomRow, 0, -1000, 1000),
    yokeDecreaseRows: decreaseRows,
  };
}

function clampContext(raw: unknown): AiFitContext {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const warningsRaw = Array.isArray(obj.warnings) ? obj.warnings.slice(0, 50) : [];
  const motifsMetaRaw = Array.isArray(obj.motifsMeta) ? obj.motifsMeta.slice(0, 50) : [];
  return {
    cols: intOrFallback(obj.cols, 40, 8, 300),
    rows: intOrFallback(obj.rows, 40, 8, 300),
    plannedCols: intOrFallback(obj.plannedCols, 40, 8, 300),
    plannedRows: intOrFallback(obj.plannedRows, 40, 8, 300),
    actualWidthCm: Number.isFinite(Number(obj.actualWidthCm)) ? Number(obj.actualWidthCm) : 0,
    actualHeightCm: Number.isFinite(Number(obj.actualHeightCm)) ? Number(obj.actualHeightCm) : 0,
    targetWidthCm: Number.isFinite(Number(obj.targetWidthCm)) ? Number(obj.targetWidthCm) : 0,
    targetHeightCm: Number.isFinite(Number(obj.targetHeightCm)) ? Number(obj.targetHeightCm) : 0,
    cellAspect: Number.isFinite(Number(obj.cellAspect)) && Number(obj.cellAspect) > 0 ? Number(obj.cellAspect) : 0.77,
    crownRounds: intOrFallback(obj.crownRounds, 0, 0, 150),
    ribMultiple: intOrFallback(obj.ribMultiple, 2, 1, 12),
    ribStartRow: intOrFallback(obj.ribStartRow, 40, 0, 300),
    maxFloat: intOrFallback(obj.maxFloat, 0, 0, 300),
    floatThreshold: intOrFallback(obj.floatThreshold, 5, 3, 15),
    sweaterGuides: clampSweaterGuides(obj.sweaterGuides),
    warnings: warningsRaw.slice(0, 30).map((w) => {
      const wo = (w && typeof w === 'object' ? w : {}) as Record<string, unknown>;
      return {
        id: String(wo.id ?? '').slice(0, 80),
        kind: String(wo.kind ?? '').slice(0, 32),
        severity: wo.severity === 'warn' ? 'warn' : 'info',
        title: String(wo.title ?? '').slice(0, 160),
        detail: String(wo.detail ?? '').slice(0, 320),
        ...(typeof wo.motifId === 'string' ? { motifId: wo.motifId.slice(0, 64) } : {}),
      };
    }),
    motifsMeta: motifsMetaRaw.slice(0, 24).map((m) => {
      const mo = (m && typeof m === 'object' ? m : {}) as Record<string, unknown>;
      const sw = intOrFallback(mo.sourceWidth, 16, 1, 500);
      const sh = intOrFallback(mo.sourceHeight, 16, 1, 500);
      const rawAspect = Number(mo.sourceAspect);
      return {
        id: String(mo.id ?? '').slice(0, 64),
        label: String(mo.label ?? '').slice(0, 80),
        sourceWidth: sw,
        sourceHeight: sh,
        sourceAspect: Number.isFinite(rawAspect) && rawAspect > 0 ? Math.round(rawAspect * 1000) / 1000 : Math.round((sw / sh) * 1000) / 1000,
      };
    }),
  };
}

export async function suggestGarmentAiFit(req: AiFitRequest): Promise<AiFitResponse> {
  const prompt = String(req.prompt ?? '').trim().slice(0, 600);
  if (!prompt) {
    throw new AiFitError('Please describe how you want to fit the pattern.', 400);
  }
  const baseLayout = normalizeGarmentLayout(req.layout);
  if (baseLayout.motifs.length === 0) {
    throw new AiFitError('Add at least one motif to the garment before running AI Fit.', 400);
  }
  const context = clampContext(req.context);

  const ai = getClient();

  const metaById = new Map(context.motifsMeta.map((m) => [m.id, m]));
  const userPayload = {
    request: prompt,
    garment: baseLayout.garment,
    wrapX: baseLayout.wrapX,
    rib: baseLayout.rib,
    gridOverrides: baseLayout.gridOverrides,
    beanie: baseLayout.garment === 'beanie' ? baseLayout.beanie : undefined,
    sweater: baseLayout.garment === 'sweater' ? baseLayout.sweater : undefined,
    sleeveStyle: baseLayout.sleeveStyle,
    sleeveSize: baseLayout.sleeveSize,
    measurements: baseLayout.measurements,
    cardiganButtons: baseLayout.garment === 'sweater' && baseLayout.sweater.frontStyle === 'cardigan' ? baseLayout.cardiganButtons : undefined,
    metrics: {
      cols: context.cols,
      rows: context.rows,
      plannedCols: context.plannedCols,
      plannedRows: context.plannedRows,
      actualWidthCm: context.actualWidthCm,
      actualHeightCm: context.actualHeightCm,
      targetWidthCm: context.targetWidthCm,
      targetHeightCm: context.targetHeightCm,
      cellAspect: context.cellAspect,
      crownRounds: context.crownRounds,
      ribMultiple: context.ribMultiple,
      ribStartRow: context.ribStartRow,
      maxFloat: context.maxFloat,
      floatThreshold: context.floatThreshold,
      sweaterGuides: context.sweaterGuides,
    },
    activeWarnings: context.warnings,
    motifs: baseLayout.motifs.map((m) => {
      const meta = metaById.get(m.id);
      return {
        id: m.id,
        label: m.label,
        visible: m.visible,
        locked: m.locked,
        col: m.col,
        row: m.row,
        widthStitches: m.widthStitches,
        heightRounds: m.heightRounds,
        lockAspect: m.lockAspect,
        repeatX: m.repeatX,
        gapCols: m.gapCols,
        presetZone: m.presetZone,
        flipX: m.flipX,
        flipY: m.flipY,
        sourceWidth: meta?.sourceWidth ?? m.widthStitches,
        sourceHeight: meta?.sourceHeight ?? m.heightRounds,
        sourceAspect: meta?.sourceAspect ?? Math.round((m.widthStitches / Math.max(1, m.heightRounds)) * 1000) / 1000,
      };
    }),
  };

  let rawText = '';
  try {
    const interaction = await ai.interactions.create({
      model: MODEL_ID,
      system_instruction: SYSTEM_INSTRUCTION,
      input: JSON.stringify(userPayload),
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: RESPONSE_SCHEMA,
      },
      generation_config: {
        thinking_level: 'low',
      },
    });
    rawText = interaction.output_text?.trim() ?? '';
  } catch (err) {
    throw mapUpstreamError(err);
  }

  if (!rawText) {
    throw new AiFitError('AI Fit returned an empty response. Please try again.', 502);
  }

  let parsed: ProposedFitPayload;
  try {
    parsed = JSON.parse(rawText) as ProposedFitPayload;
  } catch {
    throw new AiFitError('AI Fit returned invalid JSON. Please try again.', 502);
  }

  const patchById = new Map<string, ProposedMotifPatch>();
  if (Array.isArray(parsed.motifs)) {
    for (const mp of parsed.motifs) {
      if (mp && typeof mp.id === 'string') patchById.set(mp.id, mp);
    }
  }

  const skippedLockedIds: string[] = [];
  const nextMotifs: GarmentMotifItem[] = baseLayout.motifs.map((orig) => {
    const p = patchById.get(orig.id);
    if (!p) return orig;
    if (orig.locked) {
      skippedLockedIds.push(orig.id);
      return orig;
    }
    const zone = typeof p.presetZone === 'string' && VALID_ZONES.has(p.presetZone as GarmentPresetZone)
      ? (p.presetZone as GarmentPresetZone)
      : orig.presetZone;
    return {
      ...orig,
      col: intOrFallback(p.col, orig.col, -500, 500),
      row: intOrFallback(p.row, orig.row, -500, 500),
      widthStitches: intOrFallback(p.widthStitches, orig.widthStitches, 4, 300),
      heightRounds: intOrFallback(p.heightRounds, orig.heightRounds, 4, 300),
      repeatX: intOrFallback(p.repeatX, orig.repeatX, 1, 24),
      gapCols: intOrFallback(p.gapCols, orig.gapCols, 0, 100),
      presetZone: zone,
      flipX: typeof p.flipX === 'boolean' ? p.flipX : orig.flipX,
      flipY: typeof p.flipY === 'boolean' ? p.flipY : orig.flipY,
    };
  });

  const nextGridOverrides = { ...baseLayout.gridOverrides };
  if (parsed.gridOverrides && typeof parsed.gridOverrides === 'object') {
    if (typeof parsed.gridOverrides.cols === 'number' && Number.isFinite(parsed.gridOverrides.cols)) {
      nextGridOverrides.cols = intOrFallback(parsed.gridOverrides.cols, context.cols, 8, 300);
    }
    if (typeof parsed.gridOverrides.rows === 'number' && Number.isFinite(parsed.gridOverrides.rows)) {
      nextGridOverrides.rows = intOrFallback(parsed.gridOverrides.rows, context.rows, 8, 300);
    }
  }

  const nextRib = {
    ...baseLayout.rib,
    rows:
      typeof parsed.ribRows === 'number' && Number.isFinite(parsed.ribRows)
        ? intOrFallback(parsed.ribRows, baseLayout.rib.rows, 0, 60)
        : baseLayout.rib.rows,
  };

  const normalizedNext = normalizeGarmentLayout({
    ...baseLayout,
    gridOverrides: nextGridOverrides,
    rib: nextRib,
    motifs: nextMotifs,
  });

  const changes = Array.isArray(parsed.changes)
    ? parsed.changes
        .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
        .map((c) => c.trim().slice(0, 220))
        .slice(0, 8)
    : [];

  if (skippedLockedIds.length > 0) {
    changes.push(`Skipped ${skippedLockedIds.length} locked motif${skippedLockedIds.length === 1 ? '' : 's'}.`);
  }

  const summary =
    typeof parsed.summary === 'string' && parsed.summary.trim()
      ? parsed.summary.trim().slice(0, 400)
      : 'Adjusted motif placement and sizing for a cleaner garment fit.';

  return {
    summary,
    changes,
    layout: normalizedNext,
    skippedLockedIds,
  };
}
