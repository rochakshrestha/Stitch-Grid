import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq, lt } from 'drizzle-orm';
import { apiKeys, sessions, users, type ApiKeyRow, type UserRow } from './db/schema.ts';
import type { AppDb } from './db/client.ts';

export const SESSION_COOKIE = 'stitchgrid_session';
/** Alias kept for the AI Studio auth module that used a prefixed cookie name. */
export const SESSION_COOKIE_NAME = SESSION_COOKIE;
export const DEFAULT_SESSION_TTL_DAYS = 30;

export interface PublicUser {
  id: string;
  email: string;
  name: string | null;
  createdAt: string;
}

export type AuthUser = PublicUser;

export interface AuthContext {
  user: PublicUser;
  via: 'session' | 'api_key';
  sessionId?: string;
  apiKeyId?: string;
}

export class AuthError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
  }
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function newToken(prefix = ''): string {
  return `${prefix}${randomBytes(32).toString('base64url')}`;
}

function toPublicUser(row: UserRow): PublicUser {
  return { id: row.id, email: row.email, name: row.name ?? null, createdAt: row.createdAt };
}

function normalizeEmail(value: unknown): string {
  const email = String(value ?? '').trim().toLowerCase();
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AuthError('A valid email address is required.');
  }
  return email;
}

function validatePassword(value: unknown): string {
  const password = typeof value === 'string' ? value : '';
  if (password.length < 8) throw new AuthError('Password must be at least 8 characters.');
  if (password.length > 256) throw new AuthError('Password is too long (max 256 characters).');
  return password;
}

export interface SessionCookieOptions {
  secure?: boolean;
  maxAgeSeconds?: number;
}

export type CookieOptions = SessionCookieOptions;

export const LOCAL_USER_ID = 'usr_local';

/** Local single-user studio identity used when login is disabled. */
export function getOrCreateLocalUser(db: AppDb): PublicUser {
  const existing = db.select().from(users).where(eq(users.id, LOCAL_USER_ID)).get();
  if (existing) return toPublicUser(existing);
  const now = new Date().toISOString();
  const row: UserRow = {
    id: LOCAL_USER_ID,
    email: 'local@stitchgrid.local',
    name: 'Local Studio',
    passwordHash: '!disabled!',
    createdAt: now,
    updatedAt: now,
  };
  db.insert(users).values(row).onConflictDoNothing().run();
  const reloaded = db.select().from(users).where(eq(users.id, LOCAL_USER_ID)).get();
  return toPublicUser(reloaded ?? row);
}

export function sessionCookie(token: string, opts: SessionCookieOptions = {}): string {
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (opts.maxAgeSeconds !== undefined) parts.push(`Max-Age=${Math.max(0, Math.floor(opts.maxAgeSeconds))}`);
  if (opts.secure) parts.push('Secure');
  return parts.join('; ');
}

export function clearSessionCookie(opts: SessionCookieOptions = {}): string {
  return sessionCookie('', { ...opts, maxAgeSeconds: 0 });
}

export function readSessionToken(request: Request): string | null {
  const header = request.headers.get('cookie');
  if (!header) return null;
  for (const pair of header.split(';')) {
    const index = pair.indexOf('=');
    if (index === -1) continue;
    const name = pair.slice(0, index).trim();
    if (name !== SESSION_COOKIE) continue;
    const value = pair.slice(index + 1).trim();
    try {
      return decodeURIComponent(value) || null;
    } catch {
      return null;
    }
  }
  return null;
}

function readBearerToken(request: Request): string | null {
  const header = request.headers.get('authorization');
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() || null;
}

export interface CreateSessionOptions {
  ttlDays?: number;
}

export function createSession(db: AppDb, userId: string, opts: CreateSessionOptions = {}): { token: string; expiresAt: string } {
  const now = new Date();
  const ttlDays = opts.ttlDays ?? DEFAULT_SESSION_TTL_DAYS;
  const expires = new Date(now.getTime() + ttlDays * 24 * 60 * 60 * 1000);
  const token = newToken();
  db.delete(sessions).where(lt(sessions.expiresAt, now.toISOString())).run();
  db.insert(sessions)
    .values({ id: hashToken(token), userId, createdAt: now.toISOString(), expiresAt: expires.toISOString() })
    .run();
  return { token, expiresAt: expires.toISOString() };
}

export function deleteSessionByToken(db: AppDb, token: string): void {
  db.delete(sessions).where(eq(sessions.id, hashToken(token))).run();
}

export interface RegisterInput {
  email?: unknown;
  password?: unknown;
  name?: unknown;
}

export async function registerUser(db: AppDb, input: RegisterInput): Promise<PublicUser> {
  const email = normalizeEmail(input.email);
  const password = validatePassword(input.password);
  const nameRaw = input.name === undefined || input.name === null ? '' : String(input.name).trim().slice(0, 80);
  const existing = db.select({ id: users.id }).from(users).where(eq(users.email, email)).get();
  if (existing) throw new AuthError('An account with this email already exists.', 409);
  const passwordHash = await Bun.password.hash(password);
  const now = new Date().toISOString();
  const row: UserRow = {
    id: `usr_${randomBytes(12).toString('hex')}`,
    email,
    name: nameRaw || null,
    passwordHash,
    createdAt: now,
    updatedAt: now,
  };
  try {
    db.insert(users).values(row).run();
  } catch {
    throw new AuthError('An account with this email already exists.', 409);
  }
  return toPublicUser(row);
}

export async function loginUser(db: AppDb, input: RegisterInput): Promise<PublicUser> {
  const email = normalizeEmail(input.email);
  const password = typeof input.password === 'string' ? input.password : '';
  const row = db.select().from(users).where(eq(users.email, email)).get();
  if (!row) throw new AuthError('Invalid email or password.', 401);
  let ok = false;
  try {
    ok = await Bun.password.verify(password, row.passwordHash);
  } catch {
    ok = false;
  }
  if (!ok) throw new AuthError('Invalid email or password.', 401);
  return toPublicUser(row);
}

export function findUserById(db: AppDb, id: string): PublicUser | null {
  const row = db.select().from(users).where(eq(users.id, id)).get();
  return row ? toPublicUser(row) : null;
}

/** Resolve a request's credentials from an API bearer key or the session cookie. */
export function resolveRequestAuth(db: AppDb, request: Request): AuthContext | null {
  const bearer = readBearerToken(request);
  if (bearer) {
    const keyHash = hashToken(bearer);
    const keyRow = db.select().from(apiKeys).where(eq(apiKeys.keyHash, keyHash)).get();
    if (!keyRow) return null;
    const userRow = db.select().from(users).where(eq(users.id, keyRow.userId)).get();
    if (!userRow) return null;
    db.update(apiKeys).set({ lastUsedAt: new Date().toISOString() }).where(eq(apiKeys.id, keyRow.id)).run();
    return { user: toPublicUser(userRow), via: 'api_key', apiKeyId: keyRow.id };
  }

  const token = readSessionToken(request);
  if (!token) return null;
  const sessionId = hashToken(token);
  const session = db.select().from(sessions).where(eq(sessions.id, sessionId)).get();
  if (!session) return null;
  if (session.expiresAt <= new Date().toISOString()) {
    db.delete(sessions).where(eq(sessions.id, sessionId)).run();
    return null;
  }
  const userRow = db.select().from(users).where(eq(users.id, session.userId)).get();
  if (!userRow) return null;
  return { user: toPublicUser(userRow), via: 'session', sessionId };
}

export interface ApiKeySummary {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

function toApiKeySummary(row: ApiKeyRow): ApiKeySummary {
  return {
    id: row.id,
    name: row.name,
    prefix: row.keyPrefix,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt ?? null,
  };
}

export function createApiKey(
  db: AppDb,
  userId: string,
  nameInput?: unknown,
): { key: string; apiKey: ApiKeySummary } {
  const name = String(nameInput ?? '').trim().slice(0, 80) || 'API key';
  const key = newToken('sg_');
  const row: ApiKeyRow = {
    id: `key_${randomBytes(10).toString('hex')}`,
    userId,
    name,
    keyHash: hashToken(key),
    keyPrefix: key.slice(0, 11),
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
  };
  db.insert(apiKeys).values(row).run();
  return { key, apiKey: toApiKeySummary(row) };
}

export function listApiKeys(db: AppDb, userId: string): ApiKeySummary[] {
  return db
    .select()
    .from(apiKeys)
    .where(eq(apiKeys.userId, userId))
    .orderBy(desc(apiKeys.createdAt))
    .all()
    .map(toApiKeySummary);
}

export function revokeApiKey(db: AppDb, userId: string, id: string): { ok: true; id: string } {
  const row = db
    .select()
    .from(apiKeys)
    .where(and(eq(apiKeys.id, id), eq(apiKeys.userId, userId)))
    .get();
  if (!row) throw new AuthError(`API key "${id}" was not found.`, 404);
  db.delete(apiKeys).where(and(eq(apiKeys.id, id), eq(apiKeys.userId, userId))).run();
  return { ok: true, id };
}

/** Small in-memory fixed-window rate limiter for single-process auth endpoints. */
export class RateLimiter {
  private buckets = new Map<string, number[]>();

  constructor(
    private limits: { loginMax: number; registerMax: number; windowMs: number } = {
      loginMax: 10,
      registerMax: 20,
      windowMs: 15 * 60 * 1000,
    },
  ) {}

  check(scope: 'login' | 'register', key: string): boolean {
    const now = Date.now();
    const max = scope === 'login' ? this.limits.loginMax : this.limits.registerMax;
    const bucketKey = `${scope}:${key}`;
    const cutoff = now - this.limits.windowMs;
    const hits = (this.buckets.get(bucketKey) ?? []).filter((t) => t > cutoff);
    if (hits.length >= max) {
      this.buckets.set(bucketKey, hits);
      return false;
    }
    hits.push(now);
    this.buckets.set(bucketKey, hits);
    return true;
  }
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || request.headers.get('x-real-ip') || 'local';
}
