import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  ExternalLink,
  FlipHorizontal2,
  Keyboard,
  Layers,
  Menu,
  MousePointerClick,
  Palette,
  Play,
  Search,
  SlidersHorizontal,
  Smartphone,
  Wand2,
  X,
} from 'lucide-react';
import { Brand } from '@/components/Brand';
import {
  ContextMenuPlayground,
  LayersStackPlayground,
  PaletteCleanupPlayground,
  SymmetryAndCrosshairPlayground,
} from '@/components/features/FeaturePlaygrounds';
import {
  ResponsivePreviewPlayground,
  SelectionToLayerPlayground,
  ViewOptionsPlayground,
  WandAndFillPlayground,
} from '@/components/features/MorePlaygrounds';
import {
  CATEGORIES,
  FEATURES,
  SHORTCUTS,
  type CategoryId,
  type FeatureEntry,
  type MethodMode,
  type SandboxTab,
  type ShortcutEntry,
} from '@/components/features/featuresData';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

export const Route = createFileRoute('/features')({
  component: FeaturesPage,
});

interface CategoryTheme {
  icon: typeof FlipHorizontal2;
  /** Solid saturated accent for active chips, icon squares, buttons */
  solidBg: string;
  solidText: string;
  /** Soft tinted surface for subtle callouts / headers */
  softBg: string;
  softBorder: string;
  text: string;
  ring: string;
  barBg: string;
}

const CATEGORY_THEME: Record<Exclude<CategoryId, 'all'>, CategoryTheme> = {
  drawing: {
    icon: FlipHorizontal2,
    solidBg: 'bg-teal',
    solidText: 'text-white',
    softBg: 'bg-teal-soft',
    softBorder: 'border-teal/30',
    text: 'text-teal-dark',
    ring: 'ring-teal/30',
    barBg: 'bg-[#22736c]',
  },
  selection: {
    icon: MousePointerClick,
    solidBg: 'bg-coral',
    solidText: 'text-white',
    softBg: 'bg-coral-soft',
    softBorder: 'border-coral/30',
    text: 'text-coral-dark',
    ring: 'ring-coral/30',
    barBg: 'bg-[#e0603c]',
  },
  palette: {
    icon: Palette,
    solidBg: 'bg-[#d49617]',
    solidText: 'text-white',
    softBg: 'bg-butter-soft',
    softBorder: 'border-[#d49617]/35',
    text: 'text-[#7c5506]',
    ring: 'ring-butter/60',
    barBg: 'bg-[#f5c95b]',
  },
  layers: {
    icon: Layers,
    solidBg: 'bg-[#6d59b0]',
    solidText: 'text-white',
    softBg: 'bg-[#efeaf9]',
    softBorder: 'border-[#8d7bc6]/40',
    text: 'text-[#493782]',
    ring: 'ring-[#8d7bc6]/40',
    barBg: 'bg-[#8d7bc6]',
  },
  editor: {
    icon: SlidersHorizontal,
    solidBg: 'bg-forest',
    solidText: 'text-cream',
    softBg: 'bg-[#e3ebe9]',
    softBorder: 'border-forest/20',
    text: 'text-forest',
    ring: 'ring-forest/25',
    barBg: 'bg-[#1d2b2f]',
  },
  mobile: {
    icon: Smartphone,
    solidBg: 'bg-teal-dark',
    solidText: 'text-white',
    softBg: 'bg-[#d9ece7]',
    softBorder: 'border-teal-dark/25',
    text: 'text-teal-dark',
    ring: 'ring-teal/30',
    barBg: 'bg-[#185853]',
  },
};

const SANDBOX_TABS: Array<{
  id: SandboxTab;
  label: string;
  caption: string;
  category: Exclude<CategoryId, 'all'>;
  headerBg: string;
  badgeClass: string;
  icon?: typeof FlipHorizontal2;
}> = [
  {
    id: 'symmetry',
    label: 'Symmetry & guide',
    caption: 'Paint L↔R, T↕B, 4-way',
    category: 'drawing',
    headerBg: 'bg-[#143733]',
    badgeClass: 'bg-teal text-white',
  },
  {
    id: 'context',
    label: 'Right-click menu',
    caption: 'Try live cell actions',
    category: 'selection',
    headerBg: 'bg-[#362019]',
    badgeClass: 'bg-coral text-white',
  },
  {
    id: 'selection-layer',
    label: 'Selection → layer',
    caption: 'Move or copy a box',
    category: 'layers',
    headerBg: 'bg-[#261f3d]',
    badgeClass: 'bg-lilac text-white',
  },
  {
    id: 'wand',
    label: 'Magic wand & fill',
    caption: 'Same, similar & flood',
    category: 'selection',
    headerBg: 'bg-[#3b1f18]',
    badgeClass: 'bg-coral text-white',
    icon: Wand2,
  },
  {
    id: 'palette',
    label: 'Palette cleanup',
    caption: 'Edit, swap, merge & prune',
    category: 'palette',
    headerBg: 'bg-[#3a2e10]',
    badgeClass: 'bg-butter text-ink',
  },
  {
    id: 'layers',
    label: 'Layer stack',
    caption: 'Rename, reorder & flatten',
    category: 'layers',
    headerBg: 'bg-[#261f3d]',
    badgeClass: 'bg-lilac text-white',
  },
  {
    id: 'view',
    label: 'View & rulers',
    caption: 'Grid, symbols & density',
    category: 'editor',
    headerBg: 'bg-[#15282c]',
    badgeClass: 'bg-butter text-ink',
  },
  {
    id: 'responsive',
    label: 'Mobile & tablet',
    caption: 'Preview 3 screen sizes',
    category: 'mobile',
    headerBg: 'bg-[#123c37]',
    badgeClass: 'bg-teal-soft text-teal-dark',
  },
];

type ShortcutGroup = 'All' | ShortcutEntry['group'];
const SHORTCUT_GROUPS: ShortcutGroup[] = ['All', 'Tools', 'Selection', 'View', 'History'];

const SHORTCUT_GROUP_COLOR: Record<ShortcutEntry['group'], string> = {
  Tools: 'text-[#6ce0d3]',
  Selection: 'text-[#ff9c80]',
  View: 'text-butter',
  History: 'text-[#cbbef5]',
};

function FeatureDetailPanel({
  feature,
  onTryLive,
}: {
  feature: FeatureEntry;
  onTryLive: (tab: SandboxTab) => void;
}) {
  const theme = CATEGORY_THEME[feature.category];
  const Icon = theme.icon;

  const availableModes = useMemo(() => {
    const seen = new Set<MethodMode>();
    for (const m of feature.methods) seen.add(m.mode);
    return Array.from(seen);
  }, [feature]);

  const [modeFilter, setModeFilter] = useState<MethodMode | 'All'>('All');

  useEffect(() => {
    setModeFilter('All');
  }, [feature.id]);

  const visibleMethods =
    modeFilter === 'All'
      ? feature.methods
      : feature.methods.filter((m) => m.mode === modeFilter);

  return (
    <div key={feature.id} className="animate-pop">
      {/* Colored top accent header */}
      <div className={cn('h-1.5 w-full rounded-t-2xl', theme.barBg)} aria-hidden="true" />

      <div className="space-y-5 p-5 sm:p-6">
        <div className="flex items-start gap-3.5">
          <div className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-xl shadow-xs', theme.solidBg, theme.solidText)}>
            <Icon className="h-5 w-5" strokeWidth={2.2} />
          </div>
          <div className="min-w-0 flex-1">
            <div className={cn('text-xs font-bold tabular-nums', theme.text)}>
              {feature.number} · {CATEGORIES.find((c) => c.id === feature.category)?.label}
            </div>
            <h3 className="mt-0.5 font-display text-2xl leading-tight font-semibold text-ink sm:text-[26px]">
              {feature.title}
            </h3>
          </div>
        </div>

        <p className="text-[14.5px] leading-relaxed text-ink/80">{feature.summary}</p>

        <div className={cn('rounded-xl border px-3.5 py-2.5 text-xs', theme.softBg, theme.softBorder)}>
          <span className={cn('font-bold', theme.text)}>Where to find it: </span>
          <span className="font-medium text-ink">
            {feature.where.join(' · ')}
          </span>
        </div>

        {/* Mode filter tabs when multiple trigger modes exist */}
        {availableModes.length > 1 && (
          <div className="flex flex-wrap items-center gap-1 rounded-xl bg-paper p-1 border border-line">
            {(['All', ...availableModes] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setModeFilter(m)}
                className={cn(
                  'rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition cursor-pointer',
                  modeFilter === m ? 'bg-ink text-cream shadow-xs' : 'text-ink-soft hover:text-ink',
                )}
              >
                {m === 'All' ? 'All ways' : m}
              </button>
            ))}
          </div>
        )}

        {/* Step-by-step ways to use */}
        <div className="space-y-2.5">
          {visibleMethods.map((method, i) => (
            <div
              key={`${method.mode}-${method.title}-${i}`}
              className="flex gap-3 rounded-xl border border-line bg-paper/45 p-3.5"
            >
              <span
                className={cn(
                  'flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-bold tabular-nums',
                  theme.softBg,
                  theme.text,
                )}
              >
                {i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-[13.5px] font-bold text-ink">{method.title}</span>
                  <span className={cn('text-[11px] font-semibold', theme.text)}>{method.mode}</span>
                </div>
                <p className="mt-1 text-[13.5px] leading-relaxed text-ink-soft">{method.steps}</p>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <p className="max-w-md text-xs font-semibold text-teal-dark">{feature.safetyNote}</p>
          {feature.sandboxTab && (
            <button
              type="button"
              onClick={() => onTryLive(feature.sandboxTab!)}
              className={cn(
                'btn h-9 px-3.5 py-0 text-xs shadow-xs whitespace-nowrap shrink-0 hover:brightness-95 active:translate-y-[1px]',
                theme.solidBg,
                theme.solidText,
              )}
            >
              <Play className="h-3 w-3" /> Try it live
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function FeaturesPage() {
  const [sandboxTab, setSandboxTab] = useState<SandboxTab>('symmetry');
  const [category, setCategory] = useState<CategoryId>('all');
  const [query, setQuery] = useState('');
  const [selectedFeatureId, setSelectedFeatureId] = useState<string>(FEATURES[0]!.id);
  const [shortcutGroup, setShortcutGroup] = useState<ShortcutGroup>('All');
  const [listeningKeys, setListeningKeys] = useState(false);
  const [lastKey, setLastKey] = useState<{ code: string; label: string } | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const sandboxRef = useRef<HTMLElement | null>(null);
  const chartsQuery = useQuery({ queryKey: ['charts'], queryFn: api.listCharts });
  const latestChart = chartsQuery.data?.charts?.[0] ?? null;

  const activeSandboxIndex = Math.max(0, SANDBOX_TABS.findIndex((t) => t.id === sandboxTab));
  const activeSandbox = SANDBOX_TABS[activeSandboxIndex] ?? SANDBOX_TABS[0]!;
  const activeSandboxTheme = CATEGORY_THEME[activeSandbox.category];
  const ActiveSandboxIcon = activeSandbox.icon ?? activeSandboxTheme.icon;

  const stepSandbox = (delta: number) => {
    const nextIdx = (activeSandboxIndex + delta + SANDBOX_TABS.length) % SANDBOX_TABS.length;
    setSandboxTab(SANDBOX_TABS[nextIdx]!.id);
  };

  const categoryCounts = useMemo(() => {
    const counts = new Map<CategoryId, number>([['all', FEATURES.length]]);
    for (const f of FEATURES) {
      counts.set(f.category, (counts.get(f.category) ?? 0) + 1);
    }
    return counts;
  }, []);

  const filteredFeatures = useMemo(() => {
    const q = query.trim().toLowerCase();
    return FEATURES.filter((f) => {
      if (category !== 'all' && f.category !== category) return false;
      if (!q) return true;
      return [
        f.title,
        f.summary,
        ...f.where,
        ...f.methods.map((m) => `${m.mode} ${m.title} ${m.steps}`),
        f.safetyNote,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [category, query]);

  const activeFeature =
    filteredFeatures.find((f) => f.id === selectedFeatureId) ?? filteredFeatures[0] ?? null;

  const filteredShortcuts = useMemo(() => {
    if (shortcutGroup === 'All') return SHORTCUTS;
    return SHORTCUTS.filter((s) => s.group === shortcutGroup);
  }, [shortcutGroup]);

  useEffect(() => {
    if (!listeningKeys) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (['Meta', 'Control', 'Shift', 'Alt'].includes(e.key)) return;
      e.preventDefault();
      const display = e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
      setLastKey({ code: e.code, label: display });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [listeningKeys]);

  const jumpToSandbox = (tab: SandboxTab) => {
    setSandboxTab(tab);
    sandboxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="paper-dots min-h-screen overflow-x-clip">
      {/* Crisp high-contrast Top bar */}
      <header className="sticky top-0 z-30 border-b border-line-strong/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:h-16 sm:gap-8 sm:px-5">
          <Brand hideWordmarkOnTiny />

          <nav className="hidden items-center gap-6 text-sm font-semibold text-ink-soft md:flex">
            <Link to="/" className="whitespace-nowrap shrink-0 transition hover:text-ink">
              Home
            </Link>
            <a href="#sandbox" className="whitespace-nowrap shrink-0 transition hover:text-teal-dark">
              Try it live
            </a>
            <a href="#explorer" className="whitespace-nowrap shrink-0 transition hover:text-coral-dark">
              All features
            </a>
            <a href="#shortcuts" className="whitespace-nowrap shrink-0 transition hover:text-[#493782]">
              Shortcuts
            </a>
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            {latestChart ? (
              <Link
                to="/charts/$chartId"
                params={{ chartId: latestChart.id }}
                className="btn btn-dark px-3.5 py-2 text-[13px] whitespace-nowrap shrink-0"
              >
                Open editor
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.5} />
              </Link>
            ) : (
              <Link to="/" className="btn btn-dark px-3.5 py-2 text-[13px] whitespace-nowrap shrink-0">
                Open studio
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.5} />
              </Link>
            )}
            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              className="icon-btn md:hidden"
              aria-label={mobileNavOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={mobileNavOpen}
            >
              {mobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {mobileNavOpen && (
          <div className="animate-pop absolute inset-x-0 top-full z-40 border-b border-line-strong bg-white p-2 shadow-pop md:hidden">
            <nav className="grid grid-cols-2 gap-1 text-[13px] font-semibold text-ink">
              <Link to="/" onClick={() => setMobileNavOpen(false)} className="rounded-xl px-3 py-2.5 transition hover:bg-paper">
                Home
              </Link>
              <a href="#sandbox" onClick={() => setMobileNavOpen(false)} className="rounded-xl px-3 py-2.5 text-teal-dark transition hover:bg-teal-soft">
                Try it live
              </a>
              <a href="#explorer" onClick={() => setMobileNavOpen(false)} className="rounded-xl px-3 py-2.5 text-coral-dark transition hover:bg-coral-soft">
                All features
              </a>
              <a href="#shortcuts" onClick={() => setMobileNavOpen(false)} className="rounded-xl px-3 py-2.5 text-[#493782] transition hover:bg-[#efeaf9]">
                Shortcuts
              </a>
              <a href="/docs" target="_blank" rel="noreferrer" onClick={() => setMobileNavOpen(false)} className="inline-flex items-center gap-1 rounded-xl px-3 py-2.5 text-ink-soft transition hover:bg-paper">
                API docs <ExternalLink className="h-3 w-3" />
              </a>
            </nav>
          </div>
        )}
      </header>

      <main>
        {/* Split Hero + Color-Coded Interactive Sandbox */}
        <section
          id="sandbox"
          ref={sandboxRef}
          className="mx-auto max-w-6xl scroll-mt-24 px-4 pt-10 pb-16 sm:px-5 sm:pt-14 sm:pb-20"
        >
          <div className="grid gap-8 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:items-stretch lg:gap-12">
            <div className="flex flex-col justify-between gap-8">
              <div>
                <div className="text-xs font-bold tracking-wide text-teal-dark tabular-nums">
                  Feature guide · {FEATURES.length} tools · {SANDBOX_TABS.length} live demos
                </div>
                <h1 className="mt-3 font-display text-[38px] leading-[1.02] font-semibold tracking-[-0.02em] text-ink text-balance sm:text-[52px]">
                  Try{' '}
                  <span className="relative inline-block text-coral italic">
                    every tool
                    <svg
                      className="absolute -bottom-1.5 left-0 h-2.5 w-full text-butter"
                      viewBox="0 0 200 12"
                      preserveAspectRatio="none"
                      aria-hidden="true"
                    >
                      <path d="M2 8 Q 50 1 100 7 T 198 5" fill="none" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" />
                    </svg>
                  </span>{' '}
                  before you stitch a single row.
                </h1>
                <p className="mt-5 max-w-xl text-[15.5px] leading-relaxed text-ink/75 sm:text-[16.5px]">
                  Test live symmetry drawing, right-click menus, palette cleanup, and layer controls right
                  here — then explore every shortcut and mobile flow below.
                </p>

                <div className="mt-6 flex flex-wrap items-center gap-2.5">
                  {latestChart ? (
                    <Link
                      to="/charts/$chartId"
                      params={{ chartId: latestChart.id }}
                      className="btn btn-primary px-5 py-2.5 text-[13.5px]"
                    >
                      Jump to {latestChart.title}
                      <ArrowRight className="h-4 w-4" strokeWidth={2.5} />
                    </Link>
                  ) : (
                    <Link to="/" className="btn btn-primary px-5 py-2.5 text-[13.5px]">
                      Start a new chart
                      <ArrowRight className="h-4 w-4" strokeWidth={2.5} />
                    </Link>
                  )}
                  <a href="#explorer" className="btn btn-outline border-ink/20 bg-white px-4 py-2.5 text-[13.5px] hover:border-ink">
                    Browse all features
                  </a>
                </div>
              </div>

              {/* Distinct color-coded 8-demo switcher */}
              <div className="grid grid-cols-2 gap-2" role="tablist" aria-label="Interactive feature demos">
                {SANDBOX_TABS.map((tab) => {
                  const theme = CATEGORY_THEME[tab.category];
                  const Icon = tab.icon ?? theme.icon;
                  const active = sandboxTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setSandboxTab(tab.id)}
                      className={cn(
                        'flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition cursor-pointer focus-visible:outline-none focus-visible:ring-2',
                        theme.ring,
                        active
                          ? 'border-ink bg-ink text-cream shadow-[0_3px_0_#0a1517]'
                          : 'border-line-strong/70 bg-white text-ink hover:border-ink/40 hover:shadow-xs',
                      )}
                    >
                      <span
                        className={cn(
                          'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition',
                          active ? cn(theme.solidBg, theme.solidText) : cn(theme.softBg, theme.text),
                        )}
                      >
                        <Icon className="h-4 w-4" strokeWidth={2.2} />
                      </span>
                      <div className="min-w-0">
                        <div className={cn('truncate text-[12.5px] font-bold', active ? 'text-cream' : 'text-ink')}>
                          {tab.label}
                        </div>
                        <div className={cn('hidden truncate text-[11px] sm:block', active ? 'text-cream/75' : 'text-ink-soft')}>
                          {tab.caption}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* High-contrast white sandbox stage with dark category header & Prev/Next tour */}
            <div className="flex flex-col overflow-hidden rounded-2xl border border-ink/15 bg-white shadow-[0_18px_40px_-18px_rgba(20,55,51,0.32)]">
              <div className={cn('flex items-center justify-between gap-3 px-5 py-4 transition-colors duration-200', activeSandbox.headerBg)}>
                <div className="flex items-center gap-3 min-w-0">
                  <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', activeSandbox.badgeClass)}>
                    <ActiveSandboxIcon className="h-4 w-4" strokeWidth={2.2} />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-white/70 tabular-nums">
                      Interactive demo {activeSandboxIndex + 1} of {SANDBOX_TABS.length}
                    </div>
                    <h2 className="truncate font-display text-xl font-semibold text-white">
                      {activeSandbox.label}
                    </h2>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => stepSandbox(-1)}
                    aria-label="Previous demo"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/20 bg-white/10 text-white transition hover:bg-white/20 cursor-pointer"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => stepSandbox(1)}
                    aria-label="Next demo"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/20 bg-white/10 text-white transition hover:bg-white/20 cursor-pointer"
                  >
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div key={sandboxTab} className="animate-pop flex-1 p-5 sm:p-6">
                {sandboxTab === 'symmetry' && <SymmetryAndCrosshairPlayground />}
                {sandboxTab === 'context' && <ContextMenuPlayground />}
                {sandboxTab === 'selection-layer' && <SelectionToLayerPlayground />}
                {sandboxTab === 'wand' && <WandAndFillPlayground />}
                {sandboxTab === 'palette' && <PaletteCleanupPlayground />}
                {sandboxTab === 'layers' && <LayersStackPlayground />}
                {sandboxTab === 'view' && <ViewOptionsPlayground />}
                {sandboxTab === 'responsive' && <ResponsivePreviewPlayground />}
              </div>
            </div>
          </div>
        </section>

        {/* Master-Detail Interactive Feature Explorer on soft contrasted band */}
        <section id="explorer" className="border-t border-b border-line-strong/80 bg-[#e8dfd0]/70 scroll-mt-16 py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <div className="text-xs font-bold tracking-wide text-coral-dark">Complete reference</div>
                <h2 className="mt-1 font-display text-3xl font-semibold tracking-tight text-ink sm:text-[38px]">
                  All features &amp; how to use them
                </h2>
                <p className="mt-1.5 max-w-xl text-sm text-ink/75">
                  Pick any feature to see every pointer, menu, keyboard, and mobile way to use it.
                </p>
              </div>

              <label className="relative flex w-full items-center lg:w-72">
                <Search className="pointer-events-none absolute left-3 h-4 w-4 text-ink-soft" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search features, menus, keys…"
                  aria-label="Search features, menus, or keys"
                  className="input h-10 rounded-xl border-line-strong bg-white pl-9 pr-8 py-0 text-xs shadow-xs"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2 rounded p-0.5 text-ink-soft hover:text-ink cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </label>
            </div>

            {/* Color-coded Category Filter Bar */}
            <div className="mt-6 flex flex-wrap items-center gap-1.5">
              {CATEGORIES.map((c) => {
                const active = category === c.id;
                const count = categoryCounts.get(c.id) ?? 0;
                const theme = c.id === 'all' ? null : CATEGORY_THEME[c.id];
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCategory(c.id)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold whitespace-nowrap shrink-0 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40',
                      active
                        ? theme
                          ? cn('border-transparent shadow-xs', theme.solidBg, theme.solidText)
                          : 'border-ink bg-ink text-cream shadow-xs'
                        : 'border-line-strong bg-white text-ink hover:border-ink/40',
                    )}
                  >
                    <span>{c.label}</span>
                    <span className={cn('text-[10.5px] tabular-nums', active ? 'opacity-80' : 'text-ink-soft')}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {filteredFeatures.length === 0 ? (
              <div className="mt-6 rounded-2xl border border-line-strong bg-white p-10 text-center shadow-card">
                <p className="font-display text-xl font-semibold text-ink">No matching features</p>
                <p className="mt-1 text-sm text-ink-soft">Try another search term or switch back to All.</p>
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setCategory('all');
                  }}
                  className="btn btn-dark mt-4 h-9 px-4 py-0 text-xs"
                >
                  Reset filters
                </button>
              </div>
            ) : (
              <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:items-start">
                {/* Left selectable list */}
                <div className="space-y-2">
                  {filteredFeatures.map((feat) => {
                    const selected = activeFeature?.id === feat.id;
                    const theme = CATEGORY_THEME[feat.category];
                    const Icon = theme.icon;
                    return (
                      <div key={feat.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedFeatureId(feat.id)}
                          aria-expanded={selected}
                          className={cn(
                            'flex w-full items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition cursor-pointer focus-visible:outline-none focus-visible:ring-2',
                            theme.ring,
                            selected
                              ? 'border-ink bg-ink text-cream shadow-[0_6px_18px_-8px_rgba(20,55,51,0.45)]'
                              : 'border-line-strong/80 bg-white text-ink hover:border-ink/40 hover:shadow-xs',
                          )}
                        >
                          <span
                            className={cn(
                              'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition',
                              selected ? cn(theme.solidBg, theme.solidText) : cn(theme.softBg, theme.text),
                            )}
                          >
                            <Icon className="h-4 w-4" strokeWidth={2.2} />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline gap-2">
                              <span
                                className={cn(
                                  'text-[11px] font-bold tabular-nums',
                                  selected ? 'text-butter' : theme.text,
                                )}
                              >
                                {feat.number}
                              </span>
                              <span className={cn('truncate text-[14px] font-bold', selected ? 'text-cream' : 'text-ink')}>
                                {feat.title}
                              </span>
                            </div>
                            <div className={cn('mt-0.5 line-clamp-1 text-xs', selected ? 'text-cream/75' : 'text-ink-soft')}>
                              {feat.summary}
                            </div>
                          </div>
                          <ChevronRight
                            className={cn(
                              'h-4 w-4 shrink-0 transition-transform',
                              selected ? 'translate-x-0.5 text-butter rotate-90 lg:rotate-0' : 'text-ink-soft/60',
                            )}
                          />
                        </button>

                        {/* Inline accordion on mobile/tablet */}
                        {selected && (
                          <div className="mt-2 overflow-hidden rounded-2xl border border-ink/15 bg-white shadow-card lg:hidden">
                            <FeatureDetailPanel feature={feat} onTryLive={jumpToSandbox} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Right sticky inspector on desktop */}
                {activeFeature && (
                  <div className="sticky top-20 hidden overflow-hidden rounded-2xl border border-ink/15 bg-white shadow-[0_18px_40px_-18px_rgba(20,55,51,0.3)] lg:block">
                    <FeatureDetailPanel feature={activeFeature} onTryLive={jumpToSandbox} />
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* High-contrast deep Forest dark band: Interactive Keyboard Shortcuts Lab */}
        <section id="shortcuts" className="bg-[#143733] text-cream scroll-mt-14 py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-5">
            <div className="flex flex-col gap-4 border-b border-white/15 pb-6 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <div className="text-xs font-bold tracking-wide text-butter">Fastest way to work</div>
                <h2 className="mt-1 font-display text-3xl font-semibold tracking-tight text-white sm:text-[38px]">
                  Keyboard shortcuts
                </h2>
                <p className="mt-1.5 max-w-xl text-sm text-[#c7d9d3]">
                  Filter by group or turn on key listening and press any key to light up its StitchGrid shortcut.
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setListeningKeys((v) => !v);
                  setLastKey(null);
                }}
                aria-pressed={listeningKeys}
                className={cn(
                  'btn h-10 px-4 py-0 text-xs font-bold whitespace-nowrap shrink-0 transition',
                  listeningKeys
                    ? 'bg-butter text-ink hover:bg-[#fbd77a] shadow-[0_3px_0_#b58719]'
                    : 'bg-coral text-white hover:bg-coral-dark shadow-[0_3px_0_#a53f23]',
                )}
              >
                <Keyboard className="h-4 w-4" />
                {listeningKeys
                  ? lastKey
                    ? `Listening · last key: ${lastKey.label}`
                    : 'Listening… press a key'
                  : 'Test keys live'}
              </button>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-1.5">
              {SHORTCUT_GROUPS.map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setShortcutGroup(g)}
                  className={cn(
                    'rounded-xl border px-3 py-1.5 text-xs font-bold whitespace-nowrap transition cursor-pointer',
                    shortcutGroup === g
                      ? 'border-butter bg-butter text-ink'
                      : 'border-white/15 bg-white/[0.06] text-[#d5e5df] hover:bg-white/[0.12]',
                  )}
                >
                  {g}
                </button>
              ))}
            </div>

            <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filteredShortcuts.map((s) => {
                const matched = Boolean(listeningKeys && lastKey && s.matchCodes?.includes(lastKey.code));
                return (
                  <div
                    key={s.id}
                    className={cn(
                      'flex items-start justify-between gap-3 rounded-2xl border p-4 transition duration-150',
                      matched
                        ? 'border-butter bg-butter text-ink shadow-[0_10px_28px_-10px_rgba(245,201,91,0.55)] scale-[1.02]'
                        : 'border-white/12 bg-white/[0.06] hover:border-white/25 hover:bg-white/[0.09]',
                    )}
                  >
                    <div className="min-w-0">
                      <div className={cn('text-[14px] font-bold', matched ? 'text-ink' : 'text-white')}>
                        {s.label}
                      </div>
                      <p className={cn('mt-1 text-xs leading-relaxed', matched ? 'text-ink/80' : 'text-[#c2d6d0]')}>
                        {s.detail}
                      </p>
                      <div
                        className={cn(
                          'mt-2 text-[11px] font-bold',
                          matched ? 'text-ink/70' : SHORTCUT_GROUP_COLOR[s.group],
                        )}
                      >
                        {s.group}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {s.keys.map((k) => (
                        <kbd
                          key={k}
                          className={cn(
                            'inline-flex min-w-7 items-center justify-center rounded-lg border px-2 py-1 font-mono text-[11.5px] font-bold tabular-nums',
                            matched
                              ? 'border-ink/25 bg-ink text-butter'
                              : 'border-white/20 bg-white text-ink shadow-[0_2px_0_rgba(0,0,0,0.28)]',
                          )}
                        >
                          {k}
                        </kbd>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/10 bg-[#0f2926] text-[#c0d3cd]">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-center text-xs sm:flex-row sm:px-5 sm:py-7 sm:text-left">
          <span className="font-medium text-white/90">StitchGrid — local-first pattern studio.</span>
          <div className="flex items-center gap-3">
            <Link to="/" className="transition hover:text-butter">
              Home
            </Link>
            <span aria-hidden="true" className="text-white/30">·</span>
            <a href="/docs" target="_blank" rel="noreferrer" className="transition hover:text-butter">
              API docs
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
