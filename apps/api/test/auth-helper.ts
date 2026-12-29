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
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password, name }),
    }),
  );
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Failed to register test user (${res.status}): ${body}`);
  }
  const setCookie = res.headers.get('set-cookie');
  if (!setCookie) {
    throw new Error('Registration response did not include a set-cookie header.');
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
