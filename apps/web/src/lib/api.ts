import type {
  ChartOp,
  ChartRecord,
  ChartSummary,
  CraftDef,
  Instructions,
  PaletteInputColor,
  VersionSummary,
} from '@stitchgrid/core';

export type { ChartOp, ChartRecord, ChartSummary, CraftDef, Instructions, PaletteInputColor, VersionSummary };

export interface CreateChartRequest {
  title?: string;
  craft: string;
  width?: number;
  height?: number;
  palette?: PaletteInputColor[];
}

export interface RenderUrlOptions {
  format?: 'png' | 'svg';
  cellSize?: number;
  grid?: boolean;
  symbols?: boolean;
  numbers?: boolean;
  legend?: boolean;
  title?: boolean;
  download?: boolean;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, init);
  } catch {
    throw new Error('Cannot reach the StitchGrid API. Please check that the server is running.');
  }
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* not json */
  }
  if (!res.ok) {
    const msg = (data as { error?: string } | null)?.error ?? `${res.status} ${res.statusText}`;
    throw new Error(msg);
  }
  return data as T;
}

function withJson(method: string, body?: unknown): RequestInit {
  return {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  };
}

export const api = {
  listCrafts: () => request<{ crafts: CraftDef[] }>('/crafts'),
  listCharts: () => request<{ charts: ChartSummary[] }>('/charts'),
  createChart: (input: CreateChartRequest) => request<ChartRecord>('/charts', withJson('POST', input)),
  getChart: (id: string) => request<ChartRecord>(`/charts/${id}`),
  patchChart: (id: string, patch: { title?: string }) => request<ChartRecord>(`/charts/${id}`, withJson('PATCH', patch)),
  deleteChart: (id: string) => request<{ ok: true; id: string }>(`/charts/${id}`, { method: 'DELETE' }),
  ops: (id: string, ops: ChartOp[], note?: string) =>
    request<{ chart: ChartRecord; applied: number }>(`/charts/${id}/ops`, withJson('POST', { ops, note })),
  replaceState: (id: string, state: { width?: number; height?: number; cells: number[][]; palette?: PaletteInputColor[]; note?: string }) =>
    request<ChartRecord>(`/charts/${id}/state`, withJson('PUT', state)),
  instructions: (id: string) => request<Instructions>(`/charts/${id}/instructions?format=json`),
  versions: (id: string) => request<{ versions: VersionSummary[] }>(`/charts/${id}/versions`),
  restore: (id: string, version: number) => request<ChartRecord>(`/charts/${id}/restore/${version}`, { method: 'POST' }),
};

export function renderUrl(id: string, opts: RenderUrlOptions = {}): string {
  const params = new URLSearchParams();
  if (opts.format) params.set('format', opts.format);
  if (opts.cellSize !== undefined) params.set('cellSize', String(opts.cellSize));
  if (opts.grid !== undefined) params.set('grid', opts.grid ? '1' : '0');
  if (opts.symbols !== undefined) params.set('symbols', opts.symbols ? '1' : '0');
  if (opts.numbers !== undefined) params.set('numbers', opts.numbers ? '1' : '0');
  if (opts.legend !== undefined) params.set('legend', opts.legend ? '1' : '0');
  if (opts.title !== undefined) params.set('title', opts.title ? '1' : '0');
  if (opts.download) params.set('download', '1');
  const qs = params.toString();
  return `/api/charts/${id}/render${qs ? `?${qs}` : ''}`;
}

export function instructionsUrl(id: string, format: 'markdown' | 'text' = 'markdown'): string {
  return `/api/charts/${id}/instructions?format=${format}`;
}
