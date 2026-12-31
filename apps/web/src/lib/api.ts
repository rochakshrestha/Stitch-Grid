import { getEdenClient } from './eden';
import type {
  ChartDiff,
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
  ChartDiff,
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

export interface ProjectGarmentView {
  id: string;
  title: string;
  garment: GarmentType;
  frontStyle: 'pullover' | 'cardigan' | null;
  baseYarnHex: string;
  widthCm: number;
  heightCm: number;
  motifCount: number;
  stripeCount: number;
  version: number;
  createdAt: string;
  updatedAt: string;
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
  garmentCount: number;
  totalStitches: number;
  colorsUsed: number;
  parts: ProjectSummaryPart[];
  garments: ProjectGarmentView[];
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
  garmentCount: number;
  totalStitches: number;
  colorsUsed: number;
  parts: ProjectPartView[];
  garments: ProjectGarmentView[];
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
  parts?: ProjectPartInput[];
  garmentIds?: string[];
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
  inviteRequired?: boolean;
  passwordResetEmailEnabled?: boolean;
  user: AuthUser | null;
}

export interface ApiKeySummary {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  chartIds: string[] | null;
  clientId?: string | null;
  expiresAt: string | null;
  expired: boolean;
  createdAt: string;
  lastUsedAt: string | null;
  lastUsedIp: string | null;
  lastUsedUserAgent: string | null;
}

export interface ConnectedClient {
  id: string;
  name: string;
  clientName: string | null;
  clientVersion: string | null;
  scopes: string[];
  chartIds: string[] | null;
  createdAt: string;
  lastSeenAt: string | null;
  accessPrefix: string | null;
  accessExpiresAt: string | null;
  lastUsedIp: string | null;
  lastUsedUserAgent: string | null;
}

export interface DeviceLookup {
  userCode: string;
  clientName: string;
  clientVersion: string | null;
  scopes: string[];
  chartIds: string[] | null;
  expiresAt: string;
  status: 'pending' | 'approved' | 'denied' | 'expired' | 'consumed';
}

export interface DraftSummary {
  id: string;
  chartId: string;
  name: string;
  baseVersion: number;
  version: number;
  status: 'open' | 'merged';
  actor: string | null;
  source: string | null;
  createdAt: string;
  updatedAt: string;
  mergedAt: string | null;
  mergedVersion: number | null;
  diffSummary: string | null;
  changedCellsCount: number | null;
}

export interface DraftDetail extends DraftSummary {
  doc: ChartRecord;
  currentChartVersion: number;
  diff: ChartDiff;
  baseDiff: ChartDiff | null;
}

export interface ApiKeyActivity {
  id: number;
  method: string;
  path: string;
  status: number | null;
  ip: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface TrashChart extends ChartSummary {
  deletedAt: string | null;
}

export interface TrashProject {
  id: string;
  title: string;
  craft: string;
  version: number;
  partCount: number;
  deletedAt: string | null;
  updatedAt: string;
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
  gridColor?: string;
  gridContrast?: boolean;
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

export class ApiError extends Error {
  status: number;
  code?: string;
  data: any;
  constructor(message: string, status: number, data: any = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = data && typeof data === 'object' ? data.code : undefined;
    this.data = data;
  }
}

export function isVersionConflict(err: unknown): err is ApiError {
  return err instanceof ApiError && (err.status === 409 || err.code === 'VERSION_CONFLICT');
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
    throw new ApiError(msg, res.status, data);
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
  register: (input: { email: string; password: string; name?: string; inviteCode?: string }) =>
    request<{ ok: true; message: string }>('/auth/register', withJson('POST', input)),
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
  createApiKey: (
    input?: string | { name?: string; scopes?: string[]; chartIds?: string[] | null; expiresInDays?: number | null },
  ) => {
    const body = typeof input === 'string' ? { name: input } : (input ?? {});
    return request<{ key: string; apiKey: ApiKeySummary }>('/auth/api-keys', withJson('POST', body));
  },
  rotateApiKey: (id: string, expiresInDays?: number | null) =>
    request<{ key: string; apiKey: ApiKeySummary }>(`/auth/api-keys/${id}/rotate`, withJson('POST', expiresInDays === undefined ? {} : { expiresInDays })),
  revokeApiKey: (id: string) => request<{ ok: true; id: string }>(`/auth/api-keys/${id}`, { method: 'DELETE' }),
  revokeAllApiKeys: () => request<{ ok: true; revoked: number }>('/auth/api-keys/revoke-all', { method: 'POST' }),
  apiKeyActivity: (id: string) => request<{ activities: ApiKeyActivity[] }>(`/auth/api-keys/${id}/activity`),
  listConnectedClients: () => request<{ clients: ConnectedClient[] }>('/auth/clients'),
  revokeConnectedClient: (id: string) => request<{ ok: true; id: string }>(`/auth/clients/${id}`, { method: 'DELETE' }),
  revokeAllConnectedClients: () => request<{ ok: true; revoked: number }>('/auth/clients/revoke-all', { method: 'POST' }),
  lookupDeviceCode: (code: string) => request<DeviceLookup>(`/auth/device/lookup?code=${encodeURIComponent(code)}`),
  approveDeviceCode: (userCode: string, opts?: { scopes?: string[]; chartIds?: string[] | null }) =>
    request<DeviceLookup>('/auth/device/approve', withJson('POST', { userCode, ...(opts ?? {}) })),
  denyDeviceCode: (userCode: string) => request<{ ok: true }>('/auth/device/deny', withJson('POST', { userCode })),

  listCrafts: async () => {
    const { data, error, status } = await getEdenClient().api.crafts.get();
    if (!data || !('crafts' in data)) {
      throw new ApiError(`Could not load crafts (${status}).`, status, error);
    }
    return data;
  },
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
  patchChart: (
    id: string,
    patch: { title?: string; gauge?: GaugeSpec | null; pattern?: PatternSettings | null; activeLayerId?: string },
    expectedVersion: number,
  ) => request<ChartRecord>(`/charts/${id}`, withJson('PATCH', { ...patch, expectedVersion })),
  deleteChart: (id: string, expectedVersion: number) =>
    request<{ ok: true; id: string; trashed?: boolean }>(`/charts/${id}?expectedVersion=${expectedVersion}`, { method: 'DELETE' }),
  ops: (id: string, ops: ChartOp[], note: string | undefined, expectedVersion: number) =>
    request<{ chart: ChartRecord; applied: number }>(`/charts/${id}/ops`, withJson('POST', { ops, note, expectedVersion })),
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
    expectedVersion: number,
  ) => request<ChartRecord>(`/charts/${id}/state`, withJson('PUT', { ...state, expectedVersion })),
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
  listGarments: () => request<{ garments: Array<GarmentSummary & { version: number }> }>('/garments'),
  getGarment: (id: string) => request<GarmentRecord & { version: number }>(`/garments/${id}`),
  createGarment: (input: { title?: string; garment?: GarmentType | 'cardigan'; state?: GarmentLayoutState; fromChartId?: string }) =>
    request<GarmentRecord & { version: number }>('/garments', withJson('POST', input)),
  updateGarment: (id: string, patch: { title?: string; state?: GarmentLayoutState }, expectedVersion: number) =>
    request<GarmentRecord & { version: number }>(`/garments/${id}`, withJson('PATCH', { ...patch, expectedVersion })),
  duplicateGarment: (id: string) =>
    request<GarmentRecord & { version: number }>(`/garments/${id}/duplicate`, { method: 'POST' }),
  deleteGarment: (id: string, expectedVersion: number) =>
    request<{ ok: true; id: string }>(`/garments/${id}?expectedVersion=${expectedVersion}`, { method: 'DELETE' }),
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
      baseVersion?: number;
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
  restore: (id: string, version: number, expectedVersion: number) =>
    request<ChartRecord>(`/charts/${id}/restore/${version}?expectedVersion=${expectedVersion}`, { method: 'POST' }),

  listProjects: () => request<{ projects: ProjectSummary[] }>('/projects'),
  getProject: (id: string) => request<ProjectView>(`/projects/${id}`),
  createProject: (input: CreateProjectRequest) => request<ProjectView>('/projects', withJson('POST', input)),
  patchProject: (id: string, patch: { title?: string; gauge?: GaugeSpec | null }, expectedVersion: number) =>
    request<ProjectView>(`/projects/${id}`, withJson('PATCH', { ...patch, expectedVersion })),
  deleteProject: (id: string, opts: { keepCharts?: boolean } | undefined, expectedVersion: number) => {
    const params = new URLSearchParams();
    if (opts?.keepCharts) params.set('keepCharts', '1');
    params.set('expectedVersion', String(expectedVersion));
    return request<{ ok: true; id: string; deletedCharts: string[]; trashed?: boolean }>(`/projects/${id}?${params}`, { method: 'DELETE' });
  },
  projectOps: (id: string, ops: ProjectOp[], note: string | undefined, expectedVersion: number) =>
    request<ProjectOpResult>(`/projects/${id}/ops`, withJson('POST', { ops, note, expectedVersion })),
  addProjectPart: (
    projectId: string,
    input: ProjectPartInput,
    expectedVersion: number,
  ) => request<ProjectView>(`/projects/${projectId}/parts`, withJson('POST', { ...input, expectedVersion })),
  patchProjectPart: (
    projectId: string,
    chartId: string,
    patch: { label?: string; placement?: Partial<ProjectPartPlacement> },
    expectedVersion: number,
  ) => request<ProjectView>(`/projects/${projectId}/parts/${chartId}`, withJson('PATCH', { ...patch, expectedVersion })),
  removeProjectPart: (projectId: string, chartId: string, opts: { deleteChart?: boolean } | undefined, expectedVersion: number) => {
    const params = new URLSearchParams();
    if (opts?.deleteChart) params.set('deleteChart', '1');
    params.set('expectedVersion', String(expectedVersion));
    return request<ProjectView>(`/projects/${projectId}/parts/${chartId}?${params}`, { method: 'DELETE' });
  },
  addProjectGarment: (projectId: string, garmentId: string, expectedVersion: number) =>
    request<ProjectView>(`/projects/${projectId}/garments`, withJson('POST', { garmentId, expectedVersion })),
  removeProjectGarment: (projectId: string, garmentId: string, expectedVersion: number) =>
    request<ProjectView>(
      `/projects/${projectId}/garments/${encodeURIComponent(garmentId)}?expectedVersion=${expectedVersion}`,
      { method: 'DELETE' },
    ),
  listDrafts: (chartId: string, includeClosed = false) =>
    request<{ drafts: DraftSummary[] }>(`/charts/${chartId}/drafts${includeClosed ? '?includeClosed=1' : ''}`),
  createDraft: (chartId: string, input?: { name?: string; fromVersion?: number }) =>
    request<DraftDetail>(`/charts/${chartId}/drafts`, withJson('POST', input ?? {})),
  getDraft: (id: string) => request<DraftDetail>(`/drafts/${id}`),
  getDraftDiff: (id: string, against: 'current' | 'base' = 'current') =>
    request<{
      chartId: string;
      baseVersion: number;
      draftVersion: number;
      currentChartVersion: number;
      against: 'current' | 'base';
      diff: ChartDiff;
    }>(`/drafts/${id}/diff${against === 'base' ? '?against=base' : ''}`),
  draftOps: (id: string, ops: ChartOp[], note: string | undefined, expectedVersion: number) =>
    request<{ draft: DraftDetail; applied: number }>(`/drafts/${id}/ops`, withJson('POST', { ops, note, expectedVersion })),
  mergeDraft: (id: string, input: { draftVersion: number; chartVersion: number; note?: string }) =>
    request<{ ok: true; chart: ChartRecord; draft: DraftDetail }>(`/drafts/${id}/merge`, withJson('POST', input)),
  discardDraft: (id: string) => request<{ ok: true; id: string }>(`/drafts/${id}`, { method: 'DELETE' }),
  listTrash: () => request<{ charts: TrashChart[]; projects: TrashProject[] }>('/trash'),
  restoreTrashChart: (id: string) => request<ChartRecord>(`/trash/charts/${id}/restore`, { method: 'POST' }),
  purgeTrashChart: (id: string) => request<{ ok: true; id: string }>(`/trash/charts/${id}`, { method: 'DELETE' }),
  restoreTrashProject: (id: string) => request<ProjectView>(`/trash/projects/${id}/restore`, { method: 'POST' }),
  purgeTrashProject: (id: string) => request<{ ok: true; id: string }>(`/trash/projects/${id}`, { method: 'DELETE' }),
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
  if (opts.gridColor !== undefined) params.set('gridColor', opts.gridColor);
  if (opts.gridContrast !== undefined) params.set('gridContrast', opts.gridContrast ? '1' : '0');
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

export function draftRenderUrl(id: string, opts: RenderUrlOptions = {}): string {
  const params = new URLSearchParams();
  if (opts.format) params.set('format', opts.format);
  if (opts.cellSize !== undefined) params.set('cellSize', String(opts.cellSize));
  if (opts.grid !== undefined) params.set('grid', opts.grid ? '1' : '0');
  if (opts.symbols !== undefined) params.set('symbols', opts.symbols ? '1' : '0');
  if (opts.numbers !== undefined) params.set('numbers', opts.numbers ? '1' : '0');
  if (opts.legend !== undefined) params.set('legend', opts.legend ? '1' : '0');
  if (opts.title !== undefined) params.set('title', opts.title ? '1' : '0');
  const qs = params.toString();
  return `/api/drafts/${id}/render${qs ? `?${qs}` : ''}`;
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

export interface GarmentRenderUrlOptions {
  format?: 'png' | 'svg';
  view?: 'mockup' | 'schematic' | 'flat';
  width?: number;
  cellSize?: number;
  grid?: boolean;
  numbers?: boolean;
  legend?: boolean;
  title?: boolean;
  download?: boolean;
  /** Cache-busting version query parameter (e.g. garment version number). */
  v?: number;
}

export function garmentRenderUrl(id: string, opts: GarmentRenderUrlOptions = {}): string {
  const params = new URLSearchParams();
  if (opts.format) params.set('format', opts.format);
  if (opts.view) params.set('view', opts.view);
  if (opts.width !== undefined) params.set('width', String(opts.width));
  if (opts.cellSize !== undefined) params.set('cellSize', String(opts.cellSize));
  if (opts.grid !== undefined) params.set('grid', opts.grid ? '1' : '0');
  if (opts.numbers !== undefined) params.set('numbers', opts.numbers ? '1' : '0');
  if (opts.legend !== undefined) params.set('legend', opts.legend ? '1' : '0');
  if (opts.title !== undefined) params.set('title', opts.title ? '1' : '0');
  if (opts.download) params.set('download', '1');
  if (opts.v !== undefined) params.set('v', String(opts.v));
  const qs = params.toString();
  return `/api/garments/${id}/render${qs ? `?${qs}` : ''}`;
}

