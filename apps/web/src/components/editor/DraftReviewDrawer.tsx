import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useHotkey } from '@tanstack/react-hotkeys';
import { useState } from 'react';
import { Check, GitBranch, Loader2, Merge, RefreshCw, Trash2, X } from 'lucide-react';
import { api, draftRenderUrl, isVersionConflict, renderUrl, type ChartRecord, type DraftDetail } from '@/lib/api';
import { cn, relativeTime } from '@/lib/utils';

interface DraftReviewDrawerProps {
  open: boolean;
  onClose: () => void;
  chartId: string;
  currentVersion: number;
  onMerged: (chart: ChartRecord) => void;
  onError: (message: string) => void;
}

export function DraftReviewDrawer({ open, onClose, chartId, currentVersion, onMerged, onError }: DraftReviewDrawerProps) {
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [merging, setMerging] = useState(false);
  const [discarding, setDiscarding] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const draftsQuery = useQuery({
    queryKey: ['drafts', chartId],
    queryFn: () => api.listDrafts(chartId, false),
    enabled: open,
    refetchInterval: open ? 4000 : false,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  const detailQuery = useQuery({
    queryKey: ['draft', selectedId],
    queryFn: () => api.getDraft(selectedId!),
    enabled: open && Boolean(selectedId),
    staleTime: 0,
    refetchOnWindowFocus: true,
  });

  useHotkey('Escape', onClose, { enabled: open });

  if (!open) return null;
  const drafts = draftsQuery.data?.drafts ?? [];
  const detail: DraftDetail | undefined = selectedId ? detailQuery.data : undefined;

  const refreshAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['drafts', chartId] });
    if (selectedId) void queryClient.invalidateQueries({ queryKey: ['draft', selectedId] });
  };

  const handleMerge = async () => {
    if (!detail) return;
    setMerging(true);
    setError(null);
    try {
      const res = await api.mergeDraft(detail.id, {
        draftVersion: detail.version,
        chartVersion: detail.currentChartVersion,
        note: `Merged draft "${detail.name}"`,
      });
      queryClient.invalidateQueries({ queryKey: ['charts'] });
      queryClient.invalidateQueries({ queryKey: ['versions', chartId] });
      refreshAll();
      setSelectedId(null);
      onMerged(res.chart);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not merge draft.';
      if (isVersionConflict(err)) {
        setError(`${msg} Refreshed the latest diff — review and retry.`);
        refreshAll();
      } else {
        setError(msg);
      }
      onError(msg);
    } finally {
      setMerging(false);
    }
  };

  const handleDiscard = async (id: string) => {
    setDiscarding(id);
    setError(null);
    try {
      await api.discardDraft(id);
      if (selectedId === id) setSelectedId(null);
      refreshAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not discard draft.';
      setError(msg);
      onError(msg);
    } finally {
      setDiscarding(null);
    }
  };

  const previewOpts = { cellSize: 8 as const, grid: false, numbers: false, legend: false, symbols: false, title: false };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-ink/35 backdrop-blur-sm" onClick={onClose} />
      <aside className={cn('animate-slide-in-right relative flex h-full w-full flex-col bg-cream shadow-pop', selectedId ? 'max-w-[880px]' : 'max-w-[440px]')}>
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.1em] text-teal-dark uppercase">
              <GitBranch className="h-3.5 w-3.5" /> Draft branches
            </div>
            <h2 className="mt-0.5 font-display text-xl font-semibold">Review agent drafts</h2>
            <p className="text-xs text-ink-soft">
              Drafts are isolated copies — the live chart stays untouched until you merge. Chart is at v{currentVersion}.
            </p>
          </div>
          <div className="flex items-center gap-1">
            <button type="button" onClick={refreshAll} className="icon-btn" aria-label="Refresh drafts" title="Refresh">
              <RefreshCw className={cn('h-4 w-4', draftsQuery.isFetching && 'animate-spin')} />
            </button>
            <button type="button" onClick={onClose} className="icon-btn" aria-label="Close drafts">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1">
          <div className={cn('thin-scroll overflow-y-auto p-4', selectedId ? 'w-[280px] shrink-0 border-r border-line' : 'flex-1')}>
            {error && (
              <p role="alert" className="mb-3 rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">
                {error}
              </p>
            )}
            {draftsQuery.isLoading ? (
              <div className="flex h-32 items-center justify-center gap-2 text-sm text-ink-soft">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading drafts…
              </div>
            ) : drafts.length === 0 ? (
              <div className="rounded-xl border border-dashed border-line-strong p-6 text-center text-xs leading-relaxed text-ink-soft">
                No open drafts for this chart.
                <br />
                Agents can create one via MCP <code className="font-mono">create_draft</code> or REST <code className="font-mono">POST /api/charts/{'{id}'}/drafts</code>, edit it safely, then you review and merge here.
              </div>
            ) : (
              <ul className="space-y-2">
                {drafts.map((d) => {
                  const active = selectedId === d.id;
                  return (
                    <li
                      key={d.id}
                      className={cn(
                        'rounded-xl border bg-white p-3 transition',
                        active ? 'border-teal shadow-soft' : 'border-line hover:border-teal/40',
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-ink">{d.name}</p>
                          <p className="mt-0.5 text-[10.5px] text-ink-soft">
                            draft v{d.version} · base chart v{d.baseVersion}
                            {d.actor ? ` · by ${d.actor}` : ''}
                            {d.source ? `/${d.source}` : ''}
                          </p>
                          <p className="text-[10.5px] text-ink-soft">updated {relativeTime(d.updatedAt)}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setError(null);
                              setSelectedId(active ? null : d.id);
                            }}
                            className="btn btn-outline px-2 py-1 text-[10.5px]"
                          >
                            {active ? 'Close' : 'Review'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDiscard(d.id)}
                            disabled={discarding === d.id}
                            className="icon-btn text-coral-dark hover:bg-coral-soft"
                            aria-label={`Discard ${d.name}`}
                            title="Discard draft"
                          >
                            {discarding === d.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                          </button>
                        </div>
                      </div>
                      {d.diffSummary && (
                        <p className="mt-1.5 rounded-md bg-paper/70 px-2 py-1 text-[10.5px] text-ink-soft">
                          vs current: {d.diffSummary}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {selectedId && (
            <div className="thin-scroll min-w-0 flex-1 overflow-y-auto p-4">
              {detailQuery.isLoading || !detail ? (
                detailQuery.isError ? (
                  <p role="alert" className="rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">
                    {(detailQuery.error as Error)?.message || 'Could not load draft.'}
                  </p>
                ) : (
                  <div className="flex h-32 items-center justify-center gap-2 text-sm text-ink-soft">
                    <Loader2 className="h-4 w-4 animate-spin" /> Loading draft…
                  </div>
                )
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate font-display text-lg font-semibold">{detail.name}</h3>
                      <p className="text-[11px] text-ink-soft">
                        Draft v{detail.version} · based on chart v{detail.baseVersion} · current chart v{detail.currentChartVersion}
                        {detail.actor ? ` · by ${detail.actor}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={refreshAll}
                        className="btn btn-outline px-2.5 py-1.5 text-[11px]"
                        title="Refresh diff against latest chart"
                      >
                        <RefreshCw className={cn('h-3.5 w-3.5', detailQuery.isFetching && 'animate-spin')} /> Refresh
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleMerge()}
                        disabled={merging}
                        className="btn btn-primary px-3 py-1.5 text-[11.5px]"
                      >
                        {merging ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Merge className="h-3.5 w-3.5" />}
                        Merge into chart
                      </button>
                    </div>
                  </div>

                  {detail.currentChartVersion !== detail.baseVersion && (
                    <p className="rounded-lg border border-amber-300/70 bg-[#fff8e6] px-2.5 py-1.5 text-[11px] text-[#5c4300]">
                      The chart moved from v{detail.baseVersion} to v{detail.currentChartVersion} since this draft branched. The diff below is against the
                      latest chart; merging will save the draft as a new version on top (history keeps both).
                    </p>
                  )}

                  <div className="rounded-xl border border-line bg-white p-3">
                    <p className="text-xs font-semibold text-ink">Diff vs current chart</p>
                    <p className="mt-0.5 text-[11.5px] text-ink-soft">{detail.diff.summary}</p>
                    <p className="mt-1 text-[11px] text-ink-soft">
                      Changed cells: <strong className="text-ink">{detail.diff.changedCellsCount}</strong>
                      {detail.diff.bbox
                        ? ` · area rows ${detail.diff.bbox.row1}–${detail.diff.bbox.row2}, cols ${detail.diff.bbox.col1}–${detail.diff.bbox.col2}`
                        : ''}
                    </p>
                    {detail.diff.colorCountsDelta.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5 text-[10.5px]">
                        {detail.diff.colorCountsDelta.map((c) => (
                          <span
                            key={c.id}
                            className={cn(
                              'rounded-md px-1.5 py-0.5 font-medium',
                              c.delta > 0 ? 'bg-teal-soft text-teal-dark' : 'bg-coral-soft text-coral-dark',
                            )}
                          >
                            {c.name} {c.delta > 0 ? '+' : ''}
                            {c.delta}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-line bg-white p-2.5">
                      <p className="mb-1.5 text-[11px] font-semibold text-ink-soft">Current chart (v{detail.currentChartVersion})</p>
                      <img
                        src={renderUrl(chartId, previewOpts)}
                        alt="Current chart preview"
                        className="mx-auto max-h-[260px] w-auto max-w-full rounded-md border border-line bg-white"
                        style={{ imageRendering: 'pixelated' }}
                      />
                    </div>
                    <div className="rounded-xl border border-teal/40 bg-white p-2.5">
                      <p className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold text-teal-dark">
                        <GitBranch className="h-3 w-3" /> Draft "{detail.name}" (v{detail.version})
                      </p>
                      <img
                        src={draftRenderUrl(detail.id, previewOpts)}
                        alt="Draft chart preview"
                        className="mx-auto max-h-[260px] w-auto max-w-full rounded-md border border-line bg-white"
                        style={{ imageRendering: 'pixelated' }}
                      />
                    </div>
                  </div>

                  {detail.diff.sampleChanges.length > 0 && (
                    <div className="rounded-xl border border-line bg-white p-3 text-[11px]">
                      <p className="font-semibold text-ink">Sample changed cells</p>
                      <ul className="mt-1 space-y-0.5 font-mono text-[10.5px] text-ink-soft">
                        {detail.diff.sampleChanges.slice(0, 12).map((c, i) => (
                          <li key={i}>
                            r{c.row} c{c.col}: {c.from ?? 'empty'} → {c.to ?? 'empty'}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <p className="flex items-start gap-1.5 text-[10.5px] leading-snug text-ink-soft">
                    <Check className="mt-0.5 h-3 w-3 shrink-0 text-teal" />
                    Merge saves the draft content as a new chart version (guarded by both draft and chart versions) — you can always restore the previous version from History.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
