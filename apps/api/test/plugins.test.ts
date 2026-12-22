import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createApi, type Api } from '../src/app.ts';
import { cookieForNewUser } from './auth-helper.ts';

let api: Api;
let authCookie = '';
let otherCookie = '';

async function call(method: string, path: string, body?: unknown, cookie = authCookie) {
  const headers: Record<string, string> = { cookie };
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await api.app.handle(
    new Request(`http://localhost${path}`, {
      method,
      headers,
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
  return { status: res.status, json, text };
}

interface CapturedRequest {
  method: string;
  url: string;
  body: any;
}

function startPluginServer(handler: (req: Request, body: any) => Response | Promise<Response>) {
  const requests: CapturedRequest[] = [];
  const server = Bun.serve({
    port: 0,
    fetch: async (req) => {
      const url = new URL(req.url);
      let body: any = undefined;
      try {
        body = await req.json();
      } catch {
        body = undefined;
      }
      requests.push({ method: req.method, url: url.pathname, body });
      return handler(req, body);
    },
  });
  return {
    url: `http://localhost:${server.port}`,
    port: server.port,
    requests,
    stop: () => server.stop(true),
  };
}

let pluginServer: ReturnType<typeof startPluginServer> | null = null;

beforeAll(async () => {
  api = createApi({ dbPath: ':memory:', serveWeb: false });
  authCookie = await cookieForNewUser(api);
  otherCookie = await cookieForNewUser(api);
});

afterAll(() => {
  pluginServer?.stop();
  api.sqlite.close();
});

const echoInputSchema = { type: 'object', properties: { msg: { type: 'string' } }, required: ['msg'] };

describe('plugins CRUD', () => {
  test('auth required', async () => {
    const res = await call('GET', '/api/plugins', undefined, '');
    expect(res.status).toBe(401);
  });

  test('create + list + get + patch + delete', async () => {
    const created = await call('POST', '/api/plugins', {
      name: 'echo',
      endpointUrl: 'http://localhost:9/echo',
      inputSchema: echoInputSchema,
    });
    expect(created.status).toBe(201);
    expect(created.json.id).toBeTruthy();
    expect(created.json.name).toBe('echo');
    expect(created.json.method).toBe('POST');
    expect(created.json.enabled).toBe(1);
    expect(created.json.timeoutMs).toBe(10000);
    expect(created.json.headers).toBeNull();
    expect(created.json.description).toBeNull();

    const list = await call('GET', '/api/plugins');
    expect(list.status).toBe(200);
    expect(list.json.plugins).toHaveLength(1);
    expect(list.json.plugins[0].name).toBe('echo');

    const got = await call('GET', `/api/plugins/${created.json.id}`);
    expect(got.status).toBe(200);
    expect(got.json.id).toBe(created.json.id);

    const patched = await call('PATCH', `/api/plugins/${created.json.id}`, { name: 'echo-2' });
    expect(patched.status).toBe(200);
    expect(patched.json.name).toBe('echo-2');

    const del = await call('DELETE', `/api/plugins/${created.json.id}`);
    expect(del.status).toBe(200);
    expect(del.json.ok).toBe(true);
    expect(del.json.id).toBe(created.json.id);

    const afterDelete = await call('GET', '/api/plugins');
    expect(afterDelete.json.plugins).toHaveLength(0);
  });

  test('validation errors', async () => {
    const badName = await call('POST', '/api/plugins', { name: 'Bad Name', endpointUrl: 'http://localhost:9/x', inputSchema: echoInputSchema });
    expect(badName.status).toBe(400);
    expect(badName.json.error).toContain('name');

    const badUrl = await call('POST', '/api/plugins', { name: 'ok', endpointUrl: 'ftp://example.com/x', inputSchema: echoInputSchema });
    expect(badUrl.status).toBe(400);
    expect(badUrl.json.error).toContain('http or https');

    const noSchema = await call('POST', '/api/plugins', { name: 'ok', endpointUrl: 'http://localhost:9/x' });
    expect(noSchema.status).toBe(400);
    expect(noSchema.json.error).toContain('inputSchema');

    const badSchema = await call('POST', '/api/plugins', { name: 'ok', endpointUrl: 'http://localhost:9/x', inputSchema: [1, 2] });
    expect(badSchema.status).toBe(400);
    expect(badSchema.json.error).toContain('JSON Schema');

    const first = await call('POST', '/api/plugins', { name: 'echo', endpointUrl: 'http://localhost:9/x', inputSchema: echoInputSchema });
    expect(first.status).toBe(201);
    const second = await call('POST', '/api/plugins', { name: 'echo', endpointUrl: 'http://localhost:9/x', inputSchema: echoInputSchema });
    expect(second.status).toBe(409);
    expect(second.json.error).toContain('already exists');
  });

  test('per-user isolation', async () => {
    const created = await call('POST', '/api/plugins', { name: 'mine', endpointUrl: 'http://localhost:9/x', inputSchema: echoInputSchema });
    expect(created.status).toBe(201);
    const listOther = await call('GET', '/api/plugins', undefined, otherCookie);
    expect(listOther.status).toBe(200);
    expect(listOther.json.plugins).toHaveLength(0);
    const gotOther = await call('GET', `/api/plugins/${created.json.id}`, undefined, otherCookie);
    expect(gotOther.status).toBe(404);
  });
});

describe('plugin call', () => {
  let plugin: any;
  let chartId = '';

  const handler = (req: Request, body: any) => {
    return (async () => {
      return new Response(JSON.stringify({ content: `echo: ${body?.input?.msg ?? ''}`, data: { tool: body?.tool } }), {
        headers: { 'content-type': 'application/json' },
      });
    })();
  };

  beforeAll(() => {
    pluginServer = startPluginServer(handler);
  });

  test('proxy call with chart context and selection', async () => {
    const createdChart = await call('POST', '/api/charts', { craft: 'pixel', title: 'Ctx chart' });
    expect(createdChart.status).toBe(201);
    chartId = createdChart.json.id;

    const created = await call('POST', '/api/plugins', {
      name: 'echocall',
      endpointUrl: pluginServer!.url,
      inputSchema: echoInputSchema,
    });
    expect(created.status).toBe(201);
    plugin = created.json;

    const res = await call('POST', `/api/plugins/${plugin.id}/call`, {
      input: { msg: 'hi' },
      chartId,
      selection: { kind: 'rect', row1: 1, col1: 1, row2: 1, col2: 2 },
    });
    expect(res.status).toBe(200);
    expect(res.json.content).toBe('echo: hi');
    expect(res.json.data.tool).toBe('echocall');
    expect(res.json.ops).toBeUndefined();

    expect(pluginServer!.requests.length).toBe(1);
    const req = pluginServer!.requests[0];
    expect(req.method).toBe('POST');
    expect(req.body.tool).toBe('echocall');
    expect(req.body.input).toEqual({ msg: 'hi' });
    expect(req.body.context.chart.id).toBe(chartId);
    expect(req.body.context.chart.title).toBe('Ctx chart');
    expect(req.body.context.chart.width).toBe(createdChart.json.width);
    expect(req.body.context.chart.height).toBe(createdChart.json.height);
    expect(req.body.context.chart.palette).toEqual(createdChart.json.palette);
    expect(req.body.context.chart.cells).toEqual(createdChart.json.cells);
    expect(req.body.context.selection).toEqual({ kind: 'rect', row1: 1, col1: 1, row2: 1, col2: 2 });
  });

  test('input validated against inputSchema', async () => {
    const res = await call('POST', `/api/plugins/${plugin.id}/call`, { input: { wrong: 1 } });
    expect(res.status).toBe(400);
    expect(res.json.error).toContain('does not match');
  });

  test('input optional (defaults to {})', async () => {
    const created = await call('POST', '/api/plugins', {
      name: 'noargs',
      endpointUrl: pluginServer!.url,
      inputSchema: { type: 'object', properties: {} },
    });
    expect(created.status).toBe(201);
    const res = await call('POST', `/api/plugins/${created.json.id}/call`, {});
    expect(res.status).toBe(200);
    expect(pluginServer!.requests[pluginServer!.requests.length - 1].body.input).toEqual({});
  });
});

describe('plugin call edge cases', () => {
  test('timeout', async () => {
    const server = startPluginServer(async () => {
      await new Promise((r) => setTimeout(r, 1500));
      return new Response('{}', { headers: { 'content-type': 'application/json' } });
    });
    try {
      const created = await call('POST', '/api/plugins', {
        name: 'slow',
        endpointUrl: server.url,
        inputSchema: echoInputSchema,
        timeoutMs: 1000,
      });
      expect(created.status).toBe(201);
      const res = await call('POST', `/api/plugins/${created.json.id}/call`, { input: { msg: 'x' } });
      expect(res.status).toBe(400);
      expect(res.json.error).toContain('timed out');
    } finally {
      server.stop();
    }
  });

  test('oversized response', async () => {
    const server = startPluginServer(() => new Response(JSON.stringify({ data: 'x'.repeat(2 * 1024 * 1024) }), { headers: { 'content-type': 'application/json' } }));
    try {
      const created = await call('POST', '/api/plugins', { name: 'big', endpointUrl: server.url, inputSchema: echoInputSchema });
      expect(created.status).toBe(201);
      const res = await call('POST', `/api/plugins/${created.json.id}/call`, { input: { msg: 'x' } });
      expect(res.status).toBe(400);
      expect(res.json.error).toContain('exceeds 1 MB');
    } finally {
      server.stop();
    }
  });

  test('ops in plugin response is ignored', async () => {
    const server = startPluginServer(() => new Response(JSON.stringify({ ops: [{ type: 'set' }], content: 'no ops' }), { headers: { 'content-type': 'application/json' } }));
    try {
      const created = await call('POST', '/api/plugins', { name: 'opsplug', endpointUrl: server.url, inputSchema: echoInputSchema });
      expect(created.status).toBe(201);
      const res = await call('POST', `/api/plugins/${created.json.id}/call`, { input: { msg: 'x' } });
      expect(res.status).toBe(200);
      expect(res.json.content).toBe('no ops');
      expect(res.json.ops).toBeUndefined();
    } finally {
      server.stop();
    }
  });

  test('disabled plugin cannot be called', async () => {
    const created = await call('POST', '/api/plugins', {
      name: 'offplug',
      endpointUrl: 'http://localhost:9/x',
      inputSchema: echoInputSchema,
      enabled: false,
    });
    expect(created.status).toBe(201);
    expect(created.json.enabled).toBe(0);
    const res = await call('POST', `/api/plugins/${created.json.id}/call`, { input: { msg: 'x' } });
    expect(res.status).toBe(400);
    expect(res.json.error).toContain('disabled');
  });
});

describe('plugin SSRF guard', () => {
  test('private endpoint rejected when STITCHGRID_PLUGIN_ALLOW_PRIVATE=0', async () => {
    const prev = process.env.STITCHGRID_PLUGIN_ALLOW_PRIVATE;
    process.env.STITCHGRID_PLUGIN_ALLOW_PRIVATE = '0';
    try {
      const server = startPluginServer(() => new Response('{}', { headers: { 'content-type': 'application/json' } }));
      try {
        const localUrl = `http://127.0.0.1:${server.port}/x`;
        const created = await call('POST', '/api/plugins', { name: 'local', endpointUrl: localUrl, inputSchema: echoInputSchema });
        expect(created.status).toBe(201);
        const res = await call('POST', `/api/plugins/${created.json.id}/call`, { input: { msg: 'x' } });
        expect(res.status).toBe(400);
        expect(res.json.error).toContain('private address');
      } finally {
        server.stop();
      }
    } finally {
      if (prev === undefined) delete process.env.STITCHGRID_PLUGIN_ALLOW_PRIVATE;
      else process.env.STITCHGRID_PLUGIN_ALLOW_PRIVATE = prev;
    }
  });
});
