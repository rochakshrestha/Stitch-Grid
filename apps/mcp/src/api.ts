export const API_URL = (process.env.STITCHGRID_API_URL ?? 'http://localhost:3001').replace(/\/+$/, '');
export const API_KEY = process.env.STITCHGRID_API_KEY?.trim() || '';

function withAuthHeaders(init: RequestInit | undefined): RequestInit {
  const headers = new Headers(init?.headers);
  if (API_KEY && !headers.has('authorization')) headers.set('authorization', `Bearer ${API_KEY}`);
  if (!headers.has('x-source')) headers.set('x-source', 'mcp');
  return { ...init, headers };
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  try {
    return await fetch(`${API_URL}${path}`, withAuthHeaders(init));
  } catch (err) {
    throw new Error(
      `Could not reach the StitchGrid API at ${API_URL}. Start it with "bun run dev:api" (or "bun run start") and try again. (${err instanceof Error ? err.message : String(err)})`,
    );
  }
}

async function errorFrom(res: Response): Promise<Error> {
  let message = `${res.status} ${res.statusText}`;
  try {
    const data = (await res.json()) as {
      error?: string;
      code?: string;
      expectedVersion?: number;
      currentVersion?: number;
      diff?: { summary?: string };
      hint?: string;
    };
    if (data?.error) message = data.error;
    if (res.status === 409 && data?.diff?.summary) {
      message += ` (diff: ${data.diff.summary})`;
    }
    if (data?.hint) message += ` Hint: ${data.hint}`;
  } catch {
    /* ignore */
  }
  return new Error(`StitchGrid API error: ${message}`);
}

export async function apiJson<T>(
  method: string,
  path: string,
  body?: unknown,
  extraHeaders?: Record<string, string>,
): Promise<T> {
  const headers: Record<string, string> = { ...(extraHeaders ?? {}) };
  if (body !== undefined && !headers['content-type']) headers['content-type'] = 'application/json';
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
