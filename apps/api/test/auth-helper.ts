import type { Api } from '../src/app.ts';

let seq = 0;

/**
 * Registers a fresh user against the given API instance and returns the
 * `Cookie` header value (e.g. `sg_session=...`) for authenticated requests.
 */
export async function cookieForNewUser(
  api: Api,
  email = `test-${Date.now()}-${++seq}@example.com`,
  password = 'test-password-123',
  name = 'Test User',
): Promise<string> {
  const res = await api.app.handle(
    new Request('http://localhost/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-requested-with': 'StitchGrid' },
      body: JSON.stringify({ email, password, name }),
    }),
  );
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Failed to register test user (${res.status}): ${body}`);
  }
  const login = await api.app.handle(
    new Request('http://localhost/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-requested-with': 'StitchGrid' },
      body: JSON.stringify({ email, password }),
    }),
  );
  if (!login.ok) {
    const body = await login.text();
    throw new Error(`Failed to log in test user (${login.status}): ${body}`);
  }
  const setCookie = login.headers.get('set-cookie');
  if (!setCookie) {
    throw new Error('Login response did not include a set-cookie header.');
  }
  return setCookie.split(';')[0]!.trim();
}

/**
 * Registers a fresh user, creates an API key for them, and returns the raw key string.
 */
export async function apiKeyForNewUser(
  api: Api,
  name = 'Test API Key',
): Promise<string> {
  const cookie = await cookieForNewUser(api);
  const res = await api.app.handle(
    new Request('http://localhost/api/auth/api-keys', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-requested-with': 'StitchGrid',
        cookie,
      },
      body: JSON.stringify({ name }),
    }),
  );
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Failed to create test API key (${res.status}): ${body}`);
  }
  const data = (await res.json()) as { key?: string };
  if (!data.key) {
    throw new Error('API key response did not include a key.');
  }
  return data.key;
}

/** Derive the resource that needs a version guard (mirrors server/mcp guardTarget). */
function guardTarget(method: string, path: string): string | null {
  const m = method.toUpperCase();
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(m)) return null;
  const p = path.split('?')[0]!;
  const chartOps = /^\/api\/charts\/([^/]+)\/(?:ops|state)$/.exec(p);
  if (chartOps) return `/api/charts/${chartOps[1]}`;
  const chartRestore = /^\/api\/charts\/([^/]+)\/restore\/[^/]+$/.exec(p);
  if (chartRestore) return `/api/charts/${chartRestore[1]}`;
  const chartItem = /^\/api\/charts\/([^/]+)$/.exec(p);
  if (chartItem && !['import', 'qr'].includes(chartItem[1]!)) return `/api/charts/${chartItem[1]}`;
  const projectOps = /^\/api\/projects\/([^/]+)\/(?:ops|parts|garments)(?:\/.*)?$/.exec(p);
  if (projectOps) return `/api/projects/${projectOps[1]}`;
  const projectItem = /^\/api\/projects\/([^/]+)$/.exec(p);
  if (projectItem) return `/api/projects/${projectItem[1]}`;
  const garmentItem = /^\/api\/garments\/([^/]+)$/.exec(p);
  if (garmentItem && garmentItem[1] !== 'schema') return `/api/garments/${garmentItem[1]}`;
  return null;
}

/**
 * Test helper: automatically attach an If-Match header with the current resource version
 * for mutating calls unless the test already supplied a guard. Keeps existing behavior
 * tests focused while dedicated tests exercise 428/409 conflict paths explicitly.
 */
export async function autoVersionHeader(
  api: Api,
  method: string,
  path: string,
  headers: HeadersInit,
  body?: unknown,
): Promise<string | null> {
  const target = guardTarget(method, path);
  if (!target) return null;
  const h = new Headers(headers);
  if (h.has('if-match')) return null;
  if (body && typeof body === 'object' && typeof (body as { expectedVersion?: unknown }).expectedVersion === 'number') return null;
  const res = await api.app.handle(new Request(`http://localhost${target}`, { method: 'GET', headers: h }));
  if (!res.ok) return null;
  const data = (await res.json()) as { version?: number };
  return typeof data.version === 'number' ? `"${data.version}"` : null;
}
