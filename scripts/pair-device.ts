/**
 * Pair this machine with a StitchGrid server using a device-code flow and store
 * auto-rotating credentials for the MCP server (apps/mcp) and scripts.
 *
 *   STITCHGRID_API_URL=https://stitch1.example.com bun run pair --name "Claude Code on laptop"
 *   bun run pair --scopes read,write --chart h5dhn-vzvhf
 *
 * You approve the printed code in the web app (Account settings → Connected clients
 * or the ?pair= link), then this script saves ~/.config/stitchgrid/credentials.json
 * (mode 600). The MCP server automatically refreshes the short-lived access token.
 */
import { saveCredentials, credentialsFilePath, type DeviceCredentials } from '../apps/mcp/src/api.ts';

function sanitizeTerminal(value: unknown): string {
  return String(value ?? '')
    .replace(/\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07]*(?:\x07|\x1b\\)|[@-Z\\-_])/g, '')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .slice(0, 500);
}

function parseArgs(argv: string[]) {
  const out: { name?: string; scopes?: string[]; charts: string[]; noWait?: boolean } = { charts: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--name') out.name = argv[++i];
    else if (a === '--scopes') out.scopes = (argv[++i] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--chart') out.charts.push(argv[++i] ?? '');
    else if (a === '--no-wait') out.noWait = true;
    else if (a === '--help' || a === '-h') {
      console.log('Usage: bun run pair [--name "My laptop"] [--scopes read,write] [--chart <chartId>]... [--no-wait]');
      process.exit(0);
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const apiUrl = (process.env.STITCHGRID_API_URL?.trim() || 'http://localhost:3001').replace(/\/+$/, '');

async function postJson(path: string, body: unknown) {
  const res = await fetch(`${apiUrl}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, any>;
  return { res, data };
}

const started = await postJson('/api/auth/device/code', {
  clientName: args.name?.trim() || 'StitchGrid CLI',
  clientVersion: '1.0.0',
  ...(args.scopes && args.scopes.length > 0 ? { scopes: args.scopes } : {}),
  ...(args.charts.length > 0 ? { chartIds: args.charts } : {}),
});
if (!started.res.ok) {
  console.error('Could not start pairing:', sanitizeTerminal(started.data.error || started.res.statusText));
  process.exit(1);
}
const { device_code, user_code, verification_uri_complete, expires_in, interval } = started.data as {
  device_code: string;
  user_code: string;
  verification_uri_complete: string;
  expires_in: number;
  interval: number;
};

console.log('');
console.log('  Open this URL in your browser and approve the pairing request:');
console.log(`  ${sanitizeTerminal(verification_uri_complete)}`);
console.log('');
console.log(`  Or enter code: ${sanitizeTerminal(user_code)}`);
console.log('');
if (args.noWait) {
  console.log('Requested without waiting (--no-wait). Approve in the web UI, then exchange the device code manually.');
  process.exit(0);
}

const deadline = Date.now() + (expires_in ?? 600) * 1000;
let tokens: DeviceCredentials | null = null;
while (Date.now() < deadline) {
  await new Promise((r) => setTimeout(r, Math.max(2, interval ?? 5) * 1000));
  const poll = await postJson('/api/auth/device/token', { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code });
  if (poll.res.ok && poll.data.access_token) {
    tokens = {
      apiUrl,
      accessToken: poll.data.access_token,
      refreshToken: poll.data.refresh_token,
      expiresAt: new Date(Date.now() + (poll.data.expires_in ?? 3600) * 1000).toISOString(),
      clientId: poll.data.client_id,
      scopes: poll.data.scopes,
      chartIds: poll.data.chart_ids ?? null,
    };
    break;
  }
  const err = String(poll.data.error ?? '');
  if (err === 'authorization_pending') continue;
  if (err === 'access_denied') {
    console.error('Pairing was denied in the web app.');
    process.exit(1);
  }
  if (err === 'expired_token' || err === 'invalid_grant') {
    console.error('Pairing code expired or invalid. Run the command again.');
    process.exit(1);
  }
  console.error('Pairing failed:', sanitizeTerminal(poll.data.error_description || poll.data.error || poll.res.status));
  process.exit(1);
}
if (!tokens) {
  console.error('Timed out waiting for approval.');
  process.exit(1);
}
saveCredentials(tokens);
console.log(`Paired successfully. Credentials saved to ${credentialsFilePath()} (auto-refreshing short-lived token).`);
console.log(`Use in MCP config: "STITCHGRID_API_URL": "${apiUrl}" (no STITCHGRID_API_KEY needed — credentials file is read automatically).`);
