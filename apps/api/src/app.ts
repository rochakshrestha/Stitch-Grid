import { Elysia, t } from 'elysia';
import { cors } from '@elysiajs/cors';
import { swagger } from '@elysiajs/swagger';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, resolve, sep } from 'node:path';
import { and, asc, eq } from 'drizzle-orm';
import {
  CRAFT_LIST,
  CRAFTS,
  ChartError,
  GARMENT_LAYOUT_EXAMPLES,
  GARMENT_LAYOUT_JSON_SCHEMA,
  GARMENT_LAYOUT_SCHEMA_VERSION,
  GARMENT_SIZE_PRESETS,
  LIMITS,
  analyzeImage,
  applyOps,
  buildGarmentExport,
  chartToAscii,
  chartToRleRows,
  chartToSymbolRows,
  checkPattern,
  detectRepeatsInChart,
  planRepeatSplit,
  composeGarmentCore,
  computeStats,
  createChartDoc,
  createQrChartDoc,
  cropRgba,
  detectParts,
  dryRunChartOps,
  finishedSizeForGrid,
  fitGarmentDeterministic,
  garmentExportToCsv,
  garmentInstructionsToMarkdown,
  garmentInstructionsToText,
  generateGarmentInstructions,
  normalizeHex,
  normalizePattern,
  generateInstructions,
  instructionsToMarkdown,
  instructionsToText,
  isCraftId,
  pageLabelOf,
  planPages,
  renderChartOfflineHTML,
  renderChartPDF,
  renderGarmentOfflineHTML,
  renderGarmentSVG,
  slugify,
  type ChartDoc,
  type ChartOp,
  type CraftId,
  type DeterministicFitInput,
  type GarmentRenderView,
  type GarmentSourceChart,
  type PaletteInputColor,
} from '@stitchgrid/core';
import { renderChartPNG, renderChartSVG, renderGarmentPNG, renderProjectPNG, type RenderOptions } from '@stitchgrid/core/render';
import { renderChartDOCX, renderChartXLSX } from '@stitchgrid/core/office';
import { renderProjectSVG } from '@stitchgrid/core';
import { createDb } from './db/client.ts';
import { apiKeys, chartDrafts, connectedClients, gaugePresets, projectParts, projects as projectsTable, sessions } from './db/schema.ts';
import * as auth from './auth.ts';
import * as charts from './charts.ts';
import * as garments from './garments.ts';
import * as garmentAiFit from './garmentAiFit.ts';
import * as chartAiEdit from './chartAiEdit.ts';
import * as knitCalibration from './knitCalibration.ts';
import * as projects from './projects.ts';
import * as drafts from './drafts.ts';
import { agentGuide } from './agent-guide.ts';
import { analyzeImportRequest, analyzePartRegion, IMPORT_FIELDS_DOC } from './image-import.ts';
import { handleMcpHttpRequest } from '../../mcp/src/http.ts';
import { loadEmailConfig, sendEmail } from './email.ts';
import { loadS3BackupConfig, runS3Backup } from './backup.ts';
import { createZip } from './zip.ts';

export interface ApiOptions {
  /** Path to the SQLite file, or ':memory:'. Defaults to STITCHGRID_DB or ./data/stitchgrid.sqlite */
  dbPath?: string;
  /** Serve the built web app from apps/web/dist when present (default true). */
  serveWeb?: boolean;
  /** Session lifetime in days. Defaults to STITCHGRID_SESSION_DAYS or 30. */
  sessionTtlDays?: number;
  /** Secure flag on the session cookie. Defaults to STITCHGRID_COOKIE_SECURE or HTTPS / NODE_ENV === 'production'. */
  cookieSecure?: boolean;
  /** Require sign-in for private workspace access. Defaults to STITCHGRID_AUTH_ENABLED or true. */
  authEnabled?: boolean;
  /** Allow new users to register accounts. Defaults to STITCHGRID_ALLOW_SIGNUP or true. */
  allowSignup?: boolean;
  /** Optional invite code required for registration. Defaults to STITCHGRID_INVITE_CODE. */
  inviteCode?: string;
  /** Override auth rate limits (mainly useful for tests). */
  authLimits?: { loginMax?: number; registerMax?: number; windowMs?: number };
  /** Max requests per minute per API key (default STITCHGRID_API_KEY_RATE_LIMIT or 240). */
  apiKeyRatePerMinute?: number;
  /** Max session-authenticated AI requests per minute (default STITCHGRID_AI_SESSION_RATE_LIMIT or 20). */
  aiSessionRatePerMinute?: number;
}

const DEFAULT_DB = resolve(import.meta.dir, '../../../data/stitchgrid.sqlite');

const paletteInput = t.Optional(
  t.Array(
    t.Object({
      id: t.Optional(t.String()),
      name: t.String(),
      hex: t.String(),
      symbol: t.Optional(t.String()),
      stitch: t.Optional(t.Any({ description: 'Optional stitch metadata { code, label?, consumes?, produces?, noStitch? } for knitting/crochet charts' })),
    }),
  ),
);

function parseBool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;
  if (/^(1|true|yes|on)$/i.test(value)) return true;
  if (/^(0|false|no|off)$/i.test(value)) return false;
  return fallback;
}

function secretsEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

function parseOptionalBool(value: string | undefined): boolean | undefined {
  if (value === undefined || value === '') return undefined;
  const trimmed = value.trim();
  if (/^(1|true|yes|on)$/i.test(trimmed)) return true;
  if (/^(0|false|no|off)$/i.test(trimmed)) return false;
  return undefined;
}

function parseCellSize(value: string | undefined, fallback = 28): number {
  const n = Number.parseInt(value ?? '', 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(8, Math.min(80, n));
}

function parseFloatInRange(value: string | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || value === '') return fallback;
  const n = Number.parseFloat(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function parseOptionalInt(value: string | undefined, min: number, max: number): number | undefined {
  if (value === undefined || value === '') return undefined;
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return undefined;
  return Math.max(min, Math.min(max, n));
}

function renderOptionsFromQuery(query: Record<string, string | undefined>): RenderOptions {
  return {
    cellSize: parseCellSize(query.cellSize),
    showCells: parseBool(query.cells, true),
    showGrid: parseBool(query.grid, true),
    showSymbols: query.symbols === undefined ? undefined : parseBool(query.symbols, true),
    showNumbers: parseBool(query.numbers, true),
    showLegend: parseBool(query.legend, true),
    showTitle: parseBool(query.title, false),
    borderOpacity: parseFloatInRange(query.borderOpacity, 0.55, 0, 1),
    borderWidth: parseFloatInRange(query.borderWidth, 1.5, 0, 8),
    gridOpacity: parseFloatInRange(query.gridOpacity, 1, 0, 2),
    gridColor: query.gridColor?.trim() || undefined,
    gridContrast: parseBool(query.gridContrast, false),
    startCol: parseSignedInt(query.startCol, 1, -9999, 9999),
    startRow: parseSignedInt(query.startRow, 1, -9999, 9999),
    majorEvery: parseOptionalInt(query.majorEvery, 0, 1000) ?? 10,
    minorEvery: parseOptionalInt(query.minorEvery, 0, 1000) ?? 5,
  };
}

function parseSignedInt(value: string | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || value === '') return fallback;
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sliceFromQuery(query: Record<string, string | undefined>, doc: ChartDoc): RenderOptions['slice'] | undefined {
  const parseSide = (value: string | undefined, fallback: number, min: number, max: number) => {
    if (value === undefined || value === '') return fallback;
    const n = Number.parseInt(value, 10);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  };
  const hasSlice = ['row1', 'row2', 'col1', 'col2'].some((k) => query[k] !== undefined && query[k] !== '');
  if (!hasSlice) return undefined;
  const rowStart = parseSide(query.row1, 1, 1, doc.height);
  const colStart = parseSide(query.col1, 1, 1, doc.width);
  const rowEnd = Math.max(rowStart, parseSide(query.row2, doc.height, 1, doc.height));
  const colEnd = Math.max(colStart, parseSide(query.col2, doc.width, 1, doc.width));
  return { rowStart, rowEnd, colStart, colEnd };
}

function publicBaseUrl(request: Request): string {
  const url = new URL(request.url);
  const first = (value: string | null) => value?.split(',')[0]?.trim();
  const proto = first(request.headers.get('x-forwarded-proto')) ?? url.protocol.replace(/:$/, '');
  const host = first(request.headers.get('x-forwarded-host')) ?? request.headers.get('host') ?? url.host;
  return `${proto}://${host}`;
}

function parseExpectedVersion(
  request: Request,
  bodyVal?: unknown,
  queryVal?: string,
): number | undefined {
  const fromBody = typeof bodyVal === 'number' && Number.isFinite(bodyVal) ? Math.trunc(bodyVal) : undefined;
  if (fromBody !== undefined) return fromBody;
  if (queryVal !== undefined && queryVal !== '') {
    const n = Number.parseInt(queryVal, 10);
    if (!Number.isInteger(n) || n < 1) throw new ChartError('expectedVersion must be a positive integer.');
    return n;
  }
  const header = request.headers.get('if-match');
  if (!header) return undefined;
  const cleaned = header.trim().replace(/^W\//i, '').replace(/^"+|"+$/g, '');
  if (!cleaned || cleaned === '*') return undefined;
  const parsed = Number.parseInt(cleaned, 10);
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new ChartError(`Invalid If-Match header "${header}". Send the version integer, e.g. If-Match: "3".`);
  }
  return parsed;
}

function requireExpectedVersion(
  request: Request,
  bodyVal?: unknown,
  queryVal?: string,
): number {
  const v = parseExpectedVersion(request, bodyVal, queryVal);
  if (v === undefined) throw new charts.PreconditionRequiredError();
  return v;
}

function resolveActorMeta(
  request: Request,
  authCtx: auth.AuthContext | null,
  body?: { actor?: string; source?: string; coalesce?: boolean; expectedVersion?: number },
  query?: { expectedVersion?: string },
): charts.MutationMeta {
  const sourceHeader = request.headers.get('x-source');
  const actorHeader = request.headers.get('x-actor');
  const defaultSource = authCtx?.via === 'api-key' ? 'api' : 'web';
  const defaultActor = authCtx?.via === 'api-key'
    ? (authCtx.apiKeyName || authCtx.user.name || authCtx.user.email)
    : (authCtx?.user.name || authCtx?.user.email || null);
  return {
    expectedVersion: parseExpectedVersion(request, body?.expectedVersion, query?.expectedVersion),
    actor: body?.actor ?? actorHeader ?? defaultActor,
    source: body?.source ?? sourceHeader ?? defaultSource,
    coalesce: body?.coalesce === true,
  };
}

function setEtag(set: { headers?: Record<string, string | number> }, version: number | undefined) {
  if (set.headers && typeof version === 'number') {
    set.headers['etag'] = `"${version}"`;
  }
}

function handleError(set: { status?: number | string }, err: unknown) {
  if (err instanceof auth.DeviceTokenError) {
    set.status = err.status;
    return { error: err.code, error_description: err.message };
  }
  if (err instanceof charts.PreconditionRequiredError) {
    set.status = 428;
    return { error: err.message, code: 'PRECONDITION_REQUIRED' };
  }
  if (err instanceof charts.VersionConflictError) {
    set.status = 409;
    return {
      error: err.message,
      code: 'VERSION_CONFLICT',
      expectedVersion: err.expectedVersion,
      currentVersion: err.currentVersion,
      diff: err.diff,
      latestMeta: err.latestMeta,
    };
  }
  if (err instanceof garments.GarmentValidationError) {
    set.status = err.status;
    const first = err.errors[0];
    return {
      error: err.message,
      ...(first ? { field: first.field, allowed: first.allowed, hint: first.hint } : {}),
      errors: err.errors,
    };
  }
  if (err instanceof garmentAiFit.AiFitError) {
    set.status = err.status;
    return { error: err.message };
  }
  if (err instanceof auth.AuthError) {
    set.status = err.status;
    return { error: err.message };
  }
  if (err instanceof charts.NotFoundError) {
    set.status = 404;
    return { error: err.message };
  }
  if (err instanceof ChartError) {
    set.status = 400;
    return { error: err.message };
  }
  throw err;
}

function docOf(record: charts.ChartSummary | ChartDoc): ChartDoc {
  const r = record as ChartDoc;
  return {
    id: r.id,
    title: r.title,
    craft: r.craft,
    width: r.width,
    height: r.height,
    palette: r.palette,
    cells: r.cells,
    layers: r.layers,
    layerGroups: r.layerGroups,
    activeLayerId: r.activeLayerId,
    version: r.version,
    gauge: r.gauge ?? null,
    pattern: r.pattern ?? null,
  };
}

export function createApi(opts: ApiOptions = {}) {
  const serveWeb = opts.serveWeb !== false;
  const { db, sqlite } = createDb(opts.dbPath ?? process.env.STITCHGRID_DB ?? DEFAULT_DB);
  const webDist = resolve(import.meta.dir, '../../web/dist');
  const sessionTtlDays =
    opts.sessionTtlDays ?? (Number.parseInt(process.env.STITCHGRID_SESSION_DAYS ?? '', 10) || auth.DEFAULT_SESSION_TTL_DAYS);
  const authEnabled = opts.authEnabled ?? parseBool(process.env.STITCHGRID_AUTH_ENABLED, true);
  const allowSignup = opts.allowSignup ?? parseBool(process.env.STITCHGRID_ALLOW_SIGNUP, true);
  const inviteCode = (opts.inviteCode ?? process.env.STITCHGRID_INVITE_CODE ?? '').trim();
  const emailConfig = loadEmailConfig();
  const passwordResetEmailEnabled = emailConfig.provider !== 'none';
  let lastEmailError: string | null = null;
  // Optional env-driven bootstrap user (no-op unless STITCHGRID_SEED_EMAIL & STITCHGRID_SEED_PASSWORD are set).
  void auth
    .ensureSeedUser(db)
    .then((result) => {
      if (result === 'created') {
        console.log('[stitchgrid-api] Seed user created from STITCHGRID_SEED_EMAIL.');
      }
    })
    .catch((err) => {
      console.error('[stitchgrid-api] Failed to seed user:', err instanceof Error ? err.message : 'unknown error');
    });
  // Keep sessions & reset tokens lean with an hourly sweep that does not hold the process open.
  const cleanupTimer = setInterval(() => {
    try {
      auth.pruneExpiredAuthRows(db);
    } catch {
      /* ignore if DB has been closed */
    }
  }, 60 * 60 * 1000);
  cleanupTimer.unref?.();
  // Optional scheduled S3-compatible off-site backups when S3 env vars are configured.
  const resolvedDbPath = opts.dbPath ?? process.env.STITCHGRID_DB ?? DEFAULT_DB;
  let s3BackupConfig: ReturnType<typeof loadS3BackupConfig> | null = null;
  let s3ConfigError: string | null = null;
  let lastS3BackupAt: string | null = null;
  let lastS3BackupError: string | null = null;
  try {
    s3BackupConfig = loadS3BackupConfig();
  } catch (err) {
    s3ConfigError = err instanceof Error ? err.message : 'Invalid S3 backup configuration.';
    console.error('[stitchgrid-api] S3 backup disabled due to invalid config:', s3ConfigError);
  }
  if (s3BackupConfig?.enabled && s3BackupConfig.intervalHours > 0 && resolvedDbPath !== ':memory:') {
    const activeS3Config = s3BackupConfig;
    let backupInFlight = false;
    const backupIntervalMs = Math.max(60_000, Math.round(activeS3Config.intervalHours * 60 * 60 * 1000));
    const backupTimer = setInterval(async () => {
      if (backupInFlight) return;
      backupInFlight = true;
      try {
        await runS3Backup(sqlite, activeS3Config);
        lastS3BackupAt = new Date().toISOString();
        lastS3BackupError = null;
      } catch (err) {
        lastS3BackupError = err instanceof Error ? err.message : 'Backup failed.';
        console.error('[stitchgrid-api] S3 backup failed:', lastS3BackupError);
      } finally {
        backupInFlight = false;
      }
    }, backupIntervalMs);
    backupTimer.unref?.();
  }
  const explicitCookieSecure =
    opts.cookieSecure !== undefined ? opts.cookieSecure : parseOptionalBool(process.env.STITCHGRID_COOKIE_SECURE);
  const cookieOptsFor = (request: Request) => {
    const firstProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
    const isHttps = firstProto === 'https' || request.url.startsWith('https://');
    return {
      secure: explicitCookieSecure ?? (process.env.NODE_ENV === 'production' || isHttps),
      maxAgeSeconds: Math.max(1, sessionTtlDays) * 24 * 60 * 60,
    };
  };
  const limiter = new auth.RateLimiter({
    loginMax: opts.authLimits?.loginMax ?? 10,
    registerMax: opts.authLimits?.registerMax ?? 20,
    windowMs: opts.authLimits?.windowMs ?? 15 * 60 * 1000,
  });
  const apiKeyLimiter = new auth.ApiKeyRateLimiter({
    max: opts.apiKeyRatePerMinute ?? (Number.parseInt(process.env.STITCHGRID_API_KEY_RATE_LIMIT ?? '', 10) || 240),
    windowMs: 60_000,
  });
  const aiSessionLimiter = new auth.ApiKeyRateLimiter({
    max: opts.aiSessionRatePerMinute ?? (Number.parseInt(process.env.STITCHGRID_AI_SESSION_RATE_LIMIT ?? '', 10) || 20),
    windowMs: 60_000,
  });

  // In-memory per-chart event stream (SSE) + advisory presence. Single-process only; harmless if multi-instance.
  type ChartEventPayload = {
    version: number;
    updatedAt: string;
    actor?: string | null;
    source?: string | null;
    note?: string | null;
    kind: string;
  };
  type PresenceEntry = { id: string; name: string; lastSeen: number };
  const chartListeners = new Map<string, Set<(event: string, data: string) => void>>();
  const presenceByChart = new Map<string, Map<string, PresenceEntry>>();
  const PRESENCE_TTL_MS = 45_000;
  const broadcastChart = (chartId: string, payload: ChartEventPayload) => {
    const listeners = chartListeners.get(chartId);
    if (!listeners || listeners.size === 0) return;
    const data = JSON.stringify(payload);
    for (const fn of [...listeners]) {
      try {
        fn('chart', data);
      } catch {
        /* listener closed */
      }
    }
  };
  const currentPresence = (chartId: string) => {
    const map = presenceByChart.get(chartId);
    if (!map) return [];
    const cutoff = Date.now() - PRESENCE_TTL_MS;
    for (const [key, entry] of map) {
      if (entry.lastSeen < cutoff) map.delete(key);
    }
    if (map.size === 0) presenceByChart.delete(chartId);
    return [...(presenceByChart.get(chartId)?.values() ?? [])].map((p) => ({ id: p.id, name: p.name }));
  };
  const broadcastPresence = (chartId: string) => {
    const listeners = chartListeners.get(chartId);
    if (!listeners || listeners.size === 0) return;
    const data = JSON.stringify({ participants: currentPresence(chartId) });
    for (const fn of [...listeners]) {
      try {
        fn('presence', data);
      } catch {
        /* listener closed */
      }
    }
  };
  const requireAuthCtx = (ctx: auth.AuthContext | null): auth.AuthContext => {
    if (!ctx) throw new auth.AuthError('Authentication required. Log in or send an API key via Authorization: Bearer <key>.', 401);
    return ctx;
  };
  const ownerOf = (ctx: auth.AuthContext | null): string => requireAuthCtx(ctx).user.id;

  const app = new Elysia({ name: 'stitchgrid-api' })
    .use(
      cors({
        origin: (request) => auth.isAllowedCorsOrigin(request),
        credentials: true,
        allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'If-Match', 'X-Actor', 'X-Source', 'X-Client-Id', 'X-Client-Name', 'Idempotency-Key', 'Prefer', 'Mcp-Session-Id', 'MCP-Protocol-Version', 'Last-Event-ID'],
        exposeHeaders: ['ETag', 'Retry-After', 'Mcp-Session-Id'],
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      }),
    )
    .use(
      swagger({
        path: '/docs',
        exclude: ['/', '/favicon.svg', '/garment-fit', '/beanie-design', '/llms.txt', '/agent.md', '/mcp', /^\/charts\//, /^\/make\//, /^\/assets\//],
        documentation: {
          info: {
            title: 'StitchGrid API',
            version: '0.1.0',
            description:
              'REST API for grid-based craft charts, Garment Studio layouts, multi-part projects, and agent draft branches: pixel art, cross-stitch, fuse beads, diamond painting, knitting and crochet. ' +
              'The same operations power the web studio, this API, and the **50-tool StitchGrid MCP server** (`/mcp`).\n\n' +
              '**Quick links** — Agent quickstart: [`/llms.txt`](/llms.txt) · Public overview: [`/?view=home`](/?view=home) · Web studio: [`/`](/) · Agents & MCP: [`/profile?section=agents`](/profile?section=agents) · Trash: [`/profile?section=trash`](/profile?section=trash)\n\n' +
              '**Conventions** — Rows and columns are 1-based (`row 1, col 1` is the top-left cell). ' +
              'Colors are referenced by palette color `id` (or hex / symbol). ' +
              'Every mutating call is optimistic-concurrency guarded (`If-Match` / `expectedVersion`) and creates an automatic version snapshot you can diff and restore.',
          },
          tags: [
            { name: 'Meta', description: 'Health check and craft presets' },
            { name: 'Auth', description: 'User accounts, sessions, scoped API keys, and device pairing' },
            { name: 'Charts', description: 'Create, read, edit, render, check, and export charts' },
            { name: 'Import', description: 'Image/SVG → pattern import and one-shot grid import' },
            { name: 'Projects', description: 'Multi-part projects: separate charts with independent grids edited separately or together' },
            { name: 'Garments', description: 'Garment Studio schemas, standalone CRUD & duplicate, deterministic/AI fitting, mockups, schematics, instructions and exports' },
            { name: 'Knit Calibration', description: 'Global stockinette stitch photo ingestion and live preview shader calibration' },
            { name: 'History', description: 'Version snapshots, diffs and restore' },
            { name: 'Trash', description: 'Soft-deleted charts/projects, restore and purge (web UI: Profile → Trash at /profile?section=trash)' },
            { name: 'Drafts', description: 'Draft branches for agents: create, edit, diff, render, merge or discard' },
          ],
        },
      }),
    )
    .derive(({ request }) => {
      const ctx: auth.AuthContext | null = (() => {
        const resolved = auth.resolveRequestAuth(db, request);
        if (resolved) return resolved;
        if (!authEnabled) {
          const localUser = auth.getOrCreateLocalUser(db);
          return { user: localUser, via: 'session' as const };
        }
        return null;
      })();
      return { authCtx: ctx };
    })
    .onBeforeHandle(({ request, authCtx, set }) => {
      const method = request.method.toUpperCase();
      const rawPathname = new URL(request.url).pathname;
      const pathname = rawPathname.length > 1 ? rawPathname.replace(/\/+$/, '') : rawPathname;
      if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
        const isAuthCookieRoute =
          pathname === '/api/auth/login' ||
          pathname === '/api/auth/register' ||
          pathname === '/api/auth/logout' ||
          pathname === '/api/auth/forgot-password' ||
          pathname === '/api/auth/reset-password';
        if (
          isAuthCookieRoute ||
          (authCtx?.via === 'session' &&
            (pathname !== '/mcp' ||
              Boolean(request.headers.get('cookie')) ||
              request.headers.get('origin') !== null))
        ) {
          if (!auth.verifySameOrigin(request)) {
            set.status = 403;
            return { error: 'Cross-origin request blocked.' };
          }
        }
      }
      if (
        authCtx?.via === 'session' &&
        method === 'POST' &&
        (pathname.endsWith('/ai-edit') || pathname === '/api/garment-studio/ai-fit')
      ) {
        const lim = aiSessionLimiter.check(authCtx.user.id);
        if (!lim.ok) {
          set.status = 429;
          set.headers['retry-after'] = String(lim.retryAfterSec);
          return { error: `AI request limit exceeded. Retry in ${lim.retryAfterSec}s.` };
        }
      }
      if (authCtx?.via !== 'api-key') return;
      // API key requests are scoped + rate limited. Session requests are unrestricted.
      const keyId = authCtx.apiKeyId ?? 'unknown';
      const rate = apiKeyLimiter.check(keyId);
      if (!rate.ok) {
        set.status = 429;
        set.headers['retry-after'] = String(rate.retryAfterSec);
        return { error: `API key rate limit exceeded. Retry in ${rate.retryAfterSec}s.` };
      }
      // Record last-used metadata and the activity row only after the limiter allows the request.
      auth.recordApiKeyUsage(db, authCtx, request);
      const publicPaths = new Set([
        '/api/health',
        '/api/crafts',
        '/llms.txt',
        '/agent.md',
        '/api/auth/login',
        '/api/auth/register',
        '/api/auth/forgot-password',
        '/api/auth/reset-password',
        '/api/auth/device/code',
        '/api/auth/device/token',
      ]);
      if (publicPaths.has(pathname)) return;
      // /mcp is a JSON-RPC transport whose tool calls dispatch back into /api/* with the
      // same Authorization header, so scopes and chartIds are enforced per inner tool call.
      if (pathname === '/mcp') return;
      if (
        pathname === '/api/auth/api-keys' ||
        pathname.startsWith('/api/auth/api-keys/') ||
        pathname === '/api/auth/change-password' ||
        pathname.startsWith('/api/auth/clients') ||
        pathname.startsWith('/api/auth/device/')
      ) {
        set.status = 403;
        return { error: 'API keys cannot manage API keys, connected clients or change passwords. Sign in in the web app instead.' };
      }
      let required: auth.ApiScope;
      if (method === 'DELETE') required = 'delete';
      else if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') required = 'read';
      else if (pathname.startsWith('/api/plugins')) required = 'plugins';
      else if (pathname.endsWith('/ai-edit') || pathname === '/api/garment-studio/ai-fit') required = 'ai';
      else required = 'write';
      if (!auth.hasApiScope(authCtx, required)) {
        set.status = 403;
        return {
          error: `API key "${authCtx.apiKeyName ?? keyId}" lacks the "${required}" scope. Create a key with that scope in Account settings → API keys.`,
          code: 'API_KEY_SCOPE_REQUIRED',
          requiredScope: required,
          keyScopes: authCtx.scopes ?? [],
        };
      }
      // Optional per-chart allowlist on keys / paired device clients.
      const allowedCharts = authCtx.chartIds;
      if (allowedCharts && allowedCharts.length > 0) {
        const allowed = new Set(allowedCharts);
        const denyChartScoped = (msg: string) => {
          set.status = 403;
          return { error: msg, code: 'API_KEY_CHART_SCOPE_REQUIRED' };
        };
        const decodeSegment = (raw: string): string => {
          try {
            return decodeURIComponent(raw);
          } catch {
            return raw;
          }
        };
        const projectAllowed = (projectId: string): boolean => {
          if (allowed.has(projectId)) return true;
          const parts = db.select().from(projectParts).where(eq(projectParts.projectId, projectId)).all();
          return parts.length > 0 && parts.every((p) => allowed.has(p.chartId));
        };
        if (pathname === '/api/auth/me' && method !== 'GET' && method !== 'HEAD') {
          return denyChartScoped('This API key is limited to specific charts and cannot change account settings.');
        }
        if (pathname === '/api/charts' && method === 'POST') {
          return denyChartScoped('This API key is limited to specific charts and cannot create new charts.');
        }
        if ((pathname === '/api/charts/import' || pathname === '/api/charts/qr') && method === 'POST') {
          return denyChartScoped('This API key is limited to specific charts and cannot import/create charts.');
        }
        if (pathname === '/api/projects' && method === 'POST') {
          return denyChartScoped('This API key is limited to specific charts and cannot create projects.');
        }
        if (pathname.startsWith('/api/garments') || pathname === '/api/garment-studio/fit' || pathname === '/api/garment-studio/ai-fit') {
          return denyChartScoped('This API key is limited to specific charts and cannot access Garment Studio.');
        }
        const chartMatch = /^\/api\/charts\/([^/]+)(?:\/|$)/.exec(pathname);
        if (chartMatch && !['import', 'qr'].includes(chartMatch[1]!)) {
          const chartId = decodeSegment(chartMatch[1]!);
          if (!allowed.has(chartId)) {
            return denyChartScoped(`This API key is not scoped to chart "${chartId}".`);
          }
        }
        const draftMatch = /^\/api\/drafts\/([^/]+)(?:\/|$)/.exec(pathname);
        if (draftMatch) {
          const draftId = decodeSegment(draftMatch[1]!);
          const draft = db.select({ chartId: chartDrafts.chartId }).from(chartDrafts).where(eq(chartDrafts.id, draftId)).get();
          if (draft && !allowed.has(draft.chartId)) {
            return denyChartScoped(`This API key is not scoped to the chart behind draft "${draftId}".`);
          }
        }
        const projectMatch = /^\/api\/projects\/([^/]+)(?:\/|$)/.exec(pathname);
        if (projectMatch && !projectAllowed(decodeSegment(projectMatch[1]!))) {
          return denyChartScoped(`This API key is not scoped to project "${decodeSegment(projectMatch[1]!)}".`);
        }
        const trashChartMatch = /^\/api\/trash\/charts\/([^/]+)/.exec(pathname);
        if (trashChartMatch && !allowed.has(decodeSegment(trashChartMatch[1]!))) {
          return denyChartScoped(`This API key is not scoped to chart "${decodeSegment(trashChartMatch[1]!)}".`);
        }
        const trashProjectMatch = /^\/api\/trash\/projects\/([^/]+)/.exec(pathname);
        if (trashProjectMatch && !projectAllowed(decodeSegment(trashProjectMatch[1]!))) {
          return denyChartScoped(`This API key is not scoped to project "${decodeSegment(trashProjectMatch[1]!)}".`);
        }
        const allowedPrefixes = [
          '/api/charts',
          '/api/drafts',
          '/api/projects',
          '/api/trash',
          '/api/auth/me',
          '/api/health',
          '/api/crafts',
          '/api/preview/render',
          '/api/import/image',
        ];
        if (pathname.startsWith('/api/') && !allowedPrefixes.some((pre) => pathname === pre || pathname.startsWith(`${pre}/`))) {
          return denyChartScoped('This API key is limited to specific charts and cannot access that resource.');
        }
      }
    })
    .onAfterResponse(({ request, authCtx, set }) => {
      if (authCtx?.via !== 'api-key' || !authCtx.apiKeyId || !authCtx.activityRecorded) return;
      try {
        const pathname = new URL(request.url).pathname;
        const status = typeof set.status === 'number' ? set.status : 200;
        auth.recordApiKeyActivityStatus(
          db,
          authCtx.apiKeyId,
          request.method.toUpperCase(),
          pathname,
          status,
          authCtx.activityId,
        );
      } catch {
        /* audit logging must never break requests */
      }
    })
    .onError(({ code, error, set }) => {
      if (error instanceof auth.DeviceTokenError) {
        set.status = error.status;
        return { error: error.code, error_description: error.message };
      }
      if (error instanceof charts.PreconditionRequiredError) {
        set.status = 428;
        return { error: error.message, code: 'PRECONDITION_REQUIRED' };
      }
      if (error instanceof charts.VersionConflictError) {
        set.status = 409;
        return {
          error: error.message,
          code: 'VERSION_CONFLICT',
          expectedVersion: error.expectedVersion,
          currentVersion: error.currentVersion,
          diff: error.diff,
          latestMeta: error.latestMeta,
        };
      }
      if (error instanceof garments.GarmentValidationError) {
        set.status = error.status;
        const first = error.errors[0];
        return {
          error: error.message,
          ...(first ? { field: first.field, allowed: first.allowed, hint: first.hint } : {}),
          errors: error.errors,
        };
      }
      if (error instanceof garmentAiFit.AiFitError) {
        set.status = error.status;
        return { error: error.message };
      }
      if (error instanceof auth.AuthError) {
        set.status = error.status;
        return { error: error.message };
      }
      if (error instanceof charts.NotFoundError) {
        set.status = 404;
        return { error: error.message };
      }
      if (error instanceof ChartError) {
        set.status = 400;
        return { error: error.message };
      }
      if (code === 'NOT_FOUND') {
        set.status = 404;
        return { error: 'Route not found. See /docs for the API reference.' };
      }
      if (code === 'VALIDATION') {
        set.status = 422;
        const detail = (error as { all?: Array<{ summary?: string; path?: string }> }).all;
        const summary = Array.isArray(detail)
          ? detail.map((d) => `${d.path ?? ''} ${d.summary ?? ''}`.trim()).join('; ')
          : (error as Error).message;
        return { error: `Request validation failed: ${summary}` };
      }
      if (code === 'PARSE') {
        set.status = 400;
        return { error: 'Request body could not be parsed as JSON.' };
      }
      set.status = 500;
      console.error('[stitchgrid-api] unhandled error', error);
      return { error: 'Internal server error' };
    })

    /* ----------------------------- Meta ----------------------------- */
    .get('/api/health', () => ({ ok: true, name: 'stitchgrid-api', version: '0.1.0', time: new Date().toISOString() }), {
      detail: { tags: ['Meta'], summary: 'Health check' },
    })
    .get('/api/crafts', () => ({ crafts: CRAFT_LIST }), {
      detail: {
        tags: ['Meta'],
        summary: 'List supported crafts, default sizes and default palettes',
      },
    })
    .get(
      '/llms.txt',
      ({ request }) =>
        new Response(agentGuide(publicBaseUrl(request)), {
          headers: { 'content-type': 'text/markdown; charset=utf-8', 'cache-control': 'no-cache' },
        }),
      {
        detail: {
          tags: ['Meta'],
          summary: 'Agent quickstart guide (Markdown) — start here if you are an AI agent',
        },
      },
    )
    .get(
      '/agent.md',
      ({ request }) =>
        new Response(agentGuide(publicBaseUrl(request)), {
          headers: { 'content-type': 'text/markdown; charset=utf-8', 'cache-control': 'no-cache' },
        }),
      {
        detail: {
          tags: ['Meta'],
          summary: 'Alias of /llms.txt — agent quickstart guide (Markdown)',
        },
      },
    )

    /* ----------------------------- Auth ----------------------------- */
    .post(
      '/api/auth/register',
      async ({ body, request, set }) => {
        try {
          if (!allowSignup) {
            set.status = 403;
            return { error: 'Registration is currently closed.' };
          }
          if (!limiter.check('register', auth.clientIp(request))) {
            set.status = 429;
            return { error: 'Too many registration attempts. Try again later.' };
          }
          if (inviteCode) {
            const provided = typeof body.inviteCode === 'string' ? body.inviteCode.trim() : '';
            if (!provided || !secretsEqual(provided, inviteCode)) {
              set.status = 403;
              return { error: 'A valid invite code is required to register.' };
            }
          }
          await auth.registerUserOrIgnore(db, body);
          set.status = 201;
          // Same response for new and existing accounts so registration cannot enumerate emails.
          return {
            ok: true,
            message: 'Registration received. If that email can be registered, sign in with your password now.',
          };
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        body: t.Object({
          email: t.String({ description: 'Account email address' }),
          password: t.String({ description: 'Password (minimum 8 characters)' }),
          name: t.Optional(t.String({ description: 'Optional display name' })),
          inviteCode: t.Optional(t.String({ description: 'Required when STITCHGRID_INVITE_CODE is configured' })),
        }),
        detail: { tags: ['Auth'], summary: 'Create a local account (generic response; sign in afterwards)' },
      },
    )
    .post(
      '/api/auth/login',
      async ({ body, request, set }) => {
        try {
          if (!limiter.check('login', auth.clientIp(request))) {
            set.status = 429;
            return { error: 'Too many login attempts. Try again later.' };
          }
          const loggedIn = await auth.loginWithSession(db, body, { ttlDays: sessionTtlDays });
          set.headers['set-cookie'] = auth.sessionCookie(loggedIn.token, cookieOptsFor(request));
          return { user: loggedIn.user, expiresAt: loggedIn.expiresAt };
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        body: t.Object({
          email: t.String({ description: 'Account email address' }),
          password: t.String({ description: 'Account password' }),
        }),
        detail: { tags: ['Auth'], summary: 'Log in and set an HttpOnly session cookie' },
      },
    )
    .post(
      '/api/auth/logout',
      ({ request, set }) => {
        const token = auth.readSessionToken(request);
        if (token) auth.deleteSessionByToken(db, token);
        set.headers['set-cookie'] = auth.clearSessionCookie(cookieOptsFor(request));
        return { ok: true };
      },
      { detail: { tags: ['Auth'], summary: 'Log out and clear the session cookie' } },
    )
    .get(
      '/api/auth/me',
      ({ authCtx }) => ({
        authEnabled,
        allowSignup,
        inviteRequired: Boolean(inviteCode),
        passwordResetEmailEnabled,
        user: authCtx?.user ?? (authEnabled ? null : auth.getOrCreateLocalUser(db)),
      }),
      { detail: { tags: ['Auth'], summary: 'Current authenticated user and auth mode' } },
    )
    .patch(
      '/api/auth/me',
      ({ authCtx, body, set }) => {
        try {
          const ctx = requireAuthCtx(authCtx);
          const user = auth.updateUserProfile(db, ctx.user.id, { name: body.name });
          return { user };
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        body: t.Object({
          name: t.Optional(t.Union([t.String({ maxLength: 80 }), t.Null()])),
        }),
        detail: { tags: ['Auth'], summary: 'Update display name for the current user' },
      },
    )
    .post(
      '/api/auth/change-password',
      async ({ authCtx, body, request, set }) => {
        try {
          const ctx = requireAuthCtx(authCtx);
          if (!limiter.check('password', `${ctx.user.id}:${auth.clientIp(request)}`)) {
            set.status = 429;
            return { error: 'Too many password attempts. Try again later.' };
          }
          const changed = await auth.changePasswordWithSession(db, ctx.user.id, body, { ttlDays: sessionTtlDays });
          set.headers['set-cookie'] = auth.sessionCookie(changed.token, cookieOptsFor(request));
          return { ok: true, user: changed.user };
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        body: t.Object({
          currentPassword: t.String(),
          newPassword: t.String({ minLength: 8 }),
        }),
        detail: { tags: ['Auth'], summary: 'Change password and revoke all other sessions' },
      },
    )
    .post(
      '/api/auth/forgot-password',
      async ({ body, request, set }) => {
        try {
          if (!limiter.check('password', auth.clientIp(request))) {
            set.status = 429;
            return { error: 'Too many reset requests. Try again later.' };
          }
          if (!passwordResetEmailEnabled) {
            return {
              ok: true,
              mode: 'manual',
              message: 'Email delivery is not configured on this server. Ask the server admin to run the password reset script.',
            };
          }
          const created = auth.createPasswordReset(db, body.email);
          if (created) {
            const resetUrl = `${emailConfig.publicUrl}/?resetToken=${encodeURIComponent(created.token)}`;
            const safeUrl = resetUrl.replace(/[&<>"']/g, (ch) =>
              ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch,
            );
            // Send after returning the generic response so known/unknown accounts have the same latency.
            void sendEmail(emailConfig, {
              to: created.user.email,
              subject: 'Reset your StitchGrid password',
              text: `Reset your StitchGrid password using this link (expires in ${auth.RESET_TOKEN_TTL_MINUTES} minutes):\n\n${resetUrl}\n\nIf you did not request this, you can ignore this email.`,
              html: `<p>Reset your StitchGrid password (expires in ${auth.RESET_TOKEN_TTL_MINUTES} minutes):</p><p><a href="${safeUrl}">Reset password</a></p><p>If you did not request this, you can ignore this email.</p>`,
            })
              .then(() => {
                lastEmailError = null;
              })
              .catch((err) => {
                lastEmailError = err instanceof Error ? err.message : 'Email delivery failed.';
                console.error(`[stitchgrid-api] password reset email failed via ${emailConfig.provider}:`, lastEmailError);
              });
          }
          return {
            ok: true,
            mode: 'email',
            message: 'If an account matches that email, a password reset link has been sent.',
          };
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        body: t.Object({
          email: t.String(),
        }),
        detail: { tags: ['Auth'], summary: 'Request a password reset email when Brevo, SMTP, or Resend is configured' },
      },
    )
    .post(
      '/api/auth/reset-password',
      async ({ body, request, set }) => {
        try {
          if (!limiter.check('password', auth.clientIp(request))) {
            set.status = 429;
            return { error: 'Too many reset attempts. Try again later.' };
          }
          const user = await auth.consumePasswordReset(db, body.token, body.password);
          const session = auth.createSession(db, user.id, { ttlDays: sessionTtlDays });
          set.headers['set-cookie'] = auth.sessionCookie(session.token, cookieOptsFor(request));
          return { ok: true, user, expiresAt: session.expiresAt };
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        body: t.Object({
          token: t.String(),
          password: t.String({ minLength: 8 }),
        }),
        detail: { tags: ['Auth'], summary: 'Reset password using a single-use reset token' },
      },
    )
    .get(
      '/api/auth/api-keys',
      ({ authCtx, set }) => {
        try {
          const ctx = auth.requireSessionAuth(authCtx, 'manage API keys');
          return { apiKeys: auth.listApiKeys(db, ctx.user.id) };
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        detail: {
          tags: ['Auth'],
          summary: 'List API keys for the current user (key values are shown only once at creation; session-only)',
        },
      },
    )
    .post(
      '/api/auth/api-keys',
      ({ authCtx, body, set }) => {
        try {
          const ctx = auth.requireSessionAuth(authCtx, 'create API keys');
          const created = auth.createApiKey(db, ctx.user.id, {
            name: body?.name,
            scopes: body?.scopes,
            chartIds: body?.chartIds,
            expiresInDays: body?.expiresInDays === null ? null : body?.expiresInDays,
          });
          set.status = 201;
          return created;
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        body: t.Optional(
          t.Object({
            name: t.Optional(t.String({ description: 'Label for the key, e.g. "MCP on laptop"' })),
            scopes: t.Optional(
              t.Array(t.String(), {
                description: 'Allowed scopes: read, write, delete, ai, plugins. Defaults to read + write.',
              }),
            ),
            chartIds: t.Optional(
              t.Array(t.String({ maxLength: 80 }), {
                maxItems: auth.MAX_CHART_IDS,
                description: `Optional allowlist of chart ids this key may access (up to ${auth.MAX_CHART_IDS}; empty/omitted = all charts).`,
              }),
            ),
            expiresInDays: t.Optional(
              t.Union([t.Integer({ minimum: 0, maximum: 3650 }), t.Null()], {
                description: 'Days until expiry (default 90). 0 or null = never expires.',
              }),
            ),
          }),
        ),
        detail: {
          tags: ['Auth'],
          summary: 'Create a scoped API key for MCP/agent access; full key returned once (session-only)',
        },
      },
    )
    .post(
      '/api/auth/api-keys/revoke-all',
      ({ authCtx, set }) => {
        try {
          const ctx = auth.requireSessionAuth(authCtx, 'revoke API keys');
          return auth.revokeAllApiKeys(db, ctx.user.id);
        } catch (err) {
          return handleError(set, err);
        }
      },
      { detail: { tags: ['Auth'], summary: 'Revoke all API keys for the current user (session-only)' } },
    )
    .get(
      '/api/auth/api-keys/:id/activity',
      ({ authCtx, params, query, set }) => {
        try {
          const ctx = auth.requireSessionAuth(authCtx, 'view API key activity');
          const limit = query.limit ? Number.parseInt(query.limit, 10) : undefined;
          return { activities: auth.listApiKeyActivities(db, ctx.user.id, params.id, limit) };
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({ limit: t.Optional(t.String()) }),
        detail: { tags: ['Auth'], summary: 'Recent requests made with an API key (session-only)' },
      },
    )
    .post(
      '/api/auth/api-keys/:id/rotate',
      ({ authCtx, params, body, set }) => {
        try {
          const ctx = auth.requireSessionAuth(authCtx, 'rotate API keys');
          const rotated = auth.rotateApiKey(db, ctx.user.id, params.id, body?.expiresInDays);
          return rotated;
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        body: t.Optional(t.Object({ expiresInDays: t.Optional(t.Union([t.Integer({ minimum: 0, maximum: 3650 }), t.Null()])) })),
        detail: { tags: ['Auth'], summary: 'Rotate an API key secret (old key stops working immediately; session-only)' },
      },
    )
    .delete(
      '/api/auth/api-keys/:id',
      ({ authCtx, params, set }) => {
        try {
          const ctx = auth.requireSessionAuth(authCtx, 'revoke API keys');
          return auth.revokeApiKey(db, ctx.user.id, params.id);
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        detail: { tags: ['Auth'], summary: 'Revoke an API key (session-only)' },
      },
    )

    .post(
      '/api/auth/device/code',
      ({ body, request, set }) => {
        try {
          if (!limiter.check('register', auth.clientIp(request))) {
            set.status = 429;
            return { error: 'Too many pairing requests. Try again later.' };
          }
          const data = auth.createDeviceAuthorization(db, body ?? {});
          const base = publicBaseUrl(request);
          return {
            ...data,
            verification_uri: `${base}/`,
            verification_uri_complete: `${base}/?pair=${encodeURIComponent(data.user_code)}`,
          };
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        body: t.Optional(
          t.Object({
            clientName: t.Optional(t.String({ maxLength: 80 })),
            clientVersion: t.Optional(t.String({ maxLength: 40 })),
            scopes: t.Optional(t.Array(t.String(), { maxItems: auth.MAX_SCOPE_VALUES })),
            chartIds: t.Optional(t.Array(t.String({ maxLength: 80 }), { maxItems: auth.MAX_CHART_IDS })),
          }),
        ),
        detail: { tags: ['Auth'], summary: 'Start a device pairing flow (returns device_code + user_code to approve in the web app)' },
      },
    )
    .post(
      '/api/auth/device/token',
      ({ body, set }) => {
        try {
          const grantType = String((body as { grant_type?: string })?.grant_type ?? '');
          if (grantType === 'refresh_token' || (!grantType && (body as { refresh_token?: string })?.refresh_token)) {
            return auth.refreshDeviceToken(db, String((body as { refresh_token?: string })?.refresh_token ?? ''));
          }
          const deviceCode = String((body as { device_code?: string })?.device_code ?? '');
          return auth.exchangeDeviceAuthorization(db, deviceCode);
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        body: t.Object({
          grant_type: t.Optional(t.String()),
          device_code: t.Optional(t.String()),
          refresh_token: t.Optional(t.String()),
        }),
        detail: { tags: ['Auth'], summary: 'Exchange an approved device code or refresh a paired-device token (auto-rotating)' },
      },
    )
    .get(
      '/api/auth/device/lookup',
      ({ authCtx, query, set }) => {
        try {
          auth.requireSessionAuth(authCtx, 'look up pairing requests');
          return auth.lookupDeviceAuthorization(db, query.code);
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        query: t.Object({ code: t.String() }),
        detail: { tags: ['Auth'], summary: 'Look up a pending pairing request by user code (session-only)' },
      },
    )
    .post(
      '/api/auth/device/approve',
      ({ authCtx, body, set }) => {
        try {
          const ctx = auth.requireSessionAuth(authCtx, 'approve pairing requests');
          const overrides: { scopes?: unknown; chartIds?: unknown } = {};
          if (body.scopes !== undefined) overrides.scopes = body.scopes;
          if (body.chartIds !== undefined) overrides.chartIds = body.chartIds;
          return auth.approveDeviceAuthorization(db, ctx.user.id, body.userCode, overrides);
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        body: t.Object({
          userCode: t.String(),
          scopes: t.Optional(t.Array(t.String(), { maxItems: auth.MAX_SCOPE_VALUES })),
          chartIds: t.Optional(t.Array(t.String({ maxLength: 80 }), { maxItems: auth.MAX_CHART_IDS })),
        }),
        detail: { tags: ['Auth'], summary: 'Approve a device pairing request and connect the client (session-only)' },
      },
    )
    .post(
      '/api/auth/device/deny',
      ({ authCtx, body, set }) => {
        try {
          auth.requireSessionAuth(authCtx, 'deny pairing requests');
          return auth.denyDeviceAuthorization(db, body.userCode);
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        body: t.Object({ userCode: t.String() }),
        detail: { tags: ['Auth'], summary: 'Deny a device pairing request (session-only)' },
      },
    )
    .get(
      '/api/auth/clients',
      ({ authCtx, set }) => {
        try {
          const ctx = auth.requireSessionAuth(authCtx, 'manage connected clients');
          return { clients: auth.listConnectedClients(db, ctx.user.id) };
        } catch (err) {
          return handleError(set, err);
        }
      },
      { detail: { tags: ['Auth'], summary: 'List connected paired clients/devices (session-only)' } },
    )
    .post(
      '/api/auth/clients/revoke-all',
      ({ authCtx, set }) => {
        try {
          const ctx = auth.requireSessionAuth(authCtx, 'manage connected clients');
          return auth.revokeAllConnectedClients(db, ctx.user.id);
        } catch (err) {
          return handleError(set, err);
        }
      },
      { detail: { tags: ['Auth'], summary: 'Disconnect all paired clients (session-only)' } },
    )
    .delete(
      '/api/auth/clients/:id',
      ({ authCtx, params, set }) => {
        try {
          const ctx = auth.requireSessionAuth(authCtx, 'manage connected clients');
          return auth.revokeConnectedClient(db, ctx.user.id, params.id);
        } catch (err) {
          return handleError(set, err);
        }
      },
      { params: t.Object({ id: t.String() }), detail: { tags: ['Auth'], summary: 'Disconnect a paired client and revoke its tokens (session-only)' } },
    )

    /* ---------------------------- Charts ---------------------------- */
    .get(
      '/api/charts',
      ({ authCtx }) => {
        const all = charts.listCharts(db, ownerOf(authCtx));
        const allowed = authCtx?.chartIds;
        return { charts: allowed && allowed.length > 0 ? all.filter((c) => allowed.includes(c.id)) : all };
      },
      { detail: { tags: ['Charts'], summary: 'List charts (newest first)' } },
    )
    .post(
      '/api/charts',
      ({ body, request, set, authCtx }) => {
        try {
          const meta = resolveActorMeta(request, authCtx, body as { actor?: string; source?: string });
          const record = charts.createChart(db, {
            title: body.title,
            craft: body.craft,
            width: body.width,
            height: body.height,
            palette: body.palette as PaletteInputColor[] | undefined,
            cells: body.cells as number[][] | undefined,
            rows: body.rows as string[] | undefined,
            symbolRows: body.symbolRows as string[] | undefined,
            mapping: body.mapping as Record<string, string | null> | undefined,
            note: body.note,
            gauge: body.gauge,
            pattern: body.pattern,
          }, ownerOf(authCtx), meta);
          set.status = 201;
          setEtag(set, record.version);
          return record;
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        body: t.Object({
          title: t.Optional(t.String({ description: 'Chart title (default "Untitled chart")' })),
          craft: t.String({ description: 'One of: pixel, cross-stitch, fuse-beads, diamond-painting, knitting, crochet' }),
          width: t.Optional(t.Integer({ minimum: 1, maximum: 200, description: 'Columns (default depends on craft, or inferred from cells/rows)' })),
          height: t.Optional(t.Integer({ minimum: 1, maximum: 200, description: 'Rows (default depends on craft, or inferred from cells/rows)' })),
          palette: t.Optional(paletteInput),
          cells: t.Optional(
            t.Array(t.Array(t.Integer()), {
              description: 'Optional full rows x cols matrix of palette indices (-1 = empty) for one-shot import',
            }),
          ),
          rows: t.Optional(
            t.Array(t.String(), {
              description: 'Optional symbol-grid rows (one equal-length string per grid row, e.g. ["DDTT..", "DDTT..", ".DD..."]) as an alternative to cells. Resolves chars by palette symbol, palette id, or mapping.',
            }),
          ),
          symbolRows: t.Optional(t.Array(t.String(), { description: 'Alias for rows' })),
          mapping: t.Optional(t.Record(t.String(), t.Union([t.String(), t.Null()]), { description: 'Optional char → color reference override used with rows' })),
          note: t.Optional(t.String({ description: 'Optional label for the initial version snapshot' })),
          gauge: t.Optional(
            t.Any({
              description:
                'Optional swatch/gauge { swatchWidthCm, swatchHeightCm, stitches, rows, yarn? } to convert grid columns × rows into finished centimetres, or null to clear.',
            }),
          ),
          pattern: t.Optional(
            t.Any({
              description:
                'Optional written-pattern settings { mode?: "flat"|"round"|"c2c", start?: "left"|"right", rowWord?: string, notes?: string }.',
            }),
          ),
        }),
        detail: {
          tags: ['Charts'],
          summary: 'Create a chart (blank, from a cells matrix, or from symbol-grid rows)',
          description:
            'Creates a chart with a craft-appropriate (or custom) palette. Auto-generates a shareable id. ' +
            'Examples: `{"title":"Little Fox","craft":"pixel","width":24,"height":24}` (blank), ' +
            '`{"title":"Mug","craft":"pixel","palette":[{"name":"Tan","hex":"#d2a679"},{"name":"Brown","hex":"#5b3a29","symbol":"D"}],"rows":["DD..DD","DDDDDD"]}` ' +
            '(symbol grid — width/height are inferred), or pass `cells` as a numeric matrix (-1 = empty, otherwise palette index). ' +
            'For image uploads use `POST /api/charts/import`.',
        },
      },
    )
    .post(
      '/api/charts/qr',
      ({ body, set, authCtx }) => {
        try {
          const result = createQrChartDoc({
            title: body.title,
            text: body.text,
            contentType: (body.contentType ?? 'text') as 'text' | 'url' | 'email' | 'phone',
            errorCorrection: (body.errorCorrection ?? 'M') as 'L' | 'M' | 'Q' | 'H',
            moduleSize: body.moduleSize,
            quietZone: body.quietZone,
            craft: (body.craft ?? 'pixel') as CraftId,
            leaveLightEmpty: body.leaveLightEmpty,
            darkHex: body.darkHex,
            lightHex: body.lightHex,
          });
          const record = charts.createChart(
            db,
            {
              title: result.doc.title,
              craft: result.doc.craft,
              width: result.doc.width,
              height: result.doc.height,
              palette: result.doc.palette,
              cells: result.doc.cells,
              note: body.note ?? `Generated QR code (${body.contentType ?? 'text'})`,
            },
            ownerOf(authCtx),
          );
          set.status = 201;
          return {
            ...record,
            qr: {
              content: result.content,
              version: result.matrix.version,
              modules: result.matrix.size,
              moduleSize: body.moduleSize ?? 1,
              quietZone: body.quietZone ?? 4,
              errorCorrection: result.matrix.errorCorrection,
            },
          };
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        body: t.Object({
          title: t.Optional(t.String({ description: 'Chart title (default derives from the QR content)' })),
          text: t.String({ minLength: 1, description: 'Text, URL, email address or phone number to encode' }),
          contentType: t.Optional(t.String({ description: '"text" (default), "url", "email" or "phone" — adds https://, mailto: or tel: as needed' })),
          errorCorrection: t.Optional(t.String({ description: 'QR error correction level: L, M (default), Q or H' })),
          moduleSize: t.Optional(t.Integer({ minimum: 1, maximum: 12, description: 'Stitches per QR module (default 1)' })),
          quietZone: t.Optional(t.Integer({ minimum: 0, maximum: 16, description: 'Quiet-zone width in modules (default 4)' })),
          craft: t.Optional(t.String({ description: 'Craft for the created chart (default pixel)' })),
          leaveLightEmpty: t.Optional(t.Boolean({ description: 'Leave light modules as empty cells instead of white stitches' })),
          darkHex: t.Optional(t.String({ description: 'Dark module color hex (default #111111)' })),
          lightHex: t.Optional(t.String({ description: 'Light module color hex (default #ffffff)' })),
          note: t.Optional(t.String({ description: 'Optional version-1 note' })),
        }),
        detail: {
          tags: ['Charts'],
          summary: 'Create a chart from a QR code (text, URL, email or phone)',
          description:
            'Encodes the content as a QR code, adds a quiet zone, scales each module to `moduleSize` stitches and creates a chart with QR Light / QR Dark palette colors. ' +
            'Result includes `qr: { content, version, modules, moduleSize, quietZone, errorCorrection }`. ' +
            'The resulting grid must fit within the 200 × 200 chart limit — shorten the content, use error correction L, reduce moduleSize or quietZone.',
        },
      },
    )
    .post(
      '/api/charts/import',
      async ({ body, set, authCtx }) => {
        try {
          const ctx = requireAuthCtx(authCtx);
          const { parsed, analysis, bytes } = await analyzeImportRequest(body);
          if (analysis && bytes) {
            if (parsed.cells !== undefined || parsed.rows !== undefined) {
              throw new ChartError('Provide either an image or cells/rows when importing, not both.');
            }
            const craft = parsed.craft ?? 'pixel';
            if (!isCraftId(craft)) {
              throw new ChartError(`Unknown craft "${craft}". Choose one of: pixel, cross-stitch, fuse-beads, diamond-painting, knitting, crochet.`);
            }
            const record = charts.createChart(db, {
              title: parsed.title ?? analysis.title,
              craft,
              width: analysis.width,
              height: analysis.height,
              palette: analysis.palette.map((c) => ({ id: c.id, name: c.name, hex: c.hex, symbol: c.symbol })),
              cells: analysis.cells,
              note: parsed.note ?? 'Imported from image',
              gauge: parsed.gauge,
              pattern: parsed.pattern,
            }, ctx.user.id);
            set.status = 201;
            return record;
          }
          if (parsed.cells === undefined && parsed.rows === undefined) {
            throw new ChartError('Provide an image (multipart "file" or JSON "image"), a "cells" matrix, or "rows" symbol-grid strings.');
          }
          if (!parsed.craft) {
            throw new ChartError('Grid import needs "craft" (pixel, cross-stitch, fuse-beads, diamond-painting, knitting or crochet).');
          }
          const record = charts.createChart(db, {
            title: parsed.title,
            craft: parsed.craft,
            width: parsed.width,
            height: parsed.height,
            palette: parsed.palette,
            cells: parsed.cells,
            rows: parsed.rows,
            mapping: parsed.mapping,
            note: parsed.note ?? 'Imported grid',
            gauge: parsed.gauge,
            pattern: parsed.pattern,
          }, ctx.user.id);
          set.status = 201;
          return record;
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        detail: {
          tags: ['Import', 'Charts'],
          summary: 'One-shot import: create a chart from an image, cells matrix, or symbol-grid rows',
          description: [
            'Creates a finished chart in a single call (version 1 already contains the imported artwork).',
            '',
            ...IMPORT_FIELDS_DOC.map((line) => `- ${line}`),
            '- Grid import: `craft`, optional `palette`, and either `cells` (numeric matrix) or `rows` (symbol-grid strings); optional `mapping`.',
            '',
            'Examples: upload a PNG or Stitch Fiddle SVG with multipart form data (`curl -F craft=pixel -F file=@mockup.png .../api/charts/import`), ' +
              'or JSON `{ "craft": "pixel", "image": "data:image/png;base64,...", "width": 50, "cellWidth": 9.64, "offsetX": 0 }`, ' +
              'or JSON `{ "craft": "pixel", "title": "Mug", "rows": ["DD..DD", "DDDDDD"] }`.',
          ].join('\n'),
        },
      },
    )
    .post(
      '/api/import/image',
      async ({ body, set, authCtx }) => {
        try {
          requireAuthCtx(authCtx);
          const { parsed, analysis, bytes, image, diagnostics } = await analyzeImportRequest(body);
          if (!analysis || !bytes) {
            throw new ChartError('No image found. Send a multipart form field named "file" (PNG/JPG/WebP) or JSON "image" with a base64 string or data URL.');
          }
          const result: Record<string, unknown> = {
            imageWidth: image?.width,
            imageHeight: image?.height,
            width: analysis.width,
            height: analysis.height,
            grid: analysis.grid,
            palette: analysis.palette,
            cells: analysis.cells,
            symbolRows: analysis.symbolRows,
            background: analysis.background,
            stats: analysis.stats,
            gauge: parsed.gauge ?? null,
            finishedSize: parsed.gauge ? finishedSizeForGrid(analysis.width, analysis.height, parsed.gauge) : null,
            ...(diagnostics ? { diagnostics } : {}),
          };
          if (parsed.proposeParts && image) {
            const baseImage = parsed.analyze.crop ? cropRgba(image, parsed.analyze.crop) : image;
            const regions = detectParts(baseImage);
            // Reuse the whole-image background detection: a tight part crop may have
            // pattern colours touching every edge, which would make auto-detection treat
            // a legitimate stitch colour as background.
            const autoBg =
              parsed.analyze.background === undefined || parsed.analyze.background === 'auto'
                ? (analysis.background ?? 'none')
                : parsed.analyze.background;
            result.parts = regions.map((region) => {
              const { analysis: partAnalysis, diagnostics: partDiag } = analyzePartRegion(
                baseImage,
                region,
                parsed,
                autoBg,
              );
              return {
                id: region.id,
                label: region.label,
                crop: region.crop,
                grid: partAnalysis.grid,
                width: partAnalysis.width,
                height: partAnalysis.height,
                palette: partAnalysis.palette,
                cells: partAnalysis.cells,
                symbolRows: partAnalysis.symbolRows,
                background: partAnalysis.background,
                stats: partAnalysis.stats,
                confidence: region.confidence,
                diagnostics: partDiag,
              };
            });
          }
          if (parsed.includePreview) {
            const craft = parsed.craft ?? 'pixel';
            if (!isCraftId(craft)) {
              throw new ChartError(`Unknown craft "${craft}". Choose one of: pixel, cross-stitch, fuse-beads, diamond-painting, knitting, crochet.`);
            }
            const cellSize = Math.max(8, Math.min(32, Math.floor(520 / Math.max(analysis.width, analysis.height))));
            const png = renderChartPNG(
              {
                id: 'preview',
                title: parsed.title ?? 'Preview',
                craft,
                width: analysis.width,
                height: analysis.height,
                palette: analysis.palette,
                cells: analysis.cells,
                version: 1,
              },
              { cellSize, showGrid: true, showNumbers: false, showLegend: false, showTitle: false, showSymbols: false },
            );
            result.previewPng = `data:image/png;base64,${Buffer.from(png).toString('base64')}`;
          }
          return result;
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        detail: {
          tags: ['Import'],
          summary: 'Preview an image → pattern conversion without saving (adjustable grid, sampling, palette & background)',
          description: [
            'Decodes the uploaded image, detects or applies the grid, samples each cell, detects the dominant palette (or quantizes into your palette) and turns background pixels into empty cells (-1). Stitch Fiddle SVGs with a `<g id="Grid">` rect layer are parsed directly into exact cells/colors. Returns the grid + palette + cells + symbolRows so you can preview before saving.',
            '',
            ...IMPORT_FIELDS_DOC.map((line) => `- ${line}`),
            '',
            'Save the result with `POST /api/charts/import` (same fields) or `POST /api/charts` with `{craft, palette, cells}`.',
          ].join('\n'),
        },
      },
    )
    .post(
      '/api/preview/render',
      ({ body, set, authCtx }) => {
        try {
          requireAuthCtx(authCtx);
          let doc: ChartDoc = createChartDoc({
            title: body.title ?? 'Preview',
            craft: body.craft ?? 'pixel',
            width: body.width,
            height: body.height,
            palette: body.palette as PaletteInputColor[] | undefined,
            cells: body.cells as number[][] | undefined,
            rows: body.rows as string[] | undefined,
            symbolRows: body.symbolRows as string[] | undefined,
            mapping: body.mapping as Record<string, string | null> | undefined,
          });
          if (Array.isArray(body.ops) && body.ops.length > 0) {
            doc = applyOps(doc, body.ops as ChartOp[]);
          }
          const format = (body.format ?? 'png').toLowerCase();
          if (!['png', 'svg', 'ascii', 'json'].includes(format)) {
            set.status = 400;
            return { error: 'format must be "png", "svg", "ascii" or "json".' };
          }
          const renderOpts: RenderOptions = {
            cellSize: body.cellSize !== undefined ? Math.max(8, Math.min(80, Math.round(body.cellSize))) : 24,
            showGrid: body.grid !== false,
            showSymbols: body.symbols,
            showNumbers: body.numbers !== false,
            showLegend: body.legend !== false,
            showTitle: body.showTitle === true,
            gridColor: body.gridColor,
            gridContrast: body.gridContrast === true,
          };
          const stats = computeStats(doc);
          if (format === 'ascii') {
            return new Response(chartToAscii(doc, { numbers: renderOpts.showNumbers, legend: renderOpts.showLegend }), {
              headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-cache' },
            });
          }
          if (format === 'svg') {
            const svg = renderChartSVG(doc, renderOpts);
            if (body.includeMetrics) {
              return { width: doc.width, height: doc.height, stats, svg };
            }
            return new Response(svg, { headers: { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'no-cache' } });
          }
          if (format === 'json') {
            return {
              width: doc.width,
              height: doc.height,
              palette: doc.palette,
              rows: chartToSymbolRows(doc),
              rleRows: chartToRleRows(doc),
              stats,
            };
          }
          const png = renderChartPNG(doc, renderOpts);
          if (body.includeMetrics) {
            return {
              width: doc.width,
              height: doc.height,
              stats,
              imagePngDataUrl: `data:image/png;base64,${Buffer.from(png).toString('base64')}`,
            };
          }
          return new Response(Buffer.from(png), {
            headers: { 'content-type': 'image/png', 'cache-control': 'no-cache' },
          });
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        body: t.Object({
          craft: t.Optional(t.String()),
          title: t.Optional(t.String()),
          width: t.Optional(t.Integer({ minimum: 1, maximum: 200 })),
          height: t.Optional(t.Integer({ minimum: 1, maximum: 200 })),
          palette: t.Optional(paletteInput),
          cells: t.Optional(t.Array(t.Array(t.Integer()))),
          rows: t.Optional(t.Array(t.String())),
          symbolRows: t.Optional(t.Array(t.String())),
          mapping: t.Optional(t.Record(t.String(), t.Union([t.String(), t.Null()]))),
          ops: t.Optional(t.Array(t.Any(), { maxItems: LIMITS.maxOps })),
          format: t.Optional(t.String({ description: '"png" (default), "svg", "ascii" or "json"' })),
          cellSize: t.Optional(t.Integer({ minimum: 8, maximum: 80 })),
          symbols: t.Optional(t.Boolean()),
          grid: t.Optional(t.Boolean()),
          numbers: t.Optional(t.Boolean()),
          legend: t.Optional(t.Boolean()),
          showTitle: t.Optional(t.Boolean()),
          gridColor: t.Optional(t.String()),
          gridContrast: t.Optional(t.Boolean()),
          includeMetrics: t.Optional(t.Boolean()),
        }),
        detail: {
          tags: ['Charts'],
          summary: 'Stateless preview render without creating or modifying any chart in the library',
          description: 'Accepts rows/symbolRows/cells + optional palette and ops, and returns PNG, SVG, ASCII or JSON metrics without saving anything to the database.',
        },
      },
    )
    .get(
      '/api/charts/:id',
      ({ params, query, set, authCtx }) => {
        try {
          const record = charts.getChart(db, params.id, ownerOf(authCtx));
          setEtag(set, record.version);
          const format = (query.format ?? 'full').toLowerCase();
          const fieldsRaw = query.fields?.trim();
          let payload: Record<string, unknown>;
          if (format === 'ascii') {
            return new Response(chartToAscii(docOf(record), { numbers: parseBool(query.numbers, true), legend: parseBool(query.legend, true) }), {
              headers: { 'content-type': 'text/plain; charset=utf-8' },
            });
          } else if (format === 'rows') {
            const { cells: _cells, layers: _layers, ...rest } = record;
            payload = { ...rest, rows: chartToSymbolRows(docOf(record)) };
          } else if (format === 'rle') {
            const { cells: _cells, layers: _layers, ...rest } = record;
            payload = { ...rest, rleRows: chartToRleRows(docOf(record)) };
          } else if (format === 'full') {
            payload = record as unknown as Record<string, unknown>;
          } else {
            set.status = 400;
            return { error: 'format must be "full", "rows", "rle" or "ascii".', field: 'format', allowed: ['full', 'rows', 'rle', 'ascii'] };
          }
          if (fieldsRaw) {
            const wanted = new Set(fieldsRaw.split(',').map((f) => f.trim()).filter(Boolean));
            const projected: Record<string, unknown> = {};
            for (const key of wanted) {
              if (key in payload) projected[key] = payload[key];
            }
            return projected;
          }
          return payload;
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({
          format: t.Optional(t.String({ description: '"full" (default), "rows" (symbol grid), "rle" (run-length encoded) or "ascii"' })),
          fields: t.Optional(t.String({ description: 'Optional comma-separated field projection, e.g. "id,title,version,palette,rows"' })),
          numbers: t.Optional(t.String()),
          legend: t.Optional(t.String()),
        }),
        detail: { tags: ['Charts'], summary: 'Get a chart (supports compact ?format=rows|rle|ascii and ?fields= projection)' },
      },
    )
    .patch(
      '/api/charts/:id',
      ({ params, body, request, query, set, authCtx }) => {
        try {
          const meta = resolveActorMeta(request, authCtx, body as { expectedVersion?: number; actor?: string; source?: string }, query);
          const patch: { title?: string; gauge?: unknown; pattern?: unknown; activeLayerId?: string } = {};
          if (body.title !== undefined) patch.title = body.title;
          if (Object.prototype.hasOwnProperty.call(body, 'gauge')) patch.gauge = body.gauge;
          if (Object.prototype.hasOwnProperty.call(body, 'pattern')) patch.pattern = body.pattern;
          if (body.activeLayerId !== undefined) patch.activeLayerId = body.activeLayerId;
          const record = charts.patchChart(db, params.id, patch, ownerOf(authCtx), meta);
          setEtag(set, record.version);
          broadcastChart(params.id, {
            version: record.version,
            updatedAt: record.updatedAt,
            actor: meta.actor,
            source: meta.source,
            note: 'metadata',
            kind: 'patch',
          });
          return record;
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({
          expectedVersion: t.Optional(t.String()),
        }),
        body: t.Object({
          title: t.Optional(t.String()),
          gauge: t.Optional(
            t.Any({
              description:
                'Swatch/gauge { swatchWidthCm, swatchHeightCm, stitches, rows, yarn? } or null to clear. Omit to leave unchanged.',
            }),
          ),
          pattern: t.Optional(
            t.Any({
              description:
                'Written-pattern settings { mode?: "flat"|"round"|"c2c", start?: "left"|"right", rowWord?: string, notes?: string } or null to clear. Omit to leave unchanged.',
            }),
          ),
          activeLayerId: t.Optional(t.String({ description: 'Active layer id for ops that omit layerId.' })),
          expectedVersion: t.Optional(t.Integer({ minimum: 1, description: 'Optional optimistic concurrency version guard.' })),
          actor: t.Optional(t.String()),
          source: t.Optional(t.String()),
        }),
        detail: { tags: ['Charts'], summary: 'Update chart metadata (title, swatch gauge, pattern settings and/or active layer)' },
      },
    )
    .delete(
      '/api/charts/:id',
      ({ params, query, request, set, authCtx }) => {
        try {
          const meta = resolveActorMeta(request, authCtx, undefined, query);
          return { ...charts.deleteChart(db, params.id, ownerOf(authCtx), meta), trashed: true };
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({ expectedVersion: t.Optional(t.String({ description: 'Optimistic concurrency version precondition (or If-Match header)' })) }),
        detail: { tags: ['Charts'], summary: 'Move a chart to trash (soft delete; restore via /api/trash/charts/{id}/restore)' },
      },
    )
    .post(
      '/api/charts/:id/ops',
      ({ params, body, query, request, set, authCtx }) => {
        try {
          const owner = ownerOf(authCtx);
          const dryRun = body.dryRun === true || parseBool(query.dryRun, false);
          if (dryRun) {
            const current = charts.getChart(db, params.id, owner);
            return dryRunChartOps(docOf(current), body.ops as ChartOp[]);
          }
          const meta = resolveActorMeta(request, authCtx, body, query);
          const result = charts.applyChartOps(db, params.id, body.ops as ChartOp[], body.note, owner, meta);
          setEtag(set, result.chart.version);
          broadcastChart(params.id, {
            version: result.chart.version,
            updatedAt: result.chart.updatedAt,
            actor: meta.actor,
            source: meta.source,
            note: body.note ?? null,
            kind: 'ops',
          });
          return result;
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({
          dryRun: t.Optional(t.String({ description: '1 — simulate ops and return affected bbox + colour counts without saving' })),
          expectedVersion: t.Optional(t.String({ description: 'Optimistic concurrency version precondition (or use If-Match header)' })),
        }),
        body: t.Object({
          ops: t.Array(t.Any(), {
            maxItems: LIMITS.maxOps,
            description:
              `Batch of operations applied atomically (maximum ${LIMITS.maxOps} per request). Op types: set, clear, rect, fill, line, stamp, replaceColor, swapColors, shift, flip, moveRegion, flipRegion, rotateRegion, tileRegion, scaleRegion, resize, paletteAdd, paletteUpdate, paletteRemove, layerAdd, layerDuplicate, layerRename, layerUpdate, layerRemove, layerReorder, layerActivate, layerGroupCreate, layerGroupRename, layerGroupRemove, layerGroupAssign, layerGroupUnassign. Drawing ops default to the active layer (override with layerId or allLayers:true).`,
          }),
          note: t.Optional(t.String({ description: 'Optional snapshot label shown in version history' })),
          expectedVersion: t.Optional(t.Integer({ minimum: 1, description: 'Optimistic concurrency version guard; returns 409 with diff on mismatch.' })),
          dryRun: t.Optional(t.Boolean({ description: 'When true, returns affected bbox and color counts without modifying the chart.' })),
          actor: t.Optional(t.String({ description: 'Optional actor label recorded in version history.' })),
          source: t.Optional(t.String({ description: 'Optional source label (e.g. web, mcp, api).' })),
          coalesce: t.Optional(t.Boolean({ description: 'When true, reuse the latest version snapshot if actor, source, and note match.' })),
        }),
        detail: {
          tags: ['Charts'],
          summary: 'Apply a batch of drawing / palette operations',
          description: [
            'Coordinates are 1-based. All ops in the batch are applied atomically; if one fails nothing is saved.',
            '',
            'Ops:',
            '- `{"type":"set","cells":[[row,col,"colorId|null"], ...]}` — set individual cells (null erases)',
            '- `{"type":"rect","row1":1,"col1":1,"row2":5,"col2":5,"color":"blue","outline":false}` — filled/outline rectangle',
            '- `{"type":"fill","row":3,"col":4,"color":"blue"}` — flood fill connected area (optional: `connectivity`:4|8, `mode`:"connected"|"all", `matchColors`:["red","pink"], `sampleAllLayers`:true, `clip`:{row1,col1,row2,col2}|{cells:["row,col"]})',
            '- `{"type":"line","row1":1,"col1":1,"row2":8,"col2":8,"color":"blue"}` — Bresenham line',
            '- `{"type":"clear","row1":1,"col1":1,"row2":4,"col2":4}` — erase a rectangle',
            '- `{"type":"stamp","row":3,"col":4,"pattern":["x.x",".x."],"mapping":{"x":"red"}}` — paste ASCII art (`.` and space are transparent; chars fall back to palette symbols/ids)',
            '- `{"type":"replaceColor","from":"red","to":"blue"}` — replace one color with another everywhere (`null` clears)',
            '- `{"type":"swapColors","a":"red","b":"blue"}` — swap the cells of two colors with each other',
            '- `{"type":"shift","dRow":1,"dCol":-1}` — move all cells',
            '- `{"type":"flip","axis":"horizontal"}` — mirror the whole chart left↔right (or `"vertical"`)',
            '- `{"type":"moveRegion","row1":8,"col1":5,"row2":13,"col2":9,"dRow":0,"dCol":4,"copy":false}` — move a rectangular section by (dRow, dCol); set `"copy":true` to duplicate it and leave the source in place',
            '- `{"type":"flipRegion","row1":8,"col1":5,"row2":13,"col2":9,"axis":"horizontal"}` — mirror a rectangular section in place (`"horizontal"` or `"vertical"`)',
            '- `{"type":"rotateRegion","row1":8,"col1":5,"row2":13,"col2":9,"direction":"cw"}` — rotate a rectangular section 90° right (`"cw"`, clockwise) or left (`"ccw"`); the rotated block is anchored at the section top-left and clipped to the grid',
            '- `{"type":"resize","width":30,"height":30,"offsetRow":0,"offsetCol":0}` — resize the canvas; optional offsets shift existing content in the new grid (positive = add rows above / columns left and push content right/down; negative = crop from the top/left). Default offsets 0 crop/pad from the bottom-right',
            '- `{"type":"swapColors","a":"red","b":"blue"}` — swap all cells of color a with color b',
            '- `{"type":"paletteAdd","color":{"name":"Teal","hex":"#009688"}}` — add a color (symbol auto-assigned)',
            '- `{"type":"paletteUpdate","id":"teal","hex":"#00bcd4"}` — change color name/hex/symbol',
            '- `{"type":"paletteRemove","id":"teal"}` — remove color (its cells are cleared)',
            '- `{"type":"layerAdd","name":"Details"}` — add a blank layer on top and make it active',
            '- `{"type":"layerDuplicate","id":"base","name":"Base copy"}` — duplicate a layer above itself and make it active',
            '- `{"type":"layerRename","id":"base","name":"Background"}` — rename a layer',
            '- `{"type":"layerUpdate","id":"base","visible":false}` — show/hide or lock/unlock a layer (`visible`, `locked`)',
            '- `{"type":"layerRemove","id":"layer-2"}` — remove a layer (the last layer cannot be removed)',
            '- `{"type":"layerReorder","id":"layer-2","toIndex":0}` — move a layer in the bottom-to-top stack',
            '- `{"type":"layerActivate","id":"layer-2"}` — set the active layer; drawing ops default to the active layer (pass `layerId` per op or `allLayers:true` to target other layers)',
            '- `{"type":"layerGroupCreate","name":"Face","layerIds":["layer-2","layer-3"]}` — group layers into a folder (kept contiguous; defaults to the active layer)',
            '- `{"type":"layerGroupRename","id":"group-1","name":"Outline"}` — rename a layer group',
            '- `{"type":"layerGroupAssign","id":"group-1","layerIds":["layer-4"]}` — move layers into an existing group',
            '- `{"type":"layerGroupUnassign","layerIds":["layer-2"]}` — remove layers from their group (ungroup a single layer or pass `id`)',
            '- `{"type":"layerGroupRemove","id":"group-1"}` — dissolve a group and keep its layers',
          ].join('\n'),
        },
      },
    )
    .post(
      '/api/charts/:id/repeats/split',
      ({ params, body, query, request, set, authCtx }) => {
        try {
          const owner = ownerOf(authCtx);
          const current = charts.getChart(db, params.id, owner);
          const doc: ChartDoc = { ...docOf(current), layers: current.layers, activeLayerId: current.activeLayerId };
          const detection = detectRepeatsInChart(doc, {
            layerId: body.layerId,
            allowTransforms: body.allowTransforms,
          });
          if (!detection.match) {
            throw new ChartError(`No repeating pattern was found on layer "${detection.layerName}".`);
          }
          const plan = planRepeatSplit(doc, detection.match);
          if (!plan.ok) throw new ChartError(plan.reason);
          const meta = resolveActorMeta(request, authCtx, body, query);
          const result = charts.applyChartOps(
            db,
            params.id,
            plan.ops,
            body.note ?? `Split repeating pattern into ${detection.match.copies.length} layers`,
            owner,
            meta,
          );
          setEtag(set, result.chart.version);
          broadcastChart(params.id, {
            version: result.chart.version,
            updatedAt: result.chart.updatedAt,
            actor: meta.actor,
            source: meta.source,
            note: body.note ?? `Split repeating pattern into ${detection.match.copies.length} layers`,
            kind: 'ops',
          });
          return {
            ...result,
            detection,
            copyLayers: plan.copyLayers,
            layerCount: plan.layerCount,
          };
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({
          expectedVersion: t.Optional(t.String({ description: 'Optimistic concurrency version precondition (or use If-Match header)' })),
        }),
        body: t.Object({
          layerId: t.Optional(t.String({ description: 'Layer holding the repeat (defaults to the active layer)' })),
          allowTransforms: t.Optional(t.Boolean({ description: 'Accept mirrored/rotated copies (default true)' })),
          note: t.Optional(t.String({ description: 'Optional snapshot label for version history' })),
          expectedVersion: t.Optional(t.Integer({ minimum: 1, description: 'Optimistic concurrency guard; returns 409 with diff on mismatch.' })),
          actor: t.Optional(t.String({ description: 'Optional actor label recorded in version history.' })),
          source: t.Optional(t.String({ description: 'Optional source label (e.g. web, mcp, api).' })),
        }),
        detail: {
          tags: ['Charts'],
          summary: 'Split a repeating pattern into one layer per copy',
          description:
            'Detects the repeat on the active layer (or `layerId`), then atomically moves each copy onto its own layer. ' +
            'Copy 1 reuses the existing layer; copies 2..N become new layers (max 32 layers total). Transformed and edge-clipped copies are included. ' +
            'Requires `If-Match` / `expectedVersion` like other mutations.',
        },
      },
    )
    .post(
      '/api/charts/:id/ai-edit',
      async ({ params, body, set, authCtx }) => {
        try {
          const owner = ownerOf(authCtx);
          requireAuthCtx(authCtx);
          const current = charts.getChart(db, params.id, owner);
          const suggestion = await chartAiEdit.suggestChartAiEdit({
            prompt: body.prompt,
            doc: docOf(current),
            activeColorId: body.activeColorId,
          });
          return { ...suggestion, baseVersion: current.version };
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        body: t.Object({
          prompt: t.String({ minLength: 1, maxLength: 600 }),
          activeColorId: t.Optional(t.String({ maxLength: 64 })),
        }),
        detail: {
          tags: ['Charts'],
          summary: 'Generate validated ChartOp edits from a natural-language prompt using Gemini API',
          description:
            'Inspects the chart dimensions, palette, and (up to 64×64) symbol rows, returns a validated atomic ChartOp batch plus summary without mutating the chart so the client can apply it through undo/redo history.',
        },
      },
    )
    .put(
      '/api/charts/:id/state',
      ({ params, body, query, request, set, authCtx }) => {
        try {
          const owner = ownerOf(authCtx);
          const input: charts.ReplaceStateRequest = {
            width: body.width,
            height: body.height,
            cells: body.cells as number[][] | undefined,
            rows: body.rows as string[] | undefined,
            symbolRows: body.symbolRows as string[] | undefined,
            mapping: body.mapping as Record<string, string | null> | undefined,
            palette: body.palette as PaletteInputColor[] | undefined,
            layers: body.layers,
            layerGroups: body.layerGroups,
            activeLayerId: body.activeLayerId,
            note: body.note,
          };
          if (Object.prototype.hasOwnProperty.call(body, 'gauge')) input.gauge = body.gauge;
          if (Object.prototype.hasOwnProperty.call(body, 'pattern')) input.pattern = body.pattern;
          const dryRun = body.dryRun === true || parseBool(query.dryRun, false);
          if (dryRun) {
            const diff = charts.previewReplaceChartState(db, params.id, input, owner);
            return { dryRun: true, diff, affectedBbox: diff.bbox, changedCellsCount: diff.changedCellsCount };
          }
          const meta = resolveActorMeta(request, authCtx, body, query);
          const record = charts.replaceChartState(db, params.id, input, owner, meta);
          setEtag(set, record.version);
          broadcastChart(params.id, {
            version: record.version,
            updatedAt: record.updatedAt,
            actor: meta.actor,
            source: meta.source,
            note: input.note ?? null,
            kind: 'state',
          });
          return record;
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({
          dryRun: t.Optional(t.String()),
          expectedVersion: t.Optional(t.String()),
        }),
        body: t.Object({
          width: t.Optional(t.Integer({ minimum: 1, maximum: 200, description: 'Optional new width (defaults to current width; inferred from rows/cells for grid import)' })),
          height: t.Optional(t.Integer({ minimum: 1, maximum: 200, description: 'Optional new height (defaults to current height; inferred from rows/cells for grid import)' })),
          cells: t.Optional(t.Array(t.Array(t.Integer()), { description: 'rows x cols matrix of palette indices (-1 = empty)' })),
          rows: t.Optional(t.Array(t.String(), { description: 'Symbol-grid rows as an alternative to cells (e.g. ["DDTT..", "DDTT.."])' })),
          symbolRows: t.Optional(t.Array(t.String(), { description: 'Alias for rows' })),
          mapping: t.Optional(t.Record(t.String(), t.Union([t.String(), t.Null()]), { description: 'Optional char → color override used with rows' })),
          palette: paletteInput,
          layers: t.Optional(t.Any({ description: 'Optional full layers array [{ id, name, visible?, locked?, groupId?, cells }, ...] bottom-to-top. Replaces cells with the flattened visible composite. Used by undo/redo snapshots.' })),
          layerGroups: t.Optional(t.Any({ description: 'Optional layer group definitions [{ id, name }, ...] referenced by layers[].groupId.' })),
          activeLayerId: t.Optional(t.String({ description: 'Active layer id when restoring a layered state.' })),
          note: t.Optional(t.String()),
          gauge: t.Optional(t.Any({ description: 'Optional swatch/gauge to set alongside the state, or null to clear; omit to keep the current gauge.' })),
          pattern: t.Optional(t.Any({ description: 'Optional pattern settings to set alongside the state, or null to clear; omit to keep the current settings.' })),
          expectedVersion: t.Optional(t.Integer({ minimum: 1 })),
          dryRun: t.Optional(t.Boolean()),
          actor: t.Optional(t.String()),
          source: t.Optional(t.String()),
        }),
        detail: {
          tags: ['Charts'],
          summary: 'Replace the whole grid state (used by undo/redo, resize undo and bulk import)',
          description:
            'Pass either `cells` (numeric matrix), `rows` (symbol-grid strings), or `layers` (full layer stack) plus optional `palette`. ' +
            'Example bulk import without numeric indices: `{ "palette": [{"name":"Tan","hex":"#d2a679"},{"name":"Brown","hex":"#5b3a29","symbol":"D"}], "rows": ["DD..", "DDDD"] }`.',
        },
      },
    )
    .get(
      '/api/charts/:id/render',
      ({ params, query, set, authCtx }) => {
        try {
          const record = charts.getChart(db, params.id, ownerOf(authCtx));
          const doc = docOf(record);
          const format = (query.format ?? 'png').toLowerCase();
          if (!['png', 'svg', 'pdf', 'xlsx', 'docx'].includes(format)) {
            set.status = 400;
            return { error: 'format must be "png", "svg", "pdf", "xlsx" or "docx".' };
          }
          const opts = renderOptionsFromQuery(query);
          if (format === 'svg' && (query.layout === 'stitchfiddle' || query.layout === 'grid')) {
            opts.layout = 'stitchfiddle';
          }
          const slice = sliceFromQuery(query, doc);
          const download = parseBool(query.download, false);
          const base = slugify(doc.title);

          const pageCols = parseOptionalInt(query.pageCols, 1, 200) ?? doc.width;
          const pageRows = parseOptionalInt(query.pageRows, 1, 200) ?? doc.height;
          const plan = planPages(doc.width, doc.height, pageCols, pageRows);
          const multiPage = plan.totalPages > 1;
          let pageIndex: number | undefined;
          if (query.page !== undefined && query.page !== '') {
            const parsed = Number.parseInt(query.page, 10);
            if (!Number.isInteger(parsed) || parsed < 1 || parsed > plan.totalPages) {
              set.status = 400;
              return { error: `page must be between 1 and ${plan.totalPages}.` };
            }
            pageIndex = parsed;
          }
          const pageDigits = Math.max(2, String(plan.totalPages).length);
          const padPage = (n: number) => String(n).padStart(pageDigits, '0');
          const pageLabel = (p: (typeof plan.pages)[number]) =>
            pageLabelOf(p, { width: doc.width, height: doc.height, startRow: opts.startRow, startCol: opts.startCol });

          if (format === 'xlsx' || format === 'docx') {
            const data =
              format === 'xlsx'
                ? renderChartXLSX(doc, { ...opts, showSymbols: opts.showSymbols ?? CRAFTS[doc.craft].showSymbols })
                : renderChartDOCX(doc, { ...opts, showSymbols: opts.showSymbols ?? CRAFTS[doc.craft].showSymbols });
            const headers: Record<string, string> = {
              'content-type':
                format === 'xlsx'
                  ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                  : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              'cache-control': 'no-cache',
            };
            if (download) headers['content-disposition'] = `attachment; filename="${base}.${format}"`;
            return new Response(Buffer.from(data), { headers });
          }

          if (format === 'pdf') {
            const pageSize = query.pageSize === 'letter' ? 'letter' : 'a4';
            const orientation =
              query.orientation === 'portrait' || query.orientation === 'landscape' || query.orientation === 'auto'
                ? query.orientation
                : 'auto';
            let pdfOpts: Parameters<typeof renderChartPDF>[1] = { ...opts, pageSize, orientation };
            let fileSuffix = '';
            if (multiPage && pageIndex !== undefined) {
              const p = plan.pages[pageIndex - 1]!;
              pdfOpts = {
                ...pdfOpts,
                slice: { rowStart: p.rowStart, rowEnd: p.rowEnd, colStart: p.colStart, colEnd: p.colEnd },
                pageLabel: pageLabel(p),
              };
              fileSuffix = `-page-${padPage(p.page)}`;
            } else if (multiPage) {
              pdfOpts = { ...pdfOpts, pageCols, pageRows };
            } else if (slice) {
              pdfOpts = { ...pdfOpts, slice };
            }
            if (opts.showSymbols === undefined) pdfOpts.showSymbols = CRAFTS[doc.craft].showSymbols;
            const pdf = renderChartPDF(doc, pdfOpts);
            const headers: Record<string, string> = { 'content-type': 'application/pdf', 'cache-control': 'no-cache' };
            if (download) headers['content-disposition'] = `attachment; filename="${base}${fileSuffix}.pdf"`;
            return new Response(Buffer.from(pdf), { headers });
          }

          // Multi-page export without an explicit page → ZIP archive of every page image.
          if (multiPage && pageIndex === undefined) {
            const entries = plan.pages.map((p) => {
              const pageOpts: RenderOptions = {
                ...opts,
                slice: { rowStart: p.rowStart, rowEnd: p.rowEnd, colStart: p.colStart, colEnd: p.colEnd },
                pageLabel: pageLabel(p),
              };
              const data =
                format === 'svg'
                  ? new TextEncoder().encode(renderChartSVG(doc, pageOpts))
                  : renderChartPNG(doc, pageOpts);
              return { name: `${base}-page-${padPage(p.page)}.${format}`, data };
            });
            const zip = createZip(entries);
            return new Response(Buffer.from(zip), {
              headers: {
                'content-type': 'application/zip',
                'content-disposition': `attachment; filename="${base}-pages.zip"`,
                'cache-control': 'no-cache',
              },
            });
          }

          let fileSuffix = '';
          if (multiPage) {
            const p = plan.pages[(pageIndex ?? 1) - 1]!;
            opts.slice = { rowStart: p.rowStart, rowEnd: p.rowEnd, colStart: p.colStart, colEnd: p.colEnd };
            opts.pageLabel = pageLabel(p);
            fileSuffix = `-page-${padPage(p.page)}`;
          } else if (slice) {
            opts.slice = slice;
          }

          if (format === 'svg') {
            const headers: Record<string, string> = { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'no-cache' };
            if (download) headers['content-disposition'] = `attachment; filename="${base}${fileSuffix}.svg"`;
            return new Response(renderChartSVG(doc, opts), { headers });
          }
          const png = renderChartPNG(doc, opts);
          const headers: Record<string, string> = { 'content-type': 'image/png', 'cache-control': 'no-cache' };
          if (download) headers['content-disposition'] = `attachment; filename="${base}${fileSuffix}.png"`;
          return new Response(Buffer.from(png), { headers });
        } catch (err) {
          if (err instanceof charts.NotFoundError || err instanceof ChartError) return handleError(set, err);
          throw err;
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({
          format: t.Optional(t.String({ description: '"png" (default), "svg", "pdf", "xlsx" or "docx"' })),
          cellSize: t.Optional(t.String({ description: '8–80 px per cell (default 28; PDF default 18 pt fitted to page)' })),
          cells: t.Optional(t.String({ description: '1/0 — draw colored cells (0 = legend-only key sheet; PDF and SVG/PNG)' })),
          grid: t.Optional(t.String({ description: '1/0 — draw grid lines' })),
          symbols: t.Optional(t.String({ description: '1/0 — draw color symbols inside cells (default: craft dependent)' })),
          numbers: t.Optional(t.String({ description: '1/0 — draw row/column numbers' })),
          legend: t.Optional(t.String({ description: '1/0 — draw color legend below the chart' })),
          title: t.Optional(t.String({ description: '1/0 — draw the chart title' })),
          borderOpacity: t.Optional(t.String({ description: '0–1 — opacity/darkness of the outer chart border (default 0.55)' })),
          borderWidth: t.Optional(t.String({ description: '0–8 — width of the outer chart border (default 1.5)' })),
          gridOpacity: t.Optional(t.String({ description: '0–2 — multiplier for grid line darkness (default 1, 0 hides lines)' })),
          gridColor: t.Optional(t.String({ description: 'Grid line color as #rrggbb (default #000000)' })),
          gridContrast: t.Optional(t.String({ description: '1/0 — auto-switch grid lines to a contrasting color over dark cells' })),
          startCol: t.Optional(t.String({ description: 'Starting column number printed at the rightmost column (default 1; numbering runs right to left; labels shift only)' })),
          startRow: t.Optional(t.String({ description: 'Starting row number printed beside the bottom row (default 1; numbering runs bottom to top)' })),
          majorEvery: t.Optional(t.String({ description: 'Highlight every Nth grid line (default 10; 0 disables)' })),
          minorEvery: t.Optional(t.String({ description: 'Secondary grid highlight interval (default 5; 0 disables)' })),
          row1: t.Optional(t.String({ description: 'Optional slice top row (1-based, inclusive) for exporting a selected area' })),
          row2: t.Optional(t.String({ description: 'Optional slice bottom row' })),
          col1: t.Optional(t.String({ description: 'Optional slice left column' })),
          col2: t.Optional(t.String({ description: 'Optional slice right column' })),
          pageCols: t.Optional(t.String({ description: 'Columns per printed page when splitting the chart (default: full width)' })),
          pageRows: t.Optional(t.String({ description: 'Rows per printed page when splitting the chart (default: full height)' })),
          page: t.Optional(t.String({ description: '1-based page to render when splitting; omit to receive a ZIP of pages (PNG/SVG) or one multi-page PDF' })),
          pageSize: t.Optional(t.String({ description: 'PDF page size: "a4" (default) or "letter"' })),
          orientation: t.Optional(t.String({ description: 'PDF orientation: "auto" (default), "portrait" or "landscape"' })),
          layout: t.Optional(t.String({ description: 'SVG layout: "standard" (default) or "stitchfiddle" (Grid rect layers + rulers, re-importable)' })),
          download: t.Optional(t.String({ description: '1 — send as an attachment' })),
        }),
        detail: {
          tags: ['Charts'],
          summary: 'Render the chart as PNG, SVG, vector PDF, XLSX or DOCX (preview / printable chart / download)',
          description:
            'Printed numbers use Stitch Fiddle ordering: columns count right to left (column 1 at the right) and rows count bottom to top (row 1 at the bottom); slice `row1`/`col1` coordinates remain top-left API coordinates. ' +
            'Customize grid/border darkness and thickness, toggle cells/numbers/symbols/legend/title, export a selected area with `row1`/`row2`/`col1`/`col2`, and split large charts into printable pages with `pageCols`/`pageRows`. ' +
            'PNG/SVG splits return a ZIP of page images (or one page image with `page=N`); PDF returns a single vector PDF containing every page (or one page with `page=N`). ' +
            'Set `cells=0` for a legend-only key sheet. `startCol`/`startRow` shift printed numbers and `majorEvery`/`minorEvery` set grid highlight intervals (including PDF). ' +
            'Add `layout=stitchfiddle` with `format=svg` for a Stitch Fiddle-style layered SVG (`<g id="Grid">` one rect per cell, grid highlights, ruler numbers) that can be re-imported. ' +
            '`format=xlsx` returns a colored Excel workbook (Chart + Legend sheets); `format=docx` returns a Word document with the chart image, legend and written rows.',
        },
      },
    )
    .get(
      '/api/charts/:id/offline',
      ({ params, query, set, authCtx }) => {
        try {
          const owner = ownerOf(authCtx);
          const record = charts.getChart(db, params.id, owner);
          const doc = docOf(record);
          const progress = charts.getChartProgress(db, params.id, owner);
          const html = renderChartOfflineHTML(doc, { initialProgress: progress.state });
          const headers: Record<string, string> = {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-cache',
          };
          if (parseBool(query.download, false)) {
            headers['content-disposition'] = `attachment; filename="${slugify(doc.title)}-offline.html"`;
          }
          return new Response(html, { headers });
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({ download: t.Optional(t.String({ description: '1 — send as an attachment' })) }),
        detail: {
          tags: ['Charts'],
          summary: 'Export a self-contained offline HTML chart + interactive Make mode + pattern sheet',
          description:
            'Returns a single HTML file that embeds the full grid, palette/stitch key, written rows and an interactive Make mode whose progress is saved in the browser (localStorage). ' +
            'The file makes no network requests and works offline from file:// — no server, account or internet needed. Pass `download=1` to send it as an HTML attachment.',
        },
      },
    )
    .get(
      '/api/charts/:id/instructions',
      ({ params, query, set, authCtx }) => {
        try {
          const record = charts.getChart(db, params.id, ownerOf(authCtx));
          const ins = generateInstructions(docOf(record));
          const format = (query.format ?? 'markdown').toLowerCase();
          if (format === 'json') return ins;
          if (format === 'text' || format === 'txt') {
            return new Response(instructionsToText(ins), { headers: { 'content-type': 'text/plain; charset=utf-8' } });
          }
          return new Response(instructionsToMarkdown(ins), { headers: { 'content-type': 'text/markdown; charset=utf-8' } });
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({ format: t.Optional(t.String({ description: 'markdown (default), text or json' })) }),
        detail: { tags: ['Charts'], summary: 'Generate row-by-row written instructions and a color legend' },
      },
    )
    .get(
      '/api/charts/:id/ascii',
      ({ params, query, set, authCtx }) => {
        try {
          const record = charts.getChart(db, params.id, ownerOf(authCtx));
          const text = chartToAscii(docOf(record), { numbers: parseBool(query.numbers, true), legend: parseBool(query.legend, true) });
          return new Response(text, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({ numbers: t.Optional(t.String()), legend: t.Optional(t.String()) }),
        detail: { tags: ['Charts'], summary: 'Token-friendly ASCII map of the chart (legend + grid)' },
      },
    )

    .get(
      '/api/charts/:id/repeats',
      ({ params, query, set, authCtx }) => {
        try {
          const record = charts.getChart(db, params.id, ownerOf(authCtx));
          const doc: ChartDoc = { ...docOf(record), layers: record.layers, activeLayerId: record.activeLayerId };
          return detectRepeatsInChart(doc, {
            layerId: query.layerId,
            allowTransforms: query.allowTransforms === undefined ? true : parseBool(query.allowTransforms, true),
          });
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({
          layerId: t.Optional(t.String({ description: 'Layer to inspect (defaults to the active layer)' })),
          allowTransforms: t.Optional(t.String({ description: 'Set 0/false to ignore mirrored/rotated copies (default true)' })),
        }),
        detail: {
          tags: ['Charts'],
          summary: 'Detect a repeating pattern on the active layer',
          description:
            'Scans the active layer (or `layerId`) for the smallest repeating motif tiled left↔right and/or top↔bottom. ' +
            'Accepts mirrored and rotated copies (square motifs for 90°/270° rotations) and partially clipped copies at the chart edge; each copy reports its transform and clipping. ' +
            'Returns 1-based content bounds, motif size, gaps, repeat counts, per-copy details, a pattern signature and whether the repeat can be split into one layer per copy.',
        },
      },
    )
    .get(
      '/api/charts/:id/check',
      ({ params, set, authCtx }) => {
        try {
          const record = charts.getChart(db, params.id, ownerOf(authCtx));
          return checkPattern(docOf(record));
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        detail: {
          tags: ['Charts'],
          summary: 'Check the chart for stitch-count errors and craft hygiene warnings',
          description:
            'For knitting/crochet charts (or any chart whose palette entries carry stitch metadata), compares each row\'s consumed stitches with the previous row\'s produced stitches — accounting for increases, decreases, yarn overs and no-stitch spacers. ' +
            'Also reports empty rows, colorwork row warnings and per-row stitch/color counts.',
        },
      },
    )
    .get(
      '/api/charts/:id/progress',
      ({ params, set, authCtx }) => {
        try {
          return charts.getChartProgress(db, params.id, ownerOf(authCtx));
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        detail: {
          tags: ['Charts'],
          summary: 'Get personal make-mode progress (cursor, direction, dimming and marked cells)',
          description: 'Returns the saved follow-along state for this chart, or a sensible default (row 1, dim except current) when none has been saved yet.',
        },
      },
    )
    .put(
      '/api/charts/:id/progress',
      ({ params, body, set, authCtx }) => {
        try {
          return charts.saveChartProgress(db, params.id, body, ownerOf(authCtx));
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        body: t.Any({
          description:
            'Progress object { direction?: "row"|"column"|"diagonal", cursor?: number, start?: "start"|"end", dim?: "done"|"todo"|"except-current"|"none", brightness?: number, done?: string[] }. Values are clamped to the chart grid.',
        }),
        detail: {
          tags: ['Charts'],
          summary: 'Save personal make-mode progress (cursor, direction, dimming and marked cells)',
          description: 'Upserts the progress state for this chart. Invalid values are normalized/clamped to the chart grid; a malformed body (non-object) is rejected.',
        },
      },
    )
    .get(
      '/api/charts/:id/garment',
      ({ params, set, authCtx }) => {
        try {
          return charts.getGarmentLayout(db, params.id, ownerOf(authCtx));
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        detail: {
          tags: ['Charts'],
          summary: 'Get saved Garment Studio layout for a chart',
          description: 'Returns the saved sweater/beanie sizing, gauge, and motif placement layout for this chart, or state: null when none exists yet.',
        },
      },
    )
    .put(
      '/api/charts/:id/garment',
      ({ params, body, set, authCtx }) => {
        try {
          return charts.saveGarmentLayout(db, params.id, body, ownerOf(authCtx));
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        body: t.Any({
          description: 'GarmentLayoutState object containing garment type, gauge, target size, ribbing, guides, wrap settings, and motif placements.',
        }),
        detail: {
          tags: ['Charts'],
          summary: 'Save Garment Studio layout for a chart',
          description: 'Upserts the garment sizing and motif placement state so the user can resume from where they left off.',
        },
      },
    )
    .get(
      '/api/garments',
      ({ set, authCtx }) => {
        try {
          return { garments: garments.listGarments(db, ownerOf(authCtx)) };
        } catch (err) {
          return handleError(set, err);
        }
      },
      { detail: { tags: ['Garments'], summary: 'List standalone saved Garment Studio projects' } },
    )
    .get(
      '/api/garments/schema',
      () => ({
        schemaVersion: GARMENT_LAYOUT_SCHEMA_VERSION,
        schema: GARMENT_LAYOUT_JSON_SCHEMA,
        examples: GARMENT_LAYOUT_EXAMPLES,
        sizePresets: GARMENT_SIZE_PRESETS,
      }),
      {
        detail: {
          tags: ['Garments'],
          summary: 'Published JSON Schema, examples, and size presets for Garment Studio state',
        },
      },
    )
    .post(
      '/api/garments',
      ({ body, query, set, authCtx }) => {
        try {
          const created = garments.createGarment(
            db,
            {
              title: body.title,
              garment: body.garment as 'beanie' | 'sweater' | 'cardigan' | 'mittens' | 'free' | undefined,
              // "cardigan" is a legacy alias: canonical state is garment "sweater" with frontStyle "cardigan".
              state: body.state,
              fromChartId: body.fromChartId,
              strict: body.strict === true || parseBool(query.strict, false),
            },
            ownerOf(authCtx),
          );
          set.status = 201;
          setEtag(set, created.version);
          return created;
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        query: t.Object({
          strict: t.Optional(t.String({ description: '1 — strictly validate state against GarmentLayoutState schema and return field-level errors' })),
        }),
        body: t.Object({
          title: t.Optional(t.String({ maxLength: 100 })),
          garment: t.Optional(t.Union([t.Literal('beanie'), t.Literal('sweater'), t.Literal('cardigan'), t.Literal('mittens'), t.Literal('free')])),
          state: t.Optional(t.Any()),
          fromChartId: t.Optional(t.String()),
          strict: t.Optional(t.Boolean()),
        }),
        detail: { tags: ['Garments'], summary: 'Create a standalone Garment Studio project' },
      },
    )
    .get(
      '/api/garments/:id',
      ({ params, set, authCtx }) => {
        try {
          const record = garments.getGarment(db, params.id, ownerOf(authCtx));
          setEtag(set, record.version);
          return record;
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        detail: { tags: ['Garments'], summary: 'Get a standalone Garment Studio project' },
      },
    )
    .put(
      '/api/garments/:id',
      ({ params, body, query, request, set, authCtx }) => {
        try {
          const expectedVersion = parseExpectedVersion(request, body.expectedVersion, query.expectedVersion);
          const updated = garments.updateGarment(
            db,
            params.id,
            {
              title: body.title,
              state: body.state,
              strict: body.strict === true || parseBool(query.strict, false),
              expectedVersion,
            },
            ownerOf(authCtx),
          );
          setEtag(set, updated.version);
          return updated;
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({
          strict: t.Optional(t.String()),
          expectedVersion: t.Optional(t.String()),
        }),
        body: t.Object({
          title: t.Optional(t.String({ maxLength: 100 })),
          state: t.Optional(t.Any()),
          strict: t.Optional(t.Boolean()),
          expectedVersion: t.Optional(t.Integer({ minimum: 1 })),
        }),
        detail: { tags: ['Garments'], summary: 'Update a standalone Garment Studio project (supports If-Match / expectedVersion & strict validation)' },
      },
    )
    .patch(
      '/api/garments/:id',
      ({ params, body, query, request, set, authCtx }) => {
        try {
          const expectedVersion = parseExpectedVersion(request, body.expectedVersion, query.expectedVersion);
          const updated = garments.updateGarment(
            db,
            params.id,
            {
              title: body.title,
              state: body.state,
              strict: body.strict === true || parseBool(query.strict, false),
              expectedVersion,
            },
            ownerOf(authCtx),
          );
          setEtag(set, updated.version);
          return updated;
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({
          strict: t.Optional(t.String()),
          expectedVersion: t.Optional(t.String()),
        }),
        body: t.Object({
          title: t.Optional(t.String({ maxLength: 100 })),
          state: t.Optional(t.Any()),
          strict: t.Optional(t.Boolean()),
          expectedVersion: t.Optional(t.Integer({ minimum: 1 })),
        }),
        detail: { tags: ['Garments'], summary: 'Patch a standalone Garment Studio project title or state' },
      },
    )
    .get(
      '/api/garments/:id/render',
      ({ params, query, set, authCtx }) => {
        try {
          const { garment, composed } = garments.composeGarmentRecord(db, params.id, ownerOf(authCtx));
          const format = (query.format ?? 'png').toLowerCase();
          if (format !== 'png' && format !== 'svg') {
            set.status = 400;
            return { error: 'format must be "png" or "svg".', field: 'format', allowed: ['png', 'svg'] };
          }
          const viewRaw = (query.view ?? 'mockup').toLowerCase();
          if (viewRaw !== 'mockup' && viewRaw !== 'schematic' && viewRaw !== 'flat') {
            set.status = 400;
            return { error: 'view must be "mockup", "schematic" or "flat".', field: 'view', allowed: ['mockup', 'schematic', 'flat'] };
          }
          const opts = {
            view: viewRaw as GarmentRenderView,
            width: parseOptionalInt(query.width, 420, 1200),
            cellSize: parseOptionalInt(query.cellSize, 4, 28),
            showGrid: parseBool(query.grid, true),
            showNumbers: parseBool(query.numbers, true),
            showLegend: parseBool(query.legend, true),
            showTitle: parseBool(query.title, true),
          };
          const download = parseBool(query.download, false);
          const base = slugify(garment.title);
          if (format === 'svg') {
            const headers: Record<string, string> = { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'no-cache' };
            if (download) headers['content-disposition'] = `attachment; filename="${base}-${viewRaw}.svg"`;
            return new Response(renderGarmentSVG(composed, garment.state, opts), { headers });
          }
          const png = renderGarmentPNG(composed, garment.state, opts);
          const headers: Record<string, string> = { 'content-type': 'image/png', 'cache-control': 'no-cache' };
          if (download) headers['content-disposition'] = `attachment; filename="${base}-${viewRaw}.png"`;
          return new Response(Buffer.from(png), { headers });
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({
          format: t.Optional(t.String({ description: '"png" (default) or "svg"' })),
          view: t.Optional(t.String({ description: '"mockup" (default), "schematic" or "flat"' })),
          width: t.Optional(t.String()),
          cellSize: t.Optional(t.String()),
          grid: t.Optional(t.String()),
          numbers: t.Optional(t.String()),
          legend: t.Optional(t.String()),
          title: t.Optional(t.String()),
          download: t.Optional(t.String()),
        }),
        detail: { tags: ['Garments'], summary: 'Render a garment as mockup, schematic, or flat stitch chart (PNG or SVG)' },
      },
    )
    .get(
      '/api/garments/:id/instructions',
      ({ params, query, set, authCtx }) => {
        try {
          const { garment, composed } = garments.composeGarmentRecord(db, params.id, ownerOf(authCtx));
          const ins = generateGarmentInstructions(composed, garment.state, garment.title);
          const format = (query.format ?? 'markdown').toLowerCase();
          if (format === 'json') return ins;
          if (format === 'text' || format === 'txt') {
            return new Response(garmentInstructionsToText(ins), { headers: { 'content-type': 'text/plain; charset=utf-8' } });
          }
          return new Response(garmentInstructionsToMarkdown(ins), { headers: { 'content-type': 'text/markdown; charset=utf-8' } });
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({ format: t.Optional(t.String({ description: 'markdown (default), text or json' })) }),
        detail: { tags: ['Garments'], summary: 'Generate garment assembly instructions, bands, yarn list and fit notes' },
      },
    )
    .get(
      '/api/garments/:id/export',
      ({ params, query, set, authCtx }) => {
        try {
          const { garment, composed } = garments.composeGarmentRecord(db, params.id, ownerOf(authCtx));
          const exp = buildGarmentExport(composed, garment.state, garment.title);
          const format = (query.format ?? 'json').toLowerCase();
          const download = parseBool(query.download, false);
          const base = slugify(garment.title);
          if (format === 'csv') {
            const headers: Record<string, string> = { 'content-type': 'text/csv; charset=utf-8' };
            if (download) headers['content-disposition'] = `attachment; filename="${base}-export.csv"`;
            return new Response(garmentExportToCsv(exp), { headers });
          }
          if (format === 'markdown' || format === 'md') {
            const ins = generateGarmentInstructions(composed, garment.state, garment.title);
            return new Response(garmentInstructionsToMarkdown(ins), { headers: { 'content-type': 'text/markdown; charset=utf-8' } });
          }
          return exp;
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({
          format: t.Optional(t.String({ description: '"json" (default), "csv" or "markdown"' })),
          download: t.Optional(t.String()),
        }),
        detail: { tags: ['Garments'], summary: 'Export garment yarn list, per-motif color counts, floats and finished dimensions' },
      },
    )
    .get(
      '/api/garments/:id/offline',
      ({ params, query, set, authCtx }) => {
        try {
          const { garment, composed } = garments.composeGarmentRecord(db, params.id, ownerOf(authCtx));
          const html = renderGarmentOfflineHTML(composed, garment.state, garment.title);
          const headers: Record<string, string> = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' };
          if (parseBool(query.download, false)) {
            headers['content-disposition'] = `attachment; filename="${slugify(garment.title)}-offline.html"`;
          }
          return new Response(html, { headers });
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({ download: t.Optional(t.String()) }),
        detail: { tags: ['Garments'], summary: 'Export a self-contained offline HTML garment sheet (mockup + flat chart + yarn list + instructions)' },
      },
    )
    .post(
      '/api/garments/:id/duplicate',
      ({ params, set, authCtx }) => {
        try {
          const copy = garments.duplicateGarment(db, params.id, ownerOf(authCtx));
          set.status = 201;
          setEtag(set, copy.version);
          return copy;
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        detail: { tags: ['Garments'], summary: 'Duplicate a standalone Garment Studio project' },
      },
    )
    .delete(
      '/api/garments/:id',
      ({ params, query, request, set, authCtx }) => {
        try {
          const expectedVersion = parseExpectedVersion(request, undefined, query.expectedVersion);
          return garments.deleteGarment(db, params.id, ownerOf(authCtx), expectedVersion);
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({ expectedVersion: t.Optional(t.String()) }),
        detail: { tags: ['Garments'], summary: 'Delete a standalone Garment Studio project (requires expectedVersion / If-Match)' },
      },
    )
    .post(
      '/api/garment-studio/fit',
      ({ body, set, authCtx }) => {
        try {
          const owner = ownerOf(authCtx);
          const sourcesById: Record<string, GarmentSourceChart> = {};
          const resolvedMotifs = body.motifs.map((m) => {
            if (m.sourceChartId && (!m.sourceWidth || !m.sourceHeight)) {
              const chart = charts.getChart(db, m.sourceChartId, owner);
              sourcesById[chart.id] = {
                id: chart.id,
                title: chart.title,
                width: chart.width,
                height: chart.height,
                palette: chart.palette,
                cells: chart.cells,
              };
              return {
                ...m,
                label: m.label ?? chart.title,
                sourceWidth: m.sourceWidth ?? chart.width,
                sourceHeight: m.sourceHeight ?? chart.height,
              };
            }
            if (m.sourceChartId) {
              try {
                const chart = charts.getChart(db, m.sourceChartId, owner);
                sourcesById[chart.id] = {
                  id: chart.id,
                  title: chart.title,
                  width: chart.width,
                  height: chart.height,
                  palette: chart.palette,
                  cells: chart.cells,
                };
              } catch {
                // Allow stateless inline width/height fitting without requiring saved charts
              }
            }
            if (!m.sourceWidth || !m.sourceHeight) {
              throw new ChartError('Each motif needs either a valid sourceChartId or explicit positive sourceWidth and sourceHeight.');
            }
            return { ...m, sourceWidth: m.sourceWidth, sourceHeight: m.sourceHeight };
          });

          const fitResult = fitGarmentDeterministic({
            ...(body as unknown as Omit<DeterministicFitInput, 'motifs'>),
            motifs: resolvedMotifs,
          });

          let previewSvg: string | undefined;
          let previewPng: string | undefined;
          if (body.includePreview) {
            const composed = composeGarmentCore(fitResult.layout, sourcesById, body.title ?? 'Fitted garment');
            const view = (body.previewView ?? 'mockup') as GarmentRenderView;
            previewSvg = renderGarmentSVG(composed, fitResult.layout, { view, showTitle: true, showLegend: true });
            if (body.previewFormat === 'png') {
              const png = renderGarmentPNG(composed, fitResult.layout, { view, showTitle: true, showLegend: true });
              previewPng = `data:image/png;base64,${Buffer.from(png).toString('base64')}`;
            }
          }

          return {
            ...fitResult,
            dryRun: body.dryRun === true,
            ...(previewSvg ? { previewSvg } : {}),
            ...(previewPng ? { previewPng } : {}),
          };
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        body: t.Object({
          title: t.Optional(t.String()),
          garment: t.Optional(t.Union([t.Literal('beanie'), t.Literal('sweater'), t.Literal('cardigan'), t.Literal('mittens'), t.Literal('free')])),
          size: t.Optional(t.Any({ description: 'Preset id (e.g. "adult-m", "m") or { widthCm, heightCm }' })),
          gauge: t.Optional(t.Any()),
          layout: t.Optional(t.Any()),
          strategy: t.Optional(t.Union([t.Literal('auto'), t.Literal('center'), t.Literal('yoke'), t.Literal('hem'), t.Literal('band'), t.Literal('pocket')])),
          rib: t.Optional(t.Any()),
          beanie: t.Optional(t.Any()),
          sweater: t.Optional(t.Any()),
          cardigan: t.Optional(t.Any()),
          sleeveStyle: t.Optional(t.Union([t.Literal('sleeves'), t.Literal('sleeveless')])),
          sleeveSize: t.Optional(t.Any()),
          measurements: t.Optional(t.Any()),
          cardiganButtons: t.Optional(t.Any()),
          baseYarnHex: t.Optional(t.String()),
          floatThreshold: t.Optional(t.Integer({ minimum: 3, maximum: 15 })),
          wrapX: t.Optional(t.Boolean()),
          snapToRibMultiple: t.Optional(t.Boolean()),
          seed: t.Optional(t.Union([t.String(), t.Number()])),
          dryRun: t.Optional(t.Boolean()),
          includePreview: t.Optional(t.Boolean()),
          previewView: t.Optional(t.Union([t.Literal('mockup'), t.Literal('schematic'), t.Literal('flat')])),
          previewFormat: t.Optional(t.Union([t.Literal('svg'), t.Literal('png')])),
          motifs: t.Array(
            t.Object({
              id: t.Optional(t.String()),
              sourceChartId: t.Optional(t.String()),
              label: t.Optional(t.String()),
              sourceWidth: t.Optional(t.Integer({ minimum: 1, maximum: 200 })),
              sourceHeight: t.Optional(t.Integer({ minimum: 1, maximum: 200 })),
              preferredZone: t.Optional(
                t.Union([
                  t.Literal('custom'),
                  t.Literal('center'),
                  t.Literal('yoke'),
                  t.Literal('hem'),
                  t.Literal('band'),
                  t.Literal('pocket'),
                ]),
              ),
              repeatX: t.Optional(t.Integer({ minimum: 1, maximum: 24 })),
              gapCols: t.Optional(t.Integer({ minimum: 0, maximum: 100 })),
              lockAspect: t.Optional(t.Boolean()),
              flipX: t.Optional(t.Boolean()),
              flipY: t.Optional(t.Boolean()),
              colorMap: t.Optional(t.Record(t.String(), t.String())),
            }),
            { minItems: 1, maxItems: 24 },
          ),
        }),
        detail: {
          tags: ['Garments'],
          summary: 'Deterministic garment fit engine (pure math, zero LLM calls, reproducible with seed)',
          description:
            'Computes motif slot placements, aspect-preserving scales, repeat counts, and rib-multiple snapping from garment type, size, gauge, and motif dimensions. Optionally returns an SVG/PNG preview.',
        },
      },
    )
    .post(
      '/api/garment-studio/ai-fit',
      async ({ body, set, authCtx }) => {
        try {
          requireAuthCtx(authCtx);
          return await garmentAiFit.suggestGarmentAiFit({
            prompt: body.prompt,
            layout: body.layout,
            context: body.context as garmentAiFit.AiFitContext,
          });
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        body: t.Object({
          prompt: t.String({ minLength: 1, maxLength: 600 }),
          layout: t.Any(),
          context: t.Any(),
        }),
        detail: {
          tags: ['Garments'],
          summary: 'Suggest motif placement, scaling, and repeat adjustments using Gemini API',
          description:
            'Takes the current GarmentLayoutState, resolved grid metrics, active warnings, and a natural-language fitting goal, and returns a normalized proposed layout plus a plain-English summary of changes.',
        },
      },
    )
    .get(
      '/api/system/status',
      ({ authCtx, set }) => {
        try {
          requireAuthCtx(authCtx);
          return {
            emailReset: {
              enabled: passwordResetEmailEnabled,
              provider: emailConfig.provider,
              fromValid: emailConfig.fromValid,
              publicUrlValid: emailConfig.publicUrlValid,
              lastError: lastEmailError,
            },
            s3Backup: {
              enabled: Boolean(s3BackupConfig?.enabled),
              intervalHours: s3BackupConfig?.intervalHours ?? 0,
              configError: s3ConfigError,
              lastRunAt: lastS3BackupAt,
              lastError: lastS3BackupError,
            },
          };
        } catch (err) {
          return handleError(set, err);
        }
      },
      { detail: { tags: ['Meta'], summary: 'Safe email reset and S3 backup configuration status (no secrets)' } },
    )
    .get(
      '/api/gauge-presets',
      ({ authCtx, set }) => {
        try {
          const ownerId = ownerOf(authCtx);
          const rows = db
            .select()
            .from(gaugePresets)
            .where(eq(gaugePresets.ownerId, ownerId))
            .orderBy(asc(gaugePresets.createdAt))
            .all();
          return { presets: rows };
        } catch (err) {
          return handleError(set, err);
        }
      },
      { detail: { tags: ['Charts'], summary: 'List saved nicknamed yarn gauge presets for the current user' } },
    )
    .post(
      '/api/gauge-presets',
      ({ authCtx, body, set }) => {
        try {
          const ownerId = ownerOf(authCtx);
          const name = body.name.trim().slice(0, 40);
          if (!name) throw new ChartError('Preset nickname is required.');
          const now = new Date().toISOString();
          const row = {
            id: `gp_${randomUUID().replace(/-/g, '').slice(0, 12)}`,
            ownerId,
            name,
            swatchWidthCm: Math.max(1, Math.min(50, Number(body.swatchWidthCm))),
            swatchHeightCm: Math.max(1, Math.min(50, Number(body.swatchHeightCm))),
            stitches: Math.max(1, Math.min(200, Math.round(Number(body.stitches)))),
            rows: Math.max(1, Math.min(250, Math.round(Number(body.rows)))),
            createdAt: now,
            updatedAt: now,
          };
          db.insert(gaugePresets).values(row).run();
          set.status = 201;
          return row;
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        body: t.Object({
          name: t.String({ minLength: 1, maxLength: 40 }),
          swatchWidthCm: t.Number({ minimum: 1, maximum: 50 }),
          swatchHeightCm: t.Number({ minimum: 1, maximum: 50 }),
          stitches: t.Number({ minimum: 1, maximum: 200 }),
          rows: t.Number({ minimum: 1, maximum: 250 }),
        }),
        detail: { tags: ['Charts'], summary: 'Create a nicknamed yarn gauge preset' },
      },
    )
    .patch(
      '/api/gauge-presets/:id',
      ({ authCtx, params, body, set }) => {
        try {
          const ownerId = ownerOf(authCtx);
          const existing = db
            .select()
            .from(gaugePresets)
            .where(and(eq(gaugePresets.id, params.id), eq(gaugePresets.ownerId, ownerId)))
            .get();
          if (!existing) throw new charts.NotFoundError('Gauge preset not found.');
          const nextName = body.name !== undefined ? body.name.trim().slice(0, 40) : existing.name;
          if (!nextName) throw new ChartError('Preset nickname is required.');
          const updated = {
            ...existing,
            name: nextName,
            swatchWidthCm:
              body.swatchWidthCm !== undefined ? Math.max(1, Math.min(50, Number(body.swatchWidthCm))) : existing.swatchWidthCm,
            swatchHeightCm:
              body.swatchHeightCm !== undefined ? Math.max(1, Math.min(50, Number(body.swatchHeightCm))) : existing.swatchHeightCm,
            stitches: body.stitches !== undefined ? Math.max(1, Math.min(200, Math.round(Number(body.stitches)))) : existing.stitches,
            rows: body.rows !== undefined ? Math.max(1, Math.min(250, Math.round(Number(body.rows)))) : existing.rows,
            updatedAt: new Date().toISOString(),
          };
          db.update(gaugePresets)
            .set({
              name: updated.name,
              swatchWidthCm: updated.swatchWidthCm,
              swatchHeightCm: updated.swatchHeightCm,
              stitches: updated.stitches,
              rows: updated.rows,
              updatedAt: updated.updatedAt,
            })
            .where(and(eq(gaugePresets.id, params.id), eq(gaugePresets.ownerId, ownerId)))
            .run();
          return updated;
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        body: t.Object({
          name: t.Optional(t.String({ minLength: 1, maxLength: 40 })),
          swatchWidthCm: t.Optional(t.Number({ minimum: 1, maximum: 50 })),
          swatchHeightCm: t.Optional(t.Number({ minimum: 1, maximum: 50 })),
          stitches: t.Optional(t.Number({ minimum: 1, maximum: 200 })),
          rows: t.Optional(t.Number({ minimum: 1, maximum: 250 })),
        }),
        detail: { tags: ['Charts'], summary: 'Update a nicknamed yarn gauge preset' },
      },
    )
    .delete(
      '/api/gauge-presets/:id',
      ({ authCtx, params, set }) => {
        try {
          const ownerId = ownerOf(authCtx);
          const existing = db
            .select()
            .from(gaugePresets)
            .where(and(eq(gaugePresets.id, params.id), eq(gaugePresets.ownerId, ownerId)))
            .get();
          if (!existing) throw new charts.NotFoundError('Gauge preset not found.');
          db.delete(gaugePresets).where(and(eq(gaugePresets.id, params.id), eq(gaugePresets.ownerId, ownerId))).run();
          return { ok: true, id: params.id };
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        detail: { tags: ['Charts'], summary: 'Delete a nicknamed yarn gauge preset' },
      },
    )

    /* ---------------------------- Projects -------------------------- */
    .get(
      '/api/projects',
      ({ authCtx }) => {
        const all = projects.listProjects(db, ownerOf(authCtx));
        const allowed = authCtx?.chartIds;
        if (!allowed || allowed.length === 0) return { projects: all };
        const set = new Set(allowed);
        return {
          projects: all.filter((p) => set.has(p.id) || (p.parts.length > 0 && p.parts.every((part) => set.has(part.chartId)))),
        };
      },
      { detail: { tags: ['Projects'], summary: 'List projects with chart parts, grouped garments, totals (newest first)' } },
    )
    .post(
      '/api/projects',
      ({ body, set, authCtx }) => {
        try {
          set.status = 201;
          return projects.createProject(db, body as unknown as projects.CreateProjectRequest, ownerOf(authCtx));
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        body: t.Object({
          title: t.Optional(t.String({ description: 'Project title (default "Untitled project")' })),
          craft: t.Optional(t.String({ description: 'Default craft for inline parts (pixel, cross-stitch, fuse-beads, diamond-painting, knitting, crochet)' })),
          sourceWidth: t.Optional(t.Number({ description: 'Optional source image width in pixels (shared coordinate space)' })),
          sourceHeight: t.Optional(t.Number({ description: 'Optional source image height in pixels (shared coordinate space)' })),
          gauge: t.Optional(
            t.Any({
              description:
                'Optional project-wide swatch/gauge { swatchWidthCm, swatchHeightCm, stitches, rows, yarn? } inherited by parts without their own gauge.',
            }),
          ),
          note: t.Optional(t.String()),
          parts: t.Optional(
            t.Array(t.Any(), {
              description:
                'Chart parts to include (optional). Each part: { label?, placement?: {x,y,width,height}, chartId } to attach an existing chart, ' +
                'or inline chart data: { label?, placement?, chart?: { craft?, title?, width?, height?, palette?, cells?, rows?, symbolRows?, mapping? }, note? } ' +
                '(inline chart fields may also be supplied directly on the part).',
            }),
          ),
          garmentIds: t.Optional(
            t.Array(t.String({ maxLength: 80 }), {
              maxItems: 100,
              description: 'Existing standalone garment ids to group into this project.',
            }),
          ),
        }),
        detail: {
          tags: ['Projects'],
          summary: 'Create a project (group chart parts and/or standalone garments)',
          description: [
            'A project groups charts ("parts") and/or standalone Garment Studio projects that belong to one piece — e.g. a cap body (50×56) and a cuff (80×28), or a sweater with its companion charts.',
            'Each chart part is a normal chart row (own grid, palette, cells, versions and REST/MCP tools) plus a placement box `{x,y,width,height}` in shared project/source pixels.',
            'Parts can be created inline (same fields as POST /api/charts) or attached by `chartId`; existing garments can be grouped by `garmentIds`. A chart or garment can belong to only one project.',
            'A project can start empty (`parts: []` / omitted `parts`) and have charts or garments attached later. All supplied items and the project are created atomically in one transaction.',
            'Edit parts individually via `/api/charts/{partId}/ops`, together via `POST /api/projects/{id}/ops`, attach/detach charts or garments via `/api/projects/{id}/parts` and `/api/projects/{id}/garments`, and render the composite with `GET /api/projects/{id}/render`.',
          ].join('\n'),
        },
      },
    )
    .get(
      '/api/projects/:id',
      ({ params, set, authCtx }) => {
        try {
          return projects.getProject(db, params.id, ownerOf(authCtx));
        } catch (err) {
          return handleError(set, err);
        }
      },
      { params: t.Object({ id: t.String() }), detail: { tags: ['Projects'], summary: 'Get a project with all chart parts and grouped garments' } },
    )
    .patch(
      '/api/projects/:id',
      ({ params, body, request, query, set, authCtx }) => {
        try {
          const meta = resolveActorMeta(request, authCtx, body as { expectedVersion?: number; actor?: string; source?: string }, query);
          const patch: { title?: string; gauge?: unknown } = {};
          if (body.title !== undefined) patch.title = body.title;
          if (Object.prototype.hasOwnProperty.call(body, 'gauge')) patch.gauge = body.gauge;
          return projects.patchProject(db, params.id, patch, ownerOf(authCtx), meta);
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({ expectedVersion: t.Optional(t.String()) }),
        body: t.Object({
          title: t.Optional(t.String()),
          gauge: t.Optional(t.Any({ description: 'Project-wide swatch/gauge object, or null to clear. Omit to leave unchanged.' })),
          expectedVersion: t.Optional(t.Integer({ minimum: 1 })),
        }),
        detail: { tags: ['Projects'], summary: 'Rename a project and/or set its swatch gauge (requires expectedVersion / If-Match)' },
      },
    )
    .delete(
      '/api/projects/:id',
      ({ params, query, request, set, authCtx }) => {
        try {
          const meta = resolveActorMeta(request, authCtx, undefined, query);
          return { ...projects.deleteProject(db, params.id, { keepCharts: parseBool(query.keepCharts, false) }, ownerOf(authCtx), meta), trashed: true };
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({
          keepCharts: t.Optional(t.String({ description: '1 — detach and keep part charts instead of deleting them' })),
          expectedVersion: t.Optional(t.String()),
        }),
        detail: { tags: ['Projects'], summary: 'Move a project (and its part charts by default) to trash; keepCharts=1 detaches charts' },
      },
    )
    .post(
      '/api/projects/:id/parts',
      ({ params, body, request, query, set, authCtx }) => {
        try {
          const ctx = requireAuthCtx(authCtx);
          if (ctx.chartIds && ctx.chartIds.length > 0) {
            const raw = body as Record<string, unknown>;
            const allowed = new Set(ctx.chartIds);
            if (typeof raw.chartId !== 'string' || !allowed.has(raw.chartId)) {
              set.status = 403;
              return {
                error: 'This API key is not scoped to the chart being attached to the project.',
                code: 'API_KEY_CHART_SCOPE_REQUIRED',
              };
            }
          }
          const meta = resolveActorMeta(request, ctx, body as { expectedVersion?: number }, query);
          const input = { ...(body as Record<string, unknown>) };
          delete input.expectedVersion;
          return projects.addProjectPart(db, params.id, input as unknown as projects.ProjectPartInput, ctx.user.id, meta);
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({ expectedVersion: t.Optional(t.String()) }),
        body: t.Any(),
        detail: {
          tags: ['Projects'],
          summary: 'Add a part to a project (attach chartId or inline chart data + placement; requires expectedVersion)',
          description:
            'Body is one part: `{ label?, placement?: {x,y,width,height}, chartId }` or inline chart fields (`craft`, `title`, `width`, `height`, `palette`, `cells`, `rows`, `mapping`) plus `expectedVersion`. ' +
            'Placement defaults to 10 px per cell, stacked below existing parts.',
        },
      },
    )
    .patch(
      '/api/projects/:id/parts/:chartId',
      ({ params, body, request, query, set, authCtx }) => {
        try {
          const meta = resolveActorMeta(request, authCtx, body as { expectedVersion?: number }, query);
          return projects.patchProjectPart(db, params.id, params.chartId, { label: body.label, placement: body.placement }, ownerOf(authCtx), meta);
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String(), chartId: t.String() }),
        query: t.Object({ expectedVersion: t.Optional(t.String()) }),
        body: t.Object({
          label: t.Optional(t.String({ description: 'Part label, e.g. "Cap" or "Cuff"' })),
          placement: t.Optional(
            t.Object({
              x: t.Optional(t.Number()),
              y: t.Optional(t.Number()),
              width: t.Optional(t.Number()),
              height: t.Optional(t.Number()),
            }),
          ),
          expectedVersion: t.Optional(t.Integer({ minimum: 1 })),
        }),
        detail: { tags: ['Projects'], summary: 'Update a part label and/or placement box (requires expectedVersion / If-Match)' },
      },
    )
    .delete(
      '/api/projects/:id/parts/:chartId',
      ({ params, query, request, set, authCtx }) => {
        try {
          const meta = resolveActorMeta(request, authCtx, undefined, query);
          return projects.removeProjectPart(db, params.id, params.chartId, { deleteChart: parseBool(query.deleteChart, false) }, ownerOf(authCtx), meta);
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String(), chartId: t.String() }),
        query: t.Object({
          deleteChart: t.Optional(t.String({ description: '1 — also move the detached chart to trash' })),
          expectedVersion: t.Optional(t.String()),
        }),
        detail: { tags: ['Projects'], summary: 'Remove a part from a project (detaches the chart by default; requires expectedVersion / If-Match)' },
      },
    )
    .post(
      '/api/projects/:id/garments',
      ({ params, body, request, query, set, authCtx }) => {
        try {
          const meta = resolveActorMeta(request, authCtx, body as { expectedVersion?: number; actor?: string; source?: string }, query);
          return projects.addProjectGarment(db, params.id, body.garmentId, ownerOf(authCtx), meta);
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({ expectedVersion: t.Optional(t.String()) }),
        body: t.Object({
          garmentId: t.String({ minLength: 1, description: 'Existing standalone garment id to attach to this project' }),
          expectedVersion: t.Optional(t.Integer({ minimum: 1 })),
        }),
        detail: {
          tags: ['Projects'],
          summary: 'Attach an existing garment to a project (requires expectedVersion / If-Match)',
          description: 'A garment can belong to only one project. Detach it first from its current project before attaching it elsewhere.',
        },
      },
    )
    .delete(
      '/api/projects/:id/garments/:garmentId',
      ({ params, query, request, set, authCtx }) => {
        try {
          const meta = resolveActorMeta(request, authCtx, undefined, query);
          return projects.removeProjectGarment(db, params.id, params.garmentId, ownerOf(authCtx), meta);
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String(), garmentId: t.String() }),
        query: t.Object({ expectedVersion: t.Optional(t.String()) }),
        detail: {
          tags: ['Projects'],
          summary: 'Detach a garment from a project without deleting it (requires expectedVersion / If-Match)',
        },
      },
    )
    .post(
      '/api/projects/:id/ops',
      ({ params, body, request, query, set, authCtx }) => {
        try {
          const meta = resolveActorMeta(request, authCtx, body as { expectedVersion?: number; actor?: string; source?: string }, query);
          const result = projects.applyProjectOps(db, params.id, body.ops as unknown[], body.note, ownerOf(authCtx), meta);
          for (const applied of result.applied) {
            broadcastChart(applied.chartId, {
              version: applied.version,
              updatedAt: result.project.updatedAt,
              actor: meta.actor,
              source: meta.source,
              note: body.note ?? 'Project edit',
              kind: 'ops',
            });
          }
          return result;
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({ expectedVersion: t.Optional(t.String()) }),
        body: t.Object({
          ops: t.Array(t.Any(), {
            maxItems: LIMITS.maxOps,
            description:
              `Chart ops each with a \`part\` selector (chart id or label): e.g. {"part":"Cap","type":"set","cells":[[1,1,"dark"]]}. ` +
              `When the project has one part the selector may be omitted. All ops are validated and applied atomically (maximum ${LIMITS.maxOps} per request).`,
          }),
          note: t.Optional(t.String({ description: 'Optional version note for every affected part' })),
          expectedVersion: t.Optional(t.Integer({ minimum: 1 })),
        }),
        detail: {
          tags: ['Projects'],
          summary: 'Edit one or more parts atomically in a single batch (composite editing)',
          description: [
            'Each op is a regular chart op plus a `part` field naming the part (chart id or label, e.g. `"Cap"` / `"Cuff"`).',
            'Example: `{ "ops": [ { "part": "Cap", "type": "set", "cells": [[1, 25, "dark"]] }, { "part": "Cuff", "type": "replaceColor", "from": "cream", "to": "yellow" } ] }`.',
            'Every affected part gets a new version snapshot (in one SQLite transaction) and the project version increments. If any op fails, nothing changes.',
          ].join('\n'),
        },
      },
    )
    .get(
      '/api/projects/:id/render',
      ({ params, query, set, authCtx }) => {
        try {
          const { doc } = projects.getProjectDoc(db, params.id, ownerOf(authCtx));
          const format = (query.format ?? 'png').toLowerCase();
          if (format !== 'png' && format !== 'svg') {
            set.status = 400;
            return { error: 'format must be "png" or "svg".' };
          }
          const width = query.width !== undefined && query.width !== '' ? parseOptionalInt(query.width, 16, 8000) : undefined;
          let background = '#ffffff';
          if (query.background !== undefined && query.background !== '') background = normalizeHex(query.background);
          const opts = {
            width,
            background,
            showGrid: parseBool(query.grid, false),
            showPartLabels: parseBool(query.labels, false),
          };
          const download = parseBool(query.download, false);
          const base = slugify(doc.title);
          if (format === 'svg') {
            const headers: Record<string, string> = { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'no-cache' };
            if (download) headers['content-disposition'] = `attachment; filename="${base}-composite.svg"`;
            return new Response(renderProjectSVG(doc, opts), { headers });
          }
          const png = renderProjectPNG(doc, opts);
          const headers: Record<string, string> = { 'content-type': 'image/png', 'cache-control': 'no-cache' };
          if (download) headers['content-disposition'] = `attachment; filename="${base}-composite.png"`;
          return new Response(Buffer.from(png), { headers });
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({
          format: t.Optional(t.String({ description: '"png" (default) or "svg"' })),
          width: t.Optional(t.String({ description: 'Output width in px (16–8000, default: project bounds capped at 1400)' })),
          grid: t.Optional(t.String({ description: '1/0 — draw faint cell lines per part' })),
          labels: t.Optional(t.String({ description: '1/0 — draw part labels' })),
          background: t.Optional(t.String({ description: 'Background hex colour (default #ffffff)' })),
          download: t.Optional(t.String({ description: '1 — send as an attachment' })),
        }),
        detail: {
          tags: ['Projects'],
          summary: 'Render the composite project (all parts at true physical scale) as PNG or SVG',
          description:
            'Renders every part at its placement box using its own grid, so a 50-column cap above an 80-column cuff stays square and aligned like the source mockup. Each part is still rendered separately via `/api/charts/{partId}/render` for printable pattern sheets.',
        },
      },
    )
    .get(
      '/api/projects/:id/instructions',
      ({ params, query, set, authCtx }) => {
        try {
          const data = projects.getProjectInstructions(db, params.id, ownerOf(authCtx));
          const format = (query.format ?? 'markdown').toLowerCase();
          if (format === 'json') return data;
          if (format === 'text' || format === 'txt') {
            return new Response(projects.projectInstructionsToText(data), { headers: { 'content-type': 'text/plain; charset=utf-8' } });
          }
          return new Response(projects.projectInstructionsToMarkdown(data), { headers: { 'content-type': 'text/markdown; charset=utf-8' } });
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({ format: t.Optional(t.String({ description: 'markdown (default), text or json' })) }),
        detail: { tags: ['Projects'], summary: 'Written instructions for every part with project totals' },
      },
    )

    /* ---------------------- Knit Calibration ------------------------ */
    .get(
      '/api/knit-calibration',
      ({ authCtx, set }) => {
        try {
          const owner = ownerOf(authCtx);
          return knitCalibration.getCalibrationSnapshot(db, owner);
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        detail: {
          tags: ['Knit Calibration'],
          summary: 'Get the global stockinette knit shader calibration profile and training samples',
        },
      },
    )
    .post(
      '/api/knit-calibration/samples',
      async ({ body, set, authCtx }) => {
        try {
          const owner = ownerOf(authCtx);
          const obj = (body && typeof body === 'object' ? body : {}) as {
            file?: unknown;
            image?: unknown;
            label?: unknown;
          };
          const fileEntry = obj.file ?? (obj.image instanceof Blob ? obj.image : null);
          let bytes: Uint8Array | null = null;
          let label: string | undefined =
            typeof obj.label === 'string' && obj.label.trim() ? obj.label.trim() : undefined;

          if (fileEntry instanceof Blob) {
            if (fileEntry.size > knitCalibration.MAX_KNIT_SAMPLE_BYTES) {
              throw new ChartError('Image exceeds the 10 MB upload limit.');
            }
            bytes = new Uint8Array(await fileEntry.arrayBuffer());
            if (!label && fileEntry instanceof File && fileEntry.name) {
              label = fileEntry.name.replace(/\.[^.]+$/, '');
            }
          } else if (typeof obj.image === 'string' && obj.image.trim()) {
            bytes = knitCalibration.decodeImageBase64(obj.image);
          } else {
            throw new ChartError('Provide a multipart "file" upload or JSON "image" base64/data URL.');
          }

          const result = await knitCalibration.ingestKnitSample(db, owner, { bytes, label });
          set.status = 201;
          return result;
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        detail: {
          tags: ['Knit Calibration'],
          summary: 'Ingest a real stockinette knitwear photo, extract stitch metrics, and retrain the global shader',
          description:
            'Accepts multipart form data (`file` + optional `label`) or JSON (`{ image: "<dataUrl or base64>", label?: "..." }`). ' +
            'Decodes the photo safely in memory, measures stitch periodicity, valley AO, diagonal twist, fuzz halo, and lighting spread, ' +
            'stores a sanitized 128×128 thumbnail with the extracted metrics, and recomputes the shared app-wide shader calibration.',
        },
      },
    )
    .patch(
      '/api/knit-calibration/samples/:id',
      ({ params, body, set, authCtx }) => {
        try {
          const owner = ownerOf(authCtx);
          return knitCalibration.updateKnitSample(db, owner, params.id, {
            label: body.label,
            enabled: body.enabled,
          });
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        body: t.Object({
          label: t.Optional(t.String({ maxLength: 60 })),
          enabled: t.Optional(t.Boolean()),
        }),
        detail: {
          tags: ['Knit Calibration'],
          summary: 'Rename or enable/disable a training sample and recompute global calibration',
        },
      },
    )
    .delete(
      '/api/knit-calibration/samples/:id',
      ({ params, set, authCtx }) => {
        try {
          const owner = ownerOf(authCtx);
          return knitCalibration.deleteKnitSample(db, owner, params.id);
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        detail: {
          tags: ['Knit Calibration'],
          summary: 'Delete a training sample and recompute global calibration',
        },
      },
    )
    .put(
      '/api/knit-calibration',
      ({ body, set, authCtx }) => {
        try {
          const owner = ownerOf(authCtx);
          return knitCalibration.updateCalibrationProfile(db, owner, {
            mode: body.mode as 'default' | 'calibrated' | undefined,
            params: body.params as Record<string, number> | undefined,
            retrain: body.retrain,
          });
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        body: t.Object({
          mode: t.Optional(t.Union([t.Literal('default'), t.Literal('calibrated')])),
          params: t.Optional(t.Record(t.String(), t.Number())),
          retrain: t.Optional(t.Boolean()),
        }),
        detail: {
          tags: ['Knit Calibration'],
          summary: 'Update the global stockinette shader profile or retrain from all enabled photos',
        },
      },
    )
    .post(
      '/api/knit-calibration/reset',
      ({ set, authCtx }) => {
        try {
          const owner = ownerOf(authCtx);
          return knitCalibration.resetCalibrationProfile(db, owner);
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        detail: {
          tags: ['Knit Calibration'],
          summary: 'Reset global stockinette shader parameters to built-in defaults (keeps uploaded samples)',
        },
      },
    )

    /* -------------------------- Live / presence --------------------- */
    .get(
      '/api/charts/:id/events',
      ({ params, request, authCtx, set }) => {
        try {
          const owner = ownerOf(authCtx);
          const current = charts.getChart(db, params.id, owner);
          const chartId = params.id;
          const encoder = new TextEncoder();
          const stream = new ReadableStream<Uint8Array>({
            start(controller) {
              let closed = false;
              const send = (event: string, data: string) => {
                if (closed) return;
                try {
                  controller.enqueue(encoder.encode(`event: ${event}\ndata: ${data}\n\n`));
                } catch {
                  closed = true;
                }
              };
              const credentialStillValid = (): boolean => {
                try {
                  if (!authCtx || authCtx.user.id !== owner) return false;
                  if (authCtx.via === 'session') {
                    if (!authCtx.sessionId) return false;
                    const sess = db.select().from(sessions).where(eq(sessions.id, authCtx.sessionId)).get();
                    return Boolean(sess && Date.parse(sess.expiresAt) > Date.now());
                  }
                  if (authCtx.via === 'api-key') {
                    if (!authCtx.apiKeyId || !authCtx.apiKeyHash) return false;
                    const keyRow = db.select().from(apiKeys).where(eq(apiKeys.id, authCtx.apiKeyId)).get();
                    if (!keyRow || keyRow.keyHash !== authCtx.apiKeyHash) return false;
                    if (keyRow.expiresAt && Date.parse(keyRow.expiresAt) <= Date.now()) return false;
                    if (keyRow.clientId) {
                      const client = db.select().from(connectedClients).where(eq(connectedClients.id, keyRow.clientId)).get();
                      if (!client || client.revokedAt) return false;
                    }
                    return true;
                  }
                } catch {
                  return false;
                }
                return false;
              };
              let listener: (event: string, data: string) => void = () => {};
              let heartbeat: ReturnType<typeof setInterval> | undefined;
              const cleanup = () => {
                if (closed) return;
                closed = true;
                if (heartbeat) clearInterval(heartbeat);
                const set = chartListeners.get(chartId);
                set?.delete(listener);
                if (set && set.size === 0) chartListeners.delete(chartId);
                try {
                  controller.close();
                } catch {
                  /* already closed */
                }
              };
              listener = (event: string, data: string) => {
                if (!credentialStillValid()) {
                  cleanup();
                  return;
                }
                send(event, data);
              };
              send('hello', JSON.stringify({ version: current.version, updatedAt: current.updatedAt, presence: currentPresence(chartId) }));
              let listeners = chartListeners.get(chartId);
              if (!listeners) {
                listeners = new Set();
                chartListeners.set(chartId, listeners);
              }
              listeners.add(listener);
              heartbeat = setInterval(() => {
                if (closed) return;
                if (!credentialStillValid()) {
                  cleanup();
                  return;
                }
                try {
                  controller.enqueue(encoder.encode(': ping\n\n'));
                } catch {
                  cleanup();
                }
              }, 25_000);
              request.signal.addEventListener('abort', cleanup);
            },
          });
          set.headers['cache-control'] = 'no-cache, no-transform';
          set.headers['x-accel-buffering'] = 'no';
          return new Response(stream, {
            headers: {
              'content-type': 'text/event-stream; charset=utf-8',
              'cache-control': 'no-cache, no-transform',
              connection: 'keep-alive',
              'x-accel-buffering': 'no',
            },
          });
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        detail: { tags: ['Charts'], summary: 'Server-Sent Events stream for chart version updates and presence (session cookie)' },
      },
    )
    .post(
      '/api/charts/:id/presence',
      ({ params, body, authCtx, set }) => {
        try {
          const ctx = requireAuthCtx(authCtx);
          charts.getChart(db, params.id, ctx.user.id);
          const clientId = String(body?.clientId ?? '').trim().slice(0, 80);
          if (!clientId) throw new ChartError('clientId is required.');
          const name =
            String(body?.name ?? '').trim().slice(0, 60) ||
            ctx.apiKeyName ||
            ctx.user.name ||
            ctx.user.email ||
            'Anonymous';
          let map = presenceByChart.get(params.id);
          if (!map) {
            map = new Map();
            presenceByChart.set(params.id, map);
          }
          map.set(clientId, { id: clientId, name, lastSeen: Date.now() });
          broadcastPresence(params.id);
          return { ok: true, participants: currentPresence(params.id) };
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        body: t.Object({ clientId: t.String({ maxLength: 80 }), name: t.Optional(t.String({ maxLength: 60 })) }),
        detail: { tags: ['Charts'], summary: 'Advisory presence heartbeat for an open chart editor/agent' },
      },
    )

    /* ----------------------- Drafts (agent branches) ---------------- */
    .get(
      '/api/charts/:id/drafts',
      ({ params, query, set, authCtx }) => {
        try {
          const includeClosed = parseBool(query.includeClosed, false);
          return { drafts: drafts.listDrafts(db, params.id, ownerOf(authCtx), includeClosed) };
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({ includeClosed: t.Optional(t.String()) }),
        detail: { tags: ['Drafts'], summary: 'List draft branches for a chart (open drafts by default)' },
      },
    )
    .post(
      '/api/charts/:id/drafts',
      ({ params, body, request, set, authCtx }) => {
        try {
          const meta = resolveActorMeta(request, authCtx, body as { actor?: string; source?: string });
          const rec = drafts.createDraft(
            db,
            params.id,
            { name: body?.name, fromVersion: body?.fromVersion },
            ownerOf(authCtx),
            meta,
          );
          set.status = 201;
          return rec;
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        body: t.Optional(
          t.Object({
            name: t.Optional(t.String({ maxLength: 80 })),
            fromVersion: t.Optional(t.Integer({ minimum: 1 })),
          }),
        ),
        detail: { tags: ['Drafts'], summary: 'Create a draft branch snapshot of a chart for an agent to edit safely' },
      },
    )
    .get(
      '/api/drafts/:id',
      ({ params, set, authCtx }) => {
        try {
          return drafts.getDraft(db, params.id, ownerOf(authCtx));
        } catch (err) {
          return handleError(set, err);
        }
      },
      { params: t.Object({ id: t.String() }), detail: { tags: ['Drafts'], summary: 'Get a draft branch with diff against the current chart and its base' } },
    )
    .get(
      '/api/drafts/:id/diff',
      ({ params, query, set, authCtx }) => {
        try {
          const against = query.against === 'base' ? 'base' : 'current';
          return drafts.getDraftDiff(db, params.id, ownerOf(authCtx), against);
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({ against: t.Optional(t.String({ description: '"current" (default) or "base"' })) }),
        detail: { tags: ['Drafts'], summary: 'Structured diff for a draft against the current chart or its base snapshot' },
      },
    )
    .get(
      '/api/drafts/:id/render',
      ({ params, query, set, authCtx }) => {
        try {
          const { doc } = drafts.getDraftDoc(db, params.id, ownerOf(authCtx));
          const format = (query.format ?? 'png').toLowerCase();
          if (format !== 'png' && format !== 'svg') {
            set.status = 400;
            return { error: 'format must be "png" or "svg".' };
          }
          const opts = renderOptionsFromQuery(query);
          if (format === 'svg') {
            const svg = renderChartSVG(doc, opts);
            return new Response(svg, { headers: { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'no-cache' } });
          }
          const png = renderChartPNG(doc, opts);
          return new Response(Buffer.from(png), { headers: { 'content-type': 'image/png', 'cache-control': 'no-cache' } });
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({
          format: t.Optional(t.String()),
          cellSize: t.Optional(t.String()),
          grid: t.Optional(t.String()),
          symbols: t.Optional(t.String()),
          numbers: t.Optional(t.String()),
          legend: t.Optional(t.String()),
          title: t.Optional(t.String()),
        }),
        detail: { tags: ['Drafts'], summary: 'Render a draft branch as PNG or SVG for visual review' },
      },
    )
    .post(
      '/api/drafts/:id/ops',
      ({ params, body, query, request, set, authCtx }) => {
        try {
          const meta = resolveActorMeta(request, authCtx, body, query);
          const rec = drafts.applyDraftOps(
            db,
            params.id,
            body.ops as ChartOp[],
            body.note,
            ownerOf(authCtx),
            meta,
          );
          setEtag(set, rec.draft.version);
          return rec;
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({ expectedVersion: t.Optional(t.String()) }),
        body: t.Object({
          ops: t.Array(t.Any(), { maxItems: LIMITS.maxOps, description: `Chart ops applied to the draft copy (same ops as /api/charts/{id}/ops; maximum ${LIMITS.maxOps} per request)` }),
          note: t.Optional(t.String()),
          expectedVersion: t.Optional(t.Integer({ minimum: 1, description: 'Draft version guard (required; or If-Match header)' })),
          actor: t.Optional(t.String()),
          source: t.Optional(t.String()),
        }),
        detail: { tags: ['Drafts'], summary: 'Apply ops to a draft branch (requires draft expectedVersion / If-Match)' },
      },
    )
    .post(
      '/api/drafts/:id/merge',
      ({ params, body, query, request, set, authCtx }) => {
        try {
          const meta = resolveActorMeta(request, authCtx, body as { actor?: string; source?: string }, query);
          const merged = drafts.mergeDraft(
            db,
            params.id,
            { draftVersion: body.draftVersion, chartVersion: body.chartVersion, note: body.note },
            ownerOf(authCtx),
            meta,
          );
          setEtag(set, merged.chart.version);
          broadcastChart(merged.chart.id, {
            version: merged.chart.version,
            updatedAt: merged.chart.updatedAt,
            actor: meta.actor,
            source: meta.source,
            note: `Merged draft "${merged.draft.name}"`,
            kind: 'merge',
          });
          return { ok: true, chart: merged.chart, draft: merged.draft };
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String() }),
        query: t.Object({ expectedVersion: t.Optional(t.String()) }),
        body: t.Object({
          draftVersion: t.Integer({ minimum: 1, description: 'Draft version you reviewed' }),
          chartVersion: t.Integer({ minimum: 1, description: 'Current chart version you reviewed the diff against (optimistic guard)' }),
          note: t.Optional(t.String()),
          actor: t.Optional(t.String()),
          source: t.Optional(t.String()),
        }),
        detail: {
          tags: ['Drafts'],
          summary: 'Merge a draft branch into the chart as a new version (guarded by draftVersion + chartVersion)',
          description:
            'Replaces the chart with the reviewed draft content as a new saved version (full history preserved). If the chart moved since you reviewed the diff, returns 409 with the latest metadata — re-fetch the draft diff and retry.',
        },
      },
    )
    .delete(
      '/api/drafts/:id',
      ({ params, set, authCtx }) => {
        try {
          return drafts.discardDraft(db, params.id, ownerOf(authCtx));
        } catch (err) {
          return handleError(set, err);
        }
      },
      { params: t.Object({ id: t.String() }), detail: { tags: ['Drafts'], summary: 'Discard (delete) a draft branch' } },
    )

    /* ----------------------------- Trash ---------------------------- */
    .get(
      '/api/trash',
      ({ authCtx }) => {
        const owner = ownerOf(authCtx);
        const allowed = authCtx?.chartIds;
        const trashCharts = charts.listTrashCharts(db, owner);
        const trashProjects = projects.listTrashProjects(db, owner);
        if (!allowed || allowed.length === 0) return { charts: trashCharts, projects: trashProjects };
        const set = new Set(allowed);
        return {
          charts: trashCharts.filter((c) => set.has(c.id)),
          projects: trashProjects.filter((p) => {
            const chartIds = (p as { chartIds?: string[] }).chartIds ?? [];
            return set.has(p.id) || (chartIds.length > 0 && chartIds.every((id) => set.has(id)));
          }),
        };
      },
      { detail: { tags: ['Trash'], summary: 'List soft-deleted charts and projects' } },
    )
    .post(
      '/api/trash/charts/:id/restore',
      ({ params, set, authCtx }) => {
        try {
          const record = charts.restoreDeletedChart(db, params.id, ownerOf(authCtx));
          setEtag(set, record.version);
          return record;
        } catch (err) {
          return handleError(set, err);
        }
      },
      { params: t.Object({ id: t.String() }), detail: { tags: ['Trash'], summary: 'Restore a chart from trash' } },
    )
    .delete(
      '/api/trash/charts/:id',
      ({ params, set, authCtx }) => {
        try {
          return charts.purgeDeletedChart(db, params.id, ownerOf(authCtx));
        } catch (err) {
          return handleError(set, err);
        }
      },
      { params: t.Object({ id: t.String() }), detail: { tags: ['Trash'], summary: 'Permanently delete a chart from trash' } },
    )
    .post(
      '/api/trash/projects/:id/restore',
      ({ params, set, authCtx }) => {
        try {
          return projects.restoreDeletedProject(db, params.id, ownerOf(authCtx));
        } catch (err) {
          return handleError(set, err);
        }
      },
      { params: t.Object({ id: t.String() }), detail: { tags: ['Trash'], summary: 'Restore a project (and its trashed part charts) from trash' } },
    )
    .delete(
      '/api/trash/projects/:id',
      ({ params, set, authCtx }) => {
        try {
          return projects.purgeDeletedProject(db, params.id, ownerOf(authCtx));
        } catch (err) {
          return handleError(set, err);
        }
      },
      { params: t.Object({ id: t.String() }), detail: { tags: ['Trash'], summary: 'Permanently delete a project and its part charts from trash' } },
    )

    /* ---------------------------- History --------------------------- */
    .get(
      '/api/charts/:id/versions',
      ({ params, set, authCtx }) => {
        try {
          return { versions: charts.listVersions(db, params.id, ownerOf(authCtx)) };
        } catch (err) {
          return handleError(set, err);
        }
      },
      { params: t.Object({ id: t.String() }), detail: { tags: ['History'], summary: 'List version snapshots (newest first, with actor/source labels)' } },
    )
    .get(
      '/api/charts/:id/versions/:version/diff',
      ({ params, query, set, authCtx }) => {
        try {
          const version = Number.parseInt(params.version, 10);
          if (!Number.isInteger(version) || version < 1) {
            set.status = 400;
            return { error: 'version must be a positive integer.' };
          }
          const against = query.against !== undefined && query.against !== '' ? Number.parseInt(query.against, 10) : undefined;
          if (against !== undefined && (!Number.isInteger(against) || against < 1)) {
            set.status = 400;
            return { error: 'against must be a positive integer.' };
          }
          return charts.getVersionDiff(db, params.id, version, against, ownerOf(authCtx));
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String(), version: t.String() }),
        query: t.Object({ against: t.Optional(t.String({ description: 'Optional version to diff against (defaults to preceding snapshot)' })) }),
        detail: { tags: ['History'], summary: 'Structured cell/bbox/palette diff for a chart version' },
      },
    )
    .post(
      '/api/charts/:id/restore/:version',
      ({ params, query, request, set, authCtx }) => {
        try {
          const version = Number.parseInt(params.version, 10);
          if (!Number.isInteger(version)) {
            set.status = 400;
            return { error: 'version must be an integer.' };
          }
          const meta = resolveActorMeta(request, authCtx, undefined, query);
          const record = charts.restoreVersion(db, params.id, version, ownerOf(authCtx), meta);
          setEtag(set, record.version);
          broadcastChart(params.id, {
            version: record.version,
            updatedAt: record.updatedAt,
            actor: meta.actor,
            source: meta.source,
            note: `Restored v${version}`,
            kind: 'restore',
          });
          return record;
        } catch (err) {
          return handleError(set, err);
        }
      },
      {
        params: t.Object({ id: t.String(), version: t.String() }),
        query: t.Object({ expectedVersion: t.Optional(t.String()) }),
        detail: { tags: ['History'], summary: 'Restore a previous version (creates a new version on top; supports If-Match / expectedVersion)' },
      },
    )
    .all('/mcp', async ({ request, body, authCtx, set }) => {
      try {
        requireAuthCtx(authCtx);
        return await handleMcpHttpRequest(
          request,
          (innerReq) => app.handle(innerReq),
          request.method.toUpperCase() === 'POST' ? body : undefined,
        );
      } catch (err) {
        return handleError(set, err);
      }
    });

  // Serve the built web editor when available (single-port production mode).
  if (serveWeb && existsSync(join(webDist, 'index.html'))) {
    const indexFile = join(webDist, 'index.html');
    const html = () =>
      new Response(Bun.file(indexFile), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' } });
    app.get('/', () => html());
    app.get('/features', () => html());
    app.get('/profile', () => html());
    app.get('/garment-fit', () => html());
    app.get('/beanie-design', () => html());
    app.get('/charts/:id', () => html());
    app.get('/garment/:id', () => html());
    app.get('/garments/:id', () => html());
    app.get('/make/:id', () => html());
    app.get('/projects/:id', () => html());
    app.get('/favicon.svg', () => new Response(Bun.file(join(webDist, 'favicon.svg')), {
      headers: { 'cache-control': 'public, max-age=86400' },
    }));
    const assetMime: Record<string, string> = {
      '.js': 'text/javascript;charset=utf-8',
      '.mjs': 'text/javascript;charset=utf-8',
      '.css': 'text/css;charset=utf-8',
      '.svg': 'image/svg+xml',
      '.woff2': 'font/woff2',
      '.woff': 'font/woff',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
      '.json': 'application/json;charset=utf-8',
      '.map': 'application/json;charset=utf-8',
    };
    const assetGzipCache = new Map<string, { key: string; body: ArrayBuffer }>();
    app.get('/assets/*', async ({ params, set, request }) => {
      const rel = String((params as Record<string, string>)['*'] ?? '');
      const assetsRoot = join(webDist, 'assets');
      const file = resolve(assetsRoot, rel);
      if (!file.startsWith(assetsRoot + sep) || !existsSync(file)) {
        set.status = 404;
        return 'Not found';
      }
      const ext = file.slice(file.lastIndexOf('.')).toLowerCase();
      const contentType = assetMime[ext] ?? 'application/octet-stream';
      const headers: Record<string, string> = {
        'content-type': contentType,
        'cache-control': 'public, max-age=31536000, immutable',
        vary: 'Accept-Encoding',
      };
      const acceptsGzip = /\bgzip\b/.test(request.headers.get('accept-encoding') ?? '');
      const stat = statSync(file);
      if (acceptsGzip && stat.size > 1024) {
        const key = `${stat.mtimeMs}:${stat.size}`;
        let cached = assetGzipCache.get(file);
        if (!cached || cached.key !== key) {
          const source = new Uint8Array(await Bun.file(file).arrayBuffer());
          const compressed = gzipSync(source, { level: 6 });
          const body = compressed.buffer.slice(
            compressed.byteOffset,
            compressed.byteOffset + compressed.byteLength,
          ) as ArrayBuffer;
          cached = { key, body };
          assetGzipCache.set(file, cached);
        }
        return new Response(cached.body, { headers: { ...headers, 'content-encoding': 'gzip' } });
      }
      return new Response(Bun.file(file), { headers });
    });
  }

  return { app, db, sqlite, webDist };
}

export type Api = ReturnType<typeof createApi>;
