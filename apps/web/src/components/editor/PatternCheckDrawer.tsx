import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Info, ListChecks, Loader2, X } from 'lucide-react';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

interface PatternCheckDrawerProps {
  open: boolean;
  onClose: () => void;
  chartId: string;
  title: string;
  version: number;
}

export function PatternCheckDrawer({ open, onClose, chartId, title, version }: PatternCheckDrawerProps) {
  const query = useQuery({
    queryKey: ['check', chartId, version],
    queryFn: () => api.checkPattern(chartId),
    enabled: open,
    staleTime: 0,
    refetchOnMount: 'always',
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
  const data = query.data;
  const errors = data?.issues.filter((i) => i.severity === 'error') ?? [];
  const warnings = data?.issues.filter((i) => i.severity === 'warning') ?? [];
  const infos = data?.issues.filter((i) => i.severity === 'info') ?? [];

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-ink/35 backdrop-blur-sm" onClick={onClose} />
      <aside className="animate-slide-in-right relative flex h-full w-full max-w-[600px] flex-col bg-cream shadow-pop">
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.1em] text-teal uppercase">
              <ListChecks className="h-3.5 w-3.5" /> Pattern check
            </div>
            <h2 className="mt-0.5 truncate font-display text-xl font-semibold">{title}</h2>
            {data && (
              <p className="text-xs text-ink-soft">
                {data.craftName} · {data.summary.rows} rows · {data.summary.stitches} stitches · {data.summary.colorsUsed} colors
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} className="icon-btn" aria-label="Close pattern check">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="thin-scroll flex-1 overflow-y-auto px-5 py-4">
          {query.isLoading ? (
            <div className="flex h-48 flex-col items-center justify-center gap-2 text-sm text-ink-soft">
              <Loader2 className="h-5 w-5 animate-spin" /> Checking every row…
            </div>
          ) : query.isError ? (
            <div className="rounded-xl border border-coral/30 bg-coral-soft p-4 text-sm text-coral-dark">
              {(query.error as Error).message}
            </div>
          ) : data ? (
            <div className="space-y-5">
              <div
                className={cn(
                  'flex items-start gap-3 rounded-2xl border p-4',
                  data.ok ? 'border-teal/25 bg-teal-soft/60' : 'border-coral/30 bg-coral-soft',
                )}
              >
                <span
                  className={cn(
                    'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                    data.ok ? 'bg-teal text-white' : 'bg-coral text-white',
                  )}
                >
                  {data.ok ? <CheckCircle2 className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
                </span>
                <div className="min-w-0">
                  <div className={cn('font-display text-lg font-semibold', data.ok ? 'text-teal-dark' : 'text-coral-dark')}>
                    {data.ok ? 'Looks balanced' : `${data.errorCount} stitch-count ${data.errorCount === 1 ? 'issue' : 'issues'}`}
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-ink-soft">
                    {data.applicable
                      ? 'Rows are checked in working order from the bottom row up (row 1 = bottom). Each row’s consumed stitches are compared with the previous row’s produced stitches, using the stitch settings on your palette entries.'
                      : 'This craft has no stitch consumption rules, so the check looks at row density, empty rows and general chart hygiene.'}
                    {data.warningCount > 0 ? ` ${data.warningCount} warning${data.warningCount === 1 ? '' : 's'}.` : ''}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  { label: 'Rows', value: data.summary.rows },
                  { label: 'Stitches', value: data.summary.stitches },
                  { label: 'Colors', value: data.summary.colorsUsed },
                  { label: 'Max / row', value: data.summary.maxColorsInRow },
                ].map((item) => (
                  <div key={item.label} className="rounded-xl border border-line bg-white/70 px-3 py-2">
                    <div className="text-[17px] leading-tight font-bold text-ink">{item.value.toLocaleString()}</div>
                    <div className="mt-0.5 text-[10px] font-semibold tracking-wide text-ink-soft uppercase">{item.label}</div>
                  </div>
                ))}
              </div>

              {data.issues.length > 0 && (
                <div>
                  <h3 className="mb-2 text-[11px] font-semibold tracking-[0.1em] text-ink-soft uppercase">Findings</h3>
                  <div className="space-y-1.5">
                    {[...errors, ...warnings, ...infos].map((issue, i) => (
                      <div
                        key={`${issue.code}-${issue.row ?? 'x'}-${i}`}
                        className={cn(
                          'flex items-start gap-2.5 rounded-xl border px-3 py-2 text-xs leading-relaxed',
                          issue.severity === 'error'
                            ? 'border-coral/30 bg-coral-soft text-coral-dark'
                            : issue.severity === 'warning'
                              ? 'border-butter/60 bg-butter-soft text-[#7a5a0d]'
                              : 'border-line bg-paper/70 text-ink-soft',
                        )}
                      >
                        {issue.severity === 'error' ? (
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        ) : issue.severity === 'warning' ? (
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>{issue.message}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {data.applicable && (
                <div>
                  <h3 className="mb-1 text-[11px] font-semibold tracking-[0.1em] text-ink-soft uppercase">Row balances</h3>
                  <p className="mb-2 text-[11px] text-ink-soft">Used = stitches consumed from previous row · Produced = stitches available for next row.</p>
                  <div className="thin-scroll max-h-[46vh] overflow-y-auto rounded-xl border border-line bg-white/60">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-paper/95 text-[10px] font-semibold tracking-wide text-ink-soft uppercase backdrop-blur">
                        <tr>
                          <th className="px-3 py-2">Row</th>
                          <th className="px-3 py-2 text-right">Sts</th>
                          <th className="px-3 py-2 text-right">Used</th>
                          <th className="px-3 py-2 text-right">Produced</th>
                          <th className="px-3 py-2 text-right">Δ prev</th>
                          <th className="px-3 py-2 text-right">Colors</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.rows.map((row) => (
                          <tr
                            key={row.row}
                            className={cn(
                              'border-t border-line/70',
                              row.diff !== null && row.diff !== 0 ? 'bg-coral-soft/70' : 'odd:bg-paper/35',
                            )}
                          >
                            <td className="px-3 py-1.5 font-semibold text-ink">{row.row}</td>
                            <td className="px-3 py-1.5 text-right tabular-nums text-ink-soft">{row.stitches}</td>
                            <td className="px-3 py-1.5 text-right font-medium tabular-nums text-ink">{row.used}</td>
                            <td className="px-3 py-1.5 text-right font-medium tabular-nums text-ink">{row.produced}</td>
                            <td
                              className={cn(
                                'px-3 py-1.5 text-right font-semibold tabular-nums',
                                row.diff === null ? 'text-ink-soft/50' : row.diff === 0 ? 'text-teal-dark' : 'text-coral-dark',
                              )}
                            >
                              {row.diff === null ? '—' : row.diff === 0 ? '✓' : `${row.diff > 0 ? '+' : ''}${row.diff}`}
                            </td>
                            <td className="px-3 py-1.5 text-right tabular-nums text-ink-soft">{row.colorsUsed}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </div>

        <div className="border-t border-line bg-paper/50 px-5 py-3 text-[11px] leading-relaxed text-ink-soft">
          Tip: edit a palette color’s <span className="font-semibold text-ink">stitch settings</span> (code, uses, makes, no-stitch) to tell the checker how each stitch behaves.
        </div>
      </aside>
    </div>
  );
}
