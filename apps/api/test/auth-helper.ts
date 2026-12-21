import type { Api } from '../src/app.ts';

export async function registerTestUser(api: Api, email = `test-${crypto.randomUUID()}@example.com`): Promise<{ cookie: string; email: string }> {
  const res = await api.app.handle(
    new Request('http://localhost/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password: 'test-password-123', name: 'Test User' }),
    }),
  );
  if (res.status !== 201) throw new Error(`Test registration failed: ${res.status} ${await res.text()}`);
  const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
  if (!cookie) throw new Error('Test registration did not set a session cookie');
  return { cookie, email };
}

export async function cookieForNewUser(api: Api): Promise<string> {
  return (await registerTestUser(api)).cookie;
}

export async function apiKeyForNewUser(api: Api, email?: string): Promise<string> {
  const { cookie } = await registerTestUser(api, email);
  const res = await api.app.handle(
    new Request('http://localhost/api/auth/api-keys', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ name: 'Test key' }),
    }),
  );
  if (res.status !== 201) throw new Error(`Test API key creation failed: ${res.status} ${await res.text()}`);
  const data = (await res.json()) as { key: string };
  return data.key;
}
