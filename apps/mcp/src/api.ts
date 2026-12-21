export const API_URL = (process.env.STITCHGRID_API_URL ?? 'http://localhost:3001').replace(/\/+$/, '');
export const API_KEY = process.env.STITCHGRID_API_KEY?.trim() || '';

function withAuthHeaders(init: RequestInit | undefined): RequestInit | undefined {
  if (!API_KEY) return init;
  const headers = new Headers(init?.headers);
  if (!headers.has('authorization')) headers.set('authorization', `Bearer ${API_KEY}`);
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
    const data = (await res.json()) as { error?: string };
    if (data?.error) message = data.error;
  } catch {
    /* ignore */
  }
  return new Error(`StitchGrid API error: ${message}`);
}

export async function apiJson<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await request(path, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()) as T;
}

export async function apiText(path: string): Promise<string> {
  const res = await request(path);
  if (!res.ok) throw await errorFrom(res);
  return await res.text();
}

export async function apiBinary(path: string): Promise<{ bytes: Uint8Array; contentType: string }> {
  const res = await request(path);
  if (!res.ok) throw await errorFrom(res);
  return {
    bytes: new Uint8Array(await res.arrayBuffer()),
    contentType: res.headers.get('content-type') ?? 'application/octet-stream',
  };
}
