import { Suspense, lazy, useEffect, useMemo, useState, type ComponentType } from 'react';
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  Bot,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Grid3x3,
  Layers,
  Loader2,
  LogOut,
  Menu,
  Plus,
  Search,
  Shirt,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type { CraftId, GarmentType } from '@stitchgrid/core';
import { Brand } from '@/components/Brand';
import { DevicePairDialog } from '@/components/DevicePairDialog';
import type { CreateChartMode } from '@/components/CreateChartPanel';
import { ChartCard } from '@/components/ChartCard';
import { ProjectCard } from '@/components/ProjectCard';
import { ProjectGroupDialog, type ProjectGroupSelection } from '@/components/ProjectGroupDialog';
import { api, garmentRenderUrl } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { CRAFT_META, cn } from '@/lib/utils';

function lazyWithChunkRecovery<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(async () => {
    try {
      return await load();
    } catch (error) {
      try {
        const key = 'stitchgrid:chunk-reload-at';
        const lastReload = Number(window.sessionStorage.getItem(key) ?? '0');
        if (!Number.isFinite(lastReload) || Date.now() - lastReload > 15_000) {
          window.sessionStorage.setItem(key, String(Date.now()));
          window.location.reload();
          return await new Promise<{ default: T }>(() => {});
        }
      } catch {
        /* ignore storage access errors */
      }
      throw error;
    }
  });
}

const CreateChartPanel = lazyWithChunkRecovery(() =>
  import('@/components/CreateChartPanel').then((m) => ({ default: m.CreateChartPanel })),
);
const LandingHomeView = lazyWithChunkRecovery(() =>
  import('@/components/LandingHomeView').then((m) => ({ default: m.LandingHomeView })),
);

type HomeViewParam = 'home' | 'studio';

export const Route = createFileRoute('/')({
  validateSearch: (search: Record<string, unknown>): { view?: HomeViewParam } => {
    if (search.view === 'home' || search.view === 'studio') return { view: search.view };
    return {};
  },
  component: HomePage,
});

const CHARTS_PER_PAGE = 6;

function getPaginationItems(current: number, total: number): Array<number | 'ellipsis-start' | 'ellipsis-end'> {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const items: Array<number | 'ellipsis-start' | 'ellipsis-end'> = [1];
  if (current > 4) items.push('ellipsis-start');
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  for (let p = start; p <= end; p++) items.push(p);
  if (current < total - 3) items.push('ellipsis-end');
  items.push(total);
  return items;
}

const GARMENT_OPTIONS: ReadonlyArray<{ id: GarmentType; label: string; detail: string }> = [
  { id: 'beanie', label: 'Beanie', detail: 'Crown shaping & brim ribbing' },
  { id: 'sweater', label: 'Sweater', detail: 'Body + sleeve panels & shaping' },
  { id: 'cardigan', label: 'Cardigan', detail: 'Open-front constructions & ribbing' },
  { id: 'mittens', label: 'Mittens', detail: 'Paired cuff, hand & thumb' },
  { id: 'free', label: 'Free size', detail: 'Custom dimensions & gauge' },
];

function HomePage() {
  const { user, authEnabled, logout } = useAuth();
  const { view } = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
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
  const [chartPage, setChartPage] = useState(1);
  const [showCreateChart, setShowCreateChart] = useState(false);
  const [createSessionKey, setCreateSessionKey] = useState(0);
  const [createMode, setCreateMode] = useState<CreateChartMode>('blank');
  const [newGarmentModalOpen, setNewGarmentModalOpen] = useState(false);
  const [newProjectModalOpen, setNewProjectModalOpen] = useState(false);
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

  const createGarmentMut = useMutation({
    mutationFn: (garment: GarmentType) => api.createGarment({ garment }),
    onSuccess: (created) => {
      setNewGarmentModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['garments'] });
      void navigate({ to: '/garments/$garmentId', params: { garmentId: created.id } });
    },
  });

  const createProjectMut = useMutation({
    mutationFn: (selection: ProjectGroupSelection) =>
      api.createProject({
        title: selection.title || undefined,
        parts: selection.chartIds.map((chartId) => ({ chartId })),
        garmentIds: selection.garmentIds,
      }),
    onSuccess: (created) => {
      setNewProjectModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['projects'] });
      void navigate({ to: '/projects/$projectId', params: { projectId: created.id } });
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

  useEffect(() => {
    setChartPage(1);
  }, [chartSearch, chartCraft, chartSort]);

  const chartTotalPages = Math.max(1, Math.ceil(filteredCharts.length / CHARTS_PER_PAGE));
  const safeChartPage = Math.min(chartPage, chartTotalPages);
  const pagedCharts = useMemo(() => {
    const start = (safeChartPage - 1) * CHARTS_PER_PAGE;
    return filteredCharts.slice(start, start + CHARTS_PER_PAGE);
  }, [filteredCharts, safeChartPage]);
  const chartPageItems = useMemo(
    () => getPaginationItems(safeChartPage, chartTotalPages),
    [safeChartPage, chartTotalPages],
  );

  const openNewGarmentModal = () => {
    closeMobileNav();
    setNewGarmentModalOpen(true);
  };

  const openNewProjectModal = () => {
    closeMobileNav();
    createProjectMut.reset();
    setNewProjectModalOpen(true);
  };

  const openNewChart = (mode: CreateChartMode = 'blank') => {
    closeMobileNav();
    setCreateMode(mode);
    setShowCreateChart(true);
    setCreateSessionKey((k) => k + 1);
    const scrollToCreate = () => {
      window.setTimeout(() => {
        document.getElementById('new-chart-create')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
    };
    if (view === 'home') {
      void navigate({ to: '/', search: {} }).then(scrollToCreate);
      return;
    }
    scrollToCreate();
  };

  const closeNewChart = () => {
    setShowCreateChart(false);
  };

  const newGarmentModal = newGarmentModalOpen && (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="New garment"
      onClick={(e) => {
        if (e.target === e.currentTarget) setNewGarmentModalOpen(false);
      }}
    >
      <div className="animate-pop card w-full max-w-md overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-ink">New garment</h2>
            <p className="text-xs text-ink-soft">Choose a silhouette to launch in Garment Studio.</p>
          </div>
          <button
            type="button"
            onClick={() => setNewGarmentModalOpen(false)}
            className="icon-btn"
            aria-label="Close new garment dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="grid grid-cols-1 gap-2 p-5 sm:grid-cols-2">
          {GARMENT_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              disabled={createGarmentMut.isPending}
              onClick={() => createGarmentMut.mutate(opt.id)}
              className="group flex flex-col items-start gap-1 rounded-xl border border-line-strong bg-white p-3.5 text-left transition hover:-translate-y-0.5 hover:border-coral hover:bg-coral-soft/60 disabled:opacity-50"
            >
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-coral-soft text-coral-dark transition group-hover:bg-coral group-hover:text-white">
                {createGarmentMut.isPending && createGarmentMut.variables === opt.id ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Shirt className="h-4 w-4" />
                )}
              </span>
              <span className="mt-1 text-sm font-semibold text-ink">{opt.label}</span>
              <span className="text-[11px] leading-snug text-ink-soft">{opt.detail}</span>
            </button>
          ))}
        </div>
        {createGarmentMut.isError && (
          <p role="alert" className="mx-5 mb-4 rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">
            {(createGarmentMut.error as Error)?.message || 'Could not create garment project.'}
          </p>
        )}
      </div>
    </div>
  );

  const newProjectDialog = (
    <ProjectGroupDialog
      open={newProjectModalOpen}
      onClose={() => setNewProjectModalOpen(false)}
      charts={charts}
      garments={garments}
      projects={projects}
      pending={createProjectMut.isPending}
      error={createProjectMut.isError ? (createProjectMut.error as Error)?.message || 'Could not create project.' : null}
      onCreate={(selection) => createProjectMut.mutate(selection)}
    />
  );

  // Segregated Homepage view when opened via /?view=home
  if (view === 'home') {
    return (
      <>
        <DevicePairDialog open={Boolean(pairCode)} code={pairCode} onClose={closePairDialog} />
        <Suspense
          fallback={
            <div className="paper-dots flex min-h-screen items-center justify-center px-5">
              <div className="inline-flex items-center gap-2 text-sm font-medium text-ink-soft">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading overview…
              </div>
            </div>
          }
        >
          <LandingHomeView
            mode="authenticated"
            userName={authEnabled ? user.name || 'Profile' : 'Profile'}
            onOpenStudio={() => void navigate({ to: '/', search: {} })}
            onNewGarment={openNewGarmentModal}
            onNewChart={() => openNewChart('blank')}
          />
        </Suspense>
        {newGarmentModal}
        {newProjectDialog}
      </>
    );
  }

  return (
    <div className="paper-dots min-h-screen overflow-x-clip">
      {/* Logged-in Studio Header */}
      <header className="sticky top-0 z-30 border-b border-line-strong/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:h-16 sm:gap-6 sm:px-5">
          <Brand hideWordmarkOnTiny />

          <nav className="hidden items-center gap-5 text-sm font-semibold text-ink-soft md:flex" aria-label="Studio">
            <a href="#projects" className="whitespace-nowrap shrink-0 transition hover:text-ink">
              Projects{projects.length > 0 ? ` (${projects.length})` : ''}
            </a>
            <a href="#garment-studio" className="whitespace-nowrap shrink-0 transition hover:text-coral-dark">
              Garments{garments.length > 0 ? ` (${garments.length})` : ''}
            </a>
            <a href="#charts" className="whitespace-nowrap shrink-0 transition hover:text-ink">
              Charts{charts.length > 0 ? ` (${charts.length})` : ''}
            </a>
            <Link to="/features" className="whitespace-nowrap shrink-0 transition hover:text-teal-dark">
              Features
            </Link>
            <Link to="/profile" search={{ section: 'agents' }} className="whitespace-nowrap shrink-0 transition hover:text-ink">
              Agents &amp; MCP
            </Link>
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <div className="hidden items-center gap-1.5 md:flex">
              <Link
                to="/profile"
                className="btn btn-outline max-w-[150px] px-3 py-2 text-[13px] whitespace-nowrap shrink-0"
                title={authEnabled ? `Profile, API keys & Trash (${user.email})` : 'Profile, Trash & studio overview'}
              >
                <User className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{authEnabled ? user.name || 'Profile' : 'Profile'}</span>
              </Link>
              {authEnabled && (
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
              )}
            </div>
            <button
              type="button"
              onClick={openNewGarmentModal}
              className="hidden btn border border-coral/40 bg-coral-soft px-3 py-2 text-[13px] text-coral-dark hover:border-coral hover:bg-coral hover:text-white whitespace-nowrap shrink-0 sm:inline-flex"
            >
              <Shirt className="h-3.5 w-3.5" />
              <span>New garment</span>
            </button>
            <a
              href="#charts"
              onClick={(e) => {
                e.preventDefault();
                openNewChart('blank');
              }}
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
              <button
                type="button"
                onClick={openNewGarmentModal}
                className="rounded-xl px-3 py-2.5 text-left text-coral-dark transition hover:bg-coral-soft"
              >
                New garment
              </button>
              <a href="#projects" onClick={closeMobileNav} className="rounded-xl px-3 py-2.5 transition hover:bg-paper">
                Projects
              </a>
              <a href="#garment-studio" onClick={closeMobileNav} className="rounded-xl px-3 py-2.5 transition hover:bg-paper">
                Garment Studio
              </a>
              <a href="#charts" onClick={closeMobileNav} className="rounded-xl px-3 py-2.5 transition hover:bg-paper">
                Charts{charts.length > 0 ? ` (${charts.length})` : ''}
              </a>
              <Link to="/features" onClick={closeMobileNav} className="rounded-xl px-3 py-2.5 text-teal-dark transition hover:bg-teal-soft">
                Features
              </Link>
              <Link to="/profile" search={{ section: 'agents' }} onClick={closeMobileNav} className="rounded-xl px-3 py-2.5 transition hover:bg-paper">
                Agents &amp; MCP
              </Link>
              <Link to="/profile" search={{ section: 'trash' }} onClick={closeMobileNav} className="rounded-xl px-3 py-2.5 text-ink-soft transition hover:bg-paper">
                Trash
              </Link>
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
            <div className="mt-2 flex items-center justify-between gap-2 border-t border-line px-1 pt-2">
              <Link
                to="/profile"
                onClick={closeMobileNav}
                className="btn btn-outline min-w-0 flex-1 justify-start truncate px-3 py-1.5 text-xs"
              >
                <User className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{authEnabled ? user.name || user.email : 'Profile'}</span>
              </Link>
              {authEnabled && (
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  disabled={signingOut}
                  className="btn btn-outline px-3 py-1.5 text-xs shrink-0"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </button>
              )}
            </div>
          </div>
        )}
      </header>

      <DevicePairDialog open={Boolean(pairCode)} code={pairCode} onClose={closePairDialog} />
      {newGarmentModal}
      {newProjectDialog}

      <main>
        {/* Focused Workspace Header */}
        <section className="mx-auto max-w-6xl px-4 pt-8 pb-8 sm:px-5 sm:pt-10 sm:pb-10">
          <div className="flex flex-col gap-5 border-b border-line pb-7 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0">
              <span className="pill bg-teal-soft text-teal-dark">
                <Sparkles className="h-3 w-3" />
                {authEnabled ? 'Your workspace' : 'Local studio'}
              </span>
              <h1 className="mt-2.5 font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
                {authEnabled && user.name ? `Welcome back, ${user.name}` : 'Your StitchGrid studio'}
              </h1>
              <p className="mt-1.5 max-w-xl text-sm text-ink-soft">
                Pick up a saved chart or garment, start a new pattern from scratch or image, or jump straight into your connected agent settings.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="mr-1 hidden items-center gap-3 rounded-xl border border-line bg-cream px-3.5 py-2 text-xs text-ink-soft tabular-nums sm:flex">
                <span>
                  <strong className="font-semibold text-ink">{projects.length}</strong> project{projects.length === 1 ? '' : 's'}
                </span>
                <span aria-hidden="true" className="h-3 w-px bg-line" />
                <span>
                  <strong className="font-semibold text-ink">{garments.length}</strong> garment{garments.length === 1 ? '' : 's'}
                </span>
                <span aria-hidden="true" className="h-3 w-px bg-line" />
                <span>
                  <strong className="font-semibold text-ink">{charts.length}</strong> chart{charts.length === 1 ? '' : 's'}
                </span>
              </div>
              <Link to="/profile" search={{ section: 'trash' }} className="btn btn-outline px-3 py-2 text-xs">
                <Trash2 className="h-3.5 w-3.5" />
                Trash
              </Link>
              <Link to="/profile" search={{ section: 'agents' }} className="btn btn-outline px-3 py-2 text-xs">
                <Bot className="h-3.5 w-3.5" />
                Agents &amp; MCP
              </Link>
            </div>
          </div>
        </section>

        {/* Projects */}
        <section id="projects" className="mx-auto max-w-6xl scroll-mt-24 px-4 pb-12 sm:scroll-mt-20 sm:px-5 sm:pb-14">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3 sm:mb-6">
            <div>
              <div className="text-[11px] font-semibold tracking-[0.12em] text-coral uppercase">Group your work</div>
              <h2 className="mt-1 flex items-center gap-3 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
                Your projects
                {projects.length > 0 && (
                  <span className="rounded-full bg-ink px-2.5 py-0.5 text-sm font-bold text-cream">{projects.length}</span>
                )}
              </h2>
            </div>
            <div className="flex flex-col items-start gap-2.5 sm:items-end">
              <p className="max-w-md text-sm leading-relaxed text-ink-soft">
                Group charts and garments into projects — from multi-gauge mockups to a whole outfit or collection — with separate, editable
                charts on a composite canvas.
              </p>
              <button type="button" onClick={openNewProjectModal} className="btn btn-primary px-4 py-2.5 text-[13px]">
                <Plus className="h-4 w-4" strokeWidth={2.5} />
                New project
              </button>
            </div>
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
                    Create a project to group existing charts and/or garments, or choose{' '}
                    <strong className="font-semibold text-ink">Multi-part import</strong> to split a mockup into a composite project.
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-center gap-2">
                <button type="button" onClick={openNewProjectModal} className="btn btn-primary px-4 py-2.5 text-[13px]">
                  <Plus className="h-4 w-4" strokeWidth={2.5} />
                  New project
                </button>
                <button
                  type="button"
                  onClick={() => openNewChart('project')}
                  className="btn btn-outline px-4 py-2.5 text-[13px]"
                >
                  Import a mockup
                </button>
              </div>
            </div>
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {projects.map((project) => (
                <ProjectCard key={project.id} project={project} />
              ))}
            </div>
          )}
        </section>

        {/* Garment Studio */}
        <section id="garment-studio" className="mx-auto max-w-6xl scroll-mt-24 px-4 pb-12 sm:scroll-mt-20 sm:px-5 sm:pb-14">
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
                  Mix motifs from any chart in your library, swap colors non-destructively, add stripe bands, and check live knit previews and yarn weight estimates.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={openNewGarmentModal}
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

            {garments.length > 0 && (
              <div className="mt-5 border-t border-line/80 pt-4">
                <div className="mb-2.5 flex items-baseline justify-between gap-2">
                  <span className="text-[11px] font-semibold tracking-[0.1em] text-ink-soft uppercase">
                    Saved garments ({garments.length})
                  </span>
                </div>
                <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                  {garments.map((g) => {
                    const isConfirming = confirmDeleteGarmentId === g.id;
                    const typeLabel =
                      g.garment === 'beanie'
                        ? 'Beanie'
                        : g.garment === 'sweater'
                          ? 'Sweater'
                          : g.garment === 'cardigan'
                            ? 'Cardigan'
                            : g.garment === 'mittens'
                              ? 'Mittens'
                              : 'Free size';
                    return (
                      <article
                        key={g.id}
                        className="group relative overflow-hidden rounded-2xl border border-line-strong/80 bg-white/95 transition-all duration-200 hover:-translate-y-0.5 hover:border-teal/50 hover:bg-white hover:shadow-pop"
                      >
                        <Link
                          to="/garments/$garmentId"
                          params={{ garmentId: g.id }}
                          className="block focus:outline-none"
                        >
                          <div className="editor-bg relative flex h-36 items-center justify-center overflow-hidden border-b border-line/80 p-3">
                            <GarmentThumb
                              id={g.id}
                              version={g.version}
                              title={g.title}
                              baseYarnHex={g.baseYarnHex}
                            />
                            <span
                              className="absolute bottom-2 left-2.5 inline-flex items-center gap-1.5 rounded-full border border-black/10 bg-cream/90 px-2 py-0.5 text-[10px] font-semibold text-ink-soft backdrop-blur"
                              title={`Base yarn ${g.baseYarnHex}`}
                            >
                              <span
                                className="h-2.5 w-2.5 rounded-full border border-black/15"
                                style={{ backgroundColor: g.baseYarnHex }}
                                aria-hidden="true"
                              />
                              {typeLabel}
                            </span>
                          </div>
                          <div className="flex items-start justify-between gap-2 px-3.5 py-3">
                            <div className="min-w-0">
                              <div className="truncate font-display text-[17px] leading-snug font-semibold text-ink group-hover:text-teal-dark">
                                {g.title}
                              </div>
                              <div className="mt-0.5 truncate text-[11px] text-ink-soft tabular-nums">
                                {g.widthCm}×{g.heightCm} cm · {g.motifCount} motif{g.motifCount === 1 ? '' : 's'}
                                {g.stripeCount > 0 ? ` · ${g.stripeCount} band${g.stripeCount === 1 ? '' : 's'}` : ''}
                              </div>
                            </div>
                            <span className="mt-0.5 shrink-0 rounded-full bg-ink/5 px-2 py-0.5 text-[10px] font-medium text-ink-soft tabular-nums">
                              v{g.version}
                            </span>
                          </div>
                        </Link>
                        <div className="absolute top-2 right-2">
                          {isConfirming ? (
                            <div className="animate-pop flex items-center gap-1 rounded-xl border border-line bg-cream/95 p-1 text-[10.5px] shadow-soft backdrop-blur">
                              <button
                                type="button"
                                disabled={deleteGarmentMut.isPending}
                                onClick={() => deleteGarmentMut.mutate({ id: g.id, version: g.version })}
                                className="rounded-lg bg-coral-dark px-2 py-1 font-semibold text-white hover:opacity-90 disabled:opacity-50"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteGarmentId(null)}
                                className="rounded-lg px-1.5 py-1 font-semibold text-ink-soft hover:bg-paper"
                              >
                                No
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1 rounded-xl border border-line/80 bg-cream/90 p-0.5 opacity-100 shadow-soft backdrop-blur sm:opacity-0 sm:transition sm:group-hover:opacity-100 sm:focus-within:opacity-100">
                              <button
                                type="button"
                                disabled={duplicateGarmentMut.isPending}
                                onClick={() => duplicateGarmentMut.mutate(g.id)}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-ink-soft transition hover:bg-white hover:text-ink"
                                title="Duplicate garment"
                                aria-label={`Duplicate ${g.title}`}
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteGarmentId(g.id)}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-ink-soft transition hover:bg-coral-soft hover:text-coral-dark"
                                title="Delete garment"
                                aria-label={`Delete ${g.title}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      </article>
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

        {/* Charts */}
        <section
          id="charts"
          className={cn(
            'mx-auto w-full scroll-mt-24 px-4 pb-16 sm:scroll-mt-20 sm:px-5 sm:pb-20',
            showCreateChart && createMode === 'image' ? 'max-w-[1800px]' : 'max-w-6xl',
          )}
        >
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3 sm:mb-6">
            <div>
              <div className="text-[11px] font-semibold tracking-[0.12em] text-teal uppercase">Your library</div>
              <h2 className="mt-1 flex items-center gap-3 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
                Your charts
                {charts.length > 0 && (
                  <span className="rounded-full bg-ink px-2.5 py-0.5 text-sm font-bold text-cream">{charts.length}</span>
                )}
              </h2>
            </div>
            <div className="flex flex-col items-start gap-2.5 sm:items-end">
              <p className="max-w-sm text-sm leading-relaxed text-ink-soft">
                Charts created here and by your agents over MCP all live in the same place.
              </p>
              <button
                type="button"
                onClick={() => (showCreateChart ? closeNewChart() : openNewChart('blank'))}
                aria-expanded={showCreateChart}
                aria-controls="new-chart-create"
                className={cn(
                  'btn px-4 py-2.5 text-[13.5px]',
                  showCreateChart ? 'btn-outline' : 'btn-primary',
                )}
              >
                {showCreateChart ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" strokeWidth={2.5} />}
                {showCreateChart ? 'Close new chart' : 'New chart'}
              </button>
            </div>
          </div>

          {showCreateChart && (
            <div id="new-chart-create" className="mb-6 scroll-mt-24 sm:scroll-mt-20">
              <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <div className="text-[11px] font-semibold tracking-[0.12em] text-coral uppercase">Start creating</div>
                  <h3 className="mt-1 font-display text-2xl font-semibold tracking-tight sm:text-3xl">Start a new chart</h3>
                  <p className="mt-1 max-w-xl text-sm leading-relaxed text-ink-soft">
                    Pick a craft and draw from scratch — or upload a mockup image and let StitchGrid extract the grid, palette and empty background for you.
                  </p>
                </div>
              </div>
              {craftsQuery.data ? (
                <Suspense fallback={<div className="card h-72 animate-pulse bg-cream/60" />}>
                  <CreateChartPanel
                    key={createSessionKey}
                    crafts={craftsQuery.data.crafts}
                    initialMode={createMode}
                    onModeChange={setCreateMode}
                  />
                </Suspense>
              ) : craftsQuery.isError ? (
                <div className="card p-6 text-sm text-coral-dark">
                  Could not reach the StitchGrid API. Start it with <code className="font-mono">bun run dev</code> and reload.
                </div>
              ) : (
                <div className="card h-72 animate-pulse bg-cream/60" />
              )}
            </div>
          )}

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
                The web app is up, but the API on port 3001 didn’t answer. Start both with{' '}
                <code className="rounded bg-ink/5 px-1.5 py-0.5 font-mono text-xs">bun run dev</code>.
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
                Create your first chart — or connect your agent over MCP and ask it to draw something.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                <button type="button" onClick={() => openNewChart('blank')} className="btn btn-primary">
                  Create a chart
                </button>
                <Link to="/profile" search={{ section: 'agents' }} className="btn btn-outline">
                  <Bot className="h-4 w-4" />
                  Agent setup
                </Link>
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
                  <p className="mt-1 max-w-sm text-xs text-ink-soft">No charts matched your current search or craft filter.</p>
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
                <>
                  <div className="grid gap-4 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">
                    {pagedCharts.map((chart) => (
                      <ChartCard key={chart.id} chart={chart} />
                    ))}
                  </div>

                  {chartTotalPages > 1 && (
                    <nav
                      aria-label="Charts pagination"
                      className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-line bg-white/80 px-3.5 py-3 sm:flex-row"
                    >
                      <p className="text-xs text-ink-soft tabular-nums">
                        Showing{' '}
                        <strong className="font-semibold text-ink">
                          {(safeChartPage - 1) * CHARTS_PER_PAGE + 1}–{Math.min(safeChartPage * CHARTS_PER_PAGE, filteredCharts.length)}
                        </strong>{' '}
                        of <strong className="font-semibold text-ink">{filteredCharts.length}</strong> chart
                        {filteredCharts.length === 1 ? '' : 's'}
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-1">
                        <button
                          type="button"
                          onClick={() => setChartPage(Math.max(1, safeChartPage - 1))}
                          disabled={safeChartPage === 1}
                          aria-label="Previous page"
                          className="btn btn-outline px-2.5 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                          Prev
                        </button>
                        {chartPageItems.map((item, index) =>
                          typeof item === 'number' ? (
                            <button
                              key={item}
                              type="button"
                              onClick={() => setChartPage(item)}
                              aria-label={`Page ${item}`}
                              aria-current={item === safeChartPage ? 'page' : undefined}
                              className={cn(
                                'inline-flex h-8 min-w-8 items-center justify-center rounded-lg border px-2 text-xs font-semibold tabular-nums transition cursor-pointer',
                                item === safeChartPage
                                  ? 'border-ink bg-ink text-cream'
                                  : 'border-line bg-white text-ink-soft hover:border-line-strong hover:text-ink',
                              )}
                            >
                              {item}
                            </button>
                          ) : (
                            <span key={`${item}-${index}`} aria-hidden="true" className="px-1 text-xs text-ink-soft">
                              …
                            </span>
                          ),
                        )}
                        <button
                          type="button"
                          onClick={() => setChartPage(Math.min(chartTotalPages, safeChartPage + 1))}
                          disabled={safeChartPage === chartTotalPages}
                          aria-label="Next page"
                          className="btn btn-outline px-2.5 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          Next
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </nav>
                  )}
                </>
              )}
            </div>
          )}
        </section>
      </main>

      <footer className="border-t border-line/70">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-center text-xs text-ink-soft sm:flex-row sm:px-5 sm:py-7 sm:text-left">
          <span>StitchGrid — local-first pattern &amp; garment studio.</span>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link to="/profile" search={{ section: 'agents' }} className="transition hover:text-ink">
              Agents &amp; MCP
            </Link>
            <span aria-hidden="true">·</span>
            <Link to="/features" className="transition hover:text-ink">
              Features guide
            </Link>
            <span aria-hidden="true">·</span>
            <Link to="/profile" search={{ section: 'trash' }} className="transition hover:text-ink">
              Trash
            </Link>
            <span aria-hidden="true">·</span>
            <a href="/beanie-design" className="transition hover:text-ink">
              Beanie design
            </a>
            <span aria-hidden="true">·</span>
            <a href="/docs" target="_blank" rel="noreferrer" className="transition hover:text-ink">
              API docs
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}

function GarmentThumb({
  id,
  version,
  title,
  baseYarnHex,
}: {
  id: string;
  version: number;
  title: string;
  baseYarnHex: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className="flex h-20 w-20 items-center justify-center rounded-2xl border border-black/10 shadow-soft"
        style={{ backgroundColor: baseYarnHex }}
        aria-hidden="true"
      >
        <Shirt className="h-9 w-9 text-white/85 drop-shadow-[0_1px_2px_rgba(0,0,0,0.28)]" />
      </div>
    );
  }

  return (
    <img
      src={garmentRenderUrl(id, {
        format: 'svg',
        view: 'mockup',
        width: 420,
        grid: false,
        numbers: false,
        legend: false,
        title: false,
        v: version,
      })}
      alt={`Preview of ${title}`}
      loading="lazy"
      onError={() => setFailed(true)}
      className="max-h-full max-w-full rounded-md object-contain drop-shadow-[0_6px_10px_rgba(29,43,47,0.16)] transition-transform duration-200 group-hover:scale-[1.04]"
    />
  );
}

