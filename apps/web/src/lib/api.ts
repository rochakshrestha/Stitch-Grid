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

async function unwrapEden<T>(
  call: Promise<{ data: unknown; error: { status: unknown; value: unknown } | null; status: number }>,
  opts?: { isAuth?: boolean },
): Promise<T> {
  let res: { data: unknown; error: { status: unknown; value: unknown } | null; status: number };
  try {
    res = await call;
  } catch {
    throw new Error('Cannot reach the StitchGrid API. Is the API server running on port 3001?');
  }
  if (res.error || res.data === null || res.data === undefined) {
    const status = Number(res.error?.status ?? res.status) || 500;
    const payload = res.error?.value ?? null;
    if (status === 401 && !opts?.isAuth && typeof window !== 'undefined') {
      window.dispatchEvent(new Event('stitchgrid:unauthorized'));
    }
    const msg =
      payload && typeof payload === 'object' && 'error' in payload && typeof (payload as { error?: unknown }).error === 'string'
        ? (payload as { error: string }).error
        : `Request failed (${status})`;
    throw new ApiError(msg, status, payload);
  }
  if (
    typeof res.data === 'object' &&
    res.data !== null &&
    'error' in res.data &&
    typeof (res.data as { error?: unknown }).error === 'string' &&
    res.status >= 400
  ) {
    if (res.status === 401 && !opts?.isAuth && typeof window !== 'undefined') {
      window.dispatchEvent(new Event('stitchgrid:unauthorized'));
    }
    throw new ApiError((res.data as { error: string }).error, res.status, res.data);
  }
  return res.data as T;
}

export const api = {
  me: () => unwrapEden<AuthMe>(getEdenClient().api.auth.me.get(), { isAuth: true }),
  login: (input: { email: string; password: string }) =>
    unwrapEden<{ user: AuthUser; expiresAt: string }>(getEdenClient().api.auth.login.post(input), { isAuth: true }),
  register: (input: { email: string; password: string; name?: string; inviteCode?: string }) =>
    unwrapEden<{ ok: true; message: string }>(getEdenClient().api.auth.register.post(input), { isAuth: true }),
  logout: () => unwrapEden<{ ok: true }>(getEdenClient().api.auth.logout.post(), { isAuth: true }),
  updateProfile: (input: { name?: string | null }) =>
    unwrapEden<{ user: AuthUser }>(getEdenClient().api.auth.me.patch(input), { isAuth: true }),
  changePassword: (input: { currentPassword: string; newPassword: string }) =>
    unwrapEden<{ ok: true; user: AuthUser }>(
      getEdenClient().api.auth['change-password'].post(input),
      { isAuth: true },
    ),
  forgotPassword: (email: string) =>
    unwrapEden<{ ok: true; mode: 'email' | 'manual'; message: string }>(
      getEdenClient().api.auth['forgot-password'].post({ email }),
      { isAuth: true },
    ),
  resetPassword: (input: { token: string; password: string }) =>
    unwrapEden<{ ok: true; user: AuthUser; expiresAt: string }>(
      getEdenClient().api.auth['reset-password'].post(input),
      { isAuth: true },
    ),
  listApiKeys: () =>
    unwrapEden<{ apiKeys: ApiKeySummary[] }>(getEdenClient().api.auth['api-keys'].get(), { isAuth: true }),
  createApiKey: (
    input?: string | { name?: string; scopes?: string[]; chartIds?: string[] | null; expiresInDays?: number | null },
  ) => {
    const body = typeof input === 'string' ? { name: input } : (input ?? {});
    return unwrapEden<{ key: string; apiKey: ApiKeySummary }>(
      getEdenClient().api.auth['api-keys'].post(body),
      { isAuth: true },
    );
  },
  rotateApiKey: (id: string, expiresInDays?: number | null) =>
    unwrapEden<{ key: string; apiKey: ApiKeySummary }>(
      getEdenClient().api.auth['api-keys']({ id }).rotate.post(expiresInDays === undefined ? {} : { expiresInDays }),
      { isAuth: true },
    ),
  revokeApiKey: (id: string) =>
    unwrapEden<{ ok: true; id: string }>(getEdenClient().api.auth['api-keys']({ id }).delete(), { isAuth: true }),
  revokeAllApiKeys: () =>
    unwrapEden<{ ok: true; revoked: number }>(
      getEdenClient().api.auth['api-keys']['revoke-all'].post(),
      { isAuth: true },
    ),
  apiKeyActivity: (id: string) =>
    unwrapEden<{ activities: ApiKeyActivity[] }>(
      getEdenClient().api.auth['api-keys']({ id }).activity.get({ query: {} }),
      { isAuth: true },
    ),
  listConnectedClients: () =>
    unwrapEden<{ clients: ConnectedClient[] }>(getEdenClient().api.auth.clients.get(), { isAuth: true }),
  revokeConnectedClient: (id: string) =>
    unwrapEden<{ ok: true; id: string }>(getEdenClient().api.auth.clients({ id }).delete(), { isAuth: true }),
  revokeAllConnectedClients: () =>
    unwrapEden<{ ok: true; revoked: number }>(
      getEdenClient().api.auth.clients['revoke-all'].post(),
      { isAuth: true },
    ),
  lookupDeviceCode: (code: string) =>
    unwrapEden<DeviceLookup>(getEdenClient().api.auth.device.lookup.get({ query: { code } }), { isAuth: true }),
  approveDeviceCode: (userCode: string, opts?: { scopes?: string[]; chartIds?: string[] | null }) =>
    unwrapEden<DeviceLookup>(
      getEdenClient().api.auth.device.approve.post({ userCode, ...(opts ?? {}) }),
      { isAuth: true },
    ),
  denyDeviceCode: (userCode: string) =>
    unwrapEden<{ ok: true }>(getEdenClient().api.auth.device.deny.post({ userCode }), { isAuth: true }),

  listCrafts: () =>
    unwrapEden<{ crafts: CraftDef[] }>(getEdenClient().api.crafts.get()),
  listCharts: () =>
    unwrapEden<{ charts: ChartSummary[] }>(getEdenClient().api.charts.get()),
  createChart: (input: CreateChartRequest) =>
    unwrapEden<ChartRecord>(getEdenClient().api.charts.post(input)),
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
    unwrapEden<ChartRecord & { qr: { content: string; version: number; modules: number; moduleSize: number; quietZone: number; errorCorrection: string } }>(
      getEdenClient().api.charts.qr.post(input),
    ),
  getChart: (id: string) =>
    unwrapEden<ChartRecord>(getEdenClient().api.charts({ id }).get({ query: {} })),
  patchChart: (
    id: string,
    patch: { title?: string; gauge?: GaugeSpec | null; pattern?: PatternSettings | null; activeLayerId?: string },
    expectedVersion: number,
  ) =>
    unwrapEden<ChartRecord>(getEdenClient().api.charts({ id }).patch({ ...patch, expectedVersion })),
  deleteChart: (id: string, expectedVersion: number) =>
    unwrapEden<{ ok: true; id: string; trashed?: boolean }>(
      getEdenClient().api.charts({ id }).delete(undefined, { query: { expectedVersion: String(expectedVersion) } }),
    ),
  ops: (id: string, ops: ChartOp[], note: string | undefined, expectedVersion: number) =>
    unwrapEden<{ chart: ChartRecord; applied: number }>(
      getEdenClient().api.charts({ id }).ops.post({ ops, note, expectedVersion }),
    ),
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
  ) =>
    unwrapEden<ChartRecord>(getEdenClient().api.charts({ id }).state.put({ ...state, expectedVersion })),
  instructions: (id: string) =>
    unwrapEden<Instructions>(getEdenClient().api.charts({ id }).instructions.get({ query: { format: 'json' } })),
  checkPattern: (id: string) =>
    unwrapEden<PatternCheckResult>(getEdenClient().api.charts({ id }).check.get()),
  getProgress: (id: string) =>
    unwrapEden<{ chartId: string; state: ChartProgress; updatedAt: string | null }>(
      getEdenClient().api.charts({ id }).progress.get(),
    ),
  saveProgress: (id: string, state: ChartProgress) =>
    unwrapEden<{ chartId: string; state: ChartProgress; updatedAt: string }>(
      getEdenClient().api.charts({ id }).progress.put(state),
    ),
  getGarmentLayout: (id: string) =>
    unwrapEden<{ chartId: string; state: GarmentLayoutState | null; updatedAt: string | null }>(
      getEdenClient().api.charts({ id }).garment.get(),
    ),
  saveGarmentLayout: (id: string, state: GarmentLayoutState) =>
    unwrapEden<{ chartId: string; state: GarmentLayoutState; updatedAt: string }>(
      getEdenClient().api.charts({ id }).garment.put(state),
    ),
  listGarments: () =>
    unwrapEden<{ garments: Array<GarmentSummary & { version: number }> }>(getEdenClient().api.garments.get()),
  getGarment: (id: string) =>
    unwrapEden<GarmentRecord & { version: number }>(getEdenClient().api.garments({ id }).get()),
  createGarment: (input: { title?: string; garment?: GarmentType | 'cardigan'; state?: GarmentLayoutState; fromChartId?: string }) =>
    unwrapEden<GarmentRecord & { version: number }>(getEdenClient().api.garments.post(input)),
  updateGarment: (id: string, patch: { title?: string; state?: GarmentLayoutState }, expectedVersion: number) =>
    unwrapEden<GarmentRecord & { version: number }>(
      getEdenClient().api.garments({ id }).patch({ ...patch, expectedVersion }),
    ),
  duplicateGarment: (id: string) =>
    unwrapEden<GarmentRecord & { version: number }>(getEdenClient().api.garments({ id }).duplicate.post()),
  deleteGarment: (id: string, expectedVersion: number) =>
    unwrapEden<{ ok: true; id: string }>(
      getEdenClient().api.garments({ id }).delete(undefined, { query: { expectedVersion: String(expectedVersion) } }),
    ),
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
    unwrapEden<{
      summary: string;
      changes: string[];
      layout: GarmentLayoutState;
      skippedLockedIds: string[];
    }>(getEdenClient().api['garment-studio']['ai-fit'].post(input)),
  chartAiEdit: (id: string, input: { prompt: string; activeColorId?: string }) =>
    unwrapEden<{
      summary: string;
      changes: string[];
      ops: ChartOp[];
      baseVersion?: number;
    }>(getEdenClient().api.charts({ id })['ai-edit'].post(input)),
  getKnitCalibration: () =>
    unwrapEden<{ profile: KnitCalibrationProfile; samples: KnitSampleRecord[] }>(
      getEdenClient().api['knit-calibration'].get(),
    ),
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
    unwrapEden<{ sample: KnitSampleRecord; profile: KnitCalibrationProfile; samples: KnitSampleRecord[] }>(
      getEdenClient().api['knit-calibration'].samples({ id }).patch(patch),
    ),
  deleteKnitSample: (id: string) =>
    unwrapEden<{ ok: true; id: string; profile: KnitCalibrationProfile; samples: KnitSampleRecord[] }>(
      getEdenClient().api['knit-calibration'].samples({ id }).delete(),
    ),
  updateKnitCalibration: (input: { mode?: 'default' | 'calibrated'; params?: Partial<KnitShaderParams>; retrain?: boolean }) =>
    unwrapEden<{ profile: KnitCalibrationProfile; samples: KnitSampleRecord[] }>(
      getEdenClient().api['knit-calibration'].put(input),
    ),
  resetKnitCalibration: () =>
    unwrapEden<{ profile: KnitCalibrationProfile; samples: KnitSampleRecord[] }>(
      getEdenClient().api['knit-calibration'].reset.post(),
    ),
  systemStatus: () =>
    unwrapEden<SystemStatus>(getEdenClient().api.system.status.get()),
  listGaugePresets: () =>
    unwrapEden<{ presets: GaugePresetRecord[] }>(getEdenClient().api['gauge-presets'].get()),
  createGaugePreset: (input: { name: string; swatchWidthCm: number; swatchHeightCm: number; stitches: number; rows: number }) =>
    unwrapEden<GaugePresetRecord>(getEdenClient().api['gauge-presets'].post(input)),
  updateGaugePreset: (
    id: string,
    patch: { name?: string; swatchWidthCm?: number; swatchHeightCm?: number; stitches?: number; rows?: number },
  ) => unwrapEden<GaugePresetRecord>(getEdenClient().api['gauge-presets']({ id }).patch(patch)),
  deleteGaugePreset: (id: string) =>
    unwrapEden<{ ok: true; id: string }>(getEdenClient().api['gauge-presets']({ id }).delete()),
  versions: (id: string) =>
    unwrapEden<{ versions: VersionSummary[] }>(getEdenClient().api.charts({ id }).versions.get()),
  restore: (id: string, version: number, expectedVersion: number) =>
    unwrapEden<ChartRecord>(
      getEdenClient().api.charts({ id }).restore({ version: String(version) }).post(
        undefined,
        { query: { expectedVersion: String(expectedVersion) } },
      ),
    ),

  listProjects: () =>
    unwrapEden<{ projects: ProjectSummary[] }>(getEdenClient().api.projects.get()),
  getProject: (id: string) =>
    unwrapEden<ProjectView>(getEdenClient().api.projects({ id }).get()),
  createProject: (input: CreateProjectRequest) =>
    unwrapEden<ProjectView>(getEdenClient().api.projects.post(input)),
  patchProject: (id: string, patch: { title?: string; gauge?: GaugeSpec | null }, expectedVersion: number) =>
    unwrapEden<ProjectView>(getEdenClient().api.projects({ id }).patch({ ...patch, expectedVersion })),
  deleteProject: (id: string, opts: { keepCharts?: boolean } | undefined, expectedVersion: number) =>
    unwrapEden<{ ok: true; id: string; deletedCharts: string[]; trashed?: boolean }>(
      getEdenClient().api.projects({ id }).delete(undefined, {
        query: {
          ...(opts?.keepCharts ? { keepCharts: '1' } : {}),
          expectedVersion: String(expectedVersion),
        },
      }),
    ),
  projectOps: (id: string, ops: ProjectOp[], note: string | undefined, expectedVersion: number) =>
    unwrapEden<ProjectOpResult>(
      getEdenClient().api.projects({ id }).ops.post({ ops, note, expectedVersion }),
    ),
  addProjectPart: (
    projectId: string,
    input: ProjectPartInput,
    expectedVersion: number,
  ) =>
    unwrapEden<ProjectView>(
      getEdenClient().api.projects({ id: projectId }).parts.post({ ...input, expectedVersion }),
    ),
  patchProjectPart: (
    projectId: string,
    chartId: string,
    patch: { label?: string; placement?: Partial<ProjectPartPlacement> },
    expectedVersion: number,
  ) =>
    unwrapEden<ProjectView>(
      getEdenClient().api.projects({ id: projectId }).parts({ chartId }).patch({ ...patch, expectedVersion }),
    ),
  removeProjectPart: (projectId: string, chartId: string, opts: { deleteChart?: boolean } | undefined, expectedVersion: number) =>
    unwrapEden<ProjectView>(
      getEdenClient().api.projects({ id: projectId }).parts({ chartId }).delete(undefined, {
        query: {
          ...(opts?.deleteChart ? { deleteChart: '1' } : {}),
          expectedVersion: String(expectedVersion),
        },
      }),
    ),
  addProjectGarment: (projectId: string, garmentId: string, expectedVersion: number) =>
    unwrapEden<ProjectView>(
      getEdenClient().api.projects({ id: projectId }).garments.post({ garmentId, expectedVersion }),
    ),
  removeProjectGarment: (projectId: string, garmentId: string, expectedVersion: number) =>
    unwrapEden<ProjectView>(
      getEdenClient().api.projects({ id: projectId }).garments({ garmentId }).delete(undefined, {
        query: { expectedVersion: String(expectedVersion) },
      }),
    ),
  listDrafts: (chartId: string, includeClosed = false) =>
    unwrapEden<{ drafts: DraftSummary[] }>(
      getEdenClient().api.charts({ id: chartId }).drafts.get(
        includeClosed ? { query: { includeClosed: '1' } } : { query: {} },
      ),
    ),
  createDraft: (chartId: string, input?: { name?: string; fromVersion?: number }) =>
    unwrapEden<DraftDetail>(getEdenClient().api.charts({ id: chartId }).drafts.post(input ?? {})),
  getDraft: (id: string) =>
    unwrapEden<DraftDetail>(getEdenClient().api.drafts({ id }).get()),
  getDraftDiff: (id: string, against: 'current' | 'base' = 'current') =>
    unwrapEden<{
      chartId: string;
      baseVersion: number;
      draftVersion: number;
      currentChartVersion: number;
      against: 'current' | 'base';
      diff: ChartDiff;
    }>(
      getEdenClient().api.drafts({ id }).diff.get(
        against === 'base' ? { query: { against: 'base' } } : { query: {} },
      ),
    ),
  draftOps: (id: string, ops: ChartOp[], note: string | undefined, expectedVersion: number) =>
    unwrapEden<{ draft: DraftDetail; applied: number }>(
      getEdenClient().api.drafts({ id }).ops.post({ ops, note, expectedVersion }),
    ),
  mergeDraft: (id: string, input: { draftVersion: number; chartVersion: number; note?: string }) =>
    unwrapEden<{ ok: true; chart: ChartRecord; draft: DraftDetail }>(
      getEdenClient().api.drafts({ id }).merge.post(input),
    ),
  discardDraft: (id: string) =>
    unwrapEden<{ ok: true; id: string }>(getEdenClient().api.drafts({ id }).delete()),
  listTrash: () =>
    unwrapEden<{ charts: TrashChart[]; projects: TrashProject[] }>(getEdenClient().api.trash.get()),
  restoreTrashChart: (id: string) =>
    unwrapEden<ChartRecord>(getEdenClient().api.trash.charts({ id }).restore.post()),
  purgeTrashChart: (id: string) =>
    unwrapEden<{ ok: true; id: string }>(getEdenClient().api.trash.charts({ id }).delete()),
  restoreTrashProject: (id: string) =>
    unwrapEden<ProjectView>(getEdenClient().api.trash.projects({ id }).restore.post()),
  purgeTrashProject: (id: string) =>
    unwrapEden<{ ok: true; id: string }>(getEdenClient().api.trash.projects({ id }).delete()),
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

