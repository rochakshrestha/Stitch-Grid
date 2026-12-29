import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { and, desc, eq, isNotNull, isNull, lte, or } from 'drizzle-orm';
import type { AppDb } from './db/client.ts';
import { apiKeys, passwordResets, sessions, users } from './db/schema.ts';

export const DEFAULT_SESSION_TTL_DAYS = 30;
export const SESSION_COOKIE_NAME = 'sg_session';

export class AuthError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
  }
}

export interface AuthUser {
  id: string;
  email: string;
  name: string | null;
  createdAt: string;
}

export const LOCAL_USER_ID = 'usr_local';

export function getOrCreateLocalUser(db: AppDb): AuthUser {
  const existing = db.select().from(users).where(eq(users.id, LOCAL_USER_ID)).get();
  if (existing) return publicUser(existing);
  const now = new Date().toISOString();
  const row = {
    id: LOCAL_USER_ID,
    email: 'local@stitchgrid.local',
    name: 'Local Studio',
    passwordHash: '!disabled!',
    createdAt: now,
    updatedAt: now,
  };
  db.insert(users).values(row).onConflictDoNothing().run();
  const reloaded = db.select().from(users).where(eq(users.id, LOCAL_USER_ID)).get();
  return publicUser(reloaded ?? row);
}

export interface AuthContext {
  user: AuthUser;
  via: 'session' | 'api-key';
  apiKeyId?: string;
  apiKeyName?: string;
}

export interface CookieOptions {
  secure: boolean;
  maxAgeSeconds: number;
}

export class RateLimiter {
  private hits = new Map<string, number[]>();
  private loginMax: number;
  private registerMax: number;
  private windowMs: number;

  constructor(opts: { loginMax: number; registerMax: number; windowMs: number }) {
    this.loginMax = opts.loginMax;
    this.registerMax = opts.registerMax;
    this.windowMs = opts.windowMs;
  }

  check(bucket: 'login' | 'register' | 'password', key: string): boolean {
    const max = bucket === 'login' ? this.loginMax : bucket === 'password' ? this.loginMax : this.registerMax;
    const now = Date.now();
    const cutoff = now - this.windowMs;
    const k = `${bucket}:${key}`;
    const list = (this.hits.get(k) ?? []).filter((t) => t > cutoff);
    if (list.length >= max) {
      this.hits.set(k, list);
      return false;
    }
    list.push(now);
    this.hits.set(k, list);
    return true;
  }
}

export function clientIp(request: Request): string {
  const fwd = request.headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0]!.trim();
  return request.headers.get('x-real-ip') ?? 'local';
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function randomId(prefix: string): string {
  return `${prefix}_${randomBytes(9).toString('base64url')}`;
}

function safeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

function normalizeEmail(raw: string): string {
  const email = String(raw ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AuthError('Please enter a valid email address.', 400);
  }
  return email;
}

function publicUser(row: { id: string; email: string; name: string | null; createdAt: string }): AuthUser {
  return { id: row.id, email: row.email, name: row.name, createdAt: row.createdAt };
}

export async function registerUser(
  db: AppDb,
  input: { email: string; password: string; name?: string },
): Promise<AuthUser> {
  const email = normalizeEmail(input.email);
  const password = String(input.password ?? '');
  if (password.length < 8) {
    throw new AuthError('Password must be at least 8 characters long.', 400);
  }
  const existing = db.select().from(users).where(eq(users.email, email)).get();
  if (existing) {
    throw new AuthError('An account with that email already exists.', 409);
  }
  const passwordHash = await Bun.password.hash(password, { algorithm: 'bcrypt', cost: 10 });
  const now = new Date().toISOString();
  const row = {
    id: randomId('usr'),
    email,
    name: input.name?.trim().slice(0, 80) || null,
    passwordHash,
    createdAt: now,
    updatedAt: now,
  };
  db.insert(users).values(row).run();
  return publicUser(row);
}

/**
 * Optionally ensures a single bootstrap user exists from environment variables.
 * Never overwrites an existing account's password and silently skips invalid/placeholder values.
 */
export async function ensureSeedUser(
  db: AppDb,
  env: NodeJS.ProcessEnv = process.env,
): Promise<'created' | 'exists' | 'skipped'> {
  const rawEmail = (env.STITCHGRID_SEED_EMAIL ?? '').trim();
  const password = env.STITCHGRID_SEED_PASSWORD ?? '';
  const rawName = (env.STITCHGRID_SEED_NAME ?? '').trim();
  if (!rawEmail || !password) return 'skipped';
  if (rawEmail === 'STITCHGRID_SEED_EMAIL' || password === 'STITCHGRID_SEED_PASSWORD') return 'skipped';
  if (password.length < 8) {
    console.warn('[stitchgrid-api] STITCHGRID_SEED_PASSWORD must be at least 8 characters; skipping seed user.');
    return 'skipped';
  }
  let email: string;
  try {
    email = normalizeEmail(rawEmail);
  } catch {
    console.warn('[stitchgrid-api] STITCHGRID_SEED_EMAIL is not a valid email address; skipping seed user.');
    return 'skipped';
  }
  const existing = db.select({ id: users.id }).from(users).where(eq(users.email, email)).get();
  if (existing) return 'exists';
  const name = rawName && rawName !== 'STITCHGRID_SEED_NAME' ? rawName.slice(0, 80) : undefined;
  try {
    await registerUser(db, { email, password, name });
    return 'created';
  } catch (err) {
    if (err instanceof AuthError && err.status === 409) return 'exists';
    throw err;
  }
}

export async function loginUser(db: AppDb, input: { email: string; password: string }): Promise<AuthUser> {
  const email = normalizeEmail(input.email);
  const password = String(input.password ?? '');
  const row = db.select().from(users).where(eq(users.email, email)).get();
  if (!row) throw new AuthError('Invalid email or password.', 401);
  const ok = await Bun.password.verify(password, row.passwordHash);
  if (!ok) throw new AuthError('Invalid email or password.', 401);
  return publicUser(row);
}

export function updateUserProfile(db: AppDb, userId: string, input: { name?: string | null }): AuthUser {
  const existing = db.select().from(users).where(eq(users.id, userId)).get();
  if (!existing) throw new AuthError('Account not found.', 404);
  const name = input.name === undefined ? existing.name : input.name?.trim().slice(0, 80) || null;
  const now = new Date().toISOString();
  db.update(users).set({ name, updatedAt: now }).where(eq(users.id, userId)).run();
  return publicUser({ ...existing, name });
}

export async function changePassword(
  db: AppDb,
  userId: string,
  input: { currentPassword: string; newPassword: string },
): Promise<AuthUser> {
  const row = db.select().from(users).where(eq(users.id, userId)).get();
  if (!row) throw new AuthError('Account not found.', 404);
  const currentPassword = String(input.currentPassword ?? '');
  const newPassword = String(input.newPassword ?? '');
  if (newPassword.length < 8) {
    throw new AuthError('New password must be at least 8 characters long.', 400);
  }
  const ok = await Bun.password.verify(currentPassword, row.passwordHash);
  if (!ok) throw new AuthError('Current password is incorrect.', 401);
  const passwordHash = await Bun.password.hash(newPassword, { algorithm: 'bcrypt', cost: 10 });
  const now = new Date().toISOString();
  db.transaction((tx) => {
    tx.update(users).set({ passwordHash, updatedAt: now }).where(eq(users.id, userId)).run();
    tx.delete(sessions).where(eq(sessions.userId, userId)).run();
    tx.delete(passwordResets).where(eq(passwordResets.userId, userId)).run();
  });
  return publicUser(row);
}

export async function resetUserPasswordDirect(db: AppDb, emailInput: string, newPassword: string): Promise<AuthUser> {
  const email = normalizeEmail(emailInput);
  if (newPassword.length < 8) {
    throw new AuthError('Password must be at least 8 characters long.', 400);
  }
  const row = db.select().from(users).where(eq(users.email, email)).get();
  if (!row) throw new AuthError(`No account found for ${email}.`, 404);
  const passwordHash = await Bun.password.hash(newPassword, { algorithm: 'bcrypt', cost: 10 });
  const now = new Date().toISOString();
  db.transaction((tx) => {
    tx.update(users).set({ passwordHash, updatedAt: now }).where(eq(users.id, row.id)).run();
    tx.delete(sessions).where(eq(sessions.userId, row.id)).run();
    tx.delete(passwordResets).where(eq(passwordResets.userId, row.id)).run();
  });
  return publicUser(row);
}

export const RESET_TOKEN_TTL_MINUTES = 60;

export function createPasswordReset(
  db: AppDb,
  emailInput: string,
): { token: string; expiresAt: string; user: AuthUser } | null {
  const email = String(emailInput ?? '').trim().toLowerCase();
  if (!email) return null;
  const row = db.select().from(users).where(eq(users.email, email)).get();
  if (!row || row.id === LOCAL_USER_ID) return null;
  const token = randomBytes(32).toString('base64url');
  const id = sha256(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + RESET_TOKEN_TTL_MINUTES * 60 * 1000).toISOString();
  db.transaction((tx) => {
    tx.delete(passwordResets).where(eq(passwordResets.userId, row.id)).run();
    tx.insert(passwordResets)
      .values({ id, userId: row.id, createdAt: now.toISOString(), expiresAt, usedAt: null })
      .run();
  });
  return { token, expiresAt, user: publicUser(row) };
}

export async function consumePasswordReset(db: AppDb, rawToken: string, newPassword: string): Promise<AuthUser> {
  const token = String(rawToken ?? '').trim();
  if (!token) throw new AuthError('Invalid or expired reset link.', 400);
  if (String(newPassword ?? '').length < 8) {
    throw new AuthError('Password must be at least 8 characters long.', 400);
  }
  const id = sha256(token);
  const nowIso = new Date().toISOString();
  const resetRow = db
    .select()
    .from(passwordResets)
    .where(and(eq(passwordResets.id, id), isNull(passwordResets.usedAt)))
    .get();
  if (!resetRow || Date.parse(resetRow.expiresAt) <= Date.now()) {
    if (resetRow) db.delete(passwordResets).where(eq(passwordResets.id, id)).run();
    throw new AuthError('Invalid or expired reset link.', 400);
  }
  const userRow = db.select().from(users).where(eq(users.id, resetRow.userId)).get();
  if (!userRow) throw new AuthError('Invalid or expired reset link.', 400);
  const passwordHash = await Bun.password.hash(String(newPassword), { algorithm: 'bcrypt', cost: 10 });
  db.transaction((tx) => {
    tx.update(users).set({ passwordHash, updatedAt: nowIso }).where(eq(users.id, userRow.id)).run();
    tx.update(passwordResets).set({ usedAt: nowIso }).where(eq(passwordResets.id, id)).run();
    tx.delete(sessions).where(eq(sessions.userId, userRow.id)).run();
  });
  return publicUser(userRow);
}

export function pruneExpiredAuthRows(db: AppDb) {
  const nowIso = new Date().toISOString();
  db.delete(sessions).where(lte(sessions.expiresAt, nowIso)).run();
  db.delete(passwordResets)
    .where(or(lte(passwordResets.expiresAt, nowIso), isNotNull(passwordResets.usedAt)))
    .run();
}

export function createSession(db: AppDb, userId: string, opts: { ttlDays?: number } = {}) {
  const token = randomBytes(32).toString('base64url');
  const id = sha256(token);
  const now = new Date();
  const ttlDays = Math.max(1, opts.ttlDays ?? DEFAULT_SESSION_TTL_DAYS);
  const expiresAt = new Date(now.getTime() + ttlDays * 24 * 60 * 60 * 1000).toISOString();
  db.insert(sessions).values({ id, userId, createdAt: now.toISOString(), expiresAt }).run();
  return { token, expiresAt };
}

export function deleteSessionByToken(db: AppDb, token: string) {
  const id = sha256(token);
  db.delete(sessions).where(eq(sessions.id, id)).run();
}

export function readSessionToken(request: Request): string | null {
  const cookie = request.headers.get('cookie');
  if (!cookie) return null;
  for (const part of cookie.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === SESSION_COOKIE_NAME) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

export function sessionCookie(token: string, opts: CookieOptions): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    opts.secure ? 'SameSite=None' : 'SameSite=Lax',
    `Max-Age=${Math.max(0, Math.floor(opts.maxAgeSeconds))}`,
  ];
  if (opts.secure) {
    parts.push('Secure', 'Partitioned');
  }
  return parts.join('; ');
}

export function clearSessionCookie(opts: { secure: boolean }): string {
  return sessionCookie('', { secure: opts.secure, maxAgeSeconds: 0 });
}

function requestHost(request: Request): string {
  const first = (value: string | null) => value?.split(',')[0]?.trim().toLowerCase();
  const forwarded = first(request.headers.get('x-forwarded-host'));
  if (forwarded) return forwarded;
  const host = first(request.headers.get('host'));
  if (host) return host;
  try {
    return new URL(request.url).host.toLowerCase();
  } catch {
    return '';
  }
}

function headerHost(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.host.toLowerCase();
  } catch {
    return null;
  }
}

function isLoopbackHost(host: string): boolean {
  return /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(host);
}

/** Strict CORS origin allowlist: only reflect Origin when it matches this server's host. */
export function isAllowedCorsOrigin(request: Request): boolean {
  const originHost = headerHost(request.headers.get('origin'));
  if (!originHost) return false;
  const host = requestHost(request);
  if (!host) return false;
  return originHost === host;
}

/** Same-origin check for cookie-authenticated mutations to prevent cross-site request forgery. */
export function verifySameOrigin(request: Request): boolean {
  const sourceHost = headerHost(request.headers.get('origin')) ?? headerHost(request.headers.get('referer'));
  if (!sourceHost) return true;
  const host = requestHost(request);
  if (!host) return false;
  if (sourceHost === host) return true;
  // Allow Vite dev proxy (changeOrigin rewrites Host to 127.0.0.1:3001) only outside production.
  if (process.env.NODE_ENV !== 'production' && isLoopbackHost(host) && request.headers.get('x-requested-with') === 'StitchGrid') {
    return true;
  }
  return false;
}

export function resolveRequestAuth(db: AppDb, request: Request): AuthContext | null {
  const authHeader = request.headers.get('authorization');
  if (authHeader && /^bearer\s+/i.test(authHeader)) {
    const rawKey = authHeader.replace(/^bearer\s+/i, '').trim();
    if (rawKey) {
      const hash = sha256(rawKey);
      const keyRow = db.select().from(apiKeys).where(eq(apiKeys.keyHash, hash)).get();
      if (keyRow && safeEqualHex(keyRow.keyHash, hash)) {
        const userRow = db.select().from(users).where(eq(users.id, keyRow.userId)).get();
        if (userRow) {
          db.update(apiKeys).set({ lastUsedAt: new Date().toISOString() }).where(eq(apiKeys.id, keyRow.id)).run();
          return { user: publicUser(userRow), via: 'api-key', apiKeyId: keyRow.id, apiKeyName: keyRow.name };
        }
      }
    }
    return null;
  }

  const token = readSessionToken(request);
  if (!token) return null;
  const sessionId = sha256(token);
  const sess = db.select().from(sessions).where(eq(sessions.id, sessionId)).get();
  if (!sess) return null;
  if (Date.parse(sess.expiresAt) <= Date.now()) {
    db.delete(sessions).where(eq(sessions.id, sessionId)).run();
    return null;
  }
  const userRow = db.select().from(users).where(eq(users.id, sess.userId)).get();
  if (!userRow) return null;
  return { user: publicUser(userRow), via: 'session' };
}

export function listApiKeys(db: AppDb, userId: string) {
  return db
    .select()
    .from(apiKeys)
    .where(eq(apiKeys.userId, userId))
    .orderBy(desc(apiKeys.createdAt))
    .all()
    .map((k) => ({
      id: k.id,
      name: k.name,
      prefix: k.keyPrefix,
      createdAt: k.createdAt,
      lastUsedAt: k.lastUsedAt,
    }));
}

export function createApiKey(db: AppDb, userId: string, name?: string) {
  const secret = `sg_${randomBytes(24).toString('base64url')}`;
  const prefix = secret.slice(0, 10);
  const keyHash = sha256(secret);
  const now = new Date().toISOString();
  const row = {
    id: randomId('key'),
    userId,
    name: name?.trim().slice(0, 80) || 'API key',
    keyHash,
    keyPrefix: prefix,
    createdAt: now,
    lastUsedAt: null,
  };
  db.insert(apiKeys).values(row).run();
  return {
    key: secret,
    apiKey: { id: row.id, name: row.name, prefix: row.keyPrefix, createdAt: row.createdAt, lastUsedAt: null },
  };
}

export function revokeApiKey(db: AppDb, userId: string, id: string): { ok: true; id: string } {
  const existing = db.select().from(apiKeys).where(and(eq(apiKeys.id, id), eq(apiKeys.userId, userId))).get();
  if (!existing) throw new AuthError(`API key "${id}" not found.`, 404);
  db.delete(apiKeys).where(eq(apiKeys.id, id)).run();
  return { ok: true, id };
}
