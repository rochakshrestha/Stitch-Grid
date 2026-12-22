import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Info, Loader2, X, XCircle } from 'lucide-react';
import { api } from '@/lib/api';

export function PatternCheckDrawer({
  open,
  onClose,
  chartId,
  title,
  version,
}: {
  open: boolean;
  onClose: () => void;
  chartId: string;
  title: string;
  version: number;
}) {
  const query = useQuery({
    queryKey: ['pattern-check', chartId, version],
    queryFn: () => api.checkPattern(chartId),
    enabled: open,
  });

  if (!open) return null;
  const data = query.data;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-ink/30 backdrop-blur-xs" onClick={onClose}>
      <div className="flex h-full w-full max-w-md flex-col border-l border-line bg-cream shadow-pop" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <div>
            <h2 className="font-display text-lg font-semibold">Pattern check</h2>
            <p className="text-[11px] text-ink-soft">{title}</p>
          </div>
          <button type="button" onClick={onClose} className="icon-btn" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 text-xs">
          {query.isPending ? (
            <div className="inline-flex items-center gap-2 text-ink-soft">
              <Loader2 className="h-4 w-4 animate-spin" /> Checking stitch counts…
            </div>
          ) : query.isError ? (
            <p className="rounded-xl bg-coral-soft p-3 text-coral-dark">{(query.error as Error).message}</p>
          ) : data ? (
            <>
              <div className="flex items-center gap-2 rounded-xl border border-line bg-white p-3">
                {data.ok ? <CheckCircle2 className="h-5 w-5 text-teal" /> : <XCircle className="h-5 w-5 text-coral" />}
                <div>
                  <div className="font-semibold text-ink">{data.ok ? 'No stitch-count errors' : `${data.errorCount} error(s) found`}</div>
                  <div className="text-[11px] text-ink-soft">
                    {data.warningCount} warning(s) · {data.rows.length} rows checked
                  </div>
                </div>
              </div>

              {data.issues.length > 0 ? (
                <ul className="space-y-2">
                  {data.issues.map((issue, idx) => (
                    <li key={idx} className="flex items-start gap-2 rounded-xl border border-line bg-white/80 p-3">
                      {issue.severity === 'error' ? (
                        <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-coral" />
                      ) : issue.severity === 'warning' ? (
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#b7791f]" />
                      ) : (
                        <Info className="mt-0.5 h-4 w-4 shrink-0 text-teal" />
                      )}
                      <div>
                        <div className="font-semibold text-ink">{issue.label ?? issue.code}</div>
                        <div className="text-ink-soft">{issue.message}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-ink-soft">Everything looks clean and ready to craft.</p>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
