import { randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import { promises as dnsPromises } from 'node:dns';
import Ajv from 'ajv';
import { and, eq } from 'drizzle-orm';
import { plugins as pluginsTable, type JsonSchema, type PluginHeader, type PluginRow } from './db/schema.ts';
import type { AppDb } from './db/client.ts';
import * as charts from './charts.ts';
import type { ChartRecord, PaletteColor } from '@stitchgrid/core';

/**
 * Error for plugin domain/validation failures. `status` is used by the API's
 * handleError to pick the HTTP status.
 */
export class PluginError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'PluginError';
    this.status = status;
  }
}

export interface PluginRecord {
  id: string;
  ownerId: string;
  name: string;
  description: string | null;
  endpointUrl: string;
  method: string;
  headers: PluginHeader[] | null;
  inputSchema: JsonSchema | null;
  /** 0 or 1 (SQLite has no boolean). */
  enabled: number;
  timeoutMs: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreatePluginInput {
  name: string;
  description?: string | null;
  endpointUrl: string;
  method?: string;
  headers?: PluginHeader[] | null;
  inputSchema?: JsonSchema | null;
  enabled?: boolean | number | null;
  timeoutMs?: number;
}

export interface PatchPluginInput {
  name?: string;
  description?: string | null;
  endpointUrl?: string;
  method?: string;
  headers?: PluginHeader[] | null;
  inputSchema?: JsonSchema | null;
  enabled?: boolean | number | null;
  timeoutMs?: number;
}

export interface CallPluginInput {
  input?: unknown;
  chartId?: string;
  selection?: unknown;
}

/** Read-only chart context attached to a plugin call (plugins cannot mutate it). */
export interface PluginChartContext {
  id: string;
  title: string;
  craft: string;
  width: number;
  height: number;
  palette: PaletteColor[];
  cells: number[][];
}

export interface PluginCallContext {
  chart?: PluginChartContext;
  selection?: unknown;
}

export interface PluginResponseResult {
  content?: string | Array<Record<string, unknown>>;
  data?: unknown;
}

const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const MAX_NAME_LENGTH = 64;
const MAX_DESCRIPTION_LENGTH = 500;
const MAX_HEADERS = 20;
const MAX_HEADER_NAME_LENGTH = 100;
const MAX_HEADER_VALUE_LENGTH = 1000;
const MIN_TIMEOUT_MS = 1000;
const MAX_TIMEOUT_MS = 30000;
const MAX_RESPONSE_BYTES = 1024 * 1024; // 1 MB

const ajv = new Ajv({ allErrors: true, strict: false });
const validatorCache = new Map<string, ReturnType<typeof ajv.compile>>();

function parseName(value: unknown, what: string): string {
  if (typeof value !== 'string' || !NAME_PATTERN.test(value) || value.length > MAX_NAME_LENGTH) {
    throw new PluginError(`${what} must be a lowercase slug like "weather-widget" (lowercase letters, digits, hyphens; max ${MAX_NAME_LENGTH} chars).`);
  }
  return value;
}

function parseDescription(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw new PluginError('description must be a string or null.');
  if (value.length > MAX_DESCRIPTION_LENGTH) throw new PluginError(`description must be at most ${MAX_DESCRIPTION_LENGTH} characters.`);
  return value;
}

function parseEndpointUrl(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0) throw new PluginError('endpointUrl must be a non-empty string.');
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new PluginError('endpointUrl must be a valid URL.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new PluginError('endpointUrl must use http or https.');
  return value;
}

function parseMethod(value: unknown): string {
  if (value === undefined || value === null) return 'POST';
  if (typeof value !== 'string' || !METHODS.includes(value)) throw new PluginError(`method must be one of: ${METHODS.join(', ')}.`);
  return value;
}

function parseHeaders(value: unknown): PluginHeader[] | null {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value)) throw new PluginError('headers must be an array of { name, value }.');
  if (value.length > MAX_HEADERS) throw new PluginError(`headers supports at most ${MAX_HEADERS} entries.`);
  return value.map((h) => {
    if (h === null || typeof h !== 'object' || Array.isArray(h)) throw new PluginError('Each header must be an object { name, value }.');
    const name = (h as Record<string, unknown>).name;
    const val = (h as Record<string, unknown>).value;
    if (typeof name !== 'string' || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) || name.length > MAX_HEADER_NAME_LENGTH) {
      throw new PluginError(`header.name must be a valid HTTP token (max ${MAX_HEADER_NAME_LENGTH} chars).`);
    }
    if (typeof val !== 'string' || val.length > MAX_HEADER_VALUE_LENGTH) {
      throw new PluginError('header.value must be a string.');
    }
    return { name, value: val };
  });
}

function parseInputSchema(value: unknown): JsonSchema {
  if (value === null || value === undefined) throw new PluginError('inputSchema is required and must be a JSON Schema object.');
  if (typeof value !== 'object' || Array.isArray(value)) throw new PluginError('inputSchema must be a JSON Schema object.');
  try {
    ajv.compile(value as JsonSchema);
  } catch (err) {
    throw new PluginError(`inputSchema is not a valid JSON Schema: ${(err as Error).message}`);
  }
  // Body-parsed JSON can produce null-prototype objects; normalize to a plain object.
  return structuredClone(value) as JsonSchema;
}

function parseEnabled(value: unknown): number {
  if (value === undefined || value === null) return 1;
  if (value === true) return 1;
  if (value === false) return 0;
  if (typeof value === 'number' && (value === 0 || value === 1)) return value;
  throw new PluginError('enabled must be true/false or 0/1.');
}

function parseTimeoutMs(value: unknown): number {
  if (value === undefined || value === null) return 10000;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < MIN_TIMEOUT_MS || value > MAX_TIMEOUT_MS) {
    throw new PluginError(`timeoutMs must be an integer between ${MIN_TIMEOUT_MS} and ${MAX_TIMEOUT_MS}.`);
  }
  return value;
}

function getValidator(schema: JsonSchema): ReturnType<typeof ajv.compile> {
  const key = JSON.stringify(schema);
  let validate = validatorCache.get(key);
  if (!validate) {
    validate = ajv.compile(schema);
    validatorCache.set(key, validate);
  }
  return validate;
}

function toRecord(row: PluginRow): PluginRecord {
  return {
    id: row.id,
    ownerId: row.ownerId,
    name: row.name,
    description: row.description ?? null,
    endpointUrl: row.endpointUrl,
    method: row.method,
    headers: row.headers ?? null,
    inputSchema: row.inputSchema ?? null,
    enabled: row.enabled,
    timeoutMs: row.timeoutMs,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function getRow(db: AppDb, id: string, ownerId?: string): PluginRow | undefined {
  const where = ownerId === undefined ? eq(pluginsTable.id, id) : and(eq(pluginsTable.id, id), eq(pluginsTable.ownerId, ownerId));
  return db.select().from(pluginsTable).where(where).get();
}

function requireRow(db: AppDb, id: string, ownerId?: string): PluginRow {
  const row = getRow(db, id, ownerId);
  if (!row) throw new PluginError(`Plugin "${id}" not found. Use list_plugins / GET /api/plugins to see existing plugin ids.`, 404);
  return row;
}

function requireNameAvailable(db: AppDb, ownerId: string, name: string): void {
  const existing = db.select().from(pluginsTable).where(and(eq(pluginsTable.ownerId, ownerId), eq(pluginsTable.name, name))).get();
  if (existing) throw new PluginError(`Plugin name "${name}" already exists for this user.`, 409);
}

export function listPlugins(db: AppDb, ownerId: string): PluginRecord[] {
  return db.select().from(pluginsTable).where(eq(pluginsTable.ownerId, ownerId)).all().map(toRecord);
}

export function getPlugin(db: AppDb, id: string, ownerId: string): PluginRecord {
  return toRecord(requireRow(db, id, ownerId));
}

export function createPlugin(db: AppDb, input: CreatePluginInput, ownerId: string): PluginRecord {
  const name = parseName(input.name, 'name');
  requireNameAvailable(db, ownerId, name);
  const description = parseDescription(input.description);
  const endpointUrl = parseEndpointUrl(input.endpointUrl);
  const method = parseMethod(input.method);
  const headers = parseHeaders(input.headers);
  const inputSchema = parseInputSchema(input.inputSchema);
  const enabled = parseEnabled(input.enabled);
  const timeoutMs = parseTimeoutMs(input.timeoutMs);
  const now = new Date().toISOString();
  const row: PluginRow = {
    id: `plugin_${randomBytes(10).toString('hex')}`,
    ownerId,
    name,
    description,
    endpointUrl,
    method,
    headers,
    inputSchema,
    enabled,
    timeoutMs,
    createdAt: now,
    updatedAt: now,
  };
  db.insert(pluginsTable).values(row).run();
  return toRecord(row);
}

export function patchPlugin(db: AppDb, id: string, ownerId: string, patch: PatchPluginInput): PluginRecord {
  const row = requireRow(db, id, ownerId);
  const updates: Partial<PluginRow> = {};
  if (patch.name !== undefined) {
    const name = parseName(patch.name, 'name');
    requireNameAvailable(db, ownerId, name);
    updates.name = name;
  }
  if (patch.description !== undefined) updates.description = parseDescription(patch.description);
  if (patch.endpointUrl !== undefined) updates.endpointUrl = parseEndpointUrl(patch.endpointUrl);
  if (patch.method !== undefined) updates.method = parseMethod(patch.method);
  if (patch.headers !== undefined) updates.headers = parseHeaders(patch.headers);
  if (patch.inputSchema !== undefined) updates.inputSchema = parseInputSchema(patch.inputSchema);
  if (patch.enabled !== undefined) updates.enabled = parseEnabled(patch.enabled);
  if (patch.timeoutMs !== undefined) updates.timeoutMs = parseTimeoutMs(patch.timeoutMs);
  if (Object.keys(updates).length === 0) return toRecord(row);
  const now = new Date().toISOString();
  db.update(pluginsTable)
    .set({ ...updates, updatedAt: now })
    .where(eq(pluginsTable.id, id))
    .run();
  return toRecord({ ...row, ...updates, updatedAt: now });
}

export function deletePlugin(db: AppDb, id: string, ownerId: string): { ok: true; id: string } {
  requireRow(db, id, ownerId);
  db.delete(pluginsTable).where(eq(pluginsTable.id, id)).run();
  return { ok: true, id };
}

function buildChartContext(chart: ChartRecord): PluginChartContext {
  return {
    id: chart.id,
    title: chart.title,
    craft: chart.craft,
    width: chart.width,
    height: chart.height,
    palette: chart.palette,
    cells: chart.cells,
  };
}

function allowPrivateAddresses(): boolean {
  const raw = process.env.STITCHGRID_PLUGIN_ALLOW_PRIVATE;
  if (raw === undefined) return true;
  return !['0', 'false', 'off', ''].includes(raw.trim().toLowerCase());
}

function isPrivateIp(ip: string): boolean {
  if (isIP(ip) === 4) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    return false;
  }
  if (isIP(ip) === 6) {
    if (ip === '::1') return true;
    if (ip.startsWith('fc') || ip.startsWith('fe80:')) return true;
    return false;
  }
  return false;
}

async function assertSafeEndpoint(url: URL): Promise<void> {
  if (allowPrivateAddresses()) return;
  const hostname = url.hostname;
  if (isIP(hostname) !== 0) {
    if (isPrivateIp(hostname)) throw new PluginError(`Plugin endpoint host "${hostname}" is a private address.`);
    return;
  }
  let ips: string[];
  try {
    ips = await dnsPromises.resolve(hostname);
  } catch {
    throw new PluginError(`Could not resolve plugin endpoint host "${hostname}".`);
  }
  for (const ip of ips) {
    if (isPrivateIp(ip)) throw new PluginError(`Plugin endpoint host "${hostname}" resolves to a private address.`);
  }
}

async function readPluginResponse(res: Response): Promise<PluginResponseResult> {
  const contentType = res.headers.get('content-type') ?? '';
  const lengthHeader = res.headers.get('content-length');
  if (lengthHeader !== null && Number(lengthHeader) > MAX_RESPONSE_BYTES) {
    throw new PluginError('Plugin response exceeds 1 MB.');
  }
  const buf = await res.arrayBuffer();
  if (buf.byteLength > MAX_RESPONSE_BYTES) throw new PluginError('Plugin response exceeds 1 MB.');
  if (contentType.includes('application/json')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(new TextDecoder().decode(buf));
    } catch {
      throw new PluginError('Plugin response is not valid JSON.');
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new PluginError('Plugin JSON response must be an object.');
    }
    // Plugins cannot mutate charts: ignore any "ops" in the response.
    const result: Record<string, unknown> = { ...(parsed as Record<string, unknown>) };
    delete result.ops;
    return result as PluginResponseResult;
  }
  const text = new TextDecoder().decode(buf);
  if (contentType.startsWith('text/')) return { content: text };
  if (contentType.startsWith('image/')) {
    const bytes = new Uint8Array(buf);
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    const data = btoa(binary);
    return { content: [{ type: 'image', data, mimeType: contentType.split(';')[0].trim() }] };
  }
  throw new PluginError(`Unsupported plugin response content-type: ${contentType || '(none)'}.`);
}

async function proxyPlugin(plugin: PluginRecord, payload: { input: unknown; context: PluginCallContext }): Promise<PluginResponseResult> {
  const url = new URL(plugin.endpointUrl);
  await assertSafeEndpoint(url);
  const headers: Record<string, string> = {};
  for (const h of plugin.headers ?? []) headers[h.name] = h.value;
  const hasBody = plugin.method === 'POST' || plugin.method === 'PUT' || plugin.method === 'PATCH';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), plugin.timeoutMs);
  try {
    const res = await fetch(url, {
      method: plugin.method,
      headers,
      body: hasBody ? JSON.stringify({ tool: plugin.name, input: payload.input, context: payload.context }) : undefined,
      signal: controller.signal,
    });
    if (!res.ok) throw new PluginError(`Plugin "${plugin.name}" endpoint responded with HTTP ${res.status} ${res.statusText}.`, 502);
    return await readPluginResponse(res);
  } catch (err) {
    if (err instanceof PluginError) throw err;
    if (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
      throw new PluginError(`Plugin "${plugin.name}" request timed out after ${plugin.timeoutMs}ms.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function callPlugin(db: AppDb, id: string, ownerId: string, input: CallPluginInput): Promise<unknown> {
  const row = requireRow(db, id, ownerId);
  const plugin = toRecord(row);
  if (plugin.enabled !== 1) throw new PluginError(`Plugin "${plugin.name}" is disabled.`);
  // Validate input against the plugin's JSON Schema (if any).
  let inputValue = input.input;
  if (inputValue === undefined) inputValue = {};
  if (plugin.inputSchema) {
    const validate = getValidator(plugin.inputSchema);
    if (!validate(inputValue as Record<string, unknown>)) {
      const details = validate.errors ? ajv.errorsText(validate.errors) : 'input does not match the schema';
      throw new PluginError(`Input does not match the plugin input schema: ${details}`);
    }
  }
  // Build the read-only context: optional chart (by chartId) and optional selection.
  const context: PluginCallContext = {};
  if (input.chartId !== undefined) {
    if (typeof input.chartId !== 'string' || input.chartId.length === 0) throw new PluginError('chartId must be a non-empty string.');
    const chart = charts.getChart(db, input.chartId, ownerId);
    context.chart = buildChartContext(chart);
  }
  if (input.selection !== undefined && input.selection !== null) {
    context.selection = input.selection;
  }
  return proxyPlugin(plugin, { input: inputValue, context });
}
