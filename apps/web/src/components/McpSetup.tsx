import { useState } from 'react';
import { Check, Copy, KeyRound, Loader2, Terminal } from 'lucide-react';
import { api } from '@/lib/api';
import { cn, copyText } from '@/lib/utils';

export const TOOLS = [
  'list_crafts',
  'create_chart',
  'create_qr_chart',
  'import_grid',
  'import_image',
  'list_charts',
  'get_chart',
  'preview_render',
  'draw_cells',
  'fill_region',
  'draw_rect',
  'draw_line',
  'stamp_pattern',
  'edit_chart',
  'transform_region',
  'render_chart',
  'get_instructions',
  'check_chart',
  'list_versions',
  'get_version_diff',
  'restore_version',
  'delete_chart',
  'list_projects',
  'get_project',
  'edit_project',
  'import_project',
  'get_garment_schema',
  'list_garments',
  'get_garment',
  'create_garment',
  'edit_garment',
  'render_garment',
  'garment_instructions',
  'fit_chart_to_garment',
  'delete_garment',
  'create_project',
  'add_project_part',
  'update_project_part',
  'remove_project_part',
  'render_project',
  'project_instructions',
  'delete_project',
  'list_drafts',
  'create_draft',
  'get_draft',
  'diff_draft',
  'edit_draft',
  'render_draft',
  'merge_draft',
  'discard_draft',
];

export const MCP_TOOL_COUNT = TOOLS.length;

type TabId = 'mcp' | 'claude' | 'curl';

export function defaultApiUrl(): string {
  if (typeof window === 'undefined') return 'http://localhost:3001';
  const { hostname, port, origin } = window.location;
  if ((hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1') && port !== '3001') {
    return 'http://localhost:3001';
  }
  return origin;
}

export function mcpConfigJson(entry = __MCP_ENTRY__, apiUrl = defaultApiUrl(), apiKey = 'sg_...'): string {
  return JSON.stringify(
    {
      mcpServers: {
        stitchgrid: {
          command: 'bun',
          args: ['run', entry],
          env: { STITCHGRID_API_URL: apiUrl, STITCHGRID_API_KEY: apiKey },
        },
      },
    },
    null,
    2,
  );
}

export function McpSetup({
  isAuthenticated = true,
  onSignIn,
}: {
  isAuthenticated?: boolean;
  onSignIn?: () => void;
} = {}) {
  const [tab, setTab] = useState<TabId>('mcp');
  const [copied, setCopied] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [creating, setCreating] = useState(false);
  const [keyError, setKeyError] = useState<string | null>(null);
  const apiUrl = defaultApiUrl();
  const snippetKey = apiKey || 'sg_...';

  const snippets: Record<TabId, { label: string; code: string }> = {
    mcp: { label: 'MCP config — Claude Desktop / Cursor', code: mcpConfigJson(__MCP_ENTRY__, apiUrl, snippetKey) },
    claude: {
      label: 'Claude Code one-liner',
      code: `claude mcp add stitchgrid -e STITCHGRID_API_URL=${apiUrl} -e STITCHGRID_API_KEY=${snippetKey} -- bun run "${__MCP_ENTRY__}"`,
    },
    curl: {
      label: 'REST API — try it now',
      code: `curl -X POST ${apiUrl}/api/charts \\
  -H 'content-type: application/json' \\
  -H 'authorization: Bearer ${snippetKey}' \\
  -d '{"title":"Sunset fox","craft":"cross-stitch","width":30,"height":30}'`,
    },
  };
  const active = snippets[tab];

  async function createKey() {
    setCreating(true);
    setKeyError(null);
    try {
      const created = await api.createApiKey('MCP / agent');
      setApiKey(created.key);
    } catch (err) {
      setKeyError(err instanceof Error ? err.message : 'Could not create an API key.');
    } finally {
      setCreating(false);
    }
  }

  async function onCopy() {
    const ok = await copyText(active.code);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  }

  return (
    <div className="card min-w-0 max-w-full overflow-hidden">
      <div className="flex min-w-0 flex-col gap-0 border-b border-line md:flex-row md:items-center md:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-1 p-2">
          {(Object.keys(snippets) as TabId[]).map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setCopied(false);
              }}
              className={cn(
                'shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold transition cursor-pointer',
                tab === id ? 'bg-ink text-cream shadow-[0_3px_0_#0a1517]' : 'text-ink-soft hover:bg-ink/5 hover:text-ink',
              )}
            >
              {id === 'mcp' ? 'MCP config' : id === 'claude' ? 'Claude Code' : 'REST API'}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 px-4 pb-2 text-[11px] font-medium text-ink-soft md:pb-0 md:pr-4">
          <Terminal className="h-3.5 w-3.5" />
          {active.label}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-paper/60 px-4 py-2.5 text-[11.5px] text-ink-soft">
        <span className="inline-flex items-center gap-1.5">
          <KeyRound className="h-3.5 w-3.5 text-teal" />
          {!isAuthenticated
            ? 'Sign in to generate a scoped API key directly inside your Profile.'
            : apiKey
              ? 'API key ready — it is filled into the snippets below and only shown now.'
              : 'Agents need an API key. Create one to fill it into the snippets.'}
        </span>
        {isAuthenticated ? (
          <button type="button" onClick={() => void createKey()} disabled={creating} className="btn btn-outline px-2.5 py-1.5 text-[11.5px]">
            {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <KeyRound className="h-3.5 w-3.5" />}
            {creating ? 'Creating…' : apiKey ? 'Create another key' : 'Create API key'}
          </button>
        ) : onSignIn ? (
          <button type="button" onClick={onSignIn} className="btn btn-outline px-2.5 py-1.5 text-[11.5px]">
            Sign in for API key
          </button>
        ) : null}
      </div>
      {keyError && <p className="border-b border-coral/25 bg-coral-soft px-4 py-2 text-xs text-coral-dark">{keyError}</p>}
      <div className="relative min-w-0 max-w-full">
        <pre className="thin-scroll max-w-full overflow-x-auto overscroll-contain bg-forest px-4 py-5 pr-20 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] text-[#e9f2ee] sm:px-5 sm:text-[12.5px] sm:whitespace-pre">
          <code>{active.code}</code>
        </pre>
        <button
          type="button"
          onClick={onCopy}
          aria-label="Copy snippet"
          className="absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-white backdrop-blur transition hover:bg-white/20 cursor-pointer"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-butter" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  );
}

export function ToolChips() {
  return (
    <div className="flex min-w-0 flex-wrap gap-1.5">
      {TOOLS.map((t) => (
        <span key={t} className="rounded-lg border border-line bg-cream px-2 py-1 font-mono text-[11px] font-medium text-ink/80">
          {t}
        </span>
      ))}
    </div>
  );
}
