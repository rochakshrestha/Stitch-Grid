import { useState } from 'react';
import { Link } from '@tanstack/react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Loader2, Pencil, Shirt, Trash2 } from 'lucide-react';
import { api, renderUrl, type ChartSummary } from '@/lib/api';
import { formatFinishedSize } from '@/lib/gauge';
import { CRAFT_META, cn, relativeTime } from '@/lib/utils';

export function ChartCard({ chart }: { chart: ChartSummary }) {
  const [confirming, setConfirming] = useState(false);
  const queryClient = useQueryClient();
  const meta = CRAFT_META[chart.craft] ?? CRAFT_META.pixel;
  const del = useMutation({
    mutationFn: () => api.deleteChart(chart.id, chart.version),
    onSuccess: () => {
      setConfirming(false);
      queryClient.invalidateQueries({ queryKey: ['charts'] });
    },
  });

  return (
    <article className="card group relative overflow-hidden transition-all duration-200 hover:-translate-y-1 hover:shadow-pop">
      <Link to="/charts/$chartId" params={{ chartId: chart.id }} className="block focus:outline-none">
        <div className="editor-bg flex h-44 items-center justify-center border-b border-line p-4">
          <img
            src={renderUrl(chart.id, { cellSize: 12, grid: false, numbers: false, legend: false, symbols: false })}
            alt={`Preview of ${chart.title}`}
            className="max-h-full max-w-full rounded-md drop-shadow-[0_6px_10px_rgba(29,43,47,0.18)] transition-transform duration-200 group-hover:scale-[1.03]"
            style={{ imageRendering: 'pixelated' }}
          />
        </div>
        <div className="p-4">
          <h3 className="line-clamp-1 pr-8 font-display text-[19px] leading-tight font-semibold text-ink">{chart.title}</h3>
          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs text-ink-soft">
            <span className={cn('pill', meta.chipClass)}>{meta.short}</span>
            <span className="font-medium text-ink/70">
              {chart.width}×{chart.height}
            </span>
            {chart.finishedSize && (
              <>
                <span className="text-ink-soft/50">·</span>
                <span className="font-semibold text-teal-dark">{formatFinishedSize(chart.finishedSize)}</span>
              </>
            )}
            <span className="text-ink-soft/50">·</span>
            <span>{chart.stitches.toLocaleString()} stitches</span>
            <span className="text-ink-soft/50">·</span>
            <span>{chart.colorsUsed} colors</span>
          </div>
          <div className="mt-3 flex items-center justify-between text-[11px] text-ink-soft/80">
            <span>Updated {relativeTime(chart.updatedAt)}</span>
            <span className="rounded-full bg-ink/5 px-2 py-0.5 font-medium">v{chart.version}</span>
          </div>
        </div>
      </Link>

      <div className="flex items-center gap-2 border-t border-line bg-paper/40 px-3 py-2">
        <Link
          to="/charts/$chartId"
          params={{ chartId: chart.id }}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-white px-2.5 py-1.5 text-[11.5px] font-semibold text-ink transition hover:border-teal/50 hover:text-teal-dark"
        >
          <Pencil className="h-3 w-3" />
          Edit
        </Link>
        <Link
          to="/garment/$chartId"
          params={{ chartId: chart.id }}
          className="inline-flex flex-[1.35] items-center justify-center gap-1.5 rounded-lg border border-coral/35 bg-coral-soft/75 px-2.5 py-1.5 text-[11.5px] font-semibold text-coral-dark transition hover:border-coral hover:bg-coral hover:text-white"
        >
          <Shirt className="h-3.5 w-3.5" />
          Garment Studio
        </Link>
      </div>

      {/* Delete control */}
      <div className="absolute top-2.5 right-2.5">
        {confirming ? (
          <div className="animate-pop flex items-center gap-1 rounded-xl border border-line bg-cream/95 p-1 shadow-soft backdrop-blur">
            <button
              type="button"
              onClick={() => del.mutate()}
              disabled={del.isPending}
              className="inline-flex items-center gap-1 rounded-lg bg-coral px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-coral-dark cursor-pointer disabled:opacity-60"
            >
              {del.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Trash2 className="h-3 w-3" />}
              Delete
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="rounded-lg px-2 py-1.5 text-[11px] font-semibold text-ink-soft hover:bg-ink/5 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            aria-label={`Delete ${chart.title}`}
            onClick={() => setConfirming(true)}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-cream/85 text-ink-soft opacity-70 backdrop-blur transition hover:border-coral/40 hover:text-coral-dark hover:opacity-100 cursor-pointer group-hover:opacity-100"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </article>
  );
}
