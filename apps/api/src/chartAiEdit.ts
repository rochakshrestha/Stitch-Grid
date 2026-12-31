import { GoogleGenAI } from '@google/genai';
import {
  applyOps,
  chartToSymbolRows,
  type ChartDoc,
  type ChartOp,
} from '@stitchgrid/core';
import { AiFitError } from './garmentAiFit.ts';

export interface ChartAiEditRequest {
  prompt: string;
  doc: ChartDoc;
  activeColorId?: string;
}

export interface ChartAiEditResponse {
  summary: string;
  changes: string[];
  ops: ChartOp[];
}

const MODEL_ID = 'gemini-helium';

// We accept `opsJson` (stringified JSON array) inside the schema so both color strings
// (for rect/fill/line) and color objects (for paletteAdd) validate cleanly with Gemini.
const FLEXIBLE_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    summary: {
      type: 'string',
      description: 'Concise 1 sentence description of the chart edits performed.',
    },
    changes: {
      type: 'array',
      items: { type: 'string' },
      description: 'Short plain-English list (1-6 items) of concrete edits made.',
    },
    opsJson: {
      type: 'string',
      description:
        'A valid JSON array string of StitchGrid ChartOp objects using 1-based (row, col) coordinates (row 1 is top, col 1 is left).',
    },
  },
  required: ['summary', 'changes', 'opsJson'],
};

const SYSTEM_INSTRUCTION = `You are a pixel/stitch chart editing assistant inside StitchGrid.
Convert the user's request into a minimal, atomic JSON array of valid ChartOp objects (returned in opsJson as a JSON string).

Coordinates:
- 1-based: row 1 is the TOP edge, row = height is the BOTTOM edge, col 1 is the LEFT edge, col = width is the RIGHT edge.
- Never exceed 1..width or 1..height for set/fill/stamp.

Supported ChartOp formats (exact field names):
- {"type":"paletteAdd","color":{"id":"teal","name":"Teal","hex":"#0f766e"}} (add before referencing a new color id)
- {"type":"paletteUpdate","id":"c1","hex":"#3b82f6","name":"Blue"}
- {"type":"set","cells":[[row,col,"colorId"],[row,col,null]]} (null erases)
- {"type":"clear","row1":1,"col1":1,"row2":height,"col2":width}
- {"type":"rect","row1":1,"col1":1,"row2":height,"col2":width,"color":"colorId","outline":true}
- {"type":"fill","row":3,"col":4,"color":"colorId"}
- {"type":"line","row1":1,"col1":1,"row2":8,"col2":8,"color":"colorId"}
- {"type":"stamp","row":3,"col":4,"pattern":[".##.","####",".###"],"mapping":{"#":"colorId",".":null}}
- {"type":"replaceColor","from":"oldId","to":"newId"} (or null to clear)
- {"type":"swapColors","a":"idA","b":"idB"}
- {"type":"shift","dRow":-1,"dCol":2}
- {"type":"flip","axis":"horizontal"} (or "vertical")
- {"type":"moveRegion","row1":1,"col1":1,"row2":8,"col2":8,"dRow":0,"dCol":4,"copy":true}
- {"type":"flipRegion","row1":1,"col1":1,"row2":8,"col2":8,"axis":"horizontal"}
- {"type":"rotateRegion","row1":1,"col1":1,"row2":height,"col2":width,"direction":"cw"} (or "ccw")
- {"type":"tileRegion","row1":1,"col1":1,"row2":5,"col2":5,"repeatCols":3,"repeatRows":2,"gapCols":1,"gapRows":1}
- {"type":"scaleRegion","row1":1,"col1":1,"row2":2,"col2":2,"factor":2} (or "factor":0.5 to halve)
- {"type":"resize","width":30,"height":30,"offsetRow":0,"offsetCol":0}

Rules:
- Prefer existing palette color IDs when they match closely; only add new colors via paletteAdd when requested or needed.
- Prefer stamp, rect, line, and fill over huge cell lists so opsJson stays compact and fast.
- Return valid JSON in opsJson with no markdown fences.`;

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new AiFitError(
      'GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY to enable AI chart editing.',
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
  const anyErr = err as { status?: number; code?: number } | null;
  const rawStatus = typeof anyErr?.status === 'number' ? anyErr.status : typeof anyErr?.code === 'number' ? anyErr.code : 0;
  const message = err instanceof Error ? err.message : String(err ?? 'Unknown Gemini API error');
  const upper = message.toUpperCase();

  if (rawStatus === 403 || upper.includes('PERMISSION_DENIED') || upper.includes('API_KEY_INVALID')) {
    return new AiFitError('The Gemini API rejected the server API key.', 502);
  }
  if (rawStatus === 429 || upper.includes('RESOURCE_EXHAUSTED') || upper.includes('QUOTA')) {
    return new AiFitError('Gemini API quota reached (429). Wait a moment and try again.', 429);
  }
  return new AiFitError(`AI chart edit failed: ${message.slice(0, 220)}`, 502);
}

function compactChartContext(doc: ChartDoc, activeColorId?: string) {
  const includeGrid = doc.width <= 64 && doc.height <= 64;
  return {
    title: doc.title,
    craft: doc.craft,
    width: doc.width,
    height: doc.height,
    activeColorId: activeColorId ?? doc.palette[0]?.id,
    palette: doc.palette.map((c) => ({
      id: c.id,
      name: c.name,
      hex: c.hex,
      symbol: c.symbol,
    })),
    ...(includeGrid
      ? { symbolRows: chartToSymbolRows(doc) }
      : { note: `Grid omitted (${doc.width}x${doc.height} > 64x64). Use geometric/palette ops cleanly.` }),
  };
}

export async function suggestChartAiEdit(req: ChartAiEditRequest): Promise<ChartAiEditResponse> {
  const prompt = String(req.prompt ?? '').trim().slice(0, 600);
  if (!prompt) {
    throw new AiFitError('Please describe the change you want to make to the chart.', 400);
  }

  const ai = getClient();
  const payload = {
    request: prompt,
    chart: compactChartContext(req.doc, req.activeColorId),
  };

  let rawText = '';
  try {
    const interaction = await ai.interactions.create({
      model: MODEL_ID,
      system_instruction: SYSTEM_INSTRUCTION,
      input: JSON.stringify(payload),
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: FLEXIBLE_RESPONSE_SCHEMA,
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
    throw new AiFitError('AI chart edit returned an empty response. Please try again.', 502);
  }

  let parsed: { summary?: unknown; changes?: unknown; opsJson?: unknown };
  try {
    parsed = JSON.parse(rawText) as { summary?: unknown; changes?: unknown; opsJson?: unknown };
  } catch {
    throw new AiFitError('AI chart edit returned invalid JSON. Please try again.', 502);
  }

  let ops: ChartOp[];
  try {
    const opsRaw = typeof parsed.opsJson === 'string' ? JSON.parse(parsed.opsJson) : parsed.opsJson;
    if (!Array.isArray(opsRaw)) throw new Error('opsJson must be an array');
    ops = opsRaw as ChartOp[];
  } catch {
    throw new AiFitError('AI chart edit returned malformed operations. Please try rephrasing.', 502);
  }

  if (ops.length === 0) {
    throw new AiFitError('No chart changes were generated for that request.', 400);
  }
  if (ops.length > 64) {
    ops = ops.slice(0, 64);
  }

  // Validate ops atomically against the current chart without mutating or saving.
  try {
    applyOps(req.doc, ops);
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'invalid operation';
    throw new AiFitError(`AI generated an invalid edit (${detail}). Please try rephrasing.`, 422);
  }

  const changes = Array.isArray(parsed.changes)
    ? parsed.changes
        .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
        .map((c) => c.trim().slice(0, 200))
        .slice(0, 6)
    : [];

  const summary =
    typeof parsed.summary === 'string' && parsed.summary.trim()
      ? parsed.summary.trim().slice(0, 320)
      : `Applied ${ops.length} AI chart edit${ops.length === 1 ? '' : 's'}.`;

  return { summary, changes, ops };
}
