import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { errorFrom, guardTarget } from './api.ts';
import { createMcpServer, type McpApiClient } from './server.ts';

export type ApiDispatcher = (request: Request) => Promise<Response>;

function createInProcessClient(incomingReq: Request, dispatch: ApiDispatcher): McpApiClient {
  const origin = new URL(incomingReq.url).origin;
  const authHeader = incomingReq.headers.get('authorization');
  const cookieHeader = incomingReq.headers.get('cookie');
  const actorHeader = incomingReq.headers.get('x-actor');
  const clientIdHeader = incomingReq.headers.get('x-client-id');
  const clientNameHeader = incomingReq.headers.get('x-client-name');

  const doFetch = async (path: string, init?: RequestInit): Promise<Response> => {
    const headers = new Headers(init?.headers);
    if (authHeader && !headers.has('authorization')) headers.set('authorization', authHeader);
    if (cookieHeader && !headers.has('cookie')) headers.set('cookie', cookieHeader);
    if (actorHeader && !headers.has('x-actor')) headers.set('x-actor', actorHeader);
    if (clientIdHeader && !headers.has('x-client-id')) headers.set('x-client-id', clientIdHeader);
    if (clientNameHeader && !headers.has('x-client-name')) headers.set('x-client-name', clientNameHeader);
    if (!headers.has('x-requested-with')) headers.set('x-requested-with', 'StitchGrid');
    if (!headers.has('x-source')) headers.set('x-source', 'mcp');
    const url = `${origin}${path.startsWith('/') ? path : `/${path}`}`;
    return await dispatch(new Request(url, { ...init, headers }));
  };

  const fetchVersion = async (target: string): Promise<number | null> => {
    try {
      const res = await doFetch(target, { method: 'GET' });
      if (!res.ok) return null;
      const data = (await res.json()) as { version?: number };
      return typeof data.version === 'number' ? data.version : null;
    } catch {
      return null;
    }
  };

  return {
    async apiJson<T>(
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
      const res = await doFetch(path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!res.ok) throw await errorFrom(res);
      return (await res.json()) as T;
    },

    async apiText(path: string, init?: RequestInit): Promise<string> {
      const res = await doFetch(path, init);
      if (!res.ok) throw await errorFrom(res);
      return await res.text();
    },

    async apiBinary(path: string, init?: RequestInit): Promise<{ bytes: Uint8Array; contentType: string }> {
      const res = await doFetch(path, init);
      if (!res.ok) throw await errorFrom(res);
      return {
        bytes: new Uint8Array(await res.arrayBuffer()),
        contentType: res.headers.get('content-type') ?? 'application/octet-stream',
      };
    },
  };
}

/**
 * Handle an incoming Streamable HTTP MCP request (`POST /mcp`, etc.) using
 * stateless WebStandardStreamableHTTPServerTransport and in-process API dispatch.
 */
export async function handleMcpHttpRequest(
  request: Request,
  dispatch: ApiDispatcher,
  parsedBody?: unknown,
): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method === 'GET') {
    return new Response(
      JSON.stringify({
        name: 'stitchgrid',
        transport: 'streamable-http',
        stateless: true,
        endpoint: '/mcp',
        message: 'Send JSON-RPC 2.0 MCP requests via POST /mcp with Accept: application/json, text/event-stream.',
      }),
      { status: 200, headers: { 'content-type': 'application/json; charset=utf-8' } },
    );
  }

  let normalizedRequest = request;
  if (method === 'POST') {
    const accept = request.headers.get('accept') ?? '';
    if (!accept.includes('application/json') || !accept.includes('text/event-stream')) {
      const headers = new Headers(request.headers);
      headers.set('accept', 'application/json, text/event-stream');
      normalizedRequest = new Request(request.url, {
        method: request.method,
        headers,
        body: parsedBody !== undefined ? undefined : request.body,
      });
    }
  }

  const client = createInProcessClient(request, dispatch);
  const server = createMcpServer(client);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    return await transport.handleRequest(
      normalizedRequest,
      parsedBody !== undefined ? { parsedBody } : undefined,
    );
  } finally {
    await transport.close().catch(() => {});
    await server.close().catch(() => {});
  }
}
