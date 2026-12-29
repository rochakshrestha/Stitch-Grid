import type {
  ChartLayer,
  ChartOp,
  ChartProgress,
  ChartRecord,
  ChartSummary,
  CraftDef,
  FinishedSize,
  GarmentLayoutState,
  GarmentRecord,
  GarmentStripeBand,
  GarmentSummary,
  GarmentType,
  GaugeSpec,
  Instructions,
  KnitCalibrationProfile,
  KnitSampleMetrics,
  KnitSampleRecord,
  KnitShaderParams,
  PaletteInputColor,
  PatternCheckResult,
  PatternSettings,
  VersionSummary,
} from '@stitchgrid/core';

export type {
  ChartLayer,
  ChartOp,
  ChartProgress,
  ChartRecord,
  ChartSummary,
  CraftDef,
  FinishedSize,
  GarmentLayoutState,
  GarmentRecord,
  GarmentStripeBand,
  GarmentSummary,
  GarmentType,
  GaugeSpec,
  Instructions,
  KnitCalibrationProfile,
  KnitSampleMetrics,
  KnitSampleRecord,
  KnitShaderParams,
  PaletteInputColor,
  PatternCheckResult,
  PatternSettings,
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

export interface AuthUser {
  id: string;
  email: string;
  name: string | null;
  createdAt: string;
}

export interface AuthMe {
  authEnabled: boolean;
  allowSignup?: boolean;
  passwordResetEmailEnabled?: boolean;
  user: AuthUser | null;
}

export interface ApiKeySummary {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface GaugePresetRecord {
  id: string;
  ownerId: string;
  name: string;
  swatchWidthCm: number;
  swatchHeightCm: number;
  stitches: number;
  rows: number;
  createdAt: string;
  updatedAt: string;
}

export interface SystemStatus {
  emailReset: {
    enabled: boolean;
    provider: 'brevo' | 'smtp' | 'resend' | 'none';
    fromValid: boolean;
    publicUrlValid: boolean;
    lastError: string | null;
  };
  s3Backup: {
    enabled: boolean;
    intervalHours: number;
    configError: string | null;
    lastRunAt: string | null;
    lastError: string | null;
  };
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
  format?: 'png' | 'svg' | 'pdf' | 'xlsx' | 'docx';
  cellSize?: number;
  cells?: boolean;
  grid?: boolean;
  symbols?: boolean;
  numbers?: boolean;
  legend?: boolean;
  title?: boolean;
  borderOpacity?: number;
  borderWidth?: number;
  gridOpacity?: number;
  startRow?: number;
  startCol?: number;
  majorEvery?: number;
  minorEvery?: number;
  row1?: number;
  row2?: number;
  col1?: number;
  col2?: number;
  pageCols?: number;
  pageRows?: number;
  page?: number;
  pageSize?: 'a4' | 'letter';
  orientation?: 'auto' | 'portrait' | 'landscape';
  layout?: 'standard' | 'stitchfiddle';
  download?: boolean;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    const headers = new Headers(init?.headers);
    if (!headers.has('x-requested-with')) headers.set('x-requested-with', 'StitchGrid');
    res = await fetch(`/api${path}`, { credentials: 'same-origin', ...init, headers });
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
    if (res.status === 401 && !path.startsWith('/auth/') && typeof window !== 'undefined') {
      window.dispatchEvent(new Event('stitchgrid:unauthorized'));
    }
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
  me: () => request<AuthMe>('/auth/me'),
  login: (input: { email: string; password: string }) =>
    request<{ user: AuthUser; expiresAt: string }>('/auth/login', withJson('POST', input)),
  register: (input: { email: string; password: string; name?: string }) =>
    request<{ user: AuthUser; expiresAt: string }>('/auth/register', withJson('POST', input)),
  logout: () => request<{ ok: true }>('/auth/logout', { method: 'POST' }),
  updateProfile: (input: { name?: string | null }) =>
    request<{ user: AuthUser }>('/auth/me', withJson('PATCH', input)),
  changePassword: (input: { currentPassword: string; newPassword: string }) =>
    request<{ ok: true; user: AuthUser }>('/auth/change-password', withJson('POST', input)),
  forgotPassword: (email: string) =>
    request<{ ok: true; mode: 'email' | 'manual'; message: string }>('/auth/forgot-password', withJson('POST', { email })),
  resetPassword: (input: { token: string; password: string }) =>
    request<{ ok: true; user: AuthUser; expiresAt: string }>('/auth/reset-password', withJson('POST', input)),
  listApiKeys: () => request<{ apiKeys: ApiKeySummary[] }>('/auth/api-keys'),
  createApiKey: (name?: string) => request<{ key: string; apiKey: ApiKeySummary }>('/auth/api-keys', withJson('POST', { name })),
  revokeApiKey: (id: string) => request<{ ok: true; id: string }>(`/auth/api-keys/${id}`, { method: 'DELETE' }),

  listCrafts: () => request<{ crafts: CraftDef[] }>('/crafts'),
  listCharts: () => request<{ charts: ChartSummary[] }>('/charts'),
  createChart: (input: CreateChartRequest) => request<ChartRecord>('/charts', withJson('POST', input)),
  createQrChart: (input: {
    title?: string;
    text: string;
    contentType?: 'text' | 'url' | 'email' | 'phone';
    errorCorrection?: 'L' | 'M' | 'Q' | 'H';
    moduleSize?: number;
    quietZone?: number;
    craft?: string;
    leaveLightEmpty?: boolean;
    darkHex?: string;
    lightHex?: string;
    note?: string;
  }) =>
    request<ChartRecord & { qr: { content: string; version: number; modules: number; moduleSize: number; quietZone: number; errorCorrection: string } }>(
      '/charts/qr',
      withJson('POST', input),
    ),
  getChart: (id: string) => request<ChartRecord>(`/charts/${id}`),
  patchChart: (id: string, patch: { title?: string; gauge?: GaugeSpec | null; pattern?: PatternSettings | null; activeLayerId?: string }) =>
    request<ChartRecord>(`/charts/${id}`, withJson('PATCH', patch)),
  deleteChart: (id: string) => request<{ ok: true; id: string }>(`/charts/${id}`, { method: 'DELETE' }),
  ops: (id: string, ops: ChartOp[], note?: string) =>
    request<{ chart: ChartRecord; applied: number }>(`/charts/${id}/ops`, withJson('POST', { ops, note })),
  replaceState: (
    id: string,
    state: {
      width?: number;
      height?: number;
      cells?: number[][];
      palette?: PaletteInputColor[];
      layers?: ChartLayer[];
      activeLayerId?: string;
      note?: string;
      gauge?: GaugeSpec | null;
    },
  ) => request<ChartRecord>(`/charts/${id}/state`, withJson('PUT', state)),
  instructions: (id: string) => request<Instructions>(`/charts/${id}/instructions?format=json`),
  checkPattern: (id: string) => request<PatternCheckResult>(`/charts/${id}/check`),
  getProgress: (id: string) =>
    request<{ chartId: string; state: ChartProgress; updatedAt: string | null }>(`/charts/${id}/progress`),
  saveProgress: (id: string, state: ChartProgress) =>
    request<{ chartId: string; state: ChartProgress; updatedAt: string }>(`/charts/${id}/progress`, withJson('PUT', state)),
  getGarmentLayout: (id: string) =>
    request<{ chartId: string; state: GarmentLayoutState | null; updatedAt: string | null }>(`/charts/${id}/garment`),
  saveGarmentLayout: (id: string, state: GarmentLayoutState) =>
    request<{ chartId: string; state: GarmentLayoutState; updatedAt: string }>(`/charts/${id}/garment`, withJson('PUT', state)),
  listGarments: () => request<{ garments: GarmentSummary[] }>('/garments'),
  getGarment: (id: string) => request<GarmentRecord>(`/garments/${id}`),
  createGarment: (input: { title?: string; garment?: GarmentType; state?: GarmentLayoutState; fromChartId?: string }) =>
    request<GarmentRecord>('/garments', withJson('POST', input)),
  updateGarment: (id: string, patch: { title?: string; state?: GarmentLayoutState }) =>
    request<GarmentRecord>(`/garments/${id}`, withJson('PATCH', patch)),
  duplicateGarment: (id: string) =>
    request<GarmentRecord>(`/garments/${id}/duplicate`, { method: 'POST' }),
  deleteGarment: (id: string) =>
    request<{ ok: true; id: string }>(`/garments/${id}`, { method: 'DELETE' }),
  garmentAiFit: (input: {
    prompt: string;
    layout: GarmentLayoutState;
    context: {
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
      warnings: Array<{
        id: string;
        kind: string;
        severity: 'warn' | 'info';
        title: string;
        detail: string;
        motifId?: string;
      }>;
      motifsMeta: Array<{
        id: string;
        label: string;
        sourceWidth: number;
        sourceHeight: number;
        sourceAspect: number;
      }>;
    };
  }) =>
    request<{
      summary: string;
      changes: string[];
      layout: GarmentLayoutState;
      skippedLockedIds: string[];
    }>('/garment-studio/ai-fit', withJson('POST', input)),
  chartAiEdit: (id: string, input: { prompt: string; activeColorId?: string }) =>
    request<{
      summary: string;
      changes: string[];
      ops: ChartOp[];
    }>(`/charts/${id}/ai-edit`, withJson('POST', input)),
  getKnitCalibration: () =>
    request<{ profile: KnitCalibrationProfile; samples: KnitSampleRecord[] }>('/knit-calibration'),
  uploadKnitSample: (file: File, label?: string) => {
    const form = new FormData();
    form.append('file', file);
    if (label?.trim()) form.append('label', label.trim());
    return request<{ sample: KnitSampleRecord; profile: KnitCalibrationProfile; samples: KnitSampleRecord[] }>(
      '/knit-calibration/samples',
      { method: 'POST', body: form },
    );
  },
  updateKnitSample: (id: string, patch: { label?: string; enabled?: boolean }) =>
    request<{ sample: KnitSampleRecord; profile: KnitCalibrationProfile; samples: KnitSampleRecord[] }>(
      `/knit-calibration/samples/${id}`,
      withJson('PATCH', patch),
    ),
  deleteKnitSample: (id: string) =>
    request<{ ok: true; id: string; profile: KnitCalibrationProfile; samples: KnitSampleRecord[] }>(
      `/knit-calibration/samples/${id}`,
      { method: 'DELETE' },
    ),
  updateKnitCalibration: (input: { mode?: 'default' | 'calibrated'; params?: Partial<KnitShaderParams>; retrain?: boolean }) =>
    request<{ profile: KnitCalibrationProfile; samples: KnitSampleRecord[] }>(
      '/knit-calibration',
      withJson('PUT', input),
    ),
  resetKnitCalibration: () =>
    request<{ profile: KnitCalibrationProfile; samples: KnitSampleRecord[] }>(
      '/knit-calibration/reset',
      { method: 'POST' },
    ),
  systemStatus: () => request<SystemStatus>('/system/status'),
  listGaugePresets: () => request<{ presets: GaugePresetRecord[] }>('/gauge-presets'),
  createGaugePreset: (input: { name: string; swatchWidthCm: number; swatchHeightCm: number; stitches: number; rows: number }) =>
    request<GaugePresetRecord>('/gauge-presets', withJson('POST', input)),
  updateGaugePreset: (
    id: string,
    patch: { name?: string; swatchWidthCm?: number; swatchHeightCm?: number; stitches?: number; rows?: number },
  ) => request<GaugePresetRecord>(`/gauge-presets/${id}`, withJson('PATCH', patch)),
  deleteGaugePreset: (id: string) => request<{ ok: true; id: string }>(`/gauge-presets/${id}`, { method: 'DELETE' }),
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
  if (opts.cells !== undefined) params.set('cells', opts.cells ? '1' : '0');
  if (opts.grid !== undefined) params.set('grid', opts.grid ? '1' : '0');
  if (opts.symbols !== undefined) params.set('symbols', opts.symbols ? '1' : '0');
  if (opts.numbers !== undefined) params.set('numbers', opts.numbers ? '1' : '0');
  if (opts.legend !== undefined) params.set('legend', opts.legend ? '1' : '0');
  if (opts.title !== undefined) params.set('title', opts.title ? '1' : '0');
  if (opts.borderOpacity !== undefined) params.set('borderOpacity', String(opts.borderOpacity));
  if (opts.borderWidth !== undefined) params.set('borderWidth', String(opts.borderWidth));
  if (opts.gridOpacity !== undefined) params.set('gridOpacity', String(opts.gridOpacity));
  if (opts.startRow !== undefined) params.set('startRow', String(opts.startRow));
  if (opts.startCol !== undefined) params.set('startCol', String(opts.startCol));
  if (opts.majorEvery !== undefined) params.set('majorEvery', String(opts.majorEvery));
  if (opts.minorEvery !== undefined) params.set('minorEvery', String(opts.minorEvery));
  if (opts.row1 !== undefined) params.set('row1', String(opts.row1));
  if (opts.row2 !== undefined) params.set('row2', String(opts.row2));
  if (opts.col1 !== undefined) params.set('col1', String(opts.col1));
  if (opts.col2 !== undefined) params.set('col2', String(opts.col2));
  if (opts.pageCols !== undefined) params.set('pageCols', String(opts.pageCols));
  if (opts.pageRows !== undefined) params.set('pageRows', String(opts.pageRows));
  if (opts.page !== undefined) params.set('page', String(opts.page));
  if (opts.pageSize) params.set('pageSize', opts.pageSize);
  if (opts.orientation) params.set('orientation', opts.orientation);
  if (opts.layout === 'stitchfiddle') params.set('layout', 'stitchfiddle');
  if (opts.download) params.set('download', '1');
  const qs = params.toString();
  return `/api/charts/${id}/render${qs ? `?${qs}` : ''}`;
}

export function instructionsUrl(id: string, format: 'markdown' | 'text' = 'markdown'): string {
  return `/api/charts/${id}/instructions?format=${format}`;
}

/** Self-contained offline HTML chart (grid + pattern sheet + interactive Make mode). */
export function offlineChartUrl(id: string): string {
  return `/api/charts/${id}/offline?download=1`;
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
