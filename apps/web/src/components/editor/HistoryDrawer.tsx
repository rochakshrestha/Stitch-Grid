import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, History, Loader2, RotateCcw, X } from 'lucide-react';
import { api, type ChartRecord } from '@/lib/api';
import { cn, formatDateTime, relativeTime } from '@/lib/utils';

interface HistoryDrawerProps {
  open: boolean;
  onClose: () => void;
  chartId: string;
  currentVersion: number;
  onRestored: (chart: ChartRecord, version: number) => void;
  onError: (message: string) => void;
}

export function HistoryDrawer({ open, onClose, chartId, currentVersion, onRestored, onError }: HistoryDrawerProps) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['versions', chartId],
    queryFn: () => api.versions(chartId),
    enabled: open,
    staleTime: 0,
    refetchOnMount: 'always',
  });
  const restore = useMutation({
    mutationFn: (version: number) => api.restore(chartId, version),
    onSuccess: (chart, version) => {
      onRestored(chart, version);
      queryClient.invalidateQueries({ queryKey: ['versions', chartId] });
      queryClient.invalidateQueries({ queryKey: ['charts'] });
    },
    onError: (err) => onError(err instanceof Error ? err.message : 'Could not restore that version.'),
  });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  const versions = query.data?.versions ?? [];

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-ink/35 backdrop-blur-sm" onClick={onClose} />
      <aside className="animate-slide-in-right relative flex h-full w-full max-w-[420px] flex-col bg-cream shadow-pop">
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.1em] text-coral uppercase">
              <History className="h-3.5 w-3.5" /> History
            </div>
            <h2 className="mt-0.5 font-display text-xl font-semibold">Version timeline</h2>
            <p className="text-xs text-ink-soft">Every edit and agent call is snapshotted automatically.</p>
          </div>
          <button type="button" onClick={onClose} className="icon-btn" aria-label="Close history">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="thin-scroll flex-1 overflow-y-auto px-4 py-4">
          {query.isLoading ? (
            <div className="flex h-40 flex-col items-center justify-center gap-2 text-sm text-ink-soft">
              <Loader2 className="h-5 w-5 animate-spin" /> Loading history…
            </div>
          ) : query.isError ? (
            <div className="rounded-xl border border-coral/30 bg-coral-soft p-4 text-sm text-coral-dark">
              {(query.error as Error).message}
            </div>
          ) : (
            <ol className="relative space-y-2.5 border-l-2 border-line pl-4">
              {versions.map((v) => {
                const isCurrent = v.version === currentVersion;
                return (
                  <li key={v.version} className="relative">
                    <span
                      className={cn(
                        'absolute top-3.5 -left-[23px] h-3 w-3 rounded-full border-2 border-cream',
                        isCurrent ? 'bg-coral' : 'bg-line-strong',
                      )}
                    />
                    <div className={cn('rounded-xl border p-3 transition', isCurrent ? 'border-ink bg-white shadow-soft' : 'border-line bg-white/60')}>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className={cn('pill', isCurrent ? 'bg-ink text-cream' : 'bg-ink/8 text-ink-soft')}>v{v.version}</span>
                          {isCurrent && <span className="text-[11px] font-semibold text-coral-dark">current</span>}
                        </div>
                        <span className="inline-flex items-center gap-1 text-[11px] text-ink-soft" title={formatDateTime(v.createdAt)}>
                          <Clock className="h-3 w-3" /> {relativeTime(v.createdAt)}
                        </span>
                      </div>
                      <div className="mt-1.5 text-[13px] font-semibold text-ink">{v.note ?? 'Edit'}</div>
                      <div className="mt-0.5 text-[11px] text-ink-soft">
                        {v.stitches} stitches · {v.colorsUsed} colors · {formatDateTime(v.createdAt)}
                      </div>
                      {!isCurrent && (
                        <button
                          type="button"
                          onClick={() => restore.mutate(v.version)}
                          disabled={restore.isPending}
                          className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg border border-line-strong bg-cream px-2.5 py-1.5 text-[11px] font-semibold text-ink transition hover:border-ink/40 hover:bg-white cursor-pointer disabled:opacity-50"
                        >
                          {restore.isPending && restore.variables === v.version ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <RotateCcw className="h-3 w-3" />
                          )}
                          Restore this version
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
        <div className="border-t border-line bg-paper/50 px-5 py-3 text-[11px] leading-relaxed text-ink-soft">
          Restoring creates a new version on top, so you never lose the current state.
        </div>
      </aside>
    </div>
  );
}
