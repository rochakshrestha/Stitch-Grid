import { useState } from 'react';
import { Link, createFileRoute } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ChevronDown, ChevronUp, Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import type { ChartProgress } from '@stitchgrid/core';

export const Route = createFileRoute('/make/$chartId')({
  component: MakeModePage,
});

function MakeModePage() {
  const { chartId } = Route.useParams();
  const queryClient = useQueryClient();
  const chartQuery = useQuery({ queryKey: ['chart', chartId], queryFn: () => api.getChart(chartId) });
  const progressQuery = useQuery({ queryKey: ['progress', chartId], queryFn: () => api.getProgress(chartId) });
  const [localDone, setLocalDone] = useState<Set<string> | null>(null);

  const save = useMutation({
    mutationFn: (state: ChartProgress) => api.saveProgress(chartId, state),
    onSuccess: (data) => {
      queryClient.setQueryData(['progress', chartId], data);
    },
  });

  if (chartQuery.isPending || progressQuery.isPending) {
    return (
      <div className="paper-dots flex min-h-screen items-center justify-center">
        <span className="inline-flex items-center gap-2 text-sm text-ink-soft">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading make mode…
        </span>
      </div>
    );
  }
  if (chartQuery.isError || !chartQuery.data) {
    return (
      <div className="paper-dots flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <h1 className="font-display text-2xl font-semibold">Could not open chart</h1>
        <Link to="/" className="btn btn-outline">
          Back to studio
        </Link>
      </div>
    );
  }

  const doc = chartQuery.data;
  const progress = progressQuery.data?.state ?? {
    direction: 'row' as const,
    cursor: 1,
    start: 'start' as const,
    dim: 'except-current' as const,
    brightness: 0.45,
    done: [],
  };
  const doneSet = localDone ?? new Set(progress.done);
  const currentRow = Math.max(1, Math.min(doc.height, progress.cursor));
  const activeGridRow = doc.height - currentRow;

  const updateCursor = (next: number) => {
    const clamped = Math.max(1, Math.min(doc.height, next));
    save.mutate({ ...progress, cursor: clamped, done: [...doneSet] });
  };

  const toggleCell = (r: number, c: number) => {
    const key = `${r + 1},${c + 1}`;
    const next = new Set(doneSet);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setLocalDone(next);
    save.mutate({ ...progress, done: [...next] });
  };

  return (
    <div className="paper-dots flex min-h-screen flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-cream px-4 py-3">
        <div className="flex items-center gap-3">
          <Link to="/charts/$chartId" params={{ chartId: doc.id }} className="icon-btn" aria-label="Back to editor">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="font-display text-lg font-semibold leading-tight">{doc.title}</h1>
            <p className="text-[11px] text-ink-soft">
              Make mode · Row {currentRow} of {doc.height} · {doneSet.size} cells marked
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={() => updateCursor(currentRow - 1)} disabled={currentRow <= 1} className="btn btn-outline py-1.5 text-xs">
            <ChevronDown className="h-3.5 w-3.5" /> Prev row
          </button>
          <button type="button" onClick={() => updateCursor(currentRow + 1)} disabled={currentRow >= doc.height} className="btn btn-primary py-1.5 text-xs">
            Next row <ChevronUp className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center overflow-auto p-6">
        <div className="card inline-block overflow-auto p-3 shadow-pop">
          <div className="grid border border-ink/40" style={{ gridTemplateColumns: `repeat(${doc.width}, 24px)` }}>
            {doc.cells.map((row, r) =>
              row.map((idx, c) => {
                const color = idx >= 0 ? doc.palette[idx] : null;
                const key = `${r + 1},${c + 1}`;
                const isDone = doneSet.has(key);
                const isCurrent = r === activeGridRow;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => toggleCell(r, c)}
                    title={`Row ${doc.height - r}, Col ${doc.width - c}`}
                    className="flex h-6 w-6 items-center justify-center border-r border-b border-ink/10 text-[10px] font-bold transition cursor-pointer"
                    style={{
                      background: color?.hex ?? '#ffffff',
                      opacity: isDone ? 0.35 : isCurrent ? 1 : 0.45,
                      outline: isCurrent ? '2px solid #e76f51' : isDone ? '1px solid #0f766e' : undefined,
                      outlineOffset: isCurrent ? -1 : -1,
                    }}
                  >
                    {color?.symbol ?? ''}
                  </button>
                );
              }),
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
