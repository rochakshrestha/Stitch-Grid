import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createApi, type Api } from '../src/app.ts';

let api: Api;

async function call(method: string, path: string, body?: unknown, headers?: Record<string, string>) {
  const h = new Headers(headers);
  if (body !== undefined && !h.has('content-type')) h.set('content-type', 'application/json');
  const res = await api.app.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers: h,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not json */
  }
  return { status: res.status, headers: res.headers, text, json };
}

function setCookie(res: { headers: Headers }): string {
  const value = res.headers.get('set-cookie') ?? '';
  return value.split(';')[0] ?? '';
}

async function register(email: string, password = 'correct-horse', name = 'Test User') {
  const res = await call('POST', '/api/auth/register', { email, password, name });
  expect(res.status).toBe(201);
  return { user: res.json.user, cookie: setCookie(res), res };
}

beforeAll(() => {
  api = createApi({
    dbPath: ':memory:',
    serveWeb: false,
    cookieSecure: false,
    sessionTtlDays: 7,
    authLimits: { loginMax: 100, registerMax: 100, windowMs: 60_000 },
  });
});
afterAll(() => {
  api.sqlite.close();
});

describe('auth gating', () => {
  test('public routes stay open, data routes require auth when enabled', async () => {
    expect((await call('GET', '/api/health')).status).toBe(200);
    expect((await call('GET', '/api/crafts')).status).toBe(200);
    expect((await call('GET', '/api/charts')).status).toBe(401);
    expect((await call('GET', '/api/projects')).status).toBe(401);
    expect((await call('POST', '/api/charts', { craft: 'pixel' })).status).toBe(401);

    const me = await call('GET', '/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.json).toEqual({ authEnabled: true, user: null });

    const keys = await call('POST', '/api/auth/api-keys', { name: 'nope' });
    expect(keys.status).toBe(401);
  });

  test('register validates input, creates a session and sets a secure cookie', async () => {
    expect((await call('POST', '/api/auth/register', { email: 'not-an-email', password: 'password123' })).status).toBe(400);
    expect((await call('POST', '/api/auth/register', { email: 'short@example.com', password: 'short' })).status).toBe(400);

    const res = await call('POST', '/api/auth/register', {
      email: 'Alice@Example.com',
      password: 'correct-horse',
      name: 'Alice',
    });
    expect(res.status).toBe(201);
    expect(res.json.user.email).toBe('alice@example.com');
    expect(res.json.user.name).toBe('Alice');
    expect(res.json.user.passwordHash).toBeUndefined();
    expect(res.json.expiresAt).toBeTruthy();
    const rawCookie = res.headers.get('set-cookie') ?? '';
    expect(rawCookie).toContain('stitchgrid_session=');
    expect(rawCookie).toContain('HttpOnly');
    expect(rawCookie).toContain('SameSite=Lax');
    expect(rawCookie).toContain('Max-Age=604800');
    expect(rawCookie).not.toContain('Secure');

    const cookie = setCookie(res);
    const me = await call('GET', '/api/auth/me', undefined, { cookie });
    expect(me.json.user.email).toBe('alice@example.com');
    expect(me.json.authEnabled).toBe(true);

    const dup = await call('POST', '/api/auth/register', { email: 'alice@example.com', password: 'another-password' });
    expect(dup.status).toBe(409);
  });

  test('login, logout and expired/invalid sessions', async () => {
    await register('login@example.com', 'correct-horse');
    expect((await call('POST', '/api/auth/login', { email: 'login@example.com', password: 'wrong-password' })).status).toBe(401);
    const login = await call('POST', '/api/auth/login', { email: 'LOGIN@example.com', password: 'correct-horse' });
    expect(login.status).toBe(200);
    expect(login.json.user.email).toBe('login@example.com');
    const cookie = setCookie(login);
    expect((await call('GET', '/api/charts', undefined, { cookie })).status).toBe(200);

    const logout = await call('POST', '/api/auth/logout', undefined, { cookie });
    expect(logout.status).toBe(200);
    expect(logout.headers.get('set-cookie')).toContain('Max-Age=0');
    expect((await call('GET', '/api/auth/me', undefined, { cookie })).json.user).toBeNull();
    expect((await call('GET', '/api/charts', undefined, { cookie })).status).toBe(401);

    expect((await call('GET', '/api/charts', undefined, { cookie: 'stitchgrid_session=not-a-real-token' })).status).toBe(401);
  });
});

describe('ownership isolation', () => {
  test('users only see and mutate their own charts', async () => {
    const alice = await register('owner-alice@example.com');
    const bob = await register('owner-bob@example.com');

    const created = await call('POST', '/api/charts', { title: 'Alice chart', craft: 'pixel', width: 4, height: 4 }, { cookie: alice.cookie });
    expect(created.status).toBe(201);
    const chartId = created.json.id;

    const aliceList = await call('GET', '/api/charts', undefined, { cookie: alice.cookie });
    expect(aliceList.json.charts.some((c: any) => c.id === chartId)).toBe(true);
    const bobList = await call('GET', '/api/charts', undefined, { cookie: bob.cookie });
    expect(bobList.json.charts.some((c: any) => c.id === chartId)).toBe(false);

    expect((await call('GET', `/api/charts/${chartId}`, undefined, { cookie: bob.cookie })).status).toBe(404);
    expect((await call('PATCH', `/api/charts/${chartId}`, { title: 'Hijacked' }, { cookie: bob.cookie })).status).toBe(404);
    expect((await call('POST', `/api/charts/${chartId}/ops`, { ops: [{ type: 'flip', axis: 'horizontal' }] }, { cookie: bob.cookie })).status).toBe(404);
    expect((await call('PUT', `/api/charts/${chartId}/state`, { cells: [[-1]] }, { cookie: bob.cookie })).status).toBe(404);
    expect((await call('DELETE', `/api/charts/${chartId}`, undefined, { cookie: bob.cookie })).status).toBe(404);
    expect((await call('GET', `/api/charts/${chartId}/versions`, undefined, { cookie: bob.cookie })).status).toBe(404);
    expect((await api.app.handle(new Request(`http://localhost/api/charts/${chartId}/render`, { headers: { cookie: bob.cookie } }))).status).toBe(404);

    expect((await call('GET', `/api/charts/${chartId}`, undefined, { cookie: alice.cookie })).status).toBe(200);
  });

  test('users only see and mutate their own projects and cannot attach another user chart', async () => {
    const alice = await register('proj-alice@example.com');
    const bob = await register('proj-bob@example.com');

    const aliceChart = await call('POST', '/api/charts', { title: 'Alice part', craft: 'pixel', width: 4, height: 4 }, { cookie: alice.cookie });
    const aliceChartId = aliceChart.json.id;

    const attach = await call(
      'POST',
      '/api/projects',
      { title: 'Steal', parts: [{ label: 'Part', chartId: aliceChartId }] },
      { cookie: bob.cookie },
    );
    expect(attach.status).toBe(404);

    const bobProject = await call(
      'POST',
      '/api/projects',
      { title: 'Bob project', parts: [{ label: 'Front', chart: { title: 'Front', craft: 'pixel', width: 4, height: 4 } }] },
      { cookie: bob.cookie },
    );
    expect(bobProject.status).toBe(201);
    const projectId = bobProject.json.id;
    const partChartId = bobProject.json.parts[0].chartId;

    expect((await call('GET', '/api/projects', undefined, { cookie: alice.cookie })).json.projects.some((p: any) => p.id === projectId)).toBe(false);
    expect((await call('GET', `/api/projects/${projectId}`, undefined, { cookie: alice.cookie })).status).toBe(404);
    expect((await call('PATCH', `/api/projects/${projectId}`, { title: 'Nope' }, { cookie: alice.cookie })).status).toBe(404);
    expect((await call('DELETE', `/api/projects/${projectId}`, undefined, { cookie: alice.cookie })).status).toBe(404);
    expect((await call('GET', `/api/charts/${partChartId}`, undefined, { cookie: alice.cookie })).status).toBe(404);

    expect((await call('GET', `/api/projects/${projectId}`, undefined, { cookie: bob.cookie })).status).toBe(200);
  });

  test('API keys authenticate requests and can be revoked', async () => {
    const user = await register('keys@example.com');
    const createdChart = await call('POST', '/api/charts', { title: 'Key chart', craft: 'pixel', width: 4, height: 4 }, { cookie: user.cookie });
    const chartId = createdChart.json.id;

    const createdKey = await call('POST', '/api/auth/api-keys', { name: 'MCP test' }, { cookie: user.cookie });
    expect(createdKey.status).toBe(201);
    expect(createdKey.json.key).toStartWith('sg_');
    expect(createdKey.json.apiKey.name).toBe('MCP test');
    expect(createdKey.json.apiKey.prefix).toBe(createdKey.json.key.slice(0, 11));
    const keyId = createdKey.json.apiKey.id;
    const key = createdKey.json.key;

    const listed = await call('GET', '/api/auth/api-keys', undefined, { cookie: user.cookie });
    expect(listed.json.apiKeys.some((k: any) => k.id === keyId)).toBe(true);
    expect(JSON.stringify(listed.json)).not.toContain(key);

    const viaKey = await call('GET', '/api/charts', undefined, { authorization: `Bearer ${key}` });
    expect(viaKey.status).toBe(200);
    expect(viaKey.json.charts.some((c: any) => c.id === chartId)).toBe(true);
    const me = await call('GET', '/api/auth/me', undefined, { authorization: `Bearer ${key}` });
    expect(me.json.user.email).toBe('keys@example.com');

    expect((await call('GET', '/api/charts', undefined, { authorization: 'Bearer sg_not-a-real-key' })).status).toBe(401);

    const revoked = await call('DELETE', `/api/auth/api-keys/${keyId}`, undefined, { cookie: user.cookie });
    expect(revoked.status).toBe(200);
    expect((await call('GET', '/api/charts', undefined, { authorization: `Bearer ${key}` })).status).toBe(401);
  });

  test('login rate limiting returns 429', async () => {
    const limited = createApi({
      dbPath: ':memory:',
      serveWeb: false,
      cookieSecure: false,
      authLimits: { loginMax: 2, registerMax: 10, windowMs: 60_000 },
    });
    try {
      const attempt = () =>
        limited.app.handle(
          new Request('http://localhost/api/auth/login', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ email: 'nobody@example.com', password: 'wrong-password' }),
          }),
        );
      expect((await attempt()).status).toBe(401);
      expect((await attempt()).status).toBe(401);
      expect((await attempt()).status).toBe(429);
    } finally {
      limited.sqlite.close();
    }
  });
});
