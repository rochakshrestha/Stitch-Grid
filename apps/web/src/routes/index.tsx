import { useMemo, useState } from 'react';
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  Grid3x3,
  Layers,
  Loader2,
  LogOut,
  Menu,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Shirt,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type { CraftId, GarmentType } from '@stitchgrid/core';
import { Brand } from '@/components/Brand';
import { AccountSettingsDialog } from '@/components/AccountSettingsDialog';
import { DevicePairDialog } from '@/components/DevicePairDialog';
import { PixelBirdArt } from '@/components/PixelBirdArt';
import { CreateChartPanel, type CreateChartMode } from '@/components/CreateChartPanel';
import { McpSetup, ToolChips } from '@/components/McpSetup';
import { ChartCard } from '@/components/ChartCard';
import { ProjectCard } from '@/components/ProjectCard';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { CRAFT_META, cn } from '@/lib/utils';

export const Route = createFileRoute('/')({
  component: HomePage,
});

function HomePage() {
  const { user, authEnabled, logout } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [pairCode, setPairCode] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('pair') ?? '';
  });
  const closePairDialog = () => {
    setPairCode('');
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('pair');
      window.history.replaceState({}, '', url.toString());
    } catch {
      /* ignore */
    }
  };
  const [signingOut, setSigningOut] = useState(false);
  const [chartSearch, setChartSearch] = useState('');
  const [chartCraft, setChartCraft] = useState<'all' | CraftId>('all');
  const [chartSort, setChartSort] = useState<'recent' | 'name' | 'stitches' | 'size'>('recent');
  const [createMode, setCreateMode] = useState<CreateChartMode>('blank');
  const [newGarmentOpen, setNewGarmentOpen] = useState(false);
  const [confirmDeleteGarmentId, setConfirmDeleteGarmentId] = useState<string | null>(null);
  const closeMobileNav = () => setMobileNavOpen(false);
  const handleSignOut = async () => {
    setSigningOut(true);
    closeMobileNav();
    try {
      await logout();
    } catch (err) {
      window.alert((err as Error)?.message || 'Sign out failed. Please check your connection and try again.');
    } finally {
      setSigningOut(false);
    }
  };
  const craftsQuery = useQuery({ queryKey: ['crafts'], queryFn: api.listCrafts, staleTime: Infinity });
  const chartsQuery = useQuery({ queryKey: ['charts'], queryFn: api.listCharts });
  const charts = chartsQuery.data?.charts ?? [];
  const projectsQuery = useQuery({ queryKey: ['projects'], queryFn: api.listProjects });
  const projects = projectsQuery.data?.projects ?? [];
  const garmentsQuery = useQuery({ queryKey: ['garments'], queryFn: api.listGarments });
  const garments = garmentsQuery.data?.garments ?? [];
  const trashQuery = useQuery({ queryKey: ['trash'], queryFn: api.listTrash, enabled: trashOpen });
  const invalidateTrash = () => {
    void queryClient.invalidateQueries({ queryKey: ['trash'] });
    void queryClient.invalidateQueries({ queryKey: ['charts'] });
    void queryClient.invalidateQueries({ queryKey: ['projects'] });
  };
  const restoreChartMut = useMutation({ mutationFn: (id: string) => api.restoreTrashChart(id), onSuccess: invalidateTrash });
  const purgeChartMut = useMutation({ mutationFn: (id: string) => api.purgeTrashChart(id), onSuccess: invalidateTrash });
  const restoreProjectMut = useMutation({ mutationFn: (id: string) => api.restoreTrashProject(id), onSuccess: invalidateTrash });
  const purgeProjectMut = useMutation({ mutationFn: (id: string) => api.purgeTrashProject(id), onSuccess: invalidateTrash });

  const createGarmentMut = useMutation({
    mutationFn: (garment: GarmentType) => api.createGarment({ garment }),
    onSuccess: (created) => {
      setNewGarmentOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['garments'] });
      void navigate({ to: '/garments/$garmentId', params: { garmentId: created.id } });
    },
  });

  const duplicateGarmentMut = useMutation({
    mutationFn: (id: string) => api.duplicateGarment(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['garments'] });
    },
  });

  const deleteGarmentMut = useMutation({
    mutationFn: (input: { id: string; version: number }) => api.deleteGarment(input.id, input.version),
    onSuccess: () => {
      setConfirmDeleteGarmentId(null);
      void queryClient.invalidateQueries({ queryKey: ['garments'] });
    },
  });

  const craftCounts = useMemo(() => {
    const counts = new Map<CraftId, number>();
    for (const c of charts) counts.set(c.craft, (counts.get(c.craft) ?? 0) + 1);
    return Array.from(counts.entries());
  }, [charts]);

  const recentCharts = useMemo(
    () => [...charts].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()),
    [charts],
  );

  const filteredCharts = useMemo(() => {
    const q = chartSearch.trim().toLowerCase();
    const list = charts.filter((c) => {
      if (chartCraft !== 'all' && c.craft !== chartCraft) return false;
      if (!q) return true;
      const craftName = CRAFT_META[c.craft]?.short.toLowerCase() ?? c.craft;
      return c.title.toLowerCase().includes(q) || craftName.includes(q);
    });
    return [...list].sort((a, b) => {
      if (chartSort === 'name') return a.title.localeCompare(b.title);
      if (chartSort === 'stitches') return b.stitches - a.stitches;
      if (chartSort === 'size') return b.width * b.height - a.width * a.height;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  }, [charts, chartSearch, chartCraft, chartSort]);

  const hasActiveChartFilter = chartCraft !== 'all' || chartSearch.trim().length > 0;

  return (
    <div className="paper-dots min-h-screen overflow-x-clip">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-line-strong/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:h-16 sm:gap-8 sm:px-5">
          <Brand hideWordmarkOnTiny />

          <nav className="hidden items-center gap-6 text-sm font-semibold text-ink-soft md:flex" aria-label="Primary">
            <a href="#garment-studio" className="whitespace-nowrap shrink-0 transition hover:text-coral-dark">
              Garment Studio
            </a>
            <a href="#projects" className="whitespace-nowrap shrink-0 transition hover:text-ink">
              Projects
            </a>
            <a href="#charts" className="whitespace-nowrap shrink-0 transition hover:text-ink">
              Charts{charts.length > 0 ? ` (${charts.length})` : ''}
            </a>
            <Link to="/features" className="whitespace-nowrap shrink-0 transition hover:text-teal-dark">
              Features
            </Link>
            <a href="#agents" className="whitespace-nowrap shrink-0 transition hover:text-ink">
              Agents
            </a>
            <a
              href="/docs"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition hover:text-ink"
            >
              API docs <ExternalLink className="h-3 w-3 opacity-70" />
            </a>
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            {authEnabled && (
              <div className="hidden items-center gap-1.5 md:flex">
                <button
                  type="button"
                  onClick={() => setTrashOpen(true)}
                  className="icon-btn"
                  aria-label="Trash"
                  title="Trash (deleted charts & projects)"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setAccountOpen(true)}
                  className="btn btn-outline max-w-[170px] px-3 py-2 text-[13px] whitespace-nowrap shrink-0"
                  title={`Account settings (${user.email})`}
                >
                  <Settings className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden truncate lg:inline">{user.name || 'Account'}</span>
                  <span className="lg:hidden">Account</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  disabled={signingOut}
                  className="icon-btn"
                  aria-label="Sign out"
                  title={`Sign out (${user.email})`}
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            )}
            <a
              href="#new"
              onClick={closeMobileNav}
              className="btn btn-dark px-3.5 py-2 text-[13px] whitespace-nowrap shrink-0"
            >
              <span className="sm:hidden">New</span>
              <span className="hidden sm:inline">New chart</span>
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.5} />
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
            className="animate-pop absolute inset-x-0 top-full z-40 border-b border-line-strong bg-white p-2 shadow-pop md:hidden"
          >
            <nav className="grid grid-cols-2 gap-1 text-[13px] font-semibold text-ink">
              <a href="#garment-studio" onClick={closeMobileNav} className="rounded-xl px-3 py-2.5 text-coral-dark transition hover:bg-coral-soft">
                Garment Studio
              </a>
              <a href="#projects" onClick={closeMobileNav} className="rounded-xl px-3 py-2.5 transition hover:bg-paper">
                Projects
              </a>
              <a href="#charts" onClick={closeMobileNav} className="rounded-xl px-3 py-2.5 transition hover:bg-paper">
                Charts{charts.length > 0 ? ` (${charts.length})` : ''}
              </a>
              <Link to="/features" onClick={closeMobileNav} className="rounded-xl px-3 py-2.5 text-teal-dark transition hover:bg-teal-soft">
                Features
              </Link>
              <a href="#agents" onClick={closeMobileNav} className="rounded-xl px-3 py-2.5 transition hover:bg-paper">
                Agents
              </a>
              <a
                href="/beanie-design"
                onClick={closeMobileNav}
                className="rounded-xl px-3 py-2.5 text-[#7c5506] transition hover:bg-butter-soft"
              >
                Beanie design
              </a>
              <a
                href="/docs"
                target="_blank"
                rel="noreferrer"
                onClick={closeMobileNav}
                className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2.5 text-ink-soft transition hover:bg-paper"
              >
                API docs <ExternalLink className="h-3 w-3" />
              </a>
            </nav>
            {authEnabled && (
              <div className="mt-2 flex items-center justify-between gap-2 border-t border-line px-1 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    closeMobileNav();
                    setAccountOpen(true);
                  }}
                  className="btn btn-outline min-w-0 flex-1 justify-start truncate px-3 py-1.5 text-xs"
                >
                  <Settings className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{user.name || user.email}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  disabled={signingOut}
                  className="btn btn-outline px-3 py-1.5 text-xs shrink-0"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </button>
              </div>
            )}
          </div>
        )}
      </header>
      {authEnabled && <AccountSettingsDialog open={accountOpen} onClose={() => setAccountOpen(false)} />}
      <DevicePairDialog open={Boolean(pairCode)} code={pairCode} onClose={closePairDialog} />
      {trashOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Trash"
          onClick={(e) => {
            if (e.target === e.currentTarget) setTrashOpen(false);
          }}
        >
          <div className="animate-pop card w-full max-w-lg overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <div>
                <h2 className="font-display text-xl font-semibold text-ink">Trash</h2>
                <p className="text-xs text-ink-soft">Deleted charts and projects stay recoverable until purged.</p>
              </div>
              <button type="button" onClick={() => setTrashOpen(false)} className="icon-btn" aria-label="Close trash">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="thin-scroll max-h-[65vh] space-y-4 overflow-y-auto p-5">
              {(restoreChartMut.isError || purgeChartMut.isError || restoreProjectMut.isError || purgeProjectMut.isError) && (
                <p role="alert" className="rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">
                  {((restoreChartMut.error || purgeChartMut.error || restoreProjectMut.error || purgeProjectMut.error) as Error)?.message || 'Trash action failed.'}
                </p>
              )}
              {trashQuery.isPending ? (
                <p className="flex items-center gap-2 py-6 text-xs text-ink-soft"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading trash…</p>
              ) : trashQuery.isError ? (
                <p className="text-xs text-coral-dark">Could not load trash.</p>
              ) : (trashQuery.data?.charts.length ?? 0) + (trashQuery.data?.projects.length ?? 0) === 0 ? (
                <p className="rounded-xl border border-dashed border-line-strong py-8 text-center text-xs text-ink-soft">Trash is empty.</p>
              ) : (
                <>
                  {(trashQuery.data?.charts.length ?? 0) > 0 && (
                    <div>
                      <p className="mb-1.5 text-[11px] font-semibold tracking-[0.1em] text-ink-soft uppercase">Charts</p>
                      <ul className="divide-y divide-line rounded-xl border border-line bg-white">
                        {trashQuery.data!.charts.map((c) => (
                          <li key={c.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-ink">{c.title}</p>
                              <p className="text-[10.5px] text-ink-soft">{c.width}×{c.height} · deleted {c.deletedAt ? new Date(c.deletedAt).toLocaleDateString() : ''}</p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <button type="button" onClick={() => restoreChartMut.mutate(c.id)} disabled={restoreChartMut.isPending} className="btn btn-outline px-2 py-1 text-[11px]">
                                <RotateCcw className="h-3 w-3" /> Restore
                              </button>
                              <button
                                type="button"
                                onClick={() => { if (window.confirm(`Permanently delete "${c.title}"? This cannot be undone.`)) purgeChartMut.mutate(c.id); }}
                                disabled={purgeChartMut.isPending}
                                className="icon-btn text-coral-dark hover:bg-coral-soft"
                                aria-label={`Permanently delete ${c.title}`}
                                title="Delete forever"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {(trashQuery.data?.projects.length ?? 0) > 0 && (
                    <div>
                      <p className="mb-1.5 text-[11px] font-semibold tracking-[0.1em] text-ink-soft uppercase">Projects</p>
                      <ul className="divide-y divide-line rounded-xl border border-line bg-white">
                        {trashQuery.data!.projects.map((pr) => (
                          <li key={pr.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-ink">{pr.title}</p>
                              <p className="text-[10.5px] text-ink-soft">{pr.partCount} part{pr.partCount === 1 ? '' : 's'} · deleted {pr.deletedAt ? new Date(pr.deletedAt).toLocaleDateString() : ''}</p>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              <button type="button" onClick={() => restoreProjectMut.mutate(pr.id)} disabled={restoreProjectMut.isPending} className="btn btn-outline px-2 py-1 text-[11px]">
                                <RotateCcw className="h-3 w-3" /> Restore
                              </button>
                              <button
                                type="button"
                                onClick={() => { if (window.confirm(`Permanently delete project "${pr.title}" and its part charts? This cannot be undone.`)) purgeProjectMut.mutate(pr.id); }}
                                disabled={purgeProjectMut.isPending}
                                className="icon-btn text-coral-dark hover:bg-coral-soft"
                                aria-label={`Permanently delete ${pr.title}`}
                                title="Delete forever"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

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
              <a
                href="#garment-studio"
                className="btn border border-coral/40 bg-coral-soft px-4 py-2.5 text-[14px] text-coral-dark shadow-[0_3px_0_rgba(229,98,74,0.18)] transition hover:border-coral hover:bg-coral hover:text-white sm:px-5 sm:py-3 sm:text-[15px]"
              >
                <Shirt className="h-4 w-4" />
                Garment Studio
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
        <section
          id="new"
          className={cn(
            'mx-auto w-full scroll-mt-24 px-4 pb-14 sm:scroll-mt-20 sm:px-5 sm:pb-16',
            createMode === 'image' ? 'max-w-[1800px]' : 'max-w-6xl',
          )}
        >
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
            <CreateChartPanel crafts={craftsQuery.data.crafts} onModeChange={setCreateMode} />
          ) : craftsQuery.isError ? (
            <div className="card p-6 text-sm text-coral-dark">
              Could not reach the StitchGrid API. Start it with <code className="font-mono">bun run dev</code> and reload.
            </div>
          ) : (
            <div className="card h-72 animate-pulse bg-cream/60" />
          )}
        </section>

        {/* Garment Studio */}
        <section id="garment-studio" className="mx-auto max-w-6xl scroll-mt-24 px-4 pb-14 sm:scroll-mt-20 sm:px-5 sm:pb-16">
          <div className="card overflow-hidden border-coral/25 bg-gradient-to-br from-cream via-white to-coral-soft/45 p-5 sm:p-7">
            <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0 max-w-xl">
                <span className="pill bg-coral-soft text-coral-dark">
                  <Shirt className="h-3.5 w-3.5" />
                  Beanie, Sweater, Mittens &amp; Free Size
                </span>
                <h2 className="mt-3 font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
                  Garment Studio
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-ink-soft sm:text-[15px]">
                  Create standalone garment projects that mix motifs from any charts in your library, swap colors non-destructively,
                  add background stripe bands, and check live knit previews and yarn weight estimates.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setNewGarmentOpen((v) => !v)}
                  className="btn btn-primary px-4 py-2.5 text-[13.5px] sm:px-5 sm:py-3"
                >
                  <Plus className="h-4 w-4" strokeWidth={2.5} />
                  New garment
                </button>
                {recentCharts[0] && (
                  <Link
                    to="/garment/$chartId"
                    params={{ chartId: recentCharts[0].id }}
                    className="btn btn-outline px-4 py-2.5 text-[13.5px] sm:py-3"
                  >
                    <Shirt className="h-4 w-4" />
                    Fit latest chart
                  </Link>
                )}
              </div>
            </div>

            {newGarmentOpen && (
              <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-coral/30 bg-white/95 p-3">
                <span className="mr-1 text-xs font-semibold text-ink">Choose silhouette:</span>
                {([
                  { id: 'beanie', label: 'Beanie' },
                  { id: 'sweater', label: 'Sweater' },
                  { id: 'mittens', label: 'Mittens' },
                  { id: 'free', label: 'Free size' },
                ] as const).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={createGarmentMut.isPending}
                    onClick={() => createGarmentMut.mutate(opt.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-white px-3 py-1.5 text-xs font-semibold text-ink transition hover:border-coral hover:bg-coral-soft hover:text-coral-dark disabled:opacity-50"
                  >
                    {createGarmentMut.isPending && createGarmentMut.variables === opt.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Shirt className="h-3.5 w-3.5" />
                    )}
                    {opt.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setNewGarmentOpen(false)}
                  className="ml-auto inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-soft hover:bg-paper hover:text-ink"
                  aria-label="Cancel new garment"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
                {createGarmentMut.isError && (
                  <p className="w-full text-xs font-medium text-coral-dark">
                    {(createGarmentMut.error as Error)?.message || 'Could not create garment project.'}
                  </p>
                )}
              </div>
            )}

            {garments.length > 0 && (
              <div className="mt-5 border-t border-line/80 pt-4">
                <div className="mb-2.5 flex items-baseline justify-between gap-2">
                  <span className="text-[11px] font-semibold tracking-[0.1em] text-ink-soft uppercase">
                    Saved garments ({garments.length})
                  </span>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {garments.map((g) => {
                    const isConfirming = confirmDeleteGarmentId === g.id;
                    const typeLabel =
                      g.garment === 'beanie'
                        ? 'Beanie'
                        : g.garment === 'sweater'
                          ? 'Sweater'
                          : g.garment === 'mittens'
                            ? 'Mittens'
                            : 'Free size';
                    return (
                      <div
                        key={g.id}
                        className="group flex items-center justify-between gap-2 rounded-xl border border-line-strong/80 bg-white/95 px-3.5 py-2.5 transition hover:-translate-y-0.5 hover:border-teal/50 hover:bg-white hover:shadow-soft"
                      >
                        <Link
                          to="/garments/$garmentId"
                          params={{ garmentId: g.id }}
                          className="flex min-w-0 flex-1 items-center gap-2.5"
                        >
                          <span
                            className="h-7 w-7 shrink-0 rounded-lg border border-black/15"
                            style={{ backgroundColor: g.baseYarnHex }}
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <div className="truncate text-sm font-semibold text-ink group-hover:text-teal-dark">
                              {g.title}
                            </div>
                            <div className="mt-0.5 truncate text-[11px] text-ink-soft tabular-nums">
                              {typeLabel} · {g.widthCm}×{g.heightCm} cm · {g.motifCount} motif{g.motifCount === 1 ? '' : 's'}
                              {g.stripeCount > 0 ? ` · ${g.stripeCount} band${g.stripeCount === 1 ? '' : 's'}` : ''}
                            </div>
                          </div>
                        </Link>
                        {isConfirming ? (
                          <div className="flex shrink-0 items-center gap-1 text-[10.5px]">
                            <button
                              type="button"
                              disabled={deleteGarmentMut.isPending}
                              onClick={() => deleteGarmentMut.mutate({ id: g.id, version: g.version })}
                              className="rounded bg-coral-dark px-2 py-1 font-semibold text-white hover:opacity-90 disabled:opacity-50"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteGarmentId(null)}
                              className="rounded px-1.5 py-1 font-semibold text-ink-soft hover:bg-paper"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <div className="flex shrink-0 items-center gap-0.5 opacity-100 sm:opacity-0 sm:transition sm:group-hover:opacity-100 sm:focus-within:opacity-100">
                            <button
                              type="button"
                              disabled={duplicateGarmentMut.isPending}
                              onClick={() => duplicateGarmentMut.mutate(g.id)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-soft transition hover:bg-paper hover:text-ink"
                              title="Duplicate garment"
                              aria-label={`Duplicate ${g.title}`}
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteGarmentId(g.id)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-ink-soft transition hover:bg-coral-soft hover:text-coral-dark"
                              title="Delete garment"
                              aria-label={`Delete ${g.title}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {recentCharts.length > 0 && (
              <div className="mt-5 border-t border-line/80 pt-4">
                <div className="mb-2.5 text-[11px] font-semibold tracking-[0.1em] text-ink-soft uppercase">
                  Pick a chart to fit on a garment
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {recentCharts.slice(0, 6).map((chart) => (
                    <Link
                      key={chart.id}
                      to="/garment/$chartId"
                      params={{ chartId: chart.id }}
                      className="group flex items-center justify-between gap-3 rounded-xl border border-line-strong/80 bg-white/90 px-3.5 py-2.5 transition hover:-translate-y-0.5 hover:border-coral/50 hover:bg-white hover:shadow-soft"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-ink group-hover:text-coral-dark">{chart.title}</div>
                        <div className="mt-0.5 text-[11.5px] text-ink-soft">
                          {chart.width}×{chart.height} · {CRAFT_META[chart.craft]?.short ?? chart.craft}
                        </div>
                      </div>
                      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-coral-soft text-coral-dark transition group-hover:bg-coral group-hover:text-white">
                        <Shirt className="h-4 w-4" />
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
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
            <div className="space-y-4">
              {/* Quick search, craft filter chips & sort */}
              <div className="card flex flex-col gap-3 p-3 sm:p-3.5">
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-soft" />
                    <input
                      type="search"
                      value={chartSearch}
                      onChange={(e) => setChartSearch(e.target.value)}
                      placeholder="Search charts by name or craft…"
                      aria-label="Search charts"
                      className="input py-2 pl-9 pr-9 text-xs sm:text-sm"
                    />
                    {chartSearch && (
                      <button
                        type="button"
                        onClick={() => setChartSearch('')}
                        aria-label="Clear search"
                        className="absolute top-1/2 right-2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-ink-soft hover:bg-paper hover:text-ink cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 sm:justify-end">
                    <span className="text-[11px] font-medium text-ink-soft tabular-nums sm:whitespace-nowrap">
                      {hasActiveChartFilter ? `${filteredCharts.length} of ${charts.length}` : `${charts.length} total`}
                    </span>
                    <select
                      value={chartSort}
                      onChange={(e) => setChartSort(e.target.value as 'recent' | 'name' | 'stitches' | 'size')}
                      aria-label="Sort charts"
                      className="rounded-xl border border-line-strong bg-white px-2.5 py-2 text-xs font-semibold text-ink outline-none focus:border-teal focus:ring-2 focus:ring-teal/20 cursor-pointer"
                    >
                      <option value="recent">Recent first</option>
                      <option value="name">Name A–Z</option>
                      <option value="stitches">Most stitches</option>
                      <option value="size">Largest grid</option>
                    </select>
                  </div>
                </div>

                {craftCounts.length > 1 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Filter charts by craft">
                    <button
                      type="button"
                      onClick={() => setChartCraft('all')}
                      aria-pressed={chartCraft === 'all'}
                      className={cn(
                        'inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition cursor-pointer',
                        chartCraft === 'all'
                          ? 'border-forest bg-forest text-cream'
                          : 'border-line bg-white text-ink-soft hover:border-line-strong hover:text-ink',
                      )}
                    >
                      All <span className="opacity-75 tabular-nums">{charts.length}</span>
                    </button>
                    {craftCounts.map(([craftId, count]) => {
                      const meta = CRAFT_META[craftId];
                      const active = chartCraft === craftId;
                      return (
                        <button
                          key={craftId}
                          type="button"
                          onClick={() => setChartCraft(active ? 'all' : craftId)}
                          aria-pressed={active}
                          className={cn(
                            'inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap transition cursor-pointer',
                            active
                              ? 'border-ink bg-ink text-cream'
                              : 'border-line bg-white text-ink-soft hover:border-line-strong hover:text-ink',
                          )}
                        >
                          <span className={cn('h-2 w-2 rounded-full', active ? 'bg-butter' : meta.dotClass)} />
                          {meta.short}
                          <span className="opacity-70 tabular-nums">{count}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {filteredCharts.length === 0 ? (
                <div className="card flex flex-col items-center justify-center border-dashed px-6 py-10 text-center">
                  <p className="font-display text-lg font-semibold text-ink">No matching charts</p>
                  <p className="mt-1 max-w-sm text-xs text-ink-soft">
                    No charts matched your current search or craft filter.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setChartSearch('');
                      setChartCraft('all');
                    }}
                    className="btn btn-outline mt-3 px-3.5 py-2 text-xs"
                  >
                    Clear filters
                  </button>
                </div>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">
                  {filteredCharts.map((chart) => (
                    <ChartCard key={chart.id} chart={chart} />
                  ))}
                </div>
              )}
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
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link to="/features" className="transition hover:text-ink">
              Features guide
            </Link>
            <span aria-hidden="true">·</span>
            <a href="/beanie-design" className="transition hover:text-ink">
              Beanie design
            </a>
            <span aria-hidden="true">·</span>
            <span>Bun · Elysia · Drizzle · SQLite · TanStack · MCP</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
