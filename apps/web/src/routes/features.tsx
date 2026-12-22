import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, createFileRoute } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import {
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

const SANDBOX_TABS: Array<{
  id: SandboxTab;
  label: string;
  caption: string;
  icon: typeof FlipHorizontal2;
}> = [
  { id: 'symmetry', label: 'Symmetry & guide', caption: 'Paint L↔R, T↕B, or 4-way', icon: FlipHorizontal2 },
  { id: 'context', label: 'Right-click menu', caption: 'Try live cell actions', icon: MousePointerClick },
  { id: 'palette', label: 'Palette cleanup', caption: 'Edit, swap, merge & prune', icon: Palette },
  { id: 'layers', label: 'Layer stack', caption: 'Rename, reorder & flatten', icon: Layers },
];

type ShortcutGroup = 'All' | ShortcutEntry['group'];
const SHORTCUT_GROUPS: ShortcutGroup[] = ['All', 'Tools', 'Selection', 'View', 'History'];

function FeatureDetailPanel({
  feature,
  onTryLive,
}: {
  feature: FeatureEntry;
  onTryLive: (tab: SandboxTab) => void;
}) {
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
    <div key={feature.id} className="animate-pop space-y-5">
      <div>
        <div className="text-xs font-semibold text-coral tabular-nums">
          {feature.number} · {CATEGORIES.find((c) => c.id === feature.category)?.label}
        </div>
        <h3 className="mt-1.5 font-display text-2xl leading-tight font-semibold text-ink sm:text-[26px]">
          {feature.title}
        </h3>
        <p className="mt-2 text-[14.5px] leading-relaxed text-ink-soft">{feature.summary}</p>
        <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-soft">
          <span className="font-semibold text-ink">Where:</span>
          {feature.where.map((w, i) => (
            <span key={w} className="inline-flex items-center gap-2">
              {i > 0 && <span aria-hidden="true">·</span>}
              <span>{w}</span>
            </span>
          ))}
        </div>
      </div>

      {/* Mode filter tabs when multiple trigger modes exist */}
      {availableModes.length > 1 && (
        <div className="flex flex-wrap items-center gap-1 rounded-xl bg-ink/[0.045] p-1">
          {(['All', ...availableModes] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setModeFilter(m)}
              className={cn(
                'rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition cursor-pointer',
                modeFilter === m ? 'bg-cream text-ink shadow-xs' : 'text-ink-soft hover:text-ink',
              )}
            >
              {m === 'All' ? 'All ways' : m}
            </button>
          ))}
        </div>
      )}

      {/* Step-by-step ways to use */}
      <div className="divide-y divide-line/80 border-t border-b border-line/80">
        {visibleMethods.map((method, i) => (
          <div key={`${method.mode}-${method.title}-${i}`} className="py-3.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-[13.5px] font-semibold text-ink">{method.title}</span>
              <span className="text-[11px] font-medium text-ink-soft">{method.mode}</span>
            </div>
            <p className="mt-1 text-[13.5px] leading-relaxed text-ink-soft">{method.steps}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-md text-xs font-medium text-teal-dark">{feature.safetyNote}</p>
        {feature.sandboxTab && (
          <button
            type="button"
            onClick={() => onTryLive(feature.sandboxTab!)}
            className="btn btn-dark h-8 px-3 py-0 text-xs shadow-[0_2px_0_#0a1517] whitespace-nowrap shrink-0"
          >
            <Play className="h-3 w-3" /> Try it live
          </button>
        )}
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
      {/* Top bar: clean 3-zone contract */}
      <header className="sticky top-0 z-30 border-b border-line/70 bg-paper/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:h-16 sm:gap-8 sm:px-5">
          <Brand hideWordmarkOnTiny />

          <nav className="hidden items-center gap-6 text-sm font-medium text-ink-soft md:flex">
            <Link to="/" className="whitespace-nowrap shrink-0 transition hover:text-ink">
              Home
            </Link>
            <a href="#sandbox" className="whitespace-nowrap shrink-0 transition hover:text-ink">
              Try it live
            </a>
            <a href="#explorer" className="whitespace-nowrap shrink-0 transition hover:text-ink">
              All features
            </a>
            <a href="#shortcuts" className="whitespace-nowrap shrink-0 transition hover:text-ink">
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
          <div className="animate-pop absolute inset-x-0 top-full z-40 border-b border-line bg-cream p-2 shadow-pop md:hidden">
            <nav className="grid grid-cols-2 gap-1 text-[13px] font-medium text-ink-soft">
              <Link to="/" onClick={() => setMobileNavOpen(false)} className="rounded-xl px-3 py-2.5 transition hover:bg-paper hover:text-ink">
                Home
              </Link>
              <a href="#sandbox" onClick={() => setMobileNavOpen(false)} className="rounded-xl px-3 py-2.5 transition hover:bg-paper hover:text-ink">
                Try it live
              </a>
              <a href="#explorer" onClick={() => setMobileNavOpen(false)} className="rounded-xl px-3 py-2.5 transition hover:bg-paper hover:text-ink">
                All features
              </a>
              <a href="#shortcuts" onClick={() => setMobileNavOpen(false)} className="rounded-xl px-3 py-2.5 transition hover:bg-paper hover:text-ink">
                Shortcuts
              </a>
              <a href="/docs" target="_blank" rel="noreferrer" onClick={() => setMobileNavOpen(false)} className="inline-flex items-center gap-1 rounded-xl px-3 py-2.5 transition hover:bg-paper hover:text-ink">
                API docs <ExternalLink className="h-3 w-3" />
              </a>
            </nav>
          </div>
        )}
      </header>

      <main className="mx-auto max-w-6xl px-4 pt-10 pb-20 sm:px-5 sm:pt-14">
        {/* Split Hero + Live Interactive Sandbox */}
        <section
          id="sandbox"
          ref={sandboxRef}
          className="scroll-mt-24 grid gap-8 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] lg:items-stretch lg:gap-12"
        >
          <div className="flex flex-col justify-between gap-8">
            <div>
              <div className="text-xs font-medium text-ink-soft tabular-nums">
                Feature guide · {FEATURES.length} tools · 4 live sandboxes
              </div>
              <h1 className="mt-3 font-display text-[36px] leading-[1.03] font-semibold tracking-[-0.02em] text-ink text-balance sm:text-[50px]">
                Try every tool before you stitch a single row.
              </h1>
              <p className="mt-4 max-w-xl text-[15.5px] leading-relaxed text-ink-soft sm:text-[16.5px]">
                Test live symmetry drawing, right-click menus, palette cleanup, and layer controls right
                here — then explore every shortcut and mobile flow below.
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-2.5">
                {latestChart ? (
                  <Link
                    to="/charts/$chartId"
                    params={{ chartId: latestChart.id }}
                    className="btn btn-primary px-4 py-2.5 text-[13.5px]"
                  >
                    Jump to {latestChart.title}
                    <ArrowRight className="h-4 w-4" strokeWidth={2.5} />
                  </Link>
                ) : (
                  <Link to="/" className="btn btn-primary px-4 py-2.5 text-[13.5px]">
                    Start a new chart
                    <ArrowRight className="h-4 w-4" strokeWidth={2.5} />
                  </Link>
                )}
                <a href="#explorer" className="btn btn-outline px-4 py-2.5 text-[13.5px]">
                  Browse all features
                </a>
              </div>
            </div>

            {/* Sandbox switcher list */}
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2" role="tablist" aria-label="Interactive feature sandboxes">
              {SANDBOX_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = sandboxTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSandboxTab(tab.id)}
                    className={cn(
                      'flex items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40',
                      active
                        ? 'border-ink bg-cream shadow-xs'
                        : 'border-line bg-paper/55 hover:border-line-strong hover:bg-cream/65',
                    )}
                  >
                    <Icon
                      className={cn('h-4 w-4 shrink-0', active ? 'text-teal-dark' : 'text-ink-soft')}
                      strokeWidth={2.1}
                    />
                    <div className="min-w-0">
                      <div className={cn('truncate text-[13px] font-semibold', active ? 'text-ink' : 'text-ink/85')}>
                        {tab.label}
                      </div>
                      <div className="truncate text-[11.5px] text-ink-soft">{tab.caption}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Live sandbox stage */}
          <div className="card flex flex-col justify-between p-5 sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-2 border-b border-line pb-3">
              <div>
                <div className="text-[11px] font-semibold text-teal-dark">Interactive sandbox</div>
                <h2 className="font-display text-xl font-semibold text-ink">
                  {SANDBOX_TABS.find((t) => t.id === sandboxTab)?.label}
                </h2>
              </div>
              <span className="text-xs text-ink-soft">Safe demo · changes stay here</span>
            </div>

            <div key={sandboxTab} className="animate-pop flex-1">
              {sandboxTab === 'symmetry' && <SymmetryAndCrosshairPlayground />}
              {sandboxTab === 'context' && <ContextMenuPlayground />}
              {sandboxTab === 'palette' && <PaletteCleanupPlayground />}
              {sandboxTab === 'layers' && <LayersStackPlayground />}
            </div>
          </div>
        </section>

        {/* Master-Detail Interactive Feature Explorer */}
        <section id="explorer" className="mt-20 scroll-mt-24">
          <div className="flex flex-col gap-4 border-b border-line pb-6 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h2 className="font-display text-3xl font-semibold tracking-tight text-ink sm:text-[34px]">
                All features &amp; how to use them
              </h2>
              <p className="mt-1.5 text-sm text-ink-soft">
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
                className="input h-10 rounded-xl pl-9 pr-8 py-0 text-xs"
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

          {/* Interactive Category Filter Bar */}
          <div className="mt-5 flex flex-wrap items-center gap-1 rounded-xl bg-ink/[0.045] p-1">
            {CATEGORIES.map((c) => {
              const active = category === c.id;
              const count = categoryCounts.get(c.id) ?? 0;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCategory(c.id)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40',
                    active ? 'bg-cream text-ink shadow-xs' : 'text-ink-soft hover:text-ink',
                  )}
                >
                  <span>{c.label}</span>
                  <span className={cn('text-[10.5px] tabular-nums', active ? 'text-teal-dark' : 'text-ink-soft/75')}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {filteredFeatures.length === 0 ? (
            <div className="card mt-6 p-10 text-center">
              <p className="font-display text-xl font-semibold text-ink">No matching features</p>
              <p className="mt-1 text-sm text-ink-soft">Try another search term or switch back to All.</p>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setCategory('all');
                }}
                className="btn btn-outline mt-4 h-9 px-4 py-0 text-xs"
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
                  return (
                    <div key={feat.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedFeatureId(feat.id)}
                        aria-expanded={selected}
                        className={cn(
                          'flex w-full items-center gap-3 rounded-2xl border px-4 py-3.5 text-left transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/40',
                          selected
                            ? 'border-ink bg-cream shadow-xs'
                            : 'border-line bg-paper/50 hover:border-line-strong hover:bg-cream/65',
                        )}
                      >
                        <span
                          className={cn(
                            'w-6 shrink-0 text-xs font-semibold tabular-nums',
                            selected ? 'text-coral' : 'text-ink-soft',
                          )}
                        >
                          {feat.number}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[14px] font-semibold text-ink">{feat.title}</div>
                          <div className="mt-0.5 line-clamp-1 text-xs text-ink-soft">{feat.summary}</div>
                        </div>
                        <ChevronRight
                          className={cn(
                            'h-4 w-4 shrink-0 transition-transform',
                            selected ? 'translate-x-0.5 text-ink rotate-90 lg:rotate-0' : 'text-ink-soft/60',
                          )}
                        />
                      </button>

                      {/* Inline accordion on mobile/tablet */}
                      {selected && (
                        <div className="card mt-2 p-5 lg:hidden">
                          <FeatureDetailPanel feature={feat} onTryLive={jumpToSandbox} />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Right sticky inspector on desktop */}
              {activeFeature && (
                <div className="card sticky top-20 hidden p-6 lg:block">
                  <FeatureDetailPanel feature={activeFeature} onTryLive={jumpToSandbox} />
                </div>
              )}
            </div>
          )}
        </section>

        {/* Interactive Keyboard Shortcuts Lab */}
        <section id="shortcuts" className="mt-20 scroll-mt-24">
          <div className="flex flex-col gap-4 border-b border-line pb-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="font-display text-3xl font-semibold tracking-tight text-ink sm:text-[34px]">
                Keyboard shortcuts
              </h2>
              <p className="mt-1 text-sm text-ink-soft">
                Filter by group or turn on key listening and press any key on your keyboard to spotlight it.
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
                'btn h-9 px-3.5 py-0 text-xs whitespace-nowrap shrink-0',
                listeningKeys
                  ? 'bg-teal text-white hover:bg-teal-dark shadow-[0_2px_0_#14504b]'
                  : 'btn-outline',
              )}
            >
              <Keyboard className="h-3.5 w-3.5" />
              {listeningKeys
                ? lastKey
                  ? `Listening · last key: ${lastKey.label}`
                  : 'Listening… press a key'
                : 'Test keys live'}
            </button>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-1 rounded-xl bg-ink/[0.045] p-1 w-fit max-w-full">
            {SHORTCUT_GROUPS.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setShortcutGroup(g)}
                className={cn(
                  'rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition cursor-pointer',
                  shortcutGroup === g ? 'bg-cream text-ink shadow-xs' : 'text-ink-soft hover:text-ink',
                )}
              >
                {g}
              </button>
            ))}
          </div>

          <div className="mt-5 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredShortcuts.map((s) => {
              const matched = Boolean(listeningKeys && lastKey && s.matchCodes?.includes(lastKey.code));
              return (
                <div
                  key={s.id}
                  className={cn(
                    'flex items-start justify-between gap-3 rounded-2xl border p-4 transition duration-150',
                    matched
                      ? 'border-teal bg-teal-soft shadow-xs scale-[1.01]'
                      : 'border-line bg-cream/90 hover:border-line-strong',
                  )}
                >
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-semibold text-ink">{s.label}</div>
                    <p className="mt-1 text-xs leading-relaxed text-ink-soft">{s.detail}</p>
                    <div className="mt-2 text-[10.5px] font-medium text-ink-soft/75">{s.group}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {s.keys.map((k) => (
                      <kbd
                        key={k}
                        className={cn(
                          'inline-flex min-w-6 items-center justify-center rounded-md border px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums',
                          matched
                            ? 'border-teal-dark/30 bg-white text-teal-dark'
                            : 'border-line-strong bg-paper text-ink',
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
        </section>
      </main>

      <footer className="border-t border-line/70">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-center text-xs text-ink-soft sm:flex-row sm:px-5 sm:py-7 sm:text-left">
          <span>StitchGrid — local-first pattern studio.</span>
          <div className="flex items-center gap-3">
            <Link to="/" className="transition hover:text-ink">
              Home
            </Link>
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
