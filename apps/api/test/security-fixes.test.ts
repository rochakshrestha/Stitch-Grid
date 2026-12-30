import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { DEFAULT_KNIT_SHADER_PARAMS, LIMITS } from '@stitchgrid/core';
import { createApi, type Api } from '../src/app.ts';
import { createDb } from '../src/db/client.ts';
import * as auth from '../src/auth.ts';

interface CallOptions {
  cookie?: string;
  key?: string;
  body?: unknown;
  headers?: Record<string, string>;
  noRequestedWith?: boolean;
}

async function call(api: Api, method: string, path: string, opts: CallOptions = {}) {
  const headers = new Headers(opts.headers);
  if (opts.cookie) headers.set('cookie', opts.cookie);
  if (opts.key) headers.set('authorization', `Bearer ${opts.key}`);
  if (!opts.noRequestedWith && !headers.has('x-requested-with')) headers.set('x-requested-with', 'StitchGrid');
  if (opts.body !== undefined && !headers.has('content-type')) headers.set('content-type', 'application/json');
  const res = await api.app.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers,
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
  return { status: res.status, headers: res.headers, json, text };
}

async function register(api: Api, email: string, password = 'correct-horse') {
  const res = await call(api, 'POST', '/api/auth/register', { body: { email, password, name: 'Security Test' } });
  expect(res.status).toBe(201);
  const login = await call(api, 'POST', '/api/auth/login', { body: { email, password } });
  expect(login.status).toBe(200);
  return (login.headers.get('set-cookie') ?? '').split(';')[0]!;
}

let api: Api;

beforeAll(() => {
  api = createApi({
    dbPath: ':memory:',
    serveWeb: false,
    cookieSecure: false,
    authLimits: { loginMax: 100, registerMax: 100, windowMs: 60_000 },
  });
});

afterAll(() => {
  api.sqlite.close();
});

describe('security hardening', () => {
  test('CSRF check rejects missing, null and cross-origin headers and accepts same-origin', async () => {
    const cookie = await register(api, 'csrf@example.com');
    const body = { title: 'CSRF chart', craft: 'pixel', width: 2, height: 2 };

    const noHeaders = await call(api, 'POST', '/api/charts', { cookie, body, noRequestedWith: true });
    expect(noHeaders.status).toBe(403);

    const nullOrigin = await call(api, 'POST', '/api/charts', {
      cookie,
      body,
      noRequestedWith: true,
      headers: { origin: 'null' },
    });
    expect(nullOrigin.status).toBe(403);

    const crossOrigin = await call(api, 'POST', '/api/charts', {
      cookie,
      body,
      noRequestedWith: true,
      headers: { origin: 'http://evil.example' },
    });
    expect(crossOrigin.status).toBe(403);

    const sameOrigin = await call(api, 'POST', '/api/charts', {
      cookie,
      body,
      noRequestedWith: true,
      headers: { origin: 'http://localhost' },
    });
    expect(sameOrigin.status).toBe(201);
  });

  test('invite code gate is enforced when configured', async () => {
    const invited = createApi({
      dbPath: ':memory:',
      serveWeb: false,
      inviteCode: 's3cret-invite',
      authLimits: { loginMax: 100, registerMax: 100, windowMs: 60_000 },
    });
    try {
      const body = { email: 'invite@example.com', password: 'correct-horse' };
      expect((await call(invited, 'POST', '/api/auth/register', { body })).status).toBe(403);
      expect((await call(invited, 'POST', '/api/auth/register', { body: { ...body, inviteCode: 'wrong' } })).status).toBe(403);
      expect((await call(invited, 'POST', '/api/auth/register', { body: { ...body, inviteCode: 's3cret-invite' } })).status).toBe(201);
      const me = await call(invited, 'GET', '/api/auth/me');
      expect(me.json.inviteRequired).toBe(true);
      const login = await call(invited, 'POST', '/api/auth/login', { body });
      expect(login.status).toBe(200);
    } finally {
      invited.sqlite.close();
    }
  });

  test('registration response is identical for new and existing emails', async () => {
    const email = 'enumeration@example.com';
    const first = await call(api, 'POST', '/api/auth/register', {
      body: { email, password: 'correct-horse', name: 'First' },
    });
    const second = await call(api, 'POST', '/api/auth/register', {
      body: { email, password: 'different-password', name: 'Second' },
    });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.json).toEqual(first.json);
    expect(first.headers.get('set-cookie')).toBeNull();
    expect(second.headers.get('set-cookie')).toBeNull();
    // The original account/password remains unchanged.
    expect((await call(api, 'POST', '/api/auth/login', { body: { email, password: 'correct-horse' } })).status).toBe(200);
    expect((await call(api, 'POST', '/api/auth/login', { body: { email, password: 'different-password' } })).status).toBe(401);
  });

  test('chart import requires authentication before analysis', async () => {
    const res = await call(api, 'POST', '/api/charts/import', {
      body: { craft: 'pixel', rows: ['AA', 'AA'] },
      noRequestedWith: true,
    });
    expect(res.status).toBe(401);
  });

  test('render, ops and chartIds limits reject abusive requests', async () => {
    const cookie = await register(api, 'limits@example.com');
    const chart = await call(api, 'POST', '/api/charts', {
      cookie,
      body: { title: 'Big chart', craft: 'pixel', width: 200, height: 200 },
    });
    expect(chart.status).toBe(201);
    const chartId = chart.json.id;

    const manyPages = await call(api, 'GET', `/api/charts/${chartId}/render?format=svg&pageCols=1&pageRows=1`, { cookie });
    expect(manyPages.status).toBe(400);
    expect(manyPages.json.error).toMatch(/maximum/);

    const hugePng = await call(api, 'GET', `/api/charts/${chartId}/render?format=png&cellSize=80`, { cookie });
    expect(hugePng.status).toBe(400);

    const tooManyOps = await call(api, 'POST', `/api/charts/${chartId}/ops`, {
      cookie,
      body: {
        expectedVersion: 1,
        ops: Array.from({ length: LIMITS.maxOps + 1 }, () => ({ type: 'flip', axis: 'horizontal' })),
      },
    });
    expect([400, 422]).toContain(tooManyOps.status);

    const tooManyLayers = await call(api, 'POST', `/api/charts/${chartId}/ops`, {
      cookie,
      body: {
        expectedVersion: 1,
        ops: Array.from({ length: LIMITS.maxLayers }, () => ({ type: 'layerAdd' })),
      },
    });
    expect(tooManyLayers.status).toBe(400);

    const tooManyChartIds = await call(api, 'POST', '/api/auth/api-keys', {
      cookie,
      body: { name: 'Too wide', chartIds: Array.from({ length: auth.MAX_CHART_IDS + 1 }, (_, i) => `c${i}`) },
    });
    expect([400, 422]).toContain(tooManyChartIds.status);

    const oldProject = await call(api, 'POST', '/api/projects', {
      cookie,
      body: {
        title: 'Huge source',
        sourceWidth: 1,
        sourceHeight: 1_000_000,
        parts: [{ label: 'A', chart: { craft: 'pixel', width: 1, height: 1 } }],
      },
    });
    expect(oldProject.status).toBe(400);
  });

  test('chart-scoped API key cannot attach an unlisted chart or change profile', async () => {
    const cookie = await register(api, 'scope@example.com');
    const a = await call(api, 'POST', '/api/charts', { cookie, body: { title: 'A', craft: 'pixel', width: 2, height: 2 } });
    const b = await call(api, 'POST', '/api/charts', { cookie, body: { title: 'B', craft: 'pixel', width: 2, height: 2 } });
    const allowedId = a.json.id;
    const hiddenId = b.json.id;
    const project = await call(api, 'POST', '/api/projects', {
      cookie,
      body: { title: 'Scoped project', parts: [{ label: 'A', chartId: allowedId }] },
    });
    expect(project.status).toBe(201);
    const projectId = project.json.id;

    const keyRes = await call(api, 'POST', '/api/auth/api-keys', {
      cookie,
      body: { name: 'Scoped', scopes: ['read', 'write'], chartIds: [allowedId] },
    });
    expect(keyRes.status).toBe(201);
    const key = keyRes.json.key;

    const attach = await call(api, 'POST', `/api/projects/${projectId}/parts`, {
      key,
      body: { chartId: hiddenId, expectedVersion: 1 },
    });
    expect(attach.status).toBe(403);
    expect(attach.json.code).toBe('API_KEY_CHART_SCOPE_REQUIRED');

    const rename = await call(api, 'PATCH', '/api/auth/me', { key, body: { name: 'Renamed' } });
    expect(rename.status).toBe(403);
  });

  test('project Markdown export escapes title and part labels', async () => {
    const cookie = await register(api, 'markdown@example.com');
    const project = await call(api, 'POST', '/api/projects', {
      cookie,
      body: {
        title: '<img src=x onerror=alert(1)>',
        parts: [
          {
            label: 'A|B <script>x</script>',
            chart: { title: '<b>Chart</b>', craft: 'pixel', width: 2, height: 2, rows: ['R.', 'RR'] },
          },
        ],
      },
    });
    expect(project.status).toBe(201);
    const md = await call(api, 'GET', `/api/projects/${project.json.id}/instructions?format=markdown`, { cookie });
    expect(md.status).toBe(200);
    expect(md.text).not.toContain('<img');
    expect(md.text).not.toContain('<script>');
    expect(md.text).not.toContain('<b>Chart</b>');
    expect(md.text).toContain('&lt;img');
  });

  test('device refresh-token replay revokes the client and token family', async () => {
    const cookie = await register(api, 'replay@example.com');
    const started = await call(api, 'POST', '/api/auth/device/code', { body: { scopes: ['read'] } });
    expect(started.status).toBe(200);
    const { device_code, user_code } = started.json;
    expect((await call(api, 'POST', '/api/auth/device/approve', { cookie, body: { userCode: user_code } })).status).toBe(200);
    const exchanged = await call(api, 'POST', '/api/auth/device/token', { body: { device_code } });
    expect(exchanged.status).toBe(200);
    const oldRefresh = exchanged.json.refresh_token as string;
    const oldAccess = exchanged.json.access_token as string;
    expect((await call(api, 'GET', '/api/charts', { key: oldAccess })).status).toBe(200);
    const activityCount = () =>
      (api.sqlite.query('SELECT COUNT(*) AS n FROM api_key_activities').get() as { n: number }).n;
    const beforeRefresh = activityCount();
    expect(beforeRefresh).toBeGreaterThan(0);
    const rotated = await call(api, 'POST', '/api/auth/device/token', {
      body: { grant_type: 'refresh_token', refresh_token: oldRefresh },
    });
    expect(rotated.status).toBe(200);
    const newAccess = rotated.json.access_token as string;
    expect(activityCount()).toBe(beforeRefresh);

    const replay = await call(api, 'POST', '/api/auth/device/token', {
      body: { grant_type: 'refresh_token', refresh_token: oldRefresh },
    });
    expect(replay.status).toBe(400);
    expect(replay.json.error).toBe('invalid_grant');

    expect((await call(api, 'GET', '/api/charts', { key: newAccess })).status).toBe(401);
    const clients = await call(api, 'GET', '/api/auth/clients', { cookie });
    expect(clients.status).toBe(200);
    expect(clients.json.clients).toHaveLength(0);
  });

  test('password change revokes old sessions and pending approved device codes', async () => {
    const cookie = await register(api, 'rotate@example.com');
    const started = await call(api, 'POST', '/api/auth/device/code', { body: { scopes: ['read'] } });
    const { device_code, user_code } = started.json;
    expect((await call(api, 'POST', '/api/auth/device/approve', { cookie, body: { userCode: user_code } })).status).toBe(200);

    const changed = await call(api, 'POST', '/api/auth/change-password', {
      cookie,
      body: { currentPassword: 'correct-horse', newPassword: 'new-correct-horse' },
    });
    expect(changed.status).toBe(200);
    const newCookie = (changed.headers.get('set-cookie') ?? '').split(';')[0]!;

    expect((await call(api, 'GET', '/api/charts', { cookie })).status).toBe(401);
    expect((await call(api, 'GET', '/api/charts', { cookie: newCookie })).status).toBe(200);
    const exchange = await call(api, 'POST', '/api/auth/device/token', { body: { device_code } });
    expect(exchange.status).toBe(400);
  });

  test('knit calibration samples and profiles are isolated per user', async () => {
    const alice = await register(api, 'knit-alice@example.com');
    const bob = await register(api, 'knit-bob@example.com');
    const updated = await call(api, 'PUT', '/api/knit-calibration', {
      cookie: alice,
      body: { mode: 'calibrated', params: { fuzzCount: 5 } },
    });
    expect(updated.status).toBe(200);
    expect(updated.json.profile.mode).toBe('calibrated');

    const bobRead = await call(api, 'GET', '/api/knit-calibration', { cookie: bob });
    expect(bobRead.status).toBe(200);
    expect(bobRead.json.profile.mode).toBe('default');
    expect(bobRead.json.samples).toHaveLength(0);

    const aliceId = (await call(api, 'GET', '/api/auth/me', { cookie: alice })).json.user.id;
    const sampleId = 'ks_security_test';
    api.sqlite
      .query(
        `INSERT INTO knit_calibration_samples
          (id, owner_id, label, width, height, thumbnail_data_url, metrics, derived_params, enabled, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        sampleId,
        aliceId,
        'Swatch',
        8,
        8,
        'data:image/jpeg;base64,AA==',
        '{}',
        JSON.stringify(DEFAULT_KNIT_SHADER_PARAMS),
        1,
        new Date().toISOString(),
      );

    const bobSamples = await call(api, 'GET', '/api/knit-calibration', { cookie: bob });
    expect(bobSamples.json.samples).toHaveLength(0);
    expect((await call(api, 'DELETE', `/api/knit-calibration/samples/${sampleId}`, { cookie: bob })).status).toBe(404);
    expect((await call(api, 'DELETE', `/api/knit-calibration/samples/${sampleId}`, { cookie: alice })).status).toBe(200);
  });

  test('API key rate-limit rejections do not write activity rows', async () => {
    const limited = createApi({
      dbPath: ':memory:',
      serveWeb: false,
      cookieSecure: false,
      apiKeyRatePerMinute: 1,
      authLimits: { loginMax: 100, registerMax: 100, windowMs: 60_000 },
    });
    try {
      const cookie = await register(limited, 'ratelimit@example.com');
      const created = await call(limited, 'POST', '/api/auth/api-keys', { cookie, body: { name: 'Rate key' } });
      expect(created.status).toBe(201);
      const keyId = created.json.apiKey.id;
      const key = created.json.key;
      expect((await call(limited, 'GET', '/api/charts', { key })).status).toBe(200);
      const before = limited.sqlite
        .query('SELECT COUNT(*) AS n FROM api_key_activities WHERE api_key_id = ?')
        .get(keyId) as { n: number };
      expect(before.n).toBe(1);
      expect((await call(limited, 'GET', '/api/charts', { key })).status).toBe(429);
      const after = limited.sqlite
        .query('SELECT COUNT(*) AS n FROM api_key_activities WHERE api_key_id = ?')
        .get(keyId) as { n: number };
      expect(after.n).toBe(1);
    } finally {
      limited.sqlite.close();
    }
  });
});

describe('password reset concurrency', () => {
  test('a reset token can be redeemed only once under concurrent requests', async () => {
    const { db, sqlite } = createDb(':memory:');
    try {
      await auth.registerUser(db, { email: 'reset-race@example.com', password: 'correct-horse' });
      const reset = auth.createPasswordReset(db, 'reset-race@example.com');
      expect(reset).not.toBeNull();
      const results = await Promise.allSettled([
        auth.consumePasswordReset(db, reset!.token, 'new-password-one'),
        auth.consumePasswordReset(db, reset!.token, 'new-password-two'),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    } finally {
      sqlite.close();
    }
  });
});
