import { useState } from 'react';
import { Link, createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  ExternalLink,
  Eye,
  Grid3x3,
  Layers,
  Menu,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { Brand } from '@/components/Brand';
import { PixelBirdArt } from '@/components/PixelBirdArt';
import { CreateChartPanel } from '@/components/CreateChartPanel';
import { McpSetup, ToolChips } from '@/components/McpSetup';
import { ChartCard } from '@/components/ChartCard';
import { ProjectCard } from '@/components/ProjectCard';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

export const Route = createFileRoute('/')({
  component: HomePage,
});

function HomePage() {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const closeMobileNav = () => setMobileNavOpen(false);
  const craftsQuery = useQuery({ queryKey: ['crafts'], queryFn: api.listCrafts, staleTime: Infinity });
  const chartsQuery = useQuery({ queryKey: ['charts'], queryFn: api.listCharts });
  const charts = chartsQuery.data?.charts ?? [];
  const projectsQuery = useQuery({ queryKey: ['projects'], queryFn: api.listProjects });
  const projects = projectsQuery.data?.projects ?? [];

  return (
    <div className="paper-dots min-h-screen overflow-x-clip">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-line/70 bg-paper/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3 sm:h-16 sm:gap-4 sm:px-5">
          <Brand hideWordmarkOnTiny />
          <nav className="hidden items-center gap-1 text-sm font-medium text-ink-soft md:flex">
            <a href="#new" className="rounded-lg px-3 py-2 transition hover:bg-ink/5 hover:text-ink">
              New chart
            </a>
            <a href="#projects" className="rounded-lg px-3 py-2 transition hover:bg-ink/5 hover:text-ink">
              Projects
            </a>
            <a href="#charts" className="rounded-lg px-3 py-2 transition hover:bg-ink/5 hover:text-ink">
              Your charts
              {charts.length > 0 && <span className="ml-1.5 rounded-full bg-ink/8 px-1.5 py-0.5 text-[10px] font-semibold text-ink/70">{charts.length}</span>}
            </a>
            <a href="#agents" className="rounded-lg px-3 py-2 transition hover:bg-ink/5 hover:text-ink">
              For agents
            </a>
            <Link to="/features" className="rounded-lg px-3 py-2 whitespace-nowrap transition hover:bg-ink/5 hover:text-ink">
              Features
            </Link>
            <a
              href="/beanie-design"
              className="inline-flex items-center gap-1 rounded-lg bg-butter-soft px-3 py-2 font-semibold text-[#8a6410] transition hover:bg-butter/60"
            >
              Beanie design
              <span className="rounded-full bg-ink/10 px-1.5 py-0.5 text-[9px] tracking-wide uppercase">proto</span>
            </a>
            <a href="/docs" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-lg px-3 py-2 transition hover:bg-ink/5 hover:text-ink">
              API docs <ExternalLink className="h-3 w-3" />
            </a>
          </nav>
          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            <a href="#new" onClick={closeMobileNav} className="btn btn-dark px-3 py-2 text-[12.5px] sm:px-4 sm:text-[13px]">
              <span className="sm:hidden">New</span>
              <span className="hidden sm:inline">New chart</span>
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.6} />
            </a>
            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              className="icon-btn md:hidden"
              aria-label={mobileNavOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileNavOpen}
              aria-controls="home-mobile-nav"
            >
              {mobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>
        {mobileNavOpen && (
          <div
            id="home-mobile-nav"
            className="animate-pop absolute inset-x-0 top-full z-40 border-b border-line bg-cream p-2 shadow-pop md:hidden"
          >
            <nav className="grid grid-cols-2 gap-1 text-[13px] font-medium text-ink-soft">
              <a href="#new" onClick={closeMobileNav} className="rounded-xl px-3 py-2.5 transition hover:bg-paper hover:text-ink">
                New chart
              </a>
              <a href="#projects" onClick={closeMobileNav} className="rounded-xl px-3 py-2.5 transition hover:bg-paper hover:text-ink">
                Projects
              </a>
              <a href="#charts" onClick={closeMobileNav} className="rounded-xl px-3 py-2.5 transition hover:bg-paper hover:text-ink">
                Your charts{charts.length > 0 ? ` (${charts.length})` : ''}
              </a>
              <a href="#agents" onClick={closeMobileNav} className="rounded-xl px-3 py-2.5 transition hover:bg-paper hover:text-ink">
                For agents
              </a>
              <Link to="/features" onClick={closeMobileNav} className="rounded-xl px-3 py-2.5 transition hover:bg-paper hover:text-ink">
                Features
              </Link>
              <a
                href="/beanie-design"
                onClick={closeMobileNav}
                className="rounded-xl bg-butter-soft px-3 py-2.5 font-semibold text-[#8a6410] transition hover:bg-butter/60"
              >
                Beanie design
              </a>
              <a
                href="/docs"
                target="_blank"
                rel="noreferrer"
                onClick={closeMobileNav}
                className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2.5 transition hover:bg-paper hover:text-ink"
              >
                API docs <ExternalLink className="h-3 w-3" />
              </a>
            </nav>
          </div>
        )}
      </header>

      <main>
        {/* Hero */}
        <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 pt-10 pb-14 sm:gap-12 sm:px-5 sm:pt-12 sm:pb-16 md:pt-16 lg:grid-cols-[1.05fr_0.95fr] lg:pt-20 lg:pb-24">
          <div className="animate-rise min-w-0">
            <span className="pill bg-teal-soft text-teal-dark">
              <Sparkles className="h-3.5 w-3.5" />
              Agent-native pattern studio
            </span>
            <h1 className="mt-4 font-display text-[38px] leading-[1.02] font-semibold tracking-[-0.02em] text-balance sm:mt-5 sm:text-6xl sm:leading-[0.98] xl:text-[68px]">
              Design stitch charts.
              <br />
              <span className="relative inline-block text-coral italic">
                Let your agent
                <svg className="absolute -bottom-2 left-0 h-3 w-full text-butter" viewBox="0 0 200 12" preserveAspectRatio="none" aria-hidden="true">
                  <path d="M2 8 Q 50 1 100 7 T 198 5" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
                </svg>
              </span>{' '}
              do the clicking.
            </h1>
            <p className="mt-5 max-w-xl text-[15.5px] leading-relaxed text-ink-soft sm:mt-7 sm:text-[17px]">
              StitchGrid is a pattern studio for pixel art, cross-stitch, fuse beads, diamond painting, knitting and crochet — with a{' '}
              <strong className="font-semibold text-ink">real REST API</strong> and an{' '}
              <strong className="font-semibold text-ink">MCP server</strong> baked in. Draw it yourself, or let any AI agent build,
              preview and refine the chart for you.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-2.5 sm:mt-8 sm:gap-3">
              <a href="#new" className="btn btn-primary px-4 py-2.5 text-[14px] sm:px-5 sm:py-3 sm:text-[15px]">
                Start a new chart
                <ArrowRight className="h-4 w-4" strokeWidth={2.5} />
              </a>
              <a href="#agents" className="btn btn-outline px-4 py-2.5 text-[14px] sm:px-5 sm:py-3 sm:text-[15px]">
                <Bot className="h-4 w-4" />
                Connect an agent
              </a>
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-[12.5px] font-medium text-ink-soft sm:mt-8 sm:gap-x-5 sm:text-[13px]">
              {['24 MCP tools', 'Image → pattern import', 'Knitting & crochet', 'PNG, SVG & PDF export'].map((t) => (
                <span key={t} className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-teal" strokeWidth={2.2} />
                  {t}
                </span>
              ))}
            </div>
          </div>

          {/* Hero art */}
          <div className="relative mx-auto w-full max-w-[340px] animate-rise [animation-delay:120ms] sm:max-w-[460px]">
            <div className="absolute -inset-3 -rotate-3 rounded-[2.4rem] bg-butter/45 sm:-inset-4" aria-hidden="true" />
            <div className="absolute -inset-1.5 rotate-2 rounded-[2.2rem] bg-teal/15 sm:-inset-2" aria-hidden="true" />
            <div className="card relative rotate-[1.4deg] p-3 transition-transform duration-300 hover:rotate-0 sm:p-4">
              <div className="flex items-center justify-between gap-2 px-1 pb-3">
                <span className="pill bg-coral-soft text-coral-dark">
                  <span className="h-1.5 w-1.5 rounded-full bg-coral" />
                  chart preview
                </span>
                <span className="text-[10.5px] font-medium text-ink-soft sm:text-[11px]">20 × 20 · pixel art</span>
              </div>
              <div className="overflow-hidden rounded-xl border border-line bg-white p-1.5">
                <PixelBirdArt className="h-auto w-full rounded-lg" />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-1 pt-3 sm:pt-3.5">
                <div className="min-w-0">
                  <div className="font-display text-[18px] leading-tight font-semibold sm:text-[19px]">Little Bluebird</div>
                  <div className="mt-0.5 text-[10.5px] text-ink-soft sm:text-[11px]">220 stitches · 7 colors · saved automatically</div>
                </div>
                <div className="flex shrink-0 -space-x-1">
                  {['#1e88e5', '#8e24aa', '#fdd835', '#ff950a', '#12de12', '#111111'].map((hex) => (
                    <span key={hex} className="h-4 w-4 rounded-full ring-2 ring-cream" style={{ background: hex }} />
                  ))}
                </div>
              </div>
            </div>

            <div className="card pointer-events-none absolute -top-5 -right-4 hidden rotate-[3deg] items-center gap-2 px-3 py-2 text-xs font-semibold shadow-pop sm:flex">
              <Wand2 className="h-4 w-4 text-coral" />
              agent draws via MCP
            </div>
            <div className="card pointer-events-none absolute -bottom-6 -left-5 hidden -rotate-[3deg] items-center gap-2 px-3 py-2 text-xs font-semibold shadow-pop sm:flex">
              <Eye className="h-4 w-4 text-teal" />
              render_chart → look → fix
            </div>
          </div>
        </section>

        {/* Create */}
        <section id="new" className="mx-auto max-w-6xl scroll-mt-24 px-4 pb-14 sm:scroll-mt-20 sm:px-5 sm:pb-16">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3 sm:mb-6">
            <div>
              <div className="text-[11px] font-semibold tracking-[0.12em] text-coral uppercase">Start creating</div>
              <h2 className="mt-1 font-display text-3xl font-semibold tracking-tight sm:text-4xl">Start a new chart</h2>
            </div>
            <p className="max-w-sm text-sm leading-relaxed text-ink-soft">
              Pick a craft and draw from scratch — or upload a mockup image and let StitchGrid extract the grid, palette and empty background
              for you. Everything auto-saves with full version history.
            </p>
          </div>
          {craftsQuery.data ? (
            <CreateChartPanel crafts={craftsQuery.data.crafts} />
          ) : craftsQuery.isError ? (
            <div className="card p-6 text-sm text-coral-dark">
              Could not reach the StitchGrid API. Start it with <code className="font-mono">bun run dev</code> and reload.
            </div>
          ) : (
            <div className="card h-72 animate-pulse bg-cream/60" />
          )}
        </section>

        {/* Projects */}
        <section id="projects" className="mx-auto max-w-6xl scroll-mt-24 px-4 pb-14 sm:scroll-mt-20 sm:px-5 sm:pb-16">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3 sm:mb-6">
            <div>
              <div className="text-[11px] font-semibold tracking-[0.12em] text-coral uppercase">Multi-part studio</div>
              <h2 className="mt-1 flex items-center gap-3 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
                Your projects
                {projects.length > 0 && (
                  <span className="rounded-full bg-ink px-2.5 py-0.5 text-sm font-bold text-cream">{projects.length}</span>
                )}
              </h2>
            </div>
            <p className="max-w-md text-sm leading-relaxed text-ink-soft">
              Mockups with different stitch gauges — like a 50-column cap and an 80-column cuff — live as one project with separate,
              editable charts. Open a project to edit everything together on a composite canvas.
            </p>
          </div>

          {projectsQuery.isLoading ? (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1].map((i) => (
                <div key={i} className="card h-72 animate-pulse bg-cream/60" />
              ))}
            </div>
          ) : projectsQuery.isError ? (
            <div className="card p-6 text-sm text-coral-dark">Could not load projects. Check that the API is running.</div>
          ) : projects.length === 0 ? (
            <div className="card flex flex-col items-center justify-between gap-4 border-dashed p-6 text-center sm:flex-row sm:text-left">
              <div className="flex flex-col items-center gap-3 sm:flex-row">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-teal-soft text-teal-dark">
                  <Layers className="h-6 w-6" />
                </span>
                <div>
                  <h3 className="font-display text-xl font-semibold">No projects yet</h3>
                  <p className="mt-0.5 max-w-xl text-sm leading-relaxed text-ink-soft">
                    Choose <strong className="font-semibold text-ink">Multi-part import</strong> above, upload a mockup, and review the proposed
                    crop boxes, labels and grids before creating your project.
                  </p>
                </div>
              </div>
              <a href="#new" className="btn btn-primary shrink-0 px-4 py-2.5 text-[13px]">
                Import a multi-part mockup
              </a>
            </div>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {projects.map((project) => (
                <ProjectCard key={project.id} project={project} />
              ))}
            </div>
          )}
        </section>

        {/* Charts */}
        <section id="charts" className="mx-auto max-w-6xl scroll-mt-24 px-4 pb-16 sm:scroll-mt-20 sm:px-5 sm:pb-20">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3 sm:mb-6">
            <div>
              <div className="text-[11px] font-semibold tracking-[0.12em] text-teal uppercase">Your studio</div>
              <h2 className="mt-1 flex items-center gap-3 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
                Your charts
                {charts.length > 0 && (
                  <span className="rounded-full bg-ink px-2.5 py-0.5 text-sm font-bold text-cream">{charts.length}</span>
                )}
              </h2>
            </div>
            <p className="max-w-sm text-sm leading-relaxed text-ink-soft">
              Charts created here and by your agents over MCP all live in the same place.
            </p>
          </div>

          {chartsQuery.isLoading ? (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="card h-72 animate-pulse bg-cream/60" />
              ))}
            </div>
          ) : chartsQuery.isError ? (
            <div className="card p-8 text-center">
              <p className="font-display text-xl font-semibold">The studio is offline</p>
              <p className="mx-auto mt-1 max-w-md text-sm text-ink-soft">
                The web app is up, but the API on port 3001 didn’t answer. Start both with <code className="rounded bg-ink/5 px-1.5 py-0.5 font-mono text-xs">bun run dev</code>.
              </p>
              {(chartsQuery.error as Error)?.message && (
                <p className="mt-3 text-xs text-coral-dark">{(chartsQuery.error as Error).message}</p>
              )}
              <button type="button" onClick={() => chartsQuery.refetch()} className="btn btn-outline mt-4">
                Try again
              </button>
            </div>
          ) : charts.length === 0 ? (
            <div className="card flex flex-col items-center justify-center border-dashed px-6 py-14 text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-coral-soft text-coral-dark">
                <Grid3x3 className="h-7 w-7" />
              </span>
              <h3 className="mt-4 font-display text-2xl font-semibold">No charts yet</h3>
              <p className="mt-1 max-w-md text-sm leading-relaxed text-ink-soft">
                Create your first chart above — or connect your agent over MCP and ask it to draw something. It will show up right here.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                <a href="#new" className="btn btn-primary">
                  Create a chart
                </a>
                <a href="#agents" className="btn btn-outline">
                  <Bot className="h-4 w-4" /> Agent setup
                </a>
              </div>
            </div>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {charts.map((chart) => (
                <ChartCard key={chart.id} chart={chart} />
              ))}
            </div>
          )}
        </section>

        {/* For agents */}
        <section id="agents" className="scroll-mt-24 bg-forest py-14 text-[#f4f0e5] sm:scroll-mt-20 sm:py-16 md:py-20">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 sm:gap-12 sm:px-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:items-start">
            <div className="min-w-0">
              <span className="pill bg-white/10 text-butter">
                <Bot className="h-3.5 w-3.5" />
                Built for AI agents
              </span>
              <h2 className="mt-4 font-display text-[32px] leading-[1.04] font-semibold tracking-tight text-balance sm:mt-5 sm:text-5xl sm:leading-[1.02]">
                Your agent can <span className="text-butter italic">see</span> what it draws.
              </h2>
              <p className="mt-5 max-w-lg text-[15px] leading-relaxed text-[#c9d6d0]">
                No pixel hunting, no 220 blind clicks. Every chart operation is a logical <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[13px]">(row, col)</code>{' '}
                call you can batch, and <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[13px]">render_chart</code> hands the
                agent a PNG to look at between rounds.
              </p>

              <ol className="mt-8 space-y-5">
                {[
                  {
                    title: '1 · Connect',
                    body: 'Add the StitchGrid MCP server to Claude Desktop, Claude Code, Cursor or any MCP client — or call the REST API directly. 24 tools cover creating, image/grid import, multi-part projects, drawing, copying/mirroring sections, palettes, pattern checks, history and export.',
                  },
                  {
                    title: '2 · Create, import & draw',
                    body: 'import_image turns a PNG/JPG mockup or a Stitch Fiddle SVG export into a chart (auto grid, palette and background removal, or exact SVG Grid parsing, with a dry-run preview), import_grid takes symbol-grid rows, stamp_pattern pastes ASCII pixel art, and draw_cells / fill_region / draw_rect / draw_line handle details. Everything is atomic and versioned.',
                  },
                  {
                    title: '3 · Look, fix, repeat',
                    body: 'render_chart returns the rendered PNG back to the agent, so it critiques its own work — proportions, eyes, outlines — and refines until it’s right. Then get_instructions writes the pattern sheet.',
                  },
                ].map((s) => (
                  <li key={s.title} className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                    <div className="text-sm font-semibold text-butter">{s.title}</div>
                    <p className="mt-1 text-sm leading-relaxed text-[#c9d6d0]">{s.body}</p>
                  </li>
                ))}
              </ol>

              <div className="mt-7">
                <div className="mb-2 text-[11px] font-semibold tracking-[0.12em] text-[#9fb5ad] uppercase">MCP tools</div>
                <ToolChips />
              </div>

              <div className="mt-7 flex flex-wrap gap-3">
                <a href="/llms.txt" target="_blank" rel="noreferrer" className="btn bg-butter px-4 py-2.5 text-ink hover:bg-white">
                  <Bot className="h-4 w-4" /> Agent quickstart <span className="font-mono text-xs opacity-70">/llms.txt</span>
                </a>
                <a href="/docs" target="_blank" rel="noreferrer" className="btn bg-cream px-4 py-2.5 text-ink hover:bg-white">
                  Open API reference <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>

            <div className="min-w-0 space-y-4">
              <McpSetup />
              <div className="min-w-0 rounded-2xl border border-white/10 bg-white/[0.04] p-4 sm:p-5">
                <div className="mb-3 text-[11px] font-semibold tracking-[0.12em] text-[#9fb5ad] uppercase">REST endpoints</div>
                <ul className="grid grid-cols-1 gap-x-6 gap-y-2 font-mono text-[12px] text-[#d7e3de] sm:grid-cols-2">
                  {[
                    ['GET', '/api/charts'],
                    ['POST', '/api/charts'],
                    ['POST', '/api/charts/import'],
                    ['POST', '/api/import/image'],
                    ['GET', '/api/projects'],
                    ['POST', '/api/projects'],
                    ['POST', '/api/projects/:id/ops'],
                    ['POST', '/api/charts/:id/ops'],
                    ['GET', '/api/charts/:id/render'],
                    ['GET', '/api/charts/:id/instructions'],
                    ['GET', '/api/charts/:id/versions'],
                    ['POST', '/api/charts/:id/restore/:version'],
                    ['GET', '/docs'],
                  ].map(([method, path]) => (
                    <li key={`${method} ${path}`} className="flex min-w-0 items-center gap-2">
                      <span
                        className={cn(
                          'inline-block w-11 shrink-0 rounded px-1 py-0.5 text-center text-[10px] font-bold',
                          method === 'GET' && 'bg-teal/35 text-[#b7efe8]',
                          method === 'POST' && 'bg-coral/35 text-[#ffc9b8]',
                        )}
                      >
                        {method}
                      </span>
                      <span className="min-w-0 flex-1 truncate">{path}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line/70">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-center text-xs text-ink-soft sm:flex-row sm:px-5 sm:py-7 sm:text-left">
          <span>StitchGrid — local-first pattern studio.</span>
          <div className="flex items-center gap-3">
            <Link to="/features" className="transition hover:text-ink">
              Features guide
            </Link>
            <span aria-hidden="true">·</span>
            <span>Bun · Elysia · Drizzle · SQLite · TanStack · MCP</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
