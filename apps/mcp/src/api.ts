import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export interface DeviceCredentials {
  apiUrl?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: string;
  clientId?: string;
  scopes?: string[];
  chartIds?: string[] | null;
}

export function credentialsFilePath(): string {
  return (
    process.env.STITCHGRID_CREDENTIALS_FILE?.trim() ||
    join(process.env.XDG_CONFIG_HOME?.trim() || join(homedir(), '.config'), 'stitchgrid', 'credentials.json')
  );
}

function loadCredentials(): DeviceCredentials | null {
  try {
    const path = credentialsFilePath();
    if (!existsSync(path)) return null;
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as DeviceCredentials;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function saveCredentials(credentials: DeviceCredentials): void {
  const path = credentialsFilePath();
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(credentials, null, 2) + '\n', { mode: 0o600 });
  renameSync(tmp, path);
}

const storedCredentials = loadCredentials();

export const API_URL = (
  process.env.STITCHGRID_API_URL?.trim() ||
  storedCredentials?.apiUrl?.trim() ||
  'http://localhost:3001'
).replace(/\/+$/, '');
export const API_KEY = process.env.STITCHGRID_API_KEY?.trim() || '';

const usingDeviceCredentials = !API_KEY && Boolean(storedCredentials?.refreshToken || storedCredentials?.accessToken);
let currentCredentials: DeviceCredentials | null = storedCredentials;
let refreshInFlight: Promise<boolean> | null = null;

function credsExpiringSoon(): boolean {
  if (!currentCredentials) return true;
  if (!currentCredentials.accessToken) return true;
  if (!currentCredentials.expiresAt) return false;
  return Date.parse(currentCredentials.expiresAt) - Date.now() <= 120_000;
}

async function refreshDeviceAccessToken(): Promise<boolean> {
  if (!currentCredentials?.refreshToken) return false;
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    try {
      const res = await fetch(`${API_URL}/api/auth/device/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: currentCredentials!.refreshToken }),
      });
      if (!res.ok) return false;
      const data = (await res.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        client_id?: string;
        scopes?: string[];
        chart_ids?: string[] | null;
      };
      if (!data.access_token) return false;
      currentCredentials = {
        ...currentCredentials,
        accessToken: data.access_token,
        refreshToken: data.refresh_token ?? currentCredentials!.refreshToken,
        expiresAt: new Date(Date.now() + (data.expires_in ?? 3600) * 1000).toISOString(),
        clientId: data.client_id ?? currentCredentials!.clientId,
        scopes: data.scopes ?? currentCredentials!.scopes,
        chartIds: data.chart_ids ?? currentCredentials!.chartIds,
      };
      try {
        saveCredentials(currentCredentials);
      } catch {
        /* best effort persistence */
      }
      return true;
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

async function currentAccessToken(forceRefresh = false): Promise<string | null> {
  if (API_KEY) return API_KEY;
  if (!usingDeviceCredentials) return null;
  if (forceRefresh || credsExpiringSoon()) {
    const ok = await refreshDeviceAccessToken();
    if (!ok && !currentCredentials?.accessToken) return null;
  }
  return currentCredentials?.accessToken ?? null;
}
async function withAuthHeaders(init: RequestInit | undefined, forceRefresh = false): Promise<RequestInit> {
  const headers = new Headers(init?.headers);
  if (!headers.has('authorization')) {
    const token = await currentAccessToken(forceRefresh);
    if (token) headers.set('authorization', `Bearer ${token}`);
  }
  if (!headers.has('x-source')) headers.set('x-source', 'mcp');
  return { ...init, headers };
}

async function doFetch(path: string, init?: RequestInit, forceRefresh = false): Promise<Response> {
  try {
    return await fetch(`${API_URL}${path}`, await withAuthHeaders(init, forceRefresh));
  } catch (err) {
    throw new Error(
      `Could not reach the StitchGrid API at ${API_URL}. Start it with "bun run dev:api" (or "bun run start") and try again. (${err instanceof Error ? err.message : String(err)})`,
    );
  }
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  const res = await doFetch(path, init);
  if (res.status === 401 && usingDeviceCredentials) {
    const refreshed = await refreshDeviceAccessToken();
    if (refreshed) {
      try {
        await res.body?.cancel();
      } catch {
        /* ignore */
      }
      return await doFetch(path, init);
    }
  }
  return res;
}

export async function errorFrom(res: Response): Promise<Error> {
  let message = `${res.status} ${res.statusText}`;
  try {
    const data = (await res.json()) as {
      error?: string;
      code?: string;
      expectedVersion?: number;
      currentVersion?: number;
      diff?: { summary?: string };
      latestMeta?: { version?: number; actor?: string | null; source?: string | null; note?: string | null; updatedAt?: string };
      hint?: string;
    };
    if (data?.error) message = data.error;
    if (res.status === 409) {
      const meta = data?.latestMeta;
      const who = [meta?.actor, meta?.source].filter(Boolean).join('/');
      if (data?.currentVersion !== undefined) {
        message += ` (current v${data.currentVersion}${who ? ` by ${who}` : ''}${meta?.note ? `: ${meta.note}` : ''})`;
      }
      if (data?.diff?.summary) message += ` (diff: ${data.diff.summary})`;
      message += ' Re-read the chart with get_chart/list_versions, then retry your edit against the latest version.';
    }
    if (data?.code === 'API_KEY_SCOPE_REQUIRED') {
      message += ' Ask the user to create an API key with the required scope.';
    }
    if (data?.hint) message += ` Hint: ${data.hint}`;
  } catch {
    /* ignore */
  }
  return new Error(`StitchGrid API error: ${message}`);
}

/** Resolve which resource needs an optimistic-concurrency version for a mutating call. */
export function guardTarget(method: string, path: string): string | null {
  const m = method.toUpperCase();
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(m)) return null;
  const p = path.split('?')[0]!;
  const chartOps = /^\/api\/charts\/([^/]+)\/(?:ops|state|repeats\/split)$/.exec(p);
  if (chartOps) return `/api/charts/${chartOps[1]}`;
  const chartRestore = /^\/api\/charts\/([^/]+)\/restore\/[^/]+$/.exec(p);
  if (chartRestore) return `/api/charts/${chartRestore[1]}`;
  const chartItem = /^\/api\/charts\/([^/]+)$/.exec(p);
  if (chartItem && !['import', 'qr'].includes(chartItem[1]!)) return `/api/charts/${chartItem[1]}`;
  const projectOps = /^\/api\/projects\/([^/]+)\/(?:ops|parts)(?:\/.*)?$/.exec(p);
  if (projectOps) return `/api/projects/${projectOps[1]}`;
  const projectItem = /^\/api\/projects\/([^/]+)$/.exec(p);
  if (projectItem) return `/api/projects/${projectItem[1]}`;
  const garmentItem = /^\/api\/garments\/([^/]+)$/.exec(p);
  if (garmentItem && garmentItem[1] !== 'schema') return `/api/garments/${garmentItem[1]}`;
  const draftOps = /^\/api\/drafts\/([^/]+)\/(?:ops|merge)$/.exec(p);
  if (draftOps) return `/api/drafts/${draftOps[1]}`;
  return null;
}

async function fetchVersion(target: string): Promise<number | null> {
  try {
    const res = await request(target, { method: 'GET' });
    if (!res.ok) return null;
    const data = (await res.json()) as { version?: number };
    return typeof data.version === 'number' ? data.version : null;
  } catch {
    return null;
  }
}

export async function apiJson<T>(
  method: string,
  path: string,
  body?: unknown,
  extraHeaders?: Record<string, string>,
): Promise<T> {
  const headers: Record<string, string> = { ...(extraHeaders ?? {}) };
  if (body !== undefined && !headers['content-type']) headers['content-type'] = 'application/json';
  if (!headers['if-match'] && !headers['If-Match']) {
    const target = guardTarget(method, path);
    if (target) {
      const bodyVersion =
        body && typeof body === 'object' && typeof (body as { expectedVersion?: unknown }).expectedVersion === 'number'
          ? (body as { expectedVersion: number }).expectedVersion
          : undefined;
      const version = bodyVersion ?? (await fetchVersion(target));
      if (version === null) {
        throw new Error(
          `StitchGrid API error: Could not read the current version of ${target} before writing. Check that the resource exists and your API key has read access, then retry.`,
        );
      }
      headers['if-match'] = `"${version}"`;
    }
  }
  const res = await request(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()) as T;
}

export async function apiText(path: string, init?: RequestInit): Promise<string> {
  const res = await request(path, init);
  if (!res.ok) throw await errorFrom(res);
  return await res.text();
}

export async function apiBinary(
  path: string,
  init?: RequestInit,
): Promise<{ bytes: Uint8Array; contentType: string }> {
  const res = await request(path, init);
  if (!res.ok) throw await errorFrom(res);
  return {
    bytes: new Uint8Array(await res.arrayBuffer()),
    contentType: res.headers.get('content-type') ?? 'application/octet-stream',
  };
}
