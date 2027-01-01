import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Eye,
  GitBranch,
  Keyboard,
  Layers,
  LayoutDashboard,
  Menu,
  Shirt,
  SlidersHorizontal,
  Sparkles,
  User,
  Wand2,
  X,
} from 'lucide-react';
import { Brand } from '@/components/Brand';
import { MCP_TOOL_COUNT, McpSetup, ToolChips } from '@/components/McpSetup';
import { PixelBirdArt } from '@/components/PixelBirdArt';
import { SpringPopover } from '@/components/SpringPopover';
import { REST_ENDPOINTS } from '@/lib/restEndpoints';
import { cn } from '@/lib/utils';

export { REST_ENDPOINTS };

export interface LandingHomeViewProps {
  /** 'public' when rendered before sign-in; 'authenticated' when opened from the logged-in workspace. */
  mode: 'public' | 'authenticated';
  /** Triggered by "Sign in" or creation CTAs in public mode. */
  onSignIn?: () => void;
  /** Triggered by "New garment" button in nav / hero. */
  onNewGarment?: () => void;
  /** Triggered by "New chart" button in nav / hero. */
  onNewChart?: () => void;
  /** Triggered by "Open studio" in authenticated mode. */
  onOpenStudio?: () => void;
  /** Optional display name for signed-in users. */
  userName?: string | null;
}

const RELEASE_HIGHLIGHTS = [
  {
    icon: Shirt,
    accent: 'bg-coral-soft text-coral-dark',
    title: 'Garment Studio overhaul',
    body: 'Standalone Beanie, Sweater, Mittens & Free Size projects with non-destructive color swap, stripe bands, live knit preview, yarn weight estimates, quick motif edit (E), open in Chart Editor (⇧E), and smooth collapsible sidebars.',
  },
  {
    icon: SlidersHorizontal,
    accent: 'bg-teal-soft text-teal-dark',
    title: 'Calm, focused Chart Editor',
    body: 'Distinctive Back pill, Undo/Redo right beside the chart title, collapsible tool labels sidebar, compact top-left palette usage counts, drag-resizable sidebars, and footer View, Zoom & More controls with spring transitions.',
  },
  {
    icon: Keyboard,
    accent: 'bg-butter-soft text-[#7c5506]',
    title: 'Keyboard-first workflow',
    body: 'Dedicated shortcut sheets (? / ⌘/) in both Chart Editor and Garment Studio. Jump between tools, nudge motifs, toggle guides/symbols/focus loupe, and move seamlessly between garment layout and full chart editing.',
  },
  {
    icon: Layers,
    accent: 'bg-[#efeaf9] text-[#493782]',
    title: 'Drafts, multi-part & Profile Trash',
    body: 'Multi-gauge composite projects, agent-friendly draft branches with diff & merge, scoped API keys, paired MCP devices, and recoverable Trash now neatly organized inside your Profile page.',
  },
];

export function LandingHomeView({
  mode,
  onSignIn,
  onNewGarment,
  onNewChart,
  onOpenStudio,
  userName,
}: LandingHomeViewProps) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const closeMobileNav = () => setMobileNavOpen(false);
  const isAuthed = mode === 'authenticated';

  const handleNewGarment = () => {
    closeMobileNav();
    if (isAuthed && onNewGarment) {
      onNewGarment();
    } else if (onSignIn) {
      onSignIn();
    }
  };

  const handleNewChart = () => {
    closeMobileNav();
    if (isAuthed && onNewChart) {
      onNewChart();
    } else if (onSignIn) {
      onSignIn();
    }
  };

  return (
    <div className="paper-dots min-h-screen overflow-x-clip">
      {/* Public Homepage Header */}
      <header className="sticky top-0 z-30 border-b border-line-strong/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:h-16 sm:px-5">
          <Brand hideWordmarkOnTiny />

          <div className="relative flex shrink-0 items-center gap-2">
            {!isAuthed && (
              <button
                type="button"
                onClick={onSignIn}
                className="btn btn-outline px-3 py-1.5 text-[13px] whitespace-nowrap shrink-0"
              >
                Sign in
              </button>
            )}
            <button
              type="button"
              onClick={handleNewChart}
              className="btn btn-dark px-3.5 py-2 text-[13px] whitespace-nowrap shrink-0"
            >
              <span className="sm:hidden">New</span>
              <span className="hidden sm:inline">New chart</span>
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.5} />
            </button>
            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              className={cn(
                'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-[13px] font-semibold transition whitespace-nowrap cursor-pointer',
                mobileNavOpen
                  ? 'border-ink bg-ink text-cream'
                  : 'border-line-strong bg-white text-ink hover:border-ink/40 hover:bg-paper',
              )}
              aria-label={mobileNavOpen ? 'Close menu' : 'Open menu'}
              aria-haspopup="menu"
              aria-expanded={mobileNavOpen}
              aria-controls="landing-header-menu"
            >
              {mobileNavOpen ? <X className="h-4 w-4 shrink-0" /> : <Menu className="h-4 w-4 shrink-0" />}
              <span className="hidden sm:inline">Menu</span>
              <ChevronDown
                className={cn(
                  'hidden h-3.5 w-3.5 opacity-70 transition-transform duration-200 sm:inline',
                  mobileNavOpen && 'rotate-180',
                )}
              />
            </button>

            <SpringPopover
              open={mobileNavOpen}
              onClose={closeMobileNav}
              placement="down"
              role="menu"
              aria-label="Homepage navigation"
              className="absolute right-0 top-full z-40 mt-2 w-[256px] rounded-2xl border border-line bg-white p-1.5 shadow-pop"
            >
              <div id="landing-header-menu" className="space-y-1">
                <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-semibold text-ink-soft">
                  Explore
                </div>
                <nav className="grid grid-cols-2 gap-1 px-0.5 text-[13px] font-medium text-ink" aria-label="Homepage">
                  <a
                    href="#highlights"
                    onClick={closeMobileNav}
                    role="menuitem"
                    className="rounded-lg px-2.5 py-2 transition hover:bg-paper"
                  >
                    What&apos;s new
                  </a>
                  {isAuthed ? (
                    <Link
                      to="/features"
                      onClick={closeMobileNav}
                      role="menuitem"
                      className="rounded-lg px-2.5 py-2 transition hover:bg-paper"
                    >
                      Features
                    </Link>
                  ) : (
                    <a
                      href="#highlights"
                      onClick={closeMobileNav}
                      role="menuitem"
                      className="rounded-lg px-2.5 py-2 transition hover:bg-paper"
                    >
                      Features
                    </a>
                  )}
                  <a
                    href="#agents"
                    onClick={closeMobileNav}
                    role="menuitem"
                    className="rounded-lg px-2.5 py-2 transition hover:bg-paper"
                  >
                    Agents
                  </a>
                  <button
                    type="button"
                    onClick={handleNewGarment}
                    role="menuitem"
                    className="rounded-lg px-2.5 py-2 text-left text-coral-dark transition hover:bg-coral-soft cursor-pointer"
                  >
                    New garment
                  </button>
                </nav>

                <div className="my-1 h-px bg-line" />

                <a
                  href="/docs"
                  target="_blank"
                  rel="noreferrer"
                  onClick={closeMobileNav}
                  role="menuitem"
                  className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[12.5px] font-medium text-ink-soft transition hover:bg-paper hover:text-ink"
                >
                  <span>API docs</span>
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>

                {isAuthed && (
                  <>
                    <div className="my-1 h-px bg-line" />
                    <div className="space-y-0.5 px-0.5 pb-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          closeMobileNav();
                          onOpenStudio?.();
                        }}
                        role="menuitem"
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] font-medium text-ink transition hover:bg-paper cursor-pointer"
                      >
                        <LayoutDashboard className="h-3.5 w-3.5 shrink-0 text-ink-soft" />
                        <span>Open studio</span>
                      </button>
                      <Link
                        to="/profile"
                        onClick={closeMobileNav}
                        role="menuitem"
                        className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-[12.5px] font-medium text-ink transition hover:bg-paper"
                      >
                        <User className="h-3.5 w-3.5 shrink-0 text-ink-soft" />
                        <span className="truncate">{userName || 'Profile'}</span>
                      </Link>
                    </div>
                  </>
                )}
              </div>
            </SpringPopover>
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 pt-10 pb-14 sm:gap-12 sm:px-5 sm:pt-14 sm:pb-16 lg:grid-cols-[1.05fr_0.95fr] lg:pt-20 lg:pb-24">
          <div className="animate-rise min-w-0">
            <span className="pill bg-teal-soft text-teal-dark">
              <Sparkles className="h-3.5 w-3.5" />
              Agent-native pattern &amp; garment studio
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
              StitchGrid is a local-first studio for pixel art, cross-stitch, fuse beads, diamond painting, knitting and crochet — with a{' '}
              <strong className="font-semibold text-ink">full REST API</strong>,{' '}
              <strong className="font-semibold text-ink">Garment Studio</strong>, and a{' '}
              <strong className="font-semibold text-ink">{MCP_TOOL_COUNT}-tool MCP server</strong> baked in.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-2.5 sm:mt-8 sm:gap-3">
              {isAuthed ? (
                <button
                  type="button"
                  onClick={onOpenStudio}
                  className="btn btn-primary px-4 py-2.5 text-[14px] sm:px-5 sm:py-3 sm:text-[15px]"
                >
                  Open your studio
                  <ArrowRight className="h-4 w-4" strokeWidth={2.5} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleNewChart}
                  className="btn btn-primary px-4 py-2.5 text-[14px] sm:px-5 sm:py-3 sm:text-[15px]"
                >
                  Sign in to start
                  <ArrowRight className="h-4 w-4" strokeWidth={2.5} />
                </button>
              )}
              <button
                type="button"
                onClick={handleNewGarment}
                className="btn border border-coral/40 bg-coral-soft px-4 py-2.5 text-[14px] text-coral-dark shadow-[0_3px_0_rgba(229,98,74,0.18)] transition hover:border-coral hover:bg-coral hover:text-white sm:px-5 sm:py-3 sm:text-[15px]"
              >
                <Shirt className="h-4 w-4" />
                New garment
              </button>
              <a href="#agents" className="btn btn-outline px-4 py-2.5 text-[14px] sm:px-5 sm:py-3 sm:text-[15px]">
                <Bot className="h-4 w-4" />
                Connect an agent
              </a>
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-[12.5px] font-medium text-ink-soft sm:mt-8 sm:gap-x-5 sm:text-[13px]">
              {[`${MCP_TOOL_COUNT} MCP tools`, 'Garment Studio & AI fit', 'Draft branches & diff', 'PNG, SVG, PDF & Offline HTML'].map((t) => (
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

        {/* Latest highlights & studio UX */}
        <section id="highlights" className="mx-auto max-w-6xl scroll-mt-20 px-4 pb-16 sm:px-5 sm:pb-20">
          <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
            <div>
              <div className="text-[11px] font-semibold tracking-[0.12em] text-coral uppercase">Latest updates</div>
              <h2 className="mt-1 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
                Built for speed, clarity &amp; calm editing
              </h2>
            </div>
            {isAuthed && (
              <Link to="/features" className="btn btn-outline px-3.5 py-2 text-xs">
                Explore interactive feature guide
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            {RELEASE_HIGHLIGHTS.map((item) => (
              <div
                key={item.title}
                className="card flex gap-4 p-5 transition hover:-translate-y-0.5 hover:border-line-strong hover:shadow-pop/20"
              >
                <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl', item.accent)}>
                  <item.icon className="h-5 w-5" strokeWidth={2.1} />
                </span>
                <div className="min-w-0">
                  <h3 className="font-display text-lg font-semibold text-ink">{item.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{item.body}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-line-strong bg-cream/70 px-5 py-3.5 text-xs text-ink-soft">
            <span className="inline-flex items-center gap-2">
              <GitBranch className="h-4 w-4 text-teal" />
              Smooth spring transitions on footer <strong className="font-semibold text-ink">View</strong> &amp;{' '}
              <strong className="font-semibold text-ink">More</strong> panels, collapsible sidebars, and closed-by-default Garment Studio accordions.
            </span>
            <a href="#agents" className="font-semibold text-teal-dark hover:underline">
              See {MCP_TOOL_COUNT} MCP tools →
            </a>
          </div>
        </section>

        {/* For agents */}
        <section id="agents" className="scroll-mt-20 bg-forest py-14 text-[#f4f0e5] sm:py-16 md:py-20">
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
                Every chart, garment, project, and draft operation is a logical <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[13px]">(row, col)</code>{' '}
                call you can batch. <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[13px]">render_chart</code> and{' '}
                <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[13px]">render_garment</code> return PNGs so agents critique and refine their own work.
              </p>

              <ol className="mt-8 space-y-5">
                {[
                  {
                    title: '1 · Connect',
                    body: `Add the StitchGrid MCP server to Claude Desktop, Claude Code, Cursor or any MCP client — or call the REST API directly. ${MCP_TOOL_COUNT} tools cover charts, QR patterns, image/grid imports, Garment Studio, multi-part projects, draft branches, checks, diffs, and history.`,
                  },
                  {
                    title: '2 · Create, draft & compose',
                    body: 'Use create_draft and edit_draft to propose changes safely without mutating the live chart, then diff_draft and merge_draft when ready. Compose motifs into standalone garments with create_garment, edit_garment, and fit_chart_to_garment.',
                  },
                  {
                    title: '3 · Look, check, repeat',
                    body: 'render_chart, render_garment, and render_project hand back PNG previews while check_chart catches structural issues — then get_instructions, garment_instructions, and project_instructions produce printable pattern sheets.',
                  },
                ].map((s) => (
                  <li key={s.title} className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                    <div className="text-sm font-semibold text-butter">{s.title}</div>
                    <p className="mt-1 text-sm leading-relaxed text-[#c9d6d0]">{s.body}</p>
                  </li>
                ))}
              </ol>

              <div className="mt-7">
                <div className="mb-2 text-[11px] font-semibold tracking-[0.12em] text-[#9fb5ad] uppercase">
                  MCP tools ({MCP_TOOL_COUNT})
                </div>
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
              <McpSetup isAuthenticated={isAuthed} onSignIn={onSignIn} />
              <div className="min-w-0 rounded-2xl border border-white/10 bg-white/[0.04] p-4 sm:p-5">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold tracking-[0.12em] text-[#9fb5ad] uppercase">Key REST endpoints</span>
                  <a href="/docs" target="_blank" rel="noreferrer" className="text-[11px] font-semibold text-butter hover:underline">
                    Full OpenAPI docs →
                  </a>
                </div>
                <ul className="grid grid-cols-1 gap-x-6 gap-y-2 font-mono text-[12px] text-[#d7e3de] sm:grid-cols-2">
                  {REST_ENDPOINTS.map(([method, path]) => (
                    <li key={`${method} ${path}`} className="flex min-w-0 items-center gap-2">
                      <span
                        className={cn(
                          'inline-block w-11 shrink-0 rounded px-1 py-0.5 text-center text-[10px] font-bold',
                          method === 'GET' && 'bg-teal/35 text-[#b7efe8]',
                          method === 'POST' && 'bg-coral/35 text-[#ffc9b8]',
                          method === 'PATCH' && 'bg-butter/25 text-butter',
                          method === 'DELETE' && 'bg-white/15 text-white/80',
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
          <span>StitchGrid — local-first pattern &amp; garment studio.</span>
          <div className="flex flex-wrap items-center justify-center gap-3">
            {isAuthed ? (
              <>
                <button type="button" onClick={onOpenStudio} className="transition hover:text-ink cursor-pointer">
                  Studio
                </button>
                <span aria-hidden="true">·</span>
                <Link to="/features" className="transition hover:text-ink">
                  Features guide
                </Link>
                <span aria-hidden="true">·</span>
                <Link to="/profile" search={{ section: 'trash' }} className="transition hover:text-ink">
                  Trash
                </Link>
              </>
            ) : (
              <button type="button" onClick={onSignIn} className="transition hover:text-ink cursor-pointer">
                Sign in
              </button>
            )}
            <span aria-hidden="true">·</span>
            <a href="/docs" target="_blank" rel="noreferrer" className="transition hover:text-ink">
              API docs
            </a>
            <span aria-hidden="true">·</span>
            <span>Bun · Elysia · Drizzle · SQLite · TanStack · MCP</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
