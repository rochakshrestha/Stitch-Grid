import type {
  ChartOp,
  ChartRecord,
  ChartSummary,
  CraftDef,
  FinishedSize,
  GaugeSpec,
  Instructions,
  PaletteInputColor,
  VersionSummary,
} from '@stitchgrid/core';

export type {
  ChartOp,
  ChartRecord,
  ChartSummary,
  CraftDef,
  FinishedSize,
  GaugeSpec,
  Instructions,
  PaletteInputColor,
  VersionSummary,
};

export interface ProjectPartPlacement {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ProjectPartView {
  chartId: string;
  label: string;
  order: number;
  placement: ProjectPartPlacement;
  cellWidth: number;
  cellHeight: number;
  stitches: number;
  colorsUsed: number;
  gauge: GaugeSpec | null;
  finishedSize: FinishedSize | null;
  chart: ChartRecord;
}

export interface ProjectSummaryPart {
  chartId: string;
  label: string;
  width: number;
  height: number;
  stitches: number;
  colorsUsed: number;
  x: number;
  y: number;
  boxWidth: number;
  boxHeight: number;
  cellWidth: number;
  cellHeight: number;
  gauge: GaugeSpec | null;
  finishedSize: FinishedSize | null;
}

export interface ProjectSummary {
  id: string;
  title: string;
  craft: string;
  sourceWidth: number | null;
  sourceHeight: number | null;
  gauge: GaugeSpec | null;
  version: number;
  partCount: number;
  totalStitches: number;
  colorsUsed: number;
  parts: ProjectSummaryPart[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectView {
  id: string;
  title: string;
  craft: string;
  sourceWidth: number | null;
  sourceHeight: number | null;
  gauge: GaugeSpec | null;
  version: number;
  partCount: number;
  totalStitches: number;
  colorsUsed: number;
  parts: ProjectPartView[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectPartInput {
  label?: string;
  placement?: Partial<ProjectPartPlacement>;
  chartId?: string;
  chart?: {
    title?: string;
    craft?: string;
    width?: number;
    height?: number;
    palette?: PaletteInputColor[];
    cells?: number[][];
    rows?: string[];
    mapping?: Record<string, string | null>;
    gauge?: GaugeSpec | null;
  };
  note?: string;
}

export interface CreateProjectRequest {
  title?: string;
  craft?: string;
  sourceWidth?: number;
  sourceHeight?: number;
  gauge?: GaugeSpec | null;
  note?: string;
  parts: ProjectPartInput[];
}

export interface ProjectOp extends Record<string, unknown> {
  part?: string;
  type: string;
}

export interface ProjectOpResult {
  project: ProjectView;
  applied: Array<{ chartId: string; label: string; applied: number; version: number }>;
  totalApplied: number;
}

export interface CreateChartRequest {
  title?: string;
  craft: string;
  width?: number;
  height?: number;
  palette?: PaletteInputColor[];
  /** Optional full rows x cols matrix of palette indices (-1 = empty) for one-shot creation. */
  cells?: number[][];
  /** Optional symbol-grid rows (alternative to cells), e.g. ["RR..", "RR.."]. */
  rows?: string[];
  mapping?: Record<string, string | null>;
  note?: string;
  gauge?: GaugeSpec | null;
}

export interface RenderUrlOptions {
  format?: 'png' | 'svg';
  cellSize?: number;
  grid?: boolean;
  symbols?: boolean;
  numbers?: boolean;
  legend?: boolean;
  title?: boolean;
  borderOpacity?: number;
  borderWidth?: number;
  gridOpacity?: number;
  pageCols?: number;
  pageRows?: number;
  page?: number;
  download?: boolean;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, init);
  } catch {
    throw new Error('Cannot reach the StitchGrid API. Is the API server running on port 3001?');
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
  patchChart: (id: string, patch: { title?: string; gauge?: GaugeSpec | null }) =>
    request<ChartRecord>(`/charts/${id}`, withJson('PATCH', patch)),
  deleteChart: (id: string) => request<{ ok: true; id: string }>(`/charts/${id}`, { method: 'DELETE' }),
  ops: (id: string, ops: ChartOp[], note?: string) =>
    request<{ chart: ChartRecord; applied: number }>(`/charts/${id}/ops`, withJson('POST', { ops, note })),
  replaceState: (
    id: string,
    state: { width?: number; height?: number; cells: number[][]; palette?: PaletteInputColor[]; note?: string; gauge?: GaugeSpec | null },
  ) => request<ChartRecord>(`/charts/${id}/state`, withJson('PUT', state)),
  instructions: (id: string) => request<Instructions>(`/charts/${id}/instructions?format=json`),
  versions: (id: string) => request<{ versions: VersionSummary[] }>(`/charts/${id}/versions`),
  restore: (id: string, version: number) => request<ChartRecord>(`/charts/${id}/restore/${version}`, { method: 'POST' }),

  listProjects: () => request<{ projects: ProjectSummary[] }>('/projects'),
  getProject: (id: string) => request<ProjectView>(`/projects/${id}`),
  createProject: (input: CreateProjectRequest) => request<ProjectView>('/projects', withJson('POST', input)),
  patchProject: (id: string, patch: { title?: string; gauge?: GaugeSpec | null }) =>
    request<ProjectView>(`/projects/${id}`, withJson('PATCH', patch)),
  deleteProject: (id: string, opts?: { keepCharts?: boolean }) =>
    request<{ ok: true; id: string; deletedCharts: string[] }>(`/projects/${id}${opts?.keepCharts ? '?keepCharts=1' : ''}`, { method: 'DELETE' }),
  projectOps: (id: string, ops: ProjectOp[], note?: string) =>
    request<ProjectOpResult>(`/projects/${id}/ops`, withJson('POST', { ops, note })),
  patchProjectPart: (
    projectId: string,
    chartId: string,
    patch: { label?: string; placement?: Partial<ProjectPartPlacement> },
  ) => request<ProjectView>(`/projects/${projectId}/parts/${chartId}`, withJson('PATCH', patch)),
  removeProjectPart: (projectId: string, chartId: string, opts?: { deleteChart?: boolean }) =>
    request<ProjectView>(`/projects/${projectId}/parts/${chartId}${opts?.deleteChart ? '?deleteChart=1' : ''}`, { method: 'DELETE' }),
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
  if (opts.borderOpacity !== undefined) params.set('borderOpacity', String(opts.borderOpacity));
  if (opts.borderWidth !== undefined) params.set('borderWidth', String(opts.borderWidth));
  if (opts.gridOpacity !== undefined) params.set('gridOpacity', String(opts.gridOpacity));
  if (opts.pageCols !== undefined) params.set('pageCols', String(opts.pageCols));
  if (opts.pageRows !== undefined) params.set('pageRows', String(opts.pageRows));
  if (opts.page !== undefined) params.set('page', String(opts.page));
  if (opts.download) params.set('download', '1');
  const qs = params.toString();
  return `/api/charts/${id}/render${qs ? `?${qs}` : ''}`;
}

export function instructionsUrl(id: string, format: 'markdown' | 'text' = 'markdown'): string {
  return `/api/charts/${id}/instructions?format=${format}`;
}

export interface ProjectRenderUrlOptions {
  format?: 'png' | 'svg';
  width?: number;
  grid?: boolean;
  labels?: boolean;
  background?: string;
  download?: boolean;
}

export function projectRenderUrl(id: string, opts: ProjectRenderUrlOptions = {}): string {
  const params = new URLSearchParams();
  if (opts.format) params.set('format', opts.format);
  if (opts.width !== undefined) params.set('width', String(opts.width));
  if (opts.grid !== undefined) params.set('grid', opts.grid ? '1' : '0');
  if (opts.labels !== undefined) params.set('labels', opts.labels ? '1' : '0');
  if (opts.background) params.set('background', opts.background);
  if (opts.download) params.set('download', '1');
  const qs = params.toString();
  return `/api/projects/${id}/render${qs ? `?${qs}` : ''}`;
}

export function projectInstructionsUrl(id: string, format: 'markdown' | 'text' = 'markdown'): string {
  return `/api/projects/${id}/instructions?format=${format}`;
}
