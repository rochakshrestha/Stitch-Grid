/**
 * Seeds two demo charts through the public REST API (so it doubles as an API smoke test):
 *   - "Little Bluebird"  — pixel art, 20×20
 *   - "Sweet Strawberry" — cross stitch, 16×16 (shows symbols + written instructions)
 *
 *   bun run seed        (API must be running on :3001 or set STITCHGRID_API_URL)
 */
export {};

const API = (process.env.STITCHGRID_API_URL ?? 'http://localhost:3001').replace(/\/+$/, '');
const API_KEY = process.env.STITCHGRID_API_KEY?.trim() || '';
let cookieHeader = '';

async function authenticate() {
  if (API_KEY || cookieHeader) return;
  const email = process.env.STITCHGRID_EMAIL?.trim();
  const password = process.env.STITCHGRID_PASSWORD;
  if (!email || !password) {
    throw new Error(
      'StitchGrid requires auth. Set STITCHGRID_API_KEY (create one via POST /api/auth/api-keys), ' +
        'or set STITCHGRID_EMAIL + STITCHGRID_PASSWORD for an existing account.',
    );
  }
  const res = await fetch(`${API}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Login failed for ${email}: ${res.status} ${text}`);
  }
  cookieHeader = (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
  if (!cookieHeader) throw new Error('Login succeeded but no session cookie was returned.');
}

const BLUEBIRD = [
  '....................',
  '..........BBBBB.....',
  '.........BBBBBBB....',
  '.........BBBBBBB....',
  '.......BBBBBBWWBB...',
  '.....BBBBBBBBWKBYYY.',
  '....BBBPBBBBBBBBYYYY',
  '....BPPPPBBBBBBBBYY.',
  '.BBBBPPPPBBBBBBB....',
  'BBBBBPPPPBBBYYBB....',
  'BBBBBPPPPBBYYYYB....',
  '.BBBBPPPPBYOOYYB....',
  '..BBBBPPBBYOOOYB....',
  '....BBBBBBYOOOYB....',
  '.....BBBBBBOOYY.....',
  '...GG.BPBBBBPY......',
  '...GG.PPPBBPPP......',
  '.GGGGGGGGGGGGGGGGGGG',
  '.....GGG....GGGG....',
  '.............GG.....',
];

const STRAWBERRY = [
  '................',
  '.......GG.......',
  '......GGGG......',
  '...G.GGGGGG.G...',
  '..RRRRRRRRRRRR..',
  '.RRRRRRRRRRRRRR.',
  '.RRWRRRRRRRRWRR.',
  '.RRWWRRRRRRWWRR.',
  '.RRRRRRRRRRRRRR.',
  '..RRWRRRRRRWRR..',
  '..RRRWRRRRWRRR..',
  '...RRRRRRRRRR...',
  '....RRRRRRRR....',
  '.....RRRRRR.....',
  '......RRRR......',
  '.......RR.......',
];

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  await authenticate();
  const headers: Record<string, string> = {};
  if (API_KEY) headers.authorization = `Bearer ${API_KEY}`;
  else if (cookieHeader) headers.cookie = cookieHeader;
  if (body) headers['content-type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error(`Could not reach the API at ${API}. Start it with "bun run dev" or "bun run dev:api".`);
  }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${data?.error ?? text}`);
  return data as T;
}

function assertRectangular(name: string, rows: string[], width: number, height: number) {
  if (rows.length !== height || rows.some((r) => r.length !== width)) {
    throw new Error(`${name}: pattern must be ${width}x${height}`);
  }
}

async function seed(opts: {
  title: string;
  craft: string;
  width: number;
  height: number;
  pattern: string[];
  mapping: Record<string, string>;
  palette?: Array<{ name: string; hex: string; id?: string }>;
}) {
  const existing = await api<{ charts: Array<{ id: string; title: string }> }>('GET', '/api/charts');
  const found = existing.charts.find((c) => c.title === opts.title);
  if (found) {
    console.log(`• "${opts.title}" already exists → web editor http://localhost:5173/charts/${found.id} (id: ${found.id})`);
    return;
  }
  assertRectangular(opts.title, opts.pattern, opts.width, opts.height);
  const chart = await api<{ id: string }>('POST', '/api/charts', {
    title: opts.title,
    craft: opts.craft,
    width: opts.width,
    height: opts.height,
    ...(opts.palette ? { palette: opts.palette } : {}),
  });
  await api('POST', `/api/charts/${chart.id}/ops`, {
    note: 'Seed pattern',
    ops: [{ type: 'stamp', row: 1, col: 1, pattern: opts.pattern, mapping: opts.mapping }],
  });
  console.log(`• Created "${opts.title}" → web editor http://localhost:5173/charts/${chart.id} (id: ${chart.id})`);
}

await seed({
  title: 'Little Bluebird',
  craft: 'pixel',
  width: 20,
  height: 20,
  pattern: BLUEBIRD,
  mapping: { B: 'blue', P: 'purple', Y: 'yellow', O: 'orange', W: 'white', K: 'black', G: 'green' },
});

await seed({
  title: 'Sweet Strawberry',
  craft: 'cross-stitch',
  width: 16,
  height: 16,
  pattern: STRAWBERRY,
  mapping: { R: 'red', G: 'green', W: 'white' },
});

console.log('\nDone. Open the web editor (http://localhost:5173) to see them in "Your charts".');
