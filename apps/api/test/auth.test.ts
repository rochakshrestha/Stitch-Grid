import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createApi, type Api } from '../src/app.ts';
import { autoVersionHeader } from './auth-helper.ts';

let api: Api;

async function call(method: string, path: string, body?: unknown, headers?: Record<string, string>) {
  const h = new Headers(headers);
  if (!h.has('x-requested-with')) h.set('x-requested-with', 'StitchGrid');
  if (body !== undefined && !h.has('content-type')) h.set('content-type', 'application/json');
  const auto = await autoVersionHeader(api, method, path, h, body);
  if (auto) h.set('if-match', auto);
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
  const login = await call('POST', '/api/auth/login', { email, password });
  expect(login.status).toBe(200);
  return { user: login.json.user, cookie: setCookie(login), res, login };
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
    expect(me.json).toEqual({ authEnabled: true, allowSignup: true, inviteRequired: false, passwordResetEmailEnabled: false, user: null });

    const keys = await call('POST', '/api/auth/api-keys', { name: 'nope' });
    expect(keys.status).toBe(401);
  });

  test('register validates input, returns a generic response, and login sets a secure cookie', async () => {
    expect((await call('POST', '/api/auth/register', { email: 'not-an-email', password: 'password123' })).status).toBe(400);
    expect((await call('POST', '/api/auth/register', { email: 'short@example.com', password: 'short' })).status).toBe(400);

    const res = await call('POST', '/api/auth/register', {
      email: 'Alice@Example.com',
      password: 'correct-horse',
      name: 'Alice',
    });
    expect(res.status).toBe(201);
    expect(res.json.ok).toBe(true);
    expect(typeof res.json.message).toBe('string');
    expect(res.headers.get('set-cookie')).toBeNull();

    const login = await call('POST', '/api/auth/login', { email: 'alice@example.com', password: 'correct-horse' });
    expect(login.status).toBe(200);
    expect(login.json.user.email).toBe('alice@example.com');
    expect(login.json.user.name).toBe('Alice');
    expect(login.json.user.passwordHash).toBeUndefined();
    expect(login.json.expiresAt).toBeTruthy();
    const rawCookie = login.headers.get('set-cookie') ?? '';
    expect(rawCookie).toContain('sg_session=');
    expect(rawCookie).toContain('HttpOnly');
    expect(rawCookie).toContain('SameSite=Lax');
    expect(rawCookie).toContain('Max-Age=604800');
    expect(rawCookie).not.toContain('Secure');

    const cookie = setCookie(login);
    const me = await call('GET', '/api/auth/me', undefined, { cookie });
    expect(me.json.user.email).toBe('alice@example.com');
    expect(me.json.authEnabled).toBe(true);

    const dup = await call('POST', '/api/auth/register', { email: 'alice@example.com', password: 'another-password' });
    expect(dup.status).toBe(201);
    expect(dup.json).toEqual(res.json);
    expect(dup.headers.get('set-cookie')).toBeNull();
    expect((await call('POST', '/api/auth/login', { email: 'alice@example.com', password: 'another-password' })).status).toBe(401);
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

    // Garments are owner-scoped too and cannot be grouped into another user's project.
    const aliceGarment = await call('POST', '/api/garments', { title: 'Alice beanie', garment: 'beanie' }, { cookie: alice.cookie });
    expect(aliceGarment.status).toBe(201);
    const bobAttach = await call(
      'POST',
      `/api/projects/${projectId}/garments`,
      { garmentId: aliceGarment.json.id },
      { cookie: bob.cookie },
    );
    expect(bobAttach.status).toBe(404);
    const bobWithGarment = await call(
      'POST',
      '/api/projects',
      { title: 'Bob group', garmentIds: [aliceGarment.json.id] },
      { cookie: bob.cookie },
    );
    expect(bobWithGarment.status).toBe(404);
    expect((await call('GET', `/api/projects/${projectId}`, undefined, { cookie: alice.cookie })).status).toBe(404);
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
            headers: { 'content-type': 'application/json', 'x-requested-with': 'StitchGrid' },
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

describe('API key hardening', () => {
  type CallRes = { status: number; json: any; headers: Headers };
  async function registerUser(email: string) {
    const res = await call('POST', '/api/auth/register', { email, password: 'correct-horse', name: 'Key User' });
    expect(res.status).toBe(201);
    const login = await call('POST', '/api/auth/login', { email, password: 'correct-horse' });
    expect(login.status).toBe(200);
    return setCookie(login);
  }
  async function req(
    method: string,
    path: string,
    opts: { cookie?: string; key?: string; body?: unknown; headers?: Record<string, string> } = {},
  ): Promise<CallRes> {
    const h: Record<string, string> = { ...(opts.headers ?? {}) };
    if (!h['x-requested-with']) h['x-requested-with'] = 'StitchGrid';
    if (opts.cookie) h.cookie = opts.cookie;
    if (opts.key) h.authorization = `Bearer ${opts.key}`;
    if (opts.body !== undefined) h['content-type'] = 'application/json';
    const res = await api.app.handle(
      new Request(`http://localhost${path}`, {
        method,
        headers: h,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      }),
    );
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* not json */
    }
    return { status: res.status, json, headers: res.headers };
  }

  test('keys are scoped, session-only to manage, and default to read + write', async () => {
    const cookie = await registerUser('scopes@example.com');
    const chart = await req('POST', '/api/charts', {
      cookie,
      body: { title: 'Scoped chart', craft: 'pixel', width: 4, height: 4 },
    });
    const chartId = chart.json.id;

    const created = await req('POST', '/api/auth/api-keys', { cookie, body: { name: 'MCP default' } });
    expect(created.status).toBe(201);
    expect(created.json.apiKey.scopes).toEqual(['read', 'write']);
    expect(created.json.apiKey.expiresAt).toBeTruthy();
    const key = created.json.key as string;
    expect(created.json.apiKey.prefix).toBe(key.slice(0, 11));

    // read + write work
    expect((await req('GET', `/api/charts/${chartId}`, { key })).status).toBe(200);
    const ops = await req('POST', `/api/charts/${chartId}/ops`, {
      key,
      body: { expectedVersion: 1, ops: [{ type: 'set', cells: [[1, 1, 'red']] }] },
    });
    expect(ops.status).toBe(200);

    // delete scope is missing by default
    const del = await req('DELETE', `/api/charts/${chartId}?expectedVersion=2`, { key });
    expect(del.status).toBe(403);
    expect(del.json.error).toContain('"delete"');

    // key management and password changes are session-only
    expect((await req('GET', '/api/auth/api-keys', { key })).status).toBe(403);
    expect((await req('POST', '/api/auth/api-keys', { key, body: { name: 'Nope' } })).status).toBe(403);
    expect((await req('POST', '/api/auth/api-keys/revoke-all', { key })).status).toBe(403);
    expect(
      (await req('POST', '/api/auth/change-password', { key, body: { currentPassword: 'x', newPassword: 'yyyyyyyy' } })).status,
    ).toBe(403);

    // a delete-scoped key can delete (moves to trash)
    const delKey = await req('POST', '/api/auth/api-keys', {
      cookie,
      body: { name: 'Cleanup', scopes: ['read', 'delete'] },
    });
    const delOk = await req('DELETE', `/api/charts/${chartId}?expectedVersion=2`, { key: delKey.json.key });
    expect(delOk.status).toBe(200);
    expect(delOk.json.trashed).toBe(true);

    // AI scope is separate
    const aiDenied = await req('POST', `/api/charts/${chartId}/ai-edit`, { key, body: { prompt: 'test' } });
    expect(aiDenied.status).toBe(403);
    expect(aiDenied.json.error).toContain('"ai"');
  });

  test('key expiry, rotation, revoke-all, activity and rate limits', async () => {
    const cookie = await registerUser('lifecycle@example.com');
    const created = await req('POST', '/api/auth/api-keys', {
      cookie,
      body: { name: 'Rotate me', scopes: ['read'], expiresInDays: 30 },
    });
    const keyId = created.json.apiKey.id;
    const oldKey = created.json.key;
    expect(created.json.apiKey.scopes).toEqual(['read']);
    expect((await req('GET', '/api/charts', { key: oldKey })).status).toBe(200);

    const listed = await req('GET', '/api/auth/api-keys', { cookie });
    const row = listed.json.apiKeys.find((k: any) => k.id === keyId);
    expect(row.scopes).toEqual(['read']);
    expect(row.expiresAt).toBeTruthy();
    expect(row.lastUsedIp).toBeTruthy();

    const activity = await req('GET', `/api/auth/api-keys/${keyId}/activity`, { cookie });
    expect(activity.status).toBe(200);
    expect(activity.json.activities.some((a: any) => a.path === '/api/charts' && a.method === 'GET')).toBe(true);

    // rotate: old secret stops working, new one works
    const rotated = await req('POST', `/api/auth/api-keys/${keyId}/rotate`, { cookie });
    expect(rotated.status).toBe(200);
    const newKey = rotated.json.key;
    expect(newKey).not.toBe(oldKey);
    expect((await req('GET', '/api/charts', { key: oldKey })).status).toBe(401);
    expect((await req('GET', '/api/charts', { key: newKey })).status).toBe(200);

    // revoke all
    const revokeAll = await req('POST', '/api/auth/api-keys/revoke-all', { cookie });
    expect(revokeAll.status).toBe(200);
    expect(revokeAll.json.revoked).toBeGreaterThanOrEqual(1);
    expect((await req('GET', '/api/charts', { key: newKey })).status).toBe(401);

    // expired key is rejected
    const exp = await req('POST', '/api/auth/api-keys', { cookie, body: { name: 'Expired soon', scopes: ['read'], expiresInDays: 1 } });
    api.sqlite
      .query('UPDATE api_keys SET expires_at = ? WHERE id = ?')
      .run(new Date(Date.now() - 1000).toISOString(), exp.json.apiKey.id);
    expect((await req('GET', '/api/charts', { key: exp.json.key })).status).toBe(401);

    // invalid scopes are rejected
    expect((await req('POST', '/api/auth/api-keys', { cookie, body: { name: 'Bad', scopes: ['root'] } })).status).toBe(400);
    expect((await req('POST', '/api/auth/api-keys', { cookie, body: { name: 'None', scopes: [] } })).status).toBe(400);
  });

  test('API key rate limiting returns 429', async () => {
    const limited = createApi({ dbPath: ':memory:', serveWeb: false, cookieSecure: false, apiKeyRatePerMinute: 2 });
    try {
      await limited.app.handle(
        new Request('http://localhost/api/auth/register', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-requested-with': 'StitchGrid' },
          body: JSON.stringify({ email: 'ratekey@example.com', password: 'correct-horse' }),
        }),
      );
      const login = await limited.app.handle(
        new Request('http://localhost/api/auth/login', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-requested-with': 'StitchGrid' },
          body: JSON.stringify({ email: 'ratekey@example.com', password: 'correct-horse' }),
        }),
      );
      const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0]!;
      const created = await limited.app.handle(
        new Request('http://localhost/api/auth/api-keys', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-requested-with': 'StitchGrid', cookie },
          body: JSON.stringify({ name: 'Rate limited' }),
        }),
      );
      const key = ((await created.json()) as { key: string }).key;
      const hit = () =>
        limited.app.handle(new Request('http://localhost/api/charts', { headers: { authorization: `Bearer ${key}` } }));
      expect((await hit()).status).toBe(200);
      expect((await hit()).status).toBe(200);
      const third = await hit();
      expect(third.status).toBe(429);
      expect(third.headers.get('retry-after')).toBeTruthy();
    } finally {
      limited.sqlite.close();
    }
  });
});

describe('device pairing flow, connected clients and chart-scoped keys', () => {
  async function reg(email: string): Promise<string> {
    await api.app.handle(
      new Request('http://localhost/api/auth/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-requested-with': 'StitchGrid' },
        body: JSON.stringify({ email, password: 'correct-horse', name: 'Pair User' }),
      }),
    );
    const login = await api.app.handle(
      new Request('http://localhost/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-requested-with': 'StitchGrid' },
        body: JSON.stringify({ email, password: 'correct-horse' }),
      }),
    );
    return (login.headers.get('set-cookie') ?? '').split(';')[0]!;
  }
  async function req(
    method: string,
    path: string,
    opts: { cookie?: string; key?: string; body?: unknown; headers?: Record<string, string> } = {},
  ) {
    const h: Record<string, string> = { ...(opts.headers ?? {}) };
    if (!h['x-requested-with']) h['x-requested-with'] = 'StitchGrid';
    if (opts.cookie) h.cookie = opts.cookie;
    if (opts.key) h.authorization = `Bearer ${opts.key}`;
    if (opts.body !== undefined) h['content-type'] = 'application/json';
    const res = await api.app.handle(
      new Request(`http://localhost${path}`, {
        method,
        headers: h,
        body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
      }),
    );
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      /* not json */
    }
    return { status: res.status, json, headers: res.headers };
  }

  test('device-code approval issues rotating short-lived tokens and revocable clients', async () => {
    const cookie = await reg('device@example.com');
    const chartRes = await req('POST', '/api/charts', { cookie, body: { title: 'Device chart', craft: 'pixel', width: 4, height: 4 } });
    const chartId = chartRes.json.id;

    const started = await req('POST', '/api/auth/device/code', {
      body: { clientName: 'Claude Code on laptop', clientVersion: '1.2.3', scopes: ['read', 'write'] },
    });
    expect(started.status).toBe(200);
    expect(started.json.device_code).toBeTruthy();
    expect(started.json.user_code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(started.json.verification_uri_complete).toContain(`?pair=${started.json.user_code}`);
    const { device_code, user_code } = started.json;

    // Poll before approval → authorization_pending
    const pending = await req('POST', '/api/auth/device/token', {
      body: { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code },
    });
    expect(pending.status).toBe(400);
    expect(pending.json.error).toBe('authorization_pending');

    // Only a session can look up/approve
    expect((await req('GET', `/api/auth/device/lookup?code=${encodeURIComponent(user_code)}`)).status).toBe(401);
    const lookup = await req('GET', `/api/auth/device/lookup?code=${encodeURIComponent(user_code)}`, { cookie });
    expect(lookup.status).toBe(200);
    expect(lookup.json.status).toBe('pending');
    expect(lookup.json.clientName).toBe('Claude Code on laptop');
    expect(lookup.json.scopes).toEqual(['read', 'write']);

    const approved = await req('POST', '/api/auth/device/approve', { cookie, body: { userCode: user_code } });
    expect(approved.status).toBe(200);
    expect(approved.json.status).toBe('approved');

    // Exchange device code → tokens
    const exchanged = await req('POST', '/api/auth/device/token', {
      body: { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code },
    });
    expect(exchanged.status).toBe(200);
    expect(exchanged.json.access_token).toStartWith('sg_');
    expect(exchanged.json.refresh_token).toStartWith('rt_');
    expect(exchanged.json.token_type).toBe('Bearer');
    expect(exchanged.json.expires_in).toBeGreaterThan(0);
    const clientId = exchanged.json.client_id;
    const access1 = exchanged.json.access_token;
    const refresh1 = exchanged.json.refresh_token;

    // Device code is single-use
    const reuse = await req('POST', '/api/auth/device/token', {
      body: { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code },
    });
    expect(reuse.status).toBe(400);
    expect(reuse.json.error).toBe('invalid_grant');

    // Paired access token works with granted scopes
    expect((await req('GET', '/api/charts', { key: access1 })).status).toBe(200);
    expect((await req('POST', `/api/charts/${chartId}/ops`, {
      key: access1,
      body: { expectedVersion: 1, ops: [{ type: 'set', cells: [[1, 1, 'red']] }] },
    })).status).toBe(200);

    // Paired tokens cannot manage keys/clients/pairing or use ungranted scopes
    expect((await req('GET', '/api/auth/api-keys', { key: access1 })).status).toBe(403);
    expect((await req('GET', '/api/auth/clients', { key: access1 })).status).toBe(403);
    expect((await req('DELETE', `/api/charts/${chartId}?expectedVersion=2`, { key: access1 })).status).toBe(403);

    // Connected clients list
    const clients = await req('GET', '/api/auth/clients', { cookie });
    expect(clients.status).toBe(200);
    const client = clients.json.clients.find((c: any) => c.id === clientId);
    expect(client).toBeTruthy();
    expect(client.name).toBe('Claude Code on laptop');
    expect(client.clientVersion).toBe('1.2.3');
    expect(client.scopes).toEqual(['read', 'write']);
    expect(client.accessPrefix).toBe(access1.slice(0, 11));

    // Refresh rotates access + refresh tokens; old ones stop working
    const refreshed = await req('POST', '/api/auth/device/token', {
      body: { grant_type: 'refresh_token', refresh_token: refresh1 },
    });
    expect(refreshed.status).toBe(200);
    const access2 = refreshed.json.access_token;
    const refresh2 = refreshed.json.refresh_token;
    expect(access2).not.toBe(access1);
    expect(refresh2).not.toBe(refresh1);
    expect((await req('GET', '/api/charts', { key: access1 })).status).toBe(401);
    expect((await req('GET', '/api/charts', { key: access2 })).status).toBe(200);
    const replayRefresh = await req('POST', '/api/auth/device/token', {
      body: { grant_type: 'refresh_token', refresh_token: refresh1 },
    });
    expect(replayRefresh.status).toBe(400);
    expect(replayRefresh.json.error).toBe('invalid_grant');

    // Disconnect client → tokens stop working
    const revoked = await req('DELETE', `/api/auth/clients/${clientId}`, { cookie });
    expect(revoked.status).toBe(200);
    expect((await req('GET', '/api/charts', { key: access2 })).status).toBe(401);
    expect((await req('POST', '/api/auth/device/token', {
      body: { grant_type: 'refresh_token', refresh_token: refresh2 },
    })).status).toBe(400);

    // Denied pairing flow
    const deniedStart = await req('POST', '/api/auth/device/code', { body: { clientName: 'Denied agent' } });
    expect((await req('POST', '/api/auth/device/deny', { cookie, body: { userCode: deniedStart.json.user_code } })).status).toBe(200);
    const deniedPoll = await req('POST', '/api/auth/device/token', {
      body: { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: deniedStart.json.device_code },
    });
    expect(deniedPoll.json.error).toBe('access_denied');

    // Expired pairing code
    const expStart = await req('POST', '/api/auth/device/code', { body: { clientName: 'Slow agent' } });
    api.sqlite
      .query('UPDATE device_codes SET expires_at = ? WHERE user_code = ?')
      .run(new Date(Date.now() - 1000).toISOString(), expStart.json.user_code);
    const expPoll = await req('POST', '/api/auth/device/token', {
      body: { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: expStart.json.device_code },
    });
    expect(expPoll.json.error).toBe('expired_token');
  });

  test('per-chart scoped keys only see and edit allowed charts', async () => {
    const cookie = await reg('chartscope@example.com');
    const a = await req('POST', '/api/charts', { cookie, body: { title: 'Allowed chart', craft: 'pixel', width: 4, height: 4 } });
    const b = await req('POST', '/api/charts', { cookie, body: { title: 'Hidden chart', craft: 'pixel', width: 4, height: 4 } });
    const allowedId = a.json.id;
    const hiddenId = b.json.id;

    const created = await req('POST', '/api/auth/api-keys', {
      cookie,
      body: { name: 'Chart scoped', scopes: ['read', 'write', 'delete'], chartIds: [allowedId] },
    });
    expect(created.status).toBe(201);
    expect(created.json.apiKey.chartIds).toEqual([allowedId]);
    const key = created.json.key;

    const list = await req('GET', '/api/charts', { key });
    expect(list.status).toBe(200);
    const ids = list.json.charts.map((c: any) => c.id);
    expect(ids).toContain(allowedId);
    expect(ids).not.toContain(hiddenId);

    expect((await req('GET', `/api/charts/${allowedId}`, { key })).status).toBe(200);
    const hiddenRead = await req('GET', `/api/charts/${hiddenId}`, { key });
    expect(hiddenRead.status).toBe(403);
    expect(hiddenRead.json.code).toBe('API_KEY_CHART_SCOPE_REQUIRED');
    expect((await req('POST', `/api/charts/${allowedId}/ops`, {
      key,
      body: { expectedVersion: 1, ops: [{ type: 'set', cells: [[1, 1, 'red']] }] },
    })).status).toBe(200);
    expect((await req('POST', `/api/charts/${hiddenId}/ops`, {
      key,
      body: { expectedVersion: 1, ops: [{ type: 'set', cells: [[1, 1, 'red']] }] },
    })).status).toBe(403);
    // Cannot create new charts or access Garment Studio
    expect((await req('POST', '/api/charts', { key, body: { title: 'Nope', craft: 'pixel', width: 4, height: 4 } })).status).toBe(403);
    expect((await req('GET', '/api/garments', { key })).status).toBe(403);

    // Creating a draft on the allowed chart works; render/diff allowed
    const draft = await req('POST', `/api/charts/${allowedId}/drafts`, { key, body: { name: 'Scoped draft' } });
    expect(draft.status).toBe(201);
    expect((await req('GET', `/api/drafts/${draft.json.id}`, { key })).status).toBe(200);
    expect((await req('POST', `/api/drafts/${draft.json.id}/ops`, {
      key,
      body: { expectedVersion: 1, ops: [{ type: 'set', cells: [[2, 2, 'blue']] }] },
    })).status).toBe(200);

    // Delete allowed chart works; hidden chart delete is scoped-blocked
    expect((await req('DELETE', `/api/charts/${allowedId}?expectedVersion=2`, { key })).status).toBe(200);
    expect((await req('DELETE', `/api/charts/${hiddenId}?expectedVersion=1`, { key })).status).toBe(403);
  });
});
