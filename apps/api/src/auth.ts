import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { and, desc, eq, inArray, isNotNull, isNull, lte, or } from 'drizzle-orm';
import type { AppDb } from './db/client.ts';
import { apiKeyActivities, apiKeys, connectedClients, deviceCodes, deviceRefreshTokens, passwordResets, sessions, users } from './db/schema.ts';

export const API_SCOPES = ['read', 'write', 'delete', 'ai', 'plugins'] as const;
export type ApiScope = (typeof API_SCOPES)[number];
export const DEFAULT_API_KEY_SCOPES: ApiScope[] = ['read', 'write'];
export const LEGACY_API_KEY_SCOPES: ApiScope[] = [...API_SCOPES];
export const MAX_API_KEYS_PER_USER = 20;
export const DEFAULT_API_KEY_EXPIRY_DAYS = 90;
export const API_KEY_ACTIVITY_LIMIT = 50;
export const API_KEY_ACTIVITY_RETENTION_DAYS = 30;
export const DEVICE_CODE_TTL_SECONDS = 600;
export const DEVICE_POLL_INTERVAL_SECONDS = 5;
export const DEVICE_ACCESS_TTL_SECONDS = 3600;
export const DEVICE_REFRESH_TTL_DAYS = 30;

export const DEFAULT_SESSION_TTL_DAYS = 30;
export const SESSION_COOKIE_NAME = 'sg_session';
export const MAX_CHART_IDS = 100;
export const MAX_SCOPE_VALUES = 32;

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
  /** Allowed scopes for API-key auth. Session auth is always unrestricted. */
  scopes?: ApiScope[];
  /** Connected device/client id for paired OAuth-style tokens. */
  clientId?: string;
  /** Optional allowlist of chart ids this key/client may access. */
  chartIds?: string[];
  /** Session id for revalidating long-lived streams. */
  sessionId?: string;
  /** Hash of the presented API key for detecting key rotation on long-lived streams. */
  apiKeyHash?: string;
  /** Internal request bookkeeping for API-key activity logging. */
  activityRecorded?: boolean;
  activityId?: number;
}

export function hasApiScope(ctx: AuthContext | null | undefined, scope: ApiScope): boolean {
  if (!ctx) return false;
  if (ctx.via === 'session') return true;
  return (ctx.scopes ?? LEGACY_API_KEY_SCOPES).includes(scope);
}

export function requireSessionAuth(ctx: AuthContext | null | undefined, action = 'perform this action'): AuthContext {
  if (!ctx) throw new AuthError('Authentication required. Log in to continue.', 401);
  if (ctx.via !== 'session') {
    throw new AuthError(`API keys cannot ${action}. Sign in to the web app and use your account settings instead.`, 403);
  }
  return ctx;
}

export interface CookieOptions {
  secure: boolean;
  maxAgeSeconds: number;
}

export class ApiKeyRateLimiter {
  private hits = new Map<string, number[]>();
  private max: number;
  private windowMs: number;

  constructor(opts?: { max?: number; windowMs?: number }) {
    this.max = Math.max(1, opts?.max ?? 240);
    this.windowMs = Math.max(1000, opts?.windowMs ?? 60_000);
  }

  check(key: string): { ok: boolean; retryAfterSec: number } {
    const now = Date.now();
    const cutoff = now - this.windowMs;
    const list = (this.hits.get(key) ?? []).filter((t) => t > cutoff);
    if (list.length >= this.max) {
      this.hits.set(key, list);
      const retryAfterSec = Math.max(1, Math.ceil((list[0]! + this.windowMs - now) / 1000));
      return { ok: false, retryAfterSec };
    }
    list.push(now);
    this.hits.set(key, list);
    this.prune(cutoff);
    return { ok: true, retryAfterSec: 0 };
  }

  private prune(cutoff: number) {
    if (this.hits.size <= 5000) return;
    for (const [k, v] of this.hits) {
      if (!v.some((t) => t > cutoff)) this.hits.delete(k);
    }
    // Hard cap: drop oldest-inserted buckets if attackers create many unique keys.
    while (this.hits.size > 10000) {
      const first = this.hits.keys().next().value;
      if (first === undefined) break;
      this.hits.delete(first);
    }
  }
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
    this.prune(cutoff);
    return true;
  }

  private prune(cutoff: number) {
    if (this.hits.size <= 5000) return;
    for (const [k, v] of this.hits) {
      if (!v.some((t) => t > cutoff)) this.hits.delete(k);
    }
    while (this.hits.size > 10000) {
      const first = this.hits.keys().next().value;
      if (first === undefined) break;
      this.hits.delete(first);
    }
  }
}

export function clientIp(request: Request): string {
  // Forwarding headers are attacker-controlled unless a trusted reverse proxy overwrites them.
  const trustProxy = /^(1|true|yes|on)$/i.test(process.env.STITCHGRID_TRUST_PROXY ?? '');
  if (trustProxy) {
    const fwd = request.headers.get('x-forwarded-for');
    if (fwd) return fwd.split(',')[0]!.trim();
    const real = request.headers.get('x-real-ip');
    if (real) return real.trim();
  }
  return 'direct';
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
 * Register an account without revealing whether the email was already registered.
 * Always performs the password hash so existing/new account latency is comparable.
 */
export async function registerUserOrIgnore(
  db: AppDb,
  input: { email: string; password: string; name?: string },
): Promise<{ created: boolean }> {
  const email = normalizeEmail(input.email);
  const password = String(input.password ?? '');
  if (password.length < 8) {
    throw new AuthError('Password must be at least 8 characters long.', 400);
  }
  const existing = db.select({ id: users.id }).from(users).where(eq(users.email, email)).get();
  const passwordHash = await Bun.password.hash(password, { algorithm: 'bcrypt', cost: 10 });
  if (existing) return { created: false };
  const now = new Date().toISOString();
  const row = {
    id: randomId('usr'),
    email,
    name: input.name?.trim().slice(0, 80) || null,
    passwordHash,
    createdAt: now,
    updatedAt: now,
  };
  let created = false;
  db.transaction((tx) => {
    const again = tx.select({ id: users.id }).from(users).where(eq(users.email, email)).get();
    if (again) return;
    tx.insert(users).values(row).run();
    created = true;
  });
  return { created };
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

/**
 * Verify credentials and insert the session atomically only if the verified
 * password hash is still current (prevents sessions minted across a password rotation).
 */
export async function loginWithSession(
  db: AppDb,
  input: { email: string; password: string },
  opts: { ttlDays?: number } = {},
): Promise<{ user: AuthUser; token: string; expiresAt: string }> {
  const email = normalizeEmail(input.email);
  const password = String(input.password ?? '');
  const row = db.select().from(users).where(eq(users.email, email)).get();
  if (!row) throw new AuthError('Invalid email or password.', 401);
  const ok = await Bun.password.verify(password, row.passwordHash);
  if (!ok) throw new AuthError('Invalid email or password.', 401);
  const token = randomBytes(32).toString('base64url');
  const id = sha256(token);
  const now = new Date();
  const ttlDays = Math.max(1, opts.ttlDays ?? DEFAULT_SESSION_TTL_DAYS);
  const expiresAt = new Date(now.getTime() + ttlDays * 24 * 60 * 60 * 1000).toISOString();
  db.transaction((tx) => {
    const current = tx.select().from(users).where(eq(users.id, row.id)).get();
    if (!current || current.passwordHash !== row.passwordHash) {
      throw new AuthError('Invalid email or password.', 401);
    }
    tx.insert(sessions).values({ id, userId: row.id, createdAt: now.toISOString(), expiresAt }).run();
  });
  return { user: publicUser(row), token, expiresAt };
}

export function updateUserProfile(db: AppDb, userId: string, input: { name?: string | null }): AuthUser {
  const existing = db.select().from(users).where(eq(users.id, userId)).get();
  if (!existing) throw new AuthError('Account not found.', 404);
  const name = input.name === undefined ? existing.name : input.name?.trim().slice(0, 80) || null;
  const now = new Date().toISOString();
  db.update(users).set({ name, updatedAt: now }).where(eq(users.id, userId)).run();
  return publicUser({ ...existing, name });
}

async function changePasswordCore(
  db: AppDb,
  userId: string,
  input: { currentPassword: string; newPassword: string },
  createSessionAfter: boolean,
): Promise<{ user: AuthUser; token?: string; expiresAt?: string }> {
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
  const token = randomBytes(32).toString('base64url');
  const sessionId = sha256(token);
  const expiresAt = new Date(Date.now() + Math.max(1, DEFAULT_SESSION_TTL_DAYS) * 24 * 60 * 60 * 1000).toISOString();
  db.transaction((tx) => {
    const current = tx.select().from(users).where(eq(users.id, userId)).get();
    if (!current || current.passwordHash !== row.passwordHash) {
      throw new AuthError('Password was changed by another request. Please try again.', 409);
    }
    tx.update(users).set({ passwordHash, updatedAt: now }).where(eq(users.id, userId)).run();
    tx.delete(sessions).where(eq(sessions.userId, userId)).run();
    tx.delete(passwordResets).where(eq(passwordResets.userId, userId)).run();
    tx.delete(apiKeys).where(eq(apiKeys.userId, userId)).run();
    tx.delete(connectedClients).where(eq(connectedClients.userId, userId)).run();
    tx.delete(deviceCodes).where(and(eq(deviceCodes.userId, userId), isNull(deviceCodes.consumedAt))).run();
    if (createSessionAfter) {
      tx.insert(sessions).values({ id: sessionId, userId, createdAt: now, expiresAt }).run();
    }
  });
  return { user: publicUser(row), token: createSessionAfter ? token : undefined, expiresAt: createSessionAfter ? expiresAt : undefined };
}

export async function changePassword(
  db: AppDb,
  userId: string,
  input: { currentPassword: string; newPassword: string },
): Promise<AuthUser> {
  const result = await changePasswordCore(db, userId, input, false);
  return result.user;
}

/** Change the password, revoke old sessions/keys/clients/device codes, and create a fresh session in one transaction. */
export async function changePasswordWithSession(
  db: AppDb,
  userId: string,
  input: { currentPassword: string; newPassword: string },
  opts: { ttlDays?: number } = {},
): Promise<{ user: AuthUser; token: string; expiresAt: string }> {
  const result = await changePasswordCore(db, userId, input, true);
  // Re-issue with the configured TTL when it differs from the default used above.
  const ttlDays = opts.ttlDays;
  if (ttlDays !== undefined && result.token) {
    // The session was already inserted with the default TTL; update it atomically.
    const expiresAt = new Date(Date.now() + Math.max(1, ttlDays) * 24 * 60 * 60 * 1000).toISOString();
    db.update(sessions).set({ expiresAt }).where(eq(sessions.id, sha256(result.token))).run();
    return { user: result.user, token: result.token, expiresAt };
  }
  return { user: result.user, token: result.token!, expiresAt: result.expiresAt! };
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
    const current = tx.select().from(users).where(eq(users.id, row.id)).get();
    if (!current || current.passwordHash !== row.passwordHash) {
      throw new AuthError('Password was changed by another request. Please try again.', 409);
    }
    tx.update(users).set({ passwordHash, updatedAt: now }).where(eq(users.id, row.id)).run();
    tx.delete(sessions).where(eq(sessions.userId, row.id)).run();
    tx.delete(passwordResets).where(eq(passwordResets.userId, row.id)).run();
    tx.delete(apiKeys).where(eq(apiKeys.userId, row.id)).run();
    tx.delete(connectedClients).where(eq(connectedClients.userId, row.id)).run();
    tx.delete(deviceCodes).where(and(eq(deviceCodes.userId, row.id), isNull(deviceCodes.consumedAt))).run();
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
  const initial = db
    .select()
    .from(passwordResets)
    .where(and(eq(passwordResets.id, id), isNull(passwordResets.usedAt)))
    .get();
  if (!initial || Date.parse(initial.expiresAt) <= Date.now()) {
    if (initial) db.delete(passwordResets).where(eq(passwordResets.id, id)).run();
    throw new AuthError('Invalid or expired reset link.', 400);
  }
  const passwordHash = await Bun.password.hash(String(newPassword), { algorithm: 'bcrypt', cost: 10 });
  let userRow: typeof users.$inferSelect | undefined;
  db.transaction((tx) => {
    // Re-check inside the synchronous transaction: a concurrent change-password may have
    // consumed/deleted the reset token while bcrypt was hashing.
    const resetRow = tx
      .select()
      .from(passwordResets)
      .where(and(eq(passwordResets.id, id), isNull(passwordResets.usedAt)))
      .get();
    if (!resetRow || Date.parse(resetRow.expiresAt) <= Date.now()) {
      throw new AuthError('Invalid or expired reset link.', 400);
    }
    const current = tx.select().from(users).where(eq(users.id, resetRow.userId)).get();
    if (!current) throw new AuthError('Invalid or expired reset link.', 400);
    userRow = current;
    tx.update(users).set({ passwordHash, updatedAt: nowIso }).where(eq(users.id, current.id)).run();
    tx.update(passwordResets).set({ usedAt: nowIso }).where(and(eq(passwordResets.id, id), isNull(passwordResets.usedAt))).run();
    tx.delete(sessions).where(eq(sessions.userId, current.id)).run();
    tx.delete(passwordResets).where(eq(passwordResets.userId, current.id)).run();
    tx.delete(apiKeys).where(eq(apiKeys.userId, current.id)).run();
    tx.delete(connectedClients).where(eq(connectedClients.userId, current.id)).run();
    tx.delete(deviceCodes).where(and(eq(deviceCodes.userId, current.id), isNull(deviceCodes.consumedAt))).run();
  });
  return publicUser(userRow!);
}

export function pruneExpiredAuthRows(db: AppDb) {
  const nowIso = new Date().toISOString();
  db.delete(sessions).where(lte(sessions.expiresAt, nowIso)).run();
  db.delete(passwordResets)
    .where(or(lte(passwordResets.expiresAt, nowIso), isNotNull(passwordResets.usedAt)))
    .run();
  const cutoff = new Date(Date.now() - API_KEY_ACTIVITY_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  db.delete(apiKeyActivities).where(lte(apiKeyActivities.createdAt, cutoff)).run();
  db.delete(deviceCodes).where(or(lte(deviceCodes.expiresAt, nowIso), isNotNull(deviceCodes.consumedAt))).run();
  db.delete(deviceRefreshTokens).where(lte(deviceRefreshTokens.expiresAt, nowIso)).run();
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
  const originHeader = request.headers.get('origin');
  const refererHeader = request.headers.get('referer');
  if (originHeader !== null && originHeader.trim().toLowerCase() === 'null') return false;
  const sourceHost = headerHost(originHeader) ?? headerHost(refererHeader);
  const host = requestHost(request);
  if (!host) return false;
  if (!sourceHost) {
    // Missing/opaque headers are only acceptable when the app's explicit custom header is present,
    // which cross-site forms/iframes cannot set without a CORS preflight.
    if (originHeader !== null || refererHeader !== null) return false;
    return request.headers.get('x-requested-with') === 'StitchGrid';
  }
  if (sourceHost === host) return true;
  // Allow Vite dev proxy (changeOrigin rewrites Host to 127.0.0.1:3001) only outside production.
  if (process.env.NODE_ENV !== 'production' && isLoopbackHost(host) && request.headers.get('x-requested-with') === 'StitchGrid') {
    return true;
  }
  return false;
}

function normalizeScopesInput(input: unknown): ApiScope[] {
  if (input === undefined) return [...DEFAULT_API_KEY_SCOPES];
  if (!Array.isArray(input)) throw new AuthError('scopes must be an array of scope names.', 400);
  if (input.length > MAX_SCOPE_VALUES) {
    throw new AuthError(`At most ${MAX_SCOPE_VALUES} scope values are allowed.`, 400);
  }
  const out: ApiScope[] = [];
  const seen = new Set<string>();
  for (const raw of input) {
    const value = String(raw ?? '').trim().toLowerCase();
    if (!(API_SCOPES as readonly string[]).includes(value)) {
      throw new AuthError(`Unknown API key scope "${raw}". Allowed scopes: ${API_SCOPES.join(', ')}.`, 400);
    }
    if (!seen.has(value)) {
      seen.add(value);
      out.push(value as ApiScope);
    }
  }
  if (out.length === 0) {
    throw new AuthError(`At least one scope is required (${API_SCOPES.join(', ')}).`, 400);
  }
  return out;
}

function storedScopes(value: unknown): ApiScope[] {
  if (!Array.isArray(value)) return [...LEGACY_API_KEY_SCOPES];
  const list = value.filter((v): v is ApiScope => (API_SCOPES as readonly string[]).includes(String(v)));
  return list.length > 0 ? list : [...LEGACY_API_KEY_SCOPES];
}

function resolveExpiry(expiresInDays: number | null | undefined, fallbackDays = DEFAULT_API_KEY_EXPIRY_DAYS): string | null {
  if (expiresInDays === null) return null;
  const days = expiresInDays === undefined ? fallbackDays : expiresInDays;
  if (!Number.isFinite(days) || !Number.isInteger(days) || days < 0 || days > 3650) {
    throw new AuthError('expiresInDays must be an integer between 0 and 3650 (0 or null = never expires).', 400);
  }
  if (days === 0) return null;
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

function normalizeChartIdsInput(input: unknown): string[] | null {
  if (input === undefined || input === null) return null;
  if (!Array.isArray(input)) throw new AuthError('chartIds must be an array of chart ids.', 400);
  if (input.length > MAX_CHART_IDS) {
    throw new AuthError(`At most ${MAX_CHART_IDS} chart ids are allowed.`, 400);
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of input) {
    const value = String(raw ?? '').trim();
    if (!value) continue;
    if (value.length > 80) throw new AuthError('Each chart id must be 80 characters or fewer.', 400);
    if (!seen.has(value)) {
      seen.add(value);
      out.push(value);
    }
  }
  return out.length > 0 ? out : null;
}

function storedChartIds(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const list = value.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
  return list.length > 0 ? list : null;
}

function apiKeyMetadata(k: typeof apiKeys.$inferSelect) {
  const scopes = storedScopes(k.scopes);
  const expired = k.expiresAt !== null && Date.parse(k.expiresAt) <= Date.now();
  return {
    id: k.id,
    name: k.name,
    prefix: k.keyPrefix,
    scopes,
    chartIds: storedChartIds(k.chartIds),
    clientId: k.clientId ?? null,
    expiresAt: k.expiresAt ?? null,
    expired,
    createdAt: k.createdAt,
    lastUsedAt: k.lastUsedAt ?? null,
    lastUsedIp: k.lastUsedIp ?? null,
    lastUsedUserAgent: k.lastUsedUserAgent ?? null,
  };
}

function buildClientAccessToken(
  ttlSeconds = DEVICE_ACCESS_TTL_SECONDS,
): { secret: string; prefix: string; hash: string; expiresAt: string; expiresIn: number; createdAt: string } {
  const secret = `sg_${randomBytes(24).toString('base64url')}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlSeconds * 1000).toISOString();
  return {
    secret,
    prefix: secret.slice(0, 11),
    hash: sha256(secret),
    expiresAt,
    expiresIn: ttlSeconds,
    createdAt: now.toISOString(),
  };
}

/** Create a short-lived access key linked to a paired connected client. */
function issueClientAccessToken(
  db: AppDb,
  client: { id: string; userId: string; name: string; scopes: unknown; chartIds: unknown },
  ttlSeconds = DEVICE_ACCESS_TTL_SECONDS,
): { secret: string; expiresAt: string; expiresIn: number } {
  const token = buildClientAccessToken(ttlSeconds);
  db.insert(apiKeys)
    .values({
      id: randomId('key'),
      userId: client.userId,
      name: `${client.name} (paired device)`,
      keyHash: token.hash,
      keyPrefix: token.prefix,
      scopes: storedScopes(client.scopes),
      chartIds: storedChartIds(client.chartIds),
      clientId: client.id,
      expiresAt: token.expiresAt,
      createdAt: token.createdAt,
      lastUsedAt: null,
      lastUsedIp: null,
      lastUsedUserAgent: null,
    })
    .run();
  return { secret: token.secret, expiresAt: token.expiresAt, expiresIn: token.expiresIn };
}

/**
 * Rotate a paired client's access token in place when possible so the key's
 * id (and therefore its api_key_activities audit history) stays stable.
 */
function rotateClientAccessToken(
  db: AppDb,
  client: { id: string; userId: string; name: string; scopes: unknown; chartIds: unknown },
  ttlSeconds = DEVICE_ACCESS_TTL_SECONDS,
): { secret: string; expiresAt: string; expiresIn: number } {
  const token = buildClientAccessToken(ttlSeconds);
  const existing = db
    .select()
    .from(apiKeys)
    .where(eq(apiKeys.clientId, client.id))
    .orderBy(desc(apiKeys.createdAt))
    .get();
  if (!existing) return issueClientAccessToken(db, client, ttlSeconds);
  db.update(apiKeys)
    .set({
      keyHash: token.hash,
      keyPrefix: token.prefix,
      scopes: storedScopes(client.scopes),
      chartIds: storedChartIds(client.chartIds),
      expiresAt: token.expiresAt,
    })
    .where(eq(apiKeys.id, existing.id))
    .run();
  return { secret: token.secret, expiresAt: token.expiresAt, expiresIn: token.expiresIn };
}

function issueRefreshToken(db: AppDb, clientId: string): { token: string; expiresAt: string } {
  const token = `rt_${randomBytes(32).toString('base64url')}`;
  const now = new Date();
  const expiresAt = new Date(now.getTime() + DEVICE_REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  db.insert(deviceRefreshTokens)
    .values({ id: randomId('rt'), clientId, tokenHash: sha256(token), expiresAt, createdAt: now.toISOString() })
    .run();
  return { token, expiresAt };
}

export function resolveRequestAuth(db: AppDb, request: Request): AuthContext | null {
  const authHeader = request.headers.get('authorization');
  if (authHeader && /^bearer\s+/i.test(authHeader)) {
    const rawKey = authHeader.replace(/^bearer\s+/i, '').trim();
    if (rawKey) {
      const hash = sha256(rawKey);
      const keyRow = db.select().from(apiKeys).where(eq(apiKeys.keyHash, hash)).get();
      if (keyRow && safeEqualHex(keyRow.keyHash, hash)) {
        if (keyRow.expiresAt && Date.parse(keyRow.expiresAt) <= Date.now()) {
          return null;
        }
        const userRow = db.select().from(users).where(eq(users.id, keyRow.userId)).get();
        if (userRow) {
          const apiKeyId = keyRow.id;
          let clientId = keyRow.clientId ?? undefined;
          let chartIds = storedChartIds(keyRow.chartIds);
          if (clientId) {
            const client = db.select().from(connectedClients).where(eq(connectedClients.id, clientId)).get();
            if (!client || client.revokedAt) return null;
            chartIds = storedChartIds(client.chartIds) ?? chartIds;
            clientId = client.id;
          }
          return {
            user: publicUser(userRow),
            via: 'api-key',
            apiKeyId,
            apiKeyHash: hash,
            apiKeyName: keyRow.name,
            scopes: storedScopes(keyRow.scopes),
            ...(clientId ? { clientId } : {}),
            ...(chartIds ? { chartIds } : {}),
          };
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
  return { user: publicUser(userRow), via: 'session', sessionId };
}

/** Record API-key last-use metadata and the request activity row (called only after rate limiting passes). */
export function recordApiKeyUsage(db: AppDb, ctx: AuthContext, request: Request) {
  if (ctx.via !== 'api-key' || !ctx.apiKeyId || ctx.activityRecorded) return;
  const now = new Date().toISOString();
  const ip = clientIp(request).slice(0, 120);
  const ua = (request.headers.get('user-agent') ?? '').trim().slice(0, 255) || null;
  const apiKeyId = ctx.apiKeyId;
  const clientId = ctx.clientId;
  let path = '/';
  try {
    path = new URL(request.url).pathname.slice(0, 300);
  } catch {
    /* keep default */
  }
  let activityId: number | undefined;
  db.transaction((tx) => {
    tx.update(apiKeys)
      .set({ lastUsedAt: now, lastUsedIp: ip, lastUsedUserAgent: ua })
      .where(eq(apiKeys.id, apiKeyId))
      .run();
    if (clientId) {
      tx.update(connectedClients)
        .set({ lastSeenAt: now })
        .where(eq(connectedClients.id, clientId))
        .run();
    }
    // Ensure the key still exists and has not been revoked between auth resolution and this write.
    const check = tx.select({ id: apiKeys.id }).from(apiKeys).where(eq(apiKeys.id, apiKeyId)).get();
    if (check) {
      const inserted = tx
        .insert(apiKeyActivities)
        .values({
          apiKeyId,
          userId: ctx.user.id,
          method: request.method.toUpperCase(),
          path,
          status: null,
          ip,
          userAgent: ua,
          createdAt: now,
        })
        .run();
      const lastId = (inserted as unknown as { lastInsertRowid?: number | bigint }).lastInsertRowid;
      if (lastId !== undefined) activityId = Number(lastId);
    }
  });
  ctx.activityRecorded = true;
  ctx.activityId = activityId;
}

export function listApiKeys(db: AppDb, userId: string) {
  return db
    .select()
    .from(apiKeys)
    .where(and(eq(apiKeys.userId, userId), isNull(apiKeys.clientId)))
    .orderBy(desc(apiKeys.createdAt))
    .all()
    .map(apiKeyMetadata);
}

export interface CreateApiKeyInput {
  name?: string;
  scopes?: unknown;
  chartIds?: unknown;
  expiresInDays?: number | null;
}

export function createApiKey(
  db: AppDb,
  userId: string,
  input?: string | CreateApiKeyInput,
): { key: string; apiKey: ReturnType<typeof apiKeyMetadata> } {
  const opts: CreateApiKeyInput = typeof input === 'string' ? { name: input } : (input ?? {});
  const countRow = db
    .select({ id: apiKeys.id })
    .from(apiKeys)
    .where(and(eq(apiKeys.userId, userId), isNull(apiKeys.clientId)))
    .all();
  if (countRow.length >= MAX_API_KEYS_PER_USER) {
    throw new AuthError(`You can have at most ${MAX_API_KEYS_PER_USER} API keys. Revoke an unused key first.`, 400);
  }
  const scopes = normalizeScopesInput(opts.scopes);
  const chartIds = normalizeChartIdsInput(opts.chartIds);
  const expiresAt = resolveExpiry(opts.expiresInDays);
  const secret = `sg_${randomBytes(24).toString('base64url')}`;
  const prefix = secret.slice(0, 11);
  const keyHash = sha256(secret);
  const now = new Date().toISOString();
  const row = {
    id: randomId('key'),
    userId,
    name: opts.name?.trim().slice(0, 80) || 'API key',
    keyHash,
    keyPrefix: prefix,
    scopes,
    chartIds,
    clientId: null,
    expiresAt,
    createdAt: now,
    lastUsedAt: null,
    lastUsedIp: null,
    lastUsedUserAgent: null,
  };
  db.insert(apiKeys).values(row).run();
  const inserted = db.select().from(apiKeys).where(eq(apiKeys.id, row.id)).get()!;
  return {
    key: secret,
    apiKey: apiKeyMetadata(inserted),
  };
}

export function rotateApiKey(
  db: AppDb,
  userId: string,
  id: string,
  expiresInDays?: number | null,
): { key: string; apiKey: ReturnType<typeof apiKeyMetadata> } {
  const existing = db.select().from(apiKeys).where(and(eq(apiKeys.id, id), eq(apiKeys.userId, userId))).get();
  if (!existing) throw new AuthError(`API key "${id}" not found.`, 404);
  const secret = `sg_${randomBytes(24).toString('base64url')}`;
  const prefix = secret.slice(0, 11);
  const keyHash = sha256(secret);
  const expiresAt = expiresInDays === undefined
    ? resolveExpiry(undefined, DEFAULT_API_KEY_EXPIRY_DAYS)
    : resolveExpiry(expiresInDays);
  db.update(apiKeys)
    .set({ keyHash, keyPrefix: prefix, expiresAt, lastUsedAt: null, lastUsedIp: null, lastUsedUserAgent: null })
    .where(eq(apiKeys.id, id))
    .run();
  const updated = db.select().from(apiKeys).where(eq(apiKeys.id, id)).get()!;
  return { key: secret, apiKey: apiKeyMetadata(updated) };
}

export function revokeApiKey(db: AppDb, userId: string, id: string): { ok: true; id: string } {
  const existing = db.select().from(apiKeys).where(and(eq(apiKeys.id, id), eq(apiKeys.userId, userId))).get();
  if (!existing) throw new AuthError(`API key "${id}" not found.`, 404);
  db.delete(apiKeys).where(eq(apiKeys.id, id)).run();
  return { ok: true, id };
}

export function revokeAllApiKeys(db: AppDb, userId: string): { ok: true; revoked: number } {
  const rows = db.select({ id: apiKeys.id }).from(apiKeys).where(and(eq(apiKeys.userId, userId), isNull(apiKeys.clientId))).all();
  if (rows.length > 0) {
    db.delete(apiKeys).where(inArray(apiKeys.id, rows.map((r) => r.id))).run();
  }
  return { ok: true, revoked: rows.length };
}

export function listApiKeyActivities(
  db: AppDb,
  userId: string,
  apiKeyId: string,
  limit = API_KEY_ACTIVITY_LIMIT,
) {
  const key = db.select().from(apiKeys).where(and(eq(apiKeys.id, apiKeyId), eq(apiKeys.userId, userId))).get();
  if (!key) throw new AuthError(`API key "${apiKeyId}" not found.`, 404);
  const take = Math.max(1, Math.min(200, Math.trunc(limit) || API_KEY_ACTIVITY_LIMIT));
  return db
    .select()
    .from(apiKeyActivities)
    .where(eq(apiKeyActivities.apiKeyId, apiKeyId))
    .orderBy(desc(apiKeyActivities.id))
    .limit(take)
    .all()
    .map((a) => ({
      id: a.id,
      method: a.method,
      path: a.path,
      status: a.status ?? null,
      ip: a.ip ?? null,
      userAgent: a.userAgent ?? null,
      createdAt: a.createdAt,
    }));
}

export function recordApiKeyActivityStatus(
  db: AppDb,
  apiKeyId: string,
  method: string,
  path: string,
  status: number | null,
  activityId?: number,
) {
  const targetId =
    activityId ??
    db
      .select({ id: apiKeyActivities.id })
      .from(apiKeyActivities)
      .where(eq(apiKeyActivities.apiKeyId, apiKeyId))
      .orderBy(desc(apiKeyActivities.id))
      .limit(1)
      .get()?.id;
  if (targetId === undefined) return;
  db.update(apiKeyActivities)
    .set({ status, method, path: path.slice(0, 300) })
    .where(eq(apiKeyActivities.id, targetId))
    .run();
}


/* ------------------------------------------------------------------ */
/* Device pairing (OAuth-style device authorization flow)              */
/* ------------------------------------------------------------------ */

export class DeviceTokenError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = 'DeviceTokenError';
    this.code = code;
    this.status = status;
  }
}

const USER_CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ23456789';

function generateUserCode(): string {
  const bytes = randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += USER_CODE_ALPHABET[bytes[i]! % USER_CODE_ALPHABET.length];
    if (i === 3) out += '-';
  }
  return out;
}

function normalizeUserCode(raw: string): string {
  const clean = String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.length !== 8) throw new AuthError('Pairing code must be 8 letters/digits (format XXXX-XXXX).', 400);
  return `${clean.slice(0, 4)}-${clean.slice(4)}`;
}

export function createDeviceAuthorization(
  db: AppDb,
  input: { clientName?: string; clientVersion?: string; scopes?: unknown; chartIds?: unknown } = {},
) {
  const scopes = normalizeScopesInput(input.scopes ?? DEFAULT_API_KEY_SCOPES);
  const chartIds = normalizeChartIdsInput(input.chartIds);
  const deviceCode = randomBytes(32).toString('base64url');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + DEVICE_CODE_TTL_SECONDS * 1000).toISOString();
  let userCode = generateUserCode();
  for (let i = 0; i < 5; i++) {
    const hit = db.select({ id: deviceCodes.id }).from(deviceCodes).where(eq(deviceCodes.userCode, userCode)).get();
    if (!hit) break;
    userCode = generateUserCode();
  }
  const clientName = String(input.clientName ?? '').trim().slice(0, 80) || 'Paired agent';
  const clientVersion = String(input.clientVersion ?? '').trim().slice(0, 40) || null;
  db.insert(deviceCodes)
    .values({
      id: randomId('dc'),
      deviceCodeHash: sha256(deviceCode),
      userCode,
      clientName,
      clientVersion,
      scopes,
      chartIds,
      intervalSeconds: DEVICE_POLL_INTERVAL_SECONDS,
      createdAt: now.toISOString(),
      expiresAt,
      approvedAt: null,
      deniedAt: null,
      consumedAt: null,
      userId: null,
    })
    .run();
  return {
    device_code: deviceCode,
    user_code: userCode,
    expires_in: DEVICE_CODE_TTL_SECONDS,
    interval: DEVICE_POLL_INTERVAL_SECONDS,
    scopes,
    chart_ids: chartIds,
  };
}

export function lookupDeviceAuthorization(db: AppDb, rawUserCode: string) {
  const userCode = normalizeUserCode(rawUserCode);
  const row = db.select().from(deviceCodes).where(eq(deviceCodes.userCode, userCode)).get();
  if (!row) throw new AuthError(`No pairing request found for code ${userCode}.`, 404);
  const now = Date.now();
  const expired = Date.parse(row.expiresAt) <= now;
  const status = row.consumedAt
    ? 'consumed'
    : row.deniedAt
      ? 'denied'
      : row.approvedAt
        ? 'approved'
        : expired
          ? 'expired'
          : 'pending';
  return {
    userCode: row.userCode,
    clientName: row.clientName ?? 'Paired agent',
    clientVersion: row.clientVersion ?? null,
    scopes: storedScopes(row.scopes),
    chartIds: storedChartIds(row.chartIds),
    expiresAt: row.expiresAt,
    status,
  };
}

export function approveDeviceAuthorization(
  db: AppDb,
  userId: string,
  rawUserCode: string,
  overrides?: { scopes?: unknown; chartIds?: unknown },
) {
  const userCode = normalizeUserCode(rawUserCode);
  const row = db.select().from(deviceCodes).where(eq(deviceCodes.userCode, userCode)).get();
  if (!row) throw new AuthError(`No pairing request found for code ${userCode}.`, 404);
  if (row.consumedAt || row.approvedAt || row.deniedAt || Date.parse(row.expiresAt) <= Date.now()) {
    throw new AuthError('This pairing code is no longer pending.', 400);
  }
  const scopes = overrides?.scopes !== undefined ? normalizeScopesInput(overrides.scopes) : storedScopes(row.scopes);
  const chartIds = overrides && 'chartIds' in overrides ? normalizeChartIdsInput(overrides.chartIds) : storedChartIds(row.chartIds);
  const now = new Date().toISOString();
  db.update(deviceCodes)
    .set({ approvedAt: now, userId, scopes, chartIds })
    .where(eq(deviceCodes.id, row.id))
    .run();
  return lookupDeviceAuthorization(db, userCode);
}

export function denyDeviceAuthorization(db: AppDb, rawUserCode: string) {
  const userCode = normalizeUserCode(rawUserCode);
  const row = db.select().from(deviceCodes).where(eq(deviceCodes.userCode, userCode)).get();
  if (!row) throw new AuthError(`No pairing request found for code ${userCode}.`, 404);
  if (row.consumedAt || row.approvedAt) throw new AuthError('This pairing request has already been resolved.', 400);
  if (!row.deniedAt) {
    db.update(deviceCodes).set({ deniedAt: new Date().toISOString() }).where(eq(deviceCodes.id, row.id)).run();
  }
  return { ok: true as const };
}

export function exchangeDeviceAuthorization(db: AppDb, deviceCode: string) {
  const secret = String(deviceCode ?? '').trim();
  const row = secret
    ? db.select().from(deviceCodes).where(eq(deviceCodes.deviceCodeHash, sha256(secret))).get()
    : undefined;
  if (!row) throw new DeviceTokenError('invalid_grant', 'Unknown device code.');
  if (row.consumedAt) throw new DeviceTokenError('invalid_grant', 'Device code has already been used.');
  if (row.deniedAt) throw new DeviceTokenError('access_denied', 'The user denied this pairing request.');
  if (Date.parse(row.expiresAt) <= Date.now()) throw new DeviceTokenError('expired_token', 'The pairing code expired. Start a new pairing request.');
  if (!row.approvedAt || !row.userId) throw new DeviceTokenError('authorization_pending', 'Waiting for the user to approve this pairing request.');

  const now = new Date().toISOString();
  const clientId = randomId('cli');
  const name = row.clientName ?? 'Paired agent';
  const scopes = storedScopes(row.scopes);
  const chartIds = storedChartIds(row.chartIds);
  db.transaction((tx) => {
    tx.insert(connectedClients)
      .values({
        id: clientId,
        userId: row.userId!,
        name,
        clientName: row.clientName ?? null,
        clientVersion: row.clientVersion ?? null,
        scopes,
        chartIds,
        createdAt: now,
        lastSeenAt: null,
        revokedAt: null,
      })
      .run();
    tx.update(deviceCodes).set({ consumedAt: now }).where(eq(deviceCodes.id, row.id)).run();
  });
  const client = db.select().from(connectedClients).where(eq(connectedClients.id, clientId)).get()!;
  const access = issueClientAccessToken(db, client);
  const refresh = issueRefreshToken(db, clientId);
  return {
    access_token: access.secret,
    token_type: 'Bearer' as const,
    expires_in: access.expiresIn,
    refresh_token: refresh.token,
    refresh_expires_at: refresh.expiresAt,
    client_id: client.id,
    scopes,
    chart_ids: chartIds,
  };
}

export function refreshDeviceToken(db: AppDb, refreshToken: string) {
  const token = String(refreshToken ?? '').trim();
  if (!token) throw new DeviceTokenError('invalid_grant', 'Missing refresh_token.');
  const row = db.select().from(deviceRefreshTokens).where(eq(deviceRefreshTokens.tokenHash, sha256(token))).get();
  if (!row) throw new DeviceTokenError('invalid_grant', 'Invalid or already-rotated refresh token.');
  if (row.rotatedAt) {
    // Reuse of an already-rotated token indicates theft/race: revoke the whole client token family.
    const now = new Date().toISOString();
    db.transaction((tx) => {
      tx.update(connectedClients).set({ revokedAt: now }).where(eq(connectedClients.id, row.clientId)).run();
      tx.delete(apiKeys).where(eq(apiKeys.clientId, row.clientId)).run();
      tx.delete(deviceRefreshTokens).where(eq(deviceRefreshTokens.clientId, row.clientId)).run();
    });
    throw new DeviceTokenError('invalid_grant', 'Refresh token was already rotated. Paired client revoked.');
  }
  if (Date.parse(row.expiresAt) <= Date.now()) {
    db.delete(deviceRefreshTokens).where(eq(deviceRefreshTokens.id, row.id)).run();
    throw new DeviceTokenError('invalid_grant', 'Refresh token expired. Pair the device again.');
  }
  const client = db.select().from(connectedClients).where(eq(connectedClients.id, row.clientId)).get();
  if (!client || client.revokedAt) throw new DeviceTokenError('invalid_grant', 'This connected client was disconnected.');
  const now = new Date().toISOString();
  db.transaction((tx) => {
    tx.update(deviceRefreshTokens).set({ rotatedAt: now }).where(eq(deviceRefreshTokens.id, row.id)).run();
  });
  // Rotate the existing client key in place to preserve its activity audit trail.
  const access = rotateClientAccessToken(db, client);
  const refresh = issueRefreshToken(db, client.id);
  return {
    access_token: access.secret,
    token_type: 'Bearer' as const,
    expires_in: access.expiresIn,
    refresh_token: refresh.token,
    refresh_expires_at: refresh.expiresAt,
    client_id: client.id,
    scopes: storedScopes(client.scopes),
    chart_ids: storedChartIds(client.chartIds),
  };
}

export function listConnectedClients(db: AppDb, userId: string) {
  return db
    .select()
    .from(connectedClients)
    .where(and(eq(connectedClients.userId, userId), isNull(connectedClients.revokedAt)))
    .orderBy(desc(connectedClients.createdAt))
    .all()
    .map((c) => {
      const keys = db
        .select()
        .from(apiKeys)
        .where(eq(apiKeys.clientId, c.id))
        .orderBy(desc(apiKeys.createdAt))
        .all();
      const active = keys.find((k) => !k.expiresAt || Date.parse(k.expiresAt) > Date.now());
      return {
        id: c.id,
        name: c.name,
        clientName: c.clientName ?? null,
        clientVersion: c.clientVersion ?? null,
        scopes: storedScopes(c.scopes),
        chartIds: storedChartIds(c.chartIds),
        createdAt: c.createdAt,
        lastSeenAt: c.lastSeenAt ?? null,
        accessPrefix: active?.keyPrefix ?? keys[0]?.keyPrefix ?? null,
        accessExpiresAt: active?.expiresAt ?? null,
        lastUsedIp: keys[0]?.lastUsedIp ?? null,
        lastUsedUserAgent: keys[0]?.lastUsedUserAgent ?? null,
      };
    });
}

export function revokeConnectedClient(db: AppDb, userId: string, clientId: string): { ok: true; id: string } {
  const client = db
    .select()
    .from(connectedClients)
    .where(and(eq(connectedClients.id, clientId), eq(connectedClients.userId, userId)))
    .get();
  if (!client) throw new AuthError(`Connected client "${clientId}" not found.`, 404);
  const now = new Date().toISOString();
  db.transaction((tx) => {
    tx.update(connectedClients).set({ revokedAt: now }).where(eq(connectedClients.id, clientId)).run();
    tx.delete(apiKeys).where(eq(apiKeys.clientId, clientId)).run();
    tx.delete(deviceRefreshTokens).where(eq(deviceRefreshTokens.clientId, clientId)).run();
  });
  return { ok: true, id: clientId };
}

export function revokeAllConnectedClients(db: AppDb, userId: string): { ok: true; revoked: number } {
  const rows = db
    .select({ id: connectedClients.id })
    .from(connectedClients)
    .where(and(eq(connectedClients.userId, userId), isNull(connectedClients.revokedAt)))
    .all();
  for (const row of rows) revokeConnectedClient(db, userId, row.id);
  // Also invalidate approved-but-unconsumed pairing codes so they cannot mint new clients.
  db.delete(deviceCodes).where(and(eq(deviceCodes.userId, userId), isNull(deviceCodes.consumedAt))).run();
  return { ok: true, revoked: rows.length };
}

/** Device access tokens refresh a bit before expiry. */
export function shouldRefreshDeviceToken(expiresAt: string | null | undefined, marginMs = 120_000): boolean {
  if (!expiresAt) return false;
  return Date.parse(expiresAt) - Date.now() <= marginMs;
}
